import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const trackEvent = vi.hoisted(() => vi.fn())
vi.mock("@/lib/analytics", () => ({ trackEvent }))

import {
  captureProvenance,
  nettoyerProvenance,
  oublierProvenance,
  provenanceDeLAdresse,
  provenanceMemorisee,
} from "./provenance"

beforeEach(() => {
  trackEvent.mockReset()
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  window.history.replaceState(null, "", "/")
})

describe("nettoyerProvenance", () => {
  it("ramène un libellé à un mot en minuscules, sans accent ni espace", () => {
    expect(nettoyerProvenance("WhatsApp Chaîne")).toBe("whatsapp-chaine")
    expect(nettoyerProvenance("facebook_pub.novembre")).toBe("facebook-pub-novembre")
    expect(nettoyerProvenance("  --revendeur--  ")).toBe("revendeur")
  })

  it("refuse ce qui ne laisse rien d'utilisable", () => {
    expect(nettoyerProvenance(null)).toBe("")
    expect(nettoyerProvenance("!!!")).toBe("")
  })

  it("coupe à 40 caractères", () => {
    expect(nettoyerProvenance("a".repeat(60))).toHaveLength(40)
  })
})

describe("provenanceDeLAdresse", () => {
  it("prend src, sinon utm_source, sinon reconnaît un clic venu de Facebook", () => {
    expect(provenanceDeLAdresse(new URLSearchParams("src=whatsapp-chaine&utm_source=autre"))?.source).toBe("whatsapp-chaine")
    expect(provenanceDeLAdresse(new URLSearchParams("utm_source=Instagram&utm_campaign=Rentree 2026"))).toEqual({
      source: "instagram",
      campagne: "rentree-2026",
    })
    expect(provenanceDeLAdresse(new URLSearchParams("fbclid=IwAR0abc"))?.source).toBe("facebook")
    expect(provenanceDeLAdresse(new URLSearchParams("cursus=4&ref=ABC123"))).toBeNull()
  })
})

describe("captureProvenance", () => {
  it("compte l'arrivée, garde la provenance et la retire de l'adresse sans toucher au reste", () => {
    window.history.replaceState(null, "", "/cm/quiz?src=WhatsApp_Chaine&cursus=4&fbclid=xyz&ref=ABC123#haut")

    captureProvenance()

    expect(trackEvent).toHaveBeenCalledWith("arrivee_provenance", { source: "whatsapp-chaine", page: "/cm/quiz" })
    expect(provenanceMemorisee()).toBe("whatsapp-chaine")
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe("/cm/quiz?cursus=4&ref=ABC123#haut")
  })

  it("ne fait rien sur une arrivée sans lien marqué", () => {
    window.history.replaceState(null, "", "/cm?cursus=4")

    captureProvenance()

    expect(trackEvent).not.toHaveBeenCalled()
    expect(provenanceMemorisee()).toBe("")
    expect(window.location.search).toBe("?cursus=4")
  })
})

describe("provenanceMemorisee", () => {
  it("oublie une provenance de plus de 30 jours", () => {
    vi.useFakeTimers({ now: new Date("2026-11-01T10:00:00Z") })
    window.history.replaceState(null, "", "/cm?src=facebook")
    captureProvenance()
    expect(provenanceMemorisee()).toBe("facebook")

    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"))
    expect(provenanceMemorisee()).toBe("")
  })

  it("n'est plus envoyée après une connexion (appareil partagé)", () => {
    window.history.replaceState(null, "", "/cm?src=revendeur")
    captureProvenance()

    oublierProvenance()

    expect(provenanceMemorisee()).toBe("")
  })
})
