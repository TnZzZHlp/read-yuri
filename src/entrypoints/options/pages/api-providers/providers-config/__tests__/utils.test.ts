import type { APIProviderConfig } from "@read-frog/providers"
import type { Config } from "@/types/config/config"
import { describe, expect, it, vi } from "vitest"
import { initI18n } from "@/utils/i18n"
import { addProvider, duplicateProvider } from "../utils"

type AnthropicProviderConfig = Extract<APIProviderConfig, { provider: "anthropic" }>
type OpenAICompatibleProviderConfig = Extract<APIProviderConfig, { provider: "openai-compatible" }>

describe("api provider utils", () => {
  it("adds the OpenAI-compatible protocol provider with custom model mode and empty baseURL", async () => {
    await initI18n("en")
    let updatedProviders: Config["providersConfig"] | undefined
    const setProvidersConfig = vi.fn<(...args: any[]) => any>(async (config) => {
      updatedProviders = config as Config["providersConfig"]
    })

    await addProvider("openai-compatible", [], setProvidersConfig)

    expect(updatedProviders?.[0]).toEqual(
      expect.objectContaining({
        provider: "openai-compatible",
        name: "OpenAI Chat Completions",
        baseURL: "",
        model: expect.objectContaining({
          isCustomModel: true,
          customModel: null,
        }),
      }),
    )
  })

  it("adds OpenAI Responses without changing an existing custom provider name", async () => {
    await initI18n("en")
    const existingProvider: OpenAICompatibleProviderConfig = {
      id: "legacy-custom-provider",
      name: "My Custom Provider",
      enabled: true,
      provider: "openai-compatible",
      baseURL: "https://example.com/v1",
      model: {
        model: "use-custom-model",
        isCustomModel: true,
        customModel: "legacy-model",
      },
    }
    let updatedProviders: Config["providersConfig"] | undefined
    const setProvidersConfig = vi.fn<(...args: any[]) => any>(async (config) => {
      updatedProviders = config as Config["providersConfig"]
    })

    await addProvider("open-responses", [existingProvider], setProvidersConfig)

    expect(updatedProviders?.[0]?.name).toBe("My Custom Provider")
    expect(updatedProviders?.[1]).toEqual(
      expect.objectContaining({
        provider: "open-responses",
        name: "OpenAI Responses",
        url: "",
        model: expect.objectContaining({
          isCustomModel: true,
          customModel: null,
        }),
      }),
    )
  })

  it("duplicates an existing provider config with a fresh id and unique name", async () => {
    const sourceProvider: AnthropicProviderConfig = {
      id: "anthropic-original",
      name: "Anthropic Messages",
      description: "shared credentials",
      enabled: true,
      provider: "anthropic",
      apiKey: "[REDACTED]",
      baseURL: "https://api.anthropic.com/v1",
      temperature: 0.3,
      providerOptions: { extraBody: { thinking: false } },
      headers: { "x-test": "enabled" },
      model: {
        model: "claude-sonnet-4-6",
        isCustomModel: true,
        customModel: "claude-sonnet-4-5",
      },
    }
    const existingCopy: AnthropicProviderConfig = {
      ...sourceProvider,
      id: "anthropic-copy",
      name: "Anthropic Messages 1",
    }
    const providersConfig = [sourceProvider, existingCopy] as Config["providersConfig"]
    let updatedProviders: Config["providersConfig"] | undefined
    const setProvidersConfig = vi.fn<(...args: any[]) => any>(
      async (config: Partial<Config["providersConfig"]>) => {
        updatedProviders = config as Config["providersConfig"]
      },
    )
    const setSelectedProviderId = vi.fn<(...args: any[]) => any>()

    const newProviderId = await duplicateProvider(
      sourceProvider,
      providersConfig,
      setProvidersConfig,
      setSelectedProviderId,
    )

    expect(newProviderId).not.toBe(sourceProvider.id)
    expect(setProvidersConfig).toHaveBeenCalledOnce()
    expect(updatedProviders).toHaveLength(3)

    const duplicatedProvider = updatedProviders?.[2] as AnthropicProviderConfig
    expect(duplicatedProvider).toEqual({
      ...sourceProvider,
      id: newProviderId,
      name: "Anthropic Messages 2",
    })
    expect(duplicatedProvider).not.toBe(sourceProvider)
    expect(duplicatedProvider.model).not.toBe(sourceProvider.model)
    expect(duplicatedProvider.providerOptions).not.toBe(sourceProvider.providerOptions)
    expect(duplicatedProvider.headers).not.toBe(sourceProvider.headers)
    expect(setSelectedProviderId).toHaveBeenCalledWith(newProviderId)
  })
})
