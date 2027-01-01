import { Engine } from './engine.js';
import { CONFIG } from './config.js';
import { loadIndex, forRom, forTitle, catalogue, version } from './library.js';
import { normaliseRom, romInfo, openRomFile, openPackZip, openPackUrl, sha256, stageRec, stagesFrom, readAddon, hdOnly, openCodes, buildRom } from './hd/pack.js';
import { Studio } from './studio/ui.js';
import * as db from './store.js';
import { findReadme, readme } from './readme.js';
import { h, $, toast, guard, pickFile, download } from './dom.js';

const S = { rom: null, options: [], stack: [], view: 'welcome', index: { games: [], starters: [], cheats: [], reached: [] }, on: new Map() };
const engine = new Engine($('#classic'), $('#hd'));
const phone = matchMedia('(pointer: coarse)').matches; // touch only: playing, without the Studio
let booted; const boot = () => booted ??= engine.init();
const studio = new Studio(engine, { root: $('#side-studio'), refresh: () => usePacks(S.stack, { quiet: true, remember: false }), hd: () => S.mode === 'classic' && setMode('hd'), playing: () => (S.stack.length ? S.stack : S.due || []).find(o => o.exact) });
studio.starters = () => S.rom ? S.index.starters.filter(s => s.roms.some(r => r.sha256 === S.rom.sha)) : [];
studio.renew = async () => { const i = await loadIndex(); if (!i.reached.length) return false; S.index = i; return true; }; // the newest list
studio.cheats = () => cheats(); studio.stages = () => stages();
const library = loadIndex().then(i => { S.index = i; S.listed = true; listGames(); route(); if (S.view === 'studio') { studio.fetchOfficial(); studio.draw(); } return i; });
$('#code').href = CONFIG.codeUrl; $('#packs').href = CONFIG.packsUrl;

/* the games there is something for ------------------------------------------- */
const DEMO = 'c44c1d349ac7835b9a410ef3f58e9800897726c72be646208cf62dc9c8e0b975'; // a free game that comes with the site
const isDemo = g => g.roms.some(r => r.sha256 === DEMO), versions = g => [...new Set(g.roms.map(r => version(r.label)))];
const need = g => h('p', { class: 'need' }, h('strong', {}, 'You need: '), isDemo(g) ? 'nothing. This free game comes with the site.' : versions(g).join(', or '));
const find = g => h('a', { href: 'https://www.google.com/search?q=' + encodeURIComponent(`${g.title} Mega Drive cartridge ${/^(Europe|USA|Japan)/.exec(versions(g)[0])?.[0] || ''}`.trim()), target: '_blank', rel: 'noopener' }, 'Find the cartridge');
// pack: the remaster to start with. Without it, the best one is chosen
const start = (g, p, pack) => { const want = f => guard(async () => { S.want = { ...g, pack }; try { await f(); } finally { S.want = null; } }); return isDemo(g) ? h('button', { class: 'main', onclick: want(demo) }, 'Play it here') : h('button', { class: p ? 'main' : '', onclick: want(async () => openFiles(await pickFile('.bin,.md,.gen,.smd,.zip'))) }, 'Open my copy'); };
// the picture that comes with a remaster. The title below it leads to the same page
const picture = p => h('img', { src: new URL(p.preview, p.base).href, alt: '', width: 960, height: 600, loading: 'lazy' });
const shot = p => p?.preview ? h('a', { class: 'shot', href: link(p), tabindex: -1, 'aria-hidden': 'true' }, picture(p)) : h('div', { class: 'shot' }, p ? 'No picture yet' : 'No remaster yet');
function listGames() {
  const all = catalogue(S.index).filter(g => !phone || g.packs.length), search = $('#games-search'), box = search.querySelector('input'); search.hidden = all.length < 9;
  const draw = () => { const q = box.value.trim().toLowerCase(), l = all.filter(g => g.title.toLowerCase().includes(q)); $('#games-list').replaceChildren(...(l.length ? l.map(card) : [h('li', { class: 'fine' }, all.length ? 'Nobody has made a remaster of that game yet.' : 'The list can\'t be reached right now.')])); };
  const card = g => {
    const p = g.packs[0], demo = isDemo(g);
    return h('li', { class: p ? 'hd' : '' }, shot(p), h('h3', {}, p ? h('a', { href: link(p) }, g.title) : g.title), h('p', { class: 'state' }, p ? (g.packs.length > 1 ? [`${g.packs.length} remasters: `, g.packs.map((q, i) => [i ? ', ' : '', h('a', { href: link(q) }, q.name)])] : `${p.name} by ${p.author}, ${p.coverage || 0}% finished`) : 'Ready to paint: be the first to remaster it'), h('p', {}, p?.about || g.starters[0]?.about || '', p?.addon ? ` With ${p.addon}.` : ''),
      need(g), h('div', { class: 'row' }, start(g, p), p ? h('a', { class: 'button', href: link(p), 'aria-label': `Read more about ${p.name} for ${g.title}` }, 'Read more') : null,
        demo ? null : g.home ? h('a', { href: g.home, target: '_blank', rel: 'noopener' }, 'Get it from its maker') : find(g)));
  };
  box.oninput = draw; draw();
}

