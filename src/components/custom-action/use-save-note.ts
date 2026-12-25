import type { NoteOriginInput, NoteSaveSurface } from "@read-frog/definitions"
import type { SurfaceByFeature } from "@/types/analytics"
import type { ConnectedAppId, SaveDestination } from "@/types/config/connected-apps"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import type { ConnectedAppStates } from "@/utils/connected-apps/action-settings"
import type {
  ConnectedAppError,
  ConnectedAppSavePayload,
  ConnectedAppSaveResult,
} from "@/utils/connected-apps/types"
import { useStore } from "jotai"
import { useState } from "react"
import { ANALYTICS_SURFACE } from "@/types/analytics"
import { configFieldsAtomMap, writeConfigAtom } from "@/utils/atoms/config"
import {
  canSaveToConnectedApp,
  getAnkiSourceFieldName,
  getUndecidedAnkiFieldIds,
  withUndecidedAnkiFieldsSkipped,
} from "@/utils/connected-apps/action-settings"
import { buildAnkiSavePayload } from "@/utils/connected-apps/payload"
import { findSelectionToolbarAction, patchSelectionToolbarAction } from "@/utils/custom-actions"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { buildConnectedAppRoute, buildCustomActionOptionsRoute } from "@/utils/navigation"
import { trackNoteSaveCompleted, trackNoteSaveRequested } from "@/utils/note-save/analytics"
import {
  getConnectedAppFailureReason,
  showAnkiPartlySavedToast,
  showAnkiSavedUndecidedToast,
  showConnectedAppFailedToast,
  showConnectedAppSavedToast,
} from "./connected-app-toasts"

export type SaveToNotebaseOutcome = "saved" | "failed" | "cancelled"

export interface SaveNoteRequest {
  action: SelectionToolbarCustomAction
  results: Record<string, unknown>[]
  editedNoteCount?: number
  surface?: SurfaceByFeature["note_save"]
  analyticsSource?: NoteSaveSurface
  origin?: NoteOriginInput | null
  destination?: SaveDestination
  onRetried?: (outcome: SaveToNotebaseOutcome, destination: SaveDestination) => void
}

export function useSaveNote() {
  const store = useStore()
  const [savingApp, setSavingApp] = useState<ConnectedAppId | null>(null)

  const readConnected = (): ConnectedAppStates => ({
    anki: store.get(configFieldsAtomMap.connectedApps).anki.connected,
    maimemo: false,
  })

  const openActionSettings = (actionId: string, app: ConnectedAppId) => {
    void sendMessage("openOptionsPage", {
      route: buildCustomActionOptionsRoute(actionId, { tab: "save", card: app }),
    })
  }

  const skipUndecidedAnkiFields = (actionId: string) => {
    void store
      .set(writeConfigAtom, (current) => {
        const latest = findSelectionToolbarAction(current.selectionToolbar, actionId)
        if (!latest?.anki) return {}
        return {
          selectionToolbar: patchSelectionToolbarAction(current.selectionToolbar, actionId, {
            anki: withUndecidedAnkiFieldsSkipped(latest, latest.anki),
          }),
        }
      })
      .catch(() => {})
  }

  const save = async (request: SaveNoteRequest): Promise<SaveToNotebaseOutcome> => {
    return saveToApp("anki", request)
  }

  const saveToApp = async (
    app: ConnectedAppId,
    request: SaveNoteRequest,
  ): Promise<SaveToNotebaseOutcome> => {
    const { results } = request
    if (results.length === 0) return "failed"
    const startedAt = Date.now()
    const surface = request.surface ?? ANALYTICS_SURFACE.SELECTION_TOOLBAR
    const saveSource: NoteSaveSurface = request.analyticsSource ?? "custom_action"
    const tracked = { surface, saveSource, noteCount: results.length, destination: app }
    trackNoteSaveRequested({ ...tracked, editedNoteCount: request.editedNoteCount ?? 0 })

    const connected = readConnected()
    const action =
      findSelectionToolbarAction(
        store.get(configFieldsAtomMap.selectionToolbar),
        request.action.id,
      ) ?? request.action

    let result: ConnectedAppSaveResult
    let place = ""
    if (!canSaveToConnectedApp(connected, action, app) || app !== "anki" || !action.anki) {
      result = {
        ok: false,
        error: { kind: "needs_setup", reason: "not_connected" },
      }
    } else {
      const payload: ConnectedAppSavePayload = buildAnkiSavePayload(
        action,
        action.anki,
        results,
        request.origin,
      )
      place = action.anki.deckName
      setSavingApp(app)
      try {
        result = await sendMessage("saveToConnectedApp", { payload })
      } catch (error) {
        result = {
          ok: false,
          error: {
            kind: "unavailable",
            reason: "unknown",
            message: error instanceof Error ? error.message : undefined,
          },
        }
      } finally {
        setSavingApp(null)
      }
    }

    const openSettings = (error: ConnectedAppError) => {
      const aboutAction =
        connected[app] &&
        (error.reason === "model_missing" ||
          error.reason === "model_field_missing" ||
          error.reason === "first_field_unmapped")
      if (aboutAction) openActionSettings(action.id, app)
      else void sendMessage("openOptionsPage", { route: buildConnectedAppRoute(app) })
    }

    if (result.ok) {
      trackNoteSaveCompleted({
        ...tracked,
        path: "direct",
        isGuide: false,
        startedAt,
        ...(result.saved === 0 && result.duplicates > 0 && { duplicate: true }),
      })
      const { notSaved } = result
      if (notSaved) {
        const indexes = new Set(notSaved.noteIndexes)
        const saveRestTo = (destination: SaveDestination) => {
          void save({
            ...request,
            results: results.filter((_result, index) => indexes.has(index)),
            destination,
            onRetried: undefined,
          })
        }
        showAnkiPartlySavedToast(indexes.size, notSaved.error, {
          retry: () => saveRestTo(app),
          saveToNotebase: () => {},
          openSettings: () => openSettings(notSaved.error),
        })
        return "saved"
      }
      const undecided =
        app === "anki" && action.anki && result.saved > 0
          ? getUndecidedAnkiFieldIds(action, action.anki)
          : []
      if (undecided.length > 0) {
        const originFieldName = i18n.t("connectedApps.anki.originField")
        showAnkiSavedUndecidedToast(
          undecided.map((fieldId) => getAnkiSourceFieldName(action, fieldId, originFieldName)),
          {
            skipUndecided: () => skipUndecidedAnkiFields(action.id),
            openSettings: () => openActionSettings(action.id, "anki"),
          },
        )
      } else {
        showConnectedAppSavedToast(app, result, place)
      }
      return "saved"
    }

    const { error } = result
    trackNoteSaveCompleted({
      ...tracked,
      path: "direct",
      isGuide: false,
      startedAt,
      failureReason: getConnectedAppFailureReason(error),
    })
    const saveAgain = (destination: SaveDestination) => {
      void save({ ...request, destination }).then((outcome) =>
        request.onRetried?.(outcome, destination),
      )
    }
    showConnectedAppFailedToast(app, error, {
      retry: () => saveAgain(app),
      saveToNotebase: () => {},
      openSettings: () => openSettings(error),
    })
    return "failed"
  }

  return {
    save,
    isSaving: savingApp !== null,
    savingApp,
    savingTo: savingApp,
    isAuthenticated: false,
    hasCurrentAccount: false,
  }
}
