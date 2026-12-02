import { apiRequest } from "@/api/client"

// Même vocabulaire fermé que analytics.models.EventName côté backend - voir sa
// docstring pour la raison (jamais un nom d'évènement libre).
export type AnalyticsEventName =
  | "search_no_results"
  // Recherche globale : la source (palette, page), jamais le texte tapé - voir analytics.models.
  | "recherche_lancee"
  | "recherche_resultat_clique"
  | "payment_initiated"
  | "payment_succeeded"
  | "payment_failed"
  | "payment_timeout"
  | "quiz_started"
  | "quiz_completed"
  | "inedit_tentative_started"
  | "inedit_tentative_completed"
  | "contenu_partage"
  | "pdf_sujet_landing"
  | "pdf_sujet_inedit_landing"
  | "pdf_fiche_sujet_landing"
  | "pdf_fiche_corrige_landing"
  // Plan du jour. "plan_seance_terminee" est volontairement ABSENT de cette liste :
  // il est enregistré côté serveur, parce qu'une séance se clôt le plus souvent toute
  // seule à la fin de son quiz, sans clic à observer ici (voir
  // quiz.views._tracer_seance_terminee).
  | "plan_affiche"
  | "plan_seance_demarree"
  | "plan_verrouille_clic"
  | "plan_theme_ignore"
  | "objectif_matiere"
  // Le lendemain de l'examen, l'accueil demande comment ça s'est passé.
  | "examen_ressenti"
  // Volumes de visiteurs, anonymes compris (voir analytics.funnel côté backend).
  | "tarifs_vus"
  | "abonnement_ouvert"
  | "onboarding_termine"
  | "simulation_demarree"
  // Habitudes de retour. "app_ouverte" et "objectif_xp_atteint" sont enregistrés côté
  // serveur (voir quiz.views) : ni l'un ni l'autre ne passe par un clic observable ici.
  | "guide_affiche"
  | "guide_termine"
  | "guide_ignore"
  | "quiz_abandonne"
  | "objectif_xp_choisi"
  // Mascotte touchée : la surface (resultat, accueil) et la situation, jamais de texte - voir analytics.models.
  | "mascotte_touchee"
  // Centre d'aide : article lu, jugé utile ou non, contact WhatsApp ouvert. Slug et rubrique seulement, jamais de texte - voir analytics.models.
  | "aide_article_vu"
  | "aide_article_utile"
  | "aide_contact_clic"
  // Tarification au mois : le bouton cliqué sur /tarifs (source : bouton, barre, lien) et la durée gardée dans le tunnel.
  // Le nombre de mois et la source seulement, jamais de texte - voir analytics.models.
  | "tarifs_bouton_clic"
  | "tarifs_duree_choisie"
  // Accueil visiteur (audit du 2026-11-15) : le bouton cliqué sur la vitrine (`cible`) et l'endroit d'où l'examen est
  // déclaré (`source`, avec l'identifiant de l'examen). Jamais de texte - voir analytics.models.
  | "accueil_bouton_clic"
  | "examen_choisi"
  // Tunnel d'achat, entre les prix et le paiement (voir analytics.models) : la méthode et « achat », jamais l'adresse ni le numéro.
  | "connexion_code_demande"
  | "connexion_reussie"
  | "paiement_numero_affiche"
  // « Cette séance t'a aidé ? » : la réponse et un motif pris dans une liste fermée - voir analytics.models.
  | "seance_avis"
  // Fiches EduKora : une matière ouverte (`fiche_gardee` est enregistré par le serveur).
  | "fiche_lue"
  // Un lien vers les fiches cliqué (`source` : accueil, cours, corrige, quiz).
  | "fiche_lien_clic"
  // Arrivée par un lien marqué (`source`, `campagne`, `page`) : voir lib/provenance.ts.
  | "arrivee_provenance"
  // Offrir des mois : la page d'achat ouverte, la page d'un code ouverte (`statut`) - voir payments.cadeaux.
  | "offrir_ouvert"
  | "cadeau_ouvert"

/**
 * Fire-and-forget : voir l'audit UX, reco 5.3. Ne doit jamais faire échouer ni
 * ralentir le parcours qu'il observe - une erreur réseau ou un rejet serveur est
 * juste avalé, jamais remonté à l'appelant. `auth: "optional"` : associe
 * l'utilisateur connecté quand il y en a un, sans jamais l'exiger (la majorité des
 * évènements utiles - recherche sans résultat, abandon de paiement avant connexion -
 * viennent justement d'un visiteur pas encore authentifié).
 */
export function trackEvent(name: AnalyticsEventName, properties?: Record<string, unknown>) {
  apiRequest("/analytics/events/", { method: "POST", body: { name, properties }, auth: "optional" }).catch(() => {})
}
