"""Pages prérendues pour les moteurs de recherche (Googlebot, Bingbot...).

Le frontend est une SPA : le HTML d'origine est le même pour toutes les pages (titre générique, aucun texte), et
le vrai contenu n'apparaît qu'après l'exécution du JavaScript et deux appels d'API. Un moteur de recherche qui
n'attend pas assez, ou qui juge le résultat trop proche d'une autre page, classe l'URL « Explorée, actuellement
non indexée » ou « Google n'a pas choisi la même URL canonique » (Search Console). Caddy détecte ces robots par
leur User-Agent et leur envoie la page ici : le HTML complet de la page - titre, description, lien canonique,
hreflang, texte - sans attendre de JavaScript (voir docker/caddy/Caddyfile). Les visiteurs n'y passent jamais.

Règle d'or : on ne sert que ce qu'un visiteur ANONYME voit déjà dans l'application. Un cours : la version libre,
sans ses exercices d'application (payants). Une épreuve : le sujet, jamais le corrigé - sauf une épreuve vitrine
(Lesson.est_vitrine), dont le corrigé est en accès libre pour un visiteur anonyme : elle sert tout le contenu du
lecteur. Une épreuve inédite :
seulement sa fiche (titre, matière, public), jamais l'énoncé. Servir autre chose serait à la fois une fuite de
contenu payant et un contenu différent de celui des visiteurs (ce que les moteurs sanctionnent).

Une page, une adresse (clé `versions` de chaque page : "fr", "en" ou "fr+en") :
- un contenu n'existe que dans sa langue : un contenu français (BEPC, Probatoire, BAC) a pour seule adresse la forme
  française, un contenu rédigé en anglais (GCE) la forme anglaise (`/en/lessons/x/read`). Sous l'autre adresse (lien
  de partage, bascule de langue de l'interface), la page déclare celle-là pour canonical et n'annonce aucun hreflang,
  et elle est servie exactement comme elle : liens, libellés et image dans la langue du contenu. Les deux adresses
  d'un contenu anglais se déclaraient chacune canonique, avec le même texte : Google en écartait une sur deux
  (« Page en double : Google n'a pas choisi la même URL canonique », Search Console du 2026-11-30, ~1 950 pages) ;
- seules les pages réellement traduites (pages d'ensemble, article d'aide traduit) ont deux adresses, chacune son
  canonical, avec hreflang des deux côtés (comme le sitemap) ;
- le lecteur de cours est la page canonique d'un cours (la fiche `/cours/x` y redirige les visiteurs) ; le lecteur
  d'une épreuve exige un compte, c'est donc la fiche `/<pays>/epreuves/x` qui est canonique - sauf pour une
  épreuve vitrine, dont le lecteur est ouvert à tous : c'est lui, la page canonique, comme un cours.
"""
import json
import re
from html import escape as echapper_texte

import markdown
from django.conf import settings
from django.http import HttpResponse
from django.utils.cache import patch_vary_headers
from django.utils.html import escape

from aide.models import ArticleAide
from inedit.models import EpreuveInedite

from . import cache_moteurs, pages_examen, pages_statiques
from .apercu_partage import (
    _CHEMIN_RE, LOCALES_OG, TEXTES, description_cours, description_epreuve, examen_du_cours, langue_du_chemin,
    titre_cours, titre_epreuve,
)
from .libelles import libelle_cursus
from .models import Cours, Langue, Lesson, StatutContenu
from .segments_url import chemin_interne, chemin_public

# Les formules LaTeX sont mises à l'abri du Markdown (les `_` et `*` d'une formule seraient lus comme de
# l'italique), puis remises telles quelles, échappées : le texte reste lisible pour un robot.
_MATH_RE = re.compile(r"\$\$[\s\S]+?\$\$|\$[^$\n]+?\$")
# Renvois internes des contenus : « [Thalès](COURS_REF:theoreme-de-thales) » et le marqueur seul « [COURS_LINK:slug] ».
_RENVOI_COURS_RE = re.compile(r"\]\(COURS_REF:([^)\s]+)\)")
_MARQUEUR_COURS_RE = re.compile(r"^\[COURS_LINK:([^\]\s]+)\]\s*$", re.MULTILINE)

