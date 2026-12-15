// Blokvane Monitor: hands the microphone's sound to the page as plain numbers, in blocks of 2,048 (for mon-sense.js,
// which listens for loud sounds on the camera device). It runs where the browser handles sound, changes nothing in
// the sound, and plays nothing.
class BvTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === 2048) { this.port.postMessage(this.buf); this.buf = new Float32Array(2048); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('bv-tap', BvTap);
