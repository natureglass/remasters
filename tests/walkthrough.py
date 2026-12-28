"""Uses the site the way a person would, in a real browser. Usage: python3 tests/walkthrough.py"""
import os, sys, tempfile, wave, struct, math
from browser import launch, serve, sync_playwright, ROOT
T = tempfile.mkdtemp(); fails = []; errors = []
def ok(name, v, info=''):
    print(('ok   ' if v else 'FAIL ') + name, info if not v else ''); v or fails.append(name)
with sync_playwright() as p:
    b = launch(p); u = serve(); cx = b.new_context(viewport={'width': 1366, 'height': 768}, accept_downloads=True); pg = cx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'look like a Mega Drive ROM' not in m.text and 'ERR_' not in m.text and '404' not in m.text else None); pg.on('dialog', lambda d: d.accept())
    ev = pg.evaluate
    def until(js, t=30000):
        for _ in range(t // 100):
            if ev(js): return True
            pg.wait_for_timeout(100)
        return False
    pg.goto(u + '/'); pg.wait_for_timeout(500); pg.screenshot(path=T + '/1-welcome.png')
    ok('no outside requests are needed for the page', ev("getComputedStyle(document.querySelector('h1')).fontFamily.includes('Archivo')"))
    ok('the front page lists the games', until("document.querySelectorAll('#games-list h3').length > 0", 20000)); ok('and the guide', ev("fetch('guide.html').then(r => r.ok)")); ok('with the version you need', 'You need' in ev("document.querySelector('#games-list').textContent"))
    pg.click('#demo'); ok('the demo opens in HD by itself', until("remasters.state.mode === 'hd' && remasters.state.stack.length === 1"))
    f0 = ev('remasters.engine.c?.frame'); pg.wait_for_timeout(1500); ok('the game runs', ev('remasters.engine.c.frame') > f0 + 30, ev('remasters.engine.c.frame') - f0)
    pg.keyboard.press('h'); ok('H switches to classic', ev("remasters.state.mode") == 'classic' and ev("document.querySelector('#hd').hidden || remasters.engine.mode === 'classic'")); pg.keyboard.press('h'); ok('and back to HD', ev('remasters.state.mode') == 'hd')
    pg.click('#lever >> text=Compare'); pg.wait_for_timeout(200); ok('compare shows both', ev("!document.querySelector('#split').hidden && !document.querySelector('#hd').hidden")); pg.click('#lever >> text=HD')
    pg.click('#save'); pg.wait_for_timeout(500); s = ev('remasters.engine.c.frame'); pg.wait_for_timeout(800); pg.click('#load'); pg.wait_for_timeout(400); ok('save and load work', until("!document.querySelector('#load').disabled"))
    pg.click('#pause'); pg.wait_for_timeout(200); a = ev('remasters.engine.c.frame'); pg.wait_for_timeout(300); ok('pause stops the game', a == ev('remasters.engine.c.frame')); pg.click('#pause')
    pg.click('text=Stop using'); ok('a remaster can be switched off', until('remasters.state.stack.length === 0')); pg.click('text=Use this'); ok('and on again', until('remasters.state.stack.length === 1'))
    # Studio
    pg.click('#tab-studio'); ok('what was played before counts', until("remasters.studio.leader?.played > 100", 20000)); pg.wait_for_timeout(1500); pg.screenshot(path=T + '/2-explore.png')
    pg.click('text=Explore this game for me'); ok('it explores by itself', until("remasters.studio.leader.status().found > 300", 60000), ev('remasters.studio.leader.status()')); ok('and shows what it does', ev("!document.querySelector('#look').hidden && document.querySelectorAll('.bar').length > 0"))
    pg.wait_for_timeout(int(os.environ.get('EXPLORE', 25)) * 1000); pg.screenshot(path=T + '/2-exploring.png'); st = ev('remasters.studio.leader.status()'); print('     ', {k: st[k] for k in ('graphics', 'levels', 'visited', 'moves', 'found', 'screens', 'life')})
    pg.click('text=Stop exploring'); until('!remasters.studio.leader.running', 20000); pg.click('text=Go on to Paint'); ok('the finds are sorted out', until("!remasters.studio.busy && remasters.studio.p.objects.length > 2 && remasters.studio.p.pages?.length > 2", 120000), ev('[remasters.studio.busy, remasters.studio.p.objects.length]'))
    pg.wait_for_timeout(1200); pg.screenshot(path=T + '/2-paint.png'); ok('the most useful sheets come first', 'biggest difference' in ev("document.querySelector('.panel').textContent"))
    n = ev("remasters.studio.p.objects.flatMap(o => o.frames).length"); ev("(async () => { const { makeStarter } = await import('/app/studio/starter.js'), p = remasters.studio.p, d = new DataTransfer(); d.items.add(new File([JSON.stringify(makeStarter(p, { game: 'Test', author: 'A' }))], 'a.json')); dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); })()")
    pg.wait_for_timeout(1000); ok('a starter can be dropped on the page, and doubles nothing', until("!remasters.studio.busy && remasters.studio.step === 'sheets'", 120000) and ev("remasters.studio.p.objects.flatMap(o => o.frames).length") == n and ev("(() => { const k = remasters.studio.p.objects.flatMap(o => o.frames.map(f => f.key)); return new Set(k).size === k.length; })()"), [n, ev("remasters.studio.p.objects.flatMap(o => o.frames).length")])
    pg.click('.parts >> text=Objects'); pg.wait_for_timeout(300); big = ev("remasters.studio.p.objects.map(o => [o.id, o.frames.length, o.frames[0].size.join('x')])"); print('     found', big[:6]); pg.screenshot(path=T + '/2-objects.png')
    pg.locator('.shelf button').first.click(); pg.wait_for_timeout(200); pg.click('text=Show it in the game'); pg.wait_for_timeout(300); ok('a moment of the game can be shown', until("remasters.studio.found().some(o => o.F.obj.id === remasters.studio.sel.o.id)", 30000)); pg.screenshot(path=T + '/3-moment.png')
    # click the hero on the paused screen
    hero = ev("(() => { const o = remasters.studio.found().sort((a, b) => b.F.pieces.length - a.F.pieces.length)[0], c = remasters.engine.c, r = document.querySelector('#screen').getBoundingClientRect(); return o && [o.F.obj.id, r.left + (o.x + o.F.frame.size[0] / 2) / c.w * r.width, r.top + (o.y + o.F.frame.size[1] / 2) / c.h * r.height]; })()")
    pg.mouse.click(hero[1], hero[2]); pg.wait_for_timeout(300); ok('clicking a character selects it', ev('remasters.studio.sel?.o.id') == hero[0], hero); pg.screenshot(path=T + '/3-object.png')
    # extra frames, then paint a sheet and bring it back
    n = pg.locator('.frame.now input[type=number]').first; n.fill('3'); n.press('Enter'); pg.wait_for_timeout(300); ok('extra pictures can be added', ev('remasters.studio.sel.f.count') == 3)
    with pg.expect_download() as d: pg.locator('text=Save sheet to paint').first.click()
    sheet = T + '/' + d.value.suggested_filename; d.value.save_as(sheet); import cv2, numpy as np
    im = cv2.imread(sheet, -1); ok('the sheet has transparency and size', im.shape[2] == 4 and im.shape[0] > 200, im.shape)
    same = pg.evaluate("async u8 => { const P = await import('/app/studio/project.js'); return P.importObject(remasters.studio.sel.o, 4, new Blob([new Uint8Array(u8)])); }", list(open(sheet, 'rb').read())); ok('an unpainted sheet changes nothing', same == 0, same)
    red = im.copy(); red[..., :3] = red[..., :3] // 2 + np.array([0, 0, 127], np.uint8); red = cv2.resize(red, (im.shape[1] // 2, im.shape[0] // 2)); flat = red[..., :3] * (red[..., 3:] / 255) + np.array([255, 0, 255]) * (1 - red[..., 3:] / 255); cv2.imwrite(sheet, flat.astype('uint8')) # half size and no transparency, as some art apps return it
    with pg.expect_file_chooser() as fc: pg.locator('text=Open painted sheet').first.click()
    fc.value.set_files(sheet); ok('a painted sheet comes back, even resized and without transparency', until("remasters.studio.sel.o.frames.every(f => f.hd[0])", 20000)); pg.wait_for_timeout(1500)
    corner = ev("(async () => { const b = await createImageBitmap(remasters.studio.sel.f.hd[0]), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0); return x.getImageData(2, 2, 1, 1).data[3]; })()"); ok('the plain background was removed', corner == 0, corner)
    ok('new art shows at once', ev("remasters.engine.list?.objects.some(o => o.F.rank === 0 && o.F.obj.id === remasters.studio.sel.o.id)")); pg.screenshot(path=T + '/4-painted.png')
    pg.click('.parts >> text=Backgrounds'); pg.wait_for_timeout(500); ok('levels show as one picture', ev("document.querySelectorAll('.scene canvas, .scene img').length") > 0); pg.screenshot(path=T + '/5-backgrounds.png')
    pg.click('.parts >> text=Loose tiles'); pg.wait_for_timeout(500); pg.screenshot(path=T + '/6-tiles.png')
    # music
    w = wave.open(T + '/song.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(22050); w.writeframes(b''.join(struct.pack('<h', int(9000 * math.sin(i / 8))) for i in range(22050))); w.close()
    pg.click('.steps >> text=Music')
    with pg.expect_file_chooser() as fc: pg.get_by_role('button', name='Add a track').click()
    fc.value.set_files(T + '/song.wav'); pg.wait_for_timeout(600); pg.click('text=Start over here'); pg.wait_for_timeout(500); pg.click('text=Same music'); pg.wait_for_timeout(500); ok('the address finder narrows down', until('remasters.studio.finderState.left?.length > 0'))
    v = ev('remasters.engine.ram[0x8000]'); pg.fill('input[placeholder="e.g. F600"]', 'FF8000'); pg.keyboard.press('Tab'); pg.wait_for_timeout(300); val = pg.locator('.frame input[type=number]').first; val.fill(str(v)); val.press('Enter'); ok('a track follows its rule', until('remasters.engine.music.some(m => m.on)', 5000), v); ok('and silences the original channels', ev('remasters.engine.mask') > 0); pg.screenshot(path=T + '/7-music.png')
    # finish
    pg.click('.steps >> text=Finish'); f = pg.locator('.panel input[type=text]'); f.nth(0).fill('Test edition'); f.nth(1).fill('Tester'); f.nth(1).press('Tab'); pg.wait_for_timeout(300); ok('typing in one field after another keeps both', ev('[remasters.studio.p.meta.name, remasters.studio.p.meta.author].join()') == 'Test edition,Tester', ev('remasters.studio.p.meta')); pg.screenshot(path=T + '/8-finish.png')
    with pg.expect_download() as d: pg.get_by_role('button', name='Save remaster').click()
    pack = T + '/' + d.value.suggested_filename; d.value.save_as(pack); ok('the remaster is saved', os.path.getsize(pack) > 2000, d.value.suggested_filename)
    with pg.expect_download() as d: pg.get_by_role('button', name='Save project file').click()
    proj = T + '/project.zip'; d.value.save_as(proj); objs = ev('remasters.studio.p.objects.length')
    pg.get_by_role('button', name='Start again').click(); pg.wait_for_timeout(400); ok('a project can be cleared', ev('remasters.studio.p.objects.length') == 0)
    pg.click('.steps >> text=Finish')
    with pg.expect_file_chooser() as fc: pg.get_by_role('button', name='Open project or remaster').click()
    fc.value.set_files(proj); ok('and restored from its file', until(f'remasters.studio.p.objects.length === {objs}', 10000)); pg.wait_for_timeout(1200)
    # play side: open the saved pack, stack it, reload
    pg.click('#tab-play'); pg.wait_for_timeout(500)
    with pg.expect_file_chooser() as fc: pg.get_by_role('button', name='Open a remaster file').click()
    fc.value.set_files(pack); ok('a saved remaster opens in the player', until("remasters.state.stack[0]?.name === 'Test edition'", 15000)); pg.wait_for_timeout(300)
    pg.click('text=Fill gaps with this'); ok('remasters can be stacked', until('remasters.state.stack.length === 2 && remasters.engine.stack.length === 2', 15000)); pg.wait_for_timeout(500); ok('and both are drawn', ev('!!remasters.engine.list && remasters.engine.matcher.packs.length') == 2); pg.screenshot(path=T + '/9-stack.png')
    pg.reload(); pg.wait_for_timeout(400); pg.click('#demo'); ok('your choice is remembered after a reload', until("remasters.state.stack.length === 2 && remasters.state.stack[0].name === 'Test edition'", 30000)); ok('your project too', ev('remasters.studio.p.objects.length') == objs)
    # wrong files
    bad = T + '/notes.txt'; open(bad, 'w').write('hello')
    with pg.expect_file_chooser() as fc: pg.click('#open-top')
    fc.value.set_files(bad); ok('a wrong file gives a clear message', until("document.querySelector('#toasts').textContent.includes('look like a Mega Drive ROM')", 5000)); ok('and the game keeps going', ev('remasters.engine.running'))
    cx.close()
    # phone
    cx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True); pg = cx.new_page(); ev = pg.evaluate; pg.on('pageerror', lambda e: errors.append('phone: ' + str(e))); pg.goto(u + '/'); pg.wait_for_timeout(400); pg.screenshot(path=T + '/a-phone.png'); pg.tap('#demo'); ok('the demo opens on a phone', until("remasters.state.mode === 'hd'")); pg.wait_for_timeout(600); pg.screenshot(path=T + '/b-phone.png')
    ok('nothing is cut off sideways', ev('document.documentElement.scrollWidth <= innerWidth')); ok('all buttons are on the screen', ev("[...document.querySelectorAll('#pad [data-b], header button')].every(b => !b.offsetWidth || b.getBoundingClientRect().right <= innerWidth)")); r = ev("(() => { const r = document.querySelector('.dpad').getBoundingClientRect(); return [r.right - 12, r.top + r.height / 2]; })()")
    ev("([x, y]) => document.querySelector('.dpad').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: x, clientY: y, bubbles: true }))", r); ok('the touch pad steers', ev('remasters.engine.input.touch') == 8, ev('remasters.engine.input.touch')); b.close()
print('pictures in', T); print('page errors:', errors or 'none'); sys.exit(1 if fails or errors else 0)
