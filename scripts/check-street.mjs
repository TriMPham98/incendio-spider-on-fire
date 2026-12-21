// Use the generated city and live traffic transforms, like main.js.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCity } from '../src/world/city.js';
import { MOVE } from '../src/player/hero.js';

const listeners = {};
const addEventListener = (type, fn) => (listeners[type] ??= []).push(fn);
const dom = { addEventListener };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom,
  createElement() {
    const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    const ctx = new Proxy({
      getImageData: (x, y, w, h) => pixels(w, h), createImageData: pixels,
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      measureText: () => ({ width: 20 }),
    }, { get: (obj, key) => obj[key] ?? (() => {}) });
    return ctx.canvas = { getContext: () => ctx };
  },
};
const { createPlayer } = await import('../src/player/player.js');
const scene = new THREE.Scene();
const city = createCity(scene);
const key = code => listeners.keydown.forEach(fn => fn({ code, preventDefault() {} }));
let failures = 0;
function test(name, x, z, sprint, expected, hz = 60, live = false) {
  for (const k in listeners) listeners[k].length = 0;
  const player = createPlayer(scene, new THREE.PerspectiveCamera(), dom, city);
  const pos = player.object.position;
  pos.set(x, 0.2, z);
  for (let i = 0; i < hz * 0.25; i++) player.update(1 / hz);
  key('KeyW');
  if (sprint === 'from rest') {
    for (let i = 0; i < hz * 1.5; i++) player.update(1 / hz);
  }
  if (sprint) key('ShiftLeft');
  const moves = new Set();
  for (let i = 0; i < hz * 1.6; i++) {
    if (live) city.update(1 / hz, player, 0);
    player.update(1 / hz);
    moves.add(player.getNetworkState().mv);
    for (const c of city.trafficCars) {
      if (!c.roof || c.hidden || pos.y > c.roof.max.y - 0.02) continue;
      const { min, max } = c.roof;
      assert(pos.x <= min.x - 0.39 || pos.x >= max.x + 0.39 || pos.z <= min.z - 0.39 || pos.z >= max.z + 0.39,
        name + ' intersects a vehicle at frame ' + i);
    }
  }
  const ok = expected(pos, moves);
  if (!ok) failures++;
  console.log(ok ? 'ok' : 'FAIL', name, hz, pos.toArray().map(v => v.toFixed(2)), [...moves]);
}
const lamp = city.poles.find(p => p.x === 39.35 && p.z === 0);
const parked = city.colliders.find(b => b.parked && b.min.z > 55 && Math.abs(b.min.x - 18) < 3);
const car = city.trafficCars.find(c => c.moving && c.axis === 'x' && c.z > 50 && c.x > -12 && c.x < 12);
assert(lamp && parked && car);
const pivot = (pos, moves) => (moves.has(MOVE.POLE_L) || moves.has(MOVE.POLE_R)) && pos.z < -1;
const vault = (pos, moves) => moves.has(MOVE.VAULT) && pos.z < car.z - 2;
test('walk into lamp', lamp.x, 6, false, p => p.z > 0.45 && p.z < 1);
test('walk into traffic', car.x, car.z + 6, false, p => p.z > car.z + 1 && p.z < car.z + 1.6);
test('pivot from rest', lamp.x, 6, 'from rest', pivot);
test('traffic vault from rest', car.x, car.z + 6, 'from rest', vault);
test('parked vault from rest', parked.min.x + 2.2, parked.max.z + 6, 'from rest',
  (p, m) => m.has(MOVE.VAULT) && p.z < parked.min.z);
