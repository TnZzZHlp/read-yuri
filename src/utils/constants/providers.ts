import type {
  AllProviderTypes,
  APIProviderTypes,
  ProviderAttribution,
  ProviderInfo,
  ProvidersConfig,
} from "@read-frog/providers"
import type { Theme } from "@/types/config/theme"
import {
  API_PROVIDER_TYPES,
  DEFAULT_PROVIDER_CONFIG_LIST,
  isAPIProviderConfig,
  NON_API_TRANSLATE_PROVIDERS,
  PROVIDER_INFO,
  PURE_TRANSLATE_PROVIDERS,
  TRANSLATE_PROVIDER_TYPES,
} from "@read-frog/providers"
import { camelCase } from "case-anything"
import customProviderLogo from "@/assets/providers/custom-provider.svg?url&no-inline"
import customResponsesLogo from "@/assets/providers/custom-responses.svg?url&no-inline"
import deeplxLogoDark from "@/assets/providers/deeplx-dark.svg?url&no-inline"
import deeplxLogoLight from "@/assets/providers/deeplx-light.svg?url&no-inline"
import ifapiLogoDark from "@/assets/providers/ifapi-dark.svg?url&no-inline"
import ifapiLogoLight from "@/assets/providers/ifapi-light.svg?url&no-inline"
import jalapenoCloudLogo from "@/assets/providers/jalapeno-cloud.png?url&no-inline"
import tensdaqLogoColor from "@/assets/providers/tensdaq-color.svg?url&no-inline"
import { env } from "@/env"
import { omit, pick } from "@/types/utils"
import { i18n } from "@/utils/i18n"
import { getLobeIconsCDNUrlFn } from "../logo"

/** Sent to the providers that require the app's details (see `getForcedProviderHeaders`). */
export const PROVIDER_ATTRIBUTION: ProviderAttribution = {
  websiteUrl: env.WXT_WEBSITE_URL,
}

const PROVIDER_LOGOS: Record<AllProviderTypes, (theme: Theme) => string> = {
  "microsoft-translate": getLobeIconsCDNUrlFn("microsoft-color"),
  "google-translate": getLobeIconsCDNUrlFn("google-color"),
  deeplx: (theme: Theme) => (theme === "light" ? deeplxLogoLight : deeplxLogoDark),
  deepl: (theme: Theme) => (theme === "light" ? deeplxLogoLight : deeplxLogoDark),
  jalapenocloud: () => jalapenoCloudLogo,
  ifapi: (theme: Theme) => (theme === "light" ? ifapiLogoLight : ifapiLogoDark),
  atlascloud: getLobeIconsCDNUrlFn("atlascloud"),
  "openai-compatible": () => customProviderLogo,
  "open-responses": () => customResponsesLogo,
  openrouter: getLobeIconsCDNUrlFn("openrouter"),
  minimax: getLobeIconsCDNUrlFn("minimax-color"),
  siliconflow: getLobeIconsCDNUrlFn("siliconcloud-color"),
  openai: getLobeIconsCDNUrlFn("openai"),
  azure: getLobeIconsCDNUrlFn("azure-color"),
  deepseek: getLobeIconsCDNUrlFn("deepseek-color"),
  google: getLobeIconsCDNUrlFn("gemini-color"),
  anthropic: getLobeIconsCDNUrlFn("claude-color"),
  xai: getLobeIconsCDNUrlFn("grok"),
  bedrock: getLobeIconsCDNUrlFn("bedrock-color"),
  groq: getLobeIconsCDNUrlFn("groq"),
  deepinfra: getLobeIconsCDNUrlFn("deepinfra-color"),
  mistral: getLobeIconsCDNUrlFn("mistral-color"),
  togetherai: getLobeIconsCDNUrlFn("together-color"),
  cohere: getLobeIconsCDNUrlFn("cohere-color"),
  fireworks: getLobeIconsCDNUrlFn("fireworks-color"),
  cerebras: getLobeIconsCDNUrlFn("cerebras-color"),
  replicate: getLobeIconsCDNUrlFn("replicate"),
  perplexity: getLobeIconsCDNUrlFn("perplexity-color"),
  tensdaq: () => tensdaqLogoColor,
  ollama: getLobeIconsCDNUrlFn("ollama"),
  volcengine: getLobeIconsCDNUrlFn("volcengine-color"),
  alibaba: getLobeIconsCDNUrlFn("bailian-color"),
  moonshotai: getLobeIconsCDNUrlFn("moonshot"),
  huggingface: getLobeIconsCDNUrlFn("huggingface-color"),
}

