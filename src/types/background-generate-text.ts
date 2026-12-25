import type { ProviderRequestRouting } from "./hosted-request"
import type { PromptInstructions } from "@/utils/prompts/instructions"
import type { PromptableProviderRef } from "@/utils/providers/provider-ref"

export type BackgroundGenerateTextPayload = ProviderRequestRouting<PromptableProviderRef> & {
  /** Blocks get Claude cache breakpoints on a BYOK request; see `InstructionBlocks`. */
  instructions: PromptInstructions
  prompt: string
  requestId?: string
  maxRetries?: number
}

export interface BackgroundGenerateTextResponse {
  text: string
}
