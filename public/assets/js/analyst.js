// The wallet analyst: turns one scan result into a short, personal explanation and answers to follow-up
// questions. Pure functions (no DOM, no network), so they're tested in Node. Every sentence comes from a
// measured fact in the result: nothing is guessed, and the same wallet always gets the same words.
import { usd } from './lib.js';
import { BASE, NEEDED, safeUntil } from './future.js';
import { fileLetter, nowStatus, quantumStatus, NOW_POINTS, Q_POINTS } from './status.js';

const fmt = (n, max = 8) => n.toLocaleString('en-US', { maximumFractionDigits: max });
// Amounts read like a person would say them: 183,083 BTC, 57.76 BTC, 0.0042 BTC.
const coinAmt = (n) => (n >= 1000 ? fmt(n, 0) : n >= 1 ? fmt(n, 2) : n.toLocaleString('en-US', { maximumSignificantDigits: 3 }));
const plural = (n, word) => `${fmt(n, 0)} ${word}${n === 1 ? '' : 's'}`;
const seedOf = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const pick = (seed, list) => list[seed % list.length];
const lcFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);

export const netName = (r) => (r.p.chain === 'eth' ? 'Ethereum' : r.p.network.name);

// What each chain is doing about quantum computers (kept in step with data/coins.json).
const PLAN = {
  sol: 'Solana plans quantum-safe protection for holders by 2027.',
  evm: 'Ethereum plans a post-quantum account upgrade for 2027.',
  xrp: 'Ripple plans quantum-safe signatures by 2028, and XRP accounts can swap keys without changing address.',
  trx: 'TRON’s founder expects a post-quantum upgrade in 2027.'
};

const SEV_RANK = { high: 3, medium: 2, low: 1, info: 0 };
const serious = (r) => r.findings.filter((f) => SEV_RANK[f.sev] > 0).sort((a, b) => SEV_RANK[b.sev] - SEV_RANK[a.sev]);
const sayOf = (f) => f.say || lcFirst(f.title);
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five'];
const say = (n) => WORDS[n] || String(n);
const fixCount = (r) => r.todo.filter((t) => t.q || t.fix).length;
const hasQFix = (r) => r.todo.some((t) => t.q);

function whatItIs(r, seed) {
  const s = r.stats || {}, net = netName(r);
  const money = s.valueUsd >= 1 ? ` (about ${usd(s.valueUsd)})` : '';
  if (fileLetter(r.q.letter) === 'N') return pick(seed, [`This ${net} address has never been used, so there’s nothing on it to protect yet.`, `Nothing has ever moved through this ${net} address: it’s a blank page.`]);
  if (s.kind === 'utxo') {
    const holds = s.coins > 0 ? `holds ${coinAmt(s.coins)} ${s.sym}${money}` : 'is empty';
    const rec = s.sym === 'DOGE' ? plural(s.received, 'transaction') : plural(s.received, 'payment');
    const hist = s.spent ? `It has ${s.sym === 'DOGE' ? 'had' : 'received'} ${rec} and has sent coins before.` : pick(seed, [`It has received ${rec} and never sent any.`, `In its whole history it has received ${rec} and never spent one.`]);
    return `This ${net} address ${holds}. ${hist}`;
  }
  if (s.kind === 'evm') {
    const who = s.ens ? `${s.ens}` : s.contract ? 'This smart-contract wallet' : 'This account';
    const value = s.valueUsd >= 1 ? `holds about ${usd(s.valueUsd)}` : 'is empty';
    const where = s.chainsActive > 1 ? ` across ${s.chainsActive} chains` : '';
    const sent = s.sent ? ` and has sent ${plural(s.sent, 'transaction')}` : ' and has never sent a transaction';
    return `${who} ${value}${where}${sent}.`;
  }
  const holds = s.coins > 0 ? `holds ${coinAmt(s.coins)} ${s.sym}${money}` : 'is empty';
  const signed = s.kind === 'sol' ? '' : s.sent ? ' It has signed transactions before.' : ' It has never signed a transaction.';
  return `This ${net} wallet ${holds}.${signed}`;
}

