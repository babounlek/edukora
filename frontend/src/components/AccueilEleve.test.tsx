import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Accueil, EtapeSeance } from "@/api/types"

const getAccueil = vi.hoisted(() => vi.fn())
const listMyTentativesInedites = vi.hoisted(() => vi.fn())
const listQuizEnCours = vi.hoisted(() => vi.fn())
const trackEvent = vi.hoisted(() => vi.fn())
const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  user: {
    id: 7,
    pseudo: "Awa",
    full_name: "Awa N.",
    cursus_prepare: { id: 4, examen: "BAC", examen_display: "BAC", series: { id: 1, code: "D", label: "Série D" }, country: { code: "CM" } },
    compte_a_rebours: { date_examen: "2027-06-12", jours_restants: 142, session_label: "BAC 2027", estimee: false },
    a_un_abonnement_actif: true,
    rappels_actifs: true,
    rappels_invite_refusee: false,
  },
}))

vi.mock("@/api/endpoints", () => ({
  getAccueil,
  listMyTentativesInedites,
  listQuizEnCours,
  getPlanDuJour: vi.fn(),
  terminerSeanceDuJour: vi.fn(),
  continuerSeanceDuJour: vi.fn(),
  proposerAutreChose: vi.fn(),
  ajusterDureeSeance: vi.fn(),
  definirObjectifMatiere: vi.fn(),
  retirerObjectifMatiere: vi.fn(),
  marquerEtapeOuverte: vi.fn(() => Promise.resolve()),
  startSimulation: vi.fn(),
  listMySimulations: vi.fn(() => Promise.resolve([])),
  listEpreuvesInedites: vi.fn(() => Promise.resolve({ count: 0, results: [] })),
  listEpreuves: vi.fn(() => Promise.resolve({ count: 0, results: [] })),
  listCursus: vi.fn(() => Promise.resolve([])),
  getCartesDues: vi.fn(() => Promise.resolve({ total: 0, cartes: [] })),
  getDefiSemaine: vi.fn(() => Promise.resolve({ defi: null })),
  listMySubscriptions: vi.fn(() => Promise.resolve([])),
}))
vi.mock("@/lib/analytics", () => ({ trackEvent }))
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }))
vi.mock("@/lib/cursusAccueil", () => ({
  useCursusAccueil: () => 4,
  useInedites: () => ({ data: { count: 0, results: [] } }),
  requeteInedites: () => "",
}))

import { AccueilEleve } from "./AccueilEleve"

function accueil(surcharge: Partial<Accueil> = {}): Accueil {
  return {
    plan: {
      etat: "plan_pret",
      cursus: auth.user.cursus_prepare as never,
      compte_a_rebours: auth.user.compte_a_rebours,
      seances_cette_semaine: 2,
      serie: { jours: 3, record: 5, actif_aujourdhui: false, repos_pris: false },
      matieres_objectif: [],
      objectif_matiere: null,
      seance: {
        id: 11,
        origine: "PARCOURS",
        origine_display: "Parcours",
        subject: { id: 1, code: "MATHS", label: "Mathématiques", country: { id: 1, code: "CM", label: "Cameroun", dial_code: "+237", currency: "XAF", has_lessons: true } },
        theme: { id: 9, name: "dérivées" },
        savoir: null,
        duree_estimee_min: 25,
        budget_minutes: 25,
        budgets_possibles: [10, 25, 45],
        nb_etapes: 2,
        etapes: [
          { type: "cours", libelle: "Relire la méthode", slug: "cours-derivees", titre: "Dérivées", duree_min: 8, cle: "cours:cours-derivees", ouverte: false },
          { type: "quiz", libelle: "5 questions", mode: "PRATIQUE", n: 5, duree_min: 5, cle: "quiz", ouverte: false },
        ],
        frequence: { occurrences: 28, epreuves_total: 44, annees: [2025, 2024] },
        raisons: [],
        prochaine_revision: null,
        exercices_total: 3,
        statut: "PROPOSEE",
        score: null,
        verrouillee: false,
      },
    },
    phase: "normal",
    absence_jours: 0,
    premiers_pas: false,
    nouvelle_visite: true,
    phrase_coach: "Dérivées est tombé dans 28 des 44 dernières épreuves. 25 minutes pour ne pas le découvrir le jour J.",
    depuis: {
      depuis: "2026-09-27",
      seances: 2,
      questions: 12,
      themes_consolides_total: 1,
      themes_consolides: [{ theme: "limites", subject_label: "Mathématiques" }],
      matiere_en_hausse: { subject_id: 2, subject_label: "Chimie", gain: 8 },
      revisions_tenues: 1,
    },
    trajectoire: {
      jours_restants: 142,
      fenetre_jours: 21,
      seances_fenetre: 6,
      seances_par_semaine: 2,
      couverture_actuelle: 0.31,
      couverture_projetee: 0.62,
      cible: 0.8,
      suffisant: false,
      seances_de_plus_par_semaine: 1,
      atteignable: true,
    },
    resume: [
      { subject_id: 1, subject_code: "MATHS", subject_label: "Mathématiques", total: 10, maitrises: 3, en_revision: 1, en_cours: 2, a_decouvrir: 4, sans_contenu: 0, poids_total: 20, poids_maitrise: 7 },
      { subject_id: 2, subject_code: "CHIMIE", subject_label: "Chimie", total: 8, maitrises: 1, en_revision: 0, en_cours: 1, a_decouvrir: 6, sans_contenu: 0, poids_total: 8, poids_maitrise: 1 },
    ],
    preparation: { ponderee: 0.31, brute: 0.22, maitrises: 4, exploitables: 18 },
    revisions: [
      { id: 1, theme: "probabilités", theme_id: 5, subject_id: 1, subject_label: "Mathématiques", cursus: 4, jours_retard: 2 },
    ],
    lecture: { slug: "bac-d-maths-2024", title: "BAC D Maths 2024", country: "cm" },
    simulation_suggeree: null,
    bilan_semaine: null,
    ...surcharge,
  }
}

function afficher() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/cm"]}>
        <AccueilEleve country="cm" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  getAccueil.mockReset()
  listMyTentativesInedites.mockReset()
  listMyTentativesInedites.mockResolvedValue([])
  listQuizEnCours.mockReset()
  listQuizEnCours.mockResolvedValue([])
  trackEvent.mockReset()
  localStorage.clear()
})

