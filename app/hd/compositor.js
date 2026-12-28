// Draws the captured frame with Three.js, swapping in HD art where a pack provides it.
import * as T from '../../vendor/three.js';
import { LINES, SLOTS } from '../capture.js';
import { tint } from './matcher.js';

const PAGE = 2048, CRAMS = 8, REFS = 1024, EDGE = 2;

// A painted background, cut into parts that fit on atlas pages. `need` pages while it is on the screen.
class Room {
  constructor(pack, s, scale) {
    this.pack = pack; this.s = s; this.scale = scale; this.pages = null; this.used = 0;
    const cell = this.cell = 8 * scale, n = this.n = Math.floor((PAGE - EDGE * 2) / cell), W = s.w * cell, H = s.h * cell, st = n * cell; this.cols = Math.ceil(s.w / n); this.parts = [];
    let page = 0, x = 0, y = 0, row = 0;
    for (let py = 0; py < H; py += st) for (let px = 0; px < W; px += st) {
      const w = Math.min(st, W - px), h = Math.min(st, H - py), fw = w + EDGE * 2, fh = h + EDGE * 2;
      if (x + fw > PAGE) { x = 0; y += row; row = 0; } if (y + fh > PAGE) { page++; x = y = row = 0; }
      this.parts.push({ x: px, y: py, w, h, page, ax: x, ay: y }); x += fw; row = Math.max(row, fh);
    }
    this.need = page + 1;
  }
  at(C, R) { const q = this.parts[Math.floor(R / this.n) * this.cols + Math.floor(C / this.n)]; return q ? [q.ax + EDGE + (C % this.n) * this.cell, q.ay + EDGE + (R % this.n) * this.cell, this.pages[q.page], this.scale] : null; }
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

const SPRITE_VS = `
precision highp float; precision highp int;
in vec3 position; in vec4 aRect; in uvec4 aA; in uvec4 aB; in vec4 aC;
uniform vec2 uSize;
flat out uvec4 vA; flat out uvec4 vB; flat out vec4 vC; out vec2 vL; out float vY; flat out vec2 vWH;
void main() {
  vec2 p = position.xy + 0.5; p.y = 1.0 - p.y;
  vL = p * aRect.zw; vWH = aRect.zw; vec2 s = aRect.xy + vL;
  if (aA.x == 2u) { vec2 d = (p - 0.5) * aRect.zw; float a = aC.y, c = cos(a), n = sin(a); s = aRect.xy + aRect.zw * 0.5 + vec2(d.x * c - d.y * n, d.x * n + d.y * c); } // a particle, which may be turned
  vY = s.y; vA = aA; vB = aB; vC = aC;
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
  if (shape == 1u) {
    float n = clouds(at - vec2(0.0, t * 0.9)), e = r + (n - 0.5) * 0.95 + t * t * 0.85, d = 1.0 - smoothstep(0.45, 0.8, e); if (d <= 0.0) return vec4(0.0);
    float m = clouds(at * 1.9 + vec2(3.7, t * 1.3)), h = clamp((1.0 - e) * 1.25 * (1.0 - t * 0.7) + (m - 0.5) * 0.9 + 0.08, 0.0, 1.0), a = d * (1.0 - smoothstep(0.7, 1.0, t)) * k; vec3 c = ramp(h, B);
    return vec4(c * a * (0.8 + 0.4 * h), a * (1.0 - 0.2 * h));
  }
  if (shape == 2u) {
    float n = clouds(at + vec2(0.0, t * 0.7)), d = 1.0 - smoothstep(0.35, 0.95, r + (n - 0.5) * 0.8), a = d * k * smoothstep(0.0, 0.15, t) * (1.0 - t) * (1.0 - t * 0.4);
    vec3 c = mix(vec3(0.10, 0.10, 0.12), vec3(0.36, 0.34, 0.35), clamp(n * 1.3 - u.y * 0.35, 0.0, 1.0)); c = mix(c, rgb(B.z), 0.35 * (1.0 - t)); return vec4(c * a, a);
  }
  if (shape == 3u) { float w = 1.0 - abs(u.y), l = smoothstep(-1.0, 0.75, u.x) * (1.0 - smoothstep(0.75, 1.0, u.x)); return light(mix(rgb(B.y), rgb(B.x), l * w), w * l * 1.5 * (1.0 - t * t) * k); }
  if (shape == 4u) { float w = 0.05 + 0.16 * (1.0 - t), g = max(0.0, 1.0 - abs(r - 0.82) / w); return light(mix(rgb(B.y), rgb(B.x), 0.5), g * g * k * (0.75 + 0.5 * noise(u * 5.0 + seed))); }
  float g = max(0.0, 1.0 - r), s = max(0.0, 1.0 - abs(u.x) * 14.0 * (0.3 + r)) + max(0.0, 1.0 - abs(u.y) * 14.0 * (0.3 + r)); return light(rgb(B.x), (g * g * 1.6 + s * g * 0.8) * k);
}`;
const SPRITE_FS = COMMON + FX + `
flat in uvec4 vA; flat in uvec4 vB; flat in vec4 vC; in vec2 vL; in float vY; flat in vec2 vWH;
layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oInfo;
void main() {
  int y = int(floor(vY)); if (y < 0 || y >= int(uSize.y)) discard;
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
const SCREEN_FS = COMMON + `
uniform sampler2D tSprites, tInfo; uniform bool uHd; uniform vec4 uShow;
in vec2 vP; out vec4 o;
struct Px { vec4 c; float hi; };
vec4 art(uvec4 e, vec2 uv, uint cr) { return tinted(textureLod(tAtlas, vec3((vec2(e.rg) + uv) / ${PAGE}.0, float(e.b & 255u)), 0.0), e.a - 1u, cr); }
Px plane(int p, float x, int y, float fy, uvec4 L, uint shift) {
  float px = x - float(shift) + 16.0; int si = int(floor(px / 8.0));
  uint s = texelFetch(tSlots, ivec2(p * ${SLOTS} + si, y), 0).r;
  float fx = px - float(si) * 8.0; uint row = (s >> 16) & 7u;
  bool hf = (s & 0x800u) != 0u, vf = (s & 0x1000u) != 0u;
  uint pal = (s >> 13) & 3u; Px r; r.hi = float((s >> 15) & 1u);
  if (uHd) {
    int cell = int(s >> 20);
    vec2 uv = vec2(fx, float(row) + fy); int n = int(s & 0x7ffu) + int(pal) * 2048;
    uvec4 e = texelFetch(tCells, ivec2(cell & 63, p * 64 + (cell >> 6)), 0); bool under = (e.b >> 15) == 1u;
    if (e.a != 0u && !under) { r.c = art(e, uv * float(e.b >> 8), L.z); return r; }
    uvec4 t = texelFetch(tTiles, ivec2(n & 127, (n >> 7) + int(L.y) * 64), 0);
    if (t.a != 0u) {
      float sc = float(t.b >> 8); if (hf) uv.x = 8.0 - uv.x; if (vf) uv.y = 8.0 - uv.y;
      r.c = art(t, clamp(uv * sc, vec2(0.5), vec2(8.0 * sc - 0.5)), L.z);
      if (under) { e.b &= 0x7fffu; r.c += art(e, vec2(fx, float(row) + fy) * float(e.b >> 8), L.z) * (1.0 - r.c.a); }
      return r;
    }
  }
  int ix = int(floor(fx)), iy = int(row); if (hf) ix = 7 - ix; if (vf) iy = 7 - iy;
  uint c = pix(L.y, s & 0x7ffu, ix, iy);
  r.c = c == 0u ? vec4(0.0) : vec4(cram(pal * 16u + c, L.z), 1.0);
  return r;
}
vec3 over(vec3 d, vec4 s) { return s.rgb + d * (1.0 - s.a); }
vec3 lit(vec3 c, float i) { return i < 0.5 ? c * 0.5 : i > 1.5 ? c * 0.5 + 119.0 / 255.0 : c; }
void main() {
  int y = int(floor(vP.y)); float fy = vP.y - float(y), x = vP.x;
  uvec4 L = lineA(y), B = lineB(y), C = lineC(y), D = lineD(y);
  vec3 back = cram(0u, L.z);
  if ((L.x & 1u) == 0u || ((L.x & 4u) != 0u && x < 8.0) || (x >= float(C.w) && x < float(D.x))) { o = vec4(back, 1.0); return; }
  bool ste = (L.x & 2u) != 0u;
  Px b = plane(1, x, y, fy, L, B.y), a; a.c = vec4(0.0); a.hi = 0.0;
  if (x >= float(C.x) && x < float(C.y)) a = plane(2, x, y, fy, L, 0u);
  else if (x >= float(B.z) && x < float(B.w)) a = plane(0, x, y, fy, L, B.x);
  b.c *= uShow.y; a.c *= uShow.x;
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(tSprites, q, 0) * uShow.z, n = texelFetch(tInfo, q, 0) * uShow.z;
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
      tTint: tex(new Float32Array(CRAMS * 2 * REFS * 4), CRAMS * 2, REFS, T.RGBAFormat, T.FloatType, 'RGBA32F'),
    };
    this.u = { uSize: { value: { x: 320, y: 224, isVector2: true } }, tAtlas: { value: null }, uHd: { value: true }, uShow: { value: [1, 1, 1, 1] }, tSprites: { value: null }, tInfo: { value: null } };
    for (const k in this.t) this.u[k] = { value: this.t[k] };
    this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const MAX = 1400, g = new T.InstancedBufferGeometry(), q = new T.PlaneGeometry(1, 1);
    g.setAttribute('position', q.getAttribute('position')); g.setIndex(q.getIndex());
    this.inst = { aRect: new Float32Array(MAX * 4), aA: new Uint32Array(MAX * 4), aB: new Uint32Array(MAX * 4), aC: new Float32Array(MAX * 4) };
    for (const k in this.inst) { const a = new T.InstancedBufferAttribute(this.inst[k], 4); g.setAttribute(k, a); }
    this.geo = g; this.MAX = MAX;
    const mat = (vs, fs, blend) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: this.u, depthTest: false, depthWrite: false, transparent: blend, blending: blend ? T.CustomBlending : T.NoBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor, premultipliedAlpha: true });
    const sm = new T.Mesh(g, mat(SPRITE_VS, SPRITE_FS, true)); sm.frustumCulled = false;
    this.sprScene = new T.Scene(); this.sprScene.add(sm); this.mesh = sm;
    const full = new T.Mesh(new T.PlaneGeometry(1, 1), mat('precision highp float;' + SCREEN_VS, SCREEN_FS, false)); full.frustumCulled = false;
    this.scrScene = new T.Scene(); this.scrScene.add(full);
    this.pages = 0; this.makeAtlas(1); this.tintRows = new Map();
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
    // backgrounds are large, so they get a few pages of their own and are loaded when a room is entered
    const rooms = plan.flatMap(p => (p.pack.json.scenes || []).map(s => new Room(p.pack, s, s.scale || p.S))), all = rooms.reduce((n, r) => n + r.need, 0), two = rooms.map(r => r.need).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
    const pages = Math.max(1, fixed + Math.min(all, Math.max(two, 6)));
    if (pages > Compositor.maxPages(gl)) throw new Error('These packs hold more art than this device can load. Turn one of them off.');
    this.makeAtlas(pages); this.rooms = rooms; this.free = Array.from({ length: pages - fixed }, (_, i) => fixed + i);
    const cv = document.createElement('canvas'); const cx = cv.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < parts.length; i++) {
      const q = parts[i]; cv.width = q.w + G * 2; cv.height = q.h + G * 2;
      cx.drawImage(q.bmp, q.x, q.y, q.w, q.h, G, G, q.w, q.h);
      this.upload(cv, q.at.x - G, q.at.y - G, q.at.page);
      q.p.want.get(q.name).set(q.k, q.at);
      if (i % 20 === 19) { progress(0.7 + i / parts.length * 0.3); await new Promise(r => setTimeout(r)); }
    }
    for (const p of plan) p.bmps?.forEach(b => b.close());
    progress(1);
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

  // Brings in the art of a room. Until it is there, the room is shown as the original.
  enter(room, now) {
    room.used = now; if (room.pages || room.loading || now < (room.retry || 0)) return;
    const atlas = this.atlasTex; room.loading = (async () => {
      let bmp; try {
        bmp = await createImageBitmap(await room.pack.file(room.s.image), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        if (atlas !== this.atlasTex) return;
        while (this.free.length < room.need) { const old = this.rooms.filter(r => r.pages && r !== room).sort((a, b) => a.used - b.used)[0]; if (!old) throw new Error('This background is too large for this device.'); this.free.push(...old.pages); old.pages = null; }
        const pages = this.free.splice(0, room.need), cv = document.createElement('canvas'), cx = cv.getContext('2d');
        for (let i = 0; i < room.parts.length; i++) { // real neighbours in the border, so edges blend
          const q = room.parts[i]; cv.width = q.w + EDGE * 2; cv.height = q.h + EDGE * 2; cx.drawImage(bmp, q.x - EDGE, q.y - EDGE, cv.width, cv.height, 0, 0, cv.width, cv.height); this.upload(cv, q.ax, q.ay, pages[q.page]);
          if (i < room.parts.length - 1) { await new Promise(r => setTimeout(r)); if (atlas !== this.atlasTex) return; }
        }
        room.pages = pages; this.onroom?.();
      } catch (e) { room.retry = now + 300; console.warn(room.s.image, e.message); } finally { bmp?.close(); room.loading = null; }
    })();
  }
  async settle() { for (let i = 0; i < 3; i++) await Promise.all((this.rooms || []).map(r => r.loading)); }

  /* frame --------------------------------------------------------------- */
  // list: result of Matcher.frame, or null to redraw the original
  render(c, matcher, list, { scale = this.scale, show = [1, 1, 1, 1], highlight = null } = {}) {
    const t = this.t, up = k => { t[k].needsUpdate = true; };
    t.tVram.image.data = c.vram; up('tVram'); t.tLines.image.data = c.lines; up('tLines');
    t.tSlots.image.data = c.slots; up('tSlots'); t.tCram.image.data = c.cram; up('tCram');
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
    const { aRect: R, aA: A, aB: B, aC: C } = this.inst; let n = 0;
    for (const q of quads) { if (n >= this.MAX) break; const i = n * 4;
      if (q.f) { const f = q.f; R.set([f.x - f.w / 2, f.y - f.h / 2, f.w, f.h], i); A.set([2, f.order, f.shape, f.seed], i); B.set([f.c[0], f.c[1], f.c[2], 0], i); C.set([f.age, f.turn, f.prio, f.k], i); }
      else if (!q.o) { R.set([(q.a >>> 16) - 128, q.y, ((q.size >> 2) + 1) * 8, ((q.size & 3) + 1) * 8], i); A.set([0, q.a & 0xffff, q.size, q.n], i); C.set([0, 0, 0, 0], i); }
      else { const o = q.o, F = o.F, h = F.hd[o.pic], w = h.w / h.scale, hh = h.h / h.scale, [W, H] = F.frame.size, [ax, ay] = F.frame.at, fx = o.fl & 1, fy = o.fl >> 1;
        R.set([o.x + (fx ? W - ax - w : ax), o.y + (fy ? H - ay - hh : ay), w, hh], i); A.set([1, o.order, h.page, tintRow(F.ref, o.pal)], i); B.set([h.x, h.y, h.w, h.h], i); C.set([fx, fy, o.prio, 0], i); }
      n++; }
    this.geo.instanceCount = n; for (const k in this.inst) this.geo.getAttribute(k).needsUpdate = true;

    const hd = !!list; this.u.uHd.value = hd; this.u.uShow.value = show;
    if (hd) {
      const cells = t.tCells.image.data; cells.fill(0);
      list.planes.forEach((pl, p) => { if (!pl) return; const l = pl.list, S = pl.S, room = S.cells; this.enter(room, c.frame); if (!room.pages) return;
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
    const s0 = this.u.tSprites.value, s1 = this.u.tInfo.value; this.u.tSprites.value = this.u.tInfo.value = null; // never read what is being written
    this.r.setRenderTarget(this.rt); this.r.setClearColor(0, 0); this.r.clear(); if (n) this.r.render(this.sprScene, this.cam);
    this.u.tSprites.value = s0; this.u.tInfo.value = s1;
    this.r.setRenderTarget(null); this.r.render(this.scrScene, this.cam);
  }
  pixels() { const gl = this.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, p = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); return { w, h, p }; }
}
