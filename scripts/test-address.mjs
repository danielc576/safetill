#!/usr/bin/env node
// Address parser + scoring tests (no network). Run: node scripts/test-address.mjs
import assert from 'node:assert/strict';
import { parseAddress } from '../public/assets/js/address.js';
import { scoreCoin } from '../public/assets/js/scoring.js';
import { walletScore, scoreBand } from '../public/assets/js/status.js';
import { scoreResult } from '../public/assets/js/scan.js';
import { brief, questions } from '../public/assets/js/analyst.js';

const cases = [
  ['1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', 'btc', 'p2pkh'],
  ['3Cbq7aT1tY8kMxWLbitaG7yT6bPbKChq64', 'btc', 'p2sh'],
  ['bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', 'btc', 'p2wpkh'],
  ['BC1QXY2KGDYGJRSQTZQ2N0YRF2493P83KKFJHX0WLH', 'btc', 'p2wpkh'],
  ['bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3', 'btc', 'p2wsh'],
  ['bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297', 'btc', 'p2tr'],
  ['bitcoin:bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh?amount=1', 'btc', 'p2wpkh'],
  ['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', 'eth', 'evm'],
  ['LfdYLbP9F9CpmCX6atZnHZb8KkS8T6x4DK', 'ltc', 'p2pkh'],
  ['M9F9czV2LjhyuCE3eeSWH7HgjmuXy8cmRU', 'ltc', 'p2sh'],
  ['ltc1qzvcgmntglcuv4smv3lzj6k8szcvsrmvk0phrr9wfq8w493r096ssm2fgsw', 'ltc', 'p2wsh'],
  ['DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L', 'doge', 'p2pkh'],
  ['vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg', 'sol', 'sol'],
  ['rEb8TK3gBgk5auZkwc6sHnwrGVJH8DuaLh', 'xrp', 'xrp'],
  ['TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL', 'trx', 'trx']
];
for (const [addr, chain, type] of cases) {
  const r = await parseAddress(addr);
  assert.equal(r.chain, chain, `${addr} -> ${JSON.stringify(r)}`);
  assert.equal(r.type, type, `${addr} -> ${JSON.stringify(r)}`);
}

const bad = [
  '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb', // base58 checksum
  'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlj', // bech32 checksum
  'bc1qXy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', // mixed case
  'LfdYLbP9F9CpmCX6atZnHZb8KkS8T6x4DL',
  'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7M',
  'rEb8TK3gBgk5auZkwc6sHnwrGVJH8DuaLj',
  'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeM',
  '0x123', '', 'hello',
  'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx'
];
for (const addr of bad) assert.ok((await parseAddress(addr)).error, `should reject ${addr}`);

// Secrets are refused loudly and never treated as addresses
const seed = await parseAddress('abandon ability able about above absent absorb abstract absurd abuse access accident');
assert.ok(seed.error && seed.danger, 'seed phrase flagged');
assert.ok((await parseAddress('0x' + 'ab'.repeat(32))).danger, 'hex private key flagged');
assert.ok((await parseAddress('ab'.repeat(32))).danger, 'bare hex private key flagged');
assert.ok((await parseAddress('xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2cfDfVxdx4df189oLKnC5fSwqPfgyP3hooxujYzAu3fDVmz')).danger, 'xpub flagged');

// Scoring sanity
assert.equal(scoreCoin({ sigs: 'native', plan: 'native', upgrade: 'inplace', exposure: 'pq' }).score, 100);
assert.equal(scoreCoin({ sigs: 'none', plan: 'none', upgrade: 'none', exposure: 'always' }).grade.letter, 'F');
assert.throws(() => scoreCoin({ sigs: 'bogus', plan: 'none', upgrade: 'none', exposure: 'always' }));

// Wallet safety score
assert.equal(walletScore('A', 'A'), 100);
assert.equal(walletScore('A', 'N'), 100, 'never used = nothing exposed');
assert.equal(walletScore('B', 'F'), 64);
assert.equal(walletScore('A', 'U'), null, 'a failed lookup never gets a number');
assert.ok(walletScore('D', 'A') < 50 && walletScore('F', 'A') < 50, 'serious warning caps the score');
assert.equal(scoreBand(walletScore('D', 'A'), 'D').tone, 'bad');
assert.equal(scoreBand(null).word, 'Couldn’t check');
for (const n of 'ABCDF') for (const q of 'ABCDFN') { const v = walletScore(n, q); assert.ok(v >= 0 && v <= 100); }

// Analyst: every sentence comes from the result; a failed check says so
const sat = (await parseAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'));
const base = { p: sat, now: { letter: 'B' }, q: { letter: 'F' }, stats: { kind: 'utxo', coins: 57.76, sym: 'BTC', valueUsd: 2.8e6, received: 83726, spent: 0, known: true },
  findings: [{ sev: 'low', fixable: true, title: 'Address reused', say: 'it has been reused 83,726 times' }],
  todo: [{ text: 'Send the coins to a brand-new address.', q: true }, { text: 'Let your wallet create a new receiving address for every payment.', fix: true }] };
const r1 = scoreResult(structuredClone(base));
assert.equal(r1.score, 64); assert.equal(r1.best, 100);
const b1 = brief(r1);
assert.match(b1, /57.76 BTC/); assert.match(b1, /2033/); assert.match(b1, /from 64 to 100/); assert.match(b1, /two free fixes/);
assert.equal(brief(r1), b1, 'same wallet, same words');
const how = questions(r1).find((x) => x.id === 'how');
assert.equal(how.steps.length, 3, 'address reuse not repeated after the fresh-address steps');
const r2 = scoreResult({ ...structuredClone(base), q: { letter: '?' } });
assert.equal(r2.score, null); assert.match(brief(r2), /couldn’t check/i); assert.ok(!questions(r2).some((x) => x.id === 'why'));

// Questions follow what was found: different wallets get different questions, the same wallet the same ones
const ids = (r) => questions(r).map((x) => x.id);
assert.deepEqual(ids(r1), ids(scoreResult(structuredClone(base))), 'same wallet, same questions');
assert.ok(ids(r1).includes('satoshi') && ids(r1).includes('reuse') && ids(r1).includes('cost'));
assert.ok(!ids(r1).includes('poison') && !ids(r1).includes('sol'));
const poisoned = scoreResult({ ...structuredClone(base), stats: { kind: 'evm', valueUsd: 50 }, p: { ...sat, network: { ...sat.network, group: 'evm' } }, now: { letter: 'D' },
  findings: [{ sev: 'high', fixable: true, title: 'Address poisoning: 2 look-alike addresses', say: 'scammers planted look-alikes' }], todo: [] });
assert.equal(ids(poisoned)[0], 'poison', 'a serious warning is asked about first');
for (const r of [r1, r2, poisoned]) {
  const pool = questions(r), have = new Set(pool.map((x) => x.id));
  assert.equal(have.size, pool.length, 'no duplicate ids');
  for (const x of pool) { assert.ok(x.q && x.a.length && x.a.every((t) => t && !/undefined|NaN|null/.test(t)), `answer ${x.id}`); assert.ok(Array.isArray(x.next)); }
}

console.log(`wallet score + analyst tests passed`);
console.log(`address + scoring tests passed (${cases.length} valid, ${bad.length} invalid, 4 secrets)`);
