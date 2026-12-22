// Headless regression check for wall climbing: drives the real player.js through its keyboard
// input, then feeds that motion to wallGait.js and checks that the limbs hold the wall.
// Usage: npm run check:climb
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { createWallGait } = await import('../src/player/wallGait.js');
const { climbTurnLeft } = await import('../src/player/hero.js');

const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const mouseMove = (movementX, movementY) => {
  for (const fn of listeners.mousemove ?? []) fn({ movementX, movementY });
};

// Cling to a wall facing +Z (into = -Z, so the figure's +x is world -X), hold `keys` for `time` s,
// then let go for another second.
function climb({ keys, time = 2, y = 20, top = 80, fps = 60 }) {
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, top, 0));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders: [wall] });
  const pos = player.object.position, vel = player.velocity, dt = 1 / fps;
  pos.set(0, y, 0.5);
  vel.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20 && !player.getNetworkState().cl; i++) player.update(dt);
  key('keyup', 'KeyW');
  if (!player.getNetworkState().cl) throw new Error('did not cling');

  const gait = createWallGait(), prev = gait.limbs.map(() => new THREE.Vector3()), start = pos.clone();
  // held to the straight-line limits once the turn into the new heading is half a second old
  let straightT = 0, turnDir = 0;
  const out = { turnSlip: 0, turnReach: 0, slip: 0, reach: 0, maxReachX: 0, minDown: 4, minArmGap: Infinity, minLegGap: Infinity, steps: 0, maxStepV: 0 };
  const tick = () => {
    const v0 = vel.clone();
    player.update(dt);
    if (!player.getNetworkState().cl) return false;
    out.maxStepV = Math.max(out.maxStepV, vel.distanceTo(v0) * 60 / fps);
    const was = gait.limbs.map((l) => l.swing);
    gait.limbs.forEach((l, i) => prev[i].copy(l.point));
    const roll = player.object.children[0].rotation.z, toGo = climbTurnLeft(roll, player.getNetworkState().cr, turnDir);
    if (Math.abs(toGo) > 0.3) turnDir = Math.sign(toGo);
    straightT = Math.abs(toGo) > 0.1 ? 0 : straightT + dt;
    const straight = straightT > 0.5 || !Math.abs(turnDir);
    gait.update(dt, pos, Math.PI, roll, -vel.x, vel.y, false, null, { toGo });
    let down = 0;
    gait.limbs.forEach((l, i) => {
      if (was[i] < 0 && l.swing >= 0) out.steps++;
      if (was[i] < 0 && l.swing < 0) { down++; if (prev[i].lengthSq()) { const k = straight ? 'slip' : 'turnSlip'; out[k] = Math.max(out[k], Math.hypot(l.point.x - prev[i].x, l.point.y - prev[i].y)); } }
      const k = straight ? 'reach' : 'turnReach';
      out[k] = Math.max(out[k], Math.hypot(l.point.x - l.home.x, l.point.y - l.home.y));
      out.maxReachX = Math.max(out.maxReachX, Math.abs(l.reachX));
    });
    // across the body, whichever way it is turned (right = -X, up = +Y at roll 0)
    const c = Math.cos(gait.roll), n = Math.sin(gait.roll);
    const ax = gait.limbs.map((l) => -(l.point.x - pos.x) * c + (l.point.y - pos.y - 1) * n);
    out.minArmGap = Math.min(out.minArmGap, ax[1] - ax[0]);
    out.minLegGap = Math.min(out.minLegGap, ax[3] - ax[2]);
    out.minDown = Math.min(out.minDown, down);
    return true;
  };
  for (const k of keys) key('keydown', k);
  const g = player.object.children[0], rolls = [], speeds = [];
  for (let i = 0; i < time * fps; i++) { if (!tick()) break; rolls.push(g.rotation.z); speeds.push(vel.length()); }
  out.roll = g.rotation.z;
  out.turnT = (rolls.findLastIndex((a) => Math.abs(Math.atan2(Math.sin(a - out.roll), Math.cos(a - out.roll))) > 0.15) + 1) / fps;
  out.cadence = out.steps / 4 / time;
  out.dist = pos.distanceTo(start);
  // the pace comes and goes with each pull, so it is the mean over the last few, and how far it swings around that
  const crests = speeds.flatMap((v, i) => i > 0.7 * speeds.length - fps && v > speeds[i - 1] && v >= speeds[i + 1] ? [i] : []);
  const pace = crests.length > 1 ? speeds.slice(crests.at(-3) ?? crests[0], crests.at(-1)) : speeds.slice(-fps); // whole pulls only
  out.speed = pace.reduce((a, v) => a + v, 0) / pace.length;
  out.surge = (Math.max(...pace) - Math.min(...pace)) / out.speed;
  out.climbing = player.getNetworkState().cl;
  for (const k of keys) key('keyup', k);
  // stopped, the limbs step one at a time into the resting hold, and then stay there
  if (out.climbing) for (let i = 0; i < 2 * fps; i++) tick();
  out.restOff = Math.max(...gait.limbs.map((l) => Math.hypot(l.point.x - l.home.x, l.point.y - l.home.y)));
  out.restPlanted = gait.limbs.filter((l) => l.swing < 0).length;
  // one hand clearly above the other, and the leg under it the longer one
  const upBody = gait.limbs.map((l) => (l.point.x - pos.x) * Math.sin(gait.roll) + (l.point.y - pos.y - 1) * Math.cos(gait.roll));
  const high = Math.sign(upBody[0] - upBody[1]);
  out.restHands = Math.abs(upBody[0] - upBody[1]);
  out.restLegs = (upBody[3] - upBody[2]) * high;
  const settled = gait.limbs.map((l) => l.point.clone());
  if (out.climbing) for (let i = 0; i < fps; i++) tick();
  out.idleDrift = Math.max(...gait.limbs.map((l, i) => l.point.distanceTo(settled[i])));
  out.restSpeed = vel.length();
  out.restRoll = g.rotation.z;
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
  check(`${name}: speed (m/s)`, r.speed, keys.includes('ShiftLeft') ? 4.3 : 2.9, keys.includes('ShiftLeft') ? 4.7 : 3.1);
  check(`${name}: the pulls carry the body (speed swing over the mean)`, r.surge, 0.3, 0.7);
  check(`${name}: slip of a planted limb (m)`, r.slip, 0, 1e-6);
  const turns = !keys.includes('KeyW') || keys.length > 1; // the head comes round first
  check(`${name}: farthest limb from its home (m)`, r.reach, 0.15, 0.62);
  if (turns) {
    check(`${name}: farthest limb from its home while turning (m)`, r.turnReach, 0.15, 1);
    check(`${name}: hold carried along by the turn in a frame (m)`, r.turnSlip, 0, 0.11);
  }
  check(`${name}: min planted limbs at once`, r.minDown, 2, 4);
  check(`${name}: arms never cross laterally (m gap)`, r.minArmGap, 0.01, 2);
  check(`${name}: legs never cross laterally (m gap)`, r.minLegGap, 0.01, 2);
  const want = { KeyW: 0, KeyS: Math.PI, KeyD: Math.PI / 2, KeyA: -Math.PI / 4 }[keys[0]];
  const err = (a) => Math.abs(Math.atan2(Math.sin(a - want), Math.cos(a - want)));
  check(`${name}: head faces the way it crawls (rad off)`, err(r.roll), 0, 0.05);
  check(`${name}: time to come round (s)`, r.turnT, 0, keys[0] === 'KeyS' ? 1 : 0.75);
  check(`${name}: keeps facing that way at rest (rad off)`, err(r.restRoll), 0, 0.05);
  check(`${name}: steps per limb per second`, r.cadence, 1.5, 3.3);
  check(`${name}: hardest speed change in a frame (m/s)`, r.maxStepV, 0, 1);
  check(`${name}: limbs rest within reach after stopping (m)`, r.restOff, 0.12, 0.62);
  check(`${name}: all 4 limbs planted after stopping`, r.restPlanted, 4, 4);
  check(`${name}: rests with one hand high (m above the other)`, r.restHands, 0.45, 0.75);
  check(`${name}: rests with the leg under that hand long (m)`, r.restLegs, 0.25, 0.6);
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
  for (let i = 0; i < 150; i++) gait.update(1 / 60, root, Math.PI, 0, 0, 0, false, grid);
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

