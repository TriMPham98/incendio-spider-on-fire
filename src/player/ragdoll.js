import * as THREE from 'three';
import { GRAVITY } from './physics.js';

// ---------------------------------------------------------------------------
// Active ragdoll for a hero on a web or in free fall. The poses in hero.js are what the muscles ask for; this
// works out what the world does to each loose limb (weight, the jerk of the line, turns, wind,
// the limb above it whipping round) and hands it to the limb's spring as an extra acceleration.
// In a steady swing the two nearly agree. It shows when something happens: the catch, a hard
// turn, the line going slack, the release.
//
// In a fall weight and acceleration cancel, so two other things do the work: the air streaming past
// (limbs trail up and back, knocked about by uneven gusts) and the trunk turning under the limbs,
// which leaves them behind to whip round late.
// ---------------------------------------------------------------------------

// tone: how firmly a hero holds the pose (0 = limp, 1 = the world hardly moves them)
const TONE = { peter: 0.3, miles: 0.15, gwen: 0.4, noir: 0.5, incendio: 0.35 };

const WIND = 0.006;      // 1/m, quadratic drag on a limb
const FORCE_MAX = 75;    // m/s^2
const PUSH_MAX = 70;     // rad/s^2 on one joint
const GAIN = { leg: 0.5, side: 0.75, shin: 0.6, arm: 0.5, fore: 0.6 }; // rad/s^2 per m/s^2, roughly 1 / limb length, eased
const WHIP = 0.3;        // share of the upper limb's acceleration the lower one is left behind by
const TURN = 0.35;       // the same for the body tipping

// free fall
const FLOW = { MAX: 105, HALF: 34 };  // m/s^2 the air pushes a limb with, and the speed (m/s) giving half of it
const TRAIL = { arm: 0.44, armSide: 0.3, fore: 0.28, leg: 0.22, legSide: 0.2, shin: 0.32 }; // rad/s^2 per m/s^2
const GUST = { arm: 27, fore: 36, leg: 22, shin: 34, side: 0.6, RATE: 1.5 }; // rad/s^2; RATE: gusts per second, more with speed
const LAG = { yaw: 0.9, roll: 0.3 }; // share of the trunk's turn the limbs are left behind by
const CATCH_UP = 12;     // 1/s, how soon a turn of the trunk has reached the limbs
const BRACE = 0.3;       // share of all that the shoulders and hips let through in a spread
const POP = 85;          // rad/s^2, limbs thrown back as a spread catches the air
const SHUDDER = { RATE: 13, fore: 0.08, shin: 0.07, hand: 0.17, foot: 0.12 }; // rad

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// smooth noise in -1..1: never repeats, the same at any frame rate
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
const noise = (t, seed) => {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return hash(i + seed * 57.3) * (1 - u) + hash(i + 1 + seed * 57.3) * u;
};
let seeds = 0;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const _q = new THREE.Quaternion();
const _f = new THREE.Vector3();

