// Address detection + checksum validation for every supported network, before any network call.

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const XRP58 = 'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';
const BECH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

/** Networks the scanner supports, in display order. `group` = which scanner handles it. */
export const NETWORKS = [
  { id: 'btc', name: 'Bitcoin', symbol: 'BTC', color: '#f7931a', group: 'utxo' },
  { id: 'eth', name: 'Ethereum', symbol: 'ETH', color: '#8a92ff', group: 'evm' },
  { id: 'sol', name: 'Solana', symbol: 'SOL', color: '#14f195', group: 'sol' },
  { id: 'xrp', name: 'XRP Ledger', symbol: 'XRP', color: '#9fb4c8', group: 'xrp' },
  { id: 'bsc', name: 'BNB Chain', symbol: 'BNB', color: '#f3ba2f', group: 'evm' },
  { id: 'base', name: 'Base', symbol: 'ETH', color: '#2f6bff', group: 'evm' },
  { id: 'arb', name: 'Arbitrum', symbol: 'ETH', color: '#28a0f0', group: 'evm' },
  { id: 'op', name: 'Optimism', symbol: 'ETH', color: '#ff0420', group: 'evm' },
  { id: 'pol', name: 'Polygon', symbol: 'POL', color: '#8247e5', group: 'evm' },
  { id: 'avax', name: 'Avalanche C-Chain', symbol: 'AVAX', color: '#e84142', group: 'evm' },
  { id: 'trx', name: 'TRON', symbol: 'TRX', color: '#ff3b3b', group: 'trx' },
  { id: 'ltc', name: 'Litecoin', symbol: 'LTC', color: '#a6a9aa', group: 'utxo' },
  { id: 'doge', name: 'Dogecoin', symbol: 'DOGE', color: '#c2a633', group: 'utxo' }
];

function polymod(values) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i];
  }
  return chk >>> 0;
}
const hrpExpand = (h) => [...h].map((c) => c.charCodeAt(0) >> 5).concat([0], [...h].map((c) => c.charCodeAt(0) & 31));

function convertBits(data, from, to) {
  let acc = 0, bits = 0; const out = []; const maxv = (1 << to) - 1;
  for (const v of data) {
    acc = (acc << from) | v; bits += from;
    while (bits >= to) { bits -= to; out.push((acc >> bits) & maxv); }
  }
  if (bits >= from || ((acc << (to - bits)) & maxv)) return null;
  return out;
}

function decodeSegwit(addr, wantHrp) {
  const a = addr.toLowerCase();
  if (addr !== a && addr !== addr.toUpperCase()) return null;
  const pos = a.lastIndexOf('1');
  if (pos < 1 || pos + 7 > a.length || a.length > 90) return null;
  if (a.slice(0, pos) !== wantHrp) return null;
  const data = [...a.slice(pos + 1)].map((c) => BECH.indexOf(c));
  if (data.includes(-1)) return null;
  const chk = polymod(hrpExpand(wantHrp).concat(data));
  const version = data[0];
  if (!(version === 0 ? chk === 1 : chk === 0x2bc830a3)) return null; // bech32 / bech32m
  const prog = convertBits(data.slice(1, -6), 5, 8);
  if (!prog || prog.length < 2 || prog.length > 40) return null;
  if (version === 0 && prog.length === 20) return 'p2wpkh';
  if (version === 0 && prog.length === 32) return 'p2wsh';
  if (version === 1 && prog.length === 32) return 'p2tr';
  return null;
}

function b58bytes(s, alphabet) {
  let n = 0n;
  for (const c of s) {
    const i = alphabet.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const bytes = [];
  while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const c of s) { if (c === alphabet[0]) bytes.unshift(0); else break; }
  return bytes;
}

/** base58check: returns the version byte for a valid 25-byte address, else null. */
async function b58check(s, alphabet = B58) {
  const bytes = b58bytes(s, alphabet);
  if (!bytes || bytes.length !== 25) return null;
  if (globalThis.crypto?.subtle) {
    const h1 = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes.slice(0, 21)));
    const h2 = new Uint8Array(await crypto.subtle.digest('SHA-256', h1));
    for (let i = 0; i < 4; i++) if (h2[i] !== bytes[21 + i]) return null;
  }
  return bytes[0];
}

export const TYPE_LABELS = {
  p2pkh: 'Legacy address',
  p2sh: 'Script address (P2SH)',
  p2wpkh: 'Native SegWit',
  p2wsh: 'SegWit script (P2WSH)',
  p2tr: 'Taproot',
  evm: 'EVM account',
  sol: 'Solana account',
  xrp: 'XRP account',
  trx: 'TRON account'
};

const ok = (chain, type, address, display = address) => ({ chain, type, address, display, network: NETWORKS.find((n) => n.id === chain) });

/** Returns { chain, type, address, display, network } or { error, danger? } */
export async function parseAddress(input) {
  // accept payment links like bitcoin:bc1…?amount=1 or ethereum:0x…@1
  const a = (input || '').trim().replace(/^(bitcoin|ethereum|litecoin|dogecoin|solana|tron|xrp|ripple):/i, '').split(/[?@]/)[0];
  if (!a) return { error: 'Paste a public wallet address.' };
  if (/^(xpub|ypub|zpub|xprv|yprv|zprv|tpub)/i.test(a) || /^[a-z]+( [a-z]+){11,23}$/i.test(a)) {
    return { error: 'That looks like a key or seed phrase, not an address. Never paste those anywhere. If you just did, treat that wallet as compromised and move your funds.', danger: true };
  }
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(a)) return { error: 'That looks like a private key or transaction hash. Never share a private key. Paste your public 0x… address (42 characters) instead.', danger: true };
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return ok('eth', 'evm', a.toLowerCase(), a);
  if (/^0x/i.test(a)) return { error: 'A 0x address has 40 characters after the 0x (0–9, a–f). Check for a missing character.' };
  if (/^bc1/i.test(a)) { const t = decodeSegwit(a, 'bc'); return t ? ok('btc', t, a.toLowerCase()) : { error: 'That bc1 address fails its checksum: check for a typo.' }; }
  if (/^ltc1/i.test(a)) { const t = decodeSegwit(a, 'ltc'); return t ? ok('ltc', t, a.toLowerCase()) : { error: 'That ltc1 address fails its checksum: check for a typo.' }; }
  if (/^(tb1|tltc1)/i.test(a)) return { error: 'That looks like a testnet address. The scanner checks mainnet only.' };
  if (/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(a) && (await b58check(a, XRP58)) === 0) return ok('xrp', 'xrp', a);
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a) && (await b58check(a)) === 0x41) return ok('trx', 'trx', a);
  if (/^[1-9A-HJ-NP-Za-km-z]{25,35}$/.test(a)) {
    const v = await b58check(a);
    if (v === 0x00) return ok('btc', 'p2pkh', a);
    if (v === 0x05) return ok('btc', 'p2sh', a);
    if (v === 0x30) return ok('ltc', 'p2pkh', a);
    if (v === 0x32) return ok('ltc', 'p2sh', a);
    if (v === 0x1e) return ok('doge', 'p2pkh', a);
    if (v === 0x16) return ok('doge', 'p2sh', a);
  }
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) && b58bytes(a, B58)?.length === 32) return ok('sol', 'sol', a);
  if (/^[13DLMT9Ar]/.test(a) && a.length >= 25 && a.length <= 35) return { error: 'That address fails its checksum: check for a typo.' };
  return { error: 'We don’t recognize that address. Supported: Bitcoin, Ethereum and EVM chains (or a .eth name), Solana, XRP, TRON, Litecoin and Dogecoin.' };
}
