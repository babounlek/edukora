/** Miroir de users.models.AuthProvider - une manière de prouver qu'on est ce compte. */
export type AuthProvider = "phone" | "google" | "apple" | "email" | "passkey"

export interface User {
  id: number
  // Format local à 9 chiffres, pas E.164 - voir UserSerializer.get_phone_number côté
  // backend. Chaîne vide pour un compte sans numéro (inscrit via Google).
  phone_number: string
  email: string
  email_verified: boolean
  full_name: string
  pseudo: string | null
  date_joined: string
  referral_code: string
  filleuls_count: number
  // Voir subscriptions.models.solde_credit_parrainage - dépensable sur n'importe
  // quel achat futur (voir SubscribePage), pas seulement sur le cursus qui l'a
  // rapporté.
  credit_parrainage_disponible: number
  // Fournisseurs déjà rattachés, triés. Un compte en a toujours au moins un ; c'est
  // l'unicité de cette liste qui rend un compte irrécupérable en cas de perte du
  // moyen d'accès (voir ConnexionMethodsCard).
  auth_methods: AuthProvider[]
  // Ce que l'utilisateur déclare préparer (voir users.models.User.cursus_prepare) -
  // indépendant de ses abonnements : un visiteur non abonné en a un dès qu'il l'a dit.
  cursus_prepare: Cursus | null
  // Langue de l'interface et des messages - voir users.models.User.langue.
  langue: "fr" | "en"
  // null tant qu'aucun cursus n'est déclaré, ou qu'aucune session d'examen n'est
  // saisie pour ce (pays, examen) - voir ExamSession.compte_a_rebours_pour.
  compte_a_rebours: CompteARebours | null
  // Tous cursus confondus - sert au Header à masquer "Tarifs" pour qui a déjà payé.
  a_un_abonnement_actif: boolean
  // Le profil ACTIF a un abonnement en cours sur son examen (voir UserSerializer.get_abonne_profil_actif) : décide s'il se
  // voit encore proposer d'autres examens, à la différence du drapeau du compte entier ci-dessus.
  abonne_profil_actif: boolean
  // Rappel quotidien de la séance par e-mail (voir relances.services) : jamais actif sans
  // e-mail confirmé, et jamais activé d'office.
  rappels_actifs: boolean
  // L'élève a écarté l'invitation à les activer : on ne la lui représente plus.
  rappels_invite_refusee: boolean
  // Bilan de la semaine envoyé chaque dimanche au titulaire du compte (voir
  // relances.bilan_parent) : même règle d'e-mail confirmé, et réservé au mode parent.
  bilan_parent_actif: boolean
  // L'enfant actif pour cette requête (voir users.profils.profil_actif) - jamais null
  // pour un compte normalement créé, voir sa docstring côté backend.
  profil_actif: Profil
  pin_parent_actif: boolean
  session_restreinte: boolean
}

/** Une étape de la séance du jour - voir quiz.services._construire_etapes. */
// `cle` : identifiant stable renvoyé au serveur à l'ouverture ; `ouverte` : l'élève a déjà
// ouvert cette étape (le quiz : sa session est lancée). Voir quiz.services.cle_etape.
export type EtapeSeance = EtapeSeanceContenu & { cle: string; ouverte: boolean }

type EtapeSeanceContenu =
  | { type: "cours"; libelle: string; slug: string; titre: string; duree_min: number }
  | {
      type: "exercice"
      libelle: string
      // Permet de marquer l'exercice comme fait a la cloture de la seance (voir
      // terminer_seance) - sans quoi la file d'entrainement le reproposerait.
      exercise_id: number
      lesson_slug: string
      lesson_title: string
      lesson_year: number | null
      numero_exercice: string | null
      duree_min: number
    }
  | { type: "quiz"; libelle: string; mode: ModeQuiz; n: number; duree_min: number }

/** Ce que renvoie une séance verrouillée (voir quiz.views._etape_verrouillee côté
 * backend) : la structure du parcours - quel type d'étape, combien de temps - sans
 * rien qui identifie ou ouvre le contenu précis derrière le paywall. */
export interface EtapeSeanceVerrouillee {
  type: "cours" | "exercice" | "quiz"
  libelle: string
  duree_min: number
}

export interface Seance {
  id: number
  origine: "REVISION_DUE" | "LECTURE_EN_COURS" | "DIAGNOSTIC" | "PARCOURS"
  origine_display: string
  subject: Subject | null
  theme: { id: number; name: string } | null
  savoir: { id: number; intitule: string } | null
  duree_estimee_min: number
  // Temps que l'élève s'est donné, et les choix possibles. Un plafond : la durée
  // réelle ci-dessus peut être inférieure quand le contenu manque.
  budget_minutes: number
  budgets_possibles: number[]
  nb_etapes: number
  // Quand `verrouillee`, chaque étape est réduite à EtapeSeanceVerrouillee (type +
  // durée, sans `cle`/`ouverte` ni rien qui ouvre le contenu) - voir _serialiser_seance.
  // `seance.verrouillee` dit sans ambiguïté laquelle des deux formes s'applique.
  etapes: EtapeSeance[] | EtapeSeanceVerrouillee[]
  // "tombé dans 8 des 10 dernières épreuves" - null si le thème n'est jamais tombé,
  // ou si la séance n'en cible pas (calibrage).
  // `annees` : les années réellement concernées, pour que "tombé dans 11 des 21
  // dernières épreuves" soit vérifiable plutôt qu'à croire sur parole.
  frequence: { occurrences: number; epreuves_total: number; annees: number[] } | null
  // Pourquoi cette séance-là : des faits déjà en base (coefficient transcrit, date du
  // ratage, thème jamais travaillé), jamais une reformulation de l'intention. Le
  // `code` pilote l'icône, le texte vient du serveur qui seul a les chiffres.
  raisons: { code: string; texte: string }[]
  // Échéance de révision de ce thème (paliers Leitner), quand il y en a une. Null
  // quand le thème n'est pas dans la file : annoncer une révision serait faux.
  prochaine_revision: string | null
  // Profondeur disponible derriere l'etape d'entrainement : la seance n'en propose
  // qu'un ou deux par budget de temps, pas par manque de contenu.
  exercices_total: number
  statut: "PROPOSEE" | "TERMINEE"
  // Résultat du quiz de la séance, une fois la session terminée - null quand il n'y a
  // rien à noter (voir quiz.services.score_de_la_seance).
  score: { reussies: number; total: number } | null
  verrouillee: boolean
}

/** Réponse de GET /quiz/plan-du-jour/ - voir quiz.views.plan_du_jour_view. */
export interface PlanDuJour {
  etat: "cursus_inconnu" | "examen_passe" | "rien_a_proposer" | "deja_fait_aujourdhui" | "plan_pret"
  cursus: Cursus | null
  compte_a_rebours: CompteARebours | null
  seance: Seance | null
  // Absent quand aucun cursus n'est déclaré : il n'y a alors pas de semaine à compter.
  seances_cette_semaine?: number
  xp?: EtatXp
  // Voir quiz.models.ObjectifMatiere : la matière que l'élève a choisie pour la semaine.
  objectif_matiere?: ObjectifMatiereChoisi | null
  // Matières qu'on peut choisir (celles qui ont un quiz sur ce cursus).
  matieres_objectif?: { id: number; label: string }[]
  serie?: SerieDeJours
  /** Séance du jour faite : ce qui sera dû demain (thèmes en révision, cartes), voir quiz.services.apercu_de_demain. */
  demain?: { themes: { theme: string; subject_label: string }[]; themes_total: number; cartes: number }
}

/** Voir quiz.serie : jours de suite avec une séance terminée, un jour de repos pardonné par
 * semaine. */
export interface SerieDeJours {
  jours: number
  record: number
  actif_aujourdhui: boolean
  // Un jour de repos a été pardonné dans les 7 derniers jours.
  repos_pris: boolean
  // La semaine civile en cours, lundi à dimanche (voir quiz.serie.semaine_courante).
  semaine?: JourDeSemaine[]
}

export interface JourDeSemaine {
  // AAAA-MM-JJ, jour local.
  date: string
  fait: boolean
  aujourdhui: boolean
}

/** Voir quiz.xp : où en est le profil aujourd'hui. L'XP récompense la maîtrise, pas le volume. */
/** Le niveau d'un profil d'après son XP cumulée (voir quiz.xp.niveau_du_profil) : le rang seulement, les noms sont côté interface. */
export interface NiveauXp {
  rang: number
  xp_total: number
  seuil: number
  /** null au sommet. */
  seuil_suivant: number | null
}

/** « Où partent tes points » (R23) : le cumul des causes de perte déclarées sur les dernières copies rendues. */
export interface PertesCumulees {
  copies: number
  total_perdu: number
  causes: { cause: string; libelle: string; points: number; part: number }[]
}

export type MotifSignalement = "REPONSE_FAUSSE" | "ENONCE_CONFUS" | "FIGURE" | "HORS_PROGRAMME" | "AUTRE"

/** Une carte de révision (R18, voir quiz.cartes) : la règle d'un cours ou l'une de ses erreurs classiques. */
/** Une matière du bulletin prévisionnel (R15) : une fourchette, ou la raison pour laquelle il n'y en a pas encore. */
export interface MatiereNoteEstimee {
  subject_id: number
  subject_label: string
  subject_code: string
  coefficient?: number | null
  statut: "estimee" | "pas_assez" | "sans_donnees"
  bas?: number
  haut?: number
  calibre?: boolean
  examens_blancs?: number
  reponses?: number
  reponses_min?: number
  couverture_pct?: number
  couverture_min_pct?: number
  themes_rentables?: { theme: string; points: number; reponses: number }[]
}

export interface NoteEstimee {
  actif: boolean
  /** Visible du personnel seulement, pour relire la méthode : l'élève ne le voit pas encore. */
  relecture?: boolean
  matieres?: MatiereNoteEstimee[]
  moyenne?: { bas: number; haut: number; matieres: number; total: number } | null
}

/** Un paquet de « Mes cartes » : un cours dont l'élève a déjà revu au moins une carte. */
export interface PaquetCartes {
  slug: string
  titre: string
  total: number
  revues: number
  dues: number
  prochaine: string | null
}

export interface CarteRevision {
  cle: string
  type: "regle" | "erreur"
  recto: string
  verso: string
  etat: "nouvelle" | "a_revoir" | "planifiee"
  due_at: string | null
  /** Présent dans la liste des cartes dues, toutes matières. */
  cours?: { slug: string; titre: string }
}

/** Où en est l'élève du défi de la semaine de son cursus (R17, voir inedit.defi). `bande` : seulement le dimanche, jamais un rang. */
export interface BandeDefi {
  disponible: boolean
  bande: "quart" | "moitie" | null
}

export interface DefiSemaine {
  epreuve_id: number
  slug: string
  titre: string
  duree_minutes: number | null
  debut: string
  fin: string
  jours_restants: number
  releve: boolean
  resultat_ouvert: boolean
  bande: BandeDefi | null
  precedent: { titre: string; bande: BandeDefi } | null
}

/** Un jalon d'étude de « Mes réussites » (voir quiz.reussites) : `valeur` est plafonnée à `cible`. */
export interface Jalon {
  code: string
  famille: "quiz" | "themes" | "cartes" | "erreurs" | "examens" | "defis" | "serie"
  cible: number
  valeur: number
  obtenu: boolean
}

export interface Reussites {
  niveau: NiveauXp
  jalons: Jalon[]
  /** Code du jalon pas encore atteint le plus proche de l'être (voir quiz.reussites), null quand tous le sont. */
  prochain: string | null
  serie: { actuelle: number; record: number; repos_pris: boolean }
}

export interface EtatXp {
  xp: number
  objectif: number
  atteint: boolean
  objectifs_possibles: number[]
  niveau?: NiveauXp
}

