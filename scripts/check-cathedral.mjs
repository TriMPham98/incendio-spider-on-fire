// Headless check that the cathedral's stone is solid: drives the real player.js over it and
// measures how far the body's centre line sinks behind anything drawn.
// Usage: npm run check:cathedral
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
const context = new Proxy({}, {
  get: (_, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}),
  set: () => true,
});
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom, createElement: () => ({ getContext: () => context }) };
const THREE = await import('three');
const { buildCathedral } = await import(process.env.CATHEDRAL ?? '../src/world/city/cathedral.js');
const { createPlayer } = await import('../src/player/player.js');

const colliders = [new THREE.Box3(new THREE.Vector3(-99, -1, -99), new THREE.Vector3(99, 0.18, 99))];
const scene = new THREE.Scene(), solids = new THREE.Group();
const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const geo = (g) => { const m = new THREE.Mesh(g, material); m.updateMatrixWorld(); solids.add(m); };
const box = (x, y, z, w, h, d) => geo(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z));
const collider = (x, y, z, w, h, d) =>
  colliders.push(new THREE.Box3(new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2)));
const solid = (...a) => { box(...a); collider(...a); };
function beam(a, b, r, _color, depth) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), d = end.clone().sub(start), l = d.length();
  const g = depth ? new THREE.BoxGeometry(r * 2, l, depth) : new THREE.CylinderGeometry(r, r, l, 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  const mid = start.lerp(end, 0.5);
  geo(g.translate(mid.x, mid.y, mid.z));
}
buildCathedral(scene, { box, solid, geo, beam, collider, pool() {} }, () => 0.5);

const ray = new THREE.Raycaster(), from = new THREE.Vector3(), dir = new THREE.Vector3();
// Distance the chest is behind the first drawn surface met on the way in along `into`.
function buried(pos, into) {
  dir.set(...into);
  from.copy(pos).addScaledVector(dir, -3);
  from.y += 1.1;
  ray.set(from, dir);
  const hit = ray.intersectObject(solids)[0];
  return hit ? Math.max(0, 3 - hit.distance) : 0;
}
const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
function spawn(at, vel) {
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(scene, new THREE.PerspectiveCamera(), dom, { colliders });
  player.object.position.set(...at);
  player.velocity.set(...vel);
  return player;
}

let failed = false;
function report(name, ok, text) { failed ||= !ok; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${text}`); }

// Hold W (north, -z) or S (south) into the stone; W also climbs.
for (const [name, x, y, z, rise, into = -1] of [
  ['tower corner buttress', 15.1, 26, 17.6, 4],
  ['tower front shaft', 11.6, 26, 17.6, 4],
  ['facade pier', 5.6, 13, 16.6, 4],
  ['door jamb', 4.4, 3, 16.2, 0],
  ['side buttress', 15.45, 12, -2.6, 4],
  ['spire', 11.6, 42, 17, 5],
  ['tower corner, nave side', 15.1, 28, 6.2, 0, 1],
]) {
  const player = spawn([x, y, z], [0, 0, 4 * into]);
  const pos = player.object.position;
  let deepest = 0, clung = false, top = y;
  key('keydown', into < 0 ? 'KeyW' : 'KeyS');
  for (let i = 0; i < 150; i++) {
    player.update(1 / 60);
    clung ||= player.getNetworkState().cl;
    top = Math.max(top, pos.y);
    deepest = Math.max(deepest, buried(pos, [0, 0, into]));
  }
  report(name, deepest < 0.05 && top - y >= rise, `sinks ${deepest.toFixed(2)} m, clung ${clung}, climbed ${(top - y).toFixed(1)} m, ends ${pos.toArray().map((n) => n.toFixed(1))}`);
}

// Drop on the roof pitch: feet should rest on the copper.
for (const x of [1, 4, 7, 10, 13, -5.5]) {
  const player = spawn([x, 36, -10], [0, 0, 0]);
  for (let i = 0; i < 150; i++) player.update(1 / 60);
  const pos = player.object.position;
  const gap = pos.y - (32.64 - 0.6 * Math.abs(pos.x));
  report(`roof at x ${x}`, Math.abs(gap) < 0.35, `feet ${gap.toFixed(2)} m above the copper`);
}
// Walk up the pitch from the west side (D = +x with the default camera).
{
  const player = spawn([-12, 27, -10], [0, 0, 0]);
  for (let i = 0; i < 60; i++) player.update(1 / 60);
  key('keydown', 'KeyD');
  let peak = 0;
  for (let i = 0; i < 180; i++) { player.update(1 / 60); peak = Math.max(peak, player.object.position.y); }
  report('walk up roof', peak > 31.5, `reached y ${peak.toFixed(1)}`);
}
process.exit(failed ? 1 : 0);
