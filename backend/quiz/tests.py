"""
Couvre les deux risques principaux du module : la sélection d'items (voir
quiz.services.generer_session) et la fuite de la bonne réponse avant que l'élève n'ait
répondu (voir quiz.views._question_payload) - un test de niveau ou un quiz dont la
réponse est visible dans l'onglet réseau avant d'être tentée ne vaut rien.

generer_session pioche exclusivement dans CompetenceItem depuis la bascule (voir
quiz.services._items_eligibles) : un item est rédigé dès l'origine pour se suffire
seul, contrairement à une catalog.Question qui reste un extrait fidèle d'une épreuve
réelle, pensé pour être lu dans le récit complet de son Exercise. catalog.Question
n'est donc plus jamais tirée pour une nouvelle session - _make_question et les
fixtures qui en dépendent (QuizQuestionDeletionTests, LegacyQuestionPayloadTests) ne
couvrent plus que la lecture d'un historique de sessions créées avant la bascule.
"""

import json
import random
import tempfile
from datetime import timedelta
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from django.contrib.messages import get_messages
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from access.models import LectureProgress
from analytics.models import AnalyticsEvent, EventName
from catalog.ingestion import IngestionError, read_ingestion_report
from catalog.models import (
    Cours, Country, Cursus, Difficulte, Examen, Exercise, Lesson, LessonType, Origine, Question, RappelDeMethode,
    Series, StatutContenu, Subject, Tag, TypeReponse,
)
from programme.models import Module, Savoir
from subscriptions.models import Subscription
from users.models import User

from .ingestion import ingest_competence_item, run_ingestion, select_quiz_batch
from .models import (
    CompetenceItem, CompetenceItemFigure, ModeQuiz, ObjectifMatiere, OrigineSeance, QuizAnswer, QuizQuestion, QuizSession, ResultatDeclare, RevisionSchedule,
    SeanceJournaliere, StatutFichePdf, StatutSeance,
)
from .services import (
    BUDGET_SEANCE_MINUTES, LEITNER_INTERVALS_JOURS, PARCOURS_COURS_PAR_SAVOIR_MAX, REPONSES_MIN_THEME_CONSOLIDE,
    PARCOURS_FREQUENCE_OCCURRENCES_MIN, SEUIL_MINIMUM_THEMES_PARCOURS, SUBJECTS_PARCOURS_PAR_FREQUENCE,
    SUBJECTS_PARCOURS_PAR_FREQUENCE_EXAMENS, SUBJECTS_PARCOURS_PAR_THEME_EXAMENS, TAGS_ALIAS_PARCOURS_FREQUENCE, TAGS_BLOCKLIST_PAR_MATIERE, TAGS_BLOCKLIST_PARCOURS_FREQUENCE, _poids_par_theme, construire_parcours,
    construire_parcours_par_frequence, enregistrer_resultat_pour_revision, generer_session, maitrise_par_savoir, parcours_par_theme,
    _coefficient_par_subject, _subjects_par_priorite, maitrise_par_theme, plan_du_jour, resume_parcours,
    REFUS_MAX_PAR_JOUR, _contient_quiz, ajuster_duree_seance, remplacer_seance, revisions_dues, seance_du_jour,
    seance_supplementaire, DUREE_OBJECTIF_MATIERE_JOURS, objectif_matiere_actif, raisons_de_la_seance,
    terminer_seance,
    seances_terminees_cette_semaine,
)
from .progression import etat_du_tour, progression_par_matiere, progression_par_theme
from .views import _clean_quiz_markdown, _question_payload


def _make_question(lesson, numero, difficulte=Difficulte.MOYENNE, type_reponse=TypeReponse.OUVERTE, **kwargs):
    """Fixture catalog.Question - ne sert plus qu'à couvrir la lecture de l'historique
    pré-bascule (QuizQuestion.question), plus jamais peuplé par generer_session."""
    exercise = Exercise.objects.create(lesson=lesson, numero_exercice=numero, statut=StatutContenu.VALIDE)
    question = Question.objects.create(
        exercise=exercise, numero="1", ordre=1,
        enonce_markdown=f"Énoncé {numero}.", corrige_markdown=f"Corrigé {numero}.",
        difficulte_estimee=difficulte, type_reponse=type_reponse, **kwargs,
    )
    exercise.compile_from_questions()
    return question


def _make_competence_item(
    subject, cursus, theme=None, difficulte=Difficulte.MOYENNE, type_reponse=TypeReponse.OUVERTE, numero="1",
    **kwargs,
):
    """Fixture CompetenceItem - source réelle du Mode Quiz depuis la bascule. `statut`
    par défaut à VALIDE (le seul éligible en Quiz, voir _questions_eligibles) mais
    surchageable via kwargs pour tester le verrou de qualité lui-même."""
    theme = theme or Tag.objects.create(name=f"theme-{numero}")
    kwargs.setdefault("statut", StatutContenu.VALIDE)
    item = CompetenceItem.objects.create(
        theme=theme, subject=subject,
        enonce_markdown=f"Énoncé {numero}.", corrige_markdown=f"Corrigé {numero}.",
        difficulte_estimee=difficulte, type_reponse=type_reponse, **kwargs,
    )
    item.cursus.add(*(cursus if isinstance(cursus, (list, tuple)) else [cursus]))
    return item


def _make_cours(subject, cursus=None, tags=(), titre="Cours", external_id="cours-x", **kwargs):
    """Fixture Cours minimale - sert uniquement à vérifier que la file de révision
    (quiz.views.list_revisions_dues) sait retrouver les cours déjà publiés pour un
    thème donné."""
    kwargs.setdefault("statut", StatutContenu.VALIDE)
    cours = Cours.objects.create(external_id=external_id, titre=titre, subject=subject, **kwargs)
    if cursus:
        cours.cursus.add(*(cursus if isinstance(cursus, (list, tuple)) else [cursus]))
    if tags:
        cours.tags.add(*tags)
    return cours


def _make_lesson_avec_themes(subject, cursus, title, themes_par_question):
    """Fixture Lesson OFFICIEL/VALIDE avec un Exercise et une Question par groupe de
    tags de `themes_par_question` (une liste de listes de Tag) - sert à peupler le
    corpus qu'interroge construire_parcours_par_frequence (agrégation par ÉPREUVE,
    voir sa docstring)."""
    lesson = Lesson.objects.create(
        title=title, subject=subject, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        origine=Origine.OFFICIEL,
    )
    lesson.cursus.add(cursus)
    for numero, tags in enumerate(themes_par_question, start=1):
        question = _make_question(lesson, str(numero))
        question.themes.add(*tags)
    return lesson


def _item_payload(theme="dérivation", **overrides):
    payload = {
        "external_id": "cqc-test-1",
        "theme": theme,
        "matiere": "Mathematiques",
        "cursus": [{"examen": "BAC", "serie": "C"}],
        "enonce_markdown": "Calculer la dérivée de f(x) = x^2.",
        "corrige_markdown": "f'(x) = 2x.",
        "difficulte_estimee": "MOYENNE",
        "type_reponse": "OUVERTE",
        "choix": [],
        "reponse_correcte": "",
        "source_exercises": [],
    }
    payload.update(overrides)
    return payload


def _seance_sans_quiz(profil):
    """Retire l'étape quiz de la séance du jour : « J'ai fini » ne vaut que pour une séance sans quiz (un cours, un
    exercice) - avec un quiz, c'est le quiz bouclé qui la clôt, et la clôture à la main est refusée (audit du
    2026-11-16, voir quiz.views.terminer_seance_view)."""
    for seance in SeanceJournaliere.objects.filter(profil=profil):
        seance.etapes = [etape for etape in seance.etapes if etape.get("type") != "quiz"]
        seance.save(update_fields=["etapes"])


class IngestCompetenceItemTests(TestCase):
    """quiz.ingestion.ingest_competence_item - traduit le JSON du skill
    concepteur-quiz-competence vers CompetenceItem, en réutilisant les résolveurs de
    catalog.ingestion (voir la docstring du module)."""

    def setUp(self):
        self.country = Country.objects.get(code="CM")
        self.tag = Tag.objects.create(name="dérivation")

    def test_creates_item_with_resolved_references_and_valide_statut(self):
        item, created = ingest_competence_item(_item_payload(statut="BROUILLON"), self.country)

        self.assertTrue(created)
        self.assertEqual(item.theme, self.tag)
        self.assertEqual(item.subject, Subject.objects.get(country=self.country, code="MATHS"))
        self.assertEqual(
            list(item.cursus.all()), [Cursus.objects.get(country=self.country, examen=Examen.BAC, series__code="C")],
        )
        # Toujours VALIDE à l'ingestion, même si le JSON tente d'en dire autrement (voir
        # _item_payload(statut="BROUILLON") ci-dessus, ignoré par ingest_competence_item
        # - le champ n'est même pas lu depuis data) : publié et servable en Quiz
        # immédiatement, sans revue humaine préalable - voir la docstring de
        # ingest_competence_item pour la justification.
        self.assertEqual(item.statut, StatutContenu.VALIDE)

    def test_idempotent_via_external_id(self):
        first, first_created = ingest_competence_item(_item_payload(), self.country)
        second, second_created = ingest_competence_item(_item_payload(), self.country)

        self.assertTrue(first_created)
        self.assertFalse(second_created)
        self.assertEqual(first.pk, second.pk)
        self.assertEqual(CompetenceItem.objects.count(), 1)

    def test_without_external_id_always_creates(self):
        ingest_competence_item(_item_payload(external_id=""), self.country)
        ingest_competence_item(_item_payload(external_id=""), self.country)

        self.assertEqual(CompetenceItem.objects.count(), 2)

    def test_unknown_theme_raises(self):
        with self.assertRaises(IngestionError):
            ingest_competence_item(_item_payload(theme="notion inexistante"), self.country)

    def test_theme_matched_case_insensitively_as_fallback(self):
        self.tag.delete()
        Tag.objects.create(name="Dérivation")

        item, _ = ingest_competence_item(_item_payload(theme="dérivation"), self.country)

        self.assertEqual(item.theme.name, "Dérivation")

    def test_ambiguous_theme_case_raises(self):
        # ASCII pur (pas d'accent) : le repli insensible à la casse (iexact) doit
        # rester ambigu de façon fiable quel que soit le moteur de base de données -
        # le pliage de casse Unicode de SQLite ne gère pas les caractères accentués
        # (voir "é"/"É") de la même façon que Postgres en production, contrairement à
        # la casse ASCII simple, portable entre les deux.
        self.tag.delete()
        Tag.objects.create(name="Limites")
        Tag.objects.create(name="LIMITES")

        with self.assertRaises(IngestionError):
            ingest_competence_item(_item_payload(theme="limites"), self.country)

    def test_missing_required_field_raises(self):
        payload = _item_payload()
        del payload["corrige_markdown"]
        with self.assertRaises(IngestionError):
            ingest_competence_item(payload, self.country)

    def test_qcm_choix_normalized_via_shared_resolver(self):
        # reponse_correcte donné comme texte complet plutôt que lettre - même repli
        # que catalog.ingestion._normalize_qcm_choix (réutilisé tel quel ici).
        payload = _item_payload(
            type_reponse="QCM",
            choix=[{"lettre": "a", "texte": "2x"}, {"lettre": "b", "texte": "x"}],
            reponse_correcte="2x",
        )
        item, _ = ingest_competence_item(payload, self.country)

        self.assertEqual(item.reponse_correcte, "a")

    def test_source_exercises_best_effort_ignores_unknown_ids(self):
        item, _ = ingest_competence_item(_item_payload(source_exercises=[999999]), self.country)

        self.assertEqual(item.source_exercises.count(), 0)

    def test_multiple_cursus_entries_are_deduplicated(self):
        # "C-E" se scinde en deux séries (voir catalog.ingestion._split_series) - vérifie
        # qu'on obtient bien 2 Cursus distincts, sans doublon si redemandé séparément.
        payload = _item_payload(cursus=[{"examen": "BAC", "serie": "C-E"}, {"examen": "BAC", "serie": "C"}])
        item, _ = ingest_competence_item(payload, self.country)

        series_codes = sorted(c.series.code for c in item.cursus.all())
        self.assertEqual(series_codes, ["C", "E"])


class IngestCompetenceItemSavoirOfficielTests(TestCase):
    """`savoir_officiel` (optionnel) lie le Tag `theme` résolu à son Savoir officiel -
    voir catalog.ingestion._resolve_savoir_officiel/_link_tags_to_savoir, réutilisés
    tels quels par quiz.ingestion.ingest_competence_item."""

    def setUp(self):
        self.country = Country.objects.get(code="CM")
        self.tag = Tag.objects.create(name="dérivation")
        maths = Subject.objects.get(country=self.country, code="MATHS")
        module = Module.objects.create(subject=maths, classe="Tle", serie_label="C-E", numero="25", titre="Module test")
        self.savoir = Savoir.objects.create(module=module, numero="III", intitule="Dérivation")

    def test_links_theme_to_savoir(self):
        payload = _item_payload(savoir_officiel={
            "classe": "Tle", "serie_label": "C-E", "module_numero": "25", "savoir_numero": "III",
        })
        ingest_competence_item(payload, self.country)

        self.tag.refresh_from_db()
        self.assertEqual(self.tag.savoir_officiel_id, self.savoir.pk)

    def test_absent_field_is_a_no_op(self):
        ingest_competence_item(_item_payload(), self.country)

        self.tag.refresh_from_db()
        self.assertIsNone(self.tag.savoir_officiel_id)

    def test_savoir_officiel_allows_inventing_a_brand_new_theme(self):
        # Un savoir tout juste ajouté au référentiel n'a par construction encore aucun
        # Tag - ce pipeline doit pouvoir le créer, mais seulement parce qu'il est ancré
        # à une entrée réelle du programme officiel (voir _resolve_theme, allow_create).
        payload = _item_payload(theme="Notion neuve jamais encore taguée", savoir_officiel={
            "classe": "Tle", "serie_label": "C-E", "module_numero": "25", "savoir_numero": "III",
        })

        item, created = ingest_competence_item(payload, self.country)

        self.assertTrue(created)
        self.assertEqual(item.theme.name, "Notion neuve jamais encore taguée")
        self.assertEqual(item.theme.savoir_officiel_id, self.savoir.pk)

    def test_without_savoir_officiel_still_rejects_an_unknown_theme(self):
        payload = _item_payload(theme="Notion neuve jamais encore taguée")
        with self.assertRaises(IngestionError):
            ingest_competence_item(payload, self.country)


class SelectQuizBatchSavoirAwareTests(TestCase):
    """select_quiz_batch rend visibles les savoirs officiels sans aucun contenu
    existant - _find_undercovered_competencies seule ne peut jamais les voir (rien à
    grouper) - voir quiz.ingestion._find_undercovered_savoirs_officiels."""

    def setUp(self):
        self.cm = Country.objects.get(code="CM")
        self.subject = Subject.objects.get(country=self.cm, code="MATHS")
        self.cursus_c = Cursus.objects.get(country=self.cm, examen=Examen.BAC, series__code="C")
        module = Module.objects.create(subject=self.subject, classe="Tle", serie_label="C", numero="90", titre="Module test")
        module.cursus.set([self.cursus_c])
        self.savoir = Savoir.objects.create(module=module, numero="I", intitule="Notion jamais couverte")

    def test_zero_coverage_savoir_surfaces_in_batch(self):
        requests = select_quiz_batch(self.cm)

        self.assertEqual(len(requests), 1)
        req = requests[0]
        self.assertIn("Notion jamais couverte", req["competence"])
        self.assertEqual(req["savoir_officiel"], {
            "classe": "Tle", "serie_label": "C", "module_numero": "90", "savoir_numero": "I",
        })
        self.assertEqual(req["materiel_reference"], [])

    def test_tag_already_linked_to_a_surfaced_savoir_is_not_duplicated(self):
        tag = Tag.objects.create(name="notion existante", savoir_officiel=self.savoir)
        lesson = Lesson.objects.create(
            title="x", subject=self.subject, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        )
        lesson.cursus.add(self.cursus_c)
        q = _make_question(lesson, "1")
        q.themes.add(tag)

        requests = select_quiz_batch(self.cm)

        # Un seul objet pour ce savoir, pas deux (un via le Tag historique, un via le
        # Savoir référentiel) - le signal savoir prime, voir select_quiz_batch.
        self.assertEqual(len(requests), 1)


class RunQuizIngestionTests(TestCase):
    """quiz.ingestion.run_ingestion - scan de dossier ingest/_quiz/<code_pays>/...
    (sous-dossier de l'arbre ingest/ déjà monté dans le conteneur, voir
    quiz.ingestion._country_code_from_quiz_ingest_path)."""

    def setUp(self):
        Tag.objects.create(name="dérivation")

    def test_resolves_country_from_ingest_quiz_folder_and_creates_items(self):
        with tempfile.TemporaryDirectory() as tmp:
            source_dir = Path(tmp) / "ingest" / "_quiz" / "cm" / "derivation"
            source_dir.mkdir(parents=True)
            (source_dir / "batch.json").write_text(
                json.dumps([
                    _item_payload(external_id="cqc-a"),
                    _item_payload(external_id="cqc-b"),
                ]),
                encoding="utf-8",
            )

            report = run_ingestion(Path(tmp))

        self.assertEqual(report["files_found"], 1)
        self.assertEqual(report["created"], 2)
        self.assertEqual(report["errors"], [])
        self.assertEqual(CompetenceItem.objects.count(), 2)

    def test_unknown_country_folder_is_captured_as_error_not_raised(self):
        with tempfile.TemporaryDirectory() as tmp:
            source_dir = Path(tmp) / "ingest_quiz" / "zz" / "derivation"
            source_dir.mkdir(parents=True)
            (source_dir / "batch.json").write_text(json.dumps([_item_payload()]), encoding="utf-8")

            report = run_ingestion(Path(tmp))

        self.assertEqual(report["created"], 0)
        self.assertEqual(len(report["errors"]), 1)

    def test_rerun_on_same_folder_is_idempotent(self):
        with tempfile.TemporaryDirectory() as tmp:
            source_dir = Path(tmp) / "ingest" / "_quiz" / "cm" / "derivation"
            source_dir.mkdir(parents=True)
            (source_dir / "batch.json").write_text(json.dumps([_item_payload(external_id="cqc-a")]), encoding="utf-8")

            first = run_ingestion(Path(tmp))
            second = run_ingestion(Path(tmp))

        self.assertEqual(first["created"], 1)
        self.assertEqual(second["created"], 0)
        self.assertEqual(second["skipped"], 1)

    def test_unexpected_exception_on_one_item_does_not_abort_the_batch(self):
        with tempfile.TemporaryDirectory() as tmp:
            source_dir = Path(tmp) / "ingest" / "_quiz" / "cm" / "derivation"
            source_dir.mkdir(parents=True)
            (source_dir / "batch.json").write_text(
                json.dumps([_item_payload(external_id="cqc-a"), _item_payload(external_id="cqc-b")]),
                encoding="utf-8",
            )

            with patch("quiz.ingestion.ingest_competence_item", side_effect=ValueError("boom")):
                report = run_ingestion(Path(tmp))

        self.assertEqual(report["created"], 0)
        self.assertEqual(len(report["errors"]), 2)
        self.assertIn("boom", report["errors"][0])

    def test_selection_request_file_directly_under_quiz_root_is_skipped(self):
        # select_quiz_batch écrit sa requête de sélection en _quiz/_batch_<pays>.json
        # (pas encore rattachée à un pays au sens ingestible) - ne doit jamais être
        # scanné comme un lot CompetenceItem lors d'un passage sur tout l'arbre _quiz/.
        with tempfile.TemporaryDirectory() as tmp:
            quiz_root = Path(tmp) / "ingest" / "_quiz"
            country_dir = quiz_root / "cm"
            country_dir.mkdir(parents=True)
            (quiz_root / "_batch_cm.json").write_text(
                json.dumps([{"competence": "dérivation", "pays": "cm"}]), encoding="utf-8",
            )
            (country_dir / "batch.json").write_text(
                json.dumps([_item_payload(external_id="cqc-a")]), encoding="utf-8",
            )

            report = run_ingestion(Path(tmp))

        self.assertEqual(report["files_found"], 1)
        self.assertEqual(report["created"], 1)
        self.assertEqual(report["errors"], [])


