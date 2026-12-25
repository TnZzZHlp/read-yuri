export type InstructionBlocks = readonly InstructionBlock[]

export type InstructionBlock = string | UncachedInstructionBlock

export interface UncachedInstructionBlock {
  readonly text: string
  readonly cache: false
}

export function instructionBlockText(block: InstructionBlock): string {
  return typeof block === "string" ? block : block.text
}

export type PromptInstructions = string | InstructionBlocks

export const INSTRUCTION_BLOCK_SEPARATOR = "\n\n"

export function joinInstructions(instructions: PromptInstructions): string {
  return typeof instructions === "string"
    ? instructions
    : instructions.map(instructionBlockText).join(INSTRUCTION_BLOCK_SEPARATOR)
}

export function joinPromptSections(...sections: readonly (string | null | undefined)[]): string {
  return sections
    .filter((section): section is string => !!section && section.trim() !== "")
    .join(INSTRUCTION_BLOCK_SEPARATOR)
}
