// Les figures des Fiches EduKora de chimie du Probatoire C, D et E : molécules numérotées, montages (pile, dosage,
// préparation de l'acétylène), verrerie, échelle des potentiels, tableaux et chaînes. Un SVG autonome par figure,
// écrit dans backend/memos/donnees/figures/ ; le JSON de la matière (chimie_probatoire_cde.json) les nomme.
//
//   node scripts/fiches/figures-chimie-probatoire-cde.mjs                      écrit les figures
//   node scripts/fiches/figures-chimie-probatoire-cde.mjs --apercu <page.html> écrit aussi une page d'aperçu
//
// Sans figure : les fiches de calcul et d'équations (formule brute par le calcul, masse avec rendement, degré de
// polymérisation, combustion, nombres d'oxydation, demi-équations, métal et acide, formule d'un mélange d'engrais).
// Une figure qui donnerait la réponse de l'exercice ne va qu'à l'exemple.
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  COULEUR, Figure, SANS, blocs, camembert, cercle, ecrireFigures, fleche, fois, plus, sous, tableau, unite,
} from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const ROUGE = "#b91c1c"
const BLEU_SOL = "#bfdbfe", VIOLET = "#c084fc", CUIVRE = "#c2410c", GRIS = "#9ca3af"

// ---------------------------------------------------------------- outils

const largeurTexte = (t, taille) => [...t].length * taille * 0.56

/** Une légende reliée par un trait fin au point qu'elle nomme ; lignes multiples possibles. */
function renvoi(fig, de, vers, lignes, { couleur = COULEUR.trait, gras = true } = {}) {
  fig.trait([de, vers], { couleur: COULEUR.aide, epaisseur: 1.2 })
  const nx = vers[0] >= de[0] ? 1 : -1
  lignes = [].concat(lignes)
  lignes.forEach((l, i) => fig.texte(plus(vers, [nx * 5, i * 17]), l, { nx, taille: 15, gras: gras && i === 0, couleur: i ? COULEUR.trait : couleur }))
}

/**
 * Une formule développée : des atomes (ou groupes) posés sur une grille (k pixels par unité, y vers le bas), reliés
 * par des liaisons simples, doubles ou triples. atomes : { id: [x, y, texte, { couleur, num }] } ; liaisons :
 * [[a, b, ordre, couleur]] ; textes : [{ en, texte, couleur, place }] ; fleches : [[de, vers, couleur]].
 */
function molecule({ atomes, liaisons, k = 64, textes = [], fleches = [], numHaut = false, legende }, fig = new Figure(), decalage = [0, 0]) {
  const p = ([x, y]) => [decalage[0] + x * k, decalage[1] + y * k]
  const taille = 19
  const bord = (id, d) => {
    const [, , t] = atomes[id]
    const w = largeurTexte(t, taille) / 2 + 4, h = taille / 2 + 3
    return Math.min(w / Math.max(Math.abs(d[0]), 1e-9), h / Math.max(Math.abs(d[1]), 1e-9))
  }
  for (const [a, b, ordre = 1, couleur = COULEUR.trait] of liaisons) {
    const [A, B] = [p(atomes[a]), p(atomes[b])]
    const d = unite(sous(B, A)), n = [-d[1], d[0]]
    const [A2, B2] = [plus(A, fois(d, bord(a, d))), plus(B, fois(d, -bord(b, fois(d, -1)))) ]
    const decal = ordre === 1 ? [0] : ordre === 2 ? [-3.5, 3.5] : [-5.5, 0, 5.5]
    for (const s of decal) fig.trait([plus(A2, fois(n, s)), plus(B2, fois(n, s))], { couleur, epaisseur: 2.2 })
  }
  for (const [id, [x, y, t, o = {}]] of Object.entries(atomes)) {
    fig.texte(p([x, y]), t, { taille, gras: true, couleur: o.couleur ?? COULEUR.trait })
    if (o.num !== undefined) fig.texte(plus(p([x, y]), [0, numHaut ? -18 : 18]), String(o.num), { ny: numHaut ? -1 : 1, taille: 14, gras: true, couleur: COULEUR.adj })
  }
  for (const t of textes) {
    const [nx, ny] = t.place ?? [0, 0]
    fig.texte(p(t.en), t.texte, { nx, ny, taille: t.taille ?? 15, gras: t.gras ?? true, couleur: t.couleur ?? COULEUR.trait })
  }
  for (const [de, vers, couleur = COULEUR.trait] of fleches) fleche(fig, p(de), p(vers), { couleur, epaisseur: 2, pointe: 9 })
  if (legende) fig.legende(legende)
  return fig
}

/** Un erlenmeyer posé en (x, y) (milieu du fond), rempli jusqu'à la hauteur niveau. */
function erlenmeyer(fig, [x, y], { h = 120, liquide, niveau = 45, bas = 50 } = {}) {
  const col = 12, cone = h - 38
  if (liquide) {
    const hw = bas - ((bas - col) * niveau) / cone
    fig.trait([[x - bas, y], [x + bas, y], [x + hw, y - niveau], [x - hw, y - niveau]], { ferme: true, remplir: liquide, couleur: liquide, epaisseur: 1 })
  }
  fig.trait([[x - col, y - h], [x - col, y - cone], [x - bas, y], [x + bas, y], [x + col, y - cone], [x + col, y - h]], { epaisseur: 2.2 })
}

/** Un bécher posé en (x, y) (milieu du fond). */
function becher(fig, [x, y], { l = 90, h = 110, liquide, niveau = 70 } = {}) {
  if (liquide) fig.trait([[x - l / 2, y], [x + l / 2, y], [x + l / 2, y - niveau], [x - l / 2, y - niveau]], { ferme: true, remplir: liquide, couleur: liquide, epaisseur: 1 })
  fig.trait([[x - l / 2 - 6, y - h - 4], [x - l / 2, y - h], [x - l / 2, y], [x + l / 2, y], [x + l / 2, y - h]], { epaisseur: 2.2 })
}

