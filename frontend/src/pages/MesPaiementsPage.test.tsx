import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({
  listMyManualPayments: vi.fn(),
  listMyTransactions: vi.fn(),
  listProfils: vi.fn(),
  listMesCadeaux: vi.fn(),
  demanderNouveauCodeCadeau: vi.fn(),
}))

vi.mock("@/api/endpoints", () => api)
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true, isLoading: false }) }))
vi.mock("@/context/CountryContext", () => ({ useCountry: () => ({ country: "cm" }) }))
vi.mock("@/lib/seo", () => ({ useSeo: vi.fn() }))
vi.mock("@/components/InviteAvis", () => ({ InviteAvis: () => null }))
vi.mock("@/components/guides/AideContextuelle", () => ({ AideContextuelle: () => null, BoutonAide: () => null }))

import { MesPaiementsPage } from "./MesPaiementsPage"

const PLAN = {
  id: 7, name: "BEPC - Au mois", duration_mode: "MENSUEL",
  cursus: { id: 14, examen: "BEPC", examen_display: "BEPC", series: null },
}

beforeEach(() => {
  api.listMesCadeaux.mockResolvedValue({ offerts: [], recus: [], limite: 3 })
})

describe("MesPaiementsPage : chaque paiement dit la période d'accès qu'il a payée", () => {
  it("un paiement confirmé et un transfert validé affichent le début et la fin ; un transfert en vérification, rien", async () => {
    api.listProfils.mockResolvedValue([{ id: 1, prenom: "Awa" }])
    api.listMyTransactions.mockResolvedValue([
      {
        id: 1, plan: PLAN, amount: 2000, mois: 1, operator: "MTN", reference: "CP1", phone_number: "677000000",
        created_at: "2026-11-17T09:00:00Z", profil: { id: 1, prenom: "Awa" },
        periode_debut: "2026-11-17T09:00:00Z", periode_fin: "2026-12-17T09:00:00Z",
      },
    ])
    const transfert = {
      plan: PLAN, operator: "ORANGE", operator_display: "Orange Money", amount_expected: 2000, amount_declared: 2000,
      payer_phone_number: "699000000", paid_at: null, status_display: "", rejection_reason: "",
      rejection_reason_display: "", created_at: "2026-12-10T09:00:00Z", reviewed_at: null, profil: { id: 1, prenom: "Awa" },
      mois: 1,
    }
    api.listMyManualPayments.mockResolvedValue([
      {
        ...transfert, id: 2, status: "APPROVED", transaction_reference: "OM-1",
        periode_debut: "2026-12-17T09:00:00Z", periode_fin: "2027-01-16T09:00:00Z",
      },
      { ...transfert, id: 3, status: "PENDING", transaction_reference: "OM-2", periode_debut: null, periode_fin: null },
    ])

    render(<MemoryRouter><MesPaiementsPage /></MemoryRouter>)

    expect(await screen.findByText("Accès du 17 novembre 2026 au 17 décembre 2026")).toBeInTheDocument()
    expect(screen.getByText("Accès du 17 décembre 2026 au 16 janvier 2027")).toBeInTheDocument()
    expect(screen.getAllByText(/^Accès du /)).toHaveLength(2)
  })
})

const BEPC = { id: 14, examen: "BEPC", examen_display: "BEPC", series: null }

function codeOffert(surcharges: Record<string, unknown> = {}) {
  return {
    id: 5, code: "ABCD-EFGH", lien: "https://edukora.africa/cadeau/ABCDEFGH", statut: "a_activer", cursus: BEPC, mois: 2,
    message: "", cree_le: "2026-12-02T10:00:00Z", expire_le: "2026-12-09T10:00:00Z", active_le: null,
    est_remplacement: false, peut_renouveler: false, montant: 4000, ...surcharges,
  }
}

describe("MesPaiementsPage : les mois offerts et reçus", () => {
  beforeEach(() => {
    api.listProfils.mockResolvedValue([{ id: 1, prenom: "Awa" }])
    api.listMyTransactions.mockResolvedValue([])
    api.listMyManualPayments.mockResolvedValue([])
  })

  it("un code à activer se montre avec sa date limite et son partage, sans l'écran « aucun paiement »", async () => {
    api.listMesCadeaux.mockResolvedValue({ offerts: [codeOffert()], recus: [], limite: 3 })
    render(<MemoryRouter><MesPaiementsPage /></MemoryRouter>)

    expect(await screen.findByText("ABCD-EFGH")).toBeInTheDocument()
    expect(screen.getByText("À activer avant le 9 décembre 2026")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Envoyer par WhatsApp/ })).toBeInTheDocument()
    expect(screen.queryByText("Rien à suivre pour l'instant")).not.toBeInTheDocument()
  })

  it("un code expiré se remplace une fois par un nouveau code", async () => {
    api.listMesCadeaux.mockResolvedValue({
      offerts: [codeOffert({ statut: "expire", peut_renouveler: true })], recus: [], limite: 3,
    })
    api.demanderNouveauCodeCadeau.mockResolvedValue(
      codeOffert({ id: 6, code: "JKMN-PQRS", expire_le: "2026-12-20T10:00:00Z", est_remplacement: true }),
    )
    render(<MemoryRouter><MesPaiementsPage /></MemoryRouter>)

    fireEvent.click(await screen.findByRole("button", { name: "Obtenir un nouveau code" }))

    await waitFor(() => expect(api.demanderNouveauCodeCadeau).toHaveBeenCalledWith(5))
    expect(await screen.findByText("JKMN-PQRS")).toBeInTheDocument()
    expect(screen.queryByText("ABCD-EFGH")).not.toBeInTheDocument()
  })

  it("des mois reçus disent la période qu'ils ont ouverte", async () => {
    api.listMesCadeaux.mockResolvedValue({
      offerts: [], limite: 3,
      recus: [{
        id: 7, cursus: BEPC, mois: 2, message: "Bon courage", active_le: "2026-12-03T10:00:00Z", profil: { id: 1, prenom: "Awa" },
        periode_debut: "2026-12-03T10:00:00Z", periode_fin: "2027-02-01T10:00:00Z",
      }],
    })
    render(<MemoryRouter><MesPaiementsPage /></MemoryRouter>)

    expect(await screen.findByText("Mois reçus en cadeau")).toBeInTheDocument()
    expect(screen.getByText("Accès du 3 décembre 2026 au 1 février 2027")).toBeInTheDocument()
    expect(screen.getByText("« Bon courage »")).toBeInTheDocument()
  })
})
