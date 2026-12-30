// Plays a game by itself to find as much of it as possible. It knows nothing about the game: it tries things from
// many saved moments, keeps the moments that lead to something new, and goes on from there.
// The same seed and the same number of frames always give the same result, on every computer: nothing in here may
// depend on the clock, or on sums that browsers are allowed to round in their own way.
import { Capture } from '../capture.js';
import { pokes } from '../core.js';
import { bands, fewDots, tileKey } from '../hd/bands.js';

const B = { up: 1, down: 2, left: 4, right: 8, b: 0x10, c: 0x20, a: 0x40, start: 0x80 }, LOOK = 8;
const mix = (h, s) => { h = Math.imul(h ^ s, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); return (h ^ (h >>> 13)) >>> 0; };

export class Explorer {
  // name: tells several explorers of one game apart. map: a RomMap to tick off. like: how somebody played.
  constructor(core, { seed = 1, name = '', map = null, like = [], post = () => {}, breathe = async () => {} } = {}) {
    core.silent(1); core.log(map ? 1 : 0); Object.assign(this, { core, seed, name, map, like, post, breathe }); this.nodes = []; this.ids = new Map(); this.places = new Map(); this.tiles = new Map(); this.sprites = new Map(); this.quarters = new Map(); this.same = new Map();
    this.frames = 0; this.habits = {}; this.keep = []; this.polls = 0; this.ends = []; this.loads = []; this.levels = 0; this.fresh = []; this.stop = false; this.root();
  }
  rnd() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  low(n) { const r = this.rnd(); return Math.floor(r * r * n); } // mostly small numbers
  pick(l) { return l[Math.floor(this.rnd() * l.length)]; }

  // Nodes are saved moments. The first one is the console as it is switched on.
  add(n) { const q = { id: this.name + ':' + this.nodes.length, parent: null, pads: [], set: [], snap: this.core.snap(), visits: 0, kids: 0, gain: 0, depth: 0, level: 0, keys: [], ...n }; if (q.parent) q.parent.kids++; this.nodes.push(q); this.ids.set(q.id, q); return q; }
  root(begin) { const n = this.add({ id: begin ? 'b' + this.nodes.length : 'root', begin }); return n; }
  branch(parent, pads, set, info = {}) { const n = this.add({ parent, pads, set, depth: parent.depth + pads.length, level: parent.level, keys: this.fresh, ...info }); this.fresh = []; this.post('node', n); return n; }
  // Puts the console at a node, also when its saved moment was thrown away. Getting there doesn't count as playing.
  goto(n) { const way = [], { frames } = this; while (!n.snap) { way.push(n); n = n.parent; } this.core.restore(n.snap); while (way.length) { const q = way.pop(); this.run(q); q.snap = this.core.snap(); } this.frames = frames; }
  run({ pads, set, clock }, from = 0, to = pads.length) { this.core.clock(clock); const cheat = pokes(set, this.core.poke); this.core.setCapture(0); for (let i = 0; i < to; i++) { if (i < from) continue; cheat(i); this.core.frame(pads[i] & 0xffff, pads[i] >>> 16, 1); this.frames++; } }

  // Everything pressed and changed from the first moment up to a node, and a way to go back to any frame of that.
  line(n, pads = [], set = []) { const way = []; for (let q = n; q; q = q.parent) way.push(q); const out = { pads: [], set: [], stops: [] }; for (const q of way.reverse()) { this.join(out, q.pads, q.set); out.stops.push([out.pads.length, q]); } this.join(out, pads, set); return out; }
  join(out, pads, set) { const at = out.pads.length; for (const p of pads) out.pads.push(p); for (const [a, b, c, v] of set) out.set.push([a + at, b + at, c, v]); }
  seek(line, at) { const [d, n] = line.stops.filter(([d, n]) => d <= at && n.snap).at(-1); this.core.restore(n.snap); this.run(line, d, at); }

