// Gauges and share cards. A share card never contains an address or an amount.
import { el, siteUrl, track } from './lib.js';
import { ICONS } from './icons.js';

const icon = (name) => el('svg', { svg: true, viewBox: '0 0 24 24', class: 'ico', 'aria-hidden': 'true', focusable: 'false' }, el('path', { svg: true, d: ICONS[name], fill: 'currentColor' }));

export const TONE = { a: '#2ee6a6', b: '#9be15d', c: '#ffd23f', d: '#ff9f43', f: '#ff4d6d', n: '#7c8299', ok: '#2ee6a6', warn: '#ffd23f', bad: '#ff4d6d', none: '#7c8299' };

/** A status light box for the share card: colored dot + plain word, caption below. */
function drawStatus(ctx, x, y, w, h, s, caption) {
  const col = TONE[s.tone] || '#fff';
  ctx.fillStyle = 'rgba(255,255,255,.06)'; roundRect(ctx, x, y, w, h, 28); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = 5; roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 26); ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + w / 2, y + 74, 34, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
  let fs = 40;
  do { ctx.font = `800 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`; fs -= 2; } while (ctx.measureText(s.word).width > w - 30 && fs > 20);
  ctx.fillText(s.word, x + w / 2, y + 160);
  ctx.fillStyle = '#c9cff5'; ctx.font = '600 28px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(caption, x + w / 2, y + h + 36);
}
const POS = { A: 0.9, B: 0.7, C: 0.5, D: 0.3, F: 0.1, '–': 0 };