describe("AccueilEleve : titre de l'onglet", () => {
  it("donne son propre titre à l'écran du jour et le garde hors de l'index", async () => {
    document.title = "Ancien titre"
    getAccueil.mockResolvedValue(accueil())
    afficher()

    await screen.findByText(/Bonjour Awa/)
    // Avant : aucun titre posé, l'onglet gardait le titre français statique de l'index.html (test élève Gogo).
    expect(document.title).toMatch(/^Aujourd'hui \| /)
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, follow")
  })
})

describe("AccueilEleve : où j'en suis, matières montrées", () => {
  const matiere = (id: number, code: string, label: string, maitrises: number, coefficient: number | null = null, total = 10) => ({
    subject_id: id, subject_code: code, subject_label: label, total, maitrises, en_revision: 0, en_cours: 0,
    a_decouvrir: total - maitrises, sans_contenu: 0, poids_total: total, poids_maitrise: maitrises, coefficient,
  })
  // Les cartes de matières sous l'anneau (elles mènent au parcours de la matière), dans l'ordre affiché.
  const cartesMatieres = async () => {
    await screen.findByText(/Bonjour Awa/)
    return screen
      .getAllByRole("link")
      .filter((lien) => /^\/parcours\/\d+\?cursus=/.test(lien.getAttribute("href") ?? ""))
      .map((lien) => lien.querySelector(".truncate")?.textContent)
  }

  it("dit pourquoi seules 2 matières sur 6 s'affichent et nomme le total", async () => {
    getAccueil.mockResolvedValue(
      accueil({
        resume: [
          matiere(1, "MATHS", "Mathématiques", 1), matiere(2, "BIO", "Biologie", 2), matiere(3, "CHIM", "Chimie", 3),
          matiere(4, "INFO", "Informatique", 4), matiere(5, "ANG", "Anglais", 5), matiere(6, "FR", "Français", 6),
        ],
      }),
    )
    afficher()

    expect(await screen.findByText("Tes 2 matières prioritaires : leur coefficient et ce qu'il te reste à faire")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Voir mes 6 matières/ })).toHaveAttribute("href", "/parcours")
  })

  it("BAC A débutante : la Philosophie et l'Anglais (coefficients 4 et 3), pas les matières les plus fournies", async () => {
    // Test élève Terminale A (2026-12-03) : au volume seul, Mathématiques et Informatique (coefficient 2) passaient devant.
    getAccueil.mockResolvedValue(
      accueil({
        resume: [
          matiere(1, "MATHS", "Mathématiques", 0, 2, 50), matiere(2, "INFORMATIQUE", "Informatique", 0, 2, 61),
          matiere(3, "PHILOSOPHIE", "Philosophie", 0, 4, 17), matiere(4, "ANGLAIS", "Anglais", 0, 3, 20),
          matiere(5, "FRANCAIS", "Français", 0, null, 62),
        ],
      }),
    )
    afficher()

    expect(await cartesMatieres()).toEqual(["Philosophie", "Anglais"])
  })

  it("une matière déjà bien maîtrisée cède sa place, même à fort coefficient", async () => {
    getAccueil.mockResolvedValue(
      accueil({
        resume: [
          matiere(1, "PHILOSOPHIE", "Philosophie", 8, 4), matiere(2, "ANGLAIS", "Anglais", 0, 3),
          matiere(3, "MATHS", "Mathématiques", 0, 2),
        ],
      }),
    )
    afficher()

    // Philosophie : 4 x 20 % = 0,8 à gagner ; Mathématiques : 2 x 100 % = 2.
    expect(await cartesMatieres()).toEqual(["Anglais", "Mathématiques"])
  })

  it("ne dit rien de plus quand toutes les matières sont déjà montrées", async () => {
    getAccueil.mockResolvedValue(accueil())
    afficher()

    await screen.findByText(/Bonjour Awa/)
    expect(screen.queryByText(/matières prioritaires/)).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Voir toute ma progression/ })).toBeInTheDocument()
  })
})

