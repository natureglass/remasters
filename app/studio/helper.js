// Works on a game in the background, with an emulator of its own: follows what somebody plays, explores by itself
// and looks through everything that was found.
import { createCore } from '../core.js';
import { Capture } from '../capture.js';
import { Explorer } from './explore.js';
import { RomMap } from './rommap.js';
import { Scan } from './scan.js';
import { walk } from './tree.js';

export class Helper {
  constructor(post) { this.post = post; this.queue = []; this.last = 0; this.shown = 0; this.mapped = 0; }
  async open({ wasm, rom, region, name, seed, known, segs, main }) {
    this.core = await createCore(wasm); this.rom = rom; this.region = region; this.main = main; this.core.start(rom, 48000, region); this.map = new RomMap(rom); if (known?.rom) this.map.open(known.rom);
    this.e = new Explorer(this.core, { seed, name, map: this.map, post: (k, v) => this.tell(k, v), breathe: () => this.breathe() }); if (segs?.length) this.e.resume(segs, known);
  }
  tell(kind, v) {
    if (kind === 'node') { if (v.user && !this.main) return; const { id, parent, pads, set, level, keys, user, begin } = v; return this.post({ node: { id, parent: parent.id, begin: parent.begin, pads: Uint32Array.from(pads), set, level, keys, user } }); }
    this.post({ [kind]: v });
  }
  // Lets messages in every now and then, and shows what is going on.
  async breathe() {
    const now = Date.now(); if (now - this.last < 40) return; this.last = now; if (this.main && now - this.shown > 300 && this.e.c?.w) { this.shown = now; this.picture(this.e.c); } if (now - this.mapped > 2500) { this.mapped = now; this.post({ map: this.map.save() }); }
    await new Promise(r => setTimeout(r)); while (this.queue.length && !this.busy) { this.busy = true; const f = this.queue.shift(), keep = this.core.snap(); await f(); this.core.restore(keep); this.busy = false; }
  }
  picture(c) { if (Math.max(...c.palette(112)) < 60) return; const w = 160, h = c.h >> 1, o = new Uint8ClampedArray(w * h * 4), k = c.w / w; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * 2 * 320 + Math.floor(x * k)) * 4, d = (y * w + x) * 4; o[d] = c.screen[i + 2]; o[d + 1] = c.screen[i + 1]; o[d + 2] = c.screen[i]; o[d + 3] = 255; } this.post({ picture: { w, h, px: o } }); }
  async follow({ pieces }) {
    const go = () => { for (const { pads, set, begin } of pieces) for (let i = 0; i < pads.length || (i === 0 && begin); i += 120) this.e.follow([...pads.slice(i, i + 120)], set.filter(s => s[0] >= i && s[0] < i + 120).map(s => [s[0] - i, s[1] - i, s[2], s[3]]), i ? null : begin); };
    if (this.exploring) this.queue.push(go); else { go(); this.map.poll(this.core); this.post({ map: this.map.save() }); if (this.main && this.e.c?.w) this.picture(this.e.c); }
  }
  async explore() { if (this.exploring) return; this.exploring = true; try { await this.e.explore(); this.map.poll(this.core); this.post({ map: this.map.save() }); } finally { this.exploring = false; } }
  stop() { if (this.e) this.e.stop = true; this.halt = true; }
  hear({ life, levels }) { const e = this.e; if (!e) return; if (life !== undefined) this.queue.push(() => e.know(life)); if (levels) this.queue.push(() => e.openLevels(levels)); if (!this.exploring) while (this.queue.length) this.queue.shift()(); }
  // Looks at every frame of the pieces and sorts out what is in them.
  async scan({ segs }) {
    this.halt = false; const s = new Scan(), marks = []; let buf; const { core } = this; core.log(0);
    const done = await walk(core, this.rom, this.region, segs, { want: () => true, cut: () => { s.cut(); }, each: (i, f) => { if (f === 0) marks.push([s.t, i]); buf = core.capture(buf); s.add(new Capture(buf, core.layout)); }, progress: v => this.post({ progress: v }), stopped: () => this.halt });
    if (!done) return null; const r = s.finish(), firsts = segs.map(() => ({ sprites: {}, tiles: {} })), where = t => { let a = 0, b = marks.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (marks[m][0] <= t) a = m; else b = m - 1; } return marks[a]; };
    for (const k of ['sprites', 'tiles']) for (const q in r.firsts[k]) { const [t0, i] = where(r.firsts[k][q]); firsts[i][k][q] = r.firsts[k][q] - t0; } r.firsts = firsts; return r;
  }
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const h = new Helper(m => self.postMessage(m)); let chain = Promise.resolve();
  self.onmessage = ({ data: { id, job, ...d } }) => {
    if (job === 'stop' || job === 'hear') return h[job](d); const run = async () => { try { self.postMessage({ id, ok: await h[job](d) }); } catch (e) { self.postMessage({ id, error: e.stack || String(e) }); } };
    if (job === 'follow' && h.exploring) run(); else chain = chain.then(run);
  };
}
