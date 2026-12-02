import { useState } from "react"
import { Link } from "react-router-dom"
import { CalendarClock, CheckCircle2, Clock, Gift, Loader2, RefreshCw, XCircle, type LucideIcon } from "lucide-react"

import { demanderNouveauCodeCadeau } from "@/api/endpoints"
import { ApiError } from "@/api/client"
import type { CadeauRecu, CodeCadeau, MesCadeaux, StatutCodeCadeau } from "@/api/types"
import { Button } from "@/components/ui/button"
import { cursusLabel } from "@/components/CursusChips"
import { PartageCodeCadeau, dateCadeau } from "@/components/CodeCadeauPartage"
import { LienAide } from "@/components/aide/LienAide"
import { t, tn, type CleI18n } from "@/lib/i18n"
import { cn, formatAmount } from "@/lib/utils"

/** Un statut = une icône ET un libellé, jamais la couleur seule (même règle que les paiements déclarés). */
const STATUTS: Record<StatutCodeCadeau, { cle: CleI18n; Icone: LucideIcon; puce: string }> = {
  a_activer: { cle: "pm.cad_statut_a_activer", Icone: Clock, puce: "text-warning-foreground dark:text-warning" },
  active: { cle: "pm.cad_statut_active", Icone: CheckCircle2, puce: "text-success" },
  expire: { cle: "pm.cad_statut_expire", Icone: XCircle, puce: "text-muted-foreground" },
  remplace: { cle: "pm.cad_statut_remplace", Icone: RefreshCw, puce: "text-muted-foreground" },
  annule: { cle: "pm.cad_statut_annule", Icone: XCircle, puce: "text-destructive" },
}

/** La ligne de date de chaque statut : jusqu'à quand activer, quand il l'a été, depuis quand il ne vaut plus. */
function ligneDate(code: CodeCadeau): string | null {
  if (code.statut === "a_activer") return t("pm.cad_avant", { date: dateCadeau(code.expire_le) })
  if (code.statut === "active" && code.active_le) return t("pm.cad_active_le", { date: dateCadeau(code.active_le) })
  if (code.statut === "expire") return t("pm.cad_expire_le", { date: dateCadeau(code.expire_le) })
  return null
}

function CarteCodeOffert({ code, onRemplace }: { code: CodeCadeau; onRemplace: (nouveau: CodeCadeau) => void }) {
  const statut = STATUTS[code.statut]
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const date = ligneDate(code)

  async function nouveauCode() {
    setErreur(null)
    setEnvoi(true)
    try {
      onRemplace(await demanderNouveauCodeCadeau(code.id))
    } catch (err) {
      setErreur(err instanceof ApiError ? err.message : t("cad.err_generique"))
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <li className="animate-fade-up rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
          <Gift className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-semibold leading-tight">{cursusLabel(code.cursus)}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {tn("mp.duree", code.mois)} · {dateCadeau(code.cree_le)}
          </p>
          {date && <p className="mt-0.5 text-sm font-medium text-foreground/85">{date}</p>}
        </div>
        <div className="shrink-0 text-right">
          {code.montant !== undefined && (
            <p className="font-display text-lg font-semibold tabular-nums leading-tight">
              {formatAmount(code.montant)}
              <span className="ml-1 text-xs font-medium text-muted-foreground">FCFA</span>
            </p>
          )}
          <p className={cn("mt-1 inline-flex items-center gap-1 text-xs font-semibold", statut.puce)}>
            <statut.Icone className="size-3.5" aria-hidden="true" />
            {t(statut.cle)}
          </p>
        </div>
      </div>

      {code.statut === "a_activer" && (
        <div className="mt-4 border-t border-border/60 pt-4">
          <p className="font-mono text-2xl font-semibold tracking-[0.2em] text-primary">{code.code}</p>
          <PartageCodeCadeau code={code} className="mt-3" />
        </div>
      )}

      {code.statut === "expire" && (
        <div className="mt-4 flex flex-col gap-2 border-t border-border/60 pt-4">
          {code.peut_renouveler ? (
            <>
              <p className="text-sm text-muted-foreground">{t("pm.cad_renouveler_texte")}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start rounded-full"
                disabled={envoi}
                onClick={() => void nouveauCode()}
              >
                {envoi ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-3.5" aria-hidden="true" />}
                {t("pm.cad_renouveler")}
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t("pm.cad_plus_renouvelable")}</p>
          )}
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        </div>
      )}
    </li>
  )
}

function CarteMoisRecus({ recu, montrerEnfant }: { recu: CadeauRecu; montrerEnfant: boolean }) {
  return (
    <li className="animate-fade-up rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success" aria-hidden="true">
          <Gift className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-semibold leading-tight">{cursusLabel(recu.cursus)}</p>
          {montrerEnfant && recu.profil && (
            <p className="mt-0.5 text-sm font-medium">{t("pm.pour_enfant", { prenom: recu.profil.prenom })}</p>
          )}
          <p className="mt-0.5 text-sm text-muted-foreground">
            {tn("pm.cad_recu", recu.mois)} · {dateCadeau(recu.active_le)}
          </p>
          {recu.periode_debut && recu.periode_fin && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-foreground/85">
              <CalendarClock className="size-3.5 text-primary" aria-hidden="true" />
              {t("pm.periode", { debut: dateCadeau(recu.periode_debut), fin: dateCadeau(recu.periode_fin) })}
            </p>
          )}
          {recu.message && <p className="mt-2 text-sm italic text-muted-foreground">« {recu.message} »</p>}
        </div>
        <p className="shrink-0 text-xs font-semibold text-success">{t("pm.cad_offert")}</p>
      </div>
    </li>
  )
}

/**
 * « Mes cadeaux » : les codes achetés depuis ce compte (à transmettre, activés, expirés à remplacer) et les mois reçus
 * en cadeau. Rien ne s'affiche pour un compte qui n'a ni offert ni reçu.
 */
export function SectionCadeaux({
  cadeaux, montrerEnfant, onChange,
}: { cadeaux: MesCadeaux; montrerEnfant: boolean; onChange: (cadeaux: MesCadeaux) => void }) {
  const { offerts, recus } = cadeaux
  if (offerts.length === 0 && recus.length === 0) return null

  function remplacer(ancien: CodeCadeau, nouveau: CodeCadeau) {
    onChange({ ...cadeaux, offerts: [nouveau, ...offerts.filter((c) => c.id !== ancien.id)] })
  }

  return (
    <>
      {offerts.length > 0 && (
        <section className="mb-8" aria-labelledby="cadeaux-offerts">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="cadeaux-offerts" className="text-sm font-semibold text-foreground/80">{t("pm.cad_offerts_titre")}</h2>
            <Link to="/offrir" className="text-sm font-medium text-primary hover:underline">{t("pm.cad_offrir_encore")}</Link>
          </div>
          <ul className="flex flex-col gap-3">
            {offerts.map((code) => (
              <CarteCodeOffert key={code.id} code={code} onRemplace={(nouveau) => remplacer(code, nouveau)} />
            ))}
          </ul>
          <LienAide slug="offrir-des-mois" className="mt-2 text-xs">{t("of.lien_aide")}</LienAide>
        </section>
      )}
      {recus.length > 0 && (
        <section className="mb-8" aria-labelledby="cadeaux-recus">
          <h2 id="cadeaux-recus" className="mb-3 text-sm font-semibold text-foreground/80">{t("pm.cad_recus_titre")}</h2>
          <ul className="flex flex-col gap-3">
            {recus.map((recu) => (
              <CarteMoisRecus key={recu.id} recu={recu} montrerEnfant={montrerEnfant} />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
