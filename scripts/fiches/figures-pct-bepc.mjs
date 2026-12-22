// Les figures des Fiches EduKora de PCT du BEPC (physique, chimie, technologie) : un SVG autonome par figure, dessiné à
// partir des données de l'exemple ou de l'exercice, écrit dans backend/memos/donnees/figures/ (préfixe pct-bepc-).
// Le JSON (pct_bepc.json) les nomme ; l'import met le dessin en base. Mêmes règles que les maths (voir figures-commun.mjs).
//
//   node scripts/fiches/figures-pct-bepc.mjs [--apercu <fichier.html>]
import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  COULEUR, Figure, SERIF, blocs, cercle, ecrireFigures, fleche, fois, hachures, plus, repereGraphique, sous, tableau, unite,
} from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const EAU = "#d6ebfa", VERRE = "#64748b"
const rect = (fig, x, y, l, h, opts = {}) => fig.trait([[x, y], [x + l, y], [x + l, y + h], [x, y + h]], { ferme: true, ...opts })

// ---------------------------------------------------------------- chimie

/** L'électrolyse de l'eau : deux tubes retournés, deux fois plus de gaz du côté de l'électrode négative. */
function electrolyse() {
  const fig = new Figure()
  rect(fig, 0, 120, 300, 110, { remplir: EAU, couleur: VERRE, epaisseur: 2 })
  fig.trait([[0, 120], [0, 230], [300, 230], [300, 120]], { couleur: VERRE, epaisseur: 2.6 })
  for (const [x, gaz, nom, signe, couleur] of [[70, 140, "dihydrogène H₂", "−", COULEUR.opp], [230, 70, "dioxygène O₂", "+", COULEUR.adj]]) {
    // Le tube : gaz en haut (blanc), eau en dessous.
    rect(fig, x - 22, 20, 44, 190, { remplir: EAU, couleur: VERRE, epaisseur: 2 })
    rect(fig, x - 22, 20, 44, gaz * 0.9, { remplir: "#ffffff", couleur: VERRE, epaisseur: 2 })
    fig.texte([x + (x < 150 ? -30 : 30), 20 + gaz * 0.45], gaz === 140 ? ["2", "volumes"] : ["1", "volume"], { nx: x < 150 ? -1 : 1, taille: 14, gras: true, couleur })
    // L'électrode, sous le tube, et son fil vers le générateur.
    rect(fig, x - 4, 195, 8, 30, { remplir: COULEUR.trait, couleur: COULEUR.trait })
    fig.trait([[x, 225], [x, 270], [150 + (x < 150 ? -30 : 30), 270]], { epaisseur: 2 })
    fig.texte([x + (x < 150 ? -30 : 30), 205], signe, { taille: 22, gras: true, couleur })
    fig.texte([x, 12], nom, { ny: -1, taille: 14, gras: true, couleur })
  }
  rect(fig, 120, 256, 60, 28, { remplir: "#ffffff", epaisseur: 2 })
  fig.texte([150, 270], "générateur", { taille: 12 })
  fig.legende("Électrode négative : dihydrogène, deux fois plus de gaz.")
  return fig.svg()
}

