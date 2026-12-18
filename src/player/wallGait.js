import * as THREE from 'three';

// ===========================================================================
// Wall-crawl gait: decides where each palm and toe is on the wall. A planted limb stays
// at a fixed point in the world while the body climbs past it, then swings ahead to a new
// hold in the direction of travel. Diagonal pairs (hand + opposite foot) move together.
// hero.js shapes the trunk around the result, bodyContacts.js puts the skinned limbs on it.
// Holds are only placed where there is wall: near a ledge the hands come down onto its edge,
// and a foot with nothing behind it hangs free (`grip` fades to 0).
// ===========================================================================

const STANCE = 0.62; // m the body travels past a planted limb
const SIDE_STANCE = 0.5; // same, sideways: less room before the limbs cross
const MAX_LAG = 0.42; // m from its home at which a limb lets go whatever the rhythm says
const SETTLE = 0.11; // m a resting limb may be out of place before it is stepped home
const WALL = 0.4; // body centre to the wall it clings to
const DEEP = 0.75; // farthest wall a limb can still touch, e.g. the facade behind a ledge
const NEAR = 0.05;
const SEARCH = 0.1, SEARCH_STEPS = 12; // m per step, steps back toward the body to look for wall
const EDGE = 0.05; // m a palm or toe keeps inside the edge it found
const CENTRE = 1; // height of the body centre the figure rolls about

// [across, up] from the feet, rhythm offset, diagonal pair. Order: armL, armR, legL, legR (box sides).
// Feet trail their diagonal hand a little. The pairs rest at different heights.
const LIMBS = [
  [-0.5, 1.65, 0, 0],
  [0.5, 1.55, 0.5, 1],
  [-0.4, 0.12, 0.42, 1],
  [0.4, 0.22, 0.92, 0],
];

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ease = (t) => t * t * (3 - 2 * t);

