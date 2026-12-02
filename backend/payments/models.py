import logging
import re
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import EmailMultiAlternatives
from django.core.validators import RegexValidator
from django.db import connection, models
from django.db import transaction as db_transaction
from django.utils import timezone

from edtech_cm import courriel
from subscriptions.models import (
    Campagne,
    InscriptionInedite,
    InscriptionRepetiteur,
    Plan,
    ProductType,
    Subscription,
    consommer_credit_parrainage,
    solde_credit_parrainage,
)
from users.models import phone_validator

from .providers import fournisseur_par_defaut, get_provider

logger = logging.getLogger("payments")


class StatutTransaction(models.TextChoices):
    PENDING = "PENDING", "En attente"
    SUCCESSFUL = "SUCCESSFUL", "Réussie"
    FAILED = "FAILED", "Échouée"


def _activer_acces(plan, user, profil=None, mois=1):
    """
    Point de bascule unique entre les types de produit (voir
    subscriptions.models.ProductType) - jamais dupliqué entre Transaction.sync_status et
    ManualPayment.approve, qui l'appellent tous les deux au même point de leur flux
    (après verrouillage, avant écriture du statut final). Retourne un triplet
    (subscription, inscription_inedite, inscription_repetiteur) - au moins l'un des
    trois est renseigné ; subscription et inscription_inedite le sont tous les deux pour
    un Plan ABONNEMENT avec `inclut_inedit=True` (le seul cas restant depuis le retrait
    de l'achat séparé de l'add-on Épreuves Inédites, voir ProductType), qui active
    l'abonnement de base ET l'add-on Épreuves Inédites en un seul paiement, pour la même
    durée. `Transaction`/`ManualPayment` acceptent bien plusieurs FK renseignées à la
    fois (pas de contrainte base "exactement une seule") - seul le cas ADDON_REPETITEUR
    pur reste exclusif (aucun sens à activer un abonnement de base pour l'achat de cet
    add-on seul).

    `profil` : l'enfant pour qui cet achat est fait (voir Transaction.profil/
    ManualPayment.profil) - relayé tel quel aux trois `activate_or_extend`, qui
    retombent eux-mêmes sur `user.profils.first()` si None (voir leur docstring).

    `mois` : nombre de mois achetés (plan au mois, voir Plan.mois_max) ; 30 jours par mois, sans effet
    sur les autres plans.
    """
    duration_days = plan.effective_duration_days(mois)
    if plan.product_type == ProductType.ADDON_REPETITEUR:
        inscription_repetiteur = InscriptionRepetiteur.objects.activate_or_extend(
            user=user, cursus=plan.cursus, duration_days=duration_days, profil=profil,
        )
        return None, None, inscription_repetiteur
    subscription = Subscription.objects.activate_or_extend(
        user=user, cursus=plan.cursus, duration_days=duration_days, duration_mode=plan.duration_mode, profil=profil,
    )
    inscription_inedite = None
    if plan.inclut_inedit:
        inscription_inedite = InscriptionInedite.objects.activate_or_extend(
            user=user, cursus=plan.cursus, duration_days=duration_days, profil=profil,
        )
    return subscription, inscription_inedite, None


def _libelle_achat(plan, mois):
    """Ce que l'élève a acheté, pour les SMS : « BEPC - Au mois, 3 mois » pour un plan au mois, le nom du plan sinon."""
    if plan.est_au_mois:
        return f"{plan.name}, {mois} mois"
    return plan.name


PERIODE_PAYEE_AIDE = (
    "Période d'accès payée par CE paiement, fixée à son activation (voir _periode_payee) : affichée dans « Mes "
    "paiements ». Vide tant que le paiement n'a rien activé."
)


def _periode_payee(plan, mois, acces):
    """
    (début, fin) de la période que ce paiement vient de payer : la fin de l'accès juste après l'activation, moins la
    durée achetée. Une prolongation payée avant l'échéance couvre donc la suite (du 17 décembre au 16 janvier), pas le
    mois en cours. Même durée que celle appliquée par _activer_acces (mémoïsée sur `plan` pour « Jusqu'à l'examen »).
    """
    if acces is None:
        return None, None
    fin = acces.expires_at
    return fin - timezone.timedelta(days=plan.effective_duration_days(mois)), fin


def _phrase_acces(plan, mois, acces, active_le):
    """
    « Ton accès « BEPC - Au mois, 1 mois » est actif du 2 décembre 2026 au 1er janvier 2027. » : le reçu d'un accès qui
    vient d'être activé cite toujours ses deux dates (demande du 2026-12-02). Une prolongation payée avant l'échéance
    garde le début de la période en cours (voir Subscription.started_at) : elle le dit, pour qu'un mois payé qui
    s'affiche sur deux ne surprenne pas.

    `acces` : la Subscription, ou l'inscription répétiteur pour cet add-on seul (voir _activer_acces).
    `active_le` : le moment juste avant l'activation - une période qui commence avant lui était déjà en cours.
    """
    libelle = _libelle_achat(plan, mois)
    if acces is None:
        return f"Ton accès « {libelle} » est actif."
    debut, fin = courriel.periode_en_clair(acces)
    if acces.started_at < active_le:
        return f"Ton accès « {libelle} » est prolongé : il court du {debut} au {fin}."
    return f"Ton accès « {libelle} » est actif du {debut} au {fin}."