/** Voir relances.views.paiement_a_reprendre_view. */
export interface PaiementAReprendre {
  a_reprendre: boolean
  /** Un paiement validé après coup vient d'être confirmé à cette lecture : l'accès est ouvert. */
  acces_active?: boolean
  montant?: number
  cursus_id?: number
  statut?: "PENDING" | "FAILED"
  depuis?: string
}

export interface ObjectifMatiereChoisi {
  subject: number
  label: string
  // AAAA-MM-JJ, dernier jour inclus.
  jusqu_au: string
}

/** Voir catalog.models.ExamSession.compte_a_rebours_pour. */
export interface CompteARebours {
  // AAAA-MM-JJ.
  date_examen: string
  jours_restants: number
  // Ex. "BAC 2027" - porte l'année réellement décomptée, estimée ou non.
  session_label: string
  // Vrai quand la date officielle n'est pas encore saisie et qu'on a décalé la
  // dernière session connue : à n'afficher qu'au mois, jamais au jour.
  estimee: boolean
}

export interface Series {
  id: number
  code: string
  label: string
}

export interface Country {
  id: number
  code: string
  label: string
  dial_code: string
  currency: string
  has_lessons: boolean
}

export interface Subject {
  id: number
  code: string
  label: string
  country: Country
  /** Langue d'enseignement de la matière (le GCE est en anglais). */
  langue?: "fr" | "en"
  /** Code de la matière jumelle de l'autre sous-système (affichage seulement, voir lib/discipline.ts). */
  equivalent_code?: string
  /** Nombre de cours publiés dans cette matière. Servi par /catalog/subjects/ seul
   * (voir SubjectListSerializer côté backend) - absent des Subject imbriqués dans un
   * Cours ou une Épreuve, d'où l'optionnalité. */
  cours_count?: number
  /** Nombre de questions de quiz VALIDE disponibles. Servi par /quiz/subjects/ seul
   * (voir SubjectWithQuizCountSerializer côté backend), affiché même sans abonnement
   * actif - voir project_gating_non_abonne_quiz_parcours. */
  nb_questions?: number
  /** Thème jouable en entier sans abonnement (voir CompetenceItem.est_vitrine côté
   * backend), null si cette matière n'a pas de thème vitrine curé. Servi par
   * /quiz/subjects/ seul, comme nb_questions. */
  vitrine_theme_id?: number | null
  /** Questions de cette matière déjà répondues par le profil actif DANS LE TOUR EN COURS : repart à zéro quand
   * le tour est terminé (voir nb_tours). Servi par /quiz/subjects/ seul. */
  nb_vues?: number
  /** Tours complets déjà terminés dans cette matière. Servi par /quiz/subjects/ seul. */
  nb_tours?: number
}

export interface Pays {
  code: string
  label: string
}

export interface Cursus {
  id: number
  country: Country
  examen: string
  examen_display: string
  series: Series | null
  // Langue du contenu de l'examen (GCE : en, tout le reste : fr) - voir lib/cursusLangue.ts.
  langue: "fr" | "en"
  // Le segment d'URL de la page de l'examen (/cm/examens/<slug>) ; présent quand l'API le fournit.
  slug?: string
}

/** Un examen qui a sa page d'atterrissage (GET /catalog/examens/<pays>/). */
export interface ExamenLien {
  cursus_id: number
  slug: string
  libelle: string
  nb_epreuves: number
}

/** La page d'un examen (GET /catalog/examens/<pays>/<slug>/) : des chiffres et des titres, jamais un corrigé. */
export interface ExamenPageData {
  slug: string
  country: string
  cursus_id: number
  libelle: string
  examen_display: string
  langue: "fr" | "en"
  nb_epreuves: number
  nb_epreuves_libres: number
  nb_cours: number
  nb_matieres: number
  annee_min: number | null
  annee_max: number | null
  matieres: { label: string; n: number }[]
  epreuves: { slug: string; title: string; year: number | null; matiere: string; libre: boolean }[]
  textes: { titre: string; description: string; intro: string }
}

export interface Tag {
  id: number
  name: string
}

/** Matières que passe le profil actif (GCE : pas de séries) - voir quiz.views.matieres_view. */
export interface MatieresChoix {
  /** Ids choisis ; vide = toutes les matières du cursus. */
  choisies: number[]
  /** Préférence d'affichage « voir seulement mes matières » (distincte de l'inscription) ; vrai par défaut. */
  seulement_mes_matieres?: boolean
  /** BEPC, Probatoire, BAC : la série fixe l'essentiel, l'écran part de tout coché (voir quiz.matieres.serie_fixe). */
  serie_fixe?: boolean
  /** Les listes sont réellement réduites : interrupteur actif ET un choix qui recoupe du contenu sur cet examen. */
  affichage_restreint?: boolean
  /** Nombre de matières montrées quand `affichage_restreint`. */
  nb_affichees?: number
  disponibles: { id: number; code: string; label: string }[]
  /** Règles d'inscription du GCE Board pour ce niveau ; null hors branche générale du GCE (voir quiz.matieres). */
  regles?: ReglesInscription | null
  /** Toutes les matières du Board à ce niveau (couvertes ou non par EduKora) ; vide hors GCE général. */
  officielles?: MatiereOfficielle[]
  /** Écarts du choix enregistré aux règles : jamais un refus. */
  avertissements?: AvertissementInscription[]
}

export interface ReglesInscription {
  minimum: number | null
  maximum: number | null
  /** Codes des matières exigées à l'inscription. */
  obligatoires: string[]
  /** Code de la matière qui doit être la dernière quand on en passe le maximum (Religious Studies au O Level). */
  derniere: string | null
}

export interface MatiereOfficielle {
  id: number
  code: string
  label: string
  /** Code du jury (ex. « 0510 »). */
  code_officiel: string | null
  /** EduKora a du contenu sur cette matière à ce niveau. */
  couverte: boolean
  obligatoire: boolean
}

export interface AvertissementInscription {
  code: "minimum" | "maximum" | "obligatoire" | "derniere_matiere"
  attendu?: number
  actuel?: number
  /** Code de la matière concernée (obligatoire, derniere_matiere). */
  matiere?: string
}

export interface Temoignage {
  id: number
  auteur_nom: string
  auteur_description: string
  contenu: string
  note: number | null
}

/** Ce que l'application peut encore demander comme avis à la personne connectée (voir catalog.avis côté backend). */
export interface EtatAvis {
  /** Le profil actif peut donner son avis d'élève : trois quiz terminés, pas encore d'avis, pas un compte invité. */
  eleve: boolean
  /** Le titulaire du compte peut donner son avis de parent. */
  parent: boolean
  /** Prénom du profil actif, proposé à l'élève ; vide s'il n'en a pas saisi. */
  prenom: string
  /** L'examen préparé, tel qu'il sera affiché sous l'avis (« BAC - Série D »). */
  examen: string
}

export interface AvisEnvoye {
  origine: "ELEVE" | "PARENT"
  note: number
  contenu: string
  prenom: string
  /** La case « j'accepte que mon avis soit affiché » : sans elle, l'avis reste interne. */
  consentement: boolean
  langue: string
}

/** L'accueil visiteur en un appel (voir catalog.accueil_api côté backend) : les totaux des listes et les témoignages publiés. */
export interface AccueilVitrine {
  epreuves: number
  cours: number
  /** Fiches EduKora publiées du pays, dans la langue de l'interface, chacune comptée une fois. */
  fiches: number
  temoignages: Temoignage[]
}

export interface PlatformStats {
  corriges_disponibles: number
  cours_disponibles: number
  pays_actifs: number
}

/** Une vraie question QCM d'une épreuve en accès libre, pour la carte « Exemple de question » de /quiz. Texte brut. */
export interface QuestionExemple {
  question: string
  choix: { lettre: string; texte: string }[]
  reponse_correcte: string
  numero: string
  epreuve: { slug: string; title: string }
}

export interface CursusContenu {
  corriges: number
  cours: number
  questions_quiz: number
  epreuves_inedites: number
  matieres: number
}

export type EpreuveType = "FICHE" | "CORR" | "SUJET"

export interface EpreuveRelatedCours {
  id: number
  slug: string
  titre: string
  has_access: boolean
}

// "INEDITE" est une valeur synthétique (jamais stockée sur une Lesson) qui n'existe
// qu'au niveau de la sérialisation du catalogue fusionné - voir
// catalog.inedit_bridge.epreuve_inedite_catalogue_payload côté backend.
export type Origine = "OFFICIEL" | "BLANC" | "ETABLISSEMENT" | "AUTRE" | "INEDITE"
export type NatureEpreuve = "THEORIQUE" | "PRATIQUE"

export interface Epreuve {
  id: number
  // "inedite" = EpreuveInedite fondue dans le même catalogue que les Lesson
  // classiques (voir catalog.views.LessonListView.list) - plusieurs champs
  // classique-only (lesson_type, year, coefficient, sujet_pdf_url, related_cours)
  // n'ont alors aucun sens et valent null/[]/"" plutôt que d'exiger une union
  // discriminée sur tous les composants qui consomment ce type. slug fait exception :
  // renseigné des deux côtés (voir EpreuveInedite.slug, motif SEO/partage).
  kind: "classique" | "inedite"
  slug: string | null
  title: string
  subject: Subject
  cursus: Cursus[]
  lesson_type: EpreuveType | null
  lesson_type_display: string
  year: number | null
  duree_epreuve: string
  // Durée indicative en minutes (Blueprint.duree_minutes) - toujours null côté
  // classique, seule source de durée pour une épreuve inédite (duree_epreuve, le
  // champ classique, reste toujours vide pour elle).
  duree_minutes: number | null
  coefficient: string
  // GCE : « Paper 2 » et code de matière du jury (« 0570 ») - absents des épreuves francophones.
  numero_paper?: number | null
  code_matiere_officiel?: string
  // « SUJET_1 » / « SUJET_2 » et son libellé (« Sujet 1 ») : versions alternatives d'un même examen officiel.
  // Vides quand une seule version existe ; absents des inédites.
  variante_sujet?: "SUJET_1" | "SUJET_2" | ""
  variante_sujet_display?: string
  origine: Origine
  origine_display: string
  etablissement: string
  // Organisme qui ORGANISE l'examen ("Office du Baccalauréat du Cameroun", "MINESEC",
  // "Edukora" pour une épreuve inédite), à distinguer de `etablissement` qui dit où
  // l'épreuve a été composée. Vide quand l'information n'est pas disponible.
  institution: string
  nature_epreuve: NatureEpreuve | ""
  nature_epreuve_display: string
  // Absents des LISTES (catalogue, recherche, accueil : voir catalog.serializers.LessonListeSerializer), qui ne les
  // affichent pas et qu'ils alourdissaient de plus de 70 % ; présents sur les fiches détail.
  themes?: Tag[]
  has_access: boolean
  is_read: boolean
  est_vitrine: boolean
  /** Mini-inédite : 2 exercices, chrono court, réservée aux abonnés du cursus (voir EpreuveInedite.est_mini). */
  est_mini?: boolean
  created_at: string
  exercises_count: number
  related_cours?: EpreuveRelatedCours[]
  sujet_pdf_url: string | null
  // Toujours false côté classique (déjà couvert par sujet_pdf_url, public) - seule une
  // épreuve inédite expose un sujet PDF téléchargeable via un endpoint gated (voir
  // downloadSujetPdf).
  sujet_pdf_disponible: boolean
  // Énoncé de la toute première question, en aperçu public - jamais le sujet entier
  // (contrairement à EpreuvePreview.preview_markdown côté classique, voir
  // catalog.inedit_bridge._apercu_enonce). Toujours null côté classique et dans le
  // catalogue fusionné (liste) - seulement renseigné sur la fiche détail d'une
  // épreuve inédite (voir getEpreuveInedite).
  apercu_enonce_markdown: string | null
  // Numéro de l'exercice dont provient apercu_enonce_markdown (ExerciceInedite.
  // numero_exercice, ex. "1") - même règle de présence que ce dernier (null si pas
  // d'aperçu). Affiché en référence sous l'aperçu, voir EpreuveInediteDetailPage.tsx.
  apercu_numero_exercice: string | null
  // Copie non rendue de l'élève connecté sur cette épreuve inédite - uniquement sur la
  // fiche détail (voir inedit.views.epreuve_inedite_detail), absent de la liste. null
  // pour un visiteur ou quand rien n'est engagé.
  tentative_en_cours?: TentativeEnCours | null
  // Où en est l'élève connecté de cette épreuve inédite (liste ET fiche) : null si jamais
  // ouverte ou visiteur. Alimente « Faite · 12/20 » et « Reprendre » sur les cartes.
  mes_tentatives?: MesTentatives | null
}

