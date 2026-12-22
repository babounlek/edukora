// Les figures des Fiches EduKora de chimie du BAC C et D : molécules, courbes de dosage et de cinétique, niveaux de
// l'atome d'hydrogène, échelles de pH, chaînes de réactions, montages. Un SVG autonome par figure, écrit dans
// backend/memos/donnees/figures/ ; le JSON (chimie_bac_cd.json) les nomme.
//
//   node scripts/fiches/figures-chimie-bac-cd.mjs                      écrit les figures
//   node scripts/fiches/figures-chimie-bac-cd.mjs --apercu <page.html> écrit aussi une page d'aperçu
//
// Une figure qui donnerait la réponse de l'exercice ne va qu'à l'exemple.
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  COULEUR, Figure, blocs, cercle, ecrireFigures, erlenmeyer, fleche, molecule, montageDosage, plus, renvoi,
  repereGraphique, tableau,
} from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const ROUGE = "#b91c1c", EAU = "#bfdbfe"
const [VERT, BLEU, ORANGE, AIDE] = [COULEUR.hyp, COULEUR.opp, COULEUR.adj, COULEUR.aide]

const note = (fig, P, t, [nx, ny] = [0, 0], couleur = COULEUR.trait, taille = 15, gras = true) =>
  fig.texte(P, t, { nx, ny, taille, gras, couleur })
const courbe = (f, a, b, n = 160) => Array.from({ length: n + 1 }, (_, i) => f(a + ((b - a) * i) / n))
const rect = (fig, x, y, l, h, opts = {}) => fig.trait([[x, y], [x + l, y], [x + l, y + h], [x, y + h]], { ferme: true, ...opts })

// ---------------------------------------------------------------- pH

