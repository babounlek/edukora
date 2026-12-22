// Une semaine francophone prête à programmer sur la page Facebook (Meta Business Suite) :
//   a-programmer-facebook/textes-facebook.md : chaque publication, dans l'ordre, avec sa date, son heure et son texte ;
//   a-programmer-facebook/<n>-<jour>-<jj>-<publication|soir>/ : ses images 4:5, et elles seules (Ctrl+A, puis glisser).
// Facebook ne programme pas les commentaires : la réponse du soir est une publication à part, précédée d'un en-tête
// (« la réponse de la fiche n° 2 (Thalès) ») et suivie des hashtags du jour (décision de l'utilisateur, 29/11/2026).
// Tout est tiré de legendes.md, des images et des heures de planning.csv : le dossier est refait à chaque passage,
// on ne le corrige pas à la main. Une semaine GCE (en anglais) n'y passe que si son semaine.json dit "page": true
// (décision de l'utilisateur, 06/12/2026 : la semaine du 07/12 de la page est le GCE O Level) ; ses textes publiés
// sont en anglais, les consignes de ce dossier restent en français.
//
//   node facebook.mjs <dossier de la semaine> [<autre dossier> …]
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, dirname, resolve } from "node:path"
import { pathToFileURL } from "node:url"

export const DOSSIER = "a-programmer-facebook"
export const TEXTES = "textes-facebook.md"
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"]
// Heures par défaut, celles que construire.mjs met dans planning.csv ; planning.csv l'emporte s'il a été retouché.
const HEURES = { publication: "17:30", soir: "20:30", samedi: "11:00", dimanche: "11:00", dernierSoir: "19:00" }

// Un champ entre guillemets peut contenir « ; » ou un retour à la ligne (une note saisie dans le tableur).
export function lireCsv(chemin) {
  const texte = readFileSync(chemin, "utf8").replace(/^﻿/, "")
  const lignes = [[]]
  let champ = "", entre = false
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i]
    if (entre) {
      if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++ }
      else if (c === '"') entre = false
      else champ += c
    } else if (c === '"') entre = true
    else if (c === ";") { lignes.at(-1).push(champ); champ = "" }
    else if (c === "\n") { lignes.at(-1).push(champ); champ = ""; lignes.push([]) }
    else if (c !== "\r") champ += c
  }
  if (champ || lignes.at(-1).length) lignes.at(-1).push(champ)
  const [tete, ...corps] = lignes.filter((l) => l.length > 1)
  return corps.map((l) => Object.fromEntries(tete.map((nom, i) => [nom, l[i] ?? ""])))
}

