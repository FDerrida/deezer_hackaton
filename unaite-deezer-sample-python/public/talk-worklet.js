// Captures microphone audio, resamples it to 24 kHz mono, and posts 80 ms Int16 PCM frames
// (1920 samples), the format Gradium STT expects for input_format "pcm".
const TARGET_RATE = 24000;
const FRAME = 1920;

class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / TARGET_RATE; // Input samples per output sample.
    this.position = 0;                    // Fractional read position within `this.tail` + block.
    this.tail = new Float32Array(0);      // Input samples carried to the next block.
    this.frame = new Int16Array(FRAME);
    this.filled = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    const input = new Float32Array(this.tail.length + channel.length);
    input.set(this.tail);
    input.set(channel, this.tail.length);
    let pos = this.position;
    while (pos + 1 < input.length) {
      const i = Math.floor(pos), frac = pos - i;
      const s = Math.max(-1, Math.min(1, input[i] + (input[i + 1] - input[i]) * frac));
      this.frame[this.filled++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.filled === FRAME) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
        this.frame = new Int16Array(FRAME);
        this.filled = 0;
      }
      pos += this.step;
    }
    const keep = Math.floor(pos);
    this.tail = input.slice(keep);
    this.position = pos - keep;
    return true;
  }
}

registerProcessor('pcm-capture', PcmCapture);
