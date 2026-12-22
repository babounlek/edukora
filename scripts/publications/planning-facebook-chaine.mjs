// Le planning de la page Facebook et de la chaîne WhatsApp, en français seulement : une ligne par message à publier,
// avec où trouver le texte et quelles images joindre. Il est refait à partir de planning.csv (publications Facebook des
// semaines et des parents) et des legendes-chaine-whatsapp.md (messages de la chaîne). Ce qu'on y saisit à la main
// (Statut, Publié le, Lien, Réactions) est gardé d'une fois sur l'autre. Les semaines GCE, en anglais, n'y sont que si
// leur semaine.json dit "page": true (la semaine du 07/12/2026, décision de l'utilisateur).
// Pour la page Facebook, il refait d'abord le dossier a-programmer-facebook/ de chaque semaine (facebook.mjs) et y
// renvoie : texte dans textes-facebook.md, images dans le dossier de la publication. La réponse du soir y est une
// publication à part (Facebook ne programme pas les commentaires).
//
//   node planning-facebook-chaine.mjs docs-relecture/publications
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { DOSSIER, TEXTES, lireCsv, preparerFacebook, publicationsFacebook, surLaPage, titreSection } from "./facebook.mjs"

const racine = resolve(process.argv[2] ?? "docs-relecture/publications")
const SORTIE = resolve(racine, "planning-facebook-chaine.csv")
const ENTETE = ["Date", "Jour", "Heure", "Plateforme", "Semaine", "Texte à copier", "Repère dans le fichier", "Images",
  "Statut", "Publié le", "Lien", "Réactions"]
const SAISIES = ["Statut", "Publié le", "Lien", "Réactions"]
const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]

const cle = (l) => `${l.Date}|${l.Heure}|${l.Plateforme}|${l.Semaine}`
const rang = (l) => `${l.Date.split("/").reverse().join("")}${l.Heure.padStart(5, "0")}${l.Plateforme === "Facebook" ? 0 : 1}`

const general = lireCsv(resolve(racine, "planning.csv"))
const dossiers = readdirSync(resolve(racine, "semaines")).filter((d) => {
  const f = resolve(racine, "semaines", d, "semaine.json")
  return existsSync(f) && surLaPage(JSON.parse(readFileSync(f, "utf8")))
})
const dePage = new Set(dossiers)
const lignes = []

// Les publications prêtes à programmer de chaque semaine ; une semaine pas encore finie garde l'ancien renvoi.
const programmables = new Map()
for (const d of dossiers) {
  const dossier = resolve(racine, "semaines", d)
  try {
    preparerFacebook(dossier)
    programmables.set(d, publicationsFacebook(dossier).liste)
  } catch (e) {
    console.warn(`${d} : pas de ${DOSSIER} (${e.message.split("\n")[0]})`)
  }
}

// Facebook : les publications du jour et, le soir, la réponse (une publication à part).
for (const l of general) {
  const parents = l.Semaine === "parents"
  if (!dePage.has(l.Semaine) && !parents) continue
  if (!["Facebook / Instagram", "Toutes", "Facebook"].includes(l.Plateforme)) continue
  const repere = l["Légende (legendes.md)"].replace(/ \([^)]*\)$/, "")
  const soir = /le soir/.test(repere)
  const liste = programmables.get(l.Semaine)
  const i = liste ? liste.findIndex((p) => p.date === l.Date && p.moment === (soir ? "soir" : "publication")) : -1
  const p = liste?.[i]
  lignes.push({
    Date: l.Date, Jour: l.Jour, Heure: l.Heure, Plateforme: "Facebook", Semaine: l.Semaine,
    "Texte à copier": parents ? "parents/legendes.md"
      : p ? `semaines/${l.Semaine}/${DOSSIER}/${TEXTES}` : `semaines/${l.Semaine}/legendes.md`,
    "Repère dans le fichier": parents ? `${repere}, partie Facebook` : p ? titreSection(p, i) : repere,
    // Sur Facebook, seules les images 4:5 : le « 9x16 » de la même ligne est pour les stories et les statuts.
    Images: parents ? l.Images
      : p ? `semaines/${l.Semaine}/${DOSSIER}/${p.dossier}` : `semaines/${l.Semaine}/${l.Images.split(" ; ")[0]}`,
    Statut: l.Statut,
  })
}

