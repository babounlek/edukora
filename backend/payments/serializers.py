from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from rest_framework import serializers

from subscriptions.models import Campagne, Plan
from subscriptions.serializers import PlanSerializer
from users.ip import client_ip
from users.models import phone_validator
from users.phone import to_e164, to_local
from users.profils import profil_actif

from .models import ManualPayment, MobileMoneyAccount, MobileMoneyOperator, Transaction

# Capture du SMS de confirmation jointe à une déclaration (facultative).
PREUVE_TAILLE_MAX = 5 * 1024 * 1024
_JPEG = (b"\xff\xd8\xff",)
PREUVE_SIGNATURES = {
    "jpg": _JPEG,
    "jpeg": _JPEG,
    "png": (b"\x89PNG\r\n\x1a\n",),
    "webp": (b"RIFF",),
    "pdf": (b"%PDF-",),
}
PREUVE_EXTENSIONS = frozenset(PREUVE_SIGNATURES)


class PayerPhoneField(serializers.CharField):
    """
    Numéro du payeur Mobile Money. Stocké au format local à 9 chiffres, contrairement
    à users.User.phone_number passé en E.164 : ce n'est pas un identifiant de compte
    mais une donnée de transaction, transmise telle quelle à l'opérateur, et la
    convertir imposerait une migration au chemin de paiement sans rien y gagner.

    Accepte néanmoins les deux formats en entrée et normalise vers le format local :
    un appelant qui transmet `user.phone_number` (désormais E.164) est légitime, et
    le refuser produirait un 400 incompréhensible côté élève.
    """

    def __init__(self, **kwargs):
        kwargs.setdefault("max_length", 16)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        valeur = super().to_internal_value(data)
        try:
            local = to_local(to_e164(valeur))
        except DjangoValidationError:
            raise serializers.ValidationError("Numéro de téléphone invalide.")
        phone_validator(local)
        return local


class MobileMoneyAccountSerializer(serializers.ModelSerializer):
    operator_display = serializers.CharField(source="get_operator_display", read_only=True)

    class Meta:
        model = MobileMoneyAccount
        # merchant_code rempli : l'écran montre le code marchand à la place du numéro (voir ManualPaymentPanel.tsx).
        fields = ["operator", "operator_display", "phone_number", "merchant_code", "ussd_template", "account_name"]


