// Headless regression check for swing feel: runs the real swing.js with no body collisions.
// Usage: npm run check:swing
globalThis.window = { addEventListener() {} };
globalThis.document = { addEventListener() {}, pointerLockElement: null };
const THREE = await import('three');
const { createSwing, SWING } = await import('../src/player/swing.js');
const { buildHero, animate } = await import('../src/player/hero.js');
const { getJumpProfile } = await import('../src/player/jumpData.js');
const { GRAVITY } = await import('../src/player/physics.js');
const { createColliderGrid } = await import('../src/world/colliderGrid.js');

// Fly north (-Z) at a thin tower cap 30 m ahead, attach, swing for `time`, optionally release.
function run({ fps = 60, v = [0, 0, -20], y = 40, top = 70, time = 2, keys = {}, look = 0, release = false }) {
  const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-1, top - 1, -31), new THREE.Vector3(1, top, -29))]);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, -500, 0); // off the collider, so the auto-anchor search picks the tower
  camera.rotation.y = look;
  const pos = new THREE.Vector3(0, y, 0), vel = new THREE.Vector3(...v);
  const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => 'miles');
  const ctx = {
    pos, vel, grid, camera, keys: { KeyE: true, ...keys }, grounded: false, climbing: false, facing: Math.PI,
    moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
    meetWall: () => false,
  };
  const energy = () => vel.lengthSq() / 2 + GRAVITY * pos.y;
  const e0 = energy();
  swing.update(ctx, 0);
  if (!swing.active) throw new Error('tether did not attach');
  let minY = pos.y, maxStretch = 0, maxSpeed = 0, rope = Infinity;
  for (let i = 0; i < Math.round(time * fps); i++) {
    swing.update(ctx, 1 / fps);
    if (!swing.active) throw new Error(`tether dropped after ${(i / fps).toFixed(2)} s`);
    minY = Math.min(minY, pos.y);
    maxSpeed = Math.max(maxSpeed, vel.length());
    rope = Math.hypot(pos.x - swing.anchor.x, pos.y + SWING.BODY_HEIGHT - swing.anchor.y, pos.z - swing.anchor.z);
    maxStretch = Math.max(maxStretch, rope);
  }
  // usable energy = kinetic energy at attach + the drop to the bottom of the arc
  const usable = new THREE.Vector3(...v).lengthSq() / 2 + GRAVITY * (y - minY);
  const out = { x: pos.x, y: pos.y, z: pos.z, speed: vel.length(), kept: 1 + (energy() - e0) / usable, maxRope: maxStretch, maxSpeed };
  if (release) {
    ctx.keys.KeyE = false;
    swing.update(ctx, 1 / fps);
    out.gain = vel.length() / out.speed;
    out.quality = swing.lastReleaseQuality;
    out.flips = swing.flipCount;
  }
  return out;
}

