// Atmosphere in the Studio: what surrounds the game in a stage, with sliders that act on the running game.
import { h, toast } from '../dom.js';
import { PARTS, SPECKS } from '../hd/atmosphere.js';
import { whenTrue } from '../hd/pack.js';

// name, what it is, and its settings: [label, key, from, to, step, how to show it]
const pct = v => Math.round(v * 100) + '%', px = v => v + ' px', sec = v => v.toFixed(1) + ' s', way = v => v < 0.35 ? 'down' : v > 0.65 ? 'up' : 'sideways';
const BLOCKS = [
  ['sky', 'Sky', 'Clouds of gas and stars where the game leaves its background black.', [['Clouds', 'strength', 0, 2, 0.05, pct], ['Stars', 'stars', 0, 1.3, 0.05, pct], ['Drift', 'speed', 0, 5, 0.1, pct]], ['First colour', 'Second colour', 'Where they meet']],
  ['planet', 'Planet', 'Passes by slowly, far behind everything.', [['Size', 'size', 8, 110, 1, px], ['From the left', 'x', 0, 320, 2, px], ['From the top', 'y', -40, 240, 2, px], ['Speed', 'speed', 0, 10, 0.1, pct]], ['Colour', 'Bands']],
  ['fog', 'Fog', 'Between the background and the scenery.', [['Thickness', 'strength', 0.1, 1.4, 0.05, pct], ['In front as well', 'front', 0, 1, 0.05, pct], ['Speed', 'speed', 0, 5, 0.1, pct], ['Goes', 'rise', 0, 1, 0.05, way]], ['Colour']],
  ['beams', 'Beams of light', 'Fall in from above.', [['Brightness', 'strength', 0.1, 2, 0.05, pct], ['From', 'from', -60, 380, 5, px], ['Speed', 'speed', 0, 4, 0.1, pct]], ['Colour']],
  ['specks', 'Specks', 'Small things in the air, behind the sprites.', [['Amount', 'strength', 0.1, 1.6, 0.05, pct], ['Size', 'size', 0.4, 2.5, 0.05, pct], ['Speed', 'speed', 0, 4, 0.1, pct]], ['Colour']],
  ['storm', 'Lightning', 'Far behind the scenery, so that nobody takes it for a shot.', [['Brightness', 'strength', 0.2, 1.6, 0.05, pct], ['About every', 'every', 1, 20, 0.5, sec], ['Lights up the background', 'lit', 0, 3, 0.05, pct]], ['Colour']],
  ['sun', 'Sun', 'Rises behind the planet when there is one, and lights the background around it.', [['Brightness', 'strength', 0.1, 1.6, 0.05, pct], ['From the left, without a planet', 'x', 0, 320, 2, px], ['From the top, without a planet', 'y', -40, 240, 2, px]], ['Colour']],
  ['meteors', 'Meteors', 'Faint, far behind everything.', [['Brightness', 'strength', 0.1, 1.5, 0.05, pct], ['About every', 'every', 0.5, 20, 0.5, sec]], ['Colour']],
  ['lava', 'Light from below', 'Glowing streams under the background. They light it from below.', [['Brightness', 'strength', 0.1, 1.6, 0.05, pct], ['Speed', 'speed', 0, 5, 0.1, pct]], ['Colour', 'Hottest colour']],
  ['sway', 'Swaying', 'The background moves gently, as in water. For plants and threads, not for rock or machines.', [['How far', 'strength', 0.1, 2.5, 0.05, pct], ['Speed', 'speed', 0.1, 3, 0.05, pct]], []],
  ['pulse', 'Pulses of light', 'Waves of light run through the background.', [['Brightness', 'strength', 0.1, 2, 0.05, pct], ['Apart', 'every', 60, 500, 10, px], ['Speed', 'speed', 0, 4, 0.05, pct]], ['Colour']],
  ...[['glow', 'Glow'], ['glow2', 'Second glow']].map(([k, n]) => [k, n, 'Everything in one colour of the game shines by itself. Take the colour from the original, in its brightest shade.', [['Brightness', 'strength', 0.1, 2.5, 0.05, pct], ['Other colours too', 'near', 0.05, 1, 0.01, pct], ['Gets dim and bright', 'beat', 0, 1, 0.05, pct], ['How fast', 'speed', 0.1, 5, 0.1, pct]], ['Which colour', 'Colour of the light']]),
  ['lamps', 'Small lamps', 'On the background, where it is solid. Some of them blink.', [['Brightness', 'strength', 0.1, 1.6, 0.05, pct], ['How many', 'amount', 0.1, 2, 0.05, pct], ['How fast they blink', 'speed', 0, 4, 0.1, pct]], ['Colour', 'Second colour', 'Third colour']],
  ['steam', 'Steam', 'Comes out of the walls now and then.', [['Thickness', 'strength', 0.1, 1.4, 0.05, pct], ['About every', 'every', 0.5, 15, 0.5, sec]], ['Colour']],
  ['wormhole', 'Wormhole', 'A hole to another sky. It bends the stars and the background around it.', [['Strength', 'strength', 0.1, 1.5, 0.05, pct], ['Size', 'size', 8, 90, 1, px], ['From the left', 'x', 0, 320, 2, px], ['From the top', 'y', 0, 240, 2, px], ['Speed', 'speed', 0, 4, 0.1, pct]], ['Sky behind it', 'Its second colour', 'Light around it']],
  ['waves', 'Waves of time', 'Everything slows down and breaks loose, and a ring runs through the picture. Behind it, the background is in another age.', [['Strength', 'strength', 0.1, 1.5, 0.05, pct], ['About every', 'every', 5, 40, 0.5, sec], ['Ships and walls too', 'front', 0, 1.5, 0.05, pct]], ['First other age', 'Second other age']],
  ['echo', 'Echoes', 'Whatever moves leaves ghosts of where it was.', [['Brightness', 'strength', 0.1, 1.5, 0.05, pct], ['Apart', 'length', 2, 15, 1, v => v + ' pictures']], ['Colour']],
  ['light', 'Light from effects', 'Explosions, trails, flames and glows light up what is around them. Best in a darker stage.', [['Darkness', 'dark', 0, 0.85, 0.05, pct], ['Light', 'strength', 0, 2.5, 0.05, pct]], []],
  ['glitter', 'Glitter', 'The brightest spots of the scenery flash up now and then: crystal, metal, ice.', [['Amount', 'strength', 0.1, 1, 0.05, pct]], []],
  ['shadow', 'Shadow', 'The scenery casts a soft shadow on what is behind it.', [['Strength', 'strength', 0.1, 0.9, 0.05, pct]], []],
];
const LOOKS = {
  'Deep space': { sky: {}, planet: {}, shadow: {} },
  Fog: { sky: { colors: ['3c1c10', '5a2a12', 'c07030'], strength: 0.8, stars: 0.6 }, fog: {}, specks: {}, shadow: {} },
  Forest: { sky: { colors: ['0a3a34', '0e2c4a', '3a8a5a'], strength: 1.1, stars: 0.5 }, beams: {}, specks: { kind: 'fireflies', color: '8dff5a' }, shadow: {} },
  Cave: { sky: { colors: ['1c2a66', '301a5a', '4a7ad0'], stars: 0.6 }, light: {}, glitter: {}, shadow: {} },
  Storm: { sky: { colors: ['401a6a', '16406e', '6a5aff'], stars: 0.4, speed: 2 }, fog: { color: '6a5a9a', strength: 0.5, front: 0.3, rise: 0.9 }, specks: { kind: 'embers', color: 'ff8a3a' }, storm: {}, shadow: {} },
};
const SIGNS = [['==', 'is'], ['!=', 'is not'], ['>', 'is over'], ['<', 'is under']];
const rule = (s, value) => ({ ram: s.ram, ...(s.size === 2 ? { size: 2 } : {}), value }), byte = r => parseInt(r.ram, 16) + (r.size ?? 1), same = (a, b) => byte(a) === byte(b) && (a.op ?? '==') === '=='; // the same number, read as one byte or as two

