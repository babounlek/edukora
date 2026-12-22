// The figures of the GCE O Level Mathematics EduKora sheets (labels in English): one self-contained SVG per figure,
// drawn from the data of the example or of the exercise, written to backend/memos/donnees/figures/. The subject file
// (gce_maths_o_level.json) names them (« figure_exemple », « figure_exercice ») and the import stores the drawing.
//
//   node scripts/fiches/figures-maths-gce-o-level.mjs            writes the figures
//   node scripts/fiches/figures-maths-gce-o-level.mjs --apercu   also writes apercu.html (all the figures on one page)
//
// Same rules as the other subjects (figures-commun.mjs): dark lines on white, the unknown as « ? », each named element
// in its colour (hypotenuse green). An exercise figure shows the data only, never the answer.
// Sans figure : the factor theorem sheet (substitution in a polynomial, nothing to see).
import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { COULEUR, cone, ecrireFigures, machines, triangleRectangle, urne } from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")

const ROUGE = "#dc2626", BLEU = "#2563eb", VERT = "#15803d"

const FIGURES = {
  // P, then 24 km due east to R, then 10 km due south to Q: the right angle is at R (drawn to scale).
  "gce-maths-ol-pythagoras-exemple": triangleRectangle({
    points: { P: [0, 10], R: [24, 10], Q: [24, 0] }, droit: "R", k: 11,
    cotes: [
      { cote: "PR", texte: "24 km east" },
      { cote: "RQ", texte: ["10 km", "south"] },
      { cote: "PQ", texte: ["PQ = ?", "hypotenuse"], couleur: COULEUR.hyp },
    ],
    legende: "The hypotenuse is opposite the right angle.",
  }),
  "gce-maths-ol-pythagoras-exercice": cone({
    rayon: 5, hauteur: 12, k: 13,
    textes: { rayon: "radius 5 cm", hauteur: ["height", "12 cm"], generatrice: ["slant height", "l = ?"] },
    legende: "Radius, height and slant height form a right-angled triangle.",
  }),
  "gce-maths-ol-probability-exemple": urne({
    groupes: [
      { nombre: 5, couleur: ROUGE, texte: "5 red" },
      { nombre: 3, couleur: "#ffffff", contour: "#6b7280", texte: "3 white" },
      { nombre: 4, couleur: BLEU, texte: "4 blue" },
    ],
    parLigne: 6,
    legende: "n(S) = 5 + 3 + 4 = 12 balls",
  }),
  "gce-maths-ol-probability-exercice": urne({
    groupes: [
      { nombre: 8, couleur: ROUGE, texte: "8 red" },
      { inconnu: true, couleur: VERT, texte: "x green balls ?" },
    ],
    parLigne: 4,
    legende: "P(red) = 2/3",
  }),
  "gce-maths-ol-composite-exemple": machines({
    colonnes: [{
      titre: "fg(x) = f(g(x))", sens: "bas", couleur: COULEUR.hyp,
      valeurs: ["x", "g(x) = x² + 1", "f(x² + 1) = 3x² + 1"],
      operations: ["1. g: square, then + 1", "2. f: × 3, then − 2"],
    }],
    legende: "In fg(x), g is next to x: g acts first.",
  }),
  "gce-maths-ol-composite-exercice": machines({
    colonnes: [{
      titre: "fh(x) = f(h(x))", sens: "bas", couleur: COULEUR.hyp,
      valeurs: ["x", "h(x) = ?", "fh(x) = 8x − 3"],
      operations: ["1. h = ?", "2. f: × 2, then + 5"],
    }],
  }),
  "gce-maths-ol-inverse-exemple": machines({
    colonnes: [
      { titre: "f", sens: "bas", couleur: COULEUR.opp, valeurs: ["x", "4x", "4x − 7"], operations: ["× 4", "− 7"] },
      { titre: "f⁻¹", sens: "haut", couleur: COULEUR.hyp, valeurs: ["x", "x + 7", "(x + 7) ÷ 4"], operations: ["+ 7", "÷ 4"] },
    ],
    legende: ["f⁻¹ undoes f: the opposite operations,", "in reverse order."],
  }),
  "gce-maths-ol-inverse-exercice": machines({
    colonnes: [
      { titre: "q", sens: "bas", couleur: COULEUR.opp, valeurs: ["x", "x − 2", "5 ÷ (x − 2)"], operations: ["− 2", "5 ÷ (…)"] },
      { titre: "q⁻¹", sens: "haut", couleur: COULEUR.hyp, valeurs: ["x", "?", "q⁻¹(x) = ?"], operations: ["?", "?"] },
    ],
  }),
}

mkdirSync(DOSSIER, { recursive: true })
ecrireFigures(FIGURES, DOSSIER)
