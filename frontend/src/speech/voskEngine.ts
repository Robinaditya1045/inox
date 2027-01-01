import { logger } from "../utils/logger";
import type { EngineText, SpeechEngine } from "./engine";

/**
 * Vosk's small US English model, 41 MB. The browser keeps it under this address,
 * so a different address means downloading it again.
 */
export const MODEL_URL: string =
  import.meta.env.VITE_SPEECH_MODEL_URL ||
  "https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz";

const SAMPLE_RATE = 16000;
const ERRORS_ONLY = -1;
const SILENCE: EngineText = { text: "", confidence: 1 };

type Vosk = Pick<typeof import("vosk-browser"), "Model">;
type VoskModel = InstanceType<Vosk["Model"]>;

/** What Vosk sends for a finished piece. `result` is missing when it heard nothing. */
interface VoskResult {
  text: string;
  result?: { conf: number }[];
}

/**
 * Loads Vosk and its model, and limits it to the given phrases. Rejects when it
 * can't, for instance because the model's download failed.
 */
export async function loadVosk(
  phrases: string[],
  vosk?: Vosk,
): Promise<SpeechEngine> {
  let model: VoskModel | undefined;
  try {
    const { Model } = vosk ?? (await import("vosk-browser"));
    model = new Model(MODEL_URL, ERRORS_ONLY);
    await ready(model);
    return engineFor(model, phrases);
  } catch (err) {
    logger.error("Speech: Vosk didn't load", { err });
    model?.terminate();
    throw new Error("The listener didn't load", { cause: err });
  }
}

/**
 * Settles when the model has loaded or failed to. The package's own createModel()
 * waits for the first only, so a failed download would leave it waiting for ever.
 */
function ready(model: VoskModel): Promise<void> {
  return new Promise((resolve, reject) => {
    model.on("load", (message) => {
      if ("result" in message && message.result) resolve();
      else reject(new Error("The model couldn't be opened"));
    });
    model.on("error", (message) => {
      reject(new Error("error" in message ? message.error : "Unknown error"));
    });
  });
}

function engineFor(model: VoskModel, phrases: string[]): SpeechEngine {
  const recognizer = new model.KaldiRecognizer(
    SAMPLE_RATE,
    JSON.stringify(phrases),
  );
  recognizer.setWords(true);

  /**
   * Who each reply still to come is for: a finish() waiting for it, or null for
   * sound. Vosk sends one reply per request, in order, and nothing else tells the
   * last piece of an utterance from one it ended by itself.
   */
  const awaiting: (((last: EngineText) => void) | null)[] = [];

  const engine: SpeechEngine = {
    onPiece: () => {},
    onPartial: () => {},
    feed(samples) {
      awaiting.push(null);
      recognizer.acceptWaveformFloat(samples, SAMPLE_RATE);
    },
    finish() {
      return new Promise((resolve) => {
        awaiting.push(resolve);
        recognizer.retrieveFinalResult();
      });
    },
    dispose: () => model.terminate(),
  };

  recognizer.on("partialresult", (message) => {
    awaiting.shift();
    const { partial } = (message as unknown as { result: { partial: string } })
      .result;
    engine.onPartial(partial);
  });
  recognizer.on("result", (message) => {
    const finish = awaiting.shift();
    const piece = toEngineText(
      (message as unknown as { result: VoskResult }).result,
    );
    if (finish) finish(piece);
    else if (piece.text) engine.onPiece(piece);
  });
  recognizer.on("error", (message) => {
    logger.warn("Speech: Vosk couldn't handle some sound", { message });
    // Answer with silence rather than not at all, or the listener would stall.
    awaiting.shift()?.(SILENCE);
  });

  return engine;
}

function toEngineText({ text, result = [] }: VoskResult): EngineText {
  return {
    text,
    confidence: Math.min(1, ...result.map((word) => word.conf)),
  };
}