/** Une échelle de pH graduée, avec des zones colorées et des repères. */
function echellePH({ de = 0, a = 14, k = 34, zones, marques = [], legende }) {
  const fig = new Figure()
  const x = (ph) => (ph - de) * k
  rect(fig, 0, 0, x(a), 30, { remplir: "#f3f4f6", couleur: AIDE, epaisseur: 1 })
  zones.forEach(({ de: d, a: f, texte, couleur, haut = 0 }) => {
    rect(fig, x(d), 0, x(f) - x(d), 30, { remplir: couleur, couleur, epaisseur: 0.5 })
    note(fig, [x((d + f) / 2), -8 - haut], texte, [0, -1], COULEUR.trait, 14)
  })
  for (let p = Math.ceil(de); p <= a; p++) {
    fig.trait([[x(p), 30], [x(p), 36]], { couleur: AIDE, epaisseur: 1.4 })
    note(fig, [x(p), 38], String(p), [0, 1], AIDE, 13, false)
  }
  for (const { ph, texte, couleur = ROUGE } of marques) {
    fleche(fig, [x(ph), 92], [x(ph), 58], { couleur, epaisseur: 2.4 })
    note(fig, [x(ph), 96], texte, [0, 1], couleur, 15)
  }
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- dosages et cinétique

/** La courbe pH = f(V) d'un dosage : pH = pKa + log(V / (VE − V)) avant l'équivalence, excès de soude après. */
function courbeDosage({ pka = 4.75, ve = 16, phe = 8.6, tangentes = false, demi = false, legende }) {
  const ph = (v) => {
    const s = 1 / (1 + Math.exp(-(v - ve) / 0.22))
    const avant = pka + Math.log10(Math.max(v, 0.25) / Math.max(ve - v, 0.04))
    const apres = 12.2 + Math.log10(Math.max(v - ve, 0.05) / (v + ve)) + 0.5
    const gauche = Math.min(avant, phe), droite = Math.max(apres, phe)
    return v < ve ? gauche * (1 - s) + phe * s : phe * (1 - s) + droite * s
  }
  const elements = [{ courbe: courbe((v) => [v, ph(v)], 0, 24, 480) }]
  if (tangentes) {
    for (const d of [-1.7, 0, 1.7]) elements.push({ segment: [[ve - 4 + d * 0.9, phe - 3.2 - d * 0.6], [ve + 4 + d * 0.9, phe + 3.2 - d * 0.6]], couleur: d ? ORANGE : AIDE, pointilles: true })
    elements.push({ point: [ve, phe], nom: "E", place: [1, 0.3] })
  } else {
    elements.push({ point: [ve, phe], nom: `E (${ve} mL ; pH ${String(phe).replace(".", ",")})`, place: [-1, -1] })
  }
  if (demi) {
    const m = ve / 2
    elements.push(
      { segment: [[m, 0], [m, pka]], couleur: VERT, pointilles: true }, { segment: [[0, pka], [m, pka]], couleur: VERT, pointilles: true },
      { texte: `à ${m} mL : pH = pKa = ${String(pka).replace(".", ",")}`, en: [m + 0.3, pka - 1], place: [1, 0.4], couleur: VERT },
    )
  }
  return repereGraphique({ x: [0, 24], y: [0, 13], kx: 15, ky: 22, pasX: 4, pasY: 2, titres: { x: "V (mL)", y: "pH" }, elements, legende })
}

// ---------------------------------------------------------------- atome d'hydrogène

const NIVEAUX = [["n = 1", -13.6, 0], ["n = 2", -3.4, 170], ["n = 3", -1.51, 225], ["n = 4", -0.85, 265], ["∞", 0, 310]]
/** Les niveaux d'énergie (hauteurs espacées pour rester lisibles), avec au choix une transition. */
function niveaux({ fleches = [], fantome, legende }) {
  const fig = new Figure()
  for (const [n, E, h] of NIVEAUX) {
    fig.trait([[0, -h], [230, -h]], { epaisseur: 2.2, pointilles: n === "∞" })
    note(fig, [-8, -h], n, [-1, 0])
    note(fig, [238, -h], `${String(E).replace(".", ",")} eV`, [1, 0], AIDE, 14, false)
  }
  for (const { x, de, a, texte, couleur = ROUGE, y = (de + a) / 2 } of fleches) {
    fleche(fig, [x, -de], [x, -a], { couleur, epaisseur: 2.6, pointe: 11 })
    note(fig, [x + 8, -y], texte, [1, 0], couleur)
  }
  if (fantome) {
    fig.trait([[20, -fantome.h], [210, -fantome.h]], { couleur: ROUGE, epaisseur: 1.6, pointilles: true })
    note(fig, [115, -fantome.h - 6], fantome.texte, [0, -1], ROUGE, 14)
  }
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- les fiches
const FIGURES = {
  "chimie-bac-oxydation-exemple": blocs({
    parLigne: 3, lignesSeparees: true, largeur: 180, hauteur: 62, ecart: 36,
    etapes: [
      { titre: "Alcool primaire", texte: "propan-1-ol" },
      { titre: "Aldéhyde", texte: "propanal", couleur: BLEU },
      { titre: "Acide", texte: "acide propanoïque", couleur: ROUGE },
      { titre: "Alcool secondaire", texte: "propan-2-ol" },
      { titre: "Cétone", texte: "propanone", couleur: BLEU },
      { titre: "Stop", texte: "pas d'acide", couleur: AIDE },
    ],
    legende: ["Un alcool tertiaire (2-méthylpropan-2-ol) ne réagit pas"],
  }),
  "chimie-bac-chirale-exemple": (() => {
    const fig = new Figure()
    const centre = (dx, s) => molecule({
      k: 60,
      atomes: {
        c: [0, 0, "C"], h: [0, -1.25, "H"], oh: [-1.2 * s, 0.5, "OH", { couleur: ROUGE }],
        me: [0.5 * s, 1.15, "CH₃", { couleur: VERT }], et: [1.35 * s, -0.1, "C₂H₅", { couleur: BLEU }],
      },
      liaisons: [["c", "h"], ["c", "oh"], ["c", "me"], ["c", "et"]],
    }, fig, [dx, 0])
    centre(0, 1); centre(330, -1)
    fig.trait([[165, -100], [165, 100]], { couleur: AIDE, epaisseur: 2, pointilles: true })
    note(fig, [165, -108], "miroir", [0, -1], AIDE)
    fig.legende(["Butan-2-ol : les deux images dans un miroir", "ne sont pas superposables"])
    return fig.svg()
  })(),
  "chimie-bac-indicateur-exemple": echellePH({
    de: 0, a: 12, k: 40,
    zones: [
      { de: 3.1, a: 4.4, texte: "hélianthine", couleur: "#fdba74" },
      { de: 6.0, a: 7.6, texte: "BBT", couleur: "#86efac" },
      { de: 8.2, a: 10, texte: "phénolphtaléine", couleur: "#f9a8d4" },
    ],
    marques: [{ ph: 8.4, texte: "pH à l'équivalence : 8,4" }],
    legende: "La zone de virage choisie doit contenir le pH à l'équivalence",
  }),
  "chimie-bac-tests-exemple": tableau({
    lignes: [["Test", "Aldéhyde", "Cétone"], ["2,4-DNPH", "précipité jaune", "précipité jaune"], ["Fehling, à chaud", "rouge brique", "rien"]],
    enTete: true, surligneColonnes: [2],
    legende: ["DNPH positif, Fehling négatif : c'est une cétone"],
  }),
  "chimie-bac-tangente-exemple": repereGraphique({
    x: [0, 40], y: [0, 12], kx: 9, ky: 22, pasX: 10, pasY: 2, titres: { x: "t (min)", y: "[P] (10⁻³ mol/L)" },
    elements: [
      // La courbe passe par (20 ; 6) avec la pente de la tangente, 0,2.
      { courbe: courbe((t) => [t, 11.25 * (1 - Math.exp((-0.762 * t) / 20))], 0, 40) },
      { segment: [[0, 2], [40, 10]], couleur: ORANGE },
      { point: [20, 6], nom: "t = 20 min", place: [1, 1] },
      { point: [0, 2], nom: "(0 ; 2)", place: [1, 1] }, { point: [40, 10], nom: "(40 ; 10)", place: [-1, -1] },
    ],
    legende: ["La vitesse est la pente de la tangente : (10 − 2) / 40"],
  }),
  "chimie-bac-tangente-exercice": repereGraphique({
    x: [0, 60], y: [0, 1], kx: 6, ky: 240, pasX: 20, pasY: 0.2, titres: { x: "t (h)", y: "[ester] (mol/L)" },
    elements: [
      { segment: [[0, 0.74], [60, 0.38]], couleur: ORANGE },
      { point: [0, 0.74], nom: "(0 ; 0,74)", place: [1, -1] }, { point: [60, 0.38], nom: "(60 ; 0,38)", place: [-1, 1] },
      { point: [20, 0.62], nom: "t = 20 h", place: [1, -1] },
    ],
    legende: "La tangente à la courbe, à t = 20 h",
  }),
  "chimie-bac-niveaux-exemple": niveaux({
    fleches: [{ x: 60, de: 0, a: 188, texte: "11 eV", couleur: ROUGE }], fantome: { h: 196, texte: "−2,6 eV : aucun niveau" },
    legende: "Un photon n'est absorbé que s'il amène l'atome exactement sur un niveau",
  }),
  "chimie-bac-niveaux-exercice": niveaux({ legende: ["Photons : 10,2 eV ; 12,1 eV ; 14,6 eV,", "atome au niveau 1"] }),
  "chimie-bac-nomenclature-exemple": molecule({
    k: 64, numHaut: true,
    atomes: {
      a: [0, 0, "CH₃", { num: 1, couleur: VERT }], b: [1.3, 0, "CH", { num: 2, couleur: VERT }], c: [2.6, 0, "CH", { num: 3, couleur: VERT }],
      d: [3.9, 0, "CH", { num: 4, couleur: VERT }], e: [5.2, 0, "CH₂", { num: 5, couleur: VERT }], f: [6.5, 0, "CH₃", { num: 6, couleur: VERT }],
      oh: [1.3, 1.1, "OH", { couleur: ROUGE }], et: [2.6, 1.1, "C₂H₅", { couleur: ORANGE }], me: [3.9, 1.1, "CH₃", { couleur: ORANGE }],
    },
    liaisons: [["a", "b"], ["b", "c"], ["c", "d"], ["d", "e"], ["e", "f"], ["b", "oh"], ["c", "et"], ["d", "me"]],
    legende: ["Chaîne de 6 carbones, numérotée pour que le OH ait le plus petit numéro :", "3-éthyl-4-méthylhexan-2-ol"],
  }).svg(),
  "chimie-bac-ester-amide-exemple": tableau({
    lignes: [
      ["Famille", "Formule", "Nom"],
      ["Ester", "(CH₃)₂CH–COO–C₂H₅", "2-méthylpropanoate d'éthyle"],
      ["Amide", "(CH₃)₂CH–CO–N(C₂H₅)₂", "N,N-diéthyl-2-méthylpropanamide"],
      ["Anhydride", "(CH₃CO)₂O", "anhydride éthanoïque"],
    ],
    enTete: true,
    legende: ["Ester : « -oate de … » ; amide : « -amide » ;", "anhydride : « anhydride … -oïque »"],
  }),
  "chimie-bac-dosage-tangentes-exemple": courbeDosage({
    tangentes: true, legende: ["Deux tangentes parallèles, puis la droite à égale distance :", "elle coupe la courbe en E"],
  }),
  "chimie-bac-dosage-tangentes-exercice": montageDosage({
    burettes: ["HCl : 0,12 mol/L", "15 mL à l'équivalence"], erlen: ["méthylamine : 10 mL", "Cb = ?"],
    legende: ["À l'équivalence, n(acide versé) = n(base)"],
  }),
  "chimie-bac-raie-exemple": niveaux({
    fleches: [{ x: 80, de: 265, a: 170, texte: "photon 2,55 eV", couleur: VERT, y: 140 }],
    legende: "L'électron descend de 4 vers 2 : un photon de 488 nm est émis",
  }),
  "chimie-bac-raie-exercice": niveaux({
    fleches: [{ x: 80, de: 265, a: 0, texte: "λ = ?", couleur: VERT }], legende: "Transition du niveau 4 au niveau 1",
  }),
  "chimie-bac-tampon-exemple": blocs({
    parLigne: 2, largeur: 180, hauteur: 66,
    etapes: [
      { titre: "50 mL", texte: "CH₃COOH 0,10 mol/L", couleur: ROUGE },
      { titre: "+ 50 mL", texte: "CH₃COONa 0,10 mol/L", couleur: BLEU },
      { titre: "Tampon", texte: "pH ≈ pKa = 4,8", couleur: VERT },
    ],
    legende: ["Un acide faible et sa base en quantités voisines"],
  }),
  "chimie-bac-demi-equivalence-exemple": courbeDosage({
    pka: 3.8, ve: 16, phe: 8.2, demi: true, legende: "À la demi-équivalence, la moitié de l'acide a réagi",
  }),
  "chimie-bac-demi-equivalence-exercice": montageDosage({
    burettes: ["soude : 2,0 × 10⁻² mol/L", "VbE = ?"], erlen: ["acide benzoïque : 20,0 mL", "1,0 × 10⁻² mol/L"],
    legende: "pKa = 4,2",
  }),
  "chimie-bac-vitesse-moyenne-exemple": repereGraphique({
    x: [0, 12], y: [0, 50], kx: 26, ky: 4.5, pasX: 2, pasY: 10, titres: { x: "t (min)", y: "[H₂O₂] (10⁻³ mol/L)" },
    elements: [
      { courbe: courbe((t) => [t, 46 * Math.exp((-Math.log(46 / 15) * t) / 9.5)], 0, 12) },
      { segment: [[0, 46], [9.5, 15]], couleur: ORANGE, pointilles: true },
      { point: [0, 46], nom: "(0 ; 46)", place: [1, -1] }, { point: [9.5, 15], nom: "(9,5 ; 15)", place: [1, -1] },
    ],
    legende: "Vitesse moyenne : la pente de la droite entre les deux dates",
  }),
  "chimie-bac-facteurs-exemple": repereGraphique({
    x: [0, 30], y: [0, 6], kx: 10, ky: 34, pasX: 10, pasY: 2, titres: { x: "t", y: "[I₂]" },
    elements: [
      { courbe: courbe((t) => [t, 5 * (1 - Math.exp(-t / 3.5))], 0, 30), couleur: ROUGE },
      { courbe: courbe((t) => [t, 5 * (1 - Math.exp(-t / 11))], 0, 30), couleur: BLEU },
      { texte: "température élevée", en: [8, 4.8], place: [1, -1], couleur: ROUGE },
      { texte: "température basse", en: [13, 2.9], place: [1, 1], couleur: BLEU },
    ],
    legende: ["Plus chaud : le même état final, atteint plus vite"],
  }),
  "chimie-bac-esterification-exemple": repereGraphique({
    x: [0, 30], y: [0, 1], kx: 11, ky: 210, pasX: 10, pasY: 0.2, titres: { x: "t", y: "n (ester), mol" },
    elements: [
      { courbe: courbe((t) => [t, 0.67 * (1 - Math.exp(-t / 5))], 0, 30), couleur: VERT },
      { courbe: courbe((t) => [t, 0.67 + 0.33 * Math.exp(-t / 5)], 0, 30), couleur: ORANGE },
      { segment: [[0, 0.67], [30, 0.67]], couleur: AIDE, pointilles: true },
      { texte: "0,67 mol", en: [30, 0.67], place: [1, 0], couleur: AIDE },
      { texte: "hydrolyse de l'ester", en: [6, 0.82], place: [1, -1], couleur: ORANGE },
      { texte: "estérification", en: [7, 0.45], place: [1, 1], couleur: VERT },
    ],
    legende: ["Réaction lente et limitée : les deux sens mènent au même équilibre"],
  }),
  "chimie-bac-trempe-exemple": (() => {
    const fig = new Figure()
    erlenmeyer(fig, [0, 0], { h: 130, liquide: "#fde68a", niveau: 45 })
    note(fig, [0, 12], ["mélange", "réactionnel"], [0, 1])
    fleche(fig, [70, -60], [180, -60], { epaisseur: 2.4 })
    note(fig, [125, -68], "prélèvement", [0, -1])
    rect(fig, 205, -90, 110, 90, { remplir: "#e0f2fe", couleur: BLEU })
    for (const [x, y] of [[220, -40], [285, -60], [272, -24], [228, -76]]) rect(fig, x, y, 18, 16, { remplir: "#ffffff", couleur: BLEU, epaisseur: 1.4 })
    rect(fig, 248, -125, 22, 100, { remplir: "#fde68a" })
    note(fig, [260, 12], ["eau glacée :", "réaction bloquée"], [0, 1], BLEU)
    fig.legende("On dose ensuite la composition qu'avait le mélange à la date t")
    return fig.svg()
  })(),
  "chimie-bac-zwitterion-exemple": blocs({
    parLigne: 2, largeur: 180, hauteur: 70, sansFleches: true, ecart: 30,
    etapes: [
      { titre: "Milieu acide", texte: "H₃N⁺–CH₂–COOH", couleur: ROUGE },
      { titre: "Zwitterion", texte: "H₃N⁺–CH₂–COO⁻", couleur: VERT },
      { titre: "Milieu basique", texte: "H₂N–CH₂–COO⁻", couleur: BLEU },
    ],
    legende: ["Il capte un H⁺ d'un acide et en cède un à une base :", "c'est un ampholyte"],
  }),
  "chimie-bac-equivalence-exemple": courbeDosage({
    pka: 3.75, ve: 16, phe: 8.2, legende: ["Acide faible + soude : à l'équivalence,", "le pH est supérieur à 7"],
  }),
  "chimie-bac-hydratation-exemple": blocs({
    parLigne: 2, lignesSeparees: true, largeur: 200, hauteur: 62,
    etapes: [
      { titre: "but-2-ène + H₂O", texte: "Z ou E" },
      { titre: "butan-2-ol", texte: "seul alcool", couleur: VERT },
      { titre: "but-1-ène + H₂O", texte: "CH₂=CH–CH₂–CH₃" },
      { titre: "butan-2-ol", texte: "majoritaire", couleur: VERT },
    ],
    legende: ["Le carbocation secondaire est plus stable que le primaire"],
  }),
  "chimie-bac-produit-ionique-exemple": echellePH({
    de: 4, a: 10, k: 80,
    zones: [{ de: 4, a: 6.86, texte: "acide", couleur: "#fecaca" }, { de: 6.86, a: 10, texte: "basique", couleur: "#bfdbfe" }],
    marques: [{ ph: 6.86, texte: "neutre à 37 °C : 6,86", couleur: VERT }],
    legende: "Le pH neutre vaut pKe / 2 : il change avec la température",
  }),
  "chimie-bac-amide-exemple": blocs({
    parLigne: 2, largeur: 200, hauteur: 66,
    etapes: [
      { titre: "Acide + amine", texte: "CH₃COOH + NH₃" },
      { titre: "Sel", texte: "CH₃COO⁻ + NH₄⁺", couleur: BLEU },
      { titre: "Amide", texte: "CH₃CONH₂ + H₂O", couleur: VERT },
    ],
    legende: ["D'abord à froid : un sel ; puis en chauffant : l'amide"],
  }),
  "chimie-bac-equilibrer-exemple": (() => {
    const fig = new Figure()
    erlenmeyer(fig, [0, 0], { h: 120, liquide: "#fb923c", niveau: 45 })
    note(fig, [0, 12], ["avant : orange", "(Cr₂O₇²⁻)"], [0, 1], ORANGE)
    fleche(fig, [72, -50], [188, -50], { epaisseur: 2.4 })
    note(fig, [130, -58], "propan-2-ol", [0, -1])
    erlenmeyer(fig, [260, 0], { h: 120, liquide: "#4ade80", niveau: 45 })
    note(fig, [260, 12], ["après : vert", "(Cr³⁺)"], [0, 1], VERT)
    fig.legende("La couleur montre que le dichromate a été réduit")
    return fig.svg()
  })(),
  "chimie-bac-etiquette-exemple": montageDosage({
    burettes: ["soude : 0,10 mol/L", "17 mL à l'équivalence"], erlen: ["10 mL de solution", "diluée 10 fois"],
    legende: ["C₁ = 0,17 mol/L dans l'erlenmeyer ; C₀ = 10 × C₁ = 1,7 mol/L"],
  }),
  "chimie-bac-etiquette-exercice": montageDosage({
    burettes: ["soude : 0,1 mol/L", "15 mL à l'équivalence"], erlen: ["10 mL de vinaigre", "dilué au 1/10"],
    legende: "Degré d'acidité = ?",
  }),
  "chimie-bac-chlorure-exemple": blocs({
    parLigne: 2, lignesSeparees: true, largeur: 200, hauteur: 62, ecart: 120,
    etapes: [
      { titre: "Acide éthanoïque", texte: "+ SOCl₂" },
      { titre: "Chlorure d'éthanoyle", texte: "CH₃COCl", couleur: VERT },
      { titre: "Acide éthanoïque", texte: "+ P₄O₁₀ (déshydratant)" },
      { titre: "Anhydride éthanoïque", texte: "(CH₃CO)₂O", couleur: BLEU },
    ],
  }),
  "chimie-bac-ammonium-exemple": blocs({
    parLigne: 2, largeur: 200, hauteur: 62,
    etapes: [
      { titre: "Amine primaire", texte: "CH₃NH₂" },
      { titre: "Amine secondaire", texte: "(CH₃)₂NH" },
      { titre: "Amine tertiaire", texte: "(CH₃)₃N" },
      { titre: "Ammonium quaternaire", texte: "(CH₃)₄N⁺, I⁻", couleur: VERT },
    ],
    legende: ["À chaque flèche : + CH₃I, un H est remplacé par un CH₃"],
  }),
}

ecrireFigures(FIGURES, DOSSIER)
