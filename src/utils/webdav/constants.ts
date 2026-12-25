export const WEBDAV_SETTINGS_STORAGE_KEY = "__webdavSettings"
export const WEBDAV_LAST_SYNCED_CONFIG_STORAGE_KEY = "webdavLastSyncedConfig"
export const WEBDAV_SYNC_STATUS_STORAGE_KEY = "__webdavSyncStatus"

export const WEBDAV_CONFIG_FILENAME = "read-yuri-config.json"
export const WEBDAV_AUTO_SYNC_ALARM = "webdav-auto-sync"

export const DEFAULT_WEBDAV_REMOTE_PATH = "/read-yuri"
export const DEFAULT_WEBDAV_AUTO_SYNC_INTERVAL_MINUTES = 30
export const WEBDAV_AUTO_SYNC_INTERVAL_OPTIONS = [15, 30, 60, 180, 360] as const

export const WEBDAV_REQUEST_TIMEOUT_MS = 30_000
export const MAX_WEBDAV_CONFIG_BYTES = 5 * 1024 * 1024
export const MAX_WEBDAV_GLOSSARY_BYTES = 20 * 1024 * 1024
