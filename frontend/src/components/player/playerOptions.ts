// Options shared by the player and its controls.

// How far the skip buttons and arrow keys jump on an on-demand video.
export const SKIP_SECONDS = 10;

// The speeds the room can be set to. The hub accepts 0.25–3x (ws.MaxPlaybackRate).
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

export const formatRate = (rate: number) => `${rate}×`;

/** An hls.js quality level, as the quality menu lists it. */
export interface QualityLevel {
  index: number;
  width: number;
  height: number;
  bitrate: number;
}

const RUNGS = [2160, 1440, 1080, 720, 480, 360, 240];

/**
 * The name people know a quality by. A widescreen film is shorter than the rung
 * it was encoded for, so its height alone would call a 1920×804 picture "804p".
 * Null when the manifest gives no dimensions.
 */
export const qualityLabel = ({
  width,
  height,
}: Pick<QualityLevel, "width" | "height">): string | null => {
  const lines = Math.max(height, Math.round((width * 9) / 16));
  if (lines === 0) return null;
  const rung = RUNGS.find((r) => Math.abs(r - lines) <= r * 0.02);
  return `${rung ?? lines}p`;
};
