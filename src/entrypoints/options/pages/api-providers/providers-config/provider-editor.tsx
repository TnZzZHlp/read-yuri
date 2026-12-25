import type { APIProviderConfig } from "@read-frog/providers"
import type { AutosaveController } from "@/components/form/autosave-controller"
import type { FeatureKey } from "@/utils/constants/feature-providers"
import { isLLMProvider } from "@read-frog/providers"
import { IconChevronRight } from "@tabler/icons-react"
import { useSelector } from "@tanstack/react-store"
import { useAtomValue, useSetAtom } from "jotai"
import { createContext, use, useId, useState } from "react"
import { useAutosave } from "@/components/form/use-autosave"
import ProviderIcon from "@/components/provider-icon"
import { useTheme } from "@/components/providers/theme-provider"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/base-ui/alert-dialog"
import { Button } from "@/components/ui/base-ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/base-ui/collapsible"
import { Switch } from "@/components/ui/base-ui/switch"
import { configAtom, configFieldsAtomMap, writeConfigAtom } from "@/utils/atoms/config"
import {
  buildFeatureProviderPatch,
  FEATURE_PROVIDER_DEFS,
  getAvailableFeatureKeys,
  getFeatureLabelI18nKey,
} from "@/utils/constants/feature-providers"
import { API_PROVIDER_ITEMS } from "@/utils/constants/providers"
import { getSelectionToolbarActions, patchSelectionToolbarAction } from "@/utils/custom-actions"
import { i18n } from "@/utils/i18n"
import { providerSupportsTranslationOnlyMode } from "@/utils/providers/translation-only-gate"
import { cn } from "@/utils/styles/utils"
import { APIKeyField } from "./provider-config-form/api-key-field"
import { ChatImagesField } from "./provider-config-form/chat-images-field"
import { AdvancedOptionsSection } from "./provider-config-form/components/advanced-options-section"
import { ConfigHeader as ProviderConfigHeader } from "./provider-config-form/config-header"
import { formOpts, useAppForm } from "./provider-config-form/form"
import { ProviderHeadersField } from "./provider-config-form/provider-headers-field"
import { ProviderOptionsField } from "./provider-config-form/provider-options-field"
import { ProviderSpecificSettingsField } from "./provider-config-form/provider-specific-settings-field"
import { ProviderURLField } from "./provider-config-form/provider-url-field"
import { ReasoningField } from "./provider-config-form/reasoning-field"
import { TemperatureField } from "./provider-config-form/temperature-field"
import { TranslateModelSelector } from "./provider-config-form/translate-model-selector"

interface ProviderIdentity {
  id: string
  logo: string
  name: string
  /**
   * Set for a Built-in AI model, which shows its vendor's logo with the frog
   * on it; null when its vendor is unknown. Undefined for the user's own.
   */
  vendor?: string | null
}

interface ProviderEditorContextValue {
  state: {
    identity: ProviderIdentity
    assignmentTarget: {
      providerId: string
      providerType?: APIProviderConfig["provider"]
    }
  }
  actions: {
    assignFeature: (featureKey: FeatureKey) => Promise<void>
    assignLanguageDetection: () => Promise<void>
    assignCustomAction: (actionId: string) => Promise<void>
    duplicate?: () => Promise<void>
    delete?: () => Promise<void>
  }
}

const ProviderEditorContext = createContext<ProviderEditorContextValue | null>(null)

export function useProviderEditor() {
  const context = use(ProviderEditorContext)
  if (!context) {
    throw new Error("ProviderEditor components must be rendered inside a ProviderEditor Provider")
  }
  return context
}

function useRequiredProviderCommand(command: "duplicate" | "delete") {
  const action = useProviderEditor().actions[command]
  if (!action) {
    throw new Error(`ProviderEditor.${command} is unavailable in this composition`)
  }
  return action
}

