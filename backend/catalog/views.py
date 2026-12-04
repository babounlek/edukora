import random
import re

from django.db.models import Case, Count, Exists, IntegerField, Min, OuterRef, Q, Subquery, When
from django.db.models.functions import Coalesce
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from access.models import ExerciceFait, LectureProgress
from access.services import (
    bulk_active_inedite_cursus_ids,
    bulk_active_subscription_cursus_ids,
    bulk_read_ids,
    has_access,
    has_access_jusqua_examen,
)
from inedit.models import EpreuveInedite
from quiz.matieres import sujets_a_afficher
from quiz.models import CompetenceItem
from quiz.progression import maitrise_des_themes, progression_par_theme
from recherche import intention as comprendre
from recherche import texte as texte_recherche
from users.profils import profil_actif

from .inedit_bridge import (
    bulk_exercises_counts,
    bulk_mes_tentatives,
    build_inedit_queryset,
    epreuve_inedite_catalogue_payload,
)
from .models import (
    Cours,
    Country,
    Cursus,
    Examen,
    ExamSession,
    Exercise,
    FrequenceCours,
    Langue,
    Lesson,
    LessonType,
    Origine,
    Question,
    StatutContenu,
    Subject,
    SUBJECT_FAMILIES,
    Tag,
    Temoignage,
    TypeReponse,
    langue_examen,
    q_cours_du_cursus,
)
from . import pages_examen
from .recherche_titre import motif_sans_accent
from .rendering import exercise_questions_breakdown
from .serializers import (
    bulk_cours_est_vitrine,
    bulk_lesson_exercises_counts,
    CoursSerializer,
    CountrySerializer,
    CursusSerializer,
    LessonListeSerializer,
    LessonSerializer,
    SubjectListSerializer,
    TemoignageSerializer,
)


# ?ordering=popular (voir LessonListView ci-dessous) : nombre minimum de lecteurs
# distincts (access.LectureProgress) avant qu'une Lesson entre dans le classement
# "populaire" - sans ce seuil, 1-2 lectures de test suffiraient à qualifier un
# contenu comme "populaire", un signal statistiquement creux et trompeur pour un
# visiteur. Tant qu'aucune Lesson ne l'atteint, ?ordering=popular renvoie une liste
# vide plutôt qu'un classement arbitraire - le rail correspondant côté frontend
# disparaît alors silencieusement (même patron que "Corrigés gratuits"). Réutilisé
# tel quel côté EpreuveInedite (voir build_inedit_queryset) - un seuil unique, jamais
# deux constantes qui pourraient diverger.
MIN_POPULAR_READERS = 3

# Rang de tri par niveau d'examen (BEPC avant Probatoire avant BAC), pour le tri par
# défaut du catalogue - décision utilisateur du 2026-09-05, revient sur le "décision
# produit : inchangé" plus bas : un catalogue sans filtre mélangeait jusqu'ici tous les
# niveaux d'examen dans le même ordre alphabétique de titre, ce qui n'aidait personne à
# s'y retrouver sans re-filtrer soi-même. CAP est l'équivalent technique du BEPC (voir
# Examen.CAP), donc même rang. AUTRE (devoir surveillé/autre) reste en dernier.
EXAMEN_RANG = {
    Examen.BEPC: 0,
    Examen.CAP: 0,
    Examen.PROBATOIRE: 1,
    Examen.GCE_OL: 1,
    Examen.BAC: 2,
    Examen.GCE_AL: 2,
    Examen.AUTRE: 3,
}
EXAMEN_RANG_INCONNU = 3


def _examen_rangs_par_lesson(lesson_ids):
    """Rang d'examen le plus bas (voir EXAMEN_RANG) par Lesson, pour les `lesson_ids`
    donnés - une seule requête agrégée (GROUP BY), volontairement séparée du queryset
    déjà filtré de LessonListView.get_queryset() : Lesson.cursus est un M2M, enchaîner
    ce Min() sur le même queryset que des filtres actifs (cursus__id, country...)
    risquerait de réutiliser leurs jointures et de fausser le résultat. Une épreuve
    commune à plusieurs séries d'un même examen (ex. BAC C/E) ne varie jamais en
    pratique sur ce premier niveau - le cas où elle varierait resterait cohérent : elle
    prend alors le rang de son cursus le plus junior (Min), jamais scindée en deux
    lignes."""
    if not lesson_ids:
        return {}
    rows = (
        Lesson.objects.filter(id__in=lesson_ids)
        .values("id")
        .annotate(
            examen_rang=Min(
                Case(
                    *[When(cursus__examen=code, then=rang) for code, rang in EXAMEN_RANG.items()],
                    default=EXAMEN_RANG_INCONNU,
                    output_field=IntegerField(),
                ),
            ),
        )
    )
    return {row["id"]: row["examen_rang"] for row in rows}


def _merge_sort_key(ordering):
    """Clé de tri pour la liste fusionnée Lesson + EpreuveInedite (voir
    LessonListView.list) - remplace les .order_by() de get_queryset(), impossibles une
    fois les deux querysets combinés en liste Python. Opère sur les valeurs BRUTES
    (year/title/created_at/popularity/examen_rang) capturées avant sérialisation,
    jamais sur le dict déjà sérialisé : created_at y devient une chaîne ISO (DRF
    DateTimeField), pas un datetime - comparer les objets source évite cette ambiguïté
    de format. Une EpreuveInedite (year=None) est toujours reléguée en fin de tri
    "year"/défaut - décision produit actée : le tri par défaut reste par année
    d'examen, les inédites restent découvrables via le filtre origine=INEDITE et le
    rail "Derniers ajouts"."""
    if ordering == "year":
        return lambda e: ((1, 0) if e["year"] is None else (0, e["year"]), e["title"])
    if ordering == "recent":
        return lambda e: -e["created_at"].timestamp()
    if ordering == "popular":
        def key(e):
            year_key = (1, 0) if e["year"] is None else (0, -e["year"])
            return (-(e["popularity"] or 0), year_key)
        return key
    # défaut = Lesson.Meta.ordering (["-year", "title"]), désormais groupé par niveau
    # d'examen d'abord (voir EXAMEN_RANG ci-dessus) : la préséance "année récente
    # d'abord" ne joue plus qu'À L'INTÉRIEUR d'un même niveau, pas across niveaux -
    # sinon un BAC 2026 repasserait toujours avant un BEPC 2025, contraire à l'objectif.
    return lambda e: (
        (1, e["examen_rang"], 0) if e["year"] is None else (0, e["examen_rang"], -e["year"]),
        e["title"],
    )


def _filtre_texte_epreuve(search):
    """
    Une phrase cherchée telle quelle : titre, contenu compilé, thèmes et mots-clés - pas seulement
    le titre, pour qu'une recherche par notion ("discriminant") trouve les corrigés qui la traitent
    même si elle n'apparaît pas dans le titre.

    EXISTS() (sous-requête corrélée), jamais un JOIN, pour themes/mots_cles_recherche : joindre CES
    DEUX relations M2M en même temps dans un seul filtre multiplie chaque Lesson par (nb thèmes ×
    nb mots-clés) avant même d'évaluer le WHERE - jusqu'à ~2800 lignes fantômes pour une seule
    épreuve sur ce corpus, avec le test sur content_markdown (gros TEXT) alors réévalué une fois
    par ligne fantôme au lieu d'une fois par épreuve. Mesuré en conditions réelles : recherche
    "2022" sur ~225 épreuves passée de 107s (JOIN+DISTINCT, 217 082 lignes intermédiaires) à
    quelques millisecondes.

    Chaque bras est une sous-requête NON corrélée (pk__in), évaluée une seule fois et dans sa
    propre requête (aucun JOIN croisé, donc pas de lignes fantômes) : un Exists() corrélé dans un
    OR interdit le BitmapOr sur les index trigramme de Lesson.Meta.indexes (title,
    content_markdown) et force un balayage séquentiel du texte (~0,7 s au lieu de quelques ms).
    """
    texte_match = Lesson.objects.filter(
        Q(title__icontains=search) | Q(content_markdown__icontains=search),
    ).values("pk")
    # Titre sans accents (« mathematique » trouve « Mathématiques »), évalué À PART (4 ms, une liste d'ids) :
    # une expression régulière dans le même OR que l'icontains, même en sous-requête, dégrade le plan
    # (recherche « pythagore » mesurée à 0,88 s au lieu de 0,05 s).
    titre_sans_accent = list(
        Lesson.objects.filter(title__iregex=motif_sans_accent(search)).values_list("pk", flat=True)[:2000],
    )
    theme_match = Lesson.objects.filter(themes__name__icontains=search).values("pk")
    keyword_match = Lesson.objects.filter(mots_cles_recherche__name__icontains=search).values("pk")
    return Q(pk__in=texte_match) | Q(pk__in=titre_sans_accent) | Q(pk__in=theme_match) | Q(pk__in=keyword_match)


