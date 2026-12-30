// Works on a game in the background, with an emulator of its own: explores, follows what somebody plays, and looks
// through everything that was found.
import { createCore } from '../core.js';
import { Capture } from '../capture.js';
import { Explorer } from './explore.js';
import { RomMap } from './rommap.js';
import { Scan } from './scan.js';
import { walk } from './tree.js';
import { Harvest } from './starter.js';
import { Borders } from '../area.js';
import { pace } from './pace.js';

export class Helper {
  constructor(post) { this.post = post; this.last = 0; this.shown = 0; this.mapped = 0; this.lanes = []; }
  async open({ wasm, rom, region, known, main }) {
    this.core = await createCore(wasm); this.rom = rom; this.region = region; this.main = main; this.core.start(rom, 48000, region); this.core.silent(1); this.zero = this.core.snap(); this.map = new RomMap(rom); if (known?.rom) this.map.open(known.rom);
  }
  // A lane is one exploration. Several lanes can share a helper: they take turns and know nothing of each other.
  lane({ i, seed, segs, known, like }) {
    this.core.restore(this.zero); const e = this.lanes[i] = new Explorer(this.core, { seed, like, name: 'x' + i, map: this.map, post: (k, v) => this.tell(i, k, v), breathe: () => this.breathe(e) }); if (segs?.length) e.resume(segs, known);
  }
  async work({ i, job, frames, ...d }) { const r = await this.lanes[i].work(job, frames, d); this.tellMap(); return r; }
  share({ i, life, levels }) { const e = this.lanes[i]; if (life !== undefined) e.know(life); if (levels) e.openLevels(levels); }
  tell(lane, kind, v) {
    if (kind === 'node') { const { id, parent, pads, set, level, keys, user, begin, clock } = v; return this.post({ lane, node: { id, parent: parent.id, begin: parent.begin, pads: Uint32Array.from(pads), set, level, keys, user, clock } }); }
    this.post({ [kind]: v });
  }
  tellMap() { this.map.poll(this.core); this.post({ map: this.map.save() }); }
  // Lets messages in every now and then, and shows what is going on.
  async breathe(e) {
    const now = Date.now(); if (now - this.last < 40) return; this.last = now; this.post({ lane: this.lanes.indexOf(e), frames: e.frames }); if (this.main && now - this.shown > 300 && e.c?.w) { this.shown = now; this.picture(e.c); } if (now - this.mapped > 2500) { this.mapped = now; this.post({ map: this.map.save() }); }
    await new Promise(r => setTimeout(r));
  }
  picture(c) { if (Math.max(...c.palette(112)) < 60) return; const w = 160, h = c.h >> 1, o = new Uint8ClampedArray(w * h * 4), k = c.w / w; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * 2 * 320 + Math.floor(x * k)) * 4, d = (y * w + x) * 4; o[d] = c.screen[i + 2]; o[d + 1] = c.screen[i + 1]; o[d + 2] = c.screen[i]; o[d + 3] = 255; } this.post({ picture: { w, h, px: o } }); }
  follow({ pieces }) {
    const [e] = this.lanes; for (const { pads, set, begin, clock } of pieces) for (let i = 0; i < pads.length || (i === 0 && begin); i += 120) e.follow([...pads.slice(i, i + 120)], set.filter(s => s[0] < i + 120 && s[1] > i).map(s => [Math.max(0, s[0] - i), Math.min(120, s[1] - i), s[2], s[3]]), i ? null : begin, clock);
    this.tellMap(); if (e.c?.w) this.picture(e.c);
  }
  // Looks through recordings for the parts of the screen that a game leaves empty. Now and then a picture is enough.
  async borders({ recs }) {
    const { core } = this, B = new Borders(); let buf; core.log(0); await walk(core, this.rom, this.region, recs, { want: (i, f) => f % 40 === 0, each: () => { buf = core.capture(buf); B.add(new Capture(buf, core.layout)); }, progress: v => this.post({ progress: v }) }); return B.areas();
  }
  pace({ recs }) { const { core } = this; core.log(0); return pace(core, this.rom, this.region, recs, { progress: v => this.post({ progress: v }) }); }
  // Replays a starter only to collect the pictures that it names.
  async harvest({ recs, want }) {
    const { core } = this, h = new Harvest(want), at = recs.map(r => new Set(r.look)), map = new RomMap(this.rom, { index: false }), B = new Borders(); let buf, n = 0;
    await walk(core, this.rom, this.region, recs, { ready: () => core.log(1), want: (i, f) => { if (++n % 64 === 0) map.poll(core); return f % 40 === 0 || at[i].has(f); }, each: (i, f) => { buf = core.capture(buf); const c = new Capture(buf, core.layout); if (at[i].has(f)) h.add(c, i, f); if (f % 40 === 0) B.add(c); }, progress: v => this.post({ progress: v }) }); return { ...h.result(), log: map.log, areas: B.areas() };
  }
  stop() { for (const e of this.lanes) if (e) e.stop = true; this.halt = true; }
  // The longest stretches that ended suddenly and the levels that were loaded, for the search that all lanes do together
  leads({ i }) { return this.lanes[i].leads(); }
  // Looks at every frame of the new pieces and sorts out what is in them. scenes: the maps that are known already
  async scan({ segs, scenes }) {
    this.halt = false; this.lanes = []; this.zero = null; const s = new Scan(scenes), marks = [], ends = [], fresh = segs.map(q => q.good && !q.firsts); let buf, last = -1; const { core } = this; core.log(0);
    const done = await walk(core, this.rom, this.region, segs, { want: i => fresh[i], each: (i, f) => { if (f === 0) { if (last !== segs[i].from) s.cut(ends[segs[i].from]); last = i; marks.push([s.t, i]); } buf = core.capture(buf); s.add(new Capture(buf, core.layout)); if ((f + 1) * 2 === segs[i].pads.length) ends[i] = s.where; }, progress: v => this.post({ progress: v }), stopped: () => this.halt });
    if (!done) return null; const r = s.finish(), firsts = segs.map(q => q.firsts || { sprites: {}, tiles: {} }), where = t => { let a = 0, b = marks.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (marks[m][0] <= t) a = m; else b = m - 1; } return marks[a]; };
    for (const k of ['sprites', 'tiles']) for (const q in r.firsts[k]) { const [t0, i] = where(r.firsts[k][q]); firsts[i][k][q] = r.firsts[k][q] - t0; } r.firsts = firsts; return r;
  }
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const h = new Helper(m => self.postMessage(m)); let chain = Promise.resolve();
  self.onmessage = ({ data: { id, call, ...d } }) => { if (call === 'stop') return h.stop(); chain = chain.then(async () => { try { self.postMessage({ id, ok: await h[call](d) }); } catch (e) { self.postMessage({ id, error: e.stack || String(e) }); } }); };
}
