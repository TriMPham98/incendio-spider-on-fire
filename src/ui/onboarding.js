// First-run prompts that teach swinging by doing it: look, leave the roof, swing, let go on
// the upswing, zip. Each step clears when the player performs it, in any order, so someone who
// already knows the moves is never held back. Progress survives a reload.
const KEY = 'incendio.tutorial';
const STEPS = ['look', 'leap', 'swing', 'release', 'zip'];

const LOOK_TURN = 0.9;      // radians of camera turn that count as looking around
const LEAP_DROP = 4;        // metres below the takeoff spot: a hop on the roof does not count
const STREET_Y = 8;         // lower than this there is no roof to leap from
const SWING_HOLD = 0.6;     // seconds on a latched line
const GOOD_RELEASE = 0.6;   // swing.lastReleaseQuality, 0..1
const RELEASE_TRIES = 4;    // after this many swings the timing tip has been seen enough
const SWEET = 0.72;         // same threshold the aim reticle brightens at
const PRAISE_TIME = 1.1;
const OUTRO_TIME = 6;

const PROMPTS = {
  look: ['<kbd>Mouse</kbd> Look around', 'Webs go where you look'],
  leap: ['<kbd>W</kbd> + <kbd>Space</kbd> Run and leap off the roof', 'Falling never hurts you'],
  swing: ['Hold <kbd>LMB</kbd> to swing', 'Look ahead and up at a building, then keep holding'],
  release: ['Let go of <kbd>LMB</kbd> on the way up', 'The reticle brightens when the timing is right'],
  releaseNow: ['Let go now!', 'Rising fast: this is the moment'],
  zip: ['<kbd>RMB</kbd> Zip straight to a spot', 'Aim at a rooftop or a wall'],
  outro: ['You can swing', 'Every other move is in <kbd>Esc</kbd> Menu, under Controls'],
};
const PRAISE = { look: 'Good', swing: 'You are swinging', release: 'Clean release', zip: 'Zipped' };

const CSS = `
#tutorial { position: fixed; left: 50%; bottom: 17vh; z-index: 43; transform: translate(-50%, 8px); width: max-content; max-width: min(440px, 92vw); box-sizing: border-box; padding: 12px 20px 11px; border-radius: 12px; border: 1px solid rgba(255,255,255,.16); background: rgba(10,10,15,.8); box-shadow: 0 6px 24px rgba(0,0,0,.45); color: #fff; text-align: center; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; pointer-events: none; opacity: 0; transition: opacity .22s ease, transform .22s ease, border-color .15s ease; }
#tutorial.visible { opacity: 1; transform: translate(-50%, 0); }
#tutorial.now { border-color: #ffb830; }
#tutorial.done { border-color: #3be87a; }
#tutorial .tu-line { font-size: 16px; font-weight: 650; line-height: 1.5; }
#tutorial .tu-sub { margin-top: 2px; font-size: 12.5px; line-height: 1.4; color: rgba(255,255,255,.72); }
#tutorial .tu-sub:empty { display: none; }
#tutorial kbd { display: inline-block; padding: 1px 7px; margin: 0 2px; border-radius: 5px; border: 1px solid rgba(255,255,255,.3); border-bottom: 2px solid #ff7a24; background: rgba(255,255,255,.1); font: 700 .82em/1.5 inherit; font-family: inherit; }
#tutorial .tu-dots { display: flex; justify-content: center; gap: 6px; margin-top: 8px; }
#tutorial .tu-dots i { width: 6px; height: 6px; border-radius: 50%; background: rgba(255,255,255,.24); }
#tutorial .tu-dots i.on { background: #ff7a24; }
@media (max-width: 1000px), (max-height: 520px) { #tutorial { bottom: auto; top: 14px; max-width: calc(100vw - 440px); min-width: 210px; } }
@media (max-width: 660px) { #tutorial { top: 210px; max-width: 92vw; } }
@media (prefers-reduced-motion: reduce) { #tutorial { transition: none; } }
`;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) return { off: Boolean(saved.off), done: new Set(STEPS.filter((s) => saved.done?.includes(s))) };
  } catch {}
  return { off: false, done: new Set() };
}

