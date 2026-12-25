export interface PopupTab {
  id: number
  url: string
}

export interface PopupTabWindow {
  id: number | null
  type: string | undefined
}

export interface PopupHost {
  readonly kind: "toolbar" | "page"
  readTab: () => Promise<PopupTab | undefined>
  readWindow: () => Promise<PopupTabWindow>
  readPageTranslationEnabled: (tabId: number) => Promise<boolean>
  reloadTab: (tabId: number) => Promise<void>
  togglePageTranslationDiagnostics: (tabId: number) => Promise<void>
  canScriptTab: (tabId: number) => Promise<boolean>
  close: () => void
}