export function createWallGait() {
  const limbs = LIMBS.map(([x, y, offset, pair]) => ({
    x, y, offset, pair,
    point: new THREE.Vector3(), // where the palm / toe is now (world)
    from: new THREE.Vector3(),
    home: new THREE.Vector3(),
    swing: -1, // 0..1 while reaching for the next hold, -1 planted
    armed: true, // may start the swing of this cycle
    lift: 0, // 0..1 peeled off the wall
    grip: 1, // 0..1 how much it has a hold at all
    held: true, // wall found for its home
    reach: 0, // about -1..1: how far above (+) or below its home the limb is
  }));
  const into = new THREE.Vector3(), probe = new THREE.Vector3();
  const right = new THREE.Vector3(), dir = new THREE.Vector3(), target = new THREE.Vector3();
  let active = false, wasMoving = false;
  let phase = 0;

  // distance from the body plane to the wall straight ahead of p, or -1
  function wallAt(grid, root, p, y) {
    const d = (p.x - root.x) * into.x + (p.z - root.z) * into.z;
    probe.copy(p).addScaledVector(into, NEAR - d);
    probe.y = y;
    const hit = grid.raycast(probe, into, DEEP - NEAR);
    return hit && hit.normal.dot(into) < -0.9 ? hit.distance + NEAR : -1;
  }

  // Put p on the wall. Past an edge, slide it back toward the body's middle height to the
  // nearest wall. False if there is none.
  function onWall(grid, root, p) {
    if (!grid) return true;
    let depth = wallAt(grid, root, p, p.y);
    if (depth < 0) {
      const back = p.y > root.y + CENTRE ? -1 : 1;
      let miss = p.y, hit = p.y;
      for (let i = 0; i < SEARCH_STEPS && depth < 0; i++) {
        miss = hit;
        hit += back * SEARCH;
        depth = wallAt(grid, root, p, hit);
      }
      if (depth < 0) return false;
      for (let i = 0; i < 4; i++) { // close in on the edge, so holds do not jump in steps
        const mid = (miss + hit) / 2, d = wallAt(grid, root, p, mid);
        if (d < 0) miss = mid; else { hit = mid; depth = d; }
      }
      p.y = hit + back * EDGE;
    }
    p.addScaledVector(into, depth - (p.x - root.x) * into.x - (p.z - root.z) * into.z);
    return true;
  }

  return {
    limbs,
    get phase() { return phase; },
    get active() { return active; },
    stop() { active = false; },
    /**
     * root: feet position, yaw: facing (into the wall), roll: lean within the wall plane,
     * grid: colliders to look for holds in (none = wall everywhere),
     * side / up: speed toward the figure's +x and upward, skid: limbs drag instead of stepping.
     */
    update(dt, root, yaw, roll, side, up, skid = false, grid = null) {
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      into.set(Math.sin(yaw), 0, Math.cos(yaw));
      const speed = Math.hypot(side, up);
      const moving = speed > 0.15 && !skid;
      const cr = Math.cos(roll), sr = Math.sin(roll);
      for (const l of limbs) {
        const y = l.y - CENTRE;
        l.home.copy(root).addScaledVector(right, l.x * cr - y * sr);
        l.home.y += CENTRE + l.x * sr + y * cr;
        l.home.addScaledVector(into, WALL);
        l.held = onWall(grid, root, l.home);
        l.grip += ((l.held ? 1 : 0) - l.grip) * (1 - Math.exp(-dt * 14));
      }
      if (!active || skid) {
        active = true;
        wasMoving = false;
        for (const l of limbs) { l.point.copy(l.home); l.swing = -1; l.lift = 0; l.reach = 0; l.armed = true; }
        return;
      }

      // strides lengthen with speed: faster climbing spends less of the cycle holding on
      let stance = 0, stride = 1, hold = 1;
      if (moving) {
        if (!wasMoving) phase = 0; // setting off: the first pair reaches at once
        dir.copy(right).multiplyScalar(side / speed);
        dir.y = up / speed;
        stance = STANCE + (SIDE_STANCE - STANCE) * Math.abs(side / speed);
        hold = clamp(0.66 - 0.06 * speed, 0.39, 0.62);
        stride = stance / hold;
        phase = (phase + speed * dt / stride) % 1;
      }
      wasMoving = moving;

      for (const l of limbs) {
        const c = (phase + l.offset) % 1; // swings while below 1 - hold
        if (c >= 1 - hold) l.armed = true;
        if (l.swing < 0) {
          const across = (l.point.x - l.home.x) * right.x + (l.point.z - l.home.z) * right.z;
          const off = Math.hypot(across, l.point.y - l.home.y);
          // moved by something else, or the hold is now out of reach behind or inside the body
          const depth = (l.point.x - root.x) * into.x + (l.point.z - root.z) * into.z;
          if (!l.held) { l.point.copy(l.home); continue; } // hanging free
          if (off > 1.2 || depth > DEEP + 0.1 || depth < NEAR) { l.point.copy(l.home); continue; }
          const beat = moving && l.armed && c < (1 - hold) * 0.5;
          const settle = !moving && off > SETTLE && limbs.every((o) => o.swing < 0 || o.pair === l.pair);
          if (beat || settle || off > MAX_LAG) {
            l.swing = 0;
            l.armed = false;
            l.from.copy(l.point);
          }
        }
        l.lift = 0;
        if (l.swing >= 0) {
          const rate = moving ? clamp(speed / stride / (1 - hold), 3.5, 11) : 4.5;
          l.swing = Math.min(1, l.swing + dt * rate);
          // land half a stance ahead of home, allowing for what the body still travels meanwhile
          target.copy(l.home);
          if (moving) target.addScaledVector(dir, stance / 2 + speed * (1 - l.swing) / rate);
          target.y = Math.max(target.y, 0.04); // not through the street
          if (!onWall(grid, root, target)) target.copy(l.home);
          l.point.lerpVectors(l.from, target, ease(l.swing));
          l.lift = Math.sin(Math.PI * l.swing);
          if (l.swing >= 1) l.swing = -1;
        }
        l.reach = clamp((l.point.y - l.home.y) / (STANCE / 2), -1.3, 1.3);
      }
    },
  };
}
