import { Box3, Vector3, MathUtils } from 'three';
import { BAR_RADIUS, BAR_SWEEP, MOVE } from './hero.js';
import { GRAVITY } from './physics.js';

// The collision solver owns position. Even during a hand-supported move, an
// intervening wall can stop the body and break the grip.
export function createStreetTraversal({ pos, vel, grid, poles, trafficCars, moveBody, jumpCtrl }) {
  const origin = new Vector3(), dir = new Vector3(), target = new Vector3();
  const grip = new Vector3(), takeoff = new Vector3();
  let reachTime = 0, spinTime = 0, tapSpin = false;
  let move = 0, elapsed = 0, duration = 0, cooldown = 0, speed = 0;
  let side = 0, radius = 0, angle = 0, rise = 0, startY = 0;
  let automatic = false, closeStart = false, sweep = 0;
  let vehicle = null, barPole = null;
  // A release aimed at the next mast arm flies to it and catches it without
  // a second press: { p, x, y, z, sign, t }.
  let chain = null;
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
  const state = { grip, move: 0, u: 0, weight: 0 };

  function cancel() {
    chain = null;
    move = state.move = 0;
    cooldown = 0.22;
    automatic = false;
    vehicle = null;
  }

  function begin(kind, seconds, label) {
    move = kind;
    elapsed = 0;
    duration = seconds;
    startY = pos.y;
    jumpCtrl.startContact(label);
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
    let first = closeStart ? 0.11 : 0.27 + dt;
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
      duration = MathUtils.clamp(exit + 0.04, 0.4, 0.8);
      grip.set(pos.x + vx * (enter + 0.07), b.max.y, pos.z + vz * (enter + 0.07));
      b.clampPoint(grip, grip);
    }
    if (vehicle) begin(MOVE.VAULT, duration, 'Traffic vault');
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
    begin(MOVE.VAULT, (hit.distance + depth + 0.6) / speed, b.parked ? 'Car vault' : 'Speed vault');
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
    cooldown = Math.max(0, cooldown - dt);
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
      if (held || running) catchPost(held);
      if (!move && !held && !pressed && canVault && running) {
        tryTraffic(dt);
        if (!move) tryVault(dt);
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
      vel.y = bar ? 12.5 : vault ? 12 : 10;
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
      jumpCtrl.launchContact();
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
      target.copy(pos).addScaledVector(dir, speed * dt);
      // Rise before the leading face, tuck over the roof, then run off the far edge.
      const lift = Math.sin(Math.min(1, elapsed / 0.18) * Math.PI / 2);
      target.y = startY + rise * lift + 0.16 * Math.sin(Math.PI * u);
      weight = 1 - MathUtils.smoothstep(Math.hypot(pos.x - grip.x, pos.z - grip.z), 0.18, 0.85);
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
    else if (vault && u === 1) {
      vel.copy(dir).multiplyScalar(speed);
      cancel();
    }
    state.move = move;
    if (!bar) state.u = u;
    state.weight = weight;
    return true;
  }
  return { step, stride, addSolids, cancel, state, get active() { return !!move; }, get busy() { return !!move || !!chain; } };
}