LIBELLES = {
    "fr": {"accueil": "Accueil", "liste_cours": "Tous les cours", "liste_epreuves": "Toutes les épreuves",
           "voir_cours": "Voir le cours", "introuvable": "Page introuvable"},
    "en": {"accueil": "Home", "liste_cours": "All lessons", "liste_epreuves": "All past papers",
           "voir_cours": "See the lesson", "introuvable": "Page not found"},
}


def _html(texte_markdown, langue_page):
    """Le Markdown d'un contenu en HTML, renvois entre cours résolus vers de vraies adresses."""
    def adresse_cours(slug):
        return chemin_public(f"/cours/{slug}/lire", langue_page)

    texte = _RENVOI_COURS_RE.sub(lambda m: f"]({adresse_cours(m.group(1))})", texte_markdown or "")
    voir = LIBELLES[langue_page]["voir_cours"]
    texte = _MARQUEUR_COURS_RE.sub(lambda m: f"[{voir}]({adresse_cours(m.group(1))})", texte)

    spans = []

    def abriter(match):
        spans.append(match.group(0))
        return f"@@MATH{len(spans) - 1}@@"

    html = markdown.markdown(_MATH_RE.sub(abriter, texte), extensions=["tables", "fenced_code", "nl2br"])
    for index, span in enumerate(spans):
        html = html.replace(f"@@MATH{index}@@", echapper_texte(span, quote=False))
    return html


def _page_cours(ident, langue_page, pays=None):
    cours = Cours.objects.visibles().par_slug_ou_id(ident).select_related("subject__country").first()
    if not cours:
        return None
    langue = "en" if cours.subject.langue == Langue.EN else "fr"
    header = cours.header_info()
    meta = [header["matiere"], header["serie_libelle"], cours.sous_theme]
    if cours.duree_estimee_min:
        meta.append(f"{cours.duree_estimee_min} min")
    code_pays = cours.subject.country.code.lower()
    examen = examen_du_cours(cours)
    return {
        "titre": cours.titre,
        # Le <title> dit « cours » et l'examen ; la description, le début de la règle (voir apercu_partage).
        "titre_page": titre_cours(cours, langue, examen),
        "description": description_cours(cours, langue, examen),
        "interne": f"/cours/{cours.slug}/lire",
        "versions": langue,
        "meta": [m for m in meta if m],
        # Ce que lit un visiteur anonyme (voir access.views.read_cours) : jamais les exercices d'application.
        "corps": cours.libre_markdown(),
        "fil": [("accueil", f"/{code_pays}"), ("liste_cours", f"/{code_pays}/cours"), (cours.titre, f"/cours/{cours.slug}/lire")],
        "liens": [("liste_cours", f"/{code_pays}/cours")],
        "image": f"{settings.FRONTEND_URL}/partage-image/cours/{cours.slug}.png" + ("?lang=en" if langue_page == "en" else ""),
    }


def _autres_epreuves_markdown(lesson, code_pays, langue, langue_page, limite=10):
    """Les épreuves voisines (même matière, même examen, autres années) : un lien de chacune vers les autres, comme la
    page rendue en a (« Autres épreuves de Mathématiques »). Sans cela, une épreuve n'avait pour les moteurs que deux
    liens sortants dans son HTML initial (audit du 2026-11-12, SEO-08)."""
    voisines = (
        Lesson.objects.visibles().filter(subject=lesson.subject, cursus__in=lesson.cursus.all())
        .exclude(pk=lesson.pk).order_by("-year", "title").distinct()[:limite]
    )
    lignes = [
        f"- [{v.title}]({chemin_public(f'/{code_pays}/epreuves/{v.slug}', langue_page)})" for v in voisines
    ]
    if not lignes:
        return ""
    titre = f"Other {lesson.subject.label} papers" if langue == "en" else f"Autres épreuves de {lesson.subject.label}"
    return "\n\n## " + titre + "\n\n" + "\n".join(lignes)


