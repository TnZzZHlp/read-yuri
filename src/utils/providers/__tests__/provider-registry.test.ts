import { describe, expect, it } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  doesProviderSupportsCapability,
  getProviderIdsForCapability,
  getSelectableProvidersForCapability,
  resolveProviderRefForCapability,
} from "../provider-registry"

describe("capabilities and resolution", () => {
  const providersConfig = DEFAULT_CONFIG.providersConfig

  it("checks whether a local provider supports a capability", () => {
    expect(
      doesProviderSupportsCapability(
        "pageTranslation",
        providersConfig,
        "google-translate-default",
      ),
    ).toBe(true)
    expect(
      doesProviderSupportsCapability("customAction", providersConfig, "google-translate-default"),
    ).toBe(false)
    expect(doesProviderSupportsCapability("customAction", providersConfig, "openai-default")).toBe(
      true,
    )
    expect(
      doesProviderSupportsCapability("pageTranslation", providersConfig, "nonexistent-provider"),
    ).toBe(false)
  })

  it("lists compatible local provider ids for a capability", () => {
    const ids = getProviderIdsForCapability("customAction", providersConfig)

    expect(ids).toContain("openai-default")
    expect(ids).not.toContain("google-translate-default")
  })

  it("resolves a local provider ref for a compatible capability and returns null otherwise", () => {
    expect(
      resolveProviderRefForCapability(
        "selectionTranslation",
        providersConfig,
        "google-translate-default",
      ),
    ).toMatchObject({
      kind: "local",
      id: "google-translate-default",
    })
    expect(
      resolveProviderRefForCapability("customAction", providersConfig, "google-translate-default"),
    ).toBeNull()
    expect(
      resolveProviderRefForCapability("videoSubtitles", providersConfig, null as unknown as string),
    ).toBeNull()
  })

  it("returns enabled compatible local providers for selectors", () => {
    const options = getSelectableProvidersForCapability("pageTranslation", providersConfig)

    expect(options.length).toBeGreaterThan(0)
    expect(options.every((option) => option.enabled)).toBe(true)
  })
})
