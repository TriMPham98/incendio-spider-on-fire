// ===========================================================================
// Shared Tactical-Flow Resource Economy:
//   1. Web Fluid (0..webMax) — fuels LMB swings (with anti-spam beat & rapid
//      re-latch surcharge), W-reel boost drain, RMB Web-Zips, and R Web-Pulls.
//      Regens fast while grounded/wall-running/climbing/perching, trickles in
//      free-fall, refunds on perfect upswing releases / Point Launches / combo
//      finishers, and triggers a crisp cartridge reload lockout when emptied.
//   2. Combat Focus (0..100) — built by F melee hits, dodges, wall-kicks,
//      street-skimming, and stylish swing releases. Spent on C Signature
//      Special (100 Focus) and empowered Heavy / Pull-Chain / Air Dive (30).
//
// Zero per-frame allocations on hot paths.
// ===========================================================================

export const FOCUS_MAX = 100;
export const FOCUS_START = 35;
export const FOCUS_HEAVY_COST = 30;
export const FOCUS_SPECIAL_COST = 100;

export const SWING_REFIRE_CD = 0.5;       // s minimum beat after releasing a swing before LMB can fire again
export const SWING_REFIRE_PERFECT = 0.15;  // s that beat shrinks to after a real swing let go at the right moment
export const SWING_COMMIT = 1.0;          // s minimum between two swing shots, however early the first is let go
export const SWING_SPAM_WINDOW = 1.20;    // s window where immediate re-latches incur escalating fluid surcharge
export const SWING_SPAM_STEP = 0.55;      // +55% fluid cost per rapid re-latch stack (up to 3 stacks)
export const SWING_SPAM_MAX = 3;
export const WEB_REGEN_DELAY = 0.28;      // s brief pause after spending web fluid before regen resumes
export const WEB_LOW_FRAC = 0.25;         // fraction below which low-fluid cues activate

export const RESOURCE_PROFILES = {
  peter: {
    webMax: 120,
    reloadTime: 0.95,
    swingCost: 14,
    zipCost: 32,
    pullCost: 26,
    reelDrain: 5.5,
    webRegenAir: 3.5,
    webRegenParkour: 28,
    perfectRefund: 12,
    pointLaunchRefund: 16,
    finisherRefund: 8,
    focusMeleeGain: 13,
    focusSwingGain: 14,
    focusDodgeGain: 12,
    focusWallKickGain: 9,
    heavyDmgMul: 1.25,
    specialDmgMul: 1.0,
  },
  miles: {
    webMax: 100,
    reloadTime: 1.10,
    swingCost: 14,
    zipCost: 32,
    pullCost: 28,
    reelDrain: 6.0,
    webRegenAir: 3.5,
    webRegenParkour: 26,
    perfectRefund: 12,
    pointLaunchRefund: 16,
    finisherRefund: 8,
    focusMeleeGain: 16,
    focusSwingGain: 15,
    focusDodgeGain: 15,
    focusWallKickGain: 10,
    heavyDmgMul: 1.25,
    specialDmgMul: 1.18,
  },
  gwen: {
    webMax: 100,
    reloadTime: 1.05,
    swingCost: 11.5,
    zipCost: 28,
    pullCost: 25,
    reelDrain: 4.5,
    webRegenAir: 5.2,
    webRegenParkour: 33,
    perfectRefund: 13,
    pointLaunchRefund: 16,
    finisherRefund: 8,
    focusMeleeGain: 13,
    focusSwingGain: 16,
    focusDodgeGain: 14,
    focusWallKickGain: 12,
    heavyDmgMul: 1.22,
    specialDmgMul: 1.0,
  },
  noir: {
    webMax: 92,
    reloadTime: 1.20,
    swingCost: 15,
    zipCost: 34,
    pullCost: 28,
    reelDrain: 6.5,
    webRegenAir: 3.0,
    webRegenParkour: 24,
    perfectRefund: 11,
    pointLaunchRefund: 15,
    finisherRefund: 9,
    focusMeleeGain: 18,
    focusSwingGain: 12,
    focusDodgeGain: 13,
    focusWallKickGain: 9,
    heavyDmgMul: 1.38,
    specialDmgMul: 1.08,
  },
  incendio: {
    webMax: 100,
    reloadTime: 1.10,
    swingCost: 14,
    zipCost: 32,
    pullCost: 28,
    reelDrain: 6.0,
    webRegenAir: 3.5,
    webRegenParkour: 27,
    perfectRefund: 12,
    pointLaunchRefund: 16,
    finisherRefund: 8,
    focusMeleeGain: 14,
    focusSwingGain: 14,
    focusDodgeGain: 13,
    focusWallKickGain: 10,
    heavyDmgMul: 1.25,
    specialDmgMul: 1.05,
  },
};

RESOURCE_PROFILES.prowler = { ...RESOURCE_PROFILES.noir };