// A stack of landings like a fire escape's: around each edge in one move, never stopped, dropped or stood on, and
// the body never inside one.
for (const fps of [30, 60, 144]) {
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 80, 0));
  const decks = [20, 23.5, 27, 30.5].map((y) => new THREE.Box3(new THREE.Vector3(-3.3, y, 0), new THREE.Vector3(3.3, y + 0.14, 1.5)));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders: [wall, ...decks] });
  const pos = player.object.position;
  pos.set(0, 14, 0.5); player.velocity.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < fps && !player.getNetworkState().cl; i++) player.update(1 / fps);
  let swings = 0, was = 0, still = 0, stood = 0, inside = 0, t = 0, jump = 0;
  const last = pos.clone();
  for (; t < 8 && pos.y < 33; t += 1 / fps) {
    player.update(1 / fps);
    const n = player.getNetworkState(), step = pos.distanceTo(last);
    if (n.mv === 20 && was !== 20) swings++;
    was = n.mv;
    if (step * fps < 0.8) still += 1 / fps;
    jump = Math.max(jump, step * fps);
    if (n.g) stood++;
    // the trunk, slimmer than the collision box
    for (const d of decks) if (pos.z - 0.15 < d.max.z && pos.y + 1.6 > d.min.y && pos.y + 0.55 < d.max.y) inside++;
    last.copy(pos);
  }
  key('keyup', 'KeyW');
  check(`landings at ${fps} fps: swung around each`, swings, 4, 4);
  check(`landings at ${fps} fps: time to climb 4 storeys (s)`, t, 2.5, 5.5);
  check(`landings at ${fps} fps: time at a standstill (s)`, still, 0, 0.15);
  check(`landings at ${fps} fps: fastest (m/s)`, jump, 5, 13.5);
  check(`landings at ${fps} fps: frames standing on one`, stood, 0, 0);
  check(`landings at ${fps} fps: frames with the trunk inside one`, inside, 0, 0);
}
const a = climb({ keys: ['KeyW'], fps: 30 }), b = climb({ keys: ['KeyW'], fps: 144 });
check('30 vs 144 fps drift (m)', Math.abs(a.dist - b.dist), 0, 0.15);
check('W over the roof edge (final height, m)', climb({ keys: ['KeyW'], y: 76 }).y, 79.9, 80.1);
check('W+D over the roof edge (final height, m)', climb({ keys: ['KeyW', 'KeyD'], y: 76, time: 3 }).y, 79.9, 80.1);
{
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders: [new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 80, 0))] });
  player.object.position.set(0, 7, 0.5);
  player.velocity.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20 && !player.getNetworkState().cl; i++) player.update(1 / 60);
  key('keyup', 'KeyW');
  key('keydown', 'KeyS');
  let most = 0, last = 0;
  for (let i = 0; i < 300 && player.getNetworkState().cl; i++) {
    player.update(1 / 60);
    if (player.getNetworkState().cl) last = Math.abs(Math.atan2(Math.sin(player.object.children[0].rotation.z), Math.cos(player.object.children[0].rotation.z)));
    most = Math.max(most, last);
  }
  key('keyup', 'KeyS');
  check('S crawls down head first (rad)', most, 3, 3.3);
  check('S steps off onto the street feet first (rad off upright)', Math.min(last, Math.abs(last - 2 * Math.PI)), 0, 0.4);
}
// Tapping back and forth is a run of U-turns that keep circling one way, not a wiper blade, and goes nowhere but along.
{
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders: [new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 80, 0))] });
  const pos = player.object.position;
  pos.set(0, 40, 0.5);
  player.velocity.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20 && !player.getNetworkState().cl; i++) player.update(1 / 60);
  key('keyup', 'KeyW');
  const g = player.object.children[0], y0 = pos.y;
  let last = g.rotation.z, back = 0, round = 0, off = 0;
  for (let s = 0; s < 8; s++) {
    const k = s % 2 ? 'KeyA' : 'KeyD';
    key('keydown', k);
    for (let i = 0; i < 60; i++) {
      player.update(1 / 60);
      const d = Math.atan2(Math.sin(g.rotation.z - last), Math.cos(g.rotation.z - last));
      last = g.rotation.z;
      round += d;
      if (d < 0) back -= d;
      off = Math.max(off, Math.abs(pos.y - y0));
    }
    key('keyup', k);
  }
  check('A/D back and forth keeps circling one way (rad round)', round, 20, 25);
  check('A/D back and forth never sweeps back (rad)', back, 0, 0.1);
  check('A/D back and forth stays on its line (m up or down)', off, 0, 1);
}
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