  // One frame. Drawing is only switched on where the picture is looked at.
  step(p, look, warm) { this.core.setCapture(look || warm); this.core.frame(p & 0xffff, p >>> 16, look || warm ? 0 : 1); this.frames++; }
  // peek: only look, without counting what is new
  look(peek) {
    if (this.map && !peek && ++this.polls % 8 === 0) this.map.poll(this.core);
    this.buf = this.core.capture(this.buf); const c = new Capture(this.buf, this.core.layout), out = { news: 0, tiles: 0, sprites: 0, dark: true, set: new Set(), spr: '' }; this.c = c; if (!c.whole || !c.nsnap) return out;
    const pal = c.palette(112); out.dark = Math.max(...pal) < 40; let n = 0; out.blocks = [];
    for (let p = 0; p < 2; p++) {
      const list = bands(c, p), at = new Map(), cols = list.cols;
      for (const r of list) for (const q of r.row) {
        if (q.k) { n++; q.k = this.plain(c, q, c.lines[r.y * 16 + 1]); if (q.k) { out.set.add(q.k); const seen = this.tiles.get(q.k); if (!seen) { if (!out.dark) { if (!peek) { this.tiles.set(q.k, 1); this.fresh.push(q.k); this.map?.add(q.k, bytes(c, c.lines[r.y * 16 + 1], q.t)); } out.tiles++; } } } }
        // scenery in blocks of 4 by 4 tiles: a block that was never seen at its place means another part of the level
        const R = Math.floor(q.cell / cols), C = q.cell % cols, b = (R >> 2) * 64 + (C >> 2); let e = at.get(b); if (!e) at.set(b, e = { h: 0, n: 0, solid: 0, m: 0 }); const bit = 1 << ((R & 3) * 4 + (C & 3)); if (e.m & bit) continue; e.m |= bit; e.n++; if (q.k) { e.solid++; e.h = (e.h + mix((q.k % 4294967291) >>> 0, bit)) >>> 0; }
      }
      if (!out.dark) for (const [b, e] of at) if (e.n === 16 && e.solid > 2) out.blocks.push(mix(e.h, b * 2 + p + 1));
    }
    const now = []; for (const s of c.sprites()) { if (s.x <= -s.w * 8 || s.x >= c.w || s.y <= -s.h * 8 || s.y >= c.h) continue; const h = c.spriteHash(s); if (!h) continue; const k = h + s.w + s.h, seen = this.sprites.get(k); now.push(k); out.spr += s.x + ',' + s.y + ';'; if (!seen) { if (!out.dark) { if (!peek) { this.sprites.set(k, 1); this.fresh.push(k); if (this.map) for (let t = 0; t < s.w * s.h; t++) { const T = (s.tile + t) & 0x7ff; if (c.hash[T * 2]) this.map.add(tileKey(c.hash[T * 2], c.hash[T * 2 + 1]), bytes(c, 0, T)); } } out.sprites++; } } else this.sprites.set(k, seen + 1); }
    out.solid = n; if (out.set.size < 40) for (const h of now) out.set.add(h); out.news = out.tiles + out.sprites * 2; return out;
  }
  // Is this another part of the level? Remembers it.
  elsewhere(o) { const l = o.blocks?.filter(b => !this.places.has(b)) || []; if (l.length < 6) return 0; for (const b of l) { this.places.set(b, 1); this.fresh.push(b); } return 1; }

  // Some games draw stars into their background tiles. Such a tile is the one without the stars, not a new one.
  plain(c, q, snap) {
    let r = this.same.get(q.k); if (r !== undefined) return r; const o = snap * 0x10000 + q.t * 32, px = c.vram.slice(o, o + 32), dot = i => (i & 1 ? 15 : 240); r = q.k;
    if (fewDots(i => px[(i >> 3) * 4 + (((i & 7) >> 1) ^ 1)] & dot(i))) r = 0; const keys = []; for (let k = 0; k < 4; k++) { let h = 2166136261 ^ k; for (let i = 0; i < 8; i++) h = Math.imul(h ^ px[k * 8 + i], 16777619); keys.push(h); }
    if (r) search: for (const h of keys) for (const t of this.quarters.get(h) || []) if (fewDots(i => { const b = (i >> 3) * 4 + (((i & 7) >> 1) ^ 1); return (px[b] ^ t.px[b]) & dot(i); })) { r = t.k; break search; }
    if (r === q.k) for (const h of keys) { const l = this.quarters.get(h); if (!l) this.quarters.set(h, [{ k: r, px }]); else if (l.length < 12) l.push({ k: r, px }); }
    this.same.set(q.k, r); return r;
  }