export interface MesTentatives {
  en_cours: boolean
  nb_terminees: number
  // Note de la copie au meilleur taux (pas aux meilleurs points bruts) - null tant qu'aucune
  // copie rendue n'a de note.
  meilleure_note: number | null
  bareme: number | null
}

/** Résumé d'une copie d'épreuve inédite entamée : de quoi proposer « Reprendre » sur la fiche. */
export interface TentativeEnCours {
  id: number
  started_at: string
  // Renseigné seulement si le chrono a été lancé ; `echeance` est alors l'heure où la
  // copie sera rendue d'office.
  exam_mode_started_at: string | null
  echeance: string | null
  mode_papier: boolean
  traitees: number
  total: number
}

export interface EpreuveHeader {
  matiere: string
  serie: string | null
  /** "Série C" / "Séries C, D et E" - le mot déjà accordé côté API. */
  serie_libelle?: string | null
  examen: string | null
  annee: number | null
  duree: string | null
  coefficient: string | null
  paper?: number | null
  code_matiere?: string | null
  origine: string | null
  etablissement: string | null
  // Organisme organisateur - null quand il n'est pas connu (examen blanc sans
  // organisateur identifié, pays dont le référentiel n'est pas encore renseigné).
  institution: string | null
  // Théorique/Pratique - null quand cette distinction n'existe pas pour la matière ou
  // n'a pas pu être déterminée (jamais deviné à l'ingestion, voir NatureEpreuve).
  nature: string | null
  pays: Pays
}

/** Un QCM d'annale lu en ligne (R19/D3) : la bonne lettre est servie avec le corrigé, jamais dans l'aperçu public. */
export interface QcmEpreuve {
  id: number
  numero: string
  enonce_markdown: string
  choix: { lettre: string; texte: string }[]
  reponse_correcte: string
}

export interface EpreuveExercise {
  // Identifiant reel de l'Exercise - present en lecture abonnee, absent des apercus
  // publics et des epreuves inedites. Ce qui permet de valider sa resolution.
  id?: number
  // Declare par l'eleve a la fin du corrige (voir access.ExerciceFait).
  fait?: boolean
  // Part de l'exercice qu'il declare avoir reussie, en % (voir PartReussie) ; null s'il ne s'est pas note.
  part_reussie?: number | null
  numero_exercice: string
  // Libellé de l'exercice extrait de son en-tête d'énoncé ("Exercice 1 : Chimie
  // organique") - chaîne vide quand l'épreuve source n'en portait aucun, le sommaire
  // retombe alors sur "Exercice {numero_exercice}". Barème retiré du titre, exposé à
  // part dans points ("5"), lui aussi vide quand inconnu. Voir
  // catalog.rendering._exercise_titre_et_points.
  titre: string
  points: string
  // Pile de repères de groupe (Partie/section romaine/matière) à laquelle appartient
  // l'exercice, du plus englobant au plus précis ("Partie A", "I. Activités
  // Numériques") - [] pour la grande majorité des épreuves (aucun groupe détecté),
  // auquel cas EpreuveSommaire affiche un sommaire plat, inchangé. Voir
  // catalog.rendering._exercise_group_paths/_simplify_group_label.
  groupes: string[]
  // Référence de l'exercice ("**Exercice 1 (6 points)**") + préambule partagé par
  // ses sous-questions - toujours affiché, même en lecture directe du corrigé (voir
  // EpreuveReaderPage). Distinct de enonce_markdown, qui ne porte plus que les
  // énoncés des sous-questions (repliés par défaut derrière EnonceToggle).
  enonce_intro_markdown: string
  enonce_markdown: string
  corrige_markdown: string
  /** Les QCM de l'exercice, cliquables avant le corrigé ; absent des aperçus publics et des épreuves inédites. */
  qcm?: QcmEpreuve[]
}

export interface EpreuveContent {
  id: number
  title: string
  content_markdown: string
  // Consigne(s) valables pour l'épreuve ENTIÈRE ("le candidat traitera un seul sujet
  // au choix", "l'épreuve comporte deux parties indépendantes") - chaîne vide la
  // plupart du temps (rare dans le corpus). Affichée une seule fois, avant le
  // sommaire/premier exercice - jamais dans `exercises`, voir EpreuveExercise.
  introduction_markdown: string
  // Les mêmes consignes de choix, structurées (voir catalog.choix) - [] quand tout est obligatoire.
  regles_choix?: RegleChoix[]
  // Vide pour un contenu non sectionné (ex. FICHE) - la page de lecture retombe
  // alors sur content_markdown tel quel plutôt que d'afficher un article vide.
  exercises: EpreuveExercise[]
  header: EpreuveHeader
  lesson_type: EpreuveType
  sujet_pdf_url: string | null
}

/**
 * Un exercice du sujet public : l'énoncé complet (préambule inclus), jamais le moindre
 * champ de corrigé - voir catalog.rendering.lesson_preview_exercises, servi par une vue
 * AllowAny. Distinct de EpreuveExercise, réservé à la lecture abonnée.
 */
export interface EpreuvePreviewExercise {
  numero_exercice: string
  titre: string
  points: string
  // Voir EpreuveExercise.groupes - même mécanique, exposée aussi côté sujet public.
  groupes: string[]
  enonce_markdown: string
}

export interface EpreuvePreview {
  id: number
  title: string
  preview_markdown: string
  // Voir EpreuveContent.introduction_markdown - même consigne d'épreuve, exposée
  // aussi côté sujet public (jamais de corrigé dedans, uniquement la consigne).
  introduction_markdown: string
  regles_choix?: RegleChoix[]
  // Le même sujet découpé par exercice - vide pour une Lesson sans Exercise (FICHE...),
  // la fiche retombe alors sur preview_markdown tel quel.
  exercises: EpreuvePreviewExercise[]
  header: EpreuveHeader
}

export interface CoursApercuContenu {
  has_exemple_resolu: boolean
  exercices_count: number
}

export interface Cours {
  id: number
  slug: string
  titre: string
  subject: Subject
  cursus: Cursus[]
  sous_theme: string
  duree_estimee_min: number | null
  tags: Tag[]
  has_access: boolean
  is_read: boolean
  // Gratuit dès qu'au moins une épreuve source de ce cours est elle-même vitrine
  // (voir catalog.Cours.est_vitrine côté backend) - distinct de has_access, qui vaut
  // aussi true pour un abonné payant. Sert uniquement à afficher "Gratuit" plutôt
  // qu'à décider l'accès : has_access reste la seule source de vérité pour ça.
  est_vitrine: boolean
  apercu_contenu: CoursApercuContenu
  /** Le cours fait partie de ceux qui tombent le plus souvent à l'examen (quart supérieur de sa
   * matière, voir catalog.FrequenceCours) : null pour tous les autres. Son absence ne veut jamais dire
   * « sans importance » - matière non classée, thème rare ou cours sans thème. */
  tombe_souvent?: CoursTombeSouvent | null
  created_at: string
}

export interface CoursTombeSouvent {
  frequence_pct: number
  nb_epreuves: number
  nb_sessions: number
  /** Le thème dont le cours hérite cette fréquence. */
  theme: string
}

export interface CoursHeader {
  matiere: string
  serie: string | null
  /** "Série C" / "Séries C, D et E" - le mot déjà accordé côté API. */
  serie_libelle?: string | null
  sous_theme: string | null
  duree_estimee_min: number | null
  pays: Pays
}

export interface CoursSectionAccroche {
  type: "accroche"
  body_markdown: string
}

export interface CoursSectionPrerequisItem {
  label: string
  cours_slug: string | null
}

export interface CoursSectionPrerequis {
  type: "prerequis"
  items: CoursSectionPrerequisItem[]
}

export interface CoursSectionRegleVariante {
  nom: string | null
  quand_utiliser: string | null
  body_markdown: string
}

export interface CoursSectionRegle {
  type: "regle"
  titre: string
  body_markdown: string
  formule_markdown: string | null
  variantes: CoursSectionRegleVariante[]
}

export interface CoursSectionExempleResoluEtape {
  numero: string | number | null
  action: string | null
  justification: string | null
  resultat_markdown: string | null
  // Rempli seulement pour une étape fournie en chaîne nue (numero/action/justification
  // alors tous null) - voir catalog.rendering._build_exemple_resolu_section_data.
  body_markdown: string | null
}

export interface CoursSectionExempleResolu {
  type: "exemple_resolu"
  enonce_markdown: string
  etapes: CoursSectionExempleResoluEtape[]
  conclusion_markdown: string | null
}

export interface CoursSectionErreurItem {
  erreur_markdown: string
  pourquoi_faux: string | null
  correction_markdown: string | null
}

export interface CoursSectionErreursClassiques {
  type: "erreurs_classiques"
  items: CoursSectionErreurItem[]
}

export interface CoursSectionExerciceItem {
  numero: string | number | null
  difficulte: string | null
  enonce_markdown: string
  solution_markdown: string | null
}

export interface CoursSectionExercicesApplication {
  type: "exercices_application"
  items: CoursSectionExerciceItem[]
  /**
   * true pour un lecteur sans abonnement : le serveur a REMPLACÉ la section par ce marqueur (jamais le texte des
   * exercices) - tout cours est libre en lecture, ses exercices d'application seuls sont payants.
   */
  verrouille?: boolean
  nb_exercices?: number; nb_corriges?: number
  difficultes?: string[]
}

export interface CoursSectionSynthese {
  type: "synthese"
  body_markdown: string
}

export type CoursSectionData =
  | CoursSectionAccroche
  | CoursSectionPrerequis
  | CoursSectionRegle
  | CoursSectionExempleResolu
  | CoursSectionErreursClassiques
  | CoursSectionExercicesApplication
  | CoursSectionSynthese

export interface CoursContent {
  id: number
  title: string
  content_markdown: string
  sections: CoursSectionData[]
  /** Les exercices d'application sont-ils lisibles par ce lecteur (abonnement actif sur le cursus du cours) ? */
  exercices_acces?: boolean
  header: CoursHeader
}

export interface CoursPreview {
  id: number
  title: string
  preview_markdown: string
  sections: CoursSectionData[]
  header: CoursHeader
}

// Formes allégées, pas Epreuve/Cours au complet : /access/progression/ liste TOUT
// l'historique de lecture d'un utilisateur (aucune pagination), et seuls
// id/slug/title(ou titre)/subject.country.code y sont réellement lus - voir
// "Reprendre ma lecture" sur CataloguePage.tsx/CoursListPage.tsx et "Ma progression"
// sur AccountPage.tsx (backend : access.views._LessonProgressionSerializer /
// _CoursProgressionSerializer, qui n'exposent plus les champs coûteux du catalogue
// complet - exercises_count, related_cours, has_access... - inutiles ici).
export interface ProgressionEpreuve {
  id: number
  slug: string | null
  title: string
  subject: { country: { code: string } }
}

export interface ProgressionCours {
  id: number
  slug: string
  titre: string
}

export interface Progression {
  lessons: ProgressionEpreuve[]
  cours: ProgressionCours[]
}

/** MENSUEL : la formule vendue depuis le 2026-11-11, 30 jours par mois choisi à l'achat. JUSQUA_EXAMEN : l'ancienne formule, plus en vente. */
export type DureeMode = "FIXE" | "JUSQUA_EXAMEN" | "MENSUEL"

export type ProductType = "ABONNEMENT" | "ADDON_REPETITEUR"