function today(r, seed) {
  const list = serious(r);
  if (!list.length) return pick(seed, ['We found no warning signs in its public history.', 'Nothing suspicious shows up in its public history.']);
  const top = list[0], more = list.length - 1;
  const extra = more ? `, plus ${more === 1 ? 'one smaller thing' : `${more} smaller things`}` : '';
  if (top.sev === 'high') return `One thing needs attention right now: ${sayOf(top)}${extra}.`;
  if (top.sev === 'medium') return `Nothing can take it today, but one thing is worth fixing: ${sayOf(top)}${extra}.`;
  return pick(seed, [`Nothing dangerous today, just one habit worth changing: ${sayOf(top)}.`, `No danger today. One habit is worth changing: ${sayOf(top)}.`]);
}

function keySentence(r) {
  const g = r.p.network.group, s = r.stats || {};
  if (s.known) return 'Its key has been public since Bitcoin’s very first block in 2009.';
  if (g === 'sol') return 'Like every Solana wallet, its key is public by design.';
  if (g === 'evm') return 'Like almost every active Ethereum account, its key is visible on-chain.';
  if (r.p.type === 'p2tr') return 'Taproot addresses show their key from the first payment.';
  if (g === 'xrp' || g === 'trx') return 'It has signed transactions, so its key is visible.';
  return 'Because it has sent coins before, its key is visible on the blockchain.';
}

function quantum(r, seed) {
  const q = fileLetter(r.q.letter), su = safeUntil();
  if (q === 'N') return '';
  if (q === 'U') return 'We couldn’t check whether its key is visible this time, so we can’t give it a score yet.';
  if (q === 'A') return pick(seed, ['Its key is still hidden, so not even a future quantum computer could target it.', 'Its key is still hidden: a quantum computer would have nothing to work with.']);
  if (q === 'B') return `${keySentence(r)} But the address is empty, so there’s nothing to take.`;
  if (q === 'C') return 'As a smart-contract wallet, it’s exactly as safe as its owners’ keys.';
  const plan = PLAN[r.p.network.group] ? ` ${PLAN[r.p.network.group]}` : '';
  return `${keySentence(r)} That’s harmless today, but at today’s pace quantum computers could reach keys like this around ${su.pace}.${plan}`;
}

function closing(r, seed) {
  if (r.score === null) return 'Try again in a minute for the full score.';
  const n = fixCount(r);
  if (r.best > r.score && n) return `If this is your wallet, ${n === 1 ? 'one free fix' : `${say(n)} free fixes`} would take its score from ${r.score} to ${r.best}.`;
  if (r.score >= 85) return pick(seed, ['Nothing to fix: keep doing what you’re doing.', 'There’s nothing to fix here.']);
  if (PLAN[r.p.network.group] && fileLetter(r.q.letter) === 'D') return `There’s nothing to do yet: the missing points come back when ${netName(r)} ships its upgrade.`;
  return 'There’s no quick fix for the rest of the score.';
}

/** The short written analysis shown at the top of a result. */
export function brief(r) {
  const seed = seedOf(r.p.address);
  return [whatItIs(r, seed), today(r, seed), quantum(r, seed), closing(r, seed)].filter(Boolean).join(' ');
}

/** Steps for one fix, written for a non-expert. */
function fixSteps(r) {
  const g = r.p.network.group, steps = [];
  if (hasQFix(r)) {
    if (g === 'evm') steps.push('In your wallet, add a new account (usually “Add account” or “Create account”).', 'Only receive on it, never send from it: that keeps its key hidden.', 'Keep long-term savings there, and spend from your old account.');
    else steps.push('In your wallet app, tap Receive. It shows a brand-new address.', 'Send your whole balance to that address. You pay one normal network fee.', 'From then on, use a new address for every payment. Most wallets do this for you.');
  }
  // the fresh-address steps already cover address reuse
  r.todo.filter((t) => t.fix && !t.q && !(hasQFix(r) && /new receiving address/.test(t.text))).forEach((t) => steps.push(t.text));
  return steps;
}

/**
 * Questions this wallet raises, most relevant first. Each one is tied to something found in the result, so
 * two different wallets get different questions, and the same wallet always gets the same ones.
 * { id, q, a: [paragraphs], steps?, link?, rank, next: [follow-up ids shown after the answer] }
 */
