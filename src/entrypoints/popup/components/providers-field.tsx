import type { ProvidersConfig } from "@read-frog/providers"
import type { Config } from "@/types/config/config"
import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import type { ProviderCapability } from "@/utils/providers/provider-registry"
import { useAtomValue } from "jotai"
import { useMemo } from "react"
import { HelpTooltip } from "@/components/help-tooltip"
import { FeatureProviderSelectorList } from "@/components/llm-providers/feature-provider-selector-list"
import { useTheme } from "@/components/providers/theme-provider"
import { Avatar, AvatarGroup, AvatarGroupCount, AvatarImage } from "@/components/ui/base-ui/avatar"
import { Button } from "@/components/ui/base-ui/button"
import { Drawer, DrawerBody, DrawerContent, DrawerTrigger } from "@/components/ui/base-ui/drawer"
import { configAtom, configFieldsAtomMap } from "@/utils/atoms/config"
import { FEATURE_PROVIDER_DEFS, getShownFeatureKeys } from "@/utils/constants/feature-providers"
import { getSelectionToolbarActions } from "@/utils/custom-actions"
import { isFeatureOn } from "@/utils/features"
import { i18n } from "@/utils/i18n"
import { getProviderLogo, getProviderName } from "@/utils/providers/provider-display"
import { getSelectableProvidersForCapability } from "@/utils/providers/provider-registry"

const VISIBLE_PROVIDER_COUNT = 5

interface SelectedProviderSlot {
  provider: ProviderSelectorOption
  capability: ProviderCapability
}

function getSelectedProviderOptions(
  config: Config,
  providersConfig: ProvidersConfig,
): SelectedProviderSlot[] {
  const selectedProviders: SelectedProviderSlot[] = []

  const addProvider = (capability: ProviderCapability, providerId: string) => {
    const selectedProvider = getSelectableProvidersForCapability(capability, providersConfig).find(
      (providerOption) => providerOption.id === providerId,
    )
    if (!selectedProvider) {
      return
    }

    selectedProviders.push({ provider: selectedProvider, capability })
  }

  for (const featureKey of getShownFeatureKeys(config)) {
    addProvider(featureKey, FEATURE_PROVIDER_DEFS[featureKey].getProviderId(config))
  }

  const actions = isFeatureOn(config, "customActions")
    ? getSelectionToolbarActions(config.selectionToolbar)
    : []
  for (const action of actions) {
    if (action.enabled === false) {
      continue
    }
    addProvider("customAction", action.providerId)
  }

  return selectedProviders
}

function ProviderAvatarSummary({ slots }: { slots: SelectedProviderSlot[] }) {
  const { theme } = useTheme()
  const visibleSlots = slots.slice(0, VISIBLE_PROVIDER_COUNT)
  const remainingCount = slots.length - visibleSlots.length
  const providerKeyCounts = new Map<string, number>()

  return (
    <AvatarGroup>
      {visibleSlots.map(({ provider }) => {
        const name = getProviderName(provider)
        const providerKeyCount = providerKeyCounts.get(provider.id) ?? 0
        providerKeyCounts.set(provider.id, providerKeyCount + 1)
        const logo = getProviderLogo(provider, theme)

        return (
          <Avatar
            key={`${provider.id}-${providerKeyCount}`}
            size="sm"
            className="items-center justify-center bg-white dark:bg-muted"
          >
            <AvatarImage src={logo} alt={name} className="size-3.5 rounded-none object-contain" />
          </Avatar>
        )
      })}
      {remainingCount > 0 && <AvatarGroupCount>{`+${remainingCount}`}</AvatarGroupCount>}
    </AvatarGroup>
  )
}

export default function ProvidersField() {
  const config = useAtomValue(configAtom)
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)

  const selectedProviders = useMemo(
    () => getSelectedProviderOptions(config, providersConfig),
    [config, providersConfig],
  )

  return (
    <Drawer>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[13px] font-medium">
          {i18n.t("popup.providers.title")}
          <HelpTooltip>{i18n.t("popup.providers.description")}</HelpTooltip>
        </span>
        <DrawerTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              className="-me-[11px]"
              aria-label={i18n.t("popup.providers.open")}
            />
          }
        >
          <ProviderAvatarSummary slots={selectedProviders} />
        </DrawerTrigger>
      </div>
      <DrawerContent>
        <DrawerBody className="p-4" data-base-ui-swipe-ignore="">
          <FeatureProviderSelectorList providerSelectorTriggerSize="sm" />
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  )
}
