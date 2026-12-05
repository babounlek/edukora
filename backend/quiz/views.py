import re
import unicodedata

from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response

from access import quota
from analytics.models import AnalyticsEvent, EventName
from catalog.models import (
    Cours, Cursus, ExamSession, Lesson, Origine, StatutContenu, Subject, Tag, TypeReponse,
    q_cours_du_cursus,
)
from catalog.rendering import annotate_single_cours_link
from catalog.serializers import CoursSummarySerializer, CursusSerializer, SubjectSerializer, SubjectWithQuizCountSerializer
from programme.models import Savoir
from subscriptions.models import Subscription
from users.parent import session_restreinte
from users.profils import profil_actif

from .matieres import (
    avertissements_inscription, matieres_disponibles, matieres_officielles, matieres_remplacees, regles_inscription,
    serie_fixe, sujets_a_afficher, sujets_effectifs,
)
from .models import (
    CompetenceItem, ModeQuiz, MotifSignalement, QuizAnswer, QuizQuestion, QuizSession, ResultatDeclare, SeanceJournaliere,
    SignalementQuestion, StatutFichePdf, StatutSeance,
)
from . import accueil, chrono, instantane, xp
from .classement import classement_hebdo
from .gratuits import themes_gratuits_par_matiere
from .pdf import queue_quiz_fiche_pdf_generation
from .serie import serie_de_jours
from . import textes
from .erreurs import bilan_des_erreurs
from .progression import progression_par_matiere
from .services import apercu_de_demain, libelle_etape
from .services import (
    EPREUVES_MINIMUM_FREQUENCE,
    actualiser_seance_apres_matieres,
    SEUIL_MAITRISE, AucuneQuestionPlusDure, AucuneQuestionPlusFacile, niveaux_avant_apres, cloturer_seance_si_quiz_termine, construire_parcours, enregistrer_resultat_pour_revision,
    generer_session, maitrise_par_theme, plan_du_jour, rattacher_quiz_a_la_seance, resume_parcours, revisions_dues,
    BUDGETS_SEANCE_MINUTES, ajuster_duree_seance, cle_etape, etape_ouverte, marquer_etape_ouverte, definir_objectif_matiere, matieres_pour_objectif, objectif_matiere_actif, retirer_objectif_matiere, exercices_du_theme, prochaine_revision, raisons_de_la_seance,
    perimetre_est_vitrine,
    remplacer_seance,
    score_de_la_seance,
    seance_du_jour,
    seance_supplementaire,
    seances_terminees_cette_semaine, terminer_seance,
)


def _has_active_subscription(user, cursus, profil=None):
    """Même vérification que start_session (voir sa docstring) - revérifiée à chaque
    téléchargement de fiche PDF puisqu'un abonnement peut avoir expiré depuis la fin
    du quiz, même principe que inedit.views.download_sujet_pdf."""
    filtre = {} if profil is None else {"profil": profil}
    return Subscription.objects.filter(user=user, cursus=cursus, expires_at__gt=timezone.now(), **filtre).exists()


# Années d'épreuves listées derrière "tombé dans N des M dernières épreuves" - assez
# pour que le chiffre devienne vérifiable, pas assez pour transformer la carte en
# tableau de bord.
ANNEES_FREQUENCE_MAX = 6


def _tracer_seance_terminee(seance):
    """
    "Séance terminée" est enregistré côté SERVEUR, contrairement aux autres évènements
    du plan qui partent du navigateur - parce que la voie principale n'est pas un clic :
    une séance se clôt toute seule quand son quiz est bouclé (voir
    cloturer_seance_si_quiz_termine). La tracer depuis le frontend raterait justement
    le cas le plus fréquent, et compterait deux fois celles qui passent par les deux
    chemins. Fire-and-forget comme son équivalent frontend : un évènement perdu ne doit
    jamais faire échouer la requête qu'il observe.
    """
    if seance is None:
        return
    _tracer(
        EventName.PLAN_SEANCE_TERMINEE, seance.profil.compte,
        origine=seance.origine, cursus_id=seance.cursus_id,
    )


def _tracer(nom, compte, **properties):
    """Évènement posé côté serveur, jamais au prix de la requête en cours. Le compte
    (User) porte l'évènement, le profil va dans `properties` : AnalyticsEvent n'a pas de
    clé vers Profil."""
    try:
        AnalyticsEvent.objects.create(name=nom, user=compte, properties=properties)
    except Exception:  # noqa: BLE001 - jamais au prix de la requête en cours
        pass


def _get_answer(quiz_question):
    try:
        return quiz_question.answer
    except QuizAnswer.DoesNotExist:
        return None


# "### Exercice 1 (5 points)" ou "### Problème (10 points)" (parfois en gras plutôt
# qu'en titre) - correction-experte transcrit fidèlement l'en-tête de l'épreuve source
# au tout début de enonce_intro_markdown, ou directement dans l'enonce_markdown de la
# première sous-question quand l'exercice n'a pas d'enonce_intro_markdown propre.
# Légitime en lecture d'une épreuve complète (Lesson), mais une question de quiz doit
# se lire seule - jamais retiré des données stockées, seulement de ce payload.
_QUIZ_SECTION_HEADING_RE = re.compile(
    r"^\s*(?:#{1,4}\s*|\*\*\s*)(?:Exercice|Probl[eè]me)\b[^\n]*?(?:\*\*)?\s*\n+",
    re.IGNORECASE,
)
# Consigne d'épreuve papier ("écrivez-la sur votre feuille...") et barème - sans objet
# dans une question de quiz web (pas de copie à rendre, pas de points sur 20).
_QUIZ_EXAM_INSTRUCTION_RE = re.compile(
    r"[,;:]?\s*écrivez-la sur (?:votre feuille|votre copie)[^.]*\.",
    re.IGNORECASE,
)
_QUIZ_BAREME_RE = re.compile(r"\(\s*Bar[eè]me\s*:[^)]*\)", re.IGNORECASE)


def _clean_quiz_markdown(text):
    """Retire le cadre "épreuve papier" (en-tête Exercice/Problème, consigne de
    copie, barème) d'un texte affiché dans le Quiz - voir les regex ci-dessus."""
    if not text:
        return text
    text = _QUIZ_SECTION_HEADING_RE.sub("", text, count=1)
    text = _QUIZ_EXAM_INSTRUCTION_RE.sub("", text)
    text = _QUIZ_BAREME_RE.sub("", text)
    return text.strip()


# Longueur minimale du libellé de compétence avant d'autoriser le rapprochement
# approximatif du niveau 3 : « Fonctions » ou « Suites » matcheraient des dizaines de
# cours sans rapport, alors que « Arithmétique » ou « Équations différentielles »
# désignent bien un chapitre. En dessous, on préfère aucun lien à un lien douteux.
_LIBELLE_MIN = 8

# Seuil du niveau 4 (lignée) de _cours_pour_theme, calé sur les 65 items BEPC restés sans
# lien le 2026-09-30 : à 2 mots, « problème d'âges » tombait sur « Factoriser une
# différence de deux carrés » et « lancer du poids » sur « saut en hauteur ».
_MOTS_COMMUNS_MIN_LIGNEE = 3


def _cours_pour_theme(theme, subject, cursus_ids, texte=""):
    """
    Le Cours publié qui correspond le mieux à un (thème, matière), cherché en quatre
    passes de précision décroissante. La première qui rend un résultat gagne.

    Pourquoi une cascade plutôt qu'un seul appariement par tag : deux vocabulaires de
    tags coexistent dans le catalogue, à deux granularités différentes. correction-experte
    pose des tags de TECHNIQUE sur les cours et les exercices (« algorithme d'Euclide »,
    « pavage »), tandis que le quiz porte des tags de CHAPITRE alignés sur les savoirs
    officiels et suffixés par série pour éviter les collisions entre programmes
    (« Arithmétique (Tle C) »). Les deux ne se recouvrent que par accident : l'égalité
    stricte de tag ne reliait que 108 items sur 336, alors que les cours existaient.

    1. Tag identique - le signal le plus fort, un cours explicitement rattaché à cette
       compétence.
    2. Savoir officiel partagé - le cours et la compétence pointent le même savoir du
       programme, par des tags différents. Sémantiquement aussi sûr que le niveau 1.
    3. Libellé du chapitre retrouvé dans le sous-thème ou le titre du cours, une fois
       retiré le suffixe de série. Approximatif, donc encadré par _LIBELLE_MIN.
    4. Lignée : cours tiré d'un exercice d'une épreuve du cursus dont une question porte
       ce thème, alors que le cours lui-même porte un tag de technique différent (item
       « droite horizontale » -> « L'équation x = k : reconnaître et tracer une droite
       parallèle à l'axe »). Un exercice couvre plusieurs notions, donc retenu seulement
       si son titre partage au moins _MOTS_COMMUNS_MIN_LIGNEE mots avec l'item.

    À chaque niveau, plusieurs cours peuvent convenir (un thème générique comme
    « identité remarquable » en porte des dizaines, de la 3e à la Terminale) : le gagnant
    est celui dont le titre partage le plus de mots avec `texte` (énoncé + corrigé de
    l'item), puis le plus petit id - ordre stable, sans quoi l'élève verrait le lien
    pointer ailleurs d'une session à la suivante. Avant ce départage, le plus petit id
    gagnait seul : un rappel BEPC sur a²-b² pointait vers un cours de Terminale C sur
    le point fixe d'une transformation complexe, porteur du même tag.

    `cursus_ids` : un itérable d'id de Cursus (pas un seul) - un CompetenceItem peut
    couvrir plusieurs cursus (voir CompetenceItem.cursus, M2M), souvent du BEPC au BAC :
    passer de préférence le seul cursus de la session. Un Cours sans cursus n'est retenu
    que si sa lignée le rattache à l'un d'eux (voir q_cours_du_cursus).
    """
    cursus_ids = list(cursus_ids)
    publies = Cours.objects.visibles().filter(subject=subject).filter(q_cours_du_cursus(cursus_ids))

    # (filtre, nombre minimal de mots du titre communs avec `texte`)
    niveaux = [(Q(tags=theme), 0)]
    if theme.savoir_officiel_id:
        niveaux.append((Q(tags__savoir_officiel_id=theme.savoir_officiel_id), 0))
    libelle = theme.name.split("(")[0].strip()
    if len(libelle) >= _LIBELLE_MIN:
        niveaux.append((Q(sous_theme__icontains=libelle) | Q(titre__icontains=libelle), 0))
    niveaux.append((
        Q(rappels_source__exercise__lesson__cursus__in=cursus_ids, rappels_source__exercise__questions__themes=theme),
        _MOTS_COMMUNS_MIN_LIGNEE,
    ))

    mots_texte = _mots_significatifs(texte)
    for niveau, mots_min in niveaux:
        candidats = []
        for cours_id, titre in publies.filter(niveau).values_list("id", "titre").distinct():
            communs = _mots_significatifs(titre) & mots_texte
            if not mots_min or len(communs - _MOTS_CONSIGNE) >= mots_min:
                candidats.append((len(communs), cours_id))
        if candidats:
            _, meilleur_id = min(candidats, key=lambda c: (-c[0], c[1]))
            return Cours.objects.get(pk=meilleur_id)
    return None


