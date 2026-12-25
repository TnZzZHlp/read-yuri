import { describe, expect, it } from "vitest"
import { argumentsPreview, cellText, previewCall } from "../call-preview"

const signal = new AbortController().signal

describe("cellText", () => {
  it("shows a cloze's answer, not its markup", () => {
    expect(cellText("A {{c1::frog::animal}} and a {{c2::toad}}")).toBe("A frog and a toad")
  })

  it("shows a list as a line, and nothing for an empty cell", () => {
    expect(cellText(["noun", "verb"])).toBe("noun, verb")
    expect(cellText(null)).toBe("")
  })
})

describe("previewCall", () => {
  it("shows a call by its arguments", async () => {
    expect(await previewCall("read_url", { url: "https://example.com" }, signal)).toEqual(
      argumentsPreview({ url: "https://example.com" }),
    )
    expect(await previewCall("custom_tool", { from: "a", into: "b" }, signal)).toEqual({
      args: [
        { name: "from", value: "a" },
        { name: "into", value: "b" },
      ],
    })
  })
})