def _cours_associes_markdown(lesson, langue, langue_page):
    """Les « Cours associés » de l'épreuve, tels que sa page les montre à tout visiteur (EpreuveDetailPage, même source
    que LessonSerializer.get_related_cours : les rappels de méthode de ses exercices), en liens vers leur lecteur, la
    page canonique d'un cours. Sans eux, aucune page servie aux moteurs ne menait à un cours : les ~15 000 cours
    n'étaient connus que par le sitemap, et Google les jugeait sans importance (« Détectée / Explorée, actuellement non
    indexée », Search Console du 2026-11-30). 86 % des cours sont rattachés à au moins une épreuve."""
    cours = (
        Cours.objects.visibles().filter(rappels_source__exercise__lesson=lesson)
        .order_by("titre").distinct().only("slug", "titre")
    )
    lignes = [f"- [{c.titre}]({chemin_public(f'/cours/{c.slug}/lire', langue_page)})" for c in cours]
    if not lignes:
        return ""
    titre = "Related lessons" if langue == "en" else "Cours associés"
    return "\n\n## " + titre + "\n\n" + "\n".join(lignes)


def _page_epreuve(ident, langue_page, pays=None):
    lesson = (
        Lesson.objects.visibles().par_slug_ou_id(ident)
        .select_related("subject__country").prefetch_related("cursus__series").first()
    )
    if not lesson:
        return None
    langue = "en" if lesson.subject.langue == Langue.EN else "fr"
    textes = TEXTES[langue]
    type_affiche = textes["types"].get(lesson.lesson_type) or lesson.get_lesson_type_display()
    annee = f" ({lesson.year})" if lesson.year else ""
    code_pays = lesson.subject.country.code.lower()
    meta = [type_affiche, lesson.subject.label, libelle_cursus(lesson.cursus.all()), str(lesson.year or "")]
    premier_cursus = next(iter(lesson.cursus.all()), None)
    fil = [("accueil", f"/{code_pays}")]
    if premier_cursus is not None:
        fil.append((pages_examen.libelle_examen(premier_cursus), f"/{code_pays}/examens/{pages_examen.slug_cursus(premier_cursus)}"))
    return {
        "titre": lesson.title,
        # Le <title> porte « corrigé » pour une annale corrigée ; le h1 garde le titre de l'épreuve.
        "titre_page": titre_epreuve(lesson, langue),
        "fil": fil + [(lesson.title, f"/{code_pays}/epreuves/{lesson.slug}")],
        "description": description_epreuve(
            lesson, textes, type_affiche, libelle_cursus(lesson.cursus.all()), annee,
        ),
        # Une épreuve vitrine (corrigé en accès libre, voir Lesson.est_vitrine) : le lecteur est ouvert à tous, c'est
        # lui la page canonique (comme un cours) et on y sert le corrigé complet, exactement ce que lit un visiteur
        # anonyme sur /lire (access.views.read_lesson, has_access). Les autres : la fiche et le sujet seulement.
        "interne": f"/{code_pays}/epreuves/{lesson.slug}" + ("/lire" if lesson.est_vitrine else ""),
        "versions": langue,
        "meta": [m for m in meta if m],
        # Sinon, le sujet public (voir access.views.preview_lesson) : tous les énoncés, jamais le corrigé.
        "corps": (lesson.content_markdown if lesson.est_vitrine else lesson.preview_markdown())
        + _cours_associes_markdown(lesson, langue, langue_page)
        + _autres_epreuves_markdown(lesson, code_pays, langue, langue_page),
        "liens": [("liste_epreuves", f"/{code_pays}/epreuves")],
        "image": f"{settings.FRONTEND_URL}/partage-image/epreuves/{lesson.slug}.png" + ("?lang=en" if langue_page == "en" else ""),
    }