/* the page of one remaster, with its README ------------------------------------ */
// #remaster/game/name, from its folder in the list. Can be shared, and the back button works.
const HASH = '#remaster/', link = p => HASH + p.path.replace(/^packs\/|\/$/g, ''), TITLE = document.title;
function route() {
  const at = location.hash; if (at.startsWith(HASH)) { if (S.view !== 'about' || S.at !== at) { S.at = at; engine.stop(); view('about'); } return about(at); }
  if (S.view !== 'about') return; if (history.state?.play && S.rom) { view(S.bench); engine.play(); } else view('welcome');
}
async function about(at) {
  const box = $('#about'), all = catalogue(S.index), g = all.find(g => g.packs.some(p => link(p) === at)), p = g?.packs.find(p => link(p) === at), back = h('a', { class: 'back', href: './', onclick: e => { e.preventDefault(); history.pushState(null, '', location.pathname + location.search); route(); scrollTo(0, 0); } }, 'All games');
  if (!p) return box.replaceChildren(h('div', { class: 'top' }, back, h('p', { role: 'status' }, !S.listed ? 'Loading...' : all.length ? 'This remaster is not in the list, or not any more.' : 'The list can\'t be reached right now.')));
  if (box.dataset.id === at + p.version) return; box.dataset.id = at + p.version; document.title = `${p.name}: Remasters`;
  const v = p.votes || { up: 0, down: 0 }, n = v.up + v.down, facts = [`by ${p.author}`, `version ${p.version}`, `${p.coverage || 0}% finished`, n ? `liked by ${v.up} of ${n}` : null, p.licence].filter(Boolean), more = g.packs.filter(q => q !== p);
  const body = h('div', { class: 'readme' }, h('p', { role: 'status' }, 'Loading the description...')), mine = () => S.rom && p.roms.some(r => r.sha256 === S.rom.sha), go = () => h('div', { class: 'row' }, mine() ? h('button', { class: 'main', onclick: resume }, 'Back to the game') : start({ ...g, roms: p.roms }, p, p.id), isDemo(g) ? null : g.home ? h('a', { href: g.home, target: '_blank', rel: 'noopener' }, 'Get it from its maker') : find(g), p.discussion ? h('a', { href: p.discussion, target: '_blank', rel: 'noopener' }, 'Rate on GitHub') : null);
  const cart = p.cartridge ? h('div', { class: 'cart' }, h('p', {}, h('b', {}, 'For a real console'), ` This makes a ROM with ${p.addon} in it, for flash cartridges and other emulators. It has the original graphics. It is made on this device from your own ROM, and nothing is uploaded.`), h('button', { class: 'second', onclick: makeRom(p) }, 'Download extended ROM')) : null;
  box.replaceChildren(h('div', { class: 'top' }, back, h('div', { class: 'what' }, h('p', { class: 'title' }, p.name), h('p', {}, `For ${g.title}, ` + facts.join(', ')), need({ ...g, roms: p.roms }), more.length ? h('p', {}, 'Other remasters of this game: ', more.map((q, i) => [i ? ', ' : '', h('a', { href: link(q) }, q.name)])) : null), go()), ...(cart ? [cart] : []), body);
  const plain = () => { const t = box.querySelector('.title'); t.replaceWith(h('h1', { class: 'title' }, p.name)); return h('div', { class: 'readme' }, p.preview ? h('p', {}, picture(p)) : null, p.about ? h('p', {}, p.about) : null, p.addon ? h('p', {}, `It adds: ${p.addon}.`) : null); };
  let show; try { const t = await findReadme(p.base); if (t) { show = await readme(t, { base: p.base, code: `${CONFIG.packsUrl}/blob/HEAD/${p.path}` }); box.append(h('div', { class: 'end' }, go())); } else show = plain(); } catch (e) { show = plain(); show.append(h('p', { class: 'fine' }, e.message)); box.dataset.id = ''; }
  body.replaceWith(show);
}
// The game with everything that the add-on brings, as a ROM of its own. Made here from your ROM, and never sent anywhere.
const makeRom = o => guard(async () => {
  let bytes = S.rom && (o.exact || o.roms?.some(r => r.sha256 === S.rom.sha)) ? S.rom.bytes : null;
  if (!bytes) {
    const [f] = await pickFile('.bin,.md,.gen,.smd,.zip'); if (!f) return; bytes = normaliseRom(openRomFile(f.name, new Uint8Array(await f.arrayBuffer())).bytes); const sha = await sha256(bytes);
    if (!o.roms.some(r => r.sha256 === sha)) throw new Error(`This can only be made from the version it was built for: ${o.roms.map(r => version(r.label)).join(', or ')}. ${f.name} is something else.`);
  }
  o.pack ??= await openPackUrl(o.base); const rom = buildRom(bytes, new Uint8Array(await (await o.pack.file(o.pack.json.addon.file)).arrayBuffer())); if (!rom) throw new Error('This add-on only works on this site.');
  download(rom.name, rom.data); toast(`Saved as ${rom.name}. Open it in another emulator, or copy it to a flash cartridge.`);
});
const resume = () => { view('play'); engine.play(); };
addEventListener('popstate', route); addEventListener('hashchange', route);