  /* what to press ---------------------------------------------------------- */
  // Ways of playing. The ones that found something get more turns.
  plan() {
    const choose = (name, options) => { const h = this.habits[name] ??= options.map(() => [1, 1]), w = h.map(([g, n]) => Math.sqrt(g / n)), all = w.reduce((x, y) => x + y, 0); let r = this.rnd() * all, i = 0; while (i < w.length - 1 && (r -= w[i]) > 0) i++; this.used.push([h, i]); return options[i]; };
    this.used = []; const way = choose('way', ['wander', 'still', 'right', 'left', 'up', 'down', 'hold', 'menu', ...(this.like.length > 300 ? ['like', 'like', 'like'] : [])]), fire = choose('fire', ['none', 'a', 'b', 'c', 'mash', 'jump a', 'jump b', 'jump c', 'all']);
    if (way === 'like') { let at = 0, left = 0; return () => { if (left-- <= 0) { at = Math.floor(this.rnd() * this.like.length); left = 60 + Math.floor(this.rnd() * 240); } return this.like[at++ % this.like.length] || 0; }; }
    if (way === 'menu') { let p = 0, left = 0; return () => { if (left-- <= 0) { p = p ? 0 : this.pick([B.start, B.start, B.a, B.b, B.c, B.down, B.up, B.right, B.left]); left = p ? 5 : 12 + Math.floor(this.rnd() * 40); } return p; }; }
    let dir = 0, left = 0, press = 0, hold = 0; const main = { right: B.right, left: B.left, up: B.up, down: B.down }[way], tempo = 5 + Math.floor(this.rnd() * 12);
    return i => {
      if (left-- <= 0) { left = way === 'hold' ? 60 + this.rnd() * 200 : 8 + this.rnd() * 60; const r = this.rnd(); if (way === 'still' && r < 0.85) dir = 0; else dir = main && r < 0.75 ? main : [0, B.right, B.left, B.up, B.down, B.right | B.up, B.left | B.up, B.right | B.down, B.left | B.down][Math.floor(this.rnd() * 9)]; if (main && this.rnd() < 0.2) dir |= this.pick([B.up, B.down, B.left, B.right]); if ((dir & 3) === 3) dir &= ~2; if ((dir & 12) === 12) dir &= ~4; }
      if (fire === 'none') return dir; if (fire === 'mash') { if (i % tempo === 0) press = this.pick([0, B.a, B.b, B.c]); return dir | press; } if (fire === 'all') return dir | (i % tempo < tempo / 2 ? B.a | B.b | B.c : 0);
      const key = B[fire.at(-1)]; if (fire.startsWith('jump')) { if (hold-- <= 0) { press = press ? 0 : key; hold = press ? 4 + this.rnd() * 22 : 4 + this.rnd() * 40; } return dir | press; } return dir | (i % tempo < tempo / 2 ? key : 0);
    };
  }

