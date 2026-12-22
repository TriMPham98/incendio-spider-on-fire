// Headless check of vaulting along a line of cars: from roof to roof without a touch of the street, every car
// in turn, never the same trick twice running, and a bigger launch at the end. Runs the real player on plain boxes for cars.
// Usage: npm run check:carcombo   (add --trace to print every third frame)
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { MOVE } = await import('../src/player/hero.js');
const { VAULTS, VAULT_IDS, vaultCode, vaultId, LANDED, pickVault, sampleVault } = await import('../src/player/vaultTricks.js');

const trace = process.argv.includes('--trace');
const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
let failed = 0;
function check(name, value, min, max) {
  const ok = value >= min && value <= max;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${Number(value).toFixed(2)} (want ${min} to ${max})`);
}

// Cars nose to tail to the north (-Z), `speed` m/s that way.
function line({ gap = 4, count = 9, speed = 0, shift = () => 0, height = () => 1.5 }) {
  const cars = [];
  let z = -8;
  for (let i = 0; i < count; i++) {
    const h = height(i), x = shift(i), roof = new THREE.Box3(new THREE.Vector3(x - 0.95, 0, z - 4.4), new THREE.Vector3(x + 0.95, h, z));
    const car = { roof, axis: 'z', dir: -1, speed, vx: 0, vz: -speed, dx: 0, dz: 0, x, z: z - 2.2, hidden: false, yaw: Math.PI, kind: 'sedan', size: [1, h / 1.5, 1], moving: true };
    roof.vehicle = car;
    cars.push(car);
    z -= 4.4 + gap;
  }
  return cars;
}

function run({ fps = 60, time = 7, launchAt = 0, ...opts }) {
  for (const t in listeners) listeners[t].length = 0;
  const cars = line(opts);
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(65, 16 / 9, 0.2, 1200), dom, { colliders: [], trafficCars: cars });
  const pos = player.object.position, vel = player.velocity, dt = 1 / fps;
  pos.set(0, 0, 0); vel.set(0, 0, 0);
  for (let i = 0; i < 0.3 * fps; i++) player.update(dt);
  key('keydown', 'ShiftLeft'); key('keydown', 'KeyW');
  const out = { tricks: [], slowest: Infinity, streetBetween: 0, inside: 0, jolt: 0, launch: 0, hang: 0, };
  const last = cars.at(-1).roof;
  let was = null, lastVy = 0, lastT = -1, since = 0;
  for (let i = 0; i < time * fps; i++) {
    for (const c of cars) { c.dz = c.vz * dt; c.z += c.dz; c.roof.min.z += c.dz; c.roof.max.z += c.dz; }
    player.update(dt);
    const s = player.getNetworkState(), on = s.mv === MOVE.VAULT;
    if (trace && i % 3 === 0) console.log(i, pos.toArray().map((n) => n.toFixed(2)).join(' '), 'v', vel.toArray().map((n) => n.toFixed(1)).join(' '), on ? vaultId(s.vk) : s.mv ?? '-', s.mu ?? '', player.grounded ? 'G' : '');
    if (on) {
      if (vaultId(s.vk) !== was || s.mu < lastT - 0.3) {
        out.tricks.push(vaultId(s.vk));
        if (out.tricks.length > 2) out.hang = Math.max(out.hang, (i - since) / fps);
        since = i;
      }
      else if (out.tricks.length > 1 && s.mu > 0.03 && s.mu < 0.55) out.jolt = Math.max(out.jolt, Math.abs(vel.y - lastVy));
      was = vaultId(s.vk); lastT = s.mu; lastVy = vel.y;
    } else { was = null; lastT = -1; }
    if (out.tricks.length && pos.z > last.max.z) {
      out.slowest = Math.min(out.slowest, Math.hypot(vel.x, vel.z));
      if (player.grounded && pos.y < 0.1) out.streetBetween++;
    }
    for (const c of cars) {
      const b = c.roof;
      if (pos.y < b.max.y - 0.06 && pos.x > b.min.x - 0.3 && pos.x < b.max.x + 0.3 && pos.z > b.min.z - 0.3 && pos.z < b.max.z + 0.3) out.inside++;
    }
    if (launchAt && out.tricks.length === launchAt && s.mu > 0.15 && !out.launch) {
      key('keydown', 'Space'); player.update(dt); key('keyup', 'Space');
      out.launch = vel.y;
    }
  }
  key('keyup', 'ShiftLeft'); key('keyup', 'KeyW');
  out.z = pos.z - last.min.z;
  return out;
}

for (const fps of [30, 60, 120]) {
  const r = run({ fps });
  check(`nine cars in a queue at ${fps} fps: tricks, one for each car`, r.tricks.length, 9, 9);
  check('  different ones', new Set(r.tricks).size, 4, 8);
  check('  never the same twice running', r.tricks.filter((t, i) => t === r.tricks[i - 1]).length, 0, 0);
  check('  longest in the air (s)', r.hang, 0.4, 1.25);
  check('  frames on the street in between', r.streetBetween, 0, 0);
  check('  keeps moving over the hands (m/s)', r.slowest, 9, 20);
  check('  frames inside a car', r.inside, 0, 0);
  check('  clears the last one (m past it)', r.z, -200, -1);
}
check('in the air at 120 fps: change of climb in a frame (m/s)', run({ fps: 120 }).jolt, 0, 0.4);
for (const gap of [2.5, 6, 9]) check(`gaps of ${gap} m: tricks`, run({ gap, time: 9 }).tricks.length, 9, 9);
check('cars driving off at 5 m/s: tricks', run({ speed: 5, gap: 3 , time: 9 }).tricks.length, 4, 9);
check('cars a little out of line: tricks', run({ shift: (i) => (i % 2 ? 0.8 : -0.4) }).tricks.length, 5, 9);
check('different heights: tricks', run({ height: (i) => [1.5, 1.3, 1.8][i % 3] }).tricks.length, 5, 9);
for (const side of [-1.2, -0.8, 0.8, 1.2]) check(`running ${side} m off the middle of the lane: tricks`, run({ shift: () => side }).tricks.length, 5, 9);
const far = run({ gap: 60, count: 2, time: 8 });
check('a car a long way on starts again: same trick', new Set(far.tricks).size, 1, 1);
const early = run({ launchAt: 1 }), late = run({ launchAt: 5 });
check('Space after one car (m/s up)', early.launch, 10, 12.5);
check('  after five: higher', late.launch - early.launch, 1.5, 4);

// What a body can do: the turn goes one way, no faster than a tucked gymnast in the shortest flight it is used for,
// and it starts and ends on the same pose, so that one push runs into the next.
const start = {}, end = {};
for (const id of VAULT_IDS) {
  const t = VAULTS[id], a = {}, b = {}, whole = (v) => Math.abs(Math.sin(v / 2));
  if (t.flips || t.twist) {
    let fastest = 0, back = 0;
    for (let u = 0; u < LANDED - 0.005; u += 0.005) {
      sampleVault(vaultCode(id), u, a); sampleVault(vaultCode(id), u + 0.005, b);
      const turn = (b.flipPitch - a.flipPitch) * (Math.sign(t.flips) || 1);
      if (t.flips) fastest = Math.max(fastest, turn * LANDED / 0.005 / t.from / (Math.PI * 2));
      if (t.flips && turn < 0) back++;
    }
    check(`${id}: turns a second at most`, fastest, 0, 3);
    check('  frames turning the wrong way', back, 0, 0);
  }
  // one trick straight into another off the other leg: no jump in any joint, and no stop either
  sampleVault(vaultCode(id, true), 0, start); sampleVault(vaultCode(id), 1, end);
  const early = {}, late = {};
  sampleVault(vaultCode(id), 0.97, early); sampleVault(vaultCode('stride', true), 0.03, late);
  check(`${id}: thigh keeps moving through the push (rad)`, Math.abs(end.lLeg - early.lLeg) + Math.abs(late.lLeg - start.lLeg), 0.08, 1);
  if (id === 'speed' || id === 'slide') continue;
  check(`${id}: runs into the next`, whole(end.flipPitch - start.flipPitch) + whole(end.hipsY) + Math.abs(end.rLeg - start.rLeg) + Math.abs(end.lArm - start.lArm), 0, 1e-6);
}
for (const who of ['peter', 'miles', 'gwen', 'noir', 'prowler', 'incendio']) {
  let early = 0, wild = 0, slow = 0;
  for (let t = 0.2; t <= 1.1; t += 0.05) for (let n = 0; n < 12; n++) {
    if (n < 2 && VAULTS[pickVault(who, n, t, 16)].flips) early++;
    if (n < 5 && pickVault(who, n, t, 16) === 'cork') wild++;
    if (VAULTS[pickVault(who, n, t, 10)].flips) slow++;
  }
  check(`${who}: flips on the first two cars, early corkscrews, flips without a run-up`, early + wild + slow, 0, 0);
}
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
