import type { SidePanelToolOpenVia } from "@/types/analytics"
import type { Config } from "@/types/config/config"
import { isFeatureOn } from "@/utils/features"

export type SidePanelToolId = "chat" | "translate"

/**
 * A tool the panel was asked to show, and what asked: a shortcut, or for Chat a follow-up or
 * annotation mode's Ask Chat.
 */
export interface SidePanelToolRequest {
  tool: SidePanelToolId
  via: Exclude<SidePanelToolOpenVia, "rail">
}

export interface SidePanelTool {
  id: SidePanelToolId
  icon: string
  label: "sidePanel.tools.chat" | "sidePanel.tools.translate"
}

/** The rail, top to bottom. */
export const SIDE_PANEL_TOOLS = [
  { id: "chat", icon: "tabler:message-circle", label: "sidePanel.tools.chat" },
  { id: "translate", icon: "tabler:language-hiragana", label: "sidePanel.tools.translate" },
] as const satisfies readonly SidePanelTool[]

/** The tool the panel opens on. */
export const DEFAULT_SIDE_PANEL_TOOL_ID: SidePanelToolId = "chat"

/** The tools to show. Translate is the Translation Hub, so it leaves when simple mode turns that off. */
export function getSidePanelTools(config: Config): SidePanelTool[] {
  return SIDE_PANEL_TOOLS.filter(
    (tool) => tool.id !== "translate" || isFeatureOn(config, "translationHub"),
  )
}