_LATEX_RE = re.compile(r"\$\$?[^$]*\$\$?")
_MOT_RE = re.compile(r"[a-z0-9]+")
_MOTS_VIDES = {
    "alors", "ainsi", "avec", "avoir", "bien", "cette", "chaque", "comme", "dans", "donc",
    "dont", "elle", "elles", "entre", "etre", "faire", "leur", "leurs", "meme", "moins",
    "nous", "partir", "plus", "pour", "puis", "quand", "sans", "sont", "sous", "suffit",
    "tous", "tout", "toute", "toutes", "vous",
}
# Mots de consigne, ignorés par le seul seuil du niveau 4 : sans eux, « Déterminer la
# nature exacte d'un quadrilatère » atteignait 3 mots communs avec une question de
# symétrie centrale. Pas retirés de _MOTS_VIDES : ils départagent utilement les niveaux
# 1 à 3 (« Calculer l'aire… » face à « Vérifier la colinéarité… » pour une aire).
_MOTS_CONSIGNE = {"calculer", "determiner", "donner", "exacte", "exactement", "justifier", "montrer"}


def _mots_significatifs(texte):
    """Mots de 4 lettres et plus, sans accents ni formules LaTeX, hors mots vides -
    base du départage par pertinence de _cours_pour_theme."""
    texte = unicodedata.normalize("NFKD", _LATEX_RE.sub(" ", texte or "").lower())
    texte = "".join(ch for ch in texte if not unicodedata.combining(ch))
    return {m for m in _MOT_RE.findall(texte) if len(m) >= 4 and m not in _MOTS_VIDES}


def _texte_item(item):
    return f"{item.enonce_markdown}\n{item.corrige_markdown}"


def _competence_item_corrige(item, cursus_ids=None, corrige=None):
    """
    corrige_markdown d'un CompetenceItem, avec un lien "Voir le cours complet" injecté
    quand un Cours publié couvre déjà sa compétence (voir _cours_pour_theme) - jamais
    généré ou deviné par le skill de génération (concepteur-quiz-competence n'a aucun moyen
    fiable de connaître un slug de Cours au moment de la génération), toujours recalculé à la
    lecture pour rester exact même si le Cours correspondant est publié après coup.
    Même principe que catalog.rendering._clean_exercise_corrige pour Exercise, jamais
    persisté sur item.corrige_markdown lui-même. `cursus_ids` : le cursus de la session
    quand il est connu, à défaut ceux de l'item. `corrige` : le texte figé dans l'instantané
    de la question (voir quiz.instantane), qui prime sur celui de l'item vivant ; seul le
    lien vers le cours reste calculé à la lecture.
    """
    if cursus_ids is None:
        cursus_ids = item.cursus.values_list("id", flat=True)
    base = item.corrige_markdown if corrige is None else corrige
    cours = _cours_pour_theme(item.theme, item.subject, cursus_ids, _texte_item(item))
    if not cours:
        return base
    return annotate_single_cours_link(base, cours.slug)


def _corrige_de_la_question(quiz_question, donnees):
    """Corrigé figé de la question, avec le lien vers le cours quand l'item existe encore."""
    item = quiz_question.competence_item
    if item is None:
        return donnees["corrige_markdown"]
    return _competence_item_corrige(item, [quiz_question.session.cursus_id], corrige=donnees["corrige_markdown"])


def _question_payload(quiz_question):
    """
    Contenu d'une QuizQuestion pour le client. corrige_markdown/reponse_correcte ne
    sont JAMAIS inclus tant que l'élève n'a pas répondu - sans quoi la bonne réponse
    serait consultable via l'onglet réseau du navigateur avant de répondre, ce qui vide
    le test/quiz de tout sens. Révélés uniquement une fois une QuizAnswer enregistrée.

    Deux formes selon la source (voir QuizQuestion.contenu) : un CompetenceItem n'a ni
    numero ni enonce_intro_markdown/lesson d'origine (il n'appartient à aucun Exercise)
    et n'a pas besoin de _clean_quiz_markdown (jamais rédigé avec le cadre "épreuve
    papier" en premier lieu) ; une catalog.Question (historique pré-bascule
    uniquement - generer_session n'en pioche plus) garde le payload d'origine.
    """
    answer = _get_answer(quiz_question)
    gain = getattr(answer, "gain_xp", None)
    # Toujours l'instantané (voir quiz.instantane) : ce que l'élève lit, ce contre quoi sa
    # réponse est jugée et ce que le rejeu rejouera sont une seule et même version.
    donnees = instantane.donnees(quiz_question)

    if donnees["source"] == "competence_item":
        payload = {
            "id": quiz_question.id,
            "ordre": quiz_question.ordre,
            "enonce_markdown": donnees["enonce_markdown"],
            "type_reponse": donnees["type_reponse"],
            "choix": donnees["choix"],
            "theme": donnees["theme"]["name"],
            # Id du thème et code matière : liens "Exercices corrigés sur ce thème" (page
            # /themes-frequents/<id>/exercices, qui attend le code matière) depuis le quiz.
            "theme_id": donnees["theme"]["id"],
            "subject_code": donnees["subject"]["code"],
            "subject_label": donnees["subject"]["label"],
            # « Ajouter à mes notes » depuis la correction : la note se range dans le dossier de cette matière.
            "subject_id": donnees["subject"].get("id"),
            # R19 : la difficulté estimée (pastille) et le coup de pouce, jamais le texte de l'indice avant qu'on le demande.
            "difficulte": donnees.get("difficulte") or None,
            "indice_disponible": bool(instantane.indice_du_corrige(donnees["corrige_markdown"])),
            "indice_vu": quiz_question.indice_vu,
        }
        if answer:
            payload["corrige_markdown"] = _corrige_de_la_question(quiz_question, donnees)
            payload["reponse_correcte"] = donnees["reponse_correcte"]
    else:
        payload = {
            "id": quiz_question.id,
            "ordre": quiz_question.ordre,
            "numero": donnees["numero"],
            "enonce_intro_markdown": _clean_quiz_markdown(donnees["enonce_intro_markdown"]),
            "enonce_markdown": _clean_quiz_markdown(donnees["enonce_markdown"]),
            "type_reponse": donnees["type_reponse"],
            "choix": donnees["choix"],
            # Lien "Voir la leçon d'origine" et matière - une session peut mélanger des
            # questions de plusieurs leçons/matières (mode Pratique libre sans filtre),
            # donc portés par question, pas par session (voir QuizSessionPage.tsx).
            "lesson_id": donnees["lesson_id"],
            "lesson_title": donnees["lesson_title"],
            "subject_label": donnees["subject"]["label"],
        }
        if answer:
            payload["corrige_markdown"] = donnees["corrige_markdown"]
            payload["reponse_correcte"] = donnees["reponse_correcte"]

    if answer:
        payload["reponse"] = {
            "reponse_choisie": answer.reponse_choisie,
            "resultat_declare": answer.resultat_declare,
            "est_correcte": answer.est_correcte,
            # Points gagnés par CETTE réponse (0 si fausse, déjà créditée un autre jour, ou
            # plafonnée) - voir quiz.xp. RelatedObjectDoesNotExist hérite d'AttributeError :
            # getattr avec défaut suffit pour une réponse sans gain.
            "xp_gagne": gain.points if gain else 0,
        }
    # Passée et pas (encore) répondue : le client la saute, l'élève peut y revenir.
    payload["passee"] = bool(quiz_question.passee and not answer)

    return payload


def _cursus_display(cursus):
    return f"{cursus.display_examen()} - Série {cursus.series.code}" if cursus.series else cursus.display_examen()


def _session_payload(session):
    quiz_questions = (
        session.quiz_questions
        .select_related(
            "question__exercise__lesson__subject", "competence_item__theme", "competence_item__subject", "answer",
            "answer__gain_xp",
        )
        .order_by("ordre")
    )
    return {
        "id": session.id,
        "mode": session.mode,
        "cursus": session.cursus_id,
        # Uniforme pour toute la session (generer_session filtre sur un seul cursus),
        # contrairement à la matière qui peut varier d'une question à l'autre - voir
        # _question_payload. Repris tel quel dans _resultat_payload (même origine
        # Parcours) pour que "Quitter le quiz" en cours de session et "Retour au
        # parcours" en fin de session pointent vers la même page.
        "subject": session.subject_id,
        "cursus_display": _cursus_display(session.cursus),
        "started_at": session.started_at,
        "completed_at": session.completed_at,
        "total_questions": quiz_questions.count(),
        "xp_jour": xp.etat_du_jour(session.profil),
        # Chrono facultatif (voir quiz.chrono) : l'échéance absolue vient du serveur.
        **chrono.payload(session),
        "questions": [_question_payload(qq) for qq in quiz_questions],
    }


def _items_rates(session):
    from .services import items_rates

    return items_rates(session)


def _mini_suggeree(session, matiere_ids, user):
    """Une mini-inédite (2 exercices) du même cursus à proposer après un quiz : la marche entre le quiz et l'épreuve entière.
    Réservée aux abonnés du cursus (voir access.has_access_inedite) : None pour qui n'y a pas accès, plutôt qu'un lien vers
    un mur de paiement. Jamais une mini que le profil a déjà commencée."""
    from access.services import has_access_inedite
    from catalog.models import StatutContenu
    from inedit.models import EpreuveInedite

    if not getattr(user, "is_authenticated", False):
        return None
    candidates = (
        EpreuveInedite.objects.filter(statut=StatutContenu.VALIDE, cursus=session.cursus_id, est_mini=True)
        .exclude(tentatives__profil=session.profil)
        .select_related("subject__country")
        .prefetch_related("cursus")
        .order_by("-id")
    )
    epreuve = None
    if matiere_ids:
        epreuve = next((e for e in candidates.filter(subject_id__in=matiere_ids)[:10] if has_access_inedite(user, e, session.profil)), None)
    epreuve = epreuve or next((e for e in candidates[:10] if has_access_inedite(user, e, session.profil)), None)
    if epreuve is None:
        return None
    return {
        "id": epreuve.id,
        "slug": epreuve.slug,
        "titre": epreuve.titre,
        "country": epreuve.subject.country.code.lower(),
        "meme_matiere": bool(matiere_ids) and epreuve.subject_id in matiere_ids,
    }


def _inedite_suggeree(session, matiere_ids):
    """Une épreuve inédite publiée du même cursus pour prolonger un quiz : celle de la matière jouée si elle existe,
    jamais une que le profil a déjà commencée. None quand il n'y en a pas - le bouton disparaît côté interface plutôt
    que de mener à une impasse."""
    from catalog.models import StatutContenu
    from inedit.models import EpreuveInedite

    candidates = (
        EpreuveInedite.objects.filter(statut=StatutContenu.VALIDE, cursus=session.cursus_id, est_mini=False)
        .exclude(tentatives__profil=session.profil)
        .select_related("subject__country")
        .order_by("-est_gratuite", "-id")  # l'offerte d'abord : un non-abonné ne doit pas buter sur un paiement
    )
    epreuve = None
    if matiere_ids:
        epreuve = candidates.filter(subject_id__in=matiere_ids).first()
    epreuve = epreuve or candidates.first()
    if epreuve is None:
        return None
    return {
        "id": epreuve.id,
        "slug": epreuve.slug,
        "titre": epreuve.titre,
        "country": epreuve.subject.country.code.lower(),
        "meme_matiere": bool(matiere_ids) and epreuve.subject_id in matiere_ids,
    }


