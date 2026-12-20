// Freeze-Frame Photo Mode extending KeyI (Suit Inspect).
// In solo play, freezes game time mid-flip or mid-combo so you can orbit, tilt,
// zoom, swap filters (Normal / Film Noir / Comic Halftone / Neon Midnight),
// toggle a Spider-Verse comic-cover frame, and snap a PNG with Space.

import { getCharacterStyle } from '../player/attackData.js';
import { uiSound } from '../audio/ui.js';

const FILTERS = [
  { id: 0, name: 'Normal' },
  { id: 1, name: 'Film Noir' },
  { id: 2, name: 'Comic Halftone' },
  { id: 3, name: 'Neon Midnight' },
];

const CSS = `
#photo-mode-ui {
  position: fixed; inset: 0; z-index: 46;
  pointer-events: none;
  font-family: var(--ui-font);
  color: #fff;
  opacity: 0;
  transition: opacity 0.2s ease;
}
#photo-mode-ui.active { opacity: 1; }
#photo-mode-ui.hud-hidden .pm-chrome { opacity: 0; }

/* Optional Comic Cover Frame */
.pm-frame {
  position: absolute; inset: 18px;
  border: 5px solid #fff;
  box-shadow: inset 0 0 0 4px #0a0b16, 0 0 0 18px rgba(8, 9, 18, 0.72);
  opacity: 0;
  transition: opacity 0.2s ease;
}
#photo-mode-ui.framed .pm-frame { opacity: 1; }
.pm-cover-issue {
  position: absolute; top: 14px; left: 16px;
  padding: 5px 14px 7px;
  background: var(--pm-accent, #ff6a1a);
  color: #0b0c18;
  font: italic 800 22px/1 var(--ui-font);
  letter-spacing: 0.05em;
  text-transform: uppercase;
  transform: skewX(-10deg);
  box-shadow: 4px 4px 0 #0b0c18;
}
.pm-cover-title {
  position: absolute; top: 14px; right: 20px;
  font: italic 800 clamp(24px, 3.2vw, 42px)/0.95 var(--ui-font);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #fff;
  -webkit-text-stroke: 2px #0b0c18;
  paint-order: stroke fill;
  text-shadow: 4px 4px 0 #0b0c18;
}

/* Top-left Mode Badge */
.pm-badge {
  position: absolute; top: 20px; left: 24px;
  display: inline-flex; align-items: center; gap: 10px;
  padding: 6px 18px 8px;
  background: rgba(10, 11, 22, 0.9);
  border-left: 5px solid var(--pm-accent, #ff6a1a);
  clip-path: polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%);
  font: italic 800 22px/1 var(--ui-font);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  transition: opacity 0.2s ease;
}
#photo-mode-ui.framed .pm-badge { top: 82px; left: 38px; }
.pm-badge small {
  font: 700 15px/1 var(--ui-font);
  color: rgba(255, 255, 255, 0.72);
  text-transform: none;
}

/* Bottom Controls Strip */
.pm-bar {
  position: absolute; left: 50%; bottom: 26px;
  transform: translateX(-50%);
  display: flex; align-items: center; flex-wrap: wrap; justify-content: center; gap: 14px;
  padding: 9px 22px 11px;
  background: rgba(10, 11, 22, 0.9);
  border-bottom: 3px solid var(--pm-accent, #ff6a1a);
  clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%);
  font: 600 16px/1 var(--ui-font);
  white-space: nowrap;
  transition: opacity 0.2s ease;
}
.pm-item { display: inline-flex; align-items: center; gap: 5px; }
.pm-item b { color: var(--pm-accent, #ff6a1a); font-weight: 700; }
.pm-bar kbd {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 20px; height: 20px; padding: 0 5px;
  background: rgba(255, 255, 255, 0.14);
  border-bottom: 2px solid rgba(255, 255, 255, 0.4);
  font: 700 13px/1 var(--ui-font);
  color: #fff;
}

/* Shutter flash + saved toast */
.pm-flash {
  position: absolute; inset: 0;
  background: #fff;
  opacity: 0;
  pointer-events: none;
}
.pm-flash.go { animation: pm-shutter 0.34s ease-out forwards; }
@keyframes pm-shutter {
  0% { opacity: 0.92; }
  100% { opacity: 0; }
}
.pm-saved {
  position: absolute; left: 50%; top: 16%;
  transform: translateX(-50%) translateY(8px);
  padding: 6px 20px 8px;
  background: var(--pm-accent, #ff6a1a);
  color: #0b0c18;
  font: italic 800 22px/1 var(--ui-font);
  text-transform: uppercase;
  clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%);
  opacity: 0;
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.pm-saved.show { opacity: 1; transform: translateX(-50%) translateY(0); }

/* Hide standard gameplay HUD while in Photo Mode */
body.photo-mode #combat-hud,
body.photo-mode #minimap-wrap,
body.photo-mode #mp-hud,
body.photo-mode #menu-btn,
body.photo-mode #player-markers {
  opacity: 0 !important;
  pointer-events: none !important;
}
`;

