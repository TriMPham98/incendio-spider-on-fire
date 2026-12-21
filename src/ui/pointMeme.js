// Multiplayer easter egg: the "two heroes pointing at each other" meme.
// Near another player a prompt invites you to press P; P plays the point pose
// (networked through the player state), and when two players point at each
// other a banner celebrates the moment. With two or more heroes in range each hand
// takes one of them, as in the three-way original.
import * as THREE from 'three';
import { getAudioBus } from '../audio/bus.js';
import { handsCrossed } from '../player/pointPose.js';

const PROMPT_RANGE = 12;  // m: show the invite
const POINT_RANGE = 30;   // m: auto-aim at the nearest players
const POINT_TIME = 4;     // s: one press holds the pose this long
const MEME_HOLD = 3.0;    // s: hold the pose together when the meme triggers
const AT_ME_RADIUS = 4.5; // m: a remote's point target this close counts as "at me"
const CHEST = 1.35;       // m above the feet
const KEEP_BONUS = 3;     // m: how much nearer someone else must be to take a hand from its target
const AIM_RATE = 10;      // 1/s: how fast the finger follows a moving target
const MEME_REARM = 0.6;   // s: both must stop pointing this long before the same pair can meme again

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
  const celebrated = new Map(); // remote id -> seconds either of us has not been pointing (re-arms past MEME_REARM)
  const fallbackWait = new Map(); // remote id -> seconds of local overlap before fallback triggers
  let toastTimer = 0;

  // Right hand, then left. `aimed` is the target, eased: a hop between players or a camera flick does not snap the arm.
  const newHand = () => ({ id: null, on: false, target: new THREE.Vector3(), aimed: new THREE.Vector3() });
  let hands = [newHand(), newHand()];
  let lastPointerId = null;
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

  function resolveName(id, fallback) {
    if (multiplayer.self && id === multiplayer.self.id) return multiplayer.self.name || 'You';
    return multiplayer.remotes.get(id)?.name || fallback || 'Hero';
  }

  function celebrate(names, lineIdx = null) {
    const line = (typeof lineIdx === 'number' && lineIdx >= 0 && lineIdx < MEME_LINES.length)
      ? MEME_LINES[lineIdx]
      : pick(MEME_LINES);
    banner.innerHTML =
      `<div class="pm-big"><span class="pm-hand">👉</span> ${line} <span class="pm-hand flip">👉</span></div>` +
      `<div class="pm-names">${names.map(escapeHtml).join(' ⟷ ')}</div>`;
    banner.classList.remove('show');
    flash.classList.remove('show');
    void banner.offsetWidth; // restart the animations
    banner.classList.add('show');
    flash.classList.add('show');
    playSting();
  }

  function onServerPointMeme(msg) {
    if (!msg || !isActive()) return;
    const selfId = multiplayer.self?.id;
    const heroes = [[msg.a, msg.aName], [msg.b, msg.bName]];
    if (msg.c) heroes.push([msg.c, msg.cName]);
    const mine = heroes.findIndex(([id]) => selfId && id === selfId);
    if (mine >= 0) {
      heroes.unshift(...heroes.splice(mine, 1)); // my name first
      for (const [id] of heroes.slice(1)) {
        celebrated.set(id, 0);
        fallbackWait.delete(id);
      }
      // Keep the heroes holding the pose through the celebration so everyone sees it clearly
      pointLeft = Math.max(pointLeft, MEME_HOLD);
    }
    celebrate(heroes.map(([id, name]) => resolveName(id, name)), msg.lineIdx);
  }
  multiplayer.setOnPointMeme?.(onServerPointMeme);

  // a cheeky two-note "ba-dum!" so the moment lands even off-screen
  function playSting() {
    const bus = getAudioBus();
    if (!bus || bus.ctx.state !== 'running') return;
    const { ctx } = bus;
    const t = ctx.currentTime;
    [[523.25, 0], [783.99, 0.14], [1046.5, 0.28]].forEach(([f, at]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.08, t + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.22);
      o.connect(g).connect(bus.buses.ui);
      o.start(t + at);
      o.stop(t + at + 0.25);
    });
  }

  /** Give each hand one of `picks` (nearest first), or the right one the camera's aim when there are none. */
  function aimHands(picks, dt) {
    // a hand keeps the hero it has; the rest go to whichever hand is free
    const next = [null, null];
    const rest = picks.filter((r) => {
      const i = hands.findIndex((h) => h.on && h.id === r.id);
      if (i >= 0) next[i] = r;
      return i < 0;
    });
    for (let i = 0; i < 2; i++) next[i] ??= rest.shift() ?? null;
    if (!next[0] && next[1]) { next.reverse(); hands.reverse(); } // one target: always the right hand
    hands.forEach((h, i) => {
      const r = next[i];
      if (r) h.target.set(r.position.x, r.position.y + CHEST, r.position.z);
      else if (i === 0) h.target.copy(myChest).addScaledVector(camera.getWorldDirection(_dir), 20);
      else { h.on = false; h.id = null; return; }
      if (h.on) h.aimed.lerp(h.target, 1 - Math.exp(-dt * AIM_RATE));
      else h.aimed.copy(h.target);
      h.on = true;
      h.id = r?.id ?? null;
    });
    if (hands[1].on && handsCrossed(myChest, hands[0].aimed, hands[1].aimed, player.facing)) hands.reverse();
  }

  function update(dt) {
    const online = multiplayer.online && isActive();
    const selfId = multiplayer.self?.id ?? null;
    const me = player.object.position;
    myChest.set(me.x, me.y + CHEST, me.z);

    // nearest visible remote, and anyone pointing at me
    let nearest = null;
    let nearestD = Infinity;
    let pointer = null; // a remote pointing at me
    const inRange = [];
    if (online) {
      for (const r of multiplayer.remotes.values()) {
        if (!r.hasState) continue;
        const d = r.position.distanceTo(me);
        if (d < nearestD) { nearest = r; nearestD = d; }
        const radius = r.id === lastPointerId ? AT_ME_RADIUS * 1.5 : AT_ME_RADIUS; // no flicker at the edge
        if (d >= POINT_RANGE) continue;
        const atMe = r.pointsAt(selfId, myChest, radius);
        if (atMe) pointer = r;
        const kept = hands.some((h) => h.on && h.id === r.id);
        inRange.push({ r, rank: d - (atMe ? POINT_RANGE * 2 : 0) - (kept ? KEEP_BONUS : 0) });
      }
    }

    lastPointerId = pointer?.id ?? null;
    // whoever points at me first, then the nearest: one for each hand
    const picks = inRange.sort((p, q) => p.rank - q.rank).slice(0, 2).map((p) => p.r);

    // pose: aim at the players picked, else wherever the camera looks
    if (!online) pointLeft = 0;
    if (pointLeft > 0) {
      pointLeft -= dt;
      aimHands(picks, dt);
      const [right, left] = hands;
      player.setPoint(right.aimed, right.id, left.on ? left.aimed : null, left.id);
    } else {
      for (const h of hands) { h.on = false; h.id = null; }
      player.setPoint(null, null);
    }

    // the meme: server broadcasts 'point-meme' to every player (including spectators);
    // keep a brief local fallback only if connected to a legacy server without point-meme support
    const mePointing = player.pointing;
    for (const [id, idle] of celebrated) {
      const r = multiplayer.remotes.get(id);
      if (!r) celebrated.delete(id);
      else if (r.pointing && mePointing) celebrated.set(id, 0);
      else if (idle + dt > MEME_REARM) celebrated.delete(id);
      else celebrated.set(id, idle + dt);
    }
    for (const id of [...fallbackWait.keys()]) {
      const r = multiplayer.remotes.get(id);
      if (!r || !r.pointing || !mePointing || celebrated.has(id)) fallbackWait.delete(id);
    }
    if (mePointing && online) {
      for (const r of multiplayer.remotes.values()) {
        if (celebrated.has(r.id) || !r.pointing) continue;
        if (r.position.distanceTo(me) > POINT_RANGE) continue;
        _dir.set(r.position.x, r.position.y + CHEST, r.position.z);
        const meAtR = hands.some((h) => h.on && (h.id === r.id || h.target.distanceTo(_dir) <= AT_ME_RADIUS));
        if (!meAtR || !r.pointsAt(selfId, myChest, AT_ME_RADIUS)) {
          fallbackWait.delete(r.id);
          continue;
        }
        const waited = (fallbackWait.get(r.id) ?? 0) + dt;
        if (waited >= 0.35) {
          fallbackWait.delete(r.id);
          celebrated.set(r.id, 0);
          pointLeft = Math.max(pointLeft, MEME_HOLD);
          celebrate([multiplayer.self?.name || 'You', r.name]);
        } else {
          fallbackWait.set(r.id, waited);
        }
      }
    }

    // prompt
    if (!online || pointLeft > 0 || mePointing) {
      setPrompt('', '', false);
    } else if (pointer) {
      const name = escapeHtml(pointer.name);
      setPrompt(`at:${pointer.id}`,
        `<div class="pm-line">👉 <b>${name}</b> is pointing at you!</div>` +
        `<div class="pm-hint">Press <kbd>P</kbd> to point back</div>`, true);
    } else if (nearest && nearestD < PROMPT_RANGE) {
      if (inviteFor !== nearest.id) { inviteFor = nearest.id; inviteLine = pick(INVITES); }
      const names = picks.map((r) => escapeHtml(r.name)).join(' and ');
      setPrompt(`near:${nearest.id}:${names}`,
        `<div class="pm-line">${inviteLine}</div>` +
        `<div class="pm-hint">Press <kbd>P</kbd> to point at ${names}</div>`, false);
    } else {
      if (!nearest || nearestD > PROMPT_RANGE * 1.5) inviteFor = null; // reroll the line next time
      setPrompt('', '', false);
    }
  }

  function destroy() {
    window.removeEventListener('keydown', onKeyDown);
    multiplayer.setOnPointMeme?.(null);
    clearTimeout(toastTimer);
    style.remove(); prompt.remove(); banner.remove(); flash.remove(); toast.remove();
  }

  return { update, destroy };
}