class TransactionManager(models.Manager):
    def creer_couverte_par_credit(
        self, *, user, plan, phone_number, credit_applique, profil=None, campagne=None, mois=1,
    ):
        """
        Achat intégralement couvert par le crédit parrainage disponible de `user`
        (credit_applique == plan.effective_price()) - jamais envoyé à un agrégateur, activé
        immédiatement. Seul appelant : payments.views.initiate_payment, quand le
        montant restant à payer après remise tombe à 0.
        """
        transaction = self.create(
            user=user, plan=plan, amount=0, phone_number=phone_number,
            credit_applique=credit_applique, status=StatutTransaction.SUCCESSFUL,
            profil=profil or user.profils.first(), campagne=campagne, mois=mois,
        )
        return transaction._confirmer_succes()


class Transaction(models.Model):
    """
    Une tentative de paiement Mobile Money : achat/renouvellement d'un Plan d'abonnement ou d'un add-on, ou achat de mois
    offerts (`est_cadeau`, voir payments.cadeaux) : l'enfant n'est alors pas connu au paiement, et la confirmation émet
    un code au lieu d'ouvrir un accès.
    """

    user = models.ForeignKey("users.User", on_delete=models.PROTECT, related_name="transactions")
    profil = models.ForeignKey(
        "users.Profil", null=True, blank=True, on_delete=models.PROTECT, related_name="transactions",
        help_text=(
            "L'enfant pour qui cet achat est fait - voir payments.views.initiate_payment. Vide seulement pour un "
            "cadeau (`est_cadeau`) : l'enfant n'est connu qu'à l'activation du code."
        ),
    )
    est_cadeau = models.BooleanField(
        default=False,
        help_text="Achat de mois offerts : la confirmation émet un code cadeau (voir payments.cadeaux) au lieu d'ouvrir un accès.",
    )
    message_cadeau = models.CharField(
        max_length=140, blank=True,
        help_text="Le mot facultatif de l'acheteur d'un cadeau, recopié sur le code à son émission.",
    )
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="transactions")
    subscription = models.ForeignKey(
        Subscription, null=True, blank=True, on_delete=models.SET_NULL, related_name="transactions",
        help_text="Renseigné une fois le paiement d'un Plan ABONNEMENT confirmé et l'abonnement activé/prolongé.",
    )
    inscription_inedite = models.ForeignKey(
        InscriptionInedite, null=True, blank=True, on_delete=models.SET_NULL, related_name="transactions",
        help_text="Renseigné avec `subscription` une fois le paiement d'un Plan ABONNEMENT inclut_inedit=True confirmé (voir _activer_acces).",
    )
    inscription_repetiteur = models.ForeignKey(
        InscriptionRepetiteur, null=True, blank=True, on_delete=models.SET_NULL, related_name="transactions",
        help_text="Renseigné une fois le paiement d'un Plan ADDON_REPETITEUR confirmé - exclusif avec `subscription` (voir _activer_acces).",
    )

    campagne = models.ForeignKey(
        Campagne, null=True, blank=True, on_delete=models.SET_NULL, related_name="transactions",
        help_text="Campagne promotionnelle qui a fait baisser le prix de cet achat (voir Plan.tarif), figée à l'initiation. Sert à mesurer ce qu'elle a rapporté.",
    )

    mois = models.PositiveSmallIntegerField(
        default=1,
        help_text="Nombre de mois d'accès achetés (plan au mois, 30 jours chacun), figé à l'initiation. 1 pour tout autre plan.",
    )
    periode_debut = models.DateTimeField(null=True, blank=True, help_text=PERIODE_PAYEE_AIDE)
    periode_fin = models.DateTimeField(null=True, blank=True, help_text=PERIODE_PAYEE_AIDE)
    amount = models.PositiveIntegerField(help_text="Montant en FCFA réellement envoyé à l'agrégateur (déjà net du crédit parrainage - voir credit_applique), capturé au moment du paiement (indépendant d'un changement de prix ultérieur).")
    credit_applique = models.PositiveIntegerField(
        default=0,
        help_text=(
            "Crédit parrainage appliqué en remise sur le prix du plan (voir "
            "subscriptions.models.solde_credit_parrainage), figé à l'initiation. "
            "Consommé pour de vrai (montant_restant décrémenté) seulement à la "
            "confirmation du paiement - voir _confirmer_succes - jamais à "
            "l'initiation, qui peut encore échouer."
        ),
    )
    phone_number = models.CharField(max_length=9)

    external_reference = models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
    provider = models.CharField(
        max_length=20, default=fournisseur_par_defaut,
        help_text="Agrégateur qui traite cette transaction (voir payments.providers), figé à la création.",
    )
    provider_reference = models.CharField(
        max_length=100, blank=True,
        help_text="Référence de la transaction chez l'agrégateur (`provider`).",
    )
    status = models.CharField(max_length=10, choices=StatutTransaction.choices, default=StatutTransaction.PENDING)
    raw_response = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = TransactionManager()

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(est_cadeau=True) | models.Q(profil__isnull=False),
                name="transaction_profil_sauf_cadeau",
            ),
        ]

    def __str__(self):
        return f"{self.user} - {self.plan} - {self.amount} FCFA ({self.status})"

    @property
    def operateur(self):
        """
        L'opérateur que l'agrégateur a reconnu pour ce numéro (« MTN », « ORANGE »), vide s'il ne l'a pas dit.
        Lu dans sa dernière réponse (demande ou statut, les deux le portent) : l'écran d'attente s'en sert pour
        dire au payeur quel code composer si la demande n'apparaît pas sur son téléphone.
        """
        brut = self.raw_response.get("operator") if isinstance(self.raw_response, dict) else None
        valeur = str(brut or "").strip().upper()
        return valeur if valeur in MobileMoneyOperator.values else ""

    @property
    def reference_recu(self):
        """Le numéro que l'agrégateur donne au paiement confirmé (« CP201027T00005 »), à citer au support."""
        brut = self.raw_response.get("code") if isinstance(self.raw_response, dict) else None
        return str(brut or "")

    def initiate(self):
        """Envoie la demande de collecte à l'agrégateur de la transaction et enregistre la référence retournée."""
        objet = "Cadeau" if self.est_cadeau else "Abonnement"
        resultat = get_provider(self.provider).initier(
            montant=self.amount,
            telephone=self.phone_number,
            description=f"{objet} {self.plan.name}" + (f" - {self.mois} mois" if self.plan.est_au_mois else ""),
            reference_interne=self.external_reference,
        )
        self.provider_reference = resultat.reference_externe
        self.raw_response = resultat.brut
        self.save(update_fields=["provider_reference", "raw_response", "updated_at"])

    def sync_status(self):
        """
        Interroge l'agrégateur pour l'état réel (jamais un webhook non vérifié) et, à la
        première transition vers SUCCESSFUL, active/prolonge l'abonnement. Idempotent -
        y compris sous concurrence : un webhook et un polling client peuvent interroger
        et traiter la même transaction en même temps, sans jamais partager la même
        instance Python, donc le simple guard ci-dessus (`self.status == SUCCESSFUL`)
        ne suffit pas à lui seul à empêcher une double activation/récompense - voir le
        verrou de ligne plus bas.
        """
        if self.status == StatutTransaction.SUCCESSFUL:
            return self

        resultat = get_provider(self.provider).verifier_statut(self.provider_reference)
        self.raw_response = resultat.brut
        self.status = resultat.statut
        self.save(update_fields=["status", "raw_response", "updated_at"])

        if self.status != StatutTransaction.SUCCESSFUL:
            return self

        return self._confirmer_succes()

    def _confirmer_succes(self):
        """
        Point d'activation partagé entre une confirmation de l'agrégateur (sync_status,
        ci-dessus) et un achat intégralement couvert par du crédit parrainage, jamais
        envoyé à un agrégateur (voir TransactionManager.creer_couverte_par_credit) - toujours
        appelé avec self.status déjà SUCCESSFUL.
        """
        if self.est_cadeau:
            return self._emettre_code_cadeau()
        with db_transaction.atomic():
            # select_for_update() : sérialise les appels concurrents sur CETTE ligne -
            # le deuxième appel bloque jusqu'à ce que le premier ait validé sa
            # transaction, puis relit un subscription_id déjà renseigné et n'agit
            # plus. Indisponible sur SQLite (utilisé pour les tests, voir
            # settings.DATABASES) : sans effet là-bas, mais le test unitaire ne
            # dépend pas d'un vrai verrou pour vérifier le contrat côté application.
            locked_qs = Transaction.objects.all()
            if connection.features.has_select_for_update:
                locked_qs = locked_qs.select_for_update()
            locked = locked_qs.get(pk=self.pk)

            if (
                locked.subscription_id is not None
                or locked.inscription_inedite_id is not None
                or locked.inscription_repetiteur_id is not None
            ):
                self.subscription = locked.subscription
                self.inscription_inedite = locked.inscription_inedite
                self.inscription_repetiteur = locked.inscription_repetiteur
                return self

            active_le = timezone.now()
            subscription, inscription_inedite, inscription_repetiteur = _activer_acces(
                self.plan, self.user, profil=locked.profil, mois=locked.mois,
            )
            if self.credit_applique:
                consommer_credit_parrainage(self.user, self.credit_applique)
            locked.subscription = subscription
            locked.inscription_inedite = inscription_inedite
            locked.inscription_repetiteur = inscription_repetiteur
            locked.periode_debut, locked.periode_fin = _periode_payee(
                self.plan, locked.mois, subscription or inscription_repetiteur,
            )
            locked.save(update_fields=[
                "subscription", "inscription_inedite", "inscription_repetiteur", "periode_debut", "periode_fin",
                "updated_at",
            ])
            self.subscription = subscription
            self.inscription_inedite = inscription_inedite
            self.inscription_repetiteur = inscription_repetiteur
            self.periode_debut, self.periode_fin = locked.periode_debut, locked.periode_fin
            # Décision du 2026-09-28 : le parrainage est un simple partage de lien, sans
            # récompense d'aucun côté (recompenser_parrainage gelée, voir
            # subscriptions.models) - rien à brancher ici.
            # Commission du revendeur éventuel du client : dans la même transaction que
            # l'activation (donc jamais une commission sans accès, ni l'inverse), mais
            # sans jamais la faire échouer - voir enregistrer_commission_securise.
            from revendeurs.services import enregistrer_commission_securise

            enregistrer_commission_securise(self)

        # Le reçu, une seule fois (la branche « déjà activé » est sortie plus haut) et hors de la transaction
        # d'activation : un succès CamPay n'envoyait rien, alors qu'il peut être constaté longtemps après que
        # le payeur a fermé la page (voir payments.rattrapage).
        montant = f"ton paiement de {self.amount} FCFA est confirmé" if self.amount else "ton achat est confirmé"
        acces = subscription or inscription_repetiteur
        _prevenir_du_paiement(
            self.user,
            f"Edukora : {montant}. {_phrase_acces(self.plan, self.mois, acces, active_le)}",
            numero_payeur=self.phone_number,
            titre="Ton accès est actif", bouton=("Commencer à réviser", settings.FRONTEND_URL),
        )
        return self

    def _emettre_code_cadeau(self):
        """
        Confirmation d'un cadeau : émet son code (voir payments.cadeaux.emettre_code), une seule fois, sous le même
        verrou de ligne que `_confirmer_succes` - un webhook et le sondage de la page qui confirment ensemble n'émettent
        qu'un code. La commission du revendeur suit l'acheteur, au paiement, comme pour un abonnement. Aucun accès n'est
        ouvert ici : il le sera à l'activation du code, sur le compte de l'enfant.
        """
        from revendeurs.services import enregistrer_commission_securise

        from . import cadeaux

        with db_transaction.atomic():
            locked_qs = Transaction.objects.all()
            if connection.features.has_select_for_update:
                locked_qs = locked_qs.select_for_update()
            locked = locked_qs.get(pk=self.pk)
            if locked.codes_cadeaux.exists():
                return self
            code = cadeaux.emettre_code(locked)
            enregistrer_commission_securise(self)

        cadeaux.prevenir_acheteur_du_code(code)
        return self


