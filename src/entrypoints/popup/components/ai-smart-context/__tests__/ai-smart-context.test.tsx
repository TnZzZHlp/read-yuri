// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import { fireEvent, render, screen } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { afterEach, describe, expect, it, vi } from "vitest"
import { AISmartContext } from ".."

const mocks = vi.hoisted(() => ({
  toastAdd: vi.fn<(toast: Record<string, any>) => string>(() => "toast"),
  toastClose: vi.fn<(id?: string) => void>(),
  openOptionsPage: vi.fn<(options: { route: string }) => Promise<void>>(async () => {}),
  statuses: [] as Array<{ featureKey: string; hasLLMProvider: boolean }>,
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: mocks.toastAdd, close: mocks.toastClose },
}))
vi.mock("@/utils/i18n", () => ({
  i18n: { t: (key: string, args?: string[]) => (args ? `${key}(${args.join("|")})` : key) },
  formatUiList: (items: string[]) => items.join("、"),
}))
vi.mock("@/utils/navigation", () => ({
  openOptionsPage: mocks.openOptionsPage,
}))
vi.mock("@/components/llm-providers/use-llm-feature-statuses", () => ({
  useLlmFeatureStatuses: () => mocks.statuses,
}))
vi.mock("@/components/help-tooltip", () => ({ HelpTooltip: () => null }))
vi.mock("@/utils/atoms/config", async () => {
  const jotai = await import("jotai")
  const pageTranslation = jotai.atom({ enableAIContentAware: false } as Config["pageTranslation"])
  return {
    configFieldsAtomMap: {
      pageTranslation: jotai.atom(
        (get) => get(pageTranslation),
        (get, set, patch: Partial<Config["pageTranslation"]>) =>
          set(pageTranslation, { ...get(pageTranslation), ...patch }),
      ),
    },
  }
})

const ON_LLM = [
  { featureKey: "pageTranslation", hasLLMProvider: true },
  { featureKey: "videoSubtitles", hasLLMProvider: true },
  { featureKey: "selectionTranslation", hasLLMProvider: true },
  { featureKey: "inputTranslation", hasLLMProvider: true },
]

function turnOn() {
  render(
    <Provider store={createStore()}>
      <AISmartContext />
    </Provider>,
  )
  const toggle = screen.getByRole("switch", { name: "popup.aiSmartContext" })
  fireEvent.click(toggle)
  return toggle
}

afterEach(() => {
  mocks.statuses = ON_LLM
  vi.clearAllMocks()
})

describe("AI Smart Context in the popup", () => {
  it("names features that run on no LLM, with the way to their settings", () => {
    mocks.statuses = [
      { featureKey: "pageTranslation", hasLLMProvider: false },
      { featureKey: "videoSubtitles", hasLLMProvider: false },
      { featureKey: "selectionTranslation", hasLLMProvider: true },
      { featureKey: "inputTranslation", hasLLMProvider: true },
    ]
    const toggle = turnOn()

    expect(toggle).toHaveAttribute("aria-checked", "true")
    const toast = mocks.toastAdd.mock.calls[0]![0]
    expect(toast).toMatchObject({
      type: "warning",
      title: "popup.aiSmartContextNotice.noLlm.title",
      description:
        "popup.aiSmartContextNotice.noLlm.description(options.apiProviders.featureProviders.features.pageTranslation、options.apiProviders.featureProviders.features.videoSubtitles)",
    })
    expect(toast.positionerProps).toBeUndefined()
    toast.actionProps.onClick()
    expect(mocks.openOptionsPage).toHaveBeenCalledWith({
      route: "/api-providers?section=ai-content-aware",
    })
  })

  it("says nothing when features all run on an LLM, nor on turning it off", () => {
    mocks.statuses = ON_LLM
    const toggle = turnOn()
    expect(toggle).toHaveAttribute("aria-checked", "true")
    expect(mocks.toastAdd).not.toHaveBeenCalled()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-checked", "false")
    expect(mocks.toastAdd).not.toHaveBeenCalled()
    expect(mocks.toastClose).toHaveBeenCalledTimes(1)
  })
})