/* opening ------------------------------------------------------------------ */
async function openRom(name, bytes) {
  const f = openRomFile(name, bytes), rom = normaliseRom(f.bytes), info = romInfo(rom);
  if (!info.isMd) throw new Error('This doesn\'t look like a Mega Drive ROM. Only Mega Drive (Genesis) games work for now.');
  if (rom.length > 32 << 20) throw new Error('This ROM is larger than 32 MB.');
  $('#boot').textContent = 'Starting...'; await boot(); $('#boot').textContent = '';
  await keepSram(); S.rom = { bytes: rom, sha: await sha256(rom), title: info.title || f.name.replace(/\.[^.]+$/, ''), info, file: f.name };
  if (S.view === 'about') S.bench = 'play';
  view(S.view === 'studio' ? 'studio' : 'play'); setMode('classic'); await engine.setPacks([]); S.stack = []; await engine.start(rom); S.on.clear(); tellCheats();
  const mem = S.mem = await db.get('games', S.rom.sha) || {}; if (mem.sram) await engine.call('setSram', { data: mem.sram });
  if (phone) { leave(); enter(); } $('#game-name').textContent = S.rom.title; $('#load').disabled = !await db.get('states', S.rom.sha);
  await library; if (S.want && !S.want.roms.some(r => r.sha256 === S.rom.sha)) toast(sameTitle(S.want.title) ? `This is another version of ${S.want.title}. The remaster was made for: ${S.want.roms.map(r => version(r.label)).join(', or ')}. Some art may still fit.` : `This is ${S.rom.title}, not the version of ${S.want.title} that the remaster was made for.`, true);
  S.options = [...forRom(S.index, S.rom.sha)]; S.others = S.options.length ? [] : forTitle(S.index, info);
  for (const b of mem.own || []) try { S.options.push(own(await openPackZip(b), b)); } catch { /* an old file the format has moved past */ }
  if (!phone) await studio.open(S.rom);
  // What was chosen by hand stays. Otherwise the best rated one for this ROM starts by itself.
  const fits = S.options.filter(o => o.exact), top = fits.find(o => !o.mine) || fits[0]; let pick = (mem.stack || []).map(id => S.options.find(o => o.id === id)).filter(Boolean); const chosen = pick.length > 0;
  const asked = S.want?.pack && fits.find(o => o.id === S.want.pack); // opened from the page of this one
  if (asked) pick = [asked]; else if (!chosen && top) pick = [top]; else if (chosen && !pick[0].mine && top && !top.mine && top !== pick[0] && top.score > pick[0].score && mem.told !== top.id) { toast(`A higher rated remaster is available: ${top.name}`); remember({ told: top.id }); }
  try { engine.comp.ahead.known = JSON.parse(localStorage['next:' + S.rom.sha.slice(0, 12)] || '{}'); } catch { engine.comp.ahead.known = {}; }
  S.due = null; if (pick.length && S.view !== 'studio') { await usePacks(pick, { remember: !!asked && asked !== top }); setMode('hd'); if (!chosen && !asked && fits.length > 1) toast(`${pick[0].name} is on, the best rated of ${fits.length}. You can choose another one under Remasters.`); } else { S.due = pick; /* when leaving the Studio */ drawSide(); }
  $('#screen').focus();
}
const own = (pack, bytes) => ({ id: 'mine:' + pack.json.id, name: pack.json.name, author: pack.json.author, version: pack.json.version, licence: pack.json.licence, style: pack.json.style, coverage: pack.json.coverage, stages: pack.json.stages, cheats: pack.json.cheats, addon: pack.json.addon?.name, cartridge: !!pack.json.addon?.rom, exact: pack.json.roms.some(r => r.sha256 === S.rom.sha), mine: true, pack, bytes });
function remember(d) { S.mem = { ...S.mem, ...d }; return db.put('games', S.rom.sha, S.mem).catch(() => {}); }
async function keepSram() { if (!S.rom || !engine.loaded) return; const d = await engine.call('sram').catch(() => null), was = S.mem?.sram; if (d && d.some(v => v !== 0xff && v) && !(was?.length === d.length && d.every((v, i) => v === was[i]))) await remember({ sram: d }); }
setInterval(() => { if (engine.running && !engine.reel) keepSram(); }, 4000); // a browser that is closed gives no time for it

async function openFiles(files) {
  if (!files.length) return;
  if (S.view === 'studio' && S.rom && files.every(f => /\.(png|webp|jpe?g|zip|mp3|ogg|m4a|wav)$/i.test(f.name)) && await studio.take(files)) return;
  const lists = files.filter(f => /\.json$/i.test(f.name)); if (lists.length) {
    if (!S.rom) { let j; try { j = JSON.parse(await lists[0].text()); } catch { /* said below */ } throw new Error(j?.kind === 'remasters-starter' ? `This is a starter for ${j.game}. Open your own copy of the game first (${(j.roms || []).map(r => version(r.label)).join(', or ')}), then this file.` : `${lists[0].name} is not a ROM, a remaster or a starter.`); }
    view('studio'); return studio.openStarter(lists[0]);
  }
  if (/\.addon$/i.test(files[0].name)) { if (!S.rom) throw new Error('This is an add-on. Open the game first, then put the add-on in your remaster in the Studio.'); view('studio'); return S.view === 'studio' && studio.takeAddon(files[0]); }
  const f = files[0], bytes = new Uint8Array(await f.arrayBuffer());
  if (/\.zip$/i.test(f.name)) {
    let pack; try { pack = await openPackZip(bytes); } catch (e) { if (!/no pack\.json/.test(e.message)) throw e; }
    if (pack) {
      if (!S.rom) throw new Error(`This is a remaster of ${pack.json.game}. Open that game first, then this file.`);
      const o = own(pack, bytes); if (!o.exact && !sameTitle(pack.json.game)) throw new Error(`This remaster is for ${pack.json.game}, not for ${S.rom.title}.`);
      S.options = S.options.filter(p => p.id !== o.id).concat(o); await usePacks([o]); setMode('hd'); await remember({ own: S.options.filter(p => p.mine).map(p => p.bytes) });
      return toast(o.exact ? `${o.name} is on` : `${o.name} is on. It was made for another revision, so a few things may stay original.`);
    }
  }
  await openRom(f.name, bytes);
}
const sameTitle = t => { const n = s => s.toLowerCase().replace(/[^a-z0-9]/g, ''); return n(t) === n(S.rom.title); };

