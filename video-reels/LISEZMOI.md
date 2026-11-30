# Vidéos verticales EduKora : comment les régénérer

Même principe que `video-facebook/` : une animation HTML (`outils/rendu/reels.html`) photographiée image par image avec Chromium, puis encodée avec ffmpeg. La voix vient d'edge-tts (accès internet nécessaire).

Rien ici ne modifie le code ni la base d'EduKora. Les captures sont des lectures du site public. Attention : le parcours du quiz sans compte (capture A) crée, côté EduKora, une session d'invité réelle, comme tout visiteur.

## Contenu

| Élément | Rôle |
|---|---|
| `A-…mp4`, `B-…mp4`, `E-…mp4` | Vidéos finales 1080x1920, 30 i/s, H.264 + AAC |
| `previsualisations/` | 4 images de prévisualisation par vidéo |
| `script-et-storyboard.md` | Voix off, textes à l'écran, durées, source de chaque affirmation |
| `legendes.txt` | Légendes (principale et variante) pour chaque vidéo |
| `specs/A.json`, `B.json`, `E.json` | Une spécification par vidéo : voix, vitesse, lien, scènes, textes, cadrages |
| `outils/` | `capture_a.py`, `capture_b.py`, `capture_e.py` (captures du site), `fabrique.py` (voix + montage), `planche_v.py` (planche-contact) |
| `sources/captures/` | Captures brutes (PNG, échelle 3) et positions des blocs surlignés |
| `sources/A`, `B`, `E` | Voix par scène (.mp3), minutage, sous-titres (.srt), voix assemblée (.mp3 et .wav) |

L'environnement Python est celui de `video-facebook/.venv` (déjà installé). Toutes les commandes se lancent depuis `D:\edukora\video-reels`.

## Changer un texte ou le lien

1. Ouvrir la spécification (`specs/A.json` par exemple).
   - `voix` d'une scène : texte lu et sous-titré.
   - `legende` d'un beat : texte affiché au-dessus de la capture.
   - `lien` : lien affiché dans la dernière scène.
   - `voix` (en haut) et `vitesse` : voix edge-tts et débit (`"-4%"`, `"+5%"`).
2. Regénérer :
   ```powershell
   ..\video-facebook\.venv\Scripts\python.exe outils\fabrique.py specs\A.json
   ```
   Les durées se recalculent sur la voix. La voix n'est refaite que si son texte, la voix ou la vitesse ont changé (`--refaire-voix` pour forcer).
