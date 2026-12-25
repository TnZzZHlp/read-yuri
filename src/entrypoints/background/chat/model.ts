import type { LocalGenerateTextParams } from "@read-frog/providers"
import type { Instructions, JSONValue, LanguageModel } from "ai"
import type { FeatureProviderAnalytics } from "@/types/analytics"
import type { ContextLimits } from "@/utils/chat/budget"
import type { ChatImageFamily } from "@/utils/chat/images"
import {
  buildLocalGenerateTextParams,
  isLLMProviderConfig,
  ProviderSetupError,
  resolveModelId,
} from "@read-frog/providers"
import { getLanguageModelForConfig } from "@read-frog/providers/ai-sdk"
import { classifyProviderConfig } from "@/utils/analytics-provider"
import { OWN_PROVIDER_CHAT_LIMITS } from "@/utils/chat/budget"
import { chatReadsImages, imageFamilyOf } from "@/utils/chat/image-input"
import { getProviderConfigById } from "@/utils/config/helpers"
import { getLocalConfig } from "@/utils/config/storage"
import { PROVIDER_ATTRIBUTION } from "@/utils/constants/providers"
import { i18n } from "@/utils/i18n"
import { isAnthropicModel, toModelInstructions } from "@/utils/providers/prompt-cache"

export interface ChatModel {
  model: LanguageModel
  name: string
  instructions: (system: string) => Instructions
  settings: Partial<LocalGenerateTextParams>
  limits: ContextLimits
  imageInput: boolean
  imageFamily: ChatImageFamily
  key: string
  builtIn: boolean
  provider: FeatureProviderAnalytics
}

const ANTHROPIC_AUTOMATIC_CACHE: Record<string, JSONValue> = {
  cacheControl: { type: "ephemeral" },
}

export async function resolveChatModel(_options: { conversationId: string }): Promise<ChatModel> {
  const config = await getLocalConfig()
  const providerId = config?.chat.providerId
  if (!config || !providerId) {
    throw new ProviderSetupError(i18n.t("sidePanel.chat.errors.noModel"))
  }

  const providerConfig = getProviderConfigById(config.providersConfig, providerId)
  if (!providerConfig || !isLLMProviderConfig(providerConfig) || !providerConfig.enabled) {
    throw new ProviderSetupError(i18n.t("sidePanel.chat.errors.noModel"))
  }

  const model = getLanguageModelForConfig(providerConfig, PROVIDER_ATTRIBUTION)
  const params = buildLocalGenerateTextParams(providerConfig)
  const settings: LocalGenerateTextParams = isAnthropicModel(model)
    ? {
        ...params,
        providerOptions: {
          ...params.providerOptions,
          anthropic: { ...params.providerOptions?.anthropic, ...ANTHROPIC_AUTOMATIC_CACHE },
        },
      }
    : params

  return {
    model,
    name: providerConfig.name,
    instructions: (system) => toModelInstructions([system], model) ?? system,
    settings,
    limits: OWN_PROVIDER_CHAT_LIMITS,
    imageInput: chatReadsImages(config, providerId),
    imageFamily: imageFamilyOf(resolveModelId(providerConfig.model)),
    key: JSON.stringify([
      providerConfig.id,
      providerConfig.provider,
      resolveModelId(providerConfig.model),
      params.reasoning ?? null,
      params.providerOptions ?? null,
    ]),
    builtIn: false,
    provider: classifyProviderConfig(providerConfig),
  }
}
