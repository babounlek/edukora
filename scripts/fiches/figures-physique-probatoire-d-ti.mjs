// Les figures des Fiches EduKora de physique du Probatoire D et TI : constructions d'optique (lentilles, œil, loupe,
// lunette, microscope, réfraction), circuits, diagramme d'énergie, pile, champs et forces, plans inclinés, courbes.
// Un SVG autonome par figure, écrit dans backend/memos/donnees/figures/ ; le JSON de la matière
// (physique_probatoire_d_ti.json) les nomme.
//
//   node scripts/fiches/figures-physique-probatoire-d-ti.mjs                      écrit les figures
//   node scripts/fiches/figures-physique-probatoire-d-ti.mjs --apercu <page.html> écrit aussi une page d'aperçu
//
// Sans figure : les fiches de pur calcul (lentilles accolées, puissances et rendement, effet Joule, masse déposée,
// accumulateurs, définitions de l'énergie, frottement, rotation, puissance d'une chute, calorimètre). Une figure qui
// donnerait la réponse de l'exercice ne va qu'à l'exemple : les figures d'exercice ne montrent que les données.
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  COULEUR, Figure, SERIF, arc, arcAngle, blocs, cercle, ecrireFigures, fleche, fois, pile, plus, renvoi, repereGraphique, sous, unite,
} from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const ROUGE = "#b91c1c", RAYON = "#dc2626", BLEU_SOL = "#bfdbfe"
const [VERT, BLEU, ORANGE] = [COULEUR.hyp, COULEUR.opp, COULEUR.adj]

// ---------------------------------------------------------------- outils

function nom(fig, P, t, [nx, ny], couleur = COULEUR.trait, taille = 19) {
  fig.texte(plus(P, [nx * 9, ny * 9]), t, { nx, ny, taille, police: SERIF, italique: true, couleur })
}
function note(fig, P, t, [nx, ny] = [0, 0], couleur = COULEUR.trait, taille = 15, gras = true) {
  fig.texte(P, t, { nx, ny, taille, gras, couleur })
}

/** Le symbole d'une lentille mince en x : flèches vers l'extérieur (convergente) ou vers l'intérieur (divergente). */
function lentille(fig, x, h, convergente, couleur = BLEU) {
  fig.trait([[x, -h], [x, h]], { couleur, epaisseur: 2.6 })
  const s = convergente ? 1 : -1
  for (const sy of [-1, 1]) {
    const yAile = sy * h - sy * s * 11
    fig.trait([[x - 8, yAile], [x, sy * h], [x + 8, yAile]], { couleur, epaisseur: 2.6 })
  }
}

/** Le point où une droite (P, direction d) atteint l'abscisse x. */
const jusqua = (P, d, x) => [x, P[1] + (d[1] * (x - P[0])) / d[0]]

/**
 * Une lentille mince et un objet AB : foyers, et au choix la construction (deux rayons) et l'image A'B'. Coordonnées en
 * centimètres (kx, ky pixels par cm) ; l'image vient de la relation de conjugaison.
 */
