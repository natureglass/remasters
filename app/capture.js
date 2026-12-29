// Reads the capture buffer written by core/capture.inc.
export const LINES = 240, SLOTS = 42, MAX_SNAPS = 4;
export const F = { ON: 1, STE: 2, LEFTBLANK: 4, UNSUPPORTED: 1, OVERFLOW: 2, PACKED: 4 };

export class Capture {
  constructor(buf, L) {
    this.buf = buf;
    const h = new Uint32Array(buf, 0, 16);
    [, this.frame, this.flags, this.nsnap, this.ncram, this.w, this.h, this.cols, this.rows, this.maxSprites, this.ntab, this.ntbb, this.ntwb, this.satb] = h;
    this.lines = new Uint16Array(buf, L.lines, LINES * 16);
    this.slots = new Uint32Array(buf, L.slots, LINES * 3 * SLOTS);
    this.obj = new Uint32Array(buf, L.obj, LINES * 40);
    this.sat = new Uint16Array(buf, L.sat, 0x200);
    this.screen = new Uint8Array(buf, L.screen, LINES * 320 * 4); // BGRA
    this.hash = new Uint32Array(buf, L.hash, MAX_SNAPS * 0x800 * 2);
    this.vram = new Uint8Array(buf, L.vram, MAX_SNAPS * 0x10000);
    this.cram = new Uint8Array(buf, L.cram, LINES * 256); // BGRA, 64 colours per palette
  }
  // false when the picture can't be rebuilt and the original must be shown
  get usable() { return !(this.flags & (F.UNSUPPORTED | F.OVERFLOW)) && this.w > 0; }
  // The Studio only learns from frames without packed copies. That keeps the sheets of a round the same as before.
  get whole() { return this.flags === 0 && this.w > 0; }

  pixel(snap, tile, x, y) {
    const b = this.vram[snap * 0x10000 + tile * 32 + y * 4 + ((x >> 1) ^ 1)];
    return x & 1 ? b & 15 : b >> 4;
  }
  word(snap, addr) { const o = snap * 0x10000 + (addr & 0xfffe); return this.vram[o] | (this.vram[o + 1] << 8); }

  // Every hardware sprite in chain order, on or off the screen.
  sprites() {
    if (this._spr) return this._spr;
    const out = [], n = this.maxSprites, s = this.sat;
    let link = 0;
    if (this.nsnap) for (let k = 0; k < n; k++) {
      const y = (s[link * 4] & 0x1ff) - 128, sz = s[link * 4 + 1] >> 8;
      const attr = this.word(0, this.satb + link * 8 + 4), x = (this.word(0, this.satb + link * 8 + 6) & 0x1ff) - 128;
      out.push({ order: k, link, x, y, w: ((sz >> 2) & 3) + 1, h: (sz & 3) + 1, tile: attr & 0x7ff, hf: (attr >> 11) & 1, vf: (attr >> 12) & 1, pal: (attr >> 13) & 3, prio: attr >> 15, attr });
      link = s[link * 4 + 1] & 0x7f;
      if (!link || link >= n) break;
    }
    return this._spr = out;
  }
  // Identity of a block of tiles by content: 16 hex digits, '' when empty.
  blockHash(tile, count, snap = 0) {
    let a = 0x811c9dc5, b = 0x9e3779b9, any = 0;
    const o = snap * 0x1000;
    for (let i = 0; i < count; i++) {
      const t = (tile + i) & 0x7ff, ha = this.hash[o + t * 2], hb = this.hash[o + t * 2 + 1];
      any |= ha | hb;
      a = Math.imul(a ^ ha, 0x01000193); a ^= a >>> 15;
      b = Math.imul((b + hb) | 0, 0x85ebca6b); b ^= b >>> 13;
    }
    return any ? hex(a) + hex(b) : '';
  }
  spriteHash(s) { return s.hash ?? (s.hash = this.blockHash(s.tile, s.w * s.h)); }
  tileHash(t, snap = 0) { const o = (snap * 0x800 + t) * 2; return hex(this.hash[o]) + hex(this.hash[o + 1]); }
  palette(line = this.h >> 1) {
    const o = this.lines[line * 16 + 2] * 256, p = new Uint8Array(192);
    for (let i = 0; i < 64; i++) { p[i * 3] = this.cram[o + i * 4 + 2]; p[i * 3 + 1] = this.cram[o + i * 4 + 1]; p[i * 3 + 2] = this.cram[o + i * 4]; }
    return p;
  }
}
const hex = v => (v >>> 0).toString(16).padStart(8, '0');

