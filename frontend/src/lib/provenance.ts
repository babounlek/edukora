import { trackEvent } from "@/lib/analytics"

/**
 * Provenance du visiteur : le lien marqué par lequel il arrive (`?src=whatsapp-chaine`, `utm_source=...`, ou un
 * clic depuis Facebook, qui ajoute `fbclid`). Captée une fois au chargement (main.tsx), comme le code de
 * parrainage : un lien venu de WhatsApp ou de Facebook ouvre toujours une page complète.
 *
 * - l'arrivée est comptée (évènement `arrivee_provenance`, sans identifiant du visiteur) ;
 * - la provenance est gardée 30 jours sur l'appareil, puis envoyée avec l'inscription (users.provenance côté serveur) ;
 * - les paramètres de mesure sont retirés de l'adresse : un élève qui partage la page ne transmet pas la provenance.
 */

const CLE = "edukora:provenance"
const VALIDITE_MS = 30 * 24 * 60 * 60 * 1000
// Même forme que côté serveur (users/provenance.py) : un mot choisi par l'équipe, jamais un texte saisi.
const FORME = /^[a-z0-9][a-z0-9-]{0,39}$/
const PARAMETRES_DE_MESURE = ["src", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"]

/** « WhatsApp Chaîne » → « whatsapp-chaine » ; "" si rien d'utilisable ne reste. */
export function nettoyerProvenance(valeur: string | null): string {
  if (!valeur) return ""
  const propre = valeur
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[\s_.]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)
    .replace(/-$/, "")
  return FORME.test(propre) ? propre : ""
}

export function provenanceDeLAdresse(params: URLSearchParams): { source: string; campagne: string } | null {
  const source =
    nettoyerProvenance(params.get("src")) ||
    nettoyerProvenance(params.get("utm_source")) ||
    (params.get("fbclid") ? "facebook" : "")
  if (!source) return null
  return { source, campagne: nettoyerProvenance(params.get("utm_campaign")) }
}

export function captureProvenance() {
  const adresse = new URL(window.location.href)
  const trouvee = provenanceDeLAdresse(adresse.searchParams)
  if (!trouvee) return
  try {
    localStorage.setItem(CLE, JSON.stringify({ ...trouvee, le: Date.now() }))
  } catch {
    // Stockage refusé (navigation privée) : l'arrivée est comptée, l'inscription ne portera simplement pas la provenance.
  }
  trackEvent("arrivee_provenance", {
    source: trouvee.source,
    ...(trouvee.campagne ? { campagne: trouvee.campagne } : {}),
    page: adresse.pathname.slice(0, 200),
  })
  for (const parametre of PARAMETRES_DE_MESURE) adresse.searchParams.delete(parametre)
  // Avant le premier rendu : le routeur lit déjà l'adresse nettoyée.
  window.history.replaceState(window.history.state, "", `${adresse.pathname}${adresse.search}${adresse.hash}`)
}

/** La provenance à envoyer avec l'inscription, ou "" (aucune, illisible ou plus vieille que 30 jours). */
export function provenanceMemorisee(): string {
  try {
    const brut = localStorage.getItem(CLE)
    if (!brut) return ""
    const { source, le } = JSON.parse(brut) as { source?: string; le?: number }
    if (typeof source !== "string" || typeof le !== "number" || !FORME.test(source)) return ""
    return Date.now() - le <= VALIDITE_MS ? source : ""
  } catch {
    return ""
  }
}

/** Après une connexion : sur un appareil partagé, la personne suivante n'hérite pas de la provenance. */
export function oublierProvenance() {
  try {
    localStorage.removeItem(CLE)
  } catch {
    // Rien à oublier si le stockage est inaccessible.
  }
}
