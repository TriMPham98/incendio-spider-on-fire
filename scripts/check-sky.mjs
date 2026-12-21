// The helicopter must never fly through a building, and no beam of light may come out the far side of one.
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.document = {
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
const { beamOccluders, buildMidtownBackdrop } = await import('../src/world/environment.js');
const { createSkyTraffic, patrol, ROOFTOP_LIGHTS } = await import('../src/world/city/skyTraffic.js');

const scene = new THREE.Scene();
const { colliders } = createCity(scene);
const backdrop = new THREE.Scene();
const towers = buildMidtownBackdrop(backdrop);
assert.equal(backdrop.children.length, 1, 'keep the skyline batched');
const [skyline] = backdrop.children;
assert.ok(skyline.isMesh && !Array.isArray(skyline.material), 'one skyline material');
assert.ok(skyline.geometry.index.count / 3 <= 6000, 'keep the distant skyline under 6k triangles');
scene.add(skyline);
const solids = [...colliders, ...towers];

const p = new THREE.Vector3();
let gap = Infinity;
for (let t = 0; t < 1800; t += 0.25) {
  patrol(t, p);
  for (const box of solids) gap = Math.min(gap, box.distanceToPoint(p));
}
console.log(`helicopter clears every building by ${gap.toFixed(1)} m`);
assert(gap > 9, 'the helicopter flies into a building'); // it is 7.3 m from the middle to the tail

for (const { at } of ROOFTOP_LIGHTS) {
  p.fromArray(at);
  assert(colliders.some((b) => Math.abs(b.max.y - p.y) < 0.6 && p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z), `searchlight at ${at} is not on a roof`);
  p.y += 1.8;
  assert(!colliders.some((b) => b.containsPoint(p)), `searchlight at ${at} is inside a building`);
}

const sky = createSkyTraffic(scene);
const grid = beamOccluders(colliders, towers);
sky.setOccluders(grid);
const beams = [];
scene.traverse((o) => { if (o.geometry?.attributes.reach) beams.push(o); });
assert.equal(beams.length, 4);
const a = new THREE.Vector3(), b = new THREE.Vector3();
let cut = 0, spent = 0, frames = 0;
const near = [], probe = new THREE.Box3();
for (let t = 0; t < 300; t += 0.5) {
  const start = performance.now();
  sky.update(0.5, 0);
  spent += performance.now() - start; frames++;
  for (const { geometry: { attributes: { position, reach } }, matrixWorld } of beams) {
    for (let i = 0; i < position.count; i += 2) {
      a.fromBufferAttribute(position, i).applyMatrix4(matrixWorld);
      b.fromBufferAttribute(position, i + 1).applyMatrix4(matrixWorld);
      if (reach.getX(i + 1) < 1) cut++;
      for (let k = 1; k < 10; k++) {
        p.lerpVectors(a, b, k / 10);
        for (const box of grid.queryAABB(probe.set(p, p), near)) assert(!box.containsPoint(p), `light inside a building at ${p.toArray().map((v) => v.toFixed(1))}, ${t} s`);
      }
    }
  }
}
assert(cut > 1000, 'no beam ever met a building');
console.log(`ok  beams stop at walls, ${(spent / frames).toFixed(2)} ms a frame`);
