/** About 20 ms at 48 kHz, so the page isn't woken for every 128 samples. */
const BATCH_SAMPLES = 1024;

/** Runs on the audio thread and passes the microphone's sound on to the page. */
class MicTap extends AudioWorkletProcessor {
  batch = new Float32Array(BATCH_SAMPLES);
  filled = 0;

  process([input]) {
    const samples = input[0];
    // Nothing comes in while the microphone is gone. Stay alive: it may be back.
    if (!samples) return true;

    this.batch.set(samples, this.filled);
    this.filled += samples.length;
    if (this.filled === BATCH_SAMPLES) {
      const endMs = (currentTime + samples.length / sampleRate) * 1000;
      this.port.postMessage({ samples: this.batch, endMs }, [
        this.batch.buffer,
      ]);
      this.batch = new Float32Array(BATCH_SAMPLES);
      this.filled = 0;
    }
    return true;
  }
}

registerProcessor("mic-tap", MicTap);
