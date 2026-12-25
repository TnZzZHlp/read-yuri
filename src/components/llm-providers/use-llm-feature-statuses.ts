import type { FeatureKey } from "@/utils/constants/feature-providers"
import { useAtomValue } from "jotai"
import { useMemo } from "react"
import { configAtom } from "@/utils/atoms/config"
import { featureRunsOnLlm } from "@/utils/providers/llm-feature-status"

export interface LlmFeatureStatus<K extends FeatureKey = FeatureKey> {
  featureKey: K
  hasLLMProvider: boolean
}

export function useLlmFeatureStatuses<K extends FeatureKey>(
  featureKeys: readonly K[],
): LlmFeatureStatus<K>[] {
  const config = useAtomValue(configAtom)

  return useMemo(
    () =>
      featureKeys.map((featureKey) => ({
        featureKey,
        hasLLMProvider: featureRunsOnLlm(config, featureKey),
      })),
    [config, featureKeys],
  )
}
