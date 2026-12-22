// Headless check of the moves that keep a run going: the corner whip, the momentum they build, the quick
// next web after a good release, and the ground slingshot. Runs the real player between plain buildings.
// Usage: npm run check:flow   (add --trace to print every sixth frame)
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { createResources, SWING_REFIRE_CD, SWING_REFIRE_PERFECT } = await import('../src/player/resources.js');
const { SWING } = await import('../src/player/swing.js');
const { SLING } = await import('../src/player/slingshot.js');

const trace = process.argv.includes('--trace');
const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const box = (x0, z0, x1, z1, top = 40) => new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, top, z1));
let failed = 0;
function check(name, value, min, max) {
  const ok = value >= min && value <= max;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${Number(value).toFixed(2)} (want ${min} to ${max})`);
}

// A crossing at the origin with the city's own street width.
const W = 13.25, FAR = 80;
const crossing = [box(-FAR, -FAR, -W, -W), box(W, -FAR, FAR, -W), box(-FAR, W, -W, FAR), box(W, W, FAR, FAR)];

function make(colliders) {
  for (const t in listeners) listeners[t].length = 0;
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.2, 1200);
  const player = createPlayer(new THREE.Scene(), camera, dom, { colliders, trafficCars: [] });
  return { player, camera, pos: player.object.position, vel: player.velocity, swing: player.swing, sling: player.sling };
}
const log = (g, i) => {
  if (trace && i % 6 === 0) console.log(i, g.pos.toArray().map((n) => n.toFixed(1)).join(' '), 'v', g.vel.toArray().map((n) => n.toFixed(1)).join(' '), g.swing.whipping ? 'WHIP' : g.swing.active ? 'web' : '-', 'flow', g.swing.flow.toFixed(1), 'load', g.sling.load.toFixed(2));
};

// Heads north (-Z), or `turn` quarter turns to the left of it, and fires with a side key held.
// Velocities come back as if he had headed north.
function whip({ side, turn = 0, fps = 60, colliders = crossing, letGo = false, z = 26 }) {
  const g = make(colliders);
  const { player, pos, vel, swing } = g;
  const c = Math.round(Math.cos(turn * Math.PI / 2)), sn = Math.round(Math.sin(turn * Math.PI / 2));
  const place = () => { pos.set(sn * z, 20, c * z); vel.set(-sn * 26, -4, -c * 26); };
  for (const fn of listeners.mousemove ?? []) fn({ movementX: -turn * Math.PI / 2 / 0.0025, movementY: 0 });
  for (let i = 0; i < 0.2 * fps; i++) { place(); player.update(1 / fps); }
  place();
  const before = Math.hypot(vel.x, vel.z);
  key('keydown', side); key('keydown', 'KeyE');
  let minY = Infinity, slowest = Infinity, end = -1;
  for (let i = 0; i < 3 * fps; i++) {
    player.update(1 / fps);
    log(g, i);
    if (swing.whipping) { minY = Math.min(minY, pos.y); slowest = Math.min(slowest, Math.hypot(vel.x, vel.z)); }
    if (letGo && swing.whipping && Math.abs(vel.x * c - vel.z * sn) > 8) key('keyup', side);
    if (swing.whipCount && !swing.whipping) { end = i / fps; break; }
  }
  const out = { count: swing.whipCount, end, minY, slowest, before, active: swing.active, vx: vel.x * c - vel.z * sn, vy: vel.y, vz: vel.x * sn + vel.z * c, flow: swing.flow, cd: player.resources.swingRefireCd };
  key('keyup', side); key('keyup', 'KeyE');
  for (let i = 0; i < fps; i++) player.update(1 / fps);
  const look = new THREE.Vector3();
  g.camera.getWorldDirection(look);
  out.look = look.x * c - look.z * sn;
  return out;
}

for (const fps of [30, 60, 144]) for (const [side, s] of [['KeyD', 1], ['KeyA', -1]]) {
  const r = whip({ side, fps });
  check(`corner whip, ${s > 0 ? 'right' : 'left'} at ${fps} fps`, r.count, 1, 1);
  check('  heads down the side street (m/s)', r.vx * s, 24, 40);
  check('  and not across it', Math.abs(r.vz), 0, 5);
  check('  loses no speed on the way', r.slowest / r.before, 0.97, 1.3);
  check('  stays up (m)', r.minY, 14, 21);
  check('  comes out rising (m/s)', r.vy, 7, 14);
  check('  web lets go by itself', Number(r.active), 0, 0);
  check('  takes (s)', r.end, 0.5, 2);
  check('  counts as a good release: momentum', r.flow, 1.5, 2);
  check('  next web is quick (s)', r.cd, 0, SWING_REFIRE_PERFECT);
  check('  camera follows into the street', r.look * s, 0.8, 1);
}
for (const turn of [1, 2, 3]) for (const [side, s] of [['KeyD', 1], ['KeyA', -1]]) {
  const r = whip({ side, turn });
  check(`heading ${turn * 90} deg, ${s > 0 ? 'right' : 'left'}: whips`, r.count, 1, 1);
  check('  into the side street (m/s)', r.vx * s, 24, 40);
}
{
  const r = whip({ side: 'KeyD', letGo: true });
  check('letting go of D stops the turn part way (m/s across)', r.vx, 7, 22);
  check('  and keeps an ordinary swing', Number(r.active), 1, 1);
  const wall = whip({ side: 'KeyD', colliders: [box(-FAR, -FAR, -W, FAR), box(W, -FAR, FAR, FAR)] });
  check('no corner: an ordinary swing', wall.count, 0, 0);
  const alley = whip({ side: 'KeyD', colliders: [box(-FAR, -FAR, -W, FAR), box(W, -FAR, FAR, -3.5), box(W, 0, FAR, FAR)] });
  check('a narrow alley is not a street', alley.count, 0, 0);
}

// Momentum: capped, held, then fading; drained by standing still.
{
  const { player, pos, vel, swing } = make([]);
  const fly = (t) => { for (let i = 0; i < t * 60; i++) { pos.set(0, 60, 0); vel.set(0, 0, -25); player.update(1 / 60); } };
  for (let i = 0; i < 10; i++) swing.addFlow(SWING.FLOW_PERFECT);
  check('momentum tops out (m/s)', swing.flow, SWING.FLOW_MAX, SWING.FLOW_MAX);
  fly(SWING.FLOW_HOLD - 0.2);
  check('  holds', swing.flow, SWING.FLOW_MAX, SWING.FLOW_MAX);
  fly(3);
  check('  fades', swing.flow, 3.5, 6.5);
  swing.addFlow(9);
  pos.set(0, 0, 0); vel.set(0, 0, 0);
  for (let i = 0; i < 90; i++) player.update(1 / 60);
  check('  gone after standing still', swing.flow, 0, 0);
}

// The quick next web has to be earned.
{
  const cd = (opts) => { const r = createResources({ getCharacter: () => 'peter', audio: null }); r.trySpendSwing(); r.onSwingRelease(opts); return r.swingRefireCd; };
  check('good release of a real swing: next web in (s)', cd({ isPerfect: true, earned: true }), SWING_REFIRE_PERFECT, SWING_REFIRE_PERFECT);
  check('  a web tapped on the way up', cd({ isPerfect: true }), SWING_REFIRE_CD, 2);
  check('  any other release', cd({}), SWING_REFIRE_CD, 2);
}

// Ground slingshot: down an empty street with a wall on either side.
function shoot({ pull = 3, fps = 60, colliders = crossing, forward = 0, blur = false }) {
  const g = make(colliders);
  const { player, pos, vel, sling } = g;
  const step = (t) => { for (let i = 0; i < t * fps; i++) { player.update(1 / fps); log(g, i); } };
  pos.set(0, 0, 40); vel.set(0, 0, 0);
  step(0.3);
  const z0 = pos.z;
  key('keydown', 'KeyG'); step(0.1);
  const out = { set: sling.active, state: null };
  key('keydown', 'KeyS'); step(pull); key('keyup', 'KeyS');
  if (forward) { key('keydown', 'KeyW'); step(forward); key('keyup', 'KeyW'); }
  out.back = pos.z - z0; out.load = sling.load; out.state = player.getNetworkState();
  if (blur) for (const fn of listeners.blur ?? []) fn(); else key('keyup', 'KeyG');
  player.update(1 / fps);
  out.speed = vel.length(); out.vy = vel.y; out.vz = vel.z; out.active = sling.active;
  let top = 0;
  for (let i = 0; i < 1.5 * fps; i++) { player.update(1 / fps); top = Math.max(top, pos.y); }
  out.top = top; out.flown = z0 - pos.z;
  return out;
}
for (const fps of [30, 60, 144]) {
  const r = shoot({ fps });
  check(`slingshot at ${fps} fps sets`, Number(r.set), 1, 1);
  check('  walks back (m)', r.back, SLING.PULL - 0.1, SLING.PULL + 0.1);
  check('  loads fully', r.load, 0.97, 1);
  check('  tells the others', r.state.sl, 0.97, 1);
  check('  shoots (m/s)', r.speed, SLING.SPEED_MAX - 2, SLING.SPEED_MAX + 1);
  check('  forward', r.vz, -36, -20);
  check('  gets high (m)', r.top, 5, 25);
  check('  and far (m)', r.flown, 25, 60);
}
{
  const half = shoot({ pull: 0.5 });
  check('half a pull: slower (m/s)', half.speed, SLING.SPEED_MIN, SLING.SPEED_MAX - 6);
  const eased = shoot({ pull: 1, forward: 2 });
  check('eased off again: only drops the webs (m/s)', eased.speed, 0, 5);
  check('  and lets go', Number(eased.active), 0, 0);
  const blur = shoot({ blur: true });
  check('losing the window does not fire it (m/s)', blur.speed, 0, 5);
  check('no walls: nothing to hold on to', Number(shoot({ colliders: [] }).set), 0, 0);
}

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
