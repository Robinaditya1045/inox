import { expect, it } from "vitest";
import { TablePrefsContext, TABLE_PREFS } from "../../hooks/useTablePrefs";
import type { VoiceStatus } from "../../utils/poker/voiceStatus";
import { renderGame } from "./sampleGame";
import { VoiceSettingsForm } from "./VoiceSettings";

const form = (prefs = {}, hasVoice = true, status: VoiceStatus = "on") =>
  renderGame(
    <TablePrefsContext.Provider value={{ ...TABLE_PREFS, ...prefs }}>
      <VoiceSettingsForm
        setPref={() => {}}
        hasDealerVoice={hasVoice}
        onClose={() => {}}
      />
    </TablePrefsContext.Provider>,
    {},
    { status },
  );
const switches = (html: string) =>
  [...html.matchAll(/role="switch" aria-checked="(\w+)"/g)].map((m) => m[1]);

it("shows how I like it", () => {
  const { html, text, buttons } = form({ voiceStyle: "ask", dealer: false });
  expect(text).toContain("When I say a move");
  expect(html.match(/checked=""/g)).toHaveLength(1);
  expect(html).toMatch(/checked=""[^>]*value="ask"/);
  expect(switches(html)).toEqual(["false", "false"]);
  expect(buttons.slice(-3)).toEqual([
    "Turn voice off",
    "Check my voice",
    "Done",
  ]);
  expect(switches(form({ holdOnly: true }).html)).toEqual(["true", "true"]);
});

it("checks no voice while it can't hear one", () => {
  expect(form({}, true, "blocked").buttons).toContain("(off) Check my voice");
});

it("says what can be said, and where it goes", () => {
  const { text } = form();
  expect(text).toContain("“half pot”");
  expect(text).toContain("“deal me out”");
  expect(text).toContain("No sound and no words are sent or kept");
  expect(text).toContain("eadphones");
});

it("can't offer a dealer's voice where there is none", () => {
  const { html, text, buttons } = form({}, false);
  expect(text).toContain("no English voice");
  expect(switches(html)).toEqual(["false", "false"]);
  expect(buttons.filter((b) => b.startsWith("(off)"))).toHaveLength(1);
});
