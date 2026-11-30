import { useState } from "react"
import { Eye, EyeOff, PencilLine, TriangleAlert } from "lucide-react"

import type { FicheEdukora } from "@/api/types"
import { NoteTexte } from "@/components/NoteTexte"
import { Button } from "@/components/ui/button"
import { anneesOfficielles, resumeAnnees } from "@/lib/anneesFiche"
import { t, tn, useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/**
 * Les années où la notion est tombée et, à part, les examens blancs : seules les sessions officielles font foi. Trois
 * années au plus sont nommées (« Tombé en 2018 2019 ») ; au-delà, une phrase (voir lib/anneesFiche).
 */
export function Sessions({ fiche }: { fiche: FicheEdukora }) {
  useI18n()
  const officielles = anneesOfficielles(fiche.sessions)
  const autres = fiche.sessions.filter((s) => s.origine !== "OFFICIEL").map((s) => s.annee)
  if (officielles.length === 0 && autres.length === 0) return null
  const resume = resumeAnnees(officielles)
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs">
      {resume ? (
        <span className="rounded-md bg-gold/15 px-2 py-0.5 font-semibold tabular-nums text-gold-text">{resume}</span>
      ) : (
        officielles.length > 0 && (
          <>
            <span className="font-medium text-gold-text">{tn("fe.tombe", officielles.length)}</span>
            {officielles.map((a) => (
              <span key={a} className="rounded-full bg-gold/15 px-2 py-0.5 font-semibold tabular-nums text-gold-text">
                {a}
              </span>
            ))}
          </>
        )
      )}
      {autres.length > 0 && (
        <span className="text-muted-foreground">{t("fe.blanc", { annees: [...new Set(autres)].join(", ") })}</span>
      )}
    </p>
  )
}

/**
 * Une figure de fiche (le triangle et ses côtés, le solide, le repère) : un SVG autonome, montré en image, donc sans qu'aucun
 * script n'y tourne. Fond toujours blanc : le dessin est en traits sombres, illisible sur le thème sombre.
 */
export function FigureFiche({ svg, alt, className }: { svg?: string; alt: string; className?: string }) {
  if (!svg) return null
  return (
    <img
      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={cn("mx-auto block h-auto max-h-64 w-auto max-w-full rounded-lg bg-white p-2", className)}
    />
  )
}

/** « À toi » : l'élève essaie d'abord, la réponse n'apparaît que s'il la demande. */
function ExerciceFiche({ exercice, reponse, figure }: { exercice: string; reponse: string; figure?: string }) {
  const [montree, setMontree] = useState(false)
  return (
    <div className="mt-3 rounded-xl border border-dashed border-primary/50 bg-primary/[0.05] px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
        <PencilLine className="size-3.5" aria-hidden="true" />
        {t("fe.a_toi")}
      </p>
      <NoteTexte texte={exercice} className="mt-1" />
      <FigureFiche svg={figure} alt={t("fe.figure_exercice")} className="mt-2" />
      {reponse && (
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-2 rounded-full"
            aria-expanded={montree}
            onClick={() => setMontree((v) => !v)}
          >
            {montree ? <EyeOff /> : <Eye />}
            {t(montree ? "fe.masquer_reponse" : "fe.voir_reponse")}
          </Button>
          {montree && <NoteTexte texte={reponse} className="mt-2 border-t border-dashed border-primary/30 pt-2" />}
        </>
      )}
    </div>
  )
}

/** L'exemple, le piège et l'exercice d'une fiche, chacun dans son bloc. Un bloc vide n'est pas montré. */
export function BlocsFiche({ fiche }: { fiche: FicheEdukora }) {
  useI18n()
  return (
    <>
      {fiche.exemple && (
        <div className="mt-3 rounded-xl border-l-2 border-gold/70 bg-muted/40 px-3 py-2.5">
          <FigureFiche svg={fiche.figure_exemple} alt={t("fe.figure_exemple")} className="mb-2" />
          <NoteTexte texte={fiche.exemple} />
        </div>
      )}
      {fiche.piege && (
        <div className="mt-3 rounded-xl border-l-2 border-warning bg-warning/10 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-warning-foreground dark:text-warning">
            <TriangleAlert className="size-3.5" aria-hidden="true" />
            {t("fe.piege")}
          </p>
          <NoteTexte texte={fiche.piege} className="mt-1" />
        </div>
      )}
      {fiche.exercice && (
        <ExerciceFiche exercice={fiche.exercice} reponse={fiche.reponse ?? ""} figure={fiche.figure_exercice} />
      )}
    </>
  )
}