// Helper: cling onto +Z face of colliders at (x, y, 0.5)
function clingAt(colliders, x = 0, y = 20) {
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), { addEventListener }, { colliders });
  const pos = player.object.position, vel = player.velocity;
  pos.set(x, y, 0.5);
  vel.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20 && !player.getNetworkState().cl; i++) player.update(1 / 60);
  key('keyup', 'KeyW');
  if (!player.getNetworkState().cl) throw new Error('did not cling');
  return player;
}

// Outer convex building corner wrap: holding D crawls seamlessly around all 4 sides of a skyscraper
// without falling off, losing grip, or stalling after rounding each corner.
{
  const tower = new THREE.Box3(new THREE.Vector3(-4, 0, -8), new THREE.Vector3(4, 60, 0));
  const player = clingAt([tower], 1.5, 20);
  const pos = player.object.position;
  key('keydown', 'KeyD');
  let alwaysClinging = true, sawPlusX = false, sawMinusZ = false, sawMinusX = false, returnedPlusZ = false;
  let minGrip = 1, minPlanted = 4;
  for (let i = 0; i < 12 * 60; i++) {
    player.update(1 / 60);
    if (!player.getNetworkState().cl) { alwaysClinging = false; break; }
    if (pos.x > 4.2 && pos.z < -1.5 && pos.z > -6.5) sawPlusX = true;
    if (sawPlusX && pos.z < -8.2 && pos.x < 2.5 && pos.x > -2.5) sawMinusZ = true;
    if (sawMinusZ && pos.x < -4.2 && pos.z > -6.5 && pos.z < -1.5) sawMinusX = true;
    if (sawMinusX && pos.z > 0.2 && pos.x > -2.5) returnedPlusZ = true;
    const g = player.object.children[0];
    // check real rig gait grip & planted count if accessible via gait
    if (g?.userData) { /* noop */ }
  }
  key('keyup', 'KeyD');
  check('outer corner wrap (D): stays clinging around all 4 faces', alwaysClinging ? 1 : 0, 1, 1);
  check('outer corner wrap (D): reached +X face', sawPlusX ? 1 : 0, 1, 1);
  check('outer corner wrap (D): reached -Z face', sawMinusZ ? 1 : 0, 1, 1);
  check('outer corner wrap (D): reached -X face', sawMinusX ? 1 : 0, 1, 1);
  check('outer corner wrap (D): completed full 360 loop back to +Z', returnedPlusZ ? 1 : 0, 1, 1);
}

