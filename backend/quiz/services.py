import logging
import random
import re
import unicodedata
from collections import Counter, defaultdict, namedtuple
from functools import lru_cache
from datetime import timedelta

from django.conf import settings
from django.core.cache import caches
from django.db.models import Count, Q
from django.utils import timezone

from access.models import ExerciceFait, LectureProgress
from catalog.models import (
    Cours, Difficulte, Examen, ExamSession, Lesson, Origine, Question, StatutContenu, Subject, Tag, TypeReponse, q_cours_du_cursus,
)
from programme.models import Module, Savoir

from .gratuits import themes_gratuits_par_matiere
from .matieres import (
    matieres_avec_epreuves, matieres_remplacees, matieres_remplacees_par_cursus, restreindre_items,
    restreindre_matieres, sujets_effectifs,
)

logger = logging.getLogger(__name__)

# Miroir volontaire de lib/maitrise.ts SEUIL_MAITRISE (frontend) - resume_parcours a
# besoin de classer chaque savoir pour produire un histogramme (voir sa docstring), ce
# que construire_parcours ne fait jamais (il ne renvoie que des taux bruts, le
# classement restant une décision d'affichage). Aucun partage de constante possible
# entre les deux bases de code : si l'une change, l'autre doit suivre à la main.
SEUIL_MAITRISE = 70

# Sous ce nombre de réponses cumulées, un thème n'est ni "consolidé" ni "maîtrisé" : 1 réponse
# juste sur 1 fait 100 %, ce qui ne prouve rien. UNE seule définition pour l'anneau et les
# compteurs de progression (est_maitrise), le bilan de période et la trajectoire (quiz.bilan,
# quiz.accueil) : sans cela un thème pouvait être "maîtrisé" dans l'anneau sans être "consolidé"
# dans le bilan, ou l'inverse.
REPONSES_MIN_THEME_CONSOLIDE = 3

# construire_parcours : un Savoir peut être couvert par plusieurs Cours distincts (un
# Tag est partagé par plusieurs Cours, un Savoir porte plusieurs Tags) - jusqu'à
# plusieurs dizaines en pratique quand un tag est trop générique. Plafond d'affichage,
# pas une vérité pédagogique ("il n'y a que 3 cours utiles") : au-delà, c'est un signal
# de tagging à corriger côté données, pas une raison de charger une liste illimitée
# côté page.
PARCOURS_COURS_PAR_SAVOIR_MAX = 3

# Les seuls champs d'un Cours lus par construire_parcours (voir sa requête groupée).
_CoursCandidat = namedtuple("_CoursCandidat", "id slug titre sous_theme")

# Depuis le 2026-10-12, TOUS les parcours sont classés par thème (voir parcours_par_theme) : le
# Module→Savoir n'est plus qu'un repli pour une matière sans aucun thème. Les ensembles
# ci-dessous (SUBJECTS_PARCOURS_PAR_FREQUENCE, SUBJECTS_CORPUS_MINCE_PARCOURS,
# SUBJECTS_PARCOURS_PAR_FREQUENCE_EXAMENS) ne décident donc plus de QUOI classer mais des
# matières déjà validées une à une sur le corpus : elles restent la liste des matières qui
# portent le repère « Tombe souvent » du catalogue de cours (catalog.frequences_cours),
# où une fréquence sur 2 ou 3 épreuves sonnerait comme une fausse promesse.
#
# Historique : le classement des thèmes réels par fréquence d'examen remplaçait le Module→Savoir
# officiel matière par matière (voir project_parcours_par_frequence_conception_2026_09_14), par
# pilotage concret sur le corpus : Français/Philo/Histoire-Géo testaient une méthodologie sur des
# sujets renouvelés (BEPC Français : 94 tags, fréquence max 4 en septembre 2026, avant les
# ingestions d'octobre). PHYSIQUE_CHIMIE et PHYSIQUE_CHIMIE_TECH sont la même matière (4e/3e) sous
# deux codes historiques.
SUBJECTS_PARCOURS_PAR_FREQUENCE = {
    "MATHS", "PHYSIQUE", "CHIMIE", "SVT", "SCIENCES", "PHYSIQUE_CHIMIE", "PHYSIQUE_CHIMIE_TECH",
    # Filière technique (TI) : signal de fréquence traité comme pour les sciences.
    "PROGRAMMATION", "SYSTEMES_INFORMATION", "RESEAUX_SECURITE",
    # Informatique (tronc commun) : le programme officiel (15 savoirs au BEPC) ignore les
    # thèmes les plus tombés (algorithmique : 9 épreuves officielles BEPC sur 9). Régime
    # normal (épreuves officielles, seuil SEUIL_MINIMUM_THEMES_PARCOURS) : BEPC, BAC A/C/D/E
    # passent en mode thème ; les Probatoire (1 à 4 épreuves) restent en Module→Savoir.
    "INFORMATIQUE",
    # Éducation civique : aucun programme officiel n'existe pour cette matière (Module→Savoir
    # vide, 0 module), le classement des thèmes les plus tombés (31 épreuves officielles au
    # BEPC) est donc le seul parcours possible. Même régime normal que l'Informatique.
    "EDUCATION_CIVIQUE",
    # Géographie : depuis les ingestions du 2026-10-05, le BEPC (10 épreuves officielles), le
    # Probatoire C/D/E (11) et le BAC A/ABI (13) passent le seuil de SEUIL_MINIMUM_THEMES_PARCOURS
    # et sont classés par thème en régime normal (officielles seules, plancher d'occurrences).
    # Les cursus plus minces (BAC C/D/E/TI, Probatoire A et TI : 2 à 7 épreuves) renvoient None
    # et gardent le parcours Module→Savoir. Le régime « corpus mince » (aucun plancher) donnait
    # 208 thèmes au BEPC et 273 au Probatoire C/D/E : inexploitable.
    "GEOGRAPHIE",
    # Langues vivantes : mesuré le 2026-10-11 sur le corpus réel, l'Anglais (BEPC 9 épreuves
    # officielles, Probatoire A/C/D 24, BAC C/D 21) et l'Espagnol (BEPC 11, Probatoire A 8)
    # donnent 47 à 66 thèmes dont 80 à 95 % ont un cours ou un quiz. Les cursus sous le seuil
    # (Espagnol BAC, Allemand, ...) gardent le Module→Savoir. L'Allemand n'y est pas encore :
    # 21 thèmes sur 86 sans quiz ni cours en Probatoire A.
    "ANGLAIS", "ESPAGNOL",
}

# Matières classées par thème qui n'ont AUCUN programme officiel : leur classement est leur seul
# parcours, elles figurent donc aussi dans resume_parcours (« Ma progression »), qui ne retient
# sinon que les matières ayant un Module officiel pour le cursus.
SUBJECTS_PARCOURS_SANS_PROGRAMME = {"EDUCATION_CIVIQUE"}

# En dessous, le signal de fréquence n'est pas fiable - même seuil et même
# justification que catalog.views.SEUIL_MINIMUM_THEMES_FREQUENTS (mesuré sur SVT BAC
# D Cameroun : 5 épreuves en base, occurrence max 2, "tombé 2 fois sur 5" sonnerait
# comme une fausse promesse). Sous ce seuil, construire_parcours retombe sur
# l'affichage Module→Savoir habituel plutôt que d'afficher un classement peu fiable.
SEUIL_MINIMUM_THEMES_PARCOURS = 8

# Filière TI : corpus mince (1 à 6 épreuves par matière et cursus en base), le seuil
# général les renverrait tous au Module→Savoir. On classe quand même les thèmes, sans
# plancher d'occurrences (un thème vu une fois reste utile à réviser sur si peu d'épreuves).
SUBJECTS_CORPUS_MINCE_PARCOURS = {"PROGRAMMATION", "SYSTEMES_INFORMATION", "RESEAUX_SECURITE"}

# Matières classées par thème POUR CERTAINS EXAMENS SEULEMENT, en régime « corpus mince »
# (mêmes règles que SUBJECTS_CORPUS_MINCE_PARCOURS : les sujets zéro et blancs comptent, aucun
# plancher d'occurrences). Vide depuis le 2026-10-05 : la Géographie, seule concernée (BEPC avec
# 4 épreuves officielles), a rejoint SUBJECTS_PARCOURS_PAR_FREQUENCE une fois le corpus étoffé.
# Le mécanisme est conservé pour un futur examen au corpus trop mince pour le seuil de 8.
SUBJECTS_PARCOURS_PAR_THEME_EXAMENS = {}

# Matières classées par thème POUR CERTAINS EXAMENS SEULEMENT, en régime NORMAL (épreuves
# officielles seules, seuil SEUIL_MINIMUM_THEMES_PARCOURS, plancher d'occurrences). Histoire au
# BEPC : 10 épreuves officielles depuis le reclassement du 2026-10-12 des BEPC 2008/2017/2020
# (histoire pure, longtemps rangés sous HISTOIRE_GEO). Le Probatoire C/D/E/TI et le BAC, dont
# 40 à 75 % des thèmes n'ont ni quiz ni cours, gardent le parcours Module→Savoir.
#
# Français au BEPC : la décision de septembre 2026 (méthodologie sur des sujets renouvelés, 94 tags,
# fréquence max 4) ne tient plus sur le corpus du 2026-10-12 : 25 documents officiels 2014-2026
# (étude de texte, expression écrite, orthographe), 70 thèmes dont des notions de langue qui
# reviennent 6 à 11 fois (passé simple, connecteurs logiques, phrase complexe...). Les libellés
# de section et les thèmes de sujet de rédaction sont écartés par TAGS_BLOCKLIST_PAR_MATIERE.
SUBJECTS_PARCOURS_PAR_FREQUENCE_EXAMENS = {"HISTOIRE": {Examen.BEPC}, "FRANCAIS": {Examen.BEPC}}


def _classee_par_theme_pour_cet_examen(subject, cursus):
    return (
        cursus.examen in SUBJECTS_PARCOURS_PAR_THEME_EXAMENS.get(subject.code, ())
        or cursus.examen in SUBJECTS_PARCOURS_PAR_FREQUENCE_EXAMENS.get(subject.code, ())
    )


def _corpus_mince(subject, cursus):
    return (
        subject.code in SUBJECTS_CORPUS_MINCE_PARCOURS
        or cursus.examen in SUBJECTS_PARCOURS_PAR_THEME_EXAMENS.get(subject.code, ())
    )

# Fusion mécanique haute confiance (variantes grammaticales/de casse d'une même
# notion, jamais des familles parent-enfant - voir la règle de granularité
# "séparée" dans project_parcours_par_frequence_conception_2026_09_14) : variante ->
# forme canonique choisie. Tag.name est unique globalement (voir catalog.Tag), donc
# ces deux formes sont bien deux lignes distinctes en base à regrouper ici, jamais
# une redondance à corriger côté données.
TAGS_ALIAS_PARCOURS_FREQUENCE = {
    "identité remarquable": "identités remarquables",
    "vecteur": "vecteurs",
    "effectif": "effectifs",
    "fréquences": "fréquence",
    "système de deux équations": "système d'équations",
    "milieu d'un segment": "milieu",
    "mesure d'un angle": "mesure d'angle",
    "perpendicularité": "droites perpendiculaires",
    "théorème de Pythagore": "Pythagore",
    "équation produit": "équation produit nul",
    "règle du produit nul": "équation produit nul",
    "caryotype": "Caryotype",
    # Maths Terminale (BAC C/D) : mêmes notions écrites de deux façons (jamais
    # parent-enfant - "dérivée d'un produit" reste distinct de "dérivée").
    "dérivation": "dérivée",
    "représentation graphique": "tracé de courbe",
    "monotonie": "sens de variation",
    "variations": "sens de variation",
    "calcul d'aire": "aires",
    "tangente à une courbe": "Tangente",
    "intégrale": "calcul intégral",
    "noyau d'un endomorphisme": "noyau",
    "vecteurs colinéaires": "colinéarité",
    "convergence de suite": "convergence",
    "distance entre deux points": "distance",
    # Histoire (BEPC) : mêmes événements ou notions écrits de deux façons.
    "Seconde Guerre mondiale": "Deuxième Guerre mondiale",
    "Résistance africaine à la colonisation": "Résistance à la colonisation",
    "histoire coloniale du Cameroun": "Colonisation du Cameroun",
}

# Tags-poubelle à exclure du classement (jamais à fusionner : un nom de discipline
# utilisé comme tag ne désigne aucune notion précise à réviser) - mesuré sur PCT où
# "technologie" ressortait #3 du classement sans rien dire d'utile.
TAGS_BLOCKLIST_PARCOURS_FREQUENCE = {
    "technologie", "physique", "chimie", "mécanique", "électricité", "svt", "Cameroun",
    # Géographie : thèmes de MÉTHODE (comment présenter, exploiter ou rédiger), qui reviennent dans
    # presque toutes les épreuves sans nommer une notion à réviser - jamais quizzables en compétence
    # (voir catalog.ingestion._TAGS_STRUCTURELS_EXACTS pour leur exclusion de la sélection de quiz).
    "Vocabulaire géographique", "méthodologie de la copie d'examen", "présentation d'un problème",
    "exploitation de document", "commentaire de document", "Analyse documentaire",
    "présentation de documents", "fond de carte", "dissertation de géographie",
    "Production écrite argumentée", "cartographie thématique",
}

# Thèmes de MÉTHODE ou hors discipline à exclure du classement d'UNE matière seulement (la liste
# globale ci-dessus s'applique à toutes : « méthodologie » ou « situation-problème » désignent
# ailleurs une vraie notion). Histoire au BEPC, relevé du 2026-10-12 : ces thèmes reviennent d'une
# épreuve à l'autre sans nommer un chapitre à réviser, et « déforestation » (géographie) vient
# d'une situation-problème d'éducation civique.
TAGS_BLOCKLIST_PAR_MATIERE = {
    "HISTOIRE": {
        "vocabulaire historique", "frise chronologique", "Repérage dans le temps", "cause et conséquence",
        "méthodologie", "situation-problème", "déforestation",
    },
    # Français (BEPC), relevé du 2026-10-12 : libellés de section d'épreuve, sujets de rédaction
    # (thèmes de contenu, pas notions de langue).
    "FRANCAIS": {
        "expression écrite", "expression écrite BEPC", "compréhension de texte",
        "conseils de prévention", "conseils pratiques", "conséquences négatives",
    },
}

# Variantes d'une même notion, propres à UNE matière (« vocabulaire » désigne ailleurs, en Anglais par
# exemple, un autre classement) : même mécanique que TAGS_ALIAS_PARCOURS_FREQUENCE, jamais parent-enfant.
TAGS_ALIAS_PAR_MATIERE = {
    "FRANCAIS": {
        "vocabulaire": "lexique",
        "Titre d'un texte": "titre du texte",
        "relevé d'indices": "indices textuels",
        # « dérivation » désigne ici la formation des mots (préfixes, suffixes), pas le calcul de
        # dérivées : alias neutre qui l'empêche d'être absorbé par l'alias global des Maths.
        "dérivation": "dérivation",
    },
    # Physique GCE O Level : les lots d'annales ont nommé la même notion de plusieurs façons, chacune vue dans
    # une seule épreuve donc sous le plancher d'occurrences. Variantes d'une MÊME notion seulement ; les
    # sous-thèmes (« pulleys », « pressure in fluids », « speed of sound »...) restent séparés de leur parent.
    "GCE_PHYSICS": {
        "temperature scales": "thermometers and temperature scales",
        "temperature measurement": "thermometers and temperature scales",
        "moments of forces": "moments and equilibrium",
        "turning effect of forces": "moments and equilibrium",
    },
}

# Un thème qui n'est jamais retombé qu'une seule fois n'est justement pas un thème
# qui "revient" - mesuré sur BEPC Maths : sur 476 thèmes candidats après filtrage,
# 246 (plus de la moitié) n'apparaissent que dans une seule épreuve. Sans ce
# plancher, la liste se noierait dans du bruit et perdrait la promesse même du
# classement par fréquence.
PARCOURS_FREQUENCE_OCCURRENCES_MIN = 2

# Le plancher fixe de 2 laisse 250 à 380 thèmes sur les gros corpus de Maths (BAC C :
# 382, Probatoire C : 295), une liste qu'aucun élève ne parcourt jusqu'au bout. On
# relève donc le plancher, d'une occurrence à la fois, jusqu'à ramener la liste à
# ce plafond : la règle ne touche que les listes trop longues (BAC C : plancher 5,
# 101 thèmes ; Probatoire C : plancher 5, 99 thèmes) et laisse intacts les corpus
# déjà courts (BAC A, TI : plancher 2).
PARCOURS_FREQUENCE_THEMES_MAX = 130

from . import instantane, textes, xp
from .models import (
    CompetenceItem, ModeQuiz, ObjectifMatiere, OrigineSeance, QuizAnswer, QuizQuestion, QuizSession, ResultatDeclare,
    RevisionSchedule,
    SeanceJournaliere, StatutSeance,
)

# Répartition cible pour un test de niveau (mode DIAGNOSTIC) : couvrir tout le spectre
# de difficulté plutôt que de refléter la composition du catalogue (qui peut être
# majoritairement "moyenne" par exemple, ce qui donnerait un diagnostic peu discriminant).
_REPARTITION_DIAGNOSTIC = {
    Difficulte.FAIBLE: 0.4,
    Difficulte.MOYENNE: 0.4,
    Difficulte.ELEVEE: 0.2,
}

# Poids appliqué en mode PRATIQUE à un thème jamais pratiqué (ou à un utilisateur sans
# aucun historique) - ni favorisé ni pénalisé, un tirage qui doit se comporter comme un
# tirage uniforme classique tant qu'il n'y a rien à corriger.
_POIDS_THEME_NEUTRE = 1.0

# Paliers de la file de révision espacée (RevisionSchedule) : un thème raté revient
# demain, puis - à chaque réussite suivante, faite À L'ÉCHÉANCE - dans 3, 7, 16 puis 35 jours,
# avant de graduer hors de la file. Trois paliers jusqu'au 2026-11-14 (J+1, 3, 7) : un thème
# « gradué » à J+11 au bout de 11 jours n'était pas ancré pour un examen à six mois (audit
# produit R13). La file reste consultable d'un coup d'œil : un thème n'y figure que le jour
# de son échéance.
LEITNER_INTERVALS_JOURS = [1, 3, 7, 16, 35]

# Un thème solide dont la dernière réponse date de plus de 30 jours repasse en file (voir
# rafraichir_themes_anciens) : la maîtrise s'oublie, et le taux, lui, ne s'efface jamais.
JOURS_AVANT_RAFRAICHISSEMENT = 30
RAFRAICHISSEMENTS_MAX_PAR_JOUR = 2
PALIER_DE_RAFRAICHISSEMENT = 3  # J+16 en cas de réussite : le thème est connu, il ne repart pas de J+1


def _items_eligibles(cursus, subject=None, theme=None, savoir=None):
    """
    Source unique du Mode Quiz depuis la bascule : CompetenceItem, jamais
    catalog.Question. Contrairement à l'ancien pool (Question extraite d'un Exercise,
    filtrée après coup par Question.references_missing_figure faute de mieux), un
    CompetenceItem est écrit dès l'origine pour se suffire seul - aucun filtre de
    rattrapage n'est nécessaire ici : statut=VALIDE est la seule porte d'entrée.

    `savoir` (distinct de `theme`) : filtre par savoir officiel plutôt que par un Tag
    précis - un Savoir peut porter plusieurs Tags (voir programme.Savoir.tags), donc
    filtrer sur `theme__savoir_officiel` couvre tous les CompetenceItem du savoir
    plutôt que de forcer l'appelant à deviner lequel de ces Tags interroger. Sert le
    parcours (voir construire_parcours) : une étape s'y lance par Savoir, jamais par
    Tag brut.
    """
    qs = CompetenceItem.objects.filter(statut=StatutContenu.VALIDE, cursus=cursus).distinct()
    if not (subject or theme or savoir):
        # Un quiz sur tout l'examen (diagnostic, calibrage) ne pioche pas dans une matière qu'il a remplacée. Un
        # quiz demandé sur elle ou sur l'un de ses thèmes, depuis la recherche par exemple, reste possible.
        qs = qs.exclude(subject_id__in=matieres_remplacees(cursus))
    if subject:
        qs = qs.filter(subject=subject)
    if theme:
        qs = qs.filter(theme=theme)
    if savoir:
        qs = qs.filter(theme__savoir_officiel=savoir)
    items = list(qs)
    # Un thème sans compétence sous SON tag peut en avoir sous un autre tag du même savoir officiel : le classement des
    # thèmes (catalog.views.ThemesFrequentsView, `quiz_disponible`) l'annonce déjà disponible dans ce cas. Sans ce repli,
    # le bouton « Quiz » répondait « Aucune question disponible » pour un quiz affiché comme disponible (test élève
    # 2026-10-24, thème « théorème de Pythagore »).
    savoir_du_theme = getattr(theme, "savoir_officiel_id", None) if theme and not savoir else None
    if not items and savoir_du_theme:
        return _items_eligibles(cursus, subject=subject, savoir=savoir_du_theme)
    return items


