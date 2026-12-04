import { toast } from "sonner"

import { API_BASE_URL, apiRequest, jetonPour } from "./client"
import { setJetonInvite } from "@/lib/invite"
import { t } from "@/lib/i18n"
import { messageLimiteAtteinte, signalerChangementQuota } from "@/lib/quotaPdf"
import type {
  CampagneEnCours,
  Accueil,
  ExamenLien,
  ExamenPageData,
  CompletionRecherche,
  Cours,
  CoursContent,
  CoursPreview,
  BanqueErreurs,
  Reussites,
  DefiSemaine,
  CarteRevision,
  BilanPeriode,
  CarnetEntree,
  CarnetDossiers,
  CarnetPageData,
  NotesParTheme,
  FichesListe,
  FichesApercu,
  FichesMatieres,
  NotesARevoir,
  CibleEtude,
  MarqueEtude,
  MarqueEtudeEnregistree,
  Country,
  Cursus,
  EtatXp,
  Difficulte,
  Epreuve,
  EpreuveContent,
  EpreuveInediteListItem,
  CandidatureRevendeur,
  ChampsCandidature,
  EspaceRevendeur,
  EtatCandidature,
  EpreuvePreview,
  Fiche,
  FicheThemeEligible,
  InscriptionInedite,
  InscriptionRepetiteur,
  ManualPayment,
  MobileMoneyAccount,
  PaymentConfig,
  ModeQuiz,
  Paginated,
  QuotaPdf,
  ParcoursModule,
  PaiementConfirme,
  PaiementEnCours,
  PaymentInitiateResponse,
  ActivationCadeau,
  CadeauConsulte,
  CodeCadeau,
  MesCadeaux,
  PaymentStatusResponse,
  Plan,
  RattachementRevendeur,
  ReponseRecherche,
  TypeResultatRecherche,
  VenteRevendeur,
  VersementRevendeur,
  MatieresChoix,
  PlanDuJour,
  Priorites,
  Profil,
  Progression,
  QuizCorrige,
  QuizEnCoursItem,
  QuizFichePdfStatus,
  QuizHistoriqueDetail,
  QuizHistoriqueItem,
  QuizQuestion,
  QuizResult,
  ReglageChrono,
  QuizEssai,
  QuizSession,
  CompteARebours,
  CursusContenu,
  AccueilVitrine,
  AvisEnvoye,
  EtatAvis,
  PlatformStats,
  QuestionExemple,
  ResumeMatiere,
  RevisionDue,
  Subject,
  Subscription,
  Temoignage,
  ThemeExercicesResponse,
  ThemesFrequentsMatiere,
  ExerciceLecture,
  ThemesFrequentsResponse,
  PaiementAReprendre,
  SimulationListItem,
  NoteEstimee,
  PaquetCartes,
  TentativeInedite,
  TentativeInediteCorrige,
  TentativeInediteListItem,
  TentativeInediteQuestion,
  TentativeInediteResult,
  MotifSignalement,
  PertesCumulees,
  User,
  WhatsAppStatus,
} from "./types"

export function requestOtp(phoneNumber: string) {
  return apiRequest<{ message: string }>("/auth/otp/request/", {
    method: "POST",
    body: { phone_number: phoneNumber },
    auth: false,
  })
}

// `provenance` : le lien marqué par lequel le visiteur est arrivé (voir lib/provenance.ts), noté seulement sur un compte
// qui vient d'être créé (voir users/provenance.py).
export function verifyOtp(phoneNumber: string, code: string, referralCode?: string, provenance?: string) {
  // Le refresh token ne fait plus partie de la réponse JSON - voir client.ts, posé
  // en cookie httpOnly directement par la réponse HTTP.
  return apiRequest<{ access: string; user: User }>("/auth/otp/verify/", {
    method: "POST",
    body: { phone_number: phoneNumber, code, referral_code: referralCode || undefined, provenance: provenance || undefined },
    auth: false,
  })
}

export function googleSignIn(credential: string, referralCode?: string, provenance?: string) {
  // Même charge utile que verifyOtp (access + user, refresh en cookie httpOnly) :
  // les deux méthodes de connexion se traitent par le même chemin côté AuthContext.
  return apiRequest<{ access: string; user: User; created: boolean }>("/auth/google/", {
    method: "POST",
    body: { credential, referral_code: referralCode || undefined, provenance: provenance || undefined },
    auth: false,
  })
}

export function linkGoogle(credential: string) {
  return apiRequest<User>("/auth/google/link/", { method: "POST", body: { credential } })
}

export function requestEmailCode(email: string) {
  return apiRequest<{ message: string }>("/auth/email/request/", {
    method: "POST",
    body: { email },
    auth: false,
  })
}

export function verifyEmailCode(email: string, code: string, referralCode?: string, provenance?: string) {
  // Même charge utile que verifyOtp et googleSignIn : les trois méthodes de connexion
  // se traitent par le même chemin côté AuthContext.
  return apiRequest<{ access: string; user: User; created: boolean }>("/auth/email/verify/", {
    method: "POST",
    body: { email, code, referral_code: referralCode || undefined, provenance: provenance || undefined },
    auth: false,
  })
}

export function requestEmailLink(email: string) {
  return apiRequest<{ message: string }>("/auth/email/link/request/", {
    method: "POST",
    body: { email },
  })
}

export function confirmEmailLink(email: string, code: string) {
  return apiRequest<User>("/auth/email/link/confirm/", {
    method: "POST",
    body: { email, code },
  })
}

export function requestPhoneChange(phoneNumber: string) {
  return apiRequest<{ message: string }>("/auth/phone/change/request/", {
    method: "POST",
    body: { phone_number: phoneNumber },
  })
}

export function confirmPhoneChange(phoneNumber: string, code: string) {
  return apiRequest<User>("/auth/phone/change/confirm/", {
    method: "POST",
    body: { phone_number: phoneNumber, code },
  })
}

export function unlinkIdentity(provider: string) {
  return apiRequest<User>(`/auth/identities/${provider}/`, { method: "DELETE" })
}

export interface UpdateProfileParams {
  full_name?: string
  pseudo?: string | null
  // Id du Cursus préparé, ou null pour effacer la déclaration - voir
  // users.serializers.UserProfileUpdateSerializer.
  cursus_prepare?: number | null
  // Langue de l'interface et des messages ("fr" | "en").
  langue?: "fr" | "en"
  // Voir users.serializers.UserProfileUpdateSerializer : exige un e-mail confirmé pour true.
  rappels_actifs?: boolean
  // true = l'élève écarte l'invitation à activer les rappels, false = il la rouvre.
  rappels_invite_refusee?: boolean
  // Bilan hebdomadaire au parent : exige un e-mail confirmé pour true, et le mode parent.
  bilan_parent_actif?: boolean
}

export function updateMe(params: UpdateProfileParams) {
  return apiRequest<User>("/auth/me/", { method: "PATCH", body: params })
}

/** Les profils (enfants) du compte - voir users.models.Profil, users.views.profils_view. */
export function listProfils() {
  return apiRequest<Profil[]>("/auth/profils/")
}

/** Ajoute un profil ("Ajouter un enfant", AccesPage.tsx) - `prenom` obligatoire. */
export function createProfil(prenom: string) {
  return apiRequest<Profil>("/auth/profils/", { method: "POST", body: { prenom } })
}

/**
 * Bascule le profil actif du compte (voir users.views.activer_profil_view) - même
 * charge utile que verifyOtp/googleSignIn/verifyEmailCode (access + user), pour que
 * AuthContext.login() et cette bascule se traitent par le même geste côté appelant
 * (setAccessToken + setUser).
 *
 * `cursusId` (optionnel) : pour le sélecteur "Examen préparé" (Header.tsx/
 * TeteAccueil.tsx), qui liste des ABONNEMENTS individuels - deux profils du même
 * compte peuvent y partager le même cursus. Sans lui, le cursus préparé est réaligné
 * par le serveur sur un examen que ce profil prépare réellement (voir
 * users.views._realigner_cursus_prepare) ; avec lui, c'est ce cursus précis qui est
 * retenu, jamais un autre du même profil.
 */
export function activerProfil(profilId: number, cursusId?: number, pin?: string, reverifier?: boolean) {
  return apiRequest<{ access: string; user: User }>(`/auth/profils/${profilId}/activer/`, {
    method: "POST",
    body:
      cursusId || pin || reverifier
        ? { ...(cursusId ? { cursus_id: cursusId } : {}), ...(pin ? { pin } : {}), ...(reverifier ? { reverifier: true } : {}) }
        : undefined,
  })
}

/** PIN parent : renvoie le jeton court du « mode parent » (voir api/client.ts). */
export function verifierPinParent(pin: string) {
  return apiRequest<{ jeton: string; expire_dans: number }>("/auth/parent/verifier/", {
    method: "POST",
    body: { pin },
  })
}

export function definirPinParent(pin: string, pinActuel?: string) {
  return apiRequest<User>("/auth/parent/pin/", {
    method: "POST",
    body: pinActuel ? { pin, pin_actuel: pinActuel } : { pin },
  })
}

export function retirerPinParent(pinActuel: string) {
  return apiRequest<User>("/auth/parent/pin/", { method: "DELETE", body: { pin_actuel: pinActuel } })
}

