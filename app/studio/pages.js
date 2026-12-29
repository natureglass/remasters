// Square sheets for image generators: everything a project holds, in large clear pictures with room around them.
// Generators return a square of their own size, shift things a little and know no transparency, so the way back
// brings each picture to its place, removes the plain background and lines it up with the original.
import * as P from './project.js';

const KEY = P.KEY, MARGIN = P.MARGIN, PAGE = 2048, SCENE = 1920, SIDE = 40, LAP = 6, CHANGES = -2, EMPTY = '0000000000000000';
export const STYLE = 'high-resolution digital painting with smooth shading, crisp edges, rich materials and soft highlights, in the spirit of a modern remake';
const KINDS = { sprites: 'Sprites', walls: 'Moving scenery', scenes: 'Backgrounds', letters: 'Text and small pieces' };
const classOf = d => d <= 24 ? 6 : d <= 40 ? 4 : d <= 72 ? 3 : d <= 136 ? 2 : 1;

// Plans sheets for everything that isn't on one yet. Sheets that exist never change, so one that somebody saved or
// shared stays valid for good. prefix: 'extra-' for what isn't part of the set that everybody has.
const EXTRA = 'extra-';
export function planPages(p, prefix = '') {
  // extra sheets that nobody has used yet can still be put together better
  const keep = (p.pages || []).filter(g => !prefix || !g.name.startsWith(EXTRA) || g.done || g.saved), numbers = {}; for (const g of keep) { const [, k, n] = /^(.*)-(\d+)$/.exec(g.name); numbers[k] = Math.max(numbers[k] || 0, +n); }
  const have = new Set(keep.flatMap(g => g.items.filter(it => it.t === 'frame').flatMap(it => [it.key, ...(it.same || []).map(q => q.key)])));
  const pages = [], open = new Map(); const add = kind => { const pg = { kind, size: kind === 'scenes' ? SCENE : PAGE, items: [] }; pages.push(pg); return pg; };
  const put = (kind, n, group) => {
    const room = n * n, key = kind + n, list = open.get(key) || []; open.set(key, list); let i = 0;
    while (i < group.length) { const left = group.length - i, fit = left <= room ? list.find(g => room - g.items.length >= left) : null; const pg = fit || add(kind); if (!fit) list.push(pg);
      const cell = Math.floor(PAGE / n); while (i < group.length && pg.items.length < room) { const it = group[i++], k = pg.items.length, s = Math.max(1, Math.min(12, Math.floor(cell / (Math.max(it.w, it.h) + 2 * MARGIN)))), w = (it.w + 2 * MARGIN) * s, h = (it.h + 2 * MARGIN) * s; pg.items.push(Object.assign(it, { s, x: (k % n) * cell + (cell - w >> 1), y: Math.floor(k / n) * cell + (cell - h >> 1) })); } }
  };
  // a picture that looks like an earlier one, or is its mirror image, gets a copy of its art
  const looks = new Map(), twin = f => {
    if (!f.px) return null; const [W, H] = f.size, b = solidBox(f.px, W, H); if (!b) return null; const [x0, y0, w, h] = b, get = (x, y) => f.px[(y0 + y) * W + x0 + x], list = looks.get(w + 'x' + h) || []; looks.set(w + 'x' + h, list); let all = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (get(x, y)) all++;
    for (const o of list) for (let fl = 0; fl < 4; fl++) { let bad = 0; const most = all * 0.03; for (let y = 0; y < h && bad <= most; y++) for (let x = 0; x < w; x++) if (get(x, y) !== o.get(fl & 1 ? w - 1 - x : x, fl & 2 ? h - 1 - y : y)) bad++; if (bad <= most) { o.it.same.push({ key: f.key, fl, dx: b[0], dy: b[1] }); return o.it; } }
    const it = { same: [], at: b }; list.push({ get, it }); return { fresh: it };
  };
  for (const o of p.objects) { const by = new Map(); o.frames.forEach(f => { if (have.has(f.key)) return; const t = twin(f); if (t && !t.fresh) return; const n = classOf(Math.max(...f.size)); if (!by.has(n)) by.set(n, []); by.get(n).push(Object.assign(t?.fresh || { same: [] }, { t: 'frame', id: o.id, key: f.key, w: f.size[0], h: f.size[1] })); }); for (const [n, g] of by) put('sprites', n, g); }
  // of the many ways scenery can look, take the few that show every piece at least once
  // sentences in a small font and counters are left to the sheet with letters: there, anything can stand next to anything
  const next = new Map(); for (const b of p.blocks || []) { const at = new Map(b.cells.map(c => [c[0] * 64 + c[1], c[2]])); for (const [r, c, h] of b.cells) { const n = at.get(r * 64 + c + 1); if (n) next.has(h) ? next.get(h).add(n) : next.set(h, new Set([n])); } }
  const words = b => { const l = b.cells.map(c => next.get(c[2])?.size || 0).filter(Boolean); return (l.length && l.reduce((a, n) => a + n, 0) / l.length > 3.4) || (new Set(b.px).size <= 5 && b.px.reduce((n, v) => n + (v > 0), 0) < b.px.length * 0.2); };
  const flat = b => b.cells.some(([r, c]) => { const o = (r * b.w * 8 + c) * 8, v = b.px[o]; for (let y = 0; v && y < 8; y++) for (let x = 0; x < 8; x++) if (b.px[o + y * b.w * 8 + x] !== v) return false; return !!v; }); // caught during a hit flash
  const need = new Set(p.tiles.map(t => t.h)); for (const g of keep) for (const it of g.items) if (it.t === 'tile') need.delete(it.id); else if (it.t === 'wall') find(p, it)?.tiles.forEach(h => need.delete(h)); const left = (p.blocks || []).filter(b => !words(b)), fresh = b => b.tiles.filter(h => need.has(h)).length;
  while (left.length) { let best = -1, v = 0; left.forEach((b, i) => { const n = fresh(b), s = n < 1 ? 0 : (n + n / (b.w * b.h) * 4) * (flat(b) ? 0.2 : 1); if (s > v) { v = s; best = i; } }); if (best < 0) break; const [b] = left.splice(best, 1); b.tiles.forEach(h => need.delete(h)); put('walls', classOf(Math.max(b.w, b.h) * 8), [{ t: 'wall', id: b.id, w: b.w * 8, h: b.h * 8 }]); }
  // walk over every map and skip what an earlier sheet already covers, here or elsewhere
  const done = new Map(p.scenes.map(s => [s.id, new Uint8Array(s.w * s.h)])), solid = (s, i) => s.map[i] >= 0 && s.tiles[s.map[i] >> 2] !== EMPTY;
  const cover = it => { for (const [o, R, C] of places(p, find(p, it), it)) { const e = done.get(o.id); for (let y = 0; y < it.H; y++) for (let x = 0; x < it.W; x++) e[(R + y) * o.w + C + x] = 1; } }; for (const g of keep) for (const it of g.items) if (it.t === 'scene' && find(p, it)) cover(it);
  for (const s of [...p.scenes].sort((a, b) => (b.weight || 0) - (a.weight || 0))) { const d = done.get(s.id), side = Math.min(SIDE, Math.max(s.w, s.h)), W = Math.min(side, s.w), H = Math.min(side, s.h);
    for (;;) { let i = 0; while (i < d.length && (d[i] || !solid(s, i))) i++; if (i === d.length) break; const r = Math.max(0, Math.min(s.h - H, Math.floor(i / s.w) - (Math.floor(i / s.w) ? LAP : 0))); let cMin = i % s.w; for (let y = r; y < r + H; y++) for (let x = 0; x < cMin; x++) if (!d[y * s.w + x] && solid(s, y * s.w + x)) cMin = x; const c = Math.max(0, Math.min(s.w - W, cMin - (cMin ? LAP : 0)));
      const it = { t: 'scene', id: s.id, r, c, W, H }; for (const [o, R, C] of places(p, s, it)) { const e = done.get(o.id); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) e[(R + y) * o.w + C + x] = 1; } for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[(r + y) * s.w + c + x] = 1;
      const pg = add('scenes'), k = Math.floor(SCENE / (Math.max(W, H) * 8)); pg.items.push({ ...it, w: W * 8, h: H * 8, s: k, x: SCENE - W * 8 * k >> 1, y: SCENE - H * 8 * k >> 1 }); } }
  const letters = p.tiles.filter(t => need.has(t.h)).sort((a, b) => (b.weight || 0) - (a.weight || 0)); for (let i = 0; i < letters.length; i += 100) { const pg = add('letters'); letters.slice(i, i + 100).forEach((t, k) => pg.items.push({ t: 'tile', id: t.h, w: 8, h: 8, s: 14, x: (k % 10) * 204 + 4 + 46, y: Math.floor(k / 10) * 204 + 4 + 46 })); }
  // most useful first: what is on the screen longest. Parts of a level stay in order.
  weigh(p, [...keep, ...pages]);
  const order = Object.keys(KINDS); pages.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.kind === 'scenes' ? 0 : b.weight - a.weight)); for (const g of pages) { name(g, prefix, numbers); g.code = P.codeOf(g); }
  return p.pages = [...keep, ...pages];
}
const name = (g, prefix, numbers) => { const k = prefix + g.kind, n = numbers[k] = (numbers[k] || 0) + 1; g.name = `${k}-${String(n).padStart(2, '0')}`; };
export function weigh(p, pages = p.pages) { for (const g of pages) g.weight = Math.round(g.items.reduce((n, it) => n + worth(p, it), 0)); }
function worth(p, it) {
  const o = find(p, it); if (!o) return 0; if (it.t === 'frame') { const l = [it.key, ...(it.same || []).map(q => q.key)]; return p.objects.reduce((n, o) => n + o.frames.reduce((n, f) => n + (l.includes(f.key) ? f.seen * f.size[0] * f.size[1] : 0), 0), 0); }
  if (it.t === 'tile') return o.weight || 0; if (it.t === 'wall') { const l = new Set(o.tiles); return p.tiles.reduce((n, t) => n + (l.has(t.h) ? t.weight || 0 : 0), 0); }
  return (o.weight || 0) * Math.min(1, it.W * it.H / (o.w * o.h));
}
// The few sheets that make the biggest difference: together most of what players see.
export function firstPages(p, part = 0.8) { const list = p.pages.filter(g => !g.spare), all = list.reduce((n, g) => n + (g.weight || 0), 0), l = [...list].sort((a, b) => b.weight - a.weight), out = []; let n = 0; for (const g of l) { if (n >= all * part) break; out.push(g); n += g.weight; } return { pages: out, share: all ? n / all : 0, done: all ? list.reduce((n, g) => n + (g.done ? g.weight : 0), 0) / all : 0 }; }
const solidBox = (px, W, H) => { let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; } return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]; };
// Everywhere the same piece of background appears, on this map and on others of the same layer.
function places(p, s, it) {
  const out = [], cells = []; for (let y = 0; y < it.H; y++) for (let x = 0; x < it.W; x++) { const v = s.map[(it.r + y) * s.w + it.c + x]; if (v >= 0 && s.tiles[v >> 2] !== EMPTY) cells.push([y, x, s.tiles[v >> 2] + (v & 3)]); }
  if (!cells.length) return p.scenes.includes(s) ? [[s, it.r, it.c]] : []; const stride = Math.max(1, Math.floor(cells.length / 97)), probe = cells.filter((_, i) => i % stride === 0);
  for (const o of p.scenes) { if (o.plane !== s.plane || o.w < it.W || o.h < it.H) continue; const at = (y, x) => { const v = o.map[y * o.w + x]; return v < 0 ? null : o.tiles[v >> 2] + (v & 3); };
    for (let R = 0; R <= o.h - it.H; R++) for (let C = 0; C <= o.w - it.W; C++) { if (o === s && R === it.r && C === it.c) { out.push([o, R, C]); continue; } const ok = (l, most) => { let bad = 0; for (const [y, x, h] of l) { const v = at(R + y, C + x); if (v !== null && v !== h && ++bad > most) return false; } return true; }; if (ok(probe, probe.length * 0.04) && ok(cells, cells.length * 0.015)) { let known = 0; for (const [y, x] of cells) if (at(R + y, C + x) !== null) known++; if (known > cells.length * 0.9) out.push([o, R, C]); } } }
  return out;
}

