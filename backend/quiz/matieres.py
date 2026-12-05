"""
Matières que passe un profil - ce qui distingue, pour le coach, une matière « de l'élève » d'une
matière simplement présente dans le cursus.

Au BEPC, au Probatoire et au BAC, la série fixe l'essentiel : sans choix, tout le cursus est « à l'élève » et
`Profil.matieres_passees` reste vide. Mais pas tout - une langue vivante sur deux, une option : l'élève peut alors
RETIRER ce qu'il ne passe pas (voir serie_fixe ; l'écran part de tout coché). Le GCE n'a pas de séries : un élève choisit ses matières
parmi celles du Board (6 à 11 au O Level, 5 au plus à l'A Level : voir REGLES_INSCRIPTION_GCE). Le plan du jour, les priorités, la progression et le
diagnostic se limitent alors à ce choix, ainsi que les listes de la bibliothèque (épreuves, cours,
pastilles de matière, voir sujets_a_afficher) - tant que le profil garde actif « voir seulement mes
matières » (`Profil.voir_seulement_mes_matieres`, une préférence d'affichage séparée de l'inscription).
La recherche reste ouverte à tout le cursus : on y nomme ce qu'on cherche. Rien n'est un contrôle d'accès :
un lien direct vers une épreuve d'une autre matière s'ouvre toujours.

Règle de repli, partout la même : un choix qui ne recoupe AUCUNE matière du périmètre considéré
(il porte sur un autre cursus, ou sur des matières sans contenu) est ignoré plutôt que de laisser
l'élève devant un plan vide.
"""
import logging
from collections import defaultdict

from django.conf import settings
from django.core.cache import caches
from django.db.models import Exists, OuterRef

from catalog.models import EXAMENS_GCE, Examen, Lesson, StatutContenu, Subject

from .models import CompetenceItem

logger = logging.getLogger(__name__)

# Matière qu'un examen a remplacée -> codes des matières qui l'ont remplacée. Au Cameroun, la Physique-Chimie du
# second cycle est devenue deux épreuves, Physique et Chimie. Ses anciens sujets (BAC D 1995-1997, BAC 2011 et 2017)
# restent consultables au catalogue, mais elle ne compte plus comme une matière de l'examen. Sinon elle tirait la
# séance du jour (« tombé dans 4 épreuves sur 4 » sur des sujets de 1995 à 2017, au coefficient 4 du BAC D), passait
# devant la SVT dans les priorités, et s'ajoutait à Physique et Chimie dans la liste des matières de l'élève (passes
# élève du 2026-12-04, BAC C, D et E, Probatoire E).
# Liste tenue à la main plutôt qu'une règle d'ancienneté : une matière sans sujet récent peut rester à l'examen
# (l'Histoire des BAC scientifiques, dont seuls les sujets récents manquent au corpus).
MATIERES_REMPLACEES = {"PHYSIQUE_CHIMIE": ("PHYSIQUE", "CHIMIE")}
_CLE_REMPLACEES = "matieres-remplacees:v1"

# Règles d'inscription du GCE Board, par niveau (camgceb.org, pages « GCE Ordinary Level » et « GCE Advanced Level »,
# relevées le 2026-10-15). Le O Level exige English Language, French et Mathematics, au moins 6 matières pour un
# candidat complet et au plus 11, la onzième étant Religious Studies. L'A Level en permet au plus 5, sans minimum
# ni matière obligatoire publiés. La page du O Level se contredit sur le minimum (elle cite aussi 4, pour qui ajoute
# des matières à un acquis) : 6 est retenu, « candidat complet ». Ces règles ne bloquent jamais : un élève peut avoir
# une inscription arrêtée par son établissement, voir avertissements_inscription.
REGLES_INSCRIPTION_GCE = {
    Examen.GCE_OL: {
        "minimum": 6, "maximum": 11,
        "obligatoires": ("GCE_ENGLISH", "GCE_FRENCH", "GCE_MATHS"),
        "derniere": "GCE_RELIGION",
    },
    Examen.GCE_AL: {"minimum": None, "maximum": 5, "obligatoires": (), "derniere": None},
}


def _choix(profil):
    """Les matières à ne montrer QUE : le choix du profil tant que « voir seulement mes matières » est actif,
    rien (donc tout le cursus) sinon. L'inscription elle-même (`matieres_passees`) n'est jamais touchée."""
    if profil is None or not profil.voir_seulement_mes_matieres:
        return frozenset()
    return frozenset(profil.matieres_passees.values_list("id", flat=True))