  /* where to go on ---------------------------------------------------------- */
  // Every level gets its turn. Within a level, moments that nothing followed yet come first.
  choose() {
    const by = new Map(); for (const n of this.nodes) if ((n.snap || n.old) && !n.over) { const l = by.get(n.level); if (l) l.push(n); else by.set(n.level, [n]); } if (by.size > 1 && this.rnd() < 0.96) by.delete(0);
    const l = this.pick([...by.values()]); if (this.rnd() < 0.5) { let far = null; for (const n of l) if (!n.kids && !n.view?.dark && (!far || (n.visits - far.visits || far.depth - n.depth) < 0)) far = n; if (far) return far; } // half of the time: on from an end
    let best = null, top = -1; for (let i = 0; i < 40; i++) { const n = this.rnd() < 0.6 ? l[l.length - 1 - this.low(l.length)] : this.pick(l), v = (1 + Math.sqrt(n.gain)) / (1 + n.visits * 1.5 + n.kids) * (0.5 + this.rnd()); if (v > top) { top = v; best = n; } } return best;
  }
  // Keeps energy and the like from going down, once it is known where the game stores them.
  guard(set, i) { for (const g of this.keep) { const v = this.core.byte(g.a); if (g.v !== undefined && v < g.v) { this.core.poke(g.a, g.v); set.push([i, i + 1, g.a, g.v]); } else g.v = v; } }
  // One attempt from one saved moment. Returns how much was new.
  attempt(from = this.choose()) {
    from.visits++; this.goto(from); let node = from, pads = [], set = [], quiet = 0, total = 0, owed = 0, last = null, load = null, cut = 0, all = [], every = []; const press = this.plan(); let patience = 240 + this.low(1200); for (const g of this.keep) g.v = undefined; this.shown = from.view; this.fresh = [];
    for (let i = 0; quiet < patience && i < 5000; i++) {
      if (this.keep.length) { const n = set.length; this.guard(set, pads.length); for (const q of set.slice(n)) every.push([all.length, all.length + 1, q[2], q[3]]); }
      const p = press(i), look = i % LOOK === LOOK - 1; this.step(p, look, i % LOOK === LOOK - 2); pads.push(p); all.push(p); quiet++; if (!look) continue;
      const o = this.look(), fresh = this.elsewhere(o);
      if (last && !last.dark && (o.dark || other(last, o))) { cut ||= i; patience = Math.min(patience, 260); if (!this.keep.length && i > 150) this.ends.push({ from, pads: all.slice(), at: i }); }
      // out of the dark with another picture: something was loaded
      if (cut) load = null; if (load) load.time++; if (!o.dark && o.set.size > 4) { if (this.shown && other(this.shown, o) && cut && o.set.size > 12) load = this.load({ from, pads: all.slice(), set: every.slice(), cut, view: o }); this.shown = o; cut = 0; } last = o;
      const v = o.news + fresh; if (v) { quiet = 0; total += v; owed += v; }
      // black screens and pictures that are still changing are bad places to start from
      if (owed && !o.dark && (pads.length > 24 || o.news > 20)) { node = this.branch(node, pads, set, { gain: owed, view: o }); pads = []; set = []; owed = 0; }
    }
    for (let q = from, w = 0.25; q && w > 0.01; q = q.parent, w /= 2) q.gain = q.gain * (1 - w) + total * w;
    for (const [h, i] of this.used) { h[i][0] += Math.min(40, total) / 10; h[i][1]++; if (h[i][1] > 60) { h[i][0] /= 2; h[i][1] /= 2; } }
    this.trim(); return total;
  }
  load(l) { const was = this.loads.find(q => !other(q.view, l.view)); if (was) return was; this.loads.push({ ...l, time: 0 }); return this.loads.at(-1); }