function useProviderEditorValue({
  identity,
  providerType,
  duplicate,
  delete: deleteProvider,
}: {
  identity: ProviderIdentity
  providerType?: APIProviderConfig["provider"]
  duplicate?: () => Promise<void>
  delete?: () => Promise<void>
}): ProviderEditorContextValue {
  const config = useAtomValue(configAtom)
  const setConfig = useSetAtom(writeConfigAtom)
  const providerId = identity.id

  const getEnabledProvidersConfig = () => {
    const provider = config.providersConfig.find((item) => item.id === providerId)
    if (!provider || provider.enabled) {
      return undefined
    }

    return config.providersConfig.map((item) =>
      item.id === providerId ? { ...item, enabled: true } : item,
    )
  }

  const getAssignmentProvidersPatch = () => {
    const providersConfig = getEnabledProvidersConfig()
    return providersConfig ? { providersConfig } : {}
  }

  return {
    state: {
      identity,
      assignmentTarget: {
        providerId,
        ...(providerType ? { providerType } : {}),
      },
    },
    actions: {
      assignFeature: async (featureKey) => {
        await setConfig({
          ...buildFeatureProviderPatch({ [featureKey]: providerId }),
          ...getAssignmentProvidersPatch(),
        })
      },
      assignLanguageDetection: async () => {
        await setConfig({
          languageDetection: {
            mode: "llm",
            providerId,
          },
          ...getAssignmentProvidersPatch(),
        })
      },
      assignCustomAction: async (actionId) => {
        await setConfig({
          selectionToolbar: patchSelectionToolbarAction(config.selectionToolbar, actionId, {
            providerId,
          }),
          ...getAssignmentProvidersPatch(),
        })
      },
      ...(duplicate ? { duplicate } : {}),
      ...(deleteProvider ? { delete: deleteProvider } : {}),
    },
  }
}

export function useProviderForm(
  providerConfig: APIProviderConfig,
  save: (providerConfig: APIProviderConfig, changes: Partial<APIProviderConfig>) => Promise<void>,
) {
  const form = useAppForm({
    ...formOpts,
    defaultValues: providerConfig,
    onSubmitMeta: { revision: 0 },
    onSubmit: async ({ value, meta }) => {
      await autosave.commit(value, meta.revision)
    },
  })
  const autosave: AutosaveController<APIProviderConfig> = useAutosave({
    initialValue: providerConfig,
    getDraft: () => form.state.values,
    setField: (key, value) =>
      form.setFieldValue(key, value as never, { dontUpdateMeta: true, dontRunListeners: true }),
    reset: (value) => form.reset(value),
    submit: (revision) => form.handleSubmit({ revision }),
    persist: save,
  })
  return { form, autosave }
}

type ProviderForm = ReturnType<typeof useProviderForm>["form"]

const ApiProviderFormContext = createContext<ProviderForm | null>(null)

function useApiProviderForm() {
  const form = use(ApiProviderFormContext)
  if (!form) {
    throw new Error("ProviderEditor form fields require a CustomProviderEditor Provider")
  }
  return form
}

function CustomProvider({
  providerConfig,
  form,
  duplicate,
  delete: deleteProvider,
  children,
}: {
  providerConfig: APIProviderConfig
  form: ProviderForm
  duplicate: () => Promise<void>
  delete: () => Promise<void>
  children: React.ReactNode
}) {
  const { theme } = useTheme()
  const provider = API_PROVIDER_ITEMS[providerConfig.provider]
  const value = useProviderEditorValue({
    identity: {
      id: providerConfig.id,
      logo: provider.logo(theme),
      name: providerConfig.name,
    },
    providerType: providerConfig.provider,
    duplicate,
    delete: deleteProvider,
  })

  return (
    <ProviderEditorContext value={value}>
      <ApiProviderFormContext value={form}>{children}</ApiProviderFormContext>
    </ProviderEditorContext>
  )
}

function Form({ children }: { children: React.ReactNode }) {
  const form = useApiProviderForm()
  return <form.AppForm>{children}</form.AppForm>
}

function Identity() {
  const { identity } = useProviderEditor().state
  return (
    <ProviderIcon
      logo={identity.logo}
      name={identity.name}
      size="base"
      textClassName="font-medium"
    />
  )
}

function Attribution({ children }: { children: React.ReactNode }) {
  return <p className="text-sm leading-6 text-muted-foreground">{children}</p>
}

function ConfigHeader() {
  const form = useApiProviderForm()
  const providerType = useSelector(form.store, (state) => state.values.provider)
  const apiKey = useSelector(form.store, (state) => state.values.apiKey)
  return <ProviderConfigHeader providerType={providerType} apiKey={apiKey} />
}

