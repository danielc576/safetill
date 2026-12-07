// Wallet scan: the visitor's browser reads public chain data directly and grades the address twice.
//   Today's hack safety = risk signals a holder can act on now
//   Quantum safety      = is the address's public key visible on-chain (what a future quantum computer needs)
import { el, clear, getJson, usd, track, reducedMotion } from './lib.js';
import { parseAddress, TYPE_LABELS } from './address.js';
import { shareCard, shareActions } from './share.js';
import { nowStatus, quantumStatus, fileLetter, walletScore, scoreBand, NOW_POINTS, Q_POINTS, LIGHT_HEX } from './status.js';
import { brief, questions, steps as scanSteps, stepNotes } from './analyst.js';
import { fixPanel, canFix } from './fix.js';
import { safeUntil } from './future.js';

const ESPLORA = { btc: 'https://mempool.space/api', ltc: 'https://litecoinspace.org/api' };
const BLOCKCYPHER = 'https://api.blockcypher.com/v1/doge/main';
const BLOCKSCOUT = 'https://eth.blockscout.com/api/v2';
const SOL_RPC = 'https://solana-rpc.publicnode.com';
const XRPL = 'https://xrplcluster.com';
const TRONGRID = 'https://api.trongrid.io';
const EVM_CHAINS = [
  { id: 'eth', name: 'Ethereum', rpc: 'https://ethereum-rpc.publicnode.com', sym: 'ETH', cg: 'ethereum' },
  { id: 'base', name: 'Base', rpc: 'https://base-rpc.publicnode.com', sym: 'ETH', cg: 'ethereum' },
  { id: 'arb', name: 'Arbitrum', rpc: 'https://arbitrum-one-rpc.publicnode.com', sym: 'ETH', cg: 'ethereum' },
  { id: 'op', name: 'Optimism', rpc: 'https://optimism-rpc.publicnode.com', sym: 'ETH', cg: 'ethereum' },
  { id: 'pol', name: 'Polygon', rpc: 'https://polygon-bor-rpc.publicnode.com', sym: 'POL', cg: 'polygon-ecosystem-token' },
  { id: 'bsc', name: 'BNB Chain', rpc: 'https://bsc-rpc.publicnode.com', sym: 'BNB', cg: 'binancecoin' },
  { id: 'avax', name: 'Avalanche', rpc: 'https://avalanche-c-chain-rpc.publicnode.com', sym: 'AVAX', cg: 'avalanche-2' }
];
const CG_IDS = { btc: 'bitcoin', ltc: 'litecoin', doge: 'dogecoin', sol: 'solana', xrp: 'ripple', trx: 'tron' };
// Public keys known from pay-to-public-key outputs that the address index can't see (genesis block coinbase key).
const KNOWN_EXPOSED = { '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa': 'Its public key is printed in Bitcoin’s very first block, so it has been public since 2009.' };

let pricesP;
function prices() {
  pricesP ||= getJson('https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&ids=' + [...new Set([...Object.values(CG_IDS), ...EVM_CHAINS.map((c) => c.cg)])].join(','), { timeout: 8000 })
    .then((j) => Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v.usd || 0])))
    .catch(() => { pricesP = null; return {}; });
  return pricesP;
}

const Q = {
  A: { letter: 'A', tone: 'a', label: 'Key hidden: safe for now' },
  B: { letter: 'B', tone: 'b', label: 'Key public, wallet empty' },
  C: { letter: 'C', tone: 'c', label: 'Depends on owner keys' },
  D: { letter: 'D', tone: 'd', label: 'Key public' },
  F: { letter: 'F', tone: 'f', label: 'Key public, funds on it' },
  N: { letter: '–', tone: 'n', label: 'Empty, never used' },
  U: { letter: '?', tone: 'n', label: 'Couldn’t check, try again' }
};

function nowGrade(findings) {
  const n = { high: 0, medium: 0, low: 0 };
  findings.forEach((f) => { if (n[f.sev] !== undefined) n[f.sev]++; });
  if (n.high >= 2 || (n.high && n.medium) || findings.some((f) => f.critical)) return { letter: 'F', tone: 'f', label: 'Act now' };
  if (n.high) return { letter: 'D', tone: 'd', label: 'Serious warning' };
  if (n.medium) return { letter: 'C', tone: 'c', label: 'Worth fixing' };
  if (n.low) return { letter: 'B', tone: 'b', label: 'Minor issues' };
  return { letter: 'A', tone: 'a', label: 'No warnings found' };
}

const fmt = (n, max = 8) => n.toLocaleString('en-US', { maximumFractionDigits: max });
const times = (n) => `${fmt(n, 0)} time${n === 1 ? '' : 's'}`;

function holdFindings(hold, valueUsd, findings, todo) {
  if (hold === 'hot' && valueUsd >= 10000) {
    findings.push({ sev: 'medium', fixable: true, say: `${usd(valueUsd)} sits in a phone or browser wallet, the kind malware targets`, title: `${usd(valueUsd)} in a phone or browser wallet`, text: 'Hot wallets are the most common target for malware and phishing. Large, long-term amounts are safer on a hardware wallet.' });
    todo.push({ text: 'Move long-term savings to a hardware wallet, sending to a fresh address.', affiliate: 'hardwareWallet', p: 2, fix: true });
  } else if (hold === 'hot' && valueUsd >= 1000) {
    findings.push({ sev: 'low', say: `${usd(valueUsd)} sits in a phone or browser wallet, fine for spending money`, title: `${usd(valueUsd)} in a phone or browser wallet`, text: 'Fine for spending money. Consider a hardware wallet if this grows.' });
  } else if (hold === 'exchange') {
    findings.push({ sev: 'info', title: 'Exchange account', text: 'The exchange controls these keys, so its own security matters more than this address. Exchange deposit addresses are often shared or rotated.' });
  }
}

