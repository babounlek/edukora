// Les figures des Fiches EduKora d'éducation civique du BEPC : un SVG autonome par figure, écrit dans
// backend/memos/donnees/figures/ (préfixe ecm-bepc-). Le JSON (education_civique_bepc.json) les nomme.
// Les faits viennent des fiches elles-mêmes (relues par un enseignant d'ECM) ; aucune carte dessinée à main levée.
//
//   node scripts/fiches/figures-ecm-bepc.mjs [--apercu <fichier.html>]
import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { COULEUR, Figure, blocs, ecrireFigures, fleche, frise, tableau } from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const FONDS = { [COULEUR.hyp]: "#dff3e9", [COULEUR.adj]: "#fdebd0", [COULEUR.opp]: "#dbe6fb", "#b91c1c": "#fde2e2" }
const rect = (fig, x, y, l, h, opts = {}) => fig.trait([[x, y], [x + l, y], [x + l, y + h], [x, y + h]], { ferme: true, ...opts })
const boite = (fig, x, y, l, h, lignes, couleur = COULEUR.trait, taille = 15) => {
  rect(fig, x, y, l, h, { remplir: FONDS[couleur] ?? "#f3f4f6", couleur, epaisseur: 2 })
  const ls = [].concat(lignes)
  fig.texte([x + l / 2, y + h / 2], ls, { taille, gras: true, couleur })
}

/** Le drapeau du Cameroun (2:3) : vert, rouge, jaune, l'étoile d'or au centre du rouge, et le sens de chaque élément. */
function drapeau() {
  const fig = new Figure()
  const [L, H] = [330, 220], b = L / 3
  rect(fig, 0, 0, b, H, { remplir: "#007a5e", couleur: "#007a5e", epaisseur: 0.5 })
  rect(fig, b, 0, b, H, { remplir: "#ce1126", couleur: "#ce1126", epaisseur: 0.5 })
  rect(fig, 2 * b, 0, b, H, { remplir: "#fcd116", couleur: "#fcd116", epaisseur: 0.5 })
  const C = [L / 2, H / 2], R = 36, r = R * 0.382
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 === 0 ? R : r
    return [C[0] + rr * Math.cos(a), C[1] + rr * Math.sin(a)]
  })
  fig.trait(pts, { ferme: true, remplir: "#fcd116", couleur: "#fcd116", epaisseur: 0.5 })
  rect(fig, 0, 0, L, H, { couleur: "#9ca3af", epaisseur: 1 })
  const sens = [["vert", ["espérance,", "végétation", "du Sud"], "#007a5e"], ["rouge", ["souveraineté,", "trait d'union", "Nord-Sud"], "#ce1126"], ["jaune", ["richesse,", "soleil,", "sol du Nord"], "#a16207"]]
  sens.forEach(([nom, texte, c], i) => {
    fig.texte([b * i + b / 2, H + 12], nom, { ny: 1, taille: 15, gras: true, couleur: c })
    fig.texte([b * i + b / 2, H + 32], texte, { ny: 1, taille: 13 })
  })
  fleche(fig, [L + 50, C[1]], [C[0] + R + 6, C[1]], { couleur: "#a16207", epaisseur: 1.8, pointe: 8 })
  fig.texte([L + 54, C[1]], ["étoile d'or :", "l'unité"], { nx: 1, taille: 14, gras: true, couleur: "#a16207" })
  fig.legende("Trois bandes verticales égales, vert, rouge, jaune.")
  return fig.svg()
}

