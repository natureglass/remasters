// A starter holds everything the Studio found in a game, as text: which pieces make up each sprite, how the levels
// are built, and button presses from the moment the console is switched on. It contains no graphics. The pictures
// come from the player's own ROM, by replaying those button presses.
import { tileKey } from '../hd/bands.js';
import { STARTER, STARTER_FORMAT as FORMAT, frameKey } from '../hd/pack.js';
import { prune } from './tree.js';
import { RomMap } from './rommap.js';
import { sceneKey } from './project.js';

const hex = v => (v >>> 0).toString(16).padStart(8, '0');
// both players in one number, then how many frames long
const packPads = pads => { const out = []; for (let i = 0; i < pads.length; i += 2) { const v = pads[i] + pads[i + 1] * 65536, n = out.length; if (n && out[n - 2] === v) out[n - 1]++; else out.push(v, 1); } return out; };
const openPads = l => { let n = 0; for (let i = 1; i < l.length; i += 2) n += l[i]; const out = new Uint16Array(n * 2); let o = 0; for (let i = 0; i < l.length; i += 2) for (let k = 0; k < l[i + 1]; k++, o += 2) { out[o] = l[i]; out[o + 1] = l[i] / 65536; } return out; };
const packMap = m => { const out = []; for (const v of m) { const n = out.length; if (n && out[n - 2] === v) out[n - 1]++; else out.push(v, 1); } return out; };
const openMap = l => { const out = []; for (let i = 0; i < l.length; i += 2) for (let k = 0; k < l[i + 1]; k++) out.push(l[i]); return out; };
const packPal = p => { let s = ''; for (const v of p) s += v.toString(16).padStart(2, '0'); return s; };
const openPal = s => Uint8Array.from({ length: s.length / 2 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16));