/* remasters ---------------------------------------------------------------- */
let latest = 0, before = Promise.resolve();
// One after the other, so that a slow one can't undo a choice that was made after it.
function usePacks(list, o) { const n = ++latest, run = before.then(() => n === latest ? loadPacks(list, o) : null); before = run.catch(() => {}); return run; }
async function loadPacks(list, { remember: keep = true, quiet = false } = {}) {
  const cover = $('#cover'), text = cover.firstElementChild; if (!quiet) { cover.hidden = false; text.textContent = 'Loading the remaster'; }
  try {
    const stack = [], taken = S.view === 'studio' && studio.p?.base; for (const o of list) { if (taken && o.id.replace(/^mine:/, '') === taken) continue; /* it is in the project */ o.pack ??= await openPackUrl(o.base); stack.push({ pack: o.pack, exact: o.exact }); }
    const mine = S.view === 'studio' && await studio.preview(); if (mine) stack.unshift(mine);
    await engine.setPacks(stack, p => { text.textContent = `Loading the remaster ${Math.round(p * 100)}%`; }); S.stack = list; if (keep) remember({ stack: list.map(o => o.id) });
  } finally { cover.hidden = true; }
  $('#air-box').hidden = !engine.hasAir || S.view === 'studio'; $('#boost-box').hidden = engine.cpu === 1 || S.view === 'studio'; engine.tellSpeed();
  drawSide();
}
function setMode(m) {
  S.mode = m; engine.setMode(m); engine.tellSpeed(); $('#flip').setAttribute('aria-checked', m !== 'classic'); $('#split').hidden = m !== 'split'; $('#after').style.clipPath = m === 'split' ? 'inset(0 0 0 var(--x, 50%))' : '';
  for (const b of $('#lever').children) b.setAttribute('aria-checked', b.dataset.mode === m);
}
function drawSide() {
  if (S.view === 'studio') return studio.draw(); const r = $('#side-play'); r.replaceChildren(); if (!S.rom) return;
  const on = S.stack, card = o => {
    const i = on.indexOf(o), v = o.votes || { up: 0, down: 0 }, n = v.up + v.down;
    return h('article', { class: 'pack' + (i >= 0 ? ' on' : '') },
      h('h3', {}, o.name), h('p', {}, `by ${o.author}`, o.mine ? ', opened from your device' : ''),
      o.about ? h('p', { class: 'fine' }, o.about) : null, o.path ? h('p', {}, h('a', { href: link(o), target: '_blank' }, 'Read more')) : null,
      h('dl', {}, h('div', {}, h('dt', {}, 'Style'), h('dd', {}, o.style || 'Not stated')), h('div', {}, h('dt', {}, 'Finished'), h('dd', {}, `${o.coverage || 0}%`)), o.addon ? h('div', {}, h('dt', {}, 'Adds'), h('dd', {}, o.exact ? o.addon : `${o.addon}, with the exact version only`)) : null, o.mine ? null : h('div', {}, h('dt', {}, 'Liked by'), h('dd', {}, n ? `${v.up} of ${n}` : 'no votes yet'))),
      o.exact ? null : h('p', { class: 'fine' }, 'Made for another revision of this game. Most art should fit; a few things may stay original.'),
      h('div', { class: 'row' },
        i < 0 ? h('button', { class: 'main', onclick: guard(async () => { await usePacks([o]); setMode('hd'); }) }, 'Use this') : null,
        i < 0 && on.length ? h('button', { onclick: guard(() => usePacks([...on, o])), title: 'Keeps the current remaster and uses this one for anything it leaves out' }, 'Fill gaps with this') : null,
        i >= 0 && on.length > 1 && i > 0 ? h('button', { onclick: guard(() => usePacks([o, ...on.filter(p => p !== o)])) }, 'Put on top') : null,
        o.cartridge && o.exact ? h('button', { onclick: makeRom(o), title: `The game with ${o.addon}, for flash cartridges and other emulators. In the original graphics.` }, 'Download extended ROM') : null,
        i >= 0 ? h('button', { onclick: guard(() => usePacks(on.filter(p => p !== o))) }, 'Stop using') : null,
        o.discussion ? h('a', { href: o.discussion, target: '_blank', rel: 'noopener' }, 'Rate on GitHub') : null,
        o.mine ? h('button', { class: 'link danger', onclick: guard(async () => { S.options = S.options.filter(p => p !== o); await usePacks(on.filter(p => p !== o)); await remember({ own: S.options.filter(p => p.mine).map(p => p.bytes) }); }) }, 'Remove') : null));
  };
  const all = [...on, ...S.options.filter(o => !on.includes(o))], extra = (S.others || []).filter(o => !on.includes(o));
  r.append(h('h2', {}, 'Remasters'));
  if (on.length > 1) r.append(h('p', { class: 'fine' }, 'The top one wins. The others fill in what it leaves out.'));
  if (all.length) r.append(h('div', {}, all.map(card)));
  else r.append(h('p', {}, extra.length ? 'Nothing is made for this exact revision yet, but these are for the same game.' : 'Nobody has published a remaster of this game yet. Choose HD to play it with smooth pixels and smooth motion' + (phone ? ', or open a remaster you have.' : ', open a remaster you have, or start one in the Studio.')));
  if (extra.length) r.append(h('div', {}, extra.map(card)));
  r.append(h('div', { class: 'row' }, h('button', { onclick: guard(async () => openFiles(await pickFile('.zip'))) }, 'Open a remaster file'), phone ? null : h('button', { onclick: () => view('studio') }, 'Make your own')));
  if (!S.index.reached.some(u => u === CONFIG.packIndexes[0])) r.append(h('p', { class: 'fine' }, 'The list of approved remasters can\'t be reached right now.'));
}

