// Studio analysis: turns a replayed recording into objects, animations, backgrounds and loose tiles.
import { bands, place, tileKey } from '../hd/bands.js';

const push = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
const hex = v => (v >>> 0).toString(16).padStart(8, '0');
const flipRel = (x, w, W) => W - x - w;

const CHANGES = -2; // a cell whose tile changes: the painted background stays under it

// Background map that grows while the recording scrolls over it.
class Grid {
  constructor(plane) { this.plane = plane; this.cells = new Map(); this.pos = new Map(); this.cols = new Map(); this.frames = 0; this.pals = new Map(); this.weight = 0; this.seenCells = 0; }
  static n(R, C) { return (R + 4096) * 16384 + C + 8192; }
  get(R, C) { const e = this.cells.get(Grid.n(R, C)); return e ? e.id : -1; }
  id(q) { return q.k ? q.k * 4 + q.fl : 0; }
  at(id) { return this.pos.get(id); }
  row(R, id) { return this.cols.get(id + ':' + R); }
  put(R, C, q) {
    const n = Grid.n(R, C), id = this.id(q), e = this.cells.get(n);
    if (!e) { this.cells.set(n, { R, C, id, k: q.k, fl: q.fl, pal: q.pal, n: 1, other: 0 }); if (q.k) { push(this.pos, id, [R, C]); push(this.cols, id + ':' + R, C); } }
    else if (e.id === id) e.n++; else { e.other++; if (q.k) (e.alts ??= new Set()).add(q.k); }
  }
}

export class Scan {
  constructor() {
    this.t = 0; this.pids = new Map(); this.info = []; this.frames = []; this.pairs = new Map(); this.solo = []; this.moves = []; this.together = new Map(); this.prevPos = new Map();
    this.grids = []; this.where = [null, null, null]; this.tiles = new Map(); this.screens = 0;
  }

  add(c) {
    const t = this.t++; if (!c.usable || !c.nsnap) { this.frames.push(null); return; }
    this.screens++;
    this.sprites(c, t);
    if (Math.max(...c.palette(112)) < 30) this.where = [null, null, null]; // faded to black: the next picture may be another room
    if (t % 2 === 0) for (let p = 0; p < 3; p++) this.plane(c, p);
  }