// ---------- Bitcoin, Litecoin (Esplora API) and Dogecoin (BlockCypher) ----------
async function scanUtxo(p, hold) {
  const sym = p.network.symbol;
  let fundedCount, spentCount, sats, pendingTx = 0, utxoUrl = null;
  if (p.chain === 'doge') {
    const j = await getJson(`${BLOCKCYPHER}/addrs/${p.address}/balance`);
    sats = j.final_balance; spentCount = j.total_sent > 0 ? 1 : 0; fundedCount = j.final_n_tx; pendingTx = j.unconfirmed_n_tx;
  } else {
    const info = await getJson(`${ESPLORA[p.chain]}/address/${p.address}`);
    const cs = info.chain_stats, ms = info.mempool_stats;
    fundedCount = cs.funded_txo_count + ms.funded_txo_count;
    spentCount = cs.spent_txo_count + ms.spent_txo_count;
    sats = cs.funded_txo_sum + ms.funded_txo_sum - cs.spent_txo_sum - ms.spent_txo_sum;
    pendingTx = ms.tx_count;
    if (fundedCount - spentCount > 1 && fundedCount - spentCount <= 500) utxoUrl = `${ESPLORA[p.chain]}/address/${p.address}/utxo`;
  }
  const coins = sats / 1e8;
  const price = (await prices())[CG_IDS[p.chain]] || 0;
  const valueUsd = coins * price;
  const findings = [], todo = [];
  const facts = [
    ['Network', p.network.name],
    ['Type', TYPE_LABELS[p.type]],
    ['Balance', `${fmt(coins)} ${sym}${price ? ` (${usd(valueUsd)})` : ''}`],
    p.chain === 'doge' ? ['Transactions', fmt(fundedCount, 0)] : ['Received', times(fundedCount)],
    ['Spent from', spentCount ? (p.chain === 'doge' ? 'Yes' : times(spentCount)) : 'Never']
  ];

  let q, qText;
  const known = KNOWN_EXPOSED[p.display];
  if (!fundedCount) { q = Q.N; qText = 'This address has never received anything.'; }
  else if (known) {
    q = sats > 0 ? Q.F : Q.B; qText = known;
    if (sats > 0) todo.push({ text: 'Send the coins to a brand-new address from your wallet (one transaction fee). Then don’t reuse this one.', p: 2, q: true });
  }
  else if (p.type === 'p2tr') {
    q = sats > 0 ? Q.D : Q.B;
    qText = 'Taproot addresses put the public key directly in every payment, so it is visible from the start.';
    if (sats > 0) todo.push({ text: 'For long-term storage, a never-used native SegWit address (bc1q…) keeps the key hidden until you spend.', q: true });
  } else if (spentCount > 0) {
    if (sats > 0) {
      q = Q.F;
      qText = `This address has sent coins before, so its public key is on the blockchain, and ${fmt(coins)} ${sym} still sits behind it. That is exactly what a future quantum computer would target.`;
      todo.push({ text: 'Send the remaining coins to a brand-new address from your wallet (one transaction fee). Then don’t reuse this one.', p: 2, q: true });
    } else { q = Q.B; qText = 'The public key is on the blockchain, but the address is empty. Just don’t send coins to it again.'; }
  } else {
    q = Q.A;
    qText = 'This address has never sent coins, so its public key is still hidden behind a hash. Quantum computers need the public key, so it’s protected for now. When you spend, send everything at once to a fresh address.';
  }

  if (fundedCount > (p.chain === 'doge' ? 2 : 1)) {
    findings.push({ sev: 'low', fixable: true, say: `it has been reused ${times(fundedCount)}, which links all those payments together`, title: `Address reused ${times(fundedCount)}`, text: 'Reusing an address lets anyone link your payments together, and after one spend every later deposit sits behind a public key.' });
    todo.push({ text: 'Let your wallet create a new receiving address for every payment.', fix: true });
  }
  if (utxoUrl) {
    const utxos = await getJson(utxoUrl, { timeout: 10000 }).catch(() => null);
    const limit = p.chain === 'ltc' ? 10000 : 1000;
    if (Array.isArray(utxos)) {
      const dust = utxos.filter((u) => u.value <= limit);
      if (dust.length && dust.length < utxos.length) {
        findings.push({ sev: 'medium', fixable: true, say: `someone sent it ${dust.length === 1 ? 'a tiny “dust” deposit' : `${dust.length} tiny “dust” deposits`} to track it`, title: `${dust.length} tiny "dust" deposit${dust.length === 1 ? '' : 's'}`, text: 'Tiny unsolicited deposits are used to track wallets: if you spend them together with your other coins, they link your addresses.' });
        todo.push({ text: 'Use your wallet’s coin control to freeze the dust, and never spend it together with your real coins.', p: 2, fix: true });
      }
    }
  }
  if (pendingTx > 0) findings.push({ sev: 'info', title: 'Unconfirmed transaction pending', text: 'A transaction involving this address is waiting to be confirmed.' });
  holdFindings(hold, valueUsd, findings, todo);
  const stats = { kind: 'utxo', coins, sym, valueUsd, received: fundedCount, spent: spentCount, known: !!known };
  return { p, q, qText, now: nowGrade(findings), findings, todo, facts, stats };
}

// ---------- Ethereum + EVM chains ----------
const SUSPICIOUS_NAME = /(https?:|www\.|\.(com|io|xyz|net|org|app|site|top|gift|claim)\b|claim|reward|visit|voucher|airdrop|bonus)/i;
const lookalike = (a, b) => a !== b && a.slice(2, 6) === b.slice(2, 6) && a.slice(-4) === b.slice(-4);
async function rpc(url, method, params) {
  const r = await getJson(url, { method: 'POST', body: { jsonrpc: '2.0', id: 1, method, params }, timeout: 10000 });
  if (r.error) throw new Error(r.error.message);
  return r.result;
}