class IngestCompetenceItemFiguresTests(TestCase):
    """Figures produites par le skill (courbe, construction, schéma) : PNG livré à côté
    du JSON, placeholder réécrit vers l'URL stockée (voir quiz.ingestion._attach_figures)."""

    def setUp(self):
        self.country = Country.objects.get(code="CM")
        Tag.objects.create(name="dérivation")

    @staticmethod
    def _png(path):
        from PIL import Image

        Image.new("RGB", (40, 30), "white").save(path, format="PNG")

    def _payload(self, **overrides):
        fields = {
            "corrige_markdown": "### Rappel de méthode\n\nx\n\n### Corrigé\n\n![fig-1](item_fig_1.png)\n\nVoir la courbe.",
            "figures": [{
                "id": "fig-1", "fichier": "item_fig_1.png", "type": "courbe",
                "legende": "Courbe de f", "origine_figure": "corrige",
            }],
        }
        fields.update(overrides)
        return _item_payload(**fields)

    def test_attaches_figure_and_rewrites_placeholder(self):
        with tempfile.TemporaryDirectory() as src, tempfile.TemporaryDirectory() as media:
            self._png(Path(src) / "item_fig_1.png")
            with self.settings(MEDIA_ROOT=media):
                item, created = ingest_competence_item(self._payload(), self.country, source_dir=Path(src))

        self.assertTrue(created)
        figure = item.figures.get()
        self.assertEqual(figure.external_id, "fig-1")
        self.assertEqual(figure.origine, "CORRIGE")
        self.assertIn(f"![Courbe de f]({figure.image.url})", item.corrige_markdown)
        self.assertNotIn("![fig-1]", item.corrige_markdown)

    def test_missing_png_rolls_back_the_whole_item(self):
        with tempfile.TemporaryDirectory() as src:
            with self.assertRaises(IngestionError):
                ingest_competence_item(self._payload(), self.country, source_dir=Path(src))
        self.assertEqual(CompetenceItem.objects.count(), 0)

    def test_placeholder_without_figures_entry_is_rejected(self):
        payload = _item_payload(corrige_markdown="### Corrigé\n\n![fig-1](x.png)")
        with self.assertRaises(IngestionError):
            ingest_competence_item(payload, self.country, source_dir=Path("."))
        self.assertEqual(CompetenceItem.objects.count(), 0)

    def test_figure_never_referenced_is_rejected(self):
        with tempfile.TemporaryDirectory() as src:
            self._png(Path(src) / "item_fig_1.png")
            payload = self._payload(corrige_markdown="### Corrigé\n\nSans figure.")
            with self.assertRaises(IngestionError):
                ingest_competence_item(payload, self.country, source_dir=Path(src))

    def test_run_ingestion_resolves_png_next_to_the_json(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as media:
            folder = Path(tmp) / "ingest" / "_quiz" / "cm" / "derivation"
            folder.mkdir(parents=True)
            self._png(folder / "item_fig_1.png")
            (folder / "batch.json").write_text(json.dumps([self._payload()]), encoding="utf-8")
            with self.settings(MEDIA_ROOT=media):
                report = run_ingestion(Path(tmp))

        self.assertEqual(report["errors"], [])
        self.assertEqual(report["created"], 1)
        self.assertEqual(CompetenceItemFigure.objects.count(), 1)


class SelectQuizBatchTests(TestCase):
    """quiz.management.commands.select_quiz_batch - sélection déterministe des
    compétences sous-couvertes et de leur matériel de référence, en amont du skill
    concepteur-quiz-competence (qui invente le contenu, jamais cette commande - voir
    sa docstring de module)."""

    def setUp(self):
        self.cm = Country.objects.get(code="CM")
        self.subject = Subject.objects.get(country=self.cm, code="MATHS")
        self.cursus_c = Cursus.objects.get(country=self.cm, examen=Examen.BAC, series__code="C")
        self.lesson = Lesson.objects.create(
            title="Maths BAC C", subject=self.subject, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        )
        self.lesson.cursus.add(self.cursus_c)
        self.theme = Tag.objects.create(name="dérivation")

    def _run(self, **kwargs):
        out = StringIO()
        call_command("select_quiz_batch", pays="cm", stdout=out, **kwargs)
        return json.loads(out.getvalue())

    def _questions_taguees(self, theme, combien=2, prefixe="q"):
        """Crée `combien` Question portant `theme`, chacune dans son propre Exercise.

        Le minimum par défaut est deux : un couple (thème, matière) adossé à un unique
        exercice n'est plus proposé par la sélection (voir
        quiz.ingestion.SELECTION_MIN_QUESTIONS). Ces tests portent sur autre chose - la
        forme de la requête, la limite, le fichier de sortie - donc ils se contentent de
        franchir ce seuil.
        """
        questions = []
        for i in range(combien):
            question = _make_question(self.lesson, f"{prefixe}{i}")
            question.themes.add(theme)
            questions.append(question)
        return questions

    def test_selects_undercovered_competency_with_reference_material(self):
        questions = self._questions_taguees(self.theme)

        requests = self._run()

        self.assertEqual(len(requests), 1)
        req = requests[0]
        self.assertEqual(req["competence"], "dérivation")
        self.assertEqual(req["pays"], "cm")
        self.assertEqual(req["matiere"], self.subject.label)
        self.assertEqual(req["cursus"], [{"examen": "bac", "serie": "C"}])
        self.assertEqual(req["cible"]["nombre_items"], 6)
        exercise_ids = {m["exercise_id"] for m in req["materiel_reference"]}
        self.assertEqual(exercise_ids, {q.exercise_id for q in questions})

    def test_matiere_option_restricts_selection_to_one_subject(self):
        self._questions_taguees(self.theme)

        self.assertEqual(len(self._run(matiere="MATHS")), 1)
        self.assertEqual(self._run(matiere="PROGRAMMATION"), [])

    def test_excludes_competency_at_or_above_floor(self):
        q1 = _make_question(self.lesson, "1")
        q1.themes.add(self.theme)
        for i in range(6):
            _make_competence_item(self.subject, self.cursus_c, theme=self.theme, numero=f"cov-{i}")

        requests = self._run()

        self.assertEqual(requests, [])

    def test_respects_limit(self):
        for i in range(3):
            theme = Tag.objects.create(name=f"theme-{i}")
            self._questions_taguees(theme, prefixe=f"t{i}q")

        requests = self._run(limit=2)

        self.assertEqual(len(requests), 2)

    def test_country_scoping_excludes_other_countries(self):
        bj = Country.objects.create(code="BJ", label="Bénin")
        bj_subject = Subject.objects.create(country=bj, code="MATHS", label="Mathématiques")
        bj_series = Series.objects.create(country=bj, code="C", label="Maths")
        bj_cursus = Cursus.objects.create(country=bj, examen=Examen.BAC, series=bj_series)
        bj_lesson = Lesson.objects.create(
            title="BJ", subject=bj_subject, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        )
        bj_lesson.cursus.add(bj_cursus)
        bj_question = _make_question(bj_lesson, "1")
        bj_question.themes.add(self.theme)  # même Tag, mais pays différent

        requests = self._run()  # pays=cm

        self.assertEqual(requests, [])

    def test_materiel_reference_capped_at_four_distinct_exercises(self):
        for i in range(6):
            q = _make_question(self.lesson, f"q{i}")
            q.themes.add(self.theme)

        requests = self._run()

        exercise_ids = [m["exercise_id"] for m in requests[0]["materiel_reference"]]
        self.assertEqual(len(exercise_ids), 4)
        self.assertEqual(len(exercise_ids), len(set(exercise_ids)))

    def test_cursus_entries_include_all_series_for_the_competency(self):
        cursus_e = Cursus.objects.get(country=self.cm, examen=Examen.BAC, series__code="E")
        self.lesson.cursus.add(cursus_e)
        self._questions_taguees(self.theme)

        requests = self._run()

        series_codes = sorted(c["serie"] for c in requests[0]["cursus"])
        self.assertEqual(series_codes, ["C", "E"])

    # --- Gardes de qualité de la sélection (2026-08-17) ---
    #
    # Deux familles de requêtes revenaient à chaque sélection sans pouvoir être
    # traitées : les tags qui nomment la forme d'une question plutôt qu'une notion, et
    # les couples adossés à un unique exercice, dont le nom du tag ne suffit pas à
    # savoir ce qu'ils recouvrent.

    def test_structural_tags_are_never_proposed(self):
        # « situation-problème » est le nom d'une section d'épreuve du format
        # camerounais par compétences ; « QCM » et « vrai ou faux » nomment un format
        # de réponse ; « schéma » un support que le quiz ne peut pas afficher.
        noms = ("situation-problème", "QCM", "QCM d'inférence", "vrai ou faux", "schéma", "définitions")
        for rang, nom in enumerate(noms):
            self._questions_taguees(Tag.objects.create(name=nom), prefixe=f"s{rang}-")

        self.assertEqual(self._run(), [])

    def test_a_notion_whose_name_starts_like_a_structural_tag_is_kept(self):
        # Le filtrage est une égalité exacte, jamais un préfixe : ces trois intitulés
        # sont de vraies notions qu'un motif large emporterait à tort.
        noms = ("définition de Brönsted", "figures de style", "définition par foyer et directrice")
        for rang, nom in enumerate(noms):
            self._questions_taguees(Tag.objects.create(name=nom), prefixe=f"n{rang}-")

        competences = {r["competence"] for r in self._run()}

        self.assertEqual(
            competences,
            {"définition de Brönsted", "figures de style", "définition par foyer et directrice"},
        )

    def test_competency_backed_by_a_single_exercise_is_not_proposed(self):
        question = _make_question(self.lesson, "unique")
        question.themes.add(self.theme)

        self.assertEqual(self._run(), [])

    def test_min_questions_can_be_lowered_to_restore_the_old_behaviour(self):
        question = _make_question(self.lesson, "unique")
        question.themes.add(self.theme)

        requests = self._run(min_questions=1)

        self.assertEqual([r["competence"] for r in requests], ["dérivation"])

    def test_unknown_pays_raises_command_error(self):
        out = StringIO()
        with self.assertRaises(CommandError):
            call_command("select_quiz_batch", pays="zz", stdout=out)

    def test_output_file_option_writes_json_to_disk(self):
        self._questions_taguees(self.theme)

        with tempfile.TemporaryDirectory() as tmp:
            output_path = Path(tmp) / "batch.json"
            out = StringIO()
            call_command("select_quiz_batch", pays="cm", output=str(output_path), stdout=out)
            data = json.loads(output_path.read_text(encoding="utf-8"))

        self.assertEqual(len(data), 1)


class CompetenceItemAdminViewsTests(TestCase):
    """quiz.admin.CompetenceItemAdmin.select_batch_view/ingestion_view - pendants
    admin de select_quiz_batch/ingest_quiz_content (voir la discussion "implémenter
    dans l'admin Django") - mêmes fonctions partagées, jamais une réimplémentation."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200099", password="x")
        self.user.is_staff = True
        self.user.is_superuser = True
        self.user.save()
        self.client.force_login(self.user)

        self.cm = Country.objects.get(code="CM")
        self.subject = Subject.objects.get(country=self.cm, code="MATHS")
        self.cursus = Cursus.objects.get(country=self.cm, examen=Examen.BAC, series__code="C")
        self.lesson = Lesson.objects.create(
            title="Maths BAC C", subject=self.subject, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        )
        self.lesson.cursus.add(self.cursus)
        self.theme = Tag.objects.create(name="dérivation")

    def test_select_batch_view_get_renders_form(self):
        response = self.client.get(reverse("admin:quiz_competenceitem_select_batch"))
        self.assertEqual(response.status_code, 200)

    def test_select_batch_view_post_writes_file_and_shows_requests(self):
        # Deux exercices, pas un : le bouton admin partage la sélection de
        # select_quiz_batch, donc son seuil minimal (voir SELECTION_MIN_QUESTIONS).
        for i in range(2):
            question = _make_question(self.lesson, f"q{i}")
            question.themes.add(self.theme)

        with tempfile.TemporaryDirectory() as tmp:
            quiz_dir = Path(tmp) / "_quiz"
            with patch("quiz.admin.QUIZ_INGEST_DIR", quiz_dir):
                response = self.client.post(
                    reverse("admin:quiz_competenceitem_select_batch"),
                    {"pays": "CM", "limit": "5", "floor": "6"},
                )
                self.assertEqual(response.status_code, 200)
                self.assertContains(response, "dérivation")
                self.assertTrue((quiz_dir / "_batch_cm.json").exists())

    def test_select_batch_view_unknown_pays_shows_error_without_crashing(self):
        response = self.client.post(
            reverse("admin:quiz_competenceitem_select_batch"), {"pays": "ZZ"},
        )
        self.assertEqual(response.status_code, 200)
        messages_text = [str(m) for m in get_messages(response.wsgi_request)]
        self.assertTrue(any("inconnu" in m for m in messages_text))

    def test_ingestion_view_get_lists_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            quiz_dir = Path(tmp) / "_quiz"
            (quiz_dir / "cm").mkdir(parents=True)
            (quiz_dir / "cm" / "batch.json").write_text(json.dumps([_item_payload()]), encoding="utf-8")

            with patch("quiz.admin.QUIZ_INGEST_DIR", quiz_dir):
                response = self.client.get(reverse("admin:quiz_competenceitem_ingestion"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "cm/batch.json")

    def test_ingestion_view_post_spawns_a_detached_process(self):
        """Le run part hors du thread de requête (un passage complet dépasse le
        --timeout 30 de gunicorn) et le rapport est relu sur disque."""
        with tempfile.TemporaryDirectory() as tmp:
            quiz_dir = Path(tmp) / "_quiz"
            (quiz_dir / "cm").mkdir(parents=True)
            (quiz_dir / "cm" / "batch.json").write_text(
                json.dumps([_item_payload(external_id="cqc-x")]), encoding="utf-8",
            )
            report_path = Path(tmp) / "quiz_ingestion_report.json"

            with patch("quiz.admin.QUIZ_INGEST_DIR", quiz_dir), \
                    patch("quiz.admin.QUIZ_INGESTION_REPORT_PATH", report_path), \
                    patch("catalog.ingestion.subprocess.Popen") as popen:
                response = self.client.post(reverse("admin:quiz_competenceitem_ingestion"))

                self.assertEqual(response.status_code, 302)
                args = popen.call_args[0][0]
                self.assertIn("ingest_quiz_content", args)
                self.assertIn(str(report_path), args)
                # Rien n'est ingéré dans le thread de requête.
                self.assertFalse(CompetenceItem.objects.filter(external_id="cqc-x").exists())
                self.assertEqual(read_ingestion_report(report_path)["status"], "running")

                # Un second clic pendant le run est refusé.
                popen.reset_mock()
                self.client.post(reverse("admin:quiz_competenceitem_ingestion"))
                popen.assert_not_called()

    def test_ingest_quiz_content_command_writes_the_report_the_page_reads(self):
        with tempfile.TemporaryDirectory() as tmp:
            quiz_dir = Path(tmp) / "_quiz"
            (quiz_dir / "cm").mkdir(parents=True)
            (quiz_dir / "cm" / "batch.json").write_text(
                json.dumps([_item_payload(external_id="cqc-x")]), encoding="utf-8",
            )
            report_path = Path(tmp) / "quiz_ingestion_report.json"
            call_command("ingest_quiz_content", str(quiz_dir), report_json=str(report_path))
            report = read_ingestion_report(report_path)

        self.assertEqual(report["status"], "done")
        self.assertEqual(report["created"], 1)
        self.assertEqual(CompetenceItem.objects.get(external_id="cqc-x").statut, StatutContenu.VALIDE)


class GenererSessionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200001", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.other_subject = Subject.objects.get(country__code="CM", code="FRANCAIS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.other_cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="D")

    def test_only_items_from_matching_cursus_are_eligible(self):
        _make_competence_item(self.subject, self.cursus, numero="1")
        _make_competence_item(self.subject, self.other_cursus, numero="2")

        session = generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, n=10)

        self.assertEqual(session.quiz_questions.count(), 1)

    def test_filters_by_subject(self):
        _make_competence_item(self.subject, self.cursus, numero="1")
        _make_competence_item(self.other_subject, self.cursus, numero="2")

        session = generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, subject=self.subject, n=10)

        self.assertEqual(session.quiz_questions.count(), 1)
        self.assertEqual(session.quiz_questions.first().competence_item.subject, self.subject)

    def test_filters_by_theme(self):
        theme = Tag.objects.create(name="dérivation")
        matching = _make_competence_item(self.subject, self.cursus, theme=theme, numero="1")
        _make_competence_item(self.subject, self.cursus, numero="2")  # thème différent

        session = generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, theme=theme, n=10)

        self.assertEqual(session.quiz_questions.count(), 1)
        self.assertEqual(session.quiz_questions.first().competence_item, matching)

    def test_filters_by_savoir_across_several_tags(self):
        # Un Savoir peut porter plusieurs Tags (cas réel documenté dans
        # quiz.services._items_eligibles) : les deux doivent être couverts, pas
        # seulement l'un des deux comme le ferait un filtre par theme= unique.
        module = Module.objects.create(subject=self.subject, classe="Tle", serie_label="C", numero="1", titre="M")
        savoir = Savoir.objects.create(module=module, numero="I", intitule="Dérivation")
        theme_a = Tag.objects.create(name="dérivation - approche graphique", savoir_officiel=savoir)
        theme_b = Tag.objects.create(name="dérivation - calcul formel", savoir_officiel=savoir)
        item_a = _make_competence_item(self.subject, self.cursus, theme=theme_a, numero="1")
        item_b = _make_competence_item(self.subject, self.cursus, theme=theme_b, numero="2")
        _make_competence_item(self.subject, self.cursus, numero="3")  # savoir différent

        session = generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, savoir=savoir, n=10)

        self.assertEqual(
            {qq.competence_item_id for qq in session.quiz_questions.all()}, {item_a.id, item_b.id},
        )

    def test_theme_sans_item_sous_son_tag_retombe_sur_son_savoir(self):
        """Le classement des thèmes annonce `quiz_disponible` via le savoir officiel : le lancement doit suivre
        (test élève 2026-10-24, « théorème de Pythagore » annoncé disponible, « Aucune question » au lancement)."""
        module = Module.objects.create(subject=self.subject, classe="3e", serie_label="", numero="1", titre="M")
        savoir = Savoir.objects.create(module=module, numero="I", intitule="Pythagore")
        theme_demande = Tag.objects.create(name="théorème de Pythagore", savoir_officiel=savoir)
        theme_frere = Tag.objects.create(name="triangle rectangle", savoir_officiel=savoir)
        item = _make_competence_item(self.subject, self.cursus, theme=theme_frere, numero="1")
        _make_competence_item(self.subject, self.cursus, numero="2")  # autre savoir : jamais tiré

        session = generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, theme=theme_demande, n=10)

        self.assertEqual({qq.competence_item_id for qq in session.quiz_questions.all()}, {item.id})

    def test_theme_sans_savoir_ni_item_reste_sans_question(self):
        theme = Tag.objects.create(name="sans savoir")
        _make_competence_item(self.subject, self.cursus, numero="1")

        with self.assertRaises(ValueError):
            generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, theme=theme, n=10)

    def test_brouillon_items_are_not_eligible(self):
        # Le verrou de qualité est désormais explicite (statut=VALIDE), pas une
        # heuristique de texte appliquée après coup - voir CompetenceItem.statut.
        _make_competence_item(self.subject, self.cursus, numero="1", statut=StatutContenu.BROUILLON)

        with self.assertRaises(ValueError):
            generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, n=10)

    def test_raises_when_no_item_eligible(self):
        with self.assertRaises(ValueError):
            generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, n=10)

    def test_diagnostic_mode_covers_a_range_of_difficulties(self):
        for i in range(5):
            _make_competence_item(self.subject, self.cursus, difficulte=Difficulte.FAIBLE, numero=f"faible-{i}")
        for i in range(5):
            _make_competence_item(self.subject, self.cursus, difficulte=Difficulte.MOYENNE, numero=f"moyenne-{i}")
        for i in range(5):
            _make_competence_item(self.subject, self.cursus, difficulte=Difficulte.ELEVEE, numero=f"elevee-{i}")

        session = generer_session(self.profil, self.cursus, ModeQuiz.DIAGNOSTIC, n=10)

        difficultes = {qq.competence_item.difficulte_estimee for qq in session.quiz_questions.all()}
        self.assertEqual(session.quiz_questions.count(), 10)
        self.assertEqual(difficultes, {Difficulte.FAIBLE, Difficulte.MOYENNE, Difficulte.ELEVEE})


class PoidsParThemeTests(TestCase):
    """quiz.services._poids_par_theme - traduit l'historique QuizAnswer d'un
    utilisateur en poids par thème, base du tirage pondéré du mode PRATIQUE (voir
    GenererSessionPratiqueWeightingTests plus bas pour l'effet bout en bout)."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200010", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.other_cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="D")
        self.theme = Tag.objects.create(name="theme")

    def _repondre(self, cursus, theme, correcte):
        item = _make_competence_item(self.subject, cursus, theme=theme, numero="x")
        session = QuizSession.objects.create(profil=self.profil, cursus=cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        resultat = ResultatDeclare.REUSSI if correcte else ResultatDeclare.ECHEC
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=resultat)

    def test_no_history_returns_empty_dict(self):
        self.assertEqual(_poids_par_theme(self.profil, self.cursus), {})

    def test_all_failures_give_maximum_weight(self):
        self._repondre(self.cursus, self.theme, correcte=False)
        self._repondre(self.cursus, self.theme, correcte=False)

        self.assertAlmostEqual(_poids_par_theme(self.profil, self.cursus)[self.theme.id], 1.7)

    def test_all_successes_give_minimum_weight(self):
        self._repondre(self.cursus, self.theme, correcte=True)
        self._repondre(self.cursus, self.theme, correcte=True)

        self.assertAlmostEqual(_poids_par_theme(self.profil, self.cursus)[self.theme.id], 0.3)

    def test_mixed_results_give_intermediate_weight(self):
        self._repondre(self.cursus, self.theme, correcte=True)
        self._repondre(self.cursus, self.theme, correcte=False)

        self.assertAlmostEqual(_poids_par_theme(self.profil, self.cursus)[self.theme.id], 1.0)

    def test_history_on_a_different_cursus_is_ignored(self):
        # Même thème (partagé entre cursus), mais l'échec a eu lieu en Série D - ne
        # doit jamais repondérer une pratique libre en Série C.
        self._repondre(self.other_cursus, self.theme, correcte=False)

        self.assertEqual(_poids_par_theme(self.profil, self.cursus), {})


class GenererSessionPratiqueWeightingTests(TestCase):
    """mode=PRATIQUE pondère désormais la sélection par thème selon le taux d'échec de
    l'utilisateur sur ce cursus (voir quiz.services._poids_par_theme et
    _selection_ponderee_par_theme) - remplace l'ancien tirage uniforme, documenté dans
    le code comme un raccourci temporaire en attendant de vraies données QuizAnswer."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200012", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.theme_faible = Tag.objects.create(name="theme-faible")
        self.theme_fort = Tag.objects.create(name="theme-fort")

    def _repondre(self, item, correcte):
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        resultat = ResultatDeclare.REUSSI if correcte else ResultatDeclare.ECHEC
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=resultat)

    def test_no_history_behaves_like_the_former_uniform_draw(self):
        item = _make_competence_item(self.subject, self.cursus, theme=self.theme_faible, numero="1")

        session = generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, n=10)

        self.assertEqual(list(session.quiz_questions.values_list("competence_item_id", flat=True)), [item.id])

    def test_selection_is_biased_toward_the_theme_with_more_failures(self):
        # L'historique fixe les poids ; le tirage porte sur les questions jamais vues des deux thèmes (une question
        # déjà répondue n'est resservie qu'une fois le périmètre épuisé : voir GenererSessionRepriseTests).
        for i in range(20):
            item = _make_competence_item(self.subject, self.cursus, theme=self.theme_faible, numero=f"faible-{i}")
            self._repondre(item, correcte=False)
        for i in range(20):
            item = _make_competence_item(self.subject, self.cursus, theme=self.theme_fort, numero=f"fort-{i}")
            self._repondre(item, correcte=True)
        for i in range(20):
            _make_competence_item(self.subject, self.cursus, theme=self.theme_faible, numero=f"faible-neuve-{i}")
            _make_competence_item(self.subject, self.cursus, theme=self.theme_fort, numero=f"fort-neuve-{i}")

        random.seed(20260807)  # tirage pondéré, probabiliste par nature - déterministe pour ce test
        tirages_faible = 0
        tirages_fort = 0
        for _ in range(100):
            session = generer_session(self.profil, self.cursus, ModeQuiz.PRATIQUE, n=10)
            theme_ids = list(session.quiz_questions.values_list("competence_item__theme_id", flat=True))
            tirages_faible += theme_ids.count(self.theme_faible.id)
            tirages_fort += theme_ids.count(self.theme_fort.id)

        # 1000 tirages au total (100 sessions x 10). Sans pondération, ~500/500 - avec
        # elle (poids ~1.7 contre ~0.3, ratio ~5,7x), le thème en échec doit nettement
        # dominer sans pour autant faire disparaître l'autre (voir le plancher à 0.3
        # dans _poids_par_theme, jamais 0).
        self.assertGreater(tirages_faible, tirages_fort * 2)
        self.assertGreater(tirages_fort, 0)


class GenererSessionRepriseTests(TestCase):
    """Le tirage tient compte de ce que le profil a déjà fait (quiz.services._selection_par_reprise) : jamais vues
    d'abord, ratées qui reviennent (à partir du lendemain), réussies seulement une fois le périmètre épuisé, et par
    « tours » - la réussie répondue le plus anciennement revient la première."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200031", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.theme = Tag.objects.create(name="theme-reprise")

    def _item(self, numero):
        return _make_competence_item(self.subject, self.cursus, theme=self.theme, numero=numero)

    def _repondre(self, item, correcte, jours=0, rejeu=False):
        """Une réponse de l'élève, datée d'il y a `jours` jours."""
        origine = None
        if rejeu:
            origine = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        session = QuizSession.objects.create(
            profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE, rejeu_de=origine,
        )
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        reponse = QuizAnswer.objects.create(
            quiz_question=quiz_question, resultat_declare=ResultatDeclare.REUSSI if correcte else ResultatDeclare.ECHEC,
        )
        QuizAnswer.objects.filter(pk=reponse.pk).update(answered_at=timezone.now() - timedelta(days=jours))

    def _tirer(self, n, mode=ModeQuiz.PRATIQUE):
        session = generer_session(self.profil, self.cursus, mode, n=n)
        return set(session.quiz_questions.values_list("competence_item_id", flat=True))

    def test_never_seen_questions_come_before_answered_ones(self):
        vues = [self._item(f"vue-{i}") for i in range(3)]
        neuves = [self._item(f"neuve-{i}") for i in range(5)]
        for item in vues:
            self._repondre(item, correcte=True, jours=2)

        for _ in range(10):
            self.assertEqual(self._tirer(5), {i.id for i in neuves})

    def test_a_succeeded_question_returns_only_when_the_scope_is_exhausted(self):
        neuves = [self._item(f"neuve-{i}") for i in range(2)]
        reussies = [self._item(f"reussie-{i}") for i in range(3)]
        for age, item in zip((30, 10, 2), reussies):  # la plus ancienne d'abord
            self._repondre(item, correcte=True, jours=age)

        tirage = self._tirer(4)

        self.assertEqual(tirage, {neuves[0].id, neuves[1].id, reussies[0].id, reussies[1].id})

    def test_a_failed_question_of_a_previous_day_comes_back_while_new_ones_remain(self):
        neuves = [self._item(f"neuve-{i}") for i in range(12)]
        ratee = self._item("ratee")
        self._repondre(ratee, correcte=False, jours=1)

        for _ in range(10):
            tirage = self._tirer(6)
            self.assertIn(ratee.id, tirage)
            self.assertEqual(len(tirage & {i.id for i in neuves}), 5)

    def test_a_question_failed_today_waits_for_tomorrow_unless_nothing_else_is_left(self):
        neuves = [self._item(f"neuve-{i}") for i in range(3)]
        ratee_aujourdhui = self._item("ratee-du-jour")
        self._repondre(ratee_aujourdhui, correcte=False, jours=0)

        for _ in range(10):
            self.assertEqual(self._tirer(3), {i.id for i in neuves})
        # Plus rien d'autre à servir : mieux vaut la ratée du jour que de compter moins de questions.
        self.assertIn(ratee_aujourdhui.id, self._tirer(4))

    def test_a_failed_question_of_today_comes_before_a_succeeded_one(self):
        neuve = self._item("neuve")
        ratee_aujourdhui = self._item("ratee-du-jour")
        reussie = self._item("reussie")
        self._repondre(ratee_aujourdhui, correcte=False, jours=0)
        self._repondre(reussie, correcte=True, jours=20)

        self.assertEqual(self._tirer(2), {neuve.id, ratee_aujourdhui.id})

    def test_a_full_pass_over_the_pool_never_repeats_a_question(self):
        items = [self._item(f"q-{i}") for i in range(6)]
        vus = set()
        for jour in range(2):
            tirage = self._tirer(3)
            self.assertFalse(tirage & vus)
            vus |= tirage
            for item in items:
                if item.id in tirage:
                    self._repondre(item, correcte=True, jours=5 - jour)

        self.assertEqual(vus, {i.id for i in items})
        # Tour terminé : le suivant recommence par les réponses les plus anciennes (la première séance).
        premiere_seance = QuizSession.objects.filter(profil=self.profil).order_by("started_at").first()
        anciennes = set(premiere_seance.quiz_questions.values_list("competence_item_id", flat=True))
        self.assertEqual(self._tirer(3), anciennes)

    def test_a_replay_does_not_make_a_question_seen(self):
        rejouee = self._item("rejouee")
        autre = self._item("autre")
        self._repondre(rejouee, correcte=True, jours=3, rejeu=True)

        # Le rejeu est neutre : la question rejouée reste « jamais vue », donc aussi prioritaire que l'autre
        # (si elle comptait comme réussie, elle ne sortirait jamais en tirant une seule question).
        sorties = set().union(*(self._tirer(1) for _ in range(30)))
        self.assertEqual(sorties, {rejouee.id, autre.id})
        self.assertEqual(progression_par_matiere(self.profil, self.cursus), {})

    def test_diagnostic_prefers_questions_not_yet_succeeded_without_excluding_them(self):
        reussies = [self._item(f"reussie-{i}") for i in range(3)]
        neuves = [self._item(f"neuve-{i}") for i in range(3)]
        for item in reussies:
            self._repondre(item, correcte=True, jours=2)

        for _ in range(5):
            self.assertEqual(self._tirer(3, mode=ModeQuiz.DIAGNOSTIC), {i.id for i in neuves})
        # Plus de neuves que le périmètre n'en a : on garde tout, jamais moins de questions.
        self.assertEqual(len(self._tirer(6, mode=ModeQuiz.DIAGNOSTIC)), 6)

    def test_subjects_api_exposes_the_number_of_questions_already_seen(self):
        items = [self._item(f"q-{i}") for i in range(4)]
        self._repondre(items[0], correcte=True)
        self._repondre(items[0], correcte=False)  # deux réponses à la même question : une seule vue
        self._repondre(items[1], correcte=False)
        client = APIClient()
        client.force_authenticate(user=self.user)

        response = client.get(f"/quiz/subjects/?cursus={self.cursus.id}")

        self.assertEqual(response.data[0]["nb_questions"], 4)
        self.assertEqual(response.data[0]["nb_vues"], 2)
        self.assertEqual(response.data[0]["nb_tours"], 0)

    def test_subjects_api_restarts_the_counter_when_the_round_is_complete(self):
        items = [self._item(f"q-{i}") for i in range(3)]
        for jours, item in zip((3, 2, 1), items):
            self._repondre(item, correcte=True, jours=jours)
        client = APIClient()
        client.force_authenticate(user=self.user)

        premier_tour = client.get(f"/quiz/subjects/?cursus={self.cursus.id}").data[0]
        self.assertEqual((premier_tour["nb_vues"], premier_tour["nb_tours"]), (0, 1))

        self._repondre(items[0], correcte=True)
        self._repondre(items[1], correcte=False)
        second_tour = client.get(f"/quiz/subjects/?cursus={self.cursus.id}").data[0]
        self.assertEqual((second_tour["nb_vues"], second_tour["nb_tours"]), (2, 1))


class ProgressionTourTests(TestCase):
    """quiz.progression : le tour en cours se rejoue depuis l'historique (voir sa docstring)."""

    def test_empty_scope_or_history_has_no_progress(self):
        self.assertEqual(etat_du_tour(set(), [1, 2]), (0, 0))
        self.assertEqual(etat_du_tour({1, 2}, []), (0, 0))

    def test_counts_distinct_questions_seen_in_the_current_round(self):
        self.assertEqual(etat_du_tour({1, 2, 3}, [1, 1, 2]), (2, 0))

    def test_round_completes_when_the_last_missing_question_is_answered(self):
        self.assertEqual(etat_du_tour({1, 2}, [1, 2]), (0, 1))
        # Une ratée répondue deux fois dans le même tour ne le fait pas avancer deux fois.
        self.assertEqual(etat_du_tour({1, 2}, [1, 1, 1]), (1, 0))

    def test_next_round_starts_over_and_can_complete_too(self):
        self.assertEqual(etat_du_tour({1, 2}, [1, 2, 2]), (1, 1))
        self.assertEqual(etat_du_tour({1, 2}, [1, 2, 2, 1, 1]), (1, 2))
        self.assertEqual(etat_du_tour({1, 2}, [1, 2, 2, 1]), (0, 2))

    def test_questions_outside_the_scope_are_ignored(self):
        self.assertEqual(etat_du_tour({1, 2}, [9, 1, 8, 2, 7]), (0, 1))

    def test_a_question_added_after_a_complete_round_reopens_one(self):
        self.assertEqual(etat_du_tour({1, 2, 3}, [1, 2]), (2, 0))


class ProgressionParThemeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200032", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.autre_subject = Subject.objects.get(country__code="CM", code="PHYSIQUE_CHIMIE")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.theme = Tag.objects.create(name="theme-progression")

    def _repondre(self, item):
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=ResultatDeclare.REUSSI)

    def test_counts_total_seen_and_rounds_of_the_theme(self):
        items = [_make_competence_item(self.subject, self.cursus, theme=self.theme, numero=f"t-{i}") for i in range(3)]
        for item in items:
            self._repondre(item)
        self._repondre(items[0])

        resultat = progression_par_theme(self.profil, self.cursus, [self.theme], subject=self.subject)

        self.assertEqual(resultat, {self.theme.id: {"total": 3, "vues": 1, "tours": 1}})

    def test_scope_is_the_requested_subject(self):
        _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="maths")
        _make_competence_item(self.autre_subject, self.cursus, theme=self.theme, numero="physique")

        resultat = progression_par_theme(self.profil, self.cursus, [self.theme], subject=self.subject)

        self.assertEqual(resultat[self.theme.id]["total"], 1)

    def test_falls_back_to_the_questions_of_the_official_knowledge_like_the_launch(self):
        module = Module.objects.create(subject=self.subject, classe="Tle", serie_label="C", numero="2", titre="M")
        savoir = Savoir.objects.create(module=module, numero="I", intitule="Savoir de repli")
        theme_classe = Tag.objects.create(name="theme-classe-sans-quiz", savoir_officiel=savoir)
        theme_quiz = Tag.objects.create(name="theme-du-quiz", savoir_officiel=savoir)
        item = _make_competence_item(self.subject, self.cursus, theme=theme_quiz, numero="savoir")
        self._repondre(item)

        resultat = progression_par_theme(self.profil, self.cursus, [theme_classe], subject=self.subject)

        self.assertEqual(resultat, {theme_classe.id: {"total": 1, "vues": 0, "tours": 1}})

    def test_theme_without_any_question_has_no_entry(self):
        self.assertEqual(progression_par_theme(self.profil, self.cursus, [self.theme], subject=self.subject), {})


