// Spider-Verse presentation layer:
//   1. Comic-book onomatopoeia popups (THWIP!, KRACK!, BZZT!, FWOOSH!, etc.)
//   2. Spider-Sense zig-zag head halo (near-miss traffic / high-speed warning)
// Zero per-frame DOM allocations: pooled elements + cached state writes.

import * as THREE from 'three';
import { getCharacterStyle } from '../player/attackData.js';
import { uiSound } from '../audio/ui.js';

const POOL_SIZE = 7;

const CSS = `
#comic-fx-layer {
  position: fixed; inset: 0; z-index: 39;
  pointer-events: none; overflow: hidden;
  font-family: var(--ui-font);
  transition: opacity 0.45s ease;
}
/* Holding a spire: the view takes over and the HUD steps back */
:is(#combat-hud, #minimap-wrap, #mp-hud, #menu-btn) { transition: opacity 0.6s ease; }
body.spire-cinema :is(#combat-hud, #minimap-wrap, #mp-hud, #menu-btn) { opacity: 0.12; }
body.menu-open #comic-fx-layer,
body.spire-cinema #comic-fx-layer,
body.photo-mode #comic-fx-layer { opacity: 0; }

/* Comic Onomatopoeia Popups */
.cfx-pop {
  position: fixed; left: 0; top: 0;
  padding: 2px 12px 4px;
  font: italic 800 32px/0.95 var(--ui-font);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--cfx-fg, #ffd83b);
  -webkit-text-stroke: 2px #0b0c18;
  paint-order: stroke fill;
  text-shadow: 3px 3px 0 #0b0c18, 0 0 18px var(--cfx-glow, rgba(255, 216, 59, 0.55));
  opacity: 0;
  will-change: transform, opacity;
}
.cfx-pop.big { font-size: 46px; }
.cfx-pop.show { animation: cfx-pop-anim 0.78s cubic-bezier(0.16, 1.35, 0.35, 1) forwards; }
@keyframes cfx-pop-anim {
  0% { opacity: 0; transform: translate3d(var(--x), var(--y), 0) translate(-50%, -50%) scale(0.35) rotate(var(--r0)); }
  16% { opacity: 1; transform: translate3d(var(--x), calc(var(--y) - 10px), 0) translate(-50%, -50%) scale(1.14) rotate(var(--r1)); }
  30% { opacity: 1; transform: translate3d(var(--x), calc(var(--y) - 16px), 0) translate(-50%, -50%) scale(1) rotate(var(--r1)); }
  78% { opacity: 1; transform: translate3d(var(--x), calc(var(--y) - 24px), 0) translate(-50%, -50%) scale(1.02) rotate(var(--r1)); }
  100% { opacity: 0; transform: translate3d(var(--x), calc(var(--y) - 42px), 0) translate(-50%, -50%) scale(0.9) rotate(var(--r1)); }
}

/* Spider-Sense Tingle Zig-Zag Head Crown */
#spider-sense {
  position: fixed; left: 0; top: 0;
  width: 152px; height: 112px;
  margin: -72px 0 0 -76px;
  opacity: 0;
  will-change: transform, opacity;
  filter: drop-shadow(0 0 6px var(--ss-glow, #ff3b4e)) drop-shadow(0 0 2px #090a14);
}
#spider-sense.show { opacity: 1; }
#spider-sense svg { width: 100%; height: 100%; overflow: visible; }
#spider-sense .ss-bolt {
  fill: none;
  stroke: var(--ss-col, #fff);
  stroke-width: 3.2;
  stroke-linecap: square;
  stroke-linejoin: miter;
}
#spider-sense .ss-bolt-bg {
  fill: none;
  stroke: var(--ss-glow, #ff3b4e);
  stroke-width: 6.4;
  stroke-linecap: square;
  opacity: 0.7;
}
#spider-sense.show svg { animation: ss-jolt 0.14s steps(2) infinite; }
@keyframes ss-jolt {
  0% { transform: scale(0.96) rotate(-2deg); }
  50% { transform: scale(1.07) rotate(2deg); }
  100% { transform: scale(1.0) rotate(-1deg); }
}

@media (prefers-reduced-motion: reduce) {
  .cfx-pop.show, #spider-sense.show svg { animation: none !important; }
}
`;