def _recherche_comprise(qs, search, params):
    """
    La recherche du catalogue lue comme le fait la recherche générale (recherche.intention) : « maths 2025 »,
    « littérature 2025 », « bac d physique » désignent une matière, une année, un examen - et non une phrase à
    trouver telle quelle dans un corrigé, qui ne donnait rien (passes élève BEPC et Probatoire A du 2026-12-04).
    Renvoie `qs` filtré sur ce qui a été compris, plus le reste de la phrase cherché comme avant ; None quand rien
    n'est compris, la phrase est alors cherchée telle quelle.
    """
    pays = Country.objects.filter(code__iexact=params.get("country") or "cm").first()
    if pays is None:
        return None
    langue = params.get("langue") if params.get("langue") in (Langue.FR, Langue.EN) else None
    racine = texte_recherche.racine_en if langue == Langue.EN else texte_recherche.racine
    jetons = list(dict.fromkeys(racine(j) for j in texte_recherche.jetons(search[:200])))
    intention = comprendre.analyser(jetons, pays, langue=langue)
    if not (intention.filtres() or intention.mots_type):
        return None

    if intention.annees:
        qs = qs.filter(year__in=intention.annees)
    if intention.matiere_codes:
        qs = qs.filter(subject__code__in=intention.matiere_codes)
    if intention.cursus_ids:
        qs = qs.filter(cursus__id__in=intention.cursus_ids)

    # Le reste de la phrase, avec les mots de l'élève (accents compris) : un mot est retiré quand tous ses jetons
    # ont été compris comme matière, année, examen ou type ; les petits mots (« de », « la ») qui se retrouvent en
    # bord de phrase tombent avec eux.
    restants = set(intention.restants)
    mots = []
    for mot in search.split():
        siens = [racine(j) for j in texte_recherche.jetons(mot)]
        if siens and not any(j in restants for j in siens):
            continue
        mots.append((mot, bool(siens)))
    while mots and not mots[0][1]:
        mots.pop(0)
    while mots and not mots[-1][1]:
        mots.pop()
    reste = " ".join(mot for mot, _ in mots).strip(" ,;:.")
    return qs.filter(_filtre_texte_epreuve(reste)) if reste else qs


class LessonListView(generics.ListAPIView):
    serializer_class = LessonListeSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        qs = (
            Lesson.objects.visibles()
            .select_related("subject__country")
            .prefetch_related("cursus__series", "cursus__country", "themes")
        )

        params = self.request.query_params
        if subject := params.get("subject"):
            qs = qs.filter(subject__code=subject)
        if discipline := params.get("discipline"):
            # "Contient cette discipline" plutôt qu'une correspondance exacte : Physique
            # inclut aussi les épreuves classées Physique-Chimie (voir SUBJECT_FAMILIES),
            # contrairement à ?subject= qui reste une correspondance stricte - ?subject=
            # PHYSIQUE exclut volontairement Physique-Chimie. Une discipline hors famille
            # (ex. Maths) se comporte comme ?subject= (famille réduite à elle-même).
            discipline_code = discipline.upper()
            family = {discipline_code, SUBJECT_FAMILIES.get(discipline_code, discipline_code)}
            qs = qs.filter(subject__code__in=family)
        if cursus_id := params.get("cursus"):
            qs = qs.filter(cursus__id=cursus_id)
        else:
            qs = qs.filter(**_filtre_langue(self.request, "subject__langue"))
        if (visibles := _matieres_visibles(self.request)) is not None:
            qs = qs.filter(subject_id__in=visibles)
        if country := params.get("country"):
            qs = qs.filter(cursus__country__code__iexact=country)
        if lesson_type := params.get("lesson_type"):
            qs = qs.filter(lesson_type=lesson_type)
        if origine := params.get("origine"):
            qs = qs.filter(origine=origine)
        if params.get("mini") == "true":
            # Mini-inédites : n'existent que côté EpreuveInedite (voir build_inedit_queryset), jamais en classique.
            qs = qs.none()
        if nature := params.get("nature"):
            qs = qs.filter(nature_epreuve=nature.upper())
        if partie_francais := params.get("partie_francais"):
            qs = qs.filter(partie_epreuve_francais=partie_francais.upper())
        if params.get("est_vitrine") == "true":
            # Sert le CTA "Essayer un corrigé gratuit" du hero (CataloguePage) : trouver
            # un corrigé en accès libre pour ce pays sans avoir à connaître son slug à
            # l'avance côté frontend.
            qs = qs.filter(est_vitrine=True)
        if params.get("exclude_read") == "true" and self.request.user.is_authenticated:
            # Anonyme : pas de LectureProgress à exclure, donc no-op naturel - on ne
            # teste explicitement is_authenticated que pour éviter un filtre sur
            # lectures__profil=None (ne correspond à aucune ligne, mais ambigu).
            qs = qs.exclude(lectures__profil=profil_actif(self.request))
        if params.get("ordering") == "year":
            # Whitelist explicite plutôt qu'un order_by(params["ordering"]) direct :
            # n'expose que ce que le catalogue propose réellement (années croissantes),
            # jamais un champ arbitraire choisi par le client. -year (défaut, plus
            # récent d'abord) vient déjà de Lesson.Meta.ordering, pas besoin d'un cas ici.
            qs = qs.order_by("year", "title")
        elif params.get("ordering") == "recent":
            # Distinct de -year (Meta.ordering par défaut) : l'année de l'épreuve n'a
            # aucun rapport avec la date à laquelle son corrigé a été ajouté à la
            # plateforme (voir l'audit UX, rail "Derniers ajouts") - un vieux sujet tout
            # juste corrigé doit pouvoir apparaître comme un ajout récent.
            qs = qs.order_by("-created_at")
        elif params.get("ordering") == "popular":
            # Nombre de lecteurs distincts, jamais exposé tel quel au frontend (voir
            # LessonSerializer.Meta.fields, qui ne l'inclut pas) - sert uniquement à
            # trier/filtrer ici, jamais affiché comme "N élèves l'ont lu" (même
            # principe que PlatformStatsView : pas de métrique d'engagement par
            # utilisateur rendue publique). Anonyme non compté : LectureProgress
            # n'existe que pour un utilisateur authentifié (voir access.views.read_lesson).
            qs = (
                qs.annotate(_lectures_count=Count("lectures", distinct=True))
                .filter(_lectures_count__gte=MIN_POPULAR_READERS)
                .order_by("-_lectures_count", "-year")
            )
        if search := params.get("search"):
            # D'abord ce que la phrase désigne (« maths 2025 » : la matière et l'année, voir _recherche_comprise) ;
            # si cette lecture ne donne rien, la phrase entière est cherchée telle quelle, comme avant.
            comprise = _recherche_comprise(qs, search, params)
            qs = comprise if comprise is not None and comprise.exists() else qs.filter(_filtre_texte_epreuve(search))
        if theme := params.get("theme"):
            # Lien "s'entraîner sur ce thème" depuis le classement des thèmes fréquents
            # (voir ThemesFrequentsView) - correspondance exacte sur Question.themes
            # (pas Lesson.themes/mots_cles_recherche, moins précis) : même patron EXISTS()
            # corrélé que ?search= ci-dessus, pour la même raison (éviter le JOIN M2M qui
            # multiplie chaque Lesson par son nombre de Question taguées).
            theme_question_match = Question.objects.filter(exercise__lesson=OuterRef("pk"), themes__name=theme)
            qs = qs.filter(Exists(theme_question_match))

        return qs.distinct()

    def list(self, request, *args, **kwargs):
        """Fusionne Lesson (classique) et EpreuveInedite dans une seule liste
        paginée/triée - voir l'audit "Fusion du catalogue". get_queryset() ci-dessus
        reste inchangé (toujours filtré/annoté côté SQL) ; le côté EpreuveInedite est
        construit en miroir par build_inedit_queryset.

        Le tri à cheval sur deux tables reste impossible à exprimer en un seul
        ORDER BY (voir _merge_sort_key) - mais SEULES des clés de tri légères
        (id/year/title/created_at/popularité, via .values()) sont matérialisées pour
        calculer cet ordre sur l'ENSEMBLE filtré : ni select_related/prefetch_related,
        ni sérialisation (get_exercises_count, get_related_cours, CountrySerializer
        imbriqué...) n'y sont payés. La pagination tranche ensuite ces clés, et seule la
        page obtenue (24 items par défaut) déclenche le fetch complet + la
        sérialisation coûteuse - jamais l'ensemble filtré. Avant ce correctif, un
        catalogue sans filtre (543 items) coûtait jusqu'à 9000 requêtes SQL et ~40s
        pour une seule page, la pagination étant appliquée en tout dernier sur la liste
        déjà entièrement sérialisée (voir l'audit perf "catalogue lent")."""
        ordering = request.query_params.get("ordering")
        context = {
            **self.get_serializer_context(),
            # Calculés une fois pour toute la page (Lesson ET les Cours imbriqués via
            # related_cours) plutôt qu'un aller en base par objet pour tout utilisateur
            # connecté - voir _HasAccessMixin.get_has_access/get_is_read côté
            # catalog.serializers. set() immédiat pour un visiteur anonyme (voir
            # access.services.bulk_*), donc aucun coût ajouté hors connexion.
            "active_subscription_cursus_ids": bulk_active_subscription_cursus_ids(request.user, profil_actif(request)),
            "read_lesson_ids": bulk_read_ids(profil_actif(request), field="lesson"),
            "read_cours_ids": bulk_read_ids(profil_actif(request), field="cours"),
        }

        lesson_qs = self.get_queryset()
        inedit_qs = build_inedit_queryset(request.query_params, min_popular_readers=MIN_POPULAR_READERS)
        if (visibles := _matieres_visibles(request)) is not None:
            inedit_qs = inedit_qs.filter(subject_id__in=visibles)

        lesson_value_fields = ["id", "year", "title", "created_at"]
        if ordering == "popular":
            lesson_value_fields.append("_lectures_count")
        lesson_keys = [
            {
                "kind": "lesson", "id": row["id"], "year": row["year"], "title": row["title"],
                "created_at": row["created_at"], "popularity": row.get("_lectures_count") or 0,
            }
            for row in lesson_qs.values(*lesson_value_fields)
        ]

        inedit_value_fields = ["id", "titre", "created_at"]
        if ordering == "popular":
            inedit_value_fields.append("_tentatives_count")
        inedit_keys = [
            {
                "kind": "inedite", "id": row["id"], "year": None, "title": row["titre"],
                "created_at": row["created_at"], "popularity": row.get("_tentatives_count") or 0,
            }
            for row in inedit_qs.values(*inedit_value_fields)
        ]

        # Seul le tri par défaut groupe par niveau d'examen (voir _merge_sort_key) -
        # inutile de payer la requête agrégée de _examen_rangs_par_lesson pour
        # ?ordering=year/recent/popular, qui ne lisent jamais cette clé. Toujours
        # EXAMEN_RANG_INCONNU côté inédites : décision produit inchangée, elles restent
        # reléguées en fin de liste par leur year=None quel que soit leur cursus - voir
        # la docstring de _merge_sort_key.
        if not ordering:
            examen_rangs = _examen_rangs_par_lesson([k["id"] for k in lesson_keys])
            for k in lesson_keys:
                k["examen_rang"] = examen_rangs.get(k["id"], EXAMEN_RANG_INCONNU)
            for k in inedit_keys:
                k["examen_rang"] = EXAMEN_RANG_INCONNU

        merged_keys = lesson_keys + inedit_keys
        if ordering == "random":
            # Mélange reproductible : la pagination (défilement infini) redemande la liste page par page,
            # donc le même `seed` doit redonner le même ordre, sans quoi des épreuves se répéteraient ou
            # manqueraient d'une page à l'autre. L'ordre de départ est fixé d'abord (les querysets n'en
            # garantissent aucun), puis mélangé par le germe que le client choisit - une valeur absente ou
            # illisible tire un germe neuf, au prix de la stabilité entre deux pages.
            try:
                seed = int(request.query_params.get("seed"))
            except (TypeError, ValueError):
                seed = random.SystemRandom().randrange(2**31)
            merged_keys.sort(key=lambda k: (k["kind"], k["id"]))
            random.Random(seed).shuffle(merged_keys)
        else:
            merged_keys.sort(key=_merge_sort_key(ordering))

        page_keys = self.paginate_queryset(merged_keys)
        keys_to_serialize = page_keys if page_keys is not None else merged_keys

        page_lesson_ids = [k["id"] for k in keys_to_serialize if k["kind"] == "lesson"]
        page_inedit_ids = [k["id"] for k in keys_to_serialize if k["kind"] == "inedite"]

        lesson_payloads_by_id = {}
        if page_lesson_ids:
            # Liste allégée (LessonListeSerializer) : ni thèmes ni cours associés, donc ni leur préchargement
            # ni les requêtes groupées qui les alimentaient.
            lesson_objs_by_id = {
                obj.id: obj
                for obj in lesson_qs.filter(id__in=page_lesson_ids)
                # content_markdown (le texte entier de l'épreuve : ~25 Ko par ligne, 616 Ko pour une page de 24)
                # n'est lu par aucun champ de la liste : on ne le charge pas depuis PostgreSQL.
                .defer("content_markdown")
                .prefetch_related(None).prefetch_related("cursus__series", "cursus__country")
            }
            ordered_lesson_objs = [lesson_objs_by_id[i] for i in page_lesson_ids if i in lesson_objs_by_id]
            page_context = {**context, "exercises_count_map": bulk_lesson_exercises_counts(page_lesson_ids)}
            payloads = LessonListeSerializer(ordered_lesson_objs, many=True, context=page_context).data
            lesson_payloads_by_id = {obj.id: payload for obj, payload in zip(ordered_lesson_objs, payloads)}

        inedit_payloads_by_id = {}
        if page_inedit_ids:
            inedit_objs = list(inedit_qs.filter(id__in=page_inedit_ids))
            exercises_counts = bulk_exercises_counts(inedit_objs)
            active_inedite_cursus_ids = bulk_active_inedite_cursus_ids(request.user, profil_actif(request))
            mes_tentatives_map = bulk_mes_tentatives(profil_actif(request), inedit_objs)
            inedit_payloads_by_id = {
                obj.id: epreuve_inedite_catalogue_payload(
                    obj, request, exercises_count=exercises_counts.get(obj.id, 0),
                    context=context, liste_allegee=True,
                    active_inedite_cursus_ids=active_inedite_cursus_ids,
                    mes_tentatives=mes_tentatives_map.get(obj.id),
                )
                for obj in inedit_objs
            }

        payload_list = [
            lesson_payloads_by_id[k["id"]] if k["kind"] == "lesson" else inedit_payloads_by_id[k["id"]]
            for k in keys_to_serialize
            if (k["id"] in lesson_payloads_by_id if k["kind"] == "lesson" else k["id"] in inedit_payloads_by_id)
        ]

        if page_keys is not None:
            return self.get_paginated_response(payload_list)
        return Response(payload_list)


