// Smooth motion. Many games move things every second or third frame only, so they jump. The emulator plays a few frames
// ahead, sees where everything goes next, and comes back. Until a thing gets there, it is drawn on its way.
import { Capture, LINES } from './capture.js';

const AHEAD = 6, MOST = 8, FAR = 32, SPR = 80; // frames to look ahead, the longest wait between two moves, the largest move, sprites
const wrap = (v, n) => { v %= n; return v > n / 2 ? v - n : v <= -n / 2 ? v + n : v; }, len = Math.hypot;

// Where everything is in a frame.
function read(c) {
  const list = c.usable && c.nsnap ? c.sprites() : [], line = new Int16Array(LINES * 4), W = c.cols * 8 || 512, H = c.rows * 8 || 256, columns = (c.lines[15] & 0x8000) !== 0;
  for (let y = 0; y < c.h; y++) { const o = y * 16, a = c.lines[o + 13], b = c.lines[o + 14], v = c.lines[o + 15]; line[y * 4] = a & 1023; line[y * 4 + 1] = columns ? 0 : a >> 10 | (v & 31) << 6; line[y * 4 + 2] = b & 1023; line[y * 4 + 3] = columns ? 0 : b >> 10 | (v >> 5 & 31) << 6; }
  return { list: list.map(s => ({ x: s.x, y: s.y, w: s.w, h: s.h, tile: s.tile, pal: s.pal })), line, W, H, ok: c.usable };
}
const same = (a, b) => { if (a.list.length !== b.list.length) return false; for (let i = 0; i < a.list.length; i++) { const p = a.list[i], q = b.list[i]; if (p.x !== q.x || p.y !== q.y || p.tile !== q.tile) return false; } for (let i = 0; i < a.line.length; i++) if (a.line[i] !== b.line[i]) return false; return true; };

// Which sprite is which in the next frame. st: how each one moved so far
function match(a, st, b) {
  const pairs = [], to = new Int16Array(a.length).fill(-1), used = new Uint8Array(b.length);
  for (let i = 0; i < a.length; i++) { const p = a[i], s = st[i]; if (p.x <= -128 || p.y <= -128) continue; for (let j = 0; j < b.length; j++) { const q = b[j]; if (q.w !== p.w || q.h !== p.h) continue; const dx = q.x - p.x, dy = q.y - p.y; if (dx > FAR || dx < -FAR || dy > FAR || dy < -FAR) continue;
    pairs.push([Math.min(len(dx, dy), len(dx - s.vx, dy - s.vy)) + Math.min(4, Math.abs(i - j) * 0.5) + (q.tile === p.tile ? 0 : 2) + (q.pal === p.pal ? 0 : 2), i, j]); } }
  pairs.sort((p, q) => p[0] - q[0]); for (const [, i, j] of pairs) if (to[i] < 0 && !used[j]) { to[i] = j; used[j] = 1; } return to;
}
const still = () => ({ since: MOST, vx: 0, vy: 0, wait: 0 }); // since: frames since it moved; v: that move; wait: how long it stood still before

export class Motion {
  constructor(core) { this.core = core; this.buf = null; this.on = true; this.times = []; this.reset(); }
  reset() { this.now = null; this.plan = null; this.idle = 0; this.waits = []; }
  // how long things wait between two moves in this game, most of the time
  get beat() { const n = []; let best = 0; for (const w of this.waits) { n[w] = (n[w] || 0) + 1; if (n[w] > (n[best] || 0)) best = w; } return best; }

