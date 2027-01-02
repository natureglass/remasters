// Turns one captured frame plus a stack of packs into a list of things to draw in HD.
import { whenTrue, hexColor } from './pack.js';
import { Effects, bindEffects } from './effects.js';
import { bands, place, tileKey, keyOfHash, fewDots } from './bands.js';

// A background from a pack, with the lookups needed to find the screen on it.
class SceneMap {
  constructor(pack, s, refs, cells) {
    this.pack = pack; this.s = s; this.refs = refs; this.cells = cells;
    this.ids = new Map(s.tiles.map((h, i) => [keyOfHash(h), i])); this.pos = new Map(); this.cols = new Map();
    s.map.forEach((t, n) => { if (t < 0) return; const R = Math.floor(n / s.w), C = n % s.w; push(this.pos, t, [R, C]); push(this.cols, t * 4096 + R, C); });
  }
  get(R, C) { return R < 0 || C < 0 || R >= this.s.h || C >= this.s.w ? -1 : this.s.map[R * this.s.w + C]; } // -1 unknown, -2 changes during the game
  outside(R, C) { return R < 0 || C < 0 || R >= this.s.h || C >= this.s.w; }
  id(q) { const t = this.ids.get(q.k); return t === undefined ? -1 : t * 4 + (q.k ? q.fl : 0); }
  at(id) { return this.pos.get(id); }
  row(R, id) { return this.cols.get(id * 4096 + R); }
}
const push = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

const FIND = 0.98, KEEP = 0.95; // share of tiles that must agree to recognise a room, and to stay in it

export class Matcher {
  constructor() { this.packs = []; this.live = []; this.effects = new Effects(); this.reset(); }
  reset() { this.effects.reset(); this.live = []; this.where = new Map(); this.tried = []; this.wrong = []; }

