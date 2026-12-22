r"""
Images de la chaîne WhatsApp : les vues 9:16 du matin disent « Réponds à ce statut », ce qui n'a pas de sens sur une
chaîne. Ce script les refait avec une autre consigne, dans <semaine>/chaine/ (et non dans images/, que photographier.py
nettoie). photographier.py le lance de lui-même ; une semaine en anglais n'a rien à refaire, sauf si son semaine.json
dit "page": true (elle passe alors sur la page Facebook et la chaîne, voir facebook.mjs).

    python chaine.py <dossier de la semaine> [<autre dossier> …]
"""
import ast
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

# Le même ajustement du texte que le moteur, lu dans son code (l'importer lancerait les photos).
AJUSTER = next(
    n.value.value
    for n in ast.parse(Path(__file__).with_name("photographier.py").read_text(encoding="utf-8")).body
    if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "AJUSTER"
)
# Consigne de la vue du statut -> consigne pour la chaîne. Un seul message par jour sur la chaîne (29/11/2026) :
# l'image et, dessous, le lien vers la fiche du site, où sont la méthode et la correction.
CONSIGNES = {
    "Réponds à ce statut. Correction ce soir.": "Cherche d'abord, puis vérifie avec le lien sous l'image.",
    "Réponds à ce statut. La fiche ce soir.": "Cherche d'abord, puis vérifie avec le lien sous l'image.",
    # Semaine GCE passée sur la page et la chaîne ("page": true dans semaine.json, 06/12/2026).
    "Reply to this status. Answer tonight.": "Work it out first, then check with the link below the image.",
    "Reply to this status. The sheet tonight.": "Work it out first, then check with the link below the image.",
}
REMPLACER = """(el, consignes) => {
  const norme = t => t.replace(/\\s+/g, ' ').trim()
  const cibles = [...el.querySelectorAll('.appel')].filter(n => norme(n.textContent) in consignes)
  for (const c of cibles) c.textContent = consignes[norme(c.textContent)]
  return { faites: cibles.length, reste: /ce statut|this status/i.test(el.textContent) }
}"""


def faire(onglet, semaine):
    S = json.loads((semaine / "semaine.json").read_text(encoding="utf-8"))
    if S.get("langue") == "en" and S.get("page") is not True:
        return
    onglet.goto((semaine / "sources" / "pages.html").as_uri())
    onglet.evaluate("document.fonts.ready")
    onglet.wait_for_load_state("networkidle")
    sortie = semaine / "chaine"
    sortie.mkdir(exist_ok=True)
    faites = []
    for vue in onglet.query_selector_all("section.page"):
        nom = vue.get_attribute("data-nom")
        texte = vue.inner_text().lower().replace("\n", " ")
        if not nom.startswith("9x16/") or ("ce statut" not in texte and "this status" not in texte):
            continue
        etat = vue.evaluate(REMPLACER, CONSIGNES)
        if etat["faites"] != 1 or etat["reste"]:
            sys.exit(f"{semaine.name}, {nom} : consigne non reconnue, le moteur a changé (voir CONSIGNES)")
        if vue.evaluate(AJUSTER)["deborde"]:
            sys.exit(f"{semaine.name}, {nom} : le texte déborde")
        cible = sortie / (nom.split("/")[1] + ".png")
        cible.write_bytes(vue.screenshot())
        faites.append(cible)
    for vieille in set(sortie.glob("*.png")) - set(faites):
        vieille.unlink()
    print(f"{semaine.name} : {len(faites)} images pour la chaîne (dossier chaine/)")


def main(dossiers):
    with sync_playwright() as p:
        navigateur = p.chromium.launch()
        onglet = navigateur.new_page(viewport={"width": 1080, "height": 1920})
        for d in dossiers:
            faire(onglet, Path(d).resolve())
        navigateur.close()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Usage : python chaine.py <dossier de la semaine> […]")
    main(sys.argv[1:])
