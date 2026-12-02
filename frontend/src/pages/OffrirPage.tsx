import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { AlertCircle, CalendarClock, Gift, Loader2, Send, ShieldCheck, Wallet } from "lucide-react"

import { acheterCadeau, checkPaymentStatus, listPlans } from "@/api/endpoints"
import { ApiError } from "@/api/client"
import type { CodeCadeau, MobileMoneyOperator, Plan } from "@/api/types"
import { useAuth } from "@/context/AuthContext"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ErreurChargement } from "@/components/ErreurChargement"
import { CursusChips, cursusLabel, cursusVendables } from "@/components/CursusChips"
import { ChoixDuree } from "@/components/SelecteurDuree"
import { PartageCodeCadeau, dateCadeau } from "@/components/CodeCadeauPartage"
import { AideValidation, ConfianceCampay } from "@/components/AidePaiementMobile"
import { LienAide } from "@/components/aide/LienAide"
import { trackEvent } from "@/lib/analytics"
import { useCursusDeclare } from "@/lib/cursusAccueil"
import { usePaymentConfig } from "@/lib/paymentConfig"
import { useSeo } from "@/lib/seo"
import { SITE_NAME } from "@/lib/site"
import { estAuMois, moisValides } from "@/lib/tarifs"
import { chiffresNumeroLocal } from "@/lib/telephone"
import { t, tn, useI18n } from "@/lib/i18n"
import { cn, formatAmount } from "@/lib/utils"

/** Le mot de l'acheteur survit à la connexion (il n'a rien à faire dans une adresse). */
const CLE_MOT = "edukora:offrir:mot"
const MOT_MAX = 140

// Même rythme que l'écran d'abonnement : toutes les 3 secondes pendant deux minutes, puis toutes les 10 secondes.
const SONDAGES_RAPIDES = 40
const SONDAGE_RAPIDE_MS = 3000
const SONDAGES_LENTS = 60
const SONDAGE_LENT_MS = 10_000

type Phase = "form" | "pending" | "timeout" | "failed" | "success"

function lireMot(): string {
  try {
    return sessionStorage.getItem(CLE_MOT) ?? ""
  } catch {
    return ""
  }
}

function garderMot(mot: string) {
  try {
    if (mot) sessionStorage.setItem(CLE_MOT, mot)
    else sessionStorage.removeItem(CLE_MOT)
  } catch {
    // Stockage refusé (navigation privée) : le mot sera simplement à retaper après la connexion.
  }
}

/** Les erreurs nommées par le serveur, dites dans la langue de la page. */
function messageErreur(err: unknown): string {
  if (!(err instanceof ApiError)) return t("sb.erreur_initie")
  if (err.code === "paiement_indisponible") return t("sb.err_indisponible")
  if (err.code === "numero_refuse") return t("sb.err_numero_refuse")
  if (err.code === "numero_invalide") return t("sb.erreur_numero")
  if (err.code === "message_trop_long") return t("of.err_mot", { max: MOT_MAX })
  if (err.code === "plan_non_offrable") return t("of.err_plan")
  return err.message
}

function Etape({ n, titre, children }: { n: number; titre: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-5 first:border-t-0 first:pt-0">
      <h2 className="flex items-center gap-2 font-display font-semibold">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {n}
        </span>
        {titre}
      </h2>
      {children}
    </section>
  )
}

