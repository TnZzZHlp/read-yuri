// @vitest-environment jsdom

import type { ReactNode } from "react"
import { renderHook } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { createElement } from "react"
import { describe, expect, it, vi } from "vitest"
import { configAtom } from "@/utils/atoms/config"
import { OWN_PROVIDER_CHAT_LIMITS } from "@/utils/chat/budget"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { useChatImageInput } from "../use-composer-images"

vi.mock("@/utils/atoms/config", async () => {
  const { atom } = await import("jotai")
  return { configAtom: atom<unknown>(undefined) }
})

/** The hook, with Chat on the provider of this id. */
function renderInput(providerId = "openai-default", imageInput?: Record<string, boolean>) {
  const config = structuredClone(DEFAULT_CONFIG)
  config.chat = { ...config.chat, providerId, ...(imageInput ? { imageInput } : {}) }
  const store = createStore()
  store.set(configAtom, config)
  return renderHook(() => useChatImageInput(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(Provider, { store }, children),
  }).result.current
}

describe("useChatImageInput", () => {
  it("returns own-provider allowance and settingsProviderId for an image-capable local provider", () => {
    expect(renderInput("openai-default")).toEqual({
      allowance: {
        bytes: OWN_PROVIDER_CHAT_LIMITS.imageBytes,
        tokens: Math.floor((OWN_PROVIDER_CHAT_LIMITS.tokens ?? 0) / 2),
        family: "openai",
      },
      settingsProviderId: "openai-default",
    })
  })

  it("returns null allowance when image input is disabled for the provider", () => {
    expect(renderInput("openai-default", { "openai-default": false })).toEqual({
      allowance: null,
      settingsProviderId: "openai-default",
    })
  })
})
