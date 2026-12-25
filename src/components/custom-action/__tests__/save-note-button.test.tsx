// @vitest-environment jsdom
import type { NoteOriginInput } from "@read-frog/definitions"
import type { SurfaceByFeature } from "@/types/analytics"
import type { Config } from "@/types/config/config"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { ANKI_ORIGIN_FIELD_ID } from "@/types/config/connected-apps"
import { configAtom, configFieldsAtomMap } from "@/utils/atoms/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { formatUiList, i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { buildConnectedAppRoute, buildCustomActionOptionsRoute } from "@/utils/navigation"
import { SaveNoteButton } from "../save-note-button"

const toastManagerMock = vi.hoisted(() => ({
  add: vi.fn<(...args: any[]) => any>(),
  close: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: toastManagerMock,
}))

function cloneConfig(config: Config): Config {
  return JSON.parse(JSON.stringify(config)) as Config
}

function createAction(): SelectionToolbarCustomAction {
  return {
    id: "action-1",
    name: "Summarize",
    icon: "tabler:sparkles",
    providerId: "provider-1",
    systemPrompt: "system",
    prompt: "prompt",
    outputSchema: [
      {
        id: "field-summary",
        name: "summary",
        type: "string",
        description: "",
      },
    ],
  }
}

function renderButton(
  config: Config,
  action: SelectionToolbarCustomAction,
  {
    failed = false,
    surface = "selection_toolbar",
    getNoteOrigin,
    onSave,
  }: {
    failed?: boolean
    surface?: SurfaceByFeature["note_save"]
    getNoteOrigin?: () => NoteOriginInput | null
    onSave?: (outcome: string) => void
  } = {},
) {
  const store = createStore()
  store.set(configAtom, config)
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
      },
    },
  })
  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <SaveNoteButton
          action={action}
          failed={failed}
          isRunning={false}
          result={{ summary: "A short summary" }}
          surface={surface}
          getNoteOrigin={getNoteOrigin}
          onSave={onSave}
        />
      </Provider>
    </QueryClientProvider>,
  )
  return { ...rendered, store, queryClient }
}

