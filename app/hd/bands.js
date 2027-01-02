// Finds where on a large background map the screen currently is.
// Used by the player (to place HD backgrounds) and the Studio (to build the map).
import { SLOTS } from '../capture.js';

export const tileKey = (a, b) => a * 0x100000 + (b >>> 12);
export const keyOfHash = h => tileKey(parseInt(h.slice(0, 8), 16), parseInt(h.slice(8), 16) | 0);
// Stars and sparks: up to three dots anywhere, or up to five close together. at(i) tells whether pixel i of 64 differs.
export function fewDots(at) {
  let n = 0, x0 = 8, x1 = 0, y0 = 8, y1 = 0; for (let i = 0; i < 64; i++) if (at(i)) { if (++n > 5) return false; const x = i & 7, y = i >> 3; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  return n < 4 || (x1 - x0 < 3 && y1 - y0 < 3);
}
const wrap = (d, n) => ((d % n) + n + (n >> 1)) % n - (n >> 1);

// One entry per strip of tiles on the screen, top to bottom. A strip has one tile row and one
// horizontal position; planes that scroll line by line produce several strips per row.
export function bands(c, p) {
  const out = []; let last = -1, j = -1, pr = -1, cols = p === 2 ? (c.w > 256 ? 64 : 32) : c.cols;
  for (let y = 0; y < c.h; y++) {
    const l = y * 16;
    if (!(c.lines[l] & 1) || (p === 0 && c.lines[l + 6] === c.lines[l + 7]) || (p === 2 && c.lines[l + 8] === c.lines[l + 9])) { last = -1; continue; }
    const o = (y * 3 + p) * SLOTS; let i = 0, s = 0;
    for (; i < SLOTS; i++) if ((s = c.slots[o + i])) break;
    if (i === SLOTS) { last = -1; continue; }
    const cell = s >>> 20, r = Math.floor(cell / cols), nc = ((cell % cols) - i + cols) % cols, id = r * 256 + nc;
    if (id === last) continue; last = id;
    if (r !== pr) { j++; pr = r; }
    const row = []; let solid = 0;
    for (; i < SLOTS; i++) { s = c.slots[o + i]; if (!s) continue; const t = s & 0x7ff, h = (c.lines[l + 1] * 0x800 + t) * 2, k = tileKey(c.hash[h], c.hash[h + 1]); if (k) solid++; row.push({ i, cell: s >>> 20, k, t, fl: (s >> 11) & 3, pal: (s >> 13) & 3 }); }
    out.push({ j, r, nc, y, row, solid });
  }
  out.cols = cols; out.rows = p === 2 ? 32 : c.rows; out.solid = out.reduce((n, b) => n + b.solid, 0);
  return out;
}

// map: { get(R, C) -> tile id or -1, id(cell) -> tile id or -1, at(id) -> [[R, C], ...], row(R, id) -> [C, ...] }
export function place(list, map, prev) {
  if (!list.length) return null;
  let R0, offset;
  if (!prev) {
    // levels repeat themselves, so try the most likely places and keep the one that fits best
    const votes = new Map();
    for (const b of list) for (const q of b.row) {
      if (!q.k) continue; const id = map.id(q); if (id < 0) continue; const at = map.at(id); if (!at || at.length > 64) continue;
      for (const [R, C] of at) { const k = (R - b.j + 4096) * 65536 + C - q.i - b.nc + 32768; votes.set(k, (votes.get(k) || 0) + 1 / at.length); }
    }
    let best = null;
    for (const [k] of [...votes].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
      const f = place(list, map, { R0: Math.floor(k / 65536) - 4096, r0: list[0].r, offset: k % 65536 - 32768, rows: new Map() });
      if (!best || f.hit > best.hit) best = f; if (best.score > 0.995 && best.known > list.solid * 0.95) break;
    }
    return best;
  }
  { R0 = prev.R0 + wrap(list[0].r - prev.r0, list.rows); offset = prev.offset; }
  const out = { R0, r0: list[0].r, offset, rows: new Map(), known: 0, hit: 0, outside: 0, bands: [] };
  const count = (b, R, dc) => { let n = 0, k = 0; for (const q of b.row) { const t = map.get(R, q.i + dc); if (t < 0) continue; k++; if (t === map.id(q)) n++; } return [n, k]; };
  // rows that just came into view line up with the ones already followed, however far the level has scrolled
  let off = offset; if (prev) for (const b of list) { const was = prev.rows.get(R0 + b.j); if (was) { off = was.dc + wrap(b.nc - was.nc, list.cols) - b.nc; break; } }
  out.offset = off;
  for (const b of list) {
    const R = R0 + b.j, was = prev?.rows.get(R); let dc = was ? was.dc + wrap(b.nc - was.nc, list.cols) : off + b.nc;
    let [n, k] = count(b, R, dc);
    if (b.solid > 4 && n < k * 0.6) { // this strip moves at its own speed: look along its row
      const v = new Map(); let best = n, at = dc;
      for (const q of b.row) { if (!q.k) continue; const id = map.id(q); if (id < 0) continue; const cs = map.row(R, id); if (!cs || cs.length > 48) continue; for (const C of cs) { const d = C - q.i, m = (v.get(d) || 0) + 1; v.set(d, m); if (m > best) { best = m; at = d; } } }
      if (at !== dc && best > Math.max(n, b.solid * 0.4)) { dc = at; [n, k] = count(b, R, dc); }
    }
    off = dc - b.nc; out.rows.set(R, { dc, nc: b.nc }); out.known += k; out.hit += n; if (map.outside) for (const q of b.row) if (q.k && map.outside(R, q.i + dc)) out.outside++; out.bands.push({ b, R, dc });
  }
  out.score = out.known ? out.hit / out.known : 0;
  return out;
}

// How far the two layers scrolled from one picture to the next, in pixels: [[x, y] of the near one, [x, y] of the far one].
// Positive is where the camera went. null at the first picture and after a jump, such as a new level.
const wrapTo = (v, n) => ((v + n / 2) % n + n) % n - n / 2;
export class Scroll {
  step(c, dt) {
    const o = (Math.min(c.h - 1, 60)) * 16, a = c.lines[o + 13], b = c.lines[o + 14], v = c.lines[o + 15], columns = (c.lines[15] & 0x8000) !== 0, at = [a & 1023, columns ? 0 : a >> 10 | (v & 31) << 6, b & 1023, columns ? 0 : b >> 10 | (v >> 5 & 31) << 6], was = this.at; this.at = at;
    if (!was || dt <= 0 || dt >= 8) return null;
    const d = at.map((q, i) => wrapTo(q - was[i], i & 1 ? 2048 : 1024)), lim = 9 * dt + 3, small = q => Math.abs(q) <= lim ? q : 0, tile = q => { const e = wrapTo(q, 16); return Math.abs(q) > lim && Math.abs(q) < 24 && Math.abs(e) <= lim ? e : small(q); }; // some games draw their near layer anew, one block further, instead of scrolling on
    return [[-tile(d[0]) || 0, tile(d[1])], [-small(d[2]) || 0, small(d[3])]];
  }
}
