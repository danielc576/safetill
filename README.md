# SafeTill

**SafeTill: a free 10-second crypto wallet safety check. Paste any public address (13 networks) and get two traffic lights in plain words: **Today** (🟢 All clear / 🟡 Worth fixing / 🔴 Act now) and **Quantum** (🟢 Key hidden / 🟡 Key visible: fix before ~2033). Coins are rated in “% quantum-ready”. Read-only: no wallet connection, no sign-up, and the address never reaches us.**

Static site (GitHub Pages), no backend, zero runtime dependencies.

## Positioning

| | |
|---|---|
| **Audience** | Crypto holders worried by the quantum headlines (BIP-360, "6–7M BTC exposed", Google/IonQ qubit estimates). Hang out on r/Bitcoin, r/CryptoCurrency, r/ethereum, coin subreddits, Crypto Twitter/X, Telegram, YouTube crypto explainers. |
| **Hook (3 s)** | "Is your crypto wallet safe?" with one big address box and a "Check my wallet" button. Badges: Free / No sign-up / No wallet connection. A sample result (B / F) beside it shows what you get. |
| **Twist** | Two lights for one address: **Today's hack safety** (address poisoning, phishing airdrops, dust, risky EIP-7702 delegation, hot-wallet size) and **Quantum safety** (is the public key on-chain?). Competitors (BitGo, CertiK, qrindex, Cyber Kendra) do one or the other. None combine an index with an address check, and none give you something to share. |
| **Networks** | Bitcoin, Ethereum (plus .eth names), Solana, XRP Ledger, BNB Chain, Base, Arbitrum, Optimism, Polygon, Avalanche C-Chain, TRON, Litecoin, Dogecoin. The network is detected from the address; one 0x address is checked on all 7 EVM chains at once. |
| **Core loop** | Land → paste an address (or try a famous wallet) → two lights + what to do → share card → coin page → coin grades. |
| **Share artifact** | A 1200×630 PNG card: "My Bitcoin wallet: B / F" or "My crypto bag: D". **It never shows an address or an amount.** Web Share on mobile, download + copied caption elsewhere. |
| **Return reason** | Re-check after moving funds; the quantum numbers (best qubit record vs. qubits needed) update when a sourced record or estimate changes; the index is re-verified as projects ship (Solana's Mar 31, 2027 target, Bitcoin's January 2027 scheme draft, Ethereum's 2027 target…). |
| **Money path** | AdSense (finance/crypto pays well per visit) + one honest affiliate: a hardware wallet, shown only when the scan finds a large balance in a hot wallet (`config.js → affiliates.hardwareWallet`). No paid listings, ever: credibility is the moat. |
| **SEO surface** | `/coin/<id>.html` per coin ("Is Solana quantum-safe?"), the index, the methodology, FAQ JSON-LD. Next: one page per Bitcoin address type, famous wallets, more coins. |

## Pages

- `/` wallet check: paste an address and watch the check run step by step, then get a **safety score out of 100**, the "quantum-safe until ~2033" year, a written analysis of that wallet, the free fixes ("↑ 100 with two free fixes"), follow-up questions to tap and the share row. The full report is one click away. Beside the form: famous wallets with their scores (re-scored daily).
- `/future.html` quantum time machine: a brick tower (one brick per qubit) grows toward the "key room" window (~1,200 qubits). It has a year slider, three paces, what-if sizes (100 to 2,000 qubits) and a "spin the future" wheel. It also shows what is already safe (Signal, iMessage, browsers, AES).
- `/portfolio.html` my coins: a weighted “% quantum-ready” for the portfolio.
- `/coins.html` coin ratings (% ready), `/coin/<id>.html` coin pages.

## How it works

- `data/coins.json` holds the hand-curated facts, with sources and dates for every coin. `data/clock.json` holds the quantum numbers (best logical-qubit record, qubits needed, expert survey) and the news milestones.
- `public/assets/js/scoring.js` holds the criteria, points and grade thresholds. Both the build and the browser import it, so the grades can't drift apart. The method is published on `methodology.html`.
- `scripts/build.mjs` validates the data (https URLs, dates, levels, source indexes) and writes every HTML page, `sitemap.xml` and `robots.txt`. Generated pages are gitignored.
- **Scanner** (`scan.js`): the visitor's browser calls public APIs directly:
  - Bitcoin: `mempool.space`. Litecoin: `litecoinspace.org`. Dogecoin: `api.blockcypher.com`.
  - EVM: `eth.blockscout.com` (history, tokens, ENS names) and `*.publicnode.com` RPC for the 7 EVM chains.
  - Solana: `solana-rpc.publicnode.com`. XRP: `xrplcluster.com`. TRON: `api.trongrid.io`. Prices: `api.coingecko.com`.
  - All send CORS `*`, verified Dec 2026. The address never reaches us and never goes into URLs or analytics.
  - A failed or rate-limited lookup shows "?" (couldn't check), never a good grade or a score.
- **Score** (`status.js`): today's safety counts for 60 points, quantum safety for 40, and a serious warning caps the total at 45. It's a pure function of the two checks, so a share page shows exactly the scanner's number.
- **Analyst** (`analyst.js`): writes the analysis, the follow-up answers and the progress lines from the measured facts, with fixed rules in the browser. No AI model, no network call, and the same wallet always gets the same words. Tested in `test-address.mjs`.
- **Fix it with me** (`fix.js`): when a free fix exists (Bitcoin, Litecoin, Dogecoin, EVM savings), a guided panel walks through moving the coins to a fresh address in the person's own wallet app, then checks the new address live (key hidden, coins arrived, old address empty) and shows the new score with a "64 → 100" share card. Read-only: no wallet connection, no signing. The new address follows the same privacy rules as the first one.
- **Famous wallets** (`data/famous.json`): `scripts/refresh-famous.mjs` re-scores them with the same scanner in Node. The deploy workflow runs it daily at 05:17 UTC before the build; if a lookup fails, the committed score stays.
- `address.js` validates base58check, bech32 and bech32m checksums before any request, and refuses seed phrases, private keys and xpubs with a warning.

```
node scripts/test-address.mjs   # parser + scoring tests
node scripts/build.mjs          # SITE_URL=https://safetill.xyz/ for canonical + sitemap
node scripts/serve.mjs 8080     # preview at http://localhost:8080
```

### Share links and preview images
Every share button links to a static share page: `r/BF.html` for a wallet scan (the file name keeps the internal letters; the page shows the two lights), `p/D.html` for a portfolio (the stage range, e.g. 25–44%). These pages are noindex and hold no address. Coin pages and share pages have their own 1200×630 preview image in `public/og/` (committed). Coin images carry the score in the file name (`coin-bitcoin-30.jpg`), so after a score change: `node scripts/build.mjs --og && node scripts/og-render.mjs && node scripts/build.mjs`. The renderer needs Playwright once: `npm i --no-save playwright && npx playwright install chromium`. Set `config.js → social.x` once the X handle exists, so posts mention it.

### For robots (AI assistants and search engines)
The build also writes `llms.txt` (a plain-text summary with every coin's % and the key quantum facts), `ratings.json` (every rating with its criteria and sources) and a `robots.txt` that welcomes the AI crawlers (GPTBot, ClaudeBot, PerplexityBot, Google-Extended and others). The Ratings page carries schema.org `Dataset` markup that points to `ratings.json`. The goal: when someone asks an assistant "is Bitcoin quantum-safe?", it can quote exact, dated numbers and link to the coin page. All three come from data/*.json, so they never drift. No wallet data is ever exposed to robots.

### Daily data review
`scripts/daily-review.md` holds the instructions for a daily scheduled Claude task: check for new qubit records and coin migrations, and open a pull request only when a sourced change is found (plus a weekly `verified` bump). It needs the GitHub repo; set it up with `/schedule` after the first push. The build also warns when `verified` in coins.json or clock.json is more than 45 days old.

### Updating the index
Edit `data/coins.json`: change `levels`, `summary`, `timeline` and `sources`, then bump `verified`. Run the build: it fails loudly on bad data. Re-check stages against the [CertiK tracker](https://www.certik.com/post-quantum). When sources disagree, take the more conservative stage.

### Updating the quantum numbers
Edit `data/clock.json` → `best.logical` (record logical qubits) or `needed.logical` (latest credible estimate), and add a milestone with a source.

## Go-live checklist (owner)

1. **Domain**: `safetill.xyz` returned no registration record (RDAP 404) on Dec 7, 2026 (`safetill.app` was free too; `safetill.com` is registered but serves nothing). Register it, and lock in the renewal price: `.xyz` is cheap the first year and dearer after.
2. **GitHub**:
   1. Create the repo `safetill` (or rename `crypto-wallet-health`). The local remote already points to `safetill.git`.
   2. Settings → Pages → Source = **GitHub Actions** *before* the first push.
3. **DNS**:
   1. Delete the registrar's parking records.
   2. Add `A` ×4 `185.199.108–111.153`, `AAAA` ×4 `2606:50c0:8000–8003::153`, and `CNAME www → danielc576.github.io`.
   3. Verify the domain at account level (TXT record).
   4. Set the custom domain to the apex and tick **Enforce HTTPS**.
4. Repo variable **`SITE_URL` = `https://safetill.xyz/`**, then re-run the workflow (canonical tags and sitemap appear only then). Set `siteUrl` in `config.js` too.
5. Email forwarding for `hello@safetill.xyz` (used in Privacy and Terms).
6. GA4 or GTM ID → `config.js`. AdSense once there's traffic: `ca-pub` in `config.js`, the meta tag (in `build.mjs`) and `ads.txt`. Publish Google's certified CMP for the EEA, UK and CH.
7. Hardware-wallet affiliate (Ledger / Trezor / BitBox programs) → `config.js → affiliates.hardwareWallet.url`.
8. Search Console: add the property and submit `sitemap.xml`.
