// Turns one captured frame plus a stack of packs into a list of things to draw in HD.
import { whenTrue, hexColor } from './pack.js';
import { bands, place, tileKey, keyOfHash } from './bands.js';

// A background from a pack, with the lookups needed to find the screen on it.
class SceneMap {
  constructor(pack, s, refs, cells) {
    this.pack = pack; this.s = s; this.refs = refs; this.cells = cells;
    this.ids = new Map(s.tiles.map((h, i) => [keyOfHash(h), i])); this.pos = new Map(); this.cols = new Map();
    s.map.forEach((t, n) => { if (t < 0) return; const R = Math.floor(n / s.w), C = n % s.w; push(this.pos, t, [R, C]); push(this.cols, t * 4096 + R, C); });
  }
  get(R, C) { return R < 0 || C < 0 || R >= this.s.h || C >= this.s.w ? -1 : this.s.map[R * this.s.w + C]; } // -1 unknown, -2 changes during the game
  id(q) { const t = this.ids.get(q.k); return t === undefined ? -1 : t * 4 + (q.k ? q.fl : 0); }
  at(id) { return this.pos.get(id); }
  row(R, id) { return this.cols.get(id * 4096 + R); }
}
const push = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

export class Matcher {
  constructor() { this.packs = []; this.live = []; this.reset(); }
  reset() { this.live = []; this.where = new Map(); }

  // packs: [{ json, exact, place(file, x, y, w, h) -> atlas placement }] in order of priority
  setPacks(packs) {
    this.reset();
    this.packs = packs; this.pieces = new Map(); this.scenes = []; this.tiles = new Map(); this.refs = [];
    const ref = colors => { const c = colors.map(hexColor); this.refs.push(c); return this.refs.length - 1; };
    packs.forEach((p, rank) => {
      for (const o of p.json.objects || []) o.frames.forEach((f, index) => {
        const F = { pack: p, rank, obj: o, uid: rank + '/' + o.id, index, frame: f, ref: ref(f.colors), hd: f.hd.map(h => p.place(...h)) };
        if (F.hd.some(h => !h)) return;
        F.pieces = f.pieces.map(([h, w, hh, x, y, fl]) => ({ h, w: w * 8, hh: hh * 8, x, y, fl }));
        F.pieces.forEach((q, i) => { if (!this.pieces.has(q.h)) this.pieces.set(q.h, []); this.pieces.get(q.h).push([F, i]); });
      });
      for (const s of p.json.scenes || []) this.scenes.push(new SceneMap(p, s, s.colors.map(ref), p.scene(s.image)));
      if (p.json.tiles) {
        const t = p.json.tiles, refs = t.colors.map(ref), sz = 8 * p.json.scale;
        for (const [h, x, y, c] of t.list) { const k = keyOfHash(h); if (this.tiles.has(k)) continue; const a = p.place(t.image, x, y, sz, sz); if (a) this.tiles.set(k, { a, ref: refs[c] }); }
      }
    });
    for (const l of this.pieces.values()) l.sort((a, b) => a[0].rank - b[0].rank || b[0].pieces.length - a[0].pieces.length);
  }
  get empty() { return !this.packs.length; }

  frame(c, ram) {
    this.ram = ram;
    return { objects: this.objects(c), planes: this.planes(c), tiles: this.tileTable(c) };
  }

  /* objects ------------------------------------------------------------- */
  objects(c) {
    const spr = c.sprites(), by = new Map(), used = new Set(), out = [];
    if (!this.pieces?.size) { this.live = []; return out; }
    for (const s of spr) {
      if (s.x === -128) continue;
      const h = c.spriteHash(s); if (!h) continue;
      s.fl = s.hf | (s.vf << 1);
      if (!by.has(h)) by.set(h, []); by.get(h).push(s);
    }
    const offscreen = (x, y, w, h) => x + w <= 0 || x >= c.w || y + h <= 0 || y >= c.h;
    for (const s of spr) {
      if (used.has(s) || !s.hash) continue;
      const cands = this.pieces.get(s.hash); if (!cands) continue;
      let best = null;
      for (const [F, pi] of cands) {
        if (best && (F.rank !== best.F.rank || F.pieces.length < best.F.pieces.length)) break;
        if (!whenTrue(F.obj.when, this.ram, F.pack.exact)) continue;
        const p = F.pieces[pi]; if (p.w !== s.w * 8 || p.hh !== s.h * 8) continue;
        const fl = p.fl ^ s.fl, [W, H] = F.frame.size;
        const px = q => fl & 1 ? W - q.x - q.w : q.x, py = q => fl & 2 ? H - q.y - q.hh : q.y;
        const ox = s.x - px(p), oy = s.y - py(p), got = [s];
        let ok = true;
        for (let i = 0; i < F.pieces.length && ok; i++) {
          if (i === pi) continue;
          const q = F.pieces[i], x = ox + px(q), y = oy + py(q);
          const m = by.get(q.h)?.find(t => !used.has(t) && !got.includes(t) && t.x === x && t.y === y && t.fl === (q.fl ^ fl));
          if (m) got.push(m); else if (!offscreen(x, y, q.w, q.hh)) ok = false;
        }
        if (!ok) continue;
        const dist = paletteDistance(this.refs[F.ref], c, s);
        if (!best || dist < best.dist) best = { F, fl, ox, oy, got, dist };
      }
      if (!best) continue;
      best.got.forEach(t => used.add(t));
      const front = best.got.reduce((a, b) => a.order < b.order ? a : b);
      out.push({ F: best.F, fl: best.fl, x: best.ox, y: best.oy, order: front.order, prio: front.prio, pal: s.pal, orders: best.got.map(t => t.order) });
    }
    this.track(out, c.frame);
    return out;
  }

