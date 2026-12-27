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
        b.close(); sys.exit(1 if bad else 0)