  /* energy, time and lives --------------------------------------------------- */
  // The best places to look for energy: long stretches of play that ended suddenly, from different moments.
  deaths() { const by = new Map(); for (const e of this.ends) { const o = by.get(e.from); if (!o || e.at > o.at) by.set(e.from, e); } return [...by.values()].sort((a, b) => Math.min(b.at, 900) * b.from.depth - Math.min(a.at, 900) * a.from.depth); }
  // Energy goes down in nearly every one of them, and may jump back to full once a life is lost. So let the endings
  // vote, and then see with which of these the game goes on when they can't go down.
  async huntLife(frames) {
    const end = this.frames + frames, late = () => this.stop || this.frames > end, l = this.deaths().filter(e => e.at < 1600).slice(0, 10), votes = new Map(); for (const e of l) { await this.breathe(); if (late()) return false; for (const [a, k] of this.falls(e)) { const v = votes.get(a) || { a, k: 0, in: [] }; v.k += Math.min(k, 6); v.in.push(e); votes.set(a, v); } }
    const best = [...votes.values()].filter(v => v.in.length > 1).sort((a, b) => b.in.length - a.in.length || b.k - a.k).slice(0, 72);
    for (const e of l) for (let i = 0; i < best.length; i += 8) {
      const some = best.slice(i, i + 8).filter(v => v.in.includes(e) && !v.no); if (!some.length) continue; await this.breathe(); if (late()) return false; if (!this.lasts(e, some.map(v => v.a))) continue;
      for (const v of some) { await this.breathe(); if (late()) return false; if (!this.lasts(e, [v.a])) continue; let yes = 0, n = 0; for (const x of v.in) { if (x === e || n === 5) continue; n++; if (this.lasts(x, [v.a])) yes++; await this.breathe(); } if (yes >= 2 && yes >= n * 0.5) { this.know(v.a); return true; } v.no = true; }
    }
    this.ends = []; return false;
  }
  know(a) { if (!this.keep.some(g => g.a === a)) this.keep.push({ a }); this.ends = []; }
  // The bytes that only went down, apart from one jump back up, and in how many steps.
  falls({ from, pads, at }) {
    const { core } = this, rams = [], list = []; this.goto(from); for (let i = 0; i <= at; i++) { if (i % 8 === 0) rams.push(core.ram()); this.step(pads[i]); } const n = rams.length - 2; if (n < 6) return list;
    for (let a = 0; a < 0xff00; a++) { let v = rams[0][a], k = 0, up = 0, low = v; for (let i = 1; i <= n && k >= 0; i++) { const w = rams[i][a]; if (w > v) { if (up++ || !k) k = -1; } else if (w < v) { k++; if (w < low) low = w; } v = w; } if (k > 0 && k <= Math.max(3, n * 0.6) && low < 16) list.push([a, k]); } return list;
  }
  // Does the game go on past the moment where it ended, when these can't go down?
  lasts({ from, pads, at }, list) {
    const { core } = this, long = Math.round(at * 1.8) + 400, seed = this.seed; this.goto(from); this.seed = at; const more = this.plan(); let prev = null, moved = 0, ok = true; const v = list.map(a => core.byte(a));
    for (let i = 0; i < long && ok; i++) { list.forEach((a, k) => { const w = core.byte(a); if (w < v[k]) core.poke(a, v[k]); else v[k] = w; }); const look = i % 16 === 15; this.step(i < pads.length ? pads[i] : more(i), look, i % 16 === 14); if (!look) continue; const o = this.look(true); if (prev && !prev.dark && (o.dark || other(prev, o))) ok = false; if (prev && o.spr !== prev.spr && i > at) moved++; prev = o; }
    this.seed = seed; return ok && moved > (long - at) / 16 * 0.3;
  }

