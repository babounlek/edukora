// Adaptation d'une semaine francophone à la page Facebook et à la chaîne WhatsApp :
//   - les liens de legendes.md sont marqués ?src=facebook (suivi de provenance du site) ;
//   - legendes-chaine-whatsapp.md est tiré de legendes.md (une chaîne n'a ni « réponds à ce statut » ni commentaires),
//     une seule fois : ensuite il se corrige à la main, comme legendes.md. Un message par jour : l'image « À toi » (ou la
//     question d'une définition) et le lien vers la fiche du site ; le week-end, le jeu de la semaine et le lien des fiches.
//   - a-programmer-facebook/ (facebook.mjs) : les publications de la page, prêtes à programmer, refaites à chaque passage.
// Les images de la chaîne sont faites par chaine.py. Une semaine GCE (en anglais) n'est concernée que si son semaine.json
// dit "page": true (voir facebook.mjs) : ses messages sont alors en anglais, les titres du fichier restent en français.
//
//   node chaine.mjs <dossier de la semaine> [<autre dossier> …]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { preparerFacebook, surLaPage } from "./facebook.mjs"

const LIENS = /https:\/\/edukora\.africa[^\s)]*/g
// La page des fiches d'une matière, en français ou en anglais (segment traduit).
const LIEN_FICHES = /https:\/\/edukora\.africa\/(?:fiches-edukora|en\/edukora-sheets)\?[^\s)]*/

export function marquer(texte, source) {
  return texte.replace(LIENS, (url) => {
    if (/[?&]src=/.test(url)) return url.replace(/([?&]src=)[^&]*/, `$1${source}`)
    if (url === "https://edukora.africa") return `${url}/?src=${source}`
    return `${url}${url.includes("?") ? "&" : "?"}src=${source}`
  })
}

export const nonMarques = (texte, source) => (texte.match(LIENS) ?? []).filter((u) => !u.includes(`src=${source}`))

const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"]
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
const dateEnClair = (lundi, k) => {
  const d = new Date(new Date(`${lundi}T12:00:00Z`).getTime() + k * 86400000)
  return `${JOURS[k]} ${d.getUTCDate() === 1 ? "1er" : d.getUTCDate()} ${MOIS[d.getUTCMonth()]}`
}