/** PIN parent oublié : un code part vers le numéro (ou l'e-mail confirmé) du compte. */
export function demanderReinitialisationPinParent() {
  return apiRequest<{ message: string; canal: "sms" | "email"; destination: string }>(
    "/auth/parent/reinitialiser/demander/",
    { method: "POST" },
  )
}

export function confirmerReinitialisationPinParent(code: string) {
  return apiRequest<User>("/auth/parent/reinitialiser/confirmer/", { method: "POST", body: { code } })
}

export function definirPinProfil(profilId: number, pin: string) {
  return apiRequest<Profil>(`/auth/profils/${profilId}/pin/`, { method: "POST", body: { pin } })
}

export function retirerPinProfil(profilId: number) {
  return apiRequest<Profil>(`/auth/profils/${profilId}/pin/`, { method: "DELETE" })
}

/** Connexion personnelle d'un enfant : un code part vers SON numéro, puis on le confirme. */
export function demanderConnexionProfil(profilId: number, phoneNumber: string) {
  return apiRequest<{ message: string }>(`/auth/profils/${profilId}/connexion/demander/`, {
    method: "POST",
    body: { phone_number: phoneNumber },
  })
}

export function confirmerConnexionProfil(profilId: number, phoneNumber: string, code: string) {
  return apiRequest<Profil>(`/auth/profils/${profilId}/connexion/confirmer/`, {
    method: "POST",
    body: { phone_number: phoneNumber, code },
  })
}

export function supprimerConnexionProfil(profilId: number) {
  return apiRequest<Profil>(`/auth/profils/${profilId}/connexion/`, { method: "DELETE" })
}

/** Renomme un profil existant - toujours celui du compte connecté (voir le filtre côté vue). */
export function renameProfil(profilId: number, prenom: string) {
  return apiRequest<Profil>(`/auth/profils/${profilId}/`, { method: "PATCH", body: { prenom } })
}

export function getPaiementAReprendre(signal?: AbortSignal) {
  return apiRequest<PaiementAReprendre>("/relances/paiement-a-reprendre/", { signal })
}

export function getMe() {
  // "optional" (pas le défaut strict) : appelé au démarrage sur TOUTE page, y compris
  // publiques, pour savoir silencieusement si une session existe déjà (voir
  // AuthContext) - un visiteur jamais connecté y échoue normalement (401 sans cookie
  // de refresh valide), ce n'est pas une session qui "expire" et ne doit déclencher
  // aucun toast "Session expirée".
  return apiRequest<User>("/auth/me/", { auth: "optional" })
}

export interface EpreuveFilters {
  subject?: string
  cursus?: number
  country?: string
  // fr | en : sans examen choisi, limite la liste aux matières de cette langue (voir catalog.views._filtre_langue).
  langue?: string
  lesson_type?: string
  origine?: string
  // Théorique/Pratique - voir NatureEpreuve. Distinct de `subject` : filtre orthogonal
  // à la matière, jamais encodé dans son code.
  nature?: string
  search?: string
  page?: number
  exclude_read?: boolean
  ordering?: "year" | "recent" | "popular" | "random"
  // Germe du tri aléatoire : le même germe redonne le même ordre, donc des pages suivantes cohérentes.
  seed?: number
  est_vitrine?: boolean
  // Mini-inédites seules (EpreuveInedite.est_mini) : 2 exercices, chrono court, réservées aux abonnés.
  mini?: boolean
  // Lien "s'entraîner sur ce thème" depuis ThemesFrequents - correspondance exacte sur
  // un nom de Tag déjà connu (voir catalog.views.LessonListView), pas une saisie libre.
  theme?: string
}

export function listEpreuves(filters: EpreuveFilters = {}, signal?: AbortSignal) {
  const params = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== "") params.set(key, String(value))
  })
  const query = params.toString()
  return apiRequest<Paginated<Epreuve>>(`/catalog/lessons/${query ? `?${query}` : ""}`, {
    auth: "optional",
    signal,
  })
}

export function getExamen(country: string, slug: string) {
  return apiRequest<ExamenPageData>(`/catalog/examens/${country}/${slug}/`, { auth: "optional" })
}

export function listExamens(country: string) {
  return apiRequest<ExamenLien[]>(`/catalog/examens/${country}/`, { auth: "optional" })
}

export function getEpreuve(slug: string) {
  return apiRequest<Epreuve>(`/catalog/lessons/${slug}/`, { auth: "optional" })
}

// slugOrId : accepte le slug (URL publique) ou l'id numérique (liens partagés avant
// l'introduction d'EpreuveInedite.slug) - résolu côté backend, voir
// inedit.views.epreuve_inedite_detail.
export function getEpreuveInedite(slugOrId: string) {
  return apiRequest<Epreuve>(`/inedit/epreuves/${slugOrId}/`, { auth: "optional" })
}

export function readEpreuve(slug: string) {
  // "optional" (pas le défaut strict) : une Lesson vitrine (voir has_access côté
  // backend) se lit sans connexion - un visiteur anonyme doit obtenir son contenu
  // normalement plutôt qu'un événement "session expirée" déclenché à tort par
  // l'échec du refresh silencieux d'un token qui n'a jamais existé.
  return apiRequest<EpreuveContent>(`/access/read/${slug}/`, { auth: "optional" })
}

export function previewEpreuve(slug: string) {
  return apiRequest<EpreuvePreview>(`/access/preview/${slug}/`, { auth: false })
}

export interface CoursFilters {
  subject?: string
  cursus?: number
  country?: string
  // fr | en : voir EpreuveFilters.langue.
  langue?: string
  search?: string
  page?: number
  exclude_read?: boolean
  // Ne garde que les cours qui tombent souvent à l'examen (voir catalog.FrequenceCours) - ceux du
  // cursus demandé quand `cursus` l'est aussi. `ordering: "frequent"` les classe du plus fréquent au moins.
  tombe_souvent?: boolean
  ordering?: "frequent"
  // Fait remonter les cours de ce sous-thème sans exclure le reste (voir
  // catalog.views.CoursListView) - utilisé par RelatedCours pour prioriser les
  // suggestions sur le même sous-thème que le cours consulté.
  sous_theme_prioritaire?: string
  // Restreint aux cours rattachés à ce Savoir officiel (programme.Savoir.id, voir
  // catalog.views.CoursListView) - utilisé par /parcours pour "voir tous les cours"
  // d'un savoir au-delà du plafond d'affichage de la page.
  savoir?: number
  // Pendant de `savoir` ci-dessus pour les matières en mode Parcours par fréquence
  // (voir ParcoursSavoir.theme_id) - restreint directement sur le Tag (catalog.Tag.id),
  // sans passer par Tag.savoir_officiel. Les deux sont mutuellement exclusifs.
  theme?: number
}

export function listCours(filters: CoursFilters = {}, signal?: AbortSignal) {
  const params = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== "") params.set(key, String(value))
  })
  const query = params.toString()
  return apiRequest<Paginated<Cours>>(`/catalog/cours/${query ? `?${query}` : ""}`, {
    auth: "optional",
    signal,
  })
}

export function getCours(slug: string) {
  return apiRequest<Cours>(cheminCours(slug), { auth: "optional" })
}

/** Titres de plusieurs cours en une requête ({slug: titre}) ; un cours inconnu ou non publié est absent. */
export async function getCoursTitres(slugs: string[], signal?: AbortSignal) {
  const { titres } = await apiRequest<{ titres: Record<string, string> }>(
    `/catalog/cours/titres/?slugs=${slugs.map(encodeURIComponent).join(",")}`,
    { auth: "optional", signal },
  )
  return titres
}

/**
 * Le PDF d'un cours (voir access.views.download_cours_pdf) : le PDF lui-même (Blob), ou `{statut}` tant que le
 * serveur le prépare - il faut alors redemander. Ouvert à tous, visiteur compris : la version rendue (avec ou sans
 * les exercices d'application) est décidée par le serveur d'après l'abonnement, jamais par ce client.
 */
export async function demanderCoursPdf(slug: string) {
  const reponse = await apiRequest<Blob | { statut: string }>(`/access/cours/pdf/${slug}/`, { auth: "optional", blob: true })
  // Le PDF est livré : un crédit a pu être consommé, le compteur affiché doit suivre.
  if (reponse instanceof Blob) signalerChangementQuota()
  return reponse
}

/**
 * Combien de téléchargements PDF il reste aujourd'hui (voir access.views.quota_telechargements). Sans effet de bord
 * côté serveur. `docs` : des documents au format `cours:<slug>`, `lesson:<id>`, `inedit:<id>`, `quiz:<id>:sujet`,
 * `fiche:<id>:corrige`... dont on veut savoir s'ils sont déjà téléchargés aujourd'hui.
 */
export function getQuotaPdf(docs: string[] = [], signal?: AbortSignal) {
  const query = docs.map((d) => `doc=${encodeURIComponent(d)}`).join("&")
  return apiRequest<QuotaPdf>(`/access/telechargements/quota/${query ? `?${query}` : ""}`, { auth: "optional", signal })
}

export function readCours(slug: string) {
  // "optional" (pas le défaut strict) : un Cours vitrine (voir Cours.est_vitrine,
  // dérivé de sa/ses épreuve(s) source(s)) se lit sans connexion - un visiteur anonyme
  // doit obtenir son contenu normalement plutôt qu'un événement "session expirée"
  // déclenché à tort par l'échec du refresh silencieux d'un token qui n'a jamais
  // existé. Même motif que readEpreuve.
  return apiRequest<CoursContent>(cheminLectureCours(slug), { auth: "optional" })
}

