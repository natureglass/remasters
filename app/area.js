// The display area. Some games leave part of the screen empty: Xenon 2 has a black bar of 24 lines, below the picture in
// the levels, and half of it above on other screens. A remaster can say which areas the game uses. The player shows the
// one that fits, and the whole picture as soon as something is drawn outside of it, so nothing gets lost. Only an area with
// 'always' stays: that is for games that leave rubbish at an edge.
const LEAVE = 3, RETURN = 12; // frames with something in the bars before they show, and without before they go

const pixels = c => c._px ??= new Uint32Array(c.buf, c.screen.byteOffset, c.screen.byteLength >> 2);
const flat = (p, v, x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0, o = y * 320 + x0; x < x1; x++, o++) if (p[o] !== v) return false; return true; };

// How much of this picture is empty at the top, the bottom, the left and the right, or null when all of it is.
export function bars(c) {
  const p = pixels(c), W = c.w, H = c.h, v = p[(H - 1) * 320], u = p[0]; let t = 0, b = 0, l = 0, r = 0; if (!W) return null;
  while (b < H && flat(p, v, 0, H - 1 - b, W, H - b)) b++; if (b === H) return null; while (flat(p, u, 0, t, W, t + 1)) t++; while (l < W && flat(p, u, l, t, l + 1, H - b)) l++; const z = p[t * 320 + W - 1]; while (r < W - l && flat(p, z, W - 1 - r, t, W - r, H - b)) r++; return [t, b, l, r];
}
// Counts the empty borders over many pictures of a game, to find out which areas it uses.
export class Borders {
  constructor() { this.n = new Map(); }
  add(c) { const b = bars(c); if (b) { const k = [c.w, c.h, ...b].join(); this.n.set(k, (this.n.get(k) || 0) + 1); } }
  areas() {
    const all = [...this.n].map(([k, n]) => [k.split(',').map(Number), n]), total = all.reduce((a, q) => a + q[1], 0); if (total < 30) return [];
    // a real bar is always just as high. A dark corner of a level is not
    const often = all.filter(q => q[1] >= total * 0.08).sort((a, b) => b[1] - a[1]), full = often.filter(([[, , ...b]]) => b.every(v => !v)).reduce((a, q) => a + q[1], 0);
    const l = often.filter(([[W, H, t, b, x, r]]) => t + b + x + r >= 8 && H - t - b >= H * 0.6 && W - x - r >= W * 0.6), least = l.filter(([a]) => !l.some(([b]) => b !== a && b[0] === a[0] && b[1] === a[1] && b.slice(2).every((v, i) => v <= a[i + 2]))); if (!least.length || least.reduce((a, q) => a + q[1], 0) < full * 0.5) return [];
    return least.slice(0, 6).map(([[W, H, t, b, x, r]]) => ({ of: [W, H], show: [x, t, W - x - r, H - t - b] }));
  }
}

export class Area {
  constructor() { this.whole = false; this.set([]); }
  set(list) { this.list = list || []; this.now = undefined; this.count = 0; this.changed = true; }
  // whole: show everything, for somebody who is setting the areas
  all(on) { if (this.whole !== on) { this.whole = on; this.now = undefined; this.changed = true; } }
  own(W, H) { return this.whole ? [] : this.list.filter(a => a.of[0] === W && a.of[1] === H); }
  // is there nothing outside of it? The bars have one colour, all of them
  fits(c, { show: [x, y, w, h] }) { const p = pixels(c), W = c.w, H = c.h, v = y ? p[0] : y + h < H ? p[(H - 1) * 320] : x ? p[0] : p[W - 1]; return flat(p, v, 0, 0, W, y) && flat(p, v, 0, y + h, W, H) && flat(p, v, 0, y, x, y + h) && flat(p, v, x + w, y, W, y + h); }
  // Looks at the next picture. True when another part of it is to be shown from now on.
  step(c) {
    const was = this.now, l = this.own(c.w, c.h), first = this.changed; this.changed = false; if (!l.length) { this.now = null; return first || was !== null; }
    if (was && !l.includes(was)) this.now = undefined; const p = pixels(c); if (this.now !== undefined && flat(p, p[0], 0, 0, c.w, c.h)) return first; // between two screens
    if (this.now && this.fits(c, this.now)) { this.count = 0; return first; } const next = l.find(a => a !== this.now && this.fits(c, a)) || l.find(a => a.always) || null;
    if (this.now === undefined) this.now = next || l[0]; else if (next === this.now) this.count = 0; else if (next?.always && !this.now) this.now = next; else if (++this.count >= (this.now ? LEAVE : RETURN)) { this.now = next; this.count = 0; } return first || was !== this.now;
  }
  // The shape of the screen, and where the whole picture goes on it, in percent. The shape stays the same while a game
  // changes areas: then the picture fits inside.
  layout(W, H) {
    const base = H > 224 ? 4 / 3 : 10 / 7, l = this.own(W, H); if (!l.length) return { ratio: base, x: 0, y: 0, w: 100, h: 100 };
    const bw = Math.max(...l.map(a => a.show[2])), bh = Math.max(...l.map(a => a.show[3])), ratio = base * (bw / W) / (bh / H), [x, y, w, h] = this.now ? this.now.show : [0, 0, W, H], shape = base * (w / W) / (h / H);
    const wide = shape >= ratio, cw = wide ? 100 * W / w : 100 * (H / h) * base / ratio, ch = wide ? 100 * (W / w) * ratio / base : 100 * H / h; return { ratio, x: (100 - cw * w / W) / 2 - cw * x / W, y: (100 - ch * h / H) / 2 - ch * y / H, w: cw, h: ch };
  }
}