const find = (p, it) => it.t === 'frame' ? p.objects.flatMap(o => o.frames).find(f => f.key === it.key) : it.t === 'wall' ? p.blocks.find(b => b.id === it.id) || p.archive?.blocks.find(b => b.id === it.id) : it.t === 'scene' ? p.scenes.find(s => s.id === it.id) || p.archive?.scenes.find(s => s.id === it.id) : p.tiles.find(t => t.h === it.id);
// The original picture of one item, without margin.
function art(it, o) {
  if (it.t === 'tile') return P.original({ px: o.px.map(v => v ? 64 | (o.pal << 4) | v : 0), palette: o.palette }, 8, 8);
  if (it.t !== 'scene') return P.original(o, it.w, it.h);
  const c = P.canvas(it.w, it.h), cx = c.getContext('2d'); cx.drawImage(P.original(o, o.w * 8, o.h * 8), -it.c * 8, -it.r * 8);
  for (let y = 0; y < it.H; y++) for (let x = 0; x < it.W; x++) if (o.map[(it.r + y) * o.w + it.c + x] === CHANGES) cx.clearRect(x * 8, y * 8, 8, 8); // painted with the moving scenery
  return c;
}
const pad = it => it.t === 'scene' ? 0 : it.t === 'tile' ? 0 : MARGIN;

