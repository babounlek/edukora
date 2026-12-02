import { render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({
  listMyManualPayments: vi.fn(),
  listMyTransactions: vi.fn(),
  listProfils: vi.fn(),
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
