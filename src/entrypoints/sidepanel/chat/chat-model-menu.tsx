import type { FocusEvent } from "react"
import { IconChevronDown } from "@tabler/icons-react"
import { useRef } from "react"
import {
  getProviderSelectorGroups,
  ProviderOptionContent,
  ProviderSelection,
} from "@/components/llm-providers/provider-selector"
import { useFeatureProvider } from "@/components/llm-providers/use-feature-providers"
import { useTheme } from "@/components/providers/theme-provider"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuList,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/base-ui/dropdown-menu"
import { i18n } from "@/utils/i18n"
import { cn } from "@/utils/styles/utils"

export function ChatModelMenu() {
  const { theme } = useTheme()
  const { providers, providerId, setProviderId } = useFeatureProvider("chat")
  const current = providers.find((provider) => provider.id === providerId)
  const needsReselect = providerId !== "" && current === undefined
  const groups = getProviderSelectorGroups(providers)
  const focusCheckedRow = useFocusCheckedRowOnKeyboardOpen()

  return (
    <DropdownMenu onOpenChange={focusCheckedRow.onOpenChange}>
      <DropdownMenuTrigger
        disabled={providers.length === 0}
        className={cn(
          "-ml-0.5 flex h-7 w-auto max-w-full min-w-0 shrink items-center gap-1.5 rounded-[min(var(--radius-md),10px)] border border-transparent py-2 pr-2 pl-1.5 text-sm leading-normal whitespace-nowrap transition-colors outline-none select-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
          !current && !needsReselect && "text-muted-foreground",
        )}
      >
        <ProviderSelection
          provider={current}
          providers={providers}
          placeholder={i18n.t("sidePanel.chat.model")}
          needsReselect={needsReselect}
          theme={theme}
          nameClassName="leading-normal"
        />
        <IconChevronDown className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-auto min-w-56">
        <DropdownMenuList onFocus={focusCheckedRow.onListFocus}>
          <DropdownMenuRadioGroup
            value={providerId}
            onValueChange={(id: string) => setProviderId(id)}
          >
            {groups.map((group) => (
              <DropdownMenuGroup key={group.labelKey}>
                {groups.length > 1 && (
                  <DropdownMenuLabel className="font-normal">
                    {i18n.t(group.labelKey)}
                  </DropdownMenuLabel>
                )}
                {group.providers.map((provider) => (
                  <DropdownMenuRadioItem key={provider.id} value={provider.id} closeOnClick>
                    <ProviderOptionContent provider={provider} theme={theme} />
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuList>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function useFocusCheckedRowOnKeyboardOpen() {
  const focusChecked = useRef(false)
  return {
    onOpenChange: (open: boolean, details: { reason?: string }) => {
      focusChecked.current = open && details.reason === "trigger-press"
    },
    onListFocus: (event: FocusEvent<HTMLDivElement>) => {
      if (!focusChecked.current) return
      focusChecked.current = false
      const checked = event.currentTarget.querySelector<HTMLElement>(
        '[role="menuitemradio"][aria-checked="true"]',
      )
      checked?.focus()
    },
  }
}
