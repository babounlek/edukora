import { useState } from "react"
import { Link } from "react-router-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BookOpen, Check, Lock } from "lucide-react"
import { toast } from "sonner"

import { definirAffichageMatieres, definirMatieres, getMatieres, type CibleMatieres } from "@/api/endpoints"
import { useAuth } from "@/context/AuthContext"
import { Button } from "@/components/ui/button"
import type { AvertissementInscription, MatiereOfficielle } from "@/api/types"
import { estGce } from "@/lib/cursus"
import { tn, useI18n } from "@/lib/i18n"
import { avertissementsInscription } from "@/lib/inscription"
import { cn } from "@/lib/utils"

/**
 * `cible` : un profil précis du compte sur l'un de ses examens (« Mes accès »), sinon le profil actif.
 * `autorise` : faux pour ne pas interroger le serveur du tout (l'invitation de l'accueil hors GCE).
 */
export function useMatieres(cible?: CibleMatieres, autorise = true) {
  const { user } = useAuth()
  const cursusId = cible?.cursusId ?? user?.cursus_prepare?.id
  // Tout examen préparé, plus seulement le GCE : au BEPC, au Probatoire et au BAC la série fixe l'essentiel, mais
  // pas tout (une langue vivante sur deux, une option). Sans ce choix, « Ma progression » comptait l'Allemand ET
  // l'Espagnol d'un élève qui n'en passe qu'un (audit produit du 2026-11-13). Une cible vient d'une ligne de
  // « Mes accès » : pas besoin de redeviner l'examen du profil actif.
  const actif = cible ? true : Boolean(user?.cursus_prepare)
  const requete = useQuery({
    queryKey: ["matieres", cursusId, cible?.profilId ?? null],
    queryFn: ({ signal }) => (cible ? getMatieres(signal, cible) : getMatieres(signal)),
    enabled: autorise && actif && Boolean(cursusId),
  })
  return { actif: autorise && actif, cursusId, ...requete }
}

/**
 * « Voir seulement mes matières » : la préférence d'affichage, enregistrée tout de suite (un interrupteur n'a pas de
 * bouton « Enregistrer »). Elle change ce que montrent toutes les listes : on relit donc tout. L'inscription (les
 * matières cochées) n'est jamais touchée.
 */
export function useAffichageMatieres(cursusId: number | undefined, cible?: CibleMatieres) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (seulement: boolean) =>
      cible ? definirAffichageMatieres(seulement, cible) : definirAffichageMatieres(seulement),
    onSuccess: (reponse) => {
      queryClient.setQueryData(["matieres", cursusId, cible?.profilId ?? null], reponse)
      queryClient.invalidateQueries()
    },
    onError: () => toast.error(t("matieres.erreur")),
  })
}

/** Phrase d'un avertissement d'inscription : toujours un conseil, jamais un blocage. */
function texteAvertissement(
  a: AvertissementInscription,
  libelleDe: (code?: string) => string,
  maximum: number | null,
  t: (cle: "matieres.av_minimum" | "matieres.av_maximum" | "matieres.av_obligatoire" | "matieres.av_derniere", v?: Record<string, string | number>) => string,
): string {
  if (a.code === "minimum") return t("matieres.av_minimum", { attendu: a.attendu ?? "", actuel: a.actuel ?? "" })
  if (a.code === "maximum") return t("matieres.av_maximum", { attendu: a.attendu ?? "", actuel: a.actuel ?? "" })
  if (a.code === "obligatoire") return t("matieres.av_obligatoire", { matiere: libelleDe(a.matiere) })
  return t("matieres.av_derniere", { max: maximum ?? "", matiere: libelleDe(a.matiere) })
}

/**
 * « Mes matières » : au GCE il n'y a pas de série qui fixe le programme, l'élève passe 5 à 8
 * matières qu'il choisit. Le plan du jour, les priorités, la progression et les listes (épreuves, cours,
 * quiz) se limitent à ce choix (voir quiz.matieres côté serveur) tant que « voir seulement mes matières »
 * est actif - l'élève peut tout revoir d'un clic sans toucher à son inscription (BandeauMatieres).
 * Aucun choix = toutes les matières, comme pour un élève du BAC.
 */