/** `toggle` is the settings checkbox: checked while prompts are running, re-checking starts over. */
export function createOnboarding({ player, toggle }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'tutorial';
  root.innerHTML = `<div aria-live="polite"><div class="tu-line"></div><div class="tu-sub"></div></div>
    <div class="tu-dots" aria-hidden="true">${'<i></i>'.repeat(STEPS.length)}</div>`;
  document.body.appendChild(root);
  const line = root.querySelector('.tu-line');
  const sub = root.querySelector('.tu-sub');
  const dots = [...root.querySelectorAll('.tu-dots i')];

  const swing = player.swing;
  let { off, done } = load();
  let shown = '';
  let turned = 0, lastYaw = 0, takeoffY = 0, holdTime = 0, releases = 0, lastRelease = 0, wasSwing = false;
  let praise = '', praiseLeft = 0, outroLeft = 0;

  function resetProbes() {
    turned = holdTime = releases = 0;
    takeoffY = player.object.position.y;
    lastYaw = player.yaw;
    lastRelease = swing.releaseCount;
    wasSwing = false;
  }
  resetProbes();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ off, done: [...done] })); } catch {}
    if (toggle) toggle.checked = !off;
  }
  if (toggle) toggle.checked = !off;

  toggle?.addEventListener('input', () => {
    off = !toggle.checked;
    praiseLeft = outroLeft = 0;
    if (!off) {
      done.clear();
      resetProbes();
    }
    save();
  });

  function complete(step) {
    if (done.has(step)) return;
    const current = STEPS.find((s) => !done.has(s));
    done.add(step);
    // no praise for the leap: they are falling, and need the swing prompt right away
    if (step === current && PRAISE[step]) {
      praise = step;
      praiseLeft = PRAISE_TIME;
    }
    if (done.size === STEPS.length) {
      off = true;
      outroLeft = OUTRO_TIME;
    }
    save();
  }

  function watch(dt) {
    const yaw = player.yaw;
    turned += Math.abs(yaw - lastYaw);
    lastYaw = yaw;
    if (turned > LOOK_TURN) complete('look');

    const y = player.object.position.y;
    if (player.grounded) takeoffY = y;
    else if (y < takeoffY - LEAP_DROP) complete('leap');

    const swinging = swing.latched && !swing.zipping;
    holdTime = swinging ? holdTime + dt : 0;
    if (holdTime > SWING_HOLD) {
      complete('leap');
      complete('swing');
    }
    if (swing.releaseCount !== lastRelease) {
      lastRelease = swing.releaseCount;
      if (wasSwing && done.has('swing')) {
        releases++;
        if (swing.lastReleaseQuality >= GOOD_RELEASE || releases >= RELEASE_TRIES) complete('release');
      }
    }
    wasSwing = swinging;
    if (swing.zipping && swing.latched) complete('zip');
  }

  function render(key, isPraise) {
    const id = isPraise ? `+${key}` : key;
    root.classList.toggle('now', id === 'releaseNow');
    root.classList.toggle('done', isPraise);
    if (id === shown) return;
    shown = id;
    const [a, b] = isPraise ? [PRAISE[key], ''] : PROMPTS[key];
    line.innerHTML = a;
    sub.innerHTML = b;
    dots.forEach((d, i) => d.classList.toggle('on', done.has(STEPS[i])));
  }

  return {
    /** Call once per simulated frame. `visible` hides the card without losing progress. */
    update(dt, visible) {
      if (!off) watch(dt);
      let key = null, isPraise = false;
      if (praiseLeft > 0) {
        if (visible) praiseLeft -= dt;
        key = praise;
        isPraise = true;
      } else if (outroLeft > 0) {
        if (visible) outroLeft -= dt;
        key = 'outro';
      } else if (!off) {
        key = STEPS.find((s) => !done.has(s));
        if (key === 'leap' && player.grounded && player.object.position.y < STREET_Y) key = 'swing';
        if (key === 'release') {
          if (!swing.active || swing.zipping) key = 'swing';
          else if (swing.releaseHint >= SWEET) key = 'releaseNow';
        }
      }
      if (key) render(key, isPraise);
      root.classList.toggle('visible', Boolean(key && visible));
    },
  };
}