  // One frame, or some, went by. Gives how far to draw everything from its place, or null.
  // pads: what was pressed. Something else than expected means another future.
  step(buf, n, pads) {
    if (!this.on) return null; const f = read(new Capture(buf, this.core.layout)), was = this.now, P = this.plan; if (!f.ok) { this.reset(); return null; }
    if (P && P.t + n < P.at.length && same(P.at[P.t + n], f)) { for (let k = 0; k < n; k++) { this.go(P.at[P.t + 1], P.to[P.t], 1); P.t++; } } else { this.plan = null; if (was) this.go(f, match(was.f.list, was.st, f.list), n); else this.now = { f, st: f.list.map(still), line: Array.from({ length: LINES * 2 }, still) }; }
    if (this.plan && (this.plan.pads?.[this.plan.t - 1] ?? this.plan.pad) !== pads) this.plan.old = true;
    return this.plan ? this.shift() : null;
  }
  go(f, to, n) {
    const { f: a, st, line } = this.now, next = f.list.map(still); let moved = 0;
    to.forEach((j, i) => { if (j < 0) return; const p = a.list[i], q = f.list[j], s = st[i], dx = q.x - p.x, dy = q.y - p.y; if (!dx && !dy) { next[j] = { ...s, since: s.since + n }; return; } const wait = s.since + n; next[j] = { since: 0, vx: dx, vy: dy, wait: wait <= MOST ? wait : 0 }; if (wait <= MOST) { this.waits.push(wait); if (wait > 1) moved++; } });
    if (this.waits.length > 160) this.waits.splice(0, this.waits.length - 160);
    for (let i = 0; i < line.length; i++) { const s = line[i], o = i * 2, dx = wrap(f.line[o] - a.line[o], f.W), dy = wrap(a.line[o + 1] - f.line[o + 1], f.H); if (!dx && !dy) { s.since += n; continue; } const wait = s.since + n; line[i] = { since: 0, vx: dx, vy: dy, wait: wait <= MOST ? wait : 0 }; if (i % 32 === 0 && wait <= MOST) { this.waits.push(wait); if (wait > 1) moved++; } }
    if (moved) this.idle = 0; this.now = { f, st: next, line };
  }
  // The next move of sprite i: [frames until then, across, down], or null when it stays where it is.
  sprite(i) {
    const { at, to, t } = this.plan, p = at[t].list[i], s = this.now.st[i]; let j = i; for (let k = t; k < to.length; k++) {
      const q = to[k][j]; if (q < 0) return s.wait > 1 && s.since < s.wait ? [s.wait - s.since, s.vx, s.vy] : null; /* it disappears: on its way until then */ j = q; const r = at[k + 1].list[j], dx = r.x - p.x, dy = r.y - p.y; if (!dx && !dy) continue;
      // another pose can hang at another place. Then the move before says more.
      if (r.tile !== p.tile && s.wait && len(dx - s.vx, dy - s.vy) > 8) return [k + 1 - t, s.vx, s.vy]; return [k + 1 - t, dx, dy]; } return null;
  }
  row(i) {
    const { at, t } = this.plan, o = i * 2, a = at[t], s = this.now.line[i], x = a.line[o], y = a.line[o + 1];
    for (let k = t + 1; k < at.length; k++) { const b = at[k].line; if (b[o] === x && b[o + 1] === y) continue; let dx = wrap(b[o] - x, a.W), dy = wrap(y - b[o + 1], a.H);
      // some games scroll over a few pixels only, and move the whole map along
      const near = (d, v) => { if (Math.abs(d - v) <= 4 || Math.abs(d) < 5) return d; for (const m of [8, 16]) { const e = v + wrap(d - v, m); if (Math.abs(e - v) <= 2) return e; } return d; }; dx = near(dx, s.vx); dy = near(dy, s.vy); return len(dx, dy) > FAR ? null : [k - t, dx, dy]; } return null;
  }
  // how much of a move is done by now
  part(since, left) { const all = since + left, beat = this.beat; if (all <= MOST) return since / all; return beat > 1 && left < beat ? (beat - left) / beat : 0; /* it starts to move */ }
  shift() {
    const { st, f } = this.now, spr = new Float32Array(SPR * 2), got = new Uint8Array(SPR); let any = false;
    for (let i = 0; i < st.length; i++) { const m = this.sprite(i); if (!m) continue; const k = this.part(st[i].since, m[0]); got[i] = 1; if (k) { spr[i * 2] = m[1] * k; spr[i * 2 + 1] = m[2] * k; any = true; } }
    this.join(f.list, spr, got); let line = null, key = null, m = null, k = 0; for (let y = 0; y < LINES; y++) for (let p = 0; p < 2; p++) { const i = y * 2 + p, s = this.now.line[i], q = i > 1 ? i - 2 : -1; if (q < 0 || !this.alike(i, q)) this.memo = this.memo || [], this.memo[p] = (m = this.row(i)) && [m[1] * (k = this.part(s.since, m[0])), m[2] * k]; const v = this.memo[p]; if (v && (v[0] || v[1])) { (line ??= new Float32Array(LINES * 4)).set(v, i * 2); any = true; } }
    return any ? { spr, line } : null;
  }
  // does this line scroll exactly like the one above it, now and ahead?
  alike(i, q) { const { at, t } = this.plan, a = this.now.line[i], b = this.now.line[q]; if (a.since !== b.since || a.vx !== b.vx || a.vy !== b.vy) return false; for (let k = t; k < at.length; k++) { const l = at[k].line; if (l[i * 2] - at[t].line[i * 2] !== l[q * 2] - at[t].line[q * 2] || l[i * 2 + 1] - at[t].line[i * 2 + 1] !== l[q * 2 + 1] - at[t].line[q * 2 + 1]) return false; } return true; }
  // Parts of one large thing stay together, also when one of them could not be followed.
  join(list, spr, got) {
    for (let i = 0; i < list.length;) { let e = i + 1; const near = (p, q) => p.pal === q.pal && p.x <= q.x + q.w * 8 && q.x <= p.x + p.w * 8 && p.y <= q.y + q.h * 8 && q.y <= p.y + p.h * 8; while (e < list.length && list.slice(i, e).some(p => near(p, list[e]))) e++;
      if (e - i > 1) { const n = new Map(); let best = null; for (let k = i; k < e; k++) if (got[k]) { const v = spr[k * 2] + ',' + spr[k * 2 + 1], c = (n.get(v)?.[0] || 0) + 1; n.set(v, [c, k]); if (!best || c > best[0]) best = [c, k]; } if (best && best[0] * 2 > e - i) for (let k = i; k < e; k++) if (!got[k]) { spr[k * 2] = spr[best[1] * 2]; spr[k * 2 + 1] = spr[best[1] * 2 + 1]; } } i = e; }
  }

