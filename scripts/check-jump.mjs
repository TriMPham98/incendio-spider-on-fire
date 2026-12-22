// Headless regression check for terrestrial jumps: tap jump, hold-to-charge super-jump,
// roof-edge auto-launch while charging, flow chain bounce, roll-jump, pose integrity,
// and framerate invariance across all 5 characters.
// Usage: npm run check:jump
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom };

const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { MOVE } = await import('../src/player/hero.js');
const { JUMP_PROFILES, JUMP_TRICKS, sampleJumpPose } = await import('../src/player/jumpData.js');

const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));

let failed = 0;
function check(name, value, min, max) {
  const ok = typeof min === 'boolean' ? value === min : (value >= min && value <= max);
  if (!ok) failed++;
  const want = typeof min === 'boolean' ? String(min) : `${min} to ${max}`;
  const fmt = typeof value === 'number' ? value.toFixed(3) : String(value);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${fmt} (want ${want})`);
}

function makePlayer(colliders = [], char = 'peter', options = {}) {
  for (const t in listeners) listeners[t].length = 0;
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.2, 1200);
  const player = createPlayer(new THREE.Scene(), camera, dom, { colliders, ...options });
  player.setCharacter(char);
  player.object.position.set(0, 0, 0);
  for (let i = 0; i < 90; i++) player.update(1 / 60);
  return { player, camera, pos: player.object.position, vel: player.velocity, rig: player.object.children[0] };
}

// 1. Normal quick tap jump (all 5 characters): snappy height (~3.1-3.8 m), full-arc animation, no post-launch squat
for (const char of Object.keys(JUMP_PROFILES)) {
  const { player, pos, vel, rig } = makePlayer([], char);
  key('keydown', 'Space');
  for (let i = 0; i < 4; i++) player.update(1 / 60); // ~67 ms tap coil
  const sawCoil = player.getNetworkState().mv === MOVE.CHARGE;
  key('keyup', 'Space');
  let maxY = 0, airtime = 0, leftGround = false, landed = false, trickEndU = 0;
  let minKnee = Infinity, maxFore = -Infinity, sawRecover = false;
  for (let i = 0; i < 120; i++) {
    player.update(1 / 60);
    const ns = player.getNetworkState();
    if (!ns.g) { leftGround = true; airtime += 1 / 60; }
    else if (leftGround) { landed = true; if (ns.mv === MOVE.RECOVER) sawRecover = true; break; }
    maxY = Math.max(maxY, pos.y);
    if (ns.ju) trickEndU = Math.max(trickEndU, ns.ju);
    // Check anatomical safety on box rig
    const hips = rig.children[0];
    const torso = hips.children.find(c => c.children.length >= 3);
    const legs = hips.children.filter(c => c.type === 'Group' && c !== torso);
    for (const leg of legs) {
      const shin = leg.children.find(c => c.type === 'Group');
      if (shin) minKnee = Math.min(minKnee, shin.rotation.x);
    }
    if (torso) {
      const arms = torso.children.filter(c => c.type === 'Group' && Math.abs(c.position.x) > 0.2);
      for (const arm of arms) {
        const fore = arm.children.find(c => c.type === 'Group');
        if (fore) maxFore = Math.max(maxFore, fore.rotation.x);
      }
    }
  }
  check(`${char} tap jump: grounded coil before takeoff`, sawCoil, true);
  check(`${char} tap jump: peak height (m)`, maxY, 3.0, 4.1);
  check(`${char} tap jump: crisp airtime (s)`, airtime, 0.78, 1.15);
  check(`${char} tap jump: lands cleanly without stun`, landed && !sawRecover, true);
  check(`${char} tap jump: knees never hyperextend (rad)`, minKnee, 0, 3);
  check(`${char} tap jump: elbows never hyperextend (rad)`, maxFore, -3, 0.01);
}

// 2. Hold-to-charge Super-Jump (all 5 characters): deep crouch, ~8.5-11 m peak height, signature charge trick, no hard-land stun
for (const char of Object.keys(JUMP_PROFILES)) {
  const { player, pos, vel, camera } = makePlayer([], char);
  const camYIdle = camera.position.y;
  key('keydown', 'Space');
  for (let i = 0; i < 48; i++) player.update(1 / 60); // 0.80 s full charge
  const nsCharge = player.getNetworkState();
  const camYCharged = camera.position.y;
  key('keyup', 'Space');
  player.update(1 / 60);
  const launchTrick = player.jump.activeId;
  const launchVy = vel.y;
  let maxY = 0, landed = false, sawRecover = false;
  for (let i = 0; i < 200; i++) {
    player.update(1 / 60);
    maxY = Math.max(maxY, pos.y);
    const ns = player.getNetworkState();
    if (i > 10 && ns.g) {
      landed = true;
      if (ns.mv === MOVE.RECOVER) sawRecover = true;
      break;
    }
  }
  check(`${char} charge jump: enters MOVE.CHARGE`, nsCharge.mv === MOVE.CHARGE, true);
  check(`${char} charge jump: camera compresses during crouch (dy m)`, camYIdle - camYCharged, 0.15, 0.8);
  check(`${char} charge jump: plays signature charge trick`, launchTrick === JUMP_PROFILES[char].chargeTrick, true);
  check(`${char} charge jump: launch vy (m/s)`, launchVy, 18.5, 22.5);
  check(`${char} charge jump: superhuman peak height (m)`, maxY, 8.2, 11.8);
  check(`${char} charge jump: lands cleanly without stun`, landed && !sawRecover, true);
}

// 3. Running tap jump out of sprint loses ZERO speed during tap coil & carries forward burst
{
  const { player, pos, vel } = makePlayer([], 'miles');
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  for (let i = 0; i < 60; i++) player.update(1 / 60);
  const preSprint = Math.hypot(vel.x, vel.z);
  key('keydown', 'Space');
  for (let i = 0; i < 4; i++) player.update(1 / 60); // 67 ms tap
  const duringCoil = Math.hypot(vel.x, vel.z);
  key('keyup', 'Space');
  player.update(1 / 60);
  const launchSpd = Math.hypot(vel.x, vel.z);
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('sprint tap jump: zero slowdown during 67 ms tap coil (m/s)', duringCoil, preSprint - 0.2, preSprint + 0.2);
  check('sprint tap jump: boosts forward leap speed (m/s)', launchSpd, 14.0, 18.5);
}

// 4. Running full-charge super-leap clears a huge rooftop gap (horizontal distance > 24 m)
{
  const { player, pos, vel } = makePlayer([], 'peter');
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  for (let i = 0; i < 45; i++) player.update(1 / 60);
  key('keydown', 'Space');
  for (let i = 0; i < 48; i++) player.update(1 / 60);
  const z0 = pos.z;
  const prowlSpd = Math.hypot(vel.x, vel.z);
  key('keyup', 'Space');
  let maxY = 0;
  for (let i = 0; i < 180; i++) {
    player.update(1 / 60);
    maxY = Math.max(maxY, pos.y);
    if (i > 10 && player.grounded) break;
  }
  const dist = Math.abs(pos.z - z0);
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('sprint charge crouch-run keeps moving smoothly (m/s)', prowlSpd, 6.5, 10.5);
  check('sprint full-charge super-leap horizontal distance (m)', dist, 20, 42);
  check('sprint full-charge super-leap height (m)', maxY, 8.2, 12.0);
}

// 5. Running off a roof edge while holding charge auto-launches cleanly (never walks off coiled!)
{
  const roof = box(-20, 0, 0, 20, 40, 40);
  const { player, pos, vel } = makePlayer([roof], 'gwen');
  pos.set(0, 40, 6);
  for (let i = 0; i < 5; i++) player.update(1 / 60);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  key('keydown', 'Space');
  let launchedVy = 0, launchedTrick = null;
  for (let i = 0; i < 90; i++) {
    player.update(1 / 60);
    if (!player.grounded && launchedVy === 0) {
      launchedVy = vel.y;
      launchedTrick = player.jump.activeId;
      break;
    }
  }
  key('keyup', 'Space');
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('roof-edge charge auto-launches upward (vy m/s)', launchedVy, 15.0, 23.0);
  check('roof-edge charge auto-launch uses charge trick', launchedTrick === 'gwen_silk_soar', true);
}

// 6. Rhythm flow chain jumps launch immediately on keydown (zero charge delay) and keep momentum
{
  const { player, pos, vel } = makePlayer([], 'miles');
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  for (let i = 0; i < 45; i++) player.update(1 / 60);
  // First hop
  key('keydown', 'Space');
  for (let i = 0; i < 3; i++) player.update(1 / 60);
  key('keyup', 'Space');
  for (let i = 0; i < 120; i++) {
    player.update(1 / 60);
    if (i > 10 && player.grounded) break;
  }
  const landSpd = Math.hypot(vel.x, vel.z);
  // Press Space within CHAIN_WINDOW while holding Space -> MUST bounce on frame 1 (no charge delay!)
  key('keydown', 'Space');
  player.update(1 / 60);
  const chainImmediate = !player.grounded && player.jump.chain === 1;
  const chainTrick = player.jump.activeId;
  key('keyup', 'Space');
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('landing preserves sprint momentum (m/s)', landSpd, 11.5, 18.0);
  check('flow chain jump bounces immediately on Space press', chainImmediate, true);
  check('flow chain jump plays chain trick', JUMP_PROFILES.miles.chainTricks.includes(chainTrick), true);
}

// 7. Roll-jump parkour spring (KeyV -> Space) launches immediately with momentum & chain trick
{
  const { player, vel } = makePlayer([], 'peter');
  key('keydown', 'KeyW');
  key('keydown', 'KeyV');
  player.update(1 / 60);
  key('keyup', 'KeyV');
  for (let i = 0; i < 16; i++) player.update(1 / 60); // past dodgeLock (62% of 0.36 s = 0.223 s)
  key('keydown', 'Space');
  player.update(1 / 60);
  const rollJumped = !player.grounded && vel.y > 12.5;
  const rollTrick = player.jump.activeId;
  key('keyup', 'Space');
  key('keyup', 'KeyW');
  check('roll-jump springs immediately out of dodge roll', rollJumped, true);
  check('roll-jump enters flow chain trick', JUMP_PROFILES.peter.chainTricks.includes(rollTrick), true);
}

// 8. Framerate invariance: 30 vs 144 fps tap jump & charge jump heights match closely
{
  const runAt = (fps, holdSec) => {
    const { player, pos } = makePlayer([], 'peter');
    const dt = 1 / fps;
    key('keydown', 'Space');
    for (let t = 0; t < holdSec; t += dt) player.update(dt);
    key('keyup', 'Space');
    let maxY = 0;
    for (let t = 0; t < 2.2; t += dt) {
      player.update(dt);
      maxY = Math.max(maxY, pos.y);
      if (t > 0.2 && player.grounded) break;
    }
    return maxY;
  };
  check('tap jump 30 vs 144 fps height diff (m)', Math.abs(runAt(30, 0.06) - runAt(144, 0.06)), 0, 0.25);
  check('charge jump 30 vs 144 fps height diff (m)', Math.abs(runAt(30, 0.78) - runAt(144, 0.78)), 0, 0.45);
}

// 9. No jump trick may perform an upright vertical ballerina pirouette (hipsY >= PI without a somersault/roll)
{
  const pose = {};
  for (const trick of Object.values(JUMP_TRICKS)) {
    let maxHipsY = 0, maxPitch = 0, maxRoll = 0;
    for (let i = 0; i <= 40; i++) {
      sampleJumpPose(trick, i / 40, pose);
      maxHipsY = Math.max(maxHipsY, Math.abs(pose.hipsY));
      maxPitch = Math.max(maxPitch, Math.abs(pose.flipPitch));
      maxRoll = Math.max(maxRoll, Math.abs(pose.bodyRoll));
    }
    const uprightPirouette = maxHipsY >= Math.PI && maxPitch < Math.PI && maxRoll < Math.PI;
    check(`no upright pirouette: ${trick.id}`, uprightPirouette, false);
  }
}

// 10. Environmental second jump: avenue twin-web slingshot, single-building web-snap, open-floor shockwave, and open-sky fallback
{
  const triggerAirJump = (colliders, startPos, char = 'miles') => {
    const { player, pos, vel } = makePlayer(colliders, char);
    pos.set(...startPos);
    vel.set(0, 4, -10);
    // Step 12 frames airborne so coyote time expires
    for (let i = 0; i < 12; i++) { vel.set(0, 4, -10); player.update(1 / 60); }
    pos.set(...startPos);
    vel.set(0, 4, -10);
    key('keydown', 'KeyW');
    key('keydown', 'Space');
    player.update(1 / 60);
    key('keyup', 'Space');
    key('keyup', 'KeyW');
    const st = player.jump.getJumpState();
    const ns = player.getNetworkState();
    return { env: st?.env, ns, vel: vel.clone() };
  };

  // 10a. Street canyon flanked by left (-X) and right (+X) buildings -> twin-web slingshot!
  const canyon = [
    box(-24, 0, -80, -10, 45, 20), // left building (x = -10 face)
    box(10, 0, -80, 24, 45, 20),   // right building (x = +10 face)
  ];
  const sling = triggerAirJump(canyon, [0, 4, 0], 'miles');
  check('air jump in street canyon: selects twin-web slingshot', sling.env?.kind === 'slingshot', true);
  check('air jump slingshot: right anchor on +X facade (x = 10)', sling.env?.a.x ?? 0, 9.9, 10.1);
  check('air jump slingshot: left anchor on -X facade (x = -10)', sling.env?.b.x ?? 0, -10.1, -9.9);
  check('air jump slingshot: syncs je="s" over network', sling.ns.je === 's', true);
  check('air jump slingshot: extra upward & forward boost (vy m/s)', sling.vel.y, 12.8, 16.5);

  // 10b. Single building on the right (+X) -> single-arm web snap on right hand (hand = 0)
  const oneWall = [box(10, 0, -80, 24, 45, 20)];
  const snap = triggerAirJump(oneWall, [0, 4, 0], 'peter');
  check('air jump near single building: selects web snap', snap.env?.kind === 'web', true);
  check('air jump web snap: uses right hand (0) for +X building', snap.env?.hand === 0, true);
  check('air jump web snap: attaches to actual facade (x = 10)', snap.env?.a.x ?? 0, 9.9, 10.1);
  check('air jump web snap: syncs je="w" over network', snap.ns.je === 'w', true);

  // 10c. Low over open plaza / street with no buildings -> surface push-off on floor y = 0
  const floor = triggerAirJump([], [0, 4, 0], 'miles');
  check('air jump low over open street: selects ground surface push-off', floor.env?.kind === 'ground', true);
  check('air jump ground push-off: anchors to street y = 0', floor.env?.a.y ?? -1, -0.01, 0.01);
  check('air jump ground push-off: syncs je="g" over network', floor.ns.je === 'g', true);

  // 10d. High open sky (y = 150, no buildings) -> clean null fallback
  const sky = triggerAirJump([], [0, 150, 0], 'miles');
  check('air jump in high open sky: env is null', sky.env === null, true);
}

// Sprint taps read the launch direction, using the same trick IDs as remote playback.
function sprintTap(char, roofGap, obstacle = false, hz = 60, hold = 1) {
  const roof = roofGap != null;
  const colliders = roof ? [
    box(-10, 0, 0, 10, 40, 30),
    box(-10, 0, -roofGap - 20, 10, 40, -roofGap),
  ] : obstacle ? [box(-2, 0, -6, 2, 1.5, -4)] : [];
  const { player, pos, vel, rig } = makePlayer(colliders, char);
  pos.set(0, roof ? 40 : 0, 15);
  const dt = 1 / hz;
  for (let i = 0; i < 5; i++) player.update(dt);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  for (let i = 0; i < hz; i++) player.update(dt);
  key('keydown', 'Space');
  for (let i = 0; i < hold; i++) player.update(dt);
  pos.z = roof ? 1 : 0;
  key('keyup', 'Space');
  player.update(dt);
  const launch = { speed: -vel.z, trick: player.getNetworkState().jp };
  let peak = pos.y, inverted = false;
  for (let i = 0; i < hz * 1.5 && !player.grounded; i++) {
    player.update(dt);
    inverted ||= new THREE.Vector3(0, 1, 0).applyQuaternion(rig.quaternion).y < -0.7;
    peak = Math.max(peak, pos.y);
  }
  return { ...launch, inverted, peak, z: pos.z, landed: player.grounded && pos.y >= 39.99 };
}

for (const [char, profile] of Object.entries(JUMP_PROFILES)) {
  const street = sprintTap(char, null, false, 60, 11);
  check(char + ' first sprint jump is a stride leap', profile.groundHops.includes(street.trick), true);
  check(char + ' first sprint jump stays upright', street.inverted, false);
  const vault = sprintTap(char, null, true);
  check(char + ' clears an obstacle without a trick', profile.groundHops.includes(vault.trick) && !vault.inverted, true);
  check(char + ' low vault peak', vault.peak, 2, 2.8);
  check(char + ' clears obstacle without stopping', vault.z, -16, -10);
}
// Linked sprint jumps build up in order, each somersault is over before the feet come down,
// and a tap from a standstill bends the knees before it leaves.
for (const [char, profile] of Object.entries(JUMP_PROFILES)) {
  for (const hz of [30, 60, 120]) {
    const { player, rig } = makePlayer([], char);
    key('keydown', 'KeyW');
    key('keydown', 'ShiftLeft');
    for (let i = 0; i < hz; i++) player.update(1 / hz);
    const seen = [], left = [];
    let lean = 0;
    for (let jump = 0; jump < 4; jump++) {
      key('keydown', 'Space');
      player.update(1 / hz);
      key('keyup', 'Space');
      for (let i = 0; i < 6 && player.grounded; i++) player.update(1 / hz);
      seen.push(player.jump.activeId);
      let u = 0, tipped = 0;
      for (let i = 0; i < hz * 2 && !player.grounded; i++) {
        u = player.jump.progress;
        tipped = Math.abs(rig.rotation.x - Math.PI * 2 * Math.round(rig.rotation.x / Math.PI / 2));
        player.update(1 / hz);
      }
      lean = Math.max(lean, tipped);
      left.push(u);
    }
    key('keyup', 'KeyW');
    key('keyup', 'ShiftLeft');
    const order = profile.groundHops.includes(seen[0])
      && seen.slice(1).every((id, i) => id === profile.chainTricks[i % profile.chainTricks.length]);
    check(`${char} ${hz} Hz tricks build up (${seen.join(', ')})`, order, true);
    check(`${char} ${hz} Hz tricks finish in the air`, Math.min(...left.slice(1)), 0.9, 1);

    check(`${char} ${hz} Hz lands feet first (rad off upright)`, lean, 0, 0.45);

    const still = makePlayer([], char).player;
    key('keydown', 'Space');
    still.update(1 / hz);
    key('keyup', 'Space');
    let coil = 1 / hz;
    for (; coil < 0.5 && still.grounded; coil += 1 / hz) still.update(1 / hz);
    check(`${char} ${hz} Hz standing tap coils first (s)`, coil, 0.1, 0.12 + 2.5 / hz); // to the nearest couple of frames
  }
}
// On the way down from a double jump the limbs keep moving, and the next one comes down in another shape.
for (const char of Object.keys(JUMP_PROFILES)) {
  if (char === 'prowler') continue;
  const { player, rig } = makePlayer([], char);
  const limbs = () => {
    const [torso, ...legs] = rig.children[0].children.filter(c => c.type === 'Group').sort((a, b) => b.children.length - a.children.length);
    return [...torso.children, ...legs].flatMap(c => c.type === 'Group' ? [c.rotation.x, c.rotation.z] : []);
  };
  const apart = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));
  const shapes = [];
  let still = Infinity;
  for (let jump = 0; jump < 3; jump++) {
    key('keydown', 'Space');
    for (let i = 0; i < 12 && player.grounded; i++) { player.update(1 / 60); key('keyup', 'Space'); }
    for (let i = 0; i < 20; i++) player.update(1 / 60);
    key('keydown', 'Space');
    player.update(1 / 60);
    key('keyup', 'Space');
    let held = 0, before = null;
    for (let i = 0; i < 200 && !player.grounded; i++) {
      player.update(1 / 60);
      if (player.jump.progress < 1) continue;
      if (held === 0) shapes.push(limbs());
      if (held % 10 === 0 && !player.grounded) {
        if (before) still = Math.min(still, apart(limbs(), before));
        before = limbs();
      }
      held++;
    }
    for (let i = 0; i < 60; i++) player.update(1 / 60);
  }
  check(char + ' never freezes on the way down (rad per 1/6 s)', still, 0.05, 3);
  check(char + ' comes down in a new shape each time (rad)', Math.min(apart(shapes[0], shapes[1]), apart(shapes[1], shapes[2])), 0.3, 6);
}
const flat = sprintTap('peter', null);
for (const hz of [30, 60, 120]) {
  const lip = sprintTap('peter', 16.3, false, hz);
  check(hz + ' Hz near lip boost', lip.speed - flat.speed, 0.3, 0.82);
  check(hz + ' Hz lands on roof', lip.landed, true);
}
const far = sprintTap('peter', 45);
check('roof edge from cold is a stride leap', JUMP_PROFILES.peter.groundHops.includes(far.trick), true);
check('distant roof gives no boost', far.speed - flat.speed, -0.01, 0.01);
check('distant roof still misses', far.landed, false);

// Run through the actual player update, including collision substeps and input priority.
for (const hz of [30, 60, 120]) {
  const dt = 1 / hz;
  const car = box(-2.2, 0, -1.85, 2.2, 1.52, 0);
  car.parked = true;
  const { player, pos, vel } = makePlayer([car]);
  pos.set(0, 0, 9);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let vaulted = false;
  for (let i = 0; i < 1.6 * hz; i++) {
    player.update(dt);
    vaulted ||= player.getNetworkState().mv === MOVE.VAULT;
  }
  check(hz + ' Hz auto vault', vaulted, true);
  check(hz + ' Hz runs past parked car', pos.z < -5 && -vel.z > 10, true);
}

for (const hz of [30, 60, 120]) {
  const { player, pos } = makePlayer([], 'peter', { poles: [{ x: -2, z: 0, end: 3, bar: 5.25, top: 3.9 }] });
  pos.set(0, 0, 16);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let caught = false;
  for (let i = 0; i < hz * 2; i++) {
    if (pos.z <= 7) key('keydown', 'Space');
    player.update(1 / hz);
    caught ||= player.getNetworkState().mv === MOVE.BAR;
  }
  check(hz + ' Hz one held press from the street catches a signal bar', caught, true);
}

for (const bar of [false, true]) {
  const pole = bar ? { x: -2, z: 0, end: 3, bar: 5.25, top: 3.9 } : { x: 0.72, z: 0, top: 5.55 };
  const { player, pos, vel } = makePlayer([], 'miles', { poles: [pole] });
  pos.set(0, bar ? 3.2 : 0, 0.86);
  vel.set(0, 0, -12);
  key('keydown', 'KeyW');
  key('keydown', 'Space');
  for (let i = 0; i < 12; i++) player.update(1 / 60);
  const mv = player.getNetworkState().mv;
  check('catches ' + (bar ? 'bar' : 'post'), bar ? mv === MOVE.BAR : [MOVE.POLE_L, MOVE.POLE_R].includes(mv), true);
  check('grip moves body', bar ? pos.z < 0 : pos.z < -0.25 && Math.abs(Math.hypot(pos.x - pole.x, pos.z) - 0.88) < 0.02, true);
  key('keyup', 'Space');
  player.update(1 / 60);
  check('release launches along input', vel.y > 8 && vel.z < -12 && !player.grounded && player.jump.active, true);
}

{
  const car = { axis: 'x', dir: 1, speed: 9, dx: 0, dz: 0 };
  car.roof = box(-1.1, 1.47, -0.78, 1.1, 1.52, 0.78);
  car.roof.vehicle = car;
  const { player, pos, vel } = makePlayer([], 'peter', { trafficCars: [car] });
  pos.set(0, 2, 0);
  for (let i = 0; i < 25; i++) player.update(1 / 60);
  check('land on traffic', pos.y, 1.51, 1.53);
  car.dx = 0.15;
  for (let i = 0; i < 30; i++) {
    car.roof.translate(new THREE.Vector3(car.dx, 0, 0));
    player.update(1 / 60);
  }
  check('ride moving roof', pos.x, 4.49, 4.51);
  key('keydown', 'Space');
  player.update(1 / 60);
  key('keyup', 'Space');
  for (let i = 0; i < 12 && player.grounded; i++) player.update(1 / 60);
  check('inherit car velocity', vel.x, 8.8, 9.1);
  check('spring off roof', vel.y > 12, true);
}

for (const hz of [30, 60, 120]) {
  const car = { axis: 'x', dir: 1, speed: 6, x: 0, z: -18, dx: 6/hz, dz: 0, yaw: Math.PI/2, moving: true };
  car.roof = box(-2.2, 0, -19, 2.2, 1.52, -17);
  car.roof.vehicle = car;
  const wall = box(10, 0, -32, 21, 25, -11);
  const { player, camera, pos } = makePlayer([wall], 'peter', { trafficCars: [car] });
  camera.position.set(0, 4, 5);
  camera.lookAt(0, 1, -18);
  key('keydown', 'KeyT');
  player.update(1/hz);
  key('keyup', 'KeyT');
  check(hz + ' Hz vehicle web reaches wall', car.tied === 6 && car.webAnchor.x === 10, true);
  camera.position.set(0, 4, 5);
  camera.lookAt(0, 1, -18);
  key('keydown', 'KeyQ');
  for (let i=0; i<hz*1.3; i++) {
    car.x += car.dx;
    car.roof.translate(new THREE.Vector3(car.dx, 0, 0));
    player.update(1/hz);
  }
  key('keyup', 'KeyQ');
  check(hz + ' Hz zip tracks moving car', Math.hypot(pos.x-car.x, pos.z-car.z, pos.y-1.52), 0, .45);
  check(hz + ' Hz crouch on roof', player.getNetworkState().mv === MOVE.PERCH, true);
}

{
  const cars = [0, -7].map(z => {
    const car = { x: 0, z, axis: 'z', dir: -1, speed: 0, dx: 0, dz: 0, yaw: Math.PI };
    car.roof = box(-1, 0, z-2.2, 1, 1.52, z+2.2);
    car.roof.vehicle = car;
    return car;
  });
  const { player, pos, vel } = makePlayer([], 'peter', { trafficCars: cars });
  pos.set(0, 1.6, 0);
  for (let i=0; i<10; i++) player.update(1/60);
  vel.z = -12;
  key('keydown','KeyW');
  key('keydown','ShiftLeft');
  let lowest = Infinity;
  for (let i=0; i<39; i++) {
    player.update(1/60);
    lowest = Math.min(lowest, pos.y);
  }
  check('sprint from one car roof to the next', lowest > 1.5 && pos.z < -6 && player.grounded, true);
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
