from django.db import migrations

# Les épreuves « sujet zéro » d'une matière anglaise (GCE) portaient le suffixe français
# « - Sujet zéro » dans leur titre : « Cinematic Art GCE A Level 2026 - Sujet zéro - Paper 1 »
# dans la liste anglaise (passe élève GCE A Level du 2026-12-04). L'ingestion écrit désormais
# « Specimen paper » pour une matière anglaise ; on aligne ici celles déjà en base. Le slug
# (donc l'URL) ne change pas.
ANCIEN = " - Sujet zéro"
NOUVEAU = " - Specimen paper"


def traduire(apps, schema_editor):
    Lesson = apps.get_model("catalog", "Lesson")
    for lesson in Lesson.objects.filter(subject__langue="en", origine="SUJET_ZERO", title__contains=ANCIEN):
        lesson.title = lesson.title.replace(ANCIEN, NOUVEAU)
        lesson.save(update_fields=["title"])


def retablir(apps, schema_editor):
    Lesson = apps.get_model("catalog", "Lesson")
    for lesson in Lesson.objects.filter(subject__langue="en", origine="SUJET_ZERO", title__contains=NOUVEAU):
        lesson.title = lesson.title.replace(NOUVEAU, ANCIEN)
        lesson.save(update_fields=["title"])


class Migration(migrations.Migration):

    dependencies = [
        ("catalog", "0072_retire_bac_2027_non_confirme"),
    ]

    operations = [
        migrations.RunPython(traduire, retablir),
    ]