/** « Où cette notion est tombée » : les épreuves officielles qui portent un thème du cours. */
export function getCoursEpreuves(slug: string, cursus?: number, signal?: AbortSignal) {
  return apiRequest<{ total: number; annees: number[]; epreuves: { slug: string; title: string; year: number | null }[] }>(
    `/catalog/cours/${slug}/epreuves/${cursus ? `?cursus=${cursus}` : ""}`, { signal, auth: false },
  )
}

/** Les thèmes d'une épreuve qui ont des questions de quiz pour l'examen. */
export function getEpreuveQuizThemes(slug: string, cursus?: number, signal?: AbortSignal) {
  return apiRequest<{ cursus_id: number | null; themes: { theme_id: number; theme: string; questions_quiz: number }[] }>(
    `/catalog/lessons/${slug}/quiz/${cursus ? `?cursus=${cursus}` : ""}`, { signal, auth: false },
  )
}

/** Faut-il poser « Cette séance t'a aidé ? » (une seule fois, à partir de la troisième séance terminée) ? */
export function getAvisSeance(signal?: AbortSignal) {
  return apiRequest<{ demander: boolean }>("/analytics/avis-seance/", { signal })
}

export function previewCours(slug: string) {
  return apiRequest<CoursPreview>(`/access/cours/preview/${slug}/`, { auth: false })
}

/** `cursus` : ne garde que les matières ayant du contenu publié pour ce cursus (filtre
 * Examen choisi → pastilles Matière limitées à cet examen). */
export function listSubjects(
  country?: string,
  signal?: AbortSignal,
  cursus?: number,
  langue?: string,
  /** "epreuves" : seulement les matières qui ont une épreuve (annale ou inédite), sans compter les cours. */
  source?: "epreuves",
) {
  const params = new URLSearchParams()
  if (country) params.set("country", country)
  if (source) params.set("source", source)
  if (cursus) params.set("cursus", String(cursus))
  // Sans examen choisi : limite aux matières de cette langue (fr | en) - voir SubjectListView.
  if (langue && !cursus) params.set("langue", langue)
  const query = params.size ? `?${params}` : ""
  // "optional" : le jeton part s'il y en a un - « voir seulement mes matières » restreint ces pastilles à celles du
  // profil (voir catalog.views._matieres_visibles) ; sans jeton (visiteur), la liste reste complète.
  return apiRequest<Subject[]>(`/catalog/subjects/${query}`, { auth: "optional", signal })
}

/** Une question QCM d'une épreuve gratuite de cette langue (voir catalog.views.question_exemple_gratuite) ; 404 s'il n'y en a pas. */
export function getQuestionExemple(langue: string, country?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ langue })
  if (country) params.set("country", country)
  return apiRequest<QuestionExemple>(`/catalog/question-exemple/?${params}`, { auth: false, signal })
}

export function listCursus(country?: string, signal?: AbortSignal) {
  const query = country ? `?country=${country}` : ""
  return apiRequest<Cursus[]>(`/catalog/cursus/${query}`, { auth: false, signal })
}

export function getThemesFrequents(cursusId: number, subjectId: string, signal?: AbortSignal) {
  // "optional" : le teaser (voir ThemesFrequentsResponse.has_access) doit s'afficher
  // normalement pour un visiteur anonyme, jamais déclencher un événement "session
  // expirée" - même motif que readEpreuve/readCours.
  return apiRequest<ThemesFrequentsResponse>(
    `/catalog/cursus/${cursusId}/themes-frequents/?subject=${subjectId}`,
    { auth: "optional", signal },
  )
}

export function getThemesFrequentsMatieres(cursusId: number, signal?: AbortSignal) {
  return apiRequest<ThemesFrequentsMatiere[]>(`/catalog/cursus/${cursusId}/themes-frequents/matieres/`, {
    auth: "optional",
    signal,
  })
}

// Chemins d'API des contenus qu'on peut garder pour lire sans réseau (R21, voir lib/pwa) : une seule écriture, partagée entre
// l'appel et la clé du cache, pour qu'une réponse gardée soit retrouvée à l'identique.
export const cheminExerciceLecture = (tagId: number, exerciseId: number) =>
  `/catalog/themes/${tagId}/exercices/${exerciseId}/lecture/`
export const cheminThemeExercices = (cursusId: number, tagId: number, subjectId: string) =>
  `/catalog/cursus/${cursusId}/themes-frequents/${tagId}/exercices/?subject=${subjectId}`
export const cheminCours = (slug: string) => `/catalog/cours/${slug}/`
/** `compact=1` : le serveur n'envoie pas le Markdown aplati quand les sections portent déjà le même texte. */
export const cheminLectureCours = (slug: string) => `/access/cours/read/${slug}/?compact=1`

export function getExerciceLecture(tagId: number, exerciseId: number, signal?: AbortSignal) {
  // "optional" : un visiteur voit les énoncés (publics), seul le corrigé est réservé.
  return apiRequest<ExerciceLecture>(cheminExerciceLecture(tagId, exerciseId), {
    auth: "optional",
    signal,
  })
}

export function getThemeExercices(cursusId: number, tagId: number, subjectId: string, signal?: AbortSignal) {
  // "optional" : chaque exercice porte son propre has_access (voir ThemeExercice) -
  // même motif que getThemesFrequents, un visiteur anonyme voit la liste normalement.
  return apiRequest<ThemeExercicesResponse>(
    cheminThemeExercices(cursusId, tagId, subjectId),
    { auth: "optional", signal },
  )
}

export function listCountries() {
  return apiRequest<Country[]>("/catalog/countries/", { auth: false })
}

/**
 * Les chiffres et les témoignages de l'accueil visiteur, en un appel au lieu de quatre. Les totaux sont ceux des listes
 * (/epreuves, /cours, matières) pour ce pays et cette langue : le serveur interroge les mêmes vues.
 * "optional" comme ces listes : un élève connecté sans abonnement reçoit les mêmes totaux qu'elles.
 */
export function getAccueilVitrine(country: string | undefined, langue: string | undefined, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (country) params.set("country", country)
  if (langue) params.set("langue", langue)
  return apiRequest<AccueilVitrine>(`/catalog/accueil/?${params.toString()}`, { auth: "optional", signal })
}

/** Les avis publiés, dans la langue de l'interface : un avis n'est montré qu'aux visiteurs de sa langue. */
export function listTemoignages(langue?: string) {
  const suffixe = langue ? `?langue=${encodeURIComponent(langue)}` : ""
  return apiRequest<Temoignage[]>(`/catalog/temoignages/${suffixe}`, { auth: false })
}

/** Y a-t-il lieu de demander son avis à la personne connectée ? Voir catalog.avis côté backend. */
export function getEtatAvis(signal?: AbortSignal) {
  return apiRequest<EtatAvis>("/catalog/avis/", { signal })
}

/** Enregistre l'avis en brouillon : rien n'est public avant relecture dans l'admin. */
export function envoyerAvis(avis: AvisEnvoye) {
  return apiRequest<{ enregistre: boolean }>("/catalog/avis/", { method: "POST", body: avis })
}

/** Le décompte jusqu'à l'examen d'un cursus, pour un visiteur qui a choisi son examen sans compte (un compte le reçoit
 * dans `getMe`). `null` quand aucune session d'examen n'est saisie. */
export function getCompteAReboursCursus(cursusId: number, signal?: AbortSignal) {
  return apiRequest<CompteARebours | null>(`/catalog/cursus/${cursusId}/compte-a-rebours/`, { auth: false, signal })
}

export function getCursusContenu(cursusId: number, signal?: AbortSignal) {
  return apiRequest<CursusContenu>(`/catalog/cursus/${cursusId}/contenu/`, { auth: false, signal })
}

/** `langue` (fr | en) : compte le contenu de cette langue, comme les listes vers lesquelles les chiffres mènent. */
export function getPlatformStats(langue?: string) {
  return apiRequest<PlatformStats>(`/catalog/stats/${langue ? `?langue=${langue}` : ""}`, { auth: false })
}

/** Les offres, au même prix pour tous les enfants d'une famille (aucune remise famille depuis le 2026-11-13). */
export function listPlans(cursusId?: number) {
  const query = cursusId ? `?cursus=${cursusId}` : ""
  return apiRequest<Plan[]>(`/subscriptions/plans/${query}`, { auth: false })
}

/** La campagne promotionnelle ouverte (ou null), pour les écrans qui affichent un prix sans avoir chargé de plan. */
export async function getCampagneEnCours(): Promise<CampagneEnCours | null> {
  const reponse = await apiRequest<{ campagne: CampagneEnCours | null }>("/subscriptions/campagne/", { auth: false })
  return reponse.campagne
}

interface InitiatePaymentParams {
  planId: number
  phoneNumber: string
  // L'enfant pour qui cet achat est fait (voir "Ajouter un enfant", AccesPage.tsx) -
  // absent = le profil par défaut du compte (voir payments.views._resoudre_profil).
  profilId?: number
  /** Nombre de mois achetés (plan au mois, 1 à `Plan.mois_max`) - le serveur le revérifie et recalcule le montant. */
  mois?: number
  /** Envoyer une demande neuve même si une autre est encore en attente : seulement quand le payeur le demande lui-même. */
  nouvelleDemande?: boolean
}

