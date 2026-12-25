import type { ToolPermissionChoices } from "@/utils/chat/permissions"
import type { ChatToolCatalog } from "@/utils/chat/types"
import { getLocalConfig } from "@/utils/config/storage"
import { createPageTools } from "./page-tools"
import { createWebTools } from "./web-tools"

export async function readToolPermissionChoices(): Promise<ToolPermissionChoices> {
  const config = await getLocalConfig()
  return config?.chat.toolPermissions ?? {}
}

export async function listChatTools(): Promise<ChatToolCatalog> {
  return {
    tools: [
      ...createPageTools({ tabId: null, expected: null }).map(({ name, effect }) => ({
        name,
        effect,
        source: "page" as const,
      })),
      ...createWebTools({ conversation: () => [] }).map(({ name, effect }) => ({
        name,
        effect,
        source: "web" as const,
      })),
    ],
    notebooksUnreachable: false,
  }
}
