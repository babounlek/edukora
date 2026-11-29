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
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")

const COULEUR = { trait: "#1f2a37", hyp: "#0f7a4f", adj: "#b45309", opp: "#1d4ed8", aide: "#6b7280", grille: "#e5e7eb" }
const SERIF = "Georgia, 'Times New Roman', serif"
const SANS = "Arial, Helvetica, sans-serif"

// ---------------------------------------------------------------- outils
const r1 = (v) => Math.round(v * 10) / 10
const sous = (p, q) => [p[0] - q[0], p[1] - q[1]]
const plus = (p, q) => [p[0] + q[0], p[1] + q[1]]
const fois = (p, k) => [p[0] * k, p[1] * k]
const norme = (p) => Math.hypot(p[0], p[1])
const unite = (p) => fois(p, 1 / norme(p))
const echapper = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Une figure : on y pose des traits et des textes en pixels (y vers le bas), puis on cadre sur ce qui est dessiné. */
class Figure {
  constructor() {
    this.elements = []
    this.boite = [Infinity, Infinity, -Infinity, -Infinity]
  }
  etendre(x, y) {
    const b = this.boite
    this.boite = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]
  }
  trait(points, { couleur = COULEUR.trait, epaisseur = 2.2, pointilles = false, ferme = false, remplir = "none" } = {}) {
    points.forEach(([x, y]) => this.etendre(x, y))
    const d = points.map(([x, y], i) => `${i ? "L" : "M"}${r1(x)} ${r1(y)}`).join("") + (ferme ? "Z" : "")
    this.elements.push(`<path d="${d}" fill="${remplir}" stroke="${couleur}" stroke-width="${epaisseur}" stroke-linejoin="round"` +
      ` stroke-linecap="round"${pointilles ? ' stroke-dasharray="6 5"' : ""}/>`)
  }
  disque([x, y], rayon, couleur = COULEUR.trait) {
    this.etendre(x - rayon, y - rayon)
    this.etendre(x + rayon, y + rayon)
    this.elements.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${rayon}" fill="${couleur}"/>`)
  }
  /**
   * Un texte posé près de (x, y), écarté dans la direction (nx, ny) : il ne recouvre jamais le point ni le trait.
   * Plusieurs lignes possibles ; la largeur est estimée pour le cadrage.
   */
  texte([x, y], lignes, { nx = 0, ny = 0, taille = 17, police = SANS, couleur = COULEUR.trait, gras = false, italique = false } = {}) {
    lignes = [].concat(lignes)
    const hauteurLigne = taille * 1.18
    const ancre = nx > 0.35 ? "start" : nx < -0.35 ? "end" : "middle"
    let premiere
    if (ny > 0.35) premiere = y + taille * 0.82
    else if (ny < -0.35) premiere = y - 3 - (lignes.length - 1) * hauteurLigne
    else premiere = y - ((lignes.length - 1) * hauteurLigne) / 2 + taille * 0.34
    lignes.forEach((ligne, i) => {
      const largeur = [...ligne].length * taille * (italique ? 0.5 : 0.56)
      const x0 = ancre === "start" ? x : ancre === "end" ? x - largeur : x - largeur / 2
      const base = premiere + i * hauteurLigne
      this.etendre(x0, base - taille * 0.8)
      this.etendre(x0 + largeur, base + taille * 0.25)
    })
    const style = `font-family="${police}" font-size="${taille}" fill="${couleur}" text-anchor="${ancre}"` +
      (gras ? ' font-weight="bold"' : "") + (italique ? ' font-style="italic"' : "")
    const spans = lignes.map((l, i) => `<tspan x="${r1(x)}" y="${r1(premiere + i * hauteurLigne)}">${echapper(l)}</tspan>`).join("")
    this.elements.push(`<text ${style}>${spans}</text>`)
  }
  /** Une légende sous tout le reste, centrée. */
  legende(lignes) {
    this.aLegende = [].concat(lignes)
  }
  svg() {
    let [x0, y0, x1, y1] = this.boite
    if (this.aLegende) {
      const milieu = (x0 + x1) / 2
      this.texte([milieu, y1 + 14], this.aLegende, { ny: 1, taille: 15, couleur: "#374151" })
      ;[x0, y0, x1, y1] = this.boite
    }
    const m = 8
    const [l, h] = [Math.ceil(x1 - x0 + 2 * m), Math.ceil(y1 - y0 + 2 * m)]
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${h}" viewBox="${r1(x0 - m)} ${r1(y0 - m)} ${l} ${h}">` +
      `<rect x="${r1(x0 - m)}" y="${r1(y0 - m)}" width="${l}" height="${h}" fill="#ffffff"/>${this.elements.join("")}</svg>\n`
  }
}