export function drawPage(p, pg, size = pg.size) {
  const c = P.canvas(size, size), cx = c.getContext('2d', { willReadFrequently: true }); cx.scale(size / pg.size, size / pg.size); cx.fillStyle = `rgb(${KEY})`; cx.fillRect(0, 0, pg.size, pg.size); cx.imageSmoothingEnabled = false;
  for (const it of pg.items) { const o = find(p, it); if (!o || !o.px) continue; cx.drawImage(art(it, o), it.x + pad(it) * it.s, it.y + pad(it) * it.s, it.w * it.s, it.h * it.s); }
  return c;
}
export function prompt(p, pg) {
  const rules = `The background is plain magenta (#FF00FF). Keep it exactly that colour and completely flat, with no shadows, glow, outlines or gradients on it, and never use magenta or pink inside the artwork. Add no text, labels, borders or grid lines. Return one square image.`;
  const what = {
    sprites: `This is a sheet with separate sprites from an old 16-bit game. Redraw every sprite as ${STYLE}. Keep each one at exactly the same position, size, outline, pose and facing direction, and keep its main colours. Neighbouring pictures are often frames of one animation, so the same object must keep the same design, light direction and materials in each of them.`,
    walls: `This is a sheet with separate pieces of animated scenery from an old 16-bit game, such as plants and creatures that grow from a wall. Redraw every piece as ${STYLE}. Keep each one at exactly the same position, size, outline and pose, and keep its main colours. Similar pieces are frames of one animation and must keep the same design.`,
    scenes: `This is one part of a tall level map from an old 16-bit game. Redraw it as ${STYLE}. Every shape must stay at exactly the same position and size, right up to the edges of the image, because the next part of the map continues there. Keep the main colours and the light direction. The magenta areas are open space where another layer shows through.`,
    letters: `This is a sheet with small pieces from an old 16-bit game: letters, digits and bits of scenery, each 8 by 8 pixels. Redraw every piece smooth and sharp at exactly the same position and size, as clean high-resolution shapes in the same colours.`,
  }[pg.kind];
  return what + ' ' + rules;
}

