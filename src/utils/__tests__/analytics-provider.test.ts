import type { ProviderConfig } from "@read-frog/providers"
import { describe, expect, it } from "vitest"
import {
  classifyProviderConfig,
  classifyResolvedProvider,
  classifySerializedProvider,
  EDGE_TTS_FEATURE_PROVIDER,
  normalizeFeatureProviderAnalytics,
  UNKNOWN_FEATURE_PROVIDER,
} from "@/utils/analytics-provider"

const openAIProvider = {
  id: "openai-provider-id",
  name: "Private provider name",
  enabled: true,
  provider: "openai",
  model: {
    model: "gpt-5.4-mini",
    isCustomModel: false,
    customModel: null,
  },
} satisfies ProviderConfig

const googleTranslateProvider = {
  id: "google-translate-provider-id",
  name: "Another private provider name",
  enabled: true,
  provider: "google-translate",
} satisfies ProviderConfig

describe("feature provider analytics", () => {
  it("classifies configured LLM providers using only their canonical provider type", () => {
    expect(classifyProviderConfig(openAIProvider)).toEqual({
      provider: "openai",
      backend_kind: "llm",
    })
  })

  it("classifies standard translation providers as non-LLM", () => {
    expect(classifyProviderConfig(googleTranslateProvider)).toEqual({
      provider: "google-translate",
      backend_kind: "non_llm",
    })
  })

  it("classifies a resolved local provider using its canonical provider type", () => {
    expect(
      classifyResolvedProvider({
        kind: "local",
        id: openAIProvider.id,
        name: openAIProvider.name,
        config: openAIProvider,
      }),
    ).toEqual({
      provider: "openai",
      backend_kind: "llm",
    })
  })

  it("classifies a serialized local ref", () => {
    expect(classifySerializedProvider({ kind: "local", config: googleTranslateProvider })).toEqual({
      provider: "google-translate",
      backend_kind: "non_llm",
    })
    expect(classifySerializedProvider(undefined)).toEqual(UNKNOWN_FEATURE_PROVIDER)
  })

  it("classifies Edge TTS as a non-LLM backend", () => {
    expect(EDGE_TTS_FEATURE_PROVIDER).toEqual({
      provider: "edge-tts",
      backend_kind: "non_llm",
    })
  })

  it("uses unknown/unknown for missing providers and invalid runtime combinations", () => {
    expect(classifyProviderConfig(null)).toEqual(UNKNOWN_FEATURE_PROVIDER)
    expect(classifyResolvedProvider(undefined)).toEqual(UNKNOWN_FEATURE_PROVIDER)
    expect(normalizeFeatureProviderAnalytics("openai", "non_llm")).toEqual(UNKNOWN_FEATURE_PROVIDER)
    expect(normalizeFeatureProviderAnalytics("not-a-provider", "llm")).toEqual(
      UNKNOWN_FEATURE_PROVIDER,
    )
    expect(normalizeFeatureProviderAnalytics("google-translate", "non_llm")).toEqual({
      provider: "google-translate",
      backend_kind: "non_llm",
    })
  })
})
