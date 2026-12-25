import type { SyncAction } from "@/utils/google-drive/sync"
import { z } from "zod"
import { storage } from "#imports"
import { GLOSSARY_WEBDAV_SYNC_BASE_ID } from "@/utils/db/dexie/tables/glossary-sync-snapshot"
import { clearSyncBase } from "@/utils/glossary/sync/local-store"
import {
  DEFAULT_WEBDAV_AUTO_SYNC_INTERVAL_MINUTES,
  DEFAULT_WEBDAV_REMOTE_PATH,
  WEBDAV_LAST_SYNCED_CONFIG_STORAGE_KEY,
  WEBDAV_SETTINGS_STORAGE_KEY,
  WEBDAV_SYNC_STATUS_STORAGE_KEY,
} from "./constants"

const STATUS_LOCK_NAME = "read-yuri:webdav-status"

export const webDavSettingsSchema = z.object({
  url: z.string(),
  username: z.string(),
  password: z.string(),
  remotePath: z.string().default(DEFAULT_WEBDAV_REMOTE_PATH),
  allowInsecureHttp: z.boolean().default(false),
  autoSyncEnabled: z.boolean().default(false),
  autoSyncIntervalMinutes: z
    .number()
    .int()
    .positive()
    .default(DEFAULT_WEBDAV_AUTO_SYNC_INTERVAL_MINUTES),
})

export type WebDavSettings = z.infer<typeof webDavSettingsSchema>

export const DEFAULT_WEBDAV_SETTINGS: WebDavSettings = {
  url: "",
  username: "",
  password: "",
  remotePath: DEFAULT_WEBDAV_REMOTE_PATH,
  allowInsecureHttp: false,
  autoSyncEnabled: false,
  autoSyncIntervalMinutes: DEFAULT_WEBDAV_AUTO_SYNC_INTERVAL_MINUTES,
}

export interface WebDavSyncStatus {
  endpointKey?: string
  lastSyncAt?: number
  lastSyncResult?: "success" | "conflict" | "error" | "partial"
  lastSyncAction?: SyncAction
  lastError?: string
  hasPendingConfigConflict?: boolean
  hasPendingGlossaryPrompt?: boolean
}

export type WebDavValidationErrorCode =
  | "invalid-url"
  | "insecure-http"
  | "url-credentials-forbidden"
  | "invalid-remote-path"
  | "invalid-username"

let statusWriteQueue: Promise<unknown> = Promise.resolve()

export async function withWebDavEndpointLock<T>(run: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(STATUS_LOCK_NAME, () => run())
  }
  const task = statusWriteQueue.then(() => run())
  statusWriteQueue = task.catch(() => {})
  return task
}

export function normalizeRemotePath(remotePath: string): string {
  const segments = remotePath
    .trim()
    .replaceAll("\\", "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== ".")

  if (segments.some((segment) => segment === "..")) {
    throw new Error("Remote path cannot contain '..' segments")
  }

  return segments.join("/")
}

export function parseWebDavBaseUrl(
  rawUrl: string,
  options: { allowInsecureHttp?: boolean } = {},
): URL | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return null
    }
    if (parsed.protocol === "https:") {
      return parsed
    }
    if (parsed.protocol === "http:" && options.allowInsecureHttp) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

export function validateWebDavSettings(
  settings: Pick<WebDavSettings, "url" | "username" | "remotePath" | "allowInsecureHttp">,
):
  | { valid: true; url: URL; normalizedRemotePath: string }
  | { valid: false; code: WebDavValidationErrorCode } {
  const trimmedUrl = settings.url.trim()
  if (!trimmedUrl) {
    return { valid: false, code: "invalid-url" }
  }

  let parsed: URL
  try {
    parsed = new URL(trimmedUrl)
  } catch {
    return { valid: false, code: "invalid-url" }
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { valid: false, code: "url-credentials-forbidden" }
  }

  if (parsed.protocol === "http:" && !settings.allowInsecureHttp) {
    return { valid: false, code: "insecure-http" }
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { valid: false, code: "invalid-url" }
  }

  if (settings.username.includes(":")) {
    return { valid: false, code: "invalid-username" }
  }

  try {
    const normalizedRemotePath = normalizeRemotePath(settings.remotePath)
    return { valid: true, url: parsed, normalizedRemotePath }
  } catch {
    return { valid: false, code: "invalid-remote-path" }
  }
}

export function isWebDavConfigured(settings: WebDavSettings | null | undefined): boolean {
  if (!settings) return false
  return validateWebDavSettings(settings).valid
}

export function sanitizeWebDavDisplayUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim())
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return rawUrl.trim()
  }
}

