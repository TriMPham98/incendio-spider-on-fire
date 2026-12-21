// Zip to the flying helicopter from real roofs, hang on, and let go again.
// Usage: npm run check:heli
import assert from 'node:assert/strict';
import * as THREE from 'three';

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
const { createCity } = await import('../src/world/city.js');
const { createSkyTraffic } = await import('../src/world/city/skyTraffic.js');
const { createPlayer } = await import('../src/player/player.js');
const { MOVE } = await import('../src/player/hero.js');
const { HANG_DROP } = await import('../src/player/heliRide.js');

const scene = new THREE.Scene();
const city = createCity(scene);
const roofs = city.colliders.filter((b) => b.max.y > 60 && b.max.x - b.min.x > 10 && b.max.z - b.min.z > 10);
const send = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const view = new THREE.Vector3(), want = new THREE.Vector3(), foot = new THREE.Vector3();

function ride(skipTo, hz) {
  for (const k in listeners) listeners[k].length = 0;
  const sky = createSkyTraffic(new THREE.Scene()), heli = sky.helicopter;
  sky.update(skipTo, 3);
  // the nearest high roof with a clear view of it, standing on the side toward it
  const camera = new THREE.PerspectiveCamera();
  const player = createPlayer(new THREE.Scene(), camera, dom, { colliders: city.colliders, helicopter: heli });
  const pos = player.object.position;
  const spot = roofs.map((b) => new THREE.Vector3(
    THREE.MathUtils.clamp(heli.grip.x, b.min.x + 1.5, b.max.x - 1.5), b.max.y, THREE.MathUtils.clamp(heli.grip.z, b.min.z + 1.5, b.max.z - 1.5)))
    .filter((p) => {
      const d = heli.grip.clone().sub(p).setY(heli.grip.y - p.y - 1.5), l = d.length();
      // the camera looks up 64 degrees at most
      return l < 80 && d.y < 0.85 * l && !player.grid.raycast(p.clone().setY(p.y + 1.5), d.normalize(), l);
    }).sort((a, b) => a.distanceTo(heli.grip) - b.distanceTo(heli.grip))[0];
  if (!spot) return null;
  pos.copy(spot);
  const step = () => { sky.update(1 / hz, 3); player.update(1 / hz); };
  // look at it with the mouse
  for (let i = 0; i < hz; i++) {
    step();
    camera.updateMatrixWorld(true);
    camera.getWorldDirection(view);
    want.copy(heli.grip).sub(camera.position).normalize();
    const turn = Math.atan2(view.x, view.z) - Math.atan2(want.x, want.z);
    const lift = Math.asin(view.y) - Math.asin(want.y);
    for (const fn of listeners.mousemove) fn({ movementX: Math.atan2(Math.sin(turn), Math.cos(turn)) / 0.0025 * 0.3, movementY: lift / 0.0025 * 0.3 });
  }
  const from = pos.distanceTo(heli.grip);
  send('keydown', 'KeyQ');
  let took = 0, closest = Infinity, over = -Infinity;
  for (; took < 4 * hz && !player.heliRide.active; took++) {
    step();
    over = Math.max(over, pos.y + 1.8 - heli.grip.y);
    closest = Math.min(closest, pos.distanceTo(heli.grip));
    if (took === 2) send('keyup', 'KeyQ');
  }
  const where = `t=${skipTo} ${hz} Hz from ${from.toFixed(0)} m`;
  if (!player.heliRide.active) return { ok: false, where, closest, attached: player.swing.attachCount, at: pos.toArray().map((v) => +v.toFixed(1)), spot: spot.toArray().map((v) => +v.toFixed(1)), mv: player.getNetworkState() };
  assert(over < 1.5, `${where}: came in ${over.toFixed(1)} m above the bar, the blades turn at 2.5`);
  let worst = 0;
  const last = pos.clone();
  let jerk = 0;
  for (let i = 0; i < 3 * hz; i++) {
    step();
    jerk = Math.max(jerk, pos.distanceTo(last) * hz);
    last.copy(pos);
    if (i > 0.4 * hz) worst = Math.max(worst, foot.copy(heli.grip).setY(heli.grip.y - HANG_DROP).distanceTo(pos));
  }
  assert(worst < 1e-6, `${where}: drifted ${worst} m from the bar`);
  assert(jerk < 40, `${where}: snapped onto the bar at ${jerk} m/s`);
  assert.equal(player.getNetworkState().mv, MOVE.SKID);
  // down on a web, upside down, and back up to the bar
  send('keydown', 'KeyX'); step(); send('keyup', 'KeyX');
  for (let i = 0; i < 2 * hz; i++) step();
  assert.equal(player.getNetworkState().mv, MOVE.HANG, `${where}: X did not let him down`);
  assert(Math.hypot(pos.x - heli.grip.x, pos.z - heli.grip.z) < 0.4, `${where}: the line trails off`);
  assert(heli.grip.y - pos.y > 4 && heli.grip.y - pos.y < 5, `${where}: ${heli.grip.y - pos.y} m below the bar`);
  send('keydown', 'KeyW');
  for (let i = 0; i < 1.2 * hz; i++) step();
  send('keyup', 'KeyW');
  for (let i = 0; i < 0.5 * hz; i++) step();
  assert.equal(player.getNetworkState().mv, MOVE.SKID, `${where}: W did not climb back to the bar`);
  send('keydown', 'Space');
  step(); step();
  send('keyup', 'Space');
  assert(!player.heliRide.active, `${where}: Space did not let go`);
  const speed = player.velocity.distanceTo(heli.vel); // seen from the helicopter
  assert(speed > 15, `${where}: leapt at ${speed} m/s`);
  send('keydown', 'Space'); // and jump again at once, right beside the rotor
  for (let i = 0; i < hz / 2; i++) {
    step();
    const out = Math.hypot(pos.x - heli.rotor.x, pos.z - heli.rotor.z);
    assert(out > heli.rotorRadius || pos.y + 1.8 < heli.rotor.y - 0.9, `${where}: in the blades after leaping`);
  }
  send('keyup', 'Space');
  assert(!player.heliRide.active , `${where}: did not come away`);
  return { ok: true, where, took: took / hz, jerk };
}

