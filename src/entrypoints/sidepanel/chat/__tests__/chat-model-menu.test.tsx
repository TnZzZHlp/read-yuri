// @vitest-environment jsdom
import type { ProviderConfig } from "@read-frog/providers"
import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ChatModelMenu } from "../chat-model-menu"

const OWN_OPENAI: ProviderConfig = {
  id: "openai-default",
  name: "OpenAI",
  enabled: true,
  provider: "openai",
  model: { model: "gpt-5.4-mini", isCustomModel: false, customModel: null },
}

const OWN_ANTHROPIC: ProviderConfig = {
  id: "anthropic-default",
  name: "Anthropic",
  enabled: true,
  provider: "anthropic",
  model: { model: "claude-haiku-4-5", isCustomModel: false, customModel: null },
}

const state = vi.hoisted(() => ({
  providerId: "",
  setProviderId: (_id: string) => {},
}))

vi.mock("@/components/llm-providers/use-feature-providers", () => ({
  useFeatureProvider: () => {
    const providers: ProviderSelectorOption[] = [OWN_OPENAI, OWN_ANTHROPIC]
    return { providers, providerId: state.providerId, setProviderId: state.setProviderId }
  },
}))

vi.mock("@/components/providers/theme-provider", () => ({
  useTheme: () => ({ theme: "light" }),
}))

vi.mock("@/utils/content-script/background-asset-url", () => ({
  resolveContentScriptAssetBlob: vi.fn<(url: string) => Promise<Blob | null>>(),
  shouldProxyAssetUrl: () => false,
}))

vi.mock("@/utils/i18n", () => ({
  i18n: {
    t: (key: string, values?: Array<string | number>) =>
      values ? `${key}:${values.join("|")}` : key,
  },
  formatUiAlternatives: (items: readonly string[]) => items.join(" or "),
}))

class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderMenu(providerId: string) {
  state.providerId = providerId
  render(
    <Provider store={createStore()}>
      <ChatModelMenu />
    </Provider>,
  )
}

describe("ChatModelMenu", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", NoopResizeObserver)
    state.setProviderId = vi.fn<(id: string) => void>()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("opens from the keyboard on the checked model, as the select did", async () => {
    renderMenu(OWN_OPENAI.id)
    const trigger = screen.getByRole("button", { expanded: false })
    act(() => trigger.focus())
    await act(async () => {
      fireEvent.keyDown(trigger, { key: "ArrowDown" })
    })
    const openai = await screen.findByRole("menuitemradio", { name: /^OpenAI/ })
    await waitFor(() => expect(document.activeElement).toBe(openai))
    // It stays there, highlighted, and the arrow keys go on from it.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(document.activeElement).toBe(openai)
    expect(openai.hasAttribute("data-highlighted")).toBe(true)
    await act(async () => {
      fireEvent.keyDown(openai, { key: "ArrowDown" })
    })
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("menuitemradio", { name: /^Anthropic/ }),
      ),
    )
  })

  it("asks to choose again when the stored model is not one of the options", async () => {
    renderMenu("deleted-provider")
    expect(screen.getByRole("button", { expanded: false }).textContent).toContain(
      "configReference.reselect",
    )
  })
})
