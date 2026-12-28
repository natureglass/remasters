// Studio analysis: turns a replayed recording into objects, animations, backgrounds and loose tiles.
import { bands, place, tileKey, fewDots } from '../hd/bands.js';

const push = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
const hex = v => (v >>> 0).toString(16).padStart(8, '0');
const flipRel = (x, w, W) => W - x - w;

const CHANGES = -2; // a cell whose tile changes: the painted background stays under it

// Background map that grows while the recording scrolls over it.
class Grid {
  constructor(plane, scan) { this.plane = plane; this.scan = scan; this.cells = new Map(); this.pos = new Map(); this.cols = new Map(); this.frames = 0; this.pals = new Map(); this.weight = 0; }
  static n(R, C) { return (R + 4096) * 16384 + C + 8192; }
  get(R, C) { const e = this.cells.get(Grid.n(R, C)); return e ? e.id : -1; }
  id(q) { return q.k ? this.scan.num(q.k) * 4 + q.fl : 0; }
  at(id) { return this.pos.get(id); }
  row(R, id) { return this.cols.get(id + ':' + R); }
  put(R, C, q, t) {
    const n = Grid.n(R, C), id = this.id(q), e = this.cells.get(n);
    if (!e) { this.cells.set(n, { R, C, id, last: id, pal: q.pal, n: 1, other: 0 }); if (q.k) { push(this.pos, id, [R, C]); push(this.cols, id + ':' + R, C); } return; }
    if (e.id === id && !e.ids) { e.n++; return; }
    if (!e.ids) { e.ids = new Map([[e.id, [e.n, e.pal]]]); e.log = [t - 1, e.id]; }
    const i = e.ids.get(id); if (i) i[0]++; else e.ids.set(id, [1, q.pal]);
    if (e.id === id || this.scan.alike(e.id, id)) e.n++; else e.other++;
    if (e.last !== id) { if (!this.scan.alike(e.last, id)) e.log.push(t, id); e.last = id; }
  }
  // every cell shows what it showed most
  settle() {
    this.pos = new Map(); for (const e of this.cells.values()) { if (e.ids) { let b = -1, all = 0; for (const [id, [n, pal]] of e.ids) { all += n; if (n > b) { b = n; e.id = id; e.pal = pal; } } e.n = 0; for (const [id, [n]] of e.ids) if (id === e.id || this.scan.alike(id, e.id)) e.n += n; e.other = all - e.n; } if (e.id) push(this.pos, e.id, [e.R, e.C]); }
  }
}

export class Scan {
  // scenes: maps of before, that may turn out to go on further
  constructor(scenes = []) {
    this.t = 0; this.pids = new Map(); this.info = []; this.frames = []; this.pairs = new Map(); this.solo = []; this.moves = []; this.together = new Map(); this.prevPos = new Map();
    this.grids = []; this.where = [null, null, null]; this.tiles = new Map(); this.screens = 0; this.nums = new Map(); this.keys = [0]; this.pairsAlike = new Map();
    for (const s of scenes) {
      const g = new Grid('ABW'.indexOf(s.plane), this); s.map.forEach((v, i) => {
        if (v < 0) return; const h = s.tiles[v >> 2], R = Math.floor(i / s.w), C = i % s.w, k = /^0+$/.test(h) ? 0 : tileKey(parseInt(h.slice(0, 8), 16), parseInt(h.slice(8), 16) | 0), fl = v & 3, at = (x, y) => s.px[(R * 8 + y) * s.w * 8 + C * 8 + x]; let pal = 0;
        if (k && !this.tiles.has(k)) { const px = new Uint8Array(64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) px[y * 8 + x] = at(fl & 1 ? 7 - x : x, fl & 2 ? 7 - y : y) & 15; this.tiles.set(k, { h, pal: 0, n: 0, first: 0, pals: new Map(), px }); }
        for (let q = 0; k && q < 64 && !pal; q++) pal = at(q & 7, q >> 3); g.put(R, C, { k, fl, pal: (pal >> 4) & 3 }, 0); const e = g.cells.get(Grid.n(R, C)); e.n = 50;
      }); g.seeded = g.cells.size; this.grids.push(g);
    }
  }
  num(k) { let n = this.nums.get(k); if (n === undefined) { n = this.keys.length; this.nums.set(k, n); this.keys.push(k); } return n; }
  tile(id) { return id ? this.tiles.get(this.keys[id >> 2]) : null; }
  // Some games draw stars or sparks into their background tiles. A few dots don't make it another tile.
  alike(a, b) {
    if (a === b) return true; if (a && b && (a & 3) !== (b & 3)) return false; const k = a < b ? a * 1048576 + b : b * 1048576 + a; let r = this.pairsAlike.get(k);
    if (r === undefined) { const x = this.tile(a)?.px, y = this.tile(b)?.px; r = fewDots(i => (x ? x[i] : 0) !== (y ? y[i] : 0)); this.pairsAlike.set(k, r); } return r;
  }

