import type { WebDavSettings } from "./settings"
import { sha256 } from "js-sha256"
import { createLogger } from "@/utils/logging/logger"
import { MAX_WEBDAV_CONFIG_BYTES, WEBDAV_REQUEST_TIMEOUT_MS } from "./constants"
import { normalizeRemotePath, parseWebDavBaseUrl, validateWebDavSettings } from "./settings"

const log = createLogger("webdav/client")

// RFC 7232 strong entity-tag: a single double-quoted opaque-tag without a weak `W/` prefix.
const STRONG_ETAG_PATTERN = /^"(?:[^"\\]|\\.)*"$/

export type WebDavErrorCode =
  | "invalid-url"
  | "insecure-http"
  | "auth-failed"
  | "forbidden"
  | "not-found"
  | "precondition-failed"
  | "weak-validator"
  | "malformed-config"
  | "busy"
  | "timeout"
  | "payload-too-large"
  | "redirect-blocked"
  | "unsupported-dav"
  | "network"
  | "server-error"

export class WebDavError extends Error {
  readonly code: WebDavErrorCode
  readonly status?: number

  constructor(code: WebDavErrorCode, message: string, status?: number, options?: ErrorOptions) {
    super(message, options)
    this.name = "WebDavError"
    this.code = code
    this.status = status
  }
}

export interface WebDavFileMeta {
  etag?: string
  lastModified?: string
}

export interface WebDavRemoteVersion {
  etag?: string
  lastModified?: string
  contentHash: string
}

export type WebDavHeadResult =
  | { status: "ok"; meta: WebDavFileMeta }
  | { status: "not-found" }
  | { status: "unsupported" }

export type WebDavDownloadResult =
  | { status: "ok"; content: string; etag?: string; lastModified?: string; contentHash: string }
  | { status: "not-found" }

export function isStrongEtag(etag?: string): boolean {
  if (!etag) return false
  return STRONG_ETAG_PATTERN.test(etag.trim())
}

export function buildBasicAuthHeader(username: string, password: string): string | undefined {
  if (!username && !password) return undefined
  if (username.includes(":")) {
    throw new WebDavError("invalid-url", "WebDAV username cannot contain ':'")
  }
  const utf8Binary = encodeURIComponent(`${username}:${password}`).replace(
    /%([0-9A-F]{2})/g,
    (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)),
  )
  return `Basic ${btoa(utf8Binary)}`
}

function encodePathSegments(path: string): string {
  if (!path) return ""
  return path
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/")
}

export function buildWebDavUrl(
  baseUrl: string,
  remotePath: string,
  fileName?: string,
  options?: { trailingSlash?: boolean; allowInsecureHttp?: boolean },
): string {
  const parsed = parseWebDavBaseUrl(baseUrl, {
    allowInsecureHttp: options?.allowInsecureHttp ?? true,
  })
  if (!parsed) {
    throw new WebDavError("invalid-url", "Invalid WebDAV server URL")
  }

  let normalizedPath: string
  try {
    normalizedPath = normalizeRemotePath(remotePath)
  } catch (error) {
    throw new WebDavError(
      "invalid-url",
      error instanceof Error ? error.message : "Invalid WebDAV remote path",
      undefined,
      { cause: error },
    )
  }

  const basePath = parsed.pathname.replace(/\/+$/, "")
  const encodedDir = encodePathSegments(normalizedPath)
  const encodedFile = fileName ? encodeURIComponent(fileName) : ""

  const parts = [basePath, encodedDir, encodedFile].filter(Boolean)
  let joined = parts.length > 0 ? `/${parts.join("/").replace(/^\/+/, "")}` : "/"

  if (options?.trailingSlash && !joined.endsWith("/")) {
    joined += "/"
  }

  parsed.pathname = joined
  parsed.search = ""
  parsed.hash = ""
  return parsed.toString()
}

function assertValidSettings(settings: WebDavSettings): void {
  const validation = validateWebDavSettings(settings)
  if (!validation.valid) {
    if (validation.code === "insecure-http") {
      throw new WebDavError(
        "insecure-http",
        "HTTPS is required unless insecure HTTP is explicitly allowed",
      )
    }
    throw new WebDavError("invalid-url", `Invalid WebDAV settings: ${validation.code}`)
  }
}