export function getWebDavEndpointKey(settings: WebDavSettings): string {
  const parsed = parseWebDavBaseUrl(settings.url, {
    allowInsecureHttp: settings.allowInsecureHttp,
  })
  const normalizedPath = normalizeRemotePath(settings.remotePath)
  const encodedDir = normalizedPath
    ? normalizedPath
        .split("/")
        .filter(Boolean)
        .map((segment) => encodeURIComponent(segment))
        .join("/")
    : ""

  let canonicalUrl: string
  if (parsed) {
    const basePath = parsed.pathname.replace(/\/+$/, "")
    const parts = [basePath, encodedDir].filter(Boolean)
    const joined = parts.length > 0 ? `/${parts.join("/").replace(/^\/+/, "")}` : "/"
    canonicalUrl = `${parsed.origin}${joined.endsWith("/") ? joined : `${joined}/`}`
  } else {
    const base = settings.url.trim().replace(/\/+$/, "")
    canonicalUrl = encodedDir ? `${base}/${encodedDir}/` : `${base}/`
  }

  return JSON.stringify([settings.username.trim(), canonicalUrl])
}

export async function getWebDavSettings(): Promise<WebDavSettings | null> {
  const raw = await storage.getItem<unknown>(`local:${WEBDAV_SETTINGS_STORAGE_KEY}`)
  if (!raw) return null
  const parsed = webDavSettingsSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export async function setWebDavSettings(settings: WebDavSettings): Promise<WebDavSettings> {
  const normalized = webDavSettingsSchema.parse({
    ...settings,
    url: settings.url.trim(),
    username: settings.username.trim(),
    remotePath: settings.remotePath.trim() || DEFAULT_WEBDAV_REMOTE_PATH,
  })
  const validation = validateWebDavSettings(normalized)
  if (!validation.valid) {
    throw new Error(`Invalid WebDAV settings: ${validation.code}`)
  }

  return withWebDavEndpointLock(async () => {
    const previous = await getWebDavSettings()
    const prevKey = previous && isWebDavConfigured(previous) ? getWebDavEndpointKey(previous) : null
    const nextKey = getWebDavEndpointKey(normalized)

    await storage.setItem<WebDavSettings>(`local:${WEBDAV_SETTINGS_STORAGE_KEY}`, normalized)
    if (prevKey && prevKey !== nextKey) {
      await storage.removeItem(`local:${WEBDAV_SYNC_STATUS_STORAGE_KEY}`)
    }
    return normalized
  })
}

export async function clearWebDavSettings(): Promise<void> {
  await withWebDavEndpointLock(async () => {
    await Promise.all([
      storage.removeItem(`local:${WEBDAV_SETTINGS_STORAGE_KEY}`),
      storage.removeItem(`local:${WEBDAV_SYNC_STATUS_STORAGE_KEY}`),
      storage.removeItem(`local:${WEBDAV_LAST_SYNCED_CONFIG_STORAGE_KEY}`, { removeMeta: true }),
      clearSyncBase(GLOSSARY_WEBDAV_SYNC_BASE_ID).catch(() => {}),
    ])
  })
}

export async function getWebDavSyncStatus(): Promise<WebDavSyncStatus> {
  const raw = await storage.getItem<WebDavSyncStatus>(`local:${WEBDAV_SYNC_STATUS_STORAGE_KEY}`)
  return raw ?? {}
}

/**
 * Serializes status updates across extension contexts using Web Locks and
 * ensures status records never bleed across different WebDAV endpoints.
 */
export async function updateWebDavSyncStatus(
  patch: Partial<WebDavSyncStatus>,
  options?: { expectedEndpointKey?: string },
): Promise<WebDavSyncStatus> {
  return withWebDavEndpointLock(async () => {
    if (options?.expectedEndpointKey) {
      const currentSettings = await getWebDavSettings()
      if (
        !currentSettings ||
        !isWebDavConfigured(currentSettings) ||
        getWebDavEndpointKey(currentSettings) !== options.expectedEndpointKey
      ) {
        return await getWebDavSyncStatus()
      }
    }

    const current = await getWebDavSyncStatus()
    const sameEndpoint =
      !options?.expectedEndpointKey || current.endpointKey === options.expectedEndpointKey

    const next: WebDavSyncStatus = sameEndpoint
      ? {
          ...current,
          ...patch,
          ...(options?.expectedEndpointKey && { endpointKey: options.expectedEndpointKey }),
        }
      : {
          ...patch,
          ...(options?.expectedEndpointKey && { endpointKey: options.expectedEndpointKey }),
        }

    await storage.setItem<WebDavSyncStatus>(`local:${WEBDAV_SYNC_STATUS_STORAGE_KEY}`, next)
    return next
  })
}

export async function clearWebDavSyncStatus(): Promise<void> {
  await withWebDavEndpointLock(async () => {
    await storage.removeItem(`local:${WEBDAV_SYNC_STATUS_STORAGE_KEY}`)
  })
}
