// @vitest-environment jsdom
import type { WebDavSettings } from "@/utils/webdav/settings"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { buildFreshDefaultConfig } from "@/utils/constants/config"
import { syncWebDavConfig } from "@/utils/webdav/sync"
import { WebDavSyncConfigItem } from "../index"

const { glossaryStartMock, toastAddMock, mockSettings } = vi.hoisted(() => ({
  glossaryStartMock: vi.fn<(...args: any[]) => any>(),
  toastAddMock: vi.fn<(...args: any[]) => any>(),
  mockSettings: {
    url: "https://dav.example.com/dav/",
    username: "alice",
    password: "secret",
    remotePath: "/read-yuri",
    allowInsecureHttp: false,
    autoSyncEnabled: false,
    autoSyncIntervalMinutes: 30,
  } satisfies WebDavSettings,
}))

vi.mock("@/utils/atoms/webdav-sync", async () => {
  const { atom } = await import("jotai")
  return {
    webDavSettingsAtom: atom<WebDavSettings | null>(mockSettings),
    webDavSettingsHydratedAtom: atom(true),
    webDavSyncStatusAtom: atom({}),
  }
})

vi.mock("@/utils/webdav/sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/webdav/sync")>()),
  syncWebDavConfig: vi.fn<(...args: any[]) => any>(),
  syncMergedWebDavConfig: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("../use-webdav-glossary-sync", () => ({
  useWebDavGlossarySync: () => ({
    pendingPlan: null,
    isBusy: false,
    start: glossaryStartMock,
    confirm: vi.fn<(...args: any[]) => any>(),
    cancel: vi.fn<() => void>(),
  }),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: {
    add: toastAddMock,
  },
}))

vi.mock("../../google-drive-sync/components/unresolved-dialog", () => ({
  UnresolvedDialog: ({ open, onCancelled }: { open: boolean; onCancelled: () => void }) =>
    open ? (
      <div data-testid="unresolved-dialog">
        <button type="button" onClick={onCancelled}>
          cancel-conflict
        </button>
      </div>
    ) : null,
}))

vi.mock("../../google-drive-sync/components/glossary-review-dialog", () => ({
  GlossarySyncReviewDialog: () => null,
}))

vi.mock("../components/webdav-settings-dialog", () => ({
  WebDavSettingsDialog: () => null,
}))

describe("WebDavSyncConfigItem", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("does not start glossary sync when config sync fails and restores button from busy state", async () => {
    vi.mocked(syncWebDavConfig).mockRejectedValueOnce(new Error("boom"))

    render(
      <Provider>
        <WebDavSyncConfigItem />
      </Provider>,
    )

    const syncButton = screen.getByRole("button", { name: "options.preference.config.webdav.sync" })
    fireEvent.click(syncButton)

    await waitFor(() => {
      expect(toastAddMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "error",
          title: "options.preference.config.webdav.syncError",
        }),
      )
    })
    expect(glossaryStartMock).not.toHaveBeenCalled()
    expect(syncButton).not.toBeDisabled()
  })

  it("does not start glossary sync when user cancels config conflict resolution", async () => {
    const cfg = buildFreshDefaultConfig()
    vi.mocked(syncWebDavConfig).mockResolvedValueOnce({
      status: "unresolved",
      endpointKey: "alice@https://dav.example.com/dav/read-yuri",
      data: { base: cfg, local: cfg, remote: cfg },
      context: {
        endpointKey: "alice@https://dav.example.com/dav/read-yuri",
        localFingerprint: "fp",
        remoteVersion: null,
        isFirstSync: true,
      },
    })

    render(
      <Provider>
        <WebDavSyncConfigItem />
      </Provider>,
    )

    fireEvent.click(screen.getByRole("button", { name: "options.preference.config.webdav.sync" }))

    const cancelButton = await screen.findByRole("button", { name: "cancel-conflict" })
    fireEvent.click(cancelButton)

    expect(glossaryStartMock).not.toHaveBeenCalled()
  })
})
