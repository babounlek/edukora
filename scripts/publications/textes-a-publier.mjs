// Écrit <semaine>/TEXTES-A-PUBLIER.md : jour par jour et plateforme par plateforme (Facebook, chaîne et statuts
// WhatsApp, TikTok), l'heure, le contenu à poster et le texte à coller tel quel (demande de l'utilisateur, 06/12/2026 :
// « les textes à publier avec les contenus doivent être préparés »).
// Il ne rédige rien : il reprend legendes.md, legendes-chaine-whatsapp.md, legendes-tiktok.md et
// a-programmer-facebook/textes-facebook.md, qui doivent donc exister (construire.mjs puis facebook.mjs).
// Seul ajout : sous le statut WhatsApp du soir, le lien de la fiche marqué ?src=whatsapp-statut.
// Deux formats : « methode » (samedi : les pièges ; dimanche : le défi) et « definition » (samedi : « quel est le mot ? »,
// dimanche : le récapitulatif, sur Facebook seulement).
// Usage : node scripts/publications/textes-a-publier.mjs <dossier de la semaine>
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const W = process.argv[2];
if (!W || !existsSync(join(W, "semaine.json"))) {
  console.error("Usage : node scripts/publications/textes-a-publier.mjs <dossier de la semaine>");
  process.exit(1);
}
const S = JSON.parse(readFileSync(join(W, "semaine.json"), "utf8"));
const DEF = S.format === "definition";
if (!["methode", "definition"].includes(S.format || "methode")) {
  console.error(`${W} : format « ${S.format} » inconnu`);
  process.exit(1);
}
const EN = S.langue === "en";
for (const f of ["legendes.md", "legendes-tiktok.md", "a-programmer-facebook/textes-facebook.md"]) {
  if (!existsSync(join(W, f))) {
    console.error(`${W} : ${f} manque (lancer construire.mjs, puis facebook.mjs)`);
    process.exit(1);
  }
}
const lire = (f) => readFileSync(join(W, f), "utf8").replace(/\r\n/g, "\n");

