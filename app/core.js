// Loads core.wasm and exposes the emulator as a plain object.
import { splitRom, readAddon, whenTrue, CART } from './hd/pack.js';
const ERR = 8; // WASI "bad file": the core never needs a real file system

export const BUTTONS = { up: 1, down: 2, left: 4, right: 8, b: 0x10, c: 0x20, a: 0x40, start: 0x80, z: 0x100, y: 0x200, x: 0x400, mode: 0x800 };
const SAVES = 0x1b0; // where a cartridge says that it can save
export const STATE_SIZE = 0xfd000;

// A recording's list of memory changes: [first frame, frame after the last, address, value].
export function pokes(set, poke) {
  const all = [...(set || [])].sort((a, b) => a[0] - b[0]); let live = [], n = 0;
  return i => { while (n < all.length && all[n][0] <= i) live.push(all[n++]); if (live.length) { live = live.filter(s => s[1] > i); for (const s of live) poke(s[2], s[3]); } };
}
// Does to the console what a recording says, besides the buttons: memory changes, and how fast the processor runs
// (clock: [first frame, speed]). Call it before every frame.
export function follow(rec, core) {
  const set = pokes(rec.set, core.poke), all = rec.clock || []; let n = 0;
  return i => { for (; n < all.length && all[n][0] <= i; n++) core.clock(all[n][1]); set(i); };
}
const INITIAL = 100663296; // --initial-memory in core/build.sh
const PAGE = 1024; // in steps of four bytes
const differs = (a, p, b, q) => { for (let i = 0; i < PAGE; i++) if (a[p + i] !== b[q + i]) return true; return false; };
// Follows every page that has changed since the start of the game.
function track(m) { const live = m.words(); for (const p of m.rest) if (differs(live, p, m.base, m.at.get(p))) { m.rest.delete(p); m.pages.push(p); m.last.push(m.base.slice(m.at.get(p), m.at.get(p) + PAGE)); } return live; }
// Everything the machine consists of, without the cartridge, the picture and the logs.
function machine(x) {
  let view; const words = () => view?.buffer === x.memory.buffer ? view : (view = new Int32Array(x.memory.buffer)), size = PAGE * 4, skip = []; for (let i = 2; i < 14; i += 2) skip.push([x.rm_mem(i), x.rm_mem(i) + x.rm_mem(i + 1)]);
  const free = [x.rm_mem(14) + size, INITIAL]; if (new Int32Array(x.memory.buffer).subarray(Math.ceil(free[0] / 4), free[1] / 4).every(v => v === 0)) skip.push(free);
  const mem = words(), rest = new Set(), at = new Map(), keep = []; for (let a = 0; a < x.memory.buffer.byteLength; a += size) { if (skip.some(([s, e]) => a >= s && a + size <= e)) continue; const p = a >> 2; at.set(p, keep.length * PAGE); keep.push(p); rest.add(p); }
  const base = new Int32Array(keep.length * PAGE); keep.forEach((p, i) => base.set(mem.subarray(p, p + PAGE), i * PAGE)); return { words, rest, at, base, pages: [], last: [] };
}
// A saved moment also holds which part of the cartridge the console sees at each of 64 places. An add-on makes the
// cartridge longer, so a moment from before that would show a copy of the old part where the new one is. chart: the
// places of the cartridge as it is now, and where they are in a moment.
function chartOf(state, size) {
  const n = Math.ceil(size / 0x10000), want = Array.from({ length: 64 }, (_, i) => i % n); let at = -1;
  for (let i = 0; i + 64 <= state.length; i++) { let k = 0; while (k < 64 && (state[i + k] === want[k] || state[i + k] >= 0xfe)) k++; if (k === 64 && state[i] === 0 && state[i + n - 1] === n - 1) { at = i; break; } }
  return at < 0 ? null : { at, want: state.slice(at, at + 64) };
}
export async function createCore(wasm) {
  const wasi = {
    fd_close: () => ERR, fd_fdstat_get: () => ERR, fd_fdstat_set_flags: () => ERR,
    fd_prestat_get: () => ERR, fd_prestat_dir_name: () => ERR, fd_read: () => ERR,
    fd_seek: () => ERR, fd_write: () => ERR, path_open: () => ERR,
    proc_exit: code => { throw new Error('The emulator stopped (' + code + ')'); },
  };
  const { module, instance } = await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi });
  let hacks = new Map(), was = new Map(); // what cheats want in the cartridge for the next frame, and what was there before
  let own = [], full = false; // what an add-on only changes in the cartridge of its own, and whether that is the one that runs
  let chart = null, live = [], extra = true; // the places in the cartridge that an add-on changes under a condition, and whether HD is on
  let x = instance.exports, used = false, mask = 0, on = 1, moments = null;
  x._initialize();
  const mem = () => new Uint8Array(x.memory.buffer);
  const peek = new Proxy({}, { get: (_, a) => mem()[x.rm_ram() + (a ^ 1)] }); // work memory, one byte at a time
  const put = (p, on) => { p.on = on; const m = mem(), at = x.rm_mem(2); (on ? p.data : p.was).forEach((v, i) => { m[at + ((p.at + i) ^ 1)] = v; }); };
  const layout = {};
  ['base', 'size', 'lines', 'slots', 'obj', 'sat', 'screen', 'hash', 'vram', 'cram'].forEach((n, i) => { layout[n] = x.rm_cap(i); });

  return {
    layout,
    // rom: the cartridge, or one with an add-on (joinRom in hd/pack.js)
    start(all, rate = 48000, region = 0) {
      let { rom, addon } = splitRom(all); live = []; own = []; full = false; extra = true; hacks = new Map(); was = new Map();
      if (addon) {
        const { size, parts, rom: whole } = readAddon(addon), all = new Uint8Array(Math.max(size, rom.length)).fill(0xff); all.set(rom); for (const p of parts) if (!p.when) all.set(p.data, p.at);
        for (const p of whole?.parts || []) if (p.at === SAVES) all.set(p.data, p.at); // the emulator looks once whether there is memory for saved games
        const keep = p => ({ ...p, was: all.slice(p.at, p.at + p.data.length), on: false }); live = parts.filter(p => p.when).map(keep); own = (whole?.parts || []).map(keep); rom = all;
      }
      // every game gets a fresh emulator: the smallest leftover from the one before would let recordings drift
      if (used) { x = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi }).exports; x._initialize(); } used = true;
      moments = null; const p = x.rm_rom_buffer(rom.length);
      mem().set(rom, p);
      const hz = x.rm_start(rate, region);
      if (!hz) throw new Error('The emulator could not read this ROM');
      x.rm_mute(mask); x.rm_capture(on); moments = machine(x); chart = addon ? chartOf(this.save(), rom.length) : null; return hz;
    },
    // How a game or a piece of a recording starts, besides its buttons. whole: with the add-on as the cartridge of its
    // own (buildRom in hd/pack.js), where all of it is there all the time. Call it before the first frame.
    begin(b) { this.whole(!!b?.whole); if (b?.sram) this.setSram(b.sram); if (b?.state) this.load(b.state); },
    whole(on) { on = on && own.length > 0; if (on === full) return; full = on; if (on) for (const p of [...live, ...own]) put(p, true); else for (const p of [...own, ...live]) put(p, false); },
    get isWhole() { return full; },
    frame(p1 = 0, p2 = 0, skip = 0) {
      if (!full) for (const p of live) { const on = p.when.some(w => w === 'hd' ? extra : whenTrue(w, peek, true)); if (on !== p.on) put(p, on); }
      if (hacks.size || was.size) { // the cartridge is only different in the frames for which a cheat asks for it
        const m = mem(), at = x.rm_mem(2); for (const [a, v] of was) if (!hacks.has(a)) { m[at + (a ^ 1)] = v; was.delete(a); }
        for (const [a, v] of hacks) { const i = at + (a ^ 1); if (!was.has(a)) was.set(a, m[i]); m[i] = v; } hacks.clear();
      }
      return x.rm_frame(p1, p2, skip);
    },
    // Whether HD is on, for an add-on. A recording always runs as in HD.
    extra(on) { extra = on; },
    // interleaved stereo samples produced by the last frame
    audio(n) { return new Int16Array(x.memory.buffer, x.rm_audio(), n * 2).slice(); },
    // copies the capture into `into` (or a new buffer)
    capture(into) {
      const buf = into && into.byteLength === layout.size ? into : new ArrayBuffer(layout.size);
      new Uint8Array(buf).set(new Uint8Array(x.memory.buffer, layout.base, layout.size));
      return buf;
    },
    setCapture(v) { on = v ? 1 : 0; x.rm_capture(on); },
    // one byte of the cartridge as the console sees it now
    cart(a) { return mem()[x.rm_mem(2) + (a ^ 1)]; },
    // Sets one byte of work RAM, for cheats. From CART on it is a byte of the cartridge, and only for the next frame.
    poke(a, v) { if (a >= CART) hacks.set(a - CART, v); else mem()[x.rm_ram() + (a ^ 1)] = v; },
    byte(a) { return mem()[x.rm_ram() + (a ^ 1)]; },
    // How fast the main processor runs: 1 is the console, 1.5 is half as fast again. Start sets it back to 1.
    clock(speed = 1) { x.rm_clock(Math.round(65536 / speed)); },
    // No sound, for running fast. The game itself can't tell the difference.
    silent(v) { x.rm_silent(v ? 1 : 0); },
    mute(m) { mask = m; x.rm_mute(m); },
    reset() { x.rm_reset(); },
    save() { const n = x.rm_state_save(); return mem().slice(x.rm_state_buffer(), x.rm_state_buffer() + n); },
    load(state) { const m = mem(), o = x.rm_state_buffer(); m.set(state, o); if (chart) chart.want.forEach((v, i) => { const p = o + chart.at + i; if (v < 0xfe && m[p] < 0xfe) m[p] = v; }); return x.rm_state_load(); },
    // An exact copy of the machine at this moment, for jumping back and trying something else. Unlike a save state
    // it goes on without the slightest difference. Only for this run of the game. Pages that did not change since
    // the moment before are shared, so many of them fit in memory.
    snap() {
      const m = moments, live = track(m); m.pages.forEach((p, i) => { if (differs(live, p, m.last[i], 0)) m.last[i] = live.slice(p, p + PAGE); }); const s = m.last.slice(); s.whole = full; return s;
    },
    restore(s) { this.whole(!!s.whole); const m = moments, live = track(m); m.pages.forEach((p, i) => { const w = s[i] || m.base.subarray(m.at.get(p), m.at.get(p) + PAGE); live.set(w, p); m.last[i] = s[i] || w.slice(); }); },
    // A quick look ahead: recall() goes back to where mark() was, as if nothing happened. There is one such moment.
    mark() {
      const m = moments, live = new Uint8Array(m.words().buffer); if (!m.runs) { m.runs = []; let from = -1, to = -1; for (const p of [...m.at.keys()].map(p => p * 4)) { if (p !== to) { if (from >= 0) m.runs.push([from, to]); from = p; } to = p + PAGE * 4; } m.runs.push([from, to]); const c = [layout.base, layout.base + layout.size]; m.runs.push(c); m.copy = new Uint8Array(m.runs.reduce((n, [a, b]) => n + b - a, 0)); }
      let o = 0; for (const [a, b] of m.runs) { m.copy.set(live.subarray(a, b), o); o += b - a; }
    },
    recall() { const m = moments, live = new Uint8Array(m.words().buffer); let o = 0; for (const [a, b] of m.runs) { live.set(m.copy.subarray(o, o + b - a), a); o += b - a; } },
    // Which parts of the cartridge the game has used so far, one byte per word: 1 program, 2 data, 4 video, 8 sound.
    log(mode) { x.rm_log(mode); },
    forget() { mem().fill(0, x.rm_mem(10), x.rm_mem(10) + x.rm_mem(11)); },
    romLog(n) { return mem().slice(x.rm_mem(0), x.rm_mem(0) + (n >> 1)); },
    // the cartridge as it is now, with whatever an add-on changed
    romBytes(at, n) { const m = mem(), o = x.rm_mem(2); return Uint8Array.from({ length: n }, (_, i) => m[o + ((at + i) ^ 1)]); },
    // Work memory: 1 read before it was written, 2 written, since log(2)
    ramLog() { return mem().slice(x.rm_mem(1), x.rm_mem(1) + 0x10000); },
    // 64 KB work RAM in the console's byte order
    ram() {
      const r = mem().slice(x.rm_ram(), x.rm_ram() + 0x10000);
      for (let i = 0; i < r.length; i += 2) { const t = r[i]; r[i] = r[i + 1]; r[i + 1] = t; }
      return r;
    },
    sram() { const p = x.rm_sram(); return p ? mem().slice(p, p + 0x10000) : null; },
    setSram(data) { const p = x.rm_sram(); if (p) mem().set(data, p); },
  };
}