/* which sheet is this? ------------------------------------------------------ */
// Generators give files names of their own. A painted sheet has its pictures in the same places, so it can be told
// from the others by its outline, its light and dark, and its colours.
const N = 64, seenPages = new WeakMap();
function sketch(src) {
  const c = P.canvas(N, N), cx = c.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high'; cx.drawImage(src, 0, 0, N, N); const d = cx.getImageData(0, 0, N, N).data, on = new Float32Array(N * N), l = new Float32Array(N * N), u = new Float32Array(N * N), v = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], m = Math.max(0, Math.min(1, (Math.min(r, b) - g - 24) / 180)) * (Math.abs(r - b) < 100 ? 1 : 0.4); on[i] = 1 - m; l[i] = (r + g * 2 + b) / 4; u[i] = r - g; v[i] = b - g; } return { on, l, u, v };
}
function alike(a, b) {
  let both = 0, any = 0; for (let i = 0; i < N * N; i++) { both += Math.min(a.on[i], b.on[i]); any += Math.max(a.on[i], b.on[i]); }
  const cor = (x, y) => { let n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0; for (let i = 0; i < N * N; i++) { if (a.on[i] < 0.5 || b.on[i] < 0.5) continue; n++; sx += x[i]; sy += y[i]; xx += x[i] * x[i]; yy += y[i] * y[i]; xy += x[i] * y[i]; } const q = Math.sqrt((xx - sx * sx / n) * (yy - sy * sy / n)); return n > 20 && q > 1 ? (xy - sx * sy / n) / q : 0; };
  return (any ? both / any : 0) * 0.5 + Math.max(0, cor(a.l, b.l)) * 0.3 + Math.max(0, cor(a.u, b.u)) * 0.1 + Math.max(0, cor(a.v, b.v)) * 0.1;
}
// named: the sheet that the file name points at. sure: by its code, so only a picture that clearly belongs elsewhere
// counts for more. Otherwise the picture decides, and the name when the picture looks at least a bit like that sheet.
export async function recognise(p, blob, named, sure) {
  let b; try { b = await createImageBitmap(blob); } catch { return null; } const ok = Math.abs(b.width / b.height - 1) < 0.02, s = ok && sketch(b); b.close(); if (!ok) return sure ? named : null;
  const l = []; for (const g of p.pages || []) { let q = seenPages.get(g); if (!q) { q = sketch(drawPage(p, g, 512)); seenPages.set(g, q); await new Promise(f => setTimeout(f)); } l.push([alike(s, q), g]); } l.sort((x, y) => y[0] - x[0]);
  const like = named ? l.find(q => q[1] === named)[0] : 0, best = l[0]?.[0] > 0.62 && l[0][0] - (l[1]?.[0] ?? 0) > 0.03 ? l[0][1] : null; if (sure) return like < 0.4 && best ? best : named; return best || (like > 0.4 ? named : null);
}

