// Atmosphere: what a stage has around the things of the game. A living sky behind it, fog and beams of light between its
// layers, specks in the air, lightning, shadows of the scenery, and light that comes from shots and explosions.
// It needs no pictures and knows nothing about the game: it goes by the layers that every game has. The player draws it
// between them (see AIR_FS below and compositor.js). Time is the frame counter of the game, so it stops when the game does.
import { whenTrue } from './pack.js';
import { LINES } from '../capture.js';
import { SMOKE, SPARK, RING, FLASH, JET, GLOW } from './effects.js';

export const SPECKS = ['spores', 'fireflies', 'embers', 'dust', 'bubbles'];
// Every part with its settings, as they are when a remaster says nothing about them
export const PARTS = {
  sky: { colors: ['2b3f96', '8a2f86', 'ff9a7a'], strength: 1, stars: 1, speed: 1 },
  planet: { colors: ['3a5f9e', '9a7bb8'], size: 38, x: 226, y: 54, speed: 1 },
  fog: { color: '8a6a2e', strength: 1, front: 0.5, speed: 1, rise: 0 },
  beams: { color: 'a8d878', strength: 1, from: 60, speed: 1 },
  specks: { kind: 'spores', color: 'ffd27a', strength: 1, size: 1, speed: 1 },
  storm: { color: '9a8cff', strength: 1, every: 3 },
  light: { dark: 0.55, strength: 1 },
  glitter: { strength: 1 },
  shadow: { strength: 0.6 },
};

const NOISE = 1024, SPAN = 360, BOLTS = 40, GW = 40, GH = 30, CELL = 8, STARS = [23, 37, 61], SPECK = [44, 66, 104], ROUND = 256;
const rgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255), mod = (v, n) => ((v % n) + n) % n;

// Lines that are black from side to side, except for a few stars perhaps, at least 6 together, as one bit each. Games leave black blocks behind, such as an
// empty score bar. There is nothing to see on them, so the sky shows there too.
const BITS = new Uint32Array(8);
export function blank(c) {
  BITS.fill(0); if (!c.screen) return BITS; const p = c._px ??= new Uint32Array(c.buf, c.screen.byteOffset, c.screen.byteLength >> 2); let from = -1;
  for (let y = 0; y <= c.h; y++) { let lit = y < c.h ? 0 : 9; for (let x = 0, o = y * 320; lit < 9 && x < c.w; x++) if (p[o + x] & 0xf8f8f8) lit++; if (lit < 9) { if (from < 0) from = y; } else { if (from >= 0 && y - from >= 6) for (let i = from; i < y; i++) BITS[i >> 5] |= 1 << (i & 31); from = -1; } }
  return BITS;
}

export class Atmosphere {
  constructor() {
    this.light = new Float32Array(GW * GH * 4); this.a = new Float32Array(GW * GH * 3); this.b = new Float32Array(GW * GH * 3);
    this.kernels = [[1.9, 3.2], [5.6, 22]].map(([s, k]) => { const n = Math.ceil(s * 2.6), l = Array.from({ length: n * 2 + 1 }, (_, i) => Math.exp(-(((i - n) / s) ** 2) / 2)), sum = l.reduce((a, b) => a + b, 0); return { n, k, l: l.map(v => v / sum) }; }); this.reset();
  }
  reset() { this.last = null; this.now = null; this.k = 0; this.peak = 200; this.lit = 70; this.seen = 1; this.shown = false; this.time = 0; this.far = [0, 0]; this.near = [0, 0]; this.goal = [0, 0]; this.was = null; this.next = 1; this.bolt = null; this.run = {}; this.count = 0; }

