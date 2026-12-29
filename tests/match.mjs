// Plays a ROM with pseudo-random input and compares the redraw with the emulator's picture.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
import { createCore, BUTTONS as B } from '../app/core.js'; import { Capture, redraw } from '../app/capture.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function match(file, frames = 3000, every = 7) {
  const core = await createCore(fs.readFileSync(root + '/app/core.wasm'));
  core.start(new Uint8Array(fs.readFileSync(file)));
  let seed = 7, pad = 0, buf, out = new Uint8Array(320 * 240 * 4);
  const r = { file: path.basename(file), checked: 0, skipped: 0, badFrames: 0, badPixels: 0, pixels: 0, first: null, ste: 0, withPicture: 0, packed: 0, ms: 0 };
  for (let f = 0; f < frames; f++) {
    if (f % 12 === 0) {
      seed = Math.imul(seed, 1103515245) + 12345 >>> 0; const k = (seed >>> 16) % 10;
      pad = [B.right, B.right | B.c, B.left, B.a, B.b, B.start, B.down, B.right | B.b, B.up, 0][k];
      if (f < 1200) pad = f % 60 < 6 ? B.start : 0;
    }
    const t = performance.now(); core.frame(pad); r.ms += performance.now() - t;
    if (f % every) continue;
    buf = core.capture(buf); const c = new Capture(buf, core.layout);
    if (!c.usable) { r.skipped++; continue; }
    if (c.flags & 4) r.packed++; if (c.lines[16 * 100] & 2) r.ste++; if (c.nsnap > 1) r.midframe = (r.midframe || 0) + 1;
    redraw(c, out); let bad = 0; const seen = new Set();
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
      const o = (y * 320 + x) * 4; r.pixels++; if (seen.size < 9) seen.add(out[o] << 16 | out[o + 1] << 8 | out[o + 2]);
      if (Math.abs(out[o] - c.screen[o]) > 1 || Math.abs(out[o + 1] - c.screen[o + 1]) > 1 || Math.abs(out[o + 2] - c.screen[o + 2]) > 1) { bad++; r.first ??= { f, x, y, got: [...out.slice(o, o + 3)], want: [...c.screen.slice(o, o + 3)] }; }
    }
    r.checked++; if (seen.size > 8) r.withPicture++; if (bad) { r.badFrames++; r.badPixels += bad; }
  }
  r.ms = +(r.ms / frames).toFixed(2);
  return r;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const f of process.argv.slice(2)) console.log(await match(f, ...(f.includes('stress') ? [2500, 1] : [])));
