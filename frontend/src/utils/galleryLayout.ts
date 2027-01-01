const TILE_RATIO = 16 / 9;
/** Below this a face is too small to read, so the gallery scrolls instead */
const MIN_TILE_PX = 160;
/** One person alone should not be blown up to the full width of the room */
const MAX_LONE_TILE_PX = 560;

/**
 * Width of the largest 16:9 tile that lets `count` people share a stage of this
 * size without scrolling. Tries every number of columns: four people get two
 * rows of two on a wide stage, and a single column on a tall one.
 */
export function galleryTileWidth(
  count: number,
  width: number,
  height: number,
  gap: number,
): number {
  let best = 0;
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const byWidth = (width - gap * (columns - 1)) / columns;
    const byHeight = ((height - gap * (rows - 1)) / rows) * TILE_RATIO;
    best = Math.max(best, Math.min(byWidth, byHeight));
  }
  const largest = count === 1 ? Math.min(width, MAX_LONE_TILE_PX) : width;
  // Whole pixels, so rounding never pushes a tile onto another row
  return Math.floor(Math.min(largest, Math.max(MIN_TILE_PX, best)));
}