  // packs: as the matcher has them. fx: the particles of this frame. Gives what the shader needs, or null.
  frame(c, ram, packs, fx) {
    let want = null; for (const p of packs) { const l = p.json.atmosphere; if (!l) continue; want = l.find(m => whenTrue(m.when, ram, p.exact)) || null; break; }
    if (this.last !== null && (c.frame < this.last || c.frame - this.last > 90)) this.reset(); const dt = this.last === null ? 0 : c.frame - this.last; this.last = c.frame; if (!dt && this.now) this.now = want && this.now.name === want.name && this.k ? want : this.now;
    this.travel(c, dt); this.time += dt / 60;
    // one makes way for the next; a new one starts at once when nothing was there
    const same = this.now === want || (this.now && want && same2(this.now, want)); if (same) this.now = want; if (!same || !want) { this.k -= dt / 20; if (this.k <= 0 || !this.now) { this.now = want; this.k = 0; } } else this.k = Math.min(1, this.k + dt / 30); if (dt === 0 && want && !this.shown) { this.now = want; this.k = 1; } this.shown = !!want;
    // when the game fades to black, so does this
    let top = 0; const o = c.lines[(c.h >> 1) * 16 + 2] * 256; for (let i = 4; i < 256; i++) if ((i & 3) !== 3) top = Math.max(top, c.cram[o + i]); this.peak = Math.max(160, top, this.peak - dt * 0.03); let d = Math.max(0, Math.min(1, (top / this.peak - 0.06) / 0.7));
    // Some games leave a palette bright that is not in use just then, so what is on the screen counts as well
    if (c.screen) { let lit = 0; for (let y = c.h >> 4; y < c.h * 0.8; y += 5) for (let x = 3, i = (y * 320 + 3) * 4; x < c.w; x += 5, i += 20) lit = Math.max(lit, c.screen[i], c.screen[i + 1], c.screen[i + 2]); this.lit = Math.max(70, lit, this.lit - dt * 0.25); const e = Math.max(0, Math.min(1, (lit / this.lit - 0.08) / 0.5)); this.seen += (e - this.seen) * (dt ? 1 - 0.8 ** dt : 1); d = Math.min(d, this.seen); }
    if (!this.now || this.k <= 0) return null; const S = this.state(this.now, dt, d, c, fx || []); S.blank = blank(c); return S;
  }
  // How the layers moved: the far one, or the near one when that is all that moves. Smoothed, because games move in steps.
  travel(c, dt) {
    const o = (Math.min(c.h - 1, 60)) * 16, a = c.lines[o + 13], b = c.lines[o + 14], v = c.lines[o + 15], columns = (c.lines[15] & 0x8000) !== 0, at = [a & 1023, columns ? 0 : a >> 10 | (v & 31) << 6, b & 1023, columns ? 0 : b >> 10 | (v >> 5 & 31) << 6];
    if (this.was && dt > 0 && dt < 8) {
      const d = at.map((q, i) => { const n = i & 1 ? 2048 : 1024, e = mod(q - this.was[i] + n / 2, n) - n / 2; return e; }), lim = 9 * dt + 3, small = q => Math.abs(q) <= lim ? q : 0, tile = q => { const e = mod(q + 8, 16) - 8; return Math.abs(q) > lim && Math.abs(q) < 24 && Math.abs(e) <= lim ? e : small(q); }; // some games draw their near layer anew, one block further, instead of scrolling on
      const A = [-tile(d[0]), tile(d[1])], B = [-small(d[2]), small(d[3])], F = B[0] || B[1] ? B : [A[0] / 2, A[1] / 2]; this.goal[0] += F[0]; this.goal[1] += F[1]; this.near[0] += A[0]; this.near[1] += A[1];
    }
    this.was = at; const k = 1 - 0.86 ** dt; for (const i of [0, 1]) this.far[i] += (this.goal[i] - this.far[i]) * k; this.step = dt / 60;
  }
  // an own place for everything that drifts: its speed adds up, so that changing it doesn't make it jump
  drift(key, vx, vy) { const q = this.run[key] ??= [0, 0]; q[0] += vx * this.step; q[1] += vy * this.step; return q; }

  state(m, dt, dim, c, fx) {
    const f = this.far, S = (this.out ??= {}), get = k => m[k] ? { ...PARTS[k], ...m[k] } : null, sky = get('sky'), planet = get('planet'), fog = get('fog'), beams = get('beams'), specks = get('specks'), storm = get('storm'), light = get('light'), at = (key, par, vx, vy, n) => { const d = this.drift(key, vx, vy); return [mod(f[0] * par - d[0], n), mod(f[1] * par - d[1], n)]; };
    S.on = this.k * this.k * (3 - 2 * this.k); S.dim = dim; S.time = this.time % 3600; S.free = m.free || [0, 0];
    S.sky = [sky?.strength || 0, sky?.stars || 0]; S.skyC = (sky || PARTS.sky).colors.flatMap(rgb); const v = sky?.speed ?? 1;
    S.skyAt = [...at('s1', 0.35, 1.2 * v, 2.2 * v, SPAN), ...at('s2', 0.5, -1 * v, 1.8 * v, SPAN)]; S.starAt = STARS.flatMap((n, i) => at('t' + i, [0.18, 0.4, 0.75][i], 0, [2, 5, 11.5][i] * v, n * ROUND));
    if (planet) { const H = c.h + planet.size * 2 + 380, d = this.drift('p', 0, 0.6 * planet.speed), y = mod(planet.y + planet.size + d[1] - f[1] * 0.25, H) - planet.size; S.planet = [planet.x + mod(f[0] * -0.25 + 480, 960) - 480, y, planet.size, y - planet.size < c.h ? 1 : 0]; S.planetC = planet.colors.flatMap(rgb); } else S.planet = [0, 0, 1, 0];
    S.fog = [fog?.strength || 0, (fog?.strength || 0) * (fog?.front ?? 0)]; S.fogC = rgb((fog || PARTS.fog).color); const w = fog?.speed ?? 1, up = 1 - 2 * (fog?.rise || 0); S.fogAt = [...at('f1', 1.4, 3 * w, 3.5 * w * up, SPAN), ...at('f2', 2.2, -7 * w, 8 * w * up, SPAN)];
    S.beam = [beams?.strength || 0, beams?.from ?? 60, (this.drift('b', beams?.speed ?? 1, 0)[0]) % 6283]; S.beamC = rgb((beams || PARTS.beams).color);
    const kind = SPECKS.indexOf((specks || PARTS.specks).kind), fall = [[0, 7.5], [2, 3], [3, -21], [9, 12], [0, -15]][kind], q = specks?.speed ?? 1; S.speck = [kind, specks?.strength || 0, specks?.size || 1, this.drift('k', q, 0)[0] % 3600]; S.speckC = rgb((specks || PARTS.specks).color); S.speckAt = SPECK.flatMap((n, i) => at('k' + i, [1.6, 1.2, 0.9][i] * (kind === 2 ? 0.6 : 1), fall[0] * q * [1.3, 1, 0.7][i], fall[1] * q * [1.4, 1, 0.7][i], n * ROUND));
    S.glit = m.glitter ? { ...PARTS.glitter, ...m.glitter }.strength : 0; S.shadow = m.shadow ? { ...PARTS.shadow, ...m.shadow }.strength : 0; S.nearAt = [mod(this.near[0], 24 * ROUND), mod(this.near[1], 24 * ROUND)];
    S.flash = 0; S.line = 0; S.bolts = 0; S.boltC = rgb((storm || PARTS.storm).color); if (storm) this.strike(storm, S, c); else this.bolt = null;
    S.light = [light ? 1 - light.dark : 1, light?.strength || 0]; if (light) this.shine(fx); S.grid = this.light; return S;
  }

