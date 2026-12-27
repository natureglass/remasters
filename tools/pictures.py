"""Takes the pictures used on the front page and in the README."""
import os, sys, io; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests'))
from browser import launch, serve, sync_playwright
import cv2, numpy as np, base64
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'demo')
with sync_playwright() as p:
    b = launch(p); pg = b.new_page(viewport={'width': 1366, 'height': 768}, bypass_csp=True); pg.goto(serve() + '/'); pg.click('#demo'); pg.wait_for_function("remasters.state.stack.length > 0 && remasters.state.mode == 'hd'", timeout=60000)
    a, h = pg.evaluate("""async () => { const e = remasters.engine; await e.stop(); const go = async (n, p) => { for (let i = 0; i < n; i++) { const { cap, ram } = await e.call('run', { pads: [[typeof p === 'function' ? p(i) : p, 0]], back: e.back, ram: true }, e.back ? [e.back] : []); e.show(cap, ram); } };
      await e.call('start', { rom: remasters.state.rom.bytes, region: 0 }); await go(170, 0); await go(6, 128); await go(130, 0); await go(6, 128); await go(180, 0); await go(150, 8); await go(9, 8 | 32); await go(6, 8);
      return [e.classic.toDataURL('image/png'), e.hdCanvas.toDataURL('image/png')]; }""")
    dec = lambda u: cv2.imdecode(np.frombuffer(base64.b64decode(u.split(',')[1]), np.uint8), 1)
    cv2.imwrite(R + '/before.png', dec(a)); cv2.imwrite(R + '/after.webp', dec(h), [cv2.IMWRITE_WEBP_QUALITY, 90])
    pg.evaluate("remasters.setMode('split')"); pg.wait_for_timeout(300); pg.screenshot(path=R + '/screenshot.png'); b.close()
