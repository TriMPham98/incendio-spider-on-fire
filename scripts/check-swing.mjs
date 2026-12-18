// Headless regression check for swing feel: runs the real swing.js with no body collisions.
// Usage: npm run check:swing
globalThis.window = { addEventListener() {} };
globalThis.document = { addEventListener() {}, pointerLockElement: null };
const THREE = await import('three');
const { createSwing, SWING } = await import('../src/player/swing.js');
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
  }
  return out;
}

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
check('longest rope (m, starts at 42.4)', free.maxRope, 41, 44);
const a = run({ fps: 30 }), b = run({ fps: 144 });
check('30 vs 144 fps drift (m)', Math.hypot(a.y - b.y, a.z - b.z), 0, 0.6);
const w = run({ keys: { KeyW: true } });
check('W pump adds speed, under the cap', w.maxSpeed, free.maxSpeed + 5, SWING.SPEED_CAP);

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
const bool = (b) => (b ? 1 : 0);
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
  let maxSpd = 0, t = 0;
  while (swing.active && t < 5) {
    swing.update(ctx, 1 / 60);
    t += 1 / 60;
    maxSpd = Math.max(maxSpd, vel.length());
  }
  check('upward zip peak speed is realistic (m/s)', maxSpd, 20, SWING.ZIP_MAX_SPEED + 3);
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

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
