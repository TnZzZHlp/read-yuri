import type { SmartContextNotice } from "./notice"
import { useAtom } from "jotai"
import { HelpTooltip } from "@/components/help-tooltip"
import { useLlmFeatureStatuses } from "@/components/llm-providers/use-llm-feature-statuses"
import { Switch } from "@/components/ui/base-ui/switch"
import { toastManager } from "@/components/ui/base-ui/toast"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { getFeatureLabelI18nKey } from "@/utils/constants/feature-providers"
import { formatUiList, i18n } from "@/utils/i18n"
import { openOptionsPage } from "@/utils/navigation"
import { CONTEXT_AWARE_FEATURE_KEYS } from "@/utils/providers/llm-feature-status"
import { getSmartContextNotice } from "./notice"

const NOTICE_TOAST_ID = "popup-ai-smart-context-notice"
const NOTICE_TIMEOUT_MS = 10_000
const AI_CONTENT_AWARE_ROUTE = "/api-providers?section=ai-content-aware"

type ContextAwareFeatureKey = (typeof CONTEXT_AWARE_FEATURE_KEYS)[number]

function showNotice(notice: NonNullable<SmartContextNotice<ContextAwareFeatureKey>>) {
  const features = notice.featureKeys.map((featureKey) =>
    i18n.t(getFeatureLabelI18nKey(featureKey)),
  )
  toastManager.add({
    id: NOTICE_TOAST_ID,
    type: "warning",
    timeout: NOTICE_TIMEOUT_MS,
    title: i18n.t("popup.aiSmartContextNotice.noLlm.title"),
    description: i18n.t("popup.aiSmartContextNotice.noLlm.description", [formatUiList(features)]),
    actionProps: {
      children: i18n.t("popup.aiSmartContextNotice.noLlm.action"),
      onClick: () => void openOptionsPage({ route: AI_CONTENT_AWARE_ROUTE }),
    },
  })
}

export function AISmartContext() {
  const [translateConfig, setTranslateConfig] = useAtom(configFieldsAtomMap.pageTranslation)
  const statuses = useLlmFeatureStatuses(CONTEXT_AWARE_FEATURE_KEYS)

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-[13px] font-medium">
        {i18n.t("popup.aiSmartContext")}
        <HelpTooltip>{i18n.t("popup.aiSmartContextDescription")}</HelpTooltip>
      </span>
      <Switch
        aria-label={i18n.t("popup.aiSmartContext")}
        checked={translateConfig.enableAIContentAware}
        onCheckedChange={(checked) => {
          void setTranslateConfig({ enableAIContentAware: checked })
          if (!checked) {
            toastManager.close(NOTICE_TOAST_ID)
            return
          }
          const notice = getSmartContextNotice({ statuses })
          if (notice) showNotice(notice)
        }}
      />
    </div>
  )
}
