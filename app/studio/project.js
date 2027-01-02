// A remaster in progress: merging scans, exporting sheets to paint, importing art, building the pack.
import { paint } from './scan.js';
import { FORMAT, zipPack, checkPack, stagesFrom, openCodes, readAddon } from '../hd/pack.js';
import { partOf } from '../hd/effects.js';
import { zipSync, unzipSync, strToU8, strFromU8 } from '../../vendor/fflate.js';

export const MARGIN = 8, SHEET = 4096, KEY = [255, 0, 255];

export const VERSION = 2; // projects of before had other names for their sheets
export function newProject(rom) {
  return { v: VERSION, rom, scale: 4, meta: { name: '', author: '', version: '1.0.0', licence: 'CC BY 4.0', style: 'Faithful', credits: '' }, objects: [], scenes: [], tiles: [], blocks: [], music: [], segs: [], known: null, set: null, seq: 0, seen: 0 };
}
const keyOf = f => f.pieces.map(p => p.join('.')).sort().join('|');
export const sceneKey = s => { let h = s.w * 7919 + s.h + 'ABW'.indexOf(s.plane) * 65537; const ids = s.map.map(v => v < 0 ? -1 : s.tiles[v >> 2] + (v & 3)).join(); for (let i = 0; i < ids.length; i++) h = Math.imul(h ^ ids.charCodeAt(i), 16777619); return h >>> 0; };

const blockKey = b => b.w + 'x' + b.h + b.cells.map(c => c.join('.')).sort().join();
// Names that follow from the content, so that the same thing has the same name in everybody's project
const hash = s => { let a = 2166136261, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) + c | 0; } return (a >>> 0).toString(36).padStart(7, '0') + (b >>> 0).toString(36).padStart(7, '0'); };
export const objectId = f => 'object-' + hash(f.key).slice(2, 10), sceneId = s => 'scene-' + hash(s.plane + s.w + JSON.stringify(s.map.map(v => v < 0 ? v : s.tiles[v >> 2] + (v & 3)))).slice(2, 10), blockId = b => 'wall-' + hash(blockKey(b)).slice(2, 10);
// The five signs at the end of a sheet's file name: they stand for what is on the sheet, and where
export const codeOf = g => hash(JSON.stringify([g.kind, g.size, g.items.map(it => [it.t, it.t === 'frame' ? it.key : it.id, it.x, it.y, it.s, it.r, it.c, it.W, it.H])])).slice(2, 7);
// Adds what a scan found without touching anything the user has already named, sorted or painted.
// A name that somebody gave, not one that was counted up
const own = n => n && !/^(Object|Background) \d+$/.test(n) ? n : '';
// again: these are things that were counted before
export function mergeScan(p, r, again) {
  const known = new Map(); for (const o of p.objects) for (const f of o.frames) known.set(f.key, [o, f]);
  const add = { objects: 0, frames: 0, scenes: 0, tiles: 0 };
  for (const o of r.objects) {
    const frames = o.frames.map(f => ({ ...f, key: keyOf(f), count: 1, hd: [null], loop: false }));
    const home = frames.map(f => known.get(f.key)?.[0]).find(Boolean), fresh = frames.filter(f => !known.has(f.key) && !p.removed?.includes(f.key));
    for (const f of frames) { const k = known.get(f.key); if (k) { if (!again) k[1].seen += f.seen; if (!k[1].px) Object.assign(k[1], { px: f.px, palette: f.palette }); } }
    if (!fresh.length) continue; add.frames += fresh.length;
    if (home) home.frames.push(...fresh); else { p.objects.push({ id: objectId(fresh[0]), name: own(o.name) || 'Object ' + ++p.seq, frames: fresh }); add.objects++; }
  }
  const old = new Set(p.scenes.map(s => s.key));
  // A map that is part of a larger one makes way for it. The sheets that were made from it still need it.
  const shown = new Set((p.pages || []).flatMap(g => g.items.map(it => it.id))), stays = s => s.image || !s.px || r.scenes.every(n => n.w * n.h <= s.w * s.h || !covers(n, s));
  p.archive ??= { scenes: [], blocks: [] }; p.scenes = p.scenes.filter(s => { if (stays(s)) return true; if (shown.has(s.id) && !p.archive.scenes.some(q => q.id === s.id)) p.archive.scenes.push(s); return false; });
  for (const s of r.scenes) { const key = sceneKey(s); if (old.has(key) || p.scenes.some(o => covers(o, s))) continue; old.add(key); p.scenes.push({ ...s, key, id: sceneId(s), name: own(s.name) || 'Background ' + ++p.seq, image: null, painted: undefined }); add.scenes++; }
  const have = new Set(p.tiles.map(t => t.h)), inScene = new Set(p.scenes.flatMap(s => s.tiles));
  for (const t of r.tiles) if (!have.has(t.h) && (t.moves || !inScene.has(t.h))) { p.tiles.push({ ...t, blob: null }); add.tiles++; }
  p.blocks ??= []; const haveB = new Set(p.blocks.map(blockKey)); for (const b of r.blocks || []) { const k = blockKey(b); if (haveB.has(k)) continue; haveB.add(k); p.blocks.push({ ...b, id: blockId(b) }); }
  p.seen += r.screens; return add;
}
// true when background a already contains everything in b
function covers(a, b) {
  if (a.plane !== b.plane || a.w < b.w || a.h < b.h || !a.map) return false;
  const id = (s, v) => v < 0 ? null : s.tiles[v >> 2] + (v & 3), blank = '0000000000000000', B = b.map.map(v => id(b, v)), A = a.map.map(v => id(a, v)), solid = B.filter(v => v && !v.startsWith(blank)).length;
  for (let y = 0; y <= a.h - b.h; y++) for (let x = 0; x <= a.w - b.w; x++) { let miss = 0, known = 0; for (let r = 0; r < b.h && miss <= solid * 0.012; r++) for (let c = 0; c < b.w; c++) { const v = B[r * b.w + c], u = A[(y + r) * a.w + x + c]; if (!v || !u) continue; if (v !== u) miss++; else if (!v.startsWith(blank)) known++; } if (miss <= solid * 0.012 && known >= solid * 0.9) return true; }
  return false;
}

