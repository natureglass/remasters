// Plays the emulator's sound. It bends its speed by up to half a percent to stay in step with the picture.
class Out extends AudioWorkletProcessor {
  constructor() {
    super(); this.n = 1 << 15; this.l = new Float32Array(this.n); this.r = new Float32Array(this.n); this.w = 0; this.p = 0; this.on = false; this.target = sampleRate * 0.055;
    this.port.onmessage = ({ data }) => {
      if (data === 'clear') { this.p = this.w; this.on = false; return; }
      for (let i = 0; i < data.length; i += 2) { const k = this.w++ & (this.n - 1); this.l[k] = data[i]; this.r[k] = data[i + 1]; }
      if (this.w - this.p > this.target * 4) this.p = this.w - this.target;
    };
  }
  process(_, [[L, R]]) {
    let fill = this.w - this.p; if (!this.on) { if (fill < this.target) return true; this.on = true; }
    const step = 1 + Math.max(-0.005, Math.min(0.005, (fill - this.target) / this.target * 0.01)), m = this.n - 1;
    for (let i = 0; i < L.length; i++) {
      if (this.w - this.p < 2) { this.on = false; break; }
      const k = Math.floor(this.p), f = this.p - k; L[i] = this.l[k & m] * (1 - f) + this.l[(k + 1) & m] * f; if (R) R[i] = this.r[k & m] * (1 - f) + this.r[(k + 1) & m] * f; this.p += step;
    }
    return true;
  }
}
registerProcessor('remasters-out', Out);
