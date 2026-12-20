import * as THREE from 'three';

// ===========================================================================
// What a human arm can do, shared by every hero.
//   addTwistBones  gives each arm two extra bones so a roll spreads along it. Without them the whole
//                  turn lands on one joint and the skin wrings there like a towel.
//   measureArm     reads the joints in anatomical terms (radians)
//   LIMITS         how far each may go; scripts/check-limits.mjs sweeps every pose against them
// ===========================================================================

const deg = Math.PI / 180;
export const LIMITS = {
  extension: 85 * deg, // back of the hand toward the forearm
  flexion: 80 * deg, // palm toward the forearm
  deviation: 32 * deg, // hand bent sideways at the wrist
  elbow: 145 * deg, // 0 is a straight arm
  forearm: 110 * deg, // roll from the elbow to the palm, either side of its middle
  shoulder: 100 * deg, // roll from the shoulder to the elbow, either side of its middle
};
// An arm turns in much further than out from where its skin was painted. Reading each roll about the middle
// of its range also puts the half turn, where it could be read either way round, where no arm ever goes.
const MIDDLE = { shoulder: -45 * deg, forearm: -15 * deg };

const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _along = new THREE.Vector3(), _palm = new THREE.Vector3(), _across = new THREE.Vector3();
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const about = (middle, roll) => middle + wrapPi(roll - middle);
export const twistAbout = (axis, q) => wrapPi(2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w));
const pos = (bone, out) => out.setFromMatrixPosition(bone.matrixWorld);

// `paintedTurn`: how far an arm hung already rolled when its skin was painted
const shoulderMiddle = (arm) => arm.hand.outward * MIDDLE.shoulder + (arm.paintedTurn ?? 0);
/** Roll of the upper arm away from the pose its skin was painted in. */
export const shoulderRoll = (arm) => about(shoulderMiddle(arm),
  twistAbout(arm.upperAlong, _q.copy(arm.upperPainted).multiply(arm.upper.quaternion)));
/** Roll of the forearm bone against the upper arm. */
export const elbowRoll = (arm) => twistAbout(arm.foreAxis, _q.copy(arm.lowerPainted).multiply(arm.lower.quaternion));
/** Roll of the hand against the forearm bone. */
export const wristRoll = (arm) => about(arm.hand.outward * MIDDLE.forearm,
  twistAbout(arm.foreAxis, _q.copy(arm.end.quaternion).multiply(arm.endPainted)));

export function measureArm(arm, out = {}) {
  pos(arm.upper, _a); pos(arm.lower, _b); pos(arm.end, _c);
  _a.subVectors(_b, _a).normalize();
  _b.subVectors(_c, _b).normalize(); // forearm direction
  out.elbow = _a.angleTo(_b);
  arm.end.matrixWorld.decompose(_p, _q, _s);
  _along.copy(arm.hand.along).applyQuaternion(_q);
  _palm.copy(arm.hand.palm).applyQuaternion(_q);
  _across.crossVectors(_along, _palm);
  const side = _b.dot(_across);
  out.deviation = Math.asin(THREE.MathUtils.clamp(side, -1, 1));
  out.extension = Math.atan2(_b.dot(_palm), _b.dot(_along)); // + : the back of the hand comes up
  // both from the middle of their range
  out.forearm = wrapPi(elbowRoll(arm) + wristRoll(arm) - arm.hand.outward * MIDDLE.forearm);
  out.shoulder = shoulderRoll(arm) - shoulderMiddle(arm);
  return out;
}

const _keep = new THREE.Quaternion(), _turn = new THREE.Quaternion(), _m = {};
const worldQuat = (bone, out) => { bone.matrixWorld.decompose(_p, out, _s); return out; };
function setWorld(bone, q) {
  bone.quaternion.copy(worldQuat(bone.parent, bone.quaternion).invert().multiply(q));
  bone.updateMatrixWorld(true);
}

const within = (roll, middle, most) => THREE.MathUtils.clamp(roll, middle - most, middle + most);

/** The elbow only bends. Whatever roll the forearm bone picked up belongs to the twist below it. */
function settleElbow(arm) {
  const roll = elbowRoll(arm);
  arm.lower.quaternion.multiply(_turn.setFromAxisAngle(arm.foreAxis, -roll));
  arm.end.quaternion.premultiply(_turn.setFromAxisAngle(arm.foreAxis, roll));
  arm.lower.updateMatrixWorld(true);
}

/** Only the bend of the wrist. The frames of a blend between two good poses can pass through a bad one. */
export function limitWrist(arm) {
  measureArm(arm, _m);
  const turn = (axis, angle) => {
    worldQuat(arm.end, _keep).premultiply(_turn.setFromAxisAngle(axis, angle));
    setWorld(arm.end, _keep);
  };
  // sideways first, about the palm, so a hand flat on a surface stays flat
  if (Math.abs(_m.deviation) > LIMITS.deviation) {
    const x = _b.dot(_along), y = _b.dot(_across), flat = Math.hypot(x, y);
    const now = Math.atan2(y, x), want = Math.asin(Math.min(1, Math.sin(LIMITS.deviation) / flat)) * Math.sign(y);
    turn(_palm, want - now);
  }
  measureArm(arm, _m);
  const back = THREE.MathUtils.clamp(_m.extension, -LIMITS.flexion, LIMITS.extension) - _m.extension;
  if (back) turn(_across, -back);
}

