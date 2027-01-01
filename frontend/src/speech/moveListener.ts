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
  /** Every 20 ms of what the listener hears, for a recording. */
  onFrame?: (frame: Frame) => void;
  /** The microphone went away: unplugged, or its permission taken back. */
  onLost: () => void;
}

/** Listens for spoken commands on a microphone that is already in a call. */
export async function startMoveListener({
  stream,
  engine,
  onHeard,
  onFrame,
  onLost,
}: MoveListenerOptions): Promise<{ stop: () => void }> {
  const original = stream.getAudioTracks().at(0);
  if (!original) throw new Error("There is no microphone to listen to");

  // Muting the call switches its own track off. A copy has a switch of its own, so
  // the listener decides for itself whether muting stops it.
  const track = original.clone();
  track.enabled = true;
  track.addEventListener("ended", onLost);

  const context = new AudioContext();
  const stop = () => {
    track.removeEventListener("ended", onLost);
    track.stop();
    if (context.state !== "closed") void context.close();
  };

  try {
    await context.audioWorklet.addModule(workletUrl);
    // A page that hasn't been clicked yet starts out silent.
    await context.resume();
    // Drops whatever an earlier listener on this engine left half said.
    await engine.finish();

    const core = new ListenerCore(engine, (heard) =>
      onHeard({
        ...heard,
        delayMs: context.currentTime * 1000 - heard.spokeUntilMs,
      }),
    );
    const framer = new Framer(context.sampleRate, (frame) => {
      onFrame?.(frame);
      core.push(frame);
    });

    const tap = new AudioWorkletNode(context, "mic-tap");
    tap.port.onmessage = ({
      data,
    }: MessageEvent<{ samples: Float32Array; endMs: number }>) =>
      framer.push(data.samples, data.endMs);
    context.createMediaStreamSource(new MediaStream([track])).connect(tap);
    // The tap makes no sound of its own, but browsers only run what leads somewhere.
    tap.connect(context.destination);
  } catch (err) {
    stop();
    throw err;
  }
  return { stop };
}
