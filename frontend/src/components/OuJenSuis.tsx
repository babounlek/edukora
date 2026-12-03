import { Link } from "react-router-dom"
import { ArrowRight, ChevronRight, Compass, TrendingUp } from "lucide-react"

import type { Accueil, PhaseExamen, ResumeMatiere, Trajectoire } from "@/api/types"
import { PlanDate } from "@/components/PlanDate"
import { phraseTrajectoire } from "@/lib/trajectoire"
import { Button } from "@/components/ui/button"
import { AnneauProgression, BarreSegmentee, Ecrin, LegendeProgression } from "@/components/Progression"
import { themesFrequentsPath } from "@/lib/countryPath"
import { anneauPreparation, coefficientOuDefaut, pourcent, prochainPalier } from "@/lib/maitrise"
import { couleurMatiere } from "@/lib/matiereCouleur"
import { subjectIcon } from "@/lib/subjectIcon"
import { cn } from "@/lib/utils"
import { localeCourante, t, tn, useI18n } from "@/lib/i18n"


/** Les matières à travailler en priorité (voir aGagner), montrées sous l'anneau : les autres sont à « Ma progression ». */
const NB_MATIERES_AFFICHEES = 2

/**
 * "Où j'en suis" : l'anneau pondéré, la trajectoire, et les deux matières à travailler en
 * priorité (coefficient et part qui reste à maîtriser).
 *
 * L'anneau ne compte plus chaque savoir à égalité : il pèse par coefficient et par
 * fréquence à l'examen (voir quiz.services.poids_savoir) - "prêt sur 61 % de ce qui
 * tombe vraiment" est le seul chiffre que l'élève veut. Le compte brut reste dessous
 * pour qu'il puisse le vérifier.
 *
 * La trajectoire (voir quiz.accueil.trajectoire) dit où mène le rythme des trois
 * dernières semaines. Honnête dans les trois cas : sans rythme mesurable elle ne
 * projette rien ; quand ça suffit elle le dit ; quand ça ne suffit pas elle dit
 * calmement ce qui manque, en séances par semaine - jamais "tu es en retard".
 */