class MobileMoneyOperator(models.TextChoices):
    ORANGE = "ORANGE", "Orange Money"
    MTN = "MTN", "MTN Mobile Money"


code_marchand_validator = RegexValidator(
    regex=r"^\d{3,12}$", message="Le code marchand ne contient que des chiffres (3 à 12).",
)


def sequence_ussd_validator(valeur):
    """Une séquence à composer (* ou # au début, # à la fin, chiffres, * et #), où seuls {code} et {montant} sont
    remplacés à l'affichage. Toute autre accolade serait affichée telle quelle à l'élève."""
    reste = valeur.replace("{code}", "0").replace("{montant}", "0")
    if not re.fullmatch(r"[*#][0-9*#]*#", reste):
        raise ValidationError(
            "Séquence invalide : commence par * ou #, finit par #, ne contient que des chiffres, *, # et les "
            "repères {code} et {montant}.",
        )


class MobileMoneyAccount(models.Model):
    """
    Compte de réception configuré par un administrateur pour un opérateur - jamais
    codé en dur dans le frontend ni le backend (voir mission paiement manuel,
    section 11). `operator` unique : un seul compte affiché par opérateur, `active`
    permet de le retirer temporairement de l'étape "instructions de paiement" sans
    supprimer la configuration (ex. compte momentanément indisponible).
    """

    operator = models.CharField(max_length=10, choices=MobileMoneyOperator.choices, unique=True)
    phone_number = models.CharField(
        max_length=9, blank=True, validators=[phone_validator],
        help_text="Numéro qui reçoit un transfert. Laissé vide pour un compte marchand payé par code.",
    )
    # Compte marchand (Orange Money, MoMo Pay) : le client paie un code, pas un numéro. Il voit le nom du commerce
    # sur l'écran de confirmation de son opérateur, et le relevé marchand sert à vérifier les déclarations.
    merchant_code = models.CharField(
        "code marchand", max_length=12, blank=True, validators=[code_marchand_validator],
        help_text="Code remis par l'opérateur à l'ouverture du compte marchand. Rempli, il remplace le numéro à "
                  "l'écran de paiement.",
    )
    # La séquence de paiement marchand diffère d'un opérateur à l'autre et peut changer : elle se recopie du kit
    # remis par l'opérateur, jamais devinée dans le code.
    ussd_template = models.CharField(
        "séquence USSD", max_length=60, blank=True, validators=[sequence_ussd_validator],
        help_text="Facultatif. Séquence de paiement marchand recopiée du kit de l'opérateur, avec {code} et "
                  "{montant} à la place du code marchand et du montant. MTN (page officielle mtn.cm) : "
                  "*126*4*{code}*{montant}#. Orange : séquence non confirmée, laisser vide tant que le kit "
                  "d'Orange ne la donne pas. Vide : l'élève ouvre le menu de l'opérateur et saisit le code lui-même.",
    )
    account_name = models.CharField(max_length=150, help_text="Nom du bénéficiaire affiché à l'utilisateur.")
    active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "compte Mobile Money"
        verbose_name_plural = "comptes Mobile Money"
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(phone_number="") | ~models.Q(merchant_code=""),
                name="mobilemoneyaccount_numero_ou_code_marchand",
            ),
        ]

    def __str__(self):
        if self.merchant_code:
            return f"{self.get_operator_display()} - code marchand {self.merchant_code}"
        return f"{self.get_operator_display()} - {self.phone_number}"

    def clean(self):
        super().clean()
        if not self.phone_number and not self.merchant_code:
            raise ValidationError("Renseigne un numéro ou un code marchand.")
        if self.ussd_template and not self.merchant_code:
            raise ValidationError({"ussd_template": "La séquence USSD ne sert qu'avec un code marchand."})