def _resultat_payload(session, request):
    quiz_questions = (
        session.quiz_questions
        .select_related("answer", "question", "competence_item__theme", "competence_item__subject")
        .prefetch_related("question__themes", "competence_item__cursus")
    )

    repondues = 0
    reussies = 0
    par_theme = {}
    # Meilleure série de bonnes réponses d'affilée DANS ce quiz (jamais une série de
    # jours, voir seances_terminees_cette_semaine).
    serie = meilleure_serie = 0

    for quiz_question in quiz_questions:
        answer = _get_answer(quiz_question)
        if not answer:
            continue
        repondues += 1
        correcte = answer.est_correcte
        if correcte:
            reussies += 1
            serie += 1
            meilleure_serie = max(meilleure_serie, serie)
        else:
            serie = 0
        # CompetenceItem : un seul theme (FK) ; catalog.Question historique : plusieurs
        # (M2M) - voir QuizQuestion.contenu et CompetenceItem.theme.
        if quiz_question.competence_item_id:
            themes = [quiz_question.competence_item.theme]
        elif quiz_question.question_id:
            themes = list(quiz_question.question.themes.all())
        else:
            themes = []  # contenu supprimé depuis : seul l'instantané reste, sans objet Tag à lier
        for theme in themes:
            stats = par_theme.setdefault(
                theme.name,
                {"total": 0, "reussies": 0, "theme": None, "competence_item": None, "item_rate": None, "theme_id": theme.pk},
            )
            stats["total"] += 1
            if correcte:
                stats["reussies"] += 1
            # Retenus pour la suggestion de cours ci-dessous - uniquement depuis un
            # CompetenceItem (thème et matière non ambigus, même restriction que
            # _poids_par_theme/enregistrer_resultat_pour_revision : un catalog.Question
            # historique porte plusieurs thèmes sans qu'on sache lequel a fait échouer,
            # et generer_session n'en tire de toute façon plus depuis la bascule).
            if quiz_question.competence_item_id:
                stats["theme"] = theme
                stats["competence_item"] = quiz_question.competence_item
                # Le cours recommandé doit répondre à ce qui a été RATÉ : sans cette trace, c'était la
                # dernière question du thème qui le décidait, réussie ou non (test élève Tle C 2026-11-07 :
                # « Revoir le cours : équation du second degré à discriminant complexe » alors que cette
                # question-là était juste et que les ratées portaient sur les similitudes).
                if not correcte and stats["item_rate"] is None:
                    stats["item_rate"] = quiz_question.competence_item

    niveaux = niveaux_avant_apres(session)
    par_theme_payload = []
    for nom, s in sorted(par_theme.items()):
        entree = {
            "theme": nom,
            "theme_id": s["theme_id"],
            # Code matière connu seulement via un CompetenceItem (voir plus haut) : sert
            # au lien vers les exercices corrigés du thème, absent sinon.
            "subject_code": s["competence_item"].subject.code if s["competence_item"] else None,
            "total": s["total"],
            "reussies": s["reussies"],
            "cours": None,
        }
        if s["theme_id"] in niveaux:
            entree["niveau_avant"], entree["niveau_apres"] = niveaux[s["theme_id"]]
        # Cours suggéré seulement sous le seuil de maîtrise habituel (même barre que
        # partout ailleurs dans l'app, voir quiz.services.SEUIL_MAITRISE) - jamais sous
        # un thème déjà réussi, qui n'a besoin de rien. La séance de calibrage day-one
        # (5 questions, un seul thème parfois raté une fois) profite ainsi de la même
        # suggestion qu'une séance normale, sans règle spéciale.
        if s["theme"] is not None and 100 * s["reussies"] / s["total"] < SEUIL_MAITRISE:
            item = s["item_rate"] or s["competence_item"]
            cours = _cours_pour_theme(s["theme"], item.subject, [session.cursus_id], _texte_item(item))
            if cours:
                entree["cours"] = CoursSummarySerializer(cours, context={"request": request}).data
        par_theme_payload.append(entree)

    return {
        "id": session.id,
        "cursus": session.cursus_id,
        "subject": session.subject_id,
        "total_questions": quiz_questions.count(),
        "questions_repondues": repondues,
        # Questions passées et jamais répondues : ni points ni échec, mais l'élève sait qu'elles restent à faire.
        "questions_passees": sum(1 for qq in quiz_questions if qq.passee and not _get_answer(qq)),
        "mode": session.mode,
        "nb_ratees": len(_items_rates(session)),
        # Les questions de « Mes erreurs » que ce quiz a corrigées, et ce qu'il reste dans la banque (voir quiz.erreurs).
        "erreurs": bilan_des_erreurs(session),
        "score": reussies,
        "meilleure_serie": meilleure_serie,
        "seances_cette_semaine": seances_terminees_cette_semaine(session.profil, session.cursus),
        "par_theme": par_theme_payload,
        # Ce quiz était l'étape finale d'une séance du jour, et l'a clôturée : la page
        # de résultat le dit et ramène à « Aujourd'hui ». Faux pour un quiz lancé seul.
        "seance_validee": session.seances.filter(statut=StatutSeance.TERMINEE).exists(),
        # Ce que ce quiz a rapporté, et où en est la journée (voir quiz.xp).
        "xp": {"session": xp.bilan_session(session), "jour": xp.etat_du_jour(session.profil)},
        "serie": serie_de_jours(session.profil),
        "classement": classement_hebdo(session.profil, session.cursus),
        "inedite_suggeree": _inedite_suggeree(
            session,
            ({session.subject_id} - {None})
            | {qq.competence_item.subject_id for qq in quiz_questions if qq.competence_item_id},
        ),
        "mini_suggeree": _mini_suggeree(
            session,
            ({session.subject_id} - {None})
            | {qq.competence_item.subject_id for qq in quiz_questions if qq.competence_item_id},
            request.user,
        ),
        **_chrono_resultat(session),
    }


def _chrono_resultat(session):
    """Bloc chrono de la page de résultat : vide sans chrono. Le temps et le record n'existent qu'une fois la
    session terminée ; `neutre_progression` explique pourquoi aucun XP ni aucune maîtrise n'a bougé."""
    if not session.chrono_actif:
        return {"chrono_actif": False}
    resultat = {**chrono.payload(session), "neutre_progression": True}
    if session.completed_at:
        resultat["temps_utilise_secondes"] = chrono.temps_utilise_secondes(session)
        resultat.update(chrono.record(session))
    return resultat


@api_view(["POST"])
def start_session(request):
    """Crée une QuizSession pour l'utilisateur connecté - gating : réservé aux cursus
    pour lesquels un abonnement actif existe, SAUF si le périmètre demandé (theme/
    savoir/subject) est entièrement composé d'items est_vitrine=True (voir
    CompetenceItem.est_vitrine) - même principe que access.services.has_access pour
    Lesson.est_vitrine, mais vérifié ici sur le périmètre exact demandé plutôt que sur
    un objet unique."""
    cursus = get_object_or_404(Cursus.objects.select_related("country"), pk=request.data.get("cursus"))

    if not cursus.country.actif:
        # Un pays désactivé doit être invisible partout, y compris pour démarrer un
        # quiz sur l'un de ses cursus - 404 plutôt que 403 : il n'existe pas, on ne
        # refuse pas juste l'accès (voir catalog.models.VisibleQuerySet).
        return Response({"error": "Ce cursus n'est pas disponible."}, status=404)

    mode = request.data.get("mode") or ModeQuiz.PRATIQUE
    if mode not in ModeQuiz.values:
        return Response({"error": f"mode invalide : {mode!r}. Attendu {ModeQuiz.values}."}, status=400)

    subject = get_object_or_404(Subject, pk=request.data["subject"]) if request.data.get("subject") else None
    theme = get_object_or_404(Tag, pk=request.data["theme"]) if request.data.get("theme") else None
    savoir = get_object_or_404(Savoir, pk=request.data["savoir"]) if request.data.get("savoir") else None

    if not _has_active_subscription(request.user, cursus, profil_actif(request)) and not perimetre_est_vitrine(cursus, subject=subject, theme=theme, savoir=savoir):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)

    try:
        n = int(request.data.get("n") or 10)
    except (TypeError, ValueError):
        n = 10

    # Chrono facultatif (voir quiz.chrono) : valide AVANT de tirer les questions.
    chrono_demande = request.data.get("chrono") in (True, "true", "True", 1, "1")
    temps_additionnel = request.data.get("temps_additionnel") or 0
    try:
        temps_additionnel = int(temps_additionnel)
    except (TypeError, ValueError):
        temps_additionnel = -1
    if temps_additionnel not in chrono.TEMPS_ADDITIONNEL_POSSIBLES:
        return Response(
            {"error": f"temps_additionnel invalide. Attendu {list(chrono.TEMPS_ADDITIONNEL_POSSIBLES)}."}, status=400,
        )
    # Ni sur le test de niveau (il règle le parcours et doit mesurer le niveau, pas la vitesse), ni sur l'étape
    # quiz d'une séance du jour (elle compte pour la série, un chrono neutre contredirait cette promesse).
    chrono_demande = chrono_demande and mode == ModeQuiz.PRATIQUE and not request.data.get("seance")

    profil = profil_actif(request)
    try:
        session = generer_session(
            profil, cursus, mode, subject=subject, theme=theme, savoir=savoir, n=n, plus_dur=bool(request.data.get("plus_dur")),
            plus_facile=bool(request.data.get("plus_facile")),
        )
    except AucuneQuestionPlusDure:
        return Response({"error": textes.texte("quiz.aucune_plus_dure", textes.langue_de(cursus))}, status=404)
    except AucuneQuestionPlusFacile:
        return Response({"error": textes.texte("quiz.aucune_plus_facile", textes.langue_de(cursus))}, status=404)
    except ValueError:
        # Le service lève sa phrase en français ; l'élève la lit dans la langue de son examen (voir quiz.textes).
        return Response({"error": textes.texte("quiz.aucune_question", textes.langue_de(cursus))}, status=404)

    # `seance` n'est qu'un drapeau "je viens du plan du jour" posé par le lien de
    # l'étape quiz : sa valeur n'est pas de confiance (une URL se bricole), donc on ne
    # s'en sert jamais pour DÉSIGNER une séance - rattacher_quiz_a_la_seance ne touche
    # que la séance du jour de ce profil, sur ce cursus.
    if request.data.get("seance"):
        rattacher_quiz_a_la_seance(profil, session)
    if chrono_demande:
        chrono.activer(session, temps_additionnel)

    return Response(_session_payload(session), status=201)


@api_view(["GET"])
def session_detail(request, session_id):
    session = get_object_or_404(QuizSession, pk=session_id, profil=profil_actif(request))
    return Response(_session_payload(session))


@api_view(["GET"])
def reveal_corrige(request, session_id, quiz_question_id):
    """Révèle le corrigé d'une question à la demande de l'élève, sans enregistrer de
    réponse - étape distincte de answer_question pour les questions ouvertes, où
    l'élève doit pouvoir comparer sa propre tentative au corrigé avant de s'auto-évaluer
    (Réussi/Partiel/Échec). Le QCM n'en a pas besoin : la correction y est automatique
    dès la réponse."""
    quiz_question = get_object_or_404(
        QuizQuestion.objects.select_related("question", "competence_item", "session__cursus"),
        pk=quiz_question_id, session_id=session_id, session__profil=profil_actif(request),
    )
    # Un QCM se corrige en répondant : tant qu'il n'a pas de réponse, cette route ne dit rien. Sans ce refus,
    # l'appeler à la main rendait la bonne lettre avant de répondre - donc des points et de la maîtrise sans
    # rien savoir.
    if instantane.type_et_cle(quiz_question)[0] == TypeReponse.QCM and _get_answer(quiz_question) is None:
        return Response(
            {"error": textes.texte("quiz.reponds_d_abord", textes.langue_de(quiz_question.session.cursus)), "code": "reponse_requise"},
            status=409,
        )
    donnees = instantane.donnees(quiz_question)
    corrige_markdown = (
        _corrige_de_la_question(quiz_question, donnees) if donnees["source"] == "competence_item" else donnees["corrige_markdown"]
    )
    return Response({"corrige_markdown": corrige_markdown, "reponse_correcte": donnees["reponse_correcte"]})


