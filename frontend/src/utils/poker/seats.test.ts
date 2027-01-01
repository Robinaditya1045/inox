import { describe, expect, it } from "vitest";
import { fitTable, SEAT_SIZE, seatSpots, type TableShape } from "./seats";

// The smallest table of each shape, in pixels. Bigger ones only spread the seats out.
const SMALLEST: Record<TableShape, { w: number; h: number }> = {
  wide: { w: 660, h: 430 },
  tall: { w: 340, h: 464 },
};
const shapes: TableShape[] = ["wide", "tall"];
const counts = [2, 3, 4, 5, 6, 7, 8, 9];

describe("the table in the room it has", () => {
  it("lies down on a laptop and stands up on a phone", () => {
    expect(fitTable(1100, 620).shape).toBe("wide");
    expect(fitTable(800, 700).shape).toBe("wide");
    expect(fitTable(360, 560).shape).toBe("tall");
    expect(fitTable(500, 600).shape).toBe("tall");
    // A phone on its side
    expect(fitTable(560, 290).shape).toBe("wide");
  });

  it("is never bigger than its room, even where that is small", () => {
    for (const [w, h] of [
      [1100, 620],
      [660, 400],
      [560, 290],
      [360, 560],
      [300, 380],
      [320, 300],
    ]) {
      const { shape, scale } = fitTable(w, h);
      expect(SMALLEST[shape].w * scale).toBeLessThanOrEqual(w + 0.001);
      expect(SMALLEST[shape].h * scale).toBeLessThanOrEqual(h + 0.001);
      expect(scale).toBeGreaterThan(0.64);
    }
  });

  it("gets a little bigger on a big screen, and not silly", () => {
    expect(fitTable(1100, 620).scale).toBeGreaterThan(1);
    expect(fitTable(3000, 2000).scale).toBe(1.5);
  });

  it("waits until it has been measured", () => {
    expect(fitTable(0, 0)).toEqual({ shape: "wide", scale: 1 });
  });
});

describe("where the seats are", () => {
  it("puts mine at the bottom and keeps the order around the table", () => {
    for (const shape of shapes) {
      for (const count of counts) {
        for (let mine = 0; mine < count; mine++) {
          const spots = seatSpots(count, mine, shape);
          expect(spots).toHaveLength(count);
          expect(spots[mine].x).toBe(50);
          expect(Math.max(...spots.map((s) => s.y))).toBe(spots[mine].y);
          // The same picture whoever looks at it, only turned.
          expect(spots[(mine + 1) % count]).toEqual(
            seatSpots(count, 0, shape)[1 % count],
          );
        }
      }
    }
  });

  it("goes round to the left, as cards are dealt", () => {
    for (const shape of shapes) {
      for (const count of [3, 6, 9]) {
        const spots = seatSpots(count, 0, shape);
        expect(spots[1].x).toBeLessThan(50);
        expect(spots[count - 1].x).toBeGreaterThan(50);
      }
    }
  });

  it("shows somebody watching the first seat at the bottom", () => {
    expect(seatSpots(6, -1, "wide")).toEqual(seatSpots(6, 0, "wide"));
  });

  it("leaves room for every seat, even on the smallest table", () => {
    for (const shape of shapes) {
      const { w, h } = SMALLEST[shape];
      const size = SEAT_SIZE[shape];
      for (const count of counts) {
        const at = seatSpots(count, 0, shape).map((s) => ({
          x: (s.x / 100) * w,
          y: (s.y / 100) * h,
        }));
        at.forEach((a, i) => {
          const where = `${shape}, ${count} seats, seat ${i}`;
          expect(a.x - size.w / 2, where).toBeGreaterThanOrEqual(0);
          expect(a.x + size.w / 2, where).toBeLessThanOrEqual(w);
          expect(a.y - size.h / 2, where).toBeGreaterThanOrEqual(0);
          expect(a.y + size.h / 2, where).toBeLessThanOrEqual(h);
          at.slice(i + 1).forEach((b, j) => {
            const apart =
              Math.abs(a.x - b.x) >= size.w || Math.abs(a.y - b.y) >= size.h;
            expect(apart, `${where} and ${i + 1 + j}`).toBe(true);
          });
        });
      }
    }
  });

  it("keeps the middle free for the pot and the board", () => {
    for (const shape of shapes) {
      const { w, h } = SMALLEST[shape];
      const size = SEAT_SIZE[shape];
      const middle = shape === "wide" ? { w: 300, h: 160 } : { w: 150, h: 200 };
      for (const count of counts) {
        seatSpots(count, 0, shape).forEach((s, i) => {
          const dx = Math.abs((s.x / 100 - 0.5) * w);
          const dy = Math.abs((s.y / 100 - 0.5) * h);
          const clear =
            dx >= (size.w + middle.w) / 2 || dy >= (size.h + middle.h) / 2;
          expect(clear, `${shape}, ${count} seats, seat ${i}`).toBe(true);
        });
      }
    }
  });
});
