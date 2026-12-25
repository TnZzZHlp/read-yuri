import type { ProviderConfig, ProvidersConfig } from "@read-frog/providers"
import type { ProviderCapability } from "./provider-registry"
import { isAPIProviderConfig, isCustomModelOnlyProvider } from "@read-frog/providers"
import { getProviderIdsForCapability } from "./provider-registry"

export function lacksItsKey(config: ProviderConfig): boolean {
  return (
    isAPIProviderConfig(config) &&
    !config.apiKey?.trim() &&
    config.provider !== "ollama" &&
    config.provider !== "deeplx" &&
    !isCustomModelOnlyProvider(config.provider)
  )
}

export function getUsableProviderIdsForCapability(
  capability: ProviderCapability,
  providersConfig: ProvidersConfig,
): string[] {
  const keyless = new Set(providersConfig.filter(lacksItsKey).map((provider) => provider.id))
  return getProviderIdsForCapability(capability, providersConfig, {
    requireEnable: true,
  }).filter((providerId) => !keyless.has(providerId))
}
