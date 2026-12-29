// Writes files.json, with which the site finds out what changed (see app/boot.js). Run after changing anything in app,
// vendor, index.html or style.css: npm run files
import fs from 'fs'; import path from 'path'; import { createHash } from 'crypto'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export function listFiles() {
  const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : d + '/' + e.name);
  const bytes = f => { const b = fs.readFileSync(path.join(root, f)); return f.endsWith('.wasm') ? b : b.toString('utf8').replace(/\r\n/g, '\n'); }; // Git on Windows may have changed the line ends
  return Object.fromEntries(['index.html', 'style.css', ...walk('app'), ...walk('vendor')].filter(f => /\.(html|css|js|wasm)$/.test(f)).sort().map(f => [f, createHash('sha256').update(bytes(f)).digest('hex').slice(0, 12)]));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { fs.writeFileSync(root + '/files.json', JSON.stringify(listFiles(), null, 1) + '\n'); console.log('files.json is up to date'); }
