"""Aperçu des liens partagés (voir catalog.apercu_partage) : balises propres au contenu pour les
robots de WhatsApp & co., repli générique sinon, et image PNG à la demande."""
from django.test import TestCase

from .apercu_partage import LARGEUR, HAUTEUR, infos_page
from .models import Cours, Country, Lesson, LessonType, StatutContenu, Subject


class ApercuPartageTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        pays = Country.objects.create(code="cm", label="Cameroun", dial_code="+237", currency="XAF")
        cls.matiere = Subject.objects.create(country=pays, code="MATHS", label="Mathématiques")
        cls.lesson = Lesson.objects.create(
            title="Maths BAC C 2023", subject=cls.matiere, lesson_type=LessonType.CORR, year=2023, statut=StatutContenu.VALIDE,
        )
        cls.brouillon = Lesson.objects.create(
            title="Maths secrètes", subject=cls.matiere, lesson_type=LessonType.CORR, statut=StatutContenu.BROUILLON,
        )
        cls.cours = Cours.objects.create(
            external_id="cours-derivation", titre="Dériver une fonction", subject=cls.matiere,
            sous_theme="Dérivation", statut=StatutContenu.VALIDE,
        )

    def test_page_d_epreuve_porte_titre_et_image_du_contenu(self):
        html = self.client.get(f"/partage-apercu/cm/epreuves/{self.lesson.slug}").content.decode()
        self.assertIn('og:title" content="Maths BAC C 2023 - sujet et corrigé |', html)
        self.assertIn(f"/partage-image/epreuves/{self.lesson.slug}.png", html)
        self.assertIn('twitter:card" content="summary_large_image"', html)
        self.assertIn(f"/cm/epreuves/{self.lesson.slug}", html)

    def test_description_d_epreuve_elide_de_devant_une_voyelle(self):
        histoire = Subject.objects.create(country=self.matiere.country, code="HIST", label="Histoire")
        lesson = Lesson.objects.create(
            title="Histoire BEPC 2013", subject=histoire, lesson_type=LessonType.CORR, year=2013, statut=StatutContenu.VALIDE,
        )
        self.assertIn("Corrigé d'annale d'Histoire", infos_page(f"cm/epreuves/{lesson.slug}")["description"])
        self.assertIn("de Mathématiques", infos_page(f"cm/epreuves/{self.lesson.slug}")["description"])

    def test_le_lecteur_pointe_vers_la_fiche_publique(self):
        infos = infos_page(f"cours/{self.cours.slug}/lire")
        self.assertEqual(infos["chemin"], f"cours/{self.cours.slug}")

    def test_page_de_cours(self):
        html = self.client.get(f"/partage-apercu/cours/{self.cours.slug}").content.decode()
        self.assertIn('og:title" content="Dériver une fonction - cours |', html)
        self.assertIn("Cours de Mathématiques au Cameroun.", html)

    def test_contenu_non_publie_ou_inconnu_retombe_sur_l_aperçu_generique(self):
        for chemin in (f"cm/epreuves/{self.brouillon.slug}", "cm/epreuves/n-existe-pas", "cm/epreuves"):
            html = self.client.get(f"/partage-apercu/{chemin}").content.decode()
            self.assertNotIn("Maths secrètes", html)
            self.assertIn("/partage-image/defaut.png", html)

    def test_le_titre_est_echappe(self):
        piege = Lesson.objects.create(
            title='<script>alert("x")</script>', subject=self.matiere, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        )
        html = self.client.get(f"/partage-apercu/cm/epreuves/{piege.slug}").content.decode()
        self.assertNotIn("<script>", html)

    def test_image_png_aux_dimensions_attendues(self):
        from io import BytesIO

        from PIL import Image

        for url in (f"/partage-image/epreuves/{self.lesson.slug}.png", f"/partage-image/cours/{self.cours.slug}.png", "/partage-image/defaut.png"):
            reponse = self.client.get(url)
            self.assertEqual(reponse.status_code, 200, url)
            self.assertEqual(reponse["Content-Type"], "image/png")
            self.assertEqual(Image.open(BytesIO(reponse.content)).size, (LARGEUR, HAUTEUR))

    def test_image_d_un_contenu_non_publie_ou_inconnu_est_404(self):
        self.assertEqual(self.client.get(f"/partage-image/epreuves/{self.brouillon.slug}.png").status_code, 404)
        self.assertEqual(self.client.get("/partage-image/epreuves/n-existe-pas.png").status_code, 404)
        self.assertEqual(self.client.get("/partage-image/inconnu/x.png").status_code, 404)