def _page_inedite(ident, langue_page, pays=None):
    qs = EpreuveInedite.objects.filter(statut=StatutContenu.VALIDE, cursus__country__actif=True)
    qs = qs.filter(pk=ident) if ident.isdigit() else qs.filter(slug=ident)
    epreuve = qs.select_related("subject__country").prefetch_related("cursus__series").distinct().first()
    if not epreuve:
        return None
    langue = "en" if epreuve.subject.langue == Langue.EN else "fr"
    cle = "mini" if epreuve.est_mini else "inedite"
    # Même pays que celui vers lequel la page recanonicalise (EpreuveInediteDetailPage : subject.country).
    code_pays = epreuve.subject.country.code.lower()
    return {
        "titre": epreuve.titre,
        "description": TEXTES[langue][f"{cle}_description"].format(matiere=epreuve.subject.label, site=settings.SITE_NAME),
        "interne": f"/{code_pays}/epreuves-inedites/{epreuve.slug}",
        "versions": langue,
        "meta": [epreuve.subject.label, libelle_cursus(epreuve.cursus.all())],
        "corps": "",  # l'énoncé d'une inédite est réservé : seule la fiche est publique
        "liens": [("liste_epreuves", f"/{code_pays}/epreuves")],
        "image": f"{settings.FRONTEND_URL}/partage-image/inedites/{epreuve.slug}.png" + ("?lang=en" if langue_page == "en" else ""),
    }


def _page_aide(ident, langue_page, pays=None):
    article = ArticleAide.objects.filter(slug=ident, publie=True).first()
    if not article:
        return None
    anglais = langue_page == "en" and article.traduit
    return {
        "titre": article.titre_en if anglais else article.titre_fr,
        "description": article.resume_en if anglais else article.resume_fr,
        "interne": f"/aide/{article.slug}",
        # Un article traduit est une vraie page dans chaque langue ; sinon, il n'existe qu'en français.
        "versions": "fr+en" if article.traduit else "fr",
        # La langue du texte servi : la version anglaise d'un article traduit ne s'annonce plus en anglais sous
        # l'adresse française (elle portait <html lang="en"> sur un texte français).
        "langue_texte": "en" if anglais else "fr",
        "meta": [],
        "corps": article.corps_en if anglais else article.corps_fr,
        "liens": [],
        "image": f"{settings.FRONTEND_URL}/partage-image/aide/{article.slug}.png" + ("?lang=en" if langue_page == "en" else ""),
    }


def _page_examen(ident, langue_page, pays=None):
    """La page d'atterrissage d'un examen (voir catalog.pages_examen) : un texte d'introduction et la liste des
    épreuves récentes, avec un lien vers chacune. Une adresse sans pays n'existe pas (404)."""
    if not pays:
        return None
    donnees = pages_examen.donnees_examen(pays, ident)
    if donnees is None:
        return None
    langue = pages_examen.langue_du_contenu(donnees)
    textes = pages_examen.textes_page(donnees, langue)
    return {
        "titre": textes["titre"],
        "description": textes["description"],
        "interne": f"/{donnees['country']}/examens/{donnees['slug']}",
        # Le texte de la page est dans la langue de l'examen (le GCE en anglais) : une seule adresse, comme un contenu.
        "versions": langue,
        "meta": [donnees["libelle"]],
        "fil": [("accueil", f"/{donnees['country']}"), (donnees["libelle"], f"/{donnees['country']}/examens/{donnees['slug']}")],
        "corps": pages_examen.corps_markdown(
            donnees, langue, lambda slug: chemin_public(f"/{donnees['country']}/epreuves/{slug}", langue_page),
        ),
        "liens": [("liste_epreuves", f"/{donnees['country']}/epreuves")],
        "image": f"{settings.FRONTEND_URL}/partage-image/defaut.png" + ("?lang=en" if langue_page == "en" else ""),
    }


_PAGES = {
    "epreuves": _page_epreuve, "cours": _page_cours, "epreuves-inedites": _page_inedite, "aide": _page_aide,
    "examens": _page_examen,
}

# Le gabarit `{{site}}` des articles d'aide (les autres ne se remplissent que dans le frontend, voir apercu_partage).
_GABARIT_RE = re.compile(r"\{\{\s*(\w+)\s*\}\}")


def _sans_gabarits(texte):
    return _GABARIT_RE.sub(lambda m: settings.SITE_NAME if m.group(1) == "site" else "", texte or "").strip()


