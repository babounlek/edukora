import { render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/campagne", () => ({ usePrixDuMois: () => 2000 }))

import { PRIX_MOIS_FCFA } from "@/lib/tarifs"
import { formatAmount } from "@/lib/utils"
import { SectionParents } from "./SectionParents"

describe("SectionParents : l'accueil parle aussi au parent qui paie", () => {
  it("annonce les prix de la grille (jamais écrits en dur) et ce que le parent contrôle", () => {
    render(
      <MemoryRouter>
        <SectionParents />
      </MemoryRouter>,
    )

    expect(screen.getByRole("heading", { level: 2, name: "Vous êtes parent ?" })).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`${formatAmount(PRIX_MOIS_FCFA)} FCFA par mois`))).toBeInTheDocument()
    expect(screen.getByText(/au même prix/)).toBeInTheDocument()
    expect(screen.getByText(/sans prélèvement automatique/)).toBeInTheDocument()
    expect(screen.getByText(/Un code parent réserve les paiements/)).toBeInTheDocument()
  })

  it("ne porte plus le mot du fondateur : il a sa propre bande sur l'accueil, juste avant", () => {
    render(
      <MemoryRouter>
        <SectionParents />
      </MemoryRouter>,
    )

    expect(screen.queryByText("Pourquoi j'ai créé EduKora")).toBeNull()
  })

  it("mène à l'aide sur le paiement ; le bouton des prix est celui du bloc suivant de l'accueil", () => {
    render(
      <MemoryRouter>
        <SectionParents />
      </MemoryRouter>,
    )

    expect(screen.queryByRole("link", { name: /Voir les prix/ })).toBeNull()
    expect(screen.getByRole("link", { name: "Comment payer ?" })).toHaveAttribute("href", "/aide/comment-payer")
  })
})
