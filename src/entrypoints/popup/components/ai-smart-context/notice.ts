export type SmartContextNotice<K extends string = string> = {
  kind: "noLlm"
  featureKeys: readonly K[]
} | null

export function getSmartContextNotice<K extends string>({
  statuses,
}: {
  statuses: readonly { featureKey: K; hasLLMProvider: boolean }[]
}): SmartContextNotice<K> {
  const featureKeys = statuses
    .filter((status) => !status.hasLLMProvider)
    .map((status) => status.featureKey)
  return featureKeys.length > 0 ? { kind: "noLlm", featureKeys } : null
}