def perimetre_est_vitrine(cursus, subject=None, theme=None, savoir=None):
    """
    True si le périmètre demandé (mêmes critères que _items_eligibles) est non vide et
    entièrement composé du quiz gratuit retenu pour sa matière dans ce cursus - seul cas où
    quiz.views.start_session accepte une session sans abonnement actif. Un seul thème est gratuit
    par (cursus, matière) : voir quiz.gratuits.themes_gratuits_par_matiere, qui le désigne. Un
    thème gratuit mais non retenu (un item vitrine partagé avec un autre cursus) ne se joue pas.
    Un périmètre trop large (ex. un subject entier dont un seul thème est gratuit) échoue
    intentionnellement : la vitrine ne doit jamais laisser filtrer du contenu payant
    mélangé à du contenu gratuit dans la même session.
    """
    items = _items_eligibles(cursus, subject=subject, theme=theme, savoir=savoir)
    if not items:
        return False
    retenus = {(g["subject"], g["theme"]) for g in themes_gratuits_par_matiere([cursus.id])}
    return all((item.subject_id, item.theme_id) in retenus for item in items)


def _selection_stratifiee_par_difficulte(items, n):
    """
    Pioche selon _REPARTITION_DIAGNOSTIC. Si une tranche de difficulté n'a pas assez
    d'items disponibles, complète avec les items restants des autres tranches plutôt
    que de renvoyer moins de n items - un test de niveau incomplet est moins utile
    qu'un test légèrement moins équilibré.
    """
    by_difficulte = {}
    for item in items:
        by_difficulte.setdefault(item.difficulte_estimee, []).append(item)
    for bucket in by_difficulte.values():
        random.shuffle(bucket)

    selection = []
    for difficulte, part in _REPARTITION_DIAGNOSTIC.items():
        cible = round(n * part)
        bucket = by_difficulte.get(difficulte, [])
        selection.extend(bucket[:cible])
        by_difficulte[difficulte] = bucket[cible:]

    if len(selection) < n:
        restants = [item for bucket in by_difficulte.values() for item in bucket]
        random.shuffle(restants)
        selection.extend(restants[: n - len(selection)])

    return selection[:n]


# Questions par matière dans un diagnostic d'accueil : trois, c'est le minimum qui
# donne un repère ("2 sur 3") sans prétendre à un niveau chiffré - voir
# quiz.priorites, qui n'affiche jamais un pourcentage sur si peu de réponses.
DIAGNOSTIC_QUESTIONS_PAR_MATIERE = 3


def _selection_diagnostic_par_matiere(items, n, cursus):
    """
    Diagnostic d'accueil : les matières qui pèsent le plus au diplôme, chacune sondée
    par DIAGNOSTIC_QUESTIONS_PAR_MATIERE questions, plutôt que n questions tirées dans
    tout le cursus au hasard.

    Le tirage global laissait une à deux réponses par matière : rien à en dire, et une
    matière à fort coefficient pouvait n'être interrogée qu'une fois - ou jamais. Ici
    chaque matière retenue donne un repère, et la restitution (voir quiz.priorites)
    peut dire quelque chose de vrai. Dans une matière, la difficulté reste stratifiée
    (voir _selection_stratifiee_par_difficulte). Les matières sont retenues par
    coefficient décroissant ; le départage par libellé garde le choix indépendant de
    l'ordre des lignes.

    Une matière qui a moins de questions que prévu donne ce qu'elle a, et le manque est
    comblé par les matières suivantes plutôt que de renvoyer un test raccourci. Les
    questions sont servies en alternant les matières, pour qu'un élève ne fasse pas
    trois maths de suite puis trois physiques.

    Retombe sur la stratification globale quand moins de deux matières ont des items :
    il n'y a alors rien à équilibrer.
    """
    par_matiere = defaultdict(list)
    for item in items:
        par_matiere[item.subject_id].append(item)
    if len(par_matiere) < 2:
        return _selection_stratifiee_par_difficulte(items, n)

    coefficients = _coefficient_par_subject(cursus)
    ordre = sorted(par_matiere, key=lambda sid: (-coefficients.get(sid, COEFFICIENT_PAR_DEFAUT), sid))

    retenues, choix, manque = [], {}, n
    for sid in ordre:
        if manque <= 0:
            break
        pris = _selection_stratifiee_par_difficulte(par_matiere[sid], min(DIAGNOSTIC_QUESTIONS_PAR_MATIERE, manque))
        choix[sid] = pris
        retenues.append(sid)
        manque -= len(pris)

    # Alternance : première question de chaque matière, puis la deuxième, etc.
    selection = []
    for rang in range(DIAGNOSTIC_QUESTIONS_PAR_MATIERE):
        for sid in retenues:
            if rang < len(choix[sid]):
                selection.append(choix[sid][rang])
    return selection[:n]


def _poids_par_theme(profil, cursus):
    """
    Poids par thème (id -> poids) favorisant, en mode PRATIQUE, les thèmes où
    l'utilisateur échoue le plus - à partir de son historique de réponses sur CE cursus
    uniquement (jamais tous cursus confondus : une faiblesse en Maths BAC C n'a pas de
    sens à reporter sur un autre cursus). Un thème absent du résultat (jamais pratiqué)
    doit être traité comme neutre par l'appelant (voir _POIDS_THEME_NEUTRE), pas comme
    exclu : ne rien avoir essayé n'est pas une faiblesse.

    Se limite aux réponses sourcées depuis un CompetenceItem : lui seul porte un thème
    unique et sans ambiguïté (contrairement à catalog.Question.themes, M2M, et de toute
    façon plus jamais tiré par generer_session depuis la bascule - voir QuizQuestion).
    """
    reponses = (
        QuizAnswer.objects.filter(
            quiz_question__session__profil=profil,
            quiz_question__session__cursus=cursus,
            quiz_question__competence_item__isnull=False,
            quiz_question__session__rejeu_de__isnull=True,  # D4 : un rejeu est neutre pour la maîtrise
            quiz_question__session__chrono_actif=False,  # neutre pour la maîtrise aussi (voir quiz.chrono)
        )
        .select_related("quiz_question__competence_item")
    )

    stats = {}
    for reponse in reponses:
        theme_id = reponse.quiz_question.competence_item.theme_id
        s = stats.setdefault(theme_id, {"total": 0, "reussies": 0})
        s["total"] += 1
        if reponse.est_correcte:
            s["reussies"] += 1

    poids = {}
    for theme_id, s in stats.items():
        taux_reussite = s["reussies"] / s["total"]
        # 1.7 à 0% de réussite, 0.3 à 100% - jamais 0 (un thème déjà maîtrisé reste
        # théoriquement tirable, la répétition espacée y trouvera sa place plus tard)
        # et jamais démesuré (un thème très en échec ne doit pas monopoliser toute la
        # séance au détriment de la couverture du reste du cursus).
        poids[theme_id] = 1.7 - 1.4 * taux_reussite
    return poids


def _selection_ponderee_par_theme(items, poids_par_theme, n):
    """
    Tirage sans remise pondéré (algorithme A-ES d'Efraimidis-Spirakis) : chaque item
    reçoit une clé aléatoire élevée à la puissance 1/poids de son thème, puis on garde
    les n clés les plus hautes. Une repondération continue plutôt qu'un simple "toujours
    les pires thèmes d'abord", qui figerait la séance sur les mêmes questions d'une
    session à l'autre.
    """
    cles = [
        (random.random() ** (1 / poids_par_theme.get(item.theme_id, _POIDS_THEME_NEUTRE)), item)
        for item in items
    ]
    cles.sort(key=lambda paire: paire[0], reverse=True)
    return [item for _, item in cles[:n]]


def _historique_des_items(profil, cursus):
    """
    item_id -> (jour de la DERNIÈRE réponse, réussie ?) pour ce profil sur ce cursus : ce que l'élève a déjà vu.

    Mêmes réponses que _poids_par_theme (items de compétence, rejeux exclus : un rejeu est neutre, il ne doit pas
    faire passer une question pour « déjà vue » ni pour « maîtrisée »). Une question servie mais jamais répondue
    n'y figure pas : elle n'a pas été vue.
    """
    reponses = (
        QuizAnswer.objects.filter(
            quiz_question__session__profil=profil,
            quiz_question__session__cursus=cursus,
            quiz_question__competence_item__isnull=False,
            quiz_question__session__rejeu_de__isnull=True,
            quiz_question__session__chrono_actif=False,  # neutre pour la maîtrise aussi (voir quiz.chrono)
        )
        .select_related("quiz_question__competence_item")
        .order_by("answered_at")
    )
    historique = {}
    for reponse in reponses:  # chronologique : la dernière réponse écrase les précédentes
        historique[reponse.quiz_question.competence_item_id] = (
            timezone.localtime(reponse.answered_at).date(), reponse.est_correcte,
        )
    return historique


def _paliers_de_reprise(items, historique, aujourdhui):
    """
    Range les items selon ce que l'élève en a fait. Retourne (jamais vues, ratées à revoir, réussies, ratées du jour) :
    les ratées lors d'un jour antérieur sont à revoir, celles du jour attendent le lendemain (comme le J+1 de la
    révision) ; les réussies sont triées de la réponse la plus ancienne à la plus récente (mélangées à égalité de jour).
    Servir les réussies dans l'ordre de leur dernière réponse fait des « tours » sans mémoire à stocker : une question
    réussie ne revient qu'après toutes les autres du périmètre. L'ordre de service est dans _selection_par_reprise.
    """
    jamais, a_revoir, reussies, recentes = [], [], [], []
    for item in items:
        derniere = historique.get(item.pk)
        if derniere is None:
            jamais.append(item)
        elif derniere[1]:
            reussies.append((derniere[0], item))
        elif derniere[0] < aujourdhui:
            a_revoir.append(item)
        else:
            recentes.append(item)
    random.shuffle(reussies)
    reussies.sort(key=lambda paire: paire[0])
    return jamais, a_revoir, [item for _, item in reussies], recentes


