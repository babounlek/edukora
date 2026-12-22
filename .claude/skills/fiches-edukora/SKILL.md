---
name: fiches-edukora
description: "Rédige, complète ou corrige les Fiches EduKora (fiches de méthode et notions à retenir du site, fichiers backend/memos/donnees/*.json) pour tout examen (BEPC, Probatoire, BAC, GCE en anglais) et toute matière : choix des notions sur les sujets officiels, rédaction (la règle écrite avant d'être appliquée, le piège, l'exercice et sa réponse), figures dessinées par un générateur, contrôles (formules, calculs, tests), import en brouillon, dossier pour l'enseignant, mise en ligne et correction d'une fiche déjà publiée. À utiliser dès que l'utilisateur parle de fiches, de fiches de révision ou de méthode, de « Fiches EduKora », de compléter une matière en fiches, d'ajouter des formules ou des figures à des fiches, ou de corriger une fiche, même sans dire « Fiches EduKora ». Différent de publications-fiches-edukora (les réseaux sociaux) et de correction-experte (les corrigés d'épreuves)."
---

# Rédiger les Fiches EduKora

Une Fiche EduKora est une page courte du site (`/fiches-edukora`) : une notion ou une situation d'examen, dite pour un
élève qui révise seul. L'élève la lit sur son téléphone, l'imprime, la garde dans ses notes (elle entre alors dans sa
révision espacée), et les cinq gratuites de chaque examen partent sur les réseaux sociaux (compétence
`publications-fiches-edukora`). Une erreur s'y voit donc partout et longtemps.

Ton travail : choisir les notions sur les sujets officiels, les rédiger au niveau d'exigence ci-dessous, dessiner leurs
figures, tout contrôler, les importer en brouillon et préparer la relecture de l'enseignant. **Rien ne se publie sans
la relecture d'un enseignant de la matière et l'accord de l'utilisateur.**

## Où sont les choses

- `backend/memos/donnees/<matiere>_<examen>.json` (dans git) : une matière d'un examen par fichier
  (`maths_bepc_methodes.json`, `physique_probatoire_d_ti.json`, `gce_physics_o_level.json`…). Format, champs et exemple
  complet : `references/format-fichier.md`, **à lire avant d'écrire**.
- `backend/memos/donnees/figures/*.svg` : les figures, nommées par le JSON ; elles sortent d'un générateur,
  `scripts/fiches/figures-<matiere>-<examen>.mjs`, qui importe ses outils de `scripts/fiches/figures-commun.mjs`.
- `backend/memos/` : le modèle `Memo` (`models.py`, dont `valider_figure`), l'import (`redaction.py`, commande
  `importer_memos`), les gratuites (`gratuites.py`), l'extraction des définitions déjà rédigées dans les corrigés
  (`extraction.py`, commande `generer_memos`, pour l'éducation civique), les tests (`tests.py`).
- Le site : `frontend/src/components/fiches/BlocsFiche.tsx` (la fiche), `FichesImprimees.tsx` (l'impression),
  `components/NoteTexte.tsx` (le rendu du texte).
- `docs-relecture/fiches-<matiere>/` (hors git) : ce qu'on envoie à l'enseignant.
- Mise en ligne et correction d'une fiche publiée : `references/en-ligne.md`.

## Les deux formes de fiche

- **Méthode** (maths, sciences, langues, la plupart des matières) : le titre est la question que l'élève se pose devant
  un exercice (« Comment calculer une longueur avec Thalès ? », « Past perfect : comment montrer qu'une action est
  antérieure à une autre ? »). Le corps dit **Quand ?** (la situation qui la déclenche), puis **La méthode** en étapes
  numérotées ; suivent un exemple, le piège, un exercice « À toi » et sa réponse. Une fiche = une situation.
- **Notion à retenir** (éducation civique, histoire, philosophie…) : le titre nomme la notion ou la question de cours ;
  le corps commence par `**À retenir**` (au GCE `**Remember**`) ou donne la définition, avec les mots clés en gras, et
  souvent « La méthode » pour répondre à la question d'examen.
- **Définition tirée des corrigés** (éducation civique du BEPC, `generer_memos`) : le terme et la définition viennent
  des corrigés ; l'**exemple** qui applique la définition (« … : c'est un scrutin, car les électeurs désignent… ») et sa
  **figure** s'écrivent dans `backend/memos/donnees/corrections_extraites.json` (clés `exemple` et `figure_exemple` de la
  retouche du terme). L'extraction les reprend pour une fiche non publiée ; une fiche publiée se corrige en ligne par
  script (`references/en-ligne.md`).

