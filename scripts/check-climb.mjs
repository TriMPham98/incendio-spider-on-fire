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
  const out = { slip: 0, reach: 0, maxReachX: 0, minDown: 4, steps: 0, maxStepV: 0 };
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
      out.maxReachX = Math.max(out.maxReachX, Math.abs(l.reachX));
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
  let stopPlanted = null;
  if (out.climbing) {
    for (let i = 0; i < fps; i++) {
      tick();
      if (!stopPlanted && vel.length() <= 0.15) {
        stopPlanted = gait.limbs.map((l) => (l.swing < 0 ? l.point.clone() : null));
      }
    }
  }
  out.restOff = Math.max(...gait.limbs.map((l) => Math.hypot(l.point.x - l.home.x, l.point.y - l.home.y)));
  out.restPlanted = gait.limbs.filter((l) => l.swing < 0).length;
  // Once stopped, planted limbs stay right where they are (no reset to neutral)
  out.holdDrift = stopPlanted
    ? Math.max(0, ...gait.limbs.map((l, i) => (stopPlanted[i] ? l.point.distanceTo(stopPlanted[i]) : 0)))
    : 0;
  const settled = gait.limbs.map((l) => l.point.clone());
  if (out.climbing) for (let i = 0; i < fps; i++) tick();
  out.idleDrift = Math.max(...gait.limbs.map((l, i) => l.point.distanceTo(settled[i])));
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

for (const keys of [['KeyW'], ['KeyS'], ['KeyD'], ['KeyA', 'KeyW'], ['KeyD', 'ShiftLeft']]) {
  const name = keys.map((k) => k.replace(/Key|Left/, '')).join('+');
  const r = climb({ keys });
  check(`${name}: speed (m/s)`, r.speed, keys.includes('ShiftLeft') ? 4.3 : 3.1, keys.includes('ShiftLeft') ? 4.6 : 3.3);
  check(`${name}: slip of a planted limb (m)`, r.slip, 0, 1e-6);
  check(`${name}: farthest limb from its home (m)`, r.reach, 0.15, 0.6);
  check(`${name}: min planted limbs at once`, r.minDown, 2, 4);
  if (keys.includes('KeyD')) check(`${name}: sideways reach drives trunk`, r.maxReachX, 0.5, 1.3);
  check(`${name}: steps per limb per second`, r.cadence, 1.5, 3.3);
  check(`${name}: hardest speed change in a frame (m/s)`, r.maxStepV, 0, 1);
  check(`${name}: limbs remember pose in reach after stopping (m)`, r.restOff, 0.12, 0.6);
  check(`${name}: all 4 limbs planted after stopping`, r.restPlanted, 4, 4);
  check(`${name}: planted limbs keep hold once stopped (m drift)`, r.holdDrift, 0, 1e-6);
  check(`${name}: resting limbs stay still while idle (m drift)`, r.idleDrift, 0, 1e-6);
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
  // Vertical building corner: outer hand clamps cleanly inside the side edge instead of losing grip
  root.set(59.85, 15, 0.401);
  for (let i = 0; i < 60; i++) gait.update(1 / 60, root, Math.PI, 0, 0, 0, false, grid);
  check('corner holds stay inside vertical edge (x <= 60)', Math.max(...gait.limbs.map((l) => l.point.x)), 59.5, 60.0);
  check('corner limbs retain grip', Math.min(...gait.limbs.map((l) => l.grip)), 0.95, 1);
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
  let maxY = 0, sawRunUp = false, minFootZ = Infinity;
  for (let i = 0; i < 200; i++) {
    player.update(1 / 60);
    maxY = Math.max(maxY, pos.y);
    if (player.getNetworkState().mv === 8) { // MOVE.RUN_UP
      sawRunUp = true;
      const g = player.object.children[0];
      minFootZ = Math.min(minFootZ, pos.z + g.position.z);
    }
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('sprint into wall triggers vertical wall-run (MOVE.RUN_UP)', sawRunUp ? 1 : 0, 1, 1);
  check('vertical wall-run climbs facade height (m)', maxY, 15, 55);
  check('vertical wall-run feet do not clip into wall (z >= -0.02)', minFootZ, -0.02, 0.5);
}

// Holding W + Shift while already clinging launches a sustained vertical wall-sprint up the facade,
// and releasing Shift catches the wall back into a cling.
{
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 120, 0));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), { addEventListener }, { colliders: [wall] });
  const pos = player.object.position, vel = player.velocity;
  pos.set(0, 10, 0.5);
  vel.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20 && !player.getNetworkState().cl; i++) player.update(1 / 60);
  if (!player.getNetworkState().cl) throw new Error('did not cling before wall-sprint');
  key('keydown', 'ShiftLeft');
  let sawRunUp = false, peakVy = 0, minFootZ = Infinity;
  // Hold for 4 s (> RUN_TIME 3.2 s) to verify sustained Shift wall-sprint
  for (let i = 0; i < 240; i++) {
    player.update(1 / 60);
    peakVy = Math.max(peakVy, vel.y);
    if (player.getNetworkState().mv === 8) {
      sawRunUp = true;
      const g = player.object.children[0];
      minFootZ = Math.min(minFootZ, pos.z + g.position.z);
    }
  }
  const heightAfter4s = pos.y;
  key('keyup', 'ShiftLeft');
  for (let i = 0; i < 90; i++) player.update(1 / 60);
  const caughtBack = player.getNetworkState().cl;
  key('keyup', 'KeyW');
  check('Shift+W from wall cling triggers vertical wall-sprint', sawRunUp ? 1 : 0, 1, 1);
  check('Shift+W wall-sprint peak speed (m/s)', peakVy, 13.5, 15.5);
  check('Shift+W sustains sprint past 3.2s (height after 4s, m)', heightAfter4s, 55, 80);
  check('Shift+W wall-sprint feet stay clear of wall (z >= -0.02)', minFootZ, -0.02, 0.5);
  check('releasing Shift returns smoothly to wall-climb', caughtBack ? 1 : 0, 1, 1);
}