  // Is it time to look ahead again?
  get due() {
    if (!this.on || !this.now) return false; if (!this.plan || this.plan.old) return this.idle < 6 || this.idle++ % 30 === 0; const { t, at } = this.plan; if (t + 2 >= at.length) return this.idle < 6 || this.idle++ % 30 === 0;
    // whatever is moving must have its next move in sight in the next frame too
    const lost = (s, m) => s.wait > 1 && s.since + 1 < s.wait && (!m || m[0] <= 1); return this.idle < 6 && (this.now.st.some((s, i) => lost(s, this.sprite(i))) && t > 0 || t > 0 && [32, 33, 224, 225, 416, 417].some(i => lost(this.now.line[i], this.row(i))));
  }
  // pads: what is pressed now. next: the coming ones, when they are known. poke(k): memory changes of a recording
  look(pads, next, poke) {
    const z = performance.now(), { core } = this, { f, st } = this.now, at = [f], to = [], [a, b] = pads; let s = st.slice(); core.mark(); core.silent(1); core.setCapture(1);
    for (let k = 0; k < AHEAD; k++) { poke?.(k); const p = next?.[k] || pads; core.frame(p[0], p[1], 0); this.buf = core.capture(this.buf); const g = read(new Capture(this.buf, core.layout)); if (!g.ok) break; const m = match(at[k].list, s, g.list), w = g.list.map(still); m.forEach((j, i) => { if (j < 0) return; const p = at[k].list[i], q = g.list[j]; w[j] = p.x === q.x && p.y === q.y ? s[i] : { since: 0, vx: q.x - p.x, vy: q.y - p.y, wait: 1 }; }); s = w; at.push(g); to.push(m); }
    core.recall(); this.plan = { t: 0, at, to, pad: a | b << 16, pads: next?.length ? next.map(([a, b]) => a | b << 16) : null }; this.idle++;
    const l = this.times; l.push(performance.now() - z); if (l.length > 40) l.shift(); return l.length === 40 && [...l].sort((a, b) => a - b)[20] > 14; // true: too much for this device
  }
}
