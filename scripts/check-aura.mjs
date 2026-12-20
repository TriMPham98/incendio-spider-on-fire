// Regression check for close calls in traffic: which passes count, and when the warning comes.
// Usage: node scripts/check-aura.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createNearMiss } from '../src/player/nearMiss.js';
import { JUMP_TRICKS, JUMP_PROFILES } from '../src/player/jumpData.js';

// A car drives up the z axis at `speed` past a hero standing `side` metres from its centre line.
function pass({ side, speed = 10, y = 0, enabled = true, hidden = false, vel = [0, 0, 0], fps = 60, laps = 1 }) {
  const pos = new THREE.Vector3(side, y, 0), v = new THREE.Vector3(...vel);
  const car = { axis: 'z', dir: 1, moving: true, hidden, speed, x: 0, z: -25, roof: new THREE.Box3() };
  const log = [];
  let t = 0;
  const watch = createNearMiss({
    pos, vel: v, cars: [car],
    onWarn: () => log.push({ what: 'warn', z: car.z }),
    onPass: (c, gap) => { assert.equal(c, car); log.push({ what: 'pass', gap }); },
  });
  for (let lap = 0; lap < laps; lap++) {
    car.z = -25;
    for (let i = 0; i < fps * 5; i++, t += 1 / fps) {
      car.z += speed / fps;
      pos.addScaledVector(v, 1 / fps);
      car.roof.min.set(-0.94, 0, car.z - 2.22);
      car.roof.max.set(0.94, 1.5, car.z + 2.22);
      watch.update(1 / fps, enabled);
    }
  }
  return log;
}
const kinds = (o) => pass(o).map(e => e.what).join(',');

for (const fps of [30, 60, 144]) {
  const log = pass({ side: 2, fps });
  assert.deepEqual(log.map(e => e.what), ['warn', 'pass'], 'close pass at ' + fps + ' fps');
  assert(log[0].z < -2.2, 'the warning comes before the bumper does');
  assert(Math.abs(log[1].gap - 1.06) < 0.02);
}
assert.equal(kinds({ side: 4 }), '', 'a car in the next lane is ordinary traffic');
assert.equal(kinds({ side: 2, speed: 5 }), '', 'a crawling car scares nobody');
assert.equal(kinds({ side: 2, y: 8 }), '', 'high overhead');
assert.equal(kinds({ side: 0.5, y: 2 }), 'warn,pass', 'skimming the roof');
assert.equal(kinds({ side: 1.2 }), 'warn', 'a bump is not a miss');
assert.equal(kinds({ side: 2, enabled: false }), '', 'not while riding');
assert.equal(kinds({ side: 2, hidden: true }), '', 'not a car that is not drawn');
assert.equal(kinds({ side: 2, laps: 2 }), 'warn,pass', 'the same car does not count twice in a row');
console.log('ok  close calls in traffic');

for (const [id, profile] of Object.entries(JUMP_PROFILES)) {
  const pool = profile.manualTricks;
  assert.equal(new Set(pool).size, 4, id + ' needs a trick for each direction');
  for (const trick of pool) assert.equal(JUMP_TRICKS[trick]?.char, id, trick);
}
console.log('ok  four directional tricks for every hero');