/** Passe des centimètres de l'énoncé (y vers le haut) aux pixels (y vers le bas). */
const repere = (k) => (p) => [p[0] * k, -p[1] * k]

/** Le petit carré de l'angle droit en V, entre les directions de P et de Q. */
function angleDroit(fig, V, P, Q, cote = 13) {
  const u = fois(unite(sous(P, V)), cote)
  const w = fois(unite(sous(Q, V)), cote)
  fig.trait([plus(V, u), plus(plus(V, u), w), plus(V, w)], { epaisseur: 1.6 })
}

/**
 * L'arc d'un angle en V (entre P et Q), et son étiquette sur la bissectrice. Un angle trop fermé n'a pas la place de son
 * étiquette : elle passe alors au-delà du côté VQ, hors du triangle (hors = true).
 */
function arcAngle(fig, V, P, Q, etiquette, rayon = 34, hors = false) {
  const a = Math.atan2(P[1] - V[1], P[0] - V[0])
  const b = Math.atan2(Q[1] - V[1], Q[0] - V[0])
  let delta = b - a
  while (delta > Math.PI) delta -= 2 * Math.PI
  while (delta < -Math.PI) delta += 2 * Math.PI
  const points = Array.from({ length: 21 }, (_, i) => {
    const t = a + (delta * i) / 20
    return [V[0] + rayon * Math.cos(t), V[1] + rayon * Math.sin(t)]
  })
  fig.trait(points, { epaisseur: 2, couleur: "#b91c1c" })
  const milieu = hors ? a + delta + Math.sign(delta) * 0.35 : a + delta / 2
  const dir = [Math.cos(milieu), Math.sin(milieu)]
  if (etiquette) fig.texte(plus(V, fois(dir, rayon + 12)), etiquette, { nx: dir[0], ny: dir[1], taille: 19, gras: true, couleur: "#b91c1c" })
}

/** Le nom d'un point, écarté du centre de la figure. */
function nomPoint(fig, nom, P, centre, ecart = 13) {
  const dir = unite(sous(P, centre))
  fig.texte(plus(P, fois(dir, ecart)), nom, { nx: dir[0], ny: dir[1], taille: 21, police: SERIF, italique: true })
}

/** La normale d'un segment, tournée vers l'extérieur (à l'opposé du centre) ou vers l'intérieur. */
function normale(P, Q, centre, dehors = true) {
  const d = unite(sous(Q, P))
  let n = [-d[1], d[0]]
  const m = fois(plus(P, Q), 0.5)
  const versCentre = sous(centre, m)
  if ((n[0] * versCentre[0] + n[1] * versCentre[1] > 0) === dehors) n = fois(n, -1)
  return n
}

/** L'étiquette d'un côté, posée au milieu, à l'extérieur (ou à l'intérieur) de la figure. */
function etiquetteCote(fig, P, Q, centre, lignes, { couleur = COULEUR.trait, dehors = true, ecart = 9, gras = false } = {}) {
  const n = normale(P, Q, centre, dehors)
  const m = fois(plus(P, Q), 0.5)
  fig.texte(plus(m, fois(n, ecart)), lignes, { nx: n[0], ny: n[1], couleur, gras })
}

