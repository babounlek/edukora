"""
Offrir des mois à un élève (voir docs-offrir/CAHIER-DES-CHARGES.md, décisions du fondateur du 2026-12-02).

Un proche paie des mois d'abonnement par CamPay (`Transaction.est_cadeau`). La confirmation du paiement émet un code
(`CodeCadeau`) au lieu d'ouvrir un accès : l'enfant n'est pas connu au moment de payer. L'acheteur transmet le code ; la
famille l'active sur le compte de l'élève, qui reçoit alors ses mois, à la suite de son accès en cours s'il en a un.

Les règles tenues ici :
- prix de référence, sans campagne ni crédit parrainage (`tarif_cadeau`) ;
- trois codes à activer à la fois au plus par acheteur (`verifier_limite`) ;
- un code vaut sept jours ; expiré sans activation, l'acheteur en obtient un nouveau de sept jours, une seule fois
  (`renouveler`) ;
- à l'activation, la famille peut corriger la série, à l'intérieur du même examen et au même prix du mois
  (`plans_de_correction`) ;
- un rappel à l'acheteur au cinquième jour d'un code pas encore activé (`rappeler_codes_a_activer`).
"""
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, connection
from django.db import transaction as db_transaction
from django.utils import timezone

from edtech_cm import courriel
from subscriptions.models import DureeMode, Plan, ProductType

from .models import (
    CodeCadeau,
    StatutCodeCadeau,
    StatutTransaction,
    Transaction,
    _activer_acces,
    _libelle_achat,
    _periode_payee,
    _phrase_acces,
    _prevenir_du_paiement,
)

logger = logging.getLogger("payments")

VALIDITE = timedelta(days=7)
DELAI_RAPPEL = timedelta(days=5)
LIMITE_CODES_A_ACTIVER = 3
MESSAGE_MAX = 140
# Une demande de paiement de cadeau encore validable sur le téléphone compte dans la limite : sans elle, trois demandes
# lancées coup sur coup passeraient toutes avant qu'aucun code n'existe. Même fenêtre que payments.views.
FENETRE_DEMANDE = timedelta(minutes=10)
# Le rappel ne part qu'en journée (heure locale) : un SMS à 3 heures du matin réveille, il ne rappelle rien.
HEURE_DEBUT_RAPPEL = 8
HEURE_FIN_RAPPEL = 21

# 31 signes : ni 0/O, ni 1/I/L, qui se confondent à la lecture ou à la saisie sur un téléphone.
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
LONGUEUR = 8


class CadeauRefuse(Exception):
    """Une action sur un cadeau refusée pour une raison que l'écran sait dire (`code`)."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


# --------------------------------------------------------------------------- le code


def normaliser_code(brut):
    """« abcd-efgh », « ABCD EFGH » ou « abcdefgh » donnent « ABCDEFGH ». Rien d'autre n'est corrigé."""
    return "".join(c for c in str(brut or "").upper() if c.isalnum())


def generer_code():
    return "".join(secrets.choice(ALPHABET) for _ in range(LONGUEUR))


def lien_du_code(code):
    return f"{settings.FRONTEND_URL}/cadeau/{code.code}"


def trouver_code(brut):
    """Le code saisi ou lu dans une adresse, ou None : jamais d'exception pour une saisie fausse."""
    code = normaliser_code(brut)
    if len(code) != LONGUEUR:
        return None
    return CodeCadeau.objects.select_related("plan__cursus__country", "plan__cursus__series").filter(code=code).first()


def _creer_code(**champs):
    """Crée un CodeCadeau avec un code neuf ; retente sur la (très improbable) collision avec un code existant."""
    for _ in range(5):
        try:
            with db_transaction.atomic():
                return CodeCadeau.objects.create(code=generer_code(), **champs)
        except IntegrityError:
            continue
    raise RuntimeError("Impossible de générer un code cadeau unique.")


# --------------------------------------------------------------------------- achat


