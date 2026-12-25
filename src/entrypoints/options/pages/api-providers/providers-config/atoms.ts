import { atom } from "jotai"
import { requestEditorNavigationAtom } from "@/components/form/autosave-navigation"

export const highlightedProviderFieldAtom = atom<"apiKey" | null>(null)

export const PROVIDER_FIELD_HIGHLIGHT_DURATION_MS = 2700

const internalSelectedProviderIdAtom = atom<string | undefined>(undefined)

export const selectedProviderIdAtom = atom(
  (get) => get(internalSelectedProviderIdAtom),
  (get, set, newValue: string | undefined) => {
    if (get(internalSelectedProviderIdAtom) === newValue) return Promise.resolve(true)
    return set(requestEditorNavigationAtom, () => {
      set(internalSelectedProviderIdAtom, newValue)
    })
  },
)