async function scanEvm(p, hold) {
  const a = p.address;
  const chainP = Promise.all(EVM_CHAINS.map(async (c) => {
    try {
      const [n, b, code] = await Promise.all([rpc(c.rpc, 'eth_getTransactionCount', [a, 'latest']), rpc(c.rpc, 'eth_getBalance', [a, 'latest']), rpc(c.rpc, 'eth_getCode', [a, 'latest'])]);
      const wei = BigInt(b || '0x0');
      return { ...c, nonce: parseInt(n, 16) || 0, bal: Number(wei / 10n ** 12n) / 1e6, contract: !!code && code !== '0x' && !code.startsWith('0xef0100'), delegated: !!code && code.startsWith('0xef0100') };
    } catch { return { ...c, failed: true }; }
  }));
  const [chains, info, transfers, txs, tokens, px] = await Promise.all([
    chainP,
    getJson(`${BLOCKSCOUT}/addresses/${a}`, { timeout: 12000 }).catch(() => ({})),
    getJson(`${BLOCKSCOUT}/addresses/${a}/token-transfers`, { timeout: 12000 }).catch(() => null),
    getJson(`${BLOCKSCOUT}/addresses/${a}/transactions?filter=from`, { timeout: 12000 }).catch(() => null),
    getJson(`${BLOCKSCOUT}/addresses/${a}/tokens?type=ERC-20`, { timeout: 8000 }).catch(() => null),
    prices()
  ]);
  const ok = chains.filter((c) => !c.failed);
  if (!ok.length) throw Object.assign(new Error('all rpc failed'), { status: 0 });
  ok.forEach((c) => { c.usd = c.bal * (px[c.cg] || 0); });
  const totalUsd = ok.reduce((s, c) => s + c.usd, 0);
  const sent = ok.reduce((s, c) => s + c.nonce, 0);
  const sentOn = ok.filter((c) => c.nonce > 0).map((c) => c.name);
  const active = ok.filter((c) => c.nonce > 0 || c.bal > 0);
  const isContract = ok.some((c) => c.contract);
  const has7702 = ok.some((c) => c.delegated);
  const hasFunds = ok.some((c) => c.bal > 0);
  const findings = [], todo = [];
  const facts = [
    ['Network', 'Ethereum + 6 EVM chains'],
    ['Type', isContract ? 'Smart-contract wallet' : has7702 ? 'Account with smart-account delegation' : 'Regular account'],
    ['Total value', Object.keys(px).length ? usd(totalUsd) : 'Prices unavailable'],
    ['Transactions sent', fmt(sent, 0)],
    info.ens_domain_name ? ['ENS name', info.ens_domain_name] : null
  ].filter(Boolean);

  let q, qText;
  if (isContract) { q = Q.C; qText = 'A smart-contract wallet (like Safe) has no key of its own. Its safety depends on its owners’ keys, which are usually public once they sign. Contract wallets can switch to quantum-safe checks as chains add them.'; }
  else if (sent > 0) {
    q = hasFunds ? Q.D : Q.B;
    qText = `This account has sent ${fmt(sent, 0)} transaction${sent === 1 ? '' : 's'} (on ${sentOn.join(', ')}), so its public key is on-chain for good, like almost every active Ethereum account. The same key protects this address on every EVM chain. The real fix is Ethereum’s post-quantum account upgrade, targeted for 2027.`;
    if (hasFunds) todo.push({ text: 'For long-term savings, a fresh address that has only ever received keeps its key hidden. Move when your wallet supports post-quantum accounts.', q: true });
  } else if (hasFunds || info.has_token_transfers) { q = Q.A; qText = 'This account has never sent a transaction on any of the 7 chains we checked, so its public key is still hidden. (Wallet logins and off-chain signatures can also reveal it.)'; }
  else { q = Q.N; qText = 'No balance and no activity on the 7 chains we checked.'; }

  if (info.is_scam) findings.push({ sev: 'high', say: 'Blockscout flags this address as a scam', title: 'This address is flagged as a scam', text: 'Blockscout has flagged this address. Don’t send funds to it.' });
  if (has7702) {
    const impl = info.implementations?.[0];
    if (impl?.name) findings.push({ sev: 'info', title: `Smart-account delegation: ${impl.name}`, text: 'This account runs smart-account code (EIP-7702). That’s normal if your wallet set it up.' });
    else {
      findings.push({ sev: 'high', fixable: true, say: 'it runs code from an unknown contract, a trick wallet drainers use', title: 'Delegated to an unknown contract', text: 'This account runs code from a contract with no published source (EIP-7702). Wallet drainers use this trick. If you didn’t set this up in your wallet, treat the account as compromised.' });
      todo.push({ text: 'If you didn’t approve the delegation, move your funds to a new wallet with a new seed phrase now.', p: 3, fix: true });
    }
  }

  if (transfers?.items && txs?.items) {
    const myTx = new Set(txs.items.map((t) => t.hash?.toLowerCase()));
    const known = new Set(txs.items.map((t) => t.to?.hash?.toLowerCase()).filter(Boolean));
    transfers.items.forEach((t) => { if (t.from?.hash?.toLowerCase() === a && myTx.has(t.transaction_hash?.toLowerCase())) known.add(t.to?.hash?.toLowerCase()); });
    const pairs = new Map();
    let spoofOut = 0, zeroIn = 0;
    for (const t of transfers.items) {
      const from = t.from?.hash?.toLowerCase(), to = t.to?.hash?.toLowerCase();
      if (!from || !to) continue;
      const zero = t.total?.value === '0';
      const mine = myTx.has(t.transaction_hash?.toLowerCase());
      if (from === a && !mine && zero) spoofOut++;
      if (to === a && from !== a) {
        if (zero && !known.has(from)) zeroIn++;
        for (const k of known) if (lookalike(from, k) && !pairs.has(from)) pairs.set(from, k);
      }
      if (from === a && !mine) for (const k of known) if (lookalike(to, k) && !pairs.has(to)) pairs.set(to, k);
    }
    const n = pairs.size || spoofOut;
    if (n) {
      findings.push({ sev: 'high', fixable: true, say: `scammers planted ${n === 1 ? 'a look-alike address' : `${n} look-alike addresses`} in its history, hoping the next payment goes to the wrong one`, title: `Address poisoning: ${n} look-alike address${n === 1 ? '' : 'es'}`, text: 'Scammers planted fake transfers in your history from addresses that look like ones you really use, hoping you copy the wrong one next time.', pairs: [...pairs.entries()].slice(0, 3) });
      todo.push({ text: 'Never copy an address from your transaction history. Use your address book, or check every character.', p: 3, fix: true });
    } else if (zeroIn >= 2) {
      findings.push({ sev: 'medium', fixable: true, say: `strangers sent it ${zeroIn} zero-value transfers, a common way to plant fake history`, title: `${zeroIn} zero-value transfers from strangers`, text: 'Zero-value token transfers are a common way to plant fake entries in your history.' });
      todo.push({ text: 'Never copy an address from your transaction history.', p: 2, fix: true });
    }
  } else if (active.some((c) => c.id === 'eth')) {
    findings.push({ sev: 'info', title: 'Poisoning check skipped', text: 'The Ethereum transfer history didn’t load in time (very busy addresses can be slow). Try again later.' });
  }
  if (tokens?.items) {
    const bad = tokens.items.filter((t) => (t.token?.reputation && t.token.reputation !== 'ok') || SUSPICIOUS_NAME.test(`${t.token?.name || ''} ${t.token?.symbol || ''}`));
    if (bad.length) {
      findings.push({ sev: 'medium', fixable: true, say: `it holds ${bad.length === 1 ? 'a scam token that advertises' : `${bad.length} scam tokens that advertise`} phishing sites`, title: `${bad.length} scam token${bad.length === 1 ? '' : 's'} in your wallet`, text: 'Tokens whose names advertise a website or a “claim” are phishing bait. Visiting the site and signing anything can drain your wallet.', tokens: bad.slice(0, 4).map((t) => t.token.symbol || t.token.name || '?') });
      todo.push({ text: 'Ignore those tokens: don’t visit their sites, don’t try to sell them, don’t approve anything.', p: 2, fix: true });
    }
  }
  if (sent > 0 && !isContract) todo.push({ text: 'Review and revoke old token approvals.', link: { href: `https://revoke.cash/address/${a}`, text: 'Open revoke.cash for this address' } });
  holdFindings(hold, totalUsd, findings, todo);
  const failed = chains.filter((c) => c.failed).map((c) => c.name);
  if (failed.length) findings.push({ sev: 'info', title: `Couldn’t reach ${failed.join(', ')}`, text: 'Those chains were skipped this time. Try again later.' });
  const stats = { kind: 'evm', valueUsd: totalUsd, sent, chainsActive: active.length, contract: isContract, ens: info.ens_domain_name || null };
  return { p, q, qText, now: nowGrade(findings), findings, todo, facts, stats, chains: active.length ? active : null };
}

