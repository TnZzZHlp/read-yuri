import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"

type Handler = (message: { data: any; sender: { tab?: { id?: number; url?: string } } }) => unknown

const handlers = new Map<string, Handler>()

vi.mock("@/utils/message", () => ({
  onMessage: (type: string, handler: Handler) => {
    handlers.set(type, handler)
    return () => handlers.delete(type)
  },
}))

const DAY = 24 * 60 * 60 * 1000
const T0 = Date.UTC(2026, 11, 3)

async function load() {
  return import("../site-intro")
}

beforeEach(() => {
  fakeBrowser.reset()
  vi.resetModules()
  handlers.clear()
})

describe("claimSiteIntro", () => {
  it("introduces a feature a second time a week later, then not again", async () => {
    const { claimSiteIntro } = await load()

    await expect(claimSiteIntro("paper", T0)).resolves.toBe(1)
    await expect(claimSiteIntro("paper", T0 + 7 * DAY - 1)).resolves.toBe(0)
    await expect(claimSiteIntro("paper", T0 + 7 * DAY)).resolves.toBe(2)
    await expect(claimSiteIntro("paper", T0 + 30 * DAY)).resolves.toBe(0)
  })

  it("keeps a week between any two cards, whatever they introduce", async () => {
    const { claimSiteIntro } = await load()

    await expect(claimSiteIntro("mcp", T0)).resolves.toBe(1)
    await expect(claimSiteIntro("ebook", T0 + 3 * DAY)).resolves.toBe(0)
    await expect(claimSiteIntro("dictionary", T0 + 6 * DAY)).resolves.toBe(0)
    await expect(claimSiteIntro("ebook", T0 + 7 * DAY)).resolves.toBe(1)
  })

  it("stops introducing a feature once its button was clicked", async () => {
    const { claimSiteIntro, recordSiteIntroAction } = await load()

    await claimSiteIntro("ebook", T0)
    await expect(recordSiteIntroAction("ebook", "open")).resolves.toBe(1)

    await expect(claimSiteIntro("ebook", T0 + 30 * DAY)).resolves.toBe(0)
    // Other features are still introduced.
    await expect(claimSiteIntro("paper", T0 + 30 * DAY)).resolves.toBe(1)
  })

  it("still shows a closed card, or one put away with Hide tips, a second time", async () => {
    const { claimSiteIntro, recordSiteIntroAction } = await load()

    await claimSiteIntro("mcp", T0)
    await recordSiteIntroAction("mcp", "close")
    await expect(claimSiteIntro("mcp", T0 + 7 * DAY)).resolves.toBe(2)

    await claimSiteIntro("paper", T0 + 14 * DAY)
    await recordSiteIntroAction("paper", "never")
    await expect(claimSiteIntro("paper", T0 + 21 * DAY)).resolves.toBe(2)
  })

  it("gives only one of several tabs that settle together a card", async () => {
    const { claimSiteIntro } = await load()

    const results = await Promise.all([
      claimSiteIntro("paper", T0),
      claimSiteIntro("ebook", T0),
      claimSiteIntro("paper", T0),
    ])

    expect(results.filter((showing) => showing > 0)).toEqual([1])
  })

  it("does not lose a click recorded while a claim runs", async () => {
    const { claimSiteIntro, recordSiteIntroAction } = await load()
    await claimSiteIntro("ebook", T0)

    await Promise.all([
      recordSiteIntroAction("ebook", "open"),
      claimSiteIntro("paper", T0 + 8 * DAY),
    ])

    await expect(claimSiteIntro("ebook", T0 + 30 * DAY)).resolves.toBe(0)
  })

  it("remembers across a service worker restart", async () => {
    await (await load()).claimSiteIntro("dictionary", T0)

    vi.resetModules()

    await expect((await load()).claimSiteIntro("paper", T0 + DAY)).resolves.toBe(0)
  })

  it("starts over from an unreadable record", async () => {
    await fakeBrowser.storage.local.set({ siteIntros: { lastShownAt: "yesterday" } })
    const { claimSiteIntro } = await load()

    await expect(claimSiteIntro("paper", T0)).resolves.toBe(1)
  })

  it("does not count a card from a clock that was ahead as recent", async () => {
    const { claimSiteIntro } = await load()
    await claimSiteIntro("paper", T0)

    await expect(claimSiteIntro("ebook", T0 - DAY)).resolves.toBe(1)
  })
})

describe("setupSiteIntroHandlers", () => {
  const sender = { tab: { id: 3, url: "https://chatgpt.com/c/123" } }

  async function setup() {
    const module = await load()
    module.setupSiteIntroHandlers()
    return {
      claim: (introId: string) => handlers.get("claimSiteIntro")!({ data: { introId }, sender }),
      report: (introId: string, action: string) =>
        handlers.get("reportSiteIntroAction")!({ data: { introId, action }, sender }),
    }
  }

  it("grants only the first claim within the cooldown window", async () => {
    const { claim } = await setup()

    await expect(claim("mcp")).resolves.toBe(true)
    await expect(claim("paper")).resolves.toBe(false)
  })

  it("stops introducing a feature after an open action is reported", async () => {
    const { claim, report } = await setup()
    await expect(claim("mcp")).resolves.toBe(true)

    await report("mcp", "close")
    await report("mcp", "never")
    await report("mcp", "open")

    const { claimSiteIntro } = await load()
    await expect(claimSiteIntro("mcp", Date.now() + 30 * DAY)).resolves.toBe(0)
  })

  it("turns down an intro or action this version doesn't know", async () => {
    const { claim, report } = await setup()

    await expect(claim("subtitles")).resolves.toBe(false)
    await report("paper", "snooze")
    await report("subtitles", "open")

    // Nothing was stored for them: the first real claim still gets a card.
    await expect(claim("paper")).resolves.toBe(true)
  })
})
