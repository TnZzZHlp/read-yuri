import type { ReactNode } from "react"
import type { PopupWindow } from "./side-panel-tile"
import { useAtomValue } from "jotai"
import { useEffect, useState } from "react"
import { useFeatureOn } from "@/hooks/use-feature-on"
import { configAtom } from "@/utils/atoms/config"
import { isSidePanelEnabled } from "@/utils/side-panel"
import { popupHost } from "../../host"
import { FileTranslationTile } from "./file-translation-tile"
import { SidePanelTile } from "./side-panel-tile"
import { TranslationSettingsTile } from "./translation-settings-tile"

function usePopupWindow(): PopupWindow | null {
  const [popupWindow, setPopupWindow] = useState<PopupWindow | null>(null)
  useEffect(() => {
    const host = popupHost()
    void Promise.all([host.readWindow(), host.readTab()]).then(([window, tab]) =>
      setPopupWindow({ id: window.id, type: window.type, tabId: tab?.id ?? null }),
    )
  }, [])
  return popupWindow
}

export function PopupTiles() {
  const config = useAtomValue(configAtom)
  const fileTranslationOn = useFeatureOn("fileTranslation")
  const popupWindow = usePopupWindow()

  const tiles: Array<{ id: string; node: ReactNode }> = []
  if (fileTranslationOn) {
    tiles.push({ id: "fileTranslation", node: <FileTranslationTile /> })
  }
  if (isSidePanelEnabled(config)) {
    tiles.push({ id: "sidePanel", node: <SidePanelTile popupWindow={popupWindow} /> })
  }
  tiles.push({ id: "translationSettings", node: <TranslationSettingsTile /> })

  return (
    <div
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}
    >
      {tiles.map((tile) => (
        <div key={tile.id} className="flex min-w-0">
          {tile.node}
        </div>
      ))}
    </div>
  )
}
