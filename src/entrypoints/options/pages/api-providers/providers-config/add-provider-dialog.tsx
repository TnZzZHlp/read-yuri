import type { AIApiProtocolType } from "@/utils/constants/providers"
import { useSetAtom, useStore } from "jotai"
import { requestEditorNavigationAtom } from "@/components/form/autosave-navigation"
import ProviderIcon from "@/components/provider-icon"
import { useTheme } from "@/components/providers/theme-provider"
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/base-ui/dialog"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import {
  AI_API_PROTOCOL_INFO,
  AI_API_PROTOCOL_TYPES,
  API_PROVIDER_ITEMS,
} from "@/utils/constants/providers"
import { i18n } from "@/utils/i18n"
import { selectedProviderIdAtom } from "./atoms"
import { addProvider } from "./utils"

export default function AddProviderDialog({ onClose }: { onClose: () => void }) {
  const store = useStore()
  const requestNavigation = useSetAtom(requestEditorNavigationAtom)
  const setProvidersConfig = useSetAtom(configFieldsAtomMap.providersConfig)
  const setSelectedProviderId = useSetAtom(selectedProviderIdAtom)

  const handleAddProvider = async (providerType: AIApiProtocolType) => {
    await requestNavigation(async () => {
      await addProvider(
        providerType,
        store.get(configFieldsAtomMap.providersConfig),
        setProvidersConfig,
        setSelectedProviderId,
      )
      onClose()
    })
  }

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{i18n.t("options.apiProviders.dialog.title")}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-1 gap-2 py-2 sm:grid-cols-2">
        {AI_API_PROTOCOL_TYPES.map((providerType) => (
          <ProtocolButton
            key={providerType}
            providerType={providerType}
            handleAddProvider={handleAddProvider}
          />
        ))}
      </div>
    </DialogContent>
  )
}

function ProtocolButton({
  providerType,
  handleAddProvider,
}: {
  providerType: AIApiProtocolType
  handleAddProvider: (providerType: AIApiProtocolType) => void
}) {
  const { theme } = useTheme()
  const info = AI_API_PROTOCOL_INFO[providerType]
  return (
    <button
      type="button"
      className="flex items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/70"
      onClick={() => handleAddProvider(providerType)}
    >
      <ProviderIcon logo={API_PROVIDER_ITEMS[providerType].logo(theme)} size="md" />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium">{info.name}</span>
        <span className="truncate font-mono text-xs text-muted-foreground">{info.endpoint}</span>
      </div>
    </button>
  )
}
