// Quantum time machine: a brick tower (qubits) grows toward the "key room" window (~1,200 qubits).
// Drag the year, pick a pace, tap a what-if size, or spin the wheel. Markup comes from the build.
import { BASE, NEEDED, LOCKS, qubitsAt, yearFor } from './future.js';
import { reducedMotion, track } from './lib.js';

const GROUND = 290, WINDOW_BOTTOM = 120, MAX_H = 232;
const PX = (GROUND - WINDOW_BOTTOM) / NEEDED; // tower pixels per qubit
const fmtQ = (q) => Math.round(q).toLocaleString('en-US');

export function initTimeMachine(root) {
  const $ = (s) => root.querySelector(s);
  const svg = $('[data-tm-scene]'), tower = $('[data-tm-tower]'), bot = $('[data-tm-bot]'), qLabel = $('[data-tm-qlabel]');
  const slider = $('[data-tm-slider]'), yearOut = $('[data-tm-year]'), qOut = $('[data-tm-q]'), msg = $('[data-tm-msg]');
  const wheel = $('[data-tm-wheel]');
  let pace = 'pace', shown = BASE.qubits, anim = 0, fixedQ = null, auto = true;
  // Any touch on the controls stops the intro animation, so it never overrides a choice.
  const stopAuto = () => { if (auto) { auto = false; cancelAnimationFrame(anim); } };
  root.querySelector('.tm-controls').addEventListener('pointerdown', stopAuto, true);
  root.querySelector('.tm-controls').addEventListener('keydown', stopAuto, true);

  function draw(q) {
    shown = q;
    const h = Math.min(MAX_H, Math.max(4, q * PX));
    const top = GROUND - h;
    tower.setAttribute('y', top.toFixed(1)); tower.setAttribute('height', h.toFixed(1));
    bot.setAttribute('y', (top - 49).toFixed(1));
    qLabel.setAttribute('y', (top + Math.min(h, 22) / 2 + 5).toFixed(1));
    qLabel.textContent = fmtQ(q);
    const reached = q >= NEEDED;
    svg.classList.toggle('reached', reached);
    qOut.textContent = fmtQ(q);
    msg.textContent = reached
      ? 'The tower reached the key room: visible keys can be grabbed. Hidden keys stay locked.'
      : `${Math.max(1, Math.round((q / NEEDED) * 100))}% of the way to the key room`;
    root.querySelectorAll('[data-lock]').forEach((li) => {
      const lock = LOCKS.find((l) => l.id === li.dataset.lock);
      if (!lock.needs) return;
      const open = q >= lock.needs;
      li.classList.toggle('open', open);
      li.querySelector('.lock-status').textContent = open ? lock.open : lock.closed;
    });
  }

  function animateTo(q) {
    cancelAnimationFrame(anim);
    if (reducedMotion()) { draw(q); return; }
    const from = shown, t0 = performance.now(), dur = 900;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3;
      draw(from + (q - from) * e);
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  function setYear(year, smooth = true) {
    fixedQ = null;
    slider.value = String(year);
    yearOut.textContent = String(Math.floor(year));
    const q = qubitsAt(year, pace);
    smooth ? animateTo(q) : draw(q);
    root.querySelectorAll('[data-tm-q-pick]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  }

  function setQubits(q) {
    fixedQ = q;
    const y = Math.max(BASE.year, yearFor(q, pace));
    slider.value = String(Math.min(2040, y));
    yearOut.textContent = `≈${Math.round(y)}`;
    animateTo(q);
  }

  slider.addEventListener('input', () => { cancelAnimationFrame(anim); setYear(Number(slider.value), false); });
  slider.addEventListener('change', () => track('tm_slide', { year: Math.floor(Number(slider.value)), pace }));
  root.querySelectorAll('[data-pace]').forEach((b) => b.addEventListener('click', () => {
    pace = b.dataset.pace;
    root.querySelectorAll('[data-pace]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    root.querySelectorAll('[data-pace-year]').forEach((x) => { x.textContent = String(Math.round(yearFor(NEEDED, pace))); });
    fixedQ ? setQubits(fixedQ) : setYear(Number(slider.value));
  }));
  root.querySelectorAll('[data-tm-q-pick]').forEach((b) => b.addEventListener('click', () => {
    root.querySelectorAll('[data-tm-q-pick]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    setQubits(Number(b.dataset.tmQPick));
    track('tm_whatif', { qubits: Number(b.dataset.tmQPick) });
  }));

  // Spin the future: the wheel lands on a year, then the tower grows to it.
  const years = [...wheel.querySelectorAll('[data-year]')].map((s) => Number(s.dataset.year));
  let turns = 0, spinning = false;
  $('[data-tm-spin]').addEventListener('click', () => {
    if (spinning) return;
    const i = Math.floor(Math.random() * years.length);
    const seg = 360 / years.length;
    turns += 4;
    const angle = turns * 360 + (360 - (i * seg + seg / 2));
    const land = () => {
      spinning = false;
      setYear(years[i]);
      const q = qubitsAt(years[i], pace);
      $('[data-tm-spin-out]').textContent = q >= NEEDED
        ? `You landed on ${years[i]}: ~${fmtQ(q)} qubits. Visible keys are reachable. A fresh address keeps yours safe.`
        : `You landed on ${years[i]}: ~${fmtQ(q)} qubits. Crypto keys are still out of reach.`;
      track('tm_spin', { year: years[i], pace });
    };
    if (reducedMotion()) { land(); return; }
    spinning = true;
    wheel.style.transform = `rotate(${angle}deg)`;
    wheel.addEventListener('transitionend', land, { once: true });
  });

  // One story for the intro and the replay: years tick by at an even pace (about 8 s for 2026→2040),
  // and the tower pauses for a moment when it reaches the key room, so the moment is easy to see.
  const END = 2040, YEAR_MS = 8000 / (END - BASE.year), HOLD_MS = 1400;
  function play() {
    cancelAnimationFrame(anim);
    if (reducedMotion()) { setYear(END, false); return; }
    auto = true;
    const tCross = (yearFor(NEEDED, pace) - BASE.year) * YEAR_MS;
    let t0 = null;
    const step = (t) => {
      if (!auto) return;
      if (t0 === null) t0 = t;
      let ms = t - t0;
      if (ms > tCross) ms = ms < tCross + HOLD_MS ? tCross : ms - HOLD_MS;
      const y = Math.min(END, BASE.year + ms / YEAR_MS);
      setYear(y, false);
      if (y < END) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  draw(BASE.qubits);
  // Play once when the scene first scrolls into view.
  if (!reducedMotion() && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      setTimeout(() => { if (auto) play(); }, 600);
    }, { threshold: 0.5 });
    io.observe(svg);
  }
  root.querySelectorAll('[data-tm-replay]').forEach((b) => b.addEventListener('click', () => { play(); track('tm_replay', { pace }); }));
}