// The set of sheets that everybody with this ROM has. Either what a number of exploring rounds find, or an official
// starter. This adds one round to it. The sheets that are in it already never change.
export function growSet(set, { scan, segs, known }, planPages) {
  const s = set ? { ...set, objects: set.objects.map(o => ({ ...o, frames: o.frames.map(f => ({ ...f })) })), scenes: [...set.scenes], tiles: [...set.tiles], blocks: [...set.blocks], archive: { scenes: [...set.archive.scenes], blocks: [...set.archive.blocks] } } : { kind: 'rounds', rounds: 0, objects: [], scenes: [], tiles: [], blocks: [], archive: { scenes: [], blocks: [] }, pages: [], seq: 0, seen: 0 };
  mergeScan(s, scan); planPages(s); return Object.assign(s, { segs, known, rounds: s.rounds + 1 });
}

/* pictures ---------------------------------------------------------------- */
export const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// Not with toBlob of the canvas where possible: Chrome puts that off, up to a second for each picture, while it is busy.
export const toBlob = async (c, type = 'image/png', quality) => {
  const big = new Error('The picture is too large for this browser'); if (!globalThis.OffscreenCanvas?.prototype.convertToBlob) return new Promise((y, n) => c.toBlob(b => b ? y(b) : n(big), type, quality));
  const o = new OffscreenCanvas(c.width, c.height); o.getContext('2d').drawImage(c, 0, 0); return o.convertToBlob({ type, quality }).catch(() => { throw big; });
};
// Shared packs use WebP where the browser can write it: a fraction of the size, with no visible loss.
async function packed(c) { if (Math.max(c.width, c.height) <= 16383) { const b = await toBlob(c, 'image/webp', 0.93).catch(() => null); if (b?.type === 'image/webp') return [b, 'webp']; } return [await toBlob(c), 'png']; }
async function packedBlob(b) { const t = String.fromCharCode(...new Uint8Array(await b.slice(0, 12).arrayBuffer())); if (/^RIFF[^]{4}WEBP/.test(t)) return [b, 'webp']; /* already packed: again would only cost quality */ const m = await createImageBitmap(b), c = canvas(m.width, m.height); c.getContext('2d').drawImage(m, 0, 0); m.close(); return packed(c); }
export function original(o, w = o.size[0], h = o.size[1]) { const c = canvas(w, h); if (o.px) c.getContext('2d').putImageData(new ImageData(paint(o.px, o.palette, w, h), w, h), 0, 0); return c; }
export const cellSize = (f, S) => [(f.size[0] + MARGIN * 2) * S, (f.size[1] + MARGIN * 2) * S];
// Phones refuse pictures over about 16 million pixels, so very large levels use a lower scale.
export const sceneScale = (s, S) => Math.max(1, Math.min(S, Math.floor(16384 / (Math.max(s.w, s.h) * 8)), Math.floor(Math.sqrt(16.7e6 / (s.w * s.h * 64)))));

// Where each picture sits on an object's sheet. The same project always gives the same layout.
export function layout(o, S) {
  const w = Math.max(...o.frames.map(f => cellSize(f, S)[0])), h = Math.max(...o.frames.map(f => cellSize(f, S)[1])), n = o.frames.reduce((k, f) => k + f.count, 0);
  const cols = Math.max(1, Math.min(Math.floor(SHEET / w), Math.max(o.frames[0].count, Math.ceil(Math.sqrt(n * h / w))))), slots = [];
  o.frames.forEach((f, i) => { for (let p = 0; p < f.count; p++) { const k = slots.length, [cw, ch] = cellSize(f, S); slots.push({ i, p, x: (k % cols) * w, y: Math.floor(k / cols) * h, w: cw, h: ch }); } });
  return { slots, w: Math.min(cols, n) * w, h: Math.ceil(n / cols) * h };
}
async function drawInto(cx, blob, x, y, w, h) { const b = await createImageBitmap(blob); cx.drawImage(b, x, y, w, h); b.close(); }
const plain = (cx, w, h) => { cx.fillStyle = `rgb(${KEY})`; cx.fillRect(0, 0, w, h); };