class ApercuPartageAnglaisTests(TestCase):
    """Chaque page existe sous `/en` : l'aperçu suit le préfixe (textes, locale, canonical, image)."""

    @classmethod
    def setUpTestData(cls):
        pays = Country.objects.create(code="cm", label="Cameroun", dial_code="+237", currency="XAF")
        cls.matiere = Subject.objects.create(country=pays, code="GCE_MATHS", label="Mathematics", langue="en")
        cls.lesson = Lesson.objects.create(
            title="Maths O Level 2023", subject=cls.matiere, lesson_type=LessonType.CORR, year=2023, statut=StatutContenu.VALIDE,
        )
        cls.cours = Cours.objects.create(
            external_id="cours-algebra", titre="Solving equations", subject=cls.matiere,
            sous_theme="Algebra", statut=StatutContenu.VALIDE,
        )

    def test_la_page_d_epreuve_anglaise_est_en_anglais_et_canonique_sous_en(self):
        html = self.client.get(f"/partage-apercu/en/cm/past-papers/{self.lesson.slug}").content.decode()
        self.assertIn('<html lang="en">', html)
        self.assertIn('og:locale" content="en_GB"', html)
        self.assertIn('og:title" content="Maths O Level 2023 with solutions |', html)
        self.assertIn("Past paper with correction - Mathematics (2023)", html)
        self.assertIn(f'<link rel="canonical" href="http://localhost/en/cm/past-papers/{self.lesson.slug}">'.replace("http://localhost", self._site()), html)
        self.assertIn(f"/partage-image/epreuves/{self.lesson.slug}.png?lang=en", html)

    def test_une_ancienne_forme_francaise_sous_en_recoit_le_meme_apercu_avec_le_canonical_anglais(self):
        # Un lien /en/cm/epreuves/x déjà partagé : Caddy le redirige en 301, mais un robot qui ne suivrait pas
        # la redirection reçoit quand même l'aperçu, dont le canonical est la forme anglaise.
        html = self.client.get(f"/partage-apercu/en/cm/epreuves/{self.lesson.slug}").content.decode()
        self.assertIn('<html lang="en">', html)
        self.assertIn(f'href="{self._site()}/en/cm/past-papers/{self.lesson.slug}"', html)
        self.assertNotIn("/en/cm/epreuves/", html)

    def test_la_version_francaise_ne_change_pas(self):
        html = self.client.get(f"/partage-apercu/cm/epreuves/{self.lesson.slug}").content.decode()
        self.assertIn('<html lang="fr">', html)
        self.assertIn('og:locale" content="fr_FR"', html)
        self.assertIn("sujet en accès libre", html)
        self.assertNotIn("lang=en", html)
        self.assertNotIn("/en/", html)

    def test_cours_anglais_sans_pays_dans_le_chemin(self):
        html = self.client.get(f"/partage-apercu/en/lessons/{self.cours.slug}").content.decode()
        self.assertIn("Mathematics lesson, Cameroon. Method, worked example", html)
        self.assertIn(f"/en/lessons/{self.cours.slug}", html)
        self.assertNotIn("/en/cours/", html)

    def test_le_lecteur_anglais_pointe_vers_la_fiche_anglaise(self):
        infos = infos_page(f"en/lessons/{self.cours.slug}/read")
        self.assertEqual(infos["chemin"], f"en/lessons/{self.cours.slug}")

    def test_accueil_anglais_donne_l_apercu_generique_anglais(self):
        for chemin in ("en", "en/", "en/cm"):
            html = self.client.get(f"/partage-apercu/{chemin}").content.decode()
            self.assertIn('<html lang="en">', html, chemin)
            self.assertIn('og:locale" content="en_GB"', html, chemin)
            self.assertIn("GCE O Level and A Level past papers", html, chemin)
            self.assertIn("/partage-image/defaut.png?lang=en", html, chemin)

    def test_image_anglaise_et_par_defaut(self):
        from io import BytesIO

        from PIL import Image

        for url in (f"/partage-image/epreuves/{self.lesson.slug}.png?lang=en", "/partage-image/defaut.png?lang=en"):
            reponse = self.client.get(url)
            self.assertEqual(reponse.status_code, 200, url)
            self.assertEqual(Image.open(BytesIO(reponse.content)).size, (LARGEUR, HAUTEUR))

    @staticmethod
    def _site():
        from django.conf import settings

        return settings.FRONTEND_URL