/** Une burette : tube gradué de yHaut à yHaut + h, robinet et pointe en bas ; liquide de yHaut + plein à la fin. */
function burette(fig, [x, yHaut], { h = 200, liquide, plein = 30 } = {}) {
  if (liquide) fig.trait([[x - 6, yHaut + plein], [x + 6, yHaut + plein], [x + 6, yHaut + h], [x - 6, yHaut + h]], { ferme: true, remplir: liquide, couleur: liquide, epaisseur: 1 })
  fig.trait([[x - 7, yHaut], [x - 7, yHaut + h], [x - 3, yHaut + h + 26]], { epaisseur: 2 })
  fig.trait([[x + 7, yHaut], [x + 7, yHaut + h], [x + 3, yHaut + h + 26]], { epaisseur: 2 })
  for (let g = 16; g < h; g += 16) fig.trait([[x - 7, yHaut + g], [x - 1, yHaut + g]], { epaisseur: 1, couleur: COULEUR.aide })
  fig.trait([[x - 16, yHaut + h + 8], [x + 16, yHaut + h + 8]], { epaisseur: 4 })
}

// ---------------------------------------------------------------- montages

/** Un clou de fer dans une solution d'ions cuivre : il se couvre de cuivre. */
function clou({ textes, legende }) {
  const fig = new Figure()
  becher(fig, [0, 0], { l: 150, h: 150, liquide: BLEU_SOL, niveau: 105 })
  fig.trait([[-16, -205], [16, -205], [16, -196], [-16, -196]], { ferme: true, remplir: GRIS, couleur: COULEUR.trait, epaisseur: 1.5 })
  fig.trait([[-7, -196], [7, -196], [7, -40], [0, -22], [-7, -40]], { ferme: true, remplir: GRIS, couleur: COULEUR.trait, epaisseur: 1.5 })
  fig.trait([[-7, -105], [7, -105], [7, -40], [0, -22], [-7, -40]], { ferme: true, remplir: CUIVRE, couleur: CUIVRE, epaisseur: 1.5 })
  renvoi(fig, [10, -170], [90, -190], textes.clou)
  renvoi(fig, [8, -70], [100, -60], textes.depot, { couleur: CUIVRE })
  renvoi(fig, [-50, -40], [-110, -130], textes.solution, { couleur: COULEUR.opp })
  fig.legende(legende)
  return fig.svg()
}

/** Une pile : deux béchers, deux lames, le pont salin, le circuit avec le sens des électrons et du courant. */
function pile({ gauche, droite, reactions, legende }) {
  const fig = new Figure()
  const demi = (cx, m) => {
    becher(fig, [cx, 220], { l: 120, h: 130, liquide: m.solution, niveau: 95 })
    fig.trait([[cx - 10, 60], [cx + 10, 60], [cx + 10, 200], [cx - 10, 200]], { ferme: true, remplir: m.couleur, couleur: COULEUR.trait, epaisseur: 1.5 })
    fig.texte([cx, 238], m.ion, { ny: 1, taille: 16, gras: true, couleur: COULEUR.opp })
  }
  demi(60, gauche)
  demi(300, droite)
  // Le pont salin : un tube en U renversé qui plonge dans les deux solutions.
  for (const [w, c] of [[16, COULEUR.trait], [12, "#fef3c7"]]) fig.trait([[105, 190], [105, 95], [255, 95], [255, 190]], { couleur: c, epaisseur: w })
  fig.texte([180, 112], "pont salin", { ny: 1, taille: 14, couleur: COULEUR.aide })
  // Le circuit : du haut d'une lame à l'autre, avec un résistor.
  fig.trait([[60, 60], [60, 20], [150, 20]], { epaisseur: 2 })
  fig.trait([[210, 20], [300, 20], [300, 60]], { epaisseur: 2 })
  fig.trait([[150, 10], [210, 10], [210, 30], [150, 30]], { ferme: true, remplir: "#ffffff", epaisseur: 2 })
  fleche(fig, [80, 4], [140, 4], { couleur: COULEUR.opp, epaisseur: 2.2, pointe: 9 })
  fig.texte([110, 0], "e⁻", { ny: -1, taille: 17, gras: true, couleur: COULEUR.opp })
  fleche(fig, [285, 36], [225, 36], { couleur: ROUGE, epaisseur: 2.2, pointe: 9 })
  fig.texte([255, 42], "courant", { ny: 1, taille: 14, gras: true, couleur: ROUGE })
  fig.texte([48, 56], gauche.nom, { nx: -1, ny: -1, taille: 17, gras: true })
  fig.texte([312, 56], droite.nom, { nx: 1, ny: -1, taille: 17, gras: true })
  if (reactions) reactions.forEach((t, i) => fig.texte([i ? 300 : 60, 262], [].concat(t), { ny: 1, taille: 14, couleur: i ? COULEUR.hyp : COULEUR.adj }))
  fig.legende(legende)
  return fig.svg()
}

