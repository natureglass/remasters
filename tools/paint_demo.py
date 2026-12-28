"""Paints the demo remaster from the sheets the Studio saved.  python3 tools/paint_demo.py KIT OUT"""
import cv2, glob, json, math, os, sys, numpy as np
KIT, OUT = sys.argv[1:3]; os.makedirs(OUT, exist_ok=True); S, SS = 4, 4
rng = np.random.default_rng(7)

def native(img): return img[S // 2::S, S // 2::S]
def epx(k):
    """Doubles pixel art while following diagonals (the Scale2x rule)."""
    p = np.pad(k, 1, mode='edge'); U, D, L, R = p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]; o = np.kron(k, np.ones((2, 2), k.dtype)); ok = (U != D) & (L != R)
    o[::2, ::2] = np.where(ok & (L == U), L, k); o[::2, 1::2] = np.where(ok & (U == R), R, k); o[1::2, ::2] = np.where(ok & (L == D), L, k); o[1::2, 1::2] = np.where(ok & (D == R), R, k); return o
def smooth(n, sigma=1.5, edge=False):
    """Redraws pixel art with smooth outlines: every colour becomes a shape, the strongest shape wins."""
    if edge: n = cv2.copyMakeBorder(n, 2, 2, 2, 2, cv2.BORDER_REPLICATE)
    n = n.copy(); n[n[..., 3] < 128] = 0; h, w = n.shape[:2]
    key = epx(epx(n.astype(np.uint32) @ np.array([1, 256, 65536, 1 << 24], np.uint32))); labels = np.unique(key); K = SS * S // 4
    best = np.zeros((h * S * SS, w * S * SS), np.float32); out = np.zeros((*best.shape, 4), np.uint8)
    for l in labels:
        m = cv2.GaussianBlur(cv2.resize((key == l).astype(np.float32), None, fx=K, fy=K, interpolation=cv2.INTER_NEAREST), (0, 0), sigma * K)
        c = np.array([l & 255, l >> 8 & 255, l >> 16 & 255, l >> 24], np.uint8); g = m > best; best[g] = m[g]; out[g] = c
    p = out.astype(np.float32); p[..., :3] *= p[..., 3:] / 255
    p = cv2.resize(p, (w * S, h * S), interpolation=cv2.INTER_AREA); a = np.maximum(p[..., 3:], 1e-3); p[..., :3] = p[..., :3] / a * 255
    if edge: p = p[2 * S:-2 * S, 2 * S:-2 * S]
    return p
def light(p, soft=20, depth=.22, reach=5):
    """Blends close tones into gradients and rounds the figure with light from the upper left."""
    a = p[..., 3] / 255; rgb = np.clip(p[..., :3], 0, 255).astype(np.uint8)
    blend = cv2.bilateralFilter(rgb, 11, soft, 5).astype(np.float32)
    hgt = cv2.GaussianBlur(a, (0, 0), reach); gx, gy = cv2.Sobel(hgt, cv2.CV_32F, 1, 0) , cv2.Sobel(hgt, cv2.CV_32F, 0, 1)
    l = np.clip((gx + gy * 1.3) * depth * 12, -.35, .35)[..., None]
    o = np.where(l > 0, blend + (255 - blend) * l * .55, blend * (1 + l)); return np.dstack([np.clip(o, 0, 255), p[..., 3]])
def save(name, p): cv2.imwrite(os.path.join(OUT, name), np.clip(p, 0, 255).astype(np.uint8))
def load(name): return cv2.imread(os.path.join(KIT, name), -1)

