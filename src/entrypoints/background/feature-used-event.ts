import { recordFeatureActiveDay } from "@/utils/feature-active-days"
import { onMessage } from "@/utils/message"

export function setupFeatureUsedEventHandlers(): void {
  onMessage("trackFeatureUsedEvent", async (message) => {
    const isSaveRequest =
      message.data.feature === "note_save" && message.data.action_id === "save_requested"
    if (message.data.outcome === "success" && !isSaveRequest) {
      void recordFeatureActiveDay()
    }
  })

  onMessage("trackBuiltInAiPromptEvent", async () => {})
  onMessage("trackSidePanelEvent", async () => {})
  onMessage("trackDifficultWordsLevelEvent", async () => {})
}
