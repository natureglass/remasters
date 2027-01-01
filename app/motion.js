// Smooth motion. Many games move things every second or third frame only, so they jump. The emulator plays a few frames
// ahead, sees where everything goes next, and comes back. Until a thing gets there, it is drawn on its way.
import { Capture, LINES } from './capture.js';

const AHEAD = [6, 4, 3], MOST = 8, FAR = 32, SPR = 80; // frames to look ahead (fewer on slow devices), the longest wait between two moves, the largest move, sprites
const wrap = (v, n) => { v %= n; return v > n / 2 ? v - n : v <= -n / 2 ? v + n : v; }, len = Math.hypot;

// Some games scroll over a few pixels only, and then put the whole map one block further: 15 back means 1 on. d: the move
// as it looks, v: the one before it
const real = (d, v) => { if (Math.abs(d - v) <= 4 || Math.abs(d) < 5) return d; for (const m of [8, 16]) { const e = v + wrap(d - v, m); if (Math.abs(e - v) <= 2) return e; } return d; };

// Where everything is in a frame.
function read(c) {
  const list = c.usable && c.nsnap ? c.sprites() : [], line = new Int16Array(LINES * 4), W = c.cols * 8 || 512, H = c.rows * 8 || 256, columns = (c.lines[15] & 0x8000) !== 0;
  for (let y = 0; y < c.h; y++) { const o = y * 16, a = c.lines[o + 13], b = c.lines[o + 14], v = c.lines[o + 15]; line[y * 4] = a & 1023; line[y * 4 + 1] = columns ? 0 : a >> 10 | (v & 31) << 6; line[y * 4 + 2] = b & 1023; line[y * 4 + 3] = columns ? 0 : b >> 10 | (v >> 5 & 31) << 6; }
  return { list: list.map(s => ({ x: s.x, y: s.y, w: s.w, h: s.h, tile: s.tile, pal: s.pal })), line, W, H, ok: c.usable };
}
const same = (a, b) => { if (a.list.length !== b.list.length) return false; for (let i = 0; i < a.list.length; i++) { const p = a.list[i], q = b.list[i]; if (p.x !== q.x || p.y !== q.y || p.tile !== q.tile) return false; } for (let i = 0; i < a.line.length; i++) if (a.line[i] !== b.line[i]) return false; return true; };