class ManualPaymentStatus(models.TextChoices):
    PENDING = "PENDING", "En attente"
    APPROVED = "APPROVED", "Validé"
    REJECTED = "REJECTED", "Rejeté"


class ManualPaymentRejectReason(models.TextChoices):
    TRANSACTION_INTROUVABLE = "TRANSACTION_INTROUVABLE", "Transaction introuvable"
    MONTANT_INCORRECT = "MONTANT_INCORRECT", "Montant incorrect"
    TRANSACTION_DEJA_UTILISEE = "TRANSACTION_DEJA_UTILISEE", "Transaction déjà utilisée"
    MAUVAIS_OPERATEUR = "MAUVAIS_OPERATEUR", "Mauvais opérateur"
    PAIEMENT_NON_RECU = "PAIEMENT_NON_RECU", "Paiement non reçu"
    INFORMATIONS_INCOHERENTES = "INFORMATIONS_INCOHERENTES", "Informations incohérentes"
    AUTRE = "AUTRE", "Autre"


class ManualPaymentAlreadyReviewed(Exception):
    """
    Levée quand approve()/reject() est appelé sur une ligne qui n'est déjà plus
    PENDING - double-clic admin, deux administrateurs concurrents, ou tentative de
    re-décider un paiement déjà tranché. Jamais une simple no-op silencieuse : on
    veut que l'appelant (ManualPaymentAdmin.save_model) puisse le signaler
    explicitement plutôt que de laisser croire qu'une action vient d'avoir lieu.
    """


