// Small wrapper around IndexedDB. Everything stays in this browser.
let db;
const open = () => db ??= new Promise((yes, no) => { const r = indexedDB.open('remasters', 1); r.onupgradeneeded = () => { for (const n of ['games', 'states', 'projects', 'settings']) r.result.createObjectStore(n); }; r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
const run = async (store, mode, f) => { const d = await open(); return new Promise((yes, no) => { const t = d.transaction(store, mode), q = f(t.objectStore(store)); t.oncomplete = () => yes(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
export const get = (s, k) => run(s, 'readonly', o => o.get(k)).catch(() => undefined);
export const put = (s, k, v) => run(s, 'readwrite', o => o.put(v, k));
export const del = (s, k) => run(s, 'readwrite', o => o.delete(k));
export const keys = s => run(s, 'readonly', o => o.getAllKeys()).catch(() => []);
