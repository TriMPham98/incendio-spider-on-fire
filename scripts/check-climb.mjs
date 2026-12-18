// Headless regression check for wall climbing: drives the real player.js through its keyboard
// input, then feeds that motion to wallGait.js and checks that the limbs hold the wall.
// Usage: npm run check:climb
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: null };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { createWallGait } = await import('../src/player/wallGait.js');

const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };

// Cling to a wall facing +Z (into = -Z, so the figure's +x is world -X), hold `keys` for `time` s,
// then let go for another second.
function climb({ keys, time = 2, y = 20, top = 80, fps = 60 }) {
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, top, 0));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), { addEventListener }, { colliders: [wall] });
  const pos = player.object.position, vel = player.velocity, dt = 1 / fps;
  pos.set(0, y, 0.5);
  vel.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20 && !player.getNetworkState().cl; i++) player.update(dt);
  key('keyup', 'KeyW');
  if (!player.getNetworkState().cl) throw new Error('did not cling');

  const gait = createWallGait(), prev = gait.limbs.map(() => new THREE.Vector3()), start = pos.clone();
  const out = { slip: 0, reach: 0, minDown: 4, steps: 0, maxStepV: 0 };
  const tick = () => {
    const v0 = vel.clone();
    player.update(dt);
    if (!player.getNetworkState().cl) return false;
    out.maxStepV = Math.max(out.maxStepV, vel.distanceTo(v0) * 60 / fps);
    const was = gait.limbs.map((l) => l.swing);
    gait.limbs.forEach((l, i) => prev[i].copy(l.point));
    gait.update(dt, pos, Math.PI, 0, -vel.x, vel.y);
    let down = 0;
    gait.limbs.forEach((l, i) => {
      if (was[i] < 0 && l.swing >= 0) out.steps++;
      if (was[i] < 0 && l.swing < 0) { down++; if (prev[i].lengthSq()) out.slip = Math.max(out.slip, Math.hypot(l.point.x - prev[i].x, l.point.y - prev[i].y)); }
      out.reach = Math.max(out.reach, Math.hypot(l.point.x - l.home.x, l.point.y - l.home.y));
    });
    out.minDown = Math.min(out.minDown, down);
    return true;
  };
  for (const k of keys) key('keydown', k);
  for (let i = 0; i < time * fps; i++) if (!tick()) break;
  out.cadence = out.steps / 4 / time;
  out.dist = pos.distanceTo(start);
  out.speed = vel.length();
  out.climbing = player.getNetworkState().cl;
  for (const k of keys) key('keyup', k);
  if (out.climbing) for (let i = 0; i < fps; i++) tick();
  out.restOff = Math.max(...gait.limbs.map((l) => Math.hypot(l.point.x - l.home.x, l.point.y - l.home.y)));
  out.restSpeed = vel.length();
  for (let i = 0; i < fps; i++) player.update(dt);
  out.y = pos.y;
  return out;
}

let failed = 0;
function check(name, value, min, max) {
  const ok = value >= min && value <= max;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value.toFixed(3)} (want ${min} to ${max})`);
}

for (const keys of [['KeyW'], ['KeyS'], ['KeyD'], ['KeyA', 'KeyW'], ['KeyW', 'ShiftLeft']]) {
  const name = keys.map((k) => k.replace(/Key|Left/, '')).join('+');
  const r = climb({ keys });
  check(`${name}: speed (m/s)`, r.speed, keys.includes('ShiftLeft') ? 4.3 : 3.1, keys.includes('ShiftLeft') ? 4.6 : 3.3);
  check(`${name}: slip of a planted limb (m)`, r.slip, 0, 1e-6);
  check(`${name}: farthest limb from its home (m)`, r.reach, 0.15, 0.6);
  check(`${name}: steps per limb per second`, r.cadence, 1.5, 3.3);
  check(`${name}: hardest speed change in a frame (m/s)`, r.maxStepV, 0, 1);
  check(`${name}: limbs settle after stopping (m)`, r.restOff, 0, 0.12);
  check(`${name}: at rest after stopping (m/s)`, r.restSpeed, 0, 0);
}
// Holds stay on the wall: hands come down onto a ledge, feet hang free below an overhang.
{
  const { createColliderGrid } = await import('../src/world/colliderGrid.js');
  const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-60, 10, -0.4), new THREE.Vector3(60, 20, 0))]);
  const gait = createWallGait(), root = new THREE.Vector3(0, 13, 0.401);
  const [armL, armR, legL, legR] = gait.limbs;
  let above = -Infinity, off = 0;
  for (let i = 0; i < 400 && root.y < 19; i++) { // straight up to the height where the pull-up starts
    root.y += 3.2 / 60;
    gait.update(1 / 60, root, Math.PI, 0, 0, 3.2, false, grid);
    for (const l of gait.limbs) { above = Math.max(above, l.point.y - 20); off = Math.max(off, Math.abs(l.point.z)); }
  }
  check('highest hold above a ledge with nothing behind it (m)', above, -0.2, 0);
  check('holds lie on the wall face (m off it)', off, 0, 0.01);
  for (let i = 0; i < 60; i++) gait.update(1 / 60, root, Math.PI, 0, 0, 0, false, grid);
  const y = [armL, armR].map((l) => l.point.y);
  for (let i = 0; i < 60; i++) gait.update(1 / 60, root, Math.PI, 0, 0, 0, false, grid);
  check('hands rest still at the ledge (m moved)', Math.max(...[armL, armR].map((l, i) => Math.abs(l.point.y - y[i]))), 0, 1e-6);
  root.y = 8.8; // hanging from the bottom edge
  for (let i = 0; i < 60; i++) gait.update(1 / 60, root, Math.PI, 0, 0, 0, false, grid);
  check('hands grip below an overhang', Math.min(armL.grip, armR.grip), 0.95, 1);
  root.y = 8.4;
  for (let i = 0; i < 60; i++) gait.update(1 / 60, root, Math.PI, 0, 0, 0, false, grid);
  check('feet hang free below an overhang (grip)', Math.max(legL.grip, legR.grip), 0, 0.05);
}

const a = climb({ keys: ['KeyW'], fps: 30 }), b = climb({ keys: ['KeyW'], fps: 144 });
check('30 vs 144 fps drift (m)', Math.abs(a.dist - b.dist), 0, 0.15);
check('W over the roof edge (final height, m)', climb({ keys: ['KeyW'], y: 76 }).y, 79.9, 80.1);
check('W+D over the roof edge (final height, m)', climb({ keys: ['KeyW', 'KeyD'], y: 76, time: 3 }).y, 79.9, 80.1);
check('S down to the street (final height, m)', climb({ keys: ['KeyS'], y: 3, time: 3 }).y, 0, 0.05);

// Sprinting straight into a building redirects forward momentum into an upward vertical wall-run.
{
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 80, 0));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), { addEventListener }, { colliders: [wall] });
  const pos = player.object.position, vel = player.velocity;
  pos.set(0, 0, 10);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let maxY = 0, sawRunUp = false;
  for (let i = 0; i < 200; i++) {
    player.update(1 / 60);
    maxY = Math.max(maxY, pos.y);
    if (player.getNetworkState().mv === 8) sawRunUp = true; // MOVE.RUN_UP
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('sprint into wall triggers vertical wall-run (MOVE.RUN_UP)', sawRunUp ? 1 : 0, 1, 1);
  check('vertical wall-run climbs facade height (m)', maxY, 8, 35);
}

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