let tried = 0;
const missed = [];
for (const hz of [30, 60, 144]) {
  for (let t = 5; t < 400; t += 23) {
    const r = ride(t, hz);
    if (!r) continue;
    tried++;
    if (!r.ok) missed.push(r);
    if (process.argv.includes('--table')) console.log(r);
  }
}
assert(tried > 20, `only ${tried} places to try from`);
assert.equal(missed.length, 0, `missed ${missed.length} of ${tried}: ${JSON.stringify(missed.slice(0, 5))}`);
console.log(`ok  caught the helicopter ${tried} times out of ${tried}, rode it and let go`);

// Level with it from a perch far off, the old arc came over the top. Then thrown at the rotor from every side.
for (const below of [3, 6, 12, 30]) for (const away of [25, 50, 75]) {
  const sky = createSkyTraffic(new THREE.Scene()), heli = sky.helicopter;
  for (const k in listeners) listeners[k].length = 0;
  sky.update(9, 3);
  const camera = new THREE.PerspectiveCamera();
  const player = createPlayer(new THREE.Scene(), camera, dom, { colliders: [], helicopter: heli });
  const pos = player.object.position;
  const step = () => { sky.update(1 / 60, 3); player.update(1 / 60); };
  const perch = heli.grip.clone().add(new THREE.Vector3(-Math.sign(heli.grip.x) * away, -below - 1.3, 0));
  for (let i = 0; i < 60; i++) {
    pos.copy(perch); player.velocity.set(0, 0, 0); step();
    camera.updateMatrixWorld(true); camera.getWorldDirection(view);
    want.copy(heli.grip).sub(camera.position).normalize();
    const turn = Math.atan2(view.x, view.z) - Math.atan2(want.x, want.z);
    for (const fn of listeners.mousemove) fn({ movementX: Math.atan2(Math.sin(turn), Math.cos(turn)) / 0.0025 * 0.3, movementY: (Math.asin(view.y) - Math.asin(want.y)) / 0.0025 * 0.3 });
  }
  send('keydown', 'KeyQ');
  let over = -Infinity;
  for (let i = 0; i < 240 && !player.heliRide.active; i++) { step(); over = Math.max(over, pos.y + 1.8 - heli.grip.y); if (i === 2) send('keyup', 'KeyQ'); }
  assert(player.heliRide.active, `missed from ${below} m below, ${away} m away`);
  assert(over < 1.5, `from ${below} m below, ${away} m away: ${over.toFixed(1)} m above the bar`);
  player.heliRide.stop();
  for (const [x, y, z, vx, vy] of [[0, -3, 0, 0, 25], [2, 14, 1, 0, -30], [12, 1, 0, -30, 0], [-12, 0, 3, 30, 4], [5, 20, 0, -10, -20]]) {
    pos.copy(heli.rotor).add(view.set(x, y, z));
    player.velocity.set(vx, vy, 0);
    for (let i = 0; i < 60; i++) {
      step();
      const out = Math.hypot(pos.x - heli.rotor.x, pos.z - heli.rotor.z);
      assert(out > heli.rotorRadius || pos.y + 1.8 < heli.rotor.y - 0.9, `in the blades, thrown from ${[x, y, z]}`);
    }
  }
}
console.log('ok  always comes in from below, and nothing gets into the blades');

