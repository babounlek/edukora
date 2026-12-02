"""
L'API d'« Offrir des mois à un élève » (voir payments.cadeaux et docs-offrir/CAHIER-DES-CHARGES.md).

- POST /payments/cadeaux/acheter/                 l'acheteur lance le paiement CamPay d'un cadeau ;
- GET  /payments/cadeaux/mine/                    ses cadeaux offerts, et les mois reçus sur ce compte ;
- POST /payments/cadeaux/<id>/nouveau-code/       un nouveau code pour un code expiré, une seule fois ;
- GET  /payments/cadeaux/consulter/<code>/        lecture publique minimale d'un code (la page /cadeau/<code>) ;
- POST /payments/cadeaux/activer/                 la famille active le code sur un enfant du compte.

Le statut du paiement se lit par /payments/status/<id>/, qui joint le code une fois le cadeau payé.
"""
from django.conf import settings
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.generics import get_object_or_404
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle

from catalog.serializers import CursusSerializer
from subscriptions.models import Plan
from users.ip import client_ip
from users.parent import exiger_mode_parent, session_restreinte
from users.profils import profil_actif

from . import cadeaux
from .models import CodeCadeau, StatutCodeCadeau, StatutTransaction
from .providers import PaiementFournisseurError
from .views import (
    MESSAGES_PAYEUR, _corps_transaction, _demandes_en_attente, _lire_mois, _lire_numero, _refus_fournisseur,
    _report_provider_error,
)


class _GardeFou(SimpleRateThrottle):
    """Même interrupteur que les autres garde-fous de débit (coupé pendant `manage.py test`, voir
    settings.THROTTLE_PDF_ACTIF)."""

    def allow_request(self, request, view):
        if not getattr(settings, "THROTTLE_PDF_ACTIF", True):
            return True
        return super().allow_request(request, view)


class ConsultationCadeauThrottle(_GardeFou):
    """Lecture publique d'un code, par adresse IP : de quoi recharger la page autant qu'il faut, pas de quoi essayer
    des codes un à un (31 signes sur 8 positions, environ 850 milliards de codes)."""

    scope = "cadeau_consultation"
    rate = "30/hour"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": client_ip(request)}


class ActivationCadeauThrottle(_GardeFou):
    """Essais d'activation, par compte."""

    scope = "cadeau_activation"
    rate = "10/hour"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": f"u{request.user.pk}"}


def _refus(exc, status=400):
    return Response({"error": exc.message, "code": exc.code}, status=status)


def _cursus(plan):
    return CursusSerializer(plan.cursus).data


def _corps_code(code, maintenant=None):
    """Ce que l'acheteur voit de son code : de quoi le transmettre et suivre ce qu'il devient."""
    statut = code.statut_a(maintenant)
    return {
        "id": code.id,
        "code": code.code_affiche,
        "lien": cadeaux.lien_du_code(code),
        "statut": statut,
        "cursus": _cursus(code.plan),
        "mois": code.mois,
        "message": code.message,
        "cree_le": code.cree_le,
        "expire_le": code.expire_le,
        "active_le": code.active_le,
        "est_remplacement": code.remplace_id is not None,
        "peut_renouveler": statut == StatutCodeCadeau.EXPIRE and code.remplace_id is None,
    }


# --------------------------------------------------------------------------- achat


