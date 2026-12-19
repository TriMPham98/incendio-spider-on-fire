// In-game & title-screen Menu / Controls overlay controller for Incendio.
// Replaces the legacy single-line bottom HUD with a full controls reference,
// suit switcher, quick settings (mouse sensitivity + audio mute), and actions.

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

function tryRequestPointerLock(el) {
  if (!el || document.pointerLockElement === el) return;
  try {
    const res = el.requestPointerLock?.();
    if (res && typeof res.catch === 'function') res.catch(() => {});
  } catch {}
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
      get isOpen() { return false; },
      destroy() {},
    };
  }

  const closeBtn = menuEl.querySelector('#menu-close-btn');
  const resumeBtn = menuEl.querySelector('#menu-resume-btn');
  const respawnBtn = menuEl.querySelector('#menu-respawn-btn');
  const backTitleBtn = menuEl.querySelector('#menu-back-btn');
  const titleEl = menuEl.querySelector('#menu-heading');
  const subtitleEl = menuEl.querySelector('#menu-subtitle');
  const sensInput = menuEl.querySelector('#menu-sens-input');
  const sensValue = menuEl.querySelector('#menu-sens-value');
  const muteBtn = menuEl.querySelector('#menu-mute-btn');
  const volumeInputs = [...menuEl.querySelectorAll('[data-volume]')];
  const gameOnlyEls = menuEl.querySelectorAll('[data-game-only]');
  const titleOnlyEls = menuEl.querySelectorAll('[data-title-only]');

  let isOpen = false;
  let currentMode = 'game'; // 'game' | 'title'
  let wasPointerLocked = document.pointerLockElement === canvas;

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

  function applyMode(mode) {
    currentMode = mode;
    const inGame = mode === 'game';
    for (const el of gameOnlyEls) el.hidden = !inGame;
    for (const el of titleOnlyEls) el.hidden = inGame;
    if (titleEl) titleEl.textContent = inGame ? 'Menu & Controls' : 'Controls';
    if (subtitleEl) {
      subtitleEl.textContent = inGame
        ? 'Press Esc or Resume to return to Midtown'
        : 'Master movement, wall climbing, and ember-tether swinging';
    }
  }

  function open(mode = isGameStarted?.() ? 'game' : 'title') {
    if (isOpen && currentMode === mode) return;
    isOpen = true;
    applyMode(mode);

    if (document.pointerLockElement && document.pointerLockElement === canvas) {
      try { document.exitPointerLock?.(); } catch {}
    }

    menuEl.hidden = false;
    menuEl.setAttribute('aria-hidden', 'false');
    // Force reflow so opacity/scale transition always plays smoothly
    void menuEl.offsetWidth;
    menuEl.classList.add('open');
    if (menuBtn) menuBtn.classList.add('is-active');
    onOpenChange?.(true);

    const focusTarget = mode === 'game' ? (resumeBtn || closeBtn) : (backTitleBtn || closeBtn);
    requestAnimationFrame(() => focusTarget?.focus?.({ preventScroll: true }));
  }

  function close({ lockPointer = false } = {}) {
    if (!isOpen) return;
    isOpen = false;
    menuEl.classList.remove('open');
    menuEl.setAttribute('aria-hidden', 'true');
    if (menuBtn) menuBtn.classList.remove('is-active');
    onOpenChange?.(false);

    if (lockPointer && isGameStarted?.()) {
      tryRequestPointerLock(canvas);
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

  // Event listeners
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

  function onPointerLockChange() {
    const lockedNow = document.pointerLockElement === canvas;
    if (wasPointerLocked && !lockedNow && isGameStarted?.() && !isOpen) {
      open('game');
    }
    wasPointerLocked = lockedNow;
  }

  menuEl.addEventListener('click', onMenuClick);
  closeBtn?.addEventListener('click', onCloseClick);
  backTitleBtn?.addEventListener('click', onCloseClick);
  resumeBtn?.addEventListener('click', onResumeClick);
  respawnBtn?.addEventListener('click', onRespawnClick);
  menuBtn?.addEventListener('click', onMenuBtnClick);
  titleControlsBtn?.addEventListener('click', onTitleControlsClick);
  sensInput?.addEventListener('input', onSensInput);
  muteBtn?.addEventListener('click', onMuteClick);
  for (const input of volumeInputs) input.addEventListener('input', onVolumeInput);
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('pointerlockchange', onPointerLockChange);

  function destroy() {
    menuEl.removeEventListener('click', onMenuClick);
    closeBtn?.removeEventListener('click', onCloseClick);
    backTitleBtn?.removeEventListener('click', onCloseClick);
    resumeBtn?.removeEventListener('click', onResumeClick);
    respawnBtn?.removeEventListener('click', onRespawnClick);
    menuBtn?.removeEventListener('click', onMenuBtnClick);
    titleControlsBtn?.removeEventListener('click', onTitleControlsClick);
    sensInput?.removeEventListener('input', onSensInput);
    muteBtn?.removeEventListener('click', onMuteClick);
    for (const input of volumeInputs) input.removeEventListener('input', onVolumeInput);
    window.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
  }

  return {
    open,
    close,
    toggle,
    get isOpen() { return isOpen; },
    destroy,
  };
}