class LessonDetailView(generics.RetrieveAPIView):
    serializer_class = LessonSerializer
    permission_classes = [permissions.AllowAny]
    queryset = Lesson.objects.visibles().select_related(
        "subject__country",
    ).prefetch_related("cursus__series", "cursus__country")

    def get_object(self):
        qs = self.filter_queryset(self.get_queryset()).par_slug_ou_id(self.kwargs["slug"])
        obj = get_object_or_404(qs)
        self.check_object_permissions(self.request, obj)
        return obj


def bulk_frequences_cours(cours_ids, cursus_id=None):
    """{cours_id: ligne FrequenceCours} pour une page de cours : la plus forte fréquence du cours, ou
    celle du cursus demandé. Un seul aller en base pour toute la page (voir CoursListView.list)."""
    lignes = FrequenceCours.objects.filter(cours_id__in=cours_ids)
    if cursus_id and str(cursus_id).isdigit():
        lignes = lignes.filter(cursus_id=cursus_id)
    par_cours = {}
    for ligne in lignes.order_by("frequence_pct"):
        par_cours[ligne.cours_id] = ligne  # la dernière lue est la plus forte
    return par_cours


class CoursListView(generics.ListAPIView):
    serializer_class = CoursSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        qs = (
            Cours.objects.visibles()
            .select_related("subject__country")
            .prefetch_related("cursus__series", "cursus__country", "tags")
        )

        params = self.request.query_params
        if subject := params.get("subject"):
            qs = qs.filter(subject__code=subject)
        if (cursus_id := params.get("cursus")) and cursus_id.isdigit():
            # Les cours de CET examen : ses cours directs, ses cours recommandés et, pour la grande majorité qui n'a
            # aucun examen rattaché, ceux dont une épreuve source est de cet examen (voir q_cours_du_cursus). Un
            # filtre strict `cursus__id=` écartait les deux tiers de la bibliothèque (le BEPC n'a AUCUN cours
            # rattaché directement) ; garder TOUS les cours sans examen la gonflait à l'inverse : 7 580 « cours »
            # pour le BEPC, dont des leçons de niveau BAC, alors que la recherche, l'accès et les parcours en
            # comptent 2 301 par la lignée.
            qs = qs.filter(q_cours_du_cursus([cursus_id]))
            # Un examen fixe la langue de la liste. Sans cela, les notions communes (7 580 cours français sans
            # examen rattaché) entraient dans la liste d'un examen du GCE : 7 699 « cours » pour 119 publiés.
            examen = Cursus.objects.filter(pk=cursus_id).values_list("examen", flat=True).first()
            if examen:
                qs = qs.filter(subject__langue=langue_examen(examen))
        if not (cursus_id and cursus_id.isdigit()):
            # Sans examen choisi, la langue de l'interface limite la liste (voir _filtre_langue).
            qs = qs.filter(**_filtre_langue(self.request, "subject__langue"))
        if (visibles := _matieres_visibles(self.request)) is not None:
            qs = qs.filter(subject_id__in=visibles)
        if savoir_id := params.get("savoir"):
            # Même relation que quiz.services.construire_parcours (Cours.tags ->
            # Tag.savoir_officiel) - permet à /parcours de proposer "voir tous les
            # cours" d'un savoir au-delà de son plafond d'affichage
            # (PARCOURS_COURS_PAR_SAVOIR_MAX). EXISTS() plutôt qu'un JOIN sur tags -
            # même raison que le filtre `search` plus bas.
            savoir_match = Tag.objects.filter(cours=OuterRef("pk"), savoir_officiel_id=savoir_id)
            qs = qs.filter(Exists(savoir_match))
        if theme_id := params.get("theme"):
            # Pendant de `savoir` ci-dessus pour les matières en mode Parcours par
            # fréquence (voir quiz.services.construire_parcours_par_frequence) : le
            # thème EST directement le Tag, sans passer par Tag.savoir_officiel
            # (démontré non fiable, voir sa docstring) - filtre direct sur l'id.
            theme_match = Tag.objects.filter(cours=OuterRef("pk"), id=theme_id)
            qs = qs.filter(Exists(theme_match))
        if country := params.get("country"):
            # cursus vide = notion commune à toutes les séries de tout pays (voir
            # Cours.cursus) - exclue par erreur si on filtrait juste sur cursus__country.
            #
            # Exists()/annotate plutôt qu'un JOIN M2M direct (Q(cursus__country=...) |
            # Q(cursus__isnull=True)) : un JOIN sur cursus multiplie chaque Cours par
            # son nombre de cursus dans ce pays, forçant le .distinct() final à
            # dédoublonner des lignes LARGES (content_markdown/sections_raw) - mesuré à
            # ~0,5s rien que pour le COUNT de pagination sur ce corpus. Même correctif
            # déjà appliqué au filtre `search` juste en dessous, pour la même raison.
            cursus_in_country = Cursus.objects.filter(cours=OuterRef("pk"), country__code__iexact=country)
            any_cursus = Cursus.objects.filter(cours=OuterRef("pk"))
            qs = qs.annotate(
                _has_cursus_in_country=Exists(cursus_in_country),
                _has_any_cursus=Exists(any_cursus),
            ).filter(Q(_has_cursus_in_country=True) | Q(_has_any_cursus=False))
        if params.get("exclude_read") == "true" and self.request.user.is_authenticated:
            # Même repli anonyme naturel que LessonListView ci-dessus - pas de
            # LectureProgress à exclure pour un visiteur non connecté.
            qs = qs.exclude(lectures__profil=profil_actif(self.request))
        if search := params.get("search"):
            # EXISTS() plutôt qu'un JOIN sur tags - même raison que LessonListView
            # ci-dessus (évite de réévaluer content_markdown une fois par tag au lieu
            # d'une fois par Cours).
            #
            # Sous-requêtes NON corrélées (pk__in) plutôt qu'un Exists() corrélé dans le
            # OR : un SubPlan corrélé dans un OR interdit au planificateur Postgres le
            # BitmapOr sur les index trigramme de Cours.Meta.indexes (titre et
            # content_markdown), et la recherche retombait sur un balayage séquentiel de
            # 56 Mo de texte (~2 s). Ici chaque bras est évalué une seule fois, le texte
            # via l'index (~3 ms), et le OR externe ne compare plus que des ids.
            texte_match = Cours.objects.filter(
                Q(titre__icontains=search) | Q(content_markdown__icontains=search),
            ).values("pk")
            tag_match = Cours.objects.filter(tags__name__icontains=search).values("pk")
            # Titres et étiquettes sans accents (« electricite » trouve « Électricité », passe Guyguy 2026-11-07 : 0
            # résultat contre 46 avec l'accent). Évalué À PART, en liste d'ids, comme pour les épreuves ci-dessus :
            # l'expression régulière ne doit pas entrer dans le OR qui garde le BitmapOr sur les index trigramme.
            motif = motif_sans_accent(search)
            sans_accent = set(Cours.objects.filter(titre__iregex=motif).values_list("pk", flat=True)[:2000])
            sans_accent.update(Cours.objects.filter(tags__name__iregex=motif).values_list("pk", flat=True)[:2000])
            qs = qs.filter(Q(pk__in=texte_match) | Q(pk__in=tag_match) | Q(pk__in=sans_accent))

        # Cours qui tombent souvent (voir catalog.FrequenceCours) : seulement ceux de la table, qui ne
        # contient que le quart supérieur de chaque matière classée. Avec ?cursus=, ceux de CET examen.
        frequences = FrequenceCours.objects.filter(cours=OuterRef("pk"))
        if cursus_id:
            frequences = frequences.filter(cursus_id=cursus_id)
        if params.get("tombe_souvent") == "true":
            qs = qs.filter(Exists(frequences))

        # Plus récent d'abord - remplace l'ordre alphabétique par défaut de Cours.Meta
        # (utile pour l'admin, pas pour un visiteur qui veut voir les derniers cours
        # ajoutés). published_at n'est jamais renseigné en pratique (aucun code ne
        # l'écrit) donc pas fiable pour ce tri, contrairement à created_at.
        ordering = ["-created_at"]
        if params.get("ordering") == "frequent":
            # Les plus fréquents d'abord ; les cours sans fréquence gardent leur ordre récent derrière.
            qs = qs.annotate(
                _frequence=Coalesce(
                    Subquery(frequences.order_by("-frequence_pct").values("frequence_pct")[:1]),
                    -1, output_field=IntegerField(),
                ),
            )
            ordering = ["-_frequence", *ordering]
        if sous_theme_prioritaire := params.get("sous_theme_prioritaire"):
            # Fait remonter les cours du même sous-thème (voir RelatedCours côté
            # frontend, qui l'utilise pour les suggestions sous un cours) sans les
            # filtrer exclusivement : un sous-thème donné ne compte souvent qu'un ou
            # deux cours, un filtre strict laisserait la section vide la plupart du
            # temps plutôt que de retomber sur le reste de la matière/du cursus.
            qs = qs.annotate(
                _meme_sous_theme=Case(
                    When(sous_theme=sous_theme_prioritaire, then=0), default=1, output_field=IntegerField(),
                ),
            )
            ordering = ["_meme_sous_theme", *ordering]

        # Pas de .distinct() : tous les filtres ci-dessus passent par Exists()/pk__in, aucun
        # JOIN M2M ne multiplie les lignes. Le DISTINCT dédoublonnait pour rien des lignes
        # larges (sections_raw, content_markdown) : ~200 ms -> ~40 ms sur la liste complète.
        # content_markdown (texte entier du cours) n'est lu par aucun champ de la liste (l'aperçu vient de sections_raw).
        return qs.defer("content_markdown").order_by(*ordering)

    def list(self, request, *args, **kwargs):
        """Comme generics.ListAPIView.list(), à ceci près que le contexte de
        sérialisation porte est_vitrine_ids/active_subscription_cursus_ids/
        read_cours_ids pré-calculés pour la seule page affichée (voir
        bulk_cours_est_vitrine et CoursSerializer.get_est_vitrine, ainsi que
        _HasAccessMixin.get_has_access/get_is_read) - sans ça, Cours.est_vitrine (une
        @property, jamais stockée) et has_access/is_read (pour tout utilisateur
        connecté) redéclenchent une requête par ligne de la page, le même correctif
        que sur LessonListView.list."""
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        objs = page if page is not None else queryset

        context = self.get_serializer_context()
        context["est_vitrine_ids"] = bulk_cours_est_vitrine([obj.pk for obj in objs])
        context["active_subscription_cursus_ids"] = bulk_active_subscription_cursus_ids(request.user, profil_actif(request))
        context["read_cours_ids"] = bulk_read_ids(profil_actif(request), field="cours")
        context["frequences_cours"] = bulk_frequences_cours([obj.pk for obj in objs], request.query_params.get("cursus"))

        serializer = self.get_serializer(objs, many=True, context=context)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)