for (const hz of [30, 60, 120]) {
  test('sprint into lamp', lamp.x, 7, true, pivot, hz);
  test('sprint into parked car', parked.min.x + 2.2, parked.max.z + 6, true, (p, m) => m.has(MOVE.VAULT) && p.z < parked.min.z, hz);
  test('sprint into traffic', car.x, car.z + 7, true, vault, hz);
}
for (const hz of [30, 60, 120]) {
  const driver = city.trafficCars.find(c => c.moving && c.axis === 'z' && c.dir === 1 && c.speed > 4
    && Math.abs(c.z) < 120 && Math.abs(Math.abs(c.z) - 50) > 20);
  assert(driver);

  test('live oncoming car', driver.x, driver.z + 14, true,
    (p, m) => m.has(MOVE.VAULT) && p.z < driver.z - 2, hz, true);
}
// From a standstill near the end cap, one tap must carry the body above
// the actual signal and back underneath before the forward release.
for (const hz of [30, 60, 120]) {
  const pole = city.poles.find(p => p.bar && p.x > 50 && p.z > 0);
  for (const k in listeners) listeners[k].length = 0;
  const player = createPlayer(scene, new THREE.PerspectiveCamera(), dom, city);
  const pos = player.object.position, rig = player.object.children[0];
  pos.set(pole.end, 0.2, pole.z + 0.5);
  for (let i = 0; i < hz * 0.25; i++) player.update(1 / hz);
  key('Space');
  let inverted = false, completed = false, launched = false;
  for (let i = 0; i < hz * 2; i++) {
    if (i === 2) listeners.keyup.forEach(fn => fn({ code: 'Space', preventDefault() {} }));
    player.update(1 / hz);
    const ns = player.getNetworkState();
    if (ns.mv === MOVE.BAR) {
      inverted ||= Math.cos(rig.rotation.x) < -0.95 && pos.y + 1 > pole.bar + 0.9;
      completed ||= inverted && pos.y + 1 < pole.bar - 0.9 && ns.mu > 0.90;
    } else if (completed && player.velocity.y > 10 && player.velocity.z < -14 && ns.jp) launched = true;
  }
  assert(inverted && completed && launched, 'signal bar full spin and launch at ' + hz);
  console.log('ok signal spin from rest', hz);
}
// Facing the arm across the crossing, the release flies onto it and spins
// again without another press.
for (const hz of [30, 60, 120]) {
  const pole = city.poles.find(p => p.bar && p.x > 50 && p.z > 55);
  const across = city.poles.find(p => p.bar && p.x === pole.x && p.z < pole.z && p.z > 0);
  assert(across);
  for (const k in listeners) listeners[k].length = 0;
  const player = createPlayer(scene, new THREE.PerspectiveCamera(), dom, city);
  const pos = player.object.position;
  pos.set(pole.end, 0.2, pole.z + 0.5);
  for (let i = 0; i < hz * 0.25; i++) player.update(1 / hz);
  key('Space');
  let left = false, chained = false;
  for (let i = 0; i < hz * 4; i++) {
    if (i === 2) listeners.keyup.forEach(fn => fn({ code: 'Space', preventDefault() {} }));
    player.update(1 / hz);
    const mv = player.getNetworkState().mv;
    if (mv !== MOVE.BAR && pos.z < pole.z - 2) left = true;
    if (left && mv === MOVE.BAR && Math.abs(pos.z - across.z) < 2.5) chained = true;
  }
  assert(chained, 'chain to the facing signal bar at ' + hz + ' ' + pos.toArray());
  console.log('ok signal bar chain', hz, pos.toArray().map(v => v.toFixed(2)));
}
// Run a complete circuit on an actual generated rooftop, with the view a
// little off-axis. The raised strips meet end to side at 90 degree corners.
const edge = city.colliders.find(b => b.rim && b.rim.x1 - b.rim.x0 >= 30 && b.rim.z1 - b.rim.z0 >= 30);
assert(edge);
const rim = edge.rim;
const midZ = (rim.z0 + rim.z1) / 2;
function startRim(x, y, heading, z = midZ) {
  for (const k in listeners) listeners[k].length = 0;
  const player = createPlayer(scene, new THREE.PerspectiveCamera(), dom, city);
  player.object.position.set(x, y, z);
  for (let i = 0; i < 10; i++) player.update(1 / 60);
  for (const fn of listeners.mousemove) fn({ movementX: -heading / 0.0025, movementY: 0 });
  key('KeyW');
  key('ShiftLeft');
  return player;
}
for (const hz of [30, 60, 120]) {
  for (const side of [1, -1]) {
    const player = startRim((side === 1 ? rim.x1 : rim.x0) + 0.12, edge.max.y, -0.22);
    const pos = player.object.position;
    let minSpeed = 20;
    for (let i = 0; i < 13 * hz; i++) {
      player.update(1 / hz);
      if (i > hz) minSpeed = Math.min(minSpeed, Math.hypot(player.velocity.x, player.velocity.z));
      assert(player.grounded && Math.abs(pos.y - edge.max.y) < 0.02,
        'fell off rim ' + [hz, side, i, pos.x, pos.y, pos.z, player.yaw]);
    }
    console.log('rim circuit', hz, side, minSpeed, player.yaw);
    assert(Math.abs(player.yaw) > 5.8 && minSpeed > 9);
  }
}
{
  const player = startRim(rim.x1 - 3, edge.max.y - 0.9, -0.48);
  for (let i = 0; i < 65; i++) player.update(1 / 60);
  assert(Math.abs(player.object.position.x - rim.x1) < 0.08 && player.velocity.z < -9, 'running step onto rim');
  key('Space');
  for (let i = 0; i < 3; i++) player.update(1 / 60);
  listeners.keyup.forEach(fn => fn({code:'Space'}));
  player.update(1 / 60);
  assert(!player.grounded && player.velocity.y > 8, 'jump from rim');
}
{
  const player = startRim(rim.x1, edge.max.y, 0);
  for (let i = 0; i < 35; i++) player.update(1 / 60);
  listeners.keyup.forEach(fn => fn({code:'KeyW'}));
  key('KeyD');
  for (let i = 0; i < 28; i++) player.update(1 / 60);
  assert(!player.grounded && player.object.position.x > rim.x1 + 1, 'deliberately steer off');
}
{
  const player = startRim(rim.x1, edge.max.y, 0, rim.z1);
  for (let i = 0; i < 60; i++) player.update(1 / 60);
  assert(player.grounded && player.object.position.z < rim.z1 - 8, 'start running from the corner');
}
{
  const player = startRim(rim.x1 - 3, edge.max.y - 0.9, -Math.PI / 4);
  for (let i = 0; i < 65; i++) player.update(1 / 60);
  assert(player.grounded && player.velocity.z < -10, 'diagonal running entry');
}
assert.equal(failures, 0);
