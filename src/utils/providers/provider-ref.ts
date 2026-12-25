import type { LLMProviderConfig, TranslateProviderConfig } from "@read-frog/providers"
import type { ResolvedProviderRef } from "./provider-registry"
import type { HostedAiTextStreamRoute } from "@/types/background-stream"
import type { Config } from "@/types/config/config"
import type { ErrorAction } from "@/utils/error-action"
import { isLLMProviderConfig } from "@read-frog/providers"
import { resolveProviderRefForCapability } from "./provider-registry"

export type SerializableProviderRef = { kind: "local"; config: TranslateProviderConfig }

export type PromptableProviderRef = { kind: "local"; config: LLMProviderConfig }

let pageTranslationProviderIdOverride: string | null = null

export function setPageTranslationProviderIdOverride(providerId: string | null): void {
  pageTranslationProviderIdOverride = providerId
}

export function getPageTranslationProviderId(config: Config): string {
  return pageTranslationProviderIdOverride ?? config.pageTranslation.providerId
}

export function resolvePageTranslationProvider(
  config: Config,
): ResolvedProviderRef<TranslateProviderConfig> {
  const providerId = getPageTranslationProviderId(config)
  const resolved = resolveProviderRefForCapability(
    "pageTranslation",
    config.providersConfig,
    providerId,
  )
  if (!resolved) {
    throw new Error(`No page translation provider for id "${providerId}"`)
  }
  return resolved
}

export function resolvePageTranslationProviderOrNull(
  config: Config,
): ResolvedProviderRef<TranslateProviderConfig> | null {
  try {
    return resolvePageTranslationProvider(config)
  } catch {
    return null
  }
}

export function getProviderCacheIdentity(ref: SerializableProviderRef): string {
  return JSON.stringify(ref.config)
}

export function canProviderRefGenerateText(
  ref: SerializableProviderRef,
): ref is PromptableProviderRef {
  return isLLMProviderConfig(ref.config)
}

export function canResolvedProviderRefGenerateText(
  ref: ResolvedProviderRef,
): ref is ResolvedProviderRef<LLMProviderConfig> {
  return isLLMProviderConfig(ref.config)
}

export async function serializeProviderRef(
  provider: ResolvedProviderRef<LLMProviderConfig>,
  route?: HostedAiTextStreamRoute,
): Promise<PromptableProviderRef>
export async function serializeProviderRef(
  provider: ResolvedProviderRef<TranslateProviderConfig>,
  route?: HostedAiTextStreamRoute,
): Promise<SerializableProviderRef>
export async function serializeProviderRef(
  provider: ResolvedProviderRef<TranslateProviderConfig>,
  _route?: HostedAiTextStreamRoute,
): Promise<SerializableProviderRef> {
  return { kind: "local", config: provider.config }
}

export type ProviderAvailability<Ref extends SerializableProviderRef = SerializableProviderRef> =
  | { available: true; providerRef: Ref }
  | {
      available: false
      message: string
      action?: ErrorAction
    }

export async function checkProviderAvailability(
  provider: ResolvedProviderRef<LLMProviderConfig>,
  route?: HostedAiTextStreamRoute,
): Promise<ProviderAvailability<PromptableProviderRef>>
export async function checkProviderAvailability(
  provider: ResolvedProviderRef<TranslateProviderConfig>,
  route?: HostedAiTextStreamRoute,
): Promise<ProviderAvailability>
export async function checkProviderAvailability(
  provider: ResolvedProviderRef<TranslateProviderConfig>,
  route?: HostedAiTextStreamRoute,
): Promise<ProviderAvailability> {
  return { available: true, providerRef: await serializeProviderRef(provider, route) }
}
