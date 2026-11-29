// Adaptation d'une semaine francophone à la page Facebook et à la chaîne WhatsApp :
//   - les liens de legendes.md sont marqués ?src=facebook (suivi de provenance du site) ;
//   - legendes-chaine-whatsapp.md est tiré de legendes.md (une chaîne n'a ni « réponds à ce statut » ni commentaires),
//     une seule fois : ensuite il se corrige à la main, comme legendes.md.
//   - a-programmer-facebook/ (facebook.mjs) : les publications de la page, prêtes à programmer, refaites à chaque passage.
// Les images de la chaîne sont faites par chaine.py. Les semaines GCE (en anglais) ne sont pas concernées.
//
//   node chaine.mjs <dossier de la semaine> [<autre dossier> …]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { preparerFacebook } from "./facebook.mjs"

const LIENS = /https:\/\/edukora\.africa[^\s)]*/g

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

// Remplace une tournure et refuse de continuer si elle n'y est pas : mieux vaut s'arrêter que publier « en commentaire »
// sur une chaîne, qui n'en a pas.
function tourner(lignes, avant, apres, ou) {
  const texte = lignes.join("\n")
  if (!avant.test(texte)) throw new Error(`${ou} : tournure attendue absente (${avant})`)
  return texte.replace(avant, apres)
}

export function texteChaine(dossier) {
  const S = JSON.parse(readFileSync(resolve(dossier, "semaine.json"), "utf8"))
  const jours = lireJours(readFileSync(resolve(dossier, "legendes.md"), "utf8"))
  const methode = S.format === "methode"
  const images = (format, motif) => {
    const trouvees = readdirSync(resolve(dossier, "images", format)).filter((f) => motif.test(f)).sort()
    if (!trouvees.length) throw new Error(`${basename(dossier)} : aucune image images/${format} pour ${motif}`)
    return trouvees.map((f) => `images/${format}/${f}`)
  }
  const sortie = [`# Chaîne WhatsApp : semaine ${S.matiere_nom} ${S.examen}, à partir du ${dateEnClair(S.lundi, 0).toLowerCase()}`, "",
    "À publier dans la **chaîne**, après la relecture de l'enseignant. Les statuts gardent les textes de `legendes.md`.",
    "Les images du dossier `chaine/` remplacent celles qui disent « Réponds à ce statut ».",
    "Pour un sondage : envoyer d'abord le message avec ses images, puis créer le sondage juste après.", ""]
  const bloc = (k, heure, liste, texte, sondage) => {
    const propre = marquer(texte, "whatsapp-chaine").trim()
    if (/statut|en commentaire|ce post|cette publication/i.test(propre))
      throw new Error(`${basename(dossier)}, ${JOURS[k]} ${heure} : tournure qui ne convient pas à une chaîne :\n${propre}`)
    sortie.push(`## ${dateEnClair(S.lundi, k)}, ${heure}`, `Images : ${liste.map((f) => `\`${f}\``).join(", puis ")}`, "", propre, "")
    if (sondage) sortie.push(`**Sondage** : ${sondage[0]}`, ...sondage[1].map((o) => `- ${o}`), "")
  }

  S.fiches.forEach((f, k) => {
    const J = jours[k + 1]
    const p = `j${k + 1}-${f.cle}`
    const question = J.statut.replace(/\s*Réponds à ce statut[^.]*\./g, "").trim()
    // Chaque message porte un lien vers le site (demande de l'utilisateur, 29/11/2026) : celui de la publication du jour.
    const lien = J.publication.findLast((l) => /https:\/\/edukora\.africa/.test(l))
    if (!lien) throw new Error(`${basename(dossier)}, Jour ${k + 1} : la publication du jour n'a pas de lien vers le site`)
    const matin = [J.publication[0], question, methode ? "Cherche d'abord, la réponse arrive à 20 h 30." : "Cherche d'abord, la fiche arrive à 20 h 30.", lien]
    bloc(k, "17 h 45", methode ? [`chaine/${p}-1-a-toi.png`, `images/9x16/${p}-2-piege.png`] : [`chaine/${p}-1-question.png`],
      matin.join("\n"))
    // Le lien des fiches (dernière ligne) une seule fois dans la semaine de fiches : le vendredi.
    const soir = k === 4 ? J.soir : J.soir.filter((l) => !l.startsWith("D'autres Fiches"))
    bloc(k, "20 h 30", images("9x16", new RegExp(`^${p}-\\d-reponse-soir\\.png$`)), soir.join("\n"))
  })

  if (methode) {
    const pieges = tourner(jours[6].publication, /Réponds avec son numéro\./, "Vote dans le sondage.", "Jour 6")
      .replace("Envoie ce post à", "Transfère ce message à")
    bloc(5, "11 h", images("4x5", /^j6-pieges-[1-9]-.*\.png$/), pieges,
      ["Quel piège as-tu déjà fait ? (plusieurs réponses possibles)", [...S.fiches.map((f, i) => `${i + 1} : ${f.court}`), "Aucun"]])
    bloc(6, "11 h", images("9x16", /^j7-defi-1-.*\.png$/),
      tourner(jours[7].publication, /Note ton score sur 5 quand tu auras vu les réponses, ce soir\./, "Les réponses arrivent à 19 h.", "Jour 7"))
    bloc(6, "19 h", images("9x16", /^j7-defi-2-.*\.png$/), jours[7].soir.join("\n"), ["Combien as-tu sur 5 ?", ["0 ou 1", "2 ou 3", "4 ou 5"]])
  } else {
    bloc(5, "11 h", images("9x16", /^j6-devine-1-.*\.png$/),
      tourner(jours[6].publication, /Réponds de 1 à 5 en commentaire\./, "Cherche les 5 mots, les réponses arrivent à 19 h.", "Jour 6"))
    bloc(5, "19 h", images("9x16", /^j6-devine-2-.*\.png$/), jours[6].soir.join("\n"), ["Combien as-tu sur 5 ?", ["0 ou 1", "2 ou 3", "4 ou 5"]])
    bloc(6, "11 h", images("4x5", /^j7-recap-[1-9]-.*\.png$/),
      tourner(jours[7].publication, /Enregistre cette publication pour tes révisions et envoie-la/,
        "Garde ce message pour tes révisions et transfère-le", "Jour 7"))
  }
  return sortie.join("\n")
}

export function adapter(dossier) {
  if (JSON.parse(readFileSync(resolve(dossier, "semaine.json"), "utf8")).langue === "en")
    return "semaine en anglais : pas de version pour la chaîne francophone"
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
