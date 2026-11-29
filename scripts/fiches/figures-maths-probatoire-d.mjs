// Les figures des Fiches EduKora de maths du Probatoire D : un SVG autonome par figure, dessiné à partir des données de
// l'exemple ou de l'exercice (à l'échelle quand il y a des mesures), écrit dans backend/memos/donnees/figures/. Le JSON
// de la matière (maths_probatoire_d.json) les nomme ; l'import met le dessin lui-même en base (voir memos.redaction).
//
//   node scripts/fiches/figures-maths-probatoire-d.mjs                      écrit les figures
//   node scripts/fiches/figures-maths-probatoire-d.mjs --apercu <page.html> écrit aussi une page d'aperçu
//
// Sans figure : les calculs littéraux (formules de duplication, forme ax + b + c/(x − d), systèmes, mise en équation) et
// les suites (tout s'y prouve par le calcul). Une figure qui donnerait la réponse de l'exercice ne va qu'à l'exemple.
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  COULEUR, Figure, SERIF, angleDroit, arc, arcAngle, blocs, batons, branches, cercleTrigo, ecrireFigures, fleche, fois,
  histogramme, plus, repere, repereGraphique, sous, tableau, tableauVariations, unite,
} from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const PI = Math.PI
const ROUGE = "#b91c1c"

// ---------------------------------------------------------------- outils de la matière

/** Les morceaux d'une courbe y = f(x), prêts pour repereGraphique. */
const courbe = (f, x, y, options = {}) => branches(f, x, y).map((points) => ({ courbe: points, ...options }))

/** Des petits traits au milieu de [PQ] (pixels) : le codage des longueurs égales. */
function codage(fig, P, Q, traits = 1, couleur = COULEUR.trait) {
  const m = fois(plus(P, Q), 0.5), d = unite(sous(Q, P)), n = [-d[1], d[0]]
  for (let j = 0; j < traits; j++) {
    const c = plus(m, fois(d, (j - (traits - 1) / 2) * 6))
    fig.trait([plus(c, fois(n, 7)), plus(c, fois(n, -7))], { couleur, epaisseur: 2 })
  }
}

/** Un point et son nom (italique à serif), le nom écarté dans la direction [nx, ny]. */
function point(fig, P, nom, [nx, ny], couleur = COULEUR.trait) {
  fig.disque(P, 4.5, couleur)
  if (nom) fig.texte(plus(P, [nx * 12, ny * 12]), nom, { nx, ny, taille: 21, police: SERIF, italique: true, couleur })
}

/** Un texte en sans-serif gras, de couleur, écarté de P dans la direction [nx, ny]. */
function note(fig, P, texte, [nx, ny], couleur = COULEUR.trait, taille = 16) {
  fig.texte(plus(P, [nx * 8, ny * 8]), texte, { nx, ny, taille, gras: true, couleur })
}

