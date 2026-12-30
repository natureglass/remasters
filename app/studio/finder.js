// Leads the helpers. Keeps the list of everything that was found, and works out how much of the game that is.
import { RomMap } from './rommap.js';
import { prune } from './tree.js';
import { other } from './explore.js';

// Exploring goes in rounds. A round is always the same work: four explorations with fixed seeds, that each play for a
// fixed number of frames and tell each other in between how to keep the energy up and how to get into other levels.
// So the same ROM gives the same finds for everybody, however fast the computer is and however many helpers it has.
// Changing anything about it changes the sheets of games that have no starter yet, so then ROUNDS goes up as well.
export const ROUNDS = 1;
const LANES = 4, PLAN = [['play', 12000], ['hunt', 0], ['play', 14000], ['hunt', 1], ['play', 14000]], MOST = 25000;

export class Finder extends EventTarget {
  // make(): a new helper with call(job, data), send(job), listen(f) and close(). found: { known, segs } of before.
  constructor({ make, wasm, rom, region = 0, helpers = 1, found, plan = PLAN }) {
    super(); Object.assign(this, { make, wasm, rom, region, plan, most: Math.min(LANES, helpers), known: found?.known, segs: found?.segs || [] }); this.helpers = []; this.lanes = []; this.map = new RomMap(rom, { index: false }); this.reset(); this.curve = [...this.known?.curve || []];
    this.life = this.known?.keep?.[0]; this.levels = this.known?.levels || 0; if (this.known?.rom) this.map.open(this.known.rom); this.start = this.keys.size; this.doing = null;
  }
  reset() { const k = this.known; this.nodes = new Map(); this.keys = new Set(k?.keys); this.places = new Set(k?.places); this.visited = new Map(k?.visited); this.sprites = [...this.keys].filter(k => typeof k === 'string').length; }
  async helper(i) { this.helpers[i] ??= (() => { const w = this.make(); w.listen(m => this.hear(m)); return { w, ready: w.call('open', { wasm: this.wasm, rom: this.rom, region: this.region, known: this.known, main: i === 0 }) }; })(); await this.helpers[i].ready; return this.helpers[i].w; }
  hear(m) {
    if (m.node) { (this.lanes[m.lane] ??= []).push(m.node); this.node(m.node); if (m.node.user && this.nodes.get(m.node.id).good) this.news = true; /* only when it shows something new */ } if (m.frames !== undefined && this.at) this.at[m.lane] = m.frames; if (m.attempt) this.curve.push(this.sprites); if (m.map) this.map.merge(m.map);
    if (m.picture) this.dispatchEvent(new CustomEvent('picture', { detail: m.picture })); if (m.progress !== undefined) this.dispatchEvent(new CustomEvent('progress', { detail: m.progress }));
    if (!this.told) this.told = setTimeout(() => { this.told = null; this.dispatchEvent(new Event('change')); }, 250);
  }
  // A piece is worth keeping when it shows something that no other piece has shown yet.
  node(n) {
    if (this.nodes.has(n.id)) return; let good = false, more = 0; for (const k of n.keys) if (typeof k === 'string' || k > 0xffffffff) { if (!this.keys.has(k)) { this.keys.add(k); if (typeof k === 'string') this.sprites++; good = true; } } else if (!this.places.has(k)) { this.places.add(k); more++; }
    n.good = good || more > 5; this.nodes.set(n.id, n); if (n.level) this.visited.set(n.level, (this.visited.get(n.level) || 0) + 1);
  }
  // Goes along with somebody who plays.
  async follow(pieces) { const w = await this.helper(0); if (!this.followed) { this.followed = true; await w.call('lane', { i: 0, seed: 1, segs: this.segs, known: this.known }); } await w.call('follow', { pieces }); }
  // n: which round this is. like: how somebody played, to do it a bit like them. Gives false when it was stopped.
  async round(n, { like } = {}) {
    const { known, segs } = this, lanes = Array.from({ length: LANES }, (_, i) => i), on = async (i, call, d) => { const w = await this.helper(i % this.most); return this.over ? null : w.call(call, { i, ...d }); }, each = f => Promise.all(lanes.map(f)); this.over = false; this.at = lanes.map(() => 0); this.done = 0; this.running = true;
    try {
      await each(i => on(i, 'lane', { seed: 7 + i * 1000003 + n * 77, segs, known, like }));
      let tried = []; for (const [job, v] of this.plan) {
        let jobs; this.doing = 'play'; if (job === 'play') jobs = lanes.map(() => ({ job, frames: v })); else {
          // one looks for the energy counter, the others divide the search for a way into the other levels
          if (n > 2) continue; const leads = await each(i => on(i, 'leads')); if (this.over) return false; const ends = leads.flatMap(l => l.ends).sort((a, b) => Math.min(b.at, 900) * b.pads.length - Math.min(a.at, 900) * a.pads.length).slice(0, 10), view = l => ({ set: new Set(l.look) });
          const load = this.levels ? null : leads.flatMap(l => l.loads).sort((a, b) => b.time - a.time).find(l => tried.every(t => other(view(t), view(l)))), life = this.life === undefined && ends.length > 3; if (load) tried.push(load); const at = life ? 1 : 0;
          jobs = lanes.map(i => life && i === 0 ? { job: 'life', frames: MOST, ends } : load ? { job: 'levels', frames: MOST, load, part: i - at, parts: LANES - at } : null); this.doing = life && load ? 'both' : life ? 'life' : load ? 'levels' : 'play';
        }
        this.part = { base: [...this.at], size: i => jobs[i]?.frames || 0 }; const got = await each(i => jobs[i] && on(i, 'work', jobs[i])); if (this.over) return false; this.done += lanes.reduce((a, i) => a + this.part.size(i), 0); this.part = null;
        const life = got.find(g => g?.life !== undefined)?.life, levels = got.map(g => g?.levels).filter(Boolean).sort((a, b) => b.values.length - a.values.length)[0]; if (life !== undefined) this.life = life; if (levels) this.levels = levels.values.length; if (life !== undefined || levels) await each(i => on(i, 'share', { life, levels }));
      }
      // what came in first differs from time to time, so go over it once more in a fixed order
      const all = this.lanes; this.reset(); for (const l of all) for (const q of l || []) this.node(q); this.news = true; return !this.over;
    } finally { this.running = false; }
  }
  // Takes over what was found elsewhere in the meantime.
  learn(k) { for (const q of k.keys) if (!this.keys.has(q)) { this.keys.add(q); if (typeof q === 'string') this.sprites++; } for (const q of k.places) this.places.add(q); for (const [l, n] of k.visited) this.visited.set(l, Math.max(n, this.visited.get(l) || 0)); if (k.curve.length > this.curve.length) this.curve = [...k.curve]; this.map.merge(k.rom); this.life ??= k.keep[0]; this.levels = Math.max(this.levels, k.levels); }
  stop() { this.over = true; this.helpers.forEach(h => h.w.send('stop')); }
  // how far the round is, from 0 to 1
  get progress() { const all = this.plan.reduce((a, [job, v]) => a + (job === 'play' ? v : MOST) * LANES, 0), now = !this.part ? 0 : this.at.reduce((a, f, i) => a + Math.max(0, Math.min(this.part.size(i), f - this.part.base[i])), 0); return Math.min(0.99, (this.done + now) / all); }
  // Everything worth keeping, as pieces that refer to each other by number.
  pieces() {
    const list = this.segs.map(s => ({ ...s })), at = new Map(list.map((s, i) => ['s' + i, i]));
    for (const n of this.nodes.values()) { const from = n.parent === 'root' || n.begin && !this.nodes.has(n.parent) && !at.has(n.parent) ? -1 : at.get(n.parent); if (from === undefined) continue; const pads = new Uint16Array(n.pads.length * 2); n.pads.forEach((v, i) => { pads[i * 2] = v; pads[i * 2 + 1] = v >>> 16; }); at.set(n.id, list.push({ from, pads, set: n.set, ...(n.clock ? { clock: n.clock } : {}), level: n.level, good: n.good, node: n, ...(n.firsts ? { firsts: n.firsts } : {}), ...(from < 0 && n.begin ? { begin: n.begin } : {}) }) - 1); }
    return prune(list, s => s.good);
  }
  // Sorts out what is in the new pieces. scenes: the maps that are known already
  async collect(scenes = []) {
    const segs = this.pieces(); let w, scan; this.news = false; scenes = scenes.filter(s => s.px && s.map).map(({ plane, w, h, map, tiles, px }) => ({ plane, w, h, map, tiles, px }));
    if (!this.followed) { for (const h of this.helpers.splice(1)) h.w.close(); w = await this.helper(0); } else { w = this.sorter = this.make(); w.listen(m => this.hear(m)); await w.call('open', { wasm: this.wasm, rom: this.rom, region: this.region }); } // the other one stays with the player
    try { scan = await w.call('scan', { segs, scenes }); } finally { if (this.followed) w.close(); else this.close(); } if (!scan) return null;
    segs.forEach((s, i) => { s.firsts = scan.firsts[i]; if (s.node) s.node.firsts = s.firsts; delete s.node; }); return { scan, segs, known: this.save() };
  }
  save() { const s = this.status(); return { share: Math.max(1, Math.round((s.levels ? (s.graphics + s.visited / s.levels) / 2 : s.graphics) * 100)), keys: [...this.keys], places: [...this.places], curve: this.curve.filter((_, i, l) => i % Math.ceil(l.length / 400) === 0), rom: this.map.save(), keep: this.life === undefined ? [] : [this.life], levels: this.levels, visited: [...this.visited] }; }
  close() { this.over = true; this.sorter?.close(); this.helpers.forEach(h => h.w.close()); this.helpers = []; }
  // How much of the game was found, as far as that can be told.
  status() {
    const r = this.map.result(); const c = this.curve, half = c[c.length >> 1], s = c.at(-1); /* how many pictures there are in the end, going by how fast new ones still turn up */
    const seen = [...this.visited].filter(([, n]) => n >= 6).length; return { ...r, sprites: this.sprites, moves: c.length > 150 && half > 10 ? Math.min(0.99, Math.max(0.05, 2 - s / half)) : null, levels: this.levels, visited: Math.min(this.levels, seen), screens: Math.round(this.places.size / 90), found: this.keys.size, fresh: this.keys.size - this.start, doing: this.running ? this.doing : null, life: this.life !== undefined };
  }
}
// The real thing, for a browser.
export function browserHelper() {
  const w = new Worker(new URL('./helper.js', import.meta.url), { type: 'module' }), calls = new Map(); let n = 0, f = () => {};
  w.onmessage = ({ data }) => { const c = calls.get(data.id); if (!c) return f(data); calls.delete(data.id); data.error ? c.no(new Error(data.error)) : c.yes(data.ok); };
  return { call: (call, d = {}) => new Promise((yes, no) => { calls.set(++n, { yes, no }); w.postMessage({ id: n, call, ...d }); }), send: call => w.postMessage({ call }), listen: g => { f = g; }, close: () => { w.terminate(); for (const c of calls.values()) c.yes(null); calls.clear(); } };
}
