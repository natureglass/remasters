"""Rebuilds the demo remaster by driving the Studio itself: record, save sheets, paint, import, save.
   python3 tools/demo_pack.py kit DIR        records and writes the sheets to paint
   python3 tools/demo_pack.py pack DIR OUT   imports painted sheets from DIR and saves the pack"""
import base64, sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests'))
from browser import launch, serve, sync_playwright

# Rooms to remaster, by their number in the game's stage picker. The first one is played from the title screen.
ROOMS = [1, 2, 3, 4, 11, 13, 22, 23, 26, 28, 32, 50, 51]
RECORD = """async rooms => {
  const { engine: e, studio: s, view } = remasters, B = { up: 1, down: 2, left: 4, right: 8, b: 16, c: 32, a: 64, start: 128 };
  view('studio'); await new Promise(r => setTimeout(r, 2500)); await e.stop(); const play = e.play; e.play = () => {}; /* nothing may touch the game while this records */ await e.call('start', { rom: remasters.state.rom.bytes, region: 0 }); await e.call('recStart'); let back;
  const go = async (n, p) => { const pads = []; for (let i = 0; i < n; i++) pads.push([typeof p === 'function' ? p(i) : p, 0]); while (pads.length) { const r = await e.call('run', { pads: pads.splice(0, 40), back }, back ? [back] : []); back = r.cap; } };
  const walk = async () => { await go(420, i => B.right | (i % 130 > 60 && i % 130 < 84 ? B.c : 0)); await go(60, 0); await go(40, i => i < 4 ? B.b : 0); await go(40, B.right); await go(60, i => i < 4 ? B.a : 0); await go(100, i => B.right | (i < 20 ? B.c : 0)); await go(50, i => i < 4 ? B.b : 0); await go(260, i => B.right | (i % 70 < 22 ? B.c : 0)); };
  await go(170, 0); await go(6, B.start); await go(130, 0); await go(6, B.start); await go(180, 0); await walk(); await go(300, i => B.right | (i % 60 < 20 ? B.c : 0)); await go(90, i => i % 20 < 10 ? B.up : 0); await go(120, 0); await walk(); await go(400, i => i % 200 < 100 ? B.left : B.right);
  const r = await e.call('recStop'); r.name = 'Demo run'; s.p.recs = [r]; await s.scan(r);
  for (const n of rooms) { // pick the stage, switch on invincibility and endless lives, then wander about
    await e.call('start', { rom: remasters.state.rom.bytes, region: 0 }); await go(170, 0); await go(6, B.start); await go(130, 0); for (let i = 0; i < n; i++) { await go(3, B.right); await go(3, 0); }
    for (let i = 0; i < 2; i++) { await go(3, B.down); await go(3, 0); await go(3, B.right); await go(3, 0); } await go(6, B.start); await go(60, 0); await e.call('recStart');
    await go(200, 0); await go(1500, i => (i % 700 < 430 ? B.right : B.left) | (i % 64 < 26 ? B.c : 0)); const q = await e.call('recStop'); q.name = 'Room ' + n; s.p.recs.push(q); await s.scan(q);
  }
  e.play = play;
  // the ghosts float with three extra pictures for every original frame
  const P = await import('/app/studio/project.js'), isGhost = f => f.size.join() === '32,40', ghost = s.p.objects.find(o => o.frames.filter(isGhost).length > 1); for (const f of ghost.frames.filter(isGhost)) { f.count = 4; f.hd = [null, null, null, null]; }
  const layout = { id: ghost.id, ...P.layout(ghost, s.p.scale) };
  return { layout, order: s.ghosts, objects: s.p.objects.map(o => [o.id, o.frames.map(f => f.size.join('x'))]), scenes: s.p.scenes.map(x => [x.id, x.plane, x.w, x.h]), tiles: s.p.tiles.length };
}"""
B64 = "async u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); }"

def run(mode, d, out=None):
    with sync_playwright() as p:
        b = launch(p); pg = b.new_page(viewport={'width': 1366, 'height': 768}, bypass_csp=True); pg.on('pageerror', lambda e: print('page error:', e))
        pg.goto(serve() + '/'); pg.click('#demo'); pg.wait_for_function('remasters.state.rom && remasters.studio.p', timeout=60000); pg.wait_for_timeout(500)
        info = pg.evaluate(RECORD, ROOMS); print({k: v for k, v in info.items() if k != 'layout'})
        if mode == 'kit':
            data = pg.evaluate("async () => { const P = await import('/app/studio/project.js'); const z = await P.artKit(remasters.studio.p, { solid: false }); return (%s)(z); }" % B64)
            import io, zipfile; os.makedirs(d, exist_ok=True); zipfile.ZipFile(io.BytesIO(base64.b64decode(data))).extractall(d); import json; json.dump(info['layout'], open(os.path.join(d, 'ghost.json'), 'w'))
        else:
            for f in sorted(os.listdir(d)):
                if f.endswith('.png'):
                    n = pg.evaluate("async ([name, b64]) => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const P = await import('/app/studio/project.js'); return P.importFiles(remasters.studio.p, [new File([u], name, { type: 'image/png' })], false); }", [f, base64.b64encode(open(os.path.join(d, f), 'rb').read()).decode()])
                    if n['failed'] or n['unknown'] or not n['pictures']: sys.exit(f'{f} did not fit the project: {n}')
            r = pg.evaluate("""async () => { const P = await import('/app/studio/project.js'), p = remasters.studio.p; Object.assign(p.meta, { name: 'Candlelight', author: 'Natureglass', version: '1.1.0', part: 20, licence: 'CC BY 4.0', style: 'Faithful', credits: "Based on the original art of Dragon's Castle by Javier Degirolmo (zlib licence). Repainted with scripts, see tools/ in the main repository." }); const r = await P.savePack(p); return { name: r.name, json: r.json, data: await (%s)(r.bytes) }; }""" % B64)
            open(out, 'wb').write(base64.b64decode(r['data'])); print(r['name'], 'coverage', r['json']['coverage'], 'objects', len(r['json']['objects']), 'scenes', len(r['json']['scenes']))
        b.close()
if __name__ == '__main__': run(*sys.argv[1:])
