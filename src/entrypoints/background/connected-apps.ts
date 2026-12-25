import type { ConnectedAppsConfig } from "@/types/config/connected-apps"
import type {
  ConnectedAppError,
  ConnectedAppProbeRequest,
  ConnectedAppProbeResult,
  ConnectedAppQueryRequest,
  ConnectedAppQueryResult,
  ConnectedAppRequestDeps,
  ConnectedAppSavePayload,
  ConnectedAppSaveResult,
} from "@/utils/connected-apps/types"
import { getLocalConfig } from "@/utils/config/storage"
import {
  ANKI_SAVE_REQUEST_TIMEOUT_MS,
  listAnkiDecks,
  listAnkiModelFields,
  listAnkiModels,
  probeAnki,
  saveAnkiNotes,
} from "@/utils/connected-apps/anki/client"
import { ConnectedAppRequestError } from "@/utils/connected-apps/types"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { createLogger } from "@/utils/logging/logger"
import { onMessage } from "@/utils/message"

const log = createLogger("connected-apps")

const deps: ConnectedAppRequestDeps = { fetch: (...args) => globalThis.fetch(...args) }
const ankiSaveDeps: ConnectedAppRequestDeps = { ...deps, timeoutMs: ANKI_SAVE_REQUEST_TIMEOUT_MS }

async function readConnectedApps(): Promise<ConnectedAppsConfig> {
  return (await getLocalConfig())?.connectedApps ?? DEFAULT_CONFIG.connectedApps
}

const NOT_CONNECTED: ConnectedAppError = { kind: "needs_setup", reason: "not_connected" }

function toError(error: unknown): ConnectedAppError {
  if (error instanceof ConnectedAppRequestError) return error.error
  return {
    kind: "unavailable",
    reason: "unknown",
    message: error instanceof Error ? error.message : String(error),
  }
}

export async function saveToConnectedApp(
  payload: ConnectedAppSavePayload,
): Promise<ConnectedAppSaveResult> {
  const apps = await readConnectedApps()
  try {
    if (payload.app === "anki") {
      if (!apps.anki.connected) return { ok: false, error: NOT_CONNECTED }
      return await saveAnkiNotes(
        ankiSaveDeps,
        { url: apps.anki.url, key: apps.anki.secretKey },
        payload,
      )
    }
    return { ok: false, error: NOT_CONNECTED }
  } catch (error) {
    const failure = toError(error)
    log.warn("Save to connected app failed", {
      app: payload.app,
      kind: failure.kind,
      reason: failure.reason,
      status: failure.status,
      code: failure.code,
    })
    return { ok: false, error: failure }
  }
}

export async function probeConnectedApp(
  request: ConnectedAppProbeRequest,
): Promise<ConnectedAppProbeResult> {
  try {
    await probeAnki(deps, { url: request.url, key: request.secretKey || undefined })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: toError(error) }
  }
}

export async function queryConnectedApp(
  request: ConnectedAppQueryRequest,
): Promise<ConnectedAppQueryResult> {
  const apps = await readConnectedApps()
  const connection = { url: apps.anki.url, key: apps.anki.secretKey }
  try {
    if (request.query === "decks") return { ok: true, names: await listAnkiDecks(deps, connection) }
    if (request.query === "models") {
      return { ok: true, names: await listAnkiModels(deps, connection) }
    }
    return { ok: true, names: await listAnkiModelFields(deps, connection, request.modelName) }
  } catch (error) {
    return { ok: false, error: toError(error) }
  }
}

export function setupConnectedAppsHandlers() {
  onMessage("saveToConnectedApp", ({ data }) => saveToConnectedApp(data.payload))
  onMessage("probeConnectedApp", ({ data }) => probeConnectedApp(data))
  onMessage("queryConnectedApp", ({ data }) => queryConnectedApp(data.request))
}