def _manual_payment_proof_path(instance, filename):
    return f"manual_payments/{instance.user_id}/{uuid.uuid4()}_{filename}"


def _notifier_utilisateur(phone_number, message):
    """Seul canal sortant vers l'utilisateur dans Edukora - voir users.sms_backends,
    déjà utilisé pour l'OTP. Pas de nouveau système de notification créé ici."""
    from users.sms_backends import get_sms_backend

    get_sms_backend().send(phone_number, message)


def _courriel_de_paiement(user, message, *, titre, bouton=None, raison=None):
    """Le reçu par e-mail : le texte du SMS, sans son préfixe « Edukora : » (le bandeau porte déjà le nom), dans le
    gabarit commun (voir edtech_cm.courriel)."""
    texte = message.removeprefix("Edukora : ")
    texte = texte[:1].upper() + texte[1:]
    texte = re.sub(r"\b(\d{4,}) FCFA", lambda m: f"{courriel.montant_fcfa(m.group(1))} FCFA", texte)
    return courriel.Courriel(
        courriel.FR, salutation=courriel.salutation(user), titre=titre, apercu=texte,
        bouton=bouton or (f"Ouvrir {settings.SITE_NAME}", settings.FRONTEND_URL),
        raison=raison or f"Tu reçois ce message pour suivre un paiement fait depuis ton compte {settings.SITE_NAME}.",
    ).paragraphe(texte)


def _prevenir_du_paiement(
    user, message, *, numero_payeur="", titre="Ton paiement", bouton=None, sujet=None, raison=None,
):
    """
    Prévient le payeur d'une étape de son paiement (déclaration reçue, validée, rejetée, paiement confirmé).

    - SMS au numéro du compte, à défaut au numéro qui a payé : un compte ouvert par e-mail ou par Google n'a
      pas de numéro, et l'écran promet pourtant un SMS (le message partait dans le vide, ou faisait échouer
      l'envoi).
    - E-mail en plus quand l'adresse est confirmée : c'est le reçu que l'on retrouve.

    Jamais bloquant : la déclaration est enregistrée, l'accès est activé ; un fournisseur de SMS en panne ne
    doit ni renvoyer une erreur 500 à quelqu'un qui vient de payer, ni annuler une validation.
    """
    numero = user.phone_number or numero_payeur
    if numero:
        try:
            _notifier_utilisateur(numero, message)
        except Exception:
            logger.exception("SMS de paiement non envoyé au compte %s", user.pk)
    if user.email and getattr(user, "email_verified", False):
        try:
            recu = _courriel_de_paiement(user, message, titre=titre, bouton=bouton, raison=raison)
            email = EmailMultiAlternatives(
                sujet or f"Ton paiement {settings.SITE_NAME}", recu.texte(), None, [user.email],
                reply_to=[settings.SUPPORT_EMAIL],
            )
            email.attach_alternative(recu.html(), "text/html")
            email.send(fail_silently=False)
        except Exception:
            logger.exception("E-mail de paiement non envoyé au compte %s", user.pk)


