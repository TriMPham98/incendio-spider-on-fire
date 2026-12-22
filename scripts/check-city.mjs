import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCity } from '../src/world/city.js';
import { drive, phase, roadPose } from '../src/world/city/traffic.js';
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
const camera = new THREE.PerspectiveCamera(65, 16/9, .2, 1200);
const city = createCity(scene, camera);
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
const types = new Set(city.trafficCars.map(c => c.kind));
for (const type of ['sedan','taxi','suv','bus','truck','sport','police']) assert(types.has(type));
for (const fps of [15, 30, 60]) checkTraffic(fps);

// Pin a moving vehicle far enough from junctions to verify release independently of lights.
const pinned = city.trafficCars.find(c => c.speed > 6 && Math.abs(c.coord) < 18 && !c.curve);
pinned.tied = 6;
pinned.webAnchor = new THREE.Vector3(0, 9, 0);
for (let i=0; i<60; i++) city.update(1/60, player, 0);
assert.equal(pinned.speed, 0);
assert.equal(scene.getObjectByName('Vehicle webs').count, 3);
for (let i=0; i<420; i++) city.update(1/60, player, 0);
assert.equal(scene.getObjectByName('Vehicle webs').count, 0);
assert(pinned.speed > 0, 'released driver should move again');

function checkTraffic(fps) {
  const cars = city.trafficCars.map(car => ({ ...car }));
  const approaches = new Set();
  const point = {};
  let changedLane = false;
  let stops = 0, departures = 0, longestWait = 0, travel = 0, boxStops = 0;
  for (let frame = 1; frame <= fps * 360; frame++) {
    const t = frame / fps + 1/60;
    assert(phase('x', t) === 2 || phase('z', t) === 2);
    drive(cars, 1/fps, t);
    for (const c of cars) {
      if (!c.moving) continue;
      if (c.curve) {
        const oldStreet = c.curve.start - c.dir * 6.5;
        const offset = (c.curve.lateral - oldStreet) * c.dir;
        assert(offset >= 7.1, 'right turn started inside the lane divider');
        approaches.add(c.axis + c.dir);
      }
      if (c.pendingTurn != null) {
        assert(c.turnAt === c.pendingTurn || c.curve, 'driver abandoned a planned turn');
        if (!c.curve) assert(Math.abs(c.shift) >= c.previousShift, 'driver weaved back across the lane');
      }
      c.pendingTurn = c.turnAt;
      c.previousShift = Math.abs(c.shift || 0);
      if (c.turnAt != null) {
        assert.equal(c.signal, 1);
        changedLane ||= Math.abs(c.shift) > 4;
      } else if (!c.curve) {
        roadPose(c, point);
        const side = c.axis === 'x' ? point.z : point.x;
        const expected = c.fixed + ((c.patrol ? -4.6 : 0) + c.offset);
        assert.equal(side, expected, 'through traffic drifted out of its lane');
        assert.equal(c.signal, 0);
      }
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
  assert.equal(approaches.size, 4, 'right turns from all four directions');
  assert(changedLane);
  assert(longestWait < 120, 'gridlock');
  console.log({ moving: gaps.length, longestWait: Math.round(longestWait), meanSpeed: +(travel / (gaps.length * 360)).toFixed(2), boxStops });
  assert(stops > 100 && departures > 100);
  console.log({ fps, stops, departures });
}

// A pedestrian stepping in front must prompt braking without a sudden lane change.
for (const hz of [15, 30, 60, 120]) {
  const car = { ...city.trafficCars.find(c => c.moving && c.axis === 'z' && c.dir === -1),
    kind: 'sedan', patrol: false, shift: 0, slope: 0, mood: .5, curve: null, coord: 12,
    speed: 9, cruise: 9, leader: 1, size: [1,1,1], tied: 0 };
  const leader = { coord: -35, speed: 9, moving: false, leader: 0 };
  const point = new THREE.Vector3();
  const heading = roadPose(car, point);
  const hero = new THREE.Vector3(point.x, 0, 0);
  for (let frame = 0; frame < hz * 3; frame++) {
    car.x = point.x;
    car.z = point.z;
    drive([car, leader], 1/hz, 0, [hero]);
    assert(Math.abs(roadPose(car, point) - heading) < .01);
    assert(Math.abs(point.x - hero.x) < .1);
    assert(point.z > 2.9);
  }
  assert.equal(car.speed, 0);
  for (let frame = 0; frame < hz * 3; frame++) {
    const prev = roadPose(car, point);
    drive([car, leader], 1/hz, 0);
    assert(Math.abs(roadPose(car, point) - prev) < .7 / hz);
  }
  assert(car.speed > 0 && car.shift === 0, 'resumed in another lane');
}

// Count only the interior batches. A parked car has seats and no driver.
const interiors = ['Close cabins','Close drivers','Distant cabins','Distant drivers']
  .map(name => scene.getObjectByName(name));
function inspectCabins(y, tier = 0) {
  camera.position.set(-50,y,57);
  camera.lookAt(-50,1,-30);
  city.update(0,player,tier);
  const counts = interiors.map(m => m.count);
  const triangles = interiors.reduce((n,m) => n+m.count*m.geometry.index.count/3,0);
  console.log({ y, tier, counts, triangles });
  assert(counts[0]+counts[2] < city.trafficCars.length);
  assert(counts[0]+counts[2] > counts[1]+counts[3]);
  return counts[0];
}
const close = inspectCabins(1.7);
assert(close > 0);
assert(inspectCabins(1.7,3) <= close);
assert.equal(inspectCabins(45),0);
camera.position.set(0,50,0);
camera.lookAt(0,100,0);
city.update(0,player,0);
assert(interiors.every(m => m.count === 0));