/** L'échelle des potentiels : un axe vertical, les couples à leur E°, et la f.é.m. entre deux couples. */
function echelle({ couples, min, max, k = 90, zero = true, crochet, legende }) {
  const fig = new Figure()
  const y = (E) => -(E - min) * k
  fig.trait([[0, y(min) + 14], [0, y(max) - 30]], { couleur: COULEUR.aide, epaisseur: 2 })
  fleche(fig, [0, y(max) - 20], [0, y(max) - 34], { couleur: COULEUR.aide, epaisseur: 2, pointe: 10 })
  fig.texte([0, y(max) - 40], "E° (V)", { ny: -1, taille: 14, couleur: COULEUR.aide })
  if (zero) {
    fig.trait([[-6, y(0)], [6, y(0)]], { couleur: COULEUR.aide, epaisseur: 1.5 })
    fig.texte([-10, y(0)], "0", { nx: -1, taille: 14, couleur: COULEUR.aide })
  }
  for (const c of couples) {
    const yy = y(c.E), couleur = c.couleur ?? COULEUR.trait
    fig.trait([[-9, yy], [9, yy]], { couleur, epaisseur: 2.4 })
    fig.texte([-16, yy], c.ox, { nx: -1, taille: 17, gras: true, couleur })
    fig.texte([16, yy], c.red, { nx: 1, taille: 17, gras: true, couleur })
    fig.texte([60, yy], c.valeur, { nx: 1, taille: 15, couleur: c.valeur === "?" ? ROUGE : COULEUR.aide, gras: c.valeur === "?" })
  }
  if (crochet) {
    // La flèche de la f.é.m. passe à droite des valeurs écrites.
    const xc = 60 + Math.max(...couples.map((c) => largeurTexte(c.valeur, 15))) + 30
    const [y1, y2] = [y(crochet.de), y(crochet.a)]
    for (const yy of [y1, y2]) fig.trait([[xc - 10, yy], [xc + 10, yy]], { couleur: COULEUR.hyp, epaisseur: 1.6 })
    fleche(fig, [xc, y1 - 2], [xc, y2 + 2], { couleur: COULEUR.hyp, epaisseur: 2.2, double: true, pointe: 9 })
    fig.texte([xc + 12, (y1 + y2) / 2], [].concat(crochet.texte), { nx: 1, taille: 16, gras: true, couleur: COULEUR.hyp })
  }
  fig.legende(legende)
  return fig.svg()
}