/** Une cote : un trait parallèle au segment, écarté vers l'extérieur, avec ses petits traits d'extrémité et sa longueur. */
function cote(fig, P, Q, centre, texte, ecart = 30) {
  const n = normale(P, Q, centre, true)
  const [P2, Q2] = [plus(P, fois(n, ecart)), plus(Q, fois(n, ecart))]
  fig.trait([plus(P, fois(n, 6)), plus(P2, fois(n, 5))], { couleur: COULEUR.aide, epaisseur: 1 })
  fig.trait([plus(Q, fois(n, 6)), plus(Q2, fois(n, 5))], { couleur: COULEUR.aide, epaisseur: 1 })
  const d = unite(sous(Q, P))
  fig.trait([P2, Q2], { couleur: COULEUR.aide, epaisseur: 1.3 })
  for (const X of [P2, Q2]) fig.trait([plus(X, fois(plus(d, n), 5)), plus(X, fois(plus(d, n), -5))], { couleur: COULEUR.aide, epaisseur: 1.3 })
  fig.texte(plus(fois(plus(P2, Q2), 0.5), fois(n, 7)), texte, { nx: n[0], ny: n[1] })
}

/** Deux petits chevrons au milieu d'un segment : le signe des droites parallèles. */
function chevrons(fig, P, Q, couleur = COULEUR.trait) {
  const d = unite(sous(Q, P))
  const n = [-d[1], d[0]]
  const m = fois(plus(P, Q), 0.5)
  for (const decalage of [-5, 5]) {
    const c = plus(m, fois(d, decalage))
    fig.trait([plus(plus(c, fois(d, -6)), fois(n, 6)), c, plus(plus(c, fois(d, -6)), fois(n, -6))], { couleur, epaisseur: 2 })
  }
}

// ---------------------------------------------------------------- figures

