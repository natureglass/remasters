// Quick checks without a browser. Run with: npm test
import fs from 'fs'; import path from 'path'; import assert from 'assert/strict'; import { fileURLToPath } from 'url';
import { match } from './match.mjs'; import { createCore, BUTTONS as B } from '../app/core.js'; import { Capture } from '../app/capture.js'; import { Matcher, tint } from '../app/hd/matcher.js';
import { checkPack, normaliseRom, romInfo, whenTrue, sha256, openPackZip, zipPack } from '../app/hd/pack.js'; import { confidence, score, forRom } from '../app/library.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), rom = new Uint8Array(fs.readFileSync(root + '/demo/dragons-castle.bin')); let n = 0;
const test = async (name, f) => { try { await f(); n++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e.message || e)); process.exitCode = 1; } };

await test('the redraw matches the emulator on the demo game', async () => { const r = await match(root + '/demo/dragons-castle.bin', 2000, 11); assert.equal(r.badPixels, 0); assert.ok(r.withPicture > 100); });
await test('the redraw matches the emulator on the stress ROM', async () => { const r = await match(root + '/tests/stress/stress.bin', 1200, 1); assert.equal(r.badPixels, 0); assert.ok(r.withPicture > 80 && r.ste > 20); });
await test('every common dump format gives the same hash', async () => {
  const want = await sha256(normaliseRom(rom)), padded = new Uint8Array(Math.ceil(rom.length / 0x4000) * 0x4000); padded.set(rom);
  const swap = rom.slice(); for (let i = 0; i + 1 < swap.length; i += 2) [swap[i], swap[i + 1]] = [swap[i + 1], swap[i]]; assert.equal(await sha256(normaliseRom(swap)), want);
  const smd = new Uint8Array(512 + padded.length); for (let b = 0; b < padded.length; b += 0x4000) for (let i = 0; i < 0x2000; i++) { smd[512 + b + i] = padded[b + i * 2 + 1]; smd[512 + b + 0x2000 + i] = padded[b + i * 2]; }
  assert.equal(await sha256(normaliseRom(smd)), await sha256(padded)); assert.ok(romInfo(normaliseRom(smd)).isMd);
});
await test('a replay repeats exactly', async () => {
  const core = await createCore(fs.readFileSync(root + '/app/core.wasm')); core.start(rom); for (let i = 0; i < 700; i++) core.frame(i % 170 < 6 ? B.start : 0);
  const st = core.save(), run = () => { core.load(st); let h = 0; for (let i = 0; i < 400; i++) core.frame(B.right | (i % 70 < 20 ? B.c : 0)); const c = new Capture(core.capture(), core.layout); for (const v of c.screen) h = Math.imul(h ^ v, 16777619); return h; }; assert.equal(run(), run());
});
const dir = root + '/demo/packs/packs/dragons-castle/candlelight', pack = JSON.parse(fs.readFileSync(dir + '/pack.json'));
await test('the player never drops back to old art for the hero or the ghosts', async () => {
  const core = await createCore(fs.readFileSync(root + '/app/core.wasm')); core.start(rom); const m = new Matcher(); m.setPacks([{ json: pack, exact: true, place: (f, x, y, w, h) => ({ x, y, w, h, page: 0, scale: 4 }), scene: () => () => [0, 0, 0, 4] }]);
  let buf, sprites = 0, left = 0, cells = 0, missing = 0, extra = new Set(); const go = (k, p, look) => { for (let i = 0; i < k; i++) { core.frame(typeof p === 'function' ? p(i) : p); buf = core.capture(buf); if (!look) continue; const c = new Capture(buf, core.layout), r = m.frame(c, core.ram()), used = new Set(r.objects.flatMap(o => o.orders)); for (const s of c.sprites()) if (s.hash && s.x > -s.w * 8 && s.x < 320 && s.y > -s.h * 8 && s.y < 224) { sprites++; if (!used.has(s.order)) left++; } for (const o of r.objects) if (o.F.hd.length > 1) extra.add(o.pic); if (!c.nsnap) continue; cells++; if (!r.planes[0]) missing++; /* the screen is off between lives */ } };
  go(170, 0); go(6, B.start); go(130, 0); go(6, B.start); go(200, 0); go(900, i => (i % 300 < 240 ? B.right : B.left) | (i % 90 < 22 ? B.c : 0), true);
  assert.ok(left / sprites < 0.01, `${left} of ${sprites} sprites had no HD art`); assert.ok(missing / cells < 0.01, `background missing on ${missing} of ${cells} frames`); assert.deepEqual([...extra].sort(), [0, 1, 2, 3], 'all in-between pictures are used');
});
await test('the player finds its place from any point in a level', async () => {
  const core = await createCore(fs.readFileSync(root + '/app/core.wasm')); core.start(rom); const go = (k, p) => { for (let i = 0; i < k; i++) core.frame(p); }; go(170, 0); go(6, B.start); go(130, 0); go(6, B.start); go(200, 0); let worst = 1, places = 0;
  for (let n = 0; n < 60; n++) { go(9, n < 34 ? B.right : B.left); const c = new Capture(core.capture(), core.layout); if (!c.nsnap) continue; const m = new Matcher(); m.setPacks([{ json: pack, exact: true, place: (f, x, y, w, h) => ({ x, y, w, h, page: 0, scale: 4 }), scene: () => () => [0, 0, 0, 4] }]); const r = m.frame(c, core.ram()), got = r.planes[0] ? r.planes[0].list.length / 5 : 0; let all = new Set(); for (let y = 0; y < c.h; y++) for (let i = 2; i < 42; i++) { const s = c.slots[(y * 3) * 42 + i]; if (s) all.add(s >>> 20); } worst = Math.min(worst, got / all.size); places++; }
  assert.ok(places > 50 && worst > 0.97, `at worst ${Math.round(worst * 100)}% of the background was found`);
});
await test('no room of the game ever mixes the art of two rooms', async () => {
  const { tour } = await import('./rooms.mjs'), l = await tour({ frames: 150 }), bad = l.filter(r => r.mixed || r.jumps); assert.deepEqual(bad.map(r => r.stage), []); assert.ok(l.filter(r => r.hd > 140).length === 14, 'fourteen rooms are in HD');
});
await test('fades, flashes and tints carry over to HD art', () => {
  const ref = Array(16).fill(null).map((_, i) => i ? [i * 16, 255 - i * 10, 40] : null), cram = f => { const o = new Uint8Array(64); ref.forEach((c, i) => c && [2, 1, 0].forEach((k, j) => { o[i * 4 + k] = f(c[j]); })); return o; }, t = f => { const o = new Float32Array(8); tint(ref, cram(f), 0, o, 0); return o; };
  assert.deepEqual([...t(v => v)].slice(0, 3), [1, 1, 1]); const half = t(v => v / 2); assert.ok(Math.abs(half[0] - 0.5) < 0.02); const black = t(() => 0); assert.ok(black[0] < 0.01 && Math.abs(black[4]) < 0.01); const white = t(() => 255); assert.ok(white[0] < 0.01 && Math.abs(white[4] - 1) < 0.01);
});
await test('the demo remaster is valid, and broken ones are refused', async () => {
  const files = fs.readdirSync(dir + '/img').map(f => 'img/' + f); assert.deepEqual(checkPack(pack, files), []);
  const bad = (f, re) => { const p = structuredClone(pack); f(p); assert.match(checkPack(p, files).join('\n'), re); };
  bad(p => { p.format = 2; }, /format/); bad(p => { p.objects[0].frames[0].hd[0][0] = '../../secret.png'; }, /not an allowed file/); bad(p => { p.objects[0].frames[0].hd[0][0] = 'https://x.y/a.png'; }, /not an allowed file/); bad(p => { p.roms = []; }, /roms/); bad(p => { p.scenes[0].map.pop(); }, /map/); bad(p => { p.objects[0].when = { ram: 'zz', value: 1 }; }, /when/); bad(p => { p.objects[0].frames[0].pieces[0][0] = '<script>'; }, /pieces/);
  await assert.rejects(openPackZip(new Uint8Array([1, 2, 3])), /not a pack/); await assert.rejects(openPackZip(zipPack({ format: 1 }, {})), /problems/);
});
await test('going back to a saved moment is exact, and playing without sound changes nothing', async () => {
  const wasm = fs.readFileSync(root + '/app/core.wasm'), sum = c => { let h = 0; for (const v of c.ram()) h = Math.imul(h ^ v, 16777619); return h; }, pad = i => (i % 170 < 6 ? B.start : i % 50 < 30 ? B.right : B.c), run = async f => { const core = await createCore(wasm), out = []; core.start(rom); for (let i = 0; i < 2400; i++) { f?.(core, i); core.frame(pad(i), 0, 1); if (i % 50 === 0) out.push(sum(core)); } return out.join(); };
  const want = await run(); assert.equal(await run((c, i) => { if (i % 60 === 40) { const s = c.snap(); for (let k = 0; k < 25; k++) c.frame(B.left | B.a, 0, 1); c.restore(s); } }), want); assert.equal(await run(c => c.silent(1)), want);
});
await test('everybody gets the same sheets, and those never change', async () => {
  const { Helper } = await import('../app/studio/helper.js'), { Finder } = await import('../app/studio/finder.js'), P = await import('../app/studio/project.js'), St = await import('../app/studio/starter.js'), { planPages, rebuild } = await import('../app/studio/pages.js'), { checkStarter, checkGrown } = await import('../app/hd/pack.js'), { walk } = await import('../app/studio/tree.js'), wasm = fs.readFileSync(root + '/app/core.wasm');
  const make = () => { let f; const h = new Helper(m => f(m)); return { call: async (c, d = {}) => h[c](d), send: c => h[c]({}), listen: g => { f = g; }, close: () => {} }; }, plan = [['play', 2500], ['hunt', 0], ['play', 1500]], codes = s => s.pages.map(g => `${g.name}-${g.code}`);
  const round = async (set, helpers) => { const F = new Finder({ make, wasm, rom, helpers, plan, found: set }); assert.ok(await F.round((set?.rounds || 0) + 1)); return P.growSet(set, await F.collect(set?.scenes), planPages); };
  const one = await round(null, 1), three = await round(null, 3); assert.ok(one.pages.length > 2 && one.objects.length > 5 && one.scenes.length); assert.deepEqual(codes(one), codes(three)); assert.deepEqual(one.segs.map(s => s.pads.length), three.segs.map(s => s.pads.length));
  const two = await round(one, 2); assert.deepEqual(codes(two).slice(0, one.pages.length), codes(one)); assert.equal(new Set(codes(two).map(c => c.slice(-5))).size, two.pages.length);
  // somebody plays before exploring: the same set, and what only they found comes on extra sheets
  const p = P.newProject({ sha256: 'a'.repeat(64), title: 'Test', label: 'Test' }), F = new Finder({ make, wasm, rom }); await F.follow([{ begin: null, pads: Array.from({ length: 1400 }, (_, i) => (i > 170 && i < 176) || (i > 306 && i < 312) ? B.start : i > 500 ? B.right | (i % 40 < 20 ? B.c : 0) : 0), set: [] }]); assert.ok(F.status().found > 100);
  const mine = await F.collect(); P.mergeScan(p, mine.scan); Object.assign(p, { segs: mine.segs, known: mine.known }); planPages(p, 'extra-'); assert.ok(p.pages.length && p.pages.every(g => g.name.startsWith('extra-'))); p.pages[0].saved = true; const first = p.pages[0].code;
  await rebuild(p, one); p.segs = St.joinSegs([one.segs, mine.segs]); p.known = St.mergeKnown(one.known, mine.known); assert.deepEqual(codes(p).slice(0, one.pages.length), codes(one)); assert.ok(p.pages.slice(one.pages.length).every(g => g.name.startsWith('extra-'))); assert.ok(p.pages.some(g => g.code === first));
  // a starter without pictures brings the same sheets to somebody else
  const open = async p => { const text = JSON.stringify(St.makeStarter(p, { game: 'Test' })), j = JSON.parse(text); assert.deepEqual(checkStarter(j), []); const core = await createCore(wasm), recs = St.recordings(j), h = new St.Harvest(St.wanted(j)), at = recs.map(r => new Set(r.look)); let buf; await walk(core, rom, 0, recs, { want: (i, f) => at[i].has(f), each: (i, f) => { buf = core.capture(buf); h.add(new Capture(buf, core.layout), i, f); } }); const got = h.result(); assert.equal(got.missing, 0); return [j, St.openStarter(j, got, rom)]; };
  const q = P.newProject(p.rom); await rebuild(q, one); Object.assign(q, { segs: one.segs, known: one.known }); const [j1, set] = await open(q); assert.deepEqual(codes(set), codes(one));
  for (const o of set.objects) for (const f of o.frames) assert.ok(Buffer.from(f.px).equals(Buffer.from(one.objects.flatMap(x => x.frames).find(x => x.key === f.key).px)), o.id + ' differs'); for (const s of set.scenes) assert.ok(Buffer.from(s.px).equals(Buffer.from(one.scenes.find(x => x.id === s.id).px)), s.id + ' differs');
  // adding to it keeps every sheet, and leaving one out is noticed
  const s = P.newProject(p.rom); Object.assign(s, { objects: two.objects, scenes: two.scenes, tiles: two.tiles, blocks: two.blocks, archive: two.archive, pages: null }); await rebuild(s, set); Object.assign(s, { segs: St.joinSegs([set.segs, two.segs]), known: two.known }); const [j2] = await open(s); assert.deepEqual(checkGrown(j1, j2), []); assert.ok(j2.sheets.length >= j1.sheets.length); assert.match(checkGrown(j2, { ...j2, sheets: j2.sheets.slice(1) }).join(), /is gone/); assert.match(checkGrown(j2, { ...j2, sheets: j2.sheets.map((g, i) => i ? g : { ...g, items: g.items.slice(1) }) }).join(), /was changed/);
});
await test('memory rules only run on the listed ROM', () => { const ram = new Uint8Array(65536); ram[0xf600] = 5; assert.ok(whenTrue({ ram: 'F600', value: 5 }, ram, true)); assert.ok(!whenTrue({ ram: 'F600', value: 5 }, ram, false)); assert.ok(!whenTrue([{ ram: 'F600', value: 5 }, { ram: 'F601', op: '>', value: 0 }], ram, true)); });
await test('many good votes beat one perfect vote, and unfinished packs rank lower', () => {
  assert.ok(confidence(188, 12) > confidence(1, 0)); const p = (id, up, down, coverage) => ({ id, votes: { up, down }, coverage, roms: [{ sha256: 'a' }] });
  const l = forRom({ games: [{ title: 'G', packs: [p('one', 1, 0, 100), p('many', 188, 12, 100), p('tiny', 60, 0, 10), { ...p('other', 500, 0, 100), roms: [{ sha256: 'b' }] }] }] }, 'a'); assert.deepEqual(l.map(x => x.id)[0], 'many'); assert.equal(l.length, 3); assert.ok(score(p('x', 60, 0, 10)) < score(p('y', 60, 0, 100)));
});
console.log(n + ' passed');