def sujets_a_afficher(profil, cursus_id):
    """
    Les identifiants de matières à garder dans une liste de la bibliothèque (épreuves, cours, pastilles de
    matière) de l'examen `cursus_id`, ou None quand rien ne se restreint : visiteur anonyme, interrupteur éteint,
    aucune matière choisie, examen autre que celui que prépare le profil, ou choix sans contenu sur cet examen
    (même règle de repli que restreindre_matieres : jamais une liste vide à cause d'un choix).
    """
    if profil is None or not cursus_id or not str(cursus_id).isdigit():
        return None
    # `User.cursus_prepare` est le champ lu partout (celui du profil n'en est que le point de départ, voir
    # users.views._realigner_cursus_prepare).
    cursus = profil.compte.cursus_prepare
    if cursus is None or cursus.id != int(cursus_id):
        return None
    return sujets_effectifs(profil, cursus)


def sujets_effectifs(profil, cursus):
    """
    Ce que la restriction garderait pour ce profil sur CE cursus (même règle que sujets_a_afficher, sans exiger que
    ce soit l'examen actif du compte) : sert à dire, depuis « Mes accès », ce que verrait un profil qui n'est pas
    le profil actif.
    """
    choix = _choix(profil)
    if not choix:
        return None
    gardees = choix & {m.id for m in matieres_disponibles(cursus)}
    return frozenset(gardees) or None


def restreindre_matieres(profil, subjects):
    """Les `subjects` (instances de Subject) que le profil passe ; tous si rien n'est choisi
    ou si le choix ne recoupe pas cette liste. L'ordre reçu est conservé."""
    subjects = list(subjects)
    choix = _choix(profil)
    if not choix:
        return subjects
    gardees = [s for s in subjects if s.id in choix]
    return gardees or subjects


def restreindre_items(profil, items):
    """Même règle pour des éléments portant `subject_id` (CompetenceItem du diagnostic)."""
    items = list(items)
    choix = _choix(profil)
    if not choix:
        return items
    gardes = [i for i in items if i.subject_id in choix]
    return gardes or items


def matieres_remplacees_par_cursus(cursus_liste):
    """
    {cursus_id: frozenset(subject_id)} : les matières que chaque examen a remplacées (MATIERES_REMPLACEES). Une
    matière n'y figure que là où l'une de ses remplaçantes a du contenu publié (épreuve ou quiz). Ailleurs, par
    exemple dans un pays où la Physique-Chimie reste une seule épreuve, elle reste une matière de l'examen.

    Le résultat ne change qu'à l'ingestion d'un lot : il est gardé dans le cache « parcours », avec la même durée
    que le classement des thèmes (settings.PARCOURS_CONTENU_CACHE_SECONDES, 0 dans les tests), et vidé avec lui
    (voir quiz.services.oublier_squelettes). Sans cache, trois requêtes quel que soit le nombre d'examens.
    """
    cursus_liste = [c for c in cursus_liste if c is not None]
    resultat, a_calculer = {}, []
    duree = settings.PARCOURS_CONTENU_CACHE_SECONDES
    for cursus in cursus_liste:
        en_cache = None
        if duree:
            try:
                en_cache = caches["parcours"].get(f"{_CLE_REMPLACEES}:{cursus.pk}")
            except Exception:
                logger.exception("Cache du parcours illisible")
        if en_cache is None:
            a_calculer.append(cursus)
        else:
            resultat[cursus.pk] = en_cache
    if a_calculer:
        calcules = _calculer_matieres_remplacees(a_calculer)
        resultat.update(calcules)
        if duree:
            for cursus_id, ids in calcules.items():
                try:
                    caches["parcours"].set(f"{_CLE_REMPLACEES}:{cursus_id}", ids, duree)
                except Exception:
                    logger.exception("Cache du parcours non écrit")
    return resultat


def _calculer_matieres_remplacees(cursus_liste):
    resultat = {c.pk: frozenset() for c in cursus_liste}
    codes = set(MATIERES_REMPLACEES) | {code for codes in MATIERES_REMPLACEES.values() for code in codes}
    par_pays = defaultdict(dict)  # country_id -> code -> subject_id
    for subject_id, country_id, code in Subject.objects.filter(
        country__in={c.country_id for c in cursus_liste}, code__in=codes,
    ).values_list("id", "country_id", "code"):
        par_pays[country_id][code] = subject_id
    remplacantes = {
        par_pays[c.country_id][code]
        for c in cursus_liste
        for ancienne, nouvelles in MATIERES_REMPLACEES.items()
        if ancienne in par_pays[c.country_id]
        for code in nouvelles
        if code in par_pays[c.country_id]
    }
    if not remplacantes:
        return resultat
    ids_cursus = list(resultat)
    avec_contenu = set(
        Lesson.cursus.through.objects.filter(
            cursus_id__in=ids_cursus, lesson__statut=StatutContenu.VALIDE, lesson__subject_id__in=remplacantes,
        ).values_list("cursus_id", "lesson__subject_id").distinct(),
    ) | set(
        CompetenceItem.cursus.through.objects.filter(
            cursus_id__in=ids_cursus, competenceitem__statut=StatutContenu.VALIDE,
            competenceitem__subject_id__in=remplacantes,
        ).values_list("cursus_id", "competenceitem__subject_id").distinct(),
    )
    for cursus in cursus_liste:
        sujets = par_pays[cursus.country_id]
        resultat[cursus.pk] = frozenset(
            sujets[ancienne]
            for ancienne, nouvelles in MATIERES_REMPLACEES.items()
            if ancienne in sujets
            and any((cursus.pk, sujets[code]) in avec_contenu for code in nouvelles if code in sujets)
        )
    return resultat


