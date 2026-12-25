import { describe, expect, it } from "vitest"
import { listChatTools } from "../tool-permissions"

describe("listChatTools", () => {
  it("lists the page and web tools, each by what it does", async () => {
    const { tools } = await listChatTools()

    expect(tools.filter((tool) => tool.source === "web")).toEqual([
      { name: "read_url", effect: "read", source: "web" },
    ])
    expect(tools.map((tool) => tool.name)).toEqual(["read_page", "read_transcript", "read_url"])
  })
})
