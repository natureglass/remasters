// Tiny helper for building the panels: h('button', { class: 'main', onclick }, 'Text', child)
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) { const v = props[k]; if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false)); return e;
}
export const $ = s => document.querySelector(s);
export function toast(text, bad) { const p = h('p', { class: bad ? 'bad' : '' }, text); $('#toasts').append(p); setTimeout(() => p.remove(), bad ? 9000 : 4500); }
export const guard = f => async (...a) => { try { await f(...a); } catch (e) { console.error(e); toast(e.message || String(e), true); } };
export function download(name, data) { const a = h('a', { href: URL.createObjectURL(data instanceof Blob ? data : new Blob([data])), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
export function pickFile(accept, multiple = false) { return new Promise(y => { const f = $('#file'); f.accept = accept; f.multiple = multiple; f.value = ''; f.onchange = () => y([...f.files]); f.oncancel = () => y([]); f.click(); }); }