function lireJours(texte) {
  const jours = {}
  for (const bloc of texte.replace(/\r\n/g, "\n").split(/^(?=## Jour )/m)) {
    const m = bloc.match(/^## Jour (\d)/)
    if (!m) continue
    const lignes = bloc.split("\n").slice(1)
    const apres = (marque) => {
      const i = lignes.findIndex((l) => l.startsWith(marque))
      if (i < 0) return []
      const fin = lignes.findIndex((l, j) => j > i && !l.trim())
      return lignes.slice(i, fin < 0 ? undefined : fin)
    }
    const publication = apres("**Publication**").slice(1).filter((l) => !/^#\S/.test(l))
    const statut = apres("**Statut WhatsApp**")[0]?.replace(/^\*\*Statut WhatsApp\*\* : /, "") ?? ""
    const soir = apres("**Le soir**")
    if (soir.length) soir[0] = soir[0].replace(/^\*\*Le soir\*\* : /, "")
    jours[+m[1]] = { publication, statut, soir }
  }
  return jours
}

export function texteChaine(dossier) {
  const S = JSON.parse(readFileSync(resolve(dossier, "semaine.json"), "utf8"))
  const jours = lireJours(readFileSync(resolve(dossier, "legendes.md"), "utf8"))
  const methode = S.format === "methode"
  const EN = S.langue === "en"
  const images = (format, motif) => {
    const trouvees = readdirSync(resolve(dossier, "images", format)).filter((f) => motif.test(f)).sort()
    if (!trouvees.length) throw new Error(`${basename(dossier)} : aucune image images/${format} pour ${motif}`)
    return trouvees.map((f) => `images/${format}/${f}`)
  }
  // Format de la chaîne (décision de l'utilisateur, 29/11/2026) : un seul message par jour, une seule image (une chaîne
  // n'en prend qu'une par actu depuis WhatsApp Web) et, dessous, le lien vers la fiche du site, qui s'ouvre sans compte
  // sur la méthode, l'exercice et « Voir la réponse ». Pas de message du soir ni de sondage : la chaîne ne se programme
  // pas, un seul rendez-vous par jour se tient. Le week-end, le jeu de la semaine et le lien vers les fiches de la matière.
  const lienMatiere = Object.values(jours).flatMap((J) => J.soir)
    .map((l) => l.match(LIEN_FICHES)?.[0]).find(Boolean)
  if (!lienMatiere) throw new Error(`${basename(dossier)} : legendes.md n'a aucun lien vers les fiches de la matière`)
  const lienFiche = (id) => {
    const u = new URL(lienMatiere)
    u.searchParams.delete("src")
    u.searchParams.set("fiche", String(id))
    return u.toString()
  }
  const sortie = [`# Chaîne WhatsApp : semaine ${S.matiere_nom} ${S.examen}, à partir du ${dateEnClair(S.lundi, 0).toLowerCase()}`, "",
    "À publier dans la **chaîne**, après la relecture de l'enseignant : **un message par jour**, une seule image et, dessous,",
    "le lien vers la fiche du site (la méthode, l'exercice et sa correction s'y ouvrent sans compte). Pas de message du soir.",
    "Les images du dossier `chaine/` remplacent celles qui disent « Réponds à ce statut ». La chaîne ne se programme pas :",
    "publier à l'heure indiquée, depuis le téléphone ou WhatsApp Web (dans Chrome), le texte en légende de l'image.", ""]
  const bloc = (k, heure, liste, texte) => {
    const propre = marquer(texte, "whatsapp-chaine").trim()
    const tournures = EN ? /status|in the comments|comment below|this post|tonight|8:30/i
      : /statut|en commentaire|ce post|cette publication|ce soir|20 h 30/i
    if (tournures.test(propre))
      throw new Error(`${basename(dossier)}, ${JOURS[k]} ${heure} : tournure qui ne convient pas à une chaîne :\n${propre}`)
    if (!LIEN_FICHES.test(propre))
      throw new Error(`${basename(dossier)}, ${JOURS[k]} ${heure} : pas de lien vers les fiches`)
    const titre = liste.length > 1 ? `Images (une actu par image) : ${liste.map((f) => `\`${f}\``).join(", puis ")}` : `Image : \`${liste[0]}\``
    sortie.push(`## ${dateEnClair(S.lundi, k)}, ${heure}`, titre, "", propre, "")
  }

  S.fiches.forEach((f, k) => {
    const J = jours[k + 1]
    if (!f.id) throw new Error(`${basename(dossier)}, fiche ${k + 1} : id absent de semaine.json`)
    const p = `j${k + 1}-${f.cle}`
    const question = J.statut.replace(/\s*(Réponds à ce statut|Reply to this status)[^.]*\./g, "").trim()
    const suite = EN ? (methode ? "The method and the answer" : "The full definition")
      : methode ? "La méthode et la correction" : "La définition complète"
    bloc(k, "17 h 45", [methode ? `chaine/${p}-1-a-toi.png` : `chaine/${p}-1-question.png`],
      [J.publication[0], question, `${suite}${EN ? ":" : " :"} ${lienFiche(f.id)}`].join("\n"))
  })

  const phrase = (J, motif, ou) => {
    const m = J.publication.join(" ").match(motif)
    if (!m) throw new Error(`${basename(dossier)}, ${ou} : phrase attendue absente (${motif})`)
    return m[0]
  }
  const finJeu = EN ? `The answers are in this week's sheets: ${lienMatiere}` : `Les réponses sont dans les fiches de la semaine : ${lienMatiere}`
  if (methode) {
    bloc(6, "11 h", images("9x16", /^j7-defi-1-.*\.png$/),
      [jours[7].publication[0], phrase(jours[7], EN ? /Sunday challenge[^.]*\./ : /Le défi du dimanche[^.]*\./, "Jour 7"), finJeu].join("\n"))
  } else {
    bloc(5, "11 h", images("9x16", /^j6-devine-1-.*\.png$/),
      [jours[6].publication[0], phrase(jours[6], /5 définitions de la semaine[^?]*\?/, "Jour 6"), finJeu].join("\n"))
  }
  return sortie.join("\n")
}

export function adapter(dossier) {
  if (!surLaPage(JSON.parse(readFileSync(resolve(dossier, "semaine.json"), "utf8"))))
    return "semaine en anglais sans \"page\": true : ni page Facebook ni chaîne"
  const legendes = resolve(dossier, "legendes.md")
  if (!existsSync(legendes)) return "legendes.md absent"
  const avant = readFileSync(legendes, "utf8")
  const apres = marquer(avant, "facebook")
  if (apres !== avant) writeFileSync(legendes, apres)
  const faits = [apres !== avant ? "liens de legendes.md marqués" : "liens déjà marqués"]
  const chaine = resolve(dossier, "legendes-chaine-whatsapp.md")
  if (existsSync(chaine)) faits.push("legendes-chaine-whatsapp.md existe déjà : non touché")
  else if (apres.includes("⟦")) faits.push("version chaîne à tirer une fois legendes.md écrit")
  else {
    writeFileSync(chaine, texteChaine(dossier))
    faits.push("legendes-chaine-whatsapp.md écrit")
  }
  if (!apres.includes("⟦") && existsSync(resolve(dossier, "images", "4x5"))) {
    try { faits.push(preparerFacebook(dossier)) }
    catch (e) { faits.push(`page Facebook : ${e.message}`) }
  }
  return faits.join(" ; ")
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length < 3) {
    console.error("Usage : node chaine.mjs <dossier de la semaine> […]")
    process.exit(2)
  }
  for (const d of process.argv.slice(2)) console.log(`${basename(resolve(d))} : ${adapter(resolve(d))}`)
}