  // The next picture goes on from another moment. where: what this.where was then
  cut(where) { this.t++; this.frames.push(null); this.where = where ? [...where] : [null, null, null]; this.prevPos = new Map(); }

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
        this.info.push({ h, tw: s.w, th: s.h, w, hh, px, first: t });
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
      if (!e) { const o = (line[b.y * 16 + 1] * 0x800 + q.t) * 2; e = { h: hex(c.hash[o]) + hex(c.hash[o + 1]), pal: q.pal, n: 0, first: this.t - 1, pals: new Map(), px: new Uint8Array(64) }; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) e.px[y * 8 + x] = c.pixel(line[b.y * 16 + 1], q.t, x, y); this.tiles.set(q.k, e); }
      if (!e.n) { e.first = this.t - 1; e.pal = q.pal; } e.n++; e.pals.set(pal, (e.pals.get(pal) || 0) + 1);
    }
    if (list.solid < 24) { this.where[p] = null; return; }
    let w = this.where[p], f = null;
    if (w) { f = place(list, w.g, w.f); if (!f || f.score < 0.92 || jumped(w.f, list) || f.known < list.solid * 0.6) f = null; } /* a jump to somewhere new is another room */
    if (!f) {
      let best = null;
      for (const g of this.grids) { if (g.plane !== p) continue; const r = place(list, g, null); if (r && r.score > 0.97 && r.known > list.solid * 0.5 && r.hit > (best?.f.hit || 0)) best = { g, f: r }; }
      if (best) { w = best; f = best.f; }
      else { const g = new Grid(p, this); this.grids.push(g); w = { g }; f = { R0: 0, r0: list[0].r, offset: 0, rows: new Map(), bands: list.map(b => ({ b, R: b.j, dc: b.nc })) }; for (const { b, R, dc } of f.bands) f.rows.set(R, { dc, nc: b.nc }); }
    }
    this.where[p] = { g: w.g, f }; w.g.frames++; w.g.weight += list.solid; w.g.pals.set(pal, (w.g.pals.get(pal) || 0) + 1);
    for (const { b, R, dc } of f.bands) for (const q of b.row) w.g.put(R, q.i + dc, q, this.t);
  }

  // Pieces of one level that were recorded apart, with enough in common, become one map.
  join() {
    this.grids.forEach(g => g.settle()); const gs = this.grids.filter(g => g.cells.size).sort((a, b) => b.cells.size - a.cells.size); let again = true;
    while (again) { again = false;
      for (let i = 0; i < gs.length; i++) for (let j = gs.length - 1; j > i; j--) {
        const a = gs[i], b = gs[j]; if (a.plane !== b.plane) continue; const votes = new Map();
        for (const [id, at] of b.pos) { const to = a.pos.get(id); if (this.alike(id, 0)) continue; if (!to || to.length * at.length > 400) continue; for (const [R, C] of at) for (const [r, c] of to) { const k = (r - R) * 4096 + c - C; votes.set(k, (votes.get(k) || 0) + 1 / to.length); } }
        for (const [k] of [...votes].sort((x, y) => y[1] - x[1]).slice(0, 3)) {
          const dC = ((k % 4096) + 4096 + 2048) % 4096 - 2048, dR = (k - dC) / 4096; let same = 0, known = 0, solid = 0, kinds = new Set(); for (const e of b.cells.values()) { const id = a.get(e.R + dR, e.C + dC); if (id < 0) continue; if (this.alike(e.id, 0) && this.alike(id, 0)) continue; known++; if (id === e.id || this.alike(id, e.id)) { same++; kinds.add(id); } if (e.id) solid++; }
          if (kinds.size < 20 || same < 60 || same < known * (same >= 150 && kinds.size >= 40 ? 0.6 : 0.86)) continue;
          for (const e of b.cells.values()) {
            const n = Grid.n(e.R + dR, e.C + dC), o = a.cells.get(n); if (!o) { a.cells.set(n, { ...e, R: e.R + dR, C: e.C + dC }); if (e.id) push(a.pos, e.id, [e.R + dR, e.C + dC]); continue; }
            if (!o.ids && !e.ids && o.id === e.id) { o.n += e.n; continue; } o.ids ??= new Map([[o.id, [o.n + o.other, o.pal]]]); for (const [id, [m, pal]] of e.ids || [[e.id, [e.n, e.pal]]]) { const i = o.ids.get(id); if (i) i[0] += m; else o.ids.set(id, [m, pal]); } (o.logs ??= [o.log]).push(...(e.logs || [e.log]));
          }
          if (b.seeded && !a.seeded) a.seeded = b.seeded; a.frames += b.frames; a.weight += b.weight; for (const [q, n] of b.pals) a.pals.set(q, (a.pals.get(q) || 0) + n); gs.splice(j, 1); again = true; break;
        }
      } }
    gs.forEach(g => g.settle()); this.grids = gs;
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
      const take = (test, dist, link) => { for (const a of now) { if (a.done) continue; let best = null, d = dist * dist; for (const b of prev) { if (b.done || !test(a, b)) continue; const x = a.cx - b.cx, y = a.cy - b.cy, e = x * x + y * y; if (e < d) { d = e; best = b; } } if (best) { best.done = a.done = true; link(a, best); } } };
      take((a, b) => a.m === b.m, 32, (a, b) => { a.since = b.since; });
      take((a, b) => { const r = (a.m.W * a.m.H) / (b.m.W * b.m.H); return r > 0.3 && r < 3.4 && a.m.ps[0].pal === b.m.ps[0].pal; }, 14, (a, b) => { b.m.runs.push(t - b.since); b.m.next.set(a.m, (b.m.next.get(a.m) || 0) + 1); });
      for (const b of prev) if (!b.done) b.m.runs.push(t - b.since);
      now.forEach(a => { a.done = false; }); prev = now;
    });
    // leave out pieces of larger frames that were only seen while entering or leaving the screen
    let list = [...comps.values()];
    const sets = new Map(list.map(m => [m, new Set(m.ps.map(q => q.id))]));
    list = list.filter(m => !(m.edge === m.n && list.some(o => o !== m && o.ps.length > m.ps.length && m.ps.every(q => sets.get(o).has(q.id)))));
    list = this.split(this.text(list.filter(m => !this.flash(m))));
    // animation: frames that follow each other in the same place belong to one object
    const group = new Map(list.map(m => [m, m])), root = m => { while (group.get(m) !== m) m = group.get(m); return m; };
    const into = new Map(), outOf = new Map(); for (const m of list) for (const [o, n] of m.next) { into.set(o, (into.get(o) || 0) + n); outOf.set(m, (outOf.get(m) || 0) + n); }
    // an explosion follows many different things, so a link must matter to both sides
    for (const m of list) for (const [o, n] of m.next) if (group.has(o) && n >= 999) group.set(root(m), root(o)); else if (group.has(o) && (n >= 2 || m.n < 40) && n >= outOf.get(m) * 0.12 && n >= into.get(o) * 0.12 && (n >= 4 || shares(m, o) || back(o, m))) group.set(root(m), root(o));
    const objs = new Map(); for (const m of list) push(objs, root(m), m);
    const objects = [...objs.values()].map(fr => fr.sort((a, b) => a.first - b.first)).map(fr => ({
      first: fr[0].first, weight: fr.reduce((s, m) => s + m.n * m.W * m.H, 0), frames: fr.map(m => this.frameOf(m)),
    })).sort((a, b) => b.weight - a.weight);
    objects.forEach((o, i) => { o.id = 'object-' + (i + 1); o.name = 'Object ' + (i + 1); });

    this.join();
    // a tile is animated when most of the places it appears in keep changing
    const total = new Map(), moving = new Map(), bump = (m, k) => m.set(k, (m.get(k) || 0) + 1), changes = e => e.other > e.n * 0.08, tiles = [...this.tiles.entries()].filter(([, e]) => e.n), hashOf = id => this.tile(id).h;
    for (const g of this.grids) for (const e of g.cells.values()) if (e.id) { bump(total, e.id >> 2); if (changes(e)) for (const id of e.ids.keys()) if (id && !this.alike(id, e.id)) { if (id >> 2 !== e.id >> 2) { bump(total, id >> 2); bump(moving, id >> 2); } } if (changes(e)) bump(moving, e.id >> 2); }
    const animated = k => (moving.get(k) || 0) >= (total.get(k) || 1) * 0.5;
    const sometimes = k => (moving.get(k) || 0) >= Math.max(2, total.get(k) * 0.1); // needed as a loose tile even if a background has it too
    const used = new Set(), usedPx = [], scenes = [], blocks = new Map();
    for (const g of this.grids.sort((a, b) => b.weight - a.weight)) {
      const cells = [...g.cells.values()], solid = cells.filter(e => e.id && !this.alike(e.id, 0)).length; if (g.seeded && g.cells.size < g.seeded + 30) { for (const e of cells) if (e.id) used.add(this.tile(e.id).h); continue; } if (g.frames < 8 || solid < 30) continue;
      const R0 = Math.min(...cells.map(e => e.R)), C0 = Math.min(...cells.map(e => e.C)), h = Math.max(...cells.map(e => e.R)) - R0 + 1, w = Math.max(...cells.map(e => e.C)) - C0 + 1;
      if (w > 2048 || h > 2048) continue; const pal = this.palettes[lit(g.pals, this.palettes, i => [...new Set(cells.filter(e => e.id).map(e => e.pal))].flatMap(l => Array.from({ length: 15 }, (_, v) => [l * 16 + v + 1, i])))];
      const loose = new Set(); for (const e of cells) if (changes(e) || (e.id && animated(e.id >> 2))) loose.add(e); this.blocks(g, loose, pal, blocks);
      for (const [r0, c0, H, W] of parts(h, w)) {
        const map = new Array(W * H).fill(-1), px = new Uint8Array(W * 8 * H * 8), list = [], ids = new Map(), extra = [], later = []; let weight = 0;
        for (const e of cells) {
          const r = e.R - R0 - r0, c = e.C - C0 - c0; if (r < 0 || c < 0 || r >= H || c >= W) continue; if (e.id) { blit(px, W * 8, c * 8, r * 8, this.tile(e.id).px, 8, 8, e.id & 3, e.pal); weight += e.n; }
          // cells that change (animated or destructible) are shown on the sheet but left to the loose tiles
          if (loose.has(e)) { map[r * W + c] = CHANGES; if (e.id) { const x = hashOf(e.id); let i = extra.indexOf(x); if (i < 0) i = extra.push(x) - 1; later.push([r * W + c, i, e.id & 3]); } continue; }
          let id = ids.get(e.id >> 2); if (id === undefined) { id = list.length; ids.set(e.id >> 2, id); list.push(e.id ? hashOf(e.id) : '0000000000000000'); }
          map[r * W + c] = id * 4 + (e.id & 3);
        }
        const kept = map.filter(v => v >= 0 && list[v >> 2] !== '0000000000000000'); if (kept.length < 30) continue;
        kept.forEach(v => used.add(list[v >> 2]));
        const shown = [...map]; for (const [at, i, fl] of later) shown[at] = (list.length + i) * 4 + fl; // what the sheet shows on spots that change
        scenes.push({ shown, extra, id: 'scene-' + (scenes.length + 1), name: 'Background ' + (scenes.length + 1), plane: 'ABW'[g.plane], w: W, h: H, tiles: list, map, colors: [0, 1, 2, 3].map(l => colorsOf(pal, l, null)), px, palette: pal, weight: weight * 64 * 2, frames: g.frames });
      }
      if (scenes.length >= 60) break;
    }
    const solidPx = px => px.reduce((n, v) => n + (v > 0), 0), near = new Map(); for (const e of this.tiles.values()) if (used.has(e.h)) for (const f of sketch(e.px)) push(near, f, e.px); // a used tile with a few dots on it
    const dotted = px => sketch(px).some(f => (near.get(f) || []).some(u => fewDots(i => u[i] !== px[i])));
    const drawn = new Set([...blocks.values()].flatMap(b => b.tiles)), loose = [];
    for (const [k, e] of tiles) {
      const id = this.nums.get(k), moves = id !== undefined && sometimes(id); if (fewDots(i => e.px[i]) || (e.px[0] && e.px.every(v => v === e.px[0])) /* one plain colour looks the same in HD */ || (used.has(e.h) && !moves) || (!used.has(e.h) && !drawn.has(e.h) && dotted(e.px))) continue; // single dots, such as stars, aren't worth painting
      const on = i => [...new Set(e.px)].filter(Boolean).map(v => [e.pal * 16 + v, i]), palette = this.palettes[lit(e.pals, this.palettes, on)]; if (Math.max(...on(0).map(([o]) => Math.max(palette[o * 3], palette[o * 3 + 1], palette[o * 3 + 2]))) < 60 && e.n < 5000) continue; // only ever seen while the screen was dark
      loose.push({ h: e.h, moves, pal: e.pal, px: e.px, palette, weight: e.n * 64 });
    }
    const have = new Set(loose.map(t => t.h));
    return { objects, scenes, tiles: loose, blocks: [...blocks.values()].filter(b => b.tiles.some(h => have.has(h))).map(({ key, ...b }) => b), firsts: { sprites: Object.fromEntries(this.info.map(i => [i.h + i.tw + i.th, i.first])), tiles: Object.fromEntries(tiles.map(([, e]) => [e.h, e.first])) }, frames: this.t, screens: this.screens };
  }
  // Spots that change together, such as a flower that opens, become small pictures: one for each way they looked.
  blocks(g, loose, palette, out) {
    const at = new Map([...loose].map(e => [Grid.n(e.R, e.C), e])), seen = new Set();
    for (const first of loose) {
      if (seen.has(first)) continue; const group = [], todo = [first]; seen.add(first);
      while (todo.length) { const e = todo.pop(); group.push(e); for (let r = -1; r < 2; r++) for (let c = -1; c < 2; c++) { const n = at.get(Grid.n(e.R + r, e.C + c)); if (n && !seen.has(n)) { seen.add(n); todo.push(n); } } }
      const R0 = Math.min(...group.map(e => e.R)), C0 = Math.min(...group.map(e => e.C)), h = Math.max(...group.map(e => e.R)) - R0 + 1, w = Math.max(...group.map(e => e.C)) - C0 + 1; if (group.length < 3 || w > 20 || h > 20) continue;
      if (new Set(group.flatMap(e => [...(e.ids?.keys() || [])])).size > group.length * 24) continue; const states = new Map(), runs = Math.max(...group.map(e => (e.logs || [e.log]).length));
      for (let k = 0; k < runs; k++) {
        const logs = group.map(e => (e.logs || [e.log])[k] || null), times = new Set(); logs.forEach(l => { for (let i = 0; l && i < l.length; i += 2) times.add(l[i]); }); const T = [...times].sort((a, b) => a - b).slice(0, 400), now = group.map((e, i) => logs[i]?.[1] ?? e.id), p = logs.map(() => 0);
        T.forEach((t, x) => { logs.forEach((l, i) => { while (l && p[i] < l.length && l[p[i]] <= t) { now[i] = l[p[i] + 1]; p[i] += 2; } }); const held = (T[x + 1] ?? t + 60) - t, key = now.join(); if (held < 2) return; const s = states.get(key); if (s) { s.n++; s.held += held; } else states.set(key, { n: 1, held, ids: [...now] }); });
      }
      for (const s of [...states.values()].sort((a, b) => b.n * 40 + b.held - a.n * 40 - a.held).slice(0, 10)) {
        const cells = group.map((e, i) => [e.R - R0, e.C - C0, s.ids[i], e.pal]).filter(c => c[2] && this.tile(c[2])); if (cells.length < 3) continue; const key = [w, h, ...cells.map(c => c.slice(0, 3).join('.')).sort()].join('|'); if (out.has(key)) { out.get(key).n += s.n; continue; }
        const px = new Uint8Array(w * h * 64); for (const [r, c, id, pal] of cells) blit(px, w * 8, c * 8, r * 8, this.tile(id).px, 8, 8, id & 3, pal);
        out.set(key, { key, w, h, n: s.n, cells: cells.map(([r, c, id]) => [r, c, this.tile(id).h, id & 3]), lines: cells.map(c => c[3]), tiles: [...new Set(cells.map(c => this.tile(c[2]).h))], px, palette });
      }
    }
  }
  // A palette that turns into one colour is a hit flash. The player tints the normal picture, so a frame that was
  // only ever seen like that, or largely like that, needs no art.
  flash(m) {
    if (m.W * m.H < 256) return false; const count = [0, 0, 0, 0], used = [new Set(), new Set(), new Set(), new Set()]; let all = 0, flat = 0; for (const q of m.ps) for (const v of this.info[q.id].px) if (v) { count[q.pal]++; used[q.pal].add(v); all++; }
    for (let l = 0; l < 4; l++) if (used[l].size > 3 && [...m.pals.keys()].every(pk => { const pal = this.palettes[pk >> 2]; return new Set([...used[l]].map(v => { const o = (l * 16 + v) * 3; return pal[o] << 16 | pal[o + 1] << 8 | pal[o + 2]; })).size < 3; })) flat += count[l];
    return flat > all * 0.2;
  }
  // Numbers and words are made of single letters that turn up in many combinations.
  text(list) {
    const seen = new Map(), line = m => m.ps.length > 1 && m.ps.every(q => this.info[q.id].tw === 1 && this.info[q.id].th <= 2 && q.y === m.ps[0].y); for (const m of list) if (line(m)) for (const q of new Set(m.ps.map(q => q.id))) seen.set(q, (seen.get(q) || 0) + 1);
    const out = [], extra = new Map(); for (const m of list) if (line(m) && m.ps.some(q => seen.get(q.id) >= 3)) m.ps.forEach(q => this.part(extra, m, [q], null, null, true)); else out.push(m);
    const l = [...extra.values()], have = new Set(out.map(m => m.key)); l.forEach((m, i) => { if (i) l[i - 1].next.set(m, 999); }); return [...out, ...l.filter(m => !have.has(m.key))];
  }
  // Large figures often have parts that move on their own, such as eyes. Drawing every combination would be endless,
  // so what stays the same becomes one frame and the moving parts become others.
  split(list) {
    const area = q => { const i = this.info[q.id]; return i.w * i.hh; }, big = list.filter(m => m.ps.length >= 6 && m.W * m.H >= 48 * 48).sort((a, b) => b.n - a.n), done = new Set(), extra = new Map();
    const at = (m, a) => new Map(m.ps.map(q => [[q.id, q.x - a.x, q.y - a.y, q.fl].join(), q]));
    for (const A of big) {
      if (done.has(A)) continue; const total = A.ps.reduce((n, q) => n + area(q), 0), a = [...A.ps].sort((x, y) => area(y) - area(x) || x.id - y.id), like = [];
      for (const B of big) { if (done.has(B)) continue; let best = null; for (const x of a.slice(0, 6)) { const y = B.ps.find(q => q.id === x.id && q.fl === x.fl); if (!y) continue; const P = at(A, x), Q = at(B, y); let n = 0; for (const k of P.keys()) if (Q.has(k)) n += area(P.get(k)); if (!best || n > best.n) best = { n, dx: y.x - x.x, dy: y.y - x.y }; } if (best && best.n >= total * 0.45) like.push([B, best]); }
      if (like.length < 4) continue;
      const key = (q, o) => [q.id, q.x - o.dx, q.y - o.dy, q.fl].join(), count = new Map(); let all = 0; for (const [B, o] of like) { all += B.n; for (const q of B.ps) count.set(key(q, o), (count.get(key(q, o)) || 0) + B.n); }
      const core = A.ps.filter(q => count.get(key(q, { dx: 0, dy: 0 })) >= all * 0.97), size = core.reduce((n, q) => n + area(q), 0); if (core.length < 3 || size < total * 0.4 || core.length === A.ps.length) continue;
      const spots = [], keep = new Set(core.map(q => key(q, { dx: 0, dy: 0 })));
      for (const [B, o] of like) { const rest = B.ps.filter(q => !keep.has(key(q, o))), body = B.ps.filter(q => keep.has(key(q, o))); if (body.length !== core.length) continue; done.add(B); this.part(extra, B, body, null, null, true); for (const g of clumps(rest, this.info)) this.part(extra, B, g, [o.dx, o.dy], spots); }
    }
    return [...list.filter(m => !done.has(m)), ...extra.values()];
  }
  part(all, m, ps, from, spots, body) {
    const x0 = Math.min(...ps.map(q => q.x)), y0 = Math.min(...ps.map(q => q.y)), W = Math.max(...ps.map(q => q.x + this.info[q.id].w)) - x0, H = Math.max(...ps.map(q => q.y + this.info[q.id].hh)) - y0, l = ps.map(q => ({ ...q, x: q.x - x0, y: q.y - y0 }));
    const key = l.map(q => [q.id, q.x, q.y, q.fl].join('.')).sort().join('|'); let e = all.get(key); if (!e) { e = { key, W, H, ps: l, n: 0, edge: 0, first: m.first, pals: new Map(), runs: [], next: new Map(), fls: [0, 0, 0, 0], body }; all.set(key, e); }
    e.n += m.n; e.edge += m.edge; e.first = Math.min(e.first, m.first); m.fls.forEach((n, i) => e.fls[i] += n); e.runs.push(...m.runs); for (const [k, n] of m.pals) e.pals.set((k >> 2) * 4 + l[0].pal, (e.pals.get((k >> 2) * 4 + l[0].pal) || 0) + n);
    if (body) return; // the parts that take turns in one place are one animation
    const [ox, oy] = from, box = [x0 - ox, y0 - oy, x0 - ox + W, y0 - oy + H], over = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])), size = a => (a[2] - a[0]) * (a[3] - a[1]);
    const was = spots.find(s => over(s.box, box) > 0.5 * Math.min(size(s.box), size(box))); if (!was) spots.push({ box, e }); else if (was.e !== e) { was.e.next.set(e, 999); e.next.set(was.e, 999); }
  }
  frameOf(m) {
    const all = [...new Set(m.ps.flatMap(q => [...new Set(this.info[q.id].px)].filter(Boolean).map(v => q.pal * 16 + v)))], pk = lit(m.pals, this.palettes, i => all.map(o => [o, i >> 2])), pal = this.palettes[pk >> 2], line = pk & 3, px = new Uint8Array(m.W * m.H);
    for (const q of [...m.ps].reverse()) { const i = this.info[q.id]; blit(px, m.W, q.x, q.y, i.px, i.w, i.hh, q.fl, q.pal); }
    const runs = m.runs.sort((a, b) => a - b), ticks = Math.max(1, Math.min(600, runs[runs.length >> 1] || m.n)), used = new Set(px.filter(v => v && ((v >> 4) & 3) === line).map(v => v & 15));
    return { size: [m.W, m.H], pieces: m.ps.map(q => [this.info[q.id].h, this.info[q.id].tw, this.info[q.id].th, q.x, q.y, q.fl]), lines: m.ps.map(q => q.pal), colors: colorsOf(pal, line, used), px, palette: pal, ticks, seen: m.n, mirrored: m.fls[1] + m.fls[3] > m.fls[0] + m.fls[2] };
  }
}