class ManualPaymentManager(models.Manager):
    def declare(self, *, user, plan, operator, amount_declared, payer_phone_number,
                transaction_reference, paid_at=None, proof=None, ip=None, profil=None,
                paye_par_revendeur=False, mois=1):
        """
        Point d'entrée unique de la déclaration utilisateur. `amount_expected` est
        TOUJOURS recalculé depuis `plan.effective_price()` ici - jamais accepté depuis
        le client, qui pourrait sinon déclarer n'importe quel montant pour un cursus à
        5000 FCFA (voir mission, section 8). `effective_price()` plutôt que `price` brut :
        le prix réel tient compte de la campagne en cours (voir subscriptions.models.Plan.effective_price),
        le prix attendu doit refléter la même règle que celle appliquée au paiement Campay. La référence est normalisée
        (espace/casse) pour empêcher un contournement trivial de la contrainte d'unicité.
        """
        reference = (transaction_reference or "").strip().upper()
        profil = profil or user.profils.first()
        # Campagne de la déclaration : celle en cours, ou celle qui vient de finir si le parent a payé
        # au prix affiché puis déclaré après la date limite (voir CampagneManager.pour_declaration).
        tarif = plan.tarif(campagne=Campagne.objects.pour_declaration(paid_at=paid_at), mois=mois)

        payment = self.create(
            user=user, plan=plan, operator=operator, profil=profil, campagne=tarif.campagne, mois=mois,
            amount_expected=tarif.prix, amount_declared=amount_declared,
            payer_phone_number=payer_phone_number, transaction_reference=reference,
            paid_at=paid_at, proof=proof, declared_ip=ip, paye_par_revendeur=paye_par_revendeur,
        )
        _prevenir_du_paiement(
            user,
            f"Edukora : ta déclaration de paiement de {payment.amount_declared} FCFA ({_libelle_achat(plan, mois)}) "
            "a bien été enregistrée. Elle est en cours de vérification par notre équipe.",
            numero_payeur=payment.payer_phone_number,
            titre="Déclaration de paiement reçue",
        )
        return payment


