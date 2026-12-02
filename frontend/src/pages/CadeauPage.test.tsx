import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({
  consulterCadeau: vi.fn(),
  activerCadeau: vi.fn(),
  listProfils: vi.fn(),
  getMe: vi.fn(),
}))
const suivi = vi.hoisted(() => vi.fn())
const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  isLoading: false,
  updateUser: vi.fn(),
  user: null as null | { profil_actif: { id: number; prenom: string }; session_restreinte: boolean },
}))

vi.mock("@/api/endpoints", () => api)
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }))
vi.mock("@/lib/analytics", () => ({ trackEvent: suivi }))
vi.mock("@/lib/seo", () => ({ useSeo: vi.fn() }))

import { ApiError } from "@/api/client"
import { CadeauPage } from "./CadeauPage"

const SERIE_C = { id: 5, examen: "PROBATOIRE", examen_display: "Probatoire", series: { code: "C" } }
const SERIE_D = { id: 6, examen: "PROBATOIRE", examen_display: "Probatoire", series: { code: "D" } }

const A_ACTIVER = {
  statut: "a_activer", code: "ABCD-EFGH", cursus: SERIE_C, plan_id: 11, mois: 3, expire_le: "2026-12-09T10:00:00Z",
  message: "Courage pour le Probatoire !",
  series: [{ plan_id: 11, cursus: SERIE_C }, { plan_id: 12, cursus: SERIE_D }],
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
          <Route path="/cadeau" element={<CadeauPage />} />
          <Route path="/cadeau/:code" element={<CadeauPage />} />
          <Route path="/connexion" element={<Connexion />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  suivi.mockReset()
  auth.updateUser.mockReset()
  api.getMe.mockResolvedValue({ id: 1 })
  api.listProfils.mockResolvedValue([{ id: 1, prenom: "Awa" }])
  auth.isAuthenticated = true
  auth.isLoading = false
  auth.user = { profil_actif: { id: 1, prenom: "Awa" }, session_restreinte: false }
})

describe("CadeauPage : ouvrir et activer un code cadeau", () => {
  it("un visiteur voit le cadeau et le mot, puis part se connecter en gardant le lien", async () => {
    auth.isAuthenticated = false
    auth.user = null
    api.consulterCadeau.mockResolvedValue(A_ACTIVER)
    afficher("/cadeau/abcd-efgh")

    expect(await screen.findByText("On t'offre 3 mois de révision")).toBeInTheDocument()
    expect(api.consulterCadeau).toHaveBeenCalledWith("ABCDEFGH")
    expect(screen.getByText("Courage pour le Probatoire !")).toBeInTheDocument()
    expect(screen.getByText(/À activer avant le 9 décembre 2026/)).toBeInTheDocument()
    expect(suivi).toHaveBeenCalledWith("cadeau_ouvert", { statut: "a_activer" })

    fireEvent.click(screen.getByRole("button", { name: "Me connecter pour l'activer" }))
    expect(await screen.findByText("Page de connexion depuis /cadeau/abcd-efgh")).toBeInTheDocument()
    expect(api.activerCadeau).not.toHaveBeenCalled()
  })

  it("un parent choisit l'enfant et corrige la série, puis voit la période ouverte", async () => {
    api.listProfils.mockResolvedValue([{ id: 1, prenom: "Awa" }, { id: 2, prenom: "Bilal" }])
    api.consulterCadeau.mockResolvedValue(A_ACTIVER)
    api.activerCadeau.mockResolvedValue({
      statut: "active", cursus: SERIE_D, mois: 3, profil: { id: 2, prenom: "Bilal" },
      periode_debut: "2026-12-03T10:00:00Z", periode_fin: "2027-03-03T10:00:00Z",
    })
    afficher("/cadeau/ABCDEFGH")

    fireEvent.click(await screen.findByRole("radio", { name: "Bilal" }))
    fireEvent.click(screen.getByRole("button", { name: "Ce n'est pas la bonne série ?" }))
    fireEvent.click(screen.getByRole("radio", { name: /Série D/ }))
    fireEvent.click(screen.getByRole("button", { name: "Activer 3 mois pour Bilal" }))

    await waitFor(() => expect(api.activerCadeau).toHaveBeenCalledWith({ code: "ABCDEFGH", profilId: 2, planId: 12 }))
    expect(await screen.findByText(/Bilal a maintenant 3 mois d'accès complet/)).toBeInTheDocument()
    expect(screen.getByText("Accès du 3 décembre 2026 au 3 mars 2027")).toBeInTheDocument()
    await waitFor(() => expect(auth.updateUser).toHaveBeenCalledWith({ id: 1 }))
  })

  it("en session enfant, le cadeau va au profil ouvert : ni liste des enfants, ni profil envoyé", async () => {
    auth.user = { profil_actif: { id: 2, prenom: "Bilal" }, session_restreinte: true }
    api.consulterCadeau.mockResolvedValue({ ...A_ACTIVER, series: [{ plan_id: 11, cursus: SERIE_C }] })
    api.activerCadeau.mockResolvedValue({
      statut: "active", cursus: SERIE_C, mois: 3, profil: { id: 2, prenom: "Bilal" }, periode_debut: null, periode_fin: null,
    })
    afficher("/cadeau/ABCDEFGH")

    fireEvent.click(await screen.findByRole("button", { name: "Activer 3 mois pour Bilal" }))
    await waitFor(() =>
      expect(api.activerCadeau).toHaveBeenCalledWith({ code: "ABCDEFGH", profilId: undefined, planId: undefined }),
    )
    expect(api.listProfils).not.toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: "Ce n'est pas la bonne série ?" })).not.toBeInTheDocument()
  })

  it("un code expiré le dit et renvoie vers la personne qui l'a offert", async () => {
    api.consulterCadeau.mockResolvedValue({ statut: "expire", code: "ABCD-EFGH" })
    afficher("/cadeau/ABCDEFGH")

    expect(await screen.findByText("Ce code a expiré")).toBeInTheDocument()
    expect(screen.getByText(/peut obtenir un nouveau code/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Activer/ })).not.toBeInTheDocument()
  })

  it("un code inconnu le dit et laisse le retaper", async () => {
    api.consulterCadeau.mockRejectedValue(new ApiError(404, { error: "Ce code n'existe pas.", code: "introuvable" }))
    afficher("/cadeau/ZZZZZZZZ")

    expect(await screen.findByText("Code introuvable")).toBeInTheDocument()
    expect(screen.getByLabelText("Ton code cadeau (8 caractères)")).toHaveValue("ZZZZZZZZ")
    expect(suivi).toHaveBeenCalledWith("cadeau_ouvert", { statut: "introuvable" })
  })

  it("sans code dans l'adresse, la saisie mène à la page du code", async () => {
    api.consulterCadeau.mockResolvedValue(A_ACTIVER)
    afficher("/cadeau")

    fireEvent.change(screen.getByLabelText("Ton code cadeau (8 caractères)"), { target: { value: "abcd efgh" } })
    fireEvent.click(screen.getByRole("button", { name: "Voir mon cadeau" }))

    expect(await screen.findByText("On t'offre 3 mois de révision")).toBeInTheDocument()
    expect(api.consulterCadeau).toHaveBeenCalledWith("ABCDEFGH")
  })
})
