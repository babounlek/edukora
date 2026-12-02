import { useMemo } from "react"

import type { Cursus, Plan } from "@/api/types"
import { codeSerieAffiche } from "@/lib/cursus"
import { langueCourante, t } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/**
 * Le choix d'un examen parmi ceux qui ont une offre, en puces groupées par examen : celui de la page des tarifs, repris
 * par la page « Offrir des mois » (même liste, même ordre, même libellés).
 */

export function cursusLabel(cursus: Cursus): string {
  if (cursus.series?.code.startsWith("GCE_")) return `${cursus.examen_display} - ${codeSerieAffiche(cursus.series)}`
  return `${cursus.examen_display}${cursus.series ? ` - ${t("prix.serie", { code: cursus.series.code })}` : ""}`
}

// Ordre de lecture attendu par un élève (du plus jeune au plus avancé), et non
// l'ordre de création en base (qui entrelace Probatoire et BAC série par série).
const ORDRE_EXAMENS_FR = ["BEPC", "PROBATOIRE", "BAC", "GCE_OL", "GCE_AL", "AUTRE"]
// Interface anglaise : le GCE d'abord. Un élève anglophone cherchait « GCE O Level » tout au bout d'une liste de
// cursus francophones (audit du 2026-11-12, UX-13).
const ORDRE_EXAMENS_EN = ["GCE_OL", "GCE_AL", "BEPC", "PROBATOIRE", "BAC", "AUTRE"]

function ordreExamens(): string[] {
  return langueCourante() === "en" ? ORDRE_EXAMENS_EN : ORDRE_EXAMENS_FR
}

function trierCursus(a: Cursus, b: Cursus): number {
  const ordre = ordreExamens()
  const rang = ordre.indexOf(a.examen) - ordre.indexOf(b.examen)
  if (rang !== 0) return rang
  return (a.series?.code ?? "").localeCompare(b.series?.code ?? "")
}

type GroupeCursus = { examen: string; examenLabel: string; cursus: Cursus[] }

/** Un groupe par examen (BEPC/Probatoire/BAC), dans le même ordre que trierCursus -
 * regrouper permet à la puce elle-même de ne porter que la série ("C", "TI") plutôt
 * que de répéter "BAC -" sur chacune des cinq séries d'un même examen. */
function grouperParExamen(liste: Cursus[]): GroupeCursus[] {
  const groupes = new Map<string, GroupeCursus>()
  liste.forEach((c) => {
    if (!groupes.has(c.examen)) groupes.set(c.examen, { examen: c.examen, examenLabel: c.examen_display, cursus: [] })
    groupes.get(c.examen)!.cursus.push(c)
  })
  const ordre = ordreExamens()
  return Array.from(groupes.values()).sort((a, b) => ordre.indexOf(a.examen) - ordre.indexOf(b.examen))
}

function ChipCursus({ texte, selected, onClick }: { texte: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        // min-h-11 : cible tactile de 44 px, sinon la puce ne fait qu'une trentaine de pixels de haut.
        "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
        selected
          ? "border-primary bg-primary text-primary-foreground shadow-sm"
          : "border-border bg-background text-foreground hover:border-primary/40 hover:bg-primary/5",
      )}
    >
      {texte}
    </button>
  )
}

/**
 * Sélecteur de cursus en puces cliquables plutôt qu'en menu déroulant : les options
 * sont peu nombreuses (jusqu'à 11 pour le Cameroun, souvent 1 à 3 ailleurs - voir
 * cursusVendables) et tiennent sur une ou deux lignes - les voir toutes d'un coup et
 * choisir en un clic vaut mieux que les cacher derrière un menu à ouvrir puis
 * refermer, pour un choix qui conditionne tout le reste de la page (prix et durée de
 * Jusqu'à l'Examen, destination du bouton de chaque carte).
 */
export function CursusChips({
  liste,
  selected,
  onSelect,
  label,
  centre = false,
  describedBy,
}: {
  liste: Cursus[]
  selected: string
  onSelect: (id: string) => void
  label: string
  centre?: boolean
  describedBy?: string
}) {
  const groupes = useMemo(() => grouperParExamen(liste), [liste])
  // Les examens sans série (BEPC, GCE O Level, GCE A Level) n'ont pas d'en-tête de groupe : la puce
  // porte directement leur nom. Plutôt qu'une puce pleine largeur par ligne, les examens sans série
  // qui se suivent dans l'ordre de lecture partagent une même rangée.
  const rangees = useMemo(() => {
    const resultat: Array<{ cle: string; groupe?: GroupeCursus; simples?: Cursus[] }> = []
    groupes.forEach((groupe) => {
      if (groupe.cursus.length === 1 && !groupe.cursus[0].series) {
        const derniere = resultat[resultat.length - 1]
        if (derniere?.simples) derniere.simples.push(groupe.cursus[0])
        else resultat.push({ cle: `simples-${groupe.examen}`, simples: [groupe.cursus[0]] })
      } else {
        resultat.push({ cle: groupe.examen, groupe })
      }
    })
    return resultat
  }, [groupes])
  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      className={cn("flex flex-col gap-3", centre ? "items-center" : "items-start")}
    >
      {rangees.map((rangee) =>
        rangee.simples ? (
          <div key={rangee.cle} className={cn("flex flex-wrap gap-2", centre && "justify-center")}>
            {rangee.simples.map((c) => (
              <ChipCursus
                key={c.id}
                texte={cursusLabel(c)}
                selected={selected === String(c.id)}
                onClick={() => onSelect(String(c.id))}
              />
            ))}
          </div>
        ) : (
          // Mobile : l'intitulé passe au-dessus des puces, sinon « TI » tombait seule sur une 2e ligne
          // (4,5 rem d'intitulé + cinq puces de 44 px ne tiennent pas en 303 px).
          <div
            key={rangee.cle}
            className={cn("flex flex-wrap items-center gap-x-2 gap-y-1.5", centre && "justify-center")}
          >
            <span className="w-full text-xs font-medium text-muted-foreground sm:w-[4.5rem] sm:shrink-0">
              {rangee.groupe!.examenLabel}
            </span>
            {rangee.groupe!.cursus.map((c) => (
              <ChipCursus
                key={c.id}
                texte={c.series ? codeSerieAffiche(c.series) : cursusLabel(c)}
                selected={selected === String(c.id)}
                onClick={() => onSelect(String(c.id))}
              />
            ))}
          </div>
        ),
      )}
    </div>
  )
}

/** Les cursus réellement vendables pour ce type de produit, déduits des offres
 * elles-mêmes. La base compte 179 cursus (14 pays) mais 15 seulement ont un
 * abonnement, et un seul a l'add-on Fiches : peupler la liste depuis /catalog/cursus
 * remplissait le menu de choix qui menaient tous à "Aucune offre disponible pour ce
 * cursus". Une option affichée ici mène toujours à une offre réelle. */
export function cursusVendables(plans: Plan[], productType: Plan["product_type"]): Cursus[] {
  const parId = new Map<number, Cursus>()
  plans
    .filter((plan) => plan.product_type === productType)
    .forEach((plan) => parId.set(plan.cursus.id, plan.cursus))
  return Array.from(parId.values()).sort(trierCursus)
}
