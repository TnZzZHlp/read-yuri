// @vitest-environment jsdom
import type { ProviderConfig } from "@read-frog/providers"
import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { TooltipProvider } from "@/components/ui/base-ui/tooltip"
import ProviderSelector from "../provider-selector"

vi.mock("@/utils/content-script/background-asset-url", () => ({
  resolveContentScriptAssetBlob: vi.fn<(url: string) => Promise<Blob | null>>(),
  shouldProxyAssetUrl: () => false,
}))

vi.mock("@/components/providers/theme-provider", () => ({
  useTheme: () => ({ theme: "light" }),
}))

vi.mock("@/utils/i18n", () => ({
  i18n: {
    t: (key: string, values?: Array<string | number>) =>
      values ? `${key}:${values.join("|")}` : key,
  },
}))

const OWN_OPENAI: ProviderConfig = {
  id: "openai-default",
  name: "OpenAI",
  enabled: true,
  provider: "openai",
  model: { model: "gpt-5.4-mini", isCustomModel: false, customModel: null },
}

function renderSelector(
  value: string,
  onChange = vi.fn<(id: string) => void>(),
  providers: ProviderSelectorOption[] = [OWN_OPENAI],
) {
  render(
    <TooltipProvider>
      <ProviderSelector
        providers={providers}
        value={value}
        onChange={onChange}
        placeholder="Pick a provider"
      />
    </TooltipProvider>,
  )
  return onChange
}

describe("ProviderSelector", () => {
  it("shows the selected provider name in the trigger", () => {
    renderSelector(OWN_OPENAI.id)

    const trigger = screen.getByRole("combobox")
    expect(trigger).toHaveTextContent("OpenAI")
  })

  it("asks to choose again when the stored value is not one of the options", () => {
    renderSelector("missing-provider")

    const trigger = screen.getByRole("combobox")
    expect(trigger).toHaveTextContent("configReference.reselect")
    expect(trigger).not.toHaveTextContent("Pick a provider")
  })
})