export function questions(r) {
  const q = fileLetter(r.q.letter), now = fileLetter(r.now.letter), su = safeUntil(), s = r.stats || {};
  const g = r.p.network.group, top = serious(r)[0];
  const has = (re) => r.findings.some((f) => re.test(f.title));
  const visible = q === 'D' || q === 'F';
  const qfix = hasQFix(r);
  const pool = [];
  const add = (cond, item) => { if (cond) pool.push(item); };

  // --- the core questions ---
  const safeNow = now === 'A' || now === 'B'
    ? ['Yes. Nothing we can see in its public history puts it at risk today.', `Quantum computers can’t break wallet keys yet: the best machines run about ${BASE.qubits} error-corrected qubits, and it takes roughly ${NEEDED.toLocaleString('en-US')}.`]
    : now === 'C'
      ? [`Nothing can take it today, but one thing is worth fixing: ${sayOf(top)}.`, r.todo.find((t) => t.fix)?.text || ''].filter(Boolean)
      : [`Not fully: ${sayOf(top)}.`, `Do this first: ${lcFirst((r.todo.slice().sort((a, b) => (b.p || 1) - (a.p || 1))[0] || {}).text || 'stop using this address until you understand the warning.')}`];
  add(q !== 'N', { id: 'now', rank: 100, q: 'Is the money safe right now?', a: safeNow, next: ['how', 'qubit'] });

  const steps = fixSteps(r);
  add(steps.length > 0, { id: 'how', rank: 95, q: 'How do I fix it?', a: [qfix ? 'It takes about five minutes, and it’s free apart from a normal network fee:' : 'Here’s what to do:'], steps, next: ['cost', 'after'] });

  if (visible) {
    const a = ['Today, nothing changes.', `If quantum computers keep doubling every two years, keys like this could be within reach around ${su.pace} (${su.fast} if progress is fast, ${su.slow} if it’s slow).`];
    if (PLAN[g]) a.push(`${PLAN[g]} When that ships, switching should take one step, and there’s time before ${su.fast}.`);
    else if (s.coins > 0) a.push(`Coins behind a visible key, like these ${coinAmt(s.coins)} ${s.sym}, would be among the first targets. Moving them once before then removes the risk.`);
    pool.push({ id: 'nothing', rank: 90, q: 'What if I do nothing?', a, link: { href: 'future.html', text: 'Watch it in the time machine' }, next: ['sure', 'how'] });
  }

  if (r.score !== null) {
    const a = [
      `Today’s safety gives ${NOW_POINTS[now]} of 60 points (${nowStatus(r.now.letter).word.toLowerCase()}).`,
      `Quantum safety gives ${Q_POINTS[q]} of 40 points (${quantumStatus(r.q.letter).word.toLowerCase()}).`
    ];
    if (now === 'D' || now === 'F') a.push('A serious warning today caps the score below 50, whatever the quantum side says.');
    if (r.best > r.score) a.push(`The free fixes would bring it to ${r.best}.`);
    pool.push({ id: 'why', rank: 70, q: `Why ${r.score}?`, a, link: { href: 'methodology.html#wallet-score', text: 'How the score works' }, next: ['how'] });
  }

  // --- questions raised by what we found today ---
  add(has(/poisoning|zero-value/i), { id: 'poison', rank: 101, q: 'How do I avoid the fake address?', a: ['The fake looks like an address you’ve really used, with the same first and last characters. It sits in your history, hoping you copy it next time.', 'Never copy an address from your history. Use your wallet’s address book, or the address the person sends you, and check every character, not just the ends.'], next: ['now'] });
  add(has(/controls this account/i), { id: 'hijack', rank: 101, q: 'Someone else controls this account?', a: ['Another address can move this account’s funds on its own. Scammers set TRON wallets up like this and hand them out, often as a “free wallet with money in it”.', 'If you didn’t set this up, don’t deposit anything, and move whatever you can to a wallet you created yourself, with a new seed phrase.'], next: [] });
  add(has(/unknown contract/i), { id: 'delegation', rank: 101, q: 'What is the unknown contract?', a: ['This account runs code from another contract (an EIP-7702 delegation). Wallets use this for smart features, but wallet drainers use it too, and this contract has no published source.', 'If you didn’t turn this on in your wallet, treat the account as compromised: move your funds to a new wallet with a new seed phrase.'], next: [] });
  add(has(/scam token/i), { id: 'tokens', rank: 88, q: 'What do I do with the scam tokens?', a: ['Nothing. Don’t visit the site they advertise, don’t try to sell or swap them, and don’t approve anything they ask for.', 'They can’t move your money on their own: the danger is only in clicking. Most wallets let you hide them.'], next: ['now'] });
  add(has(/dust/i), { id: 'dust', rank: 85, q: 'What is dust? Is it dangerous?', a: ['Dust is a tiny amount someone sends you on purpose. It can’t take anything from you.', 'The trick comes later: if your wallet spends the dust together with your real coins, it links your addresses and the sender learns more about you. Freeze it with your wallet’s coin control, or just never spend it.'], next: ['how'] });
  add(has(/reused/i), { id: 'reuse', rank: 80, q: 'Why is reusing an address bad?', a: ['Two reasons. Anyone can see every payment to one address and add them up, so your history is public in one place.', 'And once you’ve spent from it, its key is visible, so every later deposit sits behind a visible key. A new address for every payment fixes both, and most wallets do it for you.'], next: ['how'] });
  add(has(/phone or browser wallet/i), { id: 'hardware-get', rank: 78, q: 'Should I get a hardware wallet?', a: ['For long-term savings, yes. A hardware wallet keeps the key off your phone and computer, which stops most malware and phishing.', 'Keep spending money in your app, and move savings to the hardware wallet, sending to a fresh address.'], next: ['hardware'] });

  // --- questions raised by the network and the key ---
  add(s.known, { id: 'satoshi', rank: 92, q: 'Could someone steal Satoshi’s coins?', a: [`Not today. Its key has been public since 2009, so it would be among the first targets once quantum computers are big enough: around ${su.pace} at today’s pace.`, 'Millions of other bitcoins sit on visible keys too (estimates range from about 6 to 7 million), which is why Bitcoin developers are debating how to protect them.'], link: { href: 'coin/bitcoin.html', text: 'What Bitcoin is doing about it' }, next: ['when', 'sure'] });
  add(g === 'sol' && visible, { id: 'sol', rank: 85, q: 'Is my SOL safe until the fix?', a: [`Yes. No quantum computer can reach Solana keys today, and at today’s pace it would take until about ${su.pace} (${su.fast} at the fastest).`, 'Solana plans protection for holders by 2027, well before that. When it ships, turn it on for wallets that hold real value.'], link: { href: 'coin/solana.html', text: 'Solana’s plan' }, next: ['nothing', 'qubit'] });
  add(g === 'evm' && qfix, { id: 'eth-wait', rank: 82, q: 'Should I move now or wait for the upgrade?', a: ['There’s no rush. Moving savings to a fresh, receive-only account hides the key today, for a little gas.', `Or wait for Ethereum’s post-quantum account upgrade (planned for 2027), which should let you switch in one step. Either way there’s time: even at the fastest pace we show, keys like this stay out of reach until about ${su.fast}.`], next: ['how'] });
  add(r.p.type === 'p2tr' && visible, { id: 'taproot', rank: 80, q: 'Why does a bc1p address show my key?', a: ['Taproot (bc1p) addresses are built from the public key itself, so the key is visible from the first payment.', 'That’s fine today, but for long-term savings a never-used bc1q address keeps the key hidden until you spend.'], next: ['how'] });
  add(r.hold === 'exchange', { id: 'exchange', rank: 80, q: 'Is my exchange quantum-safe?', a: ['That’s up to the exchange: it holds the keys, not you. Exchanges will have to move their own coins when quantum-safe upgrades arrive.', 'For long-term savings, you can ask them about their plans, or withdraw to your own wallet on a fresh address.'], next: [] });
  add(q === 'N', { id: 'never', rank: 80, q: 'Is a never-used address safe?', a: ['Yes. With nothing on it and nothing sent, there’s nothing to see or take.', 'Once you receive coins, it stays quantum-safe as long as you don’t spend from it and then keep coins on it.'], next: ['qubit'] });
  add(visible, { id: 'hardware', rank: r.hold === 'hardware' ? 75 : 25, q: r.hold === 'hardware' ? 'Doesn’t my hardware wallet protect me?' : 'Does a hardware wallet protect me?', a: ['From today’s risks, yes: it keeps your private key off your phone and computer, away from malware.', 'From quantum computers, no: the public key is on the blockchain either way. What protects you there is a fresh address that has never sent coins.'], next: ['how'] });

  // --- for people new to all this ---
  pool.push({ id: 'when', rank: 40, q: 'When could quantum computers break wallets?', a: [
    `Today’s best machines run about ${BASE.qubits} error-corrected qubits. Breaking a wallet key takes roughly ${NEEDED.toLocaleString('en-US')}.`,
    `If that number keeps doubling every two years, the gap closes around ${su.pace}. Faster progress means ${su.fast}, slower means ${su.slow}. These are what-ifs, not predictions.`
  ], link: { href: 'future.html', text: 'Try the time machine' }, next: ['qubit', 'sure'] });
  pool.push({ id: 'qubit', rank: 30, q: 'What’s a qubit?', a: ['A qubit is the quantum version of a computer bit. A normal bit is a 0 or a 1; a qubit can hold a mix of both, and many qubits together can explore a huge number of possibilities at once.', 'That’s what could one day crack the math behind wallet keys. Today’s machines are small and make many errors, so they combine many raw qubits into one reliable “error-corrected” qubit. That’s the number we count.'], next: ['when'] });
  pool.push({ id: 'sure', rank: 20, q: 'Is this really going to happen?', a: ['Nobody knows for sure, and nobody can give a date.', 'What is certain: governments, banks and web browsers are already switching to quantum-safe locks, just in case. That’s why we show three paces, not one prediction, and why a free fix today is worth it.'], next: ['qubit'] });
  add(qfix, { id: 'cost', rank: 12, q: 'Does the fix cost anything?', a: [g === 'evm' ? 'Only gas for each transfer: tokens move one at a time. Your wallet shows the cost before you confirm.' : 'Only the normal network fee for one transaction. Your wallet shows it before you confirm.', 'We don’t charge anything, and nobody needs your seed phrase or a connection to your wallet. If someone asks for either, it’s a scam.'], next: ['after'] });
  add(qfix, { id: 'after', rank: 10, q: 'What happens after the fix?', a: ['Your coins sit behind a hidden key again. The key only shows when you spend, so spend everything at once to a fresh address, and let your wallet use a new address for every payment.', r.best === null ? 'Check the new address here any time to see its score.' : `Check the new address here any time: its score should stay at ${r.best}.`], next: [] });

  return pool.sort((a, b) => b.rank - a.rank);
}

