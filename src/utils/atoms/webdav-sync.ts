import type { WebDavSettings, WebDavSyncStatus } from "@/utils/webdav/settings"
import { atom } from "jotai"
import { storage } from "#imports"
import {
  WEBDAV_SETTINGS_STORAGE_KEY,
  WEBDAV_SYNC_STATUS_STORAGE_KEY,
} from "@/utils/webdav/constants"
import { webDavSettingsSchema } from "@/utils/webdav/settings"

interface WebDavSettingsState {
  hydrated: boolean
  settings: WebDavSettings | null
}

const _webDavSettingsStateAtom = atom<WebDavSettingsState>({
  hydrated: false,
  settings: null,
})

_webDavSettingsStateAtom.onMount = (setAtom) => {
  void storage
    .getItem<unknown>(`local:${WEBDAV_SETTINGS_STORAGE_KEY}`)
    .then((raw) => {
      const parsed = webDavSettingsSchema.safeParse(raw)
      setAtom({ hydrated: true, settings: parsed.success ? parsed.data : null })
    })
    .catch(() => {
      setAtom({ hydrated: true, settings: null })
    })

  return storage.watch<unknown>(`local:${WEBDAV_SETTINGS_STORAGE_KEY}`, (newValue) => {
    const parsed = webDavSettingsSchema.safeParse(newValue)
    setAtom({ hydrated: true, settings: parsed.success ? parsed.data : null })
  })
}

export const webDavSettingsAtom = atom((get) => get(_webDavSettingsStateAtom).settings)
export const webDavSettingsHydratedAtom = atom((get) => get(_webDavSettingsStateAtom).hydrated)

const _webDavSyncStatusBaseAtom = atom<WebDavSyncStatus>({})

_webDavSyncStatusBaseAtom.onMount = (setAtom) => {
  void storage
    .getItem<WebDavSyncStatus>(`local:${WEBDAV_SYNC_STATUS_STORAGE_KEY}`)
    .then((status) => setAtom(status ?? {}))
    .catch(() => setAtom({}))

  return storage.watch<WebDavSyncStatus>(`local:${WEBDAV_SYNC_STATUS_STORAGE_KEY}`, (newStatus) => {
    setAtom(newStatus ?? {})
  })
}

export const webDavSyncStatusAtom = atom((get) => get(_webDavSyncStatusBaseAtom))
