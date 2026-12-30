// Exploring a game goes in many directions, so what was played is a tree. Every piece holds button presses (both
// players, frame by frame), memory changes and the speed of the processor when that isn't the usual one, and goes on where another piece ended ('from'), or starts when the
// console is switched on.
import { pokes } from '../core.js';

// Everything from power-on up to the end of piece k, as one recording.
export function path(segs, k) {
  const way = []; for (let i = k; i >= 0; i = segs[i].from ?? -1) way.push(segs[i]); way.reverse(); const n = way.reduce((a, s) => a + s.pads.length, 0), pads = new Uint16Array(n), set = [], clock = []; let at = 0;
  for (const s of way) { pads.set(s.pads, at); if ((s.clock || 1) !== (clock.at(-1)?.[1] || 1)) clock.push([at / 2, s.clock || 1]); for (const [a, b, c, v] of s.set || []) set.push([a + at / 2, b + at / 2, c, v]); at += s.pads.length; } return { pads, set, ...(clock.length ? { clock } : {}), begin: way[0]?.begin, start: (n - (segs[k]?.pads.length || 0)) / 2 };
}
// Leaves out what isn't needed to get to the pieces that are.
export function prune(segs, needed) {
  const keep = segs.map((s, i) => needed(s, i)); for (let i = segs.length - 1; i >= 0; i--) if (keep[i] && segs[i].from >= 0) keep[segs[i].from] = true; const to = []; const out = [];
  segs.forEach((s, i) => { if (keep[i]) { to[i] = out.length; out.push({ ...s, from: s.from >= 0 ? to[s.from] : -1 }); } }); return out;
}
// Plays all pieces, each of them once. ready(): called once the console is on. want(i, frame): look at this frame? each(i, frame): called for those, after
// the frame. cut(i): the picture jumps here.
export async function walk(core, rom, region, segs, { ready, want, each, cut, progress, stopped }) {
  core.start(rom, 48000, region); core.silent(1); ready?.(); const zero = core.snap(), kids = segs.map(() => []), stack = []; let done = 0, last = 0; const all = segs.reduce((a, s) => a + s.pads.length / 2, 0) || 1;
  for (let i = segs.length - 1; i >= 0; i--) if (segs[i].from >= 0) kids[segs[i].from].unshift(i); else stack.push([i, zero]);
  while (stack.length) {
    const [i, from] = stack.pop(), s = segs[i], n = s.pads.length / 2, cheat = pokes(s.set, core.poke); if (from) { core.restore(from); cut?.(i); } if (s.begin?.sram) core.setSram(s.begin.sram); if (s.begin?.state) core.load(s.begin.state); core.clock(s.clock);
    for (let f = 0; f < n; f++) { const look = want(i, f), warm = look || (f + 1 < n && want(i, f + 1)); cheat(f); core.setCapture(warm); core.frame(s.pads[f * 2], s.pads[f * 2 + 1], warm ? 0 : 1); if (look) each(i, f); /* sprites are read one frame ahead */
      if (++done % 200 === 0 && Date.now() - last > 60) { last = Date.now(); progress?.(done / all); await new Promise(r => setTimeout(r)); if (stopped?.()) return false; } }
    const k = kids[i]; if (k.length === 1) stack.push([k[0], null]); else if (k.length) { const p = core.snap(); for (let q = k.length - 1; q >= 0; q--) stack.push([k[q], p]); }
  }
  return true;
}
