// In-game & title-screen menu controller for Incendio.
// Two panes: an always-visible rail (Resume, sections, Respawn, Quit) and one
// section at a time (Suit, Settings, Controls). Title mode exposes Settings and
// Controls only. Also owns the "Click to continue" prompt shown whenever the
// game is visible but the pointer is not captured.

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
  const statusEl = menuEl.querySelector('#menu-status');
  const sensInput = menuEl.querySelector('#menu-sens-input');
  const sensValue = menuEl.querySelector('#menu-sens-value');
  const muteBtn = menuEl.querySelector('#menu-mute-btn');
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

  function syncSettingsUI() {
    if (sensInput) sensInput.value = sensitivity.toFixed(2);
    if (sensValue) sensValue.textContent = `${Math.round(sensitivity * 100)}%`;
    if (muteBtn) {
      muteBtn.setAttribute('aria-pressed', String(muted));
      muteBtn.classList.toggle('is-muted', muted);
      muteBtn.textContent = muted ? 'Muted' : 'On';
    }
  }

  syncSettingsUI();
  onSensitivityChange?.(sensitivity);
  onMuteChange?.(muted);

  function applyVolume(input) {
    if (input.nextElementSibling) input.nextElementSibling.textContent = `${input.value}%`;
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
    if (!statusEl) return;
    statusEl.textContent = live ? 'Game is still live' : 'Paused';
    statusEl.classList.toggle('is-live', live);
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
    if (titleEl) titleEl.textContent = inGame ? 'Menu' : 'Settings & Controls';
    if (subtitleEl) {
      subtitleEl.textContent = inGame
        ? 'Press Esc or Resume to return to Midtown'
        : 'Master movement, wall climbing, and ember-tether swinging';
    }
    resetQuitConfirm();
  }

  function showSection(name) {
    const allowed = (n) => sections.has(n) && (currentMode === 'game' || n !== 'suit');
    if (!allowed(name)) name = currentMode === 'game' ? 'settings' : 'controls';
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
    showSection(section ?? (mode === 'game' ? 'settings' : 'controls'));

    if (document.pointerLockElement && document.pointerLockElement === canvas) {
      try { document.exitPointerLock?.(); } catch {}
    }

    menuEl.hidden = false;
    menuEl.setAttribute('aria-hidden', 'false');
    // Force reflow so opacity/scale transition always plays smoothly
    void menuEl.offsetWidth;
    menuEl.classList.add('open');
    if (menuBtn) menuBtn.classList.add('is-active');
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
    if (menuBtn) menuBtn.classList.remove('is-active');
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
  function onMenuClick(e) {
    // Clicking the backdrop outside the card closes the menu
    if (e.target === menuEl) {
      close({ lockPointer: currentMode === 'game' });
    }
  }

  function onCloseClick() {
    close({ lockPointer: currentMode === 'game' });
  }

  function onResumeClick() {
    close({ lockPointer: true });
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

  function onMuteClick() {
    muted = !muted;
    saveMuted(muted);
    syncSettingsUI();
    onMuteChange?.(muted);
  }

  function onKeyDown(e) {
    if (e.key !== 'Escape' && e.code !== 'Escape') return;
    if (isOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      close({ lockPointer: false });
      return;
    }
    if (isGameStarted?.() && document.pointerLockElement !== canvas) {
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

  menuEl.addEventListener('click', onMenuClick);
  menuEl.addEventListener('keydown', onMenuKeyDown);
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
  muteBtn?.addEventListener('click', onMuteClick);
  for (const input of volumeInputs) input.addEventListener('input', onVolumeInput);
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', onPointerLockError);

  function destroy() {
    clearTimeout(continueTimer);
    menuEl.removeEventListener('click', onMenuClick);
    menuEl.removeEventListener('keydown', onMenuKeyDown);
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
    muteBtn?.removeEventListener('click', onMuteClick);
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