/** Un triangle rectangle : sommets en cm, angle droit, côtés étiquetés (et colorés), angle cherché. */
function triangleRectangle({ points, droit, cotes, angle, k, legende }) {
  const fig = new Figure()
  const px = Object.fromEntries(Object.entries(points).map(([nom, p]) => [nom, repere(k)(p)]))
  const centre = fois(Object.values(px).reduce(plus), 1 / 3)
  const [a, b, c] = Object.keys(px)
  for (const [P, Q] of [[a, b], [b, c], [c, a]]) {
    const def = cotes.find((s) => s.cote === P + Q || s.cote === Q + P)
    fig.trait([px[P], px[Q]], { couleur: def?.couleur ?? COULEUR.trait, epaisseur: def?.couleur ? 3.2 : 2.4 })
  }
  const autres = Object.keys(px).filter((n) => n !== droit)
  angleDroit(fig, px[droit], px[autres[0]], px[autres[1]])
  if (angle) {
    const [P, Q] = Object.keys(px).filter((n) => n !== angle.en)
    // L'arc part du côté de l'angle droit (P) vers l'hypoténuse (Q) : une étiquette « hors » sort par l'hypoténuse.
    const [deCote, versHyp] = P === droit ? [P, Q] : [Q, P]
    arcAngle(fig, px[angle.en], px[deCote], px[versHyp], angle.texte, angle.rayon ?? 34, angle.hors)
  }
  for (const s of cotes) {
    etiquetteCote(fig, px[s.cote[0]], px[s.cote[1]], centre, s.texte, { couleur: s.couleur ?? COULEUR.trait, gras: !!s.couleur })
  }
  for (const nom of Object.keys(px)) nomPoint(fig, nom, px[nom], centre)
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * La situation de Thalès : M sur [AB], N sur [AC], (MN) // (BC). L'inconnue s'écrit du côté où il y a la place :
 * sous (MN) quand le petit triangle est petit, au-dessus sinon.
 */
function thales({ A, B, C, t, noms, k, longueurs, inconnue, inconnueDessous }) {
  const fig = new Figure()
  const p = repere(k)
  const [a, b, c] = [p(A), p(B), p(C)]
  const m = plus(a, fois(sous(b, a), t))
  const n = plus(a, fois(sous(c, a), t))
  const centre = fois(plus(plus(a, b), c), 1 / 3)
  fig.trait([a, b, c], { ferme: true, epaisseur: 2.4 })
  fig.trait([m, n], { couleur: COULEUR.hyp, epaisseur: 3 })
  // Les chevrons des parallèles, près de l'extrémité droite : le milieu reste aux longueurs.
  chevrons(fig, plus(m, fois(sous(n, m), 0.6)), n, COULEUR.hyp)
  chevrons(fig, plus(b, fois(sous(c, b), 0.6)), c, COULEUR.hyp)
  for (const X of [m, n]) fig.disque(X, 3.2)
  // Les longueurs du sommet : la petite à l'intérieur, la grande en cote à l'extérieur.
  // La petite longueur (AM) contre son côté, à l'extérieur ; la cote de AB passe plus loin, au-delà.
  etiquetteCote(fig, a, m, centre, longueurs.petit, { ecart: 8 })
  cote(fig, a, b, centre, longueurs.grand1, 60)
  if (longueurs.grand2) cote(fig, a, c, centre, longueurs.grand2, 42)
  etiquetteCote(fig, b, c, centre, longueurs.base, { ecart: 10 })
  const ouInconnue = plus(plus(m, fois(sous(n, m), 0.32)), [0, inconnueDessous ? 5 : -5])
  fig.texte(ouInconnue, inconnue, { ny: inconnueDessous ? 1 : -1, taille: 18, gras: true, couleur: COULEUR.hyp })
  nomPoint(fig, noms[0], a, centre)
  nomPoint(fig, noms[1], b, centre)
  nomPoint(fig, noms[2], c, centre)
  // M et N : à côté du point, vers l'extérieur du grand triangle.
  for (const [nom, X, P, Q] of [[noms[3], m, a, b], [noms[4], n, a, c]]) {
    const dir = normale(P, Q, centre, true)
    fig.texte(plus(X, fois(dir, 12)), nom, { nx: dir[0], ny: dir[1], taille: 21, police: SERIF, italique: true })
  }
  return fig.svg()
}

/** Une pyramide à base carrée en perspective cavalière : arêtes cachées en pointillés, hauteur h en pointillés. */
function pyramide({ cote: a, hauteur: h, k, legende }) {
  const fig = new Figure()
  const p = repere(k)
  const fuite = (40 * Math.PI) / 180
  const d = 0.5 * a
  const [ux, uy] = [d * Math.cos(fuite), d * Math.sin(fuite)]
  const P0 = p([0, 0]), P1 = p([a, 0]), P2 = p([a + ux, uy]), P3 = p([ux, uy])
  const O = fois(plus(P0, P2), 0.5)
  const S = plus(O, [0, -h * k])
  for (const [X, Y] of [[P0, P1], [P1, P2], [S, P0], [S, P1], [S, P2]]) fig.trait([X, Y], { epaisseur: 2.4 })
  for (const [X, Y] of [[P2, P3], [P3, P0], [S, P3]]) fig.trait([X, Y], { pointilles: true, epaisseur: 1.8, couleur: COULEUR.aide })
  fig.trait([S, O], { pointilles: true, epaisseur: 2.4, couleur: COULEUR.hyp })
  fig.disque(O, 3)
  angleDroit(fig, O, S, fois(plus(P0, P1), 0.5), 11)
  fig.texte(plus(fois(plus(S, O), 0.5), [-7, 0]), "h", { nx: -1, taille: 21, police: SERIF, italique: true, couleur: COULEUR.hyp, gras: true })
  fig.texte(plus(fois(plus(P0, P1), 0.5), [0, 8]), `${a} cm`, { ny: 1 })
  fig.texte(plus(fois(plus(P1, P2), 0.5), [8, 4]), `${a} cm`, { nx: 1 })
  fig.legende(legende)
  return fig.svg()
}

/** Un repère avec deux points et la droite qui les joint. */
function droite({ A, B, k, x: [xmin, xmax], y: [ymin, ymax], places }) {
  const fig = new Figure()
  const p = repere(k)
  for (let x = xmin; x <= xmax; x++) fig.trait([p([x, ymin - 0.4]), p([x, ymax + 0.4])], { couleur: COULEUR.grille, epaisseur: 1 })
  for (let y = ymin; y <= ymax; y++) fig.trait([p([xmin - 0.4, y]), p([xmax + 0.4, y])], { couleur: COULEUR.grille, epaisseur: 1 })
  const fleche = (bout, dir) => {
    const n = [-dir[1], dir[0]]
    fig.trait([plus(plus(bout, fois(dir, -9)), fois(n, 5)), bout, plus(plus(bout, fois(dir, -9)), fois(n, -5))], { couleur: COULEUR.aide, epaisseur: 1.6 })
  }
  fig.trait([p([xmin - 0.4, 0]), p([xmax + 0.6, 0])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fig.trait([p([0, ymin - 0.4]), p([0, ymax + 0.6])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fleche(p([xmax + 0.6, 0]), [1, 0])
  fleche(p([0, ymax + 0.6]), [0, -1])
  for (let x = xmin; x <= xmax; x++) if (x) fig.texte(plus(p([x, 0]), [0, 6]), String(x), { ny: 1, taille: 13, couleur: COULEUR.aide })
  for (let y = ymin; y <= ymax; y++) if (y) fig.texte(plus(p([0, y]), [-6, 0]), String(y), { nx: -1, taille: 13, couleur: COULEUR.aide })
  fig.texte(plus(p([0, 0]), [-6, 6]), "O", { nx: -1, ny: 1, taille: 15, police: SERIF, italique: true, couleur: COULEUR.aide })
  // La droite traverse tout le cadre.
  const dir = unite(sous(B, A))
  const bornes = (t) => plus(A, fois(dir, t))
  const dedans = (q) => q[0] >= xmin - 0.4 && q[0] <= xmax + 0.4 && q[1] >= ymin - 0.4 && q[1] <= ymax + 0.4
  let t0 = 0, t1 = 0
  while (dedans(bornes(t0 - 0.05))) t0 -= 0.05
  while (dedans(bornes(t1 + 0.05))) t1 += 0.05
  fig.trait([p(bornes(t0)), p(bornes(t1))], { couleur: COULEUR.hyp, epaisseur: 2.8 })
  for (const [nom, X, [nx, ny]] of [["A", A, places.A], ["B", B, places.B]]) {
    fig.disque(p(X), 4.5)
    fig.texte(plus(p(X), [nx * 10, ny * 10]), `${nom}(${X[0]} ; ${X[1]})`, { nx, ny, taille: 17, gras: true })
  }
  return fig.svg()
}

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
}

mkdirSync(DOSSIER, { recursive: true })
for (const [nom, svg] of Object.entries(FIGURES)) writeFileSync(resolve(DOSSIER, `${nom}.svg`), svg, "utf8")
console.log(`${Object.keys(FIGURES).length} figures dans ${DOSSIER}`)
if (process.argv.includes("--apercu")) {
  const page = `<!doctype html><meta charset="utf-8"><body style="margin:16px;background:#eef2f0;font:14px Arial">` +
    Object.entries(FIGURES).map(([nom, svg]) => `<figure style="display:inline-block;margin:8px;padding:8px;background:#fff;border-radius:8px;vertical-align:top">${svg}<figcaption>${nom}</figcaption></figure>`).join("") +
    "</body>"
  const sortie = process.argv[process.argv.indexOf("--apercu") + 1]
  writeFileSync(sortie && !sortie.startsWith("--") ? sortie : resolve(DOSSIER, "apercu.html"), page, "utf8")
}
