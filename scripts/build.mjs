#!/usr/bin/env node
// Builds every HTML page, the client data files, sitemap and robots from data/*.json.
//   node scripts/build.mjs           (SITE_URL=https://safetill.xyz/ for canonical tags + sitemap)
// No network access: all data is curated in data/ and validated here before it reaches a page.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CRITERIA, GRADES, scoreCoin } from '../public/assets/js/scoring.js';
import { NETWORKS } from '../public/assets/js/address.js';
import { BASE, NEEDED, PACES, LOCKS, safeUntil } from '../public/assets/js/future.js';
import { NOW, QUANTUM, LIGHT_HEX, walletScore, scoreBand, NOW_POINTS, Q_POINTS, SCORE_BANDS, SERIOUS_CAP } from '../public/assets/js/status.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/?$/, '/');
const HTTPS_SITE = /^https:\/\//.test(SITE_URL);
const BRAND = 'SafeTill';
const OG_SRC = process.argv.includes('--og'); // also write public/_og/cards.json (HTML for every preview image)

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c'); // safe inside <script type="application/json">
const fail = (msg) => { console.error('Data error: ' + msg); process.exit(1); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(d) {
  const [y, m, day] = d.split('-').map(Number);
  return day ? `${MONTHS[m - 1]} ${day}, ${y}` : `${MONTHS[m - 1]} ${y}`;
}
// "Dec 2–11, 2026" when both days share a month, else two full dates.
const fmtRange = (a, b) => (a.length === 10 && a.slice(0, 7) === b.slice(0, 7) ? `${MONTHS[+a.slice(5, 7) - 1]} ${+a.slice(8)}–${+b.slice(8)}, ${a.slice(0, 4)}` : `${fmtDate(a)}–${fmtDate(b)}`);
function checkUrl(u, where) {
  let url;
  try { url = new URL(u); } catch { fail(`bad URL in ${where}: ${u}`); }
  if (url.protocol !== 'https:') fail(`non-https URL in ${where}: ${u}`);
  return url.href;
}
const DATE_RE = /^\d{4}-\d{2}(-\d{2})?$/;
const ext = (href, text, cls = '') => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer"${cls ? ` class="${cls}"` : ''}>${esc(text)}</a>`;

// ---------- load + validate ----------
const coinsData = JSON.parse(await readFile(path.join(ROOT, 'data/coins.json'), 'utf8'));
const clock = JSON.parse(await readFile(path.join(ROOT, 'data/clock.json'), 'utf8'));
if (!DATE_RE.test(coinsData.verified)) fail('coins.verified');
const seen = new Set();
const coins = coinsData.coins.map((c) => {
  for (const k of ['id', 'name', 'symbol', 'signature', 'summary', 'exposure']) if (typeof c[k] !== 'string' || !c[k]) fail(`${c.id}.${k}`);
  if (!/^[a-z0-9-]+$/.test(c.id) || seen.has(c.id)) fail(`id ${c.id}`);
  seen.add(c.id);
  if (!/^#[0-9a-f]{6}$/i.test(c.color)) fail(`${c.id}.color`);
  if (!Array.isArray(c.sources) || !c.sources.length) fail(`${c.id} needs sources`);
  c.sources.forEach((s, i) => { s.url = checkUrl(s.url, `${c.id}.sources[${i}]`); if (!s.title) fail(`${c.id}.sources[${i}].title`); });
  (c.timeline || []).forEach((t) => {
    if (!DATE_RE.test(t.date)) fail(`${c.id} timeline date ${t.date}`);
    if (!c.sources[t.src]) fail(`${c.id} timeline src ${t.src}`);
  });
  const r = scoreCoin(c.levels); // throws on unknown levels
  return { ...c, score: r.score, grade: r.grade, parts: r.parts };
}).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
coins.forEach((c, i) => { c.rank = i + 1; });
if (coins.length < 10) fail('too few coins');
for (const m of clock.milestones) { if (!DATE_RE.test(m.date)) fail('milestone date ' + m.date); m.source.url = checkUrl(m.source.url, 'milestone'); }
for (const k of ['needed', 'best', 'survey']) clock[k].source.url = checkUrl(clock[k].source.url, 'clock.' + k);
for (const k of ['built', 'needed']) clock.history[k].source.url = checkUrl(clock.history[k].source.url, 'clock.history.' + k);
if (BASE.qubits !== clock.best.logical || NEEDED !== clock.needed.logical) fail('public/assets/js/future.js BASE/NEEDED must match data/clock.json best/needed');
const certik = { ...coinsData.crossCheck, url: checkUrl(coinsData.crossCheck.url, 'crossCheck') };
// Exposed-bitcoin page: every number carries a date and a source.
const exposed = JSON.parse(await readFile(path.join(ROOT, 'data/exposed.json'), 'utf8'));
if (!DATE_RE.test(exposed.verified)) fail('exposed.verified');
for (const [k, f] of [['now', exposed.now], ['total', exposed.total], ['moved', exposed.moved], ...exposed.causes.map((c, i) => ['causes.' + i, c]), ...exposed.events.map((e, i) => ['events.' + i, e])]) {
  if (!DATE_RE.test(f.date)) fail(`exposed.${k}.date`);
  if (!f.text || !f.source?.title) fail(`exposed.${k} needs text and a source`);
  f.source.url = checkUrl(f.source.url, 'exposed.' + k);
}
if (!(exposed.now.share > 0 && exposed.now.share < 100) || exposed.causes.some((c) => !(c.share > 0 && c.share < 100))) fail('exposed shares must be 0–100');

// ---------- layout ----------
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://pagead2.googlesyndication.com https://*.googlesyndication.com https://www.googletagmanager.com https://*.google.com https://*.gstatic.com https://*.doubleclick.net https://*.googleadservices.com https://*.adtrafficquality.google https://fundingchoicesmessages.google.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // scanner: the visitor's browser talks to these public blockchain APIs directly
  "connect-src 'self' https://mempool.space https://litecoinspace.org https://api.blockcypher.com https://eth.blockscout.com https://*.publicnode.com https://xrplcluster.com https://api.trongrid.io https://api.coingecko.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.google.com https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://fundingchoicesmessages.google.com",
  "frame-src https://*.google.com https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://fundingchoicesmessages.google.com",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", 'upgrade-insecure-requests'
].join('; ');

const NAV = [
  ['', 'Wallet', 'home'],
  ['future.html', 'Time machine', 'future'],
  ['portfolio.html', 'My coins', 'portfolio'],
  ['coins.html', 'Ratings', 'coins']
];

function page({ file, title, desc, body, active = '', root = './', jsonld = [], ogImage = 'og-image.png', scripts = true, robots = '' }) {
  const canonical = HTTPS_SITE ? SITE_URL + file.replace(/(^|\/)index\.html$/, '$1') : '';
  const nav = NAV.map(([href, label, key]) => `<a href="${root}${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const ld = jsonld.map((o) => `<script type="application/ld+json">${json(o)}</script>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${robots ? `<meta name="robots" content="${robots}">\n` : ''}${canonical ? `<link rel="canonical" href="${esc(canonical)}">\n` : ''}<meta property="og:type" content="website">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${HTTPS_SITE ? SITE_URL + ogImage : root + ogImage}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#070914">
<!-- AdSense site verification: uncomment and set your publisher ID (also in assets/js/config.js and ads.txt) -->
<!-- <meta name="google-adsense-account" content="ca-pub-XXXXXXXXXXXXXXXX"> -->
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${root}apple-touch-icon.png">
<link rel="manifest" href="${root}site.webmanifest">
<link rel="stylesheet" href="${root}assets/css/styles.css">
${ld}
${scripts ? `<script src="${root}assets/js/config.js" defer></script>
<script src="${root}assets/js/monetize.js" defer></script>
<script src="${root}assets/js/app.js" type="module"></script>` : ''}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <a class="brand" href="${root}"><img class="brand-mark" src="${root}assets/img/logo-mark.svg" width="30" height="30" alt=""><span class="brand-name">Safe<span class="brand-accent">Till</span></span></a>
  <nav class="site-nav" aria-label="Main">${nav}</nav>
</header>
<main id="main">
${body}
</main>
<footer class="site-footer">
  <p class="footer-note">Independent research, not financial advice. Ratings measure cryptographic readiness only. Data verified ${fmtDate(coinsData.verified)}.</p>
  <nav aria-label="Site"><a href="${root}about.html">About</a><a href="${root}methodology.html">Method</a><a href="${root}privacy.html">Privacy</a><a href="${root}terms.html">Terms</a><a href="#" data-consent-open>Cookie settings</a></nav>
</footer>
</body>
</html>
`;
}

const ad = (key) => `<div class="ad-wrap" data-ad-host><span class="ad-label">Advertisement</span><div class="ad-slot" data-ad="${key}"></div></div>`;
// Coins: shown as % quantum-ready (the score out of 100), coloured by stage.
const readyPill = (score, g, size = '') => `<span class="ready ready-${g.tone}${size ? ' ready-' + size : ''}" title="${esc(g.label)}">${score}%</span>`;
const stageRange = (g) => { const i = GRADES.indexOf(g); return i === 0 ? `${g.min}–100%` : `${g.min}–${GRADES[i - 1].min - 1}%`; };
const stagePill = (g, size = 'sm') => `<span class="ready ready-${g.tone} ready-${size}">${stageRange(g)}</span>`;
// Wallet checks: a traffic light and a plain word.
const light = (s) => `<span class="light-word light-${s.tone}"><span class="light" aria-hidden="true"></span>${esc(s.word)}</span>`;
const coinHref = (c, root = './') => `${root}coin/${c.id}.html`;
const MASCOT = (cls = '') => `<svg class="qubie ${cls}" viewBox="0 0 120 120" aria-hidden="true" focusable="false"><use href="#qubie"/></svg>`;

// Original mascot "Qubie": a Bloch-sphere qubit with eyes. Defined once per page, used via <use>.
const MASCOT_DEFS = `<svg width="0" height="0" class="defs" aria-hidden="true" focusable="false"><defs>
<radialGradient id="qb-body" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#9ffcff"/><stop offset=".55" stop-color="#3fb8ff"/><stop offset="1" stop-color="#5b2bd6"/></radialGradient>
<symbol id="qubie" viewBox="0 0 120 120">
<ellipse cx="60" cy="112" rx="30" ry="5" fill="#000" opacity=".35"/>
<circle cx="60" cy="58" r="44" fill="url(#qb-body)"/>
<ellipse class="qb-orbit" cx="60" cy="58" rx="54" ry="15" fill="none" stroke="#ff4fd8" stroke-width="3" opacity=".85" transform="rotate(-18 60 58)"/>
<ellipse cx="60" cy="58" rx="44" ry="12" fill="none" stroke="#ffffff" stroke-width="1.5" opacity=".35"/>
<line x1="60" y1="14" x2="60" y2="102" stroke="#ffffff" stroke-width="1.2" opacity=".3"/>
<g class="qb-eyes"><ellipse cx="46" cy="54" rx="6.5" ry="8.5" fill="#0b0d1a"/><ellipse cx="74" cy="54" rx="6.5" ry="8.5" fill="#0b0d1a"/><circle cx="48" cy="51" r="2.4" fill="#fff"/><circle cx="76" cy="51" r="2.4" fill="#fff"/></g>
<path d="M50 72 q10 8 20 0" fill="none" stroke="#0b0d1a" stroke-width="3.2" stroke-linecap="round"/>
<g class="qb-vector"><line x1="60" y1="58" x2="88" y2="22" stroke="#ffe066" stroke-width="3.5" stroke-linecap="round"/><circle cx="88" cy="22" r="5" fill="#ffe066"/></g>
</symbol></defs></svg>`;

// ---------- pages ----------
const out = [];
const emit = (file, html) => out.push([file, html]);
const coinsJson = coins.map((c) => ({ id: c.id, name: c.name, symbol: c.symbol, color: c.color, score: c.score, letter: c.grade.letter, tone: c.grade.tone, label: c.grade.label }));
const dataScript = `<script type="application/json" id="coins-data">${json(coinsJson)}</script>`;

const faq = [
  ['What does the safety score mean?', `It’s out of 100. Today’s risks you can act on now count for 60 points: look-alike scam addresses, scam tokens, tracking dust, address reuse. Quantum safety counts for 40: whether your wallet’s key is already visible on the blockchain. 85 or more is excellent. Most wallets lose quantum points, and the free fixes we show win them back.`],
  ['Which wallets can I check?', `Any public address on ${NETWORKS.length} networks: ${NETWORKS.map((n) => n.name).join(', ')}. We detect the network from the address. A 0x address is checked on all 7 EVM chains at once, because the same key protects it on every one.`],
  ['Do I need to connect my wallet or sign up?', 'No. Paste a public address and that\u2019s it. We never ask for a seed phrase, private key or wallet connection, and nobody legitimate ever will. Your browser sends the address straight to public blockchain APIs (mempool.space, Blockscout, PublicNode, XRPL Cluster, TronGrid, BlockCypher) and checks the answer on your device. We never receive, store or log it.'],
  ['What is address poisoning?', 'Scammers send tiny or zero-value transfers from an address that looks like one you use (same first and last characters), so it shows up in your history. If you later copy the address from your history, you send your money to them. The check flags these look-alikes.'],
  ['What is Q-Day?', 'Q-Day is the day a quantum computer becomes powerful enough to work out a private key from a public key. It could then steal from any wallet whose public key is visible on the blockchain. No such computer exists yet.'],
  ['Is my crypto at risk from quantum computers today?', 'No. Today\u2019s quantum computers are far too small. The risk is about the coming years, and addresses with exposed keys will be the first targets. Many fixes, like moving coins to a fresh address, are free or cost one fee.'],
  ['What makes a Bitcoin address quantum-exposed?', 'Most Bitcoin addresses are a hash of the public key, and the key only appears on the blockchain when you spend from the address. After that, any coins left on it, or sent to it again, sit behind a visible key. Taproot (bc1p) addresses show the key from the start.'],
  ['Which coins are quantum-resistant?', `By our method, ${coins.filter((c) => c.score >= 60).map((c) => c.name).join(', ')} are 60% quantum-ready or more today. Most large coins, including Bitcoin and Ethereum, have plans but no quantum-safe signatures live yet.`]
];
const faqHtml = faq.map(([q, a]) => `<details class="faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n');
const faqLd = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };

const milestonesHtml = (list) => `<ol class="timeline">${list.map((m) => `<li class="tl-${m.kind}"><time datetime="${m.date}">${fmtDate(m.date)}</time><p>${esc(m.text)} ${ext(m.source.url, 'Source', 'src-link')}</p></li>`).join('')}</ol>`;

const bagChips = coins.map((c) => `<button type="button" class="chip" data-coin="${c.id}" aria-pressed="false" style="--coin:${c.color}"><span class="chip-sym">${esc(c.symbol)}</span>${readyPill(c.score, c.grade, 'sm')}</button>`).join('');

// ---------- share pages + preview images ----------
const HACK = NOW;
const QUANT = QUANTUM;
const TONE_HEX = { a: '#2ee6a6', b: '#9be15d', c: '#ffd23f', d: '#ff9f43', f: '#ff4d6d', n: '#7c8299' };
const ogCards = [];
const ogMissing = [];
/** Preview image for a page: og/<name>.jpg when it has been rendered, else the default card. */
function ogFor(name, html) {
  ogCards.push({ name, html });
  if (existsSync(path.join(PUB, 'og', name + '.jpg'))) return `og/${name}.jpg`;
  ogMissing.push(name);
  return 'og-image.png';
}
const cardShell = (inner) => `<div style="width:1200px;height:630px;box-sizing:border-box;padding:52px 64px;position:relative;overflow:hidden;background:radial-gradient(900px 500px at 85% 10%,rgba(255,79,216,.22),transparent 60%),radial-gradient(800px 500px at 0% 100%,rgba(79,236,255,.18),transparent 60%),#070914;color:#eef0ff;font-family:system-ui,-apple-system,'Segoe UI',sans-serif"><div style="font-weight:800;font-size:34px">Safe<span style="color:#4fecff">Till</span></div>${inner}<div style="position:absolute;left:64px;right:64px;bottom:44px;display:flex;justify-content:space-between;align-items:center;font-size:26px;font-weight:700;color:#c9cdf0"><span>Free · Read-only · No wallet connection · 13 networks</span><span style="color:#ff7be5">Check yours →</span></div></div>`;
const _unusedCardBox = (st, title) => `<div style="display:flex;align-items:center;gap:24px;background:rgba(255,255,255,.05);border:2px solid ${LIGHT_HEX[st.tone]};border-radius:24px;padding:26px 28px"><div style="flex:none;width:84px;height:84px;border-radius:50%;background:${LIGHT_HEX[st.tone]};box-shadow:0 0 40px ${LIGHT_HEX[st.tone]}"></div><div><div style="font-size:26px;font-weight:700;color:#c9cdf0;text-transform:uppercase;letter-spacing:.08em">${esc(title)}</div><div style="font-size:42px;font-weight:900;margin-top:4px">${esc(st.word)}</div><div style="font-size:24px;color:#c9cdf0;margin-top:6px">${esc(st.text)}</div></div></div>`;

const famous = JSON.parse(await readFile(path.join(ROOT, 'data', 'famous.json'), 'utf8'));
for (const w of famous.wallets) if (walletScore(w.now, w.q) !== w.score) throw new Error(`data/famous.json: ${w.id} score ${w.score} doesn't match its checks (${w.now}${w.q} = ${walletScore(w.now, w.q)})`);
const STALE_DAYS = 45;
for (const [name, d] of [['data/coins.json', coinsData.verified], ['data/clock.json', clock.verified]]) {
  const age = Math.floor((Date.now() - Date.parse(d)) / 864e5);
  if (age > STALE_DAYS) console.warn(`Warning: ${name} was last verified ${age} days ago (${d}). Re-check the sources and update "verified".`);
}

const H = clock.history;
const yr = (d) => d.slice(0, 4);
// HOME: one job. Paste an address, get "safe until" + today's risks + the fix. Everything else is one click away.
const netList = NETWORKS.map((n) => `<li style="--coin:${n.color}">${esc(n.name)}</li>`).join('');
const SU = safeUntil();
const homeFaq = faq.slice(0, 5);
const homeFaqLd = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: homeFaq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
emit('index.html', page({
  file: 'index.html', active: 'home',
  title: `Wallet safety score: how safe is your crypto? Free check | ${BRAND}`,
  desc: 'Paste any Bitcoin, Ethereum, Solana, XRP, TRON, Litecoin or Dogecoin address. In 10 seconds get a safety score out of 100, the year quantum computers could reach it, and the free fixes that raise it. Read-only, no wallet connection.',
  jsonld: [{ '@context': 'https://schema.org', '@type': 'WebApplication', name: BRAND, applicationCategory: 'SecurityApplication', operatingSystem: 'Any', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, description: 'Free, read-only crypto wallet check: today’s hacking risks and the year quantum computers could reach your key.' }, homeFaqLd],
  body: `${MASCOT_DEFS}
<section class="hero" id="scan">
  <div class="hero-copy">
    <ul class="badges" aria-label="Highlights"><li>Free</li><li>No sign-up</li><li>Read-only</li></ul>
    <h1>What’s your wallet’s <span class="glow">safety score</span>?</h1>
    <p class="lede">Paste any wallet address. In 10 seconds: a score out of 100, your <b>“safe until”</b> year, and the free fixes that raise it.</p>
    <form class="scan-form" data-scan novalidate action="#scan">
      <label for="addr" class="sr-only">Public wallet address or .eth name</label>
      <div class="scan-row">
        <input id="addr" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste a wallet address or .eth name" required>
        <button class="btn btn-primary btn-lg" type="submit">Check my wallet</button>
      </div>
      <p class="detected" data-detected aria-live="polite"></p>
      <p class="trust"><span aria-hidden="true">\u{1F512}</span> Read-only · Never asks for your seed phrase · Never connects to your wallet. <a href="privacy.html#apis">How?</a></p>
      <details class="adv">
        <summary>Advanced: where is this wallet stored?</summary>
        <label class="hold-label" for="hold">Storage type <small>(optional)</small>
          <select id="hold">
            <option value="">Not sure</option>
            <option value="hot">Phone or browser app</option>
            <option value="hardware">Hardware wallet</option>
            <option value="exchange">Exchange account</option>
            <option value="paper">Paper or offline</option>
          </select>
        </label>
      </details>
    </form>
  </div>
  <aside class="preview famous" aria-labelledby="fw-h">
    ${MASCOT('qubie-hero')}
    <p class="preview-title" id="fw-h">Famous wallets, scored <span>Checked ${fmtDate(famous.wallets.map((w) => w.checked).sort().pop())}</span></p>
    <ol class="fw-list">${famous.wallets.slice().sort((a, b) => b.score - a.score).map((w) => `<li><button type="button" class="fw" data-example="${esc(w.input)}"><span class="fw-name">${esc(w.name)}<small>${esc(w.net)} · ${esc(scoreBand(w.score, w.now).word)}</small></span><span class="fw-score light-${scoreBand(w.score, w.now).tone}">${w.score}</span></button></li>`).join('')}</ol>
    <p class="fw-cta">Tap one to see why. Can your wallet beat them?</p>
  </aside>
</section>

<div class="scan-out" data-scan-out aria-live="polite"></div>

<p class="calm"><span aria-hidden="true">😌</span> No quantum computer can steal crypto today. We show how long you have, and how to stay safe after.</p>

<section class="networks" aria-labelledby="nets-h">
  <h2 id="nets-h" class="h-small">Works with ${NETWORKS.length} networks</h2>
  <ul class="net-list">${netList}</ul>
</section>

<section class="tiles" aria-label="More tools">
  <a class="tile" href="exposed.html"><span class="tile-icon" aria-hidden="true">🔑</span><b>Exposed bitcoin</b><span>About ${exposed.now.share}% of all BTC sits on a visible key. Is yours?</span></a>
  <a class="tile tile-tm" href="future.html"><span class="tile-icon" aria-hidden="true">⏳</span><b>Quantum time machine</b><span>Watch quantum computers grow, year by year. Spin the future.</span></a>
  <a class="tile" href="portfolio.html"><span class="tile-icon" aria-hidden="true">🧺</span><b>My coins</b><span>Tap the coins you own. See how ready they are.</span></a>
  <a class="tile" href="coins.html"><span class="tile-icon" aria-hidden="true">📊</span><b>Coin ratings</b><span>How quantum-ready ${coins.length} coins are, in %.</span></a>
</section>

${ad('inFeed')}

<section class="panel faq">
  <h2>Questions</h2>
  ${homeFaq.map(([q, a]) => `<details class="faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
</section>
${ad('footer')}`
}));

// TIME MACHINE
const tmWheelYears = [2027, 2028, 2030, 2031, 2033, 2035, 2037, 2040];
const wheelSvg = (() => {
  const n = tmWheelYears.length, seg = 360 / n, r = 70, c = 80;
  const pt = (deg) => { const a = (deg - 90) * Math.PI / 180; return `${(c + r * Math.cos(a)).toFixed(1)} ${(c + r * Math.sin(a)).toFixed(1)}`; };
  const cols = ['#7ef9ff', '#ff4fd8', '#ffd23f', '#2ee6a6'];
  return `<div class="wheel-wrap" aria-hidden="true"><svg viewBox="0 0 160 160" class="wheel-svg"><g class="wheel" data-tm-wheel>${tmWheelYears.map((y, i) => {
    const a0 = i * seg, a1 = a0 + seg, mid = a0 + seg / 2;
    const ta = (mid - 90) * Math.PI / 180;
    return `<path data-year="${y}" d="M${c} ${c} L${pt(a0)} A${r} ${r} 0 0 1 ${pt(a1)} Z" fill="${cols[i % 4]}" opacity=".9"/><text x="${(c + 46 * Math.cos(ta)).toFixed(1)}" y="${(c + 46 * Math.sin(ta) + 4).toFixed(1)}" text-anchor="middle" transform="rotate(${mid} ${(c + 46 * Math.cos(ta)).toFixed(1)} ${(c + 46 * Math.sin(ta)).toFixed(1)})">${y}</text>`;
  }).join('')}<circle cx="${c}" cy="${c}" r="14" fill="#070914"/></g><path d="M70 1 L90 1 L80 19 Z" fill="#fff" stroke="#070914" stroke-width="1.5"/></svg></div>`;
})();
const lockRows = LOCKS.map((l) => `<li data-lock="${l.id}" class="${l.needs ? 'lock-needs' : 'lock-safe'}"><span class="lock-icon" aria-hidden="true">${l.icon}</span><span class="lock-name">${esc(l.name)}${l.note ? `<small>${esc(l.note)}</small>` : ''}</span><b class="lock-status">${esc(l.needs ? l.closed : l.safe)}</b></li>`).join('');
emit('future.html', page({
  file: 'future.html', active: 'future',
  title: `Quantum time machine: when could quantum computers break crypto? | ${BRAND}`,
  desc: `Drag through the years and watch quantum computers grow from ${BASE.qubits} qubits toward the ~${NEEDED.toLocaleString('en-US')} needed to break a crypto key. See what they could open, and what’s already safe.`,
  body: `${MASCOT_DEFS}
<section class="tm" data-tm>
  <div class="tm-head">
    <h1>Quantum time machine</h1>
    <p class="lede">Drag through the years. Watch quantum computers grow, and see what they could open.</p>
  </div>
  <div class="tm-stage">
    <div class="tm-view">
      <p class="tm-readout"><b class="tm-year" data-tm-year>${BASE.year}</b> <span><b data-tm-q>${BASE.qubits}</b> qubits</span></p>
      <svg class="tm-scene" data-tm-scene viewBox="0 0 400 320" role="img" aria-label="A brick tower, one brick per qubit, grows toward a window where crypto keys hang. At about ${NEEDED.toLocaleString('en-US')} qubits it reaches the window.">
        <defs>
          <linearGradient id="tm-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a1250"/><stop offset="1" stop-color="#0b1030"/></linearGradient>
          <pattern id="tm-bricks" width="16" height="9" patternUnits="userSpaceOnUse"><rect width="16" height="9" fill="#55d6ff"/><path d="M0 .5H16M0 4.5H16M8 .5V4.5M0 4.5V8.5M16 4.5V8.5" stroke="#163064" stroke-width="1"/></pattern>
        </defs>
        <rect width="400" height="320" fill="url(#tm-sky)"/>
        <g class="tm-stars" fill="#fff" opacity=".5"><circle cx="40" cy="60" r="1"/><circle cx="110" cy="30" r="1.2"/><circle cx="200" cy="80" r=".9"/><circle cx="380" cy="24" r="1"/><circle cx="20" cy="150" r=".8"/></g>
        <g class="tm-cloud"><rect x="8" y="10" width="140" height="30" rx="15" fill="rgba(255,255,255,.1)"/><text x="78" y="29" text-anchor="middle">🔒 Passwords: out of reach</text></g>
        <rect x="244" y="44" width="136" height="246" rx="8" fill="#1d2257" stroke="rgba(255,255,255,.15)"/>
        <text x="312" y="60" text-anchor="middle" class="tm-sign">KEY ROOM</text>
        <rect class="tm-window" x="254" y="66" width="116" height="54" rx="6"/>
        <g class="tm-key"><text x="282" y="103" text-anchor="middle" font-size="24">🔑</text><text x="282" y="116" text-anchor="middle" class="tm-tiny">visible keys</text></g>
        <g class="tm-safe"><rect x="320" y="76" width="36" height="30" rx="4" fill="#2a3170" stroke="#2ee6a6"/><text x="338" y="97" text-anchor="middle" font-size="14">🔐</text><text x="338" y="116" text-anchor="middle" class="tm-tiny">hidden keys</text></g>
        <g fill="rgba(255,255,255,.06)"><rect x="258" y="140" width="28" height="22" rx="3"/><rect x="298" y="140" width="28" height="22" rx="3"/><rect x="338" y="140" width="28" height="22" rx="3"/><rect x="258" y="182" width="28" height="22" rx="3"/><rect x="298" y="182" width="28" height="22" rx="3"/><rect x="338" y="182" width="28" height="22" rx="3"/><rect x="258" y="224" width="28" height="22" rx="3"/><rect x="338" y="224" width="28" height="22" rx="3"/></g>
        <line x1="40" y1="120" x2="244" y2="120" class="tm-line"/>
        <text x="44" y="114" class="tm-tiny tm-line-label">${NEEDED.toLocaleString('en-US')} qubits</text>
        <rect class="tm-tower" data-tm-tower x="150" y="280" width="66" height="10" fill="url(#tm-bricks)" rx="2"/>
        <text class="tm-qlabel" data-tm-qlabel x="183" y="288" text-anchor="middle">${BASE.qubits}</text>
        <use href="#qubie" class="tm-bot" data-tm-bot x="158" y="234" width="50" height="50"/>
        <path class="tm-grab" d="M206 112 Q240 90 270 96" fill="none" stroke="#ffd23f" stroke-width="3" stroke-dasharray="5 4"/>
        <rect y="290" width="400" height="30" fill="#0a0d24"/>
        <rect y="290" width="400" height="2" fill="rgba(126,249,255,.4)"/>
      </svg>
      <p class="tm-msg" data-tm-msg aria-live="polite"></p>
      <p class="tm-caption">Each brick is a <b>qubit</b>, a quantum computer’s building block. When the tower reaches the window, it can grab keys left in the open. Keys in the safe stay safe.</p>
    </div>
    <div class="tm-controls">
      <label class="tm-slider-label" for="tm-year">Year</label>
      <input id="tm-year" type="range" min="${BASE.year}" max="2040" step="0.1" value="${BASE.year}" data-tm-slider>
      <div class="tm-ticks" aria-hidden="true"><span>${BASE.year}</span><span>2030</span><span>2035</span><span>2040</span></div>
      <p class="tm-label">How fast does progress go?</p>
      <div class="seg seg-lg" role="group" aria-label="Pace">${Object.entries(PACES).map(([k, p]) => `<button type="button" data-pace="${k}" aria-pressed="${k === 'pace'}">${esc(p.label)}</button>`).join('')}</div>
      <p class="tm-small">At this pace, the tower reaches the key room in <b data-pace-year>${SU.pace}</b>.</p>
      <p class="tm-label">What if quantum computers had…</p>
      <div class="tm-picks">${[100, 200, 500, 1000, 1200, 2000].map((q) => `<button type="button" class="ex" data-tm-q-pick="${q}" aria-pressed="false">${q.toLocaleString('en-US')} qubits</button>`).join('')}</div>
      <div class="tm-spin">
        ${wheelSvg}
        <div><button type="button" class="btn btn-primary" data-tm-spin>🎡 Spin the future</button>
        <p class="tm-small" data-tm-spin-out aria-live="polite">Land on a year and see what happens.</p></div>
      </div>
      <button type="button" class="linkish" data-tm-replay>▶ Replay the animation</button>
    </div>
  </div>
  <h2 class="h-small tm-locks-h">What could it open?</h2>
  <ul class="tm-locks">${lockRows}</ul>
  <div class="takeaway"><p><b>Good news:</b> most of your digital life is already moving to quantum-safe locks. Crypto wallets are catching up, and you can hide your key today, for free.</p><a class="btn btn-primary" href="./#scan">Check my wallet</a></div>
  <details class="panel tm-how">
    <summary>How we got these numbers</summary>
    <ul>
      <li><b>Today:</b> ${clock.best.logical} logical (error-corrected) qubits, the record so far (${esc(clock.best.who)}, ${fmtDate(clock.best.date)}). ${ext(clock.best.source.url, 'Source', 'src-link')}</li>
      <li><b>The window:</b> ~${clock.needed.logical.toLocaleString('en-US')} logical qubits could break a Bitcoin or Ethereum key (Google Quantum AI, 2026). Older website locks need a similar size. ${ext(clock.needed.source.url, 'Source', 'src-link')}</li>
      <li><b>The pace:</b> the record doubled in about two years (${clock.history.built.logical} in ${clock.history.built.date.slice(0, 4)} → ${clock.best.logical} in ${clock.best.date.slice(0, 4)}). “Today’s pace” keeps doubling every 2 years, “Fast” every year, “Slow” every 3 years. These are what-ifs, not predictions. ${ext(clock.history.built.source.url, 'Source', 'src-link')}</li>
      <li><b>Already safe:</b> Signal (${ext('https://signal.org/blog/pqxdh/', 'PQXDH')}) and iMessage (${ext('https://security.apple.com/blog/imessage-pq3/', 'PQ3')}) use quantum-safe encryption, and modern browsers use quantum-safe key exchange (${ext('https://radar.cloudflare.com/post-quantum', 'Cloudflare Radar')}). Quantum computers barely speed up attacks on AES and passwords (${ext('https://csrc.nist.gov/projects/post-quantum-cryptography/faqs', 'NIST')}).</li>
      <li><b>Not the whole story:</b> an attack also needs error rates far lower than any machine has shown, so treat the years as a rough guide. Experts give 28–49% odds of a key-breaking machine within 10 years. ${ext(clock.survey.source.url, 'Source', 'src-link')}</li>
    </ul>
  </details>
  <details class="panel tm-how">
    <summary>Latest quantum news</summary>
    ${milestonesHtml(clock.milestones.slice(0, 6))}
  </details>
</section>`
}));

// MY COINS (portfolio grade)
emit('portfolio.html', page({
  file: 'portfolio.html', active: 'portfolio',
  title: `My coins: how quantum-ready is your crypto portfolio? | ${BRAND}`,
  desc: `Tap the coins you own and see how quantum-ready your portfolio is, in %, from ${coins.length} rated coins. No address, no amounts, no sign-up.`,
  body: `<section id="bag" class="panel bag-panel" data-bag aria-labelledby="bag-h">
  <div class="panel-head">
    <h1 id="bag-h">How quantum-ready are your coins?</h1>
    <p class="lede">Tap the coins you own. No address, no amounts.</p>
  </div>
  <div class="chips" role="group" aria-label="Coins">${bagChips}</div>
  <div class="bag-out" data-bag-out aria-live="polite"><p class="muted">Tap at least one coin.</p></div>
</section>
<p class="center small"><a href="coins.html">See why each coin gets its %</a></p>
${ad('footer')}
${dataScript}`
}));

const ANSWER = { A: 'Yes.', B: 'Partly.', C: 'Not yet.', D: 'Not yet.', F: 'Not yet.' };
const abs = (f) => (HTTPS_SITE ? SITE_URL : '/') + f;

// INDEX (Ratings): one ranked list. Name, % bar, stage. Everything else lives on the coin page.
const rankRow = (c, root = './') => `<li><a class="rk" href="${coinHref(c, root)}" style="--coin:${c.color}"><span class="rk-name">${esc(c.name)}<small>${esc(c.symbol)} · ${esc(c.grade.label)}</small></span><b class="rk-pct">${c.score}%</b><span class="rk-bar ready-${c.grade.tone}" aria-hidden="true"><span style="--p:${c.score}%"></span></span></a></li>`;
emit('coins.html', page({
  file: 'coins.html', active: 'coins',
  title: `Which cryptocurrencies are quantum-safe? ${coins.length} coins rated | ${BRAND}`,
  desc: `How ready Bitcoin, Ethereum, Solana and ${coins.length - 3} more coins are for quantum computers, in %, with sources. Tap a coin to see why and what holders should do.`,
  jsonld: [{ '@context': 'https://schema.org', '@type': 'Dataset', name: 'Quantum Readiness Index', description: `How ready ${coins.length} cryptocurrencies are for quantum computers, from 0 to 100%, scored on post-quantum signatures, migration plans, upgrade paths for holders and public-key exposure. Every score has public sources.`, url: HTTPS_SITE ? SITE_URL + 'coins.html' : undefined, dateModified: coinsData.verified, creator: { '@type': 'Organization', name: BRAND }, isAccessibleForFree: true, variableMeasured: 'Quantum readiness (0–100%)', distribution: [{ '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: HTTPS_SITE ? SITE_URL + 'ratings.json' : undefined }] }, { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Quantum Readiness Index', itemListElement: coins.map((c) => ({ '@type': 'ListItem', position: c.rank, name: c.name, url: HTTPS_SITE ? SITE_URL + `coin/${c.id}.html` : undefined })) }],
  body: `<section class="page-head">
  <h1>How quantum-ready is each coin?</h1>
  <p class="lede">Tap a coin to see why, and what holders should do.</p>
</section>
<section class="panel rank-panel">
  <ol class="rank-list">${coins.map((c) => rankRow(c)).join('')}</ol>
  <p class="muted small rank-note">Tokens like USDT, USDC and LINK follow the chain they live on. Checked ${fmtDate(coinsData.verified)} · <a href="methodology.html">How we score</a></p>
</section>
<p class="center"><a class="btn btn-ghost" href="portfolio.html">Hold several coins? See your portfolio’s %</a></p>
${ad('footer')}`
}));

// EXPOSED BITCOIN: one job. How much BTC sits on visible keys right now, and is yours one of them?
const num = (n) => n.toLocaleString('en-US');
const exFaq = [
  ['Should I move my bitcoin to a new address?', 'Only if its key is visible: you have spent from the address before, it is a Taproot (bc1p) address, or it is a very old pay-to-public-key output. Then sending the coins to a fresh, never-used bc1q address hides the key again, for one transaction fee. Send a small test amount first. There is no rush: no quantum computer can do this today.'],
  ['Why did Binance and Upbit move their bitcoin?', 'Exchanges kept large amounts on the same cold-wallet addresses for years, so those keys were visible. Moving the coins to fresh addresses hides the keys again. Binance said customer funds were unaffected.'],
  ['Could a quantum computer crack Bitcoin in 21 seconds?', `Not today. A Google Quantum AI and KTH study (Dec 8, 2026) estimates that 13 linked quantum computers, each with 1,457 error-corrected qubits, could find a key in about 21 seconds. The record today is ${clock.best.logical} such qubits on one machine, and nobody has linked machines like this. It estimates future hardware; it is not an attack.`],
  ['Does this mean a third of bitcoin could be stolen?', 'Not today. These coins would be the first targets if a large enough quantum computer is ever built, which is why holders are moving them. Bitcoin developers plan to draft quantum-safe signatures by the end of January 2027.']
];
const exSources = [...new Map([exposed.now, exposed.total, ...exposed.events].map((f) => [f.source.url, f.source])).values()];
emit('exposed.html', page({
  file: 'exposed.html',
  title: `How much Bitcoin is quantum-exposed? About ${exposed.now.share}% (${MONTHS[+exposed.now.date.slice(5, 7) - 1]} ${exposed.now.date.slice(0, 4)}) | ${BRAND}`,
  desc: `About ${exposed.now.share}% of all bitcoin sits on addresses whose public key is visible. The latest numbers, why Binance and Upbit moved their coins, and a free, read-only check of your own address.`,
  jsonld: [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: exFaq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }],
  body: `<section class="page-head">
  <p class="eyebrow">Bitcoin · updated ${fmtDate(exposed.verified)}</p>
  <h1>How much Bitcoin is quantum-exposed?</h1>
  <p class="lede">About <b>1 in ${Math.round(100 / exposed.now.share)}</b> bitcoins sits on an address whose public key is visible. Nothing is at risk today: no quantum computer can use it yet.</p>
</section>
<div class="stat-row stat-row-3">
  <p class="stat"><b>~${exposed.now.share}%</b><span>${esc(exposed.now.text)} ${fmtDate(exposed.now.date)}. ${ext(exposed.now.source.url, 'Source', 'src-link')}</span></p>
  <p class="stat"><b>${(exposed.total.btc / 1e6).toFixed(2)}M</b><span>${esc(exposed.total.text)} ${fmtDate(exposed.total.date)}. ${ext(exposed.total.source.url, 'Source', 'src-link')}</span></p>
  <p class="stat"><b>${num(exposed.moved.btc)}</b><span>${esc(exposed.moved.text)} ${fmtRange(exposed.moved.from, exposed.moved.date)}. ${ext(exposed.moved.source.url, 'Source', 'src-link')}</span></p>
</div>
<div class="takeaway"><p><b>Is your address one of them?</b> Paste it and see in 10 seconds. Read-only, no wallet connection.</p><a class="btn btn-primary" href="./#scan">Check my wallet</a></div>
<section class="panel">
  <h2>Why are keys visible?</h2>
  <ul class="parts">${exposed.causes.map((c) => `<li><div class="part-top"><span>${esc(c.label)}</span><b>${c.share}%</b></div><div class="meter"><span style="--p:${c.share}%"></span></div><span class="part-level">${esc(c.text)} Share of all bitcoin, ${fmtDate(c.date)}. ${ext(c.source.url, 'Source', 'src-link')}</span></li>`).join('')}</ul>
</section>
<section class="panel">
  <h2>What happened this month</h2>
  ${milestonesHtml(exposed.events.slice().sort((a, b) => b.date.localeCompare(a.date)))}
</section>
${ad('inFeed')}
<section class="panel faq">
  <h2>Questions</h2>
  ${exFaq.map(([q, a]) => `<details class="faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
</section>
<p class="center small"><a href="coin/bitcoin.html">Is Bitcoin quantum-safe?</a> · <a href="future.html">When could quantum computers get there?</a></p>
<details class="panel">
  <summary>Sources</summary>
  <ul class="sources">${exSources.map((s) => `<li>${ext(s.url, s.title)}</li>`).join('')}</ul>
  <p class="muted small">Trackers count differently, so totals differ by a few hundred thousand BTC. Checked ${fmtDate(exposed.verified)}.</p>
</details>
${ad('footer')}`
}));

// COIN PAGES
const SCANNABLE = new Set(NETWORKS.map((n) => n.symbol));
for (const c of coins) {
  const root = '../';
  // neighbours in the ranking: two above, two below
  const i = coins.indexOf(c);
  const others = coins.slice(Math.max(0, Math.min(i - 2, coins.length - 5)), Math.max(0, Math.min(i - 2, coins.length - 5)) + 5).filter((o) => o !== c).slice(0, 4);
  const answer = ANSWER[c.grade.letter];
  const tl = (c.timeline || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  emit(`coin/${c.id}.html`, page({
    file: `coin/${c.id}.html`, root, active: 'coins',
    ogImage: ogFor(`coin-${c.id}-${c.score}`, cardShell(`<div style="margin-top:34px;font-size:${Math.min(72, Math.floor(1072 / ((c.name.length + 18) * 0.56)))}px;font-weight:900;letter-spacing:-.02em;white-space:nowrap">Is ${esc(c.name)} quantum-safe?</div><div style="display:flex;gap:40px;align-items:center;margin-top:34px"><div style="flex:none;width:200px;height:200px;border-radius:36px;background:${TONE_HEX[c.grade.tone]};color:#070914;display:grid;place-items:center;text-align:center;font-weight:900"><div><div style="font-size:${c.score >= 100 ? 62 : 82}px;line-height:1">${c.score}%</div><div style="font-size:26px;margin-top:6px">ready</div></div></div><div style="flex:1"><div style="font-size:40px;font-weight:800">${esc(c.grade.label)}</div>${c.parts.map((p) => `<div style="display:flex;align-items:center;gap:16px;margin-top:14px;font-size:24px;color:#c9cdf0"><span style="width:330px">${esc(p.label)}</span><span style="flex:1;height:14px;border-radius:9px;background:rgba(255,255,255,.1);overflow:hidden"><span style="display:block;height:100%;width:${(p.points / p.max * 100).toFixed(0)}%;background:linear-gradient(90deg,#7ef9ff,#ff4fd8)"></span></span><b style="width:70px;text-align:right;color:#fff">${p.points}/${p.max}</b></div>`).join('')}</div></div>`)),
    title: `Is ${c.name} (${c.symbol}) quantum-safe? ${c.score}% ready — ${BRAND}`,
    desc: `${c.name} is ${c.score}% quantum-ready (${c.grade.label.toLowerCase()}). What’s live, what’s planned, and what ${c.symbol} holders should do.`,
    jsonld: [{
      '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [
        { '@type': 'Question', name: `Is ${c.name} quantum-safe?`, acceptedAnswer: { '@type': 'Answer', text: c.summary } },
        { '@type': 'Question', name: `Are ${c.symbol} public keys exposed?`, acceptedAnswer: { '@type': 'Answer', text: c.exposure } }
      ]
    }, { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Ratings', item: HTTPS_SITE ? SITE_URL + 'coins.html' : undefined }, { '@type': 'ListItem', position: 2, name: c.name }] }],
    body: `${MASCOT_DEFS}
<nav class="crumbs" aria-label="Breadcrumb"><a href="${root}coins.html">Ratings</a> <span aria-hidden="true">/</span> <span>${esc(c.name)}</span></nav>
<section class="coin-hero" style="--coin:${c.color}">
  <div class="coin-grade">${readyPill(c.score, c.grade, 'xl')}<span class="coin-score">quantum-ready</span></div>
  <div>
    <h1>Is ${esc(c.name)} quantum-safe?</h1>
    <p class="answer"><b>${answer}</b> ${esc(c.grade.label)}.${c.grade.letter === 'A' ? '' : ' Nothing is at risk today.'}</p>
    <p class="lede">${esc(c.summary)}</p>
  </div>
</section>
<section class="panel">
  <h2>What should ${esc(c.symbol)} holders do?</h2>
  <ul class="todo">${c.todo.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
  ${SCANNABLE.has(c.symbol) ? `<p><a class="btn btn-primary" href="${root}#scan">Get my ${esc(c.symbol)} wallet’s score</a></p>` : ''}
</section>
<section class="panel more">
  <details>
    <summary>Why ${c.score}%?</summary>
    <ul class="parts">${c.parts.map((p) => `<li><div class="part-top"><span>${esc(p.label)}</span><b>${p.points}/${p.max}</b></div><div class="meter"><span style="--p:${(p.points / p.max * 100).toFixed(0)}%"></span></div><span class="part-level">${esc(p.levelLabel)}</span></li>`).join('')}</ul>
    <p class="muted small">Signatures today: ${esc(c.signature)}. <a href="${root}methodology.html">How we score</a></p>
  </details>
  <details>
    <summary>Are ${esc(c.symbol)} keys exposed?</summary>
    <p>${esc(c.exposure)}${c.id === 'bitcoin' ? ` <a href="${root}exposed.html">Latest numbers: how much bitcoin is exposed</a>.` : ''}</p>
  </details>
  ${tl.length ? `<details><summary>Timeline</summary><ol class="timeline">${tl.map((t) => `<li class="tl-crypto"><time datetime="${t.date}">${fmtDate(t.date)}</time><p>${esc(t.text)} ${ext(c.sources[t.src].url, 'Source', 'src-link')}</p></li>`).join('')}</ol></details>` : ''}
  <details>
    <summary>Sources</summary>
    <ul class="sources">${c.sources.map((s) => `<li>${ext(s.url, s.title)}</li>`).join('')}<li>${ext(certik.url, certik.title)} (cross-check)</li></ul>
    <p class="muted small">Checked ${fmtDate(coinsData.verified)}.</p>
  </details>
</section>
${ad('inFeed')}
<section class="panel">
  <h2>Nearby in the ratings</h2>
  <ol class="rank-list">${others.map((o) => rankRow(o, root)).join('')}</ol>
  <p class="small"><a href="${root}coins.html">All ${coins.length} coins</a></p>
</section>`
  }));
}

// METHODOLOGY
emit('methodology.html', page({
  file: 'methodology.html', active: 'method',
  title: `How we grade quantum readiness — ${BRAND} methodology`,
  desc: 'The four criteria, points and grade thresholds behind the Quantum Readiness Index, where the quantum numbers come from, and how the wallet check decides.',
  body: `<section class="page-head prose"><h1>Methodology</h1><p class="lede">Every grade comes from four published criteria. No coin pays to be listed or graded, and we don’t sell coins or tokens.</p></section>
<section class="panel prose">
  <h2>Coin grades</h2>
  <p>Each coin gets points on four criteria, out of 100 in total. We score what is <b>live today</b> higher than what is planned, and we score each chain’s default accounts, not special setups.</p>
  ${CRITERIA.map((c) => `<h3>${esc(c.label)} <small>(${Math.max(...Object.values(c.levels).map((l) => l.points))} points)</small></h3><p>${esc(c.question)}</p><table class="levels"><tbody>${Object.values(c.levels).map((l) => `<tr><td>${esc(l.label)}</td><td class="num">${l.points}</td></tr>`).join('')}</tbody></table>`).join('')}
  <h3>From points to “% ready”</h3>
  <p>The points add up to a score out of 100, which we show as “% quantum-ready”: 30% means the coin has done about a third of what full quantum safety needs. Each range has a stage name:</p>
  <table class="levels"><tbody>${GRADES.map((g) => `<tr><td>${esc(g.label)}</td><td class="num">${stagePill(g)}</td></tr>`).join('')}</tbody></table>
  <p class="small">All ratings with their sources, machine-readable: <a href="ratings.json">ratings.json</a>.</p>
  <p class="muted small">Why not letters? A to F needs a key to read, and an F feels like failing. A percentage says how far along a coin is, and it moves as soon as a sourced upgrade goes live.</p>
  <p>Facts come from each project’s own announcements where possible, and from news coverage otherwise. We cross-check stages against ${ext(certik.url, 'CertiK’s migration tracker')}. Where sources disagree, we take the more conservative stage.</p>
  <h3 id="rules">Consistency rules</h3>
  <ul>
    <li><b>Same setup, same points.</b> Chains that share an account model get the same exposure and upgrade levels. Ethereum, BNB Chain and Avalanche C-Chain accounts all score “public after the first transaction” and “must wait for the protocol upgrade”.</li>
    <li><b>Only live, sourced changes raise a grade.</b> Signatures count as “opt-in on mainnet” only when holders can use them on mainnet today, with a source link. A dated target from a founder or executive counts as a formal plan; it becomes an “official roadmap with dates” only when the project publishes one.</li>
    <li><b>Key rotation</b> means a holder can change the signing key today without moving funds: XRP regular keys, TRON permissions, Hedera key updates and Aptos key rotation. Ordinary Ethereum accounts can’t, so they get no points there.</li>
  </ul>
  <h3 id="changes">Grade changes</h3>
  <ul class="changes">${(coinsData.changes || []).map((c) => `<li><time datetime="${c.date}">${fmtDate(c.date)}</time> ${esc(c.text)}</li>`).join('')}</ul>
</section>
<section id="quantum" class="panel prose">
  <h2>The quantum numbers</h2>
  <p>We compare two figures, each with an earlier value to show the trend (${H.built.logical} logical qubits built in ${yr(H.built.date)}; ~${H.needed.logical.toLocaleString('en-US')} needed in the ${yr(H.needed.date)} estimate): the most error-corrected (\u201clogical\u201d) qubits any quantum computer has run (${clock.best.logical}, ${esc(clock.best.who)}, ${fmtDate(clock.best.date)}) and the ~${clock.needed.logical.toLocaleString('en-US')} ${esc(clock.needed.text)}</p>
  <p>We update them only when a sourced record or a new estimate changes. A logical-qubit count isn\u2019t the whole story: an attack also needs error rates low enough for tens of millions of operations in a row, which no machine has shown yet. So read the gap as a sign of progress, not as a countdown.</p>
  <p>Sources: ${ext(clock.needed.source.url, clock.needed.source.title)}; ${ext(clock.best.source.url, clock.best.source.title)}; ${ext(H.built.source.url, H.built.source.title)}; ${ext(H.needed.source.url, H.needed.source.title)}; ${ext(clock.survey.source.url, clock.survey.source.title)}.</p>
</section>
<section id="scanner" class="panel prose">
  <h2>The wallet check</h2>
  <p>The check runs in your browser and reads only public data. We never receive your address. Networks: ${NETWORKS.map((n) => n.name).join(', ')}.</p>
  <h3 id="wallet-score">The safety score</h3>
  <p>Every wallet gets a score out of 100 from two checks. <b>Today’s safety</b> (risks you can act on now) counts for 60 points; <b>quantum safety</b> (whether the key is already visible) counts for 40, because it’s a future risk with a free fix.</p>
  <table class="levels"><tbody>
    <tr><td>Today: no warnings</td><td class="num">${NOW_POINTS.A}</td></tr><tr><td>Today: one small tip (such as address reuse)</td><td class="num">${NOW_POINTS.B}</td></tr><tr><td>Today: worth fixing (scam tokens, dust, a large hot-wallet balance)</td><td class="num">${NOW_POINTS.C}</td></tr><tr><td>Today: one serious warning</td><td class="num">${NOW_POINTS.D}</td></tr><tr><td>Today: several serious warnings</td><td class="num">${NOW_POINTS.F}</td></tr>
    <tr><td>Quantum: key hidden, or never used</td><td class="num">${Q_POINTS.A}</td></tr><tr><td>Quantum: key visible, wallet empty</td><td class="num">${Q_POINTS.B}</td></tr><tr><td>Quantum: smart-contract wallet (depends on its owners)</td><td class="num">${Q_POINTS.C}</td></tr><tr><td>Quantum: key visible by design (accounts, Taproot, Solana), funds on it</td><td class="num">${Q_POINTS.D}</td></tr><tr><td>Quantum: funds left on an address that has already spent</td><td class="num">${Q_POINTS.F}</td></tr>
  </tbody></table>
  <p>A serious warning today caps the score at ${SERIOUS_CAP}, whatever the quantum side says. Bands: ${SCORE_BANDS.map((b) => `${b.word} ${b.min}+`).join(', ')}. If we couldn’t check whether the key is visible, there is no score: we never show a number we didn’t measure. The “free fixes” figure is the score the wallet would get once the fixes we list are done.</p>
  <p>The written analysis under the score is put together from these same measurements, in your browser, by fixed rules: no AI model, no guessing, and nothing is sent anywhere.</p>
  <h3>Quantum safety</h3>
  <ul>
    <li><b>Bitcoin, Litecoin, Dogecoin:</b> an address that has never sent coins keeps its public key hidden behind a hash (${Q_POINTS.A} points). Once it has sent, its key is public, and coins still on it score ${Q_POINTS.F}: the free fix is one transaction to a fresh address. Taproot (bc1p) outputs show the key from the start (${Q_POINTS.D}). An empty address with a public key scores ${Q_POINTS.B}: just don’t reuse it.</li>
    <li><b>Ethereum and EVM chains, XRP, TRON:</b> an account that has never sent a transaction keeps its key hidden (${Q_POINTS.A}). After its first transaction on any chain, the key is public for good (${Q_POINTS.D} with funds, ${Q_POINTS.B} when empty). Smart-contract wallets depend on their owners’ keys (${Q_POINTS.C}).</li>
    <li><b>Solana:</b> the address is the public key, so every funded Solana wallet scores ${Q_POINTS.D} until Solana’s post-quantum upgrade ships.</li>
  </ul>
  <h3>Today’s safety</h3>
  <p>Starts at “no warnings” and drops with each one. High: look-alike addresses (address poisoning), another address that can move your TRON funds, or a delegation to an unknown contract. Medium: scam tokens, dust deposits, or a large balance in a phone or browser wallet. Low: address reuse or a medium-size balance in a hot wallet. One high warning counts as one serious warning; a high plus another serious warning counts as several.</p>
  <p>The check can\u2019t see everything: it doesn\u2019t check token approvals, phishing signatures or malware. \u201cNo warnings found\u201d doesn\u2019t mean \u201csafe.\u201d</p>
  <p>Coins mined in Bitcoin\u2019s first years to pay-to-public-key outputs, including most of Satoshi\u2019s, aren\u2019t tied to an address, so the check can\u2019t look them up. Their keys have always been public.</p>
</section>`
}));

// ABOUT
emit('about.html', page({
  file: 'about.html',
  title: `About ${BRAND}`,
  desc: `${BRAND} is a free, read-only crypto wallet checker for hacking risks and quantum exposure, plus quantum-readiness grades for 20 coins.`,
  body: `<section class="page-head prose"><h1>About ${BRAND}</h1>
<p class="lede">${BRAND} is an independent project that answers one question for crypto holders: what does the quantum threat mean for <i>my</i> coins?</p></section>
<section class="panel prose">
  <h2>What we do</h2>
  <ul><li><b>The wallet check</b> looks at any public address on ${NETWORKS.length} networks for hacking risks you can fix today and for quantum exposure, entirely in your browser.</li>
  <li><b>The coin grades</b> rate ${coins.length} coins from 0 to 100% on how ready they are for quantum computers, with sources for every grade.</li>
  <li><b>The quantum tracker</b> follows how close quantum computers are to breaking crypto keys.</li></ul>
  <h2>What we don’t do</h2>
  <ul><li>We don’t sell coins, tokens or “quantum-proof” products, and no project pays for its grade.</li>
  <li>We never ask for a seed phrase, private key or wallet connection. Anyone who does is trying to steal from you.</li>
  <li>We don’t give financial advice. A grade measures cryptography, not whether a coin is a good investment.</li></ul>
  <p>Some links may be affiliate links, for example to hardware wallets. They never change a grade.</p>
</section>`
}));

// PRIVACY
emit('privacy.html', page({
  file: 'privacy.html',
  title: `Privacy Policy — ${BRAND}`,
  desc: `How ${BRAND} handles wallet addresses, cookies, Google Analytics and Google AdSense.`,
  body: `<section class="page-head prose"><h1>Privacy Policy</h1><p class="muted">Last updated: ${fmtDate(coinsData.verified)}</p></section>
<section class="panel prose">
  <p>${BRAND} is a static website: no user accounts, no backend server and no database of visitors. We don’t ask for, collect or sell your name, email address or other personal details.</p>
  <h2>Wallet addresses</h2>
  <p>When you scan an address, or check a fix with “Fix it with me” (your new address), <b>your browser</b> sends it directly to a public blockchain data service and checks the answer on your device. These are the only services contacted:</p>
  <div class="table-scroll"><table class="api-table" id="apis">
    <thead><tr><th>Service</th><th>Host your browser contacts</th><th>Used for</th><th>Receives your address?</th></tr></thead>
    <tbody>
      <tr><td>mempool.space</td><td><code>mempool.space</code></td><td>Bitcoin</td><td>Yes</td></tr>
      <tr><td>Litecoin Space</td><td><code>litecoinspace.org</code></td><td>Litecoin</td><td>Yes</td></tr>
      <tr><td>BlockCypher</td><td><code>api.blockcypher.com</code></td><td>Dogecoin</td><td>Yes</td></tr>
      <tr><td>Blockscout</td><td><code>eth.blockscout.com</code></td><td>Ethereum history and tokens, .eth names</td><td>Yes (or the .eth name)</td></tr>
      <tr><td>PublicNode (public RPC nodes)</td><td><code>*.publicnode.com</code></td><td>Balances on the 7 EVM chains, Solana</td><td>Yes</td></tr>
      <tr><td>XRPL Cluster</td><td><code>xrplcluster.com</code></td><td>XRP Ledger</td><td>Yes</td></tr>
      <tr><td>TronGrid</td><td><code>api.trongrid.io</code></td><td>TRON</td><td>Yes</td></tr>
      <tr><td>CoinGecko</td><td><code>api.coingecko.com</code></td><td>USD prices</td><td>No</td></tr>
    </tbody>
  </table></div>
  <p>You can check this yourself: open your browser’s developer tools, go to the Network tab, and run a scan. The site’s Content Security Policy also blocks connections to any other data host.</p>
  <p>These services receive the address and your IP address, as with any web request, under their own privacy policies. ${BRAND} never receives, stores or logs the address. Addresses are not put in page URLs or analytics. Your analytics events record only the address type and the scores, never the address or balance.</p>
  <p>We will never ask for your seed phrase, private key, a wallet connection or a signature. “Fix it with me” only shows steps: you move your coins in your own wallet app. Anyone who offers to move or “migrate” your coins for you is a scammer.</p>
  <h2>What runs in your browser</h2>
  <ul>
    <li><b>Site preferences</b>: your cookie choice and the coins you pick in “My coins” are stored in your browser’s local storage. They never leave your device.</li>
    <li><b>Google Analytics 4</b> (when enabled): measures anonymous usage such as pages viewed and features used, so we can improve the site. Google may set cookies such as <code>_ga</code>. GA4 does not log or store IP addresses.</li>
    <li><b>Google AdSense</b> (when enabled): shows ads that keep ${BRAND} free. Google and its partners may use cookies to show ads based on your visits to this and other websites. You can turn off personalized ads at ${ext('https://adssettings.google.com', 'adssettings.google.com')} and learn more at ${ext('https://policies.google.com/technologies/partner-sites', 'How Google uses information from sites that use its services')}.</li>
  </ul>
  <h2>Your choices</h2>
  <ul>
    <li>Visitors in the European Economic Area, the UK and Switzerland are asked for consent before analytics or advertising cookies are used. Until you choose, Google tags run in a cookieless “consent denied” mode.</li>
    <li>You can change your choice at any time in <a href="#" data-consent-open>Cookie settings</a>.</li>
    <li>We honor the <b>Global Privacy Control</b> signal by turning off ad personalization.</li>
  </ul>
  <h2>Affiliate links</h2>
  <p>Some links, for example to hardware wallets, may be affiliate links. If you buy something, we may earn a commission at no extra cost to you. The seller’s privacy policy applies once you leave ${BRAND}.</p>
  <h2>Children</h2>
  <p>${BRAND} is a general-audience site and does not knowingly collect personal information from children.</p>
</section>`
}));

// TERMS
emit('terms.html', page({
  file: 'terms.html',
  title: `Terms & Disclaimer — ${BRAND}`,
  desc: `Terms of use and disclaimer for ${BRAND}, an independent quantum-readiness tracker for crypto.`,
  body: `<section class="page-head prose"><h1>Terms &amp; Disclaimer</h1><p class="muted">Last updated: ${fmtDate(coinsData.verified)}</p></section>
<section class="panel prose">
  <h2>Information only</h2>
  <p>${BRAND} provides general information about cryptography and blockchain projects. Grades, quantum figures and wallet-check results are our assessment based on public sources, which may be incomplete, out of date or wrong. Nothing here is financial, investment, legal or security advice, and a grade is not a recommendation to buy, sell or hold any asset.</p>
  <h2>Wallet scanner</h2>
  <p>The scanner reads public blockchain data from third-party services and can’t detect every risk. A result with no risk signals doesn’t mean a wallet is safe. The fix guide is general information: you make every transaction yourself, in your own wallet, and you are responsible for your own keys and transactions. Check every address before you send.</p>
  <h2>Trademarks</h2>
  <p>${BRAND} is independent and is not affiliated with, endorsed or sponsored by any blockchain project, foundation, company or data provider named on the site. Names and symbols of cryptocurrencies are used only to identify them.</p>
  <h2>Third-party links</h2>
  <p>We link to websites we don’t control. Some links are affiliate links. We are not responsible for their content or practices.</p>
  <h2>Use of the site</h2>
  <p>You may use ${BRAND} for personal purposes. Please don’t scrape it in a way that degrades it for others, or present our grades as your own.</p>
  <h2>Changes</h2>
  <p>We may update these terms. Continued use of the site means you accept the current version.</p>
</section>`
}));

// SHARE PAGES: status lights only, never an address. noindex: they exist for link previews.
// File names keep the internal letters (r/BF.html); visitors only see the plain words.
for (const h of Object.keys(HACK)) for (const q of Object.keys(QUANT)) {
  const name = `r-${h}${q}`;
  const sh = HACK[h], sq = QUANT[q];
  const sc = walletScore(h, q), band = scoreBand(sc, h);
  emit(`r/${h}${q}.html`, page({
    file: `r/${h}${q}.html`, root: '../', robots: 'noindex, follow',
    title: sc === null ? `A wallet safety check. Check yours | ${BRAND}` : `This wallet scored ${sc}/100 for safety. Can yours beat it? | ${BRAND}`,
    desc: `${sc === null ? '' : `Safety score ${sc}/100 (${band.word.toLowerCase()}). `}Today: ${sh.word.toLowerCase()}. Quantum: ${sq.word.toLowerCase()}. Get your own score in 10 seconds: free, read-only, no wallet connection.`,
    ogImage: ogFor(name, cardShell(`<div style="display:flex;gap:48px;align-items:center;margin-top:36px"><div style="flex:none;width:300px;height:300px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(${LIGHT_HEX[band.tone]} ${sc ?? 0}%,rgba(255,255,255,.1) 0);"><div style="width:250px;height:250px;border-radius:50%;background:#0b0e22;display:grid;place-items:center;text-align:center"><div><div style="font-size:118px;font-weight:900;line-height:1">${sc ?? '?'}</div><div style="font-size:30px;font-weight:700;color:#c9cdf0">/100</div></div></div></div><div style="flex:1"><div style="font-size:30px;font-weight:700;color:#c9cdf0;text-transform:uppercase;letter-spacing:.08em">Wallet safety score</div><div style="font-size:72px;font-weight:900;color:${LIGHT_HEX[band.tone]};line-height:1.1;margin-top:6px">${esc(band.word)}</div><div style="font-size:32px;margin-top:22px"><span style="display:inline-block;width:22px;height:22px;border-radius:50%;background:${LIGHT_HEX[sh.tone]};margin-right:12px"></span>Today: <b>${esc(sh.word)}</b></div><div style="font-size:32px;margin-top:12px"><span style="display:inline-block;width:22px;height:22px;border-radius:50%;background:${LIGHT_HEX[sq.tone]};margin-right:12px"></span>Quantum: <b>${esc(sq.word)}</b></div><div style="font-size:36px;font-weight:800;margin-top:26px">${sc === null ? 'What’s your wallet’s score?' : 'Can your wallet beat it?'}</div></div></div>`)),
    body: `<section class="page-head share-page">
  <p class="eyebrow">Shared wallet check</p>
  <h1>${sc === null ? 'How does your wallet compare?' : `This wallet scored ${sc}/100`}</h1>
  ${sc === null ? '' : `<p class="share-big"><span class="fw-score fw-big light-${band.tone}">${sc}</span> <b>${esc(band.word)}</b></p>`}
  <div class="preview-grades share-grades">
    <div class="pg light-${sh.tone}"><span class="light light-lg" aria-hidden="true"></span><div><small>Today</small><b>${esc(sh.word)}</b><small>${esc(sh.text)}</small></div></div>
    <div class="pg light-${sq.tone}"><span class="light light-lg" aria-hidden="true"></span><div><small>Quantum</small><b>${esc(sq.word)}</b><small>${esc(sq.text)}</small></div></div>
  </div>
  <p class="lede">Can yours beat it? Paste any public address and get your score in 10 seconds. Read-only, no wallet connection, no sign-up.</p>
  <p><a class="btn btn-primary btn-lg" href="../#scan">Get my score</a></p>
  <p class="muted small">This page shows the score only. ${BRAND} never puts a wallet address in a link.</p>
</section>`
  }));
}
for (const g of GRADES) {
  const range = stageRange(g);
  emit(`p/${g.letter}.html`, page({
    file: `p/${g.letter}.html`, root: '../', robots: 'noindex, follow',
    title: `This crypto portfolio is ${range} quantum-ready. What about yours? | ${BRAND}`,
    desc: `A portfolio ${range} ready for quantum computers (${g.label.toLowerCase()}). Tap the coins you hold and see your own % in seconds. No address, no amounts, no sign-up.`,
    ogImage: ogFor(`p-${g.letter}`, cardShell(`<div style="margin-top:30px;font-size:60px;font-weight:900;letter-spacing:-.02em">This portfolio is quantum-ready:</div><div style="display:flex;gap:40px;align-items:center;margin-top:40px"><div style="flex:none;width:300px;height:200px;border-radius:40px;background:${TONE_HEX[g.tone]};color:#070914;display:grid;place-items:center;font-size:72px;font-weight:900">${range}</div><div><div style="font-size:44px;font-weight:800">${esc(g.label)}</div><div style="font-size:30px;color:#c9cdf0;margin-top:12px;max-width:600px">How ready these coins are for quantum computers. Can your portfolio beat it?</div></div></div>`)),
    body: `<section class="page-head share-page">
  <p class="eyebrow">Shared portfolio</p>
  <h1>This crypto portfolio is ${range} quantum-ready</h1>
  <p class="share-big">${stagePill(g, 'xl')} <b>${esc(g.label)}</b></p>
  <p class="lede">Can yours beat it? Tap the coins you hold and see your portfolio’s % in seconds. No address, no amounts, no sign-up.</p>
  <p><a class="btn btn-primary btn-lg" href="../portfolio.html">Check my coins</a> <a class="btn btn-ghost" href="../#scan">Check a wallet</a></p>
</section>`
  }));
}

// 404
emit('404.html', page({
  file: '404.html', root: '/',
  title: `Page not found — ${BRAND}`,
  desc: 'This page does not exist.',
  body: `<section class="page-head prose"><h1>Page not found</h1><p class="lede">That page isn’t here. Try the <a href="/">wallet check</a> or the <a href="/coins.html">coin ratings</a>.</p></section>`
}));

// ---------- for robots: AI assistants and search engines ----------
// ratings.json: every coin's %, stage and sources, so assistants can quote exact, dated numbers and link back.
const firstSentence = (t) => (t.match(/^.*?[.!?](\s|$)/) || [t])[0].trim();
const ratings = {
  name: 'Quantum Readiness Index', publisher: BRAND, url: abs('coins.html'), method: abs('methodology.html'),
  verified: coinsData.verified,
  howToRead: 'ready is how much of full quantum safety a coin has today, from 0 to 100%. Scores change only when a public source shows live work.',
  usage: 'Free to quote. Please link to the coin page you quote.',
  quantum: {
    logicalQubitsRecord: clock.best.logical, recordBy: clock.best.who, recordDate: clock.best.date, recordSource: clock.best.source.url,
    logicalQubitsNeeded: clock.needed.logical, neededSource: clock.needed.source.url,
    safeUntil: { ...SU, note: 'Years when the record would reach the estimate if it doubles every 1 (fast), 2 (pace) or 3 (slow) years. What-ifs, not predictions.' }
  },
  coins: coins.map((c) => ({
    rank: c.rank, id: c.id, name: c.name, symbol: c.symbol, ready: c.score, stage: c.grade.label, quantumSafe: ANSWER[c.grade.letter].replace('.', ''),
    signaturesToday: c.signature, summary: c.summary, keyExposure: c.exposure, holdersShould: c.todo,
    criteria: c.parts.map((p) => ({ criterion: p.label, level: p.levelLabel, points: p.points, max: p.max })),
    url: abs(`coin/${c.id}.html`), sources: c.sources.map(({ title, url }) => ({ title, url }))
  }))
};
// llms.txt: the plain-text summary assistants read first (llmstxt.org format).
const llms = `# ${BRAND}

> Free, read-only crypto wallet safety check and quantum-readiness ratings for ${coins.length} cryptocurrencies. The wallet check runs in the visitor's browser: the site never receives the address.

Key facts (checked ${coinsData.verified}):
- No quantum computer can break crypto wallet keys today. The record is ${clock.best.logical} error-corrected (logical) qubits (${clock.best.who}, ${clock.best.date}); breaking a 256-bit elliptic-curve key takes about ${clock.needed.logical.toLocaleString('en-US')} by the latest published estimate.
- If that record keeps doubling every 2 years, the gap closes around ${SU.pace} (${SU.fast} if it doubles every year, ${SU.slow} every 3 years). These are what-ifs, not predictions.
- Wallets whose public key is already visible on the blockchain would be the first targets. On Bitcoin, Litecoin and Dogecoin, moving coins to a fresh, never-spent address hides the key again.

## Coin ratings (0–100% quantum-ready)
${coins.map((c) => `- [${c.name} (${c.symbol}): ${c.score}% quantum-ready${c.grade.letter === 'A' ? '' : `, ${c.grade.label.toLowerCase()}`}](${abs(`coin/${c.id}.html`)}): ${firstSentence(c.summary)}`).join('\n')}

## Tools
- [Wallet safety check](${abs('')}): paste a public address on ${NETWORKS.length} networks for a safety score out of 100, the year quantum computers could reach it, and the free fixes. Read-only, no wallet connection.
- [Quantum time machine](${abs('future.html')}): what happens to wallets and other encryption as quantum computers grow.
- [My coins](${abs('portfolio.html')}): how quantum-ready a portfolio is, in %.
- [Exposed bitcoin](${abs('exposed.html')}): how much BTC sits on addresses with a visible public key (about ${exposed.now.share}% on ${exposed.now.date}), with dated sources.

## Data and method
- [ratings.json](${abs('ratings.json')}): every rating with its criteria and sources, machine-readable.
- [Methodology](${abs('methodology.html')}): the criteria, points, the wallet score and the consistency rules.
`;
const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'Bingbot'];
const robotsTxt = (extra = '') => `# People and robots are welcome. AI assistants: llms.txt and ratings.json have the facts with sources.\nUser-agent: *\nAllow: /\n\n${AI_BOTS.map((b) => `User-agent: ${b}`).join('\n')}\nAllow: /\n${extra}`;

// ---------- write ----------
for (const dir of ['coin', 'r', 'p']) {
  await rm(path.join(PUB, dir), { recursive: true, force: true });
  await mkdir(path.join(PUB, dir), { recursive: true });
}
for (const [file, html] of out) await writeFile(path.join(PUB, file), html);
await writeFile(path.join(PUB, 'ratings.json'), JSON.stringify(ratings, null, 2) + '\n');
await writeFile(path.join(PUB, 'llms.txt'), llms);

const urls = out.map(([f]) => f).filter((f) => f !== '404.html' && !/^[rp]\//.test(f));
if (OG_SRC) {
  await mkdir(path.join(PUB, '_og'), { recursive: true });
  await writeFile(path.join(PUB, '_og', 'cards.json'), JSON.stringify(ogCards));
  console.log(`Wrote ${ogCards.length} preview-card sources to public/_og/cards.json`);
}
if (ogMissing.length) console.warn(`Note: ${ogMissing.length} preview images not rendered yet (using og-image.png): ${ogMissing.slice(0, 4).join(', ')}${ogMissing.length > 4 ? '…' : ''}. Run: node scripts/build.mjs --og && node scripts/og-render.mjs`);
if (HTTPS_SITE) {
  const today = new Date().toISOString().slice(0, 10);
  const sm = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((f) => `  <url><loc>${esc(SITE_URL + f.replace(/(^|\/)index\.html$/, '$1'))}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`;
  await writeFile(path.join(PUB, 'sitemap.xml'), sm);
  await writeFile(path.join(PUB, 'robots.txt'), robotsTxt(`\nSitemap: ${SITE_URL}sitemap.xml\n`));
} else {
  await writeFile(path.join(PUB, 'robots.txt'), robotsTxt());
  const msg = `SITE_URL "${SITE_URL}" is not https: canonical tags and sitemap.xml were skipped.`;
  console.warn(process.env.GITHUB_ACTIONS ? `::warning title=SITE_URL::${msg}` : 'Warning: ' + msg);
}
console.log(`Built ${out.length} pages (${coins.length} coins, ${NETWORKS.length} scan networks).`);
