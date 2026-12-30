// Which parts of the cartridge hold pictures, and how much of that has been on the screen. An estimate: a ROM has no
// list of contents. Pictures stored as they are can be recognised and ticked off; packed ones can't, and then the
// share of the cartridge that the game has opened so far has to do.
const SIZE = 32, RUN = 16;

import { splitRom } from '../hd/pack.js';
export class RomMap {
  // index: false for one that only adds up what others found
  constructor(all, { index = true } = {}) {
    const { rom } = splitRom(all); // without an add-on
    this.rom = rom; this.n = rom.length & ~1; this.seen = new Uint8Array(this.n >> 1); this.log = new Uint8Array(this.n >> 1); this.asked = new Set(); this.plain = 0; this.packed = 0;
    let end = this.n; while (end > 512 && rom[end - 1] === rom[this.n - 1]) end--; this.end = Math.min(this.n, end + 64); // the empty rest of the chip
    this.areas = this.pictures(); if (index) this.index();
  }
  key(b, o) { return (Math.imul((b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) ^ Math.imul(b[o + 12] << 24 | b[o + 13] << 16 | b[o + 14] << 8 | b[o + 15], 0x9e3779b1), 0x85ebca6b) ^ Math.imul(b[o + 24] << 24 | b[o + 25] << 16 | b[o + 26] << 8 | b[o + 27], 0xc2b2ae35)) >>> 12; }
  index() { this.head = new Int32Array(1 << 20).fill(-1); this.next = new Int32Array(this.n >> 1); for (let o = 0; o + SIZE <= this.end; o += 2) { const k = this.key(this.rom, o); this.next[o >> 1] = this.head[k]; this.head[k] = o; } }

  // Areas that look like pictures: in a tile, a line of pixels resembles the line above it, and neighbours are alike.
  // Program code, tables and packed data don't do that. Judged in pieces of 16 tiles.
  pictures() {
    const { rom, end } = this, out = new Uint8Array(this.n >> 1), W = SIZE * RUN, step = SIZE * 4;
    for (let o = 0; o + W <= end; o += step) if (picture(looks(rom, o, W))) out.fill(1, o >> 1, (o + W) >> 1);
    return out;
  }
  // Ticks off a tile that was on the screen. px: its 32 bytes in the order of the cartridge.
  add(id, px) {
    if (this.asked.has(id)) return; this.asked.add(id); const uses = new Set(px); if (uses.size < 3) return; let hit = 0; // nearly empty tiles are found anywhere
    for (let o = this.head[this.key(px, 0)]; o >= 0 && hit < 16; o = this.next[o >> 1]) { let i = 0; while (i < SIZE && this.rom[o + i] === px[i]) i++; if (i === SIZE) { hit++; this.seen.fill(1, o >> 1, (o + SIZE) >> 1); } }
    if (hit) this.plain++; else this.packed++;
  }
  save() { return { seen: this.seen, log: this.log, plain: this.plain, packed: this.packed }; }
  open({ seen, log, plain, packed }) { this.seen.set(seen); this.log.set(log); this.plain = plain; this.packed = packed; }
  merge(m) { for (let i = 0; i < this.seen.length; i++) { this.seen[i] |= m.seen[i]; this.log[i] |= m.log[i]; } if (m.plain + m.packed > this.plain + this.packed) { this.plain = m.plain; this.packed = m.packed; } }
  // Takes over what the game used since the last time. Reading through a large part of the cartridge in one go is a
  // checksum, not the game using it.
  poll(core) {
    const l = core.romLog(this.n), log = this.log, n = this.end >> 1; core.forget(); let fresh = 0; for (let i = 0; i < n; i++) if (l[i] & 2 && !(log[i] & 2)) fresh++;
    const mask = fresh * 2 > Math.max(65536, this.end * 0.15) ? 13 : 15; for (let i = 0; i < n; i++) if (l[i]) log[i] |= l[i] & mask;
  }
  result() {
    const { log } = this;
    let pics = 0, got = 0, all = 0, open = 0; for (let i = 0; i < this.end >> 1; i++) { const s = this.seen[i], l = log[i], p = this.areas[i] || s; if (p) { pics++; if (s || (l & 2 && !(l & 4))) got++; } /* copied to video memory: a tile, so it has to be seen. Read by the program: stored in another way */ all++; if (l || s) open++; }
    // the more of the pictures are stored as they are, the more the ticked off ones count
    const known = this.plain + this.packed, stored = known >= 60 ? this.plain / known : 0, w = pics > all * 0.02 ? Math.max(0, Math.min(1, (stored - 0.1) / 0.25)) : 0;
    return { graphics: w * (got / (pics || 1)) + (1 - w) * open / all, stored, packs: known > 300 && stored < 0.1, open: open / all, pics: pics / all };
  }
  // The map as a strip of colours: 0 other, 1 pictures not seen yet, 2 seen pictures, 3 opened by the game
  strip(n) { const out = new Uint8Array(n), w = (this.end >> 1) / n; for (let k = 0; k < n; k++) { const c = [0, 0, 0, 0]; for (let i = Math.floor(k * w); i < Math.floor((k + 1) * w); i++) c[this.seen[i] ? 2 : this.areas[i] ? 1 : this.log[i] ? 3 : 0]++; out[k] = c.indexOf(Math.max(...c)); } return out; }
}
function looks(b, o, n) {
  let same = 0, all = 0, side = 0, sides = 0, solid = 0; const bytes = new Uint8Array(256); let kinds = 0;
  for (let t = o; t < o + n; t += SIZE) for (let r = 0; r < 8; r++) { const q = t + r * 4; for (let i = 0; i < 4; i++) { const v = b[q + i], h = v >> 4, l = v & 15; if (!bytes[v]) { bytes[v] = 1; kinds++; } if (v) solid++; if (h || l) { sides++; if (h === l) side++; } if (r) { const u = b[q + i - 4]; if (u || v) { all += 2; if (u >> 4 === h) same++; if ((u & 15) === l) same++; } } } }
  return { same: same / all, side: side / sides, solid: solid / n, kinds };
}
const picture = l => l.same > 0.19 && l.side > 0.17 && l.kinds > 6 && l.kinds < 130 && l.solid > 0.1;
export { looks, picture };