/** Live progress lines while the scan runs, and their result once it's done. */
export function steps(p) {
  const net = p.chain === 'eth' ? 'Ethereum' : p.network.name;
  const g = p.network.group;
  if (g === 'evm') return ['Reading 7 EVM chains', 'Looking for look-alike scam addresses', 'Checking tokens for scams', 'Checking if the key is visible', 'Working out the score'];
  if (g === 'utxo') return [`Reading the ${net} blockchain`, 'Counting payments in and out', 'Looking for tracking dust', 'Checking if the key is visible', 'Working out the score'];
  if (g === 'trx') return ['Reading the TRON account', 'Checking who can move the funds', 'Checking if the key is visible', 'Working out the score'];
  return [`Reading the ${net} account`, 'Checking the account settings', 'Checking if the key is visible', 'Working out the score'];
}

export function stepNotes(r) {
  const s = r.stats || {}, q = fileLetter(r.q.letter), list = serious(r);
  const key = q === 'A' || q === 'N' ? 'hidden' : q === 'U' ? 'couldn’t check' : q === 'C' ? 'depends on the owners' : s.known ? 'visible since 2009' : 'visible';
  const first = s.kind === 'evm' ? (s.valueUsd >= 1 ? `about ${usd(s.valueUsd)}` : 'empty')
    : s.coins > 0 ? `${coinAmt(s.coins)} ${s.sym}` : q === 'N' ? 'never used' : 'empty';
  const found = (re) => { const f = r.findings.find((x) => re.test(x.title)); return f ? 'found' : 'none found'; };
  const score = r.score === null ? '?' : `${r.score}/100`;
  const g = r.p.network.group;
  if (g === 'evm') return [first, found(/poison|zero-value/i), found(/scam token/i), key, score];
  if (g === 'utxo') return [first, s.received ? `${fmt(s.received, 0)} in, ${s.spent ? 'some out' : 'none out'}` : 'none', found(/dust/i), key, score];
  if (g === 'trx') return [first, found(/controls this account/i) === 'found' ? 'another address can' : 'only the owner', key, score];
  return [first, list.length ? `${list.length} to check` : 'looks normal', key, score];
}
