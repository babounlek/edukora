"""Du Markdown d'un cours (formules LaTeX comprises) au texte brut d'une meta description : ce que Google affiche sous
le titre d'une page dans ses résultats.

Search Console (2026-12-02) : les pages de cours sortaient en première page (positions 7 à 10) sans presque aucun
clic, avec la même description générique pour les 15 000 cours (« méthode, exemple résolu, erreurs classiques... »).
La description d'un cours reprend désormais le début de sa règle : la réponse que l'élève cherche.

Les formules simples deviennent du texte (`$H_2O$` → H₂O, `$\\frac{a}{b}$` → a/b, `\\leq` → ≤) ; une formule que
ces règles ne savent pas écrire laisse un reste (barre oblique, accolade, `^`, `_`) et `est_propre` refuse alors
l'extrait : mieux vaut une autre section qu'une description hérissée de code.
"""
import re

# Commandes LaTeX (sans la barre oblique) et leur texte.
_SYMBOLES = {
    "times": "×", "cdot": "·", "div": "÷", "pm": "±", "le": "≤", "leq": "≤", "leqslant": "≤", "ge": "≥",
    "geq": "≥", "geqslant": "≥", "neq": "≠", "ne": "≠", "approx": "≈", "infty": "∞", "pi": "π", "alpha": "α",
    "beta": "β", "gamma": "γ", "theta": "θ", "Delta": "Δ", "delta": "δ", "lambda": "λ", "mu": "µ", "omega": "ω",
    "Omega": "Ω", "rho": "ρ", "sigma": "σ", "Sigma": "Σ", "varphi": "φ", "phi": "φ", "in": "∈", "notin": "∉",
    "to": "→", "rightarrow": "→", "longrightarrow": "→", "leftarrow": "←", "Rightarrow": "⇒", "Leftrightarrow": "⇔",
    "iff": "⇔", "ldots": "…", "dots": "…", "cdots": "…", "circ": "°", "degree": "°", "sum": "Σ", "wedge": "∧",
    "cap": "∩", "cup": "∪", "subset": "⊂", "forall": "∀", "exists": "∃", "emptyset": "∅", "varnothing": "∅",
    "rightleftharpoons": "⇌", "perp": "⊥", "parallel": "∥", "angle": "∠",
    "left": "", "right": "", "displaystyle": "", "quad": " ", "qquad": " ",
}
_ENSEMBLES = {"R": "ℝ", "N": "ℕ", "Z": "ℤ", "Q": "ℚ", "C": "ℂ"}
_EXPOSANTS = str.maketrans("0123456789+-n", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ")
_INDICES = str.maketrans("0123456789aeoxhklmnpstij", "₀₁₂₃₄₅₆₇₈₉ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼ")
_CHIFFRES_EXPOSANTS = "0123456789+-n"
_CHIFFRES_INDICES = "0123456789aeoxhklmnpstij"


def _entre_parentheses(x):
    x = x.strip()
    return x if re.fullmatch(r"[\w.,]+", x) else f"({x})"


def _exposant(m):
    contenu = m.group(1) or m.group(2)
    if all(c in _CHIFFRES_EXPOSANTS for c in contenu):
        return contenu.translate(_EXPOSANTS)
    return m.group(0)  # reste tel quel : l'extrait sera refusé


def _indice(m):
    contenu = m.group(1) or m.group(2)
    if all(c in _CHIFFRES_INDICES for c in contenu):
        return contenu.translate(_INDICES)
    return m.group(0)


def _formule(m):
    s = m.group(1)
    s = s.replace("{,}", ",")
    s = re.sub(r"\\mathbb\{([RNZQC])\}", lambda x: _ENSEMBLES[x.group(1)], s)
    s = re.sub(r"\\(?:text|mathrm|mathbf|textbf|textit|operatorname|mathit|mathcal|boldsymbol)\{([^{}]*)\}", r"\1", s)
    for _ in range(2):  # une fraction dans une racine, ou l'inverse
        s = re.sub(r"\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}",
                   lambda x: f"{_entre_parentheses(x.group(1))}/{_entre_parentheses(x.group(2))}", s)
        s = re.sub(r"\\sqrt\{([^{}]*)\}", lambda x: "√" + _entre_parentheses(x.group(1)), s)
    s = re.sub(r"\\([,;:! ])", " ", s)
    s = s.replace("\\%", "%")
    s = re.sub(r"\\([A-Za-z]+)", lambda x: _SYMBOLES.get(x.group(1), x.group(0)), s)
    s = re.sub(r"\^\{?°\}?", "°", s)
    s = re.sub(r"\^\{([^{}]*)\}|\^(.)", _exposant, s)
    s = re.sub(r"_\{([^{}]*)\}|_(.)", _indice, s)
    return re.sub(r"\s+", " ", s).strip()


def en_texte(markdown):
    """Le texte d'un bloc Markdown, sur une ligne : formules converties quand elles le peuvent, sans tableau, image,
    lien, gras ni puce. Un intertitre (ligne en gras ou titre `#`) est suivi de « : »."""
    lignes = []
    for ligne in (markdown or "").splitlines():
        brute = ligne.strip()
        if brute.startswith("|"):
            if lignes:
                break  # un tableau ne se lit pas en une ligne : le texte s'arrête là
            continue
        if not brute or re.fullmatch(r"[-:| ]+", brute):
            continue
        intertitre = re.fullmatch(r"(?:#+\s*(.+)|\*\*([^*]+)\*\*)", brute)
        if intertitre:
            titre = (intertitre.group(1) or intertitre.group(2)).strip().rstrip(":").strip()
            lignes.append(f"{titre} :")
            continue
        lignes.append(re.sub(r"^(?:[-*+]|\d+[.)]|>)\s+", "", brute))
    t = " ".join(lignes)
    t = re.sub(r"\$\$(.+?)\$\$", _formule, t, flags=re.S)
    t = re.sub(r"\$(.+?)\$", _formule, t, flags=re.S)
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", t)
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"\*\*|__|`", "", t)
    t = re.sub(r"(?<![\w*])\*(?=\S)|(?<=\S)\*(?![\w*])", "", t)  # italique *x*, pas le « * » d'un produit
    t = re.sub(r"^\d+[.)]\s+", "", re.sub(r"\s+", " ", t).strip())  # « **1. La règle** » en tête
    return re.sub(r"\s*:$", "…", t)  # « ... en trois familles : » suivi d'un tableau


def est_propre(texte):
    """Faux s'il reste du code LaTeX ou Markdown dans le texte."""
    return not re.search(r"[\\{}^_$|]|\*\*", texte)


def extrait(texte, longueur):
    """Le début de `texte` en `longueur` caractères au plus : coupé après une phrase complète quand elle remplit
    au moins la moitié de la place, sinon après un mot, avec « … »."""
    if len(texte) <= longueur:
        return texte
    coupe = texte[: longueur + 1]
    fins = [m.end() for m in re.finditer(r"[.!?](?=\s)", coupe) if m.end() >= longueur // 2]
    if fins:
        return coupe[: fins[-1]]
    mot = coupe[: longueur - 1].rsplit(" ", 1)[0].rstrip(" ,;:-–(=→+×")
    return mot + "…"