export const Airing = {
  // the ones that hold for this moment of the game come first in the player's list, too
  airNow() { return (this.p.atmosphere || []).find(m => whenTrue(m.when, this.e.ram, true)); },
  tuneAir() { if (this.mine && this.e.stack[0]?.pack === this.mine) this.e.retuneAir(this.p.atmosphere); },
  addAir() {
    const p = this.p, l = this.stages?.() || [], ram = this.e.ram, here = ram && l.find(s => whenTrue(rule(s.way, s.value), ram, true)), first = p.atmosphere?.find(m => m.when), extra = (first?.when || []).filter(w => !l.some(s => same(w, rule(s.way, 0)))); // a rule such as "not in the shop" is good for the other stages too
    const m = { name: here ? here.name : 'Everywhere', ...(here ? { when: [rule(here.way, here.value), ...extra.map(w => ({ ...w }))] } : {}), ...structuredClone(LOOKS['Deep space']) }; (p.atmosphere ??= []).push(m); this.air = m; this.orderAir(); this.changed(true);
  },
  // The player takes the first one that fits, so those with rules go first.
  orderAir() { this.p.atmosphere.sort((a, b) => (b.when?.length || 0) - (a.when?.length || 0)); },
  dropAir(m) { const p = this.p; p.atmosphere = p.atmosphere.filter(x => x !== m); if (!p.atmosphere.length) delete p.atmosphere; this.air = null; this.changed(true); },

  airPanel() {
    const p = this.p, l = p.atmosphere || [], now = this.airNow(); if (!l.includes(this.air)) this.air = now || l[0] || null; const m = this.air;
    return [h('h2', {}, 'Atmosphere'), h('p', {}, 'What surrounds the game in a stage: a living sky, fog, beams of light, lightning. It is drawn by the player between the layers of the game, only in HD, and needs no painted art.'),
      h('div', { class: 'row' }, h('button', { class: l.length ? '' : 'main', id: 'air-add', onclick: () => this.addAir() }, l.length ? 'Add one for another stage' : 'Add an atmosphere')),
      l.length ? null : h('p', { class: 'fine' }, 'Go to the stage first, with Start at under the game. Then it is made for that stage.'),
      l.length > 1 ? h('div', { class: 'row airs' }, l.map(x => h('button', { 'aria-pressed': String(x === m), onclick: () => { this.air = x; this.draw(); } }, x.name + (x === now ? ' (on now)' : '')))) : null,
      m ? this.airEditor(m, now) : null];
  },
  airEditor(m, now) {
    const tune = () => this.tuneAir(), done = () => this.changed(), l = this.stages?.() || [], at = (m.when || []).findIndex(w => l.some(s => same(w, rule(s.way, 0)))), stage = at < 0 ? '' : String(l.findIndex(s => same(m.when[at], rule(s.way, 0)) && s.value === m.when[at].value)), others = (m.when || []).filter((_, i) => i !== at);
    const put = (first, rest) => { const w = [...(first ? [first] : []), ...rest]; if (w.length) m.when = w; else delete m.when; this.orderAir(); this.changed(true); };
    return h('div', { class: 'air' },
      h('div', { class: 'pair' }, h('label', { class: 'field' }, h('span', {}, 'Where'), h('select', { id: 'air-where', onchange: e => { const s = l[e.target.value]; m.name = s ? s.name : 'Everywhere'; put(s && rule(s.way, s.value), others); } }, [h('option', { value: '', selected: stage === '' }, 'Everywhere'), ...l.map((s, i) => h('option', { value: i, selected: stage === String(i) }, `Only in ${s.name}`))])),
        h('label', { class: 'field' }, h('span', {}, 'Name'), h('input', { type: 'text', maxLength: 40, value: m.name || '', onchange: e => { m.name = e.target.value.trim() || 'Atmosphere'; done(); this.draw(); } }))),
      l.length ? null : h('p', { class: 'fine' }, 'The stages of this game are not known yet. Explore it, and you can choose one here.'),
      m === now ? null : h('p', { class: 'fine' }, now ? `You are looking at ${now.name} now. Use Start at under the game to go to the stage of this one.` : 'It is not on at this moment of the game. Use Start at under the game to go to its stage.'),
      h('div', { class: 'row' }, h('span', { class: 'fine' }, 'Start from:'), Object.entries(LOOKS).map(([n, look]) => h('button', { onclick: () => { for (const [k] of BLOCKS) delete m[k]; Object.assign(m, structuredClone(look)); tune(); this.changed(); this.draw(); } }, n))),
      BLOCKS.map(b => this.airBlock(m, b)),
      h('details', { open: this.ruling, ontoggle: e => { this.ruling = e.target.open; } }, h('summary', {}, 'Not on every screen'), h('p', { class: 'fine' }, 'Panels that the game puts in front stay clean by themselves. Is there a strip at the edge that should stay clean too, or a shop or map that shouldn\'t have this atmosphere?'),
        ...['top', 'bottom'].map((n, i) => { const out = h('output', {}, px((m.free || [0, 0])[i])); return h('label', { class: 'slide' }, h('span', {}, `Clean at the ${n}`), h('input', { type: 'range', min: 0, max: 80, value: (m.free || [0, 0])[i], oninput: e => { const f = m.free || [0, 0]; f[i] = +e.target.value; if (f[0] || f[1]) m.free = f; else delete m.free; out.textContent = px(f[i]); tune(); }, onchange: done }), out); }),
        others.map((w, i) => h('div', { class: 'rule' }, h('span', {}, 'Only while'), h('input', { type: 'text', 'aria-label': 'Memory address', value: w.ram, onchange: e => { const v = e.target.value.trim().replace(/^(0x|\$)?(ff)?(?=[0-9a-f]{4}$)/i, ''); if (!/^[0-9a-f]{4}$/i.test(v)) return toast('Use the four digits of an address, such as F600.', true); w.ram = v.toUpperCase(); this.changed(true); } }), h('select', { 'aria-label': 'Condition', onchange: e => { w.op = e.target.value; if (w.op === '==') delete w.op; this.changed(true); } }, SIGNS.map(([v, n]) => h('option', { value: v, selected: (w.op ?? '==') === v }, n))), h('input', { type: 'number', 'aria-label': 'Value', min: 0, max: 65535, value: w.value, onchange: e => { w.value = Math.max(0, Math.min(65535, Math.round(+e.target.value) || 0)); if (w.value > 255) w.size = 2; this.changed(true); } }), h('button', { class: 'link danger', onclick: () => put(at < 0 ? null : m.when[at], others.filter((_, k) => k !== i)) }, 'Remove'))),
        h('div', { class: 'row' }, others.length < 6 ? h('button', { onclick: () => put(at < 0 ? null : m.when[at], [...others, { ram: '0000', value: 0 }]) }, 'Add a rule about the memory') : null, h('p', { class: 'fine' }, 'The Music page helps you to find an address.'))),
      h('div', { class: 'row' }, this.p.atmosphere.length > 1 ? h('button', { onclick: () => { for (const x of this.p.atmosphere) if (x !== m) { for (const [k] of BLOCKS) delete x[k]; for (const [k] of BLOCKS) if (m[k]) x[k] = structuredClone(m[k]); } this.changed(true); toast('All of them look the same now.'); } }, 'Use this look for all of them') : null, h('button', { class: 'link danger', onclick: () => this.dropAir(m) }, 'Remove')));
  },
  airBlock(m, [k, name, about, sliders, paints]) {
    const v = m[k], d = PARTS[k], tune = () => this.tuneAir(), done = () => this.changed(), many = Array.isArray(d.colors), two = k.startsWith('glow'), one = i => two && !i ? 'of' : 'color', color = i => many ? (v.colors || d.colors)[i] : v[one(i)] || d[one(i)];
    return h('div', { class: 'frame effect', 'data-air': k }, h('label', { class: 'whole' }, h('input', { type: 'checkbox', checked: !!v, onchange: e => { if (e.target.checked) m[k] = {}; else delete m[k]; tune(); this.changed(); this.draw(); } }), h('b', {}, name)), h('p', { class: 'fine' }, about), !v ? null : [
      k === 'specks' ? h('label', {}, 'Kind', h('select', { onchange: e => { v.kind = e.target.value; tune(); done(); } }, SPECKS.map(s => h('option', { value: s, selected: (v.kind || d.kind) === s }, s[0].toUpperCase() + s.slice(1))))) : null,
      two ? h('label', {}, 'Where', h('select', { onchange: e => { v.on = e.target.value; tune(); done(); } }, [['scenery', 'On the scenery'], ['background', 'On the background'], ['both', 'On both']].map(([s, n]) => h('option', { value: s, selected: (v.on || d.on) === s }, n)))) : null,
      sliders.map(([n, key, min, max, step, show]) => { const out = h('output', {}, show(v[key] ?? d[key])); return h('label', { class: 'slide' }, h('span', {}, n), h('input', { type: 'range', min, max, step, value: v[key] ?? d[key], oninput: e => { v[key] = +e.target.value; out.textContent = show(v[key]); tune(); }, onchange: done }), out); }),
      paints.length ? h('div', { class: 'paints' }, paints.map((n, i) => h('input', { type: 'color', title: n, 'aria-label': `${name}: ${n}`, value: '#' + color(i), oninput: e => { const c = e.target.value.slice(1).toLowerCase(); if (many) { v.colors = [...(v.colors || d.colors)]; v.colors[i] = c; } else v[one(i)] = c; tune(); }, onchange: done }))) : null]);
  },
};
