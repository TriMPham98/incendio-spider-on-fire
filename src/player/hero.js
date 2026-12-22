import { pewSit, sitRest } from './pewSit.js';
import { STRIKE } from './footfalls.js';
import { poseSegment } from './motionCurve.js';
import * as THREE from 'three';
import { getAttack, sampleAttackPose } from './attackData.js';
import { getJumpTrick, sampleJumpPose } from './jumpData.js';
import { sampleVault } from './vaultTricks.js';
import { createWallGait } from './wallGait.js';
import { LEDGE_POSES, CATCHES, HANGS, PULL_ACROSS } from './poses.js';
import { webRadius } from './webVisuals.js';
import { readLedge } from './ledge.js';
import { GRAVITY } from './physics.js';
import { createRagdoll } from './ragdoll.js';
import { barHang, barRest } from './barHang.js';
import { GRIP_RADIUS, MAST_ARM_RADIUS } from '../world/config.js';

export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
}

// ===========================================================================
// Hero model: soot-black suit, ember-orange emissive seams, amber visor strip.
// ===========================================================================
export function buildHero(palette = null) {
  const suit = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.65, metalness: 0.2 });
  const armor = new THREE.MeshStandardMaterial({ color: 0x24262d, roughness: 0.5, metalness: 0.4 });
  const ember = new THREE.MeshStandardMaterial({
    color: palette?.seam ?? 0xff5a00,
    emissive: palette?.seamEmissive ?? 0xff4a00,
    emissiveIntensity: 2.0,
    roughness: 0.4,
  });
  const amber = new THREE.MeshStandardMaterial({
    color: palette?.visor ?? 0xffb020,
    emissive: palette?.visorEmissive ?? 0xffa010,
    emissiveIntensity: 2.6,
    roughness: 0.3,
  });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.18, metalness: 0.6 });

  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  const box = (w, h, d, mat, x = 0, y = 0, z = 0, parent) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // body pivot sits at hips so lean/breath is easy
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  group.add(hips);
  box(0.46, 0.22, 0.28, suit, 0, 0, 0, hips);
  box(0.48, 0.05, 0.3, ember, 0, 0.1, 0, hips); // belt seam

  const torso = new THREE.Group();
  torso.position.y = 0.12;
  hips.add(torso);
  box(0.56, 0.6, 0.3, suit, 0, 0.32, 0, torso);
  box(0.7, 0.16, 0.34, armor, 0, 0.58, 0, torso); // shoulders
  box(0.04, 0.5, 0.02, ember, 0, 0.32, 0.16, torso); // chest seam
  box(0.04, 0.5, 0.02, ember, 0, 0.32, -0.16, torso); // back seam
  box(0.2, 0.04, 0.02, ember, 0, 0.5, 0.16, torso);
  box(0.2, 0.04, 0.02, ember, 0, 0.24, 0.16, torso);

  // head (smooth visor helmet)
  const head = new THREE.Group();
  head.position.y = 0.78;
  torso.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), helmetMat);
  helmet.scale.set(1, 1.08, 1.05);
  helmet.position.y = 0.1;
  head.add(helmet);
  box(0.26, 0.05, 0.1, amber, 0, 0.12, 0.17, head); // horizontal visor strip
  box(0.12, 0.1, 0.12, suit, 0, -0.06, 0, head); // neck

  // arms: pivot at shoulder
  const makeArm = (side) => {
    const pivot = new THREE.Group();
    pivot.rotation.order = 'XZY'; // twist about the bone first, then abduct, then swing
    pivot.position.set(0.42 * side, 0.56, 0);
    torso.add(pivot);
    box(0.15, 0.34, 0.15, suit, 0, -0.17, 0, pivot);
    const fore = new THREE.Group();
    fore.position.y = -0.34;
    pivot.add(fore);
    box(0.13, 0.3, 0.13, suit, 0, -0.14, 0, fore);
    const gauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.2, 10), ember);
    gauntlet.position.y = -0.24;
    fore.add(gauntlet);
    const hand = new THREE.Group(); // wrist
    hand.position.y = -0.32;
    fore.add(hand);
    box(0.12, 0.12, 0.12, armor, 0, -0.06, 0, hand); // fist
    box(0.03, 0.34, 0.03, ember, 0.06 * side, -0.17, 0, pivot); // arm seam
    return { pivot, fore, hand, gauntlet };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // legs: pivot at hip
  const makeLeg = (side) => {
    const pivot = new THREE.Group();
    pivot.rotation.order = 'XZY';
    pivot.position.set(0.14 * side, -0.08, 0);
    hips.add(pivot);
    box(0.19, 0.42, 0.2, suit, 0, -0.21, 0, pivot);
    const shin = new THREE.Group();
    shin.position.y = -0.42;
    pivot.add(shin);
    box(0.16, 0.4, 0.17, suit, 0, -0.2, 0, shin);
    box(0.03, 0.8, 0.03, ember, 0.09 * side, -0.4, 0, pivot); // leg seam
    const foot = new THREE.Group(); // ankle
    foot.position.y = -0.4;
    shin.add(foot);
    box(0.18, 0.1, 0.3, armor, 0, -0.03, 0.04, foot); // boot
    return { pivot, shin, foot };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });

  return {
    _flipPrev: 0,
    _phase: 0,
    group, hips, torso, head, armL, armR, legL, legR,
    gauntlets: [armL.gauntlet, armR.gauntlet],
    glowMats: [ember, amber],
    contact: restContact(),
    gait: createWallGait(),
    breath: 0, // about -1..1, deeper when winded
  };
}

// What the skinned body should touch this frame, read by bodyContacts.js. Index 0 is the
// box rig's left (the model's right), 1 its right.
//   mode: 'ground' | 'wall' | null; w: how far the wall pose has blended in
//   stance: where the feet belong at rest (STANCES.feet), stand: 0..1 how much they do,
//   settle: whether a misplaced foot may step there now;
//   crouch: 0..1 soaking up a landing
//   feet: 0..1 planted; flat: 0..1 sole levelled; footLift: 0..1 peeled off the wall; clear: metres a swinging foot must stay up
//   perch / hang: the LEDGE_POSES / HANGS entry being held, or null; lip: the ledge under a perch (ledge.js);
//   perchHeel: rad the heels come up further; hangW: how far the hang has blended in
//   hangAnchor, lineRadius: what the web hung from is stuck to, and how thick it is
//   seated, sit: resting in a pew, and how (pewSit.js), or null
//   hands: shape (handPoses.js); kind: 'sit' | 'wall' | 'side' | 'ground' | 'lip' | 'touch' | 'knee' | 'line' | null surface under the palm;
//   radius, across: of the bar a 'bar' hand closes round, and how slantwise it lies in the palm; pull: 0..1 how far he has pulled himself up to it
//   at: where on it ('lip': metres from the middle, 'touch': [that, metres past the lip], 'knee': which, 'line': height)
function restContact() {
  const hand = () => ({ shape: 'relax', kind: null, w: 0, lift: 0, aim: false, at: null, radius: 0, across: 0 });
  return {
    mode: 'ground', pull: 0, stance: null, stand: 0, settle: false, crouch: 0, perch: null, perchHeel: 0, lip: null, hang: null, hangW: 0, hangAnchor: null, lineRadius: 0, w: 0,
    wallYaw: null, wallRunSide: 0, kneeOut: 0.95, pointToe: 0,
    seated: false, sit: null,
    feet: [1, 1], flat: [1, 1], toeOff: [0, 0], footLift: [0, 0], clear: [0, 0],
    hands: [hand(), hand()],
  };
}

export function applyHeroPalette(rig, palette) {
  if (!rig || !palette) return;
  rig.glowMats[0].color.setHex(palette.seam);
  rig.glowMats[0].emissive.setHex(palette.seamEmissive);
  rig.glowMats[1].color.setHex(palette.visor);
  rig.glowMats[1].emissive.setHex(palette.visorEmissive);
}

const damp = (cur, target, dt, rate = 14) => cur + (target - cur) * (1 - Math.exp(-dt * rate));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const TAU = Math.PI * 2;

// Contact moves (wall, roof edge, ground). Ids go over the network: append, never renumber.
export const BAR_SWEEP = 2 * Math.PI + 0.62; // release on the rising tangent
export const BAR_RADIUS = 1.2; // m from the bar to the middle of the body
// Vertical driver offsets measured from the skinned thighs to the .55 m seat.
const SEAT_BOB = { miles: -.3, gwen: -.31, peter: -.39, noir: -.349, prowler: -.40 };
export const MOVE = { NONE: 0, RUN_LEFT: 1, RUN_RIGHT: 2, MANTLE: 3, ROLL: 4, SLIDE: 5, ABSORB: 6, RECOVER: 7, RUN_UP: 8, PERCH: 9, HANG: 10, CHARGE: 11, VAULT: 12, POLE_L: 13, POLE_R: 14, BAR: 15, ALIGHT: 16, SKID: 17, POST: 18, REFLECT: 19, OVERHANG: 20 };
export const ROLL_TIME = 0.55;

// Second-order spring per joint (state lives on the rig). Low stiffness + under-damping
// gives follow-through and overshoot (limbs trail, then settle); high stiffness tracks
// cycle-driven poses tightly. `wrap` keeps angle springs on the short way round.
// `push` is an outside acceleration on the joint (rad/s^2, ragdoll.js).
function spring(rig, key, target, dt, w, z, wrap = false, push = 0) {
  let st = rig._sp[key];
  if (!st) st = rig._sp[key] = [target, 0];
  if (wrap) {
    while (st[0] - target > Math.PI) st[0] -= TAU;
    while (st[0] - target < -Math.PI) st[0] += TAU;
  }
  if (rig.snap && key !== 'roll' && key !== 'sway') { // a hero swapped in while the game is frozen has no time to ease
    st[0] = target; st[1] = 0;
    return target;
  }
  // Fast casts use stiff springs. Integrate those at a smaller step so
  // their initial acceleration stays close across render rates.
  const n = Math.max(1, Math.min(8, Math.ceil(dt * Math.max(60, w * 3))));
  const h = dt / n;
  let x = st[0], v = st[1];
  for (let i = 0; i < n; i++) {
    v += (w * w * (target - x) - 2 * z * w * v + push) * h;
    x += v * h;
  }
  st[0] = x; st[1] = v;
  return x;
}

// Swing poses, keyed along the arc (SWING_KEYS): legs trail on the way down, hang long under the line
// at the lowest point where the pull is strongest, whip through in front, then snap into a wide
// lopsided crouch for the climb: web-side knee high, the other leg splayed, chest over them, free arm cocked.
// dangle replaces all of them when there is hardly any speed.
// [leadLeg, trailLeg, leadKnee, trailKnee, freeArm, freeArmOut, freeFore, lean, leadFoot, trailFoot, legSpread, pitch,
//  kneeOut, splay, chin] (the last three only where they are not 0)
// Note: freeArmOut is ALWAYS positive = outward away from torso (negative = across chest).
// pitch tips the whole body off the line of the rope: positive = head first, negative = feet first.
// kneeOut turns both knees out and the feet in; splay takes the trail (web-side) leg further out.
const SWING_POSES = {
  incendio: {
    dangle: [0.10, -0.15, 0.28, 0.45, 0.10, 0.18, -0.32, 0.06, 0.35, 0.30, 0.06, 0],
    down:   [0.35, 0.58, 0.38, 0.92, 0.55, 0.38, -0.24, 0.20, 0.55, 0.60, 0.03, 0.10],  // legs trail, chest leads
    bottom: [0.10, 0.24, 0.24, 0.42, 0.42, 0.26, -0.30, -0.06, 0.55, 0.60, 0.04, 0.04], // long and loaded
    kick:   [-1.12, -0.86, 0.30, 0.52, -0.55, 0.42, -0.35, 0.10, 0.30, 0.35, 0.08, -0.16], // both legs drive through
    up:     [-0.72, -1.30, 1.62, 2.00, 0.70, 1.22, -0.85, 0.46, 0.35, 0.30, 0.48, 0.22, 0.30, 0.42, -0.16], // coiled and even
    w: 8.8, z: 0.52,
  },
  miles: {
    dangle: [-0.45, 0.15, 0.95, 0.22, 0.25, 0.25, -0.35, 0.08, 0.25, 0.35, 0.10, 0],
    down:   [0.12, 0.72, 0.85, 0.42, 0.82, 0.42, -0.20, 0.22, 0.45, 0.55, 0.08, 0.10],  // loose trailing free arm
    bottom: [0.02, 0.38, 0.40, 0.66, 0.66, 0.48, -0.28, -0.04, 0.45, 0.55, 0.08, 0.05], // dragged long, a little ragged
    kick:   [-1.28, -0.42, 0.36, 0.78, -0.70, 0.85, -0.40, 0.08, 0.15, 0.40, 0.14, -0.20], // one leg thrown ahead
    up:     [-0.52, -1.36, 1.55, 1.85, 0.85, 1.38, -0.70, 0.44, 0.30, 0.45, 0.52, 0.22, 0.22, 0.52, -0.16], // loose, flung wide
    w: 8.5, z: 0.48,
  },
  gwen: {
    dangle: [-0.25, 0.35, 0.55, 0.18, -0.35, 0.72, -0.32, -0.04, 0.78, 0.82, 0.08, 0],
    down:   [-0.10, 0.85, 0.50, 0.14, -0.25, 1.10, -0.38, -0.10, 0.82, 0.88, 0.06, 0.08], // arabesque & port de bras
    bottom: [0.08, 0.18, 0.10, 0.18, 0.48, 0.50, -0.22, -0.16, 0.90, 0.92, 0.02, 0.04], // legs snap together, one long line
    // Fold the lead knee toward the chest as the free arm sweeps up and back.
    // Keep the web-side leg long and close underneath, even as the rope tips back.
    kick:   [-1.36, -0.06, 1.48, 0.14, -0.60, 1.94, -0.14, 0.36, 0.66, 0.82, 0.01, 0.18, 0.04, 0, -0.12],
    up:     [-1.79, 0.04, 2.02, 0.12, -0.96, 2.20, -0.09, 0.48, 0.72, 0.86, 0.01, 0.38, 0.06, 0, -0.22],
    w: 9.8, z: 0.56,
  },
  noir: {
    dangle: [-0.15, 0.08, 0.65, 0.55, 0.08, 0.16, -0.95, 0.25, 0.15, 0.15, 0.14, 0],
    down:   [0.18, 0.42, 0.95, 1.15, 0.25, 0.18, -1.15, 0.34, 0.20, 0.22, 0.14, 0.08],  // tight arm near brim, hunch
    bottom: [0.00, 0.16, 0.42, 0.58, 0.28, 0.20, -0.62, 0.12, 0.20, 0.24, 0.10, 0.03], // dead weight on the line
    kick:   [-0.98, -0.70, 0.66, 0.84, -0.32, 0.26, -0.80, 0.26, 0.05, 0.08, 0.16, -0.12], // heavy, knees kept bent
    up:     [-0.85, -1.25, 1.85, 2.10, 0.60, 0.95, -1.15, 0.54, 0.05, 0.05, 0.38, 0.20, 0.22, 0.34, -0.14], // tight and heavy
    w: 7.5, z: 0.66,
  },
  peter: {
    dangle: [-0.28, 0.12, 0.72, 0.38, 0.15, 0.34, -0.42, 0.06, 0.35, 0.40, 0.12, 0],
    down:   [0.24, 0.66, 0.52, 0.98, 0.62, 0.55, -0.30, 0.16, 0.55, 0.62, 0.08, 0.10],  // classic comic-book dive
    bottom: [0.06, 0.28, 0.26, 0.50, 0.52, 0.42, -0.30, -0.10, 0.55, 0.60, 0.06, 0.05], // chest open, legs dragged under
    kick:   [-1.30, -0.88, 0.28, 0.62, -0.62, 0.80, -0.35, 0.10, 0.30, 0.30, 0.12, -0.20], // iconic feet-first whip
    up:     [-0.62, -1.40, 1.68, 2.00, 0.85, 1.32, -0.90, 0.50, 0.35, 0.35, 0.52, 0.24, 0.30, 0.52, -0.18], // the classic crouch
    w: 9.2, z: 0.50,
  },
};
// Climb rate over speed (sine of the flight path angle) at which each pose is fully in: 0 = lowest point.
const SWING_KEYS = [['down', -0.5], ['bottom', -0.02], ['kick', 0.2], ['up', 0.48]];

// Web-zipline 3-stage full-body lat pull / row -> release propel profiles per hero.
// Legs: [leadLeg, trailLeg, leadKnee, trailKnee, leadFoot, trailFoot]
const ZIP_PROFILES = {
  incendio: {
    flare: 1.05, arch: -0.52, catchLean: 0.46, propelLean: -0.16, propelFore: -0.22, propelArmZ: 0.38, twist: 0.18,
    catchLegs: [-1.18, -0.76, 1.74, 1.36, 0.24, 0.34],
    driveLegs: [ 0.48,  0.84, 0.16, 0.26, 0.84, 0.88],
    legSpread: [0.16, 0.06], w: 25, z: 0.62,
  },
  peter: {
    flare: 1.12, arch: -0.56, catchLean: 0.50, propelLean: -0.18, propelFore: -0.22, propelArmZ: 0.40, twist: 0.22,
    catchLegs: [-1.32, -0.84, 1.88, 1.48, 0.22, 0.34],
    driveLegs: [ 0.44,  0.88, 0.20, 0.18, 0.84, 0.90],
    legSpread: [0.20, 0.08], w: 27, z: 0.60,
  },
  miles: {
    flare: 1.10, arch: -0.48, catchLean: 0.50, propelLean: -0.14, propelFore: -0.26, propelArmZ: 0.42, twist: 0.24,
    catchLegs: [-1.26, -0.72, 1.82, 1.32, 0.20, 0.32],
    driveLegs: [ 0.36,  0.90, 0.30, 0.16, 0.78, 0.86],
    legSpread: [0.18, 0.08], w: 27, z: 0.58,
  },
  gwen: {
    flare: 0.98, arch: -0.60, catchLean: 0.38, propelLean: -0.24, propelFore: -0.14, propelArmZ: 0.44, twist: 0.16,
    catchLegs: [-1.10, -0.60, 1.56, 1.08, 0.74, 0.82],
    driveLegs: [ 0.54,  0.92, 0.08, 0.12, 0.92, 0.96],
    legSpread: [0.12, 0.04], w: 28, z: 0.64,
  },
  noir: {
    flare: 0.92, arch: -0.36, catchLean: 0.52, propelLean: 0.02, propelFore: -0.38, propelArmZ: 0.34, twist: 0.14,
    catchLegs: [-1.06, -0.78, 1.66, 1.46, 0.14, 0.20],
    driveLegs: [ 0.24,  0.58, 0.44, 0.56, 0.46, 0.52],
    legSpread: [0.18, 0.10], w: 22, z: 0.70,
  },
};
const _zipArm = { pull: 0, clench: 0, rel: 0, fling: 0, overhead: 0.55, flare: 1, propelFore: -0.22, propelArmZ: 0.38, st: 0 };
// Airborne poses per hero: rising, medium fall, skyscraper freefall, Shift head-first dive,
// and Space skydiver air-brake spread. Pre-allocated objects (zero per-frame allocations).
const AIR_POSES = {
  peter: {
    rise:   { lArm: -1.45, rArm: -0.35, lArmZ: -0.44, rArmZ: 0.62, lArmY: -0.15, rArmY: 0.20, lFore: -0.62, rFore: -0.95, lLeg: -1.24, rLeg: 0.44,  lLegZ: -0.20, rLegZ: 0.18, lKnee: 1.72, rKnee: 0.42, lFoot: 0.42,  rFoot: 0.46,  lHand: 0.16,  rHand: 0.22,  lean: 0.22,  twist: 0.20,  headX: -0.08 },
    fall:   { lArm: -1.32, rArm: -0.52, lArmZ: -0.68, rArmZ: 0.72, lArmY: -0.32, rArmY: 0.36, lFore: -0.78, rFore: -1.04, lLeg: -0.92, rLeg: 0.28,  lLegZ: -0.22, rLegZ: 0.24, lKnee: 1.48, rKnee: 0.56, lFoot: 0.14,  rFoot: 0.22,  lHand: -0.05, rHand: 0.14,  lean: 0.16,  twist: 0.16,  headX: 0.08 },
    term:   { lArm: -1.58, rArm: -1.08, lArmZ: -0.92, rArmZ: 0.96, lArmY: -0.58, rArmY: 0.62, lFore: -0.92, rFore: -1.02, lLeg: -0.68, rLeg: 0.22,  lLegZ: -0.28, rLegZ: 0.30, lKnee: 1.28, rKnee: 0.76, lFoot: 0.20,  rFoot: 0.26,  lHand: -0.16, rHand: -0.10, lean: 0.08,  twist: 0.14,  headX: 0.04 },
    dive:   { lArm: 0.50,  rArm: 0.44,  lArmZ: -0.34, rArmZ: 0.34, lArmY: -0.22, rArmY: 0.22, lFore: -0.24, rFore: -0.30, lLeg: 0.04,  rLeg: 0.28,  lLegZ: -0.07, rLegZ: 0.08, lKnee: 0.56, rKnee: 0.18, lFoot: 0.72,  rFoot: 0.78,  lHand: -0.18, rHand: -0.18, lean: -0.18, twist: 0.06,  headX: -0.80 },
    spread: { lArm: -0.18, rArm: -0.18, lArmZ: -1.42, rArmZ: 1.42, lArmY: -1.72, rArmY: 1.72, lFore: -0.78, rFore: -0.78, lLeg: 0.26,  rLeg: 0.26,  lLegZ: -0.46, rLegZ: 0.46, lKnee: 0.88, rKnee: 0.88, lFoot: 0.32,  rFoot: 0.32,  lHand: -0.30, rHand: -0.30, lean: -0.34, twist: 0,     headX: -0.62 },
    w: 9.0, z: 0.58, diveW: 13.5, diveZ: 0.64, buffet: 1.0, swayRate: 2.15, swayAmp: 1.08,
  },
  miles: {
    rise:   { lArm: -1.52, rArm: -0.42, lArmZ: -0.40, rArmZ: 0.54, lArmY: -0.12, rArmY: 0.22, lFore: -0.64, rFore: -0.84, lLeg: -1.08, rLeg: 0.38,  lLegZ: -0.18, rLegZ: 0.20, lKnee: 1.54, rKnee: 0.36, lFoot: 0.30,  rFoot: 0.28,  lHand: 0.12,  rHand: 0.18,  lean: 0.14,  twist: -0.22, headX: -0.04 },
    fall:   { lArm: -1.44, rArm: -0.64, lArmZ: -0.72, rArmZ: 0.80, lArmY: -0.38, rArmY: 0.46, lFore: -0.82, rFore: -0.96, lLeg: -0.84, rLeg: 0.32,  lLegZ: -0.22, rLegZ: 0.26, lKnee: 1.38, rKnee: 0.48, lFoot: 0.12,  rFoot: 0.18,  lHand: -0.04, rHand: -0.08, lean: 0.10,  twist: -0.20, headX: 0.06 },
    term:   { lArm: -1.68, rArm: -1.16, lArmZ: -0.96, rArmZ: 1.04, lArmY: -0.66, rArmY: 0.72, lFore: -0.90, rFore: -0.88, lLeg: -0.62, rLeg: 0.28,  lLegZ: -0.30, rLegZ: 0.32, lKnee: 1.32, rKnee: 0.64, lFoot: 0.22,  rFoot: 0.26,  lHand: -0.16, rHand: -0.14, lean: 0.02,  twist: -0.22, headX: 0.02 },
    dive:   { lArm: 0.24,  rArm: 0.60,  lArmZ: -0.46, rArmZ: 0.38, lArmY: -0.35, rArmY: 0.25, lFore: -0.74, rFore: -0.22, lLeg: -0.08, rLeg: 0.34,  lLegZ: -0.12, rLegZ: 0.08, lKnee: 0.74, rKnee: 0.22, lFoot: 0.56,  rFoot: 0.72,  lHand: -0.10, rHand: -0.18, lean: -0.12, twist: -0.16, headX: -0.74 },
    spread: { lArm: -0.14, rArm: -0.22, lArmZ: -1.46, rArmZ: 1.38, lArmY: -1.65, rArmY: 1.78, lFore: -0.86, rFore: -0.72, lLeg: 0.16,  rLeg: 0.32,  lLegZ: -0.48, rLegZ: 0.44, lKnee: 1.02, rKnee: 0.76, lFoot: 0.28,  rFoot: 0.36,  lHand: -0.28, rHand: -0.28, lean: -0.30, twist: -0.12, headX: -0.58 },
    w: 8.4, z: 0.54, diveW: 12.8, diveZ: 0.58, buffet: 1.25, swayRate: 2.35, swayAmp: 1.22,
  },
  gwen: {
    rise:   { lArm: -1.14, rArm: -0.48, lArmZ: -0.68, rArmZ: 0.54, lArmY: -0.16, rArmY: 0.12, lFore: -0.66, rFore: -0.87, lLeg: -0.74, rLeg: 0.06, lLegZ: -0.18, rLegZ: 0.12, lKnee: 1.14, rKnee: 0.62, lFoot: 0.08, rFoot: 0.24, lHand: -0.08, rHand: 0.06, lean: 0.18, twist: -0.12, headX: -0.08 },
    fall:   { lArm: -0.58, rArm: -1.16, lArmZ: -0.94, rArmZ: 0.66, lArmY: -0.38, rArmY: 0.24, lFore: -0.86, rFore: -0.46, lLeg: -0.36, rLeg: -0.08, lLegZ: -0.22, rLegZ: 0.26, lKnee: 0.86, rKnee: 1.08, lFoot: 0.14, rFoot: 0.32, lHand: -0.12, rHand: 0.08, lean: 0.12, twist: 0.22, headX: 0.08 },
    term:   { lArm: -1.32, rArm: -0.86, lArmZ: -0.82, rArmZ: 1.12, lArmY: -0.54, rArmY: 0.54, lFore: -0.76, rFore: -0.48, lLeg: -0.52, rLeg: 0.28, lLegZ: -0.28, rLegZ: 0.2, lKnee: 1.06, rKnee: 0.64, lFoot: 0.22, rFoot: 0.36, lHand: -0.08, rHand: 0.04, lean: 0.04, twist: -0.18, headX: -0.02 },
    dive:   { lArm: 0.32, rArm: 0.64, lArmZ: -0.54, rArmZ: 0.36, lArmY: -0.24, rArmY: 0.24, lFore: -0.48, rFore: -0.26, lLeg: 0.06, rLeg: 0.32, lLegZ: -0.1, rLegZ: 0.06, lKnee: 0.54, rKnee: 0.26, lFoot: 0.42, rFoot: 0.56, lHand: 0.08, rHand: 0.04, lean: -0.14, twist: 0.16, headX: -0.82 },
    spread: { lArm: -0.26, rArm: -0.1, lArmZ: -1.34, rArmZ: 1.42, lArmY: -1.64, rArmY: 1.64, lFore: -0.74, rFore: -0.58, lLeg: 0.2, rLeg: 0.32, lLegZ: -0.42, rLegZ: 0.42, lKnee: 0.82, rKnee: 0.64, lFoot: 0.32, rFoot: 0.42, lHand: -0.2, rHand: -0.2, lean: -0.34, twist: 0.06, headX: -0.64 },
    w: 9.2, z: 0.62, diveW: 14.0, diveZ: 0.68, buffet: 0.78, swayRate: 1.80, swayAmp: 1.12,
  },
  noir: {
    rise:   { lArm: -0.96, rArm: -0.36, lArmZ: -0.42, rArmZ: 0.50, lArmY: 0,     rArmY: 0,    lFore: -1.04, rFore: -0.94, lLeg: -0.96, rLeg: -0.12, lLegZ: -0.20, rLegZ: 0.20, lKnee: 1.42, rKnee: 0.64, lFoot: 0.08,  rFoot: 0.12,  lHand: 0.15,  rHand: 0.15,  lean: 0.28,  twist: -0.14, headX: 0.14 },
    fall:   { lArm: -1.16, rArm: -0.62, lArmZ: -0.64, rArmZ: 0.72, lArmY: -0.28, rArmY: 0.30, lFore: -1.18, rFore: -1.10, lLeg: -0.78, rLeg: 0.06,  lLegZ: -0.24, rLegZ: 0.26, lKnee: 1.28, rKnee: 0.80, lFoot: -0.06, rFoot: -0.04, lHand: 0.06,  rHand: 0.08,  lean: 0.22,  twist: -0.12, headX: 0.12 },
    term:   { lArm: -1.48, rArm: -0.96, lArmZ: -0.76, rArmZ: 0.88, lArmY: -0.44, rArmY: 0.54, lFore: -1.32, rFore: -1.06, lLeg: -0.60, rLeg: 0.14,  lLegZ: -0.28, rLegZ: 0.30, lKnee: 1.24, rKnee: 0.88, lFoot: 0.06,  rFoot: 0.08,  lHand: -0.04, rHand: -0.08, lean: 0.16,  twist: -0.14, headX: 0.06 },
    dive:   { lArm: -1.85, rArm: 0.52,  lArmZ: -0.18, rArmZ: 0.34, lArmY: 0.62,  rArmY: 0.18, lFore: -1.48, rFore: -0.42, lLeg: 0.08,  rLeg: 0.22,  lLegZ: -0.12, rLegZ: 0.12, lKnee: 0.52, rKnee: 0.42, lFoot: 0.36,  rFoot: 0.42,  lHand: -0.18, rHand: 0.15,  lean: 0.06,  twist: 0.14,  headX: -0.68 },
    spread: { lArm: -0.20, rArm: -0.20, lArmZ: -1.36, rArmZ: 1.36, lArmY: -1.72, rArmY: 1.72, lFore: -1.02, rFore: -1.02, lLeg: 0.20,  rLeg: 0.20,  lLegZ: -0.44, rLegZ: 0.44, lKnee: 0.96, rKnee: 0.96, lFoot: 0.15,  rFoot: 0.15,  lHand: -0.28, rHand: -0.28, lean: -0.22, twist: 0,     headX: -0.52 },
    w: 8.6, z: 0.66, diveW: 12.2, diveZ: 0.72, buffet: 0.80, swayRate: 1.55, swayAmp: 0.76,
  },
  incendio: {
    rise:   { lArm: -1.48, rArm: -0.68, lArmZ: -0.42, rArmZ: 0.48, lArmY: -0.12, rArmY: 0.14, lFore: -0.56, rFore: -0.66, lLeg: -0.82, rLeg: 0.36,  lLegZ: -0.14, rLegZ: 0.16, lKnee: 1.22, rKnee: 0.30, lFoot: 0.40,  rFoot: 0.34,  lHand: 0.14,  rHand: 0.14,  lean: 0.12,  twist: 0.12,  headX: -0.04 },
    fall:   { lArm: -1.42, rArm: -0.86, lArmZ: -0.72, rArmZ: 0.76, lArmY: -0.34, rArmY: 0.36, lFore: -0.72, rFore: -0.78, lLeg: -0.64, rLeg: 0.26,  lLegZ: -0.20, rLegZ: 0.24, lKnee: 1.08, rKnee: 0.56, lFoot: 0.12,  rFoot: 0.14,  lHand: -0.08, rHand: -0.08, lean: 0.08,  twist: 0.10,  headX: 0.06 },
    term:   { lArm: -1.64, rArm: -1.24, lArmZ: -0.96, rArmZ: 0.98, lArmY: -0.58, rArmY: 0.58, lFore: -0.82, rFore: -0.82, lLeg: -0.44, rLeg: 0.22,  lLegZ: -0.26, rLegZ: 0.28, lKnee: 1.06, rKnee: 0.70, lFoot: 0.22,  rFoot: 0.24,  lHand: -0.16, rHand: -0.16, lean: 0.02,  twist: 0.06,  headX: 0.02 },
    dive:   { lArm: 0.46,  rArm: 0.46,  lArmZ: -0.28, rArmZ: 0.28, lArmY: -0.18, rArmY: 0.18, lFore: -0.14, rFore: -0.14, lLeg: 0.22,  rLeg: 0.30,  lLegZ: -0.05, rLegZ: 0.05, lKnee: 0.14, rKnee: 0.20, lFoot: 0.76,  rFoot: 0.78,  lHand: -0.16, rHand: -0.16, lean: -0.18, twist: 0,     headX: -0.82 },
    spread: { lArm: -0.18, rArm: -0.18, lArmZ: -1.42, rArmZ: 1.42, lArmY: -1.72, rArmY: 1.72, lFore: -0.76, rFore: -0.76, lLeg: 0.24,  rLeg: 0.24,  lLegZ: -0.45, rLegZ: 0.45, lKnee: 0.86, rKnee: 0.86, lFoot: 0.32,  rFoot: 0.32,  lHand: -0.28, rHand: -0.28, lean: -0.32, twist: 0,     headX: -0.60 },
    w: 8.8, z: 0.58, diveW: 13.0, diveZ: 0.64, buffet: 1.0, swayRate: 2.05, swayAmp: 1.0,
  },
};
// Heavy cable movement keeps the bracers clear of the mask.
SWING_POSES.prowler = SWING_POSES.noir;
ZIP_PROFILES.prowler = ZIP_PROFILES.noir;
AIR_POSES.prowler = AIR_POSES.noir;
const AIR_KEYS = Object.keys(AIR_POSES.incendio.rise);
const _airPose = {};

