import type { WebDavSettings } from "../settings"
import { sha256 } from "js-sha256"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  buildBasicAuthHeader,
  buildWebDavUrl,
  downloadWebDavFile,
  ensureWebDavDirectory,
  headWebDavFile,
  isStrongEtag,
  testWebDavConnection,
  uploadWebDavFile,
  WebDavError,
} from "../client"
import {
  getWebDavEndpointKey,
  isWebDavConfigured,
  normalizeRemotePath,
  validateWebDavSettings,
} from "../settings"

const baseSettings: WebDavSettings = {
  url: "https://dav.example.com/dav/",
  username: "alice",
  password: "secret",
  remotePath: "/read-yuri/sync",
  allowInsecureHttp: false,
  autoSyncEnabled: false,
  autoSyncIntervalMinutes: 30,
}

describe("webdav settings & URL helpers", () => {
  it("normalizes remote paths and rejects traversal", () => {
    expect(normalizeRemotePath(" /read-yuri//sub/ ")).toBe("read-yuri/sub")
    expect(normalizeRemotePath("\\read-yuri\\sync\\")).toBe("read-yuri/sync")
    expect(normalizeRemotePath("")).toBe("")
    expect(() => normalizeRemotePath("../secret")).toThrow(/\.\./)
  })

  it("enforces HTTPS by default and rejects embedded credentials, queries, fragments, and colons in username", () => {
    expect(isWebDavConfigured(baseSettings)).toBe(true)
    expect(validateWebDavSettings({ ...baseSettings, url: "http://192.168.1.2/dav" })).toEqual({
      valid: false,
      code: "insecure-http",
    })
    expect(
      isWebDavConfigured({
        ...baseSettings,
        url: "http://192.168.1.2/dav",
        allowInsecureHttp: true,
      }),
    ).toBe(true)
    expect(
      validateWebDavSettings({ ...baseSettings, url: "https://user:pass@dav.example.com/dav" }),
    ).toEqual({
      valid: false,
      code: "url-credentials-forbidden",
    })
    expect(
      validateWebDavSettings({ ...baseSettings, url: "https://dav.example.com/dav?foo=1" }),
    ).toEqual({
      valid: false,
      code: "url-credentials-forbidden",
    })
    expect(validateWebDavSettings({ ...baseSettings, username: "alice:bob" })).toEqual({
      valid: false,
      code: "invalid-username",
    })
    expect(isWebDavConfigured({ ...baseSettings, url: "ftp://dav.example.com" })).toBe(false)
    expect(isWebDavConfigured({ ...baseSettings, remotePath: "/a/../b" })).toBe(false)
  })

  it("builds normalized WebDAV URLs", () => {
    expect(buildWebDavUrl("https://dav.example.com/dav/", "/read-yuri", "config.json")).toBe(
      "https://dav.example.com/dav/read-yuri/config.json",
    )
    expect(
      buildWebDavUrl("https://dav.example.com/dav", "/my folder/sub", undefined, {
        trailingSlash: true,
      }),
    ).toBe("https://dav.example.com/dav/my%20folder/sub/")
    expect(() => buildWebDavUrl("not-a-url", "/read-yuri")).toThrow(WebDavError)
  })

  it("encodes UTF-8 Basic Auth headers, omits when empty, and rejects colon in username", () => {
    expect(buildBasicAuthHeader("", "")).toBeUndefined()
    expect(() => buildBasicAuthHeader("a:b", "pw")).toThrow(WebDavError)
    const header = buildBasicAuthHeader("用户", "密码123")
    expect(header?.startsWith("Basic ")).toBe(true)
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(header!.slice(6)), (c) => c.charCodeAt(0)),
    )
    expect(decoded).toBe("用户:密码123")
  })

  it("computes stable endpoint keys across trailing slashes and distinguishes differently encoded paths", () => {
    expect(getWebDavEndpointKey(baseSettings)).toBe(
      getWebDavEndpointKey({
        ...baseSettings,
        url: "https://dav.example.com/dav",
        remotePath: "read-yuri/sync/",
      }),
    )

    const keyA = getWebDavEndpointKey({
      ...baseSettings,
      url: "https://dav.example.com",
      remotePath: "team%20docs/config",
    })
    const keyB = getWebDavEndpointKey({
      ...baseSettings,
      url: "https://dav.example.com/team%20docs",
      remotePath: "config",
    })
    expect(keyA).not.toBe(keyB)
  })
})