describe("saveNoteButton with AnkiConnect", () => {
  const ankiSettings = {
    enabled: true,
    deckName: "Read Yuri",
    modelName: "Read Yuri · Summarize",
    createdModelFields: ["summary"],
    mappings: [{ fieldId: "field-summary", ankiField: "summary" }],
    skippedFieldIds: [ANKI_ORIGIN_FIELD_ID],
  }

  // Stored too: the config atom reads storage again once mounted.
  async function configWithApps(ankiConnected: boolean) {
    const config = cloneConfig(DEFAULT_CONFIG)
    config.connectedApps.anki.connected = ankiConnected
    await fakeBrowser.storage.local.set({ [CONFIG_STORAGE_KEY]: config })
    return config
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    toastManagerMock.add.mockReset().mockReturnValue("toast-id")
    toastManagerMock.close.mockReset()
    await fakeBrowser.storage.local.clear()
  })

  it("renders nothing when Anki is not connected", async () => {
    const action = { ...createAction(), saveDestination: "anki" as const, anki: ankiSettings }
    const config = await configWithApps(false)

    renderButton(config, action)

    expect(screen.queryByRole("button", { name: i18n.t("connectedApps.saveTo.anki") })).toBeNull()
  })

  it("saves to Anki directly", async () => {
    const action = { ...createAction(), saveDestination: "anki" as const, anki: ankiSettings }
    const config = await configWithApps(true)
    vi.mocked(sendMessage).mockImplementation((async (type: string) =>
      type === "saveToConnectedApp"
        ? { ok: true, saved: 1, duplicates: 0 }
        : undefined) as unknown as typeof sendMessage)

    renderButton(config, action)
    fireEvent.click(screen.getByRole("button", { name: i18n.t("connectedApps.saveTo.anki") }))

    await waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith("saveToConnectedApp", {
        payload: {
          app: "anki",
          deckName: "Read Yuri",
          modelName: "Read Yuri · Summarize",
          createModelFields: ["summary"],
          requiredFields: ["summary"],
          notes: [{ fields: { summary: "A short summary" } }],
        },
      }),
    )
    await waitFor(() =>
      expect(toastManagerMock.add).toHaveBeenCalledWith(
        expect.objectContaining({ type: "success", title: "connectedApps.toast.anki.saved" }),
      ),
    )
  })

  it("tells the panel when a retry from the toast saves after all", async () => {
    const action = { ...createAction(), saveDestination: "anki" as const, anki: ankiSettings }
    const answers = [
      { ok: false, error: { kind: "unavailable", reason: "not_running" } },
      { ok: true, saved: 1, duplicates: 0 },
    ]
    vi.mocked(sendMessage).mockImplementation((async (type: string) =>
      type === "saveToConnectedApp" ? answers.shift() : undefined) as unknown as typeof sendMessage)
    const onSave = vi.fn<(outcome: string) => void>()

    renderButton(await configWithApps(true), action, { onSave })
    fireEvent.click(screen.getByRole("button", { name: i18n.t("connectedApps.saveTo.anki") }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("failed"))
    const failure = toastManagerMock.add.mock.calls.find(
      ([toast]) => toast.title === "connectedApps.toast.anki.unavailable",
    )?.[0] as { actionProps: { onClick: () => void } }
    failure.actionProps.onClick()

    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith("saved"))
    expect(toastManagerMock.close).toHaveBeenCalled()
    expect(answers).toHaveLength(0)
  })

  it("names the fields a save to Anki left out, and leaves them out for good when asked", async () => {
    const action = {
      ...createAction(),
      outputSchema: [
        ...createAction().outputSchema,
        { id: "field-tips", name: "tips", type: "string" as const, description: "" },
      ],
      saveDestination: "anki" as const,
      anki: ankiSettings,
    }
    const config = await configWithApps(true)
    config.selectionToolbar.customActions = [action]
    await fakeBrowser.storage.local.set({ [CONFIG_STORAGE_KEY]: config })
    vi.mocked(sendMessage).mockImplementation((async (type: string) =>
      type === "saveToConnectedApp"
        ? { ok: true, saved: 1, duplicates: 0 }
        : undefined) as unknown as typeof sendMessage)

    const { store } = renderButton(config, action)
    fireEvent.click(screen.getByRole("button", { name: i18n.t("connectedApps.saveTo.anki") }))

    await waitFor(() =>
      expect(toastManagerMock.add).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "warning",
          title: "connectedApps.toast.anki.savedUndecided",
          description: formatUiList(["tips"]),
        }),
      ),
    )
    const warning = toastManagerMock.add.mock.calls.at(-1)![0] as {
      actionProps: { children: string; onClick: () => void }
      data: { secondaryActions: Array<{ children: string; onClick: () => void }> }
    }
    expect(warning.actionProps.children).toBe("connectedApps.toast.skipUndecided")
    expect(warning.data.secondaryActions.map((button) => button.children)).toEqual([
      "connectedApps.toast.goConfigure",
    ])

    warning.data.secondaryActions[0]!.onClick()
    expect(sendMessage).toHaveBeenCalledWith("openOptionsPage", {
      route: buildCustomActionOptionsRoute(action.id, { tab: "save", card: "anki" }),
    })

    warning.actionProps.onClick()
    await waitFor(() =>
      expect(
        store.get(configFieldsAtomMap.selectionToolbar).customActions[0]?.anki?.skippedFieldIds,
      ).toEqual([ANKI_ORIGIN_FIELD_ID, "field-tips"]),
    )
  })

  it("says what to map when nothing goes into Anki's first field, and links to the mapping", async () => {
    const action = { ...createAction(), saveDestination: "anki" as const, anki: ankiSettings }
    vi.mocked(sendMessage).mockImplementation((async (type: string) =>
      type === "saveToConnectedApp"
        ? {
            ok: false,
            error: {
              kind: "needs_setup",
              reason: "first_field_unmapped",
              modelName: "Basic",
              fieldName: "Front",
            },
          }
        : undefined) as unknown as typeof sendMessage)

    // The test i18n drops substitutions: the field name is read off the call.
    const translate = vi.spyOn(i18n, "t")
    renderButton(await configWithApps(true), action)
    fireEvent.click(screen.getByRole("button", { name: i18n.t("connectedApps.saveTo.anki") }))

    await waitFor(() =>
      expect(toastManagerMock.add).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "error",
          title: "connectedApps.toast.anki.firstFieldUnmapped",
          actionProps: expect.objectContaining({ children: "connectedApps.toast.goSettings" }),
        }),
      ),
    )
    const failure = toastManagerMock.add.mock.calls.at(-1)![0] as {
      description: string
      actionProps: { onClick: () => void }
    }
    expect(failure.description).toBe("connectedApps.toast.anki.firstFieldUnmappedDescription")
    expect(translate).toHaveBeenCalledWith(
      "connectedApps.toast.anki.firstFieldUnmappedDescription",
      ["Front"],
    )
    failure.actionProps.onClick()
    expect(sendMessage).toHaveBeenCalledWith("openOptionsPage", {
      route: buildCustomActionOptionsRoute(action.id, { tab: "save", card: "anki" }),
    })
  })

  it("says a stopped Anki is not running, and offers to retry or check its address", async () => {
    const action = { ...createAction(), saveDestination: "anki" as const, anki: ankiSettings }
    vi.mocked(sendMessage).mockResolvedValue({
      ok: false,
      error: { kind: "unavailable", reason: "not_running" },
    })

    renderButton(await configWithApps(true), action)
    fireEvent.click(screen.getByRole("button", { name: i18n.t("connectedApps.saveTo.anki") }))

    await waitFor(() =>
      expect(toastManagerMock.add).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "error",
          title: "connectedApps.toast.anki.unavailable",
          actionProps: expect.objectContaining({ children: "connectedApps.toast.retry" }),
        }),
      ),
    )

    // Anki may be at another address: the settings of the connection, not the action's.
    const failure = toastManagerMock.add.mock.calls.at(-1)![0] as {
      data: { secondaryActions: Array<{ onClick: () => void }> }
    }
    failure.data.secondaryActions[0]!.onClick()
    expect(sendMessage).toHaveBeenCalledWith("openOptionsPage", {
      route: buildConnectedAppRoute("anki"),
    })
  })

  it("keeps the button disabled when the run failed", async () => {
    const action = { ...createAction(), saveDestination: "anki" as const, anki: ankiSettings }
    renderButton(await configWithApps(true), action, { failed: true })

    expect(screen.getByRole("button", { name: i18n.t("connectedApps.saveTo.anki") })).toBeDisabled()
  })
})
