"""
Neuf sujets de chimie du Probatoire (série A de 2014 à 2019, C en 2004, E en 2000 et 2003) étaient rangés sous
l'ancienne matière Physique-Chimie, alors que leur titre dit « Chimie ». Ils passent sous Chimie, avec les questions de
quiz tirées d'eux seuls. Sans cela, ces annales disparaîtraient de la séance du jour du Probatoire A, maintenant que la
Physique-Chimie ne compte plus comme matière de l'examen (voir quiz.matieres.MATIERES_REMPLACEES).

Restent sous Physique-Chimie les vrais sujets combinés du BAC (1995 à 1997, 2011, 2017), les questions tirées d'eux, et
celles qui n'ont pas de source. Les thèmes ne bougent pas : un thème n'appartient à aucune matière.

Retour en arrière sans effet : rien ne distingue plus ensuite ces neuf sujets des autres sujets de Chimie.
"""
from django.db import migrations


def ranger_sous_chimie(apps, schema_editor):
    Subject = apps.get_model("catalog", "Subject")
    Lesson = apps.get_model("catalog", "Lesson")
    Exercise = apps.get_model("catalog", "Exercise")
    CompetenceItem = apps.get_model("quiz", "CompetenceItem")
    for ancienne in Subject.objects.filter(code="PHYSIQUE_CHIMIE", country__code__iexact="cm"):
        chimie = Subject.objects.filter(country_id=ancienne.country_id, code="CHIMIE").first()
        if chimie is None:
            continue
        epreuves = list(Lesson.objects.filter(subject=ancienne, title__startswith="Chimie ").values_list("id", flat=True))
        if not epreuves:
            continue
        exercices = set(Exercise.objects.filter(lesson_id__in=epreuves).values_list("id", flat=True))
        items = [
            item.id
            for item in CompetenceItem.objects.filter(subject=ancienne).prefetch_related("source_exercises")
            if (sources := {exercice.id for exercice in item.source_exercises.all()}) and sources <= exercices
        ]
        Lesson.objects.filter(id__in=epreuves).update(subject=chimie)
        CompetenceItem.objects.filter(id__in=items).update(subject=chimie)


class Migration(migrations.Migration):
    dependencies = [
        ("catalog", "0073_specimen_paper_gce"),
        ("quiz", "0028_gainxp_source_carte"),
    ]

    operations = [migrations.RunPython(ranger_sous_chimie, migrations.RunPython.noop)]