class QuizQuestionDeletionTests(TestCase):
    """QuizQuestion.question et QuizQuestion.competence_item doivent être CASCADE, pas
    PROTECT : la purge admin (voir catalog.admin.LessonAdmin.purge_view) supprime tout
    le contenu en bloc (Exercise -> Question en cascade) et ne doit jamais être bloquée
    parce qu'un item a été pioché dans un quiz - régression sur ce point précis, côté
    historique (question) comme côté source actuelle (competence_item)."""

    def test_deleting_exercise_keeps_the_quiz_history_without_protected_error(self):
        user = User.objects.create_user(phone_number="677200005", password="x")
        subject = Subject.objects.get(country__code="CM", code="MATHS")
        cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        lesson = Lesson.objects.create(
            title="Maths BAC C", subject=subject, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        )
        lesson.cursus.add(cursus)
        question = _make_question(lesson, "1")
        exercise = question.exercise
        session = QuizSession.objects.create(profil=user.profils.first(), cursus=cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, question=question, ordre=1)

        exercise.delete()

        # Plus de cascade : l'historique survit au contenu (voir quiz.instantane, figer_puis_detacher).
        quiz_question.refresh_from_db()
        self.assertIsNone(quiz_question.question_id)
        self.assertIn(question.enonce_markdown, quiz_question.snapshot["enonce_markdown"])

    def test_deleting_competence_item_keeps_the_quiz_history_without_protected_error(self):
        user = User.objects.create_user(phone_number="677200007", password="x")
        subject = Subject.objects.get(country__code="CM", code="MATHS")
        cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        item = _make_competence_item(subject, cursus, numero="1")
        session = QuizSession.objects.create(profil=user.profils.first(), cursus=cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)

        item.delete()

        quiz_question.refresh_from_db()
        self.assertIsNone(quiz_question.competence_item_id)
        self.assertEqual(quiz_question.snapshot["enonce_markdown"], "Énoncé 1.")


class QuizAnswerModelTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200002", password="x")
        self.profil = self.user.profils.first()
        subject = Subject.objects.get(country__code="CM", code="MATHS")
        cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.qcm = _make_competence_item(
            subject, cursus, numero="1", type_reponse=TypeReponse.QCM,
            choix=[{"lettre": "a", "texte": "2x"}, {"lettre": "b", "texte": "x"}], reponse_correcte="a",
        )
        self.ouverte = _make_competence_item(subject, cursus, numero="2", type_reponse=TypeReponse.OUVERTE)
        session = QuizSession.objects.create(profil=self.profil, cursus=cursus, mode=ModeQuiz.PRATIQUE)
        self.qcm_qq = QuizQuestion.objects.create(session=session, competence_item=self.qcm, ordre=1)
        self.ouverte_qq = QuizQuestion.objects.create(session=session, competence_item=self.ouverte, ordre=2)

    def test_qcm_correct_choice_is_correcte(self):
        answer = QuizAnswer.objects.create(quiz_question=self.qcm_qq, reponse_choisie="a")
        self.assertTrue(answer.est_correcte)

    def test_qcm_wrong_choice_is_not_correcte(self):
        answer = QuizAnswer.objects.create(quiz_question=self.qcm_qq, reponse_choisie="b")
        self.assertFalse(answer.est_correcte)

    def test_open_question_reussi_is_correcte(self):
        answer = QuizAnswer.objects.create(quiz_question=self.ouverte_qq, resultat_declare=ResultatDeclare.REUSSI)
        self.assertTrue(answer.est_correcte)

    def test_open_question_echec_is_not_correcte(self):
        answer = QuizAnswer.objects.create(quiz_question=self.ouverte_qq, resultat_declare=ResultatDeclare.ECHEC)
        self.assertFalse(answer.est_correcte)


class CleanQuizMarkdownTests(TestCase):
    """Le cadre "épreuve papier" (en-tête Exercice/Problème, consigne de copie,
    barème) n'a jamais sa place dans le payload d'un item de quiz - toujours vrai pour
    un CompetenceItem (jamais rédigé avec ce cadre en premier lieu) et encore appliqué
    par _question_payload à la branche historique (catalog.Question), légitime tel
    quel dans la Lesson d'origine mais pas hors contexte. Cas réels rencontrés en
    production, avant la bascule."""

    def test_strips_heading_baked_into_first_question_enonce(self):
        text = "### Exercice 1 (5 points)\n\nRésoudre dans $\\mathbb R^2$ le système suivant : ..."
        self.assertEqual(
            _clean_quiz_markdown(text),
            "Résoudre dans $\\mathbb R^2$ le système suivant : ...",
        )

    def test_strips_probleme_heading(self):
        text = "### Problème (10 points)\n\nLe problème comporte deux parties indépendantes A et B."
        self.assertEqual(
            _clean_quiz_markdown(text),
            "Le problème comporte deux parties indépendantes A et B.",
        )

    def test_strips_exam_paper_instruction_and_bareme_from_intro(self):
        text = (
            "### Exercice 2 (5 points)\n\n"
            "Pour chacune des questions suivantes, 4 réponses vous sont proposées, mais une seule est juste ; "
            "écrivez-la sur votre feuille sans aucune autre justification. (Barème : 1,25 pt par réponse juste)"
        )
        cleaned = _clean_quiz_markdown(text)
        self.assertNotIn("Exercice", cleaned)
        self.assertNotIn("écrivez", cleaned)
        self.assertNotIn("Barème", cleaned)
        self.assertIn("Pour chacune des questions suivantes", cleaned)

    def test_leaves_text_without_exam_framing_untouched(self):
        text = "Calculer la dérivée de f."
        self.assertEqual(_clean_quiz_markdown(text), text)

    def test_handles_empty_string(self):
        self.assertEqual(_clean_quiz_markdown(""), "")


class LegacyQuestionPayloadTests(TestCase):
    """Couvre la branche historique de _question_payload (QuizQuestion.question) en
    isolation : plus jamais empruntée par generer_session depuis la bascule vers
    CompetenceItem, mais encore lue pour restituer les sessions déjà en base au moment
    de la bascule - une régression ici casserait silencieusement l'historique de quiz
    des élèves plutôt que les nouvelles sessions."""

    def test_legacy_question_payload_still_renders_lesson_link_and_numero(self):
        subject = Subject.objects.get(country__code="CM", code="MATHS")
        cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        lesson = Lesson.objects.create(
            title="Maths BAC C", subject=subject, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        )
        lesson.cursus.add(cursus)
        question = _make_question(lesson, "1")
        user = User.objects.create_user(phone_number="677200006", password="x")
        session = QuizSession.objects.create(profil=user.profils.first(), cursus=cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, question=question, ordre=1)

        payload = _question_payload(quiz_question)

        self.assertEqual(payload["lesson_id"], lesson.id)
        self.assertEqual(payload["numero"], question.numero)
        self.assertEqual(payload["subject_label"], subject.label)


class QuizApiTests(TestCase):
    def setUp(self):
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.theme = Tag.objects.create(name="dérivation")
        self.item = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="1")

        self.user = User.objects.create_user(phone_number="677200003", password="x")
        self.profil = self.user.profils.first()
        self.client = APIClient()

    def _subscribe(self):
        Subscription.objects.create(
            user=self.user, profil=self.profil, cursus=self.cursus, expires_at=timezone.now() + timedelta(days=1),
        )

    def test_start_session_requires_authentication(self):
        response = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        self.assertIn(response.status_code, (401, 403))

    def test_start_session_denied_without_subscription(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_start_session_allows_a_fully_vitrine_theme_without_subscription(self):
        # CompetenceItem.est_vitrine : un thème jouable en entier sans abonnement (voir
        # project_gating_non_abonne_quiz_parcours) - self.item n'est pas vitrine, il
        # faut donc un thème dédié entièrement vitrine pour ce test.
        theme_vitrine = Tag.objects.create(name="theme-vitrine")
        _make_competence_item(self.subject, self.cursus, theme=theme_vitrine, numero="v1", est_vitrine=True)
        _make_competence_item(self.subject, self.cursus, theme=theme_vitrine, numero="v2", est_vitrine=True)
        self.client.force_authenticate(user=self.user)

        response = self.client.post(
            "/quiz/sessions/", {"cursus": self.cursus.id, "theme": theme_vitrine.id}, format="json",
        )

        self.assertEqual(response.status_code, 201)
        session = QuizSession.objects.get(pk=response.data["id"])
        self.assertEqual(session.quiz_questions.count(), 2)

    def test_start_session_still_denied_when_theme_is_not_entirely_vitrine(self):
        # Un seul item vitrine sur les deux du thème : le périmètre demandé n'est pas
        # ENTIÈREMENT vitrine, jamais de session partiellement gratuite (voir
        # perimetre_est_vitrine, qui refuse tout mélange payant/gratuit).
        theme_mixte = Tag.objects.create(name="theme-mixte")
        _make_competence_item(self.subject, self.cursus, theme=theme_mixte, numero="m1", est_vitrine=True)
        _make_competence_item(self.subject, self.cursus, theme=theme_mixte, numero="m2", est_vitrine=False)
        self.client.force_authenticate(user=self.user)

        response = self.client.post(
            "/quiz/sessions/", {"cursus": self.cursus.id, "theme": theme_mixte.id}, format="json",
        )

        self.assertEqual(response.status_code, 403)

    def test_start_session_still_denied_for_a_subject_scope_that_mixes_vitrine_and_non_vitrine(self):
        # Demander toute la matière (sans filtre theme) alors qu'un seul de ses thèmes
        # est vitrine ne doit jamais laisser passer - la vitrine ne s'obtient qu'en
        # ciblant explicitement le thème entièrement gratuit.
        theme_vitrine = Tag.objects.create(name="theme-vitrine-2")
        _make_competence_item(self.subject, self.cursus, theme=theme_vitrine, numero="v1", est_vitrine=True)
        # self.item (théme=self.theme, non vitrine) partage déjà le même subject/cursus.
        self.client.force_authenticate(user=self.user)

        response = self.client.post(
            "/quiz/sessions/", {"cursus": self.cursus.id, "subject": self.subject.id}, format="json",
        )

        self.assertEqual(response.status_code, 403)

    def test_start_session_rejects_cursus_from_an_inactive_country(self):
        # Un pays désactivé doit rester invisible même pour un cursus auquel
        # l'utilisateur serait déjà abonné - voir catalog.models.VisibleQuerySet et
        # le même principe appliqué ici à quiz.views.start_session.
        inactive = Country.objects.create(code="TG", label="Togo", actif=False)
        series = Series.objects.create(country=inactive, code="C", label="Maths")
        inactive_cursus = Cursus.objects.create(country=inactive, examen=Examen.BAC, series=series)
        Subscription.objects.create(
            user=self.user, profil=self.profil, cursus=inactive_cursus, expires_at=timezone.now() + timedelta(days=1),
        )
        self.client.force_authenticate(user=self.user)

        response = self.client.post("/quiz/sessions/", {"cursus": inactive_cursus.id}, format="json")

        self.assertEqual(response.status_code, 404)

    def test_start_session_creates_session_with_questions(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)

        response = self.client.post(
            "/quiz/sessions/", {"cursus": self.cursus.id, "mode": ModeQuiz.PRATIQUE}, format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["total_questions"], 1)
        self.assertTrue(QuizSession.objects.filter(profil=self.profil, cursus=self.cursus).exists())

    def test_question_payload_exposes_theme_and_subject_without_exam_metadata(self):
        # Contrairement à l'ancien payload (source catalog.Question), un CompetenceItem
        # n'a ni lesson_id ni enonce_intro_markdown : il n'appartient à aucun Exercise,
        # donc rien de ce genre ne peut lui manquer une fois servi seul.
        self._subscribe()
        self.client.force_authenticate(user=self.user)

        response = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")

        payload = response.data["questions"][0]
        self.assertEqual(payload["theme"], self.theme.name)
        self.assertEqual(payload["subject_label"], self.subject.label)
        self.assertNotIn("lesson_id", payload)
        self.assertNotIn("enonce_intro_markdown", payload)

    def test_session_payload_exposes_cursus_display(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)

        response = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")

        self.assertEqual(response.data["cursus_display"], "BAC - Série C")

    def test_question_payload_never_leaks_answer_before_responding(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        quiz_question_id = start.data["questions"][0]["id"]

        detail = self.client.get(f"/quiz/sessions/{start.data['id']}/")

        payload = detail.data["questions"][0]
        self.assertNotIn("corrige_markdown", payload)
        self.assertNotIn("reponse_correcte", payload)
        self.assertNotIn("reponse", payload)
        self.assertEqual(payload["id"], quiz_question_id)

    def test_answering_reveals_corrige_and_computes_est_correcte(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]

        response = self.client.post(
            f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/answer/",
            {"resultat_declare": ResultatDeclare.REUSSI}, format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("corrige_markdown", response.data)
        self.assertTrue(response.data["reponse"]["est_correcte"])

        # Une fois répondu, la question révèle aussi le corrigé dans le détail de session.
        detail = self.client.get(f"/quiz/sessions/{session_id}/")
        self.assertIn("corrige_markdown", detail.data["questions"][0])

    def test_reveal_corrige_returns_content_without_recording_answer(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]

        response = self.client.get(f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/corrige/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["corrige_markdown"], self.item.corrige_markdown)
        self.assertFalse(QuizAnswer.objects.filter(quiz_question_id=quiz_question_id).exists())

        # Toujours pas répondu : le détail de session ne fuite pas encore le corrigé.
        detail = self.client.get(f"/quiz/sessions/{session_id}/")
        self.assertNotIn("corrige_markdown", detail.data["questions"][0])

    def test_reveal_corrige_injects_cours_link_after_rappel_block_when_a_cours_matches(self):
        # Le lien n'est jamais écrit par le skill de génération (qui n'a aucun moyen
        # fiable de connaître un slug de Cours) - recalculé à la lecture, voir
        # quiz.views._competence_item_corrige.
        self.item.corrige_markdown = (
            "### Rappel de méthode\n\nOn dérive terme à terme.\n\n### Corrigé\n\nf'(x) = 2x."
        )
        self.item.save(update_fields=["corrige_markdown"])
        cours = _make_cours(self.subject, cursus=self.cursus, tags=[self.theme], external_id="cours-derivation")
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]

        response = self.client.get(f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/corrige/")

        self.assertEqual(response.status_code, 200)
        corrige = response.data["corrige_markdown"]
        self.assertIn(f"[COURS_LINK:{cours.slug}]", corrige)
        # Le marqueur suit le bloc "Rappel de méthode", pas juste ajouté n'importe où.
        self.assertLess(corrige.index("[COURS_LINK:"), corrige.index("### Corrigé"))

    def test_answer_question_also_injects_cours_link_when_a_cours_matches(self):
        self.item.corrige_markdown = (
            "### Rappel de méthode\n\nOn dérive terme à terme.\n\n### Corrigé\n\nf'(x) = 2x."
        )
        self.item.save(update_fields=["corrige_markdown"])
        cours = _make_cours(self.subject, cursus=self.cursus, tags=[self.theme], external_id="cours-derivation")
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]

        response = self.client.post(
            f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/answer/",
            {"resultat_declare": ResultatDeclare.REUSSI}, format="json",
        )

        self.assertIn(f"[COURS_LINK:{cours.slug}]", response.data["corrige_markdown"])

    def test_reveal_corrige_omits_cours_link_when_no_cours_matches(self):
        # self.item n'a par défaut aucun Cours correspondant (aucun créé dans setUp) -
        # le corrigé doit rester strictement inchangé, jamais de lien inventé/cassé.
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]

        response = self.client.get(f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/corrige/")

        self.assertEqual(response.data["corrige_markdown"], self.item.corrige_markdown)
        self.assertNotIn("COURS_LINK", response.data["corrige_markdown"])

    # --- Cascade de rapprochement quiz -> cours (voir quiz.views._cours_pour_theme) ---
    #
    # Deux vocabulaires de tags coexistent à deux granularités : correction-experte pose
    # des tags de technique sur les cours, le quiz porte des tags de chapitre alignés sur
    # les savoirs officiels et suffixés par série. L'égalité stricte ne reliait que 108
    # items sur 336 alors que les cours existaient - d'où les deux passes de repli.

    def _corrige_via_api(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        response = self.client.get(
            f"/quiz/sessions/{start.data['id']}/questions/{start.data['questions'][0]['id']}/corrige/",
        )
        return response.data["corrige_markdown"]

    def _savoir(self, intitule="Dérivation"):
        module = Module.objects.create(
            subject=self.subject, classe="Tle", serie_label="C", numero="90", titre="Module test",
        )
        return Savoir.objects.create(module=module, numero="I", intitule=intitule)

    def test_cours_found_through_a_shared_savoir_when_tags_differ(self):
        # Le cas réel : le cours est tagué « algorithme d'Euclide », l'item « Arithmétique
        # (Tle C) ». Aucun tag commun, mais les deux pointent le même savoir officiel.
        savoir = self._savoir()
        self.theme.savoir_officiel = savoir
        self.theme.save(update_fields=["savoir_officiel"])
        autre_tag = Tag.objects.create(name="algorithme d'Euclide", savoir_officiel=savoir)
        cours = _make_cours(
            self.subject, cursus=self.cursus, tags=[autre_tag], external_id="cours-par-savoir",
        )

        self.assertIn(f"[COURS_LINK:{cours.slug}]", self._corrige_via_api())

    def test_cours_found_through_the_chapter_label_when_nothing_else_matches(self):
        # Ni tag commun ni savoir : reste le libellé du chapitre, suffixe de série retiré.
        cours = _make_cours(
            self.subject, cursus=self.cursus, external_id="cours-par-libelle",
            titre="Dériver une fonction polynôme", sous_theme="Dérivation et variations",
        )

        self.assertIn(f"[COURS_LINK:{cours.slug}]", self._corrige_via_api())

    def test_short_labels_never_trigger_the_approximate_match(self):
        # « Suites » matcherait des dizaines de cours sans rapport : en dessous du seuil,
        # aucun lien vaut mieux qu'un lien douteux.
        self.item.theme = Tag.objects.create(name="Suites (Tle C)")
        self.item.save(update_fields=["theme"])
        _make_cours(
            self.subject, cursus=self.cursus, external_id="cours-trop-vague",
            titre="Suites numériques", sous_theme="Suites",
        )

        self.assertNotIn("COURS_LINK", self._corrige_via_api())

    def test_exact_tag_wins_over_the_fallbacks(self):
        # L'ordre des passes compte : le cours explicitement rattaché à la compétence
        # prime sur celui que le libellé rapprocherait.
        _make_cours(
            self.subject, cursus=self.cursus, external_id="cours-approximatif",
            titre="Dérivation approchée", sous_theme="Dérivation",
        )
        exact = _make_cours(
            self.subject, cursus=self.cursus, tags=[self.theme], external_id="cours-exact",
        )

        self.assertIn(f"[COURS_LINK:{exact.slug}]", self._corrige_via_api())

    def _cours_issu_de(self, cursus, external_id, **kwargs):
        # Cours sans cursus, comme le laisse l'ingestion : seule sa lignée (le rappel de
        # méthode d'une épreuve) dit à quel niveau il appartient.
        cours = _make_cours(self.subject, tags=[self.theme], external_id=external_id, **kwargs)
        lesson = Lesson.objects.create(
            title=f"Épreuve {external_id}", subject=self.subject, lesson_type=LessonType.CORR,
            statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL,
        )
        lesson.cursus.add(cursus)
        exercise = Exercise.objects.create(lesson=lesson, numero_exercice="1")
        RappelDeMethode.objects.create(
            exercise=exercise, external_id=f"rdm-{external_id}", competence="C",
            contenu_markdown="Méthode.", cours=cours,
        )
        return cours

    def test_cursusless_cours_from_another_level_is_never_suggested(self):
        # Le cas réel : un rappel BEPC sur a²-b² pointait vers un cours de Terminale C
        # (même tag générique, Cours.cursus vide, plus petit id).
        bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        autre_niveau = self._cours_issu_de(bepc, "cours-autre-niveau")
        bon_niveau = self._cours_issu_de(self.cursus, "cours-bon-niveau")

        corrige = self._corrige_via_api()

        self.assertIn(f"[COURS_LINK:{bon_niveau.slug}]", corrige)
        self.assertNotIn(f"[COURS_LINK:{autre_niveau.slug}]", corrige)

    def test_cours_from_another_level_suggested_when_explicitly_recommended(self):
        # Notion transversale (EPS, problème d'âges) tirée d'une épreuve d'un autre
        # niveau : ouverte par Cours.cursus_recommandes, sans toucher à Cours.cursus.
        bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        cours = self._cours_issu_de(bepc, "cours-transversal")
        cours.cursus_recommandes.add(self.cursus)

        self.assertIn(f"[COURS_LINK:{cours.slug}]", self._corrige_via_api())
        self.assertFalse(cours.cursus.exists())

    def test_most_relevant_title_wins_among_cours_sharing_the_tag(self):
        self.item.enonce_markdown = "Calculer la dérivée de $f(x)=x^3+2x$."
        self.item.save(update_fields=["enonce_markdown"])
        _make_cours(self.subject, cursus=self.cursus, tags=[self.theme], external_id="cours-hors-sujet",
                    titre="Étudier une suite géométrique")
        pertinent = _make_cours(self.subject, cursus=self.cursus, tags=[self.theme], external_id="cours-pertinent",
                                titre="Calculer la dérivée d'un polynôme")

        self.assertIn(f"[COURS_LINK:{pertinent.slug}]", self._corrige_via_api())

    def _cours_par_lignee(self, titre, external_id):
        # Cours tagué d'une technique différente du thème de l'item, mais tiré d'un
        # exercice du cursus dont une question porte ce thème.
        cours = _make_cours(self.subject, external_id=external_id, titre=titre,
                            tags=[Tag.objects.create(name=f"technique {external_id}")])
        lesson = Lesson.objects.create(
            title=f"Épreuve {external_id}", subject=self.subject, lesson_type=LessonType.CORR,
            statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL,
        )
        lesson.cursus.add(self.cursus)
        question = _make_question(lesson, "1")
        question.themes.add(self.theme)
        RappelDeMethode.objects.create(
            exercise=question.exercise, external_id=f"rdm-{external_id}", competence="C",
            contenu_markdown="Méthode.", cours=cours,
        )
        return cours

    def test_cours_found_through_exercise_lineage_when_titles_agree(self):
        self.item.enonce_markdown = "Calculer la dérivée d'une fonction polynôme de degré trois."
        self.item.save(update_fields=["enonce_markdown"])
        cours = self._cours_par_lignee("Dériver une fonction polynôme de degré trois", "cours-lignee")

        self.assertIn(f"[COURS_LINK:{cours.slug}]", self._corrige_via_api())

    def test_exercise_lineage_ignored_when_only_instruction_words_match(self):
        # « Déterminer la nature exacte… » ne partage que des mots de consigne.
        self.item.enonce_markdown = "Déterminer la nature exacte de la transformation, justifier."
        self.item.save(update_fields=["enonce_markdown"])
        self._cours_par_lignee("Déterminer la nature exacte d'un quadrilatère", "cours-consigne")

        self.assertNotIn("COURS_LINK", self._corrige_via_api())

    def test_reveal_corrige_denied_for_another_users_session(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]

        other_user = User.objects.create_user(phone_number="677200004", password="x")
        self.client.force_authenticate(user=other_user)
        response = self.client.get(f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/corrige/")

        self.assertEqual(response.status_code, 404)

    def test_complete_session_computes_score_by_theme(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]
        self.client.post(
            f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/answer/",
            {"resultat_declare": ResultatDeclare.REUSSI}, format="json",
        )

        response = self.client.post(f"/quiz/sessions/{session_id}/completer/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["score"], 1)
        self.assertEqual(response.data["questions_repondues"], 1)
        theme = Tag.objects.get(name="dérivation")
        self.assertEqual(
            response.data["par_theme"],
            [{
                "theme": "dérivation", "theme_id": theme.pk, "subject_code": "MATHS",
                "total": 1, "reussies": 1, "cours": None,
                # R6 : un premier quiz sur ce thème le fait passer de « jamais tenté » à « découvert ».
                "niveau_avant": None, "niveau_apres": "decouvert",
            }],
        )
        self.assertIsNotNone(QuizSession.objects.get(pk=session_id).completed_at)

    def test_complete_session_suggests_a_cours_for_a_theme_below_seuil_maitrise(self):
        """
        Rater un thème doit mener droit au cours qui corrige la lacune - jamais sous
        un thème réussi (rien à corriger), et jamais un lien mort si aucun cours ne
        correspond (voir quiz.views._cours_pour_theme, même cascade que le lien
        "Voir le cours complet" déjà injecté dans un corrigé de quiz).
        """
        cours = _make_cours(
            self.subject, cursus=self.cursus, tags=[self.theme], titre="Dérivation - la méthode",
        )
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]
        self.client.post(
            f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/answer/",
            {"resultat_declare": ResultatDeclare.ECHEC}, format="json",
        )

        response = self.client.post(f"/quiz/sessions/{session_id}/completer/")

        theme_entry = response.data["par_theme"][0]
        self.assertEqual(theme_entry["reussies"], 0)
        self.assertIsNotNone(theme_entry["cours"])
        self.assertEqual(theme_entry["cours"]["slug"], cours.slug)

    def test_le_cours_recommande_repond_a_la_question_ratee_pas_a_la_derniere(self):
        # Test élève Tle C 2026-11-07 : « Revoir le cours : équation du second degré à discriminant complexe »
        # alors que cette question-là était réussie et que la ratée portait sur les similitudes. Les deux
        # questions sont du même thème ; la réussie est la DERNIÈRE de la séance.
        rate = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="rate")
        rate.enonce_markdown = "Déterminer le centre, le rapport et l'angle de la similitude directe."
        rate.save(update_fields=["enonce_markdown"])
        reussie = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="reussie")
        reussie.enonce_markdown = "Résoudre l'équation du second degré à discriminant complexe."
        reussie.save(update_fields=["enonce_markdown"])
        # Le cours « discriminant » est créé en premier : à égalité de mots il l'emporterait au plus petit id.
        _make_cours(
            self.subject, cursus=self.cursus, tags=[self.theme], titre="Équation du second degré à discriminant complexe",
            external_id="cours-discriminant",
        )
        similitudes = _make_cours(
            self.subject, cursus=self.cursus, tags=[self.theme], titre="Similitude directe : centre, rapport et angle",
            external_id="cours-similitudes",
        )
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        for ordre, (item, resultat) in enumerate(((rate, ResultatDeclare.ECHEC), (reussie, ResultatDeclare.REUSSI)), start=1):
            quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=ordre)
            QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=resultat)
        self._subscribe()
        self.client.force_authenticate(user=self.user)

        response = self.client.post(f"/quiz/sessions/{session.id}/completer/")

        entree = next(e for e in response.data["par_theme"] if e["theme"] == "dérivation")
        self.assertEqual(entree["cours"]["slug"], similitudes.slug)

    def test_complete_session_cours_stays_null_without_a_matching_cours(self):
        # Thème raté, mais aucun Cours publié ne le couvre - jamais de lien mort.
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        quiz_question_id = start.data["questions"][0]["id"]
        self.client.post(
            f"/quiz/sessions/{session_id}/questions/{quiz_question_id}/answer/",
            {"resultat_declare": ResultatDeclare.ECHEC}, format="json",
        )

        response = self.client.post(f"/quiz/sessions/{session_id}/completer/")

        self.assertIsNone(response.data["par_theme"][0]["cours"])

    def _completed_session_id(self):
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        session_id = start.data["id"]
        self.client.post(f"/quiz/sessions/{session_id}/completer/")
        return session_id

    @patch("quiz.views.queue_quiz_fiche_pdf_generation")
    def test_fiche_pdf_works_for_a_session_still_in_progress(self, mock_queue):
        # Le tirage des QuizQuestion est figé à la création (voir QuizQuestion, "jamais
        # modifiée après création") - le contenu des deux PDF ne dépend donc pas de
        # l'avancement de l'élève, voir la docstring de quiz.views.quiz_fiche_pdf.
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")

        response = self.client.post(f"/quiz/sessions/{start.data['id']}/fiche-pdf/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["statut"], StatutFichePdf.EN_COURS)
        mock_queue.assert_called_once_with(start.data["id"])

    @patch("quiz.views.queue_quiz_fiche_pdf_generation")
    def test_fiche_pdf_denied_without_active_subscription(self, mock_queue):
        # Revérifié à chaque appel (pas seulement au moment du quiz) : l'abonnement a pu
        # expirer depuis - voir _has_active_subscription.
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        session_id = self._completed_session_id()
        Subscription.objects.filter(user=self.user, cursus=self.cursus).delete()

        response = self.client.post(f"/quiz/sessions/{session_id}/fiche-pdf/")

        self.assertEqual(response.status_code, 403)
        mock_queue.assert_not_called()

    @patch("quiz.views.queue_quiz_fiche_pdf_generation")
    def test_fiche_pdf_post_queues_generation_once(self, mock_queue):
        # Un deuxième POST pendant que la génération tourne déjà ne doit pas relancer un
        # second processus détaché - voir la docstring de quiz_fiche_pdf.
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        session_id = self._completed_session_id()

        first = self.client.post(f"/quiz/sessions/{session_id}/fiche-pdf/")
        second = self.client.post(f"/quiz/sessions/{session_id}/fiche-pdf/")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(
            first.data, {"statut": StatutFichePdf.EN_COURS, "sujet_pdf_disponible": False, "corrige_pdf_disponible": False},
        )
        self.assertEqual(second.data["statut"], StatutFichePdf.EN_COURS)
        mock_queue.assert_called_once_with(session_id)

    def test_fiche_pdf_get_polls_without_triggering_generation(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        session_id = self._completed_session_id()

        response = self.client.get(f"/quiz/sessions/{session_id}/fiche-pdf/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data, {"statut": "", "sujet_pdf_disponible": False, "corrige_pdf_disponible": False},
        )
        self.assertEqual(QuizSession.objects.get(pk=session_id).fiche_pdf_statut, "")

    def test_download_sujet_and_corrige_pdf_not_yet_generated(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        session_id = self._completed_session_id()

        self.assertEqual(self.client.get(f"/quiz/sessions/{session_id}/sujet.pdf").status_code, 404)
        self.assertEqual(self.client.get(f"/quiz/sessions/{session_id}/corrige.pdf").status_code, 404)

    def test_fiche_pdf_endpoints_denied_for_another_users_session(self):
        self._subscribe()
        self.client.force_authenticate(user=self.user)
        session_id = self._completed_session_id()

        other_user = User.objects.create_user(phone_number="677200005", password="x")
        self.client.force_authenticate(user=other_user)

        self.assertEqual(self.client.get(f"/quiz/sessions/{session_id}/fiche-pdf/").status_code, 404)
        self.assertEqual(self.client.get(f"/quiz/sessions/{session_id}/sujet.pdf").status_code, 404)
        self.assertEqual(self.client.get(f"/quiz/sessions/{session_id}/corrige.pdf").status_code, 404)


class EnregistrerResultatPourRevisionTests(TestCase):
    """quiz.services.enregistrer_resultat_pour_revision - moteur de la file de révision
    espacée (RevisionSchedule) : un échec (ré)ouvre un thème au palier 0 (J+1), une
    réussite fait avancer un thème déjà suivi, jamais un thème qui n'a jamais posé
    problème - voir la docstring de la fonction pour la justification pédagogique."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200013", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.theme = Tag.objects.create(name="dérivation")

    def _echeance_atteinte(self):
        """Avance le temps jusqu'à l'échéance : une réussite ne compte qu'à partir de due_at."""
        RevisionSchedule.objects.filter(profil=self.profil, theme=self.theme).update(due_at=timezone.localdate())

    def test_failure_opens_a_schedule_at_the_first_palier(self):
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=False)

        schedule = RevisionSchedule.objects.get(profil=self.profil, cursus=self.cursus, theme=self.theme)
        self.assertEqual(schedule.palier, 0)
        self.assertEqual(schedule.due_at, timezone.localdate() + timedelta(days=LEITNER_INTERVALS_JOURS[0]))

    def test_success_without_an_existing_schedule_creates_nothing(self):
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=True)

        self.assertFalse(RevisionSchedule.objects.filter(profil=self.profil, theme=self.theme).exists())

    def test_success_before_the_due_date_changes_nothing(self):
        """Trois bonnes réponses dans le quiz où le thème vient d'être raté ne le font pas avancer :
        il sortait de la file le jour même, sans jamais avoir été revu à J+1."""
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=False)

        for _ in range(len(LEITNER_INTERVALS_JOURS) + 1):
            enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=True)

        schedule = RevisionSchedule.objects.get(profil=self.profil, cursus=self.cursus, theme=self.theme)
        self.assertEqual(schedule.palier, 0)
        self.assertEqual(schedule.due_at, timezone.localdate() + timedelta(days=LEITNER_INTERVALS_JOURS[0]))

    def test_only_one_palier_per_day(self):
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=False)
        self._echeance_atteinte()

        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=True)
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=True)

        schedule = RevisionSchedule.objects.get(profil=self.profil, cursus=self.cursus, theme=self.theme)
        self.assertEqual(schedule.palier, 1)

    def test_success_advances_an_existing_schedule_to_the_next_palier(self):
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=False)
        self._echeance_atteinte()

        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=True)

        schedule = RevisionSchedule.objects.get(profil=self.profil, cursus=self.cursus, theme=self.theme)
        self.assertEqual(schedule.palier, 1)
        self.assertEqual(schedule.due_at, timezone.localdate() + timedelta(days=LEITNER_INTERVALS_JOURS[1]))

    def test_success_at_the_last_palier_graduates_the_theme_out_of_the_queue(self):
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=False)
        for _ in range(len(LEITNER_INTERVALS_JOURS) - 1):
            self._echeance_atteinte()
            enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=True)
        self._echeance_atteinte()

        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=True)

        self.assertFalse(RevisionSchedule.objects.filter(profil=self.profil, theme=self.theme).exists())

    def test_a_relapse_resets_an_advanced_schedule_back_to_the_first_palier(self):
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=False)
        self._echeance_atteinte()
        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=True)

        enregistrer_resultat_pour_revision(self.profil, self.cursus, self.subject, self.theme, correcte=False)

        schedule = RevisionSchedule.objects.get(profil=self.profil, cursus=self.cursus, theme=self.theme)
        self.assertEqual(schedule.palier, 0)
        self.assertEqual(schedule.due_at, timezone.localdate() + timedelta(days=LEITNER_INTERVALS_JOURS[0]))


