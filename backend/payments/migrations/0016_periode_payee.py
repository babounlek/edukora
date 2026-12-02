from datetime import timedelta

from django.db import migrations, models

# Période d'accès payée par chaque paiement (demande du 2026-12-02 : « Mes paiements » dit, pour chaque paiement, du
# combien au combien il a payé l'accès). Fixée à l'activation à partir de maintenant (voir payments.models._periode_payee).
#
# Reprise des paiements déjà activés, accès par accès, dans l'ordre : un paiement prolonge la fin connue s'il arrive
# avant elle, sinon il repart de son propre moment. Le dernier paiement d'un accès finit à la date de fin réelle de
# l'accès. Une durée « Jusqu'à l'examen » n'est plus calculable après coup : un tel paiement, s'il n'est pas le dernier,
# reste sans période, et le suivant repart de son propre moment.

JOURS_PAR_MOIS = 30
AIDE = (
    "Période d'accès payée par CE paiement, fixée à son activation (voir _periode_payee) : affichée dans « Mes "
    "paiements ». Vide tant que le paiement n'a rien activé."
)


def _jours(plan, mois):
    if plan.duration_mode == "MENSUEL":
        return JOURS_PAR_MOIS * (mois or 1)
    if plan.duration_mode == "FIXE":
        return plan.duration_days
    return None


def periodes(paiements, fin_reelle):
    """`paiements` : [(clé, moment de l'activation, durée en jours ou None)] d'un même accès. -> {clé: (début, fin)}."""
    resultat, fin_precedente = {}, None
    ordonnes = sorted(paiements, key=lambda p: p[1])
    for rang, (cle, moment, jours) in enumerate(ordonnes):
        base = fin_precedente if fin_precedente is not None and moment < fin_precedente else moment
        dernier = rang == len(ordonnes) - 1
        if dernier:
            fin = fin_reelle
            debut = fin - timedelta(days=jours) if jours is not None else base
        elif jours is None:
            fin_precedente = None
            continue
        else:
            debut, fin = base, base + timedelta(days=jours)
        resultat[cle] = (min(debut, fin), fin)
        fin_precedente = fin
    return resultat


def renseigner(apps, schema_editor):
    Transaction = apps.get_model("payments", "Transaction")
    ManualPayment = apps.get_model("payments", "ManualPayment")
    for modele_acces, champ in (
        ("Subscription", "subscription"),
        ("InscriptionRepetiteur", "inscription_repetiteur"),
    ):
        Acces = apps.get_model("subscriptions", modele_acces)
        for acces in Acces.objects.all().iterator():
            paiements = [
                (("T", t.pk), t.updated_at, _jours(t.plan, t.mois))
                for t in Transaction.objects.filter(**{champ: acces}, status="SUCCESSFUL").select_related("plan")
            ] + [
                (("M", m.pk), m.reviewed_at or m.updated_at, _jours(m.plan, m.mois))
                for m in ManualPayment.objects.filter(**{champ: acces}, status="APPROVED").select_related("plan")
            ]
            for (sorte, pk), (debut, fin) in periodes(paiements, acces.expires_at).items():
                modele = Transaction if sorte == "T" else ManualPayment
                modele.objects.filter(pk=pk, periode_debut__isnull=True).update(periode_debut=debut, periode_fin=fin)


class Migration(migrations.Migration):

    dependencies = [
        ("payments", "0015_mobilemoneyaccount_code_marchand"),
        ("subscriptions", "0028_acces_started_at"),
    ]

    operations = [
        migrations.AddField(
            model_name="manualpayment",
            name="periode_debut",
            field=models.DateTimeField(blank=True, help_text=AIDE, null=True),
        ),
        migrations.AddField(
            model_name="manualpayment",
            name="periode_fin",
            field=models.DateTimeField(blank=True, help_text=AIDE, null=True),
        ),
        migrations.AddField(
            model_name="transaction",
            name="periode_debut",
            field=models.DateTimeField(blank=True, help_text=AIDE, null=True),
        ),
        migrations.AddField(
            model_name="transaction",
            name="periode_fin",
            field=models.DateTimeField(blank=True, help_text=AIDE, null=True),
        ),
        migrations.RunPython(renseigner, migrations.RunPython.noop),
    ]