export function OffrirPage() {
  useI18n()
  useSeo({ title: t("of.seo"), description: t("of.seo_description", { site: SITE_NAME }) })

  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { isAuthenticated, isLoading, user } = useAuth()
  const { campayActif, pret: configPrete } = usePaymentConfig()
  const cursusDeclare = useCursusDeclare()

  const [plans, setPlans] = useState<Plan[]>([])
  const [chargement, setChargement] = useState(true)
  const [erreurPlans, setErreurPlans] = useState(false)
  const [tentative, setTentative] = useState(0)
  const [selectedCursus, setSelectedCursus] = useState(searchParams.get("cursus") ?? "")
  const moisDuLien = Number(searchParams.get("mois"))
  const [moisChoisi, setMoisChoisi] = useState<number | null>(moisDuLien > 0 ? moisDuLien : null)
  const [mot, setMot] = useState(lireMot)
  const [telephone, setTelephone] = useState("")
  const [phase, setPhase] = useState<Phase>("form")
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [limiteAtteinte, setLimiteAtteinte] = useState(false)
  const [attente, setAttente] = useState<{ id: number; montant: number; operator: MobileMoneyOperator | ""; dejaEnAttente: boolean } | null>(null)
  const [code, setCode] = useState<CodeCadeau | null>(null)
  const sondageRef = useRef(0)
  const minuterieRef = useRef<number | null>(null)
  const phaseRef = useRef<Phase>("form")
  phaseRef.current = phase

  useEffect(() => {
    trackEvent("offrir_ouvert", { cursus_id: selectedCursus ? Number(selectedCursus) : undefined })
    // Une fois, à l'ouverture de la page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let annule = false
    listPlans()
      .then((liste) => {
        if (!annule) setPlans(liste)
      })
      .catch(() => {
        if (!annule) setErreurPlans(true)
      })
      .finally(() => {
        if (!annule) setChargement(false)
      })
    return () => {
      annule = true
    }
  }, [tentative])

  // L'examen que prépare le compte connecté est souvent celui de l'enfant à qui l'on offre : proposé, jamais imposé.
  useEffect(() => {
    if (!selectedCursus && cursusDeclare !== null) setSelectedCursus(String(cursusDeclare))
  }, [cursusDeclare, selectedCursus])

  useEffect(() => {
    if (user) setTelephone((actuel) => actuel || chiffresNumeroLocal(user.phone_number))
  }, [user])

  useEffect(() => () => arreterSondage(), [])

  const plansAuMois = useMemo(() => plans.filter((p) => p.product_type === "ABONNEMENT" && estAuMois(p)), [plans])
  const listeCursus = useMemo(() => cursusVendables(plansAuMois, "ABONNEMENT"), [plansAuMois])
  const plan = plansAuMois.find((p) => String(p.cursus.id) === selectedCursus)
  // Un cadeau se paie au prix de référence : jamais la remise d'une campagne en cours (décision du 2026-12-02).
  const prixMois = plan?.prix_reference ?? 0
  const mois = plan ? moisValides(plan, moisChoisi ?? 1) : 1
  const total = prixMois * mois

  function arreterSondage() {
    sondageRef.current += 1
    if (minuterieRef.current) {
      window.clearTimeout(minuterieRef.current)
      minuterieRef.current = null
    }
  }

  function suivre(transactionId: number) {
    arreterSondage()
    const moi = sondageRef.current
    let essais = 0
    const sonder = async () => {
      essais += 1
      try {
        const resultat = await checkPaymentStatus(transactionId)
        if (sondageRef.current !== moi) return
        if (resultat.operator) {
          const operator = resultat.operator
          setAttente((a) => (a && a.id === transactionId && !a.operator ? { ...a, operator } : a))
        }
        if (resultat.status === "SUCCESSFUL" && resultat.cadeau) {
          minuterieRef.current = null
          garderMot("")
          setCode(resultat.cadeau)
          setPhase("success")
          return
        }
        if (resultat.status === "FAILED") {
          minuterieRef.current = null
          if (phaseRef.current === "pending" || phaseRef.current === "timeout") setPhase("failed")
          return
        }
      } catch {
        if (sondageRef.current !== moi) return
      }
      if (essais === SONDAGES_RAPIDES && phaseRef.current === "pending") setPhase("timeout")
      if (essais >= SONDAGES_RAPIDES + SONDAGES_LENTS) {
        minuterieRef.current = null
        return
      }
      minuterieRef.current = window.setTimeout(sonder, essais < SONDAGES_RAPIDES ? SONDAGE_RAPIDE_MS : SONDAGE_LENT_MS)
    }
    minuterieRef.current = window.setTimeout(sonder, SONDAGE_RAPIDE_MS)
  }

  function allerSeConnecter() {
    garderMot(mot)
    navigate("/connexion", {
      state: {
        from: `/offrir?cursus=${selectedCursus}&mois=${mois}`,
        intent: t("of.intent"),
        recap: plan ? tn("of.recap", mois, { examen: cursusLabel(plan.cursus), montant: formatAmount(total) }) : undefined,
      },
    })
  }

  async function payer(event?: FormEvent, nouvelleDemande = false) {
    event?.preventDefault()
    if (!plan) return
    if (!isAuthenticated) {
      allerSeConnecter()
      return
    }
    setErreur(null)
    setLimiteAtteinte(false)
    setEnvoi(true)
    try {
      const reponse = await acheterCadeau({
        planId: plan.id, mois, phoneNumber: telephone, message: mot.trim(), nouvelleDemande,
      })
      setAttente({
        id: reponse.transaction_id, montant: reponse.amount, operator: reponse.operator || "",
        dejaEnAttente: Boolean(reponse.deja_en_attente),
      })
      setPhase("pending")
      suivre(reponse.transaction_id)
    } catch (err) {
      if (err instanceof ApiError && err.code === "limite_cadeaux") setLimiteAtteinte(true)
      else setErreur(messageErreur(err))
    } finally {
      setEnvoi(false)
    }
  }

  if (phase === "success" && code) {
    return (
      <div className="mx-auto max-w-2xl animate-fade-up px-4 py-8 sm:px-6 sm:py-12">
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-success/10 text-success">
            <Gift className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight sm:text-3xl">{t("of.succes_titre")}</h1>
          <p className="mt-2 text-muted-foreground">
            {tn("of.succes_texte", code.mois, { examen: cursusLabel(code.cursus) })}
          </p>
          <p
            className="mt-6 rounded-xl border-2 border-dashed border-primary/40 bg-accent px-4 py-4 text-center font-mono text-3xl font-semibold tracking-[0.2em] text-primary sm:text-4xl"
            aria-label={t("of.code_aria", { code: code.code })}
          >
            {code.code}
          </p>
          <p className="mt-3 flex items-center justify-center gap-1.5 text-sm font-medium">
            <CalendarClock className="size-4 text-primary" aria-hidden="true" />
            {t("of.a_activer_avant", { date: dateCadeau(code.expire_le) })}
          </p>
          <PartageCodeCadeau code={code} className="mt-6" />
          <p className="mt-5 text-sm text-muted-foreground">{t("of.succes_suite")}</p>
          <Button asChild variant="link" className="mt-1 h-auto px-0">
            <Link to="/mes-paiements">{t("of.voir_mes_cadeaux")}</Link>
          </Button>
        </div>
      </div>
    )
  }

  if ((phase === "pending" || phase === "timeout") && attente) {
    return (
      <div className="mx-auto max-w-xl animate-fade-up px-4 py-10 sm:px-6">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          {phase === "timeout" ? (
            <AlertCircle className="size-10 text-warning" aria-hidden="true" />
          ) : (
            <Loader2 className="size-10 animate-spin text-primary" aria-hidden="true" />
          )}
          <h1 className="font-display text-xl font-semibold">
            {phase === "timeout" ? t("sb.timeout_titre") : t("sb.confirme")}
          </h1>
          {/* Une demande précédente attend encore sur ce numéro : le serveur l'a rendue au lieu d'en envoyer une deuxième. */}
          {attente.dejaEnAttente && (
            <p role="status" className="w-full rounded-lg border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-left text-sm">
              {t("sb.deja_attente")}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {t("sb.confirme_texte", { phone: telephone, montant: formatAmount(attente.montant) })}
          </p>
          <p className="text-xs text-muted-foreground">{t("sb.confirme_campay")}</p>
          <AideValidation operator={attente.operator} />
          <p className="text-sm text-muted-foreground">{t("of.attente_code")}</p>
          {/* Pas « Annuler » : ce bouton n'annule rien chez l'opérateur, et le sondage continue derrière. */}
          <button
            type="button"
            onClick={() => setPhase("form")}
            className="min-h-11 text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
          >
            {t("sb.revenir_formulaire")}
          </button>
          <p className="text-xs text-muted-foreground">{t("of.deja_valide")}</p>
          {attente.dejaEnAttente && (
            <div className="flex flex-col items-center gap-1 border-t border-border/60 pt-3">
              <Button type="button" variant="outline" size="sm" disabled={envoi} onClick={() => void payer(undefined, true)}>
                {t("sb.nouvelle_demande")}
              </Button>
              <p className="text-xs text-muted-foreground">{t("sb.nouvelle_demande_aide")}</p>
            </div>
          )}
        </div>
      </div>
    )
  }

  const indisponible = configPrete && !campayActif

  return (
    <div className="mx-auto max-w-5xl animate-fade-up px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-8 max-w-2xl">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
          <Gift className="size-3.5" aria-hidden="true" />
          {t("of.surtitre")}
        </span>
        <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">{t("of.titre")}</h1>
        <p className="mt-2 text-muted-foreground">{t("of.sous_titre", { site: SITE_NAME })}</p>
        <ol className="mt-5 grid gap-2 text-sm sm:grid-cols-3">
          {[
            { icone: Wallet, texte: t("of.etape_payer") },
            { icone: Send, texte: t("of.etape_envoyer") },
            { icone: Gift, texte: t("of.etape_activer") },
          ].map(({ icone: Icone, texte }, i) => (
            <li key={texte} className="flex items-start gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
              <Icone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                <span className="sr-only">{i + 1}. </span>
                {texte}
              </span>
            </li>
          ))}
        </ol>
      </header>

      {chargement ? (
        <div className="h-96 animate-pulse rounded-2xl bg-muted" />
      ) : erreurPlans ? (
        <ErreurChargement
          objet={t("prix.objet_tarifs")}
          onRetry={() => {
            setErreurPlans(false)
            setChargement(true)
            setTentative((n) => n + 1)
          }}
        />
      ) : (
        <form
          onSubmit={(e) => payer(e)}
          className="grid gap-5 md:grid-cols-[minmax(0,1fr)_21rem] md:items-start lg:grid-cols-[minmax(0,1fr)_23rem]"
        >
          <div className="flex flex-col gap-6 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <Etape n={1} titre={t("of.etape1")}>
              <CursusChips
                liste={listeCursus}
                selected={selectedCursus}
                onSelect={(id) => {
                  setSelectedCursus(id)
                  setMoisChoisi(null)
                }}
                label={t("of.etape1")}
                describedBy="offrir-serie-aide"
              />
              <p id="offrir-serie-aide" className="text-xs text-muted-foreground">{t("of.serie_aide")}</p>
            </Etape>

            <Etape n={2} titre={t("sb.duree_titre")}>
              {plan ? (
                <ChoixDuree plan={plan} mois={mois} onChoisir={setMoisChoisi} afficherTitre={false} />
              ) : (
                <p className="rounded-xl border border-dashed border-input px-4 py-3 text-sm text-muted-foreground">
                  {t("prix.duree_apres_cursus")}
                </p>
              )}
            </Etape>

            <Etape n={3} titre={t("of.etape3")}>
              <Label htmlFor="offrir-mot" className="sr-only">{t("of.etape3")}</Label>
              <textarea
                id="offrir-mot"
                value={mot}
                maxLength={MOT_MAX}
                rows={2}
                onChange={(e) => setMot(e.target.value)}
                placeholder={t("of.mot_exemple")}
                className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                aria-describedby="offrir-mot-aide"
              />
              <p id="offrir-mot-aide" className="flex justify-between gap-3 text-xs text-muted-foreground">
                <span>{t("of.mot_aide")}</span>
                <span className="tabular-nums">{mot.length}/{MOT_MAX}</span>
              </p>
            </Etape>
          </div>

          <aside className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm md:sticky md:top-24 sm:p-6">
            <div aria-live="polite" className="rounded-xl border-2 border-primary bg-accent px-4 py-3.5 ring-1 ring-primary">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground">{t("sb.total")}</span>
                <span className="whitespace-nowrap font-display text-2xl font-semibold text-primary">
                  {plan ? `${formatAmount(total)} FCFA` : "-"}
                </span>
              </div>
              {plan && (
                <>
                  <p className="mt-1 text-sm">{tn("sb.total_calcul", mois, { prix: formatAmount(prixMois) })}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{cursusLabel(plan.cursus)}</p>
                </>
              )}
            </div>
            <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
              <li className="flex gap-2">
                <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                {t("of.regle_validite")}
              </li>
              <li className="flex gap-2">
                <Gift className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                {t("of.regle_debut")}
              </li>
              <li className="flex gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                {t("of.regle_remplacement")}
              </li>
            </ul>

            {isAuthenticated && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="offrir-telephone">{t("of.telephone")}</Label>
                <Input
                  id="offrir-telephone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  value={telephone}
                  onChange={(e) => setTelephone(e.target.value)}
                  placeholder="6XXXXXXXX"
                  required
                />
                <p className="text-xs text-muted-foreground">{t("of.telephone_aide")}</p>
              </div>
            )}

            {indisponible && (
              <p role="alert" className="flex gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {t("of.indisponible")}
              </p>
            )}
            {erreur && (
              <p role="alert" className="flex gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {erreur}
              </p>
            )}
            {limiteAtteinte && (
              <div role="alert" className="rounded-lg bg-warning/10 px-3 py-2 text-sm">
                <p>{t("of.limite", { n: 3 })}</p>
                <Link to="/mes-paiements" className="mt-1 inline-block font-medium text-primary hover:underline">
                  {t("of.voir_mes_cadeaux")}
                </Link>
              </div>
            )}
            {phase === "failed" && (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {t("of.echec")}
              </p>
            )}

            <Button
              type="submit"
              size="lg"
              disabled={!plan || envoi || isLoading || (isAuthenticated && indisponible)}
              className={cn("w-full", envoi && "cursor-wait")}
            >
              {envoi && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {!isAuthenticated
                ? t("of.continuer")
                : plan
                  ? t("of.payer", { montant: formatAmount(total) })
                  : t("of.choisir_examen")}
            </Button>
            {!isAuthenticated && <p className="text-xs text-muted-foreground">{t("of.connexion_aide")}</p>}
            {isAuthenticated && !indisponible && <ConfianceCampay />}
            <LienAide slug="offrir-des-mois" className="text-xs">{t("of.lien_aide")}</LienAide>
          </aside>
        </form>
      )}
    </div>
  )
}