/* page ----------------------------------------------------------------------- */
function view(v) {
  if (v === 'studio' && phone) return toast('The Studio needs a computer. You can play here.');
  if (v === 'studio' && !S.rom) return toast('Open a game first, then you can remaster it.');
  const was = S.view, last = S.bench, page = v === 'welcome' || v === 'about'; if (!page) S.bench = v; // the last one with the game in it
  if (was === 'about' && v !== 'about') { if (!page && location.hash.startsWith(HASH)) history.pushState({ play: 1 }, '', location.pathname + location.search); /* the back button leads there again */ S.at = null; document.title = TITLE; $('#about').dataset.id = ''; }
  S.view = v; engine.input.enabled = !page; /* the arrow keys scroll there */ document.body.dataset.view = v; $('#welcome').hidden = $('#games').hidden = v !== 'welcome'; $('#about').hidden = v !== 'about'; $('#bench').hidden = page; $('#side-play').hidden = v !== 'play'; $('#side-studio').hidden = v !== 'studio';
  $('#tab-play').setAttribute('aria-pressed', v !== 'studio'); $('#tab-studio').setAttribute('aria-pressed', v === 'studio'); studio.active(v === 'studio'); $('#guide').target = page && !S.rom ? '' : '_blank'; /* a game that is open stays open */
  const due = v === 'play' && !S.stack.length && S.due?.length ? S.due : null; if (v === 'play') S.due = null;
  if (!page && last && (last === 'studio') !== (v === 'studio')) guard(async () => { await usePacks(due || S.stack, { quiet: !due, remember: false }); if (due) setMode('hd'); })(); else drawSide();
}
const choose = guard(async () => openFiles(await pickFile('.bin,.md,.gen,.smd,.zip,.json,.addon')));
$('#open').onclick = $('#open-top').onclick = choose;
async function demo() { $('#boot').textContent = 'Loading the demo...'; const r = await fetch('demo/dragons-castle.bin'); if (!r.ok) throw new Error('The demo could not be loaded.'); await openRom('dragons-castle.bin', new Uint8Array(await r.arrayBuffer())); }
$('#demo').onclick = guard(demo);
$('#tab-play').onclick = () => !S.rom ? null : S.view === 'about' || S.view === 'welcome' ? resume() : view('play'); $('#tab-studio').onclick = () => view('studio');
$('#lever').onclick = e => { const m = e.target.dataset.mode; if (m) setMode(m); };
$('#lever').onkeydown = e => { const l = ['classic', 'split', 'hd'], d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const m = l[(l.indexOf(S.mode) + d + 3) % 3]; setMode(m); $(`#lever [data-mode=${m}]`).focus(); };
$('#pause').onclick = () => engine.toggle(); $('#reset').onclick = guard(() => engine.reset());
$('#save').onclick = guard(async () => { await db.put('states', S.rom.sha, await engine.saveState()); $('#load').disabled = false; toast('Saved. Load brings you back here.'); });
$('#load').onclick = guard(async () => { const s = await db.get('states', S.rom.sha); if (s) { await engine.loadState(s.state ? s : { state: s }); await useCheats(cheats()); } });
$('#volume').oninput = e => { engine.setVolume(e.target.value / 100); try { localStorage.volume = e.target.value; } catch { } };
$('#smooth').onchange = e => { engine.choose('smooth', e.target.checked); keep('smooth', e.target.checked ? '2' : '0'); };
$('#soft').onchange = e => { engine.choose('soft', e.target.checked); keep('soft', e.target.checked ? '2' : '0'); engine.refresh(); };
for (const o of document.querySelectorAll('.opts')) { addEventListener('click', e => { if (o.open && !e.composedPath().includes(o)) o.open = false; }); o.addEventListener('toggle', () => { const a = document.activeElement; if (!o.open && o.contains(a) && a.tagName !== 'SUMMARY') $('#screen').focus({ preventScroll: true }); /* so that the keys play again */ }); }
/* The stages of this game: from its remasters, from its starter or from your own project, whichever knows the most.
   What an add-on brings comes after them. Some add-ons are there in HD only. */
