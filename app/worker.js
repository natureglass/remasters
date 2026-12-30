// Runs the emulator away from the page so that drawing can never slow it down.
import { createCore, follow } from './core.js';
import { Motion } from './motion.js';

let core, rom, region = 0, cheat = null, rate = 48000, spare = [], busy = false, slow = false;
// Everything that is played is remembered from power-on, so that the Studio can go through it. A saved game or a
// loaded state starts a new piece, and so does another speed of the processor.
let hold = null, back = null; // for a moment to come back to
let motion = null, later = null, script = null; // smooth motion, what to do once a frame is on its way, and the recording that is played
let tape = null; const fresh = begin => { tape = { pieces: [{ begin, pads: [], set: [] }] }; };
const at = speed => { const p = tape.pieces.at(-1), clock = speed === 1 ? undefined : speed; if (p.clock === clock) return; if (p.pads.length) tape.pieces.push({ begin: undefined, clock, pads: [], set: [] }); else p.clock = clock; };
const post = (m, t) => self.postMessage(m, t || []);

function take() { return core.capture(spare.pop()); }
const jobs = {
  async init({ wasm, rate: r }) { rate = r; core = await createCore(wasm); motion = new Motion(core); return core.layout; },
  start({ rom: r, region: g = 0 }) { cheat = null; motion.reset(); rom = r.slice(); region = g; fresh(null); return { hz: core.start(rom, rate, region) }; },
  // Goes to a moment in the game: plays from power-on, as fast as it can, up to frame 'to'.
  async jump({ rec, to }) {
    busy = true; core.start(rom, rate, region); core.silent(1); if (rec.begin?.sram) core.setSram(rec.begin.sram); if (rec.begin?.state) core.load(rec.begin.state); let f = follow(rec, core); core.setCapture(0); let last = Date.now();
    for (let i = 0; i < to; i++) { f(i); core.frame(rec.pads[i * 2], rec.pads[i * 2 + 1], 1); if (i % 200 === 0 && Date.now() - last > 60) { last = Date.now(); await new Promise(r => setTimeout(r)); } }
    core.silent(0); motion.reset(); let i = to; cheat = () => f(i++); script = () => { const g = follow(rec, core); return k => g(i + k); }; tape = null; hold = () => { const snap = core.snap(), at = i; return () => { i = at; f = follow(rec, core); core.restore(snap); motion.reset(); }; }; busy = false;
  },
  hold() { back = hold(); }, back() { back(); },
  // runs one or more frames; only the last one is captured. smooth: also say how far to draw things from their place.
  // next: what will be pressed after this, when that is known. speed: of the processor, 1 is that of the console; a
  // recording has its own.
  run({ pads, back, ram, replay, smooth, next, speed = 1 }) {
    if (back) spare.push(back); if (!replay) { if (!tape) fresh({ state: core.save() }); cheat = null; core.clock(speed); at(speed); }
    const sound = []; let n = 0;
    pads.forEach(([a, b], i) => { cheat?.(); core.setCapture(i === pads.length - 1); const k = core.frame(a, b, i < pads.length - 1 ? 1 : 0); sound.push(core.audio(k)); n += k; if (!replay) tape.pieces.at(-1).pads.push((a | b << 16) >>> 0); });
    const audio = new Float32Array(n * 2); let o = 0; for (const s of sound) for (let i = 0; i < s.length; i++) audio[o++] = s[i] / 32768;
    const cap = take(); let way = null, last = pads.at(-1); if (!smooth) { if (motion.now) motion.reset(); }
    else { way = motion.step(cap, pads.length, last[0] | last[1] << 16); if (motion.due) later = () => { slow = motion.look(last, next, replay && cheat ? script?.() : null); }; }
    return [{ cap, audio, ram: ram ? core.ram() : null, way, slow }, [cap, audio.buffer, ...(way ? [way.spr.buffer, ...(way.line ? [way.line.buffer] : [])] : [])]];
  },
  look({ back }) { if (back) spare.push(back); const cap = take(); return [{ cap, ram: core.ram() }, [cap]]; },
  reset() { cheat = null; motion.reset(); core.reset(); fresh({ state: core.save() }); }, mute({ mask }) { core.mute(mask); },
  save() { return core.save(); }, load({ state }) { cheat = null; motion.reset(); const r = core.load(state); fresh({ state }); return r; },
  sram() { return core.sram(); }, setSram({ data }) { core.setSram(data); if (tape && !tape.pieces[0].pads.length) fresh({ sram: data }); else fresh({ state: core.save() }); },
  // What was played since the last time. anew: whoever asks doesn't know what came before that.
  tape({ anew }) { if (!tape) return []; if (anew && tape.pieces[0].begin === undefined) { fresh({ state: core.save() }); return []; } const l = tape.pieces.filter(p => p.pads.length); tape = { pieces: [{ begin: undefined, pads: [], set: [] }] }; return l; },
};
self.onmessage = async ({ data }) => {
  const { id, job } = data;
  try {
    while (busy) await new Promise(f => setTimeout(f, 20));
    if (!jobs[job]) throw new Error('The site was updated in the meantime. Reload the page to go on.'); let r = await jobs[job](data), t; if (Array.isArray(r) && r.length === 2 && Array.isArray(r[1])) [r, t] = r;
    post({ id, ok: r }, t); if (later) { const f = later; later = null; f(); } // in the time that is left until the next frame
  } catch (e) { busy = false; later = null; post({ id, error: e.message || String(e) }); }
};
