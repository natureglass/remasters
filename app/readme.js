// Shows the README.md of a remaster on this site, about the way GitHub does.
import { h } from './dom.js';

// A README comes from whoever made the remaster, so nothing of it goes into the page as it is. It is built anew from
// these parts only. What is inside of an unknown part stays; what is inside of these is dropped as well.
const PARTS = new Set('h1 h2 h3 h4 h5 h6 p a img ul ol li table thead tbody tr th td strong b em i del s ins mark small code pre blockquote hr br details summary kbd sub sup div span dl dt dd figure figcaption input'.split(' '));
const DROP = new Set('script style iframe object embed svg math template noscript textarea select button form title audio video canvas link meta base'.split(' '));
const number = v => /^\d{1,4}$/.test(v || '') ? v : null;

// GitHub's name for a heading, for links like [Credits](#credits)
export const anchor = text => text.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '').replace(/ /g, '-');
// Where a link goes. base: the folder of the remaster on the web, code: the same folder on GitHub, for people to read
export function target(href, base, code) {
  href = (href || '').trim(); if (href.startsWith('#')) { let name = href.slice(1); try { name = decodeURIComponent(name); } catch { } return { at: name.toLowerCase() }; }
  let u; try { u = new URL(href, 'relative://x/'); } catch { return null; } if (u.protocol !== 'relative:' || href.startsWith('//')) return /^(https?|mailto):$/.test(u.protocol) ? { url: u.href } : href.startsWith('//') ? { url: 'https:' + href } : null;
  try { return { url: new URL(href, code).href, file: new URL(href, base).href }; } catch { return null; }
}

export async function readme(text, { base, code }) {
  const { Marked } = await import('../vendor/marked.js'), from = new DOMParser().parseFromString(new Marked({ gfm: true }).parse(text), 'text/html').body; // a page of its own: nothing in it loads or runs
  const heads = new Map(), go = e => { e.preventDefault(); const to = heads.get(e.currentTarget.dataset.at); if (to) { to.scrollIntoView(); to.tabIndex = -1; to.focus({ preventScroll: true }); } };
  const kids = n => [...n.childNodes].map(copy), copy = n => {
    if (n.nodeType === 3) return n.data; const t = n.localName; if (n.nodeType !== 1 || DROP.has(t)) return null; if (t === 'center') return h('div', { style: 'text-align: center' }, kids(n)); if (!PARTS.has(t)) return kids(n);
    const side = /^(left|center|right)$/i.exec(n.getAttribute('align') || '')?.[0].toLowerCase(), style = side && `text-align: ${side}`;
    if (t === 'img') { const to = target(n.getAttribute('src'), base, base); if (!to?.url || /^mailto/.test(to.url)) return null; return h('img', { src: to.file || to.url, alt: n.getAttribute('alt') || '', title: n.getAttribute('title'), width: number(n.getAttribute('width')), height: number(n.getAttribute('height')) }); }
    if (t === 'input') return n.getAttribute('type') === 'checkbox' ? h('input', { type: 'checkbox', checked: n.hasAttribute('checked'), disabled: true }) : null;
    if (t === 'a') { const to = target(n.getAttribute('href'), base, code); if (!to) return kids(n); if (to.url === location.origin + '/') return h('a', { href: '#', onclick: e => { e.preventDefault(); scrollTo(0, 0); } }, kids(n)); /* this site: the button is at the top */ return to.url ? h('a', { href: to.url, target: '_blank', rel: 'noopener' }, kids(n)) : h('a', { href: '#', 'data-at': to.at, onclick: go }, kids(n)); }
    const e = h(t, { style, open: t === 'details' && n.hasAttribute('open'), start: t === 'ol' ? number(n.getAttribute('start')) : null, colspan: number(n.getAttribute('colspan')), rowspan: number(n.getAttribute('rowspan')) }, kids(n));
    if (/^h\d$/.test(t)) { const name = anchor(e.textContent); let k = name, i = 0; while (heads.has(k)) k = `${name}-${++i}`; heads.set(k, e); }
    if (t === 'thead' && !e.textContent.trim() && !e.querySelector('img')) return null; // a table without titles
    if (t === 'blockquote') { const p = e.querySelector('p'), m = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/.exec(p?.firstChild?.data || ''); if (m) { p.firstChild.data = p.firstChild.data.slice(m[0].length); e.prepend(h('strong', {}, m[1][0] + m[1].slice(1).toLowerCase())); } }
    return t === 'table' ? h('div', { class: 'wide' }, e) : e;
  };
  return h('div', { class: 'readme' }, kids(from));
}

// The README next to a remaster, or null when it has none.
export async function findReadme(base) {
  for (const name of ['README.md', 'readme.md']) { const r = await fetch(new URL(name, base), { cache: 'no-cache', signal: AbortSignal.timeout?.(15000) }).catch(() => null); if (r?.ok) { const t = await r.text(); return t.length < 500000 ? t : null; } if (!r) throw new Error('The description can\'t be reached right now.'); } return null;
}