export function initiatePayment({ planId, phoneNumber, profilId, mois, nouvelleDemande }: InitiatePaymentParams) {
  return apiRequest<PaymentInitiateResponse>("/payments/initiate/", {
    method: "POST",
    body: { plan_id: planId, phone_number: phoneNumber, profil_id: profilId, mois, nouvelle_demande: nouvelleDemande || undefined },
  })
}

/** Offrir des mois à un élève : le paiement CamPay d'un cadeau (voir payments.views_cadeaux.acheter_cadeau). */
export function acheterCadeau({
  planId, mois, phoneNumber, message, nouvelleDemande,
}: { planId: number; mois: number; phoneNumber: string; message: string; nouvelleDemande?: boolean }) {
  return apiRequest<PaymentInitiateResponse>("/payments/cadeaux/acheter/", {
    method: "POST",
    body: { plan_id: planId, mois, phone_number: phoneNumber, message, nouvelle_demande: nouvelleDemande || undefined },
  })
}

/** Les cadeaux offerts depuis ce compte et les mois reçus sur ce compte. */
export function listMesCadeaux() {
  return apiRequest<MesCadeaux>("/payments/cadeaux/mine/")
}

/** Un nouveau code de sept jours pour un code expiré sans activation (une seule fois). */
export function demanderNouveauCodeCadeau(codeId: number) {
  return apiRequest<CodeCadeau>(`/payments/cadeaux/${codeId}/nouveau-code/`, { method: "POST" })
}

/** Lecture publique d'un code : la page /cadeau/<code> s'ouvre avant toute connexion. */
export function consulterCadeau(code: string) {
  return apiRequest<CadeauConsulte>(`/payments/cadeaux/consulter/${encodeURIComponent(code)}/`, { auth: false })
}

export function activerCadeau({ code, profilId, planId }: { code: string; profilId?: number; planId?: number }) {
  return apiRequest<ActivationCadeau>("/payments/cadeaux/activer/", {
    method: "POST",
    body: { code, profil_id: profilId, plan_id: planId },
  })
}

/** La demande de paiement encore en attente du compte pour cet examen, s'il y en a une (voir payments.views.payment_en_cours). */
export function getPaiementEnCours(cursusId?: number) {
  return apiRequest<PaiementEnCours>(`/payments/en-cours/${cursusId ? `?cursus=${cursusId}` : ""}`)
}

/** Les paiements automatiques confirmés du compte (voir payments.views.list_my_transactions). */
export function listMyTransactions() {
  return apiRequest<PaiementConfirme[]>("/payments/mine/")
}

export function checkPaymentStatus(transactionId: number) {
  return apiRequest<PaymentStatusResponse>(`/payments/status/${transactionId}/`)
}

export function getPaymentConfig() {
  return apiRequest<PaymentConfig>("/payments/config/", { auth: false })
}

export function listManualPaymentMethods() {
  return apiRequest<MobileMoneyAccount[]>("/payments/manual/methods/")
}

export interface DeclareManualPaymentParams {
  planId: number
  operator: string
  amountDeclared?: number
  payerPhoneNumber: string
  transactionReference: string
  paidAt?: string
  proof?: File
  // Même rôle que InitiatePaymentParams.profilId - voir sa note.
  profilId?: number
  /** Le revendeur du client a avancé la somme depuis son propre numéro (accompagnement). */
  payeParRevendeur?: boolean
  /** Nombre de mois achetés (plan au mois) - voir InitiatePaymentParams.mois. */
  mois?: number
}

export function declareManualPayment(params: DeclareManualPaymentParams) {
  const formData = new FormData()
  formData.append("plan", String(params.planId))
  formData.append("operator", params.operator)
  if (params.amountDeclared) formData.append("amount_declared", String(params.amountDeclared))
  formData.append("payer_phone_number", params.payerPhoneNumber)
  formData.append("transaction_reference", params.transactionReference)
  if (params.paidAt) formData.append("paid_at", params.paidAt)
  if (params.proof) formData.append("proof", params.proof)
  if (params.profilId) formData.append("profil_id", String(params.profilId))
  if (params.payeParRevendeur) formData.append("paye_par_revendeur", "true")
  if (params.mois) formData.append("mois", String(params.mois))
  return apiRequest<ManualPayment>("/payments/manual/declare/", { method: "POST", body: formData })
}

export function listMyManualPayments() {
  return apiRequest<ManualPayment[]>("/payments/manual/mine/")
}

export function listMySubscriptions() {
  return apiRequest<Subscription[]>("/subscriptions/mine/")
}

/**
 * Les trois listes d'accès de TOUTE la famille. Réservé au mode parent quand le compte a un code parent : le serveur
 * répond sinon 403 `parent_requis` et le client demande le code, puis rejoue. Sans `tous`, un compte protégé ne rend
 * que le profil actif (users.parent.portee_famille).
 */
export function listMySubscriptionsFamille() {
  return apiRequest<Subscription[]>("/subscriptions/mine/?tous=1")
}

export function getMyProgression(signal?: AbortSignal) {
  return apiRequest<Progression>("/access/progression/", { signal })
}

export interface StartQuizSessionParams {
  cursus: number
  mode?: ModeQuiz
  subject?: number
  theme?: number
  // Alternative à theme : cible tous les CompetenceItem du savoir, quel que soit le
  // Tag exact qui les porte (un Savoir peut en porter plusieurs) - voir
  // ParcoursPage, qui lance toujours par savoir, jamais par theme.
  savoir?: number
  n?: number
  // « Même thème, plus dur » : seulement des questions élevées, complétées par des moyennes (voir quiz.services.generer_session).
  plus_dur?: boolean
  plus_facile?: boolean
  // Drapeau "ce quiz est l'étape finale de ma séance du jour" - le serveur ne lui
  // fait pas confiance pour DÉSIGNER une séance, il ne rattache que la séance du jour
  // de l'utilisateur (voir quiz.services.rattacher_quiz_a_la_seance). Sert à clore la
  // séance automatiquement et à en afficher le score.
  seance?: number
  // Quiz chronométré, au choix (voir quiz.chrono) : jamais sur le test de niveau ni l'étape quiz d'une séance du jour,
  // le serveur l'ignore alors. `temps_additionnel` : majoration du temps en % (0, 25, 50 ou 100).
  chrono?: boolean
  temps_additionnel?: number
}

export function startQuizSession(params: StartQuizSessionParams) {
  return apiRequest<QuizSession>("/quiz/sessions/", {
    method: "POST",
    body: params,
  })
}

export function getQuizSession(id: number) {
  return apiRequest<QuizSession>(`/quiz/sessions/${id}/`)
}

export function revealQuizCorrige(sessionId: number, quizQuestionId: number) {
  return apiRequest<QuizCorrige>(`/quiz/sessions/${sessionId}/questions/${quizQuestionId}/corrige/`)
}

export interface AnswerQuizQuestionParams {
  reponse_choisie?: string
  resultat_declare?: string
  // Secondes passées sur la question (mesurées par le client, indicatives : l'historique les additionne).
  temps_secondes?: number
}

export function answerQuizQuestion(sessionId: number, quizQuestionId: number, params: AnswerQuizQuestionParams) {
  return apiRequest<QuizQuestion>(`/quiz/sessions/${sessionId}/questions/${quizQuestionId}/answer/`, {
    method: "POST",
    body: params,
  })
}

/** Passer une question (R22) : ni réponse ni échec, elle reste à faire. */
export function passerQuizQuestion(sessionId: number, quizQuestionId: number) {
  return apiRequest<QuizQuestion>(`/quiz/sessions/${sessionId}/questions/${quizQuestionId}/passer/`, { method: "POST" })
}

/** Le coup de pouce d'une question non répondue : son rappel de méthode, jamais la réponse (R19). */
export function getIndiceQuiz(sessionId: number, quizQuestionId: number) {
  return apiRequest<{ indice_markdown: string }>(`/quiz/sessions/${sessionId}/questions/${quizQuestionId}/indice/`)
}

/** « Signaler cette question » (R22) : sans effet sur les points ni la maîtrise ; renvoyer met à jour le signalement. */
export function signalerQuestionQuiz(
  sessionId: number, quizQuestionId: number, params: { motif: MotifSignalement; commentaire?: string },
) {
  return apiRequest<{ id: number }>(`/quiz/sessions/${sessionId}/questions/${quizQuestionId}/signaler/`, {
    method: "POST",
    body: params,
  })
}

export function completeQuizSession(sessionId: number) {
  return apiRequest<QuizResult>(`/quiz/sessions/${sessionId}/completer/`, { method: "POST" })
}

/**
 * Essai gratuit SANS compte (voir quiz.essai côté backend) : routes publiques, "auth: false" -
 * jamais de token, un connecté non abonné les utilise aussi. Rien n'est enregistré côté serveur.
 */
export function listQuizEssais(signal?: AbortSignal) {
  return apiRequest<QuizEssai[]>("/quiz/essais/", { auth: false, signal })
}

/** L'inédite offerte du cursus joué, pour prolonger un essai de visiteur ; null quand il n'y en a pas. */
export function getInediteOfferteEssai(cursus: number, signal?: AbortSignal) {
  return apiRequest<{ id: number; slug: string; titre: string; country: string } | null>(
    `/quiz/essais/inedite/?cursus=${cursus}`, { auth: false, signal },
  )
}

export interface StartQuizEssaiParams {
  cursus: number
  subject: number
  theme: number
  n?: number
}

