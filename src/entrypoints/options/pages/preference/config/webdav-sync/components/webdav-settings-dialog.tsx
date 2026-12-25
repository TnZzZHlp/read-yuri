import type { WebDavSettings, WebDavValidationErrorCode } from "@/utils/webdav/settings"
import { IconEye, IconEyeOff, IconPlugConnected, IconTrash } from "@tabler/icons-react"
import { useState } from "react"
import { Button } from "@/components/ui/base-ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/base-ui/dialog"
import { Input } from "@/components/ui/base-ui/input"
import { Label } from "@/components/ui/base-ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/base-ui/select"
import { Switch } from "@/components/ui/base-ui/switch"
import { toastManager } from "@/components/ui/base-ui/toast"
import { i18n } from "@/utils/i18n"
import { testWebDavConnection } from "@/utils/webdav/client"
import {
  DEFAULT_WEBDAV_AUTO_SYNC_INTERVAL_MINUTES,
  DEFAULT_WEBDAV_REMOTE_PATH,
  WEBDAV_AUTO_SYNC_INTERVAL_OPTIONS,
} from "@/utils/webdav/constants"
import {
  clearWebDavSettings,
  DEFAULT_WEBDAV_SETTINGS,
  isWebDavConfigured,
  setWebDavSettings,
  validateWebDavSettings,
} from "@/utils/webdav/settings"
import { formatWebDavErrorMessage } from "../error-message"

interface WebDavSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialSettings: WebDavSettings | null
}

function getOriginOrNull(rawUrl: string): string | null {
  try {
    return new URL(rawUrl.trim()).origin
  } catch {
    return null
  }
}

function formatIntervalLabel(minutes: number): string {
  if (minutes < 60) {
    return i18n.t("options.preference.config.webdav.dialog.intervalMinutes", [String(minutes)])
  }
  const hours = minutes / 60
  return i18n.t("options.preference.config.webdav.dialog.intervalHours", [String(hours)])
}

function getValidationErrorText(code: WebDavValidationErrorCode): string {
  switch (code) {
    case "insecure-http":
      return i18n.t("options.preference.config.webdav.errors.insecureHttp")
    case "url-credentials-forbidden":
      return i18n.t("options.preference.config.webdav.errors.urlCredentialsForbidden")
    case "invalid-username":
      return i18n.t("options.preference.config.webdav.errors.invalidUsername")
    case "invalid-remote-path":
      return i18n.t("options.preference.config.webdav.errors.invalidRemotePath")
    default:
      return i18n.t("options.preference.config.webdav.errors.invalidUrl")
  }
}

export function WebDavSettingsDialog({
  open,
  onOpenChange,
  initialSettings,
}: WebDavSettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <WebDavSettingsDialogContent
          initialSettings={initialSettings}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  )
}

