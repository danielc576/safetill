// "Fix it with me": a guided, read-only fix. The person moves their coins in their own wallet app; we never
// connect to a wallet or ask for a signature. Then they paste the new address and we check the fix worked.
// The new address follows the same rules as the first one: browser → public APIs only, never stored.
import { el, clear, track, reducedMotion } from './lib.js';
import { parseAddress } from './address.js';
import { fileLetter } from './status.js';
import { shareCard, shareActions } from './share.js';

const fmt = (n) => (n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : n >= 1 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : n.toLocaleString('en-US', { maximumSignificantDigits: 3 }));
const WAIT = { btc: '10 to 60 minutes', ltc: 'a few minutes', doge: 'about a minute' };
const an = (w) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`);
const PLACES = [['app', 'Phone or computer app'], ['hardware', 'Hardware wallet'], ['exchange', 'Exchange']];

/** True when a free fix exists that hides the key (Bitcoin, Litecoin, Dogecoin, and EVM savings accounts). */
export const canFix = (r) => r.todo.some((t) => t.q) && r.score !== null;

function steps(r, place) {
  const g = r.p.network.group, hw = place === 'hardware';
  const net = r.p.chain === 'eth' ? 'Ethereum' : r.p.network.name;
  if (g === 'evm') return [
    `In your wallet, add a new account (usually “Add account” or “Create account”). It gets its own address.${hw ? ' On a hardware wallet, add it to the same device.' : ''}`,
    'Copy the new address. Check that its first and last 4 characters match what your wallet shows.',
    `From your current account, send your long-term savings to the new one. Tokens move one at a time, and each send costs a little gas.${hw ? ' Approve each send on the device.' : ''}`,
    'Don’t send anything from the new account: receiving only keeps its key hidden. Spend from your old account.'
  ];
  return [
    `Open your ${net} wallet and tap Receive. It shows a brand-new address.${hw ? ' Check that the device shows the same address.' : ''}${r.p.chain === 'btc' ? ' Avoid addresses that start with bc1p: they show their key from the start.' : ''}`,
    'Copy the new address. Check that its first and last 4 characters match.',
    `Tap Send, paste the new address and choose Max, so everything moves. You pay one normal network fee.${hw ? ' Approve it on the device.' : ''}`,
    `Wait for the transfer to confirm. It usually takes ${WAIT[r.p.chain] || 'a few minutes'}.`
  ];
}

/**
 * The fix panel. deps: { analyze(p, hold) → scored result, ring(score, tone) → element with .play() }.
 * Only shown when canFix(r).
 */
export function fixPanel(r, deps) {
  const net = r.p.chain === 'eth' ? 'Ethereum' : r.p.network.name;
  const g = r.p.network.group;
  let place = r.hold === 'hardware' ? 'hardware' : r.hold === 'exchange' ? 'exchange' : 'app';
  const body = el('div', { class: 'fix-body' });
  const out = el('div', { class: 'fix-out', 'aria-live': 'polite' });
  const input = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Paste your new address', 'aria-label': 'Your new address' });
  const btn = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Check my fix' });
  const form = el('form', { class: 'fix-verify', novalidate: true, onsubmit: (e) => { e.preventDefault(); verify(); } },
    el('p', { class: 'fix-k', text: 'Done? Check that it worked' }), el('div', { class: 'scan-row' }, input, btn));

  function draw() {
    const placeRow = el('div', { class: 'seg fix-place', role: 'group', 'aria-label': 'Where are these coins?' },
      PLACES.map(([id, label]) => el('button', { type: 'button', 'aria-pressed': String(place === id), text: label, onclick: () => { place = id; draw(); } })));
    if (place === 'exchange') {
      clear(body).append(placeRow, el('p', { class: 'fix-note', text: 'On an exchange, the exchange holds the keys, so there’s nothing for you to move here. Withdrawing long-term savings to your own wallet, on a fresh address, puts the key in your hands.' }));
      return;
    }
    const list = steps(r, place);
    const count = el('span', { class: 'fix-count', text: `0 of ${list.length} done` });
    const boxes = list.map((t, i) => el('li', {}, el('label', {},
      el('input', { type: 'checkbox', onchange: () => {
        const n = boxes.filter((b) => b.querySelector('input').checked).length;
        count.textContent = `${n} of ${list.length} done`;
        if (n === list.length) input.focus();
      } }), el('span', {}, el('b', { text: `${i + 1}. ` }), t))));
    clear(body).append(placeRow, el('ol', { class: 'fix-steps' }, boxes), count, form, out);
  }

  async function verify() {
    const raw = input.value.trim();
    if (!raw) return;
    const p = await parseAddress(raw);
    if (p.error) { clear(out).appendChild(el('p', { class: p.danger ? 'scan-error danger' : 'scan-error', role: 'alert', text: p.error })); if (p.danger) input.value = ''; return; }
    if (p.network.group !== g || (g !== 'evm' && p.chain !== r.p.chain)) { clear(out).appendChild(el('p', { class: 'scan-error', role: 'alert', text: `That’s ${an(p.chain === 'eth' ? 'Ethereum' : p.network.name)} address. Your coins are on ${net}: paste the new ${net} address.` })); return; }
    if (p.display.toLowerCase() === r.p.display.toLowerCase()) { clear(out).appendChild(el('p', { class: 'scan-error', role: 'alert', text: 'That’s the same address. Paste the new one your wallet created.' })); return; }
    btn.disabled = true;
    clear(out).appendChild(el('p', { class: 'scanning', role: 'status', text: 'Checking your new address…' }));
    try {
      const [fresh, old] = await Promise.all([deps.analyze(p, r.hold), g === 'evm' ? null : deps.analyze(r.p, r.hold).catch(() => null)]);
      show(fresh, old);
    } catch {
      clear(out).appendChild(el('p', { class: 'scan-error', role: 'alert', text: 'Couldn’t reach the blockchain service. Try again in a minute.' }));
    } finally { btn.disabled = false; }
  }

  function show(fresh, old) {
    const q = fileLetter(fresh.q.letter), s = fresh.stats || {};
    const arrived = g === 'evm' ? (fresh.chains || []).some((c) => c.bal > 0) : s.coins > 0;
    const hidden = q === 'A' || (q === 'N' && !arrived);
    const rows = [];
    rows.push(hidden
      ? ['ok', 'New address: key hidden']
      : ['bad', g === 'evm' ? 'This account has already sent transactions, so its key is visible. Create a brand-new account.' : r.p.chain === 'btc' && p2tr(fresh) ? 'This is a bc1p (Taproot) address: its key is visible from the start. Use a bc1q address instead.' : 'This address has already sent coins, so its key is visible. Use a brand-new one.']);
    rows.push(arrived
      ? ['ok', g === 'evm' ? 'Funds arrived' : `Coins arrived: ${fmt(s.coins)} ${s.sym}`]
      : ['wait', `Nothing has arrived yet. Transfers usually take ${WAIT[r.p.chain] || 'under a minute'}.`]);
    if (old) {
      const left = old.stats?.coins || 0, leftUsd = old.stats?.valueUsd || 0;
      rows.push(left === 0 ? ['ok', 'Old address: empty'] : leftUsd < 5 ? ['ok', 'Old address: only a few cents left, not worth the fee'] : ['wait', `${fmt(left)} ${old.stats.sym} is still on the old address. Send it too.`]);
    }
    const done = rows.every(([k]) => k === 'ok');
    const list = el('ul', { class: 'fix-checks' }, rows.map(([k, t]) => el('li', { class: `fc-${k}` }, el('span', { class: 'fc-icon', 'aria-hidden': 'true', text: k === 'ok' ? '✓' : k === 'wait' ? '…' : '!' }), t)));
    track('fix_verify', { chain: r.p.chain, done, from: r.score, to: fresh.score ?? -1 });
    if (!done) {
      clear(out).append(list, el('button', { type: 'button', class: 'btn btn-ghost', onclick: verify, text: 'Check again' }));
      return;
    }
    const ring = deps.ring(fresh.score, fresh.band.tone);
    const brand = window.SITE_CONFIG?.social?.x ? '@' + window.SITE_CONFIG.social.x.replace(/^@/, '') : 'SafeTill';
    const share = shareActions({
      kind: 'fix',
      path: `r/${fileLetter(fresh.now.letter)}${fileLetter(fresh.q.letter)}.html`,
      text: `I just made my ${net} wallet quantum-safe: safety score ${r.score} → ${fresh.score}/100. Free 10-second check on ${brand}, no wallet connect:`,
      note: 'Shows the network and the two scores. Never an address or balance.',
      makeBlob: () => shareCard({ kind: 'fix', chain: net, color: r.p.network.color, from: r.score, to: fresh.score, band: fresh.band })
    });
    clear(out).append(list, el('div', { class: 'fix-win' },
      ring,
      el('div', {}, el('p', { class: 'fix-win-big', text: 'Quantum-safe now' }),
        el('p', { class: 'fix-win-score' }, el('s', { text: String(r.score) }), ' → ', el('b', { text: String(fresh.score) }), ' safety score'),
        el('p', { class: 'small muted', text: g === 'evm' ? 'Keep the new account receive-only, and it stays this way.' : 'From now on, use a new receiving address for every payment, and it stays this way.' }))),
    share);
    ring.play();
    if (!reducedMotion()) out.querySelector('.fix-win').classList.add('pop');
  }
  const p2tr = (x) => x.p.type === 'p2tr';

  draw();
  const panel = el('details', { class: 'fix', ontoggle: (e) => { if (e.currentTarget.open) track('fix_start', { chain: r.p.chain }); } },
    el('summary', {}, el('span', { class: 'fix-title', text: '🛠 Fix it with me' }), el('small', { text: g === 'evm' ? 'About 10 minutes, a little gas' : 'About 10 minutes, one network fee' })),
    el('p', { class: 'fix-safe' }, el('span', { 'aria-hidden': 'true', text: '🛡️ ' }), el('b', { text: 'You do it in your own wallet app. ' }), 'We never ask you to connect your wallet or sign anything. Anyone who offers to “migrate your coins to quantum-safe” for you is a scammer.'),
    body);
  return panel;
}