// One retry after a short pause: free APIs rate-limit bursts (HTTP 429).
const retry = (fn) => fn().catch(() => new Promise((r) => setTimeout(r, 1500)).then(fn)).catch(() => null);

// ---------- Solana ----------
async function scanSol(p, hold) {
  const [lamports, sigs, px] = await Promise.all([
    rpc(SOL_RPC, 'getBalance', [p.address]).then((r) => r.value),
    rpc(SOL_RPC, 'getSignaturesForAddress', [p.address, { limit: 1 }]).catch(() => []),
    prices()
  ]);
  const sol = lamports / 1e9;
  const valueUsd = sol * (px.solana || 0);
  const used = sol > 0 || sigs.length > 0;
  const findings = [], todo = [];
  const facts = [['Network', 'Solana'], ['Balance', `${fmt(sol, 6)} SOL${px.solana ? ` (${usd(valueUsd)})` : ''}`]];
  const q = !used ? Q.N : sol > 0 ? Q.D : Q.B;
  const qText = 'A Solana address is the public key itself, so every Solana wallet’s key is public from day one. Nothing you do changes that today. The Solana Foundation targets quantum-safe protection for holders by March 31, 2027.';
  if (used) todo.push({ text: 'When Solana’s post-quantum recovery option launches (target Q1 2027), set it up for wallets that hold real value.' });
  holdFindings(hold, valueUsd, findings, todo);
  return { p, q, qText, now: nowGrade(findings), findings, todo, facts, stats: { kind: 'sol', coins: sol, sym: 'SOL', valueUsd } };
}

// ---------- XRP Ledger ----------
async function scanXrp(p, hold) {
  const post = (method, params) => getJson(XRPL, { method: 'POST', body: { method, params: [params] }, timeout: 12000 }).then((j) => j.result);
  const [acct, hist, px] = await Promise.all([
    post('account_info', { account: p.address, ledger_index: 'validated' }),
    retry(() => post('account_tx', { account: p.address, limit: 50, forward: false })),
    prices()
  ]);
  const findings = [], todo = [];
  if (acct.error === 'actNotFound') return { p, q: Q.N, qText: 'This XRP account isn’t activated (it has never been funded).', now: nowGrade(findings), findings, todo, facts: [['Network', 'XRP Ledger'], ['Status', 'Not activated']], stats: { kind: 'xrp', coins: 0, sym: 'XRP', valueUsd: 0 } };
  if (acct.error) throw Object.assign(new Error(acct.error), { status: 400 });
  const d = acct.account_data;
  const xrp = Number(d.Balance) / 1e6;
  const valueUsd = xrp * (px.ripple || 0);
  const txs = hist?.transactions || [];
  const sentAny = txs.some((t) => (t.tx || t.tx_json || {}).Account === p.address);
  const masterOff = (d.Flags & 0x00100000) !== 0;
  const facts = [['Network', 'XRP Ledger'], ['Balance', `${fmt(xrp, 6)} XRP${px.ripple ? ` (${usd(valueUsd)})` : ''}`], ['Signing key', d.RegularKey ? (masterOff ? 'Regular key only' : 'Master + regular key') : 'Master key']];
  let q, qText;
  if (!hist) {
    q = Q.U;
    qText = 'We couldn’t load this account’s history right now, so we can’t tell if its public key is exposed. Try again in a minute.';
  } else if (sentAny) {
    q = xrp > 0 ? Q.D : Q.B;
    qText = 'This account has signed transactions, so its public key is on the ledger. The XRP Ledger lets you swap in a new signing key without changing your address, and Ripple plans quantum-safe signatures by 2028, so this account can move to a quantum-safe key when that ships.';
  } else {
    q = Q.A;
    qText = txs.length >= 50 ? 'No signed transactions in this account’s latest 50, so its key may still be hidden (older history wasn’t checked).' : 'This account has never signed a transaction, so its public key is still hidden.';
  }
  if (d.RegularKey && !masterOff) findings.push({ sev: 'info', title: 'A regular key is set', text: 'Another key can also sign for this account. That’s normal if you set it up; if you didn’t, someone else can move your XRP.' });
  holdFindings(hold, valueUsd, findings, todo);
  return { p, q, qText, now: nowGrade(findings), findings, todo, facts, stats: { kind: 'xrp', coins: xrp, sym: 'XRP', valueUsd, sent: sentAny } };
}