def _selection_par_reprise(items, historique, poids_par_theme, n, aujourdhui=None):
    """
    Tirage du mode pratique qui tient compte de ce que l'élève a déjà fait (voir _paliers_de_reprise) :
    un tiers de la séance (au moins une) est réservé aux ratées à revoir, le reste va aux questions jamais vues -
    tirées avec la pondération par thème habituelle -, puis, seulement si le périmètre n'en a plus assez, aux ratées
    restantes, aux ratées du jour, enfin aux réussies les plus anciennes (une réussie ne revient qu'une fois le périmètre
    épuisé : un tour fini, le suivant recommence par les plus anciennes). Une séance a toujours n questions quand le
    périmètre en a n : on complète plutôt que de renvoyer moins.
    Sans historique, tout est « jamais vu » et le tirage est celui d'avant.
    """
    jamais, a_revoir, reussies, recentes = _paliers_de_reprise(items, historique, aujourdhui or timezone.localdate())

    selection = _selection_ponderee_par_theme(a_revoir, poids_par_theme, min(len(a_revoir), max(1, n // 3)))
    deja = {item.pk for item in selection}
    selection += _selection_ponderee_par_theme(jamais, poids_par_theme, n - len(selection))
    if len(selection) < n:
        deja.update(item.pk for item in selection)
        restantes = [item for item in a_revoir if item.pk not in deja]
        selection += _selection_ponderee_par_theme(restantes, poids_par_theme, n - len(selection))
    if len(selection) < n:
        selection += _selection_ponderee_par_theme(recentes, poids_par_theme, n - len(selection))
    if len(selection) < n:
        selection += reussies[: n - len(selection)]
    random.shuffle(selection)  # les ratées à revoir ne doivent pas toutes ouvrir la séance
    return selection


def _preferer_non_reussies(items, historique, n):
    """
    Pour le diagnostic, qui mesure un niveau : on évite de reposer ce que l'élève a réussi, sans l'imposer. Sans exclusion
    stricte - si les autres ne suffisent pas à remplir n, on garde tout le périmètre.
    """
    frais = [item for item in items if not historique.get(item.pk, (None, False))[1]]
    return frais if len(frais) >= n else items


class AucuneQuestionPlusDure(ValueError):
    """Le périmètre existe mais n'a aucune question de difficulté moyenne ou élevée (voir `plus_dur`)."""


class AucuneQuestionPlusFacile(ValueError):
    """Le périmètre existe mais n'a aucune question de difficulté faible ou moyenne (voir `plus_facile`)."""


_RANG_DIFFICULTE = {Difficulte.FAIBLE: 0, Difficulte.MOYENNE: 1, Difficulte.ELEVEE: 2}


def ordonner_pour_jouer(items):
    """
    L'ordre dans lequel un élève rencontre les questions : les questions à choix d'abord (un toucher), les plus simples en tête,
    les questions à rédiger ensuite. Une première question « Difficile » à rédiger sur son brouillon fait quitter le quiz (passes
    élève du 2026-11-17, visiteur et abonné) ; une première question à toucher, courte, donne le premier succès tout de suite.
    Tri stable : à rang égal, le tirage reste tel quel. Ne change jamais QUELLES questions sont posées.
    """
    return sorted(
        items,
        key=lambda i: (i.type_reponse != TypeReponse.QCM, _RANG_DIFFICULTE.get(i.difficulte_estimee, 1)),
    )


def generer_session(profil, cursus, mode, subject=None, theme=None, savoir=None, n=10, plus_dur=False, plus_facile=False):
    """
    Sélectionne jusqu'à n CompetenceItem et crée une QuizSession. Lève ValueError si
    aucun item n'est éligible pour ces critères (pas encore de banque générée pour
    cette compétence/ce cursus) - à la vue de traduire en réponse HTTP appropriée. Ce
    ValueError est attendu tant que la banque CompetenceItem n'est pas encore peuplée
    pour un cursus/thème donné - ce n'est pas un bug, voir la discussion de bascule.

    mode=DIAGNOSTIC : répartition stratifiée par difficulté (voir
    _selection_stratifiee_par_difficulte). mode=PRATIQUE : tirage pondéré par thème
    selon le taux d'échec de l'utilisateur sur ce cursus (voir _poids_par_theme) - sans
    historique (première session, ou thème jamais pratiqué), retombe sur un poids
    neutre équivalent à l'ancien tirage uniforme.

    `savoir` : voir _items_eligibles - filtre alternatif à `theme`, utilisé pour
    lancer un quiz depuis une étape du parcours (voir construire_parcours).
    """
    items = _items_eligibles(cursus, subject=subject, theme=theme, savoir=savoir)
    if not items:
        raise ValueError("Aucune question disponible pour ces critères.")
    reservees = []
    if plus_dur and plus_facile:
        raise ValueError("plus_dur et plus_facile s'excluent.")
    if plus_facile:
        # « Même thème, plus accessible » (après un échec) : les questions faibles d'abord, complétées par les moyennes seulement
        # s'il n'y en a pas assez ; jamais une élevée - symétrique de plus_dur, pour que le bouton tienne sa promesse.
        faibles = [i for i in items if i.difficulte_estimee == Difficulte.FAIBLE]
        moyennes = [i for i in items if i.difficulte_estimee == Difficulte.MOYENNE]
        if len(faibles) >= n:
            items = faibles
        else:
            reservees, items, n = faibles, moyennes, n - len(faibles)
        if not items and not reservees:
            raise AucuneQuestionPlusFacile("Aucune question plus accessible pour ces critères.")
    if plus_dur:
        # « Même thème, en plus dur » : les questions élevées d'abord, complétées par les moyennes seulement s'il n'y en a
        # pas assez ; jamais une faible - sinon le bouton promettrait du plus dur et servirait du plus facile.
        elevees = [i for i in items if i.difficulte_estimee == Difficulte.ELEVEE]
        moyennes = [i for i in items if i.difficulte_estimee == Difficulte.MOYENNE]
        if len(elevees) >= n:
            items = elevees
        else:
            # Toutes les élevées sont servies (le tirage ne doit jamais en écarter une au profit d'une moyenne) ;
            # les moyennes ne font que compléter.
            reservees, items, n = elevees, moyennes, n - len(elevees)
        if not items and not reservees:
            raise AucuneQuestionPlusDure("Aucune question plus difficile pour ces critères.")

    historique = _historique_des_items(profil, cursus)
    if not items:
        selection = []  # plus_dur / plus_facile : les questions réservées suffisent à remplir la séance
    elif mode == ModeQuiz.DIAGNOSTIC:
        # Sans matière, thème ni savoir imposé : le diagnostic d'accueil, équilibré par
        # matière. Avec l'un des trois, on sonde déjà un périmètre précis.
        if subject or theme or savoir:
            selection = _selection_stratifiee_par_difficulte(_preferer_non_reussies(items, historique, n), n)
        else:
            restreints = restreindre_items(profil, items)
            selection = _selection_diagnostic_par_matiere(_preferer_non_reussies(restreints, historique, n), n, cursus)
    else:
        # Pratique : ce que l'élève a déjà fait compte (jamais vues d'abord, ratées qui reviennent, réussies en dernier).
        poids_par_theme = _poids_par_theme(profil, cursus)
        selection = _selection_par_reprise(items, historique, poids_par_theme, n)
    selection = list(reservees) + list(selection) if (plus_dur or plus_facile) else selection
    if not plus_dur:
        selection = ordonner_pour_jouer(selection)

    session = QuizSession.objects.create(profil=profil, cursus=cursus, subject=subject, theme=theme, mode=mode)
    creer_questions(session, selection)
    return session


def creer_questions(session, items):
    """
    Pose les questions d'une session dans l'ordre donné, chacune avec son instantané (voir
    quiz.instantane) - seul point de création des QuizQuestion, pour qu'aucune session ne
    naisse sans la copie figée de ce que l'élève va voir.
    """
    items = list(items)
    charges = CompetenceItem.objects.select_related("theme", "subject").in_bulk([item.pk for item in items])
    QuizQuestion.objects.bulk_create([
        QuizQuestion(
            session=session, competence_item=item, ordre=ordre, snapshot=instantane.figer_item(charges[item.pk]),
        )
        for ordre, item in enumerate(items, start=1)
    ])


def enregistrer_resultat_pour_revision(profil, cursus, subject, theme, correcte):
    """
    Fait avancer/reculer l'échéance de révision d'un thème (voir RevisionSchedule)
    selon le résultat d'une réponse de Quiz - seul appelant : quiz.views.answer_question,
    uniquement pour une réponse sourcée depuis un CompetenceItem (thème unique et sans
    ambiguïté, même restriction que _poids_par_theme).

    Échec : le thème revient DEMAIN, toujours - qu'il s'agisse d'une première alerte (suivi
    ouvert au palier 0) ou d'une rechute. Mais une rechute ne fait reculer que d'UN palier,
    une fois par jour : jusqu'au 2026-11-20, une seule erreur renvoyait au palier 0 un thème
    arrivé à J+35, et il fallait le regagner sur cinq séances (J+1, 3, 7, 16, 35) pour une
    étourderie (audit 14, M1). Désormais, réussi le lendemain, il reprend au palier qu'il
    avait ; raté de nouveau, il recule encore d'un cran - un thème réellement perdu redescend
    donc jusqu'en bas, un faux pas ne coûte qu'une vérification.

    Réussite : ne crée jamais de suivi pour un thème qui n'a jamais posé problème (rien
    à corriger) ; fait avancer d'un palier un thème déjà suivi - au dernier palier, une
    réussite de plus gradue le thème hors de la file plutôt que de le boucler
    indéfiniment.

    Une réussite ne compte qu'À L'ÉCHÉANCE (due_at atteinte) : c'est l'intervalle qui fait
    la révision espacée. Sans cette garde, chaque bonne réponse faisait avancer d'un palier
    - trois bonnes réponses dans le même quiz, juste après l'échec, sortaient le thème de la
    file le jour même, sans qu'il ait jamais été revu à J+1, J+3 ni J+7. Comme une avancée
    repousse l'échéance, un thème ne franchit aussi qu'un palier par jour.
    """
    schedule = RevisionSchedule.objects.filter(profil=profil, cursus=cursus, theme=theme).first()
    if not correcte:
        demain = timezone.localdate() + timedelta(days=LEITNER_INTERVALS_JOURS[0])
        if schedule is None:
            RevisionSchedule.objects.create(profil=profil, cursus=cursus, theme=theme, subject=subject, palier=0, due_at=demain)
            return
        # Déjà ramené à demain aujourd'hui par une autre erreur : deux fautes dans le même quiz ne font pas reculer de
        # deux paliers. Seul un échec du jour pose « dû demain » (une réussite repousse d'au moins trois jours).
        if schedule.due_at == demain and timezone.localtime(schedule.updated_at).date() == timezone.localdate():
            return
        schedule.subject = subject
        schedule.palier = max(schedule.palier - 1, 0)
        schedule.due_at = demain
        schedule.save(update_fields=["subject", "palier", "due_at", "updated_at"])
        return

    if not schedule:
        return
    if schedule.due_at > timezone.localdate():
        # Pas encore due : une réussite avant l'échéance ne prouve pas que le thème a tenu.
        return

    if schedule.palier >= len(LEITNER_INTERVALS_JOURS) - 1:
        schedule.delete()
        return

    schedule.palier += 1
    schedule.due_at = timezone.localdate() + timedelta(days=LEITNER_INTERVALS_JOURS[schedule.palier])
    schedule.save(update_fields=["palier", "due_at", "updated_at"])


def revisions_dues(profil, cursus=None):
    """
    Thèmes dont l'échéance de révision (voir RevisionSchedule) est aujourd'hui ou
    dépassée, du plus en retard au moins en retard (voir RevisionSchedule.Meta.ordering)
    - le plus urgent d'abord.
    """
    qs = (
        RevisionSchedule.objects.filter(profil=profil, due_at__lte=timezone.localdate())
        .select_related("cursus__series", "subject", "theme")
    )
    if cursus:
        qs = qs.filter(cursus=cursus)
    return qs


# Thèmes cités dans l'aperçu de demain : de quoi donner envie de revenir, pas une liste à lire.
APERCU_DEMAIN_THEMES_MAX = 2


def apercu_de_demain(profil, cursus):
    """
    Ce qui attendra l'élève DEMAIN, dit une fois sa séance du jour faite : les thèmes dont l'échéance de révision sera
    arrivée (les plus en retard d'abord) et le nombre de cartes de révision dues. Rien que des faits déjà écrits en base -
    jamais une prédiction de la séance : le thème servi demain dépend aussi de la rotation des matières et de ce que
    l'élève fera d'ici là, et annoncer un thème qui ne vient pas serait pire que se taire. Un thème dû demain, lui, le sera.
    """
    from .models import CarteRevue  # import local : quiz.cartes importe ce module

    demain = timezone.localdate() + timedelta(days=1)
    dus = (
        RevisionSchedule.objects.filter(profil=profil, cursus=cursus, due_at__lte=demain)
        .select_related("subject", "theme")
    )
    themes = [{"theme": s.theme.name, "subject_label": s.subject.label} for s in dus[:APERCU_DEMAIN_THEMES_MAX]]
    return {
        "themes": themes,
        "themes_total": dus.count(),
        "cartes": CarteRevue.objects.filter(profil=profil, due_at__lte=demain, cours__statut=StatutContenu.VALIDE).count(),
    }


def _qcm_de_copies(profil, cursus=None):
    """Les QCM des copies d'examen blanc qui comptent dans la maîtrise (voir quiz.copies et quiz.definitions)."""
    from .copies import reponses_qcm_de_copies

    return reponses_qcm_de_copies(profil, cursus)


def maitrise_par_theme(profil, cursus=None):
    """
    Vue d'ensemble de la maîtrise de l'utilisateur, thème par thème, à partir de la
    TOTALITÉ de son historique de réponses - contrairement à RevisionSchedule, qui ne
    suit que les thèmes actuellement en difficulté (et disparaît une fois un thème
    gradué, voir enregistrer_resultat_pour_revision), cette vue doit aussi montrer ce
    qui est déjà maîtrisé : "je progresse" est aussi motivant que "voilà mes lacunes".
    Alimente le tableau "Ma maîtrise" de la page Compte.

    Même restriction que _poids_par_theme/enregistrer_resultat_pour_revision : se
    limite aux réponses sourcées depuis un CompetenceItem (thème unique et sans
    ambiguïté). Triée du taux de réussite le plus faible au plus élevé - ce qui mérite
    le plus d'attention en premier, cohérent avec la file de révision.
    """
    reponses = (
        QuizAnswer.objects.filter(
            quiz_question__session__profil=profil, quiz_question__competence_item__isnull=False,
            quiz_question__session__rejeu_de__isnull=True,  # D4 : un rejeu est neutre pour la maîtrise
            quiz_question__session__chrono_actif=False,  # neutre pour la maîtrise aussi (voir quiz.chrono)
        )
        .select_related("quiz_question__competence_item__theme", "quiz_question__competence_item__subject")
    )
    if cursus:
        reponses = reponses.filter(quiz_question__session__cursus=cursus)

    lignes = [
        {
            "subject_id": item.subject_id, "subject_label": item.subject.label,
            "theme_id": item.theme_id, "theme": item.theme.name, "correcte": reponse.est_correcte,
        }
        for reponse in reponses
        for item in (reponse.quiz_question.competence_item,)
    ]
    lignes += _qcm_de_copies(profil, cursus)

    stats = {}
    for ligne in lignes:
        s = stats.setdefault((ligne["subject_id"], ligne["theme_id"]), {
            "subject_id": ligne["subject_id"],
            "subject_label": ligne["subject_label"],
            "theme_id": ligne["theme_id"],
            "theme": ligne["theme"],
            "total": 0,
            "reussies": 0,
        })
        s["total"] += 1
        if ligne["correcte"]:
            s["reussies"] += 1

    en_revision_qs = RevisionSchedule.objects.filter(profil=profil)
    if cursus:
        en_revision_qs = en_revision_qs.filter(cursus=cursus)
    themes_en_revision = set(en_revision_qs.values_list("theme_id", flat=True))

    for s in stats.values():
        s["taux"] = round(100 * s["reussies"] / s["total"])
        s["en_revision"] = s["theme_id"] in themes_en_revision

    return sorted(stats.values(), key=lambda s: s["taux"])


def _stats_par_savoir(profil, cursus=None):
    """
    Comme maitrise_par_theme, mais agrégée par programme.Savoir plutôt que par Tag -
    seule alimentation interne de construire_parcours (jamais exposée telle quelle en
    API, contrairement à maitrise_par_theme). Un Savoir peut porter plusieurs Tags
    (voir Savoir.tags, et le cas réel documenté dans _cours_pour_theme côté vues) :
    ce regroupement les fusionne, plutôt que de forcer l'appelant à recomposer un score
    par savoir à partir de plusieurs entrées de maitrise_par_theme. Seules les réponses
    dont le thème est déjà rattaché à un Savoir officiel comptent ici - un thème sans
    rattachement n'a, par construction, aucun savoir à créditer (même situation que
    _poids_par_theme/maitrise_par_theme pour l'historique catalog.Question, exclu pour
    la même raison de granularité fiable).

    Renvoie {savoir_id: {"total", "reussies"}} plutôt qu'une liste triée : construire_parcours doit
    pouvoir chercher le taux d'un savoir précis pendant qu'il parcourt le programme
    dans SON propre ordre (Module.ordre/Savoir.ordre), pas dans un ordre de tri par
    faiblesse qui n'a de sens que pour maitrise_par_theme.
    """
    reponses = (
        QuizAnswer.objects.filter(
            quiz_question__session__profil=profil,
            quiz_question__competence_item__isnull=False,
            quiz_question__competence_item__theme__savoir_officiel__isnull=False,
            quiz_question__session__rejeu_de__isnull=True,  # D4 : un rejeu est neutre pour la maîtrise
            quiz_question__session__chrono_actif=False,  # neutre pour la maîtrise aussi (voir quiz.chrono)
        )
        .select_related("quiz_question__competence_item__theme")
    )
    if cursus:
        reponses = reponses.filter(quiz_question__session__cursus=cursus)

    lignes = [(r.quiz_question.competence_item.theme.savoir_officiel_id, r.est_correcte) for r in reponses]
    lignes += [(c["savoir_id"], c["correcte"]) for c in _qcm_de_copies(profil, cursus) if c["savoir_id"] is not None]
    stats = {}
    for savoir_id, correcte in lignes:
        s = stats.setdefault(savoir_id, {"total": 0, "reussies": 0})
        s["total"] += 1
        if correcte:
            s["reussies"] += 1
    return stats


def maitrise_par_savoir(profil, cursus=None):
    """{savoir_id: taux} - voir _stats_par_savoir pour le périmètre des réponses comptées."""
    return {
        savoir_id: round(100 * s["reussies"] / s["total"])
        for savoir_id, s in _stats_par_savoir(profil, cursus=cursus).items()
    }


# R6 (audit 2026-11-13) : la jauge d'un thème a quatre crans, pour qu'un quiz la fasse avancer de façon visible.
# « solide » est exactement ce que est_maitrise appelait « maîtrisé » (les compteurs ne changent pas) ; « maîtrisé »
# demande en plus un échantillon plus large et un taux plus haut, pour qu'il se mérite.
NIVEAU_DECOUVERT, NIVEAU_EN_COURS, NIVEAU_SOLIDE, NIVEAU_MAITRISE = "decouvert", "en_cours", "solide", "maitrise"
NIVEAUX_THEME = (NIVEAU_DECOUVERT, NIVEAU_EN_COURS, NIVEAU_SOLIDE, NIVEAU_MAITRISE)
REPONSES_MIN_THEME_MAITRISE_PLEIN = 6
TAUX_THEME_MAITRISE_PLEIN = 85


def niveau_theme(taux, nb_reponses):
    """
    Cran de la jauge d'un thème : None (jamais tenté), « decouvert » (moins de REPONSES_MIN_THEME_CONSOLIDE réponses : le
    travail est compté, pas prouvé), « en_cours » (assez de réponses, taux sous le seuil), « solide » (= est_maitrise),
    « maitrise » (solide, avec au moins 6 réponses et 85 %).
    """
    if not nb_reponses or taux is None:
        return None
    if nb_reponses < REPONSES_MIN_THEME_CONSOLIDE:
        return NIVEAU_DECOUVERT
    if taux < SEUIL_MAITRISE:
        return NIVEAU_EN_COURS
    if nb_reponses >= REPONSES_MIN_THEME_MAITRISE_PLEIN and taux >= TAUX_THEME_MAITRISE_PLEIN:
        return NIVEAU_MAITRISE
    return NIVEAU_SOLIDE


def niveaux_avant_apres(session):
    """
    {theme_id: (niveau avant ce quiz, niveau après)} pour les thèmes de cette session, sur l'historique du profil dans le
    cursus (mêmes réponses que maitrise_par_theme). Vide pour un rejeu ou un quiz chronométré : ils sont neutres pour la
    maîtrise, donc ne font rien avancer. Alimente « en cours → solide » de l'écran de résultat.
    """
    if session.rejeu_de_id is not None or session.chrono_actif:
        return {}
    ids_session = set(session.quiz_questions.filter(competence_item__isnull=False).values_list("competence_item__theme_id", flat=True))
    if not ids_session:
        return {}
    reponses = QuizAnswer.objects.filter(
        quiz_question__session__profil=session.profil,
        quiz_question__session__cursus_id=session.cursus_id,
        quiz_question__competence_item__theme_id__in=ids_session,
        quiz_question__session__rejeu_de__isnull=True,
        quiz_question__session__chrono_actif=False,
    ).select_related("quiz_question__competence_item")  # est_correcte est une propriété : il faut l'objet
    stats = {}
    for reponse in reponses:
        theme_id = reponse.quiz_question.competence_item.theme_id
        s = stats.setdefault(theme_id, {"avant": [0, 0], "apres": [0, 0]})
        cumuls = [s["apres"]] if reponse.quiz_question.session_id == session.id else [s["avant"], s["apres"]]
        for c in cumuls:
            c[0] += 1
            c[1] += 1 if reponse.est_correcte else 0

    def niveau(c):
        return niveau_theme(round(100 * c[1] / c[0]) if c[0] else None, c[0])

    return {theme_id: (niveau(s["avant"]), niveau(s["apres"])) for theme_id, s in stats.items()}


def est_maitrise(taux, nb_reponses):
    """
    Un thème (ou un savoir) est-il « maîtrisé » ? LA définition de tous les compteurs (voir quiz.definitions).
    Le taux seul ne suffit pas : une unique
    bonne réponse donne 100 %, et le thème passait « maîtrisé » dans l'anneau et les
    compteurs de progression sur cette seule réponse. Même échantillon minimal que le
    « consolidé » du bilan et de la trajectoire (REPONSES_MIN_THEME_CONSOLIDE), pour que
    ces écrans comptent la même chose. En dessous, le thème reste « en cours » : le
    travail est compté, pas encore prouvé.

    Seule source de vérité : le frontend lit le champ `maitrise` que cette fonction
    alimente (voir construire_parcours), au lieu de refaire la comparaison au seuil.
    """
    return taux is not None and nb_reponses >= REPONSES_MIN_THEME_CONSOLIDE and taux >= SEUIL_MAITRISE


@lru_cache(maxsize=20000)
def _normaliser_pour_recherche(texte):
    """Minuscules sans accents, pour comparer un nom de thème à un titre de cours.

    Mémoïsée : fonction pure, appelée pour chaque (thème x cours candidat) de chaque matière
    par construire_parcours_par_frequence (~370 000 caractères normalisés sur un accueil)."""
    decompose = unicodedata.normalize("NFD", texte.lower())
    return "".join(ch for ch in decompose if unicodedata.category(ch) != "Mn")


def cours_prioritaires_du_theme(candidats, nom_theme):
    """
    Les cours à proposer pour un thème, du plus pertinent au moins pertinent (jusqu'ici : ordre des
    id, donc "ellipse" proposait un cours de probabilités) : le thème apparaît dans le titre, puis le
    cours sert le plus d'exercices de ce cursus, puis il est le plus ciblé (peu de tags), puis id pour
    la stabilité. Même dédoublonnage par sous_theme + plafond que construire_parcours - voir
    PARCOURS_COURS_PAR_SAVOIR_MAX. Les candidats portent `nb_rappels` et leurs tags préchargés.
    Partagé avec catalog.frequences_cours : un cours est « fréquent » exactement quand le parcours
    le propose pour un thème fréquent.
    """
    nom_normalise = _normaliser_pour_recherche(nom_theme)
    candidats = sorted(candidats, key=lambda c: (
        nom_normalise not in _normaliser_pour_recherche(f"{c.titre} {c.sous_theme or ''}"),
        -c.nb_rappels,
        len(c.tags.all()),
        c.id,
    ))
    cours_finaux, sous_themes_vus = [], set()
    for c in candidats:
        cle = c.sous_theme or c.slug
        if cle in sous_themes_vus:
            continue
        sous_themes_vus.add(cle)
        cours_finaux.append(c)
        if len(cours_finaux) >= PARCOURS_COURS_PAR_SAVOIR_MAX:
            break
    return cours_finaux


def plancher_occurrences(groupes, mince, nb_sessions):
    """Nombre minimal d'épreuves pour qu'un thème figure au classement : le plancher de base, relevé
    tant que le classement dépasserait PARCOURS_FREQUENCE_THEMES_MAX thèmes (corpus mince : aucun)."""
    plancher = 1 if mince else PARCOURS_FREQUENCE_OCCURRENCES_MIN
    if not mince:
        while (
            plancher < nb_sessions
            and sum(1 for g in groupes.values() if g["nb_epreuves"] >= plancher) > PARCOURS_FREQUENCE_THEMES_MAX
        ):
            plancher += 1
    return plancher


def groupes_par_frequence(cursus, subject, force_mince=False):
    """
    Première moitié de construire_parcours_par_frequence, SANS rien qui dépende d'un élève :
    les thèmes (catalog.Tag, regroupés par alias) d'un (cursus, subject) avec le nombre
    d'épreuves où chacun est tombé. Sert aussi au calcul des cours fréquents (voir
    catalog.frequences_cours), pour que le parcours et le badge « tombe souvent » ne puissent
    jamais compter deux fréquences différentes.

    Renvoie None si le corpus est trop mince pour un classement fiable
    (SEUIL_MINIMUM_THEMES_PARCOURS), sinon (mince, lessons, nb_sessions, groupes, tous_tag_ids) -
    `groupes` est vide quand aucun thème n'est tombé. Chaque groupe porte nom, tag_ids et
    nb_epreuves.

    `force_mince` impose le régime « corpus mince » (tous les sujets comptent, aucun seuil ni
    plancher) à une matière qui ne l'est pas d'office : c'est le repli de parcours_par_theme quand
    les épreuves officielles ne passent pas SEUIL_MINIMUM_THEMES_PARCOURS.
    """
    mince = _corpus_mince(subject, cursus) or force_mince
    lessons = Lesson.objects.filter(statut=StatutContenu.VALIDE, subject=subject, cursus=cursus)
    if not mince:
        # Corpus mince (TI) : les blancs/établissements comptent, sinon le Probatoire n'a aucune épreuve officielle.
        lessons = lessons.filter(origine=Origine.OFFICIEL)
    lessons = lessons.distinct()
    nb_sessions = lessons.count()
    if nb_sessions < (1 if mince else SEUIL_MINIMUM_THEMES_PARCOURS):
        return None

    tags_bruts = list(
        Tag.objects.filter(questions_as_theme__exercise__lesson__in=lessons)
        .exclude(name__in=TAGS_BLOCKLIST_PARCOURS_FREQUENCE | TAGS_BLOCKLIST_PAR_MATIERE.get(subject.code, set()))
        # (id, nom) distincts : sans cela le JOIN sur les questions renvoyait un Tag par question
        # qui le porte (des milliers de doublons instanciés pour rien, puis regroupés par id).
        .values_list("id", "name").distinct(),
    )
    if not tags_bruts:
        return mince, lessons, nb_sessions, {}, set()

    # Regroupement par alias : un groupe = une forme canonique + l'ensemble des ids
    # de Tag qui y renvoient (lui-même si le tag n'a pas d'alias connu).
    groupes = {}
    alias_matiere = TAGS_ALIAS_PAR_MATIERE.get(subject.code, {})
    for tag_id, tag_name in tags_bruts:
        canonique = alias_matiere.get(tag_name) or TAGS_ALIAS_PARCOURS_FREQUENCE.get(tag_name, tag_name)
        groupe = groupes.setdefault(canonique, {"nom": canonique, "tag_ids": set()})
        groupe["tag_ids"].add(tag_id)
    tous_tag_ids = {tid for g in groupes.values() for tid in g["tag_ids"]}

    # Fréquence par groupe = nb de Lesson distinctes couvertes par l'UNION de ses
    # tags (jamais la somme des fréquences individuelles, qui compterait deux fois
    # une épreuve mobilisant à la fois "vecteur" et "vecteurs"). Une seule requête
    # (lesson_id, tag_id) pour tous les tags candidats, recombinée en Python.
    tags_par_lesson = defaultdict(set)
    for lesson_id, tag_id in (
        Lesson.objects.filter(pk__in=lessons.values("pk"), exercises__questions__themes__id__in=tous_tag_ids)
        .values_list("id", "exercises__questions__themes__id")
        .distinct()
    ):
        tags_par_lesson[lesson_id].add(tag_id)
    for groupe in groupes.values():
        groupe["nb_epreuves"] = sum(
            1 for tags_de_la_lesson in tags_par_lesson.values() if tags_de_la_lesson & groupe["tag_ids"]
        )
    return mince, lessons, nb_sessions, groupes, tous_tag_ids


def construire_parcours_par_frequence(profil, cursus, subject, force_mince=False, progression=None):
    """
    Variante de construire_parcours pour SUBJECTS_PARCOURS_PAR_FREQUENCE : au lieu du
    programme officiel (Module→Savoir), classe les thèmes réels (catalog.Tag) par
    fréquence d'apparition dans les épreuves officielles du (cursus, subject) - voir
    project_parcours_par_frequence_conception_2026_09_14 pour la conception complète
    et son schéma de liaison validé.

    Renvoie None si le corpus est trop mince pour un classement fiable
    (SEUIL_MINIMUM_THEMES_PARCOURS) - à charge de l'appelant de retomber sur le
    Module→Savoir habituel plutôt que d'afficher un classement qui n'aurait pas de
    sens. Renvoie sinon une liste de dicts au même format qu'un
    module["savoirs"] de construire_parcours (id/numero/intitule/taux/en_revision/
    a_lu_le_cours/has_quiz/cours), avec des clés additives (theme_id, savoir_label,
    nb_epreuves, frequence_pct) qu'un consommateur du format existant peut ignorer -
    resume_parcours n'a besoin de rien de plus pour continuer à fonctionner sans
    modification.

    `Tag.savoir_officiel` est délibérément ignoré comme clé de jointure - démontré
    non fiable (90% des tags les plus fréquents pointent hors de la plage du
    cursus). Le pont retenu ici est entièrement basé sur des champs déjà fiables :
    Question.savoir_officiel (agrégé par thème, pour l'étiquette informative
    uniquement), la lignée Cours←RappelDeMethode←Exercise←Lesson.cursus (pour les
    cours), et CompetenceItem.theme+cursus (pour le quiz, déjà correctement scopé).

    Une seule requête par étape (jamais une boucle par thème candidat, qui serait un
    N+1 sur 400-600 tags par matière) : chaque étape calcule sa donnée pour TOUS les
    thèmes candidats d'un coup, puis les résultats sont recombinés en Python par
    groupe d'alias.

    En deux moitiés : ce qui ne dépend d'aucun élève (squelette_par_frequence, gardé en cache)
    et ce que cet élève a fait (progression_par_theme). `progression` permet à un appelant qui
    parcourt plusieurs matières (resume_parcours) de ne lire la seconde qu'une fois.
    """
    squelette = squelette_par_frequence(cursus, subject, force_mince=force_mince)
    if not squelette:
        # None (corpus trop mince pour un classement) ou [] (aucun thème tombé).
        return squelette
    if progression is None:
        progression = progression_par_theme(
            profil, cursus, {tag_id for theme in squelette for tag_id in theme["tag_ids"]},
        )
    stats_par_tag, tags_en_revision, tags_lus = progression

    resultat = []
    for theme in squelette:
        tag_ids = theme["tag_ids"]
        total = sum(stats_par_tag[tid]["total"] for tid in tag_ids if tid in stats_par_tag)
        reussies = sum(stats_par_tag[tid]["reussies"] for tid in tag_ids if tid in stats_par_tag)
        taux = round(100 * reussies / total) if total else None
        resultat.append({
            "id": theme["id"],
            "theme_id": theme["theme_id"],
            "numero": theme["numero"],
            "intitule": theme["intitule"],
            "savoir_label": theme["savoir_label"],
            "nb_epreuves": theme["nb_epreuves"],
            "frequence_pct": theme["frequence_pct"],
            "taux": taux,
            "nb_reponses": total,
            "maitrise": est_maitrise(taux, total),
            "niveau": niveau_theme(taux, total),
            "en_revision": bool(tag_ids & tags_en_revision),
            "a_lu_le_cours": bool(tag_ids & tags_lus),
            "has_quiz": theme["has_quiz"],
            # Copie : le squelette est partagé entre les élèves (voir squelette_par_frequence).
            "cours": [dict(cours) for cours in theme["cours"]],
        })
    return resultat


def progression_par_theme(profil, cursus, tag_ids=None):
    """
    Ce qu'un élève a fait, par thème (catalog.Tag) : la seconde moitié de
    construire_parcours_par_frequence, la seule qui dépende de lui. Renvoie
    (stats_par_tag, tags_en_revision, tags_lus).

    `tag_ids` restreint aux thèmes d'une matière (la page d'une matière). Sans lui, tout ce
    que l'élève a fait sur ce cursus est lu en une fois : c'est ce que fait resume_parcours,
    qui passe ensuite le même résultat à chaque matière, soit trois requêtes pour tout le
    résumé au lieu de trois par matière. Le résultat est le même dans les deux cas, parce que
    l'appelant ne lit que les thèmes de sa matière.
    """
    # Même source que maitrise_par_savoir (QuizAnswer via CompetenceItem), mais gardée par
    # Tag brut (avant regroupement par alias) puisque le thème EST le tag, pas un Savoir.
    reponses = QuizAnswer.objects.filter(
        quiz_question__session__profil=profil,
        quiz_question__session__cursus=cursus,
        quiz_question__session__rejeu_de__isnull=True,  # D4 : un rejeu est neutre pour la maîtrise
        quiz_question__session__chrono_actif=False,  # neutre pour la maîtrise aussi (voir quiz.chrono)
    )
    revisions = RevisionSchedule.objects.filter(profil=profil, cursus=cursus)
    lectures = LectureProgress.objects.filter(profil=profil)
    if tag_ids is None:
        # Une réponse d'avant la bascule vers CompetenceItem n'a pas de thème à créditer.
        reponses = reponses.filter(quiz_question__competence_item__isnull=False)
    else:
        reponses = reponses.filter(quiz_question__competence_item__theme_id__in=tag_ids)
        revisions = revisions.filter(theme_id__in=tag_ids)
        lectures = lectures.filter(cours__tags__id__in=tag_ids)

    lignes = [
        (r.quiz_question.competence_item.theme_id, r.est_correcte)
        for r in reponses.select_related("quiz_question__competence_item")
    ]
    copies = _qcm_de_copies(profil, cursus)
    if tag_ids is not None:
        demandes = set(tag_ids)
        copies = [c for c in copies if c["theme_id"] in demandes]
    lignes += [(c["theme_id"], c["correcte"]) for c in copies]
    stats_par_tag = defaultdict(lambda: {"total": 0, "reussies": 0})
    for theme_id, correcte in lignes:
        s = stats_par_tag[theme_id]
        s["total"] += 1
        if correcte:
            s["reussies"] += 1
    tags_en_revision = set(revisions.values_list("theme_id", flat=True))
    tags_lus = set(lectures.values_list("cours__tags__id", flat=True))
    return stats_par_tag, tags_en_revision, tags_lus


# Préfixe des clés du cache du squelette. À incrémenter si la forme d'une entrée change.
_CLE_SQUELETTE = "parcours-squelette:v1"


def squelette_par_frequence(cursus, subject, force_mince=False):
    """
    Le classement des thèmes d'un (cursus, matière) SANS rien qui dépende d'un élève : nom,
    fréquence, savoir dominant, présence d'un quiz, cours proposés. Même valeur pour tous les
    élèves de ce cursus, donc gardée en cache (settings.PARCOURS_CONTENU_CACHE_SECONDES ; 0 le
    désactive, c'est le cas des tests). Le cache « parcours » est un dossier de fichiers, commun
    aux processus du serveur ; il est vidé quand un lot de contenu est appliqué (oublier_squelettes).

    Pourquoi un cache : l'accueil d'un abonné appelle resume_parcours, qui construit ce
    classement pour chacune de ses matières. Mesuré le 2026-11-16 sur un élève du BEPC
    (11 matières) : 172 requêtes SQL et environ une seconde, dont 86 % ici, pour un contenu
    qui ne change qu'à l'ingestion d'un lot. Conséquence assumée : un thème, un quiz ou un
    cours modifié hors d'un lot (dans l'admin) met jusqu'à cette durée à apparaître dans le parcours.

    Renvoie None (corpus trop mince), [] (aucun thème tombé) ou la liste des thèmes, chacun
    avec ses `tag_ids` (les Tag regroupés par alias), que construire_parcours_par_frequence
    croise avec la progression de l'élève. La liste rendue est partagée : ne jamais la modifier.
    """
    duree = settings.PARCOURS_CONTENU_CACHE_SECONDES
    if not duree:
        return _calculer_squelette_par_frequence(cursus, subject, force_mince)
    cle = f"{_CLE_SQUELETTE}:{cursus.pk}:{subject.pk}:{int(bool(force_mince))}"
    # Rangé dans un tuple : None est une valeur légitime, à distinguer d'une clé absente.
    # Un cache illisible ou plein ne doit jamais empêcher l'accueil de s'afficher : on calcule, comme avant.
    try:
        en_cache = caches["parcours"].get(cle)
    except Exception:
        logger.exception("Cache du parcours illisible")
        en_cache = None
    if en_cache is None:
        en_cache = (_calculer_squelette_par_frequence(cursus, subject, force_mince),)
        try:
            caches["parcours"].set(cle, en_cache, duree)
        except Exception:
            logger.exception("Cache du parcours non écrit")
    return en_cache[0]


def oublier_squelettes():
    """Vide le cache de squelette_par_frequence. Appelé quand un lot de contenu vient d'être appliqué
    (voir synchro.moteur) : les thèmes, quiz et cours qu'il apporte apparaissent alors tout de suite
    dans le parcours, sans attendre la fin de la durée de cache. Ne lève jamais."""
    try:
        caches["parcours"].clear()
    except Exception:
        logger.exception("Cache du parcours non vidé")


def _calculer_squelette_par_frequence(cursus, subject, force_mince=False):
    """Le calcul derrière squelette_par_frequence, sans cache. Voir construire_parcours_par_frequence
    pour le schéma de liaison (une seule requête par étape, jamais une boucle par thème)."""
    contexte = groupes_par_frequence(cursus, subject, force_mince=force_mince)
    if contexte is None:
        return None
    mince, lessons, nb_sessions, groupes, tous_tag_ids = contexte
    if not groupes:
        return []

    # Étiquette de savoir informative (jamais une clé de jointure) : le savoir
    # dominant parmi les Question.savoir_officiel déjà rattachées à ce thème sur ce
    # (cursus, subject) - voir campagne de rattachement. Un thème sans savoir
    # dominant (transversal ou hors référentiel, ex. calorimétrie) reste affiché
    # sans étiquette plutôt que d'être exclu.
    savoir_counts_par_tag = defaultdict(Counter)
    for tag_id, savoir_id in (
        Question.objects.filter(
            themes__id__in=tous_tag_ids, exercise__lesson__in=lessons, savoir_officiel__isnull=False,
        )
        .values_list("themes__id", "savoir_officiel_id")
    ):
        savoir_counts_par_tag[tag_id][savoir_id] += 1
    for groupe in groupes.values():
        compteur = Counter()
        for tag_id in groupe["tag_ids"]:
            compteur.update(savoir_counts_par_tag.get(tag_id, {}))
        groupe["savoir_id"] = compteur.most_common(1)[0][0] if compteur else None
    savoirs_par_id = {
        s.id: s for s in Savoir.objects.filter(id__in={g["savoir_id"] for g in groupes.values() if g["savoir_id"]})
    }

    # Thème -> Quiz : direct et déjà fiable (voir docstring ci-dessus).
    tags_avec_quiz = set(
        CompetenceItem.objects.filter(
            theme_id__in=tous_tag_ids, cursus=cursus, statut=StatutContenu.VALIDE,
        ).values_list("theme_id", flat=True),
    )

    # Thème -> Cours : Cours.cursus est vide en pratique (voir la conception) - le
    # vrai signal est la lignée vers l'Exercise source de son RappelDeMethode.
    cours_par_tag_id = defaultdict(list)
    for cours in (
        Cours.objects.visibles()
        .filter(subject=subject, tags__id__in=tous_tag_ids, rappels_source__exercise__lesson__cursus=cursus)
        .annotate(nb_rappels=Count("rappels_source", distinct=True))
        .prefetch_related("tags")
        # Les seuls champs lus plus bas. Sans only(), le DISTINCT comparait aussi
        # sections_raw (le cours entier) ligne à ligne : ~185 ms sur les Maths de
        # Terminale, soit la moitié du temps de toute la page Ma progression.
        .only("id", "slug", "titre", "sous_theme")
        .distinct()
    ):
        for tag in cours.tags.all():
            if tag.id in tous_tag_ids:
                cours_par_tag_id[tag.id].append(cours)

    plancher = plancher_occurrences(groupes, mince, nb_sessions)

    resultat = []
    for groupe in groupes.values():
        if groupe["nb_epreuves"] < plancher:
            continue
        tag_ids = groupe["tag_ids"]

        # Même dédoublonnage par sous_theme + plafond que construire_parcours -
        # voir PARCOURS_COURS_PAR_SAVOIR_MAX.
        candidats, vus = [], set()
        for tid in tag_ids:
            for c in cours_par_tag_id.get(tid, []):
                if c.id not in vus:
                    vus.add(c.id)
                    candidats.append(c)
        cours_finaux = cours_prioritaires_du_theme(candidats, groupe["nom"])

        savoir = savoirs_par_id.get(groupe["savoir_id"])
        theme_id = min(tag_ids)

        resultat.append({
            "id": theme_id,
            "theme_id": theme_id,
            "tag_ids": frozenset(tag_ids),
            "numero": "",
            "intitule": groupe["nom"],
            "savoir_label": savoir.intitule if savoir else None,
            "nb_epreuves": groupe["nb_epreuves"],
            "frequence_pct": round(100 * groupe["nb_epreuves"] / nb_sessions),
            "has_quiz": bool(tag_ids & tags_avec_quiz),
            "cours": [{"slug": c.slug, "titre": c.titre, "sous_theme": c.sous_theme} for c in cours_finaux],
        })

    resultat.sort(key=lambda d: (-d["nb_epreuves"], d["intitule"]))
    for index, item in enumerate(resultat):
        item["numero"] = str(index + 1)
    return resultat


def parcours_par_theme(profil, cursus, subject, progression=None):
    """
    Les thèmes classés d'un (cursus, matière), quelle que soit la matière : le parcours de
    TOUTES les matières est par thème, le Module→Savoir n'étant plus qu'un repli.

    Régime normal (épreuves officielles seules, seuil SEUIL_MINIMUM_THEMES_PARCOURS, plancher
    d'occurrences) tant que le corpus l'autorise ; en dessous, régime « corpus mince » (tous les
    sujets comptent, aucun plancher) plutôt qu'un retour au programme, qui n'existe pas pour
    la plupart de ces matières (Histoire, Littérature, Allemand, Espagnol au BAC...). Les thèmes
    sans quiz ni cours restent dans la liste : c'est au frontend de les masquer par défaut.

    Renvoie None quand aucun thème n'est tombé (matière sans question étiquetée : EPS, dessin) -
    l'appelant retombe alors sur le programme.
    """
    themes = construire_parcours_par_frequence(profil, cursus, subject, progression=progression)
    if themes is None:
        themes = construire_parcours_par_frequence(
            profil, cursus, subject, force_mince=True, progression=progression,
        )
    return themes or None


def construire_parcours(profil, cursus, subject, progression=None):
    """
    Vue séquencée du programme officiel (voir programme.Module/Savoir) pour un
    cursus/matière donnés, enrichie savoir par savoir avec la progression réelle de
    l'utilisateur - alimente GET /quiz/parcours/. Contrairement à maitrise_par_theme/
    revisions_dues (vues plates, sans notion d'ordre), c'est la structure du
    programme officiel qui organise l'affichage (Module.ordre, Savoir.ordre, déjà
    fiables - voir programme.Module) ; la progression de l'élève ne fait qu'annoter
    chaque étape.

    Ne filtre RIEN sur le contenu disponible : un Savoir sans Cours ni CompetenceItem
    apparaît quand même (`cours=[]`, `has_quiz=False`) plutôt que d'être masqué - la
    structure du programme doit rester visible même incomplète (cas du BEPC
    aujourd'hui), pas seulement les savoirs déjà couverts. C'est au frontend de
    griser une étape sans contenu, jamais à cette fonction de la faire disparaître.

    Remplace entièrement cette vue, pour toutes les matières, par un classement des thèmes
    réels par fréquence d'examen (voir parcours_par_theme) - repris dans un unique
    pseudo-module pour que resume_parcours (qui ne lit que module["savoirs"]) continue de
    fonctionner sans changement. Ne retombe sur le Module→Savoir que si aucun thème n'est
    tombé pour ce cursus (matière sans question étiquetée).
    """
    themes = parcours_par_theme(profil, cursus, subject, progression=progression)
    if themes is not None:
        return [{
            "numero": "",
            # Dans la langue du cursus : l'élève du GCE lisait ce titre en français (test élève Gogo).
            "titre": textes.texte("parcours.titre_themes", textes.langue_de(cursus)),
            "savoirs": themes,
        }]

    stats_par_savoir = _stats_par_savoir(profil, cursus=cursus)
    taux_par_savoir = {sid: round(100 * st["reussies"] / st["total"]) for sid, st in stats_par_savoir.items()}
    savoir_ids_en_revision = set(
        RevisionSchedule.objects.filter(profil=profil, cursus=cursus, theme__savoir_officiel__isnull=False)
        .values_list("theme__savoir_officiel_id", flat=True)
    )
    savoir_ids_lus = set(
        LectureProgress.objects.filter(profil=profil, cours__tags__savoir_officiel__isnull=False)
        .values_list("cours__tags__savoir_officiel_id", flat=True)
    )
    savoir_ids_avec_quiz = set(
        CompetenceItem.objects.filter(
            statut=StatutContenu.VALIDE, cursus=cursus, theme__savoir_officiel__isnull=False,
        )
        .values_list("theme__savoir_officiel_id", flat=True)
    )

    modules = Module.objects.filter(subject=subject, cursus=cursus).prefetch_related("savoirs").distinct()

    # Un seul aller-retour pour tous les savoirs de la matière (et non une requête par savoir :
    # 54 requêtes identiques, ~300 ms, sur l'accueil d'un abonné qui appelle ce parcours pour
    # chaque matière via resume_parcours). Même filtre, même ordre (id) et même fenêtre de
    # candidats par savoir que la requête unitaire qu'elle remplace.
    savoir_ids = {savoir.id for module in modules for savoir in module.savoirs.all()}
    candidats_par_savoir = defaultdict(list)
    if savoir_ids:
        for savoir_id, cours_id, slug, titre, sous_theme in (
            Cours.objects.visibles()
            .filter(subject=subject, tags__savoir_officiel__in=savoir_ids)
            .filter(q_cours_du_cursus([cursus.id]))
            # values_list : le DISTINCT ne compare que ces champs, jamais le contenu du cours.
            .values_list("tags__savoir_officiel_id", "id", "slug", "titre", "sous_theme")
            .distinct()
            .order_by("tags__savoir_officiel_id", "id")
        ):
            candidats = candidats_par_savoir[savoir_id]
            if len(candidats) < PARCOURS_COURS_PAR_SAVOIR_MAX * 3:
                candidats.append(_CoursCandidat(cours_id, slug, titre, sous_theme))

    parcours = []
    for module in modules:
        savoirs_payload = []
        for savoir in module.savoirs.all():
            # Tous les Cours publiés qui couvrent ce savoir (voir Cours.tags ->
            # Tag.savoir_officiel) - même relation que le niveau 2 de
            # quiz.views._cours_pour_theme, ici interrogée directement par
            # Savoir plutôt que déduite d'un CompetenceItem particulier. Plusieurs
            # cours distincts sont légitimes (voir PARCOURS_COURS_PAR_SAVOIR_MAX) :
            # l'assimilation d'un savoir peut demander plus d'une leçon.
            #
            # Fenêtre de candidats plus large que le plafond final : deux Cours
            # distincts partagent parfois le même sous_theme (ex. deux exercices
            # différents sur "Nombres complexes - similitudes") - les afficher tels
            # quels produirait deux boutons visuellement identiques mais menant à des
            # pages différentes. On sur-récupère un peu pour dédupliquer sur
            # sous_theme avant de plafonner, sans pour autant charger tous les
            # candidats (jusqu'à plusieurs centaines dans les cas de tag trop
            # générique - voir la note sur PARCOURS_COURS_PAR_SAVOIR_MAX).
            candidats_bruts = candidats_par_savoir.get(savoir.id, ())
            cours_candidats = []
            sous_themes_vus = set()
            for c in candidats_bruts:
                # Clé de dédoublonnage = sous_theme quand renseigné (c'est lui qui
                # s'affiche) ; à défaut le slug, pour ne jamais fusionner deux cours
                # sans sous_theme entre eux (ils n'ont alors rien de visuellement
                # identique à dédupliquer).
                cle = c.sous_theme or c.slug
                if cle in sous_themes_vus:
                    continue
                sous_themes_vus.add(cle)
                cours_candidats.append(c)
                if len(cours_candidats) >= PARCOURS_COURS_PAR_SAVOIR_MAX:
                    break
            savoirs_payload.append({
                "id": savoir.id,
                "numero": savoir.numero,
                "intitule": savoir.intitule,
                # None (jamais tenté) distingué de 0% (tenté, en échec) - la vue
                # d'ensemble doit savoir laquelle des deux situations elle affiche.
                "taux": taux_par_savoir.get(savoir.id),
                # Combien de réponses portent ce taux, et s'il vaut « maîtrisé » (voir est_maitrise).
                "nb_reponses": stats_par_savoir.get(savoir.id, {}).get("total", 0),
                "maitrise": est_maitrise(
                    taux_par_savoir.get(savoir.id), stats_par_savoir.get(savoir.id, {}).get("total", 0),
                ),
                "niveau": niveau_theme(taux_par_savoir.get(savoir.id), stats_par_savoir.get(savoir.id, {}).get("total", 0)),
                "en_revision": savoir.id in savoir_ids_en_revision,
                "a_lu_le_cours": savoir.id in savoir_ids_lus,
                "has_quiz": savoir.id in savoir_ids_avec_quiz,
                "cours": [
                    {"slug": c.slug, "titre": c.titre, "sous_theme": c.sous_theme} for c in cours_candidats
                ],
            })
        parcours.append({"numero": module.numero, "titre": module.titre, "savoirs": savoirs_payload})
    return parcours


def resume_parcours(profil, cursus):
    """
    Une ligne par matière ayant un programme officiel pour ce cursus (voir
    programme.Module.cursus), réduite à un histogramme de statuts par savoir -
    alimente le tableau de bord GET /quiz/parcours/resume/, point d'entrée
    "toutes tes matières" au-dessus du détail séquencé (construire_parcours).

    Réutilise construire_parcours tel quel plutôt que de dupliquer sa logique de
    jointure Module/Savoir/maîtrise/Cours : au volume actuel (quelques dizaines de
    savoirs par matière, une poignée de matières par cursus), le coût redondant est
    négligeable et ça élimine tout risque que le résumé raconte une histoire
    différente du détail sur lequel il renvoie.

    N'exclut aucune matière, même sans aucun contenu encore rattaché (`sans_contenu`
    == `total`) - même principe que construire_parcours pour un savoir isolé : la
    structure du programme reste visible, c'est au frontend de l'afficher en retrait.

    Exception : une matière qui n'a aucun programme officiel pour ce cursus (Éducation civique,
    Histoire ou Littérature au BAC...) figure aussi dans le résumé dès qu'elle a des épreuves
    sur ce cursus, mais seulement quand son classement par thème existe - sans programme, ce
    classement est son seul parcours, et une matière sans lui n'aurait aucune ligne à montrer.
    """
    avec_programme = set(Subject.objects.filter(modules_officiels__cursus=cursus).values_list("pk", flat=True))
    avec_epreuves = Lesson.objects.filter(statut=StatutContenu.VALIDE, cursus=cursus).values("subject_id")
    subjects = (
        Subject.objects.filter(
            Q(pk__in=avec_programme)
            | Q(pk__in=avec_epreuves)
            | Q(country=cursus.country, code__in=SUBJECTS_PARCOURS_SANS_PROGRAMME)
        )
        .exclude(pk__in=matieres_remplacees(cursus))
        .distinct()
        .order_by("label")
    )
    subjects = restreindre_matieres(profil, subjects)

    coefficients = _coefficient_par_subject(cursus)
    # Ce que l'élève a fait, lu une fois pour toutes ses matières (voir progression_par_theme).
    progression = progression_par_theme(profil, cursus)
    resume = []
    for subject in subjects:
        savoirs = [
            s
            for module in construire_parcours(profil, cursus, subject, progression=progression)
            for s in module["savoirs"]
        ]
        if not savoirs and subject.pk not in avec_programme:
            continue
        # Un seul bucket par savoir, jamais un chevauchement à retrancher après coup -
        # chaque condition est testée dans cet ordre de priorité précis (ex. un savoir
        # sans contenu ne compte jamais pour "à réviser" même si une donnée historique
        # incohérente le laissait croire).
        #
        # "en_cours" (taux connu, pas encore maîtrisé, pas dans la file de révision)
        # est distinct de "a_decouvrir" (jamais pratiqué du tout) - sans cette
        # distinction, un thème pourtant travaillé disparaissait de l'agrégat : le
        # taux `s["taux"]` est une moyenne historique qui ne s'efface jamais, alors
        # que RevisionSchedule suit la Leitner récente et GRADUE (supprime la ligne)
        # dès qu'une série de réussites récentes l'a fait remonter les paliers -
        # même si la moyenne à vie reste sous SEUIL_MAITRISE. Un thème raté plusieurs
        # fois puis enfin maîtrisé récemment se retrouvait donc compté comme
        # "à découvrir", exactement comme un thème jamais ouvert - constaté sur un
        # compte réel (35 réponses, 54 % de moyenne, gradué hors révision : ni
        # maîtrisé, ni en révision, ni même visible).
        compteurs = {"maitrises": 0, "en_revision": 0, "en_cours": 0, "a_decouvrir": 0, "sans_contenu": 0}
        # Poids "ce qui tombe vraiment" (voir poids_savoir) : la somme sur les savoirs
        # exploitables, et la part de cette somme déjà maîtrisée. C'est l'anneau de
        # l'accueil (quiz.accueil.preparation) - l'histogramme brut ci-dessus compte
        # chaque savoir à égalité, ce qui met une technique tombée 28 fois sur 44 au
        # même rang qu'un point de programme jamais tombé.
        coefficient = coefficients.get(subject.id, COEFFICIENT_PAR_DEFAUT)
        poids_total = 0.0
        poids_maitrise = 0.0
        for s in savoirs:
            if not s["has_quiz"] and not s["cours"]:
                compteurs["sans_contenu"] += 1
                continue
            poids = poids_savoir(s, coefficient)
            poids_total += poids
            if est_maitrise(s["taux"], s.get("nb_reponses", 0)):
                compteurs["maitrises"] += 1
                poids_maitrise += poids
            elif s["en_revision"]:
                compteurs["en_revision"] += 1
            elif s["taux"] is not None:
                compteurs["en_cours"] += 1
            else:
                compteurs["a_decouvrir"] += 1
        resume.append({
            "subject_id": subject.id,
            "subject_code": subject.code,
            "subject_label": subject.label,
            "total": len(savoirs),
            **compteurs,
            # Le coefficient transcrit des épreuves (None : inconnu). « Tes 2 matières où il y a le plus à faire »
            # (frontend OuJenSuis) s'en sert : au volume seul, une élève de BAC A se voyait proposer Maths et
            # Informatique (coefficient 2) avant la Philosophie (4) - test élève Terminale A, 2026-12-03.
            "coefficient": coefficients.get(subject.id),
            "poids_total": round(poids_total, 3),
            "poids_maitrise": round(poids_maitrise, 3),
        })
    return resume


# Plancher du poids d'un thème classé par fréquence : un thème tombé rarement compte
# quand même (il peut tomber cette année), un quart d'un thème qui tombe à chaque
# fois. Sans plancher, un thème à 0 % ne pèserait rien et sortirait de l'anneau.
POIDS_FREQUENCE_PLANCHER = 0.25


def poids_savoir(entree, coefficient):
    """
    Ce que pèse un savoir dans "ce qui tombe vraiment à l'examen" : le coefficient de
    sa matière (tel que transcrit sur les épreuves, voir _coefficient_par_subject)
    multiplié par sa fréquence d'apparition quand le parcours est classé par fréquence
    (voir construire_parcours_par_frequence), et par 1 quand il suit le programme
    officiel - une matière sans fréquence mesurée n'est ni favorisée ni pénalisée.
    """
    frequence = entree.get("frequence_pct")
    if frequence is None:
        return float(coefficient)
    return float(coefficient) * max(POIDS_FREQUENCE_PLANCHER, frequence / 100)


# --- Séance du jour -----------------------------------------------------------------
#
# Voir quiz.models.SeanceJournaliere pour le stockage, et plan_du_jour ci-dessous pour
# l'ordre de priorité. Rien ici ne calcule de contenu neuf : tout réutilise le moteur
# déjà en place (révision espacée, parcours par fréquence, banque de quiz) - la valeur
# ajoutée est de n'en sortir QU'UNE chose à faire, aujourd'hui.

# Budget de temps, jamais de volume : un élève tient un engagement de durée ("25
# minutes ce soir"), pas un engagement de quantité ("12 questions"). Les étapes
# s'empilent jusqu'à ce budget, et la dernière qui déborderait est laissée de côté
# plutôt que tronquée.
BUDGET_SEANCE_MINUTES = 25

# Durées indicatives par type d'étape - assumées approximatives : mesurer le temps
# réellement passé demanderait un suivi de lecture qu'on n'a pas (LectureProgress ne
# stocke aucune position, voir sa docstring), et une fausse précision ("7 min") ne
# vaudrait pas mieux qu'un ordre de grandeur honnête.
DUREE_ETAPE_MINUTES = {"cours": 8, "exercice": 12, "quiz": 5}

# Au-delà, une lecture n'est plus "en cours" : c'est une lecture d'avant-hier qu'on
# proposerait de reprendre alors que l'élève est passé à autre chose.
FENETRE_LECTURE_EN_COURS_HEURES = 48

# Nombre de séances terminées récentes qui bloquent une matière. Cinq jours de maths
# d'affilée, c'est un abandon programmé - la rotation n'est pas un confort, c'est ce
# qui fait tenir sur des mois.
ROTATION_MATIERES_RECENTES = 2

# Taille du quiz de fin de séance : de quoi vérifier qu'on a compris, jamais une
# session complète (10 items) qui doublerait à elle seule le budget de la séance.
QUIZ_FIN_DE_SEANCE_N = 5

# Plafond du quiz de fin de séance sur un gros budget : au-delà, l'exercice de vérif'
# redevient une session de quiz complète et mange la séance au lieu de la conclure.
QUIZ_QUESTIONS_MAX = 10

# Exercices d'examen maximum dans une séance - ce qui distingue une séance intensive
# d'une séance normale rallongée : s'entraîner veut dire refaire, pas lire plus
# longtemps.
EXERCICES_PAR_SEANCE_MAX = 2

# Budgets proposés à l'élève ("combien de temps as-tu ?"). 25 reste le défaut et la
# recommandation ; 10 sert les jours où il n'a qu'un trajet, 45 les révisions de
# week-end. Ce sont des PLAFONDS : la séance affiche toujours sa durée réelle, qui
# peut être inférieure quand le contenu manque (voir _construire_etapes).
BUDGETS_SEANCE_MINUTES = (10, 25, 45)


def rafraichir_themes_anciens(profil, cursus):
    """
    Remet « à réviser » (RevisionSchedule, échéance aujourd'hui) les thèmes maîtrisés que l'élève n'a pas touchés depuis
    JOURS_AVANT_RAFRAICHISSEMENT jours, les plus anciens d'abord, RAFRAICHISSEMENTS_MAX_PAR_JOUR au plus : un thème solide
    ne doit pas rester « solide » indéfiniment sans avoir été revu. Un thème déjà suivi n'est pas touché. Renvoie la liste
    des thèmes remis en file.
    """
    limite = timezone.now() - timedelta(days=JOURS_AVANT_RAFRAICHISSEMENT)
    reponses = (
        QuizAnswer.objects.filter(
            quiz_question__session__profil=profil, quiz_question__session__cursus=cursus,
            quiz_question__competence_item__isnull=False,
            quiz_question__session__rejeu_de__isnull=True, quiz_question__session__chrono_actif=False,
        )
        .select_related("quiz_question__competence_item")
    )
    stats = {}
    for reponse in reponses:
        item = reponse.quiz_question.competence_item
        s = stats.setdefault(item.theme_id, {"subject_id": item.subject_id, "total": 0, "reussies": 0, "derniere": reponse.answered_at})
        s["total"] += 1
        s["reussies"] += 1 if reponse.est_correcte else 0
        s["derniere"] = max(s["derniere"], reponse.answered_at)
    deja_suivis = set(RevisionSchedule.objects.filter(profil=profil, cursus=cursus).values_list("theme_id", flat=True))
    anciens = sorted(
        (theme_id for theme_id, s in stats.items()
         if theme_id not in deja_suivis and s["derniere"] < limite
         and est_maitrise(round(100 * s["reussies"] / s["total"]), s["total"])),
        key=lambda theme_id: stats[theme_id]["derniere"],
    )[:RAFRAICHISSEMENTS_MAX_PAR_JOUR]
    for theme_id in anciens:
        RevisionSchedule.objects.get_or_create(
            profil=profil, cursus=cursus, theme_id=theme_id,
            defaults={"subject_id": stats[theme_id]["subject_id"], "palier": PALIER_DE_RAFRAICHISSEMENT, "due_at": timezone.localdate()},
        )
    return anciens


def plan_du_jour(profil, cursus, date=None):
    """
    La séance du jour, créée une fois puis relue telle quelle (voir
    SeanceJournaliere) - renvoie None quand il n'y a rien à proposer (cursus sans
    contenu exploitable).

    Ordre de priorité :
      1. une révision due (voir revisions_dues) - un thème raté hier passe avant tout ;
      2. une lecture ouverte il y a moins de 48 h - finir ce qu'on a commencé passe
         avant d'ouvrir un nouveau front ;
      3. le thème du parcours qui revient le plus souvent à l'examen ;
      4. un calibrage, pour un élève sans historique dont le parcours n'a rien
         d'exploitable.

    Le calibrage a d'abord été placé DEVANT le parcours, au motif qu'en dernier il ne
    se déclencherait presque jamais. L'essai en conditions réelles a montré que c'était
    une erreur : la toute première séance d'un élève qui vient de payer était "on situe
    ton niveau", c'est-à-dire un test, là où il attendait précisément qu'on lui dise
    quoi réviser. Un nouvel abonné voit désormais une vraie séance, sur le thème le
    plus fréquent de son cursus - pour le BAC C, "tableau de variation" en maths, tombé
    dans 28 des 44 dernières épreuves. C'est cette phrase-là qui justifie l'abonnement,
    pas une note de départ.

    Le calibrage reste en repli : un cursus dont aucun thème n'est encore exploitable
    (banque de quiz trop mince, voir _contient_quiz) vaut mieux qu'un écran vide.
    """
    date = date or timezone.localdate()
    existante = SeanceJournaliere.objects.filter(profil=profil, cursus=cursus, date=date).first()
    if existante is not None:
        return existante

    rafraichir_themes_anciens(profil, cursus)
    proposition = _construire_seance(profil, cursus)
    if proposition is None:
        return None

    # get_or_create plutôt que create : deux onglets ouverts au passage de minuit
    # lanceraient deux constructions concurrentes, et la contrainte unique ferait
    # lever la seconde. Celle qui arrive après lit simplement la séance de l'autre -
    # elles proposent de toute façon la même chose.
    seance, creee = SeanceJournaliere.objects.get_or_create(
        profil=profil, cursus=cursus, date=date, defaults=proposition,
    )
    if creee:
        seance = _reconduire_budget_choisi(profil, cursus, seance, date)
    return seance


def _reconduire_budget_choisi(profil, cursus, seance, date):
    """
    Reprend le temps que l'élève s'était donné à sa dernière séance : celui qui a dix
    minutes chaque soir ne doit pas avoir à le redire chaque matin.

    Seul un budget CHOISI se reconduit (voir SeanceJournaliere.budget_choisi). Le retour
    en douceur après une absence (dix minutes imposées) n'en est pas un : la séance qui le
    porte n'est pas marquée, donc le lendemain repart du budget par défaut. Un choix
    reconduit reste marqué, et se reconduit donc de jour en jour jusqu'à ce que l'élève
    le change.
    """
    precedente = (
        SeanceJournaliere.objects.filter(profil=profil, cursus=cursus, date__lt=date)
        .order_by("-date", "-ordre")
        .first()
    )
    if precedente is None or not precedente.budget_choisi:
        return seance
    return ajuster_duree_seance(profil, cursus, precedente.budget_minutes, date, choisi=True) or seance


def _construire_seance(profil, cursus, themes_interdits=frozenset(), avec_calibrage=True):
    """
    Choisit quoi proposer, sans rien écrire en base. Renvoie les `defaults` d'une
    SeanceJournaliere, ou None.

    Chaque priorité est d'abord essayée en respectant la rotation des matières, puis -
    si aucune ne passe - réessayée sans elle : mieux vaut une troisième séance de
    maths que pas de séance du tout.

    `themes_interdits` : thèmes à ne pas reproposer, quelle que soit la passe. Sert
    aux séances supplémentaires (voir seance_supplementaire) - une matière peut
    revenir dans la journée si elle est seule à avoir du contenu, jamais le thème
    qu'on vient de travailler. `avec_calibrage` : on ne se calibre pas deux fois dans
    la même journée.
    """
    # Un objectif de matière choisi par l'élève passe AVANT la sélection automatique, et
    # avant la rotation : c'est son choix explicite, et sa durée limitée (voir
    # ObjectifMatiere) est ce qui protège contre la lassitude. S'il n'y a rien à
    # proposer sur cette matière, on retombe sur le plan normal plutôt que sur un écran vide.
    objectif = objectif_matiere_actif(profil, cursus)
    if objectif is not None:
        autres = set(Subject.objects.exclude(pk=objectif.subject_id).values_list("id", flat=True))
        for candidat in (
            _seance_depuis_revision_due(profil, cursus, autres, themes_interdits),
            _seance_depuis_lecture_en_cours(profil, cursus, autres, themes_interdits),
            _seance_depuis_parcours(profil, cursus, autres, themes_interdits),
        ):
            if candidat is not None:
                return candidat

    # Les matières que l'élève a dit ne pas passer (voir quiz.matieres) : le parcours les écarte déjà
    # (_subjects_par_priorite), mais une révision due ou un cours lu avant ce choix y ramenaient encore.
    # De même pour une matière que l'examen a remplacée (la Physique-Chimie, voir MATIERES_REMPLACEES).
    gardees = sujets_effectifs(profil, cursus)
    ecartees = set(matieres_remplacees(cursus)) | (
        set() if gardees is None else set(Subject.objects.exclude(pk__in=gardees).values_list("id", flat=True))
    )
    matieres_recentes = _matieres_recentes(profil, cursus)
    for exclues in (matieres_recentes | ecartees, ecartees):
        for candidat in (
            _seance_depuis_revision_due(profil, cursus, exclues, themes_interdits),
            _seance_depuis_lecture_en_cours(profil, cursus, exclues, themes_interdits),
            _seance_depuis_parcours(profil, cursus, exclues, themes_interdits),
            # Le calibrage passe APRÈS le parcours, et non avant : c'est un vrai repli,
            # pour un cursus dont aucun thème n'est exploitable. Voir la docstring de
            # plan_du_jour pour pourquoi il était devant, et pourquoi c'était une
            # erreur.
            _seance_de_calibrage(profil, cursus) if avec_calibrage else None,
        ):
            if candidat is not None:
                return candidat
        if not matieres_recentes:
            # Deuxième passe identique à la première - rien à regagner à la refaire.
            break
    return None


# Durée d'un objectif de matière. Une semaine : assez pour préparer un devoir ou un
# chapitre, assez court pour que la rotation reprenne d'elle-même.
DUREE_OBJECTIF_MATIERE_JOURS = 7


def objectif_matiere_actif(profil, cursus, date=None):
    """L'objectif de matière en cours, ou None - un objectif échu vaut absence."""
    return (
        ObjectifMatiere.objects.filter(profil=profil, cursus=cursus, jusqu_au__gte=date or timezone.localdate())
        .select_related("subject")
        .first()
    )


def matieres_pour_objectif(cursus, profil=None):
    """Matières qu'on peut choisir : celles qui ont de quoi faire une séance, c'est-à-dire
    une banque de quiz (voir _contient_quiz) sur ce cursus - et, quand un `profil` est donné, parmi
    celles qu'il déclare passer (voir quiz.matieres). Jamais une matière que l'examen a remplacée."""
    matieres = list(
        Subject.objects.filter(competence_items__statut=StatutContenu.VALIDE, competence_items__cursus=cursus)
        .exclude(pk__in=matieres_remplacees(cursus))
        .distinct()
        .order_by("label"),
    )
    return restreindre_matieres(profil, matieres)


def definir_objectif_matiere(profil, cursus, subject, date=None):
    """
    Se concentre sur `subject` pendant DUREE_OBJECTIF_MATIERE_JOURS jours. Renvoie
    l'objectif, ou None si la matière n'est pas proposable sur ce cursus.

    Si la séance du jour n'est pas commencée et porte sur une autre matière, elle est
    remplacée : un choix qui ne prendrait effet que demain donnerait l'impression que le
    bouton n'a rien fait.
    """
    date = date or timezone.localdate()
    if subject.id not in {s.id for s in matieres_pour_objectif(cursus)}:
        return None
    objectif, _ = ObjectifMatiere.objects.update_or_create(
        profil=profil, cursus=cursus,
        defaults={"subject": subject, "jusqu_au": date + timedelta(days=DUREE_OBJECTIF_MATIERE_JOURS - 1)},
    )

    seances_du_jour = list(SeanceJournaliere.objects.filter(profil=profil, cursus=cursus, date=date))
    if seances_du_jour:
        courante = max(seances_du_jour, key=lambda s: s.ordre)
        # Une séance dont le quiz est déjà lancé est en cours de travail : on ne la retire
        # pas sous les doigts de l'élève.
        if (
            courante.statut == StatutSeance.PROPOSEE
            and courante.subject_id != subject.id
            and courante.quiz_session_id is None
        ):
            proposition = _construire_seance(
                profil, cursus,
                themes_interdits={s.theme_id for s in seances_du_jour if s.theme_id},
                avec_calibrage=False,
            )
            if proposition is not None and proposition["subject"].id == subject.id:
                _, creee = SeanceJournaliere.objects.get_or_create(
                    profil=profil, cursus=cursus, date=date, ordre=courante.ordre + 1, defaults=proposition,
                )
                if creee:
                    courante.statut = StatutSeance.REMPLACEE
                    courante.save(update_fields=["statut"])
    return objectif


def retirer_objectif_matiere(profil, cursus):
    """Revient à la sélection automatique dès la prochaine séance. La séance du jour,
    déjà construite, n'est pas touchée."""
    ObjectifMatiere.objects.filter(profil=profil, cursus=cursus).delete()


def actualiser_seance_apres_matieres(profil, cursus, date=None):
    """
    L'élève vient de dire quelles matières il passe : si la séance du jour porte sur une
    matière qu'il n'a pas gardée et qu'il ne l'a pas commencée, elle est remplacée par une
    séance dans ses matières. Renvoie la séance à afficher, ou None s'il n'y en a pas encore.

    La séance du jour est construite une fois, à la première ouverture de l'accueil, souvent
    AVANT que l'élève ait déclaré ses matières : au GCE, rien n'est coché au départ, donc elle
    peut tomber sur n'importe quelle matière du cursus. La carte des matières promet « ton plan
    du jour se concentrera sur elles » ; sans ce remplacement, la promesse ne prenait effet que
    le lendemain (passe élève GCE A Level du 2026-12-04 : Food and Nutrition restée affichée
    après avoir choisi Chemistry, Physics et Pure Mathematics).

    Même règle que definir_objectif_matiere : on ne retire jamais une séance commencée (quiz
    lancé, étape ouverte, séance terminée), et la séance écartée reste au statut REMPLACEE.
    """
    date = date or timezone.localdate()
    seances_du_jour = list(SeanceJournaliere.objects.filter(profil=profil, cursus=cursus, date=date))
    if not seances_du_jour:
        return None
    courante = max(seances_du_jour, key=lambda s: s.ordre)
    gardees = sujets_effectifs(profil, cursus)
    if (
        # Rien ne se restreint (interrupteur éteint, aucun choix) : toute matière reste valable.
        gardees is None
        or courante.statut != StatutSeance.PROPOSEE
        or courante.quiz_session_id is not None
        or courante.etapes_ouvertes
        # Le calibrage n'a pas de matière : il vaut pour toutes.
        or courante.subject_id is None
        or courante.subject_id in gardees
    ):
        return courante

    proposition = _construire_seance(
        profil, cursus,
        themes_interdits={s.theme_id for s in seances_du_jour if s.theme_id},
        avec_calibrage=False,
    )
    # Rien à proposer dans ses matières : mieux vaut la séance actuelle qu'un écran vide.
    if proposition is None or proposition["subject"].id not in gardees:
        return courante
    remplacante, creee = SeanceJournaliere.objects.get_or_create(
        profil=profil, cursus=cursus, date=date, ordre=courante.ordre + 1, defaults=proposition,
    )
    if creee:
        courante.statut = StatutSeance.REMPLACEE
        courante.save(update_fields=["statut"])
    return remplacante


def _contient_quiz(etapes):
    """
    Une séance sans quiz n'en est pas une : elle ne vérifie rien, ne nourrit pas la
    révision espacée (voir enregistrer_resultat_pour_revision, qui ne se déclenche que
    sur une réponse) et ne peut même pas se clore toute seule - l'élève doit déclarer
    à la main qu'il a fini. Constaté sur trois séances d'anglais d'affilée : "relire
    la méthode" puis "faire l'exercice", et rien pour savoir si c'était compris.

    Un thème sans banque de quiz n'est donc pas proposé du tout. Mieux vaut ne rien
    proposer aujourd'hui que proposer quelque chose qu'on ne sait pas évaluer.
    """
    return any(etape.get("type") == "quiz" for etape in etapes)


def _matieres_recentes(profil, cursus):
    """Matières des dernières séances TERMINÉES - une séance proposée puis ignorée ne
    bloque rien, l'élève n'a pas travaillé cette matière."""
    return {
        subject_id
        for subject_id in SeanceJournaliere.objects.filter(
            profil=profil, cursus=cursus, statut=StatutSeance.TERMINEE, subject__isnull=False,
        )
        # `-ordre` en second : depuis les séances supplémentaires, une même journée
        # peut en porter plusieurs, et c'est la DERNIÈRE travaillée qui doit compter
        # comme la plus récente.
        .order_by("-date", "-ordre")
        .values_list("subject_id", flat=True)[:ROTATION_MATIERES_RECENTES]
    }


def _seance_depuis_revision_due(profil, cursus, matieres_exclues, themes_interdits=frozenset()):
    for schedule in revisions_dues(profil, cursus):
        if schedule.subject_id in matieres_exclues or schedule.theme_id in themes_interdits:
            continue
        etapes = _construire_etapes(cursus, schedule.subject, theme=schedule.theme, profil=profil)
        if not _contient_quiz(etapes):
            continue
        return {
            "origine": OrigineSeance.REVISION_DUE,
            "subject": schedule.subject,
            "theme": schedule.theme,
            "etapes": etapes,
        }
    return None


def _seance_depuis_lecture_en_cours(profil, cursus, matieres_exclues, themes_interdits=frozenset()):
    """
    Reprend un cours ouvert récemment. Au niveau du DOCUMENT, jamais "à l'exercice 3" :
    LectureProgress ne stocke aucune position de lecture (voir access.models), et
    promettre une reprise fine qu'on ne sait pas tenir se retournerait contre nous.
    """
    depuis = timezone.now() - timedelta(hours=FENETRE_LECTURE_EN_COURS_HEURES)
    lectures = (
        LectureProgress.objects.filter(profil=profil, cours__isnull=False, last_read_at__gte=depuis)
        .select_related("cours__subject")
        .prefetch_related("cours__tags")
        .order_by("-last_read_at")
    )
    for lecture in lectures:
        cours = lecture.cours
        if cours.subject_id in matieres_exclues:
            continue
        theme = next(iter(cours.tags.all()), None)
        if theme is not None and theme.id in themes_interdits:
            continue
        etapes = _construire_etapes(cursus, cours.subject, theme=theme, cours_impose=cours)
        if not _contient_quiz(etapes):
            continue
        return {
            "origine": OrigineSeance.LECTURE_EN_COURS,
            "cours": cours,
            "subject": cours.subject,
            "theme": theme,
            "etapes": etapes,
        }
    return None


def _seance_de_calibrage(profil, cursus):
    """
    Dix questions pour situer son niveau, uniquement pour qui n'a jamais répondu sur ce
    cursus. Présenté comme un calibrage et jamais comme un test : un élève qui croit
    passer un examen dès l'ouverture de l'appli la referme.
    """
    a_un_historique = QuizAnswer.objects.filter(
        quiz_question__session__profil=profil, quiz_question__session__cursus=cursus,
    ).exists()
    if a_un_historique:
        return None
    if not _items_eligibles(cursus):
        return None
    return {
        "origine": OrigineSeance.DIAGNOSTIC,
        "subject": None,
        "theme": None,
        "etapes": [{
            "type": "quiz",
            "libelle": "15 questions pour situer ton niveau",
            "mode": ModeQuiz.DIAGNOSTIC,
            "n": 15,
            "duree_min": 12,
        }],
    }


# Sous ce nombre d'épreuves officielles, un pourcentage de fréquence ne dit rien : « 1 sur 1 » vaut 100 %. Observé sur le
# BAC C (test élève 2026-11-07) : l'Histoire (1 épreuve) et la Physique-Chimie (1 épreuve) passaient à 100 % devant les
# Mathématiques (28 sur 44, 64 %), et la séance du jour d'une Terminale C était « Seconde Guerre mondiale, tombé dans
# 1 épreuves sur 1 ». Un thème qui ne repose que sur 1 ou 2 épreuves ne se classe plus par fréquence (il passe après tous
# ceux qui en ont une) et l'annonce « tombé dans N sur M » n'est pas affichée.
EPREUVES_MINIMUM_FREQUENCE = 3


def _seance_depuis_parcours(profil, cursus, matieres_exclues, themes_interdits=frozenset()):
    """
    Le thème qui revient le plus souvent à l'examen, parmi ceux que l'élève n'a pas
    encore travaillés - toutes matières confondues, et jamais un thème sans quiz.

    Le classement se fait sur le POURCENTAGE d'épreuves touchées, pas sur le nombre
    brut : un thème tombé 9 fois sur 10 en SVT pèse plus qu'un thème tombé 11 fois sur
    41 en anglais, alors que le compte brut dirait l'inverse - pondéré par le
    coefficient de la matière (voir cle_de_tri). Une matière qui n'a aucun
    thème classé (aucune question étiquetée) retombe sur le programme officiel : elle
    n'a aucune fréquence à annoncer, elle passe après, jamais devant, plutôt que de se
    voir attribuer un chiffre inventé.

    Cette recherche balaie toutes les matières au lieu de s'arrêter à la première, et
    c'est délibérément plus coûteux : jusqu'à une douzaine d'appels à
    construire_parcours_par_frequence. Acceptable parce que la séance n'est construite
    qu'UNE fois par jour et par élève (voir SeanceJournaliere, la table est le cache) -
    ce serait à revoir si elle devait se recalculer à chaque affichage.

    Le rang de la matière (voir _subjects_par_priorite : coefficient x (1 - maîtrise))
    ne décide pas, il départage : à poids égal, on préfère la matière où l'élève est le
    plus faible.
    """
    # Seules les matières qui ont une banque de quiz sur ce cursus : ailleurs, aucun
    # thème ne passerait le filtre "sans quiz" de toute façon, autant ne pas payer le
    # classement par fréquence pour rien.
    avec_quiz = set(
        Subject.objects.filter(competence_items__statut=StatutContenu.VALIDE, competence_items__cursus=cursus)
        .values_list("id", flat=True),
    )

    candidats = []
    for rang, subject in enumerate(_subjects_par_priorite(profil, cursus)):
        if subject.id in matieres_exclues or subject.id not in avec_quiz:
            continue

        par_frequence = parcours_par_theme(profil, cursus, subject)
        if par_frequence is not None:
            etapes_parcours, cle_theme, cle_savoir = par_frequence, "theme_id", None
        else:
            etapes_parcours = [s for module in construire_parcours(profil, cursus, subject) for s in module["savoirs"]]
            cle_theme, cle_savoir = None, "id"

        for entree in etapes_parcours:
            if not entree["has_quiz"]:
                continue
            if cle_theme is not None and entree[cle_theme] in themes_interdits:
                continue
            candidats.append({
                "subject": subject,
                "rang_matiere": rang,
                "entree": entree,
                "cle_theme": cle_theme,
                "cle_savoir": cle_savoir,
                # Une fréquence sur trop peu d'épreuves ne classe rien (voir EPREUVES_MINIMUM_FREQUENCE).
                "frequence_pct": (
                    entree.get("frequence_pct")
                    if (entree.get("nb_epreuves") or 0) >= EPREUVES_MINIMUM_FREQUENCE
                    else None
                ),
            })

    if not candidats:
        return None

    # Jamais travaillé d'abord : c'est là qu'il y a le plus à gagner. À défaut (tout
    # entamé), le moins bien maîtrisé - il reste toujours quelque chose à réviser.
    #
    # Sauf dans la dernière ligne droite (voir en_derniere_ligne_droite) : à une
    # semaine de l'examen, ouvrir un chapitre neuf ne fait que révéler une lacune
    # qu'on n'a plus le temps de combler. On consolide ce qui est entamé ; un thème
    # jamais vu ne revient que s'il n'y a rien d'autre.
    if en_derniere_ligne_droite(cursus):
        entames = [c for c in candidats if c["entree"]["taux"] is not None]
        jamais_travailles = []
        pool = entames or candidats
    else:
        jamais_travailles = [
            c for c in candidats if c["entree"]["taux"] is None and not c["entree"]["a_lu_le_cours"]
        ]
        pool = jamais_travailles or candidats

    coefficients = _coefficient_par_subject(cursus)

    def cle_de_tri(c):
        # Poids décroissant d'abord : fréquence x coefficient, comme poids_savoir
        # (« ce qui tombe vraiment » ET « ce que ça rapporte »). Sans le coefficient, un
        # thème tombé à chaque épreuve d'une matière à coefficient 2 passait devant un
        # thème des Mathématiques (coefficient 7) tombé aux deux tiers des épreuves.
        # Une matière sans classement par fréquence (frequence_pct absent) passe après
        # toutes celles qui en ont un.
        coefficient = coefficients.get(c["subject"].id, COEFFICIENT_PAR_DEFAUT)
        return (
            c["frequence_pct"] is None,
            -(c["frequence_pct"] or 0) * coefficient,
            0 if jamais_travailles else (c["entree"]["taux"] or 0),
            c["rang_matiere"],
            c["entree"]["intitule"],
        )

    for choisi in sorted(pool, key=cle_de_tri):
        entree, subject = choisi["entree"], choisi["subject"]
        theme = Tag.objects.filter(pk=entree[choisi["cle_theme"]]).first() if choisi["cle_theme"] else None
        savoir = Savoir.objects.filter(pk=entree[choisi["cle_savoir"]]).first() if choisi["cle_savoir"] else None
        # Le cours retenu est mémorisé sur la séance (voir SeanceJournaliere.cours) :
        # le classement qui l'a choisi n'est pas rejoué à chaque ajustement de durée,
        # et sans cette trace un aller-retour 25 -> 10 -> 25 minutes le perdrait.
        cours_retenu = Cours.objects.filter(slug=entree["cours"][0]["slug"]).first() if entree["cours"] else None
        etapes = _construire_etapes(
            cursus, subject, theme=theme, savoir=savoir, cours_proposes=entree["cours"], profil=profil,
        )
        # `has_quiz` dit qu'il existe un quiz sur ce thème pour ce cursus ; seul
        # _construire_etapes sait s'il en reste dans le budget de la séance. On
        # redescend donc au candidat suivant plutôt que d'abandonner le parcours.
        if not _contient_quiz(etapes):
            continue
        return {
            "origine": OrigineSeance.PARCOURS,
            "cours": cours_retenu,
            "subject": subject,
            "theme": theme,
            "savoir": savoir,
            "etapes": etapes,
        }
    return None




# À J-7 et en deçà, la séance ne découvre plus rien : elle consolide (voir
# _seance_depuis_parcours). Une semaine, c'est le délai en dessous duquel un chapitre
# neuf n'a plus le temps d'être revu une seconde fois - et la révision espacée repose
# précisément sur ce second passage.
DERNIERE_LIGNE_DROITE_JOURS = 7


def en_derniere_ligne_droite(cursus):
    """Vrai à moins de DERNIERE_LIGNE_DROITE_JOURS de l'examen (date connue ou estimée)."""
    compte = ExamSession.compte_a_rebours_pour(cursus)
    return compte is not None and 0 <= compte["jours_restants"] <= DERNIERE_LIGNE_DROITE_JOURS


def _theme_deja_maitrise(profil, cursus, theme):
    """
    L'élève a-t-il déjà prouvé qu'il sait faire ? Sert à ne pas lui réimposer la
    méthode d'un thème qu'il réussit - lui faire relire huit minutes de cours pour
    quelque chose qu'il maîtrise, c'est le meilleur moyen de lui apprendre à sauter
    les séances.

    Même seuil que partout ailleurs (SEUIL_MAITRISE), mais sur un échantillon minimal :
    un thème n'est pas "maîtrisé" sur deux bonnes réponses. Cinq, c'est un quiz de fin
    de séance complet - la plus petite preuve qui vaille quelque chose.
    """
    if theme is None:
        return False
    stats = {"total": 0, "reussies": 0}
    for reponse in QuizAnswer.objects.filter(
        quiz_question__session__profil=profil,
        quiz_question__session__cursus=cursus,
        quiz_question__competence_item__theme=theme,
        quiz_question__session__rejeu_de__isnull=True,  # D4 : un rejeu est neutre pour la maîtrise
        quiz_question__session__chrono_actif=False,  # neutre pour la maîtrise aussi (voir quiz.chrono)
    ):
        stats["total"] += 1
        if reponse.est_correcte:
            stats["reussies"] += 1
    for copie in _qcm_de_copies(profil, cursus):
        if copie["theme_id"] == theme.pk:
            stats["total"] += 1
            stats["reussies"] += int(copie["correcte"])
    if stats["total"] < REPONSES_MINIMUM_MAITRISE_THEME:
        return False
    return 100 * stats["reussies"] / stats["total"] >= SEUIL_MAITRISE


def _construire_etapes(
    cursus, subject, theme=None, savoir=None, cours_impose=None, cours_proposes=None,
    budget_minutes=BUDGET_SEANCE_MINUTES, profil=None,
):
    """
    Relire la méthode, la mettre en pratique sur un vrai sujet d'examen, se vérifier -
    dans cet ordre, et seulement tant que le budget de la séance le permet.

    Le quiz est RÉSERVÉ d'abord, avant de remplir le reste : c'est la seule étape
    obligatoire (voir _contient_quiz), et un remplissage glouton naïf la faisait sauter
    dès que le budget descendait - un budget de 10 minutes partait entièrement dans le
    cours (8 min) et ne laissait rien pour vérifier quoi que ce soit, donc aucune
    séance du tout. Une fois le reste rempli, le quiz récupère ce qui n'a pas servi,
    jusqu'à QUIZ_QUESTIONS_MAX : c'est ce qui fait qu'une séance longue interroge
    davantage plutôt que de finir en avance.

    À 25 minutes - le défaut - la composition est exactement celle d'avant : méthode
    (8) + exercice (12) + 5 questions (5).

    Une étape absente (pas de cours rattaché au thème, aucun exercice tombé dessus,
    banque de quiz pas encore générée) est simplement omise : une séance plus courte
    reste une séance, une séance qui renvoie vers du vide n'en est pas une.
    """
    # Le nombre d'items disponibles borne ce que la séance PROMET : un thème qui n'a que 6 compétences ne peut pas
    # annoncer « 10 questions · jusqu'à 100 points » puis en servir 6 (test élève Guyguy, 2026-10-25).
    nb_items = len(_items_eligibles(cursus, subject=subject, theme=theme, savoir=savoir))
    a_du_quiz = nb_items > 0
    # Réservation : sans elle, le quiz passerait après le cours et l'exercice et
    # sauterait sur les petits budgets.
    reserve = DUREE_ETAPE_MINUTES["quiz"] if a_du_quiz else 0
    restant = budget_minutes - reserve

    etapes = []
    cours = cours_impose or (cours_proposes[0] if cours_proposes else None)
    # Un thème déjà maîtrisé n'a pas besoin qu'on en réexplique la méthode : le temps
    # gagné part en entraînement et en vérification (voir plus bas, le quiz récupère
    # ce qui n'a pas servi). `cours_impose` échappe à la règle - il vient d'une lecture
    # que l'élève avait lui-même ouverte, la lui retirer serait absurde.
    if cours_impose is None and profil is not None and _theme_deja_maitrise(profil, cursus, theme):
        cours = None
    if cours is not None and restant >= DUREE_ETAPE_MINUTES["cours"]:
        # construire_parcours* renvoie des dicts {slug, titre, sous_theme}, la lecture
        # en cours un vrai Cours - les deux portent les mêmes deux champs utiles ici.
        etapes.append({
            "type": "cours",
            "libelle": "Relire la méthode",
            "slug": cours["slug"] if isinstance(cours, dict) else cours.slug,
            "titre": cours["titre"] if isinstance(cours, dict) else cours.titre,
            "duree_min": DUREE_ETAPE_MINUTES["cours"],
        })
        restant -= DUREE_ETAPE_MINUTES["cours"]

    if theme is not None:
        # Plusieurs exercices sur les gros budgets : c'est ce qui distingue une séance
        # intensive d'une séance normale rallongée artificiellement - s'entraîner, ça
        # veut dire refaire, pas lire plus longtemps.
        for exercice in _exercices_pour_theme(cursus, subject, theme, EXERCICES_PAR_SEANCE_MAX, profil=profil):
            if restant < DUREE_ETAPE_MINUTES["exercice"]:
                break
            etapes.append(dict(exercice, duree_min=DUREE_ETAPE_MINUTES["exercice"]))
            restant -= DUREE_ETAPE_MINUTES["exercice"]

    if a_du_quiz:
        # Une question par minute (voir DUREE_ETAPE_MINUTES) : le quiz reprend sa
        # réserve plus tout ce que le cours et les exercices n'ont pas consommé.
        questions = min(QUIZ_QUESTIONS_MAX, max(QUIZ_FIN_DE_SEANCE_N, reserve + restant), nb_items)
        etapes.append({
            "type": "quiz",
            "libelle": str(questions) + " questions",
            "mode": ModeQuiz.PRATIQUE,
            "n": questions,
            "duree_min": questions,
        })

    return etapes


def _exercices_pour_theme(cursus, subject, theme, maximum, profil=None):
    """
    Des exercices réellement tombés sur ce thème, le plus récent d'abord - c'est ce qui
    distingue une révision edukora d'une fiche de cours : l'élève travaille les sujets
    qui sont vraiment tombés, pas des exercices inventés pour l'occasion.

    Un exercice bavard peut porter le thème sur plusieurs de ses Question : une seule
    entrée par exercice, jamais par sous-question (même dédoublonnage que
    catalog.views.ThemeExercicesView).

    Même source que ThemeExercicesView, sans sa restriction d'accès : le gating est
    décidé plus haut, sur la séance entière (voir la vue).

    Les exercices que `profil` a déjà faits sont écartés tant qu'il en reste d'autres sur le thème ; quand il les a tous
    faits, ils reviennent, le plus récent d'abord (refaire vaut mieux qu'une séance sans entraînement).
    """
    faits = (
        set(ExerciceFait.objects.filter(profil=profil, exercise__lesson__subject=subject).values_list("exercise_id", flat=True))
        if profil is not None else set()
    )
    questions = (
        Question.objects.filter(
            themes=theme, exercise__lesson__statut=StatutContenu.VALIDE,
            exercise__lesson__subject=subject, exercise__lesson__cursus=cursus,
        )
        .select_related("exercise__lesson")
        .order_by("-exercise__lesson__year", "exercise__numero_exercice")
    )
    vus, trouves, deja_faits = set(), [], []
    for question in questions:
        lesson = question.exercise.lesson
        numero = question.exercise.numero_exercice
        cle = (lesson.id, numero)
        if cle in vus:
            continue
        vus.add(cle)
        liste = deja_faits if question.exercise.pk in faits else trouves
        if len(liste) >= maximum:
            continue
        liste.append({
            "type": "exercice",
            # Permet de marquer l'exercice comme fait quand la séance est clôturée
            # (voir terminer_seance) - sans quoi la file d'entraînement du thème le
            # reproposerait alors qu'il vient d'être travaillé.
            "exercise_id": question.exercise.pk,
            "libelle": "Exercice " + str(numero) + " - " + lesson.title if numero else lesson.title,
            "lesson_slug": lesson.slug,
            "lesson_title": lesson.title,
            "lesson_year": lesson.year,
            "numero_exercice": numero,
        })
        if len(trouves) >= maximum:
            break
    return trouves or deja_faits



def terminer_seance(seance):
    """Marque la séance du jour comme faite - idempotent : reconfirmer une séance déjà
    terminée ne doit ni décaler son horodatage ni la compter deux fois."""
    if seance.statut == StatutSeance.TERMINEE:
        return seance
    seance.statut = StatutSeance.TERMINEE
    seance.termine_at = timezone.now()
    seance.save(update_fields=["statut", "termine_at"])

    # Les exercices de la séance comptent comme faits. C'est une inférence, la seule
    # qu'on se permette : déclarer sa séance terminée, c'est déclarer en avoir fait les
    # étapes. Sans elle, la file d'entraînement du thème reproposerait dès le lendemain
    # l'exercice travaillé la veille, et les deux surfaces se contrediraient.
    for etape in seance.etapes:
        if etape.get("type") == "exercice" and etape.get("exercise_id"):
            ExerciceFait.objects.get_or_create(profil=seance.profil, exercise_id=etape["exercise_id"])
    # Sous le garde d'idempotence du début : une séance reconfirmée ne rapporte pas deux fois.
    xp.crediter_seance(seance)
    return seance


def seances_terminees_cette_semaine(profil, cursus, date=None):
    """
    Séances faites sur les 7 derniers jours glissants - jamais une série (streak) de
    jours consécutifs. Téléphone partagé, coupure de courant, connexion absente : "tu
    as perdu ta série de 12 jours" fait désinstaller, quand "4 séances cette semaine"
    reste vrai et encourageant après une journée manquée.
    """
    date = date or timezone.localdate()
    return SeanceJournaliere.objects.filter(
        profil=profil, cursus=cursus, statut=StatutSeance.TERMINEE,
        date__gt=date - timedelta(days=7), date__lte=date,
    ).count()


def seance_du_jour(profil, cursus, date=None):
    """La séance du jour déjà construite, sans jamais en créer une - contrairement à
    plan_du_jour, dont c'est le rôle. Sert aux appels qui réagissent à une action de
    l'élève (fin de quiz, clôture) et qui n'ont aucune raison de faire naître une
    séance au passage.

    La plus AVANCÉE de la journée quand il y en a plusieurs (voir
    SeanceJournaliere.ordre et son Meta.ordering) : celle qui est en cours, jamais
    celle qu'il a déjà terminée ce matin."""
    return SeanceJournaliere.objects.filter(
        profil=profil, cursus=cursus, date=date or timezone.localdate(),
    ).first()


def cle_etape(etape):
    """Identifiant stable d'une étape, celui que le frontend renvoie quand l'élève
    l'ouvre. Pas l'indice : ajuster_duree_seance recompose la liste, et une étape
    conservée doit rester cochée."""
    if etape.get("type") == "cours":
        return f"cours:{etape.get('slug')}"
    if etape.get("type") == "exercice":
        return f"exercice:{etape.get('lesson_slug')}:{etape.get('exercise_id')}"
    return "quiz"


def etape_ouverte(seance, etape):
    """Le quiz se lit sur la session rattachée, les autres étapes sur la liste
    enregistrée à l'ouverture."""
    if etape.get("type") == "quiz":
        return seance.quiz_session_id is not None
    return cle_etape(etape) in seance.etapes_ouvertes


def marquer_etape_ouverte(profil, cursus, cle):
    """Note qu'une étape cours/exercice de la séance en cours a été ouverte.

    Renvoie la séance, ou None si la clé ne désigne aucune étape de la séance (clé
    inventée, séance recomposée depuis) - jamais d'écriture d'une clé qu'on ne connaît
    pas. Idempotent : rouvrir la même étape n'écrit rien."""
    seance = seance_du_jour(profil, cursus)
    if seance is None:
        return None
    valides = {cle_etape(e) for e in seance.etapes if e.get("type") != "quiz"}
    if cle not in valides:
        return None
    if cle not in seance.etapes_ouvertes:
        seance.etapes_ouvertes = [*seance.etapes_ouvertes, cle]
        seance.save(update_fields=["etapes_ouvertes"])
    return seance


def rattacher_quiz_a_la_seance(profil, session):
    """
    Note que CETTE session de quiz a été lancée depuis la séance du jour - à
    n'appeler que sur une session réellement créée par ce chemin (voir le paramètre
    `seance` de quiz.views.start_session), jamais deviné d'après un thème commun :
    un élève peut très bien lancer un quiz sur le même thème de son propre chef, et
    ce serait alors sa séance qui se clôturerait toute seule.

    Ne remplace jamais un rattachement vers une session TERMINÉE : si l'élève relance
    un quiz après avoir déjà bouclé celui de sa séance, c'est le premier - celui qui a
    réellement clôturé la séance - qui reste la trace.

    Une session ABANDONNÉE, elle, se remplace. La règle ne distinguait pas les deux,
    et la conséquence se voyait à l'usage : ouvrir le quiz de sa séance puis quitter
    sans répondre liait définitivement la séance à une session sans fin, et AUCUNE
    tentative suivante ne pouvait plus la clôturer - l'élève refaisait le quiz en
    entier et voyait sa séance rester "à faire". Un abandon ne doit pas condamner la
    journée.
    """
    seance = seance_du_jour(profil, session.cursus)
    if seance is None:
        return None
    if seance.quiz_session_id is not None and seance.quiz_session.completed_at is not None:
        return None
    seance.quiz_session = session
    seance.save(update_fields=["quiz_session"])
    return seance


def cloturer_seance_si_quiz_termine(session):
    """
    Clôt la séance du jour quand le quiz qui la terminait vient d'être bouclé.

    L'étape quiz est toujours la dernière d'une séance (voir _construire_etapes) :
    la boucler, c'est avoir fait la séance. Demander en plus à l'élève de cliquer
    "J'ai fini" juste après lui ferait déclarer ce que l'application vient de le voir
    faire - le bouton reste pour les séances SANS quiz (un cours, un exercice : rien
    ne dit quand on a fini de lire).

    Renvoie la séance clôturée, ou None s'il n'y avait rien à clôturer.
    """
    seance = session.seances.filter(statut=StatutSeance.PROPOSEE).first()
    if seance is None:
        return None
    return terminer_seance(seance)


def score_de_la_seance(seance):
    """
    "4/5" - le résultat du quiz de la séance, seulement une fois la session terminée.

    None tant qu'elle ne l'est pas, ou si la séance n'avait pas d'étape quiz : un
    "0/0" affiché en fin de séance se lirait comme un échec alors qu'il n'y avait
    simplement rien à noter.
    """
    session = seance.quiz_session
    if session is None or session.completed_at is None:
        return None
    total = 0
    reussies = 0
    for quiz_question in session.quiz_questions.select_related("answer"):
        answer = getattr(quiz_question, "answer", None)
        if answer is None:
            continue
        total += 1
        if answer.est_correcte:
            reussies += 1
    if not total:
        return None
    return {"reussies": reussies, "total": total}


# Coefficient retenu pour une matière dont aucune épreuve ne porte de coefficient
# lisible : la valeur la plus fréquente du corpus (mesurée sur BAC D : 62 épreuves à
# 2, contre 45 à 4 et 11 à 1). "Ni favorisée ni pénalisée" plutôt qu'écartée - une
# matière sans coefficient transcrit reste une matière à réviser.
COEFFICIENT_PAR_DEFAUT = 2.0

# En dessous de ce nombre de réponses sur une matière, son taux de réussite n'est pas
# un signal : c'est du bruit. Constaté en vérifiant le classement sur des données
# réelles - six réponses en SVT (5 bonnes) suffisaient à faire passer une matière de
# coefficient 4 de la première à la DERNIÈRE place, alors que l'élève n'avait traité
# qu'un seul thème sur toute la matière. Sous ce seuil, la maîtrise est ignorée et
# seul le coefficient décide.
REPONSES_MINIMUM_MAITRISE_MATIERE = 10

# Idem pour UN thème (voir _theme_deja_maitrise) : cinq, c'est un quiz de fin de
# séance complet - la plus petite preuve qui vaille quelque chose. Plus bas que le
# seuil par matière, qui agrège plusieurs thèmes.
REPONSES_MINIMUM_MAITRISE_THEME = 5


def _coefficient_par_subject(cursus):
    """
    Coefficient dominant par matière pour ce cursus, lu depuis les épreuves déjà en
    base (catalog.Lesson.coefficient) - il n'existe aucun référentiel de coefficients
    dans le modèle : catalog.Subject prévoit explicitement d'en accueillir un "plus
    tard" (voir sa docstring) et ne l'a jamais reçu. En attendant, l'information est
    bien là, transcrite épreuve par épreuve depuis les sujets réels.

    Trois précautions, toutes constatées sur BAC C où elles faisaient classer les
    Mathématiques à 4 et la Physique à 1 (les sujets officiels disent 7 et 3) :

    - Les épreuves PRATIQUES sont écartées : leur coefficient (1) est celui du TP, pas
      celui de la matière, et elles tiraient la valeur dominante vers le bas.
    - Une valeur par série ("7(C) / 6(E)", "C,D : 1,5 ; E : 2", "D:4") est lue pour la
      série du cursus (voir _coefficient_de_la_serie). Une valeur composite sans code
      de série, ou dont le code n'est pas celui du cursus, reste écartée : il reste
      presque toujours une épreuve à valeur simple, et à défaut le coefficient par
      défaut s'applique.
    - Seules les COEFFICIENT_SESSIONS_RECENTES dernières sessions de la matière
      comptent : les coefficients changent avec les réformes (Maths BAC C : 4 jusqu'en
      1995, 5 de 2001 à 2019, 7 depuis 2022) et les sujets anciens ne doivent pas
      décider de ce qui pèse AUJOURD'HUI.

    Valeur dominante (la plus fréquente) et non moyenne : une transcription erronée
    isolée ne doit pas décaler le coefficient de toute une matière. Départage par la
    plus grande valeur, pour que le résultat ne dépende jamais de l'ordre des lignes.
    """
    return coefficients_par_cursus([cursus]).get(cursus.id, {})


def coefficients_par_cursus(cursus_liste):
    """
    {cursus_id: {subject_id: coefficient}} pour plusieurs examens à la fois, avec la règle de
    _coefficient_par_subject : une requête sur les épreuves, plus celles des matières remplacées (en cache, voir
    quiz.matieres.matieres_remplacees_par_cursus), quel que soit le nombre d'examens. Pour les listes qui couvrent
    tous les examens à la fois (les essais gratuits de l'accueil visiteur) : une requête par examen y coûtait une
    quinzaine d'allers-retours par visite.
    """
    cursus_liste = list(cursus_liste)
    series = {c.id: getattr(getattr(c, "series", None), "code", None) for c in cursus_liste}
    # Une matière que l'examen a remplacée n'y a plus de coefficient : celui de ses vieux sujets (la Physique-Chimie
    # du BAC D à 4) ne doit plus rien peser, ni dans la séance, ni dans les priorités, ni dans la recherche.
    remplacees = matieres_remplacees_par_cursus(cursus_liste)
    lignes = defaultdict(lambda: defaultdict(list))  # cursus_id -> subject_id -> [(année, valeur)]
    for cursus_id, subject_id, brut, annee in (
        Lesson.cursus.through.objects.filter(
            cursus_id__in=series, lesson__statut=StatutContenu.VALIDE,
        )
        .exclude(lesson__coefficient="")
        .exclude(lesson__nature_epreuve="PRATIQUE")
        .values_list("cursus_id", "lesson__subject_id", "lesson__coefficient", "lesson__year")
    ):
        if subject_id in remplacees.get(cursus_id, ()):
            continue
        valeur = _coefficient_de_la_serie(brut, series[cursus_id])
        if valeur is not None:
            lignes[cursus_id][subject_id].append((annee or 0, valeur))

    resultat = {}
    for cursus_id, par_matiere in lignes.items():
        dominants = resultat.setdefault(cursus_id, {})
        for subject_id, paires in par_matiere.items():
            sessions = sorted({annee for annee, _ in paires}, reverse=True)[:COEFFICIENT_SESSIONS_RECENTES]
            compteur = Counter(valeur for annee, valeur in paires if annee in sessions)
            dominants[subject_id] = max(compteur.most_common(), key=lambda paire: (paire[1], paire[0]))[0]
    return resultat


# Les coefficients d'une matière changent avec les réformes : on ne regarde que ses
# trois dernières sessions (années de sujets), comptées depuis son sujet le plus
# récent pour qu'une matière dont le dernier sujet date de 2019 garde une valeur.
# Trois et non dix ans : sur dix ans, la Littérature du Probatoire sortait à 4 (sujets
# 2015-2019) alors qu'elle est à 2 depuis 2021, la SVT du BAC D à 5 au lieu de 4, la
# Chimie du BAC C/D à 2 au lieu de 1,5. Trois sessions suffisent encore à absorber
# une transcription erronée isolée (valeur dominante, voir ci-dessus).
COEFFICIENT_SESSIONS_RECENTES = 3

_NOMBRE = r"\d+(?:[.,]\d+)?"
_CODES = r"(?:séries?\s+)?[A-Za-z][A-Za-z0-9]*(?:\s*(?:,|/|-|\bet\b)\s*[A-Za-z][A-Za-z0-9]*)*"
_SEGMENT_CODES_PUIS_VALEUR = re.compile(rf"^\s*(?P<codes>{_CODES})\s*:\s*(?P<nombre>{_NOMBRE})\s*$", re.IGNORECASE)
_SEGMENT_VALEUR_PUIS_CODES = re.compile(rf"^\s*(?P<nombre>{_NOMBRE})\s*\(\s*(?P<codes>{_CODES})\s*\)\s*$", re.IGNORECASE)
# Séparateurs entre deux séries : ";", un "/" suivi d'un chiffre ("7(C)/6(E)", mais pas
# "C/D/TI : 2"), une virgule qui suit un chiffre ("C : 04, E : 03", mais pas "C,D : 1,5").
_SEPARATEUR_DE_SEGMENTS = re.compile(r";|/(?=\s*\d)|(?<=\d),(?=\s*[A-Za-z])")


def _coefficient_de_la_serie(brut, serie):
    """
    Valeur numérique d'un coefficient transcrit tel que sur le sujet, pour la série
    donnée ; None quand on ne peut pas dire. Formes lues : "4", "1,5", "02", "7(C) /
    6(E)", "C,D : 1,5 ; E : 2", "D-TI:2", "A : 4 ; C, D, TI : 3". Une forme que cet
    analyseur ne comprend pas ("4 (2 en A5)", "5/4") donne None plutôt qu'une
    supposition : l'appelant retombe alors sur une autre épreuve ou sur le défaut.
    """
    texte = (brut or "").strip()
    try:
        valeur = float(texte.replace(",", "."))
        return valeur if valeur > 0 else None
    except ValueError:
        pass
    if not serie:
        return None
    for segment in _SEPARATEUR_DE_SEGMENTS.split(texte):
        trouve = _SEGMENT_CODES_PUIS_VALEUR.match(segment) or _SEGMENT_VALEUR_PUIS_CODES.match(segment)
        if not trouve:
            continue
        codes = re.sub(r"(?i)séries?\s+", "", trouve["codes"])
        jetons = {j.strip().upper() for j in re.split(r"[,/-]|\bet\b", codes, flags=re.IGNORECASE) if j.strip()}
        if serie.upper() in jetons:
            valeur = float(trouve["nombre"].replace(",", "."))
            return valeur if valeur > 0 else None
    return None


def _maitrise_par_subject(profil, cursus):
    """
    Taux de réussite par matière (0 à 1) sur ce cursus, pour les seules matières
    réellement pratiquées (voir REPONSES_MINIMUM_MAITRISE_MATIERE). Une matière
    absente du résultat n'a pas été assez pratiquée pour qu'on en dise quoi que ce
    soit - à l'appelant de la traiter comme "tout reste à faire", jamais comme une
    matière maîtrisée.

    Mêmes restrictions que _poids_par_theme : uniquement les réponses sourcées d'un
    CompetenceItem, qui seul porte une matière sans ambiguïté.
    """
    stats = defaultdict(lambda: {"total": 0, "reussies": 0})
    for reponse in (
        QuizAnswer.objects.filter(
            quiz_question__session__profil=profil,
            quiz_question__session__cursus=cursus,
            quiz_question__competence_item__isnull=False,
            quiz_question__session__rejeu_de__isnull=True,  # D4 : un rejeu est neutre pour la maîtrise
            quiz_question__session__chrono_actif=False,  # neutre pour la maîtrise aussi (voir quiz.chrono)
        )
        .select_related("quiz_question__competence_item")
    ):
        s = stats[reponse.quiz_question.competence_item.subject_id]
        s["total"] += 1
        if reponse.est_correcte:
            s["reussies"] += 1
    return {
        subject_id: s["reussies"] / s["total"]
        for subject_id, s in stats.items()
        if s["total"] >= REPONSES_MINIMUM_MAITRISE_MATIERE
    }


def _subjects_par_priorite(profil, cursus):
    """
    Matières du cursus, de la plus utile à travailler aujourd'hui à la moins utile.

    `coefficient x (1 - maîtrise)` : ce qui pèse à l'examen, pondéré par ce qui n'est
    pas encore acquis. Une matière jamais pratiquée compte comme entièrement à
    découvrir, donc les matières à fort coefficient passent naturellement en premier
    pour un élève qui démarre ; une matière déjà maîtrisée descend d'elle-même sans
    jamais disparaître.

    Remplace un tri par ordre ALPHABÉTIQUE de libellé, qui était le vrai point faible
    du plan : un élève de BAC D sans révision due ni lecture en cours tournait en
    boucle sur les trois premières matières de l'alphabet, quel que soit leur poids au
    baccalauréat ou son niveau réel. Seule la rotation des matières (voir
    _construire_seance) l'en sortait, et elle ne fait que décaler le problème d'un cran.

    Départage par libellé : à score égal, l'ordre ne doit pas dépendre du SGBD.
    """
    subjects = list(matieres_avec_epreuves(cursus))
    coefficients = _coefficient_par_subject(cursus)
    maitrise = _maitrise_par_subject(profil, cursus)

    def score(subject):
        poids = coefficients.get(subject.id, COEFFICIENT_PAR_DEFAUT)
        return poids * (1 - maitrise.get(subject.id, 0.0))

    # Un profil qui a déclaré ses matières (GCE : pas de séries) ne reçoit un plan que sur elles.
    return restreindre_matieres(profil, sorted(subjects, key=lambda s: (-score(s), s.label)))


def seance_supplementaire(profil, cursus, date=None):
    """
    Une séance de PLUS, pour l'élève qui a fini la sienne et veut continuer.

    "Continuer quand même" renvoyait jusqu'ici vers la liste des thèmes fréquents,
    c'est-à-dire vers le catalogue auquel tout ce travail sert justement à se
    substituer : on lui disait "voilà ce qu'il faut faire aujourd'hui", il le faisait,
    et pour sa peine on lui rendait la charge de choisir. Une séance finie doit pouvoir
    être suivie d'une autre séance, pas d'une liste.

    Jamais créée d'office, seulement sur demande explicite : c'est ce qui préserve la
    promesse d'une seule chose à faire. Tant que la séance en cours n'est pas terminée,
    cet appel la renvoie telle quelle plutôt que d'en empiler une deuxième.

    Les thèmes déjà travaillés aujourd'hui sont exclus - reproposer le thème qu'on
    vient de finir serait la pire réponse possible à "je veux continuer". La matière,
    elle, peut revenir : sur un cursus où une seule matière a du contenu, l'exclure
    reviendrait à ne rien proposer.

    Renvoie None quand il n'y a plus rien à proposer.
    """
    date = date or timezone.localdate()
    seances_du_jour = list(SeanceJournaliere.objects.filter(profil=profil, cursus=cursus, date=date))
    if not seances_du_jour:
        return None

    courante = max(seances_du_jour, key=lambda s: s.ordre)
    if courante.statut != StatutSeance.TERMINEE:
        return courante

    proposition = _construire_seance(
        profil, cursus,
        themes_interdits={s.theme_id for s in seances_du_jour if s.theme_id},
        # On ne se calibre pas deux fois dans la même journée.
        avec_calibrage=False,
    )
    if proposition is None:
        return None

    seance, _ = SeanceJournaliere.objects.get_or_create(
        profil=profil, cursus=cursus, date=date, ordre=courante.ordre + 1, defaults=proposition,
    )
    return seance


# Nombre de refus acceptés dans une journée avant de rendre la main. Au-delà, ce n'est
# plus un mauvais tirage, c'est que l'élève sait ce qu'il veut travailler et que nos
# priorités ne le rejoignent pas aujourd'hui : lui reproposer une dixième séance serait
# s'obstiner. On lui rend alors le catalogue, qui redevient la bonne réponse.
REFUS_MAX_PAR_JOUR = 3


def remplacer_seance(profil, cursus, date=None):
    """
    "Ce n'est pas ce que je veux réviser" : remplace la séance du jour par une autre,
    sur un thème différent.

    Ce lien renvoyait jusqu'ici vers la liste des thèmes fréquents - même défaut que
    "Continuer quand même" (voir seance_supplementaire) : l'élève signale que notre
    sélection est à côté, et on lui répond par un catalogue de 130 thèmes. Un coach à
    qui on dit "pas ça" propose autre chose ; il ne tend pas le sommaire.

    La séance refusée est conservée au statut REMPLACEE, jamais supprimée : elle ne
    compte pas comme faite, elle ne bloque aucune rotation (voir _matieres_recentes,
    qui ne regarde que les séances TERMINÉES), et elle reste la trace que notre
    sélection s'est trompée.

    Renvoie None quand il n'y a plus rien à proposer, ou après REFUS_MAX_PAR_JOUR -
    à l'appelant d'afficher alors le catalogue, qui redevient la bonne réponse.
    """
    date = date or timezone.localdate()
    seances_du_jour = list(SeanceJournaliere.objects.filter(profil=profil, cursus=cursus, date=date))
    if not seances_du_jour:
        return None

    courante = max(seances_du_jour, key=lambda s: s.ordre)
    if courante.statut == StatutSeance.TERMINEE:
        # Refuser une séance déjà faite n'a pas de sens - c'est "continuer" qu'il
        # voulait (voir seance_supplementaire), et l'écran ne propose de toute façon
        # pas ce bouton dans cet état.
        return courante
    if sum(1 for s in seances_du_jour if s.statut == StatutSeance.REMPLACEE) >= REFUS_MAX_PAR_JOUR:
        return None

    proposition = _construire_seance(
        profil, cursus,
        themes_interdits={s.theme_id for s in seances_du_jour if s.theme_id},
        # On ne se calibre pas deux fois dans la même journée.
        avec_calibrage=False,
    )
    # Rien trouvé : on garde la séance en cours plutôt que de laisser l'élève sans
    # rien. Marquer REMPLACEE avant d'avoir un remplaçant le laisserait devant un
    # écran vide - d'où cet ordre, et pas l'inverse.
    if proposition is None:
        return None

    remplacante, creee = SeanceJournaliere.objects.get_or_create(
        profil=profil, cursus=cursus, date=date, ordre=courante.ordre + 1, defaults=proposition,
    )
    if creee:
        courante.statut = StatutSeance.REMPLACEE
        courante.save(update_fields=["statut"])
    return remplacante


# Coefficient à partir duquel on le cite comme raison : au-dessus du coefficient par
# défaut, sinon la phrase "coefficient 2" ne distingue rien - c'est la valeur la plus
# répandue du corpus (voir COEFFICIENT_PAR_DEFAUT).
COEFFICIENT_REMARQUABLE_MIN = COEFFICIENT_PAR_DEFAUT + 0.5


def raisons_de_la_seance(seance):
    """
    Pourquoi CETTE séance et pas une autre, en phrases vérifiables.

    Le produit repose entièrement sur la crédibilité de sa recommandation : un élève
    qui ne comprend pas pourquoi on lui propose ce thème n'a aucune raison de nous
    croire plutôt que de retourner choisir lui-même. Chaque ligne renvoyée ici est un
    fait déjà en base - une fréquence comptée, un coefficient transcrit d'une épreuve,
    une réponse qu'il a lui-même ratée - jamais une reformulation de l'intention.

    Volontairement AUCUNE raison inventée quand on ne sait pas : mieux vaut une seule
    ligne vraie que trois lignes dont une est devinée. La fréquence à l'examen n'est
    pas reprise ici - elle a déjà son badge (voir _frequence_du_theme), et la répéter
    ferait du remplissage.

    Renvoie une liste de dicts {code, texte} : le code pilote l'icône côté frontend,
    le texte est écrit ici parce qu'il dépend de chiffres que seul le serveur a.
    """
    raisons = []
    # Les textes suivent la langue du cursus visé par la séance (voir quiz.textes) : le GCE est en anglais.
    langue = textes.langue_de(seance.cursus)

    if seance.origine == OrigineSeance.DIAGNOSTIC:
        return [{"code": "calibrage", "texte": textes.texte("raison.calibrage", langue)}]

    if seance.subject_id and seance.cursus_id:
        coefficient = _coefficient_par_subject(seance.cursus).get(seance.subject_id)
        if coefficient and coefficient >= COEFFICIENT_REMARQUABLE_MIN:
            # Coefficient tel que transcrit sur les épreuves de ce cursus (voir
            # _coefficient_par_subject) - jamais un barème que nous aurions décidé.
            valeur = int(coefficient) if coefficient == int(coefficient) else coefficient
            raisons.append({
                "code": "coefficient",
                "texte": textes.texte("raison.coefficient", langue, matiere=seance.subject.label, valeur=valeur),
            })

    if seance.subject_id and seance.cursus_id:
        objectif = objectif_matiere_actif(seance.profil, seance.cursus)
        if objectif is not None and objectif.subject_id == seance.subject_id:
            raisons.append({
                "code": "objectif",
                "texte": textes.texte(
                    "raison.objectif", langue, matiere=seance.subject.label, date=f"{objectif.jusqu_au:%d/%m}",
                ),
            })

    if seance.origine == OrigineSeance.REVISION_DUE and seance.theme_id:
        dernier_echec = (
            QuizAnswer.objects.filter(
                quiz_question__session__profil=seance.profil,
                quiz_question__competence_item__theme_id=seance.theme_id,
            )
            .exclude(resultat_declare=ResultatDeclare.REUSSI)
            .order_by("-answered_at")
            .first()
        )
        if dernier_echec is not None:
            jours = (timezone.localdate() - timezone.localtime(dernier_echec.answered_at).date()).days
            if jours == 0:
                quand = textes.texte("raison.echec_aujourdhui", langue)
            elif jours == 1:
                quand = textes.texte("raison.echec_hier", langue)
            else:
                quand = textes.texte("raison.echec_jours", langue, jours=jours)
            raisons.append({"code": "echec", "texte": textes.texte("raison.echec", langue, quand=quand)})
        else:
            raisons.append({"code": "echec", "texte": textes.texte("raison.echec_defaut", langue)})

    elif seance.origine == OrigineSeance.LECTURE_EN_COURS:
        raisons.append({"code": "lecture", "texte": textes.texte("raison.lecture", langue)})

    if seance.origine != OrigineSeance.LECTURE_EN_COURS and _theme_deja_maitrise(
        seance.profil, seance.cursus, seance.theme,
    ):
        # Dit pourquoi l'étape "méthode" manque : sans cette ligne, une séance sans
        # cours ressemble à un contenu qui manque plutôt qu'à une reconnaissance.
        raisons.append({"code": "maitrise", "texte": textes.texte("raison.maitrise", langue)})

    elif seance.theme_id and seance.origine != OrigineSeance.REVISION_DUE:
        # Jamais répondu sur ce thème : c'est là qu'il y a le plus à gagner, et c'est
        # exactement ce que le parcours cherche en premier (voir _seance_depuis_parcours).
        # Jamais pour un thème dû en révision : il n'entre dans la file que sur un échec,
        # qui peut venir d'une épreuve inédite ou d'une simulation (voir inedit.views et
        # simulations.views), donc sans aucune réponse de QUIZ. La carte disait alors « Ce
        # thème t'a déjà posé problème » et, juste dessous, « Tu ne l'as encore jamais travaillé ».
        deja_repondu = QuizAnswer.objects.filter(
            quiz_question__session__profil=seance.profil,
            quiz_question__competence_item__theme_id=seance.theme_id,
        ).exists()
        if not deja_repondu:
            raisons.append({"code": "jamais", "texte": textes.texte("raison.jamais", langue)})

    return raisons


def libelle_etape(etape, langue=textes.FR, verrouillee=False):
    """
    Le libellé d'une étape de séance dans `langue`, recalculé à l'AFFICHAGE à partir de ce que l'étape porte
    (type, mode, durée, exercice) : le libellé stocké dans `Seance.etapes` a été écrit en français à la création,
    et une séance déjà enregistrée doit s'afficher dans la langue du cursus comme une nouvelle. En français le
    résultat est identique au libellé stocké. Une étape inconnue garde son libellé stocké.
    """
    type_ = etape.get("type")
    if type_ == "cours":
        return textes.texte("etape.cours", langue)
    if type_ == "quiz":
        cle = "etape.diagnostic" if etape.get("mode") == ModeQuiz.DIAGNOSTIC else "etape.quiz"
        return textes.texte(cle, langue, n=etape.get("n"))
    if type_ == "exercice":
        if verrouillee:
            return textes.texte("etape.exercice_verrouille", langue)
        numero = etape.get("numero_exercice")
        titre = etape.get("lesson_title")
        if numero and titre:
            return textes.texte("etape.exercice", langue, numero=numero, titre=titre)
    return etape.get("libelle")


def prochaine_revision(seance):
    """
    Date à laquelle ce thème doit revenir (voir RevisionSchedule et les paliers de
    LEITNER_INTERVALS_JOURS) - le chiffre existait déjà, il n'était simplement jamais
    montré. Le dire en fin de séance ferme la boucle : l'élève sait que ce qu'il vient
    de rater lui reviendra, et n'a donc rien à noter de son côté.

    None quand il n'y a pas d'échéance : un thème jamais raté n'entre pas dans la file,
    et un thème gradué en sort (voir enregistrer_resultat_pour_revision). Dans les deux
    cas, annoncer une révision serait faux.
    """
    if not seance.theme_id:
        return None
    schedule = RevisionSchedule.objects.filter(
        profil=seance.profil, cursus=seance.cursus, theme_id=seance.theme_id,
    ).first()
    return schedule.due_at if schedule else None


def ajuster_duree_seance(profil, cursus, minutes, date=None, choisi=False):
    """
    "Combien de temps as-tu ?" - recompose la séance du jour pour le temps que l'élève
    se donne, sans changer de thème.

    `choisi` : le budget vient de l'élève (ou de la reconduite de son choix, voir
    _reconduire_budget_choisi) et non du système. Seul un budget choisi sera reconduit
    demain.

    Un plan quotidien qui impose 25 minutes ne sert à rien les jours où l'élève en a
    dix : il ne fait rien du tout plutôt que moins. Le thème, lui, ne bouge pas - c'est
    la promesse de la journée, seule sa mise en œuvre se resserre ou s'étire (voir
    _construire_etapes pour la composition de chaque budget).

    Renvoie la séance, inchangée si la durée demandée n'est pas proposée, si la séance
    est déjà terminée, ou si le nouveau budget ne permet plus de vérifier quoi que ce
    soit (voir _contient_quiz) - mieux vaut garder la séance qui marche que la casser
    pour respecter un chiffre.
    """
    seance = seance_du_jour(profil, cursus, date)
    if seance is None or minutes not in BUDGETS_SEANCE_MINUTES:
        return seance
    # Un calibrage a une longueur fixe : le recomposer en « 10 questions » en ferait un quiz
    # ordinaire, et le diagnostic ne situerait plus rien (constaté en le raccourcissant).
    if seance.statut != StatutSeance.PROPOSEE or seance.origine == OrigineSeance.DIAGNOSTIC:
        return seance
    if seance.budget_minutes == minutes:
        # Rien à recomposer, mais l'élève vient de confirmer ce budget : qu'il se reconduise.
        if choisi and not seance.budget_choisi:
            seance.budget_choisi = True
            seance.save(update_fields=["budget_choisi"])
        return seance

    etapes = _construire_etapes(
        cursus, seance.subject, theme=seance.theme, savoir=seance.savoir,
        cours_impose=seance.cours, budget_minutes=minutes, profil=profil,
    )
    if not _contient_quiz(etapes):
        return seance

    seance.etapes = etapes
    seance.budget_minutes = minutes
    seance.budget_choisi = choisi
    seance.save(update_fields=["etapes", "budget_minutes", "budget_choisi"])
    return seance


def exercices_du_theme(cursus, subject, theme):
    """
    Combien d'exercices d'examen traitent ce thème, en tout - le chiffre qui justifie
    le lien "les 33 exercices sur ce thème" sous l'étape d'entraînement.

    La séance n'en propose qu'un ou deux (voir EXERCICES_PAR_SEANCE_MAX) : c'est un
    plafond de temps, pas une limite de contenu. Sans ce chiffre, l'élève n'a aucune
    idée de la profondeur disponible et croit que c'est tout ce qu'on a.
    """
    if theme is None or subject is None:
        return 0
    return len({
        (lesson_id, numero)
        for lesson_id, numero in Question.objects.filter(
            themes=theme, exercise__lesson__statut=StatutContenu.VALIDE,
            exercise__lesson__subject=subject, exercise__lesson__cursus=cursus,
        ).values_list("exercise__lesson_id", "exercise__numero_exercice")
    })


def items_rates(session):
    """Les CompetenceItem que l'élève a ratés dans cette session, dans l'ordre où il les a
    vus. Une question ouverte sans déclaration ne compte pas : elle n'a pas été jugée. Les
    questions d'avant la bascule (sans competence_item) sont exclues - on ne sait pas les
    re-proposer telles quelles."""
    rates = []
    for quiz_question in session.quiz_questions.select_related("competence_item", "answer").order_by("ordre"):
        answer = getattr(quiz_question, "answer", None)
        if quiz_question.competence_item_id is None or answer is None or answer.est_correcte:
            continue
        rates.append(quiz_question.competence_item)
    return rates


def session_des_ratees(profil, session):
    """
    Une nouvelle session qui ne reprend QUE les questions ratées de `session` : la suite
    naturelle d'un résultat, plutôt qu'un nouveau tirage au hasard qui laisserait les
    lacunes du moment. Lève ValueError quand il n'y a rien à refaire.
    """
    items = items_rates(session)
    if not items:
        raise ValueError("Aucune question ratée à refaire.")
    refaite = QuizSession.objects.create(
        profil=profil, cursus=session.cursus, subject=session.subject, mode=ModeQuiz.PRATIQUE,
    )
    creer_questions(refaite, items)
    return refaite