  // packs: [{ json, exact, place(file, x, y, w, h) -> atlas placement }] in order of priority
  setPacks(packs) {
    this.reset();
    this.packs = packs; this.pieces = new Map(); this.scenes = []; this.tiles = new Map(); this.refs = [];
    const ref = colors => { const c = colors.map(hexColor); this.refs.push(c); return this.refs.length - 1; };
    packs.forEach((p, rank) => {
      const fxOf = bindEffects(p.json);
      for (const o of p.json.objects || []) o.frames.forEach((f, index) => {
        const F = { pack: p, rank, obj: o, uid: rank + '/' + o.id, index, frame: f, ref: ref(f.colors), hd: (f.hd || []).map(h => p.place(...h)), fx: fxOf(o.id, index) }; F.hide = !!F.fx?.some(e => e.hide);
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
    this.dots = new Map(); this.known = new Set([...this.scenes.flatMap(S => [...S.ids.keys()]), ...this.tiles.keys()].filter(Boolean));
    // something that only has effects here can still get its art from a pack further down
    const keyOf = F => F.frame.pieces.map(q => q.join('.')).sort().join('|'), all = new Set([...this.pieces.values()].flatMap(l => l.map(([F]) => F))), art = new Map(); for (const F of all) if (F.rank && F.hd.length && !F.obj.when) { const k = keyOf(F); if (!(art.get(k)?.rank < F.rank)) art.set(k, F); }
    for (const F of all) if (!F.hd.length && art.size) { const A = art.get(keyOf(F)); if (A && A.rank > F.rank) Object.assign(F, { hd: A.hd, frame: A.frame, ref: A.ref }); }
    for (const l of this.pieces.values()) l.sort((a, b) => a[0].rank - b[0].rank || b[0].pieces.length - a[0].pieces.length);
  }
  // Other settings for the effects of the first pack, on the same objects. Whatever is on the screen changes along.
  retune(effects) {
    const p = this.packs[0]; if (!p) return; p.json.effects = effects; const fx = bindEffects(p.json); for (const l of this.pieces.values()) for (const [F] of l) if (!F.rank) { F.fx = fx(F.obj.id, F.index); F.hide = !!F.fx?.some(e => e.hide); } this.effects.retune(fx.all);
  }
  get empty() { return !this.packs.length; }

  // way: how far to draw each sprite from its place, for smooth motion. An object goes as one, the way most of it goes, by size: the flames of a ship don't steer it.
  frame(c, ram, way) {
    this.ram = ram;
    const objects = this.objects(c); if (way) for (const o of objects) { const n = new Map(); let best = 0; for (const k of o.orders) { const x = way.spr[k * 2], y = way.spr[k * 2 + 1], v = x + ',' + y, s = c.sprites()[k], m = (n.get(v) || 0) + (s ? s.w * s.h : 1); n.set(v, m); if (m > best) { best = m; o.dx = x; o.dy = y; } } } return { objects, effects: this.effects.frame(c.frame, objects, c.w, c.h, c), planes: this.planes(c), tiles: this.tileTable(c) };
  }

  // every tile that is in the console's memory now, whether it is on the screen or not
  memory(c) { const out = new Set(), o = (c.nsnap - 1) * 0x1000; for (let t = 0; t < 0x800; t++) { const a = c.hash[o + t * 2]; if (a) out.add(tileKey(a, c.hash[o + t * 2 + 1])); } return out; }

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
      best.got.forEach(t => used.add(t)); if (best.F.fx && !best.F.mid && best.got.length === best.F.pieces.length) best.F.mid = best.F.frame.center ? [...best.F.frame.center, ...best.F.frame.size] : middle(c, best);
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
      o.pic = !n ? -1 : f.loop ? step % n : Math.min(n - 1, step);
    }
    this.live = list.map(o => ({ ...o, taken: false }));
  }

  // Some games draw stars or sparks into their background tiles, which makes new tiles all the time. If a tile
  // is a painted one with a few dots on it, the painted one is meant.
  undot(c, list) {
    let left = 24; const v = this.words?.buffer === c.buf ? this.words : (this.words = new Uint32Array(c.buf, c.vram.byteOffset, c.vram.length >> 2));
    for (const b of list) for (const q of b.row) {
      if (!q.k || this.known.has(q.k)) continue; let r = this.dots.get(q.k);
      if (r === undefined) {
        if (left-- <= 0) continue; const snap = c.lines[b.y * 16 + 1], base = snap * 0x4000, o = base + q.t * 8, few = (a, z) => { let n = 0; for (let i = 0; i < 8; i++) { let x = v[a + i] ^ (z < 0 ? 0 : v[z + i]); while (x) { if (x & 15) n++; if (n > 5) return false; x >>>= 4; } } return n < 4 || fewDots(i => ((v[a + (i >> 3)] ^ (z < 0 ? 0 : v[z + (i >> 3)])) >>> ((((i & 7) >> 1 ^ 1) * 8) + (i & 1 ? 0 : 4))) & 15); };
        r = -1; if (few(o, -1)) r = 0; else for (let t = 0; t < 0x800; t++) { const h = (snap * 0x800 + t) * 2, k = tileKey(c.hash[h], c.hash[h + 1]); if (k && k !== q.k && this.known.has(k) && few(o, base + t * 8)) { r = k; break; } }
        if (this.dots.size > 20000) this.dots.clear(); this.dots.set(q.k, r);
      }
      if (r >= 0) { q.k = r; q.dot = true; }
    }
  }

  /* planes -------------------------------------------------------------- */
  planes(c) {
    const out = [null, null, null];
    if (!this.scenes?.length) return out;
    for (let p = 0; p < 3; p++) {
      const plane = 'ABW'[p]; if (!this.scenes.some(S => S.s.plane === plane)) continue;
      const list = bands(c, p); this.undot(c, list); if (!list.length || list.solid < 12) { this.where.delete(p); this.wrong[p]?.clear(); continue; }
      // Rooms are often built from the same bricks, so looking alike is not enough: nearly every tile must
      // be where the painted room has it. Otherwise the whole background stays original, never a mixture.
      const prev = this.where.get(p); let best = null, at = -1; // at: how much agrees when the screen is leaving this map, which may go on in the next
      if (prev && whenTrue(prev.S.s.when, this.ram, prev.S.pack.exact)) { let f = place(list, prev.S, prev.f); if (!f || f.score < KEEP || (f.outside > list.solid * 0.02 && ((prev.lost = (prev.lost || 0) + 1) % 4 === 1 || (f.known <= list.solid * 0.6 && !prev.S.s.part)))) { const g = place(list, prev.S, null); if (g && (!f || g.hit > f.hit)) f = g; } /* some games redraw their map with a jump, and many far layers repeat */ if (f && f.score >= KEEP && f.known > (prev.S.s.part ? 16 : list.solid * 0.5)) { best = { S: prev.S, f }; at = f.outside > list.solid * 0.02 ? f.hit : -1; } else if (f && f.score > 0.8 && prev.good > 60 && (prev.bad || 0) < 6) best = { S: prev.S, f, bad: (prev.bad || 0) + 1 }; /* caught in the middle of redrawing: it gets a few frames */ else if (f && f.score > 0.6 && f.score < KEEP) (this.wrong[p] ??= new Map()).set(prev.S, c.frame); } // drifted apart: another room that looked the same (a sudden cut scores far lower)
      if ((!best && (c.frame - (this.tried[p] ?? -9) >= 4 || prev)) || (at >= 0 && c.frame - (this.tried[p] ?? -9) >= 4)) {
        this.tried[p] = c.frame;
        for (const S of this.scenes) {
          if (S === best?.S || S.s.plane !== plane || c.frame - (this.wrong[p]?.get(S) ?? -999) < 600 || !whenTrue(S.s.when, this.ram, S.pack.exact)) continue;
          const f = place(list, S, null); if (f && f.score >= FIND && f.outside < list.solid * 0.01 && f.known > (S.s.part ? 40 : list.solid * 0.7) && f.hit > (best ? best.f.hit : 0)) best = { S, f }; /* the fullest match wins */
        }
      }
      if (!best) { this.where.delete(p); continue; }
      best.good = prev?.S === best.S ? (best.bad ? prev.good : (prev.good || 0) + 1) : 0; if (at >= 0 && prev) best.lost = prev.lost; this.where.set(p, best);
      const { S, f } = best, cells = [];
      for (const { b, R, dc } of f.bands) for (const q of b.row) { const C = q.i + dc, t = S.get(R, C); if (q.dot && !q.k) { if (t >= 0 && t === S.id(q)) cells.push(q.cell, C, R, q.pal, 1); continue; } /* a star in front of nothing: the game draws it, and the art of this place goes behind it */ if (t === -2 && q.k) cells.push(q.cell, C, R, q.pal, 1); else if (t >= 0 && t === S.id(q)) cells.push(q.cell, C, R, q.pal, 0); }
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

// The middle of what is drawn in a frame, seen without flips. Small things often sit in a corner of their sprite, and
// effects should come from the thing itself.
function middle(c, { F, fl, ox, oy, got }) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const [W, H] = F.frame.size;
  for (const s of got) for (let y = 0; y < s.h * 8; y++) for (let x = 0; x < s.w * 8; x++) if (c.pixel(0, (s.tile + (x >> 3) * s.h + (y >> 3)) & 0x7ff, x & 7, y & 7)) { const X = s.x - ox + (s.hf ? s.w * 8 - 1 - x : x), Y = s.y - oy + (s.vf ? s.h * 8 - 1 - y : y); x0 = Math.min(x0, X); x1 = Math.max(x1, X + 1); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y + 1); }
  if (x1 < x0) return [W / 2, H / 2, W, H]; const x = (x0 + x1) / 2, y = (y0 + y1) / 2; return [fl & 1 ? W - x : x, fl & 2 ? H - y : y, x1 - x0, y1 - y0];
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
