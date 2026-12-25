import type { ConflictResolutions, GlossarySyncPlan } from "@/utils/glossary/sync/sync"
import type { WebDavSettings } from "@/utils/webdav/settings"
import { useRef, useState } from "react"
import { toastManager } from "@/components/ui/base-ui/toast"
import { GLOSSARY_WEBDAV_SYNC_BASE_ID } from "@/utils/db/dexie/tables/glossary-sync-snapshot"
import { restoreUndoSnapshot } from "@/utils/glossary/sync/local-store"
import { commitWebDavGlossarySync, planWebDavGlossarySync } from "@/utils/glossary/sync/sync"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import { getWebDavEndpointKey, updateWebDavSyncStatus } from "@/utils/webdav/settings"
import { useGlossaryInvalidation } from "../../../advanced/glossary/use-glossary"
import { formatWebDavErrorMessage } from "./error-message"

const log = createLogger("options/pages/preference/config/webdav-sync/use-webdav-glossary-sync")

const translate = i18n.t as (key: string, substitutions?: string[]) => string

function t(key: string, substitutions?: string[]) {
  return translate(`options.preference.config.googleDrive.glossary.${key}`, substitutions)
}

export function useWebDavGlossarySync() {
  const [pendingPlan, setPendingPlan] = useState<GlossarySyncPlan | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const pendingSettingsRef = useRef<WebDavSettings | null>(null)
  const invalidateGlossary = useGlossaryInvalidation()

  const commit = async (
    settings: WebDavSettings,
    plan: GlossarySyncPlan,
    resolutions: ConflictResolutions,
  ): Promise<boolean> => {
    const endpointKey = getWebDavEndpointKey(settings)
    const result = await commitWebDavGlossarySync(settings, plan, resolutions)

    if (result.status === "blocked") {
      await updateWebDavSyncStatus(
        { lastSyncResult: "partial" },
        { expectedEndpointKey: endpointKey },
      )
      toastManager.add({ type: "error", title: t("busy") })
      return false
    }
    if (result.status === "retry") {
      await updateWebDavSyncStatus(
        { lastSyncResult: "partial" },
        { expectedEndpointKey: endpointKey },
      )
      toastManager.add({
        type: "error",
        title:
          result.reason === "account-changed"
            ? i18n.t("options.preference.config.webdav.endpointChangedError")
            : t("retry"),
      })
      return false
    }

    await updateWebDavSyncStatus(
      {
        lastSyncAt: Date.now(),
        lastSyncResult: "success",
        lastError: undefined,
        hasPendingGlossaryPrompt: false,
      },
      { expectedEndpointKey: endpointKey },
    )
    await invalidateGlossary()

    const { added, updated, removed } = result.counts
    const changedHere = added + updated + removed > 0

    toastManager.add({
      type: "success",
      title:
        plan.webDavRemote === null || !changedHere
          ? t("uploaded")
          : t("merged", [String(added), String(updated), String(removed)]),
      actionProps: {
        children: t("undo"),
        onClick: () => {
          void (async () => {
            const restored = await restoreUndoSnapshot({
              source: "sync",
              clearBase: true,
              baseId: GLOSSARY_WEBDAV_SYNC_BASE_ID,
              undoId: result.undoId,
            })
            if (!restored) {
              toastManager.add({ type: "error", title: t("undoUnavailable") })
              return
            }
            await invalidateGlossary()
            toastManager.add({ type: "success", title: t("undone") })
          })()
        },
      },
    })
    return true
  }

  const start = async (settings: WebDavSettings, options?: { expectedEndpointKey?: string }) => {
    const endpointKey = options?.expectedEndpointKey ?? getWebDavEndpointKey(settings)
    setIsBusy(true)
    try {
      let planned: Awaited<ReturnType<typeof planWebDavGlossarySync>>
      try {
        planned = await planWebDavGlossarySync(settings, options)
      } catch (error) {
        log.error("WebDAV glossary sync failed to plan", { error })
        await updateWebDavSyncStatus(
          {
            lastSyncResult: "error",
            lastError: formatWebDavErrorMessage(error),
          },
          { expectedEndpointKey: endpointKey },
        )
        toastManager.add({
          type: "error",
          title: t("failed"),
          description: formatWebDavErrorMessage(error),
        })
        return
      }

      if (planned.status === "no-change") {
        await updateWebDavSyncStatus(
          {
            lastSyncAt: Date.now(),
            lastSyncResult: "success",
            lastError: undefined,
            hasPendingGlossaryPrompt: false,
          },
          { expectedEndpointKey: endpointKey },
        )
        toastManager.add({ type: "success", title: t("upToDate") })
        return
      }

      if (planned.status === "blocked") {
        const title =
          planned.reason === "cap-exceeded"
            ? t("capExceeded", [String(planned.overflowBy ?? 0)])
            : planned.reason === "account-changed"
              ? i18n.t("options.preference.config.webdav.endpointChangedError")
              : planned.reason === "version-too-new"
                ? t("versionTooNew")
                : planned.reason === "busy"
                  ? t("busy")
                  : i18n.t("options.preference.config.webdav.errors.glossaryMalformed")

        await updateWebDavSyncStatus(
          {
            lastSyncResult: planned.reason === "busy" ? "partial" : "error",
            ...(planned.reason !== "busy" && { lastError: title }),
          },
          { expectedEndpointKey: endpointKey },
        )
        toastManager.add({ type: "error", title })
        return
      }

      if (planned.plan.prompts.length > 0) {
        pendingSettingsRef.current = settings
        setPendingPlan(planned.plan)
        await updateWebDavSyncStatus(
          {
            lastSyncResult: "conflict",
            hasPendingGlossaryPrompt: true,
          },
          { expectedEndpointKey: endpointKey },
        )
        return
      }

      try {
        await commit(settings, planned.plan, new Map())
      } catch (error) {
        log.error("WebDAV glossary sync failed to commit", { error })
        await updateWebDavSyncStatus(
          {
            lastSyncResult: "error",
            lastError: formatWebDavErrorMessage(error),
          },
          { expectedEndpointKey: endpointKey },
        )
        toastManager.add({
          type: "error",
          title: t("failed"),
          description: formatWebDavErrorMessage(error),
        })
      }
    } finally {
      setIsBusy(false)
    }
  }

  const confirm = async (resolutions: ConflictResolutions) => {
    const plan = pendingPlan
    const settings = pendingSettingsRef.current
    setPendingPlan(null)
    pendingSettingsRef.current = null
    if (!plan || !settings) return
    const endpointKey = getWebDavEndpointKey(settings)
    setIsBusy(true)
    try {
      await commit(settings, plan, resolutions)
    } catch (error) {
      log.error("WebDAV glossary sync failed to commit", { error })
      await updateWebDavSyncStatus(
        {
          lastSyncResult: "error",
          lastError: formatWebDavErrorMessage(error),
        },
        { expectedEndpointKey: endpointKey },
      )
      toastManager.add({
        type: "error",
        title: t("failed"),
        description: formatWebDavErrorMessage(error),
      })
    } finally {
      setIsBusy(false)
    }
  }

  const cancel = () => {
    const settings = pendingSettingsRef.current
    setPendingPlan(null)
    pendingSettingsRef.current = null
    if (settings) {
      void updateWebDavSyncStatus(
        {
          lastSyncResult: "conflict",
          hasPendingGlossaryPrompt: true,
        },
        { expectedEndpointKey: getWebDavEndpointKey(settings) },
      )
    }
  }

  return {
    pendingPlan,
    isBusy,
    start,
    confirm,
    cancel,
  }
}