class RevisionsDuesServiceTests(TestCase):
    """quiz.services.revisions_dues - ne renvoie que les échéances déjà atteintes,
    triées de la plus en retard à la moins en retard (voir RevisionSchedule.Meta.ordering)."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200014", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")

    def _make_schedule(self, theme_name, due_at, cursus=None):
        theme = Tag.objects.create(name=theme_name)
        return RevisionSchedule.objects.create(
            profil=self.profil, cursus=cursus or self.cursus, subject=self.subject, theme=theme, due_at=due_at,
        )

    def test_future_schedules_are_excluded(self):
        self._make_schedule("pas-encore-du", timezone.localdate() + timedelta(days=3))

        self.assertEqual(list(revisions_dues(self.profil)), [])

    def test_due_today_and_overdue_are_included_most_overdue_first(self):
        du_aujourdhui = self._make_schedule("aujourdhui", timezone.localdate())
        tres_en_retard = self._make_schedule("tres-en-retard", timezone.localdate() - timedelta(days=5))

        self.assertEqual(list(revisions_dues(self.profil)), [tres_en_retard, du_aujourdhui])

    def test_scoped_to_the_requested_user(self):
        other_user = User.objects.create_user(phone_number="677200015", password="x")
        RevisionSchedule.objects.create(
            profil=other_user.profils.first(), cursus=self.cursus, subject=self.subject,
            theme=Tag.objects.create(name="pas-le-mien"), due_at=timezone.localdate(),
        )

        self.assertEqual(list(revisions_dues(self.profil)), [])


class RevisionsDuesApiTests(TestCase):
    """GET /quiz/revisions/ (quiz.views.list_revisions_dues) et son déclenchement via
    POST .../answer/ (voir quiz.views.answer_question, seul appelant réel de
    enregistrer_resultat_pour_revision côté production)."""

    def setUp(self):
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.theme = Tag.objects.create(name="dérivation")
        self.user = User.objects.create_user(phone_number="677200016", password="x")
        self.profil = self.user.profils.first()
        self.client = APIClient()
        Subscription.objects.create(
            user=self.user, profil=self.profil, cursus=self.cursus, expires_at=timezone.now() + timedelta(days=1),
        )
        self.client.force_authenticate(user=self.user)

    def test_answering_incorrectly_schedules_the_theme_for_tomorrow_not_today(self):
        # J+1 : une notion ratée aujourd'hui ne doit pas encombrer la file "à réviser"
        # du jour même - elle n'y entre qu'à partir de demain (voir revisions_dues,
        # due_at__lte=aujourd'hui).
        _make_competence_item(
            self.subject, self.cursus, theme=self.theme, numero="1",
            type_reponse=TypeReponse.QCM, choix=[{"lettre": "a", "texte": "x"}], reponse_correcte="b",
        )
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        quiz_question_id = start.data["questions"][0]["id"]

        self.client.post(
            f"/quiz/sessions/{start.data['id']}/questions/{quiz_question_id}/answer/",
            {"reponse_choisie": "a"}, format="json",  # "a" != reponse_correcte ("b") : réponse fausse
        )

        schedule = RevisionSchedule.objects.get(profil=self.profil, theme=self.theme)
        self.assertEqual(schedule.palier, 0)
        self.assertEqual(schedule.due_at, timezone.localdate() + timedelta(days=LEITNER_INTERVALS_JOURS[0]))
        self.assertEqual(self.client.get("/quiz/revisions/").data, [])

    def test_theme_appears_in_the_queue_once_its_due_date_is_reached(self):
        _make_competence_item(
            self.subject, self.cursus, theme=self.theme, numero="1",
            type_reponse=TypeReponse.QCM, choix=[{"lettre": "a", "texte": "x"}], reponse_correcte="b",
        )
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        quiz_question_id = start.data["questions"][0]["id"]
        self.client.post(
            f"/quiz/sessions/{start.data['id']}/questions/{quiz_question_id}/answer/",
            {"reponse_choisie": "a"}, format="json",
        )
        # Simule le passage du temps : la fenêtre J+1 posée par la réponse ci-dessus
        # est désormais atteinte.
        RevisionSchedule.objects.filter(profil=self.profil, theme=self.theme).update(
            due_at=timezone.localdate() - timedelta(days=1),
        )

        response = self.client.get("/quiz/revisions/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        due = response.data[0]
        self.assertEqual(due["theme"], "dérivation")
        self.assertEqual(due["theme_id"], self.theme.id)
        self.assertEqual(due["subject_label"], self.subject.label)
        self.assertEqual(due["jours_retard"], 1)
        self.assertEqual(due["cours"], [])

    def test_answering_correctly_never_creates_an_entry(self):
        _make_competence_item(
            self.subject, self.cursus, theme=self.theme, numero="1",
            type_reponse=TypeReponse.QCM, choix=[{"lettre": "a", "texte": "x"}], reponse_correcte="a",
        )
        start = self.client.post("/quiz/sessions/", {"cursus": self.cursus.id}, format="json")
        quiz_question_id = start.data["questions"][0]["id"]

        self.client.post(
            f"/quiz/sessions/{start.data['id']}/questions/{quiz_question_id}/answer/",
            {"reponse_choisie": "a"}, format="json",
        )

        self.assertFalse(RevisionSchedule.objects.filter(profil=self.profil, theme=self.theme).exists())

    def test_includes_published_cours_covering_the_same_theme(self):
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            due_at=timezone.localdate(),
        )
        cours = _make_cours(self.subject, cursus=self.cursus, tags=[self.theme], titre="Dérivées : la méthode")

        response = self.client.get("/quiz/revisions/")

        self.assertEqual(
            response.data[0]["cours"],
            [{
                "id": cours.id, "slug": cours.slug, "titre": cours.titre, "has_access": True,
                "apercu_contenu": {"has_exemple_resolu": False, "exercices_count": 0},
            }],
        )

    def test_excludes_cours_for_a_different_theme(self):
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            due_at=timezone.localdate(),
        )
        autre_theme = Tag.objects.create(name="autre-notion")
        _make_cours(self.subject, cursus=self.cursus, tags=[autre_theme], titre="Sans rapport")

        response = self.client.get("/quiz/revisions/")

        self.assertEqual(response.data[0]["cours"], [])

    def test_a_cours_common_to_all_series_is_still_included(self):
        # cursus vide sur le Cours = "toutes séries" (voir Cours.cursus, blank=True) -
        # doit rester rattaché à la file de révision d'une série précise malgré tout.
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            due_at=timezone.localdate(),
        )
        # La matière se passe bien à cet examen (une révision naît d'un item de quiz) : c'est ce qui rattache un cours
        # sans source à l'examen (voir q_cours_du_cursus).
        _make_competence_item(
            self.subject, self.cursus, theme=self.theme, numero="1",
            type_reponse=TypeReponse.QCM, choix=[{"lettre": "a", "texte": "x"}], reponse_correcte="a",
        )
        cours = _make_cours(self.subject, cursus=None, tags=[self.theme], titre="Notion commune")

        response = self.client.get("/quiz/revisions/")

        self.assertEqual(
            response.data[0]["cours"],
            [{
                "id": cours.id, "slug": cours.slug, "titre": cours.titre, "has_access": True,
                "apercu_contenu": {"has_exemple_resolu": False, "exercices_count": 0},
            }],
        )

    def test_requires_authentication(self):
        self.client.force_authenticate(user=None)

        response = self.client.get("/quiz/revisions/")

        self.assertIn(response.status_code, (401, 403))


class MaitriseParThemeTests(TestCase):
    """quiz.services.maitrise_par_theme - contrairement à RevisionSchedule (qui
    disparaît une fois un thème gradué, voir enregistrer_resultat_pour_revision), cette
    vue agrège la TOTALITÉ de l'historique de réponses d'un utilisateur : elle doit
    aussi montrer ce qui est déjà maîtrisé, pas seulement les lacunes."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200017", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.other_cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="D")
        self.theme = Tag.objects.create(name="dérivation")

    def _repondre(self, item, correcte, cursus=None):
        session = QuizSession.objects.create(profil=self.profil, cursus=cursus or self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        resultat = ResultatDeclare.REUSSI if correcte else ResultatDeclare.ECHEC
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=resultat)

    def test_aggregates_across_several_sessions_and_rounds_the_rate(self):
        item = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="1")
        self._repondre(item, correcte=True)
        self._repondre(item, correcte=True)
        self._repondre(item, correcte=False)  # 2/3 -> 67% (arrondi, pas tronqué à 66%)

        maitrise = maitrise_par_theme(self.profil)

        self.assertEqual(len(maitrise), 1)
        entry = maitrise[0]
        self.assertEqual(entry["theme"], "dérivation")
        self.assertEqual(entry["subject_label"], self.subject.label)
        self.assertEqual(entry["total"], 3)
        self.assertEqual(entry["reussies"], 2)
        self.assertEqual(entry["taux"], 67)

    def test_theme_currently_in_the_revision_queue_is_flagged(self):
        item = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="1")
        self._repondre(item, correcte=False)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            due_at=timezone.localdate() + timedelta(days=1),
        )

        entry = maitrise_par_theme(self.profil)[0]

        self.assertTrue(entry["en_revision"])

    def test_theme_never_flagged_for_revision_is_not_marked(self):
        item = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="1")
        self._repondre(item, correcte=True)

        entry = maitrise_par_theme(self.profil)[0]

        self.assertFalse(entry["en_revision"])

    def test_sorted_from_weakest_to_strongest(self):
        theme_fort = Tag.objects.create(name="fort")
        item_faible = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="1")
        item_fort = _make_competence_item(self.subject, self.cursus, theme=theme_fort, numero="2")
        self._repondre(item_faible, correcte=False)
        self._repondre(item_fort, correcte=True)

        maitrise = maitrise_par_theme(self.profil)

        self.assertEqual([entry["theme"] for entry in maitrise], ["dérivation", "fort"])

    def test_scoped_to_a_cursus_when_provided(self):
        item_ici = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="1")
        item_ailleurs = _make_competence_item(self.subject, self.other_cursus, theme=self.theme, numero="2")
        self._repondre(item_ici, correcte=True, cursus=self.cursus)
        self._repondre(item_ailleurs, correcte=False, cursus=self.other_cursus)

        maitrise = maitrise_par_theme(self.profil, cursus=self.cursus)

        self.assertEqual(len(maitrise), 1)
        self.assertEqual(maitrise[0]["total"], 1)
        self.assertEqual(maitrise[0]["reussies"], 1)

    def test_scoped_to_the_requesting_user(self):
        other_user = User.objects.create_user(phone_number="677200018", password="x")
        item = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="1")
        session = QuizSession.objects.create(
            profil=other_user.profils.first(), cursus=self.cursus, mode=ModeQuiz.PRATIQUE,
        )
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=ResultatDeclare.REUSSI)

        self.assertEqual(maitrise_par_theme(self.profil), [])

    def test_legacy_catalog_question_answers_are_excluded(self):
        # Historique pré-bascule : plusieurs thèmes possibles par question (M2M), donc
        # aucune agrégation fiable par thème unique - jamais inclus ici (même
        # restriction que _poids_par_theme/enregistrer_resultat_pour_revision).
        lesson = Lesson.objects.create(
            title="Maths BAC C", subject=self.subject, lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE,
        )
        lesson.cursus.add(self.cursus)
        question = _make_question(lesson, "1")
        question.themes.add(self.theme)
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, question=question, ordre=1)
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=ResultatDeclare.REUSSI)

        self.assertEqual(maitrise_par_theme(self.profil), [])


class MaitriseApiTests(TestCase):
    """GET /quiz/maitrise/ (quiz.views.maitrise)."""

    def setUp(self):
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.theme = Tag.objects.create(name="dérivation")
        self.user = User.objects.create_user(phone_number="677200019", password="x")
        self.profil = self.user.profils.first()
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

        item = _make_competence_item(self.subject, self.cursus, theme=self.theme, numero="1")
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=ResultatDeclare.REUSSI)

    def test_requires_authentication(self):
        self.client.force_authenticate(user=None)

        response = self.client.get("/quiz/maitrise/")

        self.assertIn(response.status_code, (401, 403))

    def test_returns_aggregated_payload(self):
        response = self.client.get("/quiz/maitrise/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["theme"], "dérivation")
        self.assertEqual(response.data[0]["taux"], 100)

    def test_cursus_query_param_filters_the_result(self):
        other_cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="D")

        response = self.client.get(f"/quiz/maitrise/?cursus={other_cursus.id}")

        self.assertEqual(response.data, [])