  // A bolt lives for less than half a second. Only the thin line itself flickers: what it lights up fades once, evenly and
  // not too bright, because fast flashes over a large area are bad for people who are sensitive to light. every: seconds from one to the next, on average.
  strike(s, S, c) {
    const seed = n => { let h = Math.imul(this.count * 7919 + n + 1, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
    if (this.time >= this.next) {
      this.count++; this.next = this.time + Math.max(1, s.every * (0.5 + seed(1))); const l = [], x0 = c.w * (0.18 + 0.64 * seed(2)), x1 = x0 + (seed(3) - 0.5) * 120, y1 = c.h * (0.45 + 0.4 * seed(4)); let n = 10;
      const path = (ax, ay, bx, by, k, j, w) => { const L = Math.hypot(bx - ax, by - ay) || 1, o = [0]; for (let i = 1; i <= k; i++) o.push(o[i - 1] + (seed(n++) - 0.5) * j * 2); const P = o.map((v, i) => { const t = i / k, e = v - o[k] * t; return [ax + (bx - ax) * t - (by - ay) / L * e, ay + (by - ay) * t + (bx - ax) / L * e]; }); for (let i = 0; i < k && l.length < BOLTS; i++) l.push([...P[i], ...P[i + 1], w]); return P; };
      const P = path(x0, -6, x1, y1, 20, 7, 1); for (const [i, side] of [[6 + Math.floor(seed(5) * 5), 1], [9 + Math.floor(seed(6) * 6), -1]]) { const [x, y] = P[i]; path(x, y, x + side * (22 + 40 * seed(7 + side)), y + 18 + 34 * seed(9 + side), 9, 4, 0.55); }
      this.bolt = { at: this.time, l };
    }
    const b = this.bolt, u = b ? (this.time - b.at) / 0.42 : 1; if (u >= 1) return; const v = this.time - b.at, k = Math.min(1, v / 0.05 + 0.3) * (1 - u) ** 1.4 * Math.min(1.2, s.strength); S.flash = k; S.line = k * (0.72 + 0.28 * Math.sin(v * 90)) * 1.25; S.bolts = b.l.length; const f = (S.bolt ??= new Float32Array(BOLTS * 4)), w = (S.boltW ??= new Float32Array(BOLTS)); b.l.forEach((q, i) => { f.set(q.slice(0, 4), i * 4); w[i] = q[4]; }); f.fill(0, b.l.length * 4);
    let x0 = 1e9, x1 = -1e9, y1 = 0; for (const q of b.l) { x0 = Math.min(x0, q[0], q[2]); x1 = Math.max(x1, q[0], q[2]); y1 = Math.max(y1, q[1], q[3]); } S.boltBox = [x0 - 40, x1 + 40, y1 + 40, 0];
  }

  // Light from the particles, on a coarse grid: added up per cell, then spread out, once closely and once widely.
  shine(fx) {
    const { a, b, light } = this; a.fill(0); light.fill(0);
    for (const q of fx) {
      if (q.shape === SMOKE || q.shape === RING) continue; const h = q.shape === SPARK || q.shape === GLOW || q.shape === FLASH ? q.c[0] : q.age < 0.35 || q.shape === JET ? q.c[0] : q.c[1], m = q.c[1], wx = Math.min(q.w, 56), wy = Math.min(q.h, 56);
      const e = Math.min(1, Math.max(wx, wy) / 22) /* a stream of small shots shouldn't outshine a blast */ * (q.dim ?? 1) /* close together in a trail */ * q.k * wx * wy / 64 * (q.shape === FLASH ? 0.7 : q.shape === GLOW ? 0.18 : q.shape === JET ? 0.12 : q.shape === SPARK ? 0.5 : 0.55 * (1 - q.age * 0.75)), X = q.x / CELL - 0.5, Y = q.y / CELL - 0.5, x = Math.floor(X), y = Math.floor(Y), fx1 = X - x, fy1 = Y - y; if (e <= 0) continue;
      const col = [16, 8, 0].map(s => ((h >> s & 255) + (m >> s & 255)) / 510 * e); for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const cx = x + i, cy = y + j; if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) continue; const w = (i ? fx1 : 1 - fx1) * (j ? fy1 : 1 - fy1), o = (cy * GW + cx) * 3; a[o] += col[0] * w; a[o + 1] += col[1] * w; a[o + 2] += col[2] * w; }
    }
    for (const K of this.kernels) {
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let r = 0, g = 0, l = 0; for (let i = Math.max(-K.n, -x); i <= K.n && x + i < GW; i++) { const o = (y * GW + x + i) * 3, w = K.l[i + K.n]; r += a[o] * w; g += a[o + 1] * w; l += a[o + 2] * w; } const o = (y * GW + x) * 3; b[o] = r; b[o + 1] = g; b[o + 2] = l; }
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let r = 0, g = 0, l = 0; for (let i = Math.max(-K.n, -y); i <= K.n && y + i < GH; i++) { const o = ((y + i) * GW + x) * 3, w = K.l[i + K.n]; r += b[o] * w; g += b[o + 1] * w; l += b[o + 2] * w; } const o = (y * GW + x) * 4; light[o] += r * K.k; light[o + 1] += g * K.k; light[o + 2] += l * K.k; }
    }
    for (let i = 0; i < light.length; i++) light[i] = light[i] / (1 + light[i] * 0.28);
  }
}
const same2 = (a, b) => JSON.stringify(a.when) === JSON.stringify(b.when);

