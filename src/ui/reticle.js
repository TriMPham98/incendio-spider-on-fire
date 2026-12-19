// Center-screen aim reticle. Size, center dot and the meaning of each state are shared by
// every character; only the mark around the dot changes (see `reticle` in CHARACTER_STYLES).
//   idle: faint, mark open | lock: bright, mark closes or fills in | hit: white corner ticks
import { getCharacterStyle } from '../player/attackData.js';

const HIT_TIME = 0.12; // seconds the hit ticks stay up

const CSS = `
#reticle { position: fixed; left: 50%; top: 50%; width: 64px; height: 64px; margin: -32px 0 0 -32px; z-index: 37; pointer-events: none; opacity: 0; transition: opacity .15s; filter: drop-shadow(0 0 1px rgba(0,0,0,.9)); }
#reticle.visible { opacity: .7; }
#reticle.visible.sweet { opacity: .92; }
#reticle.visible.lock, #reticle.visible.hit, #reticle.visible.point-launch { opacity: 1; }
#reticle.lock.glow { filter: drop-shadow(0 0 1px rgba(0,0,0,.9)) drop-shadow(0 0 4px var(--rt-lock)); }
#reticle.sweet.glow { filter: drop-shadow(0 0 1px rgba(0,0,0,.9)) drop-shadow(0 0 3px var(--rt-lock)); }
#reticle.point-launch { filter: drop-shadow(0 0 1px rgba(0,0,0,.95)) drop-shadow(0 0 6px var(--rt-lock)) drop-shadow(0 0 12px rgba(255,255,255,.55)); animation: rt-point-pulse .28s ease-in-out infinite alternate; }
#reticle svg { display: block; width: 100%; height: 100%; overflow: visible; }
#reticle .mark { fill: none; stroke: var(--rt-color); stroke-width: 1.75; transform-origin: 0 0; transform-box: view-box; transition: stroke .12s, transform .12s ease-out; }
#reticle.sweet .mark { stroke: var(--rt-lock); transform: scale(1.08); }
#reticle.lock .mark { stroke: var(--rt-lock); }
#reticle.point-launch .mark { stroke: #fff; transform: scale(1.18); transition-duration: .08s; }
#reticle .mark * { transition: transform .14s ease-out, opacity .12s, stroke-dasharray .18s ease-out; }
#reticle .dot { fill: #fff; }
#reticle.point-launch .dot { fill: var(--rt-lock); }
#reticle .ticks { stroke: #fff; stroke-width: 2; opacity: 0; }
#reticle.hit .ticks { opacity: 1; }
#reticle .res-ring { fill: none; stroke: #ff8c66; stroke-width: 1.8; stroke-linecap: round; opacity: 0; transform: rotate(-90deg); transition: opacity .12s; }
#reticle.web-low .res-ring { opacity: .65; stroke: #ffb566; stroke-dasharray: 18 82; animation: rt-web-low .7s ease-in-out infinite alternate; }
#reticle.web-reload .res-ring { opacity: .95; stroke: #ff6e54; animation: none; }
#reticle.web-reload .mark { opacity: .42; }
@keyframes rt-web-low { from { opacity: .3; } to { opacity: .82; } }
@keyframes rt-point-pulse { from { transform: scale(1); } to { transform: scale(1.06); } }

#reticle .volt-ring { stroke-dasharray: 28 12; }
#reticle.lock .volt-ring { transform: scale(.85); }
#reticle .volt-arc { opacity: 0; stroke-width: 1.4; }
#reticle.lock .volt-arc { opacity: 1; animation: rt-crackle .36s steps(1) infinite; }
#reticle.lock .volt-arc:nth-child(3) { animation-delay: -.12s; }
#reticle.lock .volt-arc:nth-child(4) { animation-delay: -.24s; }
@keyframes rt-crackle { 0% { opacity: 1; } 35% { opacity: .15; } 55% { opacity: .9; } 80% { opacity: .35; } }

#reticle .silk-ring { stroke-width: 1.2; stroke-dasharray: 18 22; }
#reticle.lock .silk-ring { stroke-dasharray: 40 0; transform: rotate(150deg) scale(.85); }

#reticle .bracket { stroke-width: 3; }
#reticle .bracket.l { transform: translateX(-4px); }
#reticle .bracket.r { transform: translateX(4px); }
#reticle.lock .bracket { transform: none; transition-duration: .06s; }

#reticle .web-ticks { transform: scale(1.12); }
#reticle.lock .web-ticks { transform: scale(.82); }
#reticle .web-strand { opacity: 0; stroke-width: 1; }
#reticle.lock .web-strand { opacity: .85; }

#reticle .flame { transform: scale(.9); opacity: .6; }
#reticle.lock .flame { transform: scale(1.15); opacity: 1; }

@media (prefers-reduced-motion: reduce) {
  #reticle .mark, #reticle .mark * { transition: none; }
  #reticle.lock .volt-arc, #reticle.point-launch, #reticle.web-low .res-ring { animation: none; }
}
`;

