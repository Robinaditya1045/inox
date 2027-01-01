// Where the seats go around the picture of a table.

/** Lying down on a wide screen, standing up on a phone. */
export type TableShape = "wide" | "tall";

interface Spot {
  /** Percent of the table, to the middle of the seat */
  x: number;
  y: number;
}

interface Size {
  w: number;
  h: number;
}

// Pixels. Everything is drawn for these sizes and then scaled, so that what fits here
// fits on every screen.
export const TABLE_SIZE: Record<TableShape, Size> = {
  wide: { w: 660, h: 400 },
  tall: { w: 340, h: 430 },
};
export const SEAT_SIZE: Record<TableShape, Size> = {
  wide: { w: 132, h: 92 },
  tall: { w: 88, h: 78 },
};
const BIGGEST = 1.3;

// Seats to the left of mine, going round the way cards are dealt. The right side is the
// same, mirrored, and an even table has one more seat opposite.
const LEFT: Record<TableShape, Record<number, [number, number][]>> = {
  wide: {
    2: [],
    3: [[22, 18]],
    4: [[12, 50]],
    5: [
      [12, 58],
      [30, 13],
    ],
    6: [
      [16, 70],
      [16, 26],
    ],
    7: [
      [22, 82],
      [11, 42],
      [33, 13],
    ],
    8: [
      [24, 84],
      [11, 50],
      [24, 16],
    ],
    9: [
      [25, 84],
      [11, 54],
      [17, 18],
      [39, 12],
    ],
  },
  tall: {
    2: [],
    3: [[24, 12]],
    4: [[14, 50]],
    5: [
      [14, 62],
      [24, 12],
    ],
    6: [
      [14, 66],
      [14, 30],
    ],
    7: [
      [14, 72],
      [14, 42],
      [26, 10],
    ],
    8: [
      [14, 76],
      [14, 50],
      [14, 24],
    ],
    9: [
      [14, 80],
      [14, 56.5],
      [14, 33],
      [27, 10],
    ],
  },
};
const MINE: Record<TableShape, Spot> = {
  wide: { x: 50, y: 88 },
  tall: { x: 50, y: 90 },
};
const OPPOSITE: Record<TableShape, Spot> = {
  wide: { x: 50, y: 12 },
  tall: { x: 50, y: 10 },
};

/**
 * Each seat's place, by seat number. Mine is at the bottom; somebody watching has the
 * first seat there.
 */
export function seatSpots(
  count: number,
  mine: number,
  shape: TableShape,
): Spot[] {
  const left = LEFT[shape][count].map(([x, y]) => ({ x, y }));
  const round = [
    MINE[shape],
    ...left,
    ...(count % 2 === 0 ? [OPPOSITE[shape]] : []),
    ...left.map(({ x, y }) => ({ x: 100 - x, y })).reverse(),
  ];
  const first = Math.max(mine, 0);
  return round.map((_, seat) => round[(seat - first + count) % count]);
}

/** The shape that suits a room of this size, and how much bigger or smaller to draw it. */
export function fitTable(
  w: number,
  h: number,
): { shape: TableShape; scale: number } {
  if (w === 0 || h === 0) return { shape: "wide", scale: 1 };
  const room = (shape: TableShape) =>
    Math.min(w / TABLE_SIZE[shape].w, h / TABLE_SIZE[shape].h);
  const shape =
    room("wide") >= 1 || room("wide") >= room("tall") ? "wide" : "tall";
  return { shape, scale: Math.min(room(shape), BIGGEST) };
}