/** Promotion temporaire sur l'abonnement (voir subscriptions.models.Campagne). */
export interface Campagne {
  id: number
  nom: string
  /** Version anglaise du nom ; vide = on garde `nom`. */
  nom_en: string
  pourcentage: number
  debut: string
  /** Date limite : au-delà, le prix normal est facturé. */
  fin: string
}

/** `GET /subscriptions/campagne/` : la campagne ouverte, avec les prix du premier enfant. */
export interface CampagneEnCours extends Campagne {
  prix: number
  prix_reference: number
  /** Vide = tous les cursus. */
  cursus: number[]
}

export interface Plan {
  id: number
  name: string
  cursus: Cursus
  product_type: ProductType
  price: number
  duration_mode: DureeMode
  duration_days: number
  effective_duration_days: number
  effective_price: number
  /** Prix sans la campagne (à barrer) ; égal à `effective_price` hors campagne. */
  prix_reference: number
  /** La campagne qui fait réellement baisser CE prix, sinon null. */
  campagne: Campagne | null
  inclut_inedit: boolean
  /** Combien de mois s'achètent en une fois : ceux qui restent jusqu'à la fin de l'examen (1 pour un plan qui ne se vend pas au mois). */
  mois_max: number
}

/** L'enfant pour qui un abonnement est payé - voir users.models.Profil. */
export interface Profil {
  id: number
  prenom: string
  ordre: number
  pin_actif: boolean
  connexion_active: boolean
}

export interface Subscription {
  id: number
  cursus: Cursus
  profil: Profil
  started_at: string
  expires_at: string
  is_active: boolean
  plan_name: string | null
  duration_mode: DureeMode
}

export interface ThemeFrequent {
  id: number
  tag: string
  nb_epreuves: number
  frequence_pct: number
  // false = aucune CompetenceItem pour ce thème sur ce cursus (couverture Quiz
  // incomplète, voir la campagne de rattachement au référentiel) - le bouton "Quiz"
  // doit se désactiver plutôt que mener à une session vide.
  quiz_disponible: boolean
  // Avancement du profil connecté dans le quiz de ce thème (voir lib/progressionQuiz.ts) : 0 pour un
  // visiteur ou un thème sans question.
  quiz_total?: number
  quiz_vues?: number
  quiz_tours?: number
  /** R20 : les années où ce thème est tombé (croissantes), le niveau de l'élève dessus (null : jamais tenté ou visiteur) et
   * le cours à lire (null : aucun cours rattaché). */
  annees?: number[]
  maitrise?: { taux: number; nb_reponses: number; niveau: NiveauTheme | null } | null
  cours_slug?: string | null
  /** R6 : le chapitre du programme officiel (savoir) auquel se rattache ce thème ; null quand aucun savoir ne lui est lié. */
  chapitre?: { id: number; titre: string; numero: string; module: string; ordre: [number, number] } | null
}

/** Matière proposée au choix sur /themes-frequents (voir ThemesFrequentsMatieresView) :
 * seulement celles qui ont des épreuves officielles sur le cursus choisi. */
export interface ThemesFrequentsMatiere {
  code: string
  label: string
  nb_sessions: number
  // false = sous le seuil minimum, le classement ne serait pas fiable.
  disponible: boolean
}

export interface ThemesFrequentsResponse {
  nb_sessions_disponibles: number
  seuil_minimum: number
  // false = corpus encore trop petit pour un classement fiable (voir
  // catalog.views.SEUIL_MINIMUM_THEMES_FREQUENTS) - `themes` est alors toujours vide,
  // distinct de `has_access=false` (classement disponible mais verrouillé).
  disponible: boolean
  has_access: boolean
  nb_themes_verrouilles: number
  themes: ThemeFrequent[]
}

export interface ThemeExercice {
  // Identifiant de l'Exercise - ce qui permet de le marquer comme fait. Le couple
  // (slug, numero) ne suffit pas : c'est un libelle d'affichage.
  exercise_id: number
  lesson_slug: string
  lesson_title: string
  lesson_year: number | null
  // Chaîne brute plutôt que Origine : le backend peut aussi renvoyer SUJET_ZERO.
  origine: string
  numero_exercice: string
  has_access: boolean
  // Declare par l'eleve (voir access.ExerciceFait), jamais deduit d'une ouverture.
  fait: boolean
}

/** Un (examen, matière) où le thème est traité - alimente le choix de l'examen et de la
 * matière sur ThemeExercicesPage, sans jamais proposer une combinaison vide. */
export interface ThemeExercicesContexte {
  cursus_id: number
  subject_code: string
  subject_label: string
  nb_exercices: number
}

/** Une question d'un exercice lu seul depuis un thème (voir ThemeExerciceLectureView). */
export interface QuestionLecture {
  numero: string
  enonce_markdown: string
  // null sans accès : les énoncés sont publics, jamais les corrigés.
  corrige_markdown: string | null
  // Vrai si la question porte le thème d'où l'on vient - surlignée à l'écran.
  sur_le_theme: boolean
}

export interface ExerciceLecture {
  exercise: {
    id: number; numero_exercice: string; titre: string; points: string; fait: boolean
    /** Part de l'exercice que l'élève a déclaré avoir réussie, en % (voir PartReussie) ; null s'il ne s'est pas noté. */
    part_reussie?: number | null
  }
  lesson: {
    slug: string
    title: string
    year: number | null
    origine: string
    subject_code: string
    subject_label: string
    /** Id de la matière : « Noter ça » range la note dans son dossier. */
    subject_id?: number
    introduction_markdown: string
  }
  theme: { id: number; name: string }
  has_access: boolean
  enonce_intro_markdown: string
  // null quand l'exercice ne se découpe pas fidèlement par question : afficher alors
  // enonce_markdown/corrige_markdown en un seul bloc, sans surlignage.
  questions: QuestionLecture[] | null
  enonce_markdown: string
  corrige_markdown: string | null
}

/** Un cours qui explique un thème (voir ThemeExercicesView) : de quoi relire la règle avant de s'entraîner. */
export interface ThemeCours {
  slug: string
  titre: string
  duree_estimee_min: number | null
}

export interface ThemeExercicesResponse {
  tag: string
  cours: ThemeCours[]
  exercices: ThemeExercice[]
  total: number
  faits: number
  contextes: ThemeExercicesContexte[]
}

export interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export type TransactionStatus = "PENDING" | "SUCCESSFUL" | "FAILED"

export interface PaymentInitiateResponse {
  transaction_id: number
  status: TransactionStatus
  amount: number
  credit_applique: number
  /** Le numéro qui reçoit la demande, 9 chiffres. */
  phone_number?: string
  /** L'opérateur reconnu par l'agrégateur pour ce numéro ; vide s'il ne l'a pas dit. */
  operator?: MobileMoneyOperator | ""
  created_at?: string
  /** Vrai quand le serveur rend une demande déjà envoyée et encore validable, au lieu d'en envoyer une deuxième. */
  deja_en_attente?: boolean
}

export interface PaymentStatusResponse {
  status: TransactionStatus
  subscription_active: boolean
  operator?: MobileMoneyOperator | ""
  /** Un achat de mois offerts : son code une fois le paiement confirmé (voir payments.views_cadeaux), sinon null. */
  cadeau?: CodeCadeau | null
}

/** Statut d'un code cadeau, déduit côté serveur (voir payments.models.StatutCodeCadeau). */
export type StatutCodeCadeau = "a_activer" | "active" | "expire" | "remplace" | "annule"

/** Un code cadeau tel que son acheteur le voit (voir payments.views_cadeaux._corps_code). */
export interface CodeCadeau {
  id: number
  /** « ABCD-EFGH ». */
  code: string
  /** L'adresse à transmettre : la page /cadeau/<code>. */
  lien: string
  statut: StatutCodeCadeau
  cursus: Cursus
  mois: number
  message: string
  cree_le: string
  expire_le: string
  active_le: string | null
  /** Ce code remplace un premier code expiré : il ne pourra plus être remplacé. */
  est_remplacement: boolean
  peut_renouveler: boolean
  /** Présent dans « Mes cadeaux » : le montant payé. */
  montant?: number
}

/** Des mois offerts activés sur ce compte. */
export interface CadeauRecu {
  id: number
  cursus: Cursus
  mois: number
  message: string
  active_le: string
  profil: { id: number; prenom: string } | null
  periode_debut: string | null
  periode_fin: string | null
}

export interface MesCadeaux {
  offerts: CodeCadeau[]
  recus: CadeauRecu[]
  /** Combien de codes à activer un acheteur peut avoir à la fois. */
  limite: number
}

/** Lecture publique d'un code (page /cadeau/<code>) : le détail seulement pour un code à activer. */
export interface CadeauConsulte {
  statut: StatutCodeCadeau
  code: string
  cursus?: Cursus
  plan_id?: number
  mois?: number
  expire_le?: string
  message?: string
  /** Les séries qui peuvent recevoir ce code (même examen), celle de l'achat en premier. */
  series?: { plan_id: number; cursus: Cursus }[]
}

export interface ActivationCadeau {
  statut: "active"
  cursus: Cursus
  mois: number
  profil: { id: number; prenom: string }
  periode_debut: string | null
  periode_fin: string | null
}

/** Voir payments.views.payment_en_cours : la demande encore en attente du compte, pour reprendre l'attente. */
export type PaiementEnCours = { en_cours: false } | ({ en_cours: true } & PaymentInitiateResponse)

/** Un paiement automatique confirmé (voir payments.views.list_my_transactions). */
export interface PaiementConfirme {
  id: number
  plan: Plan
  amount: number
  mois: number
  operator: MobileMoneyOperator | ""
  /** Le numéro de reçu donné par l'agrégateur ; vide s'il n'en a pas donné. */
  reference: string
  phone_number: string
  created_at: string
  profil: { id: number; prenom: string } | null
  /** La période d'accès que CE paiement a payée (voir payments.models._periode_payee) ; null si inconnue. */
  periode_debut: string | null
  periode_fin: string | null
}

export type MobileMoneyOperator = "ORANGE" | "MTN"

/** État des moyens de paiement (backend : settings.CAMPAY_ACTIVE). */
export interface PaymentConfig {
  campay_active: boolean
  /** Le paiement manuel est proposé (backend : settings.MANUAL_PAYMENT_ACTIVE). Absent = oui. */
  manual_active?: boolean
  /** À qui part un transfert manuel : le nom et l'opérateur, jamais le numéro (réservé à l'écran de paiement d'un compte). */
  beneficiaires?: { operator: MobileMoneyOperator; operator_display: string; account_name: string }[]
  /** Un code de connexion peut réellement partir par SMS (faux tant que le serveur n'a pas de fournisseur). */
  sms_active?: boolean
}

export interface MobileMoneyAccount {
  operator: MobileMoneyOperator
  operator_display: string
  /** Vide pour un compte marchand payé par code. */
  phone_number: string
  /** Rempli : compte marchand, l'écran montre ce code à la place du numéro. */
  merchant_code?: string
  /** Séquence du kit de l'opérateur, avec {code} et {montant} ; vide : l'élève passe par le menu. */
  ussd_template?: string
  account_name: string
}

export type ManualPaymentStatus = "PENDING" | "APPROVED" | "REJECTED"

export interface ManualPayment {
  id: number
  /** Déclaré par le client : son revendeur a avancé la somme. */
  paye_par_revendeur?: boolean
  plan: Plan
  operator: MobileMoneyOperator
  operator_display: string
  amount_expected: number
  amount_declared: number
  payer_phone_number: string
  transaction_reference: string
  paid_at: string | null
  status: ManualPaymentStatus
  status_display: string
  rejection_reason: string
  rejection_reason_display: string
  created_at: string
  reviewed_at: string | null
  /** L'enfant pour qui le paiement a été fait (null pour d'anciennes lignes sans profil). */
  profil: { id: number; prenom: string } | null
  /** Nombre de mois achetés (plan au mois) ; 1 pour tout autre plan. */
  mois: number
  /** La période d'accès que ce paiement a payée, une fois validé ; null avant, ou si inconnue. */
  periode_debut: string | null
  periode_fin: string | null
}