class ManualPaymentSerializer(serializers.ModelSerializer):
    plan = PlanSerializer(read_only=True)
    operator_display = serializers.CharField(source="get_operator_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    rejection_reason_display = serializers.CharField(source="get_rejection_reason_display", read_only=True)
    profil = serializers.SerializerMethodField()

    def get_profil(self, obj):
        """L'enfant pour qui ce paiement a été fait : un parent avec deux enfants doit pouvoir distinguer ses lignes."""
        if obj.profil_id is None:
            return None
        return {"id": obj.profil_id, "prenom": obj.profil.prenom}

    class Meta:
        model = ManualPayment
        fields = [
            "id", "plan", "operator", "operator_display", "amount_expected", "amount_declared",
            "payer_phone_number", "transaction_reference", "paid_at", "status", "status_display",
            "rejection_reason", "rejection_reason_display", "created_at", "reviewed_at", "profil",
            "paye_par_revendeur", "mois", "periode_debut", "periode_fin",
        ]


class TransactionSerializer(serializers.ModelSerializer):
    """Un paiement automatique confirmé, tel que « Mes paiements » le montre (voir payments.views.list_my_transactions)."""

    plan = PlanSerializer(read_only=True)
    operator = serializers.CharField(source="operateur", read_only=True)
    reference = serializers.CharField(source="reference_recu", read_only=True)
    profil = serializers.SerializerMethodField()

    def get_profil(self, obj):
        if obj.profil_id is None:
            return None
        return {"id": obj.profil_id, "prenom": obj.profil.prenom}

    class Meta:
        model = Transaction
        fields = [
            "id", "plan", "amount", "mois", "operator", "reference", "phone_number", "created_at", "profil",
            "periode_debut", "periode_fin",
        ]


class ManualPaymentDeclareSerializer(serializers.Serializer):
    """
    Pas un ModelSerializer : `amount_expected` ne doit jamais pouvoir être fourni par
    le client, seulement recalculé depuis `plan.price` (voir mission, section 8) -
    create() délègue donc à ManualPayment.objects.declare() (models.py), qui porte
    cette règle ainsi que la normalisation de la référence et la notification SMS,
    plutôt que de dupliquer cette logique ici.
    """

    plan = serializers.PrimaryKeyRelatedField(queryset=Plan.objects.filter(is_active=True))
    operator = serializers.ChoiceField(choices=MobileMoneyOperator.choices)
    # Optionnel : le montant est connu (prix de l'offre), l'élève n'a rien à saisir - absent, il
    # vaut amount_expected. Toujours accepté s'il est fourni (anciens clients).
    amount_declared = serializers.IntegerField(min_value=1, required=False)
    payer_phone_number = PayerPhoneField()
    transaction_reference = serializers.CharField(max_length=100, allow_blank=False, trim_whitespace=True)
    paid_at = serializers.DateTimeField(required=False, allow_null=True)
    proof = serializers.FileField(required=False, allow_null=True)
    # L'enfant pour qui cet achat est fait (voir "Ajouter un enfant", AccesPage.tsx) -
    # optionnel, retombe sur le profil par défaut du compte dans ManualPayment.objects.declare
    # si absent. Un simple IntegerField plutôt qu'un PrimaryKeyRelatedField(queryset=...) :
    # la restriction "appartient au compte connecté" se vérifie contre request.user,
    # indisponible au moment où DRF construirait le queryset du champ.
    profil_id = serializers.IntegerField(required=False, allow_null=True)
    # Accompagnement : le revendeur du client a envoyé la somme depuis son numéro (voir revendeurs.services).
    paye_par_revendeur = serializers.BooleanField(required=False, default=False)
    # Nombre de mois achetés (plan au mois) : borné par Plan.mois_max dans validate, jamais fait confiance.
    mois = serializers.IntegerField(min_value=1, required=False, default=1)

    def validate_proof(self, fichier):
        """Une capture du SMS de confirmation : une image ou un PDF, de taille raisonnable. Le champ acceptait
        n'importe quel fichier, de n'importe quel poids, sous n'importe quel nom."""
        if fichier is None:
            return fichier
        if fichier.size > PREUVE_TAILLE_MAX:
            raise serializers.ValidationError(
                f"Fichier trop lourd : {PREUVE_TAILLE_MAX // (1024 * 1024)} Mo au plus.",
            )
        extension = fichier.name.rsplit(".", 1)[-1].lower() if "." in fichier.name else ""
        if extension not in PREUVE_EXTENSIONS:
            raise serializers.ValidationError("Envoie une image (JPG, PNG, WebP) ou un PDF.")
        # Le nom ne prouve rien : on lit la signature du fichier.
        debut = fichier.read(12)
        fichier.seek(0)
        if not any(debut.startswith(signature) for signature in PREUVE_SIGNATURES[extension]):
            raise serializers.ValidationError("Ce fichier n'est pas une image ni un PDF lisible.")
        # Nom d'origine écarté du chemin de stockage : seul le type est gardé (voir _manual_payment_proof_path).
        fichier.name = f"preuve.{extension}"
        return fichier

    def validate(self, attrs):
        if not MobileMoneyAccount.objects.filter(operator=attrs["operator"], active=True).exists():
            raise serializers.ValidationError({
                "operator": "Ce moyen de paiement n'est pas disponible actuellement.",
            })
        plan = attrs["plan"]
        request = self.context["request"]
        if not plan.mois_valide(attrs["mois"]):
            maximum = plan.mois_max()
            raise serializers.ValidationError({
                "mois": (
                    f"Choisis entre 1 et {maximum} mois : au-delà, ton examen serait déjà passé."
                    if plan.est_au_mois and maximum > 1
                    else "Ce plan s'achète en une seule fois."
                ),
            })
        if attrs.get("paye_par_revendeur"):
            # Sans revendeur rattaché, la case n'a pas de sens : ignorée plutôt que refusée.
            from revendeurs.models import AttributionRevendeur

            attrs["paye_par_revendeur"] = AttributionRevendeur.objects.filter(client=request.user).exists()
        profil_id = attrs.pop("profil_id", None)
        if profil_id:
            profil = request.user.profils.filter(pk=profil_id).first()
            if profil is None:
                raise serializers.ValidationError({"profil_id": "Profil introuvable."})
            attrs["profil"] = profil
        else:
            # Sans profil explicite : l'enfant actif, pas le premier du compte (voir payments.views._resoudre_profil).
            attrs["profil"] = profil_actif(request)
        # Même campagne que ManualPayment.objects.declare (dont le délai de grâce après la date limite).
        campagne = Campagne.objects.pour_declaration(paid_at=attrs.get("paid_at"))
        prix_attendu = plan.effective_price(campagne=campagne, mois=attrs["mois"])
        attrs.setdefault("amount_declared", prix_attendu)
        if attrs["amount_declared"] < prix_attendu:
            raise serializers.ValidationError({
                "amount_declared": (
                    f"Le montant déclaré ({attrs['amount_declared']} FCFA) est inférieur au prix de "
                    f"l'offre sélectionnée ({prix_attendu} FCFA)."
                ),
            })
        return attrs

    def create(self, validated_data):
        request = self.context["request"]
        try:
            return ManualPayment.objects.declare(
                user=request.user,
                # L'adresse du client, pas celle du proxy (REMOTE_ADDR vaut l'IP du conteneur Caddy, la même
                # pour tous : trois clients d'un revendeur en 24 h déclenchaient à tort le signal de fraude
                # « même adresse », voir revendeurs.fraude).
                ip=client_ip(request),
                **validated_data,
            )
        except IntegrityError as exc:
            raise serializers.ValidationError({
                "transaction_reference": "Cette transaction a déjà été déclarée pour ce moyen de paiement.",
            }) from exc