def ghost(w, h, t, lean=0.):
    """A ghost drawn from scratch. t runs from 0 to 1 through the wave of its hem and arms."""
    import cairocffi as C
    k = 2; s = C.ImageSurface(C.FORMAT_ARGB32, w * k, h * k); c = C.Context(s); c.scale(k, k); u = lambda v: v * S; c.translate(u(8), u(8))
    wave = lambda x, a=1.: a * math.sin(x * 1.1 + t * 2 * math.pi)
    def body():
        c.new_path(); c.move_to(u(5), u(35 + wave(0)))
        c.curve_to(u(1.5), u(28), u(5 + lean), u(20), u(5.5 + lean * 2), u(13)); c.curve_to(u(6 + lean * 3), u(3), u(12 + lean * 3), u(.6), u(17 + lean * 3), u(.8)); c.curve_to(u(25 + lean * 3), u(1.2), u(28 + lean * 2), u(8), u(28 + lean * 2), u(15))
        c.curve_to(u(28.4 + lean), u(23), u(25.5), u(29), u(23.6), u(36 + wave(6)))
        for i in range(4):
            x = 23.6 - i * 4.6; c.curve_to(u(x - 1.2), u(39.6 + wave(5 - i, 1.4)), u(x - 3.4), u(34.4 + wave(5 - i, 1.4)), u(x - 4.6), u(37.4 - i * .5 + wave(4 - i)))
        c.close_path()
    def arm(x, y, d, ph): c.new_path(); c.move_to(u(x), u(y)); q = wave(ph, 1.6); c.curve_to(u(x + 3 * d), u(y - 1), u(x + 5 * d), u(y - 3 + q), u(x + 7.4 * d), u(y - 4.4 + q)); c.curve_to(u(x + 8.6 * d), u(y - 2 + q), u(x + 6 * d), u(y + 3 + q * .5), u(x + .4 * d), u(y + 5))
    def fill(x0, y0, r):
        g = C.RadialGradient(u(x0), u(y0), 0, u(x0), u(y0), u(r)); g.add_color_stop_rgba(0, 1, 1, 1, 1); g.add_color_stop_rgba(.45, .93, .95, 1, 1); g.add_color_stop_rgba(1, .56, .6, .86, 1); c.set_source(g); c.fill_preserve(); c.set_source_rgba(.42, .45, .72, .9); c.set_line_width(2.2); c.stroke()
    arm(8 + lean, 21, -.8, 2); fill(9, 14, 22); body(); fill(12 + lean * 3, 9, 34); arm(23 + lean, 21, 1, 3); fill(22, 16, 20)
    for x in (15.6, 21.4):
        x += lean * 3; c.save(); c.translate(u(x), u(11.4)); c.scale(u(1.55), u(2.9)); c.new_path(); c.arc(0, 0, 1, 0, 7); c.restore(); c.set_source_rgba(.1, .1, .2, 1); c.fill(); c.new_path(); c.arc(u(x + .5), u(10.2), u(.6), 0, 7); c.set_source_rgba(1, 1, 1, .95); c.fill()
    c.new_path(); c.arc(u(19 + lean * 3), u(16.8), u(1.5), 0, math.pi); c.close_path(); c.set_source_rgba(.24, .2, .38, .9); c.fill()
    m = np.frombuffer(bytes(s.get_data()), np.uint8).reshape(h * k, s.get_stride() // 4, 4)[:, :w * k].astype(np.float32); m = cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA); a = np.maximum(m[..., 3:], 1e-3); m[..., :3] = m[..., :3] / a * 255
    a = m[..., 3] / 255; g = cv2.GaussianBlur(a, (0, 0), 9) * .5 * (1 - a); al = a + g; m[..., :3] = (m[..., :3] * a[..., None] + np.array([255, 196, 170]) * g[..., None]) / np.maximum(al, 1e-3)[..., None]; m[..., 3] = al * 255; return m

def rough(h, w, cell, seed):
    r = np.random.default_rng(seed); o = np.zeros((h, w), np.float32); amp = 1.
    while cell >= 2: o += amp * cv2.resize(r.standard_normal((h // cell + 3, w // cell + 3)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC); amp *= .55; cell //= 2
    return o / o.std()
def wall(h, w, bw, bh, base, vary, relief, mortar, seed, offs=0):
    """Stone blocks with chipped edges, lit from above. Returns colour and a height map."""
    r = np.random.default_rng(seed); warpx = rough(h, w, 24, seed + 1) * 1.6; warpy = rough(h, w, 24, seed + 2) * 1.3
    X, Y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32)); X += warpx; Y += warpy; row = np.floor(Y / bh); x = X + (row % 2) * bw / 2 + offs; col = np.floor(x / bw)
    d = np.minimum(np.minimum(x % bw, bw - x % bw), np.minimum(Y % bh, bh - Y % bh)); hgt = np.clip((d - 3) / 8, 0, 1); hgt = hgt * hgt * (3 - 2 * hgt)
    t = r.random((512, 2048)).astype(np.float32); tone = t[(row.astype(int) % 512), (col.astype(int) % 2048)]; n = rough(h, w, 32, seed + 3); H = hgt * (1 + tone * .3) * 9 + n * 1.5 * hgt
    gx, gy = cv2.Sobel(H, cv2.CV_32F, 1, 0, scale=.125), cv2.Sobel(H, cv2.CV_32F, 0, 1, scale=.125); L = np.clip(.72 + (gx * .5 + gy) * relief, .12, 1.75)
    c = np.array(base, np.float32) * (1 + (tone[..., None] - .5) * vary) * (1 + n[..., None] * .05) * L[..., None]; m = np.array(mortar, np.float32); return m + (c - m) * hgt[..., None]

SET = {}
def cells(n):
    """One key per 8 x 8 cell, so that the same tile can be recognised in every room."""
    h, w = n.shape[:2]; return n.reshape(h // 8, 8, w // 8, 8, 4).transpose(0, 2, 1, 3, 4).reshape(h // 8, w // 8, -1)
def keys(n): c = cells(n); return np.array([[bytes(v) for v in r] for r in c], dtype=object)
def learn(n):
    """The first room shows what is stone, what is wall and what is a candle."""
    k = keys(n); SET['stone'] = set(k[:4].ravel()) | set(k[24:].ravel()) | set(k[:, 124:].ravel()); dark = n[..., :3].astype(int).reshape(28, 8, -1, 8, 3).max((1, 3, 4)) < 58
    SET['wall'] = {k[y, x] for y in range(4, 24) for x in range(40, 120) if dark[y, x]} - SET['stone']; SET['candle'] = {k[y, x] for y in range(4, 24) for x in range(26, 120)} - SET['wall'] - SET['stone']; SET['pattern'] = n[4 * 8:8 * 8, 36 * 8:40 * 8, :3].copy()
def grow(m): return np.kron(m, np.ones((8 * S, 8 * S), np.float32)).astype(np.float32)

def scene(name):
    n = native(load(name)); h, w = n.shape[:2]; H, W = h * S, w * S; k = keys(n); rgb = n[..., :3].astype(int); lum = rgb.sum(2)
    has = lambda g: np.array([[v in SET[g] for v in r] for r in k]); unseen = cells(n)[..., 3::4].max(2) == 0; stone_c, wall_c, candle_c = has('stone'), has('wall') | unseen, has('candle')
    day = cv2.morphologyEx((lum > 690).astype(np.uint8), cv2.MORPH_OPEN, np.ones((9, 9), np.uint8)); day_c = day.reshape(h // 8, 8, w // 8, 8).mean((1, 3)) > .02
    # rooms may start in the middle of a brick: find how the brick pattern lies
    best = (-1, 0, 0); tile = np.tile(SET['pattern'], (h // 32 + 2, w // 32 + 2, 1)); wp = np.kron(has('wall'), np.ones((8, 8), bool))
    for oy in range(4):
        for ox in range(4): v = ((tile[oy * 8:oy * 8 + h, ox * 8:ox * 8 + w] == n[..., :3]).all(2) & wp).sum(); best = max(best, (v, oy, ox))
    _, oy, ox = best; plain = tile[oy * 8:oy * 8 + h, ox * 8:ox * 8 + w]; off = lambda a: a[oy * 8 * S:oy * 8 * S + H, ox * 8 * S:ox * 8 * S + W]
    near = off(wall(H + 128, W + 128, 32 * S, 16 * S, (205, 176, 168), .22, .16, (62, 44, 42), 11)); far = off(wall(H + 128, W + 128, 16 * S, 8 * S, (52, 38, 36), .5, .1, (12, 8, 8), 23))
    side = np.pad(stone_c, ((0, 0), (1, 1)), mode='edge'); stone = grow(stone_c & (side[:, :-2] | side[:, 2:]) & ~day_c); s = cv2.GaussianBlur(stone, (0, 0), 1.2)[..., None]; edge = cv2.GaussianBlur(stone, (0, 0), 26); shade = np.clip(1 - (edge - .02) * 1.5, .25, 1)[..., None]
    img = far * shade * (1 - s) + near * s; beam = cv2.GaussianBlur(cv2.resize(day.astype(np.float32), (W, H), interpolation=cv2.INTER_NEAREST), (0, 0), 4)
    if day.any(): # daylight falling through an opening
        glow = cv2.GaussianBlur(beam, (0, 0), 70)[..., None]; img += glow * (1 - s) * np.array([150, 120, 100]); yy = np.linspace(0, 1, H)[:, None, None]; sky = np.array([255, 236, 214]) * (1 - yy) + np.array([228, 240, 255]) * yy; b = beam[..., None]; img = img * (1 - b) + sky * b
    # furniture: everything that is not wall, stone, candle or daylight, with the wall around it cut away
    det = np.kron(~(stone_c | wall_c | candle_c | day_c), np.ones((8, 8), bool)); same = ((plain == n[..., :3]).all(2) | ((rgb.max(2) < 58) & (rgb.max(2) - rgb.min(2) < 24))) & det; num, lb = cv2.connectedComponents((same | ~det).astype(np.uint8), connectivity=4); outside = np.unique(lb[~det]); d = n.copy(); d[~det | (same & np.isin(lb, outside)), 3] = 0
    if (d[..., 3] > 0).any():
        q = light(smooth(d, 1.3), depth=.16); a = q[..., 3:] / 255; sh = cv2.GaussianBlur(np.roll(q[..., 3] / 255, (10, 8), (0, 1)), (0, 0), 9)[..., None]; img = img * (1 - sh * .6 * (1 - s) * (1 - beam[..., None])); img = img * (1 - a) + q[..., :3] * a; s = np.maximum(s, a * .85)
    # every candle lights the wall around it; the flames are animated and come from the loose tiles
    num, lb, st, _ = cv2.connectedComponentsWithStats(candle_c.astype(np.uint8), connectivity=8); Y, X = np.mgrid[0:H, 0:W].astype(np.float32); lamp = np.zeros((H, W), np.float32); draw = []
    for i in range(1, num):
        x, y, ww, hh, _ = st[i] * 8; cx, cy = (x + ww / 2) * S, (y + 11) * S; lamp = np.maximum(lamp, 1 / (1 + ((X - cx) ** 2 + ((Y - cy) * 1.08) ** 2) / 5200.)); part = n[y:y + hh, x:x + ww].copy(); pc = part[..., :3].astype(int); part[(part[..., :3] == plain[y:y + hh, x:x + ww]).all(2) | ((pc.max(2) < 58) & (pc.max(2) - pc.min(2) < 24)), 3] = 0; part[:16, :, 3] = 0; draw.append((y * S, x * S, light(smooth(part), depth=.2)))
    img = img * (1 + lamp[..., None] * np.array([1.1, 2.6, 4.6]) * (1 - s * .75)) + lamp[..., None] * np.array([2, 14, 34]) * (1 - s * .8)
    for y, x, q in draw: a = q[..., 3:] / 255; t = img[y:y + q.shape[0], x:x + q.shape[1]]; t[:] = t * (1 - a) + q[..., :3] * a
    save(name, np.dstack([img, np.full((H, W), 255.)]))

for f in sorted(glob.glob(KIT + '/object-*.png')):
    n = os.path.basename(f); src = load(n); G = json.load(open(KIT + '/ghost.json'))
    if n == G['id'] + '.png': # two game frames of the same float, so each covers half of the wave
        o = light(smooth(native(src)))
        for c in [c for c in G['slots'] if (c['w'], c['h']) == (48 * S, 56 * S)]: o[c['y']:c['y'] + c['h'], c['x']:c['x'] + c['w']] = ghost(c['w'], c['h'], (c['i'] % 2) * .5 + c['p'] / 8)
        save(n, o)
    elif src.shape[:2] == (56 * S, 48 * S) and native(src)[..., :3][native(src)[..., 3] > 0].mean() > 150: save(n, ghost(src.shape[1], src.shape[0], .3, 1.6))
    else: q = native(src); v = q[q[..., 3] > 0].astype(int); bar = len(v) and ((v[:, 2] > 200) & (v[:, 1] > 150) & (v[:, 0] < 90)).mean() > .2; save(n, light(smooth(q), depth=0. if bar else .22)) # the energy bar is built from halves, so no rounded ends
rooms = sorted(glob.glob(KIT + '/scene-*.png'), key=lambda f: int(f.split('-')[-1][:-4])); first = True
for f in rooms:
    name = os.path.basename(f); src = load(name); n = native(src); day = (n[..., :3].astype(int).sum(2) > 690).mean(); seen = (n[..., 3] > 0).mean()
    if first and day > .05: learn(n); first = False
    if seen > .8 and n[..., :3].astype(int).max(2).mean() > 40 and n.shape[1] > 330: scene(name)
    elif seen < .8: save(name, light(smooth(n, 1.2), depth=.1)) # title and menus: smooth lettering
    else: base = wall(*src.shape[:2], 32 * S, 16 * S, (24, 62, 104), .3, .15, (6, 14, 26), 5); save(name, np.dstack([base, np.full(src.shape[:2], 255.)]))
t = load('tiles.png'); out = np.zeros(t.shape, np.float32); step = 10 * S
for y in range(0, t.shape[0], step):
    for x in range(0, t.shape[1], step):
        k = native(t[y + S:y + 9 * S, x + S:x + 9 * S])
        c = k[..., :3].astype(int); flame = (c[..., 2] > 150) & (c[..., 0] < 90)
        if flame.sum() > 5: k[c.max(2) < 70, 3] = 0 # the wall behind a flame comes from the painted background
        if k[..., 3].any(): q = smooth(k, 1.3, edge=True); out[y + S:y + 9 * S, x + S:x + 9 * S] = np.dstack([cv2.bilateralFilter(q[..., :3].astype(np.uint8), 7, 30, 4), q[..., 3]])
save('tiles.png', out)
