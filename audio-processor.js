// AudioWorkletProcessor: downsamples input audio to 16 kHz mono and emits speech chunks.
class SpeechChunkProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetSampleRate = 16000;
    this.minChunkSamples = this.targetSampleRate * 2.5; // 2.5s minimum
    this.maxChunkSamples = this.targetSampleRate * 6.0; // 6.0s maximum
    this.silenceThreshold = 0.008;
    this.silenceFlushSamples = this.targetSampleRate * 0.6; // 600ms pause flushes chunk

    this.buffer = [];
    this.silenceCount = 0;
    this.hasSpeech = false;
    this.phase = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;

    // Mix down to mono
    const ch0 = input[0];
    const ch1 = input[1] || ch0;
    const len = ch0.length;
    const ratio = sampleRate / this.targetSampleRate;

    while (this.phase < len) {
      const idx = Math.floor(this.phase);
      const frac = this.phase - idx;
      const nextIdx = Math.min(idx + 1, len - 1);

      const s0 = (ch0[idx] + ch1[idx]) * 0.5;
      const s1 = (ch0[nextIdx] + ch1[nextIdx]) * 0.5;
      const sample = s0 + (s1 - s0) * frac;

      this.buffer.push(sample);

      if (Math.abs(sample) > this.silenceThreshold) {
        this.hasSpeech = true;
        this.silenceCount = 0;
      } else {
        this.silenceCount++;
      }

      const shouldFlushPause =
        this.hasSpeech &&
        this.buffer.length >= this.minChunkSamples &&
        this.silenceCount >= this.silenceFlushSamples;
      const shouldFlushMax = this.buffer.length >= this.maxChunkSamples;

      if (shouldFlushPause || shouldFlushMax) {
        if (this.hasSpeech) {
          const out = new Float32Array(this.buffer);
          this.port.postMessage({ type: 'chunk', audio: out }, [out.buffer]);
        }
        this.buffer = [];
        this.silenceCount = 0;
        this.hasSpeech = false;
      }

      this.phase += ratio;
    }

    this.phase -= len;
    return true;
  }
}

registerProcessor('speech-chunk-processor', SpeechChunkProcessor);
