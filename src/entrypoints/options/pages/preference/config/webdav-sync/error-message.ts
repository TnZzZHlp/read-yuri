import { i18n } from "@/utils/i18n"
import { WebDavError } from "@/utils/webdav/client"
import { WebDavEndpointChangedError, WebDavSyncStaleError } from "@/utils/webdav/sync"

export function formatWebDavErrorMessage(error: unknown): string {
  if (error instanceof WebDavEndpointChangedError) {
    return i18n.t("options.preference.config.webdav.endpointChangedError")
  }
  if (error instanceof WebDavSyncStaleError) {
    return i18n.t("options.preference.config.webdav.errors.staleConflict")
  }
  if (error instanceof WebDavError) {
    switch (error.code) {
      case "invalid-url":
        return i18n.t("options.preference.config.webdav.errors.invalidUrl")
      case "insecure-http":
        return i18n.t("options.preference.config.webdav.errors.insecureHttp")
      case "auth-failed":
        return i18n.t("options.preference.config.webdav.errors.authFailed")
      case "forbidden":
        return i18n.t("options.preference.config.webdav.errors.forbidden")
      case "not-found":
        return i18n.t("options.preference.config.webdav.errors.notFound")
      case "precondition-failed":
        return i18n.t("options.preference.config.webdav.errors.preconditionFailed")
      case "weak-validator":
        return i18n.t("options.preference.config.webdav.errors.weakValidator")
      case "malformed-config":
        return i18n.t("options.preference.config.webdav.errors.malformedConfig")
      case "busy":
        return i18n.t("options.preference.config.webdav.busy")
      case "timeout":
        return i18n.t("options.preference.config.webdav.errors.timeout")
      case "payload-too-large":
        return i18n.t("options.preference.config.webdav.errors.payloadTooLarge")
      case "redirect-blocked":
        return i18n.t("options.preference.config.webdav.errors.redirectBlocked")
      case "unsupported-dav":
        return i18n.t("options.preference.config.webdav.errors.unsupportedDav")
      case "network":
        return i18n.t("options.preference.config.webdav.errors.network")
      case "server-error":
      default:
        return i18n.t("options.preference.config.webdav.errors.serverError")
    }
  }
  return i18n.t("options.preference.config.webdav.syncError")
}