  /* sprites -------------------------------------------------------------- */
  sprites(c, t) {
    const list = [], pos = new Map();
    for (const s of c.sprites()) {
      if (s.x <= -128 || s.x > c.w + 64 || s.y < -64 || s.y > c.h + 64) continue;
      const h = c.spriteHash(s); if (!h) continue;
      const key = h + s.w + s.h; let id = this.pids.get(key);
      if (id === undefined) {
        id = this.info.length; this.pids.set(key, id); this.solo.push(0);
        const w = s.w * 8, hh = s.h * 8, px = new Uint8Array(w * hh);
        for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) px[y * w + x] = c.pixel(0, (s.tile + (x >> 3) * s.h + (y >> 3)) & 0x7ff, x & 7, y & 7);
        this.info.push({ h, tw: s.w, th: s.h, w, hh, px });
      }
      const q = { id, x: s.x, y: s.y, w: s.w * 8, hh: s.h * 8, fl: s.hf | (s.vf << 1), pal: s.pal, order: s.order };
      push(pos, id, q.x * 1024 + q.y);
      q.moved = this.prevPos.get(id)?.includes(q.x * 1024 + q.y) ? 0.1 : 1; this.solo[id] += q.moved; if (q.moved === 1) this.moves[id] = (this.moves[id] || 0) + 1;
      list.push(q);
    }
    this.prevPos = pos;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && j < i + 12; j++) {
      const a = list[i], b = list[j]; if (!touch(a, b)) continue;
      const k = relation(a, b); this.pairs.set(k, (this.pairs.get(k) || 0) + Math.max(a.moved, b.moved)); if (a.moved + b.moved === 2) this.together.set(k, 1);
    }
    const y = Math.min(c.h - 1, 112), pal = c.palette(y);
    this.frames.push({ list, pal: this.palId(pal), w: c.w, h: c.h });
  }
  palId(p) { this.palettes ??= []; this.palIndex ??= new Map(); const k = String.fromCharCode(...p); let i = this.palIndex.get(k); if (i === undefined) { i = this.palettes.length; this.palettes.push(p); this.palIndex.set(k, i); } return i; }

  /* backgrounds ---------------------------------------------------------- */
  plane(c, p) {
    const list = bands(c, p); if (!list.length) { this.where[p] = null; return; }
    const line = c.lines, pal = this.palId(c.palette(112));
    for (const b of list) for (const q of b.row) {
      if (!q.k) continue; let e = this.tiles.get(q.k);
      if (!e) { const o = (line[b.y * 16 + 1] * 0x800 + q.t) * 2; e = { h: hex(c.hash[o]) + hex(c.hash[o + 1]), pal: q.pal, n: 0, first: this.t, pals: new Map(), px: new Uint8Array(64) }; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) e.px[y * 8 + x] = c.pixel(line[b.y * 16 + 1], q.t, x, y); this.tiles.set(q.k, e); }
      e.n++; e.pals.set(pal, (e.pals.get(pal) || 0) + 1);
    }
    if (list.solid < 24) { this.where[p] = null; return; }
    let w = this.where[p], f = null;
    if (w) { f = place(list, w.g, w.f); if (!f || f.score < 0.92 || jumped(w.f, list) || f.known < list.solid * 0.6) f = null; } /* a jump to somewhere new is another room */
    if (!f) {
      let best = null;
      for (const g of this.grids) { if (g.plane !== p) continue; const r = place(list, g, null); if (r && r.score > 0.97 && r.known > list.solid * 0.5 && r.hit > (best?.f.hit || 0)) best = { g, f: r }; }
      if (best) { w = best; f = best.f; }
      else { const g = new Grid(p); this.grids.push(g); w = { g }; f = { R0: 0, r0: list[0].r, offset: 0, rows: new Map(), bands: list.map(b => ({ b, R: b.j, dc: b.nc })) }; for (const { b, R, dc } of f.bands) f.rows.set(R, { dc, nc: b.nc }); }
    }
    this.where[p] = { g: w.g, f }; w.g.frames++; w.g.weight += list.solid; w.g.pals.set(pal, (w.g.pals.get(pal) || 0) + 1);
    for (const { b, R, dc } of f.bands) for (const q of b.row) w.g.put(R, q.i + dc, q);
  }

  /* result ---------------------------------------------------------------- */
  finish() {
    const bond = new Set();
    // pieces belong together when they usually appear side by side, and move together if they move at all
    for (const [k, n] of this.pairs) { const [a, b] = k.split(',', 2).map(Number); if (!this.together.has(k) && Math.max(this.moves[a] || 0, this.moves[b] || 0) >= 4) continue; if (n >= 1.5 && n / Math.min(this.solo[a], this.solo[b]) >= 0.5) bond.add(k); }
    const comps = new Map(), live = []; let prev = [];
    this.frames.forEach((f, t) => {
      if (!f) { prev = []; return; }
      const L = f.list, root = L.map((_, i) => i), find = i => root[i] === i ? i : (root[i] = find(root[i]));
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length && j < i + 12; j++) if (touch(L[i], L[j]) && bond.has(relation(L[i], L[j]))) root[find(i)] = find(j);
      const groups = new Map(); L.forEach((q, i) => push(groups, find(i), q));
      const now = [];
      for (const g of groups.values()) {
        const x0 = Math.min(...g.map(q => q.x)), y0 = Math.min(...g.map(q => q.y)), x1 = Math.max(...g.map(q => q.x + q.w)), y1 = Math.max(...g.map(q => q.y + q.hh));
        if (x1 <= 0 || y1 <= 0 || x0 >= f.w || y0 >= f.h) continue;
        const W = x1 - x0, H = y1 - y0, ref = g.reduce((a, b) => b.id < a.id ? b : a), fl = ref.fl;
        const ps = g.map(q => ({ id: q.id, x: fl & 1 ? flipRel(q.x - x0, q.w, W) : q.x - x0, y: fl & 2 ? flipRel(q.y - y0, q.hh, H) : q.y - y0, fl: q.fl ^ fl, pal: q.pal, order: q.order })).sort((a, b) => a.order - b.order);
        const key = ps.map(q => [q.id, q.x, q.y, q.fl].join('.')).sort().join('|');
        let m = comps.get(key);
        if (!m) { m = { key, W, H, ps, n: 0, edge: 0, first: t, pals: new Map(), runs: [], next: new Map(), fls: [0, 0, 0, 0] }; comps.set(key, m); }
        m.n++; m.fls[fl]++; if (x0 < 0 || y0 < 0 || x1 > f.w || y1 > f.h) m.edge++;
        const pk = f.pal * 4 + ps[0].pal; m.pals.set(pk, (m.pals.get(pk) || 0) + 1);
        now.push({ m, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, since: t });
      }
      const take = (test, dist, link) => { for (const a of now) { if (a.done) continue; let best = null, d = dist; for (const b of prev) { if (b.done || !test(a, b)) continue; const e = Math.hypot(a.cx - b.cx, a.cy - b.cy); if (e < d) { d = e; best = b; } } if (best) { best.done = a.done = true; link(a, best); } } };
      take((a, b) => a.m === b.m, 32, (a, b) => { a.since = b.since; });
      take((a, b) => { const r = (a.m.W * a.m.H) / (b.m.W * b.m.H); return r > 0.3 && r < 3.4 && a.m.ps[0].pal === b.m.ps[0].pal; }, 14, (a, b) => { b.m.runs.push(t - b.since); b.m.next.set(a.m, (b.m.next.get(a.m) || 0) + 1); });
      for (const b of prev) if (!b.done) b.m.runs.push(t - b.since);
      now.forEach(a => { a.done = false; }); prev = now;
    });
    // leave out pieces of larger frames that were only seen while entering or leaving the screen
    let list = [...comps.values()];
    const sets = new Map(list.map(m => [m, new Set(m.ps.map(q => q.id))]));
    list = list.filter(m => !(m.edge === m.n && list.some(o => o !== m && o.ps.length > m.ps.length && m.ps.every(q => sets.get(o).has(q.id)))));
    // animation: frames that follow each other in the same place belong to one object
    const group = new Map(list.map(m => [m, m])), root = m => { while (group.get(m) !== m) m = group.get(m); return m; };
    for (const m of list) for (const [o, n] of m.next) if (group.has(o) && (n >= 2 || m.n < 40)) group.set(root(m), root(o));
    const objs = new Map(); for (const m of list) push(objs, root(m), m);
    const objects = [...objs.values()].map(fr => fr.sort((a, b) => a.first - b.first)).map(fr => ({
      first: fr[0].first, weight: fr.reduce((s, m) => s + m.n * m.W * m.H, 0), frames: fr.map(m => this.frameOf(m)),
    })).sort((a, b) => b.weight - a.weight);
    objects.forEach((o, i) => { o.id = 'object-' + (i + 1); o.name = 'Object ' + (i + 1); });

    // a tile is animated when most of the places it appears in keep changing
    const total = new Map(), moving = new Map(), bump = (m, k) => m.set(k, (m.get(k) || 0) + 1), changes = e => e.other > e.n * 0.08;
    for (const g of this.grids) for (const e of g.cells.values()) if (e.k) { bump(total, e.k); if (changes(e)) { bump(moving, e.k); e.alts?.forEach(k => { bump(total, k); bump(moving, k); }); } }
    const animated = k => (moving.get(k) || 0) >= (total.get(k) || 1) * 0.5;
    const sometimes = k => (moving.get(k) || 0) >= Math.max(2, total.get(k) * 0.1); // needed as a loose tile even if a background has it too
    const used = new Set(), scenes = [];
    for (const g of this.grids.sort((a, b) => b.weight - a.weight)) {
      const cells = [...g.cells.values()], solid = cells.filter(e => e.k).length; if (g.frames < 8 || solid < 30) continue;
      const R0 = Math.min(...cells.map(e => e.R)), C0 = Math.min(...cells.map(e => e.C)), h = Math.max(...cells.map(e => e.R)) - R0 + 1, w = Math.max(...cells.map(e => e.C)) - C0 + 1;
      if (w > 2048 || h > 512) continue;
      const map = new Array(w * h).fill(-1), px = new Uint8Array(w * 8 * h * 8), tiles = [], ids = new Map();
      for (const e of cells) {
        const r = e.R - R0, c = e.C - C0; if (e.k) blit(px, w * 8, c * 8, r * 8, this.tiles.get(e.k).px, 8, 8, e.fl, e.pal);
        // cells that change (animated or destructible) are shown on the sheet but left to the loose tiles
        if (changes(e) || (e.k && animated(e.k))) { map[r * w + c] = CHANGES; continue; }
        let id = ids.get(e.k); if (id === undefined) { id = tiles.length; ids.set(e.k, id); tiles.push(e.k ? this.tiles.get(e.k).h : '0000000000000000'); }
        map[r * w + c] = id * 4 + (e.k ? e.fl : 0);
      }
      const kept = map.filter(v => v >= 0 && tiles[v >> 2] !== '0000000000000000'); if (kept.length < 30) continue;
      kept.forEach(v => used.add(tiles[v >> 2]));
      const pal = this.palettes[top(g.pals)];
      scenes.push({ id: 'scene-' + (scenes.length + 1), name: 'Background ' + (scenes.length + 1), plane: 'ABW'[g.plane], w, h, tiles, map, colors: [0, 1, 2, 3].map(l => colorsOf(pal, l, null)), px, palette: pal, weight: g.weight * 64 * 2, frames: g.frames });
      if (scenes.length === 40) break;
    }
    const loose = [...this.tiles.entries()].filter(([k, e]) => !used.has(e.h) || sometimes(k)).map(([k, e]) => ({ h: e.h, moves: sometimes(k), pal: e.pal, px: e.px, palette: this.palettes[top(e.pals)], weight: e.n * 64 * 2, first: e.first })).sort((a, b) => a.first - b.first).slice(0, 2048);
    return { objects, scenes, tiles: loose, frames: this.t, screens: this.screens };
  }
  frameOf(m) {
    const [pk] = [top(m.pals)], pal = this.palettes[pk >> 2], line = pk & 3, px = new Uint8Array(m.W * m.H);
    for (const q of [...m.ps].reverse()) { const i = this.info[q.id]; blit(px, m.W, q.x, q.y, i.px, i.w, i.hh, q.fl, q.pal); }
    const runs = m.runs.sort((a, b) => a - b), ticks = Math.max(1, Math.min(600, runs[runs.length >> 1] || m.n)), used = new Set(px.filter(v => v && ((v >> 4) & 3) === line).map(v => v & 15));
    return { size: [m.W, m.H], pieces: m.ps.map(q => [this.info[q.id].h, this.info[q.id].tw, this.info[q.id].th, q.x, q.y, q.fl]), colors: colorsOf(pal, line, used), px, palette: pal, ticks, seen: m.n, mirrored: m.fls[1] + m.fls[3] > m.fls[0] + m.fls[2] };
  }
}

