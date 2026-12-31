// The Studio panel: record, sort, paint, listen, save.
import { h, $, toast, guard, download, pickFile } from '../dom.js';
import * as P from './project.js';
import * as db from '../store.js';
import { Matcher } from '../hd/matcher.js';
import { planPages, rebuild, recognise } from './pages.js';
import { makeStarter, growStarter } from './starter.js';
import { bars } from '../area.js';
import { checkStarter, checkGrown, grownBy, joinRom, readAddon, hdOnly } from '../hd/pack.js';
import { Exploring } from './explorepanel.js';
import { Painting } from './paintpanel.js';
import { Effecting } from './effectpanel.js';
import { Airing } from './airpanel.js';
import { CONFIG } from '../config.js';
import { CHANNELS, SPEEDS, openPackZip, openPackUrl } from '../hd/pack.js';

const STEPS = [['explore', 'Explore'], ['sheets', 'Paint'], ['music', 'Music'], ['pack', 'Finish']];
const PARTS = [['sheets', 'Sheets'], ['objects', 'Objects'], ['effects', 'Effects'], ['air', 'Atmosphere'], ['scenes', 'Backgrounds'], ['tiles', 'Loose tiles']], part = k => PARTS.some(q => q[0] === k); // of the Paint step

export class Studio {
  constructor(engine, { root, refresh, hd, playing }) {
    this.playing = playing; // the remaster that is on in the player
    this.e = engine; this.hd = hd; this.root = root; this.held = 0; this.refresh = async () => { this.held++; try { await refresh(); } finally { this.held--; } this.tune(); this.tuneAir(); }; /* settings that changed during the loading */ this.step = 'explore'; this.p = null; this.solid = false; this.urls = [];
    engine.addEventListener('frame', () => { if (this.on) this.outline(); });
    engine.addEventListener('loop', () => { if (this.on) this.draw(); }); engine.addEventListener('frame', () => { if (this.on && engine.reel) this.watch(); });
    setInterval(() => { if (this.on && this.p) this.collectPlay()?.catch(e => console.error(e)); }, 4000);
    root.addEventListener('pointerdown', () => { this.pressed = true; }); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { this.pressed = false; }, true);
    engine.addEventListener('state', () => { if (this.on) { $('#screen').classList.toggle('picking', !engine.running); this.outline(); this.sortNow(); } });
    $('#screen').addEventListener('pointerdown', e => { if (this.on && !engine.running && !e.target.closest('#split')) this.pick(e); });
    const s = $('#screen'); s.addEventListener('dragover', e => { if (this.on && this.sel) { e.preventDefault(); s.classList.add('over'); } }); s.addEventListener('dragleave', () => s.classList.remove('over'));
    s.addEventListener('drop', guard(async e => { s.classList.remove('over'); const f = e.dataTransfer.files; if (!this.on || !this.sel || f.length !== 1 || !f[0].type.startsWith('image/') || this.known(f[0].name)) return; e.preventDefault(); await this.putPicture(this.sel.f, 0, f[0]); }));
  }
  // The cartridge as the Studio runs it: with the add-on of the project, if it has one.
  get rom() { const a = this.p?.addon?.bytes; if (this.joined?.cart !== this.cart || this.joined.a !== a) this.joined = { cart: this.cart, a, rom: joinRom(this.cart, a) }; return this.joined.rom; }
  async open(rom) {
    await this.flush(); this.leave(); this.cart = rom.bytes; this.busy = null; const was = await db.get('projects', rom.sha); this.p = was?.v === P.VERSION ? P.tidyEffects(was) : P.newProject({ sha256: rom.sha, title: rom.title, label: [rom.info.region && 'Region ' + rom.info.region, rom.info.serial].filter(Boolean).join(', ') || 'Original' });
    this.sel = null; this.step = this.p.objects.length || this.p.scenes.length ? 'sheets' : 'explore'; this.index(); this.fetchOfficial();
  }
  active(on) { if (!on) { this.e.unloop(); this.setArea(false); } this.e.trial = on ? 1 : undefined; this.e.studio = on; this.on = on; $('#pick').hidden = !on; $('#screen').classList.toggle('picking', on && !this.e.running); if (on && this.p) { this.fetchOfficial(); this.findBars(); this.collectPlay()?.catch(e => console.error(e)); this.sortNow(); } }
  async go(step) { this.setArea(false); if (step !== 'pack') this.e.trial = 1; this.e.unloop(); this.adding = null; if (part(step) && this.run) { if (!confirm('This round of exploring isn\'t finished. Stop it? What it found so far is not kept.')) return; this.run.close(); this.run = null; } this.step = step; this.draw(); this.outline(); this.fetchOfficial(); this.findBars(); this.sortNow(); }
  // what was played gets its place as soon as the game is paused, on the pages that show it
  sortNow() { if (this.on && this.p && part(this.step) && !this.e.running) this.gather()?.catch(e => { console.error(e); toast(e.message || String(e), true); }); }
  async preview() { if (!this.p) return null; const pack = await P.buildPack(this.p); this.mine = pack; return pack.json.objects.length || pack.json.scenes.length || pack.json.tiles || pack.json.music.length || pack.json.area || pack.json.cpu || pack.json.addon || pack.json.atmosphere ? { pack, exact: true } : null; }

  // The project is separate from the remaster that is on. Without its art in the project, a saved file would lack it.
  other() {
    const o = this.playing?.(), p = this.p; if (!o || !p) return null; const id = o.id.replace(/^mine:/, ''); if (p.base === id || p.apart === id) return null;
    return P.hasArt(p) && P.packId(p) === id ? null /* saved from this project */ : o;
  }
  async takeOver(o = this.other()) {
    if (!o) return; const p = this.p; this.busy = `Putting ${o.name} in your project.`; this.draw();
    try { o.pack ??= await openPackUrl(o.base); await this.still(async () => { const had = p.addon; await P.addRemaster(p, o.pack); if (p.addon !== had) this.leave(); if (p.set) await rebuild(p, p.set); else if (p.pages) planPages(p, 'extra-'); }); } finally { this.busy = null; this.draw(); }
    if (this.p !== p) return; this.sel = null; if (this.step === 'explore') this.step = 'sheets'; this.changed(true); this.fetchOfficial(); toast(`${o.name} is in your project now, with ${P.contents(p)}.`);
  }
  otherCard() {
    const o = this.busy || this.waiting || this.run ? null : this.other(); if (!o) return ''; const own = P.contents(this.p);
    return h('div', { class: 'ready' }, h('h2', {}, `Do you want to change ${o.name}?`), h('p', {}, `You are playing it, but its art is not in your Studio project. ${own === 'nothing yet' ? '' : `Your project holds ${own}, and that stays. `}Put it in your project to change it and to save a complete remaster.`),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: guard(() => this.takeOver(o)) }, `Change ${o.name}`), h('button', { onclick: () => { this.p.apart = o.id.replace(/^mine:/, ''); this.changed(); } }, 'Make my own instead')));
  }

  // call after every change
  save() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 800); }
  changed(art) { this.save(); if (art) { this.index(); clearTimeout(this.artTimer); this.artTimer = setTimeout(guard(() => this.refresh()), 60); } clearTimeout(this.drawTimer); this.drawTimer = setTimeout(() => this.draw(), 0); }
  async flush() { clearTimeout(this.timer); if (!this.p || this.timer === undefined) return; this.timer = undefined; try { await db.put('projects', this.p.rom.sha256, this.p); } catch { toast('This browser is out of space, so the project was not saved here. Use "Save project file" under Finish.', true); } }

  /* finding things on the screen ------------------------------------------- */
  index() {
    this.finder = new Matcher(); const json = { scale: 1, objects: this.p.objects.map(o => ({ ...o, when: undefined, frames: o.frames.map(f => ({ key: f.key, pieces: f.pieces, size: f.size, at: [0, 0], colors: f.colors, hd: [['x', 0, 0, 1, 1]] })) })) };
    this.finder.setPacks([{ json, exact: true, place: () => ({ w: 1, h: 1, scale: 1 }) }]);
  }
  found() { const c = this.e.c; return c?.usable && this.finder ? this.finder.objects(c) : []; }
  pick(e) {
    const r = $('#classic').getBoundingClientRect(), c = this.e.c; if (!c) return; const x = (e.clientX - r.left) / r.width * c.w, y = (e.clientY - r.top) / r.height * c.h;
    const hit = this.found().filter(o => x >= o.x && y >= o.y && x < o.x + o.F.frame.size[0] && y < o.y + o.F.frame.size[1]).sort((a, b) => a.order - b.order)[0];
    if (hit) { const o = this.p.objects.find(o => o.id === hit.F.obj.id); if (this.adding) return this.toggleIn(this.adding, o); this.sel = { o, f: o.frames[hit.F.index] }; this.step = 'objects'; this.draw(); this.outline(); this.root.querySelector('.frame.now')?.scrollIntoView({ block: 'nearest' }); }
    else if (c.usable && c.sprites().some(s => c.spriteHash(s) && x >= s.x && y >= s.y && x < s.x + s.w * 8 && y < s.y + s.h * 8)) toast('This sprite is not in your project yet. Choose Paint once more to add what came by since.');
    else toast('This spot is drawn as part of the background, not as a sprite. Look for it under Backgrounds or Loose tiles.');
  }
  outline() {
    const k = $('#pick'), cx = k.getContext('2d'); cx.clearRect(0, 0, k.width, k.height); if (this.setting) return this.drawArea(cx); if (this.e.running || !this.sel || this.step !== 'objects') return;
    for (const o of this.found()) if (o.F.obj.id === this.sel.o.id) { const [w, hh] = o.F.frame.size; cx.fillStyle = '#ffb629'; cx.fillRect(o.x - 2, o.y - 2, w + 4, 1); cx.fillRect(o.x - 2, o.y + hh + 1, w + 4, 1); cx.fillRect(o.x - 2, o.y - 2, 1, hh + 4); cx.fillRect(o.x + w + 1, o.y - 2, 1, hh + 4); }
  }

  /* files ----------------------------------------------------------------------- */
  known(name) { if (P.pageOf(this.p, name)) return true; const id = name.replace(/\.[^.]+$/, '').replace(/ ?\(\d+\)$/, ''); return id === 'tiles' || this.p.objects.some(o => o.id === id) || this.p.scenes.some(s => s.id === id); }
  // Holds the game while there is work to do: that is many times faster.
  async still(f) { const on = this.e.running; this.held++; await this.e.stop(); try { return await f(); } finally { this.held--; if (on && this.on) this.e.play(); } }
  async take(files) {
    if (files.length === 1 && /\.zip$/i.test(files[0].name)) {
      const b = new Uint8Array(await files[0].arrayBuffer()); const pr = (() => { try { return P.openProject(b); } catch { return null; } })(); if (pr) { await this.useProject(pr); return true; }
      try { await openPackZip(b); return false; } catch (e) { if (!/no pack\.json/.test(e.message)) return false; }
    }
    const audio = files.filter(f => /\.(mp3|ogg|m4a|wav)$/i.test(f.name)); if (audio.length) { audio.forEach(f => this.addMusic(f)); this.step = 'music'; this.changed(true); if (audio.length === files.length) return true; }
    const art = files.filter(f => !audio.includes(f)); toast(art.length > 1 ? 'Putting the sheets in their places...' : 'Putting it in its place...');
    const add = async l => { const r = await this.still(() => P.importFiles(this.p, l, true)); if (r.pictures) toast(`Added ${r.pictures} painted pictures.`); else if (r.sheets) toast('These sheets look the same as the original art, so nothing was changed.'); return r; };
    let r = await add(art); const off = this.official(), n = r.unknown.length; if (n && off) {
      // the official sheets are not in this project yet, and these may well be some of them
      const codes = new Set((await this.readStarter(off)).sheets.map(g => g.code)); if (r.unknown.some(u => codes.has(u.code)) || (r.unknown.some(u => !u.code) && confirm(`${n === 1 ? 'This picture isn\'t' : `${n} of these pictures aren't`} from the sheets in this project. This game has official sheets. Load those and look there too? Your painted art stays.`))) { await this.useStarter(off); const l = r.unknown.map(u => Object.assign(u.blob.slice(0, u.blob.size, u.blob.type), { name: u.name })), { failed } = r; r = await add(l); r.failed.push(...failed); }
    }
    r.failed.forEach(m => toast(m, true)); const [u] = r.unknown; if (u) toast(u.code ? `${u.name} isn't one of the sheets in this project. It may come from another version of the game, from a starter file you haven't opened here, or from a later round of exploring.` : `${u.name} doesn't look like any of the sheets in this project. If you know which one it is, use Open painted on that sheet. Or drop the picture on a single frame.`, true);
    this.changed(true); return true;
  }
  async useProject(p) { if (p.rom.sha256 !== this.p.rom.sha256) throw new Error(`This project is for ${p.rom.title}. Open that game first.`); this.leave(); this.p = p; this.sel = null; this.step = 'sheets'; this.changed(true); toast('Project opened.'); }
  async putPicture(f, i, file) { if (P.pageOf(this.p, file.name)) return this.take([file]); await P.importFrame(f, i, this.p.scale, file); this.changed(true); }

  /* drawing ----------------------------------------------------------------------- */
  url(blob) { this.memo ??= new WeakMap(); let u = this.memo.get(blob); if (!u) { u = URL.createObjectURL(blob); this.memo.set(blob, u); } return u; }
  thumb(f, cls = 'thumb') { if (f.hd?.[0]) return h('img', { class: cls, src: this.url(f.hd[0]), alt: '' }); if (!f.px) return h('span', {}, 'New'); const c = P.original(f); c.className = cls; return c; }
  draw() {
    if (!this.on || !this.p) return; const r = this.root, parts = () => [...r.querySelectorAll('button, input, select, textarea')], a = document.activeElement, was = r.contains(a) ? parts().indexOf(a) : -1, typed = was >= 0 && 'value' in a && a.type !== 'file' ? a.value : null, step = this.drawn; this.drawn = this.step;
    r.replaceChildren(
      h('div', { class: 'steps' }, STEPS.map(([k, n]) => h('button', { 'aria-pressed': String(this.step === k || (k === 'sheets' && part(this.step))), disabled: !!(this.busy || this.waiting), onclick: guard(() => this.go(k)) }, n))),
      !this.busy && !this.waiting && part(this.step) && this.p.objects.length ? h('div', { class: 'parts' }, PARTS.map(([k, n]) => h('button', { class: 'link', 'aria-pressed': String(this.step === k), onclick: guard(() => this.go(k)) }, n))) : '',
      this.busy || this.waiting ? '' : this.note(), this.otherCard(), h('div', { class: 'panel' }, this.busy || this.waiting ? this.explorePanel() : this[this.step + 'Panel']()));
    // keep the keyboard where it was, with anything typed since
    const b = was >= 0 && step === this.step ? parts()[was] : null; if (b && b.tagName === a.tagName && b.type === a.type) { if (typed !== null && a.tagName !== 'BUTTON' && b.type !== 'checkbox' && b.tagName !== 'SELECT') b.value = typed; b.focus({ preventScroll: true }); }
  }
  // Opens a picture for one thing. If it turns out to be one of the AI sheets, that is put in its place instead.
  async aiSheet(f, open) {
    if (!P.pageOf(this.p, f.name) && !(this.p.pages && await this.still(() => recognise(this.p, f)))) { await open(); return false; }
    await this.take([f]); return true;
  }
  sheetTools(name, make, take) {
    return h('div', { class: 'row' }, h('button', { onclick: guard(async () => download(name, await P.toBlob(await make({ solid: this.solid })))) }, 'Save sheet to paint'), h('button', { onclick: guard(async () => { const [f] = await pickFile('image/*'); if (f && !await this.aiSheet(f, () => take(f))) this.changed(true); }) }, 'Open painted sheet'));
  }
  solidBox() { return h('label', { class: 'chips' }, h('span', {}, h('input', { type: 'checkbox', checked: this.solid, onchange: e => { this.solid = e.target.checked; } }), ' Plain magenta background, for painting apps that lose transparency')); }
  objectsPanel() {
    const p = this.p; if (!p.objects.length) return [h('h2', {}, 'Objects'), h('p', {}, 'Characters, enemies, items and score digits show up here once the game was explored.'), h('button', { class: 'main', onclick: () => { this.step = 'explore'; this.draw(); } }, 'Go to Explore')];
    if (this.adding && p.effects?.includes(this.adding)) return this.addingPart(this.adding); const sel = this.sel?.o; const out = [h('h2', {}, sel ? sel.name : 'Objects')];
    if (sel) out.push(...this.objectEditor(sel), h('h3', {}, 'All objects'));
    else out.push(h('p', {}, 'Pause the game and click something on the screen, or choose it here.'), h('div', { class: 'row' }, h('button', { onclick: guard(() => this.saveKit()) }, 'Save all sheets to paint'), h('button', { onclick: guard(async () => { const f = await pickFile('image/*,.zip', true); if (f.length) await this.take(f); }) }, 'Open painted sheets')), this.solidBox());
    out.push(h('ul', { class: 'shelf' }, p.objects.map(o => h('li', {}, h('button', { 'aria-pressed': String(o === sel), class: P.doneFrames(o) === o.frames.length ? 'done' : '', onclick: () => { this.sel = { o, f: o.frames[0] }; this.draw(); this.outline(); this.root.scrollTop = 0; } }, this.thumb(o.frames[0]), h('span', {}, `${o.name}, ${P.doneFrames(o)} of ${o.frames.length}`))))));
    return out;
  }
  async saveKit() { toast('Preparing the sheets...'); download(P.slug(this.p.rom.title) + '-to-paint.zip', await P.artKit(this.p, { solid: this.solid })); }
  objectEditor(o) {
    const p = this.p, S = p.scale;
    return [h('label', { class: 'field' }, h('span', {}, 'Name'), h('input', { type: 'text', value: o.name, onchange: e => { o.name = e.target.value.trim() || o.name; this.changed(); } })),
      ...this.partsPart(o), this.sel && this.where(this.sel.f) ? h('button', { onclick: guard(() => this.show(this.sel.f)) }, 'Show it in the game') : null, ...this.effectPart(o), h('h3', {}, 'Art'),
      this.sheetTools(o.id + '.png', opt => P.objectSheet(o, S, opt), f => P.importObject(o, S, f).then(n => toast(n ? `Added ${n} painted pictures.` : 'This sheet looks the same as before, so nothing was changed.'))), this.solidBox(),
      h('p', { class: 'fine' }, 'You can also drop a picture on a single slot below, or on the paused game to replace what is outlined.'),
      h('div', {}, o.frames.map((f, i) => this.frameRow(o, f, i))),
      h('div', { class: 'row' }, h('select', { 'aria-label': 'Join with another object', style: 'width:auto;max-width:100%', onchange: e => { const b = p.objects.find(x => x.id === e.target.value); if (!b) return; o.own = true; o.frames.push(...b.frames); p.objects = p.objects.filter(x => x !== b); this.changed(true); } }, h('option', { value: '' }, 'Join with another object'), p.objects.filter(x => x !== o).map(x => h('option', { value: x.id }, x.name))),
        h('button', { class: 'danger', onclick: () => { if (P.doneFrames(o) && !confirm(`Delete ${o.name} and its painted art?`)) return; p.removed = [...(p.removed || []), ...o.frames.map(f => f.key)]; p.objects = p.objects.filter(x => x !== o); this.sel = null; this.changed(true); } }, 'Delete object'), h('button', { onclick: () => { this.sel = null; this.draw(); this.outline(); } }, 'Close'))];
  }
  // The Studio groups pictures that it saw follow each other. Now and then these are different things.
  partsPart(o) {
    const p = this.p, kin = o.kin ? p.objects.filter(x => x !== o && x.kin === o.kin) : [], chosen = o.frames.filter(f => this.apart?.has(f.key)), n = o.frames.length, some = chosen.length && chosen.length < n;
    const split = () => { const l = some ? [chosen] : o.frames.slice(1).map(f => [f]), made = l.map(q => P.separate(p, o, q)); this.apart = null; if (some) this.sel = { o: made[0], f: made[0].frames[0] }; else this.sel = { o, f: o.frames[0] }; toast(some ? `${made[0].name} is an object of its own now.` : `Split into ${n} objects. Each has its own art and effects.`); this.changed(true); };
    return [kin.length ? h('div', { class: 'kin' }, h('span', { class: 'fine' }, 'Split off from the same object:'), kin.map(x => h('button', { title: x.name, 'aria-label': x.name, onclick: () => { this.sel = { o: x, f: x.frames[0] }; this.draw(); this.outline(); } }, this.thumb(x.frames[0])))) : null,
      n > 1 ? h('details', { id: 'parts', open: this.partsOpen === o.id, ontoggle: e => { if (e.target.open) this.partsOpen = o.id; else if (this.partsOpen === o.id) this.partsOpen = null; } }, h('summary', {}, 'Are these different things? Split them up'),
        h('p', { class: 'fine' }, 'Each part becomes an object with its own art and its own effects. Choose the pictures that belong apart' + (n <= 12 ? ', or split up all of them.' : '.')),
        h('div', { class: 'picks' }, o.frames.map((f, i) => h('button', { 'aria-pressed': String(!!this.apart?.has(f.key)), 'aria-label': `Picture ${i + 1}`, onclick: () => { const s = this.apart ??= new Set(); s.has(f.key) ? s.delete(f.key) : s.add(f.key); this.draw(); } }, this.thumb(f)))),
        some ? h('button', { onclick: split }, chosen.length === 1 ? 'Give this one its own object' : `Give these ${chosen.length} their own object`) : n <= 12 ? h('button', { onclick: split }, `Split into ${n} objects`) : null) : null];
  }
  frameRow(o, f, i) {
    const now = this.sel.f === f, slot = k => {
      const b = f.hd[k], el = h('button', { class: 'slot checks ' + (b ? 'art' : 'empty'), title: b ? 'Replace this picture' : 'Add a picture', 'aria-label': `Frame ${i + 1}, picture ${k + 1}, ${b ? 'painted' : 'empty'}`, onclick: guard(async () => { const [x] = await pickFile('image/*'); if (x) await this.putPicture(f, k, x); }) }, b ? h('img', { src: this.url(b), alt: '' }) : 'Drop HD art');
      el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); }); el.addEventListener('dragleave', () => el.classList.remove('over')); el.addEventListener('drop', guard(async e => { e.preventDefault(); e.stopPropagation(); $('#drop').hidden = true; const x = e.dataTransfer.files[0]; if (x) await this.putPicture(f, k, x); })); return el;
    };
    return h('div', { class: 'frame' + (now ? ' now' : '') }, h('h3', {}, `Frame ${i + 1}`),
      h('div', { class: 'slots' }, h('div', { class: 'slot checks', title: 'Original' }, f.px ? P.original(f) : 'Not seen yet'), Array.from({ length: f.count }, (_, k) => slot(k))),
      h('div', { class: 'row' }, h('label', {}, 'Pictures', h('input', { type: 'number', min: 1, max: 16, value: f.count, onchange: e => { f.count = Math.max(1, Math.min(16, +e.target.value || 1)); f.hd = Array.from({ length: f.count }, (_, k) => f.hd[k] || null); this.changed(true); } })),
        h('label', {}, 'over', h('input', { type: 'number', min: 1, max: 600, value: f.ticks || 1, onchange: e => { f.ticks = Math.max(1, Math.min(600, +e.target.value || 1)); this.changed(true); } }), 'game frames'), h('label', {}, h('input', { type: 'checkbox', checked: f.loop, onchange: e => { f.loop = e.target.checked; this.changed(true); } }), 'Repeat')),
      h('div', { class: 'row' }, o.frames.length > 1 ? h('button', { class: 'link', onclick: () => { this.sel = { o: P.separate(this.p, o, [f]), f }; this.changed(true); } }, 'Move to its own object') : null, f.hd.some(Boolean) ? h('button', { class: 'link danger', onclick: () => { f.hd = f.hd.map(() => null); this.changed(true); } }, 'Remove art') : null));
  }
  scenesPanel() {
    const p = this.p, S = p.scale; if (!p.scenes.length) return [h('h2', {}, 'Backgrounds'), h('p', {}, 'Levels are stitched together from everything that was seen of them. Explore the game first.')];
    return [h('h2', {}, 'Backgrounds'), h('p', {}, 'Each one is a whole area. Paint it as one picture, and it scrolls with the game. Parts that change in the game, such as torches or blocks you can break, are drawn on top from Loose tiles, so leave them out when you paint the background.'), this.solidBox(),
      p.scenes.map(s => { let v; if (s.image) v = h('img', { src: this.url(s.image), alt: '' }); else if (s.px) v = P.original(s, s.w * 8, s.h * 8); else v = ''; const k = P.sceneScale(s, S) * 8;
        return h('div', { class: 'frame' }, h('div', { class: 'row' }, h('input', { type: 'text', 'aria-label': 'Name', value: s.name, onchange: e => { s.name = e.target.value.trim() || s.name; this.changed(); } })), h('div', { class: 'scene checks', tabindex: 0 }, v), h('p', { class: 'fine' }, `${s.w * k} x ${s.h * k} pixels${s.image ? ', painted' : ''}. ${s.plane === 'B' ? 'Far layer.' : s.plane === 'A' ? 'Near layer.' : 'Fixed panel.'}`),
          this.sheetTools(s.id + '.png', opt => P.sceneSheet(s, S, opt), f => P.importScene(s, S, f, true)), h('div', { class: 'row' }, s.image && s.px ? h('button', { class: 'link danger', onclick: () => { s.image = null; this.changed(true); } }, 'Remove art') : null, h('button', { class: 'link danger', onclick: () => { if (s.image && !confirm(`Delete ${s.name} and its painted art?`)) return; p.scenes = p.scenes.filter(x => x !== s); this.changed(true); } }, 'Delete')));
      })];
  }
  tilesPanel() {
    const p = this.p, n = p.tiles.filter(t => t.blob).length; if (!p.tiles.length) return [h('h2', {}, 'Loose tiles'), h('p', {}, 'Text, score panels and animated bits of background appear here once the game was explored.')];
    const v = h('div', { class: 'scene checks', tabindex: 0 }); P.tileSheet(p.tiles, 2).then(c => { c.style.height = 'auto'; c.style.width = '100%'; v.append(c); });
    return [h('h2', {}, 'Loose tiles'), h('p', {}, `Small 8 by 8 pieces that aren't part of a background: text, panels and animated spots. ${n} of ${p.tiles.length} painted.`), v, this.sheetTools('tiles.png', opt => P.tileSheet(p.tiles, p.scale, opt), f => P.importTiles(p, f)), this.solidBox()];
  }
  addMusic(f) { this.p.music.push({ name: f.name.replace(/\.[^.]+$/, ''), blob: f, ext: f.name.split('.').pop().toLowerCase(), when: null, mute: ['fm1', 'fm2', 'fm3', 'fm4', 'fm5', 'psg1', 'psg2', 'psg3'], volume: 1, loop: true }); }
  musicPanel() {
    const p = this.p, F = this.finderState ??= { left: null };
    const ram = guard(async kind => { await this.e.look(); const m = this.e.ram.slice(); if (kind === 'start' || !F.last) { F.left = Array.from({ length: 65536 }, (_, i) => i); } else F.left = F.left.filter(i => kind === 'same' ? m[i] === F.last[i] : m[i] !== F.last[i]); F.last = m; this.draw(); });
    return [h('h2', {}, 'Music'), h('p', {}, 'Add a track and tell the Studio when to play it. The original music is silenced while it plays, and sound effects stay where they can.'),
      h('button', { class: 'main', onclick: guard(async () => { const f = await pickFile('audio/*,.mp3,.ogg,.m4a,.wav', true); f.forEach(x => this.addMusic(x)); this.changed(true); }) }, 'Add a track'),
      p.music.map((m, i) => h('div', { class: 'frame' }, h('h3', {}, m.name), h('div', { class: 'pair' }, h('label', { class: 'field' }, h('span', {}, 'Memory address'), h('input', { type: 'text', placeholder: 'e.g. F600', value: m.when?.ram || '', onchange: e => { const v = e.target.value.trim().replace(/^(0x|\$)?(ff)?(?=[0-9a-f]{4}$)/i, ''); if (!/^[0-9a-f]{4}$/i.test(v)) return toast('Use the four digits of an address, such as F600.', true); m.when = { ram: v.toUpperCase(), size: 1, op: '==', value: m.when?.value ?? 0 }; this.changed(true); } })), h('label', { class: 'field' }, h('span', {}, 'Plays when it is'), h('input', { type: 'number', min: 0, max: 255, value: m.when?.value ?? '', disabled: !m.when, onchange: e => { m.when.value = Math.max(0, Math.min(255, +e.target.value || 0)); this.changed(true); } }))),
        m.when ? null : h('p', { class: 'fine' }, 'Not in use yet. Find the address below.'),
        h('fieldset', {}, h('legend', {}, 'Silence these original channels'), h('div', { class: 'chips' }, CHANNELS.map(c => h('label', {}, h('input', { type: 'checkbox', checked: m.mute.includes(c), onchange: e => { m.mute = e.target.checked ? [...m.mute, c] : m.mute.filter(x => x !== c); this.changed(true); } }), ' ' + c.toUpperCase())))),
        h('label', { class: 'field' }, h('span', {}, 'Volume'), h('input', { type: 'range', min: 0, max: 100, value: m.volume * 100, onchange: e => { m.volume = e.target.value / 100; this.changed(true); } })), h('button', { class: 'link danger', onclick: () => { p.music.splice(i, 1); this.changed(true); } }, 'Remove'))),
      h('h3', {}, 'Find the address'), h('p', {}, 'Most games keep the number of the current track somewhere in memory. Start here, then go to a place with other music and press the matching button. Repeat until a few are left.'),
      h('div', { class: 'row' }, h('button', { onclick: () => ram('start') }, 'Start over here'), h('button', { disabled: !F.left, onclick: () => ram('changed') }, 'Music changed'), h('button', { disabled: !F.left, onclick: () => ram('same') }, 'Same music')),
      F.left ? h('p', {}, `${F.left.length.toLocaleString('en')} addresses left.`) : null,
      F.left && F.left.length <= 24 ? h('table', {}, h('tbody', {}, F.left.map(i => h('tr', {}, h('td', {}, i.toString(16).toUpperCase().padStart(4, '0')), h('td', {}, 'now ' + F.last[i]), h('td', {}, p.music.length ? h('button', { class: 'link', onclick: () => { p.music.at(-1).when = { ram: i.toString(16).toUpperCase().padStart(4, '0'), size: 1, op: '==', value: F.last[i] }; this.changed(true); } }, `Use for ${p.music.at(-1).name}`) : ''))))) : null];
  }
  // The first one to share a game sets its official sheets. After that, the list only grows.
  starterPart() {
    const p = this.p, m = p.meta, s = this.starters?.()[0], n = !s ? 0 : p.set?.kind === 'starter' ? p.pages.filter(g => !g.spare).length - s.sheets : -1, say = t => h('p', { class: 'fine' }, t), sheets = n === 1 ? 'new sheet' : `${n} new sheets`;
    if (this.fetching) return [say('The official sheets of this game are on their way. After that, you can share what you found that isn\'t on them yet.')]; if (n < 0) return [say('This game already has official sheets. Load them first under Explore.')];
    if (s && !n) return [say('You have all the official sheets of this game. When you find something that isn\'t on them yet, you can add it for everybody here.')];
    const where = this.uploadPage();
    return [say(s ? `You found things that aren't on the official sheets yet. Add them, and everybody who paints this game gets them too. The official sheets stay as they are, and yours come after them.` : 'Nobody has shared this game yet. Share your list on GitHub, and your sheets become the official ones: everybody who paints this game will have the same. It is a list of what is in the game, as text and without any graphics.'),
      h('div', { class: 'row' }, h('button', { onclick: guard(() => s ? this.addSheets() : this.saveStarter()) }, s ? `Add my ${sheets} to the official list` : 'Share my sheets')),
      this.shared === p.rom.sha256 ? h('div', { class: 'ready' }, h('p', {}, h('b', {}, 'Saved. Now send it in:')), h('ol', { class: 'how' }, h('li', {}, 'Go to ', h('a', { href: where, target: '_blank', rel: 'noopener' }, 'the page on GitHub'), '. You need a free account there. The first time, GitHub asks to make a copy for you (a fork): agree to that.'), h('li', {}, 'Drop the file ', h('code', {}, 'starter.json'), ' from your downloads on it. A name such as ', h('code', {}, 'starter (1).json'), ' is fine too.'), h('li', {}, 'Press the green button at the bottom, and once more on the next page if there is one.')), h('p', { class: 'fine' }, 'It is checked by itself, and looked at before everybody gets it.')) : null];
  }
  uploadPage() { const s = this.starters?.()[0]; return `${CONFIG.packsUrl}/upload/main/${s ? s.path.split('/').slice(0, -1).join('/') : 'starters/' + P.slug(this.p.rom.title)}`; }
  // Saves the file and opens the page to send it in. When the browser holds that page back, the steps have a link.
  send(j, text) { download('starter.json', JSON.stringify(j)); this.shared = this.p.rom.sha256; toast(text); this.draw(); const w = window.open(this.uploadPage(), '_blank'); if (w) w.opener = null; }
  named() { if (!this.p.meta.author) throw new Error('Add your name first. It becomes part of the file.'); return this.p.meta.author; }
  async saveStarter() {
    const p = this.p, author = this.named(); await this.settle(); if (!p.pages?.length) throw new Error('Explore the game first.'); const j = makeStarter(p, { game: p.rom.title, author });
    this.send(j, `Saved, with ${j.sheets.length} sheets.`);
  }
  // On top of the newest list, so that nobody's additions get lost.
  async addSheets() {
    const p = this.p, author = this.named(); await this.settle(); if (!await this.renew()) throw new Error('The official list can\'t be reached right now. Try again later.');
    if (this.pending()) { toast('There are newer official sheets. Those come in first.'); await this.fetchOfficial(); } if (this.p !== p) return; const s = this.starters()[0], base = await this.readStarter(s), codes = new Set((p.set?.pages || []).map(g => g.code));
    if (!base.sheets.every(g => codes.has(g.code))) throw new Error('The official sheets have to be in your project first. Load them under Explore.');
    const j = growStarter(base, p, { author }), more = j.sheets.length - base.sheets.length; if (!more) { this.draw(); return toast(p.pages.some(g => !g.spare && !codes.has(g.code)) ? 'What you found came from a saved game, so others can\'t repeat it. Play there from the start of the game, and it counts.' : 'Everything you found is on the official sheets already.'); }
    const bad = [...checkStarter(j), ...checkGrown(base, j)]; if (bad.length) throw new Error(`The list could not be saved: ${bad[0]}.`); this.send(j, `Saved. This adds ${grownBy(base, j)}.`);
  }
  /* the display area --------------------------------------------------------- */
  // While it is being set, the whole picture shows, with a shade over what goes.
  setArea(on) { if (!!this.setting === on) return; this.setting = on; this.e.area.all(on); this.e.refresh(); this.outline(); }
  drawArea(cx) {
    const c = this.e.c, l = (P.displayArea(this.p) || []).filter(a => c && a.of[0] === c.w && a.of[1] === c.h), a = l.includes(this.areaNow) ? this.areaNow : l.find(a => this.e.area.fits(c, a)) || l[0]; if (!a) return; const [x, y, w, h] = a.show;
    cx.fillStyle = 'rgb(255 182 41 / .45)'; cx.fillRect(0, 0, c.w, y); cx.fillRect(0, y + h, c.w, c.h); cx.fillRect(0, y, x, h); cx.fillRect(x + w, y, c.w, h);
  }
  areaPart() {
    const p = this.p, l = P.displayArea(p) || [], c = this.e.c, big = l.length && [0, 1].map(i => Math.max(...l.map(a => a.show[i + 2]))), own = Array.isArray(p.area), mine = () => { if (!own) p.area = l.map(a => ({ ...a, of: [...a.of], show: [...a.show] })); return p.area; }, done = () => { this.changed(true); this.outline(); };
    const cut = a => { const [W, H] = a.of, [x, y, w, h] = a.show; return [y, H - y - h, x, W - x - w]; }, side = (i, k, n) => h('label', {}, n, h('input', { type: 'number', min: 0, max: 96, value: cut(l[i])[k], onfocus: () => { this.areaNow = l[i]; this.outline(); }, onchange: e => { const a = mine()[i], b = cut(a), [W, H] = a.of; b[k] = Math.max(0, Math.min(96, Math.round(+e.target.value) || 0)); a.show = [b[2], b[0], W - b[2] - b[3], H - b[0] - b[1]]; this.areaNow = a; done(); } }));
    return [h('h3', {}, 'Display area'), h('p', { class: 'fine' }, this.measuring ? 'Looking through the game for black bars. This happens once.' : l.length ? `This game doesn't use the whole screen. Your remaster shows ${big.join(' x ')} of ${l[0].of.join(' x ')}, without the black bars. ${l.length > 1 ? `They are not always at the same place, so there are ${l.length} areas, and the player takes the one that fits. ` : ''}When the game does draw there, the whole picture shows${l.some(a => a.always) ? ', unless you chose otherwise' : ''}.` : p.area === false ? 'The whole picture is shown, with the black bars.' : 'No black bars were found, so the whole picture is shown.'),
      l.length || p.area === false ? h('label', { class: 'chips' }, h('span', {}, h('input', { type: 'checkbox', checked: l.length > 0, onchange: e => { if (e.target.checked) delete p.area; else p.area = false; done(); } }), ' Cut off the black bars')) : null,
      this.measuring || p.area === false ? null : h('details', { open: !!this.setting, ontoggle: e => this.setArea(e.target.open) }, h('summary', {}, 'Set it yourself'), h('p', { class: 'fine' }, 'How much to cut off, in lines of the game. The coloured part goes.'),
        h('div', { class: 'areas' }, l.map((a, i) => h('div', {}, side(i, 0, 'Top'), side(i, 1, 'Bottom'), side(i, 2, 'Left'), side(i, 3, 'Right'), h('label', { class: 'whole' }, h('input', { type: 'checkbox', checked: !!a.always, onchange: e => { const b = mine()[i]; if (e.target.checked) b.always = true; else delete b.always; this.areaNow = b; done(); } }), 'Also when the game draws there'), h('button', { class: 'link danger', onclick: () => { mine().splice(i, 1); if (!p.area.length) p.area = false; done(); } }, 'Remove')))),
        h('div', { class: 'row' }, c?.w && l.length < 8 ? h('button', { onclick: () => { const b = bars(c) || [0, 0, 0, 0], a = { of: [c.w, c.h], show: [b[2], b[0], c.w - b[2] - b[3], c.h - b[0] - b[1]] }; if (a.show[2] < 64 || a.show[3] < 64) a.show = [0, 0, c.w, c.h]; mine().push(a); this.areaNow = a; done(); } }, l.length ? 'Add an area for this screen' : 'Add an area') : null, own && p.bars ? h('button', { onclick: () => { delete p.area; done(); } }, 'Use what was found') : null))];
  }
  /* slowdown ----------------------------------------------------------------- */
  // Everywhere else in the Studio the game runs as it does on the console.
  // cheats: what the menu under the game holds, see main.js
  cheatPart() {
    const { p } = this, l = this.cheats?.() || [], has = c => p.cheats?.some(d => P.cheatKey(d) === c.key);
    return [h('h3', {}, 'Cheats'), h('p', { class: 'fine' }, l.length ? 'Ticked ones go along in your remaster. You can add others with the Cheats button under the game.' : 'Add codes with the Cheats button under the game. Then you can put them in your remaster here.'),
      ...l.map(c => h('label', { class: 'chips' }, h('span', {}, h('input', { type: 'checkbox', checked: has(c), onchange: e => { p.cheats = [...(p.cheats || []).filter(d => P.cheatKey(d) !== c.key), ...(e.target.checked ? [{ name: c.name, codes: c.codes, ...(c.off ? { off: c.off } : {}) }] : [])]; if (!p.cheats.length) delete p.cheats; this.changed(true); } }), ' ' + c.name)))];
  }
  cpuPart() {
    const { p, e, pacing } = this, r = p.pace, set = v => { if (v > 1) p.cpu = v; else delete p.cpu; if (e.trial !== 1) e.trial = v; this.changed(true); }, x = v => (+v).toFixed(1) + 'x';
    const said = !r ? 'When a lot goes on, some games get slower than they should be. A faster processor can prevent that in your remaster. Classic stays as it was.' : !r.seen ? 'There was too little to see in what was played so far. Explore or play a bit more and look again.' : !r.slow ? `Looked at ${r.seen} moments, and a faster processor makes no difference to any of them. Leave this as it is.`
      : r.always ? `A faster processor makes nearly everything in this game faster, not only the busy moments. It may well get too fast to play, so try it out before you choose.` : `The game slows down in ${r.slow} of the ${r.seen} moments that were looked at. ${x(r.speed)} solves that. Those moments then go up to ${Math.round((r.gain - 1) * 100)}% faster than on the console, so they get harder too.`;
    return [h('h3', {}, 'Slowdown'), h('p', { class: 'fine' }, said), pacing ? h('div', { class: 'meter' }, h('i', { id: 'pace-bar', style: `width:${(pacing.at || 0) * 100}%` })) : null, pacing ? h('p', { class: 'fine' }, 'Playing busy moments again at other speeds. This takes a minute or so, and you can go on in the meantime.') : null,
      h('div', { class: 'row' }, pacing ? null : h('button', { onclick: guard(() => this.findPace()) }, r ? 'Look again' : 'Does this game slow down?'), r?.slow && !r.always && p.cpu !== r.speed ? h('button', { class: 'main', onclick: () => set(r.speed) }, `Use ${x(r.speed)}`) : null),
      h('label', { class: 'field' }, h('span', {}, 'Speed of the processor: ', h('b', { id: 'cpu-now' }, p.cpu ? x(p.cpu) : 'as it was')), h('input', { type: 'range', id: 'cpu', min: 0, max: SPEEDS.length - 1, value: SPEEDS.indexOf(p.cpu || 1), oninput: q => { this.root.querySelector('#cpu-now').textContent = +q.target.value ? x(SPEEDS[q.target.value]) : 'as it was'; }, onchange: q => set(SPEEDS[q.target.value]) })),
      p.cpu ? h('label', { class: 'chips' }, h('span', {}, h('input', { type: 'checkbox', id: 'cpu-try', checked: e.trial > 1, onchange: q => { e.trial = q.target.checked ? p.cpu : 1; } }), ' Play at this speed now, to try it out in HD')) : null];
  }
  /* add-on ------------------------------------------------------------------- */
  async takeAddon(f) {
    const p = this.p, bytes = new Uint8Array(await f.arrayBuffer()), name = p.addon?.name || f.name.replace(/\.addon$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 60) || 'Add-on'; readAddon(bytes);
    this.leave(); p.addon = { name, bytes }; this.step = 'pack'; this.changed(true); toast(`${name} is in your remaster now. Save the remaster to share it.`);
  }
  addonPart() {
    const a = this.p.addon;
    return [h('h3', {}, 'Add-on'), h('p', { class: 'fine' }, a ? `Your remaster brings ${a.name}. Players need nothing but their own ROM. ${hdOnly(readAddon(a.bytes)) ? 'It is there in HD and Compare; Classic stays as it was.' : 'It is there in HD and in Classic.'}` : 'Do you have something extra for this game, such as another level? Put the .addon file here and it comes with your remaster.'),
      a ? h('label', { class: 'field' }, h('span', {}, 'What players call it'), h('input', { type: 'text', id: 'addon-name', maxLength: 60, value: a.name, onchange: e => { a.name = e.target.value.trim() || a.name; this.changed(); } })) : null,
      h('div', { class: 'row' }, h('button', { id: 'addon', onclick: guard(async () => { const [f] = await pickFile('.addon'); if (f) await this.takeAddon(f); }) }, a ? 'Choose another file' : 'Add a file'), a ? h('button', { class: 'link danger', onclick: guard(() => { this.leave(); delete this.p.addon; this.changed(true); }) }, 'Remove') : null)];
  }
  /* picture for the list ------------------------------------------------------ */
  async takePicture() { const b = await this.e.picture(); if (b) { this.p.preview = b; this.changed(); } return b; }
  picturePart() {
    const b = this.p.preview; if (this.shown !== b) { if (this.shownAt) URL.revokeObjectURL(this.shownAt); this.shown = b; this.shownAt = b ? URL.createObjectURL(b) : null; }
    return [h('h3', {}, 'Picture for the list'), h('p', { class: 'fine' }, `The front page shows it next to your remaster. Go to a good moment in the game and press the button.${b ? '' : ' Without one, the Studio takes what is on the screen when you save.'}`),
      b ? h('img', { id: 'preview', src: this.shownAt, alt: 'The picture that the front page will show' }) : null,
      h('div', { class: 'row' }, h('button', { id: 'take', onclick: guard(async () => { if (!await this.takePicture()) throw new Error('There is hardly anything on the screen right now. Try another moment.'); this.draw(); }) }, b ? 'Take a new picture' : 'Take a picture now'))];
  }
  packPanel() {
    if (this.p.known && this.p.meta.part === undefined) this.p.meta.part = this.p.known.share; const p = this.p, m = p.meta, n = P.coverage(p), text = (k, l, a = {}) => h('label', { class: 'field' }, h('span', {}, l), h(a.area ? 'textarea' : 'input', { type: 'text', value: m[k], ...a, oninput: e => { m[k] = e.target.value.trim(); clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 800); } }));
    return [h('h2', {}, 'Finish'), h('div', { class: 'meter' }, h('i', { style: `width:${n}%` })), h('p', {}, `${n}% of what was found has new art. You can share it at any point; the rest stays original.`),
      h('label', { class: 'field' }, h('span', {}, 'How much of the game was found, in %?'), h('input', { type: 'number', min: 1, max: 100, value: m.part ?? 100, onchange: e => { delete m.asBefore; m.part = Math.max(1, Math.min(100, Math.round(+e.target.value) || 100)); this.changed(); } }), h('span', { class: 'fine' }, `A rough guess is fine. Players will see this remaster as ${P.finished(p)}% finished.`)),
      text('name', 'Name of your remaster', { placeholder: 'e.g. Candlelight edition' }), h('div', { class: 'pair' }, text('author', 'Your name'), text('version', 'Version')),
      h('div', { class: 'pair' }, h('label', { class: 'field' }, h('span', {}, 'Style'), h('select', { onchange: e => { m.style = e.target.value; this.changed(); } }, ['Faithful', 'Hand-painted', 'Modern', 'Cartoon', 'Music only', 'Other'].map(s => h('option', { selected: m.style === s }, s)))), text('licence', 'Licence of your art')),
      text('credits', 'Credits', { area: true, placeholder: 'Who made what, and which tools you used' }), ...this.picturePart(), ...this.areaPart(), ...this.cpuPart(), ...this.addonPart(), ...this.cheatPart(),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: guard(async () => { if (!m.name || !m.author) throw new Error('Give your remaster a name and add your own name first.'); const o = this.other(); if (o && confirm(`${o.name} is on, but its art is not in your project. Put it in first?\n\nOK: your file will be the complete remaster, with your changes.\nCancel: your file will only hold what you made yourself (${P.contents(p)}).`)) await this.takeOver(o);
        toast('Putting the file together...'); if (this.measuring) await this.measuring; if (!p.preview) await this.takePicture(); const r = await this.still(() => P.savePack(p)); download(r.name, r.bytes); toast(`Saved, with ${P.contents(p)}. Anyone with the same game can open this file.`); }) }, 'Save remaster')),
      h('p', { class: 'fine' }, `The file will hold ${P.contents(p)}.${p.base ? ' If the remaster is on GitHub already, replace its whole folder with what is in the zip, not only pack.json. A README.md, its pictures and about.json stay.' : ''}`),
      p.segs.length ? [h('h3', {}, 'Help others with this game'), ...this.starterPart()] : null,
      h('h3', {}, 'Keep your work safe'), h('p', { class: 'fine' }, 'The project saves itself in this browser. Clearing your browser data removes it, so keep a project file too. It contains original artwork and a saved game, so don\'t share it.'),
      h('div', { class: 'row' }, h('button', { onclick: guard(async () => download(P.slug(p.rom.title) + '-project.zip', await P.saveProject(p))) }, 'Save project file'), h('button', { onclick: guard(async () => { const [f] = await pickFile('.zip'); if (!f) return; const b = new Uint8Array(await f.arrayBuffer()), q = P.openProject(b); if (q) return this.useProject(q); const pack = await openPackZip(b); if ((p.objects.some(P.doneFrames) || p.scenes.some(s => s.image)) && !confirm('Replace the current project with this remaster?')) return; this.leave(); this.p = await P.fromPack(p.rom, pack); this.sel = null; this.step = 'objects'; this.changed(true); }) }, 'Open project or remaster')),
      h('button', { class: 'link danger', onclick: () => { if (!confirm('Start again? This deletes everything in this project from this browser.')) return; this.p = P.newProject(p.rom); this.leave(); this.sel = null; this.step = 'explore'; this.changed(true); } }, 'Start again')];
  }
}
Object.assign(Studio.prototype, Exploring, Painting, Effecting, Airing);
