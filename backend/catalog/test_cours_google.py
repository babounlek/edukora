"""Titre et description d'un cours dans les résultats de Google (voir apercu_partage.titre_cours / description_cours
et texte_brut) : l'examen visé, le mot « cours », et le début de la règle au lieu d'une phrase identique pour tous."""
from django.test import SimpleTestCase, TestCase

from .apercu_partage import LONGUEUR_DESCRIPTION, description_cours, examen_du_cours, infos_page, titre_cours
from .models import (
    Country, Cours, Cursus, Examen, Exercise, Lesson, LessonType, RappelDeMethode, Series, StatutContenu, Subject,
)
from .texte_brut import en_texte, est_propre, extrait


class TexteBrutTests(SimpleTestCase):
    def test_formules_simples_en_texte(self):
        self.assertEqual(en_texte("L'eau $H_2O$ et $x^2 \\leq \\frac{a}{b}$."), "L'eau H₂O et x² ≤ a/b.")
        self.assertEqual(en_texte("$\\sqrt{x+1} \\times 1{,}5$"), "√(x+1) × 1,5")
        self.assertEqual(en_texte("$A^- + H_3O^+$"), "A⁻ + H₃O⁺")

    def test_une_formule_qu_on_ne_sait_pas_ecrire_rend_le_texte_impropre(self):
        self.assertFalse(est_propre(en_texte("Soit $\\vec u$ un vecteur.")))
        self.assertFalse(est_propre(en_texte("$\\int_0^1 f(x)dx$")))
        self.assertTrue(est_propre(en_texte("Un **nom** et une *liste* :\n\n- un\n- deux")))

    def test_markdown_retire_intertitres_et_tableaux(self):
        md = "**Acide fort**\n\nIl réagit totalement.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nAprès le tableau."
        self.assertEqual(en_texte(md), "Acide fort : Il réagit totalement.")
        # Une phrase qui annonce un tableau ne finit pas sur « : ».
        self.assertEqual(en_texte("Trois familles :\n\n| a |\n|---|\n| b |"), "Trois familles…")
        self.assertEqual(en_texte("**1. L'adjectif** s'accorde."), "L'adjectif s'accorde.")

    def test_extrait_coupe_apres_une_phrase_ou_un_mot(self):
        texte = "Première phrase assez longue pour compter. Seconde phrase qui déborde de la place."
        self.assertEqual(extrait(texte, 60), "Première phrase assez longue pour compter.")
        coupe = extrait("un deux trois quatre cinq six sept huit neuf dix", 20)
        self.assertTrue(coupe.endswith("…"))
        self.assertLessEqual(len(coupe), 20)
        self.assertEqual(extrait("court", 20), "court")


class CoursPourGoogleTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        pays, _ = Country.objects.get_or_create(
            code="CM", defaults={"label": "Cameroun", "dial_code": "+237", "currency": "XAF"},
        )
        serie_c = Series.objects.get_or_create(country=pays, code="C", defaults={"label": "Maths"})[0]
        serie_d = Series.objects.get_or_create(country=pays, code="D", defaults={"label": "Sciences"})[0]
        cls.bepc = Cursus.objects.get_or_create(country=pays, examen=Examen.BEPC, series=None)[0]
        cls.prob_d = Cursus.objects.get_or_create(country=pays, examen=Examen.PROBATOIRE, series=serie_d)[0]
        cls.bac_c = Cursus.objects.get_or_create(country=pays, examen=Examen.BAC, series=serie_c)[0]
        cls.bac_d = Cursus.objects.get_or_create(country=pays, examen=Examen.BAC, series=serie_d)[0]
        cls.gce = Cursus.objects.get_or_create(country=pays, examen=Examen.GCE_OL, series=None)[0]
        cls.maths = Subject.objects.create(country=pays, code="CG_MATHS", label="Mathématiques", langue="fr")
        cls.anglais = Subject.objects.create(country=pays, code="CG_ANG", label="Anglais", langue="fr")
        cls.gce_maths = Subject.objects.create(country=pays, code="CG_GCE", label="Mathematics", langue="en")
        cls.n = 0

    def _cours(self, titre, sections=(), subject=None):
        CoursPourGoogleTests.n += 1
        return Cours.objects.create(
            external_id=f"cg-{self.n}", titre=titre, subject=subject or self.maths, sections_raw=list(sections),
            statut=StatutContenu.VALIDE,
        )

    def _source(self, cours, cursus, statut=StatutContenu.VALIDE):
        """Une épreuve de ce cursus dont un exercice cite le cours (RappelDeMethode)."""
        CoursPourGoogleTests.n += 1
        lesson = Lesson.objects.create(
            title=f"Épreuve {self.n}", subject=cours.subject, lesson_type=LessonType.CORR, statut=statut,
        )
        lesson.cursus.add(cursus)
        exercice = Exercise.objects.create(lesson=lesson, numero_exercice="1", statut=StatutContenu.VALIDE)
        RappelDeMethode.objects.create(
            exercise=exercice, external_id=f"cg-rdm-{self.n}", competence="x", contenu_markdown="x", cours=cours,
        )

    # --- l'examen

    def test_examen_le_plus_frequent_parmi_les_epreuves_sources(self):
        cours = self._cours("Dérivées")
        self._source(cours, self.prob_d)
        self._source(cours, self.prob_d)
        self._source(cours, self.bepc)
        self.assertEqual(examen_du_cours(cours), "Probatoire D")

    def test_plusieurs_series_du_meme_examen_donnent_l_examen_seul(self):
        cours = self._cours("Intégrales")
        self._source(cours, self.bac_c)
        self._source(cours, self.bac_d)
        self.assertEqual(examen_du_cours(cours), "BAC")

    def test_une_epreuve_non_publiee_ne_compte_pas(self):
        cours = self._cours("Statistiques")
        self._source(cours, self.bepc)
        self._source(cours, self.bac_c, statut=StatutContenu.BROUILLON)
        self._source(cours, self.bac_c, statut=StatutContenu.BROUILLON)
        self.assertEqual(examen_du_cours(cours), "BEPC")

    def test_le_cursus_du_cours_passe_avant_ses_sources(self):
        cours = self._cours("Vecteurs")
        cours.cursus.add(self.bac_c)
        self._source(cours, self.bepc)
        self.assertEqual(examen_du_cours(cours), "BAC C")

    def test_sans_epreuve_source_pas_d_examen(self):
        self.assertIsNone(examen_du_cours(self._cours("Orphelin")))

    # --- le titre

    def test_titre_dit_cours_et_examen(self):
        cours = self._cours("Couleurs achromatiques")
        self.assertEqual(titre_cours(cours, "fr", "BEPC"), "Couleurs achromatiques - cours BEPC")
        self.assertEqual(titre_cours(cours, "fr", None), "Couleurs achromatiques - cours")
        gce = self._cours("Solving equations", subject=self.gce_maths)
        self.assertEqual(titre_cours(gce, "en", "GCE O Level"), "Solving equations - GCE O Level lesson")

    def test_titre_ne_repete_pas_le_mot_cours(self):
        self.assertEqual(titre_cours(self._cours("Cours sur les vecteurs"), "fr", "BAC"), "Cours sur les vecteurs - BAC")
        # « courses » n'est pas le mot « cours ».
        self.assertEqual(
            titre_cours(self._cours("Les courses de vitesse"), "fr", "BEPC"), "Les courses de vitesse - cours BEPC",
        )

    # --- la description

    def test_description_reprend_le_debut_de_la_regle(self):
        cours = self._cours("Acides", [
            {"type": "accroche", "contenu_markdown": "Une accroche qui ne doit pas servir ici, la règle passe avant."},
            {"type": "regle", "contenu_markdown": "Un acide fort réagit totalement avec l'eau : $AH + H_2O \\to A^- + H_3O^+$."},
        ])
        description = description_cours(cours, "fr", "BAC D")
        self.assertEqual(
            description,
            "Cours de Mathématiques pour le BAC D au Cameroun. Un acide fort réagit totalement avec l'eau : "
            "AH + H₂O → A⁻ + H₃O⁺.",
        )

    def test_regle_illisible_en_texte_passe_a_l_accroche(self):
        cours = self._cours("Produit vectoriel", [
            {"type": "accroche", "contenu_markdown": "Le produit vectoriel sert à calculer une aire ou un moment de force."},
            {"type": "regle", "contenu_markdown": "Pour $\\vec u$ et $\\vec v$, le produit $\\vec u \\wedge \\vec v$ est..."},
        ])
        self.assertIn("Le produit vectoriel sert à calculer une aire", description_cours(cours, "fr", "BAC C"))

    def test_sans_texte_utilisable_la_phrase_generique(self):
        description = description_cours(self._cours("Vide", subject=self.anglais), "fr", None)
        self.assertEqual(
            description,
            "Cours d'Anglais au Cameroun. Méthode, exemple résolu, erreurs classiques et exercices d'application.",
        )

    def test_description_en_anglais_et_jamais_trop_longue(self):
        longue = "This sentence keeps going on and on about equations " * 10
        cours = self._cours("Solving equations", [{"type": "regle", "contenu_markdown": longue}], subject=self.gce_maths)
        description = description_cours(cours, "en", "GCE O Level")
        self.assertTrue(description.startswith("Mathematics lesson for the GCE O Level in Cameroon. This sentence"))
        self.assertLessEqual(len(description), LONGUEUR_DESCRIPTION)

    # --- là où Google et les messageries les lisent

    def test_page_prerendue_et_apercu_de_partage(self):
        cours = self._cours("Couleurs achromatiques", [
            {"type": "regle", "contenu_markdown": "Une couleur achromatique est une couleur sans teinte : le blanc, le noir et les gris."},
        ])
        self._source(cours, self.bepc)
        html = self.client.get(f"/prerendu/cours/{cours.slug}/lire").content.decode()
        self.assertIn("<title>Couleurs achromatiques - cours BEPC | ", html)
        self.assertIn("<h1>Couleurs achromatiques</h1>", html)  # le titre affiché ne change pas
        self.assertIn('<meta name="description" content="Cours de Mathématiques pour le BEPC au Cameroun. Une couleur', html)
        infos = infos_page(f"cours/{cours.slug}")
        self.assertEqual(infos["titre"], "Couleurs achromatiques - cours BEPC")
        self.assertEqual(infos["titre_carte"], "Couleurs achromatiques")  # l'image garde le titre seul
        self.assertTrue(infos["description"].startswith("Cours de Mathématiques pour le BEPC au Cameroun. Une couleur"))
