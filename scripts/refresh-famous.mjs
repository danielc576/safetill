// Scores the famous wallets shown on the home page and writes data/famous.json.
// Runs daily in the deploy workflow (and by hand: node scripts/refresh-famous.mjs).
// These are well-known public addresses, never a visitor's. If a lookup fails, the last good entry stays.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAddress } from '../public/assets/js/address.js';
import { analyze } from '../public/assets/js/scan.js';
import { fileLetter } from '../public/assets/js/status.js';
import { brief } from '../public/assets/js/analyst.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'famous.json');
const data = JSON.parse(await readFile(FILE, 'utf8'));
const today = new Date().toISOString().slice(0, 10);
let ok = 0;

for (const w of data.wallets) {
  try {
    const p = await parseAddress(w.address);
    if (p.error) throw new Error(p.error);
    const r = await analyze(p);
    if (r.score === null) throw new Error('quantum check unavailable');
    Object.assign(w, { now: fileLetter(r.now.letter), q: fileLetter(r.q.letter), score: r.score, best: r.best, checked: today });
    ok++;
    console.log(`${w.name}: ${r.score}/100 (best ${r.best}) — ${brief(r)}`);
  } catch (e) {
    console.warn(`${w.name}: kept the ${w.checked} result (${e.message})`);
  }
  await new Promise((res) => setTimeout(res, 800)); // be gentle with the free APIs
}
await writeFile(FILE, JSON.stringify(data, null, 2) + '\n');
console.log(`Refreshed ${ok}/${data.wallets.length} famous wallets.`);