class ManualPayment(models.Model):
    """
    Déclaration par l'utilisateur d'un paiement Mobile Money effectué manuellement
    (hors API), en attente de vérification humaine contre le SMS reçu sur le compte
    Edukora. Ne vaut jamais activation d'abonnement à elle seule - voir approve().
    """

    user = models.ForeignKey("users.User", on_delete=models.PROTECT, related_name="manual_payments")
    profil = models.ForeignKey(
        "users.Profil", on_delete=models.PROTECT, related_name="manual_payments",
        help_text="L'enfant pour qui cet achat est fait - voir payments.views.declare_manual_payment.",
    )
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="manual_payments")
    subscription = models.ForeignKey(
        Subscription, null=True, blank=True, on_delete=models.SET_NULL, related_name="manual_payments",
        help_text="Renseigné une fois un paiement de Plan ABONNEMENT approuvé et l'abonnement activé/prolongé.",
    )
    inscription_inedite = models.ForeignKey(
        InscriptionInedite, null=True, blank=True, on_delete=models.SET_NULL, related_name="manual_payments",
        help_text="Renseigné avec `subscription` une fois un paiement de Plan ABONNEMENT inclut_inedit=True approuvé.",
    )
    inscription_repetiteur = models.ForeignKey(
        InscriptionRepetiteur, null=True, blank=True, on_delete=models.SET_NULL, related_name="manual_payments",
        help_text="Renseigné une fois un paiement de Plan ADDON_REPETITEUR approuvé - exclusif avec `subscription`.",
    )

    campagne = models.ForeignKey(
        Campagne, null=True, blank=True, on_delete=models.SET_NULL, related_name="manual_payments",
        help_text="Campagne promotionnelle dont le prix a été attendu pour cette déclaration (voir Campagne.objects.pour_declaration).",
    )

    operator = models.CharField(max_length=10, choices=MobileMoneyOperator.choices)
    mois = models.PositiveSmallIntegerField(
        default=1,
        help_text="Nombre de mois d'accès achetés (plan au mois, 30 jours chacun), figé à la déclaration. 1 pour tout autre plan.",
    )
    periode_debut = models.DateTimeField(null=True, blank=True, help_text=PERIODE_PAYEE_AIDE)
    periode_fin = models.DateTimeField(null=True, blank=True, help_text=PERIODE_PAYEE_AIDE)
    amount_expected = models.PositiveIntegerField(
        help_text="Recalculé depuis plan.price au moment de la déclaration - jamais fourni par le client.",
    )
    amount_declared = models.PositiveIntegerField(help_text="Montant que l'utilisateur affirme avoir payé.")
    payer_phone_number = models.CharField(
        max_length=9, validators=[phone_validator],
        help_text="Numéro ayant réellement effectué le paiement (peut différer du compte Edukora du payeur).",
    )
    transaction_reference = models.CharField(max_length=100, help_text="Référence/numéro de transaction Mobile Money, normalisée (majuscules, sans espaces).")
    paid_at = models.DateTimeField(null=True, blank=True, help_text="Date/heure du paiement déclarée par l'utilisateur.")
    paye_par_revendeur = models.BooleanField(
        default=False,
        help_text=(
            "Le client déclare que son revendeur a avancé la somme depuis son propre numéro (accompagnement). "
            "Jamais une preuve : voir revendeurs.services.enregistrer_commission, qui vérifie le numéro payeur."
        ),
    )
    proof = models.FileField(
        upload_to=_manual_payment_proof_path, null=True, blank=True,
        help_text="Capture d'écran optionnelle du SMS de confirmation - jamais une preuve fiable à elle seule, la validation reste administrative.",
    )

    status = models.CharField(max_length=10, choices=ManualPaymentStatus.choices, default=ManualPaymentStatus.PENDING)
    rejection_reason = models.CharField(max_length=30, choices=ManualPaymentRejectReason.choices, blank=True)
    admin_comment = models.TextField(blank=True, help_text="Note interne libre de l'administrateur.")
    reviewed_by = models.ForeignKey(
        "users.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="manual_payments_reviewed",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    declared_ip = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = ManualPaymentManager()

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status"]),
            models.Index(fields=["transaction_reference"]),
        ]
        constraints = [
            # Une même référence ne peut pas être déclarée deux fois tant qu'une
            # déclaration est PENDING ou déjà APPROVED - mais une fois REJECTED, elle
            # se libère (permet de corriger une faute de frappe/un montant mal
            # déclaré sans changer de transaction réelle). Portée par opérateur, pas
            # par plan/utilisateur : couvre aussi bien la réutilisation par un autre
            # utilisateur que pour un autre cursus (voir mission, section 6).
            models.UniqueConstraint(
                fields=["operator", "transaction_reference"],
                condition=models.Q(status__in=["PENDING", "APPROVED"]),
                name="unique_active_manual_payment_reference_per_operator",
            ),
        ]

    def __str__(self):
        return f"{self.user} - {self.plan} - {self.amount_declared} FCFA ({self.status})"

    def _locked(self):
        """Recharge cette ligne verrouillée (voir la même remarque dans
        Transaction.sync_status : select_for_update() est sans effet sur SQLite,
        utilisé pour les tests, mais la logique applicative ne doit pas en dépendre)."""
        qs = ManualPayment.objects.all()
        if connection.features.has_select_for_update:
            qs = qs.select_for_update()
        return qs.get(pk=self.pk)

    def approve(self, admin_user):
        """
        PENDING -> APPROVED. Réutilise le même point de convergence que Campay
        (_activer_acces) et la même récompense de parrainage - le paiement manuel ne
        doit jamais avoir sa propre logique d'activation. Le verrou + recheck du statut
        à l'intérieur de la transaction
        protège un double-clic ou deux administrateurs validant la même ligne en
        même temps (voir mission, section 15) : le perdant lève
        ManualPaymentAlreadyReviewed plutôt que de prolonger l'abonnement deux fois.
        """
        with db_transaction.atomic():
            locked = self._locked()
            if locked.status != ManualPaymentStatus.PENDING:
                raise ManualPaymentAlreadyReviewed(
                    f"Paiement #{locked.pk} déjà traité (statut actuel : {locked.status}).",
                )

            active_le = timezone.now()
            subscription, inscription_inedite, inscription_repetiteur = _activer_acces(
                locked.plan, locked.user, profil=locked.profil, mois=locked.mois,
            )
            locked.status = ManualPaymentStatus.APPROVED
            locked.subscription = subscription
            locked.inscription_inedite = inscription_inedite
            locked.inscription_repetiteur = inscription_repetiteur
            locked.periode_debut, locked.periode_fin = _periode_payee(
                locked.plan, locked.mois, subscription or inscription_repetiteur,
            )
            locked.reviewed_by = admin_user
            locked.reviewed_at = timezone.now()
            locked.save(update_fields=[
                "status", "subscription", "inscription_inedite", "inscription_repetiteur",
                "periode_debut", "periode_fin", "reviewed_by", "reviewed_at", "updated_at",
            ])
            # Décision du 2026-09-28 : le parrain ne reçoit plus rien (recompenser_parrainage
            # gelée, voir subscriptions.models) - le paiement manuel n'applique de toute façon
            # jamais la remise filleul (voir payments.views.initiate_payment), donc rien à
            # brancher ici.
            # Commission du revendeur éventuel du client, même contrat que dans
            # Transaction._confirmer_succes : même transaction que l'activation, jamais bloquante.
            from revendeurs.services import enregistrer_commission_securise

            enregistrer_commission_securise(locked)

        _prevenir_du_paiement(
            locked.user,
            f"Edukora : ton paiement de {locked.amount_declared} FCFA est validé ! "
            f"{_phrase_acces(locked.plan, locked.mois, subscription or inscription_repetiteur, active_le)}",
            numero_payeur=locked.payer_phone_number,
            titre="Ton paiement est validé", bouton=("Commencer à réviser", settings.FRONTEND_URL),
        )
        return locked

    def reject(self, admin_user, reason, comment=""):
        """PENDING -> REJECTED. Motif obligatoire (voir ManualPaymentAdmin, qui le
        fait respecter côté formulaire) ; libère la référence pour une nouvelle
        déclaration (voir la contrainte d'unicité conditionnelle ci-dessus)."""
        with db_transaction.atomic():
            locked = self._locked()
            if locked.status != ManualPaymentStatus.PENDING:
                raise ManualPaymentAlreadyReviewed(
                    f"Paiement #{locked.pk} déjà traité (statut actuel : {locked.status}).",
                )

            locked.status = ManualPaymentStatus.REJECTED
            locked.rejection_reason = reason
            locked.admin_comment = comment
            locked.reviewed_by = admin_user
            locked.reviewed_at = timezone.now()
            locked.save(update_fields=[
                "status", "rejection_reason", "admin_comment", "reviewed_by", "reviewed_at", "updated_at",
            ])

        _prevenir_du_paiement(
            locked.user,
            f"Edukora : ton paiement de {locked.amount_declared} FCFA ({_libelle_achat(locked.plan, locked.mois)}) "
            f"a été rejeté ({locked.get_rejection_reason_display()}). "
            "Tu peux déclarer un nouveau paiement.",
            numero_payeur=locked.payer_phone_number,
            titre="Paiement non validé",
            bouton=(
                "Déclarer un nouveau paiement", f"{settings.FRONTEND_URL}/abonnement?cursus={locked.plan.cursus_id}",
            ),
        )
        return locked


