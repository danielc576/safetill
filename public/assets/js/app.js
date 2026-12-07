// Entry point for every page. Each feature initialises only if its markup is present.
import { el, clear, store, track } from './lib.js';
import { gradeFor } from './scoring.js';
import { shareCard, shareActions } from './share.js';

function coinsData() {
  try { return JSON.parse(document.getElementById('coins-data')?.textContent || '[]'); } catch { return []; }
}

// Grade my portfolio: tap coins, optionally say how much of the portfolio each one is (no amounts asked).
const WEIGHTS = [['A little', 1], ['Some', 2], ['A lot', 4]];
function initBag(root) {
  const coins = coinsData();
  const byId = Object.fromEntries(coins.map((c) => [c.id, c]));
  const out = root.querySelector('[data-bag-out]');
  const chips = [...root.querySelectorAll('.chip[data-coin]')];
  let picked = new Set(store.get('qc-bag', []).filter((id) => byId[id]));
  const weight = store.get('qc-bag-w', {});
  const w = (id) => weight[id] || 2;

  function weightRow(c) {
    return el('li', { class: 'w-row' },
      el('span', { class: 'w-sym', style: { '--coin': c.color }, text: c.symbol }),
      el('span', { class: `ready ready-sm ready-${c.tone}`, text: `${c.score}%` }),
      el('span', { class: 'seg', role: 'group', 'aria-label': `How much of your portfolio is ${c.name}?` },
        WEIGHTS.map(([label, v]) => el('button', {
          type: 'button', 'aria-pressed': String(w(c.id) === v), text: label,
          onclick: () => { weight[c.id] = v; store.set('qc-bag-w', weight); renderBag(); }
        }))));
  }

  function renderBag() {
    chips.forEach((c) => c.setAttribute('aria-pressed', String(picked.has(c.dataset.coin))));
    store.set('qc-bag', [...picked]);
    const list = [...picked].map((id) => byId[id]);
    if (!list.length) { clear(out).appendChild(el('p', { class: 'muted', text: 'Tap at least one coin.' })); return; }
    const total = list.reduce((s, c) => s + w(c.id), 0);
    const score = Math.round(list.reduce((s, c) => s + c.score * w(c.id), 0) / total);
    const g = gradeFor(score);
    const weakest = list.slice().sort((a, b) => a.score - b.score)[0];
    const best = list.slice().sort((a, b) => b.score - a.score)[0];
    const syms = list.map((c) => c.symbol);
    const share = shareActions({
      kind: 'bag',
      path: `p/${g.letter}.html`,
      text: `My crypto portfolio is ${score}% quantum-ready (${syms.join(', ')}). Weakest link: ${weakest.symbol} at ${weakest.score}%. Beat that:`,
      note: 'Shows the % and your coin symbols. Never an address or amount.',
      makeBlob: () => shareCard({ kind: 'bag', grade: { ...g, letter: `${score}%` }, symbols: syms, weakest: list.length > 1 ? `${weakest.symbol} (${weakest.score}%)` : '' })
    });
    clear(out).appendChild(el('div', { class: 'bag-result' },
      el('span', { class: `ready ready-xl ready-${g.tone}`, text: `${score}%` }),
      el('div', {},
        el('p', { class: 'bag-score' }, el('b', { text: `${score}% quantum-ready` }), ` · ${g.label} · ${list.length} coin${list.length === 1 ? '' : 's'}`),
        list.length > 1 ? el('p', {}, 'Weakest link: ', el('a', { href: `coin/${weakest.id}.html`, text: `${weakest.name} (${weakest.score}%)` }), ' · Strongest: ', el('a', { href: `coin/${best.id}.html`, text: `${best.name} (${best.score}%)` })) : el('p', {}, el('a', { href: `coin/${weakest.id}.html`, text: `Why ${weakest.name} is ${weakest.score}% ready` })),
        el('details', { class: 'weights', open: list.length > 1 ? '' : null },
          el('summary', { text: 'How much of your portfolio is each coin? (optional)' }),
          el('ul', {}, list.map(weightRow))),
        share)
    ));
  }
  chips.forEach((c) => c.addEventListener('click', () => {
    const id = c.dataset.coin;
    picked.has(id) ? picked.delete(id) : picked.add(id);
    renderBag();
    track('bag_toggle', { coin: id, size: picked.size });
  }));
  renderBag();
}

function init() {
  const form = document.querySelector('[data-scan]');
  if (form) {
    // Never let the browser submit the form itself (the fields have no names, so nothing could reach a URL anyway):
    // a press before scan.js has loaded is held and replayed once it's ready.
    let pending = false;
    const early = (e) => { e.preventDefault(); pending = true; };
    form.addEventListener('submit', early);
    import('./scan.js').then((m) => { form.removeEventListener('submit', early); m.initScan(form); if (pending) form.requestSubmit(); });
  }
  const bag = document.querySelector('[data-bag]');
  if (bag) initBag(bag);
  const tm = document.querySelector('[data-tm]');
  if (tm) import('./timemachine.js').then((m) => m.initTimeMachine(tm));
  document.querySelectorAll('a[target=_blank]').forEach((a) => a.addEventListener('click', () => track('outbound', { host: new URL(a.href).host })));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
