import type { ChatCallPreview } from "@/utils/chat/types"
import { isMediaCellValue, mediaCellDescription } from "@read-frog/definitions"
import { toToolArguments } from "@/utils/chat/tool-input"
import { sliceTextFrom, truncateText } from "@/utils/truncate-text"

const VALUE_MAX_CHARS = 160
const ELLIPSIS = "…"

export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") {
    return value.replace(/\{\{c\d+::(.*?)(?:::.*?)?\}\}/gs, "$1").trim()
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) return value.map(cellText).filter(Boolean).join(", ")
  if (isMediaCellValue(value)) return mediaCellDescription(value)
  return JSON.stringify(value)
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

function clip(text: string, from = 0): string {
  const rest = sliceTextFrom(text, from)
  const shown = truncateText(rest, VALUE_MAX_CHARS)
  return `${from > 0 ? ELLIPSIS : ""}${shown}${shown.length < rest.length ? ELLIPSIS : ""}`
}

export function argumentsPreview(input: unknown): ChatCallPreview {
  return {
    args: Object.entries(toToolArguments(input)).map(([name, value]) => ({
      name,
      value: clip(oneLine(typeof value === "string" ? value : (JSON.stringify(value) ?? ""))),
    })),
  }
}

export async function previewCall(
  _name: string,
  input: unknown,
  _signal?: AbortSignal,
): Promise<ChatCallPreview> {
  return argumentsPreview(input)
}