// Coasting after letting go of a swing: the classic poster leap. Chest pitched over with the head down between
// the shoulders, long open arms with the palms down, the whole body banked under the arm that held the web. One
// knee thrown wide, the other tucked in front, toes pointed. Held while rising and over the top, then it
// unfolds into the follow-through below.
// hold (0..1): how far steering, the glance at the next web point and the drift of the air are kept from
// pulling the shape apart; pitch, roll: rad the whole body tips forward and sideways while it
// is held. Written for a web let go with the model's right hand (swingHand 0), and mirrored for the other.
const SOAR = { lArm: -0.55, rArm: -0.55, lArmZ: -1.95, rArmZ: 1.95, lArmY: -0.25, rArmY: 0.25, lFore: -0.3, rFore: -0.3, lLeg: -1.7, rLeg: -1.45, lLegZ: -0.46, rLegZ: 0.95, lKnee: 2.15, rKnee: 2.1, lFoot: 0.65, rFoot: 0.65, lHand: -0.1, rHand: -0.1, lean: 0.7, twist: 0, headX: 0.45, kneeOut: 0.38, hold: 1, pitch: 0.5, roll: -0.36 };
// Every hero soars like this, new ones included, with no entry needed here. Only what a hero does differently is listed.
const SOAR_POSES = {
  // looser: banked harder, the low arm trailing, the wide leg kicked out longer
  miles: { ...SOAR, rArmZ: 1.8, rFore: -0.45, rKnee: 1.8, roll: -0.44 },
  gwen: { ...SOAR, lFore: -0.46, rFore: -0.32, lean: 0.66, headX: 0.32, kneeOut: 0.24, lFoot: 0.36, rFoot: 0.46 },
  // heavier: elbows bent, hunched lower, less of a bank, the face kept clear of the hat brim
  noir: { ...SOAR, lFore: -0.5, rFore: -0.5, lean: 0.78, headX: 0.2, roll: -0.28, lFoot: 0.4, rFoot: 0.4 },
};
// A dancer's line: rad a foot already pointed in the air points further. One flexed for a landing or a kick stays as it is.
const AIR_POINT = { gwen: 0.42 };
const mirrorPose = (p) => Object.fromEntries(Object.keys(p).map((key) => {
  const from = key[0] === 'l' && key !== 'lean' ? 'r' + key.slice(1) : key[0] === 'r' && key !== 'roll' ? 'l' + key.slice(1) : key;
  return [key, /^[lr].*[YZ]$|^twist$|^roll$/.test(key) ? -p[from] : p[from]];
}));
// The drop after it: still chest down, following the arc. Arms wide and swept back by the air, knees apart and
// loosely bent, feet trailing together behind. dive: rad it tips further forward as the fall builds.
const TRAIL = { lArm: -0.3, rArm: -0.3, lArmZ: -1.75, rArmZ: 1.75, lArmY: -0.45, rArmY: 0.45, lFore: -0.4, rFore: -0.4, lLeg: -0.3, rLeg: -0.55, lLegZ: -0.36, rLegZ: 0.52, lKnee: 1.05, rKnee: 1.3, lFoot: 0.6, rFoot: 0.6, lHand: -0.15, rHand: -0.15, lean: 0.42, twist: 0, headX: -0.3, kneeOut: 0.72, pitch: 0.55, roll: -0.14, dive: 0.3 };
// As with SOAR_POSES: every hero has it, only the differences are listed.
const TRAIL_POSES = {
  miles: { ...TRAIL, rArmZ: 1.6, rFore: -0.6, rKnee: 1.45, roll: -0.2 },
  gwen: { ...TRAIL, lFore: -0.58, rFore: -0.34, lKnee: 0.9, rKnee: 1.16, lean: 0.38, lFoot: 0.32, rFoot: 0.46 },
  noir: { ...TRAIL, lFore: -0.65, rFore: -0.65, lean: 0.5, roll: -0.1, lFoot: 0.35, rFoot: 0.35, dive: 0.22 },
};
// Coming down from a jump: no hero locks into a landing stance on the way. The trick opens into a loose crouch,
// one arm high and one wide, knees gathered unevenly, which the air lifts and stirs until the feet reach for the
// ground. Two shapes each, written for one lead side and
// mirrored for the other, so the same one never comes round twice running. A hero with no entry keeps the trick's own end.
const DESCENTS = {
  miles: { lArm: -0.58, rArm: -1.34, lArmZ: -1.0, rArmZ: 0.8, lFore: -0.8, rFore: -0.55, lLeg: -1.3, rLeg: -0.36, lLegZ: -0.44, rLegZ: 0.32, lLegY: -0.24, rLegY: 0.2, lKnee: 1.88, rKnee: 1.55, lFoot: 0.2, rFoot: 0.35, lHand: -0.1, rHand: 0.1, lean: 0.35, twist: -0.18, torsoZ: -0.12, headX: -0.04, sway: 1.2 },
  // the comic-book crouch: knees wide, one arm out ahead, the other thrown back
  peter: { lArm: -1.45, rArm: 0.3, lArmZ: -0.85, rArmZ: 1.15, lFore: -0.5, rFore: -0.7, lLeg: -1.45, rLeg: -0.72, lLegZ: -0.52, rLegZ: 0.52, lLegY: -0.4, rLegY: 0.34, lKnee: 2.0, rKnee: 1.75, lFoot: 0.36, rFoot: 0.46, lHand: -0.15, rHand: 0.15, lean: 0.42, twist: 0.2, torsoZ: -0.1, headX: -0.08, sway: 1 },
  // long arms, one knee folded, the back leg trailing off a pointed toe
  gwen: { lArm: -0.35, rArm: -1.2, lArmZ: -1.35, rArmZ: 1.1, lFore: -0.3, rFore: -0.38, lLeg: -1.15, rLeg: 0.05, lLegZ: -0.28, rLegZ: 0.2, lLegY: -0.16, rLegY: 0.12, lKnee: 1.8, rKnee: 1.2, lFoot: 0.5, rFoot: 0.66, lHand: 0.12, rHand: -0.12, lean: 0.2, twist: -0.2, torsoZ: 0.1, headX: -0.04, sway: 0.9 },
  // heavy and hunched, elbows bent, the coat doing the work
  noir: { lArm: -0.85, rArm: -0.2, lArmZ: -0.8, rArmZ: 1.0, lFore: -1.1, rFore: -0.9, lLeg: -1.25, rLeg: -0.62, lLegZ: -0.36, rLegZ: 0.36, lLegY: -0.22, rLegY: 0.24, lKnee: 1.9, rKnee: 1.55, lFoot: 0, rFoot: 0.12, lHand: 0, rHand: 0, lean: 0.46, twist: 0.14, torsoZ: -0.08, headX: 0.12, sway: 0.6 },
  incendio: { lArm: -0.5, rArm: -1.4, lArmZ: -1.1, rArmZ: 0.9, lFore: -0.6, rFore: -0.5, lLeg: -1.25, rLeg: -0.3, lLegZ: -0.4, rLegZ: 0.34, lLegY: -0.2, rLegY: 0.18, lKnee: 1.8, rKnee: 1.45, lFoot: 0.3, rFoot: 0.42, lHand: 0, rHand: 0, lean: 0.32, twist: -0.14, torsoZ: -0.1, headX: -0.04, sway: 1 },
};
const DESCENTS_ALT = {
  // the low arm flung back, one leg hanging long
  miles: { ...DESCENTS.miles, lArm: 0.4, rArm: -2.0, lArmZ: -1.2, rArmZ: 0.85, lFore: -0.6, rFore: -0.65, lLeg: -1.5, rLeg: 0.05, lKnee: 2.1, rKnee: 1.05, lean: 0.28, twist: 0.26, torsoZ: 0.12 },
  // chest open, one arm up and the other wide, both knees under him
  peter: { ...DESCENTS.peter, lArm: -2.25, rArm: -0.4, lArmZ: -0.85, rArmZ: 1.55, lFore: -0.55, rFore: -0.4, lLeg: -0.75, rLeg: -1.35, lKnee: 1.45, rKnee: 2.05, lean: 0.3, twist: -0.26, torsoZ: 0.16 },
  // both arms open wide, knees folded together to one side
  gwen: { ...DESCENTS.gwen, lArm: -0.75, rArm: -0.35, lArmZ: -1.5, rArmZ: 1.6, lFore: -0.35, rFore: -0.25, lLeg: -0.7, rLeg: -1.2, lKnee: 1.6, rKnee: 1.95, lean: 0.26, twist: 0.22, torsoZ: -0.14 },
  // one forearm up in front of the brim, the other elbow drawn back, knees tucked
  noir: { ...DESCENTS.noir, lArm: -1.6, rArm: 0.2, lArmZ: -0.55, rArmZ: 1.05, lFore: -1.2, rFore: -0.75, lLeg: -1.05, rLeg: -1.3, lKnee: 1.75, rKnee: 1.95, lean: 0.55, twist: -0.18, torsoZ: 0.1 },
  incendio: { ...DESCENTS.incendio, lArm: 0.35, rArm: -1.9, lArmZ: -1.1, rArmZ: 1.0, lLeg: -1.4, rLeg: -0.05, lKnee: 1.95, rKnee: 1.1, twist: 0.2, torsoZ: 0.1 },
};
// Four in turn: a single jump moves on by one, a double jump by two, and either way both shape and side change soon.
const DESCENT_SETS = Object.fromEntries(Object.keys(DESCENTS).map((id) => {
  const a = DESCENTS[id], b = DESCENTS_ALT[id];
  return [id, [a, b, mirrorPose(b), mirrorPose(a)]];
}));
const DESCENT_KEYS = Object.keys(DESCENTS.peter).filter((key) => key !== 'sway');
const DESCENT_KINDS = new Set(['ground', 'charge', 'chain', 'air']);
/** Open the end of a jump `pose` into the hero's descent. Returns how far it is in, 0..1. */
function descend(pose, id, s, u, fallSpd, steer) {
  const loose = DESCENT_SETS[id]?.[(s.jump.seq ?? 0) & 3];
  if (!loose) return 0;
  // Remote heroes do not measure the ground below them: half gathered suits either end of the fall.
  const left = fallSpd < 3 ? Infinity : s.groundDist === undefined ? 0.27 : s.groundDist / fallSpd;
  const open = smooth(0.7, 1, u);
  const legs = open * smooth(0.1, 0.42, left);
  const upper = open * (0.5 + 0.5 * smooth(0.06, 0.34, left)); // the arms stay out for balance through the touchdown
  if (upper < 0.001) return 0;
  for (const key of DESCENT_KEYS) pose[key] += (loose[key] - pose[key]) * (/Leg|Knee|Foot/.test(key) ? legs : upper);
  // The faster the fall, the higher the arms float; hands and feet lag behind the shoulders and hips.
  const lift = upper * smooth(2, 18, fallSpd);
  pose.lArmZ -= 0.45 * lift; pose.rArmZ += 0.45 * lift;
  pose.lArm -= 0.35 * lift; pose.rArm -= 0.35 * lift;
  pose.lKnee -= 0.35 * legs * lift; pose.rKnee -= 0.35 * legs * lift; // and the legs let down
  pose.flipPitch += 0.24 * legs * (1 - 0.5 * lift); // tipped over the knees, upright again by the time the feet are down
  const t = s.time * 6.2, k = upper * loose.sway;
  const a = Math.sin(t), b = Math.sin(t * 0.71 + 1.2), late = Math.sin(t - 0.9);
  pose.lArm += 0.16 * a * k; pose.rArm -= 0.14 * b * k;
  pose.lArmZ -= 0.12 * b * k; pose.rArmZ += 0.12 * a * k;
  pose.lFore += 0.14 * late * k; pose.rFore -= 0.14 * late * k;
  pose.lHand += 0.2 * late * k; pose.rHand -= 0.2 * late * k;
  pose.torsoZ += 0.05 * b * k;
  const m = legs * loose.sway;
  pose.lKnee += 0.1 * late * m; pose.rKnee += 0.1 * b * m;
  // and he leans into a turn
  pose.bodyRoll -= 0.24 * steer * upper;
  pose.twist += 0.26 * steer * upper;
  return upper;
}
// It unfolds in order, over about a second: m/s of fall over which each part lets go of the soar.
const UNFOLD = { legs: [2, 17], body: [3, 22], arms: [6, 23], head: [10, 27] };
const MIRRORED = new Map([SOAR, TRAIL, ...Object.values(SOAR_POSES), ...Object.values(TRAIL_POSES)].map((p) => [p, mirrorPose(p)]));
const handed = (p, hand) => (hand === 1 ? MIRRORED.get(p) : p);
const _flight = {};
/**
 * The pose of a hero who let go of a web with `hand` and now falls at `fallSpd`, part way from SOAR to TRAIL.
 * settled: 0..1, skips the soar, for a fall that did not start from a web.
 */
function swingFlight(id, hand, fallSpd, settled = 0) {
  const soar = handed(SOAR_POSES[id] ?? SOAR, hand), trail = handed(TRAIL_POSES[id] ?? TRAIL, hand);
  const part = (p) => Math.max(settled, smooth(p[0], p[1], fallSpd));
  const legs = part(UNFOLD.legs), body = part(UNFOLD.body), arms = part(UNFOLD.arms), head = part(UNFOLD.head);
  for (const key in soar) {
    const u = /Leg|Knee|Foot|kneeOut/.test(key) ? legs : /Arm|Fore|Hand/.test(key) ? arms : key === 'headX' ? head : body;
    _flight[key] = soar[key] + ((trail[key] ?? soar[key]) - soar[key]) * u;
  }
  _flight.pitch += trail.dive * smooth(12, 40, fallSpd);
  _flight.hold = soar.hold * (1 - 0.4 * body); // the turn may bend him a little once he is falling
  _flight.gaze = soar.hold * (1 - head);
  return _flight;
}

const _pose = new Array(15).fill(0);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const pos = (x) => (x > 0 ? x : 0);

const _v = new THREE.Vector3();
const _atkPose = {};
const _jumpPose = {};

