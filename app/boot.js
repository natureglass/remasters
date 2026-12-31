// Starts the site, after making sure that all of its files are of the same version.
// Browsers keep files for a while, each for itself, so after an update they could mix old and new ones.
// files.json has a code for every file. Whatever changed since the last visit is fetched again, past the browser's copy.
const root = new URL('../', import.meta.url), KEY = 'files', WAIT = 3000, say = t => { document.querySelector('#boot').textContent = t; }; let late = [];
async function update() {
  let had = null; try { had = JSON.parse(localStorage[KEY] || 'null'); } catch { } let now; const r = await fetch(new URL('files.json', root), { cache: 'no-store', signal: AbortSignal.timeout?.(5000) }); if (!r.ok) return; now = await r.json();
  const have = { ...(had || Object.fromEntries(Object.entries(now).filter(([f]) => f.endsWith('.wasm')))) } /* a first visit gets that one anyway */, fresh = new Set(), todo = () => Object.keys(now).filter(f => have[f] !== now[f]); if (!todo().length) return;
  const get = () => Promise.all(todo().map(async f => {
    const r = await fetch(new URL(f, root), { cache: 'reload' }).catch(() => null); if (!r?.ok) return; const b = await r.arrayBuffer();
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 12); if (h === now[f]) { have[f] = h; fresh.add(f); }
  }));
  // Right after an update the server still has old files, or misses new ones, for a moment. Without them nothing works.
  await get(); for (let i = 0; i < 12 && todo().length; i++) { say('A new version is just being published. One moment...'); await new Promise(y => setTimeout(y, WAIT)); await get(); } say(''); late = todo();
  for (const f in have) if (!(f in now)) delete have[f]; try { localStorage[KEY] = JSON.stringify(have); } catch { return; }
  if (had && fresh.has('index.html')) { location.reload(); return new Promise(() => {}); }
  if (fresh.has('style.css')) for (const l of document.querySelectorAll('link[rel=stylesheet]')) { const n = l.cloneNode(); n.href = 'style.css?' + now['style.css']; await new Promise(y => { n.onload = n.onerror = y; l.after(n); }); l.remove(); }
}
await update().catch(e => console.warn('Could not look for a newer version:', e));
try { await import('./main.js'); } catch (e) {
  console.error(e); say(late.length ? 'A new version is just being published, and some of it is still missing. This page tries again by itself.' : 'The site could not start. Reload the page, and if that does not help, try another browser.'); if (late.length) setTimeout(() => location.reload(), 30000);
}
