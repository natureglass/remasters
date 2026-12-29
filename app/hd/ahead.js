// Which backgrounds should be ready before they are shown?
//  1. The ones on the screen, and the small ones: a menu or a "get ready" screen takes little room and comes back often.
//  2. What came after the last large one before, on this device.
//  3. Other parts of the same level: their tiles are in the console's memory long before they scroll into view.
//  4. What comes next in the pack, which the Studio writes in the order of the game.
//  5. What was on the screen last, because games go back as well.
const ON = 0.6, OFF = 0.45, LAST = 6, SMALL = 16, SHARE = 0.35;

export class Ahead {
  constructor() { this.known = {}; this.set([]); }
  // rooms: [{ id, tiles: [key], size }] in the order of the packs. size and space: in squares of the atlas
  set(rooms, space = Infinity) {
    this.rooms = rooms; this.now = []; this.last = []; this.at = []; this.near = new Map(); this.by = new Map(); this.dirty = true;
    rooms.forEach((r, i) => r.tiles.forEach(k => { const l = this.by.get(k); if (l) l.push(i); else this.by.set(k, [i]); }));
    let left = space * SHARE; this.small = new Set(); rooms.map((r, i) => i).sort((a, b) => rooms[a].size - rooms[b].size || a - b).forEach(i => { if (rooms[i].size <= SMALL && rooms[i].size <= left) { left -= rooms[i].size; this.small.add(i); } });
  }
  // What the matcher sees now. True when it learned something.
  stage(list) {
    const now = [...new Set(list.filter(i => i >= 0))]; if (!now.length || (now.length === this.now.length && now.every(i => this.now.includes(i)))) return false; this.now = now; this.dirty = true;
    const large = now.filter(i => !this.small.has(i)), fresh = large.filter(i => !this.at.includes(i)); if (!fresh.length) return false;
    // two layers of one stage come on a few frames apart, so what is on now also counts as where we are
    for (const a of this.at) for (const b of fresh) { const n = this.known[this.rooms[a].id] ??= {}, k = this.rooms[b].id; n[k] = Math.min(99, (n[k] || 0) + 1); }
    this.last = [...large, ...this.last.filter(i => !large.includes(i))].slice(0, LAST); this.at = large; return true;
  }
  // keys: every tile in the console's memory
  memory(keys) {
    if (this.rooms.length < 2) return; const hit = new Uint16Array(this.rooms.length); for (const k of keys) for (const i of this.by.get(k) || []) hit[i]++;
    this.rooms.forEach((r, i) => { const s = hit[i] / Math.max(1, r.tiles.length); if (s >= ON ? !this.near.has(i) : s < OFF && this.near.has(i)) { if (s >= ON) this.near.set(i, s); else this.near.delete(i); this.dirty = true; } });
  }
  // All rooms, the most needed first.
  order() {
    const n = this.rooms.length, out = new Set(), at = new Map(this.rooms.map((r, i) => [r.id, i])), add = i => { if (i >= 0 && i < n) out.add(i); }; this.now.forEach(add); this.small.forEach(add);
    const next = new Map(); for (const i of this.at) for (const [k, v] of Object.entries(this.known[this.rooms[i].id] || {})) if (at.has(k)) next.set(at.get(k), (next.get(at.get(k)) || 0) + v);
    [...next].sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(q => add(q[0]));
    // when nearly everything looks near, the game builds all of its rooms from the same tiles, and it says nothing
    if (this.near.size <= Math.max(6, n / 3)) [...this.near].sort((a, b) => b[1] - a[1]).forEach(q => add(q[0]));
    const from = Math.max(-1, ...this.at); add(from + 1); this.last.slice(0, 2).forEach(add); for (let d = 2; d <= 4; d++) add(from + d); this.last.forEach(add); for (let d = 1; d <= n; d++) add((from + d) % n); return [...out];
  }
}
