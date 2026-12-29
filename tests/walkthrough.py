"""Uses the site the way a person would, in a real browser. Usage: python3 tests/walkthrough.py"""
import os, sys, tempfile, wave, struct, math
from browser import launch, serve, sync_playwright, ROOT
T = tempfile.mkdtemp(); fails = []; errors = []
pg = None
def ok(name, v, info=''):
    print(('ok   ' if v else 'FAIL ') + name, info if not v else ''); v or fails.append(name)
    # an element printed as text, on whatever is on the screen now
    if pg and not pg.is_closed() and pg.evaluate("document.body?.innerText.includes('[object')"): print('FAIL  "[object" on the page, at: ' + name); fails.append(name)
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
    pg.click('#tab-studio'); until("document.querySelector('.ready button')"); pg.click('text=Make my own instead'); pg.wait_for_timeout(300); ok('making your own remaster is a choice too', not ev("[...document.querySelectorAll('.ready h2')].some(e => e.textContent.includes('Candlelight'))")); ok('what was played before counts', until("remasters.studio.p.like?.length > 100 && remasters.studio.leader?.status().found > 20", 20000)); pg.wait_for_timeout(1500); pg.screenshot(path=T + '/2-explore.png')
    ev("remasters.studio.plan = [['play', 2500], ['hunt', 0], ['play', 2500]]") # a short round: the real one takes minutes
    pg.click('text=Explore this game for me'); ok('it explores by itself', until("remasters.studio.run?.status().found > 150", 60000), ev('remasters.studio.run?.status()')); ok('and shows what it does', until("!document.querySelector('#look').hidden && document.querySelectorAll('.bar').length > 0 && parseFloat(document.querySelector('#round-bar').style.width) > 5", 20000)); pg.screenshot(path=T + '/2-exploring.png')
    ok('a round finishes by itself, with sheets', until("!remasters.studio.run && !remasters.studio.busy && remasters.studio.p.set?.rounds === 1 && remasters.studio.p.pages?.length > 2", 240000), ev('[remasters.studio.busy, !!remasters.studio.run, remasters.studio.p.set?.rounds, remasters.studio.p.pages?.length]')); pg.wait_for_timeout(500); pg.screenshot(path=T + '/2-explored.png'); st = ev('remasters.studio.leader?.status()'); print('     ', st and {k: st[k] for k in ('graphics', 'levels', 'visited', 'moves', 'found', 'screens', 'life')})
    codes = "remasters.studio.p.set.pages.map(g => g.name + '-' + g.code)"; one = ev(codes); pg.click('text=Explore more, round 2'); ok('a second round only adds sheets', until("!remasters.studio.run && !remasters.studio.busy && remasters.studio.p.set.rounds === 2", 240000) and ev(codes)[:len(one)] == one); print('     ', len(one), 'sheets, then', len(ev(codes)), 'and extra', ev("remasters.studio.p.pages.filter(g => g.name.startsWith('extra-')).length"))
    pg.click('text=Go on to Paint')
    pg.wait_for_timeout(1200); pg.screenshot(path=T + '/2-paint.png'); ok('the most useful sheets come first', 'biggest difference' in ev("document.querySelector('.panel').textContent"))
    n = ev("remasters.studio.p.objects.flatMap(o => o.frames).length"); ev("(async () => { const { makeStarter } = await import('/app/studio/starter.js'), p = remasters.studio.p, d = new DataTransfer(); window.was = p.pages.filter(g => !g.spare).map(g => g.code).join(); d.items.add(new File([JSON.stringify(makeStarter(p, { game: 'Test', author: 'A' }))], 'a.json')); dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); })()")
    pg.wait_for_timeout(1000); ok('a starter can be dropped on the page, and doubles nothing', until("!remasters.studio.busy && remasters.studio.step === 'sheets'", 120000) and ev("remasters.studio.p.objects.flatMap(o => o.frames).length") == n and ev("(() => { const k = remasters.studio.p.objects.flatMap(o => o.frames.map(f => f.key)); return new Set(k).size === k.length && p_same(); function p_same() { return remasters.studio.p.set.kind === 'starter' && remasters.studio.p.pages.filter(g => !g.spare).map(g => g.code).join() === window.was; } })()"), [n, ev("remasters.studio.p.objects.flatMap(o => o.frames).length")])
    with pg.expect_download() as d: pg.locator('.sheet').first.locator('xpath=..').get_by_role('button', name='Save', exact=True).click()
    name = d.value.suggested_filename; ok('a saved sheet has its code in the name', name == ev("(() => { const g = remasters.studio.p.pages.find(g => g.saved && g.name === '%s'); return g && g.name + '-' + g.code + '.png'; })()" % name[:-10]), name)
    pg.click('.parts >> text=Objects'); pg.wait_for_timeout(300); big = ev("remasters.studio.p.objects.map(o => [o.id, o.frames.length, o.frames[0].size.join('x')])"); print('     found', big[:6]); pg.screenshot(path=T + '/2-objects.png')
    pg.locator('.shelf button').first.click(); pg.wait_for_timeout(200); pg.click('text=Show it in the game'); pg.wait_for_timeout(300); ok('a moment of the game can be shown', until("remasters.studio.found().some(o => o.F.obj.id === remasters.studio.sel.o.id)", 30000)); pg.screenshot(path=T + '/3-moment.png')
    # click the hero on the paused screen
    hero = ev("(() => { const o = remasters.studio.found().sort((a, b) => b.F.pieces.length - a.F.pieces.length)[0], c = remasters.engine.c, r = document.querySelector('#screen').getBoundingClientRect(); return o && [o.F.obj.id, r.left + (o.x + o.F.frame.size[0] / 2) / c.w * r.width, r.top + (o.y + o.F.frame.size[1] / 2) / c.h * r.height]; })()")
    pg.mouse.click(hero[1], hero[2]); pg.wait_for_timeout(300); ok('clicking a character selects it', ev('remasters.studio.sel?.o.id') == hero[0], hero); pg.screenshot(path=T + '/3-object.png')
    # the list of extra sheets, for something outside the set
    kept = ev("(() => { const g = remasters.studio.p.pages[0]; const was = g.name; g.name = 'extra-' + was; remasters.studio.step = 'sheets'; remasters.studio.draw(); return was; })()"); pg.wait_for_timeout(200)
    ok('extra sheets are listed', ev("[...document.querySelectorAll('.panel h3')].some(e => e.textContent === 'Extra sheets' && e.parentNode.querySelectorAll('h3 ~ details').length)")); ev("n => { remasters.studio.p.pages[0].name = n; remasters.studio.step = 'objects'; remasters.studio.draw(); }", kept)
    # playing on while the Studio is open: sorted out once, next to everything else
    ev("(async () => { const s = remasters.studio, e = remasters.engine, c = s.sort.bind(s); window.sorts = 0; s.sort = () => { const f = s.leader; if (f && !f.counted) { f.counted = 1; const g = f.collect.bind(f); f.collect = l => { sorts++; return g(l); }; } return c(); }; await s.sorting; await e.stop(); await e.reset(); for (let i = 0; i < 4000; i += 20) await e.call('run', { pads: Array.from({ length: 20 }, (_, k) => { const t = i + k; return [(t > 170 && t < 176) || (t > 306 && t < 312) ? 128 : t > 500 ? 8 | (t % 90 < 30 ? 32 : 0) | (t % 70 < 9 ? 64 : 0) : 0, 0]; }) }); await e.refresh(); })()")
    for q in ('Effects', 'Backgrounds', 'Objects', 'Sheets', 'Objects'):
        ev("performance.clearMarks()"); w = ev("async q => { const t = performance.now(); [...document.querySelectorAll('.parts button')].find(b => b.textContent === q).click(); await new Promise(y => setTimeout(y)); return [document.querySelector('.parts [aria-pressed=true]')?.textContent, performance.now() - t]; }", q)
        if w[0] != q or w[1] > 900: break
    ok('pages open at once while the Studio goes through what was played', w[0] == q and w[1] < 900, w); ok('and it finishes', until("!remasters.studio.sorting", 90000)); n = ev('sorts')
    for q in ('Effects', 'Objects', 'Sheets', 'Objects'): pg.click(f'.parts >> text={q}'); pg.wait_for_timeout(150)
    ok('without doing it twice', n <= 1 and ev('sorts') == n and not ev('!!remasters.studio.sorting'), (n, ev('sorts')))
    # effects
    until("remasters.studio.sel"); base = ev("remasters.engine.stack.length"); pg.click('text=Add an explosion'); ok('an effect plays its moment over and over', until("remasters.engine.reel && remasters.engine.running", 60000)); at = [ev("remasters.engine.reel.at")]; back = 0
    for _ in range(80):
        pg.wait_for_timeout(60); at.append(ev("remasters.engine.reel?.at || 0")); back += at[-1] < at[-2]
    ok('from the start again each time', back >= 1 and min(at) > 0, at); ok('with particles in place of the sprite', until("remasters.engine.list?.effects.length > 12", 20000)); ev('remasters.engine.stop()'); pg.wait_for_timeout(300)
    if not ev("remasters.engine.list.effects.length > 12"):
        for _ in range(300):
            ev('remasters.engine.advance(1)')
            if ev("remasters.engine.list.effects.length > 12"): break
    big = "Math.max(0, ...remasters.engine.list.effects.map(q => q.w))"; w0 = ev(big); pg.evaluate("e => { e.value = 3; e.dispatchEvent(new Event('input')); }", pg.locator('.effect input[type=range]').first.element_handle()); ok('a slider acts on the paused picture at once', until(f"{big} > {w0 * 1.5}", 5000), [w0, ev(big)]); pg.screenshot(path=T + '/3-effect.png')
    mid = "(l => l.reduce((n, q) => n + q.x, 0) / l.length)(remasters.engine.list.effects)"; m0 = ev(mid); pg.evaluate("e => { e.value = 6; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }", pg.locator('.effect label.slide', has_text='Sideways').locator('input').element_handle()); pg.wait_for_timeout(500); m1 = ev(mid)
    ok('an effect can be moved sideways', abs(abs(m1 - m0) - 6) < 0.01, (m0, m1)); ok('and the remaster keeps it', ev("(async () => { const P = await import('/app/studio/project.js'); return P.effectList(remasters.studio.p).some(f => f.x === 6); })()"))
    pg.click('.paints button[title=Blue]'); ok('so do the colours', until("remasters.engine.matcher.effects.live.every(e => e.f.rgb[1] === 0x6fb4ff)", 5000)); pg.wait_for_timeout(300)
    pg.click('text=Use it on other objects too'); pg.locator('.shelf button[aria-pressed=false]').first.click(); pg.wait_for_timeout(700); ok('one effect can have several objects', ev("(async () => (await import('/app/studio/project.js')).effectList(remasters.studio.p)[0].object.length)()") == 2 and ev("remasters.engine.stack[0].pack.json.effects[0].object.length") == 2); pg.click('.panel >> text=Done'); pg.wait_for_timeout(200)
    # everything at once: two trips, a new set of art, and somebody who wants to play
    err = ev('''async () => { const s = remasters.studio, e = remasters.engine, o = s.sel.o, f = s.effectsOn(o)[0], bad = [], t = x => bad.push(x.detail); e.addEventListener('trouble', t); const l = [s.loop(f, o)]; e.play(); l.push(s.refresh(), s.loop(f, o)); setTimeout(() => e.play(), 30); setTimeout(() => l.push(e.step()), 60); await new Promise(y => setTimeout(y, 200)); l.push(s.loop(f, o)); for (const x of await Promise.allSettled(l)) if (x.reason) bad.push(String(x.reason)); await new Promise(y => setTimeout(y, 500)); e.removeEventListener('trouble', t); return bad; }'''); ok('trips to a moment never get in each other\'s way', not err and ev("!!remasters.engine.reel && remasters.engine.running"), err)
    pg.click('text=Stop repeating'); ok('and the player can take over', ev("!remasters.engine.reel")); pg.click('.parts >> text=Effects'); pg.wait_for_timeout(200); ok('all effects are on one page', until("document.querySelector('.panel h2')?.textContent === 'Effects' && document.querySelectorAll('.panel .shelf li').length === 1", 20000)); pg.locator('.panel .shelf button').first.click(); pg.wait_for_timeout(200); pg.locator('.effect >> text=Remove').click(); pg.wait_for_timeout(700); ok('an effect can be removed', ev("remasters.studio.p.effects.length") == 0 and ev("!remasters.engine.list?.effects.length"))
    pg.click('text=Show it in the game'); until("remasters.studio.found().some(o => o.F.obj.id === remasters.studio.sel.o.id)", 30000); pg.wait_for_timeout(300)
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
    # which remaster starts by itself: the one with the most votes, until somebody chooses another one
    import json as J
    def votes(r):
        j = J.load(open(os.path.join(ROOT, 'demo/packs/index.json'))); g = j['games'][0]; g['packs'].append({**g['packs'][0], 'id': 'voted', 'name': 'Voted', 'recommended': False, 'votes': {'up': 30, 'down': 1}}); r.fulfill(json=j)
    cx = b.new_context(viewport={'width': 1366, 'height': 768}); cx.route('**/demo/packs/index.json', votes); pg = cx.new_page(); ev = pg.evaluate; pg.on('pageerror', lambda e: errors.append('choice: ' + str(e))); pg.goto(u + '/'); until("window.remasters"); on = "remasters.state.mode === 'hd' && remasters.state.stack[0]?.name"
    pg.click('#demo'); ok('the best rated remaster starts by itself', until(on + " === 'Voted'") and 'best rated of 2' in ev("document.querySelector('#toasts').textContent"))
    pg.click('#tab-studio'); pg.wait_for_timeout(1500); ev("remasters.studio.refresh()"); pg.wait_for_timeout(1000); pg.click('#tab-play'); pg.wait_for_timeout(800); pg.reload(); until("window.remasters"); pg.click('#demo'); ok('also after a visit to the Studio', until(on + " === 'Voted'"))
    pg.click('text=Stop using >> nth=0'); until("!remasters.state.stack.length"); pg.reload(); until("window.remasters"); pg.click('#demo'); ok('and after it was switched off', until(on + " === 'Voted'"))
    pg.locator('.pack', has_text='Candlelight').get_by_role('button', name='Use this').click(); until(on + " === 'Candlelight'"); pg.reload(); until("window.remasters"); pg.click('#demo'); ok('a choice of your own stays', until(on + " === 'Candlelight'"))
    # changing the remaster that is on
    ev("(() => { const e = remasters.engine; e.play(); })()"); pg.click('#tab-studio'); until("remasters.studio.p"); pg.wait_for_timeout(500); ok('the Studio offers to change the remaster that is on', until("document.querySelector('.ready h2')?.textContent.includes('change Candlelight')", 10000))
    asked = []; pg.on('dialog', lambda d: (asked.append(d.message), d.accept())); pg.click('.steps >> text=Finish'); pg.wait_for_timeout(500); f = pg.locator('.panel input[type=text]'); f.nth(0).fill('Mine'); f.nth(1).fill('Me'); f.nth(1).press('Tab')
    with pg.expect_download(timeout=120000) as d: pg.get_by_role('button', name='Save remaster').click()
    d.value.save_as(T + '/whole.zip'); import zipfile; z = zipfile.ZipFile(T + '/whole.zip'); j = J.loads(z.read('pack.json')); was = J.load(open(os.path.join(ROOT, 'demo/packs/packs/dragons-castle/candlelight/pack.json')))
    ok('a saved file has the art of that remaster too', len(asked) == 1 and len(z.namelist()) > 20 and len(j['scenes']) == len(was['scenes']) and sum(len(o['frames']) for o in j['objects']) >= sum(len(o['frames']) for o in was['objects']) and j['name'] == 'Mine', [asked, len(z.namelist())]); ok('and it isn\'t loaded twice', until("remasters.engine.stack.length === 1") and not ev("document.querySelector('.ready h2')?.textContent.includes('Candlelight')")); pg.click('#tab-play'); pg.wait_for_timeout(1500)
    # backgrounds
    ok('the next stages are ready before they are needed', until("remasters.engine.comp.rooms.every(r => r.done)", 30000), ev("remasters.engine.comp.rooms.filter(r => !r.done).length"))
    blend = ev('''async () => { const e = remasters.engine, C = e.comp, wait = t => new Promise(y => setTimeout(y, t)); await e.reset(); e.play(); let r; for (let i = 0; i < 300 && !r; i++) { await wait(50); const p = e.list?.planes?.[0]; if (p && Math.max(...e.c.palette()) > 100) r = p.S.cells; } if (!r) return 'no stage'; const was = r.pack.file; r.pack.file = async n => { await wait(400); return was(n); }; C.drop(r); const seen = []; for (let i = 0; i < 400 && !(seen.at(-1) === 1 && seen.some(q => q < 1)); i++) { await wait(8); const p = e.list?.planes?.[0]; if (p?.S.cells === r && r.done) seen.push(C.u.uFade.value[0]); } r.pack.file = was; return seen; }''')
    ok('art that comes late blends in', isinstance(blend, list) and len(blend) > 1 and any(0 < q < 1 for q in blend) and blend[-1] == 1, blend); cx.close()
    # phone: playing only
    cx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True); pg = cx.new_page(); ev = pg.evaluate; pg.on('pageerror', lambda e: errors.append('phone: ' + str(e))); pg.goto(u + '/'); pg.wait_for_timeout(1500); pg.screenshot(path=T + '/a-phone.png')
    seen = "(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return !!r && r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })"; dark = ev("getComputedStyle(document.documentElement).backgroundColor.match(/\\d+/g).every(v => v < 60)")
    ok('a phone gets the dark player without the Studio', dark and ev("!document.querySelector('#tab-studio').offsetWidth && !document.querySelector('#guide').offsetWidth") and 'Ready to paint' not in ev("document.querySelector('#games-list').textContent")); pg.tap('#demo'); ok('the demo opens on a phone', until("remasters.state.mode === 'hd'")); pg.wait_for_timeout(700); ev("remasters.view('studio')"); ok('and stays out of the Studio', ev('remasters.state.view') == 'play')
    box = ev("(() => { const a = document.querySelector('#screen').getBoundingClientRect(), b = document.querySelector('#pad').getBoundingClientRect(); return [a.bottom, b.top, innerHeight]; })()"); ok('the game is above, the controller below', box[0] <= box[2] * .62 and box[1] >= box[0] - 1, box); ok('nothing is cut off sideways', ev('document.documentElement.scrollWidth <= innerWidth'))
    keys = ('#set', '#wide', '#more', '#flip', '.dpad', '.three [data-b=a] .cap', '.three [data-b=b] .cap', '.three [data-b=c] .cap', '.three [data-b=start]'); ok('with every button on the screen', all(ev(f"{seen}({q!r})") for q in keys) and not ev("document.querySelector('header').offsetWidth || document.querySelector('#lever').offsetWidth"), [q for q in keys if not ev(f"{seen}({q!r})")]); pg.screenshot(path=T + '/b-phone.png')
    press = "([s, dx, dy, id]) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent('pointerdown', { pointerId: id, clientX: r.left + r.width * dx, clientY: r.top + r.height * dy, bubbles: true })); return remasters.engine.input.touch; }"; let_go = "[1, 2].forEach(i => document.querySelector('#pad').dispatchEvent(new PointerEvent('pointerup', { pointerId: i, bubbles: true })))"; ways = []
    for k in range(8): ways.append(ev(press, ['.dpad', .5 + .36 * math.sin(k * math.pi / 4), .5 - .36 * math.cos(k * math.pi / 4), 1])); ev(let_go)
    ok('the pad has eight directions', ways == [1, 9, 8, 10, 2, 6, 4, 5], ways); ok('and works together with a button', [ev(press, ['.dpad', .9, .5, 1]), ev(press, ['.three [data-b=b] .cap', .5, .5, 2])] == [8, 8 + 16])
    ok('a thumb may slide outside it', ev("(document.querySelector('#pad').dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 1, clientY: document.querySelector('.dpad').getBoundingClientRect().top + 90, bubbles: true })), remasters.engine.input.touch)") & 4); ev(let_go); ok('letting go stops it', ev('remasters.engine.input.touch') == 0)
    pg.tap('#flip'); ok('the switch goes to Classic', ev('remasters.state.mode') == 'classic'); pg.tap('#flip'); ok('and back to HD', ev('remasters.state.mode') == 'hd')
    pg.tap('#set'); pg.wait_for_timeout(300); ok('the game waits while the settings are open', not ev('remasters.engine.running')); pg.select_option('#sheet select', '6'); pg.tap('#sheet .main'); pg.wait_for_timeout(300); ok('X, Y and Z can be switched on', ev("remasters.engine.running && !document.querySelector('.three').getBoundingClientRect().width") and all(ev(f"{seen}({q!r})") for q in ('.face.six [data-b=x] .cap', '.face.six [data-b=z] .cap', '.face.six [data-b=start]')) and ev(press, ['.face.six [data-b=x] .cap', .5, .5, 1]) == 0x400); ev(let_go); pg.screenshot(path=T + '/c-phone-six.png')
    pg.tap('#wide'); pg.wait_for_timeout(500); ok('the bar has real full screen', ev('!!document.fullscreenElement')); pg.tap('#wide'); pg.wait_for_timeout(500)
    pg.tap('#more'); pg.tap('text=Save this moment'); pg.wait_for_timeout(500); pg.tap('#more'); ok('the menu saves and loads', not ev("[...document.querySelectorAll('#sheet button')].find(b => b.textContent.startsWith('Load')).disabled")); pg.tap('text=Remasters and other games'); pg.wait_for_timeout(500)
    ok('leaving it shows the remasters and pauses', ev("!remasters.engine.running && !document.body.classList.contains('full') && document.querySelector('#open-top').offsetWidth > 0 && document.querySelector('#side-play').textContent.includes('Candlelight')")); pg.screenshot(path=T + '/d-phone-page.png'); pg.tap('#full'); pg.wait_for_timeout(400); ok('Play goes back to the game', ev("remasters.engine.running && document.body.classList.contains('full')")); cx.close()
    # sideways, in a browser that has no full screen of its own
    cx = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, has_touch=True, is_mobile=True); cx.add_init_script('Element.prototype.requestFullscreen = undefined'); pg = cx.new_page(); ev = pg.evaluate; pg.on('pageerror', lambda e: errors.append('phone: ' + str(e))); pg.goto(u + '/'); pg.wait_for_timeout(500); pg.tap('#demo'); until("remasters.state.mode === 'hd'"); pg.wait_for_timeout(700)
    ok('sideways the game has the full height', ev("Math.abs(document.querySelector('#screen').getBoundingClientRect().height - innerHeight) < 2")); ok('with a see-through controller on top of it', all(ev(f"{seen}({q!r})") for q in ('#more', '#flip', '.dpad', '.three [data-b=a] .cap', '.three [data-b=start]')) and ev("getComputedStyle(document.querySelector('.dpad')).opacity") < '0.7'); pg.screenshot(path=T + '/e-phone-wide.png')
    pg.go_back(); pg.wait_for_timeout(500); ok('going back only leaves the player', ev("!document.body.classList.contains('full') && !!remasters.state.rom")); b.close()
print('pictures in', T); print('page errors:', errors or 'none'); sys.exit(1 if fails or errors else 0)
