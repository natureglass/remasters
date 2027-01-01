// The running game: talks to the worker, keeps time, plays sound and draws both versions.
import { Capture } from './capture.js';
import { Compositor } from './hd/compositor.js';
import { Matcher } from './hd/matcher.js';
import { Atmosphere } from './hd/atmosphere.js';
import { whenTrue, channelMask, readAddon, hdOnly } from './hd/pack.js';
import { Input } from './input.js';
import { Area } from './area.js';
import { Pace } from './pace.js';

const here = f => new URL(f, import.meta.url);

export class Engine extends EventTarget {
  constructor(classic, hd) {
    super(); this.classic = classic; this.hdCanvas = hd; this.cx = classic.getContext('2d'); this.input = new Input();
    this.pace = new Pace(); this.matcher = new Matcher(); this.matcher.setPacks([]); this.sky = new Atmosphere(); this.airy = true; /* whether the player wants it */ if (globalThis.matchMedia?.('(pointer: coarse)').matches) { this.matcher.effects.budget = 280; this.small = this.pace.lite = true; } /* phones */ this.stack = []; this.mode = 'classic'; this.running = false; this.volume = 0.8; this.music = [];
    this.cpu = 1; this.boost = true; this.trial = undefined; // the speed of the processor that the remaster asks for, whether the player wants that, and what the Studio sets instead
    this.smooth = true; this.soft = true; this.way = null; this.area = new Area(); this.calls = new Map(); this.seq = 0; this.trips = 0; this.going = null; this.scale = 4;
  }
  async init() {
    try { this.comp = new Compositor(this.hdCanvas); } catch (e) { console.error(e); throw new Error('This browser can\'t draw HD graphics (WebGL 2 is needed). Try an up-to-date Chrome, Edge, Firefox or Safari.'); }
    new ResizeObserver(() => { const was = this.scale; this.fit(); if (this.scale !== was) { this.pace.wait(); this.refresh(); } }).observe(this.classic); document.addEventListener('visibilitychange', () => this.pace.wait());
    this.comp.onroom = () => this.refresh(); if (this.small || navigator.deviceMemory < 4) this.comp.budget = 6;
    this.hdCanvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.emit('trouble', 'The graphics driver restarted. Reload the page to carry on; your last save is safe.'); });
    this.audio = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    await this.audio.audioWorklet.addModule(here('./audio-worklet.js'));
    this.out = new AudioWorkletNode(this.audio, 'remasters-out', { outputChannelCount: [2] }); this.gain = this.audio.createGain(); this.gain.gain.value = this.volume; this.out.connect(this.gain).connect(this.audio.destination);
    this.worker = new Worker(here('./worker.js'), { type: 'module' });
    this.worker.onmessage = ({ data: d }) => { const c = this.calls.get(d.id); if (!c) return; if (d.progress !== undefined) return c.progress?.(d.progress); this.calls.delete(d.id); d.error ? c.no(new Error(d.error)) : c.yes(d.ok); };
    this.worker.onerror = e => this.emit('trouble', 'The emulator could not start: ' + (e.message || 'unknown problem'));
    const wasm = await (await fetch(here('./core.wasm'))).arrayBuffer();
    this.layout = await this.call('init', { wasm, rate: this.audio.sampleRate });
  }
  emit(n, detail) { this.dispatchEvent(new CustomEvent(n, { detail })); }
  call(job, data = {}, transfer = [], progress) { const id = ++this.seq; return new Promise((yes, no) => { this.calls.set(id, { yes, no, progress }); this.worker.postMessage({ id, job, ...data }, transfer); }); }

  async start(rom, region = 0) {
    await this.calm(); await this.stop(); const { hz } = await this.call('start', { rom, region }); this.hz = hz === 50 ? 49.7015 : 59.9228; this.loaded = true; this.addon = null; if (this.added) await this.addOn(this.stack); this.matcher.reset(); this.out.port.postMessage('clear'); this.play();
  }
  play() { if (this.running || !this.loaded || this.going) return; this.running = true; this.audio.resume(); this.last = 0; this.acc = 0; this.dts = []; this.pace.wait(); this.raf = requestAnimationFrame(t => this.tick(t)); this.music.forEach(m => m.on && m.el.play().catch(() => {})); this.emit('state'); }
  async stop() { if (!this.running) return; this.running = false; cancelAnimationFrame(this.raf); await this.pending; this.out.port.postMessage('clear'); this.music.forEach(m => m.el.pause()); if (this.way) { this.way = null; if (this.cap) this.show(this.cap, this.ram, true); } /* a paused picture has everything in its place */ this.emit('state'); }
  toggle() { return this.running ? this.stop() : this.play(); }

  tick(t) {
    if (!this.running) return; this.raf = requestAnimationFrame(t => this.tick(t));
    const real = this.last ? (t - this.last) / 1000 : 1 / this.hz, dt = Math.min(0.1, real); this.last = t;
    this.dts.push(dt); if (this.dts.length > 40) this.dts.shift();
    if (this.mode !== 'classic') this.ease(this.pace.step(real, { scale: this.scale, soft: this.soft && (this.stack.length > 0 || this.scale <= 2), air: this.sky.shown && this.airy && (this.studio ? 'made here' : true), smooth: this.smooth }));
    if (this.pending) { this.acc += dt * this.hz; this.acc = Math.min(this.acc, 3); return; }
    const mid = [...this.dts].sort((a, b) => a - b)[this.dts.length >> 1]; // on a matching display, one frame per refresh
    if (Math.abs(1 / mid - this.hz) < 1.5 && this.acc < 0.9) this.acc = 1; else this.acc += dt * this.hz;
    const n = Math.min(4, Math.floor(this.acc + 1e-6)); if (n < 1) return; this.acc -= n; this.pending = this.advance(n).catch(e => { this.emit('trouble', e.message); }).finally(() => { this.pending = null; });
  }
  // The picture on the screen in full HD, as a file for the list of games. Null when there is nothing to see on it.
  async picture(width = 960) {
    const c = this.c; if (!c?.usable) return null; const packs = this.matcher.packs, air = this.hasAir ? this.sky.frame(c, this.ram, packs, this.list?.effects) : null, [x, y, w, h] = this.area.now?.show || [0, 0, c.w, c.h];
    this.comp.render(c, this.matcher, this.list, { scale: 4, soft: true, air, lite: false }); const k = this.hdCanvas.width / c.w, o = document.createElement('canvas'), z = o.getContext('2d'); o.width = width; o.height = Math.round(width / ((c.h > 224 ? 4 / 3 : 10 / 7) * (w / c.w) / (h / c.h)));
    z.imageSmoothingQuality = 'high'; z.drawImage(this.hdCanvas, x * k, y * k, w * k, h * k, 0, 0, o.width, o.height); this.refresh();
    const d = z.getImageData(0, 0, o.width, o.height).data; let lit = 0, n = 0; for (let i = 0; i < d.length; i += 404, n++) if (Math.max(d[i], d[i + 1], d[i + 2]) > 40) lit++; if (lit < n * 0.08) return null;
    return new Promise(done => o.toBlob(done, 'image/webp', 0.84));
  }
  // Too slow for all of this: see pace.js
  ease(what) {
    if (what === 'detail') { this.fit(); if (this.scale <= 2) { this.matcher.effects.budget = Math.min(180, this.matcher.effects.budget); this.emit('slower'); } }
    else if (what === 'soft') { this.soft = false; this.fit(); this.emit('blocky'); } else if (what === 'air') { this.airy = false; this.emit('bare'); } else if (what === 'smooth') { this.smooth = false; this.emit('jumpy'); }
  }
  // The player switches something on or off: 'soft', 'air' or 'smooth'. What is switched on by hand stays on.
  choose(what, on, own = true) { this[what === 'air' ? 'airy' : what] = on; this.pace.keep(what, on && own); this.pace.wait(); this.fit(); }
  // How fast the main processor runs. Classic is always the console as it was.
  get speed() { return this.mode === 'classic' ? 1 : this.trial ?? (this.boost ? this.cpu : 1); }
  tellSpeed() { if (this.told !== this.speed) this.emit('speed', this.told = this.speed); }
  // play: button presses from a recording instead of the player's
  async advance(n = 1, play = null) {
    this.tellSpeed(); let next = null; if (!play && this.reel) { play = await this.reeling(n); const { rec, at } = this.reel || {}; if (rec) next = Array.from({ length: 6 }, (_, i) => [rec.pads[(at + i) * 2] || 0, rec.pads[(at + i) * 2 + 1] || 0]); } const pads = play || Array.from({ length: n }, () => this.input.read());
    const needRam = this.matcher.packs.some(p => p.exact) || this.wantRam;
    const back = this.spare(); const smooth = this.smooth && this.running && this.mode !== 'classic', { cap, audio, ram, way, slow } = await this.call('run', { pads, back, ram: needRam, replay: !!play, smooth, next, speed: this.speed, extra: !!this.added && (!!this.studio || this.mode !== 'classic') }, back ? [back] : []);
    if (slow && smooth && !this.pace.kept.has('smooth')) { this.smooth = false; this.emit('jumpy'); } this.way = smooth && this.running ? way : null;
    if (this.running && !this.reel) this.out.port.postMessage(audio, [audio.buffer]);
    this.show(cap, ram);
  }
  // the picture before the last one, for the worker to use again: given away once
  spare() { const b = this.back; this.back = null; return b; }
  async step() { await this.stop(); if (this.pending || this.going) return; this.pending = this.advance(1).finally(() => { this.pending = null; }); return this.pending; }
  async refresh() { if (this.loaded && !this.running) { await this.pending; if (this.cap) this.show(this.cap, this.ram, true); } }

  show(buf, ram, again) {
    if (!again) this.back = this.cap; this.cap = buf; this.ram = ram ?? this.ram;
    const c = this.c = new Capture(buf, this.layout); if (!c.w) return;
    if (c.w !== this.classic.width || c.h !== this.classic.height) { this.classic.width = c.w; this.classic.height = c.h; this.area.changed = true; this.fit(c.w, c.h); }
    if (this.area.step(c)) this.emit('size', { w: c.w, h: c.h });
    if (!this.img || this.img.width !== c.w || this.img.height !== c.h) this.img = this.cx.createImageData(c.w, c.h);
    const d = this.img.data, s = c.screen; for (let y = 0, o = 0; y < c.h; y++) for (let x = 0, i = y * 1280; x < c.w; x++, i += 4, o += 4) { d[o] = s[i + 2]; d[o + 1] = s[i + 1]; d[o + 2] = s[i]; d[o + 3] = 255; }
    this.cx.putImageData(this.img, 0, 0);
    // The HD canvas lies on top of the original one. A few frames can't be rebuilt
    // (see core/capture.h); then it steps aside and the original shows through.
    const ok = c.usable; this.list = ok && this.matcher.packs.length ? this.matcher.frame(c, this.ram, this.way) : null;
    if (this.list && this.comp.follow(this.list.planes, c, c.frame % 30 ? null : this.matcher.memory(c))) { this.pace.wait(); this.emit('stage'); }
    const showHd = ok && this.mode !== 'classic', air = showHd && this.airy && this.hasAir ? this.sky.frame(c, this.ram, this.matcher.packs, this.list?.effects) : null; if (showHd && !(this.running && this.pace.blank)) this.comp.render(c, this.matcher, this.list, { scale: this.scale, way: this.way, soft: this.soft, air, lite: this.pace.lite });
    if (this.hdCanvas.hidden === showHd) this.hdCanvas.hidden = !showHd;
    this.rules(); this.emit('frame', c);
  }
  // Does one of the remasters that are on have an atmosphere?
  get hasAir() { return this.matcher.packs.some(p => p.json.atmosphere); }
  setMode(m) { this.mode = m; this.pace.wait(); this.emit('mode', m); this.rules(); return this.refresh(); }

  // stack: [{ pack, exact }] with the preferred pack first
  async setPacks(stack, progress) {
    const was = this.running; await this.stop();
    try {
      const ready = await this.comp.loadPacks(stack, progress); this.matcher.setPacks(ready); this.stack = stack; this.cpu = (stack[0]?.exact && stack[0].pack.json.cpu) || 1; await this.addOn(stack); this.area.set(stack.find(s => s.exact && s.pack.json.area)?.pack.json.area); if (this.cap && stack.length) { this.show(this.cap, this.ram, true); await this.comp.settle(); } this.fit();
      this.music.forEach(m => { m.el.pause(); URL.revokeObjectURL(m.el.src); }); this.music = [];
      for (const { pack, exact } of stack) if (exact) for (const m of pack.json.music || []) { const el = new Audio(URL.createObjectURL(await pack.file(m.file))); el.loop = m.loop !== false; el.volume = Math.min(1, (m.volume ?? 1) * this.volume); this.music.push({ m, el, on: false }); }
    } finally { if (was) this.play(); else await this.refresh(); }
  }
  // The add-on of the first remaster that has one, only for the exact ROM. When that remaster is taken off, the add-on
  // stays in the cartridge until the game is opened again, because the game may be in the middle of it. It only gets no
  // new chances: from then on it is as in Classic.
  async addOn(stack) {
    const s = stack.find(s => s.exact && s.pack.json.addon), addon = s ? new Uint8Array(await (await s.pack.file(s.pack.json.addon.file)).arrayBuffer()) : null; 
    this.added = !!addon; const a = addon && readAddon(addon); this.whole = !!a?.rom && !this.studio && !hdOnly(a); if (addon && this.loaded && await this.putIn(addon) === 'later') this.emit('later');
  }
  async putIn(addon) { await this.pending; const r = await this.call('addon', { addon, as: this.whole }); if (r) this.matcher.reset(); this.addon = addon; return r; }
  // How many pixels are drawn for one of the game: no more than the art has, the screen shows, or this device can do.
  fit(w = this.c?.w, h = this.c?.h) {
    const l = this.stack.map(s => s.pack.json.scale), full = Math.max(this.soft ? 3 : 2, Math.min(4, ...l, l.length || this.soft ? 4 : 2)), r = this.classic.getBoundingClientRect(), dots = (globalThis.devicePixelRatio || 1) * Math.max(r.width / w, r.height / h);
    this.scale = Math.max(2, Math.min(full, this.pace.most, dots > 0 && dots < Infinity ? Math.ceil(dots - 0.05) : 4));
  }
  rules() {
    let mask = 0, taken = false;
    for (const t of this.music) {
      const on = !taken && this.mode !== 'classic' && whenTrue(t.m.when, this.ram, true); if (on) { taken = true; mask |= channelMask(t.m.mute); }
      if (on !== t.on) { t.on = on; if (on) { t.el.currentTime = 0; if (this.running) t.el.play().catch(() => {}); } else t.el.pause(); }
    }
    if (mask !== this.mask) { this.mask = mask; this.call('mute', { mask }); }
  }
  // bytes of memory, as [address, value]. on: kept that way while somebody plays. off: written once
  setCheats(on, off = []) { return this.call('cheats', { on, off }); }
  setVolume(v) { this.volume = v; if (this.gain) this.gain.gain.value = v; this.music.forEach(t => { t.el.volume = Math.min(1, (t.m.volume ?? 1) * v); }); }
  async saveState() { return { state: await this.call('save'), addon: this.addon, whole: await this.call('isWhole') }; }
  async loadState({ state, addon, whole }) { await this.calm(); await this.pending; if (addon) await this.putIn(addon); await this.call('load', { state, whole }); this.matcher.reset(); this.out.port.postMessage('clear'); if (!this.running) await this.look(); }
  async reset() { await this.calm(); await this.pending; await this.call('reset'); this.matcher.reset(); }
  // A trip to another moment has the game to itself. Of several, the last one counts. True when it got there.
  async trip(f) {
    const n = ++this.trips; while (this.going) await this.going.catch(() => {}); if (n !== this.trips) return false;
    const go = this.going = (async () => { await this.stop(); await this.pending; await f(); })(); try { await go; } finally { this.going = null; } return n === this.trips;
  }
  async calm() { this.unloop(); this.trips++; while (this.going) await this.going.catch(() => {}); }
  // Shows a moment of a recording: goes there from power-on and stops. Playing goes on from there.
  jump(rec, to, lit) { this.unloop(); return this.trip(() => this.travel(rec, to, lit)); }
  async travel(rec, to, lit) { const at = Math.max(0, to - 1); await this.call('jump', { rec, to: at }); this.matcher.reset(); this.out.port.postMessage('clear'); for (const f of [at, to]) await this.advance(1, [[rec.pads[f * 2] || 0, rec.pads[f * 2 + 1] || 0]]);
    if (lit) for (let f = to + 1; f < to + 120 && Math.max(...this.c.palette(112)) < 90; f++) await this.advance(1, [[rec.pads[f * 2] || 0, rec.pads[f * 2 + 1] || 0]]); /* on through a fade */ }
  // Plays a piece of a recording over and over, without sound. When it stops, the player takes over from there.
  // lit: start after a fade, when the picture is bright.
  async loop(rec, from, to, lit) {
    this.unloop(); let at = from + 1; if (!await this.trip(async () => { await this.travel(rec, from); if (lit) for (let i = 0; i < 240 && Math.max(...this.c.palette(112)) < 200; i++) await this.advance(1, [[rec.pads[at * 2] || 0, rec.pads[at++ * 2 + 1] || 0]]);
      await this.call('hold'); })) return false;
    this.matcher.reset(); this.reel = { rec, from: at, to: at + to - from, at }; this.play(); this.emit('loop'); return true;
  }
  unloop() { if (!this.reel) return; this.reel = null; this.emit('loop'); }
  async reeling(n) { const r = this.reel, { pads } = r.rec; if (r.at + n > r.to) { await this.call('back'); this.matcher.reset(); r.at = r.from; } const l = Array.from({ length: n }, (_, i) => [pads[(r.at + i) * 2] || 0, pads[(r.at + i) * 2 + 1] || 0]); r.at += n; return l; }
  // New settings for the atmosphere, from the Studio
  retuneAir(list) { const p = this.matcher.packs[0]; if (!p) return; if (list?.length) p.json.atmosphere = list; else delete p.json.atmosphere; this.refresh(); }
  retune(effects) { this.matcher.retune(effects); this.refresh(); }
  async look() { const back = this.spare(), { cap, ram } = await this.call('look', { back }, back ? [back] : []); this.show(cap, ram); }
}
