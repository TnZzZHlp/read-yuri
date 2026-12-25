import type { APIProviderTypes } from "@read-frog/providers"
import ProviderIcon from "@/components/provider-icon"
import { useTheme } from "@/components/providers/theme-provider"
import { PROVIDER_ITEMS, getProviderItemName } from "@/utils/constants/providers"

export function ConfigHeader({
  providerType,
}: {
  providerType: APIProviderTypes
  apiKey?: string
}) {
  const { theme } = useTheme()
  const providerItem = PROVIDER_ITEMS[providerType]

  return (
    <div className="flex items-start justify-between">
      <div className="flex items-center gap-2">
        <ProviderIcon
          logo={providerItem.logo(theme)}
          name={getProviderItemName(providerType)}
          size="base"
          textClassName="font-medium"
        />
      </div>
    </div>
  )
}
