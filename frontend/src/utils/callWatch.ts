import type { RTCConnectionState } from "../types/rtc";

/** What is known about my side of the room's voice call. */
export interface CallNow {
  connection: RTCConnectionState;
  /** False once the call was ended on purpose, or the microphone was refused */
  hasMicrophone: boolean;
  isSocketOpen: boolean;
  mayTalk: boolean;
}

/** The browser first tries to mend the connection it has, which takes a moment. */
const WAITS_MS = [3000, 5000, 10000, 20000];

/** Decides when a call that broke off by itself is joined again. */
export class CallWatch {
  private wasUp = false;
  private tries = 0;

  /** How long to wait before joining again, or null to leave things as they are. */
  wait(now: CallNow): number | null {
    if (now.connection === "connected") {
      this.wasUp = true;
      this.tries = 0;
    }
    const isOver =
      now.connection === "disconnected" ||
      (now.connection === "failed" && !now.hasMicrophone);
    if (isOver) this.wasUp = false;
    if (now.connection !== "failed" || !this.wasUp) return null;
    if (!now.isSocketOpen || !now.mayTalk) return null;
    return WAITS_MS[Math.min(this.tries, WAITS_MS.length - 1)];
  }

  tried(): void {
    this.tries++;
  }
}