function wrapAngle(a) {
  return ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

const strideAngle = (amp, sprint) => 0.45 + amp * 0.65 + sprint * 0.1; // leg swing either side of vertical

// How each hero stands. feet: [half width, stagger, right toe-out, left toe-out] (m, rad);
// arm: [swing, in(+)/out(-), twist, elbow]; hip: how far the weight settles onto one leg;
// hold: seconds between weight shifts; soft: metres the knees give; breath: rate, depth.
const STANCES = {
  prowler: { feet: [0.18, 0.05, 0.19, 0.22], soft: 0.04, lean: 0.11, headX: 0.06, hip: 0.52, hold: 7, glance: 0.42, arm: [0.06, 0.03, 0.15, -0.38], breath: [1.1, 1.15] },
  incendio: { feet: [0.13, 0.03, 0.12, 0.12], soft: 0.025, lean: 0.03, headX: 0, hip: 0.7, hold: 6, glance: 0.5, arm: [0.05, 0.08, 0, -0.28], breath: [1.7, 1] },
  // loose and restless, on the balls of his feet
  miles: { feet: [0.115, 0.06, 0.1, 0.22], soft: 0.04, lean: 0.05, headX: 0.02, hip: 0.9, hold: 4, glance: 0.7, bounce: 0.003, arm: [0.04, 0.02, 0.1, -0.38], breath: [1.9, 1] },
  // a dancer's carriage: tall, narrow, turned out, hip cocked
  gwen: { feet: [0.095, 0.07, 0.15, 0.4], soft: 0.012, lean: -0.03, headX: -0.02, hip: 1.15, hold: 6, glance: 0.55, arm: [0.1, -0.02, 0.1, -0.3], breath: [1.6, 0.8] },
  // wide, heavy and still under the brim
  noir: { feet: [0.17, 0.05, 0.2, 0.2], soft: 0.03, lean: 0.1, headX: 0.1, hip: 0.55, hold: 9, glance: 0.4, arm: [0, 0, 0.1, -0.35], breath: [1.2, 1.2] },
  // slouched on one leg, seen it all
  peter: { feet: [0.13, 0.05, 0.12, 0.3], soft: 0.025, lean: 0.07, headX: 0.04, hip: 1.1, hold: 5, glance: 0.6, arm: [0.06, 0.04, 0.1, -0.3], breath: [1.5, 1.1] },
};

// Subtle per-character run/sprint gait personality (all grounded and athletic).
// lean: extra torso lean; bob: vertical CG shift; bounce: stride bounce scale;
// knee: knee-lift scale; armOut: elbow clearance from ribs; fore: extra elbow tuck;
// armAsym: subtle L/R elbow pump asymmetry; twist: torso twist scale;
// hipZ: pelvis hip-drop scale; toe: extra push-off toe point.
const RUN_STYLES = {
  prowler:  { lean: 0.13,  bob: -0.036, bounce: 0.79, knee: 1.03, armOut: 0.08, fore: -0.16, armAsym: 0.02, twist: 0.94, hipZ: 0.85, toe: -0.02 },
  incendio: { lean: 0.00,  bob:  0.000, bounce: 1.00, knee: 1.00, armOut: 0.04,  fore:  0.00, armAsym: 0.00, twist: 1.00, hipZ: 1.00, toe:  0.00 },
  miles:    { lean: 0.04,  bob: -0.010, bounce: 1.18, knee: 1.06, armOut: 0.06,  fore: -0.05, armAsym: 0.14, twist: 1.14, hipZ: 1.12, toe:  0.06 },
  gwen:     { lean: -0.06, bob:  0.012, bounce: 0.84, knee: 0.96, armOut: 0.025, fore:  0.06, armAsym: 0.00, twist: 0.92, hipZ: 1.08, toe:  0.18 },
  noir:     { lean: 0.11,  bob: -0.032, bounce: 0.80, knee: 0.92, armOut: 0.02,  fore: -0.20, armAsym: 0.00, twist: 0.86, hipZ: 0.82, toe: -0.05 },
  peter:    { lean: 0.02,  bob:  0.000, bounce: 1.04, knee: 1.12, armOut: 0.045, fore: -0.04, armAsym: 0.00, twist: 1.06, hipZ: 1.00, toe:  0.04 },
};

// Sleek prowling Spider-Man wall-crawl personality per hero: chest hugging close to the wall
// (half the standing clearance, predatory prowl), elongated legs up on the balls/toes,
// long unhurried strides, and clean knee clearance outside the facade.
const CLIMB_STYLES = {
  incendio: { handX: 0.26, handY: 1.68, footX: 0.15, footY: 0.14, scale: 1.00, hipsPZ: 0.12, bob: -0.02, lean: 0.26, armOut: 0.07, kneeOut: 0.11, ikKneeOut: 0.36, pointToe: 0.0, headOff: 0.00, surge: 0.038, w: 17, z: 0.80 },
  peter:    { handX: 0.26, handY: 1.66, footX: 0.17, footY: 0.15, scale: 1.01, hipsPZ: 0.19, tuck: 0.24, bob: -0.04, lean: 0.28, armOut: 0.09, kneeOut: 0.13, ikKneeOut: 0.39, pointToe: 0.0, headOff: 0.02, surge: 0.042, w: 18, z: 0.78 },
  miles:    { handX: 0.24, handY: 1.68, footX: 0.14, footY: 0.15, scale: 1.00, hipsPZ: 0.12, bob: -0.01, lean: 0.25, armOut: 0.07, kneeOut: 0.10, ikKneeOut: 0.35, pointToe: 0.0, headOff: -0.02, surge: 0.046, w: 19, z: 0.75 },
  gwen:     { handX: 0.26, handY: 1.70, footX: 0.12, footY: 0.13, scale: 0.94, hipsPZ: 0.12, bob:  0.01, lean: 0.22, armOut: 0.06, kneeOut: 0.08, ikKneeOut: 0.30, pointToe: 0.55, headOff: -0.05, surge: 0.034, w: 18, z: 0.80 },
  noir:     { handX: 0.27, handY: 1.64, footX: 0.18, footY: 0.14, scale: 1.03, hipsPZ: 0.10, bob: -0.05, lean: 0.30, armOut: 0.09, kneeOut: 0.13, ikKneeOut: 0.38, pointToe: 0.0, headOff: 0.12, surge: 0.032, w: 14, z: 0.86 },
};

// Resting on a wall, held by one hand: free arm [swing, out, elbow], how far the trunk hangs away
// from the holding hand, lean and gaze.
export const CLIMB_TURN = 8; // 1/s: how fast a climber swings round to a new heading, easing in and out
export const CLIMB_TURN_LEAD = 1; // rad: most of a turn that pulls at once, so an about-turn sweeps at an even pace instead of whipping
const CLIMB_TURN_PULL = 18; // 1/s
const _ahead = { a: 0, v: 0, pull: 0, dir: 0 };
/** How far (rad) a turn will have come `t` seconds from now. */
export function climbTurnIn(turn, goal, t) {
  Object.assign(_ahead, turn);
  let sum = 0;
  for (let left = t; left > 1e-6; left -= 1 / 60) {
    climbTurn(_ahead, goal, Math.min(left, 1 / 60));
    sum += _ahead.v * Math.min(left, 1 / 60);
  }
  return sum;
}
const TURN_ON = 2.4; // rad: past this a turn carries on the way round the last one went
/** How far (rad, signed) a climber at angle `a` still turns to face `goal`. About-turns keep circling the same
 * way (`dir`, the sign of the last turn), so back and forth is a run of U-turns, not a wiper blade. */
export function climbTurnLeft(a, goal, dir) {
  const d = wrapAngle(goal - a);
  return dir && Math.abs(d) > TURN_ON && Math.sign(d) !== dir ? d + dir * TAU : d;
}
/** Advance a turn { a, v, pull, dir } toward `goal`. Returns what is left of it. player.js runs the same turn to steer by. */
export function climbTurn(t, goal, dt) {
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  let d = climbTurnLeft(t.a, goal, t.dir);
  if (Math.abs(d) > 0.3) t.dir = Math.sign(d);
  for (let i = 0; i < n; i++) {
    // the pull itself builds up and lets go, so the body leans into a turn instead of being kicked into it
    t.pull += (clamp(d, -CLIMB_TURN_LEAD, CLIMB_TURN_LEAD) - t.pull) * Math.min(1, CLIMB_TURN_PULL * h);
    t.v += (CLIMB_TURN * CLIMB_TURN * t.pull - 2.2 * CLIMB_TURN * t.v) * h;
    d -= t.v * h;
    t.a += t.v * h;
  }
  t.a = wrapAngle(t.a);
  return d;
}
const PERCH_AFTER = 2.5; // s
const PERCHES = {
  incendio: { arm: [0.1, 0.35, -0.4], hang: -0.1, lean: 0.05, headX: 0.05 },
  peter: { arm: [-0.2, 0.32, -0.6], hang: -0.12, lean: 0.12, headX: 0.08 }, // slouched, arm slung over the knee
  miles: { arm: [0.25, 0.55, -0.25], hang: -0.2, lean: 0, headX: 0 }, // hanging right out
  gwen: { arm: [0.3, 0.6, -0.3], hang: -0.22, lean: -0.08, headX: -0.05 }, // an open line, like a held arabesque
  noir: { arm: [0.05, 0.2, -0.5], hang: -0.06, lean: 0.14, headX: 0.2 }, // brooding at the street
};

/**
 * Procedural pose for the box rig (and, through characterRig.js, the skinned heroes).
 * s: { swinging, zipping, flip, tilt, hSpeed, vy, grounded, climbing, climbVel,
 *      climbSide (m/s along the wall toward the figure's +x), wallYaw (heading into the wall),
 *      grid (colliders to find holds in), sprint,
 *      vx, vz (world velocity), look (world Vector3 worth looking at, or null), lookHard (never look away),
 *      survey (world direction the camera looks while on a wall, or null),
 *      time, tension, anchor (world Vector3 of the rope pivot while swinging),
 *      swingHand (0=armL/right, 1=armR/left), swingAge, catchImpact,
 *      pumping, steer (-1..1), skim (0..1), swingVariant (0|1|2), charId,
 *      diving (boolean, Shift head-first dive), spread (0..1, Space air-brake),
 *      airSteerX (-1..1 local left/right), airSteerZ (-1..1 local fwd/back), groundDist (m to floor below),
 *      tetherRun (on foot with a web line still in hand; swinging is then false),
 *      swingHop (0..1, optional ground-hop takeoff anticipation), nextAnchor (Vector3 | null, target for swingHop),
 *      jump: { id, u, seq } | null,
 *      move (MOVE id), moveU (0..1),
 *      attack: { id, u, seq, target (optional world Vector3 for web-pull aiming) } | null }
 */
export function animate(rig, dt, s) {
  const { armL, armR, legL, legR, torso, hips, head } = rig;
  const g = rig.group;
  rig._sp ??= {};
  const vy = s.vy ?? 0;
  const moving = s.hSpeed > 0.5 && s.move !== MOVE.PERCH; // settling onto a ledge is not a walk
  const amp = Math.min(s.hSpeed / 12, 1);
  const sprint = s.sprint && moving ? 1 : 0;
  const cadence = Math.max(4, Math.min(s.hSpeed, 18) / (0.9 * strideAngle(amp, sprint)));

  const move = s.attack ? MOVE.NONE : (s.move ?? MOVE.NONE);
  const streetMove = move === MOVE.VAULT || move === MOVE.POLE_L || move === MOVE.POLE_R || move === MOVE.BAR || move === MOVE.SKID;
  const mu = clamp(s.moveU ?? 0, 0, 1);
  const wallRun = move === MOVE.RUN_LEFT || move === MOVE.RUN_RIGHT || move === MOVE.RUN_UP;
  const flip = move === MOVE.ROLL ? mu * TAU + 0.001 : (s.flip || 0);

  // landing absorb: knees and hips soak up touchdowns cleanly (even crisp terrestrial hops)
  const airborneBefore = rig._wasGrounded === false;
  if (s.grounded && airborneBefore && !s.climbing && !s.swinging) {
    const down = -(rig._prevVy ?? 0);
    const hit = down > 5.2 ? Math.max(0.22, clamp((down - 4.5) / 16, 0, 1)) : clamp((down - 3.5) / 16, 0, 1);
    if (hit > (rig._land ?? 0)) rig._land = s.tetherRun ? Math.min(hit, 0.3) : hit; // a stride, not a landing
  }
  rig._barT = move === MOVE.SKID ? (rig._barT ?? 0) + dt : 0; // s hanging from the helicopter
  if (move === MOVE.SKID) rig._bar ??= barRest();
  rig._sitT = move === MOVE.REFLECT ? (rig._sitT ?? 0) + dt : 0; // s in a pew
  if (move === MOVE.REFLECT) rig._sit ??= sitRest();
  rig._wasGrounded = s.grounded;
  rig._prevVy = vy;
  const landDecay = moving && s.grounded && move === MOVE.NONE ? 8.2 : 5.2;
  rig._land = (rig._land ?? 0) * Math.exp(-dt * landDecay);
  if (move === MOVE.ROLL) rig._land = 0; // the roll soaks it up
  if (move === MOVE.RECOVER) rig._land = Math.max(rig._land, 1 - mu * mu);
  const land = rig._land;

  // breathing: quickens and deepens with exertion, then takes a few seconds to settle
  const [breathRate, breathDepth] = (STANCES[s.charId] ?? STANCES.incendio).breath;
  const effort = s.attack || s.climbing || s.swinging || sprint ? 1 : 0;
  rig._exert = damp(rig._exert ?? 0, effort, dt, effort ? 0.25 : 0.16);
  rig._breath = (rig._breath ?? 0) + dt * breathRate * (1 + 1.6 * rig._exert);
  rig.breath = (Math.sin(rig._breath) + 0.25 * Math.sin(rig._breath * 2)) * breathDepth * (1 + 1.3 * rig._exert);

  // momentum on foot: acceleration along and across the heading, smoothed (m/s^2)
  const heading = g.rotation.y;
  const vx = s.vx ?? 0, vz = s.vz ?? 0;
  rig._mo ??= { vx, vz, fwd: 0, brake: 0, pivot: 0, lead: 0, yaw: heading, rate: 0 };
  const mo = rig._mo;
  const afoot = s.grounded && !s.climbing && !s.swinging && !s.attack && (move === MOVE.NONE || move === MOVE.RECOVER || move === MOVE.CHARGE);
  const running = moving && (afoot || wallRun) && !s.jump;
  if (running) {
    // Resume on the foot already reaching forward, just before heel strike.
    if (!rig._running) {
      const rightAhead = legR.pivot.rotation.x < legL.pivot.rotation.x;
      rig._phase = (rightAhead ? Math.PI : 0) - STRIKE;
    }
    rig._phase += s.sling ? -dt * cadence : dt * cadence; // hauling the slingshot he walks backwards
  }
  rig._running = running;
  if (dt > 0) {
    const ax = clamp((vx - mo.vx) / dt, -70, 70), az = clamp((vz - mo.vz) / dt, -70, 70);
    const along = Math.hypot(vx, vz) > 0.5 ? (vx * ax + vz * az) / Math.hypot(vx, vz) : ax * Math.sin(heading) + az * Math.cos(heading);
    mo.fwd = damp(mo.fwd, afoot ? along : 0, dt, 12);
    let turn = heading - mo.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
    mo.rate = damp(mo.rate, clamp(turn, -14, 14), dt, 14);
    const wantBrake = s.braking !== undefined ? (s.braking && mo.fwd < -14) : (mo.fwd < -28 && s.hSpeed <= 15.5);
    const braking = afoot && wantBrake && s.hSpeed > 1;
    if (braking && mo.brake < 0.1) mo.lead = Math.sin(rig._phase) > 0 ? 1 : 0; // whichever leg is in front takes it
    mo.brake = damp(mo.brake, braking ? 1 : 0, dt, braking ? 26 : 6);
    mo.pivot = damp(mo.pivot, afoot ? clamp(mo.rate / 8, -1, 1) : 0, dt, 12);
    mo.vx = vx; mo.vz = vz; mo.yaw = heading;
  }

  let lLeg = 0, rLeg = 0, lKnee = 0, rKnee = 0, lArm = 0, rArm = 0, lFore = 0, rFore = 0;
  let lArmZ = 0, rArmZ = 0;
  let lLegZ = 0, rLegZ = 0;
  let lean = 0, bob = 0, twist = 0, torsoZ = 0;
  let hipsX = 0, hipsY = 0, bodyPitch = 0, bodyRoll = 0, climbLean = 0, jumpFlip = 0;
  // finer joints: limb twist about the bone, ankles, wrists, pelvis roll and shift, gaze
  let lArmY = 0, rArmY = 0, lLegY = 0, rLegY = 0;
  let lFoot = 0, rFoot = 0, lHand = 0, rHand = 0;
  let hipsZ = 0, hipsPX = 0, hipsPZ = 0, headX = 0, headY = 0, headZ = 0;
  let headTrack = 1; // how much the head counters the trunk (0 while tucking)
  let w = 16, z = 0.85; // limb spring for this mode
  let falling = 0; // how much of a fall the loose limbs feel (ragdoll.js)
  let held = 0, gazeHeld = 0, tipped = 0, heldPitch = 0, heldRoll = 0; // flight after a swing (swingFlight)
  let aimR = false, aimL = false;
  let aimTarget = null, aimTargetL = null, aimTargetR = null;
  let zipArm = null;
  const charId = s.charId || 'incendio';

  const enteringZip = s.zipping && !rig._wasZip;
  rig._wasZip = Boolean(s.zipping);

  const atkSpec = s.attack ? getAttack(s.attack.id) : null;
  const atkKey = atkSpec ? `${s.attack.id}:${s.attack.seq ?? 0}` : null;
  if (atkKey !== rig._lastAtkKey) {
    // Wrap hip spin & body roll cleanly on attack start/end so spins never unwind backwards
    if (rig._sp.hipsY) rig._sp.hipsY[0] = wrapAngle(rig._sp.hipsY[0]);
    if (rig._sp.roll) rig._sp.roll[0] = wrapAngle(rig._sp.roll[0]);
    rig._lastAtkKey = atkKey;
  }

  const jumpSpec = (!atkSpec && !s.swinging && !s.climbing && !wallRun && move !== MOVE.MANTLE && move !== MOVE.OVERHANG && move !== MOVE.ALIGHT && move !== MOVE.ROLL && s.jump) ? getJumpTrick(s.jump.id) : null;
  const jumpKey = jumpSpec ? `${s.jump.id}:${s.jump.seq ?? 0}` : move === MOVE.VAULT ? `vault${s.vault}` : null;
  const jumpChanged = jumpKey !== rig._lastJumpKey;
  if (jumpChanged) {
    // Wrap spin & roll springs cleanly on trick start/end so 360/720 spins never unwind backwards
    if (rig._sp.hipsY) rig._sp.hipsY[0] = wrapAngle(rig._sp.hipsY[0]);
    if (rig._sp.roll) rig._sp.roll[0] = wrapAngle(rig._sp.roll[0]);
    rig._lastJumpKey = jumpKey;
  }

  // free-fall posture blending (Shift dive, Space spread, entry impulse, pull-out flare)
  const freeAir = !streetMove && !s.grounded && !s.climbing && !s.swinging && !wallRun && !atkSpec && !jumpSpec
    && flip <= 0 && move !== MOVE.MANTLE && move !== MOVE.OVERHANG && move !== MOVE.ALIGHT && move !== MOVE.ROLL && move !== MOVE.SLIDE && move !== MOVE.POST;
  const fallSpd = Math.max(0, -vy);
  const wantDive = freeAir && Boolean(s.diving) && !(s.spread > 0.02) && fallSpd > 1.5
    ? smooth(1.5, 14, fallSpd)
    : 0;
  const wantSpread = freeAir ? clamp(s.spread ?? 0, 0, 1) : 0;
  const prevDive = rig._dive ?? 0;
  rig._dive = damp(prevDive, wantDive, dt, wantDive > prevDive ? 9.5 : 11);
  rig._spread = damp(rig._spread ?? 0, wantSpread, dt, wantSpread > (rig._spread ?? 0) ? 10 : 12);
  if (wantDive > 0.25) {
    rig._diveAge = (rig._diveAge ?? 0) + dt;
  } else {
    if (prevDive > 0.45 && (rig._diveAge ?? 0) > 0.16 && freeAir && fallSpd > 12) rig._pullOut = 1;
    rig._diveAge = 0;
  }
  rig._pullOut = (rig._pullOut ?? 0) * Math.exp(-dt * 5.5);
  // Leaving a web, however it went (a swing, a zip, a line dropped before it caught), opens into the soar.
  // Tricks, attacks and a launch off a ledge only interrupt it; it lasts until he touches something.
  if (s.swinging) {
    rig._soaring = move !== MOVE.HANG;
    rig._soarHand = s.swingHand; // the arm that held the line stays high
  } else if ((s.grounded && move !== MOVE.MANTLE) || s.climbing || wallRun || move === MOVE.POST) rig._soaring = false;
  const wantSoar = freeAir && rig._soaring ? 1 : 0; // all the way down: swingFlight() works out which pose
  rig._soar = s.swinging || s.grounded ? 0 : damp(rig._soar ?? 0, wantSoar, dt, wantSoar > (rig._soar ?? 0) ? 14 : 6);
  // Any other real fall (off a roof, the end of a jump) tips over into the same chest-down drop, leaning to
  // the other side each time. Small hops never get fast enough for it.
  const wantDrop = freeAir && !rig._soaring ? smooth(5, 15, fallSpd) : 0;
  if (wantDrop > 0 && !rig._drop) rig._soarHand = rig._soarHand === 1 ? 0 : 1;
  rig._drop = s.swinging || s.grounded ? 0 : damp(rig._drop ?? 0, wantDrop, dt, 6);
  rig._airSteerX = damp(rig._airSteerX ?? 0, freeAir ? clamp(s.airSteerX ?? 0, -1, 1) : 0, dt, 9);
  rig._airSteerLag = damp(rig._airSteerLag ?? 0, rig._airSteerX, dt, 4.5); // the limbs hear about a turn after the trunk
  rig._airSteerZ = damp(rig._airSteerZ ?? 0, freeAir ? clamp(s.airSteerZ ?? 0, -1, 1) : 0, dt, 9);

  if (atkSpec) {
    const u = clamp(s.attack.u ?? 0, 0, 1);
    sampleAttackPose(atkSpec, u, _atkPose);
    lArm = _atkPose.lArm; rArm = _atkPose.rArm;
    lArmZ = _atkPose.lArmZ; rArmZ = _atkPose.rArmZ;
    lArmY = _atkPose.lArmY; rArmY = _atkPose.rArmY;
    lFore = _atkPose.lFore; rFore = _atkPose.rFore;
    lLeg = _atkPose.lLeg; rLeg = _atkPose.rLeg;
    lLegZ = _atkPose.lLegZ; rLegZ = _atkPose.rLegZ;
    lKnee = _atkPose.lKnee; rKnee = _atkPose.rKnee;
    lFoot = _atkPose.lFoot ? _atkPose.lFoot : (atkSpec.char === 'gwen' ? 0.44 : 0);
    rFoot = _atkPose.rFoot ? _atkPose.rFoot : (atkSpec.char === 'gwen' ? 0.44 : 0);
    lean = _atkPose.lean; twist = _atkPose.twist; torsoZ = _atkPose.torsoZ;
    bob = _atkPose.bob;
    hipsY = _atkPose.hipsY;
    // Load the rear leg before contact and rotate the pelvis ahead of the ribs.
    const phase = u - (atkSpec.hitTime ?? 0.4);
    const transfer = Math.sin(clamp(phase * 6 + 0.7, -Math.PI, Math.PI)) * Math.sin(Math.PI * u);
    hipsPZ += 0.085 * transfer;
    hipsY += clamp(twist, -1, 1) * 0.24 * transfer;
    bob -= 0.055 * Math.abs(transfer);
    bodyPitch = _atkPose.bodyPitch;
    bodyRoll = _atkPose.bodyRoll;
    w = atkSpec.w ?? 32;
    z = atkSpec.z ?? 0.76;

    // During the cast phase of a Web Sling & Pull, aim the shooting hand(s) straight at the world target
    if (atkSpec.aimHands && s.attack.target && u < (atkSpec.pullPeak ?? 0.42)) {
      aimTarget = s.attack.target;
      if (atkSpec.aimHands === 'both' || atkSpec.aimHands === 'left') aimR = true;  // box armR = model left hand
      if (atkSpec.aimHands === 'both' || atkSpec.aimHands === 'right') aimL = true; // box armL = model right hand
    }
  } else if (flip > 0) {
    // release flip: arms sweep up, snap into a tight tuck (hands on shins), then open
    // out over the last third to spot the landing
    const p = clamp(flip / TAU, 0, 1);
    const t1 = smooth(0, 0.22, p), t2 = move === MOVE.ROLL ? smooth(0.78, 1, p) : smooth(0.58, 0.95, p);
    const k = (a, b, c) => a + (b - a) * t1 + (c - b) * t2; // start -> tuck -> open
    lArm = k(-2.4, -0.8, -1.3); rArm = k(-2.4, -0.7, -1.2);
    lArmZ = k(-0.35, 0.18, -1.05); rArmZ = -k(-0.35, 0.18, -1.0);
    lFore = k(-0.3, -1.75, -0.35); rFore = k(-0.3, -1.65, -0.4);
    lHand = k(0, 0.5, -0.2); rHand = lHand;
    lLeg = k(0.25, -1.95, -0.55); rLeg = k(0.3, -1.8, -0.35); // a touch asymmetric
    lKnee = k(0.45, 2.45, 0.55); rKnee = k(0.55, 2.3, 0.75);
    lLegZ = -k(0.02, 0.12, 0.12); rLegZ = k(0.02, 0.12, 0.16);
    lFoot = rFoot = k(0.35, 0.55, -0.05);
    lean = k(-0.15, 0.7, 0.12);
    headX = k(-0.2, 0.45, -0.25);
    headTrack = 1 - t1 + t2;
    w = 26; z = 0.85;
  } else if (move === MOVE.ALIGHT) {
    // Over the top of a spire or parapet and down onto it: press up with the legs trailing
    // clear behind, tuck the knees while crossing, then reach down with both feet together.
    const c = CATCHES[charId] ?? CATCHES.incendio;
    const tuck = smooth(0.3, 0.58, mu), reach = smooth(0.72, 1, mu), open = smooth(0.4, 0.85, mu);
    const mix = (a, b, k) => a + (b - a) * k;
    lLeg = mix(mix(0.2, -1.5, tuck), -0.95, reach); rLeg = mix(mix(0.12, -1.42, tuck), -0.95, reach);
    lKnee = mix(mix(0.4, 2.15, tuck), 1.5, reach); rKnee = mix(mix(0.55, 2.1, tuck), 1.5, reach);
    lLegZ = -0.06 - 0.22 * tuck; rLegZ = -lLegZ;
    lFoot = rFoot = mix(0.5, -0.25, tuck);
    const push = -1.75 + 1.35 * smooth(0, 0.4, mu); // hands press down past the hips
    const [lx, lz, le] = c.arms[0] ?? [-0.7, 0.45, -0.35], [rx, rz, re] = c.arms[1] ?? [-0.7, 0.45, -0.35];
    lArm = mix(push, lx, open); rArm = mix(push, rx, open);
    lArmZ = -mix(0.2, lz, open); rArmZ = mix(0.2, rz, open);
    lFore = mix(-0.5, le, open); rFore = mix(-0.5, re, open);
    lean = mix(0.12, 0.42, tuck);
    headX = 0.2 * open; // eyes on the landing
    w = 26; z = 0.88;
  } else if (move === MOVE.MANTLE) {
    // hands plant on the edge and press down past the hips while the knees drive up and over
    const press = smooth(0.05, 0.65, mu), open = smooth(0.6, 1, mu);
    lArm = -2.4 + 2.6 * press; rArm = -2.2 + 2.5 * press;
    lArmZ = -0.2; rArmZ = 0.2;
    lFore = -0.9 + 0.7 * press; rFore = -0.8 + 0.6 * press;
    lHand = rHand = -0.7 * press * (1 - open);
    lLeg = -0.3 - 1.4 * press + 1.0 * open; rLeg = 0.1 - 1.1 * press + 1.2 * open;
    lKnee = 0.7 + 1.3 * press - 1.4 * open; rKnee = 0.5 + 1.2 * press - 1.2 * open;
    lLegZ = -0.15; rLegZ = 0.15;
    lean = 0.25 + 0.35 * press - 0.3 * open;
    w = 24; z = 0.85;
  } else if (move === MOVE.OVERHANG) {
    // Out from under a landing and over its edge: coil on the wall, throw the arms up and let the legs
    // trail, pull through with one knee leading, then open toward the wall for the next hold.
    const load = 1 - smooth(0, 0.16, mu), reach = smooth(0.05, 0.3, mu), press = smooth(0.42, 0.72, mu), open = smooth(0.7, 1, mu);
    const mix = (a, b, c, d) => (a + (b - a) * reach) + (c - b) * press + (d - c) * open;
    lArm = mix(-1.5, -2.95, -0.5, -2.0); rArm = mix(-1.5, -2.75, -0.35, -1.6);
    lArmZ = -mix(0.3, 0.12, 0.35, 0.3); rArmZ = mix(0.3, 0.16, 0.35, 0.3);
    lFore = mix(-0.9, -0.15, -0.35, -0.4); rFore = mix(-0.9, -0.3, -0.35, -0.8);
    lLeg = mix(-1.0, 0.45, -1.9, -0.85); rLeg = mix(-0.7, 0.2, -1.35, -1.15);
    lKnee = mix(1.4, 0.35, 2.0, 0.8); rKnee = mix(1.1, 0.75, 1.9, 1.3);
    lLegZ = -mix(0.3, 0.1, 0.35, 0.3); rLegZ = mix(0.3, 0.16, 0.45, 0.3);
    lFoot = rFoot = 0.55;
    lean = mix(0.3, -0.25, 0.65, 0.26);
    bodyPitch = -0.3 * reach * (1 - press) + 0.12 * press * (1 - open);
    twist = 0.3 * reach * (1 - press) - 0.25 * press * (1 - open);
    torsoZ = 0.12 * press * (1 - open);
    bob = -0.1 * load;
    headX = mix(-0.5, -0.45, 0.1, -0.35); // eyes on the edge, then on the wall above
    w = 22; z = 0.8;
  } else if (s.swinging && move === MOVE.HANG) {
    // upside down on the line. The half somersault itself is hangFlip, further down
    const h = HANGS[charId] ?? HANGS.incendio;
    const holds = [h.grip[0] !== null && (!h.arm || s.swingHand === 0), h.grip[1] !== null && (!h.arm || s.swingHand !== 0)];
    const drift = Math.sin(s.time * 0.9), lag = Math.sin(s.time * 0.9 - 0.9);
    lArm = -0.45; lArmZ = 0.3; lFore = -1.0;
    rArm = -0.45; rArmZ = -0.3; rFore = -1.0;
    if (h.arm) { // the free arm hangs toward the street and trails the sway
      const [x, out, elbow] = h.arm;
      if (holds[0]) { rArm = x + 0.06 * lag; rArmZ = out + 0.04 * drift; rFore = elbow; }
      else { lArm = x + 0.06 * lag; lArmZ = -out + 0.04 * drift; lFore = elbow; }
    }
    // frog legs; bodyContacts.js closes the feet on the line
    lLeg = -1.1; rLeg = -1.1; lLegZ = -0.85; rLegZ = 0.85; lLegY = -0.7; rLegY = 0.7;
    lKnee = 1.9; rKnee = 1.9; lFoot = rFoot = 0.5;
    if (h.feet[0]?.at < 0.25) { lLeg = -0.25; lLegZ = 0.1; lLegY = 0; lKnee = 0.2; lFoot = 0.9; }
    if (h.legs?.[0]) { [lLeg, lLegZ, lKnee] = h.legs[0]; lLeg += 0.05 * lag; lLegY = -0.3; }
    if (h.legs?.[1]) { [rLeg, rLegZ, rKnee] = h.legs[1]; rLeg += 0.05 * lag; rLegY = 0.3; rFoot = 0.6; }
    lean = h.lean; torsoZ = 0.035 * drift;
    headX = h.head; headY = 0.5 * Math.sin(s.time * 0.37) * Math.sin(s.time * 0.23);
    w = 10; z = 0.75;
  } else if (s.swinging) {
    const swingHand = s.swingHand === 0 ? 0 : 1; // 1 = armR (model left), 0 = armL (model right)
    const tension = s.tension ?? 1;
    const st = clamp(s.steer ?? 0, -1, 1);
    const sk = clamp(s.skim ?? 0, 0, 1);
    const age = s.swingAge ?? 1;
    const variant = s.swingVariant ?? 0;
    aimTarget = s.anchor;

    let webFore = -0.05 - 0.4 * (1 - tension); // the rope arm locks out as the line goes taut
    let webHand = 0;

    if (s.zipping) {
      // 3-stage explosive slingshot web-zip:
      //   1) Web out: deep coiled crunch & full-extension reach straight at the anchor (thwip)
      //   2) Lat pull / row heave: one violent full-body kip & heave ripping elbows behind ribs (grip)
      //   3) Release web & propel: fling arms wide/back past hips into a streamlined launch (blade)
      const prof = ZIP_PROFILES[charId] || ZIP_PROFILES.incendio;
      let overhead = 0.55;
      let distToAnchor = Infinity;
      if (s.anchor && g.parent) {
        const p = g.parent.position;
        const dx = s.anchor.x - p.x, dy = s.anchor.y - (p.y + 1.3), dz = s.anchor.z - p.z;
        distToAnchor = Math.hypot(dx, dy, dz);
        if (distToAnchor > 0.5) overhead = smooth(-0.20, 0.45, dy / distToAnchor);
      }

      const latched = s.zipLatched ?? (age >= 0.10);
      const latchAge = latched ? (s.zipLatchAge ?? Math.max(0, age - 0.10)) : 0;
      const released = s.zipReleased ?? (latched && latchAge >= 0.46);
      const relAge = released ? (s.zipReleaseAge ?? Math.max(0, latchAge - 0.46)) : 0;

      // Crisp anticipation load (0..0.055s) -> violent 210ms whip (0.055..0.265s) -> clenched peak contraction
      let pull = 0;
      if (latched) {
        if (released) pull = 1;
        else if (latchAge < 0.055) pull = 0.05 * smooth(0, 0.055, latchAge);
        else {
          const u = smooth(0.055, 0.265, latchAge);
          pull = 0.05 + 0.95 * Math.pow(u, 0.68);
        }
      }
      const rel = released ? smooth(0, 0.22, relAge) : 0;
      // Muscular overshoot clench at heave peak + whip-back fling impulse right on web release
      const clench = latched && !released
        ? Math.sin(clamp((latchAge - 0.20) / 0.20, 0, 1) * Math.PI)
        : 0;
      const fling = released
        ? Math.sin(clamp(relAge / 0.24, 0, 1) * Math.PI)
        : 0;
      const approach = latched && distToAnchor < 9.5 ? 1 - smooth(3.5, 9.5, distToAnchor) : 0;
      if (approach > 0.01) pull = Math.max(pull, 0.85 * approach);

      // Throw the hips and legs first, then let the elbows finish the row.
      // On short shots proximity can still force an early tuck.
      const kip = latched ? smooth(0.025, 0.21, latchAge) : 0;
      const drive = Math.max(kip, Math.pow(pull, 0.82));
      const leadSign = swingHand === 1 ? 1 : -1;

      // Spine, pitch & pelvis: deep coiled crunch -> massive chest-out kip arch -> head-first torpedo
      const heaveLean = (prof.catchLean - 0.10 * overhead) * (1 - drive) + (prof.arch - 0.08 * clench) * drive;
      lean = heaveLean + (prof.propelLean - heaveLean) * rel;
      const heavePitch = (0.16 - 0.14 * overhead) * (1 - drive) + (-0.38 - 0.08 * clench) * drive;
      bodyPitch = heavePitch + (0.20 - heavePitch) * rel;
      bob = -0.14 * (1 - drive) + (0.15 + 0.03 * clench) * drive - 0.05 * rel;
      hipsPZ = -0.13 * (1 - drive) + (0.15 + 0.04 * clench) * drive - 0.04 * rel;
      hipsY = leadSign * prof.twist * (0.78 * drive + 0.22 * clench - 0.42 * (1 - drive)) * (1 - 0.55 * rel);
      twist = -hipsY * 0.72 - st * 0.18;
      torsoZ += st * 0.18 + leadSign * 0.06 * clench;
      headX = (0.08 * (1 - drive) - (0.22 + 0.06 * clench) * drive) + (-0.36 - (-0.22)) * rel;

      // Legs: tight chest-tuck coil -> violent full-body kip snap-kick -> sleek propelled trail
      const cL = prof.catchLegs, dL = prof.driveLegs;
      const flutter = rel * Math.sin(s.time * 15) * 0.035;
      let leadLeg = cL[0] + (dL[0] - cL[0]) * drive + 0.06 * clench + flutter;
      let trailLeg = cL[1] + (dL[1] - cL[1]) * drive + 0.06 * clench - flutter;
      let leadKnee = Math.max(0.06, cL[2] + (dL[2] - cL[2]) * drive - 0.04 * clench);
      let trailKnee = Math.max(0.06, cL[3] + (dL[3] - cL[3]) * drive - 0.04 * clench);
      let leadFoot = cL[4] + (dL[4] - cL[4]) * drive;
      let trailFoot = cL[5] + (dL[5] - cL[5]) * drive;
      if (approach > 0.01) {
        const aW = approach * 0.65;
        leadLeg += (-0.85 - leadLeg) * aW;
        trailLeg += (-0.35 - trailLeg) * aW;
        leadKnee += (1.35 - leadKnee) * aW;
        trailKnee += (0.85 - trailKnee) * aW;
        leadFoot += (0.15 - leadFoot) * aW;
        trailFoot += (0.20 - trailFoot) * aW;
      }
      if (swingHand === 1) {
        lLeg = leadLeg; rLeg = trailLeg; lKnee = leadKnee; rKnee = trailKnee; lFoot = leadFoot; rFoot = trailFoot;
      } else {
        rLeg = leadLeg; lLeg = trailLeg; rKnee = leadKnee; lKnee = trailKnee; rFoot = leadFoot; lFoot = trailFoot;
      }
      const legSp = prof.legSpread[0] + (prof.legSpread[1] - prof.legSpread[0]) * drive;
      lLegZ = -legSp; rLegZ = legSp;

      // Wrists snap on web cast, clench hard on heave, then knife back on release fling
      const castFlick = !latched ? (1 - smooth(0, 0.10, age)) : 0;
      lHand = rHand = (-0.52 * castFlick + (0.24 + 0.10 * clench) * drive) * (1 - rel) - (0.22 + 0.14 * fling) * rel;

      _zipArm.pull = pull;
      _zipArm.clench = clench;
      _zipArm.rel = rel;
      _zipArm.fling = fling;
      _zipArm.overhead = overhead;
      _zipArm.flare = prof.flare;
      _zipArm.propelFore = prof.propelFore;
      _zipArm.propelArmZ = prof.propelArmZ;
      _zipArm.st = st;
      zipArm = _zipArm;
      w = prof.w; z = prof.z;
    } else {
      const profile = SWING_POSES[charId] || SWING_POSES.incendio;
      const latched = s.swingLatched ?? s.zipLatched ?? true;
      const latchAge = latched ? (s.swingLatchAge ?? s.zipLatchAge ?? age) : 0;
      const castW = latched ? 1 - smooth(0, 0.10, latchAge) : 1;
      const speed = Math.hypot(s.hSpeed, vy);
      const sp = clamp((speed - 3) / 22, 0, 1);
      if (!rig._wasSwing) { rig._arc = speed > 1 ? clamp(vy / speed, -1, 1) : 0; rig._load = 0; }
      rig._arc = damp(rig._arc, speed > 1 ? clamp(vy / speed, -1, 1) : 0, dt, 12);
      const a = rig._arc;
      // pull felt through the line, in g: the body's weight plus what it takes to bend its path
      let pull = 0;
      if (latched && s.anchor && g.parent) {
        const p = g.parent.position;
        _v.set(p.x - s.anchor.x, p.y + 1.3 - s.anchor.y, p.z - s.anchor.z);
        const rope = Math.max(_v.length(), 4);
        _v.divideScalar(rope);
        const along = (s.vx ?? 0) * _v.x + vy * _v.y + (s.vz ?? 0) * _v.z;
        pull = (Math.max(0, speed * speed - along * along) / (rope * GRAVITY) - _v.y) * smooth(0, 0.2, tension);
      }
      rig._load = damp(rig._load, smooth(1.1, 3, pull), dt, 10);
      let k = 0;
      while (k < SWING_KEYS.length - 2 && a > SWING_KEYS[k + 1][1]) k++;
      const [fromKey, fromA] = SWING_KEYS[k], [toKey, toA] = SWING_KEYS[k + 1];
      const prev = SWING_KEYS[k - 1], next = SWING_KEYS[k + 2];
      const pFrom = profile[fromKey], pTo = profile[toKey];
      const span = toA - fromA, mix = (a - fromA) / span;
      // Let Gwen reach the full silhouette at cruising speed as she climbs.
      const gwenRise = charId === 'gwen' ? smooth(0, 0.28, a) : 0;
      const poseWeight = sp + (Math.min(1, sp * 1.6) - sp) * gwenRise;
      for (let i = 0; i < _pose.length; i++) {
        const rest = profile.dangle[i] ?? 0, from = pFrom[i] ?? 0;
        const target = poseSegment(mix, span, prev && (profile[prev[0]][i] ?? 0), from,
          pTo[i] ?? 0, next && (profile[next[0]][i] ?? 0), prev && fromA - prev[1], next && next[1] - toA);
        _pose[i] = rest + (target - rest) * poseWeight;
      }
      const nadir = 1 - smooth(0, 0.35, Math.abs(a)); // 1 at the lowest point
      const through = smooth(-0.15, 0.3, a); // 0 falling into it, 1 whipped out the far side

      // Subtle life when hanging slowly
      const idle = (1 - sp) * Math.sin(s.time * 1.7);
      let leadLeg = _pose[0] + idle * 0.12;
      let trailLeg = _pose[1] - idle * 0.12;
      let leadKnee = _pose[2];
      let trailKnee = _pose[3];
      let freeArm = _pose[4];
      let freeArmOut = _pose[5];
      let freeFore = _pose[6];
      lean = _pose[7];
      let leadFoot = _pose[8] + idle * 0.1;
      let trailFoot = _pose[9] - idle * 0.1;
      let legSpread = _pose[10];
      const kneeOut = _pose[12] * (1 - castW), splay = _pose[13] * (1 - castW);
      headX += _pose[14] * (1 - castW);
      bodyPitch = _pose[11] * (1 - castW);
      let freeHand = 0.25;

      // Style variation across consecutive swings
      if (variant === 1) {
        if (charId === 'miles') {
          leadLeg -= 0.22 * sp; leadKnee += 0.28 * sp;
          freeArm += Math.sin(s.time * 4.5) * 0.16 * sp; freeArmOut += 0.18 * sp;
        } else if (charId === 'gwen') {
          freeArmOut += 0.18 * sp; trailLeg += 0.12 * sp;
        } else if (charId === 'noir') {
          lean += 0.08 * sp; freeFore -= 0.15 * sp;
        } else if (charId === 'peter') {
          leadLeg -= 0.18 * sp; leadKnee += 0.24 * sp; freeArmOut += 0.22 * sp;
        } else {
          leadLeg -= 0.12 * sp; freeArm -= 0.15 * sp;
        }
      } else if (variant === 2) {
        if (charId === 'miles') {
          lean -= 0.16 * sp; freeArm -= 0.28 * sp; freeArmOut += 0.24 * sp; trailLeg += 0.18 * sp;
        } else if (charId === 'gwen') {
          leadLeg -= 0.14 * sp; leadKnee += 0.18 * sp;
        } else if (charId === 'noir') {
          legSpread += 0.08 * sp; freeArmOut += 0.15 * sp;
        } else if (charId === 'peter') {
          lean -= 0.12 * sp; freeArm -= 0.22 * sp; freeArmOut += 0.26 * sp;
        } else {
          freeArmOut += 0.22 * sp; lean -= 0.08 * sp;
        }
      }

      // 1. Pre-latch Thwip Cast -> Post-latch Catch Recoil
      if (castW > 0.005) {
        // While the web projectile is in flight, keep an agile airborne casting posture
        // instead of snapping straight into a taut hanging pendulum pose.
        const castLeadLeg = -0.34 + clamp(-vy * 0.008, -0.12, 0.18);
        const castTrailLeg = 0.16 + clamp(-vy * 0.006, -0.10, 0.14);
        const castLean = clamp(-vy * 0.01, -0.12, 0.22);
        leadLeg += (castLeadLeg - leadLeg) * castW;
        trailLeg += (castTrailLeg - trailLeg) * castW;
        leadKnee += (0.72 - leadKnee) * castW;
        trailKnee += (0.42 - trailKnee) * castW;
        lean += (castLean - lean) * castW;
        freeArm += (0.48 - freeArm) * castW;
        freeArmOut += (0.52 - freeArmOut) * castW;
        freeFore += (-0.45 - freeFore) * castW;
      }
      if (!latched) {
        const flick = 1 - smooth(0, 0.10, age);
        webHand = -0.32 * flick;
        webFore = -0.08 - 0.36 * flick;
      } else if (latchAge < 0.28) {
        const catchPulse = Math.sin(clamp(latchAge / 0.26, 0, 1) * Math.PI) * (0.38 + (s.catchImpact ?? 0) * 0.65);
        leadLeg += 0.34 * catchPulse;
        trailLeg += 0.28 * catchPulse;
        bob += 0.09 * catchPulse;
        lean -= 0.18 * catchPulse;
        headX -= 0.20 * catchPulse;
      }

      // 2. Active W-Pump Kick
      rig._pump = damp(rig._pump ?? 0, s.pumping ? 1 : 0, dt, 10);
      const pumpDrive = rig._pump * (0.45 + 0.55 * (1 - Math.abs(a)));
      if (pumpDrive > 0.005) {
        // like on a playground swing: arch back into the bottom, then throw the legs out of it
        const back = pumpDrive * (1 - through), out = pumpDrive * through;
        leadLeg += 0.20 * back - 0.34 * out;
        trailLeg += 0.24 * back - 0.26 * out;
        leadKnee += 0.30 * back + 0.10 * out;
        trailKnee += 0.40 * back + 0.10 * out;
        lean += -0.12 * back + 0.16 * out;
        freeArm += 0.20 * back - 0.45 * out;
        freeFore -= 0.25 * out;
      }

      // 3. Low-Altitude Street Skim
      if (sk > 0.02) {
        freeArm += (0.25 - freeArm) * sk;
        freeArmOut += (0.75 - freeArmOut) * sk;
        freeFore += (-0.12 - freeFore) * sk;
        freeHand += (-0.55 - freeHand) * sk;
        torsoZ += (swingHand === 1 ? 1 : -1) * 0.22 * sk;
        leadLeg -= 0.25 * sk;
        trailLeg -= 0.25 * sk;
        leadKnee += 0.35 * sk;
        trailKnee += 0.35 * sk;
      }

      // Under load everything is dragged out along the line: knees pulled straight, legs together, body hanging
      // low off the shoulder, chin down. Easing off past the bottom lets it all spring back up.
      const heavy = rig._load * (0.35 + 0.65 * nadir);
      leadKnee *= 1 - 0.5 * heavy;
      trailKnee *= 1 - 0.5 * heavy;
      legSpread *= 1 - 0.6 * heavy;
      leadFoot += 0.15 * heavy;
      trailFoot += 0.15 * heavy;
      freeArmOut *= 1 - 0.35 * heavy;
      bob -= 0.07 * heavy;
      headX += 0.14 * heavy;
      // Let the unloaded side trail the catch, then open diagonally on the climb.
      const reach = sp * (1 - castW) * (charId === 'noir' ? 0.68 : charId === 'miles' ? 1.15 : 1);
      // Gwen's rising keys already include the extension and knee drive.
      const extraReach = reach * (1 - gwenRise);
      const stretch = extraReach * (0.4 + 0.6 * rig._load);
      const coil = extraReach * through * (1 - 0.4 * heavy);
      trailLeg += 0.33 * stretch;
      leadLeg -= 0.38 * coil;
      leadKnee += 0.42 * coil;
      trailKnee *= 1 - 0.35 * stretch;
      trailFoot += (charId === 'gwen' ? 0.42 : 0.22) * extraReach;
      freeArmOut += 0.4 * stretch + 0.17 * coil;
      freeArm += 0.28 * reach * (1 - through);
      lean += 0.16 * coil - 0.14 * stretch;
      hipsZ += (swingHand ? 1 : -1) * 0.13 * stretch;
      // the wind never lets the trailing limbs sit still
      const buffet = sp * sp * 0.035;
      leadLeg += Math.sin(s.time * 8.3) * buffet;
      trailLeg += Math.sin(s.time * 9.7 + 1.9) * buffet;
      freeArm += Math.sin(s.time * 7.1 + 0.8) * buffet * 1.5;

      // Mirror limbs cleanly between swingHand = 1 (armR) and swingHand = 0 (armL)
      let baseTwist = (charId === 'gwen' ? 0.22 : charId === 'miles' ? 0.20 : charId === 'noir' ? 0.12 : 0.16) * sp + 0.16 * castW;
      baseTwist *= 1 - 0.6 * nadir * sp; // the hips square up as they pass under the line

      lArm = -2.6; rArm = -2.6; lArmZ = -0.1; rArmZ = 0.1; // safe fallback if anchor missing
      if (swingHand === 1) {
        aimR = !!s.anchor;
        rFore = webFore; rHand = webHand;
        lArm = freeArm; lArmZ = -freeArmOut; lFore = freeFore; lHand = freeHand;
        lLeg = leadLeg; rLeg = trailLeg; lKnee = leadKnee; rKnee = trailKnee; lFoot = leadFoot; rFoot = trailFoot;
        lLegZ = -legSpread; rLegZ = legSpread + splay + 0.04;
        twist = baseTwist;
      } else {
        aimL = !!s.anchor;
        lFore = webFore; lHand = webHand;
        rArm = freeArm; rArmZ = freeArmOut; rFore = freeFore; rHand = freeHand;
        rLeg = leadLeg; lLeg = trailLeg; rKnee = leadKnee; lKnee = trailKnee; rFoot = leadFoot; lFoot = trailFoot;
        rLegZ = legSpread; lLegZ = -legSpread - splay - 0.04;
        twist = -baseTwist;
      }

      lLegY = -kneeOut; rLegY = kneeOut;

      // 4. Carving Bank & Counter-Twist
      torsoZ += st * 0.16;
      twist -= st * 0.18;

      hipsY = (rLeg - lLeg) * 0.12; // pelvis follows the leading leg
      w = profile.w + 5 * smooth(0.1, 0.4, a) * sp * (1 - castW); // the crouch snaps in
      z = profile.z;
    }
  } else if (s.climbing) {
    // Athletic Spider-Man wall crawl: narrow shoulder/hip track, hips clear of the brick,
    // knees angled back-and-out (not flat sideways frog-splat), long push-off leg extension
    // contrasting with a tucked advancing knee.
    const style = CLIMB_STYLES[charId] ?? CLIMB_STYLES.incendio;
    const side = s.climbSide ?? 0, climbVel = s.climbVel ?? 0, climbSpeed = Math.hypot(side, climbVel);
    rig._crawl = damp(rig._crawl ?? 0, climbSpeed > 0.15 ? 1 : 0, dt, 8);
    const m = rig._crawl;
    const sprintCrawl = clamp((climbSpeed - 3.2) / 1.3, 0, 1) * m;
    const turnLeft = climbTurnLeft(g.rotation.z, s.climbRoll ?? 0, rig._climbTurn?.dir ?? 0);
    if (g.parent) {
      rig.gait.update(
        dt, g.parent.position, s.wallYaw ?? g.rotation.y, g.rotation.z, side, climbVel,
        move === MOVE.ABSORB, s.grid,
        { handX: style.handX, handY: style.handY, footX: style.footX, footY: style.footY, scale: style.scale, skidVel: s.wallSkidVel, toGo: turnLeft, turnIn: rig._climbTurn && ((t) => climbTurnIn(rig._climbTurn, s.climbRoll ?? 0, t)) },
      );
    }
    const [hA, hB, fB, fA] = rig.gait.limbs; // armL, armR, legL, legR
    // Mid-turn the holds lie all round the body, so they say nothing about the stride: the waist
    // stays quiet until the crawl is straight again.
    const toGo = clamp(turnLeft, -1, 1);
    rig._straight = damp(rig._straight ?? 1, Math.abs(toGo) > 0.2 ? 0 : 1, dt, Math.abs(toGo) > 0.2 ? 16 : 5);
    const rY = clamp((hA.reach - hB.reach) * 0.5, -1, 1) * rig._straight;
    const rX = clamp((hA.reachX - hB.reachX) * 0.5, -1, 1) * rig._straight;
    const drive = clamp(rY + rX * 0.75, -1, 1);
    const lA = hA.lift, lB = hB.lift;
    // Transform wall velocity into the climber's rotated body frame so head/trunk/lean
    // behave identically whether crawling upright, sideways, diagonally, or head-down.
    const cr = Math.cos(g.rotation.z), sr = Math.sin(g.rotation.z);
    const localSide = side * cr + climbVel * sr;
    const localUp = -side * sr + climbVel * cr;
    const toSide = localSide / Math.max(climbSpeed, 1) * m;
    const down = pos(-localUp) / Math.max(climbSpeed, 1) * m;
    const upAmt = pos(localUp) / Math.max(climbSpeed, 1) * m;
    const still = (1 - m) * Math.sin(s.time * 1.6);

    // idle wall-cling micro life: subtle weight settle & glancing out over the city
    const cid = rig._climbIdle ??= { side: 1, shift: 0, hold: 3.5, look: 1.5, yaw: 0, pitch: 0 };
    if (m < 0.2) {
      if ((cid.hold -= dt) < 0) { cid.side = -cid.side; cid.hold = 3.5 + Math.random() * 4; }
      if ((cid.look -= dt) < 0) {
        const away = Math.random() < 0.65;
        cid.yaw = away ? (Math.random() * 2 - 1) * 0.75 : 0;
        cid.pitch = away ? (Math.random() - 0.35) * 0.35 : 0;
        cid.look = 1.6 + Math.random() * 3.0;
      }
      cid.shift = damp(cid.shift, cid.side, dt, 1.8);
    } else {
      cid.shift = damp(cid.shift, 0, dt, 6);
      cid.yaw = damp(cid.yaw, 0, dt, 6);
      cid.pitch = damp(cid.pitch, 0, dt, 6);
    }
    // Resting, they look where the player looks: the camera's direction as a turn of the neck. Straight
    // at the brick there is nothing to see, so there the eyes wander as they like.
    let seeYaw = 0, seePitch = 0, see = 0;
    if (s.survey) {
      const wy = s.wallYaw ?? g.rotation.y;
      const across = s.survey.x * Math.cos(wy) - s.survey.z * Math.sin(wy), ahead = s.survey.x * Math.sin(wy) + s.survey.z * Math.cos(wy);
      const x = across * cr + s.survey.y * sr, y = s.survey.y * cr - across * sr;
      seeYaw = Math.atan2(x, ahead); seePitch = -Math.atan2(y, Math.hypot(x, ahead));
      see = smooth(0.35, 0.8, Math.hypot(across, s.survey.y));
      if (Math.abs(seeYaw) > 2.2) seeYaw = Math.sign(cid.seeYaw || seeYaw) * 2.2; // out behind: stay on the shoulder already over
    }
    cid.seeYaw = damp(cid.seeYaw ?? 0, clamp(seeYaw, -1.3, 1.3), dt, 7);
    cid.seePitch = damp(cid.seePitch ?? 0, clamp(seePitch, -0.75, 0.6), dt, 7);
    cid.see = damp(cid.see ?? 0, see * (1 - m), dt, 6);
    // they open toward the side looked at, changing hands if they hang the other way
    const seeSide = cid.see > 0.5 && Math.abs(cid.seeYaw) > 0.45 ? Math.sign(cid.seeYaw) : 0;
    // left alone on a wall for a moment, the hero lets go with one hand and swings open to look
    // out over the city; any movement brings the hand straight back
    const resting = climbSpeed < 0.15 && move !== MOVE.ABSORB && !s.wallClear && !s.wallWrap
      && Math.cos(g.rotation.z) > 0.8 && hA.grip > 0.9 && hB.grip > 0.9 && fA.grip > 0.9 && fB.grip > 0.9;
    cid.rest = resting ? (cid.rest ?? 0) + dt : 0;
    if (resting && (rig._perch ?? 0) < 0.02) cid.open = seeSide || cid.side;
    const perched = cid.rest > PERCH_AFTER && (!seeSide || seeSide === cid.open);
    rig._perch = damp(rig._perch ?? 0, perched ? 1 : 0, dt, perched ? 3.5 : 12);

    // arms: sleek mid-high Spider-Man reach (between plank support and overhead rock-climb)
    const hAR = clamp(hA.reach, -1.1, 1.1), hBR = clamp(hB.reach, -1.1, 1.1);
    lArm = -1.48 - 0.64 * hAR + 0.26 * lA - 0.12 * sprintCrawl + 0.16 * down;
    rArm = -1.48 - 0.64 * hBR + 0.26 * lB - 0.12 * sprintCrawl + 0.16 * down;
    lArmZ = -(style.armOut + 0.12 * pos(hAR) + 0.14 * pos(-hA.reachX) + 0.10 * lA + 0.02 * still);
    rArmZ = style.armOut + 0.12 * pos(hBR) + 0.14 * pos(hB.reachX) + 0.10 * lB + 0.02 * still;
    lArmY = -0.32 - 0.14 * pos(-hAR);
    rArmY = 0.32 + 0.14 * pos(-hBR);
    lFore = -clamp(0.84 - 0.56 * hAR + 0.18 * down + 0.10 * sprintCrawl, 0.16, 1.40);
    rFore = -clamp(0.84 - 0.56 * hBR + 0.18 * down + 0.10 * sprintCrawl, 0.16, 1.40);
    lHand = -0.62 + 0.55 * lA;
    rHand = -0.62 + 0.55 * lB;

    // legs: elongated athletic Spider-Man strides — trailing leg extends long, advancing knee steps smoothly
    const fLR = clamp(fB.reach, -1.1, 1.1), fRR = clamp(fA.reach, -1.1, 1.1);
    lLeg = -0.66 - 0.62 * fLR + 0.18 * fB.lift - 0.08 * sprintCrawl;
    rLeg = -0.66 - 0.62 * fRR + 0.18 * fA.lift - 0.08 * sprintCrawl;
    lLegZ = -(style.kneeOut + 0.10 * pos(fLR) + 0.12 * pos(-fB.reachX));
    rLegZ = style.kneeOut + 0.10 * pos(fRR) + 0.12 * pos(fA.reachX);
    lLegY = -0.22 - 0.10 * pos(fLR);
    rLegY = 0.22 + 0.10 * pos(fRR);
    lKnee = clamp(0.76 + 0.64 * fLR + 0.18 * fB.lift + 0.10 * sprintCrawl, 0.16, 1.55);
    rKnee = clamp(0.76 + 0.64 * fRR + 0.18 * fA.lift + 0.10 * sprintCrawl, 0.16, 1.55);
    lFoot = 0.50 - 0.16 * fLR + (0.28 + style.pointToe) * fB.lift; // heels lifted, up on balls/toes
    rFoot = 0.50 - 0.16 * fRR + (0.28 + style.pointToe) * fA.lift;

    // a leg with no wall behind it (below a ledge or overhang) hangs free
    const fL = 1 - fB.grip, fR = 1 - fA.grip;
    lLeg += (-0.28 - lLeg) * fL; rLeg += (-0.16 - rLeg) * fR;
    lLegZ += (-0.10 - lLegZ) * fL; rLegZ += (0.10 - rLegZ) * fR;
    lLegY *= 1 - fL; rLegY *= 1 - fR;
    lKnee += (0.55 - lKnee) * fL; rKnee += (0.42 - rKnee) * fR;
    lFoot += (0.45 - lFoot) * fL; rFoot += (0.45 - rFoot) * fR;

    // trunk: hips lifted slightly off the wall, travel-axis surge, counter-twist in ALL crawl directions
    const surgeWave = Math.sin(rig.gait.phase * TAU * 2 + 2.2) * m;
    const surgeAmp = style.surge * (1 + 0.35 * sprintCrawl);
    const idleShift = (1 - m) * cid.shift * 0.03;
    bob = style.bob + surgeAmp * surgeWave * (1 - 0.55 * Math.abs(toSide)) + 0.007 * still - 0.04 * sprintCrawl;
    hipsPZ = style.hipsPZ - m * (0.08 + 0.03 * surgeWave) + 0.025 * sprintCrawl - 0.045 * down; // hug closer on fast sprint, ease out looking down
    // moving, the whole spine works: hips swing over the bent leg, ribs over the hand that holds. At rest it settles.
    const work = (rest, crawl) => rest + (crawl - rest) * m;
    hipsPX = -work(0.055, 0.08) * rY - work(0.065, 0.075) * rX + surgeAmp * 0.8 * surgeWave * toSide + idleShift;
    hipsZ = work(0.075, 0.13) * rY + work(0.095, 0.11) * rX + idleShift * 1.4;
    torsoZ = -work(0.12, 0.22) * rY - work(0.11, 0.15) * rX - idleShift * 1.8; // reaching shoulder lifts cleanly
    twist = (work(0.11, 0.2) + 0.04 * sprintCrawl) * drive;
    hipsY = -(work(0.08, 0.15) + 0.03 * sprintCrawl) * drive;
    // pelvis tucked under and the lower back rounded over it, for a build that would otherwise stick out behind
    const tuck = style.tuck ?? 0;
    hipsX = -tuck;
    lean = style.lean + tuck + 0.02 * m + 0.08 * sprintCrawl - 0.07 * down; // hips back off the wall, chest close to it, as at rest

    // head: neck craned back so the eyes are up the route, not on the wall, level and steady while the shoulders roll under it for the next hold (never cancel S+D into staring at brick!)
    if (Math.abs(toSide) > 0.18) rig._downSide = Math.sign(toSide);
    const downSide = Math.abs(toSide) > 0.18 ? Math.sign(toSide) * 0.42 : (rig._downSide ?? 1) * 0.62;
    const moveHeadX = -1.0 - 0.10 * sprintCrawl + 1.08 * down + 0.4 * Math.abs(toSide) - 0.06 * upAmt;
    const moveHeadY = 0.05 * drive + 0.68 * toSide + downSide * down;
    const idleHeadX = -0.14 + style.headOff + cid.pitch;
    headX = idleHeadX + (moveHeadX + style.headOff - idleHeadX) * m;
    headY = cid.yaw * (1 - m) + moveHeadY * m;
    // coming round to a new heading: the eyes go first, then the shoulders, and the hips follow
    const curve = clamp((rig._climbTurn?.v ?? 0) / 4, -1, 1);
    headY += 0.35 * toGo;
    torsoZ += 0.22 * curve;
    bob -= 0.035 * Math.abs(curve); // sinks into it over the planted hand
    climbLean = -0.34 * toSide * (1 - Math.min(1, Math.abs(toGo) * 2)); // shoulders lead a sideways strafe cleanly without extreme tilt
    bodyRoll = (s.climbRoll ?? 0) + climbLean;

    if (rig._perch > 0.005) {
      const p = rig._perch, o = cid.open, mix = (a, b) => a + (b - a) * p;
      const P = PERCHES[charId] ?? PERCHES.incendio;
      // Sink under the planted palm. Keeping the chest partly square to
      // the wall leaves room for the supporting elbow beside the ribs.
      bob -= 0.105 * p;
      hipsY += 0.28 * o * p; twist += 0.32 * o * p; torsoZ += P.hang * o * p;
      hipsPZ -= (tuck ? 0.02 : 0.07) * p; hipsPX -= 0.05 * o * p;
      lean = mix(lean, P.lean + tuck);
      headY = mix(headY, o * 0.75 + cid.yaw * 0.5); headX = mix(headX, P.headX + cid.pitch * 0.6);
      const sway = 0.04 * Math.sin(s.time * 1.1);
      if (o > 0) { rArm = mix(rArm, P.arm[0] + sway); rArmZ = mix(rArmZ, P.arm[1]); rArmY = mix(rArmY, 0); rFore = mix(rFore, P.arm[2]); rHand = mix(rHand, 0.15); }
      else { lArm = mix(lArm, P.arm[0] + sway); lArmZ = mix(lArmZ, -P.arm[1]); lArmY = mix(lArmY, 0); lFore = mix(lFore, P.arm[2]); lHand = mix(lHand, 0.15); }
    }

    if (cid.see > 0.005) {
      headY += (cid.seeYaw - (hips.rotation.y + torso.rotation.y) * 0.4 - headY) * cid.see;
      headX += (cid.seePitch - torso.rotation.x * 0.5 - headX) * cid.see;
      twist += 0.12 * cid.seeYaw * cid.see * (1 - rig._perch);
    }

    if (s.wallClear) { // stepping out around a marquee or billboard lip
      bob -= 0.06; hipsPZ -= 0.06; lean += 0.12;
      lKnee += 0.25; rKnee += 0.25;
      lArm += 0.25; rArm += 0.25;
    }
    if (s.wallWrap) { // wrapping around a 90° building corner: shoulders lead the pivot, torso hugs/tucks cleanly
      const wSigned = clamp(s.wallWrap, -1, 1);
      const wAbs = Math.abs(wSigned);
      twist += 0.18 * wSigned;
      hipsY -= 0.10 * wSigned;
      headY += 0.22 * wSigned;
      if ((s.wallWrapKind ?? 1) > 0) {
        // outer convex corner: hug snugly around the corner edge
        hipsPZ += 0.03 * wAbs;
        lean += 0.06 * wAbs;
      } else {
        // inner concave corner: tuck hips slightly and soften knees through the crease
        hipsPZ -= 0.035 * wAbs;
        lKnee += 0.14 * wAbs; rKnee += 0.14 * wAbs;
      }
    }
    if (move === MOVE.ABSORB) { // braced skid: limbs compress and dig into the wall, then push back out
      const c = 1 - mu * mu;
      bob -= 0.14 * c; hipsPZ += 0.09 * c; lean += 0.18 * c;
      lKnee += 0.42 * c; rKnee += 0.42 * c;
      lFore -= 0.45 * c; rFore -= 0.45 * c;
    }
    w = style.w + 3 * sprintCrawl; z = style.z;
  } else if (jumpSpec) {
    const u = clamp(s.jump.u ?? 0, 0, 1);
    sampleJumpPose(jumpSpec, u, _jumpPose);
    if (jumpSpec.kind === 'ground') {
      // A sprint carries the chest forward. A standing jump turns the stride into a clean vertical tuck.
      const drive = amp * (1 - smooth(0.55, 1, u));
      _jumpPose.lean += 0.16 * drive;
      _jumpPose.headX -= 0.08 * drive;
      const standW = 1 - smooth(0.08, 0.42, amp);
      if (standW > 0.01) {
        // Both feet leave together: legs snap straight, knees come up under the hips, then reach for the ground
        const tuck = smooth(0.10, 0.44, u) * (1 - smooth(0.58, 0.92, u));
        const reach = smooth(0.62, 0.96, u);
        const rise = 1 - smooth(0.18, 0.52, u);
        const k = standW * (0.94 - 0.24 * tuck);
        const leg = -0.92 * tuck - 0.40 * reach;
        _jumpPose.lLeg += (leg - 0.12 * tuck - _jumpPose.lLeg) * k;
        _jumpPose.rLeg += (leg + 0.10 * tuck - _jumpPose.rLeg) * k;
        const knee = 0.10 + 1.45 * tuck + 0.62 * reach;
        _jumpPose.lKnee += (knee - _jumpPose.lKnee) * k;
        _jumpPose.rKnee += (knee * 0.9 - _jumpPose.rKnee) * k;
        const foot = 0.62 * (1 - reach) - 0.14 * reach;
        _jumpPose.lFoot += (foot - _jumpPose.lFoot) * k;
        _jumpPose.rFoot += (foot - _jumpPose.rFoot) * k;
        _jumpPose.lArm += (-2.05 * rise - 0.82 * (1 - rise) - _jumpPose.lArm) * standW * 0.66;
        _jumpPose.rArm += (-2.05 * rise - 0.82 * (1 - rise) - _jumpPose.rArm) * standW * 0.66;
        _jumpPose.lean *= 1 - 0.38 * standW;
        _jumpPose.twist *= 1 - 0.55 * standW;
      }
    } else if (jumpSpec.kind === 'charge') {
      // Running super-leap leans into the horizontal arc; standing super-leap stays tall & vertical
      const drive = amp * (1 - smooth(0.65, 1, u));
      _jumpPose.lean += 0.22 * drive;
      _jumpPose.headX -= 0.10 * drive;
      // From a standing crouch both legs push, and the pose opens up once they have left the ground
      const push = (1 - smooth(0.08, 0.42, amp)) * (1 - smooth(0.06, 0.24, u));
      _jumpPose.lLeg += (0.04 - _jumpPose.lLeg) * push;
      _jumpPose.rLeg += (0.04 - _jumpPose.rLeg) * push;
      _jumpPose.lKnee += (0.10 - _jumpPose.lKnee) * push;
      _jumpPose.rKnee += (0.10 - _jumpPose.rKnee) * push;
      _jumpPose.lFoot += (0.66 - _jumpPose.lFoot) * push;
      _jumpPose.rFoot += (0.66 - _jumpPose.rFoot) * push;
    }
    const loose = !rig._soaring && DESCENT_KINDS.has(jumpSpec.kind)
      ? descend(_jumpPose, charId, s, u, fallSpd, clamp(s.airSteerX ?? 0, -1, 1)) : 0;
    if (rig._soaring) { // a flip off the web opens straight out into the soar
      const soar = swingFlight(charId, rig._soarHand, fallSpd);
      const k = rig._soar = smooth(0.6, 0.95, u);
      for (const key of AIR_KEYS) _jumpPose[key] += (soar[key] - _jumpPose[key]) * k;
      _jumpPose.lLegY += (-soar.kneeOut - _jumpPose.lLegY) * k;
      _jumpPose.rLegY += (soar.kneeOut - _jumpPose.rLegY) * k;
      held = k * soar.hold; gazeHeld = k * soar.gaze; tipped = k; heldPitch = soar.pitch; heldRoll = soar.roll;
    }
    lArm = _jumpPose.lArm; rArm = _jumpPose.rArm;
    lArmZ = _jumpPose.lArmZ; rArmZ = _jumpPose.rArmZ;
    lArmY = _jumpPose.lArmY; rArmY = _jumpPose.rArmY;
    lFore = _jumpPose.lFore; rFore = _jumpPose.rFore;
    lHand = _jumpPose.lHand; rHand = _jumpPose.rHand;
    lLeg = _jumpPose.lLeg; rLeg = _jumpPose.rLeg;
    lLegZ = _jumpPose.lLegZ; rLegZ = _jumpPose.rLegZ;
    lLegY = _jumpPose.lLegY; rLegY = _jumpPose.rLegY;
    lKnee = _jumpPose.lKnee; rKnee = _jumpPose.rKnee;
    lFoot = _jumpPose.lFoot; rFoot = _jumpPose.rFoot;
    lean = _jumpPose.lean; twist = _jumpPose.twist; torsoZ = _jumpPose.torsoZ;
    bob = _jumpPose.bob;
    headX = _jumpPose.headX; headY = _jumpPose.headY;
    hipsY = _jumpPose.hipsY;
    jumpFlip = _jumpPose.flipPitch;
    bodyRoll = _jumpPose.bodyRoll;
    headTrack = Math.abs(wrapAngle(jumpFlip)) > 0.35 ? 0.25 : 0.85;
    w = (jumpSpec.w ?? 26) * (1 - 0.4 * loose); // looser limbs on the way down
    z = jumpSpec.z ?? 0.76;

    // Environmental second-jump web-snap / canyon slingshot: reach and yank toward the real city anchor(s)
    const jEnv = s.jump?.env;
    if (jEnv && u < 0.36 && (jEnv.kind === 'web' || jEnv.kind === 'slingshot')) {
      const pull = smooth(0.11, 0.34, u);
      const yankFore = -0.12 - 0.78 * pull;
      const yankHand = u < 0.11 ? -0.35 : 0.22 * pull;
      if (jEnv.kind === 'slingshot') {
        aimL = true; aimR = true;
        aimTargetL = jEnv.a; aimTargetR = jEnv.b;
        lFore = yankFore; rFore = yankFore;
        lHand = yankHand; rHand = yankHand;
      } else {
        aimTarget = jEnv.a;
        if (jEnv.hand === 0) {
          aimL = true; lFore = yankFore; lHand = yankHand;
        } else {
          aimR = true; rFore = yankFore; rHand = yankHand;
        }
      }
    }
  } else if (move === MOVE.VAULT) {
    const p = sampleVault(s.vault ?? 0, mu, _jumpPose);
    ({ lArm, rArm, lArmZ, rArmZ, lArmY, rArmY, lFore, rFore, lHand, rHand, lLeg, rLeg, lLegZ, rLegZ, lLegY, rLegY,
      lKnee, rKnee, lFoot, rFoot, lean, twist, torsoZ, bob, headX, headY, hipsY, bodyRoll } = p);
    jumpFlip = p.flipPitch;
    headTrack = Math.abs(jumpFlip) > 1.2 ? 0.25 : 0.85;
    w = 32; z = 0.9;
  } else if (move === MOVE.BAR) {
    const tuck = Math.sin(Math.PI * mu) ** 2;
    jumpFlip = -BAR_SWEEP * mu;
    lArm = rArm = -3.04; lFore = rFore = -0.14;
    lLeg = -0.23 - 0.86 * tuck; rLeg = -0.08 - 0.72 * tuck;
    lKnee = 0.28 + 1.36 * tuck; rKnee = 0.16 + 1.14 * tuck;
    lean = 0.1 * tuck;
    headTrack = 0;
    w = 28; z = 0.8;
  } else if (move === MOVE.SKID) {
    // hanging under the helicopter: the legs stream back in the wind, never quite together
    const blow = (s.time ?? 0) * 2.1, beat = Math.sin(blow), late = Math.sin(blow - 0.9);
    lArm = rArm = -3.04; lFore = rFore = -0.14;
    const spot = s.street?.spot, style = spot?.style;
    const on = barHang(rig._barT, charId, rig._bar, spot);
    // the wind comes from the nose, whichever way he faces
    const back = Math.cos(spot?.yaw ?? 0), aside = Math.sin(spot?.yaw ?? 0) * (1 - on.legs);
    const far = style === 'stream' ? 0.42 * (1 - on.knees) : 0;
    const mix = (a, b, k) => a + (b - a) * k;
    lLeg = mix(mix(0.2 * back + far + 0.07 * beat, 0.16, on.knees), -1.42, on.legs);
    rLeg = mix(mix(0.02 * back + far + 0.09 * late, 0.1, on.knees), -1.46, on.legs);
    lKnee = mix(mix(0.5 + 0.1 * late, 1.0, on.knees), 0.06, on.legs);
    rKnee = mix(mix(0.95 + 0.1 * beat, 1.2, on.knees), 0.04, on.legs);
    lFoot = rFoot = 0.35 * on.legs;
    lLegZ = -0.06 + 0.42 * on.sweep + 0.16 * aside; rLegZ = 0.08 + 0.42 * on.sweep + 0.16 * aside;
    if (style === 'tuck') { lLegZ += 0.1; rLegZ -= 0.1; } // ankles crossed
    hipsZ = 0.09 * on.sweep; // any further and the wrists cannot follow, and the hands tilt into the bar
    twist = 0.05 * beat; lean = 0.04 + 0.12 * on.lean;
    bodyRoll = on.roll;
    headX = on.look[0]; headY = on.look[1];
    const [l, r] = on.arms;
    lArm = mix(lArm, l.x, l.off); rArm = mix(rArm, r.x, r.off);
    lArmZ = l.z * l.off; rArmZ = r.z * r.off;
    lArmY = l.y * l.off; rArmY = r.y * r.off;
    lFore = mix(lFore, l.fore, l.off); rFore = mix(rFore, r.fore, r.off);
    lHand = l.hand * l.off; rHand = r.hand * r.off;
    w = 14; z = 0.8;
  } else if (move === MOVE.POLE_L || move === MOVE.POLE_R) {
    const left = move === MOVE.POLE_L;
    const bank = Math.sin(Math.PI * mu);
    bodyRoll = (left ? 1 : -1) * (0.28 + 0.35 * bank);
    lArmZ = left ? -1.62 : -0.65; rArmZ = left ? 0.65 : 1.62;
    lArm = left ? -0.35 : 0.84; rArm = left ? 0.84 : -0.35;
    lFore = rFore = -0.42;
    lLeg = left ? -1.1 : 0.38; rLeg = left ? 0.38 : -1.1;
    lKnee = left ? 1.9 : 0.7; rKnee = left ? 0.7 : 1.9;
    lean = 0.2; twist = left ? -0.38 : 0.38;
    w = 28; z = 0.78;
  } else if (move === MOVE.SLIDE) {
    // too fast to run: drop onto one hip, lead leg out, back hand skimming the ground
    lLeg = -1.05; lKnee = 0.15; lFoot = -0.3; lLegZ = -0.08;
    rLeg = -1.2; rKnee = 2.35; rFoot = 0.2; rLegZ = 0.35;
    lArm = -0.7; lArmZ = -0.6; lFore = -0.7;
    rArm = 0.85; rArmZ = 0.5; rFore = -0.15; rHand = -0.5;
    bob = -0.62;
    lean = 0.1; twist = -0.25;
    w = 16; z = 0.8;
  } else if (move === MOVE.POST) {
    // Hanging off the side of a spire below whoever holds the crown, like a statue on a pillar: the
    // shaft-side hand high on it, that foot braced flat against it, the free arm out and the other leg
    // hanging, eyes out over the city.
    const sway = Math.sin((s.time ?? 0) * 0.9);
    rArm = -2.85; rArmZ = 0.05; rFore = -0.3; rHand = -0.25;
    lArm = -0.35 + 0.04 * sway; lArmZ = -0.95; lFore = -0.95; lHand = 0; // free arm out, elbow cocked, ready to fire
    rLeg = -1.35; rLegZ = 0.7; rLegY = 0.2; rKnee = 1.9; rFoot = 0; // knee up, sole flat on the stone
    lLeg = -0.15 + 0.04 * sway; lLegZ = -0.28; lKnee = 0.45; lFoot = 0.15; // the other leg hangs straight and wide
    bodyRoll = -0.06;
    lean = 0.1 + 0.01 * rig.breath;
    headX = 0.08; headY = -0.2;
    w = 12; z = 0.85;
  } else if (!s.grounded && !wallRun) {
    // Free flight: rising -> medium fall -> skyscraper terminal freefall, blended smoothly with
    // Shift head-first dive and Space skydiver air-brake spread.
    const ap = AIR_POSES[charId] || AIR_POSES.incendio;
    const fallMed = smooth(-1.5, 22, -vy);
    const fallTerm = smooth(20, 54, -vy);
    const diveW = rig._dive;
    const spreadW = rig._spread;
    const airSpeed = Math.hypot(s.hSpeed, vy);
    const wind = smooth(10, 52, airSpeed);
    const flightW = Math.max(rig._soar, rig._drop);
    const soar = swingFlight(charId, rig._soarHand, fallSpd, rig._drop / Math.max(rig._soar + rig._drop, 1e-4));
    const soarW = flightW * (1 - diveW) * (1 - spreadW);
    const tight = rig._drop > rig._soar ? 0.5 : 1; // how firmly the shape is kept against the air
    held = soarW * soar.hold; gazeHeld = soarW * soar.gaze; tipped = soarW; heldPitch = soar.pitch; heldRoll = soar.roll;
    falling = freeAir ? (1 - diveW) * (1 - 0.8 * tight * soarW) : 0; // a dive or the flight after a swing is held tight, a plain drop stays loose; tricks and flips pose every limb

    // Blend base neutral progression (rise -> fall -> term), then blend toward dive or spread
    for (let i = 0; i < AIR_KEYS.length; i++) {
      const k = AIR_KEYS[i];
      let base = ap.rise[k] + (ap.fall[k] - ap.rise[k]) * fallMed + (ap.term[k] - ap.fall[k]) * fallTerm;
      base += (soar[k] - base) * soarW;
      let val = base + (ap.dive[k] - base) * diveW;
      val += (ap.spread[k] - val) * spreadW;
      _airPose[k] = val;
    }

    lArm = _airPose.lArm; rArm = _airPose.rArm;
    lArmZ = _airPose.lArmZ; rArmZ = _airPose.rArmZ;
    lArmY = _airPose.lArmY; rArmY = _airPose.rArmY;
    lFore = _airPose.lFore; rFore = _airPose.rFore;
    lLeg = _airPose.lLeg; rLeg = _airPose.rLeg;
    lLegZ = _airPose.lLegZ; rLegZ = _airPose.rLegZ;
    lKnee = _airPose.lKnee; rKnee = _airPose.rKnee;
    lFoot = _airPose.lFoot; rFoot = _airPose.rFoot;
    lHand = _airPose.lHand; rHand = _airPose.rHand;
    lean = _airPose.lean; twist = _airPose.twist; headX = _airPose.headX;
    lLegY = -soar.kneeOut * soarW; rLegY = soar.kneeOut * soarW;
    hipsY = (rLeg - lLeg) * 0.08 * (1 - diveW * 0.6 - spreadW * 0.5);
    const sv = s.swingVariant ?? 0;
    const soarVar = (sv === 1 ? 1 : sv === 2 ? -1 : 0) * (1 - held);
    if (soarW > 0.01 && soarVar !== 0) {
      twist += 0.14 * soarVar * soarW;
      headY -= 0.12 * soarVar * soarW;
      lLeg += 0.12 * soarVar * soarW;
      rLeg -= 0.12 * soarVar * soarW;
    }

    // Organic multi-harmonic wind buffeting (tight micro-flutter in dive, strong wind resistance in spread)
    const t = s.time;
    const wA = Math.sin(t * 11.3) * 0.50 + Math.sin(t * 19.7 + 1.4) * 0.32 + Math.sin(t * 29.1 + 2.7) * 0.18;
    const wB = Math.sin(t * 12.1 + 2.1) * 0.50 + Math.sin(t * 21.3 + 0.5) * 0.32 + Math.sin(t * 31.4 + 1.9) * 0.18;
    const wC = Math.sin(t * 9.4 + 0.9) * 0.55 + Math.sin(t * 17.3 + 3.1) * 0.45;
    // outside a dive the real gusts come from ragdoll.js, this is only the ripple on top
    const gust = wind * ap.buffet * (1 - 0.6 * falling) * (0.095 * (1 - diveW * 0.52) + 0.075 * spreadW + 0.045 * fallTerm);
    const armFlutter = charId === 'noir' && diveW > 0.4 ? 0.35 : 1; // keep Noir's brim-guarding hand steady
    lArm += wA * gust * armFlutter;
    rArm += wB * gust;
    lArmZ -= wB * gust * 0.55 * armFlutter;
    rArmZ += wA * gust * 0.55;
    lFore += wC * gust * 0.65 * armFlutter;
    rFore -= wC * gust * 0.65;
    lHand += wA * gust * 0.85 * armFlutter;
    rHand += wB * gust * 0.85;
    lLeg += wC * gust * 0.55;
    rLeg -= wC * gust * 0.55;
    lKnee += Math.abs(wB) * gust * 0.45;
    rKnee += Math.abs(wA) * gust * 0.45;
    torsoZ += wC * gust * 0.22;
    headX += wA * gust * 0.16;

    // Gentle weightless drift, slow air-treading sway, and overlapping action during regular falling
    const neutralW = clamp(1 - diveW - spreadW, 0, 1);
    if (neutralW > 0.01) {
      const rate = ap.swayRate * (0.9 + 0.35 * fallTerm);
      rig._airPhase = (rig._airPhase ?? 0) + dt * rate;
      const ph = rig._airPhase;
      const cy = Math.sin(ph);
      const cy2 = Math.sin(ph * 0.61 + 1.3); // incommensurate wave so motion never looks looped
      const cyLag1 = Math.sin(ph - 0.65);    // elbows/knees trail shoulders/hips
      const cyLag2 = Math.sin(ph - 1.25);    // wrists/ankles feather behind
      const sw = neutralW * ap.swayAmp * (0.65 + 0.45 * fallMed) * (1 - 0.65 * soarW * tight) * (1 - 0.6 * held * tight);
      const tread = sw * (1 - 0.75 * soarW * (1 - tight)); // legs pedalling in a drop look like running on air

      // Living spine S-curve & subtle weightless float roll
      hipsY += (cy * 0.14 + cy2 * 0.08) * sw;
      twist -= (cy * 0.16 - cy2 * 0.09) * sw;
      hipsZ += (cy * 0.065 + cy2 * 0.04) * sw;
      torsoZ -= (cy * 0.085 - cy2 * 0.05) * sw;
      lean += (cy2 * 0.085 + Math.cos(ph) * 0.045) * sw;
      bodyRoll += (cy * 0.075 + cy2 * 0.045) * sw;
      bob += Math.cos(ph * 0.8) * 0.03 * sw;

      // Lazy athletic air-treading legs with trailing knees and ankles
      lLeg += (cy * 0.24 + cy2 * 0.10) * tread;
      rLeg -= (cy * 0.22 - cy2 * 0.08) * tread;
      lKnee -= (cyLag1 * 0.26 + cy2 * 0.10) * tread;
      rKnee += (cyLag1 * 0.24 - cy2 * 0.08) * tread;
      lFoot -= cyLag2 * 0.24 * tread;
      rFoot += cyLag2 * 0.22 * tread;

      // Counter-balancing arms with shoulder -> elbow -> wrist overlapping wave
      lArm -= (cy * 0.24 - cy2 * 0.12) * sw;
      rArm += (cy * 0.24 + cy2 * 0.12) * sw;
      lArmZ -= (cyLag1 * 0.16 + cy2 * 0.08) * sw;
      rArmZ += (cyLag1 * 0.16 - cy2 * 0.08) * sw;
      lFore += (cyLag1 * 0.22 + cy2 * 0.08) * sw;
      rFore -= (cyLag1 * 0.22 - cy2 * 0.08) * sw;
      lHand += cyLag2 * 0.26 * sw;
      rHand -= cyLag2 * 0.26 * sw;
      headY += cy2 * 0.14 * sw;

      // Weightless apex hang-time beat: limbs float lazily upward as vertical velocity crosses zero
      const apex = (1 - smooth(0, 9, Math.abs(vy))) * neutralW * (1 - soarW);
      if (apex > 0.01) {
        lArm -= 0.20 * apex; rArm -= 0.18 * apex;
        lLeg -= 0.14 * apex; lKnee += 0.16 * apex;
        bob += 0.045 * apex;
      }

      // Forward slipstream coupling: soaring out of a swing streams legs/arms into the arc
      const fwdFlow = smooth(4, 28, s.hSpeed) * neutralW * (1 - soarW);
      if (fwdFlow > 0.01) {
        rLeg += 0.26 * fwdFlow; rKnee -= 0.18 * fwdFlow;
        lArm += 0.20 * fwdFlow; rArm += 0.26 * fwdFlow;
        lFoot += 0.22 * fwdFlow; rFoot += 0.22 * fwdFlow;
        lean += 0.08 * fwdFlow;
      }

      // Spot the streets below as downward fall builds
      headX += smooth(6, 26, -vy) * (1 - 0.55 * fallTerm) * 0.18 * neutralW;
    }

    // Dive entry tuck-and-snap: brief athletic coil as the hero throws themselves head-first
    const entry = rig._diveAge > 0 && rig._diveAge < 0.34
      ? Math.sin(clamp(rig._diveAge / 0.34, 0, 1) * Math.PI) * diveW
      : 0;
    if (entry > 0.005) {
      lean += 0.22 * entry;
      lKnee += 0.32 * entry; rKnee += 0.22 * entry;
      lArmZ -= 0.34 * entry; rArmZ += 0.34 * entry;
      if (charId === 'miles') {
        hipsY += 0.32 * entry;
        twist -= 0.22 * entry;
        lKnee += 0.25 * entry;
      } else if (charId === 'gwen') {
        twist += 0.24 * entry;
        rKnee += 0.28 * entry;
      } else if (charId === 'noir') {
        lean += 0.14 * entry;
      }
    }

    // Dive pull-out flare: arms throw wide and knees swing under to arrest head-first momentum
    const pull = rig._pullOut;
    if (pull > 0.01) {
      lArmZ -= 0.46 * pull; rArmZ += 0.46 * pull;
      lLeg -= 0.36 * pull; rLeg -= 0.22 * pull;
      lKnee += 0.28 * pull; rKnee += 0.20 * pull;
      lean -= 0.16 * pull;
    }

    // Responsive air steering & aerodynamic banking (ax > 0 steers toward character's +X/left)
    const ax = rig._airSteerX, az = rig._airSteerZ;
    if (Math.abs(ax) > 0.005 || Math.abs(az) > 0.005) {
      if (diveW > 0.01) {
        // Head-first dive: bank around the spine axis (hipsY/twist) and use arms like ailerons
        hipsY -= ax * 0.44 * diveW;
        twist -= ax * 0.22 * diveW;
        torsoZ -= ax * 0.15 * diveW;
        if (charId !== 'noir') lArm += ax * 0.24 * diveW;
        rArm -= ax * 0.24 * diveW;
        lArmZ -= pos(ax) * 0.22 * diveW;
        rArmZ += pos(-ax) * 0.22 * diveW;
        // W tightens into a sharper bullet; S opens slightly to pull out
        const tuck = pos(az), flare = pos(-az);
        if (charId !== 'noir') lArmZ += tuck * 0.08 * diveW - flare * 0.26 * diveW;
        rArmZ += -tuck * 0.08 * diveW + flare * 0.26 * diveW;
        lean += (-tuck * 0.08 - flare * 0.14) * diveW;
        lKnee -= tuck * 0.12 * diveW; rKnee -= tuck * 0.12 * diveW;
      }
      if (spreadW > 0.01) {
        // Skydiver spread: bank shoulders and dip the inside wing-arm to turn, track forward with W
        hipsY -= ax * 0.34 * spreadW;
        torsoZ -= ax * 0.20 * spreadW;
        lArm -= ax * 0.28 * spreadW;
        rArm += ax * 0.28 * spreadW;
        lLeg += pos(az) * 0.14 * spreadW; rLeg += pos(az) * 0.14 * spreadW;
        lKnee -= az * 0.32 * spreadW; rKnee -= az * 0.32 * spreadW;
        lArm += az * 0.18 * spreadW; rArm += az * 0.18 * spreadW;
      }
      if (neutralW > 0.01) {
        // the trunk throws itself into the turn, chest first; the arms follow late
        const late = rig._airSteerLag;
        const bend = neutralW * (1 - 0.85 * held); // a held soar banks in one piece
        bodyRoll -= ax * 0.26 * neutralW;
        hipsY += ax * 0.16 * bend;
        torsoZ -= ax * 0.24 * bend;
        twist += ax * 0.34 * bend;
        lArm += late * 0.18 * bend; rArm -= late * 0.18 * bend;
        lean += az * 0.16 * bend;
        lLeg -= az * 0.14 * bend; rLeg += az * 0.12 * bend;
      }
    }

    // Ground-anticipation landing coil: feet drop beneath hips and knees soften right before touchdown
    if (vy < -4 && s.groundDist !== undefined && s.groundDist < Infinity) {
      const tti = s.groundDist / Math.max(-vy, 1);
      const prep = (1 - smooth(0.08, 0.38, tti)) * (1 - diveW) * (1 - spreadW * 0.7);
      if (prep > 0.01) {
        lLeg += (-0.58 - lLeg) * prep * 0.7;
        rLeg += (-0.28 - rLeg) * prep * 0.7;
        lKnee += (1.12 - lKnee) * prep * 0.7;
        rKnee += (0.88 - rKnee) * prep * 0.7;
        lFoot += (-0.24 - lFoot) * prep * 0.8;
        rFoot += (-0.20 - rFoot) * prep * 0.8;
        lArm += (-1.05 - lArm) * prep * 0.45;
        rArm += (-0.85 - rArm) * prep * 0.45;
        lean += (0.24 - lean) * prep * 0.55;
        headX += (0.18 - headX) * prep * 0.5;
        falling *= 1 - prep; // muscles take over to meet the ground
        tipped *= 1 - prep; // and the body swings upright over the feet
        lLegZ *= 1 - 0.6 * prep; rLegZ *= 1 - 0.6 * prep; lLegY *= 1 - 0.8 * prep; rLegY *= 1 - 0.8 * prep;
      }
    }

    // Keep elbows and knees anatomically safe under peak wind gust + steering
    lFore = Math.min(-0.06, lFore);
    rFore = Math.min(-0.06, rFore);
    lKnee = Math.max(0.06, lKnee);
    rKnee = Math.max(0.06, rKnee);

    // In steep belly-down dive/spread, keep headX authoritative (disable upright gaze & counter-pitch)
    headTrack = clamp(1 - diveW * 0.92 - spreadW * 0.78, 0.08, 1);
    w = ap.w + (ap.diveW - ap.w) * diveW + 2.5 * spreadW;
    z = ap.z + (ap.diveZ - ap.z) * diveW + 0.10 * spreadW - 0.1 * falling * (1 - spreadW); // loose limbs overshoot
  } else if (move === MOVE.REFLECT) {
    // Feet and hands are placed by bodyContacts.js; these angles only bring the limbs near
    const sit = pewSit(rig._sitT, charId, rig.breath, rig._sit);
    hipsPZ = -sit.slide; hipsPX = sit.shift;
    bob = (SEAT_BOB[charId] ?? -.30) + sit.rise;
    lean = sit.lean; twist = sit.twist; torsoZ = sit.roll;
    [headX, headY, headZ] = sit.look;
    lLeg = rLeg = -1.37;
    lLegZ = -.2; rLegZ = .2;
    lKnee = rKnee = 1.25;
    lFoot = rFoot = .12;
    lArm = rArm = -.45 - .4 * Math.max(0, lean);
    lArmZ = -.14; rArmZ = .14;
    lFore = rFore = -.95;
    w = 12; z = .92;
  } else if (move === MOVE.PERCH) {
    // low on a ledge over the city. Feet and hands are placed by bodyContacts.js
    const p = LEDGE_POSES[charId] ?? LEDGE_POSES.incendio;
    // Settle once. Keep both feet planted while the chest breathes and the eyes scan.
    rig._perchAge = (rig._perchAge ?? 0) + dt;
    const age = rig._perchAge;
    // Landing on it: the legs give first, the chest follows and the arms, flung out for balance, come down last.
    if (age <= dt) rig._caught = rig._airT > 0.08 ? clamp(0.65 + (rig._land ?? 0) * 0.5, 0, 1) : 0;
    const landing = CATCHES[charId] ?? CATCHES.incendio;
    const caught = rig._caught;
    const flung = caught * (1 - smooth(0.12, landing.time, age));
    rig.contact.flung = flung;
    const settle = (1 - caught) * Math.sin(Math.min(age * 4.2, Math.PI)) * Math.exp(-age * 1.6);
    const give = caught * Math.sin(Math.PI * clamp((age - 0.06) / (landing.time - 0.06), 0, 1)) ** 2;
    const glance = Math.sin(age / p.scan[1]) ** 5;
    const sway = Math.sin(age * 0.78) * p.sway;
    hipsX = p.pelvis;
    hipsPX = p.hips[0] + 0.004 * sway;
    hipsPZ = p.hips[2] + 0.035 * settle;
    bob = -p.hips[1] + 0.005 * rig.breath - 0.03 * settle - landing.dip * give;
    lean = p.lean - 0.12 + 0.1 * settle - 0.012 * rig.breath - landing.chest * flung + 0.1 * give;
    torsoZ = (p.side ?? 0) + 0.006 * sway;
    rig.contact.perchHeel = 0.15 * settle + 0.12 * give;
    twist = p.twist;
    headX = p.scan[2] - p.pelvis + 0.06 + 0.035 * Math.abs(glance);
    headY = 0.24 * p.scan[0] * glance;
    headZ = 0.2 * p.tilt * glance;
    // knees up and out
    lLeg = -1.9; rLeg = -1.9; lLegZ = -0.25 - 0.4 * p.open; rLegZ = -lLegZ; lKnee = 2.2; rKnee = 2.2;
    if (p.feet[1][0] > 0.5) { rLeg = -0.25; rLegZ = 1.05; rKnee = 0.1; rLegY = 0.5; } // leg drawn out to the side
    lLeg -= hipsX; rLeg -= hipsX; // the legs stay where they are as the pelvis tips
    lArm = -1.0; rArm = -1.0; lArmZ = -0.1; rArmZ = 0.1; lFore = -0.4; rFore = -0.4;
    if (p.arms?.[0]) { [lArm, lArmZ, lFore] = p.arms[0]; lArmZ = -lArmZ; }
    if (p.arms?.[1]) [rArm, rArmZ, rFore] = p.arms[1];
    if (flung > 0) {
      const [l, r] = landing.arms, mix = (a, b) => a + (b - a) * Math.min(1, flung * 1.2);
      if (l) { lArm = mix(lArm, l[0]); lArmZ = mix(lArmZ, -l[1]); lFore = mix(lFore, l[2]); }
      if (r) { rArm = mix(rArm, r[0]); rArmZ = mix(rArmZ, r[1]); rFore = mix(rFore, r[2]); }
    }
    w = 12 + 10 * flung; z = 0.85;
  } else if (moving) {
    // gait cycle: box legL is planted mid-stance at phase 0, legR at PI
    // Contacts and sounds use the actual stride clock. Lead the joint
    // targets by the spring response time so the heel arrives on that beat.
    w = 30; z = 0.95;
    const ph = rig._phase + cadence * Math.max(0, 2 * z / w - Math.min(dt, 1 / 60));
    const pr = ph + Math.PI;
    const rs = RUN_STYLES[charId] ?? RUN_STYLES.incendio;
    const a = strideAngle(amp, sprint);
    const kneeFold = (p) => Math.pow(pos(-Math.cos(p + 0.25)), 1.4); // heel kicks up through the swing
    const wave = (p) => Math.sin(p) + 0.08 * amp * Math.sin(p * 2 - 0.5); // subtle push-off / float shape
    const wL = wave(ph), wR = wave(pr);
    const kAmp = (0.7 + amp * 1.3) * rs.knee;
    lLeg = wL * a - 0.12 * amp; rLeg = wR * a - 0.12 * amp;
    lKnee = 0.1 + 0.12 * amp + kneeFold(ph) * kAmp; rKnee = 0.1 + 0.12 * amp + kneeFold(pr) * kAmp;
    // ankle: push off the toes at the back of the stride, toes up through the swing
    lFoot = (0.2 + (0.4 + rs.toe) * amp) * pos(Math.sin(ph - 0.3)) - 0.35 * kneeFold(ph);
    rFoot = (0.2 + (0.4 + rs.toe) * amp) * pos(Math.sin(pr - 0.3)) - 0.35 * kneeFold(pr);
    // arms counter the legs; elbows pump tighter on the forward swing
    const aa = a * (0.75 + 0.15 * sprint);
    lArm = -wL * aa + 0.05; rArm = -wR * aa + 0.05;
    lFore = -(0.55 + 0.75 * amp) - 0.4 * amp * pos(Math.sin(ph)) + rs.fore * amp - rs.armAsym * amp;
    rFore = -(0.55 + 0.75 * amp) - 0.4 * amp * pos(Math.sin(pr)) + rs.fore * amp + rs.armAsym * amp;
    lArmZ = -rs.armOut; rArmZ = rs.armOut; // elbows clear of the ribs
    if (s.rimRun) {
      // Open the arms for balance while keeping the stride and footfall phase.
      const spread = (charId === 'gwen' ? 0.72 : 0.48) * (1 - sprint * 0.4);
      lArmZ -= spread; rArmZ += spread;
      lArm *= 0.72; rArm *= 0.72;
      lFore *= 0.68; rFore *= 0.68;
    }
    lHand = rHand = 0.15;
    // trunk: pelvis turns with the leading leg, shoulders counter-rotate, hip drops
    // on the swing side, body is lowest mid-stance and highest at toe-off
    const gy = 0.4 + amp;
    hipsY = -Math.sin(ph) * 0.13 * gy * rs.twist;
    twist = Math.sin(ph) * 0.24 * gy * rs.twist;
    hipsZ = -Math.cos(ph) * 0.055 * (0.3 + amp) * rs.hipZ;
    torsoZ = -hipsZ * 0.7;
    hipsPX = -Math.cos(ph) * 0.025 * (1 - 0.5 * amp);
    lean = 0.1 + amp * 0.28 + sprint * 0.08 + rs.lean * amp + 0.03 * Math.cos(ph * 2) * amp;
    bob = -0.1 * amp + rs.bob * amp - Math.cos(ph * 2) * 0.035 * (0.4 + amp) * rs.bounce;
    if (move === MOVE.RUN_UP) {
      // Upright two-foot vertical wall-sprint: high knee drive, aggressive forward lean into
      // the ascent, tight pumping arms, head tilted up spotting the roofline ahead.
      lLeg -= 0.22; rLeg -= 0.22;
      lKnee += 0.24 * kneeFold(ph) + 0.12; rKnee += 0.24 * kneeFold(pr) + 0.12;
      lArm -= 0.24; rArm -= 0.24;
      lFore -= 0.32; rFore -= 0.32;
      lArmZ = -0.10; rArmZ = 0.10;
      lean += 0.18 + 0.08 * sprint;
      headX = -0.34;
    }
    if (move === MOVE.RUN_LEFT) { rArm = -0.9 + 0.3 * rArm; rArmZ = 1.15; rFore = -0.35; rHand = -0.4; } // near hand on the wall
    if (move === MOVE.RUN_RIGHT) { lArm = -0.9 + 0.3 * lArm; lArmZ = -1.15; lFore = -0.35; lHand = -0.4; }
  } else {
    // standing: weight rests on one hip and now and then rolls to the other; the eyes wander,
    // the chest follows late. bodyContacts.js keeps the feet planted under all of it.
    const st = STANCES[charId] ?? STANCES.incendio;
    const id = rig._idle ??= { side: 1, shift: 1, hold: 3, look: 1, yaw: 0, pitch: 0, chest: 0 };
    if ((id.hold -= dt) < 0) { id.side = -id.side; id.hold = st.hold * (0.7 + Math.random() * 0.8); }
    if ((id.look -= dt) < 0) {
      const away = Math.random() < 0.6; // otherwise come back to centre
      id.yaw = away ? (Math.random() * 2 - 1) * st.glance : 0;
      id.pitch = away ? (Math.random() - 0.6) * 0.2 : 0;
      id.look = 1.2 + Math.random() * 3;
    }
    id.shift = damp(id.shift, id.side, dt, 2.4);
    id.chest = damp(id.chest, id.yaw, dt, 1.6);
    const sway = Math.sin(s.time * 0.83) * 0.6 + Math.sin(s.time * 1.37 + 1) * 0.4; // never quite still
    const h = id.shift * st.hip;
    hipsPX = 0.05 * h + 0.004 * sway; hipsPZ = 0.005 * Math.sin(s.time * 0.61);
    hipsZ = 0.075 * h; torsoZ = -0.11 * h + 0.006 * sway;
    hipsY = -0.07 * h; twist = 0.06 * h + id.chest * 0.22;
    headY = id.yaw - id.chest * 0.22; headX = st.headX + id.pitch;
    lean = st.lean;
    bob = -st.soft + (st.bounce ?? 0) * Math.sin(s.time * 4.4);
    // arms hang from a moving chest: they lag the sway, and never match left to right
    const lag = Math.sin(s.time * 0.83 - 0.7) * 0.02;
    lArm = st.arm[0] + lag - 0.05 * h; rArm = st.arm[0] + lag + 0.05 * h;
    lArmZ = st.arm[1] + 0.02 * h; rArmZ = -st.arm[1] + 0.02 * h;
    lArmY = st.arm[2]; rArmY = -st.arm[2];
    lFore = st.arm[3] - 0.07 * h; rFore = st.arm[3] + 0.07 * h;
    lHand = rHand = 0.1;
    w = 14; z = 0.9;
  }

  if (s.tetherRun && s.anchor && !atkSpec) { // the web arm stays up on the line, the other keeps pumping
    aimTarget = s.anchor;
    if (s.swingHand === 0) { aimL = true; lFore = -0.3; lHand = 0; } else { aimR = true; rFore = -0.3; rHand = 0; }
  }

  // ---- starts, stops and sharp turns
  if (afoot && !atkSpec && !jumpSpec) {
    const push = clamp(mo.fwd / 40, 0, 1) * (1 - 0.5 * amp), k = mo.brake, turn = Math.abs(mo.pivot);
    // driving off: low, chest over the toes
    bob -= 0.06 * push; lean += 0.16 * push;
    // braking: heel dug in ahead, hips sat back and low, arms thrown out for balance
    if (k > 0.01) {
      const mix = (a, b) => a + (b - a) * k;
      if (moving) {
        const R = mo.lead === 1;
        lLeg = mix(lLeg, R ? 0.3 : -0.55); rLeg = mix(rLeg, R ? -0.55 : 0.3);
        lKnee = mix(lKnee, R ? 1.05 : 0.3); rKnee = mix(rKnee, R ? 0.3 : 1.05);
        lFoot = mix(lFoot, R ? 0.3 : -0.2); rFoot = mix(rFoot, R ? -0.2 : 0.3);
      }
      lArm = mix(lArm, mo.lead === 1 ? -0.75 : 0.35); rArm = mix(rArm, mo.lead === 1 ? 0.35 : -0.75);
      lArmZ = mix(lArmZ, -0.45); rArmZ = mix(rArmZ, 0.45);
      lFore = mix(lFore, -0.7); rFore = mix(rFore, -0.7);
      bob -= 0.17 * k; lean += 0.2 * k;
    }
    // pivoting: sink, and let the chest arrive before the hips
    bob -= 0.07 * turn; twist += 0.3 * mo.pivot; headY += 0.35 * mo.pivot;
    lArmZ -= 0.22 * turn; rArmZ += 0.22 * turn;
  }

  // ---- gaze: hold something interesting for a few seconds, look away, come back
  const gaze = rig._gaze ??= { on: true, t: 2, w: 0, yaw: 0, pitch: 0 };
  if ((gaze.t -= dt) < 0) {
    gaze.on = !gaze.on;
    gaze.t = gaze.on ? (moving ? 1 : 2.5) + Math.random() * 2.5 : 0.8 + Math.random() * (moving ? 3 : 1.6);
  }
  let gazeOn = 0;
  const wallIdleLook = s.climbing && (rig._crawl ?? 0) < 0.25 && Math.cos(g.rotation.z) > 0.7 && (rig._climbIdle?.see ?? 0) < 0.3;
  if (s.look && g.parent && headTrack > 0.5 && (!s.climbing || wallIdleLook) && !s.swinging && !wallRun && flip <= 0 && move !== MOVE.POST) {
    const p = g.parent.position;
    const dx = s.look.x - p.x, dy = s.look.y - (p.y + 1.65), dz = s.look.z - p.z;
    let a = Math.atan2(dx, dz) - heading;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    if (Math.abs(a) < 1.9 && (gaze.on || s.lookHard || atkSpec)) {
      gazeOn = 1;
      gaze.yaw = clamp(a, -1.25, 1.25);
      gaze.pitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.75, 0.6);
    }
  }
  gaze.w = damp(gaze.w, gazeOn, dt, 6);
  if (gaze.w > 0.01 && move !== MOVE.PERCH && move !== MOVE.REFLECT) {
    // the chest gives a little, the neck does the rest
    const gw = gaze.w * (1 - 0.85 * gazeHeld);
    if (!atkSpec) twist += gaze.yaw * 0.2 * gw;
    headY += (gaze.yaw - (hips.rotation.y + torso.rotation.y) * 0.4 - headY) * gw;
    const up = Math.max(-0.7, gaze.pitch - torso.rotation.x * 0.5 - heldPitch * tipped); // as far back as the neck goes
    headX += ((tipped > 0.01 ? up : gaze.pitch - torso.rotation.x * 0.5) - headX) * gw;
  }

  // ---- grounded jump coil / super-jump charge crouch (standing OR prowling run)
  if (move === MOVE.CHARGE && s.grounded && !atkSpec && !jumpSpec) {
    const c = clamp(mu, 0, 1);
    const deep = smooth(0.18, 1, c);
    const pulse = deep > 0.85 ? Math.sin(s.time * 28) * 0.014 * (deep - 0.85) / 0.15 : 0;
    if (moving) {
      // Predatory coiled crouch-run: stride stays active while hips drop and chest loads forward
      bob -= 0.22 * c + 0.08 * deep;
      lean += 0.28 * c + 0.16 * deep;
      lLeg -= 0.22 * c; rLeg -= 0.22 * c;
      lKnee += 0.42 * c; rKnee += 0.42 * c;
      lArm += 0.24 * deep; rArm += 0.24 * deep;
      lArmZ -= 0.16 * deep; rArmZ += 0.16 * deep;
      lFore -= 0.28 * c; rFore -= 0.28 * c;
      headX -= 0.24 * c;
    } else {
      // Stationary Spider-Man super-jump coil: character-distinct deep crouch with feet planted
      const mix = (a, b) => a + (b - a) * c;
      if (charId === 'peter') {
        // Iconic 3-point Spider-Man spring crouch: right fingertips low, left elbow cocked back
        lLeg = mix(lLeg, -1.06); rLeg = mix(rLeg, -0.78);
        lKnee = mix(lKnee, 1.88); rKnee = mix(rKnee, 1.62);
        lLegZ = mix(lLegZ, -0.32); rLegZ = mix(rLegZ, 0.30);
        lLegY = mix(lLegY, -0.26); rLegY = mix(rLegY, 0.24);
        lArm = mix(lArm, -0.58); rArm = mix(rArm, 0.78);
        lArmZ = mix(lArmZ, -0.24); rArmZ = mix(rArmZ, 0.68);
        lFore = mix(lFore, -0.32); rFore = mix(rFore, -0.82);
        lean = mix(lean, 0.86); twist = mix(twist, 0.22);
        bob = mix(bob, -0.44) + pulse;
        headX = mix(headX, -0.48);
      } else if (charId === 'miles') {
        // Loose Brooklyn track-sprinter coil on balls of sneakers, arms swept back to whip skyward
        lLeg = mix(lLeg, -1.02); rLeg = mix(rLeg, -0.72);
        lKnee = mix(lKnee, 1.78); rKnee = mix(rKnee, 1.54);
        lLegZ = mix(lLegZ, -0.24); rLegZ = mix(rLegZ, 0.24);
        lArm = mix(lArm, 0.88); rArm = mix(rArm, 0.62);
        lArmZ = mix(lArmZ, -0.42); rArmZ = mix(rArmZ, 0.44);
        lFore = mix(lFore, -0.92); rFore = mix(rFore, -0.78);
        lean = mix(lean, 0.68); twist = mix(twist, -0.18);
        bob = mix(bob, -0.36) + pulse * 1.4;
        headX = mix(headX, -0.36);
      } else if (charId === 'gwen') {
        // Sleek dancer's deep plié coil: knees tracking cleanly, chest poised, arms drawn back
        lLeg = mix(lLeg, -0.92); rLeg = mix(rLeg, -0.84);
        lKnee = mix(lKnee, 1.68); rKnee = mix(rKnee, 1.62);
        lLegZ = mix(lLegZ, -0.22); rLegZ = mix(rLegZ, 0.22);
        lLegY = mix(lLegY, -0.24); rLegY = mix(rLegY, 0.24);
        lArm = mix(lArm, 0.72); rArm = mix(rArm, 0.56);
        lArmZ = mix(lArmZ, -0.48); rArmZ = mix(rArmZ, 0.46);
        lFore = mix(lFore, -0.62); rFore = mix(rFore, -0.58);
        lean = mix(lean, 0.48); twist = mix(twist, 0.14);
        bob = mix(bob, -0.34) + pulse * 0.7;
        headX = mix(headX, -0.28);
      } else if (charId === 'noir') {
        // Heavy brooding gargoyle coil under the brim, elbows tight inside the coat
        lLeg = mix(lLeg, -1.04); rLeg = mix(rLeg, -0.82);
        lKnee = mix(lKnee, 1.84); rKnee = mix(rKnee, 1.66);
        lLegZ = mix(lLegZ, -0.28); rLegZ = mix(rLegZ, 0.28);
        lArm = mix(lArm, -0.46); rArm = mix(rArm, 0.72);
        lArmZ = mix(lArmZ, -0.26); rArmZ = mix(rArmZ, 0.52);
        lFore = mix(lFore, -0.68); rFore = mix(rFore, -1.04);
        lean = mix(lean, 0.88); twist = mix(twist, 0.14);
        bob = mix(bob, -0.42) + pulse * 0.6;
        headX = mix(headX, -0.36);
      } else {
        lLeg = mix(lLeg, -0.96); rLeg = mix(rLeg, -0.82);
        lKnee = mix(lKnee, 1.74); rKnee = mix(rKnee, 1.60);
        lLegZ = mix(lLegZ, -0.26); rLegZ = mix(rLegZ, 0.26);
        lArm = mix(lArm, 0.78); rArm = mix(rArm, 0.78);
        lArmZ = mix(lArmZ, -0.40); rArmZ = mix(rArmZ, 0.40);
        lFore = mix(lFore, -0.84); rFore = mix(rFore, -0.84);
        lean = mix(lean, 0.64);
        bob = mix(bob, -0.36) + pulse;
        headX = mix(headX, -0.34);
      }
      lFoot = mix(lFoot, -0.22); rFoot = mix(rFoot, -0.22);
      w = Math.max(w, 22);
      z = 0.86;
    }
  }

  if (land > 0.01 && s.grounded && !atkSpec && move !== MOVE.PERCH) { // a perch has its own catch
    const legLand = land * (moving && move === MOVE.NONE ? 1 - 0.36 * amp : 1);
    if (charId === 'gwen') {
      // Absorb on the forward foot and let the opposite shoulder carry through.
      const lead = clamp((legR.pivot.rotation.x - legL.pivot.rotation.x) * 2, -1, 1);
      lLeg -= legLand * (0.55 + 0.12 * lead); rLeg -= legLand * (0.55 - 0.12 * lead);
      lKnee += legLand * (1.1 + 0.12 * lead); rKnee += legLand * (1.1 - 0.12 * lead);
      lArm += land * 0.42 * lead; rArm -= land * 0.42 * lead;
      lArmZ -= land * 0.24; rArmZ += land * 0.24;
      lean += land * 0.42;
      twist += land * 0.22 * lead;
      bob -= land * 0.2;
      lFoot -= land * 0.14; rFoot -= land * 0.14;
    } else if (charId === 'noir') {
      // Heavy pulp superhero 3-point crouch: deep knee drop, right hand low, left arm back
      lLeg -= legLand * 0.72; rLeg -= legLand * 0.38;
      lKnee += legLand * 1.35; rKnee += legLand * 1.05;
      lArm -= land * 0.65; rArm += land * 0.65;
      lArmZ -= land * 0.25; rArmZ += land * 0.55;
      lFore -= land * 0.15; rFore -= land * 0.65;
      lean += land * 0.95;
      bob -= land * 0.5;
      lLegZ -= legLand * 0.18; rLegZ += legLand * 0.18;
      lFoot -= land * 0.3; rFoot -= land * 0.3;
    } else if (charId === 'miles') {
      // Springy street-parkour superhero absorb ready to chain-jump
      lLeg -= legLand * 0.65; rLeg -= legLand * 0.45;
      lKnee += legLand * 1.25; rKnee += legLand * 1.05;
      lArm += land * 0.45; rArm -= land * 0.55;
      lArmZ -= land * 0.45; rArmZ += land * 0.35;
      lFore -= land * 0.45; rFore -= land * 0.35;
      lean += land * 0.46;
      twist += land * 0.28;
      bob -= land * 0.16;
      lFoot -= land * 0.25; rFoot -= land * 0.25;
      lLegZ -= legLand * 0.15; rLegZ += legLand * 0.15;
    } else if (charId === 'peter') {
      // Iconic classic Spider-Man three-point crouch landing: deep knee drop, hand grounded, opposite arm swept wide
      lLeg -= legLand * 0.76; rLeg -= legLand * 0.34;
      lKnee += legLand * 1.42; rKnee += legLand * 0.96;
      lArm -= land * 0.58; rArm += land * 0.55;
      lArmZ -= land * 0.22; rArmZ += land * 0.72;
      lFore -= land * 0.18; rFore -= land * 0.42;
      lean += land * 0.95;
      twist += land * 0.24;
      bob -= land * 0.68;
      lLegZ -= legLand * 0.24; rLegZ += legLand * 0.22;
      lFoot -= land * 0.28; rFoot -= land * 0.25;
    } else {
      lLeg -= legLand * 0.55; rLeg -= legLand * 0.55;
      lKnee += legLand * 1.1; rKnee += legLand * 1.1;
      lArm += land * 0.35; rArm += land * 0.35;
      lean += land * 0.4;
      bob -= land * 0.12;
      lFoot -= land * 0.3; rFoot -= land * 0.3;
      lLegZ -= legLand * 0.12; rLegZ += legLand * 0.12;
      lFore -= land * 0.4; rFore -= land * 0.4;
    }
  }

  if (move === MOVE.RECOVER) bob -= 0.22 * land; // sink all the way into the crouch

  // ---- ground-hop takeoff anticipation before the first web fires
  const hop = clamp(s.swingHop ?? 0, 0, 1);
  if (hop > 0.01 && !s.swinging && !atkSpec && !jumpSpec) {
    const hopHand = s.swingHand === 0 ? 0 : 1;
    const mix = (a, b) => a + (b - a) * hop;
    // Coiled spring-launch knee drive (mirror lead leg opposite the firing hand)
    if (hopHand === 1) {
      lLeg = mix(lLeg, -0.78); lKnee = mix(lKnee, 1.28); lFoot = mix(lFoot, 0.35);
      rLeg = mix(rLeg, 0.38);  rKnee = mix(rKnee, 0.32); rFoot = mix(rFoot, 0.55);
      lArm = mix(lArm, 0.42);  lArmZ = mix(lArmZ, -0.48); lFore = mix(lFore, -0.35);
      if (s.nextAnchor) { aimTarget = s.nextAnchor; aimR = true; }
      else { rArm = mix(rArm, -2.05); rArmZ = mix(rArmZ, 0.18); }
      rFore = mix(rFore, -0.14); rHand = mix(rHand, -0.25);
      twist += 0.16 * hop;
    } else {
      rLeg = mix(rLeg, -0.78); rKnee = mix(rKnee, 1.28); rFoot = mix(rFoot, 0.35);
      lLeg = mix(lLeg, 0.38);  lKnee = mix(lKnee, 0.32); lFoot = mix(lFoot, 0.55);
      rArm = mix(rArm, 0.42);  rArmZ = mix(rArmZ, 0.48); rFore = mix(rFore, -0.35);
      if (s.nextAnchor) { aimTarget = s.nextAnchor; aimL = true; }
      else { lArm = mix(lArm, -2.05); lArmZ = mix(lArmZ, -0.18); }
      lFore = mix(lFore, -0.14); lHand = mix(lHand, -0.25);
      twist -= 0.16 * hop;
    }
    lean -= 0.14 * hop;
    bob += 0.06 * hop;
    headX -= 0.14 * hop;
    w = Math.max(w, 22);
  }

  // ---- easter egg: the point. One arm locked out at the target, the other hand on the hip,
  // or out at a second target.
  if (s.point && !atkSpec) {
    aimTarget = s.point;
    aimL = true; // box armL = model right hand
    lFore = 0; lHand = 0;
    if (s.point2) {
      aimTargetL = s.point; aimTargetR = s.point2;
      aimR = true;
      rFore = 0; rHand = 0;
    } else {
      rArm = 0.25; rArmZ = 0.55; rFore = -1.5; rArmY = 0.4;
    }
    lean += 0.08;
    headX -= 0.05;
  }

  // ---- ground slingshot: a web in each hand, leaning back against them as they load
  if (s.sling && !atkSpec) {
    aimL = aimR = true; // box armL = model right hand
    aimTargetL = s.sling.a; aimTargetR = s.sling.b;
    const load = s.sling.load;
    lFore = rFore = -0.1 - 0.3 * load;
    lHand = rHand = -0.1;
    lean -= 0.12 + 0.3 * load;
    bob -= 0.05 + 0.13 * load;
    lKnee += 0.35 * load; rKnee += 0.35 * load;
    lLeg -= 0.3 * load; rLeg -= 0.3 * load;
    headX += 0.1 + 0.2 * load;
  }

  // ---- whole-body orientation: pitch (tilt + flip + attack pitch) and roll about the body centre
  const posed = Boolean(atkSpec || jumpSpec || streetMove);
  const zipPose = Boolean(zipArm);
  let rollT = bodyRoll;
  const yaw = g.rotation.y;
  if (dt > 0 && !posed) {
    let dYaw = yaw - (rig._prevYaw ?? yaw);
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    const yawRate = dYaw / dt;
    if (s.climbing) {
      rollT = bodyRoll;
    } else if (wallRun) {
      rollT = move === MOVE.RUN_LEFT ? 0.42 : move === MOVE.RUN_RIGHT ? -0.42 : 0; // feet to the wall, head out (upright for vertical wall-run)
    } else if (s.swinging && !s.zipReleased && s.anchor && g.parent) {
      // hang from the hands: tip sideways so the body lines up with the rope + carving bank
      const p = g.parent.position;
      _v.set(p.x - s.anchor.x, p.y + 1.3 - s.anchor.y, p.z - s.anchor.z).normalize(); // anchor -> hand
      const ropeRoll = clamp(Math.asin(clamp(_v.x * Math.cos(yaw) - _v.z * Math.sin(yaw), -1, 1)) * 0.85, -0.9, 0.9);
      const steerRoll = clamp(s.steer ?? 0, -1, 1) * 0.26;
      rollT = clamp(ropeRoll + steerRoll, -1.05, 1.05);
    } else if (s.grounded && moving && !s.climbing) {
      rollT = clamp(-Math.atan(s.hSpeed * yawRate / 26) * 0.7, -0.35, 0.35); // lean into turns
    } else if (!s.grounded && !s.climbing) {
      // Fade upright Z-roll as body pitches horizontal/head-first (dive banking uses hipsY/twist)
      const uprightness = clamp(Math.cos(s.tilt ?? 0), 0, 1);
      const turnRoll = clamp(-Math.atan(s.hSpeed * yawRate / 26) * 0.5, -0.5, 0.5);
      rollT = clamp(bodyRoll + turnRoll, -0.55, 0.55) * uprightness;
    }
  }
  rollT += heldRoll * tipped;
  rig._held = held;
  rig._prevYaw = yaw;
  rig._wasSwing = Boolean(s.swinging && !s.zipping && !atkSpec && move !== MOVE.HANG);
  // carry rotational inertia out of a latched swing release into free air
  if (s.swinging && !s.zipping && (s.swingLatched ?? true) && move !== MOVE.HANG) {
    rig._swingExitPitch = s.tilt ?? 0;
    rig._swingExitRoll = g.rotation.z;
  } else if (freeAir && !jumpSpec && flip <= 0) {
    const exitDecay = Math.exp(-dt * 6.5);
    rig._swingExitPitch = (rig._swingExitPitch ?? 0) * exitDecay;
    rig._swingExitRoll = (rig._swingExitRoll ?? 0) * exitDecay;
  } else {
    rig._swingExitPitch = 0;
    rig._swingExitRoll = 0;
  }
  // hanging: over backwards into it, and back up if the swing starts again
  rig._hang = s.swinging ? clamp((rig._hang ?? 0) + (move === MOVE.HANG ? dt : -dt) / 0.75, 0, 1) : 0;
  const totalFlip = flip + jumpFlip + Math.PI * smooth(0, 1, rig._hang);
  // Preserve unfinished rotation on interruption, including touchdown or a roll.
  const cut = wrapAngle((rig._flip ?? 0) - totalFlip);
  if (jumpChanged || (!jumpSpec && totalFlip === 0)) rig._flipPrev -= cut;
  rig._flip = totalFlip;
  // the whole body tips into a start and back against a stop, then rocks upright
  const swayFwd = mo.fwd < 0 && s.braking === false ? 0 : mo.fwd;
  const sway = spring(rig, 'sway', afoot && !posed ? clamp(swayFwd / 45, -1, 1) * (swayFwd < 0 ? 0.3 : 0.2) : 0, dt, 11, 0.5);
  let pitchT = atkSpec ? bodyPitch : (jumpSpec ? s.tilt * 0.35 : s.tilt + bodyPitch + (freeAir ? (rig._swingExitPitch ?? 0) * 0.55 : 0));
  if (move === MOVE.BAR || move === MOVE.SKID) pitchT = 0;
  pitchT += (heldPitch - pitchT) * tipped;
  const basePitch = g.rotation.x - rig._flipPrev;
  const nextPitch = damp(basePitch, pitchT, dt, posed || zipPose || move === MOVE.ALIGHT || move === MOVE.PERCH ? 18 : 10);
  // Limit recovery only. Authored spins still follow their keyframes exactly.
  g.rotation.x = basePitch + clamp(nextPitch - basePitch, -18 * dt, 18 * dt) + totalFlip + sway;
  rig._flipPrev = totalFlip + sway;
  if (s.climbing && !posed) {
    const sp = rig._sp.roll ??= [rollT, 0], turn = rig._climbTurn ??= { a: 0, v: 0, pull: 0, dir: 0 };
    turn.a = sp[0]; turn.v = sp[1];
    climbTurn(turn, rollT, dt);
    sp[0] = g.rotation.z = turn.a; sp[1] = turn.v;
  } else {
    rig._climbTurn = null;
    g.rotation.z = spring(rig, 'roll', rollT, dt, posed ? 18 : 9, 0.8, !posed);
  }
  _v.set(0, 1, 0).applyEuler(g.rotation);
  g.position.set(-_v.x, 1 - _v.y, -_v.z);
  // Vertical wall-run pitches back so the body stands perpendicular to the facade: pull the
  // feet back onto the wall plane (RADIUS = 0.4m) so shins/boots never sink into the building.
  rig._runUpBlend = damp(rig._runUpBlend ?? 0, move === MOVE.RUN_UP ? 1 : 0, dt, 18);
  if (rig._runUpBlend > 0.005) {
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const feetFwd = g.position.x * sy + g.position.z * cy;
    const over = Math.max(0, feetFwd - 0.4) * rig._runUpBlend;
    if (over > 0) {
      g.position.x -= sy * over;
      g.position.z -= cy * over;
    }
  }
  if (move === MOVE.ROLL) { // stay low: over the hands, across the back, up onto the feet
    const over = Math.sin(Math.PI * mu);
    g.position.y -= (0.55 - 0.2 * over * over) * smooth(0, 0.25, mu) * (1 - smooth(0.82, 1, mu));
  }

  // Impact drives the ribs first, then the free limbs through their springs.
  const recoil = s.recoil ?? 0;
  if (recoil && !atkSpec && !s.swinging && !s.climbing && move === MOVE.NONE) {
    lean -= 0.65 * recoil;
    torsoZ -= 0.6 * recoil * (s.recoilSide ?? 0);
    headX += 0.48 * recoil;
    lArmZ -= 0.8 * recoil; rArmZ += 0.8 * recoil;
    lKnee += 0.58 * recoil; rKnee += 0.32 * recoil;
  }
  rig.recoil = recoil;
  // ---- trunk
  hips.position.y = 0.95 - (s.street?.sink ?? 0) + spring(rig, 'bob', bob, dt, posed || zipPose || land > 0.3 || move === MOVE.CHARGE ? 26 : 18, zipPose ? 0.68 : 0.85);
  hips.rotation.y = spring(rig, 'hipsY', hipsY, dt, posed || zipPose ? 26 : 14, zipPose ? 0.68 : 0.82, false);
  hips.rotation.x = spring(rig, 'hipsX', hipsX, dt, 10, 0.85);
  hips.rotation.z = spring(rig, 'hipsZ', hipsZ, dt, 14, 0.8);
  hips.position.x = spring(rig, 'hipsPX', hipsPX, dt, 12, 0.85);
  hips.position.z = spring(rig, 'hipsPZ', hipsPZ, dt, zipPose ? 22 : 10, zipPose ? 0.68 : 0.85);
  torso.rotation.x = spring(rig, 'lean', lean, dt, posed ? Math.min(w, 24) : zipPose ? 24 : Math.min(w, 14), zipPose ? 0.60 : Math.max(z, 0.7));
  torso.rotation.y = spring(rig, 'twist', twist, dt, posed || zipPose ? 24 : s.climbing ? 15 : 8 + 5 * falling, zipPose ? 0.68 : 0.8);
  torso.rotation.z = spring(rig, 'torsoZ', torsoZ, dt, posed || zipPose ? 22 : 12, 0.82);
  torso.rotation.x -= rig.breath * 0.012; // the ribs open on the inhale
  torso.scale.y = 1 + rig.breath * 0.01;
  // keep the gaze steadier than the body: counter part of the pitch and roll
  head.rotation.x = spring(rig, 'headX', headX, dt, 12, 0.85)
    + (-torso.rotation.x * 0.5 - (s.swinging ? s.tilt * 0.35 : 0)) * headTrack;
  head.rotation.y = spring(rig, 'headY', headY, dt, 8, 0.9)
    // round a full twist the neck leads into the turn and comes back, it does not wind up with the hips
    - (move === MOVE.VAULT ? Math.sin(hips.rotation.y) * 0.45 + torso.rotation.y * 0.6 : posed ? torso.rotation.y * 0.45 : (hips.rotation.y + torso.rotation.y) * (s.climbing ? 0.6 + 0.35 * (rig._crawl ?? 0) : 0.6));
  const headCounterRoll = s.climbing ? climbLean : g.rotation.z;
  head.rotation.z = -headCounterRoll * 0.4 - torso.rotation.z * (s.climbing ? 0.35 + 0.5 * (rig._crawl ?? 0) : 0.35) + spring(rig, 'headZ', headZ, dt, 7, 0.9);

  // ---- targeted arm aiming (rope swing, web-sling cast, OR web-zipline lat pull / row)
  let rArmW = w, rArmZt = z;
  let lArmW = w, lArmZt = z;
  if (zipArm) {
    const p = zipArm.pull;
    const cl = zipArm.clench;
    const rel = zipArm.rel;
    const fl = zipArm.fling;
    const oh = zipArm.overhead;
    const flare = zipArm.flare;
    const st = zipArm.st;
    const midFlare = Math.sin(p * Math.PI) * 0.42 * flare * (1 - rel);
    const heaveFore = -0.05 + (-1.94 + 0.05) * Math.pow(p, 0.78) - 0.06 * cl;
    const foreBend = Math.min(-0.05, heaveFore + (zipArm.propelFore - heaveFore) * rel + 0.06 * fl);
    const peakX = (1.16 + (0.72 - 1.16) * oh) + 0.10 * cl;
    const peakZ = (0.64 + (0.90 - 0.64) * oh) * flare + 0.08 * cl;
    const peakY = 0.42 + (0.90 - 0.42) * oh;
    const propelX = 0.88 + 0.22 * fl;
    const propelZ = zipArm.propelArmZ + 0.24 * fl;
    if (aimTarget && rel < 0.99) torso.updateWorldMatrix(true, false);

    // Arm L (side -1, model right)
    let reachLX = -2.75 + 0.75 * (1 - oh), reachLZ = -0.14;
    if (aimTarget && rel < 0.99) {
      _v.copy(aimTarget);
      torso.worldToLocal(_v).sub(armL.pivot.position).normalize();
      const raw = Math.atan2(-_v.z, -_v.y);
      reachLX = clamp(raw > 0.8 ? raw - TAU : raw, -2.98, -0.85);
      reachLZ = clamp(Math.asin(clamp(_v.x, -1, 1)) - 0.10, -1.2, 1.2);
    }
    const heaveLX = reachLX + (peakX - reachLX) * p;
    const heaveLZ = reachLZ + (-peakZ - reachLZ) * p - midFlare;
    const heaveLY = -peakY * p;
    lArm = heaveLX + (propelX - heaveLX) * rel - st * 0.10 * p;
    lArmZ = heaveLZ + (-propelZ - heaveLZ) * rel;
    lArmY = heaveLY + (-0.22 - heaveLY) * rel;
    lFore = foreBend;

    // Arm R (side +1, model left)
    let reachRX = -2.75 + 0.75 * (1 - oh), reachRZ = 0.14;
    if (aimTarget && rel < 0.99) {
      _v.copy(aimTarget);
      torso.worldToLocal(_v).sub(armR.pivot.position).normalize();
      const raw = Math.atan2(-_v.z, -_v.y);
      reachRX = clamp(raw > 0.8 ? raw - TAU : raw, -2.98, -0.85);
      reachRZ = clamp(Math.asin(clamp(_v.x, -1, 1)) + 0.10, -1.2, 1.2);
    }
    const heaveRX = reachRX + (peakX - reachRX) * p;
    const heaveRZ = reachRZ + (peakZ - reachRZ) * p + midFlare;
    const heaveRY = peakY * p;
    rArm = heaveRX + (propelX - heaveRX) * rel + st * 0.10 * p;
    rArmZ = heaveRZ + (propelZ - heaveRZ) * rel;
    rArmY = heaveRY + (0.22 - heaveRY) * rel;
    rFore = foreBend;

    // Pick the nearest equivalent angle to each actual cast direction once.
    // Keep the subsequent row unwrapped so it always passes in front.
    if (enteringZip) {
      const { lArm: left, rArm: right } = rig._sp;
      if (left) left[0] = lArm + wrapAngle(left[0] - lArm);
      if (right) right[0] = rArm + wrapAngle(right[0] - rArm);
    }
    // Reach before even a close web catches, soften into the pull.
    lArmW = rArmW = 30 + 10 * (1 - smooth(0, 0.25, p));
    lArmZt = rArmZt = 0.64;
  } else if ((aimR || aimL) && (aimTarget || aimTargetL || aimTargetR)) {
    torso.updateWorldMatrix(true, false);
    const reachW = s.swinging ? 28 + 10 * (1 - smooth(0.06, 0.18, s.swingAge ?? 1)) : 28;
    const tgtR = aimTargetR || aimTarget;
    const tgtL = aimTargetL || aimTarget;
    // The point keeps its hand in front of the chest: a target behind the body (the camera turned
    // away, or the body still turning) would swing the arm back through the angle wrap and twist it.
    // Two targets may stand on opposite sides, so two hands open wider.
    const minZ = s.point2 ? 0.2 : 0.4;
    const pointCone = s.point && !atkSpec ? (d) => {
      d.z = Math.max(d.z, minZ);
      d.y = clamp(d.y, -0.75, 0.8);
      return d.normalize();
    } : (d) => d;
    if (aimR && tgtR) {
      _v.copy(tgtR);
      pointCone(torso.worldToLocal(_v).sub(armR.pivot.position).normalize());
      rArmZ = Math.asin(clamp(_v.x, -1, 1));
      rArm = Math.atan2(-_v.z, -_v.y);
      rArmW = reachW; rArmZt = 0.88;
    }
    if (aimL && tgtL) {
      _v.copy(tgtL);
      pointCone(torso.worldToLocal(_v).sub(armL.pivot.position).normalize());
      lArmZ = Math.asin(clamp(_v.x, -1, 1));
      lArm = Math.atan2(-_v.z, -_v.y);
      lArmW = reachW; lArmZt = 0.88;
    }
  }

  // loose limbs answer to the world as well as to the pose (ragdoll.js); a hand on the line does not
  const doll = rig.ragdoll ??= createRagdoll();
  doll.update(dt, {
    impact: freeAir ? recoil : 0,
    on: rig._wasSwing && s.swingLatched !== false,
    carry: !s.swinging && !s.grounded && !s.climbing && !wallRun && !atkSpec && !jumpSpec && flip <= 0 && move === MOVE.NONE,
    vx, vy, vz, body: g, pitch: g.rotation.x - rig._flipPrev, charId,
    jolt: s.swinging && !s.zipping ? (s.catchImpact ?? 0) * (1 - smooth(0.1, 0.6, s.swingLatchAge ?? 1)) : 0,
    falling, spread: rig._spread,
    yawAt: yaw + hips.rotation.y + torso.rotation.y * 0.5,
    rollAt: g.rotation.z + hips.rotation.z + torso.rotation.z * 0.5,
  });
  const limp = doll.loose > 0 || doll.falling > 0, give = doll.give;
  const legGive = 1 - 0.5 * (rig._drop ?? 0); // gusts must not scissor the legs in a drop
  const speedOf = (key) => rig._sp[key]?.[1] ?? 0;
  const limb = (upper, up, low, side, sideT, upT, lowT, isArm, held, uw, uz, lw, lz, i) => {
    const free = limp && !held;
    const k = free ? give : 1;
    const base = isArm ? torso.rotation.x : 0;
    const was = speedOf(up);
    const now = (rig._sp[up]?.[0] ?? upT) + base, out = rig._sp[side]?.[0] ?? sideT;
    const a = spring(rig, up, upT, dt, uw * k, uz, isArm && !zipArm, free ? (isArm ? doll.arm(now, out, i) : doll.leg(now, out, i) * legGive) : 0);
    upper.rotation.x = a;
    upper.rotation.z = spring(rig, side, sideT, dt, uw * k, uz, false, free ? doll.side(now, out, i, isArm) : 0);
    const upperAcc = free && dt > 0 ? clamp((speedOf(up) - was) / dt, -120, 120) : 0;
    const bend = a + base + (rig._sp[low]?.[0] ?? lowT);
    return spring(rig, low, lowT, dt, lw * k, lz, false, free ? (isArm ? doll.fore : doll.shin)(bend, upperAcc, i) : 0)
      + (free ? doll.shudder(isArm ? 'fore' : 'shin', i) : 0);
  };
  const foreW = (aim) => (zipArm ? 30 : aim ? 22 : w), foreZ = (aim) => (zipArm ? 0.72 : aim ? 0.9 : z);
  const lBend = limb(armL.pivot, 'lArm', 'lFore', 'lArmZ', lArmZ, lArm, lFore, true, aimL || zipArm, lArmW, lArmZt, foreW(aimL), foreZ(aimL), 0);
  const rBend = limb(armR.pivot, 'rArm', 'rFore', 'rArmZ', rArmZ, rArm, rFore, true, aimR || zipArm, rArmW, rArmZt, foreW(aimR), foreZ(aimR), 1);
  const foreMax = zipArm ? -0.05 : 0; // elbows do not bend backwards when thrown about
  armL.fore.rotation.x = clamp(lBend, -2.65, foreMax);
  armR.fore.rotation.x = clamp(rBend, -2.65, foreMax);
  legL.shin.rotation.x = Math.max(0, limb(legL.pivot, 'lLeg', 'lKnee', 'lLegZ', lLegZ, lLeg, lKnee, false, false, w, z, w, z, 0)); // knees never hyperextend
  legR.shin.rotation.x = Math.max(0, limb(legR.pivot, 'rLeg', 'rKnee', 'rLegZ', rLegZ, rLeg, rKnee, false, false, w, z, w, z, 1));
  legL.shin.rotation.x = Math.min(2.72, legL.shin.rotation.x);
  legR.shin.rotation.x = Math.min(2.72, legR.shin.rotation.x);
  // Feed the measured fold back into the next physics step.
  rig.tuck = smooth(0.45, 2.25, (legL.shin.rotation.x + legR.shin.rotation.x) * 0.5);
  armL.pivot.rotation.y = spring(rig, 'lArmY', aimL ? 0 : lArmY, dt, zipArm ? 26 : 14, zipArm ? 0.72 : 0.85);
  armR.pivot.rotation.y = spring(rig, 'rArmY', aimR ? 0 : rArmY, dt, zipArm ? 26 : 14, zipArm ? 0.72 : 0.85);
  legL.pivot.rotation.y = spring(rig, 'lLegY', lLegY, dt, 14, 0.85);
  legR.pivot.rotation.y = spring(rig, 'rLegY', rLegY, dt, 14, 0.85);
  const point = !s.grounded && !s.climbing && !s.move ? AIR_POINT[s.charId] ?? 0 : 0;
  if (point) [lFoot, rFoot] = [lFoot, rFoot].map((f) => Math.max(f, Math.min(1, f + point * smooth(-0.1, 0.25, f))));
  legL.foot.rotation.x = spring(rig, 'lFoot', lFoot, dt, w, z) + doll.shudder('foot', 0);
  legR.foot.rotation.x = spring(rig, 'rFoot', rFoot, dt, w, z) + doll.shudder('foot', 1);
  armL.hand.rotation.x = spring(rig, 'lHand', lHand, dt, Math.min(w, 20), 0.8) + (aimL ? 0 : doll.shudder('hand', 0));
  armR.hand.rotation.x = spring(rig, 'rHand', rHand, dt, Math.min(w, 20), 0.8) + (aimR ? 0 : doll.shudder('hand', 1));

  updateContact(rig, dt, s, { atkSpec, jumpSpec, move, moving, amp, sprint, flip, land, aimL, aimR, charId, chargeU: move === MOVE.CHARGE ? mu : 0 });

  const atkGlow = atkSpec ? 0.9 : (rig._dive ?? 0) * 0.45 * smooth(16, 50, fallSpd);
  const flick = 1.8 + atkGlow + Math.sin(s.time * 17) * 0.25 + Math.sin(s.time * 41) * 0.2;
  rig.glowMats[0].emissiveIntensity = flick;
  rig.glowMats[1].emissiveIntensity = 2.4 + atkGlow * 0.6 + Math.sin(s.time * 3) * 0.2;
}

