import type { Config } from "@/types/config/config"
import type { WebDavSettings } from "@/utils/webdav/settings"
import type { WebDavUnresolvedContext } from "@/utils/webdav/sync"
import { IconAlertTriangle, IconCloudUpload, IconRefresh, IconSettings } from "@tabler/icons-react"
import { useAtomValue, useSetAtom } from "jotai"
import { Activity, useRef, useState } from "react"
import { Badge } from "@/components/ui/base-ui/badge"
import { Button } from "@/components/ui/base-ui/button"
import { toastManager } from "@/components/ui/base-ui/toast"
import { resolutionsAtom, unresolvedConfigsAtom } from "@/utils/atoms/google-drive-sync"
import {
  webDavSettingsAtom,
  webDavSettingsHydratedAtom,
  webDavSyncStatusAtom,
} from "@/utils/atoms/webdav-sync"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import {
  getWebDavEndpointKey,
  isWebDavConfigured,
  sanitizeWebDavDisplayUrl,
} from "@/utils/webdav/settings"
import { syncMergedWebDavConfig, syncWebDavConfig } from "@/utils/webdav/sync"
import { ConfigItem } from "../../../../components/config-item"
import { GlossarySyncReviewDialog } from "../google-drive-sync/components/glossary-review-dialog"
import { UnresolvedDialog } from "../google-drive-sync/components/unresolved-dialog"
import { WebDavSettingsDialog } from "./components/webdav-settings-dialog"
import { formatWebDavErrorMessage } from "./error-message"
import { useWebDavGlossarySync } from "./use-webdav-glossary-sync"

const log = createLogger("options/pages/preference/config/webdav-sync")