@api_view(["POST"])
def acheter_cadeau(request):
    if (refus := exiger_mode_parent(request)) is not None:
        return refus
    if getattr(request.user, "est_invite", False):
        return Response({"error": "Crée ton compte pour offrir des mois.", "code": "compte_requis"}, status=403)
    if not settings.CAMPAY_ACTIVE:
        return Response({"error": MESSAGES_PAYEUR["paiement_indisponible"], "code": "paiement_indisponible"}, status=503)

    plan_id = request.data.get("plan_id")
    if not plan_id or not request.data.get("phone_number"):
        return Response({"error": "Fournis plan_id et phone_number."}, status=400)
    plan = get_object_or_404(Plan, pk=plan_id, is_active=True)
    if not cadeaux.plan_offrable(plan):
        return Response({"error": "Seul l'abonnement au mois s'offre.", "code": "plan_non_offrable"}, status=400)
    phone_number, erreur = _lire_numero(request)
    if erreur is not None:
        return erreur
    mois, erreur = _lire_mois(request, plan)
    if erreur is not None:
        return erreur
    message = cadeaux.lire_message(request.data.get("message"))
    if message is None:
        return Response(
            {"error": f"Ton mot ne doit pas dépasser {cadeaux.MESSAGE_MAX} signes.", "code": "message_trop_long"},
            status=400,
        )

    # Même garde-fou que l'abonnement contre le double paiement : une demande identique encore validable sur le
    # téléphone est relue, et rendue telle quelle si elle attend toujours (voir payments.views.initiate_payment).
    if not request.data.get("nouvelle_demande"):
        precedente = _demandes_en_attente(request.user, cadeau=True).filter(
            plan=plan, phone_number=phone_number, mois=mois,
        ).first()
        if precedente is not None:
            try:
                precedente.sync_status()
            except PaiementFournisseurError as exc:
                _report_provider_error(exc, precedente)
            if precedente.status == StatutTransaction.SUCCESSFUL:
                return Response(_corps_transaction(precedente))
            if precedente.status == StatutTransaction.PENDING:
                return Response(_corps_transaction(precedente, deja_en_attente=True))

    try:
        transaction = cadeaux.creer_transaction_cadeau(
            user=request.user, plan=plan, mois=mois, phone_number=phone_number, message=message,
        )
    except cadeaux.CadeauRefuse as exc:
        return Response(
            {"error": exc.message, "code": exc.code, "limite": cadeaux.LIMITE_CODES_A_ACTIVER}, status=409,
        )

    try:
        transaction.initiate()
    except PaiementFournisseurError as exc:
        transaction.status = StatutTransaction.FAILED
        transaction.save(update_fields=["status", "updated_at"])
        _report_provider_error(exc, transaction)
        return _refus_fournisseur(exc)

    return Response(_corps_transaction(transaction))


def corps_cadeau_de_la_transaction(transaction):
    """Le code en cours d'un cadeau payé (le dernier émis), pour l'écran qui vient de sonder le paiement ; None sinon."""
    if not transaction.est_cadeau or transaction.status != StatutTransaction.SUCCESSFUL:
        return None
    code = transaction.codes_cadeaux.select_related("plan__cursus__country", "plan__cursus__series").order_by(
        "-cree_le",
    ).first()
    return _corps_code(code) if code else None


# --------------------------------------------------------------------------- suivi de l'acheteur et du bénéficiaire


@api_view(["GET"])
def mes_cadeaux(request):
    """
    `offerts` : un élément par achat, son code en cours (le remplaçant quand il y en a un), du plus récent au plus
    ancien. `recus` : les codes activés sur ce compte, avec la période qu'ils ont ouverte. Un enfant dont la session est
    restreinte ne voit pas les cadeaux offerts par le compte (ce sont des achats du parent).
    """
    maintenant = timezone.now()
    offerts = []
    if not session_restreinte(request):
        codes = (
            CodeCadeau.objects.filter(acheteur=request.user, remplacant__isnull=True)
            .select_related("plan__cursus__country", "plan__cursus__series", "transaction")
            .order_by("-transaction__created_at", "-cree_le")
        )
        for code in codes:
            corps = _corps_code(code, maintenant)
            corps["montant"] = code.transaction.amount
            offerts.append(corps)

    recus = []
    codes_recus = CodeCadeau.objects.filter(beneficiaire=request.user, active_le__isnull=False).select_related(
        "plan_active__cursus__country", "plan_active__cursus__series", "profil", "transaction",
    ).order_by("-active_le")
    if session_restreinte(request):
        codes_recus = codes_recus.filter(profil=profil_actif(request))
    for code in codes_recus:
        recus.append({
            "id": code.id,
            "cursus": _cursus(code.plan_active),
            "mois": code.mois,
            "message": code.message,
            "active_le": code.active_le,
            "profil": {"id": code.profil_id, "prenom": code.profil.prenom} if code.profil_id else None,
            "periode_debut": code.transaction.periode_debut,
            "periode_fin": code.transaction.periode_fin,
        })
    return Response({"offerts": offerts, "recus": recus, "limite": cadeaux.LIMITE_CODES_A_ACTIVER})