function stages() {
  if (!S.rom) return []; const p = studio.p?.rom.sha256 === S.rom.sha ? studio.p : null, l = [...S.options.filter(o => o.exact).map(o => o.stages || o.pack?.json.stages), ...S.index.starters.filter(s => s.roms.some(r => r.sha256 === S.rom.sha)).map(s => s.stages), p && (p.stages || stagesFrom(p.segs, p.known?.levels))].filter(Boolean);
  const best = l.sort((a, b) => b.list.length - a.list.length)[0], add = engine.added && engine.addon ? readAddon(engine.addon) : null, of = (s, hd, whole) => s ? s.list.map(({ name, value }) => ({ name, value, hd, way: s, whole })) : []; if (engine.whole && add?.rom?.stages) return of(add.rom.stages, false, true); /* the cartridge of its own knows the way to all of them */ return [...of(best, false), ...of(add?.stages, hdOnly(add))];
}
async function startAt({ name, value, hd, way, whole }) {
  const cover = $('#cover'); cover.hidden = false; cover.firstElementChild.textContent = `Going to ${name}`; if (hd && S.mode === 'classic') setMode('hd');
  try { const sram = await engine.call('sram').catch(() => null); const kept = sram?.some(v => v !== 0xff && v), rec = stageRec(way, value); if (whole) rec.begin = { whole, ...(kept ? { sram } : {}) }; if (!await engine.jump(rec, way.to, true)) return; if (kept && !whole) await engine.call('setSram', { data: sram }); } finally { cover.hidden = true; } /* a saved game stays */
  $('#screen').focus(); engine.play();
}
const stageButtons = then => stages().map(s => h('button', { onclick: then(() => startAt(s)) }, s.name, s.hd ? h('small', {}, ' in HD') : null));
$('#stages').ontoggle = () => { const o = $('#stages'); if (!o.open) return; const l = stageButtons(f => guard(async () => { o.open = false; await f(); })); $('#stages div').replaceChildren(h('button', { onclick: guard(async () => { o.open = false; $('#screen').focus(); await engine.reset(); engine.play(); }) }, 'The beginning'), ...(l.length ? l : [h('p', {}, 'Nobody has found the stages of this game yet. In the Studio, "Explore this game for me" looks for them.')])); };
/* The cheats for this game: from its remasters, from the list, from your own project and what you typed in yourself.
   What is on stays on the list, also when its remaster is gone. */
function cheats() {
  if (!S.rom) return []; const p = studio.p?.rom.sha256 === S.rom.sha ? studio.p : null, all = new Map(), add = (l, mine) => { for (const c of l || []) try { const set = openCodes(c.codes), key = set.join(); if (!all.has(key)) all.set(key, { ...c, key, set, unset: openCodes(c.off || []), mine }); } catch { /* not a code that works here */ } };
  for (const o of S.options) if (o.exact) add(o.cheats || o.pack?.json.cheats); for (const g of S.index.cheats) if (g.roms.includes(S.rom.sha)) add(g.list); add(p?.cheats); add(S.mem?.codes, true); for (const [k, c] of S.on) if (!all.has(k)) all.set(k, c); return [...all.values()];
}
const tellCheats = () => { const n = S.on.size; $('#cheats summary').textContent = n ? `Cheats (${n})` : 'Cheats'; };
// off: those that were just switched off. A loaded moment may come from a time with other cheats.
async function useCheats(off = []) { tellCheats(); await engine.setCheats([...S.on.values()].flatMap(c => c.set), off.filter(c => !S.on.has(c.key)).flatMap(c => c.unset)); }
const codes = t => t.split(/[\n,;+]+/).map(s => s.trim()).filter(Boolean);
function drawCheats(box) {
  const l = cheats(), draw = () => { drawCheats(box); if (S.view === 'studio') studio.draw(); }, field = (name, label, hint) => h('label', { class: 'field' }, h('span', {}, label), h('input', { name, placeholder: hint, autocomplete: 'off', spellcheck: 'false' }));
  const form = h('form', { hidden: true, onsubmit: e => { e.preventDefault(); guard(async () => { const f = e.target.elements, c = { name: f.title.value.trim().slice(0, 40), codes: codes(f.code.value) }, off = codes(f.undo.value); if (!c.name || !c.codes.length) throw new Error('Give the cheat a name and its code.'); const key = openCodes(c.codes).join(); openCodes(off); if (off.length) c.off = off; if (cheats().some(q => q.key === key)) throw new Error('This cheat is on the list already.'); await remember({ codes: [...S.mem.codes || [], c] }); draw(); })(); } },
    field('title', 'Name', 'Unlimited energy'), field('code', 'Action Replay code', 'FF0834:0027'), field('undo', 'Code that undoes it, if there is one', ''), h('button', {}, 'Add'));
  box.replaceChildren(...(l.length ? l.map(c => h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: S.on.has(c.key), onchange: guard(async e => { if (e.target.checked) S.on.set(c.key, c); else S.on.delete(c.key); await useCheats([c]); }) }), h('span', {}, c.name), c.mine ? h('button', { type: 'button', class: 'link', onclick: guard(async e => { e.preventDefault(); if (S.on.delete(c.key)) await useCheats([c]); await remember({ codes: S.mem.codes.filter(d => openCodes(d.codes).join() !== c.key) }); draw(); }) }, 'Remove') : null)) : [h('p', {}, 'Nobody has listed cheats for this game yet. If you know an Action Replay code for your version of it, you can use it here.')]),
    h('button', { type: 'button', onclick: e => { form.hidden = false; e.target.hidden = true; form.querySelector('input').focus({ preventScroll: true }); form.scrollIntoView({ block: 'nearest' }); } }, 'Add a code'), form);
}
$('#cheats').ontoggle = () => { if ($('#cheats').open) drawCheats($('#cheats div')); };
$('#air').onchange = e => { engine.choose('air', e.target.checked); keep('air', e.target.checked ? '2' : '0'); engine.refresh(); };
$('#boost').onchange = e => { engine.boost = e.target.checked; keep('boost', e.target.checked ? '1' : '0'); engine.tellSpeed(); };
// a small sign beside the volume (in the bar, on a phone) while the remaster runs the console faster than it was
engine.addEventListener('speed', ({ detail: v }) => { for (const s of document.querySelectorAll('.fast')) { s.hidden = v === 1; s.textContent = s.closest('#bar') ? `${v}x` : `CPU ${v}x`; s.title = `The processor of the console runs ${v} times as fast, so that busy scenes don't slow down. Only in HD and Compare. You can switch it off under HD options: Less slowdown.`; } });
$('#full').onclick = () => { if (phone) enter(); else ($('#stage').requestFullscreen || $('#stage').webkitRequestFullscreen)?.call($('#stage')); };
/* The player on a phone: the game and the buttons to play it. It covers the page by itself, so it works in every
   browser; the button in the bar hides the browser as well, where that is possible. */