// Les blocs de legendes.md, tels quels (hashtags compris, à la différence de la version chaîne).
function lireJours(texte) {
  const jours = {}
  for (const bloc of texte.replace(/\r\n/g, "\n").split(/^(?=## Jour )/m)) {
    const m = bloc.match(/^## Jour (\d) : (.+)$/m)
    if (!m) continue
    const lignes = bloc.split("\n").slice(1)
    const apres = (marque) => {
      const i = lignes.findIndex((l) => l.startsWith(marque))
      if (i < 0) return []
      const fin = lignes.findIndex((l, j) => j > i && !l.trim())
      return lignes.slice(i, fin < 0 ? undefined : fin)
    }
    const publication = apres("**Publication**").slice(1)
    const soir = apres("**Le soir**")
    if (soir.length) soir[0] = soir[0].replace(/^\*\*Le soir\*\* : /, "")
    jours[+m[1]] = { titre: m[2].trim(), publication, soir }
  }
  return jours
}

const jourDe = (lundi, k) => new Date(new Date(`${lundi}T12:00:00Z`).getTime() + k * 86400000)
const deux = (n) => String(n).padStart(2, "0")
const dateCsv = (d) => `${deux(d.getUTCDate())}/${deux(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`
// Une semaine passe sur la page Facebook et la chaîne : toute semaine francophone, et une semaine GCE marquée "page": true.
export const surLaPage = (S) => S.langue !== "en" || S.page === true

const heureLisible = (h) => h.replace(/^0?(\d+):(\d\d)$/, (_, hh, mm) => (mm === "00" ? `${hh} h` : `${hh} h ${mm}`))

// Les heures de la semaine dans planning.csv, par « Jour N : publication » ou « Jour N : le soir ».
function heuresDuPlanning(dossier, semaine) {
  const planning = resolve(dossier, "..", "..", "planning.csv")
  const heures = {}
  if (!existsSync(planning)) return heures
  for (const l of lireCsv(planning)) {
    if (l.Semaine !== semaine || !["Facebook / Instagram", "Toutes", "Facebook"].includes(l.Plateforme)) continue
    const m = (l["Légende (legendes.md)"] ?? "").match(/^Jour (\d) : (publication|le soir)/)
    if (m) heures[`${m[1]}-${m[2] === "le soir" ? "soir" : "publication"}`] = l.Heure
  }
  return heures
}

// La liste des publications Facebook de la semaine, dans l'ordre, sans rien écrire.
export function publicationsFacebook(dossier) {
  dossier = resolve(dossier)
  const S = JSON.parse(readFileSync(resolve(dossier, "semaine.json"), "utf8"))
  if (!surLaPage(S)) return null
  const EN = S.langue === "en"
  const legendes = readFileSync(resolve(dossier, "legendes.md"), "utf8")
  if (legendes.includes("⟦")) throw new Error(`${basename(dossier)} : legendes.md n'est pas fini (passages ⟦…⟧)`)
  const jours = lireJours(legendes)
  const methode = S.format === "methode"
  const planning = heuresDuPlanning(dossier, basename(dossier))
  const dossierImages = resolve(dossier, "images", "4x5")
  const toutes = existsSync(dossierImages) ? readdirSync(dossierImages).filter((f) => f.endsWith(".png")).sort() : []
  const images = (motif, ou) => {
    const trouvees = toutes.filter((f) => motif.test(f))
    if (!trouvees.length) throw new Error(`${basename(dossier)}, ${ou} : aucune image images/4x5 pour ${motif}`)
    return trouvees
  }
  const hashtags = (J) => J.publication.filter((l) => /^#\S/.test(l))
  const prefixe = (J) => J.publication[0].replace(/ : fiche n° \d+$|: sheet no\. \d+$/, "")
  const liste = []
  const ajouter = (k, moment, heureParDefaut, fichiers, lignes) => {
    const ou = `Jour ${k + 1}, ${moment}`
    const texte = lignes.join("\n").trim()
    if (!/https:\/\/edukora\.africa/.test(texte)) throw new Error(`${basename(dossier)}, ${ou} : texte sans lien vers le site`)
    if (moment === "soir" && /commentaire|ci-dessus|plus haut|in the comments|comment below|above/i.test(texte))
      throw new Error(`${basename(dossier)}, ${ou} : le soir est une publication à part, pas un commentaire :\n${texte}`)
    const d = jourDe(S.lundi, k)
    const heure = planning[`${k + 1}-${moment}`] || heureParDefaut
    liste.push({ k, moment, date: dateCsv(d), heure, images: fichiers, texte,
      dossier: `${k + 1}-${JOURS[k].toLowerCase()}-${deux(d.getUTCDate())}-${moment}` })
  }
  const soirAvecEntete = (J, entete) => [entete, ...J.soir, ...hashtags(J)]

  S.fiches.forEach((f, k) => {
    const J = jours[k + 1]
    if (!J) throw new Error(`${basename(dossier)} : « ## Jour ${k + 1} » absent de legendes.md`)
    const p = `j${k + 1}-${f.cle}`
    ajouter(k, "publication", HEURES.publication,
      images(methode ? new RegExp(`^${p}-[1-5]-.*\\.png$`) : new RegExp(`^${p}-1-question\\.png$`), `Jour ${k + 1}`), J.publication)
    const entete = EN
      ? (methode ? `${prefixe(J)}: the answer to sheet no. ${k + 1} (${J.titre})` : `${prefixe(J)}: sheet no. ${k + 1}, "${J.titre}"`)
      : (methode ? `${prefixe(J)} : la réponse de la fiche n° ${k + 1} (${J.titre})` : `${prefixe(J)} : la fiche n° ${k + 1}, « ${J.titre} »`)
    ajouter(k, "soir", HEURES.soir, images(new RegExp(`^${p}-\\d-reponse-soir\\.png$`), `Jour ${k + 1}, soir`),
      soirAvecEntete(J, entete))
  })
  const [J6, J7] = [jours[6], jours[7]]
  if (methode) {
    ajouter(5, "publication", HEURES.samedi, images(/^j6-pieges-\d-.*\.png$/, "Jour 6"), J6.publication)
    ajouter(6, "publication", HEURES.dimanche, images(/^j7-defi-1-.*\.png$/, "Jour 7"), J7.publication)
    ajouter(6, "soir", HEURES.dernierSoir, images(/^j7-defi-2-.*\.png$/, "Jour 7, soir"),
      soirAvecEntete(J7, EN ? `${prefixe(J7)}: the answers to the Sunday challenge` : `${prefixe(J7)} : les réponses du défi du dimanche`))
  } else {
    ajouter(5, "publication", HEURES.samedi, images(/^j6-devine-1-.*\.png$/, "Jour 6"), J6.publication)
    ajouter(5, "soir", HEURES.dernierSoir, images(/^j6-devine-2-.*\.png$/, "Jour 6, soir"),
      soirAvecEntete(J6, EN ? `${prefixe(J6)}: the answers to "${J6.titre}"` : `${prefixe(J6)} : les réponses de « ${J6.titre} »`))
    ajouter(6, "publication", HEURES.dimanche, images(/^j7-recap-\d-.*\.png$/, "Jour 7"), J7.publication)
  }
  return { S, liste }
}

export const titreSection = (p, i) => {
  const [jj, mm] = p.date.split("/")
  return `${i + 1}. ${JOURS[p.k]} ${jj}/${mm}, ${heureLisible(p.heure)} : \`${p.dossier}\` (${p.images.length} image${p.images.length > 1 ? "s" : ""})`
}

const memeContenu = (a, b) => existsSync(b) && statSync(a).size === statSync(b).size && readFileSync(a).equals(readFileSync(b))

// Écrit le dossier ; renvoie un compte rendu d'une ligne.
export function preparerFacebook(dossier) {
  dossier = resolve(dossier)
  const resultat = publicationsFacebook(dossier)
  if (!resultat) return "semaine en anglais sans \"page\": true : pas de page Facebook"
  const { S, liste } = resultat
  const sortie = resolve(dossier, DOSSIER)
  mkdirSync(sortie, { recursive: true })
  // Les sous-dossiers d'une ancienne version (autre heure, autre nom) partent ; rien d'autre n'est effacé.
  const attendus = new Set(liste.map((p) => p.dossier))
  for (const d of readdirSync(sortie)) {
    if (/^\d-[a-z]+-\d\d(-[a-z]+)?$/.test(d) && !attendus.has(d) && statSync(resolve(sortie, d)).isDirectory())
      rmSync(resolve(sortie, d), { recursive: true })
  }
  let copiees = 0
  for (const p of liste) {
    const cible = resolve(sortie, p.dossier)
    mkdirSync(cible, { recursive: true })
    for (const f of readdirSync(cible)) if (f.endsWith(".png") && !p.images.includes(f)) rmSync(resolve(cible, f))
    for (const f of p.images) {
      const de = resolve(dossier, "images", "4x5", f)
      if (!memeContenu(de, resolve(cible, f))) { copyFileSync(de, resolve(cible, f)); copiees++ }
    }
  }
  const premier = jourDe(S.lundi, 0)
  const texte = [
    `# ${S.bandeau ?? `${S.matiere_nom} ${S.examen}`} : les ${liste.length} publications de la page Facebook, semaine du ${deux(premier.getUTCDate())}/${deux(premier.getUTCMonth() + 1)}`,
    "",
    "Refait par `scripts/publications/facebook.mjs` à partir de `legendes.md`, des images et des heures de `planning.csv` :",
    "ne pas corriger ici, corriger `legendes.md` (ou la fiche, puis les images) et relancer.",
    "",
    "Dans Meta Business Suite (Contenu, « Créer une publication »), pour chaque publication : coller le texte, activer",
    "« Définir la date et l'heure » (heure du Cameroun), glisser **tout le dossier d'images du même nom** (Ctrl+A dans",
    "l'Explorateur) sur « Ajouter une photo/vidéo », vérifier l'ordre, « Programmer », refuser « Booster ».",
    "La réponse du soir est une publication à part : Facebook ne programme pas les commentaires.",
    "",
  ]
  liste.forEach((p, i) => texte.push(`## ${titreSection(p, i)}`, "", p.texte, ""))
  const fichier = resolve(sortie, TEXTES)
  const contenu = texte.join("\n")
  const change = !existsSync(fichier) || readFileSync(fichier, "utf8") !== contenu
  if (change) writeFileSync(fichier, contenu)
  return `${DOSSIER} : ${liste.length} publications, ${copiees} image(s) copiée(s)${change ? ", textes écrits" : ""}`
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length < 3) {
    console.error("Usage : node facebook.mjs <dossier de la semaine> […]")
    process.exit(2)
  }
  let erreurs = 0
  for (const d of process.argv.slice(2)) {
    try { console.log(`${basename(resolve(d))} : ${preparerFacebook(d)}`) }
    catch (e) { erreurs++; console.error(`${basename(resolve(d))} : ${e.message}`) }
  }
  process.exit(erreurs ? 1 : 0)
}
