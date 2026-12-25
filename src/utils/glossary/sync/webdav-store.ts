import type { GlossarySyncDocument, SyncedGlossary, SyncedTerm } from "./document"
import type { WebDavRemoteVersion } from "@/utils/webdav/client"
import type { WebDavSettings } from "@/utils/webdav/settings"
import {
  downloadWebDavFile,
  headWebDavFile,
  uploadWebDavFile,
  WebDavError,
} from "@/utils/webdav/client"
import { MAX_WEBDAV_GLOSSARY_BYTES } from "@/utils/webdav/constants"
import { formatGlossaryDocument, GLOSSARY_SYNC_FILENAME, parseGlossaryDocument } from "./document"

export type { WebDavRemoteVersion }

export type RemoteWebDavGlossaryRead =
  | { status: "ok"; document: GlossarySyncDocument; version: WebDavRemoteVersion }
  | { status: "absent" }
  | { status: "unreadable"; reason: "malformed" | "version-too-new" }

export async function readRemoteWebDavGlossary(
  settings: WebDavSettings,
): Promise<RemoteWebDavGlossaryRead> {
  const downloaded = await downloadWebDavFile(settings, GLOSSARY_SYNC_FILENAME, {
    maxBytes: MAX_WEBDAV_GLOSSARY_BYTES,
  })
  if (downloaded.status === "not-found") {
    return { status: "absent" }
  }

  const parsed = parseGlossaryDocument(downloaded.content)
  if (!parsed.ok) {
    return { status: "unreadable", reason: parsed.reason }
  }

  return {
    status: "ok",
    document: parsed.document,
    version: {
      ...(downloaded.etag && { etag: downloaded.etag }),
      ...(downloaded.lastModified && { lastModified: downloaded.lastModified }),
      contentHash: downloaded.contentHash,
    },
  }
}

export type RemoteWebDavGlossaryWrite = { ok: true } | { ok: false; reason: "changed-underneath" }

/**
 * Uploads the merged glossary using conditional PUT (`If-Match` / `If-None-Match: *`)
 * delegated to `uploadWebDavFile`, avoiding duplicate fallback downloads.
 */
export async function writeRemoteWebDavGlossary(
  settings: WebDavSettings,
  payload: { glossaries: readonly SyncedGlossary[]; terms: readonly SyncedTerm[] },
  expected: WebDavRemoteVersion | null,
  options: { requireStrongValidator?: boolean } = {},
): Promise<RemoteWebDavGlossaryWrite> {
  if (expected === null) {
    // Also check before PUT for servers that ignore `If-None-Match: *`.
    const head = await headWebDavFile(settings, GLOSSARY_SYNC_FILENAME)
    if (head.status === "ok") {
      return { ok: false, reason: "changed-underneath" }
    }
    if (head.status === "unsupported") {
      const existing = await downloadWebDavFile(settings, GLOSSARY_SYNC_FILENAME, {
        maxBytes: MAX_WEBDAV_GLOSSARY_BYTES,
      })
      if (existing.status === "ok") {
        return { ok: false, reason: "changed-underneath" }
      }
    }
  }

  try {
    await uploadWebDavFile(settings, GLOSSARY_SYNC_FILENAME, formatGlossaryDocument(payload), {
      expectedVersion: expected,
      maxBytes: MAX_WEBDAV_GLOSSARY_BYTES,
      requireStrongValidator: options.requireStrongValidator,
    })
    return { ok: true }
  } catch (error) {
    if (error instanceof WebDavError && error.code === "precondition-failed") {
      return { ok: false, reason: "changed-underneath" }
    }
    throw error
  }
}
