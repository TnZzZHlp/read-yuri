import type { ComponentType } from "react"
import type { FloatingButtonToolId } from "@/types/config/floating-button"
import { IconLayoutSidebarRight } from "@tabler/icons-react"
import { useAtomValue } from "jotai"
import { TranslateIcon } from "@/components/icons/translate-icon"
import { configAtom } from "@/utils/atoms/config"
import { getSidePanelShortcuts } from "@/utils/constants/side-panel-shortcuts"
import { getFloatingButtonTools } from "@/utils/floating-button-tools"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { formatHotkeyParts } from "@/utils/os"
import { isShortcutEmpty } from "@/utils/shortcut"
import { enablePageTranslationAtom } from "../../atoms"

export interface FloatingButtonToolView {
  id: FloatingButtonToolId
  pinned: boolean
  /** Its row in the Toolkit panel. */
  name: string
  /** Its button above the frog: what a click does now. */
  label: string
  /** Keys that do the same, as key caps shown after the label. */
  shortcutParts?: string[]
  Icon: ComponentType<{ className?: string }>
  /** Switched on in this tab, which its button marks with a check. */
  on: boolean
  run: () => void
}

/** The floating button's tools as they show on this page, top to bottom. */
export function useFloatingButtonTools({
  toggleSidePanel,
}: {
  toggleSidePanel: () => void
}): FloatingButtonToolView[] {
  const config = useAtomValue(configAtom)
  const sidePanelShortcut = getSidePanelShortcuts(config.sidePanel).panel
  const translationState = useAtomValue(enablePageTranslationAtom)

  return getFloatingButtonTools(config).flatMap((tool): FloatingButtonToolView[] => {
    if (tool.id === "sidePanel") {
      return [
        {
          ...tool,
          name: i18n.t("options.floatingButton.toolkit.tools.sidePanel"),
          label: i18n.t("options.floatingButton.tooltips.toggleSidePanel"),
          shortcutParts: isShortcutEmpty(sidePanelShortcut)
            ? []
            : formatHotkeyParts(sidePanelShortcut),
          Icon: IconLayoutSidebarRight,
          on: false,
          run: toggleSidePanel,
        },
      ]
    }
    if (tool.id === "difficultWords") {
      return []
    }
    return [
      {
        ...tool,
        name: i18n.t("options.floatingButton.toolkit.tools.translate"),
        label: i18n.t("options.floatingButton.tooltips.togglePageTranslation"),
        Icon: TranslateIcon,
        on: translationState.enabled,
        run: () => {
          void sendMessage("tryToSetEnablePageTranslationOnContentScript", {
            enabled: !translationState.enabled,
          })
        },
      },
    ]
  })
}
