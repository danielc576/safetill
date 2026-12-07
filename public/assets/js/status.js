// Plain-language status lights for a wallet check (shared by the build and the browser).
// Internally each check still produces a letter (used in share-page file names and analytics);
// people only ever see a light and a few words. Quantum never shows red: nothing is at risk today.
export const NOW = {
  A: { tone: 'ok', word: 'All clear', text: 'No warning signs in public data' },
  B: { tone: 'ok', word: 'Small tip', text: 'Fine today, one good habit to pick up' },
  C: { tone: 'warn', word: 'Worth fixing', text: 'Scam tokens, dust or a large hot-wallet balance' },
  D: { tone: 'bad', word: 'Act now', text: 'A serious warning, such as a look-alike scam address' },
  F: { tone: 'bad', word: 'Act now', text: 'Several serious warnings' }
};
export const QUANTUM = {
  A: { tone: 'ok', word: 'Key hidden', text: 'Safe from quantum computers for now' },
  B: { tone: 'ok', word: 'Nothing at risk', text: 'The key is visible, but the wallet is empty' },
  C: { tone: 'warn', word: 'Depends on owners', text: 'A smart-contract wallet: as safe as its owners’ keys' },
  D: { tone: 'warn', word: 'Key visible', text: 'Fix it before quantum computers catch up' },
  F: { tone: 'warn', word: 'Key visible', text: 'Coins sit behind a visible key: a free fix hides it' },
  N: { tone: 'none', word: 'Never used', text: 'Nothing here yet, so nothing is exposed' },
  U: { tone: 'none', word: 'Couldn’t check', text: 'The blockchain service was busy' }
};
export const LIGHT_HEX = { ok: '#2ee6a6', warn: '#ffd23f', bad: '#ff4d6d', none: '#7c8299' };

/** Scanner letters → share-page file letters ('–' → N, '?' → U). */
export const fileLetter = (l) => (l === '–' ? 'N' : l === '?' ? 'U' : l);
export const nowStatus = (letter) => NOW[letter] || NOW.A;
export const quantumStatus = (letter) => QUANTUM[fileLetter(letter)] || QUANTUM.U;

// ---------- Wallet safety score (0–100) ----------
// A pure function of the two checks, so a share page (r/BF.html) always shows the same number as the result.
// Today counts 60 points (risks you can act on now), quantum 40 (a future risk with a free fix).
export const NOW_POINTS = { A: 60, B: 52, C: 36, D: 15, F: 5 };
export const Q_POINTS = { A: 40, N: 40, B: 36, C: 28, D: 20, F: 12 };
export const SERIOUS_CAP = 45; // a serious warning today keeps the score under 50, whatever the quantum side says

/** Score for file letters (A–F, N, U). null when the quantum check couldn't run: never a number we didn't measure. */
export function walletScore(now, q) {
  const n = NOW_POINTS[now], k = Q_POINTS[q];
  if (n === undefined || k === undefined) return null;
  const s = n + k;
  return now === 'D' || now === 'F' ? Math.min(s, SERIOUS_CAP) : s;
}

export const SCORE_BANDS = [
  { min: 85, word: 'Excellent', tone: 'ok' },
  { min: 70, word: 'Good', tone: 'ok' },
  { min: 50, word: 'Fair', tone: 'warn' },
  { min: 0, word: 'Needs attention', tone: 'warn' }
];
export function scoreBand(score, now) {
  if (score === null) return { word: 'Couldn’t check', tone: 'none' };
  const b = SCORE_BANDS.find((x) => score >= x.min);
  return now === 'D' || now === 'F' ? { ...b, word: 'Act now', tone: 'bad' } : b;
}