class ConstruireParcoursTests(TestCase):
    """quiz.services.construire_parcours - vue séquencée du programme officiel,
    enrichie de la progression réelle de l'utilisateur savoir par savoir."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200021", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")

        self.module_2 = Module.objects.create(
            subject=self.subject, classe="Tle", serie_label="C", numero="2", titre="Second module", ordre=2,
        )
        self.module_2.cursus.add(self.cursus)
        self.module_1 = Module.objects.create(
            subject=self.subject, classe="Tle", serie_label="C", numero="1", titre="Premier module", ordre=1,
        )
        self.module_1.cursus.add(self.cursus)
        self.savoir_1b = Savoir.objects.create(module=self.module_1, numero="II", intitule="Second savoir", ordre=2)
        self.savoir_1a = Savoir.objects.create(module=self.module_1, numero="I", intitule="Premier savoir", ordre=1)

    def _repondre(self, item, correcte):
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        resultat = ResultatDeclare.REUSSI if correcte else ResultatDeclare.ECHEC
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=resultat)

    def test_orders_modules_and_savoirs_by_ordre_not_creation(self):
        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        self.assertEqual([m["titre"] for m in parcours], ["Premier module", "Second module"])
        self.assertEqual(
            [s["intitule"] for s in parcours[0]["savoirs"]], ["Premier savoir", "Second savoir"],
        )

    def test_savoir_without_any_content_still_appears(self):
        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        savoir_payload = parcours[0]["savoirs"][0]
        self.assertEqual(savoir_payload["taux"], None)
        self.assertFalse(savoir_payload["has_quiz"])
        self.assertEqual(savoir_payload["cours"], [])

    def test_taux_reflects_real_answers(self):
        theme = Tag.objects.create(name="premier-savoir-theme", savoir_officiel=self.savoir_1a)
        item = _make_competence_item(self.subject, self.cursus, theme=theme, numero="1")
        self._repondre(item, correcte=True)
        self._repondre(item, correcte=False)

        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        savoir_payload = parcours[0]["savoirs"][0]
        self.assertEqual(savoir_payload["taux"], 50)
        self.assertTrue(savoir_payload["has_quiz"])

    def test_en_revision_flag_from_revision_schedule(self):
        theme = Tag.objects.create(name="theme-en-echec", savoir_officiel=self.savoir_1a)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=theme,
            due_at=timezone.localdate() + timedelta(days=1),
        )

        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        self.assertTrue(parcours[0]["savoirs"][0]["en_revision"])

    def test_a_lu_le_cours_flag_from_lecture_progress(self):
        theme = Tag.objects.create(name="theme-cours", savoir_officiel=self.savoir_1a)
        cours = _make_cours(self.subject, cursus=self.cursus, tags=[theme], titre="Le cours")
        LectureProgress.objects.create(profil=self.profil, cours=cours)

        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        savoir_payload = parcours[0]["savoirs"][0]
        self.assertTrue(savoir_payload["a_lu_le_cours"])
        self.assertEqual(
            savoir_payload["cours"], [{"slug": cours.slug, "titre": cours.titre, "sous_theme": cours.sous_theme}],
        )

    def test_cours_found_through_a_different_tag_sharing_the_savoir(self):
        # Même situation réelle que quiz.views._cours_pour_theme (niveau 2) :
        # le cours est tagué différemment du quiz, les deux partagent le savoir.
        theme_quiz = Tag.objects.create(name="theme-quiz", savoir_officiel=self.savoir_1a)
        theme_cours = Tag.objects.create(name="theme-cours-distinct", savoir_officiel=self.savoir_1a)
        _make_competence_item(self.subject, self.cursus, theme=theme_quiz, numero="1")
        cours = _make_cours(self.subject, cursus=self.cursus, tags=[theme_cours], titre="Cours indirect")

        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        savoir_payload = parcours[0]["savoirs"][0]
        self.assertEqual(
            savoir_payload["cours"], [{"slug": cours.slug, "titre": cours.titre, "sous_theme": cours.sous_theme}],
        )

    def test_returns_several_distinct_cours_for_the_same_savoir(self):
        # L'assimilation d'un savoir peut demander plus d'une leçon (voir sa
        # docstring) - contrairement à l'ancien comportement qui n'exposait que le
        # premier Cours trouvé, .first() sur un queryset par ailleurs souvent
        # multi-résultats (un Tag est partagé par plusieurs Cours).
        theme = Tag.objects.create(name="theme-plusieurs-cours", savoir_officiel=self.savoir_1a)
        cours_a = _make_cours(
            self.subject, cursus=self.cursus, tags=[theme], titre="Cours A", external_id="cours-a",
        )
        cours_b = _make_cours(
            self.subject, cursus=self.cursus, tags=[theme], titre="Cours B", external_id="cours-b",
        )

        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        savoir_payload = parcours[0]["savoirs"][0]
        self.assertEqual([c["slug"] for c in savoir_payload["cours"]], [cours_a.slug, cours_b.slug])

    def test_caps_cours_at_parcours_cours_par_savoir_max(self):
        theme = Tag.objects.create(name="theme-beaucoup-de-cours", savoir_officiel=self.savoir_1a)
        for i in range(PARCOURS_COURS_PAR_SAVOIR_MAX + 2):
            _make_cours(
                self.subject, cursus=self.cursus, tags=[theme], titre=f"Cours {i}", external_id=f"cours-cap-{i}",
            )

        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        savoir_payload = parcours[0]["savoirs"][0]
        self.assertEqual(len(savoir_payload["cours"]), PARCOURS_COURS_PAR_SAVOIR_MAX)

    def test_deduplicates_cours_sharing_the_same_sous_theme(self):
        # Deux Cours distincts peuvent légitimement partager le même sous_theme (ex.
        # deux exercices différents sur "Nombres complexes - similitudes") - les
        # afficher tous les deux produirait deux boutons visuellement identiques
        # mais menant à des pages différentes, plutôt qu'un choix utile.
        theme = Tag.objects.create(name="theme-sous-themes-partages", savoir_officiel=self.savoir_1a)
        doublon_1 = _make_cours(
            self.subject, cursus=self.cursus, tags=[theme], titre="Doublon 1", external_id="cours-doublon-1",
            sous_theme="Même sous-thème",
        )
        _make_cours(
            self.subject, cursus=self.cursus, tags=[theme], titre="Doublon 2", external_id="cours-doublon-2",
            sous_theme="Même sous-thème",
        )
        autre = _make_cours(
            self.subject, cursus=self.cursus, tags=[theme], titre="Autre", external_id="cours-autre",
            sous_theme="Sous-thème distinct",
        )

        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        savoir_payload = parcours[0]["savoirs"][0]
        # Le premier des deux doublons (ordre par id) est gardé, le second exclu -
        # l'espace libéré profite à "autre", pas gaspillé sur un libellé répété.
        self.assertEqual([c["slug"] for c in savoir_payload["cours"]], [doublon_1.slug, autre.slug])


class ConstruireParcoursParFrequenceTests(TestCase):
    """quiz.services.construire_parcours_par_frequence - classement des thèmes réels
    par fréquence d'examen, qui remplace le Module→Savoir pour
    SUBJECTS_PARCOURS_PAR_FREQUENCE (voir
    project_parcours_par_frequence_conception_2026_09_14)."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200023", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")

    def test_below_reliability_floor_returns_none(self):
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS - 1):
            tag = Tag.objects.create(name=f"theme-{i}")
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])

        self.assertIsNone(construire_parcours_par_frequence(self.profil, self.cursus, self.subject))

    def test_ranks_themes_by_number_of_distinct_lessons(self):
        frequent = Tag.objects.create(name="frequent")
        rare = Tag.objects.create(name="rare")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            themes = [frequent, rare] if i < 2 else [frequent]
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [themes])

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        self.assertEqual(themes[0]["intitule"], "frequent")
        self.assertEqual(themes[0]["nb_epreuves"], SEUIL_MINIMUM_THEMES_PARCOURS)
        self.assertEqual(themes[0]["frequence_pct"], 100)
        self.assertEqual(themes[1]["intitule"], "rare")
        self.assertEqual(themes[1]["nb_epreuves"], 2)

    def test_merges_known_alias_variants_into_a_single_theme(self):
        variante, canonique = next(iter(TAGS_ALIAS_PARCOURS_FREQUENCE.items()))
        tag_canonique = Tag.objects.create(name=canonique)
        tag_variante = Tag.objects.create(name=variante)
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            tag = tag_canonique if i % 2 == 0 else tag_variante
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        noms = [t["intitule"] for t in themes]
        self.assertEqual(noms.count(canonique), 1)
        self.assertNotIn(variante, noms)
        self.assertEqual(themes[0]["nb_epreuves"], SEUIL_MINIMUM_THEMES_PARCOURS)

    def test_a_lesson_mobilizing_both_alias_variants_counts_once(self):
        variante, canonique = next(iter(TAGS_ALIAS_PARCOURS_FREQUENCE.items()))
        tag_canonique = Tag.objects.create(name=canonique)
        tag_variante = Tag.objects.create(name=variante)
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag_canonique, tag_variante]])

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        # Union, jamais la somme (voir la docstring) : sinon la fréquence dépasserait
        # nb_sessions_disponibles, un non-sens pour un frequence_pct.
        self.assertEqual(themes[0]["nb_epreuves"], SEUIL_MINIMUM_THEMES_PARCOURS)
        self.assertEqual(themes[0]["frequence_pct"], 100)

    def test_excludes_blocklisted_junk_tags(self):
        junk_name = next(iter(TAGS_BLOCKLIST_PARCOURS_FREQUENCE))
        junk = Tag.objects.create(name=junk_name)
        real = Tag.objects.create(name="notion-reelle")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[junk, real]])

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        self.assertNotIn(junk_name, [t["intitule"] for t in themes])

    def test_excludes_themes_below_occurrences_min(self):
        singleton = Tag.objects.create(name="une-seule-fois")
        recurrent = Tag.objects.create(name="recurrent")
        _make_lesson_avec_themes(self.subject, self.cursus, "Lesson 0", [[singleton, recurrent]])
        for i in range(1, SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[recurrent]])
        self.assertEqual(PARCOURS_FREQUENCE_OCCURRENCES_MIN, 2)

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        self.assertNotIn("une-seule-fois", [t["intitule"] for t in themes])
        self.assertIn("recurrent", [t["intitule"] for t in themes])

    def test_savoir_label_is_the_dominant_savoir_officiel_among_its_questions(self):
        module = Module.objects.create(subject=self.subject, classe="Tle", serie_label="C", numero="1", titre="M")
        savoir_majoritaire = Savoir.objects.create(module=module, numero="I", intitule="Savoir majoritaire")
        savoir_minoritaire = Savoir.objects.create(module=module, numero="II", intitule="Savoir minoritaire")
        tag = Tag.objects.create(name="theme-avec-savoir")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            lesson = _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])
            question = lesson.exercises.get().questions.get()
            question.savoir_officiel = savoir_majoritaire if i < 6 else savoir_minoritaire
            question.save()

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        self.assertEqual(themes[0]["savoir_label"], "Savoir majoritaire")

    def test_theme_without_any_savoir_officiel_still_appears_unlabelled(self):
        # Le point même de cette conception (voir sa docstring) : un thème hors
        # référentiel (ex. calorimétrie) reste affiché sans étiquette plutôt que
        # d'être exclu.
        tag = Tag.objects.create(name="theme-hors-referentiel")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        self.assertEqual(themes[0]["intitule"], "theme-hors-referentiel")
        self.assertIsNone(themes[0]["savoir_label"])

    def test_theme_to_quiz_is_direct_via_competence_item(self):
        tag = Tag.objects.create(name="theme-avec-quiz")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])
        _make_competence_item(self.subject, self.cursus, theme=tag, numero="1")

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        self.assertTrue(themes[0]["has_quiz"])

    def test_theme_to_cours_follows_rappel_de_methode_lineage_not_cours_cursus(self):
        # Cours.cursus est vide en pratique (voir la conception) - le vrai signal est
        # la lignée Cours←RappelDeMethode←Exercise←Lesson.cursus.
        tag = Tag.objects.create(name="theme-avec-cours")
        lesson = None
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            lesson = _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])
        cours = _make_cours(self.subject, tags=[tag], titre="Le cours du thème")
        exercise = lesson.exercises.get()
        RappelDeMethode.objects.create(
            exercise=exercise, external_id="rdm-theme-avec-cours", competence="x", contenu_markdown="x", cours=cours,
        )

        themes = construire_parcours_par_frequence(self.profil, self.cursus, self.subject)

        self.assertEqual(
            themes[0]["cours"], [{"slug": cours.slug, "titre": cours.titre, "sous_theme": cours.sous_theme}],
        )

    def test_other_subjects_are_untouched(self):
        self.assertNotIn("FRANCAIS", SUBJECTS_PARCOURS_PAR_FREQUENCE)


class ConstruireParcoursBranchesToFrequenceForStemSubjectsTests(TestCase):
    """construire_parcours doit basculer en mode fréquence pour
    SUBJECTS_PARCOURS_PAR_FREQUENCE quand le corpus est assez fourni, tout en restant
    consommable par resume_parcours sans changement (voir sa docstring)."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200024", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        module = Module.objects.create(subject=self.subject, classe="Tle", serie_label="C", numero="1", titre="M")
        module.cursus.add(self.cursus)
        Savoir.objects.create(module=module, numero="I", intitule="Un savoir du programme")

    def test_falls_back_to_module_savoir_below_the_reliability_floor(self):
        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        self.assertEqual(parcours[0]["titre"], "M")

    def test_switches_to_frequence_mode_once_reliable(self):
        tag = Tag.objects.create(name="theme-frequent")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.cursus, self.subject)

        self.assertEqual(len(parcours), 1)
        self.assertEqual(parcours[0]["savoirs"][0]["intitule"], "theme-frequent")

    def test_resume_parcours_still_works_in_frequence_mode(self):
        tag = Tag.objects.create(name="theme-frequent")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])

        resume = resume_parcours(self.profil, self.cursus)

        matiere = next(r for r in resume if r["subject_id"] == self.subject.id)
        self.assertEqual(matiere["total"], 1)

    def test_resume_parcours_donne_le_coefficient_de_la_matiere(self):
        """L'accueil abonné classe « Tes 2 matières » par coefficient x part restante (test élève Terminale A,
        2026-12-03) : le résumé porte le coefficient lu dans les épreuves, None quand aucune n'en porte."""
        tag = Tag.objects.create(name="theme-frequent")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            lesson = _make_lesson_avec_themes(self.subject, self.cursus, f"Lesson {i}", [[tag]])
            Lesson.objects.filter(pk=lesson.pk).update(coefficient="A : 4 ; C : 7", year=2020)

        resume = resume_parcours(self.profil, self.cursus)

        matiere = next(r for r in resume if r["subject_id"] == self.subject.id)
        self.assertEqual(matiere["coefficient"], 7.0)


class ParcoursInformatiqueParThemeTests(TestCase):
    """INFORMATIQUE (tronc commun, tous cursus) suit le classement des thèmes quand le
    corpus d'épreuves officielles est assez fourni, et retombe sur le Module→Savoir
    sinon (les Probatoire n'ont que 1 à 4 épreuves)."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200031", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="INFORMATIQUE")
        self.bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        module = Module.objects.create(subject=self.subject, classe="3e", serie_label="", numero="301", titre="M")
        module.cursus.add(self.bepc)
        Savoir.objects.create(module=module, numero="I", intitule="Un savoir du programme")

    def test_informatique_is_in_the_theme_mode_set(self):
        self.assertIn("INFORMATIQUE", SUBJECTS_PARCOURS_PAR_FREQUENCE)

    def test_bepc_switches_to_theme_mode_with_enough_official_exams(self):
        tag = Tag.objects.create(name="algorithmique-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Informatique BEPC {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.bepc, self.subject)

        self.assertEqual(len(parcours), 1)
        self.assertEqual(parcours[0]["savoirs"][0]["intitule"], "algorithmique-test")
        self.assertEqual(parcours[0]["savoirs"][0]["frequence_pct"], 100)

    def test_a_cursus_with_few_exams_uses_the_thin_corpus_regime_not_the_programme(self):
        tag = Tag.objects.create(name="algorithmique-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS - 1):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Informatique BEPC {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.bepc, self.subject)

        self.assertEqual(parcours[0]["numero"], "")
        self.assertEqual([s["intitule"] for s in parcours[0]["savoirs"]], ["algorithmique-test"])


class ParcoursEducationCiviqueParThemeTests(TestCase):
    """EDUCATION_CIVIQUE n'a aucun programme officiel (donc aucun Module→Savoir) : le
    classement des thèmes les plus tombés est son seul parcours, dès que le corpus
    d'épreuves officielles est assez fourni."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200032", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="EDUCATION_CIVIQUE")
        self.bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)

    def test_education_civique_is_in_the_theme_mode_set(self):
        self.assertIn("EDUCATION_CIVIQUE", SUBJECTS_PARCOURS_PAR_FREQUENCE)

    def test_bepc_without_programme_shows_themes_with_enough_official_exams(self):
        tag = Tag.objects.create(name="symboles nationaux-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Éducation civique BEPC {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.bepc, self.subject)

        self.assertEqual(len(parcours), 1)
        self.assertEqual(parcours[0]["savoirs"][0]["intitule"], "symboles nationaux-test")
        self.assertEqual(parcours[0]["savoirs"][0]["frequence_pct"], 100)

    def test_a_thin_corpus_without_programme_still_shows_its_themes(self):
        tag = Tag.objects.create(name="symboles nationaux-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS - 1):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Éducation civique BEPC {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.bepc, self.subject)

        self.assertEqual([s["intitule"] for s in parcours[0]["savoirs"]], ["symboles nationaux-test"])

    def test_without_any_lesson_there_is_nothing_to_show(self):
        self.assertEqual(construire_parcours(self.profil, self.bepc, self.subject), [])


class ParcoursLanguesVivantesParThemeTests(TestCase):
    """ANGLAIS et ESPAGNOL sont classés par thème dès que le cursus compte assez d'épreuves
    officielles (SUBJECTS_PARCOURS_PAR_FREQUENCE) ; en dessous du seuil, le Module→Savoir est
    conservé. L'ALLEMAND, au contenu quiz/cours encore trop lacunaire, reste hors du mode."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200034", password="x")
        self.profil = self.user.profils.first()
        self.bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)

    def _avec_programme(self, subject):
        module = Module.objects.create(subject=subject, classe="3e", serie_label="", numero="1", titre="M")
        module.cursus.add(self.bepc)
        Savoir.objects.create(module=module, numero="I", intitule="Un savoir du programme")

    def test_languages_are_declared_in_the_frequency_table(self):
        self.assertIn("ANGLAIS", SUBJECTS_PARCOURS_PAR_FREQUENCE)
        self.assertIn("ESPAGNOL", SUBJECTS_PARCOURS_PAR_FREQUENCE)
        self.assertNotIn("ALLEMAND", SUBJECTS_PARCOURS_PAR_FREQUENCE)

    def test_bepc_switches_to_theme_mode_with_enough_official_exams(self):
        for code in ("ANGLAIS", "ESPAGNOL"):
            with self.subTest(code=code):
                subject = Subject.objects.get(country__code="CM", code=code)
                self._avec_programme(subject)
                tag = Tag.objects.create(name=f"theme-{code}-test")
                for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
                    _make_lesson_avec_themes(subject, self.bepc, f"{code} BEPC {i}", [[tag]])

                parcours = construire_parcours(self.profil, self.bepc, subject)

                self.assertEqual(len(parcours), 1)
                self.assertEqual(parcours[0]["savoirs"][0]["intitule"], f"theme-{code}-test")
                self.assertEqual(parcours[0]["savoirs"][0]["frequence_pct"], 100)

    def test_a_thin_corpus_uses_the_thin_regime_instead_of_the_programme(self):
        for code in ("ANGLAIS", "ESPAGNOL"):
            with self.subTest(code=code):
                subject = Subject.objects.get(country__code="CM", code=code)
                self._avec_programme(subject)
                tag = Tag.objects.create(name=f"theme-{code}-test")
                for i in range(SEUIL_MINIMUM_THEMES_PARCOURS - 1):
                    _make_lesson_avec_themes(subject, self.bepc, f"{code} BEPC {i}", [[tag]])

                parcours = construire_parcours(self.profil, self.bepc, subject)

                self.assertEqual(parcours[0]["numero"], "")
                self.assertEqual([s["intitule"] for s in parcours[0]["savoirs"]], [f"theme-{code}-test"])


class ParcoursGeographieParThemeTests(TestCase):
    """GEOGRAPHIE est classée par thème en régime normal (SUBJECTS_PARCOURS_PAR_FREQUENCE) dès
    que le cursus compte assez d'épreuves officielles ; en dessous du seuil, le parcours
    Module→Savoir est conservé. Les thèmes de méthode sont exclus du classement."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200033", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="GEOGRAPHIE")
        self.bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        self.bac_c = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        for cursus, classe in ((self.bepc, "3e"), (self.bac_c, "Tle")):
            module = Module.objects.create(subject=self.subject, classe=classe, serie_label="", numero="1", titre="M")
            module.cursus.add(cursus)
            Savoir.objects.create(module=module, numero="I", intitule="Un savoir du programme")

    def test_geography_is_declared_in_the_frequency_table(self):
        self.assertIn("GEOGRAPHIE", SUBJECTS_PARCOURS_PAR_FREQUENCE)
        self.assertNotIn("GEOGRAPHIE", SUBJECTS_PARCOURS_PAR_THEME_EXAMENS)

    def test_bepc_switches_to_theme_mode_once_the_corpus_is_large_enough(self):
        tag = Tag.objects.create(name="hydrographie-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Géographie BEPC {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.bepc, self.subject)

        self.assertEqual(len(parcours), 1)
        self.assertEqual(parcours[0]["savoirs"][0]["intitule"], "hydrographie-test")
        self.assertEqual(parcours[0]["savoirs"][0]["frequence_pct"], 100)

    def test_a_theme_seen_in_a_single_exam_is_below_the_floor(self):
        tag = Tag.objects.create(name="hydrographie-test")
        rare = Tag.objects.create(name="theme-vu-une-fois-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Géographie BEPC {i}", [[tag, rare] if i == 0 else [tag]])

        savoirs = construire_parcours(self.profil, self.bepc, self.subject)[0]["savoirs"]

        self.assertEqual([s["intitule"] for s in savoirs], ["hydrographie-test"])

    def test_method_themes_are_left_out_of_the_ranking(self):
        tag = Tag.objects.create(name="hydrographie-test")
        self.assertIn("Vocabulaire géographique", TAGS_BLOCKLIST_PARCOURS_FREQUENCE)
        methode = Tag.objects.create(name="Vocabulaire géographique")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Géographie BEPC {i}", [[tag, methode]])

        savoirs = construire_parcours(self.profil, self.bepc, self.subject)[0]["savoirs"]

        self.assertEqual([s["intitule"] for s in savoirs], ["hydrographie-test"])

    def test_a_thin_corpus_uses_the_thin_regime_instead_of_the_programme(self):
        tag = Tag.objects.create(name="hydrographie-test")
        for i in range(3):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Géographie BEPC {i}", [[tag]])
        for i in range(3):
            _make_lesson_avec_themes(self.subject, self.bac_c, f"Géographie BAC {i}", [[tag]])

        for cursus in (self.bepc, self.bac_c):
            parcours = construire_parcours(self.profil, cursus, self.subject)
            self.assertEqual(parcours[0]["numero"], "")
            self.assertEqual([s["intitule"] for s in parcours[0]["savoirs"]], ["hydrographie-test"])

    def test_bepc_without_any_lesson_falls_back_to_the_programme(self):
        parcours = construire_parcours(self.profil, self.bepc, self.subject)

        self.assertEqual(parcours[0]["titre"], "M")


class ParcoursHistoireBepcParThemeTests(TestCase):
    """HISTOIRE est classée par thème au BEPC SEULEMENT (SUBJECTS_PARCOURS_PAR_FREQUENCE_EXAMENS,
    régime normal : épreuves officielles seules) ; le BAC garde le parcours Module→Savoir."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200035", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="HISTOIRE")
        self.bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        self.bac_c = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        for cursus, classe in ((self.bepc, "3e"), (self.bac_c, "Tle")):
            module = Module.objects.create(subject=self.subject, classe=classe, serie_label="", numero="H1", titre="M")
            module.cursus.add(cursus)
            Savoir.objects.create(module=module, numero="I", intitule="Un savoir du programme")

    def test_history_is_classified_by_theme_for_the_bepc_only(self):
        self.assertEqual(SUBJECTS_PARCOURS_PAR_FREQUENCE_EXAMENS["HISTOIRE"], {Examen.BEPC})
        self.assertNotIn("HISTOIRE", SUBJECTS_PARCOURS_PAR_FREQUENCE)
        self.assertNotIn("HISTOIRE", SUBJECTS_PARCOURS_PAR_THEME_EXAMENS)

    def test_bepc_switches_to_theme_mode_with_enough_official_exams(self):
        tag = Tag.objects.create(name="décolonisation-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Histoire BEPC {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.bepc, self.subject)

        self.assertEqual(len(parcours), 1)
        self.assertEqual(parcours[0]["savoirs"][0]["intitule"], "décolonisation-test")
        self.assertEqual(parcours[0]["savoirs"][0]["frequence_pct"], 100)

    def test_bepc_below_the_threshold_falls_back_to_the_thin_regime(self):
        # Sous le seuil d'épreuves officielles, le régime normal est refusé : c'est le régime
        # « corpus mince » qui prend le relais, pas le programme.
        tag = Tag.objects.create(name="décolonisation-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS - 1):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Histoire BEPC {i}", [[tag]])

        self.assertIsNone(construire_parcours_par_frequence(self.profil, self.bepc, self.subject))
        parcours = construire_parcours(self.profil, self.bepc, self.subject)
        self.assertEqual([s["intitule"] for s in parcours[0]["savoirs"]], ["décolonisation-test"])

    def test_method_themes_are_left_out_of_the_history_ranking_only(self):
        tag = Tag.objects.create(name="décolonisation-test")
        methode, _ = Tag.objects.get_or_create(name="méthodologie")
        self.assertIn("méthodologie", TAGS_BLOCKLIST_PAR_MATIERE["HISTOIRE"])
        self.assertNotIn("méthodologie", TAGS_BLOCKLIST_PARCOURS_FREQUENCE)
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Histoire BEPC {i}", [[tag, methode]])

        savoirs = construire_parcours(self.profil, self.bepc, self.subject)[0]["savoirs"]

        self.assertEqual([s["intitule"] for s in savoirs], ["décolonisation-test"])

    def test_two_spellings_of_the_same_war_count_as_one_theme(self):
        deuxieme = Tag.objects.create(name="Deuxième Guerre mondiale")
        seconde = Tag.objects.create(name="Seconde Guerre mondiale")
        self.assertEqual(TAGS_ALIAS_PARCOURS_FREQUENCE["Seconde Guerre mondiale"], "Deuxième Guerre mondiale")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Histoire BEPC {i}", [[deuxieme if i % 2 else seconde]])

        savoirs = construire_parcours(self.profil, self.bepc, self.subject)[0]["savoirs"]

        self.assertEqual([(s["intitule"], s["frequence_pct"]) for s in savoirs], [("Deuxième Guerre mondiale", 100)])

    def test_bac_is_classified_by_theme_too(self):
        tag = Tag.objects.create(name="décolonisation-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bac_c, f"Histoire BAC {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.bac_c, self.subject)

        self.assertEqual(parcours[0]["numero"], "")
        self.assertEqual([s["intitule"] for s in parcours[0]["savoirs"]], ["décolonisation-test"])


class ParcoursFrancaisBepcParThemeTests(TestCase):
    """FRANCAIS est classé par thème au BEPC SEULEMENT (SUBJECTS_PARCOURS_PAR_FREQUENCE_EXAMENS) ; les
    libellés de section et les sujets de rédaction sont écartés, les variantes regroupées par matière."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200036", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="FRANCAIS")
        self.bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        self.bac_c = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        for cursus, classe in ((self.bepc, "3e"), (self.bac_c, "Tle")):
            module = Module.objects.create(subject=self.subject, classe=classe, serie_label="", numero="F1", titre="M")
            module.cursus.add(cursus)
            Savoir.objects.create(module=module, numero="I", intitule="Un savoir du programme")

    def test_french_is_classified_by_theme_for_the_bepc_only(self):
        self.assertEqual(SUBJECTS_PARCOURS_PAR_FREQUENCE_EXAMENS["FRANCAIS"], {Examen.BEPC})
        self.assertNotIn("FRANCAIS", SUBJECTS_PARCOURS_PAR_FREQUENCE)
        self.assertNotIn("FRANCAIS", SUBJECTS_PARCOURS_PAR_THEME_EXAMENS)

    def test_bepc_switches_to_theme_mode_and_leaves_out_section_labels(self):
        passe = Tag.objects.create(name="passé simple-test")
        section, _ = Tag.objects.get_or_create(name="expression écrite")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Français BEPC {i}", [[passe, section]])

        savoirs = construire_parcours(self.profil, self.bepc, self.subject)[0]["savoirs"]

        self.assertEqual([s["intitule"] for s in savoirs], ["passé simple-test"])

    def test_variants_are_grouped_for_french_only(self):
        lexique = Tag.objects.create(name="lexique")
        vocabulaire = Tag.objects.create(name="vocabulaire")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Français BEPC {i}", [[lexique if i % 2 else vocabulaire]])

        savoirs = construire_parcours(self.profil, self.bepc, self.subject)[0]["savoirs"]

        self.assertEqual([(s["intitule"], s["frequence_pct"]) for s in savoirs], [("lexique", 100)])
        self.assertNotIn("vocabulaire", TAGS_ALIAS_PARCOURS_FREQUENCE)

    def test_word_formation_is_not_absorbed_by_the_maths_derivative_alias(self):
        derivation = Tag.objects.create(name="dérivation")
        self.assertEqual(TAGS_ALIAS_PARCOURS_FREQUENCE["dérivation"], "dérivée")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bepc, f"Français BEPC {i}", [[derivation]])

        savoirs = construire_parcours(self.profil, self.bepc, self.subject)[0]["savoirs"]

        self.assertEqual([s["intitule"] for s in savoirs], ["dérivation"])

    def test_bac_is_classified_by_theme_too(self):
        tag = Tag.objects.create(name="passé simple-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.bac_c, f"Français BAC {i}", [[tag]])

        parcours = construire_parcours(self.profil, self.bac_c, self.subject)

        self.assertEqual(parcours[0]["numero"], "")
        self.assertEqual([s["intitule"] for s in parcours[0]["savoirs"]], ["passé simple-test"])


class ParcoursTousParThemeTests(TestCase):
    """Depuis le 2026-10-12, TOUTES les matières sont classées par thème (parcours_par_theme) :
    régime normal avec assez d'épreuves officielles, régime « corpus mince » sinon, programme
    seulement quand aucun thème n'est tombé."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200037", password="x")
        self.profil = self.user.profils.first()
        self.subject = Subject.objects.get(country__code="CM", code="ALLEMAND")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="A")

    def test_a_subject_outside_the_historical_sets_is_classified(self):
        self.assertNotIn("ALLEMAND", SUBJECTS_PARCOURS_PAR_FREQUENCE)
        tag = Tag.objects.create(name="datif-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(self.subject, self.cursus, f"Allemand BAC {i}", [[tag]])

        themes = parcours_par_theme(self.profil, self.cursus, self.subject)

        self.assertEqual([t["intitule"] for t in themes], ["datif-test"])

    def test_a_single_exam_is_enough_in_the_thin_regime(self):
        tag = Tag.objects.create(name="datif-test")
        _make_lesson_avec_themes(self.subject, self.cursus, "Allemand BAC 0", [[tag]])

        themes = parcours_par_theme(self.profil, self.cursus, self.subject)

        self.assertEqual([(t["intitule"], t["frequence_pct"]) for t in themes], [("datif-test", 100)])

    def test_the_thin_regime_keeps_the_themes_seen_only_once(self):
        # Le plancher d'occurrences du régime normal (2) ne s'applique pas au corpus mince.
        seul = Tag.objects.create(name="vu-une-fois")
        commun = Tag.objects.create(name="vu-deux-fois")
        _make_lesson_avec_themes(self.subject, self.cursus, "Allemand BAC 0", [[seul, commun]])
        _make_lesson_avec_themes(self.subject, self.cursus, "Allemand BAC 1", [[commun]])

        noms = [t["intitule"] for t in parcours_par_theme(self.profil, self.cursus, self.subject)]

        self.assertEqual(noms, ["vu-deux-fois", "vu-une-fois"])

    def test_the_strict_ranking_still_refuses_a_thin_corpus(self):
        tag = Tag.objects.create(name="datif-test")
        _make_lesson_avec_themes(self.subject, self.cursus, "Allemand BAC 0", [[tag]])

        self.assertIsNone(construire_parcours_par_frequence(self.profil, self.cursus, self.subject))

    def test_no_theme_at_all_returns_none_so_the_programme_takes_over(self):
        module = Module.objects.create(subject=self.subject, classe="Tle", serie_label="A", numero="1", titre="M")
        module.cursus.add(self.cursus)
        Savoir.objects.create(module=module, numero="I", intitule="Un savoir du programme")

        self.assertIsNone(parcours_par_theme(self.profil, self.cursus, self.subject))
        self.assertEqual(construire_parcours(self.profil, self.cursus, self.subject)[0]["titre"], "M")


class ParcoursApiTests(TestCase):
    """GET /quiz/parcours/ (quiz.views.parcours)."""

    def setUp(self):
        self.subject = Subject.objects.get(country__code="CM", code="MATHS")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        module = Module.objects.create(subject=self.subject, classe="Tle", serie_label="C", numero="1", titre="M")
        module.cursus.add(self.cursus)
        Savoir.objects.create(module=module, numero="I", intitule="Un savoir")
        self.user = User.objects.create_user(phone_number="677200022", password="x")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_requires_authentication(self):
        self.client.force_authenticate(user=None)

        response = self.client.get(f"/quiz/parcours/?cursus={self.cursus.id}&subject={self.subject.id}")

        self.assertIn(response.status_code, (401, 403))

    def test_returns_modules_with_their_savoirs(self):
        response = self.client.get(f"/quiz/parcours/?cursus={self.cursus.id}&subject={self.subject.id}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["titre"], "M")
        self.assertEqual(response.data[0]["savoirs"][0]["intitule"], "Un savoir")


class ResumeParcoursTests(TestCase):
    """quiz.services.resume_parcours - tableau de bord toutes matières, un
    histogramme de statuts par savoir réduit depuis construire_parcours."""

    def setUp(self):
        self.user = User.objects.create_user(phone_number="677200023", password="x")
        self.profil = self.user.profils.first()
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.maths = Subject.objects.get(country__code="CM", code="MATHS")
        self.francais = Subject.objects.get(country__code="CM", code="FRANCAIS")

    def _module_savoir(self, subject, numero="1", intitule="Un savoir"):
        module = Module.objects.create(subject=subject, classe="Tle", serie_label="C", numero=numero, titre="M")
        module.cursus.add(self.cursus)
        return Savoir.objects.create(module=module, numero="I", intitule=intitule)

    def test_lists_only_subjects_with_programme_officiel_for_the_cursus(self):
        self._module_savoir(self.maths)
        # self.francais n'a aucun Module pour ce cursus - ne doit pas apparaître.

        resume = resume_parcours(self.profil, self.cursus)

        self.assertEqual([r["subject_label"] for r in resume], [self.maths.label])

    def test_theme_ranked_subject_without_programme_is_listed_when_its_ranking_exists(self):
        # Éducation civique : aucun programme officiel, son classement par thème est son
        # seul parcours - elle doit figurer dans « Ma progression » dès qu'il existe.
        bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        civique = Subject.objects.get(country__code="CM", code="EDUCATION_CIVIQUE")
        tag = Tag.objects.create(name="symboles nationaux-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            _make_lesson_avec_themes(civique, bepc, f"Éducation civique BEPC {i}", [[tag]])

        resume = resume_parcours(self.profil, bepc)

        entree = next(r for r in resume if r["subject_code"] == "EDUCATION_CIVIQUE")
        self.assertEqual(entree["total"], 1)
        self.assertEqual(entree["a_decouvrir"] + entree["sans_contenu"], 1)

    def test_subject_without_programme_appears_through_its_theme_ranking(self):
        bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        civique = Subject.objects.get(country__code="CM", code="EDUCATION_CIVIQUE")
        tag = Tag.objects.create(name="symboles nationaux-test")
        for i in range(SEUIL_MINIMUM_THEMES_PARCOURS - 1):
            _make_lesson_avec_themes(civique, bepc, f"Éducation civique BEPC {i}", [[tag]])

        resume = resume_parcours(self.profil, bepc)

        self.assertIn("EDUCATION_CIVIQUE", [r["subject_code"] for r in resume])

    def test_subject_without_programme_and_without_any_theme_stays_hidden(self):
        bepc = Cursus.objects.get(country__code="CM", examen=Examen.BEPC)
        eps = Subject.objects.get(country__code="CM", code="EPS")
        _make_lesson_avec_themes(eps, bepc, "EPS BEPC 0", [[]])

        resume = resume_parcours(self.profil, bepc)

        self.assertNotIn("EPS", [r["subject_code"] for r in resume])

    def test_subject_without_any_content_is_entirely_sans_contenu(self):
        self._module_savoir(self.maths)

        resume = resume_parcours(self.profil, self.cursus)

        entry = resume[0]
        self.assertEqual(entry["total"], 1)
        self.assertEqual(entry["sans_contenu"], 1)
        self.assertEqual(entry["maitrises"], 0)
        self.assertEqual(entry["en_revision"], 0)
        self.assertEqual(entry["a_decouvrir"], 0)

    def test_une_seule_bonne_reponse_ne_fait_pas_un_savoir_maitrise(self):
        """1 sur 1 fait 100 % : le savoir est « en cours », pas « maîtrisé » (il comptait dans l'anneau)."""
        savoir = self._module_savoir(self.maths, numero="1", intitule="Une seule réponse")
        theme = Tag.objects.create(name="theme-une-reponse", savoir_officiel=savoir)
        item = _make_competence_item(self.maths, self.cursus, theme=theme, numero="1")
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=ResultatDeclare.REUSSI)

        entry = resume_parcours(self.profil, self.cursus)[0]

        self.assertEqual(entry["maitrises"], 0)
        self.assertEqual(entry["en_cours"], 1)
        savoir_payload = construire_parcours(self.profil, self.cursus, self.maths)[0]["savoirs"][0]
        self.assertEqual(savoir_payload["taux"], 100)
        self.assertEqual(savoir_payload["nb_reponses"], 1)
        self.assertFalse(savoir_payload["maitrise"])

    def test_each_savoir_counts_in_exactly_one_bucket(self):
        savoir_maitrise = self._module_savoir(self.maths, numero="1", intitule="Maitrise")
        savoir_en_revision = self._module_savoir(self.maths, numero="2", intitule="En revision")
        savoir_a_decouvrir = self._module_savoir(self.maths, numero="3", intitule="A decouvrir")
        # savoir_sans_contenu : aucun CompetenceItem ni Cours, laissé tel quel.
        self._module_savoir(self.maths, numero="4", intitule="Sans contenu")

        theme_maitrise = Tag.objects.create(name="theme-maitrise", savoir_officiel=savoir_maitrise)
        item_maitrise = _make_competence_item(self.maths, self.cursus, theme=theme_maitrise, numero="1")
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        # Trois réussites : le minimum pour qu'un taux vaille « maîtrisé » (voir est_maitrise).
        for ordre in range(1, REPONSES_MIN_THEME_CONSOLIDE + 1):
            quiz_question = QuizQuestion.objects.create(session=session, competence_item=item_maitrise, ordre=ordre)
            QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=ResultatDeclare.REUSSI)

        theme_en_revision = Tag.objects.create(name="theme-en-revision", savoir_officiel=savoir_en_revision)
        _make_competence_item(self.maths, self.cursus, theme=theme_en_revision, numero="2")
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.maths, theme=theme_en_revision,
            due_at=timezone.localdate() + timedelta(days=1),
        )

        theme_a_decouvrir = Tag.objects.create(name="theme-a-decouvrir", savoir_officiel=savoir_a_decouvrir)
        _make_competence_item(self.maths, self.cursus, theme=theme_a_decouvrir, numero="3")

        resume = resume_parcours(self.profil, self.cursus)

        entry = resume[0]
        self.assertEqual(entry["total"], 4)
        self.assertEqual(entry["maitrises"], 1)
        self.assertEqual(entry["en_revision"], 1)
        self.assertEqual(entry["en_cours"], 0)
        self.assertEqual(entry["a_decouvrir"], 1)
        self.assertEqual(entry["sans_contenu"], 1)

    def test_graduated_theme_below_seuil_counts_as_en_cours_not_a_decouvrir(self):
        """
        Un thème peut GRADUER hors de la file de révision (3 réussites consécutives
        font avancer puis supprimer sa RevisionSchedule) tout en gardant une moyenne
        historique sous SEUIL_MAITRISE - le taux ne s'efface jamais, contrairement au
        palier Leitner qui ne regarde que le présent. Avant ce test, un tel thème
        disparaissait de l'agrégat : ni "maîtrisé" (taux < seuil), ni "en révision"
        (gradué), il retombait dans "a_decouvrir" - INDISTINGUABLE d'un thème jamais
        ouvert, alors que l'élève vient justement de le travailler intensément.
        Constaté sur un compte réel : 19/35 réponses, 54 %, gradué, invisible.
        """
        savoir = self._module_savoir(self.maths, numero="1", intitule="Travaille")
        theme = Tag.objects.create(name="theme-travaille", savoir_officiel=savoir)
        item = _make_competence_item(self.maths, self.cursus, theme=theme, numero="1")
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)

        # 3 échecs (le dernier fixe le palier à 0), puis autant de réussites consécutives que de paliers
        # (LEITNER_INTERVALS_JOURS) : le thème gradue hors de la file au dernier succès - moyenne finale :
        # 5 réussies / 8 = 63 %, sous SEUIL_MAITRISE (70).
        for ordre, resultat in enumerate((False, False, False) + (True,) * len(LEITNER_INTERVALS_JOURS), start=1):
            quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=ordre)
            QuizAnswer.objects.create(
                quiz_question=quiz_question,
                resultat_declare=ResultatDeclare.REUSSI if resultat else ResultatDeclare.ECHEC,
            )
            # Chaque réussite arrive à l'échéance (une réussite avant due_at ne fait rien avancer).
            RevisionSchedule.objects.filter(profil=self.profil, theme=theme).update(due_at=timezone.localdate())
            enregistrer_resultat_pour_revision(self.profil, self.cursus, self.maths, theme, resultat)

        self.assertFalse(RevisionSchedule.objects.filter(profil=self.profil, theme=theme).exists())

        resume = resume_parcours(self.profil, self.cursus)

        entry = resume[0]
        self.assertEqual(entry["total"], 1)
        self.assertEqual(entry["maitrises"], 0)
        self.assertEqual(entry["en_revision"], 0)
        self.assertEqual(entry["en_cours"], 1)
        self.assertEqual(entry["a_decouvrir"], 0)


