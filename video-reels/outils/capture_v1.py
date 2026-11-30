"""Captures réelles pour la vidéo V1 (« Ce qui tombe vraiment »), site public, visiteur anonyme.

  v1-accueil.png    accueil /cm, BEPC choisi (titre + carte « Ta première séance »)
  v1-retient.png    accueil, bloc « Comment ça marche » (étape 3 « On retient ce que tu rates »)
  v1-fiche.png      Fiche EduKora gratuite « Pythagore », maths BEPC
  v1-corrige.png    corrigé en accès libre, Mathématiques BEPC 2026, exercice 4
  v1-quiz-*.png     quiz sans compte : question, puis bonne réponse (seulement avec --quiz)
Chaque image a son fichier .json : positions des blocs à cadrer ou surligner (px CSS) et « _echelle ».
Attention : le quiz sans compte crée une session d'invité réelle, comme tout visiteur."""
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent.parent / "sources" / "captures"
OUT.mkdir(parents=True, exist_ok=True)
BASE = "https://edukora.africa"
# px d'image par px CSS. 5 : nettes même avec le rendu suréchantillonné de fabrique.py (--surech 2).
# Noté dans chaque .json (« _echelle ») : la fabrique en tient compte.
ECHELLE = 5
# Réglables par un autre script (capture_v2.py) : préfixe des fichiers et largeur de la page capturée (px CSS).
# Plus la page est étroite, plus la caméra peut zoomer sur le texte sans couper les lignes.
PREFIXE = "v1"
LARGEUR = 390
HAUTEUR_MAX = 2600   # au-delà, l'élément est coupé (la largeur x ECHELLE x hauteur reste sous la limite de Chromium)
CACHER = ("*{scroll-behavior:auto!important;animation:none!important;transition:none!important}"
          "[class*=fixed],[class*=sticky]{position:static!important}")
JS_MASQUER_J = r"""() => { for (const e of document.querySelectorAll('span,div,p')) {
  if (e.children.length === 0 && /^J-\d+$/.test(e.textContent.trim())) e.style.visibility = 'hidden'; } }"""

# Plus petit élément contenant tous les textes donnés, position relative à la racine.
JS_BOITES = r"""([racine, cibles]) => {
  const R = racine ? document.querySelector(racine) : document.documentElement;
  const r0 = racine ? R.getBoundingClientRect() : {left: 0, top: -window.scrollY};
  const norm = s => s.replace(/\s+/g, ' ').toLowerCase();
  const out = {};
  for (const [cle, textes] of cibles) {
    let meilleur = null, aire = Infinity;
    for (const el of R.querySelectorAll('*')) {
      const t = norm(el.textContent || '');
      if (!textes.every(x => t.includes(norm(x)))) continue;
      const b = el.getBoundingClientRect(); const a = b.width * b.height;
      if (a > 0 && a < aire) { aire = a; meilleur = b; }
    }
    out[cle] = meilleur ? {x: meilleur.left - r0.left, y: meilleur.top - r0.top, w: meilleur.width, h: meilleur.height} : null;
  }
  return out; }"""


def calme(page, ms=1500):
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(ms)


def photo_element(page, sel, nom):
    """Photo d'un élément, coupée à HAUTEUR_MAX px CSS (les positions restent relatives à son haut)."""
    b = page.locator(sel).bounding_box()
    if b["height"] <= HAUTEUR_MAX:
        page.locator(sel).screenshot(path=OUT / f"{nom}.png")
        return
    y = page.evaluate("window.scrollY") + b["y"]
    page.screenshot(path=OUT / f"{nom}.png", full_page=True,
                    clip={"x": b["x"], "y": y, "width": b["width"], "height": HAUTEUR_MAX})


def nouvelle_page(nav, largeur=None, hauteur=900):
    largeur = largeur or LARGEUR
    ctx = nav.new_context(viewport={"width": largeur, "height": hauteur}, device_scale_factor=ECHELLE, locale="fr-FR")
    return ctx, ctx.new_page()