class CoursTitresView(APIView):
    """
    Titres de plusieurs cours en une requête : `?slugs=a,b,c` -> {"titres": {slug: titre}}.

    Les marqueurs `[COURS_LINK:<slug>]` d'un corrigé ne portent que le slug : sans le titre, deux boutons
    « Voir le cours complet » côte à côte sont indiscernables. Le lecteur demande donc d'un coup les titres
    des cours de la page. Public comme la liste des cours (le titre d'un cours payant y figure déjà) ;
    un cours non publié ou inconnu est simplement absent. Borné aux MAX_SLUGS premiers slugs.
    """

    permission_classes = [permissions.AllowAny]
    MAX_SLUGS = 60

    def get(self, request):
        slugs = [s for s in request.query_params.get("slugs", "").split(",") if s.strip()][: self.MAX_SLUGS]
        titres = dict(Cours.objects.visibles().filter(slug__in=slugs).values_list("slug", "titre"))
        return Response({"titres": titres})


class CoursDetailView(generics.RetrieveAPIView):
    serializer_class = CoursSerializer
    permission_classes = [permissions.AllowAny]
    queryset = Cours.objects.visibles().select_related(
        "subject__country",
    ).prefetch_related("cursus__series", "cursus__country", "tags")

    def get_object(self):
        qs = self.filter_queryset(self.get_queryset()).par_slug_ou_id(self.kwargs["slug"])
        obj = get_object_or_404(qs)
        self.check_object_permissions(self.request, obj)
        return obj

    def get_serializer_context(self):
        context = super().get_serializer_context()
        # Un seul cours : la fréquence se lit ici (sans ?cursus=, la plus forte de ses cursus).
        if (slug := self.kwargs.get("slug")) is not None:
            cours = Cours.objects.visibles().par_slug_ou_id(slug).values_list("pk", flat=True).first()
            context["frequences_cours"] = bulk_frequences_cours([cours] if cours else [], self.request.query_params.get("cursus"))
        return context


def _filtre_langue(request, champ):
    """`{champ: langue}` d'après ?langue=fr|en, ou {} (toutes les langues) pour all/vide/inconnu."""
    langue = (request.query_params.get("langue") or "").lower()
    return {champ: langue} if langue in Langue.values else {}


def _matieres_visibles(request):
    """
    Les matières à garder dans une liste d'après « voir seulement mes matières » du profil actif (voir
    quiz.matieres.sujets_a_afficher), ou None : pas de restriction. Une matière demandée explicitement
    (?subject= / ?discipline=), un thème, un savoir ou une recherche texte ne se restreignent jamais - l'élève
    nomme ce qu'il veut, et un lien partagé ne doit pas s'ouvrir sur une liste vide.
    """
    params = request.query_params
    if any(params.get(nom) for nom in ("subject", "discipline", "theme", "savoir", "search")):
        return None
    return sujets_a_afficher(profil_actif(request), params.get("cursus"))