@api_view(["POST"])
def nouveau_code(request, code_id):
    if (refus := exiger_mode_parent(request)) is not None:
        return refus
    code = get_object_or_404(CodeCadeau.objects.select_related("transaction", "plan__cursus"), pk=code_id, acheteur=request.user)
    try:
        nouveau = cadeaux.renouveler(code, user=request.user)
    except cadeaux.CadeauRefuse as exc:
        return _refus(exc, status=409)
    nouveau = CodeCadeau.objects.select_related(
        "plan__cursus__country", "plan__cursus__series", "transaction",
    ).get(pk=nouveau.pk)
    # Même forme qu'une ligne de « Mes cadeaux » : la carte remplacée garde le montant payé.
    corps = _corps_code(nouveau)
    corps["montant"] = nouveau.transaction.amount
    return Response(corps, status=201)


# --------------------------------------------------------------------------- côté famille


@api_view(["GET"])
@permission_classes([AllowAny])
@throttle_classes([ConsultationCadeauThrottle])
def consulter_cadeau(request, code):
    """
    Lecture publique d'un code : le code est au porteur, la page /cadeau/<code> s'ouvre avant toute connexion. Pour un
    code à activer : l'examen, les mois, la date limite, le mot de l'acheteur et les séries proposables. Sinon, son
    statut seul. Jamais l'acheteur ni son numéro.
    """
    trouve = cadeaux.trouver_code(code)
    if trouve is None:
        return Response({"error": "Ce code n'existe pas. Vérifie-le.", "code": "introuvable"}, status=404)
    statut = trouve.statut
    if statut != StatutCodeCadeau.A_ACTIVER:
        return Response({"statut": statut, "code": trouve.code_affiche})
    return Response({
        "statut": statut,
        "code": trouve.code_affiche,
        "cursus": _cursus(trouve.plan),
        "plan_id": trouve.plan_id,
        "mois": trouve.mois,
        "expire_le": trouve.expire_le,
        "message": trouve.message,
        "series": [
            {"plan_id": plan.id, "cursus": _cursus(plan)} for plan in cadeaux.plans_de_correction(trouve)
        ],
    })


def _profil_vise(request):
    """L'enfant qui reçoit les mois : `profil_id` s'il est du compte, sinon le profil actif. En session enfant, toujours
    le profil actif : un enfant n'active pas un cadeau sur le compte d'un frère."""
    actif = profil_actif(request)
    profil_id = request.data.get("profil_id")
    if session_restreinte(request) or not profil_id:
        return actif
    return request.user.profils.filter(pk=profil_id).first()


@api_view(["POST"])
@throttle_classes([ActivationCadeauThrottle])
def activer_cadeau(request):
    trouve = cadeaux.trouver_code(request.data.get("code"))
    if trouve is None:
        return Response({"error": "Ce code n'existe pas. Vérifie-le.", "code": "introuvable"}, status=404)
    profil = _profil_vise(request)
    if profil is None:
        return Response({"error": "Profil introuvable.", "code": "profil_invalide"}, status=400)
    plan = None
    plan_id = request.data.get("plan_id")
    if plan_id:
        plan = Plan.objects.filter(pk=plan_id, is_active=True).select_related("cursus").first()
        if plan is None:
            return Response({"error": "Cette série ne peut pas recevoir ce code.", "code": "serie_refusee"}, status=400)
    try:
        active = cadeaux.activer(trouve, user=request.user, profil=profil, plan=plan)
    except cadeaux.CadeauRefuse as exc:
        return _refus(exc, status=403 if exc.code == "compte_requis" else 409)
    # La période que CE cadeau couvre (pour un accès prolongé : de l'ancienne fin à la nouvelle), pas toute la durée
    # de l'abonnement : c'est ce que l'écran de réussite annonce.
    transaction = active.transaction
    return Response({
        "statut": StatutCodeCadeau.ACTIVE,
        "cursus": _cursus(active.plan_active),
        "mois": active.mois,
        "profil": {"id": profil.id, "prenom": profil.prenom},
        "periode_debut": transaction.periode_debut,
        "periode_fin": transaction.periode_fin,
    })
