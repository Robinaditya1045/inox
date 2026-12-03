// Options shared by the player and its controls.

// How far the skip buttons and arrow keys jump on an on-demand video.
export const SKIP_SECONDS = 10;

// The speeds the room can be set to. The hub accepts 0.25–3x (ws.MaxPlaybackRate).
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

export const formatRate = (rate: number) => `${rate}×`;

/** An hls.js quality level, as the quality menu lists it. */
export interface QualityLevel {
  index: number;
  height: number;
  bitrate: number;
}