@api_view(["GET"])
def indice_question(request, session_id, quiz_question_id):
    """
    Le coup de pouce d'une question (R19) : sa section « Rappel de méthode », rien d'autre. Refusé une fois la réponse donnée
    (le corrigé complet est alors lisible) et quand le corrigé n'a pas de rappel de méthode. La demande est retenue sur la
    question (`indice_vu`) ; elle ne change ni les points ni la maîtrise.
    """
    quiz_question = get_object_or_404(
        QuizQuestion.objects.select_related("competence_item", "question", "session"),
        pk=quiz_question_id, session_id=session_id, session__profil=profil_actif(request),
    )
    if _get_answer(quiz_question):
        return Response({"error": "Cette question a déjà reçu sa réponse."}, status=409)
    indice = instantane.indice_du_corrige(instantane.donnees(quiz_question)["corrige_markdown"])
    if not indice:
        return Response({"error": "Pas de coup de pouce pour cette question."}, status=404)
    if not quiz_question.indice_vu:
        quiz_question.indice_vu = True
        quiz_question.save(update_fields=["indice_vu"])
    return Response({"indice_markdown": indice})


# Plafond de signalements par profil et par jour : un robinet, pas une règle pédagogique (un élève de bonne foi en fait
# quelques-uns).
SIGNALEMENTS_MAX_PAR_JOUR = 20


@api_view(["POST"])
def signaler_question(request, session_id, quiz_question_id):
    """
    « Signaler cette question » (R22) : motif obligatoire, commentaire facultatif de 500 caractères. Renvoyer un signalement
    pour la même question le met à jour. Possible avant comme après la réponse, sur une séance en cours ou terminée, et sans
    effet sur les points ni sur la maîtrise.
    """
    profil = profil_actif(request)
    quiz_question = get_object_or_404(
        QuizQuestion.objects.select_related("competence_item"), pk=quiz_question_id, session_id=session_id, session__profil=profil,
    )
    motif = request.data.get("motif")
    if motif not in MotifSignalement.values:
        return Response({"error": f"motif invalide : {motif!r}. Attendu {MotifSignalement.values}."}, status=400)
    commentaire = str(request.data.get("commentaire") or "").strip()[:500]

    deja = SignalementQuestion.objects.filter(profil=profil, quiz_question=quiz_question).exists()
    aujourdhui = SignalementQuestion.objects.filter(profil=profil, cree_le__date=timezone.localdate()).count()
    if not deja and aujourdhui >= SIGNALEMENTS_MAX_PAR_JOUR:
        return Response({"error": "Trop de signalements aujourd'hui."}, status=429)

    signalement, _ = SignalementQuestion.objects.update_or_create(
        profil=profil, quiz_question=quiz_question,
        defaults={
            "competence_item": quiz_question.competence_item,
            "competence_item_id_garde": quiz_question.competence_item_id,
            "motif": motif,
            "commentaire": commentaire,
        },
    )
    return Response({"id": signalement.id, "motif": signalement.motif, "commentaire": signalement.commentaire}, status=200 if deja else 201)


@api_view(["POST"])
def answer_question(request, session_id, quiz_question_id):
    profil = profil_actif(request)
    quiz_question = get_object_or_404(
        QuizQuestion.objects.select_related(
            "session", "question__exercise__lesson__subject", "competence_item",
        ),
        pk=quiz_question_id, session_id=session_id, session__profil=profil,
    )
    type_reponse = instantane.type_et_cle(quiz_question)[0]

    defaults = {}
    temps = request.data.get("temps_secondes")
    if temps not in (None, ""):
        try:
            defaults["temps_secondes"] = int(temps)
        except (TypeError, ValueError):
            return Response({"error": "temps_secondes doit être un entier."}, status=400)

    if type_reponse == TypeReponse.QCM:
        reponse_choisie = str(request.data.get("reponse_choisie") or "")
        if not reponse_choisie:
            return Response({"error": "reponse_choisie est requis pour une question QCM."}, status=400)
        defaults["reponse_choisie"] = reponse_choisie
    else:
        resultat = request.data.get("resultat_declare")
        if resultat not in ResultatDeclare.values:
            return Response(
                {"error": f"resultat_declare invalide : {resultat!r}. Attendu {ResultatDeclare.values}."}, status=400,
            )
        defaults["resultat_declare"] = resultat

    with transaction.atomic():
        # Verrou sur la session : sérialise cette réponse avec complete_session. Une tentative
        # terminée est un historique immuable - une réponse qui arrive après la clôture (onglet
        # resté ouvert, requête rejouée) est refusée au lieu de réécrire la note.
        session = QuizSession.objects.select_for_update().get(pk=quiz_question.session_id)
        if session.completed_at:
            return Response(
                {"error": textes.texte("quiz.session_terminee", textes.langue_de(session.cursus))}, status=409,
            )
        # Chrono écoulé : fin douce. Les réponses déjà données restent, seule une NOUVELLE réponse est refusée
        # (avec une marge pour une réponse partie dans les temps et arrivée en retard sur un réseau lent).
        if chrono.est_ecoule(session, tolerance=chrono.TOLERANCE_RESEAU_SECONDES):
            return Response(
                {"error": textes.texte("quiz.chrono_ecoule", textes.langue_de(session.cursus)), "chrono_ecoule": True, "code": "chrono_ecoule"},
                status=409,
            )
        # Une question ne se répond qu'une fois : la réponse était réécrite tant que le quiz restait ouvert, donc
        # après avoir vu la correction (l'interface l'empêche, l'appel direct non), et la maîtrise lisait la
        # réponse réécrite. La MÊME réponse renvoyée (requête rejouée sur un réseau lent) est acceptée sans
        # rien refaire ; une réponse différente est refusée.
        existante = QuizAnswer.objects.filter(quiz_question=quiz_question).first()
        if existante is not None:
            champ = "reponse_choisie" if type_reponse == TypeReponse.QCM else "resultat_declare"
            if getattr(existante, champ) != defaults[champ]:
                return Response(
                    {"error": textes.texte("quiz.deja_repondue", textes.langue_de(session.cursus)), "code": "deja_repondue"},
                    status=409,
                )
            rejouee = True
        else:
            answer = QuizAnswer.objects.create(quiz_question=quiz_question, **defaults)
            rejouee = False

    if rejouee:
        payload = _question_payload(quiz_question)
        payload["xp_jour"] = xp.etat_du_jour(profil)
        payload["objectif_atteint_maintenant"] = False
        return Response(payload)

    creee = True

    if quiz_question.competence_item_id:
        item = quiz_question.competence_item
        cursus = quiz_question.session.cursus
        if quiz_question.session.chrono_actif:
            # Session chronométrée : neutre pour la progression, jusqu'aux erreurs (une erreur faite faute de
            # temps ne dit rien du niveau) - voir quiz.chrono. Plus strict que le rejeu, dont l'erreur compte.
            gain = None
        elif quiz_question.session.rejeu_de_id:
            # Rejeu : neutre pour la progression (voir quiz.historique). Les réponses justes ne
            # rapportent ni XP ni palier - l'élève connaît déjà les questions. Une erreur reste un
            # vrai signal de faiblesse : elle (ré)ouvre quand même le suivi du thème.
            if not answer.est_correcte:
                enregistrer_resultat_pour_revision(profil, cursus, item.subject, item.theme, False)
            gain = None
        else:
            # AVANT la mise à jour de l'échéance : elle fait cesser le thème d'être « dû ».
            du_en_revision = xp.theme_du_en_revision(profil, cursus, item.theme)
            enregistrer_resultat_pour_revision(profil, cursus, item.subject, item.theme, answer.est_correcte)
            gain = xp.crediter_reponse(
                profil, quiz_question, answer, premiere_reponse=creee, bonus_revision=du_en_revision,
            )
    else:
        gain = None

    payload = _question_payload(quiz_question)
    jour = xp.etat_du_jour(profil)
    payload["xp_jour"] = jour
    # Cette réponse est celle qui a fait franchir l'objectif : le client en fait une fête,
    # une seule fois (le total du jour avant elle était encore sous l'objectif).
    payload["objectif_atteint_maintenant"] = bool(
        gain and jour["atteint"] and jour["xp"] - gain.points < jour["objectif"],
    )
    return Response(payload)


@api_view(["POST"])
def passer_question(request, session_id, quiz_question_id):
    """
    POST /quiz/sessions/<id>/questions/<id>/passer/ (audit produit 2026-11-13, R22) : l'élève passe cette question. Aucune
    QuizAnswer n'est écrite : ni échec, ni point, ni effet sur la maîtrise, les erreurs ou la série - elle reste simplement à
    faire. Refusée si la question est déjà répondue, la session terminée ou le chrono écoulé.
    """
    profil = profil_actif(request)
    quiz_question = get_object_or_404(
        QuizQuestion.objects.select_related("session", "competence_item", "question"),
        pk=quiz_question_id, session_id=session_id, session__profil=profil,
    )
    with transaction.atomic():
        session = QuizSession.objects.select_for_update().get(pk=quiz_question.session_id)
        if session.completed_at:
            return Response(
                {"error": textes.texte("quiz.session_terminee", textes.langue_de(session.cursus))}, status=409,
            )
        if chrono.est_ecoule(session, tolerance=chrono.TOLERANCE_RESEAU_SECONDES):
            return Response(
                {"error": textes.texte("quiz.chrono_ecoule", textes.langue_de(session.cursus)), "chrono_ecoule": True, "code": "chrono_ecoule"},
                status=409,
            )
        if _get_answer(quiz_question):
            return Response({"error": textes.texte("quiz.deja_repondue", textes.langue_de(session.cursus))}, status=409)
        if not quiz_question.passee:
            quiz_question.passee = True
            quiz_question.save(update_fields=["passee"])
    return Response(_question_payload(quiz_question))


@api_view(["POST"])
def complete_session(request, session_id):
    get_object_or_404(QuizSession, pk=session_id, profil=profil_actif(request))
    with transaction.atomic():
        # Verrou de ligne : deux clôtures simultanées (double clic, requête rejouée) ne passent
        # pas toutes deux le test `completed_at` - une seule clôture, une seule séance validée.
        session = QuizSession.objects.select_for_update().get(pk=session_id)
        cloture_ici = not session.completed_at
        if cloture_ici:
            session.completed_at = timezone.now()
            session.save(update_fields=["completed_at"])
    # Un quiz sans aucune réponse (tout passé, ou clos sans y toucher) n'a rien fait faire : il ne valide pas la
    # séance du jour. La règle ne couvrait que « tout passé » ; clore un quiz intact validait la séance.
    rien_fait = not session.quiz_questions.filter(answer__isnull=False).exists()
    if cloture_ici and not rien_fait:
        # Le quiz est toujours la dernière étape d'une séance : le boucler, c'est
        # avoir fait la séance. Sous le `if` : une session rouverte plus tard ne doit
        # pas reclôturer quoi que ce soit.
        _tracer_seance_terminee(cloturer_seance_si_quiz_termine(session))
    return Response(_resultat_payload(session, request))


def _fiche_pdf_payload(session):
    return {
        "statut": session.fiche_pdf_statut,
        "sujet_pdf_disponible": bool(session.sujet_pdf),
        "corrige_pdf_disponible": bool(session.corrige_pdf),
    }


