import * as THREE from 'three';
import { getAttack, sampleAttackPose } from './attackData.js';
import { getJumpTrick, sampleJumpPose } from './jumpData.js';
import { createWallGait } from './wallGait.js';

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
//   hands: shape (handPoses.js); kind: 'wall' | 'side' | 'ground' | null surface under the palm
function restContact() {
  const hand = () => ({ shape: 'relax', kind: null, w: 0, lift: 0, aim: false });
  return { mode: 'ground', stance: null, stand: 0, settle: false, crouch: 0, w: 0, feet: [1, 1], flat: [1, 1], toeOff: [0, 0], footLift: [0, 0], clear: [0, 0], hands: [hand(), hand()] };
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
export const MOVE = { NONE: 0, RUN_LEFT: 1, RUN_RIGHT: 2, MANTLE: 3, ROLL: 4, SLIDE: 5, ABSORB: 6, RECOVER: 7, RUN_UP: 8 };
export const ROLL_TIME = 0.55;

// Second-order spring per joint (state lives on the rig). Low stiffness + under-damping
// gives follow-through and overshoot (limbs trail, then settle); high stiffness tracks
// cycle-driven poses tightly. `wrap` keeps angle springs on the short way round.
function spring(rig, key, target, dt, w, z, wrap = false) {
  let st = rig._sp[key];
  if (!st) st = rig._sp[key] = [target, 0];
  if (wrap) {
    while (st[0] - target > Math.PI) st[0] -= TAU;
    while (st[0] - target < -Math.PI) st[0] += TAU;
  }
  const n = dt > 1 / 60 ? Math.min(4, Math.ceil(dt * 60)) : 1;
  const h = dt / n;
  let x = st[0], v = st[1];
  for (let i = 0; i < n; i++) {
    v += (w * w * (target - x) - 2 * z * w * v) * h;
    x += v * h;
  }
  st[0] = x; st[1] = v;
  return x;
}

// Swing poses, blended by where the hero is in the arc.
// [leadLeg, trailLeg, leadKnee, trailKnee, freeArm, freeArmOut, freeFore, lean, leadFoot, trailFoot, legSpread]
// Note: freeArmOut is ALWAYS positive = outward away from torso (negative = across chest).
const SWING_POSES = {
  incendio: {
    dangle: [0.10, -0.15, 0.28, 0.45, 0.10, 0.18, -0.32, 0.06, 0.35, 0.30, 0.06],
    down:   [0.35, 0.58, 0.38, 0.92, 0.55, 0.38, -0.24, 0.20, 0.55, 0.60, 0.03],  // legs trail, chest leads
    bottom: [-0.60, -0.18, 0.38, 0.78, -0.24, 0.28, -0.42, -0.04, 0.20, 0.15, 0.10], // snappy knee whip
    up:     [-1.38, -0.88, 1.92, 1.52, -1.72, 0.32, -0.52, 0.30, -0.15, -0.05, 0.22], // heroic tuck & reach
    w: 8.8, z: 0.52,
  },
  miles: {
    dangle: [-0.45, 0.15, 0.95, 0.22, 0.25, 0.25, -0.35, 0.08, 0.25, 0.35, 0.10],
    down:   [0.12, 0.72, 0.85, 0.42, 0.82, 0.42, -0.20, 0.22, 0.45, 0.55, 0.08],  // loose trailing free arm
    bottom: [-0.85, 0.18, 1.15, 0.35, 0.10, 0.65, -0.45, 0.02, 0.20, 0.30, 0.14], // asymmetric parkour whip
    up:     [-1.45, -0.42, 2.05, 0.85, -1.85, 0.75, -0.58, 0.32, -0.10, 0.25, 0.24], // high knee tuck, wide whip
    w: 8.5, z: 0.48,
  },
  gwen: {
    dangle: [-0.25, 0.35, 0.55, 0.18, -0.35, 0.72, -0.32, -0.04, 0.78, 0.82, 0.08],
    down:   [-0.35, 0.85, 0.65, 0.14, -0.45, 1.10, -0.38, -0.10, 0.82, 0.88, 0.06], // arabesque & port de bras
    bottom: [-0.70, 0.65, 0.82, 0.16, -0.75, 1.22, -0.42, -0.12, 0.80, 0.86, 0.10], // arched chest aerial ribbon
    up:     [-1.28, -0.35, 1.75, 0.55, -1.60, 0.96, -0.48, 0.14, 0.75, 0.78, 0.16], // sleek passé tuck
    w: 9.8, z: 0.56,
  },
  noir: {
    dangle: [-0.15, 0.08, 0.65, 0.55, 0.08, 0.16, -0.95, 0.25, 0.15, 0.15, 0.14],
    down:   [0.18, 0.42, 0.95, 1.15, 0.25, 0.18, -1.15, 0.34, 0.20, 0.22, 0.14],  // tight arm near brim, hunch
    bottom: [-0.55, -0.15, 1.05, 1.10, -0.15, 0.22, -0.90, 0.28, 0.05, 0.08, 0.18], // braced low pendulum
    up:     [-1.25, -0.92, 1.85, 1.65, -1.35, 0.24, -0.82, 0.42, -0.15, -0.12, 0.26], // compact heavy tuck
    w: 7.5, z: 0.66,
  },
  peter: {
    dangle: [-0.28, 0.12, 0.72, 0.38, 0.15, 0.34, -0.42, 0.06, 0.35, 0.40, 0.12],
    down:   [0.24, 0.66, 0.52, 0.98, 0.62, 0.55, -0.30, 0.16, 0.55, 0.62, 0.08],  // classic comic-book dive
    bottom: [-0.82, -0.08, 0.95, 0.62, -0.35, 0.78, -0.38, -0.08, 0.28, 0.22, 0.16], // open-chest iconic whip
    up:     [-1.52, -0.78, 2.15, 1.48, -1.78, 0.62, -0.45, 0.26, -0.12, 0.08, 0.26], // classic Spider-Man tuck & reach
    w: 9.2, z: 0.50,
  },
};
const _pose = new Array(11).fill(0);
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

/**
 * Procedural pose for the box rig (and, through characterRig.js, the skinned heroes).
 * s: { swinging, zipping, flip, tilt, hSpeed, vy, grounded, climbing, climbVel,
 *      climbSide (m/s along the wall toward the figure's +x), wallYaw (heading into the wall),
 *      grid (colliders to find holds in), sprint,
 *      vx, vz (world velocity), look (world Vector3 worth looking at, or null), lookHard (never look away),
 *      time, tension, anchor (world Vector3 of the rope pivot while swinging),
 *      swingHand (0=armL/right, 1=armR/left), twoHanded, swingAge, catchImpact,
 *      pumping, steer (-1..1), skim (0..1), swingVariant (0|1|2), charId,
 *      jump: { id, u, seq } | null,
 *      move (MOVE id), moveU (0..1),
 *      attack: { id, u, seq, target (optional world Vector3 for web-pull aiming) } | null }
 */
export function animate(rig, dt, s) {
  const { armL, armR, legL, legR, torso, hips, head } = rig;
  const g = rig.group;
  rig._sp ??= {};
  const vy = s.vy ?? 0;
  const moving = s.hSpeed > 0.5;
  const amp = Math.min(s.hSpeed / 12, 1);
  const sprint = s.sprint && moving ? 1 : 0;
  rig._phase = (rig._phase ?? 0) + dt * // legs sweep back as fast as the ground passes under them, so planted feet do not skate
    Math.max(4, Math.min(s.hSpeed, 18) / (0.9 * strideAngle(amp, sprint)));

  const move = s.attack ? MOVE.NONE : (s.move ?? MOVE.NONE);
  const mu = clamp(s.moveU ?? 0, 0, 1);
  const wallRun = move === MOVE.RUN_LEFT || move === MOVE.RUN_RIGHT || move === MOVE.RUN_UP;
  const flip = move === MOVE.ROLL ? mu * TAU + 0.001 : (s.flip || 0);

  // landing absorb: knees and hips soak up a hard touchdown
  const airborneBefore = rig._wasGrounded === false;
  if (s.grounded && airborneBefore && !s.climbing && !s.swinging) {
    const hit = clamp((-(rig._prevVy ?? 0) - 6) / 22, 0, 1);
    if (hit > (rig._land ?? 0)) rig._land = hit;
  }
  rig._wasGrounded = s.grounded;
  rig._prevVy = vy;
  rig._land = (rig._land ?? 0) * Math.exp(-dt * 5);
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
  const afoot = s.grounded && !s.climbing && !s.swinging && !s.attack && (move === MOVE.NONE || move === MOVE.RECOVER);
  if (dt > 0) {
    const ax = clamp((vx - mo.vx) / dt, -70, 70), az = clamp((vz - mo.vz) / dt, -70, 70);
    const along = Math.hypot(vx, vz) > 0.5 ? (vx * ax + vz * az) / Math.hypot(vx, vz) : ax * Math.sin(heading) + az * Math.cos(heading);
    mo.fwd = damp(mo.fwd, afoot ? along : 0, dt, 12);
    let turn = heading - mo.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
    mo.rate = damp(mo.rate, clamp(turn, -14, 14), dt, 14);
    const braking = afoot && mo.fwd < -14 && s.hSpeed > 1;
    if (braking && mo.brake < 0.1) mo.lead = Math.sin(rig._phase) > 0 ? 1 : 0; // whichever leg is in front takes it
    mo.brake = damp(mo.brake, braking ? 1 : 0, dt, braking ? 26 : 6);
    mo.pivot = damp(mo.pivot, afoot ? clamp(mo.rate / 8, -1, 1) : 0, dt, 12);
    mo.vx = vx; mo.vz = vz; mo.yaw = heading;
  }

  let lLeg = 0, rLeg = 0, lKnee = 0, rKnee = 0, lArm = 0, rArm = 0, lFore = 0, rFore = 0;
  let lArmZ = 0, rArmZ = 0;
  let lLegZ = 0, rLegZ = 0;
  let lean = 0, bob = 0, twist = 0, torsoZ = 0;
  let hipsY = 0, bodyPitch = 0, bodyRoll = 0, jumpFlip = 0;
  // finer joints: limb twist about the bone, ankles, wrists, pelvis roll and shift, gaze
  let lArmY = 0, rArmY = 0, lLegY = 0, rLegY = 0;
  let lFoot = 0, rFoot = 0, lHand = 0, rHand = 0;
  let hipsZ = 0, hipsPX = 0, hipsPZ = 0, headX = 0, headY = 0;
  let headTrack = 1; // how much the head counters the trunk (0 while tucking)
  let w = 16, z = 0.85; // limb spring for this mode
  let aimR = false, aimL = false;
  let aimTarget = null;
  const charId = s.charId || 'incendio';

  const atkSpec = s.attack ? getAttack(s.attack.id) : null;
  const atkKey = atkSpec ? `${s.attack.id}:${s.attack.seq ?? 0}` : null;
  if (atkKey !== rig._lastAtkKey) {
    // Wrap hip spin angle cleanly on attack start/end so spins never unwind backwards
    if (rig._sp.hipsY) rig._sp.hipsY[0] = wrapAngle(rig._sp.hipsY[0]);
    rig._lastAtkKey = atkKey;
  }

  const jumpSpec = (!atkSpec && !s.swinging && !s.climbing && !wallRun && move !== MOVE.MANTLE && move !== MOVE.ROLL && s.jump) ? getJumpTrick(s.jump.id) : null;
  const jumpKey = jumpSpec ? `${s.jump.id}:${s.jump.seq ?? 0}` : null;
  if (jumpKey !== rig._lastJumpKey) {
    // Wrap spin & roll springs cleanly on trick start/end so 360/720 spins never unwind backwards
    if (rig._sp.hipsY) rig._sp.hipsY[0] = wrapAngle(rig._sp.hipsY[0]);
    if (rig._sp.roll) rig._sp.roll[0] = wrapAngle(rig._sp.roll[0]);
    rig._lastJumpKey = jumpKey;
  }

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
    if (atkSpec.char === 'gwen') { lFoot = 0.55; rFoot = 0.55; }
    lean = _atkPose.lean; twist = _atkPose.twist; torsoZ = _atkPose.torsoZ;
    bob = _atkPose.bob;
    hipsY = _atkPose.hipsY;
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
  } else if (s.swinging) {
    const swingHand = s.swingHand === 0 ? 0 : 1; // 1 = armR (model left), 0 = armL (model right)
    const twoHanded = !!s.twoHanded;
    const tension = s.tension ?? 1;
    const st = clamp(s.steer ?? 0, -1, 1);
    const sk = clamp(s.skim ?? 0, 0, 1);
    const age = s.swingAge ?? 1;
    const variant = s.swingVariant ?? 0;
    aimTarget = s.anchor;

    let webFore = -0.05 - 0.4 * (1 - tension); // the rope arm locks out as the line goes taut
    let webHand = 0;

    if (s.zipping) {
      // Streamlined superhero torpedo pose: both hands aimed at the anchor
      aimL = !!s.anchor;
      aimR = !!s.anchor;
      lArm = -2.7; rArm = -2.7; lArmZ = -0.12; rArmZ = 0.12;
      lFore = -0.12; rFore = -0.12;
      lHand = 0.1; rHand = 0.1;

      let leadLeg = 0.3, trailLeg = 0.55, leadKnee = 0.22, trailKnee = 0.55;
      let leadFoot = 0.7, trailFoot = 0.72;
      lean = 0.1;
      if (charId === 'gwen') {
        leadLeg = 0.28; trailLeg = 0.62; leadKnee = 0.12; trailKnee = 0.28;
        leadFoot = 0.88; trailFoot = 0.9; lean = -0.06;
      } else if (charId === 'noir') {
        leadLeg = -0.15; trailLeg = 0.25; leadKnee = 0.75; trailKnee = 0.95;
        leadFoot = 0.35; trailFoot = 0.4; lean = 0.26;
      } else if (charId === 'miles') {
        leadLeg = 0.15; trailLeg = 0.58; leadKnee = 0.55; trailKnee = 0.32;
        lean = 0.14;
      } else if (charId === 'peter') {
        leadLeg = -0.05; trailLeg = 0.52; leadKnee = 0.65; trailKnee = 0.25;
        lean = 0.06;
      }
      if (swingHand === 1) {
        lLeg = leadLeg; rLeg = trailLeg; lKnee = leadKnee; rKnee = trailKnee; lFoot = leadFoot; rFoot = trailFoot;
      } else {
        rLeg = leadLeg; lLeg = trailLeg; rKnee = leadKnee; lKnee = trailKnee; rFoot = leadFoot; lFoot = trailFoot;
      }
      lLegZ = -0.05; rLegZ = 0.05;
      torsoZ += st * 0.14;
      twist -= st * 0.14;
      w = 12; z = 0.7;
    } else {
      const profile = SWING_POSES[charId] || SWING_POSES.incendio;
      const speed = Math.hypot(s.hSpeed, vy);
      const sp = clamp((speed - 3) / 22, 0, 1);
      rig._arc = damp(rig._arc ?? 0, speed > 1 ? clamp(vy / speed, -1, 1) : 0, dt, 6);
      const a = rig._arc;
      const wd = Math.max(0, -a), wu = Math.max(0, a), wb = 1 - wd - wu;
      const pDangle = profile.dangle, pDown = profile.down, pBot = profile.bottom, pUp = profile.up;
      for (let i = 0; i < _pose.length; i++) {
        const arcPose = pDown[i] * wd + pBot[i] * wb + pUp[i] * wu;
        _pose[i] = pDangle[i] + (arcPose - pDangle[i]) * sp;
      }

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

      // 1. Thwip & Catch Recoil
      if (age < 0.12) {
        const shoot = 1 - smooth(0, 0.12, age);
        webHand = -0.5 * shoot;
        webFore -= 0.45 * shoot;
      }
      if (age < 0.28) {
        const catchPulse = Math.sin(clamp(age / 0.26, 0, 1) * Math.PI) * (0.35 + (s.catchImpact ?? 0) * 0.65);
        leadLeg += 0.32 * catchPulse;
        trailLeg += 0.26 * catchPulse;
        bob += 0.08 * catchPulse;
        lean -= 0.16 * catchPulse;
        headX -= 0.18 * catchPulse;
      }

      // 2. Active W-Pump Kick
      rig._pump = damp(rig._pump ?? 0, s.pumping ? 1 : 0, dt, 10);
      const pumpDrive = rig._pump * (0.45 + 0.55 * (1 - Math.abs(a)));
      if (pumpDrive > 0.005) {
        leadLeg -= 0.42 * pumpDrive;
        leadKnee += 0.55 * pumpDrive;
        trailKnee += 0.35 * pumpDrive;
        lean += 0.14 * pumpDrive;
        if (!twoHanded) {
          freeArm -= 0.55 * pumpDrive;
          freeFore -= 0.35 * pumpDrive;
        }
      }

      // 3. Low-Altitude Street Skim
      if (sk > 0.02 && !twoHanded) {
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

      // Two-handed athletic tuck
      if (twoHanded) {
        leadLeg -= 0.18 * sp;
        trailLeg -= 0.12 * sp;
        leadKnee += 0.22 * sp;
        trailKnee += 0.18 * sp;
      }

      // Mirror limbs cleanly between swingHand = 1 (armR) and swingHand = 0 (armL)
      let baseTwist = (charId === 'gwen' ? 0.22 : charId === 'miles' ? 0.20 : charId === 'noir' ? 0.12 : 0.16) * sp;
      if (twoHanded) baseTwist *= 0.35;

      lArm = -2.6; rArm = -2.6; lArmZ = -0.1; rArmZ = 0.1; // safe fallback if anchor missing
      if (swingHand === 1) {
        aimR = !!s.anchor;
        rFore = webFore; rHand = webHand;
        if (twoHanded) {
          aimL = !!s.anchor;
          lFore = -0.35; lHand = 0;
        } else {
          lArm = freeArm; lArmZ = -freeArmOut; lFore = freeFore; lHand = freeHand;
        }
        lLeg = leadLeg; rLeg = trailLeg; lKnee = leadKnee; rKnee = trailKnee; lFoot = leadFoot; rFoot = trailFoot;
        lLegZ = -legSpread; rLegZ = legSpread + 0.04;
        twist = baseTwist;
      } else {
        aimL = !!s.anchor;
        lFore = webFore; lHand = webHand;
        if (twoHanded) {
          aimR = !!s.anchor;
          rFore = -0.35; rHand = 0;
        } else {
          rArm = freeArm; rArmZ = freeArmOut; rFore = freeFore; rHand = freeHand;
        }
        rLeg = leadLeg; lLeg = trailLeg; rKnee = leadKnee; lKnee = trailKnee; rFoot = leadFoot; lFoot = trailFoot;
        rLegZ = legSpread; lLegZ = -legSpread - 0.04;
        twist = -baseTwist;
      }

      // 4. Carving Bank & Counter-Twist
      torsoZ += st * 0.16;
      twist -= st * 0.18;

      hipsY = (rLeg - lLeg) * 0.12; // pelvis follows the leading leg
      w = profile.w;
      z = profile.z;
    }
  } else if (s.climbing) {
    // sprawled wall crawl: elbows and knees splayed wide and flat to the wall, hips low.
    // Diagonal pairs move together: box armL + legR (A), then armR + legL (B).
    // wallGait.js says where each limb holds the wall; the trunk works around those holds.
    const side = s.climbSide ?? 0, climbSpeed = Math.hypot(side, s.climbVel);
    rig._crawl = damp(rig._crawl ?? 0, climbSpeed > 0.15 ? 1 : 0, dt, 8);
    const m = rig._crawl;
    if (g.parent) rig.gait.update(dt, g.parent.position, s.wallYaw ?? g.rotation.y, g.rotation.z, side, s.climbVel, move === MOVE.ABSORB, s.grid);
    const [hA, hB, fB, fA] = rig.gait.limbs;
    const rA = clamp((hA.reach - hB.reach) / 2, -1, 1), rB = -rA; // +1 = limb at the top of its reach
    const lA = hA.lift, lB = hB.lift; // limb peeled off the wall mid-reach
    const toSide = side / Math.max(climbSpeed, 1) * m, down = pos(-s.climbVel) / Math.max(climbSpeed, 1) * m;
    const still = (1 - m) * Math.sin(s.time * 1.6); // breathing while clinging
    // arms: twisted so the elbows bend in the wall plane, upper arms out past horizontal
    lArm = -0.45 + 0.35 * lA; rArm = -0.45 + 0.35 * lB;
    lArmZ = -(1.8 + 0.45 * rA + 0.04 * still); rArmZ = 1.8 + 0.45 * rB + 0.04 * still;
    lArmY = -1.35; rArmY = 1.35;
    lFore = -(1.4 - 0.65 * rA); rFore = -(1.4 - 0.65 * rB);
    lHand = -0.35; rHand = -0.35; // palms flat
    // legs: frog splay, knees out, feet flexed so the toes grip
    lLeg = -0.6 - 0.5 * rB + 0.25 * fB.lift; rLeg = -0.6 - 0.5 * rA + 0.25 * fA.lift;
    lLegZ = -(0.95 + 0.25 * rB); rLegZ = 0.95 + 0.25 * rA;
    lLegY = -1.15; rLegY = 1.15;
    lKnee = 1.75 + 0.4 * rB; rKnee = 1.75 + 0.4 * rA;
    lFoot = -0.35 + 0.3 * fB.lift; rFoot = -0.35 + 0.3 * fA.lift;
    // a leg with no wall behind it (below a ledge or sign) hangs instead
    const fL = 1 - fB.grip, fR = 1 - fA.grip;
    lLeg += (-0.35 - lLeg) * fL; rLeg += (-0.2 - rLeg) * fR;
    lLegZ += (-0.12 - lLegZ) * fL; rLegZ += (0.12 - rLegZ) * fR;
    lLegY *= 1 - fL; rLegY *= 1 - fR;
    lKnee += (0.6 - lKnee) * fL; rKnee += (0.45 - rKnee) * fR;
    lFoot += (0.4 - lFoot) * fL; rFoot += (0.4 - rFoot) * fR;
    // trunk: hips sink and hug the wall, weight rocks onto the planted diagonal
    // and the body surges up with each pull
    bob = -0.13 + 0.035 * Math.sin(rig.gait.phase * TAU * 2 - 0.6) * m + 0.006 * still;
    hipsPZ = 0.16;
    hipsPX = -0.07 * rA;
    hipsZ = 0.08 * rA;
    torsoZ = -0.13 * rA; // reaching shoulder rises
    twist = 0.08 * rA;
    hipsY = -0.06 * rA;
    lean = 0.12;
    // look where the climb is going: up the wall, along it, or down past the shoulder
    headX = -0.45 + 0.6 * down + 0.2 * Math.abs(toSide);
    headY = 0.12 * rA + 0.7 * toSide + 0.55 * down;
    bodyRoll = -0.42 * toSide; // head and shoulders lead a sideways crawl
    if (move === MOVE.ABSORB) { // limbs compress against the wall, then push back out
      const c = 1 - mu * mu;
      bob -= 0.14 * c; hipsPZ += 0.1 * c; lean += 0.2 * c;
      lKnee += 0.45 * c; rKnee += 0.45 * c;
      lFore -= 0.5 * c; rFore -= 0.5 * c;
    }
    w = 18; z = 0.78;
  } else if (jumpSpec) {
    const u = clamp(s.jump.u ?? 0, 0, 1);
    sampleJumpPose(jumpSpec, u, _jumpPose);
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
    headTrack = Math.abs(jumpFlip) > 0.35 ? 0.25 : 0.85;
    w = jumpSpec.w ?? 26;
    z = jumpSpec.z ?? 0.76;
  } else if (move === MOVE.SLIDE) {
    // too fast to run: drop onto one hip, lead leg out, back hand skimming the ground
    lLeg = -1.05; lKnee = 0.15; lFoot = -0.3; lLegZ = -0.08;
    rLeg = -1.2; rKnee = 2.35; rFoot = 0.2; rLegZ = 0.35;
    lArm = -0.7; lArmZ = -0.6; lFore = -0.7;
    rArm = 0.85; rArmZ = 0.5; rFore = -0.15; rHand = -0.5;
    bob = -0.62;
    lean = 0.1; twist = -0.25;
    w = 16; z = 0.8;
  } else if (!s.grounded && !wallRun) {
    // Character-flavored airborne glide / fall pose once the launch trick finishes
    const fall = clamp(-vy / 22, 0, 1);
    const fl = Math.sin(s.time * 9) * 0.1 * fall;
    if (charId === 'gwen') {
      // Ballerina aerial poise: graceful arms curved wide, pointed toes, airy leg line
      lArm = -1.65 - 0.35 * fall + fl * 0.6; rArm = -1.45 - 0.35 * fall - fl * 0.6;
      lArmZ = -0.85 - 0.35 * fall; rArmZ = 0.85 + 0.35 * fall;
      lFore = -0.25 - 0.15 * fall; rFore = -0.25 - 0.15 * fall;
      lLeg = -0.55 + 0.2 * fall; rLeg = 0.65 - 0.3 * fall;
      lKnee = 0.55 - 0.2 * fall; rKnee = 0.18 + 0.22 * fall;
      lLegZ = -0.12 * fall; rLegZ = 0.18 * fall;
      lFoot = 0.78 - 0.25 * fall; rFoot = 0.82 - 0.25 * fall;
      lHand = rHand = 0.22;
      lean = -0.06 + 0.1 * fall;
      hipsY = (rLeg - lLeg) * 0.08;
      w = 11; z = 0.68;
    } else if (charId === 'noir') {
      // Brooding rooftop stalker: compact knees, hunched shoulders, dramatic gaze down
      lArm = -1.05 - 0.35 * fall + fl * 0.5; rArm = -0.55 - 0.45 * fall - fl * 0.5;
      lArmZ = -0.45 - 0.4 * fall; rArmZ = 0.55 + 0.4 * fall;
      lFore = -0.95 - 0.2 * fall; rFore = -0.85 - 0.25 * fall;
      lLeg = -0.95 + 0.3 * fall; rLeg = -0.15 + 0.2 * fall;
      lKnee = 1.35 - 0.35 * fall; rKnee = 0.65 + 0.25 * fall;
      lLegZ = -0.24 * fall; rLegZ = 0.26 * fall;
      lFoot = 0.1 - 0.35 * fall; rFoot = 0.15 - 0.35 * fall;
      lean = 0.28 - 0.08 * fall;
      headX = 0.12 * (1 - fall * 0.5);
      hipsY = (rLeg - lLeg) * 0.06;
      w = 11; z = 0.72;
    } else if (charId === 'miles') {
      // Loose Brooklyn parkour hang: asymmetric tucked knee, relaxed trailing arm
      lArm = -1.75 - 0.45 * fall + fl; rArm = -0.85 - 0.75 * fall - fl;
      lArmZ = -0.35 - 0.65 * fall; rArmZ = 0.55 + 0.65 * fall;
      lFore = -0.45 - 0.25 * fall; rFore = -0.65 - 0.2 * fall;
      lLeg = -0.95 + 0.4 * fall - fl; rLeg = 0.38 - 0.18 * fall + fl;
      lKnee = 1.35 - 0.45 * fall; rKnee = 0.35 + 0.35 * fall;
      lLegZ = -0.2 * fall; rLegZ = 0.24 * fall;
      lFoot = 0.35 - 0.45 * fall; rFoot = 0.3 - 0.4 * fall;
      lean = 0.15 - 0.06 * fall;
      hipsY = (rLeg - lLeg) * 0.1;
      w = 11; z = 0.62;
    } else if (charId === 'peter') {
      // Classic comic-book Spider-Man mid-air crouch: high tucked knee, poised thwipping wrist
      lArm = -1.6 - 0.4 * fall + fl * 0.7; rArm = -0.55 - 0.65 * fall - fl * 0.7;
      lArmZ = -0.45 - 0.55 * fall; rArmZ = 0.72 + 0.45 * fall;
      lFore = -0.35 - 0.2 * fall; rFore = -0.85 - 0.15 * fall;
      lLeg = -1.25 + 0.45 * fall - fl * 0.6; rLeg = 0.42 - 0.2 * fall + fl * 0.6;
      lKnee = 1.75 - 0.55 * fall; rKnee = 0.42 + 0.35 * fall;
      lLegZ = -0.22 - 0.08 * fall; rLegZ = 0.2 + 0.1 * fall;
      lFoot = 0.45 - 0.5 * fall; rFoot = 0.45 - 0.45 * fall;
      lHand = 0.15 - 0.3 * fall; rHand = 0.25;
      lean = 0.24 - 0.08 * fall;
      hipsY = (rLeg - lLeg) * 0.1;
      w = 11.5; z = 0.66;
    } else {
      // rising: gathered; falling: limbs open for balance, legs reach for the ground
      lArm = -1.9 + (-0.4) * fall + fl; rArm = -1.3 + (-0.8) * fall - fl;
      lArmZ = 0.4 - 0.95 * fall; rArmZ = -0.4 + 0.95 * fall;
      lFore = -0.4 * fall; rFore = -0.4 * fall;
      lLeg = -0.7 + 0.35 * fall - fl; rLeg = 0.35 - 0.2 * fall + fl;
      lKnee = 1.0 - 0.3 * fall; rKnee = 0.2 + 0.4 * fall;
      lean = 0.1 - 0.05 * fall;
      lLegZ = -0.18 * fall; rLegZ = 0.28 * fall; // legs open for balance
      lFoot = 0.45 - 0.5 * fall; rFoot = 0.35 - 0.45 * fall; // toes point on the rise, flex to land
      lHand = 0.2 - 0.35 * fall; rHand = lHand;
      hipsY = (rLeg - lLeg) * 0.08;
      w = 10; z = 0.6;
    }
  } else if (moving) {
    // gait cycle: box legL is planted mid-stance at phase 0, legR at PI
    const ph = rig._phase, pr = ph + Math.PI;
    const a = strideAngle(amp, sprint);
    const kneeFold = (p) => Math.pow(pos(-Math.cos(p + 0.25)), 1.4); // heel kicks up through the swing
    const kAmp = 0.7 + amp * 1.3;
    lLeg = Math.sin(ph) * a - 0.12 * amp; rLeg = Math.sin(pr) * a - 0.12 * amp;
    lKnee = 0.1 + 0.12 * amp + kneeFold(ph) * kAmp; rKnee = 0.1 + 0.12 * amp + kneeFold(pr) * kAmp;
    // ankle: push off the toes at the back of the stride, toes up through the swing
    lFoot = (0.2 + 0.4 * amp) * pos(Math.sin(ph - 0.3)) - 0.35 * kneeFold(ph);
    rFoot = (0.2 + 0.4 * amp) * pos(Math.sin(pr - 0.3)) - 0.35 * kneeFold(pr);
    // arms counter the legs; elbows pump tighter on the forward swing
    const aa = a * (0.75 + 0.15 * sprint);
    lArm = -Math.sin(ph) * aa + 0.05; rArm = -Math.sin(pr) * aa + 0.05;
    lFore = -(0.55 + 0.75 * amp) - 0.4 * amp * pos(Math.sin(ph));
    rFore = -(0.55 + 0.75 * amp) - 0.4 * amp * pos(Math.sin(pr));
    lArmZ = -0.04; rArmZ = -lArmZ; // elbows clear of the ribs
    lHand = rHand = 0.15;
    // trunk: pelvis turns with the leading leg, shoulders counter-rotate, hip drops
    // on the swing side, body is lowest mid-stance and highest at toe-off
    const gy = 0.4 + amp;
    hipsY = -Math.sin(ph) * 0.13 * gy;
    twist = Math.sin(ph) * 0.24 * gy;
    hipsZ = -Math.cos(ph) * 0.055 * (0.3 + amp);
    torsoZ = -hipsZ * 0.7;
    hipsPX = -Math.cos(ph) * 0.025 * (1 - 0.5 * amp);
    lean = 0.1 + amp * 0.28 + sprint * 0.08 + 0.03 * Math.cos(ph * 2) * amp;
    bob = -0.1 * amp - Math.cos(ph * 2) * 0.035 * (0.4 + amp);
    w = 30; z = 0.95; // track the gait cycle closely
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
  if (s.look && g.parent && headTrack > 0.5 && !s.climbing && !s.swinging && !wallRun && flip <= 0) {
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
  if (gaze.w > 0.01) {
    // the chest gives a little, the neck does the rest
    if (!atkSpec) twist += gaze.yaw * 0.2 * gaze.w;
    headY += (gaze.yaw - (hips.rotation.y + torso.rotation.y) * 0.4 - headY) * gaze.w;
    headX += (gaze.pitch - torso.rotation.x * 0.5 - headX) * gaze.w;
  }

  if (land > 0.01 && s.grounded && !atkSpec) {
    if (charId === 'gwen') {
      // Graceful balletic plié absorb: tall spine, knees turned out, arms sweeping gently open
      lLeg -= land * 0.48; rLeg -= land * 0.48;
      lKnee += land * 0.95; rKnee += land * 0.95;
      lLegZ -= land * 0.22; rLegZ += land * 0.22;
      lLegY -= land * 0.35; rLegY += land * 0.35;
      lArm -= land * 0.45; rArm -= land * 0.45;
      lArmZ -= land * 0.65; rArmZ += land * 0.65;
      lean += land * 0.14;
      bob -= land * 0.14;
      lFoot += land * 0.15; rFoot += land * 0.15;
    } else if (charId === 'noir') {
      // Heavy pulp superhero 3-point crouch: deep knee drop, right hand low, left arm back
      lLeg -= land * 0.72; rLeg -= land * 0.38;
      lKnee += land * 1.35; rKnee += land * 1.05;
      lArm -= land * 0.65; rArm += land * 0.65;
      lArmZ -= land * 0.25; rArmZ += land * 0.55;
      lFore -= land * 0.15; rFore -= land * 0.65;
      lean += land * 0.95;
      bob -= land * 0.5;
      lLegZ -= land * 0.18; rLegZ += land * 0.18;
      lFoot -= land * 0.3; rFoot -= land * 0.3;
    } else if (charId === 'miles') {
      // Springy street-parkour superhero absorb ready to chain-jump
      lLeg -= land * 0.65; rLeg -= land * 0.45;
      lKnee += land * 1.25; rKnee += land * 1.05;
      lArm += land * 0.45; rArm -= land * 0.55;
      lArmZ -= land * 0.45; rArmZ += land * 0.35;
      lFore -= land * 0.45; rFore -= land * 0.35;
      lean += land * 0.46;
      twist += land * 0.28;
      bob -= land * 0.16;
      lFoot -= land * 0.25; rFoot -= land * 0.25;
      lLegZ -= land * 0.15; rLegZ += land * 0.15;
    } else if (charId === 'peter') {
      // Iconic classic Spider-Man three-point crouch landing: deep knee drop, hand grounded, opposite arm swept wide
      lLeg -= land * 0.76; rLeg -= land * 0.34;
      lKnee += land * 1.42; rKnee += land * 0.96;
      lArm -= land * 0.58; rArm += land * 0.55;
      lArmZ -= land * 0.22; rArmZ += land * 0.72;
      lFore -= land * 0.18; rFore -= land * 0.42;
      lean += land * 0.95;
      twist += land * 0.24;
      bob -= land * 0.68;
      lLegZ -= land * 0.24; rLegZ += land * 0.22;
      lFoot -= land * 0.28; rFoot -= land * 0.25;
    } else {
      lLeg -= land * 0.55; rLeg -= land * 0.55;
      lKnee += land * 1.1; rKnee += land * 1.1;
      lArm += land * 0.35; rArm += land * 0.35;
      lean += land * 0.4;
      bob -= land * 0.12;
      lFoot -= land * 0.3; rFoot -= land * 0.3;
      lLegZ -= land * 0.12; rLegZ += land * 0.12;
      lFore -= land * 0.4; rFore -= land * 0.4;
    }
  }

  if (move === MOVE.RECOVER) bob -= 0.22 * land; // sink all the way into the crouch

  // ---- easter egg: the point. One arm locked out at the target, the other hand on the hip.
  if (s.point && !atkSpec) {
    aimTarget = s.point;
    aimL = true; // box armL = model right hand
    lFore = 0; lHand = 0;
    rArm = 0.25; rArmZ = 0.55; rFore = -1.5; rArmY = 0.4;
    lean += 0.08;
    headX -= 0.05;
  }

  // ---- whole-body orientation: pitch (tilt + flip + attack pitch) and roll about the body centre
  const posed = Boolean(atkSpec || jumpSpec);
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
    } else if (s.swinging && s.anchor && g.parent) {
      // hang from the hands: tip sideways so the body lines up with the rope + carving bank
      const p = g.parent.position;
      _v.set(p.x - s.anchor.x, p.y + 1.3 - s.anchor.y, p.z - s.anchor.z).normalize(); // anchor -> hand
      const ropeRoll = clamp(Math.asin(clamp(_v.x * Math.cos(yaw) - _v.z * Math.sin(yaw), -1, 1)) * 0.85, -0.9, 0.9);
      const steerRoll = clamp(s.steer ?? 0, -1, 1) * 0.26;
      rollT = clamp(ropeRoll + steerRoll, -1.05, 1.05);
    } else if (s.grounded && moving && !s.climbing) {
      rollT = clamp(-Math.atan(s.hSpeed * yawRate / 26) * 0.7, -0.35, 0.35); // lean into turns
    } else if (!s.grounded && !s.climbing) {
      rollT = clamp(-Math.atan(s.hSpeed * yawRate / 26) * 0.5, -0.5, 0.5); // bank through air turns
    }
  }
  rig._prevYaw = yaw;
  const totalFlip = flip + jumpFlip;
  // the whole body tips into a start and back against a stop, then rocks upright
  const sway = spring(rig, 'sway', afoot && !posed ? clamp(mo.fwd / 45, -1, 1) * (mo.fwd < 0 ? 0.3 : 0.2) : 0, dt, 11, 0.5);
  const pitchT = atkSpec ? bodyPitch : (jumpSpec ? s.tilt * 0.35 : s.tilt);
  g.rotation.x = damp(g.rotation.x - rig._flipPrev, pitchT, dt, posed ? 18 : 10) + totalFlip + sway;
  rig._flipPrev = totalFlip + sway;
  g.rotation.z = spring(rig, 'roll', rollT, dt, posed ? 18 : 9, 0.8);
  _v.set(0, 1, 0).applyEuler(g.rotation);
  g.position.set(-_v.x, 1 - _v.y, -_v.z);
  if (move === MOVE.ROLL) { // stay low: over the hands, across the back, up onto the feet
    const over = Math.sin(Math.PI * mu);
    g.position.y -= (0.55 - 0.2 * over * over) * smooth(0, 0.25, mu) * (1 - smooth(0.82, 1, mu));
  }

  // ---- trunk
  hips.position.y = 0.95 + spring(rig, 'bob', bob, dt, posed || land > 0.3 ? 26 : 18, 0.85);
  hips.rotation.y = spring(rig, 'hipsY', hipsY, dt, posed ? 26 : 14, 0.82, false);
  hips.rotation.z = spring(rig, 'hipsZ', hipsZ, dt, 14, 0.8);
  hips.position.x = spring(rig, 'hipsPX', hipsPX, dt, 12, 0.85);
  hips.position.z = spring(rig, 'hipsPZ', hipsPZ, dt, 10, 0.85);
  torso.rotation.x = spring(rig, 'lean', lean, dt, posed ? Math.min(w, 24) : Math.min(w, 14), Math.max(z, 0.7));
  torso.rotation.y = spring(rig, 'twist', twist, dt, posed ? 24 : 8, 0.8);
  torso.rotation.z = spring(rig, 'torsoZ', torsoZ, dt, posed ? 22 : 12, 0.82);
  torso.rotation.x -= rig.breath * 0.012; // the ribs open on the inhale
  torso.scale.y = 1 + rig.breath * 0.01;
  // keep the gaze steadier than the body: counter part of the pitch and roll
  head.rotation.x = spring(rig, 'headX', headX, dt, 12, 0.85)
    + (-torso.rotation.x * 0.5 - (s.swinging ? s.tilt * 0.35 : 0)) * headTrack;
  head.rotation.y = spring(rig, 'headY', headY, dt, 8, 0.9)
    - (posed ? torso.rotation.y * 0.45 : (hips.rotation.y + torso.rotation.y) * 0.6);
  head.rotation.z = -g.rotation.z * 0.4 - torso.rotation.z * 0.35;

  // ---- targeted arm aiming (rope swing OR web-sling pull cast)
  let rArmW = w, rArmZt = z;
  let lArmW = w, lArmZt = z;
  if ((aimR || aimL) && aimTarget) {
    torso.updateWorldMatrix(true, false);
    if (aimR) {
      _v.copy(aimTarget);
      torso.worldToLocal(_v).sub(armR.pivot.position).normalize();
      rArmZ = Math.asin(clamp(_v.x, -1, 1));
      rArm = Math.atan2(-_v.z, -_v.y);
      rArmW = 28; rArmZt = 0.88;
    }
    if (aimL) {
      _v.copy(aimTarget);
      torso.worldToLocal(_v).sub(armL.pivot.position).normalize();
      lArmZ = Math.asin(clamp(_v.x, -1, 1));
      lArm = Math.atan2(-_v.z, -_v.y);
      lArmW = 28; lArmZt = 0.88;
    }
  }

  armL.pivot.rotation.x = spring(rig, 'lArm', lArm, dt, lArmW, lArmZt, true);
  armR.pivot.rotation.x = spring(rig, 'rArm', rArm, dt, rArmW, rArmZt, true);
  armL.pivot.rotation.z = spring(rig, 'lArmZ', lArmZ, dt, lArmW, lArmZt);
  armR.pivot.rotation.z = spring(rig, 'rArmZ', rArmZ, dt, rArmW, rArmZt);
  armL.fore.rotation.x = spring(rig, 'lFore', lFore, dt, aimL ? 22 : w, aimL ? 0.9 : z);
  armR.fore.rotation.x = spring(rig, 'rFore', rFore, dt, aimR ? 22 : w, aimR ? 0.9 : z);
  legL.pivot.rotation.x = spring(rig, 'lLeg', lLeg, dt, w, z);
  legR.pivot.rotation.x = spring(rig, 'rLeg', rLeg, dt, w, z);
  legL.pivot.rotation.z = spring(rig, 'lLegZ', lLegZ, dt, w, z);
  legR.pivot.rotation.z = spring(rig, 'rLegZ', rLegZ, dt, w, z);
  legL.shin.rotation.x = Math.max(0, spring(rig, 'lKnee', lKnee, dt, w, z)); // knees never hyperextend
  legR.shin.rotation.x = Math.max(0, spring(rig, 'rKnee', rKnee, dt, w, z));
  armL.pivot.rotation.y = spring(rig, 'lArmY', aimL ? 0 : lArmY, dt, 14, 0.85);
  armR.pivot.rotation.y = spring(rig, 'rArmY', aimR ? 0 : rArmY, dt, 14, 0.85);
  legL.pivot.rotation.y = spring(rig, 'lLegY', lLegY, dt, 14, 0.85);
  legR.pivot.rotation.y = spring(rig, 'rLegY', rLegY, dt, 14, 0.85);
  legL.foot.rotation.x = spring(rig, 'lFoot', lFoot, dt, w, z);
  legR.foot.rotation.x = spring(rig, 'rFoot', rFoot, dt, w, z);
  armL.hand.rotation.x = spring(rig, 'lHand', lHand, dt, Math.min(w, 20), 0.8);
  armR.hand.rotation.x = spring(rig, 'rHand', rHand, dt, Math.min(w, 20), 0.8);

  updateContact(rig, dt, s, { atkSpec, jumpSpec, move, moving, amp, sprint, flip, land, aimL, aimR, charId });

  const atkGlow = atkSpec ? 0.9 : 0;
  const flick = 1.8 + atkGlow + Math.sin(s.time * 17) * 0.25 + Math.sin(s.time * 41) * 0.2;
  rig.glowMats[0].emissiveIntensity = flick;
  rig.glowMats[1].emissiveIntensity = 2.4 + atkGlow * 0.6 + Math.sin(s.time * 3) * 0.2;
}

function updateContact(rig, dt, s, p) {
  const c = rig.contact;
  const [hl, hr] = c.hands;
  const tumbling = p.flip > 0 || p.move === MOVE.ROLL || p.move === MOVE.MANTLE;
  const onGround = s.grounded && !s.swinging && !s.climbing && !tumbling;
  c.mode = s.climbing ? 'wall' : onGround ? 'ground' : null;
  c.w = damp(c.w, s.climbing ? 1 : 0, dt, 14);
  // pulling up out of a climb: the hands stay on the ledge and press the body over it
  const pressing = p.move === MOVE.MANTLE && rig.gait.active;
  if (!s.climbing && !pressing) rig.gait.stop();

  // feet: both down at rest, alternating through the gait, free during attacks, tricks and slides
  const free = p.atkSpec || p.jumpSpec || p.move === MOVE.SLIDE;
  rig._stand = onGround ? damp(rig._stand ?? 0, !p.moving && !free ? 1 : 0, dt, 18) : 0;
  c.stance = (STANCES[p.charId] ?? STANCES.incendio).feet;
  c.stand = rig._stand;
  c.crouch = p.land;
  c.settle = !p.moving && !free && p.land < 0.2;
  const cos = Math.cos(rig._phase);
  for (let i = 0; i < 2; i++) {
    const k = i === 0 ? cos : -cos; // 1 = mid-stance
    // the trailing foot stays down on its ball a little longer, to push off
    const behind = smooth(0, 0.4, i === 0 ? Math.sin(rig._phase) : -Math.sin(rig._phase)), push = 0.24 * behind;
    c.toeOff[i] = p.moving && !free && onGround ? behind * smooth(-0.1, 0.25, k) : 0;
    const gait = p.moving && !free ? smooth(0.05 + 0.3 * p.amp - push, 0.3 + 0.3 * p.amp - push, k) : 0;
    // braking: the front heel stays down, the other leg has no part in it
    const brake = p.moving && !free ? rig._mo.brake : 0, dug = i === rig._mo.lead ? 1 : 0;
    c.feet[i] = Math.max(rig._stand, gait + (dug - gait) * brake);
    c.clear[i] = p.moving && !free ? 0.09 * smooth(0, 0.6, -k) * (1 - brake) : 0;
    c.flat[i] = Math.max(rig._stand, smooth(0.75, 0.95, k));
  }

  // hands
  for (const h of c.hands) { h.kind = null; h.w = 0; h.lift = 0; h.aim = false; }
  hl.aim = p.aimL; hr.aim = p.aimR;
  let shape = 'relax';
  if (p.atkSpec) shape = p.atkSpec.char === 'gwen' ? 'loose' : 'fist';
  else if (tumbling) shape = 'loose';
  else if (onGround && p.moving) shape = 'loose';
  hl.shape = hr.shape = shape;
  if (s.climbing) {
    const [armL, armR, legL, legR] = rig.gait.limbs;
    c.footLift[0] = legL.lift; c.footLift[1] = legR.lift;
    hl.lift = armL.lift; hr.lift = armR.lift;
    for (const h of c.hands) { h.kind = 'wall'; h.shape = 'splay'; }
    hl.w = c.w * armL.grip; hr.w = c.w * armR.grip;
  } else if (pressing) {
    const w = 1 - smooth(0.4, 0.7, s.moveU ?? 0);
    hl.w = w * rig.gait.limbs[0].grip; hr.w = w * rig.gait.limbs[1].grip;
    for (const h of c.hands) { h.kind = 'wall'; h.shape = 'splay'; }
  } else if (p.move === MOVE.RUN_LEFT || p.move === MOVE.RUN_RIGHT) {
    const h = p.move === MOVE.RUN_LEFT ? hr : hl;
    h.kind = 'side'; h.shape = 'splay';
    rig._side = damp(rig._side ?? 0, 1, dt, 12);
    h.w = rig._side;
  } else if (p.move === MOVE.SLIDE) hr.shape = 'splay';
  if (p.move !== MOVE.RUN_LEFT && p.move !== MOVE.RUN_RIGHT) rig._side = 0;
  if (p.aimL || p.aimR) {
    // thwip as the web leaves, then close on the line
    const cast = p.atkSpec ? (s.attack.u ?? 0) < (p.atkSpec.pullPeak ?? 0.42) : (s.swingAge ?? 1) < 0.16;
    const grip = s.point && !p.atkSpec ? 'point' : cast ? 'thwip' : 'grip';
    if (p.aimL) hl.shape = grip;
    if (p.aimR) hr.shape = grip;
  }
  // three-point landing: the model's right palm meets the ground
  if (onGround && !p.atkSpec && !s.point && THREE_POINT.has(p.charId)) {
    const w = smooth(0.35, 0.75, p.land);
    if (w > 0) { hl.kind = 'ground'; hl.w = w; hl.shape = 'splay'; }
  }
}
const THREE_POINT = new Set(['peter', 'noir']);
