import type { VoicePeer } from "../types/rtc";

/** Full screen has two bottom corners, so two cameras at most. */
export const MAX_CORNER_CAMERAS = 2;

export interface CornerPair {
  left: VoicePeer | null;
  right: VoicePeer | null;
}

/**
 * Chooses whose cameras sit in the bottom corners of a full-screen picture.
 *
 * Pinned people come first, then everyone else, and you last: with more than
 * two cameras on, the faces worth the space are other people's. Between equals
 * the roster's order holds, rather than who is talking, so faces do not swap
 * places in the middle of a film. Your own camera always takes the right corner,
 * where calls put the self-view.
 */
export function pickCornerCameras(
  peers: VoicePeer[],
  pinnedIds: string[],
): CornerPair {
  const rank = (peer: VoicePeer) =>
    pinnedIds.includes(peer.userId) ? 0 : peer.isLocal ? 2 : 1;

  const chosen = peers
    .filter((peer) => peer.isCameraOn && peer.cameraStream)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_CORNER_CAMERAS);

  const self = chosen.find((peer) => peer.isLocal);
  const others = chosen.filter((peer) => !peer.isLocal);

  return {
    left: others[0] ?? null,
    right: self ?? others[1] ?? null,
  };
}

/**
 * Pins or unpins someone. A third pin replaces the oldest. Pins on people whose
 * camera has since gone off are dropped, so they cannot push out one in use.
 */
export function togglePinnedCamera(
  pinnedIds: string[],
  userId: string,
  cameraIds: string[],
): string[] {
  if (pinnedIds.includes(userId)) {
    return pinnedIds.filter((id) => id !== userId);
  }
  const inUse = pinnedIds.filter((id) => cameraIds.includes(id));
  return [...inUse, userId].slice(-MAX_CORNER_CAMERAS);
}
