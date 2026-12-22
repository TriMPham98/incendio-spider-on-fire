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

// Keep each driver's lateral position fixed except on a committed turn.
export const laneDrift = c => (c.shift || 0) + c.offset;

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
    const dx = h.x - c.x, dz = h.z - c.z;
    const side = c.curve ? dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw) : c.axis === 'x' ? dz : dx;
    if (Math.abs(side) > halfW) continue;
    const along = c.curve ? dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw) : (c.axis === 'x' ? dx : dz) * c.dir;
    const ahead = along - halfL - HERO_CLEAR;
    if (ahead > -1.4 && ahead < LOOK_AHEAD) nearest = Math.min(nearest, Math.max(0, ahead));
  }
  return nearest;
}

// Dashed lines are 6 m from the centre. Require the whole car to be
// beyond the stripe, including the driver's individual offset.
const rightSide = c => c.axis === 'z' ? -c.dir : c.dir;
function inRightLane(c) {
  return (c.fixed + laneDrift(c) - c.street) * rightSide(c) >= 7.1;
}

// Decide once, before signalling. A queue at the exit can otherwise pin
// the whole approach behind a driver waiting for room around the corner.
function canPlanTurn(cars, c, crossing) {
  const axis = c.axis === 'x' ? 'z' : 'x';
  const dir = rightSide(c);
  for (const a of cars) {
    if (!a.moving || a.patrol || a.axis !== axis || a.street !== crossing || a.dir !== dir) continue;
    const past = (a.coord - c.street) * dir;
    if (past >= 0 && past < 32 && a.speed < 4) return false;
  }
  return true;
}

// Splice a turning driver into the destination queue only when both gaps are clear.
// The simulation reserves the exit immediately. Rendering follows a curved path to it.
function turnRight(cars, c, i, crossing) {
  if (!inRightLane(c)) return;
  const axis = c.axis === 'x' ? 'z' : 'x';
  const dir = rightSide(c);
  const start = c.street + dir * 6.5;
  let front = -1, back = -1, nearest = Infinity, behind = Infinity;
  for (let j = 0; j < cars.length; j++) {
    const a = cars[j];
    if (!a.moving || a.patrol || a.axis !== axis || a.street !== crossing || a.dir !== dir) continue;
    const span = a.maxC - a.minC;
    const d = ((a.coord - start) * dir + span) % span;
    if (d < nearest) { nearest = d; front = j; }
    if (span - d < behind) { behind = span - d; back = j; }
  }
  // Reserve the five metres of curve travel plus following clearance.
  if (nearest < 12 || behind < 15 || front < 0 || back < 0 || cars[back].leader !== front) return;
  const tail = cars.find(a => a.moving && a.leader === i);
  if (!tail || tail === c) return;
  tail.leader = c.leader;
  cars[back].leader = i;
  c.leader = front;
  const lane = cars[front];
  c.curve = { start, from: c.coord, lateral: c.fixed + laneDrift(c) };
  Object.assign(c, { axis, dir, street: crossing, fixed: lane.fixed, coord: start,
    minC: lane.minC, maxC: lane.maxC, through: null, shift: 0, slope: 0, light: null, turnAt: null, plannedAt: null });
}

export function roadPose(c, p) {
  const alongX = c.axis === 'x';
  const side = alongX ? 'z' : 'x';
  p[c.axis] = c.coord;
  p[side] = c.fixed + (c.moving ? laneDrift(c) : 0);
  let yaw = alongX ? c.dir * Math.PI / 2 : c.dir > 0 ? 0 : Math.PI;
  if (c.curve) {
    const { start, from, lateral } = c.curve;
    const u = Math.min(1, (c.coord - start) * c.dir / 5);
    const v = 1 - u;
    p[side] += (from - p[side]) * v * v;
    p[c.axis] = lateral + (start + 5 * c.dir - lateral) * u * u;
    yaw += Math.atan2(v, u);
  } else if (c.moving) {
    yaw += (alongX ? -1 : 1) * c.dir * Math.atan(c.slope || 0);
  }
  return yaw;
}

// A pair of patrol cars shares an independent queue in the avenue's outer lane.
// They stay in that lane even when the inner queue clears.
export function makePatrol(cars) {
  const lane = [];
  cars.forEach((c, i) => {
    if (c.axis === 'z' && c.moving && c.dir === 1 && c.street === WORLD.streets[0]) lane.push(i);
  });
  if (lane.length < 6) return;
  const pair = [lane[1], lane[Math.floor(lane.length / 2) + 1]];
  for (const i of pair) {
    const car = cars[i];
    cars.find(a => a.leader === i).leader = car.leader;
    Object.assign(car, { patrol: true, kind: 'police', isTaxi: false, cruise: 14,
      color: 0x17223b, size: [1,1,1], shift: -4.6 });
  }
  cars[pair[0]].leader = pair[1];
  cars[pair[1]].leader = pair[0];
}

