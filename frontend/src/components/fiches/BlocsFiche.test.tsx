import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { FicheEdukora } from "@/api/types"
import { grouperParRubrique } from "@/lib/rubriquesFiches"
import { BlocsFiche, Sessions } from "./BlocsFiche"

function fiche(extra: Partial<FicheEdukora> = {}): FicheEdukora {
  return {
    id: 1, terme: "Comment factoriser ?", definition: "La méthode.", exemple: "", sessions: [], gratuit: true,
    verrouillee: false, gardee: false, a_relire: false, matiere_id: 1, ...extra,
  }
}

describe("BlocsFiche", () => {
  it("garde la réponse cachée jusqu'à ce que l'élève la demande", () => {
    render(<BlocsFiche fiche={fiche({ piege: "Les parenthèses.", exercice: "Factorise.", reponse: "Résultat attendu" })} />)
    expect(screen.getByText("Les parenthèses.")).toBeTruthy()
    expect(screen.queryByText("Résultat attendu")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Voir la réponse" }))
    expect(screen.getByText("Résultat attendu")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Masquer la réponse" }))
    expect(screen.queryByText("Résultat attendu")).toBeNull()
  })

  it("montre les figures en image, celle de l'exemple et celle de l'exercice", () => {
    const dessin = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><path d="M0 0L10 10"/></svg>'
    render(
      <BlocsFiche
        fiche={fiche({ exemple: "Exemple.", figure_exemple: dessin, exercice: "Calcule.", figure_exercice: dessin, reponse: "4" })}
      />,
    )
    const exemple = screen.getByRole("img", { name: "Figure de l'exemple" }) as HTMLImageElement
    expect(exemple.src).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(dessin)}`)
    expect(screen.getByRole("img", { name: "Figure de l'exercice" })).toBeTruthy()
  })

  it("ne montre aucun bloc vide pour une fiche de définition", () => {
    const { container } = render(<BlocsFiche fiche={fiche()} />)
    expect(container.textContent).toBe("")
  })
})

describe("Sessions", () => {
  const annees = [2022, 2001, 2005, 2009, 2012, 2018].map((annee) => ({ annee, origine: "OFFICIEL" }))

  it("résume en une phrase au-delà de trois années, de la plus ancienne à la plus récente", () => {
    render(<Sessions fiche={fiche({ sessions: annees })} />)
    expect(screen.getByText("Tombé 6 fois entre 2001 et 2022")).toBeTruthy()
    expect(screen.queryByText("2005")).toBeNull()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("nomme les années quand il y en a trois au plus", () => {
    render(<Sessions fiche={fiche({ sessions: annees.slice(0, 3) })} />)
    expect(screen.getByText("Tombé en")).toBeTruthy()
    expect(screen.getByText("2001")).toBeTruthy()
    expect(screen.getByText("2022")).toBeTruthy()
    expect(screen.queryByText(/fois entre/)).toBeNull()
  })

  it("ne compte pas les examens blancs dans la phrase", () => {
    const blancs = [2010, 2011].map((annee) => ({ annee, origine: "BLANC" }))
    render(<Sessions fiche={fiche({ sessions: [...annees.slice(0, 4), ...blancs] })} />)
    expect(screen.getByText("Tombé 4 fois entre 2001 et 2022")).toBeTruthy()
    expect(screen.getByText(/2010, 2011/)).toBeTruthy()
  })
})

describe("grouperParRubrique", () => {
  it("range les rubriques dans un ordre fixe et garde l'ordre des fiches", () => {
    const groupes = grouperParRubrique([
      fiche({ id: 1, rubrique: "Statistiques" }), fiche({ id: 2, rubrique: "Calcul" }),
      fiche({ id: 3 }), fiche({ id: 4, rubrique: "Calcul" }), fiche({ id: 5, rubrique: "Géométrie" }),
    ])
    expect(groupes.map((g) => g.rubrique)).toEqual(["Calcul", "Géométrie", "Statistiques", ""])
    expect(groupes[0].fiches.map((f) => f.id)).toEqual([2, 4])
  })
})
