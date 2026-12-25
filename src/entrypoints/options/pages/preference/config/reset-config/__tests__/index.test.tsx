// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import { DEFAULT_PROVIDER_CONFIG } from "@read-frog/providers"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { storage } from "#imports"
import { configAtom } from "@/utils/atoms/config"
import { buildFreshDefaultConfig, CONFIG_STORAGE_KEY } from "@/utils/constants/config"
import { ResetConfigItem } from ".."

const { calls, stored, writes } = vi.hoisted(() => {
  // What `readStoredConfig` gives: set by each test.
  const readable: { config: unknown } = { config: null }
  return {
    calls: [] as string[],
    stored: readable,
    writes: [] as unknown[],
  }
})

vi.mock("@/utils/config/storage", () => ({
  readStoredConfig: async () => {
    calls.push("read")
    return { config: stored.config }
  },
}))

vi.mock("@/utils/backup/storage", () => ({
  addBackup: async (config: unknown) => {
    calls.push(`backup ${JSON.stringify(config)}`)
  },
}))

vi.mock("@/utils/atoms/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/atoms/config")>()
  const { atom } = await import("jotai")
  return {
    ...actual,
    writeConfigAtom: atom(null, async (_get, _set, update: unknown) => {
      calls.push("write")
      writes.push(update)
    }),
  }
})

function freshConfig(): Config {
  return structuredClone(buildFreshDefaultConfig())
}

async function reset() {
  // Where the config atom reads it from once mounted.
  await storage.setItem(`local:${CONFIG_STORAGE_KEY}`, freshConfig())
  const store = createStore()
  store.set(configAtom, freshConfig())
  render(
    <Provider store={store}>
      <ResetConfigItem />
    </Provider>,
  )
  fireEvent.click(
    screen.getByRole("button", { name: "options.preference.config.reset.dialog.trigger" }),
  )
  const confirm = await screen.findByRole("button", {
    name: "options.preference.config.reset.dialog.confirm",
  })
  return { confirm }
}

describe("ResetConfigItem", () => {
  beforeEach(() => {
    calls.length = 0
    writes.length = 0
    stored.config = freshConfig()
  })

  it("backs the config up before it resets it", async () => {
    const { confirm } = await reset()

    fireEvent.click(confirm)

    await waitFor(() => expect(calls).toContain("write"))
    expect(calls).toEqual(["read", `backup ${JSON.stringify(stored.config)}`, "write"])
  })

  it("clears the API keys and headers the providers had", async () => {
    const config = freshConfig()
    config.providersConfig.push({
      ...DEFAULT_PROVIDER_CONFIG["openai-compatible"],
      id: "custom-provider",
      apiKey: "sk-old",
      headers: { "X-Team": "1" },
    })
    stored.config = config
    const { confirm } = await reset()

    fireEvent.click(confirm)

    await waitFor(() => expect(calls).toContain("write"))
    const written = writes[0] as Config
    expect(written.providersConfig.map((provider) => provider.id)).toEqual(
      buildFreshDefaultConfig().providersConfig.map((provider) => provider.id),
    )
    for (const provider of written.providersConfig) {
      expect((provider as Record<string, unknown>).apiKey || undefined).toBeUndefined()
      expect(provider).not.toHaveProperty("headers.X-Team")
    }
  })
})
