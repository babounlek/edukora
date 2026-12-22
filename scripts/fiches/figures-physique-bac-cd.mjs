// Les figures des Fiches EduKora de physique du BAC C et D : mécanique (projectiles, plans inclinés, pendules, ressort,
// satellite), ondes et lumière, champs électrique et magnétique, circuits en alternatif, radioactivité. Un SVG autonome
// par figure, écrit dans backend/memos/donnees/figures/ ; le JSON (physique_bac_cd.json) les nomme.
//
//   node scripts/fiches/figures-physique-bac-cd.mjs                      écrit les figures
//   node scripts/fiches/figures-physique-bac-cd.mjs --apercu <page.html> écrit aussi une page d'aperçu
//
// Une figure d'exercice ne montre que les données, jamais le résultat.
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  COULEUR, Figure, SERIF, arc, arcAngle, blocs, cercle, ecrireFigures, fleche, fois, hachures, plus, renvoi, repereGraphique, sous,
  tableau, unite,
} from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const ROUGE = "#b91c1c", EAU = "#d6ebfa", GRIS = "#9ca3af", JAUNE = "#fde68a"
const [VERT, BLEU, ORANGE, AIDE] = [COULEUR.hyp, COULEUR.opp, COULEUR.adj, COULEUR.aide]
const rad = (d) => (d * Math.PI) / 180

// ---------------------------------------------------------------- outils

const note = (fig, P, t, [nx, ny] = [0, 0], couleur = COULEUR.trait, taille = 15, gras = true) =>
  fig.texte(P, t, { nx, ny, taille, gras, couleur })
const rect = (fig, x, y, l, h, opts = {}) => fig.trait([[x, y], [x + l, y], [x + l, y + h], [x, y + h]], { ferme: true, ...opts })
const vecteur = (fig, P, Q, couleur = VERT, epaisseur = 3) => fleche(fig, P, Q, { couleur, epaisseur, pointe: 11 })
const cotation = (fig, P, Q, couleur = AIDE) => fleche(fig, P, Q, { couleur, epaisseur: 1.4, double: true, pointe: 8 })
const courbe = (f, a, b, n = 160) => Array.from({ length: n + 1 }, (_, i) => f(a + ((b - a) * i) / n))
/** Des croix : un champ magnétique qui entre dans la feuille. */
function croix(fig, [x0, y0, x1, y1], pas = 34) {
  for (let x = x0; x <= x1; x += pas) for (let y = y0; y <= y1; y += pas) note(fig, [x, y], "×", [0, 0], "#93c5fd", 17, false)
}
/** Une bobine dessinée en spires, de x0 sur n spires. */
function spires(fig, [x0, y0], n = 6, pas = 13, couleur = ORANGE) {
  for (let i = 0; i < n; i++) fig.trait(courbe((t) => [x0 + i * pas + 7 * Math.sin(t), y0 - 16 * Math.cos(t)], 0, 2 * Math.PI, 30), { couleur, epaisseur: 2 })
}
function condensateur(fig, [x, y]) {
  for (const dx of [-6, 6]) fig.trait([[x + dx, y - 20], [x + dx, y + 20]], { epaisseur: 3.4 })
}

// ---------------------------------------------------------------- mécanique