export function createComicFx() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'comic-fx-layer';
  root.setAttribute('aria-hidden', 'true');

  // Pooled comic onomatopoeia nodes
  const popPool = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const el = document.createElement('div');
    el.className = 'cfx-pop';
    root.appendChild(el);
    popPool.push(el);
  }
  let popIdx = 0;
  let lastPopTime = 0;

  // Spider-Sense SVG zig-zag halo
  const senseEl = document.createElement('div');
  senseEl.id = 'spider-sense';
  senseEl.innerHTML = `<svg viewBox="-80 -64 160 120">
    <g class="ss-group">
      <path class="ss-bolt-bg" d="M-54 14 L-66 -4 L-48 -14 L-62 -30"/>
      <path class="ss-bolt-bg" d="M-24 -26 L-34 -46 L-16 -44 L-22 -60"/>
      <path class="ss-bolt-bg" d="M24 -26 L34 -46 L16 -44 L22 -60"/>
      <path class="ss-bolt-bg" d="M54 14 L66 -4 L48 -14 L62 -30"/>
      <path class="ss-bolt" d="M-54 14 L-66 -4 L-48 -14 L-62 -30"/>
      <path class="ss-bolt" d="M-24 -26 L-34 -46 L-16 -44 L-22 -60"/>
      <path class="ss-bolt" d="M24 -26 L34 -46 L16 -44 L22 -60"/>
      <path class="ss-bolt" d="M54 14 L66 -4 L48 -14 L62 -30"/>
    </g>
  </svg>`;
  root.appendChild(senseEl);

  document.body.appendChild(root);

  const _proj = new THREE.Vector3();

  // State
  let senseTimer = 0;
  let senseCd = 0;
  let senseVis = false;

  function projectToScreen(worldPos, camera) {
    if (!worldPos || !camera) return null;
    _proj.copy(worldPos).project(camera);
    if (_proj.z > 1 || _proj.z < -1) return null;
    return {
      x: (_proj.x * 0.5 + 0.5) * window.innerWidth,
      y: (-_proj.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  /** Spawn a crisp tilted Spider-Verse onomatopoeia popup (e.g. THWIP!, KRACK!, BZZT!). */
  function popWord(word, { charId = 'miles', worldPos = null, camera = null, big = false, plain = false, screenX = null, screenY = null } = {}) {
    if (!word) return;
    const now = performance.now() / 1000;
    if (!big && now - lastPopTime < 0.14) return;
    lastPopTime = now;

    const styleSpec = getCharacterStyle(charId);
    let sx = screenX ?? window.innerWidth * (0.42 + Math.random() * 0.16);
    let sy = screenY ?? window.innerHeight * (0.34 + Math.random() * 0.14);
    if (worldPos && camera) {
      const p = projectToScreen(worldPos, camera);
      if (p) {
        sx = THREE.MathUtils.clamp(p.x + (Math.random() - 0.5) * 90, 110, window.innerWidth - 110);
        sy = THREE.MathUtils.clamp(p.y - 38 + (Math.random() - 0.5) * 44, 80, window.innerHeight - 110);
      }
    }

    const el = popPool[popIdx++ % POOL_SIZE];
    const r1 = (Math.random() - 0.5) * 20;
    const r0 = r1 + (r1 >= 0 ? -12 : 12);
    el.textContent = word;
    el.style.setProperty('--x', `${sx.toFixed(1)}px`);
    el.style.setProperty('--y', `${sy.toFixed(1)}px`);
    el.style.setProperty('--r0', `${r0.toFixed(1)}deg`);
    el.style.setProperty('--r1', `${r1.toFixed(1)}deg`);
    el.style.setProperty('--cfx-fg', plain ? '#f6f4ee' : big ? styleSpec.secondaryCss : styleSpec.accent);
    el.style.setProperty('--cfx-glow', plain ? '#8f98a8' : styleSpec.accentCss);
    el.classList.toggle('big', Boolean(big));
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  /** Trigger the Spider-Sense zig-zag halo over the hero's head (for near-misses / warnings). */
  function triggerSpiderSense(charId = 'miles', duration = 0.52) {
    if (senseCd > 0) return false;
    senseCd = 1.65;
    senseTimer = Math.max(senseTimer, duration);
    const st = getCharacterStyle(charId);
    senseEl.style.setProperty('--ss-col', charId === 'noir' ? '#ffffff' : '#fff8e8');
    senseEl.style.setProperty('--ss-glow', charId === 'noir' ? '#d8d8d8' : st.accentCss);
    uiSound.spiderSense();
    return true;
  }

  function update(dt, { visible = true, headWorldPos = null, camera = null } = {}) {
    if (senseCd > 0) senseCd = Math.max(0, senseCd - dt);
    if (senseTimer > 0) {
      senseTimer = Math.max(0, senseTimer - dt);
      const p = visible ? projectToScreen(headWorldPos, camera) : null;
      if (p && senseTimer > 0) {
        senseEl.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
        if (!senseVis) { senseVis = true; senseEl.classList.add('show'); }
      } else if (senseVis) {
        senseVis = false;
        senseEl.classList.remove('show');
      }
    } else if (senseVis) {
      senseVis = false;
      senseEl.classList.remove('show');
    }
  }

  return {
    popWord,
    triggerSpiderSense,
    update,
  };
}