class SubjectListView(generics.ListAPIView):
    serializer_class = SubjectListSerializer
    permission_classes = [permissions.AllowAny]
    pagination_class = None

    def get_queryset(self):
        cours_publies = Cours.objects.filter(subject=OuterRef("pk"), statut=StatutContenu.VALIDE)
        lessons_publiees = Lesson.objects.filter(subject=OuterRef("pk"), statut=StatutContenu.VALIDE)
        inedites_publiees = EpreuveInedite.objects.filter(subject=OuterRef("pk"), statut=StatutContenu.VALIDE)

        # ?cursus=<id> : les filtres Examen puis Matière des pages /epreuves et /cours -
        # une fois l'examen choisi, seules les matières de CE cursus ont un sens (« Allemand »
        # sous BEPC menait à une liste vide). Les trois sources comptent, comme pour la liste
        # fusionnée des épreuves : annales, cours et inédites.
        cursus_id = self.request.query_params.get("cursus")
        if cursus_id and cursus_id.isdigit():
            # Même règle que la liste /cours (voir CoursListView) : les cours de l'examen par leur lignée, sans quoi
            # la pastille d'une matière et la liste qu'elle ouvre ne compteraient pas la même chose.
            cours_publies = cours_publies.filter(q_cours_du_cursus([cursus_id]))
            lessons_publiees = lessons_publiees.filter(cursus__id=cursus_id)
            inedites_publiees = inedites_publiees.filter(cursus__id=cursus_id)
        else:
            inedites_publiees = None

        # Ne propose que les matières ayant déjà du contenu publié (Épreuve ou Cours) -
        # même principe que CountrySerializer.get_has_lessons, sinon le select liste
        # surtout des matières vides (référentiel Subject bien plus large que le
        # contenu réellement ingéré à date).
        #
        # Exists() plutôt que .filter(Q(lessons) | Q(cours)).distinct() : ce dernier
        # joignait réellement les deux tables, produisant une ligne par couple
        # (épreuve, cours) de la matière avant dédoublonnage - des millions de lignes
        # pour les Mathématiques. Tant que le SELECT restait trivial, PostgreSQL
        # encaissait ; en y ajoutant `cours_count` (sous-requête corrélée, donc
        # évaluée AVANT le DISTINCT, une fois par ligne de la jointure), l'endpoint est
        # passé de quelques centaines de millisecondes à un WORKER TIMEOUT gunicorn -
        # bug réel, constaté en local le 2026-08-17. Sans jointure il n'y a plus de
        # doublons à écarter, donc plus de DISTINCT, et la sous-requête ne tourne
        # qu'une fois par matière.
        #
        # ?source=epreuves : les pastilles de la page /epreuves (annales + inédites, jamais les cours). Les cours sans
        # épreuve source étant proposés à tout examen (voir q_cours_du_cursus), « Probatoire A » montrait Chimie, SVT,
        # Réseaux... sans une seule épreuve derrière.
        if self.request.query_params.get("source") == "epreuves":
            if inedites_publiees is None:
                inedites_publiees = EpreuveInedite.objects.filter(subject=OuterRef("pk"), statut=StatutContenu.VALIDE)
            a_du_contenu = Exists(lessons_publiees) | Exists(inedites_publiees)
            # cours_count reste celui des cours : la page /epreuves ne l'affiche pas.
        else:
            a_du_contenu = Exists(lessons_publiees) | Exists(cours_publies)
            if inedites_publiees is not None:
                a_du_contenu = a_du_contenu | Exists(inedites_publiees)
        qs = (
            Subject.objects.select_related("country")
            .filter(country__actif=True)
            .filter(a_du_contenu)
            # Coalesce : une matière qui n'a que des épreuves et aucun cours ne remonte
            # aucune ligne de la sous-requête, donc NULL - jamais servi tel quel, le
            # client attend un entier (un tri sur null casserait l'ordre des pastilles
            # de matière côté /cours).
            .annotate(
                cours_count=Coalesce(
                    Subquery(
                        cours_publies.values("subject").annotate(n=Count("pk")).values("n"),
                        output_field=IntegerField(),
                    ),
                    0,
                ),
            )
        )
        if country := self.request.query_params.get("country"):
            qs = qs.filter(country__code__iexact=country)
        # ?langue=fr|en : sans examen choisi, ne propose que les matières de la langue de l'interface (le GCE
        # a ses propres « Mathematics », « Physics »... à côté des matières francophones). Ignoré quand un
        # examen est choisi - son cursus fixe déjà la langue - ; ?langue=all ou une valeur inconnue ne filtre pas.
        if not (cursus_id and cursus_id.isdigit()):
            qs = qs.filter(**_filtre_langue(self.request, "langue"))
        else:
            # Un examen fixe la langue des matières proposées. Sans cela, les cours français sans épreuve source
            # (proposés à tout examen, voir q_cours_du_cursus) faisaient remonter des matières françaises sous un
            # examen du GCE : 558 « cours » dans les pastilles pour 119 dans la liste.
            examen = Cursus.objects.filter(pk=cursus_id).values_list("examen", flat=True).first()
            if examen:
                qs = qs.filter(langue=langue_examen(examen))
            # Pastilles de matière d'un examen : celles de l'inscription du profil (voir _matieres_visibles).
            if (visibles := _matieres_visibles(self.request)) is not None:
                qs = qs.filter(pk__in=visibles)
        return qs


class CountryListView(generics.ListAPIView):
    queryset = Country.objects.filter(actif=True)
    serializer_class = CountrySerializer
    permission_classes = [permissions.AllowAny]
    pagination_class = None


class TemoignageListView(generics.ListAPIView):
    serializer_class = TemoignageSerializer
    permission_classes = [permissions.AllowAny]
    pagination_class = None

    def get_queryset(self):
        # ?langue=fr|en : un avis n'est montré qu'aux visiteurs de sa langue (un élève du GCE écrit en anglais).
        # Sans le paramètre, tous les avis publiés, comme avant.
        return Temoignage.objects.publies().filter(**_filtre_langue(self.request, "langue"))


class PlatformStatsView(APIView):
    """
    Chiffres publics agrégés (page d'accueil / tarifs, preuve sociale - voir l'audit
    UX, reco 8.3). Uniquement des comptages de contenu réel, jamais un nombre
    d'abonnés ou d'élèves : une métrique business sensible que l'équipe n'a pas
    choisi d'exposer publiquement.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        contenu_valide = Q(statut=StatutContenu.VALIDE, subject__country__actif=True)
        # ?langue=fr|en : la langue de l'interface limite les comptes, comme les listes vers lesquelles ils
        # mènent (voir _filtre_langue) ; sans elle, un élève en anglais lisait le total des deux langues.
        langue = _filtre_langue(request, "subject__langue")
        # Annales corrigées + épreuves inédites publiées : le même total que le hero du
        # catalogue (liste fusionnée /catalog/lessons/), sinon deux chiffres différents
        # pour la même mention "épreuves corrigées" sur une même page.
        nb_corriges = Lesson.objects.filter(contenu_valide, lesson_type=LessonType.CORR, **langue).count()
        nb_inedites = build_inedit_queryset(
            {"langue": request.query_params.get("langue") or ""}, min_popular_readers=0,
        ).count()
        return Response({
            "corriges_disponibles": nb_corriges + nb_inedites,
            "cours_disponibles": Cours.objects.filter(contenu_valide, **langue).count(),
            "pays_actifs": Country.objects.filter(actif=True).count(),
        })


# Une question d'exemple s'affiche en texte brut (pas de Markdown ni de LaTeX côté carte) : on écarte tout ce qui
# ne se lirait pas tel quel, et les énoncés trop longs pour une carte.
_MARQUEURS_NON_BRUTS = ("$", "![", "\\", "<", "|", "\n", "`", "*", "_")
_LONGUEUR_MAX_QUESTION_EXEMPLE = 200
_LONGUEUR_MAX_CHOIX_EXEMPLE = 90


def _texte_brut(texte, longueur_max):
    return bool(texte) and len(texte) <= longueur_max and not any(m in texte for m in _MARQUEURS_NON_BRUTS)


def question_exemple_gratuite(langue, country=None):
    """
    Une question QCM d'une épreuve en accès libre (Lesson.est_vitrine), pour la carte « Exemple de question » de /quiz :
    la preuve vient d'une vraie épreuve que le visiteur peut ouvrir, jamais d'un texte recopié à la main qui
    finirait par ne plus correspondre à rien. Choix STABLE (la première question qui convient, dans l'ordre des
    épreuves puis des questions) : la carte ne change pas d'une visite à l'autre. None si aucune ne convient.

    Convient : épreuve publiée d'un pays actif, dans la langue demandée ; QCM à quatre choix a-d dont la bonne réponse
    est connue ; énoncé qui se pose comme une question (se termine par « ? ») ; texte brut et court.
    """
    questions = (
        Question.objects.filter(
            exercise__lesson__est_vitrine=True,
            exercise__lesson__statut=StatutContenu.VALIDE,
            exercise__lesson__subject__country__actif=True,
            type_reponse=TypeReponse.QCM,
        )
        .exclude(reponse_correcte="")
        .select_related("exercise__lesson")
        .order_by("exercise__lesson_id", "exercise__numero_exercice", "ordre")
    )
    if langue in Langue.values:
        questions = questions.filter(exercise__lesson__subject__langue=langue)
    if country:
        questions = questions.filter(exercise__lesson__subject__country__code__iexact=country)

    for question in questions:
        enonce = (question.enonce_markdown or "").strip()
        choix = question.choix if isinstance(question.choix, list) else []
        lettres = [c.get("lettre") for c in choix if isinstance(c, dict)]
        if (
            not enonce.endswith("?")
            or not _texte_brut(enonce, _LONGUEUR_MAX_QUESTION_EXEMPLE)
            or lettres != ["a", "b", "c", "d"]
            or question.reponse_correcte not in lettres
            or not all(_texte_brut(c.get("texte"), _LONGUEUR_MAX_CHOIX_EXEMPLE) for c in choix)
        ):
            continue
        lesson = question.exercise.lesson
        return {
            "question": enonce,
            "choix": [{"lettre": c["lettre"], "texte": c["texte"]} for c in choix],
            "reponse_correcte": question.reponse_correcte,
            "numero": question.numero,
            "epreuve": {"slug": lesson.slug, "title": lesson.title},
        }
    return None


class QuestionExempleView(APIView):
    """GET /catalog/question-exemple/?langue=en&country=cm - voir question_exemple_gratuite. 404 s'il n'y en a aucune
    (le frontend garde alors sa question de démonstration)."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        exemple = question_exemple_gratuite(
            (request.query_params.get("langue") or "").lower(), request.query_params.get("country"),
        )
        if exemple is None:
            return Response({"detail": "Aucune question d'exemple disponible."}, status=404)
        return Response(exemple)


