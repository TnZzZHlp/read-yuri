// @vitest-environment jsdom
import type { ReactNode } from "react"
import type { NoteSuggestionSessionResult } from "../use-note-suggestion"
import type { Config } from "@/types/config/config"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { storage } from "#imports"
import { ANALYTICS_SURFACE } from "@/types/analytics"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { i18n } from "@/utils/i18n"

const mocks = vi.hoisted(() => ({
  sendMessage: vi.fn<(...args: any[]) => any>(),
  toastAdd: vi.fn<(...args: any[]) => any>(),
  track: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: (...args: any[]) => mocks.sendMessage(...args),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: mocks.toastAdd, close: vi.fn<(...args: any[]) => any>() },
}))

vi.mock("@/utils/note-suggestion/analytics", () => ({
  trackNoteSuggestionEvent: (...args: any[]) => mocks.track(...args),
}))

const { NoteSuggestionCard } = await import("../note-suggestion-card")

function wrapper(store: ReturnType<typeof createStore>) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <Provider store={store}>{children}</Provider>
  }
}

function createAction(
  overrides: Partial<SelectionToolbarCustomAction> = {},
): SelectionToolbarCustomAction {
  return {
    id: "save-action",
    name: "Dictionary",
    enabled: true,
    icon: "tabler:book-2",
    providerId: "openai-default",
    systemPrompt: "system",
    prompt: "prompt",
    outputSchema: [
      {
        id: "field-term",
        name: "Term",
        type: "string",
        description: "",
      },
      {
        id: "field-definition",
        name: "Definition",
        type: "string",
        description: "",
      },
    ],
    anki: {
      enabled: true,
      deckName: "Read Yuri",
      modelName: "Basic",
      mappings: [
        { fieldId: "field-term", ankiField: "Front" },
        { fieldId: "field-definition", ankiField: "Back" },
      ],
    },
    ...overrides,
  }
}

function createSuggestion(
  actionSnapshot: SelectionToolbarCustomAction,
  notes: Array<Record<string, string | number | null>> = [
    { Term: "ephemeral", Definition: "lasting a very short time" },
  ],
): NoteSuggestionSessionResult {
  return {
    sessionKey: "session-1",
    validated: {
      notes,
      summaryFieldName: "Definition",
    },
    actionSnapshot,
    firedAt: 100,
    analyticsProvider: { provider: "openai", backend_kind: "llm" },
  }
}

function createStoreWithAction(action?: SelectionToolbarCustomAction) {
  const store = createStore()
  const config = structuredClone(DEFAULT_CONFIG)
  config.selectionToolbar.customActions = action ? [action] : []
  config.selectionToolbar.noteSuggestion.actionId = action?.id ?? "default-dictionary"
  config.connectedApps.anki.connected = true
  store.set(configAtom, config)
  return store
}

const PAGE_ORIGIN = {
  kind: "webpage",
  url: "https://example.com/article",
  title: "An article",
} as const

function renderCard(
  store: ReturnType<typeof createStore>,
  actionSnapshot: SelectionToolbarCustomAction,
  notes?: Array<Record<string, string | number | null>>,
) {
  return render(
    <NoteSuggestionCard
      suggestion={createSuggestion(actionSnapshot, notes)}
      markShownOnce={() => false}
      noteOrigin={PAGE_ORIGIN}
      feature="selectionToolbar.translate.noteSuggestion"
      surface={ANALYTICS_SURFACE.SELECTION_TOOLBAR}
    />,
    { wrapper: wrapper(store) },
  )
}

function clickSave() {
  fireEvent.click(screen.getByRole("button", { name: i18n.t("noteSuggestion.save") }))
}