// Plain JavaScript redraw. The tests use it to prove that the capture holds everything.
export function redraw(c, out = new Uint8Array(320 * 240 * 4), layers = { a: 1, b: 1, s: 1 }) {
  for (let y = 0; y < c.h; y++) {
    const l = y * 16, flags = c.lines[l], snap = c.lines[l + 1], pal = c.lines[l + 2] * 256, nobj = c.lines[l + 3];
    const as = c.lines[l + 4], bs = c.lines[l + 5], a0 = c.lines[l + 6], a1 = c.lines[l + 7], w0 = c.lines[l + 8], w1 = c.lines[l + 9];
    const ste = flags & F.STE;
    const slot = (p, x) => {
      const i = x + 16, s = c.slots[(y * 3 + p) * SLOTS + (i >> 3)];
      let fx = i & 7, fy = (s >> 16) & 7;
      if (s & 0x800) fx ^= 7; if (s & 0x1000) fy ^= 7;
      return ((s >> 9) & 0x70) | c.pixel(snap, s & 0x7ff, fx, fy);
    };
    for (let x = 0; x < c.w; x++) {
      let b = 0, a = 0, s = 0;
      const blank = !(flags & F.ON) || (flags & F.LEFTBLANK && x < 8) || (x >= c.lines[l + 11] && x < c.lines[l + 12]);
      if (!blank) {
        if (layers.b) b = slot(1, x - bs);
        if (layers.a) { if (x >= w0 && x < w1) a = slot(2, x); else if (x >= a0 && x < a1) a = slot(0, x - as); }
        if (layers.s) for (let k = 0; k < nobj; k++) {
          const o = (y * 20 + k) * 2, u = c.obj[o], v = c.obj[o + 1];
          const px = x - ((u >>> 16) - 128), vis = (v >>> 24) * 8;
          if (px < 0 || px >= vis) continue;
          const sz = (v >> 8) & 15, w = (sz >> 2) + 1, h = (sz & 3) + 1;
          let sx = px, sy = v & 31;
          if (u & 0x800) sx = w * 8 - 1 - sx; if (u & 0x1000) sy = h * 8 - 1 - sy;
          const p = c.pixel(snap, ((u & 0x7ff) + (sx >> 3) * h + (sy >> 3)) & 0x7ff, sx & 7, sy & 7);
          if (p) { s = ((u >> 9) & 0x70) | p; break; }
        }
      }
      const ap = a & 64, bp = b & 64, ao = a & 15, bo = b & 15, so = s & 15;
      let bg = ap && ao ? a : bp && bo ? b : ao ? a : bo ? b : 0;
      let col = bg & 63, I = ste && !blank ? (ap | bp ? 1 : 0) : 1;
      if (so && (s & 64 || !(bg & 64))) {
        const i = s & 63;
        if (ste && i === 62) I++; else if (ste && i === 63) I = 0;
        else { col = i; if (ste && (s & 64 || i === 14 || i === 30 || i === 46)) I = 1; }
      }
      if (!(col & 15)) col = 0;
      const o = (y * 320 + x) * 4;
      for (let k = 0; k < 3; k++) {
        const v = c.cram[pal + col * 4 + k];
        out[o + k] = I === 1 ? v : I ? v / 2 + 119 : v / 2;
      }
      out[o + 3] = 255;
    }
  }
  return out;
}