export function createPhotoMode({ onCaptureRequest }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'photo-mode-ui';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="pm-frame">
      <div class="pm-cover-issue">ISSUE #18 · MIDTOWN</div>
      <div class="pm-cover-title">INCENDIO</div>
    </div>
    <div class="pm-badge pm-chrome">Photo Mode <small class="pm-mode-sub">Freeze Frame</small></div>
    <div class="pm-bar pm-chrome">
      <span class="pm-item"><kbd>Mouse</kbd> Orbit</span>
      <span class="pm-item"><kbd>Wheel</kbd> Zoom</span>
      <span class="pm-item"><kbd>Q</kbd><kbd>E</kbd> Tilt <b class="pm-tilt">0°</b></span>
      <span class="pm-item"><kbd>Z</kbd><kbd>C</kbd> FOV <b class="pm-fov">48°</b></span>
      <span class="pm-item"><kbd>F</kbd> Filter: <b class="pm-filter">Normal</b></span>
      <span class="pm-item"><kbd>G</kbd> Cover Frame</span>
      <span class="pm-item"><kbd>H</kbd> Hide UI</span>
      <span class="pm-item"><kbd>Space</kbd> <b>Snap PNG</b></span>
      <span class="pm-item"><kbd>I</kbd> Exit</span>
    </div>
    <div class="pm-flash"></div>
    <div class="pm-saved">Photo Saved!</div>
  `;
  document.body.appendChild(root);

  const tiltEl = root.querySelector('.pm-tilt');
  const fovEl = root.querySelector('.pm-fov');
  const filterEl = root.querySelector('.pm-filter');
  const subEl = root.querySelector('.pm-mode-sub');
  const coverTitleEl = root.querySelector('.pm-cover-title');
  const flashEl = root.querySelector('.pm-flash');
  const savedEl = root.querySelector('.pm-saved');

  let active = false;
  let filterIdx = 0;
  let framed = false;
  let hudHidden = false;
  let roll = 0;
  let fov = 48;
  let charId = 'miles';
  let savedTimer = 0;
  const held = {};

  function syncUi() {
    tiltEl.textContent = `${Math.round((roll * 180) / Math.PI)}°`;
    fovEl.textContent = `${Math.round(fov)}°`;
    filterEl.textContent = FILTERS[filterIdx].name;
    root.classList.toggle('framed', framed);
    root.classList.toggle('hud-hidden', hudHidden);
  }

  function snapPhoto() {
    uiSound.shutter();
    flashEl.classList.remove('go');
    void flashEl.offsetWidth;
    flashEl.classList.add('go');

    onCaptureRequest?.((webglCanvas) => {
      if (!webglCanvas) return;
      const out = document.createElement('canvas');
      out.width = webglCanvas.width;
      out.height = webglCanvas.height;
      const ctx = out.getContext('2d');
      ctx.drawImage(webglCanvas, 0, 0);

      if (framed) {
        const w = out.width;
        const h = out.height;
        const pad = Math.round(Math.min(w, h) * 0.025);
        const st = getCharacterStyle(charId);
        // Outer dark matte + crisp white comic border
        ctx.strokeStyle = 'rgba(8, 9, 18, 0.82)';
        ctx.lineWidth = pad * 2;
        ctx.strokeRect(0, 0, w, h);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(4, Math.round(pad * 0.34));
        ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

        // Issue tag top-left
        const fontPx = Math.max(20, Math.round(h * 0.032));
        ctx.save();
        ctx.translate(pad * 2, pad * 2);
        ctx.transform(1, 0, -0.18, 1, 0, 0);
        ctx.font = `italic 800 ${fontPx}px "Barlow Condensed", sans-serif`;
        const tagW = ctx.measureText('ISSUE #18 · MIDTOWN').width + fontPx * 1.1;
        ctx.fillStyle = '#0b0c18';
        ctx.fillRect(5, 5, tagW, fontPx * 1.65);
        ctx.fillStyle = st.accent;
        ctx.fillRect(0, 0, tagW, fontPx * 1.65);
        ctx.fillStyle = '#0b0c18';
        ctx.textBaseline = 'middle';
        ctx.fillText('ISSUE #18 · MIDTOWN', fontPx * 0.55, fontPx * 0.86);
        ctx.restore();

        // Hero title top-right
        const titlePx = Math.max(30, Math.round(h * 0.056));
        ctx.save();
        ctx.font = `italic 800 ${titlePx}px "Barlow Condensed", sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        const label = `INCENDIO · ${st.name.toUpperCase()}`;
        ctx.lineWidth = Math.max(4, titlePx * 0.12);
        ctx.strokeStyle = '#0b0c18';
        ctx.strokeText(label, w - pad * 2.1, pad * 1.9);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, w - pad * 2.1, pad * 1.9);
        ctx.restore();
      }

      const link = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      link.download = `incendio-${charId}-${stamp}.png`;
      link.href = out.toDataURL('image/png');
      link.click();

      savedEl.classList.add('show');
      clearTimeout(savedTimer);
      savedTimer = setTimeout(() => savedEl.classList.remove('show'), 1600);
    });
  }

  function onKeyDown(e) {
    if (!active) return;
    if (e.target?.matches?.('input, textarea')) return;
    held[e.code] = true;
    if (e.repeat) return;
    if (e.code === 'KeyF') {
      filterIdx = (filterIdx + 1) % FILTERS.length;
      uiSound.tick();
      syncUi();
    } else if (e.code === 'KeyG') {
      framed = !framed;
      uiSound.tick();
      syncUi();
    } else if (e.code === 'KeyH') {
      hudHidden = !hudHidden;
      uiSound.tick();
      syncUi();
    } else if (e.code === 'KeyR') {
      roll = 0;
      fov = 48;
      uiSound.tick();
      syncUi();
    } else if (e.code === 'Space') {
      e.preventDefault();
      snapPhoto();
    }
  }
  function onKeyUp(e) {
    held[e.code] = false;
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  function setActive(on, { heroId = 'miles', frozen = true } = {}) {
    const next = Boolean(on);
    charId = heroId || 'miles';
    const st = getCharacterStyle(charId);
    root.style.setProperty('--pm-accent', st.accent);
    coverTitleEl.textContent = `INCENDIO · ${st.name.toUpperCase()}`;
    subEl.textContent = frozen ? 'Freeze Frame' : 'Live Orbit (Multiplayer)';
    if (next === active) return;
    active = next;
    if (active) {
      uiSound.confirm();
      syncUi();
    } else {
      for (const k in held) held[k] = false;
      hudHidden = false;
    }
    root.classList.toggle('active', active);
    document.body.classList.toggle('photo-mode', active);
  }

  function update(dt) {
    if (!active || dt <= 0) return;
    let changed = false;
    if (held.KeyQ) { roll = Math.max(-0.65, roll - dt * 1.15); changed = true; }
    if (held.KeyE) { roll = Math.min(0.65, roll + dt * 1.15); changed = true; }
    if (held.KeyZ) { fov = Math.max(24, fov - dt * 36); changed = true; }
    if (held.KeyC) { fov = Math.min(86, fov + dt * 36); changed = true; }
    if (changed) syncUi();
  }

  return {
    setActive,
    update,
    get active() { return active; },
    get roll() { return active ? roll : 0; },
    get fov() { return active ? fov : 48; },
    get filter() { return active ? FILTERS[filterIdx].id : 0; },
  };
}
