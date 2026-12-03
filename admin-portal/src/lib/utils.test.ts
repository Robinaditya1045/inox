import { afterEach, describe, expect, it, vi } from "vitest"
import { cn, copyText, cx } from "./utils"
import { fileNameOf, formatDuration, formatRelative, hostOf } from "./format"

describe("cn", () => {
  it("lets a later class override an earlier one in the same category", () => {
    expect(cn("px-2 bg-zinc-900 text-sm", "px-4 bg-emerald-500")).toBe("text-sm px-4 bg-emerald-500")
    expect(cn("text-zinc-400", "text-white", "text-lg")).toBe("text-white text-lg")
  })

  it("accepts conditional objects and skips falsy values", () => {
    expect(cn("rounded", false, null, undefined, { "font-bold": true, hidden: false })).toBe("rounded font-bold")
  })

  // The reason new code uses cx: both classes land in "text-other", so cn drops one.
  it("drops one of two unrelated text- classes", () => {
    expect(cn("text-center", "text-[13px]")).toBe("text-[13px]")
  })
})

describe("cx", () => {
  it("joins every truthy class exactly as given", () => {
    expect(cx("text-center", "text-[13px]", false, null, undefined, "")).toBe("text-center text-[13px]")
  })
})

describe("copyText", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("reports whether the clipboard accepted the text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    await expect(copyText("hello")).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith("hello")

    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("insecure")) } })
    await expect(copyText("hello")).resolves.toBe(false)
  })
})

describe("format", () => {
  afterEach(() => vi.useRealTimers())

  it("formats running time, rounding to the second", () => {
    expect(formatDuration(187)).toBe("3:07")
    expect(formatDuration(3765.4)).toBe("1:02:45")
    expect(formatDuration(59.6)).toBe("1:00")
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe("")
    expect(formatDuration(undefined)).toBe("")
  })

  it("describes recent times relatively", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-06-15T12:00:00Z"))
    expect(formatRelative("2026-06-15T11:59:30Z")).toBe("just now")
    expect(formatRelative("2026-06-15T11:55:00Z")).toBe("5 min ago")
    expect(formatRelative("2026-06-15T09:00:00Z")).toBe("3 hr ago")
    expect(formatRelative("2026-06-14T12:00:00Z")).toBe("1 day ago")
    expect(formatRelative("2026-06-12T12:00:00Z")).toBe("3 days ago")
    // A clock running behind the server must not produce "-5 min ago".
    expect(formatRelative("2026-06-15T12:05:00Z")).toBe("just now")
    expect(formatRelative("not a date")).toBe("")
  })

  it("names files and hosts from URLs", () => {
    expect(fileNameOf("https://cdn.test/raw/My%20Film.mp4?x=1")).toBe("My Film.mp4")
    expect(fileNameOf("not a url")).toBe("not a url")
    expect(hostOf("https://cdn.test:8443/a")).toBe("cdn.test:8443")
    expect(hostOf("nope")).toBe("")
  })
})
