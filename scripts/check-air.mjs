// Headless regression check for free flight: drives the real player.js through its keyboard input.
// Usage: npm run check:air
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: null };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');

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
  return { pos: pos.clone(), vel: vel.clone(), h: Math.hypot(vel.x, vel.z), maxY, t };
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

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
