// Les figures des Fiches EduKora d'informatique du BEPC : un SVG autonome par figure, écrit dans
// backend/memos/donnees/figures/ (préfixe info-bepc-). Le JSON (info_bepc.json) les nomme ; l'import met le dessin en base.
// Mêmes règles que les autres matières (voir figures-commun.mjs).
//
//   node scripts/fiches/figures-info-bepc.mjs [--apercu <fichier.html>]
import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { COULEUR, Figure, blocs, ecrireFigures, fleche, tableau } from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const MONO = "Consolas, 'Courier New', monospace"
const FONDS = { [COULEUR.hyp]: "#dff3e9", [COULEUR.adj]: "#fdebd0", [COULEUR.opp]: "#dbe6fb" }
const rect = (fig, x, y, l, h, opts = {}) => fig.trait([[x, y], [x + l, y], [x + l, y + h], [x, y + h]], { ferme: true, ...opts })
const boite = (fig, x, y, l, h, lignes, couleur = COULEUR.trait, taille = 15) => {
  rect(fig, x, y, l, h, { remplir: FONDS[couleur] ?? "#f3f4f6", couleur, epaisseur: 2 })
  fig.texte([x + l / 2, y + h / 2], lignes, { taille, gras: true, couleur })
}

/** Les périphériques autour de l'unité centrale : les flèches disent le sens des informations. */
function peripheriques() {
  const fig = new Figure()
  boite(fig, 170, 110, 140, 60, ["Unité", "centrale"])
  const entrees = [["clavier", 40], ["souris", 110], ["scanner", 180]]
  for (const [nom, y] of entrees) {
    boite(fig, 0, y - 18, 100, 36, nom, COULEUR.opp, 14)
    fleche(fig, [104, y], [166, 140 + (y - 110) / 4], { couleur: COULEUR.opp, epaisseur: 2.2 })
  }
  const sorties = [["écran", 70], ["imprimante", 150]]
  for (const [nom, y] of sorties) {
    boite(fig, 380, y - 18, 110, 36, nom, COULEUR.adj, 14)
    fleche(fig, [314, 140 + (y - 110) / 4], [376, y], { couleur: COULEUR.adj, epaisseur: 2.2 })
  }
  boite(fig, 185, 230, 110, 36, "clé USB", COULEUR.hyp, 14)
  fleche(fig, [240, 174], [240, 226], { couleur: COULEUR.hyp, epaisseur: 2.2, double: true })
  fig.texte([50, 0], "entrée", { ny: -1, taille: 15, gras: true, couleur: COULEUR.opp })
  fig.texte([435, 30], "sortie", { ny: -1, taille: 15, gras: true, couleur: COULEUR.adj })
  fig.texte([300, 248], "entrée-sortie", { nx: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
  fig.legende("Les flèches suivent le sens des informations.")
  return fig.svg()
}

/** Les couches : le matériel, le système d'exploitation qui le fait fonctionner, les applications au-dessus. */
function couches() {
  const fig = new Figure()
  boite(fig, 0, 0, 340, 50, ["Logiciels d'application", "Word, Excel, Photoshop, Firefox"], COULEUR.adj, 14)
  boite(fig, 0, 62, 340, 50, ["Système d'exploitation (logiciel de base)", "Windows, Linux, MS-DOS"], COULEUR.hyp, 14)
  boite(fig, 0, 124, 340, 50, ["Matériel", "processeur, mémoire, disque, périphériques"], COULEUR.trait, 14)
  fig.legende("Le système d'exploitation fait fonctionner le matériel ; les applications s'appuient sur lui.")
  return fig.svg()
}

/** Le réseau client-serveur : un serveur, un commutateur, les postes clients. */
function reseau() {
  const fig = new Figure()
  boite(fig, 170, 0, 120, 44, "Serveur", COULEUR.hyp)
  boite(fig, 180, 90, 100, 34, "commutateur", COULEUR.trait, 13)
  fig.trait([[230, 44], [230, 90]], { epaisseur: 2.2 })
  for (let i = 0; i < 4; i++) {
    const x = 10 + i * 120
    boite(fig, x, 180, 90, 40, `client ${i + 1}`, COULEUR.opp, 14)
    fig.trait([[230, 124], [x + 45, 180]], { epaisseur: 2, couleur: COULEUR.aide })
  }
  fig.legende("Le serveur fournit les services ; les clients les demandent.")
  return fig.svg()
}

/** Le modèle de Von Neumann : unité de commande, unité arithmétique et logique, mémoire, entrées, sorties, bus. */
function vonNeumann() {
  const fig = new Figure()
  rect(fig, 120, 0, 220, 130, { remplir: "#f8fafc", couleur: COULEUR.aide, epaisseur: 1.4, pointilles: true })
  fig.texte([230, -6], "processeur", { ny: -1, taille: 13, couleur: COULEUR.aide })
  boite(fig, 135, 14, 190, 44, ["Unité de commande", "(elle dirige)"], COULEUR.hyp, 13)
  boite(fig, 135, 72, 190, 44, ["Unité arithmétique et", "logique (elle calcule)"], COULEUR.hyp, 13)
  boite(fig, 150, 220, 160, 44, "Mémoire", COULEUR.adj)
  boite(fig, 0, 160, 100, 40, "Entrées", COULEUR.opp, 14)
  boite(fig, 360, 160, 100, 40, "Sorties", COULEUR.opp, 14)
  // Le bus : la ligne qui relie tout le monde.
  fig.trait([[-10, 150], [470, 150]], { couleur: "#b91c1c", epaisseur: 4 })
  for (const x of [50, 230, 410]) fig.trait([[x, x === 230 ? 130 : 160], [x, 150]], { couleur: "#b91c1c", epaisseur: 3 })
  fig.trait([[230, 150], [230, 220]], { couleur: "#b91c1c", epaisseur: 3 })
  fig.texte([474, 150], "bus", { nx: 1, taille: 16, gras: true, couleur: "#b91c1c" })
  fig.legende("Le bus transporte les informations entre les composants.")
  return fig.svg()
}

/** Un nom de fichier : le nom, le point, l'extension qui dit le type. */
function nomFichier() {
  const fig = new Figure()
  fig.texte([0, 30], "compte_rendu", { nx: 1, taille: 30, police: MONO, gras: true, couleur: COULEUR.opp })
  fig.texte([216, 30], ".docx", { nx: 1, taille: 30, police: MONO, gras: true, couleur: COULEUR.hyp })
  fleche(fig, [108, 90], [108, 52], { couleur: COULEUR.opp, epaisseur: 2 })
  fig.texte([108, 96], "le nom", { ny: 1, taille: 15, gras: true, couleur: COULEUR.opp })
  fleche(fig, [262, 90], [262, 52], { couleur: COULEUR.hyp, epaisseur: 2 })
  fig.texte([262, 96], ["l'extension :", "fichier texte"], { ny: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
  return fig.svg()
}

/** Les mêmes notes, rangées dans un tableau (structurées) ou écrites dans une phrase (non structurées). */
function structurees() {
  const fig = new Figure()
  const lignes = [["Élève", "Note"], ["Awa", "14"], ["Paul", "11"], ["Kevin", "9"]]
  lignes.forEach((l, i) => l.forEach((v, j) => {
    rect(fig, j * 80, i * 30, 80, 30, { remplir: i === 0 ? "#dff3e9" : "#ffffff", couleur: "#9ca3af", epaisseur: 1.2 })
    fig.texte([j * 80 + 40, i * 30 + 15], v, { taille: 15, gras: i === 0 })
  }))
  fig.texte([80, 136], "structurées", { ny: 1, taille: 15, gras: true, couleur: COULEUR.hyp })
  rect(fig, 210, 0, 230, 120, { remplir: "#fafafa", couleur: "#9ca3af", epaisseur: 1.2 })
  fig.texte([222, 60], ["Awa a eu 14 au devoir,", "Paul a obtenu 11 et", "Kevin n'a eu que 9."], { nx: 1, taille: 15 })
  fig.texte([325, 136], "non structurées", { ny: 1, taille: 15, gras: true, couleur: COULEUR.adj })
  return fig.svg()
}

/** Des lignes d'algorithme, chacune avec son étiquette (entrée, affectation, sortie…). */
function lignesAnnotees(lignes, legende) {
  const fig = new Figure()
  lignes.forEach(([code, nom, couleur], i) => {
    const y = i * 40
    rect(fig, 0, y, 200, 32, { remplir: "#f8fafc", couleur: "#cbd5e1", epaisseur: 1.2 })
    fig.texte([12, y + 16], code, { nx: 1, taille: 17, police: MONO, gras: true })
    if (!nom) return
    fleche(fig, [206, y + 16], [240, y + 16], { couleur, epaisseur: 2, pointe: 8 })
    rect(fig, 246, y + 2, 120, 28, { remplir: FONDS[couleur] ?? "#f3f4f6", couleur, epaisseur: 1.6 })
    fig.texte([306, y + 16], nom, { taille: 14, gras: true, couleur })
  })
  if (legende) fig.legende(legende)
  return fig.svg()
}

/** Une déclaration de variable : le nom avant les deux-points, le type après. */
function declaration() {
  const fig = new Figure()
  fig.texte([0, 30], "Variable", { nx: 1, taille: 26, police: MONO, gras: true, couleur: COULEUR.aide })
  fig.texte([150, 30], "Note", { nx: 1, taille: 26, police: MONO, gras: true, couleur: COULEUR.opp })
  fig.texte([232, 30], ":", { nx: 1, taille: 26, police: MONO, gras: true })
  fig.texte([268, 30], "Réel", { nx: 1, taille: 26, police: MONO, gras: true, couleur: COULEUR.hyp })
  fleche(fig, [180, 88], [180, 50], { couleur: COULEUR.opp, epaisseur: 2 })
  fig.texte([170, 94], ["la variable", "(avant « : »)"], { ny: 1, taille: 14, gras: true, couleur: COULEUR.opp })
  fleche(fig, [300, 88], [300, 50], { couleur: COULEUR.hyp, epaisseur: 2 })
  fig.texte([306, 94], ["son type", "(après « : »)"], { ny: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  return fig.svg()
}

/** L'organigramme d'un « Si … Alors … Sinon » : la condition dans un losange, deux chemins. */
function organigrammeSi() {
  const fig = new Figure()
  const C = [200, 60]
  fig.trait([[C[0], C[1] - 44], [C[0] + 100, C[1]], [C[0], C[1] + 44], [C[0] - 100, C[1]]], { ferme: true, remplir: "#fdebd0", couleur: COULEUR.adj, epaisseur: 2.2 })
  fig.texte(C, "Note >= 10 ?", { taille: 16, gras: true, police: MONO, couleur: COULEUR.adj })
  fig.texte([C[0], C[1] - 52], "la condition", { ny: -1, taille: 14, gras: true, couleur: COULEUR.adj })
  fleche(fig, [C[0] - 100, C[1]], [40, 140], { couleur: COULEUR.hyp, epaisseur: 2.2 })
  fig.texte([60, 92], "vraie", { nx: -1, taille: 14, gras: true, couleur: COULEUR.hyp })
  boite(fig, -20, 144, 130, 40, "Alors …", COULEUR.hyp)
  fleche(fig, [C[0] + 100, C[1]], [360, 140], { couleur: "#b91c1c", epaisseur: 2.2 })
  fig.texte([342, 92], "fausse", { nx: 1, taille: 14, gras: true, couleur: "#b91c1c" })
  boite(fig, 295, 144, 130, 40, "Sinon …", COULEUR.trait)
  fig.legende("On n'exécute qu'une des deux branches.")
  return fig.svg()
}

/** Le courriel : les champs à remplir, et l'adresse nom@domaine. */
function courriel() {
  const fig = new Figure()
  rect(fig, 0, 0, 380, 190, { remplir: "#ffffff", couleur: "#94a3b8", epaisseur: 2 })
  rect(fig, 0, 0, 380, 26, { remplir: "#e2e8f0", couleur: "#94a3b8", epaisseur: 2 })
  fig.texte([12, 13], "Nouveau message", { nx: 1, taille: 13, gras: true })
  const champs = [["À :", "contact.boutique@exemple.com", 46], ["Objet :", "Commande", 78], ["Pièce jointe :", "facture.pdf", 110]]
  for (const [nom, valeur, y] of champs) {
    fig.texte([12, y], nom, { nx: 1, taille: 14, gras: true, couleur: COULEUR.aide })
    fig.texte([120, y], valeur, { nx: 1, taille: 14, police: MONO })
    fig.trait([[10, y + 14], [370, y + 14]], { couleur: "#e5e7eb", epaisseur: 1 })
  }
  rect(fig, 270, 148, 96, 30, { remplir: COULEUR.hyp, couleur: COULEUR.hyp, epaisseur: 1 })
  fig.texte([318, 163], "Envoyer", { taille: 15, gras: true, couleur: "#ffffff" })
  // L'adresse : le nom, @, le domaine.
  fig.texte([120, 236], "contact.boutique", { nx: 1, taille: 18, police: MONO, gras: true, couleur: COULEUR.opp })
  fig.texte([300, 236], "@", { nx: 1, taille: 18, police: MONO, gras: true })
  fig.texte([318, 236], "exemple.com", { nx: 1, taille: 18, police: MONO, gras: true, couleur: COULEUR.hyp })
  fig.texte([210, 260], "le nom", { ny: 1, taille: 14, gras: true, couleur: COULEUR.opp })
  fig.texte([380, 260], "le domaine", { ny: 1, taille: 14, gras: true, couleur: COULEUR.hyp })
  fig.legende("nom@domaine, sans espace ; puis « Envoyer ».")
  return fig.svg()
}

const FIGURES = {
  "info-bepc-peripheriques-exemple": peripheriques(),
  "info-bepc-composants-exemple": blocs({
    largeur: 170, etapes: [
      { titre: "Processeur (CPU)", texte: ["exécute les instructions", "vitesse en GHz"], couleur: COULEUR.hyp },
      { titre: "Mémoire vive (RAM)", texte: ["données temporaires", "effacées à l'arrêt"], couleur: COULEUR.adj },
      { titre: "Disque dur (DD)", texte: ["données permanentes", "capacité en Go"], couleur: COULEUR.opp },
    ],
  }),
  "info-bepc-logiciels-exemple": couches(),
  "info-bepc-taches-exemple": tableau({
    lignes: [
      ["Tâche", "Type de logiciel", "Exemple"],
      ["écrire un texte", "traitement de texte", "Word"],
      ["calculer dans un tableau", "tableur", "Excel"],
      ["afficher les pages du Web", "navigateur", "Firefox"],
    ],
  }),
  "info-bepc-onduleur-exemple": blocs({
    largeur: 160, etapes: [
      { titre: "Prise", texte: "le secteur" },
      { titre: "Onduleur", texte: ["batterie de secours", "pendant une coupure"], couleur: COULEUR.hyp },
      { titre: "Ordinateur", texte: ["reste allumé", "quelques minutes"], couleur: COULEUR.opp },
    ],
  }),
  "info-bepc-maintenance-exemple": blocs({
    largeur: 170, etapes: [
      { titre: "Avant la panne", texte: ["préventive : dépoussiérer,", "couvrir, régulateur"], couleur: COULEUR.hyp },
      { titre: "La panne" },
      { titre: "Après la panne", texte: ["corrective : réparer,", "remplacer la pièce"], couleur: COULEUR.adj },
    ],
  }),
  "info-bepc-reseau-exemple": reseau(),
  "info-bepc-architecture-exemple": vonNeumann(),
  "info-bepc-binaire-exemple": tableau({
    lignes: [["Valeur", "16", "8", "4", "2", "1", "Total"], ["Chiffre", "1", "1", "0", "1", "0", ""], ["Compte", "16", "8", "0", "2", "0", "26"]],
    surligneLigne: 2, legende: "(11010) en base 2 = 16 + 8 + 2 = 26",
  }),
  "info-bepc-ascii-exemple": tableau({
    lignes: [["Caractère", "a"], ["Code ASCII", "97"], ["Binaire (7 bits)", "110 0001"]],
    surligneLigne: 2, legende: "97 = 64 + 32 + 1",
  }),
  "info-bepc-fichier-exemple": nomFichier(),
  "info-bepc-donnees-exemple": structurees(),
  "info-bepc-algorithme-exemple": blocs({
    parLigne: 2, largeur: 170, hauteur: 56, etapes: [
      { titre: "1. Casser l'œuf" }, { titre: "2. Assaisonner", texte: "et battre" },
      { titre: "3. Verser dans", texte: "la poêle chaude" }, { titre: "4. Laisser cuire", couleur: COULEUR.hyp },
    ],
    legende: "Une suite finie et ordonnée d'instructions.",
  }),
  "info-bepc-instructions-exemple": lignesAnnotees([
    ["Lire(a)", "entrée", COULEUR.opp],
    ["Lire(b)", "entrée", COULEUR.opp],
    ["P ← a * b", "affectation", COULEUR.adj],
    ["Ecrire(P)", "sortie", COULEUR.hyp],
  ]),
  "info-bepc-variables-exemple": declaration(),
  "info-bepc-condition-exemple": organigrammeSi(),
  "info-bepc-execution-exemple": tableau({
    lignes: [
      ["Instruction", "a", "b", "P", "Affiché"],
      ["Lire(a)", "3", "", "", ""],
      ["Lire(b)", "3", "4", "", ""],
      ["P ← a*b", "3", "4", "12", ""],
      ["Ecrire P", "3", "4", "12", "12"],
    ],
    surligneLigne: 4, legende: "La table d'exécution : une ligne par instruction.",
  }),
  "info-bepc-developpement-exemple": blocs({
    parLigne: 3, largeur: 150, hauteur: 54, etapes: [
      { titre: "Analyse", texte: "des besoins" }, { titre: "Conception" }, { titre: "Programmation", couleur: COULEUR.hyp },
      { titre: "Tests" }, { titre: "Mise en service" }, { titre: "Maintenance" },
    ],
    legende: "Le cycle de vie d'un logiciel.",
  }),
  "info-bepc-courriel-exemple": courriel(),
}

mkdirSync(DOSSIER, { recursive: true })
ecrireFigures(FIGURES, DOSSIER)
