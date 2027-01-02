import type { RTCConnectionState } from "../../types/rtc";

/**
 * Muted in the call, which also counts while that reconnects: nobody takes their mute back
 * by losing the connection.
 */
export const isMutedInCall = (
  call: RTCConnectionState,
  isAudioMuted: boolean,
): boolean => call !== "disconnected" && isAudioMuted;

export type ModelProblem = "no-space" | "failed";
/** Refused by the person or the browser, or none there that can be used */
export type MicProblem = "blocked" | "missing";

export type VoiceStatus =
  /** Not turned on, or I have no seat */
  | "off"
  /** The listener loads, or the browser asks for the microphone */
  | "starting"
  | "on"
  /** The microphone stopped */
  | "silent"
  | ModelProblem
  | MicProblem;

export function voiceStatus(now: {
  isWanted: boolean;
  modelProblem: ModelProblem | null;
  micProblem: MicProblem | null;
  isLoaded: boolean;
  hasMicrophone: boolean;
  hasSound: boolean;
}): VoiceStatus {
  if (!now.isWanted) return "off";
  if (now.modelProblem) return now.modelProblem;
  if (!now.hasMicrophone) return now.micProblem ?? "starting";
  if (!now.isLoaded) return "starting";
  return now.hasSound ? "on" : "silent";
}
