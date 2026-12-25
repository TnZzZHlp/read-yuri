const CONFIG_SYNC_LOCK_NAME = "read-yuri:config-sync"
let fallbackLocked = false

/**
 * Coordinates configuration sync operations across Google Drive, WebDAV, and
 * multiple extension contexts (options tabs and background service worker).
 */
export async function withConfigSyncLock<T>(run: () => Promise<T>, onBusy: () => T): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(CONFIG_SYNC_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) return onBusy()
      return run()
    })
  }
  if (fallbackLocked) return onBusy()
  fallbackLocked = true
  try {
    return await run()
  } finally {
    fallbackLocked = false
  }
}
