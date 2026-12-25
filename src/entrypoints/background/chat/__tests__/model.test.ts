import type { LanguageModel } from "ai"
import type { Config } from "@/types/config/config"

type LanguageModelV4 = Extract<LanguageModel, { specificationVersion: "v4" }>
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { resolveChatModel } from "../model"

const state = vi.hoisted(() => ({
  config: undefined as unknown,
  /** What the user's own provider was sent, a call each. */
  sent: [] as { prompt: unknown }[],
}))

vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: vi.fn<() => Promise<unknown>>(async () => state.config),
}))

// The user's own provider: it keeps what it is sent, and answers nothing.
vi.mock("@read-frog/providers/ai-sdk", () => ({
  getLanguageModelForConfig: (): LanguageModelV4 => ({
    specificationVersion: "v4",
    provider: "openai.chat",
    modelId: "test-model",
    supportedUrls: {},
    doGenerate() {
      throw new Error("Not used")
    },
    async doStream(options) {
      state.sent.push(options)
      return { stream: new ReadableStream({ start: (controller) => controller.close() }) }
    },
  }),
}))

function withChatProvider(providerId: string, patch?: (config: Config) => void): Config {
  const config = structuredClone(DEFAULT_CONFIG)
  config.chat.providerId = providerId
  patch?.(config)
  return config
}

beforeEach(() => {
  state.sent = []
})

function withOwnProvider(): Config {
  return withChatProvider("openai-default", (config) => {
    const provider = config.providersConfig.find(({ id }) => id === "openai-default")!
    Object.assign(provider, { enabled: true, apiKey: "sk-test" })
  })
}

describe("resolveChatModel", () => {
  it("sizes one of the user's own models", async () => {
    state.config = withOwnProvider()

    const own = await resolveChatModel({ conversationId: "c1" })
    expect(own.builtIn).toBe(false)
    expect(own.limits).toEqual({ tokens: 80_000, imageBytes: 4 * 1024 * 1024 })
  })
})
