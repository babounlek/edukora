import { t } from "@/lib/i18n"

/**
 * Jusqu'à trois années, on les nomme : « Tombé en 2019, 2023, 2025 » est plus parlant qu'un compte. Au-delà, une phrase :
 * « Tombé 15 fois entre 2008 et 2026 » se lit d'un coup d'œil, quinze pastilles se comptent (retour du 2026-11-30).
 */
export const ANNEES_NOMMEES_MAX = 3

/** Les années où la notion est tombée à l'examen officiel, sans doublon, de la plus ancienne à la plus récente. */
export function anneesOfficielles(sessions: { annee: number; origine: string }[]): number[] {
  return [...new Set(sessions.filter((s) => s.origine === "OFFICIEL").map((s) => s.annee))].sort((a, b) => a - b)
}

/** « Tombé 15 fois entre 2008 et 2026 » quand les années sont trop nombreuses pour être nommées, sinon null. */
export function resumeAnnees(annees: number[]): string | null {
  if (annees.length <= ANNEES_NOMMEES_MAX) return null
  return t("fe.tombe_fois", { n: annees.length, debut: annees[0], fin: annees[annees.length - 1] })
}
