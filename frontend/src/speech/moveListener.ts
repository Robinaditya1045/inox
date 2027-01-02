import { logger } from "../utils/logger";
import type { SpeechEngine } from "./engine";
import { Framer } from "./framer";
import {
  ListenerCore,
  type Frame,
  type Hearing,
  type Utterance,
} from "./listenerCore";
import workletUrl from "./micTap.worklet.js?url&no-inline";

export interface TimedUtterance extends Utterance {
  /** From the speaker's last sound to now. */
  delayMs: number;
  /** When they began, as performance.now() has it. */
  beganAt: number;
}

export interface MoveListenerOptions extends Omit<Hearing, "onUtterance"> {
  /** The call's own microphone, or another. It is copied, never changed. */
  stream: MediaStream;
  /** Who puts speech into words at first, or null to only notice it. */
  engine: SpeechEngine | null;
  onUtterance: (said: TimedUtterance, engine: SpeechEngine) => void;
  /**
   * Every 20 ms of sound. When these stop coming nothing is being heard, whether
   * the microphone was unplugged, taken by a phone call or never started.
   */
  onFrame: (frame: Frame) => void;
}

export interface MoveListener extends Pick<
  ListenerCore,
  "use" | "drop" | "restart" | "finish"
> {
  /** Browsers start sound only once the page has been touched. Call it from a click. */
  wake: () => void;
  stop: () => void;
}

/**
 * Listens to a microphone that may be in a call at the same time. It starts in the
 * background, and can be stopped at any time.
 */
export function startMoveListener({
  stream,
  engine: first,
  onUtterance,
  onFrame,
  ...hearing
}: MoveListenerOptions): MoveListener {
  // Muting the call switches its own track off. A copy has a switch of its own, so
  // the listener decides for itself whether muting stops it.
  const track = stream.getAudioTracks()[0].clone();
  track.enabled = true;
  const context = new AudioContext();

  let stopped = false;
  const core = new ListenerCore(first, {
    onUtterance: (said, by) => {
      if (stopped) return;
      const now = context.currentTime * 1000;
      onUtterance(
        {
          ...said,
          delayMs: now - said.spokeUntilMs,
          beganAt: performance.now() - (now - said.spokeFromMs),
        },
        by,
      );
    },
    ...hearing,
  });
  const stop = () => {
    if (stopped) return;
    stopped = true;
    // So that the engine doesn't keep half a sentence for whoever uses it next.
    core.drop();
    track.stop();
    void context.close();
  };
  track.addEventListener("ended", stop);
  if (track.readyState === "ended") stop();

  const start = async () => {
    await context.audioWorklet.addModule(workletUrl);
    // A page that hasn't been clicked yet starts out silent.
    await context.resume();
    if (stopped) return;

    const framer = new Framer(context.sampleRate, (frame) => {
      onFrame(frame);
      core.push(frame);
    });

    const tap = new AudioWorkletNode(context, "mic-tap");
    tap.port.onmessage = ({
      data,
    }: MessageEvent<{ samples: Float32Array; endMs: number }>) => {
      // While the system holds the microphone it delivers silence nobody made.
      if (!stopped && !track.muted) framer.push(data.samples, data.endMs);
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

  return {
    use: (engine) => core.use(engine),
    drop: (what) => core.drop(what),
    restart: () => core.restart(),
    finish: () => core.finish(),
    wake: () => {
      if (!stopped) void context.resume();
    },
    stop,
  };
}