export function OuJenSuis({
  accueil, cursusId, country,
}: { accueil: Accueil; cursusId: number; country: string }) {
  useI18n()
  const { preparation, trajectoire, resume, phase } = accueil
  if (!preparation) return null

  const suivies = [...resume]
    .filter((m) => m.total > m.sans_contenu)
    // Les matières où il reste le plus à gagner d'abord (voir aGagner), puis volume restant décroissant, puis
    // l'alphabet pour rester stable d'une visite à l'autre.
    .sort(
      (a, b) =>
        aGagner(b) - aGagner(a) || restant(b) - restant(a) || a.subject_label.localeCompare(b.subject_label, localeCourante()),
    )
  const matieres = suivies.slice(0, NB_MATIERES_AFFICHEES)
  // Deux cartes sur six matières, sans un mot : un élève GCE en suit six et se demandait où étaient les autres (test
  // élève Gogo). La légende dit pourquoi celles-ci, le bouton dit combien il y en a.
  const matieresMasquees = suivies.length > matieres.length
  // Au début, la maîtrise ne dit presque rien (un élève à trois séances et 30 thèmes en révision lisait « 1 », « 0 % »,
  // « 0 % » et « 0/111 maîtrisés » : audit de l'accueil abonné, 2026-11-16). On montre donc l'effort d'abord, sans rien
  // cacher de la maîtrise, qui reste écrite juste après et reprend la première place dès qu'elle passe le seuil.
  const anneau = anneauPreparation(resume)
  const { debut, travailles } = anneau

  return (
    <section className="mx-auto max-w-5xl px-4 pt-6 sm:px-6" aria-label={t("oujensuis.aria")}>
      <Ecrin variante="sobre">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display">
              <span className="flex items-center gap-2 font-sans text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                <TrendingUp className="size-3.5" />
                {t("oujensuis.surtitre")}
              </span>
              <span className="mt-2 block text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
                {t("oujensuis.titre")}
              </span>
            </h2>
            {debut ? (
              <p className="mt-1.5 text-sm text-muted-foreground">
                {travailles > 0
                  ? t("oujensuis.debut_effort", { n: travailles, m: preparation.maitrises, p: prochainPalier(preparation.maitrises) })
                  : t("oujensuis.debut", { m: preparation.maitrises, p: prochainPalier(preparation.maitrises) })}
              </p>
            ) : (
              <p className="mt-1.5 text-sm text-muted-foreground">
                <span className="font-semibold tabular-nums text-foreground">{t("oujensuis.pct", { pct: pourcent(preparation.ponderee) })}</span>{" "}
                {t("oujensuis.part_examen")}{" "}
                <span className="tabular-nums">{preparation.maitrises}</span> {tn("oujensuis.savoirs_sur", preparation.maitrises)}{" "}
                <span className="tabular-nums">{preparation.exploitables}</span>
              </p>
            )}
          </div>
          <AnneauProgression
            part={preparation.ponderee}
            partTravaillee={anneau.partTravaillee}
            // Le même nombre que celui qui ouvre la phrase à côté, et que l'anneau de « Ma progression ».
            centre={anneau.centre === null ? undefined : <span className="tabular-nums">{anneau.centre}</span>}
          />
        </div>

        {trajectoire && phase !== "apres" && <BlocTrajectoire trajectoire={trajectoire} phase={phase} country={country} />}

        {matieres.length > 0 && (
          <div className="mt-6">
            {matieresMasquees && (
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                {t("oujensuis.legende_matieres", { n: matieres.length })}
              </p>
            )}
            {/* `grid-cols-1` : une colonne qui ne s'élargit pas au contenu. Sans elle, « Sciences de la Vie et de la
                Terre » ne se tronquait pas et les cartes faisaient 387 px dans 302 sur un téléphone : pastille coupée,
                bord droit hors de l'écran (audit des accueils, 2026-11-21). */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {matieres.map((matiere) => (
                <BarreMatiere key={matiere.subject_id} matiere={matiere} cursusId={cursusId} />
              ))}
            </div>
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <LegendeProgression />
          <Button asChild variant="outline" size="sm" className="group rounded-full">
            <Link to="/parcours">
              {matieresMasquees ? t("oujensuis.voir_toutes_matieres", { n: suivies.length }) : t("oujensuis.voir_tout")}
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </Button>
        </div>
      </Ecrin>
    </section>
  )
}

/**
 * La phrase et la barre de trajectoire. La barre montre trois choses sans les nommer :
 * ce qui est acquis (plein), ce que le rythme actuel ajouterait d'ici le jour J
 * (clair), et le repère "l'essentiel" (le trait). Même pourcentage que l'anneau.
 */
function BlocTrajectoire({
  trajectoire, phase, country,
}: { trajectoire: Trajectoire; phase: PhaseExamen; country: string }) {
  const actuelle = pourcent(trajectoire.couverture_actuelle)
  const projetee = trajectoire.couverture_projetee === null ? null : pourcent(trajectoire.couverture_projetee)
  const cible = pourcent(trajectoire.cible)
  return (
    <div className="mt-5 rounded-2xl border border-border/70 bg-background/70 p-4">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        <Compass className="size-3.5 text-primary" />
        {t("oujensuis.jour_j")}
      </p>
      <p className="mt-2 text-sm leading-snug">{phraseTrajectoire(trajectoire, phase)}</p>
      {!trajectoire.atteignable && trajectoire.couverture_projetee !== null && (
        <p className="mt-1 text-sm text-muted-foreground">
          {t("oujensuis.themes_avant")}
          <Link to={themesFrequentsPath(country)} className="underline underline-offset-4 hover:text-primary">
            {t("oujensuis.themes_lien")}
          </Link>
          {t("oujensuis.themes_apres")}
        </p>
      )}
      <div
        className="relative mt-3 h-2.5 overflow-visible rounded-full bg-muted"
        role="img"
        aria-label={
          projetee === null
            ? t("oujensuis.aria_barre", { a: actuelle, c: cible })
            : t("oujensuis.aria_barre_projetee", { a: actuelle, p: projetee, c: cible })
        }
      >
        {projetee !== null && (
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-primary/30 transition-[width] duration-700"
            style={{ width: `${Math.max(projetee, actuelle)}%` }}
          />
        )}
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] duration-700"
          style={{ width: `${actuelle}%` }}
        />
        <div aria-hidden className="absolute -top-1 bottom-[-0.25rem] w-0.5 rounded bg-gold" style={{ left: `${cible}%` }} />
      </div>
      <div className="relative mt-1.5 h-4 text-xs text-muted-foreground">
        {/* « aujourd'hui 0 % » le premier mois : un zéro de plus, qui ne dit rien que la barre vide ne montre déjà. */}
        <span className="absolute left-0">
          {actuelle > 0 ? t("oujensuis.aujourdhui", { a: actuelle }) : t("oujensuis.aujourdhui_debut")}
        </span>
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${cible}%` }}>
          {t("oujensuis.essentiel")}
        </span>
      </div>
      {trajectoire.plan && <PlanDate plan={trajectoire.plan} />}
    </div>
  )
}

/** Savoirs qui ont du contenu et qui ne sont pas encore maîtrisés. */
/**
 * Ce qu'une matière peut encore rapporter : son coefficient multiplié par la part qui reste à maîtriser (la règle de la
 * séance du jour, quiz.services._subjects_par_priorite). Classées au volume seul, une élève de BAC A débutante voyait
 * « Mathématiques » et « Informatique » (coefficient 2), et pas la Philosophie (4) - test élève Terminale A, 2026-12-03.
 */
function aGagner(matiere: ResumeMatiere): number {
  return coefficientOuDefaut(matiere.coefficient) * (1 - partMaitrisee(matiere))
}

function restant(matiere: ResumeMatiere): number {
  return matiere.total - matiere.sans_contenu - matiere.maitrises
}

/** Part de savoirs maîtrisés, sur les seuls savoirs qui ont du contenu. */
function partMaitrisee(matiere: ResumeMatiere): number {
  const exploitables = matiere.total - matiere.sans_contenu
  return exploitables > 0 ? matiere.maitrises / exploitables : 0
}

/**
 * Une matière : son pourcentage en grand, puis une barre en trois segments -
 * maîtrisé, en révision, à découvrir (voir Progression.BarreSegmentee).
 */
function BarreMatiere({ matiere, cursusId }: { matiere: ResumeMatiere; cursusId: number }) {
  const exploitables = matiere.total - matiere.sans_contenu
  const Icone = subjectIcon(matiere.subject_code)
  // Une matière pas encore ouverte : « À découvrir » plutôt que « 0 % », qui se lit comme un échec.
  const intacte = matiere.maitrises === 0 && matiere.en_revision === 0 && matiere.en_cours === 0
  // Travaillée mais rien de maîtrisé encore : « 0 % » et « 0/111 maîtrisés » effaçaient 30 thèmes en révision. On
  // compte ce qui est en route ; le pourcentage revient dès le premier thème maîtrisé.
  const enRoute = matiere.en_revision + matiere.en_cours
  const sansMaitrise = !intacte && matiere.maitrises === 0
  return (
    <Link
      // `?cursus=` est requis par ParcoursSubjectPage.
      to={`/parcours/${matiere.subject_id}?cursus=${cursusId}`}
      className="group rounded-2xl border border-border/70 bg-background/70 p-4 transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md hover:shadow-primary/[0.06]"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", couleurMatiere(matiere.subject_code).puce)}>
            <Icone className="size-4" />
          </span>
          <span className="min-w-0 truncate text-sm font-semibold">{matiere.subject_label}</span>
        </span>
        {intacte ? (
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
            {t("oujensuis.a_decouvrir")}
          </span>
        ) : sansMaitrise ? (
          <span className="shrink-0 font-display text-xl font-semibold tabular-nums">
            {enRoute}
            <span className="ml-1 font-sans text-xs font-medium text-muted-foreground">{tn("oujensuis.travailles", enRoute)}</span>
          </span>
        ) : (
          <span className="shrink-0 font-display text-xl font-semibold tabular-nums">
            {pourcent(partMaitrisee(matiere))}
            <span className="ml-px text-xs font-medium text-muted-foreground">%</span>
          </span>
        )}
      </div>
      <BarreSegmentee
        className="mt-3"
        maitrises={matiere.maitrises}
        enRevision={matiere.en_revision}
        enCours={matiere.en_cours}
        exploitables={exploitables}
      />
      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {/* Jamais ouverte : « 0/96 maîtrisés » se lisait comme un échec, à côté de « À découvrir ». On dit ce qu'il
              y a et par où commencer ; la carte mène au parcours de la matière, classé par fréquence à l'examen. */}
          {intacte
            ? tn("oujensuis.intacte", exploitables)
            : sansMaitrise
              ? t("oujensuis.sur_themes", { e: exploitables })
              : t("oujensuis.maitrises", { m: matiere.maitrises, e: exploitables })}
          {matiere.en_revision > 0 && <> · {t("oujensuis.en_revision", { n: matiere.en_revision })}</>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground/50 transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
      </div>
    </Link>
  )
}
