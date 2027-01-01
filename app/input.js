import { BUTTONS as B } from './core.js';
const KEYS = { ArrowUp: B.up, ArrowDown: B.down, ArrowLeft: B.left, ArrowRight: B.right, KeyZ: B.a, KeyX: B.b, KeyC: B.c, KeyA: B.x, KeyS: B.y, KeyD: B.z, Enter: B.start, ShiftRight: B.mode };
// a second player on the same keyboard
const SECOND = { KeyI: B.up, KeyK: B.down, KeyJ: B.left, KeyL: B.right, KeyV: B.a, KeyB: B.b, KeyN: B.c, KeyM: B.start };
// standard gamepad layout: the three face buttons in a row are X, A, B on an Xbox pad
const PAD = [B.b, B.c, B.a, B.y, B.x, B.z, 0, 0, B.mode, B.start, 0, 0, B.up, B.down, B.left, B.right];

export class Input {
  constructor() {
    this.keys = 0; this.keys2 = 0; this.touch = 0; this.enabled = true; this.guest = false; /* the only gamepad is for the second player */
    const typing = e => e.target.closest?.('input, textarea, select, dialog');
    addEventListener('keydown', e => { if (!this.enabled || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return; const k = KEYS[e.code], k2 = SECOND[e.code]; if (k2) this.keys2 |= k2; if (!k || (e.code === 'Enter' && e.target.closest?.('button, a, summary'))) return; this.keys |= k; e.preventDefault(); });
    addEventListener('keyup', e => { this.keys &= ~(KEYS[e.code] || 0); this.keys2 &= ~(SECOND[e.code] || 0); });
    addEventListener('blur', () => { this.keys = 0; this.keys2 = 0; this.touch = 0; });
  }
  read() {
    const out = [this.enabled ? this.keys | this.touch : 0, this.enabled ? this.keys2 : 0], all = [...navigator.getGamepads?.() || []]; let n = this.guest && all.filter(g => g?.connected).length === 1 ? 1 : 0;
    for (const g of all) { if (!g || !g.connected || n > 1) continue; let v = 0; g.buttons.forEach((b, i) => { if (b.pressed) v |= PAD[i] || 0; }); const [x, y] = g.axes; if (x < -0.5) v |= B.left; if (x > 0.5) v |= B.right; if (y < -0.5) v |= B.up; if (y > 0.5) v |= B.down; out[n++] |= v; }
    return out.map(v => { if ((v & 3) === 3) v &= ~3; if ((v & 12) === 12) v &= ~12; return v; });
  }
  // On-screen controls for phones. A thumb rarely stays inside the lines: whoever starts on the cross keeps steering
  // wherever the thumb goes, and next to a round button the nearest one counts.
  bind(el) {
    let was = 0; const held = new Map(), sum = () => { this.touch = 0; for (const v of held.values()) this.touch |= v.now; for (const b of el.querySelectorAll('[data-b]')) b.classList.toggle('held', !!(this.touch & B[b.dataset.b]));
      const t = this.touch, x = (t & B.right ? 1 : 0) - (t & B.left ? 1 : 0), y = (t & B.down ? 1 : 0) - (t & B.up ? 1 : 0), pad = el.querySelector('.dpad'); pad.classList.toggle('on', !!(x || y)); pad.style.setProperty('--dx', x); pad.style.setProperty('--dy', y); if (x || y) pad.style.setProperty('--turn', Math.atan2(x, -y) * 180 / Math.PI + 'deg');
      if (this.buzz && t & ~was) navigator.vibrate?.(9); was = t; };
    const steer = (d, e) => { const r = d.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; let v = 0; if (Math.hypot(x, y) > 0.1) { /* eight directions, each an equal slice */ if (Math.abs(x) > Math.abs(y) * 0.414) v |= x < 0 ? B.left : B.right; if (Math.abs(y) > Math.abs(x) * 0.414) v |= y < 0 ? B.up : B.down; } return v; };
    const near = (l, e) => { let best = 0, most = 0.95; for (const b of l) { const r = b.getBoundingClientRect(); if (!r.width) continue; const d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) / r.width; if (d < most) { most = d; best = B[b.parentNode.dataset.b]; } } return best; };
    el.addEventListener('pointerdown', e => {
      const t = e.target.closest('[data-b=start], .dpad, .face'); if (!t) return; const zone = t, find = zone.matches('.dpad') ? q => steer(zone, q) : zone.matches('.face') ? q => near(keys, q) : () => B.start, keys = zone.querySelectorAll('.key .cap');
      try { el.setPointerCapture(e.pointerId); } catch { /* made by a test */ } held.set(e.pointerId, { find, now: find(e) }); sum(); e.preventDefault();
    });
    el.addEventListener('pointermove', e => { const h = held.get(e.pointerId); if (h) { h.now = h.find(e); sum(); } });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, e => { held.delete(e.pointerId); sum(); }); el.addEventListener('contextmenu', e => e.preventDefault());
  }
}
