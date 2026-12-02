from django.db import models


class EventName(models.TextChoices):
    """
    Vocabulaire fermé plutôt qu'un nom d'évènement libre - voir l'audit UX, reco 5.3 :
    "léger et respectueux de la vie privée" est ici pris au sens propre, un sink
    générique où n'importe quelle page peut loguer n'importe quoi dériverait vite vers
    du texte libre (recherches saisies, etc.), jamais l'intention. Chaque nom couvre un
    point de friction précis déjà identifié dans le rapport - à étendre au cas par cas,
    jamais en ouvrant le champ à une valeur arbitraire (voir AnalyticsEventSerializer).
    """

    SEARCH_NO_RESULTS = "search_no_results", "Recherche sans résultat"
    # Recherche globale (voir recherche/). Jamais le texte tapé (règle ci-dessous) : seulement d'où
    # elle part (`source` : palette, page) et, pour un clic, le type et le rang du résultat -
    # de quoi répondre à « la recherche est-elle utilisée, et mène-t-elle quelque part ? » avant
    # d'en faire l'entrée principale du site. Les requêtes sans résultat, elles, vivent à part,
    # agrégées (voir recherche.models.RechercheSansResultat).
    RECHERCHE_LANCEE = "recherche_lancee", "Recherche validée"
    RECHERCHE_RESULTAT_CLIQUE = "recherche_resultat_clique", "Résultat de recherche ouvert"
    PAYMENT_INITIATED = "payment_initiated", "Paiement initié"
    PAYMENT_SUCCEEDED = "payment_succeeded", "Paiement réussi"
    PAYMENT_FAILED = "payment_failed", "Paiement échoué"
    PAYMENT_TIMEOUT = "payment_timeout", "Paiement - confirmation trop longue"
    QUIZ_STARTED = "quiz_started", "Quiz démarré"
    QUIZ_COMPLETED = "quiz_completed", "Quiz terminé"
    INEDIT_TENTATIVE_STARTED = "inedit_tentative_started", "Épreuve inédite démarrée"
    INEDIT_TENTATIVE_COMPLETED = "inedit_tentative_completed", "Épreuve inédite terminée"
    PDF_SUJET_LANDING = "pdf_sujet_landing", "Arrivée depuis le PDF sujet partagé"
    PDF_SUJET_INEDIT_LANDING = "pdf_sujet_inedit_landing", "Arrivée depuis le PDF sujet d'une épreuve inédite"
    PDF_FICHE_SUJET_LANDING = "pdf_fiche_sujet_landing", "Arrivée depuis le PDF énoncé d'une fiche répétiteur"
    PDF_FICHE_CORRIGE_LANDING = "pdf_fiche_corrige_landing", "Arrivée depuis le PDF corrigé d'une fiche répétiteur"
    # Plan du jour (voir quiz.services.plan_du_jour). Le seul chiffre qui tranchera :
    # la part d'élèves qui reviennent faire une séance 7 jours après leur première,
    # soit plan_seance_terminee rapporté à plan_affiche dans le temps. PLAN_THEME_IGNORE
    # est son contre-indicateur - au-delà d'environ 30 % des séances affichées, c'est
    # que la sélection n'est pas crédible, et il faut regarder ce que les élèves
    # choisissent à la place plutôt qu'ajouter des fonctionnalités par-dessus.
    PLAN_AFFICHE = "plan_affiche", "Séance du jour affichée"
    PLAN_SEANCE_DEMARREE = "plan_seance_demarree", "Séance du jour démarrée"
    PLAN_SEANCE_TERMINEE = "plan_seance_terminee", "Séance du jour terminée"
    PLAN_VERROUILLE_CLIC = "plan_verrouille_clic", "Clic sur une séance verrouillée"
    PLAN_THEME_IGNORE = "plan_theme_ignore", "Thème proposé ignoré"
    OBJECTIF_MATIERE = "objectif_matiere", "Matière de concentration définie ou retirée"
    # Le lendemain de l'examen, l'accueil demande comment ça s'est passé : trois boutons,
    # une réponse - le seul retour qu'on ait sur ce que valait la préparation.
    EXAMEN_RESSENTI = "examen_ressenti", "Ressenti après l'examen"
    # Volumes de visiteurs, anonymes compris : seule façon de voir combien de personnes
    # regardent le prix ou ouvrent la page de paiement sans jamais se créer de compte
    # (voir analytics.funnel, qui ne peut compter que les comptes).
    TARIFS_VUS = "tarifs_vus", "Page des tarifs consultée"
    ABONNEMENT_OUVERT = "abonnement_ouvert", "Page d'abonnement ouverte"
    ONBOARDING_TERMINE = "onboarding_termine", "Questions de bienvenue terminées"
    SIMULATION_DEMARREE = "simulation_demarree", "Simulation d'une annale démarrée"
    # Habitudes de retour. APP_OUVERTE est écrit côté serveur à chaque NOUVELLE visite de
    # l'accueil (voir quiz.accueil.enregistrer_visite) : VisiteAccueil ne garde que les
    # deux dernières visites, jamais l'historique, donc seule une trace posée au fil de
    # l'eau permet de lire des rythmes de retour. QUIZ_ABANDONNE : l'élève quitte un quiz
    # en cours, le contre-indicateur de la boucle de séance. OBJECTIF_XP_CHOISI et
    # OBJECTIF_XP_ATTEINT : le rythme que l'élève se fixe et la fréquence à laquelle il le tient.
    APP_OUVERTE = "app_ouverte", "Accueil ouvert (nouvelle visite)"
    QUIZ_ABANDONNE = "quiz_abandonne", "Quiz quitté avant la fin"
    OBJECTIF_XP_CHOISI = "objectif_xp_choisi", "Objectif quotidien choisi"
    OBJECTIF_XP_ATTEINT = "objectif_xp_atteint", "Objectif quotidien atteint"
    # Partage d'un cours / d'une épreuve : la page partagée et le canal, jamais le destinataire.
    CONTENU_PARTAGE = "contenu_partage", "Contenu partagé (épreuve, cours, épreuve inédite)"
    # Guides d'aide (frontend lib/guides) : affiché, terminé jusqu'au bout, écarté. Seuls l'identifiant du guide et sa
    # version vont dans `properties` - jamais de texte saisi ni de trace d'un parcours individuel.
    GUIDE_AFFICHE = "guide_affiche", "Guide d'aide affiché"
    GUIDE_TERMINE = "guide_termine", "Guide d'aide terminé"
    GUIDE_IGNORE = "guide_ignore", "Guide d'aide écarté"
    # Mascotte (frontend components/Mascotte*) : l'élève la touche pour une autre phrase ou son rappel du jour. Seuls la surface
    # (resultat, accueil) et la situation vont dans `properties` - jamais de texte. Rapporté aux quiz terminés et aux accueils
    # ouverts, c'est la seule façon de savoir si elle est remarquée : le drapeau est global, il n'y a pas de groupe témoin.
    MASCOTTE_TOUCHEE = "mascotte_touchee", "Mascotte touchée"
    # Centre d'aide (frontend pages/Aide*, backend aide/) : article lu, jugé utile ou non, contact WhatsApp ouvert depuis l'aide.
    # Seuls le slug de l'article, la rubrique et le oui/non vont dans `properties` - jamais le texte d'une recherche
    # (les recherches sans résultat de l'aide passent par `search_no_results` avec source "aide", sans le texte).
    AIDE_ARTICLE_VU = "aide_article_vu", "Article d'aide lu"
    AIDE_ARTICLE_UTILE = "aide_article_utile", "Article d'aide jugé utile ou non"
    AIDE_CONTACT_CLIC = "aide_contact_clic", "Contact WhatsApp ouvert depuis l'aide"
    # Tarification au mois (2026-11-11) : où l'on clique sur la page des tarifs (`source` : bouton, barre mobile) et combien
    # de mois l'élève garde au moment de payer (`mois`). Sans ces deux évènements, impossible de savoir si la nouvelle règle
    # attire plus de familles que le prix unique, ni quelle durée elles choisissent. Jamais de texte, jamais d'identité.
    TARIFS_BOUTON_CLIC = "tarifs_bouton_clic", "Bouton de la page des tarifs cliqué"
    TARIFS_DUREE_CHOISIE = "tarifs_duree_choisie", "Durée choisie dans le tunnel d'abonnement"
    # Accueil visiteur (audit du 2026-11-15) : la page la plus vue du site n'était pas mesurée. ACCUEIL_BOUTON_CLIC : quel
    # bouton de la vitrine est cliqué (`cible` : corrige_gratuit, quiz, themes, exemple_corrige, inedite_vedette,
    # inedites_liste, prix, parents_payer, campagne, premiere_seance, aide, creer_compte, a_propos, whatsapp ; seance_gratuite pour la carte d'un élève
    # connecté sans abonnement). EXAMEN_CHOISI : d'où l'élève déclare son examen
    # (`source` : bandeau, hero, selecteur) et lequel (`cursus_id`). De quoi comparer deux versions du hero ; jamais de
    # texte, jamais d'identité.
    ACCUEIL_BOUTON_CLIC = "accueil_bouton_clic", "Bouton de l'accueil visiteur cliqué"
    EXAMEN_CHOISI = "examen_choisi", "Examen déclaré (bandeau ou sélecteur)"
    # Le tunnel d'achat entre la page des prix et le paiement (audit du tunnel visiteur → abonné, 2026-11-21) : c'était
    # la seule partie du parcours qui ne se mesurait pas, et celle où l'audit situe la plus grosse perte.
    # CONNEXION_CODE_DEMANDE / CONNEXION_REUSSIE : `methode` (phone, email, google) et `achat` (vrai quand on arrive des
    # prix avec un choix fait). Leur écart dit combien de codes n'arrivent pas ou ne sont pas saisis.
    # PAIEMENT_NUMERO_AFFICHE : le numéro à créditer a été montré (`operator`, `cursus_id`) ; à comparer à
    # PAYMENT_INITIATED, qui compte les déclarations. Jamais d'adresse, jamais de numéro.
    CONNEXION_CODE_DEMANDE = "connexion_code_demande", "Code de connexion demandé"
    CONNEXION_REUSSIE = "connexion_reussie", "Connexion ou création de compte réussie"
    PAIEMENT_NUMERO_AFFICHE = "paiement_numero_affiche", "Numéro à créditer affiché (paiement manuel)"
    # « Cette séance t'a aidé ? » (audit du 2026-11-25) : posée une fois par élève à partir de sa troisième séance terminée.
    # `avis` (oui, un_peu, non), `motif` pris dans une liste fermée (voir analytics.semaine), `subject_id` et `theme_id` de
    # la séance. Jamais de texte libre.
    SEANCE_AVIS = "seance_avis", "Avis après une séance"
    # Fiches EduKora : une matière ouverte (`matiere_id`, `cursus_id`) et une fiche gardée dans les notes (`fiche_id`).
    FICHE_LUE = "fiche_lue", "Fiches EduKora : matière ouverte"
    FICHE_GARDEE = "fiche_gardee", "Fiche EduKora gardée dans les notes"
    # D'où l'on vient vers les fiches (`source` : accueil, cours, corrige, quiz ; `cursus_id`, `matiere_id` hors accueil) :
    # de quoi savoir lesquels des liens servent.
    FICHE_LIEN_CLIC = "fiche_lien_clic", "Lien vers les Fiches EduKora cliqué"
    # Arrivée par un lien marqué (`?src=`, `utm_source`, ou `fbclid` pour Facebook) : `source` (un mot choisi par
    # l'équipe, ex. whatsapp-chaine), `campagne` éventuelle, `page` d'arrivée (le chemin, sans paramètres). Une fois par
    # lien cliqué ; jamais d'identifiant du visiteur. Les comptes créés ensuite portent User.provenance.
    ARRIVEE_PROVENANCE = "arrivee_provenance", "Arrivée par un lien marqué"
    # Offrir des mois à un élève (voir payments.cadeaux) : la page d'achat ouverte (`cursus_id` s'il est connu) et la page
    # d'un code ouverte par la famille (`statut` du code). Les achats et les activations se comptent sur CodeCadeau ;
    # ces deux-là disent combien de personnes regardent sans aller au bout. Jamais le code, jamais d'identité.
    OFFRIR_OUVERT = "offrir_ouvert", "Page « Offrir des mois » ouverte"
    CADEAU_OUVERT = "cadeau_ouvert", "Page d'un code cadeau ouverte"