def plan_offrable(plan):
    """Seul l'abonnement au mois s'offre : c'est la formule vendue, et le code porte des mois."""
    return plan.is_active and plan.product_type == ProductType.ABONNEMENT and plan.duration_mode == DureeMode.MENSUEL


def tarif_cadeau(plan, mois):
    """Le prix de référence, sans campagne promotionnelle (décision du 2026-12-02). Le crédit parrainage ne s'y applique
    pas non plus : il sert aux enfants de l'acheteur, pas à ceux d'un autre."""
    return plan.tarif(campagne=None, mois=mois).prix


def lire_message(brut):
    """Le mot de l'acheteur : une ligne, 140 signes au plus. None s'il est trop long (l'écran le borne déjà)."""
    message = " ".join(str(brut or "").split())
    return message if len(message) <= MESSAGE_MAX else None


def codes_a_activer(user, maintenant=None):
    maintenant = maintenant or timezone.now()
    return CodeCadeau.objects.filter(
        acheteur=user, active_le__isnull=True, annule_le__isnull=True, expire_le__gt=maintenant,
    )


def places_prises(user, maintenant=None, *, sauf_transaction=None):
    """Codes à activer, plus les demandes de paiement de cadeau encore validables (pas encore de code)."""
    maintenant = maintenant or timezone.now()
    demandes = Transaction.objects.filter(
        user=user, est_cadeau=True, status=StatutTransaction.PENDING, created_at__gte=maintenant - FENETRE_DEMANDE,
    )
    if sauf_transaction is not None:
        demandes = demandes.exclude(pk=sauf_transaction.pk)
    return codes_a_activer(user, maintenant).count() + demandes.count()


def verifier_limite(user, maintenant=None):
    if places_prises(user, maintenant) >= LIMITE_CODES_A_ACTIVER:
        raise CadeauRefuse(
            "limite_cadeaux",
            f"Tu as déjà {LIMITE_CODES_A_ACTIVER} codes cadeaux à activer. Un nouveau sera possible dès que l'un d'eux "
            "aura été activé ou aura expiré.",
        )


def creer_transaction_cadeau(*, user, plan, mois, phone_number, message):
    """
    La demande de paiement d'un cadeau, après la limite vérifiée sous verrou du compte : deux achats lancés en même
    temps (deux onglets) ne la franchissent pas. L'appel à l'agrégateur se fait après, hors du verrou.
    """
    from users.models import User

    with db_transaction.atomic():
        if connection.features.has_select_for_update:
            User.objects.select_for_update().filter(pk=user.pk).first()
        verifier_limite(user)
        return Transaction.objects.create(
            user=user, plan=plan, amount=tarif_cadeau(plan, mois), phone_number=phone_number,
            profil=None, est_cadeau=True, message_cadeau=message, mois=mois, campagne=None, credit_applique=0,
        )


def emettre_code(transaction, maintenant=None):
    """Le code d'un cadeau payé. Appelé une fois, sous le verrou de la transaction (voir Transaction._emettre_code_cadeau).
    Jamais refusé : la limite se vérifie avant de payer, un code payé est toujours émis."""
    maintenant = maintenant or timezone.now()
    return _creer_code(
        transaction=transaction, acheteur=transaction.user, plan=transaction.plan, mois=transaction.mois,
        message=transaction.message_cadeau, expire_le=maintenant + VALIDITE,
    )


# --------------------------------------------------------------------------- messages


def _date_limite(code):
    return courriel.date_en_clair(timezone.localtime(code.expire_le).date())


def prevenir_acheteur_du_code(code):
    transaction = code.transaction
    _prevenir_du_paiement(
        code.acheteur,
        f"Edukora : ton paiement de {transaction.amount} FCFA est confirmé. Ton code cadeau : {code.code_affiche} "
        f"({_libelle_achat(code.plan, code.mois)}), à activer avant le {_date_limite(code)} sur {lien_du_code(code)}. "
        "Envoie-le seulement à la famille de l'élève : quiconque a le code peut l'activer.",
        numero_payeur=transaction.phone_number,
        titre="Ton code cadeau", sujet=f"Ton code cadeau {settings.SITE_NAME}",
        bouton=("Voir mon code", f"{settings.FRONTEND_URL}/mes-paiements"),
        raison=f"Tu reçois ce message parce que tu as offert des mois {settings.SITE_NAME} depuis ton compte.",
    )