@api_view(["GET", "POST"])
def quiz_fiche_pdf(request, session_id):
    """
    Statut des deux PDF (Fiche = énoncés seuls, Correction = énoncés+corrigé) d'une
    QuizSession - réservée aux abonnés actifs sur le cursus de la session, revérifié à
    CHAQUE appel (l'abonnement peut avoir expiré depuis, voir _has_active_subscription).
    Disponible dès le début de la session, pas seulement une fois terminée : le tirage
    des QuizQuestion est figé à la création (voir QuizQuestion, "jamais modifiée après
    création"), donc le contenu des deux PDF ne dépend pas de l'avancement de l'élève -
    rien n'empêche de les vouloir imprimer avant même d'avoir répondu à la première
    question. POST déclenche la génération des deux en arrière-plan (no-op si déjà en
    cours ou déjà prête - le contenu ne change jamais après le tirage initial, jamais
    besoin de régénérer) ; GET sert au poll pendant qu'ils se génèrent hors ligne (voir
    quiz.pdf, jamais dans le thread de cette requête). Même couple GET/POST que
    fiches.views.create_fiche + fiche_detail, fusionné ici en une seule vue car les deux
    portent sur la même ressource (LA paire de PDF de CETTE session, pas une collection).
    """
    session = get_object_or_404(QuizSession, pk=session_id, profil=profil_actif(request))
    if not _has_active_subscription(request.user, session.cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)

    if request.method == "POST" and session.fiche_pdf_statut not in (StatutFichePdf.EN_COURS, StatutFichePdf.PRETE):
        session.fiche_pdf_statut = StatutFichePdf.EN_COURS
        session.save(update_fields=["fiche_pdf_statut"])
        queue_quiz_fiche_pdf_generation(session.id)

    return Response(_fiche_pdf_payload(session))


@api_view(["GET"])
@throttle_classes([quota.QuotaThrottle])
def download_quiz_sujet_pdf(request, session_id):
    session = get_object_or_404(QuizSession, pk=session_id, profil=profil_actif(request))
    if not _has_active_subscription(request.user, session.cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)
    if not session.sujet_pdf:
        return Response({"error": "PDF pas encore généré."}, status=404)
    return quota.livrer_pdf(
        request, f"quiz:{session.pk}:sujet", lambda: session.sujet_pdf.open("rb"),
        as_attachment=False, filename=f"quiz-{session.pk}-fiche.pdf",
    )


@api_view(["GET"])
@throttle_classes([quota.QuotaThrottle])
def download_quiz_corrige_pdf(request, session_id):
    session = get_object_or_404(QuizSession, pk=session_id, profil=profil_actif(request))
    if not _has_active_subscription(request.user, session.cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)
    if not session.corrige_pdf:
        return Response({"error": "PDF pas encore généré."}, status=404)
    return quota.livrer_pdf(
        request, f"quiz:{session.pk}:corrige", lambda: session.corrige_pdf.open("rb"),
        as_attachment=False, filename=f"quiz-{session.pk}-correction.pdf",
    )


@api_view(["GET"])
def list_revisions_dues(request):
    """
    File "à réviser aujourd'hui" (voir quiz.services.revisions_dues) : un thème par
    ligne, avec de quoi le reprendre tout de suite - un raccourci vers un quiz ciblé sur
    ce seul thème (même cursus/matière, voir startQuizSession côté frontend) et les
    cours déjà publiés qui le couvrent, s'il y en a.
    """
    today = timezone.localdate()
    payload = []
    for schedule in revisions_dues(profil_actif(request)):
        cours_qs = (
            Cours.objects.visibles()
            .filter(subject=schedule.subject, tags=schedule.theme)
            .filter(q_cours_du_cursus([schedule.cursus_id]))
            .distinct()
        )
        payload.append({
            "id": schedule.id,
            "theme": schedule.theme.name,
            "theme_id": schedule.theme_id,
            "subject_id": schedule.subject_id,
            "subject_label": schedule.subject.label,
            "cursus": schedule.cursus_id,
            "cursus_display": _cursus_display(schedule.cursus),
            "jours_retard": (today - schedule.due_at).days,
            "cours": CoursSummarySerializer(cours_qs, many=True, context={"request": request}).data,
        })
    return Response(payload)


@api_view(["GET"])
def list_quiz_subjects(request):
    """
    Matières ayant au moins un CompetenceItem VALIDE pour le cursus donné - seule liste
    que QuizStartPage doit proposer : lister toutes les matières du pays (comme
    catalog.SubjectListView) laisserait choisir une matière sans aucune banque de quiz
    générée pour ce cursus, et generer_session échouerait (ValueError "Aucune question
    disponible") une fois le quiz lancé plutôt que de le signaler avant.

    Aucune vérification d'abonnement ici (comme le reste de cette vue avant elle) :
    affichée à un utilisateur connecté sans abonnement actif sur ce cursus pour montrer
    la structure réelle avant le mur payant (voir SubjectWithQuizCountSerializer et
    project_gating_non_abonne_quiz_parcours) - seul le lancement d'une session
    (start_session) reste gated par _has_active_subscription (sauf périmètre vitrine,
    voir perimetre_est_vitrine).
    """
    cursus = get_object_or_404(Cursus, pk=request.GET["cursus"])
    subjects = list(
        Subject.objects.filter(competence_items__statut=StatutContenu.VALIDE, competence_items__cursus=cursus)
        # Pas une matière que l'examen a remplacée (la Physique-Chimie, voir quiz.matieres.MATIERES_REMPLACEES) :
        # ses quiz restent accessibles par thème, depuis la recherche.
        .exclude(pk__in=matieres_remplacees(cursus))
        .annotate(
            nb_questions=Count(
                "competence_items",
                filter=Q(competence_items__statut=StatutContenu.VALIDE, competence_items__cursus=cursus),
                distinct=True,
            ),
        )
        .select_related("country")
        .distinct()
        .order_by("label"),
    )
    # « Voir seulement mes matières » : les matières de l'inscription (voir quiz.matieres).
    if (visibles := sujets_a_afficher(profil_actif(request), cursus.id)) is not None:
        subjects = [s for s in subjects if s.id in visibles]

    # Thème vitrine de chaque matière (voir CompetenceItem.est_vitrine), pour que le
    # frontend puisse proposer un essai gratuit en entier plutôt qu'un simple "abonne-
    # toi" - un attribut Python posé après coup (pas une annotation SQL, la relation
    # theme_id n'a pas d'agrégat naturel). Un seul par matière, le plus fréquent aux épreuves du
    # cursus, et seulement s'il est ENTIÈREMENT gratuit (sinon start_session le refuserait) : voir
    # quiz.gratuits.themes_gratuits_par_matiere, partagé avec l'essai sans compte.
    vitrine_par_matiere = {g["subject"]: g["theme"] for g in themes_gratuits_par_matiere([cursus.id])}
    # Ce que CE profil a déjà fait : « 12 vues sur 30 » dans le tour en cours, et les tours terminés (voir
    # quiz.progression). Zéro pour un profil sans historique.
    progression = progression_par_matiere(profil_actif(request), cursus)
    for s in subjects:
        s.vitrine_theme_id = vitrine_par_matiere.get(s.id)
        s.nb_vues = progression.get(s.id, {}).get("vues", 0)
        s.nb_tours = progression.get(s.id, {}).get("tours", 0)

    return Response(SubjectWithQuizCountSerializer(subjects, many=True, context={"request": request}).data)


@api_view(["GET"])
def maitrise(request):
    """
    Vue d'ensemble de la maîtrise par thème (voir quiz.services.maitrise_par_theme) -
    alimente le tableau "Ma maîtrise" de la page Compte. `cursus` optionnel : sans lui,
    l'historique complet de l'utilisateur tous cursus confondus.
    """
    cursus = get_object_or_404(Cursus, pk=request.GET["cursus"]) if request.GET.get("cursus") else None
    return Response(maitrise_par_theme(profil_actif(request), cursus=cursus))


@api_view(["GET"])
def parcours(request):
    """
    Vue séquencée du programme officiel pour un cursus/matière donnés (voir
    quiz.services.construire_parcours) - alimente la page /parcours. `cursus` et
    `subject` sont tous deux requis : contrairement à `maitrise`/`revisions`, la
    page qui consomme cet endpoint affiche un seul programme à la fois, jamais un
    historique agrégé tous cursus/matières confondus.
    """
    cursus = get_object_or_404(Cursus, pk=request.GET["cursus"])
    subject = get_object_or_404(Subject, pk=request.GET["subject"])
    return Response(construire_parcours(profil_actif(request), cursus, subject))


@api_view(["GET"])
def parcours_resume(request):
    """
    Tableau de bord "toutes tes matières" (voir quiz.services.resume_parcours) : une
    ligne par matière ayant un programme officiel pour ce cursus, réduite à un
    histogramme de statuts par savoir. Point d'entrée au-dessus de `parcours`
    (détail séquencé d'une seule matière).
    """
    cursus = get_object_or_404(Cursus, pk=request.GET["cursus"])
    return Response(resume_parcours(profil_actif(request), cursus))


def _etape_verrouillee(etape, langue=textes.FR):
    """
    Ce qui reste d'une étape quand l'abonnement n'est pas actif : son type et sa durée,
    jamais ce qui identifie le contenu précis (slug, exercice, année de l'épreuve
    source) - le frontend affiche donc "Ton parcours" au complet, chaque étape à sa
    place, mais aucune n'ouvre quoi que ce soit. Le libellé d'un exercice porte
    d'ordinaire l'épreuve source ("Exercice 2 - BAC C Maths 2022") ; verrouillé, il ne
    doit pas en dire plus que "Un exercice tombé à l'examen" ne le fait déjà pour le
    thème entier.
    """
    type_ = etape.get("type")
    return {"type": type_, "libelle": libelle_etape(etape, langue, verrouillee=True), "duree_min": etape.get("duree_min")}


def _serialiser_seance(seance, verrouillee):
    """
    Une séance verrouillée expose TOUT sauf de quoi ouvrir le contenu : la matière, le
    thème, sa fréquence à l'examen, la durée, le nombre d'étapes, et jusqu'à la
    structure même du parcours (voir _etape_verrouillee) - un exercice y garde son
    type et sa durée, jamais l'épreuve source qui le identifierait. Le paywall tombe
    sur le bouton, jamais sur l'information - c'est le seul endroit de l'app où la
    valeur se démontre au lieu de s'affirmer, et cacher le thème reviendrait à
    demander à un visiteur de payer pour savoir ce qu'il achète.
    """
    # Les textes que le serveur écrit suivent la langue du cursus visé (voir quiz.textes) : le GCE est en anglais.
    langue = textes.langue_de(seance.cursus)
    return {
        "id": seance.id,
        "origine": seance.origine,
        "origine_display": textes.origine(seance.origine, langue),
        "subject": SubjectSerializer(seance.subject).data if seance.subject else None,
        "theme": {"id": seance.theme_id, "name": seance.theme.name} if seance.theme else None,
        "savoir": {"id": seance.savoir_id, "intitule": seance.savoir.intitule} if seance.savoir else None,
        "duree_estimee_min": seance.duree_estimee_min,
        # Le temps que l'élève s'est donné, et les choix possibles - c'est un plafond,
        # la durée réelle ci-dessus peut être inférieure.
        "budget_minutes": seance.budget_minutes,
        "budgets_possibles": list(BUDGETS_SEANCE_MINUTES),
        "nb_etapes": len(seance.etapes),
        "etapes": [_etape_verrouillee(etape, langue) for etape in seance.etapes] if verrouillee else [
            {
                **etape, "libelle": libelle_etape(etape, langue),
                "cle": cle_etape(etape), "ouverte": etape_ouverte(seance, etape),
            }
            for etape in seance.etapes
        ],
        "frequence": _frequence_du_theme(seance),
        # Pourquoi cette séance-là : des faits déjà en base, jamais une reformulation
        # de l'intention (voir raisons_de_la_seance). C'est ce qui distingue une
        # recommandation crédible d'une recommandation à croire sur parole.
        "raisons": raisons_de_la_seance(seance),
        # Échéance de révision de ce thème, quand il y en a une - le chiffre existait
        # déjà (paliers Leitner) et n'était jamais montré.
        "prochaine_revision": prochaine_revision(seance),
        # Profondeur disponible derrière l'étape d'entraînement : la séance n'en propose
        # qu'un ou deux par budget de temps, pas par manque de contenu.
        "exercices_total": exercices_du_theme(seance.cursus, seance.subject, seance.theme),
        "statut": seance.statut,
        # "4/5" en fin de séance - None quand il n'y a rien à noter (pas d'étape quiz,
        # ou quiz pas terminé), jamais un 0/0 qui se lirait comme un échec.
        "score": score_de_la_seance(seance),
        "verrouillee": verrouillee,
    }


