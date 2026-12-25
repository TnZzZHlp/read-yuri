import type { UnresolvedConfigs } from "../atoms/google-drive-sync"
import type { SyncAction } from "../google-drive/sync"
import type { WebDavRemoteVersion } from "./client"
import type { WebDavSettings } from "./settings"
import type { WebDavLastSyncedConfigMeta } from "./storage"
import type { Config } from "@/types/config/config"
import type { ConfigMeta } from "@/types/config/meta"
import { dequal } from "dequal"
import { sha256 } from "js-sha256"
import { configSchema } from "@/types/config/config"
import { addBackup } from "@/utils/backup/storage"
import { EXTENSION_VERSION } from "@/utils/constants/app"
import { createLogger } from "@/utils/logging/logger"
import {
  backUpStoredConfigIfRepaired,
  getLocalConfigAndMeta,
  setLocalConfig,
} from "../config/storage"
import { withConfigSyncLock } from "../config/sync-lock"
import { CONFIG_SCHEMA_VERSION } from "../constants/config"
import { WebDavError } from "./client"
import {
  getWebDavEndpointKey,
  getWebDavSettings,
  isWebDavConfigured,
  updateWebDavSyncStatus,
  withWebDavEndpointLock,
} from "./settings"
import {
  getRemoteWebDavConfigAndMeta,
  getWebDavLastSyncedConfigAndMeta,
  setRemoteWebDavConfigAndMeta,
  setWebDavLastSyncedConfigAndMeta,
} from "./storage"

const log = createLogger("webdav/sync")

export function configFingerprint(config: Config): string {
  return sha256(JSON.stringify(config))
}

export class WebDavEndpointChangedError extends Error {
  readonly expectedEndpointKey: string
  readonly currentEndpointKey: string | null

  constructor(expectedEndpointKey: string, currentEndpointKey: string | null) {
    super(
      `WebDAV endpoint changed from ${expectedEndpointKey} to ${currentEndpointKey ?? "disconnected"} during sync`,
    )
    this.name = "WebDavEndpointChangedError"
    this.expectedEndpointKey = expectedEndpointKey
    this.currentEndpointKey = currentEndpointKey
  }
}

export class WebDavSyncStaleError extends Error {
  readonly reason: "local-changed" | "remote-changed"

  constructor(reason: "local-changed" | "remote-changed") {
    super(
      reason === "local-changed"
        ? "Local configuration changed while resolving conflicts"
        : "Remote configuration changed while resolving conflicts",
    )
    this.name = "WebDavSyncStaleError"
    this.reason = reason
  }
}

export interface WebDavUnresolvedContext {
  endpointKey: string
  localFingerprint: string
  remoteVersion: WebDavRemoteVersion | null
  isFirstSync: boolean
}

export type WebDavConfigSyncResult =
  | { status: "success"; action: SyncAction; endpointKey: string }
  | {
      status: "unresolved"
      data: UnresolvedConfigs
      endpointKey: string
      context: WebDavUnresolvedContext
    }
  | { status: "retry"; reason: "changed-underneath" | "changed-locally" }
  | { status: "busy" }
  | { status: "error"; error: Error }

function savedNow(lastModifiedAt: number): ConfigMeta {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    lastModifiedAt,
  }
}

async function assertActiveEndpoint(expectedEndpointKey: string): Promise<WebDavSettings> {
  const currentSettings = await getWebDavSettings()
  if (!currentSettings || !isWebDavConfigured(currentSettings)) {
    throw new WebDavEndpointChangedError(expectedEndpointKey, null)
  }
  const currentEndpointKey = getWebDavEndpointKey(currentSettings)
  if (currentEndpointKey !== expectedEndpointKey) {
    throw new WebDavEndpointChangedError(expectedEndpointKey, currentEndpointKey)
  }
  return currentSettings
}

async function saveBaselineIfEndpointActive(
  endpointKey: string,
  value: Config,
  meta: Partial<WebDavLastSyncedConfigMeta>,
): Promise<void> {
  await withWebDavEndpointLock(async () => {
    await assertActiveEndpoint(endpointKey)
    await setWebDavLastSyncedConfigAndMeta(value, meta)
  })
}