def matieres_remplacees(cursus):
    """Les identifiants des matières que CET examen a remplacées (voir matieres_remplacees_par_cursus)."""
    if cursus is None:
        return frozenset()
    return matieres_remplacees_par_cursus([cursus]).get(cursus.pk, frozenset())


def matieres_avec_epreuves(cursus):
    """Les matières de l'examen qui ont au moins une épreuve publiée, sans celles qu'il a remplacées : la base des
    priorités, de la note estimée et du rang des matières dans la séance du jour."""
    return (
        Subject.objects.filter(lessons__statut=StatutContenu.VALIDE, lessons__cursus=cursus)
        .exclude(pk__in=matieres_remplacees(cursus))
        .distinct()
    )


def matieres_disponibles(cursus):
    """Matières qu'un élève de ce cursus peut déclarer passer : celles qui ont du contenu publié
    (une épreuve, ou une banque de quiz) - proposer une matière vide ne mènerait nulle part. Une matière que
    l'examen a remplacée (voir MATIERES_REMPLACEES) n'en fait plus partie."""
    avec_epreuve = Exists(
        Lesson.objects.filter(subject=OuterRef("pk"), statut=StatutContenu.VALIDE, cursus=cursus),
    )
    avec_quiz = Exists(
        CompetenceItem.objects.filter(subject=OuterRef("pk"), statut=StatutContenu.VALIDE, cursus=cursus),
    )
    return list(
        Subject.objects.filter(country=cursus.country)
        .filter(avec_epreuve | avec_quiz)
        .exclude(pk__in=matieres_remplacees(cursus))
        .order_by("label"),
    )


def serie_fixe(cursus):
    """
    L'examen a-t-il une série qui fixe les matières (BEPC, Probatoire, BAC), par opposition au GCE où l'élève
    compose son inscription ? Dit à l'écran dans quel sens présenter le choix : tout coché, on retire ce qu'on ne
    passe pas - ou rien de coché, on choisit ce qu'on passe. Les règles de restriction, elles, sont les mêmes.
    """
    return cursus is not None and cursus.examen not in EXAMENS_GCE


def regles_inscription(cursus):
    """
    Les règles d'inscription du Board pour ce cursus (REGLES_INSCRIPTION_GCE), ou None. Seule la branche
    GÉNÉRALE du GCE en a : la branche technique relève d'un autre examen du Board (le TVE, aux règles propres).
    """
    if cursus is None or cursus.series_id is not None:
        return None
    regles = REGLES_INSCRIPTION_GCE.get(cursus.examen)
    return dict(regles) if regles else None


def matieres_officielles(cursus):
    """
    Les matières que le Board propose à ce niveau (Subject.codes_officiels), AVEC OU SANS contenu chez nous :
    c'est la liste de l'inscription, pas celle de l'étude. Vide hors branche générale du GCE.
    """
    if regles_inscription(cursus) is None:
        return []
    return list(
        Subject.objects.filter(country=cursus.country, codes_officiels__has_key=cursus.examen).order_by("label")
    )


def avertissements_inscription(cursus, subjects):
    """
    Ce qui, dans le choix `subjects`, s'écarte des règles du Board - jamais un refus, seulement de quoi prévenir
    l'élève. Un choix vide veut dire « pas encore déclaré » : aucun avertissement.

    Chaque avertissement : {"code": "minimum" | "maximum" | "obligatoire" | "derniere_matiere", ...}
    avec `attendu` et `actuel` pour les bornes, `matiere` (code Subject) pour les deux autres.
    """
    regles = regles_inscription(cursus)
    subjects = list(subjects)
    if regles is None or not subjects:
        return []
    codes = {s.code for s in subjects}
    n = len(codes)
    avertissements = []
    if regles["minimum"] is not None and n < regles["minimum"]:
        avertissements.append({"code": "minimum", "attendu": regles["minimum"], "actuel": n})
    if regles["maximum"] is not None and n > regles["maximum"]:
        avertissements.append({"code": "maximum", "attendu": regles["maximum"], "actuel": n})
    avertissements.extend(
        {"code": "obligatoire", "matiere": code} for code in regles["obligatoires"] if code not in codes
    )
    # Au O Level, la onzième matière doit être Religious Studies.
    if regles["derniere"] and n >= (regles["maximum"] or 0) and regles["derniere"] not in codes:
        avertissements.append({"code": "derniere_matiere", "matiere": regles["derniere"]})
    return avertissements