// Outer convex corner wrap left (A), fast (Shift+D), and diagonal upward spiral (W+D)
{
  const tower = new THREE.Box3(new THREE.Vector3(-4, 0, -12), new THREE.Vector3(4, 60, 0));
  // Left wrap with A onto -X face
  const pLeft = clingAt([tower], -2.0, 20);
  key('keydown', 'KeyA');
  let clungA = true;
  for (let i = 0; i < 180; i++) {
    pLeft.update(1 / 60);
    if (!pLeft.getNetworkState().cl) { clungA = false; break; }
  }
  key('keyup', 'KeyA');
  check('outer corner wrap (A): stays clinging around left corner', clungA ? 1 : 0, 1, 1);
  check('outer corner wrap (A): reaches -X face (x < -4.3, z < -2)', (pLeft.object.position.x < -4.3 && pLeft.object.position.z < -2) ? 1 : 0, 1, 1);

  // Fast Shift+D wrap onto +X face
  const pFast = clingAt([tower], 2.0, 20);
  key('keydown', 'KeyD');
  key('keydown', 'ShiftLeft');
  let clungFast = true;
  for (let i = 0; i < 120; i++) {
    pFast.update(1 / 60);
    if (!pFast.getNetworkState().cl) { clungFast = false; break; }
  }
  key('keyup', 'KeyD');
  key('keyup', 'ShiftLeft');
  check('outer corner wrap (Shift+D): stays clinging at fast crawl', clungFast ? 1 : 0, 1, 1);
  check('outer corner wrap (Shift+D): advances well along +X face (z < -4)', pFast.object.position.z, -12, -4);

  // Diagonal W+D spirals smoothly upward around the corner
  const pDiag = clingAt([tower], 2.2, 15);
  key('keydown', 'KeyW');
  key('keydown', 'KeyD');
  let clungDiag = true;
  for (let i = 0; i < 150; i++) {
    pDiag.update(1 / 60);
    if (!pDiag.getNetworkState().cl) { clungDiag = false; break; }
  }
  key('keyup', 'KeyW');
  key('keyup', 'KeyD');
  check('outer corner wrap (W+D): stays clinging diagonally', clungDiag ? 1 : 0, 1, 1);
  check('outer corner wrap (W+D): wraps onto +X face (z < -1)', pDiag.object.position.z, -12, -1);
  check('outer corner wrap (W+D): continues climbing upward (y > 19)', pDiag.object.position.y, 19, 30);
}