def _frequence_du_theme(seance):
    """
    "Tombé dans 8 des 10 dernières épreuves" - le seul chiffre que personne d'autre ne
    peut afficher, et la meilleure raison de faire CETTE séance plutôt qu'une autre.

    Compté sur les épreuves OFFICIELLES du (cursus, matière) uniquement : un examen
    blanc reste utile à pratiquer mais ne dit rien de ce qui tombe vraiment, et c'est
    bien une promesse sur le vrai examen qu'on fait ici. Renvoie None dès qu'un des
    éléments manque plutôt qu'un 0 sur 0, qui se lirait comme "ne tombe jamais".
    """
    if seance.theme_id is None or seance.subject_id is None:
        return None
    lessons = Lesson.objects.filter(
        statut=StatutContenu.VALIDE, subject_id=seance.subject_id,
        cursus=seance.cursus_id, origine=Origine.OFFICIEL,
    ).distinct()
    total = lessons.count()
    # « Tombé dans 1 épreuves sur 1 » n'apprend rien et se lit comme une statistique : sous le seuil, on se tait.
    if total < EPREUVES_MINIMUM_FREQUENCE:
        return None
    concernees = lessons.filter(exercises__questions__themes__id=seance.theme_id).distinct().order_by("-year")
    occurrences = concernees.count()
    if not occurrences:
        return None
    return {
        "occurrences": occurrences,
        "epreuves_total": total,
        # Les années réellement concernées, les plus récentes d'abord. "Tombé dans 11
        # des 21 dernières épreuves" est une affirmation que l'élève doit pouvoir
        # vérifier : sans la liste, c'est un chiffre à croire sur parole. Plafonnée -
        # la promesse est de rendre le chiffre concret, pas de dérouler un historique.
        "annees": [annee for annee in concernees.values_list("year", flat=True)[:ANNEES_FREQUENCE_MAX] if annee],
    }


@api_view(["GET"])
def plan_du_jour_view(request):
    """
    Une seule requête pour tout l'écran d'accueil d'un élève : son compte à rebours et
    sa séance du jour, avec un `etat` que le frontend affiche tel quel sans
    réimplémenter la moindre règle métier.

    `etat` :
      - `cursus_inconnu` : rien n'est déclaré, il n'y a pas de plan à faire ;
      - `examen_passe` : la date est dépassée et la session suivante pas encore saisie ;
      - `rien_a_proposer` : cursus sans contenu exploitable (filet, jamais nominal) ;
      - `deja_fait_aujourdhui` : la séance du jour est terminée ;
      - `plan_pret` : il y a quelque chose à faire maintenant.
    """
    user = request.user
    cursus = user.cursus_prepare
    if cursus is None or not cursus.country.actif:
        return Response({"etat": "cursus_inconnu", "cursus": None, "compte_a_rebours": None, "seance": None})

    compte = ExamSession.compte_a_rebours_pour(cursus)
    if compte is not None and compte["jours_restants"] < 0:
        # La session est passée et la suivante n'est pas saisie : proposer une séance
        # "jusqu'à l'examen" vers une date révolue n'aurait aucun sens.
        return Response({
            "etat": "examen_passe",
            "cursus": CursusSerializer(cursus).data,
            "compte_a_rebours": compte,
            "seance": None,
        })

    profil = profil_actif(request)
    return Response(_charge_utile_plan(profil, cursus, plan_du_jour(profil, cursus), compte))


def _serialiser_objectif(objectif):
    if objectif is None:
        return None
    return {
        "subject": objectif.subject_id,
        "label": objectif.subject.label,
        "jusqu_au": objectif.jusqu_au.isoformat(),
    }


def _charge_utile_plan(profil, cursus, seance, compte):
    """
    Réponse commune à plan_du_jour_view et continuer_view : les deux rendent le même
    écran, et le frontend remplace simplement sa donnée par celle qu'on lui renvoie -
    deux charges utiles distinctes finiraient par diverger sur un champ.
    """
    base = {
        "cursus": CursusSerializer(cursus).data,
        "compte_a_rebours": compte,
        "seances_cette_semaine": seances_terminees_cette_semaine(profil, cursus),
        "serie": serie_de_jours(profil),
        "xp": xp.etat_du_jour(profil),
        "objectif_matiere": _serialiser_objectif(objectif_matiere_actif(profil, cursus)),
        "matieres_objectif": [{"id": m.id, "label": m.label} for m in matieres_pour_objectif(cursus, profil)],
    }
    if seance is None:
        return {**base, "etat": "rien_a_proposer", "seance": None}

    verrouillee = not _has_active_subscription(profil.compte, cursus, profil)
    etat = "deja_fait_aujourdhui" if seance.statut == StatutSeance.TERMINEE else "plan_pret"
    charge = {**base, "etat": etat, "seance": _serialiser_seance(seance, verrouillee)}
    if etat == "deja_fait_aujourdhui":
        # Séance faite : ce qui attend l'élève demain, pour qu'il ait une raison précise de revenir.
        charge["demain"] = apercu_de_demain(profil, cursus)
    return charge


@api_view(["GET"])
def accueil_view(request):
    """
    L'accueil d'un abonné en une seule requête - voir quiz.accueil pour le pourquoi.

    Enregistre le passage (VisiteAccueil) : un GET avec un effet de bord, assumé - la
    visite EST l'évènement qu'on mesure, et "depuis la dernière fois" n'a de sens que
    si quelqu'un note la dernière fois. Au retour après une longue absence (voir
    ABSENCE_RETOUR_JOURS), la séance du jour est raccourcie une fois, au début de la
    visite seulement : jamais par-dessus une durée que l'élève aurait choisie ensuite.
    """
    user = request.user
    cursus = user.cursus_prepare
    if cursus is None or not cursus.country.actif:
        return Response({
            "plan": {"etat": "cursus_inconnu", "cursus": None, "compte_a_rebours": None, "seance": None},
            "phase": "normal", "absence_jours": 0, "premiers_pas": True, "nouvelle_visite": False,
            "phrase_coach": "", "depuis": None, "trajectoire": None, "resume": [], "preparation": None,
            "revisions": [], "lecture": None, "simulation_suggeree": None, "bilan_semaine": None,
            "erreurs_total": 0, "reprises": None,
        })

    profil = profil_actif(request)
    compte = ExamSession.compte_a_rebours_pour(cursus)
    visite, nouvelle = accueil.enregistrer_visite(profil)
    absence = accueil.absence_jours(visite)
    if nouvelle:
        _tracer(EventName.APP_OUVERTE, user, profil_id=profil.id, cursus_id=cursus.id)
    phase = accueil.phase_examen(compte)

    if phase == "apres":
        plan = {
            "etat": "examen_passe",
            "cursus": CursusSerializer(cursus).data,
            "compte_a_rebours": compte,
            "seance": None,
        }
    else:
        seance = plan_du_jour(profil, cursus)
        if (
            nouvelle and absence >= accueil.ABSENCE_RETOUR_JOURS and seance is not None
            and seance.statut == StatutSeance.PROPOSEE and not seance.etapes_ouvertes
        ):
            seance = ajuster_duree_seance(profil, cursus, accueil.BUDGET_RETOUR_MINUTES) or seance
        plan = _charge_utile_plan(profil, cursus, seance, compte)

    resume = resume_parcours(profil, cursus)
    debutant = accueil.premiers_pas(profil, cursus)
    today = timezone.localdate()
    revisions = [
        {
            "id": schedule.id,
            "theme": schedule.theme.name,
            "theme_id": schedule.theme_id,
            "subject_id": schedule.subject_id,
            "subject_label": schedule.subject.label,
            "cursus": schedule.cursus_id,
            "jours_retard": (today - schedule.due_at).days,
        }
        for schedule in revisions_dues(profil, cursus)[: accueil.REVISIONS_ACCUEIL_MAX]
    ]
    from .bilan import bilan_de_periode
    from .erreurs import compter_erreurs

    return Response({
        "plan": plan,
        "phase": phase,
        "absence_jours": absence,
        "premiers_pas": debutant,
        "nouvelle_visite": nouvelle,
        "phrase_coach": accueil.phrase_coach(
            plan, phase, absence, premiers_pas_eleve=debutant, langue=textes.langue_de(cursus),
        ),
        "depuis": None if debutant else accueil.delta_depuis(profil, cursus, visite),
        "trajectoire": None if debutant else accueil.trajectoire(profil, cursus, resume, compte),
        "resume": resume,
        "preparation": accueil.preparation(resume),
        "revisions": revisions,
        "lecture": accueil.lecture_a_reprendre(profil, cursus),
        "simulation_suggeree": accueil.simulation_suggeree(profil, cursus, phase),
        "bilan_semaine": bilan_de_periode(profil, cursus, jours=7),
        # Les questions ratées et pas encore réussies (voir quiz.erreurs) : l'accueil en fait une ligne
        # « Refaire mes N erreurs », sans requête de plus.
        "erreurs_total": compter_erreurs(profil, cursus),
        "reprises": _reprises(request.user, profil, cursus),
    })


def _reprises(user, profil, cursus):
    """
    Ce que l'accueil propose de reprendre ou de faire en plus de la séance : quiz commencés, cartes à revoir, défi de
    la semaine, épreuves inédites entamées ou à finir de noter.

    Chaque entrée a exactement la forme de la route qui la servait seule (/quiz/en-cours/, /quiz/cartes/dues/,
    /inedit/defi-semaine/, /inedit/mes-tentatives/) : le frontend la dépose dans le cache de cette route, et le bloc
    correspondant s'affiche sans requête. Avant, ces quatre blocs arrivaient un à un après la séance ; la carte « Quiz
    en cours », placée au-dessus d'elle, faisait descendre le bouton « Commencer » de 128 px sous le doigt de l'élève
    (audit de l'accueil abonné, 2026-11-16).
    """
    from inedit import defi
    from inedit.views import tentatives_inedites

    from . import cartes
    from .historique import quiz_en_cours

    from access.etude import notes_a_revoir, resume_des_notes

    total, liste = cartes.cartes_dues(profil)
    return {
        "quiz_en_cours": quiz_en_cours(profil, user),
        "cartes_dues": {"total": total, "cartes": liste},
        # Seulement le nombre : la ligne « notes à réviser » de l'accueil n'en montre pas le contenu.
        "notes_a_revoir": {"total": notes_a_revoir(profil, limite=1)[0]},
        # Le bloc « Mes notes » de l'accueil : le nombre de notes et la dernière, sans requête de plus côté client.
        "notes": resume_des_notes(profil),
        "defi": defi.etat_du_defi(profil, cursus),
        "tentatives": tentatives_inedites(profil, cursus),
    }


