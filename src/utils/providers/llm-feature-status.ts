import type { Config } from "@/types/config/config"
import type { FeatureKey } from "@/utils/constants/feature-providers"
import { FEATURE_PROVIDER_DEFS } from "@/utils/constants/feature-providers"
import { canResolvedProviderRefGenerateText } from "./provider-ref"
import { isUsableProviderRef, resolveProviderRefForCapability } from "./provider-registry"

export const CONTEXT_AWARE_FEATURE_KEYS = [
  "pageTranslation",
  "videoSubtitles",
  "selectionTranslation",
  "inputTranslation",
] as const satisfies readonly FeatureKey[]

export function featureRunsOnLlm(config: Config, featureKey: FeatureKey): boolean {
  const providerId = FEATURE_PROVIDER_DEFS[featureKey].getProviderId(config)
  const providerRef = resolveProviderRefForCapability(
    featureKey,
    config.providersConfig,
    providerId,
  )
  return isUsableProviderRef(providerRef) ? canResolvedProviderRefGenerateText(providerRef) : false
}
