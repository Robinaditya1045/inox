// A table for tests: three people in a hand, as the server would send it to Ana.
import type {
  GameMove,
  GameState,
  HandPlayer,
  HandState,
  MoveOptions,
  SeatState,
} from "../../types/game";

export const sampleSeat = (
  name: string,
  rest: Partial<SeatState> = {},
): SeatState => ({
  id: name.toLowerCase(),
  name,
  chips: 1000,
  here: true,
  out: false,
  owes: false,
  leaving: false,
  top_up: false,
  ...rest,
});

export const samplePlayer = (
  name: string,
  seat: number,
  rest: Partial<HandPlayer> = {},
): HandPlayer => ({
  id: name.toLowerCase(),
  name,
  seat,
  stack: 1000,
  bet: 0,
  in: 0,
  folded: false,
  ...rest,
});

export const sampleMove = (
  seat: number,
  kind: GameMove["kind"],
  rest: Partial<GameMove> = {},
): GameMove => ({
  seat,
  street: "preflop",
  kind,
  amount: 0,
  to: 0,
  all_in: false,
  ...rest,
});

export const sampleOptions = (
  rest: Partial<MoveOptions> = {},
): MoveOptions => ({
  check: false,
  call: 10,
  min: 20,
  max: 1000,
  half: 25,
  pot: 35,
  triple: 30,
  ...rest,
});

/** Hand 1: Ben and Cleo have posted the blinds, and it is Ana's turn. */
export const sampleHand = (rest: Partial<HandState> = {}): HandState => ({
  number: 1,
  turn: 1,
  actor: 0,
  stakes: { small: 5, big: 10, ante: 0 },
  button: 0,
  players: [
    samplePlayer("Ana", 0),
    samplePlayer("Ben", 1, { stack: 995, bet: 5, in: 5 }),
    samplePlayer("Cleo", 2, { stack: 990, bet: 10, in: 10 }),
  ],
  street: "preflop",
  stage: "betting",
  board: [],
  bet: 10,
  face_up: false,
  pots: [{ amount: 15, seats: [0, 1, 2], wins: [], name: "" }],
  returned: null,
  shown: [],
  moves: [
    sampleMove(1, "small", { amount: 5, to: 5 }),
    sampleMove(2, "big", { amount: 10, to: 10 }),
  ],
  cards: { "0": ["Ks", "Kd"] },
  names: { "0": "Pair of kings" },
  ...rest,
});

export const sampleState = (rest: Partial<GameState> = {}): GameState => ({
  n: 1,
  id: "t1",
  name: "Friday poker",
  settings: {
    seats: 6,
    small: 5,
    ante: 0,
    start: 1000,
    rebuys: true,
    approve: false,
    act: 30,
    bank: 60,
    pause: 5,
  },
  next_settings: null,
  running: true,
  ending: false,
  waiting: "",
  session: { id: "s1", hands: 0, players: [] },
  last_session: null,
  seats: [
    sampleSeat("Ana"),
    sampleSeat("Ben", { chips: 995 }),
    sampleSeat("Cleo", { chips: 990 }),
    null,
    null,
    null,
  ],
  queue: [],
  asking: [],
  watching: 0,
  hand: sampleHand(),
  cancelled: 0,
  clock: { seat: 0, left_ms: 30_000, of_ms: 30_000, bank_ms: 60_000 },
  next_ms: null,
  frozen: null,
  mark: "m",
  ...rest,
  me: {
    id: "ana",
    seat: 0,
    role: "owner",
    host: true,
    stands_in: false,
    asking: false,
    options: sampleOptions(),
    can_show: false,
    can_top_up: false,
    ...rest.me,
  },
});