// The moments at which a piece shows something new, so that a replay only has to look there.
function looks(segs, w) {
  const left = [new Set(w.sprites), new Set(w.tiles)]; return segs.map(r => { const out = new Set(); ['sprites', 'tiles'].forEach((k, i) => { for (const q of [...left[i]]) { const t = r.firsts?.[k][q]; if (t !== undefined) { out.add(t); left[i].delete(q); } } }); return [...out].sort((a, b) => a - b); });
}
export function makeStarter(p, info) {
  // what was played from a saved game can't be repeated by others
  const lost = []; p.segs.forEach((s, i) => { lost[i] = !!s.begin || (s.from >= 0 && lost[s.from]); }); const own = p.segs.map((s, i) => lost[i] ? { ...s, firsts: null } : s);
  const j = describe(p, info), l = looks(own, wanted(j)), segs = prune(own.map((s, i) => ({ ...s, look: l[i] })), s => s.look.length);
  const found = new Set(); segs.forEach(s => { for (const k in s.firsts?.sprites) found.add(k); for (const k in s.firsts?.tiles) found.add(k); });
  // leave out what no recording shows
  const all = o => o.pieces.every(q => found.has(q[0] + q[1] + q[2])); j.objects = j.objects.map(o => ({ ...o, frames: o.frames.filter(all) })).filter(o => o.frames.length); j.tiles = j.tiles.filter(t => found.has(t[0]));
  const left = new Set(j.objects.flatMap(o => o.frames.map(f => f.pieces.map(q => q.join('.')).sort().join('|')))), tiles = new Set(j.tiles.map(t => t[0])), numbers = {};
  // The set stays as it is, and what this project added comes after it. From now on that is part of the set too.
  j.sheets = (p.pages || []).filter(g => !g.spare).map(g => ({ name: g.name, code: g.code, kind: g.kind, size: g.size, weight: g.weight, items: g.items.filter(it => it.t === 'frame' ? left.has(it.key) : it.t !== 'tile' || tiles.has(it.id)) })).filter(g => g.items.length);
  for (const g of j.sheets) { const n = numbers[g.kind] = (numbers[g.kind] || 0) + 1; if (g.name.startsWith('extra-')) g.name = `${g.kind}-${String(n).padStart(2, '0')}`; else numbers[g.kind] = +/\d+$/.exec(g.name)[0]; }
  j.recordings = segs.map(s => ({ ...(s.from >= 0 ? { from: s.from } : {}), pads: packPads(s.pads), ...(s.set?.length ? { set: s.set } : {}), ...(s.clock ? { clock: s.clock } : {}), look: s.look })); if (p.known?.levels) j.levels = p.known.levels; if (p.known?.keep?.length) j.energy = p.known.keep[0]; return j;
}
// Adds what this project found to the starter that is published. All that is in it stays as it is, and in its place.
export function growStarter(base, p, { author }) {
  const j = structuredClone(base), d = describe(p, {}), have = { frame: new Map(j.objects.flatMap(o => o.frames.map(f => [frameKey(f), o]))), tile: new Set(j.tiles.map(t => t[0])), scene: new Map(j.scenes.map(s => [s.id, s])), wall: new Set(j.walls.map(b => b.id)) };
  // what was played from a saved game can't be repeated by others
  const lost = []; p.segs.forEach((s, i) => { lost[i] = !!s.begin || (s.from >= 0 && lost[s.from]); }); const own = p.segs.map((s, i) => lost[i] ? { ...s, firsts: null } : s), w = wanted(base), seen = { sprites: new Set(w.sprites), tiles: new Set(w.tiles) };
  for (const s of own) for (const k of ['sprites', 'tiles']) for (const q in s.firsts?.[k]) seen[k].add(q); const tile = h => /^0+$/.test(h) || seen.tiles.has(h);
  const pal = i => { const s = d.palettes[i]; let k = j.palettes.indexOf(s); return k < 0 ? j.palettes.push(s) - 1 : k; }, ids = new Set(j.objects.map(o => o.id));
  d.objects.forEach((o, i) => {
    const mine = p.objects[i], fresh = o.frames.filter(f => !have.frame.has(frameKey(f)) && f.pieces.every(q => seen.sprites.has(q[0] + q[1] + q[2]))).map(f => ({ ...f, palette: pal(f.palette) })); if (!fresh.length) return;
    let home = j.objects.find(x => x.id === o.id); if (!home && !mine?.own) home = o.frames.map(f => have.frame.get(frameKey(f))).find(Boolean); if (!home) { home = { id: o.id, name: o.name, frames: [] }; j.objects.push(home); } home.frames.push(...fresh); for (const f of fresh) have.frame.set(frameKey(f), home);
  });
  for (const s of d.scenes) if (!have.scene.has(s.id) && [...s.tiles, ...s.extra || []].every(tile)) { j.scenes.push({ ...s, palette: pal(s.palette) }); have.scene.set(s.id, s); }
  if (j.scenes.length > base.scenes.length) for (const s of p.archive?.scenes || []) { const o = have.scene.get(s.id); if (o) o.old = true; } // it is part of a larger map now
  for (const t of d.tiles) if (!have.tile.has(t[0]) && seen.tiles.has(t[0])) { j.tiles.push(t.map((v, i) => i === 2 ? pal(v) : v)); have.tile.add(t[0]); }
  for (const b of d.walls) if (!have.wall.has(b.id) && b.cells.every(c => tile(c[2]))) { j.walls.push({ ...b, palette: pal(b.palette) }); have.wall.add(b.id); }
  const codes = new Set(j.sheets.map(g => g.code)), last = {}; for (const g of j.sheets) last[g.kind] = Math.max(last[g.kind] || 0, +/\d+$/.exec(g.name)[0]);
  for (const g of p.pages || []) { if (g.spare || codes.has(g.code)) continue; const items = g.items.filter(it => it.t === 'frame' ? have.frame.has(it.key) : have[it.t].has(it.id)); if (!items.length) continue; const n = last[g.kind] = (last[g.kind] || 0) + 1; j.sheets.push({ name: `${g.kind}-${String(n).padStart(2, '0')}`, code: g.code, kind: g.kind, size: g.size, weight: g.weight, items }); }
  // the recordings that show the new things, and the way there
  const need = wanted(j), fresh = { sprites: need.sprites.filter(k => !w.sprites.includes(k)), tiles: need.tiles.filter(k => !w.tiles.includes(k)) }, l = looks(own, fresh), way = prune(own.map((s, i) => ({ ...s, look: l[i] })), s => s.look.length), key = (from, r) => JSON.stringify([from, r.pads, r.set || [], r.clock]), known = new Map(j.recordings.map((r, i) => [key(r.from ?? -1, r), i])), to = [];
  way.forEach((s, i) => { const from = s.from >= 0 ? to[s.from] : -1, r = { ...(from >= 0 ? { from } : {}), pads: packPads(s.pads), ...(s.set?.length ? { set: s.set } : {}), ...(s.clock ? { clock: s.clock } : {}), look: s.look }, k = known.get(key(from, r)); to[i] = k !== undefined && !s.look.length ? k : j.recordings.push(r) - 1; });
  if (author && !(j.author || '').split(', ').includes(author)) j.author = j.author ? `${j.author}, ${author}` : author; if (!j.levels && p.known?.levels) j.levels = p.known.levels; if (j.energy === undefined && p.known?.keep?.length) j.energy = p.known.keep[0]; return j;
}
// Which version of a set this is. Sheets are only ever added, so the number of them and the last code will do.
export const revision = sheets => sheets.length ? `${sheets.length}-${sheets.at(-1).code}` : '0';
function describe(p, info) {
  const pals = [], pal = q => { const s = packPal(q); let i = pals.indexOf(s); return i < 0 ? pals.push(s) - 1 : i; };
  // the palette line of every pixel of a map, stored per cell
  const lines = s => { const out = []; for (let r = 0; r < s.h; r++) for (let c = 0; c < s.w; c++) { let v = 0; for (let y = 0; y < 8 && !v; y++) for (let x = 0; x < 8 && !v; x++) v = s.px[(r * 8 + y) * s.w * 8 + c * 8 + x]; out.push(v ? (v >> 4) & 3 : 0); } return out; };
  // things that were deleted here, but are part of the set, and those that only the sheets still need
  // a pose that came with a finished remaster, and wasn't seen in the game here yet, has art but nothing to describe
  const S = p.set, mine = p.objects.map(o => ({ ...o, frames: o.frames.filter(f => f.palette) })), pics = new Set(mine.flatMap(o => o.frames.map(f => f.key))), pages = (p.pages || []).filter(g => !g.spare), need = new Set(pages.flatMap(g => g.items.map(it => it.id))), rest = (have, more) => [...new Map(more.filter(x => need.has(x.id) && !have.some(q => q.id === x.id)).map(x => [x.id, x])).values()];
  const objects = [...mine, ...(S?.objects || []).map(o => ({ ...o, frames: o.frames.filter(f => !pics.has(f.key)) })).filter(o => o.frames.length)], oldScenes = rest(p.scenes, [...p.archive?.scenes || [], ...S?.scenes || [], ...S?.archive.scenes || []]), oldWalls = rest(p.blocks, [...p.archive?.blocks || [], ...S?.archive.blocks || []]);
  return { format: FORMAT, kind: STARTER, ...info, roms: [{ label: p.rom.label, sha256: p.rom.sha256 }], scale: p.scale, palettes: pals,
    objects: objects.map(o => ({ id: o.id, name: o.name, frames: o.frames.map(f => ({ pieces: f.pieces, lines: f.lines, size: f.size, palette: pal(f.palette), colors: f.colors, ticks: f.ticks, seen: f.seen })) })),
    scenes: [...p.scenes.filter(s => s.px), ...oldScenes].map(s => ({ id: s.id, ...(oldScenes.includes(s) ? { old: true } : {}), name: s.name, plane: s.plane, w: s.w, h: s.h, tiles: s.tiles, extra: s.extra, map: packMap(s.map), shown: packMap(s.shown), lines: packMap(lines(s)), palette: pal(s.palette), weight: Math.round(s.weight) })),
    tiles: p.tiles.map(t => [t.h, t.pal, pal(t.palette), t.moves ? 1 : 0, Math.round(t.weight)]),
    walls: [...p.blocks, ...oldWalls].map(b => ({ id: b.id, ...(oldWalls.includes(b) ? { old: true } : {}), w: b.w, h: b.h, cells: b.cells, lines: b.lines, palette: pal(b.palette), n: b.n })),
    sheets: [], recordings: [] };
}
// What to look for while replaying.
export const wanted = j => ({ sprites: [...new Set(j.objects.flatMap(o => o.frames.flatMap(f => f.pieces.map(q => q[0] + q[1] + q[2]))))], tiles: [...new Set([...j.tiles.map(t => t[0]), ...j.scenes.flatMap(s => [...s.tiles, ...s.extra || []]), ...j.walls.flatMap(b => b.cells.map(c => c[2]))])].filter(h => !/^0+$/.test(h)) });
export const recordings = j => j.recordings.map(r => ({ from: r.from ?? -1, pads: openPads(r.pads), set: r.set || [], ...(r.clock ? { clock: r.clock } : {}), look: r.look || [] }));

