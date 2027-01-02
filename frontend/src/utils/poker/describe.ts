// The game in words: on the seats, in the middle of the table, and for a screen reader.

import type {
  GameAction,
  GameMove,
  GamePot,
  GameState,
  HandState,
  MoveOptions,
  Street,
} from "../../types/game";
import { chips } from "./amounts";
import { list, sayCards } from "./cards";

export const lowerFirst = (text: string) =>
  text.charAt(0).toLowerCase() + text.slice(1);

/** What I am about to do: "Raise to 200". */
export function sayAction(action: GameAction, options: MoveOptions): string {
  switch (action.kind) {
    case "fold":
      return "Fold";
    case "check":
      return "Check";
    case "call":
      return `Call ${chips(options.call)}`;
    case "bet":
      return `Bet ${chips(action.to ?? 0)}`;
    case "raise":
      return `Raise to ${chips(action.to ?? 0)}`;
    case "all-in":
      return "All in";
  }
}

/** "Ben raises to 80", or "You raise to 80" when `name` is null. */
export function sayMove(move: GameMove, name: string | null): string {
  const mine = name === null;
  const who = name ?? "You";
  const verb = (base: string, ending = "s") => (mine ? base : base + ending);

  if (move.all_in) {
    return move.kind === "call"
      ? `${who} ${verb("call")} all in for ${chips(move.to)}`
      : `${who} ${mine ? "are" : "is"} all in for ${chips(move.to)}`;
  }
  switch (move.kind) {
    case "small":
    case "big":
      return `${who} ${verb("post")} the ${move.kind} blind, ${chips(move.amount)}`;
    case "raise":
      return `${who} ${verb("raise")} to ${chips(move.to)}`;
    case "bet":
      return `${who} ${verb("bet")} ${chips(move.to)}`;
    case "ante":
    case "call":
    case "post":
      return `${who} ${verb(move.kind)} ${chips(move.amount)}`;
    default:
      return `${who} ${verb(move.kind)}`;
  }
}

/**
 * A move small enough for a seat, with what that player has in front of them by now. Antes
 * are the same for everyone, so they aren't said.
 */
export function tagMove(move: GameMove): string {
  if (move.kind === "ante") return "";
  if (move.all_in) return `All in ${chips(move.to)}`;
  switch (move.kind) {
    case "small":
      return `Small blind ${chips(move.amount)}`;
    case "big":
      return `Big blind ${chips(move.amount)}`;
    case "post":
      return `Posts ${chips(move.amount)}`;
    case "call":
      return `Call ${chips(move.to)}`;
    case "bet":
      return `Bet ${chips(move.to)}`;
    case "raise":
      return `Raise to ${chips(move.to)}`;
    case "check":
      return "Check";
    case "fold":
      return "Fold";
  }
}

/** By seat: what each player did last on this street, or what put them out of it. */
export function lastMoves(hand: HandState): Record<number, string> {
  const tags: Record<number, string> = {};
  for (const move of hand.moves) {
    const stays = move.kind === "fold" || move.all_in;
    if (!stays && move.street !== hand.street) continue;
    const tag = tagMove(move);
    if (tag) tags[move.seat] = tag;
  }
  return tags;
}

const nameOf = (state: GameState, seat: number): string =>
  state.hand?.players.find((p) => p.seat === seat)?.name ??
  state.seats[seat]?.name ??
  `Seat ${seat + 1}`;

/** Null for me, which is how sayMove knows to say "you". */
const whoMoved = (state: GameState, seat: number): string | null =>
  seat === state.me.seat ? null : nameOf(state, seat);

export function sayTurn(state: GameState): string {
  const { hand, me } = state;
  if (me.options) {
    return me.options.check
      ? "Your turn. You can check."
      : `Your turn. ${chips(me.options.call)} to call.`;
  }
  if (!hand || hand.stage !== "betting" || hand.actor < 0) return "";
  return `${nameOf(state, hand.actor)}’s turn.`;
}

/** "Flush, ace high" the way it is said: a flush, but two pair and ace high. */
export const handInWords = (name: string): string =>
  /^(Pair|Straight|Flush|Full|Royal)/.test(name)
    ? `a ${lowerFirst(name)}`
    : lowerFirst(name);

function sayPot(state: GameState, pot: GamePot, called: string): string {
  const mine = pot.wins.some((win) => win.seat === state.me.seat);
  const names = pot.wins
    .filter((win) => win.seat !== state.me.seat)
    .map((win) => nameOf(state, win.seat));
  const winners = list(mine ? ["You", ...names] : names);
  const verb =
    pot.wins.length > 1 ? "split" : mine && names.length === 0 ? "win" : "wins";
  const hand = pot.name && ` with ${handInWords(pot.name)}`;
  return `${winners} ${verb} ${called}${chips(pot.amount)}${hand}.`;
}

