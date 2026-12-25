import type { ConnectedAppsConfig } from "@/types/config/connected-apps"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"

const mocks = vi.hoisted(() => ({
  connectedApps: null as ConnectedAppsConfig | null,
}))

vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: async () =>
    mocks.connectedApps ? { ...DEFAULT_CONFIG, connectedApps: mocks.connectedApps } : null,
}))

const { probeConnectedApp, queryConnectedApp, saveToConnectedApp } =
  await import("../connected-apps")

function answer(body: unknown, status = 200): Response {
  // Not `new Response(…)`: the test setup's TextEncoder does not write UTF-8.
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

describe("connected apps in the background", () => {
  beforeEach(() => {
    mocks.connectedApps = structuredClone(DEFAULT_CONFIG.connectedApps)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("asks to connect an Anki that is not, without calling it", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    vi.stubGlobal("fetch", fetch)

    await expect(
      saveToConnectedApp({
        app: "anki",
        deckName: "Read Yuri",
        modelName: "Read Yuri · Dictionary",
        requiredFields: ["Term"],
        notes: [{ fields: { Term: "apple" } }],
      }),
    ).resolves.toEqual({ ok: false, error: { kind: "needs_setup", reason: "not_connected" } })
    expect(fetch).not.toHaveBeenCalled()
  })

  it("calls AnkiConnect at the stored address, with the stored key", async () => {
    mocks.connectedApps!.anki = { connected: true, url: "http://127.0.0.1:9999", secretKey: "k" }
    const fetch = vi.fn<typeof globalThis.fetch>(async () => answer({ result: ["Default"] }))
    vi.stubGlobal("fetch", fetch)

    await expect(queryConnectedApp({ app: "anki", query: "decks" })).resolves.toEqual({
      ok: true,
      names: ["Default"],
    })
    expect(fetch).toHaveBeenCalledWith(
      "http://127.0.0.1:9999",
      expect.objectContaining({ method: "POST", credentials: "omit" }),
    )
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({
      action: "deckNames",
      version: 6,
      key: "k",
    })
  })

  it("says a stopped Anki is not running, and says so to a probe too", async () => {
    mocks.connectedApps!.anki.connected = true
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async () => {
        throw new TypeError("Failed to fetch")
      }),
    )

    await expect(
      saveToConnectedApp({
        app: "anki",
        deckName: "Read Yuri",
        modelName: "Basic",
        requiredFields: ["Front"],
        notes: [{ fields: { Front: "apple" } }],
      }),
    ).resolves.toMatchObject({ ok: false, error: { kind: "unavailable", reason: "not_running" } })
    await expect(
      probeConnectedApp({ app: "anki", url: "http://127.0.0.1:8765" }),
    ).resolves.toMatchObject({ ok: false, error: { kind: "unavailable", reason: "not_running" } })
  })
})
