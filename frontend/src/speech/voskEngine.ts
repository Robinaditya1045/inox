import { logger } from "../utils/logger";
import type { EngineText, SpeechEngine, SpeechModel } from "./engine";

/**
 * Vosk's small US English model, 41 MB. The browser keeps it under this address,
 * so a different address means downloading it again.
 */
export const MODEL_URL: string =
  import.meta.env.VITE_SPEECH_MODEL_URL ||
  "https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz";

const SAMPLE_RATE = 16000;
const ERRORS_ONLY = -1;
/** 41 MB at 1 Mbit/s take 5.5 minutes. */
const LONGEST_LOAD_MS = 8 * 60_000;
/** The download and the unpacked model. With less the browser gives up, and says nothing. */
const SPACE_NEEDED = 80_000_000;
/** What the browser holds once it has the model. */
const MODEL_STORED = 40_000_000;
const SPACE_TEST = "inox-space-test";
const SILENCE: EngineText = { text: "", confidence: 1, words: [] };

type Vosk = Pick<typeof import("vosk-browser"), "Model">;
type VoskModel = InstanceType<Vosk["Model"]>;

/** What Vosk sends for a finished piece. `result` is missing when it heard nothing. */
interface VoskResult {
  text: string;
  result?: { conf: number; start: number; end: number; word: string }[];
}

/** The browser has no room for the model. Trying again won't help until it has. */
export class NoSpaceError extends Error {
  constructor() {
    super("There is no space for the model");
  }
}

/**
 * Loads Vosk and its model. Rejects when it can't: with a NoSpaceError, or because the
 * model's download failed or stalled.
 */
export async function loadSpeechModel(vosk?: Vosk): Promise<SpeechModel> {
  if (!(await hasSpace())) throw new NoSpaceError();
  let model: VoskModel | undefined;
  try {
    const { Model } = vosk ?? (await import("vosk-browser"));
    const loading = (model = new Model(MODEL_URL, ERRORS_ONLY));
    await ready(loading);
    return {
      listenFor: (phrases) => engineFor(loading, phrases),
      dispose: () => loading.terminate(),
    };
  } catch (err) {
    logger.error("Speech: Vosk didn't load", { err });
    model?.terminate();
    throw new Error("The listener didn't load", { cause: err });
  }
}

/** The same for the voice trial, which expects one list of phrases all the time. */
export async function loadVosk(
  phrases: string[],
  vosk?: Vosk,
): Promise<SpeechEngine> {
  const model = await loadSpeechModel(vosk);
  const engine = model.listenFor(phrases);
  engine.dispose = model.dispose;
  return engine;
}

/** Tries it out. Asking is no use: Chrome says 10 GB on every device, full or not. */
async function hasSpace(): Promise<boolean> {
  try {
    const { usage = 0 } = await navigator.storage.estimate();
    if (usage >= MODEL_STORED) return true;
    const cache = await caches.open(SPACE_TEST);
    const megabyte = new Uint8Array(1_000_000);
    const filler = Array<BlobPart>(SPACE_NEEDED / megabyte.length);
    await cache.put("/", new Response(new Blob(filler.fill(megabyte))));
    // Chrome gives the room back for this at once, for a deleted cache only later.
    await cache.delete("/");
    return true;
  } catch (err) {
    return !(err instanceof DOMException && err.name === "QuotaExceededError");
  } finally {
    await globalThis.caches?.delete(SPACE_TEST).catch(() => {});
  }
}

/**
 * Settles when the model has loaded or failed to. The package's own createModel()
 * waits for the first only, so a failed download would leave it waiting for ever.
 */
function ready(model: VoskModel): Promise<void> {
  let limit: ReturnType<typeof setTimeout>;
  const loaded = new Promise<void>((resolve, reject) => {
    // Vosk says nothing when a download goes quiet.
    limit = setTimeout(
      () => reject(new Error("The model took too long")),
      LONGEST_LOAD_MS,
    );
    model.on("load", (message) => {
      if ("result" in message && message.result) resolve();
      else reject(new Error("The model couldn't be opened"));
    });
    model.on("error", (message) => {
      reject(new Error("error" in message ? message.error : "Unknown error"));
    });
  });
  return loaded.finally(() => clearTimeout(limit));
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
    dispose: () => recognizer.remove(),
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
    confidence: Math.min(1, ...result.map(({ conf }) => conf)),
    words: result.map(({ word, conf, start, end }) => ({
      word,
      confidence: conf,
      seconds: end - start,
    })),
  };
}
