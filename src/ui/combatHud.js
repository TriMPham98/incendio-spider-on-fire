// ===========================================================================
// Compact bottom-right Combat Move Strip HUD showing the active spiderperson's
// 3D melee combo, Web Sling & Pull (with lock state), and Signature Special
// with live cooldown fills and crisp move callouts.
// ===========================================================================

const CSS = `
#combat-hud {
  --ch-accent: #ff6a1a;
  --ch-sec: #ffb830;
  position: fixed; right: 14px; bottom: 14px; z-index: 42;
  display: flex; flex-direction: column; align-items: flex-end; gap: 6px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #fff;
  pointer-events: none;
  opacity: 0;
  transform: translateY(8px);
  transition: opacity 0.4s ease 0.15s, transform 0.4s ease 0.15s;
}
#combat-hud.visible { opacity: 1; transform: translateY(0); }

.ch-callout {
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(10, 10, 14, 0.82);
  border: 1px solid var(--ch-accent);
  box-shadow: 0 0 16px color-mix(in srgb, var(--ch-accent) 45%, transparent);
  font-size: 11px; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase;
  color: var(--ch-sec);
  opacity: 0;
  transform: translateY(4px) scale(0.95);
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.ch-callout.show { opacity: 1; transform: translateY(0) scale(1); }

.ch-panel {
  display: flex; flex-direction: column; gap: 6px;
  min-width: 230px;
  padding: 9px 11px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-right: 3px solid var(--ch-accent);
  background: rgba(10, 10, 15, 0.86);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.45);
}

.ch-header {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 10px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase;
  color: rgba(255, 255, 255, 0.65);
}
.ch-hero { color: var(--ch-accent); }
.ch-chain {
  font-size: 9.5px; font-weight: 800; letter-spacing: 0.14em;
  color: var(--ch-sec);
  opacity: 0;
  transform: scale(0.9);
  transition: opacity 0.14s ease, transform 0.14s ease;
}
.ch-chain.show { opacity: 1; transform: scale(1); }
.ch-pips { display: inline-flex; gap: 4px; align-items: center; }
.ch-pip {
  width: 7px; height: 7px; border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.32);
  background: transparent;
  transition: background 0.14s ease, box-shadow 0.14s ease, transform 0.14s ease;
}
.ch-pip.hidden { display: none; }
.ch-pip.lit {
  background: var(--ch-sec);
  border-color: var(--ch-sec);
  box-shadow: 0 0 8px var(--ch-sec);
  transform: scale(1.15);
}

.ch-moves { display: flex; flex-direction: column; gap: 5px; }
.ch-row {
  position: relative;
  display: flex; align-items: center; gap: 8px;
  padding: 4px 7px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.08);
  overflow: hidden;
  transition: border-color 0.15s ease, background 0.15s ease, opacity 0.15s ease;
}
.ch-row.active {
  border-color: var(--ch-accent);
  background: color-mix(in srgb, var(--ch-accent) 20%, rgba(12, 12, 18, 0.8));
}
.ch-row.locked {
  border-color: var(--ch-sec);
  box-shadow: 0 0 12px color-mix(in srgb, var(--ch-sec) 35%, transparent);
}
.ch-row.cooling { opacity: 0.62; }

.ch-cd {
  position: absolute; left: 0; top: 0; bottom: 0; width: 100%;
  background: color-mix(in srgb, var(--ch-accent) 24%, transparent);
  transform-origin: left;
  transform: scaleX(0);
  pointer-events: none;
}

.ch-key {
  position: relative; z-index: 1;
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 20px; height: 19px; padding: 0 5px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-bottom-width: 2px;
  background: rgba(255, 255, 255, 0.09);
  font-size: 10px; font-weight: 800; letter-spacing: 0.04em;
  color: #fff;
}
.ch-name {
  position: relative; z-index: 1;
  font-size: 11.5px; font-weight: 600; letter-spacing: 0.02em;
  color: rgba(255, 255, 255, 0.94);
  white-space: nowrap;
}
.ch-tag {
  position: relative; z-index: 1;
  margin-left: auto;
  font-size: 9px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase;
  color: rgba(255, 255, 255, 0.5);
}
.ch-row.locked .ch-tag { color: var(--ch-sec); }
.ch-row.ready {
  border-color: var(--ch-sec);
  box-shadow: 0 0 12px color-mix(in srgb, var(--ch-sec) 32%, transparent);
}
.ch-row.ready .ch-tag { color: var(--ch-sec); }

.ch-meters {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 2px 0 3px;
}
.ch-meter {
  display: flex;
  flex-direction: column;
  gap: 2.5px;
}
.ch-meter-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.62);
}
.ch-meter-val {
  color: rgba(255, 255, 255, 0.86);
  font-variant-numeric: tabular-nums;
}
.ch-bar-track {
  position: relative;
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.ch-bar-fill {
  height: 100%;
  width: 100%;
  border-radius: 999px;
  transform-origin: left;
  transform: scaleX(1);
  transition: background 0.15s ease;
}
.ch-bar-fill.web {
  background: linear-gradient(90deg, #b8dcff, #f2f8ff);
  box-shadow: 0 0 8px rgba(190, 224, 255, 0.45);
}
.ch-meter.low .ch-bar-fill.web {
  background: linear-gradient(90deg, #ff7a52, #ffd07a);
  box-shadow: 0 0 8px rgba(255, 122, 82, 0.55);
}
.ch-meter.reloading .ch-bar-fill.web {
  background: repeating-linear-gradient(
    -45deg,
    #ff6b52 0px,
    #ff6b52 6px,
    #ffae66 6px,
    #ffae66 12px
  );
  box-shadow: 0 0 8px rgba(255, 107, 82, 0.55);
}
.ch-meter.reloading .ch-meter-val,
.ch-meter.low .ch-meter-val {
  color: #ff9c7a;
}
.ch-meter.flash .ch-bar-track {
  border-color: #ff7a66;
  box-shadow: 0 0 10px rgba(255, 107, 82, 0.65);
}
.ch-bar-fill.focus {
  background: linear-gradient(90deg, var(--ch-accent), var(--ch-sec));
}
.ch-meter.full .ch-bar-fill.focus {
  box-shadow: 0 0 10px var(--ch-sec);
}
.ch-meter.full .ch-meter-val {
  color: var(--ch-sec);
}
.ch-bar-tick {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 30%;
  width: 1.5px;
  background: rgba(10, 10, 15, 0.72);
  pointer-events: none;
}

.ch-suit-hint {
  font-size: 9.5px; letter-spacing: 0.1em; text-transform: uppercase;
  color: rgba(255, 255, 255, 0.44);
  text-align: right;
  padding-top: 1px;
}
`;

