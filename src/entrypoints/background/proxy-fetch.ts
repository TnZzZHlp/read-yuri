import type { ProxyResponse } from "@/types/proxy-fetch"
import { bytesToBase64 } from "@/utils/base64"
import { DEFAULT_PROXY_CACHE_TTL_MS } from "@/utils/constants/proxy-fetch"
import { createLogger } from "@/utils/logging/logger"
import { onMessage } from "@/utils/message"
import { SessionCacheGroupRegistry } from "../../utils/session-cache/session-cache-group-registry"

const log = createLogger("background/proxy-fetch")

export function proxyFetch() {
  async function getSessionCache(groupKey: string) {
    return await SessionCacheGroupRegistry.getCacheGroup(groupKey)
  }

  async function invalidateAllCache() {
    log.debug("Invalidating all cache")
    await SessionCacheGroupRegistry.clearAllCacheGroup()
  }

  onMessage("backgroundFetch", async (message): Promise<ProxyResponse> => {
    log.debug("Background fetch", { data: message.data })

    const {
      url,
      method,
      headers,
      body,
      credentials,
      redirect,
      cacheConfig,
      responseType = "text",
    } = message.data

    const {
      enabled: cacheEnabled = false,
      groupKey: cacheGroupKey = "default",
      ttl: cacheTtl = DEFAULT_PROXY_CACHE_TTL_MS,
    } = cacheConfig ?? {}

    async function getCached(
      reqMethod: string,
      targetUrl: string,
    ): Promise<ProxyResponse | undefined> {
      if (!cacheEnabled) return undefined

      const sessionCache = await getSessionCache(cacheGroupKey)
      return await sessionCache.get(reqMethod, targetUrl, cacheTtl)
    }

    async function setCached(
      reqMethod: string,
      targetUrl: string,
      resp: ProxyResponse,
    ): Promise<void> {
      if (!cacheEnabled) return

      const sessionCache = await getSessionCache(cacheGroupKey)
      await sessionCache.set(reqMethod, targetUrl, resp)
    }

    async function invalidateCache(groupKey?: string): Promise<void> {
      log.debug("Invalidate cache", { groupKey })
      if (groupKey) {
        const sessionCache = await getSessionCache(groupKey)
        await sessionCache.clear()
      } else {
        await invalidateAllCache()
      }
    }

    const finalMethod = (method ?? "GET").toUpperCase()

    if (finalMethod === "GET" && cacheEnabled) {
      const cached = await getCached(finalMethod, url)
      if (cached) return cached
    }

    if (finalMethod !== "GET") {
      await invalidateCache(cacheGroupKey)
    }

    const response = await fetch(url, {
      method: finalMethod,
      headers: headers ? new Headers(headers) : undefined,
      body,
      credentials: credentials ?? "include",
      redirect,
    })

    const responseHeaders: [string, string][] = [...response.headers.entries()]
    const responseBody =
      responseType === "base64"
        ? bytesToBase64(new Uint8Array(await response.arrayBuffer()))
        : await response.text()

    const result = {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
      body: responseBody,
      bodyEncoding: responseType,
    }

    log.debug("Response without cache", { result })

    if (cacheEnabled) {
      if (finalMethod === "GET") {
        if (result.status === 401 || result.status === 403) {
          await invalidateCache(cacheGroupKey)
        } else if (result.status >= 200 && result.status < 300) {
          await setCached(finalMethod, url, result)
        }
      } else if (result.status >= 200 && result.status < 300) {
        await invalidateCache(cacheGroupKey)
      }
    }

    return result
  })
}
