import type {
  SelectionToolbarCustomAction,
  SelectionToolbarCustomActionOutputType,
} from "@/types/config/selection-toolbar"

export type NoteValues = Record<string, unknown>

export type NoteEdits = Readonly<Record<string, string>>

export interface NoteEditField {
  name: string
  label: string
  type: SelectionToolbarCustomActionOutputType
  source?: "selection"
}

export function getSavedNoteFields(action: SelectionToolbarCustomAction): NoteEditField[] {
  return action.outputSchema.map((field) => ({
    name: field.name,
    label: field.name,
    type: field.type,
    source: field.source,
  }))
}

export function getEditableNoteFields(fields: readonly NoteEditField[]): NoteEditField[] {
  return fields.filter((field) => field.source !== "selection")
}

export function noteValueToText(value: unknown): string {
  if (typeof value === "string") {
    return value
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }

  return value === null || value === undefined ? "" : (JSON.stringify(value) ?? "")
}

function parseNumberText(text: string): number | null | undefined {
  const trimmed = text.trim()
  if (trimmed === "") {
    return null
  }

  const value = Number(trimmed)
  return Number.isFinite(value) ? value : undefined
}

export interface EditedNote {
  values: NoteValues
  edited: boolean
  invalidFieldNames: string[]
}

export function applyNoteEdits(
  note: NoteValues,
  edits: NoteEdits | undefined,
  fields: readonly NoteEditField[],
): EditedNote {
  const values: NoteValues = { ...note }
  const invalidFieldNames: string[] = []
  let edited = false

  for (const field of fields) {
    const text = edits?.[field.name]
    if (text === undefined || text === noteValueToText(note[field.name])) {
      continue
    }

    if (field.type === "number") {
      const value = parseNumberText(text)
      if (value === undefined) {
        invalidFieldNames.push(field.name)
        continue
      }
      if (value === note[field.name]) {
        continue
      }
      values[field.name] = value
    } else {
      values[field.name] = text
    }
    edited = true
  }

  return { values, edited, invalidFieldNames }
}
