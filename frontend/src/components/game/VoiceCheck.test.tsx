import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { CheckView } from "../../utils/poker/voiceCheck";
import { VoiceCheckPanel } from "./VoiceCheck";

const noop = () => {};
const render = (view: Partial<CheckView>) =>
  renderToStaticMarkup(
    <VoiceCheckPanel
      view={{
        step: 2,
        phrase: "Fold",
        hint: null,
        result: null,
        ...view,
      }}
      onAgain={noop}
      onClose={noop}
    />,
  ).replace(/<[^>]*>/g, " ");

it("asks for a phrase, and can be skipped", () => {
  const text = render({ hint: "Heard “hold”. Once more." });
  expect(text).toContain("“Fold”");
  expect(text).toContain("2 of 4");
  expect(text).toContain("Heard “hold”. Once more.");
  expect(text).toContain("Skip");
});

it("says how it went", () => {
  const good = render({
    result: { right: 4, sure: 0.95, isUnsafe: false, advice: [] },
  });
  expect(good).toContain("You can play by voice");
  expect(good).not.toContain("Try again");

  const poor = render({
    result: {
      right: 3,
      sure: 0.9,
      isUnsafe: true,
      advice: ["For “fold”, try “I’m out”."],
    },
  });
  expect(poor).toContain("I understood 3 of 4");
  expect(poor).toContain("For “fold”, try “I’m out”.");
  expect(poor).toContain("Try again");

  const none = render({
    result: { right: 0, sure: 0.95, isUnsafe: false, advice: ["No."] },
  });
  expect(none).toContain("I didn’t understand any");
  expect(none).toContain("Try again");

  // All four in the end, but "call" was taken for "fold" before that.
  const mixedUp = render({
    result: { right: 4, sure: 0.95, isUnsafe: true, advice: ["I’ll ask."] },
  });
  expect(mixedUp).toContain("I’ll ask.");
  expect(mixedUp).toContain("Try again");
});