export const GRID = { w: GW, h: GH }, NOISE_SIZE = NOISE;
export const airUniforms = () => ({ uAir: [0, 0, 0, 0], uFree: [0, 0], uBlank: new Uint32Array(8), uLite: false, uSky: [0, 0], uSkyC: new Float32Array(9), uSkyAt: [0, 0, 0, 0], uStarAt: new Float32Array(6), uPlanet: [0, 0, 1, 0], uPlanetC: new Float32Array(6), uFog: [0, 0], uFogC: [0, 0, 0], uFogAt: [0, 0, 0, 0], uBeam: [0, 0, 0], uBeamC: [0, 0, 0], uSpeck: [0, 0, 1, 0], uSpeckC: [0, 0, 0], uSpeckAt: new Float32Array(6), uGlit: 0, uNearAt: [0, 0], uShadow: 0, uLight: [1, 0], uFlash: 0, uLine: 0, uBolts: 0, uBolt: new Float32Array(BOLTS * 4), uBoltW: new Float32Array(BOLTS), uBoltC: [0, 0, 0], uBoltBox: [0, 0, 0, 0] });
export function setAir(u, S, lite) {
  const v = (k, x) => { u[k].value = x; }; v('uAir', [S.on, S.dim, S.time, 0]); v('uFree', S.free); v('uBlank', S.blank); v('uLite', !!lite); v('uSky', S.sky); v('uSkyC', S.skyC); v('uSkyAt', S.skyAt); v('uStarAt', S.starAt); v('uPlanet', S.planet); if (S.planetC) v('uPlanetC', S.planetC); v('uFog', S.fog); v('uFogC', S.fogC); v('uFogAt', S.fogAt); v('uBeam', S.beam); v('uBeamC', S.beamC); v('uSpeck', S.speck); v('uSpeckC', S.speckC); v('uSpeckAt', S.speckAt);
  v('uGlit', lite ? 0 : S.glit); v('uNearAt', S.nearAt); v('uShadow', S.shadow); v('uLight', S.light); v('uFlash', S.flash); v('uLine', S.line); v('uBolts', S.flash > 0 ? S.bolts : 0); if (S.flash > 0) { v('uBolt', S.bolt); v('uBoltW', S.boltW); v('uBoltBox', S.boltBox); } v('uBoltC', S.boltC);
}

