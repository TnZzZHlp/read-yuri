import type { ConnectedAppId, SaveDestination } from "@/types/config/connected-apps"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import type { ConnectedAppQueryRequest } from "@/utils/connected-apps/types"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useSetAtom, useStore } from "jotai"
import { useEffect } from "react"
import { toastManager } from "@/components/ui/base-ui/toast"
import { configFieldsAtomMap, writeConfigAtom } from "@/utils/atoms/config"
import { patchActionConfigAtom } from "@/utils/atoms/entity-config"
import {
  createDefaultAnkiSettings,
  pickNewAnkiModelName,
  withConnectedAppTurnedOff,
  withUndecidedAnkiFieldsSkipped,
} from "@/utils/connected-apps/action-settings"
import { ConnectedAppRequestError } from "@/utils/connected-apps/types"
import {
  findSelectionToolbarAction,
  getSelectionToolbarActions,
  replaceSelectionToolbarAction,
} from "@/utils/custom-actions"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"

/** The names a new setup starts with, in the reader's language. */
export function getAnkiDefaultNames(actionName: string) {
  return {
    deckName: i18n.t("name"),
    modelName: i18n.t("connectedApps.anki.modelName", [actionName]),
    originFieldName: i18n.t("connectedApps.anki.originField"),
  }
}

async function queryAnkiNames(request: ConnectedAppQueryRequest): Promise<string[] | null> {
  const result = await sendMessage("queryConnectedApp", { request }).catch(() => null)
  return result?.ok ? result.names : null
}

/**
 * The note type name for a new Anki setup, checked against the connected Anki
 * (`pickNewAnkiModelName`). Anki not answering: `baseName`, unchecked.
 */
export async function resolveNewAnkiModelName(
  baseName: string,
  fields: readonly string[],
): Promise<string> {
  const models = await queryAnkiNames({ app: "anki", query: "models" })
  if (!models) return baseName
  return pickNewAnkiModelName(baseName, fields, models, (modelName) =>
    queryAnkiNames({ app: "anki", query: "modelFields", modelName }),
  )
}

/** A new Anki setup for the action, its note type name checked against the connected Anki. */
export async function createNewAnkiSettings(
  action: Pick<SelectionToolbarCustomAction, "name" | "outputSchema">,
) {
  const anki = createDefaultAnkiSettings(action, getAnkiDefaultNames(action.name))
  const modelName = await resolveNewAnkiModelName(anki.modelName, anki.createdModelFields ?? [])
  return { ...anki, modelName }
}

/** Says why an app couldn't be turned on for an action. */
export function showTurnOnFailedToast(error: unknown) {
  const failure = error instanceof ConnectedAppRequestError ? error.error : null
  toastManager.add({
    type: "error",
    title:
      failure?.kind === "rejected" && failure.message
        ? i18n.t("connectedApps.settings.maimemo.turnOnRefused", [failure.message])
        : i18n.t("connectedApps.settings.maimemo.turnOnFailed"),
  })
}

export function useTurnedOnSettings() {
  return async (
    action: SelectionToolbarCustomAction,
    app: ConnectedAppId,
    _wordFieldId?: string,
  ): Promise<Partial<SelectionToolbarCustomAction> | null> => {
    if (app === "anki") {
      return {
        anki: action.anki ? { ...action.anki, enabled: true } : await createNewAnkiSettings(action),
      }
    }
    return null
  }
}

/** Changes to actions and connections made from the Connected apps section. */
export function useConnectedAppChanges() {
  const store = useStore()
  const patchAction = useSetAtom(patchActionConfigAtom)
  const writeConfig = useSetAtom(writeConfigAtom)
  const turnedOnSettings = useTurnedOnSettings()

  const findAction = (actionId: string) =>
    findSelectionToolbarAction(store.get(configFieldsAtomMap.selectionToolbar), actionId)

  const turnOn = async (
    actionId: string,
    app: ConnectedAppId,
    wordFieldId?: string,
  ): Promise<"on" | "needs_word_field" | "failed"> => {
    const action = findAction(actionId)
    if (!action) return "failed"
    let changes: Partial<SelectionToolbarCustomAction> | null
    try {
      changes = await turnedOnSettings(action, app, wordFieldId)
    } catch (error) {
      showTurnOnFailedToast(error)
      return "failed"
    }
    if (!changes) return "needs_word_field"
    await patchAction({ id: actionId, changes })
    return "on"
  }

  const turnOff = async (actionId: string, app: ConnectedAppId) => {
    const action = findAction(actionId)
    if (!action) return
    const { anki, maimemo, saveDestination } = withConnectedAppTurnedOff(action, app)
    await patchAction({ id: actionId, changes: { anki, maimemo, saveDestination } })
  }

  const setDefault = async (actionId: string, destination: SaveDestination) => {
    await patchAction({ id: actionId, changes: { saveDestination: destination } })
  }

  /** Leaves out (doesn't save) the fields Anki has no decision for yet. */
  const skipUndecidedAnki = async (actionId: string) => {
    const action = findAction(actionId)
    if (!action?.anki) return
    await patchAction({
      id: actionId,
      changes: { anki: withUndecidedAnkiFieldsSkipped(action, action.anki) },
    })
  }

  const disconnect = async (app: ConnectedAppId) => {
    await writeConfig((current) => {
      let selectionToolbar = current.selectionToolbar
      for (const action of getSelectionToolbarActions(selectionToolbar)) {
        if (action.saveDestination === app) {
          selectionToolbar = replaceSelectionToolbarAction(selectionToolbar, {
            ...action,
            saveDestination: "notebase",
          })
        }
      }
      if (app !== "anki") return { selectionToolbar }
      const connectedApps = {
        ...current.connectedApps,
        anki: { ...current.connectedApps.anki, connected: false },
      }
      return { selectionToolbar, connectedApps }
    })
  }

  return { turnOn, turnOff, setDefault, skipUndecidedAnki, disconnect }
}

/** What every list `useConnectedAppNames` reads is kept under. */
export const CONNECTED_APP_NAMES_QUERY_KEY = ["connected-app"] as const

/**
 * Names from a connected app for a picker: none until the app first answers.
 * A read that fails puts the query in error, with a ConnectedAppRequestError
 * that says why, and leaves in `data` the names an earlier read gave. Read
 * again, when old or failed, as the reader comes back to the window: told
 * that Anki can't be reached, they go and open it.
 */
export function useConnectedAppNames(request: ConnectedAppQueryRequest, enabled: boolean) {
  const queryClient = useQueryClient()

  // React Query reads again when the page comes into view. Focus alone, as
  // when Anki's window was in front of this one, needs its own listener.
  useEffect(() => {
    if (!enabled) return undefined
    const refetch = () => {
      void queryClient.refetchQueries(
        { queryKey: CONNECTED_APP_NAMES_QUERY_KEY, type: "active", stale: true },
        { cancelRefetch: false },
      )
    }
    window.addEventListener("focus", refetch)
    return () => window.removeEventListener("focus", refetch)
  }, [queryClient, enabled])

  return useQuery({
    queryKey: [...CONNECTED_APP_NAMES_QUERY_KEY, request],
    queryFn: async () => {
      const result = await sendMessage("queryConnectedApp", { request })
      if (!result.ok) throw new ConnectedAppRequestError(result.error)
      return result.names
    },
    enabled,
    retry: false,
    staleTime: 30_000,
    meta: { suppressToast: true },
  })
}