async function applyRemoteConfigSafely(
  remoteConfig: Config,
  remoteLastModifiedAt: number,
  expectedLocalFingerprint: string,
  expectedEndpointKey: string,
  now: number,
): Promise<{ ok: true } | { ok: false; reason: "changed-locally" }> {
  const beforeBackup = await getLocalConfigAndMeta()
  if (configFingerprint(beforeBackup.value) !== expectedLocalFingerprint) {
    return { ok: false, reason: "changed-locally" }
  }
  await addBackup(beforeBackup.value, EXTENSION_VERSION)
  await backUpStoredConfigIfRepaired("webdav")

  // Serialize the final endpoint check, local fingerprint check, local write, and
  // baseline persistence against endpoint disconnects/switches.
  return withWebDavEndpointLock(async () => {
    await assertActiveEndpoint(expectedEndpointKey)
    const beforeWrite = await getLocalConfigAndMeta()
    if (configFingerprint(beforeWrite.value) !== expectedLocalFingerprint) {
      return { ok: false, reason: "changed-locally" }
    }
    await setLocalConfig(remoteConfig, { ownWrite: true, repairsKept: true })
    await setWebDavLastSyncedConfigAndMeta(remoteConfig, {
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: remoteLastModifiedAt,
      localLastModifiedAt: now,
      remoteLastModifiedAt,
      endpointKey: expectedEndpointKey,
      lastSyncedAt: now,
    })
    return { ok: true }
  })
}

export async function syncMergedWebDavConfig(
  mergedConfig: Config,
  context: WebDavUnresolvedContext,
): Promise<void> {
  const locked = await withConfigSyncLock<void | "busy">(
    async () => {
      const currentSettings = await assertActiveEndpoint(context.endpointKey)

      const validatedConfigResult = configSchema.safeParse(mergedConfig)
      if (!validatedConfigResult.success) {
        log.error("Merged config is invalid, cannot sync merged config to WebDAV")
        throw new WebDavError("malformed-config", "Merged config is invalid for syncing")
      }

      const beforeUploadLocal = await getLocalConfigAndMeta()
      if (configFingerprint(beforeUploadLocal.value) !== context.localFingerprint) {
        throw new WebDavSyncStaleError("local-changed")
      }

      const validatedConfig = validatedConfigResult.data
      const now = Date.now()

      // Upload conditionally FIRST so a failed or racing PUT never mutates local config.
      const uploaded = await setRemoteWebDavConfigAndMeta(
        currentSettings,
        {
          value: validatedConfig,
          meta: savedNow(now),
        },
        context.remoteVersion,
      )
      if (!uploaded.ok) {
        throw new WebDavSyncStaleError("remote-changed")
      }

      // Re-verify endpoint and local fingerprint AFTER the slow network PUT so any
      // edit or disconnect made while uploading is preserved rather than overwritten.
      await assertActiveEndpoint(context.endpointKey)
      const afterUploadLocal = await getLocalConfigAndMeta()
      if (configFingerprint(afterUploadLocal.value) !== context.localFingerprint) {
        throw new WebDavSyncStaleError("local-changed")
      }

      await addBackup(afterUploadLocal.value, EXTENSION_VERSION)
      await backUpStoredConfigIfRepaired("webdav")

      // Serialize the final endpoint check, local fingerprint check, local write, and
      // baseline persistence against concurrent endpoint disconnects/switches.
      await withWebDavEndpointLock(async () => {
        await assertActiveEndpoint(context.endpointKey)
        const finalCheckLocal = await getLocalConfigAndMeta()
        if (configFingerprint(finalCheckLocal.value) !== context.localFingerprint) {
          throw new WebDavSyncStaleError("local-changed")
        }

        await setLocalConfig(validatedConfig, { ownWrite: true, repairsKept: true })

        await setWebDavLastSyncedConfigAndMeta(validatedConfig, {
          schemaVersion: CONFIG_SCHEMA_VERSION,
          lastModifiedAt: now,
          localLastModifiedAt: now,
          remoteLastModifiedAt: now,
          endpointKey: context.endpointKey,
          lastSyncedAt: now,
        })
      })

      // Do not advance `lastSyncAt` here: glossary sync runs next and owns the combined timestamp.
      await updateWebDavSyncStatus(
        {
          lastSyncAction: "uploaded",
          lastError: undefined,
          hasPendingConfigConflict: false,
        },
        { expectedEndpointKey: context.endpointKey },
      )

      log.info("Synced merged config to WebDAV successfully")
    },
    () => "busy",
  )

  if (locked === "busy") {
    throw new WebDavError("busy", "Another WebDAV sync is already in progress")
  }
}

