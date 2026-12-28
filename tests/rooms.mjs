// Visits every stage of the demo game and reports how the demo remaster behaves there.
// A room without a remaster must stay fully original; the picture must never mix two rooms.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
import { createCore, BUTTONS as B } from '../app/core.js'; import { Capture } from '../app/capture.js'; import { Matcher } from '../app/hd/matcher.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STAGES = 71;
// Starts the game at a stage through its debug menu.
export function enter(core, rom, stage) {
  const go = (n, p) => { for (let i = 0; i < n; i++) core.frame(p); };
  core.start(rom); go(170, 0); go(6, B.start); go(130, 0); for (let i = 0; i < stage; i++) { go(3, B.right); go(3, 0); } go(6, B.start); go(200, 0);
}
export async function tour({ stages = STAGES, frames = 420, name = false } = {}) {
  const pack = JSON.parse(fs.readFileSync(root + '/demo/packs/packs/dragons-castle/candlelight/pack.json')), rom = new Uint8Array(fs.readFileSync(root + '/demo/dragons-castle.bin')), core = await createCore(fs.readFileSync(root + '/app/core.wasm')), out = []; let buf;
  for (let s = 0; s < stages; s++) {
    enter(core, rom, s); const m = new Matcher(); m.setPacks([{ json: pack, exact: true, place: (f, x, y, w, h) => ({ x, y, w, h, page: 0, scale: 4 }), scene: () => () => [0, 0, 0, 4] }]);
    const r = { stage: s, frames: 0, hd: 0, mixed: 0, jumps: 0, worst: 1, scenes: new Set() }; let last = null;
    for (let f = 0; f < frames; f++) {
      core.frame((f % 260 < 170 ? B.right : B.left) | (f % 80 < 20 ? B.c : 0)); buf = core.capture(buf); const c = new Capture(buf, core.layout); if (!c.usable || !c.nsnap) { last = null; continue; }
      const p = m.frame(c, core.ram()).planes[0], cells = new Set(); r.frames++;
      for (let y = 0; y < c.h; y += 4) for (let i = 2; i < 42; i++) { const q = c.slots[y * 126 + i]; if (q && c.hash[(q & 0x7ff) * 2]) cells.add(q >>> 20); }
      if (!p) { last = null; continue; }
      const got = new Set(); for (let i = 0; i < p.list.length; i += 5) if (cells.has(p.list[i])) got.add(p.list[i]);
      const share = cells.size ? got.size / cells.size : 1; r.hd++; r.scenes.add(p.S.s.id); r.worst = Math.min(r.worst, share); if (share < 0.95) r.mixed++;
      // where on the map each cell of the screen comes from: it must not move against the game
      const at = new Map(); for (let i = 0; i < p.list.length; i += 5) at.set(p.list[i], p.list[i + 1] + ':' + p.list[i + 2] + p.S.s.id); if (last) { let moved = 0, both = 0; for (const [k, v] of at) if (last.has(k)) { both++; if (last.get(k) !== v) moved++; } if (moved > both * 0.3) r.jumps++; } last = at;
    }
    r.worst = Math.round(r.worst * 100); r.scenes = [...r.scenes].join(); out.push(r);
  }
  return out;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const l = await tour(); for (const r of l) if (r.hd) console.log(JSON.stringify(r)); console.log('rooms fully original:', l.filter(r => !r.hd).length, ' in HD:', l.filter(r => r.hd && !r.mixed).length, ' mixed:', l.filter(r => r.mixed).length, ' with jumps:', l.filter(r => r.jumps).length); }
