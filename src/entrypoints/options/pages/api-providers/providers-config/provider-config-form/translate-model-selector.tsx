import type { APIProviderConfig } from "@read-frog/providers"
import {
  isLLMProviderConfig,
  isProtocolCompatibleLLMProviderConfig,
  resolveModelId,
} from "@read-frog/providers"
import { useSelector } from "@tanstack/react-store"
import { useAutosaveContext } from "@/components/form/use-autosave"
import { i18n } from "@/utils/i18n"
import { ModelSuggestionButton } from "./components/model-suggestion-button"
import { ProviderOptionsRecommendationTrigger } from "./components/provider-options-recommendation-trigger"
import { withForm } from "./form"

export const TranslateModelSelector = withForm({
  ...{ defaultValues: {} as APIProviderConfig },
  render: function Render({ form }) {
    const providerConfig = useSelector(form.store, (state) => state.values)
    const autosave = useAutosaveContext()
    if (!isLLMProviderConfig(providerConfig)) return null

    const modelId = resolveModelId(providerConfig.model)
    const { isCustomModel, customModel, model } = providerConfig.model
    const displayedModel = isCustomModel ? (customModel ?? "") : (customModel ?? model ?? "")

    const applyRecommendedProviderOptions = (options: Record<string, unknown>) => {
      autosave.edit(() => form.setFieldValue("providerOptions", options), { immediate: true })
    }

    const recommendationTrigger = (
      <ProviderOptionsRecommendationTrigger
        providerId={providerConfig.id}
        provider={providerConfig.provider}
        modelId={modelId}
        currentProviderOptions={providerConfig.providerOptions}
        onApply={applyRecommendedProviderOptions}
      />
    )

    return (
      <div>
        <form.AppField name="model.customModel">
          {(field) => (
            <field.InputFieldAutoSave
              label={i18n.t("options.apiProviders.form.models.label")}
              labelExtra={
                <div className="flex items-center gap-2">
                  {recommendationTrigger}
                  {isProtocolCompatibleLLMProviderConfig(providerConfig) && (
                    <ModelSuggestionButton
                      providerConfig={providerConfig}
                      onSelect={(selectedModel) => {
                        autosave.edit(
                          () => {
                            form.setFieldValue("model.isCustomModel", true)
                            field.handleChange(selectedModel)
                          },
                          { immediate: true },
                        )
                      }}
                    />
                  )}
                </div>
              }
              value={displayedModel}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                if (!isCustomModel) {
                  form.setFieldValue("model.isCustomModel", true)
                }
                field.handleChange(event.target.value)
              }}
            />
          )}
        </form.AppField>
      </div>
    )
  },
})
