// Les figures des Fiches EduKora de SVT du BEPC : schémas annotés (caryotype, chromosome, phagocytose, coupes),
// échiquiers de croisement, cycles, chaînes et courbes. Un SVG autonome par figure, écrit dans
// backend/memos/donnees/figures/ ; le JSON de la matière (svt_bepc.json) les nomme.
//
//   node scripts/fiches/figures-svt-bepc.mjs                      écrit les figures
//   node scripts/fiches/figures-svt-bepc.mjs --apercu <page.html> écrit aussi une page d'aperçu
//
// Sans figure : la fiche de vocabulaire (infectieuse, contagieuse, endémie…), où il n'y a rien à montrer. Une figure
// qui donnerait la réponse de l'exercice ne va qu'à l'exemple.
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  COULEUR, Figure, SERIF, blocs, cercle, cycle, ecrireFigures, fleche, plus, repereGraphique, tableau,
} from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const ROUGE = "#b91c1c"

// ---------------------------------------------------------------- outils de la matière

/** Un texte en sans-serif, posé en (x, y), écarté dans la direction [nx, ny]. */
function note(fig, P, texte, [nx, ny] = [0, 0], { couleur = COULEUR.trait, taille = 15, gras = false } = {}) {
  fig.texte(P, texte, { nx, ny, taille, gras, couleur })
}

/** Une légende reliée par un trait fin à ce qu'elle nomme. */
function renvoi(fig, de, vers, texte, { couleur = COULEUR.trait, gras = true } = {}) {
  fig.trait([de, vers], { couleur: COULEUR.aide, epaisseur: 1.2 })
  const nx = vers[0] >= de[0] ? 1 : -1
  fig.texte(plus(vers, [nx * 5, 0]), texte, { nx, taille: 15, gras, couleur })
}

/** Une courbe lisse qui passe par des points (interpolation en cosinus entre deux points voisins). */
function lisse(points) {
  return (t) => {
    if (t <= points[0][0]) return points[0][1]
    for (let i = 0; i + 1 < points.length; i++) {
      const [[a, ya], [b, yb]] = [points[i], points[i + 1]]
      if (t <= b) return ya + (yb - ya) * (1 - Math.cos((Math.PI * (t - a)) / (b - a))) / 2
    }
    return points.at(-1)[1]
  }
}
const echantillon = (f, [a, b], pas = 0.02) => Array.from({ length: Math.round((b - a) / pas) + 1 }, (_, i) => [a + i * pas, f(a + i * pas)])

// ---------------------------------------------------------------- caryotype

// Hauteur (pixels) et position du centromère (part de la hauteur) de chaque chromosome, de la paire 1 à 22, puis X et Y.
const TAILLE = [62, 60, 52, 50, 48, 45, 42, 39, 37, 36, 36, 35, 30, 28, 27, 25, 23, 22, 18, 18, 14, 15]
const CENTRO = [0.48, 0.4, 0.46, 0.28, 0.27, 0.38, 0.36, 0.33, 0.33, 0.32, 0.4, 0.28, 0.14, 0.14, 0.15, 0.42, 0.33, 0.27, 0.45, 0.45, 0.2, 0.2]
const X = [44, 0.38], Y = [17, 0.22]

/** Un chromosome : un bâtonnet arrondi, pincé au centromère. */
function chromosome(fig, cx, base, [h, c], fort) {
  const w = 9, haut = base - h, yc = haut + c * h
  const [x0, x1] = [cx - w / 2, cx + w / 2]
  fig.trait([[x0, haut], [x1, haut], [x1, yc - 3], [cx + 1.6, yc], [x1, yc + 3], [x1, base], [x0, base], [x0, yc + 3], [cx - 1.6, yc], [x0, yc - 3]],
    { ferme: true, remplir: fort ? "#f8d0d0" : "#e5e7eb", couleur: fort ? ROUGE : COULEUR.trait, epaisseur: 1.5 })
}