// Which sprite is which in the next frame. st: how each one moved so far, n: frames in between
//
// Near isn't enough: the balls of a worm look the same, and each may land where the next one just was. But games draw
// their things in the same order every time, things go on the way they went, and they don't come and go in the middle of
// the screen. So the two lists are lined up as a whole. Games that shuffle their sprites get the nearest ones instead.
const GONE = 32, size = v => v < 4 ? v : 3 + v / 4, far = v => v < 12 ? size(v) : v * 3 - 30, mid = (q, p) => [q.x - p.x + (q.w - p.w) * 4, q.y - p.y + (q.h - p.h) * 4];
const other = (p, q) => p.w !== q.w || p.h !== q.h;
export function match(a, st, b, n = 1, W = 320, H = 224) {
  const to = new Int16Array(a.length).fill(-1); if (a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y && p.tile === b[i].tile && p.w === b[i].w && p.h === b[i].h)) return to.map((_, i) => i);
  const seen = l => l.map((_, i) => i).filter(i => l[i].x > -128 && l[i].y > -128), A = seen(a), B = seen(b), w = B.length + 1, cost = new Float32Array(A.length * w), edge = p => p.x < 8 || p.y < 8 || p.x + p.w * 8 > W - 8 || p.y + p.h * 8 > H - 8, gone = p => edge(p) ? GONE / 2 : GONE;
  A.forEach((i, y) => { const p = a[i], s = st[i], known = s.vx || s.vy, due = s.wait && s.since + n >= s.wait; B.forEach((j, x) => {
    const q = b[j], [dx, dy] = mid(q, p); if (Math.abs(dx) > FAR || Math.abs(dy) > FAR) { cost[y * w + x] = Infinity; return; } const d = size(len(dx, dy)), off = len(dx - s.vx, dy - s.vy), e = known ? size(off) : Infinity;
    cost[y * w + x] = (due && s.same ? far(off) : Math.min(due ? d + 4 : d, due || !s.wait ? e : e + 4)) + (q.tile === p.tile ? 0 : 1) + (q.pal === p.pal ? 0 : 3) + (q.w === p.w && q.h === p.h ? 0 : 5); }); });
  // in the same order
  const h = A.length + 1, sum = new Float32Array(h * w), from = new Uint8Array(h * w); for (let y = 1; y < h; y++) { sum[y * w] = sum[(y - 1) * w] + gone(a[A[y - 1]]); from[y * w] = 1; } for (let x = 1; x < w; x++) { sum[x] = sum[x - 1] + gone(b[B[x - 1]]); from[x] = 2; }
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) { let v = sum[(y - 1) * w + x - 1] + cost[(y - 1) * w + x - 1], f = 0; const u = sum[(y - 1) * w + x] + gone(a[A[y - 1]]), l = sum[y * w + x - 1] + gone(b[B[x - 1]]); if (u < v) { v = u; f = 1; } if (l < v) { v = l; f = 2; } sum[y * w + x] = v; from[y * w + x] = f; }
  const best = sum[h * w - 1]; if (best > GONE * 2) {
    // the nearest ones
    const pairs = [], near = new Int16Array(A.length).fill(-1), used = new Uint8Array(B.length); let all = 0; for (let y = 0; y < A.length; y++) for (let x = 0; x < B.length; x++) { const c = cost[y * w + x]; if (c < GONE) pairs.push([c, y, x]); } pairs.sort((p, q) => p[0] - q[0]);
    for (const [c, y, x] of pairs) if (near[y] < 0 && !used[x]) { near[y] = x; used[x] = 1; all += c; } near.forEach((x, y) => { if (x < 0) all += gone(a[A[y]]); }); used.forEach((u, x) => { if (!u) all += gone(b[B[x]]); });
    if (all < best / 2) { near.forEach((x, y) => { if (x >= 0) to[A[y]] = B[x]; }); return to; }
  }
  for (let y = h - 1, x = w - 1; y || x;) { const f = from[y * w + x]; if (f === 1) y--; else if (f === 2) x--; else { y--; x--; to[A[y]] = B[x]; } } return to;
}
const still = () => ({ since: MOST, vx: 0, vy: 0, wait: 0 }); // since: frames since it moved; v: that move; wait: how long it stood still before

// How everything moved, one step later. each: told about every move
function carry(a, st, b, to, n, each) {
  const next = b.map(() => ({ ...still(), since: 0 })); to.forEach((j, i) => { if (j < 0) return; const s = st[i], [dx, dy] = mid(b[j], a[i]); if (!dx && !dy) { next[j] = { ...s, since: s.since + n }; return; } const wait = s.since + n, near = (s.vx || s.vy) && len(dx - s.vx, dy - s.vy);
    // another size says little about the way it goes. same: how many times in a row it moved like this
    next[j] = { since: 0, ...(near && near <= 5 && other(a[i], b[j]) ? { vx: s.vx, vy: s.vy } : { vx: dx, vy: dy }), wait: wait <= MOST ? wait : 0, same: near !== 0 && !(near <= 3) ? 0 : s.vx || s.vy ? (s.same || 0) + 1 : 0 }; each?.(wait); }); return next;
}

export class Motion {
  constructor(core) { this.core = core; this.buf = null; this.on = true; this.times = []; this.ahead = 0; this.reset(); }
  reset() { this.now = null; this.plan = null; this.idle = 0; this.waits = []; }
  // how long things wait between two moves in this game, most of the time
  get beat() { const n = []; let best = 0; for (const w of this.waits) { n[w] = (n[w] || 0) + 1; if (n[w] > (n[best] || 0)) best = w; } return best; }

