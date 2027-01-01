// Runs the emulator away from the page so that drawing can never slow it down.
import { createCore, follow } from './core.js';
import { Motion } from './motion.js';
import { joinRom, splitRom } from './hd/pack.js';

let core, rom, region = 0, cheat = null, rate = 48000, spare = [], busy = false, slow = false;
// Everything that is played is remembered from power-on, so that the Studio can go through it. A saved game or a
// loaded state starts a new piece, and so does another speed of the processor.
let hold = null, back = null; // for a moment to come back to
let motion = null, later = null, script = null; // smooth motion, what to do once a frame is on its way, and the recording that is played
let whole = false; // the add-on runs as the cartridge of its own, from power-on: with its menu, as in the ROM that people can download
const begun = b => ({ ...b, ...(core.isWhole ? { whole: true } : {}) }), now = () => begun({ state: core.save() });
let tape = null; const fresh = begin => { tape = { pieces: [{ begin, pads: [], set: [] }] }; };
const at = speed => { const p = tape.pieces.at(-1), clock = speed === 1 ? undefined : speed; if (p.clock === clock) return; if (p.pads.length) tape.pieces.push({ begin: undefined, clock, pads: [], set: [] }); else p.clock = clock; };
// Cheats: held is put in memory before every frame that somebody plays, due only once. What a recording does to the
// memory is its own business. The tape remembers all of it, so that the Studio sees the same game.
let held = [], due = [];
const hack = () => { const p = tape.pieces.at(-1), n = p.pads.length, now = p.now ??= new Map(); for (const [a, v] of due.concat(held)) { core.poke(a, v); const q = now.get(a); if (q && q[1] === n && q[3] === v) q[1]++; else { const e = [n, n + 1, a, v]; p.set.push(e); now.set(a, e); } } due = []; };
const post = (m, t) => self.postMessage(m, t || []);

