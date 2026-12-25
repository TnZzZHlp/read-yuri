import { describe, expect, it } from "vitest"
import {
  buildDefaultAnkiCardTemplate,
  originToAnkiHtml,
  sanitizeAnkiFieldNames,
  textToAnkiHtml,
} from "../anki/note-type"

describe("anki note type", () => {
  it("makes field names Anki takes, apart even ignoring case", () => {
    expect(
      sanitizeAnkiFieldNames(["Term", "term", 'Say "hi"', "#tag", "/path", "a:b{c}", "  ", "^x"]),
    ).toEqual(["Term", "term 2", "Say hi", "tag", "path", "a b c", "Field", "x"])
  })

  it("escapes values and keeps their line breaks", () => {
    expect(textToAnkiHtml('<b>1 & 2</b>\n"three"')).toBe(
      "&lt;b&gt;1 &amp; 2&lt;/b&gt;<br>&quot;three&quot;",
    )
  })

  it("links the origin only for an http(s) page", () => {
    expect(
      originToAnkiHtml({ kind: "webpage", url: "https://a.example/x?q=1&r=2", title: "A <title>" }),
    ).toBe('<a href="https://a.example/x?q=1&amp;r=2">A &lt;title&gt;</a>')
    expect(
      originToAnkiHtml({ kind: "webpage", url: "file:///Users/me/a.html", title: "Mine" }),
    ).toBe("Mine")
    expect(originToAnkiHtml({ kind: "pdf", title: "paper.pdf" })).toBe("paper.pdf")
    expect(
      originToAnkiHtml({ kind: "ebook", ebookId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff" }),
    ).toBe("")
    expect(originToAnkiHtml(null)).toBe("")
  })

  it("puts the first field on the front and each other one, labelled, on the back", () => {
    const { cardTemplates } = buildDefaultAnkiCardTemplate(["Term", "Definition"])

    expect(cardTemplates).toHaveLength(1)
    expect(cardTemplates[0]!.Front).toContain("{{Term}}")
    expect(cardTemplates[0]!.Back).toContain(
      '{{#Definition}}<div class="rf-field"><div class="rf-label">Definition</div><div class="rf-value">{{Definition}}</div></div>{{/Definition}}',
    )
  })
})