// solid: put a plain magenta behind the art, for painting apps that don't keep transparency
export async function objectSheet(o, S, { solid = false, guides = true } = {}) {
  const L = layout(o, S), c = canvas(L.w, L.h), cx = c.getContext('2d'); if (solid) plain(cx, L.w, L.h);
  for (const s of L.slots) { const f = o.frames[s.i], b = f.hd[s.p]; cx.imageSmoothingEnabled = !!b; if (b) await drawInto(cx, b, s.x, s.y, s.w, s.h); else if (guides) cx.drawImage(original(f), s.x + MARGIN * S, s.y + MARGIN * S, f.size[0] * S, f.size[1] * S); }
  return c;
}
// bare: leave out the spots that change during the game
export async function sceneSheet(s, S, { solid = false, bare = false } = {}) {
  const k = sceneScale(s, S) * 8, c = canvas(s.w * k, s.h * k), cx = c.getContext('2d'); if (solid) plain(cx, c.width, c.height);
  cx.imageSmoothingEnabled = false; if (s.image) await drawInto(cx, s.image, 0, 0, c.width, c.height); else { cx.drawImage(original(s, s.w * 8, s.h * 8), 0, 0, c.width, c.height); if (bare) s.map.forEach((v, i) => { if (v === -2) cx.clearRect((i % s.w) * k, Math.floor(i / s.w) * k, k, k); }); } return c;
}
const TC = 16;
export const tileLayout = (n, S) => ({ step: 10 * S, pad: S, w: TC * 10 * S, h: Math.ceil(n / TC) * 10 * S, at: i => [(i % TC) * 10 * S + S, Math.floor(i / TC) * 10 * S + S] });
export async function tileSheet(tiles, S, { solid = false } = {}) {
  const L = tileLayout(tiles.length, S), c = canvas(L.w, L.h), cx = c.getContext('2d'); if (solid) plain(cx, L.w, L.h);
  for (let i = 0; i < tiles.length; i++) { const t = tiles[i], [x, y] = L.at(i); if (t.blob) await drawInto(cx, t.blob, x, y, 8 * S, 8 * S); else { cx.imageSmoothingEnabled = false; cx.drawImage(original({ px: remap(t), palette: t.palette }, 8, 8), x, y, 8 * S, 8 * S); } }
  return c;
}
const remap = t => t.px.map(v => v ? 64 | (t.pal << 4) | v : 0);