// Sections « ## titre » d'un fichier Markdown : [{ titre, corps }]
function sections(texte) {
  const out = [];
  let cur = null;
  for (const l of texte.split("\n")) {
    const m = l.match(/^## (.*)$/);
    if (m) { cur = { titre: m[1], corps: [] }; out.push(cur); }
    else if (cur) cur.corps.push(l);
  }
  return out.map((s) => ({ titre: s.titre, corps: s.corps.join("\n").trim() }));
}

const fb = sections(lire("a-programmer-facebook/textes-facebook.md")).filter((s) => /^\d+\. /.test(s.titre));
const chaine = existsSync(join(W, "legendes-chaine-whatsapp.md")) ? sections(lire("legendes-chaine-whatsapp.md")) : [];
const tiktok = sections(lire("legendes-tiktok.md"));
const leg = sections(lire("legendes.md"));

const cles = S.fiches.map((f) => f.cle);
const ids = Object.fromEntries(S.fiches.map((f) => [f.cle, f.id]));
const lienFiches = `https://edukora.africa/${EN ? "en/edukora-sheets" : "fiches-edukora"}?cursus=${S.cursus[0]}&matiere=${S.matiere}`;
const LA_FICHE = EN ? "The full sheet:" : "La fiche complète :";
const LES_REPONSES = EN ? "The answers are in this week's sheets:" : "Les réponses sont dans les fiches de la semaine :";
const sansHashtags = (t) => t.split("\n").filter((l) => !/^#\S/.test(l.trim())).join("\n").trim();
const pourStatut = (t) => sansHashtags(t).replace(/src=facebook/g, "src=whatsapp-statut");

// Les textes de legendes.md, jour par jour
function champ(corps, nom) {
  const m = corps.match(new RegExp(`\\*\\*${nom}\\*\\* : ([\\s\\S]*?)(?=\\n\\n\\*\\*|$)`));
  return m ? m[1].trim() : null;
}
function publication(corps) {
  const m = corps.match(/\*\*Publication\*\*\n([\s\S]*?)(?=\n\n\*\*|$)/);
  return m ? m[1].trim() : null;
}

const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const lundi = new Date(S.lundi + "T12:00:00Z");
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const dateDu = (k) => { const d = new Date(lundi); d.setUTCDate(d.getUTCDate() + k); return d; };

const bloc = (heure, plateforme, contenu, texte) =>
  `### ${heure} · ${plateforme}\n\nContenu : ${contenu}\n\n\`\`\`text\n${texte}\n\`\`\`\n`;

const fbDuJour = (k) => fb.filter((s) => s.titre.includes(`${JOURS[k]} `));
const heureFb = (s) => s.titre.match(/, (\d+ h(?: \d+)?) :/)[1];
const dossierFb = (s) => { const m = s.titre.match(/`([^`]+)` \((\d+) images?\)/); return `\`a-programmer-facebook/${m[1]}/\` (${m[2]} image${m[2] > 1 ? "s" : ""})`; };

let md = `# Textes à publier : ${S.bandeau || S.matiere_nom}, semaine du ${dateDu(0).getUTCDate()} au ${dateDu(6).getUTCDate()} ${MOIS[dateDu(6).getUTCMonth()]} ${dateDu(6).getUTCFullYear()}

Chaque bloc donne l'heure, la plateforme, le contenu à poster (chemin depuis ce dossier) et le texte à coller tel quel
(bouton de copie du bloc).${EN ? " Tout est en anglais." : ""} Rien ne part avant la relecture de l'enseignant, et
les fiches doivent être en ligne telles que les images les montrent (les liens ouvrent les fiches du site).

- **Facebook** : se programme dans Meta Business Suite (voir \`a-programmer-facebook/textes-facebook.md\`, mêmes textes).
- **WhatsApp** : la chaîne et les statuts se publient à la main, à l'heure dite.
- **TikTok** : ${existsSync(join(W, "voix-tiktok.json"))
    ? "la vidéo a sa voix ; un son de TikTok peut s'ajouter en fond, volume bas"
    : "vidéo muette : choisir un son dans TikTok en publiant"} ; couverture : le \`.jpg\` de même nom.

Fait à partir de \`legendes.md\`, \`legendes-chaine-whatsapp.md\`, \`legendes-tiktok.md\` et
\`a-programmer-facebook/textes-facebook.md\` : une correction se fait dans ces fichiers, puis ce document se refait.
`;

for (let k = 0; k < 7; k++) {
  const d = dateDu(k);
  md += `${k === 0 ? "\n" : ""}## ${JOURS[k]} ${d.getUTCDate()} ${MOIS[d.getUTCMonth()]}\n\n`;
  const fbs = fbDuJour(k);
  const chaineJour = chaine.find((s) => s.titre.startsWith(`${JOURS[k]} ${d.getUTCDate()} `));
  const blocs = [];
  if (k < 5) {
    const cle = cles[k];
    const nom = `j${k + 1}-${cle}`;
    const j = leg.find((s) => s.titre.startsWith(`Jour ${k + 1} `));
    const t = tiktok.find((s) => s.titre.startsWith(`Jour ${k + 1} `));
    const [pub, soir] = fbs;
    blocs.push([heureFb(pub), DEF ? "Facebook, la question" : "Facebook, la fiche", dossierFb(pub), pub.corps]);
    if (chaineJour) {
      const img = chaineJour.corps.match(/^Image : `([^`]+)`/m)[1];
      blocs.push(["17 h 45", "WhatsApp, chaîne", `\`${img}\``, chaineJour.corps.replace(/^Image : `[^`]+`\n+/m, "").trim()]);
    }
    blocs.push(["17 h 45", "WhatsApp, statut", `\`images/9x16/${nom}-1-${DEF ? "question" : "a-toi"}.png\``, champ(j.corps, "Statut WhatsApp")]);
    blocs.push(["19 h", "TikTok", `\`videos/${nom}.mp4\` (couverture \`videos/${nom}.jpg\`)`, t.corps]);
    blocs.push([heureFb(soir), DEF ? "Facebook, la définition" : "Facebook, la réponse", dossierFb(soir), soir.corps]);
    blocs.push(["20 h 30", "WhatsApp, statut du soir", `\`images/9x16/${nom}-${DEF ? 2 : 3}-reponse-soir.png\``,
      `${champ(j.corps, "Le soir").split("\n")[0]}\n${LA_FICHE} ${lienFiches}&fiche=${ids[cle]}&src=whatsapp-statut`]);
  } else if (DEF && k === 5) {
    const j = leg.find((s) => s.titre.startsWith("Jour 6 "));
    const [pub, soir] = fbs;
    blocs.push([heureFb(pub), "Facebook, quel est le mot ?", dossierFb(pub), pub.corps]);
    if (chaineJour) {
      const img = chaineJour.corps.match(/^Image : `([^`]+)`/m)[1];
      blocs.push(["11 h", "WhatsApp, chaîne", `\`${img}\``, chaineJour.corps.replace(/^Image : `[^`]+`\n+/m, "").trim()]);
    }
    blocs.push(["11 h", "WhatsApp, statut", "`images/9x16/j6-devine-1-questions.png`", pourStatut(publication(j.corps))]);
    blocs.push([heureFb(soir), "Facebook, les mots", dossierFb(soir), soir.corps]);
    blocs.push(["19 h", "WhatsApp, statut du soir", "`images/9x16/j6-devine-2-reponses-soir.png`",
      `${champ(j.corps, "Le soir").split("\n")[0]}\n${LES_REPONSES} ${lienFiches}&src=whatsapp-statut`]);
  } else if (DEF) {
    const [pub] = fbs;
    blocs.push([heureFb(pub), "Facebook, les 5 définitions", dossierFb(pub), pub.corps]);
  } else if (k === 5) {
    const [pub] = fbs;
    blocs.push([heureFb(pub), "Facebook, les 5 pièges", dossierFb(pub), pub.corps]);
  } else {
    const j = leg.find((s) => s.titre.startsWith("Jour 7 "));
    const [pub, soir] = fbs;
    blocs.push([heureFb(pub), "Facebook, le défi", dossierFb(pub), pub.corps]);
    if (chaineJour) {
      const img = chaineJour.corps.match(/^Image : `([^`]+)`/m)[1];
      blocs.push(["11 h", "WhatsApp, chaîne", `\`${img}\``, chaineJour.corps.replace(/^Image : `[^`]+`\n+/m, "").trim()]);
    }
    blocs.push(["11 h", "WhatsApp, statut", "`images/9x16/j7-defi-1-questions.png`", pourStatut(publication(j.corps))]);
    blocs.push([heureFb(soir), "Facebook, les réponses du défi", dossierFb(soir), soir.corps]);
    blocs.push(["19 h", "WhatsApp, statuts du soir", "`images/9x16/j7-defi-2-reponses-soir-a.png` puis `-b.png` (deux statuts, le texte sur le premier)",
      `${champ(j.corps, "Le soir").split("\n")[0]}\n${LES_REPONSES} ${lienFiches}&src=whatsapp-statut`]);
  }
  const ordre = (h) => { const m = h.match(/(\d+) h(?: (\d+))?/); return +m[1] * 60 + +(m[2] || 0); };
  blocs.sort((a, b) => ordre(a[0]) - ordre(b[0]));
  for (const b of blocs) {
    if (!b[3]) throw new Error(`texte manquant : ${JOURS[k]} ${b[0]} ${b[1]}`);
    for (const c of b[2].match(/`[^`]+`/g) || []) {
      const p = c.slice(1, -1).replace(/\/$/, "");
      if (!/-b\.png$/.test(p) && !existsSync(join(W, p))) throw new Error(`contenu absent : ${p}`);
    }
    md += bloc(...b) + "\n";
  }
}

writeFileSync(join(W, "TEXTES-A-PUBLIER.md"), md.trimEnd() + "\n");
console.log("TEXTES-A-PUBLIER.md écrit :", (md.match(/^### /gm) || []).length, "publications");
