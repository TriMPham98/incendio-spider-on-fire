// Change direction on a wall with the real skinned heroes: the forearms and hands have to stay clear
// of the head and trunk, and the waist must not fold.
// Usage: npm run check:crawlturn [hero]
import { readFile } from 'node:fs/promises';

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
globalThis.ProgressEvent ??= class extends Event {};
globalThis.Request = class extends Request {
  constructor(url, init) { super(new URL(url, 'https://local.invalid'), init); }
};
const originalFetch = fetch;
globalThis.fetch = async (request) => {
  const url = new URL(request.url ?? request);
  if (url.protocol === 'blob:') return originalFetch(request);
  return new Response(await readFile(new URL('../public' + url.pathname, import.meta.url)));
};
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };

// head, chest, waist, then forearm and hand of each side
const BONES = {
  miles: [/^headx/, /^spine_03x/, /^spine_01x/, /^forearm_stretchl_\d+$/, /^handl_/, /^forearm_stretchr_\d+$/, /^handr_/],
  gwen: [/_Head_/, /_Spine2_/, /_Spine_/, /_L_Forearm_/, /_L_Hand_/, /_R_Forearm_/, /_R_Hand_/],
  peter: [/^Head_/, /^Spine2/, /^Spine_/, /^LeftForeArm/, /^LeftHand_/, /^RightForeArm/, /^RightHand_/],
  noir: [/^head$/, /^spine003$/, /^spine$/, /^forearmL$/, /^handL$/, /^forearmR$/, /^handR$/],
  prowler: [/^Head$/, /^Spine2$/, /^Spine$/, /^LeftForeArm$/, /^LeftHand$/, /^RightForeArm$/, /^RightHand$/],
};
const back = (a, b, frames) => Array.from({ length: 8 }, (_, i) => [i % 2 ? b : a, frames + (i * 3) % 7]);
const RUNS = {
  'A/D held': back('KeyA', 'KeyD', 60), 'A/D': back('KeyA', 'KeyD', 30), 'A/D tapped': back('KeyA', 'KeyD', 14),
  'A/D with pauses': back('KeyA', 'KeyD', 14).flatMap((step) => [step, [null, 12]]),
  'W held': [['KeyW', 150]], 'W/S': back('KeyW', 'KeyS', 40), 'W/D': back('KeyW', 'KeyD', 30),
};

const line = new THREE.Line3(), on = new THREE.Vector3(), at = new THREE.Vector3();
function gap(a, b, c, d) { // from segment ab to segment cd
  let least = Infinity;
  line.set(c, d);
  for (let i = 0; i <= 8; i++) least = Math.min(least, line.closestPointToPoint(at.lerpVectors(a, b, i / 8), true, on).distanceTo(at));
  return least;
}

let failed = 0;
function check(name, value, min, max) {
  const ok = value >= min && value <= max;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value.toFixed(3)} (want ${min} to ${max})`);
}

const only = process.argv[2];
for (const [id, names] of Object.entries(BONES)) {
  if (only && id !== only) continue;
  for (const t in listeners) listeners[t].length = 0;
  const wall = new THREE.Box3(new THREE.Vector3(-90, 0, -20), new THREE.Vector3(90, 180, 0));
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders: [wall] });
  player.setCharacter(id);
  await player.whenCharacterReady();
  const all = [];
  player.object.traverse((o) => { if (o.isBone) all.push(o); });
  const bones = names.map((re) => all.find((b) => re.test(b.name)));
  if (bones.some((b) => !b)) throw new Error(id + ' is missing a bone');
  const p = bones.map(() => new THREE.Vector3()), crown = new THREE.Vector3(), tip = new THREE.Vector3(), up = new THREE.Vector3();
  player.object.position.set(0, 90, 0.5);
  player.velocity.set(0, 0, -3);
  key('keydown', 'KeyW');
  for (let i = 0; i < 20; i++) player.update(1 / 60);
  key('keyup', 'KeyW');
  for (let i = 0; i < 60; i++) player.update(1 / 60);
  for (const [name, steps] of Object.entries(RUNS)) {
    let head = Infinity, trunk = Infinity, bend = 0, wing = 0, n = 0;
    for (const [k, frames] of steps) {
      if (k) key('keydown', k);
      for (let i = 0; i < frames; i++) {
        player.update(1 / 60);
        player.object.updateMatrixWorld(true);
        bones.forEach((b, j) => b.getWorldPosition(p[j]));
        crown.subVectors(p[0], p[1]).normalize().multiplyScalar(0.12).add(p[0]);
        for (const j of [3, 5]) {
          tip.subVectors(p[j + 1], p[j]).normalize().multiplyScalar(0.1).add(p[j + 1]);
          head = Math.min(head, gap(p[j], tip, p[0], crown));
          trunk = Math.min(trunk, gap(p[j], tip, p[1], p[2]));
        }
        const roll = player.object.children[0].rotation.z; // facing the wall, +roll leans toward +X
        up.set(Math.sin(roll), Math.cos(roll), 0);
        at.subVectors(p[1], p[2]).setZ(0);
        bend = Math.max(bend, at.angleTo(up));
        // how far the elbows stand out past the shoulders, across the body
        for (const j of [3, 5]) {
          let arm = bones[j].parent;
          while (arm.getWorldPosition(at).distanceTo(p[j]) < 0.12) arm = arm.parent;
          tip.set(Math.cos(roll), -Math.sin(roll), 0);
          const side = Math.sign(on.subVectors(at, p[1]).dot(tip));
          wing += side * on.subVectors(p[j], at).dot(tip); n++;
        }
      }
      if (k) key('keyup', k);
    }
    check(`${id} ${name}: forearm to head (m)`, head, 0.16, 2);
    check(`${id} ${name}: forearm to spine (m)`, trunk, 0.16, 2);
    if (name === 'W held') check(`${id} ${name}: elbows out past the shoulders, on average (m)`, wing / n, 0, 0.16);
    check(`${id} ${name}: sideways bend at the waist (rad)`, bend, 0, 0.3);
  }
}
process.exit(failed ? 1 : 0);