function updateContact(rig, dt, s, p) {
  const c = rig.contact;
  const [hl, hr] = c.hands;
  const tumbling = p.flip > 0 || p.move === MOVE.ROLL || p.move === MOVE.MANTLE || p.move === MOVE.OVERHANG || p.move === MOVE.ALIGHT;
  const wallRun = p.move === MOVE.RUN_UP || p.move === MOVE.RUN_LEFT || p.move === MOVE.RUN_RIGHT;
  const onGround = s.grounded && !s.swinging && !s.climbing && !wallRun && !tumbling;
  c.grid = s.grid;
  c.seated = p.move === MOVE.REFLECT;
  c.sit = c.seated ? rig._sit : null;
  c.platform = s.platform;
  c.mode = s.climbing ? 'wall' : wallRun ? 'wallrun' : onGround ? 'ground' : null;
  c.wallRunSide = p.move === MOVE.RUN_LEFT ? 1 : p.move === MOVE.RUN_RIGHT ? -1 : 0;
  c.wallYaw = (s.climbing || wallRun || p.move === MOVE.MANTLE) ? (s.wallYaw ?? rig.group.rotation.y) : null;
  const style = CLIMB_STYLES[p.charId] ?? CLIMB_STYLES.incendio;
  c.kneeOut = style.ikKneeOut;
  c.pointToe = style.pointToe;
  c.w = damp(c.w, s.climbing || wallRun ? 1 : 0, dt, 14);
  // pulling up out of a climb: the hands stay on the ledge and press the body over it
  const pressing = p.move === MOVE.MANTLE;
  if (!s.climbing) { rig._perch = 0; if (rig._climbIdle) rig._climbIdle.rest = 0; }
  if (!s.climbing && !pressing) rig.gait.stop();

  // feet: both down at rest, alternating through the gait (on ground OR wall-run), free during attacks, tricks and slides
  const free = p.atkSpec || p.jumpSpec || p.move === MOVE.SLIDE || p.move === MOVE.REFLECT;
  const runningFeet = (onGround || wallRun) && p.moving && !free;
  // onto a perch both feet close on the stone at once
  rig._stand = onGround ? damp(rig._stand ?? 0, !p.moving && !free ? 1 : 0, dt, p.move === MOVE.PERCH ? 45 : 18) : 0;
  c.stance = (STANCES[p.charId] ?? STANCES.incendio).feet;
  c.stand = rig._stand;
  c.crouch = Math.max(p.move === MOVE.PERCH ? 0 : p.land, (p.chargeU ?? 0) * (p.moving ? 0.45 : 0.88));
  c.perch = p.move === MOVE.PERCH && onGround ? LEDGE_POSES[p.charId] ?? LEDGE_POSES.incendio : null;
  if (c.perch) {
    const root = rig.group.parent?.position ?? rig.group.position, yaw = rig.group.rotation.y, l = c.lip;
    if (!l || Math.hypot(root.x - l.x, root.z - l.z) > 0.04 || Math.abs(yaw - l.yaw) > 0.1) {
      c.lip = readLedge(s.grid, root, yaw, l ?? { dir: new THREE.Vector3() });
    }
  } else { c.lip = null; c.perchHeel = 0; c.flung = 0; rig._perchAge = 0; rig._caught = 0; }
  c.alighting = Boolean(c.perch) && rig._caught > 0 && rig._perchAge < 0.3;
  rig._airT = s.grounded ? 0 : (rig._airT ?? 0) + dt;
  rig._squat = c.perch ? damp(rig._squat ?? 0, 1, dt, 7) : 0;
  if (c.perch) c.crouch = Math.max(c.crouch, c.perch.open * rig._squat);
  c.hang = s.swinging && rig._hang > 0 ? HANGS[p.charId] ?? HANGS.incendio : null;
  c.hangW = smooth(0.35, 1, rig._hang);
  c.hangAnchor = c.hang ? s.anchor : null;
  if (c.hang) { c.mode = 'hang'; c.lineRadius = webRadius(p.charId); }
  c.settle = !p.moving && !free && p.land < 0.2;
  const cos = Math.cos(rig._phase);
  for (let i = 0; i < 2; i++) {
    const k = i === 0 ? cos : -cos; // 1 = mid-stance
    // the trailing foot stays down on its ball a little longer, to push off
    const behind = smooth(0, 0.4, i === 0 ? Math.sin(rig._phase) : -Math.sin(rig._phase)), push = 0.24 * behind;
    c.toeOff[i] = runningFeet ? behind * smooth(-0.1, 0.25, k) : 0;
    const gait = runningFeet ? smooth(0.05 + 0.3 * p.amp - push, 0.3 + 0.3 * p.amp - push, k) : 0;
    // braking: the front heel stays down, the other leg has no part in it
    const brake = onGround && p.moving && !free ? rig._mo.brake : 0, dug = i === rig._mo.lead ? 1 : 0;
    c.feet[i] = c.seated ? 1 : Math.max(rig._stand, gait + (dug - gait) * brake);
    c.clear[i] = runningFeet ? 0.09 * smooth(0, 0.6, -k) * (1 - brake) : 0;
    c.flat[i] = c.seated ? 1 : Math.max(rig._stand, smooth(0.45, 0.95, k));
  }

  // hands
  c.pull = 0;
  for (const h of c.hands) { h.kind = null; h.w = 0; h.lift = 0; h.aim = false; h.at = null; }
  hl.aim = p.aimL; hr.aim = p.aimR;
  let shape = 'relax';
  if (p.atkSpec) shape = p.atkSpec.char === 'gwen' ? 'loose' : 'fist';
  else if (tumbling) shape = 'loose';
  else if ((onGround || wallRun) && p.moving) shape = 'loose';
  else if (!onGround && !s.climbing && !s.swinging) {
    if ((rig._spread ?? 0) > 0.35 || rig._held > 0.35) shape = 'splay';
    else if ((rig._dive ?? 0) > 0.35) shape = 'blade';
    else if ((s.vy ?? 0) < -22) shape = 'splay';
  }
  hl.shape = hr.shape = shape;
  if (!onGround && !s.climbing && !s.swinging && !p.atkSpec && !tumbling && (rig._dive ?? 0) > 0.35 && p.charId === 'noir') {
    hl.shape = 'loose'; // right hand steadying the fedora brim
    hr.shape = 'fist';
  }
  if (s.climbing) {
    const [armL, armR, legL, legR] = rig.gait.limbs;
    c.footLift[0] = legL.lift; c.footLift[1] = legR.lift;
    hl.lift = armL.lift; hr.lift = armR.lift;
    // The hand goes loose as it leaves the wall and opens just before it lands. Only a hero at rest fans the fingers
    // out: held open through every stride they read as waving.
    const planted = (rig._crawl ?? 0) > 0.4 ? 'crawl' : 'splay';
    hl.kind = 'wall'; hr.kind = 'wall';
    hl.shape = armL.swing >= 0 && armL.swing < 0.7 ? 'peel' : planted;
    hr.shape = armR.swing >= 0 && armR.swing < 0.7 ? 'peel' : planted;
    hl.w = c.w * armL.grip; hr.w = c.w * armR.grip;
    if (rig._perch > 0.005) {
      const free = rig._climbIdle.open > 0 ? hr : hl;
      free.w *= 1 - smooth(0, 0.7, rig._perch);
      free.lift = Math.max(free.lift, smooth(0, 0.3, rig._perch));
      if (rig._perch > 0.3) free.shape = 'relax';
    }
  } else if (pressing) {
    const w = 1 - smooth(0.45, 0.78, s.moveU ?? 0);
    const hasGait = rig.gait.active;
    hl.kind = 'ledge'; hr.kind = 'ledge';
    hl.shape = hr.shape = 'splay';
    hl.w = w * (hasGait ? rig.gait.limbs[0].grip : 1);
    hr.w = w * (hasGait ? rig.gait.limbs[1].grip : 1);
  } else if (s.overhang) {
    for (const h of c.hands) {
      h.kind = 'vault'; h.shape = s.overhang.weight > 0.3 ? 'crawl' : 'peel';
      h.at = s.overhang.grip; h.across = 0;
      h.w = s.overhang.weight; h.aim = true;
    }
  } else if (p.move === MOVE.RUN_LEFT || p.move === MOVE.RUN_RIGHT) {
    const h = p.move === MOVE.RUN_LEFT ? hr : hl;
    h.kind = 'side'; h.shape = 'splay';
    rig._side = damp(rig._side ?? 0, 1, dt, 12);
    h.w = rig._side;
  } else if (p.move === MOVE.SLIDE) hr.shape = 'splay';
  if (p.move !== MOVE.RUN_LEFT && p.move !== MOVE.RUN_RIGHT) rig._side = 0;
  // Prowler fires his grapple from the gauntlet with a clenched fist, not the web-shooter sign.
  const castShape = p.charId === 'prowler' ? 'fist' : 'thwip';
  if (p.aimL || p.aimR) {
    // thwip while the web projectile is in flight, then close into grip at anchor latch
    const latched = s.swingLatched ?? s.zipLatched;
    const cast = p.atkSpec
      ? (s.attack.u ?? 0) < (p.atkSpec.pullPeak ?? 0.42)
      : p.jumpSpec
        ? (s.jump?.u ?? 0) < 0.12
        : !s.sling && (latched === false || (latched === undefined && (s.swingAge ?? 1) < 0.16));
    const grip = s.point && !p.atkSpec ? 'point' : cast ? castShape : 'grip';
    if (p.aimL) hl.shape = grip;
    if (p.aimR) hr.shape = grip;
  }
  if (s.zipping && !p.atkSpec && !s.point) {
    const cast = s.zipLatched === false || (s.zipLatched === undefined && (s.swingAge ?? 1) < 0.14);
    const released = s.zipReleased ?? (!cast && (s.zipLatchAge ?? Math.max(0, (s.swingAge ?? 0) - 0.10)) >= 0.46);
    hl.shape = hr.shape = cast ? castShape : released ? (p.charId === 'noir' ? 'loose' : 'blade') : 'grip';
  }
  if ((s.swingHop ?? 0) > 0.01 && !s.swinging && !p.atkSpec && !p.jumpSpec && !s.point) {
    const hopHand = s.swingHand === 0 ? 0 : 1;
    if (hopHand === 1) hr.shape = castShape;
    else hl.shape = castShape;
  }
  // the hand holding the web line reaches along it (bodyContacts.js)
  c.webHand = (s.swinging || s.tetherRun) && !s.zipping && s.anchor && !c.hang && !p.atkSpec ? (s.swingHand === 0 ? 0 : 1) : -1;
  c.webAnchor = c.webHand >= 0 ? s.anchor : null;
  if (c.sit) {
    c.hands.forEach((h, i) => {
      const { from, to, k } = c.sit.hands[i];
      h.kind = 'sit'; h.w = c.sit.w;
      h.shape = (k > 0.5 ? to : from).shape;
    });
  } else if (c.perch) {
    c.hands.forEach((h, i) => {
      const rest = c.perch.hands[i];
      if (!rest) { h.shape = 'loose'; return; }
      h.kind = rest.lip !== undefined ? 'lip' : rest.touch ? 'touch' : 'knee';
      h.at = rest.lip ?? rest.touch ?? rest.knee;
      h.shape = rest.lip !== undefined ? 'lip' : rest.knee !== undefined && c.perch.limp ? 'limp' : 'relax';
      h.w = smooth(0.2, 0.9, rig._squat) * (h.kind === 'knee' ? 1 - smooth(0, 0.6, c.flung) : 1);
    });
  } else if (c.hang) {
    c.hands.forEach((h, i) => {
      const free = c.hang.arm && i !== (s.swingHand === 0 ? 0 : 1);
      h.shape = free ? 'relax' : 'bar'; h.radius = c.lineRadius; h.across = PULL_ACROSS;
      if (free) return;
      h.kind = 'line'; h.at = c.hang.grip[i]; h.w = c.hangW; h.aim = true;
    });
  }
  if (s.street && s.street.weight > 0 && !p.atkSpec) {
    const skid = p.move === MOVE.SKID;
    const bar = p.move === MOVE.BAR || skid;
    const vault = p.move === MOVE.VAULT;
    if (skid) c.pull = rig._bar.pull;
    for (let i = 0; i < 2; i++) {
      if (!bar && !(vault && s.street.hands === 2) && i !== (p.move === MOVE.POLE_R ? 1 : 0)) continue;
      const h = c.hands[i];
      h.kind = bar ? 'bar' : vault ? 'vault' : 'post';
      h.at = (vault && s.street.grips?.[i]) || s.street.grip;
      h.along = skid ? s.street.along : null;
      h.turns = skid; // this bar turns with the hero; a traffic bar lies along x
      h.shape = vault ? 'splay' : bar ? 'bar' : 'grip';
      h.radius = skid ? GRIP_RADIUS : MAST_ARM_RADIUS; h.across = 0;
      h.w = s.street.weight;
      h.aim = true;
      if (skid) { // a hand may be off the bar for a moment (barHang.js)
        const { hold, off } = rig._bar.arms[i];
        h.w *= hold;
        if (hold < 0.6) h.shape = off > 0.5 ? 'relax' : 'reach';
        if (h.w < 0.001) { h.kind = null; h.aim = false; }
      }
    }
  }
  // three-point landing & stationary super-jump charge crouch: the model's right palm meets the ground
  if (onGround && !c.perch && !p.atkSpec && !s.point && THREE_POINT.has(p.charId)) {
    const landW = smooth(0.35, 0.75, p.land);
    const chargeW = !p.moving && p.move === MOVE.CHARGE ? smooth(0.45, 0.9, p.chargeU ?? 0) : 0;
    const w = Math.max(landW, chargeW);
    if (w > 0) { hl.kind = 'ground'; hl.w = w; hl.shape = 'splay'; }
  }
}
const THREE_POINT = new Set(['peter', 'noir']);