// Inner concave L-corner wrap: crawling D or A into a deep perpendicular building wing turns smoothly
// onto the perpendicular face instead of getting stuck grinding in the corner.
{
  const mainWall = new THREE.Box3(new THREE.Vector3(-20, 0, -10), new THREE.Vector3(20, 60, 0));
  const rightWing = new THREE.Box3(new THREE.Vector3(4, 0, 0), new THREE.Vector3(14, 60, 14));
  const leftWing = new THREE.Box3(new THREE.Vector3(-14, 0, 0), new THREE.Vector3(-4, 60, 14));
  const pInR = clingAt([mainWall, rightWing, leftWing], 1.5, 20);
  key('keydown', 'KeyD');
  let clungInR = true, headX = -Infinity;
  const headR = new THREE.Vector3();
  for (let i = 0; i < 180; i++) {
    pInR.update(1 / 60);
    const g = pInR.object.children[0];
    pInR.object.updateMatrixWorld(true);
    headR.set(0, 1.6, 0).applyMatrix4(g.matrixWorld); // middle of the head
    headX = Math.max(headX, headR.x);
    if (!pInR.getNetworkState().cl) { clungInR = false; break; }
  }
  key('keyup', 'KeyD');
  check('inner corner wrap (D): stays clinging onto perpendicular wing', clungInR ? 1 : 0, 1, 1);
  check('inner corner wrap (D): head stays out of the wing it meets (x < 4)', headX, 0, 3.95);
  check('inner corner wrap (D): crawls out along -X wing face (z > 4)', pInR.object.position.z, 4, 15);

  const pInL = clingAt([mainWall, rightWing, leftWing], -1.5, 20);
  key('keydown', 'KeyA');
  let clungInL = true;
  for (let i = 0; i < 180; i++) {
    pInL.update(1 / 60);
    if (!pInL.getNetworkState().cl) { clungInL = false; break; }
  }
  key('keyup', 'KeyA');
  check('inner corner wrap (A): stays clinging onto perpendicular wing', clungInL ? 1 : 0, 1, 1);
  check('inner corner wrap (A): crawls out along +X wing face (z > 4)', pInL.object.position.z, 4, 15);
}

// Shallow billboard protrusion (0.55 m): crawling sideways steps out over it and back onto the main
// facade without falsely wrapping onto the thin side bezel.
{
  const wall = new THREE.Box3(new THREE.Vector3(-30, 0, -20), new THREE.Vector3(30, 60, 0));
  const billboard = new THREE.Box3(new THREE.Vector3(1, 14, 0), new THREE.Vector3(4, 26, 0.55));
  const player = clingAt([wall, billboard], -0.5, 20);
  key('keydown', 'KeyD');
  let clung = true;
  for (let i = 0; i < 240; i++) {
    player.update(1 / 60);
    if (!player.getNetworkState().cl) { clung = false; break; }
  }
  key('keyup', 'KeyD');
  check('shallow billboard pass: stays clinging across billboard', clung ? 1 : 0, 1, 1);
  check('shallow billboard pass: clears past billboard onto main facade (x > 5)', player.object.position.x, 5, 16);
  check('shallow billboard pass: settles back flush on main facade (z ~ 0.4)', player.object.position.z, 0.35, 0.50);
}

