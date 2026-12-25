import { franc } from "franc"
import { data as francData } from "franc/data.js"
import { expressions as francScripts } from "franc/expressions.js"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("franc", () => ({
  franc: vi.fn<(...args: any[]) => any>(),
}))

const { getLocalConfigMock, sendMessageMock, serializeProviderRefMock, toastAddMock } = vi.hoisted(
  () => ({
    toastAddMock: vi.fn<(...args: any[]) => any>(),
    getLocalConfigMock: vi.fn<(...args: any[]) => any>(),
    sendMessageMock: vi.fn<(...args: any[]) => any>(),
    serializeProviderRefMock: vi.fn<(...args: any[]) => any>(),
  }),
)

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: {
    add: (...args: unknown[]) => toastAddMock(...args),
    close: vi.fn<(...args: unknown[]) => void>(),
  },
}))

vi.mock("@/utils/message", () => ({
  sendMessage: (...args: unknown[]) => sendMessageMock(...args),
}))

vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: getLocalConfigMock,
}))

vi.mock("@/utils/providers/provider-ref", async () => {
  const actual = await vi.importActual<any>("@/utils/providers/provider-ref")
  return { ...actual, serializeProviderRef: serializeProviderRefMock }
})

const { DEFAULT_PROVIDER_CONFIG } = await import("@read-frog/providers")
const { detectLanguageWithSource } = await import("../language")

const mockFranc = vi.mocked(franc)

describe("detectLanguageWithSource", () => {
  beforeEach(() => {
    mockFranc.mockReset()
  })

  it("returns franc result when it is a supported language code", async () => {
    mockFranc.mockReturnValue("eng")

    await expect(
      detectLanguageWithSource("This is enough text to detect language."),
    ).resolves.toEqual({
      code: "en",
      source: "franc",
    })
  })

  it("reads franc's ISO 639-3 answer as the language's tag", async () => {
    mockFranc.mockReturnValue("cmn")
    await expect(detectLanguageWithSource("这是一段足够长的中文文本。")).resolves.toEqual({
      code: "zh-Hans",
      source: "franc",
    })

    // franc's Albanian, which the ISO 639-3 list never matched.
    mockFranc.mockReturnValue("als")
    await expect(detectLanguageWithSource("Përshëndetje, si jeni sot?")).resolves.toEqual({
      code: "sq",
      source: "franc",
    })
  })

  it("falls back when franc returns an unsupported language code", async () => {
    mockFranc.mockReturnValue("vmw")

    await expect(
      detectLanguageWithSource("Eyi je oro ni ede Yoruba fun idanwo wiwa ede."),
    ).resolves.toEqual({
      code: "und",
      source: "fallback",
    })
  })

  it("reads every language franc can answer with", async () => {
    // franc names a script it reads as one language by that language's code,
    // and lists the languages of every other script in its trigram data.
    const francCodes = [
      ...new Set([
        ...Object.keys(francScripts).filter((script) => !(script in francData)),
        ...Object.values(francData).flatMap((languages) => Object.keys(languages)),
      ]),
    ].toSorted()

    const lines: string[] = []
    for (const francCode of francCodes) {
      mockFranc.mockReturnValue(francCode)
      const { code } = await detectLanguageWithSource("This is enough text to detect language.")
      lines.push(`${francCode} -> ${code}`)
    }

    await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot("./__snapshots__/franc-languages.txt")
  })

  describe("when LLM detection is enabled", () => {
    beforeEach(() => {
      toastAddMock.mockReset()
      sendMessageMock.mockReset()
      serializeProviderRefMock.mockReset()
    })

    it("detects with franc, asking nothing, when the chosen provider is gone or turned off", async () => {
      const openai = DEFAULT_PROVIDER_CONFIG.openai
      mockFranc.mockReturnValue("eng")
      for (const config of [
        {
          languageDetection: { mode: "llm", providerId: "a-deleted-provider" },
          providersConfig: [{ ...openai, apiKey: "sk-test" }],
        },
        {
          languageDetection: { mode: "llm", providerId: openai.id },
          providersConfig: [{ ...openai, apiKey: "sk-test", enabled: false }],
        },
      ]) {
        getLocalConfigMock.mockResolvedValue(config)

        await expect(
          detectLanguageWithSource("This is enough text to detect language.", { enableLLM: true }),
        ).resolves.toEqual({ code: "en", source: "franc" })
      }

      expect(serializeProviderRefMock).not.toHaveBeenCalled()
      expect(sendMessageMock).not.toHaveBeenCalled()
      expect(toastAddMock).not.toHaveBeenCalled()
    })

    it("stays silent when no provider is configured at all", async () => {
      getLocalConfigMock.mockResolvedValue({
        languageDetection: { mode: "llm", providerId: "" },
        providersConfig: [],
      })
      mockFranc.mockReturnValue("eng")

      await expect(
        detectLanguageWithSource("This is enough text to detect language.", { enableLLM: true }),
      ).resolves.toEqual({ code: "en", source: "franc" })

      expect(toastAddMock).not.toHaveBeenCalled()
    })
  })
})

describe("detectLanguageWithLLM", () => {
  it("sends backgroundGenerateText with the local provider ref", async () => {
    sendMessageMock.mockReset()
    sendMessageMock.mockResolvedValue({ text: '{"reason":"English","code":"en"}' })
    const { detectLanguageWithLLM } = await import("../language")
    const text = "Frogs croak at night."
    const localRef = {
      kind: "local" as const,
      config: { ...DEFAULT_PROVIDER_CONFIG.openai, apiKey: "sk-test" },
    }

    await expect(detectLanguageWithLLM(text, localRef)).resolves.toBe("en")

    expect(sendMessageMock).toHaveBeenCalledWith(
      "backgroundGenerateText",
      expect.objectContaining({
        providerRef: localRef,
        hostedFeature: "languageDetection",
        prompt: text,
      }),
    )
  })
})
