import type { RTCConnectionState } from "../types/rtc";

/** Why the trial isn't listening. Nothing said or missed meanwhile counts. */
export type PauseCause =
  /** The page is in the background, or the phone is locked. */
  | "hidden"
  | "connecting"
  /** The call couldn't be made, most often because the microphone is blocked. */
  | "failed"
  | "left"
  | "muted"
  /** The microphone was unplugged, taken away or never started. */
  | "silent";

/** What has to be put right first, or null while the trial can listen. */
export function pauseCause(now: {
  isVisible: boolean;
  connectionState: RTCConnectionState;
  isMuted: boolean;
  hasSound: boolean;
}): PauseCause | null {
  if (!now.isVisible) return "hidden";
  if (now.connectionState === "disconnected") return "left";
  if (now.connectionState !== "connected") return now.connectionState;
  if (now.isMuted) return "muted";
  return now.hasSound ? null : "silent";
}