/** Une rangée de cases sans flèche (une liste à retenir). */
function rangee(etiquettes, { largeur = 108, couleur = COULEUR.hyp, legende } = {}) {
  const fig = new Figure()
  etiquettes.forEach((e, i) => boite(fig, i * (largeur + 12), 0, largeur, 54, e, couleur, 14))
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** La devise : chaque mot et le devoir qu'il impose. */
function devise() {
  const fig = new Figure()
  const mots = [["Paix", ["tolérer, dialoguer,", "respecter la loi"]], ["Travail", ["travailler avec courage", "(pour l'élève : étudier)"]], ["Patrie", ["l'aimer, la servir,", "la défendre"]]]
  mots.forEach(([mot, devoir], i) => {
    const x = i * 170
    boite(fig, x, 0, 150, 48, mot, COULEUR.hyp, 18)
    fleche(fig, [x + 75, 52], [x + 75, 82], { couleur: COULEUR.adj, epaisseur: 2, pointe: 8 })
    boite(fig, x, 86, 150, 54, devoir, COULEUR.adj, 13)
  })
  fig.legende("La devise du Cameroun et le devoir de chaque mot.")
  return fig.svg()
}

/** Les éléments d'un État, qui convergent vers lui. */
function elementsEtat() {
  const fig = new Figure()
  const elements = ["territoire", "population", ["pouvoir", "politique"], "souveraineté"]
  elements.forEach((e, i) => {
    const x = i * 130
    boite(fig, x, 0, 112, 54, e, COULEUR.opp, 14)
    fleche(fig, [x + 56, 58], [205 + (x + 56 - 205) * 0.25, 118], { couleur: COULEUR.opp, epaisseur: 2, pointe: 8 })
  })
  boite(fig, 145, 122, 120, 50, "un État", COULEUR.hyp, 17)
  fig.legende("La souveraineté est reconnue par les autres États.")
  return fig.svg()
}

/** Les trois pouvoirs et ce qui les relie. */
function troisPouvoirs() {
  const fig = new Figure()
  boite(fig, 0, 0, 200, 70, ["Exécutif", "Président, gouvernement"], COULEUR.hyp, 14)
  boite(fig, 380, 0, 200, 70, ["Législatif", "Parlement"], COULEUR.opp, 14)
  boite(fig, 160, 230, 260, 70, ["Judiciaire", "Cour suprême, cours, tribunaux"], COULEUR.adj, 14)
  fleche(fig, [204, 22], [376, 22], { couleur: COULEUR.hyp, epaisseur: 2.2 })
  fig.texte([290, 16], ["projets de loi,", "promulgation, dissolution"], { ny: -1, taille: 13, couleur: COULEUR.hyp })
  fleche(fig, [376, 52], [204, 52], { couleur: COULEUR.opp, epaisseur: 2.2 })
  fig.texte([290, 58], ["questions, motion", "de censure, budget"], { ny: 1, taille: 13, couleur: COULEUR.opp })
  fleche(fig, [100, 74], [230, 226], { couleur: COULEUR.hyp, epaisseur: 2.2 })
  fig.texte([150, 160], ["nomme les magistrats,", "droit de grâce"], { nx: -1, taille: 13, couleur: COULEUR.hyp })
  fig.legende("Chaque pouvoir a son rôle, mais ils agissent les uns sur les autres.")
  return fig.svg()
}

/** Le Parlement bicaméral : deux chambres. */
function bicameral() {
  const fig = new Figure()
  boite(fig, 150, 0, 180, 46, "Parlement", COULEUR.trait, 17)
  boite(fig, 0, 110, 220, 84, ["Assemblée nationale", "180 députés", "suffrage universel direct, 5 ans"], COULEUR.opp, 13)
  boite(fig, 260, 110, 220, 84, ["Sénat", "100 sénateurs (10 par région) :", "70 élus, 30 nommés ; 5 ans"], COULEUR.hyp, 13)
  fleche(fig, [210, 50], [110, 106], { epaisseur: 2.2 })
  fleche(fig, [270, 50], [370, 106], { epaisseur: 2.2 })
  fig.legende("Bicaméral : deux chambres.")
  return fig.svg()
}

/** D'où vient une loi : projet (exécutif) ou proposition (parlementaires), puis vote et promulgation. */
function parcoursLoi() {
  const fig = new Figure()
  boite(fig, 0, 0, 200, 56, ["Exécutif", "→ projet de loi"], COULEUR.hyp, 14)
  boite(fig, 0, 90, 200, 56, ["Parlementaires", "→ proposition de loi"], COULEUR.opp, 14)
  fleche(fig, [204, 28], [264, 66], { epaisseur: 2.2 })
  fleche(fig, [204, 118], [264, 80], { epaisseur: 2.2 })
  boite(fig, 268, 45, 140, 56, ["Le Parlement", "vote"], COULEUR.trait, 14)
  fleche(fig, [412, 73], [452, 73], { epaisseur: 2.2 })
  boite(fig, 456, 45, 150, 56, ["Le Président", "promulgue"], COULEUR.adj, 14)
  return fig.svg()
}

/** La pyramide des juridictions : la Cour suprême au sommet. */
function juridictions() {
  const fig = new Figure()
  const etages = [["Cour suprême", "la plus haute juridiction", COULEUR.adj], ["Cours d'appel", "au chef-lieu de chaque région ; elles rejugent", COULEUR.opp],
    ["Tribunaux", "première instance, grande instance, droit traditionnel", COULEUR.hyp]]
  etages.forEach(([nom, texte, c], i) => {
    const y = i * 64, retrait = (2 - i) * 70
    fig.trait([[retrait, y + 60], [520 - retrait, y + 60], [520 - retrait - 35, y], [retrait + 35, y]], { ferme: true, remplir: FONDS[c], couleur: c, epaisseur: 2 })
    fig.texte([260, y + 22], nom, { taille: 16, gras: true, couleur: c })
    fig.texte([260, y + 42], texte, { taille: 12 })
  })
  fleche(fig, [560, 170], [560, 10], { couleur: COULEUR.aide, epaisseur: 2 })
  fig.texte([568, 90], ["appel,", "puis", "recours"], { nx: 1, taille: 12, couleur: COULEUR.aide })
  return fig.svg()
}

/** Démocratie directe ou représentative. */
function democratie() {
  const fig = new Figure()
  fig.texte([0, 12], "directe", { nx: 1, taille: 15, gras: true, couleur: COULEUR.adj })
  boite(fig, 110, 0, 110, 26, "le peuple", COULEUR.trait, 13)
  fleche(fig, [224, 13], [264, 13], { couleur: COULEUR.adj, epaisseur: 2, pointe: 8 })
  boite(fig, 268, 0, 110, 26, "décide", COULEUR.adj, 13)
  fig.texte([0, 82], ["représentative", "(indirecte)"], { nx: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
  boite(fig, 110, 70, 110, 26, "le peuple", COULEUR.trait, 13)
  fleche(fig, [224, 83], [264, 83], { couleur: COULEUR.hyp, epaisseur: 2, pointe: 8 })
  boite(fig, 268, 70, 110, 26, "élit", COULEUR.hyp, 13)
  fleche(fig, [382, 83], [422, 83], { couleur: COULEUR.hyp, epaisseur: 2, pointe: 8 })
  boite(fig, 426, 70, 130, 26, "des élus décident", COULEUR.hyp, 13)
  fig.legende("Élire des députés qui votent les lois : démocratie représentative.")
  return fig.svg()
}

/** Les trois tâches d'une situation-problème, l'une mise en avant. */
const situation = (actuelle) => blocs({
  largeur: 170, etapes: [["1. Présenter", "le problème"], ["2. Exploiter", "les documents"], ["3. Proposer", "des solutions"]].map(([t, s], i) => ({
    titre: t, couleur: i === actuelle ? COULEUR.hyp : COULEUR.trait,
    texte: i === actuelle ? [s, "(cette fiche)"] : s,
  })),
  legende: "Les trois tâches de la situation-problème.",
})

const FIGURES = {
  "ecm-bepc-symboles-exemple": rangee(["le drapeau", "la devise", ["l'hymne", "national"], "les armoiries", "le sceau"],
    { legende: "Les cinq symboles nationaux du Cameroun." }),
  "ecm-bepc-drapeau-exemple": drapeau(),
  "ecm-bepc-devise-exemple": devise(),
  "ecm-bepc-etat-exemple": elementsEtat(),
  "ecm-bepc-dates-exemple": frise({
    reperes: [
      { date: "1er janvier 1960", texte: "indépendance" },
      { date: "1er octobre 1961", texte: ["réunification :", "République fédérale"], couleur: COULEUR.opp },
      { date: "20 mai 1972", texte: ["référendum :", "État unitaire"], couleur: COULEUR.adj },
      { date: "18 janvier 1996", texte: ["révision de la", "Constitution"] },
    ],
  }),
  "ecm-bepc-executif-exemple": blocs({
    largeur: 170, etapes: [
      { titre: "Le Parlement", texte: "vote la loi", couleur: COULEUR.opp },
      { titre: "Le Président", texte: "la promulgue", couleur: COULEUR.hyp },
      { titre: "Le gouvernement", texte: "l'applique", couleur: COULEUR.hyp },
    ],
    legende: "En vert, le pouvoir exécutif.",
  }),
  "ecm-bepc-gouvernement-exemple": blocs({
    largeur: 180, etapes: [
      { titre: "Le Président", texte: "nomme le Premier Ministre", couleur: COULEUR.hyp },
      { titre: "Le Premier Ministre", texte: "propose les ministres", couleur: COULEUR.opp },
      { titre: "Le Président", texte: ["les nomme par décret", "(et remanie)"], couleur: COULEUR.hyp },
    ],
  }),
  "ecm-bepc-sessions-exemple": frise({
    pas: 130, reperes: [
      { date: "mars", texte: "session ordinaire" },
      { date: "juin", texte: "session ordinaire" },
      { date: "novembre", texte: ["session budgétaire", "(loi de finances)"], couleur: COULEUR.adj },
      { date: "si besoin", texte: ["session extraordinaire", "(15 jours au plus)"], couleur: "#b91c1c" },
    ],
    legende: "Trois sessions ordinaires par an, de 30 jours au plus.",
  }),
  "ecm-bepc-bicameral-exemple": bicameral(),
  "ecm-bepc-loi-exemple": parcoursLoi(),
  "ecm-bepc-pouvoirs-exemple": troisPouvoirs(),
  "ecm-bepc-juridictions-exemple": juridictions(),
  "ecm-bepc-election-exemple": frise({
    pas: 170, reperes: [
      { date: "Avant", texte: ["inscription, candidatures,", "campagne électorale"], couleur: COULEUR.opp },
      { date: "Pendant", texte: ["isoloir, urne,", "émargement"], couleur: COULEUR.hyp },
      { date: "Après", texte: ["dépouillement,", "proclamation des résultats"], couleur: COULEUR.adj },
    ],
    legende: "ELECAM organise et gère les élections.",
  }),
  "ecm-bepc-elections-exemple": tableau({
    lignes: [
      ["Élection", "Élus", "Suffrage"],
      ["présidentielle", "le Président", "direct"],
      ["législatives", "les députés", "direct"],
      ["municipales", "les conseillers municipaux", "direct"],
      ["sénatoriales", "les sénateurs", "indirect"],
      ["régionales", "les conseillers régionaux", "indirect"],
    ],
    legende: "Le maire est élu par les conseillers municipaux.",
  }),
  "ecm-bepc-quotient-exemple": tableau({
    lignes: [
      ["Liste", "A", "B", "C", "D", "Total"],
      ["Voix", "416", "330", "110", "44", "900"],
      ["Voix ÷ Q (Q = 100)", "4,16", "3,3", "1,1", "0,44", ""],
      ["Sièges de base", "4", "3", "1", "0", "8 sur 9"],
    ],
    surligneLigne: 3, legende: "Q = 900 ÷ 9 = 100 ; il reste 1 siège.",
  }),
  "ecm-bepc-democratie-exemple": democratie(),
  "ecm-bepc-syndicats-exemple": blocs({
    largeur: 150, etapes: [{ titre: "1. Négociation", couleur: COULEUR.hyp }, { titre: "2. Manifestation", couleur: COULEUR.adj }, { titre: "3. Grève", couleur: "#b91c1c" }],
    legende: "Du moyen le plus doux au plus fort.",
  }),
  "ecm-bepc-organigramme-exemple": blocs({
    parLigne: 1, largeur: 240, hauteur: 40, ecart: 22, etapes: [
      { titre: "Assemblée générale", couleur: COULEUR.hyp }, { titre: "Conseil d'administration", couleur: COULEUR.hyp },
      { titre: "Président-directeur général", couleur: COULEUR.opp }, { titre: "Directeurs", couleur: COULEUR.opp },
      { titre: "Sous-directeurs" }, { titre: "Chefs de service" },
    ],
    legende: "Du plus responsable au moins responsable.",
  }),
  "ecm-bepc-secteurs-exemple": tableau({
    lignes: [
      ["Secteur", "Il…", "Exemples"],
      ["primaire", "prélève dans la nature", "agriculture, pêche, forêt"],
      ["secondaire", "transforme", "industrie, raffinage, bâtiment"],
      ["tertiaire", "rend des services", "commerce, banque, transport"],
    ],
  }),
  "ecm-bepc-situation-probleme-exemple": situation(0),
  "ecm-bepc-documents-exemple": situation(1),
  "ecm-bepc-solutions-exemple": situation(2),
}

mkdirSync(DOSSIER, { recursive: true })
ecrireFigures(FIGURES, DOSSIER)