export function createCombatHud() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'combat-hud';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="ch-callout"></div>
    <div class="ch-panel">
      <div class="ch-header">
        <span class="ch-hero">Miles</span>
        <span class="ch-chain"></span>
        <span class="ch-pips"><i class="ch-pip"></i><i class="ch-pip"></i><i class="ch-pip"></i><i class="ch-pip"></i></span>
      </div>
      <div class="ch-meters">
        <div class="ch-meter" data-meter="web">
          <div class="ch-meter-head">
            <span>Web Fluid</span>
            <span class="ch-meter-val" data-val="web">100%</span>
          </div>
          <div class="ch-bar-track"><div class="ch-bar-fill web" data-fill="web"></div></div>
        </div>
        <div class="ch-meter" data-meter="focus">
          <div class="ch-meter-head">
            <span>Focus</span>
            <span class="ch-meter-val" data-val="focus">35%</span>
          </div>
          <div class="ch-bar-track">
            <div class="ch-bar-fill focus" data-fill="focus"></div>
            <span class="ch-bar-tick" title="Empowered Heavy threshold"></span>
          </div>
        </div>
      </div>
      <div class="ch-moves">
        <div class="ch-row" data-row="melee">
          <kbd class="ch-key">F</kbd>
          <span class="ch-name" data-name="melee">Venom Jab</span>
          <span class="ch-tag" data-tag="melee">Combo</span>
        </div>
        <div class="ch-row" data-row="pull">
          <span class="ch-cd" data-cd="pull"></span>
          <kbd class="ch-key">R</kbd>
          <span class="ch-name" data-name="pull">Bio-Web Yank</span>
          <span class="ch-tag" data-tag="pull">Pull</span>
        </div>
        <div class="ch-row" data-row="special">
          <span class="ch-cd" data-cd="special"></span>
          <kbd class="ch-key">C</kbd>
          <span class="ch-name" data-name="special">Venom Blast</span>
          <span class="ch-tag" data-tag="special">Special</span>
        </div>
        <div class="ch-row" data-row="jump">
          <span class="ch-cd" data-cd="jump"></span>
          <kbd class="ch-key">SPC</kbd>
          <span class="ch-name" data-name="jump">Venom Leap</span>
          <span class="ch-tag" data-tag="jump">Air Ready</span>
        </div>
      </div>
      <div class="ch-suit-hint">1 Miles · 2 Gwen · 3 Noir · 4 Peter</div>
    </div>
  `;
  document.body.appendChild(root);

  const calloutEl = root.querySelector('.ch-callout');
  const heroEl = root.querySelector('.ch-hero');
  const chainEl = root.querySelector('.ch-chain');
  const pips = [...root.querySelectorAll('.ch-pip')];
  const rowMelee = root.querySelector('[data-row="melee"]');
  const rowPull = root.querySelector('[data-row="pull"]');
  const rowSpecial = root.querySelector('[data-row="special"]');
  const rowJump = root.querySelector('[data-row="jump"]');
  const nameMelee = root.querySelector('[data-name="melee"]');
  const namePull = root.querySelector('[data-name="pull"]');
  const nameSpecial = root.querySelector('[data-name="special"]');
  const nameJump = root.querySelector('[data-name="jump"]');
  const tagMelee = root.querySelector('[data-tag="melee"]');
  const tagPull = root.querySelector('[data-tag="pull"]');
  const tagSpecial = root.querySelector('[data-tag="special"]');
  const tagJump = root.querySelector('[data-tag="jump"]');
  const cdPull = root.querySelector('[data-cd="pull"]');
  const cdSpecial = root.querySelector('[data-cd="special"]');
  const cdJump = root.querySelector('[data-cd="jump"]');
  const meterWeb = root.querySelector('[data-meter="web"]');
  const meterFocus = root.querySelector('[data-meter="focus"]');
  const fillWeb = root.querySelector('[data-fill="web"]');
  const fillFocus = root.querySelector('[data-fill="focus"]');
  const valWeb = root.querySelector('[data-val="web"]');
  const valFocus = root.querySelector('[data-val="focus"]');

  let lastCharId = '';
  let lastCallout = '';
  let lastVisible = false;
  const txtCache = new Map();
  const clsCache = new Map();
  const tfCache = new Map();
  const setText = (el, v) => {
    if (txtCache.get(el) !== v) { txtCache.set(el, v); el.textContent = v; }
  };
  const setClass = (el, cls, on) => {
    const k = cls;
    let m = clsCache.get(el);
    if (!m) { m = Object.create(null); clsCache.set(el, m); }
    const b = Boolean(on);
    if (m[k] !== b) { m[k] = b; el.classList.toggle(cls, b); }
  };
  const setScaleX = (el, v) => {
    const s = v.toFixed(3);
    if (tfCache.get(el) !== s) { tfCache.set(el, s); el.style.transform = `scaleX(${s})`; }
  };

  function setVisible(v) {
    const b = Boolean(v);
    if (b === lastVisible) return;
    lastVisible = b;
    root.classList.toggle('visible', b);
  }

  function render(state) {
    if (!state) return;
    if (state.charId !== lastCharId) {
      lastCharId = state.charId;
      root.style.setProperty('--ch-accent', state.accent);
      root.style.setProperty('--ch-sec', state.secondary);
      setText(heroEl, state.charName);
    }

    setText(nameMelee, state.meleeLabel);
    setText(namePull, state.pullLabel);
    setText(nameSpecial, state.specialLabel);
    if (state.jumpLabel) setText(nameJump, state.jumpLabel);

    const res = state.resources;
    if (res) {
      const webScale = res.reloading ? res.reloadFrac : res.webFrac;
      setScaleX(fillWeb, webScale);
      setClass(meterWeb, 'reloading', res.reloading);
      setClass(meterWeb, 'low', res.webLow);
      setClass(meterWeb, 'flash', res.dryFlash > 0.15);
      if (res.reloading) {
        setText(valWeb, 'Reloading');
      } else if (res.spamStack > 0) {
        setText(valWeb, `${Math.round(res.webFrac * 100)}% · Hot`);
      } else {
        setText(valWeb, `${Math.round(res.webFrac * 100)}%`);
      }

      setScaleX(fillFocus, res.focusFrac);
      setClass(meterFocus, 'full', res.focusReady);
      setClass(meterFocus, 'flash', res.focusDenyFlash > 0.15);
      setText(valFocus, res.focusReady ? 'MAX' : `${Math.round(res.focus)}%`);
    }

    const comboMax = state.comboMax ?? 4;
    if (state.meleeRecovering) {
      setText(tagMelee, 'Recover');
    } else {
      const baseMeleeTag = state.meleeTag || (state.isAir ? `Air ${state.comboStep + 1}/${comboMax}` : `Hit ${state.comboStep + 1}/${comboMax}`);
      const isHeavyPreview = baseMeleeTag === 'Heavy Branch' || baseMeleeTag === 'Reel Chain' || baseMeleeTag === 'Air Dive';
      setText(tagMelee, isHeavyPreview && state.heavyReady ? `${baseMeleeTag} ⚡` : baseMeleeTag);
    }

    if (res?.reloading) setText(tagPull, 'Reload');
    else if (state.pullNeedsWeb) setText(tagPull, 'Low Web');
    else if (state.pullCdFrac > 0.01) setText(tagPull, 'Reeling');
    else setText(tagPull, state.hasLock ? 'Locked' : 'Sling');

    if (state.specialCdFrac > 0.01) setText(tagSpecial, 'Cooling');
    else if (state.specialNeedsFocus) setText(tagSpecial, res ? `${Math.round(res.focus)}%` : 'Focus');
    else setText(tagSpecial, 'Ready');

    if (state.isAir) {
      setText(tagJump, state.jumpAirReady ? '2x Jump' : 'Used');
    } else if (state.jumpCharging) {
      setText(tagJump, (state.jumpCharge ?? 0) >= 0.99 ? 'Max Leap' : 'Charge');
    } else if (state.jumpChain > 0) {
      setText(tagJump, `Flow x${state.jumpChain + 1}`);
    } else {
      setText(tagJump, 'Ready');
    }

    const meleeKinds = state.activeKind === 'melee' || state.activeKind === 'air' || state.activeKind === 'air_combo'
      || state.activeKind === 'dash' || state.activeKind === 'heavy' || state.activeKind === 'pull_chain';
    const pullBlocked = state.pullCdFrac > 0.01 || Boolean(state.pullNeedsWeb);
    const specialBlocked = state.specialCdFrac > 0.01 || Boolean(state.specialNeedsFocus);
    const chargeMax = Boolean(state.jumpCharging) && (state.jumpCharge ?? 0) >= 0.99;
    setClass(rowMelee, 'active', meleeKinds);
    setClass(rowMelee, 'cooling', Boolean(state.meleeRecovering) && !meleeKinds);
    setClass(rowPull, 'active', state.activeKind === 'pull');
    setClass(rowPull, 'locked', state.hasLock && !pullBlocked);
    setClass(rowPull, 'cooling', pullBlocked);
    setClass(rowSpecial, 'active', state.activeKind === 'special');
    setClass(rowSpecial, 'ready', !specialBlocked);
    setClass(rowSpecial, 'cooling', specialBlocked);
    setClass(rowJump, 'active', state.jumpActive || Boolean(state.jumpCharging));
    setClass(rowJump, 'ready', chargeMax);
    setClass(rowJump, 'cooling', state.isAir && !state.jumpAirReady);

    setScaleX(cdPull, state.pullCdFrac);
    const specialFill = state.specialCdFrac > 0.01
      ? state.specialCdFrac
      : (state.specialNeedsFocus && res ? res.focusFrac : 0);
    setScaleX(cdSpecial, specialFill);
    setScaleX(cdJump, state.jumpCharging ? (state.jumpCharge ?? 0) : 0);

    for (let i = 0; i < pips.length; i++) {
      setClass(pips[i], 'hidden', i >= comboMax);
      setClass(pips[i], 'lit', i < state.comboStep);
    }

    const showChain = (state.chainCount ?? 0) >= 2;
    if (showChain) setText(chainEl, `${state.chainCount}x Chain`);
    setClass(chainEl, 'show', showChain);

    if (state.callout !== lastCallout) {
      lastCallout = state.callout;
      if (state.callout) setText(calloutEl, state.callout);
      setClass(calloutEl, 'show', state.callout);
    }
  }

  return { setVisible, render };
}
