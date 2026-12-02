# Offrir des mois à un élève : note de cadrage

État : projet, rien n'est codé. Toutes les décisions sont prises (2026-12-02). Rédigé à partir des décisions du fondateur et d'une lecture du code existant (`payments`, `subscriptions`, `revendeurs`, `users`).

## 1. Le besoin

Aujourd'hui, seul le titulaire du compte de la famille peut payer : « Payer pour {prénom} » dans `AccesPage.tsx`, ou le revendeur qui avance la somme. Un oncle, une tante, un grand frère, un ancien élève, une paroisse ou une entreprise ne peut pas payer pour un enfant sans entrer dans le compte de sa famille.

« Offrir des mois » comble ce manque. L'acheteur paie des mois d'abonnement, reçoit un code et le transmet. L'enfant (ou son parent) l'active et son accès s'ouvre. C'est une **vente** de la SARL, facturée au moment du paiement, et non un don : le mot « don » n'apparaît nulle part.

C'est aussi un canal d'acquisition : la famille qui reçoit découvre EduKora sans payer, et les relances de fin d'abonnement l'invitent ensuite à continuer.

## 2. Décisions arrêtées (2026-12-02)

| Sujet | Décision |
|---|---|
| Paiement | CamPay (Mobile Money MTN ou Orange), comme l'abonnement. Pas de transfert manuel pour un cadeau. |
| Validité du code | 7 jours à compter du paiement confirmé. |
| Enfant déjà abonné | Le code prolonge son accès (à partir de sa date de fin, comme un renouvellement). |
| Campagnes promotionnelles | Ne s'appliquent pas : un cadeau se paie au prix de référence, 2 000 FCFA par mois. |
| Code non activé au bout de 7 jours | Il expire, mais l'acheteur peut obtenir un nouveau code de 7 jours, **une seule fois**, depuis « Mes paiements ». Pas de remboursement. |
| Série | L'acheteur choisit l'examen et la série. À l'activation, la famille peut corriger la série **à l'intérieur du même examen**. |
| Limite d'achat | **3 codes non activés à la fois** par acheteur. |

Il n'y a plus de remise famille depuis le 2026-11-13 (`Plan.tarif`) : la décision 4 porte donc sur les seules campagnes.

**Conséquence de la décision 1.** CamPay ne sait débiter qu'un compte Mobile Money camerounais (`payments/providers/campay.py`). Un proche à l'étranger ne peut offrir que s'il garde un numéro MoMo camerounais actif, ou s'il fait payer quelqu'un sur place. Le paiement par carte est hors périmètre (§ 10).

## 3. Règles proposées

Ces règles découlent des décisions ci-dessus ou du code.

