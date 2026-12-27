// Runs the emulator away from the page so that drawing can never slow it down.
import { createCore } from './core.js';
import { Capture } from './capture.js';
import { Scan } from './studio/scan.js';

let core, rate = 48000, spare = [], rec = null, busy = false;
const post = (m, t) => self.postMessage(m, t || []);

function take() { return core.capture(spare.pop()); }
const jobs = {
  async init({ wasm, rate: r }) { rate = r; core = await createCore(wasm); return core.layout; },
  start({ rom, region }) { rec = null; return { hz: core.start(rom, rate, region) }; },
  // runs one or more frames; only the last one is captured
  run({ pads, back, ram }) {
    if (back) spare.push(back);
    const sound = []; let n = 0;
    pads.forEach(([a, b], i) => { core.setCapture(i === pads.length - 1); const k = core.frame(a, b, i < pads.length - 1 ? 1 : 0); sound.push(core.audio(k)); n += k; if (rec) rec.pads.push(a, b); });
    const audio = new Float32Array(n * 2); let o = 0; for (const s of sound) for (let i = 0; i < s.length; i++) audio[o++] = s[i] / 32768;
    const cap = take(); return [{ cap, audio, ram: ram ? core.ram() : null }, [cap, audio.buffer]];
  },
  look({ back }) { if (back) spare.push(back); const cap = take(); return [{ cap, ram: core.ram() }, [cap]]; },
  reset() { core.reset(); }, mute({ mask }) { core.mute(mask); },
  save() { return core.save(); }, load({ state }) { return core.load(state); },
  sram() { return core.sram(); }, setSram({ data }) { core.setSram(data); },
  recStart() { rec = { state: core.save(), pads: [] }; },
  recStop() { const r = rec && { state: rec.state, pads: new Uint16Array(rec.pads) }; rec = null; return r; },
  // replays a recording at full speed and analyses every frame
  async scan({ rec: r, id }) {
    const keep = core.save(), s = new Scan(), n = r.pads.length / 2; let buf; busy = true;
    core.load(r.state); core.setCapture(1);
    for (let i = 0; i < n; i++) {
      core.frame(r.pads[i * 2], r.pads[i * 2 + 1]); buf = core.capture(buf); s.add(new Capture(buf, core.layout));
      if (i % 120 === 0) { post({ progress: i / n, id }); await new Promise(f => setTimeout(f)); }
    }
    core.load(keep); busy = false; return s.finish();
  },
};
self.onmessage = async ({ data }) => {
  const { id, job } = data;
  try {
    if (busy && job !== 'scan') while (busy) await new Promise(f => setTimeout(f, 20));
    let r = await jobs[job](data), t; if (Array.isArray(r) && r.length === 2 && Array.isArray(r[1])) [r, t] = r;
    post({ id, ok: r }, t);
  } catch (e) { busy = false; post({ id, error: e.message || String(e) }); }
};