Au GCE, tout est en anglais : **When?**, **Method**, **Example** (GCE 2015, Paper 2), « EduKora sheets ». Pour une
langue vivante, les explications sont en français, les exemples dans la langue.

## Ce qu'une fiche doit montrer (exigences de l'utilisateur, 29/11/2026), dans toutes les matières

L'utilisateur a jugé « pas très explicite » une réponse réduite à son calcul, puis demandé : « toujours rappeler les
formules », « il faut illustrer par des figures pour que l'enfant comprenne bien », partout (site, impression, images,
vidéos), et **le même niveau d'exigence pour toutes les matières**, GCE compris.

1. **La règle avant son application**, dans l'exemple **et** dans la réponse : nommer les éléments, écrire la règle
   générale (formule, loi, règle de grammaire, définition, étapes de la méthode), l'appliquer aux données, conclure
   (unité, phrase finale). Une réponse réduite au résultat n'est pas assez explicite. Une donnée « à calculer
   d'abord » se dit en clair (« l'hypoténuse a été calculée avant, avec Pythagore : BC = 10 cm »). Une réponse commence
   par une phrase (« La règle : … », « La formule : … »), jamais par une formule centrée.
2. **Une illustration dès que la notion se voit** : `figure_exemple` et `figure_exercice` (voir « Les figures »).
   Quand rien ne se voit (un calcul littéral, le sens d'un mot), pas de figure, et la décision s'écrit dans le
   `_commentaire` du fichier (« Sans figure : les 10 fiches de calcul, rien à montrer »). Une figure qui donnerait la
   réponse de l'exercice (la droite à tracer, la plus haute barre, les signes de parallèles à prouver) ne se met qu'à
   l'exemple.

| Matières | La règle, écrite avant d'être appliquée | L'illustration |
|---|---|---|
| Maths (BEPC, Probatoire, BAC, GCE Mathematics, Additional, Further, Pure Maths) | la formule ou le théorème, avec le nom des éléments (`\cos\widehat{B}=\dfrac{\text{côté adjacent}}{\text{hypoténuse}}`, `V=\dfrac{B\times h}{3}`, `a=\dfrac{y_B-y_A}{x_B-x_A}`, les rapports de Thalès) | figure à l'échelle : triangle et ses côtés, configuration, solide et sa hauteur, repère et ses points, courbe, arbre de probabilités, tableau de valeurs, diagramme |
| Physique, chimie, PCT, GCE Physics et Chemistry | la loi ou la relation, chaque grandeur nommée avec son unité (U = R × I, n = m / M, équation-bilan équilibrée), puis les valeurs avec leurs unités | schéma : circuit, montage, rayon lumineux, forces, dosage ; courbe |
| SVT, biologie, géologie | la définition ou le mécanisme, nommé avant d'être appliqué (règle de dominance, étapes d'un processus) | schéma annoté (cellule, organe, cycle), échiquier de croisement, arbre généalogique, coupe géologique |
| Informatique, ICT, programmation | la règle, la syntaxe ou la structure (méthode de conversion binaire, structure d'une boucle, formule de tableur) | schéma (réseau, arbre, table, organigramme), tableau de trace d'exécution |
| Français, littérature, philosophie | la règle (accord, figure de style) ou les étapes de la méthode (amorce, problématique, annonce du plan), puis l'exemple où l'on repère ce qui les applique | schéma du plan, de la phrase analysée, tableau de repérage |
| Anglais, allemand, espagnol, GCE English et French | la règle de grammaire ou la structure (sujet + have/has + participe passé), puis l'exemple où la partie qui l'applique est repérée | tableau de conjugaison ou de déclinaison, structure de phrase |
| Histoire, géographie, éducation civique, GCE History, Geography, Citizenship | la définition, l'acteur, la date, la cause et la conséquence ; en éducation civique l'article ou l'institution qui fonde la réponse | carte, frise chronologique, organigramme des institutions, graphique (population, climat) |
| EPS, dessin, autres | la règle, le critère ou le barème | schéma du terrain, du geste, de la figure à reproduire |

## Les autres règles de la série

Décidées avec l'utilisateur (fiches de méthode, 25/11/2026) ; le site et les publications en dépendent.

- **Seules les sessions officielles font foi.** Une épreuve n'est citée dans `epreuves` que si **une question de
  l'épreuve demandait cette méthode ou cette notion** (lue question par question), pas si le thème y apparaît. Ni
  examen blanc, ni épreuve zéro. Seuil : au moins 3 sessions officielles (écris le seuil et le décompte dans le
  `_commentaire`) ; en dessous, la fiche attend l'avis de l'utilisateur.
- **Choisir les situations les plus fréquentes** de l'examen : ce sont elles qui deviennent gratuites
  (`assurer_gratuites` en rend 5 par examen, les plus souvent tombées, à l'import).
- **L'exemple vient d'un sujet réel** et le dit : première ligne `**Exemple (BEPC 2017)** : …` (le moteur des
  publications en tire le titre et l'origine). L'exercice commence par sa provenance entre parenthèses : `(BEPC 2018)`
  si l'énoncé est celui du sujet, `(données du BEPC 2018)` ou `(d'après le BEPC 2018)` si tu l'as adapté. Ne cite une
  année que si tu as lu le sujet.
- **Le piège dit l'erreur elle-même**, telle que l'élève la commet (« Additionner les carrés alors qu'on cherche un
  côté de l'angle droit »), jamais une consigne négative : sous le titre « Le piège », « Ne pas signer de son vrai
  nom » s'est lu comme l'erreur à faire (corrigé le 28/11/2026).
- **Le titre est unique dans la matière**, tous examens confondus : l'import fusionne deux fiches de même titre (elles
  partagent alors leurs examens). Fusionne exprès quand c'est la même notion (« Tontine », BEPC et Probatoire), jamais
  par accident (l'anglais du BEPC et celui du Probatoire ont des titres distincts).
- **Une fiche tient dans une note** : définition + exemple + piège ≤ 2 000 caractères (le test le vérifie). Le texte de
  l'exemple reste court : sur les images des réseaux sociaux, un exemple long devient illisible.
- **Le texte s'affiche avec un Markdown réduit** : gras, italique, listes, un saut de ligne par ligne, formules entre `$`
  et `$$`. Ni tableau, ni lien, ni image : un tableau devient une figure.
- **Écris pour un élève** de 3e (BEPC), de Première (Probatoire), de Terminale (BAC) ou de Form 5 (GCE) : phrases
  courtes, mots du programme, un mot technique expliqué la première fois. Pas de tournure de remplissage.

## Les figures

Une figure est un SVG autonome (`figure_exemple`, `figure_exercice`), montré en image sur le site, à l'impression, et
dans les images et vidéos des publications (le moteur les place seul : celle de l'exercice sur « À toi », celle de
l'exemple avec le piège). Le site refuse une figure qui contient un script, un lien, une image ou une ressource
extérieure (`memos.models.valider_figure`).

- **Toujours par un générateur**, à partir des données de la fiche (à l'échelle quand il y a des mesures), jamais à
  main levée ni avec une image trouvée ailleurs. Une matière = `scripts/fiches/figures-<matiere>-<examen>.mjs`, sur le
  modèle de `figures-maths-bepc.mjs`. Il importe `figures-commun.mjs` : cadrage, textes écartés des traits, cotes,
  angles, triangle rectangle, Thalès et sa réciproque, cercle et angles, pyramide et pyramide réduite, rectangle,
  repère gradué (points, segments, vecteurs, droites, cercles, courbes coupées aux asymptotes par `branches`),
  cercle trigonométrique (points, projections, arc des solutions), tableau de variation, tableau de valeurs, diagramme
  en bâtons, histogramme, diagramme circulaire, schéma en blocs (chaîne, chaînes comparées, catégories sans flèche),
  cycle, échiquier de croisement (tableau à cases surlignées), frise, hachures, phrase analysée (`phraseAnnotee` :
  la partie qui applique la règle soulignée et nommée, un mot barré et corrigé), champ lexical (`etoile`), cône et
  son triangle rayon / hauteur / génératrice (`cone`), urne de boules avec un groupe inconnu (`urne`), « machines »
  d'opérations pour une composée ou une réciproque (`machines`, voir `figures-maths-gce-o-level.mjs`) ; pour les
  langues, voir `figures-francais-bepc.mjs`, pile électrochimique et bécher (`pile`, `becher`), légende reliée par un
  trait (`renvoi`). Ajoute au module commun ce qui manque
  plutôt que de le copier ; exemples les plus complets : `figures-maths-probatoire-d.mjs` (courbes, géométrie),
  `figures-svt-bepc.mjs` (caryotype, coupes annotées, cycles, courbes d'expérience),
  `figures-chimie-probatoire-cde.mjs` (molécules numérotées, montage de dosage, verrerie, échelle des potentiels) et
  `figures-physique-probatoire-d-ti.mjs` (lentille et construction d'image calculée par la relation de conjugaison,
  œil, lunette, microscope, réfraction, circuit série, forces sur un plan incliné, champs, courbes).
  Une figure d'exercice ne montre que les données (objet, foyers, valeurs, « ? »), jamais la construction ni l'image.
  Sur un axe, préfère des unités qui donnent des graduations entières (ms plutôt que 0,025 s).
  Pour des formules dans un dessin, écris les indices en Unicode (CH₃, Cu²⁺, e⁻) : le SVG n'a pas KaTeX.
- **Une figure reste à peu près aussi haute que large** : une chaîne de quatre blocs sur une ligne devient illisible
  dans les vidéos 9:16 (vu le 29/11/2026, asepsie) ; passe-la en 2 × 2 (`parLigne: 2`).
- **Un calcul long se coupe en lignes** dans l'exemple et la réponse, une égalité par ligne en répétant le membre de
  gauche (`$Me=50+10\times\dfrac{40-36}{60-36}$` puis `$Me=50+10\times\dfrac{4}{24}\approx51{,}67$`) : sur les
  images 4:5, KaTeX renvoie sinon « < 0 » ou « ≈ 51,67 » seuls à la ligne.
- **Les mêmes conventions partout** : traits sombres sur fond blanc ; noms de points en italique à serif, longueurs et
  textes en sans-serif ; l'inconnue en « ? » ; chaque élément nommé dans sa couleur quand la fiche le nomme
  (hypoténuse en vert, adjacent en orange, opposé en bleu) ; une légende courte sous la figure si elle aide. Au GCE,
  les libellés sont en anglais.
- **Regarde chaque figure** : `node scripts/fiches/figures-<…>.mjs --apercu <fichier.html>`, photographié avec
  Playwright (Python de `video-facebook/.venv`), puis l'image lue avec l'outil Read. Un libellé qui chevauche un trait,
  une graduation ou un autre libellé se corrige dans le générateur (position de l'étiquette, `a` le long du segment).
  Relance le générateur après chaque changement du module commun : les figures déjà faites ne doivent pas changer
  (`git status` sur le dossier `figures/`).
- Le JSON nomme les figures (`"figure_exemple": "figures/maths-bepc-angle-exemple.svg"`) ; l'import met le dessin
  lui-même en base.

## Déroulé pour une matière (ou pour compléter une matière)

### 1. Faire le point

Lis le fichier existant s'il y en a un, son `_commentaire`, et ce que la mémoire du projet dit de la matière. Compte
les fiches par examen sur le site (`/memos/fiches/?cursus=<id>&matiere=<id>`). Demande-toi ce qui manque : une
situation fréquente sans fiche, une fiche sans règle rappelée, sans figure alors que la notion se voit.

### 2. Lire les sujets officiels

Dans la base locale (Docker doit tourner ; lecture seule, par `manage.py shell` dans le conteneur backend) : les
épreuves `Lesson` de la matière et de l'examen, d'origine `OFFICIEL`, leurs questions et leurs corrigés. Les « Rappels
de méthode » des corrigés sont la matière première d'une méthode, à réécrire, jamais à copier. Fais le relevé
situation par situation, avec les sessions qui la demandent ; garde les plus fréquentes (seuil : 3 sessions).

### 3. Rédiger

Pour chaque fiche, dans cet ordre : le titre, **Quand ?**, **La méthode** (étapes numérotées, chacune une action),
l'exemple (règle, application, conclusion), le piège, l'exercice « À toi » (proche de l'exemple, d'un autre sujet si
possible), la réponse (règle, application, conclusion), la rubrique (l'ensemble de la matière, voir le test), le
`theme` (le nom exact d'un thème `catalog.Tag` existant ; il n'est jamais créé), les épreuves. Puis les figures.

### 4. Contrôler

- **Refais chaque calcul** de l'exemple et de la réponse, à la main ou avec un script ; vérifie les unités et les
  arrondis demandés. Une réponse fausse dans une fiche publiée est la pire erreur possible.
- **Fais rendre chaque formule par KaTeX** (`frontend/node_modules/katex`, `throwOnError: true`) : aucune erreur.
- Le JSON se relit, les titres sont uniques, chaque figure nommée existe.
- Ajoute le fichier (et l'ensemble de ses rubriques) à `test_the_shipped_method_cards_are_complete_and_fit_in_a_note`
  dans `backend/memos/tests.py`, puis lance les tests `memos` dans le conteneur backend (`docker cp` du code, du JSON
  et des figures d'abord : l'image n'a pas le code monté ; `MSYS_NO_PATHCONV=1` sous Git Bash).
- `importer_memos <fichier> --dry-run`, puis l'import : les fiches naissent BROUILLON (le dev les montre, marquées « À
  relire »). Regarde-les sur le site local (`frontend-dev`), sur téléphone, avec leurs figures et « Voir la réponse »,
  et la page imprimée.

### 5. Préparer la relecture

Dans `docs-relecture/fiches-<matiere>/` : un document lisible par l'enseignant (les fiches telles qu'elles
s'afficheront, figures comprises) et la liste des **points à trancher** : une étape que la méthode ne donne pas mais
que la réponse utilise, un exemple dont l'année est à vérifier, une notion hors programme, un seuil discutable, une
figure qui manque ou ne correspond pas aux données. Dis que ce sont tes jugements, à confirmer.

### 6. Rendre compte

Les fiches faites (combien, par examen, par rubrique), les gratuites désignées, les figures et les fiches sans figure
avec la raison, les points pour l'enseignant, ce qui est en local, committé ou en ligne. Rien n'est publié sans
l'enseignant et l'utilisateur ; la mise en ligne suit `references/en-ligne.md`.

## Corriger une fiche existante

Une correction se fait **dans le fichier source, puis dans la base** (locale, et en ligne si la fiche y est), jamais
seulement dans une image ou dans l'administration : sinon le prochain import ou la prochaine semaine de publications
la reperd. L'import ne réécrit jamais une fiche publiée ni retouchée dans l'administration : en ligne, on écrit par un
script (`references/en-ligne.md`). Une correction qui vaut pour toute une matière (une règle jamais rappelée, des
figures manquantes) se fait pour tout le fichier, pas fiche par fiche. Si une semaine de publications utilise la fiche,
refais la semaine (compétence `publications-fiches-edukora`, « Corriger une fiche »).

## Pièges connus

- `save()` sur un objet lu avant une mise à jour réécrit tous ses champs (14 gratuites perdues le 27/11/2026) : écris
  par `Memo.objects.filter(pk=…).update(…)` et contrôle avec des requêtes neuves après la dernière écriture.
- Une fiche publiée sans la case « relu par un enseignant » repasse en brouillon (`Memo.save`). Ne coche cette case que
  sur l'ordre explicite de l'utilisateur, et dis dans ton compte rendu si aucun enseignant n'a relu.
- Les ids des fiches diffèrent entre la base locale et la production : retrouve une fiche par sa matière et son titre.
- Sous Git Bash, un heredoc ou une chaîne entre guillemets mange les antislashs (`\dfrac` devient `dfrac`, `\t` une
  tabulation) : écris tout texte à formules avec l'outil Write ou Edit, jamais par `cat <<EOF`.
- Un `?src=` ou un lien n'a rien à faire dans une fiche : le texte n'en affiche pas.
