// Leads the helpers: one that follows the player, and more of them for exploring. Keeps the list of everything that
// was found, and works out how much of the game that is.
import { RomMap } from './rommap.js';
import { prune } from './tree.js';

export class Finder extends EventTarget {
  // make(): a new helper with call(job, data), send(job, data), listen(f) and close()
  constructor({ make, wasm, rom, region = 0, helpers = 1, found }) {
    super(); Object.assign(this, { make, wasm, rom, region, most: helpers }); this.helpers = []; this.nodes = new Map(); this.keys = new Set(found?.known.keys); this.places = new Set(found?.known.places); this.curve = [...found?.known.curve || []]; this.sprites = [...this.keys].filter(k => typeof k === 'string').length; this.map = new RomMap(rom, { index: false }); this.maps = [];
    this.life = found?.known.keep?.[0]; this.levels = found?.known.levels || 0; this.visited = new Map(found?.known.visited); this.known = found?.known; this.segs = found?.segs || []; if (this.known?.rom) this.map.open(this.known.rom); this.doing = null; this.fresh = 0; this.played = 0;
  }
  async helper(i) {
    if (this.helpers[i]) return this.helpers[i].ready; const w = this.make(), h = this.helpers[i] = { w }; w.listen(m => this.hear(m, i));
    h.ready = w.call('open', { wasm: this.wasm, rom: this.rom, region: this.region, name: 'x' + i + (this.known?.sessions || 0), seed: 7 + i * 1000003 + (this.known?.sessions || 0) * 77, known: this.known, segs: this.segs, main: i === 0 }).then(() => { if (this.life !== undefined) w.send('hear', { life: this.life }); if (this.found) w.send('hear', { levels: this.found }); return h; }); return h.ready;
  }
  hear(m, i) {
    if (m.node) this.node(m.node); if (m.attempt) this.curve.push(this.sprites);
    if (m.found) { if (m.found.life !== undefined && this.life === undefined) { this.life = m.found.life; this.share(i, m.found); } if (m.found.levels && !this.found) { this.found = m.found.levels; this.levels = m.found.levels.values.length; this.share(i, m.found); } }
    if (m.map) { this.map.merge(m.map); this.late = Date.now(); } if (m.doing) { this.doings ??= []; this.doings[i] = m.doing; } if (m.picture) this.dispatchEvent(new CustomEvent('picture', { detail: m.picture })); if (m.progress !== undefined) this.dispatchEvent(new CustomEvent('progress', { detail: m.progress }));
    if (!this.told) this.told = setTimeout(() => { this.told = null; this.dispatchEvent(new Event('change')); }, 250);
  }
  share(i, d) { this.helpers.forEach((h, k) => { if (k !== i) h.w.send('hear', d); }); }
  // A piece is worth keeping when it shows something that no other helper has found yet.
  node(n) {
    if (this.nodes.has(n.id)) return; let good = false, more = 0; for (const k of n.keys) if (typeof k === 'string' || k > 0xffffffff) { if (!this.keys.has(k)) { this.keys.add(k); if (typeof k === 'string') this.sprites++; this.fresh++; this.at = Date.now(); good = true; } } else if (!this.places.has(k)) { this.places.add(k); more++; }
    n.good = good || more > 5; if (n.good) this.news = true; this.nodes.set(n.id, n); if (n.level) this.visited.set(n.level, (this.visited.get(n.level) || 0) + 1); if (n.user) this.played += n.pads.length;
  }
  async follow(pieces) { await this.helper(0); await Promise.all(this.helpers.map(h => h.ready.then(() => h.w.call('follow', { pieces })))); }
  async explore() {
    if (this.running) return this.running; this.began = this.at = Date.now(); this.start = this.fresh; const all = Array.from({ length: this.most }, (_, i) => this.helper(i).then(h => h.w.call('explore')));
    // it ends by itself when nothing new turned up for a while
    const watch = setInterval(() => { const t = Date.now(); if (t - this.at > 60000 && t - this.began > 150000 || t - this.began > 15 * 60000) this.stop(); }, 1000);
    this.running = Promise.all(all).finally(() => { clearInterval(watch); this.running = null; this.ended = Date.now(); }); return this.running;
  }
  stop() { this.helpers.forEach(h => h.w.send('stop')); return this.running; }
  // Everything worth keeping, as pieces that refer to each other by number.
  pieces() {
    const list = this.segs.map(s => ({ ...s })), at = new Map(list.map((s, i) => ['s' + i, i])), todo = [...this.nodes.values()], wait = [];
    for (const n of todo) { const from = n.parent === 'root' || n.begin && !this.nodes.has(n.parent) && !at.has(n.parent) ? -1 : at.get(n.parent); if (from === undefined) { wait.push(n); continue; } const pads = new Uint16Array(n.pads.length * 2); n.pads.forEach((v, i) => { pads[i * 2] = v; pads[i * 2 + 1] = v >>> 16; }); at.set(n.id, list.push({ from, pads, set: n.set, level: n.level, good: n.good, ...(from < 0 && n.begin ? { begin: n.begin } : {}) }) - 1); }
    return prune(list, s => s.good);
  }
  async collect() { const segs = this.pieces(); for (const h of this.helpers.splice(1)) h.w.close(); const h = await this.helper(0), scan = await h.w.call('scan', { segs }); h.w.close(); this.helpers = []; if (!scan) return null; segs.forEach((s, i) => { s.firsts = scan.firsts[i]; }); this.segs = segs; this.news = false; this.nodes = new Map(); this.known = this.save(); return { scan, segs, known: this.known }; }
  save() { const s = this.status(); return { share: Math.max(1, Math.round((s.levels ? (s.graphics + s.visited / s.levels) / 2 : s.graphics) * 100)), keys: [...this.keys], places: [...this.places], curve: this.curve.filter((_, i, l) => i % Math.ceil(l.length / 400) === 0), rom: this.map.save(), keep: this.life === undefined ? [] : [this.life], levels: this.levels, visited: [...this.visited], sessions: (this.known?.sessions || 0) + 1 }; }
  close() { this.helpers.forEach(h => h.w.close()); this.helpers = []; }
  // How much of the game was found, as far as that can be told.
  status() {
    const r = this.map.result(); const c = this.curve, half = c[c.length >> 1], s = c.at(-1); /* how many pictures there are in the end, going by how fast new ones still turn up */
    const seen = [...this.visited].filter(([, n]) => n >= 6).length; return { ...r, sprites: this.sprites, moves: c.length > 150 && half > 10 ? Math.min(0.99, Math.max(0.05, 2 - s / half)) : null, levels: this.levels, visited: Math.min(this.levels, seen), screens: Math.round(this.places.size / 90), pieces: this.nodes.size + this.segs.length, found: this.keys.size, fresh: this.fresh - (this.start || 0), doing: this.running ? (this.doings || []).find(d => d !== 'play') || 'play' : null, life: this.life !== undefined };
  }
}
// The real thing, for a browser.
export function browserHelper() {
  const w = new Worker(new URL('./helper.js', import.meta.url), { type: 'module' }), calls = new Map(); let n = 0, f = () => {};
  w.onmessage = ({ data }) => { const c = calls.get(data.id); if (!c) return f(data); calls.delete(data.id); data.error ? c.no(new Error(data.error)) : c.yes(data.ok); };
  return { call: (job, d = {}) => new Promise((yes, no) => { calls.set(++n, { yes, no }); w.postMessage({ id: n, job, ...d }); }), send: (job, d = {}) => w.postMessage({ job, ...d }), listen: g => { f = g; }, close: () => w.terminate() };
}