function lentilleObjet({ f, xA, hAB, kx, ky = kx, xmin, xmax, rayons = true, image = true, cotes = [], legende }) {
  const fig = new Figure()
  const p = ([x, y]) => [x * kx, -y * ky]
  const xI = 1 / (1 / f + 1 / xA), hI = (hAB * xI) / xA, virtuelle = xI < 0
  const hLent = (Math.max(hAB, image ? Math.abs(hI) : 0) + 0.8) * ky
  fig.trait([p([xmin, 0]), p([xmax, 0])], { couleur: COULEUR.aide, epaisseur: 1.4 })
  lentille(fig, 0, hLent, f > 0)
  for (const [x, n] of [[-f, "F"], [f, "F′"]]) {
    fig.trait([plus(p([x, 0]), [0, -5]), plus(p([x, 0]), [0, 5])], { epaisseur: 2 })
    nom(fig, p([x, 0]), n, [0, 1], COULEUR.trait, 17)
  }
  nom(fig, p([0, 0]), "O", [-0.8, 1], COULEUR.trait, 17)
  const [A, B] = [[xA, 0], [xA, hAB]]
  if (rayons) {
    const L = [0, hAB]
    fig.trait([p(B), p(L)], { couleur: RAYON, epaisseur: 2 })
    // Rayon parallèle : il émerge en passant par F′ (convergente) ou en semblant venir de F′ (divergente).
    const d1 = f > 0 ? sous([f, 0], L) : sous(L, [f, 0])
    fig.trait([p(L), p(jusqua(L, d1, xmax))], { couleur: RAYON, epaisseur: 2 })
    // Rayon par O : non dévié.
    const d2 = sous([0, 0], B)
    fig.trait([p(B), p(jusqua(B, d2, xmax))], { couleur: RAYON, epaisseur: 2 })
    if (virtuelle) {
      fig.trait([p(L), p([xI, hI])], { couleur: RAYON, epaisseur: 1.6, pointilles: true })
      if (Math.abs(xI) > Math.abs(xA)) fig.trait([p(B), p([xI, hI])], { couleur: RAYON, epaisseur: 1.6, pointilles: true })
    }
  }
  fleche(fig, p(A), p(B), { epaisseur: 2.8, pointe: 10 })
  nom(fig, p(A), "A", [0, hAB > 0 ? 1 : -1])
  nom(fig, p(B), "B", [0, hAB > 0 ? -1 : 1])
  if (image) {
    fleche(fig, p([xI, 0]), p([xI, hI]), { epaisseur: 2.8, pointe: 10, couleur: VERT, pointilles: virtuelle })
    nom(fig, p([xI, 0]), "A′", [0.6, hI > 0 ? 1 : -1], VERT)
    nom(fig, p([xI, hI]), "B′", [0.6, hI > 0 ? -1 : 1], VERT)
  }
  for (const c of cotes) {
    const [P, Q] = [plus(p([c.de, 0]), [0, c.dy]), plus(p([c.a, 0]), [0, c.dy])]
    fleche(fig, P, Q, { couleur: COULEUR.aide, epaisseur: 1.4, double: true, pointe: 8 })
    note(fig, plus(fois(plus(P, Q), 0.5), [0, c.dy > 0 ? 6 : -6]), c.texte, [0, c.dy > 0 ? 1 : -1], COULEUR.aide, 14)
  }
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Un plan incliné d'angle alpha (degrés), le solide posé à la distance s du bas, le long de la pente. */
function planIncline(fig, { alpha, long = 300, s = 180, bloc = 36 }) {
  // Un angle trop petit n'a pas la place de son étiquette : elle passe au-delà de la pente.
  const a = (alpha * Math.PI) / 180
  const [O, H] = [[0, 0], [long * Math.cos(a), -long * Math.sin(a)]]
  fig.trait([O, [H[0], 0], H], { ferme: true, remplir: "#f3f4f6", epaisseur: 2 })
  arcAngle(fig, O, [100, 0], H, `${alpha}°`, alpha < 20 ? 70 : 46, alpha < 20)
  const u = [Math.cos(a), -Math.sin(a)], n = [-Math.sin(a), -Math.cos(a)]
  const pied = fois(u, s)
  const coins = [pied, plus(pied, fois(u, bloc)), plus(plus(pied, fois(u, bloc)), fois(n, bloc)), plus(pied, fois(n, bloc))]
  fig.trait(coins, { ferme: true, remplir: "#dbe6fb", couleur: BLEU, epaisseur: 2 })
  return { u, n, centre: plus(plus(pied, fois(u, bloc / 2)), fois(n, bloc / 2)), H, a }
}

// ---------------------------------------------------------------- circuits

/** Un circuit série : le générateur à gauche, les autres dipôles en haut, le sens du courant en bas. */
function circuitSerie({ generateur, dipoles, courant, legende }) {
  const fig = new Figure()
  const pas = 150, W = 70 + dipoles.length * pas, H = 160
  const xs = dipoles.map((_, i) => 110 + i * pas)
  // Fils : le haut, interrompu par les dipôles ; la droite ; le bas ; la gauche, interrompue par le générateur.
  const largeur = { resistor: 30, moteur: 20, electrolyseur: 26 }
  let x = 0
  dipoles.forEach((d, i) => { fig.trait([[x, 0], [xs[i] - largeur[d.type], 0]], { epaisseur: 2 }); x = xs[i] + largeur[d.type] })
  fig.trait([[x, 0], [W, 0], [W, H], [0, H], [0, H / 2 + 7]], { epaisseur: 2 })
  fig.trait([[0, 0], [0, H / 2 - 7]], { epaisseur: 2 })
  fig.trait([[-18, H / 2 - 7], [18, H / 2 - 7]], { epaisseur: 2 })
  fig.trait([[-9, H / 2 + 7], [9, H / 2 + 7]], { epaisseur: 6 })
  note(fig, [24, H / 2 - 16], "+", [1, 0], ROUGE, 18)
  note(fig, [-24, H / 2], generateur, [-1, 0], COULEUR.trait, 15)
  dipoles.forEach((d, i) => {
    const c = [xs[i], 0]
    if (d.type === "resistor") fig.trait([[c[0] - 30, -11], [c[0] + 30, -11], [c[0] + 30, 11], [c[0] - 30, 11]], { ferme: true, remplir: "#ffffff", epaisseur: 2 })
    if (d.type === "moteur") { cercle(fig, c, 20, { remplir: "#ffffff", epaisseur: 2 }); note(fig, c, "M", [0, 0], COULEUR.trait, 18) }
    if (d.type === "electrolyseur") {
      fig.trait([[c[0] - 26, -18], [c[0] + 26, -18], [c[0] + 26, 18], [c[0] - 26, 18]], { ferme: true, remplir: BLEU_SOL, epaisseur: 2 })
      for (const dx of [-9, 9]) fig.trait([[c[0] + dx, -14], [c[0] + dx, 14]], { epaisseur: 2.6 })
    }
    note(fig, [c[0], -26], d.texte, [0, -1], d.couleur ?? COULEUR.trait, 15)
  })
  fleche(fig, [W - 40, H], [W - 110, H], { couleur: ROUGE, epaisseur: 2.4, pointe: 10 })
  note(fig, [W - 75, H + 10], courant, [0, 1], ROUGE, 16)
  if (legende) fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- les fiches
const FIGURES = {
  // Optique
  "physique-probd-lentille-exemple": (() => {
    const fig = new Figure()
    const k = 24, p = ([x, y]) => [x * k, -y * k]
    fig.trait([p([-9, 0]), p([7, 0])], { couleur: COULEUR.aide, epaisseur: 1.4 })
    lentille(fig, 0, 3 * k, false)
    for (const [x, n] of [[-5, "F′"], [5, "F"]]) {
      fig.trait([plus(p([x, 0]), [0, -5]), plus(p([x, 0]), [0, 5])], { epaisseur: 2 })
      nom(fig, p([x, 0]), n, [0, 1], COULEUR.trait, 17)
    }
    nom(fig, p([0, 0]), "O", [-0.8, 1], COULEUR.trait, 17)
    for (const h of [1.6, -1.6]) {
      fig.trait([p([-9, h]), p([0, h])], { couleur: RAYON, epaisseur: 2 })
      fig.trait([p([0, h]), p(jusqua([0, h], [5, h], 7))], { couleur: RAYON, epaisseur: 2 })
      fig.trait([p([0, h]), p([-5, 0])], { couleur: RAYON, epaisseur: 1.4, pointilles: true })
    }
    fleche(fig, plus(p([-5, 0]), [0, 34]), plus(p([0, 0]), [0, 34]), { couleur: COULEUR.aide, epaisseur: 1.4, double: true, pointe: 8 })
    note(fig, plus(p([-2.5, 0]), [0, 40]), "f′ = −5 cm", [0, 1], COULEUR.aide, 15)
    fig.legende(["Divergente : les rayons semblent venir de F′, du côté de l'objet ;", "C = 1 / f′ = 1 / (−0,05) = −20 δ"])
    return fig.svg()
  })(),
  "physique-probd-construction-image-exemple": lentilleObjet({
    f: -4, xA: -8, hAB: 3, kx: 26, xmin: -10, xmax: 6,
    legende: ["Lentille divergente : les prolongements (pointillés) se coupent en B′ ;", "l'image est virtuelle, droite et plus petite"],
  }),
  "physique-probd-construction-image-exercice": lentilleObjet({
    f: 5, xA: -2, hAB: 1.5, kx: 26, xmin: -7, xmax: 7, rayons: false, image: false,
    cotes: [{ de: -2, a: 0, dy: 40, texte: "2 cm" }, { de: 0, a: 5, dy: 40, texte: "f′ = 5 cm" }],
    legende: ["L'objet est entre F et la lentille : construis l'image"],
  }),
  "physique-probd-conjugaison-exemple": lentilleObjet({
    f: 10, xA: -15, hAB: 2, kx: 9, ky: 26, xmin: -17, xmax: 33,
    legende: ["1/OA′ = 1/10 − 1/15 = 1/30 : OA′ = 30 cm ; γ = 30 / (−15) = −2 :", "image réelle, renversée, deux fois plus grande"],
  }),
  "physique-probd-conjugaison-exercice": lentilleObjet({
    f: 20, xA: -25, hAB: 2, kx: 9, ky: 26, xmin: -28, xmax: 26, rayons: false, image: false,
    cotes: [{ de: -25, a: 0, dy: 40, texte: "OA = −25 cm" }, { de: 0, a: 20, dy: 40, texte: "OF′ = 20 cm" }],
    legende: ["AB = 2 cm : où se forme l'image, et quelle est sa taille ?"],
  }),
  "physique-probd-oeil-exemple": (() => {
    const fig = new Figure()
    fig.trait([[-130, 0], [175, 0]], { couleur: COULEUR.aide, epaisseur: 1.4 })
    lentille(fig, 0, 62, true)
    for (const sy of [-1, 1]) fig.trait([[-14, sy * 54], [-14, sy * 72]], { epaisseur: 5, couleur: "#4b5563" })
    fig.trait([[150, -75], [150, 75]], { couleur: ROUGE, epaisseur: 3.4 })
    for (const h of [-40, -20, 20, 40]) { fig.trait([[-130, h], [0, h]], { couleur: RAYON, epaisseur: 1.8 }); fig.trait([[0, h], [150, 0]], { couleur: RAYON, epaisseur: 1.8 }) }
    fleche(fig, [0, 96], [150, 96], { couleur: COULEUR.aide, epaisseur: 1.4, double: true, pointe: 8 })
    note(fig, [75, 102], "15 mm", [0, 1], COULEUR.aide, 14)
    renvoi(fig, [-14, -64], [-60, -100], "diaphragme (iris)")
    renvoi(fig, [4, 30], [40, 130], "lentille convergente (cristallin)", { couleur: BLEU })
    renvoi(fig, [152, -60], [180, -96], "écran (rétine)", { couleur: ROUGE })
    fig.legende(["Objet à l'infini : l'image se forme sur la rétine,", "C = 1 / 0,015 ≈ 66,7 δ"])
    return fig.svg()
  })(),
}

// Le défaut de l'œil : le myope, puis le myope corrigé, l'un sous l'autre.
FIGURES["physique-probd-defauts-oeil-exemple"] = (() => {
  const fig = new Figure()
  const ligne = (y0, corrige) => {
    fig.trait([[-130, y0], [175, y0]], { couleur: COULEUR.aide, epaisseur: 1.2 })
    fig.trait([[0, y0 - 50], [0, y0 + 50]], { couleur: BLEU, epaisseur: 2.6 })
    for (const sy of [-1, 1]) fig.trait([[-8, y0 + sy * 39], [0, y0 + sy * 50], [8, y0 + sy * 39]], { couleur: BLEU, epaisseur: 2.6 })
    fig.trait([[150, y0 - 60], [150, y0 + 60]], { couleur: ROUGE, epaisseur: 3 })
    if (corrige) {
      fig.trait([[-45, y0 - 50], [-45, y0 + 50]], { couleur: ORANGE, epaisseur: 2.6 })
      for (const sy of [-1, 1]) fig.trait([[-53, y0 + sy * 61], [-45, y0 + sy * 50], [-37, y0 + sy * 61]], { couleur: ORANGE, epaisseur: 2.6 })
    }
    for (const h of [-30, 30]) {
      if (!corrige) {
        fig.trait([[-130, y0 + h], [0, y0 + h]], { couleur: RAYON, epaisseur: 1.8 })
        fig.trait([[0, y0 + h], jusqua([0, y0 + h], sous([110, y0], [0, y0 + h]), 150)], { couleur: RAYON, epaisseur: 1.8 })
      } else {
        fig.trait([[-130, y0 + h], [-45, y0 + h]], { couleur: RAYON, epaisseur: 1.8 })
        fig.trait([[-45, y0 + h], [0, y0 + h * 1.27]], { couleur: RAYON, epaisseur: 1.8 })
        fig.trait([[0, y0 + h * 1.27], [150, y0]], { couleur: RAYON, epaisseur: 1.8 })
      }
    }
  }
  ligne(0, false)
  fig.disque([110, 0], 4, RAYON)
  note(fig, [80, 66], "image devant la rétine", [0, 1], RAYON, 14)
  note(fig, [-138, 0], "myope", [-1, 0], COULEUR.trait, 16)
  ligne(190, true)
  note(fig, [-45, 190 - 72], "lentille divergente", [0, -1], ORANGE, 14)
  note(fig, [-138, 190], ["myope", "corrigé"], [-1, 0], COULEUR.trait, 16)
  note(fig, [150, 190 + 76], "image sur la rétine", [0, 1], VERT, 14)
  fig.legende(["Myopie : l'œil est trop convergent ; une lentille divergente corrige.", "PR à 2 m : C = −1 / 2 = −0,5 δ"])
  return fig.svg()
})()

Object.assign(FIGURES, {
  "physique-probd-loupe-exemple": lentilleObjet({
    f: 4, xA: -2.5, hAB: 1.5, kx: 26, xmin: -8, xmax: 6,
    legende: ["Objet entre F et la loupe : image virtuelle, droite et agrandie"],
  }),
  "physique-probd-lunette-exemple": (() => {
    const fig = new Figure()
    const k = 40, p = ([x, y]) => [x * k, -y * k]
    const [f1, f2, s] = [6, 2, 0.12]
    fig.trait([p([-2.5, 0]), p([f1 + 2 * f2 + 2.5, 0])], { couleur: COULEUR.aide, epaisseur: 1.4 })
    lentille(fig, 0, 1.7 * k, true)
    lentille(fig, (f1 + f2) * k, 1.7 * k, true)
    const yI = -f1 * s, x2 = f1 + f2
    for (const h of [1, 0, -1]) {
      fig.trait([p([-2.5, h + 2.5 * s]), p([0, h])], { couleur: RAYON, epaisseur: 1.8 })
      const ye = h + ((yI - h) * x2) / f1
      fig.trait([p([0, h]), p([x2, ye])], { couleur: RAYON, epaisseur: 1.8 })
      fig.trait([p([x2, ye]), p([x2 + 2.5, ye + 2.5 * (-yI / f2)])], { couleur: RAYON, epaisseur: 1.8 })
    }
    fig.disque(p([f1, 0]), 4)
    nom(fig, p([f1, 0]), "F′₁ = F₂", [0, -1.4], COULEUR.trait, 16)
    note(fig, p([0, -1.7]), ["objectif", "f₁ = 180 cm"], [0, 1], BLEU, 14)
    note(fig, p([x2, -1.7]), ["oculaire", "f₂ = 2 cm"], [0, 1], BLEU, 14)
    fig.legende(["Lunette afocale (schéma sans échelle) : O₁O₂ = f₁ + f₂ = 182 cm ;", "G = f₁ / f₂ = 90"])
    return fig.svg()
  })(),
  "physique-probd-microscope-exemple": (() => {
    const fig = new Figure()
    const k = 46, p = ([x, y]) => [x * k, -y * k]
    const f1 = 1, xA = -1.3, h = 0.45, xI = 1 / (1 / f1 + 1 / xA), hI = (h * xI) / xA, f2 = 1.6, x2 = xI + f2
    fig.trait([p([-2, 0]), p([x2 + 1.6, 0])], { couleur: COULEUR.aide, epaisseur: 1.4 })
    lentille(fig, 0, 0.9 * k, true)
    lentille(fig, x2 * k, 1.9 * k, true)
    fleche(fig, p([xA, 0]), p([xA, h]), { epaisseur: 2.6, pointe: 9 })
    nom(fig, p([xA, h]), "B", [0, -1])
    fleche(fig, p([xI, 0]), p([xI, hI]), { epaisseur: 2.6, pointe: 9, couleur: VERT })
    nom(fig, p([xI, hI]), "B₁", [1, 0.6], VERT)
    fig.trait([p([xA, h]), p([0, h]), p([xI, hI])], { couleur: RAYON, epaisseur: 1.8 })
    fig.trait([p([xA, h]), p([xI, hI])], { couleur: RAYON, epaisseur: 1.8 })
    const pente = (0 - hI) / (x2 - xI)
    for (const [P] of [[[0, h]], [[0, 0]]]) {
      const d = sous([xI, hI], P), ye = jusqua(P, d, x2)[1]
      fig.trait([p([xI, hI]), p([x2, ye])], { couleur: RAYON, epaisseur: 1.8 })
      fig.trait([p([x2, ye]), p([x2 + 1.5, ye + 1.5 * pente])], { couleur: RAYON, epaisseur: 1.8 })
    }
    for (const [x, n] of [[f1, "F′₁"], [xI, "F₂"]]) {
      fig.trait([plus(p([x, 0]), [0, -5]), plus(p([x, 0]), [0, 5])], { epaisseur: 2 })
      nom(fig, p([x, 0]), n, [0, -1], COULEUR.trait, 16)
    }
    fleche(fig, plus(p([f1, 0]), [0, 96]), plus(p([xI, 0]), [0, 96]), { couleur: COULEUR.aide, epaisseur: 1.4, double: true, pointe: 8 })
    note(fig, plus(p([(f1 + xI) / 2, 0]), [0, 102]), "Δ = F′₁F₂", [0, 1], COULEUR.aide, 14)
    note(fig, p([0, 0.9]), "objectif", [0, -1], BLEU, 14)
    note(fig, p([x2, 1.9]), "oculaire", [0, -1], BLEU, 14)
    fig.legende(["L'objectif donne une image réelle, renversée, agrandie, dans le plan", "focal de l'oculaire ; Pᵢ = Δ / (f₁ f₂) = 0,10 / (0,005 × 0,02) = 1000 δ"])
    return fig.svg()
  })(),
})

Object.assign(FIGURES, {
  "physique-probd-descartes-exemple": (() => {
    const fig = new Figure()
    fig.trait([[-160, 0], [160, 0], [160, 130], [-160, 130]], { ferme: true, remplir: "#e0f2fe", couleur: "#e0f2fe", epaisseur: 1 })
    fig.trait([[-160, 0], [160, 0]], { epaisseur: 2 })
    fig.trait([[0, -120], [0, 130]], { couleur: COULEUR.aide, epaisseur: 1.4, pointilles: true })
    fleche(fig, [-150, -3], [-6, -3], { couleur: RAYON, epaisseur: 2.2, pointe: 9 })
    const l = (69.5 * Math.PI) / 180, R = [130 * Math.sin(l), 130 * Math.cos(l)]
    fleche(fig, [0, 0], R, { couleur: RAYON, epaisseur: 2.2, pointe: 9 })
    arcAngle(fig, [0, 0], [0, 100], R, "λ ≈ 69,5°", 52)
    note(fig, [-150, -40], "eau : n₁ = 1,33", [1, 0], COULEUR.trait, 15)
    note(fig, [-150, 100], "cyclohexane : n₂ = 1,42", [1, 0], COULEUR.trait, 15)
    note(fig, [6, -110], "normale", [1, 0], COULEUR.aide, 13, false)
    fig.legende(["Incidence rasante (90°) : le rayon réfracté fait l'angle limite λ,", "sin λ = n₁ / n₂"])
    return fig.svg()
  })(),
  "physique-probd-descartes-exercice": (() => {
    const fig = new Figure()
    fig.trait([[-160, 0], [160, 0], [160, 110], [-160, 110]], { ferme: true, remplir: "#e0f2fe", couleur: "#e0f2fe", epaisseur: 1 })
    fig.trait([[-160, 0], [160, 0]], { epaisseur: 2 })
    fig.trait([[0, -120], [0, 110]], { couleur: COULEUR.aide, epaisseur: 1.4, pointilles: true })
    const a = (30 * Math.PI) / 180, S = [-140 * Math.cos(a), -140 * Math.sin(a)]
    fleche(fig, S, [-4, -2], { couleur: RAYON, epaisseur: 2.2, pointe: 9 })
    arcAngle(fig, [0, 0], [-100, 0], S, "30°", 64)
    note(fig, [40, 70], "i₂ = ?", [0, 0], ROUGE, 18)
    note(fig, [150, -40], "eau : 1,33", [-1, 0], COULEUR.trait, 15)
    note(fig, [150, 90], "cyclohexane : 1,42", [-1, 0], COULEUR.trait, 15)
    fig.legende(["Le rayon fait 30° avec la surface, pas avec la normale"])
    return fig.svg()
  })(),

  // Énergie électrique
  "physique-probd-pouillet-exemple": circuitSerie({
    generateur: ["E = 19 V", "r = 1,5 Ω"],
    dipoles: [{ type: "moteur", texte: ["E′ = 12 V", "r′ = 2 Ω"] }, { type: "resistor", texte: "R = 10,5 Ω" }],
    courant: "I = 7 / 14 = 0,5 A",
    legende: ["I = (E − E′) / (r + r′ + R) : toutes les résistances comptent"],
  }),
  "physique-probd-pouillet-exercice": circuitSerie({
    generateur: ["E = 3 V", "r = 1 Ω"],
    dipoles: [{ type: "electrolyseur", texte: ["électrolyseur", "2 V ; 2 Ω"] }, { type: "resistor", texte: "R = 10 Ω" }],
    courant: "I = ?",
    legende: ["Un circuit série : la loi de Pouillet s'applique"],
  }),
  "physique-probd-caracteristique-exemple": repereGraphique({
    x: [0, 14], y: [100, 112], kx: 24, ky: 16, pasX: 2, pasY: 2, titres: { x: "I (A)", y: "U (V)" },
    elements: [
      { droite: [[0, 110], [12, 104]], couleur: VERT },
      { point: [0, 110], nom: "à vide : E = 110 V", place: [1, -1] },
      { point: [12, 104], nom: "(12 A ; 104 V)", place: [-1, 1] },
    ],
    legende: ["U = E − rI : droite descendante ;", "r = (110 − 104) / 12 = 0,5 Ω"],
  }),
  "physique-probd-diagramme-energie-exemple": (() => {
    const fig = new Figure()
    fig.trait([[0, 0], [130, 0], [130, 80], [0, 80]], { ferme: true, remplir: "#f3f4f6", epaisseur: 2.2 })
    note(fig, [65, 40], "moteur", [0, 0], COULEUR.trait, 18)
    fleche(fig, [-170, 40], [-6, 40], { couleur: BLEU, epaisseur: 4, pointe: 14 })
    note(fig, [-88, 30], ["électrique reçue", "UI = 100 W"], [0, -1], BLEU, 15)
    fleche(fig, [136, 40], [300, 40], { couleur: VERT, epaisseur: 4, pointe: 14 })
    note(fig, [218, 30], ["mécanique (utile)", "E′I = 90 W"], [0, -1], VERT, 15)
    fleche(fig, [65, 86], [65, 170], { couleur: ORANGE, epaisseur: 3, pointe: 12 })
    note(fig, [75, 140], ["chaleur", "r′I² = 10 W"], [1, 0], ORANGE, 15)
    fig.legende(["Ce qui entre = ce qui sort : 100 = 90 + 10"])
    return fig.svg()
  })(),
  "physique-probd-pile-daniell-exemple": pile({
    gauche: { nom: "(−) Zn", couleur: "#9ca3af", solution: "#e5e7eb", ion: "Zn²⁺" },
    droite: { nom: "Cu (+)", couleur: "#c2410c", solution: BLEU_SOL, ion: "Cu²⁺" },
    reactions: [["oxydation :", "Zn → Zn²⁺ + 2e⁻"], ["réduction :", "Cu²⁺ + 2e⁻ → Cu"]],
    legende: ["Les électrons passent par le fil ; dans le pont salin, ce sont des ions"],
  }),
  "physique-probd-appareils-mesure-exemple": (() => {
    const fig = new Figure()
    const R = 140, a0 = (-150 * Math.PI) / 180, a1 = (-30 * Math.PI) / 180
    fig.trait(arc([0, 0], R, a0, a1, 60), { epaisseur: 2.4 })
    for (let v = 0; v <= 100; v += 5) {
      const a = a0 + ((a1 - a0) * v) / 100, d = [Math.cos(a), Math.sin(a)]
      fig.trait([fois(d, R), fois(d, R - (v % 10 ? 8 : 15))], { epaisseur: v % 10 ? 1.2 : 2 })
      if (v % 20 === 0) note(fig, fois(d, R + 14), String(v), [d[0], d[1]], COULEUR.trait, 14, false)
    }
    const a = a0 + ((a1 - a0) * 15) / 100
    fleche(fig, [0, 0], fois([Math.cos(a), Math.sin(a)], R - 18), { couleur: ROUGE, epaisseur: 2.6, pointe: 10 })
    fig.disque([0, 0], 6)
    note(fig, [0, -60], "calibre 30 V", [0, 0], BLEU, 16)
    note(fig, [0, 24], "l'aiguille indique 15", [0, 1], ROUGE, 15)
    fig.legende(["U = calibre × lecture / divisions = 30 × 15 / 100 = 4,5 V"])
    return fig.svg()
  })(),

  // Électromagnétisme
  "physique-probd-solenoide-exemple": (() => {
    const fig = new Figure()
    for (let i = 0; i < 12; i++) fig.trait(Array.from({ length: 41 }, (_, j) => { const t = (j / 40) * 2 * Math.PI; return [i * 22 + 9 * Math.sin(t), 46 * Math.cos(t)] }), { epaisseur: 2, couleur: ORANGE })
    fleche(fig, [-30, 0], [270, 0], { couleur: BLEU, epaisseur: 3, pointe: 12 })
    note(fig, [280, 0], "B", [1, 0], BLEU, 18)
    note(fig, [-40, -30], "face sud", [-1, 0], COULEUR.trait, 14, false)
    note(fig, [290, -30], "face nord", [1, 0], COULEUR.trait, 14, false)
    fleche(fig, [0, 76], [242, 76], { couleur: COULEUR.aide, epaisseur: 1.4, double: true, pointe: 8 })
    note(fig, [121, 82], "ℓ = 25 cm", [0, 1], COULEUR.aide, 15)
    renvoi(fig, [22, -46], [60, -80], "fil de diamètre d = 0,4 mm", { couleur: ORANGE })
    fig.legende(["Spires jointives : N = ℓ / d = 250 / 0,4 = 625 ;", "B = μ₀ (N / ℓ) I, le long de l'axe"])
    return fig.svg()
  })(),
  "physique-probd-flux-exemple": (() => {
    const fig = new Figure()
    fig.trait([[-10, -90], [10, 90]], { epaisseur: 6, couleur: ORANGE })
    note(fig, [-18, -80], ["spires", "(vues de profil)"], [-1, 0], ORANGE, 14)
    const n = unite([90, -10]), b = [Math.cos(-0.65), Math.sin(-0.65)]
    fleche(fig, [0, 0], fois(n, 140), { couleur: VERT, epaisseur: 2.8, pointe: 11 })
    note(fig, fois(n, 152), "n (normale)", [1, 0], VERT, 16)
    fleche(fig, [0, 0], fois(b, 140), { couleur: BLEU, epaisseur: 2.8, pointe: 11 })
    note(fig, fois(b, 152), "B", [1, -0.5], BLEU, 18)
    arcAngle(fig, [0, 0], fois(n, 50), fois(b, 50), "α", 60)
    fig.legende(["Φ = N B S cos α ; si B est parallèle à n, α = 0 et Φ = N B S"])
    return fig.svg()
  })(),
  "physique-probd-fem-induite-exemple": repereGraphique({
    x: [0, 300], y: [0, 4], kx: 1, ky: 40, pasX: 100, pasY: 1, titres: { x: "t (ms)", y: "Φ (Wb)" },
    elements: [
      { segment: [[0, 3], [200, 0]], couleur: VERT }, { segment: [[200, 0], [300, 0]], couleur: VERT },
      { texte: "ΔΦ = −3 Wb en Δt = 0,2 s", en: [110, 1.9], place: [1, -1], couleur: VERT },
    ],
    legende: ["e = −ΔΦ / Δt = +15 V ; i = e / R = 15 / 30 = 0,5 A"],
  }),
  "physique-probd-lenz-exemple": (() => {
    const fig = new Figure()
    fig.trait([[-200, -22], [-130, -22], [-130, 22], [-200, 22]], { ferme: true, remplir: "#dbe6fb", couleur: BLEU, epaisseur: 2 })
    fig.trait([[-130, -22], [-60, -22], [-60, 22], [-130, 22]], { ferme: true, remplir: "#fee2e2", couleur: ROUGE, epaisseur: 2 })
    note(fig, [-165, 0], "N", [0, 0], BLEU, 18); note(fig, [-95, 0], "S", [0, 0], ROUGE, 18)
    fleche(fig, [-150, -42], [-80, -42], { epaisseur: 2.4, pointe: 10 })
    note(fig, [-115, -50], "l'aimant approche", [0, -1], COULEUR.trait, 14)
    for (let i = 0; i < 6; i++) fig.trait(Array.from({ length: 41 }, (_, j) => { const t = (j / 40) * 2 * Math.PI; return [40 + i * 20 + 8 * Math.sin(t), 44 * Math.cos(t)] }), { epaisseur: 2, couleur: ORANGE })
    note(fig, [30, 62], "face sud", [0, 1], ROUGE, 15)
    fleche(fig, [-10, 0], [-48, 0], { couleur: ROUGE, epaisseur: 2.4, pointe: 10 })
    note(fig, [-29, 20], "repousse", [0, 1], ROUGE, 13)
    fig.legende(["Lenz : la bobine présente une face sud au pôle sud qui approche,", "pour le repousser"])
    return fig.svg()
  })(),
  "physique-probd-fem-sinusoidale-exemple": repereGraphique({
    x: [0, 100], y: [-130, 130], kx: 3, ky: 0.9, pasX: 25, pasY: 50, titres: { x: "t (ms)", y: "e (V)" },
    elements: [
      { courbe: Array.from({ length: 201 }, (_, i) => { const t = (i / 200) * 100; return [t, 125.6 * Math.sin(0.0628 * t)] }) },
      { segment: [[0, 125.6], [25, 125.6]], couleur: ORANGE, pointilles: true, texte: "Eₘₐₓ = 125,6 V", a: 1, place: [1, -1] },
    ],
    legende: ["Φ = 2 cos(62,8 t) donne e = −dΦ/dt = 125,6 sin(62,8 t)"],
  }),
  "physique-probd-alternateur-exemple": (() => {
    const fig = new Figure()
    fig.trait([[-60, -14], [0, -14], [0, 14], [-60, 14]], { ferme: true, remplir: "#dbe6fb", couleur: BLEU, epaisseur: 2 })
    fig.trait([[0, -14], [60, -14], [60, 14], [0, 14]], { ferme: true, remplir: "#fee2e2", couleur: ROUGE, epaisseur: 2 })
    note(fig, [-30, 0], "S", [0, 0], BLEU, 16); note(fig, [30, 0], "N", [0, 0], ROUGE, 16)
    const tour = arc([0, 0], 78, -2.4, -0.7, 30)
    fig.trait(tour, { epaisseur: 2.2 })
    fleche(fig, tour.at(-2), tour.at(-1), { epaisseur: 2.2, pointe: 10 })
    note(fig, [0, -96], "rotor (aimant qui tourne)", [0, -1], COULEUR.trait, 14)
    for (let i = 0; i < 5; i++) fig.trait(Array.from({ length: 41 }, (_, j) => { const t = (j / 40) * 2 * Math.PI; return [120 + i * 14 + 6 * Math.sin(t), 36 * Math.cos(t)] }), { epaisseur: 2, couleur: ORANGE })
    note(fig, [148, 54], "stator (bobine)", [0, 1], ORANGE, 14)
    fig.trait([[186, -30], [240, -30], [240, -14]], { epaisseur: 2 }); fig.trait([[186, 30], [240, 30], [240, 14]], { epaisseur: 2 })
    cercle(fig, [240, 0], 14, { remplir: "#fef9c3", epaisseur: 2 })
    fig.trait([[230, -10], [250, 10]], { epaisseur: 2 }); fig.trait([[230, 10], [250, -10]], { epaisseur: 2 })
    note(fig, [258, 0], "lampe", [1, 0], COULEUR.trait, 14)
    fig.legende(["L'aimant qui tourne fait varier le flux : la lampe brille ;", "à l'arrêt, le flux ne varie plus : elle s'éteint"])
    return fig.svg()
  })(),
  "physique-probd-laplace-exemple": (() => {
    const fig = new Figure()
    for (let x = -140; x <= 140; x += 40) for (let y = -80; y <= 80; y += 40) if (x < -20 || x > 100) note(fig, [x, y], "×", [0, 0], "#93c5fd", 18, false)
    note(fig, [110, -100], "B vers l'arrière", [1, 0], BLEU, 14)
    fig.trait([[0, -90], [0, 90]], { epaisseur: 6, couleur: "#4b5563" })
    fleche(fig, [14, 40], [14, -40], { couleur: ROUGE, epaisseur: 2.4, pointe: 10 })
    note(fig, [22, 0], "I", [1, 0], ROUGE, 18)
    fleche(fig, [-4, 0], [-110, 0], { couleur: VERT, epaisseur: 3.4, pointe: 13 })
    note(fig, [-60, -10], "F", [0, -1], VERT, 20)
    fleche(fig, [60, -90], [60, 90], { couleur: COULEUR.aide, epaisseur: 1.2, double: true, pointe: 7 })
    note(fig, [66, 50], "L = 4 cm", [1, 0], COULEUR.aide, 14)
    fig.legende(["F = B I L sin θ = 0,5 × 1 × 0,04 × 1 = 0,02 N,", "perpendiculaire à la tige et au champ"])
    return fig.svg()
  })(),

  // Électrostatique
  "physique-probd-champ-exemple": (() => {
    const fig = new Figure()
    for (const x of [-150, 150]) { cercle(fig, [x, 0], 18, { remplir: "#fee2e2", couleur: ROUGE, epaisseur: 2 }); note(fig, [x, 0], "+q", [0, 0], ROUGE, 15) }
    fig.trait([[-132, 0], [132, 0]], { couleur: COULEUR.aide, epaisseur: 1.2, pointilles: true })
    fig.disque([0, 0], 4.5)
    nom(fig, [0, 0], "M", [-1, -0.6])
    fleche(fig, [0, -16], [90, -16], { couleur: BLEU, epaisseur: 2.6, pointe: 10 })
    note(fig, [45, -26], "E₁ (dû à la charge de gauche)", [0, -1], BLEU, 13)
    fleche(fig, [0, 16], [-90, 16], { couleur: VERT, epaisseur: 2.6, pointe: 10 })
    note(fig, [-45, 26], "E₂ (dû à celle de droite)", [0, 1], VERT, 13)
    fig.legende(["Même intensité, sens opposés : E₁ + E₂ = 0 au milieu"])
    return fig.svg()
  })(),
  "physique-probd-plaques-exemple": (() => {
    const fig = new Figure()
    fig.trait([[-150, -70], [150, -70]], { epaisseur: 6, couleur: ROUGE })
    fig.trait([[-150, 70], [150, 70]], { epaisseur: 6, couleur: BLEU })
    note(fig, [-160, -70], "+", [-1, 0], ROUGE, 22); note(fig, [-160, 70], "−", [-1, 0], BLEU, 22)
    for (const x of [-120, 120]) fleche(fig, [x, -60], [x, 60], { couleur: COULEUR.aide, epaisseur: 2, pointe: 10 })
    note(fig, [-114, 0], "E", [1, 0], COULEUR.aide, 18)
    cercle(fig, [20, 20], 13, { remplir: "#dbe6fb", couleur: BLEU, epaisseur: 2 })
    note(fig, [20, 20], "−", [0, 0], BLEU, 18)
    fleche(fig, [20, 5], [20, -48], { couleur: VERT, epaisseur: 3, pointe: 11 })
    note(fig, [30, -30], "F", [1, 0], VERT, 18)
    fleche(fig, [175, -70], [175, 70], { couleur: COULEUR.aide, epaisseur: 1.2, double: true, pointe: 7 })
    note(fig, [183, 0], ["d = 10 cm", "U = 600 V"], [1, 0], COULEUR.aide, 14)
    fig.legende(["E = U / d = 600 / 0,1 = 6000 V/m, du + vers le − ;", "sur une charge négative, F est opposée à E"])
    return fig.svg()
  })(),

  // Énergie mécanique
  "physique-probd-forces-exemple": (() => {
    const fig = new Figure()
    const { u, n, centre, H } = planIncline(fig, { alpha: 30, long: 320, s: 150 })
    fleche(fig, centre, plus(centre, [0, 80]), { couleur: ROUGE, epaisseur: 2.8, pointe: 10 })
    note(fig, plus(centre, [6, 70]), "P", [1, 0], ROUGE, 18)
    fleche(fig, centre, plus(centre, fois(n, 70)), { couleur: BLEU, epaisseur: 2.8, pointe: 10 })
    note(fig, plus(centre, fois(n, 80)), "R", [0, -1], BLEU, 18)
    fleche(fig, plus(centre, fois(u, -18)), plus(centre, fois(u, -80)), { couleur: ORANGE, epaisseur: 2.8, pointe: 10 })
    note(fig, plus(centre, fois(u, -90)), "f", [-1, -0.3], ORANGE, 18)
    fleche(fig, plus(centre, plus(fois(u, 30), fois(n, 30))), plus(centre, plus(fois(u, 90), fois(n, 30))), { epaisseur: 1.6, pointe: 8 })
    note(fig, plus(centre, plus(fois(u, 70), fois(n, 44))), "sens du mouvement", [0.2, -1], COULEUR.trait, 13, false)
    fig.legende(["Poids, réaction, frottement : la vitesse n'est pas une force ;", "en montée de 20 cm, W(P) = −mgh = −1 J"])
    return fig.svg()
  })(),
  "physique-probd-tec-exemple": (() => {
    const fig = new Figure()
    const { u, H, a } = planIncline(fig, { alpha: 60, long: 260, s: 10, bloc: 30 })
    const haut = fois(u, 200)
    fig.trait([haut, [haut[0], 0]], { couleur: ORANGE, epaisseur: 2, pointilles: true })
    note(fig, [haut[0] + 8, haut[1] / 2], "h = L sin α", [1, 0], ORANGE, 15)
    fleche(fig, plus(fois(u, 10), [-12, -30]), plus(fois(u, 200), [-12, -30]), { couleur: COULEUR.aide, epaisseur: 1.4, double: true, pointe: 8 })
    note(fig, plus(fois(u, 105), [-30, -36]), "L", [-1, 0], COULEUR.aide, 17)
    note(fig, [20, 22], "vA = 5 m/s", [1, 1], BLEU, 15)
    note(fig, plus(haut, [-34, -10]), "v = 0", [-1, -1], BLEU, 15)
    fig.legende(["0 − ½ m vA² = −m g L sin α, donc L = vA² / (2 g sin α) ≈ 1,44 m"])
    return fig.svg()
  })(),
  "physique-probd-tec-exercice": (() => {
    const fig = new Figure()
    const { u } = planIncline(fig, { alpha: 12, long: 380, s: 330, bloc: 30 })
    note(fig, plus(fois(u, 345), [0, -44]), "départ : v = 0", [0, -1], BLEU, 15)
    note(fig, [10, 22], "arrivée : v = 6 m/s", [1, 1], BLEU, 15)
    fleche(fig, plus(fois(u, 0), [0, -62]), plus(fois(u, 330), [0, -62]), { couleur: COULEUR.aide, epaisseur: 1.4, double: true, pointe: 8 })
    note(fig, plus(fois(u, 165), [0, -70]), "d = ?", [0, -1], ROUGE, 16)
    fig.legende(["Sans frottement : seul le poids travaille"])
    return fig.svg()
  })(),
  "physique-probd-pendule-exemple": (() => {
    const fig = new Figure()
    const L = 200, t = Math.PI / 3, M = [L * Math.sin(t), L * Math.cos(t)]
    fig.trait([[-40, 0], [140, 0]], { epaisseur: 3 })
    fig.trait([[0, 0], [0, L]], { couleur: COULEUR.aide, epaisseur: 1.4, pointilles: true })
    fig.trait([[0, 0], M], { epaisseur: 2.2 })
    cercle(fig, M, 12, { remplir: "#dbe6fb", couleur: BLEU, epaisseur: 2 })
    cercle(fig, [0, L], 12, { couleur: COULEUR.aide, epaisseur: 1.4, pointilles: true })
    arcAngle(fig, [0, 0], [0, 60], M, "60°", 56)
    fig.trait([M, [-30, M[1]]], { couleur: ORANGE, epaisseur: 1.4, pointilles: true })
    fig.trait([[-30, L], [0, L]], { couleur: ORANGE, epaisseur: 1.4, pointilles: true })
    fleche(fig, [-24, M[1]], [-24, L], { couleur: ORANGE, epaisseur: 2, double: true, pointe: 8 })
    note(fig, [-32, (M[1] + L) / 2], "h = L(1 − cos θ)", [-1, 0], ORANGE, 15)
    note(fig, fois(M, 0.5), "L = 2 m", [1, -0.3], COULEUR.trait, 15)
    fig.legende(["h = 2 × (1 − 0,5) = 1 m ; Eₚ = m g h = 50 × 10 × 1 = 500 J"])
    return fig.svg()
  })(),

  // Chaleur et rayonnement
  "physique-probd-chaleur-exemple": repereGraphique({
    x: [0, 12], y: [0, 400], kx: 28, ky: 0.5, pasX: 2, pasY: 100, titres: { x: "temps", y: "θ (°C)" },
    elements: [
      { segment: [[0, 25], [6, 327]] }, { segment: [[6, 327], [10, 327]], couleur: ORANGE }, { segment: [[10, 327], [12, 390]], couleur: COULEUR.aide, pointilles: true },
      { texte: "Q₁ = m c Δθ", en: [3.2, 176], place: [1, 0.4], couleur: VERT },
      { texte: "fusion : Q₂ = m L", en: [8, 327], place: [0, -1], couleur: ORANGE },
      { texte: "327 °C", en: [0.3, 327], place: [1, -1], couleur: COULEUR.aide, gras: false },
    ],
    legende: ["Chauffer jusqu'à 327 °C, puis fondre à température constante :", "Q = 7,8 + 5,2 ≈ 13 kJ"],
  }),
  "physique-probd-photon-exemple": (() => {
    const fig = new Figure()
    const k = 0.8, x = (l) => (l - 380) * k
    const bandes = [[380, 450, "#7c3aed"], [450, 490, "#2563eb"], [490, 560, "#16a34a"], [560, 590, "#facc15"], [590, 630, "#f97316"], [630, 750, "#dc2626"], [750, 830, "#d1d5db"]]
    for (const [a, b, c] of bandes) fig.trait([[x(a), 0], [x(b), 0], [x(b), 40], [x(a), 40]], { ferme: true, remplir: c, couleur: c, epaisseur: 1 })
    for (const l of [400, 800]) { fig.trait([[x(l), -8], [x(l), 48]], { epaisseur: 2.4 }); note(fig, [x(l), 56], `${l} nm`, [0, 1], COULEUR.trait, 15) }
    note(fig, [x(790), 20], "IR", [0, 0], COULEUR.trait, 13)
    fleche(fig, [x(780), -24], [x(420), -24], { couleur: ROUGE, epaisseur: 2.4, pointe: 10 })
    note(fig, [x(600), -32], "énergie du photon plus grande", [0, -1], ROUGE, 15)
    fig.legende(["E = h c / λ : 400 nm donne deux fois plus d'énergie que 800 nm"])
    return fig.svg()
  })(),
  "physique-probd-wien-exemple": repereGraphique({
    x: [0, 40], y: [0, 1.1], kx: 9, ky: 160, pasX: 5, pasY: 0.5, titres: { x: "λ (µm)", y: "intensité" },
    elements: [
      { courbe: Array.from({ length: 391 }, (_, i) => { const l = 1 + i * 0.1, f = (v) => v ** -5 / (Math.exp(49.1 / v) - 1); return [l, f(l) / f(9.9)] }) },
      { segment: [[9.9, 0], [9.9, 1]], couleur: ORANGE, pointilles: true },
      { texte: "λmax ≈ 9,9 µm", en: [10.5, 1.02], place: [1, 0], couleur: ORANGE },
      { texte: "infrarouge", en: [24, 0.55], place: [0, 0], couleur: COULEUR.aide, gras: false },
    ],
    legende: ["La Terre (293 K) : λmax = 2,898 × 10⁻³ / 293 ≈ 9,9 µm"],
  }),
  "physique-probd-spectres-exemple": (() => {
    const fig = new Figure()
    const k = 0.8, x = (l) => (l - 380) * k
    const bandes = [[380, 450, "#7c3aed"], [450, 490, "#2563eb"], [490, 560, "#16a34a"], [560, 590, "#facc15"], [590, 630, "#f97316"], [630, 750, "#dc2626"]]
    for (const [a, b, c] of bandes) fig.trait([[x(a), 0], [x(b), 0], [x(b), 34], [x(a), 34]], { ferme: true, remplir: c, couleur: c, epaisseur: 1 })
    note(fig, [x(750) + 12, 17], "spectre continu (lumière blanche)", [1, 0], COULEUR.trait, 15)
    fig.trait([[x(380), 70], [x(750), 70], [x(750), 104], [x(380), 104]], { ferme: true, remplir: "#111827", couleur: "#111827", epaisseur: 1 })
    fig.trait([[x(589), 70], [x(589), 104]], { couleur: "#facc15", epaisseur: 4 })
    note(fig, [x(750) + 12, 87], "spectre de raies du sodium", [1, 0], COULEUR.trait, 15)
    note(fig, [x(589), 112], "589 nm", [0, 1], COULEUR.trait, 14)
    fig.legende(["Un gaz excité, sous faible pression, donne des raies"])
    return fig.svg()
  })(),

  // Mesures et démarche
  "physique-probd-incertitude-exemple": (() => {
    const fig = new Figure()
    const x = (v) => (v - 7.0) * 600
    fig.trait([[x(6.95), 0], [x(7.65), 0]], { couleur: COULEUR.aide, epaisseur: 1.6 })
    for (let v = 7.0; v <= 7.6001; v += 0.1) { fig.trait([[x(v), -6], [x(v), 6]], { couleur: COULEUR.aide, epaisseur: 1.4 }); note(fig, [x(v), 12], v.toFixed(1).replace(".", ","), [0, 1], COULEUR.aide, 14, false) }
    fig.trait([[x(7.1), -24], [x(7.5), -24]], { couleur: VERT, epaisseur: 6 })
    fig.disque([x(7.3), -24], 6, ROUGE)
    note(fig, [x(7.3), -36], "mesure 7,3 Ω", [0, -1], ROUGE, 15)
    note(fig, [x(7.1), -36], "7,1", [0, -1], VERT, 15); note(fig, [x(7.5), -36], "7,5", [0, -1], VERT, 15)
    fig.legende(["R = (7,3 ± 0,2) Ω : la valeur est estimée entre 7,1 et 7,5 Ω"])
    return fig.svg()
  })(),
  "physique-probd-situation-probleme-exemple": blocs({
    parLigne: 3, largeur: 160, hauteur: 62, ecart: 38,
    etapes: [
      { titre: "Reformuler", texte: "que faut-il calculer ?" },
      { titre: "Données", texte: "utiles, en unités SI" },
      { titre: "Loi", texte: "et ses conditions", couleur: BLEU },
      { titre: "Calcul", texte: "formule, valeur, unité", couleur: BLEU },
      { titre: "Comparer", texte: "à la valeur annoncée", couleur: ORANGE },
      { titre: "Conclure", texte: "une phrase qui répond", couleur: VERT },
    ],
    legende: ["Vitesse mesurée 2,5 m/s < 3 m/s calculée : des frottements s'exercent"],
  }),
})

ecrireFigures(FIGURES, DOSSIER)
