import type { WebDavSettings } from "../settings"
import type { RemoteWebDavConfigResult, WebDavLastSyncedConfigValueAndMeta } from "../storage"
import type { ConfigMeta, ConfigValueAndMeta } from "@/types/config/meta"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { addBackup } from "@/utils/backup/storage"
import { ConfigVersionTooNewError } from "@/utils/config/errors"
import { getLocalConfigAndMeta, setLocalConfig } from "@/utils/config/storage"
import { buildFreshDefaultConfig, CONFIG_SCHEMA_VERSION } from "@/utils/constants/config"
import { getWebDavEndpointKey, getWebDavSettings, updateWebDavSyncStatus } from "../settings"
import {
  getRemoteWebDavConfigAndMeta,
  getWebDavLastSyncedConfigAndMeta,
  setRemoteWebDavConfigAndMeta,
  setWebDavLastSyncedConfigAndMeta,
} from "../storage"
import {
  configFingerprint,
  syncMergedWebDavConfig,
  syncWebDavConfig,
  WebDavEndpointChangedError,
  WebDavSyncStaleError,
} from "../sync"

vi.mock("@/utils/config/storage", () => ({
  backUpStoredConfigIfRepaired: vi.fn<(...args: any[]) => any>(),
  getLocalConfigAndMeta: vi.fn<(...args: any[]) => any>(),
  setLocalConfig: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/backup/storage", () => ({
  addBackup: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("../storage", () => ({
  getRemoteWebDavConfigAndMeta: vi.fn<(...args: any[]) => any>(),
  setRemoteWebDavConfigAndMeta: vi.fn<(...args: any[]) => any>(),
  getWebDavLastSyncedConfigAndMeta: vi.fn<(...args: any[]) => any>(),
  setWebDavLastSyncedConfigAndMeta: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("../settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../settings")>()),
  getWebDavSettings: vi.fn<(...args: any[]) => any>(),
  updateWebDavSyncStatus: vi.fn<(...args: any[]) => any>(),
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

function createConfigValueAndMeta(
  overrides: Partial<ReturnType<typeof buildFreshDefaultConfig>> = {},
  meta: Partial<ConfigMeta> = {},
): ConfigValueAndMeta {
  return {
    value: {
      ...buildFreshDefaultConfig(),
      ...overrides,
    },
    meta: {
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 1000,
      ...meta,
    },
  }
}

function createRemoteResult(
  overrides: Partial<ReturnType<typeof buildFreshDefaultConfig>> = {},
  meta: Partial<ConfigMeta> = {},
  etag = '"v1"',
): RemoteWebDavConfigResult {
  const configValueAndMeta = createConfigValueAndMeta(overrides, meta)
  return {
    configValueAndMeta,
    version: {
      etag,
      contentHash: configFingerprint(configValueAndMeta.value),
    },
  }
}

function createLastSynced(
  overrides: Partial<ReturnType<typeof buildFreshDefaultConfig>> = {},
  meta: Partial<WebDavLastSyncedConfigValueAndMeta["meta"]> = {},
): WebDavLastSyncedConfigValueAndMeta {
  return {
    value: {
      ...buildFreshDefaultConfig(),
      ...overrides,
    },
    meta: {
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 1000,
      localLastModifiedAt: 1000,
      remoteLastModifiedAt: 1000,
      lastSyncedAt: 1000,
      endpointKey,
      ...meta,
    },
  }
}

describe("syncWebDavConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getWebDavSettings).mockResolvedValue(settings)
    vi.mocked(updateWebDavSyncStatus).mockResolvedValue({})
    vi.mocked(addBackup).mockResolvedValue(undefined)
    vi.mocked(setRemoteWebDavConfigAndMeta).mockResolvedValue({
      ok: true,
      version: { etag: '"v2"', contentHash: "h2" },
    })
  })

  it("uploads local config conditionally on first sync when remote does not exist", async () => {
    const local = createConfigValueAndMeta({ theme: "dark" }, { lastModifiedAt: 2000 })
    vi.mocked(getWebDavLastSyncedConfigAndMeta).mockResolvedValue(null)
    vi.mocked(getRemoteWebDavConfigAndMeta).mockResolvedValue(null)
    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(local)

    const result = await syncWebDavConfig(settings)
    expect(result).toEqual({ status: "success", action: "uploaded", endpointKey })
    expect(setRemoteWebDavConfigAndMeta).toHaveBeenCalledWith(settings, local, null, {})
  })

  it("requires user resolution on first sync when local and remote configs differ (never silently overwrites)", async () => {
    const local = createConfigValueAndMeta({ theme: "light" }, { lastModifiedAt: 1000 })
    const remote = createRemoteResult({ theme: "dark" }, { lastModifiedAt: 2000 })

    vi.mocked(getWebDavLastSyncedConfigAndMeta).mockResolvedValue(null)
    vi.mocked(getRemoteWebDavConfigAndMeta).mockResolvedValue(remote)
    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(local)

    const result = await syncWebDavConfig(settings)
    expect(result).toEqual({
      status: "unresolved",
      endpointKey,
      data: {
        base: local.value,
        local: local.value,
        remote: remote.configValueAndMeta.value,
      },
      context: {
        endpointKey,
        localFingerprint: configFingerprint(local.value),
        remoteVersion: remote.version,
        isFirstSync: true,
      },
    })
    expect(setLocalConfig).not.toHaveBeenCalled()
  })

  it("detects remote changes by content even when remote timestamp is older or equal (restored backup / clock skew)", async () => {
    const base = createLastSynced({ theme: "system" }, { lastModifiedAt: 5000 })
    const local = createConfigValueAndMeta({ theme: "system" }, { lastModifiedAt: 5000 })
    const remote = createRemoteResult({ theme: "dark" }, { lastModifiedAt: 1000 })

    vi.mocked(getWebDavLastSyncedConfigAndMeta).mockResolvedValue(base)
    vi.mocked(getRemoteWebDavConfigAndMeta).mockResolvedValue(remote)
    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(local)

    const result = await syncWebDavConfig(settings)
    expect(result).toEqual({ status: "success", action: "downloaded", endpointKey })
    expect(addBackup).toHaveBeenCalledTimes(1)
    expect(setLocalConfig).toHaveBeenCalledWith(remote.configValueAndMeta.value, {
      ownWrite: true,
      repairsKept: true,
    })
  })

  it("returns retry when conditional upload fails with changed-underneath", async () => {
    const base = createLastSynced({ theme: "system" })
    const local = createConfigValueAndMeta({ theme: "dark" }, { lastModifiedAt: 2000 })
    const remote = createRemoteResult({ theme: "system" }, { lastModifiedAt: 1000 })

    vi.mocked(getWebDavLastSyncedConfigAndMeta).mockResolvedValue(base)
    vi.mocked(getRemoteWebDavConfigAndMeta).mockResolvedValue(remote)
    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(local)
    vi.mocked(setRemoteWebDavConfigAndMeta).mockResolvedValue({
      ok: false,
      reason: "changed-underneath",
    })

    const result = await syncWebDavConfig(settings)
    expect(result).toEqual({ status: "retry", reason: "changed-underneath" })
    expect(setWebDavLastSyncedConfigAndMeta).not.toHaveBeenCalled()
  })

  it("surfaces ConfigVersionTooNewError as sync error", async () => {
    vi.mocked(getWebDavLastSyncedConfigAndMeta).mockResolvedValue(null)
    vi.mocked(getRemoteWebDavConfigAndMeta).mockRejectedValue(
      new ConfigVersionTooNewError("Config version too new"),
    )

    const result = await syncWebDavConfig(settings)
    expect(result).toEqual({
      status: "error",
      error: expect.any(ConfigVersionTooNewError),
    })
  })

  it("rejects syncMergedWebDavConfig when WebDAV settings were cleared while dialog was open", async () => {
    vi.mocked(getWebDavSettings).mockResolvedValue(null)
    const local = createConfigValueAndMeta({ theme: "light" })

    await expect(
      syncMergedWebDavConfig(buildFreshDefaultConfig(), {
        endpointKey,
        localFingerprint: configFingerprint(local.value),
        remoteVersion: { etag: '"v1"', contentHash: "h1" },
        isFirstSync: false,
      }),
    ).rejects.toBeInstanceOf(WebDavEndpointChangedError)
    expect(setRemoteWebDavConfigAndMeta).not.toHaveBeenCalled()
    expect(setLocalConfig).not.toHaveBeenCalled()
  })

  it("rejects syncMergedWebDavConfig without mutating local when local or remote changed during review", async () => {
    const initialLocal = createConfigValueAndMeta({ theme: "light" })
    const editedLocal = createConfigValueAndMeta({ theme: "dark" })
    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(editedLocal)

    await expect(
      syncMergedWebDavConfig(buildFreshDefaultConfig(), {
        endpointKey,
        localFingerprint: configFingerprint(initialLocal.value),
        remoteVersion: { etag: '"v1"', contentHash: "h1" },
        isFirstSync: false,
      }),
    ).rejects.toBeInstanceOf(WebDavSyncStaleError)
    expect(setRemoteWebDavConfigAndMeta).not.toHaveBeenCalled()

    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(initialLocal)
    vi.mocked(setRemoteWebDavConfigAndMeta).mockResolvedValue({
      ok: false,
      reason: "changed-underneath",
    })

    await expect(
      syncMergedWebDavConfig(buildFreshDefaultConfig(), {
        endpointKey,
        localFingerprint: configFingerprint(initialLocal.value),
        remoteVersion: { etag: '"v1"', contentHash: "h1" },
        isFirstSync: false,
      }),
    ).rejects.toBeInstanceOf(WebDavSyncStaleError)
    expect(setLocalConfig).not.toHaveBeenCalled()
  })

  it("uploads conditionally FIRST and then backs up and writes local config on merged confirmation", async () => {
    const initialLocal = createConfigValueAndMeta({ theme: "light" })
    const merged = { ...buildFreshDefaultConfig(), theme: "dark" as const }
    const callOrder: string[] = []

    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(initialLocal)
    vi.mocked(setRemoteWebDavConfigAndMeta).mockImplementation(async () => {
      callOrder.push("upload")
      return { ok: true, version: { etag: '"v2"', contentHash: "h2" } }
    })
    vi.mocked(setLocalConfig).mockImplementation(async () => {
      callOrder.push("setLocal")
    })

    await syncMergedWebDavConfig(merged, {
      endpointKey,
      localFingerprint: configFingerprint(initialLocal.value),
      remoteVersion: { etag: '"v1"', contentHash: "h1" },
      isFirstSync: false,
    })

    expect(callOrder).toEqual(["upload", "setLocal"])
    expect(addBackup).toHaveBeenCalledTimes(1)
  })

  it("preserves newer local edit made while merged PUT was in flight", async () => {
    const initialLocal = createConfigValueAndMeta({ theme: "light" })
    const newerLocal = createConfigValueAndMeta({ theme: "system" })
    const merged = { ...buildFreshDefaultConfig(), theme: "dark" as const }

    vi.mocked(getLocalConfigAndMeta)
      .mockResolvedValueOnce(initialLocal)
      .mockResolvedValueOnce(newerLocal)

    await expect(
      syncMergedWebDavConfig(merged, {
        endpointKey,
        localFingerprint: configFingerprint(initialLocal.value),
        remoteVersion: { etag: '"v1"', contentHash: "h1" },
        isFirstSync: false,
      }),
    ).rejects.toBeInstanceOf(WebDavSyncStaleError)

    expect(setLocalConfig).not.toHaveBeenCalled()
    expect(setWebDavLastSyncedConfigAndMeta).not.toHaveBeenCalled()
  })

  it("aborts merged local write and baseline creation if WebDAV settings are cleared during backup", async () => {
    const initialLocal = createConfigValueAndMeta({ theme: "light" })
    const merged = { ...buildFreshDefaultConfig(), theme: "dark" as const }

    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(initialLocal)
    vi.mocked(addBackup).mockImplementationOnce(async () => {
      vi.mocked(getWebDavSettings).mockResolvedValue(null)
    })

    await expect(
      syncMergedWebDavConfig(merged, {
        endpointKey,
        localFingerprint: configFingerprint(initialLocal.value),
        remoteVersion: { etag: '"v1"', contentHash: "h1" },
        isFirstSync: false,
      }),
    ).rejects.toBeInstanceOf(WebDavEndpointChangedError)

    expect(setLocalConfig).not.toHaveBeenCalled()
    expect(setWebDavLastSyncedConfigAndMeta).not.toHaveBeenCalled()
  })

  it("serializes final endpoint check, local read, local write, and baseline persistence via endpoint lock", async () => {
    const initialLocal = createConfigValueAndMeta({ theme: "light" })
    const merged = { ...buildFreshDefaultConfig(), theme: "dark" as const }
    const events: string[] = []
    let releaseFinalRead!: () => void
    const finalReadGate = new Promise<void>((resolve) => {
      releaseFinalRead = resolve
    })

    vi.mocked(getLocalConfigAndMeta)
      .mockResolvedValueOnce(initialLocal) // before upload
      .mockResolvedValueOnce(initialLocal) // after upload
      .mockImplementationOnce(async () => {
        events.push("final-read-start")
        await finalReadGate
        events.push("final-read-end")
        return initialLocal
      })
    vi.mocked(setLocalConfig).mockImplementationOnce(async () => {
      events.push("set-local")
    })
    vi.mocked(setWebDavLastSyncedConfigAndMeta).mockImplementationOnce(async () => {
      events.push("set-baseline")
    })

    const { withWebDavEndpointLock } = await import("../settings")

    const syncPromise = syncMergedWebDavConfig(merged, {
      endpointKey,
      localFingerprint: configFingerprint(initialLocal.value),
      remoteVersion: { etag: '"v1"', contentHash: "h1" },
      isFirstSync: false,
    })

    // Wait until the sync holds the endpoint lock inside the final read.
    await vi.waitFor(() => {
      expect(events).toContain("final-read-start")
    })

    // A concurrent disconnect/settings mutation waiting on the same lock cannot interleave.
    const disconnectPromise = withWebDavEndpointLock(async () => {
      events.push("disconnect-ran")
    })

    releaseFinalRead()
    await Promise.all([syncPromise, disconnectPromise])

    expect(events).toEqual([
      "final-read-start",
      "final-read-end",
      "set-local",
      "set-baseline",
      "disconnect-ran",
    ])
  })

  it("serializes upload baseline persistence against concurrent disconnect via endpoint lock", async () => {
    const local = createConfigValueAndMeta({ theme: "dark" }, { lastModifiedAt: 2000 })
    vi.mocked(getWebDavLastSyncedConfigAndMeta).mockResolvedValue(null)
    vi.mocked(getRemoteWebDavConfigAndMeta).mockResolvedValue(null)
    vi.mocked(getLocalConfigAndMeta).mockResolvedValue(local)

    const events: string[] = []
    let releaseBaseline!: () => void
    const baselineGate = new Promise<void>((resolve) => {
      releaseBaseline = resolve
    })
    vi.mocked(setWebDavLastSyncedConfigAndMeta).mockImplementationOnce(async () => {
      events.push("baseline-start")
      await baselineGate
      events.push("baseline-end")
    })

    const { withWebDavEndpointLock } = await import("../settings")
    const syncPromise = syncWebDavConfig(settings)

    await vi.waitFor(() => {
      expect(events).toContain("baseline-start")
    })

    const disconnectPromise = withWebDavEndpointLock(async () => {
      events.push("disconnect-ran")
    })

    releaseBaseline()
    await Promise.all([syncPromise, disconnectPromise])

    expect(events).toEqual(["baseline-start", "baseline-end", "disconnect-ran"])
  })
})