/** Semicircle gauge: needle points at the grade, letter in the middle. */
export function gaugeSvg(g) {
  const svg = (tag, attrs, ...kids) => el(tag, { ...attrs, svg: true }, ...kids);
  const arc = (from, to, color) => {
    const p = (t) => { const a = Math.PI * (1 - t); return [60 + 48 * Math.cos(a), 60 - 48 * Math.sin(a)]; };
    const [x0, y0] = p(from), [x1, y1] = p(to);
    return svg('path', { d: `M${x0.toFixed(1)} ${y0.toFixed(1)} A48 48 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`, stroke: color, 'stroke-width': 10, fill: 'none', 'stroke-linecap': 'butt' });
  };
  const t = POS[g.letter] ?? 0;
  const ang = 180 - t * 180;
  return svg('svg', { viewBox: '0 0 120 100', class: 'gauge', role: 'img', 'aria-label': `Grade ${g.letter}: ${g.label}` },
    arc(0, 0.2, TONE.f), arc(0.2, 0.4, TONE.d), arc(0.4, 0.6, TONE.c), arc(0.6, 0.8, TONE.b), arc(0.8, 1, TONE.a),
    g.letter === '–' ? null : svg('g', { class: 'needle', style: { '--a': `${-ang + 90}deg` } }, svg('line', { x1: 60, y1: 60, x2: 60, y2: 20, stroke: '#fff', 'stroke-width': 3, 'stroke-linecap': 'round' })),
    svg('circle', { cx: 60, cy: 60, r: 4, fill: '#fff' }),
    svg('text', { x: 60, y: 95, 'text-anchor': 'middle', class: 'gauge-letter', fill: TONE[g.tone] || '#fff' }, g.letter)
  );
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawGrade(ctx, x, y, size, g, caption) {
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  roundRect(ctx, x, y, size, size, 28); ctx.fill();
  ctx.strokeStyle = TONE[g.tone] || '#fff'; ctx.lineWidth = 6;
  roundRect(ctx, x + 3, y + 3, size - 6, size - 6, 26); ctx.stroke();
  ctx.fillStyle = TONE[g.tone] || '#fff';
  ctx.font = `800 ${Math.round(size * (String(g.letter).length > 1 ? 0.36 : 0.55))}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(g.letter, x + size / 2, y + size / 2 + 6);
  ctx.fillStyle = '#c9cff5';
  let fs = 30;
  do { ctx.font = `600 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`; fs -= 1; } while (ctx.measureText(caption).width > 296 && fs > 18);
  ctx.fillText(caption, x + size / 2, y + size + 40);
}

/** Returns a PNG Blob (1200×630). opts: {kind:'scan', chain, color, score, band, now, q, headline} | {kind:'fix', chain, from, to, band} | {kind:'bag', grade, symbols, weakest} */
export async function shareCard(opts) {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 630;
  const ctx = c.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, '#0a0d24'); bg.addColorStop(1, '#1d0b3a');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 1200, 630);
  // grid glow
  ctx.strokeStyle = 'rgba(90,200,255,.08)'; ctx.lineWidth = 1;
  for (let i = 0; i < 1200; i += 40) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 630); ctx.stroke(); }
  for (let i = 0; i < 630; i += 40) { ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1200, i); ctx.stroke(); }

  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#7ef9ff'; ctx.font = '800 44px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('Safe', 64, 96);
  ctx.fillStyle = '#4fecff'; ctx.fillText('Till', 64 + ctx.measureText('Safe').width, 96);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 62px system-ui, -apple-system, Segoe UI, sans-serif';

  if (opts.kind === 'fix') {
    ctx.fillText(`I made my ${opts.chain} wallet`, 64, 168);
    ctx.fillStyle = '#2ee6a6'; ctx.fillText('quantum-safe', 64, 238);
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#7c8299'; ctx.font = '900 150px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(String(opts.from), 64, 430);
    const w1 = ctx.measureText(String(opts.from)).width;
    ctx.strokeStyle = '#7c8299'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(56, 380); ctx.lineTo(64 + w1 + 8, 380); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 110px system-ui, -apple-system, Segoe UI, sans-serif'; ctx.fillText('→', 64 + w1 + 40, 420);
    const w2 = ctx.measureText('→').width;
    ctx.fillStyle = TONE[opts.band?.tone] || '#2ee6a6'; ctx.font = '900 150px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(String(opts.to), 64 + w1 + 80 + w2, 430);
    const w3 = ctx.measureText(String(opts.to)).width;
    ctx.fillStyle = '#c9cff5'; ctx.font = '700 40px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText('/100', 64 + w1 + 92 + w2 + w3, 430);
    ctx.fillStyle = '#c9cff5'; ctx.font = '600 32px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText('Wallet safety score. Free fix, about 10 minutes.', 64, 500);
  } else if (opts.kind === 'scan') {
    ctx.fillText(`My ${opts.chain} wallet`, 64, 168);
    // network badge
    const title = ctx.measureText(`My ${opts.chain} wallet`).width;
    ctx.fillStyle = opts.color || '#7ef9ff';
    ctx.beginPath(); ctx.arc(64 + title + 34, 148, 14, 0, Math.PI * 2); ctx.fill();
    const col = TONE[opts.band?.tone] || '#7c8299';
    const cx = 220, cy = 385, R = 118;
    ctx.lineCap = 'round'; ctx.lineWidth = 24;
    ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    if (opts.score !== null && opts.score !== undefined) {
      ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * opts.score) / 100); ctx.stroke();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
    ctx.font = '900 104px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(opts.score ?? '?', cx, cy - 8);
    ctx.fillStyle = '#c9cff5'; ctx.font = '700 30px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText('/100', cx, cy + 58);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = col; ctx.font = '900 54px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(opts.band?.word || '', 410, 300);
    if (opts.headline) { ctx.fillStyle = '#ffd23f'; ctx.font = '800 36px system-ui, -apple-system, Segoe UI, sans-serif'; ctx.fillText(opts.headline, 410, 356); }
    [['Today', opts.now], ['Quantum', opts.q]].forEach(([k, st], i) => {
      const y = 420 + i * 52;
      ctx.fillStyle = TONE[st.tone] || '#fff'; ctx.beginPath(); ctx.arc(424, y - 11, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c9cff5'; ctx.font = '600 32px system-ui, -apple-system, Segoe UI, sans-serif'; ctx.fillText(`${k}:`, 452, y);
      const w = ctx.measureText(`${k}: `).width;
      ctx.fillStyle = '#fff'; ctx.font = '800 32px system-ui, -apple-system, Segoe UI, sans-serif'; ctx.fillText(st.word, 452 + w, y);
    });
    ctx.fillStyle = '#fff'; ctx.font = '800 34px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(opts.score === null || opts.score === undefined ? 'What’s your wallet’s score?' : 'Can your wallet beat it?', 410, 528);
  } else {
    ctx.fillText('My portfolio is quantum-ready:', 64, 190);
    drawGrade(ctx, 140, 250, 250, opts.grade, opts.grade.label);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    const syms = opts.symbols.slice(0, 8).join(' · ') + (opts.symbols.length > 8 ? ' …' : '');
    let size = 38;
    do { ctx.font = `700 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`; size -= 2; } while (ctx.measureText(syms).width > 680 && size > 18);
    ctx.fillText(syms, 460, 320);
    ctx.fillStyle = '#c9cff5'; ctx.font = '600 32px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText('How ready my coins are for', 460, 390);
    ctx.fillText('quantum computers', 460, 434);
    if (opts.weakest) { ctx.fillStyle = '#ffd23f'; ctx.font = '700 32px system-ui, -apple-system, Segoe UI, sans-serif'; ctx.fillText(`Weakest link: ${opts.weakest}`, 460, 500); }
  }
  ctx.fillStyle = '#ff7be5'; ctx.font = '700 34px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(new URL(siteUrl()).host + ' → check yours', 1136, 580);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

/** Web Share with the image when possible; otherwise download the PNG and copy the text + link. */
export async function shareOrDownload(blob, text, url = siteUrl()) {
  const file = new File([blob], 'safetill.png', { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: `${text} ${url}` }); return 'web_share'; }
  } catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  const a = el('a', { href: URL.createObjectURL(blob), download: 'safetill.png' });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Image downloaded and caption copied.'); } catch { toast('Image downloaded.'); }
  return 'download';
}

/**
 * The share row used by every flow: native share / download of the anonymous card, plus X, Telegram,
 * Reddit and copy. path points at a static share page (r/BF.html) whose link preview shows the grades.
 */
export function shareActions({ kind, path, text, note, makeBlob }) {
  const url = siteUrl() + path;
  const enc = encodeURIComponent;
  const link = (label, href, method) => el('a', { class: `share-link share-${method}`, href, target: '_blank', rel: 'noopener noreferrer', onclick: () => track('share', { kind, method }) }, icon(method), el('span', { text: label }));
  const primary = el('button', {
    type: 'button', class: 'btn btn-primary', onclick: async () => {
      const res = await shareOrDownload(await makeBlob(), text, url);
      track('share', { kind, method: res });
    }
  }, 'Share an anonymous card');
  const copy = el('button', {
    type: 'button', class: 'share-link share-copy', onclick: async () => {
      try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Post copied. Paste it anywhere.'); } catch { toast('Couldn’t copy.'); }
      track('share', { kind, method: 'copy' });
    }
  }, icon('copy'), el('span', { text: 'Copy post' }));
  return el('div', { class: 'share-box' },
    primary,
    el('div', { class: 'share-links' },
      link('Post on X', `https://x.com/intent/post?text=${enc(text)}&url=${enc(url)}`, 'x'),
      link('Telegram', `https://t.me/share/url?url=${enc(url)}&text=${enc(text)}`, 'telegram'),
      link('Reddit', `https://www.reddit.com/submit?url=${enc(url)}&title=${enc(text)}`, 'reddit'),
      copy),
    el('small', { class: 'muted', text: note }));
}

let toastEl;
export function toast(msg) {
  if (!toastEl) { toastEl = el('div', { class: 'toast', role: 'status' }); document.body.appendChild(toastEl); }
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastEl._t);
  toastEl._t = setTimeout(() => toastEl.classList.remove('show'), 2600);
}