/* drawing --------------------------------------------------------------------- */
// Clouds that repeat without a seam, made once: three different ones, and fine threads. 0.5 is the average.
export const NOISE_FS = `
precision highp float; precision highp int; in vec2 vP; out vec4 o;
uint mixed(uint h) { h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15; h *= 0x846ca68bu; return h ^ (h >> 16); }
vec2 slope(ivec2 c, int n, uint seed) { c = ivec2((c.x % n + n) % n, (c.y % n + n) % n); float a = float(mixed(uint(c.x) * 374761393u + uint(c.y) * 668265263u + seed * 2246822519u) & 65535u) / 65536.0 * 6.28318; return vec2(cos(a), sin(a)); }
float waves(vec2 p, int n, uint seed) { vec2 q = p * float(n); ivec2 i = ivec2(floor(q)); vec2 f = q - vec2(i), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(dot(slope(i, n, seed), f), dot(slope(i + ivec2(1, 0), n, seed), f - vec2(1, 0)), u.x), mix(dot(slope(i + ivec2(0, 1), n, seed), f - vec2(0, 1)), dot(slope(i + ivec2(1), n, seed), f - vec2(1)), u.x), u.y); }
float cloud(vec2 p, int n, uint seed, int k) { float s = 0.0, a = 1.0; for (int i = 0; i < 8; i++) { if (i >= k) break; s += waves(p, n, seed + uint(i) * 17u) * a; a *= 0.6; n *= 2; } return s; }
void main() {
  vec2 p = vP, w = vec2(cloud(p, 4, 101u, 5), cloud(p, 4, 202u, 5)), v = vec2(cloud(p, 5, 303u, 5), cloud(p, 5, 404u, 5));
  float a = cloud(p + w * 0.085, 4, 1u, 8), b = cloud(p + v * 0.12, 5, 2u, 8), c = cloud(p + w.yx * 0.06, 3, 3u, 7), d = cloud(p + v.yx * 0.10, 4, 5u, 7);
  o = clamp(vec4(vec3(a, b, c) / 0.36 / 6.0 + 0.5, exp(-abs(d) * 9.0)), 0.0, 1.0);
}`;
// The near layer's shape, blurred. First sideways (from the layers at their own size), then up and down.
export const BLUR_FS = wide => `
precision highp float; precision highp int; in vec2 vP; out vec4 o; uniform sampler2D tLayers, tHalf; uniform bool uDown;
void main() { ivec2 q = ivec2(gl_FragCoord.xy); float s = 0.0, n = 0.0;
  for (int i = -5; i <= 5; i++) { float w = exp(-float(i * i) / 9.0); ivec2 p = uDown ? ivec2(q.x, clamp(q.y + i, 0, 119)) : ivec2(clamp(q.x + i, 0, ${wide / 2 - 1}), q.y);
    s += w * (uDown ? texelFetch(tHalf, p, 0).r : (texelFetch(tLayers, p * 2, 0).a + texelFetch(tLayers, p * 2 + 1, 0).a) * 0.5); n += w; }
  o = vec4(s / n); }`;

// What both halves of the drawing know: numbers that look random, and how to pack a soft colour in 8 bits without steps.
const BASE = `
uniform vec4 uAir; uniform vec2 uFree; uniform bool uLite; uniform float uShadow; uniform vec2 uLight;
uniform vec2 uSky; uniform vec2 uFog; uniform vec3 uBeam; uniform vec4 uPlanet;
uint mixed(uint h) { h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15; h *= 0x846ca68bu; return h ^ (h >> 16); }
float grain() { return (float(mixed(uint(gl_FragCoord.x) * 1973u + uint(gl_FragCoord.y) * 9277u) & 255u) / 255.0 - 0.5) / 255.0; }`;