/** La trajectoire d'un projectile : y = x tan α − g x² / (2 v₀² cos² α), depuis la hauteur h. */
function projectile({ v0, alpha, g, h = 0, k, textes = {}, legende, trajectoire = true }) {
  const fig = new Figure()
  const a = rad(alpha), T = (v0 * Math.sin(a) + Math.sqrt((v0 * Math.sin(a)) ** 2 + 2 * g * h)) / g
  const p = (x, y) => [x * k, -y * k]
  const point = (t) => p(v0 * Math.cos(a) * t, h + v0 * Math.sin(a) * t - (g * t * t) / 2)
  const xmax = v0 * Math.cos(a) * T, ts = (v0 * Math.sin(a)) / g, S = point(ts)
  fig.trait([p(-1, 0), p(xmax * 1.08, 0)], { epaisseur: 2 })
  vecteur(fig, p(0, 0), [0, -(Math.max(h - S[1] / -k, 0) || -S[1] / k) * k - 30], AIDE, 1.6)
  note(fig, [0, S[1] - 36], "y", [-1, 0], AIDE)
  note(fig, p(xmax * 1.09, 0), "x", [1, 0], AIDE)
  note(fig, p(0, 0), "O", [-1, 1], COULEUR.trait, 17)
  const depart = p(0, h)
  if (h) {
    fig.disque(depart, 5)
    note(fig, [depart[0] - 8, depart[1] / 2], textes.h, [-1, 0], ORANGE)
  }
  if (trajectoire) fig.trait(courbe(point, 0, T), { couleur: BLEU, epaisseur: 2.4 })
  const bout = plus(depart, [70 * Math.cos(a), -70 * Math.sin(a)])
  vecteur(fig, depart, bout, VERT)
  note(fig, bout, textes.v0, [-0.6, -1], VERT)
  fig.trait([depart, plus(depart, [62, 0])], { couleur: AIDE, epaisseur: 1.2, pointilles: true })
  arcAngle(fig, depart, plus(depart, [40, 0]), bout, `${alpha}°`, 30)
  if (textes.fleche) {
    fig.trait([S, [S[0], 0]], { couleur: ORANGE, epaisseur: 1.6, pointilles: true })
    note(fig, [S[0] + 6, S[1] / 2], textes.fleche, [1, 0], ORANGE)
  }
  if (textes.portee) {
    cotation(fig, [0, 34], [xmax * k, 34], VERT)
    note(fig, [(xmax * k) / 2, 42], textes.portee, [0, 1], VERT)
  }
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Un plan incliné et son solide, avec au choix les forces. */
function plan({ alpha = 30, textes = [], forces = true, angle, legende, bille = false }) {
  const fig = new Figure()
  const a = rad(alpha), L = 320
  const H = [L * Math.cos(a), -L * Math.sin(a)], O = [0, 0]
  fig.trait([O, [H[0], 0], H], { ferme: true, remplir: "#f3f4f6", epaisseur: 2 })
  arcAngle(fig, O, [100, 0], H, angle ?? `${alpha}°`, 52)
  const u = [Math.cos(a), -Math.sin(a)], n = [-Math.sin(a), -Math.cos(a)]
  const pied = fois(u, 170)
  const centre = plus(plus(pied, fois(u, 18)), fois(n, 18))
  if (bille) cercle(fig, centre, 18, { remplir: "#dbe6fb", couleur: BLEU })
  else fig.trait([pied, plus(pied, fois(u, 36)), plus(plus(pied, fois(u, 36)), fois(n, 36)), plus(pied, fois(n, 36))], { ferme: true, remplir: "#dbe6fb", couleur: BLEU, epaisseur: 2 })
  if (forces) {
    vecteur(fig, centre, plus(centre, [0, 92]), ROUGE)
    note(fig, plus(centre, [8, 82]), "P", [1, 0], ROUGE, 18)
    vecteur(fig, centre, plus(centre, fois(n, 80)), BLEU)
    note(fig, plus(centre, fois(n, 90)), "R", [0, -1], BLEU, 18)
    if (forces !== "sans-frottement") {
      vecteur(fig, plus(centre, fois(u, 20)), plus(centre, fois(u, 76)), ORANGE)
      note(fig, plus(centre, fois(u, 82)), "f", [1, -0.6], ORANGE, 18)
    }
    const d = plus(centre, fois(n, 44))
    vecteur(fig, plus(d, fois(u, -30)), plus(d, fois(u, -100)), VERT, 2)
    note(fig, plus(d, fois(u, -108)), "a", [-1, 0], VERT, 17)
  }
  textes.forEach((t, i) => note(fig, [H[0] + 30, H[1] + 40 + i * 22], t, [1, 0]))
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Un pendule : le fil, la boule, la verticale et l'angle. */
function pendule({ theta = 30, textes = [], vitesse, longueur = "l", legende, angle }) {
  const fig = new Figure()
  const L = 210, t = rad(theta), M = [L * Math.sin(t), L * Math.cos(t)]
  fig.trait([[-60, 0], [60, 0]], { epaisseur: 3 })
  hachures(fig, [-60, -12, 60, 0])
  fig.trait([[0, 0], [0, L + 26]], { couleur: AIDE, epaisseur: 1.4, pointilles: true })
  fig.trait([[0, 0], M], { epaisseur: 2.2 })
  cercle(fig, M, 14, { remplir: "#dbe6fb", couleur: BLEU })
  note(fig, plus(fois(M, 0.55), [14, -4]), longueur, [1, -0.3])
  if (theta) arcAngle(fig, [0, 0], [0, 80], M, angle ?? "θ", 66)
  if (vitesse) {
    vecteur(fig, plus(M, [16, 0]), plus(M, [84, 0]), VERT)
    note(fig, plus(M, [90, 0]), vitesse, [1, 0], VERT)
  }
  textes.forEach((s, i) => note(fig, [-80, 70 + i * 24], s, [-1, 0]))
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Une tige homogène qui oscille autour de son extrémité O, avec au choix une masse au bout. */
function tige({ masse, textes = [], cotes = true, legende }) {
  const fig = new Figure()
  const t = rad(25), L = 230, u = [Math.sin(t), Math.cos(t)], n = [u[1], -u[0]]
  const P = (d) => fois(u, d)
  fig.trait([[0, 0], [0, L + 20]], { couleur: AIDE, epaisseur: 1.4, pointilles: true })
  fig.trait([[0, 0], P(L)], { epaisseur: 7, couleur: "#64748b" })
  cercle(fig, [0, 0], 7, { remplir: "#ffffff" })
  note(fig, [-10, -4], "O (axe Δ)", [-1, -1])
  if (masse) {
    cercle(fig, P(L), 16, { remplir: "#dbe6fb", couleur: BLEU })
    note(fig, plus(P(L), [22, 4]), "masse M", [1, 0], BLEU)
  }
  const dG = masse ? (3 * L) / 4 : L / 2
  fig.disque(P(dG), 5, ROUGE)
  note(fig, plus(P(dG), [-12, 6]), "G", [-1, 0.4], ROUGE, 18)
  vecteur(fig, P(dG), plus(P(dG), [0, 62]), ROUGE, 2.6)
  note(fig, plus(P(dG), [8, 52]), "P", [1, 0], ROUGE, 17)
  if (cotes) {
    cotation(fig, plus(P(0), fois(n, 36)), plus(P(L), fois(n, 36)))
    note(fig, plus(P(L * 0.45), fois(n, 46)), masse ? "2R" : "L", [1, 0], AIDE, 17)
  }
  arcAngle(fig, [0, 0], [0, 80], u.map((v) => v * 80), "θ", 58)
  textes.forEach((s, i) => note(fig, [170, 30 + i * 24], s, [1, 0]))
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Un ressort vertical dessiné en zigzag entre deux ordonnées. */
function ressort(fig, x, y0, y1, n = 8) {
  const pts = [[x, y0], [x, y0 + 8]]
  for (let i = 0; i < n * 2; i++) pts.push([x + (i % 2 ? 12 : -12), y0 + 8 + ((i + 0.5) * (y1 - y0 - 16)) / (n * 2)])
  pts.push([x, y1 - 8], [x, y1])
  fig.trait(pts, { epaisseur: 2 })
}
function ressorts({ textes, legende }) {
  const fig = new Figure()
  fig.trait([[-40, 0], [300, 0]], { epaisseur: 3 })
  hachures(fig, [-40, -12, 300, 0])
  const etats = [[0, 100, "à vide"], [130, 160, "équilibre"], [260, 200, "en mouvement"]]
  etats.forEach(([x, y, t], i) => {
    ressort(fig, x, 0, y)
    if (i) rect(fig, x - 22, y, 44, 34, { remplir: "#dbe6fb", couleur: BLEU })
    note(fig, [x, 262], t, [0, 1])
  })
  for (const y of [100, 160]) fig.trait([[-30, y], [300, y]], { couleur: AIDE, epaisseur: 1, pointilles: true })
  cotation(fig, [70, 100], [70, 160], ORANGE)
  note(fig, [62, 130], textes.dl, [-1, 0], ORANGE)
  cotation(fig, [320, 160], [320, 200], VERT)
  note(fig, [328, 180], textes.x, [1, 0], VERT)
  vecteur(fig, [190, 140], [190, 246], AIDE, 1.6)
  note(fig, [198, 240], "x", [1, 0], AIDE)
  fig.legende(legende)
  return fig.svg()
}

/** La Terre et l'orbite circulaire d'un satellite. */
function satellite({ textes, legende }) {
  const fig = new Figure()
  const R = 70, r = 140
  cercle(fig, [0, 0], R, { remplir: "#dbe6fb", couleur: BLEU })
  cercle(fig, [0, 0], r, { couleur: AIDE, epaisseur: 1.4, pointilles: true })
  fig.disque([0, 0], 4)
  note(fig, [-6, 4], "O", [-1, 1])
  const S = [r * Math.cos(rad(-50)), r * Math.sin(rad(-50))]
  cercle(fig, S, 9, { remplir: ORANGE, couleur: ORANGE })
  const t = unite([S[1], -S[0]])
  vecteur(fig, S, plus(S, fois(t, 85)), VERT)
  note(fig, plus(S, fois(t, 92)), textes.v, [-0.6, -1], VERT)
  fleche(fig, [0, 0], fois(unite(S), r - 10), { epaisseur: 1.6, pointe: 8 })
  note(fig, fois(unite(S), R + 22), textes.r, [1, 0.3])
  fleche(fig, [0, 0], [-R * Math.cos(rad(20)), R * Math.sin(rad(20))], { epaisseur: 1.6, pointe: 8, couleur: BLEU })
  note(fig, [-30, 24], textes.R, [0, 1], BLEU)
  fig.legende(legende)
  return fig.svg()
}

/** Deux astres : la Terre et un point ou un astre à la distance d. */
function astres({ d, legende }) {
  const fig = new Figure()
  cercle(fig, [0, 0], 56, { remplir: "#dbe6fb", couleur: BLEU })
  note(fig, [0, 0], "Terre", [0, 0], BLEU, 16)
  cercle(fig, [340, 0], 20, { remplir: "#e5e7eb", couleur: AIDE })
  note(fig, [340, 28], "Lune", [0, 1])
  cotation(fig, [0, 86], [340, 86])
  note(fig, [170, 92], d, [0, 1], AIDE)
  note(fig, [250, -12], "champ G = ?", [0, -1], ROUGE, 17)
  fig.trait([[56, 0], [320, 0]], { couleur: AIDE, epaisseur: 1, pointilles: true })
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- ondes et lumière

/** La corde ou la surface de l'eau : une sinusoïde, ses crêtes, des points. */
function onde({ longueurs, k = 80, points = [], cotes = [], cretes = 0, legende }) {
  const fig = new Figure()
  const A = 36, x1 = longueurs * k
  fig.trait([[0, 0], [x1, 0]], { couleur: AIDE, epaisseur: 1.2, pointilles: true })
  fig.trait(courbe((x) => [x, -A * Math.cos((2 * Math.PI * x) / k)], 0, x1, 300), { couleur: BLEU, epaisseur: 2.6 })
  for (let i = 0; i < cretes; i++) note(fig, [i * k, -A - 4], String(i + 1), [0, -1], ORANGE, 15)
  for (const { x, nom, y = 0 } of points) {
    const P = [x * k, -A * Math.cos(2 * Math.PI * x) * y]
    fig.disque(P, 5.5, ROUGE)
    note(fig, plus(P, [0, 10]), nom, [0, 1], ROUGE, 17)
  }
  for (const { de, a, texte, dy = 66 } of cotes) {
    cotation(fig, [de * k, dy], [a * k, dy], VERT)
    note(fig, [((de + a) / 2) * k, dy + 6], texte, [0, 1], VERT)
  }
  fig.legende(legende)
  return fig.svg()
}

/** Le montage des fentes de Young : source, deux fentes, écran à franges. */
function young({ a, D, ecran, legende }) {
  const fig = new Figure()
  fig.disque([-80, 0], 8, "#f59e0b")
  note(fig, [-80, 14], "S", [0, 1])
  for (const [y0, y1] of [[-100, -28], [-16, 16], [28, 100]]) fig.trait([[0, y0], [0, y1]], { epaisseur: 6 })
  for (const y of [-22, 22]) {
    fig.trait([[-80, 0], [0, y]], { couleur: "#f59e0b", epaisseur: 1.4 })
    fig.trait([[0, y], [240, 0]], { couleur: "#f59e0b", epaisseur: 1.4 })
  }
  note(fig, [-8, -22], "S₁", [-1, 0]); note(fig, [-8, 22], "S₂", [-1, 0])
  cotation(fig, [-40, -22], [-40, 22], ORANGE)
  note(fig, [-46, -44], a, [-1, 0], ORANGE)
  fig.trait([[240, -100], [240, 100]], { epaisseur: 2 })
  for (let i = -5; i <= 5; i++) rect(fig, 250, i * 16 - 5, 26, 10, { remplir: "#f59e0b", couleur: "#f59e0b", epaisseur: 0.5 })
  note(fig, [284, 0], ecran, [1, 0], VERT)
  note(fig, [263, -104], "écran", [0, -1])
  cotation(fig, [0, 120], [240, 120])
  note(fig, [120, 126], D, [0, 1], AIDE)
  fig.legende(legende)
  return fig.svg()
}

/** L'écran : la position d'un point M parmi les franges, en interfranges. */
function franges() {
  const fig = new Figure()
  const i = 56
  for (let k = 0; k <= 5; k++) {
    rect(fig, k * i - 13, 0, 26, 60, { remplir: JAUNE, couleur: JAUNE, epaisseur: 0.5 })
    note(fig, [k * i, -6], String(k), [0, -1], ORANGE)
  }
  rect(fig, -28, 0, 5.5 * i + 28, 60, { couleur: AIDE, epaisseur: 1.2 })
  const x = 4.5 * i
  fig.trait([[x, -34], [x, 74]], { couleur: ROUGE, epaisseur: 2.4 })
  note(fig, [x, -38], "M", [0, -1], ROUGE, 18)
  cotation(fig, [0, 86], [x, 86], VERT)
  note(fig, [x / 2, 92], "x = 4,05 mm = 4,5 i", [0, 1], VERT)
  fig.legende(["M est entre les franges brillantes 4 et 5 :", "au milieu d'une frange sombre"])
  return fig.svg()
}

/** Une hélice à trois pales. */
function helice() {
  const fig = new Figure()
  for (const d of [-90, 30, 150]) {
    const u = [Math.cos(rad(d)), Math.sin(rad(d))], n = [-u[1], u[0]]
    fig.trait(courbe((t) => plus(fois(u, 55 + 55 * Math.cos(t)), fois(n, 22 * Math.sin(t))), 0, 2 * Math.PI, 60), { ferme: true, remplir: "#dbe6fb", couleur: BLEU })
  }
  cercle(fig, [0, 0], 12, { remplir: GRIS })
  const tour = arc([0, 0], 130, rad(-60), rad(0), 30)
  fig.trait(tour, { couleur: VERT, epaisseur: 2.4 })
  fleche(fig, tour.at(-2), tour.at(-1), { couleur: VERT, epaisseur: 2.4, pointe: 11 })
  note(fig, [132, -60], "N tr/s", [1, 0], VERT)
  note(fig, [132, 60], ["100 éclairs", "par seconde"], [1, 0], ORANGE)
  fig.legende(["Entre deux éclairs, si une pale prend la place d'une autre", "(un tiers de tour), l'hélice paraît immobile"])
  return fig.svg()
}

/** Deux sources et les points d'amplitude maximale sur le segment S₁S₂. */
function maxima() {
  const fig = new Figure()
  const k = 4.6, L = 82, l = 23
  fig.trait([[0, 0], [L * k, 0]], { epaisseur: 2 })
  for (const [x, n] of [[0, "S₁"], [L * k, "S₂"]]) {
    fig.disque([x, 0], 7, BLEU)
    note(fig, [x, -12], n, [0, -1], BLEU, 17)
  }
  for (let i = -3; i <= 3; i++) {
    const x = (L / 2 + (i * l) / 2) * k
    fig.disque([x, 0], 5, ROUGE)
    note(fig, [x, 10], String(i), [0, 1], ROUGE)
  }
  cotation(fig, [0, 46], [L * k, 46])
  note(fig, [(L * k) / 2, 52], "S₁S₂ = 82 mm ; λ = 23 mm", [0, 1], AIDE)
  fig.legende(["7 points d'amplitude maximale (k de −3 à 3),", "distants de λ/2"])
  return fig.svg()
}

/** La cellule photoélectrique : un photon arrive sur le métal, un électron sort. */
function photo({ photon, metal, electron, legende }) {
  const fig = new Figure()
  rect(fig, 0, 100, 300, 46, { remplir: "#d1d5db" })
  note(fig, [150, 123], metal, [0, 0])
  const onduler = courbe((t) => [30 + 100 * t - 7 * Math.sin(t * 34) * 0.7, 10 + 86 * t + 7 * Math.sin(t * 34) * 0.7], 0, 0.93, 140)
  fig.trait(onduler, { couleur: "#f59e0b", epaisseur: 2.2 })
  fleche(fig, onduler.at(-1), [130, 98], { couleur: "#f59e0b", epaisseur: 2.2, pointe: 11 })
  note(fig, [40, 0], photon, [0, -1], ORANGE)
  cercle(fig, [180, 66], 11, { remplir: "#dbe6fb", couleur: BLEU })
  note(fig, [180, 66], "−", [0, 0], BLEU, 18)
  vecteur(fig, [188, 56], [230, 18], VERT)
  note(fig, [234, 14], electron, [1, -0.4], VERT)
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- champs

/** Deux plaques et le champ E entre elles ; des particules qui entrent, avec ou sans trajectoire. */
function plaques({ particules, deviation, L, E, legende }) {
  const fig = new Figure()
  fig.trait([[0, -76], [240, -76]], { epaisseur: 6, couleur: ROUGE })
  fig.trait([[0, 76], [240, 76]], { epaisseur: 6, couleur: BLEU })
  note(fig, [-8, -76], "+", [-1, 0], ROUGE, 22); note(fig, [-8, 76], "−", [-1, 0], BLEU, 22)
  for (const x of [60, 185]) vecteur(fig, [x, -62], [x, -8], AIDE, 1.8)
  note(fig, [68, -44], E, [1, 0], AIDE)
  fig.trait([[-90, 0], [320, 0]], { couleur: AIDE, epaisseur: 1, pointilles: true })
  vecteur(fig, [-90, 0], [-30, 0], VERT)
  note(fig, [-60, -10], "v₀", [0, -1], VERT, 18)
  note(fig, [-96, 0], particules, [-1, 0])
  if (deviation) {
    // Un électron est dévié vers la plaque positive, à l'opposé de E.
    fig.trait(courbe((x) => [x, -((x / 240) ** 2) * 52], 0, 240, 60), { couleur: VERT, epaisseur: 2.6 })
    fig.trait([[240, -52], [240, 0]], { couleur: ORANGE, epaisseur: 2.4 })
    note(fig, [248, -26], "y = ?", [1, 0], ORANGE)
  }
  cotation(fig, [0, 102], [240, 102])
  note(fig, [120, 108], L, [0, 1], AIDE)
  fig.legende(legende)
  return fig.svg()
}

/** Une particule dans un champ magnétique entrant (croix) : un arc de cercle. */
function cyclotron() {
  const fig = new Figure()
  croix(fig, [-110, -110, 130, 110], 40)
  const R = 80
  cercle(fig, [0, 0], R, { couleur: VERT, epaisseur: 2.4 })
  fig.disque([0, 0], 4)
  // Électron (charge négative), B entrant : en bas du cercle il va vers la gauche, la force -e v ∧ B remonte vers le centre.
  cercle(fig, [0, R], 9, { remplir: "#dbe6fb", couleur: BLEU })
  note(fig, [0, R], "−", [0, 0], BLEU, 16)
  vecteur(fig, [-20, R + 24], [-82, R + 24], BLEU, 2.6)
  note(fig, [-86, R + 24], "v", [-1, 0], BLEU, 18)
  vecteur(fig, [0, R - 10], [0, 30], ROUGE)
  note(fig, [8, 46], "F", [1, 0], ROUGE, 18)
  fleche(fig, [0, 0], [R * Math.cos(rad(-30)), R * Math.sin(rad(-30))], { epaisseur: 1.6, pointe: 8 })
  note(fig, [38, -28], "R", [0, -1], COULEUR.trait, 17)
  note(fig, [150, -90], ["B entre dans", "la feuille"], [1, 0], BLEU)
  fig.legende(["La force, toujours vers le centre, fait tourner :", "R = mv / (eB)"])
  return fig.svg()
}
function deflexion() {
  const fig = new Figure()
  rect(fig, 0, -130, 150, 190, { remplir: "#eff6ff", couleur: AIDE, epaisseur: 1.4 })
  croix(fig, [18, -112, 140, 50], 34)
  fig.trait([[-80, 0], [0, 0]], { couleur: VERT, epaisseur: 2.6 })
  vecteur(fig, [-80, 0], [-24, 0], VERT)
  note(fig, [-44, -10], "v", [0, -1], VERT, 18)
  const R = 270, fin = Math.asin(150 / R)
  const bout = [150, -(R - R * Math.cos(fin))]
  fig.trait(courbe((t) => [R * Math.sin(t), -(R - R * Math.cos(t))], 0, fin, 60), { couleur: VERT, epaisseur: 2.6 })
  const t = [Math.cos(fin), -Math.sin(fin)]
  vecteur(fig, bout, plus(bout, fois(t, 90)), VERT)
  fig.trait([bout, plus(bout, [90, 0])], { couleur: AIDE, epaisseur: 1.4, pointilles: true })
  arcAngle(fig, bout, plus(bout, [60, 0]), plus(bout, fois(t, 60)), "α = ?", 56, true)
  cotation(fig, [0, 80], [150, 80])
  note(fig, [75, 86], "l = 18 cm", [0, 1], AIDE)
  note(fig, [75, -138], "B (R = ?)", [0, -1], BLEU)
  fig.legende("Schéma sans échelle : la particule sort en ligne droite")
  return fig.svg()
}

/** Le sélecteur : E et B croisés, la particule qui passe tout droit. */
function selecteur() {
  const fig = new Figure()
  fig.trait([[0, -76], [260, -76]], { epaisseur: 6, couleur: ROUGE })
  fig.trait([[0, 76], [260, 76]], { epaisseur: 6, couleur: BLEU })
  note(fig, [-8, -76], "+", [-1, 0], ROUGE, 22); note(fig, [-8, 76], "−", [-1, 0], BLEU, 22)
  croix(fig, [20, -50, 250, 60], 46)
  fig.trait([[-70, 0], [320, 0]], { couleur: VERT, epaisseur: 2.2 })
  vecteur(fig, [260, 0], [330, 0], VERT)
  cercle(fig, [130, 0], 12, { remplir: "#fee2e2", couleur: ROUGE })
  note(fig, [130, 0], "+", [0, 0], ROUGE, 17)
  vecteur(fig, [130, -16], [130, -62], BLEU)
  note(fig, [138, -48], "F magnétique", [1, 0], BLEU, 14)
  vecteur(fig, [130, 16], [130, 62], ORANGE)
  note(fig, [138, 50], "F électrique", [1, 0], ORANGE, 14)
  note(fig, [-76, 0], "v", [-1, 0], VERT, 18)
  fig.legende(["Les deux forces se compensent : qE = qvB,", "donc v = E / B"])
  return fig.svg()
}

/** Des rails vus de dessus, avec la tige, le courant, le champ et la force. */
function rails() {
  const fig = new Figure()
  croix(fig, [20, -40, 300, 40], 40)
  for (const y of [-60, 60]) fig.trait([[-30, y], [320, y]], { epaisseur: 4 })
  fig.trait([[110, -74], [110, 74]], { epaisseur: 8, couleur: ORANGE })
  vecteur(fig, [94, -34], [94, 34], ROUGE, 2.4)
  note(fig, [88, 0], "I", [-1, 0], ROUGE, 18)
  vecteur(fig, [118, 0], [220, 0], VERT)
  note(fig, [228, 0], "F = IlB", [1, 0], VERT, 17)
  cotation(fig, [-44, -60], [-44, 60])
  note(fig, [-50, 0], "l = 10 cm", [-1, 0], AIDE)
  note(fig, [145, -82], "vue de dessus ; B entre dans la feuille", [0, -1], BLEU)
  fig.legende("La force entraîne la tige le long des rails")
  return fig.svg()
}
function railsInclines() {
  const fig = new Figure()
  const a = rad(14), L = 330, H = [L * Math.cos(a), -L * Math.sin(a)]
  fig.trait([[0, 0], [H[0], 0], H], { ferme: true, remplir: "#f3f4f6", epaisseur: 2 })
  arcAngle(fig, [0, 0], [200, 0], H, "8°", 120)
  const u = [Math.cos(a), -Math.sin(a)], n = [-Math.sin(a), -Math.cos(a)]
  const C = plus(fois(u, 190), fois(n, 14))
  cercle(fig, C, 14, { remplir: "#fdebd0", couleur: ORANGE })
  vecteur(fig, plus(C, [-104, 0]), plus(C, [-18, 0]), VERT)
  note(fig, plus(C, [-108, 0]), "F", [-1, 0], VERT, 18)
  vecteur(fig, C, plus(C, [0, 92]), ROUGE)
  note(fig, plus(C, [8, 80]), "P", [1, 0], ROUGE, 18)
  vecteur(fig, C, plus(C, fois(n, 80)), BLEU)
  note(fig, plus(C, fois(n, 90)), "R", [0, -1], BLEU, 18)
  vecteur(fig, [-20, -130], [-20, -70], AIDE, 2)
  note(fig, [-12, -110], "B = 0,1 T (vertical)", [1, -0.4], AIDE)
  note(fig, [H[0] + 24, H[1] + 20], ["m = 60,8 g", "l = 12 cm", "I = ?"], [1, 0])
  fig.legende("La tige (vue en bout) reste immobile : les forces se compensent")
  return fig.svg()
}

// ---------------------------------------------------------------- circuits

/** Un circuit fermé : source (ou interrupteur) à gauche, dipôles en haut. */
function circuit({ gauche, dipoles, legende }) {
  const fig = new Figure()
  const W = 120 + dipoles.length * 160, H = 140
  fig.trait([[0, 0], [W, 0]], { epaisseur: 2 })
  fig.trait([[W, 0], [W, H], [0, H], [0, 0]], { epaisseur: 2 })
  if (gauche.type === "alternatif") {
    cercle(fig, [0, H / 2], 22, { remplir: "#ffffff" })
    note(fig, [0, H / 2], "~", [0, 0], COULEUR.trait, 24)
  } else {
    rect(fig, -12, H / 2 - 26, 24, 52, { remplir: "#ffffff", couleur: "#ffffff" })
    condensateur(fig, [0, H / 2])
  }
  note(fig, [-30, H / 2], gauche.texte, [-1, 0])
  dipoles.forEach((d, i) => {
    const x = 110 + i * 160
    rect(fig, x - 46, -18, 92, 36, { remplir: "#ffffff", couleur: "#ffffff" })
    if (d.type === "bobine") spires(fig, [x - 33, 0])
    if (d.type === "condensateur") {
      fig.trait([[x - 46, 0], [x - 6, 0]], { epaisseur: 2 }); fig.trait([[x + 6, 0], [x + 46, 0]], { epaisseur: 2 })
      condensateur(fig, [x, 0])
    }
    note(fig, [x, -26], d.texte, [0, -1], d.type === "bobine" ? ORANGE : BLEU)
  })
  fig.legende(legende)
  return fig.svg()
}

// ---------------------------------------------------------------- les fiches
const FIGURES = {
  "physique-bac-desintegration-exemple": tableau({
    lignes: [["", "Avant", "Après"], ["Nombre de masse A", "238", "206 + 4x"], ["Charge Z", "92", "82 + 2x − y"]],
    enTete: true,
    legende: ["A et Z se conservent : α emporte A = 4 et Z = 2 ;", "β⁻ a A = 0 et Z = −1"],
  }),
  "physique-bac-decroissance-exemple": repereGraphique({
    x: [0, 120], y: [0, 1.1], kx: 3, ky: 190, pasX: 30, pasY: 0.5, titres: { x: "t (ans)", y: "N / N₀" },
    elements: [
      { courbe: courbe((t) => [t, 2 ** (-t / 30)], 0, 120) },
      { segment: [[0, 0.5], [30, 0.5]], couleur: ORANGE, pointilles: true }, { segment: [[30, 0], [30, 0.5]], couleur: ORANGE, pointilles: true },
      { segment: [[0, 0.1], [99.7, 0.1]], couleur: VERT, pointilles: true }, { segment: [[99.7, 0], [99.7, 0.1]], couleur: VERT, pointilles: true },
      { texte: "T = 30 ans : la moitié", en: [33, 0.55], place: [1, -1], couleur: ORANGE },
      { texte: "10 % à 99,7 ans", en: [99.7, 0.16], place: [0, -1], couleur: VERT },
    ],
    legende: ["À chaque période, il reste deux fois moins de noyaux"],
  }),
  "physique-bac-photoelectrique-energie-exemple": (() => {
    const fig = new Figure()
    const k = 110
    rect(fig, 0, 0, 2.82 * k, 40, { remplir: JAUNE })
    note(fig, [1.41 * k, 20], "photon : hc/λ = 2,82 eV", [0, 0])
    rect(fig, 0, 56, 1.88 * k, 40, { remplir: "#e5e7eb" })
    note(fig, [0.94 * k, 76], "extraction : 1,88 eV", [0, 0])
    rect(fig, 1.88 * k, 56, 0.94 * k, 40, { remplir: "#dff3e9", couleur: VERT })
    note(fig, [2.35 * k, 76], "0,94 eV", [0, 0], VERT)
    note(fig, [2.35 * k, 104], "Ec max", [0, 1], VERT)
    fig.legende(["L'énergie du photon sert d'abord à arracher l'électron ;", "le reste est son énergie cinétique maximale"])
    return fig.svg()
  })(),
  "physique-bac-photoelectrique-energie-exercice": photo({
    photon: "photon : λ = 0,60 µm", metal: "métal : W₀ = 3,0 × 10⁻¹⁹ J", electron: "Ec max = ?",
    legende: ["U₀ : la tension qui arrête les électrons les plus rapides"],
  }),
  "physique-bac-onde-point-exemple": onde({
    longueurs: 3.5, points: [{ x: 0, nom: "S", y: 1 }, { x: 3.5, nom: "M", y: 1 }],
    cotes: [{ de: 0, a: 3.5, texte: "d = 80,5 mm = 3,5 λ" }],
    legende: ["Quand S est en haut, M est en bas :", "ils vibrent en opposition de phase"],
  }),
  "physique-bac-young-exemple": young({ a: "a = 0,20 mm", D: "D = 1,50 m", ecran: "6 i = 28,5 mm", legende: "L'interfrange i sépare deux franges brillantes voisines" }),
  "physique-bac-young-exercice": young({ a: "a = 0,50 mm", D: "D = 1,0 m", ecran: "i = ?", legende: "λ = 0,50 × 10⁻⁶ m" }),
  "physique-bac-projectile-exemple": projectile({
    v0: 20, alpha: 60, g: 10, k: 9, textes: { v0: "v₀ = 20 m/s" },
    legende: ["La vitesse initiale a deux composantes :", "v₀ cos α sur x et v₀ sin α sur y"],
  }),
  "physique-bac-projectile-exercice": projectile({
    v0: 14, alpha: 54, g: 9.8, h: 2.3, k: 18, trajectoire: false, textes: { v0: "v₀ = 14 m/s", h: "2,3 m" },
    legende: "g = 9,8 m/s² ; écris l'équation de la trajectoire",
  }),
  "physique-bac-longueur-onde-exemple": onde({
    longueurs: 4, cretes: 5, k: 90, cotes: [{ de: 0, a: 4, texte: "4 λ = 92 mm" }, { de: 0, a: 1, texte: "λ", dy: 108 }],
    legende: "De la 1re à la 5e ride : 4 longueurs d'onde, pas 5",
  }),
  "physique-bac-irradiation-exemple": (() => {
    const fig = new Figure()
    const bonhomme = (x) => {
      cercle(fig, [x, 0], 18, { remplir: "#f1f5f9" })
      fig.trait([[x, 18], [x, 80]], { epaisseur: 3 }); fig.trait([[x - 30, 40], [x + 30, 40]], { epaisseur: 3 })
      fig.trait([[x - 24, 130], [x, 80], [x + 24, 130]], { epaisseur: 3 })
    }
    cercle(fig, [0, 40], 16, { remplir: JAUNE, couleur: ORANGE })
    note(fig, [0, 40], "☢", [0, 0], ORANGE, 20)
    for (const y of [24, 40, 56]) fleche(fig, [22, y], [76, y], { couleur: ORANGE, epaisseur: 2, pointe: 8, pointilles: true })
    bonhomme(115)
    note(fig, [60, 150], ["irradiation :", "la source reste dehors"], [0, 1])
    bonhomme(320)
    for (const [dx, dy] of [[-6, 34], [8, 52], [0, 66], [-24, 40], [22, 40], [10, 4]]) fig.disque([320 + dx, dy], 4.5, ORANGE)
    note(fig, [320, 150], ["contamination :", "la substance est sur ou dans le corps"], [0, 1])
    fig.legende("S'éloigner arrête l'irradiation, pas la contamination")
    return fig.svg()
  })(),
  "physique-bac-phase-exemple": pendule({
    theta: 0, vitesse: "v > 0", textes: ["à t = 0 :", "θ = 0"], legende: "Le pendule passe par l'équilibre dans le sens positif",
  }),
  "physique-bac-phase-exercice": pendule({
    theta: 24, angle: "9°", textes: ["à t = 0 :", "lâché sans", "vitesse"], legende: "f = 0,66 Hz ; écris θ(t) (angle exagéré sur le dessin)",
  }),
  "physique-bac-portee-exemple": projectile({
    v0: 20, alpha: 60, g: 10, k: 9, textes: { v0: "v₀ = 20 m/s", fleche: "flèche : 15 m", portee: "portée : 34,6 m" },
    legende: "Portée : y = 0 ; flèche : vitesse verticale nulle",
  }),
  "physique-bac-portee-exercice": projectile({
    v0: 14, alpha: 54, g: 9.8, h: 2.3, k: 18, textes: { v0: "v₀ = 14 m/s", h: "2,3 m", fleche: "hauteur max = ?" },
    legende: ["g = 9,8 m/s² ; la portée se mesure à la hauteur du départ"],
  }),
  "physique-bac-impedance-exemple": circuit({
    gauche: { type: "alternatif", texte: ["110 V", "50 Hz"] }, dipoles: [{ type: "bobine", texte: "R = 70 Ω ; L = 0,60 H" }],
    legende: "Une bobine réelle : une résistance et une inductance en série",
  }),
  "physique-bac-impedance-exercice": circuit({
    gauche: { type: "alternatif", texte: ["ω = 100π", "rad/s"] },
    dipoles: [{ type: "bobine", texte: "L = 0,1 H ; r = 2 Ω" }, { type: "condensateur", texte: "C = 2 × 10⁻⁶ F" }],
    legende: "Bobine et condensateur en série : Z = ?",
  }),
  "physique-bac-plan-incline-exemple": plan({ textes: ["m = 0,20 kg", "a = 4,0 m/s²", "f = ?"], legende: "En descente, le frottement f s'oppose au mouvement" }),
  "physique-bac-plan-incline-exercice": plan({
    alpha: 24, angle: "α = ?", forces: false, bille: true, textes: ["sans frottement", "4e seconde : 12,25 m"],
    legende: "La bille est lâchée sans vitesse",
  }),
  "physique-bac-seuil-exemple": (() => {
    const fig = new Figure()
    const x = (l) => (l - 400) * 1.4
    rect(fig, x(400), 0, x(653) - x(400), 34, { remplir: "#dff3e9", couleur: VERT, epaisseur: 1 })
    rect(fig, x(653), 0, x(760) - x(653), 34, { remplir: "#f3f4f6", couleur: AIDE, epaisseur: 1 })
    note(fig, [x(520), 17], "électrons émis", [0, 0], VERT)
    note(fig, [x(710), 17], "rien", [0, 0], AIDE)
    fig.trait([[x(653), -30], [x(653), 46]], { couleur: ROUGE, epaisseur: 2.6 })
    note(fig, [x(653), -34], "seuil λ₀ = 653 nm", [0, -1], ROUGE)
    for (const l of [440, 560, 630, 720]) {
      fig.trait([[x(l), 34], [x(l), 48]], { epaisseur: 2 })
      note(fig, [x(l), 54], `${l} nm`, [0, 1])
    }
    fig.legende("Il faut λ ≤ λ₀ : une longueur d'onde plus courte porte plus d'énergie")
    return fig.svg()
  })(),
  "physique-bac-seuil-exercice": photo({
    photon: "ν = 7,0 × 10¹⁴ Hz", metal: "métal : W₀ = 3,05 × 10⁻¹⁹ J", electron: "?",
    legende: "La fréquence seuil du métal est à calculer",
  }),
  "physique-bac-stroboscope-exemple": helice(),
  "physique-bac-resonance-exemple": repereGraphique({
    x: [0, 320], y: [0, 0.28], kx: 1.1, ky: 800, pasX: 80, pasY: 0.08, titres: { x: "f (Hz)", y: "I (A)" },
    elements: [
      { courbe: courbe((f) => [f, 12 / Math.hypot(50, 2 * Math.PI * f * 0.1 - 1 / (2 * Math.PI * f * 1e-5))], 10, 320, 300) },
      { segment: [[159, 0], [159, 0.24]], couleur: ORANGE, pointilles: true },
      { segment: [[124, 0.17], [204, 0.17]], couleur: VERT },
      { texte: "I₀ = 0,24 A", en: [168, 0.246], place: [1, -0.4], couleur: ORANGE },
      { texte: "Δf ≈ 80 Hz", en: [208, 0.17], place: [1, -0.4], couleur: VERT },
      { texte: "f₀ ≈ 159 Hz", en: [164, 0.03], place: [1, -0.4], couleur: ORANGE },
    ],
    legende: ["Au maximum, f = f₀ ; Δf se lit à la hauteur I₀ / √2"],
  }),
  "physique-bac-pendule-pesant-exemple": tige({
    masse: true, textes: ["tige : masse M,", "longueur 2R", "OG = 3R/2"],
    legende: "G, le centre d'inertie de l'ensemble, est entre le milieu et la masse",
  }),
  "physique-bac-pendule-pesant-exercice": tige({
    textes: ["m = 0,50 kg", "L = 2,0 m", "J = 0,667 kg·m²"], legende: "Tige homogène : G est en son milieu ; T = ?",
  }),
  "physique-bac-pendule-simple-exemple": pendule({ textes: ["T₀ = 2,0 s", "g = 10 m/s²"], longueur: "l = ?", legende: "La période donne la longueur : T₀ = 2π √(l / g)" }),
  "physique-bac-pente-exemple": repereGraphique({
    x: [0, 1.2], y: [0, 5], kx: 250, ky: 40, pasX: 0.2, pasY: 1, titres: { x: "l (m)", y: "T² (s²)" },
    elements: [
      { segment: [[0, 0], [1.15, 4.6345]], couleur: BLEU },
      { segment: [[0.2, 0.806], [1, 0.806]], couleur: ORANGE, pointilles: true, texte: "Δl = 0,80 m", a: 0.5, place: [0, 1] },
      { segment: [[1, 0.806], [1, 4.03]], couleur: VERT, pointilles: true, texte: "Δ(T²)", a: 0.5, place: [1, 0] },
      { point: [0.2, 0.806], nom: "A", place: [-1, -1] }, { point: [1, 4.03], nom: "B", place: [-1, -1] },
    ],
    legende: ["La pente K = Δ(T²) / Δl, prise entre deux points éloignés"],
  }),
  "physique-bac-pente-exercice": plan({
    forces: true, textes: ["m = 0,20 kg", "a = g sin α − f/m", "f = ?"], legende: "La pente de d = f(t²) donne l'accélération : d = a t² / 2",
  }),
  "physique-bac-interferences-exemple": maxima(),
  "physique-bac-satellite-exemple": satellite({
    textes: { v: "v", r: "r = 7000 km", R: "R = 6400 km" }, legende: "r se compte depuis le centre de la Terre : r = R + altitude",
  }),
  "physique-bac-satellite-exercice": satellite({ textes: { v: "v = ?", r: "r = 6650 km", R: "R = 6380 km" }, legende: "g₀ = 9,8 m/s² ; T = ?" }),
  "physique-bac-champ-gravitation-exercice": astres({ d: "d = 3,8 × 10⁸ m", legende: "M (Terre) = 6,0 × 10²⁴ kg ; G = 6,67 × 10⁻¹¹ SI" }),
  "physique-bac-champ-b-exemple": cyclotron(),
  "physique-bac-champ-b-exercice": deflexion(),
  "physique-bac-lc-exemple": circuit({
    gauche: { type: "condensateur", texte: ["C = ?", "u = 6 cos 628t"] }, dipoles: [{ type: "bobine", texte: "L = 0,42 H" }],
    legende: "L'énergie passe du condensateur à la bobine, et inversement",
  }),
  "physique-bac-lc-exercice": circuit({
    gauche: { type: "condensateur", texte: ["C = 150 × 10⁻⁸ F", "chargé sous 30 V"] }, dipoles: [{ type: "bobine", texte: "L = ?" }],
    legende: "Intensité maximale : 30 mA",
  }),
  "physique-bac-droite-arret-exemple": repereGraphique({
    x: [0, 16], y: [-2, 5], kx: 24, ky: 36, pasX: 5, pasY: 1, titres: { x: "ν (10¹⁴ Hz)", y: "U₀ (V)" },
    elements: [
      { segment: [[4.6, 0], [15, 4.3]], couleur: BLEU }, { segment: [[0, -1.9], [4.6, 0]], couleur: BLEU, pointilles: true },
      { point: [5, 0.166], nom: "", place: [1, 1] }, { point: [15, 4.3], nom: "(15 ; 4,300)", place: [-1, -1] },
      { texte: "(5,0 ; 0,166)", en: [5.3, 0.1], place: [1, 1] },
      { texte: "ν₀", en: [4.4, 0], place: [-1, -1], couleur: ORANGE },
      { texte: "−W₀ / e", en: [0.3, -1.9], place: [1, 0], couleur: ORANGE },
    ],
    legende: ["U₀ = (h/e) ν − W₀/e : la pente vaut h/e"],
  }),
  "physique-bac-droite-arret-exercice": repereGraphique({
    x: [0, 12], y: [0, 3], kx: 30, ky: 60, pasX: 2, pasY: 1, titres: { x: "ν (10¹⁴ Hz)", y: "U₀ (V)" },
    elements: [
      { segment: [[6, 0.58], [10, 2.23]], couleur: BLEU },
      { point: [6, 0.58], nom: "(6,0 ; 0,58)", place: [1, 1] }, { point: [10, 2.23], nom: "(10 ; 2,23)", place: [-1, -1] },
    ],
    legende: "Deux points de la droite : calcule h, ν₀ et W₀",
  }),
  "physique-bac-selecteur-exemple": selecteur(),
  "physique-bac-defaut-masse-exemple": blocs({
    parLigne: 2, largeur: 180, hauteur: 70,
    etapes: [
      { titre: "Avant : Ra", texte: "225,9771 u" },
      { titre: "Après : Rn + He", texte: "225,9719 u", couleur: BLEU },
      { titre: "Défaut de masse", texte: "0,0052 u = 4,84 MeV", couleur: VERT },
    ],
    legende: ["La masse qui manque est devenue de l'énergie"],
  }),
  "physique-bac-laplace-exemple": rails(),
  "physique-bac-laplace-exercice": railsInclines(),
  "physique-bac-frange-exemple": franges(),
  "physique-bac-ressort-exemple": ressorts({ textes: { dl: "Δl₀", x: "x" }, legende: ["À l'équilibre : mg = k Δl₀ ;", "on mesure x à partir de là"] }),
  "physique-bac-ressort-exercice": ressorts({ textes: { dl: "Δl₀ = ?", x: "4,00 cm" }, legende: "m = 200 g ; k = 50,0 N/m ; lâché sans vitesse" }),
  "physique-bac-champ-e-exemple": plaques({
    particules: "électron", deviation: true, L: "L = 10 cm", E: "E = 10⁴ V/m",
    legende: ["Charge négative : la force est opposée à E ;", "la trajectoire est une parabole"],
  }),
  "physique-bac-champ-e-exercice": plaques({
    particules: ["électron et", "positron"], L: "L = 10 cm", E: "E = 10³ V/m",
    legende: "Ils entrent au même point avec v₀ = 10⁷ m/s",
  }),
}

ecrireFigures(FIGURES, DOSSIER)