/** Un tube à essai : on verse le réactif, il se forme un précipité blanc au fond. */
function testIon({ reactif, precipite, solution }) {
  const fig = new Figure()
  // Le tube : deux bords et un fond arrondi.
  const [x0, x1, haut, bas] = [80, 140, 40, 240]
  const fond = Array.from({ length: 13 }, (_, i) => [110 - 30 * Math.cos((Math.PI * i) / 12), bas + 30 * Math.sin((Math.PI * i) / 12)])
  fig.trait([[x0, 120], [x0, bas], ...fond, [x1, bas], [x1, 120]], { remplir: EAU, couleur: "none", epaisseur: 0.1 })
  fig.trait([[x0, haut], [x0, bas], ...fond, [x1, bas], [x1, haut]], { couleur: VERRE, epaisseur: 2.6 })
  // Le précipité au fond.
  for (const [dx, dy] of [[-14, 250], [0, 258], [12, 250], [-6, 242], [8, 238], [-18, 238], [16, 262], [-4, 266]]) {
    cercle(fig, [110 + dx, dy], 5, { remplir: "#ffffff", couleur: "#9ca3af", epaisseur: 1.4 })
  }
  // Le compte-gouttes.
  fig.trait([[104, 0], [104, 22], [110, 32], [116, 22], [116, 0]], { couleur: COULEUR.trait, epaisseur: 2, remplir: "#f1f5f9" })
  cercle(fig, [110, 48], 3, { remplir: COULEUR.opp, couleur: COULEUR.opp })
  cercle(fig, [110, 72], 3, { remplir: COULEUR.opp, couleur: COULEUR.opp })
  fig.texte([128, 10], reactif, { nx: 1, taille: 15, gras: true, couleur: COULEUR.opp })
  fig.texte([150, 150], solution, { nx: 1, taille: 14 })
  fleche(fig, [175, 254], [128, 254], { couleur: COULEUR.hyp })
  fig.texte([180, 254], precipite, { nx: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
  return fig.svg()
}

/** L'échelle de pH de 0 à 14, ses trois zones, et des solutions placées dessus. */
function echellePH({ marques, legende }) {
  const fig = new Figure()
  const k = 34, h = 26
  for (let i = 0; i < 14; i++) {
    const c = i < 7 ? `hsl(${8 + i * 6} 85% ${62 + i * 2}%)` : `hsl(${200 + (i - 7) * 8} 70% ${80 - (i - 7) * 3}%)`
    rect(fig, i * k, 0, k, h, { remplir: c, couleur: "#ffffff", epaisseur: 1 })
  }
  fig.trait([[7 * k, -8], [7 * k, h + 8]], { couleur: COULEUR.hyp, epaisseur: 3.5 })
  for (let i = 0; i <= 14; i++) fig.texte([i * k, h + 6], String(i), { ny: 1, taille: 14, couleur: COULEUR.aide })
  fig.texte([3.5 * k, -10], "acide (pH < 7)", { ny: -1, taille: 15, gras: true, couleur: "#b91c1c" })
  fig.texte([7 * k, -30], "neutre", { ny: -1, taille: 15, gras: true, couleur: COULEUR.hyp })
  fig.texte([10.5 * k, -10], "basique (pH > 7)", { ny: -1, taille: 15, gras: true, couleur: COULEUR.opp })
  for (const { ph, texte } of marques) {
    fleche(fig, [ph * k, h + 58], [ph * k, h + 26], { epaisseur: 2.4 })
    fig.texte([ph * k, h + 62], texte, { ny: 1, taille: 15, gras: true })
  }
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Les trois couleurs du BBT. */
function couleursBBT() {
  const fig = new Figure()
  const cases = [["#f4d03f", "jaune", "milieu acide"], ["#58b368", "vert", "milieu neutre"], ["#3b82c4", "bleu", "milieu basique"]]
  cases.forEach(([c, nom, milieu], i) => {
    const x = i * 130
    rect(fig, x, 0, 110, 70, { remplir: c, couleur: "#ffffff", epaisseur: 1 })
    fig.texte([x + 55, 35], nom, { taille: 17, gras: true, couleur: i === 0 ? COULEUR.trait : "#ffffff" })
    fig.texte([x + 55, 82], milieu, { ny: 1, taille: 15 })
  })
  fig.texte([55, 116], "jus de citron", { ny: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.legende("Le bleu de bromothymol (BBT)")
  return fig.svg()
}

/** Un atome : le noyau (protons et neutrons) et les électrons autour. */
function atome() {
  const fig = new Figure()
  const C = [150, 120]
  for (const R of [62, 100]) cercle(fig, C, R, { couleur: "#cbd5e1", epaisseur: 1.5, pointilles: true })
  const noyau = [[-8, -6, "p"], [7, -8, "n"], [-2, 7, "p"], [10, 6, "n"], [-11, 6, "n"], [2, -1, "p"]]
  for (const [dx, dy, t] of noyau) cercle(fig, [C[0] + dx, C[1] + dy], 7.5, { remplir: t === "p" ? "#f87171" : "#cbd5e1", couleur: "#ffffff", epaisseur: 1 })
  const electrons = [[62, -0.6], [62, 2.5], [100, 0.4], [100, 1.9], [100, 3.4], [100, 4.9]]
  for (const [R, a] of electrons) {
    const E = [C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)]
    cercle(fig, E, 7, { remplir: COULEUR.opp, couleur: COULEUR.opp })
    fig.texte(E, "−", { taille: 13, gras: true, couleur: "#ffffff" })
  }
  fleche(fig, [290, 70], [168, 112], { couleur: "#b91c1c" })
  fig.texte([294, 70], ["noyau : protons (+)", "et neutrons"], { nx: 1, taille: 15, gras: true, couleur: "#b91c1c" })
  fleche(fig, [290, 200], [C[0] + 100 * Math.cos(0.4) + 8, C[1] + 100 * Math.sin(0.4) + 6], { couleur: COULEUR.opp })
  fig.texte([294, 206], "électrons (−)", { nx: 1, taille: 15, gras: true, couleur: COULEUR.opp })
  fig.legende("L'atome est électriquement neutre.")
  return fig.svg()
}

/** Une case du tableau périodique, avec ce qu'on y lit. */
function caseElement() {
  const fig = new Figure()
  rect(fig, 120, 20, 120, 130, { remplir: "#f8fafc", epaisseur: 2.4 })
  fig.texte([132, 40], "41", { nx: 1, taille: 20, gras: true, couleur: COULEUR.opp })
  fig.texte([180, 88], "Nb", { taille: 40, gras: true, police: SERIF })
  fig.texte([180, 132], "92,9", { taille: 20, gras: true, couleur: COULEUR.adj })
  fleche(fig, [100, 40], [128, 40], { couleur: COULEUR.opp })
  fig.texte([96, 40], ["numéro atomique Z", "(nombre de protons)"], { nx: -1, taille: 14, gras: true, couleur: COULEUR.opp })
  fleche(fig, [260, 88], [214, 88], { couleur: COULEUR.trait })
  fig.texte([264, 88], ["symbole", "(niobium)"], { nx: 1, taille: 14, gras: true })
  fleche(fig, [180, 175], [180, 144], { couleur: COULEUR.adj })
  fig.texte([180, 180], "masse molaire atomique (g/mol)", { ny: 1, taille: 14, gras: true, couleur: COULEUR.adj })
  return fig.svg()
}

/** La colonne de distillation : le pétrole brut chauffé entre en bas, chaque coupe sort à sa hauteur. */
function colonne() {
  const fig = new Figure()
  rect(fig, 120, 0, 90, 330, { remplir: "#f1f5f9", epaisseur: 2.4 })
  const coupes = [["gaz", "#9ca3af"], ["essence", COULEUR.hyp], ["kérosène", "#9ca3af"], ["gazole", COULEUR.hyp], ["fioul", "#9ca3af"], ["résidus (bitume)", "#9ca3af"]]
  coupes.forEach(([nom, c], i) => {
    const y = 26 + i * 52
    if (i < 5) fig.trait([[120, y + 22], [210, y + 22]], { couleur: "#cbd5e1", epaisseur: 1.5, pointilles: true })
    fleche(fig, [210, y], [262, y], { couleur: c, epaisseur: c === COULEUR.hyp ? 3 : 2 })
    fig.texte([268, y], nom, { nx: 1, taille: 15, gras: c === COULEUR.hyp, couleur: c === COULEUR.hyp ? COULEUR.hyp : COULEUR.trait })
  })
  fleche(fig, [40, 300], [120, 300], { couleur: COULEUR.adj, epaisseur: 3 })
  fig.texte([36, 300], ["pétrole brut", "chauffé"], { nx: -1, taille: 15, gras: true, couleur: COULEUR.adj })
  fleche(fig, [100, 250], [100, 40], { couleur: "#b91c1c", epaisseur: 1.8 })
  fig.texte([94, 145], ["de plus", "en plus", "froid"], { nx: -1, taille: 13, couleur: "#b91c1c" })
  fig.legende("La distillation fractionnée : chaque coupe sort à sa température.")
  return fig.svg()
}

/** La mise en solution : dans l'eau, le solide ionique se sépare en ions, deux Na⁺ pour un SO₄²⁻. */
function dissolution() {
  const fig = new Figure()
  rect(fig, 10, 60, 220, 170, { remplir: EAU, couleur: "none", epaisseur: 0.1 })
  fig.trait([[10, 20], [10, 230], [230, 230], [230, 20]], { couleur: VERRE, epaisseur: 2.6 })
  fig.trait([[10, 60], [230, 60]], { couleur: COULEUR.opp, epaisseur: 1.6 })
  const sulfates = [[60, 120], [160, 100], [120, 190]]
  const sodiums = [[35, 90], [92, 150], [140, 75], [200, 135], [80, 205], [175, 200]]
  for (const [x, y] of sulfates) {
    cercle(fig, [x, y], 17, { remplir: "#fdebd0", couleur: COULEUR.adj, epaisseur: 2 })
    fig.texte([x, y], "SO₄²⁻", { taille: 11, gras: true, couleur: COULEUR.adj })
  }
  for (const [x, y] of sodiums) {
    cercle(fig, [x, y], 13, { remplir: "#dbe6fb", couleur: COULEUR.opp, epaisseur: 2 })
    fig.texte([x, y], "Na⁺", { taille: 11, gras: true, couleur: COULEUR.opp })
  }
  fig.texte([120, 12], "Na₂SO₄ dissous dans l'eau", { ny: -1, taille: 15, gras: true })
  fig.legende(["6 Na⁺ pour 3 SO₄²⁻ : deux ions sodium", "pour un ion sulfate, comme dans Na₂SO₄."])
  return fig.svg()
}

// ---------------------------------------------------------------- physique

/** Une éprouvette graduée : le niveau avant et après l'immersion d'un objet. */
function eprouvettes({ avant, apres, max, pas, avecVolume = true }) {
  const fig = new Figure()
  const k = 230 / max, x0s = [40, 200]
  x0s.forEach((x, j) => {
    const niveau = j === 0 ? avant : apres
    const y = (v) => 250 - v * k
    rect(fig, x, y(niveau), 60, niveau * k, { remplir: EAU, couleur: "none", epaisseur: 0.1 })
    fig.trait([[x, 10], [x, 250], [x + 60, 250], [x + 60, 10]], { couleur: VERRE, epaisseur: 2.4 })
    for (let v = 0; v <= max; v += pas) {
      fig.trait([[x, y(v)], [x + 14, y(v)]], { couleur: VERRE, epaisseur: 1.2 })
      fig.texte([x - 6, y(v)], String(v), { nx: -1, taille: 12, couleur: COULEUR.aide })
    }
    fig.trait([[x, y(niveau)], [x + 60, y(niveau)]], { couleur: COULEUR.opp, epaisseur: 2.6 })
    fig.texte([x + 30, 268], j === 0 ? `avant : ${avant} cm³` : `après : ${apres} cm³`, { ny: 1, taille: 15, gras: true })
    if (j === 1) {
      fig.trait([[x + 18, 240], [x + 42, 240], [x + 46, 222], [x + 30, 210], [x + 14, 222]], { ferme: true, remplir: "#a8a29e", couleur: "#57534e", epaisseur: 1.6 })
    }
  })
  if (avecVolume) fig.legende(`Volume immergé : ${apres} − ${avant} = ${apres - avant} cm³`)
  return fig.svg()
}

/** Un récipient d'eau, deux points A et B, la hauteur h qui les sépare. */
function recipient({ h }) {
  const fig = new Figure()
  rect(fig, 20, 30, 280, 220, { remplir: EAU, couleur: "none", epaisseur: 0.1 })
  fig.trait([[20, 10], [20, 250], [300, 250], [300, 10]], { couleur: VERRE, epaisseur: 2.6 })
  fig.trait([[20, 30], [300, 30]], { couleur: COULEUR.opp, epaisseur: 2 })
  const [A, B] = [[90, 80], [90, 200]]
  for (const [nom, P] of [["A", A], ["B", B]]) {
    fig.disque(P, 5)
    fig.texte(plus(P, [-12, 0]), nom, { nx: -1, taille: 20, police: SERIF, italique: true, gras: true })
  }
  fig.trait([[A[0], A[1]], [180, A[1]]], { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
  fig.trait([[B[0], B[1]], [180, B[1]]], { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
  fleche(fig, [170, A[1]], [170, B[1]], { double: true, couleur: COULEUR.hyp, epaisseur: 2.4 })
  fig.texte([186, 140], `h = ${h}`, { nx: 1, taille: 16, gras: true, couleur: COULEUR.hyp })
  fig.legende("B, le plus bas, a la plus grande pression.")
  return fig.svg()
}

/** Le poids : appliqué au centre de gravité G, vertical, vers le bas. */
function poids() {
  const fig = new Figure()
  rect(fig, 40, 20, 120, 80, { remplir: "#e5e7eb", couleur: COULEUR.trait, epaisseur: 2 })
  const G = [100, 60]
  fig.disque(G, 4.5)
  fig.texte(plus(G, [-10, -4]), "G", { nx: -1, ny: -1, taille: 20, police: SERIF, italique: true, gras: true })
  fleche(fig, G, [100, 190], { couleur: COULEUR.hyp, epaisseur: 3.2, pointe: 13 })
  fig.texte([110, 160], ["P = 0,2 N", "vertical, vers le bas"], { nx: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
  fig.legende("Le poids s'applique au centre de gravité G.")
  return fig.svg()
}

/** Une force à l'échelle, sur un quadrillage d'un centimètre. */
function forceEchelle() {
  const fig = new Figure()
  const cm = 30
  for (let i = 0; i <= 8; i++) fig.trait([[i * cm, 0], [i * cm, 3 * cm]], { couleur: COULEUR.grille, epaisseur: 1 })
  for (let j = 0; j <= 3; j++) fig.trait([[0, j * cm], [8 * cm, j * cm]], { couleur: COULEUR.grille, epaisseur: 1 })
  const A = [0, 1.5 * cm]
  fig.disque(A, 4.5)
  fig.texte(plus(A, [-8, 0]), "A", { nx: -1, taille: 20, police: SERIF, italique: true, gras: true })
  fleche(fig, A, [7 * cm, 1.5 * cm], { couleur: COULEUR.hyp, epaisseur: 3.2, pointe: 13 })
  fig.texte([3.5 * cm, 1.5 * cm - 8], "F = 3,5 N", { ny: -1, taille: 16, gras: true, couleur: COULEUR.hyp })
  fleche(fig, [0, 3 * cm + 18], [7 * cm, 3 * cm + 18], { double: true, couleur: COULEUR.aide, epaisseur: 1.4, pointe: 7 })
  fig.texte([3.5 * cm, 3 * cm + 24], "7 cm", { ny: 1, taille: 15 })
  fig.legende("Échelle : 1 cm pour 0,5 N (un carreau = 1 cm).")
  return fig.svg()
}

/** Une sinusoïde : la tension maximale, la tension efficace, la période. */
function sinusoide({ maxTexte, effTexte, periodeTexte, legende }) {
  const fig = new Figure()
  const [T, A, l] = [160, 80, 340]
  fig.trait([[0, 0], [l + 12, 0]], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fleche(fig, [l, 0], [l + 14, 0], { couleur: COULEUR.aide, epaisseur: 1.6, pointe: 8 })
  fig.texte([l + 18, 0], "t", { nx: 1, taille: 16, police: SERIF, italique: true, couleur: COULEUR.aide })
  fig.trait(Array.from({ length: 141 }, (_, i) => [(i / 140) * l, -A * Math.sin((2 * Math.PI * (i / 140) * l) / T)]), { couleur: COULEUR.opp, epaisseur: 2.8 })
  if (maxTexte) {
    fig.trait([[0, -A], [l, -A]], { couleur: COULEUR.adj, epaisseur: 1.4, pointilles: true })
    fig.texte([l + 4, -A], maxTexte, { nx: 1, taille: 15, gras: true, couleur: COULEUR.adj })
  }
  if (effTexte) {
    const e = A / Math.SQRT2
    fig.trait([[0, -e], [l, -e]], { couleur: COULEUR.hyp, epaisseur: 1.4, pointilles: true })
    fig.texte([l + 4, -e], effTexte, { nx: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
  }
  if (periodeTexte) {
    fleche(fig, [T / 4, -A - 16], [T / 4 + T, -A - 16], { double: true, couleur: COULEUR.hyp, epaisseur: 2 })
    fig.texte([T / 4 + T / 2, -A - 22], periodeTexte, { ny: -1, taille: 15, gras: true, couleur: COULEUR.hyp })
  }
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** L'écran d'un oscilloscope : 10 × 8 divisions, une sinusoïde, ce qu'on y compte. */
function oscillogramme({ amplitude, periode, reglages }) {
  const fig = new Figure()
  const d = 28
  rect(fig, 0, 0, 10 * d, 8 * d, { remplir: "#0f2a1f", couleur: "#0f2a1f" })
  for (let i = 1; i < 10; i++) fig.trait([[i * d, 0], [i * d, 8 * d]], { couleur: "#2f5a46", epaisseur: i === 5 ? 1.6 : 1 })
  for (let j = 1; j < 8; j++) fig.trait([[0, j * d], [10 * d, j * d]], { couleur: "#2f5a46", epaisseur: j === 4 ? 1.6 : 1 })
  const y0 = 4 * d
  fig.trait(Array.from({ length: 201 }, (_, i) => {
    const x = (i / 200) * 10 * d
    return [x, y0 - amplitude * d * Math.sin((2 * Math.PI * x) / (periode * d))]
  }), { couleur: "#7CFC9B", epaisseur: 2.6 })
  // Ce qu'on compte : du milieu au sommet, et une période.
  const xs = (periode * d) / 4
  fleche(fig, [xs, y0], [xs, y0 - amplitude * d], { double: true, couleur: "#fde68a", epaisseur: 2, pointe: 8 })
  fig.trait([[xs, y0 - amplitude * d], [-4, y0 - amplitude * d]], { couleur: "#fde68a", epaisseur: 1, pointilles: true })
  fig.texte([-8, y0 - (amplitude * d) / 2], `${amplitude} div`, { nx: -1, taille: 14, gras: true, couleur: COULEUR.adj })
  fleche(fig, [xs, 8 * d + 16], [xs + periode * d, 8 * d + 16], { double: true, couleur: COULEUR.hyp, epaisseur: 2, pointe: 8 })
  fig.texte([xs + (periode * d) / 2, 8 * d + 22], `une période : ${periode} div`, { ny: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.legende(reglages)
  return fig.svg()
}

/** La plaque signalétique d'un appareil, et ce que dit chaque indication. */
function plaque() {
  const fig = new Figure()
  rect(fig, 0, 0, 380, 54, { remplir: "#f1f5f9", epaisseur: 2.4 })
  const cases = [["220 V", "tension", 50], ["50 Hz", "fréquence", 140], ["~", "alternatif", 220], ["7000 W", "puissance", 310]]
  for (const [t, sens, x] of cases) {
    fig.texte([x, 27], t, { taille: 20, gras: true })
    fleche(fig, [x, 100], [x, 60], { couleur: COULEUR.hyp, epaisseur: 1.8, pointe: 8 })
    fig.texte([x, 106], sens, { ny: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  }
  return fig.svg()
}

// ---------------------------------------------------------------- électricité de la maison

/** Le va-et-vient : fusible et interrupteurs sur la phase, deux navettes, la lampe vers le neutre. */
function vaEtVient() {
  const fig = new Figure()
  const yP = 40, yN = 210, yn1 = 25, yn2 = 55
  fig.texte([-8, yP], "phase", { nx: -1, taille: 15, gras: true, couleur: "#b91c1c" })
  fig.texte([-8, yN], "neutre", { nx: -1, taille: 15, gras: true, couleur: COULEUR.opp })
  // Phase → fusible → interrupteur 1.
  fig.trait([[0, yP], [50, yP]], { couleur: "#b91c1c", epaisseur: 2.4 })
  rect(fig, 50, yP - 8, 40, 16, { remplir: "#ffffff", couleur: COULEUR.trait, epaisseur: 2 })
  fig.trait([[50, yP], [90, yP]], { couleur: COULEUR.trait, epaisseur: 1.4 })
  fig.texte([70, yP + 14], "fusible", { ny: 1, taille: 13 })
  fig.trait([[90, yP], [130, yP]], { couleur: "#b91c1c", epaisseur: 2.4 })
  // Interrupteur va-et-vient 1 : la lame part du point commun vers une des deux bornes.
  fig.disque([130, yP], 4)
  for (const y of [yn1, yn2]) fig.disque([170, y], 4)
  fig.trait([[130, yP], [168, yn1 + 2]], { epaisseur: 2.6 })
  // Les deux navettes.
  for (const y of [yn1, yn2]) fig.trait([[170, y], [290, y]], { couleur: COULEUR.adj, epaisseur: 2.4 })
  fig.texte([230, yn2 + 8], "navettes", { ny: 1, taille: 13, gras: true, couleur: COULEUR.adj })
  // Interrupteur va-et-vient 2.
  for (const y of [yn1, yn2]) fig.disque([290, y], 4)
  fig.disque([330, yP], 4)
  fig.trait([[330, yP], [292, yn1 + 2]], { epaisseur: 2.6 })
  fig.texte([150, yn1 - 10], "va-et-vient 1", { ny: -1, taille: 13, gras: true })
  fig.texte([310, yn1 - 10], "va-et-vient 2", { ny: -1, taille: 13, gras: true })
  // La lampe, entre l'interrupteur 2 et le neutre.
  fig.trait([[330, yP], [380, yP], [380, 105]], { epaisseur: 2.4 })
  cercle(fig, [380, 125], 20, { remplir: "#fef9c3", epaisseur: 2.2 })
  fig.trait([[366, 111], [394, 139]], { epaisseur: 2 })
  fig.trait([[394, 111], [366, 139]], { epaisseur: 2 })
  fig.texte([406, 125], "lampe", { nx: 1, taille: 14, gras: true })
  fig.trait([[380, 145], [380, yN], [0, yN]], { couleur: COULEUR.opp, epaisseur: 2.4 })
  fig.legende("Fusible et interrupteurs sur la phase, jamais sur le neutre.")
  return fig.svg()
}

// ---------------------------------------------------------------- mécanique

/** Le moteur à courant continu : le stator (aimants, balais) fixe, le rotor (bobine, collecteur) qui tourne. */
function moteurCC() {
  const fig = new Figure()
  rect(fig, 0, 30, 60, 150, { remplir: "#fca5a5", couleur: "#b91c1c", epaisseur: 2 })
  rect(fig, 240, 30, 60, 150, { remplir: "#93c5fd", couleur: COULEUR.opp, epaisseur: 2 })
  fig.texte([30, 105], "N", { taille: 26, gras: true, couleur: "#7f1d1d" })
  fig.texte([270, 105], "S", { taille: 26, gras: true, couleur: "#1e3a8a" })
  cercle(fig, [150, 105], 62, { couleur: "#cbd5e1", epaisseur: 1.5, pointilles: true })
  // La bobine (une spire) et l'arbre.
  fig.trait([[100, 75], [200, 75], [200, 135], [100, 135]], { ferme: true, couleur: COULEUR.adj, epaisseur: 3.2 })
  cercle(fig, [150, 105], 6, { remplir: COULEUR.trait, couleur: COULEUR.trait })
  // Le collecteur (deux demi-bagues) et les balais, sous le rotor.
  fig.trait([[138, 205], [138, 230], [148, 230], [148, 205]], { couleur: COULEUR.hyp, epaisseur: 3 })
  fig.trait([[152, 205], [152, 230], [162, 230], [162, 205]], { couleur: COULEUR.hyp, epaisseur: 3 })
  fig.trait([[150, 165], [150, 205]], { couleur: COULEUR.trait, epaisseur: 2 })
  rect(fig, 112, 210, 22, 14, { remplir: "#57534e", couleur: "#57534e" })
  rect(fig, 166, 210, 22, 14, { remplir: "#57534e", couleur: "#57534e" })
  fig.texte([30, 18], "aimant (stator)", { ny: -1, taille: 14, gras: true, couleur: "#b91c1c" })
  fig.texte([270, 18], "aimant (stator)", { ny: -1, taille: 14, gras: true, couleur: COULEUR.opp })
  fig.texte([150, 68], "bobine (rotor)", { ny: -1, taille: 14, gras: true, couleur: COULEUR.adj })
  fig.texte([150, 238], "collecteur (rotor)", { ny: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.texte([106, 217], "balai", { nx: -1, taille: 13 })
  fig.texte([194, 217], "balai", { nx: 1, taille: 13 })
  fig.legende("Le stator est fixe ; le rotor tourne.")
  return fig.svg()
}

/** Le cylindre et son piston, pour un temps du moteur à quatre temps. */
function cylindreTemps(fig, x, { piston, admission, echappement, etincelle, sens, titre }) {
  rect(fig, x, 30, 70, 130, { remplir: "#f8fafc", couleur: COULEUR.trait, epaisseur: 2.2 })
  // Les deux soupapes, en haut : ouverte (descendue) ou fermée.
  for (const [dx, ouverte, c] of [[16, admission, COULEUR.opp], [54, echappement, "#b91c1c"]]) {
    const y = ouverte ? 40 : 30
    fig.trait([[x + dx, 10], [x + dx, y]], { couleur: c, epaisseur: 2.4 })
    fig.trait([[x + dx - 8, y], [x + dx + 8, y]], { couleur: c, epaisseur: 3 })
  }
  if (etincelle) fig.texte([x + 35, 42], "✶", { taille: 22, gras: true, couleur: "#f59e0b" })
  const yp = piston === "haut" ? 60 : 120
  rect(fig, x + 4, yp, 62, 26, { remplir: "#94a3b8", couleur: "#475569", epaisseur: 1.6 })
  fleche(fig, [x + 35, sens > 0 ? yp - 36 : yp + 64], [x + 35, sens > 0 ? yp - 6 : yp + 32], { couleur: COULEUR.hyp, epaisseur: 2.6, pointe: 9 })
  fig.texte([x + 35, 172], titre, { ny: 1, taille: 13, gras: true })
}
function quatreTemps() {
  const fig = new Figure()
  cylindreTemps(fig, 0, { piston: "bas", admission: true, sens: 1, titre: ["1. Admission", "piston descend"] })
  cylindreTemps(fig, 120, { piston: "haut", sens: -1, titre: ["2. Compression", "piston monte"] })
  cylindreTemps(fig, 240, { piston: "bas", etincelle: true, sens: 1, titre: ["3. Combustion-", "détente"] })
  cylindreTemps(fig, 360, { piston: "haut", echappement: true, sens: -1, titre: ["4. Échappement", "piston monte"] })
  fleche(fig, [0, 218], [190, 218], { double: true, couleur: COULEUR.adj, epaisseur: 2, pointe: 8 })
  fig.texte([95, 224], "1er tour", { ny: 1, taille: 14, gras: true, couleur: COULEUR.adj })
  fleche(fig, [240, 218], [430, 218], { double: true, couleur: COULEUR.adj, epaisseur: 2, pointe: 8 })
  fig.texte([335, 224], "2e tour", { ny: 1, taille: 14, gras: true, couleur: COULEUR.adj })
  fig.legende("Un cycle = 4 temps = 2 tours de vilebrequin.")
  return fig.svg()
}

/** Le cylindre d'un moteur, ses pièces nommées. */
function piecesMoteur() {
  const fig = new Figure()
  const ext = (x0, x1, y) => fig.trait([[x0, y], [x1, y]], { couleur: COULEUR.aide, epaisseur: 1 })
  // Culasse, soupapes, bougie, arbre à cames.
  rect(fig, 60, 50, 140, 30, { remplir: "#e2e8f0", epaisseur: 2 })
  for (const x of [85, 175]) {
    fig.trait([[x, 20], [x, 88]], { epaisseur: 2.4 })
    fig.trait([[x - 10, 88], [x + 10, 88]], { epaisseur: 3.2 })
  }
  rect(fig, 124, 30, 12, 50, { remplir: "#fbbf24", couleur: "#b45309", epaisseur: 1.6 })
  cercle(fig, [130, 12], 10, { remplir: "#cbd5e1", epaisseur: 1.6 })
  // Cylindre, piston, bielle, vilebrequin.
  fig.trait([[60, 80], [60, 230]], { epaisseur: 2.6 })
  fig.trait([[200, 80], [200, 230]], { epaisseur: 2.6 })
  rect(fig, 64, 130, 132, 40, { remplir: "#94a3b8", couleur: "#475569", epaisseur: 1.6 })
  fig.trait([[130, 150], [150, 262]], { couleur: COULEUR.adj, epaisseur: 6 })
  cercle(fig, [130, 275], 32, { couleur: COULEUR.trait, epaisseur: 2 })
  fig.trait([[130, 275], [150, 262]], { couleur: COULEUR.trait, epaisseur: 4 })
  fig.disque([130, 275], 4)
  // Les noms, à droite et à gauche, avec un trait de rappel.
  const noms = [[142, 12, "arbre à cames", 1], [136, 40, "bougie", 1], [185, 88, "soupape", 1], [196, 150, "piston", 1], [146, 220, "bielle", 1], [162, 280, "vilebrequin", 1]]
  for (const [x, y, nom] of noms) {
    ext(x, 236, y)
    fig.texte([240, y], nom, { nx: 1, taille: 15, gras: true })
  }
  return fig.svg()
}

/** Le cylindre : PMH, PMB, la course, la chambre de combustion v et le volume V. */
function cylindree() {
  const fig = new Figure()
  const [x0, x1, yH, yB, yHaut] = [60, 180, 60, 200, 20]
  rect(fig, x0, yHaut, x1 - x0, yB - yHaut + 30, { remplir: "#f8fafc", couleur: "none", epaisseur: 0.1 })
  fig.trait([[x0, yB + 40], [x0, yHaut], [x1, yHaut], [x1, yB + 40]], { epaisseur: 2.6 })
  rect(fig, x0 + 3, yHaut + 1, x1 - x0 - 6, yH - yHaut - 1, { remplir: "#fde68a", couleur: "none", epaisseur: 0.1 })
  rect(fig, x0 + 4, yB, x1 - x0 - 8, 28, { remplir: "#94a3b8", couleur: "#475569", epaisseur: 1.6 })
  rect(fig, x0 + 4, yH, x1 - x0 - 8, 28, { remplir: "none", couleur: "#475569", epaisseur: 1.4, pointilles: true })
  for (const [y, nom] of [[yH, "PMH"], [yB, "PMB"]]) {
    fig.trait([[x0 - 30, y], [x1 + 10, y]], { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
    fig.texte([x0 - 34, y], nom, { nx: -1, taille: 15, gras: true })
  }
  fleche(fig, [x1 + 24, yH], [x1 + 24, yB], { double: true, couleur: COULEUR.hyp, epaisseur: 2.2 })
  fig.texte([x1 + 30, (yH + yB) / 2], ["course c", "cylindrée", "unitaire V − v"], { nx: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.texte([(x0 + x1) / 2, (yHaut + yH) / 2], "v (chambre)", { taille: 13, gras: true, couleur: COULEUR.adj })
  fleche(fig, [x0, yB + 54], [x1, yB + 54], { double: true, couleur: COULEUR.opp, epaisseur: 2, pointe: 8 })
  fig.texte([(x0 + x1) / 2, yB + 60], "alésage a", { ny: 1, taille: 14, gras: true, couleur: COULEUR.opp })
  fig.legende("V : volume au-dessus du piston au PMB.")
  return fig.svg()
}

/** Deux poulies reliées par une courroie : la menante (entrée) et la menée (sortie). */
function poulies({
  r1 = 28, r2 = 70, entree = ["poulie menante", "D entrée, N entrée"], sortie = ["poulie menée", "D sortie, N sortie"],
  legende = "La petite poulie tourne le plus vite.",
} = {}) {
  const fig = new Figure()
  const [C1, C2] = [[60, 90], [290, 90]]
  // Les deux brins de la courroie, tangents extérieurs.
  const d = sous(C2, C1), D = Math.hypot(...d), u = unite(d), n = [-u[1], u[0]]
  const s = (r2 - r1) / D, c = Math.sqrt(1 - s * s)
  for (const sg of [1, -1]) {
    const v = plus(fois(u, -s), fois(n, sg * c))
    fig.trait([plus(C1, fois(v, r1)), plus(C2, fois(v, r2))], { couleur: COULEUR.trait, epaisseur: 3 })
  }
  cercle(fig, C1, r1, { remplir: "#dbe6fb", couleur: COULEUR.opp, epaisseur: 2.4 })
  cercle(fig, C2, r2, { remplir: "#fdebd0", couleur: COULEUR.adj, epaisseur: 2.4 })
  fig.disque(C1, 4)
  fig.disque(C2, 4)
  fig.texte([60, 180], entree, { ny: 1, taille: 14, gras: true, couleur: COULEUR.opp })
  fig.texte([290, 180], sortie, { ny: 1, taille: 14, gras: true, couleur: COULEUR.adj })
  fig.legende(legende)
  return fig.svg()
}

/** Une roue dentée (dents dessinées), son cercle primitif et son diamètre D. */
function roueDentee(fig, C, Z, Rp, couleur, remplir, arriere = false) {
  const m = (2 * Rp) / Z, ha = m, hf = 1.25 * m
  const pts = []
  for (let i = 0; i < Z; i++) {
    const a = (2 * Math.PI * i) / Z, pas = (2 * Math.PI) / Z
    for (const [t, R] of [[0, Rp - hf], [0.18, Rp - hf], [0.3, Rp + ha], [0.58, Rp + ha], [0.7, Rp - hf], [1, Rp - hf]]) {
      pts.push([C[0] + R * Math.cos(a + t * pas), C[1] + R * Math.sin(a + t * pas)])
    }
  }
  fig.trait(pts, { ferme: true, remplir: arriere ? "none" : remplir, couleur, epaisseur: 1.6, pointilles: arriere })
  cercle(fig, C, Rp, { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
  fig.disque(C, 3.5)
}
function module() {
  const fig = new Figure()
  roueDentee(fig, [120, 120], 20, 90, COULEUR.adj, "#fdebd0")
  fleche(fig, [30, 120], [210, 120], { double: true, couleur: COULEUR.hyp, epaisseur: 2.4 })
  fig.texte([120, 112], "D (diamètre primitif)", { ny: -1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.legende("Z = 20 dents ; module m : D = m × Z")
  return fig.svg()
}
function engrenages() {
  const fig = new Figure()
  // M mène N ; P est sur l'axe de N (solidaire) et mène Q.
  roueDentee(fig, [70, 90], 12, 46, COULEUR.opp, "#dbe6fb")
  roueDentee(fig, [185, 90], 18, 68, COULEUR.adj, "#fdebd0", true)
  roueDentee(fig, [185, 90], 9, 28, COULEUR.opp, "#c7d7f8")
  roueDentee(fig, [185, 182], 15, 60, COULEUR.adj, "#fde7c3")
  fig.texte([70, 20], "M (menante)", { ny: -1, taille: 14, gras: true, couleur: COULEUR.opp })
  fig.texte([270, 40], "N (menée)", { nx: 1, taille: 14, gras: true, couleur: COULEUR.adj })
  fig.texte([270, 90], ["P (menante,", "sur l'axe de N)"], { nx: 1, taille: 14, gras: true, couleur: COULEUR.opp })
  fig.texte([270, 200], "Q (menée)", { nx: 1, taille: 14, gras: true, couleur: COULEUR.adj })
  fig.legende(["En bleu les roues menantes, en orange les menées.", "N (pointillés) et P tournent sur le même axe."])
  return fig.svg()
}

/** Le treuil : la manivelle (L) et la force F, le tambour (r) et la charge P. */
function treuil() {
  const fig = new Figure()
  const O = [120, 80]
  cercle(fig, O, 32, { remplir: "#e2e8f0", epaisseur: 2.4 })
  fig.disque(O, 4)
  fig.trait([[O[0] + 32, O[1]], [O[0] + 32, 230]], { couleur: COULEUR.adj, epaisseur: 2.4 })
  rect(fig, O[0] + 2, 230, 60, 44, { remplir: "#d6d3d1", couleur: "#57534e", epaisseur: 2 })
  fig.texte([O[0] + 32, 252], "charge", { taille: 13, gras: true })
  fleche(fig, [O[0] + 32, 280], [O[0] + 32, 320], { couleur: COULEUR.adj, epaisseur: 3 })
  fig.texte([O[0] + 40, 306], "P = 2000 N", { nx: 1, taille: 15, gras: true, couleur: COULEUR.adj })
  fig.trait([O, [O[0] - 150, O[1]]], { couleur: COULEUR.opp, epaisseur: 4 })
  cercle(fig, [O[0] - 150, O[1]], 6, { remplir: COULEUR.opp, couleur: COULEUR.opp })
  fleche(fig, [O[0] - 150, O[1]], [O[0] - 150, O[1] + 70], { couleur: COULEUR.hyp, epaisseur: 3 })
  fig.texte([O[0] - 142, O[1] + 60], "F = ?", { nx: 1, taille: 16, gras: true, couleur: COULEUR.hyp })
  fig.texte([O[0] - 88, O[1] - 12], ["manivelle", "L = 50 cm"], { ny: -1, taille: 14, gras: true, couleur: COULEUR.opp })
  fleche(fig, O, [O[0] + 32, O[1]], { couleur: COULEUR.trait, epaisseur: 1.6, pointe: 7 })
  fig.texte([O[0] + 40, O[1] - 18], "tambour r = 5 cm", { nx: 1, taille: 14, gras: true })
  fig.legende("À l'équilibre : F × L = P × r")
  return fig.svg()
}

// ---------------------------------------------------------------- dessin technique

/** La disposition européenne : vue de face, vue de dessus dessous, vue de gauche à droite, lignes de rappel. */
function vues() {
  const fig = new Figure()
  // Une pièce en L : 120 de large, 80 de haut, 60 de profondeur.
  const face = [[0, 0], [40, 0], [40, 40], [120, 40], [120, 80], [0, 80]]
  const tr = (pts, dx, dy) => pts.map(([x, y]) => [x + dx, y + dy])
  fig.trait(tr(face, 20, 30), { ferme: true, remplir: "#eef2ff", epaisseur: 2.4 })
  rect(fig, 20, 160, 120, 60, { remplir: "#eef2ff", epaisseur: 2.4 })
  fig.trait([[60, 160], [60, 220]], { epaisseur: 2 })
  rect(fig, 200, 30, 60, 80, { remplir: "#eef2ff", epaisseur: 2.4 })
  fig.trait([[200, 70], [260, 70]], { epaisseur: 1.6, pointilles: true })
  for (const x of [20, 140]) fig.trait([[x, 110], [x, 160]], { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
  for (const y of [30, 110]) fig.trait([[140, y], [200, y]], { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
  fig.texte([80, 22], "vue de face", { ny: -1, taille: 14, gras: true, couleur: COULEUR.opp })
  fig.texte([80, 228], "vue de dessus", { ny: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.texte([230, 22], "vue de gauche", { ny: -1, taille: 14, gras: true, couleur: COULEUR.adj })
  fig.legende(["Même largeur en colonne, même hauteur en ligne.", "Arête cachée : traits interrompus."])
  return fig.svg()
}

/** Une pièce en perspective cavalière : la face en vraie grandeur, les fuyantes réduites, à 45°. */
function cavaliere({
  fuyante = ["fuyante = épaisseur", "× rapport × échelle"], legende = "Les fuyantes sont parallèles, à 45°.",
} = {}) {
  const fig = new Figure()
  const [l, h, f] = [150, 90, 60]
  const d = [f * Math.cos(Math.PI / 4), -f * Math.sin(Math.PI / 4)]
  const A = [0, 60], B = [l, 60], C = [l, 60 + h], D = [0, 60 + h]
  const [A2, B2, C2] = [plus(A, d), plus(B, d), plus(C, d)]
  fig.trait([A, B, C, D], { ferme: true, remplir: "#eef2ff", epaisseur: 2.4 })
  fig.trait([A, A2, B2, B], { ferme: true, remplir: "#e0e7ff", epaisseur: 2.4 })
  fig.trait([B, B2, C2, C], { ferme: true, remplir: "#c7d2fe", epaisseur: 2.4 })
  fig.trait([D, plus(D, d), A2], { couleur: COULEUR.aide, epaisseur: 1.6, pointilles: true })
  fig.trait([plus(D, d), C2], { couleur: COULEUR.aide, epaisseur: 1.6, pointilles: true })
  fig.trait([B, B2], { couleur: COULEUR.hyp, epaisseur: 3.4 })
  fig.texte(plus(B2, [12, 8]), fuyante, { nx: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.texte([l / 2 + 12, 60 + h * 0.3], ["face de devant", "en vraie forme"], { taille: 14 })
  fig.legende(legende)
  return fig.svg()
}

/** La coupe d'un tube : la vue en bout avec le plan A-A, puis la coupe hachurée. */
function coupeTube() {
  const fig = new Figure()
  cercle(fig, [60, 80], 50, { remplir: "#e5e7eb", epaisseur: 2.4 })
  cercle(fig, [60, 80], 32, { remplir: "#ffffff", epaisseur: 2.4 })
  fig.trait([[-10, 80], [130, 80]], { couleur: "#b91c1c", epaisseur: 1.6, pointilles: true })
  fig.texte([-14, 80], "A", { nx: -1, taille: 16, gras: true, couleur: "#b91c1c" })
  fig.texte([134, 80], "A", { nx: 1, taille: 16, gras: true, couleur: "#b91c1c" })
  fig.texte([60, 140], "vue en bout", { ny: 1, taille: 14, gras: true })
  // La coupe A-A : deux bandes hachurées (la paroi), le vide au milieu.
  hachures(fig, [190, 30, 370, 48])
  hachures(fig, [190, 112, 370, 130])
  fig.trait([[190, 48], [190, 112]], { couleur: COULEUR.aide, epaisseur: 1.2 })
  fig.trait([[370, 48], [370, 112]], { couleur: COULEUR.aide, epaisseur: 1.2 })
  fig.texte([280, 80], "vide", { taille: 14, couleur: COULEUR.aide })
  fig.texte([280, 140], "coupe A-A", { ny: 1, taille: 14, gras: true })
  fig.legende("La matière coupée est hachurée ; le vide ne l'est pas.")
  return fig.svg()
}

// ---------------------------------------------------------------- situations (29 déc.)

/** La conservation de la masse : une balance en équilibre, les réactifs d'un côté, le produit de l'autre. */
function balance({ gauche, droite }) {
  const fig = new Figure()
  fig.trait([[60, 90], [340, 90]], { epaisseur: 4 })
  fig.trait([[200, 90], [175, 180], [225, 180]], { ferme: true, remplir: "#e2e8f0", epaisseur: 2.2 })
  for (const [x, lignes, couleur] of [[60, gauche, COULEUR.opp], [340, droite, COULEUR.hyp]]) {
    fig.trait([[x, 90], [x - 62, 140]], { couleur: COULEUR.aide, epaisseur: 1.4 })
    fig.trait([[x, 90], [x + 62, 140]], { couleur: COULEUR.aide, epaisseur: 1.4 })
    fig.trait([[x - 68, 140], [x + 68, 140]], { epaisseur: 3.4 })
    fig.texte([x, 148], lignes, { ny: 1, taille: 15, gras: true, couleur })
  }
  fig.texte([60, 68], "réactifs", { ny: -1, taille: 14, couleur: COULEUR.opp })
  fig.texte([340, 68], "produit", { ny: -1, taille: 14, couleur: COULEUR.hyp })
  fig.legende("La masse se conserve : la balance reste en équilibre.")
  return fig.svg()
}

/** Un trajet à vitesse constante : le mobile au départ, la distance cherchée. */
function trajet({ mobile, vitesse, duree }) {
  const fig = new Figure()
  fig.trait([[0, 100], [380, 100]], { epaisseur: 2.6 })
  if (mobile === "cycliste") {
    for (const x of [20, 76]) cercle(fig, [x, 82], 17, { epaisseur: 2.4 })
    fig.trait([[20, 82], [40, 56], [66, 56], [48, 82], [20, 82]], { couleur: COULEUR.opp, epaisseur: 2.6 })
    fig.trait([[76, 82], [64, 50]], { couleur: COULEUR.opp, epaisseur: 2.6 })
    cercle(fig, [56, 24], 9, { remplir: COULEUR.trait, couleur: COULEUR.trait })
    fig.trait([[40, 56], [54, 36], [66, 52]], { epaisseur: 3 })
  } else {
    rect(fig, 20, 62, 56, 38, { remplir: "#cbd5e1", epaisseur: 2.2 })
  }
  fleche(fig, [110, 68], [190, 68], { couleur: COULEUR.adj, epaisseur: 3 })
  fig.texte([150, 60], vitesse, { ny: -1, taille: 16, gras: true, couleur: COULEUR.adj })
  fig.trait([[360, 40], [360, 100]], { couleur: COULEUR.aide, epaisseur: 1.6, pointilles: true })
  fleche(fig, [48, 122], [360, 122], { double: true, couleur: COULEUR.hyp, epaisseur: 2.4 })
  fig.texte([204, 130], "d = ?", { ny: 1, taille: 17, gras: true, couleur: COULEUR.hyp })
  fig.legende(`Durée du trajet : ${duree}`)
  return fig.svg()
}

/** La maison : le compteur, les deux fils, et les appareils branchés en dérivation. */
function compteur({ appareils = [], legende }) {
  const fig = new Figure()
  const fin = appareils.length ? 110 + appareils.length * 105 : 300
  rect(fig, 0, 20, 70, 140, { remplir: "#f1f5f9", epaisseur: 2.4 })
  fig.texte([35, 90], ["compteur", "5 A"], { taille: 14, gras: true })
  fig.trait([[70, 40], [fin, 40]], { couleur: "#b91c1c", epaisseur: 2.6 })
  fig.trait([[70, 140], [fin, 140]], { couleur: COULEUR.opp, epaisseur: 2.6 })
  fig.texte([78, 30], "phase", { nx: 1, ny: -1, taille: 13, gras: true, couleur: "#b91c1c" })
  fig.texte([78, 148], "neutre", { nx: 1, ny: 1, taille: 13, gras: true, couleur: COULEUR.opp })
  appareils.forEach(([nom, puissance], i) => {
    const x = 160 + i * 105
    fig.trait([[x, 40], [x, 140]], { epaisseur: 2 })
    fig.disque([x, 40], 3.5)
    fig.disque([x, 140], 3.5)
    rect(fig, x - 46, 66, 92, 48, { remplir: "#fef9c3", epaisseur: 2 })
    fig.texte([x, 90], [nom, puissance], { taille: 13, gras: true })
  })
  if (!appareils.length) {
    fleche(fig, [160, 40], [220, 40], { couleur: COULEUR.adj, epaisseur: 3 })
    fig.texte([200, 30], "I = 5 A au plus", { ny: -1, taille: 14, gras: true, couleur: COULEUR.adj })
    fleche(fig, [230, 46], [230, 134], { double: true, couleur: COULEUR.hyp, epaisseur: 2.2 })
    fig.texte([238, 90], "U = 220 V", { nx: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
  }
  fig.legende(legende)
  return fig.svg()
}

/** Le court-circuit : la phase touche le neutre, le fusible fond. */
function courtCircuit() {
  const fig = new Figure()
  fig.trait([[0, 40], [60, 40]], { couleur: "#b91c1c", epaisseur: 2.6 })
  rect(fig, 60, 26, 80, 28, { remplir: "#ffffff", epaisseur: 2.2 })
  fig.trait([[60, 40], [92, 40], [96, 33]], { epaisseur: 1.8 })
  fig.trait([[140, 40], [108, 40], [104, 47]], { epaisseur: 1.8 })
  fig.texte([100, 20], "fusible fondu", { ny: -1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.trait([[140, 40], [320, 40]], { couleur: "#b91c1c", epaisseur: 2.6 })
  fig.trait([[0, 150], [320, 150]], { couleur: COULEUR.opp, epaisseur: 2.6 })
  fig.trait([[230, 40], [230, 150]], { couleur: COULEUR.adj, epaisseur: 4 })
  fig.disque([230, 40], 4.5)
  fig.disque([230, 150], 4.5)
  fig.texte([240, 95], ["la phase touche", "le neutre"], { nx: 1, taille: 14, gras: true, couleur: COULEUR.adj })
  fig.texte([0, 30], "phase", { ny: -1, taille: 13, gras: true, couleur: "#b91c1c" })
  fig.texte([0, 158], "neutre", { ny: 1, taille: 13, gras: true, couleur: COULEUR.opp })
  fig.legende("Courant trop fort : le fusible fond et ouvre le circuit.")
  return fig.svg()
}

/** Le tournevis testeur posé sur la phase (témoin allumé) puis sur le neutre (éteint). */
function testeur() {
  const fig = new Figure()
  for (const [x, fil, couleur, allume] of [[60, "phase", "#b91c1c", true], [240, "neutre", COULEUR.opp, false]]) {
    rect(fig, x - 16, 20, 32, 100, { remplir: "#e0f2fe", couleur: VERRE, epaisseur: 2.2 })
    cercle(fig, [x, 68], 10, { remplir: allume ? "#f59e0b" : "#d1d5db", couleur: allume ? "#b45309" : "#6b7280", epaisseur: 2 })
    if (allume) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1.4, 0], [1.4, 0]]) {
      fig.trait([[x + dx * 18, 68 + dy * 16], [x + dx * 28, 68 + dy * 26]], { couleur: "#f59e0b", epaisseur: 2.4 })
    }
    rect(fig, x - 4, 120, 8, 62, { remplir: "#94a3b8", couleur: "#475569", epaisseur: 1.4 })
    fig.trait([[x - 62, 186], [x + 62, 186]], { couleur, epaisseur: 6 })
    fig.texte([x, 196], fil, { ny: 1, taille: 15, gras: true, couleur })
    fig.texte([x, 12], allume ? "témoin allumé" : "témoin éteint", { ny: -1, taille: 14, gras: true })
  }
  fig.legende("Le témoin s'allume sur la phase seulement.")
  return fig.svg()
}

/** Le seau suspendu : son centre de gravité, la force cherchée. */
function seau() {
  const fig = new Figure()
  fig.trait([[50, 70], [65, 170], [145, 170], [160, 70]], { ferme: true, remplir: EAU, epaisseur: 2.6 })
  fig.trait([[50, 70], [75, 30], [105, 18], [135, 30], [160, 70]], { epaisseur: 2.2 })
  const G = [105, 122]
  fig.disque(G, 4.5)
  fig.texte(plus(G, [-10, -4]), "G", { nx: -1, ny: -1, taille: 20, police: SERIF, italique: true, gras: true })
  fleche(fig, G, [105, 240], { couleur: COULEUR.hyp, epaisseur: 3.2, pointe: 13 })
  fig.texte([115, 214], "P = ?", { nx: 1, taille: 16, gras: true, couleur: COULEUR.hyp })
  fig.texte([172, 110], ["m = 10 kg", "g = 10 N/kg"], { nx: 1, taille: 15, gras: true })
  return fig.svg()
}

/** Le même cylindre, piston en bas (volume V) puis en haut (volume v). */
function volumesCylindre() {
  const fig = new Figure()
  for (const [x, yp, titre, volume] of [[0, 170, "piston au PMB", "V = 600 cm³"], [190, 60, "piston au PMH", "v = 75 cm³"]]) {
    rect(fig, x + 3, 21, 104, yp - 21, { remplir: "#fde68a", couleur: "none", epaisseur: 0.1 })
    fig.trait([[x, 210], [x, 20], [x + 110, 20], [x + 110, 210]], { epaisseur: 2.6 })
    rect(fig, x + 4, yp, 102, 28, { remplir: "#94a3b8", couleur: "#475569", epaisseur: 1.6 })
    fig.texte([x + 55, (20 + yp) / 2], volume, { taille: 14, gras: true })
    fig.texte([x + 55, 218], titre, { ny: 1, taille: 14, gras: true })
  }
  fig.legende("En jaune : le volume au-dessus du piston.")
  return fig.svg()
}

/** Deux roues qui s'engrènent, avec leur nombre de dents. */
function paireEngrenages() {
  const fig = new Figure()
  roueDentee(fig, [100, 110], 40, 90, COULEUR.opp, "#dbe6fb")
  roueDentee(fig, [236, 110], 20, 45, COULEUR.adj, "#fdebd0")
  fig.texte([100, 210], ["roue menante", "40 dents"], { ny: 1, taille: 15, gras: true, couleur: COULEUR.opp })
  fig.texte([250, 210], ["roue menée", "20 dents"], { ny: 1, taille: 15, gras: true, couleur: COULEUR.adj })
  return fig.svg()
}

/** Un palan à six brins : on compte les brins qui portent la charge. */
function palan() {
  const fig = new Figure()
  fig.trait([[20, 0], [250, 0]], { epaisseur: 3 })
  hachures(fig, [20, -14, 250, 0])
  fig.trait([[120, 0], [120, 20]], { epaisseur: 3 })
  rect(fig, 40, 20, 160, 30, { remplir: "#e2e8f0", epaisseur: 2.4 })
  fig.texte([120, 35], "moufle fixe", { taille: 13, gras: true })
  for (let i = 0; i < 6; i++) {
    const x = 55 + i * 26
    fig.trait([[x, 50], [x, 200]], { couleur: COULEUR.opp, epaisseur: 2.4 })
    fig.texte([x + 8, 125], String(i + 1), { taille: 14, gras: true, couleur: COULEUR.opp })
  }
  rect(fig, 40, 200, 160, 30, { remplir: "#e2e8f0", epaisseur: 2.4 })
  fig.texte([120, 215], "moufle mobile", { taille: 13, gras: true })
  fig.trait([[120, 230], [120, 248]], { epaisseur: 3 })
  rect(fig, 85, 248, 70, 40, { remplir: "#d6d3d1", couleur: "#57534e", epaisseur: 2 })
  fig.texte([120, 268], "seau", { taille: 14, gras: true })
  fleche(fig, [120, 288], [120, 330], { couleur: COULEUR.adj, epaisseur: 3 })
  fig.texte([130, 316], "P = 100 N", { nx: 1, taille: 15, gras: true, couleur: COULEUR.adj })
  fig.trait([[200, 35], [240, 35], [240, 150]], { couleur: COULEUR.opp, epaisseur: 2.4 })
  fleche(fig, [240, 150], [240, 200], { couleur: COULEUR.hyp, epaisseur: 3.2, pointe: 12 })
  fig.texte([250, 180], "F = ?", { nx: 1, taille: 16, gras: true, couleur: COULEUR.hyp })
  fig.legende("Six brins portent la moufle mobile et le seau.")
  return fig.svg()
}

// ---------------------------------------------------------------- les fiches
const FIGURES = {
  "pct-bepc-equilibrer-exemple": tableau({
    lignes: [["Atomes", "À gauche", "À droite"], ["Al", "2", "2"], ["Cl", "3 × 2 = 6", "2 × 3 = 6"]],
    surligneLigne: -1, legende: "2 Al + 3 Cl₂ → 2 AlCl₃ : autant d'atomes de chaque côté.",
  }),
  "pct-bepc-mise-en-solution-exemple": dissolution(),
  "pct-bepc-electrolyse-exemple": electrolyse(),
  "pct-bepc-test-ion-exemple": testIon({ reactif: "nitrate d'argent", precipite: ["précipité blanc", "(noircit à la lumière)"], solution: ["solution", "à tester"] }),
  "pct-bepc-ph-exemple": echellePH({ marques: [{ ph: 3, texte: "pH 3" }, { ph: 7.5, texte: "pH 7,5" }] }),
  "pct-bepc-indicateur-exemple": couleursBBT(),
  "pct-bepc-atome-exemple": atome(),
  "pct-bepc-element-exemple": caseElement(),
  "pct-bepc-raffinage-exemple": colonne(),
  "pct-bepc-vitesses-exemple": repereGraphique({
    x: [0, 30], y: [0, 6], kx: 11, ky: 34, pasX: 5, pasY: 1, titres: { x: "t (s)", y: "v (m/s)" },
    elements: [
      { courbe: [[0, 0], [10, 5], [30, 5]] },
      { texte: "accéléré", en: [6.5, 2.2], place: [1, 0], couleur: COULEUR.adj },
      { texte: "uniforme", en: [20, 5], place: [0, -1], couleur: COULEUR.opp },
    ],
  }),
  "pct-bepc-poids-exemple": poids(),
  "pct-bepc-archimede-exemple": eprouvettes({ avant: 50, apres: 80, max: 100, pas: 10 }),
  "pct-bepc-archimede-exercice": eprouvettes({ avant: 25, apres: 30, max: 40, pas: 5, avecVolume: false }),
  "pct-bepc-pression-exemple": recipient({ h: "0,5 m" }),
  "pct-bepc-pression-exercice": recipient({ h: "18 cm" }),
  "pct-bepc-force-exemple": forceEchelle(),
  "pct-bepc-tension-max-exemple": sinusoide({ maxTexte: "Umax = 310 V", effTexte: "U = 220 V (efficace)", legende: "Umax = U × √2" }),
  "pct-bepc-oscillogramme-exemple": oscillogramme({ amplitude: 3, periode: 2, reglages: "Réglages : 2 V/div et 5 ms/div" }),
  "pct-bepc-oscillogramme-exercice": oscillogramme({ amplitude: 2, periode: 4, reglages: "Réglages : 5 V/div et 5 ms/div" }),
  "pct-bepc-periode-exemple": sinusoide({ periodeTexte: "une période T", legende: "f = 50 Hz : 50 périodes par seconde, T = 1 / f" }),
  "pct-bepc-plaque-exemple": plaque(),
  "pct-bepc-production-exemple": blocs({
    parLigne: 3, largeur: 160, etapes: [
      { titre: "Centrale", texte: ["hydroélectrique", "(barrage d'Edéa)"], couleur: COULEUR.hyp },
      { titre: "Transformateur", texte: "élève la tension" },
      { titre: "Lignes", texte: "haute tension" },
      { titre: "Transformateur", texte: "abaisse la tension" },
      { titre: "Maisons", texte: "basse tension", couleur: COULEUR.opp },
    ],
  }),
  "pct-bepc-va-et-vient-exemple": vaEtVient(),
  "pct-bepc-chaine-exemple": blocs({
    etapes: [
      { titre: "Capteur", texte: "l'antenne", couleur: COULEUR.opp },
      { titre: "Amplificateur", texte: "renforce le signal" },
      { titre: "Actionneur", texte: "le haut-parleur", couleur: COULEUR.adj },
    ],
    legende: "Une alimentation fournit l'énergie à la chaîne.",
  }),
  "pct-bepc-adaptateur-exemple": blocs({
    parLigne: 3, largeur: 160, etapes: [
      { titre: "Secteur", texte: "220 V alternatif" },
      { titre: "Transformateur", texte: "abaisse la tension", couleur: COULEUR.opp },
      { titre: "Redresseur", texte: ["alternatif →", "continu"], couleur: COULEUR.opp },
      { titre: "Filtrage", texte: "stabilise" },
      { titre: "Sortie", texte: "3 V continu", couleur: COULEUR.hyp },
    ],
  }),
  "pct-bepc-moteur-cc-exemple": moteurCC(),
  "pct-bepc-quatre-temps-exemple": quatreTemps(),
  "pct-bepc-pieces-moteur-exemple": piecesMoteur(),
  "pct-bepc-cylindree-exemple": cylindree(),
  "pct-bepc-poulies-exemple": poulies(),
  "pct-bepc-engrenage-exemple": engrenages(),
  "pct-bepc-module-exemple": module(),
  "pct-bepc-treuil-exemple": treuil(),
  "pct-bepc-vues-exemple": vues(),
  "pct-bepc-cavaliere-exemple": cavaliere(),
  "pct-bepc-coupe-exemple": coupeTube(),
  "pct-bepc-conservation-exemple": balance({ gauche: ["fer : 84 g", "+ soufre : ? g"], droite: ["sulfure de fer :", "132 g"] }),
  "pct-bepc-conservation-exercice": balance({ gauche: ["dihydrogène : 4 g", "+ dioxygène : 32 g"], droite: ["eau : ? g"] }),
  "pct-bepc-distance-exemple": trajet({ mobile: "cycliste", vitesse: "v = 45 km/h", duree: "t = 12 min" }),
  "pct-bepc-distance-exercice": trajet({ mobile: "corps", vitesse: "v = 4 m/s", duree: "t = 5 s" }),
  "pct-bepc-puissance-exemple": compteur({ legende: "Le compteur fixe la puissance disponible." }),
  "pct-bepc-puissance-exercice": compteur({
    appareils: [["fer", "1000 W"], ["téléviseur", "80 W"], ["frigo", "200 W"]], legende: "Puissance disponible : 1100 W.",
  }),
  "pct-bepc-court-circuit-exemple": courtCircuit(),
  "pct-bepc-testeur-exemple": testeur(),
  "pct-bepc-vitesses-exercice": repereGraphique({
    x: [0, 2], y: [0, 20], kx: 140, ky: 11, pasX: 1, pasY: 5, titres: { x: "t (min)", y: "v (km/h)" },
    elements: [{ courbe: [[0, 20], [2, 0]] }],
  }),
  "pct-bepc-poids-exercice": seau(),
  "pct-bepc-cylindree-exercice": volumesCylindre(),
  "pct-bepc-poulies-exercice": poulies({
    r1: 45, r2: 60, entree: ["entrée", "120 tr/min"], sortie: ["sortie", "N = ?"], legende: "Rapport de transmission : k = 0,75",
  }),
  "pct-bepc-engrenage-exercice": paireEngrenages(),
  "pct-bepc-palan-exercice": palan(),
  "pct-bepc-cavaliere-exercice": cavaliere({
    fuyante: ["fuyante = ?", "(épaisseur 40 mm)"], legende: "Rapport 0,5 ; échelle 1:1.",
  }),
}

mkdirSync(DOSSIER, { recursive: true })
ecrireFigures(FIGURES, DOSSIER)
