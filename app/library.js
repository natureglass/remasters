// The list of approved remasters, and the choice of the best one for a ROM.
import { CONFIG } from './config.js';

export async function loadIndex(urls = CONFIG.packIndexes) {
  const games = new Map(), got = [], starters = [], cheats = [];
  for (const url of urls) {
    try {
      const r = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout?.(8000) }); if (!r.ok) continue; const j = await r.json(); if (j.format !== 1) continue; got.push(url); cheats.push(...j.cheats || []); for (const s of j.starters || []) if (!starters.some(x => x.id === s.id)) starters.push({ ...s, url: new URL(s.path, url).href });
      for (const g of j.games) { const e = games.get(g.id) || { ...g, packs: [] }; games.set(g.id, e); for (const p of g.packs) if (!e.packs.some(q => q.id === p.id)) e.packs.push({ ...p, base: new URL(p.path, url).href }); }
    } catch { /* unreachable: the next list, or classic mode, takes over */ }
  }
  return { games: [...games.values()], starters, cheats, reached: got };
}

// Every game there is something for: finished remasters first, then games that are ready to paint.
export function catalogue(index) {
  const by = new Map(), n = s => s.toLowerCase().replace(/[^a-z0-9]/g, ''), at = (title, roms) => { const k = [...by.values()].find(g => n(g.title) === n(title) || g.roms.some(r => roms.some(q => q.sha256 === r.sha256))); if (k) return k; const g = { title, roms: [], packs: [], starters: [] }; by.set(title, g); return g; };
  const add = (g, roms) => { for (const r of roms) if (!g.roms.some(q => q.sha256 === r.sha256)) g.roms.push(r); };
  for (const x of index.games) if (x.packs.length) { const g = at(x.title, x.packs.flatMap(p => p.roms)); g.home = x.home; g.packs.push(...[...x.packs].sort((a, b) => score(b) - score(a))); x.packs.forEach(p => add(g, p.roms)); }
  for (const s of index.starters) { const g = at(s.game, s.roms); g.starters.push(s); add(g, s.roms); }
  return [...by.values()].sort((a, b) => !!b.packs.length - !!a.packs.length || a.title.localeCompare(b.title));
}
// "Region E, GM T-70076 -50" for people: which box to look for.
export function version(label) {
  const names = { E: 'Europe', U: 'USA', J: 'Japan' }, m = /^Region (\w+)(?:, (.*))?$/.exec(label || ''), l = m && /^[EUJ]+$/.test(m[1]) ? [...m[1]].map(c => names[c]) : null; if (!l) return label || 'Original';
  return (l.length === 3 ? 'All regions' : l.join(' and ') + ' version') + (m[2] ? `, serial ${m[2].replace(/^(GM|AI)\s+/, '').replace(/\s+/g, ' ').toUpperCase()}` : '');
}

// Lower end of the likely share of positive votes (Wilson score). Few votes means a cautious number.
export function confidence(up, down) {
  const n = up + down; if (!n) return 0; const z = 1.96, p = up / n;
  return (p + z * z / (2 * n) - z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n)) / (1 + z * z / n);
}
export function score(p) {
  const v = p.votes || { up: 0, down: 0 }, done = Math.max(0, Math.min(1, (p.coverage || 0) / 100));
  return (v.up + v.down ? confidence(v.up, v.down) : 0.2) * (0.4 + 0.6 * done) + (p.recommended ? 0.05 : 0);
}
// Best first. Packs made for exactly this ROM always come before the others.
export function forRom(index, sha) {
  const out = [];
  for (const g of index.games) for (const p of g.packs) if (p.roms.some(r => r.sha256 === sha)) out.push({ ...p, game: g.title, exact: true, score: score(p) });
  return out.sort((a, b) => b.score - a.score);
}
// Same game, other revision: offered, never picked automatically.
export function forTitle(index, info) {
  const n = s => s.toLowerCase().replace(/[^a-z0-9]/g, ''), t = n(info.title), out = [];
  if (t.length < 4) return out;
  for (const g of index.games) if (n(g.title) === t || (g.headerTitles || []).some(h => n(h) === t)) for (const p of g.packs) out.push({ ...p, game: g.title, exact: false, score: score(p) });
  return out.sort((a, b) => b.score - a.score);
}