def ecrire(nom, boites):
    (OUT / f"{nom}.json").write_text(json.dumps({"_echelle": ECHELLE, **boites}, indent=1, ensure_ascii=False),
                                     encoding="utf-8")
    for k, v in boites.items():
        print(f"  {nom}.{k}", v)


def element_marque(page, textes, nom_attr):
    """Pose data-v1=nom_attr sur le plus petit élément contenant tous les textes ; renvoie le sélecteur."""
    ok = page.evaluate(r"""([textes, nom]) => {
      const norm = s => s.replace(/\s+/g, ' ').toLowerCase();
      let meilleur = null, aire = Infinity;
      for (const el of document.querySelectorAll('section,article,div,li')) {
        const t = norm(el.textContent || '');
        if (!textes.every(x => t.includes(norm(x)))) continue;
        const b = el.getBoundingClientRect(); const a = b.width * b.height;
        if (a > 0 && a < aire) { aire = a; meilleur = el; }
      }
      if (meilleur) meilleur.setAttribute('data-v1', nom);
      return !!meilleur; }""", [textes, nom_attr])
    if not ok:
        raise SystemExit(f"Élément introuvable : {textes}")
    return f'[data-v1="{nom_attr}"]'


def accueil(nav):
    ctx, page = nouvelle_page(nav)
    page.goto(f"{BASE}/cm"); calme(page, 1800)
    page.add_style_tag(content=CACHER)
    page.get_by_role("button", name="BEPC", exact=True).first.click()
    page.wait_for_timeout(2500)
    page.evaluate(JS_MASQUER_J); page.mouse.move(2, 2)
    page.evaluate("window.scrollTo(0, 0)"); page.wait_for_timeout(300)
    page.screenshot(path=OUT / f"{PREFIXE}-accueil.png", clip={"x": 0, "y": 0, "width": LARGEUR, "height": 900})
    ecrire(f"{PREFIXE}-accueil", page.evaluate(JS_BOITES, [None, [
        ("titre", ["Chaque jour, on te dit", "quoi réviser"]),
        ("carte", ["première séance", "Commencer, sans compte", "Une autre matière"]),
        ("badge", ["Tombé dans", "épreuves sur"]),
        ("theme", ["Identité remarquable"]) if "Identité remarquable" in page.inner_text("main") else ("theme", ["Tombé dans"]),
    ]]))
    print("  thème proposé :", page.get_by_text("Tombé dans").first.inner_text())

    sel = element_marque(page, ["On retient ce que tu rates", "Une séance chaque jour", "Tu dis ce que tu prépares"], "marche")
    page.locator(sel).scroll_into_view_if_needed(); page.wait_for_timeout(1200)
    photo_element(page, sel, f"{PREFIXE}-retient")
    ecrire(f"{PREFIXE}-retient", page.evaluate(JS_BOITES, [sel, [
        ("etape3", ["On retient ce que tu rates", "jusqu'à ce qu'il soit acquis"]),
        ("frise", ["Demain", "3 jours", "1 semaine", "Acquis"]),
    ]]))
    ctx.close()


def fiche(nav):
    ctx, page = nouvelle_page(nav)
    page.goto(f"{BASE}/fiches-edukora?cursus=14&matiere=10"); calme(page, 2500)
    page.add_style_tag(content=CACHER)
    sel = element_marque(page, ["Comment calculer une longueur avec Pythagore", "La méthode", "LE PIÈGE"], "fiche")
    page.locator(sel).scroll_into_view_if_needed(); page.wait_for_timeout(1500)
    photo_element(page, sel, f"{PREFIXE}-fiche")
    ecrire(f"{PREFIXE}-fiche", page.evaluate(JS_BOITES, [sel, [
        ("titre", ["Comment calculer une longueur avec Pythagore"]),
        ("tombe", ["Tombé en", "1999"]),
        ("methode", ["La méthode", "Prendre la racine carrée"]),
        ("piege", ["LE PIÈGE", "soustraire"]),
    ]]))
    ctx.close()


