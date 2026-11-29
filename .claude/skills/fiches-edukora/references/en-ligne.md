# Mettre en ligne, publier, corriger en ligne

Tout ce qui touche la production se fait **avec l'accord explicite de l'utilisateur**, et toujours après une
sauvegarde. Les options SSH (hôte, clé dédiée, `known_hosts`) sont celles de
`scripts/figures/redessiner-figure-floue/scripts/appliquer_prod.sh` ; un script Python passe au shell Django **en
argument** : `ssh … 'cd /srv/edukora && S=$(cat) && docker compose exec -T backend python manage.py shell -c "$S" </dev/null' < script.py`.
Passé sur l'entrée standard (`… manage.py shell' < script.py`), il tombe parfois en mode interactif quand l'entrée
n'est pas encore arrivée : chaque bloc doit alors finir par une ligne vide, sinon `SyntaxError` et rien n'est écrit
(vu le 29/11/2026). Un argument ne dépasse pas 128 Ko : un script plus gros (une matière entière, figures comprises)
répond `Argument list too long` et n'écrit rien. Dépose-le alors dans le conteneur, puis exécute le fichier :
`ssh … 'cd /srv/edukora && docker compose exec -T backend sh -c "cat > /tmp/maj.py" && docker compose exec -T backend python manage.py shell -c "exec(open(\"/tmp/maj.py\", encoding=\"utf-8\").read())" </dev/null; docker compose exec -T backend rm -f /tmp/maj.py </dev/null' < script.py`
(46 fiches de maths du Probatoire D, 490 Ko, le 29/11/2026). Lis toujours la ligne `CONTROLE` : sans elle, l'écriture n'a pas eu lieu. Si l'accès SSH est
refusé par le filtre de permissions, dis-le à l'utilisateur et arrête-toi là : ne le contourne pas.

## La sauvegarde

Sur le serveur, avant toute écriture :

```
cd /srv/edukora && bash deploy/sync-lot.sh sauvegarde "$(date -u +%Y%m%d-%H%M%S)-$(git rev-parse --short=8 HEAD)"
```

Elle répond `{"statut":"ok", "dump":"avant-….dump", "hors_site":true}` : note le nom du dump dans ton compte rendu.

## Une matière nouvelle (ou des fiches nouvelles)

1. Commit et push du JSON, des figures, du générateur et du test (l'utilisateur l'a demandé).
2. Sur le serveur : sauvegarde, `git pull --ff-only origin main`, puis la reconstruction habituelle
   (`docker compose build backend relances caddy`, `docker compose up -d --no-deps backend relances caddy`, en tâche de
   fond : environ 5 minutes, le site reste servi). Le fichier et les figures sont dans l'image backend.
3. `docker compose exec -T backend python manage.py importer_memos <fichier> --dry-run </dev/null`, puis sans
   `--dry-run`. Lis les avertissements : « Épreuve introuvable » veut dire qu'un titre de `epreuves` n'existe pas en
   production (corrige le titre, pas la production) ; « Thème introuvable », que le thème ne sera pas rattaché.
   Toujours `</dev/null` après `exec -T`, sinon la commande mange la suite du script.
4. Les fiches sont en brouillon : invisibles des élèves.

## Publier

Après la relecture de l'enseignant, sur l'ordre de l'utilisateur : dans l'administration, action « Marquer relues par
un enseignant et publier » ; ou par script, `Memo.objects.filter(pk__in=…).update(relu_par_enseignant=True,
statut=StatutMemo.PUBLIE)`. Si l'utilisateur fait publier sans relecture, fais-le, et écris-le dans le compte rendu et
dans la mémoire du projet (« publiées sans relecture enseignante constatée »).

Puis le contrôle public, sans compte (`credentials: "omit"`) : `/memos/fiches/?cursus=<id>&matiere=<id>` ne rend
lisibles que les gratuites (au moins 5 par examen), et une fiche verrouillée ne livre ni exemple, ni réponse, ni
figure.

## Corriger des fiches publiées

L'import ne réécrit jamais une fiche publiée : on écrit par script. Le modèle ci-dessous a servi le 29/11/2026 pour les
33 fiches de maths du BEPC. Le contenu voyage en JSON encodé en base64 dans le script (aucun problème d'antislash ni
d'accent) ; les fiches se retrouvent par leur matière et leur titre (les ids diffèrent entre local et production).

```python
import base64, json
from django.db import transaction
from django.utils import timezone
from memos.models import Memo, valider_figure

NOUVEAU = json.loads(base64.b64decode("<base64 de {titre: {champ: valeur}}>").decode("utf-8"))
APPLIQUER = False   # True seulement après avoir lu l'essai

fiches = {m.terme: m for m in Memo.objects.filter(
    subject__code="<CODE MATIÈRE>", subject__country__code__iexact="cm", terme__in=list(NOUVEAU))}
print("TROUVEES", len(fiches), "sur", len(NOUVEAU), "| absentes :", sorted(set(NOUVEAU) - set(fiches)))
a_ecrire = {}
for terme, champs in NOUVEAU.items():
    m = fiches.get(terme)
    if m is None:
        continue
    for c in ("figure_exemple", "figure_exercice"):
        if c in champs:
            valider_figure(champs[c])
    diff = [c for c, v in champs.items() if getattr(m, c) != v]
    if diff:
        a_ecrire[m.pk] = {c: champs[c] for c in diff}
    print("FICHE", m.pk, m.statut, "gratuit" if m.gratuit else "payante", "|", ",".join(diff) or "rien", "|", terme[:55])
print("A ECRIRE", len(a_ecrire))
if APPLIQUER:
    with transaction.atomic():
        for pk, champs in a_ecrire.items():
            Memo.objects.filter(pk=pk).update(updated_at=timezone.now(), **champs)
    ok = sum(all(getattr(Memo.objects.get(pk=fiches[t].pk), c) == v for c, v in ch.items())
             for t, ch in NOUVEAU.items() if t in fiches)
    print("CONTROLE", ok, "fiches conformes sur", len(fiches))
```

Déroulé : l'essai (`APPLIQUER = False`) ; lis-le (toutes trouvées ? les bons champs ? publiées et gratuites comme
prévu ?) ; la sauvegarde ; l'écriture (`APPLIQUER = True`) ; le contrôle doit dire « N fiches conformes sur N ».
Puis regarde une fiche gratuite sur le site public, et refais les semaines de publications qui utilisent les fiches
touchées (`construire.mjs … --actualiser` : il doit lister exactement ce que tu as changé).

## Après

- Le JSON, les figures et le générateur sont committés (le site en ligne et le dépôt disent la même chose).
- La mémoire du projet note ce qui est en ligne, le nom du dump, ce qui reste à relire.
