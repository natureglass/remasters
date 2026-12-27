import { BUTTONS as B } from './core.js';
const KEYS = { ArrowUp: B.up, ArrowDown: B.down, ArrowLeft: B.left, ArrowRight: B.right, KeyZ: B.a, KeyX: B.b, KeyC: B.c, KeyA: B.x, KeyS: B.y, KeyD: B.z, Enter: B.start, ShiftRight: B.mode };
// standard gamepad layout: the three face buttons in a row are X, A, B on an Xbox pad
const PAD = [B.b, B.c, B.a, B.y, B.x, B.z, 0, 0, B.mode, B.start, 0, 0, B.up, B.down, B.left, B.right];

export class Input {
  constructor() {
    this.keys = 0; this.touch = 0; this.enabled = true;
    const typing = e => e.target.closest?.('input, textarea, select, dialog');
    addEventListener('keydown', e => { if (!this.enabled || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return; const k = KEYS[e.code]; if (!k || (e.code === 'Enter' && e.target.closest?.('button, a, summary'))) return; this.keys |= k; e.preventDefault(); });
    addEventListener('keyup', e => { this.keys &= ~(KEYS[e.code] || 0); });
    addEventListener('blur', () => { this.keys = 0; this.touch = 0; });
  }
  read() {
    const out = [this.enabled ? this.keys | this.touch : 0, 0]; let n = 0;
    for (const g of navigator.getGamepads?.() || []) { if (!g || !g.connected || n > 1) continue; let v = 0; g.buttons.forEach((b, i) => { if (b.pressed) v |= PAD[i] || 0; }); const [x, y] = g.axes; if (x < -0.5) v |= B.left; if (x > 0.5) v |= B.right; if (y < -0.5) v |= B.up; if (y > 0.5) v |= B.down; out[n++] |= v; }
    return out.map(v => { if ((v & 3) === 3) v &= ~3; if ((v & 12) === 12) v &= ~12; return v; });
  }
  // on-screen controls for phones
  bind(el) {
    const held = new Map(), sum = () => { this.touch = 0; for (const v of held.values()) this.touch |= v; for (const b of el.querySelectorAll('[data-b]')) b.classList.toggle('held', !!(this.touch & B[b.dataset.b])); };
    const at = e => { const t = document.elementFromPoint(e.clientX, e.clientY); const d = t?.closest?.('.dpad'); if (d) { const r = d.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; let v = 0; if (Math.hypot(x, y) > 0.12) { if (Math.abs(x) > Math.abs(y) * 0.45) v |= x < 0 ? B.left : B.right; if (Math.abs(y) > Math.abs(x) * 0.45) v |= y < 0 ? B.up : B.down; } return v; } return B[t?.dataset?.b] || 0; };
    el.addEventListener('pointerdown', e => { el.setPointerCapture?.(e.pointerId); held.set(e.pointerId, at(e)); sum(); e.preventDefault(); });
    el.addEventListener('pointermove', e => { if (held.has(e.pointerId)) { held.set(e.pointerId, at(e)); sum(); } });
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, e => { held.delete(e.pointerId); sum(); });
  }
}