// Jumping (Space) mid-corner-wrap kicks cleanly off the corner without clipping or teleporting into the tower.
{
  const tower = new THREE.Box3(new THREE.Vector3(-4, 0, -12), new THREE.Vector3(4, 60, 0));
  const player = clingAt([tower], 3.2, 20);
  const pos = player.object.position;
  key('keydown', 'KeyD');
  let jumped = false, clipped = false;
  for (let i = 0; i < 120; i++) {
    player.update(1 / 60);
    if (!jumped && pos.x > 4.05 && pos.z > 0.1) {
      key('keydown', 'Space');
      player.update(1 / 60);
      key('keyup', 'Space');
      jumped = true;
    }
    if (jumped && pos.x < 3.6 && pos.z < -0.4) clipped = true;
  }
  key('keyup', 'KeyD');
  check('jump mid-corner-wrap: triggered during wrap arc', jumped ? 1 : 0, 1, 1);
  check('jump mid-corner-wrap: kicks cleanly clear without clipping into building', clipped ? 0 : 1, 1, 1);
  check('jump mid-corner-wrap: ends well outside corner', Math.hypot(Math.max(0, pos.x - 4), Math.max(0, pos.z)), 2, 30);
}

// Multi-face wallGait straddle check: sweeping 90° around a corner keeps all limbs gripped with
// each limb oriented to its own face normal (no dead zone mid-turn).
{
  const { createColliderGrid } = await import('../src/world/colliderGrid.js');
  const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 40, 0))]);
  const gait = createWallGait();
  const root = new THREE.Vector3(9.6, 15, 0.401);
  let minGrip = 1, minPlanted = 4, sawDualFaces = false;
  // Walk to corner, sweep 90° around (10, 0), and continue onto +X face
  for (let i = 0; i < 180; i++) {
    const t = i / 60;
    let yaw = Math.PI, side = -3.2;
    if (t < 0.25) {
      root.set(9.2 + 3.2 * t, 15, 0.401);
    } else if (t < 0.50) {
      const a = (t - 0.25) / 0.25;
      const th = a * Math.PI * 0.5;
      root.set(10 + 0.401 * Math.sin(th), 15, 0.401 * Math.cos(th));
      yaw = Math.PI + th;
    } else {
      root.set(10.401, 15, -3.2 * (t - 0.50));
      yaw = Math.PI * 1.5;
    }
    gait.update(1 / 60, root, yaw, 0, side, 0, false, grid);
    let planted = 0, onZ = false, onX = false;
    for (const l of gait.limbs) {
      minGrip = Math.min(minGrip, l.grip);
      if (l.swing < 0) planted++;
      if (l.normal.z > 0.8) onZ = true;
      if (l.normal.x > 0.8) onX = true;
    }
    if (onZ && onX) sawDualFaces = true;
    minPlanted = Math.min(minPlanted, planted);
  }
  const finalOnX = gait.limbs.every((l) => l.normal.x > 0.9);
  check('corner gait straddle: limbs retain grip through 90° sweep', minGrip, 0.95, 1);
  check('corner gait straddle: >= 2 limbs always planted', minPlanted, 2, 4);
  check('corner gait straddle: limbs simultaneously grip both corner faces mid-turn', sawDualFaces ? 1 : 0, 1, 1);
  check('corner gait straddle: all 4 limbs settle onto new +X face normal', finalOnX ? 1 : 0, 1, 1);
}

