// Exercise the real player against the fountain without a renderer.
import assert from 'node:assert/strict';
import { fountain } from '../src/world/city/fountain.js';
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
const { createPlayer } = await import('../src/player/player.js');
const colliders = [new THREE.Box3(new THREE.Vector3(-99, -1, -99), new THREE.Vector3(99, 0.18, 99))];
const scene = new THREE.Scene();
const collider = (x, y, z, w, h, d) => {
  const b = new THREE.Box3(new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2));
  colliders.push(b);
  return b;
};
const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
function spawn(at, vel) {
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(scene, new THREE.PerspectiveCamera(), dom, { colliders });
  player.object.position.set(...at);
  player.velocity.set(...vel);
  return player;
}

const update = fountain(scene, () => {}, collider);
const hits = scene.children.find(m => m.isPoints && m.material.uniforms.impacts).material.uniforms.impacts.value;
let time = 0;
function tick(player, frames) {
  for (let i = 0; i < frames; i++) {
    player.update(1 / 60);
    update(time += 1 / 60, 0, [player.object.position]);
  }
}

const player = spawn([2.4, 2, 31], [0, -4, 0]);
tick(player, 60);
assert.equal(player.object.position.y, 0.47);
assert.ok(hits[0].w > 0.7);
tick(player, 60);
assert.equal(hits[1].w, 0, 'standing still must not send repeated splashes');
key('keydown', 'Space');
tick(player, 4);
key('keyup', 'Space');
tick(player, 12);
assert.ok(player.object.position.y > 1);
assert.ok(hits[1].w > 0, 'jump should displace water');

for (const x of [-2.3, 2.3]) {
  const walker = spawn([x, 0.18, 37], [0, 0, 0]);
  tick(walker, 10);
  key('keydown', 'KeyW');
  let wet = 0;
  for (let i = 0; i < 240; i++) {
    tick(walker, 1);
    const { y, z } = walker.object.position;
    if (y === 0.47 && Math.abs(z - 31) < 2) wet++;
    if (z < 25) break;
  }
  assert.ok(wet > 40, 'feet should reach the bed and slow to a wade');
  assert.ok(walker.object.position.z < 25, 'walk back over the rim');
  assert.ok(hits.filter(hit => hit.x === x).length >= 2);
}
const onRim = spawn([0, 1.25, 34.9], [0, 0, 0]);
tick(onRim, 45);
assert.equal(onRim.object.position.y, 0.96);
const onBowl = spawn([0, 4, 31], [0, 0, 0]);
tick(onBowl, 45);
assert.equal(onBowl.object.position.y, 3.25);
console.log('ok   fountain entry, wading, jump, splash and exit');
