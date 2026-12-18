import * as THREE from 'three';
import { getAttack, sampleAttackPose } from './attackData.js';
import { getJumpTrick, sampleJumpPose } from './jumpData.js';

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

// swing poses, blended by where the hero is in the arc
// [lLeg, rLeg, lKnee, rKnee, freeArm, freeArmZ, freeFore, lean, feet (toe point), legSpread]
const POSE_DANGLE = [0.1, -0.15, 0.25, 0.45, 0.1, -0.15, -0.3, 0.05, 0.35, 0.06];
const POSE_DOWN = [0.35, 0.55, 0.35, 0.9, 0.55, -0.35, -0.2, 0.2, 0.55, 0.02];      // legs trail, chest leads
const POSE_BOTTOM = [-0.55, -0.15, 0.35, 0.75, -0.2, -0.25, -0.4, -0.05, 0.15, 0.1]; // legs whip through
const POSE_UP = [-1.35, -0.85, 1.9, 1.5, -1.7, -0.3, -0.5, 0.3, -0.15, 0.22];          // tuck, reach for the next line
const _pose = POSE_DANGLE.map(() => 0);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const pos = (x) => (x > 0 ? x : 0);

const _v = new THREE.Vector3();
const _atkPose = {};
const _jumpPose = {};

function wrapAngle(a) {
  return ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

/**
 * Procedural pose for the box rig (and, through characterRig.js, the skinned heroes).
 * s: { swinging, zipping, flip, tilt, hSpeed, vy, grounded, climbing, climbVel, sprint,
 *      time, tension, anchor (world Vector3 of the rope pivot while swinging),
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
  rig._phase = (rig._phase ?? 0) + dt * (s.climbing
    ? (4 + Math.abs(s.climbVel) * 1.2) * (s.climbVel < 0 ? -1 : 1)
    : 6 + s.hSpeed * 0.85);

  // landing absorb: knees and hips soak up a hard touchdown
  const airborneBefore = rig._wasGrounded === false;
  if (s.grounded && airborneBefore && !s.climbing && !s.swinging) {
    const hit = clamp((-(rig._prevVy ?? 0) - 6) / 22, 0, 1);
    if (hit > (rig._land ?? 0)) rig._land = hit;
  }
  rig._wasGrounded = s.grounded;
  rig._prevVy = vy;
  rig._land = (rig._land ?? 0) * Math.exp(-dt * 5);
  const land = rig._land;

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

  const jumpSpec = (!atkSpec && !s.swinging && !s.climbing && s.jump) ? getJumpTrick(s.jump.id) : null;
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
  } else if (s.flip > 0) {
    // release flip: arms sweep up, snap into a tight tuck (hands on shins), then open
    // out over the last third to spot the landing
    const p = clamp(s.flip / TAU, 0, 1);
    const t1 = smooth(0, 0.22, p), t2 = smooth(0.58, 0.95, p);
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
  } else if (s.swinging) {
    aimR = !!s.anchor;
    aimTarget = s.anchor;
    const tension = s.tension ?? 1;
    rFore = -0.05 - 0.4 * (1 - tension); // the rope arm locks out as the line goes taut
    if (s.zipping) { // streamlined: both hands toward the anchor, legs trailing
      lArm = -2.7; lArmZ = 0.15; lFore = -0.15;
      lLeg = 0.25; rLeg = 0.45; lKnee = 0.25; rKnee = 0.65;
      lFoot = 0.65; rFoot = 0.7; // pointed, streamlined
      lean = 0.1;
      w = 12; z = 0.7;
    } else {
      const speed = Math.hypot(s.hSpeed, vy);
      const sp = clamp((speed - 3) / 22, 0, 1);
      rig._arc = damp(rig._arc ?? 0, speed > 1 ? clamp(vy / speed, -1, 1) : 0, dt, 6);
      const a = rig._arc;
      const wd = Math.max(0, -a), wu = Math.max(0, a), wb = 1 - wd - wu;
      for (let i = 0; i < _pose.length; i++) {
        const arcPose = POSE_DOWN[i] * wd + POSE_BOTTOM[i] * wb + POSE_UP[i] * wu;
        _pose[i] = POSE_DANGLE[i] + (arcPose - POSE_DANGLE[i]) * sp;
      }
      // a little life when hanging slowly
      const idle = (1 - sp) * Math.sin(s.time * 1.7);
      lLeg = _pose[0] + idle * 0.12; rLeg = _pose[1] - idle * 0.12;
      lKnee = _pose[2]; rKnee = _pose[3];
      lArm = _pose[4]; lArmZ = _pose[5]; lFore = _pose[6];
      lean = _pose[7];
      lFoot = _pose[8] + idle * 0.1; rFoot = _pose[8] - idle * 0.1;
      lLegZ = -_pose[9]; rLegZ = _pose[9] + 0.04;
      lHand = 0.25; // free hand relaxed
      hipsY = (rLeg - lLeg) * 0.12; // pelvis follows the leading leg
      twist = 0.15 * sp; // chest opens toward the rope arm
      w = 8.5; z = 0.5; // loose: legs lag and swing through the arc
    }
  } else if (s.climbing) {
    // sprawled wall crawl: elbows and knees splayed wide and flat to the wall, hips low.
    // Diagonal pairs move together: box armL + legR (A), then armR + legL (B).
    rig._crawl = damp(rig._crawl ?? 0, s.climbVel === 0 ? 0 : 1, dt, 8);
    const m = rig._crawl;
    const ph = rig._phase;
    const rA = Math.sin(ph) * m, rB = -rA; // +1 = limb at the top of its reach
    const lA = pos(Math.cos(ph)) * m, lB = pos(-Math.cos(ph)) * m; // limb peeled off the wall mid-reach
    const still = (1 - m) * Math.sin(s.time * 1.6); // breathing while clinging
    // arms: twisted so the elbows bend in the wall plane, upper arms out past horizontal
    lArm = -0.45 + 0.35 * lA; rArm = -0.45 + 0.35 * lB;
    lArmZ = -(1.8 + 0.45 * rA + 0.04 * still); rArmZ = 1.8 + 0.45 * rB + 0.04 * still;
    lArmY = -1.35; rArmY = 1.35;
    lFore = -(1.4 - 0.65 * rA); rFore = -(1.4 - 0.65 * rB);
    lHand = -0.35; rHand = -0.35; // palms flat
    // legs: frog splay, knees out, feet flexed so the toes grip
    lLeg = -0.6 - 0.5 * rB + 0.25 * lB; rLeg = -0.6 - 0.5 * rA + 0.25 * lA;
    lLegZ = -(0.95 + 0.25 * rB); rLegZ = 0.95 + 0.25 * rA;
    lLegY = -1.15; rLegY = 1.15;
    lKnee = 1.75 + 0.4 * rB; rKnee = 1.75 + 0.4 * rA;
    lFoot = -0.35 + 0.3 * lB; rFoot = -0.35 + 0.3 * lA;
    // trunk: hips sink and hug the wall, weight rocks onto the planted diagonal
    bob = -0.13 + 0.03 * Math.sin(ph * 2) * m + 0.006 * still;
    hipsPZ = 0.06;
    hipsPX = -0.07 * rA;
    hipsZ = 0.08 * rA;
    torsoZ = -0.13 * rA; // reaching shoulder rises
    twist = 0.08 * rA;
    hipsY = -0.06 * rA;
    lean = 0.12;
    headX = -0.45; headY = 0.12 * rA; // look up the wall, glance toward the reaching hand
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
  } else if (!s.grounded) {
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
    const a = 0.45 + amp * 0.65 + sprint * 0.1;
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
    lArmZ = 0.1 + 0.08 * amp; rArmZ = -lArmZ;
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
    bob = -0.03 * amp - Math.cos(ph * 2) * 0.035 * (0.4 + amp);
    w = 30; z = 0.95; // track the gait cycle closely
  } else {
    const br = Math.sin(s.time * 2.2);
    const shift = Math.sin(s.time * 0.55); // slow weight shift between the feet
    lArm = 0.04 * br; rArm = 0.04 * br; lArmZ = 0.08 + 0.02 * br; rArmZ = -lArmZ;
    lFore = -0.18; rFore = -0.15;
    lHand = rHand = 0.2;
    lKnee = 0.06 + 0.05 * pos(shift); rKnee = 0.06 + 0.05 * pos(-shift);
    lLegZ = -0.04; rLegZ = 0.04;
    hipsPX = -0.025 * shift; hipsZ = 0.03 * shift; torsoZ = -0.02 * shift;
    headY = 0.18 * Math.sin(s.time * 0.31) * Math.sin(s.time * 0.17);
    bob = br * 0.008 - 0.01;
    w = 14; z = 0.9;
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
      lean += land * 0.58;
      bob -= land * 0.2;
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
    if (s.swinging && s.anchor && g.parent) {
      // hang from the hands: tip sideways so the body lines up with the rope
      const p = g.parent.position;
      _v.set(p.x - s.anchor.x, p.y + 1.3 - s.anchor.y, p.z - s.anchor.z).normalize(); // anchor -> hand
      rollT = clamp(Math.asin(clamp(_v.x * Math.cos(yaw) - _v.z * Math.sin(yaw), -1, 1)) * 0.85, -0.9, 0.9);
    } else if (s.grounded && moving && !s.climbing) {
      rollT = clamp(-Math.atan(s.hSpeed * yawRate / 26) * 0.7, -0.35, 0.35); // lean into turns
    } else if (!s.grounded && !s.climbing) {
      rollT = clamp(-Math.atan(s.hSpeed * yawRate / 26) * 0.5, -0.5, 0.5); // bank through air turns
    }
  }
  rig._prevYaw = yaw;
  const totalFlip = (s.flip || 0) + jumpFlip;
  const pitchT = atkSpec ? bodyPitch : (jumpSpec ? s.tilt * 0.35 : s.tilt);
  g.rotation.x = damp(g.rotation.x - rig._flipPrev, pitchT, dt, posed ? 18 : 10) + totalFlip;
  rig._flipPrev = totalFlip;
  g.rotation.z = spring(rig, 'roll', rollT, dt, posed ? 18 : 9, 0.8);
  _v.set(0, 1, 0).applyEuler(g.rotation);
  g.position.set(-_v.x, 1 - _v.y, -_v.z);

  // ---- trunk
  hips.position.y = 0.95 + spring(rig, 'bob', bob, dt, posed ? 26 : 18, 0.85);
  hips.rotation.y = spring(rig, 'hipsY', hipsY, dt, posed ? 26 : 14, 0.82, false);
  hips.rotation.z = spring(rig, 'hipsZ', hipsZ, dt, 14, 0.8);
  hips.position.x = spring(rig, 'hipsPX', hipsPX, dt, 12, 0.85);
  hips.position.z = spring(rig, 'hipsPZ', hipsPZ, dt, 10, 0.85);
  torso.rotation.x = spring(rig, 'lean', lean, dt, posed ? Math.min(w, 24) : Math.min(w, 14), Math.max(z, 0.7));
  torso.rotation.y = spring(rig, 'twist', twist, dt, posed ? 24 : 8, 0.8);
  torso.rotation.z = spring(rig, 'torsoZ', torsoZ, dt, posed ? 22 : 12, 0.82);
  torso.scale.y = 1 + Math.sin(s.time * 2.2) * 0.01;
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

  const atkGlow = atkSpec ? 0.9 : 0;
  const flick = 1.8 + atkGlow + Math.sin(s.time * 17) * 0.25 + Math.sin(s.time * 41) * 0.2;
  rig.glowMats[0].emissiveIntensity = flick;
  rig.glowMats[1].emissiveIntensity = 2.4 + atkGlow * 0.6 + Math.sin(s.time * 3) * 0.2;
}

// ===========================================================================
// Ember particles trailing from the gauntlets (world-space Points).
// ===========================================================================
export function buildEmbers(scene, palette = null) {
  const N = 80;
  const positions = new Float32Array(N * 3);
  const colors = new Float32Array(N * 3);
  const vels = new Float32Array(N * 3);
  const life = new Float32Array(N); // seconds remaining
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.14, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  for (let i = 0; i < N; i++) positions[i * 3 + 1] = -1000;

  let cursor = 0;
  let acc = 0;
  let rgb = palette?.emberRgb ?? [1.0, 0.5, 0.0];
  const wp = new THREE.Vector3();
  const MAXLIFE = 0.9;

  return {
    setPalette(nextPalette) {
      if (nextPalette?.emberRgb) rgb = nextPalette.emberRgb;
    },
    update(dt, gauntlets, hSpeed, active) {
      acc += dt * (14 + hSpeed * 2.5 + (active ? 10 : 0));
      while (acc >= 1) {
        acc -= 1;
        const g = gauntlets[cursor & 1];
        g.getWorldPosition(wp);
        const i = cursor % N;
        cursor++;
        positions[i * 3] = wp.x + (Math.random() - 0.5) * 0.1;
        positions[i * 3 + 1] = wp.y + (Math.random() - 0.5) * 0.1;
        positions[i * 3 + 2] = wp.z + (Math.random() - 0.5) * 0.1;
        vels[i * 3] = (Math.random() - 0.5) * 0.8;
        vels[i * 3 + 1] = 0.6 + Math.random() * 1.2;
        vels[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
        life[i] = MAXLIFE * (0.5 + Math.random() * 0.5);
      }
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) { colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = 0; continue; }
        life[i] -= dt;
        positions[i * 3] += vels[i * 3] * dt;
        positions[i * 3 + 1] += vels[i * 3 + 1] * dt;
        positions[i * 3 + 2] += vels[i * 3 + 2] * dt;
        vels[i * 3] += (Math.random() - 0.5) * 2 * dt;
        vels[i * 3 + 2] += (Math.random() - 0.5) * 2 * dt;
        const f = Math.max(0, life[i] / MAXLIFE);
        colors[i * 3] = f * rgb[0];
        colors[i * 3 + 1] = f * f * rgb[1];
        colors[i * 3 + 2] = f * rgb[2];
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
    dispose() {
      scene.remove(pts);
      geo.dispose();
      mat.dispose();
    },
  };
}
