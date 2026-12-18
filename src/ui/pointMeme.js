// Multiplayer easter egg: the "two heroes pointing at each other" meme.
// Near another player a prompt invites you to press P; P plays the point pose
// (networked through the player state), and when two players point at each
// other a banner celebrates the moment.
import * as THREE from 'three';

const PROMPT_RANGE = 12;  // m: show the invite
const POINT_RANGE = 30;   // m: auto-aim at the nearest player
const POINT_TIME = 4;     // s: one press holds the pose this long
const AT_ME_RADIUS = 3.5; // m: a remote's point target this close counts as "at me"
const CHEST = 1.35;       // m above the feet

const INVITES = [
  'Wait… is that <b>you</b>?',
  'Hold on. Which one of you is the original?',
  'Copycat detected.',
  'Two heroes, one pose. You know what to do.',
  'That suit looks… familiar.',
  'Something about this feels like a meme.',
];
const MEME_LINES = [
  'WAIT… YOU’RE ME?!',
  'WHICH ONE IS THE REAL ONE?!',
  'NO, <i>YOU’RE</i> THE IMPOSTOR!',
  'A CLASSIC REENACTED',
];

const CSS = `
#pm-prompt {
  position: fixed; left: 50%; bottom: 112px; z-index: 30;
  transform: translate(-50%, 12px) scale(0.96); opacity: 0;
  transition: opacity 0.22s ease, transform 0.22s ease;
  pointer-events: none; text-align: center;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #fff; background: rgba(12, 8, 10, 0.78);
  border: 1.5px solid #ff6a1a; border-radius: 14px; padding: 10px 18px 11px;
  box-shadow: 0 6px 24px rgba(0,0,0,0.5), 0 0 16px rgba(255,106,26,0.35);
}
#pm-prompt.show { opacity: 1; transform: translate(-50%, 0) scale(1); }
#pm-prompt.at-me { border-color: #ff2e4d; box-shadow: 0 6px 24px rgba(0,0,0,0.5), 0 0 20px rgba(255,46,77,0.55); animation: pm-wiggle 0.9s ease-in-out infinite; }
#pm-prompt .pm-line { font-size: 15px; font-weight: 600; letter-spacing: 0.01em; }
#pm-prompt .pm-hint { margin-top: 5px; font-size: 12px; opacity: 0.8; }
#pm-prompt kbd {
  display: inline-block; min-width: 20px; padding: 1px 6px; margin: 0 2px;
  border: 1px solid rgba(255,255,255,0.5); border-bottom-width: 2px; border-radius: 5px;
  font: 700 12px/16px inherit; background: rgba(255,255,255,0.1);
}
#pm-banner {
  position: fixed; left: 50%; top: 22%; z-index: 31; pointer-events: none;
  transform: translate(-50%, -50%) scale(0.4) rotate(-6deg); opacity: 0;
  font-family: Impact, "Arial Black", system-ui, sans-serif; text-align: center;
  color: #fff; text-transform: uppercase; white-space: nowrap;
}
#pm-banner.show { animation: pm-pop 3.2s cubic-bezier(0.2, 1.4, 0.4, 1) forwards; }
#pm-banner .pm-big {
  font-size: clamp(30px, 5vw, 64px); letter-spacing: 0.03em; line-height: 1;
  -webkit-text-stroke: 2px #1a0505; paint-order: stroke fill;
  text-shadow: 0 4px 0 #1a0505, 0 0 24px rgba(255,46,77,0.8);
}
#pm-banner .pm-big .pm-hand { display: inline-block; animation: pm-jab 0.5s ease-in-out infinite alternate; }
#pm-banner .pm-big .pm-hand.flip { transform: scaleX(-1); animation-name: pm-jab-flip; }
#pm-banner .pm-names {
  margin-top: 8px; font: 700 15px system-ui, sans-serif; letter-spacing: 0.08em;
  text-shadow: 0 2px 6px rgba(0,0,0,0.8);
}
#pm-flash {
  position: fixed; inset: 0; z-index: 29; pointer-events: none; opacity: 0;
  background: radial-gradient(circle at 50% 45%, rgba(255,255,255,0) 35%, rgba(255,40,70,0.45) 100%);
}
#pm-flash.show { animation: pm-flash 0.9s ease-out forwards; }
#pm-toast {
  position: fixed; left: 50%; bottom: 112px; z-index: 30; pointer-events: none;
  transform: translateX(-50%); opacity: 0; transition: opacity 0.25s ease;
  font: 600 13px system-ui, sans-serif; color: #fff;
  background: rgba(12, 8, 10, 0.75); border-radius: 10px; padding: 8px 14px;
}
#pm-toast.show { opacity: 1; }
@keyframes pm-pop {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.4) rotate(-6deg); }
  12% { opacity: 1; transform: translate(-50%, -50%) scale(1.08) rotate(2deg); }
  22% { transform: translate(-50%, -50%) scale(1) rotate(-1deg); }
  85% { opacity: 1; transform: translate(-50%, -50%) scale(1) rotate(-1deg); }
  100% { opacity: 0; transform: translate(-50%, -60%) scale(0.95) rotate(-1deg); }
}
@keyframes pm-jab { from { transform: translateX(-4px); } to { transform: translateX(6px); } }
@keyframes pm-jab-flip { from { transform: scaleX(-1) translateX(-4px); } to { transform: scaleX(-1) translateX(6px); } }
@keyframes pm-wiggle { 0%,100% { transform: translate(-50%, 0) rotate(0); } 25% { transform: translate(-50%, 0) rotate(-1.2deg); } 75% { transform: translate(-50%, 0) rotate(1.2deg); } }
@keyframes pm-flash { 0% { opacity: 0; } 15% { opacity: 1; } 100% { opacity: 0; } }
`;

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function createPointMeme({ player, multiplayer, camera, isActive = () => true }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const prompt = document.createElement('div');
  prompt.id = 'pm-prompt';
  prompt.setAttribute('aria-live', 'polite');
  const banner = document.createElement('div');
  banner.id = 'pm-banner';
  const flash = document.createElement('div');
  flash.id = 'pm-flash';
  const toast = document.createElement('div');
  toast.id = 'pm-toast';
  document.body.append(flash, prompt, banner, toast);

  let pointLeft = 0;          // seconds of pose remaining
  let promptKey = '';         // what the prompt currently says, to avoid DOM churn
  let inviteLine = pick(INVITES);
  let inviteFor = null;       // remote id the invite line was rolled for
  const celebrated = new Set(); // remote ids we are mid-meme with (re-arms when either stops)
  let toastTimer = 0;

  const target = new THREE.Vector3();
  const myChest = new THREE.Vector3();
  const _dir = new THREE.Vector3();

  function onKeyDown(e) {
    if (e.code !== 'KeyP' || e.repeat) return;
    if (e.target?.matches?.('input, textarea')) return;
    if (!isActive()) return;
    if (!multiplayer.online) {
      showToast('Pointing needs a second hero. Join a multiplayer room!');
      return;
    }
    pointLeft = pointLeft > 0 ? 0 : POINT_TIME; // press again to drop the pose
  }
  window.addEventListener('keydown', onKeyDown);

  function showToast(text) {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  function setPrompt(key, html, atMe) {
    if (key === promptKey) return;
    promptKey = key;
    if (!key) {
      prompt.classList.remove('show', 'at-me');
      return;
    }
    prompt.innerHTML = html;
    prompt.classList.toggle('at-me', atMe);
    prompt.classList.add('show');
  }

  function celebrate(remote) {
    const me = multiplayer.self?.name || 'You';
    banner.innerHTML =
      `<div class="pm-big"><span class="pm-hand">👉</span> ${pick(MEME_LINES)} <span class="pm-hand flip">👉</span></div>` +
      `<div class="pm-names">${escapeHtml(me)} ⟷ ${escapeHtml(remote.name)}</div>`;
    banner.classList.remove('show');
    flash.classList.remove('show');
    void banner.offsetWidth; // restart the animations
    banner.classList.add('show');
    flash.classList.add('show');
    playSting();
  }

  // a cheeky two-note "ba-dum!" so the moment lands even off-screen
  let actx = null;
  function playSting() {
    if (player.isMuted?.()) return;
    try {
      actx ??= new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime;
      [[523.25, 0], [783.99, 0.14], [1046.5, 0.28]].forEach(([f, at]) => {
        const o = actx.createOscillator();
        const g = actx.createGain();
        o.type = 'square';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(0.08, t + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.22);
        o.connect(g).connect(actx.destination);
        o.start(t + at);
        o.stop(t + at + 0.25);
      });
    } catch {}
  }

  function update(dt) {
    const online = multiplayer.online && isActive();
    const me = player.object.position;
    myChest.set(me.x, me.y + CHEST, me.z);

    // nearest visible remote, and anyone pointing at me
    let nearest = null;
    let nearestD = Infinity;
    let pointer = null; // a remote pointing at me
    if (online) {
      for (const r of multiplayer.remotes.values()) {
        if (!r.hasState) continue;
        const d = r.position.distanceTo(me);
        if (d < nearestD) { nearest = r; nearestD = d; }
        if (r.pointing && d < POINT_RANGE && r.pointTarget.distanceTo(myChest) < AT_ME_RADIUS) pointer = r;
      }
    }

    // pose: aim at the nearest player in range, else wherever the camera looks
    if (!online) pointLeft = 0;
    if (pointLeft > 0) {
      pointLeft -= dt;
      const aim = pointer || (nearestD < POINT_RANGE ? nearest : null);
      if (aim) {
        target.set(aim.position.x, aim.position.y + CHEST, aim.position.z);
      } else {
        camera.getWorldDirection(_dir);
        target.copy(myChest).addScaledVector(_dir, 20);
      }
      player.setPoint(target);
    } else {
      player.setPoint(null);
    }

    // the meme: both of us pointing at each other
    const mePointing = player.pointing;
    for (const id of celebrated) {
      const r = multiplayer.remotes.get(id);
      if (!r || !r.pointing || !mePointing) celebrated.delete(id);
    }
    if (mePointing && online) {
      for (const r of multiplayer.remotes.values()) {
        if (celebrated.has(r.id) || !r.pointing) continue;
        if (r.position.distanceTo(me) > POINT_RANGE) continue;
        if (r.pointTarget.distanceTo(myChest) > AT_ME_RADIUS) continue;
        if (target.distanceTo(_dir.set(r.position.x, r.position.y + CHEST, r.position.z)) > AT_ME_RADIUS) continue;
        celebrated.add(r.id);
        celebrate(r);
      }
    }

    // prompt
    if (!online || mePointing) {
      setPrompt('', '', false);
    } else if (pointer) {
      const name = escapeHtml(pointer.name);
      setPrompt(`at:${pointer.id}`,
        `<div class="pm-line">👉 <b>${name}</b> is pointing at you!</div>` +
        `<div class="pm-hint">Press <kbd>P</kbd> to point back</div>`, true);
    } else if (nearest && nearestD < PROMPT_RANGE) {
      if (inviteFor !== nearest.id) { inviteFor = nearest.id; inviteLine = pick(INVITES); }
      setPrompt(`near:${nearest.id}`,
        `<div class="pm-line">${inviteLine}</div>` +
        `<div class="pm-hint">Press <kbd>P</kbd> to point at ${escapeHtml(nearest.name)}</div>`, false);
    } else {
      if (!nearest || nearestD > PROMPT_RANGE * 1.5) inviteFor = null; // reroll the line next time
      setPrompt('', '', false);
    }
  }

  function destroy() {
    window.removeEventListener('keydown', onKeyDown);
    clearTimeout(toastTimer);
    style.remove(); prompt.remove(); banner.remove(); flash.remove(); toast.remove();
    actx?.close?.();
  }

  return { update, destroy };
}
