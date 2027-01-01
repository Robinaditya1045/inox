import { describe, expect, it } from "vitest";
import type { GameState } from "../../types/game";
import { hostCommands } from "./commands";
import { sampleHand, sampleState } from "./sampleTable";

const base = sampleState();
const commands = (
  rest: Partial<Omit<GameState, "me">> & { me?: Partial<GameState["me"]> },
) =>
  hostCommands(sampleState({ ...rest, me: { ...base.me, ...rest.me } })).map(
    ({ command, label }) => [command, label],
  );

describe("what a host can do from the menu", () => {
  it("is nothing for anybody else", () => {
    expect(commands({ me: { host: false } })).toEqual([]);
  });

  it("starts, pauses and ends", () => {
    expect(
      commands({ hand: null, session: null, running: false, waiting: "host" }),
    ).toEqual([["start", "Start the game"]]);
    expect(commands({})).toEqual([
      ["pause", "Pause after this hand"],
      ["end", "End the session after this hand"],
    ]);
    expect(commands({ hand: null, running: false, waiting: "host" })).toEqual([
      ["start", "Resume the game"],
      ["end", "End the session"],
    ]);
    const over = sampleHand({ stage: "over", actor: -1 });
    expect(commands({ hand: over })).toEqual([
      ["pause", "Pause the game"],
      ["end", "End the session"],
    ]);
  });

  it("can be undone while the hand is still going", () => {
    expect(commands({ running: false })).toEqual([
      ["start", "Play on after this hand"],
      ["end", "End the session after this hand"],
    ]);
    expect(commands({ ending: true })).toEqual([
      ["start", "Play on after this hand"],
    ]);
  });

  it("is only starting and pausing for whoever stands in", () => {
    const me = { host: false, stands_in: true };
    expect(commands({ me })).toEqual([["pause", "Pause after this hand"]]);
  });
});
