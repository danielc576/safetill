// Small DOM + fetch helpers. Never build DOM from data with innerHTML: use el().

/** el('div', {class: 'x', onclick: fn}, child, 'text', null) — null/false children are skipped. */
export function el(tag, attrs, ...children) {
  const node = document.createElementNS(tag === 'svg' || attrs?.svg ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml', tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false || k === 'svg') continue;
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'text') node.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.entries(v).forEach(([p, val]) => node.style.setProperty(p, val));
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  append(node, children);
  return node;
}

export function append(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return node;
}

export function clear(node) { node.replaceChildren(); return node; }

export class FetchError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/** fetch JSON with a timeout; throws FetchError. */
export async function getJson(url, { timeout = 15000, method = 'GET', body } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method, signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) throw new FetchError(`HTTP ${res.status}`, res.status);
    return await res.json();
  } catch (e) {
    if (e instanceof FetchError) throw e;
    throw new FetchError(e.name === 'AbortError' ? 'timeout' : 'network', 0);
  } finally {
    clearTimeout(t);
  }
}

export const store = {
  get(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } }
};

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const usd = (n) => n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n).toLocaleString('en-US')}`;

export function track(name, params) { try { window.Site?.track(name, params); } catch { /* analytics never breaks the page */ } }

export function siteUrl() {
  const u = window.SITE_CONFIG?.siteUrl;
  return /^https:\/\//.test(u || '') ? u.replace(/\/?$/, '/') : new URL('./', document.querySelector('link[rel="stylesheet"]').href.replace(/assets\/css\/.*$/, '')).href;
}