export function createRagdoll() {
  const force = new THREE.Vector3(); // pull per unit mass on a limb, in the body's frame
  const acc = new THREE.Vector3(), prevVel = new THREE.Vector3();
  let prevPitch = 0, prevRate = 0, tip = 0, primed = false;
  let loose = 0;

  const flow = new THREE.Vector3(); // the air's push per unit mass, in the body's frame
  const yaw = { at: 0, rate: 0, acc: 0 }, roll = { at: 0, rate: 0, acc: 0 }; // the trunk's own turning
  const seed = (seeds++ % 64) * 11 + 1; // heroes falling side by side are not in step
  let fall = 0, brace = 0, pop = 0, wasOpen = false, air = 0, gustT = 0, shudderT = 0;

  // Turning speed against its own running average: a sudden turn weighs the same at any frame rate
  function track(m, angle, dt) {
    const rate = clamp(wrap(angle - m.at) / dt, -12, 12);
    const step = (rate - m.rate) * (1 - Math.exp(-dt * CATCH_UP));
    m.acc = step / dt;
    m.rate += step;
    m.at = angle;
  }
  // Gusts come in bursts: a lull, then a shove. i: which limb
  const gust = (i) => air * noise(gustT, seed + i) * (0.65 + 0.85 * Math.max(0, noise(gustT * 0.4, seed + i + 20)));
  const held = () => 1 - (1 - BRACE) * brace;
  const add = (x) => clamp(x * fall, -PUSH_MAX, PUSH_MAX);
  const along = (a) => flow.y * Math.sin(a) - flow.z * Math.cos(a);

  // Torque on a limb hanging at `angle` from straight down (positive = behind the body).
  const fore = (angle) => force.y * Math.sin(angle) - force.z * Math.cos(angle);
  const push = (x) => clamp(x * loose, -PUSH_MAX, PUSH_MAX);

  return {
    get loose() { return loose; },

    /**
     * on: hanging from a web. carry: in free flight, so a swing's follow-through may play out.
     * body: the rig group, already turned for this frame. pitch: its tip without flips (rad).
     * jolt: 0..1, how hard the line was just caught.
     * falling: 0..1, how much of the fall the limbs are free to feel. spread: 0..1, the air-brake.
     * yawAt, rollAt: where the trunk faces and how far it is tipped sideways, hips and chest included (rad).
     */
    update(dt, { on, carry, vx, vy, vz, body, pitch, charId, jolt, impact = 0, falling = 0, spread = 0, yawAt = 0, rollAt = 0 }) {
      if (!(dt > 0)) return;
      if (!primed) { prevVel.set(vx, vy, vz); prevPitch = pitch; prevRate = 0; yaw.at = yawAt; roll.at = rollAt; primed = true; }
      const ease = 1 - Math.exp(-dt * 20);
      _f.set(vx, vy, vz).sub(prevVel).divideScalar(dt).clampLength(0, 150);
      acc.lerp(_f, ease);
      prevVel.set(vx, vy, vz);
      const rate = clamp((pitch - prevPitch) / dt, -8, 8);
      tip += (clamp((rate - prevRate) / dt, -60, 60) - tip) * ease;
      prevPitch = pitch; prevRate = rate;
      track(yaw, yawAt, dt);
      track(roll, rollAt, dt);

      const limp = 1 - (TONE[charId] ?? TONE.incendio);
      // A hit lets acceleration pull the limbs behind the torso. The springs
      // regain control as the impulse decays or a new contact takes hold.
      const want = on ? Math.min(1, limp * (1 + 0.5 * jolt)) : impact * limp;
      loose += (want - loose) * (1 - Math.exp(-dt * (impact > loose ? 28 : on ? 12 : carry ? 2.5 : 25)));
      if (loose < 0.002) loose = 0;

      fall += (falling * limp - fall) * (1 - Math.exp(-dt * (falling * limp > fall ? 5 : 14)));
      if (fall < 0.002) fall = 0;
      const open = spread > 0.25;
      if (open && !wasOpen && falling > 0.5) pop = 1;
      wasOpen = open;
      pop *= Math.exp(-dt * 5);
      brace = spread;
      if (!loose && !fall) return;
      _q.copy(body.quaternion).invert();
      const speed = Math.hypot(vx, vy, vz);
      air = speed * speed / (speed * speed + FLOW.HALF * FLOW.HALF);
      gustT += dt * GUST.RATE * (1 + air);
      shudderT += dt * SHUDDER.RATE;
      flow.set(-vx, -vy, -vz).multiplyScalar(FLOW.MAX * air / Math.max(speed, 1)).applyQuaternion(_q);

      // in free fall weight and acceleration cancel and only the wind is left
      const wind = WIND * speed;
      force.set(-acc.x - vx * wind, -GRAVITY - acc.y - vy * wind, -acc.z - vz * wind).clampLength(0, FORCE_MAX);
      force.applyQuaternion(_q);
    },

    get falling() { return fall; },

    /** Muscles give a little while loose: factor for a limb's spring frequency. */
    get give() { return 1 - 0.2 * Math.max(loose, fall * (1 - 0.6 * brace)); },

    // a: the limb's swing (from straight down, positive = behind the body), z: how far out to the
    // side, i: 0 or 1, model right or left. Each returns rad/s^2 for that joint.
    leg: (a, z, i) => push(GAIN.leg * fore(a) - TURN * tip)
      + add(held() * (TRAIL.leg * along(a) + GUST.leg * gust(i) - LAG.yaw * yaw.acc * Math.sin(z)) + POP * 0.5 * pop),
    arm: (a, z, i) => push(GAIN.arm * fore(a) - TURN * tip)
      + add(held() * (TRAIL.arm * along(a) + GUST.arm * gust(i + 2) - LAG.yaw * yaw.acc * Math.sin(z)) + POP * pop),
    side: (a, z, i, isArm) => push(GAIN.side * (force.x * Math.cos(z) + force.y * Math.sin(z)))
      + add(held() * ((isArm ? TRAIL.armSide : TRAIL.legSide) * (flow.x * Math.cos(z) + Math.sin(z) * (flow.y * Math.cos(a) + flow.z * Math.sin(a)))
        + GUST.side * (isArm ? GUST.arm : GUST.leg) * gust(i + (isArm ? 6 : 4)) + LAG.yaw * yaw.acc * Math.sin(a) - LAG.roll * roll.acc)),
    // bend: the lower limb's own angle, measured like the upper one's; upperAcc: rad/s^2 of the joint above
    shin: (bend, upperAcc, i) => push(GAIN.shin * fore(bend) - WHIP * upperAcc)
      + add((1 - brace) * TRAIL.shin * along(bend) + GUST.shin * gust(i + 8) - WHIP * upperAcc + POP * pop),
    fore: (bend, upperAcc, i) => push(GAIN.fore * fore(bend) - WHIP * upperAcc)
      + add((1 - brace) * TRAIL.fore * along(bend) + GUST.fore * gust(i + 10) - WHIP * upperAcc - POP * pop),

    /** Fast tremble of a limb braced against the wind (rad), added on top of its spring. part: fore | shin | hand | foot */
    shudder: (part, i) => SHUDDER[part] * fall * brace * air * noise(shudderT, seed + i + (part === 'fore' ? 30 : part === 'shin' ? 33 : part === 'hand' ? 36 : 39)),
  };
}