export type ModeQuiz = "PRATIQUE" | "DIAGNOSTIC"
export type ResultatDeclare = "REUSSI" | "PARTIEL" | "ECHEC"
export type TypeReponse = "OUVERTE" | "QCM"

export interface QuizChoix {
  lettre: string
  texte: string
}

export interface QuizAnswerInfo {
  reponse_choisie: string
  resultat_declare: string
  est_correcte: boolean
  // Points d'XP gagnés par cette réponse : 0 si fausse, déjà créditée ou plafonnée.
  xp_gagne?: number
}

export interface QuizQuestion {
  id: number
  ordre: number
  enonce_markdown: string
  type_reponse: TypeReponse
  choix: QuizChoix[]
  subject_label: string
  // Présent uniquement pour un item CompetenceItem, source du quiz depuis la bascule
  // (voir quiz.views._question_payload côté backend) - un item n'appartient à aucune
  // épreuve/leçon d'origine, contrairement à numero/lesson_id/enonce_intro_markdown
  // ci-dessous.
  theme?: string
  // Id du thème et code matière (CompetenceItem seulement) : lien vers les exercices
  // corrigés du thème (/themes-frequents/<id>/exercices).
  theme_id?: number
  subject_code?: string
  /** Id de la matière (CompetenceItem seulement) : « Ajouter à mes notes » range la note dans son dossier. */
  subject_id?: number | null
  // R19 : difficulté estimée (null : non estimée ; absente d'une ancienne séance) et coup de pouce « rappel de méthode ».
  difficulte?: Difficulte | null
  indice_disponible?: boolean
  indice_vu?: boolean
  /** L'élève l'a passée et n'y a pas (encore) répondu (R22). */
  passee?: boolean
  // Présents uniquement pour l'historique pré-bascule (source catalog.Question,
  // extraite d'une épreuve réelle) - jamais peuplés pour une session créée après la
  // bascule vers CompetenceItem.
  numero?: string
  enonce_intro_markdown?: string
  lesson_id?: number
  lesson_title?: string
  // Présents uniquement une fois la question répondue (voir quiz.views._question_payload côté backend).
  corrige_markdown?: string
  reponse_correcte?: string
  reponse?: QuizAnswerInfo
  // Seulement dans la réponse à l'envoi d'une réponse (voir quiz.views.answer_question).
  xp_jour?: EtatXp
  // Cette réponse est celle qui a fait franchir l'objectif du jour.
  objectif_atteint_maintenant?: boolean
}

export interface QuizSession {
  id: number
  mode: ModeQuiz
  cursus: number
  subject: number | null
  cursus_display: string
  started_at: string
  completed_at: string | null
  total_questions: number
  xp_jour?: EtatXp
  // Chrono facultatif (voir quiz.chrono côté backend) : l'échéance est celle du serveur, le compte à rebours
  // du navigateur n'est qu'un affichage. Absents de l'essai gratuit.
  chrono_actif?: boolean
  duree_limite_secondes?: number | null
  temps_additionnel_pct?: number
  echeance?: string | null
  chrono_ecoule?: boolean
  // Essai gratuit sans compte (voir quiz.essai côté backend) : id 0, rien n'est enregistré
  // côté serveur - le navigateur garde le quiz (lib/quizEssai.ts) et calcule le score.
  essai?: boolean
  questions: QuizQuestion[]
}

/** Un essai gratuit proposable sans compte : un thème entièrement vitrine d'un cursus. */
export interface QuizEssai {
  cursus: number
  cursus_display: string
  // Langue de l'examen (GCE : en, tout le reste : fr) - voir lib/cursusLangue.ts.
  langue: "fr" | "en"
  subject: number
  subject_label: string
  subject_code: string
  theme: number
  theme_name: string
  nb_questions: number
  /** Épreuves officielles de la matière où ce thème est tombé, et épreuves officielles de la matière pour cet examen
   * (0 quand il n'y en a pas) : « tombé dans 12 épreuves sur 28 », sur la carte « première séance » de l'accueil. */
  nb_epreuves?: number
  nb_epreuves_matiere?: number
  /** Coefficient de la matière à cet examen, lu dans ses épreuves (null : inconnu) : la carte commence par la matière
   * qui pèse le plus (voir PremiereSeance.ordonnerEssais). */
  coefficient?: number | null
}

export interface QuizCorrige {
  corrige_markdown: string
  reponse_correcte: string
}

export interface QuizCoursSuggere {
  id: number
  slug: string
  titre: string
  has_access: boolean
}

export interface QuizThemeScore {
  theme: string
  theme_id: number
  // null pour une question historique (catalog.Question) : pas de lien vers le thème.
  subject_code: string | null
  total: number
  reussies: number
  // La jauge avant et après ce quiz ; absents d'un rejeu, d'un quiz chronométré ou d'une question historique.
  niveau_avant?: NiveauTheme | null
  niveau_apres?: NiveauTheme | null
  // Renseigné seulement pour un thème sous le seuil de maîtrise ET couvert par un cours
  // publié (voir quiz.views._resultat_payload). Absent des résultats d'épreuves inédites.
  cours?: QuizCoursSuggere | null
}

export interface QuizResult {
  id: number
  cursus: number
  subject: number | null
  total_questions: number
  questions_repondues: number
  /** Questions passées et jamais répondues : ni points ni échec (R22). */
  questions_passees?: number
  /** Ce que ce quiz a retiré de « Mes erreurs » et ce qu'il y reste (`restantes` : null quand rien n'a été corrigé). */
  erreurs?: { corrigees: number; restantes: number | null }
  score: number
  meilleure_serie: number
  seances_cette_semaine: number
  par_theme: QuizThemeScore[]
  // Ce quiz était l'étape finale d'une séance du jour et l'a validée.
  seance_validee: boolean
  mode: ModeQuiz
  // Questions ratées qu'on peut re-proposer telles quelles (voir refaireLesRatees).
  nb_ratees: number
  // Ce que ce quiz a rapporté (réponses + bonus de séance) et où en est la journée.
  xp?: { session: { reponses: number; seance: number; total: number }; jour: EtatXp }
  // La série de jours et sa semaine, pour l'écran de fin (voir quiz.serie).
  serie?: SerieDeJours
  // Où se situe l'élève parmi les candidats de son cursus cette semaine (voir quiz.classement) :
  // une bande, jamais un rang. `bande` est null presque tout le temps, c'est voulu.
  classement?: { disponible: boolean; bande: "quart" | "moitie" | null }
  // Une inédite publiée du même cursus pour prolonger le quiz ; null = aucune, le bloc disparaît.
  inedite_suggeree?: { id: number; slug: string; titre: string; country: string; meme_matiere: boolean } | null
  // Une mini-inédite accessible à cet abonné (2 exercices) : la marche avant l'épreuve entière ; null sinon.
  mini_suggeree?: { id: number; slug: string; titre: string; country: string; meme_matiere: boolean } | null
  // Quiz chronométré : neutre pour la progression (ni XP, ni maîtrise), temps utilisé et record personnel.
  chrono_actif?: boolean
  neutre_progression?: boolean
  duree_limite_secondes?: number | null
  temps_additionnel_pct?: number
  chrono_ecoule?: boolean
  temps_utilise_secondes?: number | null
  record_secondes?: number | null
  nouveau_record?: boolean
}

/** Le réglage de chrono du profil (voir quiz.views.reglage_chrono_view côté backend). */
export interface ReglageChrono {
  quiz_chronometres: boolean
  temps_additionnel_possibles: number[]
  secondes_par_qcm: number
  secondes_par_question_ouverte: number
}

/** Où en est le demandeur de PDF aujourd'hui (voir access.quota.etat_json) - aussi le corps d'un 429. */
export interface QuotaPdf {
  /** false : quotas suspendus par l'administration, rien à afficher. */
  actif: boolean
  profil: "visiteur" | "connecte" | "abonne"
  limite: number
  utilise: number
  restant: number
  /** Pourquoi il n'en reste plus ; vide tant qu'il en reste. */
  motif: "" | "quota_depasse" | "plafond_reseau" | "budget_global"
  /** ISO 8601, calculé par le serveur. */
  reinitialisation: string
  fuseau: string
  /** Parmi les documents demandés, ceux déjà téléchargés aujourd'hui (donc gratuits à nouveau). */
  gratuits: string[]
}

export interface QuizFichePdfStatus {
  statut: "" | "EN_COURS" | "PRETE" | "ECHEC"
  sujet_pdf_disponible: boolean
  corrige_pdf_disponible: boolean
}

export interface ParcoursCours {
  slug: string
  titre: string
  // Court, curaté pour l'affichage (voir catalog.Cours.sous_theme) - typiquement
  // plus lisible en libellé de bouton que `titre`, qui peut être une phrase entière.
  sous_theme: string
}

/** Les quatre crans de la jauge d'un thème (voir quiz.services.niveau_theme). */
export type NiveauTheme = "decouvert" | "en_cours" | "solide" | "maitrise"

export interface ParcoursSavoir {
  id: number
  numero: string
  intitule: string
  // null = jamais tenté, distinct de 0 (tenté, en échec) - voir
  // quiz.services.construire_parcours côté backend.
  taux: number | null
  // Nombre de réponses derrière ce taux, et le verdict du serveur : maîtrisé seulement au-dessus du
  // seuil ET avec assez de réponses (voir quiz.services.est_maitrise). Facultatifs : absents d'une
  // réponse gardée en cache d'avant ces champs.
  nb_reponses?: number
  maitrise?: boolean
  /** null : jamais tenté. Facultatif : absent d'une réponse gardée en cache d'avant R6. */
  niveau?: NiveauTheme | null
  en_revision: boolean
  a_lu_le_cours: boolean
  has_quiz: boolean
  // Plusieurs cours peuvent couvrir un même savoir (voir
  // quiz.services.PARCOURS_COURS_PAR_SAVOIR_MAX côté backend) - tableau plutôt
  // qu'un cours unique, potentiellement vide plutôt que null.
  cours: ParcoursCours[]
  // Présent (= id d'un catalog.Tag) uniquement pour les matières en mode Parcours
  // par fréquence (voir quiz.services.SUBJECTS_PARCOURS_PAR_FREQUENCE côté
  // backend) - absent/null pour le Module→Savoir classique, où `id` désigne un
  // programme.Savoir. Distingue laquelle des deux sémantiques `id` porte ici :
  // /quiz/sessions/ et /catalog/cours/ n'acceptent pas le même paramètre selon le
  // cas (theme= vs savoir=).
  theme_id?: number | null
  // Additifs, présents seulement en mode fréquence - voir la même docstring.
  savoir_label?: string | null
  nb_epreuves?: number
  frequence_pct?: number
}

export interface ParcoursModule {
  numero: string
  titre: string
  savoirs: ParcoursSavoir[]
}

/**
 * Une ligne de la file "à réviser" (voir quiz.views.list_revisions_dues). L'endpoint
 * existait déjà, testé, mais AUCUN écran ne l'appelait : la page /revision qui le
 * consommait a été redirigée vers /parcours, et la donnée est restée invisible
 * depuis. C'est AccueilEleve qui la fait enfin remonter.
 */
export interface RevisionDue {
  id: number
  theme: string
  theme_id: number
  subject_id: number
  subject_label: string
  cursus: number
  cursus_display: string
  // 0 = due aujourd'hui ; au-delà, le thème est en retard.
  jours_retard: number
  cours: Cours[]
}