export async function syncWebDavConfig(
  settings: WebDavSettings,
  options: { requireStrongValidator?: boolean } = {},
): Promise<WebDavConfigSyncResult> {
  return withConfigSyncLock<WebDavConfigSyncResult>(
    async () => {
      const endpointKey = getWebDavEndpointKey(settings)
      try {
        const activeSettings = await assertActiveEndpoint(endpointKey)
        const lastSynced = await getWebDavLastSyncedConfigAndMeta()
        const remoteResult = await getRemoteWebDavConfigAndMeta(activeSettings)
        const local = await getLocalConfigAndMeta()
        const localFp = configFingerprint(local.value)
        const now = Date.now()

        // Confirm endpoint is still active after the remote GET before any write.
        await assertActiveEndpoint(endpointKey)

        const remote = remoteResult?.configValueAndMeta ?? null
        const remoteVersion = remoteResult?.version ?? null

        if (endpointKey !== lastSynced?.meta.endpointKey) {
          if (remote) {
            if (dequal(local.value, remote.value)) {
              await saveBaselineIfEndpointActive(endpointKey, local.value, {
                schemaVersion: CONFIG_SCHEMA_VERSION,
                lastModifiedAt: remote.meta.lastModifiedAt,
                localLastModifiedAt: local.meta.lastModifiedAt,
                remoteLastModifiedAt: remote.meta.lastModifiedAt,
                endpointKey,
                lastSyncedAt: now,
              })
              await updateWebDavSyncStatus(
                {
                  lastSyncAction: "no-change",
                  lastError: undefined,
                  hasPendingConfigConflict: false,
                },
                { expectedEndpointKey: endpointKey },
              )
              return { status: "success", action: "no-change", endpointKey }
            }

            // Never silently overwrite an existing local config on first sync or endpoint switch.
            log.info("First WebDAV sync found differing remote config; requiring user resolution")
            await updateWebDavSyncStatus(
              {
                lastSyncResult: "conflict",
                hasPendingConfigConflict: true,
              },
              { expectedEndpointKey: endpointKey },
            )
            return {
              status: "unresolved",
              endpointKey,
              data: {
                base: local.value,
                local: local.value,
                remote: remote.value,
              },
              context: {
                endpointKey,
                localFingerprint: localFp,
                remoteVersion,
                isFirstSync: true,
              },
            }
          }

          log.info("No remote WebDAV config found, uploading local config")
          const uploaded = await setRemoteWebDavConfigAndMeta(activeSettings, local, null, options)
          if (!uploaded.ok) {
            return { status: "retry", reason: "changed-underneath" }
          }
          await saveBaselineIfEndpointActive(endpointKey, local.value, {
            schemaVersion: CONFIG_SCHEMA_VERSION,
            lastModifiedAt: local.meta.lastModifiedAt,
            localLastModifiedAt: local.meta.lastModifiedAt,
            remoteLastModifiedAt: local.meta.lastModifiedAt,
            endpointKey,
            lastSyncedAt: now,
          })
          await updateWebDavSyncStatus(
            {
              lastSyncAction: "uploaded",
              lastError: undefined,
              hasPendingConfigConflict: false,
            },
            { expectedEndpointKey: endpointKey },
          )
          return { status: "success", action: "uploaded", endpointKey }
        }

        // If the remote file was removed on the server after a prior sync, re-upload local conditionally.
        if (!remote) {
          log.info("Remote WebDAV config missing after prior sync, uploading local config")
          const uploaded = await setRemoteWebDavConfigAndMeta(activeSettings, local, null, options)
          if (!uploaded.ok) {
            return { status: "retry", reason: "changed-underneath" }
          }
          await saveBaselineIfEndpointActive(endpointKey, local.value, {
            schemaVersion: CONFIG_SCHEMA_VERSION,
            lastModifiedAt: local.meta.lastModifiedAt,
            localLastModifiedAt: local.meta.lastModifiedAt,
            remoteLastModifiedAt: local.meta.lastModifiedAt,
            endpointKey,
            lastSyncedAt: now,
          })
          await updateWebDavSyncStatus(
            {
              lastSyncAction: "uploaded",
              lastError: undefined,
              hasPendingConfigConflict: false,
            },
            { expectedEndpointKey: endpointKey },
          )
          return { status: "success", action: "uploaded", endpointKey }
        }

        // Content-based change detection against the stored baseline: immune to clock skew,
        // same-millisecond edits, and restored older remote backups.
        const localChangedSinceSync = !dequal(local.value, lastSynced.value)
        const remoteChangedSinceSync = !dequal(remote.value, lastSynced.value)

        if (localChangedSinceSync && remoteChangedSinceSync) {
          log.info("Both local and remote WebDAV configs changed, checking for conflicts")
          if (dequal(local.value, remote.value)) {
            const syncedAt = Date.now()
            const uploaded = await setRemoteWebDavConfigAndMeta(
              activeSettings,
              {
                value: local.value,
                meta: savedNow(syncedAt),
              },
              remoteVersion,
              options,
            )
            if (!uploaded.ok) {
              return { status: "retry", reason: "changed-underneath" }
            }
            await saveBaselineIfEndpointActive(endpointKey, local.value, {
              schemaVersion: CONFIG_SCHEMA_VERSION,
              lastModifiedAt: syncedAt,
              localLastModifiedAt: local.meta.lastModifiedAt,
              remoteLastModifiedAt: syncedAt,
              endpointKey,
              lastSyncedAt: now,
            })
            await updateWebDavSyncStatus(
              {
                lastSyncAction: "same-changes",
                lastError: undefined,
                hasPendingConfigConflict: false,
              },
              { expectedEndpointKey: endpointKey },
            )
            return { status: "success", action: "same-changes", endpointKey }
          }

          await updateWebDavSyncStatus(
            {
              lastSyncResult: "conflict",
              hasPendingConfigConflict: true,
            },
            { expectedEndpointKey: endpointKey },
          )
          return {
            status: "unresolved",
            endpointKey,
            data: {
              base: lastSynced.value,
              local: local.value,
              remote: remote.value,
            },
            context: {
              endpointKey,
              localFingerprint: localFp,
              remoteVersion,
              isFirstSync: false,
            },
          }
        }

        if (localChangedSinceSync) {
          log.info("Local config changed, uploading to WebDAV")
          const uploaded = await setRemoteWebDavConfigAndMeta(
            activeSettings,
            local,
            remoteVersion,
            options,
          )
          if (!uploaded.ok) {
            return { status: "retry", reason: "changed-underneath" }
          }
          await saveBaselineIfEndpointActive(endpointKey, local.value, {
            schemaVersion: CONFIG_SCHEMA_VERSION,
            lastModifiedAt: local.meta.lastModifiedAt,
            localLastModifiedAt: local.meta.lastModifiedAt,
            remoteLastModifiedAt: local.meta.lastModifiedAt,
            endpointKey,
            lastSyncedAt: now,
          })
          await updateWebDavSyncStatus(
            {
              lastSyncAction: "uploaded",
              lastError: undefined,
              hasPendingConfigConflict: false,
            },
            { expectedEndpointKey: endpointKey },
          )
          return { status: "success", action: "uploaded", endpointKey }
        }

        if (remoteChangedSinceSync) {
          log.info("Remote WebDAV config changed, applying to local")
          const applied = await applyRemoteConfigSafely(
            remote.value,
            remote.meta.lastModifiedAt,
            localFp,
            endpointKey,
            now,
          )
          if (!applied.ok) {
            return { status: "retry", reason: "changed-locally" }
          }
          await updateWebDavSyncStatus(
            {
              lastSyncAction: "downloaded",
              lastError: undefined,
              hasPendingConfigConflict: false,
            },
            { expectedEndpointKey: endpointKey },
          )
          return { status: "success", action: "downloaded", endpointKey }
        }

        log.info("No changes detected for WebDAV config sync")
        await saveBaselineIfEndpointActive(endpointKey, lastSynced.value, {
          schemaVersion: CONFIG_SCHEMA_VERSION,
          lastModifiedAt: lastSynced.meta.lastModifiedAt,
          localLastModifiedAt: lastSynced.meta.localLastModifiedAt,
          remoteLastModifiedAt: lastSynced.meta.remoteLastModifiedAt,
          endpointKey,
          lastSyncedAt: now,
        })
        await updateWebDavSyncStatus(
          {
            lastSyncAction: "no-change",
            lastError: undefined,
            hasPendingConfigConflict: false,
          },
          { expectedEndpointKey: endpointKey },
        )
        return { status: "success", action: "no-change", endpointKey }
      } catch (error) {
        log.error("WebDAV config sync failed", { error })
        const err = error instanceof Error ? error : new Error(String(error))
        await updateWebDavSyncStatus(
          {
            lastSyncResult: "error",
            lastError: err.message,
          },
          { expectedEndpointKey: endpointKey },
        )
        return {
          status: "error",
          error: err,
        }
      }
    },
    () => ({ status: "busy" }),
  )
}