// Clear the last parked vehicle before moving across. Follow a fixed path
// by distance, so braking, waiting and restarting cannot change lanes.
const MERGE_START = 24, TURN_START = 10;
function steer(c) {
  c.signal = c.curve || c.turnAt != null ? 1 : 0;
  if (c.turnAt == null) return;
  const length = MERGE_START - TURN_START;
  const u = THREE.MathUtils.clamp((MERGE_START - (c.turnAt - c.coord) * c.dir) / length, 0, 1);
  const shift = rightSide(c) * 4.6;
  c.shift = shift * u * u * (3 - 2 * u);
  c.slope = shift * 6 * u * (1 - u) / length;
}

export function drive(cars, dt, time, heroes = null) {
  occupied.clear();
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    if (!c.moving || !c.kind) continue;
    if (c.curve && (c.coord - c.curve.start) * c.dir >= 5) c.curve = null;
    c.heroDistance = heroAhead(c, heroes);
    c.yieldTime = c.heroDistance < LOOK_AHEAD ? .55 : Math.max(0, (c.yieldTime || 0) - dt);
    if (c.curve || c.yieldTime > 0 || c.tied > 0 || c.kind === 'bus' || c.kind === 'police') continue;
    if (c.turnAt == null) {
      // Signal before moving. Keep the outer patrol lane clear, and never
      // leave an empty queue behind when changing streets.
      if (c.leader === i || cars[c.leader].leader === i || (c.axis === 'z' && c.dir === 1 && c.street === WORLD.streets[0])) continue;
      for (const cross of WORLD.streets) {
        const d = (cross - c.coord) * c.dir;
        if (d < MERGE_START || d > 32) continue;
        if (c.plannedAt === cross) break;
        c.plannedAt = cross;
        if ((i + Math.floor(time / 36) + Number(cross > 0)) % 6 === 0 && canPlanTurn(cars, c, cross)) c.turnAt = cross;
        break;
      }
    } else if ((c.turnAt - c.coord) * c.dir <= TURN_START + .001) {
      turnRight(cars, c, i, c.turnAt);
    }
  }
  for (const c of cars) {
    if (!c.moving || c.curve || c.turnAt != null) continue; // right turns stay outside the through lanes
    for (const crossing of WORLD.streets) {
      const d = (crossing - c.coord) * c.dir;
      if (d > -7 && d < STOP_LINE - 0.01) occupied.add(boxKey(c.axis, c.street, crossing));
    }
  }
  for (const c of cars) {
    if (!c.moving) continue;
    const ahead = cars[c.leader];
    const gap = gapTo(c, ahead);
    const minGap = Math.max(MIN_GAP, 2.22 * ((c.size?.[2] ?? 1) + (ahead.size?.[2] ?? 1)) + .45);
    const cruise = c.cruise * (1 + 0.07 * Math.sin(time * 0.23 + c.mood));
    const follow = Math.max(0, gap - c.space - c.speed * c.headway);
    let target = Math.min(cruise, Math.sqrt(ahead.speed ** 2 + 7 * follow));
    let limit = gap - minGap;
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
      if (light !== 0 && c.through === crossing) continue;
      const cross = boxKey(c.axis === 'x' ? 'z' : 'x', crossing, c.street);
      if (light === 0 && !occupied.has(cross) && (tooClose || exitClear(cars, c, toCentre))) continue;
      limit = Math.min(limit, distance);
      target = Math.min(target, Math.sqrt(7 * Math.max(0, distance)));
    }
    const hero = c.kind ? c.heroDistance : heroAhead(c, heroes);
    if (c.kind) {
      if (c.curve || c.turnAt != null) target = Math.min(target, 6);
      if (c.turnAt != null) {
        // If the receiving lane is blocked, hold at the corner until the
        // queue splice succeeds. Never swerve back into through traffic.
        limit = Math.min(limit, (c.turnAt - c.coord) * c.dir - TURN_START);
      }
      if (c.tied > 0) {
        c.tied = Math.max(0, c.tied - dt);
        target = 0;
      }
      if (c.panic > 0) {
        c.panic -= dt;
        target = Math.min(target, 2);
      }
      if (hero < 12 && !c.warned) c.flash = 0.72;
      c.warned = hero < 12;
    }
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
    const decel = c.tied > 0 ? 18 : hero < 10 || c.panic > 0 ? 10 : 4.5;
    c.next = Math.max(0, Math.min(limit / dt, c.speed + c.accel * dt, Math.max(c.speed - decel * dt, target)));
    // Easing off the throttle is not braking.
    c.braking = c.next < c.speed - 0.7 * dt || c.next < 0.3;
  }
  for (const c of cars) {
    if (!c.moving) continue;
    c.speed = c.next;
    // Advance by road distance, including the longer arc through a corner.
    let travel = c.speed * dt;
    if (c.curve) {
      const u = (c.coord - c.curve.start) * c.dir / 5;
      const a = (c.curve.from - c.fixed) * (1 - u);
      const b = (c.curve.start + 5 * c.dir - c.curve.lateral) * u;
      travel *= 2.5 / Math.hypot(a, b);
    }
    c.coord += c.dir * travel;
    if (c.coord > c.maxC) c.coord -= c.maxC - c.minC;
    if (c.coord < c.minC) c.coord += c.maxC - c.minC;
    if (c.kind) steer(c);
  }
}

// Let queues form before anyone sees the street. Whole signal cycles, so play starts at time 0.
export function settle(cars) {
  for (let step = 0; step < 108 * 15; step++) drive(cars, 1 / 15, step / 15);
}