/* the way back ------------------------------------------------------------- */
// Removes the plain magenta everywhere, also from soft edges.
export function unkey(c) {
  const cx = c.getContext('2d', { willReadFrequently: true }), im = cx.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2], m = Math.min(r, b) - g; if (m <= 24) continue; const near = Math.min(1, Math.max(0, (m - 24) / 150)) * (Math.abs(r - b) < 90 ? 1 : 0.4), a = 1 - near; if (a <= 0.06) { d[i + 3] = 0; continue; } d[i] = Math.max(0, Math.min(255, (r - 255 * near) / a)); d[i + 1] = Math.min(255, g / a); d[i + 2] = Math.max(0, Math.min(255, (b - 255 * near) / a)); d[i + 3] = Math.round(d[i + 3] * a); }
  // soft edge pixels take the colour of the solid ones next to them, so no pink rim is left
  const { width: w, height: h } = c, solid = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) solid[i] = d[i * 4 + 3] >= 250 ? 1 : 0; const src = new Uint8ClampedArray(d);
  const inner = (x, y) => x > 0 && y > 0 && x < w - 1 && y < h - 1 && solid[y * w + x] && solid[y * w + x - 1] && solid[y * w + x + 1] && solid[(y - 1) * w + x] && solid[(y + 1) * w + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (!d[i + 3] || inner(x, y) || ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && solid[y * w + x]) || (solid[y * w + x] && Math.min(src[i], src[i + 2]) - src[i + 1] < 12)) continue; let n = 0, r = 0, g = 0, b = 0; for (let q = -3; q <= 3; q++) for (let p = -3; p <= 3; p++) if (x + p >= 0 && x + p < w && y + q >= 0 && y + q < h && inner(x + p, y + q)) { const k = ((y + q) * w + x + p) * 4; n++; r += src[k]; g += src[k + 1]; b += src[k + 2]; } if (n) { d[i] = r / n; d[i + 1] = g / n; d[i + 2] = b / n; } }
  cx.putImageData(im, 0, 0); return c;
}
function box(c) { const { width: w, height: h } = c, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 140) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]; }
// Puts a picture back over the original when the generator moved or resized it a little.
function align(c, want) {
  const have = box(c); if (!have || !want) return c; const sx = want[2] / have[2], sy = want[3] / have[3]; if (sx < 0.75 || sx > 1.34 || sy < 0.75 || sy > 1.34) return c;
  const o = P.canvas(c.width, c.height), cx = o.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high'; cx.drawImage(c, have[0], have[1], have[2], have[3], want[0], want[1], want[2], want[3]); return o;
}
function changed(a, b) { const p = x => x.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, x.width, x.height).data, A = p(a), B = p(b); let n = 0, all = 0; for (let i = 0; i < A.length; i += 16) { const u = A[i + 3] / 255, v = B[i + 3] / 255; if (u + v > 0.1) all++; if (Math.abs(A[i] * u - B[i] * v) + Math.abs(A[i + 1] * u - B[i + 1] * v) + Math.abs(A[i + 2] * u - B[i + 2] * v) + Math.abs(u - v) * 255 > 60) n++; } return n > Math.max(6, all * 0.01); }

