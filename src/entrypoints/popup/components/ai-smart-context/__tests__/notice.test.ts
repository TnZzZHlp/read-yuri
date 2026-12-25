import { describe, expect, it } from "vitest"
import { getSmartContextNotice } from "../notice"

const ALL_ON_LLM = [
  { featureKey: "pageTranslation", hasLLMProvider: true },
  { featureKey: "videoSubtitles", hasLLMProvider: true },
  { featureKey: "selectionTranslation", hasLLMProvider: true },
  { featureKey: "inputTranslation", hasLLMProvider: true },
]

const SOME_OFF_LLM = [
  { featureKey: "pageTranslation", hasLLMProvider: false },
  { featureKey: "videoSubtitles", hasLLMProvider: false },
  { featureKey: "selectionTranslation", hasLLMProvider: true },
  { featureKey: "inputTranslation", hasLLMProvider: true },
]

describe("getSmartContextNotice", () => {
  it("names features that run on no LLM, in their order", () => {
    expect(getSmartContextNotice({ statuses: SOME_OFF_LLM })).toEqual({
      kind: "noLlm",
      featureKeys: ["pageTranslation", "videoSubtitles"],
    })
  })

  it("says nothing when all features run on an LLM", () => {
    expect(getSmartContextNotice({ statuses: ALL_ON_LLM })).toBeNull()
  })
})