def adresses(page, langue_page):
    """(canonical, hreflang) d'une page : voir la docstring du module. `hreflang` : {langue: url}, vide pour une page
    qui n'existe que dans une langue (une seule adresse)."""
    base = settings.FRONTEND_URL
    fr = f"{base}{page['interne']}"
    if page["versions"] == "fr":
        return fr, {}
    en = f"{base}{chemin_public(page['interne'], 'en')}"
    if page["versions"] == "en":
        return en, {}
    return (en if langue_page == "en" else fr), {"fr": fr, "en": en, "x-default": fr}


def _fil_d_ariane_json_ld(fil, libelles, langue_page, canonical):
    """Le balisage BreadcrumbList d'une page (Accueil > examen > épreuve), ou "" sans fil d'Ariane. `fil` : liste de
    (libellé ou clé de LIBELLES, chemin interne) ; le dernier maillon est la page elle-même (son canonical). Le même
    fil est visible sur la page (composant FilAriane) : un balisage doit refléter ce que lit le visiteur."""
    if not fil:
        return ""
    base = settings.FRONTEND_URL
    elements = []
    for position, (nom, chemin) in enumerate(fil, start=1):
        elements.append({
            "@type": "ListItem",
            "position": position,
            "name": libelles.get(nom, nom),
            "item": canonical if position == len(fil) else f"{base}{chemin_public(chemin, langue_page)}",
        })
    donnees = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": elements}
    # « < » échappé : un titre ne doit jamais pouvoir fermer la balise <script>.
    texte = json.dumps(donnees, ensure_ascii=False).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{texte}</script>'


def _json_ld(donnees):
    # « < » échappé : un texte ne doit jamais pouvoir fermer la balise <script>.
    texte = json.dumps(donnees, ensure_ascii=False).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{texte}</script>'


def _faq_json_ld(faq):
    """Le balisage FAQPage des questions de l'accueil (les mêmes que dans le corps de la page), ou "" sans question."""
    if not faq:
        return ""
    return _json_ld({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": question, "acceptedAnswer": {"@type": "Answer", "text": reponse}}
            for question, reponse in faq
        ],
    })


def _site_json_ld():
    """Organization et WebSite, comme dans la coquille de l'application (frontend/index.html) : l'accueil servi aux
    moteurs n'en portait aucun."""
    base, site = settings.FRONTEND_URL, settings.SITE_NAME
    return _json_ld({
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "Organization", "@id": f"{base}/#organisation", "name": site, "url": f"{base}/", "logo": f"{base}/pwa-512.png"},
            {
                "@type": "WebSite", "@id": f"{base}/#site", "name": site, "url": f"{base}/",
                "inLanguage": ["fr", "en"], "publisher": {"@id": f"{base}/#organisation"},
            },
        ],
    })


def _introuvable(langue_page):
    html = (
        f'<!doctype html><html lang="{langue_page}"><head><meta charset="utf-8">'
        '<meta name="robots" content="noindex">'
        f"<title>{LIBELLES[langue_page]['introuvable']} | {escape(settings.SITE_NAME)}</title></head>"
        f"<body><h1>{LIBELLES[langue_page]['introuvable']}</h1></body></html>"
    )
    return HttpResponse(html, status=404, content_type="text/html; charset=utf-8")


def _page(interne, langue_page):
    """La page (dict) au chemin interne, construite pour une page dans `langue_page`, ou None."""
    m = _CHEMIN_RE.match(interne)
    if m:
        return _PAGES[m.group("genre")](m.group("ident"), langue_page, m.group("pays"))
    # Accueil, listes, tarifs, à propos, aide : les pages sans identifiant (voir catalog.pages_statiques).
    return pages_statiques.page_statique(interne, langue_page)


def _en_cache(interne):
    """Les pages d'ensemble et d'examen : peu nombreuses, souvent redemandées par les moteurs, et lentes à calculer (un
    décompte d'épreuves par série). Les autres (épreuve, cours...) se construisent en quelques requêtes."""
    m = _CHEMIN_RE.match(interne)
    return m is None or m.group("genre") == "examens"


