import type { WebDavSettings } from "@/utils/webdav/settings"
import { Buffer } from "node:buffer"
import { sha256 } from "js-sha256"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GLOSSARY_WEBDAV_SYNC_BASE_ID } from "@/utils/db/dexie/tables/glossary-sync-snapshot"
import { getWebDavEndpointKey, getWebDavSettings } from "@/utils/webdav/settings"
import { formatGlossaryDocument } from "../document"
import { applyMergedGlossary, readLocalGlossary, readSyncBase } from "../local-store"
import { commitWebDavGlossarySync, planWebDavGlossarySync } from "../sync"
import { readRemoteWebDavGlossary, writeRemoteWebDavGlossary } from "../webdav-store"

vi.mock("../local-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../local-store")>()),
  readLocalGlossary: vi.fn<(...args: any[]) => any>(),
  readSyncBase: vi.fn<(...args: any[]) => any>(),
  applyMergedGlossary: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/webdav/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/webdav/settings")>()),
  getWebDavSettings: vi.fn<(...args: any[]) => any>(),
}))

const settings: WebDavSettings = {
  url: "https://dav.example.com/dav/",
  username: "alice",
  password: "secret",
  remotePath: "/read-yuri",
  allowInsecureHttp: false,
  autoSyncEnabled: false,
  autoSyncIntervalMinutes: 30,
}

const endpointKey = getWebDavEndpointKey(settings)

const sampleGlossary = {
  id: "g1",
  name: "Tech",
  description: "",
  enabled: true,
  matchPatterns: ["*://*/*"],
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
}

const sampleTerm = {
  id: "t1",
  glossaryId: "g1",
  matchKey: "llm",
  targetLang: "zh-Hans",
  source: "LLM",
  target: "大语言模型",
  caseSensitive: false,
  enabled: true,
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
}

