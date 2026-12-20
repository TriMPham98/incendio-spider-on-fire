// In-game & title-screen menu controller for Incendio.
// Two panes: an always-visible rail (Resume, sections, Fullscreen, Respawn, Quit) and
// one section at a time (Suit, Settings, Controls). Title mode exposes Settings and
// Controls only. Also owns the "Click to continue" prompt shown whenever the
// game is visible but the pointer is not captured.

import { createFullscreen } from './fullscreen.js';

const SENS_KEY = 'incendio.sensitivity';
const MUTE_KEY = 'incendio.muted';
const VOLUME_KEY = 'incendio.volume.'; // + 'master' | 'effects' | 'ambience', 0..100

function loadSensitivity() {
  try {
    const raw = parseFloat(localStorage.getItem(SENS_KEY));
    if (Number.isFinite(raw)) return Math.min(2.2, Math.max(0.4, raw));
  } catch {}
  return 1.0;
}

function saveSensitivity(val) {
  try { localStorage.setItem(SENS_KEY, String(val)); } catch {}
}

function loadMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveMuted(muted) {
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch {}
}

function loadVolume(group) {
  try {
    const raw = parseFloat(localStorage.getItem(VOLUME_KEY + group));
    if (Number.isFinite(raw)) return Math.min(100, Math.max(0, raw));
  } catch {}
  return 100;
}

function saveVolume(group, val) {
  try { localStorage.setItem(VOLUME_KEY + group, String(val)); } catch {}
}

// Calls onFail when the browser refuses (Chrome rejects re-locks for ~1s after Esc).
function tryRequestPointerLock(el, onFail) {
  if (!el || document.pointerLockElement === el) return;
  try {
    const res = el.requestPointerLock?.();
    if (res && typeof res.catch === 'function') res.catch(() => onFail?.());
  } catch { onFail?.(); }
}

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]';
function isShown(el) {
  return !el.disabled && !el.closest('[hidden]') && el.tabIndex >= 0 && el.getClientRects().length > 0;
}