/** Who won what, or nothing while the hand is being played. */
export function sayResult(state: GameState): string {
  const { hand } = state;
  if (!hand || hand.stage !== "over") return "";
  const pots = hand.pots.filter((pot) => pot.wins.length > 0);
  const winners = ({ wins }: GamePot) => wins.map((win) => win.seat).join();
  const [main, ...sides] = pots;
  if (sides.every((pot) => winners(pot) === winners(main))) {
    const amount = pots.reduce((sum, pot) => sum + pot.amount, 0);
    return main ? sayPot(state, { ...main, amount }, "") : "";
  }
  return pots
    .map((pot, i) =>
      sayPot(state, pot, i === 0 ? "the main pot of " : "a side pot of "),
    )
    .join(" ");
}

const STREETS: { street: Street; called: string; from: number; to: number }[] =
  [
    { street: "preflop", called: "", from: 0, to: 0 },
    { street: "flop", called: "Flop", from: 0, to: 3 },
    { street: "turn", called: "Turn", from: 3, to: 4 },
    { street: "river", called: "River", from: 4, to: 5 },
  ];
const BLINDS: GameMove["kind"][] = ["ante", "small", "big"];

function handNews(before: HandState | null, after: GameState): string[] {
  const hand = after.hand!;
  const isNew = before?.number !== hand.number;
  const old = isNew ? null : before;
  const mine = after.me.seat;
  const myCards = hand.cards[mine];
  const said: string[] = [];

  if (isNew) {
    const cards = myCards ? ` You have ${sayCards(myCards)}.` : "";
    said.push(`Hand ${hand.number}.${cards}`);
  }

  const moves = hand.moves
    .slice(old?.moves.length ?? 0)
    .filter((move) => !BLINDS.includes(move.kind));
  const seen = old?.board.length ?? 0;
  for (const { street, called, from, to } of STREETS) {
    if (hand.board.length >= to && to > seen) {
      said.push(`${called}: ${sayCards(hand.board.slice(from, to))}.`);
    }
    for (const move of moves.filter((m) => m.street === street)) {
      said.push(`${sayMove(move, whoMoved(after, move.seat))}.`);
    }
  }
  if (myCards && hand.board.length > seen && hand.names[mine]) {
    said.push(`You have ${handInWords(hand.names[mine])}.`);
  }

  for (const [seat, cards] of Object.entries(hand.cards)) {
    if (Number(seat) !== mine && !old?.cards[seat]) {
      said.push(`${nameOf(after, Number(seat))} shows ${sayCards(cards)}.`);
    }
  }
  if (old?.stage !== "over") said.push(sayResult(after));
  if (old?.turn !== hand.turn || old.actor !== hand.actor) {
    said.push(sayTurn(after));
  }
  return said;
}

function seatNews(before: GameState, after: GameState): string[] {
  return after.seats.flatMap((now, i) => {
    const was = before.seats[i] ?? null;
    if (was?.id !== now?.id) {
      return [
        was ? `${was.name} left seat ${i + 1}.` : "",
        now ? `${now.name} sits in seat ${i + 1}.` : "",
      ];
    }
    if (!was || !now || was.here === now.here) return [];
    return [`${now.name} ${now.here ? "is back" : "lost the connection"}.`];
  });
}

/**
 * What has changed since the last table this page showed, as short sentences in the order
 * it happened. Compares what is on the table, not when it was sent, so a reconnect says
 * nothing twice.
 */
export function news(before: GameState | null, after: GameState): string[] {
  const said: string[] = [];
  if (!before) {
    const cards = after.hand?.cards[after.me.seat];
    if (cards) said.push(`You have ${sayCards(cards)}.`);
    said.push(sayTurn(after));
    return said.filter(Boolean);
  }

  said.push(...seatNews(before, after));
  if (after.cancelled && after.cancelled !== before.cancelled) {
    said.push(
      `Hand ${after.cancelled} was called off. Everyone has their chips back.`,
    );
  }
  if (after.hand) said.push(...handNews(before.hand, after));

  if (before.session && !after.session) said.push("The session is over.");
  else if (before.running && !after.running) said.push("The game is paused.");
  if (!before.frozen && after.frozen) {
    said.push(`Waiting for ${list(after.frozen.missing)} to come back.`);
  }
  return said.filter(Boolean);
}
