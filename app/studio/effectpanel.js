// Effects in the Studio: particles for an object, with sliders that act on the running game.
import { h, toast, guard } from '../dom.js';
import * as P from './project.js';
import { KINDS } from '../hd/effects.js';
import { path } from './tree.js';

const NAMES = { explosion: 'Explosion', trail: 'Trail', flame: 'Flame', glow: 'Glow' };
const PAINTS = { Fire: ['fff6cf', 'ff9126', '6d1d0b'], Blue: ['ffffff', '6fb4ff', '1c3fd0'], Green: ['f4ffd8', '7fe04a', '14571f'], Violet: ['ffeaff', 'd16bff', '4a1791'], White: ['ffffff', 'dfe8f2', '7d8a9c'] };
const WAYS = { '': 'Away from the flight', 0: 'Up', 45: 'Up and right', 90: 'Right', 135: 'Down and right', 180: 'Down', 225: 'Down and left', 270: 'Left', 315: 'Up and left' };
const START = { explosion: { size: 1.2, hide: true }, trail: { size: 0.8 }, flame: {}, glow: { size: 1.5, strength: 0.7 } };

// A painted or original flame is brightest where it comes out. That tells which way it goes, and where it starts.
export function aim(f) {
  const [W, H] = f.size, all = { angle: 180, x: 0, y: 0 }; if (!f.px) return all; const d = P.original(f).getContext('2d').getImageData(0, 0, W, H).data; let n = 0, x = 0, y = 0, m = 0, hx = 0, hy = 0;
  for (let i = 0; i < W * H; i++) { if (!d[i * 4 + 3]) continue; const px = i % W + 0.5, py = Math.floor(i / W) + 0.5, v = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) ** 3; n++; x += px; y += py; m += v; hx += px * v; hy += py * v; }
  if (!n || !m) return all; const dx = x / n - hx / m, dy = y / n - hy / m, l = Math.hypot(dx, dy); if (l < Math.max(W, H) * 0.04) return all;
  const half = v => Math.round(v * 2) / 2, r = Math.sqrt(n / Math.PI) * 0.8; return { angle: (Math.round(Math.atan2(dx, -dy) * 36 / Math.PI) * 5 + 360) % 360, x: half(-dx / l * r), y: half(-dy / l * r) };
}