function buildHeaders(
  settings: WebDavSettings,
  extra?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = { ...extra }
  const auth = buildBasicAuthHeader(settings.username, settings.password)
  if (auth) {
    headers.Authorization = auth
  }
  return headers
}

function throwForStatus(status: number, statusText: string, context: string): never {
  if (status === 401) {
    throw new WebDavError("auth-failed", `${context}: unauthorized (401)`, status)
  }
  if (status === 403) {
    throw new WebDavError("forbidden", `${context}: forbidden (403)`, status)
  }
  if (status === 404) {
    throw new WebDavError("not-found", `${context}: not found (404)`, status)
  }
  if (status === 412) {
    throw new WebDavError("precondition-failed", `${context}: precondition failed (412)`, status)
  }
  throw new WebDavError(
    "server-error",
    `${context}: HTTP ${status}${statusText ? ` ${statusText}` : ""}`,
    status,
  )
}

function isHtmlResponse(response: Response): boolean {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? ""
  return contentType.includes("text/html") || contentType.includes("application/xhtml+xml")
}

async function webDavFetch(
  url: string,
  init: RequestInit,
  context: string,
  options: { timeoutMs?: number } = {},
): Promise<{ response: Response; signal: AbortSignal; timeoutMs: number; cleanup: () => void }> {
  const timeoutMs = options.timeoutMs ?? WEBDAV_REQUEST_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error("Request timed out")), timeoutMs)
  const cleanup = () => clearTimeout(timer)

  try {
    const response = await fetch(url, {
      ...init,
      // Prevent Chrome from showing a native Basic Auth popup on 401 or sending ambient cookies.
      credentials: "omit",
      // Reject redirects consistently rather than following authenticated requests automatically
      // or relying on opaque manual redirect headers that browsers withhold.
      redirect: "manual",
      signal: controller.signal,
    })

    const isRedirect =
      response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)
    if (isRedirect) {
      cleanup()
      throw new WebDavError(
        "redirect-blocked",
        `${context}: server redirected (${response.status}); configure the final canonical WebDAV URL`,
        response.status,
      )
    }

    return { response, signal: controller.signal, timeoutMs, cleanup }
  } catch (error) {
    cleanup()
    if (error instanceof WebDavError) {
      throw error
    }
    if (controller.signal.aborted) {
      throw new WebDavError("timeout", `${context}: timed out after ${timeoutMs}ms`, undefined, {
        cause: error,
      })
    }
    log.error("WebDAV network error", { context, error })
    throw new WebDavError(
      "network",
      error instanceof Error ? error.message : `${context}: network error`,
      undefined,
      { cause: error },
    )
  }
}

async function readBoundedText(
  response: Response,
  maxBytes: number,
  context: string,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<string> {
  const contentLengthHeader = response.headers.get("content-length")
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader)
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new WebDavError(
        "payload-too-large",
        `${context}: response exceeds maximum size (${maxBytes} bytes)`,
      )
    }
  }

  try {
    if (response.body && typeof response.body.getReader === "function") {
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let totalBytes = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        totalBytes += value.byteLength
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new WebDavError(
            "payload-too-large",
            `${context}: response exceeds maximum size (${maxBytes} bytes)`,
          )
        }
        chunks.push(value)
      }
      const merged = new Uint8Array(totalBytes)
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.byteLength
      }
      return new TextDecoder().decode(merged)
    }

    const text = await response.text()
    const byteLength = new Blob([text]).size
    if (byteLength > maxBytes) {
      throw new WebDavError(
        "payload-too-large",
        `${context}: response exceeds maximum size (${maxBytes} bytes)`,
      )
    }
    return text
  } catch (error) {
    if (error instanceof WebDavError) {
      throw error
    }
    if (signal.aborted) {
      throw new WebDavError("timeout", `${context}: timed out after ${timeoutMs}ms`, undefined, {
        cause: error,
      })
    }
    throw new WebDavError(
      "network",
      error instanceof Error ? error.message : `${context}: failed reading response body`,
      undefined,
      { cause: error },
    )
  }
}

function readMetaFromHeaders(headers: Headers): WebDavFileMeta {
  const rawEtag = headers.get("etag")?.trim()
  const lastModified = headers.get("last-modified") ?? undefined
  return {
    ...(rawEtag && { etag: rawEtag }),
    ...(lastModified && { lastModified }),
  }
}