  // Follows each object from frame to frame so that extra frames play from the right moment.
  track(list, now) {
    const old = this.live;
    for (const o of list) {
      let m = null, d = 48;
      for (const p of old) if (!p.taken && p.F.uid === o.F.uid) { const e = Math.hypot(p.x - o.x, p.y - o.y); if (e < d) { d = e; m = p; } }
      if (m) m.taken = true;
      o.since = m && m.F === o.F && now >= m.since && now - m.seen < 4 ? m.since : now;
      o.seen = now;
      const f = o.F.frame, n = o.F.hd.length, step = Math.floor((now - o.since) * n / (f.ticks || n));
      o.pic = f.loop ? step % n : Math.min(n - 1, step);
    }
    this.live = list.map(o => ({ ...o, taken: false }));
  }

  /* planes -------------------------------------------------------------- */
planes(c) {
    const out = [null, null, null];
    if (!this.scenes?.length) return out;
    for (let p = 0; p < 3; p++) {
      const plane = 'ABW'[p]; if (!this.scenes.some(S => S.s.plane === plane)) continue;
      const list = bands(c, p); if (!list.length || list.solid < 12) { this.where.delete(p); continue; }
      const prev = this.where.get(p); let best = null;
      if (prev && whenTrue(prev.S.s.when, this.ram, prev.S.pack.exact)) { const f = place(list, prev.S, prev.f); if (f && f.score >= 0.6 && f.known > 20) best = { S: prev.S, f }; }
      // look again when nothing fits, and now and then when the fit is imperfect: rooms can look alike
      if (!best || (best.f.score < 0.96 && c.frame % 6 === 0)) for (const S of this.scenes) {
        if (S.s.plane !== plane || !whenTrue(S.s.when, this.ram, S.pack.exact)) continue;
        const f = place(list, S, null); if (f && f.hit > list.solid * 0.3 && f.score >= 0.5 && f.hit > (best ? best.f.hit * 1.03 : 0)) best = { S, f };
      }
      if (!best) { this.where.delete(p); continue; }
      this.where.set(p, best);
      const { S, f } = best, cells = [];
      for (const { b, R, dc } of f.bands) for (const q of b.row) { const C = q.i + dc, t = S.get(R, C); if (t === -2 && q.k) cells.push(q.cell, C, R, q.pal, 1); else if (t >= 0 && t === S.id(q)) cells.push(q.cell, C, R, q.pal, 0); }
      out[p] = { S, list: cells };
    }
    return out;
  }

  /* single tiles -------------------------------------------------------- */
  tileTable(c) {
    const out = []; if (!this.tiles?.size) return out;
    for (let s = 0; s < c.nsnap; s++) for (let t = 0; t < 0x800; t++) {
      const o = (s * 0x800 + t) * 2, a = c.hash[o]; if (!a) continue;
      const e = this.tiles.get(tileKey(a, c.hash[o + 1])); if (e) out.push([s, t, e]);
    }
    return out;
  }
}

function paletteDistance(ref, c, s) {
  const y = Math.max(0, Math.min(c.h - 1, s.y + s.h * 4)), o = (c.lines[y * 16 + 2] * 64 + s.pal * 16) * 4; let d = 0;
  for (let i = 1; i < 16; i++) if (ref[i]) for (let k = 0; k < 3; k++) d += Math.abs(ref[i][k] - c.cram[o + i * 4 + 2 - k]);
  return d;
}

// How the game has changed a palette since the art was made (fades, flashes, tints),
// as a gain and an offset for red, green and blue.
export function tint(ref, cram, o, out, at) {
  for (let k = 0; k < 3; k++) {
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, same = true;
    for (let i = 1; i < 16; i++) if (ref[i]) {
      const x = ref[i][k], y = cram[o + i * 4 + 2 - k]; n++; sx += x; sy += y; sxx += x * x; sxy += x * y; if (x !== y) same = false;
    }
    let g = 1, b = 0;
    if (!same && n) {
      const v = n * sxx - sx * sx;
      if (v > 1) { g = Math.min(4, Math.max(0, (n * sxy - sx * sy) / v)); b = (sy - g * sx) / n; }
      else if (sx > 0) g = Math.min(4, sy / sx); else b = sy / n;
    }
    out[at + k] = g; out[at + 4 + k] = b / 255;
  }
}