class StatutCodeCadeau(models.TextChoices):
    """Déduit, jamais stocké (voir CodeCadeau.statut)."""

    A_ACTIVER = "a_activer", "À activer"
    ACTIVE = "active", "Activé"
    EXPIRE = "expire", "Expiré"
    REMPLACE = "remplace", "Remplacé par un nouveau code"
    ANNULE = "annule", "Annulé"


class CodeCadeau(models.Model):
    """
    Des mois d'abonnement offerts (voir docs-offrir/CAHIER-DES-CHARGES.md et payments.cadeaux) : un proche paie, reçoit
    ce code et le transmet ; la famille l'active sur le compte de l'élève.

    Un achat (`transaction`) a un code, deux au plus : le second remplace un premier expiré sans activation (`remplace`),
    une seule fois. Le code est au porteur : quiconque le détient peut l'activer, d'où sa lecture publique minimale.
    """

    code = models.CharField(
        max_length=8, unique=True,
        help_text="8 signes sans ambiguïté (ni 0/O, ni 1/I/L), affichés XXXX-XXXX (voir payments.cadeaux).",
    )
    transaction = models.ForeignKey(Transaction, on_delete=models.PROTECT, related_name="codes_cadeaux")
    acheteur = models.ForeignKey("users.User", on_delete=models.PROTECT, related_name="cadeaux_offerts")
    plan = models.ForeignKey(
        Plan, on_delete=models.PROTECT, related_name="codes_cadeaux",
        help_text="Le plan au mois acheté (examen et série choisis par l'acheteur).",
    )
    mois = models.PositiveSmallIntegerField(help_text="Mois offerts, 30 jours chacun.")
    message = models.CharField(max_length=140, blank=True, help_text="Le mot facultatif de l'acheteur, montré à l'activation.")
    cree_le = models.DateTimeField(auto_now_add=True)
    expire_le = models.DateTimeField(help_text="Sept jours après le paiement confirmé, ou après la demande d'un nouveau code.")
    remplace = models.OneToOneField(
        "self", null=True, blank=True, on_delete=models.PROTECT, related_name="remplacant",
        help_text="Le code expiré que celui-ci remplace. Un code qui en remplace déjà un n'ouvre plus ce droit.",
    )
    rappel_envoye_le = models.DateTimeField(
        null=True, blank=True, help_text="Rappel à l'acheteur d'un code pas encore activé (voir cadeaux.rappeler_codes_a_activer).",
    )

    active_le = models.DateTimeField(null=True, blank=True)
    beneficiaire = models.ForeignKey(
        "users.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="cadeaux_recus",
    )
    profil = models.ForeignKey(
        "users.Profil", null=True, blank=True, on_delete=models.SET_NULL, related_name="cadeaux_recus",
    )
    plan_active = models.ForeignKey(
        Plan, null=True, blank=True, on_delete=models.PROTECT, related_name="+",
        help_text="Le plan réellement activé : celui de l'achat, ou une autre série du même examen choisie par la famille.",
    )
    subscription = models.ForeignKey(
        Subscription, null=True, blank=True, on_delete=models.SET_NULL, related_name="codes_cadeaux",
    )

    annule_le = models.DateTimeField(null=True, blank=True)
    annule_par = models.ForeignKey(
        "users.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
    )

    class Meta:
        ordering = ["-cree_le"]
        verbose_name = "code cadeau"
        verbose_name_plural = "codes cadeaux"

    def __str__(self):
        return f"{self.code_affiche} - {self.plan} ({self.mois} mois, {self.get_statut_display()})"

    @property
    def code_affiche(self):
        return f"{self.code[:4]}-{self.code[4:]}"

    def statut_a(self, maintenant=None):
        maintenant = maintenant or timezone.now()
        if self.annule_le:
            return StatutCodeCadeau.ANNULE
        if self.active_le:
            return StatutCodeCadeau.ACTIVE
        if CodeCadeau.objects.filter(remplace=self).exists() if self.pk else False:
            return StatutCodeCadeau.REMPLACE
        if self.expire_le <= maintenant:
            return StatutCodeCadeau.EXPIRE
        return StatutCodeCadeau.A_ACTIVER

    @property
    def statut(self):
        return self.statut_a()

    def get_statut_display(self):
        return StatutCodeCadeau(self.statut).label

    @property
    def peut_renouveler(self):
        """Expiré sans activation, et pas déjà un remplacement : l'acheteur peut en obtenir un nouveau, une seule fois."""
        return self.statut == StatutCodeCadeau.EXPIRE and self.remplace_id is None