class CarteMarqueTests(TestCase):
    """La carte porte le logo ; sans ses fichiers de marque elle se dessine quand même (jamais de 500 sur un lien partagé)."""

    def _taille(self, png):
        from io import BytesIO

        from PIL import Image

        return Image.open(BytesIO(png)).size

    def test_les_fichiers_de_marque_sont_la(self):
        from .apercu_partage import MARQUE

        for nom in ("logo-minimal.png", "logo-fr.png", "logo-en.png", "fraunces-latin-700-normal.woff",
                    "work-sans-latin-500-normal.woff", "work-sans-latin-600-normal.woff"):
            self.assertTrue((MARQUE / nom).exists(), nom)

    def test_sans_logo_ni_polices_de_marque_la_carte_se_dessine(self):
        from pathlib import Path
        from unittest import mock

        from . import apercu_partage as m

        m._logo.cache_clear()
        m._police.cache_clear()
        try:
            with mock.patch.object(m, "MARQUE", Path("/n/existe/pas")):
                for generique in (False, True):
                    self.assertEqual(self._taille(m.dessiner_carte("Titre", "Étiquette", "Public", "fr", generique)), (LARGEUR, HAUTEUR))
        finally:
            m._logo.cache_clear()
            m._police.cache_clear()

    def test_un_titre_hors_du_latin_se_dessine(self):
        from .apercu_partage import dessiner_carte

        self.assertEqual(self._taille(dessiner_carte("Équation δ = b² − 4ac", "Maths", "", "en")), (LARGEUR, HAUTEUR))


class ApercuQuizEssaiTests(TestCase):
    """Le lien d'un quiz gratuit partagé (/quiz/essai/<cursus>/<matière>/<thème>)."""

    def setUp(self):
        from quiz.tests import _make_competence_item

        from .models import Cursus, Examen, Tag

        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.theme = Tag.objects.create(name="conversion d'unités")
        for i in range(3):
            _make_competence_item(self.subject, self.cursus, theme=self.theme, numero=f"q{i}", est_vitrine=True)
        self.ids = f"{self.cursus.id}/{self.subject.id}/{self.theme.id}"

    def test_l_apercu_porte_le_theme_et_une_image_dediee(self):
        html = self.client.get(f"/partage-apercu/quiz/essai/{self.ids}").content.decode()
        self.assertIn("Quiz gratuit : conversion d&#x27;unités", html)
        self.assertIn("3 questions de Mathématiques", html)
        self.assertIn(f"/partage-image/quiz/{self.ids.replace('/', '-')}.png", html)
        self.assertIn(f'og:url" content="http', html)
        self.assertIn(f"/quiz/essai/{self.ids}", html)

    def test_l_apercu_anglais_suit_le_prefixe_et_traduit_le_canonique(self):
        html = self.client.get(f"/partage-apercu/en/quiz/trial/{self.ids}").content.decode()
        self.assertIn("Free quiz:", html)
        self.assertIn('og:locale" content="en_GB"', html)
        self.assertIn(f"/en/quiz/trial/{self.ids}", html)
        self.assertIn(".png?lang=en", html)

    def test_un_theme_payant_ou_invente_retombe_sur_la_carte_generique(self):
        from quiz.tests import _make_competence_item

        from .models import Tag

        payant = Tag.objects.create(name="theme secret payant")
        _make_competence_item(self.subject, self.cursus, theme=payant, numero="p1")
        for ids in (f"{self.cursus.id}/{self.subject.id}/{payant.id}", f"{self.cursus.id}/{self.subject.id}/999999", "0/0/0"):
            html = self.client.get(f"/partage-apercu/quiz/essai/{ids}").content.decode()
            self.assertNotIn("theme secret payant", html, ids)
            self.assertIn("/partage-image/defaut.png", html, ids)

    def test_les_pages_du_quiz_sans_identifiants_gardent_la_carte_generique(self):
        for chemin in ("quiz/essai", "quiz/essai/resultat"):
            html = self.client.get(f"/partage-apercu/{chemin}").content.decode()
            self.assertIn("/partage-image/defaut.png", html, chemin)

    def test_image_png_du_quiz(self):
        from io import BytesIO

        from PIL import Image

        reponse = self.client.get(f"/partage-image/quiz/{self.ids.replace('/', '-')}.png")
        self.assertEqual(reponse.status_code, 200)
        self.assertEqual(Image.open(BytesIO(reponse.content)).size, (LARGEUR, HAUTEUR))
        self.assertEqual(self.client.get("/partage-image/quiz/abc.png").status_code, 404)
        self.assertEqual(self.client.get("/partage-image/quiz/0-0-0.png").status_code, 404)