def _prevenir_acheteur_du_nouveau_code(code):
    _prevenir_du_paiement(
        code.acheteur,
        f"Edukora : voici ton nouveau code cadeau : {code.code_affiche} ({_libelle_achat(code.plan, code.mois)}), à "
        f"activer avant le {_date_limite(code)} sur {lien_du_code(code)}. C'est le dernier code de cet achat : s'il "
        "expire à son tour, il ne pourra plus être remplacé.",
        numero_payeur=code.transaction.phone_number,
        titre="Ton nouveau code cadeau", sujet=f"Ton nouveau code cadeau {settings.SITE_NAME}",
        bouton=("Voir mon code", f"{settings.FRONTEND_URL}/mes-paiements"),
        raison=f"Tu reçois ce message parce que tu as offert des mois {settings.SITE_NAME} depuis ton compte.",
    )


def _prevenir_de_l_activation(code, active_le):
    """Au bénéficiaire, son accès et ses deux dates ; à l'acheteur, que son cadeau est arrivé - sans le prénom ni le
    compte de l'enfant."""
    _prevenir_du_paiement(
        code.beneficiaire,
        f"Edukora : on t'a offert {code.mois} mois. "
        f"{_phrase_acces(code.plan_active, code.mois, code.subscription, active_le)}",
        titre="Ton accès est actif", sujet=f"Tes mois offerts {settings.SITE_NAME}",
        bouton=("Commencer à réviser", settings.FRONTEND_URL),
        raison=f"Tu reçois ce message parce qu'un code cadeau vient d'être activé sur ton compte {settings.SITE_NAME}.",
    )
    if code.acheteur_id != code.beneficiaire_id:
        _prevenir_du_paiement(
            code.acheteur,
            f"Edukora : ton code cadeau {code.code_affiche} a été activé le "
            f"{courriel.date_en_clair(timezone.localtime(active_le).date())}. Merci pour ce cadeau !",
            numero_payeur=code.transaction.phone_number,
            titre="Ton cadeau a été activé", sujet=f"Ton cadeau {settings.SITE_NAME} a été activé",
            bouton=("Voir mes cadeaux", f"{settings.FRONTEND_URL}/mes-paiements"),
            raison=f"Tu reçois ce message parce que tu as offert des mois {settings.SITE_NAME} depuis ton compte.",
        )


# --------------------------------------------------------------------------- activation


def plans_de_correction(code):
    """
    Les plans vers lesquels la famille peut corriger la série à l'activation : même pays, même examen, abonnement au
    mois au même prix du mois, et assez de mois avant l'examen pour ceux offerts. Le plan acheté en fait toujours
    partie, même si l'examen s'est rapproché depuis l'achat : on n'enlève jamais un mois payé.
    """
    cursus = code.plan.cursus
    autres = (
        Plan.objects.filter(
            is_active=True, product_type=ProductType.ABONNEMENT, duration_mode=DureeMode.MENSUEL,
            cursus__country_id=cursus.country_id, cursus__examen=cursus.examen, price=code.plan.price,
        )
        .exclude(pk=code.plan_id)
        .select_related("cursus__country", "cursus__series")
    )
    return [code.plan, *(p for p in autres if p.mois_valide(code.mois))]