export function startQuizEssai(params: StartQuizEssaiParams) {
  return apiRequest<QuizSession>("/quiz/essais/demarrer/", { method: "POST", body: params, auth: false })
}

export function revealQuizEssaiCorrige(cursus: number, item: number) {
  return apiRequest<QuizCorrige>(`/quiz/essais/corrige/?cursus=${cursus}&item=${item}`, { auth: false })
}

export function answerQuizEssai(cursus: number, item: number, params: AnswerQuizQuestionParams) {
  return apiRequest<QuizQuestion>("/quiz/essais/repondre/", {
    method: "POST", body: { cursus, item, ...params }, auth: false,
  })
}

export function requestQuizFichePdf(sessionId: number) {
  return apiRequest<QuizFichePdfStatus>(`/quiz/sessions/${sessionId}/fiche-pdf/`, { method: "POST" })
}

/**
 * Tout l'écran "Aujourd'hui" en un appel : compte à rebours, séance du jour, état.
 * Le serveur décide de l'état (voir quiz.views.plan_du_jour_view), le frontend
 * n'en réimplémente aucune règle.
 */
export function getPlanDuJour(signal?: AbortSignal) {
  return apiRequest<PlanDuJour>("/quiz/plan-du-jour/", { signal })
}

/**
 * L'accueil d'un abonné en une seule requête (voir quiz.accueil côté backend) : le
 * plan du jour, le delta depuis la dernière visite, la trajectoire, le résumé du
 * parcours, les révisions dues, la lecture à reprendre. Enregistre la visite.
 */
export function getAccueil(signal?: AbortSignal) {
  return apiRequest<Accueil>("/quiz/accueil/", { signal })
}

/** Le réglage « Quiz chronométrés » du profil (case cochée d'emblée au lancement) - voir quiz.chrono côté backend. */
export function getReglageChrono(signal?: AbortSignal) {
  return apiRequest<ReglageChrono>("/quiz/chrono/", { signal })
}

export function definirReglageChrono(quizChronometres: boolean) {
  return apiRequest<ReglageChrono>("/quiz/chrono/", { method: "PUT", body: { quiz_chronometres: quizChronometres } })
}

/** Change le rythme quotidien (30, 50 ou 80 points d'XP) - voir quiz.xp côté backend. */
export function definirObjectifXp(objectif: number) {
  return apiRequest<EtatXp>("/quiz/xp/objectif/", { method: "POST", body: { objectif } })
}

export function terminerSeanceDuJour() {
  return apiRequest<{ statut: string; seances_cette_semaine: number }>(
    "/quiz/plan-du-jour/terminer/", { method: "POST" },
  )
}

export function getQuizFichePdfStatus(sessionId: number) {
  return apiRequest<QuizFichePdfStatus>(`/quiz/sessions/${sessionId}/fiche-pdf/`)
}

export function downloadQuizSujetPdf(sessionId: number) {
  return openPdfInNewTab(
    `${API_BASE_URL}/quiz/sessions/${sessionId}/sujet.pdf`,
    t("gl.pdf_fiche"),
  )
}

export function downloadQuizCorrigePdf(sessionId: number) {
  return openPdfInNewTab(
    `${API_BASE_URL}/quiz/sessions/${sessionId}/corrige.pdf`,
    t("gl.pdf_correction"),
  )
}

export function listQuizSubjects(cursus: number) {
  return apiRequest<Subject[]>(`/quiz/subjects/?cursus=${cursus}`)
}

export function getParcours(cursus: number, subject: number) {
  return apiRequest<ParcoursModule[]>(`/quiz/parcours/?cursus=${cursus}&subject=${subject}`)
}

export function getResumeParcours(cursus: number) {
  return apiRequest<ResumeMatiere[]>(`/quiz/parcours/resume/?cursus=${cursus}`)
}

/**
 * File "à réviser" tous cursus confondus (voir quiz.views.list_revisions_dues) -
 * l'endpoint est en place et testé depuis longtemps, mais plus aucun écran ne
 * l'appelait depuis la redirection de /revision vers /parcours.
 */
export function listRevisionsDues(signal?: AbortSignal) {
  return apiRequest<RevisionDue[]>("/quiz/revisions/", { signal })
}

export function listMyInscriptionsInedites() {
  return apiRequest<InscriptionInedite[]>("/inedit/mes-inscriptions/")
}

export function listMyInscriptionsIneditesFamille() {
  return apiRequest<InscriptionInedite[]>("/inedit/mes-inscriptions/?tous=1")
}

export function listEpreuvesInedites(cursusId: number) {
  return apiRequest<EpreuveInediteListItem[]>(`/inedit/epreuves/?cursus=${cursusId}`)
}

/** Démarre l'épreuve, ou reprend la copie déjà en cours (le serveur n'en ouvre jamais deux).
 * `nouvelle` : recommencer à zéro malgré une copie entamée en mode libre. */
export function startTentativeInedite(epreuveId: number, options: { nouvelle?: boolean } = {}) {
  return apiRequest<TentativeInedite>("/inedit/tentatives/", {
    method: "POST",
    body: { epreuve: epreuveId, ...(options.nouvelle ? { nouvelle: true } : {}) },
  })
}

/**
 * Ouvre un compte d'essai (voir users.invites) et en garde le jeton : de là, les appels `/inedit/` partent avec lui.
 * Pour essayer une inédite gratuite sans s'inscrire ; la copie est transmise au compte si l'élève en crée un ensuite.
 */
export async function creerCompteInvite(): Promise<void> {
  const { access } = await apiRequest<{ access: string }>("/auth/invite/", { method: "POST", auth: false })
  setJetonInvite(access)
}

export function getTentativeInedite(id: number) {
  return apiRequest<TentativeInedite>(`/inedit/tentatives/${id}/`)
}

export function startExamMode(tentativeId: number, options: { papier?: boolean } = {}) {
  return apiRequest<TentativeInedite>(`/inedit/tentatives/${tentativeId}/mode-examen/`, {
    method: "POST",
    body: options.papier ? { papier: true } : {},
  })
}

export function toggleQuestionMarquee(tentativeId: number, questionId: number) {
  return apiRequest<{ questions_marquees: number[] }>(
    `/inedit/tentatives/${tentativeId}/questions/${questionId}/marquer/`, { method: "POST" },
  )
}

export function revealTentativeCorrige(tentativeId: number, questionId: number) {
  return apiRequest<TentativeInediteCorrige>(`/inedit/tentatives/${tentativeId}/questions/${questionId}/corrige/`)
}

export interface AnswerTentativeQuestionParams {
  reponse_choisie?: string
  resultat_declare?: string
}

export function answerTentativeQuestion(tentativeId: number, questionId: number, params: AnswerTentativeQuestionParams) {
  return apiRequest<TentativeInediteQuestion>(`/inedit/tentatives/${tentativeId}/questions/${questionId}/answer/`, {
    method: "POST",
    body: params,
  })
}

export interface NoterTentativeQuestionParams {
  traitee?: boolean
  criteres_valides?: number[]
  points_obtenus?: number
  // "" efface la cause déjà donnée.
  cause_perte?: string
}

/** Traite / note une question ouverte - voir inedit.views.noter_question. Renvoie la
 * question à jour ET la note provisoire recalculée (champ `notation`). */
export function noterTentativeQuestion(tentativeId: number, questionId: number, params: NoterTentativeQuestionParams) {
  return apiRequest<TentativeInediteQuestion>(`/inedit/tentatives/${tentativeId}/questions/${questionId}/noter/`, {
    method: "POST",
    body: params,
  })
}

/** Simulation d'une épreuve OFFICIELLE en conditions d'examen - voir simulations côté backend. */
export function startSimulation(epreuveId: number) {
  return apiRequest<TentativeInedite>("/simulations/", { method: "POST", body: { epreuve: epreuveId } })
}

export function getSimulation(id: number) {
  return apiRequest<TentativeInedite>(`/simulations/${id}/`)
}

export function startSimulationExam(id: number, options: { papier?: boolean } = {}) {
  return apiRequest<TentativeInedite>(`/simulations/${id}/mode-examen/`, {
    method: "POST",
    body: options.papier ? { papier: true } : {},
  })
}

export function noterSimulationExercice(id: number, exerciceId: number, params: NoterTentativeQuestionParams) {
  return apiRequest<TentativeInediteQuestion>(`/simulations/${id}/exercices/${exerciceId}/noter/`, {
    method: "POST",
    body: params,
  })
}

/** Réponse à un QCM d'un Paper 1 (simulation à la question) - corrigé automatiquement côté serveur. */
export function answerSimulationQuestion(id: number, questionId: number, params: AnswerTentativeQuestionParams) {
  return apiRequest<TentativeInediteQuestion>(`/simulations/${id}/questions/${questionId}/repondre/`, {
    method: "POST",
    body: params,
  })
}

export function marquerSimulationExercice(id: number, exerciceId: number) {
  return apiRequest<{ questions_marquees: number[] }>(`/simulations/${id}/exercices/${exerciceId}/marquer/`, {
    method: "POST",
  })
}

export function completeSimulation(id: number) {
  return apiRequest<TentativeInediteResult>(`/simulations/${id}/completer/`, { method: "POST" })
}

export function getMesPertes(signal?: AbortSignal) {
  return apiRequest<PertesCumulees>("/simulations/mes-pertes/", { signal })
}

