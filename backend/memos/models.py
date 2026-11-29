"""
« Fiches EduKora » : des fiches de révision toutes faites, écrites par EduKora, à côté des notes que l'élève écrit lui-même.

Une fiche = une notion à savoir par cœur (une définition d'éducation civique, par exemple), dite en quelques lignes, avec
les sessions d'examen où elle est tombée. Plus courte qu'un cours (qui a déjà sa section « La règle ») : la définition,
un exemple, et « tombé au BEPC 2018, 2019 ». L'élève peut la garder dans ses notes : elle entre alors dans sa révision
espacée, ses rappels et son partage, comme une note à lui (voir memos.services.garder_dans_les_notes).

Jamais publiée sans relecture : une fiche naît BROUILLON (extraite des corrigés déjà validés, voir
memos.extraction), un enseignant la relit, l'administrateur la publie.
"""

import re

from django.core.exceptions import ValidationError
from django.db import models

# Ce qu'une figure ne contient jamais : elle est montrée par <img> (aucun script n'y tourne), mais elle part aussi dans les
# images des publications et rien ne justifie qu'elle appelle quoi que ce soit hors d'elle-même.
_INTERDIT_DANS_UNE_FIGURE = re.compile(
    r"<\s*(script|foreignObject|iframe|object|embed|image|use)\b|\bon[a-z]+\s*=|\b(href|src)\s*=|javascript:|url\(", re.I,
)


def valider_figure(svg):
    """Une figure de fiche est un dessin SVG autonome : ni script, ni lien, ni image ou police venue d'ailleurs."""
    if not svg:
        return
    texte = svg.strip()
    if not (texte.startswith("<svg") and texte.endswith("</svg>")):
        raise ValidationError("Une figure est un SVG : elle commence par « <svg » et finit par « </svg> ».")
    if _INTERDIT_DANS_UNE_FIGURE.search(texte):
        raise ValidationError("Une figure ne contient ni script, ni événement, ni lien, ni image ou ressource extérieure.")


class StatutMemo(models.TextChoices):
    BROUILLON = "BROUILLON", "Brouillon (à relire)"
    PUBLIE = "PUBLIE", "Publiée"


class Memo(models.Model):
    subject = models.ForeignKey("catalog.Subject", on_delete=models.CASCADE, related_name="memos")
    cursus = models.ManyToManyField("catalog.Cursus", related_name="memos", help_text="Les examens que cette fiche prépare.")
    theme = models.ForeignKey(
        "catalog.Tag", null=True, blank=True, on_delete=models.SET_NULL, related_name="memos",
        help_text="Le thème de la notion : la note gardée par l'élève revient quand il retravaille ce thème.",
    )
    terme = models.CharField(max_length=160, help_text="La notion : « Scrutin », « Suffrage universel ».")
    definition = models.TextField(help_text="La définition à retenir, en quelques lignes (Markdown, formules entre $).")
    exemple = models.TextField(blank=True, help_text="Un exemple ou une précision, facultatif.")
    # Les trois champs d'une fiche de MÉTHODE (voir donnees/maths_bepc_methodes.json) ; vides pour une définition.
    piege = models.TextField(blank=True, help_text="L'erreur à éviter (Markdown, formules entre $).")
    exercice = models.TextField(blank=True, help_text="« À toi » : un exercice court, à faire sans regarder la méthode.")
    reponse = models.TextField(blank=True, help_text="La réponse de l'exercice, montrée quand l'élève la demande.")
    # Une figure aide l'élève à voir la situation (le triangle et ses côtés, le solide, le repère) : un SVG autonome,
    # montré en image avec l'exemple ou sous l'énoncé de l'exercice, sur le site comme dans les publications.
    figure_exemple = models.TextField(
        blank=True, validators=[valider_figure], help_text="La figure de l'exemple : un SVG autonome (facultatif).",
    )
    figure_exercice = models.TextField(
        blank=True, validators=[valider_figure], help_text="La figure de l'exercice « À toi » : un SVG autonome (facultatif).",
    )
    rubrique = models.CharField(
        max_length=40, blank=True, help_text="Pour ranger les fiches d'une matière : « Calcul », « Géométrie »…",
    )
    sessions = models.JSONField(
        default=list, blank=True,
        help_text='Où la notion est tombée : [{"annee": 2019, "origine": "OFFICIEL"}, …] (voir catalog.Lesson.origine).',
    )
    sources = models.ManyToManyField(
        "catalog.Lesson", blank=True, related_name="memos",
        help_text="Les épreuves dont la fiche est tirée : la trace de ce qui est affirmé.",
    )
    gratuit = models.BooleanField(default=False, help_text="Lisible sans abonnement (quelques fiches par matière).")
    statut = models.CharField(max_length=10, choices=StatutMemo.choices, default=StatutMemo.BROUILLON)
    relu_par_enseignant = models.BooleanField(default=False, help_text="Un enseignant a relu la définition.")
    modifie_a_la_main = models.BooleanField(
        default=False, help_text="Retouchée dans l'administration : l'extraction ne la réécrit plus.",
    )
    ordre = models.PositiveIntegerField(default=100, help_text="Plus petit = plus haut ; les plus souvent tombées d'abord.")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["subject_id", "ordre", "terme"]
        constraints = [models.UniqueConstraint(fields=["subject", "terme"], name="unique_memo_par_matiere_et_terme")]
        verbose_name = "fiche EduKora"
        verbose_name_plural = "fiches EduKora"

    def __str__(self):
        return f"{self.subject_id} - {self.terme}"

    def save(self, *args, **kwargs):
        # Une fiche publiée sans relecture ne peut pas exister : c'est la relecture qui autorise la publication.
        if self.statut == StatutMemo.PUBLIE and not self.relu_par_enseignant:
            self.statut = StatutMemo.BROUILLON
        super().save(*args, **kwargs)