def activer(code, *, user, profil, plan=None, maintenant=None):
    """
    Active `code` pour `profil` (un enfant du compte `user`) : ouvre ou prolonge son accès à `plan` (le plan acheté par
    défaut, ou une autre série du même examen, voir `plans_de_correction`). Sous verrou du code : deux activations
    simultanées n'ouvrent qu'un accès. Lève CadeauRefuse.
    """
    if getattr(user, "est_invite", False):
        raise CadeauRefuse("compte_requis", "Crée ton compte pour activer ce code.")
    if profil is None or profil.compte_id != user.pk:
        raise CadeauRefuse("profil_invalide", "Profil introuvable.")

    with db_transaction.atomic():
        qs = CodeCadeau.objects.select_related("plan__cursus", "transaction")
        if connection.features.has_select_for_update:
            qs = qs.select_for_update(of=("self",))
        verrouille = qs.get(pk=code.pk)
        statut = verrouille.statut_a(maintenant)
        if statut != StatutCodeCadeau.A_ACTIVER:
            raise CadeauRefuse(f"code_{statut}", _MESSAGES_STATUT[statut])

        plan_active = plan or verrouille.plan
        if plan_active.pk != verrouille.plan_id and plan_active.pk not in {p.pk for p in plans_de_correction(verrouille)}:
            raise CadeauRefuse("serie_refusee", "Cette série ne peut pas recevoir ce code.")

        active_le = timezone.now()
        subscription, inscription_inedite, _ = _activer_acces(plan_active, user, profil=profil, mois=verrouille.mois)
        verrouille.active_le = active_le
        verrouille.beneficiaire = user
        verrouille.profil = profil
        verrouille.plan_active = plan_active
        verrouille.subscription = subscription
        verrouille.save(update_fields=["active_le", "beneficiaire", "profil", "plan_active", "subscription"])

        # La période que cet achat a payée, sur la transaction de l'acheteur, comme pour un paiement (voir
        # _periode_payee) : elle n'est connue qu'ici.
        transaction = verrouille.transaction
        transaction.subscription = subscription
        transaction.inscription_inedite = inscription_inedite
        transaction.periode_debut, transaction.periode_fin = _periode_payee(plan_active, verrouille.mois, subscription)
        transaction.save(update_fields=["subscription", "inscription_inedite", "periode_debut", "periode_fin", "updated_at"])

    try:
        _prevenir_de_l_activation(verrouille, active_le)
    except Exception:
        logger.exception("Avis d'activation du code cadeau %s non envoyé", verrouille.pk)
    return verrouille


_MESSAGES_STATUT = {
    StatutCodeCadeau.ACTIVE: "Ce code a déjà été activé.",
    StatutCodeCadeau.EXPIRE: "Ce code a expiré. La personne qui te l'a offert peut en demander un nouveau.",
    StatutCodeCadeau.REMPLACE: "Ce code a été remplacé par un nouveau code. Demande-le à la personne qui te l'a offert.",
    StatutCodeCadeau.ANNULE: "Ce code n'est plus valable.",
}


# --------------------------------------------------------------------------- nouveau code, annulation


def renouveler(code, *, user, maintenant=None):
    """
    Un nouveau code de sept jours pour un code expiré sans activation, à la demande de son acheteur, une seule fois
    (décision du 2026-12-02) : un code qui en remplace déjà un n'ouvre plus ce droit. Ne compte pas dans la limite des
    trois codes : cet achat est déjà payé.
    """
    maintenant = maintenant or timezone.now()
    if code.acheteur_id != user.pk:
        raise CadeauRefuse("introuvable", "Code introuvable.")
    with db_transaction.atomic():
        qs = CodeCadeau.objects.all()
        if connection.features.has_select_for_update:
            qs = qs.select_for_update()
        verrouille = qs.get(pk=code.pk)
        statut = verrouille.statut_a(maintenant)
        if statut != StatutCodeCadeau.EXPIRE:
            raise CadeauRefuse(
                "pas_expire" if statut == StatutCodeCadeau.A_ACTIVER else f"code_{statut}",
                "Seul un code expiré sans avoir été activé peut être remplacé."
                if statut != StatutCodeCadeau.A_ACTIVER else "Ce code est encore valable.",
            )
        if verrouille.remplace_id is not None:
            raise CadeauRefuse(
                "deja_renouvele", "Ce code remplaçait déjà un premier code : il ne peut plus être remplacé.",
            )
        nouveau = _creer_code(
            transaction=verrouille.transaction, acheteur=verrouille.acheteur, plan=verrouille.plan, mois=verrouille.mois,
            message=verrouille.message, expire_le=maintenant + VALIDITE, remplace=verrouille,
        )
    try:
        _prevenir_acheteur_du_nouveau_code(nouveau)
    except Exception:
        logger.exception("Avis du nouveau code cadeau %s non envoyé", nouveau.pk)
    return nouveau


