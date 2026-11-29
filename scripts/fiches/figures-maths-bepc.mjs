// Les figures des Fiches EduKora de maths BEPC : un SVG autonome par figure, dessiné à l'échelle à partir des données de
// l'exemple ou de l'exercice, écrit dans backend/memos/donnees/figures/. Le JSON de la matière les nomme
// (« figure_exemple », « figure_exercice ») et l'import met le dessin lui-même en base (voir memos.redaction).
//
//   node scripts/fiches/figures-maths-bepc.mjs            écrit les figures
//   node scripts/fiches/figures-maths-bepc.mjs --apercu   écrit aussi apercu.html (toutes les figures sur une page)
//
// Règles de dessin : traits sombres sur fond blanc (le site les pose sur une carte blanche) ; noms des points en italique
// à serif, longueurs en sans-serif ; l'inconnue est un « ? » ; quand la fiche nomme les côtés (opposé, adjacent,
// hypoténuse), chaque côté a sa couleur et son nom. Ni police web, ni image, ni lien : le site refuse une figure qui en a.
import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  COULEUR, batons, camembert, cercleAngles, droite, ecrireFigures, papillon, pyramide, pyramideReduite, rectangle,
  repereGraphique, tableau, thales, triangleRectangle,
} from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")

// ---------------------------------------------------------------- les fiches
const FIGURES = {
  "maths-bepc-pythagore-exemple": triangleRectangle({
    points: { A: [0, 0], B: [8, 0], C: [0, 6] }, droit: "A", k: 30,
    cotes: [{ cote: "AB", texte: "8 cm" }, { cote: "AC", texte: "6 cm" }, { cote: "BC", texte: ["BC = ?", "hypoténuse"], couleur: COULEUR.hyp }],
    legende: "L'hypoténuse est en face de l'angle droit.",
  }),
  "maths-bepc-pythagore-exercice": triangleRectangle({
    points: { A: [0, 6], B: [0, 0], C: [8, 0] }, droit: "B", k: 30,
    cotes: [{ cote: "AB", texte: "6 cm" }, { cote: "BC", texte: "8 cm" }, { cote: "AC", texte: "AC = ?" }],
  }),
  "maths-bepc-angle-exemple": triangleRectangle({
    points: { A: [0, 0], B: [8, 0], C: [0, 6] }, droit: "A", k: 30, angle: { en: "B", texte: "?" },
    cotes: [
      { cote: "AB", texte: ["8 cm", "côté adjacent"], couleur: COULEUR.adj },
      { cote: "AC", texte: ["6 cm", "côté opposé"], couleur: COULEUR.opp },
      { cote: "BC", texte: ["10 cm", "hypoténuse"], couleur: COULEUR.hyp },
    ],
    legende: "Les côtés sont nommés par rapport à l'angle en B.",
  }),
  "maths-bepc-angle-exercice": triangleRectangle({
    points: { A: [0, 0], B: [0, 4], C: [12, 0] }, droit: "A", k: 26, angle: { en: "C", texte: "?", rayon: 52, hors: true },
    cotes: [{ cote: "AB", texte: "4" }, { cote: "AC", texte: "12" }],
  }),
  // AB = 8, AC = 6, BC = 10 : A est placé pour que ces trois longueurs soient justes ; AM = 3 donne t = 3/8.
  "maths-bepc-thales-exemple": thales({
    A: [6.4, 4.8], B: [0, 0], C: [10, 0], t: 3 / 8, noms: ["A", "B", "C", "M", "N"], k: 36,
    longueurs: { petit: "3 cm", grand1: "8 cm", grand2: "6 cm", base: "10 cm" }, inconnue: "MN = ?", inconnueDessous: true,
  }),
  // AB = 5, BC = 3 ; AC n'est pas donnée (4,6 ici, pour dessiner) ; AE = 4 donne t = 4/5.
  "maths-bepc-thales-exercice": thales({
    A: [2.14, 4.519], B: [0, 0], C: [3, 0], t: 4 / 5, noms: ["A", "B", "C", "E", "F"], k: 56,
    longueurs: { petit: "4", grand1: "5", base: "3" }, inconnue: "EF = ?",
  }),
  "maths-bepc-volume-exemple": pyramide({ cote: 8, hauteur: 9, k: 24, legende: ["Base carrée de côté 8 cm,", "hauteur h = 9 cm"] }),
  "maths-bepc-volume-exercice": pyramide({ cote: 4, hauteur: 6, k: 38, legende: ["Base carrée de côté 4 cm,", "hauteur h = 6 cm"] }),
  "maths-bepc-droite-ab-exemple": droite({ A: [3, 2], B: [1, 4], k: 40, x: [-1, 5], y: [-1, 5], places: { A: [1, 0.2], B: [1, -0.6] } }),
  "maths-bepc-droite-ab-exercice": droite({ A: [2, 1], B: [0, 2], k: 44, x: [-1, 5], y: [-1, 4], places: { A: [0.5, -1], B: [0.5, -1] } }),

  // ------------------------------------------------ géométrie
  "maths-bepc-reciproque-pythagore-exemple": triangleRectangle({
    points: { A: [0, 0], B: [8, 0], C: [0, 6] }, droit: "A", droitInconnu: true, k: 30,
    cotes: [{ cote: "AB", texte: "8 cm" }, { cote: "AC", texte: "6 cm" }, { cote: "BC", texte: ["10 cm", "le plus grand côté"], couleur: COULEUR.hyp }],
    legende: "Rectangle en A ?",
  }),
  "maths-bepc-reciproque-pythagore-exercice": triangleRectangle({
    points: { A: [0, 0], E: [36, 0], D: [0, 27] }, droit: "A", droitInconnu: true, k: 7,
    cotes: [{ cote: "AE", texte: "36" }, { cote: "AD", texte: "27" }, { cote: "DE", texte: "45" }],
  }),
  "maths-bepc-cercle-exemple": cercleAngles({ inscrit: 36, etiquetteInscrit: "36°", etiquetteCentre: "?",
    legende: "Le même arc BC : angle inscrit en A, angle au centre en O." }),
  "maths-bepc-cercle-exercice": cercleAngles({ inscrit: 30, etiquetteInscrit: "30°", etiquetteCentre: "?" }),
  "maths-bepc-volume-reduit-exemple": pyramideReduite({ cote: 8, hauteur: 9, k: 22, kr: 1 / 3,
    legende: ["En vert : la petite pyramide, réduite", "au rapport k = 1/3. Grande : V = 72 cm³"] }),
  "maths-bepc-volume-reduit-exercice": pyramideReduite({ cote: 6, hauteur: 7, k: 28, kr: 1 / 2,
    legende: ["Grande : V = 32 cm³ ; rapport k = 1/2", "volume de la petite (en vert) ?"] }),
  // AC = 8, angle en A = 30° : AB = 4√3 ≈ 6,93 et BC = 4.
  "maths-bepc-trigo-longueur-exemple": triangleRectangle({
    points: { B: [0, 0], A: [6.928, 0], C: [0, 4] }, droit: "B", k: 34, angle: { en: "A", texte: "30°", rayon: 48 },
    cotes: [
      { cote: "AC", texte: ["8 cm", "hypoténuse"], couleur: COULEUR.hyp },
      { cote: "AB", texte: ["AB = ?", "côté adjacent"], couleur: COULEUR.adj },
      { cote: "BC", texte: ["BC = ?", "côté opposé"], couleur: COULEUR.opp },
    ],
    legende: "Les côtés sont nommés par rapport à l'angle en A.",
  }),
  // OC = 5, angle en S = 30° : OS = 5√3 ≈ 8,66.
  "maths-bepc-trigo-longueur-exercice": triangleRectangle({
    points: { O: [0, 0], S: [8.66, 0], C: [0, 5] }, droit: "O", k: 30, angle: { en: "S", texte: "30°", rayon: 48 },
    cotes: [{ cote: "OC", texte: "5 cm" }, { cote: "SC", texte: "SC = ?" }],
  }),
  "maths-bepc-reciproque-thales-exemple": papillon({
    u: [1, 0.3], v: [1, -0.7], longueurs: { AB: 21, AD: 27, AC: 28, AE: 36 }, k: 5.5, legende: "(BC) // (DE) ?",
  }),
  // AB = 4,5, AC = 7,5 ; BC n'est pas donnée (5,5 ici, pour dessiner) ; AE = 1,5 et AF = 2,5 donnent t = 1/3.
  "maths-bepc-reciproque-thales-exercice": thales({
    A: [-0.523, 4.47], B: [0, 0], C: [5.5, 0], t: 1 / 3, noms: ["A", "B", "C", "E", "F"], k: 40, paralleles: false,
    longueurs: { petit: "1,5", petit2: "2,5", grand1: "4,5", grand2: "7,5" }, inconnue: "", legende: "(EF) // (BC) ?",
  }),

  // ------------------------------------------------ repère
  "maths-bepc-perpendicularite-exemple": repereGraphique({
    x: [-2, 5], y: [-2, 6], kx: 30,
    elements: [
      { droite: [[0, -1], [1, 1]], couleur: COULEUR.opp, texte: "y = 2x − 1", a: 3.2, place: [-1, 0] },
      { droite: [[0, 3], [2, 4]], couleur: COULEUR.adj, texte: "y = ½x + 3", a: 1.8, place: [1, 1] },
    ],
    legende: "Coefficients directeurs : 2 et ½",
  }),
  "maths-bepc-vecteur-exemple": repereGraphique({
    x: [-3, 4], y: [-1, 3], kx: 40,
    elements: [
      { segment: [[3, 2], [-2, 2]], pointilles: true, couleur: COULEUR.adj, texte: "−5", place: [0, -1] },
      { segment: [[-2, 2], [-2, 1]], pointilles: true, couleur: COULEUR.opp, texte: "−1", place: [-1, 0] },
      { vecteur: [[3, 2], [-2, 1]] },
      { point: [3, 2], nom: "A(3 ; 2)", place: [1, -0.5] },
      { point: [-2, 1], nom: "B(−2 ; 1)", place: [0.2, 1] },
    ],
  }),
  "maths-bepc-vecteur-exercice": repereGraphique({
    x: [-3, 3], y: [-1, 3], kx: 40,
    elements: [
      { vecteur: [[-2, 1], [1, 2]] },
      { point: [-2, 1], nom: "A(−2 ; 1)", place: [0, 1] },
      { point: [1, 2], nom: "B(1 ; 2)", place: [1, -0.5] },
    ],
  }),
  "maths-bepc-distance-exemple": repereGraphique({
    x: [-3, 3], y: [-3, 2], kx: 40,
    elements: [
      { segment: [[-2, -2], [2, -2]], pointilles: true, couleur: COULEUR.adj, texte: "4", place: [0, 1], a: 0.75 },
      { segment: [[2, -2], [2, 1]], pointilles: true, couleur: COULEUR.opp, texte: "3", place: [1, 0] },
      { angleDroit: [[2, -2], [-2, -2], [2, 1]] },
      { segment: [[2, 1], [-2, -2]], texte: "AB = ?", place: [-1, -1], a: 0.75 },
      { point: [2, 1], nom: "A(2 ; 1)", place: [1, -0.5] },
      { point: [-2, -2], nom: "B(−2 ; −2)", place: [-0.3, 1] },
    ],
  }),
  "maths-bepc-distance-exercice": repereGraphique({
    x: [-2, 2], y: [-1, 4], kx: 40,
    elements: [
      { segment: [[-1, 0], [0, 3]], texte: "AC = ?", place: [-1, -0.2], a: 0.6 },
      { point: [-1, 0], nom: "A(−1 ; 0)", place: [-1, -1] },
      { point: [0, 3], nom: "C(0 ; 3)", place: [1, -0.5] },
    ],
  }),
  "maths-bepc-tracer-droite-exemple": repereGraphique({
    x: [-2, 4], y: [-3, 5], kx: 32,
    elements: [
      { droite: [[0, -1], [2, 3]], texte: "(D) : y = 2x − 1", a: 1.25, place: [1, 0.6] },
      { point: [0, -1], nom: "(0 ; −1)", place: [1, 0.6] },
      { point: [2, 3], nom: "(2 ; 3)", place: [-1, -0.6] },
    ],
  }),
  "maths-bepc-milieu-exemple": repereGraphique({
    x: [-3, 5], y: [-1, 3], kx: 36,
    elements: [
      { segment: [[-2, 1], [4, 1]] },
      { codage: [[-2, 1], [1, 1]] },
      { codage: [[1, 1], [4, 1]] },
      { point: [-2, 1], nom: "A(−2 ; 1)", place: [0, -1] },
      { point: [4, 1], nom: "C(4 ; 1)", place: [0, -1] },
      { point: [1, 1], nom: "K(1 ; 1)", place: [0, 1], couleur: COULEUR.hyp },
    ],
  }),
  "maths-bepc-milieu-exercice": repereGraphique({
    x: [-3, 3], y: [-3, 2], kx: 40,
    elements: [
      { segment: [[2, 1], [-2, -2]] },
      { point: [2, 1], nom: "A(2 ; 1)", place: [1, -0.5] },
      { point: [-2, -2], nom: "B(−2 ; −2)", place: [-0.3, 1] },
    ],
  }),
  "maths-bepc-translation-exemple": repereGraphique({
    x: [-3, 2], y: [-1, 4], kx: 40,
    elements: [
      { vecteur: [[-2, 2], [0, 3]] },
      { vecteur: [[-1, 0], [1, 1]], pointilles: true },
      { point: [-1, 0], nom: "A(−1 ; 0)", place: [-1, -1] },
      { point: [-2, 2], nom: "B(−2 ; 2)", place: [-1, 0.6] },
      { point: [0, 3], nom: "C(0 ; 3)", place: [1, -0.5] },
      { point: [1, 1], nom: "D(1 ; 1)", place: [1, 0.3], couleur: COULEUR.hyp },
    ],
    legende: "Le même vecteur : de B à C, puis de A à D.",
  }),
  "maths-bepc-translation-exercice": repereGraphique({
    x: [-4, 6], y: [-5, 4], kx: 26,
    elements: [
      { vecteur: [[2, -4], [5, 1]] },
      { point: [5, 1], nom: "A(5 ; 1)", place: [1, -0.3] },
      { point: [2, -4], nom: "B(2 ; −4)", place: [1, 0.4] },
      { point: [-3, 3], nom: "C(−3 ; 3)", place: [0, -1] },
    ],
  }),
  "maths-bepc-symetrique-exemple": repereGraphique({
    x: [-7, 3], y: [-5, 3], kx: 24,
    elements: [
      { segment: [[2, 2], [-6, -4]] },
      { codage: [[2, 2], [-2, -1]] },
      { codage: [[-2, -1], [-6, -4]] },
      { point: [2, 2], nom: "J(2 ; 2)", place: [1, -0.3] },
      { point: [-2, -1], nom: "Q(−2 ; −1)", place: [-1, 0], couleur: COULEUR.adj },
      { point: [-6, -4], nom: "P(−6 ; −4)", place: [1, 0.5], couleur: COULEUR.hyp },
    ],
    legende: "Q est le milieu de [JP].",
  }),
  "maths-bepc-symetrique-exercice": repereGraphique({
    x: [-3, 4], y: [-2, 3], kx: 40,
    elements: [
      { segment: [[3, 2], [0.5, 0.5]], pointilles: true },
      { point: [3, 2], nom: "A(3 ; 2)", place: [1, -0.3] },
      { point: [0.5, 0.5], nom: "K", place: [1, 1], couleur: COULEUR.adj },
    ],
    legende: "K(½ ; ½)",
  }),

  // ------------------------------------------------ statistiques
  "maths-bepc-moyenne-exemple": tableau({
    lignes: [
      ["Notes", "5", "7", "8", "10", "13", "16", "Total"],
      ["Effectifs", "12", "8", "7", "14", "7", "2", "50"],
      ["Note × effectif", "60", "56", "56", "140", "91", "32", "435"],
    ],
    surligneLigne: 2, legende: "Moyenne : somme des produits ÷ effectif total",
  }),
  "maths-bepc-moyenne-exercice": tableau({
    lignes: [["Poids (kg)", "55", "60", "62", "65", "70"], ["Effectifs", "6", "8", "5", "2", "9"]],
  }),
  "maths-bepc-frequence-exemple": tableau({
    lignes: [
      ["Classes", "[2 ; 4[", "[4 ; 6[", "[6 ; 8[", "[8 ; 10[", "[10 ; 12[", "Total"],
      ["Effectifs", "8", "16", "24", "20", "12", "80"],
    ],
    surligneColonnes: [4, 5], legende: "En orange : les notes supérieures ou égales à 8.",
  }),
  "maths-bepc-mode-exemple": batons({
    valeurs: [12, 14, 16, 17, 18], effectifs: [3, 25, 22, 18, 2], surligne: [1], titres: { x: "âge (ans)", y: "effectif" },
    legende: "Le mode : la valeur qui a le plus grand effectif.",
  }),
  "maths-bepc-diagramme-circulaire-exemple": camembert({
    parts: [
      { angle: 60, texte: "10 : 60°" }, { angle: 60, texte: "10 : 60°" },
      { angle: 150, texte: "25 : 150°" }, { angle: 90, texte: "15 : 90°" },
    ],
    legende: "60 élèves en tout : 360° ÷ 60 = 6° par élève.",
  }),

  // ------------------------------------------------ calcul
  "maths-bepc-mise-en-systeme-exercice": rectangle({
    largeur: 10, longueur: 15, k: 12, haut: "longueur : ℓ + 5", gauche: "ℓ", legende: "Périmètre : 50 cm",
  }),
  "maths-bepc-comparer-prix-exemple": repereGraphique({
    x: [0, 30], y: [0, 30000], kx: 9, ky: 0.009, pasX: 5, pasY: 5000, titres: { x: "séances", y: "prix (F)" },
    elements: [
      { segment: [[20, 0], [20, 20000]], pointilles: true, couleur: COULEUR.aide },
      { segment: [[0, 20000], [20, 20000]], pointilles: true, couleur: COULEUR.aide },
      { droite: [[0, 0], [30, 30000]], couleur: COULEUR.opp, texte: "A(x) = 1000x", a: 0.85, place: [-1, -1] },
      { droite: [[0, 10000], [30, 25000]], couleur: COULEUR.adj, texte: "B(x) = 500x + 10 000", a: 0.85, place: [1, 1] },
      { point: [20, 20000], nom: "20 séances : 20 000 F", place: [-1, -1] },
    ],
    legende: "Après 20 séances, B est moins chère.",
  }),
}

mkdirSync(DOSSIER, { recursive: true })
ecrireFigures(FIGURES, DOSSIER)
