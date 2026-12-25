import type { LLMProviderConfig, TranslateProviderConfig } from "@read-frog/providers"
import type {
  ProviderAvailability,
  PromptableProviderRef,
  SerializableProviderRef,
} from "../provider-ref"
import type { ResolvedProviderRef } from "../provider-registry"
import { describe, expect, expectTypeOf, it } from "vitest"
import {
  canProviderRefGenerateText,
  canResolvedProviderRefGenerateText,
  checkProviderAvailability,
  resolvePageTranslationProvider,
  serializeProviderRef,
} from "../provider-ref"

describe("serializeProviderRef", () => {
  it("serializes a local provider ref directly", async () => {
    const local = { provider: "openai", id: "openai-1" } as unknown as LLMProviderConfig
    const localRef: ResolvedProviderRef<LLMProviderConfig> = {
      kind: "local",
      config: local,
      id: "openai-1",
      name: "OpenAI",
    }

    await expect(serializeProviderRef(localRef, "pageTranslation")).resolves.toEqual({
      kind: "local",
      config: local,
    })
  })

  it("keeps the narrow overload's promise: a serialized LLM ref passes the transport guard", async () => {
    const local = { provider: "openai", id: "openai-1" } as unknown as LLMProviderConfig
    const ref = await serializeProviderRef(
      { kind: "local", config: local, id: "openai-1", name: "OpenAI" },
      "pageTranslation",
    )
    expect(canProviderRefGenerateText(ref)).toBe(true)
  })

  it("marks local providers available in checkProviderAvailability", async () => {
    const local = { provider: "openai", id: "openai-1" } as unknown as LLMProviderConfig
    const localRef: ResolvedProviderRef<LLMProviderConfig> = {
      kind: "local",
      config: local,
      id: "openai-1",
      name: "OpenAI",
    }

    await expect(checkProviderAvailability(localRef, "pageTranslation")).resolves.toEqual({
      available: true,
      providerRef: { kind: "local", config: local },
    })
  })
})

describe("overload contracts", () => {
  it("pins the promptable overloads at the type level", () => {
    function pinOverloadContracts(
      promptable: ResolvedProviderRef<LLMProviderConfig>,
      translate: ResolvedProviderRef<TranslateProviderConfig>,
      bareConfig: TranslateProviderConfig,
    ) {
      expectTypeOf(serializeProviderRef(promptable, "languageDetection")).toEqualTypeOf<
        Promise<PromptableProviderRef>
      >()
      expectTypeOf(serializeProviderRef(translate, "pageTranslation")).toEqualTypeOf<
        Promise<SerializableProviderRef>
      >()
      expectTypeOf(checkProviderAvailability(promptable, "selectionTranslation")).toEqualTypeOf<
        Promise<ProviderAvailability<PromptableProviderRef>>
      >()
      expectTypeOf(checkProviderAvailability(translate, "pageTranslation")).toEqualTypeOf<
        Promise<ProviderAvailability>
      >()
      expectTypeOf(resolvePageTranslationProvider).returns.toEqualTypeOf<
        ResolvedProviderRef<TranslateProviderConfig>
      >()
      if (canResolvedProviderRefGenerateText(translate)) {
        expectTypeOf(translate).toEqualTypeOf<ResolvedProviderRef<LLMProviderConfig>>()
      }
      // @ts-expect-error — a bare provider config is no longer a resolvable ref
      void serializeProviderRef(bareConfig, "pageTranslation")
    }
    expect(pinOverloadContracts).toBeInstanceOf(Function)
  })
})