class CursusContenuView(APIView):
    """
    Chiffres de ce que débloque un abonnement sur un cursus donné (encadré « Ce que tu
    débloques » de la page d'abonnement). Comptages de contenu VALIDE uniquement, sur le
    même périmètre que le catalogue, restreints au cursus. Les cours passent par
    q_cours_du_cursus : compter tout cours sans cursus gonflerait le chiffre avec les cours
    d'autres niveaux (7082 « cours BEPC » mesurés avec l'ancien filtre).
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, cursus_id):
        cursus = get_object_or_404(Cursus, pk=cursus_id, country__actif=True)
        valide = Q(statut=StatutContenu.VALIDE)
        corriges = Lesson.objects.filter(valide, cursus=cursus, lesson_type=LessonType.CORR)
        cours = Cours.objects.filter(valide).filter(q_cours_du_cursus([cursus.pk]))
        quiz = CompetenceItem.objects.filter(valide, cursus=cursus)
        inedites = EpreuveInedite.objects.filter(valide, cursus=cursus)
        matieres = set(corriges.values_list("subject_id", flat=True))
        matieres |= set(cours.values_list("subject_id", flat=True))
        return Response({
            "corriges": corriges.count(),
            "cours": cours.count(),
            "questions_quiz": quiz.count(),
            "epreuves_inedites": inedites.count(),
            "matieres": len(matieres),
        })


class CursusCompteAReboursView(APIView):
    """
    GET /catalog/cursus/<id>/compte-a-rebours/ : le compte à rebours jusqu'à l'examen de ce cursus, pour un visiteur qui a
    choisi son examen sans compte (un compte, lui, le reçoit dans /auth/me/). Même calcul que celui du compte
    (ExamSession.compte_a_rebours_pour) : la même date, estimée ou non. `null` quand aucune session n'est saisie pour ce
    (pays, examen) - il n'y a alors rien d'honnête à afficher. Public : c'est une date d'examen, pas une donnée de compte.
    Sans `date_fin`, qui ne sert qu'à la facturation.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, cursus_id):
        cursus = get_object_or_404(Cursus.objects.select_related("country"), pk=cursus_id, country__actif=True)
        compte = ExamSession.compte_a_rebours_pour(cursus)
        if compte is None:
            return Response(None)
        return Response({k: compte[k] for k in ("date_examen", "jours_restants", "session_label", "estimee")})


class ExamenPageView(APIView):
    """GET /catalog/examens/<pays>/<slug>/ : les chiffres et les épreuves récentes d'un examen, pour sa page
    d'atterrissage (voir catalog.pages_examen). Public, comme la liste des épreuves ; 404 si l'examen n'existe pas
    ou n'a aucune épreuve publiée."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, country, slug):
        donnees = pages_examen.donnees_examen(country, slug)
        if donnees is None:
            raise Http404("Examen introuvable.")
        donnees["textes"] = pages_examen.textes_page(donnees, pages_examen.langue_du_contenu(donnees))
        return Response(donnees)


class ExamenListeView(APIView):
    """GET /catalog/examens/<pays>/ : les examens qui ont une page d'atterrissage (au moins une épreuve publiée), pour
    les lier depuis le pied de page. Mis en cache une dizaine de minutes : la liste change à chaque nouvelle épreuve,
    pas à chaque visite."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, country):
        examens = [
            {
                "cursus_id": cursus.id,
                "slug": pages_examen.slug_cursus(cursus),
                "libelle": pages_examen.libelle_examen(cursus),
                "nb_epreuves": n,
            }
            for cursus, n in pages_examen.cursus_avec_epreuves(country)
        ]
        reponse = Response(examens)
        reponse["Cache-Control"] = "public, max-age=600"
        return reponse


class CursusListView(generics.ListAPIView):
    serializer_class = CursusSerializer
    permission_classes = [permissions.AllowAny]
    pagination_class = None

    def get_queryset(self):
        # Même principe que SubjectListView : un Cursus n'a d'intérêt pour l'élève que
        # s'il porte déjà une Épreuve ou un Cours publié.
        # Exists() plutôt qu'un filtre sur les jointures lessons/cours + distinct() : les
        # deux jointures M2M se multipliaient (leçons x cours par cursus) avant le
        # DISTINCT - mesuré à 4,2 s contre 0,016 s pour le même résultat, ce qui
        # retardait l'écran « Quel examen prépares-tu ? ».
        qs = (
            Cursus.objects.select_related("series", "country")
            .filter(country__actif=True)
            .filter(
                Exists(Lesson.objects.filter(cursus=OuterRef("pk"), statut=StatutContenu.VALIDE))
                | Exists(Cours.objects.filter(cursus=OuterRef("pk"), statut=StatutContenu.VALIDE))
            )
        )
        if country := self.request.query_params.get("country"):
            qs = qs.filter(country__code__iexact=country)
        return qs


# En dessous, le signal n'est pas fiable - mesuré en pratique sur SVT BAC D Cameroun
# (seulement 5 épreuves officielles en base, occurrence maximale de 2) : "tombé 2 fois
# sur 5" sonnerait comme une fausse promesse plutôt que comme une vraie récurrence.
SEUIL_MINIMUM_THEMES_FREQUENTS = 8
TEASER_THEMES_FREQUENTS = 2
# 20 était la vitrine initiale ("Top 20") ; relevé à 50 le 2026-10-02 car le signal
# reste exploitable bien au-delà (mesuré sur Maths BAC C : encore 20% au rang 40) -
# c'est au frontend (SEUIL_CHARGER_PLUS_THEMES_FREQUENTS) de ne révéler que la part
# du classement qui reste réellement significative, pas à cette troncature.
MAX_THEMES_FREQUENTS = 50


def _cours_des_themes(themes, subject, cursus):
    """
    tag_id -> slug du Cours publié à lire pour ce thème, en deux requêtes pour tout le classement : le cours rangé sous le
    même tag, à défaut celui du même savoir officiel (les deux premiers niveaux de quiz.views._cours_pour_theme, les seuls
    sûrs sans l'énoncé d'une question). Le plus petit id gagne, comme là-bas. Un thème sans cours n'a pas d'entrée.
    """
    publies = Cours.objects.visibles().filter(subject=subject).filter(q_cours_du_cursus([cursus.id]))
    ids = [t.id for t in themes]
    par_tag = {}
    for tag_id, cours_id, slug in publies.filter(tags__in=ids).values_list("tags", "id", "slug").order_by("-id"):
        par_tag[tag_id] = slug
    savoirs = {t.savoir_officiel_id for t in themes if t.savoir_officiel_id}
    par_savoir = {}
    if savoirs:
        for savoir_id, cours_id, slug in publies.filter(tags__savoir_officiel_id__in=savoirs).values_list(
            "tags__savoir_officiel_id", "id", "slug",
        ).order_by("-id"):
            par_savoir[savoir_id] = slug
    return {
        t.id: par_tag.get(t.id) or par_savoir.get(t.savoir_officiel_id)
        for t in themes
        if par_tag.get(t.id) or par_savoir.get(t.savoir_officiel_id)
    }


def chapitre_du_theme(tag):
    """
    Le chapitre du programme officiel auquel se rattache un thème (audit produit 2026-11-13, R6) : le savoir (« II. Nombres
    réels »), avec son module pour le situer. Aucun travail éditorial : le programme officiel découpe déjà chaque matière en
    chapitres (16 en Mathématiques de 3e). None quand le thème n'est rattaché à aucun savoir (environ un quart des thèmes) :
    la page les range sous « Autres thèmes ».
    """
    savoir = tag.savoir_officiel
    if savoir is None:
        return None
    titre = re.sub(r"^\s*[IVXLC]+\s*[.)-]?\s+", "", savoir.intitule or "").strip(" .")
    titre = (titre[:1].upper() + titre[1:].lower()) if titre else savoir.intitule
    return {
        "id": savoir.pk,
        "titre": titre,
        "numero": (savoir.numero or "").strip(),
        "module": savoir.module.titre.strip().capitalize() if savoir.module_id else "",
        "ordre": [savoir.module.ordre if savoir.module_id else 0, savoir.ordre],
    }


