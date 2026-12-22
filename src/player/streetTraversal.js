import { Box3, Vector3, MathUtils } from 'three';
import { BAR_RADIUS, BAR_SWEEP, MOVE } from './hero.js';
import { GRAVITY } from './physics.js';
import { VAULTS, pickVault, vaultCode } from './vaultTricks.js';
import { carCabin } from '../world/city/carShape.js';

const COMBO_TIME = 1.7; // s on foot between two cars before the run of tricks is over
const COMBO_PACE = 0.7, COMBO_TOP = 16; // m/s each linked car adds, and the most it leads to
const STANCE = 0.1, ROLL_OUT = 0.2; // s from landing on a foot to pushing off it, and from hands to feet to the push
const HOPS = [1, 1.2, 1.45, 1.75];
const LEAP_TIME = 1.25, LEAP_TOP = 27; // s in the air and m/s on the way at most
const LEAP_GAIN = 1.45; // and how much faster than the run one push can make him, on top of the speed of the car he pushes off
const LINK_FALL = 17; // m/s^2 on the way up to a roof: a little lighter than a plain jump, for the time to turn over
const VAULT_PACE = 10; // m/s he throws himself at a car with, at least: any slower and he hangs in the air
const PRESS = 0.1, PRESS_TIME = 0.08; // share of the pace given up as the weight comes onto the car, and for how long (s)
const VAULT_AIM = 1.3; // m to the side a vault may pull him, to go over the roof and not past it
const LINK_AIM = 2.2; // m to the side the flight may be bent to come down on the next roof