const spokes = (n, r0, r1) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  const x = Math.cos(a), y = Math.sin(a);
  return `M${(x * r0).toFixed(2)} ${(y * r0).toFixed(2)}L${(x * r1).toFixed(2)} ${(y * r1).toFixed(2)}`;
}).join('');

// Strands between spokes, sagging toward the center like a real web.
const webStrand = (n, r, sag) => {
  const at = (i, rad) => {
    const a = (i / n) * Math.PI * 2;
    return `${(Math.cos(a) * rad).toFixed(2)} ${(Math.sin(a) * rad).toFixed(2)}`;
  };
  let d = `M${at(0, r)}`;
  for (let i = 0; i < n; i++) d += `Q${at(i + 0.5, sag)} ${at(i + 1, r)}`;
  return `${d}Z`;
};

const turned = (n, offset, draw) => Array.from({ length: n }, (_, i) =>
  `<g transform="rotate(${offset + (i * 360) / n})">${draw}</g>`).join('');

// Drawn around 0,0 in a 64 x 64 box, one unit per CSS pixel.
const SHAPES = {
  volt: '<circle class="volt-ring" r="12" pathLength="120"/>'
    + '<path class="volt-arc" d="M9 5L13 4L12 9L17 8"/>'
    + '<path class="volt-arc" d="M-9 5L-13 4L-12 9L-17 8"/>'
    + '<path class="volt-arc" d="M-2 -10L2 -13L-2 -15L1 -19"/>',
  silk: '<circle class="silk-ring" r="13" pathLength="120"/>',
  brackets: '<path class="bracket l" d="M-6 -10H-11V10H-6"/><path class="bracket r" d="M6 -10H11V10H6"/>',
  web: `<circle r="11"/><path class="web-ticks" d="${spokes(8, 11, 16)}"/><path class="web-strand" d="${webStrand(8, 8, 5.5)}"/>`,
  ember: `<circle r="11"/>${turned(4, 0, '<path class="flame" d="M-3 -13Q-2 -16 0 -20Q2 -16 3 -13"/>')}`,
};

export function createReticle() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'reticle';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `<svg viewBox="-32 -32 64 64"><g class="mark"></g>
    <circle class="res-ring" r="19" pathLength="100"/>
    <path class="ticks" d="M13 13L19 19M-13 13L-19 19M13 -13L19 -19M-13 -13L-19 -19"/>
    <circle class="dot" r="1.5"/></svg>`;
  document.body.appendChild(root);
  const mark = root.querySelector('.mark');
  const resRing = root.querySelector('.res-ring');

  let current = null;
  let hitTimer = 0;
  let lastVis = false, lastLock = false, lastSweet = false, lastPL = false;
  let lastWebLow = false, lastWebReload = false, lastHit = false, lastDash = '';

  return {
    /** Flash the hit ticks. Call when an attack lands. */
    hit() { hitTimer = HIT_TIME; },
    update(dt, { visible, charId, lock, sweetSpot = 0, pointLaunch = false, webLow = false, webReloading = false, webReloadFrac = 0 }) {
      const spec = getCharacterStyle(charId).reticle;
      if (spec !== current) {
        current = spec;
        mark.innerHTML = SHAPES[spec.shape];
        root.style.setProperty('--rt-color', spec.color);
        root.style.setProperty('--rt-lock', spec.lock);
        root.classList.toggle('glow', spec.glow);
      }
      const vis = Boolean(visible);
      const lk = Boolean(lock);
      const sw = sweetSpot >= 0.72 && !lk;
      const pl = Boolean(pointLaunch);
      const wl = Boolean(webLow && !webReloading);
      const wr = Boolean(webReloading);
      const ht = hitTimer > 0;
      if (vis !== lastVis) { lastVis = vis; root.classList.toggle('visible', vis); }
      if (lk !== lastLock) { lastLock = lk; root.classList.toggle('lock', lk); }
      if (sw !== lastSweet) { lastSweet = sw; root.classList.toggle('sweet', sw); }
      if (pl !== lastPL) { lastPL = pl; root.classList.toggle('point-launch', pl); }
      if (wl !== lastWebLow) { lastWebLow = wl; root.classList.toggle('web-low', wl); }
      if (wr !== lastWebReload) { lastWebReload = wr; root.classList.toggle('web-reload', wr); }
      const dash = wr
        ? `${Math.max(4, Math.min(100, webReloadFrac * 100)).toFixed(1)} ${(100 - Math.max(4, Math.min(100, webReloadFrac * 100))).toFixed(1)}`
        : '';
      if (dash !== lastDash) { lastDash = dash; resRing.style.strokeDasharray = dash; }
      if (ht !== lastHit) { lastHit = ht; root.classList.toggle('hit', ht); }
      if (hitTimer > 0) hitTimer = Math.max(0, hitTimer - dt);
    },
  };
}
