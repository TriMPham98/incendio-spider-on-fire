import * as THREE from 'three';
import { WORLD } from '../config.js';

// Each direction gets 12 seconds of green, 3 amber and a 3-second clearance.
export function phase(axis, time) {
  const t = (time + (axis === 'x' ? 18 : 0)) % 36;
  return t < 12 ? 0 : t < 15 ? 1 : 2;
}

export function signals(scene, lenses) {
  const mesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.176, 0.176, 0.09, 12).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial(),
    lenses.length,
  );
  const matrix = new THREE.Matrix4();
  lenses.forEach(({ x, y, z, angle }, i) => mesh.setMatrixAt(i, matrix.makeRotationY(angle).setPosition(x, y, z)));
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  const colors = [0x29fda7, 0xffae19, 0xff1936].map(hex => new THREE.Color(hex).multiplyScalar(2.4));
  const off = new THREE.Color(0x292534);
  let previous;
  function update(t) {
    const state = phase('x', t) * 3 + phase('z', t);
    if (state === previous) return;
    previous = state;
    lenses.forEach(({ axis, index }, i) => mesh.setColorAt(i, phase(axis, t) === index ? colors[index] : off));
    mesh.instanceColor.needsUpdate = true;
  }
  update(0);
  return update;
}

// Lanes wrap out of view. Plan all velocities before advancing any positions.
export function drive(cars, dt, time) {
  for (const c of cars) {
    if (!c.moving) continue;
    const span = c.maxC - c.minC;
    const ahead = cars[c.leader];
    const gap = ((ahead.coord - c.coord) * c.dir + span) % span - 6.5;
    let target = Math.min(c.cruise, Math.sqrt(ahead.speed ** 2 + 7 * Math.max(0, gap - c.speed * .55)));
    let limit = gap;
    const light = phase(c.axis, time);
    if (light !== 0) {
      for (const crossing of WORLD.streets) {
        const distance = (crossing - c.coord) * c.dir - 17;
        // Cars already committed when amber begins must clear the intersection.
        if (distance < -0.001 || (light === 1 && distance < c.speed ** 2 / 9)) continue;
        limit = Math.min(limit, distance);
        target = Math.min(target, Math.sqrt(7 * Math.max(0, distance)));
      }
    }
    c.next = Math.max(0, Math.min(limit / dt, c.speed + 2.5 * dt, Math.max(c.speed - 4.5 * dt, target)));
    c.braking = c.next < c.speed - .001 || c.next < .3;
  }
  for (const c of cars) {
    if (!c.moving) continue;
    c.speed = c.next;
    c.coord += c.dir * c.speed * dt;
    if (c.coord > c.maxC) c.coord -= c.maxC - c.minC;
    if (c.coord < c.minC) c.coord += c.maxC - c.minC;
  }
}
