/**
 * Nom et domaine de la plateforme - provisoires tant que le produit est en
 * conception. Toujours passer par ces constantes plutôt que d'écrire le nom
 * ou le domaine en dur : un rebuild suffit alors à tout changer d'un coup.
 */
export const SITE_NAME = import.meta.env.VITE_SITE_NAME ?? "EduKora"
export const SITE_URL = (import.meta.env.VITE_SITE_URL ?? "https://edukora.africa").replace(/\/$/, "")
export const SITE_DOMAIN = SITE_URL.replace(/^https?:\/\//, "")

// Un seul endroit pour les moyens de contact : ils figuraient en triple (pied de page, À propos,
// mentions légales), et un numéro corrigé à un endroit restait faux aux deux autres.
export const CONTACT_EMAIL = `contact@${SITE_DOMAIN}`

// L'entreprise qui édite la plateforme (mentions légales, CGU, confidentialité, pied de page). Le téléphone de
// l'éditeur et le WhatsApp partagent aujourd'hui le même numéro, mais restent deux constantes : deux moyens de
// contact qui peuvent à nouveau diverger sans toucher aux pages.
export const EDITEUR_NOM = "Kora SARL"
export const CONTACT_TELEPHONE_URL = "tel:+237689492625"
export const CONTACT_TELEPHONE_AFFICHAGE = "+237 689 49 26 25"

export const CONTACT_WHATSAPP_URL = "https://wa.me/237689492625"
export const CONTACT_WHATSAPP_AFFICHAGE = "+237 689 49 26 25"

// La chaîne WhatsApp d'EduKora (abonnement en un geste, sans échange de numéro) : un autre lien que le contact
// ci-dessus, qui ouvre une conversation. L'identifiant tient compte des majuscules.
export const CHAINE_WHATSAPP_URL = "https://whatsapp.com/channel/0029VbEQ6IaBA1exFkPUQ72H"

// La page Facebook d'EduKora (l'ancienne page JeYamo, renommée le 28/11/2026).
export const PAGE_FACEBOOK_URL = "https://www.facebook.com/edukora.africa"

/**
 * La photo du fondateur, montrée avec son mot sur l'accueil (voir MotDuFondateur). `null` tant qu'aucune photo n'est
 * prête : le mot s'affiche alors seul, sans cadre vide. Le fichier vit dans public/brand ; ses dimensions sont écrites
 * ici pour que le navigateur réserve la place avant le chargement.
 */
export const PHOTO_FONDATEUR: { src: string; largeur: number; hauteur: number } | null = {
  src: "/brand/fondateur.webp",
  largeur: 480,
  hauteur: 600,
}
