import { logger } from "../utils/logger";
import type { SpeechEngine } from "./engine";
import { Framer } from "./framer";
import { ListenerCore, type Frame, type Heard } from "./listenerCore";
import workletUrl from "./micTap.worklet.js?url&no-inline";

export interface TimedHeard extends Heard {
  /** From the speaker's last sound to now. */
  delayMs: number;
}

export interface MoveListenerOptions {
  /** The call's own microphone. It is copied, never changed. */
  stream: MediaStream;
  engine: SpeechEngine;
  onHeard: (heard: TimedHeard) => void;
  /**
   * Every 20 ms of sound. When these stop coming nothing is being heard, whether
   * the microphone was unplugged, taken by a phone call or never started.
   */
  onFrame: (frame: Frame) => void;
}

/**
 * Listens for spoken commands on a microphone that is already in a call. It starts
 * in the background, and can be stopped at any time.
 */
export function startMoveListener({
  stream,
  engine,
  onHeard,
  onFrame,
}: MoveListenerOptions): { stop: () => void } {
  // Muting the call switches its own track off. A copy has a switch of its own, so
  // the listener decides for itself whether muting stops it.
  const track = stream.getAudioTracks()[0].clone();
  track.enabled = true;
  const context = new AudioContext();

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    track.stop();
    void context.close();
  };
  track.addEventListener("ended", stop);
  if (track.readyState === "ended") stop();

  const start = async () => {
    await context.audioWorklet.addModule(workletUrl);
    // A page that hasn't been clicked yet starts out silent.
    await context.resume();
    // Drops whatever an earlier listener on this engine left half said.
    await engine.finish();
    if (stopped) return;

    const core = new ListenerCore(engine, (heard) =>
      onHeard({
        ...heard,
        delayMs: context.currentTime * 1000 - heard.spokeUntilMs,
      }),
    );
    const framer = new Framer(context.sampleRate, (frame) => {
      onFrame(frame);
      core.push(frame);
    });

    const tap = new AudioWorkletNode(context, "mic-tap");
    tap.port.onmessage = ({
      data,
    }: MessageEvent<{ samples: Float32Array; endMs: number }>) => {
      // While the system holds the microphone it delivers silence nobody made.
      if (!track.muted) framer.push(data.samples, data.endMs);
    };
    context.createMediaStreamSource(new MediaStream([track])).connect(tap);
    // The tap makes no sound of its own, but browsers only run what leads somewhere.
    tap.connect(context.destination);
  };
  start().catch((err) => {
    if (stopped) return;
    logger.error("Speech: couldn't listen to the microphone", { err });
    stop();
  });

  return { stop };
}
