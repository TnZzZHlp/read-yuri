import type { ErrorAction } from "@/utils/error-action"

export type NoSubtitlesOffer =
  | { kind: "none" }
  | { kind: "upgrade"; action: ErrorAction }
  | { kind: "transcribe" }
  | { kind: "quotaUsedUp"; action: ErrorAction | null }

export function useNoSubtitlesOffer(): NoSubtitlesOffer {
  return { kind: "none" }
}