export type ProviderItem = ProviderInfo & { logo: (theme: Theme) => string }

export const PROVIDER_ITEMS = Object.fromEntries(
  Object.entries(PROVIDER_INFO).map(([type, info]) => [
    type,
    {
      ...info,
      sponsor: undefined,
      logo: PROVIDER_LOGOS[type as AllProviderTypes],
    },
  ]),
) as Record<AllProviderTypes, ProviderItem>

/** Protocol-level AI API interfaces offered when adding a provider (no commercial vendor presets). */
export const AI_API_PROTOCOL_TYPES = [
  "openai-compatible",
  "open-responses",
  "anthropic",
  "google",
  "ollama",
] as const satisfies readonly APIProviderTypes[]

export type AIApiProtocolType = (typeof AI_API_PROTOCOL_TYPES)[number]

export const AI_API_PROTOCOL_INFO: Record<AIApiProtocolType, { name: string; endpoint: string }> = {
  "openai-compatible": {
    name: "OpenAI Chat Completions",
    endpoint: "/v1/chat/completions",
  },
  "open-responses": {
    name: "OpenAI Responses",
    endpoint: "/v1/responses",
  },
  anthropic: {
    name: "Anthropic Messages",
    endpoint: "/v1/messages",
  },
  google: {
    name: "Google Gemini",
    endpoint: "generateContent",
  },
  ollama: {
    name: "Ollama",
    endpoint: "/api",
  },
}

/** Resolve a provider's default description in the active interface language. */
export function getDefaultProviderDescription(providerType: APIProviderTypes): string | undefined {
  if (providerType in AI_API_PROTOCOL_INFO) {
    return undefined
  }
  const descriptionKey = camelCase(providerType)
  const description = i18n.t(
    `options.apiProviders.providers.description.${descriptionKey}` as never,
  )
  return description || undefined
}

/**
 * The providers a fresh config starts with: the machine translators. API providers are the
 * user's to add. The default ones in `DEFAULT_PROVIDER_CONFIG_LIST` stay there for the installs
 * that already have them, which config sync knows them by.
 */
export function buildDefaultProviderConfigList(): ProvidersConfig {
  return structuredClone(DEFAULT_PROVIDER_CONFIG_LIST).filter(
    (providerConfig) => !isAPIProviderConfig(providerConfig),
  )
}

export const NON_API_TRANSLATE_PROVIDER_ITEMS = pick(PROVIDER_ITEMS, NON_API_TRANSLATE_PROVIDERS)

export const TRANSLATE_PROVIDER_ITEMS = pick(PROVIDER_ITEMS, TRANSLATE_PROVIDER_TYPES)

export const PURE_TRANSLATE_PROVIDER_ITEMS = pick(
  TRANSLATE_PROVIDER_ITEMS,
  PURE_TRANSLATE_PROVIDERS,
)

export const LLM_PROVIDER_ITEMS = omit(TRANSLATE_PROVIDER_ITEMS, PURE_TRANSLATE_PROVIDERS)

export const API_PROVIDER_ITEMS = pick(PROVIDER_ITEMS, API_PROVIDER_TYPES)

export function getProviderItemName(providerType: APIProviderTypes): string {
  if (providerType in AI_API_PROTOCOL_INFO) {
    return AI_API_PROTOCOL_INFO[providerType as AIApiProtocolType].name
  }

  return PROVIDER_ITEMS[providerType].name
}