@api_view(["POST"])
def terminer_seance_view(request):
    """
    Marque la séance du jour comme faite. Réservé à l'abonné actif, comme le contenu
    qu'elle enchaîne : sans cela un visiteur verrouillé pourrait "terminer" une séance
    qu'il n'a pas pu ouvrir, et fausser le seul chiffre qui dira si ce plan marche.
    """
    cursus = request.user.cursus_prepare
    if cursus is None:
        return Response({"error": "Aucun cursus déclaré."}, status=400)
    if not _has_active_subscription(request.user, cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)

    profil = profil_actif(request)
    seance = seance_du_jour(profil, cursus)
    if seance is None:
        return Response({"error": "Aucune séance aujourd'hui."}, status=404)

    # « J'ai fini » ne vaut que pour une séance SANS quiz (un cours, un exercice : rien ne dit quand on a fini de
    # lire). Avec un quiz, c'est le quiz bouclé qui clôt la séance (voir cloturer_seance_si_quiz_termine) :
    # l'interface ne montre pas le bouton, mais l'appel direct validait la journée, ses points et la série,
    # sans une seule question.
    if seance.statut != StatutSeance.TERMINEE and any(etape.get("type") == "quiz" for etape in seance.etapes):
        return Response(
            {"error": textes.texte("quiz.seance_quiz_requis", textes.langue_de(cursus)), "code": "quiz_requis"},
            status=409,
        )

    # Uniquement si elle ne l'était pas déjà : reconfirmer une séance close (double
    # clic, onglet resté ouvert) ne doit pas la compter une seconde fois.
    if seance.statut != StatutSeance.TERMINEE:
        terminer_seance(seance)
        _tracer_seance_terminee(seance)
    return Response({
        "statut": seance.statut,
        "seances_cette_semaine": seances_terminees_cette_semaine(profil, cursus),
        "serie": serie_de_jours(profil),
        "xp": xp.etat_du_jour(profil),
    })


@api_view(["POST"])
def continuer_view(request):
    """
    "J'ai fini ma séance et je veux continuer" : propose une séance de PLUS plutôt que
    de renvoyer vers un catalogue (voir quiz.services.seance_supplementaire).

    POST et non GET : l'appel CRÉE une séance. C'est aussi pourquoi il faut un clic -
    une séance supplémentaire fabriquée à la simple lecture de la page détruirait
    l'état "séance faite", qui est la récompense de la journée.

    Réservé à l'abonné actif, comme le contenu qu'elle enchaîne.
    """
    cursus = request.user.cursus_prepare
    if cursus is None:
        return Response({"error": "Aucun cursus déclaré."}, status=400)
    if not _has_active_subscription(request.user, cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)

    profil = profil_actif(request)
    seance = seance_supplementaire(profil, cursus)
    compte = ExamSession.compte_a_rebours_pour(cursus)
    return Response(_charge_utile_plan(profil, cursus, seance, compte))


@api_view(["GET", "POST"])
def objectif_xp_view(request):
    """
    GET : où en est le profil aujourd'hui (XP, objectif, atteint). POST {objectif} : change son
    rythme quotidien (30, 50 ou 80 points, voir quiz.xp). Pas réservé au mode parent : c'est
    l'élève qui se fixe son propre rythme, y compris sur une session enfant.
    """
    profil = profil_actif(request)
    if request.method == "GET":
        return Response(xp.etat_du_jour(profil))
    try:
        valeur = int(request.data.get("objectif"))
        etat = xp.definir_objectif(profil, valeur)
    except (TypeError, ValueError):
        return Response({"error": f"objectif invalide. Attendu {list(xp.OBJECTIFS_POSSIBLES)}."}, status=400)
    _tracer(EventName.OBJECTIF_XP_CHOISI, request.user, profil_id=profil.id, objectif=valeur)
    return Response(etat)


@api_view(["GET", "PUT"])
def reglage_chrono_view(request):
    """
    Le réglage de chrono du profil (voir quiz.chrono). GET : la préférence « Quiz chronométrés » (cochée
    d'emblée au lancement d'un quiz, le choix se refait à chaque quiz) et de quoi estimer la durée côté
    client. PUT {quiz_chronometres: bool} : la change. Un réglage d'étude que l'élève fait lui-même, comme
    l'objectif quotidien : pas réservé au mode parent.
    """
    profil = profil_actif(request)
    if request.method == "PUT":
        valeur = request.data.get("quiz_chronometres")
        if not isinstance(valeur, bool):
            return Response({"error": "« quiz_chronometres » doit être un booléen."}, status=400)
        if profil.quiz_chronometres != valeur:
            profil.quiz_chronometres = valeur
            profil.save(update_fields=["quiz_chronometres"])
    return Response({
        "quiz_chronometres": profil.quiz_chronometres,
        "temps_additionnel_possibles": list(chrono.TEMPS_ADDITIONNEL_POSSIBLES),
        "secondes_par_qcm": chrono.SECONDES_PAR_QCM,
        "secondes_par_question_ouverte": chrono.SECONDES_PAR_QUESTION_OUVERTE,
    })


def _cible_matieres(request):
    """
    (profil, cursus) sur lesquels porte /quiz/matieres/, ou une Response d'erreur.

    Par défaut : le profil actif et l'examen du compte. `?profil=<id>&cursus=<id>` (ou les mêmes clés dans le corps)
    visent un profil précis du compte sur l'un de SES examens abonnés - c'est ce qui permet de choisir ou de corriger
    les matières de chaque enfant depuis « Mes accès », quel que soit le profil actif. Réservé au compte lui-même :
    une session enfant (limitée à son profil) ne touche jamais à un autre profil.
    """
    def entier(cle):
        brut = request.query_params.get(cle) or request.data.get(cle)
        return int(brut) if str(brut or "").isdigit() else None

    actif = profil_actif(request)
    profil_id, cursus_id = entier("profil"), entier("cursus")
    profil = actif
    if profil_id is not None and profil_id != actif.id:
        if session_restreinte(request):
            return Response({"error": "Cette action est réservée au parent.", "code": "session_restreinte"}, status=403)
        profil = request.user.profils.filter(pk=profil_id).first()
        if profil is None:
            return Response({"error": "Profil introuvable."}, status=404)
    if cursus_id is None:
        if profil.id != actif.id:
            return Response({"error": "« cursus » est requis pour un autre profil."}, status=400)
        cursus = request.user.cursus_prepare
        if cursus is None:
            return Response({"error": "Aucun cursus déclaré."}, status=400)
        return profil, cursus
    # Un examen que ce profil a réellement (ou a eu) en abonnement : jamais un cursus quelconque du catalogue.
    abonnement = (
        Subscription.objects.filter(user=request.user, profil=profil, cursus_id=cursus_id)
        .select_related("cursus__country", "cursus__series").first()
    )
    if abonnement is None:
        return Response({"error": "Ce profil n'a pas d'abonnement sur ce cursus."}, status=400)
    return profil, abonnement.cursus


@api_view(["GET", "PUT"])
def matieres_view(request):
    """
    Les matières que passe un profil (voir quiz.matieres) : GET renvoie le choix et les matières
    qu'on peut déclarer sur son cursus ; PUT {"matieres": [ids]} remplace le choix (liste vide = toutes
    les matières du cursus, le cas normal hors GCE). Par défaut le profil actif ; `profil` + `cursus` visent
    un autre profil du compte (voir _cible_matieres). Pas réservé au mode parent : c'est un réglage
    d'étude, comme l'objectif quotidien, que l'élève fait lui-même - y compris sur une session enfant.
    """
    cible = _cible_matieres(request)
    if isinstance(cible, Response):
        return cible
    profil, cursus = cible
    disponibles = matieres_disponibles(cursus)
    ids_disponibles = {m.id for m in disponibles}
    # Au GCE (branche générale) : toutes les matières du Board à ce niveau, couvertes ou non (voir quiz.matieres).
    officielles = matieres_officielles(cursus)
    # Ce qu'on peut déclarer : une matière du Board, ou une matière qui a du contenu sur ce cursus.
    ids_autorises = ids_disponibles | {m.id for m in officielles}

    if request.method == "PUT":
        # Deux réglages indépendants, l'un ou l'autre (ou les deux) par appel : la DONNÉE (« matieres », ce que
        # l'élève passe) et la PRÉFÉRENCE d'affichage (« seulement_mes_matieres », voir Profil).
        if "matieres" not in request.data and "seulement_mes_matieres" not in request.data:
            return Response({"error": "Rien à modifier : « matieres » ou « seulement_mes_matieres »."}, status=400)
        seulement = request.data.get("seulement_mes_matieres")
        if "seulement_mes_matieres" in request.data and not isinstance(seulement, bool):
            return Response({"error": "« seulement_mes_matieres » doit être un booléen."}, status=400)
        if "matieres" in request.data:
            ids = request.data.get("matieres")
            if not isinstance(ids, list) or any(isinstance(i, bool) or not isinstance(i, int) for i in ids):
                return Response({"error": "« matieres » doit être une liste d'identifiants."}, status=400)
            if set(ids) - ids_autorises:
                return Response({"error": "Une de ces matières n'est pas disponible pour ce cursus."}, status=400)
            # Remplace le choix de CE cursus seulement : celui d'un autre examen déjà préparé reste intact.
            profil.matieres_passees.remove(*ids_autorises)
            profil.matieres_passees.add(*ids)
        if "seulement_mes_matieres" in request.data and profil.voir_seulement_mes_matieres != seulement:
            profil.voir_seulement_mes_matieres = seulement
            profil.save(update_fields=["voir_seulement_mes_matieres"])
        # La séance du jour, construite avant ce choix, peut porter sur une matière qu'il vient d'écarter.
        actualiser_seance_apres_matieres(profil, cursus)

    choisies = set(profil.matieres_passees.values_list("id", flat=True)) & ids_autorises
    regles = regles_inscription(cursus)
    codes_obligatoires = set(regles["obligatoires"]) if regles else set()
    sujets_choisis = list({m.id: m for m in (*officielles, *disponibles) if m.id in choisies}.values())
    affichees = sujets_effectifs(profil, cursus)
    return Response({
        "choisies": sorted(choisies),
        # Préférence d'affichage du profil (voir Profil.voir_seulement_mes_matieres).
        "seulement_mes_matieres": profil.voir_seulement_mes_matieres,
        # Les listes sont-elles réellement réduites ? Non si l'interrupteur est éteint, rien de choisi, ou un choix
        # sans contenu sur cet examen (voir sujets_a_afficher) : le bandeau du frontend ne doit pas promettre un filtre
        # qui n'agit pas.
        "affichage_restreint": affichees is not None,
        "nb_affichees": len(affichees or ()),
        "disponibles": [{"id": m.id, "code": m.code, "label": m.label} for m in disponibles],
        # BEPC, Probatoire, BAC : la série fixe l'essentiel, l'écran part de tout coché et l'élève retire ce qu'il
        # ne passe pas. GCE : rien de coché, il compose son inscription (voir quiz.matieres.serie_fixe).
        "serie_fixe": serie_fixe(cursus),
        # Règles d'inscription du Board (None hors GCE général) et les matières du Board à ce niveau : `couverte`
        # = EduKora a du contenu dessus ; `obligatoire` = exigée à l'inscription ; `code_officiel` = code du jury.
        "regles": None if regles is None else {
            "minimum": regles["minimum"], "maximum": regles["maximum"],
            "obligatoires": list(regles["obligatoires"]), "derniere": regles["derniere"],
        },
        "officielles": [
            {
                "id": m.id, "code": m.code, "label": m.label, "code_officiel": m.codes_officiels.get(cursus.examen),
                "couverte": m.id in ids_disponibles, "obligatoire": m.code in codes_obligatoires,
            }
            for m in officielles
        ],
        # Écarts du choix enregistré aux règles : jamais un refus, de quoi prévenir l'élève seulement.
        "avertissements": avertissements_inscription(cursus, sujets_choisis),
    })


