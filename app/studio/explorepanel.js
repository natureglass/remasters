// The first step of the Studio: finding out what is in a game. By exploring it, by playing, or by taking over what
// others found.
import { h, $, toast, guard } from '../dom.js';
import * as P from './project.js';
import { planPages } from './pages.js';
import { wanted, recordings, openStarter, knownFrom, joinSegs } from './starter.js';
import { Finder, browserHelper } from './finder.js';
import { path } from './tree.js';

const DOING = { play: 'Playing and trying things out.', life: 'Looking for the energy counter, so that it can\'t lose.', levels: 'Looking for a way into the other levels.' };
export const percent = v => Math.max(v > 0 ? 1 : 0, Math.floor(v * 100 + 1e-6)) + '%';

export const Exploring = {
  async lead() {
    this.wasm ??= await (await fetch(new URL('../core.wasm', import.meta.url))).arrayBuffer(); if (this.leader) return this.leader; const cores = navigator.hardwareConcurrency || 2, small = matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory || 8) < 4;
    const f = this.leader = new Finder({ make: browserHelper, wasm: this.wasm, rom: this.rom, helpers: small ? 1 : Math.max(1, Math.min(4, cores - 2)), found: this.p.known ? { known: this.p.known, segs: this.p.segs } : null });
    f.addEventListener('change', () => { if (this.on && this.step === 'explore' && !this.busy) this.bars(); });
    f.addEventListener('picture', e => { const c = this.root.querySelector('#look'); if (!c || !f.running) return; const { w, h, px } = e.detail; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } c.hidden = false; c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0); });
    f.addEventListener('progress', e => this.work(e.detail)); return f;
  },
  leave() { this.leader?.close(); this.leader = null; },
  work(v) { const m = this.root.querySelector('#work-bar'); if (m) m.style.width = v * 100 + '%'; },
  // Whatever is played counts, from the moment the game started.
  async collectPlay() { if (this.busy || this.reading || !this.e.loaded) return; this.reading = true; try { const l = await this.e.call('tape'); if (l.length) await (await this.lead()).follow(l); } finally { this.reading = false; } },
  async explore() { await this.e.stop(); await this.collectPlay(); const f = await this.lead(), run = f.explore(); this.draw(); await run; if (this.leader !== f || this.busy) return; this.draw(); const n = f.status().fresh; toast(n ? `Found ${n.toLocaleString('en')} new pictures and pieces.` : 'Nothing new this time. Play a part yourself that it can\'t get to, and explore from there.'); },
  // Sorts out everything that was found and plans the sheets.
  async gather() {
    const f = this.leader; if (!f || this.busy) return; await this.collectPlay(); await f.stop(); if (!f.news) return;
    this.busy = 'Sorting out what was found: characters, animations and levels.'; this.draw();
    try {
      const r = await f.collect(); if (!r || this.leader !== f) return; const p = this.p; p.segs = r.segs; p.known = r.known; const a = P.mergeScan(p, r.scan); planPages(p); this.changed(true);
      toast(a.frames + a.scenes + a.tiles ? `Added ${a.frames} pictures in ${a.objects} objects, ${a.scenes} backgrounds and ${a.tiles} loose tiles.` : 'Nothing new was in there.');
    } finally { this.busy = null; }
  },
  // Others already went through this game: take over what they found, with the pictures from this ROM.
  async useStarters(list) {
    if ((this.p.objects.some(P.doneFrames) || this.p.scenes.some(x => x.image)) && !confirm('This replaces your current project for this game, including painted art. Continue?')) return;
    await this.e.stop(); this.leave(); this.step = 'explore'; this.busy = 'Replaying the game to collect its pictures from your ROM. This happens once.'; this.draw();
    try {
      let p = null; const segs = [];
      for (const s of list) {
        const r = await fetch(s.url, { cache: 'no-cache' }); if (!r.ok) throw new Error('The starter could not be downloaded. Try again later.'); const j = await r.json(), got = await this.e.call('harvest', { recs: recordings(j), want: wanted(j) }, [], v => this.work(v)), q = openStarter(P.newProject(this.p.rom), j, got), k = knownFrom(j, got, this.rom); segs.push(q.segs);
        if (!p) { p = q; p.known = k; continue; } P.mergeScan(p, { ...q, screens: 1 }); p.known.keys = [...new Set([...p.known.keys, ...k.keys])]; if (k.levels > p.known.levels) Object.assign(p.known, { levels: k.levels, visited: k.visited }); if (!p.known.keep.length) p.known.keep = k.keep; for (let i = 0; i < k.rom.seen.length; i++) { p.known.rom.seen[i] |= k.rom.seen[i]; p.known.rom.log[i] |= k.rom.log[i]; }
      }
      p.segs = joinSegs(segs); if (list.length > 1) planPages(p); this.p = p; this.sel = null; this.step = 'sheets'; this.changed(true); toast(`Ready: ${p.objects.length} objects, ${p.scenes.length} backgrounds and ${p.pages.length} sheets.`);
    } finally { this.busy = null; this.draw(); }
  },
  // The moment in the game where a frame is on the screen, and going there.
  where(f) { const want = f.pieces.map(q => q[0] + q[1] + q[2]); let best = null; (this.p.segs || []).forEach((s, k) => { if (!s.firsts) return; const at = want.map(q => s.firsts.sprites[q]).filter(v => v !== undefined); if (at.length && (!best || at.length > best.n)) best = { k, n: at.length, at: Math.max(...at) }; }); return best; },
  async show(f) { const w = this.where(f); if (!w) return; const r = path(this.p.segs, w.k); toast('Going to that moment...'); await this.e.jump(r, r.start + w.at); this.outline(); },

  explorePanel() {
    if (this.busy) return [h('h2', {}, 'One moment'), h('div', { class: 'meter' }, h('i', { id: 'work-bar', style: 'width:0' })), h('p', { role: 'status' }, this.busy)];
    const p = this.p, f = this.leader, run = !!f?.running, ready = p.objects.length ? [] : (this.starters?.() || []), again = p.known || f?.began; setTimeout(() => this.bars());
    return [ready.length ? h('div', { class: 'ready' }, h('h2', {}, 'Ready to paint'), h('p', {}, `${ready[0].about || 'Someone already went through this game and listed what is in it.'} The pictures come from your own ROM.`), h('button', { class: 'main', onclick: guard(() => this.useStarters(ready)) }, ready.length > 1 ? `Use what ${ready.length} people found` : 'Use this starter')) : null,
      h('h2', {}, run ? 'Exploring the game' : 'Find what\'s in the game'), h('p', {}, run ? 'It tries thousands of moves, goes back whenever it gets stuck, and keeps everything it finds. It stops by itself.' : 'The Studio can explore the game for you. Or just play: everything that comes by is collected.'),
      h('div', { class: 'row' }, run ? h('button', { class: 'main', onclick: guard(() => { f.stop(); }) }, 'Stop exploring') : h('button', { class: ready.length ? '' : 'main', onclick: guard(() => this.explore()) }, again ? 'Explore more' : 'Explore this game for me'), h('button', { id: 'onward', hidden: true, onclick: guard(() => this.go('sheets')) }, 'Go on to Paint')),
      h('canvas', { id: 'look', width: 160, height: 112, hidden: true, 'aria-hidden': 'true' }), h('div', { id: 'found' })];
  },
  bars() {
    const box = this.root.querySelector('#found'); if (!box) return; const f = this.leader; if (!f) { if (this.p.known) this.lead().then(() => this.bars()); return; }
    const s = f.status(), on = this.root.querySelector('#onward'), bar = (n, v, t) => h('div', { class: 'bar' }, h('span', {}, n), h('div', { class: 'meter' }, h('i', { style: `width:${Math.min(100, v * 100)}%` })), h('strong', {}, t)); if (on) on.hidden = !s.found; if (!s.found) return box.replaceChildren(...(s.doing ? [h('p', {}, 'Starting...')] : []));
    box.replaceChildren(bar('Graphics', s.graphics, percent(s.graphics)), ...(s.levels ? [bar('Levels', s.visited / s.levels, `${s.visited} of ${s.levels}`)] : []), ...(s.moves !== null ? [bar('Animations', s.moves, percent(s.moves))] : []),
      h('p', {}, `${s.found.toLocaleString('en')} pictures and pieces${s.screens > 1 ? `, on about ${s.screens.toLocaleString('en')} screens` : ''}. ${s.doing ? DOING[s.doing] : ''}`),
      s.life || s.levels ? h('p', {}, [s.life && 'It found the energy counter, so it carries on where a player would lose.', s.levels && `It found a way into ${s.levels} levels.`].filter(Boolean).join(' ')) : '',
      h('p', { class: 'fine' }, `These are estimates. Graphics: ${s.packs ? 'this game packs its art, so this is the share of the cartridge that was used so far' : 'the share of the art in the cartridge that was on the screen'}. Animations: for the parts that were visited, going by how often something new still turns up.`));
  },
};