/**
 * Validates that a 207 Multi-Status body is a real WebDAV multistatus XML
 * document whose first/target response succeeded and describes a collection.
 */
function assertValidCollectionMultistatus(xml: string, context: string): void {
  const trimmed = xml.trim()
  if (!trimmed || !/<(?:[a-zA-Z0-9_-]+:)?multistatus\b/i.test(trimmed)) {
    throw new WebDavError(
      "unsupported-dav",
      `${context}: response is not a valid WebDAV multistatus XML document`,
      207,
    )
  }

  const firstResponseMatch = trimmed.match(
    /<(?:[a-zA-Z0-9_-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?response>/i,
  )
  const targetBlock = firstResponseMatch?.[1] ?? trimmed

  const statusMatches = [
    ...targetBlock.matchAll(/<(?:[a-zA-Z0-9_-]+:)?status>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?status>/gi),
  ]
  if (statusMatches.length === 0) {
    throw new WebDavError(
      "unsupported-dav",
      `${context}: WebDAV multistatus response is missing status elements`,
      207,
    )
  }

  const has2xx = statusMatches.some((match) => /HTTP\/\d(?:\.\d)?\s+2\d\d/i.test(match[1] ?? ""))
  if (!has2xx) {
    throw new WebDavError("unsupported-dav", `${context}: WebDAV multistatus reported failure`, 207)
  }

  const hasCollection =
    /<(?:[a-zA-Z0-9_-]+:)?resourcetype\b[^>]*>[\s\S]*?<(?:[a-zA-Z0-9_-]+:)?collection\b/i.test(
      targetBlock,
    )
  if (!hasCollection) {
    throw new WebDavError(
      "unsupported-dav",
      `${context}: target path is not a WebDAV collection directory`,
      207,
    )
  }
}

/**
 * Verifies a path is an existing WebDAV directory using PROPFIND Depth: 0.
 */
async function verifyDirectoryExists(
  settings: WebDavSettings,
  dirUrl: string,
  context: string,
): Promise<void> {
  const { response, signal, timeoutMs, cleanup } = await webDavFetch(
    dirUrl,
    {
      method: "PROPFIND",
      headers: buildHeaders(settings, { Depth: "0" }),
    },
    context,
  )
  try {
    if (response.status !== 207) {
      if (!response.ok) {
        throwForStatus(response.status, response.statusText, context)
      }
      throw new WebDavError(
        "unsupported-dav",
        `${context}: expected HTTP 207 Multi-Status, received ${response.status}`,
        response.status,
      )
    }

    if (isHtmlResponse(response)) {
      throw new WebDavError(
        "unsupported-dav",
        `${context}: server returned HTML instead of a WebDAV response`,
        response.status,
      )
    }

    const body = await readBoundedText(response, 256 * 1024, context, signal, timeoutMs)
    assertValidCollectionMultistatus(body, context)
  } finally {
    cleanup()
  }
}

/**
 * Ensures each directory segment of `settings.remotePath` exists on the WebDAV server.
 */
export async function ensureWebDavDirectory(settings: WebDavSettings): Promise<void> {
  assertValidSettings(settings)
  const normalizedPath = normalizeRemotePath(settings.remotePath)
  if (!normalizedPath) return

  const segments = normalizedPath.split("/")
  let currentPath = ""
  for (const segment of segments) {
    currentPath = currentPath ? `${currentPath}/${segment}` : segment
    const dirUrl = buildWebDavUrl(settings.url, currentPath, undefined, {
      trailingSlash: true,
      allowInsecureHttp: settings.allowInsecureHttp,
    })
    const { response, cleanup } = await webDavFetch(
      dirUrl,
      {
        method: "MKCOL",
        headers: buildHeaders(settings),
      },
      "MKCOL directory",
    )
    try {
      if (response.status === 201 || response.status === 200 || response.status === 204) {
        if (isHtmlResponse(response)) {
          throw new WebDavError(
            "unsupported-dav",
            "Create WebDAV directory: server returned HTML instead of WebDAV response",
            response.status,
          )
        }
        continue
      }

      if (response.status === 405 || response.status === 409) {
        await verifyDirectoryExists(settings, dirUrl, "Verify WebDAV directory")
        continue
      }

      throwForStatus(response.status, response.statusText, "Create WebDAV directory")
    } finally {
      cleanup()
    }
  }
}

export async function testWebDavConnection(settings: WebDavSettings): Promise<void> {
  assertValidSettings(settings)
  const rootUrl = buildWebDavUrl(settings.url, "", undefined, {
    trailingSlash: true,
    allowInsecureHttp: settings.allowInsecureHttp,
  })
  const { response, signal, timeoutMs, cleanup } = await webDavFetch(
    rootUrl,
    {
      method: "PROPFIND",
      headers: buildHeaders(settings, { Depth: "0" }),
    },
    "Test WebDAV connection",
  )

  try {
    if (response.status === 405 || response.status === 501) {
      const opt = await webDavFetch(
        rootUrl,
        {
          method: "OPTIONS",
          headers: buildHeaders(settings),
        },
        "Test WebDAV connection (OPTIONS)",
      )
      try {
        if (!opt.response.ok) {
          throwForStatus(
            opt.response.status,
            opt.response.statusText,
            "WebDAV connection test failed",
          )
        }
        const davHeader = opt.response.headers.get("dav")
        if (!davHeader) {
          throw new WebDavError(
            "unsupported-dav",
            "Server responded to OPTIONS without a DAV capability header",
            opt.response.status,
          )
        }
      } finally {
        opt.cleanup()
      }
    } else if (response.status === 207) {
      if (isHtmlResponse(response)) {
        throw new WebDavError(
          "unsupported-dav",
          "Server returned HTML instead of a WebDAV response",
          response.status,
        )
      }
      const body = await readBoundedText(
        response,
        256 * 1024,
        "Test WebDAV connection",
        signal,
        timeoutMs,
      )
      assertValidCollectionMultistatus(body, "Test WebDAV connection")
    } else {
      if (!response.ok) {
        throwForStatus(response.status, response.statusText, "WebDAV connection test failed")
      }
      throw new WebDavError(
        "unsupported-dav",
        `Expected HTTP 207 Multi-Status from WebDAV PROPFIND, received ${response.status}`,
        response.status,
      )
    }
  } finally {
    cleanup()
  }

  await ensureWebDavDirectory(settings)
}

export async function headWebDavFile(
  settings: WebDavSettings,
  fileName: string,
): Promise<WebDavHeadResult> {
  assertValidSettings(settings)
  const url = buildWebDavUrl(settings.url, settings.remotePath, fileName, {
    allowInsecureHttp: settings.allowInsecureHttp,
  })
  const { response, cleanup } = await webDavFetch(
    url,
    {
      method: "HEAD",
      headers: buildHeaders(settings, { "Cache-Control": "no-cache" }),
    },
    `HEAD ${fileName}`,
  )

  try {
    if (response.status === 404) {
      return { status: "not-found" }
    }
    if (response.status === 405 || response.status === 501) {
      return { status: "unsupported" }
    }
    if (!response.ok) {
      throwForStatus(response.status, response.statusText, `HEAD ${fileName}`)
    }
    return { status: "ok", meta: readMetaFromHeaders(response.headers) }
  } finally {
    cleanup()
  }
}

export async function downloadWebDavFile(
  settings: WebDavSettings,
  fileName: string,
  options: { maxBytes?: number } = {},
): Promise<WebDavDownloadResult> {
  assertValidSettings(settings)
  const maxBytes = options.maxBytes ?? MAX_WEBDAV_CONFIG_BYTES
  const url = buildWebDavUrl(settings.url, settings.remotePath, fileName, {
    allowInsecureHttp: settings.allowInsecureHttp,
  })
  const { response, signal, timeoutMs, cleanup } = await webDavFetch(
    url,
    {
      method: "GET",
      headers: buildHeaders(settings, { "Cache-Control": "no-cache" }),
    },
    `Download ${fileName}`,
  )

  try {
    if (response.status === 404) {
      return { status: "not-found" }
    }
    if (!response.ok) {
      throwForStatus(response.status, response.statusText, `Download ${fileName}`)
    }
    if (isHtmlResponse(response)) {
      throw new WebDavError(
        "unsupported-dav",
        `Download ${fileName}: server returned HTML instead of file content`,
        response.status,
      )
    }

    const content = await readBoundedText(
      response,
      maxBytes,
      `Download ${fileName}`,
      signal,
      timeoutMs,
    )
    const meta = readMetaFromHeaders(response.headers)
    return {
      status: "ok",
      content,
      contentHash: sha256(content),
      ...meta,
    }
  } finally {
    cleanup()
  }
}

export async function uploadWebDavFile(
  settings: WebDavSettings,
  fileName: string,
  content: string,
  options: {
    expectedVersion?: WebDavRemoteVersion | null
    maxBytes?: number
    /**
     * When true (used by background auto-sync), refuses to overwrite an existing
     * file if the server did not provide a strong ETag for atomic `If-Match`.
     */
    requireStrongValidator?: boolean
  } = {},
): Promise<WebDavRemoteVersion> {
  assertValidSettings(settings)

  const maxBytes = options.maxBytes ?? MAX_WEBDAV_CONFIG_BYTES
  const uploadByteLength = new Blob([content]).size
  if (uploadByteLength > maxBytes) {
    throw new WebDavError(
      "payload-too-large",
      `Upload ${fileName}: payload (${uploadByteLength} bytes) exceeds maximum size (${maxBytes} bytes)`,
    )
  }

  const url = buildWebDavUrl(settings.url, settings.remotePath, fileName, {
    allowInsecureHttp: settings.allowInsecureHttp,
  })

  const conditionalHeaders: Record<string, string> = {}
  const { expectedVersion } = options
  let needsBestEffortHashCheck = false

  if (expectedVersion === null) {
    conditionalHeaders["If-None-Match"] = "*"
  } else if (expectedVersion !== undefined) {
    if (isStrongEtag(expectedVersion.etag)) {
      conditionalHeaders["If-Match"] = expectedVersion.etag!.trim()
    } else if (options.requireStrongValidator) {
      throw new WebDavError(
        "weak-validator",
        `Upload ${fileName}: server did not provide a strong ETag for safe automatic overwrite`,
      )
    } else {
      needsBestEffortHashCheck = true
    }
  }

  const verifyFallbackHash = async () => {
    if (!needsBestEffortHashCheck || !expectedVersion) return
    const current = await downloadWebDavFile(settings, fileName, { maxBytes })
    if (current.status === "not-found" || current.contentHash !== expectedVersion.contentHash) {
      throw new WebDavError(
        "precondition-failed",
        `Upload ${fileName}: remote file changed before upload`,
        412,
      )
    }
  }

  await verifyFallbackHash()

  const putRequest = () =>
    webDavFetch(
      url,
      {
        method: "PUT",
        headers: buildHeaders(settings, {
          "Content-Type": "application/json; charset=utf-8",
          ...conditionalHeaders,
        }),
        body: content,
      },
      `Upload ${fileName}`,
    )

  let attempt = await putRequest()
  try {
    // Missing parent directory commonly yields 404 or 409 on PUT; create it and retry once.
    if (attempt.response.status === 404 || attempt.response.status === 409) {
      attempt.cleanup()
      await ensureWebDavDirectory(settings)
      await verifyFallbackHash()
      attempt = await putRequest()
    }

    if (attempt.response.status === 412) {
      throw new WebDavError(
        "precondition-failed",
        `Upload ${fileName}: remote file changed underneath (412)`,
        412,
      )
    }

    if (
      attempt.response.status !== 200 &&
      attempt.response.status !== 201 &&
      attempt.response.status !== 204
    ) {
      if (!attempt.response.ok) {
        throwForStatus(attempt.response.status, attempt.response.statusText, `Upload ${fileName}`)
      }
      throw new WebDavError(
        "server-error",
        `Upload ${fileName}: unexpected HTTP ${attempt.response.status} response`,
        attempt.response.status,
      )
    }

    if (isHtmlResponse(attempt.response)) {
      throw new WebDavError(
        "unsupported-dav",
        `Upload ${fileName}: server returned HTML instead of WebDAV PUT response`,
        attempt.response.status,
      )
    }

    const meta = readMetaFromHeaders(attempt.response.headers)
    return {
      ...meta,
      contentHash: sha256(content),
    }
  } finally {
    attempt.cleanup()
  }
}