def annuler(code, *, admin_user):
    """Geste de l'équipe (code divulgué, fraude) : le code ne s'active plus. Sans effet sur un code déjà activé."""
    if code.active_le or code.annule_le:
        return False
    code.annule_le = timezone.now()
    code.annule_par = admin_user
    code.save(update_fields=["annule_le", "annule_par"])
    return True


def remplacer_par_l_equipe(code, *, admin_user):
    """Geste de l'équipe : annule un code encore à activer (ou constate qu'il a expiré) et émet son remplaçant de sept
    jours. Consomme le droit de l'acheteur à un nouveau code, comme `renouveler`."""
    if code.active_le or CodeCadeau.objects.filter(remplace=code).exists():
        return None
    with db_transaction.atomic():
        if not code.annule_le and code.expire_le > timezone.now():
            annuler(code, admin_user=admin_user)
        nouveau = _creer_code(
            transaction=code.transaction, acheteur=code.acheteur, plan=code.plan, mois=code.mois,
            message=code.message, expire_le=timezone.now() + VALIDITE, remplace=code,
        )
    try:
        _prevenir_acheteur_du_nouveau_code(nouveau)
    except Exception:
        logger.exception("Avis du nouveau code cadeau %s non envoyé", nouveau.pk)
    return nouveau


# --------------------------------------------------------------------------- rappel


def rappeler_codes_a_activer(maintenant=None):
    """
    Un rappel à l'acheteur, une seule fois par code, quand son code a cinq jours et n'est toujours pas activé : il a
    encore deux jours pour relancer la famille. En journée seulement. Retourne le nombre de rappels envoyés.
    """
    maintenant = maintenant or timezone.now()
    heure = timezone.localtime(maintenant).hour
    if not HEURE_DEBUT_RAPPEL <= heure < HEURE_FIN_RAPPEL:
        return 0
    dus = CodeCadeau.objects.filter(
        active_le__isnull=True, annule_le__isnull=True, rappel_envoye_le__isnull=True,
        expire_le__gt=maintenant, cree_le__lte=maintenant - DELAI_RAPPEL,
    ).select_related("acheteur", "plan", "transaction")
    envoyes = 0
    for code in dus:
        # La trace d'abord, posée seulement si personne ne l'a posée entre-temps : jamais deux rappels.
        if not CodeCadeau.objects.filter(pk=code.pk, rappel_envoye_le__isnull=True).update(rappel_envoye_le=maintenant):
            continue
        try:
            _prevenir_du_paiement(
                code.acheteur,
                f"Edukora : ton code cadeau {code.code_affiche} ({_libelle_achat(code.plan, code.mois)}) n'a pas encore "
                f"été activé. Il reste valable jusqu'au {_date_limite(code)} : rappelle-le à la famille de l'élève. "
                f"Lien : {lien_du_code(code)}",
                numero_payeur=code.transaction.phone_number,
                titre="Ton code cadeau attend", sujet=f"Ton code cadeau {settings.SITE_NAME} attend",
                bouton=("Voir mon code", f"{settings.FRONTEND_URL}/mes-paiements"),
                raison=f"Tu reçois ce message parce que tu as offert des mois {settings.SITE_NAME} depuis ton compte.",
            )
            envoyes += 1
        except Exception:
            logger.exception("Rappel du code cadeau %s non envoyé", code.pk)
    return envoyes