/** Le triangle d'où l'on tire r et φ : OA = a, AP = b, OP = r, l'angle φ en O. */
function rPhi({ a, b, k, textes, legende }) {
  const fig = new Figure()
  const p = repere(k)
  const [O, A, P] = [p([0, 0]), p([a, 0]), p([a, b])]
  fig.trait([p([-0.2, 0]), p([a + 0.35, 0])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fig.trait([p([0, -0.2]), p([0, b + 0.35])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fig.trait([O, A], { couleur: COULEUR.adj, epaisseur: 3.2 })
  fig.trait([A, P], { couleur: COULEUR.opp, epaisseur: 3.2 })
  fig.trait([O, P], { couleur: COULEUR.hyp, epaisseur: 3.2 })
  angleDroit(fig, A, O, P)
  arcAngle(fig, O, A, P, textes.phi, 52)
  point(fig, O, "O", [-1, 1])
  fig.disque(P, 4.5)
  note(fig, fois(plus(O, A), 0.5), textes.a, [0, 1], COULEUR.adj)
  note(fig, fois(plus(A, P), 0.5), textes.b, [1, 0], COULEUR.opp)
  const n = unite([P[1] - O[1], -(P[0] - O[0])])
  note(fig, fois(plus(O, P), 0.5), textes.r, [n[0], n[1]], COULEUR.hyp)
  fig.legende(legende)
  return fig.svg()
}

/** Des points sur une droite graduée (barycentres) : vecteurs au-dessus, coefficients au-dessous. */
function ligne({ points, k, graduations = [], vecteurs = [], legende }) {
  const fig = new Figure()
  const X = (x) => [x * k, 0]
  const xs = points.map((pt) => pt.x)
  fig.trait([X(Math.min(...xs) - 0.5), X(Math.max(...xs) + 0.5)], { couleur: COULEUR.aide, epaisseur: 1.6 })
  for (const g of graduations) fig.trait([plus(X(g), [0, -6]), plus(X(g), [0, 6])], { couleur: COULEUR.aide, epaisseur: 1.4 })
  for (const v of vecteurs) {
    const [P, Q] = [plus(X(v.de), [0, -v.haut]), plus(X(v.a), [0, -v.haut])]
    if (v.double) {
      fleche(fig, P, Q, { couleur: v.couleur, epaisseur: 1.6, double: true, pointe: 8 })
      for (const R of [P, Q]) fig.trait([plus(R, [0, -7]), plus(R, [0, v.haut - 8])], { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
    } else fleche(fig, P, Q, { couleur: v.couleur, epaisseur: 2.8 })
    note(fig, fois(plus(P, Q), 0.5), v.texte, [0, -1], v.couleur)
  }
  for (const pt of points) {
    point(fig, X(pt.x), pt.nom, [0, 1], pt.couleur)
    if (pt.coef) note(fig, plus(X(pt.x), [0, 30]), pt.coef, [0, 1], COULEUR.adj, 15)
  }
  fig.legende(legende)
  return fig.svg()
}

/** Deux points A et B, leur milieu I, l'ensemble cherché (un cercle de centre I) et un point M de cet ensemble. */
function ensembleCercle({ k, demiAB, R, angleM, noms = ["A", "B", "I"], vecteurs = false, rayon, coteAB, legende, extra }) {
  const fig = new Figure()
  const p = repere(k)
  const [A, B, I] = [p([-demiAB, 0]), p([demiAB, 0]), p([0, 0])]
  const M = p([R * Math.cos(angleM), R * Math.sin(angleM)])
  fig.trait(arc(I, R * k, 0, 2 * PI, 96), { couleur: COULEUR.hyp, epaisseur: 2.8 })
  fig.trait([A, B])
  if (vecteurs) for (const Q of [A, B]) fleche(fig, M, Q, { couleur: COULEUR.opp, epaisseur: 2.2, pointe: 11 })
  else for (const Q of [A, B]) fig.trait([M, Q], { couleur: COULEUR.opp, epaisseur: 1.8 })
  fig.trait([I, M], { couleur: COULEUR.adj, epaisseur: 2.6, pointilles: true })
  // Le rayon s'écrit du côté de B (entre [IM] et [IB]), assez court pour tenir dans ce triangle.
  const d = unite(sous(M, I))
  note(fig, fois(plus(I, M), 0.5), rayon, [-d[1], d[0]], COULEUR.adj, 17)
  if (coteAB) {
    fleche(fig, plus(A, [0, 46]), plus(B, [0, 46]), { couleur: COULEUR.aide, epaisseur: 1.4, double: true, pointe: 8 })
    note(fig, plus(fois(plus(A, B), 0.5), [0, 46]), coteAB, [0, 1], COULEUR.aide, 15)
  }
  point(fig, A, noms[0], [-1, -0.6])
  point(fig, B, noms[1], [1, -0.6])
  point(fig, I, noms[2], [0, 1])
  point(fig, M, "M", [d[0], -Math.abs(d[1])])
  if (extra) extra(fig, p)
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- les fonctions des exemples

const cubique = (x) => -(x ** 3) + 3 * x
const x2surxm1 = (x) => (x * x) / (x - 1)
const asymptoteExo = (x) => (2 * x * x - 2 * x + 4) / (2 * x - 3)

// ---------------------------------------------------------------- les fiches
const FIGURES = {
  // Trigonométrie
  "maths-probd-trigo-second-degre-exemple": cercleTrigo({
    R: 130,
    points: [
      { angle: PI / 6, texte: "π/6", place: [1, 1] },
      { angle: PI / 2, texte: "π/2", place: [1, -1], couleur: COULEUR.hyp },
      { angle: (5 * PI) / 6, texte: "5π/6", place: [-1, 1] },
    ],
    horizontale: { y: 0.5, texte: "y = 1/2" },
    legende: ["sin x = 1 : le point π/2", "sin x = 1/2 : les points π/6 et 5π/6"],
  }),
  "maths-probd-a-cos-b-sin-exemple": rPhi({
    a: 1, b: 1, k: 150, textes: { a: "a = 1", b: "b = 1", r: "r = √2", phi: "φ = π/4" },
    legende: ["r = √(a² + b²) ; cos φ = a/r ; sin φ = b/r"],
  }),
  "maths-probd-a-cos-b-sin-exercice": rPhi({
    a: Math.sqrt(3), b: 1, k: 110, textes: { a: "a = √3", b: "b = 1", r: "r = ?", phi: "φ = ?" },
    legende: ["r = √(a² + b²) ; cos φ = a/r ; sin φ = b/r"],
  }),
  "maths-probd-cercle-trigo-exemple": cercleTrigo({
    R: 140,
    points: [
      { angle: PI / 6, texte: "π/6", place: [1, -1], projections: ["√3/2", "1/2"] },
      { angle: (5 * PI) / 6, texte: "5π/6", place: [-1, -1], projections: ["−√3/2", ""] },
    ],
    legende: ["π/6 → (√3/2 ; 1/2)", "5π/6 → (−√3/2 ; 1/2)"],
  }),
  "maths-probd-cos-2x-exemple": cercleTrigo({
    R: 130,
    points: [PI / 6, (5 * PI) / 6, (7 * PI) / 6, (11 * PI) / 6].map((angle, i) => ({ angle, texte: ["π/6", "5π/6", "7π/6", "11π/6"][i] })),
    legende: ["x = ±π/6 + kπ : quatre points sur un tour"],
  }),
  "maths-probd-inequation-trigo-exemple": cercleTrigo({
    R: 130,
    arcSolutions: { de: PI / 6, a: (5 * PI) / 6 },
    points: [
      { angle: PI / 6, texte: "π/6", place: [1, 1], couleur: ROUGE },
      { angle: (5 * PI) / 6, texte: "5π/6", place: [-1, 1], couleur: ROUGE },
    ],
    horizontale: { y: 0.5, texte: "y = 1/2" },
    legende: ["sin x > 1/2 sur l'arc vert,", "entre π/6 et 5π/6 (exclus)"],
  }),

  // Géométrie
  "maths-probd-barycentre-exemple": ligne({
    k: 38,
    points: [
      { x: -4, nom: "G", couleur: COULEUR.hyp },
      { x: 0, nom: "A", coef: "coef. 2" },
      { x: 4, nom: "B", coef: "coef. −1" },
    ],
    vecteurs: [
      { de: 0, a: 4, haut: 20, couleur: COULEUR.opp, texte: "AB" },
      { de: 0, a: -4, haut: 20, couleur: COULEUR.hyp, texte: "AG = −AB" },
    ],
    legende: ["AG = (−1 ÷ 1) AB : G est le symétrique de B par rapport à A"],
  }),
  "maths-probd-barycentre-exercice": repereGraphique({
    x: [-3, 4], y: [-2, 2], kx: 46, pasX: 1,
    elements: [
      { point: [-2, 1], nom: "A (2)", place: [-1, -1] },
      { point: [2, 1], nom: "B (−5)", place: [1, -1] },
      { point: [3, -1], nom: "S (1)", place: [1, 1] },
    ],
    legende: ["Entre parenthèses : le coefficient de chaque point"],
  }),
  "maths-probd-barycentre-deux-points-exemple": ligne({
    k: 80, graduations: [1, 2],
    points: [{ x: 0, nom: "A", coef: "coef. 2" }, { x: 1, nom: "K", couleur: COULEUR.hyp }, { x: 3, nom: "B", coef: "coef. 1" }],
    vecteurs: [
      { de: 0, a: 1, haut: 18, couleur: COULEUR.hyp, texte: "AK" },
      { de: 0, a: 3, haut: 48, couleur: COULEUR.opp, texte: "AB = 3 AK" },
    ],
    legende: ["2 KA + KB = 0 : K = bar{(A, 2) ; (B, 1)}", "Le plus grand coefficient va au point le plus proche."],
  }),
  "maths-probd-barycentre-deux-points-exercice": ligne({
    k: 34,
    points: [{ x: 0, nom: "B" }, { x: 3, nom: "A′", couleur: COULEUR.hyp }, { x: 9, nom: "C" }],
    vecteurs: [
      { de: 0, a: 3, haut: 22, couleur: COULEUR.aide, texte: "BA′ = 3", double: true },
      { de: 0, a: 9, haut: 56, couleur: COULEUR.aide, texte: "BC = 9", double: true },
    ],
    legende: ["A′ = bar{(B, ?) ; (C, ?)}"],
  }),
  "maths-probd-barycentre-associativite-exemple": (() => {
    const fig = new Figure()
    const p = repere(52)
    const [A, B, C] = [p([1.8, 4]), p([0, 0]), p([5, 0])]
    const I = fois(plus(B, C), 0.5), G = fois(plus(A, I), 0.5)
    fig.trait([A, B, C], { ferme: true })
    fig.trait([A, I], { couleur: COULEUR.hyp, epaisseur: 2.6 })
    codage(fig, B, I, 1)
    codage(fig, I, C, 1)
    codage(fig, A, G, 2, COULEUR.hyp)
    codage(fig, G, I, 2, COULEUR.hyp)
    point(fig, A, "A", [0, -1])
    point(fig, B, "B", [-1, 0.5])
    point(fig, C, "C", [1, 0.5])
    point(fig, I, "I", [0, 1], COULEUR.adj)
    point(fig, G, "G", [1, 0], COULEUR.hyp)
    note(fig, plus(A, [20, -16]), "(2)", [1, 0], COULEUR.adj, 15)
    note(fig, plus(B, [-4, 24]), "(1)", [0, 1], COULEUR.adj, 15)
    note(fig, plus(C, [4, 24]), "(1)", [0, 1], COULEUR.adj, 15)
    note(fig, plus(I, [0, 30]), "(1 + 1 = 2)", [0, 1], COULEUR.adj, 15)
    fig.legende(["I remplace B et C avec le coefficient 2 :", "G = bar{(A, 2) ; (I, 2)}, milieu de [AI]"])
    return fig.svg()
  })(),
  "maths-probd-ensemble-somme-carres-exemple": ensembleCercle({
    k: 36, demiAB: 2, R: 3, angleM: (55 * PI) / 180, rayon: "3", coteAB: "AB = 4",
    legende: ["MA² + MB² = 2MI² + AB²/2 : 26 = 2MI² + 8", "MI = 3 : cercle de centre I, de rayon 3"],
  }),
  "maths-probd-ensemble-produit-scalaire-exemple": ensembleCercle({
    k: 22, demiAB: 3, R: 5, angleM: (65 * PI) / 180, rayon: "5", coteAB: "AB = 6", vecteurs: true,
    legende: ["MA · MB = MI² − AB²/4 : 16 = MI² − 9", "MI = 5 : cercle de centre I, de rayon 5"],
  }),
  "maths-probd-ensemble-normes-exemple": (() => {
    const fig = new Figure()
    const p = repere(42)
    const [F, G, I, E] = [p([-2, 0]), p([2, 0]), p([0, 0]), p([-3.2, 1.6])]
    const M = p([2 * Math.cos(0.9), 2 * Math.sin(0.9)])
    fig.trait(arc(I, 2 * 42, 0, 2 * PI, 96), { couleur: COULEUR.hyp, epaisseur: 2.8 })
    fig.trait([F, G])
    codage(fig, F, I, 1)
    codage(fig, I, G, 1)
    fig.trait([E, F], { couleur: COULEUR.adj, epaisseur: 3 })
    fig.trait([I, M], { couleur: COULEUR.adj, epaisseur: 3 })
    codage(fig, E, F, 2, COULEUR.adj)
    codage(fig, I, M, 2, COULEUR.adj)
    point(fig, E, "E", [-1, -0.5])
    point(fig, F, "F", [-0.6, 1])
    point(fig, G, "G", [1, 0.6])
    point(fig, I, "I", [0, 1])
    point(fig, M, "M", [1, -1])
    fig.legende(["MF + MG = 2 MI et 2 MF − 2 ME = 2 EF", "MI = EF : cercle de centre I, de rayon EF"])
    return fig.svg()
  })(),
  "maths-probd-equation-cercle-exemple": repereGraphique({
    x: [-2, 4], y: [-1, 5], kx: 42,
    elements: [
      { cercle: [[1, 2], Math.sqrt(5)] },
      { segment: [[1, 2], [3, 1]], couleur: COULEUR.adj, texte: "√5", place: [-0.3, 1] },
      { point: [1, 2], nom: "Ω(1 ; 2)", place: [1, -1], couleur: COULEUR.adj },
    ],
    legende: ["(x − 1)² + (y − 2)² = 5 :", "centre Ω(1 ; 2), rayon √5"],
  }),
  "maths-probd-equation-cercle-exercice": repereGraphique({
    x: [-5, 1], y: [-4, 2], kx: 42,
    elements: [
      { cercle: [[-2, -1], 2] },
      { segment: [[-2, -1], [0, -1]], couleur: COULEUR.adj, texte: "2", place: [0, 1] },
      { point: [-2, -1], nom: "I(−2 ; −1)", place: [-1, 1], couleur: COULEUR.adj },
    ],
    legende: ["(x − a)² + (y − b)² = r²"],
  }),
  "maths-probd-nature-triangle-exemple": repereGraphique({
    x: [-1, 10], y: [-5, 3], kx: 30,
    elements: [
      { segment: [[1, -4], [9, -4]], couleur: COULEUR.adj, texte: "8", place: [0, 1] },
      { segment: [[1, -4], [1, 2]], couleur: COULEUR.opp, texte: "6", place: [-1, 0] },
      { segment: [[9, -4], [1, 2]], couleur: COULEUR.hyp, texte: "10", a: 0.3, place: [1, -1] },
      { angleDroit: [[1, -4], [9, -4], [1, 2]] },
      { point: [1, -4], nom: "A", place: [-1, 1] },
      { point: [9, -4], nom: "B", place: [1, 1] },
      { point: [1, 2], nom: "C", place: [-1, -1] },
    ],
    legende: ["8² + 6² = 100 = 10² : rectangle en A"],
  }),
  "maths-probd-rotation-homothetie-exemple": (() => {
    const fig = new Figure()
    const k = 19, p = repere(k)
    const A = p([0, 0]), M = p([2 * Math.cos(0.6), 2 * Math.sin(0.6)]), M2 = p([-6 * Math.cos(0.6), -6 * Math.sin(0.6)])
    fig.trait(arc(A, 2 * k, 0, 2 * PI, 64), { couleur: COULEUR.trait, epaisseur: 2.4 })
    fig.trait(arc(A, 6 * k, 0, 2 * PI, 128), { couleur: COULEUR.hyp, epaisseur: 2.8 })
    fig.trait([M2, M], { couleur: COULEUR.adj, epaisseur: 2, pointilles: true })
    point(fig, A, "A", [0.3, 1])
    point(fig, M, "M", [1, -0.6])
    point(fig, M2, "M′", [-1, 0.6], COULEUR.hyp)
    note(fig, fois(plus(A, M), 0.5), "2", [0.6, 1], COULEUR.trait, 15)
    note(fig, fois(plus(A, M2), 0.5), "6", [0.6, 1], COULEUR.hyp, 15)
    fig.legende(["k = −3 : M′ passe de l'autre côté de A ;", "rayon |−3| × 2 = 6"])
    return fig.svg()
  })(),
  "maths-probd-rotation-homothetie-exercice": (() => {
    const fig = new Figure()
    const p = repere(42)
    const [A, B, C, D, O] = [p([0, 0]), p([6, 0]), p([6, 4]), p([0, 4]), p([3, 2])]
    fig.trait([A, B, C, D], { ferme: true, epaisseur: 2.4 })
    fig.trait([A, C], { couleur: COULEUR.aide, epaisseur: 1.4, pointilles: true })
    fig.trait([B, D], { couleur: COULEUR.aide, epaisseur: 1.4, pointilles: true })
    const R = Math.hypot(3, 2) * 42, a0 = Math.atan2(C[1] - O[1], C[0] - O[0]), a1 = Math.atan2(B[1] - O[1], B[0] - O[0])
    const chemin = arc(O, R + 16, a0 + 0.06, a1 - 0.06, 32)
    fig.trait(chemin, { couleur: COULEUR.hyp, epaisseur: 2.4 })
    fleche(fig, chemin.at(-2), chemin.at(-1), { couleur: COULEUR.hyp, epaisseur: 2.4, pointe: 11 })
    note(fig, plus(O, [R + 22, 0]), "rotation", [1, 0], COULEUR.hyp, 15)
    point(fig, A, "A", [-1, 1])
    point(fig, B, "B", [1, 1])
    point(fig, C, "C", [1, -1])
    point(fig, D, "D", [-1, -1])
    point(fig, O, "O", [0, -1])
    fig.legende(["La rotation de centre O envoie C sur B.", "Image de A ?"])
    return fig.svg()
  })(),

  // Fonctions
  "maths-probd-limites-bornes-exemple": repereGraphique({
    x: [-3, 5], y: [-6, 10], kx: 40, ky: 16, pasY: 2,
    elements: [
      { droite: [[1, 0], [1, 1]], couleur: COULEUR.adj, pointilles: true, texte: "x = 1", a: -3, place: [1, 0] },
      ...courbe(x2surxm1, [-3, 5], [-6, 10]),
      { texte: "−∞", en: [0.78, -5.4], place: [-1, 0], couleur: ROUGE },
      { texte: "+∞", en: [1.25, 9.4], place: [1, 0], couleur: ROUGE },
    ],
    legende: ["En 1 : −∞ à gauche, +∞ à droite"],
  }),
  "maths-probd-asymptote-exemple": repereGraphique({
    x: [-3, 5], y: [-6, 10], kx: 40, ky: 16, pasY: 2,
    elements: [
      { droite: [[1, 0], [1, 1]], couleur: COULEUR.aide, pointilles: true },
      { droite: [[0, 1], [1, 2]], couleur: COULEUR.opp, pointilles: true, texte: "y = x + 1", a: 2.5, place: [1, 1] },
      ...courbe(x2surxm1, [-3, 5], [-6, 10]),
    ],
    legende: ["f(x) − (x + 1) = 1/(x − 1) tend vers 0 :", "la droite y = x + 1 est asymptote"],
  }),
  "maths-probd-asymptote-exercice": repereGraphique({
    x: [-3, 6], y: [-6, 10], kx: 36, ky: 16, pasY: 2,
    elements: [
      { droite: [[1.5, 0], [1.5, 1]], couleur: COULEUR.aide, pointilles: true },
      { droite: [[0, 0.5], [1, 1.5]], couleur: COULEUR.opp, pointilles: true, texte: "y = x + 1/2", a: 2.5, place: [1, 1] },
      ...courbe(asymptoteExo, [-3, 6], [-6, 10]),
    ],
    legende: ["À montrer : f(x) − (x + 1/2) tend vers 0 en +∞"],
  }),
  "maths-probd-derivee-quotient-exemple": tableauVariations({
    x: ["−∞", "3", "+∞"], signes: ["−", "−"], interdites: [1],
    noeuds: [
      { i: 0, haut: true, texte: "2" }, { i: 1, haut: false, texte: "−∞", cote: "g" },
      { i: 1, haut: true, texte: "+∞", cote: "d" }, { i: 2, haut: false, texte: "2" },
    ],
    legende: ["f′(x) = −7/(x − 3)² < 0 : f décroît", "sur chacun des deux intervalles"],
  }),
  "maths-probd-variations-polynome-exemple": tableauVariations({
    x: ["−∞", "0", "2", "+∞"], signes: ["−", "+", "−"], zeros: { 1: "0", 2: "0" },
    noeuds: [
      { i: 0, haut: true, texte: "+∞" }, { i: 1, haut: false, texte: "0" },
      { i: 2, haut: true, texte: "4" }, { i: 3, haut: false, texte: "−∞" },
    ],
    legende: ["f′(x) = −3x(x − 2) : le signe de f′ donne le sens de f"],
  }),
  "maths-probd-tangente-exemple": repereGraphique({
    x: [-2.5, 2.5], y: [-4, 4], kx: 56, ky: 30,
    elements: [
      ...courbe(cubique, [-2.5, 2.5], [-4, 4]),
      { droite: [[0, 0], [1, 3]], couleur: COULEUR.opp, texte: "y = 3x", a: 1.15, place: [1, 0] },
    ],
    legende: ["En 0 : f(0) = 0 et f′(0) = 3,", "tangente y = 3(x − 0) + 0 = 3x"],
  }),
  "maths-probd-centre-symetrie-exemple": repereGraphique({
    x: [-4, 4], y: [-5, 7], kx: 40, ky: 24,
    elements: [
      { droite: [[0, 1], [1, 2]], couleur: COULEUR.aide, pointilles: true },
      ...courbe((x) => x + 1 + 1 / x, [-4, 4], [-5, 7]),
      { segment: [[-1, -1], [1, 3]], couleur: COULEUR.adj, pointilles: true },
      { codage: [[-1, -1], [0, 1]] }, { codage: [[0, 1], [1, 3]] },
      { point: [0, 1], nom: "I", place: [1, 0.4], couleur: ROUGE },
      { point: [1, 3], nom: "M", place: [1, 1] },
      { point: [-1, -1], nom: "M′", place: [0, 1] },
    ],
    legende: ["f(−x) + f(x) = 2 = 2 × 1 :", "I(0 ; 1) est le milieu de [MM′]"],
  }),
  "maths-probd-parite-exemple": repereGraphique({
    x: [-4, 4], y: [0, 3], kx: 44, ky: 56,
    elements: [
      ...courbe((x) => 3 / (x * x + 1), [-4, 4], [0, 3.2]),
      { segment: [[-1, 1.5], [1, 1.5]], couleur: COULEUR.adj, pointilles: true },
      { codage: [[-1, 1.5], [0, 1.5]] }, { codage: [[0, 1.5], [1, 1.5]] },
      { point: [1, 1.5], nom: "M", place: [1, -1] },
      { point: [-1, 1.5], nom: "M′", place: [-1, -1] },
    ],
    legende: ["f(−x) = f(x) : M et M′ sont symétriques", "par rapport à l'axe des ordonnées"],
  }),
  "maths-probd-coefficients-exemple": repereGraphique({
    x: [-2.5, 2.5], y: [-3, 3], kx: 56, ky: 34,
    elements: [
      ...courbe(cubique, [-2.5, 2.5], [-3, 3]),
      { segment: [[0.2, 2], [1.8, 2]], couleur: COULEUR.opp, texte: "g′(1) = 0", place: [0, -1], a: 0.5 },
      { point: [1, 2], nom: "A", place: [0, 1], couleur: ROUGE },
    ],
    legende: ["Le point A : g(1) = 2", "L'extremum en 1 : g′(1) = 0"],
  }),
  "maths-probd-lire-tableau-exemple": tableauVariations({
    x: ["−∞", "−1", "+∞"], signes: ["+", "+"], interdites: [1],
    noeuds: [
      { i: 0, haut: false, texte: "1" }, { i: 1, haut: true, texte: "+∞", cote: "g" },
      { i: 1, haut: false, texte: "−∞", cote: "d" }, { i: 2, haut: true, texte: "1" },
    ],
    legende: ["Double barre : −1 est exclu ;", "limite infinie : asymptote x = −1"],
  }),
  "maths-probd-valeur-absolue-exemple": repereGraphique({
    x: [-3.5, 3.5], y: [-4, 4], kx: 44, ky: 30,
    elements: [
      ...courbe((x) => x ** 3 / 4 - 2 * x, [-3.5, 3.5], [-4, 4], { couleur: COULEUR.aide, pointilles: true, epaisseur: 2 }),
      ...courbe((x) => Math.abs(x ** 3 / 4 - 2 * x), [-3.5, 3.5], [-4, 4]),
      { texte: "g", en: [2, -2], place: [1, 1], couleur: COULEUR.aide },
      { texte: "|g|", en: [2, 2], place: [1, -1], couleur: COULEUR.hyp },
    ],
    legende: ["En pointillés g, en vert |g| :", "les parties sous l'axe sont relevées"],
  }),
  "maths-probd-translation-exemple": repereGraphique({
    x: [-3, 6], y: [-1, 8], kx: 34, ky: 28,
    elements: [
      ...courbe((x) => x * x, [-3, 6], [-1, 8], { couleur: COULEUR.aide, pointilles: true, epaisseur: 2 }),
      ...courbe((x) => (x - 3) ** 2 + 1, [-3, 6], [-1, 8]),
      { vecteur: [[0, 0], [3, 1]], couleur: COULEUR.opp },
      { texte: "u(3 ; 1)", en: [3.2, 0.45], place: [1, 0], couleur: COULEUR.opp },
      { vecteur: [[-2, 4], [1, 5]], couleur: COULEUR.opp },
      { texte: "f", en: [-2.6, 6.8], place: [-1, 0], couleur: COULEUR.aide },
      { texte: "g", en: [5.4, 6.8], place: [1, 0], couleur: COULEUR.hyp },
    ],
    legende: ["g(x) = f(x − 3) + 1 : 3 vers la droite, 1 vers le haut"],
  }),
  "maths-probd-resolution-graphique-exemple": repereGraphique({
    x: [-4, 4], y: [-1, 5], kx: 40, ky: 34,
    elements: [
      ...courbe((x) => (x * x) / 3, [-4, 4], [-1, 5]),
      { droite: [[0, 3], [1, 3]], couleur: COULEUR.adj, pointilles: true, texte: "y = 3", a: 0, place: [1, -1] },
      { segment: [[-3, 3], [-3, 0]], couleur: ROUGE, pointilles: true },
      { segment: [[3, 3], [3, 0]], couleur: ROUGE, pointilles: true },
      { point: [-3, 3], couleur: ROUGE }, { point: [3, 3], couleur: ROUGE },
    ],
    legende: ["f(x) = 3 : les abscisses des points communs,", "−3 et 3"],
  }),
  "maths-probd-resolution-graphique-exercice": repereGraphique({
    x: [-2.5, 2.5], y: [-3, 3], kx: 56, ky: 34,
    elements: [
      ...courbe(cubique, [-2.5, 2.5], [-3, 3]),
      { droite: [[0, 2], [1, 2]], couleur: COULEUR.adj, pointilles: true, texte: "y = 2", a: 2.45, place: [-1, -1] },
    ],
    legende: ["La courbe de f et les droites y = 0 et y = 2"],
  }),
  "maths-probd-maximum-exemple": repereGraphique({
    x: [0, 200], y: [0, 5000], kx: 1.7, ky: 0.05, pasX: 50, pasY: 1000, titres: { x: "x", y: "A(x)" },
    elements: [
      ...courbe((x) => 100 * x - (x * x) / 2, [0, 200], [0, 5000]),
      { segment: [[100, 5000], [100, 0]], couleur: ROUGE, pointilles: true },
      { point: [100, 5000], nom: "maximum", place: [1, -1], couleur: ROUGE },
    ],
    legende: ["A′(x) = 100 − x s'annule en 100 :", "A(100) = 5 000 m²"],
  }),
  "maths-probd-maximum-exercice": (() => {
    const fig = new Figure()
    const [l, h] = [280, 130]
    const vague = Array.from({ length: 57 }, (_, i) => [-30 + i * 6.4, -22 + 5 * Math.sin(i * 0.9)])
    fig.trait(vague, { couleur: COULEUR.opp, epaisseur: 2.4 })
    fig.texte([l / 2, -34], "rivière", { ny: -1, taille: 15, gras: true, couleur: COULEUR.opp })
    fig.trait([[0, 0], [l, 0]], { couleur: COULEUR.aide, epaisseur: 2, pointilles: true })
    fig.trait([[0, 0], [0, h], [l, h], [l, 0]], { couleur: COULEUR.hyp, epaisseur: 3.4 })
    fig.texte([l / 2, 8], "x (pas de clôture)", { ny: 1, taille: 15, couleur: COULEUR.aide })
    fig.texte([l / 2, h + 8], "x", { ny: 1, taille: 17, gras: true, couleur: COULEUR.hyp })
    fig.texte([-8, h / 2], "?", { nx: -1, taille: 19, gras: true, couleur: COULEUR.hyp })
    fig.texte([l + 8, h / 2], "?", { nx: 1, taille: 19, gras: true, couleur: COULEUR.hyp })
    fig.texte([l / 2, h / 2 + 10], "45 000 m²", { taille: 18, gras: true })
    fig.legende(["La clôture : les trois côtés en vert"])
    return fig.svg()
  })(),

  // Statistiques
  "maths-probd-cumuls-exemple": tableau({
    lignes: [["Classe", "1re", "2e"], ["Effectif", "34", "110 − 34 = 76"], ["Cumul croissant", "34", "110"]],
    surligneColonnes: [2],
    legende: ["Effectif = cumul − cumul précédent"],
  }),
  "maths-probd-cumuls-exercice": tableau({
    lignes: [["Effectif", "6", "10", "16", "14", "4"], ["Cumul croissant", "?", "?", "?", "?", "?"]],
    legende: ["Chaque cumul = cumul précédent + effectif"],
  }),
  "maths-probd-classe-modale-exemple": batons({
    valeurs: ["[0;2[", "[2;4[", "[6;8["], effectifs: [19, 21, 25], surligne: [2], k: 6, largeurBarre: 50, ecart: 26,
    legende: ["Amplitudes égales : la plus haute barre"],
  }),
  "maths-probd-moyenne-exemple": tableau({
    lignes: [["Classe", "[0 ; 2[", "[2 ; 4[", "Total"], ["Centre c", "1", "3", ""], ["Effectif n", "3", "7", "10"], ["n × c", "3", "21", "24"]],
    surligneLigne: 3,
    legende: ["Moyenne = 24 ÷ 10 = 2,4"],
  }),
  "maths-probd-variance-exemple": tableau({
    lignes: [["Centre c", "1", "3", "Total"], ["Effectif n", "3", "7", "10"], ["c²", "1", "9", ""], ["n × c²", "3", "63", "66"]],
    surligneLigne: 3,
    legende: ["V = 66 ÷ 10 − 2,4² = 0,84", "σ = √0,84 ≈ 0,92"],
  }),
  "maths-probd-histogramme-exemple": histogramme({
    classes: [[170, 190]], hauteurs: [1.25], textes: ["1,25"], x: [165, 195], graduationsX: [170, 175, 180, 185, 190],
    kx: 8, ky: 34, fantome: { classe: [170, 190], hauteur: 5, texte: "5 : faux" },
    legende: ["Amplitude 20 = 4 × 5 : hauteur 5 ÷ 4 = 1,25", "En pointillés : la hauteur fausse"],
  }),
  "maths-probd-polygone-cumules-exemple": repereGraphique({
    x: [0, 9], y: [0, 17], kx: 34, ky: 12, pasY: 2, titres: { x: "borne", y: "cumul" },
    elements: [
      { segment: [[0, 0], [4, 6]] }, { segment: [[4, 6], [8, 16]] },
      { segment: [[4, 6], [4, 0]], couleur: COULEUR.aide, pointilles: true },
      { segment: [[8, 16], [8, 0]], couleur: COULEUR.aide, pointilles: true },
      { point: [4, 6], nom: "(4 ; 6)", place: [-1, -1] },
      { point: [8, 16], nom: "(8 ; 16)", place: [-1, -1] },
    ],
    legende: ["Abscisse : la borne supérieure de la classe", "Ordonnée : l'effectif cumulé"],
  }),
  "maths-probd-mediane-exemple": repereGraphique({
    x: [7, 12], y: [12, 32], kx: 56, ky: 9, pasY: 4,
    elements: [
      { segment: [[8, 16], [12, 32]] },
      { segment: [[7, 25], [10.25, 25]], couleur: COULEUR.adj, pointilles: true, texte: "N/2 = 25", a: 0.5, place: [0, -1] },
      { segment: [[10.25, 25], [10.25, 12]], couleur: ROUGE, pointilles: true, texte: "Me", a: 0.75, place: [1, 0] },
      { point: [8, 16] }, { point: [12, 32] }, { point: [10.25, 25], couleur: ROUGE },
    ],
    legende: ["Me = 8 + 4 × (25 − 16) ÷ (32 − 16) = 10,25"],
  }),

  // Dénombrement
  "maths-probd-combinaisons-exemple": blocs({
    largeur: 130, ecart: 40,
    etapes: [
      { titre: "1re personne", texte: "10 choix" },
      { titre: "2e personne", texte: "9 choix" },
      { titre: "3e personne", texte: "8 choix" },
      { titre: "÷ 3! = 6", texte: ["même groupe,", "6 ordres"], couleur: COULEUR.adj },
    ],
    legende: ["C₁₀³ = 10 × 9 × 8 ÷ 6 = 120 groupes"],
  }),
  "maths-probd-au-moins-exemple": tableau({
    lignes: [
      ["Cas", "Femmes", "Hommes", "Choix"],
      ["Exactement 2", "C₃² = 3", "C₃¹ = 3", "3 × 3 = 9"],
      ["Exactement 3", "C₃³ = 1", "aucun", "1"],
      ["Au moins 2", "", "", "9 + 1 = 10"],
    ],
    surligneLigne: 3,
    legende: ["« Au moins 2 » = « exactement 2 » + « exactement 3 »"],
  }),
  "maths-probd-arrangements-exemple": blocs({
    largeur: 140, ecart: 40,
    etapes: [
      { titre: "Président", texte: "80 choix" },
      { titre: "Commissaire", texte: "79 choix" },
      { titre: "Censeur", texte: "78 choix" },
    ],
    legende: ["Postes différents : l'ordre compte", "A₈₀³ = 80 × 79 × 78 = 492 960"],
  }),
}

ecrireFigures(FIGURES, DOSSIER)
