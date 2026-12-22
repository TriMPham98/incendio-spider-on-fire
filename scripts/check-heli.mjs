// Zip to the flying helicopter from real roofs, hang on, and let go again.
// Usage: npm run check:heli [-- --part=catch30|catch60|catch144|blades|spires|room]   all parts by default, side by side
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const PARTS = ['catch30', 'catch60', 'catch144', 'blades', 'spires', 'room'];
const part = process.argv.find((a) => a.startsWith('--part='))?.slice(7);
if (!part) {
  const codes = [];
  const queue = [...PARTS];
  const worker = async () => {
    for (let name; (name = queue.shift());) {
      codes.push(await new Promise((done) => spawn(process.execPath, [fileURLToPath(import.meta.url), `--part=${name}`, ...process.argv.slice(2)], { stdio: 'inherit' }).on('exit', done)));
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  process.exit(codes.every((c) => c === 0) ? 0 : 1);
}
assert(PARTS.includes(part), `no part called ${part}`);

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
  const bar = player.heliRide.spot.grip;
  assert(over < 1.5, `${where}: came in ${over.toFixed(1)} m above the bar, the blades turn at 2.5`);
  let worst = 0;
  const last = pos.clone();
  let jerk = 0;
  for (let i = 0; i < 3 * hz; i++) {
    step();
    jerk = Math.max(jerk, pos.distanceTo(last) * hz);
    last.copy(pos);
    if (i > 0.4 * hz) worst = Math.max(worst, foot.copy(bar).setY(bar.y - HANG_DROP).distanceTo(pos));
  }
  assert(worst < 1e-6, `${where}: drifted ${worst} m from the bar`);
  assert(jerk < 40, `${where}: snapped onto the bar at ${jerk} m/s`);
  assert.equal(player.getNetworkState().mv, MOVE.SKID);
  // down on a web, upside down, and back up to the bar
  send('keydown', 'KeyX'); step(); send('keyup', 'KeyX');
  for (let i = 0; i < 2 * hz; i++) step();
  assert.equal(player.getNetworkState().mv, MOVE.HANG, `${where}: X did not let him down`);
  assert(Math.hypot(pos.x - bar.x, pos.z - bar.z) < 0.4, `${where}: the line trails off`);
  assert(bar.y - pos.y > 4 && bar.y - pos.y < 5, `${where}: ${bar.y - pos.y} m below the bar`);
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

if (part.startsWith('catch')) {
let tried = 0;
const missed = [], hz = Number(part.slice(5));
{
  for (let t = 5; t < 400; t += 23) {
    const r = ride(t, hz);
    if (!r) continue;
    tried++;
    if (!r.ok) missed.push(r);
    if (process.argv.includes('--table')) console.log(r);
  }
}
assert(tried > 7, `only ${tried} places to try from`);
assert.equal(missed.length, 0, `missed ${missed.length} of ${tried}: ${JSON.stringify(missed.slice(0, 5))}`);
console.log(`ok  ${hz} Hz: caught the helicopter ${tried} times out of ${tried}, rode it and let go`);
}

// Level with it from a perch far off, the old arc came over the top. Then thrown at the rotor from every side.
if (part === 'blades') {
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
}

// Off the helicopter, or from 20 m below it, to a spire: the way there does not go over the top of it.
if (part === 'spires') {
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
}

// Two machines in one room: the helicopters meet on the shared clock, and a friend hangs from the one on this screen.
if (part === 'room') {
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
const late = { hs: 0, x: g.x - 2, y: g.y - HANG_DROP, z: g.z, vx: 0, vy: 0, vz: 0, f: 0, mv: MOVE.SKID, mu: 0 };
friend.applyState(late);
for (let i = 0; i < 60; i++) friend.update(1 / 60, null);
assert(friend.position.distanceTo(foot.copy(g).setY(g.y - HANG_DROP)) < 0.01, 'a friend does not hang from the bar');
friend.applyState({ ...late, y: g.y - 4.5, mv: MOVE.HANG, sw: true, ax: g.x - 2, ay: g.y, az: g.z, fx: g.x - 2, fy: g.y, fz: g.z, ac: 1 });
for (let i = 0; i < 60; i++) friend.update(1 / 60, null);
assert(friend.position.distanceTo(foot.copy(g).setY(g.y - 4.5)) < 0.01, 'a friend on a web is not under the bar');
for (const spot of there.helicopter.spots) {
  friend.applyState({ ...late, hs: spot.index });
  for (let i = 0; i < 60; i++) friend.update(1 / 60, null);
  assert.equal(friend.heliSpot, spot.index);
  assert(friend.position.distanceTo(foot.copy(spot.grip).setY(spot.grip.y - HANG_DROP)) < 0.01, `a friend does not hang from the ${spot.name}`);
}
friend.applyState({ ...late, hs: undefined, mv: 0 });
assert.equal(friend.heliSpot, null, 'a friend who let go still has his bar');
console.log('ok  everyone in a room sees the same helicopter, and whoever hangs from it');

// One hero to a bar. Zip up with the others taken, until there is none left.
const setUp = (claims, { at = null, slot = 3 } = {}) => {
  for (const k in listeners) listeners[k].length = 0;
  const sky = createSkyTraffic(new THREE.Scene()), heli = sky.helicopter;
  sky.update(9, 3);
  heli.claims = () => claims;
  heli.slot = slot;
  const camera = new THREE.PerspectiveCamera();
  const player = createPlayer(new THREE.Scene(), camera, dom, { colliders: [], helicopter: heli });
  const pos = player.object.position, step = () => { sky.update(1 / 60, 3); player.update(1 / 60); };
  if (at !== null) { player.heliRide.start(heli.spots[at]); for (let i = 0; i < 60; i++) step(); }
  return { sky, heli, camera, player, pos, step };
};
// the hull as boxes in its own space: the cabin and the boom
const HULL = [new THREE.Box3(new THREE.Vector3(-0.8, -0.7, -1.7), new THREE.Vector3(0.8, 1, 2.8)), new THREE.Box3(new THREE.Vector3(-0.2, 0.35, -6.5), new THREE.Vector3(0.2, 0.75, -1.7))];
const local = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
const inHull = (heli, pos) => [0.4, 0.9, 1.4, 1.8].some((h) => {
  // from the rotor hub back to the hull's origin
  local.copy(pos).setY(pos.y + h).sub(heli.rotor).applyQuaternion(new THREE.Quaternion().setFromEuler(euler.set(0.08, heli.heading, 0.14)).invert()).add(new THREE.Vector3(0, 2.02, -0.1));
  return HULL.some((b) => b.containsPoint(local));
});
{ // the box above really is where the hull is
  const { heli, pos } = setUp([]);
  pos.copy(heli.grip).setY(heli.grip.y + 0.6);
  assert(inHull(heli, pos));
}
const count = createSkyTraffic(new THREE.Scene()).helicopter.spots.length;
for (let only = -1; only < count; only++) for (const side of [[-45, 0], [45, 0], [0, 45], [0, -45]]) {
  const claims = [];
  for (let i = 0; i < count; i++) if (i !== only) claims.push({ spot: i, slot: 0 });
  const { heli, camera, player, pos, step } = setUp(claims);
  for (let i = 0; i < 60; i++) {
    pos.copy(heli.grip).add(view.set(side[0], -25, side[1])); player.velocity.set(0, 0, 0); step();
    camera.updateMatrixWorld(true); camera.getWorldDirection(view);
    want.copy(heli.grip).sub(camera.position).normalize();
    const turn = Math.atan2(view.x, view.z) - Math.atan2(want.x, want.z);
    for (const fn of listeners.mousemove) fn({ movementX: Math.atan2(Math.sin(turn), Math.cos(turn)) / 0.0025 * 0.3, movementY: (Math.asin(view.y) - Math.asin(want.y)) / 0.0025 * 0.3 });
  }
  send('keydown', 'KeyQ');
  let hull = 0;
  for (let i = 0; i < 240 && !player.heliRide.active; i++) { step(); if (inHull(heli, pos)) hull++; if (i === 2) send('keyup', 'KeyQ'); }
  if (only < 0) { assert(!player.heliRide.active, 'got onto a full helicopter'); continue; }
  assert.equal(player.heliRide.spot?.index, only, `from ${side}: did not take the ${heli.spots[only].name}, the only one free`);
  assert.equal(player.getNetworkState().hs, only);
  if (process.argv.includes('--table')) console.log({ side, only, hull });
  assert(hull === 0, `from ${side} to the ${heli.spots[only].name}: ${hull} frames through the hull`);
}
console.log(`ok  ${count} bars, one hero to each, and no way onto a full helicopter`);

// Two go for the same bar at once: the lower slot keeps it, the other moves over, or lets go when it is full.
{
  const claims = [{ spot: 0, slot: 5 }];
  const { heli, player, pos, step } = setUp(claims, { at: 0 });
  assert.equal(player.heliRide.spot.index, 0, 'gave way to a higher slot');
  claims[0].slot = 1;
  let fast = 0;
  const last = new THREE.Vector3();
  for (let i = 0; i < 60; i++) { last.copy(pos); step(); fast = Math.max(fast, pos.distanceTo(last) * 60); }
  assert(player.heliRide.active && player.heliRide.spot.index !== 0, 'both hang from one bar');
  assert(fast < 40, `jumped to the next bar at ${fast} m/s`);
  for (let i = 1; i < count; i++) claims.push({ spot: i, slot: 0 });
  step();
  assert(!player.heliRide.active, 'stayed on a bar that is taken');
  const alone = setUp([], { at: 3 });
  send('keydown', 'KeyX'); alone.step(); send('keyup', 'KeyX');
  for (let i = 0; i < 90; i++) alone.step();
  assert.equal(alone.player.getNetworkState().hs, 3, 'let down on a web, he no longer has his bar');
}
console.log('ok  two at one bar: one of them moves over');

// Off every bar in every direction, without going through the hull or the blades.
for (let at = 0; at < count; at++) for (let a = 0; a < 8; a++) {
  const { heli, player, pos, step } = setUp([], { at });
  for (const fn of listeners.mousemove) fn({ movementX: a * Math.PI / 4 / 0.0025, movementY: 0 });
  for (let i = 0; i < 40; i++) step();
  send('keydown', 'Space'); step(); send('keyup', 'Space');
  assert(!player.heliRide.active);
  let hull = 0;
  for (let i = 0; i < 40; i++) {
    step();
    if (inHull(heli, pos)) hull++;
    assert(Math.hypot(pos.x - heli.rotor.x, pos.z - heli.rotor.z) > heli.rotorRadius || pos.y + 1.8 < heli.rotor.y - 0.9, `${heli.spots[at].name}: leapt into the blades`);
  }
  if (process.argv.includes('--table')) console.log({ at, a, hull });
  assert(hull === 0, `leaping from the ${heli.spots[at].name}, ${a * 45} degrees round: ${hull} frames through the hull`);
}
console.log('ok  a clear leap from every bar in every direction');

// The server passes a bar on, and nothing that is not one. Nobody hangs through anybody else.
const { HELI_SPOTS } = await import('../src/world/config.js');
{
  const { createServer } = await import('node:http');
  const { createMultiplayerRoom } = await import('../server/multiplayer.js');
  const http = createServer(), room = createMultiplayerRoom({ quiet: true }), attached = room.attach(http);
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  const join = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${http.address().port}/ws`), heard = [];
    ws.onmessage = (e) => heard.push(JSON.parse(e.data));
    while (!heard.some((m) => m.type === 'welcome')) await new Promise((r) => setTimeout(r, 5));
    return { ws, heard };
  };
  const a = await join(), b = await join();
  const sent = [0, HELI_SPOTS.length - 1, HELI_SPOTS.length, -1, 1.5, 'x'];
  for (const hs of sent) a.ws.send(JSON.stringify({ type: 'state', s: { ...late, hs } }));
  const got = () => b.heard.filter((m) => m.type === 'state').map((m) => m.s.hs);
  for (let i = 0; i < 400 && got().length < sent.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(got(), [0, HELI_SPOTS.length - 1, undefined, undefined, undefined, undefined]);
  a.ws.close(); b.ws.close(); attached.close(); http.closeAllConnections(); http.close();
}
for (const a of HELI_SPOTS) for (const b of HELI_SPOTS) if (a !== b) {
  assert(Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]) > 1.5, `${a.name} and ${b.name} are too close together`);
}
}