export function getResourceProfile(charId) {
  return RESOURCE_PROFILES[charId] ?? RESOURCE_PROFILES.incendio;
}

export function createResources({ getCharacter, audio = null } = {}) {
  const charId = () => getCharacter?.() || 'incendio';
  let lastChar = charId();
  let profile = getResourceProfile(lastChar);

  let web = profile.webMax;
  let reloading = false;
  let reloadTimer = 0;
  let reloadDuration = profile.reloadTime;
  let regenDelay = 0;

  let swingRefireCd = 0;
  let rapidWindow = 0;
  let spamStack = 0;

  let focus = FOCUS_START;
  let wasFocusFull = focus >= FOCUS_MAX;
  let dodgeFocusCd = 0;
  let dryFlash = 0;
  let focusDenyFlash = 0;
  let dryAudioCd = 0;

  // Reusable HUD snapshot (zero per-frame GC)
  const _hud = {
    web: web,
    webMax: profile.webMax,
    webFrac: 1,
    reloading: false,
    reloadFrac: 0,
    webLow: false,
    swingCdFrac: 0,
    spamStack: 0,
    canPull: true,
    canZip: true,
    focus: focus,
    focusMax: FOCUS_MAX,
    focusFrac: focus / FOCUS_MAX,
    focusReady: false,
    heavyReady: true,
    dryFlash: 0,
    focusDenyFlash: 0,
  };

  function syncProfile() {
    const cur = charId();
    if (cur === lastChar) return;
    const prevMax = profile.webMax;
    lastChar = cur;
    profile = getResourceProfile(cur);
    // Preserve proportion when switching suits so swapping characters never grants a free refill
    if (!reloading && prevMax > 0) {
      web = Math.min(profile.webMax, (web / prevMax) * profile.webMax);
    }
    reloadDuration = profile.reloadTime;
  }

  function startReload() {
    if (reloading) return;
    reloading = true;
    reloadDuration = profile.reloadTime;
    reloadTimer = reloadDuration;
    web = 0;
    spamStack = 0;
    rapidWindow = 0;
    audio?.webReloadStart?.(charId());
  }

  function triggerDryCue(side = 0) {
    dryFlash = 1;
    if (dryAudioCd <= 0) {
      dryAudioCd = 0.24;
      audio?.webDry?.(charId(), { side });
    }
  }

  function triggerFocusDenyCue() {
    focusDenyFlash = 1;
    if (dryAudioCd <= 0) {
      dryAudioCd = 0.24;
      audio?.focusDenied?.(charId());
    }
  }

  function addFocus(amount) {
    if (amount <= 0) return;
    const prev = focus;
    focus = Math.min(FOCUS_MAX, focus + amount);
    if (!wasFocusFull && focus >= FOCUS_MAX) {
      wasFocusFull = true;
      audio?.focusReady?.(charId());
    } else if (prev < FOCUS_MAX && focus < FOCUS_MAX) {
      wasFocusFull = false;
    }
  }

  function addWeb(amount) {
    if (amount <= 0) return;
    if (reloading) {
      // Stylish parkour/combat while reloading shaves time off the cartridge swap
      reloadTimer = Math.max(0.05, reloadTimer - (amount / profile.webMax) * 0.45);
      return;
    }
    web = Math.min(profile.webMax, web + amount);
  }

  // ---------------------------------------------------------------- Web API

  function getSwingCost() {
    syncProfile();
    const stack = rapidWindow > 0 ? Math.min(SWING_SPAM_MAX, spamStack + 1) : 0;
    return profile.swingCost * (1 + SWING_SPAM_STEP * stack);
  }

  function canSwing() {
    syncProfile();
    return !reloading && swingRefireCd <= 0 && web >= 1;
  }

  function canZip() {
    syncProfile();
    return !reloading && web >= profile.zipCost;
  }

  function canPull() {
    syncProfile();
    return !reloading && web >= profile.pullCost;
  }

  function trySpendSwing(side = 0) {
    syncProfile();
    if (reloading) {
      triggerDryCue(side);
      return false;
    }
    if (swingRefireCd > 0) {
      return false;
    }
    if (web < 1) {
      startReload();
      triggerDryCue(side);
      return false;
    }
    if (rapidWindow > 0) {
      spamStack = Math.min(SWING_SPAM_MAX, spamStack + 1);
    } else {
      spamStack = 0;
    }
    const cost = profile.swingCost * (1 + SWING_SPAM_STEP * spamStack);
    swingRefireCd = SWING_COMMIT;
    rapidWindow = SWING_SPAM_WINDOW;
    regenDelay = WEB_REGEN_DELAY;
    web = Math.max(0, web - cost);
    if (web <= 0.01) {
      // Let this final strand play out, then cartridge swap locks out further shots
      startReload();
    }
    return true;
  }

  function trySpendZip(side = 0) {
    syncProfile();
    if (reloading || web < profile.zipCost) {
      triggerDryCue(side);
      return false;
    }
    regenDelay = WEB_REGEN_DELAY;
    web = Math.max(0, web - profile.zipCost);
    if (web <= 0.01) startReload();
    return true;
  }

  function trySpendPull(side = 0) {
    syncProfile();
    if (reloading || web < profile.pullCost) {
      triggerDryCue(side);
      return false;
    }
    regenDelay = WEB_REGEN_DELAY;
    web = Math.max(0, web - profile.pullCost);
    if (web <= 0.01) startReload();
    return true;
  }

  /** Drain fluid continuously while actively reeling/pumping with W during a swing. Returns true if reel boost is fueled. */
  function consumeReel(dt) {
    syncProfile();
    if (reloading || web <= 0.01) return false;
    regenDelay = WEB_REGEN_DELAY;
    web = Math.max(0, web - profile.reelDrain * dt);
    if (web <= 0.01) {
      startReload();
      return false;
    }
    return true;
  }

  /** Called when an LMB swing ends so the crisp anti-spam re-fire beat kicks in. */
  function onSwingRelease({ wasZip = false, isPerfect = false, earned = false } = {}) {
    syncProfile();
    if (!wasZip) swingRefireCd = earned ? SWING_REFIRE_PERFECT : Math.max(swingRefireCd, SWING_REFIRE_CD);
    if (isPerfect) {
      spamStack = 0;
      rapidWindow = 0;
      addWeb(profile.perfectRefund);
      addFocus(profile.focusSwingGain);
    }
  }

  function onPointLaunch() {
    syncProfile();
    spamStack = 0;
    rapidWindow = 0;
    swingRefireCd = 0;
    addWeb(profile.pointLaunchRefund);
    addFocus(14);
  }

  function onWallKick() {
    syncProfile();
    spamStack = 0;
    addFocus(profile.focusWallKickGain);
  }

  function onAirTrick() {
    syncProfile();
    spamStack = 0;
    addFocus(8);
    addWeb(6);
  }

  /** The `count`th car in a row vaulted without a break. */
  function onCarCombo(count) {
    syncProfile();
    addFocus(Math.min(12, 3 + 2 * count));
    addWeb(5);
  }

  function onNearMiss() {
    syncProfile();
    addFocus(10);
    addWeb(6);
  }

  function onDodge(isLandingSave = false) {
    syncProfile();
    if (dodgeFocusCd > 0 && !isLandingSave) return;
    dodgeFocusCd = 1.0;
    addFocus(profile.focusDodgeGain * (isLandingSave ? 1.3 : 1.0));
  }

  // ---------------------------------------------------------------- Focus API

  function canSpecial() {
    syncProfile();
    return focus >= FOCUS_SPECIAL_COST - 0.01;
  }

  function trySpendSpecial() {
    syncProfile();
    if (focus < FOCUS_SPECIAL_COST - 0.01) {
      triggerFocusDenyCue();
      return false;
    }
    focus = 0;
    wasFocusFull = false;
    return true;
  }

  /** Spends 30 Focus for empowered Heavy / Pull-Chain / Air Dive if available; returns true if empowered. */
  function trySpendHeavyEmpower() {
    syncProfile();
    if (focus < FOCUS_HEAVY_COST - 0.01) return false;
    focus = Math.max(0, focus - FOCUS_HEAVY_COST);
    if (focus < FOCUS_MAX) wasFocusFull = false;
    return true;
  }

  /** Called when a melee/dash/air_combo strike connects (or clips a wall/finishes a string). */
  function onCombatHit({ kind = 'melee', comboIndex = 0, isFinisher = false, hitEntity = false, hitWall = false } = {}) {
    syncProfile();
    if (kind === 'special') return;
    // Empowered finishers spend Focus rather than farming it back on the same hit
    if (kind === 'heavy' || kind === 'pull_chain' || kind === 'air') {
      if (hitEntity) addWeb(profile.finisherRefund);
      return;
    }
    const stepMul = 0.85 + Math.min(3, comboIndex) * 0.16;
    if (hitEntity) {
      addFocus(profile.focusMeleeGain * stepMul);
      if (isFinisher) addWeb(profile.finisherRefund);
    } else if (hitWall || isFinisher) {
      // Smaller city-practice trickle so solo free-roam combos still feel rewarding
      addFocus(profile.focusMeleeGain * 0.32 * stepMul);
    }
  }

  function update(dt, state = {}) {
    syncProfile();
    if (dt <= 0) return;

    swingRefireCd = Math.max(0, swingRefireCd - dt);
    regenDelay = Math.max(0, regenDelay - dt);
    dodgeFocusCd = Math.max(0, dodgeFocusCd - dt);
    dryAudioCd = Math.max(0, dryAudioCd - dt);
    dryFlash = Math.max(0, dryFlash - dt * 2.8);
    focusDenyFlash = Math.max(0, focusDenyFlash - dt * 2.8);

    if (rapidWindow > 0) {
      rapidWindow = Math.max(0, rapidWindow - dt);
      if (rapidWindow <= 0) spamStack = 0;
    }

    const parkour = Boolean(state.grounded || state.wallRun || state.climbing || state.perching);
    if (parkour) {
      // Touching ground/walls cleanly resets rapid-swing spam stack
      spamStack = 0;
      rapidWindow = 0;
    }
    if (state.grounded && !state.swinging) swingRefireCd = 0; // a hop off the ground is always a fresh start

    if (reloading) {
      const rate = parkour ? 1.25 : 1.0;
      reloadTimer -= dt * rate;
      if (reloadTimer <= 0) {
        reloading = false;
        reloadTimer = 0;
        web = profile.webMax;
        audio?.webReloadDone?.(charId());
      }
    } else if (!state.swinging && !state.zipping && regenDelay <= 0 && web < profile.webMax) {
      const rate = parkour ? profile.webRegenParkour : profile.webRegenAir;
      web = Math.min(profile.webMax, web + rate * dt);
    }

    // Carving low over asphalt on a swing builds a crisp trickle of Focus
    if (state.skimIntensity > 0.45) {
      addFocus(6.5 * state.skimIntensity * dt);
    }
  }

  function reset() {
    syncProfile();
    web = profile.webMax;
    reloading = false;
    reloadTimer = 0;
    regenDelay = 0;
    swingRefireCd = 0;
    rapidWindow = 0;
    spamStack = 0;
    focus = FOCUS_START;
    wasFocusFull = false;
    dodgeFocusCd = 0;
    dryFlash = 0;
    focusDenyFlash = 0;
  }

  function getHudState() {
    syncProfile();
    const webFrac = profile.webMax > 0 ? Math.max(0, Math.min(1, web / profile.webMax)) : 0;
    _hud.web = web;
    _hud.webMax = profile.webMax;
    _hud.webFrac = webFrac;
    _hud.reloading = reloading;
    _hud.reloadFrac = reloading && reloadDuration > 0 ? Math.max(0, Math.min(1, 1 - reloadTimer / reloadDuration)) : 0;
    _hud.webLow = !reloading && webFrac <= WEB_LOW_FRAC;
    _hud.swingCdFrac = swingRefireCd > 0 ? Math.min(1, swingRefireCd / SWING_COMMIT) : 0;
    _hud.spamStack = spamStack;
    _hud.canPull = !reloading && web >= profile.pullCost;
    _hud.canZip = !reloading && web >= profile.zipCost;
    _hud.focus = focus;
    _hud.focusMax = FOCUS_MAX;
    _hud.focusFrac = Math.max(0, Math.min(1, focus / FOCUS_MAX));
    _hud.focusReady = focus >= FOCUS_SPECIAL_COST - 0.01;
    _hud.heavyReady = focus >= FOCUS_HEAVY_COST - 0.01;
    _hud.dryFlash = dryFlash;
    _hud.focusDenyFlash = focusDenyFlash;
    return _hud;
  }

  return {
    update,
    reset,
    getHudState,
    getSwingCost,
    canSwing,
    canZip,
    canPull,
    trySpendSwing,
    trySpendZip,
    trySpendPull,
    consumeReel,
    onSwingRelease,
    onPointLaunch,
    onWallKick,
    onAirTrick,
    onNearMiss,
    onCarCombo,
    onDodge,
    canSpecial,
    trySpendSpecial,
    trySpendHeavyEmpower,
    onCombatHit,
    get profile() { syncProfile(); return profile; },
    get web() { syncProfile(); return web; },
    get webMax() { syncProfile(); return profile.webMax; },
    get webFrac() { syncProfile(); return profile.webMax > 0 ? web / profile.webMax : 0; },
    get reloading() { return reloading; },
    get reloadFrac() { return reloading && reloadDuration > 0 ? Math.max(0, Math.min(1, 1 - reloadTimer / reloadDuration)) : 0; },
    get webLow() { syncProfile(); return !reloading && web / profile.webMax <= WEB_LOW_FRAC; },
    get swingRefireCd() { return swingRefireCd; },
    get spamStack() { return spamStack; },
    get focus() { return focus; },
    get focusFrac() { return focus / FOCUS_MAX; },
    get focusReady() { return focus >= FOCUS_SPECIAL_COST - 0.01; },
    get heavyReady() { return focus >= FOCUS_HEAVY_COST - 0.01; },
    get heavyDmgMul() { syncProfile(); return profile.heavyDmgMul; },
    get specialDmgMul() { syncProfile(); return profile.specialDmgMul; },
  };
}
