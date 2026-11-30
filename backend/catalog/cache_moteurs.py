"""Cache de ce qui est servi aux moteurs de recherche : le sitemap et les pages d'ensemble prérendues (voir
catalog.sitemap et catalog.prerendu).

Sans lui, chacun des 20 fichiers du sitemap reconstruisait la liste entière des ~20 000 adresses (5 à 10 s chacun en
production), et l'accueil servi à Googlebot comptait les épreuves série par série à chaque passage (3 à 10 s). Le
serveur n'a que 3 processus : pendant ce temps, les autres pages demandées par Googlebot attendaient leur tour, et
Google, qui ralentit son exploration quand un site répond lentement, laissait ~9 000 pages « Détectées, actuellement non
indexées » (Search Console du 2026-11-30).

Des fichiers, communs aux processus gunicorn (le cache « moteurs », voir settings.CACHES) : le sitemap est calculé une
fois pour tous. Vidé à chaque lot de contenu appliqué (voir synchro.moteur) ; sinon, il se recalcule au bout de
MOTEURS_CACHE_SECONDES (0 le désactive, comme dans les tests, où le contenu change d'un test à l'autre).
"""
import logging

from django.conf import settings
from django.core.cache import caches

logger = logging.getLogger(__name__)


def lire_ou_calculer(cle, calcul):
    """La valeur rangée sous `cle`, ou `calcul()` (rangé pour la suite). Un cache illisible ou plein ne doit jamais
    empêcher de servir la page : on calcule, comme avant."""
    duree = settings.MOTEURS_CACHE_SECONDES
    if not duree:
        return calcul()
    try:
        en_cache = caches["moteurs"].get(cle)
    except Exception:
        logger.exception("Cache des moteurs illisible")
        en_cache = None
    if en_cache is None:
        # Rangé dans un tuple : None est une valeur légitime (page introuvable), à distinguer d'une clé absente.
        en_cache = (calcul(),)
        try:
            caches["moteurs"].set(cle, en_cache, duree)
        except Exception:
            logger.exception("Cache des moteurs non écrit")
    return en_cache[0]


def oublier():
    """Vide le cache : un lot de contenu vient d'être appliqué, ses épreuves et cours doivent apparaître tout de suite
    au sitemap et sur les pages d'ensemble. Ne lève jamais."""
    try:
        caches["moteurs"].clear()
    except Exception:
        logger.exception("Cache des moteurs non vidé")
