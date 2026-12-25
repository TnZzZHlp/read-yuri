import type { NoteOriginInput } from "@read-frog/definitions"
import type { SaveToNotebaseOutcome } from "./use-save-note"
import type { SurfaceByFeature } from "@/types/analytics"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { useAtomValue } from "jotai"
import { useEffect } from "react"
import { SaveDestinationIcon } from "@/components/connected-app-icon"
import { Button } from "@/components/ui/base-ui/button"
import { SELECTION_TOOLBAR_FOOTER_COMPACT_CLASSES } from "@/components/ui/selection-popover/selection-toolbar-footer-compact"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { canSaveToConnectedApp } from "@/utils/connected-apps/action-settings"
import { i18n } from "@/utils/i18n"
import { cn } from "@/utils/styles/utils"
import { useSaveNote } from "./use-save-note"

export function SaveNoteButton({
  action,
  failed,
  isRunning,
  result,
  edited = false,
  invalid = false,
  onSavingChange,
  surface,
  getNoteOrigin,
  onSave,
}: {
  action: SelectionToolbarCustomAction
  failed: boolean
  isRunning: boolean
  result: Record<string, unknown> | null
  edited?: boolean
  invalid?: boolean
  onSavingChange?: (saving: boolean) => void
  surface: SurfaceByFeature["note_save"]
  getNoteOrigin?: () => NoteOriginInput | null
  onSave?: (outcome: SaveToNotebaseOutcome) => void
}) {
  const connectedApps = useAtomValue(configFieldsAtomMap.connectedApps)
  const { save, isSaving } = useSaveNote()

  useEffect(() => {
    onSavingChange?.(isSaving)
  }, [isSaving, onSavingChange])

  const ankiReady = canSaveToConnectedApp(
    { anki: connectedApps.anki.connected, maimemo: false },
    action,
    "anki",
  )
  if (!ankiReady) {
    return null
  }

  const noResult = isRunning || failed || !result || invalid
  const label = isSaving
    ? i18n.t("action.saveToNotebaseSaving")
    : i18n.t("connectedApps.saveTo.anki")

  const handleSave = () => {
    if (!result) return
    void save({
      action,
      results: [result],
      editedNoteCount: edited ? 1 : 0,
      surface,
      origin: getNoteOrigin?.() ?? null,
      destination: "anki",
      onRetried: (outcome) => onSave?.(outcome),
    }).then((outcome) => onSave?.(outcome))
  }

  return (
    <Button
      type="button"
      variant="brand"
      size="sm"
      data-slot="save-note-button"
      className={cn("min-w-0 shrink", SELECTION_TOOLBAR_FOOTER_COMPACT_CLASSES.button)}
      title={label}
      disabled={noResult || isSaving}
      onClick={handleSave}
    >
      <SaveDestinationIcon destination="anki" className="size-3.5" />
      <span className={cn("truncate", SELECTION_TOOLBAR_FOOTER_COMPACT_CLASSES.label)}>
        {label}
      </span>
    </Button>
  )
}
