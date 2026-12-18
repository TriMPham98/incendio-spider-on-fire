// Headless regression check for free flight: drives the real player.js through its keyboard input.
// Usage: npm run check:air
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: null };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { buildHero, animate } = await import('../src/player/hero.js');

const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };

// Launch from `y` at velocity `v` with `keys` held for `time` s (or until `until`). Forward is -Z.
function fly({ y = 150, v = [0, 0, 0], keys = [], tap = null, time = 1, fps = 60, until = null }) {
  for (const t in listeners) listeners[t].length = 0;
  const camera = new THREE.PerspectiveCamera();
  const player = createPlayer(new THREE.Scene(), camera, { addEventListener }, { colliders: [] });
  const pos = player.object.position, vel = player.velocity;
  pos.set(0, y, 0);
  player.update(0); // leaves the ground state
  for (let i = 0; i < 15; i++) { vel.set(0, 0, 0); player.update(1 / 60); } // let coyote time run out
  pos.set(0, y, 0);
  vel.set(...v);
  for (const k of keys) key('keydown', k);
  if (keys.includes('Space')) { player.update(1 / 60); pos.set(0, y, 0); vel.set(...v); } // spend the double jump
  if (tap) key('keydown', tap);
  let maxY = pos.y, t = 0;
  while (t < time - 1e-6) {
    player.update(1 / fps);
    t += 1 / fps;
    maxY = Math.max(maxY, pos.y);
    if (until?.(pos, vel)) break;
  }
  return { pos: pos.clone(), vel: vel.clone(), h: Math.hypot(vel.x, vel.z), maxY, t, group: player.object.children[0], net: player.getNetworkState() };
}

