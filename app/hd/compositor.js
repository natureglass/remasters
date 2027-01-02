// Draws the captured frame with Three.js, swapping in HD art where a pack provides it.
import * as T from '../../vendor/three.js';
import { LINES, SLOTS } from '../capture.js';
import { tint } from './matcher.js';
import { keyOfHash } from './bands.js';
import { Ahead } from './ahead.js';
import { AIR_FS, AIR_BASE, ECHO_FS, VEIL_FS, NOISE_FS, BLUR_FS, HALO_FS, NOISE_SIZE, GRID as AIR, airUniforms, setAir } from './atmosphere.js';

const PAGE = 2048, GRID = 6, SLOT = Math.floor(PAGE / GRID), FADE = 9, CRAMS = 8, REFS = 1024, EDGE = 2;

// A painted background, cut into squares that each take one place on the atlas pages.
class Room {
  constructor(pack, s, scale) {
    this.pack = pack; this.s = s; this.scale = scale; this.slots = null; this.up = 0; this.used = 0; this.view = 0;
    const cell = this.cell = 8 * scale, n = this.n = Math.floor((SLOT - EDGE * 2) / cell); this.cols = Math.ceil(s.w / n); this.parts = [];
    for (let R = 0; R < s.h; R += n) for (let C = 0; C < s.w; C += n) this.parts.push({ i: this.parts.length, x: C * cell, y: R * cell, w: Math.min(n, s.w - C) * cell, h: Math.min(n, s.h - R) * cell, row: R + n / 2 });
    this.need = this.parts.length;
  }
  part(C, R) { return Math.floor(R / this.n) * this.cols + Math.floor(C / this.n); }
  get done() { return this.up === this.need; }
  at(C, R) { const s = this.slots?.[this.part(C, R)]; return s && s.up ? [s.x + EDGE + (C % this.n) * this.cell, s.y + EDGE + (R % this.n) * this.cell, s.page, this.scale] : null; }
}

const COMMON = `
precision highp float; precision highp int; precision highp usampler2D; precision highp sampler2DArray;
uniform usampler2D tVram, tLines, tSlots, tVis, tCells, tTiles;
uniform sampler2D tCram, tTint;
uniform highp sampler2DArray tAtlas;
uniform vec2 uSize;
uvec4 lineA(int y) { return texelFetch(tLines, ivec2(0, y), 0); } // flags snap cram nobj
uvec4 lineB(int y) { return texelFetch(tLines, ivec2(1, y), 0); } // ashift bshift a0 a1
uvec4 lineC(int y) { return texelFetch(tLines, ivec2(2, y), 0); } // w0 w1 maskorder blank0
uvec4 lineD(int y) { return texelFetch(tLines, ivec2(3, y), 0); }
uint pix(uint snap, uint tile, int x, int y) {
  int a = int(tile) * 32 + y * 4 + ((x >> 1) ^ 1);
  uint b = texelFetch(tVram, ivec2(a & 255, (a >> 8) + int(snap) * 256), 0).r;
  return (x & 1) == 1 ? b & 15u : b >> 4;
}
vec3 cram(uint idx, uint row) { return texelFetch(tCram, ivec2(int(idx), int(row)), 0).bgr; }
vec4 tinted(vec4 c, uint row, uint cr) {
  int x = int(min(cr, ${CRAMS - 1}u)) * 2;
  vec4 g = texelFetch(tTint, ivec2(x, int(row)), 0), o = texelFetch(tTint, ivec2(x + 1, int(row)), 0);
  return vec4(clamp(c.rgb * g.rgb + o.rgb * c.a, 0.0, c.a), c.a);
}`;

// Smooth pixels: what isn't painted yet is enlarged with clean lines instead of blocks. n: the 5 by 5 pixels around this
// spot, the corners unused. t: the place inside the middle one. A corner of a pixel takes the colour next to it where a
// line runs across it: at 45 degrees, or flatter or steeper when the pixels further on say so. Colours that are nearly
// the same flow into each other.
const SMOOTH = `
uniform float uSoft; // 0: off, or how many screen pixels one of the game takes
vec4 hue(vec4 c) { return vec4(dot(c.rgb, vec3(0.299, 0.587, 0.114)) * 3.0, dot(c.rgb, vec3(-0.169, -0.331, 0.5)) * 0.9, dot(c.rgb, vec3(0.5, -0.419, -0.081)) * 0.9, c.a * 3.0); }
float apart(vec4 a, vec4 b) { vec4 d = abs(a - b); return d.x + d.y + d.z + d.w; }
vec4 redraw(vec4 n[25], vec2 t) {
  vec4 h[25]; for (int i = 0; i < 25; i++) h[i] = hue(n[i]); vec4 E = n[12], hE = h[12], c = E;
  { // soft: towards the nearest neighbours, as far as they look alike
    vec2 g = t - 0.5; ivec2 s = ivec2(g.x < 0.0 ? -1 : 1, g.y < 0.0 ? -1 : 1); vec2 w = abs(g); w = w * w * (3.0 - 2.0 * w) * 1.0; int ix = 12 + s.x, iy = 12 + s.y * 5, id = iy + s.x;
    float kx = 1.0 - smoothstep(0.16, 0.6, apart(hE, h[ix])), ky = 1.0 - smoothstep(0.16, 0.6, apart(hE, h[iy])), kd = min(1.0 - smoothstep(0.16, 0.6, apart(hE, h[id])), max(kx, ky));
    vec4 X = mix(E, n[ix], kx), Y = mix(E, n[iy], ky), D = mix(E, n[id], kd); c = mix(mix(E, X, w.x), mix(Y, D, w.x), w.y);
  }
  float aa = 0.55 / uSoft;
  for (int k = 0; k < 4; k++) {
    int sx = (k & 1) == 0 ? 1 : -1, sy = k < 2 ? 5 : -5; vec2 q = vec2(sx > 0 ? t.x : 1.0 - t.x, sy > 0 ? t.y : 1.0 - t.y); if (q.x + q.y < 0.9) continue;
    int iF = 12 + sx, iH = 12 + sy; vec4 F = h[iF], H = h[iH]; float eF = apart(hE, F), eH = apart(hE, H); if (eF < 0.02 || eH < 0.02) continue;
    vec4 B = h[12 - sy], D = h[12 - sx], C = h[iF - sy], G = h[iH - sx], I = h[iH + sx], F4 = h[iF + sx], H5 = h[iH + sy], I4 = h[iH + sx + sx], I5 = h[iH + sy + sx];
    float red = apart(hE, C) + apart(hE, G) + apart(I, H5) + apart(I, F4) + 4.0 * apart(H, F), blue = apart(H, D) + apart(H, I5) + apart(F, I4) + apart(F, B) + 4.0 * apart(hE, I); if (red >= blue) continue;
    const float S = 0.12; bool go = (apart(F, B) > S && apart(F, C) > S) || (apart(H, D) > S && apart(H, G) > S) || (apart(hE, I) < S && ((apart(F, F4) > S && apart(F, I4) > S) || (apart(H, H5) > S && apart(H, I5) > S))) || apart(hE, G) < S || apart(hE, C) < S; if (!go) continue;
    float fg = apart(F, G), hc = apart(H, C), v = smoothstep(-aa, aa, (q.x + q.y - 1.5) * 0.7071);
    if (2.0 * fg <= hc && apart(hE, G) > S && apart(D, G) > S) v = max(v, smoothstep(-aa, aa, (q.y + 0.5 * q.x - 1.0) * 0.8944));
    if (fg >= 2.0 * hc && apart(hE, C) > S && apart(B, C) > S) v = max(v, smoothstep(-aa, aa, (q.x + 0.5 * q.y - 1.0) * 0.8944));
    c = mix(c, eF <= eH ? n[iF] : n[iH], v);
  }
  return c;
}`;

