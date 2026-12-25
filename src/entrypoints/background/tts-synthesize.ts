import type { TTSSynthesizeRequest, TTSSynthesizeResponse } from "@/types/tts-synthesize"
import { synthesizeEdgeTTS } from "@/utils/server/edge-tts/api"

export function clearTTSPlanCache(): void {}

export async function synthesizeReadAloud({
  useReadFrogVoice: _useReadFrogVoice,
  ...params
}: TTSSynthesizeRequest): Promise<TTSSynthesizeResponse> {
  return await synthesizeEdgeTTS(params)
}
