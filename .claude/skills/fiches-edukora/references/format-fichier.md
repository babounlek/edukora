# Le fichier d'une matière

`backend/memos/donnees/<matiere>_<examen>.json`, lu par `memos.redaction` (commande `importer_memos <nom sans .json>`).

```
{
  "pays": "CM",
  "matiere": "MATHS",
  "_commentaire": "…",
  "epreuves": { "M2017": "Mathématiques BEPC 2017", … },
  "notions": [ { … une fiche … }, … ]
}
```

- `pays`, `matiere` : le code du pays et le code de la matière (`catalog.Subject.code` : `MATHS`, `PHYSIQUE`,
  `EDUCATION_CIVIQUE`, `GCE_PHYSICS`…). Toutes les fiches du fichier vont dans cette matière.
- `_commentaire` : ce qu'un relecteur doit savoir, en quelques phrases : combien de fiches, de quel type, rédigées par
  l'assistant et à relire par un enseignant ; le seuil de sessions et le nombre de sujets lus (« seuil : 3 sessions ;
  31 sujets de 1999 à 2026 ») ; ce qui a été écarté et pourquoi ; les fiches sans figure et pourquoi.
- `epreuves` : un alias court → le **titre exact** d'une épreuve (`catalog.Lesson.title`) de la matière. Un titre peut
  désigner deux sujets d'une même session (ils sont pris tous les deux). L'import lit sur ces épreuves les années, leur
  origine (officielle ou non) et les examens (cursus) : rien de cela ne s'écrit à la main.

## Une fiche

| Champ | Obligatoire | Ce qu'il devient |
|---|---|---|
| `terme` | oui | le titre de la fiche ; la clé de l'import dans la matière (unique, voir SKILL.md) |
| `definition` | oui | le corps : `**Quand ?**` puis `**La méthode**` en étapes numérotées (méthode), ou `**À retenir**` (notion) |
| `exemple` | méthode | première ligne `**Exemple (BEPC 2017)** : …` ; la règle, son application, la conclusion |
| `piege` | méthode | l'erreur elle-même, telle que l'élève la commet |
| `exercice` | méthode | « À toi » : `(BEPC 2018) …`, `(données du BEPC 2018) …` ou `(d'après le BEPC 2018) …` |
| `reponse` | méthode | cachée derrière « Voir la réponse » ; commence par une phrase ; la règle, l'application, la conclusion |
| `figure_exemple`, `figure_exercice` | si la notion se voit | `figures/<nom>.svg`, relatif au dossier `donnees/` ; l'import y met le SVG |
| `rubrique` | méthode | le rangement dans la matière (« Géométrie », « Calcul ») ; l'ensemble des rubriques du fichier est fixé dans le test |
| `theme` | non | le nom exact d'un thème existant (`catalog.Tag`) : la note gardée revient quand l'élève retravaille ce thème ; jamais créé par l'import |
| `epreuves` | oui | les alias des épreuves où une question demandait la notion ; une fiche sans épreuve retrouvée n'est pas créée |

Ce que l'import fait seul : la fiche naît `BROUILLON`, non relue ; ses `sessions` (année, origine, examens) et ses
examens viennent des épreuves citées ; son ordre suit celui du fichier ; `assurer_gratuites` rend gratuites, à chaque
examen, les 5 fiches les plus souvent tombées (sans jamais en retirer une). Rejoué, il ne crée pas de doublon ; il
réécrit le texte d'une fiche venue du fichier tant qu'elle n'est ni publiée ni retouchée dans l'administration, et
complète toujours ses examens et ses sessions.

## Le texte

Markdown réduit (`components/NoteTexte.tsx`) : `**gras**`, `*italique*`, listes `-` et `1.`, un saut de ligne par
ligne (pas besoin de ligne vide, sauf entre deux paragraphes), formules KaTeX entre `$…$` et `$$…$$` (un bloc `$$` sur
ses propres lignes). Pas de tableau, de lien ni d'image. Dans le JSON, l'antislash se double (`\\dfrac`) et le saut de
ligne s'écrit `\n`.

## Une fiche complète (maths BEPC, revue le 29/11/2026)

```json
{
  "terme": "Comment trouver la mesure d'un angle dans un triangle rectangle ?",
  "theme": "trigonométrie",
  "definition": "**Quand ?** Le triangle est rectangle et on connaît deux de ses côtés.\n\n**La méthode**\n1. Nommer les côtés par rapport à l'angle cherché : opposé, adjacent, hypoténuse.\n2. Choisir le rapport qui utilise les deux côtés connus : cos = adjacent / hypoténuse ; sin = opposé / hypoténuse ; tan = opposé / adjacent.\n3. Calculer ce rapport.\n4. Trouver l'angle avec la table ou la calculatrice (en degrés), puis arrondir comme demandé.",
  "exemple": "**Exemple (BEPC 2017)** : $ABC$ rectangle en A, $AB=8$ cm et $AC=6$ cm. L'hypoténuse a été calculée avant, avec Pythagore : $BC=10$ cm. Angle en B ?\nPar rapport à l'angle en B, $AB$ est le côté adjacent et $BC$ l'hypoténuse : on prend le cosinus.\n$$\n\\cos\\widehat{B}=\\dfrac{\\text{côté adjacent}}{\\text{hypoténuse}}\n$$\n$$\n\\cos\\widehat{ABC}=\\dfrac{AB}{BC}=\\dfrac{8}{10}=0{,}8\n$$\nÀ la calculatrice ($\\cos^{-1}$, en degrés) : $\\widehat{ABC}\\approx37^\\circ$.",
  "epreuves": [
    "M2001",
    "M2005",
    "M2012",
    "M2013",
    "M2017",
    "M2018",
    "M2020",
    "M2022",
    "M2023",
    "M2024",
    "M2025"
  ],
  "piege": "Le côté adjacent dépend de l'angle choisi, et l'hypoténuse n'est jamais « l'adjacent ».",
  "exercice": "(données du BEPC 2018) $ABC$ rectangle en A, $AB=4$ et $AC=12$. Calculer l'angle en C à l'entier le plus proche.",
  "rubrique": "Géométrie",
  "reponse": "Par rapport à l'angle en C, $AB$ est le côté opposé et $AC$ le côté adjacent. On connaît ces deux côtés : on prend la tangente.\n$$\n\\tan\\widehat{C}=\\dfrac{\\text{côté opposé}}{\\text{côté adjacent}}\n$$\n$$\n\\tan\\widehat{C}=\\dfrac{AB}{AC}=\\dfrac{4}{12}=\\dfrac13\n$$\nÀ la calculatrice ($\\tan^{-1}$, en degrés) : $\\widehat{C}\\approx18{,}4^\\circ$, donc $\\widehat{C}\\approx18^\\circ$.",
  "figure_exemple": "figures/maths-bepc-angle-exemple.svg",
  "figure_exercice": "figures/maths-bepc-angle-exercice.svg"
}
```

Ce qu'elle montre : le titre est la question de l'élève ; **Quand ?** dit la situation ; la méthode tient en 4 étapes ;
l'exemple cite son sujet, dit d'où vient la donnée calculée avant, nomme les côtés, écrit la formule puis l'applique ;
le piège dit l'erreur ; l'exercice dit sa provenance ; la réponse commence par une phrase et suit le même ordre que
l'exemple ; les deux figures sont nommées ; les épreuves citées sont celles où une question demandait un angle.