export class Harvest {
  constructor(want) { this.sprites = new Set(want.sprites); this.tiles = new Map(want.tiles.map(h => [tileKey(parseInt(h.slice(0, 8), 16), parseInt(h.slice(8), 16) | 0), h])); this.out = { sprites: {}, tiles: {} }; this.where = []; }
  get full() { return !this.sprites.size && !this.tiles.size; }
  // seg, frame: where in the recordings this is
  add(c, seg = 0, frame = 0) {
    if (!c.nsnap) return; const at = this.where[seg] ??= { sprites: {}, tiles: {} };
    if (this.sprites.size) for (const s of c.sprites()) { const h = c.spriteHash(s); if (!h) continue; const k = h + s.w + s.h; if (!this.sprites.has(k)) continue; this.sprites.delete(k); at.sprites[k] = frame; const w = s.w * 8, hh = s.h * 8, px = new Uint8Array(w * hh); for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) px[y * w + x] = c.pixel(0, (s.tile + (x >> 3) * s.h + (y >> 3)) & 0x7ff, x & 7, y & 7); this.out.sprites[k] = px; }
    if (this.tiles.size) for (let n = 0; n < c.nsnap; n++) for (let t = 0; t < 0x800; t++) { const o = (n * 0x800 + t) * 2, a = c.hash[o]; if (!a) continue; const k = tileKey(a, c.hash[o + 1]), h = this.tiles.get(k); if (!h) continue; this.tiles.delete(k); at.tiles[h] = frame; const px = new Uint8Array(64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) px[y * 8 + x] = c.pixel(n, t, x, y); this.out.tiles[h] = px; }
  }
  result() { return { ...this.out, where: this.where, missing: this.sprites.size + this.tiles.size }; }
}