// The collision solver owns position. Even during a hand-supported move, an
// intervening wall can stop the body and break the grip.
export function createStreetTraversal({ pos, vel, grid, poles, trafficCars, moveBody, jumpCtrl, getCharId = () => 'peter', onVault = null, onTouch = null }) {
  const origin = new Vector3(), dir = new Vector3(), target = new Vector3();
  const grip = new Vector3(), takeoff = new Vector3();
  let reachTime = 0, spinTime = 0, tapSpin = false;
  let move = 0, elapsed = 0, duration = 0, cooldown = 0, speed = 0;
  let side = 0, radius = 0, angle = 0, rise = 0, startY = 0;
  let automatic = false, closeStart = false, sweep = 0;
  let vehicle = null, barPole = null;
  // over a car: s until the near edge, pace upward at the start and off the hands, sideways m/s until the edge
  let enterT = 0, liftV = 0, popV = 0, trick = 'speed', frame = 0;
  let riseT = 0, plantT = 0, cabinEnd = 0, bonnet = 0, touched = false; // s until a hand or foot is on the roof and until the roof ends, m down to the bonnet
  let slip = 0; // m to his left on the way up to the car
  let other = false; // this trick is off the left leg
  let overCar = null, onFoot = false; // ends on a foot on the car, ready to push off again
  const cabin = new Box3(), foot = new Vector3();
  // from one car to another in the air, and what the hands are leaving behind
  let flying = false, lastHands = 0, lastCar = null;
  const lastGrips = [new Vector3(), new Vector3()], heading = new Vector3();
  let combo = 0, comboT = 0; // cars cleared in this run, s left to reach the next
  // A release aimed at the next mast arm flies to it and catches it without
  // a second press: { p, x, y, z, sign, t }.
  let chain = null;
  let linkBox = null; // roof being vaulted
  const posts = [];
  function solidPost(x, z, low, high, r) {
    const box = new Box3(new Vector3(x - r, low, z - r), new Vector3(x + r, high, z + r));
    box.post = true;
    posts.push(box);
  }
  for (const pole of poles) {
    solidPost(pole.x, pole.z, 0, pole.top, 0.15);
    solidPost(pole.x, pole.z, pole.top, pole.bar ? 5.65 : 7.13, 0.45);
  }
  function addSolids(bounds, out) {
    for (const box of posts) if (box.intersectsBox(bounds)) out.push(box);
    if (bounds.min.y > 3) return;
    for (const car of trafficCars) {
      if (!car.hidden && car.roof?.intersectsBox(bounds)) out.push(car.roof);
    }
  }
  const grips = [new Vector3(), new Vector3()]; // where each hand goes on a vault, model right first
  const near = [];
  const state = { grip, grips, move: 0, u: 0, weight: 0, vault: 0, hands: 1, sink: 0 }; // sink: m the body is drawn below the box of the car, down to its real bonnet

  function cancel() {
    chain = null;
    move = state.move = 0;
    cooldown = 0.22;
    automatic = false;
    vehicle = null;
  }

  function begin(kind, seconds, label, level = 1) {
    move = kind;
    elapsed = 0;
    duration = seconds;
    startY = pos.y;
    jumpCtrl.startContact(label, level);
  }

  // Over a roof whose near edge is `enter` s away and far edge `exit`. With a hand down: up onto it, a pop off it
  // and down past the far side. Without: one clean arc from edge to edge.
  function beginVault(enter, exit, label = null) {
    enterT = Math.max(enter - frame - 0.43 * PRESS * PRESS_TIME, 0.08); // up there a frame early: the body moves along before it moves up
    let seconds = Math.max(exit + 0.04, enterT + 0.24);
    onFoot = false;
    slip = 0;
    // The box he clears is as high as the roof all along the car, but only the cabin is really there.
    overCar = vehicle ?? linkBox.car ?? null;
    plantT = enterT + 0.07;
    cabinEnd = seconds;
    bonnet = 0;
    if (overCar?.size) {
      const low = carCabin(overCar, cabin);
      const vx = dir.x * speed - (vehicle?.vx ?? 0), vz = dir.z * speed - (vehicle?.vz ?? 0);
      if (Math.abs(dir.x * Math.sin(overCar.yaw ?? 0) + dir.z * Math.cos(overCar.yaw ?? 0)) > 0.8) {
        const left = ((cabin.min.x + cabin.max.x) / 2 - pos.x) * dir.z - ((cabin.min.z + cabin.max.z) / 2 - pos.z) * dir.x;
        const half = (Math.abs(dir.z) * (cabin.max.x - cabin.min.x) + Math.abs(dir.x) * (cabin.max.z - cabin.min.z)) / 2;
        slip = Math.sign(left) * Math.max(0, Math.abs(left) - Math.max(0, half - 0.3));
        if (Math.abs(slip) > VAULT_AIM) slip = 0;
      }
      const ox = pos.x + dir.z * slip, oz = pos.z - dir.x * slip;
      let a = -Infinity, b = Infinity;
      for (const [o, v, lo, hi] of [[ox, vx, cabin.min.x - 0.1, cabin.max.x + 0.1], [oz, vz, cabin.min.z - 0.1, cabin.max.z + 0.1]]) {
        if (Math.abs(v) < 0.5) { if (o < lo || o > hi) b = -Infinity; continue; }
        a = Math.max(a, ((v > 0 ? lo : hi) - o) / v);
        b = Math.min(b, ((v > 0 ? hi : lo) - o) / v);
      }
      if (b > a && b > enterT) {
        const v = Math.hypot(vx, vz);
        plantT = MathUtils.clamp(a + 0.45 / v, enterT + 0.02, Math.max(enterT + 0.02, b - 0.1 / v));
        cabinEnd = b;
        const lengthwise = Math.abs(vx * Math.sin(overCar.yaw ?? 0) + vz * Math.cos(overCar.yaw ?? 0)) > 0.8 * v;
        if (lengthwise) { // the legs come through, down onto the far end of the car
          onFoot = true;
          bonnet = low;
          seconds = plantT + MathUtils.clamp(exit - 0.4 / v - plantT, 0.1, ROLL_OUT);
          cabinEnd = Math.min(b, seconds - 0.04);
        } else seconds = Math.max(seconds, plantT + 0.16);
        grip.set(ox + vx * plantT, linkBox.max.y, oz + vz * plantT);
        cabin.clampPoint(grip, grip);
      }
    }
    touched = false;
    const arc = rise / plantT + 0.5 * LINK_FALL * plantT; // m/s upward that lands both feet on the roof
    const lands = arc * enterT - 0.5 * LINK_FALL * enterT * enterT >= rise;
    trick = pickVault(getCharId(), 0, plantT, speed);
    if (combo % 2) trick = trick === 'speed' ? 'slide' : 'speed';
    combo++;
    comboT = COMBO_TIME;
    flying = false;
    lastHands = 0;
    other = false;
    state.vault = vaultCode(trick);
    if (VAULTS[trick].hands && !lands) { // too close for one arc: up first, then along to the roof
      riseT = enterT;
      liftV = rise / enterT + 0.5 * LINK_FALL * enterT;
      popV = onFoot ? 0.8 : MathUtils.clamp(liftV - LINK_FALL * enterT, 1.1, 3.4);
    } else {
      riseT = plantT;
      liftV = arc;
      popV = onFoot ? 0.8 : 2.2;
    }
    begin(MOVE.VAULT, seconds, combo > 1 ? `${VAULTS[trick].label} x${combo}` : label ?? VAULTS[trick].label, combo);
    onVault?.(combo, trick);
  }

  // How far along a flight of `T` s he is at `t`, in seconds at full pace.
  const paceSum = (t, T) => t - PRESS * PRESS_TIME * (Math.tanh(t / PRESS_TIME) + Math.tanh((t - T) / PRESS_TIME) + Math.tanh(T / PRESS_TIME));
  const _middle = new Vector3();

  const vaultHeight = (t) => {
    if (t < riseT) return startY + liftV * t - 0.5 * LINK_FALL * t * t;
    if (t < plantT) return startY + rise + 0.5 * LINK_FALL * (t - riseT) * (plantT - t);
    const s = t - plantT; // the push
    return startY + rise + popV * s * (1 - s / (duration - plantT));
  };

  // Off the roof he is touching and straight on to another one ahead: one arc from contact to contact.
  // `from` is the car he is on.
  function tryLink(from, input) {
    const base = Math.max(speed, Math.min(COMBO_TOP, speed + COMBO_PACE));
    const ahead = [], under = from?.vehicle;
    const carried = under ? Math.max(0, under.vx * input.x + under.vz * input.z) : 0;
    const consider = (box, car) => {
      if (box === from || !car) return;
      const lift = box.max.y - pos.y;
      if (lift < -2.2 || lift > 2) return;
      const low = carCabin(car, cabin);
      // a little way onto the cabin, from the side he comes from
      const cx = (cabin.min.x + cabin.max.x) / 2, cz = (cabin.min.z + cabin.max.z) / 2;
      const hx = (cabin.max.x - cabin.min.x) / 2, hz = (cabin.max.z - cabin.min.z) / 2;
      const half = Math.min(hx / Math.max(0.01, Math.abs(input.x)), hz / Math.max(0.01, Math.abs(input.z)));
      const dx = cx - input.x * Math.max(0, half - 0.4) - pos.x, dz = cz - input.z * Math.max(0, half - 0.4) - pos.z;
      const along = dx * input.x + dz * input.z, left = dx * input.z - dz * input.x;
      const wide = Math.max(0, Math.abs(input.z) * hx + Math.abs(input.x) * hz - 0.2);
      const off = Math.sign(left) * Math.max(0, Math.abs(left) - wide);
      if (along < 2 || along > 40 || Math.abs(off) > LINK_AIM) return;
      const vx = box.vehicle?.vx ?? 0, vz = box.vehicle?.vz ?? 0;
      ahead.push({ box, car, low, lift, off, along, closing: vx * input.x + vz * input.z, vx, vz });
    };
    for (const car of trafficCars) if (car.roof && !car.hidden) consider(car.roof, car);
    grid.nearby(pos.x, pos.z, 40, near);
    for (const box of near) if (box.parked) consider(box, box.car);
    ahead.sort((a, b) => a.along - b.along);
    const next = ahead[0]; // always the next car, never over one
    if (!next) return false;
    // The further it is the faster he goes, so that he is never long in the air.
    let t = next.along / (base - next.closing);
    if (!(t > 0) || t > LEAP_TIME) t = LEAP_TIME;
    if (next.along / t + next.closing > Math.min(LEAP_TOP, base * LEAP_GAIN + carried)) return false;
    // A higher hop, and slower across, where a flat one would run into something.
    for (const high of HOPS) {
      const time = Math.max(0.36, t) * high;
      if (time > LEAP_TIME || (high > 1 && next.along / time + next.closing < base * 0.45)) break;
      const lift = next.lift / time + 0.5 * LINK_FALL * time;
      const x = input.x * next.along + input.z * next.off + next.vx * time, z = input.z * next.along - input.x * next.off + next.vz * time;
      if (!clearFlight(ahead, from, next, time, lift, x / time, z / time)) continue;
      origin.copy(pos).y += 1 + Math.max(0, next.lift);
      const d = Math.hypot(x, z);
      heading.set(x / d, 0, z / d);
      if (grid.raycast(origin, heading, d + 0.6)) break; // a wall or a sign in the way
      fly(next, time, lift, x, z, base);
      return true;
    }
    return false;
  }

  // The arc has to pass over every roof on the way, the one he leaves and the one he comes down on included.
  function clearFlight(ahead, from, next, t, lift, vx, vz) {
    for (let k = 1; k < 20; k++) {
      const s = t * k / 20, y = pos.y + lift * s - 0.5 * LINK_FALL * s * s + 0.02;
      const x = pos.x + vx * s, z = pos.z + vz * s;
      for (const c of ahead) {
        const b = c.box, bx = c.vx * s, bz = c.vz * s;
        if (y < b.max.y && x > b.min.x + bx - 0.42 && x < b.max.x + bx + 0.42 && z > b.min.z + bz - 0.42 && z < b.max.z + bz + 0.42) return false;
      }
    }
    return true;
  }

  function fly(next, t, lift, x, z, base) {
    for (let i = 0; i < 2; i++) lastGrips[i].copy(grips[i]);
    lastHands = move === MOVE.VAULT || touched ? VAULTS[trick].hands : 0;
    lastCar = vehicle;
    dir.copy(heading);
    speed = base;
    vehicle = next.box.vehicle ?? null;
    linkBox = next.box;
    overCar = next.car;
    rise = next.lift;
    bonnet = next.low;
    enterT = riseT = plantT = t;
    liftV = lift;
    flying = true;
    grip.set(pos.x + x - next.vx * t, next.box.max.y, pos.z + z - next.vz * t); // moves along with the car
    trick = combo ? pickVault(getCharId(), combo, t, base, trick) : 'stride'; // out of a run along a roof, a plain bound first
    const hands = VAULTS[trick].hands > 0, away = Math.max(4, base - next.closing), b = next.box;
    const end = Math.min(...['x', 'z'].map((a) => Math.abs(dir[a]) < 0.05 ? Infinity
      : ((dir[a] > 0 ? b.max[a] : b.min[a]) - grip[a]) / dir[a]));
    const seconds = t + (hands ? MathUtils.clamp(end / away, 0.1, ROLL_OUT) : STANCE);
    onFoot = true;
    if (!hands) bonnet = 0; // he stays on the roof
    cabinEnd = seconds - 0.1;
    combo += 1;
    comboT = COMBO_TIME;
    popV = hands ? 0.8 : 0;
    other = touched && !other; // off the foot he landed on
    state.vault = vaultCode(trick, other);
    touched = false;
    begin(MOVE.VAULT, seconds, `${VAULTS[trick].label} x${combo}`, combo);
    onVault?.(combo, trick);
  }

  /** The car he is running along the top of, just before its far edge. */
  function roofEnd() {
    for (const car of trafficCars) {
      const b = car.roof;
      if (!b || car.hidden || Math.abs(pos.y - b.max.y) > 0.06) continue;
      if (pos.x < b.min.x - 0.4 || pos.x > b.max.x + 0.4 || pos.z < b.min.z - 0.4 || pos.z > b.max.z + 0.4) continue;
      const x = pos.x + dir.x * speed * 0.065, z = pos.z + dir.z * speed * 0.065;
      return x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z ? null : b;
    }
    return null;
  }

  // Project onto the usable length of the arm, clear of the signal housing.
  // A tap underneath commits to one revolution. A held catch can release early.
  function startBar(p, x, sign, grounded) {
    const span = Math.sign(p.end - p.x);
    const along = (x - p.x) * span;
    const length = Math.abs(p.end - p.x);
    if (along < 0.6 || along > length + 1.2) return false;
    grip.set(p.x + span * MathUtils.clamp(along, 1.12, length - 0.3), p.bar, p.z);
    takeoff.copy(pos);
    barPole = p;
    state.barDir = sign;
    tapSpin = false;
    reachTime = grounded ? MathUtils.clamp(Math.abs(p.z - pos.z) / 16, 0.4, 0.55) : 0.115;
    spinTime = MathUtils.clamp(1.04 - speed * 0.015, 0.76, 1);
    begin(MOVE.BAR, reachTime + spinTime, 'Bar spin');
    return true;
  }

  function jumpToBar(input, forward, sprint) {
    const heading = input.lengthSq() ? input : forward;
    for (const p of poles) {
      if (!p.bar) continue;
      const dz = p.z - pos.z;
      const under = Math.abs(dz) <= 2.6;
      const ahead = dz / heading.z;
      if (!under && (Math.abs(heading.z) < 0.5 || ahead < 0 || ahead > (sprint ? 11 : 5))) continue;
      const x = under ? pos.x : pos.x + heading.x * ahead;
      if (startBar(p, x, Math.sign(heading.z || dz || 1), true)) return true;
    }
    return false;
  }

  function catchPost(held) {
    for (const p of poles) {
      const dx = pos.x - p.x, dz = pos.z - p.z;
      if (Math.abs(dz) > 2.2) continue;
      if (held && p.bar && Math.abs(pos.y + 2.05 - p.bar) < 1.2
        && Math.abs(dir.z) > 0.35 && dz * dir.z <= 0.6 && startBar(p, pos.x, Math.sign(dir.z), false)) return;
      const r = Math.hypot(dx, dz);
      if (r > 1.6 || pos.y + 1.45 > p.top || dx * dir.x + dz * dir.z > 0.2) continue;
      if (!held && Math.abs(dx * dir.z - dz * dir.x) > 0.9) continue;
      automatic = !held;
      sweep = Math.PI * (automatic ? 0.68 : 1.22);
      // Choose the tangent that continues the approach, using the side of the post.
      side = dx * dir.z - dz * dir.x >= 0 ? 1 : -1;
      angle = r > 0.1 ? Math.atan2(dz, dx) : Math.atan2(-dir.z, -dir.x);
      radius = r;
      grip.set(p.x, Math.min(p.top, pos.y + 1.73), p.z);
      begin(side > 0 ? MOVE.POLE_L : MOVE.POLE_R, automatic ? 0.32 : 0.52, 'Pole swing');
      return;
    }
  }

  // Intersect the run with each car in its own moving frame. Times are in
  // seconds, so an oncoming car triggers earlier than one pulling away.
  function tryTraffic(dt) {
    let first = closeStart ? 0.11 : 0.27 + dt, far = 0;
    for (const car of trafficCars) {
      const b = car.roof;
      if (!b || car.hidden || b.max.y <= pos.y + 0.4 || b.max.y > pos.y + 3) continue;
      if (pos.x < b.min.x - 12 || pos.x > b.max.x + 12 || pos.z < b.min.z - 12 || pos.z > b.max.z + 12) continue;
      const vx = dir.x * speed - (car.vx ?? (car.axis === 'x' ? car.speed * car.dir : 0));
      const vz = dir.z * speed - (car.vz ?? (car.axis === 'z' ? car.speed * car.dir : 0));
      let enter = 0, exit = Infinity;
      for (const axis of ['x', 'z']) {
        const v = axis === 'x' ? vx : vz;
        const lo = b.min[axis] - 0.4 - pos[axis], hi = b.max[axis] + 0.4 - pos[axis];
        if (Math.abs(v) < 0.001) {
          if (lo > 0 || hi < 0) exit = -1;
        } else {
          enter = Math.max(enter, (v > 0 ? lo : hi) / v);
          exit = Math.min(exit, (v > 0 ? hi : lo) / v);
        }
      }
      if (enter >= first || exit < enter + 0.04) continue;
      first = enter;
      vehicle = car;
      rise = b.max.y - pos.y;
      far = Math.min(exit, 0.9);
      linkBox = b;
      grip.set(pos.x + vx * (enter + 0.07), b.max.y, pos.z + vz * (enter + 0.07));
      b.clampPoint(grip, grip);
    }
    if (vehicle) beginVault(first, far, 'Traffic vault');
  }

  // At the edge of a roof, take a short running hop if the current heading
  // intersects another roof. Keep horizontal steering and collision response.
  function stride(car, dt) {
    if (Math.hypot(vel.x, vel.z) < 6) return;
    const b = car.roof;
    const x = pos.x + vel.x * .065, z = pos.z + vel.z * .065;
    if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z) return;
    let soonest = .58, lift = 0;
    for (const next of trafficCars) {
      if (next === car || next.hidden || !next.roof) continue;
      const vx = vel.x - (next.vx || 0), vz = vel.z - (next.vz || 0);
      const dx = next.x - pos.x, dz = next.z - pos.z;
      const t = (dx*vx + dz*vz) / (vx*vx + vz*vz);
      if (!(t >= .16 && t < soonest)) continue;
      const roof = next.roof;
      const tx = pos.x + vx*t, tz = pos.z + vz*t;
      if (tx < roof.min.x+.25 || tx > roof.max.x-.25 || tz < roof.min.z+.25 || tz > roof.max.z-.25) continue;
      const rise = roof.max.y - pos.y;
      const vy = rise / t + .5 * GRAVITY * (t + dt);
      if (vy <= 0 || vy > 10 || vy >= GRAVITY*t) continue;
      soonest = t;
      lift = vy;
    }
    if (lift) vel.y = lift;
  }

  function tryVault(dt) {
    origin.copy(pos).y += 0.57;
    const hit = grid.raycast(origin, dir, closeStart ? 1.25 : speed * (0.25 + dt) + 0.4);
    if (!hit) return;
    const b = hit.box;
    rise = b.max.y - pos.y;
    if (rise > 1.65 || b.min.y > pos.y + 0.35) return;
    // Don't treat a long platform or a staircase as a hurdle.
    const exitX = dir.x === 0 ? Infinity : ((dir.x > 0 ? b.max.x : b.min.x) - hit.point.x) / dir.x;
    const exitZ = dir.z === 0 ? Infinity : ((dir.z > 0 ? b.max.z : b.min.z) - hit.point.z) / dir.z;
    const depth = Math.min(exitX, exitZ);
    if (depth < 0.35 || depth > 5.2) return;
    grip.copy(hit.point).addScaledVector(dir, 0.4);
    grip.y = b.max.y;
    linkBox = b;
    if (!b.parked) combo = 0; // a wall or a bench is not part of a line of cars
    beginVault(Math.max(0, hit.distance - 0.4) / speed, (hit.distance + depth + 0.5) / speed, b.parked ? 'Car vault' : 'Speed vault');
  }

  // The nearest other mast arm the heading points at, usually the one
  // across the crossing. Its catch point sits on the usable length of the arm.
  function nextBar(heading) {
    if (Math.abs(heading.z) < 0.5) return null;
    const sign = Math.sign(heading.z);
    let best = null, nearest = 26;
    for (const p of poles) {
      if (!p.bar || p === barPole) continue;
      const dz = (p.z - pos.z) * sign;
      if (dz < 4 || dz > nearest) continue;
      const span = Math.sign(p.end - p.x), length = Math.abs(p.end - p.x);
      const aim = pos.x + heading.x / Math.abs(heading.z) * dz;
      const x = p.x + span * MathUtils.clamp((aim - p.x) * span, 1.12, length - 0.3);
      if (Math.abs(x - aim) > 3.5) continue;
      nearest = dz;
      best = { p, x, y: p.bar - 1.95, z: p.z - sign * 0.3, sign, t: 0 };
    }
    return best;
  }

  // Steer the flight so the body reaches the catch point as it falls back
  // through hand height. Gravity still owns the vertical.
  function flyChain(dt, input) {
    const c = chain;
    c.t += dt;
    const dx = c.x - pos.x, dz = c.z - pos.z;
    const away = input.lengthSq() && input.x * dx + input.z * dz < 0;
    if (c.t > 2.2 || away || Math.abs(pos.y - c.y) > 6) { chain = null; return; }
    if (dz * c.sign <= 0.35) {
      chain = null;
      if (Math.abs(pos.y + 2.05 - c.p.bar) < 1.3) {
        speed = Math.hypot(vel.x, vel.z);
        startBar(c.p, pos.x, c.sign, false);
      }
      return;
    }
    const fall = vel.y * vel.y + 2 * GRAVITY * (pos.y - c.y);
    const left = Math.max((vel.y + Math.sqrt(Math.max(0, fall))) / GRAVITY, dt, 0.08);
    const k = 1 - Math.exp(-dt * 20);
    vel.x += (MathUtils.clamp(dx / left, -26, 26) - vel.x) * k;
    vel.z += (MathUtils.clamp(dz / left, -26, 26) - vel.z) * k;
  }

  function step(dt, input, sprint, held, pressed, grounded, canVault, forward) {
    frame = dt;
    if (move !== MOVE.VAULT || elapsed < 0.2) state.sink *= Math.exp(-14 * dt); // up off the bonnet
    cooldown = Math.max(0, cooldown - dt);
    if (!move) {
      comboT = Math.max(0, comboT - dt);
      if (!comboT) combo = 0;
    }
    if (!move && chain) {
      if (grounded) chain = null;
      else flyChain(dt, input);
    }
    if (!move) {
      if (cooldown || pos.y > 5 || vel.y < -17) return false;
      speed = Math.hypot(vel.x, vel.z);
      if (grounded && pressed && pos.y < 2) jumpToBar(input, forward, sprint);
    }
    if (!move) {
      // At a solid bumper or post the solver has already removed forward
      // velocity. Use intent for a short reach instead of requiring a run-up.
      closeStart = grounded && input.lengthSq() > 0 && (sprint || held) && speed < 5;
      if (closeStart) {
        speed = 8;
        dir.copy(input);
      } else {
        if (speed < 3) return false;
        dir.set(vel.x / speed, 0, vel.z / speed);
      }
      const running = grounded && sprint && speed >= 5 && dir.dot(input) > 0.75;
      const edge = running && !held && !pressed && canVault ? roofEnd() : null;
      if (edge) {
        touched = false;
        tryLink(edge, input);
      }
      if (!move && (held || running)) catchPost(held);
      if (!move && !held && !pressed && canVault && running) {
        const pace = speed;
        speed = Math.max(pace, VAULT_PACE);
        tryTraffic(dt);
        if (!move) tryVault(dt);
        if (!move) speed = pace;
      }
      if (!move) return false;
    }
    if (held) automatic = false;
    elapsed += dt;
    const u = Math.min(1, elapsed / duration);
    const bar = move === MOVE.BAR;
    if (bar && elapsed <= reachTime && !held) tapSpin = true;
    const vault = move === MOVE.VAULT;
    if ((vault && pressed) || (!vault && ((!held && !automatic && !(bar && tapSpin)) || u >= 1))) {
      const launch = bar ? MathUtils.clamp(speed + 6, 16, 24) : MathUtils.clamp(speed + 3, 13, 22);
      if (input.lengthSq()) dir.copy(input);
      else if (bar) dir.set(0, 0, state.barDir);
      else dir.set(vel.x, 0, vel.z).normalize();
      vel.copy(dir).multiplyScalar(launch);
      vel.y = bar ? 12.5 : vault ? 12 + 0.6 * Math.min(5, combo - 1) : 10; // a longer run goes out higher
      const big = !vault || (combo > 2 && speed >= 11.5); // the biggest trick takes a run-up
      if (vault) { onVault?.(combo, 'finish'); combo = 0; }
      const next = bar && nextBar(dir);
      if (next) {
        // Keep the usual rise and pick the pace that comes down onto the next arm.
        const dx = next.x - pos.x, dz = next.z - pos.z, d = Math.hypot(dx, dz);
        const fall = Math.sqrt(Math.max(0, vel.y * vel.y + 2 * GRAVITY * (pos.y - next.y)));
        let t = (vel.y + fall) / GRAVITY;
        t = d / MathUtils.clamp(d / t, launch - 4, 28);
        vel.set(dx / t, MathUtils.clamp((next.y - pos.y + 0.5 * GRAVITY * t * t) / t, 9, 15.5), dz / t);
      }
      moveBody(vel.x * dt, vel.y * dt, vel.z * dt);
      jumpCtrl.launchContact(big, pos.y);
      cancel();
      chain = next || null;
      return true;
    }

    const ease = MathUtils.smoothstep(elapsed, 0, 0.12);
    let weight = ease * (1 - MathUtils.smoothstep(u, 0.82, 1));
    if (vault) {
      if (vehicle && elapsed > dt && !vehicle.hidden) {
        grip.x += vehicle.dx;
        grip.z += vehicle.dz;
      }
      if (lastCar && !lastCar.hidden) for (const g of lastGrips) { g.x += lastCar.dx; g.z += lastCar.dz; }
      const before = Math.max(0, elapsed - dt);
      if (flying && before < plantT) {
        // Onto the spot on the roof wherever that car has got to, easing off at both ends as he takes his weight.
        const share = (paceSum(elapsed, plantT) - paceSum(before, plantT)) / (paceSum(plantT, plantT) - paceSum(before, plantT));
        target.copy(pos).lerp(grip, MathUtils.clamp(share, 0, 1));
        if (elapsed > plantT) target.addScaledVector(dir, speed * (1 - PRESS) * (elapsed - plantT));
      } else {
        const tau = (elapsed - dt / 2 - plantT) / PRESS_TIME;
        target.copy(pos).addScaledVector(dir, speed * dt * (1 - PRESS * Math.exp(-tau * tau)));
        if (slip && !flying) {
          const aside = slip * (MathUtils.smoothstep(elapsed, 0, plantT) - MathUtils.smoothstep(before, 0, plantT));
          target.x += dir.z * aside;
          target.z -= dir.x * aside;
        }
      }
      target.y = vaultHeight(elapsed);
      // the hands stay on the last roof until they are pulled off it, and then reach for the next
      const reach = (at) => 1 - MathUtils.smoothstep(Math.hypot(pos.x - at.x, pos.z - at.z), 0.4, 0.9);
      const gone = lastHands ? reach(_middle.addVectors(lastGrips[0], lastGrips[1]).multiplyScalar(0.5)) : 0;
      const leaving = flying && gone > 0 && elapsed < plantT * 0.5;
      state.hands = leaving ? lastHands : VAULTS[trick].hands;
      weight = leaving ? gone : state.hands ? reach(grip) : 0;
      const apart = state.hands === 2 ? 0.2 : 0;
      if (leaving) for (let i = 0; i < 2; i++) grips[i].copy(lastGrips[i]);
      else {
        grips[0].set(grip.x - dir.z * apart, grip.y, grip.z + dir.x * apart);
        grips[1].set(grip.x + dir.z * apart, grip.y, grip.z - dir.x * apart);
      }
      if (elapsed > plantT) state.sink = bonnet * MathUtils.smoothstep(elapsed, cabinEnd - 0.04, Math.max(cabinEnd + 0.05, duration - 0.02));
    } else if (bar) {
      // The player origin is one metre below the rig's rotation centre.
      // Swing that centre around the hands, slowing over the top.
      const reach = Math.min(1, elapsed / reachTime);
      const phase = Math.max(0, (elapsed - reachTime) / spinTime);
      state.u = phase + 0.18 * Math.sin(phase * Math.PI * 2) / (Math.PI * 2);
      const a = state.u * BAR_SWEEP;
      target.set(grip.x, grip.y - 1 - BAR_RADIUS * Math.cos(a), grip.z + state.barDir * BAR_RADIUS * Math.sin(a));
      target.lerpVectors(takeoff, target, reach);
      target.y += 0.5 * GRAVITY * elapsed * Math.max(0, reachTime - elapsed);
      weight = MathUtils.smoothstep(reach, 0.65, 1);
    } else {
      const a = angle + side * u * sweep;
      const r = MathUtils.lerp(radius, 0.88, ease);
      target.set(grip.x + Math.cos(a) * r, startY + 0.32 * Math.sin(Math.PI * u), grip.z + Math.sin(a) * r);
    }
    vel.subVectors(target, pos).divideScalar(dt);
    const blocked = moveBody(vel.x * dt, vel.y * dt, vel.z * dt);
    if (blocked || (pos.distanceToSquared(target) > 0.1 && !(vault && elapsed < 0.18))) cancel();
    else if (vault && !touched && elapsed >= plantT) {
      touched = true;
      onTouch?.(overCar, grip, VAULTS[trick].hands ? 1 : 1.4);
    } else if (vault && u === 1) {
      const step = onFoot;
      foot.copy(pos).y -= state.sink;
      if (step && VAULTS[trick].hands) onTouch?.(overCar, foot, 1.1);
      if (!(step && canVault && sprint && !held && input.dot(dir) > 0.75 && tryLink(linkBox, input))) {
        vel.copy(dir).multiplyScalar(speed);
        // nowhere further: a hop off the bonnet, on running along the roof, or down the same curve
        vel.y = !step ? Math.max(-3.4, -popV) : VAULTS[trick].hands ? 4 : 0;
        touched = false;
        cancel();
      }
    }
    state.move = move;
    if (move === MOVE.VAULT) { // the hands go down as the near edge passes under them
      const touch = VAULTS[trick].touch, plant = plantT, t = move && elapsed < duration ? elapsed : 0;
      state.u = t < plant ? touch * t / plant : touch + (1 - touch) * (t - plant) / (duration - plant);
    } else if (!bar) state.u = u;
    state.weight = weight;
    return true;
  }
  return { step, stride, addSolids, cancel, state, get combo() { return combo; }, get active() { return !!move; }, get busy() { return !!move || !!chain; } };
}