function NameField() {
  const form = useApiProviderForm()
  const providerId = useProviderEditor().state.identity.id
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)

  return (
    <form.AppField
      name="name"
      validators={{
        onChange: ({ value }) => {
          // Two providers may have one name (sync keeps both of two made
          // alike on two devices), and every save runs this check: only a
          // name the user gives this provider here is checked.
          const stored = providersConfig.find((provider) => provider.id === providerId)
          if (value === stored?.name) return undefined
          const providerWithSameName = providersConfig.find(
            (provider) => provider.name === value && provider.id !== providerId,
          )
          return providerWithSameName
            ? i18n.t("options.apiProviders.form.duplicateProviderName", [value])
            : undefined
        },
      }}
    >
      {(field) => (
        <field.InputFieldAutoSave label={i18n.t("options.apiProviders.form.fields.name")} />
      )}
    </form.AppField>
  )
}

function DescriptionField() {
  const form = useApiProviderForm()
  return (
    <form.AppField name="description">
      {(field) => (
        <field.InputFieldAutoSave label={i18n.t("options.apiProviders.form.fields.description")} />
      )}
    </form.AppField>
  )
}

function ConnectionFields() {
  const form = useApiProviderForm()
  return (
    <>
      <APIKeyField form={form} />
      <ProviderURLField form={form} />
    </>
  )
}

function ProviderSpecificFields() {
  return <ProviderSpecificSettingsField form={useApiProviderForm()} />
}

function TranslationModelFields() {
  const form = useApiProviderForm()
  return (
    <>
      <TranslateModelSelector form={form} />
      <ReasoningField form={form} />
    </>
  )
}

/** What Chat sends the provider's model: whether that takes images. */
function ChatFields() {
  return <ChatImagesField form={useApiProviderForm()} />
}

function AdvancedFields() {
  const form = useApiProviderForm()
  return (
    <AdvancedOptionsSection>
      <TemperatureField form={form} />
      <ProviderOptionsField form={form} />
      <ProviderHeadersField form={form} />
    </AdvancedOptionsSection>
  )
}

