// The first step of the Studio: finding out what is in a game. By taking over the official list, by exploring it in
// rounds that are the same for everybody, or by playing.
import { h, toast, guard, pickFile } from '../dom.js';
import * as P from './project.js';
import { planPages, rebuild } from './pages.js';
import { wanted, recordings, openStarter, mergeKnown, joinSegs, revision } from './starter.js';
import { checkStarter } from '../hd/pack.js';
import { version } from '../library.js';
import { Finder, browserHelper, ROUNDS } from './finder.js';
import { path } from './tree.js';

const DOING = { play: 'Playing and trying things out.', life: 'Looking for the energy counter, so that it can\'t lose.', levels: 'Looking for a way into the other levels.', both: 'Looking for the energy counter and for a way into the other levels.' };
export const percent = v => Math.max(v > 0 ? 1 : 0, Math.floor(v * 100 + 1e-6)) + '%';

export const Exploring = {
  async make(found, helpers) {
    this.wasm ??= await (await fetch(new URL('../core.wasm', import.meta.url))).arrayBuffer(); const f = new Finder({ make: browserHelper, wasm: this.wasm, rom: this.rom, helpers, plan: this.plan /* only set by the tests */, found: found?.known ? { known: found.known, segs: found.segs } : null });
    f.addEventListener('change', () => { if (this.on && this.step === 'explore' && !this.busy) this.bars(); });
    f.addEventListener('picture', e => { const c = this.root.querySelector('#look'); if (!c || !(f.running || f === this.leader)) return; const { w, h, px } = e.detail; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } c.hidden = false; c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0); });
    f.addEventListener('progress', e => this.work(e.detail)); return f;
  },
  // goes along with what is played
  async lead() { return this.leader ??= await this.make(this.p, 1); },
  leave() { this.e.unloop(); this.adding = null; this.leader?.close(); this.leader = null; this.run?.close(); this.run = null; this.sorting = null; this.fetching?.w?.close(); this.fetching = null; this.failed = null; this.measuring = null; this.pacing?.w?.close(); this.pacing = null; this.told = ''; },
  work(v) { this.sorted = v; for (const m of this.root.querySelectorAll('#work-bar, #sort-bar')) m.style.width = v * 100 + '%'; },
  // Whatever is played counts, from the moment the game started.
  collectPlay() { if (this.busy || this.run || this.pending() || !this.e.loaded) return this.reading; return this.reading ??= this.readPlay().finally(() => { this.reading = null; }); },
  async readPlay() { const p = this.p, l = await this.e.call('tape', { anew: !this.leader?.followed }); if (!l.length || this.p !== p) return; p.like = [...p.like || [], ...l.flatMap(q => [...q.pads])].slice(-20000); const f = await this.lead(); if (this.p === p) await f.follow(l); },
  // The list of sheets for this game that everybody uses, when there is one and this project doesn't have it, or has
  // an older version of it.
  official() { const s = this.starters?.()[0]; return s && this.p.set?.rev !== s.rev ? s : null; },
  // The official sheets still have to come in. Until then nothing else is collected, so that every project starts from the
  // same list. Not when that failed, or when this project already goes further.
  pending() { const s = this.official(), { set } = this.p || {}; return s && this.failed !== s.rev && !(set?.kind === 'starter' && set.pages.length > s.sheets) ? s : null; },
  // Gets them by itself, next to everything else.
  async fetchOfficial() {
    const s = this.pending(), p = this.p; if (!s || !this.on || this.fetching || this.busy || this.waiting || this.run) return; const job = this.fetching = {}, here = () => this.fetching === job && this.p === p;
    try {
      if (this.sorting) await this.sorting.catch(() => {}); if (!here()) return; this.tell('Loading the official sheets of this game, with the pictures from your own ROM. You can go on in the meantime.'); this.draw();
      const j = await this.readStarter(s), bad = checkStarter(j); if (bad.length) throw new Error(`${bad[0]}.`); if (!here()) return; const got = await this.harvest(j, job); if (!got || !here()) return;
      await new Promise(y => { const t = () => !here() || (!this.busy && !this.waiting && !this.held && !this.auto?.run && !this.pressed && !this.typing()) ? y() : setTimeout(t, 100); t(); }); if (!here()) return;
      const key = this.sel?.f.key; this.busy = 'Putting the official sheets in place.'; this.draw(); p.bars = got.areas; try { await this.still(() => this.adopt(openStarter(j, got, this.rom))); } finally { this.busy = null; } if (this.p !== p) return;
      for (const o of p.objects) for (const f of o.frames) if (f.key === key) this.sel = { o, f }; if (this.step === 'explore') this.step = 'sheets'; this.changed(true); toast(`The ${p.set.pages.length} official sheets are ready.`);
    } catch (e) { console.error(e); this.failed = s.rev; toast(`The official sheets could not be loaded (${String(e.message || e).replace(/\.$/, '')}). Try again under Explore.`, true); }
    finally { if (this.fetching === job) { this.fetching = null; this.tell(''); this.draw(); this.sortNow(); this.findBars(); } }
  },
  // Finds out by itself which part of the screen the game uses, from what was recorded.
  findBars() {
    const p = this.p; if (!this.on || !p || p.bars || !p.segs?.length || this.measuring || this.fetching || this.pending() || this.busy || this.waiting || this.run) return; const job = this.measuring = (async () => {
      const l = await this.away(w => w.call('borders', { recs: this.recs() })); if (this.p !== p || !l) return; await new Promise(y => { const t = () => this.p !== p || (!this.busy && !this.waiting && !this.held && !this.pressed && !this.typing()) ? y() : setTimeout(t, 100); t(); }); if (this.p === p) { p.bars = l; this.changed(l.length > 0 && p.area === undefined); }
    })().catch(e => console.error(e)).finally(() => { if (this.measuring === job) { this.measuring = null; if (this.step === 'pack') this.changed(); } });
  },
  recs() { return this.p.segs.map(s => ({ from: s.from ?? -1, pads: s.pads, set: s.set || [], begin: s.begin, clock: s.clock })); },
  // Finds out whether the game slows down when a lot goes on, and which speed of the processor helps.
  async findPace() {
    const p = this.p; if (this.pacing) return; if (!p.segs?.length) throw new Error('Explore the game or play it first, so there is something to look at.'); const job = this.pacing = { show: v => { job.at = v; const m = this.root.querySelector('#pace-bar'); if (m) m.style.width = v * 100 + '%'; } }; this.draw();
    try { const r = await this.away(w => w.call('pace', { recs: this.recs() }), job); if (this.p === p && r) { p.pace = r; this.save(); } } finally { if (this.pacing === job) { this.pacing = null; this.draw(); } }
  },
  // a helper for one job
  async away(f, job = {}) {
    this.wasm ??= await (await fetch(new URL('../core.wasm', import.meta.url))).arrayBuffer(); const w = job.w = browserHelper(); w.listen(m => { if (m.progress !== undefined && job.show) typeof job.show === 'function' ? job.show(m.progress) : this.work(m.progress); });
    try { await w.call('open', { wasm: this.wasm, rom: this.rom, region: 0 }); return await f(w); } finally { w.close(); }
  },
  harvest(j, job = {}) { job.show = true; return this.away(w => w.call('harvest', { recs: recordings(j), want: wanted(j) }), job); },
  // Rounds add to the set as long as the set comes from rounds. After that, exploring only gives extra sheets.
  fixed() { const { set } = this.p; return !set || (set.kind === 'rounds' && set.engine === ROUNDS); },
  // mine: go on from what was played, instead of doing the next round
  async explore(mine = !this.fixed()) {
    await this.e.stop(); await this.settle(); const p = this.p, base = mine ? p : p.set, cores = navigator.hardwareConcurrency || 2, run = this.run = await this.make(base, Math.max(1, cores - 1)); this.draw();
    try {
      const ok = await run.round(mine ? p.tries = (p.tries || 0) + 1 : (p.set?.rounds || 0) + 1, { like: mine ? p.like : undefined }); if (!ok || this.run !== run) return; this.busy = 'Sorting out what was found: characters, animations and levels.'; this.draw();
      const r = await run.collect(base?.scenes); if (!r || this.run !== run) return; const count = () => mine ? p.pages?.filter(g => !g.spare).length || 0 : p.set?.pages.length || 0, had = count(), fresh = run.status().fresh; run.close(); this.run = null;
      if (mine) { p.segs = r.segs; p.known = mergeKnown(r.known, p.known); P.mergeScan(p, r.scan); planPages(p, 'extra-'); this.leader?.learn(p.known); } else await this.adopt(Object.assign(P.growSet(p.set, r, planPages), { engine: ROUNDS }));
      const n = count() - had; this.changed(true); toast(n > 0 ? `${n} ${mine ? 'extra' : had ? 'more' : ''} sheets are ready to paint.`.replace('  ', ' ') : fresh > 0 ? 'Only a few small things were new this time.' : 'Nothing new this time. Play a part yourself that it can\'t get to, and explore from there.');
    } finally { if (this.run === run || !this.run) { run.close(); this.run = null; this.busy = null; this.draw(); } }
  },
  // Puts the project on a new or larger set.
  async adopt(set) { const p = this.p, { segs, known } = p; if (p.meta.asBefore) { delete p.meta.asBefore; delete p.meta.part; } await rebuild(p, set); p.segs = joinSegs([set.segs, segs]); p.known = mergeKnown(set.known, known); this.leader?.learn(p.known); this.sel = null; },
  // Sorts out what was played and plans extra sheets for it. This goes on next to everything else: the pages stay open,
  // and nothing is done when nothing new came by.
  gather() {
    if (this.sorting || this.busy || this.run || !this.p || this.pending()) return this.sorting; const job = this.sorting = this.sort().finally(() => { if (this.sorting === job) { this.sorting = null; this.tell(''); } }); return job;
  },
  async sort() {
    const p = this.p, here = () => this.p === p, wait = f => new Promise(y => { const t = () => !here() || f() ? y() : setTimeout(t, 100); t(); }); let a, told = setTimeout(() => { if (here()) this.tell('Going through what you played.'); }, 400);
    try {
      do {
        // first everything that was played, so that it is sorted out in one go
        if (this.reading) await this.reading; await this.collectPlay(); const f = this.leader; if (!here() || !f?.news) return;
        clearTimeout(told); this.tell('Sorting out what came by while you played.'); const r = await f.collect(p.scenes); if (!r) return;
        await wait(() => !this.busy && !this.run && !this.held && !this.auto?.run); if (!here()) return; // not in the middle of something else
        p.segs = joinSegs([p.segs, r.segs]); p.known = mergeKnown(r.known, p.known); a = P.mergeScan(p, r.scan); planPages(p, 'extra-'); this.save(); if (!(a.frames + a.scenes + a.tiles)) continue; this.index();
        toast(`Added from what you played: ${[['frames', 'picture'], ['scenes', 'background'], ['tiles', 'loose tile']].filter(([k]) => a[k]).map(([k, n]) => `${a[k]} ${n}${a[k] === 1 ? '' : 's'}`).join(', ')}.`);
        wait(() => !this.pressed && !/^(text|search|number)$/.test(this.typing())).then(() => { if (here()) this.draw(); });
      } while (!this.e.running);
    } finally { clearTimeout(told); }
  },
  typing() { const a = document.activeElement; return !this.root.contains(a) ? '' : a.tagName === 'TEXTAREA' ? 'text' : a.tagName === 'INPUT' ? a.type : ''; },
  // For work that needs all of it: waits until everything is sorted out.
  async settle() { this.waiting = 'Sorting out what came by while you played.'; this.draw(); try { await this.collectPlay(); await this.gather(); } finally { this.waiting = null; this.draw(); } },
  // the line at the top about work in the background
  note() { return h('div', { id: 'sorting', class: 'fine', role: 'status', hidden: !this.told }, h('span', {}, this.told || ''), h('div', { class: 'meter' }, h('i', { id: 'sort-bar', style: `width:${(this.sorted || 0) * 100}%` }))); },
  tell(text) { if (this.told === text) return; this.told = text; this.sorted = 0; const b = this.root.querySelector('#sorting'); if (b) b.replaceWith(this.note()); },
  async readStarter(s) { if (!s.json) { const r = await fetch(s.url, { cache: 'no-cache' }); if (!r.ok) throw new Error('The list of sheets could not be downloaded. Try again later.'); s.json = await r.json(); } return s.json; },
  async openStarter(file) { let json; try { json = JSON.parse(await file.text()); } catch { throw new Error(`${file.name} is not a starter.`); } await this.useStarter({ json }); },
  // Someone already went through this game: take over the list, with the pictures from this ROM. Painted art stays.
  // s: a starter from the site (url) or from a file (json).
  async useStarter(s) {
    if (this.busy) throw new Error('The Studio is still busy. Try again in a moment.'); const j = await this.readStarter(s), bad = checkStarter(j);
    if (bad.length) throw new Error(/not a starter/.test(bad[0]) ? 'This file is not a starter.' : `This starter can't be used: ${bad[0]}.`); if (!j.roms.some(r => r.sha256 === this.p.rom.sha256)) throw new Error(j.game === this.p.rom.title ? `This starter is for another version of ${j.game}: ${j.roms.map(r => version(r.label)).join(', or ')}.` : `This starter is for ${j.game}, ${j.roms.map(r => version(r.label)).join(', or ')}. Open that game first.`);
    if (this.p.set?.kind === 'starter' && this.p.set.pages.length > j.sheets.length && confirm('This starter is older than the one you have. Keep yours?')) return;
    await this.e.stop(); await this.settle(); this.step = 'explore'; this.busy = 'Replaying the game to collect its pictures from your ROM. This happens once.'; this.draw();
    try {
      const p = this.p, had = p.pages?.filter(g => !g.spare).length, got = await this.harvest(j); this.failed = null; p.bars = got.areas; await this.adopt(openStarter(j, got, this.rom)); this.step = 'sheets'; this.changed(true); const all = p.pages.filter(g => !g.spare).length;
      toast(!had ? `Ready: ${all} sheets to paint.` : `You now have the ${p.set.pages.length} official sheets${all > p.set.pages.length ? ` and ${all - p.set.pages.length} extra ones of your own` : ''}. Your painted art is still in place.`);
    } finally { this.busy = null; this.draw(); }
  },
  // The moment in the game where a frame is on the screen, and going there.
  where(f) { const want = f.pieces.map(q => q[0] + q[1] + q[2]); let best = null; (this.p.segs || []).forEach((s, k) => { if (!s.firsts) return; const at = want.map(q => s.firsts.sprites[q]).filter(v => v !== undefined); if (at.length && (!best || at.length > best.n)) best = { k, n: at.length, at: Math.max(...at) }; }); return best; },
  async show(f) { const w = this.where(f); if (!w) return; const r = path(this.p.segs, w.k); toast('Going to that moment...'); await this.e.jump(r, r.start + w.at, true); this.outline(); },

  explorePanel() {
    if (this.busy || this.waiting) return [h('h2', {}, 'One moment'), h('div', { class: 'meter' }, h('i', { id: 'work-bar', style: 'width:0' })), h('p', { role: 'status' }, this.busy || this.waiting)];
    if (this.fetching) return [h('h2', {}, 'Official sheets'), h('p', {}, 'Someone already went through this game. Everybody who paints it uses the same sheets, and yours are on their way. The Studio replays the game out of sight to take the pictures from your own ROM. This happens once.')];
    const p = this.p, { run } = this, off = run ? null : this.official(), had = p.set?.kind === 'starter', { rounds } = p.set || {}; setTimeout(() => this.bars());
    if (run) return [h('h2', {}, 'Exploring the game'), h('div', { class: 'meter' }, h('i', { id: 'round-bar', style: `width:${run.progress * 100}%` })), h('p', {}, 'It tries thousands of moves, goes back whenever it gets stuck, and keeps everything it finds. A round takes a few minutes and has to finish: that way everybody with this game gets the same sheets.'),
      h('div', { class: 'row' }, h('button', { onclick: () => { if (confirm('Stop this round? What it found so far is not kept. Everything from before stays.')) { this.run?.close(); this.run = null; this.draw(); } } }, 'Stop this round')), h('canvas', { id: 'look', width: 160, height: 112, hidden: true, 'aria-hidden': 'true' }), h('div', { id: 'found' })];
    const play = p.like?.length > 900 || this.leader?.news, own = this.fixed() && p.set && play;
    return [off ? h('div', { class: 'ready' }, h('h2', {}, had ? 'New sheets for this game' : 'Ready to paint'), h('p', {}, had ? 'More of this game was found since. Your sheets stay as they are, and the new ones come after them.' : `${off.about || 'Someone already went through this game and listed what is in it.'} Everybody who paints this game uses the same ${off.sheets} sheets. The pictures come from your own ROM.${p.pages ? ' Your painted art stays.' : ''}`), h('button', { class: 'main', onclick: guard(() => this.useStarter(off)) }, had ? 'Add the new sheets' : `Use the ${off.sheets} official sheets`)) : null,
      h('h2', {}, 'Find what\'s in the game'), h('p', {}, off ? 'Anything else you come across while you play is collected as well, and gets extra sheets.' : had ? 'You have the official sheets. Play or explore to find more: that gets extra sheets.' : 'The Studio can explore the game for you, always in the same way, so everybody with this game gets the same sheets. Whatever you play yourself is collected as well, and gets extra sheets.'),
      h('div', { class: 'row' }, off ? null : h('button', { class: p.set ? '' : 'main', onclick: guard(() => this.explore()) }, !p.set ? 'Explore this game for me' : had ? 'Explore more' : `Explore more, round ${rounds + 1}`), own ? h('button', { onclick: guard(() => this.explore(true)) }, 'Explore from where I played') : null, h('button', { id: 'onward', class: p.set ? 'main' : '', hidden: true, onclick: guard(() => this.go('sheets')) }, 'Go on to Paint')),
      h('canvas', { id: 'look', width: 160, height: 112, hidden: true, 'aria-hidden': 'true' }), h('div', { id: 'found' }),
      h('div', { class: 'row links' }, h('button', { class: 'link', onclick: guard(async () => { const [f] = await pickFile('.json'); if (f) await this.openStarter(f); }) }, 'Open a starter file'), h('a', { href: 'guide.html#explore', target: '_blank', rel: 'noopener' }, 'How exploring works'))];
  },
  bars() {
    const box = this.root.querySelector('#found'); if (!box) return; const f = this.run || this.leader, m = this.root.querySelector('#round-bar'); if (m && this.run) m.style.width = this.run.progress * 100 + '%'; if (!f) { if (this.p.known) this.lead().then(() => this.bars()).catch(e => console.error(e)); return; }
    const s = f.status(), on = this.root.querySelector('#onward'), bar = (n, v, t) => h('div', { class: 'bar' }, h('span', {}, n), h('div', { class: 'meter' }, h('i', { style: `width:${Math.min(100, v * 100)}%` })), h('strong', {}, t)); if (on) on.hidden = !s.found; if (!s.found) return box.replaceChildren(...(s.doing ? [h('p', {}, 'Starting...')] : []));
    box.replaceChildren(bar('Graphics', s.graphics, percent(s.graphics)), ...(s.levels ? [bar('Levels', s.visited / s.levels, `${s.visited} of ${s.levels}`)] : []), ...(s.moves !== null ? [bar('Animations', s.moves, percent(s.moves))] : []),
      h('p', {}, `${s.found.toLocaleString('en')} pictures and pieces${s.screens > 1 ? `, on about ${s.screens.toLocaleString('en')} screens` : ''}. ${s.doing ? DOING[s.doing] : ''}`),
      s.life || s.levels ? h('p', {}, [s.life && 'It found the energy counter, so it carries on where a player would lose.', s.levels && `It found a way into ${s.levels} levels.`].filter(Boolean).join(' ')) : '',
      h('p', { class: 'fine' }, `These are estimates. Graphics: ${s.packs ? 'this game packs its art, so this is the share of the cartridge that was used so far' : 'the share of the art in the cartridge that was on the screen'}.${s.moves === null ? '' : ' Animations: for the parts that were visited, going by how often something new still turns up.'}`));
  },
};