1. **Un code = un achat = un enfant.** Usage unique. Pas d'achat en lot en V1. Un acheteur qui a déjà 3 codes à activer (ni activés, ni expirés, ni annulés) ne peut pas en acheter un 4ᵉ : le refus est vérifié avant toute demande à CamPay, avec un message qui lui rappelle ses codes en attente. Un code remplacé compte une seule fois.
2. **Ce qu'on achète.** Un examen et sa série (même sélecteur que `/abonnement`), et un nombre de mois de 1 à `Plan.mois_max()` de ce plan, vérifié par `Plan.mois_valide` comme aujourd'hui. Défaut : 1 mois.
3. **Correction de la série.** À l'activation, la famille peut choisir une autre série **du même pays et du même examen** (Probatoire C au lieu de D, par exemple). Le plan au mois de cette série remplace celui de l'achat, à condition que son prix du mois soit le même. Le nombre de mois est revérifié contre son `mois_max()` : s'il le dépasse, on ne propose pas cette série. Jamais un autre examen.
4. **Prix.** `plan.tarif(campagne=None, mois=mois)`. Le crédit parrainage gelé ne s'applique pas non plus : il sert aux enfants de l'acheteur, pas à ceux d'un autre. `Transaction.campagne` reste vide et `credit_applique` vaut 0.
5. **Compte de l'acheteur obligatoire.** La connexion par code SMS existe déjà. Sans compte, l'acheteur ne pourrait ni retrouver son code, ni être prévenu de l'activation, ni en obtenir un nouveau.
6. **Expiration.** La date est fixée sur le code au paiement confirmé (+ 7 jours) et affichée partout : à l'écran, dans le SMS, dans l'e-mail. Si le code n'est pas activé à J+5, l'acheteur reçoit un rappel.
7. **Nouveau code, une seule fois.** Un code expiré sans activation laisse à l'acheteur un bouton « Obtenir un nouveau code » dans « Mes paiements ». Le nouveau code vaut 7 jours à partir de sa demande, avec le même examen, la même série, les mêmes mois et le même mot. L'ancien est lié par `remplace` et ne s'active plus. Un code qui remplace déjà un autre code n'ouvre pas ce droit : à sa propre expiration, l'achat est perdu, et l'écran comme les CGU le disent. Pas de remboursement.
8. **Activation.** `_activer_acces(plan_active, user=compte du bénéficiaire, profil=enfant choisi, mois=mois)`, où `plan_active` est le plan acheté ou celui de la série corrigée (règle 3). C'est la même fonction que pour un paiement : elle active l'abonnement et les épreuves inédites (`inclut_inedit` est toujours vrai pour un plan au mois). Si l'enfant est déjà abonné à cette série, l'accès est prolongé (décision 3). Sinon, un accès s'ouvre pour elle.
9. **Mois après l'examen.** Si l'examen se rapproche entre l'achat et l'activation (14 jours au plus avec un nouveau code), on n'enlève aucun mois payé.
10. **Qui peut activer.** N'importe quelle session du compte bénéficiaire, y compris une session enfant : activer un cadeau ne dépense rien. Dans un compte à plusieurs enfants, on choisit l'enfant (même logique que `_resoudre_profil`). En session enfant, c'est le profil actif.
11. **Code au porteur.** Quiconque détient le code peut l'activer. L'écran et le SMS le disent à l'acheteur : « Envoie-le seulement à la famille de l'élève. »
12. **Remboursement.** Même règle que les CGU (paiement ferme). Il faut une clause propre au cadeau : validité de 7 jours, code au porteur, nouveau code possible une seule fois (règle 7).
13. **Commission revendeur.** `Transaction.user` est l'acheteur. La commission suit donc l'attribution de l'acheteur, au paiement, sans rien changer à `enregistrer_commission`. L'auto-achat d'un revendeur est déjà écarté.
14. **Messages.** Chaque message sur l'accès activé cite les dates de début et de fin (règle du 2026-12-02, `_phrase_acces` et `courriel.periode_en_clair`). L'acheteur est prévenu de l'activation, sans le prénom ni le compte de l'enfant.

## 4. Parcours

**Acheteur** (`/offrir`, EN `/en/give`)

1. Choisit l'examen et le nombre de mois. Peut ajouter un mot facultatif (140 caractères), affiché à l'activation.
2. Se connecte s'il ne l'est pas, par le même écran de connexion que le chemin d'achat.
3. Paie par CamPay, avec le même écran d'attente et le même garde-fou contre la double demande (`_demandes_en_attente`).
4. Voit son code (`XXXX-XXXX`), la date limite et deux boutons : « Envoyer par WhatsApp » (lien `wa.me` avec un message prêt, sans numéro imposé) et « Copier ». Il reçoit le même contenu par SMS et par e-mail.
5. Retrouve ses cadeaux dans « Mes paiements » : « Cadeau BEPC, 3 mois : à activer avant le 9 décembre » ou « activé le 4 décembre ». Un code expiré pour la première fois y porte le bouton « Obtenir un nouveau code » (règle 7).

