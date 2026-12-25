import { describe, expect, it, vi } from "vitest"
import { pickNewAnkiModelName } from "../action-settings"

const FIELDS = ["Term", "Definition", "Source"]

function fieldsOf(models: Record<string, string[]>) {
  return vi.fn<(modelName: string) => Promise<string[] | null>>(
    async (modelName) => models[modelName] ?? null,
  )
}

describe("pickNewAnkiModelName", () => {
  it("keeps the name Anki doesn't have yet", async () => {
    const getModelFields = fieldsOf({})

    await expect(
      pickNewAnkiModelName("Read Yuri · Dictionary", FIELDS, ["Basic"], getModelFields),
    ).resolves.toBe("Read Yuri · Dictionary")
    expect(getModelFields).not.toHaveBeenCalled()
  })

  it("reuses a note type of that name that has every field, as an earlier save made it", async () => {
    await expect(
      pickNewAnkiModelName(
        "Read Yuri · Dictionary",
        FIELDS,
        ["Basic", "Read Yuri · Dictionary"],
        fieldsOf({ "Read Yuri · Dictionary": [...FIELDS, "Extra"] }),
      ),
    ).resolves.toBe("Read Yuri · Dictionary")
  })

  // A field the action gained after the first save: the note type made then
  // lacks it, and is never changed, so saving into it would always fail.
  it("numbers the name when Anki's note type of that name lacks a field", async () => {
    await expect(
      pickNewAnkiModelName(
        "Read Yuri · Dictionary",
        [...FIELDS, "Example"],
        ["Read Yuri · Dictionary"],
        fieldsOf({ "Read Yuri · Dictionary": FIELDS }),
      ),
    ).resolves.toBe("Read Yuri · Dictionary 2")
  })

  it("skips numbered names taken by note types that lack a field too", async () => {
    await expect(
      pickNewAnkiModelName(
        "Read Yuri · Dictionary",
        [...FIELDS, "Example"],
        ["Read Yuri · Dictionary", "Read Yuri · Dictionary 2", "Read Yuri · Dictionary 3"],
        fieldsOf({
          "Read Yuri · Dictionary": FIELDS,
          "Read Yuri · Dictionary 2": ["Front", "Back"],
          "Read Yuri · Dictionary 3": [...FIELDS, "Example"],
        }),
      ),
    ).resolves.toBe("Read Yuri · Dictionary 3")
  })

  it("moves past a name whose fields Anki doesn't say", async () => {
    await expect(
      pickNewAnkiModelName(
        "Read Yuri · Dictionary",
        FIELDS,
        ["Read Yuri · Dictionary"],
        fieldsOf({}),
      ),
    ).resolves.toBe("Read Yuri · Dictionary 2")
  })
})