export function listMySimulations() {
  return apiRequest<SimulationListItem[]>("/simulations/mes-simulations/")
}

export function completeTentative(tentativeId: number) {
  return apiRequest<TentativeInediteResult>(`/inedit/tentatives/${tentativeId}/completer/`, { method: "POST" })
}

export function listMyTentativesInedites() {
  return apiRequest<TentativeInediteListItem[]>("/inedit/mes-tentatives/")
}

/**
 * Ouvre un PDF gated dans un nouvel onglet - pas un simple <a href target="_blank">, le
 * fichier vit sur un storage privé (voir inedit.views.download_sujet_pdf côté backend)
 * et exige le token JWT en en-tête Authorization, que le navigateur n'attache jamais
 * tout seul à une navigation classique (contrairement au cookie httpOnly du refresh
 * token).
 *
 * L'onglet est ouvert de façon SYNCHRONE, avant le moindre await : un window.open()
 * appelé après un fetch échoue silencieusement sous certains bloqueurs de popup (Safari
 * notamment), qui n'autorisent l'ouverture que dans le prolongement direct du geste
 * utilisateur. On y navigue ensuite vers l'URL objet une fois le blob récupéré.
 */
async function openPdfInNewTab(url: string, errorMessage: string) {
  const newTab = window.open("", "_blank")
  // Un invité (essai sans compte) ouvre aussi le PDF d'une inédite gratuite : son jeton part sur ces routes seulement.
  const token = jetonPour(url.startsWith(API_BASE_URL) ? url.slice(API_BASE_URL.length) : url)
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: "include",
  })
  if (!response.ok) {
    newTab?.close()
    // Quota quotidien de PDF atteint (429 du serveur) : un message clair, pas « impossible d'ouvrir ».
    if (response.status === 429) {
      const corps = await response.json().catch(() => null)
      if (corps && typeof corps === "object" && "restant" in corps) {
        toast.error(messageLimiteAtteinte(corps as QuotaPdf))
        signalerChangementQuota()
        return
      }
    }
    throw new Error(errorMessage)
  }
  const blob = await response.blob()
  // Le serveur a compté ce téléchargement : le compteur affiché doit suivre.
  signalerChangementQuota()
  const blobUrl = URL.createObjectURL(blob)
  if (newTab) {
    newTab.location.href = blobUrl
  } else {
    // Onglet bloqué malgré l'ouverture synchrone (rare) - on retombe sur la fenêtre courante.
    window.location.href = blobUrl
  }
  // Révocation différée plutôt qu'immédiate : le nouvel onglet doit avoir le temps de
  // charger la ressource avant qu'elle ne devienne invalide.
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
}

/**
 * Ouvre le PDF « sujet » d'une épreuve classique à l'adresse donnée par l'API (`sujet_pdf_url`, voir
 * access.views.download_lesson_sujet_pdf). Une adresse relative est complétée avec celle de l'API. Passe par le même
 * chemin que les autres PDF protégés : jeton et cookie du visiteur joints, quota affiché.
 */
export function ouvrirSujetClassique(url: string) {
  const complete = url.startsWith("/") ? `${API_BASE_URL}${url}` : url
  return openPdfInNewTab(complete, t("gl.pdf_sujet"))
}

export function downloadSujetPdf(epreuveId: number) {
  return openPdfInNewTab(
    `${API_BASE_URL}/inedit/epreuves/${epreuveId}/sujet.pdf`,
    t("gl.pdf_sujet"),
  )
}

export function listMyInscriptionsRepetiteur() {
  return apiRequest<InscriptionRepetiteur[]>("/fiches/mes-inscriptions/")
}

export function listMyInscriptionsRepetiteurFamille() {
  return apiRequest<InscriptionRepetiteur[]>("/fiches/mes-inscriptions/?tous=1")
}

export function getFicheEligibilite(cursusId: number, subjectId: number) {
  return apiRequest<FicheThemeEligible[]>(`/fiches/eligibilite/?cursus=${cursusId}&subject=${subjectId}`)
}

export interface CreateFicheParams {
  cursus: number
  subject: number
  themes: number[]
  difficulte?: Difficulte | ""
  n: number
  titre: string
}

export function createFiche(params: CreateFicheParams) {
  return apiRequest<Fiche>("/fiches/", { method: "POST", body: params })
}

export function listMyFiches() {
  return apiRequest<Fiche[]>("/fiches/mes-fiches/")
}

export function getFiche(id: number) {
  return apiRequest<Fiche>(`/fiches/${id}/`)
}

export function downloadFicheSujetPdf(id: number) {
  return openPdfInNewTab(`${API_BASE_URL}/fiches/${id}/sujet.pdf`, t("gl.pdf_enonce"))
}

export function downloadFicheCorrigePdf(id: number) {
  return openPdfInNewTab(`${API_BASE_URL}/fiches/${id}/corrige.pdf`, t("gl.pdf_corrige"))
}

export function getWhatsAppStatus() {
  return apiRequest<WhatsAppStatus>("/whatsapp/statut/")
}

export function optInWhatsApp() {
  return apiRequest<WhatsAppStatus>("/whatsapp/opt-in/", { method: "POST" })
}

export function optOutWhatsApp() {
  return apiRequest<WhatsAppStatus>("/whatsapp/opt-out/", { method: "POST" })
}

/**
 * Demande une séance de PLUS pour aujourd'hui (voir quiz.views.continuer_view).
 * Renvoie la même charge utile que getPlanDuJour - y compris l'état
 * "rien_a_proposer" quand il n'y avait plus rien à proposer.
 */
export function continuerSeanceDuJour() {
  return apiRequest<PlanDuJour>("/quiz/plan-du-jour/continuer/", { method: "POST" })
}

/**
 * "Ce n'est pas ce que je veux réviser" : demande une AUTRE séance pour aujourd'hui,
 * sur un thème différent (voir quiz.views.autre_chose_view). Même charge utile que
 * getPlanDuJour, avec "rien_a_proposer" quand il n'y a plus d'alternative.
 */
/**
 * Un profil précis du compte sur l'un de ses examens (voir quiz.views._cible_matieres) : sans cible, le profil actif.
 * C'est ce qui permet de choisir ou corriger les matières de chaque enfant depuis « Mes accès ».
 */
export interface CibleMatieres {
  profilId: number
  cursusId: number
}

function urlMatieres(cible?: CibleMatieres) {
  return cible ? `/quiz/matieres/?profil=${cible.profilId}&cursus=${cible.cursusId}` : "/quiz/matieres/"
}

/** Les matières que passe un profil (par défaut l'actif), et celles qu'il peut déclarer sur son cursus. */
export function getMatieres(signal?: AbortSignal, cible?: CibleMatieres) {
  return apiRequest<MatieresChoix>(urlMatieres(cible), { signal })
}

/** Remplace le choix de matières (liste vide = toutes) - voir quiz.views.matieres_view. */
export function definirMatieres(matieres: number[], cible?: CibleMatieres) {
  return apiRequest<MatieresChoix>(urlMatieres(cible), { method: "PUT", body: { matieres } })
}

/** « Voir seulement mes matières » : la préférence d'affichage seule, sans toucher à l'inscription. */
export function definirAffichageMatieres(seulementMesMatieres: boolean, cible?: CibleMatieres) {
  return apiRequest<MatieresChoix>(urlMatieres(cible), {
    method: "PUT",
    body: { seulement_mes_matieres: seulementMesMatieres },
  })
}

export function proposerAutreChose() {
  return apiRequest<PlanDuJour>("/quiz/plan-du-jour/autre-chose/", { method: "POST" })
}

/**
 * "Cette semaine, je me concentre sur cette matière" (voir
 * quiz.views.objectif_matiere_view). Même charge utile que getPlanDuJour.
 */
export function definirObjectifMatiere(subject: number) {
  return apiRequest<PlanDuJour>("/quiz/plan-du-jour/objectif/", { method: "POST", body: { subject } })
}

/** Retour à la sélection automatique de la matière. */
export function retirerObjectifMatiere() {
  return apiRequest<PlanDuJour>("/quiz/plan-du-jour/objectif/", { method: "DELETE" })
}

/**
 * "Combien de temps as-tu ?" : recompose la séance du jour pour cette durée, sans
 * changer de thème (voir quiz.views.duree_seance_view). Même charge utile que
 * getPlanDuJour.
 */
export function ajusterDureeSeance(minutes: number) {
  return apiRequest<PlanDuJour>("/quiz/plan-du-jour/duree/", { method: "POST", body: { minutes } })
}

/** L'élève vient d'ouvrir une étape cours/exercice de sa séance (voir
 * quiz.views.etape_ouverte_view). Sans effet sur le statut de la séance. */
export function marquerEtapeOuverte(cle: string) {
  return apiRequest<{ etapes_ouvertes: string[] }>("/quiz/plan-du-jour/etape-ouverte/", {
    method: "POST", body: { cle },
  })
}

/**
 * L'élève déclare avoir traité cet exercice, ou revient sur sa déclaration (voir
 * access.views.marquer_exercice_fait). Rien n'est jamais déduit d'une ouverture de
 * page : un suivi deviné serait pire que pas de suivi.
 */