const SPRITE_VS = `
precision highp float; precision highp int;
in vec3 position; in vec4 aRect; in uvec4 aA; in uvec4 aB; in vec4 aC; in vec4 aD;
uniform vec2 uSize; uniform float uSoft; uniform bool uFlat;
flat out uvec4 vA; flat out uvec4 vB; flat out vec4 vC; out vec2 vL; out float vY; out float vX; flat out vec2 vWH;
void main() {
  vec2 p = position.xy + 0.5; p.y = 1.0 - p.y;
  vL = p * aRect.zw; vWH = aRect.zw; vec2 s = aRect.xy + vL;
  if (aA.x == 2u) { vec2 d = (p - 0.5) * aRect.zw; float a = aC.y, c = cos(a), n = sin(a); s = aRect.xy + aRect.zw * 0.5 + vec2(d.x * c - d.y * n, d.x * n + d.y * c); } // a particle, which may be turned
  if (aA.x == 0u && uSoft > 0.0) { vec2 g = (p * 2.0 - 1.0); s += g; vL += g; } // a line can bulge out a bit
  vY = s.y; vX = s.x; vA = aA; vB = aB; vC = aC;
  if (!uFlat) s += aD.xy; // smooth motion: drawn on its way, but with the lines of its own place
  gl_Position = vec4(s.x / uSize.x * 2.0 - 1.0, 1.0 - s.y / uSize.y * 2.0, 0.0, 1.0);
}`;
// Particles: vA = kind order shape seed, vB = hot, middle and cool colour, vC = age turn priority strength
const FX = `
float rand(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rand(i), rand(i + vec2(1, 0)), f.x), mix(rand(i + vec2(0, 1)), rand(i + vec2(1, 1)), f.x), f.y); }
float clouds(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.7) * 0.29 + noise(p * 4.3 + 3.1) * 0.16; }
vec3 rgb(uint c) { return vec3(float((c >> 16) & 255u), float((c >> 8) & 255u), float(c & 255u)) / 255.0; }
vec3 ramp(float h, uvec4 B) { vec3 c = mix(rgb(B.z) * 0.55, rgb(B.z), smoothstep(0.0, 0.2, h)); c = mix(c, rgb(B.y), smoothstep(0.15, 0.55, h)); return mix(c, rgb(B.x), smoothstep(0.5, 0.95, h)); }
vec4 light(vec3 c, float k) { return vec4(c * k, clamp(max(c.r, max(c.g, c.b)) * k * 0.3, 0.0, 1.0)); } // adds to what is behind it
vec4 particle(uint shape, vec2 u, float t, float k, float seed, uvec4 B) {
  float r = length(u); vec2 at = u * 1.7 + seed * vec2(0.37, 0.91);
  if (shape == 0u) { float g = max(0.0, 1.0 - r); return light(mix(rgb(B.y), rgb(B.x), g * g * g), g * g * k); }
  float even = float(B.w & 255u) / 255.0, sq = float((B.w >> 8) & 255u) / 255.0; // even 1: a smooth light instead of fire. sq 1: with corners instead of round
  if (shape == 1u) {
    float g = max(0.0, 1.0 - r); if (sq > 0.0) { vec2 v = abs(u) * (1.0 + 0.15 * sq); float n = 2.0 + 5.0 * sq; r = pow(pow(v.x, n) + pow(v.y, n), 1.0 / n); g = clamp((1.0 - r) * (1.0 + 0.7 * sq), 0.0, 1.0); k /= 1.0 + 0.5 * sq; } float q = g * (1.15 - t * 0.6); vec3 s = mix(rgb(B.z), rgb(B.y), smoothstep(0.02, 0.4, q)); s = mix(s, rgb(B.x), smoothstep(0.4, 0.95, q) * (1.0 - t) * (1.0 - t));
    vec4 calm = light(s, g * g * (3.0 - 2.0 * g) * (1.0 - t) * 0.8 * k); if (even >= 1.0) return calm;
    float n = clouds(at - vec2(0.0, t * 0.9)), e = r + (n - 0.5) * 0.95 * (1.0 - even) + t * t * 0.85, d = 1.0 - smoothstep(0.45 - 0.3 * even, 0.8, e); if (d <= 0.0) return calm * even;
    float m = clouds(at * 1.9 + vec2(3.7, t * 1.3)), h = clamp((1.0 - e) * 1.25 * (1.0 - t * 0.7) + (m - 0.5) * 0.9 * (1.0 - even) + 0.08, 0.0, 1.0), a = d * (1.0 - smoothstep(0.7, 1.0, t)) * k; vec3 c = ramp(h, B);
    return mix(vec4(c * a * (0.8 + 0.4 * h), a * (1.0 - 0.2 * h)), calm, even);
  }
  if (shape == 2u) {
    float n = clouds(at + vec2(0.0, t * 0.7)), d = 1.0 - smoothstep(0.35, 0.95, r + (n - 0.5) * 0.8), a = d * k * smoothstep(0.0, 0.15, t) * (1.0 - t) * (1.0 - t * 0.4);
    vec3 c = mix(vec3(0.10, 0.10, 0.12), vec3(0.36, 0.34, 0.35), clamp(n * 1.3 - u.y * 0.35, 0.0, 1.0)); c = mix(c, rgb(B.z), 0.35 * (1.0 - t)); return vec4(c * a, a);
  }
  if (shape == 3u) { float w = 1.0 - abs(u.y), l = smoothstep(-1.0, 0.75, u.x) * (1.0 - smoothstep(0.75, 1.0, u.x)); return light(mix(rgb(B.y), rgb(B.x), l * w), w * l * 1.5 * (1.0 - t * t) * k); }
  if (shape == 4u) { float w = 0.05 + 0.16 * (1.0 - t), g = max(0.0, 1.0 - abs(r - 0.82) / w); return light(mix(rgb(B.y), rgb(B.x), 0.5), g * g * k * (0.75 + 0.5 * noise(u * 5.0 + seed))); }
  if (shape == 6u) { // a jet: from the middle upwards, and the whole is turned. B.w holds length, width, how far the tip leans, and how wild it is
    vec4 q = vec4(B.w & 255u, (B.w >> 8) & 255u, (B.w >> 16) & 255u, B.w >> 24) / 255.0; float R = q.w, T = t * 60.0;
    float beat = noise(vec2(T * 0.21, seed)) * 0.65 + noise(vec2(T * 0.55, seed + 9.0)) * 0.35, L = max(0.01, q.x * (1.0 + R * (beat - 0.62) * 0.9)), a = -u.y / L, lean = (q.z * 2.0 - 1.0) * a * abs(a);
    float s = (u.x - lean) / max(0.004, q.y * 0.5), z = max(a, 0.0); s += (noise(vec2(z * 3.2 - T * 0.16, seed * 1.7)) - 0.5) * 2.4 * R * z; s += (noise(vec2(z * 7.0 - T * 0.31, seed * 3.1 + s)) - 0.5) * 0.9 * R * smoothstep(0.1, 0.7, z);
    float body = mix(0.72, 1.0, smoothstep(0.0, 0.22, z)) * sqrt(max(0.0, 1.0 - z)) * (1.0 - 0.35 * z), e = a < 0.0 ? length(vec2(s / 0.72, a * L / max(0.004, q.y * 0.36))) : abs(s) / max(0.02, body); if (e >= 1.6 || a > 1.0) return vec4(0.0);
    float in_ = 1.0 - smoothstep(0.25, 1.0, e), h = clamp((1.0 - e * 0.62) * (1.12 - z * 0.95), 0.0, 1.0), A = in_ * (1.0 - smoothstep(0.55, 1.0, z) * 0.75), halo = max(0.0, 1.0 - e / 1.6); vec3 c = mix(rgb(B.z), rgb(B.y), smoothstep(0.08, 0.42, h)); c = mix(c, rgb(B.x), smoothstep(0.45, 0.82, h));
    return vec4(c * A * 1.05, A * 0.8) * k + light(rgb(B.y), halo * halo * 0.28 * (1.0 - z) * k);
  }
  float g = max(0.0, 1.0 - r), s = max(0.0, 1.0 - abs(u.x) * 14.0 * (0.3 + r)) + max(0.0, 1.0 - abs(u.y) * 14.0 * (0.3 + r)); return light(rgb(B.x), (g * g * 1.6 + s * g * 0.8) * k);
}`;
const SPRITE_FS = COMMON + FX + SMOOTH + `
uniform bool uFlat, uBare; uniform sampler2D tFlat; in float vX;
flat in uvec4 vA; flat in uvec4 vB; flat in vec4 vC; in vec2 vL; in float vY; flat in vec2 vWH;
layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oInfo;
uint own(ivec2 p, int y) { // the colour number of a sprite at one of its pixels, 0 for nothing
  ivec2 wh = ivec2(int(vA.z >> 2) + 1, int(vA.z & 3u) + 1); if (p.x < 0 || p.y < 0 || p.x >= wh.x * 8 || p.y >= wh.y * 8 || y < 0 || y >= int(uSize.y)) return 0u;
  if (p.x >= int(texelFetch(tVis, ivec2(int(vA.w), y), 0).r) * 8) return 0u; if ((vA.y & 0x800u) != 0u) p.x = wh.x * 8 - 1 - p.x; if ((vA.y & 0x1000u) != 0u) p.y = wh.y * 8 - 1 - p.y;
  return pix(lineA(y).y, (vA.y + uint((p.x >> 3) * wh.y + (p.y >> 3))) & 0x7ffu, p.x & 7, p.y & 7);
}
vec4 near(ivec2 p, ivec2 at) { uint c = own(p, at.y); if (c != 0u) return vec4(cram(((vA.y >> 9) & 48u) | c, lineA(at.y).z), 1.0); ivec2 wh = ivec2(int(vA.z >> 2) + 1, int(vA.z & 3u) + 1) * 8; if (p.x >= 0 && p.y >= 0 && p.x < wh.x && p.y < wh.y) return vec4(0.0); return at.x < 0 || at.y < 0 || at.x >= int(uSize.x) || at.y >= int(uSize.y) ? vec4(0.0) : texelFetch(tFlat, ivec2(at.x, int(uSize.y) - 1 - at.y), 0); } // next to it: the other sprites of the same thing
void main() {
  if (uFlat && vA.x != 0u || uBare && (vA.x == 2u || max(vWH.x, vWH.y) < 15.0)) discard; // uBare: no particles, and nothing as small as a shot
  int y = int(floor(vY)); if (vA.x == 0u && uSoft > 0.0 && !uFlat) {
    ivec2 p = ivec2(floor(vL)), at = ivec2(int(floor(vX)), y); uint c = own(p, y), i = ((vA.y >> 9) & 48u) | c; bool ste = y >= 0 && y < int(uSize.y) && (lineA(y).x & 2u) != 0u;
    if (!(ste && c != 0u && (i >= 62u || i == 14u || i == 30u || i == 46u))) {
      vec4 n[25]; n[12] = near(p, at); ivec2 wh = ivec2(int(vA.z >> 2) + 1, int(vA.z & 3u) + 1) * 8; if (c == 0u && n[12].a > 0.0) discard; bool same = true;
      for (int k = 0; k < 9; k++) { int q = (k / 3 + 1) * 5 + k % 3 + 1; if (q != 12) { ivec2 d = ivec2(k % 3 - 1, k / 3 - 1); n[q] = near(p + d, at + d); if (n[q] != n[12]) same = false; } }
      vec4 o = n[12]; if (!same) { for (int k = 0; k < 25; k++) { int a = k % 5 - 2, b = k / 5 - 2; if (max(abs(a), abs(b)) == 2) n[k] = abs(a) + abs(b) == 4 ? n[12] : near(p + ivec2(a, b), at + ivec2(a, b)); } o = redraw(n, fract(vL)); }
      if (o.a < 0.004) discard; oColor = o; oInfo = vec4(float(vA.y >> 15), 0.0, 0.0, 1.0) * o.a; return;
    }
  }
  if (vA.x == 1u) y = clamp(y, 0, int(uSize.y) - 1); if (y < 0 || y >= int(uSize.y)) discard;
  uvec4 L = lineA(y);
  if (vA.x == 0u) { // original sprite: vA = kind attr size row-in-tVis
    ivec2 p = ivec2(floor(vL)), wh = ivec2(int(vA.z >> 2) + 1, int(vA.z & 3u) + 1);
    if (p.x >= int(texelFetch(tVis, ivec2(int(vA.w), y), 0).r) * 8) discard;
    if ((vA.y & 0x800u) != 0u) p.x = wh.x * 8 - 1 - p.x;
    if ((vA.y & 0x1000u) != 0u) p.y = wh.y * 8 - 1 - p.y;
    uint t = (vA.y + uint((p.x >> 3) * wh.y + (p.y >> 3))) & 0x7ffu;
    uint c = pix(L.y, t, p.x & 7, p.y & 7); if (c == 0u) discard;
    uint i = ((vA.y >> 9) & 48u) | c;
    float op = 0.0;
    if ((L.x & 2u) != 0u) { if (i == 62u) op = 0.25; else if (i == 63u) op = 0.5; else if (i == 14u || i == 30u || i == 46u) op = 0.75; }
    oColor = vec4(cram(i, L.z), 1.0); oInfo = vec4(float(vA.y >> 15), op, 0.0, 1.0);
  } else if (vA.x == 2u) {
    uint m = lineC(y).z; if (m != 0u && vA.y >= m - 1u) discard;
    vec4 c = particle(vA.z, vL / vWH * 2.0 - 1.0, vC.x, vC.w, float(vA.w & 1023u), vB); if (max(c.a, max(c.r, c.g)) < 0.006) discard;
    c.rgb += (rand(vL * 91.7 + float(vA.w)) - 0.5) / 255.0; c.a = max(c.a, 0.012); oColor = clamp(c, 0.0, 1.0); oInfo = vec4(vC.z, 0.0, 0.0, 1.0) * oColor.a;
  } else { // HD picture: vA = kind order page tint, vB = atlas rect, vC = flips, priority
    uint m = lineC(y).z; if (m != 0u && vA.y >= m - 1u) discard;
    vec2 u = vL / vWH; if (vC.x > 0.5) u.x = 1.0 - u.x; if (vC.y > 0.5) u.y = 1.0 - u.y;
    vec4 c = textureLod(tAtlas, vec3((vec2(vB.xy) + u * vec2(vB.zw)) / ${PAGE}.0, float(vA.z)), 0.0);
    if (c.a < 0.004) discard;
    c = tinted(c, vA.w, L.z);
    oColor = c; oInfo = vec4(vC.z, 0.0, 0.0, 1.0) * c.a;
  }
}`;
const SCREEN_VS = `in vec3 position; out vec2 vP; uniform vec2 uSize; void main() { vP = vec2(position.x + 0.5, 0.5 - position.y) * uSize; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`;
const MARGIN = 16, WIDE = 320 + MARGIN * 2;
// The layers of the original at their own size, next to each other: A, B and the window
const LAYER_FS = COMMON + `
in vec2 vP; out vec4 o;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy); int p = q.x / ${WIDE}, x = q.x - p * ${WIDE}, y = q.y; o = vec4(0.0); if (y >= int(uSize.y)) return; uvec4 L = lineA(y); if ((L.x & 1u) == 0u) return;
  uint shift = p == 0 ? lineB(y).x : p == 1 ? lineB(y).y : 0u; int px = clamp(x - int(shift), 0, ${SLOTS * 8 - 1}); uint s = texelFetch(tSlots, ivec2(p * ${SLOTS} + px / 8, y), 0).r;
  int ix = px & 7, iy = int((s >> 16) & 7u); if ((s & 0x800u) != 0u) ix = 7 - ix; if ((s & 0x1000u) != 0u) iy = 7 - iy; uint c = pix(L.y, s & 0x7ffu, ix, iy); if (c != 0u) o = vec4(cram(((s >> 13) & 3u) * 16u + c, L.z), 1.0);
}`;
// The same layers once more, with a mark in alpha where a pixel looks like all of its neighbours. Most of a picture does,
// and there is nothing to smooth there. 0: nothing here, 1/3: nothing here nor around it, 2/3: a pixel, 1: one of many alike.
const MARK_FS = `precision highp float; precision highp int; in vec2 vP; out vec4 o; uniform sampler2D tLayers;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy); int p = q.x / ${WIDE} * ${WIDE}; vec4 c = texelFetch(tLayers, q, 0); bool same = true;
  for (int k = 0; k < 9; k++) { ivec2 d = ivec2(clamp(q.x + k % 3 - 1, p, p + ${WIDE - 1}), clamp(q.y + k / 3 - 1, 0, int(uSize.y) - 1)); if (texelFetch(tLayers, d, 0) != c) same = false; }
  o = vec4(c.rgb, (c.a * 2.0 + (same ? 1.0 : 0.0)) / 3.0);
}`.replace('uniform sampler2D', 'uniform vec2 uSize; uniform sampler2D');
// air: with the atmosphere of a stage. Remasters without one get a shader without it.
const SCREEN_FS = air => COMMON + SMOOTH + `
uniform sampler2D tLayers;
vec4 marked(int p, int x, int y) { return texelFetch(tLayers, ivec2(p * ${WIDE} + clamp(x + ${MARGIN}, 0, ${WIDE - 1}), clamp(y, 0, int(uSize.y) - 1)), 0); }
vec4 layer(int p, int x, int y) { vec4 c = marked(p, x, y); return vec4(c.rgb, step(0.5, c.a)); }
vec4 softly(int p, float x, int y, float fy) {
  int X = int(floor(x)); vec4 m = marked(p, X, y); if (m.a > 0.9) return m; if (m.a > 0.2 && m.a < 0.5) return vec4(0.0);
  vec4 n[25]; for (int k = 0; k < 25; k++) { int a = k % 5 - 2, b = k / 5 - 2; n[k] = layer(p, abs(a) + abs(b) == 4 ? X : X + a, abs(a) + abs(b) == 4 ? y : y + b); } return redraw(n, vec2(x - float(X), fy));
}
uniform sampler2D tSprites, tInfo; uniform highp sampler2D tWay; uniform bool uWay; uniform bool uHd; uniform vec4 uShow; uniform vec3 uFade;
in vec2 vP; out vec4 o;
struct Px { vec4 c; float hi; };
${air ? AIR_BASE + `
uniform vec2 uSway, uFarAt; vec2 gFar = vec2(0.0); // gFar: what spot of the far layer this is, if it stood still
// the far layer moves as in water: how far, at this spot of it
vec2 swayed(vec2 p) { vec2 q = (p + uFarAt) * 0.00613592; float t = uSway.y; return uSway.x * vec2(1.5 * sin(q.y * 8.0 + q.x * 3.0 + t) + 0.7 * sin(q.y * 17.0 - q.x * 5.0 + t * 1.7 + 1.3), 0.7 * sin(q.x * 11.0 + q.y * 4.0 + t * 0.8 + 0.6) + 0.4 * sin(q.x * 19.0 - q.y * 7.0 - t * 1.3)); }` : ''}
vec4 art(uvec4 e, vec2 uv, uint cr) { return tinted(textureLod(tAtlas, vec3((vec2(e.rg) + uv) / ${PAGE}.0, float(e.b & 255u)), 0.0), e.a - 1u, cr); }
// hidden: something solid is in front, so only its priority matters, unless that brings it to the front
Px plane(int p, float x, int y, float fy, uvec4 L, uint shift, bool hidden) {
  uint cr = L.z; // the colours are those of the line on the screen
  vec2 m = vec2(0.0); if (uWay && p < 2) { vec4 w = texelFetch(tWay, ivec2(0, y), 0); m = p == 0 ? w.xy : w.zw; } vec2 d = m; ${air ? 'if (p == 1) { vec2 at = vec2(x, float(y) + fy) - m; if (uAir.x > 0.0 && uHole.w + uWave.w > 0.0) { vec2 s = bent(vec2(x, float(y) + fy)) * uAir.x; d -= s; at += s; } if (uSway.x > 0.0) { vec2 s = swayed(at); d += s; at -= s; } gFar = at; }' : ''}
  if (p < 2) { // smooth motion: the layer is on its way, so this spot shows what is a bit further on it
    if (d.x != 0.0 || d.y != 0.0) {
      x -= d.x; float sy = float(y) + fy - d.y; int to = int(floor(sy)), k = to; float f = sy - float(to);
      for (int i = 0; i < 32 && k != y; i++) { bool ok = k >= 0 && k < int(uSize.y); if (ok) { vec2 e = vec2(0.0); if (uWay) { vec4 v = texelFetch(tWay, ivec2(0, k), 0); e = p == 0 ? v.xy : v.zw; } ok = abs(e.x - m.x) + abs(e.y - m.y) < 0.01 && (lineA(k).x & 1u) == 1u; } if (ok) break; k += k < y ? 1 : -1; } // not into a part of the screen that goes its own way
      fy = k == to ? f : k > to ? 0.0 : 0.999; y = k; L = lineA(y); shift = p == 0 ? lineB(y).x : lineB(y).y;
    }
  }
  float px = clamp(x - float(shift) + 16.0, 0.0, ${SLOTS * 8}.0 - 0.01); int si = int(floor(px / 8.0));
  uint s = texelFetch(tSlots, ivec2(p * ${SLOTS} + si, y), 0).r;
  float fx = px - float(si) * 8.0; uint row = (s >> 16) & 7u;
  bool hf = (s & 0x800u) != 0u, vf = (s & 0x1000u) != 0u;
  uint pal = (s >> 13) & 3u; Px r; r.hi = float((s >> 15) & 1u); if (hidden && r.hi < 0.5) { r.c = vec4(0.0); return r; }
  uvec4 e = uvec4(0u); bool under = false; vec4 room = vec4(0.0); float k = uFade[p]; // k: how far a background has blended in
  if (uHd) {
    int cell = int(s >> 20);
    vec2 uv = vec2(fx, float(row) + fy); int n = int(s & 0x7ffu) + int(pal) * 2048;
    e = texelFetch(tCells, ivec2(cell & 63, p * 64 + (cell >> 6)), 0); under = (e.b >> 15) == 1u; e.b &= 0x7fffu;
    if (e.a != 0u) { room = art(e, uv * float(e.b >> 8), cr); if (!under && k >= 1.0) { r.c = room; return r; } }
    uvec4 t = texelFetch(tTiles, ivec2(n & 127, (n >> 7) + int(L.y) * 64), 0);
    if (t.a != 0u) {
      float sc = float(t.b >> 8); if (hf) uv.x = 8.0 - uv.x; if (vf) uv.y = 8.0 - uv.y;
      r.c = art(t, clamp(uv * sc, vec2(0.5), vec2(8.0 * sc - 0.5)), cr);
      if (under) r.c += room * k * (1.0 - r.c.a); else if (e.a != 0u) r.c = mix(r.c, room, k);
      return r;
    }
  }
  if (uSoft > 0.0) r.c = softly(p, x, y, fy); else {
    int ix = int(floor(fx)), iy = int(row); if (hf) ix = 7 - ix; if (vf) iy = 7 - iy;
    uint c = pix(L.y, s & 0x7ffu, ix, iy);
    r.c = c == 0u ? vec4(0.0) : vec4(cram(pal * 16u + c, cr), 1.0);
  }
  if (under) r.c += room * k * (1.0 - r.c.a); else if (e.a != 0u) r.c = mix(r.c, room, k);
  return r;
}
vec3 over(vec3 d, vec4 s) { return s.rgb + d * (1.0 - s.a); }
vec3 lit(vec3 c, float i) { return i < 0.5 ? c * 0.5 : i > 1.5 ? c * 0.5 + 119.0 / 255.0 : c; }
${air ? AIR_FS : ''}
void main() {
  vec2 P = vP; ivec2 q = ivec2(gl_FragCoord.xy); ${air ? `if (uAir.x > 0.0 && uFront > 0.0 && uWave.w > 0.0) { // the ring runs through everything, but not through a panel
    uvec4 W = lineC(int(P.y)); if (!(P.x >= float(W.x) && P.x < float(W.y))) { vec2 T = clamp(P - ripple(P) * 3.2 * uFront, vec2(0.0), uSize - 0.01); W = lineC(int(T.y)); if (!(T.x >= float(W.x) && T.x < float(W.y))) { P = T; q = ivec2(vec2(P.x, uSize.y - P.y) * vec2(textureSize(tSprites, 0)) / uSize); } } }` : ''}
  int y = int(floor(P.y)); float fy = P.y - float(y), x = P.x;
  uvec4 L = lineA(y), B = lineB(y), C = lineC(y), D = lineD(y);
  vec3 back = cram(0u, L.z);
  if ((L.x & 1u) == 0u || ((L.x & 4u) != 0u && x < 8.0) || (x >= float(C.w) && x < float(D.x))) { o = vec4(back, 1.0); return; }
  bool ste = (L.x & 2u) != 0u;
  Px a, b; a.c = vec4(0.0); a.hi = 0.0;
  if (x >= float(C.x) && x < float(C.y)) a = plane(2, x, y, fy, L, 0u, false);
  else if (x >= float(B.z) && x < float(B.w)) a = plane(0, x, y, fy, L, B.x, false);
  a.c *= uShow.x; b = plane(1, x, y, fy, L, B.y, a.c.a > 0.9985); b.c *= uShow.y;
  vec4 s = texelFetch(tSprites, q, 0) * uShow.z, n = texelFetch(tInfo, q, 0) * uShow.z;
  ${air ? 'if (x < float(C.x) || x >= float(C.y) || bare(P.y)) air(P, back, b.c, a.c, s); /* never on a panel, unless it is empty */' : ''}
  float sa = max(s.a, 0.0001); float sHi = n.r / sa > 0.5 ? 1.0 : 0.0, op = n.g / sa;
  float I = ste && a.hi + b.hi < 0.5 ? 0.0 : 1.0;
  vec3 c = back;
  if (b.hi < 0.5) c = over(c, b.c); if (a.hi < 0.5) c = over(c, a.c);
  bool isOp = ste && op > 0.15 && op < 0.65 && s.a > 0.0;
  float Iop = op < 0.35 ? I + 1.0 : 0.0, Is = op > 0.65 || sHi > 0.5 ? 1.0 : I;
  if (sHi < 0.5) { if (isOp) c = lit(c, Iop); else { c = lit(c, I); c = over(c, vec4(lit(s.rgb / sa, Is) * s.a, s.a)); } }
  vec3 raw = c;
  if (b.hi > 0.5) c = over(c, b.c); if (a.hi > 0.5) c = over(c, a.c);
  if (sHi > 0.5) { if (isOp) c = lit(c, Iop); else { c = lit(c, I); c = over(c, vec4(lit(s.rgb / sa, Is) * s.a, s.a)); } }
  o = vec4(c, 1.0);
}`;

