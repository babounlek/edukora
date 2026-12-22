---
name: publications-fiches-edukora
description: "Prépare une semaine de publications pour les réseaux sociaux d'EduKora (Facebook, Instagram, statuts et chaîne WhatsApp, TikTok) à partir des Fiches EduKora gratuites du site, pour tout examen (BEPC, Probatoire, BAC, GCE en anglais) et toute matière : images 4:5 et 9:16, une vidéo par fiche, légendes, PDF pour l'enseignant, lignes du planning dans docs-relecture/publications/semaines/. Ne publie jamais rien. À utiliser dès que l'utilisateur parle de contenu pour ses pages ou plateformes, de posts, carrousels, statuts, vidéos TikTok ou reels, de « la semaine suivante », de « prépare la semaine des maths du Probatoire », du planning de publication ou de la réserve de fiches gratuites, même sans dire « réseaux sociaux ». Aussi pour regénérer une semaine après une correction de l'enseignant, mettre une fiche aux exigences de la série (formules rappelées, figures) ou vérifier une semaine avant de la publier."
---

# Publications des Fiches EduKora

Une semaine de publications = une matière d'un examen, 5 fiches gratuites, 7 jours. Le format a été éprouvé sur les
quatre premières semaines du BEPC (maths, PCT, informatique, éducation civique) ; le moteur commun les refait au pixel
près. Ton travail : choisir la semaine, lancer le moteur, regarder les images, écrire les légendes et les points pour
l'enseignant. Le moteur s'occupe de tout ce qui doit être exact (textes des fiches, années, liens, dates).

**Rien ne se publie depuis cette compétence.** Le site ne montre une fiche qu'après la case « relu par un enseignant »,
et les images reprennent les fiches telles quelles : une erreur dans une image partagée ne se corrige plus. Chaque
semaine part donc avec le statut « À relire » et un PDF pour l'enseignant de la matière.

## Où sont les choses

- `docs-relecture/publications/` (hors git) : `LISEZMOI.md` pour l'utilisateur, `planning.csv` (toutes les
  publications et leur statut), `reserve.csv` (les fiches gratuites en ligne et la semaine de chacune), `semaines/`.
- `docs-relecture/publications/semaines/AAAA-MM-JJ_examen_matiere/` : une semaine. Date = son lundi. Exemples :
  `2026-12-28_probatoire-d_maths`, `2027-01-11_probatoire-cde_chimie`, `2027-02-08_probatoire_education-civique`.
- `scripts/publications/` (dans git) : le moteur. `construire.mjs`, `photographier.py`, `filmer.py`, `reserve.mjs`,
  `chaine.mjs` (chaîne WhatsApp), `facebook.mjs` (page Facebook, prête à programmer), `planning-facebook-chaine.mjs`.
- Les anciens dossiers `pilote-*` sont l'avant-migration : ne pas s'en servir comme source, ne pas y écrire.

Commandes, depuis `D:\edukora` (Python : celui de `video-facebook`, il a Playwright et ffmpeg) :

```
node scripts/publications/reserve.mjs docs-relecture/publications
node scripts/publications/planning-facebook-chaine.mjs docs-relecture/publications
node scripts/publications/facebook.mjs docs-relecture/publications/semaines/<semaine>
node scripts/publications/textes-a-publier.mjs docs-relecture/publications/semaines/<semaine>
node scripts/publications/construire.mjs docs-relecture/publications/semaines/<semaine>          [--actualiser | --verifier]
video-facebook/.venv/Scripts/python.exe scripts/publications/photographier.py docs-relecture/publications/semaines/<semaine>
video-facebook/.venv/Scripts/python.exe scripts/publications/filmer.py docs-relecture/publications/semaines/<semaine> [j1-cle …]
node scripts/fiches/figures-maths-bepc.mjs [--apercu <fichier.html>]          (figures des fiches de maths du BEPC)
```

`filmer.py` fait les vidéos TikTok (une par fiche, 9:16, de 35 à 55 s selon la longueur des textes, 75 à 90 s avec
une voix) : environ 20 s de rendu par vidéo (plus d'une minute avec la voix, ou quand d'autres semaines tournent en
même temps) ; lance-le en arrière-plan.

Plusieurs semaines préparées en même temps (par plusieurs agents) : chacune lance `construire.mjs … --sans-planning`,
et une seule personne ajoute ensuite les lignes en relançant `construire.mjs` semaine par semaine, sans l'option.

