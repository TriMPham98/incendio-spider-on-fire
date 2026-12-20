// ===========================================================================
// Compact bottom-right Combat Move Strip HUD showing the active spiderperson's
// 3D melee combo, Web Sling & Pull (with lock state), and Signature Special
// with live cooldown fills and crisp move callouts.
// ===========================================================================

const CSS = `
#combat-hud {
  --ch-accent: #ff6a1a;
  --ch-sec: #ffb830;
  position: fixed; right: 0; bottom: 0; z-index: 42;
  display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
  font: 600 17px/1.1 var(--ui-font);
  color: var(--text);
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.3s ease 0.1s;
}
#combat-hud.visible { opacity: 1; }

.ch-callout {
  margin-right: 24px; padding: 3px 18px 6px;
  background: var(--ch-sec); color: var(--ink);
  font: italic 800 26px/1 var(--ui-font);
  clip-path: polygon(9px 0, 100% 0, calc(100% - 9px) 100%, 0 100%);
  opacity: 0;
  transform: translateX(14px);
  transition: opacity 0.12s ease, transform 0.16s cubic-bezier(0.16, 1, 0.3, 1);
}
.ch-callout.show { opacity: 1; transform: none; }

/* Corner slab: the pause menu's slant, mirrored */
.ch-panel {
  position: relative;
  width: 246px;
  padding: 11px 20px 13px 58px;
}
.ch-panel::before, .ch-panel::after {
  content: ""; position: absolute; inset: 0; z-index: -1;
  clip-path: polygon(48px 0, 100% 0, 100% 100%, 0 100%);
}
.ch-panel::before { left: -5px; background: var(--ch-accent); }
.ch-panel::after { background: var(--ink); }

.ch-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ch-hero { font: italic 800 28px/1 var(--ui-font); text-transform: uppercase; color: var(--ch-accent); }
.ch-chain { font-weight: 700; color: var(--ch-sec); opacity: 0; transition: opacity 0.12s ease; }
.ch-chain.show { opacity: 1; }
.ch-pips { display: inline-flex; gap: 4px; }
.ch-pip { width: 7px; height: 15px; transform: skewX(-12deg); background: rgba(206, 216, 255, 0.24); transition: background 0.1s ease; }
.ch-pip.hidden { display: none; }
.ch-pip.lit { background: var(--ch-sec); }

.ch-meters { display: flex; flex-direction: column; gap: 5px; margin: 6px 0 8px; }
.ch-meter-head { display: flex; justify-content: space-between; font-size: 15px; color: var(--text-dim); }
.ch-meter-val { color: var(--text); font-variant-numeric: tabular-nums; }
.ch-bar-track { position: relative; height: 8px; margin-top: 2px; overflow: hidden; transform: skewX(-12deg); background: rgba(206, 216, 255, 0.2); }
.ch-bar-fill { height: 100%; transform-origin: left; }
.ch-bar-fill.web { background: #dcecff; }
.ch-meter.low .ch-bar-fill.web { background: #ff8a5c; }
.ch-meter.reloading .ch-bar-fill.web { background: repeating-linear-gradient(-45deg, #ff6b52 0 6px, #ffae66 6px 12px); }
.ch-meter.reloading .ch-meter-val, .ch-meter.low .ch-meter-val { color: #ff9c7a; }
.ch-meter.flash .ch-bar-track { outline: 2px solid #ff7a66; }
.ch-bar-fill.focus { background: var(--ch-accent); }
.ch-meter.full .ch-bar-fill.focus { background: var(--ch-sec); }
.ch-meter.full .ch-meter-val { color: var(--ch-sec); }
.ch-bar-tick { position: absolute; top: 0; bottom: 0; left: 30%; width: 2px; background: var(--ink); }

.ch-moves { display: flex; flex-direction: column; gap: 3px; }
.ch-row { position: relative; display: flex; align-items: center; gap: 9px; padding: 2px 6px 3px 2px; }
.ch-row.active { background: color-mix(in srgb, var(--ch-accent) 45%, transparent); }
.ch-row.cooling .ch-key, .ch-row.cooling .ch-name { opacity: 0.55; }
.ch-cd {
  position: absolute; inset: 0;
  background: color-mix(in srgb, var(--ch-accent) 34%, transparent);
  transform-origin: left; transform: scaleX(0);
}
.ch-key { position: relative; min-width: 26px; height: 21px; padding: 0 5px; }
.ch-row.ready .ch-key, .ch-row.locked .ch-key { background: var(--ch-sec); }
.ch-name { position: relative; white-space: nowrap; }
.ch-tag { position: relative; margin-left: auto; font-size: 15px; white-space: nowrap; color: var(--text-dim); }
.ch-row.locked .ch-tag, .ch-row.ready .ch-tag { color: var(--ch-sec); }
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
          <kbd class="ch-key">Space</kbd>
          <span class="ch-name" data-name="jump">Venom Leap</span>
          <span class="ch-tag" data-tag="jump">Air Ready</span>
        </div>
      </div>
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

    const sanctuary = Boolean(state.sanctuary);
    const comboMax = state.comboMax ?? 4;
    if (sanctuary) {
      setText(tagMelee, 'Sanctuary');
      setText(tagPull, 'Sanctuary');
      setText(tagSpecial, 'Sanctuary');
    } else {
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
    }

    if (state.isAir) {
      setText(tagJump, state.jumpAirReady ? '2x Jump' : 'Used');
    } else if (state.jumpCharging) {
      setText(tagJump, (state.jumpCharge ?? 0) >= 0.99 ? 'Max Leap' : 'Charge');
    } else if (state.jumpChain > 0) {
      setText(tagJump, `Flow x${state.jumpChain + 1}`);
    } else {
      setText(tagJump, 'Ready');
    }

    const meleeKinds = !sanctuary && (state.activeKind === 'melee' || state.activeKind === 'air' || state.activeKind === 'air_combo'
      || state.activeKind === 'dash' || state.activeKind === 'heavy' || state.activeKind === 'pull_chain');
    const pullBlocked = sanctuary || state.pullCdFrac > 0.01 || Boolean(state.pullNeedsWeb);
    const specialBlocked = sanctuary || state.specialCdFrac > 0.01 || Boolean(state.specialNeedsFocus);
    const chargeMax = Boolean(state.jumpCharging) && (state.jumpCharge ?? 0) >= 0.99;
    setClass(rowMelee, 'active', meleeKinds);
    setClass(rowMelee, 'cooling', sanctuary || (Boolean(state.meleeRecovering) && !meleeKinds));
    setClass(rowPull, 'active', !sanctuary && state.activeKind === 'pull');
    setClass(rowPull, 'locked', !sanctuary && state.hasLock && !pullBlocked);
    setClass(rowPull, 'cooling', pullBlocked);
    setClass(rowSpecial, 'active', !sanctuary && state.activeKind === 'special');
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