export interface ResumeMatiere {
  subject_id: number
  subject_code: string
  subject_label: string
  total: number
  maitrises: number
  en_revision: number
  // Taux connu (déjà pratiqué au moins une fois) mais ni maîtrisé ni actuellement dû
  // en révision - distinct de a_decouvrir, qui n'a jamais été pratiqué du tout. Sans
  // cette distinction, un thème longuement travaillé (mais dont la moyenne
  // historique reste sous le seuil) redevenait indiscernable d'un thème jamais
  // ouvert dès qu'il quittait la file de révision - voir
  // quiz.services.resume_parcours côté backend.
  en_cours: number
  a_decouvrir: number
  sans_contenu: number
  // Coefficient de la matière à cet examen, lu dans ses épreuves (null : inconnu) - voir OuJenSuis.
  coefficient?: number | null
  // "Ce qui tombe vraiment" : somme des poids (coefficient x fréquence, voir
  // quiz.services.poids_savoir) des savoirs exploitables, et la part déjà maîtrisée.
  poids_total: number
  poids_maitrise: number
}

/** Phase de la préparation, d'après les jours restants (voir quiz.accueil.phase_examen). */
export type PhaseExamen = "normal" | "simulation" | "derniere_ligne_droite" | "veille" | "jour_j" | "apres"

/** Ce qui a changé depuis la visite précédente (voir quiz.accueil.delta_depuis). Null
 * sans visite précédente ou quand rien n'a bougé. */
export interface DepuisLaDerniereVisite {
  // AAAA-MM-JJ.
  depuis: string
  seances: number
  questions: number
  themes_consolides_total: number
  themes_consolides: { theme: string; subject_label: string }[]
  matiere_en_hausse: { subject_id: number; subject_label: string; gain: number } | null
  revisions_tenues: number
}

/** Où mène le rythme actuel (voir quiz.accueil.trajectoire). Les champs de projection
 * sont null tant qu'il n'y a pas de rythme mesurable. */
/** Le plan daté (R16, voir quiz.accueil._plan_date) : combien de thèmes à consolider d'ici le jour J, et par où passer. */
export interface PlanDate {
  jour_j: string
  themes_a_consolider: number
  par_semaine: number
  cette_semaine: { debut: string; fin: string; cible: number; faits: number }
  etapes: { date: string; themes: number }[]
  /** Couverture projetée avec une séance de plus par semaine ; null quand le rythme n'est pas mesurable ou suffit. */
  une_seance_de_plus: { couverture_projetee: number } | null
}

export interface Trajectoire {
  jours_restants: number
  fenetre_jours: number
  seances_fenetre: number
  seances_par_semaine: number | null
  couverture_actuelle: number
  couverture_projetee: number | null
  cible: number
  suffisant: boolean | null
  seances_de_plus_par_semaine: number | null
  // Faux quand même en travaillant tous les jours la cible n'est plus atteignable.
  atteignable: boolean | null
  plan?: PlanDate
}

export interface PreparationExamen {
  // Part pondérée de ce qui tombe vraiment (0-1) - c'est l'anneau.
  ponderee: number
  // Part brute des savoirs exploitables (0-1) - le "12 sur 40" sous l'anneau.
  brute: number
  maitrises: number
  exploitables: number
}

/** Une ligne "à réviser" réduite pour l'accueil (voir views.accueil_view). */
export interface RevisionAccueil {
  id: number
  theme: string
  theme_id: number
  subject_id: number
  subject_label: string
  cursus: number
  jours_retard: number
}

/** Réponse de GET /quiz/accueil/ - tout l'accueil d'un abonné en une requête. */
export interface Accueil {
  plan: PlanDuJour
  phase: PhaseExamen
  absence_jours: number
  premiers_pas: boolean
  nouvelle_visite: boolean
  phrase_coach: string
  depuis: DepuisLaDerniereVisite | null
  trajectoire: Trajectoire | null
  resume: ResumeMatiere[]
  preparation: PreparationExamen | null
  revisions: RevisionAccueil[]
  // `type` : « cours » ou « epreuve » (absent sur une ancienne réponse en cache : une épreuve).
  lecture: { slug: string; title: string; country: string; type?: "epreuve" | "cours" } | null
  simulation_suggeree: { id: number; slug: string; title: string; subject_label: string; year: number | null } | null
  bilan_semaine: BilanPeriode | null
  // Questions de quiz ratées et pas encore réussies (voir quiz.erreurs côté serveur). Facultatif :
  // absent d'un accueil gardé en cache d'avant ce champ.
  erreurs_total?: number
  // Ce que l'accueil propose de reprendre, chaque entrée sous la forme exacte de la route qui la servait seule
  // (voir quiz.views._reprises) : AccueilEleve les dépose dans le cache de ces routes. Facultatif : absent d'un
  // accueil gardé en cache d'avant ce champ, les blocs font alors leur propre requête, comme avant.
  reprises?: {
    quiz_en_cours: QuizEnCoursItem[]
    cartes_dues: { total: number; cartes: CarteRevision[] }
    /** Le nombre de notes à réviser aujourd'hui (voir access.etude.notes_a_revoir) ; absent d'un accueil gardé en cache d'avant. */
    notes_a_revoir?: { total: number }
    /** Le bloc « Mes notes » de l'accueil (voir access.etude.resume_des_notes). */
    notes?: {
      total: number
      derniere: { texte: string; matiere: string; matiere_code: string; matiere_id: number; epingle: boolean } | null
    }
    defi: DefiSemaine | null
    tentatives: TentativeInediteListItem[]
  } | null
}

/** Une matière de la banque d'erreurs : combien de questions, et les thèmes où elles se concentrent. */
export interface ErreursMatiere {
  subject_id: number
  subject_code: string
  subject_label: string
  nb: number
  /** `a_cours` : le thème a au moins un cours à ouvrir (absent d'une réponse gardée en cache). */
  themes: { theme_id: number; theme: string; nb: number; a_cours?: boolean }[]
  /** Nombre total de thèmes touchés (`themes` n'en cite que les premiers). */
  themes_total: number
}

/** « Mes erreurs » (GET /quiz/erreurs/) : les questions dont la dernière réponse de l'élève est fausse. */
export interface BanqueErreurs {
  total: number
  /** Taille du paquet que « Refaire » ouvrira (les plus anciennes d'abord). */
  paquet: number
  plus_ancienne: string | null
  matieres: ErreursMatiere[]
}

export interface InscriptionInedite {
  id: number
  cursus: Cursus
  profil: Profil
  started_at: string
  expires_at: string
  is_active: boolean
}

export interface EpreuveInediteListItem {
  id: number
  titre: string
  subject_label: string
  duree_minutes: number | null
  created_at: string
}

export interface TentativeInediteListItem {
  id: number
  epreuve: number
  epreuve_titre: string
  /** Ce que l'élève a passé : épreuve inédite, mini-inédite ou défi de la semaine (absent d'une réponse gardée en cache). */
  genre?: "inedite" | "mini" | "defi"
  subject_label: string
  cursus_display: string
  started_at: string
  exam_mode_started_at: string | null
  // Heure à laquelle la copie en cours est rendue d'office (chrono lancé) - null sinon.
  echeance: string | null
  submitted_at: string | null
  score_obtenu: number | null
  // Note en points sur bareme_snapshot (voir inedit.notation) - null tant que la
  // tentative n'est pas rendue.
  note_obtenue: number | null
  bareme_snapshot: number | null
  // Questions traitées mais pas encore notées par l'élève : fourni pour la dernière copie rendue seulement.
  questions_a_noter?: number | null
}

export interface TentativeInediteAnswerInfo {
  reponse_choisie: string
  resultat_declare: string
  // Absents tant que la correction n'est pas disponible pour la tentative (mode
  // examen actif, voir inedit.views._correction_disponible côté backend) - sinon
  // trahirait la bonne réponse pendant une fenêtre chronométrée active.
  est_correcte?: boolean
  // Question ouverte : les points ont été attribués (sinon elle reste « à noter »).
  notee?: boolean
  // null tant que la question n'est pas notée.
  points_obtenus?: number | null
  criteres_valides?: number[]
  // Pourquoi des points ont été perdus, déclaré par l'élève ("" = non précisé).
  cause_perte?: string
}

/** Un critère de la grille de notation d'une question ouverte (voir
 * QuestionInedite.criteres_notation) - servi seulement avec le corrigé. */
export interface CritereNotation {
  libelle: string
  points: number
}

/** Bloc `notation` : note provisoire ou définitive d'une tentative. Absent (null) tant que
 * le corrigé est masqué - la note inclut les QCM, elle trahirait leur correction. */
export interface NotationResume {
  note: number | null
  bareme: number | null
  note_sur_20: number | null
  // Les points de l'exercice sont répartis à parts égales : à annoncer comme estimés.
  bareme_estime: boolean
  questions_total: number
  questions_traitees: number
  questions_non_traitees: number
  questions_a_noter: number
  // Vrai seulement une fois l'épreuve rendue ET toutes les questions traitées notées.
  definitive: boolean
}

export interface TentativeInediteQuestion {
  id: number
  numero: string
  ordre: number
  // Repère de sous-partie propre à CETTE question (ex. "A-I. Vérification des savoirs
  // (4 pts)") - affiché en en-tête au-dessus quand il diffère de celui de la question
  // précédente (voir InediteTentativePage.tsx). Chaîne vide pour la grande majorité
  // des questions ; jamais gaté par la correction, contrairement à corrige_markdown.
  groupe_local: string
  enonce_markdown: string
  type_reponse: TypeReponse
  choix: QuizChoix[]
  // Présents uniquement quand la correction est disponible pour la tentative (voir
  // TentativeInedite.correction_disponible), pas seulement une fois répondu.
  corrige_markdown?: string
  reponse_correcte?: string
  reponse?: TentativeInediteAnswerInfo
  criteres_notation?: CritereNotation[]
  // Traitée : QCM répondu, ou question ouverte que l'élève a déclaré avoir traitée.
  traitee: boolean
  // Barème de la question ; bareme_estime = réparti à parts égales, pas un barème exact.
  points: number
  bareme_estime: boolean
  // Renvoyé avec la question après chaque écriture (answer/noter), jamais dans le
  // payload de la tentative où `notation` se trouve à la racine.
  notation?: NotationResume | null
}

export interface TentativeInediteExercice {
  id: number
  numero_exercice: string
  points: string
  // Pile de repères de groupe (Partie/section/matière) - [] pour la grande majorité
  // des épreuves. Voir InediteTentativePage.tsx : affiché en en-tête au-dessus du
  // badge "Exercice N" quand il change, jamais comme sommaire cliquable (contrairement
  // à EpreuveSommaire.tsx côté épreuves classiques - pas de saut en avant pendant un
  // examen chronométré).
  groupes: string[]
  // Support partagé par les questions de l'exercice (document à exploiter, tableau
  // de résultats...) - affiché une seule fois en tête d'exercice, jamais répété
  // question par question. Chaîne vide pour la plupart des exercices.
  enonce_intro_markdown: string
  questions: TentativeInediteQuestion[]
}

export interface TentativeInedite {
  id: number
  epreuve: number
  /** Id de la matière de l'épreuve : « Noter ça » range la note dans son dossier. */
  subject_id?: number
  epreuve_titre: string
  // Code pays (ex. "CM") - permet de reconstruire une URL de catalogue préfixée
  // pays (voir InediteTentativePage.tsx) sans requête supplémentaire.
  country: string
  cursus_display: string
  duree_minutes: number | null
  // Cette annale n'annonce pas sa propre durée : déduite des autres sessions de la même
  // (matière, examen, série, nature d'épreuve) - voir simulations.cadre.duree_minutes_pour_lesson.
  // Toujours false pour une épreuve inédite (elle porte sa propre durée depuis son Blueprint).
  duree_estimee?: boolean
  // Permet d'ouvrir le sujet en PDF depuis la page de tentative elle-même (voir
  // downloadSujetPdf) - même signal que Epreuve.sujet_pdf_disponible sur la fiche.
  sujet_pdf_disponible: boolean
  started_at: string
  // Renseigné uniquement si l'élève a activé le mode examen (chronométré) - voir
  // inedit.models.TentativeInedite.exam_mode_started_at.
  exam_mode_started_at: string | null
  // Composée sur papier : l'écran ne montre que le chrono et la liste de questions.
  mode_papier: boolean
  // "officielle" : annale simulée en conditions d'examen (voir simulations côté backend).
  source?: "officielle"
  // Ce que la page note d'un bloc : une question (défaut) ou un exercice entier (annales).
  granularite?: "question" | "exercice"
  // Règles « traiter n sur m » de l'épreuve (GCE) ; `exercices` : ids concernés par une règle « parmi ».
  regles_choix?: RegleChoix[]
  // Exercices écartés du barème par ces règles (connus une fois le corrigé disponible).
  non_comptes?: number[]
  sujet_pdf_url?: string | null
  submitted_at: string | null
  score_obtenu: number | null
  note_obtenue: number | null
  bareme_snapshot: number | null
  bareme: number | null
  bareme_estime: boolean
  notation: NotationResume | null
  correction_disponible: boolean
  questions_marquees: number[]
  exercices: TentativeInediteExercice[]
}