export async function importPage(p, pg, blob) {
  let b; try { b = await createImageBitmap(blob); } catch { throw new Error('This file is not a picture the browser can read. Use PNG, JPG or WebP.'); }
  if (Math.abs(b.width / b.height - 1) > 0.02) { const m = `This picture is ${b.width} x ${b.height}, but the sheet is square. Ask for a square (1:1) picture.`; b.close(); throw new Error(m); }
  const S = p.scale, k = b.width / pg.size; let n = 0; const scenes = new Map(), hash = new Map(p.tiles.map(t => [t.h, t])), fresh = new Set();
  const cut = (it, m, s) => { const c = P.canvas((it.w + 2 * m) * s, (it.h + 2 * m) * s), cx = c.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high'; const q = pad(it) - m; cx.drawImage(b, (it.x + q * it.s) * k, (it.y + q * it.s) * k, (it.w + 2 * m) * it.s * k, (it.h + 2 * m) * it.s * k, 0, 0, c.width, c.height); return unkey(c); };
  const plain = (it, o, m, s) => { const c = P.canvas((it.w + 2 * m) * s, (it.h + 2 * m) * s), cx = c.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingEnabled = false; cx.drawImage(art(it, o), m * s, m * s, it.w * s, it.h * s); return c; };
  for (const it of pg.items) {
    const o = find(p, it); if (!o) continue;
    if (it.t === 'scene') {
      const paint = P.sceneScale(o, S), c = cut(it, 0, paint); if (!changed(c, plain(it, o, 0, paint))) continue; n++;
      for (const [s, R, C] of places(p, o, it)) { const q = P.sceneScale(s, S) * 8; let e = scenes.get(s.id); if (!e) { e = await P.sceneSheet(s, S, { bare: true }); scenes.set(s.id, e); if (!s.image) s.painted = new Uint8Array(s.w * s.h); } if (s.painted) for (let y = 0; y < it.H; y++) s.painted.fill(1, (R + y) * s.w + C, (R + y) * s.w + C + it.W); patch(e, c, C * q, R * q, it.W * q, it.H * q, LAP * q * 0.8, { left: C > 0, top: R > 0, right: C + it.W < s.w, bottom: R + it.H < s.h }); }
    } else if (it.t === 'frame') { const was = plain(it, o, MARGIN, S), c = cut(it, MARGIN, S); if (!changed(c, was)) continue; const a = align(c, box(was)); o.hd[0] = await P.toBlob(a); n++; for (const q of it.same || []) { const f = p.objects.flatMap(o => o.frames).find(f => f.key === q.key); if (!f) continue; const [w, h] = P.cellSize(f, S), u = P.canvas(w, h), cx = u.getContext('2d'), [x, y, bw, bh] = it.at; cx.translate((MARGIN + q.dx + bw / 2) * S, (MARGIN + q.dy + bh / 2) * S); cx.scale(q.fl & 1 ? -1 : 1, q.fl & 2 ? -1 : 1); cx.drawImage(a, -(MARGIN + x + bw / 2) * S, -(MARGIN + y + bh / 2) * S); f.hd[0] = await P.toBlob(u); } }
    else if (it.t === 'wall') { const was = plain(it, o, 0, S), c = cut(it, 0, S); if (!changed(c, was)) continue; const a = align(c, box(was)); for (const [r, q, h, fl] of o.cells) { const t = hash.get(h); if (!t || fresh.has(h)) continue; fresh.add(h); const u = P.canvas(8 * S, 8 * S), cx = u.getContext('2d'); cx.translate(fl & 1 ? 8 * S : 0, fl & 2 ? 8 * S : 0); cx.scale(fl & 1 ? -1 : 1, fl & 2 ? -1 : 1); cx.drawImage(a, q * 8 * S, r * 8 * S, 8 * S, 8 * S, 0, 0, 8 * S, 8 * S); t.blob = await P.toBlob(u); } n++; }
    else { const c = cut(it, 0, S); if (!changed(c, plain(it, o, 0, S))) continue; o.blob = await P.toBlob(c); n++; }
  }
  if (n) pg.done = true; b.close(); for (const [id, c] of scenes) p.scenes.find(s => s.id === id).image = await P.toBlob(c); settle(p); return n;
}
// A sheet is done when everything on it is painted, no matter from which sheet that came.
function settle(p) {
  const tiles = new Map(p.tiles.map(t => [t.h, t])), frames = new Map(p.objects.flatMap(o => o.frames.map(f => [f.key, f]))), scenes = new Map(p.scenes.map(s => [s.id, s]));
  const ok = it => { if (it.t === 'frame') return !!frames.get(it.key)?.hd[0]; if (it.t === 'tile') return !!tiles.get(it.id)?.blob; if (it.t === 'wall') return find(p, it)?.tiles.every(h => !tiles.has(h) || tiles.get(h).blob); const s = scenes.get(it.id); if (!s?.image) return false; if (!s.painted) return true; for (let y = 0; y < it.H; y++) for (let x = 0; x < it.W; x++) { const i = (it.r + y) * s.w + it.c + x; if (s.map[i] >= 0 && s.tiles[s.map[i] >> 2] !== EMPTY && !s.painted[i]) return false; } return true; };
  for (const g of p.pages || []) if (!g.done && g.items.length && g.items.every(ok)) g.done = true;
}
// Puts a project on top of the set of sheets that everybody has. What only this project found comes after it, on extra
// sheets, and painted art comes along. Used whenever there is a new set, or the set has grown.
export async function rebuild(p, set) {
  const S = p.scale, gone = new Set(p.removed), copy = a => ({ scenes: [...a?.scenes || []], blocks: [...a?.blocks || []] });
  const q = { set, archive: copy(set.archive), seq: set.seq, seen: set.seen, removed: p.removed, tiles: set.tiles.map(t => ({ ...t, blob: null })), blocks: [...set.blocks], scenes: set.scenes.map(s => ({ ...s, image: null, painted: undefined })), objects: set.objects.map(o => ({ ...o, frames: o.frames.filter(f => !gone.has(f.key)).map(f => ({ ...f, count: 1, hd: [null], loop: false })) })).filter(o => o.frames.length), pages: set.pages.map(g => ({ ...g })) };
  P.mergeScan(q, { objects: p.objects, tiles: p.tiles, blocks: p.blocks, scenes: p.scenes.filter(s => s.px), screens: 0 }, true); const frames = new Map(q.objects.flatMap(o => o.frames.map(f => [f.key, [o, f]]))), tiles = new Map(q.tiles.map(t => [t.h, t])), scenes = new Map(q.scenes.map(s => [s.id, s]));
  // objects that somebody put together by hand stay like that
  for (const o of p.objects) if (o.own) { const n = { ...o, frames: [] }; for (const f of o.frames) { const t = frames.get(f.key); if (!t) continue; t[0].frames = t[0].frames.filter(x => x !== t[1]); n.frames.push(t[1]); t[0] = n; } if (!n.frames.length) continue; const rest = q.objects.find(x => x.id === n.id); if (rest) { n.frames.push(...rest.frames); rest.frames = []; for (const f of n.frames) frames.get(f.key)[0] = n; } q.objects.push(n); } q.objects = q.objects.filter(o => o.frames.length);
  for (const o of p.objects) for (const f of o.frames) { const t = frames.get(f.key); if (!t) continue; if (!/^Object \d+$/.test(o.name)) t[0].name = o.name; if (o.when) t[0].when = o.when; if (f.hd.some(Boolean) || f.count > 1) Object.assign(t[1], { hd: f.hd, count: f.count, ticks: f.ticks, loop: f.loop }); }
  for (const t of p.tiles) if (t.blob) { const u = tiles.get(t.h); if (u) u.blob = t.blob; else q.tiles.push(t); }
  for (const s of p.scenes) {
    const same = scenes.get(s.id); if (same) { if (!/^Background \d+$/.test(s.name)) same.name = s.name; if (s.when) same.when = s.when; } if (!s.image) continue; if (same) { same.image = s.image; same.painted = s.painted; continue; }
    const at = s.map ? places(q, s, { r: 0, c: 0, W: s.w, H: s.h }) : []; if (!at.length) { q.scenes.push(s); continue; }
    const b = await createImageBitmap(s.image); for (const [o, R, C] of at) { const k = P.sceneScale(o, S) * 8, e = await P.sceneSheet(o, S, { bare: true }), x = e.getContext('2d'); x.clearRect(C * k, R * k, s.w * k, s.h * k); x.drawImage(b, C * k, R * k, s.w * k, s.h * k); if (!o.image) o.painted = new Uint8Array(o.w * o.h); if (o.painted) for (let y = 0; y < s.h; y++) for (let c = 0; c < s.w; c++) if (!s.painted || s.painted[y * s.w + c]) o.painted[(R + y) * o.w + C + c] = 1; o.image = await P.toBlob(e); } b.close();
  }
  // Sheets of before that are in use stay as extra ones. When the set has all that is on them they are spare: still
  // recognised, but there is no need to paint them.
  const was = new Map((p.pages || []).map(g => [g.code, g])), have = new Set(set.pages.map(g => g.code)), onSet = new Set(set.pages.flatMap(g => g.items.flatMap(it => it.t === 'frame' ? [it.key, ...(it.same || []).map(s => s.key)] : it.t === 'tile' ? [it.id] : it.t === 'wall' ? find(set, it)?.tiles || [] : []))), numbers = {};
  const inSet = it => { const o = find(p, it); return it.t === 'frame' ? onSet.has(it.key) : it.t === 'tile' ? onSet.has(it.id) : it.t === 'wall' ? !!o?.tiles.every(h => onSet.has(h)) : !!o && places(set, o, it).length > 0; };
  for (const g of q.pages) Object.assign(g, { done: was.get(g.code)?.done, saved: was.get(g.code)?.saved });
  for (const g of p.pages || []) {
    if (have.has(g.code) || !(g.done || g.saved) || !g.items.every(it => find(p, it))) continue;
    for (const it of g.items) if (it.t === 'scene' || it.t === 'wall') { const l = it.t === 'scene' ? 'scenes' : 'blocks'; if (!find(q, it)) q.archive[l].push({ ...find(p, it), image: null }); }
    const e = { ...g, spare: g.items.every(inSet) }; name(e, EXTRA, numbers); q.pages.push(e);
  }
  planPages(q, EXTRA); settle(q); return Object.assign(p, q);
}
// Lays a piece over a map with soft edges wherever the map goes on.
function patch(dst, src, x, y, w, h, soft, on) {
  const m = P.canvas(w, h), mx = m.getContext('2d'); mx.imageSmoothingQuality = 'high'; mx.drawImage(src, 0, 0, w, h); const hole = P.canvas(w, h), hx = hole.getContext('2d'); hx.fillStyle = '#000'; hx.fillRect(0, 0, w, h);
  const fade = (x0, y0, x1, y1, a, b, c, d) => { for (const g of [mx, hx]) { const l = g.createLinearGradient(x0, y0, x1, y1); l.addColorStop(0, 'rgba(0,0,0,1)'); l.addColorStop(1, 'rgba(0,0,0,0)'); g.globalCompositeOperation = 'destination-out'; g.fillStyle = l; g.fillRect(a, b, c, d); } };
  if (on.top) fade(0, 0, 0, soft, 0, 0, w, soft); if (on.bottom) fade(0, h, 0, h - soft, 0, h - soft, w, soft); if (on.left) fade(0, 0, soft, 0, 0, 0, soft, h); if (on.right) fade(w, 0, w - soft, 0, w - soft, 0, soft, h);
  const cx = dst.getContext('2d'); cx.globalCompositeOperation = 'destination-out'; cx.drawImage(hole, x, y); cx.globalCompositeOperation = 'lighter'; cx.drawImage(m, x, y); cx.globalCompositeOperation = 'source-over';
}
// Every sheet, with the words to paste next to it.
export async function pageKit(p, pages = p.pages, progress) {
  const files = {}, words = new Map(); let n = 0; for (const pg of pages) { pg.saved = true; files[`${pg.kind}/${P.fileName(pg)}`] = new Uint8Array(await (await P.toBlob(drawPage(p, pg))).arrayBuffer()); words.set(pg.kind, words.get(pg.kind) || prompt(p, pg)); progress?.(++n / pages.length); await new Promise(f => setTimeout(f)); }
  files['PROMPTS.txt'] = new TextEncoder().encode([...words].map(([k, w]) => `=== ${KINDS[k]} (${k}-01, ${k}-02, ...) ===\n\n${w}\n`).join('\n')); files['READ ME.txt'] = new TextEncoder().encode(GUIDE); return files;
}
const GUIDE = `Sheets for an image generator, such as Nano Banana

1. Upload one sheet and paste the text for its kind from PROMPTS.txt. Ask for a square (1:1) picture in the largest size.
2. Save the result. The name of a sheet ends with a code, such as sprites-01-k3x9a. If your picture keeps that name, the Studio knows at once where it belongs. With any other name it looks at the picture.
3. Drop the painted sheets on the Studio, a few at a time or all together. Each picture goes back to its place, the magenta is removed and small shifts are corrected.

Start with one sheet of each kind to settle the style. Then add one finished sheet as a second picture to every new request and write: "Use the second image only as a reference for the style."

For levels, go from scenes-... to the next number and add the part you finished last as the reference, so the rock keeps the same look. The parts overlap and are blended together.

Sheets you leave out stay original in the game, so you can play and judge the result at any time.

These sheets contain the game's original artwork. Use them to work from, and don't publish them.
`;
export { KINDS };
