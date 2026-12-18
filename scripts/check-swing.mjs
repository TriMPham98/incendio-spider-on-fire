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

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