export const Effecting = {
  effectsOn(o) { return (this.p.effects || []).filter(f => o.frames.some(q => f.keys.includes(q.key))); },
  // Shows a change of the settings at once. Which objects take part is another matter: that goes through changed(true).
  tune() { if (this.mine && this.e.stack[0]?.pack === this.mine) this.e.retune(P.effectList(this.p)); },
  // the frames that don't have this kind of effect yet
  without(o, effect) { return o.frames.filter(q => !this.effectsOn(o).some(f => f.effect === effect && f.keys.includes(q.key))); },
  addEffect(o, effect) {
    const f = { effect, ...START[effect], keys: this.without(o, effect).map(q => q.key) }; if (effect === 'trail' && o.frames.every(q => Math.max(...q.size) <= 16)) f.rough = 0; /* small things look best with a smooth one */ if (effect === 'flame') { const most = Math.max(...o.frames.flatMap(q => q.size)), q = [...o.frames].sort((a, b) => (b.px?.filter(v => v).length || 0) - (a.px?.filter(v => v).length || 0))[0]; Object.assign(f, { long: most * 2, wide: Math.max(2, Math.round(most * 0.8)), rough: KINDS.flame.rough, bend: KINDS.flame.bend, hide: true }, aim(q)); }
    (this.p.effects ??= []).push(f); this.hd?.(); this.changed(true);
    if (this.moment(f, o)) guard(() => this.loop(f, o))();
  },
  dropEffect(f) { if (this.looped === f) this.e.unloop(); this.p.effects = this.p.effects.filter(x => x !== f); this.adding = null; this.changed(true); },
  // Puts an object in an effect, or takes it out.
  toggleIn(f, o, frames = o.frames) {
    const k = frames.map(q => q.key), on = k.some(x => f.keys.includes(x)), rest = f.keys.filter(x => !k.includes(x)); if (on && !rest.length) return toast('An effect needs at least one picture. Use Remove to take the effect away.'); f.keys = on ? rest : [...rest, ...k]; this.changed(true);
  },

  /* a moment of the game, over and over ------------------------------------------- */
  // The first time that one of the pictures is seen, of this object if possible.
  moment(f, o) {
    const at = list => { let best = null; for (const q of list) { const w = this.where(q); if (!w) continue; let t = w.at; for (let i = this.p.segs[w.k].from ?? -1; i >= 0; i = this.p.segs[i].from ?? -1) t += this.p.segs[i].pads.length / 2; if (!best || t < best.t) best = { k: w.k, t }; } return best; };
    const mine = q => f.keys.includes(q.key); return at(o.frames.filter(mine)) || at(this.p.objects.flatMap(x => x.frames.filter(mine)));
  },
  async loop(f, o) {
    const m = this.moment(f, o); if (!m) return; const bang = f.effect === 'explosion'; toast('Going to that moment...'); this.hd?.(); clearTimeout(this.artTimer); await this.refresh();
    const there = await this.e.loop(path(this.p.segs, m.k), Math.max(0, m.t - (bang ? 25 : 2)), m.t + (bang ? Math.max(90, (f.time || KINDS.explosion.time) + 45) : 150), !bang); if (there) { this.looped = f; this.draw(); }
  },

  // Games often draw one thing as several objects: a flame starts as a spark. While a moment repeats, this looks for
  // objects that turn into the ones with the effect, or the other way round, at the same place.
  watch() {
    const f = this.looped, at = this.e.c.frame; if (!f) return; if (this.links?.f !== f) this.links = { f, n: new Map(), told: 0 }; const L = this.links, was = L.list, near = (a, b) => Math.abs(a.x - b.x) < 16 && Math.abs(a.y - b.y) < 20;
    const now = L.list = this.found().map(o => ({ id: o.F.obj.id, on: f.keys.includes(o.F.frame.key), x: o.x + o.F.frame.size[0] / 2, y: o.y + o.F.frame.size[1] / 2 })), old = L.at; L.at = at; if (!was || at <= old || at > old + 4) return;
    const turn = (a, b, on) => { for (const q of b) if (q.on === on && !a.some(r => r.on === on && near(r, q))) { const r = a.find(r => r.on !== on && near(r, q) && !b.some(z => z.id === r.id && near(z, r))); if (r) { const id = on ? r.id : q.id; L.n.set(id, (L.n.get(id) || 0) + 1); } } };
    if (f.effect !== 'explosion') turn(was, now, true); /* what comes before a bang is what blew up */ turn(was, now, false);
    const l = this.linked(f).length; if (l !== L.told) { L.told = l; if (document.activeElement?.type !== 'range') this.draw(); }
  },
  linked(f) { return this.links?.f !== f ? [] : this.p.objects.filter(o => this.links.n.get(o.id) > 2 && !o.frames.some(q => f.keys.includes(q.key))); },

  /* drawing ------------------------------------------------------------------------ */
  effectPart(o) {
    const list = this.effectsOn(o), can = list.some(f => this.moment(f, o));
    return [h('h3', {}, 'Effects'), list.length ? null : h('p', { class: 'fine' }, 'Particles that go with this object, drawn by the player. They need no painted art.'),
      list.map(f => this.effectBlock(o, f)),
      h('div', { class: 'row' }, Object.keys(NAMES).map(k => [k, this.without(o, k).length]).filter(([, n]) => n).map(([k, n]) => h('button', { onclick: () => this.addEffect(o, k) }, n === o.frames.length ? `Add ${k === 'explosion' ? 'an' : 'a'} ${k}` : `Add another ${k} for the other ${n === 1 ? 'frame' : n + ' frames'}`))),
      !list.length ? null : can ? null : h('p', { class: 'fine' }, 'There is no recording with this object yet, so its moment can\'t be repeated here. Play until it comes by, or explore the game.')];
  },
  // The direction of a flame, on the picture itself: drag the arrow, or use the slider.
  dial(o, f, slide) {
    const q = o.frames.find(q => f.keys.includes(q.key)) || o.frames[0], arrow = h('i', { style: `transform:rotate(${f.angle ?? 180}deg)` }), row = slide('Direction', 'angle', 0, 355, 5, 180, v => v + '°'), bar = row.querySelector('input');
    const turn = v => { bar.value = v; bar.dispatchEvent(new Event('input')); }, at = e => { const b = dial.getBoundingClientRect(), v = Math.atan2(e.clientX - b.x - b.width / 2, b.y + b.height / 2 - e.clientY) * 180 / Math.PI; turn((Math.round(v / 5) * 5 + 360) % 360); };
    const dial = h('div', { class: 'dial', title: 'Drag to turn', onpointerdown: e => { e.preventDefault(); dial.setPointerCapture(e.pointerId); at(e); }, onpointermove: e => { if (dial.hasPointerCapture(e.pointerId)) at(e); }, onpointerup: () => this.changed() }, this.thumb(q), arrow); bar.addEventListener('input', () => { arrow.style.transform = `rotate(${bar.value}deg)`; });
    return [h('div', { class: 'aim' }, dial, h('p', { class: 'fine' }, 'Point the arrow the way the flame goes on this picture. When the game mirrors the picture, the flame is mirrored too, so once is enough. Bend is how much it leans when the object moves.')), row];
  },
  effectBlock(o, f) {
    const p = this.p, d = KINDS[f.effect], on = o.frames.filter(q => f.keys.includes(q.key)).length, hz = this.e.hz || 60, sec = v => (v / hz).toFixed(1) + ' s', colors = f.colors || d.colors, others = p.objects.filter(x => x !== o && x.frames.some(q => f.keys.includes(q.key))), looping = this.e.reel && this.looped === f;
    const slide = (name, k, min, max, step, was, show) => { const out = h('output', {}, show(f[k] ?? was)); return h('label', { class: 'slide' }, h('span', {}, name), h('input', { type: 'range', min, max, step, value: f[k] ?? was, oninput: e => { f[k] = +e.target.value; out.textContent = show(f[k]); this.tune(); }, onchange: () => this.changed() }), out); };
    const far = Math.min(128, Math.max(8, ...o.frames.map(q => Math.max(...q.size)))), px = v => v ? `${v > 0 ? '+' : ''}${v} px` : 'middle';
    const dots = v => v + ' px', pct = v => Math.round(v * 100) + '%', box = (name, on, set) => h('label', {}, h('input', { type: 'checkbox', checked: on, onchange: e => { set(e.target.checked); this.tune(); this.changed(); } }), name);
    const paint = c => { f.colors = c; this.tune(); };
    return h('div', { class: 'frame effect' }, h('div', { class: 'top' }, h('h4', {}, NAMES[f.effect]), looping ? h('button', { onclick: () => this.e.unloop() }, 'Stop repeating') : this.moment(f, o) ? h('button', { onclick: guard(() => this.loop(f, o)) }, 'Repeat this moment') : null),
      f.effect === 'flame' ? [this.dial(o, f, slide), slide(f.fill ? 'Extra length' : 'Length', 'long', f.fill ? 1 : 2, Math.max(64, far * 4), 1, far * 2, dots), slide('Width', 'wide', 1, Math.max(32, far * 2), 0.5, far, dots), slide('Flicker', 'rough', 0, 1, 0.05, d.rough, pct), slide('Bend', 'bend', 0, 1, 0.05, d.bend, pct)] : slide('Size', 'size', 0.2, 3, 0.05, 1, pct),
      f.effect === 'glow' ? [slide('Brightness', 'strength', 0.1, 1.6, 0.05, 0.7, pct), slide('Pulse', 'time', 4, 120, 2, d.time, sec)] : f.effect === 'flame' ? null : slide(f.effect === 'trail' ? 'Length' : 'Lasts', 'time', f.effect === 'trail' ? 6 : 12, f.effect === 'trail' ? 80 : 150, 1, d.time, sec),
      f.effect === 'trail' ? [slide('Roughness', 'rough', 0, 1, 0.05, 1, pct), slide('Shape', 'square', 0, 1, 0.05, 0, v => v ? pct(v) + ' square' : 'drop')] : null,
      h('div', { class: 'paints' }, Object.entries(PAINTS).map(([n, c]) => h('button', { title: n, 'aria-label': `${n} colours`, 'aria-pressed': String(c.join() === colors.join()), style: `background:linear-gradient(90deg,${c.map((x, i) => `#${x} ${i * 33.4}% ${(i + 1) * 33.4}%`).join()})`, onclick: () => { paint(c); this.changed(); } })),
        ['Hot', 'Middle', 'Cool'].map((n, i) => h('input', { type: 'color', title: `${n} colour`, 'aria-label': `${n} colour`, value: '#' + colors[i], oninput: e => { const c = [...(f.colors || d.colors)]; c[i] = e.target.value.slice(1).toLowerCase(); paint(c); }, onchange: () => this.changed() }))),
      f.effect === 'trail' ? h('label', {}, 'Direction', h('select', { onchange: e => { if (e.target.value === '') delete f.angle; else f.angle = +e.target.value; this.tune(); this.changed(); } }, (f.angle === undefined || f.angle in WAYS ? [] : [[f.angle, `${f.angle} degrees`]]).concat(Object.entries(WAYS).sort((a, b) => (a[0] !== '') - (b[0] !== ''))).map(([v, n]) => h('option', { value: v, selected: String(f.angle ?? '') === String(v) }, n)))) : null,
      slide('Sideways', 'x', -far, far, 0.5, 0, px), slide('Up or down', 'y', -far, far, 0.5, 0, px),
      f.effect === 'explosion' ? h('label', {}, 'Starts when the object', h('select', { onchange: e => { f.on = e.target.value; if (f.on === 'gone') delete f.hide; this.changed(true); } }, [['appear', 'appears'], ['gone', 'disappears']].map(([v, n]) => h('option', { value: v, selected: (f.on || 'appear') === v }, n)))) : null,
      h('div', { class: 'chips' }, f.effect === 'trail' ? [box('Smoke', f.smoke !== false, v => { if (v) delete f.smoke; else f.smoke = false; }), box('Flies with the stage', !!f.stage, v => { if (v) f.stage = true; else delete f.stage; })] : null, box('Hide the object itself', !!f.hide, v => { if (v) f.hide = true; else delete f.hide; })),
      o.frames.length > 1 ? h('details', { open: this.unfolded === f, ontoggle: e => { if (e.target.open) this.unfolded = f; else if (this.unfolded === f) this.unfolded = null; } }, h('summary', {}, on === o.frames.length ? `On all ${on} frames` : `On ${on} of ${o.frames.length} frames`), h('div', { class: 'picks' }, o.frames.map((q, i) => h('button', { 'aria-pressed': String(f.keys.includes(q.key)), 'aria-label': `Frame ${i + 1}`, onclick: () => this.toggleIn(f, o, [q]) }, this.thumb(q)))), h('p', { class: 'fine' }, 'Different things? You can split this object up at the top of this page.')) : null,
      this.linked(f).slice(0, 3).map(x => h('div', { class: 'row link-up' }, this.thumb(x.frames[0]), h('span', {}, `${x.name} seems to belong to this.`), h('button', { onclick: () => this.toggleIn(f, x) }, 'Include it'))),
      h('div', { class: 'row' }, others.length ? h('span', { class: 'fine' }, `Also on ${others.slice(0, 3).map(x => x.name).join(', ')}${others.length > 3 ? ` and ${others.length - 3} more` : ''}.`) : null, h('button', { onclick: () => { this.adding = f; this.draw(); this.root.scrollIntoView({ block: 'nearest' }); } }, 'Use it on other objects too'), h('button', { class: 'link danger', onclick: () => this.dropEffect(f) }, 'Remove')));
  },
  // Choosing objects for an effect: on the paused screen, or from the list.
  addingPart(f) {
    return [h('h2', {}, `Objects with this ${f.effect}`), h('p', {}, f.effect === 'explosion' ? 'Choose everything that belongs to the same bang, such as a flash that turns into a fireball. Together they give one explosion.' : `Choose what else gets this ${f.effect}, with the same settings.`),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => { this.adding = null; this.draw(); } }, 'Done')),
      h('ul', { class: 'shelf' }, this.p.objects.map(o => h('li', {}, h('button', { 'aria-pressed': String(o.frames.some(q => f.keys.includes(q.key))), onclick: () => this.toggleIn(f, o) }, this.thumb(o.frames[0]), h('span', {}, o.name)))))];
  },
  effectsPanel() {
    const p = this.p, list = (p.effects || []).map(f => ({ f, on: p.objects.filter(o => o.frames.some(q => f.keys.includes(q.key))) })).filter(x => x.on.length);
    return [h('h2', {}, 'Effects'), h('p', {}, 'Explosions, trails, flames and glows, made of particles. They work without any painted art, so they are a quick way to give a game new life.'),
      h('p', {}, 'Open an object, such as a missile or a blast, and add an effect there. Or pause the game and click it.'), h('button', { class: list.length ? '' : 'main', onclick: () => { this.sel = null; this.step = 'objects'; this.draw(); } }, 'Choose an object'),
      list.length ? h('ul', { class: 'shelf' }, list.map(({ f, on }) => { const o = on[0], q = o.frames.find(q => f.keys.includes(q.key)); return h('li', {}, h('button', { onclick: () => { this.sel = { o, f: q }; this.step = 'objects'; this.draw(); this.outline(); } }, this.thumb(q), h('span', {}, `${o.name}${on.length > 1 ? ` and ${on.length - 1} more` : ''}: ${f.effect}`))); })) : null];
  },
};
