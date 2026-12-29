// Starts the site, after making sure that all of its files are of the same version.
// Browsers keep files for a while, each for itself, so after an update they could mix old and new ones.
// files.json has a code for every file. Whatever changed since the last visit is fetched again, past the browser's copy.
const root = new URL('../', import.meta.url), KEY = 'files';
async function update() {
  let had = null; try { had = JSON.parse(localStorage[KEY] || 'null'); } catch { } let now; const r = await fetch(new URL('files.json', root), { cache: 'no-store', signal: AbortSignal.timeout?.(5000) }); if (!r.ok) return; now = await r.json();
  const have = { ...(had || Object.fromEntries(Object.entries(now).filter(([f]) => f.endsWith('.wasm')))) } /* a first visit gets that one anyway */, list = Object.keys(now).filter(f => have[f] !== now[f]), fresh = new Set(); if (!list.length) return;
  await Promise.all(list.map(async f => {
    const r = await fetch(new URL(f, root), { cache: 'reload' }).catch(() => null); if (!r?.ok) return; const b = await r.arrayBuffer();
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 12); if (h === now[f]) { have[f] = h; fresh.add(f); } // otherwise the server isn't done yet: again next time
  }));
  for (const f in have) if (!(f in now)) delete have[f]; try { localStorage[KEY] = JSON.stringify(have); } catch { return; }
  if (had && fresh.has('index.html')) { location.reload(); return new Promise(() => {}); }
  if (fresh.has('style.css')) for (const l of document.querySelectorAll('link[rel=stylesheet]')) { const n = l.cloneNode(); n.href = 'style.css?' + now['style.css']; await new Promise(y => { n.onload = n.onerror = y; l.after(n); }); l.remove(); }
}
await update().catch(e => console.warn('Could not look for a newer version:', e)); await import('./main.js');