  /* levels --------------------------------------------------------------------- */
  // While a level loads, the game reads its number. Try every small number it reads there, and see which one brings
  // up another level. part, parts: several explorers divide the numbers between them.
  async numbers({ from, pads, cut, set }, last, part, parts) {
    const { core } = this, line = this.line(from, pads, set), end = line.pads.length, dark = end - pads.length + cut, first = new Set(), stops = [...new Set([dark - 40, dark, (dark + end) >> 1, end - 30, dark - 200, dark - 500])].filter(a => a >= 0 && a < end - 4); let best = null;
    const show = tries => { for (let k = 0; k < 24 * tries; k++) { this.step(0, k % 24 === 23, k % 24 === 22); if (k % 24 === 23) { const o = this.look(true); if (!o.dark && o.set.size > 20) return o; } } return null; };
    this.seek(line, end); const base = show(6), grain = base && seams(this.c); if (!base) return null; const fine = o => o && o.set.size > 40 && seams(this.c) > grain * 0.9;
    for (const at of stops) {
      this.seek(line, at); const s = core.snap(), r0 = core.ram(); core.log(2); this.run(line, at, end); const used = core.ramLog(), r1 = core.ram(); core.log(this.map ? 1 : 0); const list = [];
      for (let a = 0; a < 0xff00; a++) if (used[a] & 1 && r0[a] < 64 && !first.has(a)) { first.add(a); list.push([a, (r0[a] === r1[a] ? 0 : 2) + (r0[a] < 16 ? 0 : 1)]); } list.sort((x, y) => x[1] - y[1]); list.length = Math.min(list.length, 500);
      const given = (a, v) => { core.restore(s); core.poke(a, v); this.run(line, at, end); return show(6); };
      for (const [k, [a]] of list.entries()) {
        if (k % parts !== part) continue;
        await this.breathe(); if (this.stop || this.frames > last) return best; const v = r0[a], o = given(a, v + 1); if (!fine(o) || !other(base, o)) continue;
        const seen = [{ v, set: base.set }]; let miss = 0; for (let w = 0; w < 64 && miss < 4; w++) { if (w === v) continue; const q = given(a, w); if (fine(q) && seen.every(k => other(k, q))) { seen.push({ v: w, set: q.set }); miss = 0; } else if (w > v) miss++; }
        if (seen.length > (best?.values.length || 2)) best = { a, at, base: v, values: seen.map(q => q.v).sort((x, y) => x - y), pads: line.pads.slice(0, end), set: line.set.filter(q => q[0] < end) };
      }
      if (best) return best;
    }
    return null;
  }
  // Starts exploring from every level that was found. Every explorer calls these nodes the same.
  openLevels({ a, at, base, values, pads, set }) {
    if (this.levels) return; this.levels = values.length; const root = this.ids.get('root'); values.forEach((v, i) => { const p = [...pads, ...Array(30).fill(0)], s = [...set, [at, at + 1, a, v]]; this.goto(root); this.run({ pads: p, set: s }); this.fresh = []; this.branch(root, p, s, { id: 'level' + v, gain: 30, level: i + 1 }); });
    for (const n of this.nodes) if (!n.level && n.depth >= pads.length) n.level = values.indexOf(base) + 1;
  }

  /* a person playing --------------------------------------------------------------- */
  // Goes along with what somebody plays, in pieces of the same length for every explorer.
  follow(pads, set, begin, clock) {
    if (begin) { const { core } = this; core.restore(this.ids.get('root').snap); if (begin.sram) core.setSram(begin.sram); if (begin.state) core.load(begin.state); this.at = this.root(begin); }
    else this.at ??= this.ids.get('root');
    this.goto(this.at); this.core.clock(clock); const cheat = pokes(set, this.core.poke); this.fresh = []; this.shown = null; let last = null; pads.forEach((p, i) => { cheat(i); const look = i % LOOK === LOOK - 1; this.step(p, look, i % LOOK === LOOK - 2); if (look) { last = this.look(); this.elsewhere(last); } if (p) this.like.push(p & 0xffff); });
    this.at = this.branch(this.at, pads, set, { id: 'you' + (this.yours = (this.yours || 0) + 1), user: true, view: last, gain: 5, ...(clock ? { clock } : {}) }); this.trim();
  }
  // Takes up what was found on another day: the pieces, and the names of everything that is known already. Exploring is
  // always done at the speed of the console, so it doesn't go on from what was played at another one.
  resume(segs, known) { const l = segs.map(s => { const pads = Array.from({ length: s.pads.length / 2 }, (_, i) => s.pads[i * 2] | s.pads[i * 2 + 1] << 16); return pads; }), at = []; segs.forEach((s, i) => { if (s.begin || s.clock || (s.from >= 0 && !at[s.from])) return; const parent = s.from >= 0 ? at[s.from] : this.ids.get('root'); at[i] = this.add({ id: 's' + i, parent, pads: l[i], set: s.set || [], snap: null, old: true, depth: parent.depth + l[i].length, level: s.level || 0, gain: 1 }); }); for (const k of known.keys) (typeof k === 'string' ? this.sprites : this.tiles).set(k, 1); for (const k of known.places) this.places.set(k, 1); this.levels = known.levels || 0; for (const a of known.keep || []) this.know(a); }

