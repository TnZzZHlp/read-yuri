import type { WebDavSettings, WebDavSyncStatus } from "@/utils/webdav/settings"
import { browser, storage } from "#imports"
import { commitWebDavGlossarySync, planWebDavGlossarySync } from "@/utils/glossary/sync/sync"
import { createLogger } from "@/utils/logging/logger"
import { WEBDAV_AUTO_SYNC_ALARM, WEBDAV_SETTINGS_STORAGE_KEY } from "@/utils/webdav/constants"
import {
  getWebDavEndpointKey,
  getWebDavSettings,
  isWebDavConfigured,
  updateWebDavSyncStatus,
  webDavSettingsSchema,
} from "@/utils/webdav/settings"
import { syncWebDavConfig } from "@/utils/webdav/sync"

const log = createLogger("background/webdav-sync")

export async function syncWebDavAutoSyncAlarm(settings: WebDavSettings | null): Promise<void> {
  if (!settings || !settings.autoSyncEnabled || !isWebDavConfigured(settings)) {
    await browser.alarms.clear(WEBDAV_AUTO_SYNC_ALARM)
    return
  }

  const intervalMinutes = Math.max(1, settings.autoSyncIntervalMinutes)
  const existingAlarm = await browser.alarms.get(WEBDAV_AUTO_SYNC_ALARM)
  if (existingAlarm?.periodInMinutes === intervalMinutes) {
    return
  }

  await browser.alarms.clear(WEBDAV_AUTO_SYNC_ALARM)
  await browser.alarms.create(WEBDAV_AUTO_SYNC_ALARM, {
    delayInMinutes: intervalMinutes,
    periodInMinutes: intervalMinutes,
  })
  log.debug("WebDAV auto-sync alarm scheduled", { intervalMinutes })
}

export async function performAutoWebDavSync(): Promise<void> {
  const settings = await getWebDavSettings()
  if (!settings || !settings.autoSyncEnabled || !isWebDavConfigured(settings)) {
    return
  }

  const endpointKey = getWebDavEndpointKey(settings)
  // Tri-state: true = definitely pending, false = definitely clear, undefined = unknown (preserve prior flag).
  let configPending: boolean | undefined
  let glossaryPending: boolean | undefined
  let lastError: string | undefined
  let lastSyncAction: "uploaded" | "downloaded" | "same-changes" | "no-change" | undefined
  let incomplete = false

  const configResult = await syncWebDavConfig(settings, { requireStrongValidator: true })
  if (configResult.status === "unresolved") {
    configPending = true
    log.info("WebDAV auto-sync paused config sync due to conflicts")
  } else if (configResult.status === "error") {
    lastError = configResult.error.message
    log.error("WebDAV auto-sync config step failed", { error: configResult.error })
  } else if (configResult.status === "retry") {
    incomplete = true
    log.info("WebDAV auto-sync config step needs retry", { reason: configResult.reason })
  } else if (configResult.status === "success") {
    configPending = false
    lastSyncAction = configResult.action
  } else if (configResult.status === "busy") {
    log.debug("WebDAV auto-sync skipped: config sync busy")
    return
  }

  try {
    const planned = await planWebDavGlossarySync(settings, { expectedEndpointKey: endpointKey })
    if (planned.status === "no-change") {
      glossaryPending = false
    } else if (planned.status === "ready") {
      if (planned.plan.prompts.length > 0) {
        glossaryPending = true
        log.info("WebDAV auto-sync paused glossary sync: requires user review")
      } else {
        const committed = await commitWebDavGlossarySync(settings, planned.plan, undefined, {
          requireStrongValidator: true,
        })
        if (committed.status === "applied") {
          glossaryPending = false
        } else if (committed.status === "blocked") {
          incomplete = true
          log.debug("WebDAV auto-sync glossary commit skipped: busy")
        } else if (committed.status === "retry") {
          incomplete = true
          log.info("WebDAV auto-sync glossary commit needs retry", { reason: committed.reason })
        }
      }
    } else if (planned.status === "blocked") {
      if (planned.reason === "busy") {
        incomplete = true
      } else {
        lastError = lastError ?? `Glossary sync blocked: ${planned.reason}`
      }
      log.warn("WebDAV auto-sync glossary blocked", { reason: planned.reason })
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    lastError = lastError ?? message
    log.error("WebDAV auto-sync glossary step failed", { error })
  }

  const pendingPatch: Partial<WebDavSyncStatus> = {
    ...(configPending !== undefined && { hasPendingConfigConflict: configPending }),
    ...(glossaryPending !== undefined && { hasPendingGlossaryPrompt: glossaryPending }),
  }

  const now = Date.now()
  if (configPending === true || glossaryPending === true) {
    await updateWebDavSyncStatus(
      {
        lastSyncResult: "conflict",
        ...pendingPatch,
        ...(lastSyncAction && { lastSyncAction }),
        ...(lastError && { lastError }),
      },
      { expectedEndpointKey: endpointKey },
    )
    return
  }

  if (lastError) {
    await updateWebDavSyncStatus(
      {
        lastSyncResult: "error",
        lastError,
        ...pendingPatch,
      },
      { expectedEndpointKey: endpointKey },
    )
    return
  }

  if (incomplete) {
    await updateWebDavSyncStatus(
      {
        lastSyncResult: "partial",
        ...(lastSyncAction && { lastSyncAction }),
        ...pendingPatch,
      },
      { expectedEndpointKey: endpointKey },
    )
    return
  }

  await updateWebDavSyncStatus(
    {
      lastSyncAt: now,
      lastSyncResult: "success",
      ...(lastSyncAction && { lastSyncAction }),
      lastError: undefined,
      hasPendingConfigConflict: false,
      hasPendingGlossaryPrompt: false,
    },
    { expectedEndpointKey: endpointKey },
  )
}

export function setupWebDavAutoSync(): void {
  void getWebDavSettings()
    .then((settings) => syncWebDavAutoSyncAlarm(settings))
    .catch((error) => {
      log.error("Failed to initialize WebDAV auto-sync alarm", { error })
    })

  storage.watch<unknown>(`local:${WEBDAV_SETTINGS_STORAGE_KEY}`, (newValue) => {
    const parsed = webDavSettingsSchema.safeParse(newValue)
    void syncWebDavAutoSyncAlarm(parsed.success ? parsed.data : null).catch((error) => {
      log.error("Failed to update WebDAV auto-sync alarm after settings change", { error })
    })
  })

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === WEBDAV_AUTO_SYNC_ALARM) {
      void performAutoWebDavSync().catch((error) => {
        log.error("Unhandled error during WebDAV auto-sync", { error })
      })
    }
  })
}