// Sprinting up a facade with overhanging building lips/cornices/marquees clears them cleanly
// without machine-gunning between wall-run and wall-cling.
{
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 90, 0));
  const thinLip = new THREE.Box3(new THREE.Vector3(-60, 24, 0), new THREE.Vector3(60, 25, 0.35));
  const deepMarquee = new THREE.Box3(new THREE.Vector3(-60, 42, 0), new THREE.Vector3(60, 44, 1.5));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), { addEventListener }, { colliders: [wall, thinLip, deepMarquee] });
  const pos = player.object.position;
  pos.set(0, 0, 8);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let flips = 0, prevMv = 0;
  for (let i = 0; i < 300; i++) {
    player.update(1 / 60);
    const mv = player.getNetworkState().mv || 0;
    if (mv !== prevMv) { flips++; prevMv = mv; }
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('wall-sprint over cornice & marquee climbs past both (m)', pos.y, 48, 92);
  check('wall-sprint over lips does not machine-gun flip states', flips, 1, 6);
}

// Sprinting straight up into a building roof lip/cornice vaults cleanly onto the roof (no glitch).
{
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 40, 0));
  const roofLip = new THREE.Box3(new THREE.Vector3(-60, 38.8, 0), new THREE.Vector3(60, 40, 0.5));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), { addEventListener }, { colliders: [wall, roofLip] });
  const pos = player.object.position;
  pos.set(0, 0, 8);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let flips = 0, prevMv = 0;
  for (let i = 0; i < 300; i++) {
    player.update(1 / 60);
    const mv = player.getNetworkState().mv || 0;
    if (mv !== prevMv) { flips++; prevMv = mv; }
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('wall-sprint over roof lip lands on roof (y = 40 m)', pos.y, 39.9, 40.2);
  check('wall-sprint over roof lip does not machine-gun flip states', flips, 1, 6);
}

// Sprinting straight up into an un-clearable deep ceiling stops cleanly without machine-gunning.
{
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 60, 0));
  const ceiling = new THREE.Box3(new THREE.Vector3(-60, 20, 0), new THREE.Vector3(60, 22, 10));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), { addEventListener }, { colliders: [wall, ceiling] });
  const pos = player.object.position;
  pos.set(0, 0, 8);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let flips = 0, prevCl = false;
  for (let i = 0; i < 240; i++) {
    player.update(1 / 60);
    const cl = Boolean(player.getNetworkState().cl);
    if (cl !== prevCl) { flips++; prevCl = cl; }
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('wall-sprint into un-clearable ceiling does not machine-gun cling', flips, 0, 3);
}

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
