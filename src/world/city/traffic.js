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

const MIN_GAP = 6.5; // centre to centre, never closer
const STOP_LINE = 17; // car centre to intersection centre when waiting
const EXIT = 16; // car centre beyond the far crosswalk

// A lane of drivers who each keep their own pace, following distance and place in the lane.
export function laneCars(cars, random, { axis, street, side, minC, maxC, dir, count }) {
  const first = cars.length;
  const between = (a, b) => a + random() * (b - a);
  // Share the spare road unevenly, so cars come in bunches with open stretches between them.
  const shares = Array.from({ length: count }, () => random() ** 3 + 0.02);
  const spare = (maxC - minC - count * (MIN_GAP + 2)) / shares.reduce((a, b) => a + b);
  let coord = minC;
  for (let i = 0; i < count; i++) {
    const cruise = between(7.2, 11);
    cars.push({
      axis,
      street,
      fixed: street + side,
      coord,
      minC,
      maxC,
      dir,
      cruise,
      speed: cruise * 0.7,
      accel: between(1.8, 3.1),
      headway: between(0.45, 1.05),
      space: MIN_GAP + between(0.1, 2),
      react: between(0.15, 0.9),
      wait: 0,
      offset: between(-0.24, 0.24),
      mood: between(0, Math.PI * 2),
      leader: first + ((i + dir + count) % count),
      moving: true,
    });
    coord += MIN_GAP + 2 + shares[i] * spare;
  }
}

// Sideways place in the lane. Depends on the road, not the clock, so a stopped car stays put.
export const laneDrift = (c) => c.offset + 0.12 * Math.sin(c.coord * 0.045 + c.mood);

const gapTo = (c, ahead) => {
  const span = c.maxC - c.minC;
  return ((ahead.coord - c.coord) * c.dir + span) % span;
};

// Whether the queue past an intersection leaves this car somewhere to stop clear of it.
function exitClear(cars, c, toCentre) {
  let ahead = cars[c.leader];
  for (let queued = 1; ahead !== c; queued++) {
    const past = gapTo(c, ahead) - toCentre;
    if (past > 90) return true;
    if (past > -STOP_LINE && ahead.speed < 1.5) return past - queued * 7.6 >= EXIT;
    ahead = cars[ahead.leader];
  }
  return true;
}

const occupied = new Set();
const boxKey = (axis, street, crossing) => (axis === 'x' ? `x${crossing},${street}` : `z${street},${crossing}`);

// Lanes wrap out of view. Plan all velocities before advancing any positions.
// A driver stops short of a hero standing in the lane rather than pushing through them.
const LOOK_AHEAD = 22, HERO_CLEAR = 0.75;
function heroAhead(c, heroes) {
  if (c.x === undefined || !heroes) return Infinity;
  const halfW = 0.94 * c.size[0] + HERO_CLEAR, halfL = 2.22 * c.size[2];
  let nearest = Infinity;
  for (const h of heroes) {
    if (h.y > 1.6) continue; // over the roof, not in the way
    const side = c.axis === 'x' ? h.z - c.z : h.x - c.x;
    if (Math.abs(side) > halfW) continue;
    const ahead = ((c.axis === 'x' ? h.x : h.z) - c.coord) * c.dir - halfL - HERO_CLEAR;
    if (ahead > -1.4 && ahead < LOOK_AHEAD) nearest = Math.min(nearest, Math.max(0, ahead));
  }
  return nearest;
}

export function drive(cars, dt, time, heroes = null) {
  occupied.clear();
  for (const c of cars) {
    if (!c.moving) continue;
    for (const crossing of WORLD.streets) {
      const d = (crossing - c.coord) * c.dir;
      if (d > -7 && d < STOP_LINE - 0.01) occupied.add(boxKey(c.axis, c.street, crossing));
    }
  }
  for (const c of cars) {
    if (!c.moving) continue;
    const ahead = cars[c.leader];
    const gap = gapTo(c, ahead);
    const cruise = c.cruise * (1 + 0.07 * Math.sin(time * 0.23 + c.mood));
    const follow = Math.max(0, gap - c.space - c.speed * c.headway);
    let target = Math.min(cruise, Math.sqrt(ahead.speed ** 2 + 7 * follow));
    let limit = gap - MIN_GAP;
    const light = phase(c.axis, time);
    const turnedAmber = light === 1 && c.light !== 1;
    c.light = light;
    if (light !== 1) c.through = null;
    for (const crossing of WORLD.streets) {
      const toCentre = (crossing - c.coord) * c.dir;
      const distance = toCentre - STOP_LINE;
      if (distance < -0.001 || distance > 40) continue;
      // Too close to stop comfortably: go on through. On amber that is decided once, as it changes.
      const tooClose = distance < c.speed ** 2 / 9;
      if (turnedAmber && tooClose) c.through = crossing;
      if (light === 0 ? tooClose : c.through === crossing) continue;
      const cross = boxKey(c.axis === 'x' ? 'z' : 'x', crossing, c.street);
      if (light === 0 && !occupied.has(cross) && exitClear(cars, c, toCentre)) continue;
      limit = Math.min(limit, distance);
      target = Math.min(target, Math.sqrt(7 * Math.max(0, distance)));
    }
    const hero = heroAhead(c, heroes);
    if (hero < Infinity) {
      limit = Math.min(limit, hero);
      target = Math.min(target, Math.sqrt(7 * Math.max(0, hero - 1)));
    }
    // Drivers take a moment to notice that the way ahead is open.
    if (c.speed < 0.3 && target < 0.3) target = 0;
    if (c.speed === 0 && target > 0) {
      c.wait += dt;
      if (c.wait < c.react) target = 0;
    } else c.wait = 0;
    c.next = Math.max(0, Math.min(limit / dt, c.speed + c.accel * dt, Math.max(c.speed - 4.5 * dt, target)));
    // Easing off the throttle is not braking.
    c.braking = c.next < c.speed - 0.7 * dt || c.next < 0.3;
  }
  for (const c of cars) {
    if (!c.moving) continue;
    c.speed = c.next;
    c.coord += c.dir * c.speed * dt;
    if (c.coord > c.maxC) c.coord -= c.maxC - c.minC;
    if (c.coord < c.minC) c.coord += c.maxC - c.minC;
  }
}

// Let queues form before anyone sees the street. Whole signal cycles, so play starts at time 0.
export function settle(cars) {
  for (let step = 0; step < 108 * 15; step++) drive(cars, 1 / 15, step / 15);
}
