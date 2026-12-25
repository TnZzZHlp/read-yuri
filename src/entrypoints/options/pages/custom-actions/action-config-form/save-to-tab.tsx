import type { ActionAnkiSettings } from "@/types/config/connected-apps"
import { IconChevronDown, IconExternalLink } from "@tabler/icons-react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { SaveDestinationIcon } from "@/components/connected-app-icon"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/base-ui/collapsible"
import { Switch } from "@/components/ui/base-ui/switch"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { withConnectedAppTurnedOff } from "@/utils/connected-apps/action-settings"
import { buildConnectedAppRoute, getSaveToCardId } from "@/utils/navigation"
import { cn } from "@/utils/styles/utils"
import { saveToCardsOpenAtom } from "../atoms"
import { showTurnOnFailedToast, useTurnedOnSettings } from "../connected-apps/use-connected-apps"
import { useActionEditor } from "./action-editor"
import { AnkiDestinationSettings } from "./anki-destination-settings"
import { destinationName, t, useSaveSettings } from "./save-to-settings"

function DestinationCard({
  summary,
  control,
  children,
}: {
  summary: React.ReactNode
  /** Beside the title, outside the part that opens the card. */
  control?: React.ReactNode
  children: React.ReactNode
}) {
  const [openCards, setOpenCards] = useAtom(saveToCardsOpenAtom)
  const open = openCards.anki ?? true
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => setOpenCards((cards) => ({ ...cards, anki: next }))}
      id={getSaveToCardId("anki")}
      data-destination="anki"
      // Clears the narrow-width sticky top bar when a link scrolls to the card.
      className="scroll-mt-14 rounded-xl border md:scroll-mt-4"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <SaveDestinationIcon destination="anki" className="size-4.5" />
          <span className="shrink-0 text-sm font-medium">{destinationName("anki")}</span>
          <span className="min-w-0 truncate text-xs text-muted-foreground">{summary}</span>
          <IconChevronDown
            className={cn(
              "ml-auto size-4 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-180",
            )}
          />
        </CollapsibleTrigger>
        {control}
      </div>
      <CollapsibleContent className="border-t px-4 py-4">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function AnkiCard() {
  const connected = useAtomValue(configFieldsAtomMap.connectedApps).anki.connected
  const { action } = useActionEditor().state
  const { values, update } = useSaveSettings()
  const setOpenCards = useSetAtom(saveToCardsOpenAtom)
  const turnedOnSettings = useTurnedOnSettings()
  const enabled = values.anki?.enabled === true

  const connectLink = (
    <a
      href={`#${buildConnectedAppRoute("anki", { intent: "connect", actionId: action.id })}`}
      className="flex shrink-0 items-center gap-1 text-xs text-foreground hover:underline"
    >
      {t("goConnect")}
      <IconExternalLink className="size-3" />
    </a>
  )

  const setEnabled = async (checked: boolean) => {
    if (!checked) {
      const off = withConnectedAppTurnedOff(values, "anki")
      update({ anki: off.anki, saveDestination: off.saveDestination })
      return
    }
    setOpenCards((cards) => ({ ...cards, anki: true }))
    try {
      const on = await turnedOnSettings({ ...action, ...values }, "anki")
      if (on) update(on)
    } catch (error) {
      showTurnOnFailedToast(error)
    }
  }

  const summary = !connected
    ? t("notConnected")
    : !enabled
      ? t("notEnabled")
      : values.anki?.deckName

  return (
    <DestinationCard
      summary={summary}
      control={
        connected ? (
          <Switch
            checked={enabled}
            onCheckedChange={(checked) => void setEnabled(checked)}
            aria-label={destinationName("anki")}
          />
        ) : (
          connectLink
        )
      }
    >
      {!connected ? (
        <p className="text-xs text-muted-foreground">{t("anki.connectFirst")}</p>
      ) : (
        <AnkiDestinationSettings
          enabled={enabled}
          onChange={(anki: ActionAnkiSettings) => update({ anki })}
        />
      )}
    </DestinationCard>
  )
}

export function SaveToTab() {
  return (
    <div className="flex flex-col gap-4">
      <AnkiCard />
    </div>
  )
}
