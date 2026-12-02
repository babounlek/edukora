import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({
  acheterCadeau: vi.fn(),
  checkPaymentStatus: vi.fn(),
  listPlans: vi.fn(),
  getPaymentConfig: vi.fn(),
}))
const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  isLoading: false,
  user: { phone_number: "677000000" } as { phone_number: string } | null,
}))

vi.mock("@/api/endpoints", () => api)
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }))
vi.mock("@/lib/cursusAccueil", () => ({ useCursusDeclare: () => null }))
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }))
vi.mock("@/lib/seo", () => ({ useSeo: vi.fn() }))

import { ApiError } from "@/api/client"
import { OffrirPage } from "./OffrirPage"

const CURSUS = { id: 4, examen: "BEPC", examen_display: "BEPC", series: null }

function plan(surcharges: Record<string, unknown> = {}) {
  return {
    id: 11, name: "BEPC - Au mois", cursus: CURSUS, product_type: "ABONNEMENT", price: 2000, duration_mode: "MENSUEL",
    duration_days: 30, effective_duration_days: 30, effective_price: 2000, prix_reference: 2000, campagne: null,
    inclut_inedit: true, mois_max: 7, ...surcharges,
  }
}

const CODE = {
  id: 3, code: "ABCD-EFGH", lien: "https://edukora.africa/cadeau/ABCDEFGH", statut: "a_activer", cursus: CURSUS, mois: 2,
  message: "Bon courage", cree_le: "2026-12-02T10:00:00Z", expire_le: "2026-12-09T10:00:00Z", active_le: null,
  est_remplacement: false, peut_renouveler: false,
}

function Connexion() {
  const location = useLocation()
  return <p>Page de connexion depuis {(location.state as { from?: string } | null)?.from}</p>
}

function afficher(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/offrir" element={<OffrirPage />} />
          <Route path="/connexion" element={<Connexion />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.getPaymentConfig.mockResolvedValue({ campay_active: true })
  api.listPlans.mockResolvedValue([plan()])
  auth.isAuthenticated = true
  auth.isLoading = false
  auth.user = { phone_number: "677000000" }
  sessionStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("OffrirPage : acheter des mois pour un élève", () => {
  it("paie au prix de référence, sans campagne, puis affiche le code à envoyer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    // Une campagne en cours baisse le prix de l'abonnement : jamais celui d'un cadeau (décision du 2026-12-02).
    api.listPlans.mockResolvedValue([plan({ effective_price: 1500 })])
    api.acheterCadeau.mockResolvedValue({ transaction_id: 9, status: "PENDING", amount: 4000, credit_applique: 0, operator: "MTN" })
    api.checkPaymentStatus.mockResolvedValue({ status: "SUCCESSFUL", cadeau: CODE })
    afficher("/offrir?cursus=4&mois=2")

    fireEvent.change(await screen.findByLabelText("Un mot pour l'élève (facultatif)"), { target: { value: "Bon courage" } })
    fireEvent.click(screen.getByRole("button", { name: "Payer 4 000 FCFA" }))

    await waitFor(() =>
      expect(api.acheterCadeau).toHaveBeenCalledWith({
        planId: 11, mois: 2, phoneNumber: "677000000", message: "Bon courage", nouvelleDemande: false,
      }),
    )
    expect(await screen.findByText(/Une demande de 4 000 FCFA a été envoyée au 677000000/)).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(3000 + 100))
    expect(await screen.findByText("ABCD-EFGH")).toBeInTheDocument()
    expect(screen.getByText(/À activer avant le 9 décembre 2026/)).toBeInTheDocument()
    const whatsapp = screen.getByRole("link", { name: /Envoyer par WhatsApp/ })
    expect(decodeURIComponent(whatsapp.getAttribute("href") ?? "")).toContain("Ton code : ABCD-EFGH")
  })

  it("au-delà de trois codes à activer, le dit et renvoie vers ses cadeaux", async () => {
    api.acheterCadeau.mockRejectedValue(new ApiError(409, { error: "Limite", code: "limite_cadeaux", limite: 3 }))
    afficher("/offrir?cursus=4&mois=1")

    fireEvent.click(await screen.findByRole("button", { name: "Payer 2 000 FCFA" }))

    expect(await screen.findByText(/Tu as déjà 3 codes qui attendent d'être activés/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Voir mes cadeaux" })).toHaveAttribute("href", "/mes-paiements")
  })

  it("un visiteur part se connecter avec son choix, et son mot l'attend au retour", async () => {
    auth.isAuthenticated = false
    auth.user = null
    afficher("/offrir?cursus=4&mois=3")

    fireEvent.change(await screen.findByLabelText("Un mot pour l'élève (facultatif)"), { target: { value: "Pour toi" } })
    expect(screen.queryByLabelText("Ton numéro Mobile Money")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }))

    expect(await screen.findByText("Page de connexion depuis /offrir?cursus=4&mois=3")).toBeInTheDocument()
    expect(sessionStorage.getItem("edukora:offrir:mot")).toBe("Pour toi")
    expect(api.acheterCadeau).not.toHaveBeenCalled()
  })
})