  // One frame, or some, went by. Gives how far to draw everything from its place, or null.
  // pads: what was pressed. Something else than expected means another future.
  step(buf, n, pads) {
    if (!this.on) return null; const f = read(new Capture(buf, this.core.layout)), was = this.now, P = this.plan; if (!f.ok) { this.reset(); return null; }
    if (P && P.t + n < P.at.length && same(P.at[P.t + n], f)) { for (let k = 0; k < n; k++) { this.go(P.at[P.t + 1], P.to[P.t], 1); P.t++; } } else { this.plan = null; if (was) this.go(f, match(was.f.list, was.st, f.list, n), n); else this.now = { f, st: f.list.map(still), line: Array.from({ length: LINES * 2 }, still) }; }
    if (this.plan && (this.plan.pads?.[this.plan.t - 1] ?? this.plan.pad) !== pads) this.plan.old = true;
    return this.plan ? this.shift() : null;
  }
  go(f, to, n) {
    const { f: a, st, line } = this.now; let moved = 0; const next = carry(a.list, st, f.list, to, n, wait => { if (wait <= MOST) { this.waits.push(wait); if (wait > 1) moved++; } });
    if (this.waits.length > 160) this.waits.splice(0, this.waits.length - 160);
    for (let i = 0; i < line.length; i++) { const s = line[i], o = i * 2, dx = wrap(f.line[o] - a.line[o], f.W), dy = wrap(a.line[o + 1] - f.line[o + 1], f.H); if (!dx && !dy) { s.since += n; continue; } const wait = s.since + n; line[i] = { since: 0, vx: real(dx, s.vx), vy: real(dy, s.vy), wait: wait <= MOST ? wait : 0 }; if (i % 32 === 0 && wait <= MOST) { this.waits.push(wait); if (wait > 1) moved++; } }
    if (moved) this.idle = 0; this.now = { f, st: next, line };
  }
  // The next move of sprite i: [frames until then, across, down], or null when it stays where it is.
  sprite(i) {
    const { at, to, t } = this.plan, p = at[t].list[i], s = this.now.st[i]; let j = i; for (let k = t; k < to.length; k++) {
      const q = to[k][j]; if (q < 0) return s.wait > 1 && s.since < s.wait ? [s.wait - s.since, s.vx, s.vy] : null; /* it disappears: on its way until then */ j = q; const r = at[k + 1].list[j], [dx, dy] = mid(r, p); if (!dx && !dy) continue;
      // another pose can hang at another place. When the thing goes on as before after that, this was only the pose.
      if ((s.vx || s.vy) && (other(r, p) || r.tile !== p.tile && len(dx - s.vx, dy - s.vy) > 5)) { let goes = true; for (let l = k + 1, i = j; l < to.length; l++) { const n = to[l][i]; if (n < 0) break; const [x, y] = mid(at[l + 1].list[n], at[l].list[i]); i = n; if (x || y) { goes = len(x - s.vx, y - s.vy) <= 5; break; } } if (goes) return [k + 1 - t, s.vx, s.vy]; }
      return [k + 1 - t, dx, dy]; } return null;
  }
  row(i) {
    const { at, t } = this.plan, o = i * 2, a = at[t], s = this.now.line[i], x = a.line[o], y = a.line[o + 1];
    for (let k = t + 1; k < at.length; k++) { const b = at[k].line; if (b[o] === x && b[o + 1] === y) continue; let dx = wrap(b[o] - x, a.W), dy = wrap(y - b[o + 1], a.H); dx = real(dx, s.vx); dy = real(dy, s.vy); return len(dx, dy) > FAR ? null : [k - t, dx, dy]; } const n = s.wait - s.since; return s.wait > 1 && n >= at.length - t ? [n, s.vx, s.vy, true] : null; /* its next move is due later than was looked: a guess, that it goes on as before */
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
    const near = (p, q) => p.pal === q.pal && p.x <= q.x + q.w * 8 && q.x <= p.x + p.w * 8 && p.y <= q.y + q.h * 8 && q.y <= p.y + p.h * 8, area = k => list[k].w * list[k].h, go = (k, l) => { spr[k * 2] = spr[l * 2]; spr[k * 2 + 1] = spr[l * 2 + 1]; };
    for (let i = 0; i < list.length;) { let e = i + 1; while (e < list.length && list.slice(i, e).some(p => near(p, list[e]))) e++;
      if (e - i > 1) { const n = new Map(); let best = null, all = 0; for (let k = i; k < e; k++) { all += area(k); if (got[k]) { const v = spr[k * 2] + ',' + spr[k * 2 + 1], c = (n.get(v)?.[0] || 0) + area(k); n.set(v, [c, k]); if (!best || c > best[0]) best = [c, k]; } } if (best && best[0] * 2 > all) for (let k = i; k < e; k++) if (!got[k]) go(k, best[1]); } i = e; }
    // A small part that rides on a much larger one, like the flames of a ship, goes exactly along: its flickering is
    // animation, not a way to go.
    for (let k = 0; k < list.length; k++) for (let l = Math.max(0, k - 6); l < Math.min(list.length, k + 7); l++) if (area(k) * 8 <= area(l) && near(list[k], list[l]) && this.rides(k, l)) { go(k, l); break; }
  }
  // does it stay at about the same place on the other one, as far as can be seen?
  rides(i, j) { const { at, to, t } = this.plan, p = at[t].list[i], q = at[t].list[j]; for (let k = t; k < to.length; k++) { i = to[k][i]; j = to[k][j]; if (i < 0 || j < 0) return k > t; const u = at[k + 1].list[i], v = at[k + 1].list[j]; if (len(u.x - p.x - v.x + q.x, u.y - p.y - v.y + q.y) > 7) return false; } return true; }