// the console off and on again; what was saved stays
function power(sram = core.sram()) { const b = { ...(sram?.some(v => v !== 0xff && v) ? { sram } : {}), ...(whole ? { whole } : {}) }; cheat = null; motion.reset(); core.start(rom, rate, region); core.begin(b); fresh(Object.keys(b).length ? b : null); }
function take() { return core.capture(spare.pop()); }
const jobs = {
  async init({ wasm, rate: r }) { rate = r; core = await createCore(wasm); motion = new Motion(core); return core.layout; },
  start({ rom: r, region: g = 0 }) { cheat = null; held = []; due = []; motion.reset(); whole = false; rom = r.slice(); region = g; fresh(null); return { hz: core.start(rom, rate, region) }; },
  // Puts an add-on in the running game, or takes it out. The game goes on where it was. as: start it as the cartridge of its
  // own; when somebody is in the middle of the game, that waits until the game starts again, and the answer is 'later'.
  addon({ addon, as = false }) {
    whole = as; const idle = as && !core.isWhole && !!tape && tape.pieces[0].begin !== undefined && !tape.pieces[0].begin?.state && tape.pieces.every(p => p.pads.every(v => !v)), base = splitRom(rom).rom, begin = splitRom(rom).addon, same = (a, b) => (!a && !b) || (a && b && a.length === b.length && a.every((v, i) => v === b[i])); if (same(begin, addon)) { if (idle) power(); return as && !core.isWhole ? 'later' : idle; }
    const state = core.save(), sram = core.sram(), on = core.isWhole; rom = joinRom(base.slice(), addon); if (idle) { power(sram); return true; } cheat = null; motion.reset(); core.start(rom, rate, region); core.begin({ sram, state, whole: on }); fresh(now()); return as && !core.isWhole ? 'later' : true;
  },
  // Goes to a moment in the game: plays from power-on, as fast as it can, up to frame 'to'.
  async jump({ rec, to }) {
    busy = true; core.start(rom, rate, region); core.silent(1); if (rec.begin) core.begin(rec.begin); let f = follow(rec, core); core.setCapture(0); let last = Date.now();
    for (let i = 0; i < to; i++) { f(i); core.frame(rec.pads[i * 2], rec.pads[i * 2 + 1], 1); if (i % 200 === 0 && Date.now() - last > 60) { last = Date.now(); await new Promise(r => setTimeout(r)); } }
    core.silent(0); motion.reset(); let i = to; cheat = () => f(i++); script = () => { const g = follow(rec, core); return k => g(i + k); }; tape = null; hold = () => { const snap = core.snap(), at = i; return () => { i = at; f = follow(rec, core); core.restore(snap); motion.reset(); }; }; busy = false;
  },
  hold() { back = hold(); }, back() { back(); },
  // runs one or more frames; only the last one is captured. smooth: also say how far to draw things from their place.
  // next: what will be pressed after this, when that is known. speed: of the processor, 1 is that of the console; a
  // recording has its own.
  run({ pads, back, ram, replay, smooth, next, speed = 1, extra = true }) {
    if (back) spare.push(back); if (!replay) { if (!tape) fresh(now()); cheat = null; core.clock(speed); at(speed); } core.extra(replay || extra);
    const sound = []; let n = 0;
    pads.forEach(([a, b], i) => { if (replay) cheat?.(); else hack(); core.setCapture(i === pads.length - 1); const k = core.frame(a, b, i < pads.length - 1 ? 1 : 0); sound.push(core.audio(k)); n += k; if (!replay) tape.pieces.at(-1).pads.push((a | b << 16) >>> 0); });
    const audio = new Float32Array(n * 2); let o = 0; for (const s of sound) for (let i = 0; i < s.length; i++) audio[o++] = s[i] / 32768;
    const cap = take(); let way = null, last = pads.at(-1); if (!smooth) { if (motion.now) motion.reset(); }
    else { way = motion.step(cap, pads.length, last[0] | last[1] << 16); if (motion.due) later = () => { slow = motion.look(last, next, replay ? cheat && script?.() : held.length ? () => { for (const q of held) core.poke(...q); } : null); }; }
    return [{ cap, audio, ram: ram ? core.ram() : null, way, slow }, [cap, audio.buffer, ...(way ? [way.spr.buffer, ...(way.line ? [way.line.buffer] : [])] : [])]];
  },
  look({ back }) { if (back) spare.push(back); const cap = take(); return [{ cap, ram: core.ram() }, [cap]]; },
  reset() { if (whole !== core.isWhole) return power(); cheat = null; motion.reset(); core.reset(); fresh(now()); }, mute({ mask }) { core.mute(mask); },
  save() { return core.save(); }, isWhole() { return core.isWhole; }, load({ state, whole: on }) { cheat = null; motion.reset(); core.begin({ state, whole: on }); fresh(now()); return true; },
  sram() { return core.sram(); }, setSram({ data }) { core.setSram(data); if (tape && !tape.pieces[0].pads.length && !tape.pieces[0].begin?.state) fresh(begun({ sram: data })); else fresh(now()); },
  cheats({ on, off }) { held = on; due = off.filter(([a]) => !on.some(q => q[0] === a)); },
  // What was played since the last time. anew: whoever asks doesn't know what came before that.
  tape({ anew }) { if (!tape) return []; if (anew && tape.pieces[0].begin === undefined) { fresh(now()); return []; } const l = tape.pieces.filter(p => p.pads.length).map(({ now, ...p }) => p); tape = { pieces: [{ begin: undefined, pads: [], set: [] }] }; return l; },
};
self.onmessage = async ({ data }) => {
  const { id, job } = data;
  try {
    while (busy) await new Promise(f => setTimeout(f, 20));
    if (!jobs[job]) throw new Error('The site was updated in the meantime. Reload the page to go on.'); let r = await jobs[job](data), t; if (Array.isArray(r) && r.length === 2 && Array.isArray(r[1])) [r, t] = r;
    post({ id, ok: r }, t); if (later) { const f = later; later = null; f(); } // in the time that is left until the next frame
  } catch (e) { busy = false; later = null; post({ id, error: e.message || String(e) }); }
};
