import type { ComponentProps } from "react"
import type { Theme } from "@/types/config/theme"
import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import ProviderIcon from "@/components/provider-icon"
import { PROVIDER_ITEMS } from "@/utils/constants/providers"
import { getProviderLogo, getProviderName } from "@/utils/providers/provider-display"

type ModelIconSize = "sm" | "base"

export function getModelVendorLogo(vendor: string | null | undefined, theme: Theme): string | null {
  if (typeof vendor !== "string" || !Object.hasOwn(PROVIDER_ITEMS, vendor)) {
    return null
  }
  return PROVIDER_ITEMS[vendor as keyof typeof PROVIDER_ITEMS].logo(theme)
}

export function ProviderOptionIcon({
  provider,
  theme,
  size = "sm",
  ...props
}: {
  provider: ProviderSelectorOption
  theme: Theme
  size?: ModelIconSize
} & Pick<ComponentProps<typeof ProviderIcon>, "className" | "textClassName">) {
  return (
    <ProviderIcon
      logo={getProviderLogo(provider, theme)}
      name={getProviderName(provider)}
      size={size}
      {...props}
    />
  )
}
