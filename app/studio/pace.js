// Does the game slow down when a lot goes on? Plays moments from the recordings again with a faster processor, and counts
// how often things move. When they move more often then, the processor was holding the game back.
import { Capture } from '../capture.js';
import { SPEEDS } from '../hd/pack.js';
import { walk } from './tree.js';

const LONG = 90, MOMENTS = 160, FINE = 30, SETTLE = 8; // frames per moment, moments to look at, how many of the slow ones get a closer look

export async function pace(core, rom, region, segs, { progress, stopped } = {}) {
  let buf, last = 0; const { layout } = core, total = segs.reduce((a, s) => a + (s.clock ? 0 : s.pads.length / 2), 0), every = Math.max(60, Math.floor(total / MOMENTS)), fast = SPEEDS.at(-1), slow = [];
  // how often things moved, or null when there is nothing to see. The first frames don't count: the speed changed there
  const moves = (from, pads, at, speed) => {
    core.restore(from); core.clock(speed); let was = null, n = 0, dark = 0, few = 0;
    for (let i = 0; i < LONG; i++) {
      const o = Math.min(at + i, pads.length / 2 - 1) * 2; core.setCapture(1); core.frame(pads[o], pads[o + 1], 0); if (i < SETTLE) continue; buf = core.capture(buf); const c = new Capture(buf, layout); if (!c.usable || !c.nsnap) return null;
      const l = c.sprites().filter(s => s.x > -s.w * 8 && s.x < c.w && s.y > -s.h * 8 && s.y < c.h), key = l.map(s => s.x + ',' + s.y).join(); if (l.length < 4) few++; if (Math.max(...c.palette(112)) < 60) dark++; if (was !== null && key !== was) n++; was = key;
    }
    return dark > 4 || few > LONG / 3 ? null : n;
  };
  // frames before each piece, so that the moments are spread over all of them
  let n = 0, look = null, seen = 0; const before = segs.map(s => { const v = n; if (!s.clock) n += s.pads.length / 2; return v; }), say = async v => { progress?.(v); await new Promise(r => setTimeout(r)); return !stopped?.(); };
  const done = await walk(core, rom, region, segs, { want: (i, f) => !segs[i].clock && (before[i] + f) % every === every - 1, each: (i, f) => { look = core.snap(); const { pads } = segs[i], a = moves(look, pads, f + 1, 1), b = a === null || a < LONG / 15 ? null : moves(look, pads, f + 1, fast); if (b !== null) { seen++; if (b - a >= 3 && b >= a * 1.08) slow.push({ from: look, pads, at: f + 1, a, b }); } core.restore(look); }, progress: v => progress?.(v * 0.7), stopped });
  if (!done) return null; slow.sort((x, y) => y.b / y.a - x.b / x.a); const some = slow.filter((_, i) => i % Math.ceil(slow.length / FINE) === 0), sum = SPEEDS.map(() => 0);
  for (const [n, m] of some.entries()) { if (!await say(0.7 + 0.3 * n / some.length)) return null; SPEEDS.forEach((s, i) => { sum[i] += s === 1 ? m.a : s === fast ? m.b : moves(m.from, m.pads, m.at, s) ?? m.a; }); }
  const best = Math.max(...sum), i = sum.findIndex(v => v >= sum[0] + (best - sum[0]) * 0.95);
  // gain: how much faster the slowest moments get. always: nearly every moment gets faster, so the game may not keep a pace of its own
  return { seen, slow: slow.length, speed: some.length ? SPEEDS[i] : 1, gain: some.length ? Math.max(...some.map(m => m.b / m.a)) : 1, always: seen > 5 && slow.length > seen * 0.7, sum };
}