// The soft part, at half the detail. A: clouds, and fog in the middle. B: light, and shadow. C: fog in front, beams, and
// the bands of the planet. The colours are square roots, which gives the dark ones more steps.
export const VEIL_FS = `
precision highp float; precision highp int; in vec2 vP; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB; layout(location = 2) out vec4 oC;
uniform vec2 uSize; uniform sampler2D tNoise, tShade; uniform highp sampler2D tLight; uniform vec3 uSkyC[3]; uniform vec4 uSkyAt, uFogAt;` + BASE + `
vec4 clouds(vec2 p) { return (texture(tNoise, p / ${SPAN}.0) - 0.5) * 6.0; }
float rays(vec2 p) { float a = atan(p.x - uBeam.y, p.y + 105.0), t = uBeam.z, s = sin(a * 34.0 + 0.66 * t) + sin(a * 61.0 - 0.93 * t + 2.0) + sin(a * 17.0 + 0.39 * t + 4.0); return smoothstep(0.2, 2.6, s) * max(0.0, 1.0 - p.y / uSize.y * 0.72) * (0.78 + 0.10 * clouds(p + vec2(t * 2.0, t)).b); }
vec3 shine(vec2 p) { vec2 q = clamp(p / ${CELL}.0 - 0.5, vec2(0.0), vec2(${GW - 1}.0, ${GH - 1}.0)); ivec2 i = ivec2(floor(q)), j = min(i + 1, ivec2(${GW - 1}, ${GH - 1})); vec2 f = q - vec2(i); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(texelFetch(tLight, i, 0).rgb, texelFetch(tLight, ivec2(j.x, i.y), 0).rgb, f.x), mix(texelFetch(tLight, ivec2(i.x, j.y), 0).rgb, texelFetch(tLight, j, 0).rgb, f.x), f.y); }
void main() {
  vec2 p = vP; vec3 c = vec3(0.0), l = vec3(0.0); float fog = 0.0, front = 0.0, ray = 0.0, dark = 0.0, band = 0.5;
  if (uSky.x > 0.0) { float a = smoothstep(-0.5, 2.3, clouds(p + uSkyAt.xy).r), b = smoothstep(-0.3, 2.4, clouds(p * 0.8 + uSkyAt.zw + 97.0).g); c = a * uSkyC[0] * 0.62 + b * uSkyC[1] * 0.55 + a * b * uSkyC[2] * 0.6; }
  if (uPlanet.w > 0.5) band = clouds(p * 0.7 - uPlanet.xy * 0.7 + vec2(uAir.z * 0.8, 40.0)).b / 6.0 + 0.5;
  if (uFog.x > 0.0) fog = smoothstep(-0.7, 2.1, clouds(p + uFogAt.xy).r); if (uFog.y > 0.0) front = smoothstep(0.0, 2.8, clouds(p * 0.9 + uFogAt.zw + 211.0).b);
  if (uBeam.x > 0.0) ray = rays(p); if (uLight.y > 0.0) l = shine(p); if (uShadow > 0.0) dark = texture(tShade, (p - vec2(3.5, 5.5) + vec2(16.0, 0.0)) / vec2(352.0, 240.0)).r;
  float g = grain(); oA = vec4(sqrt(c * 0.5), fog) + g; oB = vec4(sqrt(l * 0.25), dark) + g; oC = vec4(front, ray * 0.7, band, 1.0) + g;
}`;

