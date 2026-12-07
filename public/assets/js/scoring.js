// Quantum Readiness scoring. Shared by the build (Node) and the browser: one source of truth.
// Methodology is published on methodology.html; change weights there and here together.

export const CRITERIA = [
  {
    key: 'sigs',
    label: 'Post-quantum signatures',
    question: 'Can users sign with a quantum-safe scheme today?',
    levels: {
      native: { points: 40, label: 'Default on mainnet' },
      optin: { points: 28, label: 'Opt-in on mainnet' },
      testnet: { points: 18, label: 'On a public testnet' },
      prototype: { points: 12, label: 'Prototype or devnet' },
      proposal: { points: 6, label: 'Proposal or research only' },
      none: { points: 0, label: 'No work published' }
    }
  },
  {
    key: 'plan',
    label: 'Migration plan',
    question: 'Is there a committed plan with dates?',
    levels: {
      native: { points: 20, label: 'Already post-quantum' },
      committed: { points: 20, label: 'Official roadmap with dates' },
      formal: { points: 12, label: 'Formal proposal or undated roadmap' },
      research: { points: 6, label: 'Discussion only' },
      none: { points: 0, label: 'No plan announced' }
    }
  },
  {
    key: 'upgrade',
    label: 'Upgrade path for holders',
    question: 'What can a holder do once quantum-safe keys exist?',
    levels: {
      inplace: { points: 20, label: 'Switch to a quantum-safe key, same address' },
      move: { points: 10, label: 'Move funds to a quantum-safe vault' },
      rotate: { points: 5, label: 'Key rotation exists, no quantum-safe key yet' },
      none: { points: 0, label: 'Must wait for the protocol upgrade' }
    }
  },
  {
    key: 'exposure',
    label: 'Public-key exposure',
    question: 'How often is a wallet’s public key visible on-chain?',
    levels: {
      pq: { points: 20, label: 'Keys are quantum-safe' },
      hashed: { points: 12, label: 'Hidden until the first spend' },
      afterSend: { points: 5, label: 'Public after the first transaction' },
      always: { points: 0, label: 'The address is the public key' }
    }
  }
];

export const GRADES = [
  { min: 80, letter: 'A', label: 'Quantum-ready', tone: 'a' },
  { min: 60, letter: 'B', label: 'Ready for early adopters', tone: 'b' },
  { min: 45, letter: 'C', label: 'Upgrade in progress', tone: 'c' },
  { min: 25, letter: 'D', label: 'Planning stage', tone: 'd' },
  { min: 0, letter: 'F', label: 'Not started', tone: 'f' }
];

export function gradeFor(score) {
  return GRADES.find((g) => score >= g.min) || GRADES[GRADES.length - 1];
}

/** Returns { score, grade, parts: [{key,label,level,levelLabel,points,max}] } or throws on unknown levels. */
export function scoreCoin(levels) {
  let score = 0;
  const parts = CRITERIA.map((c) => {
    const lv = c.levels[levels[c.key]];
    if (!lv) throw new Error(`Unknown level "${levels[c.key]}" for ${c.key}`);
    const max = Math.max(...Object.values(c.levels).map((l) => l.points));
    score += lv.points;
    return { key: c.key, label: c.label, level: levels[c.key], levelLabel: lv.label, points: lv.points, max };
  });
  return { score, grade: gradeFor(score), parts };
}
