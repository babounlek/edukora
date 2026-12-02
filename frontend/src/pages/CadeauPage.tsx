import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useLocation, useNavigate, useParams } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertCircle, CalendarClock, CheckCircle2, Gift, Loader2, Quote, Sparkles } from "lucide-react"

import { activerCadeau, consulterCadeau, listProfils } from "@/api/endpoints"
import { ApiError } from "@/api/client"
import type { ActivationCadeau, CadeauConsulte, StatutCodeCadeau } from "@/api/types"
import { useAuth } from "@/context/AuthContext"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cursusLabel } from "@/components/CursusChips"
import { dateCadeau } from "@/components/CodeCadeauPartage"
import { LienAide } from "@/components/aide/LienAide"
import { rafraichirApresActivation } from "@/lib/accesActive"
import { trackEvent } from "@/lib/analytics"
import { useSeo } from "@/lib/seo"
import { SITE_NAME } from "@/lib/site"
import { t, tn, useI18n, type CleI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/** « abcd efgh », « ABCD-EFGH » : la forme de l'adresse, sans espace ni tiret, en majuscules. */
function codeDeLaSaisie(saisie: string): string {
  return saisie.toUpperCase().replace(/[^A-Z0-9]/g, "")
}

/** La phrase de chaque statut où le code ne peut plus s'activer. */
const TEXTE_STATUT: Record<Exclude<StatutCodeCadeau, "a_activer">, { titre: CleI18n; texte: CleI18n }> = {
  active: { titre: "cad.deja_active_titre", texte: "cad.deja_active_texte" },
  expire: { titre: "cad.expire_titre", texte: "cad.expire_texte" },
  remplace: { titre: "cad.remplace_titre", texte: "cad.remplace_texte" },
  annule: { titre: "cad.annule_titre", texte: "cad.annule_texte" },
}

function messageErreur(err: unknown): string {
  if (!(err instanceof ApiError)) return t("cad.err_generique")
  if (err.status === 429) return t("cad.err_trop_essais")
  if (err.code === "serie_refusee") return t("cad.err_serie")
  if (err.code === "profil_invalide") return t("cad.err_profil")
  return err.message
}

function SaisieCode({ initial = "", erreur }: { initial?: string; erreur?: string | null }) {
  const navigate = useNavigate()
  const [saisie, setSaisie] = useState(initial)
  const code = codeDeLaSaisie(saisie)

  function valider(event: FormEvent) {
    event.preventDefault()
    if (code.length === 8) navigate(`/cadeau/${code}`)
  }

  return (
    <form onSubmit={valider} className="flex flex-col gap-3">
      <Label htmlFor="cadeau-code">{t("cad.saisie_label")}</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="cadeau-code"
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          placeholder="ABCD-EFGH"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={12}
          className="font-mono text-lg tracking-widest uppercase sm:max-w-56"
          aria-invalid={Boolean(erreur)}
          aria-describedby={erreur ? "cadeau-code-erreur" : undefined}
        />
        <Button type="submit" disabled={code.length !== 8}>
          {t("cad.saisie_bouton")}
        </Button>
      </div>
      {erreur && (
        <p id="cadeau-code-erreur" role="alert" className="flex gap-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {erreur}
        </p>
      )}
    </form>
  )
}

function Cadre({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl animate-fade-up px-4 py-8 sm:px-6 sm:py-12">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">{children}</div>
    </div>
  )
}

export function CadeauPage() {
  useI18n()
  useSeo({ title: t("cad.seo"), description: t("cad.seo_description", { site: SITE_NAME }), noindex: true })
  const { code: codeUrl } = useParams<{ code?: string }>()
  const code = codeUrl ? codeDeLaSaisie(codeUrl) : ""

  if (!code) {
    return (
      <Cadre>
        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Gift className="size-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight">{t("cad.titre_saisie")}</h1>
        <p className="mt-2 mb-6 text-muted-foreground">{t("cad.texte_saisie")}</p>
        <SaisieCode />
        <p className="mt-6 text-sm text-muted-foreground">
          {t("cad.pas_de_code")}{" "}
          <Link to="/offrir" className="font-medium text-primary hover:underline">{t("cad.lien_offrir")}</Link>
        </p>
      </Cadre>
    )
  }
  // La clé remet l'écran à zéro quand on passe d'un code à un autre (nouvelle saisie depuis un écran d'erreur).
  return <CadeauDuCode key={code} code={code} />
}

function CadeauDuCode({ code }: { code: string }) {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const { isAuthenticated, isLoading: chargementCompte, user, updateUser } = useAuth()
  const [profilId, setProfilId] = useState<number | null>(null)
  const [planId, setPlanId] = useState<number | null>(null)
  const [changerSerie, setChangerSerie] = useState(false)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [reussite, setReussite] = useState<ActivationCadeau | null>(null)
  const suivi = useRef(false)

  const consultation = useQuery({
    queryKey: ["cadeau", code],
    queryFn: () => consulterCadeau(code),
    retry: false,
    staleTime: 0,
  })
  const cadeau: CadeauConsulte | undefined = consultation.data

  // En session enfant, le cadeau va toujours au profil ouvert : pas de choix, pas de liste des frères et sœurs.
  const choixProfil = isAuthenticated && !user?.session_restreinte
  const profils = useQuery({ queryKey: ["profils"], queryFn: listProfils, enabled: choixProfil })

  useEffect(() => {
    if (suivi.current || !consultation.isFetched) return
    suivi.current = true
    const introuvable = consultation.error instanceof ApiError && consultation.error.status === 404
    trackEvent("cadeau_ouvert", { statut: cadeau?.statut ?? (introuvable ? "introuvable" : "erreur") })
  }, [consultation.isFetched, consultation.error, cadeau])

  useEffect(() => {
    if (profilId === null && user?.profil_actif) setProfilId(user.profil_actif.id)
  }, [user, profilId])

  if (reussite) {
    return (
      <Cadre>
        <span className="flex size-12 items-center justify-center rounded-2xl bg-success/10 text-success">
          <CheckCircle2 className="size-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight">{t("cad.reussite_titre")}</h1>
        <p className="mt-2 text-muted-foreground">
          {tn("cad.reussite_texte", reussite.mois, { prenom: reussite.profil.prenom, examen: cursusLabel(reussite.cursus) })}
        </p>
        {reussite.periode_debut && reussite.periode_fin && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-medium">
            <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            {t("cad.reussite_periode", { debut: dateCadeau(reussite.periode_debut), fin: dateCadeau(reussite.periode_fin) })}
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/reviser">
              <Sparkles className="size-4" aria-hidden="true" />
              {t("cad.commencer")}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/mes-acces">{t("cad.voir_acces")}</Link>
          </Button>
        </div>
      </Cadre>
    )
  }

  if (consultation.isPending) {
    return (
      <Cadre>
        <div className="flex items-center gap-3 text-muted-foreground" role="status">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          {t("cad.chargement")}
        </div>
      </Cadre>
    )
  }

  if (consultation.isError || !cadeau) {
    const introuvable = consultation.error instanceof ApiError && consultation.error.status === 404
    return (
      <Cadre>
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          {introuvable ? t("cad.introuvable_titre") : t("cad.titre_saisie")}
        </h1>
        <p className="mt-2 mb-6 text-muted-foreground">
          {introuvable ? t("cad.introuvable_texte") : messageErreur(consultation.error)}
        </p>
        <SaisieCode initial={code} />
      </Cadre>
    )
  }

  if (cadeau.statut !== "a_activer") {
    const textes = TEXTE_STATUT[cadeau.statut]
    return (
      <Cadre>
        <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <Gift className="size-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight">{t(textes.titre)}</h1>
        <p className="mt-2 text-muted-foreground">{t(textes.texte)}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {cadeau.statut === "active" && isAuthenticated && (
            <Button asChild>
              <Link to="/mes-acces">{t("cad.voir_acces")}</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to="/cadeau">{t("cad.autre_code")}</Link>
          </Button>
        </div>
        <LienAide slug="offrir-des-mois" className="mt-4 text-sm">{t("of.lien_aide")}</LienAide>
      </Cadre>
    )
  }

  const series = cadeau.series ?? []
  const planChoisi = planId ?? cadeau.plan_id ?? null
  const cursusChoisi = series.find((s) => s.plan_id === planChoisi)?.cursus ?? cadeau.cursus
  const mois = cadeau.mois ?? 1
  const listeProfils = profils.data ?? []
  const prenomCible = choixProfil
    ? listeProfils.find((p) => p.id === profilId)?.prenom ?? user?.profil_actif?.prenom
    : user?.profil_actif?.prenom

  function seConnecter() {
    navigate("/connexion", {
      state: {
        from: location.pathname,
        intent: t("cad.intent"),
        recap: cadeau?.cursus ? tn("cad.recap", mois, { examen: cursusLabel(cadeau.cursus) }) : undefined,
      },
    })
  }

  async function activer() {
    setErreur(null)
    setEnvoi(true)
    try {
      const resultat = await activerCadeau({
        code,
        profilId: choixProfil ? profilId ?? undefined : undefined,
        planId: planChoisi && planChoisi !== cadeau?.plan_id ? planChoisi : undefined,
      })
      setReussite(resultat)
      void rafraichirApresActivation(queryClient, updateUser)
    } catch (err) {
      // Le code a changé d'état entre-temps (activé dans un autre onglet, expiré à minuit) : relire et montrer son statut.
      if (err instanceof ApiError && err.code?.startsWith("code_")) void consultation.refetch()
      else setErreur(messageErreur(err))
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl animate-fade-up px-4 py-8 sm:px-6 sm:py-12">
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="bg-primary px-6 py-6 text-primary-foreground sm:px-8">
          <p className="flex items-center gap-2 text-sm font-medium opacity-90">
            <Gift className="size-4" aria-hidden="true" />
            {t("cad.surtitre", { site: SITE_NAME })}
          </p>
          <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
            {tn("cad.titre", mois, { site: SITE_NAME })}
          </h1>
          {cursusChoisi && <p className="mt-1 text-primary-foreground/90">{cursusLabel(cursusChoisi)}</p>}
        </div>

        <div className="flex flex-col gap-5 p-6 sm:p-8">
          {cadeau.message && (
            <figure className="rounded-xl border border-border bg-muted/40 px-4 py-3">
              <Quote className="size-4 text-primary" aria-hidden="true" />
              <blockquote className="mt-1 text-sm italic">{cadeau.message}</blockquote>
              <figcaption className="mt-1 text-xs text-muted-foreground">{t("cad.mot_de")}</figcaption>
            </figure>
          )}

          <ul className="flex flex-col gap-2 text-sm">
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              {t("cad.contenu")}
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              {t("cad.debut_activation")}
            </li>
            {cadeau.expire_le && (
              <li className="flex gap-2 font-medium">
                <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                {t("cad.avant_le", { date: dateCadeau(cadeau.expire_le) })}
              </li>
            )}
          </ul>

          {!isAuthenticated ? (
            <div className="flex flex-col gap-2 border-t border-border pt-5">
              <p className="text-sm text-muted-foreground">{t("cad.connexion_texte")}</p>
              <Button size="lg" onClick={seConnecter} disabled={chargementCompte}>
                {t("cad.connexion_bouton")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-4 border-t border-border pt-5">
              {choixProfil && listeProfils.length > 1 && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 text-sm font-medium">{t("cad.pour_qui")}</legend>
                  <div className="flex flex-wrap gap-2">
                    {listeProfils.map((p) => (
                      <label
                        key={p.id}
                        className={cn(
                          "flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
                          profilId === p.id ? "border-primary bg-accent font-medium text-primary" : "border-input hover:border-primary/50",
                        )}
                      >
                        <input
                          type="radio"
                          name="cadeau-profil"
                          value={p.id}
                          checked={profilId === p.id}
                          onChange={() => setProfilId(p.id)}
                          className="sr-only"
                        />
                        {p.prenom}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {series.length > 1 && (
                <div className="flex flex-col gap-2">
                  {!changerSerie ? (
                    <button
                      type="button"
                      onClick={() => setChangerSerie(true)}
                      className="self-start text-sm text-muted-foreground underline underline-offset-4 hover:text-primary"
                    >
                      {t("cad.changer_serie")}
                    </button>
                  ) : (
                    <fieldset className="flex flex-col gap-2">
                      <legend className="mb-1 text-sm font-medium">{t("cad.quelle_serie")}</legend>
                      <p className="text-xs text-muted-foreground">{t("cad.serie_aide")}</p>
                      <div className="flex flex-wrap gap-2">
                        {series.map((s) => (
                          <label
                            key={s.plan_id}
                            className={cn(
                              "flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
                              planChoisi === s.plan_id
                                ? "border-primary bg-accent font-medium text-primary"
                                : "border-input hover:border-primary/50",
                            )}
                          >
                            <input
                              type="radio"
                              name="cadeau-serie"
                              value={s.plan_id}
                              checked={planChoisi === s.plan_id}
                              onChange={() => setPlanId(s.plan_id)}
                              className="sr-only"
                            />
                            {cursusLabel(s.cursus)}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                </div>
              )}

              {erreur && (
                <p role="alert" className="flex gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {erreur}
                </p>
              )}
              <Button
                size="lg"
                onClick={() => void activer()}
                disabled={envoi || (choixProfil && profils.isPending)}
                className={cn(envoi && "cursor-wait")}
              >
                {envoi && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                {prenomCible ? tn("cad.activer_pour", mois, { prenom: prenomCible }) : tn("cad.activer", mois)}
              </Button>
              <p className="text-xs text-muted-foreground">{t("cad.prolonge")}</p>
            </div>
          )}
          <LienAide slug="offrir-des-mois" className="text-xs">{t("of.lien_aide")}</LienAide>
        </div>
      </div>
    </div>
  )
}
