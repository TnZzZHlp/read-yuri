// @vitest-environment jsdom
import type { ReactNode } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { getLastViewedBlogDate, saveLastViewedBlogDate } from "@/utils/blog"
import { OPEN_WAIT_FOR_POST_MS, useLatestBlogPost } from "../use-latest-blog-post"

const { sendMessageMock, openInNewTabMock } = vi.hoisted(() => ({
  sendMessageMock: vi.fn<(type: string, data: { url: string }) => Promise<unknown>>(),
  openInNewTabMock: vi.fn<(url: string) => Promise<void>>(async () => {}),
}))

vi.mock("jotai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("jotai")>()),
  useAtomValue: () => "zh-CN",
}))

vi.mock("@/utils/message", () => ({
  sendMessage: (type: string, data: { url: string }) => sendMessageMock(type, data),
}))

vi.mock("@/utils/navigation", () => ({
  openInNewTab: (url: string) => openInNewTabMock(url),
}))

function serveBlog(date = "2026-11-20T00:00:00Z") {
  sendMessageMock.mockImplementation(async () => ({
    status: 200,
    body: JSON.stringify({
      date,
      title: "Latest post",
      url: "/blog/latest-post",
    }),
  }))
}

function requestedUrls() {
  return sendMessageMock.mock.calls.map(([, { url }]) => new URL(url))
}

function renderLatestBlogPost() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: 0,
        retry: false,
      },
    },
  })

  return renderHook(() => useLatestBlogPost(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

async function openedUrl(result: { current: ReturnType<typeof useLatestBlogPost> }) {
  openInNewTabMock.mockClear()
  await act(() => result.current.open())
  return openInNewTabMock.mock.calls[0]?.[0]
}

beforeEach(() => {
  fakeBrowser.reset()
  serveBlog()
})

afterEach(() => {
  vi.clearAllMocks()
  openInNewTabMock.mockReset()
})

describe("useLatestBlogPost", () => {
  it("asks for the latest blog post with locale and extension version", async () => {
    const { result } = renderLatestBlogPost()

    await waitFor(() => expect(result.current.hasNewPost).toBe(true))
    const [url, ...rest] = requestedUrls()
    expect(rest).toEqual([])
    expect(url!.origin + url!.pathname).toBe("https://www.readfrog.app/api/blog/latest")
    expect(url!.searchParams.get("locale")).toBe("zh")
    expect(url!.searchParams.get("extensionVersion")).toMatch(/^\d+\.\d+\.\d+$/)
    expect(url!.searchParams.has("audience")).toBe(false)
  })

  it("opens the post when What's New is clicked while the request is still in flight", async () => {
    let resolveFetch!: (value: unknown) => void
    sendMessageMock.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve
      }),
    )

    const { result } = renderLatestBlogPost()
    await waitFor(() => expect(sendMessageMock).toHaveBeenCalled())

    let opening!: Promise<void>
    act(() => {
      opening = result.current.open()
    })
    await act(async () => {
      resolveFetch({
        status: 200,
        body: JSON.stringify({
          date: "2026-11-20T00:00:00Z",
          title: "Latest post",
          url: "/blog/latest-post",
        }),
      })
    })
    await act(() => opening)

    expect(openInNewTabMock).toHaveBeenCalledExactlyOnceWith(
      "https://www.readfrog.app/blog/latest-post",
    )
    expect(await getLastViewedBlogDate()).toEqual(new Date("2026-11-20T00:00:00Z"))
  })

  it("opens the blog's index when the post does not arrive in time", async () => {
    sendMessageMock.mockReturnValue(new Promise(() => {}))
    const { result } = renderLatestBlogPost()
    await waitFor(() => expect(sendMessageMock).toHaveBeenCalled())

    vi.useFakeTimers()
    try {
      let opening!: Promise<void>
      act(() => {
        opening = result.current.open()
      })
      await act(() => vi.advanceTimersByTimeAsync(OPEN_WAIT_FOR_POST_MS))
      await act(() => opening)
    } finally {
      vi.useRealTimers()
    }

    expect(openInNewTabMock).toHaveBeenCalledExactlyOnceWith("https://www.readfrog.app/blog")
    expect(await getLastViewedBlogDate()).toBeNull()
  })

  it("never moves the last-viewed date back when the newest post is an older one", async () => {
    await saveLastViewedBlogDate(new Date("2026-11-20T00:00:00Z"))
    serveBlog("2026-11-10T00:00:00Z")

    const { result } = renderLatestBlogPost()
    await waitFor(() => expect(requestedUrls()).toHaveLength(1))
    expect(result.current.hasNewPost).toBe(false)

    expect(await openedUrl(result)).toBe("https://www.readfrog.app/blog/latest-post")
    expect(await getLastViewedBlogDate()).toEqual(new Date("2026-11-20T00:00:00Z"))
  })

  it("reports a post the user has not opened, and marks it read when opened", async () => {
    const date = new Date("2026-11-20T00:00:00Z")
    await saveLastViewedBlogDate(new Date("2026-11-01T00:00:00Z"))
    let lastViewedWhenTabOpened: Date | null = null
    openInNewTabMock.mockImplementation(async () => {
      lastViewedWhenTabOpened = await getLastViewedBlogDate()
    })

    const { result } = renderLatestBlogPost()
    await waitFor(() => expect(result.current.hasNewPost).toBe(true))

    await act(() => result.current.open())

    expect(openInNewTabMock).toHaveBeenCalledExactlyOnceWith(
      "https://www.readfrog.app/blog/latest-post",
    )
    // Marked read before the tab opens, which closes the popup.
    expect(lastViewedWhenTabOpened).toEqual(date)
    await waitFor(() => expect(result.current.hasNewPost).toBe(false))
  })
})