export class Compositor {
  constructor(canvas) {
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    r.outputColorSpace = T.LinearSRGBColorSpace; r.toneMapping = T.NoToneMapping; r.autoClear = false; r.setPixelRatio(1);
    this.gl = r.getContext(); this.scale = 4;
    const tex = (data, w, h, f, t, i) => { const x = new T.DataTexture(data, w, h, f, t); x.internalFormat = i; x.magFilter = x.minFilter = T.NearestFilter; x.generateMipmaps = false; x.flipY = false; x.unpackAlignment = 1; x.colorSpace = T.NoColorSpace; return x; };
    const RI = T.RedIntegerFormat, AI = T.RGBAIntegerFormat;
    this.t = {
      tVram: tex(new Uint8Array(256 * 1024), 256, 1024, RI, T.UnsignedByteType, 'R8UI'),
      tLines: tex(new Uint16Array(LINES * 16), 4, LINES, AI, T.UnsignedShortType, 'RGBA16UI'),
      tSlots: tex(new Uint32Array(LINES * 3 * SLOTS), 3 * SLOTS, LINES, RI, T.UnsignedIntType, 'R32UI'),
      tVis: tex(new Uint8Array(256 * LINES), 256, LINES, RI, T.UnsignedByteType, 'R8UI'),
      tCells: tex(new Uint16Array(64 * 192 * 4), 64, 192, AI, T.UnsignedShortType, 'RGBA16UI'),
      tTiles: tex(new Uint16Array(128 * 256 * 4), 128, 256, AI, T.UnsignedShortType, 'RGBA16UI'),
      tCram: tex(new Uint8Array(64 * LINES * 4), 64, LINES, T.RGBAFormat, T.UnsignedByteType, 'RGBA8'),
      tWay: tex(new Float32Array(LINES * 4), 1, LINES, T.RGBAFormat, T.FloatType, 'RGBA32F'),
      tTint: tex(new Float32Array(CRAMS * 2 * REFS * 4), CRAMS * 2, REFS, T.RGBAFormat, T.FloatType, 'RGBA32F'),
    };
    this.u = { uSize: { value: { x: 320, y: 224, isVector2: true } }, tAtlas: { value: null }, uHd: { value: true }, uWay: { value: false }, uShow: { value: [1, 1, 1, 1] }, uFade: { value: [1, 1, 1] }, tSprites: { value: null }, tInfo: { value: null }, uSoft: { value: 0 }, uFlat: { value: false }, uBare: { value: false }, tFlat: { value: null }, tLayers: { value: null } };
    for (const k in this.t) this.u[k] = { value: this.t[k] };
    this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const MAX = 1400, g = new T.InstancedBufferGeometry(), q = new T.PlaneGeometry(1, 1);
    g.setAttribute('position', q.getAttribute('position')); g.setIndex(q.getIndex());
    this.inst = { aRect: new Float32Array(MAX * 4), aA: new Uint32Array(MAX * 4), aB: new Uint32Array(MAX * 4), aC: new Float32Array(MAX * 4), aD: new Float32Array(MAX * 4) };
    for (const k in this.inst) { const a = new T.InstancedBufferAttribute(this.inst[k], 4); g.setAttribute(k, a); }
    this.geo = g; this.MAX = MAX;
    const mat = (vs, fs, blend) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: this.u, depthTest: false, depthWrite: false, transparent: blend, blending: blend ? T.CustomBlending : T.NoBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor, premultipliedAlpha: true });
    const sm = new T.Mesh(g, mat(SPRITE_VS, SPRITE_FS, true)); sm.frustumCulled = false;
    this.sprScene = new T.Scene(); this.sprScene.add(sm); this.mesh = sm;
    const quad = new T.PlaneGeometry(1, 1), pass = fs => { const m = new T.Mesh(quad, mat('precision highp float;' + SCREEN_VS, fs, false)), s = new T.Scene(); m.frustumCulled = false; s.add(m); return s; }; this.pass = pass;
    this.scrScene = pass(SCREEN_FS(false)); this.airScene = null;
    this.layScene = pass(LAYER_FS); this.markScene = pass(MARK_FS);
    this.budget = 16; this.ahead = new Ahead(); this.fades = [null, null, null]; this.pages = 0; this.makeAtlas(1); this.tintRows = new Map();
  }

  // Everything in an atmosphere that is soft by nature is drawn at half the detail first: clouds, fog, beams, shadow and light.
  airPass(air, lite, c, scale) {
    const u = this.u; setAir(u, air, lite); const twice = (scene, t, to) => { for (const down of [false, true]) { u.uDown.value = down; u.tHalf.value = down ? t[0].texture : null; this.r.setRenderTarget(t[+down]); this.r.render(scene, this.cam); } u[to].value = t[1].texture; }; if (air.glows) twice(this.haloScene, this.halo, 'tHalo'); if (air.shadow || air.pulse[0] || air.flash) { twice(this.blurScene, this.half, 'tShade'); }
    if (air.light[1]) { const l = u.tLight.value; l.image.data = air.grid; l.needsUpdate = true; }
    const k = lite || scale < 3 ? 1 : 2, w = c.w * k, h = c.h * k; if (this.veil?.width !== w || this.veil.height !== h) { this.veil?.dispose(); this.veil = new T.WebGLRenderTarget(w, h, { count: 4, depthBuffer: false, magFilter: T.LinearFilter, minFilter: T.LinearFilter, generateMipmaps: false }); }
    this.r.setRenderTarget(this.veil); this.r.render(this.veilScene, this.cam); [u.tVeilA.value, u.tVeilB.value, u.tVeilC.value, u.tVeilD.value] = this.veil.textures;
  }
  // Keeps the sprites of the last moments, small, and draws three of them as ghosts under the ones of now.
  echo(c, air, n) {
    const u = this.u, [k, step] = air.echo, N = 46, l = this.past ??= [], o = { depthBuffer: false, magFilter: T.LinearFilter, minFilter: T.LinearFilter, generateMipmaps: false }, last = l[this.pastAt];
    if (last?.frame !== c.frame) { if (last && (c.frame < last.frame || c.frame - last.frame > 60)) for (const p of l) p.frame = -1; const i = this.pastAt = ((this.pastAt ?? -1) + 1) % N, p = l[i] ??= { frame: -1, rt: new T.WebGLRenderTarget(320, 240, o) }; p.frame = c.frame; u.uBare.value = true; const soft = u.uSoft.value; u.uSoft.value = 0; this.r.setRenderTarget(p.rt); this.r.setClearColor(0, 0); this.r.clear(); if (n) this.r.render(this.sprScene, this.cam); u.uBare.value = false; u.uSoft.value = soft; }
    const has = [0, 0, 0]; for (let i = 0; i < 3; i++) { const want = c.frame - step * (i + 1); let best = null; for (const p of l) if (p.frame > 0 && Math.abs(p.frame - want) < 3 && (!best || Math.abs(p.frame - want) < Math.abs(best.frame - want))) best = p; u['tE' + i].value = (best || l[this.pastAt]).rt.texture; has[i] = best ? 1 : 0; }
    u.uHas.value = has; u.uEchoC.value = [...air.echoC, k * air.on * air.dim]; if (has[0] || has[1] || has[2]) { this.r.setRenderTarget(this.rt); this.r.render(this.echoScene, this.cam); }
  }
  // Makes what an atmosphere needs, the first time that there is one.
  airReady() {
    if (this.airScene) return; const u = this.u, own = airUniforms(); for (const k in own) u[k] = { value: own[k] }; const rt = (w, h, wrap) => new T.WebGLRenderTarget(w, h, { depthBuffer: false, magFilter: T.LinearFilter, minFilter: T.LinearFilter, generateMipmaps: false, wrapS: wrap, wrapT: wrap });
    const lamp = new T.DataTexture(new Float32Array(AIR.w * AIR.h * 4), AIR.w, AIR.h, T.RGBAFormat, T.FloatType); lamp.internalFormat = 'RGBA32F'; lamp.magFilter = lamp.minFilter = T.NearestFilter; lamp.generateMipmaps = false; lamp.colorSpace = T.NoColorSpace; u.tLight = { value: lamp };
    const noise = rt(NOISE_SIZE, NOISE_SIZE, 1000 /* RepeatWrapping */); this.half = [0, 1].map(() => rt(WIDE / 2, LINES / 2, T.ClampToEdgeWrapping)); this.halo = [0, 1].map(() => rt(WIDE / 2, LINES / 2, T.ClampToEdgeWrapping)); u.tHalo = { value: null }; u.tHalf = { value: null }; u.uDown = { value: false }; u.tNoise = { value: null }; u.tShade = { value: null }; for (const k of 'ABCD') u['tVeil' + k] = { value: null }; const size = u.uSize.value, was = { ...size };
    size.x = size.y = 1; this.r.setRenderTarget(noise); this.r.render(this.pass(NOISE_FS), this.cam); Object.assign(size, was); u.tNoise.value = noise.texture; this.blurScene = this.pass(BLUR_FS(WIDE)); this.haloScene = this.pass(HALO_FS(WIDE)); for (const i of [0, 1, 2]) u['tE' + i] = { value: null }; u.uHas = { value: [0, 0, 0] }; u.uEchoC = { value: [0, 0, 0, 0] }; this.echoScene = this.pass(ECHO_FS); this.veilScene = this.pass(VEIL_FS); this.airScene = this.pass(SCREEN_FS(true)); this.r.setRenderTarget(null); this.r.compile(this.airScene, this.cam);
  }

  /* atlas --------------------------------------------------------------- */
  makeAtlas(pages) {
    const gl = this.gl; if (this.atlasTex) gl.deleteTexture(this.atlasTex);
    const t = this.atlasTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, PAGE, PAGE, pages);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    this.r.resetState(); this.pages = pages;
    const e = new T.ExternalTexture(t); e.isDataArrayTexture = true; this.u.tAtlas.value = e; this.shelf = { page: 0, x: 0, y: 0, h: 0 };
  }
  static maxPages(gl) { return Math.min(24, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)); }

  // Loads the art of every pack in the stack and returns what the matcher needs.
  async loadPacks(stack, progress = () => {}) {
    const jobs = []; let done = 0, total = 0;
    const plan = stack.map(({ pack, exact }) => {
      const want = new Map(), S = pack.json.scale;
      const rect = (f, x, y, w, h) => { if (!want.has(f)) want.set(f, new Map()); want.get(f).set([x, y, w, h].join(), null); };
      for (const o of pack.json.objects || []) for (const f of o.frames) for (const h of f.hd || []) rect(...h);
      if (pack.json.tiles) for (const t of pack.json.tiles.list) rect(pack.json.tiles.image, t[1], t[2], 8 * S, 8 * S);
      total += want.size; return { pack, exact, want, S };
    });
    const parts = [];
    for (const p of plan) for (const [name, rects] of p.want) {
      const bmp = await createImageBitmap(await p.pack.file(name), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      p.bmps ??= new Map(); p.bmps.set(name, bmp);
      for (const k of rects.keys()) { const [x, y, w, h] = k.split(',').map(Number); if (x + w <= bmp.width && y + h <= bmp.height) parts.push({ p, name, k, bmp, x, y, w, h }); }
      progress(++done / total * 0.7);
    }
    // shelf packing, tallest first
    const G = EDGE, sh = { page: 0, x: 0, y: 0, h: 0 };
    for (const q of [...parts].sort((a, b) => b.h - a.h)) {
      const w = q.w + G * 2, h = q.h + G * 2;
      if (sh.x + w > PAGE) { sh.y += sh.h; sh.x = 0; sh.h = 0; }
      if (sh.y + h > PAGE) { sh.page++; sh.x = sh.y = sh.h = 0; }
      q.at = { page: sh.page, x: sh.x + G, y: sh.y + G, w: q.w, h: q.h }; sh.x += w; sh.h = Math.max(sh.h, h);
    }
    const fixed = parts.length ? sh.page + 1 : 0, gl = this.gl;
    // Backgrounds are large, so they share a number of pages, cut into equal squares. Which ones are there depends
    // on where the player is: see ahead.js.
    const rooms = plan.flatMap(p => (p.pack.json.scenes || []).map(s => new Room(p.pack, s, s.scale || p.S))), all = rooms.reduce((n, r) => n + r.need, 0), two = rooms.map(r => r.need).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
    const each = GRID * GRID, most = Compositor.maxPages(gl), least = Math.ceil(two / each); if (Math.max(1, fixed + least) > most) throw new Error('These packs hold more art than this device can load. Turn one of them off.');
    const some = Math.min(Math.ceil(all / each), Math.max(least, Math.min(this.budget, most - fixed))), pages = Math.max(1, fixed + some);
    this.makeAtlas(pages); this.rooms = rooms; this.fades = [null, null, null]; this.wanted = []; this.free = Array.from({ length: some * each }, (_, i) => ({ page: fixed + Math.floor(i / each), x: (i % GRID) * SLOT, y: Math.floor(i % each / GRID) * SLOT, up: false }));
    this.ahead.set(rooms.map(r => ({ id: r.s.id, tiles: [...new Set(r.s.tiles.map(keyOfHash))].filter(Boolean), size: r.need })), some * each);
    const cv = document.createElement('canvas'); const cx = cv.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < parts.length; i++) {
      const q = parts[i]; cv.width = q.w + G * 2; cv.height = q.h + G * 2;
      cx.drawImage(q.bmp, q.x, q.y, q.w, q.h, G, G, q.w, q.h);
      this.upload(cv, q.at.x - G, q.at.y - G, q.at.page);
      q.p.want.get(q.name).set(q.k, q.at);
      if (i % 20 === 19) { progress(0.7 + i / parts.length * 0.3); await new Promise(r => setTimeout(r)); }
    }
    for (const p of plan) p.bmps?.forEach(b => b.close());
    progress(1); this.download(rooms);
    return plan.map(p => ({
      json: p.pack.json, exact: p.exact,
      place: (f, x, y, w, h) => { const a = p.want.get(f)?.get([x, y, w, h].join()); return a ? { ...a, scale: p.S } : null; },
      scene: f => rooms.find(r => r.pack === p.pack && r.s.image === f),
    }));
  }

  upload(cv, x, y, page) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, page, cv.width, cv.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); this.r.resetState();
  }

  /* backgrounds --------------------------------------------------------- */
  // Fetches the pictures of all rooms, three at a time, so that a new stage never has to wait for the internet.
  async download(rooms) {
    if (navigator.connection?.saveData) return; const atlas = this.atlasTex, todo = this.ahead.order().map(i => rooms[i]);
    await Promise.all([0, 1, 2].map(async () => { while (todo.length && atlas === this.atlasTex) { const r = todo.shift(); await r.pack.file(r.s.image).catch(() => {}); } }));
  }
  // Called for every picture of the game: keeps the rooms on the screen, and the ones that are likely to follow, ready.
  follow(planes, c, keys) {
    if (!this.rooms?.length) return; const A = this.ahead, on = planes.map(pl => pl ? this.rooms.indexOf(pl.S.cells) : -1), fresh = A.stage(on);
    if (keys) A.memory(keys); if (A.dirty) { A.dirty = false; let room = this.total(); this.wanted = []; for (const i of A.order()) { const r = this.rooms[i]; if (r.need <= room) { room -= r.need; this.wanted.push(r); } } }
    planes.forEach(pl => { if (!pl) return; const r = pl.S.cells; r.used = c.frame; r.view = pl.list.length ? pl.list[2 + 5 * (pl.list.length / 10 | 0)] : 0; this.enter(r, true); });
    if (!this.rooms.some(r => r.loading)) { const r = this.wanted.find(r => !r.slots && !((r.retry || 0) > performance.now())); if (r) this.enter(r, false); }
    return fresh;
  }
  total() { return this.free.length + this.rooms.reduce((n, r) => n + (r.slots?.length || 0), 0); }
  drop(r) { this.free.push(...r.slots.map(s => { s.up = false; return s; })); r.slots = null; r.up = 0; }
  // Brings in the art of a room, the part that the player sees first. Until that is there, the original is shown.
  enter(room, now) {
    if (now) room.hurry = true; if (room.slots || room.loading || (room.retry || 0) > performance.now()) return;
    const atlas = this.atlasTex, gone = () => atlas !== this.atlasTex; room.hurry = now; room.loading = (async () => {
      let bmp; try {
        bmp = await createImageBitmap(await room.pack.file(room.s.image), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); if (gone()) return;
        if (this.free.length < room.need) for (const r of this.rooms.filter(r => r.slots && !r.loading && r !== room).sort((a, b) => this.wanted.includes(a) - this.wanted.includes(b) || a.used - b.used)) { if (!room.hurry && this.wanted.includes(r)) break; this.drop(r); if (this.free.length >= room.need) break; }
        if (this.free.length < room.need) { if (room.hurry) throw new Error('This background is too large for this device.'); room.retry = performance.now() + 1000; return; }
        room.slots = this.free.splice(0, room.need); const cv = this.cut ??= document.createElement('canvas'), cx = cv.getContext('2d'), left = [...room.parts]; cv.width = cv.height = SLOT;
        while (left.length) {
          const t = performance.now(), view = room.view; left.sort((a, b) => Math.abs(b.row - view) - Math.abs(a.row - view)); this.uploads(true);
          do { const q = left.pop(), s = room.slots[q.i], w = q.w + EDGE * 2, h = q.h + EDGE * 2; cx.clearRect(0, 0, w, h); cx.drawImage(bmp, q.x - EDGE, q.y - EDGE, w, h, 0, 0, w, h); /* real neighbours in the border, so edges blend */ this.gl.texSubImage3D(this.gl.TEXTURE_2D_ARRAY, 0, s.x, s.y, s.page, w, h, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, cv); s.up = true; room.up++; } while (left.length && performance.now() - t < (room.hurry ? 8 : 2));
          this.uploads(false); if (left.length) { await new Promise(r => setTimeout(r, room.hurry ? 0 : 12)); if (gone()) return; }
        }
        if (room.hurry) this.onroom?.();
      } catch (e) { room.retry = performance.now() + 5000; if (room.slots && !gone()) this.drop(room); console.warn(room.s.image, e.message); } finally { bmp?.close(); room.loading = null; }
    })();
  }
  uploads(on) { const gl = this.gl; if (on) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); } gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, on); if (!on) this.r.resetState(); }
  async settle() { for (let i = 0; i < 3; i++) await Promise.all((this.rooms || []).map(r => r.hurry && r.loading)); }
  // Art that came too late blends in instead of jumping in.
  fade(p, S, drawn, c) {
    const f = this.fades[p]; if (!S) { this.fades[p] = null; return 1; } if (!f || f.S !== S) { this.fades[p] = { S, from: drawn ? -1e9 : null, at: c.frame }; return 1; }
    if (!drawn) { f.from = null; f.at = c.frame; return 1; } if (f.from === null) f.from = Math.max(...c.palette()) > 40 ? c.frame - 1 : -1e9; // nothing to blend in the dark
    if (c.frame <= f.at) f.from = -1e9; /* paused, or another moment */ f.at = c.frame; return Math.min(1, (c.frame - f.from) / FADE);
  }

  /* frame --------------------------------------------------------------- */
  // list: result of Matcher.frame, or null to redraw the original
  render(c, matcher, list, { scale = this.scale, show = [1, 1, 1, 1], highlight = null, way = null, soft = false, air = null, lite = false } = {}) {
    const t = this.t, up = k => { t[k].needsUpdate = true; };
    t.tVram.image.data = c.vram; up('tVram'); t.tLines.image.data = c.lines; up('tLines');
    t.tSlots.image.data = c.slots; up('tSlots'); t.tCram.image.data = c.cram; up('tCram');
    this.u.uWay.value = !!way?.line; if (way?.line) { t.tWay.image.data = way.line; up('tWay'); }
    const rows = this.tintRows; rows.clear();
    const crams = Math.min(CRAMS, c.ncram), tt = t.tTint.image.data;
    const tintRow = (ref, pal) => { const k = ref * 4 + pal; let r = rows.get(k); if (r === undefined) { r = rows.size; if (r >= REFS) return 0; rows.set(k, r); for (let i = 0; i < crams; i++) tint(matcher.refs[ref], c.cram, (i * 64 + pal * 16) * 4, tt, (r * CRAMS + i) * 8); } return r; };

    // which tiles of each sprite survive the per-line limits
    const vis = t.tVis.image.data; vis.fill(0);
    const claimed = new Set(), quads = [];
    for (const o of list?.objects || []) if (o.pic >= 0 || o.F.hide) o.orders.forEach(n => claimed.add(n));
    const seen = new Map();
    for (let y = 0; y < c.h; y++) { const n = c.lines[y * 16 + 3]; if (!(c.lines[y * 16] & 1)) continue;
      for (let k = 0; k < n; k++) { const i = (y * 20 + k) * 2, a = c.obj[i], b = c.obj[i + 1], order = (b >>> 16) & 255;
        if (claimed.has(order)) continue;
        const top = y - (b & 31), id = a + ':' + order + ':' + top + ':' + ((b >> 8) & 15); let q = seen.get(id);
        if (!q) { q = { order, a, size: (b >> 8) & 15, y: top, n: seen.size & 255 }; seen.set(id, q); quads.push(q); }
        vis[y * 256 + q.n] = b >>> 24; } }
    up('tVis');
    for (const o of list?.objects || []) if (o.pic >= 0 && !o.F.hide) quads.push({ order: o.order, o });
    for (const f of list?.effects || []) quads.push({ order: f.order + (f.back ? 0.5 : 0), f });
    quads.sort((p, q) => q.order - p.order || (p.f ? 1 : 0) - (q.f ? 1 : 0) || (p.o ? 1 : 0) - (q.o ? 1 : 0));
    const { aRect: R, aA: A, aB: B, aC: C, aD: D } = this.inst; let n = 0; D.fill(0);
    for (const q of quads) { if (n >= this.MAX) break; const i = n * 4;
      if (q.f) { const f = q.f; R.set([f.x - f.w / 2, f.y - f.h / 2, f.w, f.h], i); A.set([2, f.order, f.shape, f.seed], i); B.set([f.c[0], f.c[1], f.c[2], f.parts ? (f.parts[0] | f.parts[1] << 8 | f.parts[2] << 16 | f.parts[3] << 24) >>> 0 : Math.round((f.even || 0) * 255) | Math.round((f.square || 0) * 255) << 8], i); C.set([f.age, f.turn, f.prio, f.k], i); }
      else if (!q.o) { R.set([(q.a >>> 16) - 128, q.y, ((q.size >> 2) + 1) * 8, ((q.size & 3) + 1) * 8], i); A.set([0, q.a & 0xffff, q.size, q.n], i); C.set([0, 0, 0, 0], i); if (way) { D[i] = way.spr[q.order * 2]; D[i + 1] = way.spr[q.order * 2 + 1]; } }
      else { const o = q.o, F = o.F, h = F.hd[o.pic], w = h.w / h.scale, hh = h.h / h.scale, [W, H] = F.frame.size, [ax, ay] = F.frame.at, fx = o.fl & 1, fy = o.fl >> 1;
        R.set([o.x + (fx ? W - ax - w : ax), o.y + (fy ? H - ay - hh : ay), w, hh], i); A.set([1, o.order, h.page, tintRow(F.ref, o.pal)], i); B.set([h.x, h.y, h.w, h.h], i); C.set([fx, fy, o.prio, 0], i); D[i] = o.dx || 0; D[i + 1] = o.dy || 0; }
      n++; }
    this.geo.instanceCount = n; for (const k in this.inst) this.geo.getAttribute(k).needsUpdate = true;

    const hd = !!list; this.u.uHd.value = hd; this.u.uShow.value = show;
    if (hd) {
      const cells = t.tCells.image.data; cells.fill(0);
      list.planes.forEach((pl, p) => {
        const room = pl?.S.cells, l = pl?.list || [], S = pl?.S; let ready = !!room?.slots; if (ready && !room.done) for (let i = 0; i < l.length && ready; i += 5) { const s = room.slots[room.part(l[i + 1], l[i + 2])]; ready = !s || s.up; } // all of what is on the screen, never a mixture
        this.u.uFade.value[p] = this.fade(p, S, ready, c); if (!ready) return;
        for (let i = 0; i < l.length; i += 5) { const e = room.at(l[i + 1], l[i + 2]); if (!e) continue; const o = (p * 4096 + l[i]) * 4; cells[o] = e[0]; cells[o + 1] = e[1]; cells[o + 2] = e[2] | (e[3] << 8) | (l[i + 4] << 15); cells[o + 3] = tintRow(S.refs[l[i + 3]], l[i + 3]) + 1; } });
      up('tCells');
      const tl = t.tTiles.image.data; tl.fill(0);
      for (const [s, tile, e] of list.tiles) for (let pal = 0; pal < 4; pal++) { const o = (s * 8192 + pal * 2048 + tile) * 4; tl[o] = e.a.x; tl[o + 1] = e.a.y; tl[o + 2] = e.a.page | (e.a.scale << 8); tl[o + 3] = tintRow(e.ref, pal) + 1; }
      up('tTiles');
    }
    up('tTint');

    const w = c.w * scale, h = c.h * scale, size = this.u.uSize.value; size.x = c.w; size.y = c.h;
    if (!this.rt || this.rt.width !== w || this.rt.height !== h) {
      this.rt?.dispose(); this.rt = new T.WebGLRenderTarget(w, h, { count: 2, depthBuffer: false, magFilter: T.NearestFilter, minFilter: T.NearestFilter, generateMipmaps: false });
      this.u.tSprites.value = this.rt.textures[0]; this.u.tInfo.value = this.rt.textures[1]; this.r.setSize(w, h, false);
    }
    const s0 = this.u.tSprites.value, s1 = this.u.tInfo.value, { u } = this; u.tSprites.value = u.tInfo.value = u.tFlat.value = u.tLayers.value = null; // never read what is being written
    if (air) { this.airReady(); u.tShade.value = u.tHalf.value = u.tVeilA.value = u.tVeilB.value = u.tVeilC.value = u.tVeilD.value = u.tHalo.value = null; }
    if ((soft && scale > 1) || air) { // first everything at its own size, to look for lines in
      const o = { depthBuffer: false, magFilter: T.NearestFilter, minFilter: T.NearestFilter, generateMipmaps: false }; if (!this.lay) this.lay = new T.WebGLRenderTarget(WIDE * 3, LINES, o); if (this.flat?.width !== c.w || this.flat.height !== c.h) { this.flat?.dispose(); this.flat = new T.WebGLRenderTarget(c.w, c.h, { ...o, count: 2 }); }
      u.uSoft.value = 0; const clean = soft && scale > 1; this.r.setRenderTarget(this.lay); this.r.render(this.layScene, this.cam); if (clean) { u.uFlat.value = true; this.r.setRenderTarget(this.flat); this.r.setClearColor(0, 0); this.r.clear(); if (n) this.r.render(this.sprScene, this.cam); u.uFlat.value = false; }
      this.marks ??= new T.WebGLRenderTarget(WIDE * 3, LINES, o); u.tLayers.value = this.lay.texture; this.r.setRenderTarget(this.marks); this.r.render(this.markScene, this.cam); u.tFlat.value = this.flat.textures[0]; u.uSoft.value = clean ? scale : 0;
      if (air) this.airPass(air, lite, c, scale); u.tLayers.value = this.marks.texture;
    } else u.uSoft.value = 0;
    this.r.setRenderTarget(this.rt); this.r.setClearColor(0, 0); this.r.clear(); if (air?.echo[0] && !lite) { this.echo(c, air, n); this.r.setRenderTarget(this.rt); } if (n) this.r.render(this.sprScene, this.cam);
    this.u.tSprites.value = s0; this.u.tInfo.value = s1;
    this.r.setRenderTarget(null); this.r.render(air ? this.airScene : this.scrScene, this.cam);
  }
  pixels() { const gl = this.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, p = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); return { w, h, p }; }
}