// ---------- TRON ----------
async function scanTrx(p, hold) {
  const [acct, outTx, px] = await Promise.all([
    getJson(`${TRONGRID}/v1/accounts/${p.address}`),
    retry(() => getJson(`${TRONGRID}/v1/accounts/${p.address}/transactions?only_from=true&limit=1`, { timeout: 10000 })),
    prices()
  ]);
  const d = acct.data?.[0];
  const findings = [], todo = [];
  if (!d) return { p, q: Q.N, qText: 'This TRON account isn’t activated yet.', now: nowGrade(findings), findings, todo, facts: [['Network', 'TRON'], ['Status', 'Not activated']], stats: { kind: 'trx', coins: 0, sym: 'TRX', valueUsd: 0 } };
  const trx = (d.balance || 0) / 1e6;
  const valueUsd = trx * (px.tron || 0);
  // Only sending a transaction burns bandwidth, so bandwidth use also proves the key is public.
  const usedBandwidth = Boolean(d.latest_consume_free_time || d.latest_consume_time || d.net_usage || d.free_net_usage);
  const sentAny = (outTx?.data?.length || 0) > 0 || usedBandwidth;
  const unknown = !sentAny && !outTx;
  const facts = [['Network', 'TRON'], ['Balance', `${fmt(trx, 6)} TRX${px.tron ? ` (${usd(valueUsd)})` : ''}`], ['Sent transactions', sentAny ? 'Yes' : unknown ? 'Couldn’t check' : 'None found']];
  // Permission hijack: another address can move funds on its own
  const perms = [d.owner_permission, ...(d.active_permission || [])].filter(Boolean);
  const others = new Set();
  let multi = false;
  for (const perm of perms) {
    for (const k of perm.keys || []) if (k.address !== p.address && k.weight >= (perm.threshold || 1)) others.add(k.address);
    if ((perm.keys || []).length > 1) multi = true;
  }
  if (others.size) {
    findings.push({ sev: 'high', critical: true, fixable: true, say: 'another address can move its funds on its own, a common scam setup', title: 'Another address controls this account', text: `${others.size === 1 ? 'An address' : `${others.size} addresses`} other than yours can move funds from this account on its own. Scammers hand out wallets set up like this ("fake multi-sig"). If you didn’t set this up, don’t deposit anything.`, list: [...others].slice(0, 3) });
    todo.push({ text: 'If you didn’t add that address yourself, stop using this account and move whatever you can to a wallet you created.', p: 3, fix: true });
  } else if (multi) {
    findings.push({ sev: 'info', title: 'Multi-signature account', text: 'More than one key signs for this account, and no other key can act alone.' });
  }
  const q = sentAny ? (trx > 0 ? Q.D : Q.B) : unknown ? Q.U : Q.A;
  const qText = unknown ? 'We couldn’t load this account’s history right now, so we can’t tell if its public key is exposed. Try again in a minute.' : sentAny ? 'This account has sent transactions, so its public key is on-chain. TRON’s founder expects a post-quantum upgrade in Q1 2027, and TRON’s permission system lets you switch keys without changing address.' : 'No outgoing transactions found, so the public key is likely still hidden.';
  holdFindings(hold, valueUsd, findings, todo);
  return { p, q, qText, now: nowGrade(findings), findings, todo, facts, stats: { kind: 'trx', coins: trx, sym: 'TRX', valueUsd, sent: sentAny } };
}

const SCANNERS = { utxo: scanUtxo, evm: scanEvm, sol: scanSol, xrp: scanXrp, trx: scanTrx };

/** Adds the 0–100 score and the best score the free fixes could reach. */
export function scoreResult(r) {
  const now = fileLetter(r.now.letter), q = fileLetter(r.q.letter);
  r.score = walletScore(now, q);
  const nowAfter = nowGrade(r.findings.filter((f) => !f.fixable)).letter;
  const qAfter = r.todo.some((t) => t.q) ? 'A' : q;
  r.best = r.score === null ? null : Math.max(r.score, walletScore(nowAfter, qAfter));
  r.band = scoreBand(r.score, now);
  return r;
}

/** Scan one parsed address (browser or Node: the daily job scores the famous wallets with this). */
export async function analyze(p, hold = '') {
  const r = await SCANNERS[p.network.group](p, hold);
  r.hold = hold;
  return scoreResult(r);
}

// ---------- UI ----------
const SEV = { high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };

function highlightPair(fake, real) {
  const mk = (s) => el('code', { class: 'addr' }, el('b', { text: s.slice(0, 6) }), s.slice(6, -4), el('b', { text: s.slice(-4) }));
  return el('div', { class: 'pair' }, el('span', { class: 'pair-tag pair-fake', text: 'Fake' }), mk(fake), el('span', { class: 'pair-tag pair-real', text: 'Yours' }), mk(real));
}