function Assignments({
  children,
  defaultOpen = false,
  className,
}: {
  children: React.ReactNode
  defaultOpen?: boolean
  /** For the list of rows. */
  className?: string
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen)

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <CollapsibleTrigger className="flex cursor-pointer items-center gap-2 py-2 text-sm text-muted-foreground hover:text-foreground">
        <IconChevronRight
          className={cn("size-4 transition-transform duration-200", isOpen && "rotate-90")}
        />
        <span>{i18n.t("options.apiProviders.featureProviders.title")}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className={cn("flex flex-col gap-3", className)}>{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function AssignmentRow({
  checked,
  children,
  disabled = false,
  onCheckedChange,
  renderTrailing,
}: {
  checked: boolean
  children: React.ReactNode
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
  renderTrailing?: (nameId: string) => React.ReactNode
}) {
  const nameId = useId()
  const label = (
    <label className="flex w-fit items-center gap-2">
      <Switch checked={checked} disabled={checked || disabled} onCheckedChange={onCheckedChange} />
      <span id={nameId} className="text-sm">
        {children}
      </span>
    </label>
  )
  if (renderTrailing === undefined) {
    return label
  }
  return (
    <div className="flex items-center justify-between gap-3">
      {label}
      {renderTrailing(nameId)}
    </div>
  )
}

function CompatibleFeatureAssignments() {
  const {
    state: {
      assignmentTarget: { providerId, providerType },
    },
    actions,
  } = useProviderEditor()
  const config = useAtomValue(configAtom)

  if (!providerType) {
    return null
  }

  return getAvailableFeatureKeys(config)
    .filter(
      (featureKey) =>
        FEATURE_PROVIDER_DEFS[featureKey].isProvider(providerType) &&
        // While translationOnly page mode is active, providers without markup
        // support cannot take the page-translate assignment (translation-only-gate.ts).
        !(
          featureKey === "pageTranslation" &&
          config.pageTranslation.mode === "translationOnly" &&
          !providerSupportsTranslationOnlyMode(providerType)
        ),
    )
    .map((featureKey) => {
      const isAssigned = FEATURE_PROVIDER_DEFS[featureKey].getProviderId(config) === providerId
      return (
        <AssignmentRow
          key={featureKey}
          checked={isAssigned}
          onCheckedChange={(checked) => {
            if (checked) void actions.assignFeature(featureKey)
          }}
        >
          {i18n.t(getFeatureLabelI18nKey(featureKey))}
        </AssignmentRow>
      )
    })
}

function LanguageDetectionAssignment({ disabled = false }: { disabled?: boolean } = {}) {
  const {
    state: {
      assignmentTarget: { providerId, providerType },
    },
    actions,
  } = useProviderEditor()
  const config = useAtomValue(configAtom)

  if (providerType && !isLLMProvider(providerType)) {
    return null
  }

  const isAssigned =
    config.languageDetection.mode === "llm" && config.languageDetection.providerId === providerId

  return (
    <AssignmentRow
      checked={isAssigned}
      disabled={disabled}
      onCheckedChange={(checked) => {
        if (checked) void actions.assignLanguageDetection()
      }}
    >
      {i18n.t("options.apiProviders.languageDetection.title")}
    </AssignmentRow>
  )
}

function FeatureAssignment({
  featureKey,
  disabled = false,
  renderTrailing,
}: {
  featureKey: FeatureKey
  disabled?: boolean
  renderTrailing?: (nameId: string) => React.ReactNode
}) {
  const {
    state: {
      assignmentTarget: { providerId },
    },
    actions,
  } = useProviderEditor()
  const config = useAtomValue(configAtom)
  const isAssigned = FEATURE_PROVIDER_DEFS[featureKey].getProviderId(config) === providerId

  return (
    <AssignmentRow
      checked={isAssigned}
      disabled={disabled}
      onCheckedChange={(checked) => {
        if (checked) void actions.assignFeature(featureKey)
      }}
      renderTrailing={renderTrailing && ((nameId) => (isAssigned ? renderTrailing(nameId) : null))}
    >
      {i18n.t(getFeatureLabelI18nKey(featureKey))}
    </AssignmentRow>
  )
}

function CustomActionAssignments({
  disabled = false,
  renderTrailing,
}: {
  disabled?: boolean
  renderTrailing?: (actionId: string, nameId: string) => React.ReactNode
}) {
  const {
    state: {
      assignmentTarget: { providerId, providerType },
    },
    actions,
  } = useProviderEditor()
  const config = useAtomValue(configAtom)

  if (providerType && !isLLMProvider(providerType)) {
    return null
  }

  const assignable = getSelectionToolbarActions(config.selectionToolbar)
  return assignable.map((action) => {
    const isAssigned = action.providerId === providerId
    return (
      <AssignmentRow
        key={action.id}
        checked={isAssigned}
        disabled={disabled}
        onCheckedChange={(checked) => {
          if (checked) void actions.assignCustomAction(action.id)
        }}
        renderTrailing={
          renderTrailing && ((nameId) => (isAssigned ? renderTrailing(action.id, nameId) : null))
        }
      >
        {action.name}
      </AssignmentRow>
    )
  })
}

function DuplicateButton() {
  const duplicate = useRequiredProviderCommand("duplicate")
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => void duplicate()}>
      {i18n.t("options.apiProviders.form.duplicate")}
    </Button>
  )
}

function DeleteButton() {
  const deleteProvider = useRequiredProviderCommand("delete")
  const [open, setOpen] = useState(false)

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button type="button" variant="destructive" size="sm" />}>
        {i18n.t("options.apiProviders.form.delete")}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {i18n.t("options.apiProviders.form.deleteDialog.title")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {i18n.t("options.apiProviders.form.deleteDialog.description")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            {i18n.t("options.apiProviders.form.deleteDialog.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => void deleteProvider()}>
            {i18n.t("options.apiProviders.form.deleteDialog.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export const ProviderEditor = {
  Form,
  Identity,
  Attribution,
  ConfigHeader,
  NameField,
  DescriptionField,
  ConnectionFields,
  ProviderSpecificFields,
  TranslationModelFields,
  ChatFields,
  AdvancedFields,
  Assignments,
  AssignmentRow,
  CompatibleFeatureAssignments,
  FeatureAssignment,
  LanguageDetectionAssignment,
  CustomActionAssignments,
  DuplicateButton,
  DeleteButton,
}

export const CustomProviderEditor = {
  Provider: CustomProvider,
}
