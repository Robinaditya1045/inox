import { describe, expect, it } from "vitest";
import type { GameState } from "../../types/game";
import { holdsCards, hostCommands, isBust } from "./commands";
import { sampleHand, samplePlayer, sampleState } from "./sampleTable";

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

describe("getting up", () => {
  const mine = (rest = {}) =>
    sampleState({
      hand: sampleHand({
        players: [
          samplePlayer("Me", base.me.seat, { id: base.me.id, ...rest }),
          samplePlayer("Ben", 1),
        ],
      }),
    });

  it("folds a hand I am still in, so that has to be asked first", () => {
    expect(holdsCards(mine())).toBe(true);
  });

  it("costs nothing once I folded, the hand is over, or I wasn't dealt in", () => {
    expect(holdsCards(mine({ folded: true }))).toBe(false);
    const over = mine();
    over.hand!.stage = "over";
    expect(holdsCards(over)).toBe(false);
    expect(holdsCards(mine({ id: "somebody before me" }))).toBe(false);
    expect(holdsCards(sampleState({ hand: null }))).toBe(false);
  });
});

describe("out of chips for good", () => {
  const me = base.me.id;
  const bust = (chips: number, rebuys: boolean) =>
    isBust(
      sampleState({
        settings: { ...base.settings, rebuys },
        session: {
          id: "s1",
          hands: 3,
          players: [
            { user: me, name: "Me", seat: -1, taken: 1000, chips, hands: 3 },
          ],
        },
      }),
    );

  it("is only possible without rebuys, until the next session", () => {
    expect(bust(0, false)).toBe(true);
    expect(bust(0, true)).toBe(false);
    expect(bust(5, false)).toBe(false);
    expect(isBust(sampleState({ session: null }))).toBe(false);
  });
});