// more than eight tiles in two frames is a cut, not scrolling
function jumped(f, list) { const far = (d, n) => Math.min(((d % n) + n) % n, ((-d % n) + n) % n) > 8; let n = 0, k = 0; for (const b of list) { const w = f.rows.get(f.R0 + b.j); if (w) { k++; if (far(b.nc - w.nc, list.cols)) n++; } } return far(list[0].r - f.r0, list.rows) || n > k / 2; }
const top = m => { let b = -1, k = 0; for (const [i, n] of m) if (n > b) { b = n; k = i; } return k; };
const touch = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.hh && b.y <= a.y + a.hh;
function relation(a, b) {
  if (b.id < a.id || (a.id === b.id && (b.x < a.x || (b.x === a.x && b.y < a.y)))) [a, b] = [b, a];
  const dx = a.fl & 1 ? -(b.x - a.x + b.w - a.w) : b.x - a.x, dy = a.fl & 2 ? -(b.y - a.y + b.hh - a.hh) : b.y - a.y;
  return [a.id, b.id, dx, dy, a.fl ^ b.fl].join(',');
}
// Pixels are stored as palette line and colour (line * 16 + colour + 64), 0 means transparent.
function blit(dst, W, x0, y0, src, w, h, fl, pal) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = src[(fl & 2 ? h - 1 - y : y) * w + (fl & 1 ? w - 1 - x : x)]; if (v) dst[(y0 + y) * W + x0 + x] = 64 | (pal << 4) | v; }
}
export function colorsOf(pal, line, used) {
  return Array.from({ length: 16 }, (_, i) => { if (!i || (used && !used.has(i))) return null; const o = (line * 16 + i) * 3; return [0, 1, 2].map(k => pal[o + k].toString(16).padStart(2, '0')).join(''); });
}
// Turns stored pixels into RGBA.
export function paint(px, pal, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < px.length; i++) { const v = px[i]; if (!v) continue; const o = (v & 63) * 3; out[i * 4] = pal[o]; out[i * 4 + 1] = pal[o + 1]; out[i * 4 + 2] = pal[o + 2]; out[i * 4 + 3] = 255; }
  return out;
}
