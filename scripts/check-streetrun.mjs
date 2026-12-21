// Headless check for running out a web line that is too long for the street: hold the line, touch down,
// keep the speed, clear what is in the way and kick off into the next arc. Runs the real player.
// Usage: npm run check:streetrun   (add --trace to print every tenth frame)
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { MOVE } = await import('../src/player/hero.js');

const trace = process.argv.includes('--trace');
const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
let failed = 0;
function check(name, value, min, max) {
  const ok = value >= min && value <= max;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value.toFixed(2)} (want ${min} to ${max})`);
}

// Heads north (-Z) down an open street, low and falling, with a tower ahead on the right.
function run({ fps = 60, y = 12, v = [0, -18, -14], extra = [], cars = [], tower = box(9, 0, -69, 30, 30, -55), keys = [], time = 5, at = null }) {
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(65, 16 / 9, 0.2, 1200), dom, { colliders: [tower, ...extra], trafficCars: cars });
  const pos = player.object.position, vel = player.velocity, { swing } = player;
  pos.set(0, y, 0); vel.set(...v);
  key('keydown', 'KeyE');
  for (const k of keys) key('keydown', k);
  const out = { downs: 0, runFrames: 0, minSpeed: Infinity, liftY: 0, held: 0, contact: 0, wallRun: 0, longestStop: 0, after: 0, strides: 0, x: 0, z: 0, minY: Infinity };
  let was = false, phase = null, stop = 0, touchedAt = -1;
  for (let i = 0; i < time * fps; i++) {
    const t = i / fps;
    player.update(1 / fps);
    const s = player.getNetworkState(), h = Math.hypot(vel.x, vel.z);
    if (swing.running) {
      if (!was) { out.downs++; if (touchedAt < 0) touchedAt = t; }
      out.runFrames++;
    }
    was = swing.running;
    if (swing.active) out.held = t;
    if (touchedAt >= 0 && swing.active) {
      if (t < touchedAt + 1.2) out.minSpeed = Math.min(out.minSpeed, vel.length()); // later he slows at the top of the arc
      if (!swing.running) out.liftY = Math.max(out.liftY, pos.y);
    }
    if (s.mv === MOVE.RUN_UP || s.mv === MOVE.RUN_LEFT || s.mv === MOVE.RUN_RIGHT) { out.wallRun++; out.wallY = Math.max(out.wallY ?? 0, pos.y); }
    out.minY = Math.min(out.minY, pos.y);
    if (trace && i % 6 === 0) console.log(t.toFixed(2), pos.toArray().map((n) => n.toFixed(1)).join(' '), 'v', vel.toArray().map((n) => n.toFixed(1)).join(' '), swing.active ? (swing.running ? 'RUN' : 'air') : '-', 'mv', s.mv);
    if (at?.(t, { player, pos, vel, swing, out, touchedAt }) === 'stop') break;
  }
  key('keyup', 'KeyE');
  for (const k of keys) key('keyup', k);
  out.kicks = swing.kickCount; out.x = pos.x; out.z = pos.z; out.attached = swing.attachCount; out.runTime = out.runFrames / fps;
  return out;
}

const show = (name) => { if (trace) console.log(`--- ${name}`); };
for (const fps of [30, 60, 144]) {
  show(`long line ${fps}`);
  const r = run({ fps });
  check(`long line at ${fps} fps: touches down and runs (s)`, r.runTime, 0.1, 1.6);
  check('  one or two touches, no skipping along (count)', r.downs, 1, 2);
  check('  never slower than (m/s)', r.minSpeed, 14, 60);
  check('  lifts off again on the same line (m)', r.liftY, 6, 45);
  check('  one web', r.attached, 1, 1);
}
show('drop');
const drop = run({ y: 20, v: [0, -30, -3] });
check('steep drop turns into forward speed (m/s)', drop.minSpeed, 8, 60);
check('  lifts off again (m)', drop.liftY, 6, 45);
show('far');
const far = run({ tower: box(9, 0, -90, 30, 40, -64), v: [0, -10, -16] });
check('far anchor: still flies again (m)', far.liftY, 6, 45);
for (const front of [-13, -15, -17, -18.6, -21, -24]) { // wherever in the stride he meets it
  show(`parked ${front}`);
  const parked = box(-3, 0, front - 4.4, 3, 1.52, front); parked.parked = true;
  let slowest = Infinity;
  const car = run({ extra: [parked], at: (t, { vel }) => { if (t > 0.4 && t < 1.4) slowest = Math.min(slowest, Math.hypot(vel.x, vel.z)); } });
  check(`parked car ${-front} m ahead: speed kept (m/s)`, slowest, 14, 60);
  check('  still on the first web (count)', car.attached, 1, 1);
}
show('planter');
const planter = run({ extra: [box(-3, 0, -20.5, 3, 1.1, -19)] });
check('low wall in the way: speed kept (m/s)', planter.minSpeed, 14, 60);
show('post');
const post = box(-0.1, 0, -20.3, 0.2, 7, -20); post.post = true;
check('post dead ahead: speed kept (m/s)', run({ extra: [post] }).minSpeed, 14, 60);
show('wall');
const wall = run({ extra: [box(-20, 0, -34, 0.8, 60, -22)] });
check('building dead ahead, met low on the line: runs up it (m)', wall.wallY ?? 0, 10, 60);
show('shed');
const shed = run({ extra: [box(-20, 0, -40, 20, 7, -22)] });
check('low building dead ahead, met on foot: runs up it (m)', shed.wallY ?? 0, 5, 60);
show('roof');
const roof = run({ y: 32, extra: [box(-8, 0, -30, 8, 20, 6)], tower: box(9, 0, -69, 30, 50, -55) });
check('roof: runs and flies off it (s)', roof.runTime, 0.05, 1.6);
check('  speed kept (m/s)', roof.minSpeed, 14, 60);
show('brake');
const brake = run({ keys: ['KeyS'], time: 2 });
check('S lands instead of running on (s)', brake.runTime, 0, 0.1);
check('  and drops the line (s)', brake.held, 0, 1.2);
show('let go');
let speedAt = 0;
const letGo = run({ time: 3, at: (t, { swing, vel, touchedAt }) => {
  if (touchedAt >= 0 && t >= touchedAt + 0.1 && !speedAt) { key('keyup', 'KeyE'); speedAt = vel.length(); }
  if (speedAt && !swing.active) return 'stop';
} });
check('letting go mid-stride does not stop him (m/s)', speedAt, 14, 60);
check('  and drops the line at once (s)', letGo.held, 0, 1);
show('space');
let jumped = 0;
run({ time: 3, at: (t, { vel, touchedAt, swing }) => {
  if (touchedAt >= 0 && t >= touchedAt + 0.1 && !jumped) { jumped = -1; key('keydown', 'Space'); }
  else if (jumped < 0 && !swing.active) { jumped = vel.y; key('keyup', 'Space'); return 'stop'; }
} });
check('Space mid-stride jumps out of it (m/s up)', jumped, 8, 25);
console.log(failed ? `${failed} failed` : 'all good');
process.exit(failed ? 1 : 0);