class ResumeParcoursApiTests(TestCase):
    """GET /quiz/parcours/resume/ (quiz.views.parcours_resume)."""

    def setUp(self):
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.maths = Subject.objects.get(country__code="CM", code="MATHS")
        module = Module.objects.create(subject=self.maths, classe="Tle", serie_label="C", numero="1", titre="M")
        module.cursus.add(self.cursus)
        Savoir.objects.create(module=module, numero="I", intitule="Un savoir")
        self.user = User.objects.create_user(phone_number="677200024", password="x")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_requires_authentication(self):
        self.client.force_authenticate(user=None)

        response = self.client.get(f"/quiz/parcours/resume/?cursus={self.cursus.id}")

        self.assertIn(response.status_code, (401, 403))

    def test_returns_one_entry_per_subject(self):
        response = self.client.get(f"/quiz/parcours/resume/?cursus={self.cursus.id}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["subject_label"], self.maths.label)
        self.assertEqual(response.data[0]["total"], 1)


class QuizSubjectsApiTests(TestCase):
    """GET /quiz/subjects/ (quiz.views.list_quiz_subjects) - ne doit proposer que les
    matières ayant déjà une banque de quiz pour le cursus demandé, contrairement à
    catalog.SubjectListView (tout le référentiel du pays, sans lien avec le Quiz)."""

    def setUp(self):
        self.subject_avec_quiz = Subject.objects.get(country__code="CM", code="MATHS")
        self.subject_sans_quiz = Subject.objects.get(country__code="CM", code="PHYSIQUE_CHIMIE")
        self.cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="C")
        self.other_cursus = Cursus.objects.get(country__code="CM", examen=Examen.BAC, series__code="D")
        self.user = User.objects.create_user(phone_number="677200020", password="x")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

        _make_competence_item(self.subject_avec_quiz, self.cursus, numero="1")

    def test_requires_authentication(self):
        self.client.force_authenticate(user=None)

        response = self.client.get(f"/quiz/subjects/?cursus={self.cursus.id}")

        self.assertIn(response.status_code, (401, 403))

    def test_only_returns_subjects_with_an_eligible_item_for_this_cursus(self):
        response = self.client.get(f"/quiz/subjects/?cursus={self.cursus.id}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual([s["id"] for s in response.data], [self.subject_avec_quiz.id])

    def test_scoped_to_the_requested_cursus(self):
        response = self.client.get(f"/quiz/subjects/?cursus={self.other_cursus.id}")

        self.assertEqual(response.data, [])

    def test_draft_items_do_not_make_a_subject_eligible(self):
        subject_brouillon_seulement = Subject.objects.get(country__code="CM", code="FRANCAIS")
        _make_competence_item(subject_brouillon_seulement, self.cursus, numero="2", statut=StatutContenu.BROUILLON)

        response = self.client.get(f"/quiz/subjects/?cursus={self.cursus.id}")

        self.assertEqual([s["id"] for s in response.data], [self.subject_avec_quiz.id])

    def test_exposes_nb_questions_and_null_vitrine_theme_by_default(self):
        # self.subject_avec_quiz a déjà 1 item (voir setUp) - un deuxième distinct pour
        # vérifier que nb_questions compte bien tous les items, pas seulement le
        # premier trouvé (risque de double-jointure Django avec l'annotate).
        _make_competence_item(self.subject_avec_quiz, self.cursus, numero="2")

        response = self.client.get(f"/quiz/subjects/?cursus={self.cursus.id}")

        self.assertEqual(response.data[0]["nb_questions"], 2)
        self.assertIsNone(response.data[0]["vitrine_theme_id"])

    def test_exposes_vitrine_theme_id_when_curated(self):
        theme_vitrine = Tag.objects.create(name="theme-vitrine-subjects")
        _make_competence_item(
            self.subject_avec_quiz, self.cursus, theme=theme_vitrine, numero="v1", est_vitrine=True,
        )

        response = self.client.get(f"/quiz/subjects/?cursus={self.cursus.id}")

        self.assertEqual(response.data[0]["vitrine_theme_id"], theme_vitrine.id)


class PlanDuJourTests(TestCase):
    """
    Le plan quotidien tient sur deux promesses : une seule chose à faire, et LA MÊME
    toute la journée. Ces tests couvrent l'ordre de priorité, le déterminisme, la
    rotation des matières et le gating - c'est-à-dire tout ce qui, en cassant, ferait
    redevenir l'accueil un catalogue.
    """

    def setUp(self):
        self.cursus = Cursus.objects.get(examen=Examen.BAC, series__code="D")
        self.user = User.objects.create_user(phone_number="677900303", password="x")
        self.profil = self.user.profils.first()
        self.user.cursus_prepare = self.cursus
        self.user.save(update_fields=["cursus_prepare"])
        self.subject = Subject.objects.create(
            code="MATHS_TEST_PLAN", label="Maths (test plan)", country=self.cursus.country,
        )
        self.autre_subject = Subject.objects.create(
            code="SVT_TEST_PLAN", label="SVT (test plan)", country=self.cursus.country,
        )
        self.theme = Tag.objects.create(name="dérivée (test plan)")
        self.autre_theme = Tag.objects.create(name="génétique (test plan)")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _item(self, subject, theme):
        item = CompetenceItem.objects.create(
            external_id=f"test-plan-{subject.code}-{theme.id}",
            theme=theme, subject=subject, enonce_markdown="Énoncé", corrige_markdown="Corrigé",
            statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        return item

    def _epreuve_sur_le_theme(self, subject, theme, annee=2024, coefficient=""):
        lesson = Lesson.objects.create(
            title=f"Épreuve {subject.code} {annee}", subject=subject, year=annee,
            lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL,
            coefficient=coefficient,
        )
        lesson.cursus.add(self.cursus)
        question = _make_question(lesson, "1")
        question.themes.add(theme)
        return lesson

    def _abonner(self):
        Subscription.objects.activate_or_extend(self.user, self.cursus, duration_days=30)

    def _historique_de_quiz(self):
        """
        Une réponse déjà donnée sur ce cursus, pour sortir du cas "élève tout neuf" et
        donc du calibrage. Nécessaire dès qu'un test met en scène une RevisionSchedule
        : en vrai, une échéance de révision ne peut EXISTER qu'après une réponse ratée
        (voir enregistrer_resultat_pour_revision, appelé par answer_question) - un
        élève sans historique n'en a jamais.
        """
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(
            session=session, competence_item=self._item(self.subject, self.theme), ordre=1,
        )
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=ResultatDeclare.ECHEC)

    def test_une_revision_due_passe_avant_tout(self):
        self._item(self.subject, self.theme)
        self._epreuve_sur_le_theme(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.origine, OrigineSeance.REVISION_DUE)
        self.assertEqual(seance.theme_id, self.theme.id)

    def test_la_meme_seance_toute_la_journee(self):
        self._item(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        premiere = plan_du_jour(self.profil, self.cursus)
        deuxieme = plan_du_jour(self.profil, self.cursus)

        # Le point non négociable : trois ouvertures dans la journée, une seule séance.
        self.assertEqual(premiere.id, deuxieme.id)
        self.assertEqual(SeanceJournaliere.objects.filter(profil=self.profil).count(), 1)

    def test_le_lendemain_donne_une_nouvelle_seance(self):
        self._item(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        aujourdhui = plan_du_jour(self.profil, self.cursus)
        demain = plan_du_jour(self.profil, self.cursus, date=timezone.localdate() + timedelta(days=1))

        self.assertNotEqual(aujourdhui.id, demain.id)

    def test_le_calibrage_sert_de_repli_quand_le_parcours_na_rien(self):
        # Une banque de quiz existe, mais aucune épreuve ne porte ce thème : le
        # parcours n'a rien d'exploitable à proposer. C'est LE cas du calibrage -
        # jamais la première séance d'un cursus fourni, voir plan_du_jour.
        self._item(self.subject, self.theme)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.origine, OrigineSeance.DIAGNOSTIC)
        self.assertIsNone(seance.subject)
        self.assertEqual(seance.etapes[0]["n"], 15)

    def test_la_rotation_evite_la_matiere_des_deux_dernieres_seances(self):
        self._item(self.subject, self.theme)
        self._item(self.autre_subject, self.autre_theme)
        for jour in (2, 1):
            SeanceJournaliere.objects.create(
                profil=self.profil, cursus=self.cursus, date=timezone.localdate() - timedelta(days=jour),
                origine=OrigineSeance.REVISION_DUE, subject=self.subject, theme=self.theme,
                etapes=[], statut=StatutSeance.TERMINEE,
            )
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.autre_subject, theme=self.autre_theme,
            palier=0, due_at=timezone.localdate(),
        )

        seance = plan_du_jour(self.profil, self.cursus)

        # Deux révisions dues, dont une en maths : c'est l'AUTRE matière qui sort,
        # sinon trois jours de maths d'affilée.
        self.assertEqual(seance.subject_id, self.autre_subject.id)

    def test_la_rotation_cede_plutot_que_de_ne_rien_proposer(self):
        self._historique_de_quiz()
        for jour in (2, 1):
            SeanceJournaliere.objects.create(
                profil=self.profil, cursus=self.cursus, date=timezone.localdate() - timedelta(days=jour),
                origine=OrigineSeance.REVISION_DUE, subject=self.subject, theme=self.theme,
                etapes=[], statut=StatutSeance.TERMINEE,
            )
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        seance = plan_du_jour(self.profil, self.cursus)

        # Mieux vaut une troisième séance de maths que pas de séance du tout.
        self.assertIsNotNone(seance)
        self.assertEqual(seance.subject_id, self.subject.id)

    def test_les_etapes_tiennent_dans_le_budget(self):
        self._item(self.subject, self.theme)
        self._epreuve_sur_le_theme(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertLessEqual(seance.duree_estimee_min, BUDGET_SEANCE_MINUTES)
        self.assertEqual([e["type"] for e in seance.etapes], ["exercice", "quiz"])

    def test_lendpoint_sans_cursus_declare(self):
        self.user.cursus_prepare = None
        self.user.save(update_fields=["cursus_prepare"])

        reponse = self.client.get("/quiz/plan-du-jour/")

        self.assertEqual(reponse.data["etat"], "cursus_inconnu")
        self.assertIsNone(reponse.data["seance"])

    def test_une_seance_verrouillee_montre_tout_sauf_le_contenu(self):
        self._item(self.subject, self.theme)
        self._epreuve_sur_le_theme(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        seance = self.client.get("/quiz/plan-du-jour/").data["seance"]

        self.assertTrue(seance["verrouillee"])
        # Le paywall tombe sur le bouton, jamais sur l'information : le thème, la
        # durée, le nombre d'étapes ET la structure du parcours (type, durée de
        # chaque étape) restent visibles - seul ce qui ouvrirait le contenu disparaît.
        self.assertEqual(seance["theme"]["name"], self.theme.name)
        self.assertGreater(seance["duree_estimee_min"], 0)
        self.assertGreater(seance["nb_etapes"], 0)
        self.assertEqual(len(seance["etapes"]), seance["nb_etapes"])
        for etape in seance["etapes"]:
            self.assertEqual(set(etape), {"type", "libelle", "duree_min"})
            self.assertGreater(etape["duree_min"], 0)
            if etape["type"] == "exercice":
                # Jamais l'épreuve source ("Exercice 2 - BAC C Maths 2022") qui
                # identifierait le contenu précis derrière le paywall.
                self.assertEqual(etape["libelle"], "Un exercice tombé à l'examen")

    def test_un_abonne_recoit_les_etapes(self):
        self._abonner()
        self._item(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        seance = self.client.get("/quiz/plan-du-jour/").data["seance"]

        self.assertFalse(seance["verrouillee"])
        self.assertTrue(seance["etapes"])

    def test_la_frequence_du_theme_est_exposee(self):
        self._abonner()
        self._item(self.subject, self.theme)
        self._epreuve_sur_le_theme(self.subject, self.theme, annee=2023)
        self._epreuve_sur_le_theme(self.subject, self.theme, annee=2024)
        sans_le_theme = Lesson.objects.create(
            title="Épreuve sans le thème", subject=self.subject, year=2022,
            lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL,
        )
        sans_le_theme.cursus.add(self.cursus)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        frequence = self.client.get("/quiz/plan-du-jour/").data["seance"]["frequence"]

        # `annees` : les années réellement concernées, les plus récentes d'abord -
        # sans elles, "tombé dans 2 des 3 dernières épreuves" est à croire sur parole.
        self.assertEqual(frequence, {"occurrences": 2, "epreuves_total": 3, "annees": [2024, 2023]})

    def test_pas_de_frequence_annoncee_sur_moins_de_trois_epreuves(self):
        # « Tombé dans 1 épreuves sur 1 » (test élève Nadège, Tle C, 2026-11-07) : un 100 % sur une seule épreuve n'apprend rien.
        self._abonner()
        self._item(self.subject, self.theme)
        self._epreuve_sur_le_theme(self.subject, self.theme, annee=2024)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )

        self.assertIsNone(self.client.get("/quiz/plan-du-jour/").data["seance"]["frequence"])

    def test_une_matiere_a_une_seule_epreuve_ne_passe_pas_devant_une_matiere_documentee(self):
        # Observé en BAC C : l'Histoire (1 épreuve, 100 %) passait devant les Mathématiques (28 sur 44, 64 %).
        self._abonner()
        self._item(self.subject, self.theme)
        self._item(self.autre_subject, self.autre_theme)
        for annee in (2021, 2022, 2023, 2024):
            self._epreuve_sur_le_theme(self.subject, self.theme, annee=annee)
        # Cinq épreuves de maths dont quatre sur le thème (80 %) ; une seule épreuve de SVT, sur le thème (100 %).
        autre = Lesson.objects.create(
            title="Épreuve maths sans thème", subject=self.subject, year=2020,
            lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL,
        )
        autre.cursus.add(self.cursus)
        self._epreuve_sur_le_theme(self.autre_subject, self.autre_theme, annee=2024)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.subject_id, self.subject.id)

    def test_le_coefficient_pese_dans_le_choix_de_la_seance(self):
        # BAC C : un thème de Physique tombé à chaque épreuve (coefficient 2) passait devant les
        # Mathématiques (coefficient 7, thème aux deux tiers des épreuves). Le poids est
        # fréquence x coefficient, comme poids_savoir.
        self._abonner()
        self._item(self.subject, self.theme)
        self._item(self.autre_subject, self.autre_theme)
        # self.subject : 3 épreuves sur 4 portent le thème (75 %), coefficient 6.
        for annee in (2021, 2022, 2023):
            self._epreuve_sur_le_theme(self.subject, self.theme, annee=annee, coefficient="6")
        sans_le_theme = Lesson.objects.create(
            title="Épreuve sans le thème", subject=self.subject, year=2020, coefficient="6",
            lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL,
        )
        sans_le_theme.cursus.add(self.cursus)
        # autre_subject : 3 épreuves sur 3 portent le thème (100 %), coefficient 2.
        for annee in (2022, 2023, 2024):
            self._epreuve_sur_le_theme(self.autre_subject, self.autre_theme, annee=annee, coefficient="2")

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.subject_id, self.subject.id)

    def test_terminer_la_seance_bascule_letat(self):
        self._abonner()
        self._item(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )
        self.client.get("/quiz/plan-du-jour/")
        _seance_sans_quiz(self.profil)

        reponse = self.client.post("/quiz/plan-du-jour/terminer/")

        self.assertEqual(reponse.status_code, 200)
        self.assertEqual(reponse.data["seances_cette_semaine"], 1)
        self.assertEqual(self.client.get("/quiz/plan-du-jour/").data["etat"], "deja_fait_aujourdhui")

    def test_terminer_est_idempotent(self):
        self._abonner()
        self._item(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )
        self.client.get("/quiz/plan-du-jour/")
        _seance_sans_quiz(self.profil)
        self.client.post("/quiz/plan-du-jour/terminer/")

        self.client.post("/quiz/plan-du-jour/terminer/")

        # Une séance comptée deux fois fausserait le seul chiffre qui dira si le plan
        # marche.
        self.assertEqual(seances_terminees_cette_semaine(self.profil, self.cursus), 1)

    def test_terminer_refuse_sans_abonnement(self):
        self._item(self.subject, self.theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )
        self.client.get("/quiz/plan-du-jour/")

        reponse = self.client.post("/quiz/plan-du-jour/terminer/")

        self.assertEqual(reponse.status_code, 403)

    def test_le_compteur_hebdo_ne_compte_que_7_jours_glissants(self):
        for jour, statut in ((8, StatutSeance.TERMINEE), (3, StatutSeance.TERMINEE), (1, StatutSeance.PROPOSEE)):
            SeanceJournaliere.objects.create(
                profil=self.profil, cursus=self.cursus, date=timezone.localdate() - timedelta(days=jour),
                origine=OrigineSeance.PARCOURS, subject=self.subject, etapes=[], statut=statut,
            )

        # Jamais une série de jours consécutifs : une journée manquée ne remet rien à
        # zéro, elle sort juste de la fenêtre.
        self.assertEqual(seances_terminees_cette_semaine(self.profil, self.cursus), 1)


class FinDeSeanceTests(TestCase):
    """
    La boucle se ferme toute seule : boucler le quiz d'une séance, c'est l'avoir
    faite. Ces tests couvrent le rattachement, la clôture automatique, le score et
    l'évènement - c'est-à-dire tout ce qui, en cassant, laisserait le seul chiffre qui
    compte (combien d'élèves font vraiment leur séance) mentir sans qu'on le voie.
    """

    def setUp(self):
        self.cursus = Cursus.objects.get(examen=Examen.BAC, series__code="D")
        self.user = User.objects.create_user(phone_number="677900404", password="x")
        self.profil = self.user.profils.first()
        self.user.cursus_prepare = self.cursus
        self.user.save(update_fields=["cursus_prepare"])
        self.subject = Subject.objects.create(
            code="MATHS_TEST_FIN", label="Maths (test fin)", country=self.cursus.country,
        )
        self.theme = Tag.objects.create(name="intégrales (test fin)")
        item = CompetenceItem.objects.create(
            external_id="test-fin-1", theme=self.theme, subject=self.subject,
            enonce_markdown="Énoncé", corrige_markdown="Corrigé", statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        Subscription.objects.activate_or_extend(self.user, self.cursus, duration_days=30)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=self.theme,
            palier=0, due_at=timezone.localdate(),
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _lancer_le_quiz_de_la_seance(self):
        plan_du_jour(self.profil, self.cursus)
        reponse = self.client.post(
            "/quiz/sessions/",
            {"cursus": self.cursus.id, "theme": self.theme.id, "seance": 1, "n": 1},
            format="json",
        )
        self.assertEqual(reponse.status_code, 201)
        return reponse.data["id"]

    def _repondre(self, session_id, resultat):
        session = QuizSession.objects.get(pk=session_id)
        for quiz_question in session.quiz_questions.all():
            self.client.post(
                f"/quiz/sessions/{session_id}/questions/{quiz_question.id}/answer/",
                {"resultat_declare": resultat}, format="json",
            )

    def test_le_quiz_lance_depuis_la_seance_lui_est_rattache(self):
        session_id = self._lancer_le_quiz_de_la_seance()

        seance = seance_du_jour(self.profil, self.cursus)
        self.assertEqual(seance.quiz_session_id, session_id)

    def test_un_quiz_lance_hors_du_plan_nest_jamais_rattache(self):
        plan_du_jour(self.profil, self.cursus)

        self.client.post(
            "/quiz/sessions/", {"cursus": self.cursus.id, "theme": self.theme.id, "n": 1}, format="json",
        )

        # Sans le drapeau, un quiz sur le même thème lancé de son propre chef ne doit
        # surtout pas clôturer la séance du jour.
        self.assertIsNone(seance_du_jour(self.profil, self.cursus).quiz_session_id)

    def test_boucler_le_quiz_cloture_la_seance(self):
        session_id = self._lancer_le_quiz_de_la_seance()
        self._repondre(session_id, ResultatDeclare.REUSSI)

        self.client.post(f"/quiz/sessions/{session_id}/completer/")

        seance = seance_du_jour(self.profil, self.cursus)
        self.assertEqual(seance.statut, StatutSeance.TERMINEE)
        self.assertIsNotNone(seance.termine_at)

    def test_le_score_saffiche_une_fois_le_quiz_termine(self):
        session_id = self._lancer_le_quiz_de_la_seance()
        self._repondre(session_id, ResultatDeclare.REUSSI)
        self.client.post(f"/quiz/sessions/{session_id}/completer/")

        seance = self.client.get("/quiz/plan-du-jour/").data["seance"]

        self.assertEqual(seance["score"], {"reussies": 1, "total": 1})

    def test_pas_de_score_tant_que_le_quiz_nest_pas_termine(self):
        self._lancer_le_quiz_de_la_seance()

        seance = self.client.get("/quiz/plan-du-jour/").data["seance"]

        # Un 0/0 en cours de route se lirait comme un échec, alors qu'il n'y a
        # simplement rien à noter encore.
        self.assertIsNone(seance["score"])

    def _seance_avec_un_cours(self):
        plan_du_jour(self.profil, self.cursus)
        seance = seance_du_jour(self.profil, self.cursus)
        seance.etapes = [
            {"type": "cours", "libelle": "Relire la méthode", "slug": "cours-test", "titre": "T", "duree_min": 8},
            *seance.etapes,
        ]
        seance.save(update_fields=["etapes"])
        return seance

    def test_le_resultat_dit_que_la_seance_est_validee(self):
        session_id = self._lancer_le_quiz_de_la_seance()
        self._repondre(session_id, ResultatDeclare.REUSSI)

        reponse = self.client.post(f"/quiz/sessions/{session_id}/completer/")

        self.assertTrue(reponse.data["seance_validee"])

    def test_le_resultat_donne_la_serie_et_les_seances_de_la_semaine(self):
        session_id = self._lancer_le_quiz_de_la_seance()
        self._repondre(session_id, ResultatDeclare.REUSSI)

        reponse = self.client.post(f"/quiz/sessions/{session_id}/completer/")

        self.assertEqual(reponse.data["meilleure_serie"], 1)
        self.assertEqual(reponse.data["seances_cette_semaine"], 1)

    def test_un_quiz_hors_seance_ne_valide_aucune_seance(self):
        plan_du_jour(self.profil, self.cursus)
        reponse = self.client.post(
            "/quiz/sessions/", {"cursus": self.cursus.id, "theme": self.theme.id, "n": 1}, format="json",
        )
        session_id = reponse.data["id"]
        self._repondre(session_id, ResultatDeclare.REUSSI)

        reponse = self.client.post(f"/quiz/sessions/{session_id}/completer/")

        self.assertFalse(reponse.data["seance_validee"])

    def test_ouvrir_une_etape_la_coche_dans_le_plan(self):
        self._seance_avec_un_cours()

        avant = self.client.get("/quiz/plan-du-jour/").data["seance"]["etapes"]
        self.assertFalse(any(e["ouverte"] for e in avant))

        reponse = self.client.post("/quiz/plan-du-jour/etape-ouverte/", {"cle": "cours:cours-test"}, format="json")
        self.assertEqual(reponse.status_code, 200)

        apres = self.client.get("/quiz/plan-du-jour/").data["seance"]["etapes"]
        cours = next(e for e in apres if e["type"] == "cours")
        self.assertTrue(cours["ouverte"])
        self.assertEqual(cours["cle"], "cours:cours-test")

    def test_ouvrir_deux_fois_la_meme_etape_nenregistre_quune_cle(self):
        self._seance_avec_un_cours()

        for _ in range(2):
            self.client.post("/quiz/plan-du-jour/etape-ouverte/", {"cle": "cours:cours-test"}, format="json")

        self.assertEqual(seance_du_jour(self.profil, self.cursus).etapes_ouvertes, ["cours:cours-test"])

    def test_une_cle_inconnue_est_refusee_sans_rien_ecrire(self):
        self._seance_avec_un_cours()

        reponse = self.client.post("/quiz/plan-du-jour/etape-ouverte/", {"cle": "cours:inventé"}, format="json")

        self.assertEqual(reponse.status_code, 404)
        self.assertEqual(seance_du_jour(self.profil, self.cursus).etapes_ouvertes, [])

    def test_ouvrir_une_etape_ne_termine_pas_la_seance(self):
        self._seance_avec_un_cours()

        self.client.post("/quiz/plan-du-jour/etape-ouverte/", {"cle": "cours:cours-test"}, format="json")

        self.assertEqual(seance_du_jour(self.profil, self.cursus).statut, StatutSeance.PROPOSEE)

    def test_letape_quiz_est_ouverte_une_fois_la_session_lancee(self):
        self._lancer_le_quiz_de_la_seance()

        etapes = self.client.get("/quiz/plan-du-jour/").data["seance"]["etapes"]

        self.assertTrue(next(e for e in etapes if e["type"] == "quiz")["ouverte"])

    def test_la_cloture_automatique_enregistre_levenement(self):
        session_id = self._lancer_le_quiz_de_la_seance()
        self._repondre(session_id, ResultatDeclare.REUSSI)

        self.client.post(f"/quiz/sessions/{session_id}/completer/")

        # Tracé côté serveur, parce que c'est la voie PRINCIPALE et qu'elle ne passe
        # par aucun clic observable depuis le navigateur.
        self.assertEqual(
            AnalyticsEvent.objects.filter(name=EventName.PLAN_SEANCE_TERMINEE, user=self.user).count(), 1,
        )

    def test_la_cloture_manuelle_enregistre_le_meme_evenement_une_seule_fois(self):
        plan_du_jour(self.profil, self.cursus)
        _seance_sans_quiz(self.profil)

        self.client.post("/quiz/plan-du-jour/terminer/")
        self.client.post("/quiz/plan-du-jour/terminer/")

        # Deux clics, un seul évènement : un double comptage fausserait directement le
        # taux de séances faites.
        self.assertEqual(
            AnalyticsEvent.objects.filter(name=EventName.PLAN_SEANCE_TERMINEE, user=self.user).count(), 1,
        )

    def test_rouvrir_une_session_deja_terminee_ne_recloture_rien(self):
        session_id = self._lancer_le_quiz_de_la_seance()
        self._repondre(session_id, ResultatDeclare.REUSSI)
        self.client.post(f"/quiz/sessions/{session_id}/completer/")

        self.client.post(f"/quiz/sessions/{session_id}/completer/")

        self.assertEqual(
            AnalyticsEvent.objects.filter(name=EventName.PLAN_SEANCE_TERMINEE, user=self.user).count(), 1,
        )



    def test_un_quiz_abandonne_ne_condamne_pas_la_seance(self):
        """
        Ouvrir le quiz de sa séance puis quitter sans répondre liait définitivement la
        séance à une session sans fin : aucune tentative suivante ne pouvait plus la
        clôturer, et l'élève refaisait le quiz en entier pour voir sa séance rester
        "à faire". Constaté en conditions réelles.
        """
        premiere = self._lancer_le_quiz_de_la_seance()  # ouverte, jamais terminée
        seconde_id = self._lancer_le_quiz_de_la_seance()
        self.assertNotEqual(premiere, seconde_id)

        self._repondre(seconde_id, ResultatDeclare.REUSSI)
        self.client.post(f"/quiz/sessions/{seconde_id}/completer/")

        seance = seance_du_jour(self.profil, self.cursus)
        self.assertEqual(seance.quiz_session_id, seconde_id)
        self.assertEqual(seance.statut, StatutSeance.TERMINEE)

    def test_une_session_terminee_reste_la_trace_de_la_seance(self):
        session_id = self._lancer_le_quiz_de_la_seance()
        self._repondre(session_id, ResultatDeclare.REUSSI)
        self.client.post(f"/quiz/sessions/{session_id}/completer/")

        # Un quiz relancé ensuite sur le même thème ne doit pas réécrire l'histoire :
        # c'est bien la session qui a clôturé la séance qui en reste la trace.
        autre = self._lancer_le_quiz_de_la_seance()

        self.assertEqual(seance_du_jour(self.profil, self.cursus).quiz_session_id, session_id)
        self.assertNotEqual(autre, session_id)
class PrioriteMatiereTests(TestCase):
    """
    Quelle matière proposer quand rien d'autre ne l'impose (ni révision due, ni
    lecture en cours). C'était le vrai point faible du plan : l'ordre ALPHABÉTIQUE des
    libellés, qui faisait tourner un élève de BAC D sur les trois premières matières de
    l'alphabet quel que soit leur poids au baccalauréat.
    """

    def setUp(self):
        self.cursus = Cursus.objects.get(examen=Examen.BAC, series__code="D")
        self.user = User.objects.create_user(phone_number="677900505", password="x")
        self.profil = self.user.profils.first()
        # Libellés choisis pour que l'ordre alphabétique soit l'INVERSE de l'ordre
        # attendu : sans la règle, "Anglais" sortirait toujours en premier.
        self.faible_coef = self._subject("ANGLAIS_TEST_PRIO", "Anglais (test prio)")
        self.fort_coef = self._subject("MATHS_TEST_PRIO", "Zythologie (test prio)")

    def _subject(self, code, label):
        return Subject.objects.create(code=code, label=label, country=self.cursus.country)

    def _epreuve(self, subject, coefficient, annee=2024, nature=""):
        lesson = Lesson.objects.create(
            title=f"Épreuve {subject.code} {annee}", subject=subject, year=annee,
            lesson_type=LessonType.CORR, statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL,
            coefficient=coefficient, nature_epreuve=nature,
        )
        lesson.cursus.add(self.cursus)
        return lesson

    def _repondre(self, subject, nb_reponses, nb_reussies):
        theme = Tag.objects.create(name=f"thème {subject.code} {nb_reponses}")
        item = CompetenceItem.objects.create(
            external_id=f"prio-{subject.code}-{nb_reponses}", theme=theme, subject=subject,
            enonce_markdown="Énoncé", corrige_markdown="Corrigé", statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        for index in range(nb_reponses):
            quiz_question = QuizQuestion.objects.create(
                session=session, competence_item=item, ordre=index + 1,
            )
            QuizAnswer.objects.create(
                quiz_question=quiz_question,
                resultat_declare=ResultatDeclare.REUSSI if index < nb_reussies else ResultatDeclare.ECHEC,
            )

    def test_le_coefficient_prime_sur_lordre_alphabetique(self):
        self._epreuve(self.faible_coef, "1")
        self._epreuve(self.fort_coef, "4")

        classement = _subjects_par_priorite(self.profil, self.cursus)

        self.assertEqual(classement[0], self.fort_coef)

    def test_une_matiere_deja_maitrisee_descend(self):
        self._epreuve(self.faible_coef, "4")
        self._epreuve(self.fort_coef, "4")
        # Même coefficient : c'est la maîtrise qui départage, sur un échantillon
        # suffisant pour valoir quelque chose.
        self._repondre(self.fort_coef, nb_reponses=20, nb_reussies=19)

        classement = _subjects_par_priorite(self.profil, self.cursus)

        self.assertEqual(classement[0], self.faible_coef)

    def test_un_echantillon_trop_mince_ne_fait_pas_descendre_une_matiere(self):
        self._epreuve(self.faible_coef, "1")
        self._epreuve(self.fort_coef, "4")
        # Six bonnes réponses sur un seul thème ne font pas de l'élève quelqu'un qui
        # maîtrise la matière - cas réel constaté en vérifiant sur la base.
        self._repondre(self.fort_coef, nb_reponses=6, nb_reussies=6)

        classement = _subjects_par_priorite(self.profil, self.cursus)

        self.assertEqual(classement[0], self.fort_coef)

    def test_un_coefficient_composite_sans_ma_serie_est_ignore(self):
        self._epreuve(self.fort_coef, "4")
        self._epreuve(self.fort_coef, "C : 9 ; E : 8")  # ni D ni rien qui s'y rapporte
        self._epreuve(self.faible_coef, "5/4")  # deux valeurs sans code de série

        coefficients = _coefficient_par_subject(self.cursus)

        # La valeur composite qui ne parle pas de la série est écartée, la valeur simple
        # de la même matière suffit ; une matière qui n'a que du composite illisible
        # retombe sur le défaut.
        self.assertEqual(coefficients[self.fort_coef.id], 4.0)
        self.assertNotIn(self.faible_coef.id, coefficients)

    def test_la_valeur_propre_a_la_serie_du_cursus_est_lue(self):
        # Le cursus du test est BAC D. Formes réelles relevées dans le corpus.
        formes = {
            "D:4": 4.0,
            "C,D : 1,5 ; E : 2": 1.5,
            "C et D : 1,5 ; E : 2": 1.5,
            "C : 4 ; D : 3": 3.0,
            "C : 04, D : 03": 3.0,
            "A : 3 ; C/D/TI : 2": 2.0,
            "A : 4 ; C, D, TI : 3": 3.0,
            "3 (série A) / 2 (séries C, D, TI)": 2.0,
            "7(C) / 6(D)": 6.0,
            "7(C)/6(D)": 6.0,
            "D-TI:2": 2.0,
        }
        for index, (forme, attendu) in enumerate(formes.items()):
            matiere = self._subject(f"FORME_TEST_{index}", f"Forme {index}")
            self._epreuve(matiere, forme)
            self.assertEqual(_coefficient_par_subject(self.cursus)[matiere.id], attendu, forme)

    def test_une_forme_incomprise_ne_donne_pas_une_valeur_inventee(self):
        for index, forme in enumerate(["4 (2 en A5)", "5/4", "abc", "D"]):
            matiere = self._subject(f"INCOMPRIS_TEST_{index}", f"Incompris {index}")
            self._epreuve(matiere, forme)
            self.assertNotIn(matiere.id, _coefficient_par_subject(self.cursus), forme)

    def test_une_epreuve_pratique_ne_donne_pas_le_coefficient_de_la_matiere(self):
        # Constaté sur BAC C : les travaux pratiques de physique (coefficient 1) étaient
        # plus nombreux que les écrits d'une même valeur et tiraient la matière à 1.
        self._epreuve(self.fort_coef, "3", annee=2024)
        self._epreuve(self.fort_coef, "3", annee=2023)
        for annee in (2021, 2022, 2023, 2024):
            self._epreuve(self.fort_coef, "1", annee=annee, nature="PRATIQUE")

        self.assertEqual(_coefficient_par_subject(self.cursus)[self.fort_coef.id], 3.0)

    def test_les_sujets_anciens_ne_decident_pas_du_coefficient_actuel(self):
        # Maths BAC C : 4 jusqu'en 1995, 7 depuis 2022 - treize sujets anciens contre
        # trois récents ne doivent pas l'emporter.
        for annee in range(1983, 1996):
            self._epreuve(self.fort_coef, "4", annee=annee)
        for annee in (2022, 2023, 2024):
            self._epreuve(self.fort_coef, "7", annee=annee)

        self.assertEqual(_coefficient_par_subject(self.cursus)[self.fort_coef.id], 7.0)

    def test_une_reforme_recente_lemporte_sur_des_sujets_anciens_plus_nombreux(self):
        # Littérature du Probatoire C/D/E/TI, données réelles : 4 sur les sujets de
        # 2015 à 2019, 1 en 2020, 2 depuis 2021. Sur dix ans, les quatre sujets à 4
        # l'emportaient et la séance du jour annonçait à l'élève "coefficient 4".
        for annee in (2015, 2016, 2018, 2019):
            self._epreuve(self.fort_coef, "4", annee=annee)
        self._epreuve(self.fort_coef, "1", annee=2020)
        for annee in (2021, 2022, 2024):
            self._epreuve(self.fort_coef, "2", annee=annee)

        self.assertEqual(_coefficient_par_subject(self.cursus)[self.fort_coef.id], 2.0)

    def test_une_matiere_sans_sujet_recent_garde_sa_derniere_valeur(self):
        # Les dernières sessions se comptent depuis le sujet le plus récent DE LA
        # MATIÈRE : une matière dont le dernier sujet date de 2012 ne disparaît pas.
        for annee in (2010, 2011, 2012):
            self._epreuve(self.faible_coef, "3", annee=annee)

        self.assertEqual(_coefficient_par_subject(self.cursus)[self.faible_coef.id], 3.0)

    def test_une_virgule_decimale_est_comprise(self):
        self._epreuve(self.fort_coef, "1,5")

        self.assertEqual(_coefficient_par_subject(self.cursus)[self.fort_coef.id], 1.5)

    def test_la_valeur_dominante_absorbe_une_transcription_isolee(self):
        for annee in (2021, 2022, 2023):
            self._epreuve(self.fort_coef, "4", annee=annee)
        self._epreuve(self.fort_coef, "40", annee=2024)

        # Une erreur de saisie isolée ne doit pas décaler le coefficient de toute la
        # matière - d'où la valeur dominante plutôt qu'une moyenne.
        self.assertEqual(_coefficient_par_subject(self.cursus)[self.fort_coef.id], 4.0)

    def _matiere_avec_parcours(self, code, coefficient):
        """
        Une matière réellement exploitable par le parcours par fréquence : assez
        d'épreuves officielles pour dépasser SEUIL_MINIMUM_THEMES_PARCOURS, un thème
        qui revient sur plusieurs d'entre elles, et un quiz disponible dessus.
        Matières du référentiel semé (voir catalog.migrations.0003_seed_referentiel) :
        le classement par fréquence n'est actif que pour certains codes (voir
        SUBJECTS_PARCOURS_PAR_FREQUENCE), un code inventé retomberait sur le
        Module→Savoir officiel, qu'aucune de ces matières n'a en base de test.
        """
        subject = Subject.objects.get(code=code, country=self.cursus.country)
        theme = Tag.objects.create(name=f"thème parcours {code}")
        for index in range(SEUIL_MINIMUM_THEMES_PARCOURS):
            lesson = self._epreuve(subject, coefficient, annee=2010 + index)
            if index < PARCOURS_FREQUENCE_OCCURRENCES_MIN:
                question = _make_question(lesson, "1")
                question.themes.add(theme)
        item = CompetenceItem.objects.create(
            external_id=f"prio-seance-{code}", theme=theme, subject=subject,
            enonce_markdown="Énoncé", corrige_markdown="Corrigé", statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        return subject

    def test_la_seance_du_jour_part_de_la_matiere_prioritaire(self):
        # "Mathématiques" passe avant "Sciences de la Vie et de la Terre" dans
        # l'alphabet : c'est donc SVT que l'ancien tri sortait en dernier, et c'est
        # elle qui doit gagner ici grâce à son coefficient.
        maths = self._matiere_avec_parcours("MATHS", coefficient="1")
        svt = self._matiere_avec_parcours("SVT", coefficient="4")
        # Un historique quelconque, pour sortir du calibrage et atteindre le parcours.
        self._repondre(maths, nb_reponses=1, nb_reussies=1)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.origine, OrigineSeance.PARCOURS)
        self.assertEqual(seance.subject_id, svt.id)


class SeanceSupplementaireTests(TestCase):
    """
    "J'ai fini, je veux continuer" doit donner une SÉANCE, pas un catalogue - le lien
    renvoyait vers la liste des thèmes fréquents, c'est-à-dire qu'il rendait à l'élève
    la charge de choisir au moment précis où il venait de faire ce qu'on lui demandait.
    """

    def setUp(self):
        self.cursus = Cursus.objects.get(examen=Examen.BAC, series__code="D")
        self.user = User.objects.create_user(phone_number="677900606", password="x")
        self.profil = self.user.profils.first()
        self.user.cursus_prepare = self.cursus
        self.user.save(update_fields=["cursus_prepare"])
        self.subject = Subject.objects.create(
            code="MATHS_TEST_SUP", label="Maths (test sup)", country=self.cursus.country,
        )
        self.premier_theme = Tag.objects.create(name="premier thème (test sup)")
        self.second_theme = Tag.objects.create(name="second thème (test sup)")
        Subscription.objects.activate_or_extend(self.user, self.cursus, duration_days=30)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _revision_due(self, theme):
        self._item(theme)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=theme,
            palier=0, due_at=timezone.localdate(),
        )

    def _item(self, theme):
        item = CompetenceItem.objects.create(
            external_id=f"sup-{theme.id}", theme=theme, subject=self.subject,
            enonce_markdown="Énoncé", corrige_markdown="Corrigé", statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        return item

    def test_continuer_propose_une_seconde_seance(self):
        self._revision_due(self.premier_theme)
        self._revision_due(self.second_theme)
        premiere = plan_du_jour(self.profil, self.cursus)
        terminer_seance(premiere)

        reponse = self.client.post("/quiz/plan-du-jour/continuer/")

        self.assertEqual(reponse.status_code, 200)
        self.assertEqual(reponse.data["etat"], "plan_pret")
        self.assertEqual(SeanceJournaliere.objects.filter(profil=self.profil).count(), 2)

    def test_la_seconde_seance_ne_repropose_pas_le_meme_theme(self):
        self._revision_due(self.premier_theme)
        self._revision_due(self.second_theme)
        premiere = plan_du_jour(self.profil, self.cursus)
        terminer_seance(premiere)

        seconde = seance_supplementaire(self.profil, self.cursus)

        self.assertNotEqual(seconde.theme_id, premiere.theme_id)
        self.assertEqual(seconde.ordre, 2)

    def test_continuer_ne_double_pas_une_seance_en_cours(self):
        self._revision_due(self.premier_theme)
        self._revision_due(self.second_theme)
        premiere = plan_du_jour(self.profil, self.cursus)

        # Séance pas terminée : "continuer" doit rendre celle qu'il a déjà à faire,
        # jamais en empiler une seconde par-dessus.
        self.assertEqual(seance_supplementaire(self.profil, self.cursus).id, premiere.id)
        self.assertEqual(SeanceJournaliere.objects.filter(profil=self.profil).count(), 1)

    def test_plus_rien_a_proposer_est_dit_franchement(self):
        self._revision_due(self.premier_theme)
        premiere = plan_du_jour(self.profil, self.cursus)
        terminer_seance(premiere)

        reponse = self.client.post("/quiz/plan-du-jour/continuer/")

        # Un seul thème disponible, déjà travaillé : mieux vaut le dire que proposer
        # une seconde fois la même chose.
        self.assertEqual(reponse.data["etat"], "rien_a_proposer")
        self.assertIsNone(reponse.data["seance"])

    def test_le_plan_du_jour_rend_la_seance_la_plus_avancee(self):
        self._revision_due(self.premier_theme)
        self._revision_due(self.second_theme)
        terminer_seance(plan_du_jour(self.profil, self.cursus))
        seconde = seance_supplementaire(self.profil, self.cursus)

        # Rouvrir la page après avoir demandé une séance de plus doit montrer CETTE
        # séance, pas celle qu'il a terminée ce matin.
        self.assertEqual(plan_du_jour(self.profil, self.cursus).id, seconde.id)

    def test_les_deux_seances_comptent_dans_la_semaine(self):
        self._revision_due(self.premier_theme)
        self._revision_due(self.second_theme)
        terminer_seance(plan_du_jour(self.profil, self.cursus))
        terminer_seance(seance_supplementaire(self.profil, self.cursus))

        # Le compteur annonce des SÉANCES, pas des jours : deux séances faites le même
        # jour en valent bien deux.
        self.assertEqual(seances_terminees_cette_semaine(self.profil, self.cursus), 2)

    def test_continuer_refuse_sans_abonnement(self):
        self._revision_due(self.premier_theme)
        terminer_seance(plan_du_jour(self.profil, self.cursus))
        Subscription.objects.filter(user=self.user).update(expires_at=timezone.now() - timedelta(days=1))

        self.assertEqual(self.client.post("/quiz/plan-du-jour/continuer/").status_code, 403)


class RemplacerSeanceTests(TestCase):
    """
    "Ce n'est pas ce que je veux réviser" doit proposer AUTRE CHOSE, pas le catalogue -
    même défaut que "Continuer quand même" : l'élève signale que notre sélection est à
    côté, et on lui répondait par une liste de 130 thèmes.
    """

    def setUp(self):
        self.cursus = Cursus.objects.get(examen=Examen.BAC, series__code="D")
        self.user = User.objects.create_user(phone_number="677900707", password="x")
        self.profil = self.user.profils.first()
        self.user.cursus_prepare = self.cursus
        self.user.save(update_fields=["cursus_prepare"])
        self.subject = Subject.objects.create(
            code="MATHS_TEST_REMP", label="Maths (test remp)", country=self.cursus.country,
        )
        Subscription.objects.activate_or_extend(self.user, self.cursus, duration_days=30)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _revision_due(self, nom):
        theme = Tag.objects.create(name=nom)
        item = CompetenceItem.objects.create(
            external_id=f"remp-{nom}", theme=theme, subject=self.subject,
            enonce_markdown="Énoncé", corrige_markdown="Corrigé", statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.subject, theme=theme,
            palier=0, due_at=timezone.localdate(),
        )
        return theme

    def test_refuser_propose_un_autre_theme(self):
        self._revision_due("thème A (remp)")
        self._revision_due("thème B (remp)")
        premiere = plan_du_jour(self.profil, self.cursus)

        reponse = self.client.post("/quiz/plan-du-jour/autre-chose/")

        self.assertEqual(reponse.data["etat"], "plan_pret")
        self.assertNotEqual(reponse.data["seance"]["theme"]["id"], premiere.theme_id)

    def test_la_seance_refusee_est_conservee_mais_ne_compte_pas(self):
        self._revision_due("thème A (remp)")
        self._revision_due("thème B (remp)")
        premiere = plan_du_jour(self.profil, self.cursus)

        remplacer_seance(self.profil, self.cursus)

        premiere.refresh_from_db()
        # Conservée : c'est la trace que notre sélection s'est trompée. Jamais comptée
        # comme faite.
        self.assertEqual(premiere.statut, StatutSeance.REMPLACEE)
        self.assertEqual(seances_terminees_cette_semaine(self.profil, self.cursus), 0)

    def test_le_plan_du_jour_rend_la_remplacante(self):
        self._revision_due("thème A (remp)")
        self._revision_due("thème B (remp)")
        plan_du_jour(self.profil, self.cursus)
        remplacante = remplacer_seance(self.profil, self.cursus)

        # Rouvrir la page doit montrer la nouvelle séance, jamais celle qu'il a refusée.
        self.assertEqual(plan_du_jour(self.profil, self.cursus).id, remplacante.id)

    def test_sans_alternative_la_seance_en_cours_est_conservee(self):
        self._revision_due("thème unique (remp)")
        premiere = plan_du_jour(self.profil, self.cursus)

        reponse = self.client.post("/quiz/plan-du-jour/autre-chose/")

        # Un seul thème disponible : mieux vaut garder la séance que laisser l'élève
        # devant un écran vide - c'est au frontend de lui rendre le catalogue.
        self.assertEqual(reponse.data["etat"], "rien_a_proposer")
        premiere.refresh_from_db()
        self.assertEqual(premiere.statut, StatutSeance.PROPOSEE)
        self.assertEqual(plan_du_jour(self.profil, self.cursus).id, premiere.id)

    def test_au_dela_de_trois_refus_on_rend_la_main(self):
        for index in range(REFUS_MAX_PAR_JOUR + 3):
            self._revision_due(f"thème {index} (remp)")
        plan_du_jour(self.profil, self.cursus)
        for _ in range(REFUS_MAX_PAR_JOUR):
            self.assertIsNotNone(remplacer_seance(self.profil, self.cursus))

        # Au-delà, ce n'est plus un mauvais tirage : l'élève sait ce qu'il veut, et
        # s'obstiner à proposer ne l'aide pas.
        self.assertIsNone(remplacer_seance(self.profil, self.cursus))

    def test_refuser_une_seance_deja_terminee_ne_fait_rien(self):
        self._revision_due("thème A (remp)")
        self._revision_due("thème B (remp)")
        premiere = plan_du_jour(self.profil, self.cursus)
        terminer_seance(premiere)

        self.assertEqual(remplacer_seance(self.profil, self.cursus).id, premiere.id)
        self.assertEqual(SeanceJournaliere.objects.filter(profil=self.profil).count(), 1)

    def test_refuser_refuse_sans_abonnement(self):
        self._revision_due("thème A (remp)")
        plan_du_jour(self.profil, self.cursus)
        Subscription.objects.filter(user=self.user).update(expires_at=timezone.now() - timedelta(days=1))

        self.assertEqual(self.client.post("/quiz/plan-du-jour/autre-chose/").status_code, 403)


class ObjectifMatiereTests(TestCase):
    """
    "Cette semaine, je me concentre sur <matière>" : un choix de l'élève, qui prime sur
    la sélection automatique - mais limité dans le temps, sans quoi il court-circuiterait
    la rotation anti-lassitude pour toujours.
    """

    def setUp(self):
        self.cursus = Cursus.objects.get(examen=Examen.BAC, series__code="D")
        self.user = User.objects.create_user(phone_number="677900808", password="x")
        self.profil = self.user.profils.first()
        self.user.cursus_prepare = self.cursus
        self.user.save(update_fields=["cursus_prepare"])
        self.maths = Subject.objects.create(code="MATHS_TEST_OBJ", label="Maths (test obj)", country=self.cursus.country)
        self.svt = Subject.objects.create(code="SVT_TEST_OBJ", label="SVT (test obj)", country=self.cursus.country)
        Subscription.objects.activate_or_extend(self.user, self.cursus, duration_days=30)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _revision_due(self, subject, nom):
        theme = Tag.objects.create(name=nom)
        item = CompetenceItem.objects.create(
            external_id=f"obj-{nom}", theme=theme, subject=subject,
            enonce_markdown="Énoncé", corrige_markdown="Corrigé", statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        RevisionSchedule.objects.create(
            profil=self.profil, cursus=self.cursus, subject=subject, theme=theme,
            palier=0, due_at=timezone.localdate(),
        )
        return theme

    def _epingler(self, subject):
        return self.client.post("/quiz/plan-du-jour/objectif/", {"subject": subject.id}, format="json")

    def test_la_seance_suit_la_matiere_choisie(self):
        self._revision_due(self.maths, "thème maths (obj)")
        self._revision_due(self.svt, "thème svt (obj)")

        reponse = self._epingler(self.svt)

        self.assertEqual(reponse.status_code, 200)
        self.assertEqual(reponse.data["seance"]["subject"]["id"], self.svt.id)
        self.assertEqual(reponse.data["objectif_matiere"]["subject"], self.svt.id)

    def test_le_choix_prime_sur_la_rotation(self):
        # Deux séances SVT terminées : la rotation bloquerait SVT, mais l'élève l'a voulu.
        self._revision_due(self.svt, "thème svt 1 (obj)")
        self._revision_due(self.maths, "thème maths (obj)")
        for ordre in (1, 2):
            SeanceJournaliere.objects.create(
                profil=self.profil, cursus=self.cursus, subject=self.svt, origine=OrigineSeance.REVISION_DUE,
                date=timezone.localdate() - timedelta(days=ordre), statut=StatutSeance.TERMINEE, etapes=[],
            )

        reponse = self._epingler(self.svt)

        self.assertEqual(reponse.data["seance"]["subject"]["id"], self.svt.id)

    def test_la_seance_du_jour_non_commencee_est_remplacee(self):
        self._revision_due(self.maths, "thème maths (obj)")
        self._revision_due(self.svt, "thème svt (obj)")
        premiere = plan_du_jour(self.profil, self.cursus)
        autre = self.svt if premiere.subject_id == self.maths.id else self.maths

        self._epingler(autre)

        premiere.refresh_from_db()
        self.assertEqual(premiere.statut, StatutSeance.REMPLACEE)
        self.assertEqual(plan_du_jour(self.profil, self.cursus).subject_id, autre.id)

    def test_une_seance_dont_le_quiz_est_lance_nest_pas_remplacee(self):
        self._revision_due(self.maths, "thème maths (obj)")
        self._revision_due(self.svt, "thème svt (obj)")
        premiere = plan_du_jour(self.profil, self.cursus)
        autre = self.svt if premiere.subject_id == self.maths.id else self.maths
        premiere.quiz_session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus)
        premiere.save(update_fields=["quiz_session"])

        self._epingler(autre)

        premiere.refresh_from_db()
        self.assertEqual(premiere.statut, StatutSeance.PROPOSEE)

    def test_un_objectif_echu_est_ignore(self):
        ObjectifMatiere.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.svt,
            jusqu_au=timezone.localdate() - timedelta(days=1),
        )

        self.assertIsNone(objectif_matiere_actif(self.profil, self.cursus))
        self.assertIsNone(self.client.get("/quiz/plan-du-jour/").data["objectif_matiere"])

    def test_la_duree_est_de_sept_jours_inclus(self):
        self._revision_due(self.svt, "thème svt (obj)")

        reponse = self._epingler(self.svt)

        attendu = timezone.localdate() + timedelta(days=DUREE_OBJECTIF_MATIERE_JOURS - 1)
        self.assertEqual(reponse.data["objectif_matiere"]["jusqu_au"], attendu.isoformat())

    def test_matiere_sans_quiz_refusee(self):
        self._revision_due(self.maths, "thème maths (obj)")

        reponse = self._epingler(self.svt)

        self.assertEqual(reponse.status_code, 400)
        self.assertFalse(ObjectifMatiere.objects.exists())

    def test_sans_contenu_sur_la_matiere_on_retombe_sur_le_plan_normal(self):
        # Objectif posé, puis le seul contenu de la matière disparaît : pas d'écran vide.
        self._revision_due(self.maths, "thème maths (obj)")
        ObjectifMatiere.objects.create(
            profil=self.profil, cursus=self.cursus, subject=self.svt,
            jusqu_au=timezone.localdate() + timedelta(days=3),
        )

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.subject_id, self.maths.id)

    def test_retirer_lobjectif_revient_a_lautomatique(self):
        self._revision_due(self.svt, "thème svt (obj)")
        self._epingler(self.svt)

        reponse = self.client.delete("/quiz/plan-du-jour/objectif/")

        self.assertEqual(reponse.status_code, 200)
        self.assertIsNone(reponse.data["objectif_matiere"])
        self.assertFalse(ObjectifMatiere.objects.exists())

    def test_le_choix_est_expose_avec_les_matieres_proposables(self):
        self._revision_due(self.maths, "thème maths (obj)")
        self._revision_due(self.svt, "thème svt (obj)")

        reponse = self.client.get("/quiz/plan-du-jour/")

        self.assertCountEqual(
            [m["id"] for m in reponse.data["matieres_objectif"]], [self.maths.id, self.svt.id],
        )

    def test_la_raison_de_la_seance_cite_le_choix(self):
        self._revision_due(self.svt, "thème svt (obj)")
        self._epingler(self.svt)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertIn("objectif", [r["code"] for r in raisons_de_la_seance(seance)])

    def test_choisir_une_autre_matiere_remplace_la_precedente(self):
        self._revision_due(self.maths, "thème maths (obj)")
        self._revision_due(self.svt, "thème svt (obj)")
        self._epingler(self.maths)
        self._epingler(self.svt)

        self.assertEqual(ObjectifMatiere.objects.filter(profil=self.profil).count(), 1)
        self.assertEqual(ObjectifMatiere.objects.get(profil=self.profil).subject_id, self.svt.id)

    def test_refuse_sans_abonnement(self):
        Subscription.objects.filter(user=self.user).update(expires_at=timezone.now() - timedelta(days=1))

        self.assertEqual(self._epingler(self.svt).status_code, 403)


class PrioriteFrequenceTests(TestCase):
    """
    Ce que la séance du jour doit choisir : le thème qui revient le plus à l'examen,
    toutes matières confondues, et JAMAIS un thème sans quiz.

    Signalé à l'usage : trois séances d'anglais d'affilée sur des thèmes marginaux
    (9 à 11 épreuves sur 41) et sans la moindre question - « relire la méthode » puis
    « faire l'exercice », rien pour vérifier que c'était compris.
    """

    def setUp(self):
        self.cursus = Cursus.objects.get(examen=Examen.BAC, series__code="D")
        self.user = User.objects.create_user(phone_number="677900808", password="x")
        self.profil = self.user.profils.first()
        self.user.cursus_prepare = self.cursus
        self.user.save(update_fields=["cursus_prepare"])
        Subscription.objects.activate_or_extend(self.user, self.cursus, duration_days=30)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _matiere(
        self, code, coefficient, nb_epreuves, nb_avec_le_theme, avec_quiz=True, annee_depart=2010, nb_items=12,
    ):
        """
        Une matière du référentiel semé, avec assez d'épreuves officielles pour que le
        classement par fréquence s'active (voir SEUIL_MINIMUM_THEMES_PARCOURS) et un
        thème présent sur `nb_avec_le_theme` d'entre elles. `nb_items` compétences de quiz
        (12 par défaut, au-delà du plafond de 10 questions d'une séance : la séance ne
        promet jamais plus de questions que le thème n'a d'items).
        """
        subject = Subject.objects.get(code=code, country=self.cursus.country)
        theme = Tag.objects.create(name=f"thème {code}")
        cours = _make_cours(
            subject, cursus=self.cursus, tags=[theme],
            titre=f"Méthode {code}", external_id=f"cours-freq-{code}",
        )
        for index in range(nb_epreuves):
            lesson = Lesson.objects.create(
                title=f"Épreuve {code} {annee_depart + index}", subject=subject,
                year=annee_depart + index, lesson_type=LessonType.CORR,
                statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL, coefficient=coefficient,
            )
            lesson.cursus.add(self.cursus)
            if index < nb_avec_le_theme:
                question = _make_question(lesson, "1")
                question.themes.add(theme)
                # Le lien Thème -> Cours ne passe PAS par Cours.cursus (vide en
                # pratique) mais par la lignée Cours <- RappelDeMethode <- Exercise <-
                # Lesson.cursus - voir construire_parcours_par_frequence.
                RappelDeMethode.objects.create(
                    exercise=question.exercise, external_id=f"rappel-{code}-{index}",
                    competence=f"thème {code}", contenu_markdown="Méthode.", cours=cours,
                )
        if avec_quiz:
            for rang in range(nb_items):
                item = CompetenceItem.objects.create(
                    external_id=f"freq-{code}" if rang == 0 else f"freq-{code}-{rang}", theme=theme, subject=subject,
                    enonce_markdown="Énoncé", corrige_markdown="Corrigé", statut=StatutContenu.VALIDE,
                )
                item.cursus.add(self.cursus)
        return subject, theme

    def _repondre_sur_le_theme(self, subject, theme, nb_reponses, nb_reussies):
        """Un historique de reponses sur CE theme precis - ce que lit
        _theme_deja_maitrise pour decider de sauter la methode."""
        item = CompetenceItem.objects.create(
            external_id=f"maitrise-{subject.code}-{theme.id}", theme=theme, subject=subject,
            enonce_markdown="00c9nonc00e9", corrige_markdown="Corrig00e9", statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        for index in range(nb_reponses):
            quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=index + 1)
            QuizAnswer.objects.create(
                quiz_question=quiz_question,
                resultat_declare=ResultatDeclare.REUSSI if index < nb_reussies else ResultatDeclare.ECHEC,
            )

    def _historique(self, subject):
        """Une réponse quelconque, pour sortir du calibrage et atteindre le parcours."""
        theme = Tag.objects.create(name=f"thème historique {subject.code}")
        item = CompetenceItem.objects.create(
            external_id=f"freq-hist-{subject.code}", theme=theme, subject=subject,
            enonce_markdown="Énoncé", corrige_markdown="Corrigé", statut=StatutContenu.VALIDE,
        )
        item.cursus.add(self.cursus)
        session = QuizSession.objects.create(profil=self.profil, cursus=self.cursus, mode=ModeQuiz.PRATIQUE)
        quiz_question = QuizQuestion.objects.create(session=session, competence_item=item, ordre=1)
        QuizAnswer.objects.create(quiz_question=quiz_question, resultat_declare=ResultatDeclare.REUSSI)

    def test_un_theme_sans_quiz_nest_jamais_propose(self):
        maths, _ = self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8, avec_quiz=False)

        # Le thème a un cours et des exercices, mais rien pour se vérifier : une telle
        # séance ne mesure rien et ne peut même pas se clore toute seule.
        self.assertIsNone(plan_du_jour(self.profil, self.cursus))

    def test_le_theme_le_plus_frequent_gagne_meme_dans_une_matiere_moins_prioritaire(self):
        maths, theme_maths = self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=2)
        svt, theme_svt = self._matiere("SVT", coefficient="1", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(maths)

        seance = plan_du_jour(self.profil, self.cursus)

        # Maths pèse plus au diplôme (coef 4 contre 1) et sortirait en premier du
        # classement des matières : c'est la fréquence qui décide désormais.
        self.assertEqual(seance.theme_id, theme_svt.id)
        self.assertEqual(seance.subject_id, svt.id)

    def test_la_frequence_se_compare_en_pourcentage_pas_en_nombre_brut(self):
        maths, theme_maths = self._matiere("MATHS", coefficient="2", nb_epreuves=20, nb_avec_le_theme=7)
        svt, theme_svt = self._matiere("SVT", coefficient="2", nb_epreuves=8, nb_avec_le_theme=6)
        self._historique(maths)

        seance = plan_du_jour(self.profil, self.cursus)

        # 7 épreuves sur 20 (35 %) contre 6 sur 8 (75 %) : le compte brut dirait maths,
        # la part réelle dit SVT - et c'est la part qui compte pour l'élève.
        self.assertEqual(seance.theme_id, theme_svt.id)

    def test_les_annees_concernees_sont_exposees(self):
        maths, theme = self._matiere(
            "MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=3, annee_depart=2018,
        )
        self._historique(maths)

        frequence = self.client.get("/quiz/plan-du-jour/").data["seance"]["frequence"]

        # "Tombé dans 3 des 8 dernières épreuves" doit pouvoir se vérifier : les années
        # les plus récentes d'abord.
        self.assertEqual(frequence["occurrences"], 3)
        self.assertEqual(frequence["epreuves_total"], 8)
        self.assertEqual(frequence["annees"], [2020, 2019, 2018])

    def test_la_seance_proposee_contient_toujours_un_quiz(self):
        maths, _ = self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(maths)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertTrue(_contient_quiz(seance.etapes))

    def test_un_nouvel_abonne_recoit_une_vraie_seance_pas_un_calibrage(self):
        """
        La toute première séance de quelqu'un qui vient de payer doit lui dire quoi
        réviser, pas le tester. Le calibrage passait devant le parcours et donnait "on
        situe ton niveau" à un élève dont le cursus regorge pourtant de thèmes -
        constaté en conditions réelles sur un compte BAC C fraîchement abonné.
        """
        maths, theme = self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.origine, OrigineSeance.PARCOURS)
        self.assertEqual(seance.theme_id, theme.id)
        self.assertEqual(seance.subject_id, maths.id)

    def test_une_seance_express_passe_directement_aux_questions(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(Subject.objects.get(code="MATHS", country=self.cursus.country))
        plan_du_jour(self.profil, self.cursus)

        seance = ajuster_duree_seance(self.profil, self.cursus, 10)

        # Dix minutes ne permettent ni de relire la méthode (8 min) ni de faire un
        # exercice (12) : le quiz est réservé d'abord, sinon la séance n'aurait rien
        # pour vérifier et serait rejetée tout entière.
        self.assertEqual([e["type"] for e in seance.etapes], ["quiz"])
        self.assertEqual(seance.duree_estimee_min, 10)
        self.assertEqual(seance.budget_minutes, 10)

    def test_une_seance_intensive_ajoute_un_second_exercice(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(Subject.objects.get(code="MATHS", country=self.cursus.country))
        plan_du_jour(self.profil, self.cursus)

        seance = ajuster_duree_seance(self.profil, self.cursus, 45)

        # S'entraîner veut dire refaire, pas lire plus longtemps : le temps
        # supplémentaire va à un second exercice d'examen et à un quiz plus long.
        types = [e["type"] for e in seance.etapes]
        self.assertEqual(types.count("exercice"), 2)
        self.assertEqual(seance.etapes[-1]["n"], 10)

    def test_la_seance_ne_promet_pas_plus_de_questions_que_le_theme_n_en_a(self):
        # Test élève Guyguy (2026-10-25) : « Quiz express, 10 questions, jusqu'à 100 points » annoncé, puis
        # « Question 1 sur 6 » - le thème n'avait que 6 compétences. La promesse suit le nombre d'items réels.
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8, nb_items=6)
        self._historique(Subject.objects.get(code="MATHS", country=self.cursus.country))
        plan_du_jour(self.profil, self.cursus)

        seance = ajuster_duree_seance(self.profil, self.cursus, 45)

        quiz = seance.etapes[-1]
        self.assertEqual(quiz["type"], "quiz")
        self.assertEqual(quiz["n"], 6)
        self.assertEqual(quiz["libelle"], "6 questions")
        self.assertEqual(quiz["duree_min"], 6)

    def test_le_defaut_a_25_minutes_est_inchange(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(Subject.objects.get(code="MATHS", country=self.cursus.country))

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual([e["type"] for e in seance.etapes], ["cours", "exercice", "quiz"])
        self.assertEqual(seance.duree_estimee_min, 25)

    def test_revenir_a_25_minutes_retrouve_la_methode(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(Subject.objects.get(code="MATHS", country=self.cursus.country))
        plan_du_jour(self.profil, self.cursus)
        ajuster_duree_seance(self.profil, self.cursus, 10)

        seance = ajuster_duree_seance(self.profil, self.cursus, 25)

        # Le cours est mémorisé sur la séance : sans cela, l'aller-retour le perdrait,
        # le classement qui l'avait choisi n'étant pas rejoué ici.
        self.assertEqual([e["type"] for e in seance.etapes], ["cours", "exercice", "quiz"])

    def test_une_duree_non_proposee_ne_change_rien(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(Subject.objects.get(code="MATHS", country=self.cursus.country))
        avant = plan_du_jour(self.profil, self.cursus).etapes

        seance = ajuster_duree_seance(self.profil, self.cursus, 7)

        self.assertEqual(seance.etapes, avant)
        self.assertEqual(seance.budget_minutes, 25)

    def test_un_calibrage_n_est_pas_recompose_par_le_choix_de_duree(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        seance = plan_du_jour(self.profil, self.cursus)
        seance.origine = OrigineSeance.DIAGNOSTIC
        seance.etapes = [{"type": "quiz", "libelle": "15 questions pour situer ton niveau",
                          "mode": "DIAGNOSTIC", "n": 15, "duree_min": 12}]
        seance.save(update_fields=["origine", "etapes"])

        apres = ajuster_duree_seance(self.profil, self.cursus, 10, choisi=True)

        self.assertEqual(apres.etapes[0]["mode"], "DIAGNOSTIC")
        self.assertEqual(apres.etapes[0]["n"], 15)
        self.assertEqual(apres.budget_minutes, 25)

    def _seance_d_hier(self, minutes, choisi):
        hier = timezone.localdate() - timedelta(days=1)
        plan_du_jour(self.profil, self.cursus, date=hier)
        ajuster_duree_seance(self.profil, self.cursus, minutes, date=hier, choisi=choisi)

    def test_un_budget_choisi_est_reconduit_le_lendemain(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(Subject.objects.get(code="MATHS", country=self.cursus.country))
        self._seance_d_hier(10, choisi=True)

        seance = plan_du_jour(self.profil, self.cursus)

        # Celui qui a dix minutes chaque soir ne doit pas avoir à le redire chaque matin.
        self.assertEqual(seance.budget_minutes, 10)
        self.assertEqual([e["type"] for e in seance.etapes], ["quiz"])
        # Et la reconduite se reconduit : demain aussi, tant qu'il ne change pas.
        self.assertTrue(seance.budget_choisi)

    def test_un_budget_impose_n_est_pas_reconduit(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._historique(Subject.objects.get(code="MATHS", country=self.cursus.country))
        # Le retour en douceur après une absence : dix minutes imposées par le système.
        self._seance_d_hier(10, choisi=False)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.budget_minutes, 25)
        self.assertFalse(seance.budget_choisi)

    def test_sans_historique_le_budget_par_defaut_s_applique(self):
        self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertEqual(seance.budget_minutes, 25)

    def test_un_theme_deja_maitrise_saute_la_methode(self):
        maths, theme = self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        # Cinq réponses, toutes bonnes : la plus petite preuve qui vaille quelque chose
        # (voir REPONSES_MINIMUM_MAITRISE_THEME).
        self._repondre_sur_le_theme(maths, theme, nb_reponses=5, nb_reussies=5)

        seance = plan_du_jour(self.profil, self.cursus)

        # Lui réimposer huit minutes de cours sur ce qu'il réussit, c'est lui apprendre
        # à sauter les séances. Le temps gagné part en pratique.
        self.assertNotIn("cours", [e["type"] for e in seance.etapes])
        self.assertIn("quiz", [e["type"] for e in seance.etapes])

    def test_un_echantillon_trop_mince_ne_fait_pas_sauter_la_methode(self):
        maths, theme = self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._repondre_sur_le_theme(maths, theme, nb_reponses=2, nb_reussies=2)

        seance = plan_du_jour(self.profil, self.cursus)

        # Deux bonnes réponses ne font pas une maîtrise - même piège que le classement
        # des matières, où six réponses reléguaient un coefficient 4 en dernier.
        self.assertIn("cours", [e["type"] for e in seance.etapes])

    def test_un_theme_rate_garde_la_methode(self):
        maths, theme = self._matiere("MATHS", coefficient="4", nb_epreuves=8, nb_avec_le_theme=8)
        self._repondre_sur_le_theme(maths, theme, nb_reponses=5, nb_reussies=1)

        seance = plan_du_jour(self.profil, self.cursus)

        self.assertIn("cours", [e["type"] for e in seance.etapes])