function affiliateLink(key) {
  const a = window.SITE_CONFIG?.affiliates?.[key];
  if (!a || !/^https:\/\//.test(a.url || '')) return null;
  return el('a', { href: a.url, target: '_blank', rel: 'sponsored noopener noreferrer', class: 'aff', onclick: () => track('affiliate_click', { slot: key }) }, a.label || 'Recommended', el('small', { text: ' (affiliate link)' }));
}

const COIN_PAGE = { btc: 'bitcoin', eth: 'ethereum', ltc: 'litecoin', doge: 'dogecoin', sol: 'solana', xrp: 'xrp', trx: 'tron' };


/** Private key → public key → address: shows which lock is exposed on-chain. */
function keyChain(r) {
  const l = r.q.letter;
  const state = l === 'A' || l === '–' ? 'hidden' : l === '?' ? 'unknown' : l === 'C' ? 'owners' : 'exposed';
  const group = r.p.network.group;
  const pub = {
    hidden: ['Hidden', 'Shielded behind the address hash'],
    exposed: ['Exposed', group === 'sol' ? 'On Solana the address is the public key' : 'Visible on-chain from a past send or the address type'],
    owners: ['Depends', 'A smart contract: safety rests on its owners’ keys'],
    unknown: ['Unknown', 'We couldn’t load the history']
  }[state];
  const node = (cls, icon, title, status, text) => el('li', { class: `kc-node ${cls}` },
    el('span', { class: 'kc-icon', 'aria-hidden': 'true', text: icon }),
    el('b', { text: title }), el('span', { class: 'kc-status', text: status }), el('small', { text }));
  const caption = state === 'exposed'
    ? 'A large enough quantum computer could work backwards from a visible public key to the private key. That’s why exposed keys will be the first targets.'
    : state === 'hidden'
      ? 'A quantum computer can’t work backwards from the address alone. Keep it that way: after you spend from an address, don’t leave funds on it.'
      : 'We can’t tell whether this key is exposed. Try again in a minute.';
  return el('div', { class: `keychain kc-${state}` },
    el('h4', { text: 'Which lock is exposed?' }),
    el('ol', { class: 'kc-row' },
      node('kc-priv', '🔑', 'Private key', 'Secret', 'Only your wallet has it. Never share it.'),
      node('kc-pub', state === 'exposed' ? '🔓' : '🔒', 'Public key', pub[0], pub[1]),
      node('kc-addr', '🏷️', 'Address', 'Public', 'Safe to share, by design')),
    el('p', { class: 'small', text: caption }));
}

const CHECKS = {
  now: 'Checks: address poisoning, scam token airdrops, hijacked permissions, dust, address reuse and hot-wallet size.',
  q: 'Checks: whether the public key is already visible on-chain, from past sends or the address type.'
};

/** The one-line answer at the top of a result: how long the wallet stays quantum-safe. */
function verdict(r) {
  const su = safeUntil();
  const l = r.q.letter, g = r.p.network.group;
  const plan = g === 'sol' ? ' Solana plans a fix by 2027.' : g === 'evm' ? ' Ethereum plans an upgrade by 2027.' : '';
  if (l === 'A') return { tone: 'ok', icon: '😌', big: 'Quantum-safe for now', small: 'Your key is hidden. Keep it that way: after you spend from an address, don’t leave coins on it.' };
  if (l === '–') return { tone: 'ok', icon: '🌱', big: 'Never used', small: 'Nothing here yet, so nothing is exposed.' };
  if (l === 'B') return { tone: 'ok', icon: '👍', big: 'Nothing at risk', small: 'This address is empty. Its key is visible, so don’t reuse it.' };
  if (l === '?') return { tone: 'warn', icon: '🤔', big: 'Couldn’t check', small: 'The blockchain service was busy. Try again in a minute.' };
  if (l === 'C') return { tone: 'warn', icon: '👥', big: 'Depends on the owners', small: 'This is a smart-contract wallet. It’s as safe as its owners’ keys.' };
  return { tone: 'fix', icon: '⏳', big: `Quantum-safe until ~${su.pace}`, small: `At today’s pace (${su.fast}–${su.slow} depending on progress). A one-step fix keeps you safe after that.${plan}`, until: su.pace };
}

/** Score ring: the arc and the number count up together. */
function scoreRing(score, tone) {
  const C = 2 * Math.PI * 52;
  const svg = (t, a, ...k) => el(t, { ...a, svg: true }, ...k);
  const arc = svg('circle', { class: 'ring-arc', cx: 60, cy: 60, r: 52, fill: 'none', stroke: LIGHT_HEX[tone], 'stroke-width': 10, 'stroke-linecap': 'round', 'stroke-dasharray': C.toFixed(1), 'stroke-dashoffset': C.toFixed(1), transform: 'rotate(-90 60 60)' });
  const num = el('span', { class: 'ring-num', text: score === null ? '?' : '0' });
  const wrap = el('div', { class: 'ring', role: 'img', 'aria-label': score === null ? 'Score not available' : `Safety score: ${score} out of 100` },
    svg('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }, svg('circle', { cx: 60, cy: 60, r: 52, fill: 'none', stroke: 'rgba(255,255,255,.1)', 'stroke-width': 10 }), arc),
    el('div', { class: 'ring-text', 'aria-hidden': 'true' }, num, el('small', { text: '/100' })));
  wrap.play = () => {
    if (score === null) return;
    const target = C * (1 - score / 100);
    const set = (e) => { arc.setAttribute('stroke-dashoffset', (C - (C - target) * e).toFixed(1)); num.textContent = String(Math.round(score * e)); };
    if (reducedMotion()) { set(1); return; }
    const t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 1400); set(1 - (1 - k) ** 3); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  return wrap;
}

/** Writes text word by word, like someone typing it. Screen readers get the whole text at once. */
function typeText(node, text, done) {
  const vis = el('span', { class: 'typing', 'aria-hidden': 'true' });
  node.append(el('span', { class: 'sr-only', text }), vis);
  const words = text.split(' ');
  if (reducedMotion()) { vis.textContent = text; vis.classList.remove('typing'); done?.(); return () => {}; }
  const per = Math.max(16, Math.min(40, 1700 / words.length));
  let i = 0, timer;
  const tick = () => {
    vis.textContent = words.slice(0, ++i).join(' ');
    if (i < words.length) timer = setTimeout(tick, per);
    else { vis.classList.remove('typing'); done?.(); }
  };
  tick();
  // returns finish(): writes the rest at once (used when the next question is tapped mid-answer)
  return () => { if (i < words.length) { clearTimeout(timer); i = words.length - 1; tick(); } };
}

/** Follow-up questions: tap one and the answer is written out under it. */
// Shows the 4 most relevant questions for this wallet. After each answer, its follow-ups move to the front,
// so the questions follow the conversation. Same wallet, same order: nothing is random.
const ASK_SHOWN = 4;
function askBox(r, fixEl) {
  const thread = el('div', { class: 'ask-thread', 'aria-live': 'polite' });
  const chips = el('div', { class: 'ask-chips' });
  const pool = questions(r);
  const byId = new Map(pool.map((item) => [item.id, item]));
  let order = pool.map((item) => item.id);
  const asked = new Set();
  let finishTyping = null;
  const follow = (item) => {
    const next = (item.next || []).filter((id) => byId.has(id) && !asked.has(id));
    order = [...next, ...order.filter((id) => !next.includes(id))];
  };
  const draw = () => {
    const ids = order.filter((id) => !asked.has(id)).slice(0, ASK_SHOWN);
    chips.replaceChildren(...ids.map((id) => chip(byId.get(id))));
    chips.hidden = !ids.length;
  };
  const chip = (item) => el('button', {
    type: 'button', class: 'ask-chip', text: item.q,
    onclick: () => {
      // with a guided fix on the page, "How do I fix it?" opens it instead of repeating the steps
      if (item.id === 'how' && fixEl) {
        fixEl.open = true; fixEl.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
        follow(item); draw(); track('ask', { id: 'how_fix' }); return;
      }
      if (asked.has(item.id)) return;
      finishTyping?.(); // tapped while the last answer was still being written: finish it first
      asked.add(item.id);
      chips.replaceChildren(...[...chips.children].filter((b) => b.textContent !== item.q));
      const p = el('p', {});
      const answer = el('div', { class: 'ask-a' }, p);
      thread.append(el('p', { class: 'ask-q', text: item.q }), answer);
      finishTyping = typeText(p, item.a.join(' '), () => {
        if (item.steps) answer.appendChild(el('ol', { class: 'ask-steps' }, item.steps.map((t) => el('li', { text: t }))));
        if (item.link) answer.appendChild(el('p', { class: 'small' }, el('a', { href: item.link.href, text: item.link.text + ' →' })));
        finishTyping = null;
        follow(item);
        draw();
      });
      track('ask', { id: item.id });
    }
  });
  draw();
  return el('div', { class: 'ask' }, el('h4', { text: 'Ask about this wallet' }), thread, chips);
}

function render(out, r) {
  const netName = r.p.chain === 'eth' ? 'Ethereum' : r.p.network.name;
  const v = verdict(r);
  const handle = window.SITE_CONFIG?.social?.x;
  const brand = handle ? '@' + handle.replace(/^@/, '') : 'SafeTill';
  const sNow = nowStatus(r.now.letter), sQ = quantumStatus(r.q.letter);
  const nf = fileLetter(r.now.letter), qf = fileLetter(r.q.letter);
  const band = r.band;
  const nFix = r.todo.filter((t) => t.q || t.fix).length;
  const text = r.score === null
    ? `My ${netName} wallet: today ${sNow.word.toLowerCase()}. Free 10-second safety check on ${brand}, no wallet connect:`
    : `My ${netName} wallet scored ${r.score}/100 on the safety check${v.until ? ` and stays quantum-safe until ~${v.until}` : ''}. Can yours beat it? Free 10-second check on ${brand}, no wallet connect:`;
  const share = shareActions({
    kind: 'scan',
    path: `r/${nf}${qf}.html`,
    text,
    note: 'Shows the network and the score. Never your address or balance.',
    makeBlob: () => shareCard({ kind: 'scan', chain: netName, color: r.p.network.color, score: r.score, band, now: sNow, q: sQ, headline: v.until ? `Quantum-safe until ~${v.until}` : v.big })
  });
  const fixes = r.todo.slice().sort((x, y) => (y.p || 1) - (x.p || 1));
  const fixLi = (t) => el('li', {}, t.text, t.link ? [' ', el('a', { href: t.link.href, target: '_blank', rel: 'noopener noreferrer', text: t.link.text })] : null, t.affiliate ? [' ', affiliateLink(t.affiliate)] : null);
  const aff = affiliateLink('hardwareWallet');
  const mini = (title, s, pts, max) => el('div', { class: `mini-card light-${s.tone}` }, el('span', { class: 'light', 'aria-hidden': 'true' }),
    el('div', {}, el('small', {}, title, r.score === null ? null : el('span', { class: 'mini-pts', text: ` · ${pts}/${max}` })), el('b', { text: s.word })));
  const ring = scoreRing(r.score, band.tone);
  const briefP = el('p', { class: 'brief-text' });
  const fixEl = canFix(r) ? fixPanel(r, { analyze, ring: scoreRing }) : null;
  const later = el('div', { class: 'later' },
    el('div', { class: 'todo-box' }, el('h4', { text: fixes.length ? 'Do this (free)' : 'Nothing to fix' }),
      fixes.length ? el('ol', {}, fixes.slice(0, 2).map(fixLi)) : el('p', { text: 'Keep using a fresh receiving address for every payment.' })),
    fixEl,
    askBox(r, fixEl),
    share);
  const card = el('div', { class: 'result' },
    el('div', { class: `score-hero tone-${band.tone}` },
      ring,
      el('div', { class: 'score-side' },
        el('p', { class: 'score-k', text: 'Safety score' }),
        el('p', { class: 'score-word', text: band.word }),
        el('p', { class: 'score-until' }, v.until ? ['Quantum-safe until ', el('b', { text: `~${v.until}` })] : v.big),
        r.best > r.score && nFix ? el('p', { class: 'score-up' }, el('span', { 'aria-hidden': 'true', text: '↑ ' }), `${r.best} with ${nFix === 1 ? 'one free fix' : `${['', '', 'two', 'three', 'four', 'five'][nFix] || nFix} free fixes`}`) : null)),
    el('div', { class: 'mini-cards' }, mini('Today', sNow, NOW_POINTS[nf], 60), mini('Quantum', sQ, Q_POINTS[qf], 40)),
    el('div', { class: 'brief' }, el('h4', {}, el('span', { class: 'brief-dot', 'aria-hidden': 'true' }), 'What we found'), briefP),
    later,
    el('details', { class: 'full-report' },
      el('summary', { 'data-open': 'Hide the full report', 'data-closed': 'See the full report', text: 'See the full report' }),
      el('p', { class: 'addr-line' }, el('code', { class: 'addr', text: r.p.display })),
      el('dl', { class: 'facts' }, r.facts.map(([k, val]) => el('div', {}, el('dt', { text: k }), el('dd', { text: val })))),
      r.chains ? el('div', { class: 'table-scroll' }, el('table', { class: 'chain-table' },
        el('thead', {}, el('tr', {}, el('th', { text: 'Chain' }), el('th', { class: 'num', text: 'Balance' }), el('th', { class: 'num', text: 'Sent' }))),
        el('tbody', {}, r.chains.map((c) => el('tr', {}, el('td', { text: c.name }), el('td', { class: 'num', text: `${fmt(c.bal, 5)} ${c.sym}${c.usd ? ` (${usd(c.usd)})` : ''}` }), el('td', { class: 'num', text: fmt(c.nonce, 0) })))))) : null,
      el('div', { class: 'findings' },
        el('h4', { text: `Today: ${sNow.word}` }),
        el('p', { class: 'dial-checks', text: CHECKS.now }),
        r.findings.length
          ? el('ul', {}, r.findings.map((f) => el('li', { class: `finding sev-${f.sev}` },
            el('span', { class: 'sev', text: SEV[f.sev] }),
            el('div', {}, el('strong', { text: f.title }), el('p', { text: f.text }),
              f.pairs ? f.pairs.map(([fake, real]) => highlightPair(fake, real)) : null,
              f.list ? f.list.map((x) => el('code', { class: 'addr block', text: x })) : null,
              f.tokens ? el('p', { class: 'muted small', text: 'For example: ' + f.tokens.join(', ') }) : null))))
          : el('p', { class: 'muted', text: 'No warnings found in public data. That doesn’t prove the wallet is safe: the check can’t see phishing signatures, malware or approvals.' })),
      el('div', { class: 'qtext' }, el('h4', { text: `Quantum: ${sQ.word}` }), el('p', { class: 'dial-checks', text: CHECKS.q }), el('p', { text: r.qText })),
      keyChain(r),
      fixes.length > 2 ? el('div', { class: 'todo-box' }, el('h4', { text: 'All fixes' }), el('ol', {}, fixes.map(fixLi))) : null,
      el('p', { class: 'cold-note small' }, el('b', { text: 'About cold storage: ' }),
        'a hardware wallet keeps your private key off your phone and computer, which protects you from malware today. It doesn’t hide your public key, so quantum safety still depends on fresh, never-spent addresses.',
        aff && !fixes.some((t) => t.affiliate) ? [' ', aff] : null),
      el('p', { class: 'small' },
        el('a', { href: 'future.html', text: 'See it in the quantum time machine' }), ' · ',
        el('a', { href: `coin/${COIN_PAGE[r.p.chain]}.html`, text: `How quantum-ready is ${netName}?` })))
  );
  const sum = card.querySelector('.full-report');
  sum.addEventListener('toggle', () => { const s = sum.querySelector('summary'); s.textContent = sum.open ? s.dataset.open : s.dataset.closed; });
  clear(out).appendChild(card);
  ring.play();
  setTimeout(() => typeText(briefP, brief(r), () => later.classList.add('shown')), reducedMotion() ? 0 : 350);
}

/** Progress lines while the scan runs; ticked off with real results once it's back. */
function stepsUi(p) {
  const lis = scanSteps(p).map((t) => el('li', {}, el('span', { class: 'st-icon', 'aria-hidden': 'true' }), el('span', { class: 'st-text', text: t }), el('small', { class: 'st-note' })));
  let k = 0;
  lis[0].classList.add('run');
  const timer = setInterval(() => { if (k < lis.length - 1) lis[++k].classList.add('run'); }, 650);
  return {
    node: el('ol', { class: 'scan-steps', 'aria-hidden': 'true' }, lis),
    stop: () => clearInterval(timer),
    finish: (notes) => new Promise((res) => {
      clearInterval(timer);
      if (reducedMotion()) { res(); return; }
      let i = 0;
      const tick = () => {
        if (i >= lis.length) { setTimeout(res, 450); return; }
        lis[i].classList.add('run', 'done');
        lis[i].querySelector('.st-note').textContent = notes[i] || '';
        i++;
        setTimeout(tick, 170);
      };
      tick();
    })
  };
}

// ENS names (vitalik.eth): Blockscout's search resolves them; we only accept an exact name match.
const ENS_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i;
async function resolveEns(name) {
  const j = await getJson(`${BLOCKSCOUT}/search?q=${encodeURIComponent(name)}`, { timeout: 10000 });
  const hit = (j.items || []).find((i) => (i.ens_info?.name || '').toLowerCase() === name && /^0x[0-9a-fA-F]{40}$/.test(i.address_hash || ''));
  return hit ? hit.address_hash : null;
}

export function initScan(form) {
  const out = document.querySelector('[data-scan-out]');
  const input = form.querySelector('input');
  const btn = form.querySelector('button[type=submit]');
  const hint = form.querySelector('[data-detected]');
  let busy = false;
  let seq = 0;

  input.addEventListener('input', async () => {
    if (!hint) return;
    const mine = ++seq;
    const v = input.value.trim();
    if (ENS_RE.test(v)) { hint.textContent = 'Detected: ENS name (Ethereum + EVM chains)'; return; }
    const p = v.length > 20 ? await parseAddress(v) : null;
    if (mine !== seq) return;
    hint.textContent = p && !p.error ? `Detected: ${p.chain === 'eth' ? 'Ethereum + EVM chains' : p.network.name}` : '';
  });

  async function run() {
    if (busy) return;
    let raw = input.value.trim();
    if (ENS_RE.test(raw)) {
      const name = raw.toLowerCase();
      busy = true; btn.disabled = true;
      clear(out).appendChild(el('p', { class: 'scanning', text: `Looking up ${name}…` }));
      const hash = await resolveEns(name).catch(() => undefined);
      busy = false; btn.disabled = false;
      if (!hash) {
        clear(out).appendChild(el('p', { class: 'scan-error', role: 'alert', text: hash === undefined ? 'Couldn’t look up that name right now. Try again, or paste the 0x address.' : `No wallet found for ${name}. Check the spelling, or paste the 0x address.` }));
        return;
      }
      raw = hash;
    }
    const p = await parseAddress(raw);
    if (p.error) {
      clear(out).appendChild(el('p', { class: p.danger ? 'scan-error danger' : 'scan-error', role: 'alert', text: p.error }));
      if (p.danger) input.value = '';
      return;
    }
    busy = true; btn.disabled = true;
    const ui = stepsUi(p);
    clear(out).appendChild(el('div', { class: 'scanning' }, el('svg', { class: 'qubie qubie-spin', viewBox: '0 0 120 120', 'aria-hidden': 'true' }, el('use', { svg: true, href: '#qubie' })), el('p', { role: 'status', text: `Checking the ${p.chain === 'eth' ? 'Ethereum and EVM' : p.network.name} blockchain${p.chain === 'eth' ? 's' : ''}…` }), ui.node));
    out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const hold = form.querySelector('select')?.value || '';
    try {
      const r = await analyze(p, hold);
      await ui.finish(stepNotes(r));
      render(out, r);
      track('scan_result', { chain: p.chain, addr_type: p.type, now_grade: r.now.letter, q_grade: r.q.letter, score: r.score ?? -1, hold: hold || 'unknown' });
    } catch (e) {
      const msg = e.status === 429 ? 'The public blockchain API is busy (rate limit). Wait a minute and try again.' : e.status === 400 || e.status === 404 ? 'The blockchain API couldn’t find that address.' : 'Couldn’t reach the blockchain API. Check your connection and try again.';
      clear(out).appendChild(el('div', { class: 'scan-error', role: 'alert' }, el('p', { text: msg }), el('button', { type: 'button', class: 'btn btn-ghost', onclick: run, text: 'Retry' })));
      track('scan_error', { chain: p.chain, status: e.status || 0 });
    } finally {
      ui.stop();
      busy = false; btn.disabled = false;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  document.querySelectorAll('[data-example]').forEach((b) => b.addEventListener('click', () => {
    input.value = b.dataset.example;
    input.dispatchEvent(new Event('input'));
    run();
  }));
}