/** Le montage d'un dosage : support, burette (solution titrante), erlenmeyer (solution à doser), agitateur. */
function montageDosage({ burettes, erlen, legende }) {
  const fig = new Figure()
  fig.trait([[-120, 334], [70, 334], [70, 344], [-120, 344]], { ferme: true, remplir: "#e5e7eb", couleur: COULEUR.trait, epaisseur: 1.5 })
  fig.trait([[-100, 334], [-100, 0]], { epaisseur: 4, couleur: "#4b5563" })
  fig.trait([[-100, 50], [-8, 50]], { epaisseur: 3, couleur: "#4b5563" })
  burette(fig, [0, 0], { h: 200, liquide: VIOLET, plein: 34 })
  fig.trait([[-62, 306], [62, 306], [62, 332], [-62, 332]], { ferme: true, remplir: "#f3f4f6", couleur: COULEUR.trait, epaisseur: 1.5 })
  erlenmeyer(fig, [0, 304], { h: 110, liquide: "#fef3c7", niveau: 36 })
  fig.trait([[-12, 298], [12, 298]], { epaisseur: 4, couleur: COULEUR.aide })
  renvoi(fig, [8, 110], [60, 100], burettes, { couleur: "#7e22ce" })
  renvoi(fig, [30, 285], [80, 250], erlen, { couleur: "#a16207" })
  renvoi(fig, [62, 320], [90, 320], "agitateur magnétique", { gras: false })
  fig.texte([-104, 150], "support", { nx: -1, taille: 14, couleur: COULEUR.aide })
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- les fiches
const FIGURES = {
  // Chimie organique
  "chimie-probatoire-nom-hydrocarbure-exemple": molecule({
    k: 70, numHaut: true,
    atomes: {
      a: [0, 0, "CH₃", { num: 5, couleur: COULEUR.hyp }], b: [1.3, 0, "CH₂", { num: 4, couleur: COULEUR.hyp }],
      c: [2.6, 0, "CH", { num: 3, couleur: COULEUR.hyp }], d: [3.9, 0, "C", { num: 2, couleur: COULEUR.hyp }],
      e: [5.2, 0, "CH", { num: 1, couleur: COULEUR.hyp }],
      f: [2.6, 1.1, "CH₂", { couleur: COULEUR.adj }], g: [2.6, 2.2, "CH₃", { couleur: COULEUR.adj }],
    },
    liaisons: [["a", "b"], ["b", "c"], ["c", "d"], ["d", "e", 3], ["c", "f", 1, COULEUR.adj], ["f", "g", 1, COULEUR.adj]],
    textes: [{ en: [3.05, 1.65], texte: "éthyle", couleur: COULEUR.adj, place: [1, 0] }],
    legende: ["En vert, la chaîne de 5 carbones avec la triple liaison,", "numérotée depuis elle : 3-éthylpent-1-yne"],
  }).svg(),
  "chimie-probatoire-semi-developpee-exemple": molecule({
    k: 70,
    atomes: {
      a: [0, 0, "CH₃", { num: 1 }], b: [1.3, 0, "C", { num: 2 }], c: [2.6, 0, "CH", { num: 3 }], d: [3.9, 0, "CH₃", { num: 4 }],
      m: [1.3, -1.1, "CH₃", { couleur: COULEUR.adj }],
    },
    liaisons: [["a", "b"], ["b", "c", 2], ["c", "d"], ["b", "m", 1, COULEUR.adj]],
    textes: [{ en: [1.75, -1.1], texte: "2-méthyl", couleur: COULEUR.adj, place: [1, 0] }, { en: [1.95, 0.55], texte: "but-2-ène", couleur: COULEUR.hyp, place: [0, 1] }],
    legende: ["« but » : 4 carbones ; « -2-ène » : double liaison qui part de C2 ;", "« 2-méthyl » : un CH₃ sur C2 ; chaque carbone a 4 liaisons"],
  }).svg(),
  "chimie-probatoire-formules-generales-exemple": tableau({
    lignes: [["Famille", "Formule", "Masse molaire"], ["Alcane", "CₙH₂ₙ₊₂", "14n + 2"], ["Alcène", "CₙH₂ₙ", "14n"], ["Alcyne", "CₙH₂ₙ₋₂", "14n − 2"]],
    enTete: true, surligneLigne: 1,
    legende: ["M = 12n + nombre de H : pour un alcane, 14n + 2 = 72 donne n = 5"],
  }),
  "chimie-probatoire-geometrie-exemple": (() => {
    const fig = new Figure()
    const a = 0.85
    molecule({
      k: 62,
      atomes: {
        c1: [0, 0, "C"], c2: [1.4, 0, "C"],
        h1: [-a * 0.87, -a * 0.5, "H"], h2: [-a * 0.87, a * 0.5, "H"], h3: [1.4 + a * 0.87, -a * 0.5, "H"], h4: [1.4 + a * 0.87, a * 0.5, "H"],
      },
      liaisons: [["c1", "c2", 2], ["c1", "h1"], ["c1", "h2"], ["c2", "h3"], ["c2", "h4"]],
      textes: [
        { en: [0.7, -0.32], texte: "134 pm", couleur: COULEUR.hyp, place: [0, -1] },
        { en: [-0.95, 0], texte: "120°", couleur: ROUGE, place: [-1, 0] },
        { en: [0.7, 1.05], texte: "Éthylène : plan", place: [0, 1], taille: 16 },
      ],
    }, fig, [0, 0])
    molecule({
      k: 62,
      atomes: { h1: [0, 0, "H"], c1: [1, 0, "C"], c2: [2.4, 0, "C"], h2: [3.4, 0, "H"] },
      liaisons: [["h1", "c1"], ["c1", "c2", 3], ["c2", "h2"]],
      textes: [
        { en: [1.7, -0.32], texte: "120 pm", couleur: COULEUR.hyp, place: [0, -1] },
        { en: [1.7, 0.55], texte: "Acétylène : linéaire, 180°", place: [0, 1], taille: 16 },
      ],
    }, fig, [-40, 170])
    const C = [330, 0], R = 52
    const sommets = Array.from({ length: 6 }, (_, i) => plus(C, [R * Math.cos((Math.PI / 3) * i + Math.PI / 6), R * Math.sin((Math.PI / 3) * i + Math.PI / 6)]))
    fig.trait(sommets, { ferme: true, epaisseur: 2.2 })
    cercle(fig, C, 30, { epaisseur: 1.8 })
    fig.texte(plus(C, [R + 8, -12]), "140 pm", { nx: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
    fig.texte(plus(C, [0, R + 16]), "Benzène : plan, hexagone", { ny: 1, taille: 16, gras: true })
    fig.legende(["Liaison double : 134 pm ; triple : 120 pm ;", "benzène : six liaisons identiques de 140 pm"])
    return fig.svg()
  })(),
  "chimie-probatoire-isomeres-exemple": (() => {
    const fig = new Figure()
    const ch = (xs, y, textes) => Object.fromEntries(xs.map((x, i) => [`a${i}`, [x, y, textes[i]]]))
    molecule({
      k: 58, atomes: ch([0, 1.3, 2.6, 3.9, 5.2], 0, ["CH₃", "CH₂", "CH₂", "CH₂", "CH₃"]),
      liaisons: [["a0", "a1"], ["a1", "a2"], ["a2", "a3"], ["a3", "a4"]],
      textes: [{ en: [5.75, 0], texte: "pentane", couleur: COULEUR.hyp, place: [1, 0] }],
    }, fig, [0, 0])
    molecule({
      k: 58, atomes: { ...ch([0, 1.3, 2.6, 3.9], 0, ["CH₃", "CH", "CH₂", "CH₃"]), m: [1.3, 1, "CH₃", { couleur: COULEUR.adj }] },
      liaisons: [["a0", "a1"], ["a1", "a2"], ["a2", "a3"], ["a1", "m", 1, COULEUR.adj]],
      textes: [{ en: [4.45, 0], texte: "2-méthylbutane", couleur: COULEUR.hyp, place: [1, 0] }],
    }, fig, [0, 100])
    molecule({
      k: 58, atomes: { ...ch([0, 1.3, 2.6], 0, ["CH₃", "C", "CH₃"]), m1: [1.3, -1, "CH₃", { couleur: COULEUR.adj }], m2: [1.3, 1, "CH₃", { couleur: COULEUR.adj }] },
      liaisons: [["a0", "a1"], ["a1", "a2"], ["a1", "m1", 1, COULEUR.adj], ["a1", "m2", 1, COULEUR.adj]],
      textes: [{ en: [3.15, 0], texte: "2,2-diméthylpropane", couleur: COULEUR.hyp, place: [1, 0] }],
    }, fig, [0, 265])
    fig.legende(["Trois isomères de C₅H₁₂ : la chaîne raccourcit d'un carbone à chaque fois"])
    return fig.svg()
  })(),
  "chimie-probatoire-z-e-exemple": (() => {
    const fig = new Figure()
    const but2ene = (haut, bas, nom, sens, dx) => molecule({
      k: 62,
      atomes: {
        c1: [0, 0, "C"], c2: [1.3, 0, "C"],
        g1: [-0.8, -0.6, "CH₃", { couleur: COULEUR.adj }], g2: [-0.65, 0.6, "H"],
        d1: [2.1, -0.6, haut, { couleur: haut === "CH₃" ? COULEUR.adj : COULEUR.trait }], d2: [1.95, 0.6, bas, { couleur: bas === "CH₃" ? COULEUR.adj : COULEUR.trait }],
      },
      liaisons: [["c1", "c2", 2], ["c1", "g1"], ["c1", "g2"], ["c2", "d1"], ["c2", "d2"]],
      textes: [{ en: [0.65, 1.2], texte: nom, couleur: COULEUR.hyp, place: [0, 1], taille: 17 }, { en: [0.65, 1.6], texte: sens, place: [0, 1], gras: false }],
    }, fig, [dx, 0])
    but2ene("CH₃", "H", "Z", "les CH₃ du même côté", 0)
    but2ene("H", "CH₃", "E", "de part et d'autre", 260)
    fig.legende(["But-2-ène : chaque carbone de la double liaison porte H et CH₃"])
    return fig.svg()
  })(),
  "chimie-probatoire-markovnikov-exemple": molecule({
    k: 76,
    atomes: { a: [0, 0, "CH₂"], b: [1.3, 0, "CH"], c: [2.6, 0, "CH₃"], h: [0, -1.25, "H", { couleur: COULEUR.hyp }], oh: [1.3, -1.25, "OH", { couleur: COULEUR.adj }] },
    liaisons: [["a", "b", 2], ["b", "c"]],
    fleches: [[[0, -1.02], [0, -0.32], COULEUR.hyp], [[1.3, -1.02], [1.3, -0.32], COULEUR.adj]],
    textes: [
      { en: [0, 0.45], texte: "2 H", place: [0, 1], couleur: COULEUR.hyp },
      { en: [1.3, 0.45], texte: "1 H", place: [0, 1], couleur: COULEUR.adj },
    ],
    legende: ["H va sur le carbone qui porte déjà le plus de H :", "majoritaire, CH₃–CH(OH)–CH₃ (propan-2-ol)"],
  }).svg(),
  "chimie-probatoire-tests-carbonyle-exemple": tableau({
    lignes: [
      ["Test", "Aldéhyde", "Cétone"],
      ["2,4-DNPH", "précipité jaune-orangé", "précipité jaune-orangé"],
      ["Réactif de Schiff", "rose", "rien"],
      ["Fehling, à chaud", "rouge brique", "rien"],
      ["Tollens, à chaud", "miroir d'argent", "rien"],
    ],
    enTete: true, surligneColonnes: [1],
    legende: ["L'éthanal, un aldéhyde, réagit aux quatre tests"],
  }),
  "chimie-probatoire-hydrogenation-exemple": blocs({
    parLigne: 3, lignesSeparees: true, largeur: 160, hauteur: 66, ecart: 40,
    etapes: [
      { titre: "Éthyne C₂H₂", texte: "un alcyne" },
      { titre: "+ 1 H₂", texte: "palladium désactivé", couleur: COULEUR.opp },
      { titre: "Éthène C₂H₄", texte: "un alcène", couleur: COULEUR.opp },
      { titre: "Éthyne C₂H₂", texte: "un alcyne" },
      { titre: "+ 2 H₂", texte: "nickel", couleur: COULEUR.hyp },
      { titre: "Éthane C₂H₆", texte: "un alcane", couleur: COULEUR.hyp },
    ],
    legende: ["Le catalyseur décide du produit"],
  }),
  "chimie-probatoire-substitution-exemple": blocs({
    parLigne: 3, largeur: 160, hauteur: 62, ecart: 40,
    etapes: [
      { titre: "CH₄", texte: "méthane" },
      { titre: "CH₃Cl", texte: "chlorométhane" },
      { titre: "CH₂Cl₂", texte: "dichlorométhane" },
      { titre: "CHCl₃", texte: "trichlorométhane" },
      { titre: "CCl₄", texte: "tétrachlorométhane", couleur: COULEUR.hyp },
    ],
    legende: ["À chaque flèche : + Cl₂, à la lumière, et il se forme HCl"],
  }),
  "chimie-probatoire-benzene-exemple": blocs({
    parLigne: 3, lignesSeparees: true, largeur: 170, hauteur: 66, ecart: 40,
    etapes: [
      { titre: "Benzène + Cl₂", texte: "C₆H₆" },
      { titre: "FeCl₃", texte: "à l'abri de la lumière", couleur: COULEUR.opp },
      { titre: "Substitution", texte: "C₆H₅Cl + HCl", couleur: COULEUR.opp },
      { titre: "Benzène + 3 Cl₂", texte: "C₆H₆" },
      { titre: "Lumière UV", texte: "sans catalyseur", couleur: COULEUR.adj },
      { titre: "Addition", texte: "C₆H₆Cl₆", couleur: COULEUR.adj },
    ],
    legende: ["Catalyseur sans lumière : substitution ; lumière UV : addition"],
  }),
  "chimie-probatoire-raffinage-exemple": (() => {
    const fig = new Figure()
    fig.trait([[0, 0], [80, 0], [80, 320], [0, 320]], { ferme: true, remplir: "#f3f4f6", epaisseur: 2.4 })
    const sorties = [["gaz", 20], ["essences", 80], ["kérosène", 140], ["gazole", 200], ["résidu : distillation sous vide", 300]]
    for (const [nom, y] of sorties) {
      fig.trait([[10, y + 14], [70, y + 14]], { couleur: COULEUR.aide, epaisseur: 1.2 })
      fleche(fig, [80, y], [130, y], { epaisseur: 2.2, pointe: 9 })
      fig.texte([138, y], nom, { nx: 1, taille: 15, gras: true, couleur: nom === "essences" ? COULEUR.hyp : COULEUR.trait })
    }
    fleche(fig, [-80, 260], [-4, 260], { epaisseur: 2.4, couleur: COULEUR.adj, pointe: 10 })
    fig.texte([-80, 252], ["pétrole brut", "chauffé"], { ny: -1, taille: 15, gras: true, couleur: COULEUR.adj })
    fig.texte([-12, 40], ["plus légers,", "plus froid"], { nx: -1, taille: 13, couleur: COULEUR.aide })
    fig.texte([-12, 170], ["plus lourds,", "plus chaud"], { nx: -1, taille: 13, couleur: COULEUR.aide })
    fig.legende(["La distillation sépare selon la température d'ébullition ;", "le reformage améliore ensuite l'indice d'octane des essences"])
    return fig.svg()
  })(),
  "chimie-probatoire-acetylene-exemple": (() => {
    const fig = new Figure()
    // Erlenmeyer avec le carbure de calcium, ampoule à brome au-dessus.
    erlenmeyer(fig, [100, 300], { h: 130 })
    fig.trait([[64, 300], [80, 286], [96, 294], [112, 284], [128, 292], [138, 300]], { ferme: true, remplir: "#6b7280", couleur: "#4b5563", epaisseur: 1.2 })
    fig.trait([[96, 120], [96, 210]], { epaisseur: 2 })
    fig.trait([[104, 120], [104, 210]], { epaisseur: 2 })
    fig.trait([[84, 112], [116, 112]], { epaisseur: 4 })
    cercle(fig, [100, 70], 34, { remplir: BLEU_SOL, epaisseur: 2.2 })
    fig.trait([[96, 104], [96, 112]], { epaisseur: 2 }); fig.trait([[104, 104], [104, 112]], { epaisseur: 2 })
    // Tube à dégagement vers la cuve à eau et l'éprouvette renversée.
    fig.trait([[112, 185], [170, 185], [170, 120], [330, 120], [330, 250]], { epaisseur: 2.4 })
    fig.trait([[260, 190], [260, 290], [420, 290], [420, 190]], { epaisseur: 2.2 })
    fig.trait([[262, 205], [418, 205], [418, 288], [262, 288]], { ferme: true, remplir: BLEU_SOL, couleur: BLEU_SOL, epaisseur: 1 })
    fig.trait([[352, 260], [352, 150], [390, 150], [390, 260]], { epaisseur: 2.2 })
    fig.trait([[354, 200], [388, 200], [388, 258], [354, 258]], { ferme: true, remplir: BLEU_SOL, couleur: BLEU_SOL, epaisseur: 1 })
    fig.trait([[330, 250], [345, 255]], { epaisseur: 2.4 })
    for (const [x, y] of [[362, 240], [372, 222], [366, 208]]) cercle(fig, [x, y], 4, { epaisseur: 1.2 })
    renvoi(fig, [70, 60], [10, 30], ["ampoule à brome", "(eau)"], { couleur: COULEUR.opp })
    renvoi(fig, [90, 292], [10, 330], ["carbure de calcium", "CaC₂"], { couleur: "#4b5563" })
    renvoi(fig, [250, 120], [250, 80], "tube à dégagement")
    renvoi(fig, [390, 165], [440, 140], ["acétylène", "C₂H₂"], { couleur: COULEUR.hyp })
    renvoi(fig, [418, 270], [440, 300], "cuve à eau", { couleur: COULEUR.opp })
    fig.legende(["CaC₂ + 2 H₂O → C₂H₂ + Ca(OH)₂ ; pas de flamme : le gaz est très inflammable"])
    return fig.svg()
  })(),

  // Oxydoréduction et piles
  "chimie-probatoire-oxydant-reducteur-exemple": (() => {
    const fig = new Figure()
    const boite = (x, titre, lignes, couleur, fond) => {
      fig.trait([[x, 0], [x + 190, 0], [x + 190, 110], [x, 110]], { ferme: true, remplir: fond, couleur, epaisseur: 2 })
      fig.texte([x + 95, 26], titre, { taille: 20, gras: true, couleur })
      fig.texte([x + 95, 52], lignes, { ny: 1, taille: 14 })
    }
    boite(0, "Zn", ["réducteur : cède 2 e⁻", "il est oxydé", "→ Zn²⁺"], COULEUR.opp, "#dbe6fb")
    boite(290, "Cu²⁺", ["oxydant : capte 2 e⁻", "il est réduit", "→ Cu"], COULEUR.adj, "#fdebd0")
    fleche(fig, [196, 55], [284, 55], { epaisseur: 2.6, pointe: 11 })
    fig.texte([240, 48], "2 e⁻", { ny: -1, taille: 18, gras: true })
    fig.legende(["Cu²⁺ + Zn → Cu + Zn²⁺ : les électrons vont du réducteur à l'oxydant"])
    return fig.svg()
  })(),
  "chimie-probatoire-classer-couples-exemple": clou({
    textes: { clou: "clou de fer", depot: ["dépôt de cuivre", "(rouge)"], solution: ["solution de Cu²⁺", "(bleue)"] },
    legende: ["Le fer fait déposer le cuivre : il est plus réducteur que le cuivre"],
  }),
  "chimie-probatoire-pile-poles-exemple": pile({
    gauche: { nom: "(−) Zn", couleur: GRIS, solution: "#e5e7eb", ion: "Zn²⁺" },
    droite: { nom: "Cu (+)", couleur: CUIVRE, solution: BLEU_SOL, ion: "Cu²⁺" },
    legende: ["(−) Zn | Zn²⁺ || Cu²⁺ | Cu (+) : hors de la pile, les électrons", "vont du (−) au (+), le courant du (+) au (−)"],
  }),
  "chimie-probatoire-fem-exemple": echelle({
    min: -0.9, max: 0.9, k: 140,
    couples: [
      { ox: "Ag⁺", red: "Ag", E: 0.8, valeur: "0,80 V : pôle (+)", couleur: COULEUR.hyp },
      { ox: "Zn²⁺", red: "Zn", E: -0.76, valeur: "−0,76 V : pôle (−)", couleur: COULEUR.adj },
    ],
    crochet: { de: -0.76, a: 0.8, texte: ["E = 0,80 − (−0,76)", "= 1,56 V"] },
    legende: ["La f.é.m. est l'écart entre les deux potentiels"],
  }),
  "chimie-probatoire-electrodes-exemple": pile({
    gauche: { nom: "(−) Al", couleur: "#d1d5db", solution: "#e5e7eb", ion: "Al³⁺" },
    droite: { nom: "Ni (+)", couleur: "#6b7280", solution: "#bbf7d0", ion: "Ni²⁺" },
    reactions: [["oxydation :", "Al → Al³⁺ + 3e⁻"], ["réduction :", "Ni²⁺ + 2e⁻ → Ni"]],
    legende: ["Au pôle (−), le métal s'oxyde ; au pôle (+), les ions se réduisent"],
  }),
  "chimie-probatoire-potentiel-standard-exemple": echelle({
    min: 0.2, max: 0.9, k: 300, zero: false,
    couples: [
      { ox: "Ag⁺", red: "Ag", E: 0.8, valeur: "0,34 + 0,46 = 0,80 V", couleur: COULEUR.hyp },
      { ox: "Cu²⁺", red: "Cu", E: 0.34, valeur: "0,34 V", couleur: COULEUR.adj },
    ],
    crochet: { de: 0.34, a: 0.8, texte: "E = 0,46 V" },
    legende: ["L'argent est au pôle (+) : E°(+) = E°(−) + E"],
  }),
  "chimie-probatoire-potentiel-standard-exercice": echelle({
    min: -2.37, max: 0.34, k: 70, zero: false,
    couples: [
      { ox: "Cu²⁺", red: "Cu", E: 0.34, valeur: "0,34 V : pôle (+)", couleur: COULEUR.hyp },
      { ox: "Mg²⁺", red: "Mg", E: -2.37, valeur: "?", couleur: COULEUR.adj },
    ],
    crochet: { de: -2.37, a: 0.34, texte: "E = 2,71 V" },
    legende: ["Le magnésium est au pôle (−) : E°(−) = E°(+) − E"],
  }),
  "chimie-probatoire-masse-deposee-exemple": clou({
    textes: { clou: "fer (en excès)", depot: ["cuivre déposé", "0,01 mol"], solution: ["Cu²⁺ : 0,1 mol/L", "100 mL"] },
    legende: ["Fe + Cu²⁺ → Fe²⁺ + Cu : n(Cu) = n(Cu²⁺) = 0,01 mol ;", "m = n × M(Cu) ≈ 0,64 g"],
  }),

  // Dosages et expériences
  "chimie-probatoire-montage-dosage-exemple": montageDosage({
    burettes: ["burette graduée :", "permanganate (titrant)"],
    erlen: ["erlenmeyer :", "ions Fe²⁺ acidifiés"],
    legende: ["Chaque solution est nommée là où elle se trouve"],
  }),
  "chimie-probatoire-reperer-equivalence-exemple": (() => {
    const fig = new Figure()
    const etats = [["#fef9c3", "avant", "décoloré"], ["#f9a8d4", "équivalence", "rose persistant"], ["#c084fc", "après", "excès : violet"]]
    etats.forEach(([c, t1, t2], i) => {
      erlenmeyer(fig, [i * 150, 0], { h: 110, liquide: c, niveau: 40 })
      fig.texte([i * 150, 12], t1, { ny: 1, taille: 16, gras: true, couleur: i === 1 ? "#be185d" : COULEUR.trait })
      fig.texte([i * 150, 32], t2, { ny: 1, taille: 14 })
    })
    fig.legende(["Permanganate versé sur des ions Fe²⁺ : l'équivalence", "est la goutte qui donne la teinte rose persistante"])
    return fig.svg()
  })(),
  "chimie-probatoire-concentration-equivalence-exemple": montageDosage({
    burettes: ["MnO₄⁻ : C₀ connue", "V₀ versé à l'équivalence"],
    erlen: ["Fe²⁺ : Vᵣ connu", "Cᵣ cherchée"],
    legende: ["À l'équivalence : Cᵣ Vᵣ / 5 = C₀ V₀"],
  }),
  "chimie-probatoire-concentration-equivalence-exercice": montageDosage({
    burettes: ["MnO₄⁻ : 0,1 mol/L", "15 mL à l'équivalence"],
    erlen: ["Fe²⁺ : 20 mL", "Cᵣ = ?"],
    legende: ["5 Fe²⁺ réagissent avec 1 MnO₄⁻"],
  }),
  "chimie-probatoire-preparer-solution-exemple": blocs({
    parLigne: 3, largeur: 170, hauteur: 66, ecart: 40,
    etapes: [
      { titre: "Peser", texte: "m = C × V × M" },
      { titre: "Introduire", texte: "fiole jaugée, entonnoir" },
      { titre: "Dissoudre", texte: "eau à moitié, agiter" },
      { titre: "Compléter", texte: "jusqu'au trait de jauge", couleur: COULEUR.hyp },
      { titre: "Homogénéiser", texte: "boucher, retourner" },
    ],
    legende: ["0,02 × 0,250 × 158 = 0,79 g de KMnO₄ pour 250 mL"],
  }),
  "chimie-probatoire-verrerie-exemple": (() => {
    const fig = new Figure()
    const nom = (x, y, titre, usage) => {
      fig.texte([x, y + 12], titre, { ny: 1, taille: 15, gras: true })
      fig.texte([x, y + 31], usage, { ny: 1, taille: 13, couleur: COULEUR.aide })
    }
    // Rang 1 : fiole jaugée, pipette jaugée, burette.
    let [x, y] = [0, 200]
    fig.trait([[x - 7, y - 190], [x - 7, y - 78]], { epaisseur: 2 }); fig.trait([[x + 7, y - 190], [x + 7, y - 78]], { epaisseur: 2 })
    cercle(fig, [x, y - 40], 42, { remplir: BLEU_SOL, epaisseur: 2 })
    fig.trait([[x - 6, y - 79], [x + 6, y - 79], [x + 6, y - 150], [x - 6, y - 150]], { ferme: true, remplir: BLEU_SOL, couleur: BLEU_SOL, epaisseur: 1 })
    fig.trait([[x - 14, y - 150], [x + 14, y - 150]], { couleur: ROUGE, epaisseur: 2 })
    nom(x, y, "fiole jaugée", "préparer")
    ;[x, y] = [140, 200]
    fig.trait([[x - 3, y - 190], [x - 3, y - 130]], { epaisseur: 2 }); fig.trait([[x + 3, y - 190], [x + 3, y - 130]], { epaisseur: 2 })
    fig.trait(Array.from({ length: 41 }, (_, i) => { const t = (i / 40) * 2 * Math.PI; return [x + 13 * Math.sin(t), y - 95 - 35 * Math.cos(t)] }), { epaisseur: 2 })
    fig.trait([[x - 3, y - 60], [x - 1, y]], { epaisseur: 2 }); fig.trait([[x + 3, y - 60], [x + 1, y]], { epaisseur: 2 })
    fig.trait([[x - 10, y - 172], [x + 10, y - 172]], { couleur: ROUGE, epaisseur: 2 })
    nom(x, y, "pipette jaugée", "prélever")
    burette(fig, [280, 0], { h: 170, liquide: BLEU_SOL, plein: 20 })
    nom(280, 200, "burette", "verser, mesurer")
    // Rang 2 : éprouvette, erlenmeyer, bécher.
    ;[x, y] = [0, 460]
    fig.trait([[x - 16, y - 190], [x - 16, y - 12]], { epaisseur: 2 }); fig.trait([[x + 16, y - 190], [x + 16, y - 12]], { epaisseur: 2 })
    fig.trait([[x - 30, y - 12], [x + 30, y - 12], [x + 30, y], [x - 30, y]], { ferme: true, epaisseur: 2 })
    for (let g = 30; g < 170; g += 20) fig.trait([[x - 16, y - 12 - g], [x - 6, y - 12 - g]], { epaisseur: 1, couleur: COULEUR.aide })
    nom(x, y, "éprouvette", "mesurer (peu précis)")
    erlenmeyer(fig, [140, 460], { h: 130, liquide: BLEU_SOL, niveau: 40 })
    nom(140, 460, "erlenmeyer", "contenir, mélanger")
    becher(fig, [280, 460], { l: 90, h: 120, liquide: BLEU_SOL, niveau: 50 })
    nom(280, 460, "bécher", "contenir, mélanger")
    fig.legende(["Pour un volume précis : fiole jaugée ou pipette jaugée"])
    return fig.svg()
  })(),

  // Engrais
  "chimie-probatoire-engrais-simple-compose-exemple": tableau({
    lignes: [["Engrais", "N", "P", "K", "Type"], ["NH₄NO₃", "oui", "", "", "simple"], ["KNO₃", "oui", "", "oui", "binaire"], ["(NH₄)₂HPO₄", "oui", "oui", "", "binaire"]],
    enTete: true,
    legende: ["On ne compte que N, P et K"],
  }),
  "chimie-probatoire-npk-exemple": camembert({
    R: 120,
    parts: [
      { angle: 0.15 * 360, texte: "N 15 kg" },
      { angle: 0.12 * 360, texte: "P₂O₅ 12 kg" },
      { angle: 0.22 * 360, texte: "K₂O 22 kg" },
      { angle: 0.51 * 360, texte: "autres 51 kg" },
    ],
    legende: ["100 kg d'engrais 15-12-22"],
  }),
  "chimie-probatoire-masse-elements-exemple": blocs({
    largeur: 170, hauteur: 70, ecart: 40,
    etapes: [
      { titre: "80 kg", texte: "d'engrais 15-18-20" },
      { titre: "16 kg de K₂O", texte: "× 20 %", couleur: COULEUR.opp },
      { titre: "13,3 kg de K", texte: "× 78 / 94", couleur: COULEUR.hyp },
    ],
    legende: ["K₂O n'est pas K : on convertit avec 78/94"],
  }),
  "chimie-probatoire-eutrophisation-exemple": blocs({
    parLigne: 2, largeur: 190, hauteur: 70, ecart: 44,
    etapes: [
      { titre: "Nitrates lessivés", texte: "vers la rivière", couleur: COULEUR.adj },
      { titre: "Algues", texte: "elles prolifèrent" },
      { titre: "Décomposition", texte: "le dioxygène est consommé" },
      { titre: "Poissons", texte: "ils meurent", couleur: ROUGE },
    ],
    legende: ["L'eutrophisation : cause, phénomène, conséquence"],
  }),
  "chimie-probatoire-cah-exemple": (() => {
    const fig = new Figure()
    fig.trait(Array.from({ length: 73 }, (_, i) => { const t = (i / 72) * 2 * Math.PI; return [110 * Math.cos(t), 62 * Math.sin(t)] }), { remplir: "#e7d3b0", couleur: "#92400e", epaisseur: 2.4 })
    fig.texte([0, -8], ["complexe", "argilo-humique"], { taille: 16, gras: true, couleur: "#78350f" })
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * 2 * Math.PI + 0.3
      fig.texte([92 * Math.cos(t), 48 * Math.sin(t) + 5], "−", { taille: 20, gras: true, couleur: "#78350f" })
    }
    const cation = (t, nom) => {
      const P = [140 * Math.cos(t), 86 * Math.sin(t)]
      cercle(fig, P, 22, { remplir: "#dff3e9", couleur: COULEUR.hyp, epaisseur: 2 })
      fig.texte(P, nom, { taille: 14, gras: true, couleur: COULEUR.hyp })
    }
    cation(-2.3, "K⁺"); cation(-0.9, "NH₄⁺"); cation(2.6, "Ca²⁺")
    cercle(fig, [210, 110], 24, { remplir: "#fdebd0", couleur: COULEUR.adj, epaisseur: 2 })
    fig.texte([210, 110], "NO₃⁻", { taille: 14, gras: true, couleur: COULEUR.adj })
    fleche(fig, [210, 138], [210, 190], { couleur: COULEUR.opp, epaisseur: 2.4, pointe: 10 })
    fig.texte([222, 170], ["entraîné", "par l'eau"], { nx: 1, taille: 14, couleur: COULEUR.opp })
    fig.texte([-160, 40], ["cations", "retenus"], { nx: -1, taille: 14, gras: true, couleur: COULEUR.hyp })
    fig.legende(["Chargé négativement, le CAH retient les cations,", "pas les anions comme les nitrates"])
    return fig.svg()
  })(),
}

ecrireFigures(FIGURES, DOSSIER)
