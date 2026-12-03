import { describe, expect, it } from "vitest"
import {
  CaptionParseError,
  cuePlainText,
  emptyDocument,
  formatCueTime,
  parseCaptions,
  parseCueTime,
  serializeCaptions,
  validateCues,
  type Cue,
} from "./vtt"

function cue(start: number, end: number, text: string, settings = ""): Cue {
  return { key: `k${start}`, start, end, text, settings }
}

describe("parseCaptions", () => {
  it("reads WebVTT, keeping the header and STYLE blocks and dropping NOTEs", () => {
    const doc = parseCaptions(
      [
        "﻿WEBVTT - Made by hand",
        "Kind: captions",
        "",
        "STYLE",
        "::cue { color: yellow }",
        "",
        "NOTE nobody reads this",
        "",
        "second",
        "00:00:05.000 --> 00:00:06.000 line:90% align:start",
        "Later cue",
        "",
        "00:00:01.000 --> 00:00:02.500",
        "First line",
        "Second line",
      ].join("\r\n"),
    )

    expect(doc.header).toBe("WEBVTT - Made by hand\nKind: captions")
    expect(doc.blocks).toEqual(["STYLE\n::cue { color: yellow }"])
    expect(doc.cues.map(({ start, end, text, settings }) => ({ start, end, text, settings }))).toEqual([
      { start: 1, end: 2.5, text: "First line\nSecond line", settings: "" },
      { start: 5, end: 6, text: "Later cue", settings: "line:90% align:start" },
    ])
    expect(new Set(doc.cues.map((c) => c.key)).size).toBe(2)
  })

  it("reads SubRip, dropping its X1/Y1 coordinates", () => {
    const doc = parseCaptions(
      "1\n00:00:01,500 --> 00:00:03,000 X1:10 Y1:20\nHello\n\n2\n00:00:04,000 --> 00:00:05,000\nBye\n",
    )
    expect(doc.header).toBe("WEBVTT")
    expect(doc.cues.map(({ start, end, text, settings }) => ({ start, end, text, settings }))).toEqual([
      { start: 1.5, end: 3, text: "Hello", settings: "" },
      { start: 4, end: 5, text: "Bye", settings: "" },
    ])
  })

  it("names the line of a block with no timing", () => {
    try {
      parseCaptions("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nok\n\njust some text\nmore text\n")
      expect.unreachable("parseCaptions accepted a block without a timing line")
    } catch (err) {
      expect(err).toBeInstanceOf(CaptionParseError)
      expect((err as CaptionParseError).line).toBe(6)
    }
  })

  it("names the timing line when a timestamp is invalid", () => {
    expect(() => parseCaptions("WEBVTT\n\nid\n00:00:61.000 --> 00:01:02.000\ntext\n")).toThrowError(/^Line 4: /)
  })
})

describe("serializeCaptions", () => {
  it("writes cues in time order, with settings, behind the header and blocks", () => {
    const doc = { ...emptyDocument(), blocks: ["STYLE\n::cue { color: red }"] }
    doc.cues = [cue(3725.5, 3726, "Late", "align:end"), cue(1, 2, "Early")]
    expect(serializeCaptions(doc)).toBe(
      [
        "WEBVTT",
        "",
        "STYLE\n::cue { color: red }",
        "",
        "00:00:01.000 --> 00:00:02.000\nEarly",
        "",
        "01:02:05.500 --> 01:02:06.000 align:end\nLate",
        "",
      ].join("\n"),
    )
  })

  it("keeps a payload from ending its cue early or reading as a timing line", () => {
    const doc = emptyDocument()
    doc.cues = [cue(0, 1, "one\n\n   \ntwo --> three")]
    expect(serializeCaptions(doc)).toBe("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\none\ntwo -> three\n")
  })

  it("round-trips what it parses", () => {
    const source = "WEBVTT\n\n00:00:01.250 --> 00:00:02.000 line:0\n<i>Hi</i>\n\n00:01:00.000 --> 00:01:05.000\nBye\n"
    expect(serializeCaptions(parseCaptions(source))).toBe(source)
  })
})

describe("cue time fields", () => {
  it("formats compactly, adding hours only when needed", () => {
    expect(formatCueTime(62.5)).toBe("1:02.500")
    expect(formatCueTime(3662.25)).toBe("1:01:02.250")
    expect(formatCueTime(-3)).toBe("0:00.000")
  })

  it("reads what people type", () => {
    expect(parseCueTime("62.5")).toBe(62.5)
    expect(parseCueTime("1:02.5")).toBe(62.5)
    expect(parseCueTime("0:01:02,500")).toBe(62.5)
    expect(parseCueTime(" 2:00 ")).toBe(120)
  })

  it("rejects anything that is not a time", () => {
    for (const input of ["", "abc", "1:60", "1:75:00", "-1", "1:2:3:4"]) {
      expect(parseCueTime(input), input).toBeNull()
    }
  })
})

describe("validateCues", () => {
  it("reports what would stop a track saving, one issue per cue", () => {
    const cues = [
      cue(5, 4, "backwards"),
      cue(1, 2, "   "),
      cue(130, 131, "too late"),
      cue(0, 1, "fine"),
      cue(0.5, 1.5, "overlap ok"),
    ]
    expect(validateCues(cues, 120)).toEqual([
      { key: "k5", message: "Ends before it starts" },
      { key: "k1", message: "Caption text is empty" },
      { key: "k130", message: "Starts after the video ends" },
    ])
  })

  it("does not judge start times without a known duration", () => {
    expect(validateCues([cue(500, 501, "late")])).toEqual([])
    expect(validateCues([cue(500, 501, "late")], Number.NaN)).toEqual([])
  })
})

describe("cuePlainText", () => {
  it("drops tags and resolves entities", () => {
    expect(cuePlainText("<v Ana><i>Hi</i> &amp; &lt;bye&gt;&lrm;</v>")).toBe("Hi & <bye>")
    expect(cuePlainText("a&nbsp;b")).toBe("a b")
  })
})
