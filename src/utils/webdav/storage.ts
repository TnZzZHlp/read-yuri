import type { WebDavRemoteVersion } from "./client"
import type { WebDavSettings } from "./settings"
import type { Config } from "@/types/config/config"
import type { ConfigValueAndMeta } from "@/types/config/meta"
import { getItemWithMeta, setItemWithMeta } from "@/utils/item-with-meta"
import { createLogger } from "@/utils/logging/logger"
import { ConfigVersionTooNewError } from "../config/errors"
import { migrateConfig, migrateConfigWithRepairs } from "../config/migration"
import { backUpConfigBeforeRepairWrite } from "../config/storage"
import { CONFIG_SCHEMA_VERSION } from "../constants/config"
import { downloadWebDavFile, uploadWebDavFile, WebDavError } from "./client"
import {
  MAX_WEBDAV_CONFIG_BYTES,
  WEBDAV_CONFIG_FILENAME,
  WEBDAV_LAST_SYNCED_CONFIG_STORAGE_KEY,
} from "./constants"

const log = createLogger("webdav/storage")

export interface WebDavLastSyncedConfigMetaFields {
  schemaVersion: number
  lastModifiedAt: number
  localLastModifiedAt?: number
  remoteLastModifiedAt?: number
  lastSyncedAt: number
  endpointKey: string
}

export interface WebDavLastSyncedConfigMeta
  extends WebDavLastSyncedConfigMetaFields, Record<string, unknown> {}

export interface WebDavLastSyncedConfigValueAndMeta {
  value: Config
  meta: WebDavLastSyncedConfigMeta
}

export interface RemoteWebDavConfigResult {
  configValueAndMeta: ConfigValueAndMeta
  version: WebDavRemoteVersion
}

export type SetRemoteWebDavConfigResult =
  | { ok: true; version: WebDavRemoteVersion }
  | { ok: false; reason: "changed-underneath" }

export async function getWebDavLastSyncedConfigAndMeta(): Promise<WebDavLastSyncedConfigValueAndMeta | null> {
  const { value: rawValue, meta: rawMeta } = await getItemWithMeta(
    `local:${WEBDAV_LAST_SYNCED_CONFIG_STORAGE_KEY}`,
  )
  const meta = rawMeta as Partial<WebDavLastSyncedConfigMeta>

  if (!rawValue || typeof meta.schemaVersion !== "number" || typeof meta.endpointKey !== "string") {
    return null
  }

  try {
    const value = await migrateConfig(rawValue, meta.schemaVersion)
    return {
      value,
      meta: meta as WebDavLastSyncedConfigMeta,
    }
  } catch (error) {
    log.error("Failed to migrate WebDAV last synced config", { error })
    return null
  }
}

export async function setWebDavLastSyncedConfigAndMeta(
  value: Config,
  meta: Partial<WebDavLastSyncedConfigMeta>,
): Promise<void> {
  const lastSyncedAt = meta.lastSyncedAt ?? Date.now()
  await setItemWithMeta(`local:${WEBDAV_LAST_SYNCED_CONFIG_STORAGE_KEY}`, value, {
    ...meta,
    lastSyncedAt,
  })
}

export async function getRemoteWebDavConfigAndMeta(
  settings: WebDavSettings,
): Promise<RemoteWebDavConfigResult | null> {
  const downloaded = await downloadWebDavFile(settings, WEBDAV_CONFIG_FILENAME, {
    maxBytes: MAX_WEBDAV_CONFIG_BYTES,
  })
  if (downloaded.status === "not-found") {
    return null
  }

  let remoteData: ConfigValueAndMeta
  try {
    remoteData = JSON.parse(downloaded.content) as ConfigValueAndMeta
  } catch (error) {
    log.error("Failed to parse remote WebDAV config JSON", { error })
    throw new WebDavError(
      "malformed-config",
      "Remote WebDAV config file is malformed JSON",
      undefined,
      {
        cause: error,
      },
    )
  }

  if (
    !remoteData ||
    typeof remoteData !== "object" ||
    !remoteData.meta ||
    typeof remoteData.meta.schemaVersion !== "number" ||
    typeof remoteData.meta.lastModifiedAt !== "number" ||
    remoteData.value === undefined
  ) {
    throw new WebDavError("malformed-config", "Remote WebDAV config file has invalid structure")
  }

  let migratedConfig: Config
  try {
    const migrated = await migrateConfigWithRepairs(remoteData.value, remoteData.meta.schemaVersion)
    migratedConfig = migrated.config
    await backUpConfigBeforeRepairWrite(
      remoteData.value,
      remoteData.meta.schemaVersion,
      migrated.repairs,
      "webdav",
    )
  } catch (error) {
    if (error instanceof ConfigVersionTooNewError) {
      throw error
    }
    log.error("Failed to migrate remote WebDAV config", { error })
    throw error
  }

  const { syncedPartsModifiedAt } = remoteData.meta
  return {
    configValueAndMeta: {
      value: migratedConfig,
      meta: {
        schemaVersion: CONFIG_SCHEMA_VERSION,
        lastModifiedAt: remoteData.meta.lastModifiedAt,
        ...(Number.isFinite(syncedPartsModifiedAt) && { syncedPartsModifiedAt }),
      },
    },
    version: {
      ...(downloaded.etag && { etag: downloaded.etag }),
      ...(downloaded.lastModified && { lastModified: downloaded.lastModified }),
      contentHash: downloaded.contentHash,
    },
  }
}

export async function setRemoteWebDavConfigAndMeta(
  settings: WebDavSettings,
  configValueAndMeta: ConfigValueAndMeta,
  expectedVersion?: WebDavRemoteVersion | null,
  options: { requireStrongValidator?: boolean } = {},
): Promise<SetRemoteWebDavConfigResult> {
  const content = JSON.stringify(configValueAndMeta, null, 2)
  try {
    const version = await uploadWebDavFile(settings, WEBDAV_CONFIG_FILENAME, content, {
      expectedVersion,
      maxBytes: MAX_WEBDAV_CONFIG_BYTES,
      requireStrongValidator: options.requireStrongValidator,
    })
    return { ok: true, version }
  } catch (error) {
    if (error instanceof WebDavError && error.code === "precondition-failed") {
      return { ok: false, reason: "changed-underneath" }
    }
    throw error
  }
}