// Turns a starter and the pictures found in the player's ROM into a set of sheets.
export function openStarter(j, got, rom) {
  const pals = j.palettes.map(openPal), blit = (dst, W, x0, y0, src, w, h, fl, line) => { if (!src) return; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = src[(fl & 2 ? h - 1 - y : y) * w + (fl & 1 ? w - 1 - x : x)]; if (v) dst[(y0 + y) * W + x0 + x] = 64 | (line << 4) | v; } };
  const p = { kind: 'starter', rev: revision(j.sheets), author: j.author, about: j.about, levels: j.levels, seq: 0, seen: 1 };
  p.objects = j.objects.map(o => ({ id: o.id, name: o.name, frames: o.frames.map(f => { const px = new Uint8Array(f.size[0] * f.size[1]); for (let i = f.pieces.length - 1; i >= 0; i--) { const q = f.pieces[i]; blit(px, f.size[0], q[3], q[4], got.sprites[q[0] + q[1] + q[2]], q[1] * 8, q[2] * 8, q[5], f.lines[i]); } return { pieces: f.pieces, lines: f.lines, size: f.size, colors: f.colors, ticks: f.ticks, seen: f.seen, px, palette: pals[f.palette], key: f.pieces.map(q => q.join('.')).sort().join('|'), count: 1, hd: [null], loop: false }; }) }));
  p.scenes = j.scenes.map(s => { const map = openMap(s.map), shown = openMap(s.shown), lines = openMap(s.lines), px = new Uint8Array(s.w * s.h * 64), palette = pals[s.palette], names = [...s.tiles, ...s.extra || []]; shown.forEach((v, i) => { if (v >= 0) blit(px, s.w * 8, (i % s.w) * 8, Math.floor(i / s.w) * 8, got.tiles[names[v >> 2]], 8, 8, v & 3, lines[i]); }); const colors = [0, 1, 2, 3].map(l => Array.from({ length: 16 }, (_, i) => i ? packPal(palette.slice((l * 16 + i) * 3, (l * 16 + i) * 3 + 3)) : null)); return { id: s.id, old: s.old, name: s.name, plane: s.plane, w: s.w, h: s.h, tiles: s.tiles, map, shown, extra: s.extra, colors, px, palette, weight: s.weight, image: null }; });
  p.tiles = j.tiles.filter(t => got.tiles[t[0]]).map(([h, pal, i, moves, weight]) => ({ h, pal, palette: pals[i], moves: !!moves, weight, px: got.tiles[h], blob: null }));
  p.blocks = j.walls.map(b => { const px = new Uint8Array(b.w * b.h * 64); b.cells.forEach(([r, c, h, fl], i) => blit(px, b.w * 8, c * 8, r * 8, got.tiles[h], 8, 8, fl, b.lines[i])); return { id: b.id, old: b.old, w: b.w, h: b.h, n: b.n, cells: b.cells, lines: b.lines, tiles: [...new Set(b.cells.map(c => c[2]))], px, palette: pals[b.palette] }; });
  p.archive = { scenes: p.scenes.filter(s => s.old), blocks: p.blocks.filter(b => b.old) }; p.scenes = p.scenes.filter(s => !s.old); p.blocks = p.blocks.filter(b => !b.old); for (const s of p.scenes) s.key = sceneKey(s);
  p.pages = j.sheets; p.segs = recordings(j).map((r, i) => ({ ...r, good: true, firsts: got.where?.[i] || { sprites: {}, tiles: {} } })); p.known = knownFrom(j, got, rom); for (const n of [...p.objects, ...p.scenes]) p.seq = Math.max(p.seq, +(/^(?:Object|Background) (\d+)$/.exec(n.name)?.[1] || 0)); return p;
}