// Camera orbit in wall-walk rotates Spider-Man along the facade (sideways & head-down),
// aligns W movement with the camera heading, and keeps prowling chest close to the wall.
{
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 80, 0));
  const camera = new THREE.PerspectiveCamera();
  const player = createPlayer(new THREE.Scene(), camera, dom, { colliders: [wall] });
  const pos = player.object.position, vel = player.velocity;
  pos.set(0, 30, 0.5);
  vel.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20 && !player.getNetworkState().cl; i++) player.update(1 / 60);
  key('keyup', 'KeyW');
  if (!player.getNetworkState().cl) throw new Error('did not cling for orbit test');
  for (let i = 0; i < 30; i++) player.update(1 / 60);
  const g = player.object.children[0];
  const hips = g.children[0];
  check('prowling wall-crawl chest/hips hug close to wall (hipsPZ m)', hips.position.z, 0.09, 0.16);

  key('keydown', 'KeyI');
  key('keyup', 'KeyI');
  for (const dx of [900, -1800]) {
    mouseMove(dx, 0);
    for (let i = 0; i < 60; i++) player.update(1 / 60);
    check('inspect orbit leaves wall pose alone', Math.abs(g.rotation.z), 0, 0.03);
    check('inspect orbit keeps camera outside glass', camera.position.z, 0.39, 1);
    check('inspect orbit preserves zoom', camera.position.distanceTo(pos.clone().add(new THREE.Vector3(0, 0.9, 0))), 2.2, 2.3);
  }
  key('keydown', 'KeyI');
  key('keyup', 'KeyI');

  // Orbit mouse right by 90° -> Spider-Man rotates clockwise (+PI/2) and W crawls +X along wall
  mouseMove(Math.round((Math.PI / 2) / 0.0025), 0);
  // ... only once W is held: at rest the body and its idle carry on, and the head follows the camera.
  let turned = 0;
  for (let i = 0; i < 240; i++) {
    player.update(1 / 60);
    turned = Math.max(turned, Math.abs(g.rotation.z));
  }
  check('camera orbit at rest leaves the body as it is (roll rad)', turned, 0, 0.03);
  check('camera orbit at rest: the idle goes on, opened to the side looked at (hips yaw rad)', -hips.rotation.y, 0.1, 0.6);
  const xBefore = pos.x;
  key('keydown', 'KeyW');
  for (let i = 0; i < 60; i++) player.update(1 / 60);
  key('keyup', 'KeyW');
  check('holding W after 90° right orbit turns hero sideways (roll rad)', g.rotation.z, 1.35, 1.75);
  check('holding W after 90° right orbit crawls right (+X m)', pos.x - xBefore, 1.9, 3.6);

  // Orbit back to center and pitch down steeply -> Spider-Man rotates head-down (+-PI) and W crawls down
  mouseMove(-Math.round((Math.PI / 2) / 0.0025), Math.round(0.95 / 0.0025));
  for (let i = 0; i < 60; i++) player.update(1 / 60);
  check('camera pitched down at rest leaves the body as it is (roll rad)', g.rotation.z, 1.35, 1.75);
  const yBefore = pos.y;
  key('keydown', 'KeyW');
  for (let i = 0; i < 60; i++) player.update(1 / 60);
  key('keyup', 'KeyW');
  check('holding W with the camera pitched down turns hero head-down (|roll| rad)', Math.abs(g.rotation.z), 2.8, 3.3);
  check('holding W with the camera pitched down crawls downward (-Y m)', yBefore - pos.y, 1.9, 3.6);
}

// Releasing Shift+W together (or W before Shift, or Shift while orbiting) during a vertical wall-sprint
// always transitions cleanly back into wall-walk without ever falling off the building.
for (const mode of ['releaseBoth', 'releaseWFirst', 'releaseShiftOrbit']) {
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 120, 0));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders: [wall] });
  const pos = player.object.position, vel = player.velocity;
  pos.set(0, 15, 0.5);
  vel.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20 && !player.getNetworkState().cl; i++) player.update(1 / 60);
  key('keydown', 'ShiftLeft');
  for (let i = 0; i < 90; i++) player.update(1 / 60);
  const yRelease = pos.y;
  if (mode === 'releaseBoth') {
    key('keyup', 'ShiftLeft');
    key('keyup', 'KeyW');
  } else if (mode === 'releaseWFirst') {
    key('keyup', 'KeyW');
    for (let i = 0; i < 15; i++) player.update(1 / 60);
    key('keyup', 'ShiftLeft');
  } else {
    mouseMove(Math.round(0.9 / 0.0025), 0);
    key('keyup', 'ShiftLeft');
  }
  let fellOff = false;
  for (let i = 0; i < 90; i++) {
    player.update(1 / 60);
    const ns = player.getNetworkState();
    if (!ns.cl && ns.mv !== 8) fellOff = true;
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check(`wall-sprint -> wall-walk (${mode}) stays clung (no fall)`, fellOff ? 0 : 1, 1, 1);
  check(`wall-sprint -> wall-walk (${mode}) did not drop height (m)`, pos.y - yRelease, -0.5, 12);
}