def corrige(nav):
    ctx, page = nouvelle_page(nav, LARGEUR + 50, 900)
    page.goto(f"{BASE}/cm/epreuves/mathematiques-bepc-2026/lire")
    page.wait_for_selector(".katex", timeout=30000); calme(page, 1500)
    page.add_style_tag(content=CACHER)
    sel = "#exercice-4"
    page.locator(sel).scroll_into_view_if_needed(); page.wait_for_timeout(1500)
    photo_element(page, sel, f"{PREFIXE}-corrige")
    ecrire(f"{PREFIXE}-corrige", page.evaluate(JS_BOITES, [sel, [
        ("enonce", ["1. Détermine les distances"]),
        ("rappel", ["Rappel de méthode", "Dans un triangle rectangle, si l'on connaît l'hypoténuse"]),
        ("calcul_ab", ["Calcul de", "(côté adjacent)"]),
        ("calcul_bc", ["Calcul de", "(côté opposé)"]),
        ("conclusion", ["Conclusion.", "6,93"]),
    ]]))
    print("  katex-error :", page.evaluate("document.querySelectorAll('.katex-error').length"))
    ctx.close()


def attendre_question(page, k):
    page.get_by_text(f"Question {k} sur").first.wait_for(timeout=30000)
    page.wait_for_timeout(1200)
    page.add_style_tag(content=CACHER); page.mouse.move(2, 2)


def quiz(nav):
    """Une session invitée (2 au plus) : on répond A à chaque question jusqu'à une réponse juste.
    Une réponse fausse est aussi gardée (v1-quiz-faux.png) : la correction s'y affiche."""
    for essai in range(1, 3):
        ctx, page = nouvelle_page(nav)
        page.goto(f"{BASE}/cm"); calme(page, 1800)
        page.get_by_role("button", name="BEPC", exact=True).first.click(); page.wait_for_timeout(2500)
        page.get_by_text("Commencer, sans compte").first.click()
        for k in range(1, 6):
            attendre_question(page, k)
            if essai == 1 and k == 1:
                page.screenshot(path=OUT / f"{PREFIXE}-quiz-question.png", clip={"x": 0, "y": 0, "width": LARGEUR, "height": 900})
                ecrire(f"{PREFIXE}-quiz-question", page.evaluate(JS_BOITES, [None, [
                    ("question", ["Question 1 sur"]), ("propositions", ["A", "B", "C", "D"])]]))
            options = page.locator("main button")
            cible = next(i for i in range(options.count()) if options.nth(i).inner_text().strip().startswith("A\n"))
            options.nth(cible).click()
            page.wait_for_timeout(2200); page.mouse.move(2, 2)
            texte = page.inner_text("main")
            juste = "Excellent" in texte
            print(f"  session {essai}, question {k} :", "juste" if juste else "raté")
            if juste:
                page.screenshot(path=OUT / f"{PREFIXE}-quiz-reponse.png", clip={"x": 0, "y": 0, "width": LARGEUR, "height": 900})
                ecrire(f"{PREFIXE}-quiz-reponse", page.evaluate(JS_BOITES, [None, [
                    ("bravo", ["Excellent"]), ("retour", ["Excellent", "points"]),
                    ("question", [f"Question {k} sur"]), ("suivant", ["Question suivante"])]]))
                ctx.close()
                return
            if not (OUT / f"{PREFIXE}-quiz-faux.png").exists():
                page.screenshot(path=OUT / f"{PREFIXE}-quiz-faux.png", clip={"x": 0, "y": 0, "width": LARGEUR, "height": 900})
            suivant = page.get_by_role("button", name="Question suivante")
            if k == 5 or suivant.count() == 0:
                print("  boutons :", [page.locator("main button").nth(i).inner_text()[:30]
                                      for i in range(page.locator("main button").count())])
                break
            suivant.first.click()
        ctx.close()
    print("  Pas de bonne réponse : v1-quiz-reponse.png non refaite.")


if __name__ == "__main__":
    import sys
    # Le quiz (thème et questions tirés par le site, session d'invité réelle) n'est refait qu'avec --quiz.
    etapes = (accueil, fiche, corrige) + ((quiz,) if "--quiz" in sys.argv else ())
    with sync_playwright() as p:
        nav = p.chromium.launch()
        for etape in etapes:
            print("==", etape.__name__)
            etape(nav)
        nav.close()