// What a starter says about how far the game was explored, so that exploring can go on from there.
export function knownFrom(j, got, rom) {
  const map = new RomMap(rom), keys = [], tile = (id, px, o, w) => { const b = new Uint8Array(32); for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) b[y * 4 + x] = px[o + y * w + x * 2] << 4 | px[o + y * w + x * 2 + 1]; map.add(id, b); };
  for (const h in got.tiles) { const k = tileKey(parseInt(h.slice(0, 8), 16), parseInt(h.slice(8), 16) | 0); keys.push(k); tile(k, got.tiles[h], 0, 8); } for (const k in got.sprites) { keys.push(k); const [w, h] = [+k[16] * 8, +k[17] * 8]; for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) tile(k + x + '.' + y, got.sprites[k], y * w + x, w); }
  if (got.log) map.log.set(got.log); const { graphics } = map.result(); return { share: Math.max(1, Math.round((j.levels ? (graphics + 1) / 2 : graphics) * 100)), keys, places: [], curve: [], rom: map.save(), keep: j.energy === undefined ? [] : [j.energy], levels: j.levels || 0, visited: Array.from({ length: j.levels || 0 }, (_, i) => [i + 1, 99]) };
}
// Adds what is known from one source to what is known from another.
export function mergeKnown(a, b) {
  if (!a || !b) return a || b; a = structuredClone(a); a.keys = [...new Set([...a.keys, ...b.keys])]; a.places = [...new Set([...a.places, ...b.places])]; if (b.curve.length > a.curve.length) a.curve = b.curve; a.share = Math.max(a.share || 1, b.share || 1); if (b.levels > a.levels) Object.assign(a, { levels: b.levels, visited: b.visited }); if (!a.keep.length) a.keep = b.keep;
  for (const k of ['seen', 'log']) for (let i = 0; i < a.rom[k].length; i++) a.rom[k][i] |= b.rom[k][i]; a.rom.plain = Math.max(a.rom.plain, b.rom.plain); a.rom.packed = Math.max(a.rom.packed, b.rom.packed); return a;
}
// The recordings of the set and of the project, one after the other. Pieces that are in both are kept once.
export function joinSegs(lists) {
  const out = [], have = new Map(); for (const l of lists) { const to = []; l.forEach((s, i) => {
    const from = s.from >= 0 ? to[s.from] : -1; let h = 2166136261; for (const v of s.pads) h = Math.imul(h ^ v, 16777619); const key = [from, s.pads.length, h, JSON.stringify(s.set || []), s.clock, s.begin ? out.length : ''].join(); let k = have.get(key);
    if (k === undefined) { k = out.push({ ...s, from }) - 1; have.set(key, k); } else { const a = out[k]; a.good ||= s.good; if (s.firsts) { a.firsts = { sprites: { ...s.firsts.sprites, ...a.firsts?.sprites }, tiles: { ...s.firsts.tiles, ...a.firsts?.tiles } }; } } to[i] = k; }); }
  return out;
}