describe("NoteSuggestionCard", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.sendMessage.mockImplementation(async (type: string) =>
      type === "saveToConnectedApp" ? { ok: true, saved: 1, duplicates: 0 } : undefined,
    )
  })

  it("saves to the action's default app, and says so", async () => {
    mocks.sendMessage.mockImplementation(async (type: string) =>
      type === "saveToConnectedApp" ? { ok: true, saved: 1, duplicates: 0 } : undefined,
    )
    const action = createAction({
      saveDestination: "anki",
      anki: {
        enabled: true,
        deckName: "Read Yuri",
        modelName: "Basic",
        mappings: [
          { fieldId: "field-term", ankiField: "Front" },
          { fieldId: "field-definition", ankiField: "Back" },
        ],
      },
    })
    const store = createStoreWithAction(action)
    const config = store.get(configAtom)
    store.set(configAtom, {
      ...config,
      connectedApps: {
        ...config.connectedApps,
        anki: { ...config.connectedApps.anki, connected: true },
      },
    })
    await storage.setItem("local:config", store.get(configAtom))
    renderCard(store, action)

    expect(screen.getByText(i18n.t("noteSuggestion.description.anki"))).toBeInTheDocument()
    clickSave()

    await waitFor(() =>
      expect(mocks.sendMessage).toHaveBeenCalledWith("saveToConnectedApp", {
        payload: expect.objectContaining({
          app: "anki",
          deckName: "Read Yuri",
          notes: [{ fields: { Front: "ephemeral", Back: "lasting a very short time" } }],
        }),
      }),
    )
    expect(
      await screen.findByRole("button", { name: i18n.t("noteSuggestion.savedTo.anki") }),
    ).toBeDisabled()
  })

  // The hub shows the same card: Save goes to the action's default app there too, and the save
  // counts as the hub's.
  it("saves to the action's default app from the translation hub", async () => {
    mocks.sendMessage.mockImplementation(async (type: string) =>
      type === "saveToConnectedApp" ? { ok: true, saved: 1, duplicates: 0 } : undefined,
    )
    const action = createAction({
      saveDestination: "anki",
      anki: {
        enabled: true,
        deckName: "Read Yuri",
        modelName: "Basic",
        mappings: [
          { fieldId: "field-term", ankiField: "Front" },
          { fieldId: "field-definition", ankiField: "Back" },
        ],
      },
    })
    const store = createStoreWithAction(action)
    const config = store.get(configAtom)
    store.set(configAtom, {
      ...config,
      connectedApps: {
        ...config.connectedApps,
        anki: { ...config.connectedApps.anki, connected: true },
      },
    })
    await storage.setItem("local:config", store.get(configAtom))
    render(
      <NoteSuggestionCard
        suggestion={createSuggestion(action)}
        markShownOnce={() => false}
        noteOrigin={null}
        feature="translationHub.noteSuggestion"
        surface={ANALYTICS_SURFACE.TRANSLATION_HUB}
      />,
      { wrapper: wrapper(store) },
    )

    expect(screen.getByText(i18n.t("noteSuggestion.description.anki"))).toBeInTheDocument()
    clickSave()

    expect(
      await screen.findByRole("button", { name: i18n.t("noteSuggestion.savedTo.anki") }),
    ).toBeDisabled()
    expect(mocks.sendMessage).toHaveBeenCalledWith("saveToConnectedApp", {
      payload: expect.objectContaining({
        app: "anki",
        notes: [{ fields: { Front: "ephemeral", Back: "lasting a very short time" } }],
      }),
    })
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      "trackFeatureUsedEvent",
      expect.objectContaining({
        feature: "note_save",
        action_id: "save_completed",
        surface: ANALYTICS_SURFACE.TRANSLATION_HUB,
        save_source: "note_suggestion",
        destination: "anki",
      }),
    )
  })

  it("says which notes didn't go into Anki", async () => {
    mocks.sendMessage.mockImplementation(async (type: string) =>
      type === "saveToConnectedApp"
        ? {
            ok: true,
            saved: 1,
            duplicates: 0,
            notSaved: {
              noteIndexes: [1],
              error: { kind: "rejected", reason: "empty_field", fieldName: "Front" },
            },
          }
        : undefined,
    )
    const action = createAction({
      saveDestination: "anki",
      anki: {
        enabled: true,
        deckName: "Read Yuri",
        modelName: "Basic",
        mappings: [{ fieldId: "field-term", ankiField: "Front" }],
      },
    })
    const store = createStoreWithAction(action)
    await storage.setItem("local:config", store.get(configAtom))
    const notes = [
      { Term: "ephemeral", Definition: "lasting a very short time" },
      { Term: "", Definition: "no term" },
    ]
    const translate = vi.spyOn(i18n, "t")
    renderCard(store, action, notes)

    clickSave()
    await waitFor(() =>
      expect(mocks.toastAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "warning",
          title: "connectedApps.toast.anki.partlySaved",
          description: "connectedApps.toast.anki.emptyFieldDescription",
        }),
      ),
    )
    expect(translate).toHaveBeenCalledWith("connectedApps.toast.anki.partlySaved", ["1"])
    expect(
      await screen.findByRole("button", { name: i18n.t("noteSuggestion.savedTo.anki") }),
    ).toBeDisabled()
  })

  // The hub passes one that says no while the card is out of sight, and a new one once it is in
  // sight.
  it("counts itself shown when markShownOnce agrees, asking again when it changes", () => {
    const action = createAction()
    const store = createStoreWithAction(action)
    const suggestion = createSuggestion(action)
    const card = (markShownOnce: (sessionKey: string) => boolean) => (
      <NoteSuggestionCard
        suggestion={suggestion}
        markShownOnce={markShownOnce}
        noteOrigin={null}
        feature="translationHub.noteSuggestion"
        surface={ANALYTICS_SURFACE.TRANSLATION_HUB}
      />
    )
    const shown = expect.objectContaining({ action_id: "suggestion_shown" })
    const { rerender } = render(
      card(() => false),
      { wrapper: wrapper(store) },
    )

    expect(mocks.track).not.toHaveBeenCalledWith(shown)

    rerender(card(() => true))

    expect(mocks.track).toHaveBeenCalledWith(shown)
  })

  it("saves through the same action after it is disabled", async () => {
    const snapshot = createAction({ enabled: true })
    const liveAction = createAction({ enabled: false })
    const store = createStoreWithAction(liveAction)
    renderCard(store, snapshot)

    clickSave()

    await waitFor(() =>
      expect(mocks.sendMessage).toHaveBeenCalledWith("saveToConnectedApp", {
        payload: expect.objectContaining({
          app: "anki",
          deckName: "Read Yuri",
          notes: [{ fields: { Front: "ephemeral", Back: "lasting a very short time" } }],
        }),
      }),
    )
  })

  it.each([
    ["saved", { ok: true, saved: 1, duplicates: 0 }],
    ["failed", { ok: false, error: { kind: "unavailable", reason: "not_running" } }],
  ] as const)("records the acceptance on click even when the save ends %s", async (_label, res) => {
    mocks.sendMessage.mockImplementation(async (type: string) =>
      type === "saveToConnectedApp" ? res : undefined,
    )
    const action = createAction()
    renderCard(createStoreWithAction(action), action)

    clickSave()

    await waitFor(() =>
      expect(mocks.sendMessage).toHaveBeenCalledWith("saveToConnectedApp", expect.anything()),
    )
    expect(mocks.track).toHaveBeenCalledWith(
      expect.objectContaining({ action_id: "suggestion_accepted", action_name: action.name }),
    )
  })

  it("records one acceptance per suggestion when a failed save is retried", async () => {
    let attempt = 0
    mocks.sendMessage.mockImplementation(async (type: string) => {
      if (type !== "saveToConnectedApp") return undefined
      attempt += 1
      return attempt === 1
        ? { ok: false, error: { kind: "unavailable", reason: "not_running" } }
        : { ok: true, saved: 1, duplicates: 0 }
    })
    const action = createAction()
    const store = createStoreWithAction(action)
    await storage.setItem("local:config", store.get(configAtom))
    renderCard(store, action)

    clickSave()
    await waitFor(() => expect(attempt).toBe(1))
    clickSave()
    await waitFor(() => expect(attempt).toBe(2))

    const acceptances = mocks.track.mock.calls.filter(
      ([event]) => event.action_id === "suggestion_accepted",
    )
    expect(acceptances).toHaveLength(1)
  })

  it("records no acceptance for a stale suggestion", async () => {
    renderCard(createStoreWithAction(), createAction())

    clickSave()

    await waitFor(() => expect(mocks.toastAdd).toHaveBeenCalledTimes(1))
    expect(mocks.track).not.toHaveBeenCalledWith(
      expect.objectContaining({ action_id: "suggestion_accepted" }),
    )
  })

  it("selects every suggested note by default and saves only the checked notes", async () => {
    const action = createAction()
    const store = createStoreWithAction(action)
    renderCard(store, action, [
      { Term: "ephemeral", Definition: "lasting a very short time" },
      { Term: "transient", Definition: "not permanent" },
    ])

    const checkboxes = screen.getAllByRole("checkbox")
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[0]).toBeChecked()
    expect(checkboxes[1]).toBeChecked()
    expect(checkboxes[0]?.closest('[data-slot="field-label"]')?.firstElementChild).toHaveAttribute(
      "data-slot",
      "field",
    )

    fireEvent.click(screen.getByRole("checkbox", { name: /transient/ }))
    clickSave()

    await waitFor(() =>
      expect(mocks.sendMessage).toHaveBeenCalledWith("saveToConnectedApp", {
        payload: expect.objectContaining({
          app: "anki",
          notes: [{ fields: { Front: "ephemeral", Back: "lasting a very short time" } }],
        }),
      }),
    )
  })

  it("marks the suggestion stale when its action was deleted", async () => {
    const snapshot = createAction()
    const store = createStoreWithAction()
    renderCard(store, snapshot)

    clickSave()

    await waitFor(() =>
      expect(mocks.toastAdd).toHaveBeenCalledWith({
        type: "error",
        title: i18n.t("noteSuggestion.staleSuggestion"),
      }),
    )
    expect(mocks.sendMessage).not.toHaveBeenCalledWith("saveToConnectedApp", expect.anything())
  })

  it("marks the suggestion stale when the action schema changed", async () => {
    const snapshot = createAction()
    const liveAction = createAction({
      outputSchema: [
        {
          id: "field-word",
          name: "Word",
          type: "string",
          description: "",
        },
      ],
    })
    const store = createStoreWithAction(liveAction)
    renderCard(store, snapshot)

    clickSave()

    await waitFor(() => expect(mocks.toastAdd).toHaveBeenCalledTimes(1))
    expect(mocks.sendMessage).not.toHaveBeenCalledWith("saveToConnectedApp", expect.anything())
  })

  it("uses the live action when identity, provider, and connection changed but schema did not", async () => {
    const snapshot = createAction()
    const liveAction = createAction({
      name: "Live Dictionary",
      providerId: "new-provider",
      anki: {
        enabled: true,
        deckName: "Live Deck",
        modelName: "Basic",
        mappings: [
          { fieldId: "field-term", ankiField: "Front" },
          { fieldId: "field-definition", ankiField: "Back" },
        ],
      },
    })
    const store = createStoreWithAction(liveAction)
    renderCard(store, snapshot)

    clickSave()

    await waitFor(() =>
      expect(mocks.sendMessage).toHaveBeenCalledWith("saveToConnectedApp", {
        payload: expect.objectContaining({
          app: "anki",
          deckName: "Live Deck",
        }),
      }),
    )
  })

  it("preserves the selected action when toggling Note suggestion", async () => {
    const action = createAction()
    const store = createStoreWithAction(action)
    await storage.setItem("local:config", store.get(configAtom))
    renderCard(store, action)

    fireEvent.click(screen.getByRole("switch"))

    const expectedNoteSuggestion = {
      enabled: false,
      actionId: action.id,
      providerId: DEFAULT_CONFIG.selectionToolbar.noteSuggestion.providerId,
    }
    await waitFor(() => {
      expect(store.get(configAtom).selectionToolbar.noteSuggestion).toEqual(expectedNoteSuggestion)
    })
    await waitFor(async () => {
      expect(
        (await storage.getItem<Config>("local:config"))?.selectionToolbar.noteSuggestion,
      ).toEqual(expectedNoteSuggestion)
    })
    await storage.removeItem("local:config")
  })
})
