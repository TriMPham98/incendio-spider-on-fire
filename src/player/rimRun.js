import { MathUtils } from 'three';

// A rounded corner cuts inside the square by at most 0.18 m per axis,
// keeping the runner over the 40 cm parapet even at the midpoint.
const RADIUS = 0.61;
const clamp = MathUtils.clamp;

export function createRimRun() {
  let active = null;
  let turn = 0;
  let nx = 0, nz = 0, offset = 0;

  // Outward normal from the inset rectangle to the player's horizontal position.
  function normal(rim, x, z) {
    nx = x - clamp(x, rim.x0 + RADIUS, rim.x1 - RADIUS);
    nz = z - clamp(z, rim.z0 + RADIUS, rim.z1 - RADIUS);
    const d = Math.hypot(nx, nz);
    if (d > 0) { nx /= d; nz /= d; }
    return d;
  }

  function stop() {
    active = null;
    turn = 0;
  }

  // Turning the mouse into a corner takes over that much of the camera
  // turn. Small mouse corrections should not abruptly drop the guide.
  function steer(delta) {
    if (delta * turn > 0) turn -= Math.sign(turn) * Math.min(Math.abs(delta), Math.abs(turn));
    else if (Math.abs(delta) > 0.12) turn = 0;
  }

  function follow(dt) {
    const step = clamp(turn * (1 - Math.exp(-dt * 8)), -5 * dt, 5 * dt);
    turn -= step;
    return step;
  }

  // Align before acceleration so small aim errors don't brake the runner.
  function align(rim, pos, vel, input) {
    if (!rim) { stop(); return; }
    if (active !== rim) stop();
    offset = normal(rim, pos.x, pos.z) - RADIUS;
    if (Math.abs(offset) > 0.55) { stop(); return; }
    if (input.lengthSq() === 0) return; // keep guiding through braking
    const c = Math.cos(turn), s = Math.sin(turn);
    const along = (input.x * c + input.z * s) * nz - (input.z * c - input.x * s) * nx;
    const tangentSpeed = vel.x * nz - vel.z * nx;
    if (Math.abs(along) < 0.67 || (!active && Math.abs(tangentSpeed) < Math.hypot(vel.x, vel.z) * 0.55)) {
      stop();
      return;
    }
    active = rim;
    input.set(nz * Math.sign(along), 0, -nx * Math.sign(along));
  }

  function guide(pos, vel, dt) {
    const rim = active;
    if (!rim || dt <= 0) return;
    const speed = Math.hypot(vel.x, vel.z);
    if (speed < 0.05) { stop(); return; }
    const tangentSpeed = vel.x * nz - vel.z * nx;
    const sign = Math.sign(tangentSpeed);
    const startX = nx, startZ = nz;
    let x = pos.x - offset * nx, z = pos.z - offset * nz;
    // Integrate short chords on the centre line, then ease off-centre landings
    // toward it. Only velocity changes, so the usual collision solver still runs.
    const count = Math.ceil(speed * dt / 0.1);
    const step = sign * speed * dt / count;
    for (let i = 0; i < count; i++) {
      x += nz * step;
      z -= nx * step;
      const error = normal(rim, x, z) - RADIUS;
      x -= nx * error;
      z -= nz * error;
    }
    const residual = offset * Math.exp(-dt * 13);
    vel.x = (x + residual * nx - pos.x) / dt;
    vel.z = (z + residual * nz - pos.z) / dt;
    turn += Math.atan2(startZ * nx - startX * nz, startX * nx + startZ * nz);
  }

  return { align, guide, follow, steer, stop, get active() { return !!active; } };
}
