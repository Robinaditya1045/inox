import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Outcome } from "./score";
import { TrialScreen } from "./TrialScreen";

const screen = (props: Partial<Parameters<typeof TrialScreen>[0]>) =>
  renderToStaticMarkup(
    <TrialScreen
      view={{ step: "say", index: 4, say: "Bet forty", last: null }}
      paused={null}
      {...props}
    />,
  );

it("asks for the prompt and shows how far along you are", () => {
  expect(screen({})).toContain("Bet forty");
  expect(screen({})).toContain("5 of 30");
});

it.each<[Outcome, string | null, string]>([
  ["right", "Bet 40", "Heard: Bet 40"],
  ["asked", "Bet 40", "Heard: Bet 40, but wasn’t sure"],
  ["wrong", "Fold", "Heard: Fold"],
  ["missed", null, "Didn’t catch that. On to the next one."],
])("says what came of a %s prompt", (outcome, heard, text) => {
  const view = {
    step: "say",
    index: 4,
    say: "Bet forty",
    last: { outcome, heard },
  } as const;
  expect(screen({ view })).toContain(text);
});

it("shows the topic, the time left and the count while you talk", () => {
  const view = {
    step: "talk",
    secondsLeft: 125,
    topic: "The best meal",
    moves: 1,
  } as const;
  const html = screen({ view });
  for (const text of ["The best meal", "2:05", "1 false move"])
    expect(html).toContain(text);
});

it("says why it paused and offers the way back", () => {
  const html = screen({
    paused: {
      text: "Paused: you’re not in the call.",
      action: { label: "Rejoin", onClick: () => {} },
    },
  });
  expect(html).toContain("Paused: you’re not in the call.");
  expect(html).toContain("Rejoin");
});