describe("AccueilEleve", () => {
  it("rend toute la page depuis une seule réponse : phrase du coach, bouton, delta, trajectoire", async () => {
    getAccueil.mockResolvedValue(accueil())
    afficher()

    expect(await screen.findByText(/Dérivées est tombé dans 28 des 44/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Commencer :/ })).toHaveAttribute("href", "/cours/cours-derivees/lire")
    expect(screen.getByText(/Bonjour Awa/)).toBeInTheDocument()
    expect(screen.getByText("142")).toBeInTheDocument()
    // Depuis la dernière fois.
    expect(screen.getByText(/Depuis/)).toBeInTheDocument()
    expect(screen.getByText("Limites")).toBeInTheDocument()
    expect(screen.getByText(/monte de/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Probabilités/ })).toHaveAttribute("href", "/quiz?cursus=4&theme=5")
    expect(screen.getByRole("link", { name: /BAC D Maths 2024/ })).toHaveAttribute("href", "/cm/epreuves/bac-d-maths-2024/lire")
    // Trajectoire.
    expect(screen.getByText(/tu couvres 62 % de l'essentiel le jour J\. Une séance de plus par semaine/)).toBeInTheDocument()
    // Anneau pondéré : 31 %, pas le comptage brut (22 %).
    expect(screen.getAllByText("31").length).toBeGreaterThan(0)
    expect(getAccueil).toHaveBeenCalledTimes(1)
  })

  it("montre l'objectif d'XP du jour et la semaine de série", async () => {
    const base = accueil()
    getAccueil.mockResolvedValue(accueil({
      plan: {
        ...base.plan,
        xp: { xp: 10, objectif: 20, atteint: false, objectifs_possibles: [10, 20, 30] },
        serie: {
          jours: 3, record: 5, actif_aujourdhui: false, repos_pris: false,
          semaine: Array.from({ length: 7 }, (_, i) => ({ date: `2026-09-${28 + i}`, fait: i < 2, aujourdhui: i === 2 })),
        },
      },
    }))
    afficher()

    expect(await screen.findByText("10 points · objectif 20")).toBeInTheDocument()
    // Sous le bouton principal, pas avant lui : en tête de carte, elle le repoussait sous le pli.
    const commencer = screen.getByRole("link", { name: /Commencer :/ })
    expect(commencer.compareDocumentPosition(screen.getByText("10 points · objectif 20"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(screen.getByText("3 jours de suite")).toBeInTheDocument()
    expect(screen.getAllByRole("img", { name: /, Travaillé$/ })).toHaveLength(2)
  })

  it("dit « Objectif atteint » plutôt que 35 / 20 points", async () => {
    const base = accueil()
    getAccueil.mockResolvedValue(accueil({
      plan: { ...base.plan, xp: { xp: 35, objectif: 20, atteint: true, objectifs_possibles: [10, 20, 30] } },
    }))
    afficher()
    expect(await screen.findByText("Objectif atteint")).toBeInTheDocument()
    expect(screen.queryByText(/35 \/ 20/)).not.toBeInTheDocument()
  })

  describe("la reprise d'une épreuve inédite", () => {
    const tentative = {
      id: 31, epreuve: 3, epreuve_titre: "Mathématiques BAC D – Épreuve blanche n°1", subject_label: "Mathématiques",
      cursus_display: "BAC - Série D", started_at: "2026-10-03T08:00:00Z", exam_mode_started_at: null, echeance: null,
      submitted_at: null, score_obtenu: null, note_obtenue: null, bareme_snapshot: null,
    }

    it("propose de reprendre la copie en cours, vers la tentative elle-même", async () => {
      getAccueil.mockResolvedValue(accueil())
      listMyTentativesInedites.mockResolvedValue([tentative])
      afficher()

      const lien = await screen.findByRole("link", { name: /Épreuve blanche n°1/ })
      expect(lien).toHaveAttribute("href", "/inedit/tentative/31")
      expect(lien).toHaveTextContent("Reprendre")
    })

    it("dit ce qu'il reste de chrono quand il tourne", async () => {
      getAccueil.mockResolvedValue(accueil())
      listMyTentativesInedites.mockResolvedValue([
        { ...tentative, exam_mode_started_at: "2026-10-04T08:00:00Z", echeance: new Date(Date.now() + 75 * 60_000).toISOString() },
      ])
      afficher()

      expect(await screen.findByText(/Chrono en cours · il te reste 1:1\d:\d\d/)).toBeInTheDocument()
    })

    it("met la reprise d'un chrono lancé AVANT la séance du jour", async () => {
      getAccueil.mockResolvedValue(accueil())
      listMyTentativesInedites.mockResolvedValue([
        { ...tentative, exam_mode_started_at: "2026-10-04T08:00:00Z", echeance: new Date(Date.now() + 75 * 60_000).toISOString() },
      ])
      const { container } = afficher()
      const reprise = await screen.findByRole("link", { name: /Épreuve blanche n°1/ })
      const tete = container.querySelector("[data-guide='seance-commencer']") ?? container.querySelector("h1, h2")
      expect(tete).not.toBeNull()
      // La reprise précède la tête de page dans le document (DOCUMENT_POSITION_FOLLOWING = la tête vient après).
      expect(reprise.compareDocumentPosition(tete as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it("met un quiz commencé avant la séance du jour (test élève Nadège 2026-11-07 : à 1,5 écran du haut)", async () => {
      getAccueil.mockResolvedValue(accueil())
      listQuizEnCours.mockResolvedValue([
        { id: 9, mode: "DIAGNOSTIC", cursus: 4, cursus_display: "BAC D", subject: 1, subject_label: "Maths", theme: "x",
          started_at: "2026-11-07T06:00:00Z", derniere_reponse_at: "2026-11-07T06:05:00Z", nb_repondues: 2, total_questions: 10,
          a_terminer: false, rejeu_de: null },
      ])
      const { container } = afficher()
      const reprise = await screen.findByRole("link", { name: /Test de niveau/ })
      const tete = container.querySelector("[data-guide='seance-commencer']") ?? container.querySelector("h1, h2")
      expect(tete).not.toBeNull()
      expect(reprise.compareDocumentPosition(tete as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it("laisse la reprise d'une copie sans chrono sous la séance du jour", async () => {
      getAccueil.mockResolvedValue(accueil())
      listMyTentativesInedites.mockResolvedValue([tentative])
      const { container } = afficher()
      const reprise = await screen.findByRole("link", { name: /Épreuve blanche n°1/ })
      const tete = container.querySelector("[data-guide='seance-commencer']") ?? container.querySelector("h1, h2")
      expect(tete).not.toBeNull()
      expect(reprise.compareDocumentPosition(tete as Element) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    })

    it("ne propose rien quand toutes les copies sont rendues", async () => {
      getAccueil.mockResolvedValue(accueil())
      listMyTentativesInedites.mockResolvedValue([{ ...tentative, submitted_at: "2026-10-03T09:00:00Z" }])
      afficher()

      await screen.findByText(/Dérivées est tombé dans 28 des 44/)
      expect(screen.queryByRole("link", { name: /Épreuve blanche n°1/ })).not.toBeInTheDocument()
    })
  })

  describe("la lecture en cours", () => {
    it("remonte sous la séance, avant « Depuis la dernière fois » (test élève 2026-11-07 : à ~1 380 px du haut)", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()

      const lecture = await screen.findByRole("link", { name: /BAC D Maths 2024/ })
      expect(screen.getByText("Lecture en cours")).toBeInTheDocument()
      const depuis = screen.getByText(/Depuis/)
      expect(lecture.compareDocumentPosition(depuis) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it("ne se répète pas en bas de page", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()

      await screen.findByRole("link", { name: /BAC D Maths 2024/ })
      expect(screen.getAllByRole("link", { name: /BAC D Maths 2024/ })).toHaveLength(1)
    })

    it("n'ajoute pas de second bouton quand la séance du jour EST cette lecture", async () => {
      const base = accueil()
      getAccueil.mockResolvedValue(accueil({ plan: { ...base.plan, seance: { ...base.plan.seance!, origine: "LECTURE_EN_COURS" } } }))
      afficher()

      await screen.findByText(/Dérivées est tombé dans 28 des 44/)
      // Le bouton de la séance y mène déjà : aucune ligne « Lecture en cours », ni sous la séance ni en bas de page.
      expect(screen.queryByText("Lecture en cours")).not.toBeInTheDocument()
    })
  })

  describe("le bouton principal et le quiz", () => {
    it("nomme l'étape où il mène, et propose le quiz en direct tant qu'il n'est pas ouvert", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()
      expect(await screen.findByRole("link", { name: /Commencer : relire la méthode/ })).toBeInTheDocument()
      const express = screen.getByRole("link", { name: /Quiz express/ })
      expect(express).toHaveAttribute("href", expect.stringContaining("/quiz?"))
      expect(express).toHaveAttribute("href", expect.stringContaining("seance=11"))
      expect(express).toHaveTextContent("5 questions · jusqu'à 50 points")
    })

    it("mène au quiz et n'en double pas l'accès quand c'est la prochaine étape", async () => {
      const base = accueil()
      const etapes = (base.plan.seance!.etapes as EtapeSeance[]).map((e) => ({ ...e, ouverte: e.type !== "quiz" }))
      getAccueil.mockResolvedValue(accueil({
        plan: { ...base.plan, seance: { ...base.plan.seance!, etapes } },
      }))
      afficher()
      expect(await screen.findByRole("link", { name: /Reprendre : faire le quiz/ })).toBeInTheDocument()
      expect(screen.queryByRole("link", { name: /Quiz express/ })).not.toBeInTheDocument()
    })

    it("rouvre le quiz commencé au lieu d'en lancer un nouveau (passe Guyguy 2026-11-07)", async () => {
      const base = accueil()
      const etapes = (base.plan.seance!.etapes as EtapeSeance[]).map((e) => ({ ...e, ouverte: e.type !== "quiz" }))
      getAccueil.mockResolvedValue(accueil({
        plan: { ...base.plan, seance: { ...base.plan.seance!, etapes } },
      }))
      listQuizEnCours.mockResolvedValue([
        { id: 321, mode: "PRATIQUE", cursus: 4, cursus_display: "BAC D", subject: 1, subject_label: "Maths", theme: "x",
          theme_id: 9,
          started_at: "2026-11-07T06:00:00Z", derniere_reponse_at: "2026-11-07T06:05:00Z", nb_repondues: 4, total_questions: 7,
          a_terminer: false, rejeu_de: null },
      ])
      afficher()
      const bouton = await screen.findByRole("link", { name: /Reprendre : faire le quiz/ })
      await vi.waitFor(() => expect(bouton).toHaveAttribute("href", "/quiz/session/321"))
    })

    it("ne rouvre pas le quiz en cours d'un AUTRE thème : le bouton lance le quiz de la séance", async () => {
      const base = accueil()
      const etapes = (base.plan.seance!.etapes as EtapeSeance[]).map((e) => ({ ...e, ouverte: e.type !== "quiz" }))
      getAccueil.mockResolvedValue(accueil({
        plan: { ...base.plan, seance: { ...base.plan.seance!, etapes } },
      }))
      listQuizEnCours.mockResolvedValue([
        { id: 322, mode: "PRATIQUE", cursus: 4, cursus_display: "BAC D", subject: 2, subject_label: "Physique", theme: "autre",
          theme_id: 77,
          started_at: "2026-11-07T06:00:00Z", derniere_reponse_at: "2026-11-07T06:05:00Z", nb_repondues: 4, total_questions: 7,
          a_terminer: false, rejeu_de: null },
      ])
      afficher()
      const bouton = await screen.findByRole("link", { name: /Reprendre : faire le quiz/ })
      await vi.waitFor(() => expect(bouton.getAttribute("href")).toMatch(/^\/quiz\?/))
      expect(bouton.getAttribute("href")).toContain("theme=9")
    })

    it("ne reprend ni le test de niveau ni un quiz d'un autre examen", async () => {
      const base = accueil()
      const etapes = (base.plan.seance!.etapes as EtapeSeance[]).map((e) => ({ ...e, ouverte: e.type !== "quiz" }))
      getAccueil.mockResolvedValue(accueil({
        plan: { ...base.plan, seance: { ...base.plan.seance!, etapes } },
      }))
      const session = {
        cursus_display: "BAC D", subject: 1, subject_label: "Maths", theme: "x", started_at: "2026-11-07T06:00:00Z",
        derniere_reponse_at: "2026-11-07T06:05:00Z", nb_repondues: 4, total_questions: 7, a_terminer: false, rejeu_de: null,
      }
      listQuizEnCours.mockResolvedValue([
        { ...session, id: 1, mode: "DIAGNOSTIC", cursus: 4 },
        { ...session, id: 2, mode: "PRATIQUE", cursus: 99 },
      ])
      afficher()
      const bouton = await screen.findByRole("link", { name: /Reprendre : faire le quiz/ })
      await vi.waitFor(() => expect(listQuizEnCours).toHaveBeenCalled())
      await new Promise((r) => setTimeout(r, 50))
      expect(bouton.getAttribute("href")).toContain("/quiz?")
    })

    it("ne propose plus le quiz express une fois le quiz ouvert", async () => {
      const base = accueil()
      const etapes = (base.plan.seance!.etapes as EtapeSeance[]).map((e) => ({ ...e, ouverte: true }))
      getAccueil.mockResolvedValue(accueil({
        plan: { ...base.plan, seance: { ...base.plan.seance!, etapes } },
      }))
      afficher()
      await screen.findByRole("link", { name: /Reprendre :/ })
      expect(screen.queryByRole("link", { name: /Quiz express/ })).not.toBeInTheDocument()
    })

    it("compte le démarrage une fois, avec l'entrée par le quiz express", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()
      await userEvent.click(await screen.findByRole("link", { name: /Quiz express/ }))
      const appel = trackEvent.mock.calls.find(([nom]) => nom === "plan_seance_demarree")
      expect(appel![1]).toMatchObject({ entree: "quiz_express" })
    })

    it("le quiz valide la séance : pas de « J'ai fini » quand il y en a un", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()
      await screen.findByRole("link", { name: /Commencer :/ })
      expect(screen.queryByRole("button", { name: /J'ai fini/ })).not.toBeInTheDocument()
    })

    it("garde « J'ai fini » pour une séance sans quiz", async () => {
      const base = accueil()
      const etapes = (base.plan.seance!.etapes as EtapeSeance[]).filter((e) => e.type !== "quiz")
      getAccueil.mockResolvedValue(accueil({
        plan: { ...base.plan, seance: { ...base.plan.seance!, etapes, nb_etapes: etapes.length } },
      }))
      afficher()
      expect(await screen.findByRole("button", { name: /J'ai fini/ })).toBeInTheDocument()
      expect(screen.queryByRole("link", { name: /Quiz express/ })).not.toBeInTheDocument()
    })

    it("le parcours tient sur une ligne, et son détail s'ouvre à la demande", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()
      await screen.findByRole("link", { name: /Commencer :/ })
      expect(screen.getByText("Comprendre")).toBeInTheDocument()
      expect(screen.getByText("Vérifier")).toBeInTheDocument()
      expect(screen.queryByText("· valide la séance")).not.toBeInTheDocument()

      await userEvent.click(screen.getByRole("button", { name: "Voir le détail" }))
      expect(screen.getByText("· valide la séance")).toBeInTheDocument()

      await userEvent.click(screen.getByRole("button", { name: "Réduire" }))
      expect(screen.queryByText("· valide la séance")).not.toBeInTheDocument()
    })

    it("le quiz sort du rang dans « Ton parcours » avec l'XP qu'il peut rapporter", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()
      await userEvent.click(await screen.findByRole("button", { name: "Voir le détail" }))
      expect(screen.getByText("· valide la séance")).toBeInTheDocument()
      expect(screen.getAllByText("jusqu'à 50 points").length).toBeGreaterThan(0)
    })

    it("les années ne s'affichent qu'au clic sur la pastille de fréquence", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()
      const pastille = await screen.findByRole("button", { name: /Tombé dans 28 épreuves sur 44/ })
      expect(screen.queryByText(/2025 · 2024/)).not.toBeInTheDocument()
      await userEvent.click(pastille)
      expect(screen.getByText(/2025 · 2024/)).toBeInTheDocument()
    })

    it("un vrai compte à rebours garde la grande bande ; une date estimée la réduit à une ligne", async () => {
      getAccueil.mockResolvedValue(accueil())
      const exact = afficher()
      await screen.findByRole("link", { name: /Commencer :/ })
      expect(document.querySelector("section[aria-label=\"Aujourd'hui\"] .bg-gradient-to-br")).not.toBeNull()
      exact.unmount()
      localStorage.clear() // la dernière version connue (cache local) montrerait encore l'ancien compte

      const avant = auth.user.compte_a_rebours
      auth.user.compte_a_rebours = { date_examen: "2027-06-12", jours_restants: 240, session_label: "BAC 2027", estimee: true }
      try {
        // Sans anneau de préparation : il garderait la grande bande à lui seul.
        getAccueil.mockResolvedValue(accueil({ preparation: null, plan: { ...accueil().plan, compte_a_rebours: auth.user.compte_a_rebours } }))
        afficher()
        await screen.findByRole("link", { name: /Commencer :/ })
        expect(document.querySelector("section[aria-label=\"Aujourd'hui\"] .bg-gradient-to-br")).toBeNull()
        expect(screen.getByText(/Bonjour Awa/)).toBeInTheDocument()
        expect(screen.getByText(/Examen vers juin 2027/)).toBeInTheDocument()
      } finally {
        auth.user.compte_a_rebours = avant
      }
    })

    it("la phrase du coach suit le titre du thème, elle n'est pas dans la bande", async () => {
      getAccueil.mockResolvedValue(accueil())
      afficher()
      const phrase = await screen.findByText(/Dérivées est tombé dans 28 des 44/)
      const titre = screen.getByRole("heading", { level: 2, name: /Aujourd'hui/ })
      expect(titre.compareDocumentPosition(phrase)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      expect(phrase.closest(".bg-gradient-to-br")).toBeNull()
    })

    it("verrouillée : un seul bouton, celui qui débloque, et le parcours en entier", async () => {
      const base = accueil()
      getAccueil.mockResolvedValue(accueil({
        plan: {
          ...base.plan,
          seance: {
            ...base.plan.seance!,
            verrouillee: true,
            etapes: [
              { type: "cours", libelle: "Relire la méthode", duree_min: 8 },
              { type: "quiz", libelle: "5 questions", duree_min: 5 },
            ],
          },
        },
      }))
      afficher()
      expect(await screen.findByRole("link", { name: /Débloquer ma séance/ })).toHaveAttribute("href", "/tarifs")
      expect(screen.queryByRole("button", { name: /Commencer la séance/ })).not.toBeInTheDocument()
      expect(screen.queryByRole("button", { name: /Voir le détail/ })).not.toBeInTheDocument()
      expect(screen.getByText("· valide la séance")).toBeInTheDocument()
    })

    it("séance faite : « Demain, on continue » n'est dit qu'une fois", async () => {
      const base = accueil()
      getAccueil.mockResolvedValue(accueil({
        plan: { ...base.plan, etat: "deja_fait_aujourdhui", seance: { ...base.plan.seance!, statut: "TERMINEE" } },
        phrase_coach: "Séance faite. Demain, on continue.",
      }))
      afficher()
      expect(await screen.findByRole("button", { name: /Continuer maintenant/ })).toBeInTheDocument()
      expect(screen.queryByText("Prochaine séance demain.")).not.toBeInTheDocument()
    })

    it("montre deux raisons au plus, la plus personnelle d'abord", async () => {
      const base = accueil()
      getAccueil.mockResolvedValue(accueil({
        plan: {
          ...base.plan,
          seance: {
            ...base.plan.seance!,
            raisons: [
              { code: "coefficient", texte: "Mathématiques est coefficient 4 à ton examen." },
              { code: "maitrise", texte: "Tu réussis déjà ce thème : on passe directement à la pratique." },
              { code: "jamais", texte: "Tu ne l'as encore jamais travaillé." },
            ],
          },
        },
      }))
      afficher()
      await screen.findByRole("link", { name: /Commencer :/ })
      const items = screen.getAllByRole("listitem").map((li) => li.textContent)
      const iJamais = items.findIndex((t) => t?.includes("jamais travaillé"))
      const iMaitrise = items.findIndex((t) => t?.includes("Tu réussis déjà"))
      expect(iJamais).toBeGreaterThanOrEqual(0)
      expect(iJamais).toBeLessThan(iMaitrise)
      expect(screen.queryByText(/coefficient 4/)).not.toBeInTheDocument()
    })

    it("ne redit pas un ratage que la phrase du coach énonce déjà", async () => {
      const base = accueil()
      getAccueil.mockResolvedValue(accueil({
        plan: {
          ...base.plan,
          seance: {
            ...base.plan.seance!,
            origine: "REVISION_DUE",
            raisons: [
              { code: "echec", texte: "Tu as raté ce thème hier." },
              { code: "coefficient", texte: "Mathématiques est coefficient 4 à ton examen." },
            ],
          },
        },
        phrase_coach: "Tu as raté Dérivées hier. 25 minutes pour le fixer avant qu'il ne s'efface.",
      }))
      afficher()
      await screen.findByRole("link", { name: /Commencer :/ })
      expect(screen.getAllByText(/Tu as raté/)).toHaveLength(1)
      expect(screen.getByText(/coefficient 4/)).toBeInTheDocument()
    })
  })

  it("n'affiche pas un anneau de préparation à 1 % : il décourage plus qu'il n'informe", async () => {
    getAccueil.mockResolvedValue(accueil({ preparation: { ponderee: 0.01, brute: 0.01, maitrises: 0, exploitables: 18 } }))
    afficher()
    await screen.findByRole("link", { name: /Commencer :/ })
    expect(screen.queryByRole("img", { name: /de ce qui tombe à l'examen est maîtrisé/ })).not.toBeInTheDocument()
  })

  it("au démarrage, montre les savoirs gagnés et le prochain palier au lieu d'un pourcentage minuscule", async () => {
    getAccueil.mockResolvedValue(accueil({
      preparation: { ponderee: 0.01, brute: 0.01, maitrises: 6, exploitables: 1120 },
      resume: [
        { subject_id: 1, subject_code: "MATHS", subject_label: "Mathématiques", total: 10, maitrises: 3, en_revision: 0, en_cours: 0, a_decouvrir: 7, sans_contenu: 0, poids_total: 20, poids_maitrise: 0.37 },
        { subject_id: 2, subject_code: "ANG", subject_label: "Anglais", total: 8, maitrises: 0, en_revision: 0, en_cours: 0, a_decouvrir: 8, sans_contenu: 0, poids_total: 8, poids_maitrise: 0 },
        { subject_id: 3, subject_code: "CHIMIE", subject_label: "Chimie", total: 9, maitrises: 0, en_revision: 4, en_cours: 1, a_decouvrir: 4, sans_contenu: 0, poids_total: 9, poids_maitrise: 0 },
      ],
    }))
    afficher()
    // L'effort d'abord (3 maîtrisés + 5 en route), la maîtrise juste après, sans rien cacher.
    expect(await screen.findByText(/Thèmes déjà travaillés : 8\. Maîtrisés : 6 ; prochain palier : 10\./)).toBeInTheDocument()
    expect(screen.queryByText(/de ce qui tombe vraiment/)).not.toBeInTheDocument()
    // Une matière travaillée sans thème maîtrisé : ce qui est en route, jamais « 0 % » ni « 0/9 maîtrisés ».
    const chimie = screen.getByRole("link", { name: /Chimie/ })
    expect(chimie).toHaveTextContent("5travaillés")
    expect(chimie).toHaveTextContent("sur 9 thèmes · 4 en révision")
    expect(chimie).not.toHaveTextContent("0 %")
    expect(chimie).not.toHaveTextContent("maîtrisés")
    // Une matière pas encore ouverte : « À découvrir », jamais « 0 % ».
    const anglais = screen.getByRole("link", { name: /Anglais/ })
    expect(anglais).toHaveTextContent("À découvrir")
    expect(anglais).not.toHaveTextContent("0 %")
  })

  it("affiche l'anneau de préparation dès qu'il a de quoi dire", async () => {
    getAccueil.mockResolvedValue(accueil())
    afficher()
    expect(await screen.findByRole("img", { name: "31 % de ce qui tombe à l'examen est maîtrisé" })).toBeInTheDocument()
  })

  it("ne fait qu'un seul appel : le plan du jour n'est jamais refetché à part", async () => {
    getAccueil.mockResolvedValue(accueil())
    afficher()
    await screen.findByText(/Commencer :/)
    const { getPlanDuJour } = await import("@/api/endpoints")
    expect(getPlanDuJour).not.toHaveBeenCalled()
  })

  it("mesure le délai jusqu'au lancement de la séance", async () => {
    getAccueil.mockResolvedValue(accueil())
    afficher()
    await userEvent.click(await screen.findByRole("link", { name: /Commencer :/ }))
    const appel = trackEvent.mock.calls.find(([nom]) => nom === "plan_seance_demarree")
    expect(appel).toBeDefined()
    expect(typeof appel![1].delai_s).toBe("number")
  })

  it("garde la dernière version connue et l'affiche avant la réponse", async () => {
    getAccueil.mockResolvedValue(accueil())
    const premiere = afficher()
    await screen.findByText(/Commencer :/)
    premiere.unmount()

    // Deuxième ouverture : la réponse tarde, la page est déjà là.
    getAccueil.mockReturnValue(new Promise(() => {}))
    afficher()
    expect(screen.getByText(/Dérivées est tombé dans 28 des 44/)).toBeInTheDocument()
  })

  it("la veille : une checklist, pas de séance imposée", async () => {
    getAccueil.mockResolvedValue(accueil({ phase: "veille", phrase_coach: "C'est demain. Ce soir, on ne découvre rien : on relit, et on dort tôt." }))
    afficher()
    expect(await screen.findByText(/on prépare le sac/)).toBeInTheDocument()
    // Sans séance à titrer, le mot du coach reste dans la bande.
    expect(screen.getByText(/C'est demain\. Ce soir/).closest(".bg-gradient-to-br")).not.toBeNull()
    expect(screen.queryByRole("link", { name: /Commencer :/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /Relire dix minutes/ }))
    expect(screen.getByRole("link", { name: /Commencer :/ })).toBeInTheDocument()
  })

  it("le jour J : bonne chance et rien d'autre", async () => {
    getAccueil.mockResolvedValue(accueil({ phase: "jour_j", phrase_coach: "C'est aujourd'hui." }))
    afficher()
    expect(await screen.findByText("Bonne chance")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /Commencer :/ })).not.toBeInTheDocument()
  })

  it("après l'examen : on demande comment ça s'est passé, une seule fois", async () => {
    getAccueil.mockResolvedValue(accueil({
      phase: "apres",
      plan: { etat: "examen_passe", cursus: null, compte_a_rebours: null, seance: null },
      trajectoire: null,
    }))
    afficher()
    await userEvent.click(await screen.findByRole("button", { name: "Plutôt bien" }))
    expect(trackEvent).toHaveBeenCalledWith("examen_ressenti", { ressenti: "bien" })
    expect(screen.getByText("Merci")).toBeInTheDocument()
  })

  it("à un mois : l'annale suggérée en action secondaire", async () => {
    getAccueil.mockResolvedValue(accueil({
      phase: "simulation",
      simulation_suggeree: { id: 3, slug: "bac-d-maths-2025", title: "BAC D Maths 2025", subject_label: "Mathématiques", year: 2025 },
    }))
    afficher()
    expect(await screen.findByRole("button", { name: /conditions d'examen/ })).toBeInTheDocument()
    expect(screen.getByText(/Annale suggérée : Mathématiques 2025/)).toBeInTheDocument()
    expect(screen.getByText("Mois des annales")).toBeInTheDocument()
  })

  it("premiers pas : ni delta ni révisions inventées, la séance seulement", async () => {
    getAccueil.mockResolvedValue(accueil({ premiers_pas: true, depuis: null, trajectoire: null, revisions: [], lecture: null }))
    afficher()
    expect(await screen.findByRole("link", { name: /Commencer :/ })).toBeInTheDocument()
    expect(screen.queryByText(/Depuis/)).not.toBeInTheDocument()
    expect(screen.queryByText(/D'ici le jour J/)).not.toBeInTheDocument()
  })

  it("un moment se montre une fois puis se ferme", async () => {
    getAccueil.mockResolvedValue(accueil({
      plan: { ...accueil().plan, serie: { jours: 7, record: 7, actif_aujourdhui: true, repos_pris: false } },
    }))
    afficher()
    // Le bandeau du coach dit aussi "7 jours de suite" : on vise le moment lui-même.
    expect(await screen.findByRole("region", { name: "7 jours de suite" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Fermer" }))
    expect(screen.queryByRole("region", { name: "7 jours de suite" })).not.toBeInTheDocument()
  })
})

describe("AccueilEleve : une seule réponse pour tout l'écran (audit du 2026-11-16)", () => {
  const quizEnCours = {
    id: 9, mode: "PRATIQUE", cursus: 4, cursus_display: "BAC D", subject: 1, subject_label: "Maths", theme: "x",
    started_at: "2026-11-07T06:00:00Z", derniere_reponse_at: "2026-11-07T06:05:00Z", nb_repondues: 2, total_questions: 5,
    a_terminer: false, rejeu_de: null,
  }
  const copieEnCours = {
    id: 31, epreuve: 3, epreuve_titre: "Mathématiques BAC D – Épreuve blanche n°1", subject_label: "Mathématiques",
    cursus_display: "BAC - Série D", started_at: "2026-10-03T08:00:00Z", exam_mode_started_at: null, echeance: null,
    submitted_at: null, score_obtenu: null, note_obtenue: null, bareme_snapshot: null,
  }
  const reprises = {
    quiz_en_cours: [quizEnCours], cartes_dues: { total: 0, cartes: [] }, defi: null, tentatives: [copieEnCours],
  }

  beforeEach(() => {
    // Un vrai compte a toujours un profil actif : c'est lui qui nomme le cache des quiz en cours.
    ;(auth.user as Record<string, unknown>).profil_actif = { id: 3, prenom: "Awa" }
  })
  afterEach(() => {
    delete (auth.user as Record<string, unknown>).profil_actif
  })

  it("les reprises arrivent avec l'accueil : ni la carte du quiz ni la copie ne refont de requête", async () => {
    getAccueil.mockResolvedValue(accueil({ reprises } as Partial<Accueil>))
    afficher()

    expect(await screen.findByRole("link", { name: /Quiz en cours · 2 \/ 5/ })).toHaveAttribute("href", "/quiz/session/9")
    expect(screen.getByRole("link", { name: /Épreuve blanche n°1/ })).toHaveAttribute("href", "/inedit/tentative/31")
    expect(listQuizEnCours).not.toHaveBeenCalled()
    expect(listMyTentativesInedites).not.toHaveBeenCalled()
  })

  it("un accueil d'avant ce champ garde ses requêtes à part", async () => {
    getAccueil.mockResolvedValue(accueil())
    listQuizEnCours.mockResolvedValue([quizEnCours])
    listMyTentativesInedites.mockResolvedValue([copieEnCours])
    afficher()

    expect(await screen.findByRole("link", { name: /Quiz en cours/ })).toBeInTheDocument()
    expect(await screen.findByRole("link", { name: /Épreuve blanche n°1/ })).toBeInTheDocument()
  })

  it("la page a un titre de niveau 1", async () => {
    getAccueil.mockResolvedValue(accueil())
    afficher()
    expect(await screen.findByRole("heading", { level: 1, name: "Aujourd'hui" })).toBeInTheDocument()
  })

  describe("page de la dernière visite, relue dans le navigateur", () => {
    function garderEnCache(date: number) {
      localStorage.setItem(
        "edukora:accueil:v1",
        JSON.stringify({ userId: 7, cursusId: 4, date, data: accueil({ reprises } as Partial<Accueil>) }),
      )
    }

    it("d'un autre jour : la séance attend le serveur, le reste s'affiche", async () => {
      garderEnCache(Date.now() - 26 * 3600 * 1000)
      // Le serveur ne répond pas encore.
      getAccueil.mockReturnValue(new Promise(() => {}))
      afficher()

      // Le reste de la page d'hier est là, quiz en cours compris, sans requête à part.
      expect(await screen.findByRole("link", { name: /Quiz en cours/ })).toBeInTheDocument()
      expect(screen.getByText("Où j'en suis")).toBeInTheDocument()
      // Mais pas sa carte de séance : elle dirait « Séance faite » ou le thème de la veille.
      expect(screen.queryByRole("link", { name: /Commencer :/ })).not.toBeInTheDocument()
      expect(screen.getByLabelText("Chargement de ton accueil")).toBeInTheDocument()
      expect(listQuizEnCours).not.toHaveBeenCalled()
    })

    it("d'un autre jour, une fois le serveur entendu : la séance du jour", async () => {
      garderEnCache(Date.now() - 26 * 3600 * 1000)
      getAccueil.mockResolvedValue(accueil({ reprises } as Partial<Accueil>))
      afficher()
      expect(await screen.findByRole("link", { name: /Commencer :/ })).toBeInTheDocument()
      expect(screen.queryByLabelText("Chargement de ton accueil")).not.toBeInTheDocument()
    })

    it("d'un autre jour, serveur injoignable : la page d'hier vaut mieux que rien", async () => {
      garderEnCache(Date.now() - 26 * 3600 * 1000)
      getAccueil.mockRejectedValue(new Error("réseau"))
      afficher()
      expect(await screen.findByRole("link", { name: /Commencer :/ })).toBeInTheDocument()
    })

    it("du jour même : la séance s'affiche tout de suite", async () => {
      garderEnCache(Date.now())
      getAccueil.mockReturnValue(new Promise(() => {}))
      afficher()
      expect(await screen.findByRole("link", { name: /Commencer :/ })).toBeInTheDocument()
    })
  })
})

describe("AccueilEleve : lot 2 de l'audit du 2026-11-16", () => {
  it("les réglages de la séance sont repliés sous un seul lien", async () => {
    getAccueil.mockResolvedValue(accueil())
    afficher()

    const regler = await screen.findByRole("button", { name: /Régler ma séance/ })
    expect(regler).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText("Combien de temps as-tu ?")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Propose-moi autre chose" })).not.toBeInTheDocument()
    // Le bouton principal et le quiz express, eux, restent à l'écran.
    expect(screen.getByRole("link", { name: /Commencer :/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Quiz express/ })).toBeInTheDocument()

    await userEvent.click(regler)
    expect(regler).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Combien de temps as-tu ?")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "10 min" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Propose-moi autre chose" })).toBeInTheDocument()
  })

  it("« À continuer » réunit les reprises : trois lignes, dans l'ordre de ce qui presse, le reste à la demande", async () => {
    getAccueil.mockResolvedValue(accueil({
      erreurs_total: 2,
      revisions: [
        { id: 1, theme: "probabilités", theme_id: 5, subject_id: 1, subject_label: "Mathématiques", cursus: 4, jours_retard: 2 },
        { id: 2, theme: "suites", theme_id: 6, subject_id: 1, subject_label: "Mathématiques", cursus: 4, jours_retard: 0 },
      ],
    }))
    afficher()

    const bloc = await screen.findByRole("region", { name: "À continuer" })
    const liens = () => Array.from(bloc.querySelectorAll("li")).map((li) => li.textContent ?? "")
    // Les erreurs à refaire se voient sans déplier, devant la lecture ouverte ; les thèmes à reprendre suivent.
    expect(liens()).toHaveLength(3)
    expect(liens()[0]).toContain("2 erreurs à corriger")
    expect(liens()[1]).toContain("BAC D Maths 2024")
    expect(liens()[2]).toContain("Probabilités")
    expect(liens()[2]).toContain("à revoir depuis 2 j")
    expect(bloc).not.toHaveTextContent("Suites")

    await userEvent.click(screen.getByRole("button", { name: "Voir 1 de plus" }))
    expect(liens()).toHaveLength(4)
    expect(liens()[3]).toContain("Suites")
    expect(screen.getByRole("button", { name: "Réduire" })).toBeInTheDocument()
  })

  describe("« À continuer » : les erreurs remontent, le défi entamé ne se dit qu'une fois (2026-11-21)", () => {
    const copie = {
      id: 31, epreuve: 3, epreuve_titre: "Mini-inédite Mathématiques BAC D n°2", subject_label: "Mathématiques",
      cursus_display: "BAC - Série D", started_at: "2026-11-20T08:00:00Z", exam_mode_started_at: null, echeance: null,
      submitted_at: null, score_obtenu: null, note_obtenue: null, bareme_snapshot: null,
    }
    const defi = {
      epreuve_id: 3, slug: "mini-bac-d-2", titre: "Mini-inédite Mathématiques BAC D n°2", duree_minutes: 25,
      debut: "2026-11-16", fin: "2026-11-22", jours_restants: 1, releve: false, resultat_ouvert: false, bande: null,
      precedent: null,
    }
    const lignes = (bloc: HTMLElement) => Array.from(bloc.querySelectorAll("li")).map((li) => li.textContent ?? "")
    // Le défi et la copie arrivent avec l'accueil, comme en production (voir `reprises`) : une seule réponse, un seul rendu.
    const reprises = (leDefi: typeof defi, tentatives: unknown[]) => ({
      quiz_en_cours: [], cartes_dues: { total: 0, cartes: [] }, defi: leDefi, tentatives,
    })

    async function avecDefi(valeur: typeof defi) {
      const { getDefiSemaine } = await import("@/api/endpoints")
      vi.mocked(getDefiSemaine).mockResolvedValue({ defi: valeur } as never)
    }
    afterEach(async () => {
      const { getDefiSemaine } = await import("@/api/endpoints")
      vi.mocked(getDefiSemaine).mockResolvedValue({ defi: null } as never)
    })

    it("une erreur passe en deuxième ligne, juste après la copie entamée", async () => {
      getAccueil.mockResolvedValue(accueil({ erreurs_total: 1 }))
      listMyTentativesInedites.mockResolvedValue([copie])
      afficher()

      const bloc = await screen.findByRole("region", { name: "À continuer" })
      await vi.waitFor(() => expect(lignes(bloc)[0]).toContain("Épreuve inédite en cours"))
      expect(lignes(bloc)[1]).toContain("1 erreur à corriger")
      expect(lignes(bloc)[2]).toContain("BAC D Maths 2024")
    })

    it("à partir de 5 erreurs, elles passent devant la copie entamée", async () => {
      getAccueil.mockResolvedValue(accueil({ erreurs_total: 5 }))
      listMyTentativesInedites.mockResolvedValue([copie])
      afficher()

      const bloc = await screen.findByRole("region", { name: "À continuer" })
      await vi.waitFor(() => expect(lignes(bloc)[1]).toContain("Épreuve inédite en cours"))
      expect(lignes(bloc)[0]).toContain("5 erreurs à corriger")
    })

    it("la copie entamée EST le défi de la semaine : une seule ligne, qui porte l'échéance du défi", async () => {
      await avecDefi(defi)
      getAccueil.mockResolvedValue(accueil({ revisions: [], lecture: null, reprises: reprises(defi, [copie]) } as Partial<Accueil>))
      afficher()

      const reprise = await screen.findByRole("link", { name: /Mini-inédite Mathématiques BAC D n°2/ })
      expect(reprise).toHaveTextContent("Défi de la semaine · Encore 1 jour, le même sujet pour tous")
      expect(reprise).toHaveAttribute("href", "/inedit/tentative/31")
      expect(screen.getAllByText("Mini-inédite Mathématiques BAC D n°2")).toHaveLength(1)
    })

    it("un défi qui n'est pas la copie entamée garde sa ligne", async () => {
      await avecDefi({ ...defi, epreuve_id: 8, slug: "mini-bac-d-3", titre: "Mini-inédite Physique BAC D n°3" })
      getAccueil.mockResolvedValue(accueil({ revisions: [], lecture: null }))
      listMyTentativesInedites.mockResolvedValue([copie])
      afficher()

      const lienDefi = await screen.findByRole("link", { name: /Mini-inédite Physique BAC D n°3/ })
      expect(lienDefi).toHaveTextContent("Défi de la semaine")
      expect(screen.getByRole("link", { name: /Mini-inédite Mathématiques BAC D n°2/ })).not.toHaveTextContent("Défi de la semaine")
    })

    it("chrono lancé sur le défi : la reprise d'avant la séance le dit, « À continuer » ne le répète pas", async () => {
      await avecDefi(defi)
      const auChrono = {
        ...copie, exam_mode_started_at: "2026-11-21T08:00:00Z", echeance: new Date(Date.now() + 20 * 60_000).toISOString(),
      }
      getAccueil.mockResolvedValue(
        accueil({ revisions: [], lecture: null, erreurs_total: 1, reprises: reprises(defi, [auChrono]) } as Partial<Accueil>),
      )
      afficher()

      const reprise = await screen.findByRole("link", { name: /Mini-inédite Mathématiques BAC D n°2/ })
      expect(reprise).toHaveTextContent("Défi de la semaine · Encore 1 jour")
      expect(reprise).toHaveTextContent("Chrono en cours")
      const bloc = screen.getByRole("region", { name: "À continuer" })
      expect(bloc).not.toHaveTextContent("Mini-inédite Mathématiques BAC D n°2")
      expect(bloc).toHaveTextContent("1 erreur à corriger")
    })
  })

  it("« À continuer » ne s'affiche pas quand il n'y a rien à reprendre", async () => {
    getAccueil.mockResolvedValue(accueil({ revisions: [], lecture: null }))
    afficher()
    await screen.findByRole("link", { name: /Commencer :/ })
    expect(screen.queryByRole("region", { name: "À continuer" })).not.toBeInTheDocument()
  })
})