Sous Git Bash, préfixer Python de `PYTHONUTF8=1` (sinon les accents de la sortie font planter l'affichage).

## Les règles de la série

Elles ont été décidées avec l'utilisateur ; le moteur applique celles qui touchent aux images.

- « Fiches EduKora » sur chaque image et en tête de chaque légende ; numéros de 1 à 5 dans la semaine (ce n'est pas
  un numéro du site).
- **Jamais de total de fiches** dans une invitation (« 33 fiches »…) : il change. On dit « certaines gratuites, les
  autres avec l'abonnement ».
- Seules les sessions **officielles** sont annoncées : un examen blanc n'est pas le BEPC.
- Uniquement des fiches **gratuites en ligne**, lues sur le site au moment de construire. Les publier, c'est donner ce
  que le site donne déjà ; une fiche payante sur Facebook serait un cadeau que l'abonné paie. Publier une partie d'une
  fiche payante est une décision de l'utilisateur, pas la tienne.
- Le soir, la réponse est **une publication à part sur la page Facebook**, programmée comme celle du jour (Facebook ne
  programme pas les commentaires ; décision de l'utilisateur, 29/11/2026) ; en story sur Instagram, en statut sur
  WhatsApp. La chaîne WhatsApp n'a pas de soir : un seul message par jour (voir plus bas). Chaque publication Facebook
  a son texte **et** un lien vers le site (demande de
  l'utilisateur). Le texte du soir de `legendes.md` doit donc se lire seul : jamais « en commentaire », « ci-dessus ».
- TikTok : une vidéo par fiche, du lundi au vendredi. Elle montre la question, la méthode (ou « À retenir », avec ses
  formules : sans elle, la vidéo interroge sans rien apprendre), le piège, « À toi » avec un compte à rebours de
  5 secondes, la réponse, puis renvoie à la fiche complète sur le site. Le logo et « edukora.africa » restent au pied
  de chaque scène (demande de l'utilisateur : le nom de domaine doit se voir tout au long de la vidéo). **La voix**
  (demande de l'utilisateur, 02/12/2026, pour la semaine du 30/11) : un `voix-tiktok.json` dans la semaine donne le
  texte lu à chaque scène, écrit à la main, formules comprises, comme elles se disent (« A C au carré égale A B au carré
  plus B C au carré », « i grec de B », « 2,4 ») : une voix de synthèse lirait mal les symboles. Il reprend le texte de
  l'écran et de la fiche, rien de plus, au tutoiement ; « À toi » finit par « Tu as cinq secondes. ». `filmer.py` le
  lit (edge-tts, `fr-FR-VivienneMultilingualNeural` à +8 %, la voix de la vidéo de présentation publiée) et allonge
  chaque scène à sa voix. Une semaine sans ce fichier reste muette ; demander à l'utilisateur avant de l'ajouter
  ailleurs. Musique : pas ajoutée par nous ; un son de la bibliothèque TikTok se choisit en publiant, volume bas.

## Ce qu'une fiche doit montrer (exigences de l'utilisateur, 29/11/2026), dans toutes les matières

En relisant la première semaine (maths BEPC), l'utilisateur a jugé une réponse « pas très explicite », puis demandé :
« toujours rappeler les formules », « il faut illustrer par des figures pour que l'enfant comprenne bien », sur le site
comme dans les publications (« partout »), et **le même niveau d'exigence pour toutes les matières**, GCE compris. Avant
de construire une semaine, lis chaque fiche avec ces deux exigences :

1. **La règle avant son application**, dans l'exemple **et** dans la réponse : nommer les éléments, écrire la règle
   générale (formule, loi, règle de grammaire, définition, étapes de la méthode), l'appliquer aux données, conclure
   (unité, phrase finale). Une réponse réduite au résultat (« tan C = 4/12 = 1/3, donc C ≈ 18° ») n'est pas assez
   explicite. Une donnée « à calculer d'abord » se dit en clair (« l'hypoténuse a été calculée avant, avec Pythagore :
   BC = 10 cm »). Une réponse commence par une phrase, pas par une formule centrée : sinon, dans le défi du dimanche, le
   numéro reste seul à gauche.
2. **Une illustration dès que la notion se voit.** Une fiche a deux figures facultatives, `figure_exemple` et
   `figure_exercice` (un SVG autonome, champs du modèle `memos.Memo` depuis la migration `memos 0003`), pour toutes les
   matières. Quand rien ne se voit (le sens d'un mot de vocabulaire, une date isolée), pas de figure, mais dis-le dans le
   LISEZMOI de la semaine (« fiche 3 : pas de figure, rien à montrer ») : l'absence est une décision, pas un oubli.

Ce que « la règle » et « l'illustration » veulent dire selon la matière :

| Matières | La règle, écrite avant d'être appliquée | L'illustration |
|---|---|---|
| Maths (BEPC, Probatoire, BAC, GCE Mathematics, Additional, Further, Pure Maths) | la formule ou le théorème, avec le nom des éléments (`\cos\widehat{B}=\dfrac{\text{côté adjacent}}{\text{hypoténuse}}`, `V=\dfrac{B\times h}{3}`, `a=\dfrac{y_B-y_A}{x_B-x_A}`, les rapports de Thalès) | figure à l'échelle : triangle et ses côtés, configuration, solide et sa hauteur, repère et ses points, courbe, arbre de probabilités, diagramme |
| Physique, chimie, PCT, GCE Physics et Chemistry | la loi ou la relation, chaque grandeur nommée avec son unité (U = R × I, n = m / M, équation-bilan équilibrée), puis les valeurs avec leurs unités | schéma : circuit, montage, rayon lumineux, forces, dosage ; courbe |
| SVT, biologie, géologie | la définition ou le mécanisme, nommé avant d'être appliqué (règle de dominance, étapes d'un processus) | schéma annoté (cellule, organe, cycle), échiquier de croisement, arbre généalogique, coupe géologique |
| Informatique, ICT, programmation | la règle, la syntaxe ou la structure (méthode de conversion binaire, structure d'une boucle, formule de tableur) | schéma (réseau, arbre, table, organigramme), tableau de trace d'exécution |
| Français, littérature, philosophie | la règle (accord, figure de style) ou les étapes de la méthode (amorce, problématique, annonce du plan), puis l'exemple où l'on repère ce qui les applique | schéma du plan, de la phrase analysée, tableau de repérage |
| Anglais, allemand, espagnol, GCE English et French | la règle de grammaire ou la structure (sujet + have/has + participe passé), puis l'exemple où la partie qui l'applique est repérée | tableau de conjugaison ou de déclinaison, structure de phrase |
| Histoire, géographie, éducation civique, GCE History, Geography, Citizenship | la définition, l'acteur, la date, la cause et la conséquence ; en éducation civique l'article ou l'institution qui fonde la réponse | carte, frise chronologique, organigramme des institutions, graphique (population, climat) |
| EPS, dessin, autres | la règle, le critère ou le barème | schéma du terrain, du geste, de la figure à reproduire |

Le moteur place les figures seul, dans toutes les matières :
- la figure de l'**exercice** en grand sur « À toi » (4:5, 9:16, vidéo), en plus petit sur la réponse 9:16 ;
- la figure de l'**exemple** en grand avec **le piège** (4:5, 9:16, vidéo, pièges du samedi), qu'elle illustre
  (l'hypoténuse à repérer, le côté adjacent, AM et AB, la hauteur h). Pas sur l'image de l'exemple : déjà pleine de
  texte, elle n'y serait lisible qu'en tout petit ;
- aucune sur la réponse 4:5 ni dans le défi du dimanche (trop pleins).
- format `definition` : l'exemple (qui applique la définition) s'affiche sous la définition le soir (4:5 et 9:16) et
  dans une scène de la vidéo ; la figure en grand dans cette scène et le dimanche, sous la définition. Le texte du soir
  des légendes reprend la définition puis « Exemple : … ».

Une fiche qui ne remplit pas ces exigences **se corrige sur la fiche** (voir « Corriger une fiche »), jamais dans les
images seules. Une semaine dont une fiche manque encore à l'une des deux exigences ne part pas : écris-le en tête du
LISEZMOI de la semaine, sous « À corriger avant publication », et dis-le dans ton compte rendu.

**Les figures se dessinent par un générateur**, à partir des données de la fiche (à l'échelle quand il y a des
mesures), jamais à main levée ni avec une image trouvée ailleurs. Pour les maths du BEPC,
`scripts/fiches/figures-maths-bepc.mjs` écrit `backend/memos/donnees/figures/*.svg`, et le JSON de la matière les
nomme (`"figure_exemple": "figures/maths-bepc-angle-exemple.svg"`). Pour une autre matière, écris
`scripts/fiches/figures-<matiere>-<examen>.mjs`, qui importe les outils de `scripts/fiches/figures-commun.mjs`
(cadrage, textes écartés des traits, cotes, angles, triangle rectangle, Thalès et sa réciproque, cercle et angles,
pyramide et pyramide réduite, rectangle, repère gradué avec points, segments, vecteurs, droites, cercles et courbes,
cercle trigonométrique, tableau de variation, tableau de valeurs, diagramme en bâtons, histogramme, diagramme
circulaire, schéma en blocs, cycle, échiquier de croisement, frise, phrase analysée, champ lexical) ; ajoute-y ce
qui manque plutôt que de copier. Un calcul qui se coupe mal sur une
image (« < 0 » ou « ≈ 51,67 » seul à la ligne) se coupe en lignes **dans la fiche**, une égalité par ligne. Une figure qui donnerait la
réponse de l'exercice (la droite à tracer, la plus haute barre) ne se met qu'à l'exemple. Les mêmes règles partout : traits sombres sur fond
blanc, textes lisibles (en grand dans les images), l'inconnue en « ? », chaque élément nommé dans sa couleur quand la
fiche les nomme, ni police web, ni image, ni lien (le site refuse une figure qui en contient :
`memos.models.valider_figure`). Au GCE, les libellés sont en anglais. Regarde toujours l'aperçu (`--apercu
<fichier.html>`, photographié avec Playwright) : un libellé qui chevauche un trait ou un autre libellé se corrige dans
le générateur.

## La page Facebook et la chaîne WhatsApp (semaines francophones, et GCE marquées `"page": true`)

Le moteur s'en charge. Les liens de `legendes.md` portent `?src=facebook`. Quand `legendes.md` est écrit et les images
faites, relancer `construire.mjs` écrit `legendes-chaine-whatsapp.md` (liens `?src=whatsapp-chaine`) ;
`photographier.py` fait dans `chaine/` les images sans « Réponds à ce statut » (`chaine.py`). Une chaîne n'a ni réponses
à un statut ni commentaires : relis la version tirée, et si le moteur s'arrête sur une tournure, corrige `legendes.md`
ou `chaine.mjs`. Comme les légendes, elle n'est écrite qu'une fois : ensuite elle se corrige à la main. Une correction
de fiche se reporte donc dans `legendes.md`, `legendes-tiktok.md` **et** la version de la chaîne.

**Le format de la chaîne** (décision de l'utilisateur, 29/11/2026, après un essai dans WhatsApp Web) : une chaîne
n'accepte qu'une photo par actu depuis WhatsApp Web, ne se programme pas et n'a ni réponses ni commentaires. D'où
**un seul message par jour, une seule image et un lien vers la fiche du site** :
- du lundi au vendredi, 17 h 45 : l'image « À toi » de `chaine/` (format définition : l'image « question »), puis en
  légende l'en-tête, la question du statut et « La méthode et la correction : » (définition : « La définition
  complète : ») suivi du lien de la fiche, `…/fiches-edukora?cursus=…&matiere=…&fiche=<id>&src=whatsapp-chaine`.
  Ce lien ouvre, sans compte, la page des fiches sur cette fiche : méthode, exercice, « Voir la réponse », puis
  « Connecte-toi pour la garder » et les autres fiches ;
- le week-end, le jeu de la semaine (le défi du dimanche, ou « Quel est le mot ? » le samedi en format définition),
  avec le lien des fiches de la matière, où sont les réponses ;
- pas de message du soir, pas de sondage. Sur l'image « À toi », `chaine.py` remplace « Réponds à ce statut… » par
  « Cherche d'abord, puis vérifie avec le lien sous l'image. ».
`chaine.mjs` s'arrête sur un message sans lien vers les fiches ou qui parle encore du soir.

**La page Facebook, prête à programmer.** `facebook.mjs` (lancé par `construire.mjs` via `chaine.mjs`, et par
`planning-facebook-chaine.mjs`) refait à chaque passage le dossier `a-programmer-facebook/` de la semaine :
`textes-facebook.md` (les 13 publications dans l'ordre, chacune sous un titre « 2. Lundi 30/11, 20 h 30 :
`1-lundi-30-soir` (1 image) ») et un sous-dossier par publication avec ses seules images 4:5, dans l'ordre (5 pour une
fiche de méthode, 6 pour les pièges, `-a` et `-b` du défi ensemble). Les textes du jour sont ceux de `legendes.md` ;
ceux du soir reçoivent un en-tête (« 📘 Fiches EduKora, Maths BEPC : la réponse de la fiche n° 3 (Thalès) », en format
définition « la fiche n° 1, « Campagne électorale » », « les réponses du défi du dimanche », « les réponses de « quel
est le mot ? » ») et les hashtags du jour. Les heures viennent de `planning.csv`. Il s'arrête si un texte n'a pas de
lien vers le site ou si un soir parle de commentaire : corrige `legendes.md`, jamais `textes-facebook.md` (refait).
Les images y sont des copies : après `photographier.py`, relance-le (ou le planning) pour les rafraîchir.

À la fin, `planning-facebook-chaine.mjs` refait `planning-facebook-chaine.csv` (page et chaîne, sans le GCE), en
gardant les statuts saisis ; ses lignes Facebook renvoient à `textes-facebook.md` et au dossier d'images de la
publication. S'il refuse d'écrire parce qu'une ligne suivie disparaîtrait, ne force pas : dis-le.

**Les textes à publier, prêts à coller** (demande de l'utilisateur, 06/12/2026 : « les textes à publier avec les
contenus doivent être préparés »). En dernier, `textes-a-publier.mjs <semaine>` écrit `TEXTES-A-PUBLIER.md` : jour par
jour, dans l'ordre des heures, chaque publication (Facebook, chaîne WhatsApp, statut WhatsApp, TikTok) avec son contenu
(dossier ou fichier) et son texte dans un bloc à copier. Il ne rédige rien : il reprend `textes-facebook.md`,
`legendes-chaine-whatsapp.md`, `legendes.md` et `legendes-tiktok.md` ; seul ajout, le lien de la fiche
(`?src=whatsapp-statut`) sous le statut du soir. Relance-le après toute correction de ces fichiers. Format « methode »
seulement.

**Programmer une semaine sur la page** (sur demande de l'utilisateur, une fois la semaine `Relu`), dans le navigateur
intégré où il est connecté, Meta Business Suite de la page Edukora.africa :
1. `facebook.mjs <semaine>` pour avoir des copies d'images à jour, puis `construire.mjs … --verifier`.
2. Pour chaque publication de `textes-facebook.md` : ouvrir
   `https://business.facebook.com/latest/composer/?asset_id=162145677859662`, **attendre que le champ Texte existe**
   (une frappe pendant le chargement part dans le vide), taper le texte ; activer « Définir la date et l'heure » ;
   champ date : clic, Ctrl+A, taper `JJ/MM/AAAA`, Tab ; heures et minutes (spinbuttons) : clic puis les chiffres ;
   relire par script le texte, la date et l'heure.
3. Le navigateur intégré ne joint pas de fichier : ouvrir le sous-dossier dans l'Explorateur (`reveal_path`) et
   demander à l'utilisateur de glisser toutes ses images sur « Ajouter une photo/vidéo ». Le volet doit être à sa
   taille normale (pas de taille émulée : il ne voit plus rien) et « Contenu multimédia » à l'écran (défilement
   vertical **et** vers la gauche).
4. Vérifier le nombre d'images et l'ordre (la carte verte d'abord, le piège orange en 4e), puis « Programmer » ; la
   confirmation donne la date et l'heure. Refuser chaque offre « Booster » (payante).
5. À la fin, onglet « Programmé » : une publication par créneau, ni doublon ni brouillon ; rien parti dans « Publié ».
   Passer les lignes Facebook de la semaine à `Programmé` dans `planning-facebook-chaine.csv` (en gardant le BOM et
   les fins de ligne CRLF : pas de `sed -i` sous Git Bash, il les retire).
Business Suite programme jusqu'à environ 4 semaines à l'avance. La chaîne WhatsApp ne se programme pas (essayé le
29/11/2026 : pas de « Planifier un message » dans une chaîne, alors qu'il existe dans une discussion) : elle se publie à
la main, aux heures du planning. WhatsApp Web refuse le navigateur intégré : passer par Claude in Chrome. Pour joindre
une photo, l'utilisateur la choisit (📎, « Photos et vidéos ») : le seul champ de fichier visible sans le sélecteur
de Windows est celui des stickers, qui envoie un sticker et non une photo.

## Le GCE (anglophone)

Le planning couvre aussi le GCE O Level et A Level (cursus 1414 et 1416). Une semaine GCE s'adresse à des élèves
anglophones : images et légendes **entièrement en anglais** (le site dit « EduKora sheets » pour les fiches), hashtags
`#GCE #OLevel` ou `#ALevel`, liens vers les pages anglaises du site.

**Une semaine GCE sur la page Facebook et la chaîne** (décision de l'utilisateur, 06/12/2026 : la semaine du 07/12 de
la page est le GCE maths O Level, à la place de la PCT du BEPC) : `"page": true` dans `semaine.json`. Le moteur la
traite alors comme une semaine francophone (liens `?src=facebook`, `legendes-chaine-whatsapp.md`, images `chaine/`,
`a-programmer-facebook/`, `planning-facebook-chaine.csv`), avec les textes publiés en anglais (« the answer to sheet
no. 3 », « The method and the answer: », « Work it out first, then check with the link below the image. ») ; les
titres et consignes pour l'utilisateur restent en français. Sans ce drapeau, une semaine GCE reste sur sa piste à part
(rien pour la page ni la chaîne). Une semaine GCE qui prend la place d'une semaine francophone : passer celle-ci en
« Reportée » dans `planning.csv` et `planning-facebook-chaine.csv`, et demander à l'utilisateur où la remettre.

**Voix en anglais** : `voix-tiktok.json` avec `"voix": "en-GB-SoniaNeural"` (le GCE suit l'anglais britannique),
formules écrites comme elles se disent (« l squared equals r squared plus h squared », « f of g of x », « f inverse »,
« 5 over x minus 2 », « all over 3 »), « Your answer in the comments. You have five seconds. » pour « À toi ».

Décidé le 27/11/2026 : les semaines GCE se font à partir de **fiches GCE**, comme les autres (pas à partir des quiz).
Ne traduis jamais une fiche francophone pour le GCE (les programmes diffèrent) et n'invente pas de contenu.

Dans `semaine.json` : `"langue": "en"` (images, vidéos et lignes publiées des légendes en anglais ; les titres de
travail « Jour 1 », « Le soir » et le LISEZMOI restent en français pour l'utilisateur), `"examen": "GCE O Level"`,
`"cursus": [1414]` (A Level : 1416), un bandeau comme `"Physics O Level"`, `"matiere_nom"` en anglais (`"physics"`),
hashtags `["#GCE", "#OLevel", "#Physics"]`. Le dossier s'appelle `AAAA-MM-JJ_gce-o-level_<matiere>`. Le GCE a sa propre
piste : ses semaines peuvent tomber le même lundi qu'une semaine francophone.

**Fiches encore en brouillon.** Le 27/11/2026, les fiches GCE O Level (maths, physique, chimie, biologie, biologie
humaine, 5 gratuites chacune) étaient en brouillon dans la base locale, pas en production. On peut préparer leurs
semaines avec `"source": "http://localhost"` (le serveur local montre les brouillons ; Docker doit tourner). Une telle
semaine ne se publie pas : il faut d'abord la relecture d'un enseignant du GCE et la mise en ligne des fiches, puis
retirer `"source"`, remettre les ids de production (la liste `"fiches": []` les donne, par le terme) et `--actualiser`.
Écris-le en tête du LISEZMOI de la semaine. `reserve.mjs` ne compte pas ces semaines (leurs ids sont locaux).

Pour une semaine GCE, les légendes s'écrivent en anglais simple (élèves de Form 5 au Cameroun anglophone, tutoiement
→ « you »), et les points pour l'enseignant aussi, sous un titre « Points for the teacher » : l'enseignant du GCE lit
l'anglais.

## Déroulé pour une nouvelle semaine

### 1. Faire le point

Lance `reserve.mjs` : il réécrit `reserve.csv` et affiche les groupes examen × matière qui ont encore 5 gratuites
libres, les doublons de notion entre examens et les semaines déjà préparées. Lis aussi la fin de `planning.csv`.

Si l'utilisateur a nommé la semaine (« les maths du Probatoire D »), fais celle-là. Sinon propose la suivante en suivant
l'ordre du `LISEZMOI.md` des publications s'il en donne un, à défaut ces repères :
- le lundi qui suit la dernière semaine préparée ;
- alterner une semaine BEPC et une semaine lycée, pour que chaque public ait quelque chose au moins une semaine sur deux ;
  le GCE a sa propre piste, en anglais, dès que ses fiches sont en ligne (voir plus haut) ;
- les langues vivantes 2 (allemand, espagnol) en dernier : seuls les élèves qui les ont prises sont concernés ;
- un groupe de moins de 5 gratuites (le dessin du BEPC, 3) ne fait pas une semaine sans l'accord de l'utilisateur ;
- regarde le calendrier de la semaine : Noël, Nouvel An, Fête de la Jeunesse (11 février), Fête nationale (20 mai).
  Une semaine d'éducation civique sur la paix et le vivre-ensemble tombe bien avec le 11 février ; un 25 décembre
  mérite une ligne dans le LISEZMOI de la semaine.

### 2. Créer la semaine et choisir les fiches

Crée le dossier et un `semaine.json` avec `"fiches": []` (champs : `references/semaine-json.md`, à lire). Lance
`construire.mjs` : il prend l'instantané du site (`sources/fiches-en-ligne.json`) et liste les gratuites, avec leurs
sessions officielles et le format qui leur convient. Lis les textes complets dans l'instantané.

Garde 5 fiches et **ordonne-les pour raconter une progression** : du simple au plus dur, une notion qui en utilise une
autre vient après elle (la médiane après le polygone des effectifs cumulés, l'asymptote avant le tableau de variation qui
en demande les limites), les notions voisines ensemble (les trois mots de l'élection), du matériel vers l'algorithmique.
L'élève qui suit la semaine doit sentir un fil. Pour chaque fiche : une `cle` courte (nom des images,
`ensemble-points`) et, en format methode seulement, un `court` (2 à 4 mots, il situe chaque question du défi du
dimanche : sans lui, « 9 cycles » ne dit pas de quel moteur on parle).

Une fiche marquée « DÉJÀ DANS … » dans la liste est publiée par une autre semaine (même fiche gratuite à deux examens,
comme « Tontine ») : écarte-la. Le moteur refuse de la prendre.

Le bandeau doit tenir sur une ligne (environ 30 caractères) : pour toutes les séries d'un examen, n'en cite aucune
(« Éducation civique Probatoire ») ; pour deux ou trois, cite-les (« Chimie Probatoire C, D, E »). Pour le lien des
fiches d'une semaine à plusieurs séries, prends D quand elle en fait partie, sinon la première : les liens se
ressemblent d'une semaine à l'autre.

### 3. Construire et regarder

Relance `construire.mjs` (vues + brouillon `legendes.md` + lignes du planning), puis `photographier.py` (images + PDF).
Le moteur s'arrête avec un message clair si une fiche n'est plus gratuite, si le format ne convient pas ou si un indice
du samedi donne la réponse : corrige `semaine.json` et relance.

Une page du défi du dimanche trop chargée (réponses longues) est remplacée d'elle-même par deux images, `-a` (fiches 1 à
3) et `-b` (4 et 5) : `photographier.py` le signale (« coupee_en_deux ») ; publie les deux à la suite. Avec des réponses
qui rappellent leurs formules, c'est le cas ordinaire en maths. La chaîne ne publie que les questions du défi, pas ses
réponses ; si les questions sont coupées en deux, `chaine.mjs` les annonce comme deux actus à la suite. Sur Facebook,
la réponse du soir est une publication qui prend les
deux images, `-a` puis `-b` (`facebook.mjs` les met dans le même dossier). Dans `planning.csv`, laisse le nom sans
`-a`/`-b` (voir « Pièges »).

**Regarde les images toi-même** (outil Read sur les PNG) : au moins, pour chaque jour, la carte du matin
(`-1-question`), la vue méthode (`-2-methode`), le piège et « À toi » quand la fiche a des figures (elles doivent se
lire sur un téléphone : libellés nets, rien qui se chevauche), la réponse du soir, puis le samedi et le dimanche. Le contrôle
automatique ne repère que le texte trop petit, qui déborde, ou un bandeau sur deux lignes ; il ne voit pas un titre
coupé au mauvais endroit, une formule mal placée, une liste qui se lit mal. Une vue signalée « sous 36 px sans
débordement » est souvent lisible : regarde-la avant de conclure. Un titre qui se coupe au milieu d'une formule
(« MA² + / MB² ») se règle avec `sans_coupure` dans `semaine.json`.

Si une fiche se lit mal en image (trop longue, structure confuse), ne réécris pas son texte : signale-le dans les
points pour l'enseignant, la correction se fait sur la fiche. Si c'est **le moteur** qui rend mal un texte correct
(numérotation, espace, mise en page), corrige `scripts/publications/` (il est dans git), reconstruis la semaine et les
autres semaines pas encore publiées, regarde les vues touchées, et dis-le dans ton compte rendu. Si tu ne peux pas
modifier le moteur, écris-le en tête du LISEZMOI de la semaine, sous « À corriger avant publication ».

### 4. Écrire les légendes

`legendes.md` arrive avec tout ce qui est calculé (en-têtes, années, liens, hashtags, invitations) et des passages
`⟦…⟧` à écrire. Remplace chacun, sans toucher au reste. Le ton et des exemples tirés des semaines déjà faites sont dans
`references/legendes.md` : lis-le avant d'écrire. Les réponses du soir reprennent celle de la fiche (rappelée dans le
passage), jamais une réponse refaite de tête.

### 4 bis. TikTok

Une fois `legendes.md` écrit, relance `construire.mjs` : il tire `legendes-tiktok.md` des accroches et des hashtags du
matin (ne l'écris pas à la main avant). Puis lance `filmer.py` en arrière-plan. Pour chaque vidéo, il écrit
`sources/planche-<vidéo>.png`, 10 images prises dans la vidéo : regarde au moins deux planches (outil Read) et
celles des vidéos qu'il signale (texte sous 34 px ou qui déborde). Le texte de chaque scène se règle seul sur la place
disponible ; une scène illisible se corrige comme une image (fiche trop longue → point pour l'enseignant).

### 5. Le LISEZMOI de la semaine

Écris `LISEZMOI.md` dans le dossier de la semaine, sur ce modèle :

```markdown
# <Matière> <examen> : semaine du <lundi> au <dimanche>, fiches gratuites seules

**Rien n'est publié. Ne rien publier avant la relecture d'un enseignant de <matière>** (`a-montrer-a-l-enseignant.pdf`).

## Les 5 fiches
<les 5, dans l'ordre, et pourquoi cet ordre. Constaté en ligne le <date> (ou : sur le serveur local, fiches en brouillon) : ce sont les gratuites. Quiz sans compte dans la matière : oui/non.>

## À montrer à l'enseignant (jugements de l'assistant, à confirmer)
- <ambiguïtés repérées en lisant les fiches : un exercice qui contredit la méthode, une réponse qui cite une notion
  que la fiche n'explique pas, une formulation qui peut tromper, une unité, une donnée manquante>
- Les mentions « d'après le <examen> AAAA » des exercices et les années annoncées, à comparer aux sujets.

Une correction se fait sur la fiche en ligne (et dans le fichier du dépôt s'il existe), puis `--actualiser`.

## Regénérer
<les deux commandes, avec le chemin de la semaine>
```

Les points pour l'enseignant sont la partie la plus utile du LISEZMOI : lis chaque fiche comme un élève qui ne connaît
pas la notion, refais chaque calcul, et note ce qui le ferait trébucher (une étape que la méthode ne donne pas mais
que la réponse utilise, un piège que l'exercice n'exerce pas, un mot jamais défini, une règle appliquée sans être
écrite, une figure qui manque ou ne correspond pas aux données). Dis que ce sont tes jugements, à
confirmer. Si tu peux lire les sujets (base locale, en lecture seule), confronte-y les années annoncées ; sinon laisse
ce point à l'enseignant.

Note aussi ce qui tient au calendrier : un 31 décembre ou un 1er janvier sera peu lu, une légende qui cite une fête
datée (« ce 11 février ») est à retoucher si la date bouge.

### 6. Finir

Relance `planning-facebook-chaine.mjs` (semaine francophone), puis `reserve.mjs` (la semaine y apparaît), puis `construire.mjs … --verifier` : il doit dire que site, instantané et
légendes concordent. Dans ton compte rendu : la semaine et ses dates, les 5 fiches, les vues signalées, les points pour
l'enseignant, et que rien n'est publié. Les images sont dans `images/4x5/` (Facebook, Instagram) et `images/9x16/`
(statuts, stories), les vidéos dans `videos/` (TikTok ; un `.jpg` à côté de chaque vidéo peut servir de couverture).

## Corriger une fiche (après la relecture de l'enseignant, ou pour les exigences ci-dessus)

Une correction se fait **sur la fiche**, jamais seulement dans les images : l'élève qui clique doit trouver sur le site
ce que montre l'image. Le fond d'une fiche (rédaction, figures, contrôles) relève de la compétence `fiches-edukora` ;
ici, l'enchaînement jusqu'aux images. Dans l'ordre :

1. **Le fichier source**, dans git : `backend/memos/donnees/<fichier>.json` (et ses figures dans
   `backend/memos/donnees/figures/`). Modifie le texte exact du champ, sans reformater le fichier. Fais rendre chaque
   formule touchée par KaTeX (`frontend/node_modules/katex`, `throwOnError: true`) avant d'aller plus loin.
2. **La base locale** : `importer_memos <fichier>` dans le conteneur backend (l'image n'a pas le code monté :
   `docker cp` d'abord le JSON et le dossier `figures/`). L'import ne réécrit que les fiches non publiées et non
   retouchées dans l'administration.
3. **La production**, seulement avec l'accord de l'utilisateur. L'import ne réécrit jamais une fiche publiée : on écrit
   par un script passé à `manage.py shell` en SSH. D'abord la sauvegarde (`bash deploy/sync-lot.sh sauvegarde
   <AAAAMMJJ-HHMMSS>-<commit sur 8 caractères>` sur le serveur), puis un essai qui n'écrit rien et affiche, pour chaque
   id, le terme, le statut, « gratuit » et les champs qui changeraient, puis l'écriture par
   `Memo.objects.filter(pk=…).update(…)` (jamais `save()` sur un objet lu avant), et une relecture qui compare. Les
   figures n'existent en ligne qu'une fois le code des figures déployé (migration `memos 0003`, affichage du site) ;
   avant, `--actualiser` reprend des fiches sans figure, et les images les perdent.
4. **La semaine** : `construire.mjs --actualiser` (il liste ce qui a changé en ligne), `photographier.py`, `filmer.py`
   (seulement les vidéos des fiches touchées : `filmer.py <semaine> j3-cle`), puis reporte à la main ce que la
   correction touche dans `legendes.md`, `legendes-chaine-whatsapp.md` **et** `legendes-tiktok.md` (le moteur ne les
   réécrit jamais), puis `facebook.mjs <semaine>` (il recopie les images et reprend les textes de `legendes.md`).
   `--verifier` pour finir. Dans `planning.csv`, le statut passe à `Relu (par qui)` après une relecture. Une
   publication déjà programmée dans Business Suite ne bouge pas toute seule : la modifier là (texte, images).

Une semaine déjà préparée dont une fiche change : refais-la de la même façon. Une correction qui vaut pour toute une
matière (une règle jamais rappelée, des figures manquantes) se fait dans le fichier de la matière, pas fiche par
fiche au fil des semaines.

## Juste avant de publier

`construire.mjs … --verifier` compare le site à l'instantané (texte modifié, fiche plus gratuite, quiz disparu),
cherche des `⟦…⟧` oubliés dans les deux fichiers de légendes et vérifie que les vidéos existent. S'il signale un écart : `--actualiser`, `photographier.py`, légendes, `facebook.mjs`. Pour la page Facebook, voir « Programmer une
semaine sur la page ». Le statut passe à `Programmé`, puis `Publié` avec le lien de la publication. La colonne `Réactions` (commentaires, partages, deux jours
après) servira à choisir les semaines à reprendre quand la réserve sera vide.

## Pièges connus

- La réserve change : des fiches deviennent gratuites dans la journée (5 en anglais du Probatoire le 27/11/2026).
  Relance toujours `reserve.mjs` avant de choisir.
- Une même fiche peut être gratuite à deux examens (« Tontine », BEPC et Probatoire) : `reserve.mjs` et la liste de
  `construire.mjs` la marquent comme prise dès qu'une semaine l'utilise.
- Semaine à plusieurs séries (chimie C/D/E, physique D/TI, éducation civique) : `cursus` liste toutes les séries,
  `examen` vaut « Probatoire » ; voir `references/semaine-json.md`. Dis dans le LISEZMOI quelle série vise le lien.
- Format `definition` (éducation civique) : le samedi on retrouve le mot à partir de sa définition. Si une définition
  contient un mot du terme (même au singulier, même accordé), le moteur s'arrête : écris un `indices` qui la reformule
  sans ce mot, sans rien ajouter. Relis quand même l'indice : un synonyme trop transparent donne aussi la réponse.
- Les fiches d'éducation civique du lycée ont été rédigées à partir des sujets, pas extraites de questions « Définis… »
  (voir le `_commentaire` du fichier dans `backend/memos/donnees/`). « Notion demandée » reste vrai ; « comme à
  l'examen » ou « l'examen te demandera de la définir » ne l'est pas.
- `planning.csv` : le moteur n'ajoute que les lignes dont la semaine n'a pas encore les mêmes images ou vidéos. Une date
  ou une heure changée à la main reste ; une plateforme ajoutée au moteur s'ajoute aux semaines déjà faites. **Ne
  change jamais la colonne Images d'une ligne existante** (pas même pour y écrire `-a puis -b`) : c'est la clé du
  moteur, qui rajouterait la ligne d'origine en double au passage suivant.
- Les images d'une semaine viennent de l'instantané (`sources/fiches-en-ligne.json`). Pour voir une correction avant
  sa mise en ligne, on peut la reporter dans l'instantané et reconstruire ; dis-le, et fais `--actualiser` une fois la
  fiche corrigée en ligne : c'est le site qui fait foi.
- Le brouillon `legendes.md` n'est écrit que s'il n'existe pas ; pour repartir de zéro, supprime-le d'abord.
