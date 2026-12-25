import type { SignedSiteRules } from "../signature"
import { TextEncoder as NodeTextEncoder } from "node:util"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { verifySiteRulesSignature } from "../signature"

beforeEach(() => {
  // vitest.setup.ts replaces TextEncoder with one that only encodes ASCII
  // right; verify real UTF-8 bytes as a browser would.
  vi.stubGlobal("TextEncoder", NodeTextEncoder)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function createSignedDocument(
  keyId: string,
  payload: string,
): Promise<{
  signed: SignedSiteRules
  keys: Record<string, string>
}> {
  const { privateKey, publicKey } = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )
  const spki = Buffer.from(await crypto.subtle.exportKey("spki", publicKey)).toString("base64")
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      new TextEncoder().encode(payload),
    ),
  )
  return {
    signed: {
      keyId,
      payload,
      signature: Buffer.from(signature).toString("base64"),
    },
    keys: { [keyId]: spki },
  }
}

describe("site rules signatures", () => {
  it("verifies a valid signature and rejects altered or unknown-key payloads", async () => {
    const payload = JSON.stringify({
      format: 1,
      revision: 1_762_800_000,
      extensionVersion: "1.0.0",
      rules: [],
    })
    const { signed, keys } = await createSignedDocument("test", payload)

    expect(await verifySiteRulesSignature(signed, keys)).toBe(true)

    const tampered = signed.payload.replace('"format":1', '"format":1 ')
    expect(await verifySiteRulesSignature({ ...signed, payload: tampered }, keys)).toBe(false)
    expect(await verifySiteRulesSignature({ ...signed, keyId: "unknown" }, keys)).toBe(false)
    expect(await verifySiteRulesSignature({ ...signed, signature: "%%%" }, keys)).toBe(false)
    // The shipped upstream public keys do not include this test key.
    expect(await verifySiteRulesSignature(signed)).toBe(false)
  })
})