// La chaîne : chaque titre « ## Lundi 7 décembre, 17 h 45 » de sa version.
for (const d of dossiers) {
  const fichier = resolve(racine, "semaines", d, "legendes-chaine-whatsapp.md")
  if (!existsSync(fichier)) throw new Error(`${d} : legendes-chaine-whatsapp.md absent (node chaine.mjs)`)
  const lundi = new Date(`${d.slice(0, 10)}T12:00:00Z`)
  for (const bloc of readFileSync(fichier, "utf8").replace(/\r\n/g, "\n").split(/^(?=## )/m)) {
    const titre = bloc.match(/^## (\S+) [^,\n]+, (\d{1,2}) h(?: (\d{2}))?\n/)
    if (!titre) continue
    const k = JOURS.indexOf(titre[1].toLowerCase())
    if (k < 0) throw new Error(`${d} : jour inconnu dans « ${titre[0].trim()} »`)
    const jour = new Date(lundi.getTime() + k * 86400000)
    const date = [jour.getUTCDate(), jour.getUTCMonth() + 1].map((n) => String(n).padStart(2, "0")).join("/") + `/${jour.getUTCFullYear()}`
    // La ligne des images peut tenir sur plusieurs lignes : elle s'arrête à la première ligne vide.
    const images = bloc.match(/^Images? : ([\s\S]*?)\n\n/m)?.[1].replace(/\s+/g, " ").replace(/`/g, "") ?? ""
    lignes.push({
      Date: date, Jour: JOURS[k], Heure: `${titre[2].padStart(2, "0")}:${titre[3] ?? "00"}`, Plateforme: "Chaîne WhatsApp",
      Semaine: d, "Texte à copier": `semaines/${d}/legendes-chaine-whatsapp.md`,
      "Repère dans le fichier": titre[0].slice(3).trim(), Images: images, Statut: "À relire",
    })
  }
}
for (const l of general.filter((x) => x.Semaine === "parents" && x.Plateforme === "Chaîne WhatsApp")) {
  lignes.push({
    Date: l.Date, Jour: l.Jour, Heure: l.Heure, Plateforme: l.Plateforme, Semaine: l.Semaine,
    "Texte à copier": "parents/legendes.md",
    "Repère dans le fichier": `${l["Légende (legendes.md)"].replace(/ \([^)]*\)$/, "")}, partie Chaîne WhatsApp`,
    Images: l.Images, Statut: l.Statut,
  })
}

// Les saisies déjà faites dans ce fichier l'emportent.
const avant = existsSync(SORTIE) ? lireCsv(SORTIE) : []
const saisies = new Map(avant.map((l) => [cle(l), l]))
for (const l of lignes) {
  const deja = saisies.get(cle(l))
  for (const c of SAISIES) l[c] = deja ? deja[c] : (l[c] ?? "")
  saisies.delete(cle(l))
}
const perdues = [...saisies.values()].filter((l) => l.Statut !== "À relire" && l.Statut !== "À valider" || l["Publié le"] || l.Lien)
if (perdues.length)
  throw new Error(`Rien d'écrit : ${perdues.length} ligne(s) déjà suivie(s) disparaîtraient (date ou heure changée ?), la première : ${cle(perdues[0])}`)
if (new Set(lignes.map(cle)).size !== lignes.length) throw new Error("Rien d'écrit : deux lignes au même créneau")

lignes.sort((a, b) => rang(a).localeCompare(rang(b)))
const q = (v) => `"${String(v).replace(/"/g, '""')}"`
writeFileSync(SORTIE, "﻿" + [ENTETE, ...lignes.map((l) => ENTETE.map((c) => l[c]))].map((l) => l.map(q).join(";")).join("\r\n") + "\r\n")
const compte = (p) => lignes.filter((l) => l.Plateforme === p).length
console.log(`${SORTIE} : ${lignes.length} lignes (Facebook ${compte("Facebook")}, chaîne ${compte("Chaîne WhatsApp")}), ${dossiers.length} semaines de la page`)