export const AIR_FS = BASE + `
uniform uvec4 uBlank[2];
bool bare(float at) { int y = int(at); return y >= 0 && y < 256 && (uBlank[y >> 7][(y >> 5) & 3] >> uint(y & 31) & 1u) == 1u; } // a black line: see blank()
uniform sampler2D tVeilA, tVeilB, tVeilC;
uniform vec2 uStarAt[3]; uniform vec3 uPlanetC[2]; uniform vec3 uFogC, uBeamC; uniform vec4 uSpeck; uniform vec3 uSpeckC; uniform vec2 uSpeckAt[3];
uniform float uGlit, uFlash, uLine; uniform vec2 uNearAt; uniform int uBolts; uniform vec4 uBolt[${BOLTS}]; uniform float uBoltW[${BOLTS}]; uniform vec3 uBoltC; uniform vec4 uBoltBox;
vec4 dice(ivec2 c, uint seed) { uint h = mixed(uint(c.x & ${ROUND - 1}) * 374761393u + uint(c.y & ${ROUND - 1}) * 668265263u + seed * 974634777u); return vec4(h & 255u, (h >> 8) & 255u, (h >> 16) & 255u, h >> 24) / 255.0; }
vec3 starry(vec2 p) {
  vec3 s = vec3(0.0); float t = uAir.z; float cells[3] = float[3](${STARS.map(v => v.toFixed(1)).join()});
  for (int i = uLite ? 1 : 0; i < 3; i++) { vec2 q = p + uStarAt[i]; float n = cells[i]; ivec2 c = ivec2(floor(q / n)); vec4 h = dice(c, uint(i) + 11u); if (h.w > 0.72 * min(uSky.y, 1.3)) continue;
    vec2 d = q - (vec2(c) + 0.12 + 0.76 * h.xy) * n; float r = (i == 0 ? 0.30 : i == 1 ? 0.42 : 0.6) * (0.75 + 0.5 * h.z); s += exp(-dot(d, d) / (r * r)) * (i == 0 ? 0.5 : i == 1 ? 0.8 : 1.0) * (0.78 + 0.22 * sin(t * (1.0 + 3.0 * h.x) + h.y * 6.3)) * mix(vec3(0.74, 0.83, 1.0), vec3(1.0, 0.9, 0.78), step(0.6, h.z)); }
  return s;
}
vec3 space(vec2 p, vec3 sky, float band) {
  vec3 c = sky * uSky.x * (1.0 + 0.7 * uFlash);
  if (uSky.y > 0.0) c += starry(p);
  if (uPlanet.w > 0.5) {
    vec2 u = (p - uPlanet.xy) / uPlanet.z; float q = dot(u, u), l = sqrt(q);
    if (l < 1.9) { float z = sqrt(max(0.0, 1.0 - q)), lit = clamp(-0.72 * u.x - 0.45 * u.y + 0.42 * z, 0.0, 1.0), w = 0.5 + 0.5 * sin(u.y * 11.0 + band * 0.8), e = 1.6 / (uPlanet.z * 4.0);
      c = mix(c, mix(uPlanetC[0], uPlanetC[1], w) * pow(lit, 0.8) * 0.62, 1.0 - smoothstep(1.0 - e, 1.0 + e, l)); if (l > 1.0) c += exp(-(l - 1.0) * 16.0) * clamp(-0.75 * u.x - 0.5 * u.y + 0.25, 0.0, 1.0) * mix(uPlanetC[0], vec3(0.35, 0.55, 1.0), 0.6) * 0.55; }
  }
  if (uFlash > 0.0 && p.x > uBoltBox.x && p.x < uBoltBox.y && p.y < uBoltBox.z) {
    float core = 0.0, halo = 0.0; for (int i = 0; i < uBolts; i++) { vec4 s = uBolt[i]; vec2 d = s.zw - s.xy, g = p - s.xy; float k = length(g - d * clamp(dot(g, d) / dot(d, d), 0.0, 1.0)), w = uBoltW[i]; core = max(core, w * (1.0 - smoothstep(0.35 * w, 0.75 * w + 0.2, k))); halo = max(halo, w * (exp(-k * 0.55) * 0.75 + exp(-k * 0.11) * 0.34)); }
    c += (vec3(core) * 0.8 + halo * uBoltC) * uLine;
  }
  return c;
}
// specks in the air, in three sizes: each has a square of its own, in which it wanders
vec3 floating(vec2 p) {
  int kind = int(uSpeck.x); float t = uSpeck.w, sum = 0.0, hot = 0.0; float cells[3] = float[3](${SPECK.map(v => v.toFixed(1)).join()});
  for (int i = uLite ? 1 : 0; i < 3; i++) {
    vec2 q = p + uSpeckAt[i]; float n = cells[i], big = i == 0 ? 0.72 : i == 1 ? 1.0 : 1.45; ivec2 c = ivec2(floor(q / n)); vec4 h = dice(c, uint(i) + 31u), g = dice(c, uint(i) + 57u); if (g.w > 0.8 * min(1.25, 0.4 + uSpeck.y * 0.6)) continue;
    vec2 way = vec2(sin(t * (0.4 + h.x) + h.y * 6.3), kind == 1 ? cos(t * (0.5 + h.z) + h.x * 6.3) : 0.0) * n * (kind == 2 ? 0.06 : kind == 3 ? 0.03 : 0.1), d = q - (vec2(c) + 0.24 + 0.52 * h.xy) * n - way; float l = length(d);
    if (kind == 1) { float k = max(0.0, sin(t * (1.1 + 1.6 * h.z) + g.x * 6.3)); sum += exp(-l * l / (6.8 * big * uSpeck.z * uSpeck.z)) * 0.4 * k; hot += exp(-l * l / (0.5 * big * uSpeck.z * uSpeck.z)) * k; }
    else if (kind == 2) { float r = (0.42 + 0.4 * h.z) * uSpeck.z * sqrt(big), k = 0.5 + 0.5 * sin(t * (6.0 + 8.0 * g.x) + g.y * 6.3); sum += exp(-l * l / (r * r)) * 1.25 * k + exp(-l * l / (r * r * 14.0)) * 0.16 * k; }
    else if (kind == 4) { float r = (1.3 + 1.7 * h.z) * uSpeck.z * big; sum += (1.0 - smoothstep(0.0, 0.5, abs(l - r))) * 0.5 + (1.0 - smoothstep(0.0, 0.7, length(d + r * 0.38))) * 0.5; }
    else { float r = (kind == 3 ? 0.35 + 0.3 * h.z : 0.6 + 1.0 * h.z) * uSpeck.z * big; sum += exp(-l * l / (r * r)) * (0.3 + 0.55 * g.y) * (kind == 3 ? 0.8 : 1.0); }
  }
  return (uSpeckC * sum + mix(uSpeckC, vec3(1.0), 0.6) * hot) * min(uSpeck.y, 1.6);
}
// Bright places of the scenery that flash up now and then. at: the same place on the scenery
float sparkle(vec2 p, vec2 to) {
  vec2 q = p + uNearAt; ivec2 c = ivec2(floor(q / 24.0)); vec4 g = dice(c, 91u); float k = pow(max(0.0, sin(uAir.z * (1.1 + 1.3 * g.x) + g.y * 6.3)), 12.0) * uGlit; if (k < 0.02) return 0.0;
  for (int i = 0; i < 4; i++) { vec4 h = dice(c, 92u + uint(i)); vec2 e = (0.22 + 0.56 * h.xy) * 24.0, s = (vec2(c) * 24.0 + e) - uNearAt; ivec2 S = ivec2(floor(s - to)); if (S.x < 0 || S.y < 0 || S.x >= int(uSize.x) || S.y >= int(uSize.y)) continue; vec3 l = texelFetch(tLayers, ivec2(S.x + 16, S.y), 0).rgb;
    if (dot(l, vec3(0.3, 0.45, 0.25)) > 0.66) { vec2 d = abs(p - vec2(S) - 0.5 - to); float L = 5.0 * k + 1.0, a = max(0.0, 1.0 - d.x / L), b = max(0.0, 1.0 - d.y / L); return k * min(1.0, a * a * (1.0 - smoothstep(0.1, 0.5, d.y)) + b * b * (1.0 - smoothstep(0.1, 0.5, d.x)) + exp(-dot(d, d) * 0.9)); } }
  return 0.0;
}
// back, b and a: the empty background, the far layer and the near one. s: the sprites
void air(vec2 p, inout vec3 back, inout vec4 b, inout vec4 a, inout vec4 s) {
  if (uAir.x <= 0.0 || p.y < uFree.x || p.y >= uSize.y - uFree.y) return; float dim = uAir.y, on = uAir.x; vec2 to = uWay ? texelFetch(tWay, ivec2(0, int(p.y)), 0).xy : vec2(0.0);
  // the soft part: see VEIL_FS. The shadow and the light on the scenery go along with it
  vec2 at = vec2(p.x, uSize.y - p.y) / uSize; vec4 vA = vec4(0.0), vB = vec4(0.0), vC = vec4(0.0);
  vec3 k = back; vec4 B = b, A = a; float near = max(back.r, max(back.g, back.b)), open = 1.0 - smoothstep(0.08, 0.3, near);
  if (bare(p.y)) { if (max(a.r, max(a.g, a.b)) < 0.1) A = vec4(0.0); if (max(b.r, max(b.g, b.b)) < 0.1) B = vec4(0.0); if (near < 0.1) { k = vec3(0.0); open = 1.0; } }
  bool seen = A.a < 1.0, deep = seen && B.a < 1.0 && open > 0.0; // each picture is only read where it shows
  if (deep && uSky.x > 0.0 || seen && uFog.x > 0.0) vA = texture(tVeilA, at); if (uLight.y > 0.0 || seen && uShadow > 0.0 && !uWay) vB = texture(tVeilB, at);
  if (uBeam.x > 0.0 || uFog.y > 0.0 || deep && uPlanet.w > 0.5) vC = texture(tVeilC, at);
  if (deep) k += space(p, vA.rgb * vA.rgb * 2.0, (vC.b - 0.5) * 6.0) * dim * open;
  if (uLight.x < 1.0 || uLight.y > 0.0) { vec3 L = vB.rgb * vB.rgb * 4.0 * uLight.y; B.rgb *= uLight.x + 0.06 + L * 1.25; B.rgb += L * 0.035 * B.a; A.rgb *= uLight.x + 0.08 + L * 1.35; k += L * 0.055 * open; }
  if (uFlash > 0.0) { B.rgb *= 1.0 + 0.45 * uFlash; A.rgb *= 1.0 + 0.2 * uFlash; }
  if (uShadow > 0.0 && seen) { float d = 1.0 - uShadow * (uWay ? texture(tVeilB, vec2(p.x - to.x, uSize.y - p.y + to.y) / uSize).a : vB.a); k *= d; B.rgb *= d; }
  if (uFog.x > 0.0) { float f = vA.a * 0.62 * uFog.x; f = min(f, 0.9); vec3 c = uFogC * 0.62 * dim * (1.0 + 0.5 * uFlash); k = k * (1.0 - f) + c * f; B.rgb = B.rgb * (1.0 - f) + c * f * B.a; }
  if (uBeam.x > 0.0) { float r = vC.g / 0.7 * uBeam.x; vec3 c = uBeamC * r * 0.34 * dim; k += c; B.rgb += c * B.a; A.rgb += c * 0.4 * A.a; }
  if (uFog.y > 0.0) { float f = min(0.6, vC.r * 0.42 * uFog.y); vec3 c = uFogC * dim; k = k * (1.0 - f) + c * f; B.rgb = B.rgb * (1.0 - f) + c * f * B.a; A.rgb = A.rgb * (1.0 - f) + c * f * A.a; f *= 0.35 * on; s.rgb = s.rgb * (1.0 - f) + c * f * s.a; }
  if (uGlit > 0.0) { float g = sparkle(p, to) * dim; A.rgb += g * A.a; B.rgb += g * 0.5 * B.a; k += g * 0.5; }
  if (uSpeck.y > 0.0) { vec3 c = floating(p) * dim; k += c; B.rgb += c * B.a; A.rgb += c * A.a; }
  k += grain(); // no bands in the dark
  back = mix(back, k, on); b = mix(b, B, on); a = mix(a, A, on);
}`;
