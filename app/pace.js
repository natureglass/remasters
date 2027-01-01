// Is this device fast enough? When it is not, the picture gets less detail first, because at a normal size that hardly
// shows. Only when that is not enough, something goes off, and never what the player switched on again.
const LATE = 1 / 48, FAR_LATE = 1 / 34, SPAN = 0.7, LONG = 1; // seconds per picture, how long to look at, how long it must last
const EMPTY = 4, TEST = 8; // pictures left out for a test: until the graphics card has nothing left to do, and measured

export class Pace {
  constructor() { this.most = 4; this.lite = false; this.kept = new Set(); this.rest = 60; this.wait(0); }
  // Starting, loading and changing stages are always slow for a moment, and say nothing.
  wait(seconds = 3) { this.quiet = seconds; this.times = []; this.sum = 0; this.lag = 0; this.test = null; }
  // the player switched this on: it stays on
  keep(what, on) { on ? this.kept.add(what) : this.kept.delete(what); }
  // leave the drawing out for now?
  get blank() { return !!this.test; }

  // One picture later. now: what is on: { scale, soft, air, smooth, art }. Gives what to change, or null:
  // 'detail', 'lite', 'soft', 'air' or 'smooth'
  step(dt, now) {
    if (this.quiet > 0) { this.quiet -= dt; return null; } dt = Math.min(dt, 0.25); /* one long stop is not a slow device */ if (this.test) return this.judge(dt, now);
    const t = this.times; t.push(dt); this.sum += dt; while (t.length > 8 && this.sum - t[0] >= SPAN) this.sum -= t.shift(); if (t.length < 8 || this.sum < SPAN) return null;
    const mean = this.sum / t.length, what = mean > LATE ? this.next(now, mean > FAR_LATE) : null; if (!what) { this.lag = 0; return null; }
    if ((this.lag += dt) > LONG) this.test = { mean, seen: [], left: EMPTY }; return null;
  }
  next({ scale, soft, air, smooth, art }, far) {
    if (scale > 3) return 'detail'; if (air && !this.lite) return 'lite'; if (scale > 2) return 'detail'; if (!far) return null;
    const off = (what, on) => on && !this.kept.has(what); return off('soft', soft) ? 'soft' : off('air', air === true) ? 'air' : off('smooth', smooth) ? 'smooth' : null;
  }
  // Without any drawing it should be fast. If it isn't, the drawing is not the reason: a screen or a battery that only
  // does 30 pictures a second, or a computer that is busy with something else. Less detail would not help then.
  judge(dt, now) {
    const T = this.test; if (T.left > 0) { T.left--; return null; } T.seen.push(dt); if (T.seen.length < TEST) return null;
    const bare = T.seen.reduce((a, b) => a + b, 0) / TEST, what = bare < T.mean * 0.8 ? this.next(now, T.mean > FAR_LATE) : null; this.wait(what ? 2 : this.rest); if (!what) this.rest *= 4; /* the test stops the picture for a moment, so not again and again */
    if (what === 'detail') this.most = Math.min(now.scale, 4) - 1; else if (what === 'lite') this.lite = true; return what;
  }
}
