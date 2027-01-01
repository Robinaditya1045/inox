import { describe, expect, it } from "vitest";
import type { GameState } from "../../types/game";
import type { VoicePeer } from "../../types/rtc";
import {
  sampleHand,
  sampleMove,
  sampleSeat,
  sampleState,
} from "../../utils/poker/sampleTable";
import { PlayingCard } from "./PlayingCard";
import { PokerTable } from "./PokerTable";
import { renderGame } from "./sampleGame";

const base = sampleState();
const peers = new Map<string, VoicePeer>([
  [
    "ben",
    {
      userId: "ben",
      username: "Ben",
      isLocal: false,
      isMuted: true,
      isCameraOn: true,
      isScreenSharing: false,
      cameraStream: {} as MediaStream,
    },
  ],
]);
const table = (
  rest: Partial<Omit<GameState, "me">> & { me?: Partial<GameState["me"]> } = {},
) =>
  renderGame(
    <PokerTable
      shape="wide"
      peers={peers}
      speakingIds={new Set()}
      onSit={() => {}}
    />,
    { state: sampleState({ ...rest, me: { ...base.me, ...rest.me } }) },
  );

describe("a card", () => {
  it("says what it is, without relying on colour", () => {
    const { html, text } = renderGame(<PlayingCard card="Th" />, {});
    expect(html).toContain('aria-label="10 of hearts"');
    expect(text).toBe("10");
    expect(html).toContain("<svg");
  });

  it("says nothing about itself from behind", () => {
    const { html, text } = renderGame(<PlayingCard />, {});
    expect(text).toBe("");
    expect(html).toContain('aria-hidden="true"');
  });
});

describe("the table", () => {
  it("names every player with their chips and what they did", () => {
    const { text } = table({
      hand: sampleHand({
        actor: 0,
        moves: [sampleMove(1, "raise", { amount: 1400, to: 1400 })],
      }),
      seats: [
        sampleSeat("Ana"),
        sampleSeat("Ben", { chips: 12_480 }),
        sampleSeat("Cleo", { here: false }),
        null,
        null,
        null,
      ],
    });
    expect(text).toContain("You");
    expect(text).toMatch(/Ben.*12,480.*Raise to 1,400/);
    expect(text).toMatch(/Cleo.*Away/);
    expect(text).toContain("Dealer");
  });

  it("shows other people's hidden cards only from behind", () => {
    const hidden = table();
    // Mine are in front of me, not on the table; nobody else's are known.
    expect(hidden.html).not.toMatch(
      /aria-label="[^"]* of (clubs|diamonds|hearts|spades)"/,
    );
    const shown = table({
      hand: sampleHand({
        actor: -1,
        stage: "over",
        shown: [1],
        cards: { "0": ["Ks", "Kd"], "1": ["8h", "8s"] },
        names: { "0": "Pair of kings", "1": "Pair of eights" },
        pots: [
          {
            amount: 400,
            seats: [0, 1],
            wins: [{ seat: 0, amount: 400 }],
            name: "Pair of kings",
          },
        ],
      }),
    });
    expect(shown.html).toContain('aria-label="8 of hearts"');
    expect(shown.text).toContain("Pair of eights");
    expect(shown.text).toContain("Wins 400");
  });

  it("shows who has a camera on or is muted", () => {
    const { html, text } = table();
    expect(html.match(/<video/g)).toHaveLength(1);
    expect(text).toMatch(/Muted.*Ben/);
  });

  it("has the board and every pot in the middle", () => {
    const { html, text } = table({
      hand: sampleHand({
        street: "flop",
        board: ["2c", "9h", "Kh"],
        pots: [
          { amount: 1200, seats: [0, 1, 2], wins: [], name: "" },
          { amount: 300, seats: [0, 1], wins: [], name: "" },
        ],
      }),
    });
    expect(html).toContain('aria-label="king of hearts"');
    expect(text).toContain("Pot 1,500");
    expect(text).toContain("Main 1,200");
    expect(text).toContain("Side 300");
  });

  it("offers empty seats to people who may sit, and holds the others", () => {
    const empty = (me: object, rest = {}) =>
      table({ ...rest, me: { seat: -1, options: null, ...me } }).html;
    expect(empty({}).match(/aria-label="Sit in seat \d"/g)).toHaveLength(3);
    expect(empty({ role: "guest" })).not.toContain("Sit in seat");
    expect(table().html).not.toContain("Sit in seat");
    const held = empty(
      {},
      { queue: [{ id: "zoe", name: "Zoe", seat: 3, left_ms: 20_000 }] },
    );
    expect(held).toContain("Held for Zoe");
    expect(held.match(/aria-label="Sit in seat \d"/g)).toHaveLength(2);
  });

  it("doesn't give a newcomer the cards of whoever had the seat", () => {
    const { text } = table({
      hand: sampleHand({
        actor: -1,
        stage: "over",
        shown: [1],
        cards: { "1": ["8h", "8s"] },
        names: { "1": "Pair of eights" },
      }),
      seats: [sampleSeat("Ana"), sampleSeat("Zoe"), null, null, null, null],
      me: { options: null },
    });
    expect(text).toContain("Zoe");
    expect(text).not.toContain("Pair of eights");
  });
});
