// Paints sheets with the person's own Google AI key. The key goes to Google and nowhere else.
export const MODELS = { 'gemini-3.1-flash-image': { name: 'Nano Banana 2', price: 0.10 }, 'gemini-3-pro-image': { name: 'Nano Banana Pro', price: 0.13 } }; // dollars for a 2K picture, December 2026
const HOST = 'https://generativelanguage.googleapis.com/v1beta/models/';

const base64 = async b => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// sheet: what to paint. style: a finished sheet to match, if there is one.
export async function paint({ key, model, text, sheet, style, signal }) {
  const parts = [{ text: style ? text + ' Use the second image only as a reference for the style.' : text }]; for (const b of [sheet, style]) if (b) parts.push({ inline_data: { mime_type: b.type, data: await base64(b) } });
  const image = { aspectRatio: '1:1', imageSize: '2K' }, forms = [{ imageConfig: image }, { responseFormat: { image } }]; let form = 0;
  for (let tries = 0; ; tries++) {
    let r, j; try { r = await fetch(`${HOST}${model}:generateContent`, { method: 'POST', signal, headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...forms[form] } }) }); j = await r.json().catch(() => null); } catch (e) { if (signal?.aborted) throw e; if (tries < 2) { await wait(3000); continue; } throw new Error('Google can\'t be reached. Check your connection and try again.'); }
    if (r.ok) { const p = j?.candidates?.[0]?.content?.parts?.map(p => p.inlineData || p.inline_data).find(Boolean); if (p) { const s = atob(p.data), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Blob([u], { type: p.mimeType || p.mime_type || 'image/png' }); } if (tries < 1) continue; throw new Error('The generator returned no picture for this sheet. Try it again, or paint it by hand.'); }
    const why = j?.error?.message || ''; if (r.status === 400 && !form && /unknown name|cannot find field/i.test(why)) { form = 1; continue; }
    if (r.status === 400 && /api key/i.test(why) || r.status === 401 || r.status === 403) throw Object.assign(new Error('Google doesn\'t accept this key. Check it, and check that billing is switched on for it.'), { stop: true });
    if ((r.status === 429 || r.status >= 500) && tries < 4) { await wait(5000 * 2 ** tries); continue; }
    if (r.status === 429) throw Object.assign(new Error('Your Google account has reached its limit for now. Carry on later: finished sheets are kept.'), { stop: true }); throw new Error('Google answered: ' + (why || r.status));
  }
}