/** `partReussie` (0, 50, 75 ou 100), facultatif : ce que l'élève déclare avoir réussi de l'exercice. */
export function marquerExerciceFait(exerciseId: number, fait: boolean, partReussie?: number) {
  return apiRequest<{ exercise_id: number; fait: boolean; part_reussie?: number | null; xp_gagne?: number; xp_jour?: EtatXp }>(
    `/access/exercices/${exerciseId}/fait/`,
    { method: "POST", body: partReussie === undefined ? { fait } : { fait, part_reussie: partReussie } },
  )
}

/** L'élève est arrivé au bout d'un cours : rapporte un peu d'XP, une fois par cours (voir access.views.cours_lu). */
export function marquerCoursLu(slug: string) {
  return apiRequest<{ xp_gagne: number; xp_jour: EtatXp }>(`/access/cours/${slug}/lu/`, { method: "POST" })
}

/** Bilan des 30 derniers jours de l'abonnement à ce cursus (404 si jamais abonné). */
export function getBilanPeriode(cursus: number, signal?: AbortSignal, jours: 7 | 30 = 30) {
  return apiRequest<BilanPeriode>(`/quiz/bilan-periode/?cursus=${cursus}&jours=${jours}`, { signal })
}

/** Où concentrer son temps pour l'examen (voir quiz.priorites) - 404 si jamais abonné. */
export function getPriorites(cursus: number, signal?: AbortSignal) {
  return apiRequest<Priorites>(`/quiz/priorites/?cursus=${cursus}`, { signal })
}

/** Marques d'étude (compris / signet / note) de l'élève sur un document. */
export function getMarquesEtude(cible: CibleEtude, signal?: AbortSignal) {
  return apiRequest<MarqueEtude[]>(`/access/etude/?${cible.type}=${encodeURIComponent(cible.slug)}`, { signal })
}

/** Met à jour une section : seuls les champs présents changent (voir access.etude). */
export function saveMarqueEtude(
  cible: CibleEtude,
  cle: string,
  patch: Partial<Pick<MarqueEtude, "compris" | "signet" | "note">>,
) {
  return apiRequest<MarqueEtudeEnregistree>("/access/etude/", {
    method: "PUT",
    body: { [cible.type]: cible.slug, cle, ...patch },
  })
}

/** La grille des dossiers de Mes notes : un résumé par matière, sans les notes. */
export function getCarnetDossiers(signal?: AbortSignal) {
  return apiRequest<CarnetDossiers>("/access/etude/carnet/dossiers/", { signal })
}

/** Les notes d'un dossier (ou de tous, en recherche), 20 par page. */
export function getCarnetPage(
  p: { matiere: number | null; filtre: string; q: string; tri: string; page: number },
  signal?: AbortSignal,
) {
  const qs = new URLSearchParams({ filtre: p.filtre, tri: p.tri, page: String(p.page) })
  if (p.matiere !== null) qs.set("matiere", String(p.matiere))
  if (p.q.trim()) qs.set("q", p.q.trim())
  return apiRequest<CarnetPageData>(`/access/etude/carnet/page/?${qs}`, { signal })
}

/** Une note libre : rattachée à une matière, pas à une section de cours (voir access.etude.creer_note_libre). */
export function creerNoteLibre(
  subject: number, note: string, citation = "", origine = "", source = "", avecImage = false, theme: number | null = null,
) {
  return apiRequest<CarnetEntree>("/access/etude/notes/", {
    method: "POST",
    body: { subject, note, citation, origine, source, avec_image: avecImage, theme },
  })
}

export function modifierNoteLibre(id: number, note: string, avecImage = false) {
  return apiRequest<CarnetEntree>(`/access/etude/notes/${id}/`, { method: "PUT", body: { note, avec_image: avecImage } })
}

/** Joint (ou remplace) la photo d'une note : réduite côté client (lib/reduireImage), revérifiée et réduite côté serveur. */
export function envoyerImageNote(id: number, image: Blob) {
  const formulaire = new FormData()
  formulaire.append("image", image, "note.jpg")
  return apiRequest<CarnetEntree>(`/access/etude/notes/${id}/image/`, { method: "POST", body: formulaire })
}

export function retirerImageNote(id: number) {
  return apiRequest<CarnetEntree>(`/access/etude/notes/${id}/image/`, { method: "DELETE" })
}

/** La photo d'une note, en Blob : elle est privée, une balise <img> ne porterait pas le jeton de connexion. */
export function getImageNote(id: number, signal?: AbortSignal) {
  return apiRequest<Blob>(`/access/etude/notes/${id}/image/`, { signal, blob: true })
}

/** Fiches EduKora : les matières qui en ont pour cet examen (un visiteur les lit aussi : quelques fiches sont gratuites). */
export function getFichesMatieres(cursus: number, signal?: AbortSignal) {
  return apiRequest<FichesMatieres>(`/memos/matieres/?cursus=${cursus}`, { signal, auth: "optional" })
}

/** Quelques fiches gratuites, définition comprise : l'aperçu montré à qui n'est pas abonné. */
export function getFichesApercu(pays: string, cursus: number | null, langue: string, signal?: AbortSignal) {
  const qs = new URLSearchParams({ pays })
  // Sans examen, la langue de l'interface choisit les fiches (le serveur l'ignore dès qu'un examen est donné).
  if (cursus !== null) qs.set("cursus", String(cursus))
  else qs.set("langue", langue)
  return apiRequest<FichesApercu>(`/memos/apercu/?${qs}`, { signal, auth: "optional" })
}

export function getFiches(cursus: number, matiere: number, signal?: AbortSignal) {
  return apiRequest<FichesListe>(`/memos/fiches/?cursus=${cursus}&matiere=${matiere}`, { signal, auth: "optional" })
}

/** Où se trouve une fiche : le lien « rouvrir la source » d'une note ne porte que son identifiant. */
export function situerFiche(id: number, signal?: AbortSignal) {
  return apiRequest<{ matiere_id: number; cursus_ids: number[] }>(`/memos/fiches/${id}/`, { signal, auth: "optional" })
}

/** « Garder dans mes notes » : la fiche devient une note de l'élève (terme au recto, définition au verso). */
export function garderFiche(id: number) {
  return apiRequest<CarnetEntree>(`/memos/fiches/${id}/garder/`, { method: "POST" })
}

/** Les notes de l'élève sur un thème : remises sous ses yeux après une erreur de quiz, en tête des exercices du thème. */
export function getNotesParTheme(theme: number, signal?: AbortSignal) {
  return apiRequest<NotesParTheme>(`/access/etude/notes/par-theme/?theme=${theme}`, { signal })
}

export function supprimerNoteLibre(id: number) {
  return apiRequest<void>(`/access/etude/notes/${id}/`, { method: "DELETE" })
}

/** Épingle ou désépingle une note en haut de son dossier. */
export function epinglerNote(genre: CarnetEntree["genre"], id: number, epingle: boolean) {
  return apiRequest<{ epingle: boolean }>("/access/etude/notes/epingler/", { method: "POST", body: { genre, id, epingle } })
}

/** Les notes à réviser maintenant (jamais révisées ou échéance arrivée). */
export function getNotesARevoir(signal?: AbortSignal, matiere?: number) {
  return apiRequest<NotesARevoir>(`/access/etude/notes/a-revoir/${matiere ? `?matiere=${matiere}` : ""}`, { signal })
}

/** Enregistre la révision d'une note : « je m'en souviens » (savais) ou « à revoir ». */
export function noterRevueNote(genre: CarnetEntree["genre"], id: number, savais: boolean) {
  return apiRequest<{ revision_due: string }>("/access/etude/notes/revue/", { method: "POST", body: { genre, id, savais } })
}

/** Nouvelle session limitée aux questions ratées d'une session terminée. */
export function refaireLesRatees(sessionId: number) {
  return apiRequest<QuizSession>(`/quiz/sessions/${sessionId}/refaire-ratees/`, { method: "POST" })
}

/** Les cartes de révision d'un cours (la règle, ses erreurs classiques) et l'état de révision de chacune (R18). */
export function getCartesCours(slug: string, signal?: AbortSignal) {
  return apiRequest<{ cours: { slug: string; titre: string }; cartes: CarteRevision[] }>(`/quiz/cartes/cours/${slug}/`, { signal })
}

/** Les cartes à revoir aujourd'hui, toutes matières (R18). */
export function getNoteEstimee(signal?: AbortSignal) {
  return apiRequest<NoteEstimee>("/quiz/note-estimee/", { signal })
}

export function getPaquetsCartes(signal?: AbortSignal) {
  return apiRequest<{ paquets: PaquetCartes[] }>("/quiz/cartes/paquets/", { signal })
}

export function getCartesDues(signal?: AbortSignal) {
  return apiRequest<{ total: number; cartes: CarteRevision[] }>("/quiz/cartes/dues/", { signal })
}

/**
 * Note une revue de carte : sue (revient plus tard) ou à revoir (revient demain). `xp_gagne` : 1 quand la carte était à
 * revoir (nouvelle ou à son échéance) et que le plafond du jour n'est pas atteint, 0 sinon ; `xp_jour` seulement s'il y a gain.
 */
export function noterCarte(slug: string, cle: string, savais: boolean) {
  return apiRequest<{ cle: string; palier: number; due_at: string; xp_gagne?: number; xp_jour?: EtatXp }>(`/quiz/cartes/cours/${slug}/${cle}/`, {
    method: "POST", body: { savais },
  })
}