export function createMenuScreen({
  menuEl,
  menuBtn,
  titleControlsBtn,
  canvas,
  isGameStarted,
  onOpenChange,
  onRespawn,
  onSensitivityChange,
  onMuteChange,
  onVolumeChange,
} = {}) {
  if (!menuEl) {
    return {
      open() {},
      close() {},
      toggle() {},
      setLive() {},
      get isOpen() { return false; },
      destroy() {},
    };
  }

  const closeBtn = menuEl.querySelector('#menu-close-btn');
  const resumeBtn = menuEl.querySelector('#menu-resume-btn');
  const respawnBtn = menuEl.querySelector('#menu-respawn-btn');
  const backTitleBtn = menuEl.querySelector('#menu-back-btn');
  const quitBtn = menuEl.querySelector('#menu-quit-btn');
  const quitConfirm = menuEl.querySelector('#menu-quit-confirm');
  const quitYes = menuEl.querySelector('#menu-quit-yes');
  const quitNo = menuEl.querySelector('#menu-quit-no');
  const rail = menuEl.querySelector('#menu-rail');
  const pane = menuEl.querySelector('#menu-pane');
  const titleEl = menuEl.querySelector('#menu-heading');
  const subtitleEl = menuEl.querySelector('#menu-subtitle');
  const sensInput = menuEl.querySelector('#menu-sens-input');
  const soundInput = menuEl.querySelector('#menu-sound-input');
  const fullscreenBtn = menuEl.querySelector('#menu-fullscreen-btn');
  const fullscreenInput = menuEl.querySelector('#menu-fullscreen-input');
  const fullscreenHint = menuEl.querySelector('#menu-fullscreen-hint');
  const rangeInputs = [...menuEl.querySelectorAll('input[type="range"]')];
  const volumeInputs = [...menuEl.querySelectorAll('[data-volume]')];
  const gameOnlyEls = menuEl.querySelectorAll('[data-game-only]');
  const titleOnlyEls = menuEl.querySelectorAll('[data-title-only]');
  const sectionBtns = [...menuEl.querySelectorAll('[data-section]')];
  const sections = new Map(
    sectionBtns.map((b) => [b.dataset.section, menuEl.querySelector('#' + b.getAttribute('aria-controls'))]),
  );

  // "Click to continue" prompt (created here so the markup stays menu-only)
  const continueEl = document.createElement('button');
  continueEl.type = 'button';
  continueEl.className = 'menu-continue';
  continueEl.textContent = 'Click to continue';
  continueEl.tabIndex = -1;
  continueEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(continueEl);

  let isOpen = false;
  let currentMode = 'game'; // 'game' | 'title'
  let currentSection = 'settings';
  let live = false;
  let returnFocusEl = null;
  let wasPointerLocked = document.pointerLockElement === canvas;
  let continueTimer = 0;

  // Initialize persisted settings
  let sensitivity = loadSensitivity();
  let muted = loadMuted();

  // Track fill and percentage beside a slider
  function paintRange(input) {
    const { min, max, value } = input;
    input.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`);
    input.nextElementSibling.textContent = `${Math.round(input === sensInput ? value * 100 : value)}%`;
  }

  function syncSettingsUI() {
    if (sensInput) {
      sensInput.value = sensitivity.toFixed(2);
      paintRange(sensInput);
    }
    if (soundInput) soundInput.checked = !muted;
  }

  syncSettingsUI();
  onSensitivityChange?.(sensitivity);
  onMuteChange?.(muted);

  function applyVolume(input) {
    paintRange(input);
    onVolumeChange?.(input.dataset.volume, Number(input.value) / 100);
  }
  for (const input of volumeInputs) {
    input.value = String(loadVolume(input.dataset.volume));
    applyVolume(input);
  }

  function onVolumeInput(e) {
    saveVolume(e.target.dataset.volume, Number(e.target.value));
    applyVolume(e.target);
  }

  function onRangeInput(e) {
    if (e.target.type === 'range') paintRange(e.target);
  }

  // ---- fullscreen ------------------------------------------------------
  function syncFullscreen(on) {
    if (fullscreenBtn) fullscreenBtn.querySelector('.menu-rail-state').textContent = on ? 'On' : 'Off';
    if (fullscreenInput) fullscreenInput.checked = on;
  }
  const fullscreen = createFullscreen({ onChange: syncFullscreen });
  for (const el of menuEl.querySelectorAll('[data-fullscreen-only]')) el.hidden = !fullscreen.supported;
  if (fullscreenHint) {
    fullscreenHint.textContent = fullscreen.canCaptureEsc ? 'Hold Esc to leave' : 'Esc also leaves fullscreen';
  }
  syncFullscreen(fullscreen.isOn);

  // ---- continue prompt -------------------------------------------------
  function hideContinue() {
    clearTimeout(continueTimer);
    continueEl.classList.remove('visible');
    continueEl.tabIndex = -1;
    continueEl.setAttribute('aria-hidden', 'true');
  }

  function showContinue() {
    clearTimeout(continueTimer);
    if (isOpen || !isGameStarted?.() || document.pointerLockElement === canvas) return;
    continueEl.classList.add('visible');
    continueEl.tabIndex = 0;
    continueEl.removeAttribute('aria-hidden');
  }

  function onContinueClick(e) {
    e.stopPropagation();
    // On failure the prompt simply stays so the next click retries.
    tryRequestPointerLock(canvas, showContinue);
  }

  function onPointerLockError() {
    showContinue();
  }

  // ---- status / mode / sections ---------------------------------------
  function syncStatus() {
    const inGame = currentMode === 'game';
    if (titleEl) titleEl.textContent = !inGame ? 'Incendio' : live ? 'Menu' : 'Paused';
    if (subtitleEl) {
      subtitleEl.textContent = !inGame ? '' : live ? 'Others are playing, so the city keeps moving' : 'Midtown waits for you';
    }
  }

  function setLive(isLive) {
    live = Boolean(isLive);
    syncStatus();
  }
  syncStatus();

  function resetQuitConfirm() {
    if (quitConfirm) quitConfirm.hidden = true;
    if (quitBtn) quitBtn.hidden = currentMode !== 'game';
  }

  function applyMode(mode) {
    currentMode = mode;
    const inGame = mode === 'game';
    for (const el of gameOnlyEls) el.hidden = !inGame;
    for (const el of titleOnlyEls) el.hidden = inGame;
    sectionBtns.find((b) => b.dataset.section === 'suit')?.toggleAttribute('hidden', !inGame);
    menuEl.classList.toggle('title-mode', !inGame);
    syncStatus();
    resetQuitConfirm();
  }

  function showSection(name) {
    const allowed = (n) => sections.has(n) && (currentMode === 'game' || n !== 'suit');
    if (!allowed(name)) name = currentMode === 'game' ? 'suit' : 'settings';
    currentSection = name;
    for (const [n, el] of sections.entries()) {
      if (el) el.hidden = n !== name;
    }
    for (const b of sectionBtns) {
      if (b.dataset.section === name) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    if (pane) pane.scrollTop = 0;
  }

  function open(mode = isGameStarted?.() ? 'game' : 'title', section) {
    if (isOpen && currentMode === mode) {
      if (section) showSection(section);
      return;
    }
    const wasOpen = isOpen;
    isOpen = true;
    if (!wasOpen) returnFocusEl = document.activeElement;
    hideContinue();
    applyMode(mode);
    showSection(section ?? (mode === 'game' ? 'suit' : 'settings'));
    rangeInputs.forEach(paintRange); // saved preferences are applied after this menu is built

    if (document.pointerLockElement && document.pointerLockElement === canvas) {
      try { document.exitPointerLock?.(); } catch {}
    }

    menuEl.hidden = false;
    menuEl.setAttribute('aria-hidden', 'false');
    // Force reflow so opacity/scale transition always plays smoothly
    void menuEl.offsetWidth;
    menuEl.classList.add('open');
    document.body.classList.add('menu-open');
    if (!wasOpen) onOpenChange?.(true);

    const focusTarget = mode === 'game' ? (resumeBtn || closeBtn) : (backTitleBtn || closeBtn);
    requestAnimationFrame(() => focusTarget?.focus?.({ preventScroll: true }));
  }

  function close({ lockPointer = false } = {}) {
    if (!isOpen) return;
    isOpen = false;
    const wasGame = currentMode === 'game';
    resetQuitConfirm();
    menuEl.classList.remove('open');
    menuEl.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('menu-open');
    onOpenChange?.(false);

    if (!wasGame && returnFocusEl?.isConnected && returnFocusEl !== document.body) {
      try { returnFocusEl.focus({ preventScroll: true }); } catch {}
    }
    returnFocusEl = null;

    if (wasGame && isGameStarted?.()) {
      if (lockPointer) {
        tryRequestPointerLock(canvas, showContinue);
        // Browsers without promise-returning locks: check shortly after.
        clearTimeout(continueTimer);
        continueTimer = setTimeout(showContinue, 400);
      } else {
        showContinue();
      }
    }

    const hideAfter = () => {
      if (!isOpen) menuEl.hidden = true;
    };
    const onEnd = (e) => {
      if (e.target === menuEl && e.propertyName === 'opacity') {
        menuEl.removeEventListener('transitionend', onEnd);
        hideAfter();
      }
    };
    menuEl.addEventListener('transitionend', onEnd);
    setTimeout(() => {
      menuEl.removeEventListener('transitionend', onEnd);
      hideAfter();
    }, 260);
  }

  function toggle() {
    if (isOpen) close({ lockPointer: false });
    else open(isGameStarted?.() ? 'game' : 'title');
  }

  // ---- event handlers --------------------------------------------------
  function onCloseClick() {
    close({ lockPointer: currentMode === 'game' });
  }

  function onResumeClick() {
    close({ lockPointer: true });
  }

  // Clicking the game showing behind the pause menu resumes it. The press has to start there too:
  // letting go of a slider drag over the game also ends in a click on this background.
  let pressedGame = false;
  function isGameArea(e) {
    if (currentMode !== 'game' || e.button !== 0) return false;
    if (e.target === pane) return e.offsetX < pane.clientWidth; // not its scrollbar
    return e.target === menuEl || e.target === pane?.parentElement;
  }

  function onMenuPointerDown(e) {
    pressedGame = isGameArea(e);
  }

  function onMenuClick(e) {
    if (isOpen && pressedGame && isGameArea(e)) close({ lockPointer: true });
    pressedGame = false;
  }

  function onRespawnClick() {
    onRespawn?.();
    close({ lockPointer: true });
  }

  function onSectionClick(e) {
    const b = e.target.closest('[data-section]');
    if (b) showSection(b.dataset.section);
  }

  function onQuitClick() {
    quitBtn.hidden = true;
    quitConfirm.hidden = false;
    quitNo.focus({ preventScroll: true });
  }

  function onQuitNo() {
    resetQuitConfirm();
    quitBtn.focus({ preventScroll: true });
  }

  function onQuitYes() {
    // A reload fully resets world and network state.
    location.reload();
  }

  function onMenuBtnClick(e) {
    e.stopPropagation();
    if (!isGameStarted?.()) return;
    if (isOpen) close({ lockPointer: true });
    else open('game');
  }

  function onTitleControlsClick(e) {
    e.stopPropagation();
    open('title');
  }

  function onSensInput() {
    const next = parseFloat(sensInput.value);
    if (!Number.isFinite(next)) return;
    sensitivity = Math.min(2.2, Math.max(0.4, next));
    saveSensitivity(sensitivity);
    syncSettingsUI();
    onSensitivityChange?.(sensitivity);
  }

  function onSoundInput() {
    muted = !soundInput.checked;
    saveMuted(muted);
    onMuteChange?.(muted);
  }

  function onKeyDown(e) {
    if (e.key !== 'Escape' && e.code !== 'Escape') return;
    if (e.repeat) return; // Esc held to leave fullscreen
    const captured = fullscreen.escCaptured;
    if (isOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      // After an Esc the browser itself handled, it refuses to re-lock the mouse for a moment.
      close({ lockPointer: captured });
      return;
    }
    if (isGameStarted?.() && (captured || document.pointerLockElement !== canvas)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      open('game');
    }
  }

  // Tab trap + arrow navigation inside the open dialog
  function onMenuKeyDown(e) {
    if (!isOpen) return;
    if (e.key === 'Tab') {
      const items = [...menuEl.querySelectorAll(FOCUSABLE)].filter(isShown);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!menuEl.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(e.key) || !rail?.contains(e.target)) return;
    const items = [...rail.querySelectorAll('button')].filter(isShown);
    const i = items.indexOf(e.target);
    if (i < 0) return;
    e.preventDefault();
    let next = i;
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + items.length) % items.length;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % items.length;
    else if (e.key === 'Home') next = 0;
    else next = items.length - 1;
    items[next].focus();
  }

  function onFocusIn(e) {
    if (isOpen && !menuEl.contains(e.target)) {
      const t = (currentMode === 'game' ? resumeBtn : backTitleBtn) || closeBtn;
      t?.focus({ preventScroll: true });
    }
  }

  function onPointerLockChange() {
    const lockedNow = document.pointerLockElement === canvas;
    if (lockedNow) hideContinue();
    if (wasPointerLocked && !lockedNow && isGameStarted?.() && !isOpen) {
      open('game');
    }
    wasPointerLocked = lockedNow;
  }

  menuEl.addEventListener('input', onRangeInput);
  menuEl.addEventListener('keydown', onMenuKeyDown);
  menuEl.addEventListener('pointerdown', onMenuPointerDown);
  menuEl.addEventListener('click', onMenuClick);
  rail?.addEventListener('click', onSectionClick);
  closeBtn?.addEventListener('click', onCloseClick);
  backTitleBtn?.addEventListener('click', onCloseClick);
  resumeBtn?.addEventListener('click', onResumeClick);
  respawnBtn?.addEventListener('click', onRespawnClick);
  quitBtn?.addEventListener('click', onQuitClick);
  quitNo?.addEventListener('click', onQuitNo);
  quitYes?.addEventListener('click', onQuitYes);
  menuBtn?.addEventListener('click', onMenuBtnClick);
  titleControlsBtn?.addEventListener('click', onTitleControlsClick);
  continueEl.addEventListener('click', onContinueClick);
  sensInput?.addEventListener('input', onSensInput);
  soundInput?.addEventListener('input', onSoundInput);
  fullscreenBtn?.addEventListener('click', fullscreen.toggle);
  fullscreenInput?.addEventListener('input', fullscreen.toggle);
  for (const input of volumeInputs) input.addEventListener('input', onVolumeInput);
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', onPointerLockError);

  function destroy() {
    clearTimeout(continueTimer);
    menuEl.removeEventListener('input', onRangeInput);
    fullscreen.destroy();
    menuEl.removeEventListener('keydown', onMenuKeyDown);
    menuEl.removeEventListener('pointerdown', onMenuPointerDown);
    menuEl.removeEventListener('click', onMenuClick);
    rail?.removeEventListener('click', onSectionClick);
    closeBtn?.removeEventListener('click', onCloseClick);
    backTitleBtn?.removeEventListener('click', onCloseClick);
    resumeBtn?.removeEventListener('click', onResumeClick);
    respawnBtn?.removeEventListener('click', onRespawnClick);
    quitBtn?.removeEventListener('click', onQuitClick);
    quitNo?.removeEventListener('click', onQuitNo);
    quitYes?.removeEventListener('click', onQuitYes);
    menuBtn?.removeEventListener('click', onMenuBtnClick);
    titleControlsBtn?.removeEventListener('click', onTitleControlsClick);
    continueEl.removeEventListener('click', onContinueClick);
    sensInput?.removeEventListener('input', onSensInput);
    soundInput?.removeEventListener('input', onSoundInput);
    fullscreenBtn?.removeEventListener('click', fullscreen.toggle);
    fullscreenInput?.removeEventListener('input', fullscreen.toggle);
    for (const input of volumeInputs) input.removeEventListener('input', onVolumeInput);
    window.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
    document.removeEventListener('pointerlockerror', onPointerLockError);
    continueEl.remove();
  }

  return {
    open,
    close,
    toggle,
    setLive,
    get isOpen() { return isOpen; },
    destroy,
  };
}