/* import ------------------------------------------------------------------ */
// Brings a painted sheet back to the exact size it was exported at.
export async function fit(blob, w, h) {
  let b; try { b = await createImageBitmap(blob); } catch { throw new Error('This file is not a picture the browser can read. Use PNG or WebP.'); }
  const r = (b.width / b.height) / (w / h);
  if (r < 0.985 || r > 1.015) { const m = `This picture is ${b.width} x ${b.height}, but the sheet is ${w} x ${h}. Keep the whole sheet and its shape when you paint it.`; b.close(); throw new Error(m); }
  const c = canvas(w, h), cx = c.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high'; cx.drawImage(b, 0, 0, w, h); b.close(); return c;
}
// Removes a plain background that touches the edge of the area, for apps that return no transparency.
export function clearBackground(c) {
  const cx = c.getContext('2d'), { width: w, height: h } = c, im = cx.getImageData(0, 0, w, h), d = im.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return false;
  const at = (x, y) => (y * w + x) * 4, corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)], bg = [0, 1, 2].map(k => corners.map(i => d[i + k]).sort((a, b) => a - b)[1]);
  const dist = i => Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]); if (corners.filter(i => dist(i) < 40).length < 3) return false;
  const NEAR = 60, FAR = 170, seen = new Uint8Array(w * h), q = []; for (let x = 0; x < w; x++) q.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) q.push(y * w, y * w + w - 1);
  const magenta = bg[0] > 200 && bg[2] > 200 && bg[1] < 80; if (magenta) for (let i = 0; i < w * h; i++) if (dist(i * 4) < NEAR) q.push(i); // enclosed gaps too
  while (q.length) { const n = q.pop(); if (seen[n]) continue; const i = n * 4, e = dist(i); if (e >= FAR) continue; seen[n] = 1;
    if (e < NEAR) { d[i + 3] = 0; const x = n % w; if (x) q.push(n - 1); if (x < w - 1) q.push(n + 1); if (n >= w) q.push(n - w); if (n < w * (h - 1)) q.push(n + w); }
    else { const a = (e - NEAR) / (FAR - NEAR); d[i + 3] = Math.round(a * 255); for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, (d[i + k] - bg[k] * (1 - a)) / Math.max(a, 0.15))); } }
  cx.putImageData(im, 0, 0); return true;
}
const cut = (c, s) => { const k = canvas(s.w, s.h); k.getContext('2d').drawImage(c, s.x, s.y, s.w, s.h, 0, 0, s.w, s.h); return k; };
// Compares visible colour only, so a changed background does not count as painting.
function differs(a, b) {
  const p = x => x.getContext('2d').getImageData(0, 0, x.width, x.height).data, A = p(a), B = p(b); let n = 0, solid = 0;
  for (let i = 0; i < A.length; i += 16) { const u = A[i + 3] / 255, v = B[i + 3] / 255; if (u + v > 0.1) solid++; if (Math.abs(A[i] * u - B[i] * v) + Math.abs(A[i + 1] * u - B[i + 1] * v) + Math.abs(A[i + 2] * u - B[i + 2] * v) + Math.abs(u - v) * 255 > 60) n++; }
  return n > Math.max(6, solid * 0.004);
}
export async function importObject(o, S, blob) {
  const L = layout(o, S), c = await fit(blob, L.w, L.h); let n = 0;
  for (const s of L.slots) {
    const f = o.frames[s.i], k = cut(c, s), g = canvas(s.w, s.h), gx = g.getContext('2d'); clearBackground(k); gx.imageSmoothingEnabled = false;
    if (f.hd[s.p]) await drawInto(gx, f.hd[s.p], 0, 0, s.w, s.h); else gx.drawImage(original(f), MARGIN * S, MARGIN * S, f.size[0] * S, f.size[1] * S);
    if (!differs(k, g)) continue; f.hd[s.p] = await toBlob(k); n++;
  }
  return n;
}
export async function importFrame(f, p, S, blob) { const [w, h] = cellSize(f, S), c = await fitFrame(f, S, blob, w, h); clearBackground(c); f.hd[p] = await toBlob(c); }
// A single picture may be the padded cell or just the bare frame.
async function fitFrame(f, S, blob, w, h) {
  try { return await fit(blob, w, h); } catch (e) {
    const b = await createImageBitmap(blob).catch(() => null); if (!b) throw e; const r = (b.width / b.height) / (f.size[0] / f.size[1]); if (r < 0.97 || r > 1.03) { b.close(); throw new Error(`This picture is ${b.width} x ${b.height}. It should have the shape of ${w} x ${h} (with the margin) or ${f.size[0] * S} x ${f.size[1] * S} (without).`); }
    const c = canvas(w, h), cx = c.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high'; cx.drawImage(b, MARGIN * S, MARGIN * S, f.size[0] * S, f.size[1] * S); b.close(); return c; }
}
export async function importScene(s, S, blob, keyed) { const k = sceneScale(s, S) * 8, c = await fit(blob, s.w * k, s.h * k); if (keyed) clearBackground(c); s.image = await toBlob(c); }
export async function importTiles(p, blob) {
  const S = p.scale, L = tileLayout(p.tiles.length, S), c = await fit(blob, L.w, L.h), g = await tileSheet(p.tiles, S); let n = 0;
  for (let i = 0; i < p.tiles.length; i++) { const [x, y] = L.at(i), r = { x, y, w: 8 * S, h: 8 * S }, k = cut(c, r); keyMagenta(k); if (!differs(k, cut(g, r))) continue; p.tiles[i].blob = await toBlob(k); n++; }
  return n;
}
function keyMagenta(c) { const cx = c.getContext('2d'), im = cx.getImageData(0, 0, c.width, c.height), d = im.data; for (let i = 0; i < d.length; i += 4) if (Math.hypot(d[i] - 255, d[i + 1], d[i + 2] - 255) < 70) d[i + 3] = 0; cx.putImageData(im, 0, 0); }

/* packs ------------------------------------------------------------------- */
// Backgrounds in the order in which the recordings first showed them. The player gets the next ones ready early.
export function storyOrder(p) {
  const times = new Map(), n = new Map(), segs = p.segs || []; for (const s of p.scenes) for (const h of new Set(s.tiles)) n.set(h, (n.get(h) || 0) + 1);
  const start = i => { let t = 0, k = i; while (segs[k]?.from >= 0) { k = segs[k].from; t += segs[k].pads.length / 2; } return k * 1e8 + t; };
  segs.forEach((s, i) => { const at = start(i); for (const [h, f] of Object.entries(s.firsts?.tiles || {})) { const t = at + f; if (!(times.get(h) <= t)) times.set(h, t); } });
  const when = new Map(p.scenes.map(s => { const own = s.tiles.filter(h => n.get(h) === 1 && times.has(h)), l = own.length ? own : s.tiles.filter(h => times.has(h)); return [s, l.length ? Math.min(...l.map(h => times.get(h))) : Infinity]; }));
  return [...p.scenes].sort((a, b) => when.get(a) - when.get(b) || 0); // Infinity - Infinity: they stay as they were
}
export const doneFrames = o => o.frames.filter(f => f.hd[0]).length;
// Share of what the recordings showed that has new art, weighted by how much and how often it was on screen.
export function coverage(p) {
  let all = 0, done = 0; const add = (w, d) => { all += w; if (d) done += w; };
  for (const o of p.objects) for (const f of o.frames) add(f.seen * f.size[0] * f.size[1], f.hd[0]);
  for (const s of p.scenes) add(s.weight || 0, s.image); for (const t of p.tiles) add(t.weight || 0, t.blob);
  return all ? Math.round(done / all * 100) : 0;
}
export const slug = s => (s || 'remaster').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'remaster';

// The recordings may only show part of the game, so the share the author gives is taken into account.
// A remaster that was put in the project is at least as finished as its author said.
export const finished = p => Math.max(p.baseShare || 0, Math.round(coverage(p) * (p.meta.part ?? 100) / 100));

// A project knows the frames of an effect by what is on them, because frames can move to another place. In a pack
// they are numbered: "hero 1-4".
export function effectList(p) {
  return (p.effects || []).map(({ keys, ...f }) => { const has = new Set(keys), object = []; for (const o of p.objects) { const on = o.frames.map(q => has.has(q.key)); if (!on.includes(true)) continue; if (!on.includes(false)) { object.push(o.id); continue; } for (let i = 0; i < on.length; i++) if (on[i]) { let k = i; while (on[k + 1]) k++; object.push(`${o.id} ${i + 1}${k > i ? '-' + (k + 1) : ''}`); i = k; } } return { object, ...f }; }).filter(f => f.object.length);
}
export const tidyEffects = p => { if (p.effects?.some(f => !f.keys)) p.effects = keyedEffects(p, p.effects); return p; }; // from version 1.7
export const keyedEffects = (p, list) => list.map(({ object, ...f }) => ({ ...f, keys: [].concat(object).map(partOf).filter(Boolean).flatMap(q => (p.objects.find(o => o.id === q.id)?.frames || []).slice(q.from - 1, q.to).map(e => e.key)) }));

// sheets: gather an object's pictures on one sheet (for saving); otherwise keep them apart (for quick previews)
// The parts of the screen that the game uses: what the author set, or else what was found. Null: all of it.
export const displayArea = p => p.area === false ? null : (p.area?.length ? p.area : p.area ? null : p.bars?.length ? p.bars : null);
export const packId = p => slug([p.rom.title, p.meta.name, p.meta.author].filter(Boolean).join(' '));
// Two cheats with other names but the same codes are the same one.
export const cheatKey = c => openCodes(c.codes).join();
export async function buildPack(p, { sheets = false } = {}) {
  const S = p.scale, files = {}, m = p.meta, fx = effectList(p), alive = new Set(fx.flatMap(f => f.object.map(t => t.split(' ')[0])));
  const json = { format: FORMAT, id: packId(p), name: m.name || 'Untitled remaster', version: m.version || '1.0.0', game: p.rom.title || 'Unknown game', author: m.author || 'Unknown', licence: m.licence || 'Not stated', style: m.style, credits: m.credits, scale: S, coverage: finished(p), roms: [{ label: p.rom.label || 'Original', sha256: p.rom.sha256 }], objects: [], scenes: [], music: [] };
  for (const o of p.objects) {
    const frames = [], live = alive.has(o.id); if (!doneFrames(o)) { if (live) json.objects.push({ id: o.id, name: o.name, frames: o.frames.map(f => ({ pieces: f.pieces, size: f.size, at: [0, 0], colors: f.colors, ...(f.center ? { center: f.center } : {}) })) }); continue; } let L, at;
    if (sheets) { L = layout(o, S); const [b, x] = await packed(await objectSheet(o, S, { guides: false })); at = `img/${o.id}.${x}`; files[at] = b; }
    o.frames.forEach((f, i) => { if (!f.hd[0]) { if (live) frames.push({ pieces: f.pieces, size: f.size, at: [0, 0], colors: f.colors, ...(f.center ? { center: f.center } : {}) }); return; } const hd = [], [w, h] = cellSize(f, S);
      for (let k = 0; k < f.count; k++) { if (!f.hd[k]) continue; if (sheets) { const s = L.slots.find(s => s.i === i && s.p === k); hd.push([at, s.x, s.y, w, h]); } else { const n = `img/${o.id}-${i}-${k}.png`; files[n] = f.hd[k]; hd.push([n, 0, 0, w, h]); } }
      const e = { pieces: f.pieces, size: f.size, at: [-MARGIN, -MARGIN], colors: f.colors, hd }; if (f.ticks) e.ticks = f.ticks; if (f.loop) e.loop = true; if (f.center) e.center = f.center; frames.push(e); });
    const e = { id: o.id, name: o.name, frames }; if (o.when) e.when = o.when; json.objects.push(e);
  }
  for (const s of storyOrder(p)) { if (!s.image) continue; const [b, x] = sheets ? await packedBlob(s.image) : [s.image, 'png'], n = `img/${s.id}.${x}`, e = { id: s.id, name: s.name, plane: s.plane, w: s.w, h: s.h, tiles: s.tiles, map: s.map, colors: s.colors, image: n }, k = sceneScale(s, S); if (k !== S) e.scale = k; if (s.part) e.part = true; if (s.when) e.when = s.when; files[n] = b; json.scenes.push(e); }
  const t = p.tiles.filter(t => t.blob);
  if (t.length) { const L = tileLayout(t.length, S), refs = [], list = []; t.forEach((x, i) => { const c = [...Array(16)].map((_, k) => { if (!k || !x.px.includes(k)) return null; const o = (x.pal * 16 + k) * 3; return [0, 1, 2].map(j => x.palette[o + j].toString(16).padStart(2, '0')).join(''); }), key = c.join(); let r = refs.findIndex(q => q.join() === key); if (r < 0) r = refs.push(c) - 1; list.push([x.h, ...L.at(i), r]); }); const [b, x] = await (sheets ? packed : async c => [await toBlob(c), 'png'])(await tileSheet(t, S)); files['img/tiles.' + x] = b; json.tiles = { image: 'img/tiles.' + x, colors: refs, list }; }
  if (fx.length) json.effects = fx; if (p.atmosphere?.length) json.atmosphere = structuredClone(p.atmosphere); const area = displayArea(p); if (area) json.area = area; if (p.cpu) json.cpu = p.cpu;
  const stages = p.stages || stagesFrom(p.segs, p.known?.levels); if (stages) json.stages = stages; if (p.cheats?.length) json.cheats = p.cheats;
  if (p.addon) { const n = `addon/${slug(p.addon.name)}.addon`; json.addon = { name: p.addon.name, file: n, ...(readAddon(p.addon.bytes).rom ? { rom: true } : {}) }; files[n] = new Blob([p.addon.bytes]); }
  if (sheets && p.preview) files[p.preview.type === 'image/webp' ? 'preview.webp' : 'preview.png'] = p.preview;
  p.music.forEach((x, i) => { if (!x.blob || !x.when) return; const n = `music/${i + 1}-${slug(x.name)}.${x.ext}`; files[n] = x.blob; json.music.push({ name: x.name, file: n, when: x.when, mute: x.mute, volume: x.volume, loop: x.loop !== false }); });
  return { json, files, file: async n => files[n] };
}
const raw = async files => { const o = {}; for (const n in files) o[n] = files[n] instanceof Blob ? new Uint8Array(await files[n].arrayBuffer()) : files[n]; return o; };
export async function savePack(p) { const b = await buildPack(p, { sheets: true }), bad = checkPack(b.json, Object.keys(b.files)); if (bad.length) throw new Error('The pack could not be saved: ' + bad[0]); return { name: b.json.id + '-' + b.json.version + '.zip', bytes: zipPack(b.json, await raw(b.files)), json: b.json }; }

// Everything to paint, in one zip.
export async function artKit(p, opt) {
  const S = p.scale, f = {};
  for (const o of p.objects) f[`${o.id}.png`] = await toBlob(await objectSheet(o, S, opt));
  for (const s of p.scenes) f[`${s.id}.png`] = await toBlob(await sceneSheet(s, S, opt));
  if (p.tiles.length) f['tiles.png'] = await toBlob(await tileSheet(p.tiles, S, opt));
  f['READ ME.txt'] = strToU8(`Sheets to paint for ${p.rom.title}\n\n1. Paint over the pictures. Keep each one in its place and keep the size of the sheet.\n2. Keep the file names, then drop the painted files on the Studio.\n3. You can do a few at a time. Pictures you leave alone stay as they are in the game.\n\nWhere an animation has extra frames, the sheet shows the same picture several times in a row.\nPaint the steps in between on the later ones.\n\nThese sheets contain the game's original artwork. Use them to paint, and don't share them.\n`);
  const o = await raw(f), z = {}; for (const n in o) z[n] = [o[n], { level: 0 }]; return zipSync(z);
}
// "sprites-03 final.png" belongs to sheet sprites-03
// Which sheet does a file name point at? The code at the end is the same for everybody. Without it, the number has to do.
const NAMED = /(?:extra-)?(?:sprites|walls|scenes|letters)-\d+(?:-([0-9a-z]{5})(?![0-9a-z]))?/i;
export const codeIn = name => NAMED.exec(name)?.[1]?.toLowerCase();
export const pageOf = (p, name) => { const m = NAMED.exec(name), code = m?.[1]?.toLowerCase(); return m ? p.pages?.find(g => code ? g.code === code : g.name === m[0].toLowerCase()) : undefined; };
export const fileName = g => `${g.name}-${g.code}.png`;
export async function importFiles(p, files, keyed) {
  const todo = []; for (const f of files) { if (/\.zip$/i.test(f.name)) { const z = unzipSync(new Uint8Array(await f.arrayBuffer())); for (const n in z) if (/\.(png|webp|jpe?g)$/i.test(n)) todo.push([n.split('/').pop(), new Blob([z[n]])]); } else todo.push([f.name, f]); }
  const r = { pictures: 0, sheets: 0, unknown: [], failed: [] }, pages = p.pages && await import('./pages.js');
  for (const [name, blob] of todo) {
    const id = name.replace(/\.[^.]+$/, '').replace(/ ?\(\d+\)$/, ''), o = p.objects.find(o => o.id === id), s = p.scenes.find(s => s.id === id);
    if (!o && !s && id !== 'tiles') {
      // a code that nothing here has belongs to other sheets, so a lookalike would be wrong
      const named = pageOf(p, name), code = codeIn(name), pg = pages && !(code && !named) ? await pages.recognise(p, blob, named, !!code) : null; if (!pg) { r.unknown.push({ name, code, blob }); continue; }
      try { r.pictures += await pages.importPage(p, pg, blob); r.sheets++; } catch (e) { r.failed.push(name + ': ' + e.message); } continue;
    }
    try { if (o) { const n = await importObject(o, p.scale, blob); r.pictures += n; r.sheets++; } else if (s) { await importScene(s, p.scale, blob, keyed); r.pictures++; r.sheets++; } else { r.pictures += await importTiles(p, blob); r.sheets++; } } catch (e) { r.failed.push(name + ': ' + e.message); }
  }
  return r;
}

/* project files ------------------------------------------------------------ */
// One file with everything, to move to another computer or keep safe. It holds a save state and
// original artwork, so it is for you, not for sharing.
export async function saveProject(p) {
  // the project and its set of sheets have most of their data in common, which is written once
  const blobs = [], at = new Map(), put = v => { let i = at.get(v); if (i === undefined) at.set(v, i = blobs.push(v instanceof Blob ? v : new Blob([v])) - 1); return i; };
  const json = JSON.stringify(p, (k, v) => v instanceof Blob ? { $blob: put(v), type: v.type } : v instanceof Uint8Array ? { $u8: put(v) } : v instanceof Uint16Array ? { $u16: put(v) } : v);
  const z = { 'project.json': strToU8(json) }; for (let i = 0; i < blobs.length; i++) z['data/' + i] = new Uint8Array(await blobs[i].arrayBuffer()); return zipSync(z, { level: 1 });
}
export function openProject(bytes) {
  const z = unzipSync(bytes); if (!z['project.json']) return null;
  const p = JSON.parse(strFromU8(z['project.json']), (k, v) => { if (!v || typeof v !== 'object') return v; if ('$blob' in v) return new Blob([z['data/' + v.$blob]], { type: v.type }); if ('$u8' in v) return z['data/' + v.$u8].slice(); if ('$u16' in v) return new Uint16Array(z['data/' + v.$u16].slice().buffer); return v; });
  if (p.v !== VERSION) throw new Error('This project file was made with an older version of the Studio and can\'t be opened any more.'); return tidyEffects(p);
}
// Continues from someone's finished pack (or your own, when the project file is lost).
// What a project holds, in words.
export function contents(p) {
  const n = (k, one, more = one + 's') => k ? [`${k} ${k === 1 ? one : more}`] : [], l = [...n(p.objects.reduce((a, o) => a + doneFrames(o), 0), 'painted picture'), ...n(p.scenes.filter(s => s.image).length, 'background'), ...n(p.tiles.filter(t => t.blob).length, 'loose tile'), ...n(effectList(p).length, 'effect'), ...n(p.atmosphere?.length || 0, 'atmosphere'), ...n(p.music.length, 'piece of music', 'pieces of music'), ...(p.addon ? [`the add-on ${p.addon.name}`] : [])];
  return l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0] || 'nothing yet';
}
// Gives some frames of an object an object of their own. Effects on both get a copy, so that each can be changed apart.
const OWN = 'object-own-';
export function separate(p, o, frames, { id, name } = {}) {
  const keys = new Set(frames.map(f => f.key)); o.frames = o.frames.filter(f => !keys.has(f.key)); o.own = true; o.kin ??= o.id;
  id ??= OWN + hash(frames[0].key).slice(2, 10); while (p.objects.some(x => x.id === id)) id += 'b';
  if (!name) { let k = 2; const base = o.name.replace(/ \d+$/, ''); if (/^Object \d+$/.test(o.name)) name = 'Object ' + ++p.seq; else { while (p.objects.some(x => x.name === `${base} ${k}`)) k++; name = `${base} ${k}`; } }
  const n = { own: true, id, kin: o.kin, name, frames }; if (o.when) n.when = o.when; let at = p.objects.indexOf(o); while (p.objects[at + 1]?.kin === o.kin) at++; p.objects.splice(at + 1, 0, n);
  if (p.effects) p.effects = p.effects.flatMap(f => { const off = f.keys.filter(k => keys.has(k)); if (!off.length || off.length === f.keys.length) return [f]; f.keys = f.keys.filter(k => !keys.has(k)); return [f, { ...f, ...(f.colors ? { colors: [...f.colors] } : {}), keys: off }]; });
  return n;
}
export const hasArt = p => p.objects.some(doneFrames) || p.scenes.some(s => s.image) || p.tiles.some(t => t.blob);
// Puts a finished remaster into a project. What was already made in the project wins.
export async function addRemaster(p, pack) {
  const q = await fromPack(p.rom, pack); if (hasArt(p) && p.scale !== q.scale) throw new Error(`Your project is drawn at ${p.scale}x and ${q.meta.name} at ${q.scale}x, so they can't be put together.`); p.scale = q.scale;
  const mine = new Map(p.objects.flatMap(o => o.frames.map(f => [f.key, [o, f]]))), own = new Set((p.effects || []).flatMap(f => f.keys)), named = s => !/^(Object|Background) \d+$/.test(s.name);
  // what its author split up is split up here too
  for (const o of q.objects) if (o.own && !p.objects.some(x => x.id === o.id)) { const from = mine.get(o.frames[0].key)?.[0], l = from && !from.own ? from.frames.filter(f => o.frames.some(x => x.key === f.key)) : []; if (l.length && l.length < from.frames.length) { const n = separate(p, from, l, o); delete from.own; l.forEach(f => { mine.get(f.key)[0] = n; }); } }
  for (const o of q.objects) {
    const more = []; let home = p.objects.find(x => x.id === o.id); for (const f of o.frames) { const m = mine.get(f.key); if (!m) { more.push(f); continue; } home ??= m[0]; if (!named(m[0]) && named(o)) m[0].name = o.name; m[0].when ??= o.when; if (!m[1].hd.some(Boolean) && f.hd.some(Boolean)) Object.assign(m[1], { hd: f.hd, count: f.count, ticks: f.ticks, loop: f.loop }); }
    if (more.length) { if (home) home.frames.push(...more); else p.objects.push({ ...o, frames: more }); }
  }
  for (const s of q.scenes) { const m = p.scenes.find(x => x.id === s.id); if (!m) p.scenes.push(s); else { if (!named(m) && named(s)) m.name = s.name; m.when ??= s.when; if (!m.image) { m.image = s.image; m.painted = undefined; if (s.scale) m.scale = s.scale; } } }
  for (const t of q.tiles) { const m = p.tiles.find(x => x.h === t.h); if (!m) p.tiles.push(t); else m.blob ??= t.blob; }
  p.effects = [...(q.effects || []).map(f => ({ ...f, keys: f.keys.filter(k => !own.has(k)) })).filter(f => f.keys.length), ...(p.effects || [])]; for (const m of q.music) if (!p.music.some(x => x.name === m.name)) p.music.push(m);
  if (p.removed) { const back = new Set(q.objects.flatMap(o => o.frames.map(f => f.key))); p.removed = p.removed.filter(k => !back.has(k)); }
  const m = p.meta; p.meta = { ...q.meta, name: m.name || q.meta.name, author: m.author || q.meta.author, credits: m.credits || q.meta.credits, version: next(q.meta.version, m.version) }; if (m.part !== undefined || p.known) { p.meta.part = m.part; delete p.meta.asBefore; }
  p.atmosphere ??= q.atmosphere; if (p.area === undefined && q.area) p.area = q.area; if (!p.cpu && q.cpu) p.cpu = q.cpu; p.addon ??= q.addon; p.stages ??= q.stages; p.preview ??= q.preview; if (q.cheats) p.cheats = [...p.cheats || [], ...q.cheats.filter(c => !p.cheats?.some(d => cheatKey(d) === cheatKey(c)))]; p.seq = Math.max(p.seq, q.seq); p.base = q.base; p.baseShare = q.baseShare; delete p.apart; return p;
}
// A changed remaster gets a new version, so 1.0.0 becomes 1.0.1. Whatever is higher already stays.
const next = (v, mine) => { const a = /^(\d+)\.(\d+)\.(\d+)$/.exec(v || ''), b = /^(\d+)\.(\d+)\.(\d+)$/.exec(mine || ''); if (!a) return v || mine; const up = [a[1], a[2], +a[3] + 1].map(Number); return b && (b[1] - up[0] || b[2] - up[1] || b[3] - up[2]) > 0 ? mine : up.join('.'); };
export async function fromPack(rom, pack) {
  const p = newProject(rom), j = pack.json, cache = new Map(), S = p.scale = j.scale;
  const bmp = async f => { if (!cache.has(f)) cache.set(f, await createImageBitmap(await pack.file(f))); return cache.get(f); };
  Object.assign(p.meta, { name: j.name, author: j.author, version: j.version, licence: j.licence, style: j.style || 'Faithful', credits: j.credits || '', part: j.coverage || 100, asBefore: true }); p.base = j.id; p.baseShare = j.coverage || 0; // asBefore: the share its author gave, until the Studio knows the game
  const had = new Set(), own = k => { while (had.has(k)) k += '~'; had.add(k); return k; }; // the same pieces in other colours are a picture of their own
  for (const o of j.objects || []) { const frames = []; for (const f of o.frames) { const [cw, ch] = cellSize(f, S), hd = []; for (const [n, x, y, w, h] of f.hd || []) { const c = canvas(cw, ch); c.getContext('2d').drawImage(await bmp(n), x, y, w, h, (MARGIN + f.at[0]) * S, (MARGIN + f.at[1]) * S, w, h); hd.push(await toBlob(c)); } frames.push({ key: own(keyOf(f)), size: f.size, pieces: f.pieces, colors: f.colors, ticks: f.ticks, loop: !!f.loop, ...(f.center ? { center: f.center } : {}), count: hd.length || 1, hd: hd.length ? hd : [null], seen: 1 }); } p.objects.push({ id: o.id, name: o.name, frames, when: o.when, ...(o.id.startsWith(OWN) ? { own: true } : {}) }); }
  for (const s of j.scenes || []) p.scenes.push({ ...s, key: sceneKey(s), image: await pack.file(s.image), weight: 1 });
  if (j.effects) p.effects = keyedEffects(p, j.effects); if (j.atmosphere) p.atmosphere = structuredClone(j.atmosphere); if (j.cpu) p.cpu = j.cpu; if (j.area) p.area = j.area.map(a => ({ of: [...a.of], show: [...a.show], ...(a.always ? { always: true } : {}) }));
  if (j.stages) p.stages = j.stages; if (j.cheats) p.cheats = j.cheats;
  for (const n of ['preview.webp', 'preview.png']) if (!p.preview && (!pack.files || pack.files[n])) p.preview = await pack.file(n).catch(() => undefined);
  if (j.addon) p.addon = { name: j.addon.name, bytes: new Uint8Array(await (await pack.file(j.addon.file)).arrayBuffer()) };
  for (const m of j.music || []) p.music.push({ name: m.name, when: m.when, mute: m.mute || [], volume: m.volume ?? 1, loop: m.loop, ext: m.file.split('.').pop(), blob: await pack.file(m.file) });
  if (j.tiles) for (const [h, x, y, c] of j.tiles.list) { const k = canvas(8 * S, 8 * S); k.getContext('2d').drawImage(await bmp(j.tiles.image), -x, -y); const cols = j.tiles.colors[c], palette = new Uint8Array(192), px = new Uint8Array(64); cols.forEach((v, i) => { if (v) { px[i] = i; for (let q = 0; q < 3; q++) palette[i * 3 + q] = parseInt(v.slice(q * 2, q * 2 + 2), 16); } }); p.tiles.push({ h, pal: 0, px, palette, blob: await toBlob(k), weight: 1 }); }
  for (const n of [...p.objects, ...p.scenes]) p.seq = Math.max(p.seq, +(/^(?:Object|Background) (\d+)$/.exec(n.name)?.[1] || 0)); return p;
}