def prerendu(request, chemin=""):
    """La page complète à `chemin` (sans « / » initial, avec le préfixe /en le cas échéant), pour un moteur de
    recherche. 404 pour un contenu qui n'existe pas (ou plus, ou pas encore publié) : un vrai statut, plus le
    « 200 » de la SPA qui oblige les moteurs à deviner une erreur (soft 404)."""
    langue_page = langue_du_chemin(chemin)
    brut = chemin.strip("/")
    interne = chemin_interne("/" + re.sub(r"^en(/|$)", "", brut)).strip("/") if langue_page == "en" else brut
    if _en_cache(interne):
        html = cache_moteurs.lire_ou_calculer(f"prerendu:{brut}", lambda: _html_page(interne, langue_page))
    else:
        html = _html_page(interne, langue_page)
    if html is None:
        return _introuvable(langue_page)
    response = HttpResponse(html, content_type="text/html; charset=utf-8")
    # Réponse propre au User-Agent : jamais mise en cache par un intermédiaire (Cloudflare) pour les autres visiteurs.
    response["Cache-Control"] = "private, no-cache"
    patch_vary_headers(response, ["User-Agent"])
    return response


def _html_page(interne, langue_page):
    """Le HTML de la page, ou None si elle n'existe pas."""
    page = _page(interne, langue_page)
    if not page:
        return None
    if page["versions"] in ("fr", "en") and page["versions"] != langue_page:
        # Une page qui n'existe que dans une langue, demandée sous l'adresse de l'autre : servie exactement comme sous
        # sa seule adresse (liens, libellés, image), qu'elle déclare pour canonical (voir la docstring du module).
        langue_page = page["versions"]
        page = _page(interne, langue_page)

    site = settings.SITE_NAME
    # <html lang> : la langue du TEXTE servi, qui est celle du contenu (jamais celle d'une interface qu'on ne sert pas).
    # Une page d'ensemble ou un article d'aide traduit est écrit dans chaque langue et le dit lui-même (`langue_texte`).
    langue_texte = page.get("langue_texte") or ("en" if page["versions"] == "en" else "fr")
    canonical, hreflang = adresses(page, langue_page)
    titre = _sans_gabarits(page["titre"])
    description = _sans_gabarits(page["description"])
    titre_complet = f"{_sans_gabarits(page.get('titre_page', page['titre']))} | {site}"
    t, d, u, i = escape(titre_complet), escape(description), escape(canonical), escape(page["image"])
    alternates = "".join(
        f'<link rel="alternate" hreflang="{escape(lg)}" href="{escape(href)}">' for lg, href in hreflang.items()
    )
    libelles = LIBELLES[langue_page]
    json_ld = _fil_d_ariane_json_ld(page.get("fil"), libelles, langue_page, canonical)
    if page.get("faq"):
        json_ld += _site_json_ld() + _faq_json_ld(page["faq"])
    meta = f"<p>{escape(' · '.join(page['meta']))}</p>" if page["meta"] else ""
    corps = _html(_sans_gabarits(page["corps"]) if page["corps"] else "", langue_page)
    liens = [(libelles["accueil"], chemin_public("/", langue_page))] + [
        (libelles.get(cle, cle), chemin_public(href, langue_page)) for cle, href in page["liens"]
    ]
    nav = "".join(f'<li><a href="{escape(href)}">{escape(libelle)}</a></li>' for libelle, href in liens)

    return (
        f'<!doctype html><html lang="{langue_texte}"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f"<title>{t}</title>"
        f'<meta name="description" content="{d}">'
        f'<link rel="canonical" href="{u}">'
        f"{alternates}"
        f'<meta property="og:site_name" content="{escape(site)}">'
        f'<meta property="og:type" content="article"><meta property="og:locale" content="{LOCALES_OG[langue_texte]}">'
        f'<meta property="og:url" content="{u}">'
        f'<meta property="og:title" content="{t}">'
        f'<meta property="og:description" content="{d}">'
        f'<meta property="og:image" content="{i}">'
        '<meta name="twitter:card" content="summary_large_image">'
        f"{json_ld}"
        f"</head><body><header><a href=\"{escape(chemin_public('/', langue_page))}\">{escape(site)}</a></header>"
        f"<main><article><h1>{escape(titre)}</h1>{meta}{corps}</article></main>"
        f"<nav><ul>{nav}</ul></nav></body></html>"
    )
