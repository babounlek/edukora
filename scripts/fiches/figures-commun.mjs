// Les outils de dessin des figures de Fiches EduKora (toutes matières) : une figure se pose en pixels, se cadre sur ce
// qui est dessiné et sort en SVG autonome (ni police web, ni image, ni lien : le site refuse sinon, voir
// memos.models.valider_figure). Les générateurs de chaque matière (figures-<matiere>-<examen>.mjs) les importent.
//
// Règles de dessin : traits sombres sur fond blanc ; noms des points en italique à serif, longueurs en sans-serif ;
// l'inconnue est un « ? » ; quand la fiche nomme des éléments (opposé, adjacent, hypoténuse), chacun a sa couleur.
import { writeFileSync } from "node:fs"

export const COULEUR = { trait: "#1f2a37", hyp: "#0f7a4f", adj: "#b45309", opp: "#1d4ed8", aide: "#6b7280", grille: "#e5e7eb" }
export const SERIF = "Georgia, 'Times New Roman', serif"
export const SANS = "Arial, Helvetica, sans-serif"

// ---------------------------------------------------------------- outils
export const r1 = (v) => Math.round(v * 10) / 10
export const sous = (p, q) => [p[0] - q[0], p[1] - q[1]]
export const plus = (p, q) => [p[0] + q[0], p[1] + q[1]]
export const fois = (p, k) => [p[0] * k, p[1] * k]
export const norme = (p) => Math.hypot(p[0], p[1])
export const unite = (p) => fois(p, 1 / norme(p))
export const echapper = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Une figure : on y pose des traits et des textes en pixels (y vers le bas), puis on cadre sur ce qui est dessiné. */
export class Figure {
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
export const repere = (k) => (p) => [p[0] * k, -p[1] * k]

/** Le petit carré de l'angle droit en V, entre les directions de P et de Q. */
export function angleDroit(fig, V, P, Q, cote = 13) {
  const u = fois(unite(sous(P, V)), cote)
  const w = fois(unite(sous(Q, V)), cote)
  fig.trait([plus(V, u), plus(plus(V, u), w), plus(V, w)], { epaisseur: 1.6 })
}

/**
 * L'arc d'un angle en V (entre P et Q), et son étiquette sur la bissectrice. Un angle trop fermé n'a pas la place de son
 * étiquette : elle passe alors au-delà du côté VQ, hors du triangle (hors = true).
 */
export function arcAngle(fig, V, P, Q, etiquette, rayon = 34, hors = false) {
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
export function nomPoint(fig, nom, P, centre, ecart = 13) {
  const dir = unite(sous(P, centre))
  fig.texte(plus(P, fois(dir, ecart)), nom, { nx: dir[0], ny: dir[1], taille: 21, police: SERIF, italique: true })
}

/** La normale d'un segment, tournée vers l'extérieur (à l'opposé du centre) ou vers l'intérieur. */
export function normale(P, Q, centre, dehors = true) {
  const d = unite(sous(Q, P))
  let n = [-d[1], d[0]]
  const m = fois(plus(P, Q), 0.5)
  const versCentre = sous(centre, m)
  if ((n[0] * versCentre[0] + n[1] * versCentre[1] > 0) === dehors) n = fois(n, -1)
  return n
}

/** L'étiquette d'un côté, posée au milieu, à l'extérieur (ou à l'intérieur) de la figure. */
export function etiquetteCote(fig, P, Q, centre, lignes, { couleur = COULEUR.trait, dehors = true, ecart = 9, gras = false } = {}) {
  const n = normale(P, Q, centre, dehors)
  const m = fois(plus(P, Q), 0.5)
  fig.texte(plus(m, fois(n, ecart)), lignes, { nx: n[0], ny: n[1], couleur, gras })
}

/** Une cote : un trait parallèle au segment, écarté vers l'extérieur, avec ses petits traits d'extrémité et sa longueur. */
export function cote(fig, P, Q, centre, texte, ecart = 30) {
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
export function chevrons(fig, P, Q, couleur = COULEUR.trait) {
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
/**
 * Un triangle rectangle (ou qu'on veut prouver rectangle : droitInconnu, un « ? » rouge remplace le carré de l'angle
 * droit). Sommets en cm, côtés étiquetés (et colorés quand la fiche les nomme), angle marqué.
 */
export function triangleRectangle({ points, droit, cotes, angle, k, legende, droitInconnu = false }) {
  const fig = new Figure()
  const px = Object.fromEntries(Object.entries(points).map(([nom, p]) => [nom, repere(k)(p)]))
  const centre = fois(Object.values(px).reduce(plus), 1 / 3)
  const [a, b, c] = Object.keys(px)
  for (const [P, Q] of [[a, b], [b, c], [c, a]]) {
    const def = cotes.find((s) => s.cote === P + Q || s.cote === Q + P)
    fig.trait([px[P], px[Q]], { couleur: def?.couleur ?? COULEUR.trait, epaisseur: def?.couleur ? 3.2 : 2.4 })
  }
  const autres = Object.keys(px).filter((n) => n !== droit)
  if (droitInconnu) {
    const versDedans = unite(sous(centre, px[droit]))
    fig.texte(plus(px[droit], fois(versDedans, 22)), "?", { taille: 22, gras: true, couleur: "#b91c1c" })
  } else angleDroit(fig, px[droit], px[autres[0]], px[autres[1]])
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
export function thales({ A, B, C, t, noms, k, longueurs, inconnue, inconnueDessous, paralleles = true, legende }) {
  const fig = new Figure()
  const p = repere(k)
  const [a, b, c] = [p(A), p(B), p(C)]
  const m = plus(a, fois(sous(b, a), t))
  const n = plus(a, fois(sous(c, a), t))
  const centre = fois(plus(plus(a, b), c), 1 / 3)
  fig.trait([a, b, c], { ferme: true, epaisseur: 2.4 })
  fig.trait([m, n], { couleur: COULEUR.hyp, epaisseur: 3 })
  // Les chevrons des parallèles, près de l'extrémité droite : le milieu reste aux longueurs. Pas de chevrons quand le
  // parallélisme est ce qu'il faut prouver (réciproque) : la figure ne doit pas donner la réponse.
  if (paralleles) {
    chevrons(fig, plus(m, fois(sous(n, m), 0.6)), n, COULEUR.hyp)
    chevrons(fig, plus(b, fois(sous(c, b), 0.6)), c, COULEUR.hyp)
  }
  for (const X of [m, n]) fig.disque(X, 3.2)
  // Les longueurs du sommet : la petite à l'intérieur, la grande en cote à l'extérieur.
  // La petite longueur (AM) contre son côté, à l'extérieur ; la cote de AB passe plus loin, au-delà.
  etiquetteCote(fig, a, m, centre, longueurs.petit, { ecart: 8 })
  cote(fig, a, b, centre, longueurs.grand1, 60)
  if (longueurs.petit2) etiquetteCote(fig, a, n, centre, longueurs.petit2, { ecart: 8 })
  if (longueurs.grand2) cote(fig, a, c, centre, longueurs.grand2, longueurs.petit2 ? 60 : 42)
  if (longueurs.base) etiquetteCote(fig, b, c, centre, longueurs.base, { ecart: 10 })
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
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Une pyramide à base carrée en perspective cavalière : arêtes cachées en pointillés, hauteur h en pointillés. */
export function pyramide({ cote: a, hauteur: h, k, legende }) {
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
export function droite({ A, B, k, x: [xmin, xmax], y: [ymin, ymax], places }) {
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

// ---------------------------------------------------------------- autres figures de géométrie

/** Les points d'un arc de cercle (en pixels), de l'angle a0 à l'angle a1 (radians, sens de l'écran). */
export const arc = (O, R, a0, a1, n = 48) => Array.from({ length: n + 1 }, (_, i) => {
  const t = a0 + ((a1 - a0) * i) / n
  return [O[0] + R * Math.cos(t), O[1] + R * Math.sin(t)]
})

/**
 * Le « papillon » de Thalès : (BD) et (CE) se coupent en A, A entre B et D et entre C et E. Les longueurs sont celles de
 * l'énoncé ; u et v donnent les directions des deux droites. Les segments [BC] et [DE] sont en couleur.
 */
export function papillon({ u, v, longueurs: L, k, legende }) {
  const fig = new Figure()
  const p = repere(k)
  const [du, dv] = [unite(u), unite(v)]
  const A = p([0, 0]), B = p(fois(du, -L.AB)), D = p(fois(du, L.AD)), C = p(fois(dv, -L.AC)), E = p(fois(dv, L.AE))
  fig.trait([B, D], { epaisseur: 2.4 })
  fig.trait([C, E], { epaisseur: 2.4 })
  fig.trait([B, C], { couleur: COULEUR.hyp, epaisseur: 3 })
  fig.trait([D, E], { couleur: COULEUR.hyp, epaisseur: 3 })
  fig.disque(A, 3.2)
  const gauche = fois(plus(plus(A, B), C), 1 / 3), droite_ = fois(plus(plus(A, D), E), 1 / 3)
  etiquetteCote(fig, A, B, gauche, String(L.AB))
  etiquetteCote(fig, A, C, gauche, String(L.AC))
  etiquetteCote(fig, A, D, droite_, String(L.AD))
  etiquetteCote(fig, A, E, droite_, String(L.AE))
  nomPoint(fig, "B", B, gauche)
  nomPoint(fig, "C", C, gauche)
  nomPoint(fig, "D", D, droite_)
  nomPoint(fig, "E", E, droite_)
  // A : au-dessus du point, entre les deux droites qui montent.
  fig.texte(plus(A, [0, -12]), "A", { ny: -1, taille: 21, police: SERIF, italique: true })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * Un cercle de centre O, un angle inscrit en A et l'angle au centre BOC qui interceptent le même arc BC (en couleur).
 * inscrit : la mesure de l'angle inscrit, en degrés ; les étiquettes disent ce qu'on connaît et ce qu'on cherche.
 */
export function cercleAngles({ inscrit, R = 110, etiquetteInscrit, etiquetteCentre, legende }) {
  const fig = new Figure()
  const O = [0, 0]
  const a = (inscrit * Math.PI) / 180
  const sur = (t) => [R * Math.cos(t), R * Math.sin(t)]
  const B = sur(Math.PI / 2 + a), C = sur(Math.PI / 2 - a), A = sur(-Math.PI / 2 - 0.8)
  fig.trait(arc(O, R, 0, 2 * Math.PI, 96), { epaisseur: 2 })
  fig.trait(arc(O, R, Math.PI / 2 - a, Math.PI / 2 + a, 24), { couleur: COULEUR.hyp, epaisseur: 4.5 })
  fig.trait([B, O, C], { couleur: COULEUR.opp, epaisseur: 2.4 })
  fig.trait([B, A, C], { couleur: COULEUR.adj, epaisseur: 2.4 })
  for (const X of [A, B, C, O]) fig.disque(X, 3.2)
  arcAngle(fig, A, B, C, etiquetteInscrit, 40)
  arcAngle(fig, O, B, C, etiquetteCentre, 30)
  for (const [nom, X] of [["A", A], ["B", B], ["C", C]]) nomPoint(fig, nom, X, O, 12)
  fig.texte(plus(O, [-8, -6]), "O", { nx: -1, ny: -1, taille: 21, police: SERIF, italique: true })
  fig.texte(plus(sur(Math.PI / 2), [0, 10]), "arc BC", { ny: 1, taille: 15, couleur: COULEUR.hyp, gras: true })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Une pyramide à base carrée et, en vert, la petite pyramide du haut, réduite au rapport kr (coupe parallèle à la base). */
export function pyramideReduite({ cote: a, hauteur: h, k, kr, legende }) {
  const fig = new Figure()
  const p = repere(k)
  const fuite = (40 * Math.PI) / 180
  const d = 0.5 * a
  const [ux, uy] = [d * Math.cos(fuite), d * Math.sin(fuite)]
  const P = [p([0, 0]), p([a, 0]), p([a + ux, uy]), p([ux, uy])]
  const O = fois(plus(P[0], P[2]), 0.5)
  const S = plus(O, [0, -h * k])
  const Q = P.map((X) => plus(S, fois(sous(X, S), kr)))
  fig.trait([S, Q[0], Q[1], Q[2]], { ferme: true, epaisseur: 0.1, couleur: "#d9f2e6", remplir: "#d9f2e6" })
  for (const [X, Y] of [[P[0], P[1]], [P[1], P[2]], [S, P[0]], [S, P[1]], [S, P[2]]]) fig.trait([X, Y], { epaisseur: 2.4 })
  for (const [X, Y] of [[P[2], P[3]], [P[3], P[0]], [S, P[3]]]) fig.trait([X, Y], { pointilles: true, epaisseur: 1.8, couleur: COULEUR.aide })
  fig.trait([Q[0], Q[1], Q[2]], { couleur: COULEUR.hyp, epaisseur: 3 })
  fig.trait([Q[2], Q[3], Q[0]], { couleur: COULEUR.hyp, epaisseur: 2, pointilles: true })
  fig.legende(legende)
  return fig.svg()
}

/** Un rectangle et ses côtés nommés (un problème à mettre en équations). */
export function rectangle({ largeur, longueur, k, haut, gauche, legende }) {
  const fig = new Figure()
  const [l, L] = [largeur * k, longueur * k]
  fig.trait([[0, 0], [L, 0], [L, l], [0, l]], { ferme: true, epaisseur: 2.6 })
  for (const [V, P, Q] of [[[0, l], [L, l], [0, 0]], [[L, l], [0, l], [L, 0]]]) angleDroit(fig, V, P, Q, 11)
  fig.texte([L / 2, -8], haut, { ny: -1, taille: 19, gras: true, couleur: COULEUR.hyp })
  fig.texte([-8, l / 2], gauche, { nx: -1, taille: 19, gras: true, couleur: COULEUR.adj })
  if (legende) fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- repère et graphiques

/** Un nombre pour une graduation : « 10 000 » (espace des milliers), « -2 ». */
const nombre = (v) => (Math.abs(v) >= 1000 ? v.toLocaleString("fr-FR").replace(/ | /g, " ") : String(Math.round(v * 1e6) / 1e6))

/**
 * Un repère, gradué, avec ce qu'on y place. Éléments (coordonnées de l'énoncé) :
 *   { point: [x, y], nom, place: [nx, ny], couleur }        un point et son étiquette (place : où écrire, -1..1)
 *   { segment: [P, Q], couleur, pointilles, texte, place }   un segment, son étiquette au milieu
 *   { vecteur: [P, Q], couleur, pointilles, texte, place }   une flèche
 *   { droite: [P, Q], couleur, texte, a: t, place }          une droite qui traverse le cadre ; étiquette au point P + t(Q − P)
 *   { codage: [P, Q] }                                       deux petits traits : longueurs égales
 *   { angleDroit: [V, P, Q] }                                le carré d'un angle droit
 *   { courbe: [[x, y], …], couleur, pointilles }             une courbe point par point (voir branches)
 *   { cercle: [C, R], couleur, pointilles }                  un cercle de centre C et de rayon R
 *   { texte, en: [x, y], place }                             un texte libre
 */
export function repereGraphique({ x: [xmin, xmax], y: [ymin, ymax], kx, ky = kx, pasX = 1, pasY = 1, titres = {}, elements, legende }) {
  const fig = new Figure()
  const p = ([x, y]) => [x * kx, -y * ky]
  const [mx, my] = [0.4 * pasX, 0.4 * pasY]
  for (let x = Math.ceil(xmin / pasX) * pasX; x <= xmax; x += pasX) fig.trait([p([x, ymin - my]), p([x, ymax + my])], { couleur: COULEUR.grille, epaisseur: 1 })
  for (let y = Math.ceil(ymin / pasY) * pasY; y <= ymax; y += pasY) fig.trait([p([xmin - mx, y]), p([xmax + mx, y])], { couleur: COULEUR.grille, epaisseur: 1 })
  const fleche = (bout, dir, couleur, epaisseur = 1.6) => {
    const n = [-dir[1], dir[0]]
    fig.trait([plus(plus(bout, fois(dir, -10)), fois(n, 5.5)), bout, plus(plus(bout, fois(dir, -10)), fois(n, -5.5))], { couleur, epaisseur })
  }
  // Les axes passent par l'origine quand elle est dans le cadre ; sinon par le bord (un graphique de prix commence à 0).
  const x0 = xmin <= 0 && xmax >= 0 ? 0 : xmin, y0 = ymin <= 0 && ymax >= 0 ? 0 : ymin
  fig.trait([p([xmin - mx, y0]), p([xmax + 1.5 * mx, y0])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fig.trait([p([x0, ymin - my]), p([x0, ymax + 1.5 * my])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fleche(p([xmax + 1.5 * mx, y0]), [1, 0], COULEUR.aide)
  fleche(p([x0, ymax + 1.5 * my]), [0, -1], COULEUR.aide)
  for (let x = Math.ceil(xmin / pasX) * pasX; x <= xmax; x += pasX) if (x !== x0) fig.texte(plus(p([x, y0]), [0, 6]), nombre(x), { ny: 1, taille: 13, couleur: COULEUR.aide })
  for (let y = Math.ceil(ymin / pasY) * pasY; y <= ymax; y += pasY) if (y !== y0) fig.texte(plus(p([x0, y]), [-6, 0]), nombre(y), { nx: -1, taille: 13, couleur: COULEUR.aide })
  if (x0 === 0 && y0 === 0) fig.texte(plus(p([0, 0]), [-6, 6]), "O", { nx: -1, ny: 1, taille: 15, police: SERIF, italique: true, couleur: COULEUR.aide })
  if (titres.x) fig.texte(plus(p([xmax + 1.5 * mx, y0]), [8, 0]), titres.x, { nx: 1, taille: 14, couleur: COULEUR.aide })
  if (titres.y) fig.texte(plus(p([x0, ymax + 1.5 * my]), [8, 0]), titres.y, { nx: 1, taille: 14, couleur: COULEUR.aide })
  const dedans = (q) => q[0] >= xmin - mx && q[0] <= xmax + mx && q[1] >= ymin - my && q[1] <= ymax + my
  const etiquette = (P, e, couleurDefaut) => {
    if (!e.texte) return
    const [nx, ny] = e.place ?? [1, -1]
    fig.texte(plus(p(P), [nx * 10, ny * 10]), e.texte, { nx, ny, taille: 16, gras: true, couleur: e.couleur ?? couleurDefaut })
  }
  for (const e of elements) {
    if (e.droite) {
      const [A, B] = e.droite
      const dir = sous(B, A)
      const pas = 0.02 / Math.max(Math.abs(dir[0]) / pasX, Math.abs(dir[1]) / pasY)
      let t0 = 0, t1 = 0
      while (dedans(plus(A, fois(dir, t0 - pas)))) t0 -= pas
      while (dedans(plus(A, fois(dir, t1 + pas)))) t1 += pas
      fig.trait([p(plus(A, fois(dir, t0))), p(plus(A, fois(dir, t1)))], { couleur: e.couleur ?? COULEUR.hyp, epaisseur: e.pointilles ? 2 : 2.8, pointilles: e.pointilles })
      etiquette(plus(A, fois(dir, e.a ?? 1)), e, COULEUR.hyp)
    } else if (e.segment) {
      fig.trait(e.segment.map(p), { couleur: e.couleur ?? COULEUR.hyp, epaisseur: e.pointilles ? 2 : 2.8, pointilles: e.pointilles })
      etiquette(plus(e.segment[0], fois(sous(e.segment[1], e.segment[0]), e.a ?? 0.5)), e, COULEUR.hyp)
    } else if (e.vecteur) {
      const [P, Q] = e.vecteur.map(p)
      fig.trait([P, Q], { couleur: e.couleur ?? COULEUR.hyp, epaisseur: 3, pointilles: e.pointilles })
      fleche(Q, unite(sous(Q, P)), e.couleur ?? COULEUR.hyp, 3)
      etiquette(fois(plus(e.vecteur[0], e.vecteur[1]), 0.5), e, COULEUR.hyp)
    } else if (e.codage) {
      const [P, Q] = e.codage.map(p)
      const m = fois(plus(P, Q), 0.5), d = unite(sous(Q, P)), n = [-d[1], d[0]]
      for (const s of [-3, 3]) fig.trait([plus(plus(m, fois(d, s)), fois(n, 7)), plus(plus(m, fois(d, s)), fois(n, -7))], { epaisseur: 2 })
    } else if (e.angleDroit) {
      const [V, P, Q] = e.angleDroit.map(p)
      angleDroit(fig, V, P, Q, 11)
    } else if (e.courbe) {
      // Une courbe donnée point par point (une vitesse par phases, une sinusoïde échantillonnée).
      fig.trait(e.courbe.map(p), { couleur: e.couleur ?? COULEUR.hyp, epaisseur: e.epaisseur ?? 2.8, pointilles: e.pointilles })
    } else if (e.cercle) {
      // Un cercle de centre C et de rayon R (unités du repère).
      const [[cx, cy], R] = e.cercle
      fig.trait(Array.from({ length: 97 }, (_, i) => p([cx + R * Math.cos((i * Math.PI) / 48), cy + R * Math.sin((i * Math.PI) / 48)])),
        { couleur: e.couleur ?? COULEUR.hyp, epaisseur: e.epaisseur ?? 2.6, pointilles: e.pointilles })
    } else if (e.texte && e.en) {
      const [nx, ny] = e.place ?? [0, 0]
      fig.texte(plus(p(e.en), [nx * 6, ny * 6]), e.texte, { nx, ny, taille: e.taille ?? 15, gras: e.gras ?? true, couleur: e.couleur ?? COULEUR.trait })
    }
  }
  // Les points en dernier : par-dessus les traits.
  for (const e of elements.filter((e) => e.point)) {
    fig.disque(p(e.point), 4.5, e.couleur ?? COULEUR.trait)
    const [nx, ny] = e.place ?? [1, -1]
    if (e.nom) fig.texte(plus(p(e.point), [nx * 10, ny * 10]), e.nom, { nx, ny, taille: 16, gras: true, couleur: e.couleur ?? COULEUR.trait })
  }
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * Les points d'une courbe y = f(x) dans le cadre [ymin ; ymax], en morceaux : un morceau s'arrête au bord du cadre (le
 * dernier point est posé sur le bord) et reprend quand la courbe y revient (les deux branches d'une asymptote verticale).
 * Chaque morceau se donne à repereGraphique comme un élément { courbe }.
 */
export function branches(f, [x0, x1], [ymin, ymax], pas = (x1 - x0) / 800) {
  const morceaux = []
  let courant = [], avant = null
  const dedans = (y) => Number.isFinite(y) && y >= ymin && y <= ymax
  const bord = (a, b) => {
    const cible = b[1] > ymax || a[1] > ymax ? ymax : ymin
    const t = (cible - a[1]) / (b[1] - a[1])
    return [a[0] + t * (b[0] - a[0]), cible]
  }
  for (let i = 0; x0 + i * pas <= x1 + 1e-9; i++) {
    const x = x0 + i * pas, y = f(x), point = [x, y]
    if (dedans(y)) {
      if (!courant.length && avant && Number.isFinite(avant[1])) courant.push(bord(avant, point))
      courant.push(point)
    } else {
      if (courant.length && Number.isFinite(y)) courant.push(bord(courant.at(-1), point))
      if (courant.length > 1) morceaux.push(courant)
      courant = []
    }
    avant = point
  }
  if (courant.length > 1) morceaux.push(courant)
  return morceaux
}

/**
 * Le cercle trigonométrique : axes, cercle de rayon 1 (R pixels), points associés à des angles (en radians, écrits en
 * texte : « π/6 »). Au choix : une droite horizontale y = k ou verticale x = k en pointillés (sin x = k, cos x = k), un
 * arc épais en couleur (les solutions d'une inéquation), les projections d'un point sur les axes (ses coordonnées).
 *   points : [{ angle, texte, couleur, place: [nx, ny], projections: [texte sur l'axe des x, texte sur l'axe des y] }]
 */
export function cercleTrigo({ R = 120, points = [], horizontale, verticale, arcSolutions, legende }) {
  const fig = new Figure()
  const p = ([x, y]) => [x * R, -y * R]
  const L = 1.32
  fig.trait([p([-L, 0]), p([L, 0])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fig.trait([p([0, -L]), p([0, L])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  for (const [bout, d] of [[p([L, 0]), [1, 0]], [p([0, L]), [0, -1]]]) {
    const n = [-d[1], d[0]]
    fig.trait([plus(plus(bout, fois(d, -10)), fois(n, 5.5)), bout, plus(plus(bout, fois(d, -10)), fois(n, -5.5))], { couleur: COULEUR.aide, epaisseur: 1.6 })
  }
  cercle(fig, [0, 0], R, { epaisseur: 2 })
  if (arcSolutions) {
    const { de, a, couleur = COULEUR.hyp } = arcSolutions
    fig.trait(arc([0, 0], R, -de, -a, 64), { couleur, epaisseur: 7 })
  }
  const grad = { taille: 14, couleur: COULEUR.aide }
  fig.texte(plus(p([1, 0]), [5, -5]), "1", { ...grad, nx: 1, ny: -1 })
  fig.texte(plus(p([-1, 0]), [-5, -5]), "−1", { ...grad, nx: -1, ny: -1 })
  fig.texte(plus(p([0, 1]), [-5, -5]), "1", { ...grad, nx: -1, ny: -1 })
  fig.texte(plus(p([0, -1]), [-5, 5]), "−1", { ...grad, nx: -1, ny: 1 })
  fig.texte(plus(p([0, 0]), [-5, 5]), "O", { nx: -1, ny: 1, taille: 15, police: SERIF, italique: true, couleur: COULEUR.aide })
  if (horizontale) {
    const { y, texte, couleur = COULEUR.adj } = horizontale
    fig.trait([p([-1.22, y]), p([1.22, y])], { couleur, epaisseur: 2, pointilles: true })
    if (texte) fig.texte(plus(p([1.22, y]), [6, 0]), texte, { nx: 1, taille: 15, gras: true, couleur })
  }
  if (verticale) {
    const { x, texte, couleur = COULEUR.adj } = verticale
    fig.trait([p([x, -1.22]), p([x, 1.22])], { couleur, epaisseur: 2, pointilles: true })
    if (texte) fig.texte(plus(p([x, 1.22]), [0, -6]), texte, { ny: -1, taille: 15, gras: true, couleur })
  }
  for (const pt of points) {
    const [c, s] = [Math.cos(pt.angle), Math.sin(pt.angle)]
    const P = p([c, s]), couleur = pt.couleur ?? COULEUR.opp
    if (pt.projections) {
      const [tx, ty] = pt.projections
      fig.trait([P, p([c, 0])], { couleur, epaisseur: 1.4, pointilles: true })
      fig.trait([P, p([0, s])], { couleur, epaisseur: 1.4, pointilles: true })
      if (tx) fig.texte(plus(p([c, 0]), [0, s >= 0 ? 6 : -6]), tx, { ny: s >= 0 ? 1 : -1, taille: 15, gras: true, couleur })
      if (ty) fig.texte(plus(p([0, s]), [c >= 0 ? -5 : 5, -4]), ty, { nx: c >= 0 ? -1 : 1, ny: -1, taille: 15, gras: true, couleur })
    }
    fig.disque(P, 5, couleur)
    const [nx, ny] = pt.place ?? [c, -s]
    if (pt.texte) fig.texte(plus(P, [nx * 12, ny * 12]), pt.texte, { nx, ny, taille: 17, gras: true, couleur })
  }
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * Un tableau de variation : la ligne des x, celle du signe de f′ et celle des variations de f, avec les flèches.
 *   x : les valeurs de x (textes) ; signes : un signe entre deux valeurs voisines ; zeros : { indice: "0" } ;
 *   interdites : les indices des valeurs interdites (double barre) ;
 *   noeuds : [{ i, haut, texte, cote: "g" | "d" }], dans l'ordre ; cote place un nœud à gauche ou à droite d'une valeur
 *   interdite (les deux côtés ne sont pas reliés).
 */
export function tableauVariations({ x, signes, zeros = {}, interdites = [], noeuds, nomF = "f", pas = 110, legende }) {
  const fig = new Figure()
  const [W0, h1, h2, h3] = [78, 38, 38, 100]
  const col = (i) => W0 + 36 + i * pas
  const [W, H] = [col(x.length - 1) + 36, h1 + h2 + h3]
  const bordure = { couleur: "#9ca3af", epaisseur: 1.4 }
  fig.trait([[0, 0], [W, 0], [W, H], [0, H]], { ...bordure, ferme: true, remplir: "#ffffff" })
  fig.trait([[0, h1], [W, h1]], bordure)
  fig.trait([[0, h1 + h2], [W, h1 + h2]], bordure)
  fig.trait([[W0, 0], [W0, H]], bordure)
  const entete = { taille: 18, police: SERIF, italique: true }
  fig.texte([W0 / 2, h1 / 2], "x", entete)
  fig.texte([W0 / 2, h1 + h2 / 2], `${nomF}′(x)`, entete)
  fig.texte([W0 / 2, h1 + h2 + h3 / 2], `${nomF}(x)`, entete)
  x.forEach((v, i) => fig.texte([col(i), h1 / 2], v, { taille: 17 }))
  signes.forEach((s, i) => fig.texte([(col(i) + col(i + 1)) / 2, h1 + h2 / 2], s,
    { taille: 21, gras: true, couleur: s === "+" ? COULEUR.hyp : "#b91c1c" }))
  for (const [i, z] of Object.entries(zeros)) fig.texte([col(+i), h1 + h2 / 2], z, { taille: 17 })
  for (const i of interdites) for (const d of [-2.5, 2.5]) fig.trait([[col(i) + d, h1], [col(i) + d, H]], { epaisseur: 1.6 })
  const [yHaut, yBas] = [h1 + h2 + 22, H - 22]
  const largeur = (t) => [...t].length * 17 * 0.56
  const pos = (nd) => [col(nd.i) + (nd.cote === "g" ? -12 : nd.cote === "d" ? 12 : 0), nd.haut ? yHaut : yBas]
  const bords = (nd) => {
    const [px] = pos(nd), w = largeur(nd.texte)
    return nd.cote === "g" ? [px - w, px] : nd.cote === "d" ? [px, px + w] : [px - w / 2, px + w / 2]
  }
  for (const nd of noeuds) fig.texte(pos(nd), nd.texte, { nx: nd.cote === "g" ? -1 : nd.cote === "d" ? 1 : 0, taille: 17, gras: true })
  noeuds.forEach((a, k) => {
    const b = noeuds[k + 1]
    if (!b || a.i === b.i) return
    const [, ay] = pos(a), [, by] = pos(b)
    fleche(fig, [bords(a)[1] + 6, ay + (a.haut ? 10 : -10)], [bords(b)[0] - 6, by + (b.haut ? 10 : -10)], { epaisseur: 2, pointe: 9 })
  })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * Un histogramme : des rectangles accolés, larges de l'amplitude de leur classe (à l'échelle) et hauts de la hauteur
 * donnée. fantome : un rectangle en pointillés rouges (la hauteur fausse qu'on obtiendrait sans corriger l'amplitude).
 */
export function histogramme({ classes, hauteurs, x: [xmin, xmax], graduationsX, kx, ky, pasY = 1, textes = [], fantome, titres = {}, legende }) {
  const fig = new Figure()
  const p = ([x, y]) => [(x - xmin) * kx, -y * ky]
  const H = Math.max(...hauteurs, fantome?.hauteur ?? 0)
  const virgule = (v) => String(+v.toFixed(2)).replace(".", ",")
  for (let y = 0; y <= H + 1e-9; y += pasY) {
    fig.trait([p([xmin, y]), p([xmax, y])], { couleur: COULEUR.grille, epaisseur: 1 })
    fig.texte(plus(p([xmin, y]), [-6, 0]), virgule(y), { nx: -1, taille: 13, couleur: COULEUR.aide })
  }
  const rect = ([a, b], h) => [p([a, 0]), p([b, 0]), p([b, h]), p([a, h])]
  if (fantome) {
    fig.trait(rect(fantome.classe, fantome.hauteur), { ferme: true, couleur: "#b91c1c", epaisseur: 2, pointilles: true })
    if (fantome.texte) fig.texte(plus(p([(fantome.classe[0] + fantome.classe[1]) / 2, fantome.hauteur]), [0, -5]), fantome.texte, { ny: -1, taille: 15, gras: true, couleur: "#b91c1c" })
  }
  classes.forEach((c, i) => {
    fig.trait(rect(c, hauteurs[i]), { ferme: true, remplir: "#cfe8dc", couleur: COULEUR.hyp, epaisseur: 2 })
    if (textes[i]) fig.texte(plus(p([(c[0] + c[1]) / 2, hauteurs[i]]), [0, -5]), textes[i], { ny: -1, taille: 15, gras: true, couleur: COULEUR.hyp })
  })
  fig.trait([p([xmin, 0]), plus(p([xmax, 0]), [10, 0])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fig.trait([p([xmin, 0]), plus(p([xmin, H]), [0, -14])], { couleur: COULEUR.aide, epaisseur: 1.6 })
  for (const g of graduationsX) fig.texte(plus(p([g, 0]), [0, 6]), String(g), { ny: 1, taille: 14 })
  if (titres.x) fig.texte(plus(p([xmax, 0]), [14, 6]), titres.x, { nx: 1, ny: 1, taille: 14, couleur: COULEUR.aide })
  if (titres.y) fig.texte(plus(p([xmin, H]), [6, -16]), titres.y, { nx: 1, ny: -1, taille: 14, couleur: COULEUR.aide })
  if (legende) fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- tracés de base (sciences, technologie)

/** Un cercle (ou un disque si remplir) de centre C et de rayon R, en pixels. */
export function cercle(fig, C, R, { couleur = COULEUR.trait, epaisseur = 2.2, remplir = "none", pointilles = false } = {}) {
  fig.trait(arc(C, R, 0, 2 * Math.PI, Math.max(24, Math.round(R))), { couleur, epaisseur, remplir, pointilles, ferme: true })
}

/** Une flèche de P à Q (pointe en Q), ou à double pointe (cote, période). */
export function fleche(fig, P, Q, { couleur = COULEUR.trait, epaisseur = 2.2, double = false, pointe = 10, pointilles = false } = {}) {
  fig.trait([P, Q], { couleur, epaisseur, pointilles })
  const tete = (bout, depuis) => {
    const d = unite(sous(bout, depuis)), n = [-d[1], d[0]]
    fig.trait([plus(plus(bout, fois(d, -pointe)), fois(n, pointe * 0.55)), bout, plus(plus(bout, fois(d, -pointe)), fois(n, -pointe * 0.55))], { couleur, epaisseur })
  }
  tete(Q, P)
  if (double) tete(P, Q)
}

/** Des hachures à 45° dans un rectangle [x0, y0, x1, y1] (la matière coupée d'une pièce). */
export function hachures(fig, [x0, y0, x1, y1], { pas = 8, couleur = COULEUR.trait, epaisseur = 1.2 } = {}) {
  const [l, h] = [x1 - x0, y1 - y0]
  for (let s = pas; s < l + h; s += pas) {
    // La droite x − x0 + (y1 − y) = s, coupée par le rectangle.
    const a = [x0 + Math.max(0, s - h), y1 - Math.min(h, s)]
    const b = [x0 + Math.min(l, s), y1 - Math.max(0, s - l)]
    fig.trait([a, b], { couleur, epaisseur })
  }
  fig.trait([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], { ferme: true, couleur, epaisseur: 1.8 })
}

/**
 * Un schéma de principe : des blocs reliés par des flèches, de gauche à droite, sur une ou plusieurs lignes
 * (parLigne). Chaque bloc : { titre, texte, couleur } ; le titre en gras, le texte en dessous. lignesSeparees : chaque
 * ligne est une chaîne à part, lue de gauche à droite, sans flèche d'une ligne à l'autre (deux mécanismes comparés) ;
 * sansFleches : des blocs côte à côte, sans ordre (des catégories).
 */
export function blocs({ etapes, parLigne = etapes.length, largeur = 150, hauteur = 70, ecart = 46, lignesSeparees = false, sansFleches = false, legende }) {
  const fig = new Figure()
  const fonds = { [COULEUR.hyp]: "#dff3e9", [COULEUR.adj]: "#fdebd0", [COULEUR.opp]: "#dbe6fb" }
  const position = (i) => {
    const ligne = Math.floor(i / parLigne), col = i % parLigne
    // Les lignes paires vont de gauche à droite, les impaires reviennent (lecture en serpentin).
    const x = (lignesSeparees || ligne % 2 === 0 ? col : parLigne - 1 - col) * (largeur + ecart)
    return [x, ligne * (hauteur + ecart)]
  }
  etapes.forEach((e, i) => {
    const [x, y] = position(i)
    const couleur = e.couleur ?? COULEUR.trait
    fig.trait([[x, y], [x + largeur, y], [x + largeur, y + hauteur], [x, y + hauteur]], {
      ferme: true, remplir: fonds[couleur] ?? "#f3f4f6", couleur, epaisseur: 2,
    })
    const texte = [].concat(e.texte ?? [])
    const lh = 15 * 1.18, haut = y + hauteur / 2 - (texte.length * lh) / 2
    fig.texte([x + largeur / 2, haut], e.titre, { taille: 15, gras: true, couleur })
    if (texte.length) fig.texte([x + largeur / 2, haut + lh / 2 + 4], texte, { ny: 1, taille: 14 })
    if (i === etapes.length - 1 || sansFleches) return
    const [x2, y2] = position(i + 1)
    if (lignesSeparees && y2 !== y) return
    if (y2 === y) {
      const versDroite = x2 > x
      fleche(fig, [versDroite ? x + largeur + 4 : x - 4, y + hauteur / 2], [versDroite ? x2 - 4 : x2 + largeur + 4, y + hauteur / 2], { epaisseur: 2.4 })
    } else fleche(fig, [x + largeur / 2, y + hauteur + 4], [x2 + largeur / 2, y2 - 4], { epaisseur: 2.4 })
  })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * Une frise : des repères (date ou étape) sur une ligne, leur texte au-dessus et au-dessous en alternance pour ne pas se
 * chevaucher. reperes : [{ date, texte, couleur }] ; ils sont espacés régulièrement (une frise d'examen n'est pas à l'échelle).
 */
export function frise({ reperes, pas = 150, legende }) {
  const fig = new Figure()
  const fin = (reperes.length - 1) * pas
  fig.trait([[-30, 0], [fin + 30, 0]], { couleur: COULEUR.trait, epaisseur: 3 })
  fleche(fig, [fin + 20, 0], [fin + 44, 0], { epaisseur: 3 })
  reperes.forEach((r, i) => {
    const x = i * pas, haut = i % 2 === 0
    const couleur = r.couleur ?? COULEUR.hyp
    fig.disque([x, 0], 7, couleur)
    fig.texte([x, haut ? -14 : 14], r.date, { ny: haut ? -1 : 1, taille: 16, gras: true, couleur })
    fig.texte([x, haut ? -38 : 38], [].concat(r.texte), { ny: haut ? -1 : 1, taille: 14 })
  })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * Un cycle : des blocs posés sur un cercle (le premier en haut, puis dans le sens des aiguilles d'une montre), chacun relié
 * au suivant par une flèche, le dernier au premier (cycle d'un parasite, révolution cardiaque, contamination). Chaque
 * bloc : { titre, texte, couleur } ; centre : un texte au milieu.
 */
export function cycle({ etapes, R = 150, largeur = 170, hauteur = 64, rx = R * 1.25, centre, legende }) {
  const fig = new Figure()
  const fonds = { [COULEUR.hyp]: "#dff3e9", [COULEUR.adj]: "#fdebd0", [COULEUR.opp]: "#dbe6fb", "#b91c1c": "#f8dede" }
  const n = etapes.length
  const centres = etapes.map((_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n
    return [rx * Math.cos(a), R * Math.sin(a)]
  })
  const bord = (d) => Math.min(largeur / 2 / Math.max(Math.abs(d[0]), 1e-9), hauteur / 2 / Math.max(Math.abs(d[1]), 1e-9))
  centres.forEach((C, i) => {
    const D = centres[(i + 1) % n], d = unite(sous(D, C))
    fleche(fig, plus(C, fois(d, bord(d) + 7)), plus(D, fois(d, -(bord(d) + 7))), { epaisseur: 2.4, pointe: 11 })
  })
  etapes.forEach((e, i) => {
    const [x, y] = [centres[i][0] - largeur / 2, centres[i][1] - hauteur / 2]
    const couleur = e.couleur ?? COULEUR.trait
    fig.trait([[x, y], [x + largeur, y], [x + largeur, y + hauteur], [x, y + hauteur]], { ferme: true, remplir: fonds[couleur] ?? "#f3f4f6", couleur, epaisseur: 2 })
    const texte = [].concat(e.texte ?? [])
    const lh = 15 * 1.18, haut = y + hauteur / 2 - (texte.length * lh) / 2
    fig.texte([x + largeur / 2, haut], e.titre, { taille: 15, gras: true, couleur })
    if (texte.length) fig.texte([x + largeur / 2, haut + lh / 2 + 4], texte, { ny: 1, taille: 14 })
  })
  if (centre) fig.texte([0, 0], [].concat(centre), { taille: 15, gras: true, couleur: COULEUR.aide })
  if (legende) fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- montages (chimie, physique)

/** Une légende reliée par un trait fin au point qu'elle nomme ; lignes multiples possibles. */
export function renvoi(fig, de, vers, lignes, { couleur = COULEUR.trait, gras = true } = {}) {
  fig.trait([de, vers], { couleur: COULEUR.aide, epaisseur: 1.2 })
  const nx = vers[0] >= de[0] ? 1 : -1
  lignes = [].concat(lignes)
  lignes.forEach((l, i) => fig.texte(plus(vers, [nx * 5, i * 17]), l, { nx, taille: 15, gras: gras && i === 0, couleur: i ? COULEUR.trait : couleur }))
}

/** Un bécher posé en (x, y) (milieu du fond). */
export function becher(fig, [x, y], { l = 90, h = 110, liquide, niveau = 70 } = {}) {
  if (liquide) fig.trait([[x - l / 2, y], [x + l / 2, y], [x + l / 2, y - niveau], [x - l / 2, y - niveau]], { ferme: true, remplir: liquide, couleur: liquide, epaisseur: 1 })
  fig.trait([[x - l / 2 - 6, y - h - 4], [x - l / 2, y - h], [x - l / 2, y], [x + l / 2, y], [x + l / 2, y - h]], { epaisseur: 2.2 })
}

/** Une pile : deux béchers, deux lames, le pont salin, le circuit avec le sens des électrons et du courant. */
export function pile({ gauche, droite, reactions, legende }) {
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
  fleche(fig, [285, 36], [225, 36], { couleur: "#b91c1c", epaisseur: 2.2, pointe: 9 })
  fig.texte([255, 42], "courant", { ny: 1, taille: 14, gras: true, couleur: "#b91c1c" })
  fig.texte([48, 56], gauche.nom, { nx: -1, ny: -1, taille: 17, gras: true })
  fig.texte([312, 56], droite.nom, { nx: 1, ny: -1, taille: 17, gras: true })
  if (reactions) reactions.forEach((t, i) => fig.texte([i ? 300 : 60, 262], [].concat(t), { ny: 1, taille: 14, couleur: i ? COULEUR.hyp : COULEUR.adj }))
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- langues

/**
 * Une phrase analysée : ses morceaux côte à côte, chacun souligné dans sa couleur avec son étiquette en dessous (ce
 * qu'il fait dans la phrase : la règle appliquée). segments : [{ texte, etiquette, couleur, barre, correction }] ;
 * barre : le mot barré (une faute), correction : le mot juste écrit au-dessus. La phrase passe à la ligne entre deux
 * morceaux quand elle dépasse largeurMax.
 */
export function phraseAnnotee({ segments, largeurMax = 640, taille = 21, ecart = 12, legende }) {
  const fig = new Figure()
  const te = 14, he = te * 1.2
  const items = segments.map((s) => {
    const lignes = [].concat(s.etiquette ?? [])
    const wt = [...s.texte].length * taille * 0.56
    const we = Math.max(0, ...lignes.map((l) => [...l].length * te * 0.57))
    return { ...s, lignes, wt, w: Math.max(wt, we) }
  })
  const rangs = [[]]
  let x = 0
  for (const it of items) {
    if (x > 0 && x + it.w > largeurMax) { rangs.push([]); x = 0 }
    rangs.at(-1).push(it)
    x += it.w + ecart
  }
  let y = 0
  for (const rang of rangs) {
    if (rang.some((it) => it.correction)) y += taille + 4
    let x0 = 0
    for (const it of rang) {
      const cx = x0 + it.w / 2, couleur = it.couleur ?? COULEUR.trait
      const marque = it.lignes.length > 0
      fig.texte([cx, y], it.texte, { taille, gras: marque, couleur: marque ? couleur : COULEUR.trait })
      if (it.barre) fig.trait([[cx - it.wt / 2, y], [cx + it.wt / 2, y]], { couleur: "#b91c1c", epaisseur: 2.6 })
      if (it.correction) fig.texte([cx, y - taille * 0.75], it.correction, { ny: -1, taille, gras: true, couleur: COULEUR.hyp })
      if (marque) {
        const yb = y + taille * 0.72
        fig.trait([[cx - it.wt / 2, yb - 5], [cx - it.wt / 2, yb], [cx + it.wt / 2, yb], [cx + it.wt / 2, yb - 5]], { couleur, epaisseur: 2.2 })
        fig.texte([cx, yb + 5], it.lignes, { ny: 1, taille: te, gras: true, couleur })
      }
      x0 += it.w + ecart
    }
    const nLignes = Math.max(0, ...rang.map((it) => it.lignes.length))
    y += taille + 22 + nLignes * he
  }
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Un champ lexical : le thème au centre, les mots relevés autour, reliés à lui. */
export function etoile({ theme, mots, R = 120, rx = R * 1.6, legende }) {
  const fig = new Figure()
  const boite = ([x, y], texte, couleur, fond, taille) => {
    const w = [...texte].length * taille * 0.58 + 22, h = taille + 16
    fig.trait([[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]], { ferme: true, remplir: fond, couleur, epaisseur: 2 })
    fig.texte([x, y], texte, { taille, gras: true, couleur })
    return [w / 2, h / 2]
  }
  const positions = mots.map((_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / mots.length
    return [rx * Math.cos(a), R * Math.sin(a)]
  })
  const bord = ([hw, hh], d) => Math.min(hw / Math.max(Math.abs(d[0]), 1e-9), hh / Math.max(Math.abs(d[1]), 1e-9))
  const demiTheme = [([...theme].length * 18 * 0.58 + 22) / 2, (18 + 16) / 2]
  positions.forEach((P, i) => {
    const d = unite(P), demiMot = [([...mots[i]].length * 16 * 0.58 + 22) / 2, (16 + 16) / 2]
    fig.trait([fois(d, bord(demiTheme, d) + 2), plus(P, fois(d, -(bord(demiMot, d) + 2)))], { couleur: COULEUR.aide, epaisseur: 1.6 })
  })
  boite([0, 0], theme, COULEUR.hyp, "#dff3e9", 18)
  positions.forEach((P, i) => boite(P, mots[i], COULEUR.opp, "#dbe6fb", 16))
  if (legende) fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- statistiques

/**
 * Un tableau de valeurs : lignes de cellules, la première colonne en en-tête. surligneLigne : une ligne en vert (celle
 * que la méthode calcule) ; surligneColonnes : des colonnes en orange (celles que la question vise) ; surligneCases :
 * des cases [ligne, colonne] en vert (un échiquier de croisement) ; enTete : la première ligne en en-tête elle aussi.
 */
export function tableau({ lignes, surligneLigne = -1, surligneColonnes = [], surligneCases = [], enTete = false, legende }) {
  const fig = new Figure()
  const taille = 16, h = 34
  const larg = lignes[0].map((_, j) => Math.max(...lignes.map((l) => [...String(l[j] ?? "")].length)) * taille * 0.6 + 18)
  const xs = larg.reduce((acc, w) => [...acc, acc.at(-1) + w], [0])
  lignes.forEach((ligne, i) => ligne.forEach((v, j) => {
    const [x0, x1, y0] = [xs[j], xs[j + 1], i * h]
    const forte = i === surligneLigne || surligneCases.some(([a, b]) => a === i && b === j)
    const entete = j === 0 || (enTete && i === 0)
    const fond = forte ? "#dff3e9" : surligneColonnes.includes(j) ? "#fdebd0" : entete ? "#f1f3f2" : "#ffffff"
    fig.trait([[x0, y0], [x1, y0], [x1, y0 + h], [x0, y0 + h]], { ferme: true, remplir: fond, couleur: "#9ca3af", epaisseur: 1.2 })
    fig.texte([(x0 + x1) / 2, y0 + h / 2], String(v), { taille, gras: entete || forte, couleur: forte ? COULEUR.hyp : COULEUR.trait })
  }))
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Un diagramme en bâtons : une barre par valeur, la plus haute (ou celles qu'on désigne) en couleur, l'effectif au-dessus. */
export function batons({ valeurs, effectifs, surligne = [], k = 9, largeurBarre = 34, ecart = 22, titres = {}, legende }) {
  const fig = new Figure()
  const max = Math.max(...effectifs)
  const pasY = 5
  const H = Math.ceil(max / pasY) * pasY
  const largeur = valeurs.length * (largeurBarre + ecart) + ecart
  for (let y = 0; y <= H; y += pasY) {
    fig.trait([[0, -y * k], [largeur, -y * k]], { couleur: COULEUR.grille, epaisseur: 1 })
    fig.texte([-6, -y * k], String(y), { nx: -1, taille: 13, couleur: COULEUR.aide })
  }
  fig.trait([[0, 0], [largeur + 10, 0]], { couleur: COULEUR.aide, epaisseur: 1.6 })
  fig.trait([[0, 0], [0, -H * k - 14]], { couleur: COULEUR.aide, epaisseur: 1.6 })
  valeurs.forEach((v, i) => {
    const x0 = ecart + i * (largeurBarre + ecart)
    const haut = -effectifs[i] * k
    const forte = surligne.includes(i)
    fig.trait([[x0, 0], [x0 + largeurBarre, 0], [x0 + largeurBarre, haut], [x0, haut]], {
      ferme: true, remplir: forte ? COULEUR.hyp : "#cbd5e1", couleur: forte ? COULEUR.hyp : "#94a3b8", epaisseur: 1.2,
    })
    fig.texte([x0 + largeurBarre / 2, haut - 4], String(effectifs[i]), { ny: -1, taille: 15, gras: forte, couleur: forte ? COULEUR.hyp : COULEUR.trait })
    fig.texte([x0 + largeurBarre / 2, 6], String(v), { ny: 1, taille: 15, gras: forte })
  })
  if (titres.x) fig.texte([largeur + 12, 6], titres.x, { nx: 1, ny: 1, taille: 14, couleur: COULEUR.aide })
  if (titres.y) fig.texte([6, -H * k - 16], titres.y, { nx: 1, ny: -1, taille: 14, couleur: COULEUR.aide })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Un diagramme circulaire : chaque secteur dans sa couleur, avec son texte (« 25 élèves : 150° »). */
export function camembert({ parts, R = 120, legende }) {
  const fig = new Figure()
  const couleurs = ["#cfe8dc", "#fde3c0", "#d6e1fb", "#f5d0d0", "#e7dcf7"]
  let debut = -Math.PI / 2
  parts.forEach((part, i) => {
    const fin = debut + (part.angle * Math.PI) / 180
    fig.trait([[0, 0], ...arc([0, 0], R, debut, fin, Math.max(8, Math.round(part.angle / 4)))], {
      ferme: true, remplir: couleurs[i % couleurs.length], couleur: "#ffffff", epaisseur: 2.5,
    })
    const milieu = (debut + fin) / 2
    fig.texte([0.6 * R * Math.cos(milieu), 0.6 * R * Math.sin(milieu)], part.texte, { taille: 15, gras: true })
    debut = fin
  })
  fig.trait(arc([0, 0], R, 0, 2 * Math.PI, 96), { couleur: COULEUR.aide, epaisseur: 1.5 })
  if (legende) fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- solides, probabilités, fonctions

/**
 * Un cône de révolution, de face : la base en ellipse (moitié arrière en pointillés), la hauteur en pointillés et le
 * rayon, qui font l'angle droit au centre de la base, et la génératrice (« slant height ») en couleur. Le triangle
 * rayon, hauteur, génératrice est celui de Pythagore. textes : { rayon, hauteur, generatrice } (une ou deux lignes).
 */
export function cone({ rayon: r, hauteur: h, k, textes = {}, legende }) {
  const fig = new Figure()
  const [rx, ry] = [r * k, Math.max(10, r * k * 0.28)]
  const O = [0, 0], A = [rx, 0], B = [-rx, 0], S = [0, -h * k]
  const ellipse = (t0, t1) => Array.from({ length: 41 }, (_, i) => {
    const t = t0 + ((t1 - t0) * i) / 40
    return [rx * Math.cos(t), ry * Math.sin(t)]
  })
  fig.trait(ellipse(Math.PI, 2 * Math.PI), { pointilles: true, epaisseur: 1.6, couleur: COULEUR.aide })
  fig.trait(ellipse(0, Math.PI), { epaisseur: 2.4 })
  fig.trait([B, S], { epaisseur: 2.4 })
  fig.trait([S, A], { epaisseur: 3.4, couleur: COULEUR.hyp })
  fig.trait([S, O], { pointilles: true, epaisseur: 2.4, couleur: COULEUR.opp })
  fig.trait([O, A], { epaisseur: 3, couleur: COULEUR.adj })
  fig.disque(O, 3)
  angleDroit(fig, O, S, A, 12)
  const centre = fois(plus(plus(O, A), S), 1 / 3)
  // La hauteur se cote à gauche, hors du cône (trop étroit pour son texte) : une flèche double et deux traits de rappel.
  if (textes.hauteur) {
    const xc = -rx - 34
    fig.trait([[xc - 8, S[1]], [-6, S[1]]], { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
    fig.trait([[xc - 8, 0], [-rx - 6, 0]], { couleur: COULEUR.aide, epaisseur: 1, pointilles: true })
    fleche(fig, [xc, S[1] + 2], [xc, -2], { couleur: COULEUR.opp, epaisseur: 1.8, double: true, pointe: 9 })
    fig.texte([xc - 10, S[1] / 2], textes.hauteur, { nx: -1, couleur: COULEUR.opp, gras: true })
  }
  if (textes.rayon) fig.texte(plus(fois(plus(O, A), 0.5), [0, ry + 8]), textes.rayon, { ny: 1, couleur: COULEUR.adj, gras: true })
  if (textes.generatrice) etiquetteCote(fig, S, A, centre, textes.generatrice, { couleur: COULEUR.hyp, gras: true, ecart: 12 })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * Une urne (un sac, une boîte) et ses boules, groupe par groupe, sur des lignes de `parLigne` boules ; sous l'urne, une
 * ligne par groupe : une boule témoin et son texte (« 5 red »). Un groupe inconnu ({ inconnu: true }) n'a pas de boules
 * comptables : une zone en pointillés, à sa couleur, porte son texte (« x green balls ? »), pour ne pas donner la réponse.
 * groupes : [{ nombre, couleur, contour, texte, inconnu }].
 */
export function urne({ groupes, parLigne = 6, R = 15, legende }) {
  const fig = new Figure()
  const pas = 2 * R + 8
  // La zone d'un groupe inconnu doit tenir son texte : l'urne s'élargit au besoin.
  const texteInconnu = Math.max(0, ...groupes.filter((g) => g.inconnu).map((g) => [...g.texte].length * 18 * 0.56))
  const largeur = Math.max(parLigne * pas + 16, texteInconnu + 64)
  const decalage = (largeur - (parLigne * pas + 16)) / 2
  let x = 0, y = 0
  const suivante = () => {
    const c = [decalage + 16 + x * pas + R, 22 + y * pas + R]
    if (++x === parLigne) { x = 0; y++ }
    return c
  }
  const dessins = []
  for (const g of groupes) {
    if (g.inconnu) continue
    for (let i = 0; i < g.nombre; i++) dessins.push([suivante(), g])
  }
  if (x) { x = 0; y++ }
  const inconnus = groupes.filter((g) => g.inconnu)
  const hautInconnus = 22 + y * pas
  const hauteur = hautInconnus + inconnus.length * (pas + 10) + 10
  // L'urne : une boîte ouverte en haut.
  fig.trait([[0, 8], [0, hauteur], [largeur, hauteur], [largeur, 8]], { epaisseur: 2.6 })
  for (const [c, g] of dessins) {
    fig.trait(arc(c, R, 0, 2 * Math.PI, 32), { ferme: true, remplir: g.couleur, couleur: g.contour ?? g.couleur, epaisseur: 1.6 })
  }
  inconnus.forEach((g, i) => {
    const y0 = hautInconnus + i * (pas + 10)
    fig.trait([[16, y0], [largeur - 16, y0], [largeur - 16, y0 + pas], [16, y0 + pas]], {
      ferme: true, pointilles: true, couleur: g.contour ?? g.couleur, epaisseur: 2.2, remplir: "#f3faf6",
    })
    fig.texte([largeur / 2, y0 + pas / 2], g.texte, { taille: 18, gras: true, couleur: g.contour ?? g.couleur })
  })
  // La légende des couleurs, sous l'urne.
  groupes.filter((g) => !g.inconnu).forEach((g, i) => {
    const c = [R, hauteur + 20 + i * (pas - 4) + R]
    fig.trait(arc(c, R * 0.75, 0, 2 * Math.PI, 24), { ferme: true, remplir: g.couleur, couleur: g.contour ?? g.couleur, epaisseur: 1.4 })
    fig.texte(plus(c, [R + 8, 0]), g.texte, { nx: 1, taille: 18, gras: true })
  })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/**
 * Des « machines » : une ou deux colonnes de valeurs encadrées, reliées par des flèches qui portent l'opération faite
 * (« × 4 », « g first »). Une colonne `sens: "bas"` se lit de haut en bas ; `sens: "haut"` de bas en haut (la
 * réciproque, qui défait les opérations dans l'ordre inverse, en face de celles qu'elle défait). Colonne :
 * { titre, couleur, sens, valeurs: [..], operations: [..] } (une opération de moins que de valeurs). Les opérations de
 * la colonne de gauche s'écrivent à gauche de ses flèches, celles de la colonne de droite à droite.
 */
export function machines({ colonnes, hauteurBoite = 44, ecartV = 58, ecartH = 90, legende }) {
  const fig = new Figure()
  const taille = 18
  const largeurTexte = (t) => [...t].length * taille * 0.56
  let x0 = 0
  colonnes.forEach((col, j) => {
    const couleur = col.couleur ?? COULEUR.trait
    const fond = { [COULEUR.hyp]: "#dff3e9", [COULEUR.adj]: "#fdebd0", [COULEUR.opp]: "#dbe6fb" }[couleur] ?? "#f3f4f6"
    const l = Math.max(...col.valeurs.map(largeurTexte)) + 30
    const n = col.valeurs.length
    const rangee = (i) => (col.sens === "haut" ? n - 1 - i : i)
    const haut = (r) => 40 + r * (hauteurBoite + ecartV)
    const cx = x0 + l / 2
    if (col.titre) fig.texte([cx, 18], col.titre, { taille: 19, gras: true, couleur })
    col.valeurs.forEach((v, i) => {
      const y = haut(rangee(i))
      fig.trait([[x0, y], [x0 + l, y], [x0 + l, y + hauteurBoite], [x0, y + hauteurBoite]], { ferme: true, remplir: fond, couleur, epaisseur: 2 })
      fig.texte([cx, y + hauteurBoite / 2], v, { taille, gras: true })
    })
    ;(col.operations ?? []).forEach((op, i) => {
      const [ra, rb] = [rangee(i), rangee(i + 1)]
      const depart = ra < rb ? haut(ra) + hauteurBoite + 4 : haut(ra) - 4
      const arrivee = ra < rb ? haut(rb) - 4 : haut(rb) + hauteurBoite + 4
      fleche(fig, [cx, depart], [cx, arrivee], { couleur, epaisseur: 2.6 })
      const gauche = j === 0 && colonnes.length > 1
      fig.texte([cx + (gauche ? -14 : 14), (depart + arrivee) / 2], op, { nx: gauche ? -1 : 1, taille: 17, gras: true, couleur })
    })
    x0 += l + ecartH + (j === 0 && colonnes.length > 1 ? 60 : 0)
  })
  if (legende) fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- chimie : formules, verrerie, dosage
export const largeurTexte = (t, taille) => [...t].length * taille * 0.56

/**
 * Une formule développée : des atomes (ou groupes) posés sur une grille (k pixels par unité, y vers le bas), reliés
 * par des liaisons simples, doubles ou triples. atomes : { id: [x, y, texte, { couleur, num }] } ; liaisons :
 * [[a, b, ordre, couleur]] ; textes : [{ en, texte, couleur, place }] ; fleches : [[de, vers, couleur]].
 */
export function molecule({ atomes, liaisons, k = 64, textes = [], fleches = [], numHaut = false, legende }, fig = new Figure(), decalage = [0, 0]) {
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
export function erlenmeyer(fig, [x, y], { h = 120, liquide, niveau = 45, bas = 50 } = {}) {
  const col = 12, cone = h - 38
  if (liquide) {
    const hw = bas - ((bas - col) * niveau) / cone
    fig.trait([[x - bas, y], [x + bas, y], [x + hw, y - niveau], [x - hw, y - niveau]], { ferme: true, remplir: liquide, couleur: liquide, epaisseur: 1 })
  }
  fig.trait([[x - col, y - h], [x - col, y - cone], [x - bas, y], [x + bas, y], [x + col, y - cone], [x + col, y - h]], { epaisseur: 2.2 })
}

/** Une burette : tube gradué de yHaut à yHaut + h, robinet et pointe en bas ; liquide de yHaut + plein à la fin. */
export function burette(fig, [x, yHaut], { h = 200, liquide, plein = 30 } = {}) {
  if (liquide) fig.trait([[x - 6, yHaut + plein], [x + 6, yHaut + plein], [x + 6, yHaut + h], [x - 6, yHaut + h]], { ferme: true, remplir: liquide, couleur: liquide, epaisseur: 1 })
  fig.trait([[x - 7, yHaut], [x - 7, yHaut + h], [x - 3, yHaut + h + 26]], { epaisseur: 2 })
  fig.trait([[x + 7, yHaut], [x + 7, yHaut + h], [x + 3, yHaut + h + 26]], { epaisseur: 2 })
  for (let g = 16; g < h; g += 16) fig.trait([[x - 7, yHaut + g], [x - 1, yHaut + g]], { epaisseur: 1, couleur: COULEUR.aide })
  fig.trait([[x - 16, yHaut + h + 8], [x + 16, yHaut + h + 8]], { epaisseur: 4 })
}

/** Le montage d'un dosage : support, burette (solution titrante), erlenmeyer (solution à doser), agitateur. */
export function montageDosage({ burettes, erlen, legende }) {
  const fig = new Figure()
  fig.trait([[-120, 334], [70, 334], [70, 344], [-120, 344]], { ferme: true, remplir: "#e5e7eb", couleur: COULEUR.trait, epaisseur: 1.5 })
  fig.trait([[-100, 334], [-100, 0]], { epaisseur: 4, couleur: "#4b5563" })
  fig.trait([[-100, 50], [-8, 50]], { epaisseur: 3, couleur: "#4b5563" })
  burette(fig, [0, 0], { h: 200, liquide: "#c084fc", plein: 34 })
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

/** Écrit chaque figure (nom → SVG) dans le dossier, et une page d'aperçu si on la demande (--apercu <fichier.html>). */
export function ecrireFigures(figures, dossier, argv = process.argv) {
  for (const [nom, svg] of Object.entries(figures)) writeFileSync(`${dossier}/${nom}.svg`, svg, "utf8")
  console.log(`${Object.keys(figures).length} figures dans ${dossier}`)
  const i = argv.indexOf("--apercu")
  if (i < 0) return
  const page = `<!doctype html><meta charset="utf-8"><body style="margin:16px;background:#eef2f0;font:14px Arial">` +
    Object.entries(figures).map(([nom, svg]) => `<figure style="display:inline-block;margin:8px;padding:8px;background:#fff;border-radius:8px;vertical-align:top">${svg}<figcaption>${nom}</figcaption></figure>`).join("") +
    "</body>"
  const sortie = argv[i + 1]
  writeFileSync(sortie && !sortie.startsWith("--") ? sortie : `${dossier}/apercu.html`, page, "utf8")
}