export interface TentativeInediteCorrige {
  corrige_markdown: string
  reponse_correcte: string
}

export type Difficulte = "FAIBLE" | "MOYENNE" | "ELEVEE"

export interface InscriptionRepetiteur {
  id: number
  cursus: Cursus
  profil: Profil
  started_at: string
  expires_at: string
  is_active: boolean
}

export interface FicheThemeEligible {
  theme_id: number
  theme: string
  total: number
  par_difficulte: Partial<Record<Difficulte, number>>
}

export type FicheStatut = "EN_COURS" | "PRETE" | "ECHEC"

export interface WhatsAppStatus {
  opted_in: boolean
}

export interface Fiche {
  id: number
  titre: string
  cursus: number
  cursus_display: string
  subject_label: string
  themes: string[]
  difficulte: Difficulte | ""
  nombre_questions: number
  statut: FicheStatut
  sujet_pdf_disponible: boolean
  corrige_pdf_disponible: boolean
  created_at: string
}

export interface TentativeInediteResult {
  id: number
  /** Points rapportés par cette copie (conditions réelles ou papier) ; 0 ou absent sinon. */
  xp_gagne?: number
  epreuve: number
  // Titre de l'épreuve (ou de l'annale simulée) dont c'est le résultat.
  epreuve_titre: string
  // Voir la note équivalente dans TentativeInedite.
  country: string
  total_questions: number
  // Questions traitées (QCM répondues ou questions ouvertes déclarées traitées).
  questions_repondues: number
  questions_non_traitees: number
  questions_a_noter: number
  // Pourcentage du barème COMPLET : une question non traitée compte zéro.
  score: number | null
  note: number | null
  bareme: number | null
  note_sur_20: number | null
  bareme_estime: boolean
  definitive: boolean
  // Comment l'épreuve a été passée : une note d'entraînement ne se lit pas comme une note en conditions réelles.
  mode: "examen" | "papier" | "libre"
  // Ce que compte la page : des questions (épreuve inédite) ou des exercices (annale officielle).
  granularite: "question" | "exercice"
  temps_total_secondes: number | null
  // Rapport de fin d'épreuve : où sont partis les points, où est passé le temps, où l'on se situe.
  pertes: PertesParCause
  // null en entraînement libre, ou quand trop peu de questions ont été cochées pour estimer.
  temps_par_exercice: TempsExercice[] | null
  exercice_chronophage: string | null
  // null sous 20 candidats, ou en entraînement libre.
  comparaison: ComparaisonCandidats | null
  cursus_id: number | null
  par_exercice: TentativeInediteResultExercice[]
  regles_choix?: RegleChoix[]
  par_theme: TentativeInediteResultTheme[]
  themes_a_reviser: ThemeARevoir[]
  // Après une mini-inédite : l'épreuve entière du même cursus à tenter ensuite ; null sinon (épreuve entière, ou aucune candidate).
  epreuve_suivante?: { id: number; slug: string; titre: string; country: string; meme_matiere: boolean } | null
}

/** Un thème de l'épreuve qui revient dans la séance du jour (ou revient déjà). */
export interface ThemeARevoir {
  theme: string
  theme_id: number
  // AAAA-MM-JJ.
  echeance: string
  // Le thème a-t-il de quoi remplir le lien « Quiz » / « Cours » ? Absent = on suppose que oui.
  a_quiz?: boolean
  a_cours?: boolean
}

export interface PertesParCause {
  total_perdu: number
  causes: { cause: string; libelle: string; points: number; part: number }[]
}

export interface TempsExercice {
  numero_exercice: string
  secondes: number
  part_du_temps: number
  part_des_points: number
}

export interface ComparaisonCandidats {
  effectif: number
  percentile: number
  moyenne: number
}

export interface SimulationListItem {
  id: number
  epreuve: number
  epreuve_titre: string
  /** Facultatifs : absents d'une réponse gardée en cache d'avant « Mes examens blancs ». */
  epreuve_slug?: string
  matiere?: string
  pays?: string
  /** Le chrono tourne et la copie n'est pas rendue : à reprendre tout de suite. */
  chrono_en_cours?: boolean
  started_at: string
  submitted_at: string | null
  note_obtenue: number | null
  bareme_snapshot: number | null
  score_obtenu: number | null
}

export interface TentativeInediteResultExercice {
  numero_exercice: string
  points_possibles: number | null
  points_obtenus: number | null
  // false : exercice écarté par une règle « parmi » (GCE), hors barème et hors note.
  compte?: boolean
}

export interface TentativeInediteResultTheme {
  theme: string
  theme_id: number
  total: number
  reussies: number
  // Questions de ce thème réellement abordées (absent d'une réponse antérieure : on suppose alors le thème abordé).
  traitees?: number
  points_possibles: number | null
  points_obtenus: number | null
}

/** Bilan des 30 derniers jours d'un abonnement (voir quiz.bilan.bilan_de_periode). */
export interface BilanMatiere {
  subject_id: number
  subject_label: string
  questions: number
  taux_avant: number | null
  taux_periode: number | null
}

export interface BilanPeriode {
  debut: string
  fin: string
  expire_le: string
  abonnement_actif: boolean
  seances: number
  jours_actifs: number
  questions: number
  taux_reussite: number | null
  taux_avant: number | null
  meilleure_serie: number
  themes_travailles: number
  // Compteurs cumulés avant la période et à sa fin : de quoi calculer les jalons.
  jalons: {
    seances_total: number
    seances_avant: number
    questions_total: number
    questions_avant: number
    solides_total: number
    solides_avant: number
  }
  themes_consolides_total: number
  themes_consolides: { theme: string; subject_label: string }[]
  matieres: BilanMatiere[]
  // Faux quand il n'y a rien à raconter : le front n'affiche alors aucun bilan.
  a_de_l_activite: boolean
}

/** Une matière dans la restitution des priorités (voir quiz.priorites). */
export interface PrioriteMatiere {
  subject_id: number
  subject_label: string
  subject_code: string
  // null : aucun coefficient lisible dans les épreuves - on n'en affiche pas.
  coefficient: number | null
  reussies: number
  total: number
  // Repère qualitatif : jamais un pourcentage sur si peu de réponses.
  niveau: "a_situer" | "fragile" | "moyen" | "solide"
  // Longueur de barre relative à la première matière (0-100).
  urgence: number
  rang: number
  prioritaire: boolean
}

/** Réponse de GET /quiz/priorites/. */
export interface Priorites {
  a_deja_repondu: boolean
  diagnostic_fait: boolean
  compte_a_rebours: CompteARebours | null
  matieres: PrioriteMatiere[]
  themes_a_travailler: { theme: string; subject_label: string }[]
}

/** Ce que l'élève garde d'une section : compris, signet, note (voir access.MarqueEtude). */
export interface MarqueEtude {
  cle: string
  compris: boolean
  signet: boolean
  note: string
  updated_at: string | null
}

/** Ce que renvoie l'enregistrement d'une marque : de plus, les points gagnés (section de cours comprise pour la première fois). */
export interface MarqueEtudeEnregistree extends MarqueEtude {
  xp_gagne?: number
  xp_jour?: EtatXp
}

/** Une entrée du carnet : une marque + de quoi rouvrir la section exacte. */
export interface CarnetEntree extends MarqueEtude {
  /** Code de la matière : la couleur du filet de la carte. */
  matiere_code?: string
  /** « quiz » : note écrite depuis la correction d'un quiz. */
  origine?: string
  /** Adresse interne du passage ou de la question d'où vient la note (« Rouvrir la source »). */
  source?: string
  /** Le thème sur lequel porte la note : elle revient sous les yeux de l'élève quand il le retravaille. */
  theme_id?: number | null
  /** Une photo est jointe : elle se lit par GET /access/etude/notes/<id>/image/ (privée, jamais une adresse publique). */
  a_image?: boolean
  /** « marque » : note posée sur une section ; « libre » : note rattachée à une matière (voir access.carnet). */
  genre: "marque" | "libre"
  id: number
  type: "cours" | "epreuve" | "libre"
  titre: string
  slug: string
  country: string
  matiere: string
  matiere_id: number
  /** La question ou le passage d'origine d'une note libre ("" sinon). */
  citation: string
  /** Prochaine révision de la note (null : jamais révisée, donc à réviser). */
  revision_due: string | null
  /** Épinglée : reste en haut de son dossier. */
  epingle: boolean
}

/** Les notes à réviser maintenant (voir access.etude.notes_a_revoir). */
export interface NotesARevoir {
  total: number
  notes: CarnetEntree[]
}

/** Le document sur lequel portent les marques : un cours ou une épreuve, par slug. */
export type CibleEtude = { type: "cours" | "lesson"; slug: string }

// --- Recherche globale (voir recherche.moteur côté backend) ---

export type TypeResultatRecherche = "THEME" | "COURS" | "EPREUVE" | "INEDITE" | "EXERCICE" | "QUIZ"

/** "libre" : sans abonnement · "ouvert" : ce visiteur y a droit · "verrouille" : abonnement requis ·
 * null : sans objet (un thème n'est pas un contenu payant). Un simple indice : c'est la page du
 * contenu qui applique la vraie règle d'accès. */
export type AccesResultat = "libre" | "ouvert" | "verrouille"

export interface ResultatRecherche {
  id: number
  type: TypeResultatRecherche
  titre: string
  /** Extrait du texte public où le mot cherché apparaît, ou ouverture du contenu. Vide pour une
   * question de quiz que le visiteur ne peut pas jouer. */
  apercu: string
  annee: number | null
  matiere: { code: string; label: string }
  cursus: { id: number; label: string }[]
  cursus_total: number
  tous_cursus: boolean
  /** Cursus vers lequel mènent les liens d'un thème ou d'un quiz : celui de l'élève s'il en fait partie. */
  cursus_cible: number | null
  acces: AccesResultat | null
  /** Questions de quiz qui correspondent (un seul résultat par thème). */
  nb: number | null
  details: {
    slug?: string
    id?: number
    ancre?: string
    numero?: string
    libelle?: string
    epreuve?: string
    sous_theme?: string
    type_libelle?: string
    tag_id?: number
    subject_code?: string
    nb_cours?: number
    nb_quiz?: number
    nb_exercices?: number
  }
}

export interface GroupeRecherche {
  type: TypeResultatRecherche
  libelle: string
  total: number
  resultats: ResultatRecherche[]
}