export function ChoixMatieres({ onEnregistre, cible }: { onEnregistre?: () => void; cible?: CibleMatieres }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const { cursusId, data, isError } = useMatieres(cible)
  const affichage = useAffichageMatieres(cursusId, cible)
  // null = rien touché : on montre le choix enregistré.
  const [brouillon, setBrouillon] = useState<number[] | null>(null)
  const enregistrees = data?.choisies ?? []
  // Les matières que le Board impose (au O Level : English, French, Mathematics). Tant que rien n'est enregistré ni
  // touché, on les propose pré-cochées - rien n'est écrit avant « Enregistrer ». Un profil déjà enregistré n'est jamais
  // modifié d'office : il garde son choix et l'avertissement habituel.
  const idsObligatoires = (data?.officielles ?? []).filter((m) => m.obligatoire).map((m) => m.id)
  // BEPC, Probatoire, BAC (c'est le serveur qui le dit) : la série fixe presque tout, l'élève RETIRE ce qu'il ne
  // passe pas. On part donc de tout coché - cocher onze matières sur treize pour en écarter deux serait le geste
  // à l'envers. Au GCE, technique compris, rien n'est coché : l'élève compose son inscription.
  const modeSerie = data?.serie_fixe === true
  const idsTous = modeSerie ? (data?.disponibles ?? []).map((m) => m.id) : []
  const aDefaut = brouillon === null && enregistrees.length === 0 && (modeSerie ? idsTous.length > 0 : idsObligatoires.length > 0)
  const choisies = brouillon ?? (aDefaut ? (modeSerie ? idsTous : idsObligatoires) : enregistrees)

  const enregistrer = useMutation({
    // Tout coché en mode série = aucune restriction : on enregistre « aucun choix » (liste vide), pour qu'une
    // matière publiée plus tard ne soit pas masquée par une liste figée aujourd'hui.
    mutationFn: (ids: number[]) => {
      const aEnregistrer = modeSerie && idsTous.every((id) => ids.includes(id)) ? [] : ids
      return cible ? definirMatieres(aEnregistrer, cible) : definirMatieres(aEnregistrer)
    },
    onSuccess: (reponse) => {
      queryClient.setQueryData(["matieres", cursusId, cible?.profilId ?? null], reponse)
      // Tout se relit, comme pour l'interrupteur : le choix change la séance du jour (le serveur la remplace si
      // elle n'est pas commencée), mais aussi les listes filtrées, dont « Prochaine épreuve inédite » de l'accueil.
      // Ne relire que l'accueil et le plan laissait une inédite d'une matière que l'élève venait d'écarter
      // (passe élève GCE A Level du 2026-12-04).
      queryClient.invalidateQueries()
      setBrouillon(null)
      toast.success(t("matieres.enregistre"))
      onEnregistre?.()
    },
    onError: () => toast.error(t("matieres.erreur")),
  })

  if (isError) return <p role="alert" className="text-sm text-muted-foreground">{t("matieres.erreur")}</p>
  if (!data) return <p className="text-sm text-muted-foreground">{t("matieres.chargement")}</p>

  // Verrou léger, côté écran seulement : une matière obligatoire cochée ne se décoche pas (« Toutes les matières » reste
  // possible, c'est « pas encore déclaré »). Le serveur, lui, accepte tout choix et ne fait qu'avertir.
  function basculer(id: number) {
    if (choisies.includes(id) && idsObligatoires.includes(id)) return
    setBrouillon(choisies.includes(id) ? choisies.filter((i) => i !== id) : [...choisies, id])
  }

  // Au GCE (branche générale) le serveur envoie toutes les matières du Board à ce niveau et leurs règles ; sinon (ou
  // serveur plus ancien) on retombe sur la liste des matières qui ont du contenu, sans règles.
  const officielles: MatiereOfficielle[] = data.officielles ?? []
  const modeBoard = officielles.length > 0
  const liste: MatiereOfficielle[] = modeBoard
    ? officielles
    : data.disponibles.map((m) => ({ ...m, code_officiel: null, couverte: true, obligatoire: false }))
  const connues = [...liste, ...data.disponibles.filter((d) => !liste.some((m) => m.id === d.id))]
  const regles = modeBoard ? data.regles : null
  // Pas d'avertissement tant que l'élève n'a pas touché au choix proposé par défaut : il n'a encore rien décidé.
  const avertissements = aDefaut
    ? []
    : avertissementsInscription(
        regles,
        connues.filter((m) => choisies.includes(m.id)).map((m) => m.code),
      )
  const libelleDe = (code?: string) => connues.find((m) => m.code === code)?.label ?? code ?? ""
  const aDesNonCouvertes = liste.some((m) => !m.couverte)

  const inchange = brouillon === null
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t(modeSerie ? "matieres.aide_serie" : "matieres.aide")}</p>
      {regles && choisies.length > 0 && (
        <p className="text-sm font-medium" aria-live="polite">
          {tn(regles.minimum !== null ? "matieres.compteur_plage" : "matieres.compteur_max", choisies.length, {
            min: regles.minimum ?? "",
            max: regles.maximum ?? "",
          })}
        </p>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("matieres.titre")}>
        {liste.map((matiere) => {
          const actif = choisies.includes(matiere.id)
          const verrouillee = actif && idsObligatoires.includes(matiere.id)
          return (
            <button
              key={matiere.id}
              type="button"
              aria-pressed={actif}
              aria-disabled={verrouillee || undefined}
              title={verrouillee ? t("matieres.verrouille_titre") : undefined}
              onClick={() => basculer(matiere.id)}
              className={cn(
                verrouillee && "cursor-not-allowed",
                "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors",
                actif
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
                !matiere.couverte && !actif && "border-dashed opacity-60",
              )}
            >
              {actif && (verrouillee ? <Lock className="size-3.5" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />)}
              {matiere.label}
              {matiere.obligatoire && <span className="text-xs font-normal">· {t("matieres.obligatoire")}</span>}
              {!matiere.couverte && <span className="text-xs font-normal italic">· {t("matieres.bientot")}</span>}
            </button>
          )
        })}
      </div>
      {avertissements.length > 0 && (
        <ul role="status" className="flex list-disc flex-col gap-1 pl-5 text-sm text-amber-700 dark:text-amber-400">
          {avertissements.map((a, i) => (
            <li key={`${a.code}-${a.matiere ?? i}`}>{texteAvertissement(a, libelleDe, regles?.maximum ?? null, t)}</li>
          ))}
        </ul>
      )}
      {modeBoard && (
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          {idsObligatoires.length > 0 && <p>{t("matieres.verrouille_note")}</p>}
          {aDesNonCouvertes && <p>{t("matieres.non_couverte_aide")}</p>}
          <p>{t("matieres.regles_note")}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          className="min-h-9 rounded-full"
          // Au GCE le choix proposé par défaut (les matières obligatoires) s'enregistre tel quel ; en mode série,
          // « tout coché » n'est pas un choix : rien à enregistrer tant que l'élève n'a rien retiré.
          disabled={(inchange && !(aDefaut && !modeSerie)) || enregistrer.isPending}
          onClick={() => enregistrer.mutate(choisies)}
        >
          {t("matieres.enregistrer")}
        </Button>
        {choisies.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            className="min-h-9 rounded-full"
            disabled={enregistrer.isPending}
            onClick={() => setBrouillon(modeSerie ? idsTous : [])}
          >
            {t("matieres.toutes")}
          </Button>
        )}
      </div>
      {/* Pas dans l'onboarding (rien d'enregistré, rien à masquer encore) : seulement une fois un choix en place. */}
      {!onEnregistre && enregistrees.length > 0 && (
        <div className="mt-1 flex items-center justify-between gap-4 border-t border-border pt-4">
          <div className="min-w-0">
            <p className="font-medium">{t("matieres.affichage_titre")}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{t("matieres.affichage_texte")}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={data.seulement_mes_matieres ?? true}
            aria-label={t("matieres.affichage_titre")}
            disabled={affichage.isPending}
            onClick={() => affichage.mutate(!(data.seulement_mes_matieres ?? true))}
            className={cn(
              "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors after:absolute after:-inset-2 after:content-['']",
              data.seulement_mes_matieres ?? true ? "border-primary bg-primary" : "border-border bg-muted",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "inline-block size-5 rounded-full bg-background shadow transition-transform",
                data.seulement_mes_matieres ?? true ? "translate-x-6" : "translate-x-1",
              )}
            />
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Dit où l'on en est (« Tu vois seulement tes 6 matières ») avec le lien pour les modifier, sur les pages du quiz et du
 * parcours : sans cette phrase, une liste soudain plus courte se lit comme du contenu manquant. Pas de bouton « voir toutes
 * les matières » ici (un clic trop facile) : l'interrupteur vit dans « Mes accès ». Absent quand rien ne se restreint (aucun
 * choix, choix sans contenu sur cet examen) et hors GCE.
 */
export function BandeauMatieres() {
  const { t, tn } = useI18n()
  const { actif, data } = useMatieres()

  if (!actif || !data || data.choisies.length === 0) return null
  const seulement = data.seulement_mes_matieres ?? true
  // Interrupteur actif mais sans effet (choix sans contenu ici) : rien à raconter.
  if (seulement && !data.affichage_restreint) return null

  return (
    <p className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span>{seulement ? tn("matieres.bandeau_seulement", data.nb_affichees ?? 0) : t("matieres.bandeau_toutes")}</span>
      <Link to="/mes-acces" className="underline underline-offset-4 transition-colors hover:text-primary">
        {t("matieres.bandeau_modifier")}
      </Link>
    </p>
  )
}

/**
 * Sur l'accueil d'un élève du GCE qui n'a pas encore dit quelles matières il passe : une invitation,
 * pas un écran bloquant - son plan existe déjà, il sera simplement plus large. Disparaît dès qu'un
 * choix est enregistré, et n'apparaît jamais hors GCE ni quand il n'y a rien à choisir.
 */
export function InvitationMatieres() {
  const { t } = useI18n()
  const { user } = useAuth()
  // Sur l'accueil, le GCE seulement : sans série, le choix y décide de tout le plan. Ailleurs la série fixe
  // l'essentiel, et l'invitation vit sur « Ma progression » (InviteChoixMatieres), là où l'écart se voit - sans
  // une requête de plus à chaque ouverture de l'accueil.
  const { actif, data } = useMatieres(undefined, estGce(user?.cursus_prepare))
  const [ouvert, setOuvert] = useState(false)

  const nbChoix = data?.officielles?.length || data?.disponibles.length || 0
  if (!actif || !data || data.choisies.length > 0 || nbChoix < 2) return null

  return (
    <section className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
      <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <BookOpen className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{t("matieres.invitation_titre")}</p>
            <p className="text-sm text-muted-foreground">{t("matieres.invitation_texte")}</p>
          </div>
          {!ouvert && (
            <Button size="sm" className="shrink-0 rounded-full" onClick={() => setOuvert(true)}>
              {t("matieres.invitation_bouton")}
            </Button>
          )}
        </div>
        {ouvert && (
          <div className="mt-4 border-t border-border pt-4">
            <ChoixMatieres />
          </div>
        )}
      </div>
    </section>
  )
}

/**
 * Sur « Ma progression », au-dessus de la liste des matières : « Tu ne passes pas toutes ces matières ? ». Une
 * ligne discrète qui ouvre le choix sur place, pour tout examen. Disparaît dès qu'un choix est enregistré (le
 * bandeau « Tu vois seulement tes N matières » prend le relais) et quand il n'y a rien à choisir.
 */
export function InviteChoixMatieres({ className }: { className?: string }) {
  const { t } = useI18n()
  const { actif, data } = useMatieres()
  const [ouvert, setOuvert] = useState(false)

  const nbChoix = data?.officielles?.length || data?.disponibles.length || 0
  if (!actif || !data || data.choisies.length > 0 || nbChoix < 2) return null

  return (
    <div className={cn("rounded-2xl border border-border bg-card/60 p-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm text-muted-foreground">{t("matieres.invite_progression")}</p>
        {!ouvert && (
          <Button size="sm" variant="outline" className="min-h-9 shrink-0 rounded-full" onClick={() => setOuvert(true)}>
            {t("matieres.invitation_bouton")}
          </Button>
        )}
      </div>
      {ouvert && (
        <div className="mt-4 border-t border-border pt-4">
          <ChoixMatieres onEnregistre={() => setOuvert(false)} />
        </div>
      )}
    </div>
  )
}

/** Dans la page du compte : la section « Mes matières », dès qu'un examen est préparé. */
export function useAfficherChoixMatieres(): boolean {
  const { user } = useAuth()
  return Boolean(user?.cursus_prepare)
}
