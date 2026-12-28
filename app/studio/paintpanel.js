// The second step of the Studio: sheets to paint, the most useful ones first.
import { h, toast, guard, download, pickFile } from '../dom.js';
import * as P from './project.js';
import { planPages, drawPage, prompt, pageKit, importPage, firstPages, KINDS } from './pages.js';
import { paint, MODELS } from './painter.js';
import { percent } from './explorepanel.js';
import { zipSync } from '../../vendor/fflate.js';

const saved = () => { try { return localStorage.painter || ''; } catch { return ''; } };
export const Painting = {
  sheetsPanel() {
    const p = this.p; if (!p.objects.length && !p.scenes.length) return [h('h2', {}, 'Paint'), h('p', {}, 'Explore the game first. Then everything in it is here on square sheets, ready for an image generator or for your own brush.'), h('button', { class: 'main', onclick: () => { this.step = 'explore'; this.draw(); } }, 'Go to Explore')];
    if (!p.pages) { planPages(p); this.changed(); }
    this.eye?.disconnect(); this.eye = new IntersectionObserver(l => l.forEach(x => { if (!x.isIntersecting) return; this.eye.unobserve(x.target); const pg = p.pages.find(g => g.name === x.target.dataset.sheet), t = drawPage(p, pg, 360); t.style.cssText = 'width:100%;height:auto;display:block'; x.target.replaceChildren(t); }), { rootMargin: '200px' });
    const { pages, done } = firstPages(p), left = pages.filter(g => !g.done), all = p.pages.reduce((n, g) => n + (g.weight || 0), 0) || 1, some = left.length > 0 && left.length < p.pages.length, then = Math.min(1, done + left.reduce((n, g) => n + (g.weight || 0), 0) / all);
    const open = guard(async pg => { const f = await pickFile('image/*,.zip', !pg); if (!f.length) return; if (!pg) return this.take(f); const n = await this.still(() => importPage(p, pg, f[0])); toast(n ? `Added ${n} painted pictures.` : 'This looks the same as the original, so nothing was changed.'); this.changed(true); });
    const save = (list, name) => guard(async () => { toast(`Preparing ${list.length} sheets. This can take a minute.`); const z = {}, f = await this.still(() => pageKit(p, list)); for (const n in f) z[n] = [f[n], { level: 0 }]; download(P.slug(p.rom.title) + name, zipSync(z)); this.changed(); });
    const card = pg => { const v = h('div', { class: 'sheet', 'data-sheet': pg.name }); this.eye.observe(v); return h('li', {}, v, h('strong', {}, pg.name + (pg.done ? ', painted' : '')), h('div', { class: 'row' }, h('button', { onclick: guard(async () => { download(pg.name + '.png', await P.toBlob(drawPage(p, pg))); pg.saved = true; this.changed(); }) }, 'Save'), h('button', { onclick: guard(async () => { await navigator.clipboard.writeText(prompt(p, pg)); toast('Copied. Paste it next to the sheet.'); }) }, 'Copy text'), h('button', { onclick: () => open(pg) }, 'Open painted'))); };
    return [h('h2', {}, 'Paint'), h('div', { class: 'meter' }, h('i', { style: `width:${done * 100}%` })), h('p', {}, `${percent(done)} of what players see is painted.${left.length ? ` ${left.length === 1 ? 'This sheet makes' : `These ${left.length} sheets make`} the biggest difference: with ${left.length === 1 ? 'it' : 'them'} you get to about ${percent(then)}.` : ''}`),
      h('ol', { class: 'how' }, h('li', {}, 'Save the sheets and give them to an image generator such as Nano Banana, each with its text.'), h('li', {}, 'Drop the results anywhere on this page. File names don\'t matter: every sheet is recognised and put in its place.')), h('p', {}, h('a', { href: 'guide.html#paint', target: '_blank', rel: 'noopener' }, 'Tips for good results')),
      h('div', { class: 'row' }, some ? h('button', { class: 'main', onclick: save(left, '-first-sheets.zip') }, `Save ${left.length === 1 ? 'this sheet' : `these ${left.length} sheets`}`) : null, h('button', { class: some ? '' : 'main', onclick: save(p.pages, '-ai-sheets.zip') }, `Save all ${p.pages.length}`), h('button', { onclick: () => open() }, 'Open painted sheets')), this.robot(left),
      left.length ? h('ul', { class: 'sheets' }, left.map(card)) : null,
      Object.entries(KINDS).map(([k, name]) => { const l = p.pages.filter(g => g.kind === k && !left.includes(g)), n = l.filter(g => g.done).length; return l.length ? h('details', {}, h('summary', {}, `${left.length ? 'More ' + name.toLowerCase() : name}, ${l.length} ${l.length === 1 ? 'sheet' : 'sheets'}${n ? `, ${n} painted` : ''}`), h('ul', { class: 'sheets' }, l.map(card))) : null; })];
  },
  // Painting with the person's own key: sheet by sheet, each one matching the style of the first.
  robot(first) {
    const p = this.p, s = this.auto ??= { key: saved(), model: Object.keys(MODELS)[0], all: false }, todo = () => (s.all ? [...first, ...p.pages.filter(g => !first.includes(g))] : first).filter(g => !g.done), n = todo().length;
    if (s.run) return h('div', { class: 'frame' }, h('h3', {}, 'Painting'), h('p', { id: 'auto-text', role: 'status' }, s.text), h('button', { onclick: () => s.run.abort() }, 'Stop'));
    const run = guard(async most => {
      const list = todo().slice(0, most), { price } = MODELS[s.model]; if (!list.length) return; if (most > 1 && !confirm(`Paint ${list.length} sheets with your own key? That costs you about $${(list.length * price).toFixed(2)} at Google.`)) return; s.run = new AbortController(); let ok = 0;
      try { for (const [k, pg] of list.entries()) { if (s.run.signal.aborted) break; s.text = `Sheet ${k + 1} of ${list.length}: ${pg.name}`; this.draw(); try { const b = await paint({ key: s.key, model: s.model, text: prompt(p, pg), sheet: await P.toBlob(drawPage(p, pg)), style: p.style, signal: s.run.signal }); await this.still(() => importPage(p, pg, b)); p.style ??= b; ok++; this.changed(true); } catch (e) { if (s.run.signal.aborted) break; if (e.stop) throw e; toast(`${pg.name}: ${e.message}`, true); } } }
      finally { s.run = null; this.draw(); if (ok) toast(ok === 1 ? 'One sheet painted. Look at it in the game.' : `${ok} sheets painted. Look at them in the game.`); }
    });
    return h('details', { open: !!s.key }, h('summary', {}, 'Paint automatically with your own Google AI key'), h('div', { class: 'auto' }, h('p', { class: 'fine' }, 'The Studio sends the sheets to Google one by one and puts the results in place. Google charges you for that. The key is kept in this browser and is only ever sent to Google.'),
      h('div', { class: 'pair' }, h('label', { class: 'field' }, h('span', {}, 'Your key'), h('input', { type: 'password', autocomplete: 'off', value: s.key, onchange: e => { s.key = e.target.value.trim(); try { if (s.key) localStorage.painter = s.key; else localStorage.removeItem('painter'); } catch { } this.draw(); } })), h('label', { class: 'field' }, h('span', {}, 'Generator'), h('select', { onchange: e => { s.model = e.target.value; this.draw(); } }, Object.entries(MODELS).map(([k, m]) => h('option', { value: k, selected: s.model === k }, `${m.name}, about $${m.price.toFixed(2)} a sheet`))))),
      h('label', { class: 'chips' }, h('span', {}, h('input', { type: 'checkbox', checked: s.all, onchange: e => { s.all = e.target.checked; this.draw(); } }), ' All sheets, not only the most useful ones')),
      h('div', { class: 'row' }, h('button', { disabled: !s.key || !n, onclick: () => run(1) }, 'Try one sheet'), h('button', { disabled: !s.key || !n, onclick: () => run(1e9) }, `Paint ${n} sheets`), p.style ? h('button', { class: 'link', onclick: () => { p.style = null; this.changed(); } }, 'Forget the style') : null)));
  },
};
