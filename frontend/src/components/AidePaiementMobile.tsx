import { Check, ShieldCheck, Smartphone } from "lucide-react"

import type { MobileMoneyOperator } from "@/api/types"
import { Button } from "@/components/ui/button"
import { LienAide } from "@/components/aide/LienAide"
import { SITE_NAME } from "@/lib/site"
import { t } from "@/lib/i18n"

/**
 * Le code à composer pour retrouver et valider une demande de paiement en attente, par opérateur : la demande
 * n'apparaît pas toujours d'elle-même sur le téléphone. Codes donnés par l'agrégateur avec chaque demande
 * (documentation du SDK CamPay) ; à corriger ici si un opérateur change le sien.
 */
export const CODE_VALIDATION: Record<MobileMoneyOperator, string> = { MTN: "*126#", ORANGE: "#150*50#" }
export const NOM_OPERATEUR: Record<MobileMoneyOperator, string> = { MTN: "MTN MoMo", ORANGE: "Orange Money" }

/**
 * « Rien ne s'affiche sur ton téléphone ? » : le code à composer pour retrouver la demande et la valider. L'opérateur
 * vient de l'agrégateur ; tant qu'il ne l'a pas dit, les deux codes sont donnés. Sur un téléphone, un toucher compose
 * le code (le menu de l'opérateur seulement : rien n'est validé sans le code secret du payeur).
 */
export function AideValidation({ operator }: { operator: MobileMoneyOperator | "" }) {
  const operateurs: MobileMoneyOperator[] = operator ? [operator] : ["MTN", "ORANGE"]
  return (
    <div className="w-full rounded-lg border border-border bg-muted/40 px-3.5 py-3 text-left text-sm">
      <p className="font-medium">{t("sb.ussd_titre")}</p>
      <p className="mt-1 text-muted-foreground">
        {operator
          ? t("sb.ussd_un", { code: CODE_VALIDATION[operator], operateur: NOM_OPERATEUR[operator] })
          : t("sb.ussd_deux", { mtn: CODE_VALIDATION.MTN, orange: CODE_VALIDATION.ORANGE })}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2 sm:hidden">
        {operateurs.map((op) => (
          <Button key={op} asChild variant="secondary" size="sm">
            <a href={`tel:${encodeURIComponent(CODE_VALIDATION[op])}`}>
              <Smartphone className="size-3.5" aria-hidden="true" />
              {t("sb.ussd_bouton", { code: CODE_VALIDATION[op], operateur: NOM_OPERATEUR[op] })}
            </a>
          </Button>
        ))}
      </div>
    </div>
  )
}

/**
 * Qui encaisse, et ce qui protège l'argent du payeur. La demande arrive sur le téléphone sous le nom d'un prestataire
 * que le parent ne connaît pas : c'est là qu'il hésite. CamPay est donc nommé avant le paiement, avec les garanties
 * qui tiennent au mode de paiement lui-même (code secret saisi chez l'opérateur, rien de débité sans validation, aucun
 * renouvellement). L'article d'aide dit qui est CamPay.
 */
export function ConfianceCampay() {
  const garanties = [
    t("sb.confiance_nom", { site: SITE_NAME }),
    t("sb.confiance_code", { site: SITE_NAME }),
    t("sb.confiance_debit"),
  ]
  return (
    <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
        {t("sb.confiance_titre")}
      </p>
      <ul className="mt-2 flex flex-col gap-1.5 text-xs text-muted-foreground">
        {garanties.map((texte) => (
          <li key={texte} className="flex gap-2">
            <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
            <span>{texte}</span>
          </li>
        ))}
      </ul>
      <LienAide slug="paiement-securise" className="mt-1.5 text-xs">
        {t("sb.confiance_lien")}
      </LienAide>
    </div>
  )
}
