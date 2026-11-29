// Les figures des Fiches EduKora d'anglais du BEPC : phrases analysées (la partie qui applique la règle soulignée et
// nommée en français), tableaux de grammaire, mise en page d'une lettre, plans. Un SVG autonome par figure, écrit dans
// backend/memos/donnees/figures/ ; le JSON de la matière (anglais_bepc.json) les nomme.
//
//   node scripts/fiches/figures-anglais-bepc.mjs                      écrit les figures
//   node scripts/fiches/figures-anglais-bepc.mjs --apercu <page.html> écrit aussi une page d'aperçu
//
// Toutes les fiches ont une figure d'exemple ; les exercices n'en ont pas : la phrase analysée donnerait la réponse.
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { COULEUR, Figure, blocs, ecrireFigures, phraseAnnotee, tableau } from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const [VERT, BLEU, ORANGE] = [COULEUR.hyp, COULEUR.opp, COULEUR.adj]

const FIGURES = {
  // Grammaire
  "anglais-bepc-temps-passe-exemple": phraseAnnotee({
    segments: [
      { texte: "My parents were eating", etiquette: ["past continuous :", "l'action en cours"], couleur: BLEU },
      { texte: "when" },
      { texte: "I came in.", etiquette: ["past simple :", "l'action qui la coupe"], couleur: VERT },
    ],
    legende: ["Action longue au continuous, action courte au past simple"],
  }),
  "anglais-bepc-for-since-exemple": tableau({
    lignes: [["Mot", "Suivi de", "Exemple"], ["for", "une durée", "for three years"], ["since", "un point de départ", "since 2023"], ["ago", "après une durée (past simple)", "two days ago"]],
    enTete: true,
    legende: ["On peut compter la durée : for ; on donne une date : since"],
  }),
  "anglais-bepc-mots-liaison-exemple": phraseAnnotee({
    taille: 24,
    segments: [
      { texte: "Although", etiquette: ["opposition", "(bien que)"], couleur: ORANGE },
      { texte: "it was raining,", etiquette: "fait 1", couleur: BLEU },
      { texte: "he went out.", etiquette: "fait 2, inattendu", couleur: BLEU },
    ],
    legende: ["Il pleuvait, et pourtant il est sorti : although"],
  }),
  "anglais-bepc-if-unless-exemple": tableau({
    lignes: [["Situation", "Après if", "Dans l'autre partie"], ["possible", "présent", "will + verbe"], ["imaginaire", "prétérit", "would + verbe"], ["regret (passé)", "had + participe passé", "would have + participe passé"]],
    enTete: true, surligneLigne: 3,
    legende: ["If Eto'o hadn't played well, he wouldn't have been so popular."],
  }),
  "anglais-bepc-pronoms-relatifs-exemple": phraseAnnotee({
    taille: 24,
    segments: [
      { texte: "I saw a child", etiquette: ["antécédent :", "une personne"], couleur: BLEU },
      { texte: "who", etiquette: ["pronom relatif :", "personne, sujet"], couleur: VERT },
      { texte: "won a prize.", etiquette: ["who est sujet", "de won"], couleur: VERT },
    ],
    legende: ["« She » est remplacé par who : on relie les deux phrases"],
  }),
  "anglais-bepc-question-tag-exemple": phraseAnnotee({
    taille: 24,
    segments: [
      { texte: "Joan came late,", etiquette: ["affirmative,", "sans auxiliaire"], couleur: BLEU },
      { texte: "didn't", etiquette: ["did (prétérit),", "au négatif"], couleur: ORANGE },
      { texte: "she?", etiquette: ["le pronom", "du sujet"], couleur: VERT },
    ],
    legende: ["Phrase affirmative : tag négatif"],
  }),
  "anglais-bepc-voix-passive-exemple": phraseAnnotee({
    segments: [
      { texte: "The students", etiquette: ["l'objet devient", "sujet (pluriel)"], couleur: BLEU },
      { texte: "were", etiquette: ["be au prétérit,", "pluriel"], couleur: ORANGE },
      { texte: "punished", etiquette: "participe passé", couleur: VERT },
      { texte: "by the teacher.", etiquette: "l'auteur (by)", couleur: COULEUR.aide },
    ],
    legende: ["The teacher punished the students → voix passive"],
  }),
  "anglais-bepc-negation-question-exemple": phraseAnnotee({
    taille: 24,
    segments: [
      { texte: "They" },
      { texte: "did not", etiquette: ["did (prétérit)", "+ not"], couleur: ORANGE },
      { texte: "go", etiquette: ["base verbale", "(pas went)"], couleur: VERT },
      { texte: "to the same school." },
    ],
    legende: ["They went … → They did not go …"],
  }),
  "anglais-bepc-comparatif-exemple": tableau({
    lignes: [["Adjectif", "Comparatif", "Superlatif"], ["tall (court)", "taller than", "the tallest"], ["beautiful (long)", "more beautiful than", "the most beautiful"], ["good", "better than", "the best"], ["bad", "worse than", "the worst"]],
    enTete: true, surligneLigne: 3,
    legende: ["This place is better than the town : good est irrégulier"],
  }),
  "anglais-bepc-pronoms-possessifs-exemple": tableau({
    lignes: [["Sujet", "Complément", "Déterminant", "Pronom possessif"], ["I", "me", "my", "mine"], ["he", "him", "his", "his"], ["she", "her", "her", "hers"], ["we", "us", "our", "ours"], ["they", "them", "their", "theirs"]],
    enTete: true, surligneCases: [[3, 2]],
    legende: ["Mary (une femme) possède : her father"],
  }),
  "anglais-bepc-prepositions-exemple": tableau({
    lignes: [["Préposition", "Avec", "Exemple"], ["in", "mois, année, saison, ville, pays", "in September"], ["on", "jour, date", "on Monday"], ["at", "heure, point précis", "at eight"]],
    enTete: true,
    legende: ["We go back to school in September, on Monday, at eight."],
  }),
  "anglais-bepc-forme-mot-exemple": tableau({
    lignes: [["Mot", "Suffixe", "Mot obtenu", "Nature"], ["to invest", "-ment", "investment", "nom"], ["beauty", "-ful", "beautiful", "adjectif"], ["honest", "-ly", "honestly", "adverbe"]],
    enTete: true, surligneColonnes: [1],
    legende: ["Le suffixe donne la nature du mot"],
  }),
  // Vocabulaire
  "anglais-bepc-sons-exemple": tableau({
    lignes: [["Mot", "Lettres", "Son"], ["machine", "ch", "« ch » français"], ["chalk", "ch", "« tch »"], ["cheese", "ch", "« tch »"]],
    enTete: true, surligneLigne: 1,
    legende: ["Mêmes lettres, sons différents : machine est l'intrus"],
  }),
  "anglais-bepc-synonymes-exemple": tableau({
    lignes: [["Mot", "Synonyme (=)", "Contraire (≠)"], ["surprisingly", "amazingly", ""], ["look after", "take care of", ""], ["all", "", "none"]],
    enTete: true,
    legende: ["Même nature, même sens (synonym) ou sens opposé (antonym)"],
  }),
  "anglais-bepc-liste-mots-exemple": phraseAnnotee({
    taille: 24,
    segments: [
      { texte: "She bought a" },
      { texte: "beautiful", etiquette: ["adjectif : entre", "a et un nom"], couleur: VERT },
      { texte: "dress." },
    ],
    legende: ["Choix : beautiful, quickly, sing : seul l'adjectif convient"],
  }),
  "anglais-bepc-dialogue-exemple": phraseAnnotee({
    segments: [
      { texte: "Did you go out?", etiquette: ["question", "au prétérit"], couleur: BLEU },
      { texte: "– No, I" },
      { texte: "stayed", etiquette: ["réponse", "au prétérit"], couleur: VERT },
      { texte: "home." },
    ],
    legende: ["La réponse garde le temps de la question"],
  }),
  "anglais-bepc-relier-phrases-exemple": phraseAnnotee({
    segments: [
      { texte: "This is the small town", etiquette: "un lieu", couleur: BLEU },
      { texte: "where", etiquette: ["where reprend", "le lieu"], couleur: VERT },
      { texte: "many tourists spend their holidays." },
    ],
    legende: ["Colonne A + colonne B : le sens et la grammaire vont ensemble"],
  }),
  // Compréhension
  "anglais-bepc-comprehension-exemple": phraseAnnotee({
    segments: [
      { texte: "Why did she work hard?", etiquette: ["why,", "au prétérit"], couleur: BLEU },
      { texte: "– She worked hard", etiquette: ["même temps :", "le prétérit"], couleur: VERT },
      { texte: "because …", etiquette: ["why appelle", "because"], couleur: ORANGE },
    ],
    legende: ["Une phrase complète, au temps de la question"],
  }),
  "anglais-bepc-avis-exemple": phraseAnnotee({
    segments: [
      { texte: "Yes, I think we should,", etiquette: ["réponse claire, à la forme", "de la question (should)"], couleur: VERT },
      { texte: "because forests give us food and clean air.", etiquette: ["une raison", "avec because"], couleur: BLEU },
    ],
    legende: ["Do you think we should protect forests?"],
  }),
  // Rédaction
  "anglais-bepc-lettre-exemple": (() => {
    const fig = new Figure()
    fig.trait([[0, 0], [360, 0], [360, 420], [0, 420]], { ferme: true, remplir: "#ffffff", couleur: "#9ca3af", epaisseur: 1.6 })
    const t = (x, y, lignes, couleur, opts = {}) => fig.texte([x, y], lignes, { taille: 15, couleur, ...opts })
    t(340, 30, ["P.O. Box 123, Bamenda", "15th March 2026"], BLEU, { nx: -1, gras: true })
    t(24, 96, "Dear Peter,", ORANGE, { nx: 1, gras: true })
    const paragraphe = (y, n, titre, couleur) => {
      for (let i = 0; i < n; i++) fig.trait([[i ? 24 : 44, y + i * 16], [336 - (i === n - 1 ? 80 : 0), y + i * 16]], { couleur: "#cbd5e1", epaisseur: 6 })
      t(24, y - 14, titre, couleur, { nx: 1, gras: true, taille: 13 })
    }
    paragraphe(140, 2, "introduction : I am writing to tell you about …", VERT)
    paragraphe(196, 3, "un point de la consigne par paragraphe", COULEUR.trait)
    paragraphe(268, 3, "point suivant", COULEUR.trait)
    t(24, 340, "Your friend,", ORANGE, { nx: 1, gras: true })
    t(24, 366, "(le nom donné par le sujet)", COULEUR.aide, { nx: 1, taille: 13 })
    fig.legende(["Adresse et date en haut à droite, salutation, paragraphes, formule de fin"])
    return fig.svg()
  })(),
  "anglais-bepc-discours-exemple": blocs({
    parLigne: 3, largeur: 170, hauteur: 70, ecart: 36,
    etapes: [
      { titre: "Greeting", texte: "Dear friends," },
      { titre: "Topic", texte: ["Today I am going", "to talk about …"], couleur: BLEU },
      { titre: "First point", texte: "First, …", couleur: VERT },
      { titre: "Next point", texte: "Moreover, …", couleur: VERT },
      { titre: "Thanks", texte: ["Thank you for", "your attention."], couleur: ORANGE },
    ],
    legende: ["Un talk s'adresse au public, du salut aux remerciements"],
  }),
  "anglais-bepc-raconter-exemple": phraseAnnotee({
    segments: [
      { texte: "Last Saturday,", etiquette: "quand", couleur: ORANGE },
      { texte: "I was going to the market", etiquette: ["past continuous :", "le décor"], couleur: BLEU },
      { texte: "when I saw an accident.", etiquette: ["past simple :", "l'événement"], couleur: VERT },
    ],
    legende: ["When, where, what happened : au passé, dans l'ordre"],
  }),
  "anglais-bepc-decrire-exemple": phraseAnnotee({
    segments: [
      { texte: "She is patient:", etiquette: "la qualité", couleur: BLEU },
      { texte: "she explains a lesson twice when we do not understand.", etiquette: "l'exemple qui la prouve", couleur: VERT },
    ],
    legende: ["Chaque qualité avec un exemple, au présent"],
  }),
  "anglais-bepc-opinion-exemple": blocs({
    parLigne: 2, largeur: 220, hauteur: 76, ecart: 44,
    etapes: [
      { titre: "Introduction", texte: ["In my opinion, …", "(mon avis)"], couleur: VERT },
      { titre: "Argument 1", texte: ["Firstly, … because …", "+ un exemple"], couleur: BLEU },
      { titre: "Argument 2", texte: ["Moreover, …", "+ un exemple"], couleur: BLEU },
      { titre: "Conclusion", texte: ["Therefore, …", "(mon avis redit)"], couleur: VERT },
    ],
    legende: ["Un avis clair du début à la fin, un argument par paragraphe"],
  }),
}

ecrireFigures(FIGURES, DOSSIER)
