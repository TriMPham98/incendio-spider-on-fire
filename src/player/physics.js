// One air model for every airborne state: free flight, swinging, attacking.
// Pure functions on {x, y, z} vectors, zero allocation (checked by scripts/check-air.mjs).

export const GRAVITY = 24; // m/s^2

// Quadratic drag coefficient (1/m) by posture. Terminal fall speed is sqrt(GRAVITY / k).
export const DRAG = {
  SLIM: 0.0008,   // diving (Shift): ~173 m/s, so a fall never tops out in this city
  SWING: 0.0014,  // swinging: ~131 m/s, natural air resistance trims top swing speed
  NEUTRAL: 0.004, // ~77 m/s
  SPREAD: 0.012,  // arms and legs out (Space held in a fall), attacks: ~45 m/s
};

export const AIR = {
  SLOW: 12, FAST: 35, // m/s between which air control fades from full to its high-speed share
  TURN_FAST: 0.45,    // share of sideways control left at FAST
  BRAKE_FAST: 0.2,    // share of braking control left at FAST
  JUMP_PUSH: 16,      // m/s, the most a double jump can change horizontal velocity
};

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 0..1: how far the body has opened up to slow a fall. */
export const spreadAmount = (vy, held) => (held ? smooth(6, 16, -vy) : 0);

export function postureDrag(dive, spread) {
  const base = dive ? DRAG.SLIM : DRAG.NEUTRAL;
  return base + (DRAG.SPREAD - base) * spread;
}

/** Drag against the direction of travel. Exact for any dt, never reverses velocity. */
export function applyDrag(vel, k, dt) {
  const f = 1 / (1 + k * Math.hypot(vel.x, vel.y, vel.z) * dt);
  vel.x *= f; vel.y *= f; vel.z *= f;
}

/**
 * Steer in mid-air along unit `move`. Nimble at low speed; at high speed momentum wins: the
 * path bends but barely brakes. Never pushes past `topSpeed` or the speed already carried.
 */
export function airSteer(vel, move, accel, topSpeed, dt) {
  const pre = Math.hypot(vel.x, vel.z);
  let ax = move.x, az = move.z;
  if (pre > 1e-3) {
    const dx = vel.x / pre, dz = vel.z / pre;
    const along = ax * dx + az * dz;
    const fast = smooth(AIR.SLOW, AIR.FAST, pre);
    const turn = 1 + (AIR.TURN_FAST - 1) * fast;
    const push = along < 0 ? along * (1 + (AIR.BRAKE_FAST - 1) * fast) : along;
    ax = (ax - dx * along) * turn + dx * push;
    az = (az - dz * along) * turn + dz * push;
  }
  vel.x += ax * accel * dt;
  vel.z += az * accel * dt;
  const lim = Math.max(topSpeed, pre), now = Math.hypot(vel.x, vel.z);
  if (now > lim) { vel.x *= lim / now; vel.z *= lim / now; }
}

/**
 * Double-jump kick toward horizontal velocity (tx, tz), limited to AIR.JUMP_PUSH. A slow hero can
 * turn right round; a fast one bends its path and keeps its speed unless kicking backwards.
 */
export function airKick(vel, tx, tz) {
  const pre = Math.hypot(vel.x, vel.z);
  const opposing = vel.x * tx + vel.z * tz < -0.3 * pre * Math.hypot(tx, tz);
  const dx = tx - vel.x, dz = tz - vel.z;
  const f = Math.min(1, AIR.JUMP_PUSH / (Math.hypot(dx, dz) || 1));
  vel.x += dx * f; vel.z += dz * f;
  const now = Math.hypot(vel.x, vel.z);
  if (!opposing && now > 1e-3 && now < pre) { vel.x *= pre / now; vel.z *= pre / now; }
}