/** Le défi de la semaine d'un cursus et où en est l'élève (R17) ; `defi: null` quand le cursus n'a pas de mini publiée. */
export function getDefiSemaine(cursusId: number, signal?: AbortSignal) {
  return apiRequest<{ defi: DefiSemaine | null }>(`/inedit/defi-semaine/?cursus=${cursusId}`, { signal })
}

/** « Mes réussites » : niveau, jalons d'étude et record de série du profil actif. */
export function getReussites(signal?: AbortSignal) {
  return apiRequest<Reussites>("/quiz/reussites/", { signal })
}

/** « Mes erreurs » : les questions ratées et pas encore réussies de ce cursus, par matière. */
export function getErreurs(cursus: number, signal?: AbortSignal) {
  return apiRequest<BanqueErreurs>(`/quiz/erreurs/?cursus=${cursus}`, { signal })
}

/** Ouvre un quiz fait des erreurs les plus anciennes (d'une matière si `subject` est donné). */
export function refaireErreurs(params: { cursus: number; subject?: number; n?: number }) {
  return apiRequest<QuizSession>("/quiz/erreurs/refaire/", { method: "POST", body: params })
}

/** Où en est le profil actif aujourd'hui : XP gagnée, objectif en vigueur (voir quiz.xp). */
export function getObjectifXp(signal?: AbortSignal) {
  return apiRequest<EtatXp>("/quiz/xp/objectif/", { signal })
}

/** Clé publique VAPID du serveur, ou `actif: false` quand le push n'y est pas configuré. */
export function getPushCle(signal?: AbortSignal) {
  return apiRequest<{ actif: boolean; cle: string }>("/relances/push/cle/", { signal })
}

/** Enregistre l'appareil qui vient d'accepter les notifications (voir relances.views). */
export function abonnerPush(abonnement: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  return apiRequest<{ abonne: boolean }>("/relances/push/abonner/", { method: "POST", body: abonnement })
}

export function desabonnerPush(endpoint: string) {
  return apiRequest<{ abonne: boolean }>("/relances/push/desabonner/", { method: "POST", body: { endpoint } })
}

export interface FiltresRecherche {
  q: string
  pays: string
  cursus?: number | null
  matiere?: string
  type?: TypeResultatRecherche
  limite?: number
  decalage?: number
  /** Chercher dans tous les examens, pas seulement celui de `cursus`. */
  elargir?: boolean
  /** Ne pas corriger la saisie (l'élève a refusé la correction proposée). */
  exact?: boolean
  /** Parties de l'intention à ne pas interpréter (cursus, matiere, annee, type) : pastilles retirées. */
  sans?: string[]
  /** Saisie en direct : jamais comptée dans le journal des recherches sans résultat. */
  rapide?: boolean
  /** fr | en : sans examen visé, limite la recherche aux contenus de cette langue (voir recherche.moteur.chercher).
   * Indéfinie : toutes les langues. */
  langue?: string
}

/** Recherche globale (thèmes, cours, épreuves, exercices, quiz). Ouverte aux visiteurs : ne renvoie
 * que de l'identité de contenu et des extraits publics, jamais un corrigé. */
export function rechercher(filtres: FiltresRecherche, signal?: AbortSignal) {
  const params = new URLSearchParams()
  params.set("q", filtres.q)
  params.set("pays", filtres.pays)
  if (filtres.cursus) params.set("cursus", String(filtres.cursus))
  if (filtres.matiere) params.set("matiere", filtres.matiere)
  if (filtres.type) params.set("type", filtres.type)
  if (filtres.limite) params.set("limite", String(filtres.limite))
  if (filtres.decalage) params.set("decalage", String(filtres.decalage))
  // Jamais `false` : le backend ne teste que la valeur "true".
  if (filtres.elargir) params.set("elargir", "true")
  if (filtres.exact) params.set("exact", "true")
  if (filtres.sans?.length) params.set("sans", filtres.sans.join(","))
  if (filtres.rapide) params.set("rapide", "true")
  if (filtres.langue) params.set("langue", filtres.langue)
  return apiRequest<ReponseRecherche>(`/recherche/?${params.toString()}`, { auth: "optional", signal })
}

/** Ce que l'élève est peut-être en train d'écrire (intitulés de thèmes), pendant la frappe. */
export function completerRecherche(
  filtres: { q: string; pays: string; cursus?: number | null; langue?: string },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ q: filtres.q, pays: filtres.pays })
  if (filtres.cursus) params.set("cursus", String(filtres.cursus))
  if (filtres.langue) params.set("langue", filtres.langue)
  return apiRequest<{ completions: CompletionRecherche[] }>(`/recherche/completer/?${params.toString()}`, {
    auth: false,
    signal,
  })
}

/** Les tentatives de quiz terminées du profil actif, la plus récente d'abord (voir quiz.historique). */
// Une réponse qui n'a pas la forme attendue (ex. une page HTML renvoyée à la place de l'API par un proxy
// mal configuré : apiRequest rend alors null) doit devenir une ERREUR de chargement, que la page sait
// afficher et réessayer - pas un plantage de rendu de toute la page.
function reponseInattendue(): never {
  throw new Error("Réponse inattendue du serveur")
}

export async function listQuizHistorique(page = 1, signal?: AbortSignal) {
  const donnees = await apiRequest<Paginated<QuizHistoriqueItem>>(`/quiz/historique/?page=${page}`, { signal })
  if (!donnees || !Array.isArray(donnees.results)) reponseInattendue()
  return donnees
}

/** Une tentative terminée en lecture seule : questions, réponses données, corrections, score. */
export async function getQuizHistoriqueDetail(sessionId: number, signal?: AbortSignal) {
  const donnees = await apiRequest<QuizHistoriqueDetail>(`/quiz/historique/${sessionId}/`, { signal })
  if (!donnees || !Array.isArray(donnees.questions)) reponseInattendue()
  return donnees
}

/** Rejoue une tentative terminée : une NOUVELLE session, mêmes questions, sans toucher à l'ancienne. */
export function rejouerQuiz(sessionId: number, options: { chrono?: boolean; temps_additionnel?: number } = {}) {
  return apiRequest<QuizSession>(`/quiz/historique/${sessionId}/rejouer/`, { method: "POST", body: options })
}

/** Les quiz commencés et pas terminés du profil actif - « Reprendre le quiz ». */
export async function listQuizEnCours(signal?: AbortSignal) {
  const donnees = await apiRequest<QuizEnCoursItem[]>("/quiz/en-cours/", { signal })
  if (!Array.isArray(donnees)) reponseInattendue()
  return donnees
}

// Revendeurs : espace du partenaire et saisie d'un code par un compte existant.
export function getEspaceRevendeur(signal?: AbortSignal) {
  return apiRequest<EspaceRevendeur>("/revendeurs/moi/", { signal })
}

export function listVentesRevendeur(page = 1, signal?: AbortSignal) {
  return apiRequest<Paginated<VenteRevendeur>>(`/revendeurs/moi/ventes/?page=${page}`, { signal })
}

export function listVersementsRevendeur(signal?: AbortSignal) {
  return apiRequest<Paginated<VersementRevendeur>>("/revendeurs/moi/versements/", { signal })
}

// Candidature de revendeur : brouillon, vérification du numéro de versement par SMS, envoi, retrait.
export function getCandidatureRevendeur(signal?: AbortSignal) {
  return apiRequest<EtatCandidature>("/revendeurs/candidature/", { signal })
}

export function putCandidatureRevendeur(champs: ChampsCandidature) {
  return apiRequest<CandidatureRevendeur>("/revendeurs/candidature/", { method: "PUT", body: champs })
}

export function envoyerCodeCandidature() {
  return apiRequest<{ message: string }>("/revendeurs/candidature/envoyer-code/", { method: "POST" })
}

export function verifierNumeroCandidature(code: string) {
  return apiRequest<CandidatureRevendeur>("/revendeurs/candidature/verifier-numero/", { method: "POST", body: { code } })
}

export function soumettreCandidature(charteVersion: string, accepte: boolean) {
  return apiRequest<CandidatureRevendeur>("/revendeurs/candidature/soumettre/", {
    method: "POST",
    body: { charte_version: charteVersion, accepte },
  })
}

export function retirerCandidature() {
  return apiRequest<CandidatureRevendeur>("/revendeurs/candidature/retirer/", { method: "POST" })
}

export function getRattachementRevendeur(signal?: AbortSignal) {
  return apiRequest<RattachementRevendeur>("/revendeurs/rattachement/", { signal })
}

export function postRattachementRevendeur(code: string) {
  return apiRequest<{ revendeur: { nom_affiche: string } }>("/revendeurs/rattachement/", {
    method: "POST",
    body: { code },
  })
}

// ---- Centre d'aide (backend : aide/) ----------------------------------------------------------------------------

/** Tous les articles publiés, sans leur corps : de quoi chercher et ranger. Public, sans connexion. */
export function listAideArticles(langue: "fr" | "en") {
  return apiRequest<import("@/lib/aide/types").ArticleAideResume[]>(`/aide-api/articles/?langue=${langue}`, { auth: false })
}

export function getAideArticle(slug: string, langue: "fr" | "en") {
  return apiRequest<import("@/lib/aide/types").ArticleAideDetail>(
    `/aide-api/articles/${encodeURIComponent(slug)}/?langue=${langue}`,
    { auth: false },
  )
}

/** Le code d'assistance du compte connecté (à donner au support). */
export function getCodeAssistance() {
  return apiRequest<{ code: string }>("/aide-api/mon-code/")
}
