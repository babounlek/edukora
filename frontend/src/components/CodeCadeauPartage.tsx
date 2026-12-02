import { useState } from "react"
import { Check, Copy, MessageCircle } from "lucide-react"

import type { CodeCadeau, Cursus } from "@/api/types"
import { Button } from "@/components/ui/button"
import { cursusLabel } from "@/components/CursusChips"
import { SITE_NAME } from "@/lib/site"
import { localeCourante, t, tn, useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/** « 9 décembre 2026 » : la date limite d'un code cadeau, dans la langue de la page. */
export function dateCadeau(iso: string): string {
  return new Date(iso).toLocaleDateString(localeCourante(), { day: "numeric", month: "long", year: "numeric" })
}

/** « BAC - Série C » ou « GCE O Level » : l'examen d'un cadeau. */
export function examenDuCadeau(cursus: Cursus): string {
  return cursusLabel(cursus)
}

/** Le message prêt à envoyer à la famille : ce qui est offert, le code, la date limite et l'adresse où l'activer. */
export function texteDePartage(code: Pick<CodeCadeau, "mois" | "cursus" | "code" | "expire_le" | "lien">): string {
  return tn("cad.partage_texte", code.mois, {
    examen: examenDuCadeau(code.cursus),
    code: code.code,
    date: dateCadeau(code.expire_le),
    lien: code.lien,
    site: SITE_NAME,
  })
}

/**
 * Les deux gestes pour transmettre un code : WhatsApp (le message tout prêt, la personne choisit à qui l'envoyer) et la
 * copie du message pour un SMS ou une autre messagerie. Le code est au porteur : le rappel est sous les boutons.
 */
export function PartageCodeCadeau({
  code, className,
}: { code: Pick<CodeCadeau, "mois" | "cursus" | "code" | "expire_le" | "lien">; className?: string }) {
  useI18n()
  const [copie, setCopie] = useState(false)
  const texte = texteDePartage(code)

  function copier() {
    navigator.clipboard
      ?.writeText(texte)
      .then(() => {
        setCopie(true)
        window.setTimeout(() => setCopie(false), 2000)
      })
      .catch(() => {
        // Presse-papiers refusé (navigateur ancien, page non sécurisée) : le code reste lisible à l'écran.
      })
  }

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-wrap gap-2">
        <Button asChild className="rounded-full">
          <a href={`https://wa.me/?text=${encodeURIComponent(texte)}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="size-4" aria-hidden="true" />
            {t("cad.partager_whatsapp")}
          </a>
        </Button>
        <Button type="button" variant="outline" className="rounded-full" onClick={copier}>
          {copie ? <Check className="size-4 text-success" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copie ? t("cad.copie") : t("cad.copier_message")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("cad.au_porteur")}</p>
    </div>
  )
}
