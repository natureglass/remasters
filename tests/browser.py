"""Runs the renderer test in a real browser. Usage: python3 tests/browser.py"""
import functools, http.server, os, sys, threading
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
def serve(root=ROOT, port=0):
    s = http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(H, directory=root)); threading.Thread(target=s.serve_forever, daemon=True).start(); return f'http://localhost:{s.server_port}'
def launch(p, **k): return p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'], **k)
if __name__ == '__main__':
    with sync_playwright() as p:
        b = launch(p); pg = b.new_page(); pg.on('console', lambda m: print('console:', m.text[:600]) if m.type in ('error', 'warning') and 'ReadPixels' not in m.text else None); pg.on('pageerror', lambda e: print('page error:', e))
        pg.goto(serve() + '/tests/gl.html'); pg.wait_for_function('window.ready'); bad = 0
        for rom, n, e in [('../demo/dragons-castle.bin', 2400, 25), ('stress/stress.bin', 1500, 1)]:
            r = pg.evaluate('a => match(...a)', [rom, n, e]); print(r); bad += r['badFrames'] or not r['withPicture']
        # every shader has to do with 16 textures: many graphics cards and phones don't offer more, even where this computer does
        n = pg.evaluate('''async () => { const { Compositor } = await import('/app/hd/compositor.js'), c = new Compositor(document.createElement('canvas')), g = c.gl; c.airReady(); for (const s of [c.sprScene, c.scrScene, c.layScene, c.markScene, c.blurScene, c.haloScene, c.veilScene, c.echoScene]) c.r.compile(s, c.cam); await new Promise(r => setTimeout(r, 3000));
            return c.r.info.programs.map(({ program: q }) => { let k = 0; if (!g.getProgramParameter(q, g.LINK_STATUS)) return 99; for (let i = g.getProgramParameter(q, g.ACTIVE_UNIFORMS); i--;) if (!/^(FLOAT|INT|UNSIGNED_INT|BOOL)(_|$)/.test(Object.keys(WebGL2RenderingContext).find(n => WebGL2RenderingContext[n] === g.getActiveUniform(q, i).type && /^(SAMPLER|INT_SAMPLER|UNSIGNED_INT_SAMPLER|FLOAT|INT|UNSIGNED_INT|BOOL)(_|$)/.test(n)).replace(/.*SAMPLER.*/, 'SAMPLER'))) k++; return k; }); }'''); print('textures per shader:', n); bad += max(n) > 16 or len(n) < 8
        b.close(); sys.exit(1 if bad else 0)
