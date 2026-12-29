// Runs the emulator away from the page so that drawing can never slow it down.
import { createCore, pokes } from './core.js';
import { Capture } from './capture.js';
import { Harvest } from './studio/starter.js';
import { RomMap } from './studio/rommap.js';
import { walk } from './studio/tree.js';

let core, rom, region = 0, cheat = null, rate = 48000, spare = [], busy = false;
// Everything that is played is remembered from power-on, so that the Studio can go through it. A saved game or a
// loaded state starts a new piece.
let hold = null, back = null; // for a moment to come back to
let tape = null; const fresh = begin => { tape = { pieces: [{ begin, pads: [], set: [] }] }; };
const post = (m, t) => self.postMessage(m, t || []);

function take() { return core.capture(spare.pop()); }
const jobs = {
  async init({ wasm, rate: r }) { rate = r; core = await createCore(wasm); return core.layout; },
  start({ rom: r, region: g = 0 }) { cheat = null; rom = r.slice(); region = g; fresh(null); return { hz: core.start(rom, rate, region) }; },
  // Goes to a moment in the game: plays from power-on, as fast as it can, up to frame 'to'.
  async jump({ rec, to }) {
    busy = true; core.start(rom, rate, region); core.silent(1); if (rec.begin?.sram) core.setSram(rec.begin.sram); if (rec.begin?.state) core.load(rec.begin.state); const f = pokes(rec.set, core.poke); core.setCapture(0); let last = Date.now();
    for (let i = 0; i < to; i++) { f(i); core.frame(rec.pads[i * 2], rec.pads[i * 2 + 1], 1); if (i % 200 === 0 && Date.now() - last > 60) { last = Date.now(); await new Promise(r => setTimeout(r)); } }
    core.silent(0); let i = to; cheat = () => f(i++); tape = null; hold = () => { const snap = core.snap(), at = i; return () => { i = at; core.restore(snap); }; }; busy = false;
  },
  hold() { back = hold(); }, back() { back(); },
  // runs one or more frames; only the last one is captured
  run({ pads, back, ram, replay }) {
    if (back) spare.push(back); if (!replay) { if (!tape) fresh({ state: core.save() }); cheat = null; }
    const sound = []; let n = 0;
    pads.forEach(([a, b], i) => { cheat?.(); core.setCapture(i === pads.length - 1); const k = core.frame(a, b, i < pads.length - 1 ? 1 : 0); sound.push(core.audio(k)); n += k; if (!replay) tape.pieces.at(-1).pads.push((a | b << 16) >>> 0); });
    const audio = new Float32Array(n * 2); let o = 0; for (const s of sound) for (let i = 0; i < s.length; i++) audio[o++] = s[i] / 32768;
    const cap = take(); return [{ cap, audio, ram: ram ? core.ram() : null }, [cap, audio.buffer]];
  },
  look({ back }) { if (back) spare.push(back); const cap = take(); return [{ cap, ram: core.ram() }, [cap]]; },
  reset() { cheat = null; core.reset(); fresh({ state: core.save() }); }, mute({ mask }) { core.mute(mask); },
  save() { return core.save(); }, load({ state }) { cheat = null; const r = core.load(state); fresh({ state }); return r; },
  sram() { return core.sram(); }, setSram({ data }) { core.setSram(data); if (tape && !tape.pieces[0].pads.length) fresh({ sram: data }); else fresh({ state: core.save() }); },
  // What was played since the last time. anew: whoever asks doesn't know what came before that.
  tape({ anew }) { if (!tape) return []; if (anew && tape.pieces[0].begin === undefined) { fresh({ state: core.save() }); return []; } const l = tape.pieces.filter(p => p.pads.length); tape = { pieces: [{ begin: undefined, pads: [], set: [] }] }; return l; },
  // replays a starter only to collect the pictures that it names
  async harvest({ recs, want, id }) {
    const keep = core.save(), h = new Harvest(want), at = recs.map(r => new Set(r.look)), map = new RomMap(rom, { index: false }); let buf, n = 0; busy = true;
    await walk(core, rom, region, recs, { ready: () => core.log(1), want: (i, f) => { if (++n % 64 === 0) map.poll(core); return at[i].has(f); }, each: (i, f) => { buf = core.capture(buf); h.add(new Capture(buf, core.layout), i, f); }, progress: v => post({ progress: v, id }) });
    core.setCapture(1); core.start(rom, rate, region); core.load(keep); fresh({ state: keep }); busy = false; return { ...h.result(), log: map.log };
  },
};
self.onmessage = async ({ data }) => {
  const { id, job } = data;
  try {
    while (busy) await new Promise(f => setTimeout(f, 20));
    if (!jobs[job]) throw new Error('The site was updated in the meantime. Reload the page to go on.'); let r = await jobs[job](data), t; if (Array.isArray(r) && r.length === 2 && Array.isArray(r[1])) [r, t] = r;
    post({ id, ok: r }, t);
  } catch (e) { busy = false; post({ id, error: e.message || String(e) }); }
};