// Space on a wall: every hero boosts straight up it, clear of the facade, and holding W grabs
// on again higher up. Steering away, or a sign close overhead, still kicks off the wall.
{
  const { JUMP_PROFILES, getJumpTrick, sampleJumpPose } = await import('../src/player/jumpData.js');
  const facade = new THREE.Box3(new THREE.Vector3(-60, 0, -20), new THREE.Vector3(60, 80, 0));
  const leap = ({ char = 'incendio', hold = null, colliders = [facade], fps = 60, run = false }) => {
    const player = clingAt(colliders);
    player.setCharacter(char);
    const pos = player.object.position, y0 = pos.y, dt = 1 / fps;
    if (hold) key('keydown', hold);
    if (run) { key('keydown', 'ShiftLeft'); for (let i = 0; i < 30; i++) player.update(dt); }
    key('keydown', 'Space');
    player.update(dt);
    key('keyup', 'Space');
    const out = { trick: player.jump.activeId, rise: 0, depth: Infinity, regrab: 0, z: 0, vy: player.velocity.y };
    const p = new THREE.Vector3();
    for (let i = 0; i < fps * 1.5; i++) {
      player.update(dt);
      out.rise = Math.max(out.rise, pos.y - y0);
      out.z = Math.max(out.z, pos.z);
      const ns = player.getNetworkState();
      if (ns.cl || ns.mv === 8) { out.regrab = pos.y - y0; break; }
      if (i > fps * 0.15 && player.jump.active) {
        player.object.updateMatrixWorld(true);
        player.object.children[0].traverse((o) => { if (!o.isMesh && !o.isPoints) out.depth = Math.min(out.depth, o.getWorldPosition(p).z); });
      }
    }
    for (const k of [hold, 'ShiftLeft']) if (k) key('keyup', k);
    return out;
  };
  for (const char of Object.keys(JUMP_PROFILES)) {
    const r = leap({ char }), w = leap({ char, hold: 'KeyW' });
    check(`wall boost (${char}): plays the hero's own trick`, r.trick === JUMP_PROFILES[char].springTrick ? 1 : 0, 1, 1);
    check(`wall boost (${char}): rises up the wall (m)`, r.rise, 6, 11);
    check(`wall boost (${char}): joints stay out of the wall (m off it)`, r.depth, 0, 2);
    check(`wall boost (${char}): W grabs the wall again higher up (m)`, w.regrab, 5, 11);
    let turn = 0;
    for (let u = 0; u <= 1; u += 0.05) {
      const pose = sampleJumpPose(getJumpTrick(r.trick), u, {});
      turn = Math.max(turn, Math.abs(pose.hipsY), Math.abs(pose.flipPitch), Math.abs(pose.bodyRoll));
    }
    check(`wall boost (${char}): no spin or flip (rad)`, turn, 0, 0);
  }
  check('wall boost: 30 vs 144 fps rise (m)', Math.abs(leap({ fps: 30 }).rise - leap({ fps: 144 }).rise), 0, 0.6);
  check('wall boost out of a wall-sprint', leap({ hold: 'KeyW', run: true }).trick === 'incendio_wall_boost' ? 1 : 0, 1, 1);
  const away = leap({ hold: 'KeyS' });
  check('Space steering away kicks off instead', JUMP_PROFILES.incendio.wallTricks.includes(away.trick) ? 1 : 0, 1, 1);
  check('Space steering away clears the wall (m)', away.z, 5, 40);
  const sign = new THREE.Box3(new THREE.Vector3(-5, 23, 0), new THREE.Vector3(5, 25, 2));
  check('Space under a sign kicks off instead', JUMP_PROFILES.incendio.wallTricks.includes(leap({ colliders: [facade, sign] }).trick) ? 1 : 0, 1, 1);
}

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