describe("WebDAV glossary store & sync", () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("fetch", fetchMock)
    vi.mocked(getWebDavSettings).mockResolvedValue(settings)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it("reads sync base using isolated GLOSSARY_WEBDAV_SYNC_BASE_ID", async () => {
    vi.mocked(readLocalGlossary).mockResolvedValue({ glossaries: [], terms: [] })
    vi.mocked(readSyncBase).mockResolvedValue(null)
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }))

    const result = await planWebDavGlossarySync(settings)
    expect(result).toEqual({ status: "no-change" })
    expect(readSyncBase).toHaveBeenCalledWith(GLOSSARY_WEBDAV_SYNC_BASE_ID)
  })

  it("uses conditional If-Match on PUT and returns changed-underneath on HTTP 412", async () => {
    const doc = formatGlossaryDocument({ glossaries: [sampleGlossary], terms: [] })
    fetchMock.mockResolvedValueOnce(new Response(doc, { status: 200, headers: { ETag: '"g-v1"' } }))

    const read = await readRemoteWebDavGlossary(settings)
    expect(read.status).toBe("ok")

    fetchMock.mockResolvedValueOnce(new Response("", { status: 412 }))
    const write = await writeRemoteWebDavGlossary(
      settings,
      { glossaries: [sampleGlossary], terms: [sampleTerm] },
      { etag: '"g-v1"', contentHash: sha256(doc) },
    )
    expect(write).toEqual({ ok: false, reason: "changed-underneath" })
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({ "If-Match": '"g-v1"' })
  })

  it("falls back to GET when HEAD returns 405 on absent-file creation", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 405 }))
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(new Response("", { status: 201, headers: { ETag: '"g-v1"' } }))

    const write = await writeRemoteWebDavGlossary(
      settings,
      { glossaries: [sampleGlossary], terms: [sampleTerm] },
      null,
    )
    expect(write).toEqual({ ok: true })
    expect(fetchMock.mock.calls[2]?.[1]?.headers).toMatchObject({ "If-None-Match": "*" })
  })

  it("aborts commitWebDavGlossarySync when WebDAV settings were cleared", async () => {
    vi.mocked(readLocalGlossary).mockResolvedValue({
      glossaries: [sampleGlossary],
      terms: [sampleTerm],
    })
    vi.mocked(readSyncBase).mockResolvedValue(null)
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }))

    const planned = await planWebDavGlossarySync(settings)
    expect(planned.status).toBe("ready")
    if (planned.status !== "ready") return

    vi.mocked(getWebDavSettings).mockResolvedValue(null)
    const committed = await commitWebDavGlossarySync(settings, planned.plan)
    expect(committed).toEqual({ status: "retry", reason: "account-changed" })
    expect(applyMergedGlossary).not.toHaveBeenCalled()
  })

  it("plans and commits first upload with real webdav-store and returns undoId", async () => {
    vi.mocked(readLocalGlossary).mockResolvedValue({
      glossaries: [sampleGlossary],
      terms: [sampleTerm],
    })
    vi.mocked(readSyncBase).mockResolvedValue(null)
    vi.mocked(applyMergedGlossary).mockResolvedValue({
      added: 0,
      updated: 0,
      removed: 0,
      undoId: "undo-123",
    })
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 404 })) // plan GET
      .mockResolvedValueOnce(new Response("", { status: 404 })) // commit HEAD
      .mockResolvedValueOnce(new Response("", { status: 201, headers: { ETag: '"g-v1"' } })) // commit PUT

    const planned = await planWebDavGlossarySync(settings)
    expect(planned.status).toBe("ready")
    if (planned.status !== "ready") return

    const committed = await commitWebDavGlossarySync(settings, planned.plan)
    expect(committed).toMatchObject({
      status: "applied",
      undoId: "undo-123",
    })
    expect(applyMergedGlossary).toHaveBeenCalledWith(
      expect.objectContaining({
        email: endpointKey,
        baseId: GLOSSARY_WEBDAV_SYNC_BASE_ID,
      }),
    )
  })

  it("returns retry without issuing PUT when local glossary changed before commit", async () => {
    vi.mocked(readLocalGlossary)
      .mockResolvedValueOnce({ glossaries: [sampleGlossary], terms: [sampleTerm] })
      .mockResolvedValueOnce({
        glossaries: [sampleGlossary],
        terms: [
          {
            ...sampleTerm,
            target: "大型语言模型",
            updatedAt: new Date("2026-01-02T00:00:00.000Z"),
          },
        ],
      })
    vi.mocked(readSyncBase).mockResolvedValue(null)
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }))

    const planned = await planWebDavGlossarySync(settings)
    expect(planned.status).toBe("ready")
    if (planned.status !== "ready") return

    fetchMock.mockClear()
    const committed = await commitWebDavGlossarySync(settings, planned.plan)
    expect(committed).toEqual({ status: "retry", reason: "changed-locally" })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(applyMergedGlossary).not.toHaveBeenCalled()
  })

  it("advances sync baseline when identical term is independently added on both sides", async () => {
    // Baseline has the glossary but NOT sampleTerm; both local and remote independently added sampleTerm.
    vi.mocked(readLocalGlossary).mockResolvedValue({
      glossaries: [sampleGlossary],
      terms: [sampleTerm],
    })
    vi.mocked(readSyncBase).mockResolvedValue({
      email: endpointKey,
      snapshot: { glossaries: [sampleGlossary], terms: [] },
    })
    const remoteDoc = formatGlossaryDocument({
      glossaries: [sampleGlossary],
      terms: [sampleTerm],
    })
    fetchMock.mockResolvedValueOnce(
      new Response(Buffer.from(remoteDoc, "utf8"), { status: 200, headers: { ETag: '"g-v2"' } }),
    )

    const planned = await planWebDavGlossarySync(settings)
    // Must NOT return no-change, because baseline still lacks sampleTerm.
    expect(planned).toEqual({
      status: "ready",
      plan: expect.objectContaining({
        prompts: [],
        merge: expect.objectContaining({
          terms: [sampleTerm],
        }),
      }),
    })
  })

  it("serializes post-upload glossary commit against concurrent endpoint disconnect via endpoint lock", async () => {
    vi.mocked(readLocalGlossary).mockResolvedValue({
      glossaries: [sampleGlossary],
      terms: [sampleTerm],
    })
    vi.mocked(readSyncBase).mockResolvedValue(null)
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(new Response("", { status: 201, headers: { ETag: '"g-v1"' } }))

    const events: string[] = []
    let releaseApply!: () => void
    const applyGate = new Promise<void>((resolve) => {
      releaseApply = resolve
    })
    vi.mocked(applyMergedGlossary).mockImplementationOnce(async () => {
      events.push("apply-start")
      await applyGate
      events.push("apply-end")
      return { added: 0, updated: 0, removed: 0, undoId: "u-1" }
    })

    const planned = await planWebDavGlossarySync(settings)
    expect(planned.status).toBe("ready")
    if (planned.status !== "ready") return

    const { withWebDavEndpointLock } = await import("@/utils/webdav/settings")
    const commitPromise = commitWebDavGlossarySync(settings, planned.plan)

    await vi.waitFor(() => {
      expect(events).toContain("apply-start")
    })

    const disconnectPromise = withWebDavEndpointLock(async () => {
      events.push("disconnect-ran")
    })

    releaseApply()
    await Promise.all([commitPromise, disconnectPromise])

    expect(events).toEqual(["apply-start", "apply-end", "disconnect-ran"])
  })
})