// Off the helicopter, or from 20 m below it, to a spire: the way there does not go over the top of it.
let spireZips = 0;
for (const riding of [true, false]) for (let t = 5; t < 120; t += 6) {
  const sky = createSkyTraffic(new THREE.Scene()), heli = sky.helicopter;
  for (const k in listeners) listeners[k].length = 0;
  sky.update(t, 3);
  const camera = new THREE.PerspectiveCamera();
  const player = createPlayer(new THREE.Scene(), camera, dom, { colliders: city.colliders, helicopter: heli });
  const pos = player.object.position;
  const step = () => { sky.update(1 / 60, 3); player.update(1 / 60); };
  const start = heli.grip.clone().setY(heli.grip.y - (riding ? HANG_DROP : 20));
  const spire = player.grid.spires.filter((s) => s.tipBox && s.y < heli.grip.y - 8 && Math.hypot(s.x - start.x, s.z - start.z) > 25)
    .sort((a, b) => start.distanceTo(a) - start.distanceTo(b))[0];
  if (!spire || start.distanceTo(spire) > 88) continue;
  if (riding) { pos.copy(start); player.heliRide.start(); }
  for (let i = 0; i < 60; i++) {
    if (!riding) { pos.copy(start); player.velocity.set(0, 0, 0); }
    step();
    camera.updateMatrixWorld(true); camera.getWorldDirection(view);
    want.set(spire.x, spire.y + 0.16, spire.z).sub(camera.position).normalize();
    const turn = Math.atan2(view.x, view.z) - Math.atan2(want.x, want.z);
    for (const fn of listeners.mousemove) fn({ movementX: Math.atan2(Math.sin(turn), Math.cos(turn)) / 0.0025 * 0.3, movementY: (Math.asin(view.y) - Math.asin(want.y)) / 0.0025 * 0.3 });
  }
  send('keydown', 'KeyQ');
  step();
  const to = player.swing.active && player.swing.finalAnchor;
  if (!to || Math.hypot(to.x - spire.x, to.z - spire.z) > 0.1) { send('keyup', 'KeyQ'); continue; }
  send('keyup', 'KeyQ');
  let over = -Infinity;
  for (let i = 0; i < 240 && player.swing.active; i++) { step(); over = Math.max(over, pos.y + 1.8 - heli.rotor.y); }
  spireZips++;
  if (process.argv.includes('--table')) console.log({ riding, t, over: +over.toFixed(1), spire: spire.y, miss: +pos.distanceTo(spire).toFixed(2) });
  assert(over < 0, `${riding ? 'riding' : 'below it'} at t=${t}: the zip to a spire rose ${over.toFixed(1)} m above the rotor`);
  assert(pos.distanceTo(spire) < 4, `t=${t}: the zip missed the spire by ${pos.distanceTo(spire).toFixed(1)} m`);
}
assert(spireZips > 8, `only ${spireZips} zips from the helicopter to a spire`);
console.log(`ok  ${spireZips} zips to a spire, none over the top of the helicopter`);

// Two machines in one room: the helicopters meet on the shared clock, and a friend hangs from the one on this screen.
const { createRemotePlayer } = await import('../src/net/remotePlayer.js');
const here = createSkyTraffic(new THREE.Scene()), there = createSkyTraffic(new THREE.Scene());
here.update(40, 3); there.update(47, 3);
for (let i = 0; i < 60 * 30; i++) {
  const clock = 60 + i / 60;
  here.update(1 / 60, 3, clock); there.update(1 / 60, 3, clock);
}
const apart = here.helicopter.grip.distanceTo(there.helicopter.grip);
assert(apart < 0.5, `the two helicopters are ${apart} m apart`);
here.update(1 / 60, 3, 5000);
assert(here.helicopter.grip.distanceTo(there.helicopter.grip) > 1, 'a long gap is not caught up at once');
const friend = createRemotePlayer(new THREE.Scene(), { id: 'a', helicopter: there.helicopter });
const g = there.helicopter.grip;
const late = { x: g.x - 2, y: g.y - HANG_DROP, z: g.z, vx: 0, vy: 0, vz: 0, f: 0, mv: MOVE.SKID, mu: 0 };
friend.applyState(late);
for (let i = 0; i < 60; i++) friend.update(1 / 60, null);
assert(friend.position.distanceTo(foot.copy(g).setY(g.y - HANG_DROP)) < 0.01, 'a friend does not hang from the bar');
friend.applyState({ ...late, y: g.y - 4.5, mv: MOVE.HANG, sw: true, ax: g.x - 2, ay: g.y, az: g.z, fx: g.x - 2, fy: g.y, fz: g.z, ac: 1 });
for (let i = 0; i < 60; i++) friend.update(1 / 60, null);
assert(friend.position.distanceTo(foot.copy(g).setY(g.y - 4.5)) < 0.01, 'a friend on a web is not under the bar');
console.log('ok  everyone in a room sees the same helicopter, and whoever hangs from it');
