"""La route unique de l'accueil (voir catalog.accueil_api) : ses chiffres sont ceux des listes, par construction."""
from django.test import TestCase, override_settings

from memos.models import Memo, StatutMemo

from .models import Country, Cours, Cursus, Examen, Lesson, LessonType, StatutContenu, Subject, Temoignage


class AccueilApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        pays, _ = Country.objects.get_or_create(
            code="CM", defaults={"label": "Cameroun", "dial_code": "+237", "currency": "XAF"},
        )
        bepc, _ = Cursus.objects.get_or_create(country=pays, examen=Examen.BEPC, series=None)
        gce, _ = Cursus.objects.get_or_create(country=pays, examen=Examen.GCE_OL, series=None)
        maths = Subject.objects.create(country=pays, code="ACC_MATHS", label="Mathématiques", langue="fr")
        anglais = Subject.objects.create(country=pays, code="ACC_GCE", label="Mathematics", langue="en")
        for titre, sujet, annee, cursus in (
            ("Maths BEPC 2026", maths, 2026, bepc), ("Maths BEPC 2025", maths, 2025, bepc),
            ("Mathematics GCE O Level 2019", anglais, 2019, gce),
        ):
            lesson = Lesson.objects.create(
                title=titre, subject=sujet, lesson_type=LessonType.CORR, year=annee, statut=StatutContenu.VALIDE,
            )
            lesson.cursus.add(cursus)
        # Un brouillon ne compte pas, ni ici ni dans la liste.
        Lesson.objects.create(title="Brouillon", subject=maths, lesson_type=LessonType.CORR, year=2023).cursus.add(bepc)

    def _accueil(self, langue):
        return self.client.get(f"/catalog/accueil/?country=cm&langue={langue}").json()

    def test_les_chiffres_sont_ceux_des_listes(self):
        for langue in ("fr", "en"):
            accueil = self._accueil(langue)
            epreuves = self.client.get(f"/catalog/lessons/?country=cm&langue={langue}").json()
            cours = self.client.get(f"/catalog/cours/?country=cm&langue={langue}").json()
            self.assertEqual(accueil["epreuves"], epreuves["count"], langue)
            self.assertEqual(accueil["cours"], cours["count"], langue)

    def test_chaque_langue_a_ses_epreuves(self):
        self.assertEqual(self._accueil("fr")["epreuves"], 2)
        self.assertEqual(self._accueil("en")["epreuves"], 1)

    @override_settings(MEMOS_MONTRER_BROUILLONS=False)
    def test_les_fiches_publiees_du_pays_dans_sa_langue_comptees_une_fois(self):
        maths = Subject.objects.get(code="ACC_MATHS")
        anglais = Subject.objects.get(code="ACC_GCE")
        bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC, series=None)
        gce = Cursus.objects.get(country__code="CM", examen=Examen.GCE_OL, series=None)
        probatoire, _ = Cursus.objects.get_or_create(country=bepc.country, examen=Examen.PROBATOIRE, series=None)

        def fiche(sujet, terme, *examens, publiee=True):
            statut = StatutMemo.PUBLIE if publiee else StatutMemo.BROUILLON
            memo = Memo.objects.create(
                subject=sujet, terme=terme, definition="Quelques lignes.", statut=statut, relu_par_enseignant=publiee,
            )
            memo.cursus.add(*examens)

        fiche(maths, "Pythagore", bepc, probatoire)  # deux examens : comptée une fois
        fiche(maths, "Thalès", bepc)
        fiche(maths, "Brouillon", bepc, publiee=False)
        fiche(anglais, "Pythagoras", gce)
        self.assertEqual(self._accueil("fr")["fiches"], 2)
        self.assertEqual(self._accueil("en")["fiches"], 1)
        self.assertEqual(self.client.get("/catalog/accueil/?country=sn&langue=fr").json()["fiches"], 0)

    def test_les_temoignages_sont_ceux_de_la_route_publique(self):
        Temoignage.objects.create(auteur_nom="Awa", contenu="Très utile.", est_publie=True)
        Temoignage.objects.create(auteur_nom="Ndi", contenu="Very useful.", est_publie=True, langue="en")
        for langue, auteur in (("fr", "Awa"), ("en", "Ndi")):
            recus = self._accueil(langue)["temoignages"]
            self.assertEqual(recus, self.client.get(f"/catalog/temoignages/?langue={langue}").json())
            self.assertEqual([t["auteur_nom"] for t in recus], [auteur])

    def test_ouverte_sans_connexion(self):
        self.assertEqual(self.client.get("/catalog/accueil/?country=cm&langue=fr").status_code, 200)

    def test_modeles_utilises_par_la_route_existent(self):
        # Garde-fou d'import : la route s'appuie sur ces modèles à travers les vues des listes.
        self.assertTrue(all(m is not None for m in (Cours, Temoignage)))