export interface ReponseRecherche {
  q: string
  /** Requête corrigée automatiquement (faute de frappe), quand la saisie ne donnait rien. */
  corrige: string | null
  /** false tant que l'index n'a pas été construit. */
  indexe: boolean
  trop_court: boolean
  total: number
  groupes: GroupeRecherche[]
  /** Résultats cachés par le filtre d'examen (renseigné quand il y en a peu dans l'examen choisi). */
  autres_cursus: number
  /** Langue réellement appliquée (null : toutes les langues, ou un examen visé qui fixe déjà la langue). */
  langue: "fr" | "en" | null
  /** Résultats que l'autre langue donnerait, renseigné quand il y en a peu dans la langue de l'interface :
   * le filtre de langue ne cache jamais un contenu qui existe. */
  autre_langue: number
  /** Matières présentes dans les résultats, la plus fournie d'abord - reste complète quand une matière
   * est choisie, pour pouvoir en changer d'un clic (« tangente » : maths, physique, chimie). */
  matieres: { code: string; label: string; total: number }[]
  /** Thèmes proposés quand rien ne correspond. */
  suggestions: ResultatRecherche[]
  /** Ce que le moteur a compris de la requête (examen, matière, année, type voulu) - null quand elle n'a
   * pas pu être analysée (trop courte). */
  intention: IntentionRecherche | null
  /** La règle du cours qui répond à une question courte (« loi d'ohm ») - null le plus souvent : seulement quand
   * tout est net, jamais sur un onglet ou une page suivante. */
  reponse: CarteReponseRecherche | null
}

/** Un cours (résultat ordinaire) avec sa RÈGLE en Markdown : la section publique de son aperçu. */
export interface CarteReponseRecherche extends ResultatRecherche {
  regle_md: string
}

/** Ce que le moteur a compris d'une requête comme « bac c maths 2019 corrigé » : des filtres, que l'élève
 * peut retirer un à un (paramètre `sans`), et des types de contenu qui passent devant. */
export interface IntentionRecherche {
  cursus: { libelle: string; ids: number[] } | null
  matiere: { libelle: string; codes: string[] } | null
  annees: number[]
  types: TypeResultatRecherche[]
  /** Mots d'intention retirés de la recherche (« corrige », « sujet »...), ramenés au singulier. */
  mots_type: string[]
  /** Vrai quand ces filtres ne donnaient aucun résultat : ils ont été abandonnés, les mots cherchés tels quels. */
  ignoree: boolean
}

/** Ce que l'élève est peut-être en train d'écrire : un intitulé de thème et sa matière. */
export interface CompletionRecherche {
  texte: string
  matiere: string
}

export type RegleChoix =
  | { type: "parmi"; portee: string; repondre: number; sur: number; exercices?: number[] }
  | { type: "ou"; portee: string; options: string[][] }
  // « n questions, TOUTES dans une seule section » : `portee` n'est qu'un libellé ; sans `groupes`, la règle
  // vaut pour toute l'épreuve, avec elle seulement pour ces sections (Additional Maths : B OU C, A obligatoire).
  | { type: "section_unique"; portee: string; repondre: number; groupes?: string[]; exercices?: number[] }
  // « n questions au total, dont au moins `minimum` dans chacun des `groupes` » (« at least ONE from each section »).
  | { type: "total"; portee: string; repondre: number; minimum: number; groupes: string[]; exercices?: number[] }
  // Consigne qu'aucune autre forme n'exprime ; texte dans la langue du sujet, sans effet sur la note.
  | { type: "consigne"; portee: string; texte: string }

/** Une tentative de quiz terminée, vue depuis l'historique (voir quiz.historique côté backend). */
export interface QuizHistoriqueItem {
  id: number
  mode: ModeQuiz
  cursus: number
  cursus_display: string
  subject: number | null
  subject_label: string
  theme: string
  started_at: string
  completed_at: string
  // Somme des temps de réponse, absente si une question n'a pas de temps (jamais une durée partielle).
  duree_secondes: number | null
  score: number
  total_questions: number
  /** Questions répondues : le résultat note sur elles, l'historique aussi (les passées ne comptent pas). */
  questions_repondues: number
  pourcentage: number
  // Session d'origine quand c'est un rejeu, sinon null.
  rejeu_de: number | null
  numero_tentative: number
  nb_tentatives: number
  // Quiz chronométré : temps alloué et temps utilisé (null sans chrono).
  chrono_actif?: boolean
  duree_limite_secondes?: number | null
  temps_utilise_secondes?: number | null
}

/** Une question telle qu'elle a été présentée lors de la tentative : tout vient de l'instantané figé. */
export interface QuizHistoriqueQuestion {
  id: number
  ordre: number
  enonce_markdown: string
  type_reponse: TypeReponse
  choix: QuizChoix[]
  theme: string
  theme_id: number | null
  subject_code: string | null
  /** Id de la matière (CompetenceItem seulement) : « Noter cette erreur » range la note dans son dossier. */
  subject_id?: number | null
  subject_label: string
  reponse_correcte: string
  corrige_markdown: string
  // Faux si le contenu d'origine a été supprimé depuis : l'instantané suffit à la consultation.
  contenu_disponible: boolean
  // La clé actuelle diffère de celle de cette tentative : simple mention, la note ne change jamais.
  cle_modifiee: boolean
  snapshot_retroactif: boolean
  // Historique pré-bascule uniquement.
  numero?: string
  enonce_intro_markdown?: string
  // Null si la question n'a pas reçu de réponse.
  reponse: {
    reponse_choisie: string
    resultat_declare: string
    est_correcte: boolean
    temps_secondes: number | null
  } | null
}

export interface QuizHistoriqueDetail extends QuizHistoriqueItem {
  // Instantané rempli après coup : le contenu affiché peut différer de ce que l'élève a vu.
  snapshot_retroactif: boolean
  peut_rejouer: boolean
  questions: QuizHistoriqueQuestion[]
}

/** Une tentative commencée et pas terminée, à reprendre (voir quiz.historique.en_cours côté backend). */
export interface QuizEnCoursItem {
  id: number
  mode: ModeQuiz
  cursus: number
  cursus_display: string
  subject: number | null
  subject_label: string
  theme: string
  theme_id?: number | null
  started_at: string
  derniere_reponse_at: string
  nb_repondues: number
  total_questions: number
  // Tout est répondu mais le quiz n'est pas rendu : reprendre mène à « terminer ».
  a_terminer: boolean
  rejeu_de: number | null
  // Quiz chronométré : l'échéance (voir quiz.chrono) a pu passer pendant que l'élève était parti.
  chrono_actif?: boolean
  chrono_ecoule?: boolean
  echeance?: string | null
}

// Revendeurs - voir backend/revendeurs/views.py.
export type TypeRevendeur = "COMMERCIAL" | "REPETITEUR" | "ECOLE_CENTRE"
export type StatutRevendeur = "EN_ATTENTE" | "ACTIF" | "SUSPENDU" | "RESILIE"
export type EtatCommission = "EN_ATTENTE" | "ACQUISE" | "RETENUE" | "PAYEE" | "ANNULEE"

export interface EspaceRevendeur {
  nom_affiche: string
  type: TypeRevendeur
  code: string
  statut: StatutRevendeur
  taux_base_pct: number
  /** Commerciaux seulement : à partir de `seuil` ventes dans le mois, les suivantes sont à `taux_pct`. */
  palier: { seuil: number; taux_pct: number } | null
  ventes_du_mois: number
  nb_clients: number
  montants: { en_attente: number; acquise: number; retenue: number; payee: number }
  /** Montant minimum d'un versement : en dessous, le solde est reporté au mois suivant. */
  seuil_versement: number
  /** Commissions déjà payées puis annulées pour fraude : déduites du prochain versement. */
  reprises_en_cours: number
}

export interface VenteRevendeur {
  id: number
  created_at: string
  /** Initiales et fin du numéro : jamais de coordonnées complètes. */
  client: string
  plan: string
  base_fcfa: number
  taux_pct: number
  montant_fcfa: number
  etat: EtatCommission
}

export type StatutCandidature = "BROUILLON" | "SOUMISE" | "A_COMPLETER" | "ACCEPTEE" | "REFUSEE" | "RETIREE"

export interface CandidatureRevendeur {
  id: number
  statut: StatutCandidature
  type: TypeRevendeur | ""
  nom_affiche: string
  ville: string
  presentation: string
  etablissement: string
  fonction: string
  operateur_versement: "ORANGE" | "MTN" | ""
  /** Format local à 9 chiffres. */
  numero_versement: string
  /** Le candidat a prouvé la possession de ce numéro par code SMS. */
  numero_verifie: boolean
  /** Question de l'équipe (complément) ou raison du refus : vide dans les autres cas. */
  motif: string
  /** Code revendeur attribué, une fois la candidature acceptée. */
  code: string
  soumise_le: string | null
  etudiee_le: string | null
}

export interface EtatCandidature {
  candidature: CandidatureRevendeur | null
  peut_candidater: boolean
  /** deja_revendeur, candidature_ouverte ou refus_recent ; null quand on peut candidater. */
  raison: "deja_revendeur" | "candidature_ouverte" | "refus_recent" | null
  reouverture_le: string | null
  charte_version: string
}

export type ChampsCandidature = Partial<
  Pick<CandidatureRevendeur, "type" | "nom_affiche" | "ville" | "presentation" | "etablissement" | "fonction" | "operateur_versement" | "numero_versement">
>

export type StatutVersement = "PREPARE" | "PAYE"

export interface VersementRevendeur {
  id: number
  /** Mois de préparation, AAAA-MM. */
  periode: string
  montant_brut: number
  montant_reprises: number
  montant_net: number
  statut: StatutVersement
  operateur: string
  /** Référence de la transaction Mobile Money : vide tant que l'argent n'est pas parti. */
  reference: string
  paye_le: string | null
}

export interface RattachementRevendeur {
  peut_saisir_code: boolean
  revendeur: { nom_affiche: string } | null
}

export interface CarnetDossier {
  matiere_id: number
  matiere: string
  /** Code de la matière : sa couleur et son pictogramme (voir lib/matiereCouleur). */
  matiere_code?: string
  /** La note la plus récente du dossier, en une ligne. */
  apercu?: string
  total: number
  a_reviser: number
  epingles: number
  avec_note: number
  updated_at: string
}
export interface CarnetDossiers {
  total: number
  dossiers: CarnetDossier[]
}
/** Une Fiche EduKora (voir backend memos) : une notion, sa définition, les sessions où elle est tombée. */
export interface FicheEdukora {
  id: number
  terme: string
  /** null quand la fiche est verrouillée (sans abonnement, hors fiches gratuites). */
  definition: string | null
  exemple: string
  /** Les blocs d'une fiche de méthode (absents d'une réponse gardée en cache). */
  piege?: string
  exercice?: string
  reponse?: string
  /** Les figures (un SVG autonome, montré en image) : celle de l'exemple et celle de l'exercice « À toi ». */
  figure_exemple?: string
  figure_exercice?: string
  /** « Calcul », « Géométrie »… ; vide quand la matière n'est pas rangée par rubriques. */
  rubrique?: string
  sessions: { annee: number; origine: string }[]
  gratuit: boolean
  verrouillee: boolean
  /** Déjà gardée dans les notes de l'élève. */
  gardee: boolean
  /** Pas encore relue par un enseignant (visible en développement seulement). */
  a_relire: boolean
  matiere_id: number
  /** Le thème de la notion, avec ce qu'il a derrière lui (absent d'une réponse gardée en cache). */
  theme?: { id: number; nom: string; a_quiz: boolean; a_cours: boolean } | null
  /** Les épreuves publiées dont la fiche est tirée. */
  /** `paper` : le numéro du sujet au GCE (Paper 1, Paper 2), vide ailleurs. */
  sources?: { slug: string; titre: string; annee: number | null; paper?: number | null }[]
}
/** Une fiche gratuite montrée en aperçu (accueil, Mes notes) : avec sa matière et l'examen qu'elle prépare. */
export interface FicheApercu extends FicheEdukora {
  matiere: string
  matiere_code: string
  cursus_id: number
  examen: string
}
export interface FichesApercu {
  total: number
  fiches: FicheApercu[]
}
export interface FichesMatieres {
  abonne: boolean
  matieres: { matiere_id: number; matiere: string; matiere_code: string; total: number; gratuites: number }[]
}
export interface FichesListe {
  abonne: boolean
  fiches: FicheEdukora[]
}
export interface NotesParTheme {
  total: number
  notes: CarnetEntree[]
}
export interface CarnetPageData {
  count: number
  page: number
  page_size: number
  results: CarnetEntree[]
}