// more than eight tiles in two frames is a cut, not scrolling
function jumped(f, list) { const far = (d, n) => Math.min(((d % n) + n) % n, ((-d % n) + n) % n) > 8; let n = 0, k = 0; for (const b of list) { const w = f.rows.get(f.R0 + b.j); if (w) { k++; if (far(b.nc - w.nc, list.cols)) n++; } } return far(list[0].r - f.r0, list.rows) || n > k / 2; }
const top = m => { let b = -1, k = 0; for (const [i, n] of m) if (n > b) { b = n; k = i; } return k; };
// The colours something was seen in most, leaving out dark screens: games often load art before fading in.
function lit(pals, palettes, colorsAt) {
  let best = 0, k = 0; for (const [i, n] of pals) { const c = colorsAt(i), w = Math.max(0, ...c.map(([o, p]) => Math.max(palettes[p][o * 3], palettes[p][o * 3 + 1], palettes[p][o * 3 + 2]))) >= 60 ? n : n * 1e-4; if (w > best) { best = w; k = i; } } return k;
}
// Four quarters of a tile: with up to three dots of difference, at least one quarter is the same.
const sketch = px => { const f = []; for (let k = 0; k < 4; k++) { let h = 2166136261; for (let i = 0; i < 16; i++) h = Math.imul(h ^ px[k * 16 + i], 16777619); f.push(k + ':' + (h >>> 0)); } return f; };
// Very large maps are cut into pieces that overlap by more than a screen, so that each keeps its full detail.
const MOST = 16000, LAP = 48;
function parts(h, w) {
  if (h * w <= MOST) return [[0, 0, h, w]]; const down = h >= w, long = down ? h : w, size = Math.max(LAP * 2, Math.floor(MOST / (down ? w : h))), n = Math.ceil((long - LAP) / (size - LAP)), step = (long - size) / Math.max(1, n - 1);
  return Array.from({ length: n }, (_, i) => { const a = Math.round(i * step), b = Math.min(long, a + size); return down ? [a, 0, b - a, w] : [0, a, h, b - a]; });
}
const shares = (a, b) => a.ps.some(p => b.ps.some(q => q.id === p.id)), back = (a, b) => a.next.has(b);
function clumps(ps, info) { const out = []; for (const q of ps) { const i = info[q.id], hit = out.filter(g => g.some(r => { const k = info[r.id]; return q.x <= r.x + k.w && r.x <= q.x + i.w && q.y <= r.y + k.hh && r.y <= q.y + i.hh; })); const g = [q, ...hit.flat()]; for (const h of hit) out.splice(out.indexOf(h), 1); out.push(g); } return out; }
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
