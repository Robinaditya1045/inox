/** Speech that ends this soon after the dealer went quiet was the dealer. */
const ECHO_MS = 900;
const ECHOES = 2;

/**
 * The voice to read things out with. Those that aren't on the device are left out: they
 * would send their maker what happens at the table.
 */
export function deviceVoice(
  synth: SpeechSynthesis | undefined,
): SpeechSynthesisVoice | undefined {
  const voices = (synth?.getVoices() ?? []).filter(
    (v) => v.localService && /^en\b/i.test(v.lang),
  );
  return voices.find((v) => v.default) ?? voices[0];
}

/**
 * Reads things out with a voice that is on this device. It goes quiet when I speak. With
 * loudspeakers it can take itself for me, and once that has happened twice it talks on,
 * until it has said something without anybody being heard.
 */
export class DealerVoice {
  isTalking = false;
  /** Its own voice comes back through the microphone. */
  hearsItself = false;
  private readonly synth: SpeechSynthesis | undefined;
  private readonly Utterance: typeof SpeechSynthesisUtterance | undefined;
  private readonly onDone: () => void;
  /** Browsers forget to report the end of one that nobody holds on to. */
  private current: SpeechSynthesisUtterance | null = null;
  private waiting: string | null = null;
  private isSpoken = false;
  /** Somebody was heard while it said this */
  private wasHeard = false;
  private hushedAt: number | null = null;
  private echoes = 0;
  private wasEcho = false;

  /** `onDone` is called when it has said something to the end, or was cut off. */
  constructor(
    synth: SpeechSynthesis | undefined,
    Utterance: typeof SpeechSynthesisUtterance | undefined,
    onDone: () => void,
  ) {
    this.synth = synth;
    this.Utterance = Utterance;
    this.onDone = onDone;
    // Some browsers only look for their voices once they are asked.
    synth?.getVoices();
  }

  /** Says this instead of whatever it was saying, or as soon as I have finished. */
  say(text: string): void {
    this.hush();
    if (this.isSpoken && !this.hearsItself) {
      this.waiting = text;
      return;
    }
    const voice = deviceVoice(this.synth);
    if (!this.synth || !this.Utterance || !voice) return;
    const utterance = new this.Utterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onerror = () => {
      if (this.current === utterance) this.end();
    };
    utterance.onend = () => {
      if (this.current !== utterance) return;
      if (!this.wasHeard) this.trustEars();
      this.end();
    };
    this.current = utterance;
    this.wasHeard = this.isSpoken;
    this.isTalking = true;
    this.synth.speak(utterance);
  }

  hush(): void {
    this.waiting = null;
    if (!this.current) return;
    this.synth?.cancel();
    this.end();
  }

  /** Somebody starts or stops speaking, and it may be the dealer. */
  speaking(isSpeaking: boolean): void {
    this.isSpoken = isSpeaking;
    if (isSpeaking) {
      this.wasEcho = false;
      if (this.isTalking) this.wasHeard = true;
      if (!this.isTalking || this.hearsItself) return;
      this.hush();
      this.hushedAt = performance.now();
      return;
    }
    if (this.hushedAt !== null) {
      this.wasEcho = performance.now() - this.hushedAt < ECHO_MS;
      this.echoes = this.wasEcho ? this.echoes + 1 : 0;
      this.hearsItself = this.echoes >= ECHOES;
      this.hushedAt = null;
    }
    if (this.waiting) this.say(this.waiting);
  }

  /** What was said just now was a command, so it was me after all. */
  understood(): void {
    if (this.wasEcho) this.trustEars();
  }

  /** Whoever is heard isn't the dealer. */
  private trustEars(): void {
    this.echoes = 0;
    this.hearsItself = false;
  }

  private end(): void {
    this.current = null;
    this.isTalking = false;
    this.onDone();
  }
}