const bool = (b) => (b ? 1 : 0);
let failed = 0;
function check(name, value, min, max) {
  const ok = value >= min && value <= max;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value.toFixed(3)} (want ${min} to ${max})`);
}

const free = run({});
check('hands-off swing keeps its energy', free.kept, 0.85, 1.0);
check('steep dive keeps its energy', run({ v: [0, -30, -10], y: 75, top: 95 }).kept, 0.8, 1.0);
check('D steers right (m)', run({ keys: { KeyD: true } }).x, 8, 30);
check('A steers left (m)', run({ keys: { KeyA: true } }).x, -30, -8);
check('looking left still bends the arc (m)', run({ look: 1 }).x, -40, -10);
check('D beats looking left (m)', run({ look: 1, keys: { KeyD: true } }).x, 5, 30);
const rel = run({ v: [0, 0, -25], time: 1.7, release: true }); // on the upswing
check('release was well timed', rel.quality, SWING.PERFECT, 1);
check('good release speed gain', rel.gain, 1.03, 1.15);
check('longest rope (m, starts at 40.9)', free.maxRope, 39.5, 42.5);
const a = run({ fps: 30 }), b = run({ fps: 144 });
check('30 vs 144 fps drift (m)', Math.hypot(a.y - b.y, a.z - b.z), 0, 0.6);
const w = run({ keys: { KeyW: true } });
check('W pump adds speed, under the cap', w.maxSpeed, free.maxSpeed + 2.5, SWING.SPEED_CAP);

// One press is one swing: a line that ends by itself must not fire the next while the button is held.
for (const end of ['top-out', 'snag', 'landing']) {
  const tower = new THREE.Box3(new THREE.Vector3(-1, 69, -31), new THREE.Vector3(1, 70, -29));
  const grid = createColliderGrid([tower]);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, -500, 0);
  const pos = new THREE.Vector3(0, 40, 0), vel = new THREE.Vector3(0, 0, -20);
  const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => 'miles');
  const ctx = {
    pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
    moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
    meetWall: () => false,
  };
  const frames = (n) => { for (let i = 0; i < n; i++) swing.update(ctx, 1 / 60); };
  swing.update(ctx, 0);
  frames(30);
  const { raycast } = grid;
  if (end === 'top-out') pos.set(0, 72, -20);
  if (end === 'landing') { ctx.keys.KeyS = true; ctx.grounded = true; vel.set(0, 0, 0); }
  if (end === 'snag') { // a wall with no way round it cuts the line
    const wall = new THREE.Box3(new THREE.Vector3(-900, 0, -20), new THREE.Vector3(900, 900, -19));
    grid.raycast = (o, d, m) => ({ distance: Math.min(1, m), point: o.clone(), normal: new THREE.Vector3(0, 0, 1), box: wall });
  }
  swing.update(ctx, 1 / 60);
  check(`${end} ends the swing`, bool(swing.active), 0, 0);
  grid.raycast = raycast;
  ctx.grounded = ctx.keys.KeyS = false;
  const reset = () => { pos.set(0, 40, 0); vel.set(0, 0, -20); };
  reset();
  frames(30);
  check('  holding on does not fire again', swing.attachCount, 1, 1);
  reset();
  ctx.keys.KeyE = false; frames(1);
  ctx.keys.KeyE = true; frames(1);
  check('  a new press does', swing.attachCount, 2, 2);
}

// Zip with the camera looking `pitch` down from `y`, over the street or a 10 m high roof.
function zipDown({ y = 40, pitch = 0.8, roof = false, fps = 60, v = [0, 0, 0] }) {
  const boxes = roof ? [new THREE.Box3(new THREE.Vector3(-20, 0, -80), new THREE.Vector3(20, 10, -12))] : [];
  const grid = createColliderGrid(boxes);
  const camera = new THREE.PerspectiveCamera();
  camera.rotation.x = -pitch;
  const pos = new THREE.Vector3(0, y, 0), vel = new THREE.Vector3(...v);
  camera.position.set(0.6, y + 1.55 + 4.5 * Math.sin(pitch), 4.5 * Math.cos(pitch));
  camera.updateMatrixWorld();
  const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => 'miles');
  const ctx = {
    pos, vel, grid, camera, keys: { KeyQ: true }, grounded: false, climbing: false, facing: Math.PI,
    moveBody(x, dy, z) {
      pos.x += x; pos.y += dy; pos.z += z;
      const floor = roof && pos.z < -12 ? 10 : 0;
      if (pos.y <= floor) { pos.y = floor; vel.y = 0; ctx.grounded = true; }
      return false;
    },
    meetWall: () => false,
  };
  swing.update(ctx, 0);
  if (!swing.active) return { attached: false };
  const target = swing.finalAnchor.clone();
  let t = 0;
  while (swing.active && t < 4) { swing.update(ctx, 1 / fps); t += 1 / fps; }
  const speed = Math.hypot(vel.x, vel.z), miss = pos.distanceTo(target);
  for (let i = 0; i < 10; i++) swing.update(ctx, 1 / fps);
  return { attached: true, t, miss, speed, again: swing.active, y: target.y };
}
for (const fps of [30, 60, 144]) {
  const z = zipDown({ fps });
  check(`zip down to the street, ${fps} fps: miss (m)`, z.miss, 0, 2);
  check(`  time (s)`, z.t, 0.8, 2.5);
  check(`  forward speed kept (m/s, capped realistically)`, z.speed, 15, SWING.ZIP_DOWN_MAX_SPEED + 1);
  check(`  held button does not zip again`, bool(z.again), 0, 0);
}
const zr = zipDown({ roof: true, pitch: 0.8 });
check('zip down to a roof: target height (m)', zr.y, 10, 10.1);
check('  miss (m)', zr.miss, 0, 2);
check('zip down while rising fast still lands: miss (m)', zipDown({ v: [0, 25, 15] }).miss, 0, 2);
check('resting camera does not zip down', bool(zipDown({ y: 15, pitch: 0.22 }).attached), 0, 0);

// Upward zip: stays under realistic ZIP_MAX_SPEED, takes web flight time before latching, and eases before vault.
{
  const roof = new THREE.Box3(new THREE.Vector3(-10, 0, -60), new THREE.Vector3(10, 45, -40));
  const grid = createColliderGrid([roof]);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, -500, 0);
  const pos = new THREE.Vector3(0, 5, 0), vel = new THREE.Vector3(0, 0, 0);
  const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => 'miles');
  let vaulted = false;
  const ctx = {
    pos, vel, grid, camera, keys: { KeyQ: true }, grounded: false, climbing: false, facing: Math.PI,
    moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
    meetWall: () => false,
    vaultOnto: () => { vaulted = true; return true; },
  };
  swing.update(ctx, 0);
  check('upward zip waits for web projectile flight before latch', bool(swing.latched), 0, 0);
  let maxSpd = 0, t = 0, sawPulling = false, sawReleased = false;
  let relStartT = -1, relStartVy = 0, relEndT = -1, relEndVy = 0;
  while (swing.active && t < 5) {
    swing.update(ctx, 1 / 60);
    t += 1 / 60;
    if (swing.latched && !swing.zipReleased) sawPulling = true;
    if (swing.zipReleased) {
      sawReleased = true;
      if (relStartT < 0) { relStartT = t; relStartVy = vel.y; }
      relEndT = t; relEndVy = vel.y;
    }
    maxSpd = Math.max(maxSpd, vel.length());
  }
  const ballisticAccelY = relEndT > relStartT + 0.2 ? (relEndVy - relStartVy) / (relEndT - relStartT) : 0;
  check('upward zip pulls while webs are attached, then releases webs to propel', bool(sawPulling && sawReleased), 1, 1);
  check('upward zip follows true ballistic gravity after web release (m/s^2)', ballisticAccelY, -GRAVITY - 4, -GRAVITY + 2);
  check('upward zip launch speed is under ballistic cap (m/s)', maxSpd, 20, SWING.ZIP_LAUNCH_CAP + 2);
  check('upward zip arrives and vaults roof', bool(vaulted), 1, 1);
}

// Side vertical corner wrap: swinging behind a tall tower wraps around its vertical edge, not the roof.
{
  const anchorTower = new THREE.Box3(new THREE.Vector3(-2, 0, -42), new THREE.Vector3(2, 65, -38));
  const blocker = new THREE.Box3(new THREE.Vector3(-20, 0, -25), new THREE.Vector3(-4, 120, -15));
  const grid = createColliderGrid([anchorTower, blocker]);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, -500, 0);
  const pos = new THREE.Vector3(0, 30, 0), vel = new THREE.Vector3(-18, 0, -10);
  const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => 'miles');
  const ctx = {
    pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
    moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
    meetWall: () => false,
  };
  swing.update(ctx, 0);
  let wrapY = -1;
  for (let i = 0; i < 120 && swing.active; i++) {
    swing.update(ctx, 1 / 60);
    if (swing.wrapped && wrapY < 0) wrapY = swing.anchor.y;
  }
  check('tall skyscraper wraps on vertical side edge (not roof y=120)', wrapY, 20, 70);
}

// Web-zipline 3-stage animation checks: web out -> lat row heave -> release web & propel
{
  function simZipPose(charId, anchorOffset, duration, { latchedAt = 0.10, startPos = [0, 20, 0] } = {}) {
    const root = new THREE.Group();
    root.position.set(...startPos);
    const rig = buildHero();
    root.add(rig.group);
    const anchor = new THREE.Vector3(startPos[0] + anchorOffset[0], startPos[1] + anchorOffset[1], startPos[2] + anchorOffset[2]);
    const u = new THREE.Vector3(0, 1.3, 0).add(root.position).sub(anchor).normalize();
    let fwdC = -u.z;
    if (u.y > 0) fwdC = Math.abs(fwdC);
    const tilt = THREE.MathUtils.clamp(Math.atan2(fwdC, -u.y), -1.2, 1.2) * 0.85;
    const dt = 1 / 60;
    const snaps = {};
    let minArm = Infinity, maxArm = -Infinity, maxFore = -Infinity, minKnee = Infinity;
    let propelMinArm = Infinity, propelMaxArm = -Infinity;
    for (let i = 0; i <= Math.round(duration * 60); i++) {
      const t = i * dt;
      const latched = t >= latchedAt;
      const latchAge = latched ? t - latchedAt : 0;
      const released = latched && latchAge >= SWING.ZIP_PULL_TIME;
      const relAge = released ? latchAge - SWING.ZIP_PULL_TIME : 0;
      animate(rig, dt, {
        swinging: true, zipping: true, flip: 0, tilt, hSpeed: 22, vy: anchorOffset[1] > 0 ? 14 : -14,
        grounded: false, climbing: false, sprint: false, time: t, tension: latched && !released ? 0.9 : 0,
        anchor, swingHand: 1, swingAge: t,
        zipLatched: latched, zipLatchAge: latchAge, zipReleased: released, zipReleaseAge: relAge,
        steer: 0, charId,
      });
      minArm = Math.min(minArm, rig.armL.pivot.rotation.x, rig.armR.pivot.rotation.x);
      maxArm = Math.max(maxArm, rig.armL.pivot.rotation.x, rig.armR.pivot.rotation.x);
      maxFore = Math.max(maxFore, rig.armL.fore.rotation.x, rig.armR.fore.rotation.x);
      minKnee = Math.min(minKnee, rig.legL.shin.rotation.x, rig.legR.shin.rotation.x);
      if (t >= 0.95 && t <= 1.65) {
        propelMinArm = Math.min(propelMinArm, rig.armL.pivot.rotation.x);
        propelMaxArm = Math.max(propelMaxArm, rig.armL.pivot.rotation.x);
      }
      if (Math.abs(t - 0.08) < dt * 0.6) {
        snaps.cast = {
          lArm: rig.armL.pivot.rotation.x, rArm: rig.armR.pivot.rotation.x,
          lFore: rig.armL.fore.rotation.x, lLeg: rig.legL.pivot.rotation.x, lKnee: rig.legL.shin.rotation.x,
          lean: rig.torso.rotation.x, handL: rig.contact.hands[0].shape, handR: rig.contact.hands[1].shape,
        };
      }
      if (Math.abs(t - 0.55) < dt * 0.6) {
        snaps.heave = {
          lArm: rig.armL.pivot.rotation.x, rArm: rig.armR.pivot.rotation.x,
          spreadZ: rig.armR.pivot.rotation.z - rig.armL.pivot.rotation.z,
          lFore: rig.armL.fore.rotation.x, rFore: rig.armR.fore.rotation.x,
          rLeg: rig.legR.pivot.rotation.x, lean: rig.torso.rotation.x,
          hipsPZ: rig.hips.position.z, handL: rig.contact.hands[0].shape, handR: rig.contact.hands[1].shape,
        };
      }
      if (Math.abs(t - 1.10) < dt * 0.6) {
        snaps.propel = {
          lArm: rig.armL.pivot.rotation.x, lFore: rig.armL.fore.rotation.x,
          lean: rig.torso.rotation.x, handL: rig.contact.hands[0].shape, handR: rig.contact.hands[1].shape,
        };
      }
    }
    return { snaps, minArm, maxArm, maxFore, minKnee, propelMinArm, propelMaxArm };
  }

  for (const charId of ['peter', 'miles', 'gwen', 'noir', 'incendio']) {
    const up = simZipPose(charId, [0, 30, 30], 1.65);
    const dn = simZipPose(charId, [0, -25, 30], 0.65);
    const wantPropelHand = charId === 'noir' ? 'loose' : 'blade';
    check(`${charId} zip stage 1 web-out hands are thwip`, bool(up.snaps.cast.handL === 'thwip' && up.snaps.cast.handR === 'thwip'), 1, 1);
    check(`${charId} zip stage 1 web-out reaches toward anchor (rad)`, up.snaps.cast.lArm, -3.05, -1.6);
    check(`${charId} zip stage 2 lat-row hands are grip`, bool(up.snaps.heave.handL === 'grip' && up.snaps.heave.handR === 'grip'), 1, 1);
    check(`${charId} zip stage 2 lat-row drives elbows back (rad)`, up.snaps.heave.lArm, 0.55, 1.05);
    check(`${charId} zip stage 2 lat-row bends elbows deeply (rad)`, up.snaps.heave.lFore, -2.05, -1.65);
    check(`${charId} zip stage 2 lat-row flares lats wide (rad)`, up.snaps.heave.spreadZ, 1.45, 2.35);
    check(`${charId} zip stage 2 lat-row arches chest open (rad)`, up.snaps.heave.lean, -0.75, -0.30);
    check(`${charId} zip stage 2 lat-row extends legs into drive (rad)`, up.snaps.heave.rLeg, 0.50, 1.05);
    check(`${charId} zip stage 2 down row pulls elbows farther back than up lat pull`, dn.snaps.heave.lArm - up.snaps.heave.lArm, 0.30, 0.65);
    check(`${charId} zip stage 3 release opens hands to ${wantPropelHand}`, bool(up.snaps.propel.handL === wantPropelHand && up.snaps.propel.handR === wantPropelHand), 1, 1);
    check(`${charId} zip stage 3 release sweeps arms back past hips (rad)`, up.snaps.propel.lArm, 0.70, 1.10);
    check(`${charId} zip stage 3 release extends elbows in follow-through (rad)`, up.snaps.propel.lFore, -0.50, -0.10);
    check(`${charId} zip stage 3 stays streamlined without re-pumping (rad spread)`, up.propelMaxArm - up.propelMinArm, 0, 0.15);
    check(`${charId} zip arms never wrap over back of head`, bool(up.minArm >= -3.15 && up.maxArm <= 1.45 && dn.maxArm <= 1.45), 1, 1);
    check(`${charId} zip elbows & knees anatomically safe`, bool(up.maxFore <= -0.05 && up.minKnee >= 0 && dn.maxFore <= -0.05 && dn.minKnee >= 0), 1, 1);
  }
}

// Normal LMB swing two-beat timing: ballistic flight + thwip hand before latch, then latchCount + grip on catch
{
  const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-1, 69, -31), new THREE.Vector3(1, 70, -29))]);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, -500, 0);
  const pos = new THREE.Vector3(0, 40, 0), vel = new THREE.Vector3(0, 0, -20);
  const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => 'peter');
  const ctx = {
    pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
    moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
    meetWall: () => false,
  };
  swing.update(ctx, 0);
  check('LMB swing starts attached but unlatched (latchCount=0)', bool(swing.active && swing.attachCount === 1 && !swing.latched && swing.latchCount === 0), 1, 1);
  check('LMB swing flight time scales within bounds (s)', swing.fireTime, SWING.SWING_MIN_FIRE_TIME, SWING.SWING_MAX_FIRE_TIME);
  const rig = buildHero();
  const root = new THREE.Group();
  root.position.copy(pos);
  root.add(rig.group);
  const dt = 1 / 60;
  let preLatchHand = null, postLatchHand = null;
  for (let i = 0; i < 30; i++) {
    swing.update(ctx, dt);
    root.position.copy(pos);
    animate(rig, dt, {
      swinging: true, zipping: false, flip: 0, tilt: 0, hSpeed: Math.hypot(vel.x, vel.z), vy: vel.y,
      grounded: false, climbing: false, sprint: false, time: i * dt, tension: swing.tension,
      anchor: swing.anchor, swingHand: swing.hand, swingAge: swing.age,
      swingLatched: swing.latched, swingLatchAge: swing.latchAge, catchImpact: swing.catchImpact,
      steer: 0, charId: 'peter',
    });
    const handIdx = swing.hand === 1 ? 1 : 0;
    if (!swing.latched) preLatchHand = rig.contact.hands[handIdx].shape;
    else if (!postLatchHand) postLatchHand = rig.contact.hands[handIdx].shape;
  }
  check('LMB swing increments latchCount once on impact', swing.latchCount, 1, 1);
  check('LMB swing holds thwip while flying and grips on latch', bool(preLatchHand === 'thwip' && postLatchHand === 'grip'), 1, 1);
}

// The body follows the arc: legs trail on the way down, hang long at the lowest point, whip through after it
for (const charId of ['peter', 'miles', 'gwen', 'noir', 'incendio']) {
  for (const keys of [{}, { KeyW: true }]) {
    const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-1, 74, -31), new THREE.Vector3(1, 75, -29))]);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, -500, 0);
    const pos = new THREE.Vector3(0, 40, 0), vel = new THREE.Vector3(0, -12, -16);
    const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => charId);
    const ctx = {
      pos, vel, grid, camera, keys: { KeyE: true, ...keys }, grounded: false, climbing: false, facing: Math.PI,
      moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
      meetWall: () => false,
    };
    const rig = buildHero(), root = new THREE.Group();
    rig.group.rotation.y = Math.PI;
    root.add(rig.group);
    const at = {};
    const dt = 1 / 60;
    let jump = 0, prev = null;
    swing.update(ctx, 0);
    for (let i = 0; i < 180 && !at.after; i++) {
      swing.update(ctx, dt);
      root.position.copy(pos);
      animate(rig, dt, {
        swinging: true, zipping: false, flip: 0, tilt: 0, hSpeed: Math.hypot(vel.x, vel.z), vx: vel.x, vy: vel.y, vz: vel.z,
        grounded: false, climbing: false, sprint: false, time: i * dt, tension: swing.tension,
        anchor: swing.anchor, swingHand: swing.hand, swingAge: swing.age,
        swingLatched: swing.latched, swingLatchAge: swing.latchAge, catchImpact: swing.catchImpact,
        pumping: swing.pumping, steer: 0, charId,
      });
      const legs = [rig.legL.pivot.rotation.x, rig.legR.pivot.rotation.x];
      const now = { legs: (legs[0] + legs[1]) / 2, split: Math.abs(legs[0] - legs[1]), knees: Math.max(rig.legL.shin.rotation.x, rig.legR.shin.rotation.x) };
      if (prev) jump = Math.max(jump, Math.abs(now.legs - prev.legs));
      prev = now;
      const climb = vel.y / vel.length();
      if (swing.latched && swing.latchAge > 0.25) {
        if (climb < -0.2) at.before = now;
        if (climb >= 0 && !at.bottom) at.bottom = now;
        if (climb >= 0.4) at.after = now;
      }
    }
    const tag = `${charId}${keys.KeyW ? ' pumping' : ''}`;
    if (at.before) check(`${tag} swing: legs trail on the way down (rad)`, at.before.legs, 0.15, 1);
    check(`${tag} swing: legs close together at the lowest point (rad)`, at.bottom.split, 0, keys.KeyW ? 0.7 : 0.5);
    check(`${tag} swing: knees long at the lowest point (rad)`, at.bottom.knees, 0, keys.KeyW ? 1.1 : 0.8);
    check(`${tag} swing: legs whip forward past it (rad)`, at.after.legs - at.bottom.legs, -2.0, -0.7);
    check(`${tag} swing: no popping (rad per frame)`, jump, 0, 0.16);
  }
}

// Climbing out of the bottom the hero coils into a wide crouch; letting go opens both arms into a soar,
// held over the top and gone once the fall is on. A release flip opens into the same pose.
for (const charId of ['peter', 'miles', 'gwen', 'noir', 'incendio', 'someone new']) {
  for (const hand of [0, 1]) {
    const rig = buildHero(), root = new THREE.Group(), dt = 1 / 60;
    root.add(rig.group);
    const step = (n, state) => {
      for (let i = 0; i < n; i++) {
        animate(rig, dt, {
          zipping: false, flip: 0, tilt: 0, hSpeed: 18, vx: 0, vz: 18, grounded: false, climbing: false, sprint: false,
          time: i * dt, steer: 0, charId, swingHand: hand, ...(typeof state === 'function' ? state(i) : state),
        });
      }
    };
    const arms = () => Math.min(-rig.armL.pivot.rotation.z, rig.armR.pivot.rotation.z);
    const knees = () => Math.min(-rig.legL.pivot.rotation.z, rig.legR.pivot.rotation.z);
    const onWeb = { swinging: true, vy: 14, anchor: new THREE.Vector3(0, 30, 12), tension: 0.4, swingAge: 2, swingLatched: true, swingLatchAge: 2 };
    step(60, onWeb);
    const free = hand === 1 ? -rig.armL.pivot.rotation.z : rig.armR.pivot.rotation.z;
    if (charId === 'gwen') {
      const [lead, trail] = hand === 1 ? [rig.legL, rig.legR] : [rig.legR, rig.legL];
      const label = `gwen hand ${hand} climb`;
      check(`${label}: narrow stance (rad)`, Math.max(Math.abs(lead.pivot.rotation.z), Math.abs(trail.pivot.rotation.z)), 0, 0.18);
      check(`${label}: raised thigh (rad)`, lead.pivot.rotation.x, -2.2, -1.4);
      check(`${label}: folded knee (rad)`, lead.shin.rotation.x, 1.55, 2.4);
      check(`${label}: long web-side leg (rad)`, trail.shin.rotation.x, 0, 0.35);
      check(`${label}: free arm high and wide (rad)`, free, 1.85, 2.5);
    } else {
      check(`${charId} hand ${hand} climb: knees apart (rad)`, knees(), 0.25, 1.2);
      check(`${charId} hand ${hand} climb: free arm cocked out (rad)`, free, 0.7, 1.7);
    }
    const coast = (from) => (i) => ({ swinging: false, vy: from - GRAVITY * i * dt });
    step(24, coast(8)); // still close to the top
    check(`${charId} hand ${hand} coast: both arms thrown wide (rad)`, arms(), 0.8, 2.3);
    check(`${charId} hand ${hand} coast: knees apart (rad)`, knees(), 0.35, 1.2);
    // then the follow-through: still chest down, no running legs, nothing snapping on the way
    let pop = 0, scissor = 0, kick = 0, upright = 9, last = null;
    for (let i = 24; i < 110; i++) {
      step(1, { ...coast(8)(i), time: i * dt });
      const now = [rig.armL.pivot, rig.armR.pivot, rig.legL.pivot, rig.legR.pivot].flatMap((p) => [p.rotation.x, p.rotation.z]);
      if (last) pop = Math.max(pop, ...now.map((x, j) => Math.abs(x - last[j])));
      last = now;
      const legs = [rig.legL, rig.legR].map((l) => l.pivot.rotation.x);
      scissor = Math.max(scissor, Math.abs(legs[0] - legs[1]));
      kick = Math.max(kick, rig.legL.shin.rotation.x + legs[0], rig.legR.shin.rotation.x + legs[1]);
      upright = Math.min(upright, rig.group.rotation.x + rig.torso.rotation.x);
    }
    check(`${charId} hand ${hand} fall: chest stays down (rad)`, upright, 0.75, 1.8);
    check(`${charId} hand ${hand} fall: no running legs (rad between thighs)`, scissor, 0, 0.6);
    check(`${charId} hand ${hand} fall: no heel kicked up (rad behind the body)`, kick, 0, 1.35);
    check(`${charId} hand ${hand} fall: no popping (rad per frame)`, pop, 0, 0.16);
    check(`${charId} hand ${hand} fall: knees still apart (rad)`, knees(), 0.2, 1.2);
    step(60, onWeb);
    const { swingTricks } = getJumpProfile(charId);
    step(40, (i) => ({ swinging: false, vy: 14 - GRAVITY * i * dt, jump: { id: swingTricks[0], u: Math.min(1, i / 39), seq: 1 } }));
    check(`${charId} hand ${hand} release flip opens into the soar`, rig._soar, 0.9, 1);
  }
}
// However he leaves a web, the drop is the same one; only touching something ends it.
{
  const line = { swinging: true, anchor: new THREE.Vector3(0, 30, 12), tension: 0.4, swingAge: 1, swingHand: 0 };
  const ways = {
    'a line dropped before it caught': [[4, { ...line, swingLatched: false, vy: 2 }]],
    'a zip let go': [[20, { ...line, zipping: true, swingLatched: true, swingLatchAge: 0.3, vy: 5 }]],
    'a double jump after a swing': [[30, { ...line, swingLatched: true, swingLatchAge: 1, vy: 8 }], [30, { vy: 4, jump: { id: 'peter_web_zip', u: 0.5, seq: 1 } }]],
    'a launch off a ledge after a zip': [[20, { ...line, zipping: true, swingLatched: true, swingLatchAge: 0.3, vy: 5 }], [15, { vy: 3, move: 3, moveU: 0.5 }], [30, { vy: 9, jump: { id: 'peter_twist_flip', u: 0.5, seq: 2 } }]],
    'a landing': [[30, { ...line, swingLatched: true, swingLatchAge: 1, vy: 8 }], [20, { vy: 0, grounded: true }]],
  };
  for (const [name, steps] of Object.entries(ways)) {
    const rig = buildHero(), root = new THREE.Group();
    root.add(rig.group);
    let t = 0;
    for (const [n, state] of [...steps, [45, { vy: -12 }]]) {
      for (let i = 0; i < n; i++) {
        animate(rig, 1 / 60, { swinging: false, zipping: false, flip: 0, tilt: 0, hSpeed: 18, vx: 0, vz: 18, grounded: false, climbing: false, sprint: false, time: t += 1 / 60, steer: 0, charId: 'peter', ...state });
      }
    }
    const on = name === 'a landing' ? 0 : 1;
    check(`follow-through after ${name}`, rig._soar, on - 0.05, on + 0.05);
  }
}
for (const [time, flips] of [[1.45, 0], [2, 1]]) {
  const r = run({ v: [0, -12, -22], time, release: true });
  console.log(`     release after ${time} s: quality ${r.quality.toFixed(2)}, ${r.speed.toFixed(1)} m/s, flips ${r.flips}`);
  check('flip only on a perfect release', bool(r.flips > 0), bool(r.quality >= SWING.PERFECT && r.speed > SWING.FLIP_SPEED), bool(r.quality >= SWING.PERFECT && r.speed > SWING.FLIP_SPEED));
}

// Ragdoll: limbs answer to what the body is put through, then settle. One hero on a still 30 m line,
// `kick` is the sideways (+x, the model's left) acceleration for 0.25 s from t = 1.
function doll({ charId = 'miles', kick = 0, up = 0, fps = 60, hold = 1 }) {
  const rig = buildHero(), root = new THREE.Group(), anchor = new THREE.Vector3(0, 31.3, 0);
  root.add(rig.group);
  const vel = new THREE.Vector3(), seen = new THREE.Vector3(), out = { side: 0, knee: 0, jump: 0 };
  let last = 0;
  for (let i = 0; i < 4 * fps; i++) {
    const t = i / fps;
    if (t >= 1 && t < 1.25) { vel.x += kick / fps; vel.y += up / fps; }
    if (i % hold === 0) seen.copy(vel); // a remote hero's velocity only changes when a packet lands
    animate(rig, 1 / fps, {
      swinging: true, zipping: false, flip: 0, tilt: 0, hSpeed: Math.abs(seen.x), vx: seen.x, vy: seen.y, vz: seen.z,
      grounded: false, climbing: false, sprint: false, time: 0, tension: 0.4, anchor, swingHand: 1,
      swingAge: 5 + t, swingLatched: true, swingLatchAge: 5 + t, catchImpact: 0, steer: 0, charId,
    });
    const z = rig.legL.pivot.rotation.z;
    if (t < 1) out.rest = z;
    else out.side = Math.abs(z - out.rest) > Math.abs(out.side) ? z - out.rest : out.side;
    out.jump = Math.max(out.jump, Math.abs(z - last)); last = z;
    out.end = z;
    out.safe = (out.safe ?? true) && rig.legL.shin.rotation.x >= 0 && rig.legR.shin.rotation.x >= 0 && rig.armL.fore.rotation.x <= 0;
  }
  return out;
}
{
  const m = doll({ kick: 40 }), n = doll({ charId: 'noir', kick: 40 });
  check('ragdoll: shoved to the left, legs are left behind (rad)', m.side, -0.9, -0.12);
  check('ragdoll: shoved the other way, so do they (rad)', doll({ kick: -40 }).side, 0.12, 0.9);
  check('ragdoll: noir holds himself firmer than miles (share)', n.side / m.side, 0.3, 0.9);
  check('ragdoll: 30 vs 144 fps (rad)', Math.abs(doll({ kick: 40, fps: 30 }).side - doll({ kick: 40, fps: 144 }).side), 0, 0.08);
  check('ragdoll: remote hero, velocity in steps (rad per frame)', doll({ kick: 40, hold: 3 }).jump, 0, 0.12);
  const y = doll({ kick: 150, up: 200 });
  check('ragdoll: a violent yank never bends a joint backwards', bool(y.safe), 1, 1);
  check('ragdoll: and never throws a leg over the body (rad)', Math.abs(y.side), 0, 1.4);
}

// Low swing hitting the street: holding on runs it out at speed, S lands and drops the line. Running
// forward while shedding overspeed keeps the legs striding instead of freezing in a brake skid.
{
  const lowSwing = (keys) => {
    const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(15, 0, -80), new THREE.Vector3(35, 45, -10))]);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, -500, 0);
    const pos = new THREE.Vector3(0, 1, 0), vel = new THREE.Vector3(0, -25, -40);
    const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => 'peter');
    const ctx = {
      pos, vel, grid, camera, keys: { KeyE: true, ...keys }, grounded: false, climbing: false, facing: Math.PI,
      moveBody(x, dy, z) {
        pos.x += x; pos.y += dy; pos.z += z;
        if (pos.y <= 0) { pos.y = 0; if (vel.y < 0) vel.y = 0; ctx.grounded = true; }
        return false;
      },
      meetWall: () => false,
    };
    swing.update(ctx, 0);
    let runFrames = 0, slowest = Infinity;
    for (let i = 0; i < 30 && swing.active; i++) {
      swing.update(ctx, 1 / 60);
      if (swing.running) { runFrames++; slowest = Math.min(slowest, Math.hypot(vel.x, vel.z)); }
    }
    return { runFrames, slowest, active: swing.active };
  };
  const held = lowSwing({ KeyW: true });
  check('low swing runs on after touchdown (frames)', held.runFrames, 10, 30);
  check('  without losing its speed (m/s)', held.slowest, 30, 60);
  check('  on the same line', bool(held.active), 1, 1);
  const landed = lowSwing({ KeyS: true });
  check('low swing with S held lands instead (frames)', landed.runFrames, 0, 0);
  check('  and drops the line', bool(landed.active), 0, 0);

  const rig = buildHero(), root = new THREE.Group();
  root.add(rig.group);
  let v = 38, minLeg = Infinity, maxLeg = -Infinity;
  for (let i = 0; i < 60; i++) {
    v = Math.max(12, v - (9 + 0.35 * v) / 60);
    animate(rig, 1 / 60, {
      swinging: false, zipping: false, flip: 0, tilt: 0, hSpeed: v, vx: 0, vy: 0, vz: -v,
      grounded: true, climbing: false, sprint: true, braking: false, time: i / 60, steer: 0, charId: 'peter',
    });
    if (i >= 10) {
      minLeg = Math.min(minLeg, rig.legL.pivot.rotation.x);
      maxLeg = Math.max(maxLeg, rig.legL.pivot.rotation.x);
    }
  }
  check('overspeed street run-out keeps legs striding (rad swing)', maxLeg - minLeg, 1.0, 2.5);
  check('overspeed street run-out does not lock brake skid', rig._mo.brake, 0, 0.01);

  // Actual stop braking (braking: true) still engages the brake pose.
  v = 12;
  for (let i = 0; i < 15; i++) {
    v = Math.max(1.5, v - 38 / 60);
    animate(rig, 1 / 60, {
      swinging: false, zipping: false, flip: 0, tilt: 0, hSpeed: v, vx: 0, vy: 0, vz: -v,
      grounded: true, climbing: false, sprint: false, braking: true, time: 1 + i / 60, steer: 0, charId: 'peter',
    });
  }
  check('true braking stop still engages heel-dig brake', rig._mo.brake, 0.7, 1.0);
}

// Web wall-clipping regression tests: in-flight corner pass, anchorBox self-corner wrap,
// overhanging roof parapet, slack roof sag, and combat web-pull line-of-sight.
{
  const { WEB_SEGMENTS } = await import('../src/player/webVisuals.js');
  const { createCombat } = await import('../src/player/combat.js');
  const { createAttackVfx } = await import('../src/player/attackVfx.js');

  function maxPathPenetration(mesh, grid) {
    const posAttr = mesh.geometry.attributes.position.array;
    const ringVerts = 7;
    const pts = [];
    for (let i = 0; i <= WEB_SEGMENTS; i++) {
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < 6; k++) {
        const o = (i * ringVerts + k) * 3;
        cx += posAttr[o]; cy += posAttr[o + 1]; cz += posAttr[o + 2];
      }
      pts.push(new THREE.Vector3(cx / 6, cy / 6, cz / 6));
    }
    const probe = new THREE.Box3();
    const hits = [];
    const mid = new THREE.Vector3();
    let maxD = 0;
    for (let i = 0; i < WEB_SEGMENTS; i++) {
      const a = pts[i], b = pts[i + 1];
      const steps = Math.max(2, Math.ceil(a.distanceTo(b) / 0.15));
      for (let s = 1; s < steps; s++) {
        mid.lerpVectors(a, b, s / steps);
        probe.min.set(mid.x - 0.01, mid.y - 0.01, mid.z - 0.01);
        probe.max.set(mid.x + 0.01, mid.y + 0.01, mid.z + 0.01);
        grid.queryAABB(probe, hits);
        for (const box of hits) {
          if (mid.x > box.min.x && mid.x < box.max.x && mid.y > box.min.y && mid.y < box.max.y && mid.z > box.min.z && mid.z < box.max.z) {
            const d = Math.min(
              mid.x - box.min.x, box.max.x - mid.x,
              mid.y - box.min.y, box.max.y - mid.y,
              mid.z - box.min.z, box.max.z - mid.z,
            );
            if (d > maxD) maxD = d;
          }
        }
      }
    }
    return maxD;
  }

  function findMainStrand(scene) {
    let found = null;
    scene.traverse((o) => {
      if (!found && o.isMesh && o.geometry?.attributes?.position?.count === (WEB_SEGMENTS + 1) * 7) found = o;
    });
    return found;
  }

  // 1) Fast corner pass during web projectile flight (!latched) and latch frame: never clips skyscraper.
  {
    const blocker = new THREE.Box3(new THREE.Vector3(-40, 0, -25), new THREE.Vector3(-1, 90, -10));
    const target = new THREE.Box3(new THREE.Vector3(-5, 0, -65), new THREE.Vector3(10, 60, -50));
    const grid = createColliderGrid([blocker, target]);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 26, 2);
    camera.lookAt(2, 55, -50);
    camera.updateMatrixWorld(true);
    const handL = new THREE.Object3D(), handR = new THREE.Object3D();
    scene.add(handL, handR);
    const swing = createSwing(scene, { addEventListener() {} }, camera, [handL, handR], grid, null, () => 'peter');
    const strand = findMainStrand(scene);
    const pos = new THREE.Vector3(0.5, 25, -8), vel = new THREE.Vector3(-28, 0, -2);
    const ctx = {
      pos, vel, grid, camera, keys: { KeyQ: true }, grounded: false, climbing: false, facing: Math.PI,
      moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
      meetWall: () => false, vaultOnto: () => true,
    };
    let worstClip = 0;
    for (let f = 0; f < 45; f++) {
      swing.update(ctx, 1 / 60);
      handL.position.set(pos.x - 0.4, pos.y + 1.5, pos.z);
      handR.position.set(pos.x + 0.4, pos.y + 1.5, pos.z);
      handL.updateMatrixWorld(true); handR.updateMatrixWorld(true);
      swing.render(1 / 60);
      if (swing.active && strand.visible) worstClip = Math.max(worstClip, maxPathPenetration(strand, grid));
    }
    check('web-clip: fast corner pass during flight never clips wall (m)', worstClip, 0, 0.05);
  }

  // 2) Swinging around the corner of anchorBox itself: wraps/releases immediately, never slices through it.
  {
    const building = new THREE.Box3(new THREE.Vector3(0, 0, -40), new THREE.Vector3(36, 90, -4));
    const grid = createColliderGrid([building]);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(8, 36, 4);
    camera.lookAt(12, 55, -4);
    camera.updateMatrixWorld(true);
    const handL = new THREE.Object3D(), handR = new THREE.Object3D();
    scene.add(handL, handR);
    const swing = createSwing(scene, { addEventListener() {} }, camera, [handL, handR], grid, null, () => 'peter');
    const strand = findMainStrand(scene);
    const pos = new THREE.Vector3(3, 35, 3), vel = new THREE.Vector3(-26, 0, -12);
    const ctx = {
      pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
      moveBody(x, dy, z) {
        pos.x += x; pos.y += dy; pos.z += z;
        // Keep the test hero outside the building (just like player.js)
        if (pos.x > -0.4 && pos.x < 36.4 && pos.z > -40.4 && pos.z < -3.6) {
          if (pos.x < 1) { pos.x = -0.4; if (vel.x > 0) vel.x = 0; }
          else { pos.z = -3.6; if (vel.z < 0) vel.z = 0; }
          return true;
        }
        return false;
      },
      meetWall: () => false,
    };
    let worstClip = 0, sawWrap = false;
    for (let f = 0; f < 90; f++) {
      swing.update(ctx, 1 / 60);
      if (swing.wrapped) sawWrap = true;
      handL.position.set(pos.x - 0.45, pos.y + 1.5, pos.z);
      handR.position.set(pos.x + 0.45, pos.y + 1.5, pos.z);
      handL.updateMatrixWorld(true); handR.updateMatrixWorld(true);
      swing.render(1 / 60);
      if (swing.active && strand.visible) worstClip = Math.max(worstClip, maxPathPenetration(strand, grid));
    }
    check('web-clip: swinging around anchorBox corner wraps cleanly', bool(sawWrap), 1, 1);
    check('web-clip: swinging around anchorBox corner never clips wall (m)', worstClip, 0, 0.05);
  }

  // 3) Overhanging roof parapet auto-anchor: seats on outer lip, never clips parapet or roof slab.
  {
    const shaft = new THREE.Box3(new THREE.Vector3(-18, 0, -50), new THREE.Vector3(18, 40, -14));
    const parapetFront = new THREE.Box3(new THREE.Vector3(-18.2, 40, -14.2), new THREE.Vector3(18.2, 41.25, -13.8));
    const grid = createColliderGrid([shaft, parapetFront]);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, -500, 0);
    const handL = new THREE.Object3D(), handR = new THREE.Object3D();
    scene.add(handL, handR);
    const swing = createSwing(scene, { addEventListener() {} }, camera, [handL, handR], grid, null, () => 'peter');
    const strand = findMainStrand(scene);
    const pos = new THREE.Vector3(0, 20, 12), vel = new THREE.Vector3(0, 0, -18);
    const ctx = {
      pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
      moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
      meetWall: () => false,
    };
    let worstClip = 0;
    for (let f = 0; f < 40; f++) {
      swing.update(ctx, 1 / 60);
      handL.position.set(pos.x - 0.4, pos.y + 1.5, pos.z);
      handR.position.set(pos.x + 0.4, pos.y + 1.5, pos.z);
      handL.updateMatrixWorld(true); handR.updateMatrixWorld(true);
      swing.render(1 / 60);
      if (swing.active && strand.visible) worstClip = Math.max(worstClip, maxPathPenetration(strand, grid));
    }
    check('web-clip: overhanging roof parapet auto-anchor never clips parapet (m)', worstClip, 0, 0.05);
  }

  // Close under a cornice, the rope bends over the roof edge above the hero, not at the far corner of the roof.
  {
    const box = (...v) => new THREE.Box3(new THREE.Vector3(...v.slice(0, 3)), new THREE.Vector3(...v.slice(3)));
    const grid = createColliderGrid([
      box(-18, 0, -36, 18, 48, 0), box(-18.2, 47.6, -0.2, 18.2, 48, 0.2), // roof and its overhanging cornice
      box(-40, 69, -60, 10, 70, -44), // the anchor, across the roof
    ]);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, -500, 0);
    const pos = new THREE.Vector3(4, 58, 0.45), vel = new THREE.Vector3(0, 0, -18);
    const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, null, () => 'miles');
    const ctx = {
      pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
      moveBody: () => false, meetWall: () => false,
    };
    swing.update(ctx, 0);
    pos.y = 46.12; // the line now rises into the underside of the cornice
    swing.update(ctx, 1 / 60);
    check('web bends over the cornice', bool(swing.wrapped), 1, 1);
    check('  beside the hero, not at a roof corner (m)', Math.abs(swing.anchor.x - pos.x), 0, 2);
  }

  // A caught web stays close to a straight line, even while the hero is still moving in and it carries no weight.
  {
    const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-1, 69, -41), new THREE.Vector3(1, 70, -39))]);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, -500, 0);
    const handObj = new THREE.Object3D();
    scene.add(handObj);
    const swing = createSwing(scene, { addEventListener() {} }, camera, handObj, grid, null, () => 'peter');
    const strand = findMainStrand(scene);
    const pos = new THREE.Vector3(0, 40, 0), vel = new THREE.Vector3(0, 6, -24);
    const ctx = {
      pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
      moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
      meetWall: () => false,
    };
    const at = (i) => {
      const a = strand.geometry.attributes.position.array, p = new THREE.Vector3();
      for (let k = 0; k < 6; k++) p.add(new THREE.Vector3().fromArray(a, (i * 7 + k) * 3));
      return p.divideScalar(6);
    };
    let bow = 0, frames = 0;
    for (let f = 0; f < 60; f++) {
      swing.update(ctx, 1 / 60);
      handObj.position.set(pos.x, pos.y + 1.6, pos.z);
      handObj.updateMatrixWorld(true);
      swing.render(1 / 60);
      if (!swing.active || swing.wrapped || swing.latchAge < 0.3) continue;
      frames++;
      const line = new THREE.Line3(at(0), at(WEB_SEGMENTS)), near = new THREE.Vector3();
      for (let i = 1; i < WEB_SEGMENTS; i++) {
        const p = at(i);
        bow = Math.max(bow, p.distanceTo(line.closestPointToPoint(p, true, near)));
      }
    }
    check('caught web: frames seen', frames, 15, 60);
    check('  bows at most (m)', bow, 0, 0.15);
  }

  // Skimming the street throws up spray; none of it may be left hanging in the air, and it is round, not square points.
  {
    const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-1, 29, -31), new THREE.Vector3(1, 30, -29))]);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, -500, 0);
    const handObj = new THREE.Object3D();
    scene.add(handObj);
    const swing = createSwing(scene, { addEventListener() {} }, camera, handObj, grid, null, () => 'peter');
    check('no bare square points', scene.children.filter((o) => o.isPoints && o.material.isPointsMaterial && !o.material.map).length, 0, 0);
    const dust = scene.getObjectByName('streetSpray').geometry.attributes.position.array;
    const aloft = () => { let n = 0; for (let i = 1; i < dust.length; i += 3) if (dust[i] > -500) n++; return n; };
    const pos = new THREE.Vector3(0, 2, 0), vel = new THREE.Vector3(0, 0, -24);
    const ctx = {
      pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
      moveBody(x, dy, z) { pos.x += x; pos.y = Math.max(1, pos.y + dy); pos.z += z; return false; },
      meetWall: () => false,
    };
    let most = 0;
    for (let f = 0; f < 60; f++) { swing.update(ctx, 1 / 60); swing.render(1 / 60); most = Math.max(most, aloft()); }
    ctx.keys.KeyE = false;
    swing.update(ctx, 1 / 60);
    for (let f = 0; f < 60; f++) swing.render(1 / 60);
    check('street skim throws up spray', most, 3, 1000);
    check('  and none of it stays in the air', aloft(), 0, 0);
  }

  // 4) Combat Web Pull (R) behind a wall: clamps to wall surface instead of pulling through the wall.
  {
    const wall = new THREE.Box3(new THREE.Vector3(-20, 0, -12), new THREE.Vector3(20, 30, -8));
    const grid = createColliderGrid([wall]);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 2.5, 4);
    camera.lookAt(0, 2.5, -20);
    camera.updateMatrixWorld(true);
    const vfx = createAttackVfx(scene, grid);
    let pulledTarget = false;
    const combat = createCombat({
      scene, camera, grid, audio: null, vfx, getCharacter: () => 'peter',
    });
    combat.setTargetProvider(
      () => [{ id: 'rival', kind: 'player', pos: new THREE.Vector3(0, 0, -22), radius: 0.65, height: 1.85 }],
      () => { pulledTarget = true; },
    );
    const pos = new THREE.Vector3(0, 0, 0), vel = new THREE.Vector3();
    const ctx = {
      pos, vel, keys: { KeyR: true }, grounded: true, yaw: 0,
      moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
    };
    for (let f = 0; f < 40; f++) {
      if (f > 1) ctx.keys.KeyR = false;
      combat.update(ctx, 1 / 60);
    }
    const atkTarget = combat.getAttackState()?.target;
    check('web-clip: combat web pull cannot lock onto a player through wall', bool(pulledTarget), 0, 0);
    check('web-clip: combat web pull target clamps to front face of wall (z >= -8.1)', atkTarget ? atkTarget.z : -8, -8.1, 0);
  }
}

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
