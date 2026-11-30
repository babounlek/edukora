from django.conf import settings
from django.http import Http404, HttpResponse

from aide.models import ArticleAide
from inedit.models import EpreuveInedite

from . import cache_moteurs, pages_examen, pages_statiques
from .models import Cours, Country, Langue, Lesson, StatutContenu
from .segments_url import chemin_public

# django.contrib.sitemaps résout le domaine via request.get_host() ou le framework
# Sites - les deux donneraient le domaine de CETTE API, pas celui du frontend où les
# pages sont réellement consultables. On construit donc le XML à la main avec
# settings.FRONTEND_URL plutôt que de lutter contre ces hypothèses. Ça suppose qu'en
# production, /sitemap.xml et /sitemap-N.xml sur le domaine du frontend sont routés
# (reverse proxy) vers cette API - à mettre en place au moment du déploiement.

# Plafond volontairement plus bas que la limite du protocole (50 000 URLs/fichier) :
# des fichiers plus petits sont re-crawlés plus vite et restent simples à déboguer.
# /sitemap.xml sert toujours un sitemap index qui pointe vers un ou plusieurs
# /sitemap-N.xml d'au plus MAX_URLS_PER_SITEMAP chacun - même à un seul fichier
# aujourd'hui, cette structure absorbe la croissance du catalogue sans changement
# d'URL ni de format plus tard.
MAX_URLS_PER_SITEMAP = 1000

_STATIC_PAGES = [
    ("/tarifs", "0.5", "weekly"),
    ("/aide", "0.6", "weekly"),
    ("/cgu", "0.3", "monthly"),
    ("/confidentialite", "0.3", "monthly"),
    ("/a-propos", "0.4", "monthly"),
]

# Catalogue, liste des épreuves et liste des cours existent une fois par pays (/cm, /cm/epreuves, /cm/cours, ...) -
# voir CataloguePage/EpreuvesListPage/CoursListPage côté frontend, qui filtrent par pays via l'URL :
# chacune affiche un résultat différent selon le pays, donc mérite sa propre entrée
# indexable plutôt qu'une seule version mélangée.
_PER_COUNTRY_PAGES = [
    ("", "1.0", "daily"),
    ("/epreuves", "0.9", "daily"),
    ("/cours", "0.8", "daily"),
    # « Les thèmes qui reviennent le plus » : l'argument central du produit, qui n'avait aucune entrée au sitemap.
    ("/themes-frequents", "0.8", "weekly"),
]


def _url_entry(loc, lastmod=None, priority="0.5", changefreq="weekly", alternates=None):
    lastmod_tag = f"<lastmod>{lastmod.date().isoformat()}</lastmod>" if lastmod else ""
    alternates_tags = "".join(
        f'<xhtml:link rel="alternate" hreflang="{langue}" href="{href}"/>' for langue, href in (alternates or {}).items()
    )
    return (
        f"<url><loc>{loc}</loc>{lastmod_tag}"
        f"<changefreq>{changefreq}</changefreq><priority>{priority}</priority>{alternates_tags}</url>"
    )


def _versions(langue):
    """Les versions d'un contenu rédigé dans `langue` (Langue.FR / Langue.EN) : une seule, la sienne."""
    return "en" if langue == Langue.EN else "fr"


def _entries(base, path, versions, **kwargs):
    """Les entrées d'une page. `path` est le chemin interne, en français ; `versions` (mêmes valeurs que dans
    catalog.prerendu) :
    - "fr" : la seule adresse française (sans préfixe) - un contenu du BEPC, du Probatoire, du BAC ;
    - "en" : la seule adresse anglaise (`/en`, avec ses propres segments : `/en/cm/past-papers/x`, voir segments_url)
      - un contenu rédigé en anglais (le GCE). Son adresse française n'est que le même texte anglais sous une
      interface française : annoncée aussi, elle faisait classer une page GCE sur deux « en double » par Google ;
    - "fr+en" : les deux, chacune déclarant l'autre en hreflang (le français est la version par défaut) - les pages
      vraiment écrites dans chaque langue (accueil, listes, tarifs, mentions, article d'aide traduit).
    Toutes les pages restent joignables dans les deux langues de l'interface ; le sitemap n'annonce que celles-là."""
    fr = f"{base}{path}"
    en = f"{base}{chemin_public(path, 'en')}"
    if versions == "fr":
        return [_url_entry(fr, **kwargs)]
    if versions == "en":
        return [_url_entry(en, **kwargs)]
    alternates = {"fr": fr, "en": en, "x-default": fr}
    return [_url_entry(fr, alternates=alternates, **kwargs), _url_entry(en, alternates=alternates, **kwargs)]