  /* all together ------------------------------------------------------------------------ */
  /* rounds ------------------------------------------------------------------------ */
  // What this explorer has to offer to a search by all of them, told from the moment the console is switched on.
  leads() {
    const full = q => { const l = this.line(q.from, q.pads, q.set); return { pads: l.pads.slice(0, q.from.depth), set: l.set, rest: q.pads }; };
    return { ends: this.deaths().filter(e => e.at < 1600).slice(0, 6).map(e => ({ ...full(e), at: e.at })), loads: this.loads.map((q, k) => [q, k]).filter(([q]) => q.time > 20).sort(([a], [b]) => b.time - a.time).slice(0, 3).map(([q]) => ({ ...full(q), cut: q.cut, time: q.time, look: [...q.view.set] })) };
  }
  start({ pads, set }) { return { parent: this.ids.get('root'), pads, set: set.filter(q => q[0] < pads.length), snap: null, depth: pads.length }; }
  // One job of a round: playing for a number of frames, or looking for energy or levels with at most that many.
  async work(job, frames, { ends, load, part, parts }) {
    this.stop = false;
    if (job === 'life') { this.ends = ends.map(e => ({ from: this.start(e), pads: e.rest, at: e.at })); return await this.huntLife(frames) ? { life: this.keep[0].a } : {}; }
    if (job === 'levels') return { levels: await this.numbers({ from: this.start(load), pads: load.rest, cut: load.cut, set: load.set.filter(q => q[0] >= load.pads.length).map(([a, b, c, v]) => [a - load.pads.length, b - load.pads.length, c, v]) }, this.frames + frames, part, parts) };
    const end = this.frames + frames; while (this.frames < end && !this.stop) { this.attempt(); this.post('attempt', 1); await this.breathe(); } this.core.forget(); return {};
  }

  // Saved moments are the only thing that takes memory; the least useful ones go first. They can still be replayed.
  trim(most = 260) { const l = this.nodes.filter(n => n.snap); if (l.length <= most) return; l.sort((a, b) => a.gain / (1 + a.visits) - b.gain / (1 + b.visits)); for (const n of l.slice(0, l.length - most + 60)) if (n.parent) { n.snap = null; n.old = false; } }
}

// A tile's 32 bytes as they stand in the cartridge.
const bytes = (c, snap, t) => { const o = snap * 0x10000 + t * 32, px = new Uint8Array(32); for (let i = 0; i < 32; i++) px[i] = c.vram[o + (i ^ 1)]; return px; };
// Two pictures with next to nothing in common.
export const other = (a, b) => { const [s, l] = a.set.size < b.set.size ? [a.set, b.set] : [b.set, a.set]; if (l.size < 12) return false; let n = 0; for (const k of s) if (l.has(k)) n++; return n < Math.max(4, l.size * 0.25); };
// How well neighbouring tiles go together: is the step from one tile to the next as smooth as steps inside a tile?
// It is in real backgrounds, and it isn't when random memory is shown as one.
export function seams(c) {
  let same = 0, all = 0, in1 = 0, in2 = 0; const eq = (n, a, b, x1, y1, x2, y2) => { const f = (q, x, y) => c.pixel(n, q.t, q.fl & 1 ? 7 - x : x, q.fl & 2 ? 7 - y : y); return f(a, x1, y1) === f(b, x2, y2); };
  for (let p = 0; p < 2; p++) { let up = null; for (const b of bands(c, p)) { const n = c.lines[b.y * 16 + 1], row = new Map(b.row.map(q => [q.i, q]));
    for (const q of b.row) { if (!q.k) continue; const r = row.get(q.i + 1), d = up?.get(q.i); if (r?.k && (r.k !== q.k || r.fl !== q.fl)) for (let y = 1; y < 8; y += 2) { all++; if (eq(n, q, r, 7, y, 0, y)) same++; in1 += 2; if (eq(n, q, q, 6, y, 7, y)) in2++; if (eq(n, r, r, 0, y, 1, y)) in2++; }
      if (d?.k && (d.k !== q.k || d.fl !== q.fl)) for (let x = 1; x < 8; x += 2) { all++; if (eq(n, d, q, x, 7, x, 0)) same++; in1 += 2; if (eq(n, d, d, x, 6, x, 7)) in2++; if (eq(n, q, q, x, 0, x, 1)) in2++; } }
    up = row; } }
  return all < 40 || !in2 ? 0 : same / all / (in2 / in1);
}
