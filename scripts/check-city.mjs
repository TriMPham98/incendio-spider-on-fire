import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCity } from '../src/world/city.js';
import { drive, phase } from '../src/world/city/traffic.js';
import { streetLampPositions } from '../src/world/city/plaza.js';
import { WORLD } from '../src/world/config.js';

// Exercise the actual generated lane layout and geometry without a GPU.
globalThis.document = {
  createElement() {
    const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    const ctx = new Proxy({
      getImageData: (x, y, w, h) => pixels(w, h),
      createImageData: pixels,
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      measureText: () => ({ width: 20 }),
    }, { get: (obj, key) => obj[key] ?? (() => {}) });
    return ctx.canvas = { getContext: () => ctx };
  },
};
const scene = new THREE.Scene();
const city = createCity(scene);
// Reserve the full lantern width up the whole post, including at awning height.
const crates = scene.getObjectByName('Sidewalk crates');
const matrix = new THREE.Matrix4();
const obstacles = [...city.colliders];
for (let i = 0; i < crates.count; i++) {
  crates.getMatrixAt(i, matrix);
  obstacles.push(new THREE.Box3().setFromBufferAttribute(crates.geometry.attributes.position).applyMatrix4(matrix));
}
const lamps = [...streetLampPositions()];
assert.equal(lamps.length, 120);
for (const [x, z] of lamps) {
  const lamp = new THREE.Box3(new THREE.Vector3(x - 0.51, 0.19, z - 0.51), new THREE.Vector3(x + 0.51, 7.13, z + 0.51));
  assert(!obstacles.some(box => box.intersectsBox(lamp)), `streetlight obstructed at ${x}, ${z}`);
}

const player = { object: new THREE.Object3D(), velocity: new THREE.Vector3(), combat: {} };
city.update(1/60, player, 0);
assert.equal(city.poles.filter(p => !p.bar).length, lamps.length);
assert.equal(city.poles.filter(p => p.bar).length, 16);
for (const car of city.trafficCars.filter(c => c.moving)) {
  const center = car.roof.getCenter(new THREE.Vector3());
  assert(Math.abs(center[car.axis] - car.coord) < 1e-5);
  assert.equal(car.roof.vehicle, car);
  assert(!city.colliders.includes(car.roof));
}
for (const fps of [15, 30, 60]) checkTraffic(fps);

function checkTraffic(fps) {
  const cars = city.trafficCars.map(car => ({ ...car }));
  let stops = 0, departures = 0, longestWait = 0, travel = 0, boxStops = 0;
  for (let frame = 1; frame <= fps * 360; frame++) {
    const t = frame / fps + 1/60;
    assert(phase('x', t) === 2 || phase('z', t) === 2);
    drive(cars, 1/fps, t);
    for (const c of cars) {
      if (!c.moving) continue;
      const gap = (cars[c.leader].coord - c.coord) * c.dir;
      assert((gap + 400) % 400 >= 6.49);
      travel += c.speed / fps;
      c.held = c.speed < 0.5 ? (c.held ?? 0) + 1 / fps : 0;
      longestWait = Math.max(longestWait, c.held);
      if (c.speed === 0 && !c.stopped) {
        if (WORLD.streets.some(s => Math.abs(s - c.coord) < 9)) boxStops++;
        c.stopped = true;
        stops++;
      }
      if (c.speed > 1 && c.stopped) {
        c.stopped = false;
        departures++;
      }
      for (const cross of WORLD.streets) {
        const distance = (cross - c.coord) * c.dir;
        if (distance < 16.99 && distance + c.speed / fps >= 16.99)
          assert.notEqual(phase(c.axis, t), 2, 'ran a red light');
      }
      if (c.axis === 'x') {
        for (const other of cars) {
          if (other.axis === 'z' && other.moving)
            assert(Math.abs(other.coord - c.fixed) > 3.2 || Math.abs(c.coord - other.fixed) > 3.2, 'cross traffic collision');
        }
      }
    }
  }
  // Uneven traffic: nobody shares a pace, and bunches leave open road behind them.
  const gaps = cars.filter(c => c.moving).map(c => ((cars[c.leader].coord - c.coord) * c.dir + 400) % 400);
  assert(Math.min(...gaps) < 10 && Math.max(...gaps) > 50, 'evenly spaced traffic');
  assert(longestWait < 120, 'gridlock');
  console.log({ moving: gaps.length, longestWait: Math.round(longestWait), meanSpeed: +(travel / (gaps.length * 360)).toFixed(2), boxStops });
  assert(stops > 100 && departures > 100);
  console.log({ fps, stops, departures });
}