def _all_entries():
    """Reconstruite depuis la base VALIDE, jamais de fichier à régénérer à la main. Gardée en cache par _fichiers,
    vidé à chaque lot de contenu appliqué : le sitemap suit le contenu publié."""
    base = settings.FRONTEND_URL
    entries = []
    for path, priority, changefreq in _STATIC_PAGES:
        entries.extend(_entries(base, path, "fr+en", priority=priority, changefreq=changefreq))

    # La page des fiches, en français seulement et dès qu'une fiche gratuite est publiée (voir pages_statiques).
    if pages_statiques.fiches_publiques().exists():
        entries.extend(_entries(base, "/fiches-edukora", "fr", priority="0.7", changefreq="weekly"))

    for country_code in Country.objects.filter(actif=True).values_list("code", flat=True):
        code = country_code.lower()
        for path, priority, changefreq in _PER_COUNTRY_PAGES:
            entries.extend(_entries(base, f"/{code}{path}", "fr+en", priority=priority, changefreq=changefreq))

    # Une page d'atterrissage par examen qui porte au moins une épreuve publiée (voir catalog.pages_examen) : mêmes
    # règles de langue que les épreuves (son texte est dans la langue de l'examen : l'anglais pour le GCE).
    for country_code in Country.objects.filter(actif=True).values_list("code", flat=True):
        code = country_code.lower()
        for cursus, _n in pages_examen.cursus_avec_epreuves(code):
            entries.extend(_entries(
                base, f"/{code}/examens/{pages_examen.slug_cursus(cursus)}", _versions(cursus.langue),
                priority="0.9", changefreq="weekly",
            ))

    lessons = Lesson.objects.visibles().select_related("subject__country").only(
        "slug", "updated_at", "est_vitrine", "subject__country__code", "subject__langue",
    )
    for lesson in lessons:
        country_code = lesson.subject.country.code.lower()
        # Une épreuve vitrine (corrigé en accès libre) a pour page canonique son lecteur (voir catalog.prerendu) :
        # annoncer sa fiche la faisait classer « Autre page avec balise canonique correcte ».
        lire = "/lire" if lesson.est_vitrine else ""
        entries.extend(_entries(
            base, f"/{country_code}/epreuves/{lesson.slug}{lire}", _versions(lesson.subject.langue),
            lastmod=lesson.updated_at, priority="0.7",
        ))

    # cursus__country__actif (pas subject__country__actif comme pour Lesson ci-dessus) :
    # même filtre que catalog.inedit_bridge.build_inedit_queryset - EpreuveInedite.cursus
    # est un M2M (comme Lesson.cursus) mais toujours non-vide (imposé par
    # inedit.ingestion), donc .first().country reste un chemin fiable vers Country.
    # distinct() : indispensable depuis que EpreuveInedite.cursus est un M2M - le
    # filtre cursus__country__actif traverse la table M2M, donc une épreuve commune à
    # plusieurs séries (ex. BAC C/E) produirait un <url> par cursus sans ce distinct()
    # (même correctif que catalog.inedit_bridge.build_inedit_queryset).
    epreuves_inedites = (
        EpreuveInedite.objects.filter(statut=StatutContenu.VALIDE, cursus__country__actif=True)
        .select_related("subject")
        .prefetch_related("cursus__country")
        .only("slug", "updated_at", "subject__langue")
        .distinct()
    )
    for epreuve in epreuves_inedites:
        country_code = epreuve.cursus.first().country.code.lower()
        entries.extend(_entries(
            base, f"/{country_code}/epreuves-inedites/{epreuve.slug}", _versions(epreuve.subject.langue),
            lastmod=epreuve.updated_at, priority="0.7",
        ))

    # L'adresse de LECTURE (/lire), pas la fiche /cours/<slug> : les cours sont en accès libre, donc la fiche
    # redirige tout visiteur anonyme (Googlebot compris) vers /lire (voir CoursDetailPage). Annoncer la fiche faisait
    # classer ~14 000 URL du sitemap en « Page avec redirection » dans la Search Console.
    for cours in Cours.objects.visibles().select_related("subject").only("slug", "updated_at", "subject__langue"):
        entries.extend(_entries(
            base, f"/cours/{cours.slug}/lire", _versions(cours.subject.langue), lastmod=cours.updated_at,
            priority="0.7",
        ))

    # Centre d'aide : un article n'a de version anglaise indexable que s'il est traduit (sinon /en/help/x ne serait que
    # du français habillé d'une interface anglaise, comme pour un corrigé de BEPC - même règle que plus haut).
    for article in ArticleAide.objects.filter(publie=True).only("slug", "maj_le", "titre_en", "corps_en"):
        entries.extend(_entries(
            base, f"/aide/{article.slug}", "fr+en" if article.traduit else "fr", lastmod=article.maj_le, priority="0.5",
        ))

    return entries


def _chunks(entries):
    chunks = [entries[i:i + MAX_URLS_PER_SITEMAP] for i in range(0, len(entries), MAX_URLS_PER_SITEMAP)]
    return chunks or [[]]


def _fichiers():
    """Le XML de chaque /sitemap-N.xml, dans l'ordre. Calculé une fois pour tous (voir catalog.cache_moteurs) : chaque
    fichier reconstruisait la liste entière, soit 20 fois le même calcul de 5 à 10 s quand Google les lisait tous."""
    def calcul():
        return [
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'
            + "".join(chunk)
            + "</urlset>"
            for chunk in _chunks(_all_entries())
        ]

    return cache_moteurs.lire_ou_calculer("sitemap", calcul)


def sitemap_index(request):
    base = settings.FRONTEND_URL
    sitemaps = "".join(f"<sitemap><loc>{base}/sitemap-{i + 1}.xml</loc></sitemap>" for i in range(len(_fichiers())))
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        + sitemaps
        + "</sitemapindex>"
    )
    return HttpResponse(xml, content_type="application/xml")


def sitemap_chunk(request, page):
    fichiers = _fichiers()
    index = page - 1
    if index < 0 or index >= len(fichiers):
        raise Http404("Sitemap introuvable.")
    return HttpResponse(fichiers[index], content_type="application/xml")
