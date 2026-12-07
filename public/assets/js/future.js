// The quantum time machine: simple, published what-if math shared by the build and the browser.
// Today's record: 96 logical qubits (Jan 2026). Needed to break a Bitcoin/Ethereum key: ~1,200 (Google, Mar 2026).
// The record doubled in about 2 years (48 in Dec 2023 → 96 in Jan 2026). We show three paces around that.
// The build checks these two numbers against data/clock.json, so they can't drift apart.
export const BASE = { year: 2026, qubits: 96 };
export const NEEDED = 1200;
export const PACES = {
  slow: { label: 'Slow', years: 3 },
  pace: { label: 'Today’s pace', years: 2 },
  fast: { label: 'Fast', years: 1 }
};

export const qubitsAt = (year, pace = 'pace') => BASE.qubits * 2 ** ((year - BASE.year) / PACES[pace].years);
export const yearFor = (qubits, pace = 'pace') => BASE.year + PACES[pace].years * Math.log2(qubits / BASE.qubits);

/** The year quantum computers could reach a visible crypto key, per pace: { fast, pace, slow }. */
export function safeUntil() {
  const y = (p) => Math.round(yearFor(NEEDED, p));
  return { fast: y('fast'), pace: y('pace'), slow: y('slow') };
}

/** What sits at each height. needs = logical qubits to open it; null = out of reach or already upgraded. */
export const LOCKS = [
  { id: 'visible', icon: '🔑', name: 'Crypto wallets with a visible key', needs: NEEDED, open: 'Reachable', closed: 'Out of reach', note: 'Fix: move to a fresh address' },
  { id: 'web', icon: '🌐', name: 'Older website locks', needs: NEEDED, open: 'Reachable', closed: 'Out of reach', note: 'Most browsers already switched to quantum-safe locks' },
  { id: 'hidden', icon: '🔐', name: 'Crypto wallets with a hidden key', needs: null, safe: 'Safe: the key isn’t in the window' },
  { id: 'chat', icon: '💬', name: 'Signal and iMessage chats', needs: null, safe: 'Already quantum-safe' },
  { id: 'aes', icon: '🔒', name: 'Passwords and bank-grade encryption', needs: null, safe: 'Out of reach: quantum barely helps' }
];