let failed = 0;
function check(name, value, min, max) {
  const ok = value >= min && value <= max;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value.toFixed(2)} (want ${min} to ${max})`);
}

const drop = (keys) => -fly({ keys, time: 10, until: (p) => p.y < 50 }).vel.y; // speed after a 100 m fall
const dive = drop(['ShiftLeft']), neutral = drop([]), spread = drop(['Space']);
check('100 m fall, dive (m/s)', dive, 65, 73);
check('100 m fall, neutral (m/s)', neutral, 53, 62);
check('100 m fall, spread (m/s)', spread, 38, 50);

check('coast 1 s from 40 m/s, no keys', fly({ v: [0, 10, -40] }).h, 33, 37);
check('coast 1 s from 40 m/s, holding W', fly({ v: [0, 10, -40], keys: ['KeyW'] }).h, 33, 37);
check('coast 1 s from 40 m/s, W + Shift', fly({ v: [0, 10, -40], keys: ['KeyW', 'ShiftLeft'] }).h, 38, 40);

check('S for 0.5 s at 5 m/s reverses (forward m/s)', -fly({ v: [0, 5, -5], keys: ['KeyS'], time: 0.5 }).vel.z, -7, -2);
check('S for 1 s at 40 m/s barely brakes (forward m/s)', -fly({ v: [0, 10, -40], keys: ['KeyS'] }).vel.z, 27, 34);
const turn = fly({ v: [0, 10, -40], keys: ['KeyD'] });
check('D for 1 s at 40 m/s bends the path (deg)', THREE.MathUtils.radToDeg(Math.atan2(turn.vel.x, -turn.vel.z)), 8, 25);

const kick = fly({ v: [0, 0, -40], keys: ['KeyD'], tap: 'Space', time: 1 / 60 });
check('double jump sideways at 40 m/s (deg)', THREE.MathUtils.radToDeg(Math.atan2(kick.vel.x, -kick.vel.z)), 15, 40);
check('double jump sideways keeps speed (m/s)', kick.h, 38, 42);
check('double jump back at 6 m/s reverses (forward m/s)', -fly({ v: [0, 0, -6], keys: ['KeyS'], tap: 'Space', time: 1 / 60 }).vel.z, -14, -7);

// Dive, spread, and falling pose checks
const diveRun = fly({ y: 180, v: [0, -10, -18], keys: ['ShiftLeft'], time: 1.5 });
check('dive pitches head-first (rad)', diveRun.group.rotation.x, 1.95, 2.65);
check('dive syncs dv over network', diveRun.net.dv ? 1 : 0, 1, 1);

const spreadRun = fly({ y: 180, v: [0, -20, -8], keys: ['Space'], time: 1.2 });
check('spread pitches belly-down arch (rad)', spreadRun.group.rotation.x, 0.7, 1.3);
check('spread syncs sr over network', spreadRun.net.sr ?? 0, 0.85, 1.0);

const neutralRun = fly({ y: 180, v: [0, -20, -10], keys: [], time: 1.0 });
check('neutral fall stays upright-angled (rad)', neutralRun.group.rotation.x, 0.25, 0.85);

const prepRun = fly({ y: 14, v: [0, -24, -6], keys: [], time: 0.35 });
check('near-ground fall levels pitch for landing (rad)', prepRun.group.rotation.x, 0.05, 0.55);

// Verify all 5 characters produce valid, distinct dive/spread/fall poses without joint hyperextension
function poseAfter(charId, state, steps = 90) {
  const rig = buildHero();
  for (let i = 0; i < steps; i++) {
    animate(rig, 1 / 60, {
      swinging: false, zipping: false, flip: 0, hSpeed: 12, grounded: false, climbing: false,
      sprint: Boolean(state.diving), time: i / 60, charId, ...state,
    });
  }
  return rig;
}

for (const charId of ['peter', 'miles', 'gwen', 'noir', 'incendio']) {
  const dRig = poseAfter(charId, { vy: -45, tilt: 2.35, diving: true, spread: 0 });
  const sRig = poseAfter(charId, { vy: -35, tilt: 1.05, diving: false, spread: 1 });
  const steerRig = poseAfter(charId, { vy: -45, tilt: 2.35, diving: true, spread: 0, airSteerX: 1 });
  check(`${charId} dive chin lifts to look ahead (rad)`, dRig.head.rotation.x, -1.1, -0.45);
  check(`${charId} dive knees non-negative (rad)`, Math.min(dRig.legL.shin.rotation.x, dRig.legR.shin.rotation.x), 0, 1.4);
  check(`${charId} dive elbows never hyperextend (rad)`, Math.max(dRig.armL.fore.rotation.x, dRig.armR.fore.rotation.x), -2.2, -0.02);
  check(`${charId} spread arms open wide (rad)`, sRig.armR.pivot.rotation.z - sRig.armL.pivot.rotation.z, 2.3, 3.3);
  check(`${charId} spread chest arches open (rad)`, sRig.torso.rotation.x, -0.6, -0.15);
  check(`${charId} spread hand shape is splay`, sRig.contact.hands[0].shape === 'splay' && sRig.contact.hands[1].shape === 'splay' ? 1 : 0, 1, 1);
  const wantDiveShape = charId === 'noir'
    ? (dRig.contact.hands[0].shape === 'loose' && dRig.contact.hands[1].shape === 'fist')
    : (dRig.contact.hands[0].shape === 'blade' && dRig.contact.hands[1].shape === 'blade');
  check(`${charId} dive hand shape`, wantDiveShape ? 1 : 0, 1, 1);
  check(`${charId} dive air-steer banks hips (rad)`, dRig.hips.rotation.y - steerRig.hips.rotation.y, 0.2, 0.7);
}

// Neutral regular fall stays fluid (continuous organic sway across limbs & spine, not frozen)
const fRig = buildHero();
let minLeg = Infinity, maxLeg = -Infinity, minTwist = Infinity, maxTwist = -Infinity;
for (let i = 0; i < 240; i++) {
  animate(fRig, 1 / 60, {
    swinging: false, zipping: false, flip: 0, hSpeed: 8, vy: -24, tilt: 0.4,
    grounded: false, climbing: false, sprint: false, diving: false, spread: 0,
    time: i / 60, charId: 'peter',
  });
  if (i >= 60) {
    minLeg = Math.min(minLeg, fRig.legL.pivot.rotation.x);
    maxLeg = Math.max(maxLeg, fRig.legL.pivot.rotation.x);
    minTwist = Math.min(minTwist, fRig.torso.rotation.y);
    maxTwist = Math.max(maxTwist, fRig.torso.rotation.y);
  }
}
check('regular fall leg air-tread range (rad)', maxLeg - minLeg, 0.35, 1.0);
check('regular fall spine counter-twist range (rad)', maxTwist - minTwist, 0.25, 0.85);

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
