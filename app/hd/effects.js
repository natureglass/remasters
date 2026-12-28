// Particles that go with the sprites of a game: explosions, trails and glows.
// Everything follows from the frame counter of the game, so effects pause, slow down and speed up along with it.

const RISE = x => 1 - (1 - x) * (1 - x) * (1 - x), clamp = x => Math.max(0, Math.min(1, x));
const rnd = (seed, i) => { let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(i + 1, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
// shapes that the shader in compositor.js can draw
export const GLOW = 0, FIRE = 1, SMOKE = 2, SPARK = 3, RING = 4, FLASH = 5;
export const KINDS = {
  explosion: { on: 'appear', time: 44, colors: ['fff6cf', 'ff9126', '6d1d0b'] },
  trail: { on: 'always', time: 22, colors: ['ffe9a8', 'ff7a1c', '5a2a1c'] },
  glow: { on: 'always', time: 8, colors: ['ffffff', '8fc8ff', '1f4bd8'] },
};
const GRACE = 4; // sprites flicker: only after this many frames without it, a sprite is really gone

export class Effects {
  constructor() { this.budget = 700; this.reset(); }
  reset() { this.tracks = []; this.live = []; this.loose = []; this.last = null; }

  // objects: what the matcher found in this frame. Gives a list of things to draw.
  frame(now, objects, w = 320, h = 240) {
    this.w = w; this.h = h;
    if (this.last === null || now < this.last || now - this.last > 30) this.reset();
    const dt = this.last === null ? 1 : now - this.last; this.last = now;
    if (dt > 0) this.follow(now, objects); const out = [];
    this.live = this.live.filter(e => now - e.at < e.time); this.loose = this.loose.filter(q => now - q.at < q.time);
    // the newest come first when there are more than the device can take
    for (let i = this.live.length - 1; i >= 0 && out.length < this.budget; i--) this.explosion(this.live[i], now, out);
    for (let i = this.loose.length - 1; i >= 0 && out.length < this.budget; i--) this.particle(this.loose[i], now, out);
    for (const t of this.tracks) if (now === t.seen) for (const f of t.fx) if (f.effect === 'glow' && out.length < this.budget) this.glow(t, f, now, out);
    return out;
  }
  follow(now, objects) {
    const old = this.tracks, next = [];
    for (const o of objects) {
      const { fx } = o.F; if (!fx) continue; const uid = o.F.rank + '/' + fx.map(f => f.group).join(); const [W, H] = o.F.frame.size, x = o.x + W / 2, y = o.y + H / 2; let t = null, d = 40;
      for (const q of old) if (!q.taken && q.uid === uid) { const n = now - q.seen, e = Math.hypot(q.x + q.vx * n - x, q.y + q.vy * n - y); if (e < d) { d = e; t = q; } }
      if (!t) { t = { uid, fx, x, y, vx: 0, vy: 0, born: now, seen: now, seed: this.count = (this.count || 0) + 1, fresh: true }; }
      else { const n = Math.max(1, now - t.seen); t.px = t.x; t.py = t.y; t.vx += ((x - t.x) / n - t.vx) * 0.5; t.vy += ((y - t.y) / n - t.vy) * 0.5; t.fresh = false; }
      Object.assign(t, { F: o.F, x, y, w: W, h: H, fl: o.fl, order: o.order, prio: o.prio, was: t.seen, seen: now, taken: true }); next.push(t);
      for (const f of fx) { if (t.fresh && f.on === 'appear') this.start(f, t, now); if (f.effect === 'trail') this.shed(f, t, now); }
    }
    for (const t of old) { if (t.taken) continue; if (now - t.seen <= GRACE) next.push(t); else for (const f of t.fx) if (f.on === 'gone' && t.x > 0 && t.y > 0 && t.x < this.w && t.y < this.h) this.start(f, t, now); } // not when it only left the screen
    for (const t of next) t.taken = false; this.tracks = next;
  }
  // New settings for effects that are on the screen. all: every effect of the first pack, in the same order as before.
  retune(all) {
    for (const t of this.tracks) t.fx = t.F.fx || []; for (const q of this.loose) if (!q.rank && all[q.group]) q.c = all[q.group].rgb;
    for (const e of this.live) if (!e.track.F.rank && all[e.f.group]) { e.f = all[e.f.group]; e.time = e.f.time; e.r = e.f.most * 0.5 * e.f.size; }
  }
  start(f, t, now) { if (f.effect === 'explosion') this.live.push({ f, at: now, time: f.time, track: t, x: t.x, y: t.y, r: f.most * 0.5 * f.size, order: t.order, prio: t.prio, seed: t.seed * 7919 }); }

  explosion(e, now, out) {
    const a = now - e.at, T = e.time, u = a / T, R = e.r, { seed } = e, t = e.track, c = e.f.rgb, many = R < 14 ? 0.6 : 1; if (t.seen === now) { e.x = t.x; e.y = t.y; e.order = t.order; e.prio = t.prio; }
    const put = (shape, x, y, w, h, age, k, turn = 0, i = 0, back = 0) => out.push({ shape, x: e.x + x, y: e.y + y, w, h, age, k, turn, c, seed: (seed + i * 131) & 0xffff, order: e.order, prio: e.prio, back });
    // from back to front: smoke, light, ring, fire, sparks
    for (let i = 0; i < 5 * many; i++) { const b = (u - 0.16 - rnd(seed, i) * 0.12) / 0.72; if (b <= 0 || b >= 1) continue; const g = rnd(seed, i + 20) * 6.283, d = R * (0.35 + 0.55 * rnd(seed, i + 40)) * (0.5 + 0.7 * RISE(b)), s = R * (1 + 1.2 * RISE(b)); put(SMOKE, Math.cos(g) * d, Math.sin(g) * d - R * 0.25 * b, s, s, b, 0.75, 0, i); }
    if (u < 0.7) { const s = R * (3.4 + 1.6 * RISE(u)); put(GLOW, 0, 0, s, s, u, 0.6 * (1 - u / 0.7) ** 1.5); }
    if (a < 17 && R > 9) { const s = R * (0.9 + 3.3 * RISE(a / 17)); put(RING, 0, 0, s, s, a / 17, 0.75 * (1 - a / 17)); }
    for (let i = 0; i < 9 * many; i++) { const b = (u - rnd(seed, i + 60) * 0.16 * (i > 1)) / (0.62 + 0.2 * rnd(seed, i + 61)); if (b < 0 || b >= 1) continue; const g = i * 2.4 + rnd(seed, i + 80), d = i ? R * (0.2 + 0.62 * rnd(seed, i + 100)) * (0.35 + 0.75 * RISE(b)) : 0, s = R * (i ? 0.75 + 0.55 * rnd(seed, i + 120) : 1.35) * (0.55 + 0.75 * RISE(clamp(b * 1.6))); put(FIRE, Math.cos(g) * d, Math.sin(g) * d, s, s, b, 1, g, i + 9); }
    if (a < 5) { const s = R * 3.6; put(FLASH, 0, 0, s, s, a / 5, 1 - a / 5); }
    for (let i = 0; i < 20 * many; i++) { const life = 10 + 24 * rnd(seed, i + 200); if (a >= life) continue; const g = rnd(seed, i + 220) * 6.283, v = R * (0.07 + 0.17 * rnd(seed, i + 240)), k = 0.9, d = R * 0.3 + v * (1 - k ** a) / (1 - k), w = Math.max(1.6, v * k ** a * 2.4); put(SPARK, Math.cos(g) * d, Math.sin(g) * d + 0.006 * a * a, w + 2, 1.5 + R * 0.02, a / life, 1, g, i); }
  }
  // A trail is shed along the way, also when frames were skipped. It goes against the direction of flight, or always to
  // the same side (angle: 0 up, 90 right, 180 down) for an engine.
  shed(f, t, now) {
    const n = Math.max(1, Math.min(4, now - t.was)), m = Math.min(t.w, t.h) * f.size, v = Math.hypot(t.vx, t.vy), far = v > 0.4, set = f.angle !== undefined, g = (f.angle || 0) * Math.PI / 180, dx = set ? Math.sin(g) : far ? -t.vx / v : 0, dy = set ? -Math.cos(g) : far ? -t.vy / v : 1, tail = Math.abs(dx) * t.w * 0.42 + Math.abs(dy) * t.h * 0.42;
    const many = t.fresh ? 2 : Math.max(n * 2, Math.min(12, Math.ceil(Math.hypot(t.x - t.px, t.y - t.py) / Math.max(1.5, m * 0.22)))); // close enough together to be one stream
    for (let i = 0; i < many; i++) {
      const id = t.seed * 7919 + now * 16 + i, back = t.fresh ? 0 : i / many, x = t.x - (t.fresh ? 0 : t.x - t.px) * back + dx * tail + (rnd(id, 1) - 0.5) * m * 0.3, y = t.y - (t.fresh ? 0 : t.y - t.py) * back + dy * tail + (rnd(id, 2) - 0.5) * m * 0.3, s = 0.4 + 0.5 * rnd(id, 3);
      this.loose.push({ rank: t.F.rank, group: f.group, shape: FIRE, at: now - back * n, time: f.time * (0.4 + 0.35 * rnd(id, 4)), x, y, vx: dx * s + t.vx * 0.12, vy: dy * s + t.vy * 0.12, a: m * 0.95, b: m * 0.6, k: 1, c: f.rgb, seed: id & 0xffff, order: t.order, prio: t.prio });
      if (i % 2 === 0 && f.smoke !== false) this.loose.push({ rank: t.F.rank, group: f.group, shape: SMOKE, at: now - back * n, time: f.time * (0.8 + 0.5 * rnd(id, 5)), x: x + dx * m * 0.6, y: y + dy * m * 0.6, vx: dx * s * 0.7 + (rnd(id, 6) - 0.5) * 0.3, vy: dy * s * 0.7, a: m * 0.6, b: m * 1.9, k: 0.36, c: f.rgb, seed: id & 0xffff, order: t.order, prio: t.prio });
    }
    if (this.loose.length > 500) this.loose.splice(0, this.loose.length - 500);
  }
  particle(q, now, out) { const a = now - q.at, u = a / q.time, d = (1 - 0.93 ** a) / 0.07, s = q.a + (q.b - q.a) * RISE(u); out.push({ shape: q.shape, x: q.x + q.vx * d, y: q.y + q.vy * d, w: s, h: s, age: 0.12 + 0.88 * u, k: q.k, turn: q.seed, c: q.c, seed: q.seed, order: q.order, prio: q.prio, back: 1 }); }
  glow(t, f, now, out) { const p = 0.86 + 0.14 * Math.sin((now + t.seed * 13) * 6.283 / f.time), k = (f.strength ?? 0.7) * p, s = f.size * 1.5; out.push({ shape: GLOW, x: t.x, y: t.y, w: t.w * s + 10, h: t.h * s + 10, age: 0, k, turn: 0, c: f.rgb, seed: 0, order: t.order, prio: t.prio, back: 1 }); }
}

// Which frames an effect belongs to. "hero" is all of an object, "hero 1-4" its first four frames, "hero 3" one of them.
export function partOf(text) { const m = /^(\S+)(?: (\d+)(?:-(\d+))?)?$/.exec(text || ''); return m && { id: m[1], from: +(m[2] || 1), to: +(m[3] || m[2] || 1e9) }; }
// The effects of a pack, filled in. Gives for a frame of an object which ones it has. Several objects in one effect
// are one thing to it: a flash that turns into a fireball is a single explosion.
export function bindEffects(json) {
  const by = new Map(), all = []; (json.effects || []).forEach((f, n) => {
    const d = KINDS[f.effect]; if (!d) return; const parts = [].concat(f.object).map(partOf).filter(Boolean), of = id => (json.objects || []).find(o => o.id === id), full = { ...d, size: 1, ...f, rgb: (f.colors || d.colors).map(c => parseInt(c, 16)), group: n, most: 0 }; all[n] = full;
    for (const q of parts) of(q.id)?.frames.forEach((e, i) => { if (i + 1 < q.from || i + 1 > q.to) return; full.most = Math.max(full.most, ...e.size); const k = q.id + '/' + i; if (!by.has(k)) by.set(k, []); by.get(k).push(full); });
  });
  return Object.assign((id, i) => by.get(id + '/' + i) || null, { all });
}
