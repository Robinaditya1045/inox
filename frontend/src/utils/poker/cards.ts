import type { CardName } from "../../types/game";

export type Suit = "clubs" | "diamonds" | "hearts" | "spades";

export interface Card {
  /** As printed: "A", "K", "10" */
  rank: string;
  suit: Suit;
  /** As said: "king of spades" */
  name: string;
}

const SUITS: Record<string, Suit> = {
  c: "clubs",
  d: "diamonds",
  h: "hearts",
  s: "spades",
};
const SAID: Record<string, string> = {
  A: "ace",
  K: "king",
  Q: "queen",
  J: "jack",
};

/** The server writes a ten as "T"; nobody's cards do. */
export function readCard(card: CardName): Card {
  const rank = card[0] === "T" ? "10" : card[0];
  const suit = SUITS[card[1]];
  return { rank, suit, name: `${SAID[rank] ?? rank} of ${suit}` };
}

/** "a, b and c" */
export function list(words: string[]): string {
  if (words.length < 2) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export const sayCards = (cards: CardName[]): string =>
  list(cards.map((card) => readCard(card).name));
