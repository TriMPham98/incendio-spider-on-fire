import * as THREE from 'three';
import { GRAVITY } from './physics.js';

// ---------------------------------------------------------------------------
// Active ragdoll for a hero on a web. The poses in hero.js are what the muscles ask for; this
// works out what the world does to each loose limb (weight, the jerk of the line, turns, wind,
// the limb above it whipping round) and hands it to the limb's spring as an extra acceleration.
// In a steady swing the two nearly agree. It shows when something happens: the catch, a hard
// turn, the line going slack, the release.
// ---------------------------------------------------------------------------

// tone: how firmly a hero holds the pose (0 = limp, 1 = the world hardly moves them)
const TONE = { peter: 0.3, miles: 0.15, gwen: 0.4, noir: 0.5, incendio: 0.35 };

const WIND = 0.006;      // 1/m, quadratic drag on a limb
const FORCE_MAX = 75;    // m/s^2
const PUSH_MAX = 70;     // rad/s^2 on one joint
const GAIN = { leg: 0.5, side: 0.75, shin: 0.6, arm: 0.5, fore: 0.6 }; // rad/s^2 per m/s^2, roughly 1 / limb length, eased
const WHIP = 0.3;        // share of the upper limb's acceleration the lower one is left behind by
const TURN = 0.35;       // the same for the body tipping

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const _q = new THREE.Quaternion();
const _f = new THREE.Vector3();

export function createRagdoll() {
  const force = new THREE.Vector3(); // pull per unit mass on a limb, in the body's frame
  const acc = new THREE.Vector3(), prevVel = new THREE.Vector3();
  let prevPitch = 0, prevRate = 0, tip = 0, primed = false;
  let loose = 0;

  // Torque on a limb hanging at `angle` from straight down (positive = behind the body).
  const fore = (angle) => force.y * Math.sin(angle) - force.z * Math.cos(angle);
  const push = (x) => clamp(x * loose, -PUSH_MAX, PUSH_MAX);

  return {
    get loose() { return loose; },

    /**
     * on: hanging from a web. carry: in free flight, so a swing's follow-through may play out.
     * body: the rig group, already turned for this frame. pitch: its tip without flips (rad).
     * jolt: 0..1, how hard the line was just caught.
     */
    update(dt, { on, carry, vx, vy, vz, body, pitch, charId, jolt }) {
      if (!(dt > 0)) return;
      if (!primed) { prevVel.set(vx, vy, vz); prevPitch = pitch; prevRate = 0; primed = true; }
      const ease = 1 - Math.exp(-dt * 20);
      _f.set(vx, vy, vz).sub(prevVel).divideScalar(dt).clampLength(0, 150);
      acc.lerp(_f, ease);
      prevVel.set(vx, vy, vz);
      const rate = clamp((pitch - prevPitch) / dt, -8, 8);
      tip += (clamp((rate - prevRate) / dt, -60, 60) - tip) * ease;
      prevPitch = pitch; prevRate = rate;

      const limp = 1 - (TONE[charId] ?? TONE.incendio);
      const want = on ? Math.min(1, limp * (1 + 0.5 * jolt)) : 0;
      loose += (want - loose) * (1 - Math.exp(-dt * (on ? 12 : carry ? 2.5 : 25)));
      if (loose < 0.002) { loose = 0; return; }

      // in free fall weight and acceleration cancel and only the wind is left
      const wind = WIND * Math.hypot(vx, vy, vz);
      force.set(-acc.x - vx * wind, -GRAVITY - acc.y - vy * wind, -acc.z - vz * wind).clampLength(0, FORCE_MAX);
      force.applyQuaternion(_q.copy(body.quaternion).invert());
    },

    /** Muscles give a little while loose: factor for a limb's spring frequency. */
    get give() { return 1 - 0.2 * loose; },

    leg: (angle) => push(GAIN.leg * fore(angle) - TURN * tip),
    arm: (angle) => push(GAIN.arm * fore(angle) - TURN * tip),
    side: (angle) => push(GAIN.side * (force.x * Math.cos(angle) + force.y * Math.sin(angle))),
    // angle: the lower limb's own, measured like the upper one's; upperAcc: rad/s^2 of the joint above
    shin: (angle, upperAcc) => push(GAIN.shin * fore(angle) - WHIP * upperAcc),
    fore: (angle, upperAcc) => push(GAIN.fore * fore(angle) - WHIP * upperAcc),
  };
}