3. Pour regarder quelques images avant le rendu complet :
   ```powershell
   ..\video-facebook\.venv\Scripts\python.exe outils\fabrique.py specs\A.json --images 3 9.5 20
   ```
   Les aperçus arrivent dans `sources\A\apercus\`.

**Qualité d'image** (depuis le 30 novembre 2026) : l'animation est photographiée en 2160 x 3840 puis réduite en 1080 x 1920 par un filtre lanczos (`--surech 2`, par défaut), avec une légère accentuation (`unsharp`), et encodée en x264 `-crf 12 -tune animation` (`--crf`). Le zoom maximal de la caméra vaut 2,6 par défaut, `zoomMax` dans la spécification le change. Le rendu prend environ trois fois plus de temps qu'avant ; `--surech 1` revient au rendu direct, plus rapide, pour un essai. Les captures `v1-…` et `v2-…` sont faites à l'échelle 5 (5 px d'image par px CSS, noté `_echelle` dans leur `.json`) ; les anciennes captures sans `_echelle` comptent pour 3.

Règles pour les textes de voix : écrire les nombres en chiffres collés (`2000`, `6000`) et les remplacer à l'affichage via `remplacements` (par exemple `"2000": "2 000"` avec une espace insécable). Les scènes se calent sur des mots de la voix (`cue`) : les conserver dans la phrase.

## Refaire les captures

```powershell
..\video-facebook\.venv\Scripts\python.exe outils\capture_a.py
..\video-facebook\.venv\Scripts\python.exe outils\capture_b.py
..\video-facebook\.venv\Scripts\python.exe outils\capture_e.py
```

- `capture_a.py` rejoue le parcours du quiz sans compte jusqu'à obtenir une bonne réponse (jusqu'à 6 essais). Le thème et la question sont tirés par le site : refaire la capture change l'image, parfois le texte. Les cadrages de `specs/A.json` sont mesurés pour la mise en page actuelle ; vérifier avec `--images`.
- `capture_b.py` : changer `SLUG` et `EXO` pour un autre corrigé (nouvel épisode), puis refaire les cadrages `@clé` dans `specs/B.json` à partir de `sources/captures/b-exercice.json`.
- `capture_e.py` : page des tarifs et bloc « Tu es parent ? ». La date « Accès jusqu'au… » est masquée automatiquement.

## Ajouter une vidéo

Copier une spécification, changer `id`, `sortie` et les scènes. Types de scène :

- `hook` : texte qui s'allume avec la voix (`lignes` : numéros des mots de chaque ligne, `accent`, et `taille` en px pour réduire la police si une ligne déborde) ;
- `shot` : capture avec caméra et surlignage. Un temps (`beats[]`) peut prendre sa propre `image` : elle arrive en fondu, déjà cadrée. Les `@clé` se lisent dans le `.json` voisin de l'image. `sansNum` masque les numéros ;
- `frise` : une notion, ses années qui s'allument une à une et un compteur (`titre`, `kicker`, `annees`, `unite`, `note`) ;
- `cartes` : plusieurs notions, chacune arrive sur son mot (`cartes[]` : `examen`, `notion`, `annees`, `unite`, `cue`) ;
- `examens` : la liste des examens, puis « Gratuit pour essayer » (`examens`, `cues`, `gce`, `cueGce`, `langue`, `gratuit`, `cueGratuit`, et en option `prix`, `cuePrix`) ;
- `cta` : logo, bouton, lien.

Les scènes `hook`, `frise`, `cartes` et `examens` n'ont pas de sous-titres : leur texte à l'écran en tient lieu. `queue` (en secondes) allonge la pause après une scène.

## Vidéo V1 « Ce qui tombe vraiment » (30 novembre 2026)

Spécification `specs/V1.json`, captures `outils/capture_v1.py` (le quiz, tiré au hasard par le site, n'est refait qu'avec `--quiz`), scénario et sources des chiffres dans `D:\edukora\docs-relecture\publications\video-1\scenario.md`.

**Voix enregistrée** : `"voix_reelle": {"dossier": …}` dans la spécification, et un `fichier` par scène (`1`, `2`, … `7a`, `8`). Quand **toutes** les scènes ont leur fichier (m4a, mp3, wav, ogg, opus…), la fabrique les nettoie (coupe-bas 75 Hz, débruitage léger, silences de début et de fin retirés) et les utilise à la place de la voix de synthèse. Le minutage des mots est estimé à partir des silences : les phrases vont dans les passages parlés quand leur nombre correspond, sinon le texte est réparti sur toute la parole, chaque mot au prorata de sa longueur. C'est suffisant pour les sous-titres et les repères, mais à contrôler avec `--images`. Le texte de la scène doit rester celui qui a été lu. Tant qu'un fichier manque, toute la vidéo garde la voix de synthèse (message au lancement).

## Vidéo V2 « Présentation d'EduKora » (30 novembre 2026)

Spécification `specs/V2.json`, captures `outils/capture_v2.py` : toutes les images `v2-…` (accueil, frise, corrigé, liste des épreuves, fiche Pythagore, épreuve inédite, bloc « Vous êtes parent ? », quiz), page de **320 px** de large à l'échelle 6 pour pouvoir zoomer davantage (`"zoomMax": 3.2` dans la spécification) ; le quiz seul en 390 px (en dessous, le badge « +10 points » recouvre « Excellent ! » sur le site). `--sans-quiz` évite de créer une session d'invité. Scénario, sources des chiffres et légende dans `D:\edukora\docs-relecture\publications\video-2\scenario.md`, voix enregistrée attendue dans `video-2\voix\` (fichiers `1` à `8`, `9a`, `10`).

Le compteur « 1 618 épreuves trouvées » de la liste compte aussi les épreuves inédites : la voix dit « épreuves », pas « épreuves d'examen ». Recompter avant de publier.

## Musique et voix

- Pas de musique (non écoutable ici, et la plupart des vidéos sont vues sans son).
- La voix est une voix de synthèse fr-FR. Il n'existe pas de voix camerounaise chez edge-tts. Pour utiliser une vraie voix, voir « Voix enregistrée » plus haut (`voix_reelle` dans la spécification).

## Points à revérifier avant chaque publication

- Le prix, la durée d'activation et le code parent (vidéo E) correspondent-ils toujours au site ?
- Le thème et le chiffre « tombé dans 26 épreuves sur 28 » (vidéo A) sont ceux d'un jour donné.
- Le corrigé de la vidéo B est-il toujours « en accès libre » ?

## Versionnement (git)

Les fichiers produits (vidéos, voix, captures, aperçus, `.venv`) sont exclus de git (voir `.gitignore`). Après un clonage, recréer l'environnement Python puis refaire les captures et la voix (`outils/capture*.py`, puis `outils/generer.py` ou `outils/fabrique.py`) avant de générer la vidéo.