/** Un caryotype humain schématique : 22 paires d'autosomes, puis la paire sexuelle. */
function caryotype({ sexe = "XY", trisomie, surligne = [], legende }) {
  const fig = new Figure()
  const rangs = [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10, 11, 12], [13, 14, 15, 16, 17, 18], [19, 20, 21, 22, "S"]]
  const pas = 46
  let base = 0
  for (const rang of rangs) {
    base += 70
    rang.forEach((n, j) => {
      const cx = 30 + j * pas
      const fort = surligne.includes(n) || n === trisomie
      const tailles = n === "S" ? [X, sexe === "XY" ? Y : X] : [[TAILLE[n - 1], CENTRO[n - 1]], [TAILLE[n - 1], CENTRO[n - 1]]]
      if (n === trisomie) tailles.push(tailles[0])
      const larg = (tailles.length - 1) * 12
      tailles.forEach((t, k) => chromosome(fig, cx - larg / 2 + k * 12, base, t, fort))
      fig.texte([cx, base + 6], n === "S" ? sexe : String(n), { ny: 1, taille: 14, gras: fort, couleur: fort ? ROUGE : COULEUR.aide })
    })
    base += 22
  }
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- les fiches
const FIGURES = {
  // Génétique
  "svt-bepc-caryotype-exemple": caryotype({
    sexe: "XY", trisomie: 21,
    legende: ["Trois chromosomes 21 : 47 chromosomes en tout,", "c'est une trisomie 21"],
  }),
  "svt-bepc-sexe-exemple": caryotype({
    sexe: "XY", surligne: ["S"],
    legende: ["La 23e paire est XY : il y a un chromosome Y,", "c'est un homme (44 A + XY)"],
  }),
  "svt-bepc-chromosome-exemple": (() => {
    const fig = new Figure()
    const C = [0, -18]
    const bras = [[[-30, -100], [-26, 96]], [[30, -100], [26, 96]]]
    for (const [haut, bas] of bras) {
      for (const [w, c] of [[26, COULEUR.trait], [21, "#cfe0f5"]]) {
        fig.trait([haut, C, bas], { couleur: c, epaisseur: w })
      }
    }
    fig.disque(C, 9, COULEUR.trait)
    // Les traits épais débordent de leurs points : on élargit le cadre d'autant.
    fig.etendre(-46, -116)
    fig.etendre(46, 112)
    renvoi(fig, [-26, 40], [-110, 40], "chromatide", { couleur: COULEUR.opp })
    renvoi(fig, [26, 40], [110, 40], "chromatide", { couleur: COULEUR.opp })
    renvoi(fig, [8, -18], [110, -60], "centromère", { couleur: ROUGE })
    note(fig, [0, 118], "ADN + protéines", [0, 1], { couleur: COULEUR.aide })
    fig.legende(["Au début de la division, un chromosome :", "deux chromatides reliées par le centromère"])
    return fig.svg()
  })(),
  "svt-bepc-drepanocytose-exemple": tableau({
    lignes: [["Gamètes", "A", "S"], ["A", "AA", "AS"], ["S", "AS", "SS"]], enTete: true, surligneCases: [[2, 2]],
    legende: ["Parents AS × AS : chaque enfant a", "1 risque sur 4 d'être SS (malade)"],
  }),
  "svt-bepc-drepanocytose-exercice": tableau({
    lignes: [["Gamètes", "A", "A"], ["A", "?", "?"], ["S", "?", "?"]], enTete: true,
    legende: ["En haut, les gamètes du parent AA ;", "à gauche, ceux du parent AS"],
  }),
  "svt-bepc-abo-exemple": tableau({
    lignes: [["Gamètes", "A", "O"], ["A", "AA", "AO"], ["O", "AO", "OO"]], enTete: true, surligneCases: [[2, 2]],
    legende: ["Parents AO × AO : l'enfant OO", "est de groupe O (O est récessif)"],
  }),

  // Microbes, maladies et défense
  "svt-bepc-agent-pathogene-exemple": tableau({
    lignes: [
      ["Maladie", "Agent pathogène", "Groupe"],
      ["Choléra", "vibrion cholérique", "bactérie"],
      ["Tuberculose", "bacille de Koch", "bactérie"],
      ["Fièvre jaune", "virus amaril", "virus"],
      ["Paludisme", "Plasmodium", "protozoaire"],
    ],
    enTete: true, surligneLigne: 1,
    legende: ["Le moustique transmet le Plasmodium :", "c'est le vecteur, pas l'agent pathogène"],
  }),
  "svt-bepc-plasmodium-exemple": cycle({
    R: 120, largeur: 200, hauteur: 66, centre: ["Cycle du", "Plasmodium"],
    etapes: [
      { titre: "Piqûre de l'anophèle", texte: "le parasite entre", couleur: COULEUR.adj },
      { titre: "Foie de l'Homme", texte: "il se multiplie", couleur: COULEUR.hyp },
      { titre: "Hématies", texte: ["il les détruit :", "accès de fièvre"], couleur: COULEUR.hyp },
      { titre: "Piqûre d'un malade", texte: "le moustique s'infecte", couleur: COULEUR.adj },
    ],
    legende: ["Deux hôtes : l'Homme (en vert) et l'anophèle femelle (en orange)"],
  }),
  "svt-bepc-lutte-paludisme-exemple": blocs({
    parLigne: 2, lignesSeparees: true, sansFleches: true, largeur: 200, hauteur: 70, ecart: 24,
    etapes: [
      { titre: "Contre la piqûre", texte: "moustiquaire imprégnée", couleur: COULEUR.hyp },
      { titre: "Contre la ponte", texte: "supprimer les eaux stagnantes", couleur: COULEUR.opp },
      { titre: "Contre le moustique", texte: "insecticides", couleur: COULEUR.opp },
      { titre: "Contre le parasite", texte: "dépister et soigner tôt", couleur: COULEUR.adj },
    ],
    legende: ["Chaque mesure coupe le cycle à un endroit"],
  }),
  "svt-bepc-vih-exemple": repereGraphique({
    x: [0, 10], y: [0, 10], kx: 36, ky: 20, pasX: 1, pasY: 2, titres: { x: "années", y: "quantité" },
    elements: [
      { courbe: echantillon(lisse([[0, 9.5], [0.5, 6.5], [1.2, 8], [8, 2], [10, 0.5]]), [0, 10]) },
      { courbe: echantillon(lisse([[0, 0.5], [0.4, 8], [1.1, 1.2], [7, 2], [8.5, 5], [10, 9]]), [0, 10]), couleur: ROUGE },
      { segment: [[8, 0], [8, 10]], couleur: COULEUR.aide, pointilles: true },
      { texte: "lymphocytes T4", en: [3.5, 6.6], place: [1, -1], couleur: COULEUR.hyp },
      { texte: "virus", en: [4.5, 1.6], place: [0, 1], couleur: ROUGE },
      { texte: "sida", en: [9, 10], place: [0, -1], couleur: ROUGE },
      { texte: "séropositif sans signes", en: [4.5, 10], place: [0, -1], couleur: COULEUR.aide },
    ],
    legende: ["Au stade sida, peu de T4 et beaucoup de virus"],
  }),
  "svt-bepc-peril-fecal-exemple": cycle({
    R: 120, largeur: 200, hauteur: 66, centre: ["Péril", "fécal"],
    etapes: [
      { titre: "Selles d'un malade", texte: "les germes sortent" },
      { titre: "Eau, aliments, mains", texte: "souillés (et mouches)" },
      { titre: "Bouche", texte: "d'une personne saine", couleur: ROUGE },
      { titre: "Intestin", texte: "le germe se multiplie" },
    ],
    legende: ["La porte d'entrée est la bouche : on la protège", "(eau potable, mains lavées, aliments couverts)"],
  }),
  "svt-bepc-asepsie-exemple": blocs({
    parLigne: 2, largeur: 180, hauteur: 78, ecart: 44,
    etapes: [
      { titre: "Nettoyer", texte: ["eau propre", "et savon"] },
      { titre: "Désinfecter", texte: ["antiseptique :", "antisepsie"], couleur: COULEUR.adj },
      { titre: "Couvrir", texte: ["pansement stérile :", "asepsie"], couleur: COULEUR.hyp },
      { titre: "Vérifier", texte: ["le vaccin contre", "le tétanos"] },
    ],
    legende: ["Asepsie : empêcher les microbes d'arriver ;", "antisepsie : détruire ceux qui sont déjà là"],
  }),
  "svt-bepc-phagocytose-exemple": (() => {
    const fig = new Figure()
    const pas = 170, R = 42
    const noyau = (C) => { for (const d of [[-12, -4], [0, 6], [12, -4]]) fig.disque(plus(C, d), 7, "#7c3aed") }
    const bacterie = (P, ech = 1, pointilles = false) =>
      fig.trait([plus(P, [-9 * ech, 0]), plus(P, [9 * ech, 0])], { couleur: COULEUR.hyp, epaisseur: 8 * ech, pointilles })
    const titres = ["1. Adhésion", "2. Ingestion", "3. Digestion", "4. Rejet"]
    titres.forEach((t, i) => {
      const C = [i * pas, 0]
      cercle(fig, C, R, { remplir: "#dbeafe", couleur: COULEUR.opp, epaisseur: 2 })
      noyau(plus(C, [-8, 0]))
      if (i === 0) bacterie(plus(C, [R + 9, -10]))
      if (i === 1) {
        bacterie(plus(C, [R - 2, -10]))
        fig.trait([plus(C, [R - 8, -26]), plus(C, [R + 14, -22]), plus(C, [R + 16, -10])], { couleur: COULEUR.opp, epaisseur: 3 })
        fig.trait([plus(C, [R - 6, 6]), plus(C, [R + 14, 2]), plus(C, [R + 16, -8])], { couleur: COULEUR.opp, epaisseur: 3 })
      }
      if (i === 2) {
        cercle(fig, plus(C, [18, -16]), 14, { couleur: COULEUR.opp, epaisseur: 1.6 })
        bacterie(plus(C, [18, -16]), 0.7, true)
      }
      if (i === 3) for (const d of [[R + 10, -6], [R + 18, 4], [R + 12, 12]]) fig.disque(plus(C, d), 3, COULEUR.hyp)
      fig.texte(plus(C, [0, R + 12]), t, { ny: 1, taille: 15, gras: true })
      if (i < 3) fleche(fig, plus(C, [R + 30, 0]), plus(C, [pas - R - 12, 0]), { epaisseur: 2, pointe: 9 })
    })
    note(fig, [-R, -R - 10], "globule blanc", [1, -1], { couleur: COULEUR.opp, gras: true })
    note(fig, [R + 16, -22], "bactérie", [1, -1], { couleur: COULEUR.hyp, gras: true })
    fig.legende(["Un globule blanc englobe la bactérie, puis la digère"])
    return fig.svg()
  })(),
  "svt-bepc-immunite-exemple": blocs({
    parLigne: 4, lignesSeparees: true, largeur: 150, hauteur: 66, ecart: 34,
    etapes: [
      { titre: "Lymphocyte B", texte: "reconnaît l'antigène", couleur: COULEUR.opp },
      { titre: "Plasmocyte", texte: "cellule sécrétrice", couleur: COULEUR.opp },
      { titre: "Anticorps", texte: "se fixent", couleur: COULEUR.opp },
      { titre: "Antigène", texte: "neutralisé", couleur: COULEUR.opp },
      { titre: "Lymphocyte T8", texte: "cytotoxique", couleur: COULEUR.hyp },
      { titre: "Contact", texte: "avec la cellule", couleur: COULEUR.hyp },
      { titre: "Cellule infectée", texte: "détruite", couleur: COULEUR.hyp },
    ],
    legende: ["En bleu, la médiation humorale (anticorps) ;", "en vert, la médiation cellulaire (par contact)"],
  }),
  "svt-bepc-serum-vaccin-exemple": repereGraphique({
    x: [0, 16], y: [0, 8], kx: 24, ky: 26, pasX: 2, pasY: 2, titres: { x: "semaines", y: "anticorps" },
    elements: [
      { courbe: echantillon((t) => (t < 0.15 ? (6 * t) / 0.15 : 6 * Math.exp(-(t - 0.15) / 1.3)), [0, 16]), couleur: ROUGE },
      { courbe: echantillon(lisse([[0, 0], [1, 0], [3, 3.5], [9, 2.3], [10, 2.3], [11.5, 7], [16, 6.3]]), [0, 16]) },
      { segment: [[10, 0], [10, 2.3]], couleur: COULEUR.aide, pointilles: true },
      { texte: "sérum", en: [1.2, 4.5], place: [1, 0], couleur: ROUGE },
      { texte: "vaccin", en: [4, 3.4], place: [1, -1], couleur: COULEUR.hyp },
      { texte: "rappel", en: [10, 0.6], place: [-1, 0], couleur: COULEUR.aide },
    ],
    legende: ["Sérovaccination : le sérum protège tout de suite,", "le vaccin prend le relais et dure"],
  }),

  // Fonctionnement du corps
  "svt-bepc-avc-exemple": blocs({
    parLigne: 2, largeur: 180, hauteur: 74, ecart: 44,
    etapes: [
      { titre: "Visage", texte: "« Souris. »" },
      { titre: "Bras", texte: ["« Lève les", "deux bras. »"] },
      { titre: "Parole", texte: ["« Répète", "cette phrase. »"] },
      { titre: "Un signe anormal", texte: ["appeler", "les secours"], couleur: ROUGE },
    ],
    legende: ["Le test : visage, bras, parole ; chaque minute compte"],
  }),
  "svt-bepc-artere-veine-exemple": (() => {
    const fig = new Figure()
    const coupe = (C, R, r, paroi, lumiere) => {
      cercle(fig, C, R, { remplir: paroi, couleur: COULEUR.trait, epaisseur: 1.6 })
      cercle(fig, C, r, { remplir: lumiere, couleur: COULEUR.trait, epaisseur: 1.2 })
    }
    coupe([0, 0], 52, 22, "#f3c0c0", "#dc2626")
    coupe([260, 0], 52, 44, "#e8d5dc", "#7f1d3a")
    renvoi(fig, [-40, -34], [-90, -70], "paroi épaisse", { couleur: COULEUR.trait, gras: false })
    renvoi(fig, [300, -30], [350, -70], "paroi mince", { couleur: COULEUR.trait, gras: false })
    const lignes = (x, l, couleur) => l.forEach((t, i) => fig.texte([x, 66 + i * 20], t, { ny: 1, taille: i ? 14 : 17, gras: !i, couleur: i ? COULEUR.trait : couleur }))
    lignes(0, ["Artère", "du cœur vers les organes", "pression élevée :", "sang en jets saccadés"], "#dc2626")
    lignes(260, ["Veine", "des organes vers le cœur", "pression faible :", "écoulement régulier"], "#7f1d3a")
    fig.legende(["Le sens de circulation définit l'artère et la veine"])
    return fig.svg()
  })(),
  "svt-bepc-cycle-cardiaque-exemple": cycle({
    R: 105, rx: 150, largeur: 210, hauteur: 66, centre: ["une révolution", "cardiaque"],
    etapes: [
      { titre: "Systole auriculaire", texte: "les oreillettes se contractent", couleur: COULEUR.opp },
      { titre: "Systole ventriculaire", texte: ["les ventricules éjectent", "le sang (volume éjecté)"], couleur: ROUGE },
      { titre: "Diastole générale", texte: ["tout se relâche,", "le cœur se remplit"], couleur: COULEUR.hyp },
    ],
    legende: ["Débit = fréquence × volume éjecté = 70 × 70 = 4 900 mL/min"],
  }),
  "svt-bepc-gaz-respiratoires-exemple": (() => {
    const fig = new Figure()
    const boite = (x, titre, texte, couleur, fond) => {
      fig.trait([[x, 0], [x + 160, 0], [x + 160, 110], [x, 110]], { ferme: true, remplir: fond, couleur, epaisseur: 2 })
      fig.texte([x + 80, 26], titre, { taille: 16, gras: true, couleur })
      fig.texte([x + 80, 50], [].concat(texte), { ny: 1, taille: 14 })
    }
    boite(0, "Alvéoles", ["air des", "poumons"], COULEUR.opp, "#dbe6fb")
    boite(230, "Sang", ["O₂ : HbO₂", "CO₂ : bicarbonates"], ROUGE, "#f8dede")
    boite(460, "Cellules", ["des organes", "(muscle)"], COULEUR.hyp, "#dff3e9")
    for (const [a, b] of [[164, 226], [394, 456]]) {
      fleche(fig, [a, -22], [b, -22], { couleur: COULEUR.opp, epaisseur: 2.6 })
      fleche(fig, [b, 132], [a, 132], { couleur: COULEUR.adj, epaisseur: 3.4 })
    }
    note(fig, [195, -28], "O₂", [0, -1], { couleur: COULEUR.opp, gras: true, taille: 16 })
    note(fig, [425, -28], "O₂", [0, -1], { couleur: COULEUR.opp, gras: true, taille: 16 })
    note(fig, [195, 140], "CO₂", [0, 1], { couleur: COULEUR.adj, gras: true, taille: 16 })
    note(fig, [425, 140], "CO₂", [0, 1], { couleur: COULEUR.adj, gras: true, taille: 16 })
    fig.legende(["Chaque gaz passe du milieu le plus concentré", "vers le moins concentré"])
    return fig.svg()
  })(),
  "svt-bepc-enzymes-exemple": tableau({
    lignes: [["Tube", "Contenu", "Résultat"], ["1", "amidon cuit + amylase", "sucre réducteur : digéré"], ["2", "protide + amylase", "inchangé"]],
    enTete: true, surligneCases: [[1, 2]],
    legende: ["L'amylase n'agit que sur l'amidon : elle est spécifique"],
  }),
  "svt-bepc-ration-exemple": blocs({
    sansFleches: true, largeur: 170, hauteur: 80, ecart: 22,
    etapes: [
      { titre: "Énergétique", texte: ["riz", "(glucides)"], couleur: COULEUR.adj },
      { titre: "Construction", texte: ["poisson", "(protides)"], couleur: COULEUR.opp },
      { titre: "Fonctionnel", texte: ["légumes", "(vitamines)"], couleur: COULEUR.hyp },
    ],
    legende: ["Un repas équilibré : un aliment de chaque groupe"],
  }),
  "svt-bepc-reactifs-exemple": tableau({
    lignes: [
      ["Réactif", "Résultat observé", "Constituant"],
      ["Fehling, à chaud", "précipité rouge brique", "sucre réducteur"],
      ["Nitrate d'argent", "précipité blanc", "chlorures"],
      ["Biuret", "coloration violette", "protides"],
      ["Papier", "tache translucide", "lipides"],
    ],
    enTete: true, surligneLigne: 1,
    legende: ["Une réponse complète : réactif, résultat, constituant"],
  }),
  "svt-bepc-reflexe-exemple": blocs({
    parLigne: 3, largeur: 160, hauteur: 66, ecart: 40,
    etapes: [
      { titre: "Récepteur", texte: "la peau", couleur: COULEUR.opp },
      { titre: "Nerf sensitif", texte: "vers le centre", couleur: COULEUR.opp },
      { titre: "Centre nerveux", texte: "moelle épinière", couleur: ROUGE },
      { titre: "Nerf moteur", texte: "vers le muscle", couleur: COULEUR.hyp },
      { titre: "Effecteur", texte: "le muscle se contracte", couleur: COULEUR.hyp },
    ],
    legende: ["L'arc réflexe : le message va au centre, puis revient au muscle"],
  }),
  "svt-bepc-muscle-exemple": (() => {
    const bosse = (t, t0, d, a) => (t >= t0 && t <= t0 + d ? a * Math.sin((Math.PI * (t - t0)) / d) ** 2 : 0)
    const f = (t) => {
      let y = bosse(t, 0.5, 1.4, 2)
      for (let k = 0; k < 6; k++) y += bosse(t, 3.4 + k * 0.6, 1.4, 2.4)
      for (let k = 0; k < 18; k++) y += bosse(t, 8 + k * 0.15, 1.4, 0.95)
      return y
    }
    const excitations = [0.5, ...Array.from({ length: 6 }, (_, k) => 3.4 + k * 0.6), ...Array.from({ length: 18 }, (_, k) => 8 + k * 0.15)]
    return repereGraphique({
      x: [0, 12], y: [0, 6], kx: 40, ky: 30, pasX: 2, pasY: 1, titres: { x: "temps", y: "contraction" },
      elements: [
        { courbe: echantillon(f, [0, 12], 0.01) },
        ...excitations.map((t) => ({ segment: [[t, 0], [t, 0.35]], couleur: ROUGE, pointilles: false })),
        { texte: "secousse", en: [1.2, 2.2], place: [0, -1] },
        { texte: "tétanos imparfait", en: [5.3, 3.4], place: [0, -1] },
        { texte: "tétanos parfait", en: [9.9, 4.7], place: [0, -1] },
      ],
      legende: ["En rouge, les excitations : plus elles sont rapprochées,", "plus les secousses fusionnent"],
    })
  })(),
  "svt-bepc-meninges-exemple": (() => {
    const fig = new Figure()
    const couches = [
      ["os du crâne", 34, "#d6d3d1"], ["dure-mère", 12, "#78716c"], ["arachnoïde", 8, "#a8a29e"],
      ["liquide céphalo-rachidien", 24, "#bfdbfe"], ["pie-mère", 6, "#f9a8d4"], ["tissu nerveux", 40, "#fde9c8"],
    ]
    let y = 0
    couches.forEach(([nom, h, couleur], i) => {
      fig.trait([[0, y], [260, y], [260, y + h], [0, y + h]], { ferme: true, remplir: couleur, couleur: "#57534e", epaisseur: 1 })
      const yl = -6 + i * 28
      fig.trait([[262, y + h / 2], [300, yl]], { couleur: COULEUR.aide, epaisseur: 1.2 })
      const fort = ["dure-mère", "arachnoïde", "pie-mère"].includes(nom)
      fig.texte([306, yl], nom, { nx: 1, taille: 15, gras: fort, couleur: fort ? ROUGE : COULEUR.trait })
      y += h
    })
    fig.texte([-8, 0], "extérieur", { nx: -1, ny: 1, taille: 13, couleur: COULEUR.aide })
    fig.texte([-8, y], "intérieur", { nx: -1, ny: -1, taille: 13, couleur: COULEUR.aide })
    fig.legende(["Les trois méninges, de l'os vers le tissu nerveux :", "dure-mère, arachnoïde, pie-mère"])
    return fig.svg()
  })(),

  // Environnement et géologie
  "svt-bepc-biodiversite-exemple": blocs({
    sansFleches: true, largeur: 180, hauteur: 96, ecart: 22,
    etapes: [
      { titre: "Détruire", texte: ["déforestation", "feux de brousse", "braconnage"], couleur: ROUGE },
      { titre: "Conserver", texte: ["parcs et réserves", "lois", "sensibilisation"], couleur: COULEUR.opp },
      { titre: "Restaurer", texte: ["reboisement", "réintroduction", "d'espèces"], couleur: COULEUR.hyp },
    ],
    legende: ["Replanter une parcelle défrichée : restaurer"],
  }),
  "svt-bepc-roches-sedimentaires-exemple": blocs({
    parLigne: 3, largeur: 160, hauteur: 66, ecart: 40,
    etapes: [
      { titre: "Altération", texte: "la roche se dégrade" },
      { titre: "Érosion", texte: "les grains sont arrachés" },
      { titre: "Transport", texte: "rivière, vent" },
      { titre: "Dépôt", texte: "en couches", couleur: COULEUR.adj },
      { titre: "Durcissement", texte: "sable → grès", couleur: COULEUR.hyp },
    ],
    legende: ["Le grès : du sable déposé en couches, puis cimenté"],
  }),
}

ecrireFigures(FIGURES, DOSSIER)
