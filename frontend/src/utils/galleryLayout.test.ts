import { describe, expect, it } from "vitest";
import { galleryTileWidth } from "./galleryLayout";

const GAP = 8;
/** How many tiles of this width fit side by side */
const perRow = (tile: number, width: number) =>
  Math.floor((width + GAP) / (tile + GAP));

describe("galleryTileWidth", () => {
  it("puts four people in two rows of two on a wide stage", () => {
    const tile = galleryTileWidth(4, 930, 620, GAP);
    expect(perRow(tile, 930)).toBe(2);
  });

  it("stacks them on a phone, where that makes the tiles larger", () => {
    const tile = galleryTileWidth(4, 374, 660, GAP);
    expect(perRow(tile, 374)).toBe(1);
  });

  it("fits everyone without scrolling whenever tiles can stay readable", () => {
    for (let count = 1; count <= 12; count++) {
      const [width, height] = [1100, 700];
      const tile = galleryTileWidth(count, width, height, GAP);
      const rows = Math.ceil(count / perRow(tile, width));
      const used = rows * tile * (9 / 16) + (rows - 1) * GAP;
      expect(used, `${count} people`).toBeLessThanOrEqual(height);
    }
  });

  it("does not blow one person up to the whole stage", () => {
    expect(galleryTileWidth(1, 1400, 900, GAP)).toBe(560);
    expect(galleryTileWidth(1, 300, 600, GAP)).toBe(300);
  });

  it("stops shrinking at a readable size and lets the gallery scroll", () => {
    expect(galleryTileWidth(40, 500, 300, GAP)).toBe(160);
  });
});
