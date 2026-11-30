"""Captures réelles pour la vidéo V2 (présentation d'EduKora), site public, visiteur anonyme.

Page capturée en 320 px de large (petit téléphone), à l'échelle 6 : les lignes de texte sont plus courtes,
la caméra peut donc zoomer davantage, et le texte paraît plus grand et plus net dans la vidéo.

  v2-epreuves.png   liste des épreuves /cm/epreuves (compteur « … épreuves trouvées »)
  v2-fiche.png      Fiche EduKora gratuite « Pythagore », maths BEPC (avec la ligne « Tombé en »)
  v2-inedite.png    fiche d'une épreuve inédite (Mathématiques BEPC n° 2), BEPC choisi
  v2-parents.png    accueil, bloc « Vous êtes parent ? »
  v2-accueil, v2-retient, v2-corrige, v2-quiz-* : mêmes captures que la V1 (fonctions de capture_v1.py),
  refaites à cette largeur. Le quiz crée une session d'invité réelle ; --sans-quiz le saute.
Chaque image a son fichier .json : positions des blocs à cadrer ou surligner (px CSS) et « _echelle »."""
import sys

from playwright.sync_api import sync_playwright

import capture_v1 as c1
from capture_v1 import (BASE, CACHER, JS_BOITES, JS_MASQUER_J, OUT, calme, ecrire, element_marque, nouvelle_page,
                        photo_element)

c1.PREFIXE, c1.LARGEUR, c1.ECHELLE = "v2", 320, 6

INEDITE = "mathematiques-bepc-epreuve-inedite-n2"


def choisir_bepc(page):
    """Comme un visiteur : examen choisi à l'accueil (plus de bandeau « Choisis ton examen » ensuite)."""
    page.goto(f"{BASE}/cm"); calme(page, 1800)
    page.get_by_role("button", name="BEPC", exact=True).first.click()
    page.wait_for_timeout(2000)


def haut_de_page(page, nom, cibles):
    page.add_style_tag(content=CACHER)
    page.evaluate(JS_MASQUER_J); page.mouse.move(2, 2)
    page.evaluate("window.scrollTo(0, 0)"); page.wait_for_timeout(400)
    page.screenshot(path=OUT / f"{nom}.png", clip={"x": 0, "y": 0, "width": c1.LARGEUR, "height": 900})
    ecrire(nom, page.evaluate(JS_BOITES, [None, cibles]))


def epreuves(nav):
    ctx, page = nouvelle_page(nav)
    page.goto(f"{BASE}/cm/epreuves"); calme(page, 2500)
    page.get_by_text("épreuves trouvées").first.wait_for(timeout=30000)
    haut_de_page(page, "v2-epreuves", [
        ("titre", ["Annales corrigées"]),
        ("compteur", ["épreuves trouvées"]),
        ("liste", ["Allemand BEPC 2026", "Anglais BEPC 2026", "Dessin BEPC 2026"]),
    ])
    print("  compteur :", page.get_by_text("épreuves trouvées").first.inner_text().replace("\n", " "))
    ctx.close()


def fiche(nav):
    ctx, page = nouvelle_page(nav)
    page.goto(f"{BASE}/fiches-edukora?cursus=14&matiere=10"); calme(page, 2500)
    page.add_style_tag(content=CACHER)
    sel = element_marque(page, ["Comment calculer une longueur avec Pythagore", "La méthode", "LE PIÈGE"], "fiche")
    page.locator(sel).scroll_into_view_if_needed(); page.wait_for_timeout(1500)
    photo_element(page, sel, "v2-fiche")
    ecrire("v2-fiche", page.evaluate(JS_BOITES, [sel, [
        ("titre", ["Comment calculer une longueur avec Pythagore"]),
        ("tombe", ["Tombé en", "2018", "2025"]),
        ("sujets", ["Les sujets", "2018"]),
        ("methode", ["La méthode", "Prendre la racine carrée"]),
        ("piege", ["LE PIÈGE", "soustraire"]),
    ]]))
    ctx.close()


def inedite(nav):
    ctx, page = nouvelle_page(nav)
    choisir_bepc(page)
    page.goto(f"{BASE}/cm/epreuves-inedites/{INEDITE}"); calme(page, 2500)
    page.get_by_text("jamais tirée des annales").first.wait_for(timeout=30000)
    haut_de_page(page, "v2-inedite", [
        ("titre", ["Épreuve inédite n°2"]),
        ("badges", ["Durée indicative", "exercices"]),
        ("description", ["Une épreuve originale conçue par EduKora", "jamais tirée des annales"]),
        ("inclus", ["Incluse dans l'abonnement", "chronométrées"]),
    ])
    ctx.close()


def parents(nav):
    ctx, page = nouvelle_page(nav)
    choisir_bepc(page)
    page.add_style_tag(content=CACHER)
    page.evaluate(JS_MASQUER_J)
    sel = element_marque(page, ["Vous êtes parent", "Un compte, plusieurs enfants", "Vous gardez la main"], "parents")
    page.locator(sel).scroll_into_view_if_needed(); page.wait_for_timeout(1500); page.mouse.move(2, 2)
    photo_element(page, sel, "v2-parents")
    ecrire("v2-parents", page.evaluate(JS_BOITES, [sel, [
        ("titre", ["Vous êtes parent"]),
        ("enfants", ["Un compte, plusieurs enfants", "au même prix"]),
        ("paiement", ["Paiement Mobile Money", "total est affiché"]),
        ("main", ["Vous gardez la main", "bilan de sa semaine"]),
        ("bilan", ["Chaque dimanche", "bilan de sa semaine"]),
    ]]))
    ctx.close()


def quiz_390(nav):
    """Le quiz en 390 px : en dessous d'environ 380 px, le badge « +10 points » recouvre « Excellent ! »
    (constat du 30/11/2026, QuizSessionPage.tsx : le message peut rétrécir sous la largeur de son texte)."""
    largeur, c1.LARGEUR = c1.LARGEUR, 390
    try:
        c1.quiz(nav)
    finally:
        c1.LARGEUR = largeur


if __name__ == "__main__":
    with sync_playwright() as p:
        nav = p.chromium.launch()
        etapes = [c1.accueil, c1.corrige, epreuves, fiche, inedite, parents]
        if "--sans-quiz" not in sys.argv:
            etapes.append(quiz_390)
        for etape in etapes:
            print("==", etape.__name__)
            etape(nav)
        nav.close()