describe("webdav client requests", () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it("tests connection via PROPFIND and verifies existing/created directories", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          "<d:multistatus><d:response><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>",
          { status: 207 },
        ),
      )
      .mockResolvedValueOnce(new Response("", { status: 405 }))
      .mockResolvedValueOnce(
        new Response(
          "<d:multistatus><d:response><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>",
          { status: 207 },
        ),
      )
      .mockResolvedValueOnce(new Response("", { status: 201 }))

    await testWebDavConnection(baseSettings)

    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("PROPFIND")
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("omit")
    expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe("manual")
  })

  it("validates RFC 7232 strong ETags strictly", () => {
    expect(isStrongEtag('"abc-123"')).toBe(true)
    expect(isStrongEtag('W/"abc-123"')).toBe(false)
    expect(isStrongEtag("*")).toBe(false)
    expect(isStrongEtag("unquoted")).toBe(false)
    expect(isStrongEtag("")).toBe(false)
  })

  it("classifies HTML 401/403 responses as auth/forbidden rather than unsupported-dav", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("<html><body>401 Unauthorized</body></html>", {
        status: 401,
        headers: { "Content-Type": "text/html" },
      }),
    )
    await expect(testWebDavConnection(baseSettings)).rejects.toMatchObject({
      code: "auth-failed",
      status: 401,
    })

    fetchMock.mockResolvedValueOnce(
      new Response("<html><body>403 Forbidden</body></html>", {
        status: 403,
        headers: { "Content-Type": "text/html" },
      }),
    )
    await expect(testWebDavConnection(baseSettings)).rejects.toMatchObject({
      code: "forbidden",
      status: 403,
    })
  })

  it("rejects oversized uploads before sending PUT and refuses weak ETag when requireStrongValidator is set", async () => {
    await expect(
      uploadWebDavFile(baseSettings, "read-yuri-config.json", "x".repeat(200), { maxBytes: 100 }),
    ).rejects.toMatchObject({
      code: "payload-too-large",
    })
    expect(fetchMock).not.toHaveBeenCalled()

    await expect(
      uploadWebDavFile(baseSettings, "read-yuri-config.json", "{}", {
        expectedVersion: { etag: 'W/"weak"', contentHash: sha256("{}") },
        requireStrongValidator: true,
      }),
    ).rejects.toMatchObject({
      code: "weak-validator",
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("rejects HTML login pages, non-DAV OPTIONS, and failed 207 multistatus responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("<html>Login</html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
    )
    await expect(testWebDavConnection(baseSettings)).rejects.toMatchObject({
      code: "unsupported-dav",
    })

    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 405 }))
      .mockResolvedValueOnce(new Response("", { status: 200 }))
    await expect(testWebDavConnection(baseSettings)).rejects.toMatchObject({
      code: "unsupported-dav",
    })

    fetchMock.mockResolvedValueOnce(
      new Response(
        "<d:multistatus><d:response><d:propstat><d:status>HTTP/1.1 403 Forbidden</d:status></d:propstat></d:response></d:multistatus>",
        { status: 207 },
      ),
    )
    await expect(testWebDavConnection(baseSettings)).rejects.toMatchObject({
      code: "unsupported-dav",
    })
  })

  it("classifies 401 and 403 errors", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 401 }))
    await expect(testWebDavConnection(baseSettings)).rejects.toMatchObject({
      code: "auth-failed",
      status: 401,
    })

    fetchMock.mockResolvedValueOnce(new Response("", { status: 403 }))
    await expect(testWebDavConnection(baseSettings)).rejects.toMatchObject({
      code: "forbidden",
      status: 403,
    })
  })

  it("blocks cross-origin and downgrade redirects", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("", {
        status: 302,
        headers: { Location: "https://evil.example.org/dav/" },
      }),
    )
    await expect(downloadWebDavFile(baseSettings, "read-yuri-config.json")).rejects.toMatchObject({
      code: "redirect-blocked",
    })

    fetchMock.mockResolvedValueOnce(
      new Response("", {
        status: 301,
        headers: { Location: "http://dav.example.com/dav/read-yuri/sync/read-yuri-config.json" },
      }),
    )
    await expect(downloadWebDavFile(baseSettings, "read-yuri-config.json")).rejects.toMatchObject({
      code: "redirect-blocked",
    })
  })

  it("enforces maxBytes download limit", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("x".repeat(200), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    )
    await expect(
      downloadWebDavFile(baseSettings, "read-yuri-config.json", { maxBytes: 100 }),
    ).rejects.toMatchObject({
      code: "payload-too-large",
    })
  })

  it("sends conditional PUT headers and throws precondition-failed on 412", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 412 }))
    await expect(
      uploadWebDavFile(baseSettings, "read-yuri-config.json", "{}", { expectedVersion: null }),
    ).rejects.toMatchObject({
      code: "precondition-failed",
      status: 412,
    })
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      "If-None-Match": "*",
    })

    fetchMock.mockResolvedValueOnce(new Response("", { status: 200, headers: { ETag: '"v2"' } }))
    const uploaded = await uploadWebDavFile(baseSettings, "read-yuri-config.json", '{"a":1}', {
      expectedVersion: { etag: '"v1"', contentHash: sha256("{}") },
    })
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({
      "If-Match": '"v1"',
    })
    expect(uploaded).toEqual({ etag: '"v2"', contentHash: sha256('{"a":1}') })
  })

  it("verifies remote content hash before PUT when ETag is weak or missing", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('{"changed":true}', { status: 200, headers: { ETag: 'W/"weak"' } }),
    )
    await expect(
      uploadWebDavFile(baseSettings, "read-yuri-config.json", '{"next":1}', {
        expectedVersion: { etag: 'W/"weak"', contentHash: sha256('{"old":true}') },
      }),
    ).rejects.toMatchObject({
      code: "precondition-failed",
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("handles HEAD 404 and 405/501 unsupported", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }))
    expect(await headWebDavFile(baseSettings, "read-yuri-glossary.json")).toEqual({
      status: "not-found",
    })

    fetchMock.mockResolvedValueOnce(new Response("", { status: 405 }))
    expect(await headWebDavFile(baseSettings, "read-yuri-glossary.json")).toEqual({
      status: "unsupported",
    })

    fetchMock.mockResolvedValueOnce(new Response("", { status: 200, headers: { ETag: '"e1"' } }))
    expect(await headWebDavFile(baseSettings, "read-yuri-glossary.json")).toEqual({
      status: "ok",
      meta: { etag: '"e1"' },
    })
  })

  it("propagates PROPFIND auth failure when MKCOL returns 409", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 409 }))
      .mockResolvedValueOnce(new Response("", { status: 403 }))

    await expect(ensureWebDavDirectory(baseSettings)).rejects.toMatchObject({
      code: "forbidden",
      status: 403,
    })
  })

  it("rejects unexpected HTTP 207 Multi-Status response on PUT", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        "<d:multistatus><d:response><d:status>HTTP/1.1 507 Insufficient Storage</d:status></d:response></d:multistatus>",
        { status: 207 },
      ),
    )

    await expect(
      uploadWebDavFile(baseSettings, "read-yuri-config.json", "{}"),
    ).rejects.toMatchObject({
      code: "server-error",
      status: 207,
    })
  })
})
