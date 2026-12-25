import type { TTSSynthesizeRequest } from "@/types/tts-synthesize"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  isEdgeTTSCircuitOpen,
  resetEdgeTTSCircuitBreaker,
} from "@/utils/server/edge-tts/circuit-breaker"
import { EDGE_TTS_CIRCUIT_FAILURE_THRESHOLD } from "@/utils/server/edge-tts/constants"
import { clearEdgeTTSTokenCache } from "@/utils/server/edge-tts/endpoint"
import { synthesizeReadAloud } from "../tts-synthesize"

const EDGE_AUDIO = new Uint8Array([1, 2, 3])
const VOICE = "en-US-AndrewMultilingualNeural"

let edgeSynthStatus = 200
let microsoftRequests = 0

function fakeFetch(input: string | URL | Request): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  if (url.startsWith("https://dev.microsofttranslator.com/")) {
    microsoftRequests++
    return Promise.resolve(Response.json({ t: "edge-token", r: "westus" }))
  }
  if (url.startsWith("https://westus.tts.speech.microsoft.com/")) {
    microsoftRequests++
    return Promise.resolve(
      edgeSynthStatus === 200
        ? new Response(EDGE_AUDIO, { headers: { "content-type": "audio/mpeg" } })
        : new Response("bad request", { status: edgeSynthStatus }),
    )
  }
  return Promise.resolve(new Response("not found", { status: 404 }))
}

function bytes(audio: ArrayBuffer | undefined): number[] {
  return [...new Uint8Array(audio ?? new ArrayBuffer(0))]
}

function read(overrides: Partial<TTSSynthesizeRequest> = {}) {
  return synthesizeReadAloud({
    text: "Hello there.",
    voice: VOICE,
    useReadFrogVoice: false,
    ...overrides,
  })
}

describe("synthesizeReadAloud", () => {
  beforeEach(() => {
    resetEdgeTTSCircuitBreaker()
    clearEdgeTTSTokenCache()
    microsoftRequests = 0
    edgeSynthStatus = 200
    vi.stubGlobal("fetch", vi.fn(fakeFetch))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("reads with Edge TTS", async () => {
    const response = await read()

    expect(response.ok && bytes(response.audio)).toEqual([1, 2, 3])
  })

  it("returns an error when Edge TTS fails", async () => {
    edgeSynthStatus = 400

    const response = await read()

    expect(response).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "SYNTH_REQUEST_FAILED" }),
    })
  })

  it("returns CIRCUIT_OPEN while the circuit breaker is open without calling Microsoft", async () => {
    edgeSynthStatus = 400
    for (let attempt = 0; attempt < EDGE_TTS_CIRCUIT_FAILURE_THRESHOLD; attempt++) {
      await read()
    }
    expect(isEdgeTTSCircuitOpen()).toBe(true)
    const requestsBefore = microsoftRequests

    const response = await read()

    expect(response).toMatchObject({
      ok: false,
      error: { code: "CIRCUIT_OPEN" },
    })
    expect(microsoftRequests).toBe(requestsBefore)
  })

  it("returns INVALID_TEXT when the text is blank", async () => {
    const response = await read({ text: "   " })

    expect(response).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_TEXT" }),
    })
  })
})