**Bénéficiaire** (`/cadeau/XXXX-XXXX`, EN `/en/gift/XXXX-XXXX`, ou « J'ai un code » dans Mes accès)

1. Ouvre le lien et lit : « On t'offre 3 mois d'EduKora pour le BEPC », avec le mot de l'acheteur et la date limite.
2. Sans compte, il en crée un (téléphone, e-mail ou Google). Le code doit survivre à la connexion. Attention : `?rev=` est volontairement oublié à la première connexion, il ne faut pas copier ce comportement.
3. Choisit l'enfant s'il y en a plusieurs. Voit la série achetée, avec un lien discret « Ce n'est pas la bonne série ? » qui propose les autres séries du même examen (règle 3). Puis active.
4. Lit : « Ton accès « BEPC - Au mois, 3 mois » est actif du 4 décembre 2026 au 3 mars 2027. » Ses « Mes paiements » montrent une ligne « Offert », sans montant.

## 5. Ce que le code fournit déjà, et où l'on se branche

- **`Transaction`** (`payments/models.py`). `profil` est **obligatoire** et `_confirmer_succes` active l'accès tout de suite. Pour un cadeau, l'enfant n'est pas connu au paiement. Il faut donc un champ `est_cadeau` (ou un type) et un `profil` vide autorisé seulement dans ce cas, avec une contrainte en base. Dans `_confirmer_succes`, un cadeau **émet le code** au lieu d'appeler `_activer_acces`. La commission et le verrou restent au même endroit.
- **`payments/rattrapage.py`** relit les transactions en attente par `sync_status`, puis `_confirmer_succes` : un cadeau confirmé tard émet son code de la même façon.
- **`initiate_payment`** (`payments/views.py`). Mieux vaut un point d'entrée à part, `/payments/offrir/`, qui reprend `_lire_numero`, `_lire_mois`, `_demandes_en_attente`, `_refus_fournisseur` et `exiger_mode_parent` (l'acheteur dépense de l'argent). Y glisser un drapeau rendrait la vue d'abonnement plus fragile.
- **`_activer_acces`**, **`SubscriptionManager.activate_or_extend`** et **`Subscription.extend`** gèrent la prolongation et la nouvelle période (`started_at`) sans changement.
- **`_periode_payee`** : sur la transaction de l'acheteur, `periode_debut` et `periode_fin` se remplissent à l'activation, pas au paiement.
- **`_prevenir_du_paiement`** (SMS et e-mail au gabarit commun) sert au reçu de l'acheteur, au rappel J+5 et à l'avis d'activation.
- **Analytique** : nouveaux événements `cadeau_offrir_clic`, `cadeau_achete`, `cadeau_active`, `cadeau_expire`, et une ligne dans `rapport_entonnoir`.
- **Liens marqués** : le lien `/cadeau/…` porte `?src=cadeau` pour mesurer ce que le canal ramène.

## 6. Modèle de données proposé

**`CodeCadeau`** (app `payments`)

- `code` : 8 caractères sans signes ambigus (ni 0/O, ni 1/I/L), affiché `XXXX-XXXX`, unique.
- `transaction` (OneToOne, PROTECT) : l'achat qui l'a payé.
- `acheteur` (FK User), `plan`, `mois` : copiés depuis la transaction.
- `message` : facultatif, 140 caractères.
- `expire_le`.
- `active_le`, `beneficiaire` (FK User), `profil` (FK Profil), `subscription` (FK) : vides tant que le code n'est pas activé.
- `remplace` (OneToOne vers un autre `CodeCadeau`) : renseigné sur le nouveau code émis après expiration (règle 7). Un code dont `remplace` est renseigné n'ouvre plus ce droit.
- `plan_active` (FK Plan) : le plan réellement activé, différent de `plan` si la famille a corrigé la série (règle 3).
- `annule_le` et `annule_par` : réservés à l'admin (code divulgué, fraude).
- Statut déduit, jamais stocké : à activer, activé, expiré, annulé.

**`Transaction`** : `est_cadeau` (booléen), `profil` nullable, contrainte « profil renseigné, sauf cadeau ».

## 7. Sécurité et abus

- **Force brute.** Avec 31 signes sur 8 positions, il existe environ 850 milliards de codes. On limite quand même la lecture publique de `/cadeau/…` (30 par heure et par adresse IP : une famille qui partage une connexion doit pouvoir ouvrir plusieurs liens) et les essais d'activation (10 par heure et par compte). Chiffres retenus au codage le 2026-12-02, au lieu des 5 par heure prévus au départ.
- **Lecture publique minimale.** Valide ou non, examen, nombre de mois, date limite, mot. Jamais l'acheteur ni son numéro.
- **Activation atomique.** Verrou sur la ligne du code, comme `_confirmer_succes`, pour qu'un code activé deux fois en même temps n'ouvre qu'un accès.
- **Codes prépayés et revendeurs.** Le cahier des charges des revendeurs dit « jamais de stock ni de codes prépayés ». Un revendeur pourrait acheter des codes et les revendre : la limite de 3 codes à activer par acheteur (règle 1) l'en empêche à grande échelle. Elle se vérifie avec un verrou sur l'acheteur, pour que deux achats simultanés ne la franchissent pas.
- **Admin.** Une liste des codes avec recherche par acheteur, par code et par statut. Actions : annuler, émettre un nouveau code.

## 8. Interfaces et textes

- `/offrir` : réutilise le sélecteur d'examen et `SelecteurDuree`, avec le prix sans bandeau de campagne.
- Écran du code, avec partage WhatsApp et copie.
- `/cadeau/:code` et « J'ai un code » dans `AccesPage.tsx`.
- `MesPaiementsPage.tsx` : lignes « Cadeau » pour l'acheteur et « Offert » pour le bénéficiaire.
- Points d'entrée : un lien « Offrir à un élève » sur `/tarifs`, dans le pied de page et dans le message aux parents. Pas sur l'accueil de l'élève.
- Textes FR et EN. Nouveaux segments d'URL dans `frontend/src/lib/i18n/segments-url.json`, recopiés dans `backend/catalog/segments_url.json`, puis Caddy régénéré par `scripts/generer_caddy_segments.py --ecrire`.
- Aide : un article `offrir-des-mois`, et la mise à jour des articles transverses (`comment-payer`, `contenu-abonnement`, `gratuit-ou-payant`, `paiement-refuse`).
- CGU : une clause « Mois offerts ».

## 9. Mesure

- Nombre de cadeaux achetés, et part activée sous 7 jours.
- Délai entre l'achat et l'activation.
- Part des bénéficiaires nouveaux venus (compte créé pour l'activation).
- Part des bénéficiaires qui paient eux-mêmes ensuite : c'est le vrai indicateur du canal.
- Codes expirés sans activation.

## 10. Hors périmètre de la V1

- Paiement par carte (proches à l'étranger sans Mobile Money camerounais).
- Achat en lot pour une école, une association ou une entreprise (« parrainer des élèves »), à rapprocher des revendeurs.
- Cadeau programmé à une date (anniversaire, résultats).
- Envoi direct au numéro du parent par EduKora (SMS au destinataire) : l'acheteur transmet lui-même en V1.
- Transfert manuel.

## 11. Points tranchés le 2026-12-02

Les trois points restés ouverts après la première version de cette note ont été tranchés par le fondateur, dans le sens recommandé :

- **Code non activé au bout de 7 jours** : nouveau code de 7 jours, une seule fois (règle 7). Écartés : le code perdu dès la première expiration (on encaisserait sans rien fournir, alors que la confiance est le frein n°1, audit 17) et le remboursement (rien n'est automatisé pour rembourser via CamPay).
- **Série** : choisie par l'acheteur, corrigeable par la famille à l'activation, dans le même examen (règle 3). Écartée : la série figée à l'achat, qui risquait d'envoyer le cadeau dans la mauvaise série.
- **Limite** : 3 codes à activer à la fois par acheteur (règle 1). Les lots pour les écoles ou les associations se traiteront à part (§ 10).

## 12. Tests à écrire

- Le paiement d'un cadeau confirmé émet un code et n'active aucun accès. La commission revendeur de l'acheteur est enregistrée.
- Le prix ignore la campagne en cours et le crédit parrainage.
- L'activation d'un enfant non abonné ouvre l'accès et les inédites, avec les bonnes dates.
- L'activation d'un enfant déjà abonné au même examen prolonge depuis `expires_at` sans toucher `started_at`.
- Un code expiré, annulé ou déjà activé est refusé.
- Deux activations simultanées n'ouvrent qu'un accès.
- L'activation fonctionne en session enfant et refuse un profil étranger au compte.
- Le rattrapage d'une transaction cadeau confirmée tard émet le code une seule fois.
- Rappel J+5 envoyé une seule fois, et jamais pour un code activé.
- Nouveau code : accordé une fois pour un code expiré non activé, avec 7 jours à partir de la demande ; refusé pour un code encore valable, activé, annulé ou qui en remplace déjà un ; l'ancien code ne s'active plus.
- Limite : un 4ᵉ achat est refusé avant tout appel à CamPay quand 3 codes sont à activer ; un code activé, expiré ou annulé libère une place ; un code remplacé ne compte qu'une fois.
- Série : correction acceptée vers une autre série du même examen et du même pays, au même prix du mois ; refusée vers un autre examen ou quand les mois dépassent `mois_max()` ; `plan_active` est enregistré.
- Limitation des essais sur la lecture publique et sur l'activation.
- Front : parcours `/offrir`, écran du code, `/cadeau/:code` sans compte puis avec, « J'ai un code », lignes de « Mes paiements ».

## 13. Déploiement

Migrations `payments` (champ `est_cadeau`, `profil` nullable, `CodeCadeau`), reconstruction de `backend`, `caddy` et `relances` (rappel J+5), `charger_aide` (à blanc d'abord), CGU relues, puis un achat réel de 1 mois sur la prod avec un vrai numéro avant d'annoncer la fonction.