/**
 * Bring an arm back inside LIMITS. Positions stay put: the upper arm only rolls about its own length and the hand
 * only turns at the wrist, so whatever the arm was solved to reach it still reaches.
 */
export function limitArm(arm) {
  const roll = shoulderRoll(arm), held = within(roll, shoulderMiddle(arm), LIMITS.shoulder);
  if (Math.abs(held - roll) > 1e-4) {
    worldQuat(arm.lower, _keep);
    arm.upper.quaternion.multiply(_turn.setFromAxisAngle(arm.upperAlong, held - roll));
    arm.upper.updateMatrixWorld(true);
    setWorld(arm.lower, _keep);
  }
  settleElbow(arm);
  limitWrist(arm);
  // last, because rolling the hand about the forearm leaves both of those as they are
  const fore = wristRoll(arm), kept = within(fore, arm.hand.outward * MIDDLE.forearm, LIMITS.forearm);
  if (Math.abs(kept - fore) > 1e-4) {
    arm.end.quaternion.premultiply(_turn.setFromAxisAngle(arm.foreAxis, kept - fore));
    arm.end.updateMatrixWorld(true);
  }
}

/**
 * `arms`: [{ upper, lower, end, helpers: { upper: [bones], lower: [bones] } }]. Call on the loaded model before it is cloned.
 * Each limb bone gets a child bone that carries the other end's roll; its skin is shared between the two by
 * where it sits along the bone. Helpers that only ride along with a limb bone hand their skin over too.
 */
export function addTwistBones(scene, arms) {
  const limbs = arms.flatMap(({ upper, lower, end, helpers }) => [
    { bone: upper, next: lower, helpers: helpers.upper, shoulder: true },
    { bone: lower, next: end, helpers: helpers.lower, shoulder: false },
  ]);
  for (const limb of limbs) {
    limb.twist = new THREE.Bone();
    limb.twist.name = `${limb.bone.name}Roll`;
    limb.bone.add(limb.twist);
  }
  const p = new THREE.Vector3();
  scene.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const old = mesh.skeleton, geo = mesh.geometry;
    const used = limbs.filter((l) => old.bones.includes(l.bone));
    if (!used.length) return;
    const bones = [...old.bones], inverses = old.boneInverses.map((m) => m.clone());
    for (const l of used) {
      l.index = bones.indexOf(l.bone);
      l.twistIndex = bones.length;
      l.family = new Set([l.index, ...l.helpers.map((h) => old.bones.indexOf(h)).filter((i) => i >= 0)]);
      l.toBone = inverses[l.index].clone().multiply(mesh.bindMatrix);
      l.axis = l.next.position.clone();
      bones.push(l.twist);
      inverses.push(inverses[l.index].clone());
    }
    const P = geo.attributes.position, J = geo.attributes.skinIndex, W = geo.attributes.skinWeight;
    const joints = new Uint16Array(P.count * 4), weights = new Float32Array(P.count * 4);
    for (let i = 0; i < P.count; i++) {
      const mix = new Map();
      const add = (k, w) => { if (w > 0) mix.set(k, (mix.get(k) ?? 0) + w); };
      for (let k = 0; k < 4; k++) {
        const j = J.getComponent(i, k), w = W.getComponent(i, k);
        const l = w > 0 && used.find((u) => u.family.has(j));
        if (!l) { add(j, w); continue; }
        p.fromBufferAttribute(P, i).applyMatrix4(l.toBone);
        const t = THREE.MathUtils.smootherstep(p.dot(l.axis) / l.axis.lengthSq(), 0.02, 0.98);
        const twisted = l.shoulder ? 1 - t : t;
        add(l.twistIndex, w * twisted);
        add(l.index, w * (1 - twisted));
      }
      const top = [...mix].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = top.reduce((sum, [, w]) => sum + w, 0) || 1;
      top.forEach(([j, w], k) => { joints[i * 4 + k] = j; weights[i * 4 + k] = w / total; });
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    mesh.bind(new THREE.Skeleton(bones, inverses), mesh.bindMatrix);
  });
}

/** Spread the roll: none at the shoulder, all of it at the elbow; none below the elbow, all of it at the wrist. */
export function spreadRoll(arm) {
  arm.upperTwist.quaternion.setFromAxisAngle(arm.upperAlong, -shoulderRoll(arm));
  arm.lowerTwist.quaternion.setFromAxisAngle(arm.foreAxis, wristRoll(arm));
  arm.upperTwist.updateMatrixWorld(true);
  arm.lowerTwist.updateMatrixWorld(true);
}
