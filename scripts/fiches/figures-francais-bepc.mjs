// Les figures des Fiches EduKora de français du BEPC : phrases analysées (la partie qui applique la règle est
// soulignée et nommée), plan d'une rédaction, champ lexical, tableaux. Un SVG autonome par figure, écrit dans
// backend/memos/donnees/figures/ ; le JSON de la matière (francais_bepc.json) les nomme.
//
//   node scripts/fiches/figures-francais-bepc.mjs                      écrit les figures
//   node scripts/fiches/figures-francais-bepc.mjs --apercu <page.html> écrit aussi une page d'aperçu
//
// Sans figure : la fiche du titre d'un texte, où il n'y a rien à montrer. Les exercices n'ont pas de figure : la phrase
// analysée donnerait la réponse.
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { COULEUR, blocs, ecrireFigures, etoile, phraseAnnotee, tableau } from "./figures-commun.mjs"

const racine = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DOSSIER = resolve(racine, "backend/memos/donnees/figures")
const [VERT, BLEU, ORANGE, ROUGE] = [COULEUR.hyp, COULEUR.opp, COULEUR.adj, "#b91c1c"]

const FIGURES = {
  // Compréhension
  "francais-bepc-justifier-exemple": phraseAnnotee({
    segments: [
      { texte: "Le personnage a peur,", etiquette: ["je réponds", "(phrase complète)"], couleur: VERT },
      { texte: "comme le montre l'expression", etiquette: "je relie", couleur: ORANGE },
      { texte: "« ses jambes tremblaient ».", etiquette: ["je cite le texte,", "entre guillemets"], couleur: BLEU },
    ],
    legende: ["Une réponse complète, puis la preuve tirée du texte"],
  }),
  "francais-bepc-avis-exemple": phraseAnnotee({
    segments: [
      { texte: "À mon avis, oui,", etiquette: "ma réponse", couleur: VERT },
      { texte: "parce que la lecture enrichit le vocabulaire.", etiquette: "argument 1", couleur: BLEU },
      { texte: "De plus,", etiquette: "mot de liaison", couleur: ORANGE },
      { texte: "elle aide à mieux écrire.", etiquette: "argument 2", couleur: BLEU },
    ],
    legende: ["La réponse d'abord, puis des arguments reliés"],
  }),

  // Vocabulaire
  "francais-bepc-mot-contexte-exemple": phraseAnnotee({
    taille: 24,
    segments: [
      { texte: "Il" },
      { texte: "errait", etiquette: ["= marchait sans but", "(un verbe pour un verbe)"], couleur: VERT },
      { texte: "dans les rues." },
    ],
    legende: ["« Il marchait sans but dans les rues » garde le sens :", "le synonyme convient"],
  }),
  "francais-bepc-sens-propre-figure-exemple": tableau({
    lignes: [["Phrase", "Sens de « manger »", "Sens"], ["Il mange une mangue.", "avaler une nourriture", "propre"], ["La rouille mange le fer.", "ronger peu à peu", "figuré"]],
    enTete: true, surligneCases: [[2, 3]],
    legende: ["Le sens propre est le sens premier, concret ; le figuré est imagé"],
  }),
  "francais-bepc-champ-lexical-exemple": etoile({
    theme: "l'école", mots: ["classes", "études", "prix d'excellence", "leçons"],
    legende: ["Des mots du texte qui se rapportent au même thème"],
  }),
  "francais-bepc-formation-mots-exemple": phraseAnnotee({
    taille: 34, ecart: 4,
    segments: [
      { texte: "in-", etiquette: ["préfixe", "(devant)"], couleur: ORANGE },
      { texte: "évit", etiquette: ["radical", "(comme éviter)"], couleur: VERT },
      { texte: "-able", etiquette: ["suffixe", "(après)"], couleur: BLEU },
    ],
    legende: ["« inévitable » : un mot formé par dérivation"],
  }),

  // Grammaire
  "francais-bepc-nature-fonction-exemple": phraseAnnotee({
    taille: 24,
    segments: [
      { texte: "Les" },
      { texte: "petites", etiquette: ["nature : adjectif qualificatif", "fonction : épithète de « collines »"], couleur: VERT },
      { texte: "collines", etiquette: "nom", couleur: BLEU },
      { texte: "brillent." },
    ],
    legende: ["La nature dit ce que le mot est ; la fonction, ce qu'il fait"],
  }),
  "francais-bepc-temps-mode-exemple": phraseAnnotee({
    taille: 28,
    segments: [
      { texte: "il" },
      { texte: "avait", etiquette: ["auxiliaire avoir", "à l'imparfait"], couleur: ORANGE },
      { texte: "chanté", etiquette: ["participe passé", "de chanter"], couleur: VERT },
    ],
    legende: ["Auxiliaire à l'imparfait + participe passé :", "plus-que-parfait de l'indicatif"],
  }),
  "francais-bepc-propositions-exemple": phraseAnnotee({
    segments: [
      { texte: "Je pense", etiquette: ["proposition principale", "(verbe : pense)"], couleur: VERT },
      { texte: "que ces habits se salissaient.", etiquette: ["subordonnée complétive (verbe : salissaient)", "COD de « pense »"], couleur: BLEU },
    ],
    legende: ["Deux verbes conjugués : deux propositions"],
  }),

  // Orthographe
  "francais-bepc-dictee-exemple": blocs({
    largeur: 170, hauteur: 78, ecart: 40,
    etapes: [
      { titre: "1re relecture", texte: ["les accords :", "sujet, nom"], couleur: VERT },
      { titre: "2e relecture", texte: ["les homophones :", "a / à, et / est…"], couleur: BLEU },
      { titre: "3e relecture", texte: ["ponctuation,", "majuscules, accents"], couleur: ORANGE },
    ],
    legende: ["« les terres cultivées » : cultivées s'accorde avec terres (fém. plur.)"],
  }),
  "francais-bepc-correction-exemple": phraseAnnotee({
    taille: 26,
    segments: [
      { texte: "réveillé par sa" },
      { texte: "maire", barre: true, correction: "mère", etiquette: "le sens : sa maman", couleur: VERT },
    ],
    legende: ["On barre d'un trait et on écrit le mot juste au-dessus"],
  }),
  "francais-bepc-participe-passe-exemple": phraseAnnotee({
    segments: [
      { texte: "Les chansons", etiquette: ["nom féminin", "pluriel"], couleur: BLEU },
      { texte: "qu'", etiquette: ["COD placé avant", "(= les chansons)"], couleur: BLEU },
      { texte: "elles ont", etiquette: "auxiliaire avoir", couleur: ORANGE },
      { texte: "chantées.", etiquette: ["accord avec", "le COD"], couleur: VERT },
    ],
    legende: ["Avec avoir : accord avec le COD placé avant, jamais avec le sujet"],
  }),
  "francais-bepc-homophones-exemple": phraseAnnotee({
    taille: 26,
    segments: [
      { texte: "Il" },
      { texte: "a", etiquette: ["« avait » se dit :", "on écrit « a »"], couleur: VERT },
      { texte: "un frère" },
      { texte: "à", etiquette: ["« avait » ne se dit pas :", "on écrit « à »"], couleur: ORANGE },
      { texte: "Douala." },
    ],
    legende: ["Le test de remplacement décide"],
  }),

  // Expression écrite
  "francais-bepc-argumentatif-exemple": blocs({
    parLigne: 2, largeur: 220, hauteur: 82, ecart: 44,
    etapes: [
      { titre: "Introduction", texte: ["constat,", "problème posé"] },
      { titre: "Paragraphe 1", texte: ["une idée, une explication,", "un exemple"], couleur: BLEU },
      { titre: "Paragraphe 2", texte: ["une idée, une explication,", "un exemple"], couleur: BLEU },
      { titre: "Conclusion", texte: ["réponse à la consigne :", "conseil, souhait"], couleur: VERT },
    ],
    legende: ["Un paragraphe par consigne, reliés par « d'abord », « ensuite »…"],
  }),
  "francais-bepc-cause-consequence-exemple": phraseAnnotee({
    segments: [
      { texte: "Beaucoup d'élèves dorment peu", etiquette: "le fait", couleur: COULEUR.trait },
      { texte: "parce qu'ils restent sur leur téléphone ;", etiquette: ["la cause", "(parce que)"], couleur: ORANGE },
      { texte: "par conséquent, ils suivent mal les cours.", etiquette: ["la conséquence", "(par conséquent)"], couleur: BLEU },
    ],
    legende: ["La cause dit pourquoi ; la conséquence, ce que cela provoque"],
  }),
  "francais-bepc-conseils-exemple": phraseAnnotee({
    taille: 24,
    segments: [
      { texte: "Prépare ton sac la veille :", etiquette: ["quoi faire", "(impératif)"], couleur: VERT },
      { texte: "tu gagneras du temps le matin.", etiquette: ["à quoi cela sert", "(l'utilité)"], couleur: BLEU },
    ],
    legende: ["Un conseil précis : l'action, puis son utilité"],
  }),
  "francais-bepc-introduction-exemple": phraseAnnotee({
    segments: [
      { texte: "De nos jours, on constate que …", etiquette: "le constat", couleur: BLEU },
      { texte: "Cette situation pose le problème de …", etiquette: "le problème posé", couleur: VERT },
    ],
    legende: ["L'introduction pose le problème ; les arguments viennent après"],
  }),
  "francais-bepc-recit-exemple": phraseAnnotee({
    segments: [
      { texte: "Il faisait beau ce matin-là.", etiquette: ["imparfait :", "le décor"], couleur: BLEU },
      { texte: "Soudain,", etiquette: "connecteur", couleur: ORANGE },
      { texte: "le car tomba en panne.", etiquette: ["passé simple :", "l'action"], couleur: VERT },
    ],
    legende: ["Situation de départ, événement, actions, dénouement"],
  }),
  "francais-bepc-sentiments-exemple": phraseAnnotee({
    segments: [
      { texte: "Mon cœur battait fort", etiquette: "un signe", couleur: BLEU },
      { texte: "et mes mains tremblaient :", etiquette: "un signe", couleur: BLEU },
      { texte: "j'avais peur.", etiquette: "le sentiment nommé", couleur: VERT },
    ],
    legende: ["Nommer le sentiment et montrer ses signes"],
  }),
}

ecrireFigures(FIGURES, DOSSIER)