export function WebDavSyncConfigItem() {
  const [isSyncing, setIsSyncing] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isConflictOpen, setIsConflictOpen] = useState(false)

  const settings = useAtomValue(webDavSettingsAtom)
  const isHydrated = useAtomValue(webDavSettingsHydratedAtom)
  const syncStatus = useAtomValue(webDavSyncStatusAtom)
  const setUnresolvedData = useSetAtom(unresolvedConfigsAtom)
  const setResolutions = useSetAtom(resolutionsAtom)
  const glossarySync = useWebDavGlossarySync()

  const clickContextRef = useRef<{
    settings: WebDavSettings
    endpointKey: string
    unresolvedContext?: WebDavUnresolvedContext
  } | null>(null)

  const configured = isWebDavConfigured(settings)
  const activeEndpointKey = configured && settings ? getWebDavEndpointKey(settings) : null
  const activeSyncStatus =
    activeEndpointKey && syncStatus.endpointKey === activeEndpointKey ? syncStatus : {}
  const busy = isSyncing || glossarySync.isBusy
  const hasPendingConflict = Boolean(
    activeSyncStatus.hasPendingConfigConflict || activeSyncStatus.hasPendingGlossaryPrompt,
  )

  const runGlossarySync = async (targetSettings: WebDavSettings, expectedEndpointKey?: string) => {
    setIsSyncing(true)
    try {
      await glossarySync.start(targetSettings, { expectedEndpointKey })
    } finally {
      setIsSyncing(false)
    }
  }

  const handleSync = async () => {
    if (!settings || !configured) {
      setIsSettingsOpen(true)
      return
    }

    setIsSyncing(true)
    try {
      const endpointKey = getWebDavEndpointKey(settings)
      clickContextRef.current = { settings, endpointKey }

      const result = await syncWebDavConfig(settings)

      if (result.status === "busy") {
        toastManager.add({
          type: "error",
          title: i18n.t("options.preference.config.webdav.busy"),
        })
        return
      }

      if (result.status === "retry") {
        toastManager.add({
          type: "error",
          title: i18n.t("options.preference.config.webdav.errors.preconditionFailed"),
        })
        return
      }

      if (result.status === "unresolved") {
        clickContextRef.current = {
          settings,
          endpointKey,
          unresolvedContext: result.context,
        }
        setUnresolvedData(result.data)
        setIsConflictOpen(true)
        return
      }

      if (result.status === "error") {
        log.error("WebDAV config sync error", { error: result.error })
        toastManager.add({
          type: "error",
          title: i18n.t("options.preference.config.webdav.syncError"),
          description: formatWebDavErrorMessage(result.error),
        })
        return
      }

      const messages = {
        uploaded: i18n.t("options.preference.config.googleDrive.syncSuccess.uploaded"),
        downloaded: i18n.t("options.preference.config.googleDrive.syncSuccess.downloaded"),
        "same-changes": i18n.t("options.preference.config.googleDrive.syncSuccess.sameChanges"),
        "no-change": i18n.t("options.preference.config.googleDrive.syncSuccess.noChange"),
      } as const
      toastManager.add({ type: "success", title: messages[result.action] })

      await glossarySync.start(settings, { expectedEndpointKey: endpointKey })
    } catch (error) {
      log.error("WebDAV sync failed unexpectedly", { error })
      toastManager.add({
        type: "error",
        title: i18n.t("options.preference.config.webdav.syncError"),
        description: formatWebDavErrorMessage(error),
      })
    } finally {
      setIsSyncing(false)
    }
  }

  const handleConfirmMerged = async (mergedConfig: Config) => {
    const context = clickContextRef.current?.unresolvedContext
    if (!context) {
      throw new Error("WebDAV sync context is unavailable")
    }
    try {
      await syncMergedWebDavConfig(mergedConfig, context)
    } catch (error) {
      toastManager.add({
        type: "error",
        title: i18n.t("options.preference.config.webdav.syncError"),
        description: formatWebDavErrorMessage(error),
      })
      throw error
    }
  }

  const handleDialogClose = (success: boolean) => {
    setIsConflictOpen(false)
    setResolutions({})
    const context = clickContextRef.current
    clickContextRef.current = null

    if (!success) {
      // Respect user cancellation or conflict-confirm failure; do not start glossary sync.
      return
    }

    toastManager.add({
      type: "success",
      title: i18n.t("options.preference.config.googleDrive.syncSuccess.unresolved"),
    })

    if (context) {
      void runGlossarySync(context.settings, context.endpointKey)
    }
  }

  const displayTimestamp = activeSyncStatus.lastSyncAt ?? null

  return (
    <>
      <ConfigItem
        id="webdav-sync"
        title={i18n.t("options.preference.config.webdav.title")}
        description={
          <div className="flex flex-col gap-2">
            <span>{i18n.t("options.preference.config.webdav.description")}</span>
            <Activity mode={configured && settings ? "visible" : "hidden"}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="truncate font-mono">
                  {settings ? sanitizeWebDavDisplayUrl(settings.url) : ""}
                </span>
                {settings?.autoSyncEnabled && (
                  <Badge variant="secondary" size="sm">
                    {i18n.t("options.preference.config.webdav.autoSyncBadge")}
                  </Badge>
                )}
              </div>
            </Activity>
            <Activity mode={hasPendingConflict ? "visible" : "hidden"}>
              <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                <IconAlertTriangle className="size-3.5 shrink-0" />
                <span>{i18n.t("options.preference.config.webdav.pendingConflictHint")}</span>
              </div>
            </Activity>
          </div>
        }
      >
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsSettingsOpen(true)}
              disabled={busy || !isHydrated}
            >
              <IconSettings className="size-4" />
              {i18n.t("options.preference.config.webdav.configure")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleSync()}
              disabled={busy || !configured}
            >
              {busy ? (
                <IconRefresh className="size-4 animate-spin" />
              ) : (
                <IconCloudUpload className="size-4" />
              )}
              {busy ? (
                <span className="shimmer">
                  {i18n.t("options.preference.config.webdav.syncing")}
                </span>
              ) : (
                i18n.t("options.preference.config.webdav.sync")
              )}
            </Button>
          </div>
          <Activity mode={displayTimestamp ? "visible" : "hidden"}>
            <span className="text-xs whitespace-nowrap text-muted-foreground">
              {i18n.t("options.preference.config.googleDrive.lastSyncTime")}:{" "}
              {displayTimestamp && new Date(displayTimestamp).toLocaleString()}
            </span>
          </Activity>
        </div>
      </ConfigItem>

      <WebDavSettingsDialog
        open={isSettingsOpen}
        onOpenChange={setIsSettingsOpen}
        initialSettings={settings}
      />

      <UnresolvedDialog
        open={isConflictOpen}
        onResolved={() => handleDialogClose(true)}
        onCancelled={() => handleDialogClose(false)}
        onConfirmMerged={handleConfirmMerged}
      />

      <GlossarySyncReviewDialog
        plan={glossarySync.pendingPlan}
        onCancel={glossarySync.cancel}
        onConfirm={(resolutions) => void glossarySync.confirm(resolutions)}
      />
    </>
  )
}
