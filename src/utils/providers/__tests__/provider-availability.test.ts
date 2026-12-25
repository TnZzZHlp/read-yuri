import type { ProviderConfig } from "@read-frog/providers"
import { isAPIProviderConfig } from "@read-frog/providers"
import { describe, expect, it } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { getUsableProviderIdsForCapability, lacksItsKey } from "../provider-availability"
import { canProviderRefGenerateText } from "../provider-ref"

function providerById(id: string): ProviderConfig {
  const provider = DEFAULT_CONFIG.providersConfig.find((item) => item.id === id)
  if (!provider) throw new Error(`Provider "${id}" not found`)
  return provider
}

function keyedProviderById(id: string): ProviderConfig {
  const provider = providerById(id)
  return isAPIProviderConfig(provider) ? { ...provider, apiKey: "sk-test" } : provider
}

describe("lacksItsKey", () => {
  it("flags API providers without a key", () => {
    expect(lacksItsKey({ ...providerById("openai-default"), apiKey: "" } as ProviderConfig)).toBe(
      true,
    )
    expect(lacksItsKey(keyedProviderById("openai-default"))).toBe(false)
  })

  it("does not flag keyless translate providers", () => {
    expect(lacksItsKey(providerById("google-translate-default"))).toBe(false)
  })
})

describe("getUsableProviderIdsForCapability", () => {
  it("keeps enabled local providers with keys and drops disabled or keyless ones", () => {
    const ids = getUsableProviderIdsForCapability("pageTranslation", [
      providerById("google-translate-default"),
      keyedProviderById("openai-default"),
      { ...keyedProviderById("jalapenocloud-default"), enabled: false },
      { ...providerById("deepseek-default"), apiKey: "" } as ProviderConfig,
    ])

    expect(ids).toEqual(["google-translate-default", "openai-default"])
  })

  it("returns nothing when no compatible enabled provider remains", () => {
    expect(getUsableProviderIdsForCapability("pageTranslation", [])).toEqual([])
    expect(
      getUsableProviderIdsForCapability("customAction", [providerById("google-translate-default")]),
    ).toEqual([])
  })
})

describe("canProviderRefGenerateText", () => {
  it("accepts a local LLM", () => {
    expect(
      canProviderRefGenerateText({
        kind: "local",
        config: providerById("openai-default"),
      }),
    ).toBe(true)
  })

  it("rejects a translate-only provider even though it can run subtitles", () => {
    // The videoSubtitles capability admits Google, so it resolves into a
    // perfectly valid ref — it just has no model to prompt for a summary.
    expect(
      canProviderRefGenerateText({
        kind: "local",
        config: providerById("google-translate-default"),
      }),
    ).toBe(false)
  })
})