const tidy = t => t === t.toUpperCase() ? t.toLowerCase().replace(/[a-z0-9']+/g, (w, i) => i && /^(the|of|and|a|an|in|on|to|for|vs)$/.test(w) ? w : /^[ivx]+$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)) : t, saved = (k, d) => { try { return localStorage[k] ?? d; } catch { return d; } }, keep = (k, v) => { try { localStorage[k] = v; } catch { } };
function pad() { const p = saved('pad', 'auto'); document.body.classList.toggle('six', p === 'auto' ? !!S.rom?.info.six : p === '6'); engine.input.buzz = saved('buzz', '1') === '1'; }
function enter() { if (!S.rom || document.body.classList.contains('full')) return; pad(); $('#bar-game').textContent = tidy(S.rom.title); document.body.classList.add('full'); scrollTo(0, 0); if (S.mode === 'split') setMode('hd'); history.pushState({ full: 1 }, ''); engine.play(); }
function leave() { if (!document.body.classList.contains('full')) return; document.body.classList.remove('full'); engine.input.touch = 0; engine.stop(); if (document.fullscreenElement) document.exitFullscreen(); if (history.state?.full) history.back(); }
// A panel from the bottom of the screen. The game waits while it is open.
function sheet(title, ...kids) { const d = $('#sheet'), on = engine.running; engine.stop(); d.replaceChildren(h('h2', {}, title), h('div', {}, kids, h('button', { class: 'main', onclick: () => d.close() }, 'Back to the game'))); d.onclick = e => { if (e.target === d) d.close(); }; d.onclose = () => { if (on && document.body.classList.contains('full')) engine.play(); }; d.showModal(); }
// one panel after the other: the game knows that it was running
const onward = f => () => { const d = $('#sheet'); d.addEventListener('close', () => setTimeout(f), { once: true }); d.close(); };
const then = f => guard(async () => { $('#sheet').close(); await f(); });
$('#more').onclick = () => sheet(tidy(S.rom.title), h('button', { onclick: then(() => $('#save').onclick()) }, 'Save this moment'), h('button', { disabled: $('#load').disabled, onclick: then(() => $('#load').onclick()) }, 'Load the saved moment'), h('button', { onclick: then(() => engine.reset()) }, 'Restart the game'), stages().length ? h('button', { onclick: onward(() => sheet('Start at', ...stageButtons(then))) }, 'Start at another stage') : null, h('button', { onclick: onward(() => { const box = h('div', { class: 'cheats' }); drawCheats(box); sheet('Cheats', box); }) }, S.on.size ? `Cheats (${S.on.size} on)` : 'Cheats'), h('button', { onclick: then(leave) }, 'Remasters and other games'));
$('#set').onclick = () => sheet('Settings', h('label', { class: 'field' }, h('span', {}, 'Volume'), h('input', { type: 'range', min: 0, max: 100, value: $('#volume').value, oninput: e => { $('#volume').value = e.target.value; $('#volume').oninput(e); } })),
  h('label', { class: 'field' }, h('span', {}, 'Buttons'), h('select', { onchange: e => { keep('pad', e.target.value); pad(); } }, [['auto', 'Whatever the game was made for'], ['3', 'Three: A B C'], ['6', 'Six: A B C and X Y Z']].map(([v, t]) => h('option', { value: v, selected: saved('pad', 'auto') === v }, t)))),
  h('label', { class: 'tick' }, 'Smooth pixels in HD', h('input', { type: 'checkbox', checked: engine.soft, onchange: e => { $('#soft').checked = e.target.checked; $('#soft').onchange(e); } })),
  h('label', { class: 'tick' }, 'Smooth motion in HD', h('input', { type: 'checkbox', checked: engine.smooth, onchange: e => { $('#smooth').checked = e.target.checked; $('#smooth').onchange(e); } })),
  engine.hasAir ? h('label', { class: 'tick' }, 'Atmosphere in HD', h('input', { type: 'checkbox', checked: engine.airy, onchange: e => { $('#air').checked = e.target.checked; $('#air').onchange(e); } })) : null,
  engine.cpu > 1 ? h('label', { class: 'tick' }, `Less slowdown in HD (CPU ${engine.cpu}x)`, h('input', { type: 'checkbox', checked: engine.boost, onchange: e => { $('#boost').checked = e.target.checked; $('#boost').onchange(e); } })) : null,
  navigator.vibrate ? h('label', { class: 'tick' }, 'Vibrate on every press', h('input', { type: 'checkbox', checked: saved('buzz', '1') === '1', onchange: e => { keep('buzz', e.target.checked ? '1' : '0'); pad(); } })) : null);
$('#wide').onclick = guard(async () => { const page = document.documentElement; if (document.fullscreenElement) return document.exitFullscreen(); if (!page.requestFullscreen) throw new Error('This browser has no full screen. Add the site to your home screen to play without the browser around it.'); await page.requestFullscreen({ navigationUI: 'hide' }); });
$('#flip').onclick = () => { if (!S.stack.length && S.mode === 'classic') toast('Nobody painted this game yet. HD shows it with smooth pixels and smooth motion.'); setMode(S.mode === 'hd' ? 'classic' : 'hd'); };
if (phone) { addEventListener('popstate', leave); $('#screen').addEventListener('click', () => { if (S.mode !== 'split') enter(); }); $('#full').textContent = 'Play'; $('#reset').hidden = false; $('.tools').before($('#full')); }
engine.addEventListener('state', () => { $('#pause').textContent = engine.running ? 'Pause' : 'Play'; });
engine.addEventListener('size', ({ detail: { w, h: hh } }) => { const a = engine.area.layout(w, hh), s = $('#screen').style; s.setProperty('--ar', a.ratio); $('#desk').style.setProperty('--ar', a.ratio); s.setProperty('--cx', a.x + '%'); s.setProperty('--cy', a.y + '%'); s.setProperty('--cw', a.w + '%'); s.setProperty('--ch', a.h + '%'); const k = $('#pick'); if (k.width !== w || k.height !== hh) { k.width = w; k.height = hh; } });
engine.addEventListener('stage', () => { try { if (S.rom) localStorage['next:' + S.rom.sha.slice(0, 12)] = JSON.stringify(engine.comp.ahead.known); } catch { } });
engine.addEventListener('slower', () => phone || toast('This device is a bit slow for full HD, so the picture is now drawn with less detail.'));
engine.addEventListener('blocky', () => { $('#soft').checked = false; toast('This device is a bit slow for smooth pixels, so they are off now. You can switch them on again.'); });
engine.addEventListener('jumpy', () => { $('#smooth').checked = false; toast('This device is a bit slow for smooth motion, so it is off now. You can switch it on again.'); }); // not remembered: next time it may do
engine.addEventListener('bare', () => { $('#air').checked = false; toast('This device is a bit slow for the atmosphere of this remaster, so it is off now. You can switch it on again.'); });
engine.addEventListener('later', () => toast(`This remaster has its own menu for the game. ${phone ? 'Restart the game' : 'Choose Start at, then The beginning'} to see it.`));
engine.addEventListener('trouble', e => toast(e.detail, true));
addEventListener('keydown', e => { if (!S.rom || S.view === 'about' || S.view === 'welcome' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return; if (e.code === 'KeyH' && !e.repeat) setMode(S.mode === 'hd' ? 'classic' : 'hd'); if (e.code === 'KeyP' && !e.repeat) engine.toggle(); if (e.code === 'Period') engine.step(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { S.auto = engine.running; engine.stop(); keepSram(); } else if (S.auto) engine.play(); });
engine.input.bind($('#pad'));
// One gamepad and a keyboard are enough for two players
function tellPads() { const n = [...navigator.getGamepads?.() || []].filter(g => g?.connected).length; $('#guest').hidden = n !== 1; $('#guest').textContent = engine.input.guest ? 'Your gamepad is player 2 now. Make it player 1' : 'Make your gamepad player 2'; }
for (const n of ['gamepadconnected', 'gamepaddisconnected']) addEventListener(n, tellPads); $('#guest').onclick = () => { engine.input.guest = !engine.input.guest; tellPads(); $('#screen').focus(); };
const split = $('#split'), at = x => { const v = Math.max(0, Math.min(100, x)); $('#screen').style.setProperty('--x', v + '%'); split.setAttribute('aria-valuenow', Math.round(v)); };
split.onpointerdown = e => split.setPointerCapture(e.pointerId); split.onpointermove = e => { if (split.hasPointerCapture(e.pointerId)) { const r = $('#screen').getBoundingClientRect(); at((e.clientX - r.left) / r.width * 100); } };
split.onkeydown = e => { const d = { ArrowLeft: -2, ArrowRight: 2 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); at(+split.getAttribute('aria-valuenow') + d); } };
$('.wipe input').oninput = e => e.target.parentElement.style.setProperty('--x', e.target.value + '%');
let depth = 0; const files = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (files(e)) { depth++; $('#drop').hidden = S.view === 'studio'; } }); addEventListener('dragleave', e => { if (files(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } }); addEventListener('dragover', e => { if (files(e)) e.preventDefault(); });
addEventListener('drop', guard(async e => { depth = 0; $('#drop').hidden = true; if (e.defaultPrevented || !files(e)) return; e.preventDefault(); await openFiles([...e.dataTransfer.files]); }));
try { const v = localStorage.volume; if (v) { $('#volume').value = v; engine.volume = v / 100; } } catch { }
for (const k of ['soft', 'smooth', 'air']) { const v = saved(k, '1'); engine.choose(k, $('#' + k).checked = v !== '0', v === '2'); } /* 2: switched on by hand, so it stays on */ $('#boost').checked = engine.boost = saved('boost', '1') === '1';
if (location.hash.startsWith(HASH)) route();
window.remasters = { engine, studio, state: S, openRom, usePacks, setMode, view };