  // Is it time to look ahead again?
  get due() {
    if (!this.on || !this.now) return false; if (!this.plan || this.plan.old) return this.idle < 6 || this.idle++ % 30 === 0; const { t, at } = this.plan; if (t + 2 >= at.length) return this.idle < 6 || this.idle++ % 30 === 0;
    // whatever is moving must have its next move in sight in the next frame too
    const lost = (s, m) => s.wait > 1 && s.since + 1 < s.wait && (!m || m[0] <= 1 || m[3] && m[0] <= AHEAD[this.ahead]); /* looking now is better than a guess */ return this.idle < 6 && (this.now.st.some((s, i) => lost(s, this.sprite(i))) && t > 0 || t > 0 && [32, 33, 224, 225, 416, 417].some(i => lost(this.now.line[i], this.row(i))));
  }
  // pads: what is pressed now. next: the coming ones, when they are known. poke(k): memory changes of a recording
  look(pads, next, poke) {
    const z = performance.now(), { core } = this, { f, st } = this.now, at = [f], to = [], [a, b] = pads; let s = st.slice(); core.mark(); core.silent(1); core.setCapture(1);
    for (let k = 0; k < AHEAD[this.ahead]; k++) { poke?.(k); const p = next?.[k] || pads; core.frame(p[0], p[1], 0); this.buf = core.capture(this.buf); const g = read(new Capture(this.buf, core.layout)); if (!g.ok) break; const m = match(at[k].list, s, g.list); s = carry(at[k].list, s, g.list, m, 1); at.push(g); to.push(m); }
    core.recall(); this.plan = { t: 0, at, to, pad: a | b << 16, pads: next?.length ? next.map(([a, b]) => a | b << 16) : null }; this.idle++;
    // Slow devices look less far ahead. That takes less time at once, and most things move every second or third frame.
    const l = this.times; l.push(performance.now() - z); if (l.length < 40) return false; const mid = l.sort((a, b) => a - b)[20]; this.times = []; if (mid < 10) return false;
    if (this.ahead < AHEAD.length - 1) { this.ahead++; return false; } return mid > 14; // true: too much for this device
  }
}
