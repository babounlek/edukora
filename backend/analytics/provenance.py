"""
D'où viennent les visiteurs, les comptes et les abonnés : par lien marqué (`?src=whatsapp-chaine`, `utm_source`,
Facebook). Trois chiffres par provenance, sur une même fenêtre :

- les arrivées : liens marqués cliqués (évènement `arrivee_provenance`, visiteurs compris, en volume) ;
- les comptes créés dans la fenêtre et venus par ce lien (User.provenance) ;
- parmi eux, ceux qui ont déjà payé (paiement CamPay réussi ou paiement manuel validé).

Une ligne « sans lien marqué » donne le repère : les comptes arrivés directement, ou par un lien non marqué.
"""

from collections import Counter
from datetime import timedelta

from django.utils import timezone

from users.models import User

from .funnel import _ids_avec_paiement_reussi
from .models import AnalyticsEvent, EventName

SANS_LIEN = "sans lien marqué"


def _part(partie, total):
    return round(100 * partie / total, 1) if total else None


def par_provenance(jours=30, maintenant=None):
    maintenant = maintenant or timezone.now()
    depuis = maintenant - timedelta(days=jours)

    arrivees = Counter(
        p.get("source")
        for p in AnalyticsEvent.objects.filter(
            name=EventName.ARRIVEE_PROVENANCE, created_at__gte=depuis, created_at__lte=maintenant,
        ).values_list("properties", flat=True)
        if isinstance(p, dict) and p.get("source")
    )
    comptes = list(
        User.objects.filter(date_joined__gte=depuis, date_joined__lte=maintenant, est_invite=False)
        .values_list("id", "provenance")
    )
    payes = _ids_avec_paiement_reussi()
    crees = Counter(provenance or SANS_LIEN for _, provenance in comptes)
    payants = Counter(provenance or SANS_LIEN for user_id, provenance in comptes if user_id in payes)

    sources = sorted(set(arrivees) | (set(crees) - {SANS_LIEN}), key=lambda s: (-arrivees[s], -crees[s], s))
    lignes = [
        {
            "provenance": source,
            "arrivees": arrivees[source],
            "comptes": crees[source],
            "payants": payants[source],
            "part_comptes": _part(crees[source], arrivees[source]),
            "part_payants": _part(payants[source], crees[source]),
        }
        for source in sources
    ]
    lignes.append({
        "provenance": SANS_LIEN,
        "arrivees": None,
        "comptes": crees[SANS_LIEN],
        "payants": payants[SANS_LIEN],
        "part_comptes": None,
        "part_payants": _part(payants[SANS_LIEN], crees[SANS_LIEN]),
    })
    return {"jours": jours, "lignes": lignes}
