from datetime import timedelta

import django.utils.timezone
from django.db import migrations, models

# Date de début des accès (demande du 2026-12-02 : partout où l'on parle d'un abonnement, la date de début ET la date
# de fin). Jusque-là seule la fin était en base ; `created_at` ne suffit pas : un accès échu puis repris garde sa ligne
# (voir Subscription.extend), et sa date de création dirait « depuis mars » d'un accès repris en novembre.
#
# Reprise des lignes existantes : la période en cours est retrouvée dans les paiements qui ont activé ou prolongé
# l'accès, dans l'ordre. Un paiement arrivé après la fin connue de l'accès en ouvre une nouvelle ; avant, il la
# prolonge. La fin n'est connue que pour les plans à durée fixe ou au mois : après un paiement « Jusqu'à l'examen »
# (durée calculée le jour même, plus calculable après coup), on s'arrête à la période déjà trouvée. Sans paiement
# (accès donné depuis l'administration), le début est la création de la ligne.

JOURS_PAR_MOIS = 30


def _jours(plan, mois):
    if plan.duration_mode == "MENSUEL":
        return JOURS_PAR_MOIS * (mois or 1)
    if plan.duration_mode == "FIXE":
        return plan.duration_days
    return None


def debut_de_periode(acces, paiements):
    """`paiements` : [(moment de l'activation, durée en jours ou None)], dans n'importe quel ordre."""
    debut, fin = acces.created_at, None
    for moment, jours in sorted(paiements, key=lambda p: p[0]):
        if fin is not None and moment >= fin:
            debut = moment
        base = fin if fin is not None and moment < fin else moment
        if jours is None:
            break
        fin = base + timedelta(days=jours)
    return min(debut, acces.expires_at)


def renseigner(apps, schema_editor):
    Transaction = apps.get_model("payments", "Transaction")
    ManualPayment = apps.get_model("payments", "ManualPayment")
    for modele, champ in (
        ("Subscription", "subscription"),
        ("InscriptionInedite", "inscription_inedite"),
        ("InscriptionRepetiteur", "inscription_repetiteur"),
    ):
        Modele = apps.get_model("subscriptions", modele)
        for acces in Modele.objects.all().iterator():
            paiements = [
                (t.updated_at, _jours(t.plan, t.mois))
                for t in Transaction.objects.filter(**{champ: acces}, status="SUCCESSFUL").select_related("plan")
            ] + [
                (m.reviewed_at or m.updated_at, _jours(m.plan, m.mois))
                for m in ManualPayment.objects.filter(**{champ: acces}, status="APPROVED").select_related("plan")
            ]
            Modele.objects.filter(pk=acces.pk).update(started_at=debut_de_periode(acces, paiements))


class Migration(migrations.Migration):

    dependencies = [
        ("payments", "0015_mobilemoneyaccount_code_marchand"),
        ("subscriptions", "0027_plans_au_mois"),
    ]

    operations = [
        migrations.AddField(
            model_name="subscription",
            name="started_at",
            field=models.DateTimeField(
                default=django.utils.timezone.now,
                help_text=(
                    "Début de la période d'accès en cours, sans interruption : la première activation, ou le "
                    "réabonnement qui a suivi une expiration. Une prolongation payée avant l'échéance ne le change pas "
                    "(voir extend). Affiché avec expires_at partout où l'on parle de cet accès (« du … au … »)."
                ),
            ),
        ),
        migrations.AddField(
            model_name="inscriptioninedite",
            name="started_at",
            field=models.DateTimeField(
                default=django.utils.timezone.now, help_text="Voir Subscription.started_at - même règle.",
            ),
        ),
        migrations.AddField(
            model_name="inscriptionrepetiteur",
            name="started_at",
            field=models.DateTimeField(
                default=django.utils.timezone.now, help_text="Voir Subscription.started_at - même règle.",
            ),
        ),
        migrations.RunPython(renseigner, migrations.RunPython.noop),
    ]