function WebDavSettingsDialogContent({
  initialSettings,
  onClose,
}: {
  initialSettings: WebDavSettings | null
  onClose: () => void
}) {
  const [url, setUrl] = useState(initialSettings?.url ?? DEFAULT_WEBDAV_SETTINGS.url)
  const [username, setUsername] = useState(
    initialSettings?.username ?? DEFAULT_WEBDAV_SETTINGS.username,
  )
  const [password, setPassword] = useState(
    initialSettings?.password ?? DEFAULT_WEBDAV_SETTINGS.password,
  )
  const [passwordOrigin, setPasswordOrigin] = useState<string | null>(() =>
    initialSettings?.password ? getOriginOrNull(initialSettings.url) : null,
  )
  const [remotePath, setRemotePath] = useState(
    initialSettings?.remotePath ?? DEFAULT_WEBDAV_REMOTE_PATH,
  )
  const [allowInsecureHttp, setAllowInsecureHttp] = useState(
    initialSettings?.allowInsecureHttp ?? false,
  )
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(initialSettings?.autoSyncEnabled ?? false)
  const [autoSyncIntervalMinutes, setAutoSyncIntervalMinutes] = useState<number>(
    initialSettings?.autoSyncIntervalMinutes ?? DEFAULT_WEBDAV_AUTO_SYNC_INTERVAL_MINUTES,
  )
  const [showPassword, setShowPassword] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const handleUrlChange = (nextUrl: string) => {
    setUrl(nextUrl)
    // Prevent accidentally sending credentials entered for one origin to a different origin.
    if (password && passwordOrigin) {
      const nextOrigin = getOriginOrNull(nextUrl)
      if (nextOrigin && nextOrigin !== passwordOrigin) {
        setPassword("")
        setPasswordOrigin(null)
      }
    }
  }

  const handlePasswordChange = (nextPassword: string) => {
    setPassword(nextPassword)
    setPasswordOrigin(nextPassword ? getOriginOrNull(url) : null)
  }

  const draft: WebDavSettings = {
    url: url.trim(),
    username: username.trim(),
    password,
    remotePath: remotePath.trim() || DEFAULT_WEBDAV_REMOTE_PATH,
    allowInsecureHttp,
    autoSyncEnabled,
    autoSyncIntervalMinutes,
  }

  const validation = validateWebDavSettings(draft)
  const isValid = validation.valid
  const showValidationError = url.trim().length > 0 && !validation.valid
  const validationErrorMessage = showValidationError
    ? getValidationErrorText(validation.code)
    : undefined
  const isHttpUrl = url.trim().toLowerCase().startsWith("http://")

  const handleTestConnection = async () => {
    if (!validation.valid) {
      toastManager.add({
        type: "error",
        title: i18n.t("options.preference.config.webdav.dialog.testFailed"),
        description: getValidationErrorText(validation.code),
      })
      return
    }
    setIsTesting(true)
    try {
      await testWebDavConnection(draft)
      toastManager.add({
        type: "success",
        title: i18n.t("options.preference.config.webdav.dialog.testSuccess"),
      })
    } catch (error) {
      toastManager.add({
        type: "error",
        title: i18n.t("options.preference.config.webdav.dialog.testFailed"),
        description: formatWebDavErrorMessage(error),
      })
    } finally {
      setIsTesting(false)
    }
  }

  const handleSave = async () => {
    if (!validation.valid) {
      toastManager.add({
        type: "error",
        title: getValidationErrorText(validation.code),
      })
      return
    }
    setIsSaving(true)
    try {
      await setWebDavSettings(draft)
      toastManager.add({
        type: "success",
        title: i18n.t("options.preference.config.webdav.dialog.saveSuccess"),
      })
      onClose()
    } catch (error) {
      toastManager.add({
        type: "error",
        title: i18n.t("options.preference.config.webdav.dialog.saveError"),
        description: formatWebDavErrorMessage(error),
      })
    } finally {
      setIsSaving(false)
    }
  }

  const handleClear = async () => {
    setIsSaving(true)
    try {
      await clearWebDavSettings()
      toastManager.add({
        type: "success",
        title: i18n.t("options.preference.config.webdav.dialog.clearSuccess"),
      })
      onClose()
    } catch (error) {
      toastManager.add({
        type: "error",
        title: i18n.t("options.preference.config.webdav.dialog.clearError"),
        description: formatWebDavErrorMessage(error),
      })
    } finally {
      setIsSaving(false)
    }
  }

  const isBusy = isTesting || isSaving

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{i18n.t("options.preference.config.webdav.dialog.title")}</DialogTitle>
        <DialogDescription>
          {i18n.t("options.preference.config.webdav.dialog.description")}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="webdav-url">
            {i18n.t("options.preference.config.webdav.dialog.url")}
          </Label>
          <Input
            id="webdav-url"
            type="url"
            value={url}
            onChange={(e) => handleUrlChange(e.target.value)}
            placeholder="https://dav.jianguoyun.com/dav/"
            aria-invalid={showValidationError}
            aria-describedby={showValidationError ? "webdav-validation-error" : undefined}
            disabled={isBusy}
          />
          {showValidationError && (
            <p id="webdav-validation-error" className="text-xs text-destructive">
              {validationErrorMessage}
            </p>
          )}
        </div>

        {(isHttpUrl || allowInsecureHttp) && (
          <div className="flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
            <div className="flex flex-col gap-0.5 pr-3">
              <Label htmlFor="webdav-allow-http" className="text-sm font-medium">
                {i18n.t("options.preference.config.webdav.dialog.allowInsecureHttp")}
              </Label>
              <span className="text-xs text-muted-foreground">
                {i18n.t("options.preference.config.webdav.dialog.allowInsecureHttpDescription")}
              </span>
            </div>
            <Switch
              id="webdav-allow-http"
              checked={allowInsecureHttp}
              onCheckedChange={(checked) => setAllowInsecureHttp(checked)}
              disabled={isBusy}
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="webdav-username">
            {i18n.t("options.preference.config.webdav.dialog.username")}
          </Label>
          <Input
            id="webdav-username"
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            aria-invalid={!validation.valid && validation.code === "invalid-username"}
            disabled={isBusy}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="webdav-password">
            {i18n.t("options.preference.config.webdav.dialog.password")}
          </Label>
          <div className="relative flex items-center">
            <Input
              id="webdav-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => handlePasswordChange(e.target.value)}
              className="pr-9"
              disabled={isBusy}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute right-1"
              onClick={() => setShowPassword((prev) => !prev)}
              disabled={isBusy}
              aria-label={
                showPassword
                  ? i18n.t("options.preference.config.webdav.dialog.hidePassword")
                  : i18n.t("options.preference.config.webdav.dialog.showPassword")
              }
            >
              {showPassword ? <IconEyeOff className="size-4" /> : <IconEye className="size-4" />}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="webdav-remote-path">
            {i18n.t("options.preference.config.webdav.dialog.remotePath")}
          </Label>
          <Input
            id="webdav-remote-path"
            type="text"
            value={remotePath}
            onChange={(e) => setRemotePath(e.target.value)}
            placeholder={DEFAULT_WEBDAV_REMOTE_PATH}
            aria-invalid={!validation.valid && validation.code === "invalid-remote-path"}
            disabled={isBusy}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border p-3">
          <div className="flex flex-col gap-0.5 pr-3">
            <Label htmlFor="webdav-auto-sync" className="text-sm font-medium">
              {i18n.t("options.preference.config.webdav.dialog.autoSync")}
            </Label>
            <span className="text-xs text-muted-foreground">
              {i18n.t("options.preference.config.webdav.dialog.autoSyncDescription")}
            </span>
          </div>
          <Switch
            id="webdav-auto-sync"
            checked={autoSyncEnabled}
            onCheckedChange={(checked) => setAutoSyncEnabled(checked)}
            disabled={isBusy}
          />
        </div>

        {autoSyncEnabled && (
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="webdav-sync-interval">
              {i18n.t("options.preference.config.webdav.dialog.autoSyncInterval")}
            </Label>
            <Select
              value={String(autoSyncIntervalMinutes)}
              onValueChange={(value) => {
                const parsed = Number(value)
                if (Number.isFinite(parsed) && parsed > 0) {
                  setAutoSyncIntervalMinutes(parsed)
                }
              }}
              disabled={isBusy}
            >
              <SelectTrigger id="webdav-sync-interval" size="sm" className="w-36">
                <SelectValue>{formatIntervalLabel(autoSyncIntervalMinutes)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {WEBDAV_AUTO_SYNC_INTERVAL_OPTIONS.map((minutes) => (
                  <SelectItem key={minutes} value={String(minutes)}>
                    {formatIntervalLabel(minutes)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <DialogFooter className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleTestConnection()}
            disabled={isBusy || !isValid}
          >
            <IconPlugConnected className="size-4" />
            {isTesting
              ? i18n.t("options.preference.config.webdav.dialog.testing")
              : i18n.t("options.preference.config.webdav.dialog.testConnection")}
          </Button>
          {initialSettings && isWebDavConfigured(initialSettings) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => void handleClear()}
              disabled={isBusy}
            >
              <IconTrash className="size-4" />
              {i18n.t("options.preference.config.webdav.dialog.clear")}
            </Button>
          )}
        </div>

        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isBusy}>
            {i18n.t("options.preference.config.webdav.dialog.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleSave()}
            disabled={isBusy || !isValid}
          >
            {i18n.t("options.preference.config.webdav.dialog.save")}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  )
}
