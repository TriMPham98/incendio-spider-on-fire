// Headless check that a hero can use a fire escape: walk up its stairs to the next landing, and be
// stopped by its railing instead of passing through it. Drives the real player.js through its keys.
// Usage: npm run check:fireescape
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: null };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { fireEscape } = await import('../src/world/city/fireEscape.js');

const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));

// a brick face at z = 0, its roof 0.35 m thick at 16.15 m, the escape on the street side (+Z)
const BASE = 5.65, FLOOR = 3.5, DECK = BASE + 0.3 + 0.14;
const colliders = [box(-10, 0, -20, 10, 16.15, 0)];
const kit = {
  box() {}, beam() {},
  collider: (x, y, z, w, h, d) => colliders[colliders.push(box(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2)) - 1],
};
fireEscape(kit, { x: 0, wall: 0, base: BASE, floors: 3, floorH: FLOOR, top: 17.4, roof: 16.5 });

function start(p) {
  for (const t in listeners) listeners[t].length = 0;
  const dom = { addEventListener };
  globalThis.document.pointerLockElement = dom;
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders });
  player.object.position.set(...p);
  const run = (time) => { for (let i = 0; i < time * 60; i++) player.update(1 / 60); };
  return { player, pos: player.object.position, run };
}
const hold = (g, code, time) => { key('keydown', code); g.run(time); key('keyup', code); };

let failed = 0;
function check(name, value, want) {
  const ok = value >= want[0] && value <= want[1];
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${+value.toFixed(3)} (want ${want.join(' to ')})`);
}

{ // up the stairs: along the landing to the foot of the flight, then up it to the next landing
  const g = start([-1.5, DECK, 1]);
  g.run(0.5);
  check('stands on the landing (m)', g.pos.y, [DECK - 0.01, DECK + 0.01]);
  let steepest = 0, last = g.pos.y;
  for (let i = 0; i < 40 && g.pos.y < DECK + FLOOR - 0.01; i++) {
    key('keydown', 'KeyD');
    for (let f = 0; f < 6; f++) { g.run(1 / 60); steepest = Math.max(steepest, g.pos.y - last); last = g.pos.y; }
    key('keyup', 'KeyD');
  }
  g.run(0.5);
  check('one tread at a time (m up in a frame)', steepest, [0, 0.3]);
  check('walked up the stairs to the next landing (m above)', g.pos.y - DECK, [FLOOR - 0.01, FLOOR + 0.01]);
  check('and stayed inside the railing (m out)', g.pos.z, [0.4, 1.42 - 0.4 + 0.001]);
}
for (const [name, code, axis, rail] of [['front', 'KeyS', 'z', 1.42 - 0.4], ['end', 'KeyA', 'x', -3.24 + 0.4]]) {
  // walking into the railing: it stops him, and is no wall to climb
  const g = start([-2, DECK, 0.6]);
  g.run(0.3);
  let climbed = false;
  key('keydown', code);
  for (let i = 0; i < 90; i++) { g.run(1 / 60); climbed ||= g.player.getNetworkState().cl; }
  key('keyup', code);
  g.run(0.5);
  check(`the ${name} railing: no climb`, +climbed, [0, 0]);
  check(`the ${name} railing: stopped at it (m)`, Math.abs(g.pos[axis] - rail), [0, 0.01]);
  check(`the ${name} railing: still on the landing (m)`, g.pos.y, [DECK - 0.01, DECK + 0.01]);
}
if (failed) { console.error(`${failed} failed`); process.exit(1); }
