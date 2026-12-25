import type { WebDavSettings } from "@/utils/webdav/settings"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { commitWebDavGlossarySync, planWebDavGlossarySync } from "@/utils/glossary/sync/sync"
import { WEBDAV_AUTO_SYNC_ALARM } from "@/utils/webdav/constants"
import {
  getWebDavEndpointKey,
  getWebDavSettings,
  updateWebDavSyncStatus,
} from "@/utils/webdav/settings"
import { syncWebDavConfig } from "@/utils/webdav/sync"
import { performAutoWebDavSync, syncWebDavAutoSyncAlarm } from "../webdav-sync"

vi.mock("@/utils/webdav/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/webdav/settings")>()),
  getWebDavSettings: vi.fn<(...args: any[]) => any>(),
  updateWebDavSyncStatus: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/webdav/sync", () => ({
  syncWebDavConfig: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/glossary/sync/sync", () => ({
  planWebDavGlossarySync: vi.fn<(...args: any[]) => any>(),
  commitWebDavGlossarySync: vi.fn<(...args: any[]) => any>(),
}))

const enabledSettings: WebDavSettings = {
  url: "https://dav.example.com/dav/",
  username: "alice",
  password: "secret",
  remotePath: "/read-yuri",
  allowInsecureHttp: false,
  autoSyncEnabled: true,
  autoSyncIntervalMinutes: 30,
}

const endpointKey = getWebDavEndpointKey(enabledSettings)

describe("background webdav auto-sync", () => {
  beforeEach(() => {
    fakeBrowser.reset()
    vi.clearAllMocks()
    vi.mocked(updateWebDavSyncStatus).mockResolvedValue({})
  })

  it("creates periodic alarm when enabled and clears when disabled", async () => {
    await syncWebDavAutoSyncAlarm(enabledSettings)
    const created = await fakeBrowser.alarms.get(WEBDAV_AUTO_SYNC_ALARM)
    expect(created).toMatchObject({
      name: WEBDAV_AUTO_SYNC_ALARM,
      periodInMinutes: 30,
    })

    await syncWebDavAutoSyncAlarm({ ...enabledSettings, autoSyncEnabled: false })
    const cleared = await fakeBrowser.alarms.get(WEBDAV_AUTO_SYNC_ALARM)
    expect(cleared).toBeUndefined()
  })

  it("keeps existing alarm untouched when interval matches", async () => {
    await fakeBrowser.alarms.create(WEBDAV_AUTO_SYNC_ALARM, {
      delayInMinutes: 30,
      periodInMinutes: 30,
    })
    const createSpy = vi.spyOn(fakeBrowser.alarms, "create")
    const clearSpy = vi.spyOn(fakeBrowser.alarms, "clear")

    await syncWebDavAutoSyncAlarm(enabledSettings)
    expect(createSpy).not.toHaveBeenCalled()
    expect(clearSpy).not.toHaveBeenCalled()
  })

  it("silently syncs config and glossary when no conflicts or prompts exist", async () => {
    vi.mocked(getWebDavSettings).mockResolvedValue(enabledSettings)
    vi.mocked(syncWebDavConfig).mockResolvedValue({
      status: "success",
      action: "uploaded",
      endpointKey,
    })
    vi.mocked(planWebDavGlossarySync).mockResolvedValue({
      status: "ready",
      plan: {
        email: endpointKey,
        fingerprint: "fp",
        remote: null,
        webDavRemote: null,
        merge: {
          glossaries: [],
          terms: [],
          conflicts: [],
          stats: {
            glossaries: { incoming: 0, outgoing: 0, removed: 0, unchanged: 0 },
            terms: { incoming: 0, outgoing: 0, removed: 0, unchanged: 0 },
            localRowsRemoved: 0,
            localRowsTotal: 0,
          },
        },
        prompts: [],
      },
    })
    vi.mocked(commitWebDavGlossarySync).mockResolvedValue({
      status: "applied",
      merge: {} as any,
      counts: { added: 0, updated: 0, removed: 0 },
    })

    await performAutoWebDavSync()

    expect(commitWebDavGlossarySync).toHaveBeenCalledTimes(1)
    expect(updateWebDavSyncStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        lastSyncResult: "success",
        lastSyncAction: "uploaded",
        hasPendingConfigConflict: false,
        hasPendingGlossaryPrompt: false,
      }),
      { expectedEndpointKey: endpointKey },
    )
  })

  it("records partial status and does not advance lastSyncAt when glossary commit returns retry or busy", async () => {
    vi.mocked(getWebDavSettings).mockResolvedValue(enabledSettings)
    vi.mocked(syncWebDavConfig).mockResolvedValue({
      status: "success",
      action: "no-change",
      endpointKey,
    })
    vi.mocked(planWebDavGlossarySync).mockResolvedValue({
      status: "ready",
      plan: {
        email: endpointKey,
        fingerprint: "fp",
        remote: null,
        webDavRemote: null,
        merge: {} as any,
        prompts: [],
      },
    })
    vi.mocked(commitWebDavGlossarySync).mockResolvedValue({
      status: "retry",
      reason: "changed-underneath",
    })

    await performAutoWebDavSync()

    expect(updateWebDavSyncStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        lastSyncResult: "partial",
      }),
      { expectedEndpointKey: endpointKey },
    )
    expect(updateWebDavSyncStatus).not.toHaveBeenCalledWith(
      expect.objectContaining({ lastSyncResult: "success" }),
      expect.anything(),
    )
  })

  it("pauses and records conflict status when config has conflicts or glossary needs review", async () => {
    vi.mocked(getWebDavSettings).mockResolvedValue(enabledSettings)
    vi.mocked(syncWebDavConfig).mockResolvedValue({
      status: "unresolved",
      endpointKey,
      data: { base: {} as any, local: {} as any, remote: {} as any },
      context: {
        endpointKey,
        localFingerprint: "fp",
        remoteVersion: null,
        isFirstSync: true,
      },
    })
    vi.mocked(planWebDavGlossarySync).mockResolvedValue({
      status: "ready",
      plan: {
        email: endpointKey,
        fingerprint: "fp",
        remote: null,
        webDavRemote: null,
        merge: {} as any,
        prompts: [{ kind: "destructive", removing: 100, total: 120 }],
      },
    })

    await performAutoWebDavSync()

    expect(commitWebDavGlossarySync).not.toHaveBeenCalled()
    expect(updateWebDavSyncStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        lastSyncResult: "conflict",
        hasPendingConfigConflict: true,
        hasPendingGlossaryPrompt: true,
      }),
      { expectedEndpointKey: endpointKey },
    )
  })

  it("preserves previously recorded pending conflict flags when a later auto-sync encounters an error", async () => {
    vi.mocked(getWebDavSettings).mockResolvedValue(enabledSettings)
    vi.mocked(syncWebDavConfig).mockResolvedValue({
      status: "error",
      error: new Error("network down"),
    })
    vi.mocked(planWebDavGlossarySync).mockRejectedValue(new Error("network down"))

    await performAutoWebDavSync()

    const patch = vi.mocked(updateWebDavSyncStatus).mock.calls[0]?.[0]
    expect(patch?.lastSyncResult).toBe("error")
    expect(patch).not.toHaveProperty("hasPendingConfigConflict")
    expect(patch).not.toHaveProperty("hasPendingGlossaryPrompt")
  })
})