class ThemesFrequentsView(APIView):
    """
    Classement des thèmes (Tag) les plus fréquents aux épreuves officielles d'un
    (cursus, matière) donné - argument de vente propre au palier Jusqu'à l'Examen (voir
    access.services.has_access_jusqua_examen). Toujours AllowAny : un visiteur ou un
    abonné Mensuel voit un teaser de TEASER_THEMES_FREQUENTS thèmes, la liste complète
    n'est renvoyée qu'à un abonné Jusqu'à l'Examen actif sur ce cursus précis - jamais
    deux payloads différents pour la même requête selon un champ caché, le classement
    complet est toujours calculé côté serveur puis tronqué ou non (même principe que
    access.views.read_lesson/preview_lesson : un seul point de calcul, une troncature
    déterministe selon l'accès, jamais un second calcul "allégé" qui pourrait diverger).

    Agrégation par ÉPREUVE (Lesson), jamais par Question : un thème traité 3 fois dans
    le même sujet ne doit compter qu'une fois, sinon un exercice bavard fausse la
    fréquence. Restreint à origine=OFFICIEL - un examen blanc ou une épreuve
    d'établissement ne dit rien de ce qui tombe réellement à l'examen. Les deux règles
    ont été validées à la main sur le corpus réel (Maths BAC C, Anglais BAC C-D) avant
    d'écrire cet endpoint.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, cursus_id):
        cursus = get_object_or_404(Cursus.objects.select_related("country"), pk=cursus_id)
        if not cursus.country.actif:
            return Response({"error": "Ce cursus n'est pas disponible."}, status=404)

        # Code (ex. "MATHS"), pas le pk : même identifiant que ?subject= sur
        # /catalog/lessons/ (voir LessonListView) - le frontend le tient déjà de
        # listSubjects(), pas besoin d'une résolution séparée. Scopé au pays du
        # cursus : Subject.code n'est unique que par (country, code).
        subject_code = request.query_params.get("subject")
        if not subject_code:
            return Response({"error": "subject est requis."}, status=400)
        subject = get_object_or_404(Subject, code=subject_code, country=cursus.country)

        lessons = Lesson.objects.filter(
            statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL, subject=subject, cursus=cursus,
        ).distinct()
        nb_sessions_disponibles = lessons.count()

        if nb_sessions_disponibles < SEUIL_MINIMUM_THEMES_FREQUENTS:
            return Response({
                "nb_sessions_disponibles": nb_sessions_disponibles,
                "seuil_minimum": SEUIL_MINIMUM_THEMES_FREQUENTS,
                "disponible": False,
                "has_access": False,
                "nb_themes_verrouilles": 0,
                "themes": [],
            })

        classement = list(
            Tag.objects.filter(questions_as_theme__exercise__lesson__in=lessons)
            .select_related("savoir_officiel__module")
            .annotate(nb_epreuves=Count("questions_as_theme__exercise__lesson", distinct=True))
            .order_by("-nb_epreuves", "name")[:MAX_THEMES_FREQUENTS],
        )

        acces_jusqua_examen = has_access_jusqua_examen(request.user, cursus, profil_actif(request))
        themes_visibles = classement if acces_jusqua_examen else classement[:TEASER_THEMES_FREQUENTS]

        # Un thème du classement peut n'avoir aucune CompetenceItem sur SON tag - deux
        # vocabulaires de tags coexistent dans le catalogue (voir quiz.views, même
        # cascade pour résoudre le cours lié à une compétence) : correction-experte pose
        # des tags de TECHNIQUE sur les questions ("tableau de variation"), le Quiz porte
        # des tags de CHAPITRE alignés sur les savoirs ("dérivation"). Un thème sans
        # correspondance directe peut donc avoir une vraie compétence dispo sous un tag
        # différent, via le même savoir_officiel. Mesuré avant ce correctif : sur le top
        # 20 de Maths BAC C, 10/20 thèmes étaient à tort marqués indisponibles alors
        # qu'une compétence existait déjà - ne jamais retester seulement le tag exact.
        tags_avec_quiz_direct = set(
            CompetenceItem.objects.filter(
                theme_id__in=[t.id for t in themes_visibles], cursus=cursus, statut=StatutContenu.VALIDE,
            ).values_list("theme_id", flat=True),
        )
        savoirs_a_verifier = {
            t.savoir_officiel_id for t in themes_visibles
            if t.id not in tags_avec_quiz_direct and t.savoir_officiel_id is not None
        }
        savoirs_avec_quiz = set()
        if savoirs_a_verifier:
            savoirs_avec_quiz = set(
                CompetenceItem.objects.filter(
                    theme__savoir_officiel_id__in=savoirs_a_verifier, cursus=cursus, statut=StatutContenu.VALIDE,
                ).values_list("theme__savoir_officiel_id", flat=True),
            )
        tags_avec_quiz = tags_avec_quiz_direct | {
            t.id for t in themes_visibles if t.savoir_officiel_id in savoirs_avec_quiz
        }

        # Où en est le profil dans chaque quiz de thème : « 12 vues sur 30 » dans le tour en cours (voir
        # quiz.progression, même périmètre que le lancement du quiz). Vide pour un visiteur.
        progression = {}
        if request.user.is_authenticated:
            progression = progression_par_theme(profil_actif(request), cursus, themes_visibles, subject=subject)

        # R20 : l'année de chaque sortie, le niveau de l'élève et le cours à lire, pour les seuls thèmes montrés.
        ids_visibles = [t.id for t in themes_visibles]
        annees = {}
        for tag_id, annee in (
            Lesson.objects.filter(pk__in=lessons.values("pk"), exercises__questions__themes__in=ids_visibles)
            .values_list("exercises__questions__themes", "year").distinct()
        ):
            if annee:
                annees.setdefault(tag_id, set()).add(annee)
        maitrise = {}
        if request.user.is_authenticated:
            maitrise = maitrise_des_themes(profil_actif(request), cursus, themes_visibles, subject=subject)
        cours_par_theme = _cours_des_themes(themes_visibles, subject, cursus)

        return Response({
            "nb_sessions_disponibles": nb_sessions_disponibles,
            "seuil_minimum": SEUIL_MINIMUM_THEMES_FREQUENTS,
            "disponible": True,
            "has_access": acces_jusqua_examen,
            "nb_themes_verrouilles": 0 if acces_jusqua_examen else max(0, len(classement) - TEASER_THEMES_FREQUENTS),
            "themes": [
                {
                    "id": t.id,
                    "tag": t.name,
                    "nb_epreuves": t.nb_epreuves,
                    "frequence_pct": round(100 * t.nb_epreuves / nb_sessions_disponibles),
                    "quiz_disponible": t.id in tags_avec_quiz,
                    "quiz_total": progression.get(t.id, {}).get("total", 0),
                    "quiz_vues": progression.get(t.id, {}).get("vues", 0),
                    "quiz_tours": progression.get(t.id, {}).get("tours", 0),
                    "annees": sorted(annees.get(t.id, ())),
                    "maitrise": maitrise.get(t.id),
                    "cours_slug": cours_par_theme.get(t.id),
                    "chapitre": chapitre_du_theme(t),
                }
                for t in themes_visibles
            ],
        })


class ThemesFrequentsMatieresView(APIView):
    """
    Matières d'un cursus ayant au moins une épreuve officielle publiée, avec leur nombre
    de sessions - alimente le choix de matière de /themes-frequents, qui ne doit proposer
    que des matières pour lesquelles ThemesFrequentsView a quelque chose à dire (le
    référentiel Subject est bien plus large que le corpus officiel d'un cursus donné).
    Même filtre que ThemesFrequentsView (VALIDE, OFFICIEL, ce cursus) : `disponible`
    y dit d'avance si le classement franchira SEUIL_MINIMUM_THEMES_FREQUENTS.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, cursus_id):
        cursus = get_object_or_404(Cursus.objects.select_related("country"), pk=cursus_id)
        if not cursus.country.actif:
            return Response({"error": "Ce cursus n'est pas disponible."}, status=404)

        officielles = Lesson.objects.filter(
            subject=OuterRef("pk"), statut=StatutContenu.VALIDE, origine=Origine.OFFICIEL, cursus=cursus,
        )
        matieres = (
            Subject.objects.filter(country=cursus.country)
            .annotate(
                nb_sessions=Coalesce(
                    Subquery(
                        officielles.values("subject").annotate(n=Count("pk", distinct=True)).values("n"),
                        output_field=IntegerField(),
                    ),
                    0,
                ),
            )
            .filter(nb_sessions__gt=0)
            .order_by("-nb_sessions", "label")
        )
        if (visibles := sujets_a_afficher(profil_actif(request), cursus.id)) is not None:
            matieres = matieres.filter(pk__in=visibles)
        return Response([
            {
                "code": s.code,
                "label": s.label,
                "nb_sessions": s.nb_sessions,
                "disponible": s.nb_sessions >= SEUIL_MINIMUM_THEMES_FREQUENTS,
            }
            for s in matieres
        ])


class ThemeExerciceLectureView(APIView):
    """
    Un exercice lu seul, depuis la liste d'un thème (ThemeExercicesView) : énoncé et
    corrigé découpés par question, chacune marquée si elle porte sur le thème
    (`sur_le_theme`) - le frontend la surligne et replie chaque corrigé séparément
    ("Essaie d'abord"). Sans ce mode, "Lire" ouvrait l'épreuve entière : l'élève
    atterrissait au milieu d'exercices sans rapport, et "Exercice suivant" le sortait
    du thème.

    Même contrôle d'accès que access.views.read_lesson (has_access sur la Lesson,
    vitrine comprise) ; sans accès, les énoncés restent servis - ils sont publics, voir
    preview_lesson - mais jamais le moindre corrigé.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, tag_id, exercise_id):
        exercise = get_object_or_404(
            Exercise.objects.select_related("lesson__subject__country").filter(
                statut=StatutContenu.VALIDE,
                lesson__in=Lesson.objects.visibles(),
            ),
            pk=exercise_id,
        )
        tag = get_object_or_404(Tag, pk=tag_id)
        lesson = exercise.lesson
        acces = has_access(request.user, lesson, profil_actif(request))
        profil = profil_actif(request) if request.user.is_authenticated else None

        if acces and profil is not None:
            LectureProgress.objects.update_or_create(profil=profil, lesson=lesson)
        trace = None if profil is None else ExerciceFait.objects.filter(profil=profil, exercise=exercise).first()
        fait = trace is not None

        # Intro/titre/points/texte complet exactement comme le lecteur les affiche
        # (repères de partie retirés, titre d'exercice unique allégé...) : on reprend
        # l'entrée de CET exercice plutôt que de refaire ces retouches ici.
        bloc = next((e for e in lesson.exercises_breakdown() if e["id"] == exercise.pk), None)
        if bloc is None:
            return Response({"error": "Exercice introuvable."}, status=404)

        questions = exercise_questions_breakdown(exercise)
        return Response({
            "exercise": {
                "id": exercise.pk,
                "numero_exercice": exercise.numero_exercice,
                "titre": bloc["titre"],
                "points": bloc["points"],
                "fait": fait,
                # Ce que l'élève a déclaré en avoir réussi (voir access.ExerciceFait.part_reussie).
                "part_reussie": trace.part_reussie if trace else None,
            },
            "lesson": {
                "slug": lesson.slug,
                "title": lesson.title,
                "year": lesson.year,
                "origine": lesson.origine,
                "subject_code": lesson.subject.code,
                "subject_label": lesson.subject.label,
                # « Noter ça » range la note dans le dossier de cette matière.
                "subject_id": lesson.subject_id,
                "introduction_markdown": lesson.introduction_markdown,
            },
            "theme": {"id": tag.pk, "name": tag.name},
            "has_access": acces,
            "enonce_intro_markdown": bloc["enonce_intro_markdown"],
            # null quand les Question ne recomposent plus le texte de l'exercice (voir
            # exercise_questions_breakdown) : le frontend affiche alors le bloc entier
            # ci-dessous, sans surlignage.
            "questions": None if questions is None else [
                {
                    "numero": q["numero"],
                    "enonce_markdown": q["enonce_markdown"],
                    "corrige_markdown": q["corrige_markdown"] if acces else None,
                    "sur_le_theme": tag.pk in q["theme_ids"],
                }
                for q in questions
            ],
            "enonce_markdown": bloc["enonce_markdown"],
            "corrige_markdown": bloc["corrige_markdown"] if acces else None,
        })


class ThemeExercicesView(APIView):
    """
    Exercices concernés par un thème donné, pour un (cursus, matière) - alimente le
    bouton "Exercices" à côté de chaque thème de ThemesFrequentsView (qui expose l'id
    du Tag nécessaire ici). Contrairement au classement, aucune restriction
    origine=OFFICIEL ni seuil minimum : l'objectif est de fournir un support
    d'entraînement concret, pas une statistique de fréquence à l'examen réel - un
    examen blanc qui traite le thème est tout aussi utile à pratiquer. Toujours
    AllowAny : chaque exercice porte son propre has_access (comme EpreuveCard), le
    frontend décide alors du lien (lecteur si accès, fiche détail sinon).
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request, cursus_id, tag_id):
        cursus = get_object_or_404(Cursus.objects.select_related("country"), pk=cursus_id)
        if not cursus.country.actif:
            return Response({"error": "Ce cursus n'est pas disponible."}, status=404)

        subject_code = request.query_params.get("subject")
        if not subject_code:
            return Response({"error": "subject est requis."}, status=400)
        subject = get_object_or_404(Subject, code=subject_code, country=cursus.country)
        tag = get_object_or_404(Tag, pk=tag_id)

        questions = (
            Question.objects.filter(
                themes=tag, exercise__lesson__statut=StatutContenu.VALIDE,
                exercise__lesson__subject=subject, exercise__lesson__cursus=cursus,
            )
            .select_related("exercise__lesson")
            .prefetch_related("exercise__lesson__cursus")
            .order_by("-exercise__lesson__year", "exercise__numero_exercice")
        )

        # Ensemble des cursus couverts par un abonnement actif, calculé une fois pour
        # tout l'appel plutôt qu'un has_access() par exercice distinct (jusqu'à
        # quelques dizaines sur ce corpus pour un (cursus, matière, thème) fréquenté) -
        # même correctif que catalog.serializers._HasAccessMixin.get_has_access, avec
        # lesson.cursus désormais prefetch_related ci-dessus pour que le court-circuit
        # "cursus vide" ne redéclenche pas non plus une requête par exercice.
        active_cursus_ids = bulk_active_subscription_cursus_ids(request.user, profil_actif(request))

        # Un exercice bavard peut porter le thème sur plusieurs de ses Question - une
        # seule entrée par exercice, jamais par question (même principe que
        # ThemesFrequentsView : l'unité pertinente pour l'élève est "un exercice à
        # pratiquer", pas chacune de ses sous-questions).
        # Exercices que cet élève a déclaré avoir traités (voir access.ExerciceFait) -
        # une seule requête pour toute la liste, jamais un test par ligne. C'est ce qui
        # transforme cette page d'un catalogue en file d'entraînement : sans lui,
        # l'élève ne sait pas où il en est sur 33 exercices et recommence au hasard.
        faits = set()
        profil = profil_actif(request) if request.user.is_authenticated else None
        if profil is not None:
            faits = set(
                ExerciceFait.objects.filter(profil=profil, exercise__lesson__in=[q.exercise.lesson_id for q in questions])
                .values_list("exercise_id", flat=True),
            )

        vus = set()
        exercices = []
        for question in questions:
            lesson = question.exercise.lesson
            cle = (lesson.id, question.exercise.numero_exercice)
            if cle in vus:
                continue
            vus.add(cle)
            if lesson.est_vitrine:
                lesson_has_access = True
            else:
                lesson_cursus_ids = [c.pk for c in lesson.cursus.all()]
                lesson_has_access = bool(active_cursus_ids) if not lesson_cursus_ids else any(
                    cid in active_cursus_ids for cid in lesson_cursus_ids
                )
            exercices.append({
                # L'id est ce qui permet de marquer l'exercice comme fait - le couple
                # (slug, numéro) ne suffit pas, c'est un libellé d'affichage.
                "exercise_id": question.exercise.pk,
                "lesson_slug": lesson.slug,
                "lesson_title": lesson.title,
                "lesson_year": lesson.year,
                "origine": lesson.origine,
                "numero_exercice": question.exercise.numero_exercice,
                "has_access": lesson_has_access,
                "fait": question.exercise.pk in faits,
            })

        # Les autres (examen, matière) où ce thème est traité : alimente le choix de
        # l'examen et de la matière sur la page, sans jamais proposer une combinaison
        # vide. Même filtre que la liste (VALIDE, toute origine), même pays.
        contextes = (
            Exercise.objects.filter(
                questions__themes=tag, lesson__statut=StatutContenu.VALIDE,
                lesson__subject__country=cursus.country, lesson__cursus__isnull=False,
            )
            .values("lesson__cursus", "lesson__subject__code", "lesson__subject__label")
            .annotate(nb=Count("pk", distinct=True))
            .order_by("-nb")
        )

        # Le(s) cours qui expliquent ce thème, pour relire la règle avant de s'entraîner (test élève 2026-10-24 :
        # la page d'un thème ne menait à aucun cours). Même lignée que la liste des cours (q_cours_du_cursus) ; à
        # défaut d'un cours portant le thème lui-même, ceux du même savoir officiel.
        cours_publies = Cours.objects.visibles().filter(subject=subject).filter(q_cours_du_cursus([cursus.pk]))
        candidats = list(cours_publies.filter(tags=tag).distinct().order_by("id")[:40])
        if not candidats and tag.savoir_officiel_id:
            candidats = list(
                cours_publies.filter(tags__savoir_officiel_id=tag.savoir_officiel_id).distinct().order_by("id")[:40],
            )
        # Un thème large (« Pythagore ») étiquette des cours très divers : ceux dont le titre le nomme passent d'abord.
        nom_theme = tag.name.split("(")[0].strip().lower()
        cours_du_theme = sorted(candidats, key=lambda c: (nom_theme not in c.titre.lower(), c.pk))[:3]

        return Response({
            "tag": tag.name,
            "cours": [
                {"slug": c.slug, "titre": c.titre, "duree_estimee_min": c.duree_estimee_min} for c in cours_du_theme
            ],
            "exercices": exercices,
            "total": len(exercices),
            "faits": sum(1 for e in exercices if e["fait"]),
            "contextes": [
                {
                    "cursus_id": c["lesson__cursus"],
                    "subject_code": c["lesson__subject__code"],
                    "subject_label": c["lesson__subject__label"],
                    "nb_exercices": c["nb"],
                }
                for c in contextes
            ],
        })
