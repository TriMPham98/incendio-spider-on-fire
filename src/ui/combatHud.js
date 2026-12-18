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
  background: rgba(10, 10, 15, 0.72);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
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

  let lastCharId = '';
  let lastCallout = '';

  function setVisible(v) {
    root.classList.toggle('visible', Boolean(v));
  }

  function render(state) {
    if (!state) return;
    if (state.charId !== lastCharId) {
      lastCharId = state.charId;
      root.style.setProperty('--ch-accent', state.accent);
      root.style.setProperty('--ch-sec', state.secondary);
      heroEl.textContent = state.charName;
    }

    nameMelee.textContent = state.meleeLabel;
    namePull.textContent = state.pullLabel;
    nameSpecial.textContent = state.specialLabel;
    if (state.jumpLabel) nameJump.textContent = state.jumpLabel;

    const comboMax = state.comboMax ?? 4;
    tagMelee.textContent = state.meleeTag || (state.isAir ? `Air ${state.comboStep + 1}/${comboMax}` : `Hit ${state.comboStep + 1}/${comboMax}`);
    tagPull.textContent = state.pullCdFrac > 0.01 ? 'Reeling' : state.hasLock ? 'Locked' : 'Sling';
    tagSpecial.textContent = state.specialCdFrac > 0.01 ? 'Charging' : 'Ready';
    if (state.isAir) {
      tagJump.textContent = state.jumpAirReady ? '2x Jump' : 'Used';
    } else if (state.jumpChain > 0) {
      tagJump.textContent = `Flow x${state.jumpChain + 1}`;
    } else {
      tagJump.textContent = 'Ready';
    }

    const meleeKinds = state.activeKind === 'melee' || state.activeKind === 'air' || state.activeKind === 'air_combo'
      || state.activeKind === 'dash' || state.activeKind === 'heavy' || state.activeKind === 'pull_chain';
    rowMelee.classList.toggle('active', meleeKinds);
    rowPull.classList.toggle('active', state.activeKind === 'pull');
    rowPull.classList.toggle('locked', state.hasLock && state.pullCdFrac <= 0.01);
    rowPull.classList.toggle('cooling', state.pullCdFrac > 0.01);
    rowSpecial.classList.toggle('active', state.activeKind === 'special');
    rowSpecial.classList.toggle('cooling', state.specialCdFrac > 0.01);
    rowJump.classList.toggle('active', Boolean(state.jumpActive));
    rowJump.classList.toggle('cooling', Boolean(state.isAir && !state.jumpAirReady));

    cdPull.style.transform = `scaleX(${state.pullCdFrac.toFixed(3)})`;
    cdSpecial.style.transform = `scaleX(${state.specialCdFrac.toFixed(3)})`;

    for (let i = 0; i < pips.length; i++) {
      pips[i].classList.toggle('hidden', i >= comboMax);
      pips[i].classList.toggle('lit', i < state.comboStep);
    }

    const showChain = (state.chainCount ?? 0) >= 2;
    if (showChain) chainEl.textContent = `${state.chainCount}x Chain`;
    chainEl.classList.toggle('show', showChain);

    if (state.callout !== lastCallout) {
      lastCallout = state.callout;
      if (state.callout) calloutEl.textContent = state.callout;
      calloutEl.classList.toggle('show', Boolean(state.callout));
    }
  }

  return { setVisible, render };
}