@api_view(["POST", "DELETE"])
def objectif_matiere_view(request):
    """
    "Cette semaine, je me concentre sur <matière>" (POST {subject}) ou retour à la
    sélection automatique (DELETE) - voir quiz.models.ObjectifMatiere pour pourquoi le
    choix est limité dans le temps.

    Renvoie la charge utile habituelle du plan, que le frontend substitue à la sienne.
    Réservé à l'abonné actif, comme le plan lui-même.
    """
    cursus = request.user.cursus_prepare
    if cursus is None:
        return Response({"error": "Aucun cursus déclaré."}, status=400)
    if not _has_active_subscription(request.user, cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)

    profil = profil_actif(request)
    if request.method == "DELETE":
        retirer_objectif_matiere(profil, cursus)
    else:
        subject = get_object_or_404(Subject, pk=request.data.get("subject"))
        if definir_objectif_matiere(profil, cursus, subject) is None:
            return Response({"error": "Cette matière n'a pas encore de quiz pour ton examen."}, status=400)

    compte = ExamSession.compte_a_rebours_pour(cursus)
    return Response(_charge_utile_plan(profil, cursus, plan_du_jour(profil, cursus), compte))


@api_view(["POST"])
def autre_chose_view(request):
    """
    "Ce n'est pas ce que je veux réviser" : remplace la séance du jour par une autre
    (voir quiz.services.remplacer_seance), au lieu de renvoyer vers le catalogue.

    Renvoie la charge utile habituelle du plan - avec l'état "rien_a_proposer" quand
    il n'y a plus d'alternative ou que l'élève a atteint REFUS_MAX_PAR_JOUR, cas où le
    frontend lui rend la main sur le catalogue.
    """
    cursus = request.user.cursus_prepare
    if cursus is None:
        return Response({"error": "Aucun cursus déclaré."}, status=400)
    if not _has_active_subscription(request.user, cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)

    profil = profil_actif(request)
    seance = remplacer_seance(profil, cursus)
    compte = ExamSession.compte_a_rebours_pour(cursus)
    return Response(_charge_utile_plan(profil, cursus, seance, compte))


@api_view(["POST"])
def etape_ouverte_view(request):
    """
    L'élève vient d'ouvrir une étape (cours, exercice) de sa séance : on le retient
    pour cocher l'étape et proposer « Reprendre la séance » à son retour.

    Sans effet sur le statut de la séance - une ouverture ne prouve pas qu'on a lu.
    Même garde que le reste du plan : cursus déclaré, abonnement actif.
    """
    cursus = request.user.cursus_prepare
    if cursus is None:
        return Response({"error": "Aucun cursus déclaré."}, status=400)
    if not _has_active_subscription(request.user, cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)

    seance = marquer_etape_ouverte(profil_actif(request), cursus, str(request.data.get("cle") or ""))
    if seance is None:
        return Response({"error": "Étape inconnue pour la séance du jour."}, status=404)
    return Response({"etapes_ouvertes": seance.etapes_ouvertes})


@api_view(["POST"])
def duree_seance_view(request):
    """
    "Combien de temps as-tu ?" - recompose la séance du jour pour la durée demandée
    (voir quiz.services.ajuster_duree_seance), sans changer de thème.

    POST : l'appel réécrit la séance. Réservé à l'abonné actif, comme le contenu
    qu'elle enchaîne.
    """
    cursus = request.user.cursus_prepare
    if cursus is None:
        return Response({"error": "Aucun cursus déclaré."}, status=400)
    if not _has_active_subscription(request.user, cursus, profil_actif(request)):
        return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)

    try:
        minutes = int(request.data.get("minutes"))
    except (TypeError, ValueError):
        return Response({"error": "minutes doit être un entier."}, status=400)

    profil = profil_actif(request)
    seance = ajuster_duree_seance(profil, cursus, minutes, choisi=True)
    compte = ExamSession.compte_a_rebours_pour(cursus)
    return Response(_charge_utile_plan(profil, cursus, seance, compte))


@api_view(["GET"])
def bilan_periode_view(request):
    """
    Bilan des 30 derniers jours de l'abonnement (voir quiz.bilan.bilan_de_periode).

    `?cursus=` optionnel : par défaut le cursus préparé. Lecture de SA propre activité,
    donc aussi disponible après expiration - c'est justement là qu'il sert à décider de
    se réabonner. 404 quand l'élève n'a jamais été abonné à ce cursus.
    """
    from .bilan import bilan_de_periode

    if request.GET.get("cursus"):
        cursus = get_object_or_404(Cursus, pk=request.GET["cursus"])
    else:
        cursus = request.user.cursus_prepare
        if cursus is None:
            return Response({"error": "Aucun cursus déclaré."}, status=400)
    # Deux fenêtres seulement : la semaine (accueil) et le mois (renouvellement). Toute
    # autre valeur retombe sur le mois plutôt que d'ouvrir un calcul arbitrairement long.
    jours = 7 if request.GET.get("jours") == "7" else 30
    bilan = bilan_de_periode(profil_actif(request), cursus, jours=jours)
    if bilan is None:
        return Response({"error": "Aucun abonnement pour ce cursus."}, status=404)
    return Response(bilan)


@api_view(["GET"])
def priorites_view(request):
    """
    Où concentrer son temps pour cet examen (voir quiz.priorites.priorites_examen) :
    restitution du diagnostic d'accueil, mais valable à tout moment. `?cursus=` optionnel,
    par défaut le cursus préparé. Réservé à qui a (ou a eu) un abonnement à ce cursus.
    """
    from .priorites import priorites_examen

    if request.GET.get("cursus"):
        cursus = get_object_or_404(Cursus, pk=request.GET["cursus"])
    else:
        cursus = request.user.cursus_prepare
        if cursus is None:
            return Response({"error": "Aucun cursus déclaré."}, status=400)
    profil = profil_actif(request)
    if not Subscription.objects.filter(profil=profil, cursus=cursus).exists():
        return Response({"error": "Aucun abonnement pour ce cursus."}, status=404)
    return Response(priorites_examen(profil, cursus))


@api_view(["POST"])
def refaire_ratees_view(request, session_id):
    """
    Nouvelle session limitée aux questions ratées de celle-ci (voir
    quiz.services.session_des_ratees) - le bouton "Refaire celles que j'ai ratées" de la
    page de résultat. Même règle d'accès que start_session : abonnement actif sur le
    cursus, revérifié à chaque appel, SAUF si les questions à refaire sont toutes du quiz
    gratuit (est_vitrine) - le bouton est affiché après un quiz gratuit, il ne doit pas
    se heurter à un 403 (même exception que le rejeu, voir quiz.historique).
    """
    from .services import items_rates, session_des_ratees

    profil = profil_actif(request)
    session = get_object_or_404(QuizSession.objects.select_related("cursus"), pk=session_id, profil=profil)
    if not _has_active_subscription(request.user, session.cursus, profil_actif(request)):
        ratees = items_rates(session)
        # Rien de raté : on laisse session_des_ratees répondre « rien à refaire » (400), plutôt qu'un faux « abonnement requis ».
        if ratees and not all(item.est_vitrine for item in ratees):
            return Response({"error": "Ce quiz est réservé aux abonnés de cet examen."}, status=403)
    try:
        refaite = session_des_ratees(profil, session)
    except ValueError as exc:
        return Response({"error": str(exc)}, status=400)
    return Response(_session_payload(refaite), status=201)


@api_view(["GET"])
def cartes_du_cours_view(request, slug):
    """GET /quiz/cartes/cours/<slug>/ : les cartes (règle, erreurs classiques) d'un cours et l'état de révision de chacune."""
    from catalog.models import Cours

    from . import cartes

    cours = get_object_or_404(Cours.objects.visibles(), slug=slug)
    return Response({
        "cours": {"slug": cours.slug, "titre": cours.titre},
        "cartes": cartes.cartes_avec_etat(profil_actif(request), cours),
    })


@api_view(["POST"])
def noter_carte(request, slug, cle):
    """POST /quiz/cartes/cours/<slug>/<cle>/ {savais: bool} : enregistre la revue et renvoie la prochaine échéance."""
    from catalog.models import Cours

    from . import cartes

    savais = request.data.get("savais")
    if not isinstance(savais, bool):
        return Response({"error": "« savais » doit être vrai ou faux."}, status=400)
    cours = get_object_or_404(Cours.objects.visibles(), slug=slug)
    profil = profil_actif(request)
    attendue = cartes.est_attendue(profil, cours, cle)
    revue = cartes.noter(profil, cours, cle, savais)
    if revue is None:
        return Response({"error": "Carte inconnue."}, status=404)
    payload = {"cle": cle, "palier": revue.palier, "due_at": revue.due_at.isoformat(), "xp_gagne": 0}
    # Revenir sur une carte à son échéance rapporte un point, sue ou non ; une revue anticipée, rien (voir quiz.xp.XP_CARTE).
    gain = xp.crediter_carte(profil, cours.pk, cle) if attendue else None
    if gain:
        payload["xp_gagne"] = gain.points
        payload["xp_jour"] = xp.etat_du_jour(profil)
    return Response(payload)


@api_view(["GET"])
def cartes_dues_view(request):
    """GET /quiz/cartes/dues/ : les cartes à revoir aujourd'hui (20 au plus, la plus en retard d'abord) et leur total."""
    from . import cartes

    total, liste = cartes.cartes_dues(profil_actif(request))
    return Response({"total": total, "cartes": liste})


@api_view(["GET"])
def cartes_paquets_view(request):
    """GET /quiz/cartes/paquets/ : « Mes cartes » - un paquet par cours dont l'élève a déjà revu une carte."""
    from . import cartes

    return Response({"paquets": cartes.paquets_de_l_eleve(profil_actif(request))})


@api_view(["GET"])
def note_estimee_view(request):
    """
    GET /quiz/note-estimee/ : le bulletin prévisionnel (voir quiz.note_estimee). Invisible tant que NOTE_ESTIMEE_ACTIVE est faux,
    sauf pour le personnel qui relit la méthode : `{"actif": false}` n'est pas une erreur, la page n'affiche simplement rien.
    """
    from django.conf import settings

    from .note_estimee import note_estimee

    if not (settings.NOTE_ESTIMEE_ACTIVE or request.user.is_staff):
        return Response({"actif": False})
    cursus = request.user.cursus_prepare
    if cursus is None:
        return Response({"actif": False})
    profil = profil_actif(request)
    if not Subscription.objects.filter(profil=profil, cursus=cursus).exists():
        return Response({"actif": False})
    return Response({"actif": True, "relecture": not settings.NOTE_ESTIMEE_ACTIVE, **note_estimee(profil, cursus)})