class AnalyticsEvent(models.Model):
    """
    Un évènement produit horodaté - voir l'audit UX, reco 5.3 ("chaque décision
    produit se prend aujourd'hui à l'aveugle"). Volontairement minimal : pas de
    tiers, pas de cookie, pas d'identifiant persistant pour un visiteur anonyme
    (`user` reste NULL dans ce cas plutôt que d'inventer un identifiant de session à
    faire vivre côté client) - seulement de quoi répondre aux questions posées dans le
    rapport (recherche sans résultat, abandon de paiement, sessions de quiz commencées
    vs terminées), jamais de reconstituer le parcours individuel d'un visiteur précis.

    `properties` : contexte minimal non-identifiant (ex. {"cursus_id": 3} ou
    {"subject_code": "MATHS"}) - jamais de texte libre saisi par l'utilisateur (une
    requête de recherche, par exemple) qui pourrait s'avérer identifiant ou sensible.
    """

    name = models.CharField(max_length=30, choices=EventName.choices, db_index=True)
    user = models.ForeignKey(
        "users.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="analytics_events",
        help_text="NULL pour un visiteur anonyme - jamais d'identifiant de remplacement inventé pour ce cas.",
    )
    properties = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.get_name_display()} - {self.created_at:%Y-%m-%d %H:%M}"
