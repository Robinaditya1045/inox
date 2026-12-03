// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ApiError,
  API_BASE_URL,
  apiJson,
  apiUrl,
  bootstrapSessionFromUrl,
  errorMessage,
  getSessionId,
  telemetryWsUrl,
} from "./api"

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState({}, "", "/")
})

afterEach(() => vi.unstubAllGlobals())

describe("bootstrapSessionFromUrl", () => {
  it("adopts the session and strips only it from the address bar", () => {
    window.history.replaceState({}, "", "/content?view=live&session_id=sess%2B1&tab=2#top")

    bootstrapSessionFromUrl()

    expect(getSessionId()).toBe("sess+1")
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/content?view=live&tab=2#top",
    )
  })

  it("leaves everything alone when no session was handed over", () => {
    localStorage.setItem("inox_session_id", "existing")
    window.history.replaceState({}, "", "/rooms?view=live")

    bootstrapSessionFromUrl()

    expect(getSessionId()).toBe("existing")
    expect(window.location.search).toBe("?view=live")
  })
})

describe("apiUrl", () => {
  it("accepts paths with or without the /api/v1 prefix or a leading slash", () => {
    expect(apiUrl("/admin/rooms")).toBe(`${API_BASE_URL}/admin/rooms`)
    expect(apiUrl("/api/v1/admin/rooms")).toBe(`${API_BASE_URL}/admin/rooms`)
    expect(apiUrl("admin/rooms")).toBe(`${API_BASE_URL}/admin/rooms`)
  })
})

describe("telemetryWsUrl", () => {
  it("carries the session as an encoded query parameter", () => {
    localStorage.setItem("inox_session_id", "a b&c")
    expect(telemetryWsUrl("wss://api.test/ws")).toBe("wss://api.test/ws?session_id=a%20b%26c")
    expect(telemetryWsUrl("wss://api.test/ws?x=1")).toBe("wss://api.test/ws?x=1&session_id=a%20b%26c")
  })

  it("has no session parameter when signed out", () => {
    expect(telemetryWsUrl("wss://api.test/ws")).toBe("wss://api.test/ws")
  })
})

describe("errorMessage", () => {
  it("unwraps the backend's {error} body", () => {
    expect(errorMessage(new ApiError(403, '{"error":"access denied"}'))).toBe("access denied")
  })

  it("keeps plain sentences and falls back when there is nothing to say", () => {
    expect(errorMessage(new Error("Network error during upload"))).toBe("Network error during upload")
    expect(errorMessage("already a sentence")).toBe("already a sentence")
    expect(errorMessage(undefined, "Try again")).toBe("Try again")
    expect(errorMessage(new Error('{"error":""}'))).toBe('{"error":""}')
  })
})

describe("apiJson", () => {
  it("sends JSON with the session credentials the backend expects", async () => {
    localStorage.setItem("inox_session_id", "sess-1")
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(apiJson("/admin/rooms/delete", { method: "POST", body: '{"room_ids":["r1"]}' })).resolves.toEqual({
      ok: true,
    })

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = new Headers(init.headers)
    expect(url).toBe(`${API_BASE_URL}/admin/rooms/delete`)
    expect(init.credentials).toBe("include")
    expect(headers.get("Content-Type")).toBe("application/json")
    expect(headers.get("Authorization")).toBe("Bearer sess-1")
    expect(headers.get("X-Session-ID")).toBe("sess-1")
  })

  it("leaves Content-Type to the browser for form uploads", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    await apiJson("/admin/media/upload", { method: "POST", body: new FormData() })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new Headers(init.headers).has("Content-Type")).toBe(false)
  })

  it("throws ApiError carrying the status and body on failure, and handles 204", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"error":"nope"}', { status: 403 })))
    const failure = apiJson("/admin/rooms")
    await expect(failure).rejects.toBeInstanceOf(ApiError)
    await expect(failure).rejects.toMatchObject({ status: 403, message: '{"error":"nope"}' })

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
    await expect(apiJson("/admin/rooms/r1", { method: "DELETE" })).resolves.toBeUndefined()
  })
})
