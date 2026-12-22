import * as THREE from 'three';
import { palmToSurface } from './handPoses.js';
import { HANG_LINE } from './poses.js';
import { LIMITS } from './armJoints.js';

// ===========================================================================
// Contact pass for the skinned characters. characterRig.js copies joint rotations from
// the box rig, whose limbs are a different length, so soles and palms miss the surfaces
// they should touch. After that copy this pass:
//   - plants the stance feet (locked in the world), keeps every sole above the ground and
//     lowers the hips when a planted foot would be out of reach
//   - puts palms and toes on the wall or ground the pose asks for
//   - lines the swinging arm up with its web and turns the palm onto it
//   - keeps free hands out of the character's own hips, thighs and coat
// hero.js says what should touch what through rig.contact.
// Arrays are indexed like the box rig: 0 = armL/legL (model right), 1 = armR/legR (model left).
// ===========================================================================

const WALL = 0.4; // player.js RADIUS: body centre to the wall while climbing
const GRIP_WIDER = 0.07; // m each hand holds a bar further out than its shoulder
const BAR_TIP = 0.14; // how far a hand tips forward over the bar it hangs from
const PULL_BACK = 0.19; // m behind the bar the chest passes on the way up
const PULL_UP = 0.64; // of the arm's length taken up at the top of a pull-up
const PEW_DEPTH = 0.605; // m from the front of a pew's seat to its back rest (cathedral.js)
const PEW_END = 0.2; // m its carved ends take from either side of the seat, and room for the cloth
const HAND_PAD = 0.03; // half-thickness of a hand
const BINS = 7;
const LINE_END = 0.02; // m past the middle of the lower fist: the web ends inside it, with nothing sticking out
const WEB_TILT = 0.35; // the web crosses the palm at a slant: fingers this far forward of it
const WEB_PALM = 0.35; // rad: palm on the web, turned from facing the midline toward straight ahead
const WEB_FOREARM = 0.6; // share of the twist from elbow to palm taken by the forearm, the wrist does the rest

const WRIST_SIDE = Math.sin(0.4); // a palm on a wall turns at most this far out of line with the forearm
const _still = new THREE.Vector3(); // no hint: keep the bend the limb has
const LIMP_ROLL = 0.45; // a limp palm faces down and this much toward the other hand
const WEB_TWIST = -1; // rad: usual twist from elbow to palm on the web; the reading wraps opposite it

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// rad that q turns about `axis`
const twistAbout = (axis, q) => 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w);
// The same turn can be read either way round. While it is blended in or out, stay with the last
// reading so the arm never snaps; fully in, whole turns do not show, so drop them.
const nearTurn = (a, last, w) => (w > 0.999 ? wrapPi(a) : last + wrapPi(a - last));

const pos = (b, out) => out.setFromMatrixPosition(b.matrixWorld);
const _ankle = new THREE.Vector3();
const RIM_CELL = 0.015; // m: the underside of a foot is kept as its lowest point every this far

// Height above its centre of a ball of radius R at horizontal distance d and azimuth a (atan2(dz, dx))
// from its axis, or -Infinity past its widest. seg: [width, height] segments of the THREE.SphereGeometry
// it was built from, whose flat faces sit inside the true sphere; null for a true sphere.
function orbTop(d, a, R, seg) {
  if (!seg) return d < R ? Math.sqrt(R * R - d * d) : -Infinity;
  const [W, H] = seg, sector = (2 * Math.PI) / W; // a vertex every sector round, starting from +x
  const off = (((a % sector) + sector) % sector) - sector / 2;
  const rho = (d * Math.cos(off)) / Math.cos(sector / 2); // the same spot on a ray through the vertices
  for (let i = 0; i < H; i++) {
    const r0 = R * Math.sin((i * Math.PI) / H), r1 = R * Math.sin(((i + 1) * Math.PI) / H);
    if (r1 <= r0) break; // past the widest ring
    if (rho <= r1) {
      const h0 = R * Math.cos((i * Math.PI) / H), h1 = R * Math.cos(((i + 1) * Math.PI) / H);
      return h0 + ((h1 - h0) * (rho - r0)) / (r1 - r0);
    }
  }
  return -Infinity;
}
const _m1 = new THREE.Vector3();
const _m2 = new THREE.Vector3();
const quat = (b, out) => { b.matrixWorld.decompose(_m1, out, _m2); return out; };

const _pq = new THREE.Quaternion();
const _wq = new THREE.Quaternion();
const _dq = new THREE.Quaternion();
function setWorldQuat(b, q) {
  b.quaternion.copy(quat(b.parent, _pq).invert().multiply(q));
  b.updateMatrixWorld(true);
}
function rotateWorld(b, delta) {
  quat(b, _wq).premultiply(delta);
  setWorldQuat(b, _wq);
}

const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3();
const _dir = new THREE.Vector3(), _old = new THREE.Vector3(), _pole = new THREE.Vector3(), _nb = new THREE.Vector3();
const _wgIn = new THREE.Vector3(), _wgTan = new THREE.Vector3(), _wgMid = new THREE.Vector3();

// A position-only solve leaves axial roll unconstrained. Rotate both segments
// about their lengths toward the same hinge, keeping the contact in place.
const hinge = new THREE.Vector3(), axis = new THREE.Vector3(), cross = new THREE.Vector3();
const lowerQ = new THREE.Quaternion();
function rollToHinge(bone, localAxis, along, worldQ, weight) {
  axis.copy(localAxis).applyQuaternion(worldQ).projectOnPlane(along).normalize();
  const angle = Math.atan2(cross.crossVectors(axis, hinge).dot(along), axis.dot(hinge));
  setWorldQuat(bone, worldQ.premultiply(_dq.setFromAxisAngle(along, angle * weight)));
}

// `pole`: the way the middle joint points, for a limb too straight to show it.
function alignHinge(limb, sign, weight, pole = null) {
  if (weight <= 0) return;
  pos(limb.lower, _B);
  _old.subVectors(_B, pos(limb.upper, _A)).normalize();
  _dir.subVectors(pos(limb.end, _C), _B).normalize();
  if (pole) hinge.crossVectors(pole, _nb.addVectors(_old, _dir));
  else {
    hinge.crossVectors(_old, _dir);
    // The bend plane is ill-defined at full extension.
    weight *= smooth(0.12, 0.55, hinge.length());
  }
  if (weight <= 0) return;
  hinge.normalize().multiplyScalar(sign);
  quat(limb.lower, lowerQ);
  rollToHinge(limb.upper, limb.upperAxis, _old, quat(limb.upper, _wq), weight);
  rollToHinge(limb.lower, limb.lowerAxis, _dir, lowerQ, weight);
}

/** Two-bone IK in world space. Keeps the current bend plane; `hint` settles it for a straight limb.
 *  Optional `wallGuard = { point, into, outDir, pad, minInto }` keeps the middle joint (knee/elbow)
 *  at least `pad` metres outside the wall plane by rotating the bend pole outward along the IK circle. */
function solveLimb(limb, target, hint, wallGuard = null, poleWeight = 0) {
  const A = pos(limb.upper, _A), B = pos(limb.lower, _B), C = pos(limb.end, _C);
  const la = A.distanceTo(B), lb = B.distanceTo(C);
  _dir.copy(target).sub(A);
  // Leave space between the two segments on compressed wall holds.
  // At 150° of flexion the wrist/ankle must still clear the shoulder/hip.
  const minReach = wallGuard ? Math.sqrt(la * la + lb * lb + 2 * la * lb * Math.cos(5 * Math.PI / 6))
    : Math.abs(la - lb) + 1e-3;
  const d = clamp(_dir.length(), minReach, (la + lb) * 0.998);
  _dir.normalize();
  _old.copy(C).sub(A).normalize();
  _pole.copy(B).sub(A);
  _pole.addScaledVector(_old, -_pole.dot(_old)).addScaledVector(hint, la * 0.12);
  _pole.applyQuaternion(_dq.setFromUnitVectors(_old, _dir));
  _pole.addScaledVector(_dir, -_pole.dot(_dir)).normalize();
  if (poleWeight > 0) {
    // In deep flexion the ankle can be almost under the hip. Guide the knee
    // directly in the ledge frame instead of rotating the old bend plane.
    _nb.copy(hint).addScaledVector(_dir, -hint.dot(_dir)).normalize();
    _pole.lerp(_nb, poleWeight).normalize();
  }
  const x = (la * la - lb * lb + d * d) / (2 * d);
  const y = Math.sqrt(Math.max(0, la * la - x * x));
  if (wallGuard && y > 1e-4) {
    _wgMid.copy(A).addScaledVector(_dir, x);
    const mDepth = _wgMid.sub(wallGuard.point).dot(wallGuard.into);
    _wgIn.copy(wallGuard.into).addScaledVector(_dir, -wallGuard.into.dot(_dir));
    const inLen = _wgIn.length();
    if (inLen > 1e-4) {
      _wgIn.divideScalar(inLen);
      // A limb pointing straight at the wall can't clear it by turning its elbow, so let go of
      // the limit there instead of flipping the elbow about on a tiny direction.
      const steer = clamp((inLen - 0.12) / 0.25, 0, 1);
      const aMax = 1 + (clamp((-wallGuard.pad - mDepth) / (y * inLen), wallGuard.minInto ?? -0.1, 1) - 1) * steer;
      if (_pole.dot(_wgIn) > aMax) {
        _wgTan.crossVectors(_dir, _wgIn).normalize();
        if (_wgTan.dot(wallGuard.outDir) < 0) _wgTan.negate();
        const tAmt = Math.sqrt(Math.max(0, 1 - aMax * aMax));
        _pole.copy(_wgIn).multiplyScalar(aMax).addScaledVector(_wgTan, tAmt);
      }
    }
  }
  _nb.copy(A).addScaledVector(_dir, x).addScaledVector(_pole, y);
  _old.copy(B).sub(A).normalize();
  rotateWorld(limb.upper, _dq.setFromUnitVectors(_old, _pole.copy(_nb).sub(A).normalize()));
  pos(limb.lower, _B); pos(limb.end, _C);
  _old.copy(_C).sub(_B).normalize();
  _pole.copy(A).addScaledVector(_dir, d).sub(_B).normalize();
  rotateWorld(limb.lower, _dq.setFromUnitVectors(_old, _pole));
}

/**
 * Call with the rig at the origin. `legs`/`arms`: [{ upper, lower, end }] for box sides 0, 1.
 * `volumes`: [{ bone, to, below, match(bone) }] parts of the trunk the hands must stay out of,
 * from `below` metres under `bone` up to `to`.
 */
export function createBodyContacts({ rig, meshes, legs, arms, hands, headBone, chest, hipBone, volumes, hipRoot, extraGuards = [], airToes = 0 }) {
  const g = rig.group;
  const v = new THREE.Vector3(), t = new THREE.Vector3();

  // ---- dominant bone of every (sampled) vertex, with its bind position
  const samples = [];
  for (const m of meshes) {
    const J = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight;
    const stride = J.count > 6000 ? 2 : 1;
    for (let i = 0; i < J.count; i += stride) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (W.getComponent(i, k) > W.getComponent(i, best)) best = k;
      samples.push({ m, i, bone: m.skeleton.bones[J.getComponent(i, best)], p: m.localToWorld(m.getVertexPosition(i, new THREE.Vector3())) });
    }
  }
  const under = (b, top) => { for (; b; b = b.parent) if (b === top) return true; return false; };

  // ---- soles: heel, ball, toe tip and both edges, in foot-bone space
  for (const leg of legs) {
    const mine = samples.filter((s) => under(s.bone, leg.end)).map((s) => s.p);
    const floor = Math.min(...mine.map((p) => p.y));
    const low = mine.filter((p) => p.y < floor + 0.025);
    const pick = (f) => low.reduce((a, b) => (f(b) > f(a) ? b : a));
    leg.sole = [pick((p) => -p.z), pick((p) => p.z), pick((p) => p.x), pick((p) => -p.x)]
      .map((p) => leg.end.worldToLocal(p.clone()));
    leg.toe = leg.sole[1];
    // the skin that can lie against a web line: the whole foot and the shin above it
    const heel = leg.end.getWorldPosition(new THREE.Vector3());
    leg.skin = samples.filter((s) => under(s.bone, leg.end) || (under(s.bone, leg.lower) && s.p.distanceTo(heel) < 0.24))
      .map(({ m, i, p }) => [0, 1, 2, 3].map((k) => ({ // a bent ankle draws the heel in, so every bone has its say
        w: m.geometry.attributes.skinWeight.getComponent(i, k), bone: m.skeleton.bones[m.geometry.attributes.skinIndex.getComponent(i, k)], p,
      })).filter(({ w }) => w > 0.02).map(({ w, bone }, _, all) => ({
        w: w / all.reduce((sum, a) => sum + a.w, 0), bone, p: bone.worldToLocal(p.clone()),
      })));
    // the underside of the whole foot, lowest point per column, for ground that curves away under it
    const cols = new Map();
    for (const p of mine) {
      const key = `${Math.round(p.x / RIM_CELL)},${Math.round(p.z / RIM_CELL)}`;
      if (!(cols.get(key)?.y <= p.y)) cols.set(key, p);
    }
    leg.rim = [...cols.values()].map((p) => leg.end.worldToLocal(p.clone()));
    if (leg.toeBone) {
      // the ball of the foot carries the push-off; the toes fold back from it
      leg.toeBind = leg.toeBone.quaternion.clone();
      leg.toeAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(leg.toeBone.getWorldQuaternion(new THREE.Quaternion()).invert()); // + curls them down
      leg.curl = leg.curlSpeed = 0;
      // furthest along the foot itself, which may stand turned out
      const ahead = leg.toeBone.getWorldPosition(new THREE.Vector3()).sub(leg.end.getWorldPosition(v)).setY(0).normalize();
      const front = low.reduce((a, b) => (b.dot(ahead) > a.dot(ahead) ? b : a));
      leg.tip = leg.toeBone.worldToLocal(front.clone());
      // the nose and the top of the toe box, middle and corners: they meet a wall before the sole under them does
      const box = mine.filter((p) => p.y < floor + 0.07);
      leg.caps = [0, 0.5].flatMap((rise) => [-0.6, 0, 0.6].map((side) => {
        const score = (p) => p.dot(ahead) + rise * p.y + side * (p.z * ahead.x - p.x * ahead.z);
        return leg.toeBone.worldToLocal(box.reduce((a, b) => (score(b) > score(a) ? b : a)).clone());
      }));
      const joint = leg.toeBone.getWorldPosition(new THREE.Vector3());
      const tip = front;
      leg.droop = (tip.y - joint.y) / tip.distanceTo(joint); // slope from the joint to the tip at rest
      const ankle = leg.end.getWorldPosition(new THREE.Vector3());
      leg.ball = [joint.z - ankle.z, ankle.y - floor]; // from the ankle: ahead, down
      const ball = joint.setY(floor + 0.005);
      leg.roll = [leg.sole[0], leg.end.worldToLocal(ball)];
    }
    leg.flat = leg.end.getWorldQuaternion(new THREE.Quaternion()); // bind pose stands flat
    leg.len = leg.upper.getWorldPosition(new THREE.Vector3()).distanceTo(leg.lower.getWorldPosition(v))
      + leg.lower.getWorldPosition(v).distanceTo(leg.end.getWorldPosition(t));
    // how far the skin of the thigh stands in front of the bone, where a hand rests on it
    const hipAt = leg.upper.getWorldPosition(new THREE.Vector3()), kneeAt = leg.lower.getWorldPosition(new THREE.Vector3());
    const fronts = samples.filter((s) => s.bone === leg.upper || (under(s.bone, leg.upper) && !under(s.bone, leg.lower))).flatMap(({ p }) => {
      const f = (hipAt.y - p.y) / (hipAt.y - kneeAt.y);
      return f > 0.5 && f < 0.9 ? [p.z - hipAt.z - (kneeAt.z - hipAt.z) * f] : [];
    }).sort((a, b) => a - b);
    leg.front = fronts[Math.floor(fronts.length * 0.93)] ?? 0.08;
    leg.lock = new THREE.Vector3();
    leg.planted = false;
    leg.step = -1; // 0..1 through a settling step
    leg.from = new THREE.Vector3();
    leg.yaw = 0; // world heading of a standing foot
    leg.fromYaw = 0;
    leg.home = new THREE.Vector3();
  }

  // ---- trunk volumes: elliptical slices along a bone, measured from the mesh
  const vols = [];
  for (const { bone, to, match, below = 0 } of volumes) {
    const a = bone.getWorldPosition(new THREE.Vector3()), b = to.getWorldPosition(new THREE.Vector3());
    const axis = b.sub(a);
    const len = axis.length() + below;
    axis.normalize();
    a.addScaledVector(axis, -below);
    const xA = new THREE.Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
    const zA = new THREE.Vector3().crossVectors(xA, axis).normalize();
    const bins = Array.from({ length: BINS }, () => ({ x: [], z: [] }));
    for (const s of samples) {
      if (!match(s.bone)) continue;
      v.copy(s.p).sub(a);
      const i = Math.floor((v.dot(axis) / len) * BINS);
      if (i < 0 || i >= BINS) continue;
      bins[i].x.push(v.dot(xA)); bins[i].z.push(v.dot(zA));
    }
    const span = (list) => {
      if (list.length < 6) return null;
      list.sort((p, q) => p - q);
      const lo = list[Math.floor(list.length * 0.03)], hi = list[Math.ceil(list.length * 0.97) - 1];
      return [(lo + hi) / 2, (hi - lo) / 2];
    };
    const slices = bins.map((q) => { const x = span(q.x), z = span(q.z); return x && z ? { cx: x[0], rx: x[1], cz: z[0], rz: z[1] } : null; });
    const inv = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const d of [axis, xA, zA]) d.applyQuaternion(inv);
    vols.push({ bone, len, below, axis, xA, zA, slices, p: new THREE.Vector3(), a: new THREE.Vector3(), x: new THREE.Vector3(), z: new THREE.Vector3() });
  }

  // ---- arms
  arms.forEach((arm, i) => {
    const hand = hands[i];
    arm.hand = hand;
    const reach = arm.lower.getWorldPosition(new THREE.Vector3()).distanceTo(arm.end.getWorldPosition(v));
    arm.len = reach + arm.upper.getWorldPosition(new THREE.Vector3()).distanceTo(arm.lower.getWorldPosition(t));
    const upperLen = arm.len - reach; // shortest the arm gets with the elbow folded as far as it goes
    arm.fold = Math.sqrt(reach * reach + upperLen * upperLen + 2 * reach * upperLen * Math.cos(LIMITS.elbow - 0.1));
    arm.shut = Math.sqrt(reach * reach + upperLen * upperLen + 2 * reach * upperLen * Math.cos(LIMITS.elbow - 0.02)); // and not a hair more
    arm.palmLen = reach * 0.32; // wrist to the middle of the palm
    arm.tipLen = reach * 0.62;
    // Capture the padded fingertip in its own bone's frame. Different gloves
    // have substantially different reach even for the same forearm length.
    const tips = samples.filter(s => under(s.bone, arm.end));
    const tip = tips.length && tips.reduce((a, b) =>
      a.p.distanceToSquared(v) > b.p.distanceToSquared(v) ? a : b);
    arm.tipBone = tip ? tip.bone : arm.end;
    arm.tip = tip ? tip.bone.worldToLocal(tip.p.clone())
      : hand.along.clone().multiplyScalar(arm.tipLen / arm.end.getWorldScale(_A).y);
    const knuckle = hand.joints.find((j) => j.finger >= 1 && j.i === 0) ?? hand.joints.find((j) => j.finger === 0);
    arm.knuckle = knuckle ? knuckle.bone.getWorldPosition(t).distanceTo(v) : reach * 0.4; // v: the wrist
    arm.probes = hand.joints.map((j) => j.bone);
    arm.lock = new THREE.Vector3();
    arm.planted = false;
    arm.push = new THREE.Vector3();
    arm.web = 0; // how far the arm is lined up with the web line
    arm.webDir = new THREE.Vector3(0, 1, 0);
    arm.webRoll = 0; // turn that brings the palm onto the line
    arm.foreRoll = 0; // turn that gives the forearm its share of the twist
    arm.foreAxis = arm.end.position.clone().normalize();
  });

  const gripHalf = pos(arms[0].upper, _A).distanceTo(pos(arms[1].upper, _B)) / 2 + GRIP_WIDER;

  let drop = 0; // metres the hips are lowered
  const rootPos = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), back = new THREE.Vector3();
  const wallInto = new THREE.Vector3(), wallRight = new THREE.Vector3();
  const wallRightR = new THREE.Vector3(), wallUpR = new THREE.Vector3(), runDir = new THREE.Vector3();
  const limbInto = new THREE.Vector3(), limbRight = new THREE.Vector3();
  const limbRightR = new THREE.Vector3(), limbUpR = new THREE.Vector3();
  const lipDir = new THREE.Vector3(), lipRight = new THREE.Vector3();
  let lip = null; // the ledge under a perch: { dir: out over the drop, front, back: its faces along dir }
  let wallCr = 1, wallSr = 0;
  const wallPlane = { point: new THREE.Vector3(), normal: new THREE.Vector3() };
  const yawQ = new THREE.Quaternion(), q = new THREE.Quaternion(), keep = new THREE.Quaternion();
  const footBasis = new THREE.Matrix4();
  const hint = new THREE.Vector3(), into = new THREE.Vector3(), push = new THREE.Vector3();
  const wgOut = new THREE.Vector3();
  const limpFore = new THREE.Vector3();
  const webFrom = new THREE.Vector3(), webAlong = new THREE.Vector3(), webAxis = new THREE.Vector3();
  const webTurn = new THREE.Quaternion();
  const wallGuard = { point: null, into: null, outDir: wgOut, pad: 0, minInto: -0.1 };

  const soleLow = (leg) => {
    let y = Infinity;
    for (const p of leg.roll ?? leg.sole) y = Math.min(y, v.copy(p).applyMatrix4(leg.end.matrixWorld).y);
    return y;
  };

  // What is under (x, z) on a perch: on a spire the ball of the finial, as built (orbTop), and
  // nothing past its edge (-Infinity); anywhere else the level of the root.
  function floorAt(x, z) {
    if (!lip?.spire || !lip.orbR) return rootPos.y;
    const dx = x - lip.spireX, dz = z - lip.spireZ;
    return Math.min(rootPos.y, lip.orbY + orbTop(Math.hypot(dx, dz), Math.atan2(dz, dx), lip.orbR, lip.orbSeg));
  }
  // How far a planted foot has to come down off the level of the root so that its sole, moved
  // to `target` (its ankle), meets the ball of a spire under it, at the point that touches first.
  function orbDrop(leg, target) {
    pos(leg.end, _ankle);
    const lowY = soleLow(leg);
    let rise = -Infinity;
    for (const p of leg.rim) {
      v.copy(p).applyMatrix4(leg.end.matrixWorld);
      rise = Math.max(rise, floorAt(v.x + target.x - _ankle.x, v.z + target.z - _ankle.z) - rootPos.y - (v.y - lowY));
    }
    return rise > -Infinity ? rise : 0;
  }
  // how far the sole is above what is under it, at its closest (negative: into it)
  function soleGap(leg) {
    if (!lip?.spire || !lip.orbR) return soleLow(leg) - rootPos.y;
    let gap = Infinity;
    for (const p of leg.rim) {
      v.copy(p).applyMatrix4(leg.end.matrixWorld);
      gap = Math.min(gap, v.y - floorAt(v.x, v.z));
    }
    return gap < Infinity ? gap : soleLow(leg) - rootPos.y;
  }

  // Hold `target` at the spot where the limb was planted, as far as `limit` allows.
  // Only the components across `normal` are held.
  function hold(limb, target, on, w, limit, normal) {
    if (!on) { limb.planted = false; return; }
    if (!limb.planted) { limb.planted = true; limb.lock.copy(target); }
    t.copy(limb.lock).sub(target);
    t.addScaledVector(normal, -t.dot(normal));
    const l = t.length();
    if (l > limit) {
      t.multiplyScalar(limit / l);
      limb.lock.copy(target).add(t);
    }
    target.addScaledVector(t, w);
  }

  // how far the ball of a level-turned foot is ahead of its ankle with the heel lifted by `heel`
  const ballAhead = (leg, heel) => (leg.ball ? leg.ball[0] * Math.cos(heel) - leg.ball[1] * Math.sin(heel) : 0.1);

  // a point on the ledge the hero perches on: `side` toward box side 1, `over` past the lip, `high` above it
  function onLip(side, over, high, out) {
    let edge = lip.front - rootPos.dot(lipDir);
    if (lip.corner) { // the edges run back from the tip on both sides
      side += lip.tipSide - rootPos.dot(lipRight);
      edge -= Math.abs(side - (lip.tipSide - rootPos.dot(lipRight)));
    } else if (lip.spire) {
      side += lip.tipSide - rootPos.dot(lipRight);
    }
    return out.copy(rootPos).addScaledVector(lipDir, edge + over).addScaledVector(lipRight, side).addScaledVector(up, high);
  }

  // Standing: each foot stays exactly where it is planted. One that ended up out of place
  // (a stop mid-stride, a turn on the spot) is picked up and stepped home, one at a time.
  function standFoot(i, c, dt, S, low) {
    const leg = legs[i], other = legs[1 - i];
    const side = i === 0 ? -1 : 1;
    const [width, stagger, toeR, toeL] = c.stance;
    const perch = c.perch?.feet[i];
    const homeYaw = (perch ? Math.atan2(lipDir.x, lipDir.z) : Math.atan2(fwd.x, fwd.z)) + side * (perch ? perch[2] : i === 0 ? toeR : toeL);
    if (perch) {
      // the ball of the foot goes on the lip; the ankle stands behind it, by less the higher the heel
      const spread = lip.spire ? Math.min(perch[0] + 0.095, Math.max(0.105, lip.spireR * 0.62)) : perch[0] + 0.095;
      const over = lip.spire ? perch[1] * 0.5 - 0.075 : perch[1] - 0.075;
      onLip(side * spread * S, over * S, 0, leg.home);
      const back = ballAhead(leg, c.perch.heel[i]) * S;
      leg.home.x -= Math.sin(homeYaw) * back; leg.home.z -= Math.cos(homeYaw) * back;
    }
    else leg.home.copy(rootPos).addScaledVector(right, side * (width + 0.12 * c.crouch) * S).addScaledVector(fwd, (-side * (stagger + 0.12 * c.crouch) - 0.03) * S);
    if (!leg.standing) {
      leg.standing = true;
      leg.step = -1;
      // a foot still in the air comes straight down in place
      if (leg.planted && low < 0.05 * S) { leg.yaw = Math.atan2(fwd.x, fwd.z); } else { leg.lock.copy(leg.home); leg.yaw = homeYaw; }
      leg.planted = true;
    }
    // landing on a perch: straight onto the spot, following it until the body has stopped
    if (c.alighting) { leg.lock.copy(leg.home); leg.yaw = homeYaw; leg.step = -1; }
    const turn = Math.atan2(Math.sin(homeYaw - leg.yaw), Math.cos(homeYaw - leg.yaw));
    const off = Math.hypot(leg.home.x - leg.lock.x, leg.home.z - leg.lock.z);
    if (off > 0.7 * S) { leg.lock.copy(leg.home); leg.yaw = homeYaw; leg.step = -1; } // moved by something else
    else if (leg.step < 0 && c.settle && c.stand > 0.6 && other.step < 0 && (off > 0.05 * S || Math.abs(turn) > 0.35)) {
      leg.step = 0;
      leg.from.copy(leg.lock);
      leg.fromYaw = leg.yaw;
    }
    if (leg.step < 0) return 0;
    leg.step = Math.min(1, leg.step + dt / 0.3);
    const e = leg.step * leg.step * (3 - 2 * leg.step);
    leg.lock.lerpVectors(leg.from, leg.home, e);
    leg.yaw = leg.fromYaw + Math.atan2(Math.sin(homeYaw - leg.fromYaw), Math.cos(homeYaw - leg.fromYaw)) * e;
    const up01 = Math.sin(Math.PI * leg.step);
    if (leg.step >= 1) leg.step = -1;
    return up01 * (0.03 + 0.12 * leg.from.distanceTo(leg.home)) * S;
  }

  // Off the ground the toes carry on the line of a pointed foot. They trail it on a loose spring, so a kick
  // or a turn of the ankle runs out through the shoe instead of stopping at the ankle.
  function curlToes(leg, ankle, free, dt) {
    const want = free ? airToes * smooth(0.1, 0.8, ankle) : 0, w = free ? 15 : 26;
    leg.curlSpeed += ((want - leg.curl) * w * w - 2 * (free ? 0.4 : 0.9) * w * leg.curlSpeed) * dt;
    leg.curl = clamp(leg.curl + leg.curlSpeed * dt, -0.3, 0.85);
    leg.toeBone.quaternion.copy(leg.toeBind).multiply(_dq.setFromAxisAngle(leg.toeAxis, leg.curl));
  }

  // Fold the toes up where the pitched foot would push them through the ground.
  // They uncurl over a few frames once the foot leaves.
  function bendToes(leg, toeOff, dt, S) {
    if (!leg.toeBone) return;
    const ball = pos(leg.toeBone, _A);
    const tip = v.copy(leg.tip).applyMatrix4(leg.toeBone.matrixWorld);
    const floor = floorAt(tip.x, tip.z);
    leg.bend = (leg.bend ?? 0) * Math.exp(-dt * 16);
    if (tip.y >= floor && leg.bend < 0.01 && toeOff < 0.01) return;
    _dir.copy(tip).sub(ball);
    const len = _dir.length();
    const need = tip.y < floor ? Math.asin(clamp((floor + 0.004 * S - ball.y) / len, -1, 1)) - Math.asin(clamp(_dir.y / len, -1, 1)) : 0;
    // pushing off, the toes trail near level even when the leg is too short to hold the ground
    const pitch = Math.asin(clamp(-_dir.y / len, -1, 1)) - Math.asin(clamp(-leg.droop, -1, 1));
    leg.bend = clamp(Math.max(leg.bend, need, toeOff * clamp(pitch - 0.3, 0, 0.7)), 0, 1.05);
    _pole.set(-_dir.z, 0, _dir.x).normalize(); // horizontal axis; + lifts the tip
    rotateWorld(leg.toeBone, _dq.setFromAxisAngle(_pole, leg.bend));
  }

  function feetOnGround(c, dt, S) {
    let need = 0;
    for (let i = 0; i < 2; i++) {
      const leg = legs[i];
      // Foot contacts are world-space. Transport both ends of a stance
      // adjustment with the car so the shoes don't walk in place.
      if (c.platform && leg.planted) {
        leg.lock.x += c.platform.dx;
        leg.lock.z += c.platform.dz;
        leg.from.x += c.platform.dx;
        leg.from.z += c.platform.dz;
      }
      let w = c.feet[i];
      // flatten the sole toward the ground, then find where the ankle has to be
      quat(leg.end, q);
      let lift = 0;
      const standing = c.stance && c.stand > 0.05;
      if (standing) lift = standFoot(i, c, dt, S, soleLow(leg) - rootPos.y);
      else { leg.standing = false; leg.step = -1; }
      if (w > 0) {
        _wq.multiplyQuaternions(yawQ, leg.flat);
        if (standing) _wq.slerp(_dq.setFromAxisAngle(up, leg.yaw).multiply(leg.flat), c.stand);
        leg.heel = (leg.heel ?? 0) + ((c.perch ? c.perch.heel[i] + c.perchHeel : 0) - (leg.heel ?? 0)) * (1 - Math.exp(-dt * 9));
        if (leg.heel > 0.01) { // up on the ball of the foot
          const yaw = standing ? leg.yaw : Math.atan2(fwd.x, fwd.z);
          _wq.premultiply(_dq.setFromAxisAngle(_pole.set(Math.cos(yaw), 0, -Math.sin(yaw)), leg.heel));
        }
        if (c.sit) { // turned out, perhaps up on the ball
          const yaw = (i === 0 ? -1 : 1) * c.sit.feet[i][2];
          _wq.premultiply(_dq.setFromAxisAngle(up, yaw));
          _wq.premultiply(_dq.setFromAxisAngle(_pole.copy(right).applyAxisAngle(up, yaw), c.sit.heel[i]));
        }
        q.slerp(_wq, w * (c.flat[i] ?? 1));
        setWorldQuat(leg.end, q);
      }
      const low = soleLow(leg) - rootPos.y;
      const target = leg.target ??= new THREE.Vector3();
      pos(leg.end, target);
      if (c.sit) {
        const [x, z] = c.sit.feet[i];
        v.copy(rootPos).addScaledVector(right, (i === 0 ? -x : x) * S).addScaledVector(fwd, z * S);
        target.x += (v.x - target.x) * c.sit.w;
        target.z += (v.z - target.z) * c.sit.w;
        // the ball stays where it is as the heel comes up
        if (leg.ball) target.addScaledVector(fwd, (leg.ball[0] * (1 - Math.cos(c.sit.heel[i])) + leg.ball[1] * Math.sin(c.sit.heel[i])) * S);
      }
      const hip = pos(leg.upper, _A);
      const L = leg.len * S * 0.995;
      // a planted foot that would need a very long leg is not on the ground yet
      t.copy(target); t.y -= low;
      w *= 1 - smooth(0.05 * S, 0.14 * S, t.distanceTo(hip) - L);
      if (w > 0) target.y -= low > 0 ? low * w : 0;
      const clear = c.clear[i] * S * (1 - w);
      if (low < clear) target.y += clear - low;
      if (c.sit) target.y += c.sit.lift[i] * S;
      if (standing) {
        target.x += (leg.lock.x - target.x) * c.stand;
        target.z += (leg.lock.z - target.z) * c.stand;
        if (c.perch) { // the heel rises and sinks about the ball, which stays where it is
          const slip = (ballAhead(leg, c.perch.heel[i]) - ballAhead(leg, leg.heel)) * S * c.stand;
          target.x += Math.sin(leg.yaw) * slip; target.z += Math.cos(leg.yaw) * slip;
        }
        // on a spire the whole underside of the foot meets the ball, so the pad for the sole proxies is not needed
        if (c.perch && lip?.spire && lip.orbR) target.y += lift + orbDrop(leg, target) * c.stand;
        else target.y += lift + (c.perch?.solePad ?? 0) * S;
      } else hold(leg, target, !c.seated && w > 0.05, w, 0.3 * S, up);
      leg.w = w;
      if (!c.seated && w > 0.3) {
        const flat = Math.hypot(target.x - hip.x, target.z - hip.z);
        const top = Math.sqrt(Math.max(0, L * L - flat * flat));
        need = Math.max(need, (hip.y - target.y - top) * w);
      }
      leg.q = (leg.q ??= new THREE.Quaternion()).copy(q);
    }
    // a hand that holds the lip draws the body down until the arm reaches
    for (let i = 0; i < 2; i++) {
      const h = c.hands[i];
      if (h.kind === 'touch' && arms[i].sink) need = Math.max(need, arms[i].sink * h.w); // reaching down a spire's ball
      if (h.kind !== 'lip') continue;
      const wrist = lipHold(i, h, S, _C), shoulder = pos(arms[i].upper, _A);
      const flat = Math.hypot(wrist.x - shoulder.x, wrist.z - shoulder.z), L = arms[i].len * S * 0.985;
      need = Math.max(need, (shoulder.y - wrist.y - Math.sqrt(Math.max(0, L * L - flat * flat))) * h.w);
    }
    need = Math.min(need, 0.14 * S);
    drop += (need - drop) * (1 - Math.exp(-dt * 25));
    if (drop > 1e-4) hipRoot.lower(drop / S);
    for (const leg of legs) {
      // knees over the toes, opening wide in a deep crouch
      hint.copy(fwd).addScaledVector(right, (leg === legs[0] ? -1 : 1) * (0.25 + (c.perch ? 14 : 6) * c.crouch));
      if (c.perch) hint.copy(lipDir).addScaledVector(up, 1.5)
        .addScaledVector(lipRight, (leg === legs[0] ? -1 : 1) * c.perch.open * 1.1);
      if (c.sit) hint.copy(fwd).add(up).addScaledVector(right, (leg === legs[0] ? -1 : 1) * c.sit.knee);
      const guided = c.perch ? c.stand : c.sit ? c.sit.w : 0;
      solveLimb(leg, leg.target, hint, null, guided);
      if (guided > 0) alignHinge(leg, 1, guided);
      setWorldQuat(leg.end, leg.q);
      bendToes(leg, c.toeOff[legs.indexOf(leg)], dt, S);
    }
  }

  // Per-limb surface basis (falls back to shared wall basis on flat walls; conforms each
  // palm/foot flush to its own face when straddling a 90° building corner).
  function setLimbWallBasis(limb) {
    if (limb?.normal && limb.normal.lengthSq() > 0.5) {
      limbInto.copy(limb.normal).negate();
      limbRight.set(limbInto.z, 0, -limbInto.x);
      if (limbRight.lengthSq() > 1e-4) limbRight.normalize();
      else limbRight.copy(wallRight);
      limbRightR.copy(limbRight).multiplyScalar(wallCr).addScaledVector(up, wallSr);
      limbUpR.copy(up).multiplyScalar(wallCr).addScaledVector(limbRight, -wallSr);
    } else {
      limbInto.copy(wallInto);
      limbRight.copy(wallRight);
      limbRightR.copy(wallRightR);
      limbUpR.copy(wallUpR);
    }
  }

  // t = what moves a palm or toe at `from` onto its hold, or `off` metres in front of it
  function onWall(from, limb, off, surfInto = wallInto) {
    t.copy(limb.point).addScaledVector(surfInto, -off).sub(from);
  }

  // Dorsiflex the toe bone flush against a vertical/side wall plane so toes bend cleanly on the ball of the foot.
  function bendToesWall(leg, surfPoint, surfInto, pushOff, dt, S) {
    if (!leg.toeBone) return;
    const ball = pos(leg.toeBone, _A);
    const tip = v.copy(leg.tip).applyMatrix4(leg.toeBone.matrixWorld);
    leg.bend = (leg.bend ?? 0) * Math.exp(-dt * 16);
    _dir.copy(tip).sub(ball);
    const len = _dir.length();
    if (len < 1e-4) return;
    const ballDepth = _B.copy(ball).sub(surfPoint).dot(surfInto); // <= 0 when ball is outside the wall
    const tipDepth = _B.copy(tip).sub(surfPoint).dot(surfInto); // > 0 when toe tip pushes into the wall
    if (tipDepth <= 0 && leg.bend < 0.01 && pushOff < 0.05) return;
    const curAng = Math.asin(clamp(_dir.dot(surfInto) / len, -1, 1));
    const wantAng = Math.asin(clamp((-ballDepth - 0.004 * S) / len, -1, 1));
    const need = tipDepth > 0 ? clamp(curAng - wantAng, 0, 1.18) : 0;
    leg.bend = clamp(Math.max(leg.bend, need, pushOff * 0.65), 0, 1.18);
    _B.copy(surfInto).negate(); // out of the wall
    _pole.crossVectors(_dir, _B);
    if (_pole.lengthSq() < 1e-6) return;
    _pole.normalize();
    rotateWorld(leg.toeBone, _dq.setFromAxisAngle(_pole, leg.bend));
    // the toe box is thick: fold on until its nose is out of the wall as well
    for (let round = 0; round < 3; round++) {
      let deep = 0;
      for (const cap of leg.caps) deep = Math.max(deep, _C.copy(cap).applyMatrix4(leg.toeBone.matrixWorld).sub(surfPoint).dot(surfInto));
      const more = Math.min((deep - 0.004 * S) / len, 1.18 - leg.bend);
      if (more < 0.005) break;
      leg.bend += more;
      rotateWorld(leg.toeBone, _dq.setFromAxisAngle(_pole, more));
    }
  }

  function feetOnWall(c, dt, S) {
    for (let i = 0; i < 2; i++) {
      const leg = legs[i];
      pos(leg.end, _C); quat(leg.end, keep);
      const out = i === 0 ? -1 : 1, limb = rig.gait.limbs[2 + i], w = c.w * limb.grip;
      setLimbWallBasis(limb);
      const lift = c.footLift[i];
      const r = clamp(limb.reach, -1, 1);
      // Sleek ball-of-foot / tiptoe contact: heels lifted ~60-70° off the wall (never flat-footed),
      // toe box folds flat against the facade via bendToesWall.
      const toePoint = 0.44 + 0.30 * (c.pointToe ?? 0);
      _B.copy(limbInto).multiplyScalar(0.86 - 0.10 * r - 0.24 * lift)
        .addScaledVector(limbUpR, 0.40 + 0.14 * r - toePoint * lift)
        .addScaledVector(limbRightR, 0.14 * out)
        .normalize();
      _A.copy(limbUpR).multiplyScalar(0.84).addScaledVector(limbInto, -0.52);
      _A.addScaledVector(_B, -_A.dot(_B)).normalize();
      q.setFromRotationMatrix(footBasis.makeBasis(v.crossVectors(_A, _B), _A, _B)).multiply(leg.flat);
      setWorldQuat(leg.end, keep.slerp(q, w));
      const target = leg.target ??= new THREE.Vector3();
      v.copy(leg.roll ? leg.roll[1] : leg.toe).applyMatrix4(leg.end.matrixWorld);
      onWall(v, limb, (0.036 + 0.10 * lift) * S, limbInto);
      target.copy(_C).addScaledVector(t, w);
      // Sleek prowling knee clearance: anatomically forward, angled cleanly outward beside the ribs
      // so knees glide along the facade without clipping into the glass when the chest hugs close.
      hint.copy(limbInto).multiplyScalar(0.45)
        .addScaledVector(limbUpR, 0.95)
        .addScaledVector(limbRightR, out * (c.kneeOut ?? 0.92));
      wallGuard.point = limb.point;
      wallGuard.into = limbInto;
      wgOut.copy(limbRightR).multiplyScalar(out);
      wallGuard.pad = 0.095 * S;
      wallGuard.minInto = -0.10;
      solveLimb(leg, target, hint, w > 0.1 ? wallGuard : null, 0.65 * w);
      alignHinge(leg, 1, w);
      setWorldQuat(leg.end, keep);
      if (w > 0.1) {
        const pushOff = (0.55 + 0.45 * clamp(-r, 0, 1)) * (1 - lift);
        bendToesWall(leg, limb.point, limbInto, pushOff * w, dt, S);
      }
    }
  }

  // Upright wall-run foot contact: plants stance boots onto the vertical or side facade and
  // keeps swinging knees/feet clear of the wall surface.
  function feetOnWallRun(c, dt, S) {
    const sideRun = c.wallRunSide !== 0;
    if (sideRun) {
      into.copy(right).multiplyScalar(c.wallRunSide);
      runDir.copy(fwd); // toes run forward along the wall
    } else {
      into.copy(wallInto);
      runDir.copy(up); // toes sprint straight up the facade
    }
    const surfDist = WALL * S;
    for (let i = 0; i < 2; i++) {
      const leg = legs[i];
      const out = i === 0 ? -1 : 1;
      const w = c.feet[i] * c.w;
      quat(leg.end, keep);
      if (w > 0.01) {
        _B.copy(runDir).addScaledVector(into, 0.36 * (c.toeOff[i] ?? 0)).normalize();
        _A.copy(into).negate();
        _A.addScaledVector(_B, -_A.dot(_B)).normalize();
        q.setFromRotationMatrix(footBasis.makeBasis(v.crossVectors(_A, _B), _A, _B)).multiply(leg.flat);
        keep.slerp(q, w * (c.flat[i] ?? 1));
        setWorldQuat(leg.end, keep);
      }
      let deep = -Infinity;
      for (const p of leg.roll ?? leg.sole) {
        const d = v.copy(p).applyMatrix4(leg.end.matrixWorld).sub(rootPos).dot(into) - surfDist;
        if (d > deep) deep = d;
      }
      const target = leg.target ??= new THREE.Vector3();
      pos(leg.end, target);
      if (w > 0.01) target.addScaledVector(into, -deep * w);
      const clear = c.clear[i] * S * (1 - w);
      if (deep > -clear) target.addScaledVector(into, -(deep + clear));
      hold(leg, target, w > 0.05, w, 0.30 * S, into);
      if (sideRun) {
        hint.copy(fwd).addScaledVector(into, -0.7).addScaledVector(right, out * 0.25);
      } else {
        hint.copy(up).multiplyScalar(2.2).addScaledVector(into, 0.9).addScaledVector(wallRight, out * 0.25);
      }
      solveLimb(leg, target, hint);
      setWorldQuat(leg.end, keep);
      if (w > 0.1) {
        t.copy(rootPos).addScaledVector(into, surfDist);
        bendToesWall(leg, t, into, (c.toeOff[i] ?? 0) * w, dt, S);
      }
    }
  }

  // Upside down the web runs from the hands straight to its anchor, close in front of the body. `lineUp` points along
  // it toward the feet, lineSide toward box side 1 and lineFwd away from the body.
  const lineAt = new THREE.Vector3(), lineUp = new THREE.Vector3(), lineSide = new THREE.Vector3(), lineFwd = new THREE.Vector3();
  const lineSpot = new THREE.Vector3(), lineFrom = new THREE.Vector3(), lineAcross = new THREE.Vector3();
  const tail = new THREE.Vector3(), _tailM = new THREE.Matrix4(); // where the web ends, in the root's frame
  let lineGrip = 0; // the height up the upright body of lineAt
  function findLine(c) {
    const { grip } = c.hang;
    lineGrip = (grip[0] + grip[1]) / 2;
    lineAt.set(0, lineGrip, HANG_LINE).applyMatrix4(g.matrixWorld);
    lineUp.set(0, -1, 0).transformDirection(g.matrixWorld);
    if (c.hangAnchor) lineUp.lerp(v.copy(c.hangAnchor).sub(lineAt).normalize(), c.hangW).normalize();
    lineFwd.set(0, 0, 1).transformDirection(g.matrixWorld).projectOnPlane(lineUp).normalize();
    lineSide.crossVectors(lineFwd, lineUp).normalize(); // the body is head down, so this is still its box side 1
  }
  const onLine = (height, S, out) => out.copy(lineAt).addScaledVector(lineUp, (lineGrip - height) * S);
  // [away from the body's middle, along the line, away from the body] in world space
  const inLine = (a, side, out) => out.copy(lineSide).multiplyScalar(a[0] * side).addScaledVector(lineUp, a[1]).addScaledVector(lineFwd, a[2]);

  // The feet that hold the line lie against it, skin on silk, each from its own side (HANGS).
  function feetOnLine(c, S) {
    const r = c.lineRadius * S;
    for (let i = 0; i < 2; i++) {
      const leg = legs[i], hold = c.hang.feet[i], side = i === 0 ? -1 : 1;
      if (!hold || c.hangW <= 0) { leg.lineOff = null; continue; }
      pos(leg.end, webFrom); quat(leg.end, keep);
      inLine(hold.toes, side, _B).normalize();
      inLine(hold.top, side, _A).projectOnPlane(_B).normalize();
      q.setFromRotationMatrix(footBasis.makeBasis(v.crossVectors(_A, _B), _A, _B)).multiply(leg.flat);
      keep.slerp(q, c.hangW);
      inLine(hold.from, side, lineFrom).normalize();
      lineAcross.crossVectors(lineFrom, lineUp).normalize();
      onLine(hold.at, S, lineSpot);
      leg.lineOff ??= 0.08 * S;
      const target = leg.target ??= new THREE.Vector3();
      // the skin's distance settles in a frame or two and then follows the sway
      for (let round = 0; round < 3; round++) {
        target.copy(lineSpot).add(inLine(hold.ankle, side, v).multiplyScalar(S)).addScaledVector(lineFrom, leg.lineOff);
        target.lerpVectors(webFrom, target, c.hangW);
        solveLimb(leg, target, inLine(hold.knee, side, hint), null, c.hangW);
        alignHinge(leg, 1, c.hangW);
        setWorldQuat(leg.end, keep);
        let short = -Infinity;
        for (const point of leg.skin) {
          v.copy(lineSpot).negate();
          for (const { bone, p, w } of point) v.addScaledVector(_A.copy(p).applyMatrix4(bone.matrixWorld), w);
          // wide enough that a thin line finds skin between the points it is known at
          if (Math.abs(v.dot(lineAcross)) < Math.max(r, 0.013 * S)) short = Math.max(short, r - v.dot(lineFrom));
        }
        if (short === -Infinity) break; // still on the way there
        leg.lineOff = clamp(leg.lineOff + short * smooth(0.8, 1, c.hangW), 0, 0.2 * S);
      }
    }
  }

  // A fist pulling on the line, thumb toward the head, the arm reaching along the web toward the anchor. The hand may
  // turn about the line, so it carries on from the forearm.
  function handOnLine(arm, i, h, S) {
    const side = i === 0 ? -1 : 1, hold = arm.hand.onBar(h.radius, h.across);
    pos(arm.end, webFrom); quat(arm.end, webTurn);
    const wrist = arm.target ??= new THREE.Vector3();
    onLine(h.at, S, lineSpot);
    inLine([1, 0, -0.35], side, hint); // elbows out
    into.copy(lineSpot).sub(pos(arm.upper, _A));
    for (let round = 0; round < 4; round++) {
      into.projectOnPlane(lineUp).normalize(); // from the elbow to the line
      v.crossVectors(into, lineUp).multiplyScalar(-arm.hand.outward);
      palmToSurface(hold, v, into, q);
      wrist.copy(lineSpot).sub(_A.copy(hold.centre).multiplyScalar(S).applyQuaternion(q));
      wrist.lerpVectors(webFrom, wrist, h.w);
      solveLimb(arm, wrist, hint, null, h.w);
      into.copy(pos(arm.end, _A)).sub(pos(arm.lower, _B));
    }
    setWorldQuat(arm.end, keep.copy(webTurn).slerp(q, h.w));
    alignContactArm(arm, h.w, hint);
  }

  // Swinging arm: shoulder, wrist and web in one line, elbow out to the side, palm on the line.
  // Copying the box rig alone leaves the forearm off the line, and unwringShoulders() carries the
  // palm part of the way round to face off it, so the forearm and wrist turn back here.
  function armOnWeb(arm, i, c, dt, S) {
    const on = c.webHand === i;
    arm.web += ((on ? 1 : 0) - arm.web) * (1 - Math.exp(-dt * 15));
    if (arm.web < 0.01) { arm.web = arm.webRoll = arm.foreRoll = 0; return; }
    const w = arm.web, out = i === 0 ? -1 : 1;
    const shoulder = pos(arm.upper, webFrom);
    if (on) arm.webDir.copy(c.webAnchor).sub(shoulder).normalize();
    const dir = arm.webDir;

    const wrist = arm.target ??= new THREE.Vector3();
    pos(arm.end, wrist);
    const reach = Math.min(wrist.distanceTo(shoulder), arm.len * S * 0.99);
    wrist.sub(shoulder).normalize().lerp(dir, w).normalize().multiplyScalar(reach).add(shoulder);
    hint.copy(right).multiplyScalar(out).addScaledVector(back, 0.6).multiplyScalar(8 * w);
    solveLimb(arm, wrist, hint);

    // fingers along the line and a little forward of it, palm between the midline and straight ahead
    v.copy(fwd).addScaledVector(dir, -fwd.dot(dir));
    if (v.lengthSq() < 1e-4) v.copy(up).negate().addScaledVector(dir, up.dot(dir));
    v.normalize();
    into.crossVectors(dir, v).multiplyScalar(-out);
    webAlong.copy(dir).addScaledVector(v, WEB_TILT);
    into.multiplyScalar(Math.cos(WEB_PALM)).addScaledVector(v, Math.sin(WEB_PALM));
    into.addScaledVector(webAlong, -into.dot(webAlong) / webAlong.lengthSq()).normalize();
    palmToSurface(arm.hand, into, webAlong, q);

    // how far the hand has to roll about the forearm to get there
    quat(arm.end, keep);
    webAxis.copy(pos(arm.end, _C)).sub(pos(arm.lower, _B)).normalize();
    webTurn.copy(keep).invert().premultiply(q);
    const roll = 2 * Math.atan2(_A.set(webTurn.x, webTurn.y, webTurn.z).dot(webAxis), webTurn.w);
    arm.webRoll = nearTurn(roll, arm.webRoll, w);
    // The forearm's share is measured from the pose its skin was painted in. A share of the roll alone
    // would depend on which way round the roll was read, and could turn the suit's panels inside out.
    const fore = twistAbout(arm.foreAxis, _wq.copy(arm.lower.quaternion).multiply(arm.lowerPainted));
    const wrist0 = twistAbout(arm.foreAxis, _wq.copy(arm.end.quaternion).multiply(arm.endPainted));
    const total = out * (wrapPi(out * (fore + wrist0 + roll) - WEB_TWIST) + WEB_TWIST);
    arm.foreRoll = nearTurn(total * WEB_FOREARM - fore, arm.foreRoll, w);
    rotateWorld(arm.lower, webTurn.setFromAxisAngle(webAxis, arm.foreRoll * w));
    // the wrist makes up the rest
    keep.premultiply(webTurn.setFromAxisAngle(webAxis, arm.webRoll * w));
    webTurn.setFromAxisAngle(webAxis, arm.webRoll * (w - 1)).multiply(q);
    setWorldQuat(arm.end, keep.slerp(webTurn, w));
  }

  // Palm heel on the stone, knuckles on the lip, fingers down the face of the wall: leaves the
  // hand's heading in v, the way the palm faces in `into` and where the wrist goes in `out`.
  function lipHold(i, h, S, out) {
    const side = i === 0 ? -1 : 1, slope = 0.32;
    v.copy(lipDir).addScaledVector(lipRight, side * 0.12).normalize();
    into.copy(up).multiplyScalar(-Math.cos(slope)).addScaledVector(v, -Math.sin(slope));
    v.multiplyScalar(Math.cos(slope)).addScaledVector(up, -Math.sin(slope));
    return onLip(side * h.at * S, 0.012 * S, HAND_PAD * S, out).addScaledVector(v, -arms[i].knuckle * S);
  }

  // Where the wrist goes to hold the post, bar or car; leaves the palm's directions in `into` and `v`,
  // and for a bar the hand's whole turn in `q`.
  function streetGrip(arm, i, h, S) {
    const side = i === 0 ? -1 : 1;
    t.copy(h.at);
    if (h.kind === 'post') {
      // The arm reaches out to the post with its thumb up, so the palm lies against the near face looking ahead.
      v.subVectors(t, rootPos).setY(0).normalize();
      into.copy(fwd).addScaledVector(v, -fwd.dot(v)).normalize();
      _A.copy(v);
      v.addScaledVector(into, -0.2).add(up).normalize();
      into.addScaledVector(_A, 0.2).addScaledVector(up, -0.5);
      into.addScaledVector(v, -into.dot(v)).normalize();
      t.addScaledVector(into, -0.085);
    } else {
      into.copy(up).negate();
      v.copy(fwd);
      if (h.kind === 'bar') {
        if (h.turns) t.addScaledVector(h.along?.dot(right) > 0.5 ? h.along : right, side * gripHalf * S); // a banked bar, once he faces across it
        else t.x += side * gripHalf * S * Math.sign(fwd.z || 1);
        // Hanging by the fingers: palms forward, hands in line with the arms, all turning with the body.
        // The bar lies in the fingers, so the hand tips forward over it and the wrist hangs close to under it.
        into.copy(fwd).addScaledVector(up, -BAR_TIP).normalize().applyAxisAngle(right, g.rotation.x);
        v.copy(up).addScaledVector(fwd, BAR_TIP).normalize().applyAxisAngle(right, g.rotation.x);
        const hold = arm.hand.onBar(h.radius);
        palmToSurface(hold, into, v, q);
        return t.sub(_A.copy(hold.centre).multiplyScalar(S).applyQuaternion(q));
      } else t.addScaledVector(right, side * 0.18);
    }
    return t.addScaledVector(into, -HAND_PAD * S).addScaledVector(v, -arm.knuckle * S);
  }

  // Arms differ in length between the models, so each body hangs as far from the bar as its own arms let it.
  const hangDown = new THREE.Vector3();
  function hangFromBar(c, S) {
    if (c.hands[0].kind !== 'bar' && c.hands[1].kind !== 'bar') return;
    hangDown.set(0, -1, 0).applyQuaternion(g.quaternion).applyQuaternion(quat(g.parent ?? g, _wq));
    if (c.pull) {
      v.set(0, 0, -PULL_BACK * c.pull).applyQuaternion(g.quaternion);
      hipRoot.shift(v.x, v.y, v.z);
    }
    let slack = 0, held = 0;
    for (let i = 0; i < 2; i++) {
      const { w } = c.hands[i];
      if (w <= 0) continue;
      const d = streetGrip(arms[i], i, c.hands[i], S).sub(pos(arms[i].upper, _A));
      const along = d.dot(hangDown), length = arms[i].len * S * (0.98 - PULL_UP * c.pull);
      held += w;
      slack += w * (along + Math.sqrt(Math.max(0, length * length - d.lengthSq() + along * along)));
    }
    slack = clamp(slack / held / S, -0.4 - 0.5 * c.pull, 0.4) * Math.max(c.hands[0].w, c.hands[1].w);
    v.set(0, -slack, 0).applyQuaternion(g.quaternion);
    hipRoot.shift(v.x, v.y, v.z);
  }

  function handOnStreet(arm, i, h, S) {
    const side = i === 0 ? -1 : 1;
    streetGrip(arm, i, h, S);
    if (h.kind !== 'bar') palmToSurface(arm.hand, into, v, q);
    quat(arm.end, keep).slerp(q, h.w);
    const wrist = arm.target ??= new THREE.Vector3();
    wrist.lerpVectors(pos(arm.end, _C), t, h.w);
    hint.copy(back).addScaledVector(right, side * 0.6);
    if (h.kind === 'post') hint.copy(up).negate().addScaledVector(back, 0.3); // the elbow hangs under the hand
    // Palms forward on a bar, the elbows point out to the sides and only a little back.
    if (h.kind === 'bar') hint.copy(right).multiplyScalar(side).addScaledVector(back, 0.2)
      // pulled up, they come down under the hands
      .multiplyScalar(1 - 0.6 * rig.contact.pull).addScaledVector(up, -rig.contact.pull).applyAxisAngle(right, g.rotation.x);
    solveLimb(arm, wrist, hint, null, h.kind === 'bar' ? h.w : 0);
    setWorldQuat(arm.end, keep);
    if (h.kind === 'bar') alignContactArm(arm, h.w, hint); // nearly straight, so the skin has to be told which way they point
  }

  // The hand stays put while the body sways and leans over it.
  function handOnLip(arm, i, h, S) {
    const out = i === 0 ? -1 : 1;
    quat(arm.end, keep);
    lipHold(i, h, S, t);
    palmToSurface(arm.hand, into, v, q);
    keep.slerp(q, h.w);
    const wrist = arm.target ??= new THREE.Vector3();
    wrist.lerpVectors(pos(arm.end, _C), t, h.w);
    hint.copy(lipDir).multiplyScalar(-0.6).addScaledVector(lipRight, out * 0.9);
    solveLimb(arm, wrist, hint);
    setWorldQuat(arm.end, keep);
  }

  // the arm hangs down in front, its fingertips resting on the stone
  function handTrailing(arm, i, h, S) {
    const out = i === 0 ? -1 : 1;
    quat(arm.end, keep);
    v.copy(up).negate().addScaledVector(lipDir, 0.45).normalize(); // fingers down and a little forward
    into.copy(lipDir).negate().addScaledVector(lipRight, -out * 0.3).normalize();
    palmToSurface(arm.hand, into, v, q);
    keep.slerp(q, h.w);
    const wrist = arm.target ??= new THREE.Vector3();
    // Rotate the curled fingertip into the intended wrist orientation.
    _dir.copy(arm.tip).applyMatrix4(arm.tipBone.matrixWorld).sub(pos(arm.end, _C))
      .applyQuaternion(quat(arm.end, _dq).invert()).applyQuaternion(keep);
    onLip(out * h.at[0] * S, h.at[1] * S, 0.004 * S, t);
    if (lip.spire) { // onto the curve of the finial
      const floor = floorAt(t.x, t.z);
      if (floor > -Infinity) t.y = floor + 0.004 * S;
    }
    t.sub(_dir);
    // further down than the arm reaches: the body sinks toward it over the next frames (feetOnGround)
    const over = lip.spire ? t.distanceTo(pos(arm.upper, _A)) - arm.len * S * 0.985 : -Infinity;
    arm.sink = clamp((arm.sink ?? 0) + over * 0.5, 0, 0.1 * S);
    wrist.lerpVectors(pos(arm.end, _C), t, h.w);
    hint.copy(lipDir).multiplyScalar(-0.5).addScaledVector(lipRight, out * 0.7);
    solveLimb(arm, wrist, hint);
    setWorldQuat(arm.end, keep);
    if (lip.spire) { // the fingertips came to rest over another part of the curve: take them down onto it
      const tip = v.copy(arm.tip).applyMatrix4(arm.tipBone.matrixWorld), floor = floorAt(tip.x, tip.z);
      if (floor > -Infinity) {
        wrist.y -= (tip.y - floor - 0.004 * S) * h.w;
        solveLimb(arm, wrist, hint);
        setWorldQuat(arm.end, keep);
      }
    }
  }

  // The hand carries on from the forearm and only its weight bends the wrist, by `droop` rad, with
  // the fingers falling `inward` rad toward the other hand. Cocked outward, a resting hand looks tense.
  function limpHand(arm, i, h, [droop, inward]) {
    quat(arm.end, keep);
    limpFore.copy(pos(arm.end, _C)).sub(pos(arm.lower, _B)).normalize();
    into.copy(up).negate().addScaledVector(limpFore, up.dot(limpFore)).normalize(); // straight down, seen from the forearm
    v.copy(limpFore).multiplyScalar(Math.cos(droop)).addScaledVector(into, Math.sin(droop));
    into.multiplyScalar(Math.cos(droop)).addScaledVector(limpFore, -Math.sin(droop));
    into.addScaledVector(right, (i === 0 ? 1 : -1) * LIMP_ROLL);
    into.addScaledVector(v, -into.dot(v)).normalize();
    v.applyAxisAngle(into, (i === 0 ? -1 : 1) * inward);
    palmToSurface(arm.hand, into, v, q);
    setWorldQuat(arm.end, keep.slerp(q, h.w));
  }

  // Where one of the resting places of pewSit.js has the palm, and how it turns the hand.
  const _spot = new THREE.Vector3(), _dirs = new THREE.Vector3(), _tilt = new THREE.Quaternion();
  function seatDir([x, y, z], out, to) {
    return to.copy(right).multiplyScalar(x * out).addScaledVector(up, y).addScaledVector(fwd, z);
  }
  function sitSpot(place, i, S, to) {
    const out = i === 0 ? -1 : 1;
    if (place.on === 'thigh') {
      const leg = legs[i];
      to.lerpVectors(pos(leg.upper, _A), pos(leg.lower, _B), place.f);
      to.addScaledVector(up, leg.front * S);
    } else if (place.on === 'knees') to.addVectors(pos(legs[0].lower, _A), pos(legs[1].lower, _B)).multiplyScalar(0.5);
    else if (place.on === 'head') to.copy(headCenter).applyMatrix4(headBone.matrixWorld);
    else if (place.on === 'hand') sitSpot(rig.contact.sit.hands[1 - i].to, 1 - i, S, to);
    else to.copy(rootPos);
    return to.addScaledVector(seatDir(place.p, out, _dirs), S);
  }
  const sitTurn = (place, i, to) => {
    const out = i === 0 ? -1 : 1;
    seatDir(place.into, out, into).normalize(); seatDir(place.along, out, v);
    if (place.on === 'thigh' && place.f < 1) { // flat on the slope of the leg
      _dirs.subVectors(pos(legs[i].lower, _B), pos(legs[i].upper, _A)).projectOnPlane(right).normalize();
      _tilt.setFromUnitVectors(fwd, _dirs);
      into.applyQuaternion(_tilt); v.applyQuaternion(_tilt);
    }
    return palmToSurface(arms[i].hand, into, v, to);
  };
  const _spot2 = new THREE.Vector3(), _turn2 = new THREE.Quaternion();
  function handAtRest(arm, i, h, S) {
    const { from, to, k } = rig.contact.sit.hands[i], out = i === 0 ? -1 : 1;
    sitSpot(from, i, S, _spot);
    sitTurn(from, i, q);
    seatDir(from.elbow, out, hint);
    if (k > 0) {
      _spot.lerp(sitSpot(to, i, S, _spot2), k).addScaledVector(up, 0.16 * k * (1 - k) * S).addScaledVector(fwd, 0.4 * k * (1 - k) * S);
      if (to.on === 'seat' || to.on === 'head') _spot.addScaledVector(right, out * 0.9 * k * (1 - k) * S); // round the side, not through the ribs
      q.slerp(sitTurn(to, i, _turn2), k);
      hint.lerp(seatDir(to.elbow, out, v), k);
    }
    keep.copy(quat(arm.end, keep)).slerp(q, h.w);
    // from the palm back to the wrist
    _spot.addScaledVector(v.copy(arm.hand.along).applyQuaternion(keep), -arm.palmLen * S)
      .addScaledVector(v.copy(arm.hand.palm).applyQuaternion(keep), -HAND_PAD * S);
    const wrist = arm.target ??= new THREE.Vector3();
    wrist.lerpVectors(pos(arm.end, _C), _spot, h.w);
    solveLimb(arm, wrist, hint, null, h.w);
    setWorldQuat(arm.end, keep);
  }

  // forearm laid over a knee, the hand hanging off the far side of it
  function handOnKnee(arm, i, h, S) {
    quat(arm.end, keep);
    into.copy(fwd).multiplyScalar(-0.9).addScaledVector(up, -0.4).normalize();
    v.copy(fwd).multiplyScalar(0.5).addScaledVector(up, -0.85);
    palmToSurface(arm.hand, into, v, q);
    keep.slerp(q, h.w);
    const wrist = arm.target ??= new THREE.Vector3();
    v.copy(pos(legs[h.at].lower, _A)).addScaledVector(up, 0.085 * S).addScaledVector(fwd, (rig.contact.perch.kneeReach ?? 0.035) * S)
      .addScaledVector(right, (i === 0 ? 1 : -1) * 0.05 * S);
    wrist.lerpVectors(pos(arm.end, _C), v, h.w);
    const drop = rig.contact.perch.elbowDrop ?? 0;
    hint.copy(back).addScaledVector(right, (i === 0 ? -1 : 1) * 0.8).addScaledVector(up, -drop);
    solveLimb(arm, wrist, hint, null, h.w * drop);
    if (rig.contact.perch.limp) limpHand(arm, i, h, rig.contact.perch.limp);
    else setWorldQuat(arm.end, keep);
  }

  function refreshVolumes(S) {
    for (const o of vols) {
      quat(o.bone, q);
      pos(o.bone, o.p);
      o.a.copy(o.axis).applyQuaternion(q);
      o.p.addScaledVector(o.a, -o.below * S);
      o.x.copy(o.xA).applyQuaternion(q);
      o.z.copy(o.zA).applyQuaternion(q);
    }
  }

  // add to `push` whatever it takes to bring point p (already offset by push) out of the body
  function pushOut(p, pad, S) {
    for (const o of vols) {
      _C.copy(p).add(push).sub(o.p);
      const s = (_C.dot(o.a) / (o.len * S)) * BINS - 0.5;
      const i = clamp(Math.round(s), 0, BINS - 1);
      const sl = o.slices[i];
      if (!sl) continue;
      const over = s < -0.5 ? -0.5 - s : s > BINS - 0.5 ? s - BINS + 0.5 : 0;
      if (over >= 1) continue;
      // interpolate neighbouring slices so the surface has no steps
      const n = o.slices[clamp(s > i ? i + 1 : i - 1, 0, BINS - 1)] ?? sl;
      const f = clamp(Math.abs(s - i), 0, 1);
      const cap = Math.sqrt(1 - over * over);
      const rx = ((sl.rx + (n.rx - sl.rx) * f) + pad) * S * cap, rz = ((sl.rz + (n.rz - sl.rz) * f) + pad) * S * cap;
      const dx = _C.dot(o.x) - (sl.cx + (n.cx - sl.cx) * f) * S, dz = _C.dot(o.z) - (sl.cz + (n.cz - sl.cz) * f) * S;
      const d = Math.hypot(dx / rx, dz / rz);
      if (d >= 1 || d < 1e-4) continue;
      const k = 1 / d - 1;
      push.addScaledVector(o.x, dx * k).addScaledVector(o.z, dz * k);
    }
  }

  // A palm on a wall. The hand turns to carry on from the forearm wherever the hold is, so the
  // wrist only bends back and never far sideways.
  const heading = new THREE.Vector3(), start = new THREE.Quaternion();
  function handOnWall(arm, i, h, S) {
    const out = i === 0 ? -1 : 1, limb = rig.gait.limbs[i], hand = arm.hand;
    const wrist = arm.target ??= new THREE.Vector3();
    setLimbWallBasis(limb);
    pos(arm.end, webFrom); quat(arm.end, start);
    // palm flat when planted, peeling fingers-trailing while the hand swings
    into.copy(limbInto);
    if (h.lift > 0.01) into.addScaledVector(limbUpR, -0.8 * h.lift).normalize();
    // As the free shoulder opens, guide the supporting elbow around
    // the rib cage instead of folding the forearm across the back.
    const hang = rig._perch ?? 0;
    const low = clamp((0.45 - v.copy(limb.point).sub(pos(arm.upper, _A)).dot(limbUpR) / S) / 0.4, 0, 1) * (1 - hang);
    heading.copy(limbUpR).addScaledVector(limbRightR, out * (0.22 - 0.16 * (rig._crawl ?? 0)));
    for (let pass = 0; pass < 4; pass++) {
      palmToSurface(hand, into, heading, q);
      keep.copy(start).slerp(q, h.w);
      const palm = t.copy(hand.along).applyQuaternion(keep).multiplyScalar(arm.palmLen * S).addScaledVector(into, HAND_PAD * S).clone();
      wrist.copy(webFrom);
      onWall(v.copy(wrist).add(palm), limb, (0.016 + 0.095 * h.lift) * S, limbInto);
      wrist.addScaledVector(t, h.w);
      // Too close to its shoulder to reach without folding the elbow shut: the hand slides out along the wall.
      pos(arm.upper, _A);
      v.subVectors(wrist, _A);
      const deep = v.dot(limbInto), across = v.addScaledVector(limbInto, -deep).length();
      const least = Math.sqrt(Math.max(0, (arm.fold * S) ** 2 - deep * deep));
      if (across < least) {
        if (across < 1e-3) v.copy(limbRightR).multiplyScalar(out); else v.divideScalar(across);
        wrist.addScaledVector(v, (least - across) * h.w);
      }
      // On the move the elbow always folds the same way round: under a high hand, down in front of the ribs as
      // the body comes level with it, behind once the hand is low. A fixed direction would line up with
      // the arm somewhere on that path and throw the elbow out sideways and over.
      v.subVectors(wrist, _A);
      const rise = v.dot(limbUpR), reach = v.dot(limbInto), size = Math.hypot(rise, reach) || 1;
      const crawl = (rig._crawl ?? 0) * (1 - hang), still = 1 - crawl;
      hint.copy(limbUpR).multiplyScalar(-2.2 * crawl * reach / size).addScaledVector(limbInto, 2.2 * crawl * rise / size)
        .addScaledVector(limbInto, still * (-1.85 + 1.15 * hang))
        .addScaledVector(limbUpR, still * (-1.25 - 0.35 * hang - 0.6 * low))
        .addScaledVector(limbRightR, out * (0.62 * crawl + still * (0.9 + 1.47 * hang + 0.2 * low)));
      wallGuard.point = limb.point;
      wallGuard.into = limbInto;
      wgOut.copy(limbRightR).multiplyScalar(out);
      wallGuard.pad = 0.065 * S;
      wallGuard.minInto = -1;
      solveLimb(arm, wrist, hint, h.w > 0.1 ? wallGuard : null, 0.75 * h.w);
      // how far the forearm leaves the palm's line, seen along the wall
      v.subVectors(pos(arm.end, _C), pos(arm.lower, _B)).normalize();
      v.addScaledVector(into, -v.dot(into));
      const flat = v.length();
      if (flat < 0.02) break; // pointing straight into the wall, the hand may turn any way
      heading.addScaledVector(into, -heading.dot(into)).normalize();
      v.divideScalar(flat);
      const off = Math.atan2(_A.crossVectors(heading, v).dot(into), heading.dot(v));
      // the more it points into the wall the freer the hand is to turn, all the way round at the end
      const free = flat < WRIST_SIDE ? Math.PI * (1 - 0.5 * flat / WRIST_SIDE) : Math.asin(WRIST_SIDE / flat);
      if (Math.abs(off) <= free + 0.01) break;
      heading.applyAxisAngle(into, off - Math.sign(off) * free);
    }
    setWorldQuat(arm.end, keep);
  }

  function handOnSurface(arm, i, h, S) {
    const hand = arm.hand;
    const out = i === 0 ? -1 : 1;
    pos(arm.end, _C); quat(arm.end, keep);
    const wrist = arm.target ??= new THREE.Vector3();
    if (h.kind === 'ground' || h.kind === 'ledge') into.copy(up).negate();
    else if (h.kind === 'side') into.copy(right).multiplyScalar(out);
    else into.copy(limbInto);
    if (h.kind === 'ledge') {
      v.copy(wallInto).addScaledVector(wallRight, out * 0.22);
    } else {
      // forward along the ground or side wall
      v.copy(fwd).addScaledVector(right, out * 0.35);
    }
    palmToSurface(hand, into, v, q);
    keep.slerp(q, h.w);
    // palm point of the final orientation
    const palm = t.copy(hand.along).applyQuaternion(keep).multiplyScalar(arm.palmLen * S)
      .addScaledVector(into, HAND_PAD * S).clone();
    wrist.copy(_C);
    if (h.kind === 'ground') {
      v.copy(rootPos).addScaledVector(fwd, 0.36 * S).addScaledVector(right, out * 0.42 * S).sub(palm);
      hold(arm, v, h.w > 0.2, 1, 0.3 * S, up);
      wrist.lerp(v, h.w);
    } else if (h.kind === 'ledge') {
      if (rig.gait.active) {
        onWall(v.copy(wrist).add(palm), rig.gait.limbs[i], 0);
        wrist.addScaledVector(t, h.w);
      } else {
        v.copy(rootPos).addScaledVector(wallInto, 0.35 * S).addScaledVector(wallRight, out * 0.26 * S)
          .addScaledVector(up, 0.92 * S).sub(palm);
        wrist.lerp(v, h.w);
      }
    } else {
      hold(arm, wrist, h.lift < 0.35, h.w * (1 - h.lift), 0.3 * S, into);
      const gap = WALL * S - v.copy(wrist).add(palm).sub(rootPos).dot(into) - 0.12 * S * h.lift;
      wrist.addScaledVector(into, gap * h.w);
    }
    if (h.kind === 'ledge') {
      hint.copy(wallInto).multiplyScalar(-1.4).addScaledVector(wallRight, out * 0.85).addScaledVector(up, 0.4);
      solveLimb(arm, wrist, hint);
    } else {
      hint.copy(back).addScaledVector(right, out * 1.2);
      solveLimb(arm, wrist, hint);
    }
    setWorldQuat(arm.end, keep);
  }

  function handOffBody(arm, S) {
    push.set(0, 0, 0);
    for (let pass = 0; pass < 3; pass++) {
      if (arm.probes.length) for (const b of arm.probes) pushOut(pos(b, v), 0.034, S);
      else {
        quat(arm.end, q);
        _B.copy(arm.hand.along).applyQuaternion(q);
        pushOut(pos(arm.end, v).addScaledVector(_B, arm.tipLen * S), 0.035, S);
        pushOut(pos(arm.end, v).addScaledVector(_B, arm.palmLen * S), 0.045, S);
      }
      pushOut(pos(arm.end, v), 0.045, S);
      pushOut(v.lerpVectors(pos(arm.lower, _B), pos(arm.end, _A), 0.55), 0.04, S);
    }
    const l = push.length();
    if (l < 1e-4) return;
    if (l > 0.3 * S) push.multiplyScalar(0.3 * S / l);
    quat(arm.end, keep);
    v.copy(pos(arm.end, _C)).add(push);
    hint.copy(back);
    solveLimb(arm, v.clone(), hint);
    setWorldQuat(arm.end, keep);
  }

  // The collision capsule stays upright through flips. Check the animated
  // upper body against nearby facade planes before solving the grips.
  const headBox = new THREE.Box3();
  for (const sample of samples) if (under(sample.bone, headBone)) headBox.expandByPoint(sample.p);
  const headCenter = headBox.isEmpty() ? new THREE.Vector3() : headBone.worldToLocal(headBox.getCenter(new THREE.Vector3()));
  // Include broad headwear when looking sideways during a wall idle.
  const size = headBox.getSize(new THREE.Vector3());
  const guards = [
    ...extraGuards,
    { bone: headBone, offset: headCenter, radius: Math.max(0.16, 0.63 * Math.max(size.x, size.z)) },
    { bone: chest, radius: 0.2 }, { bone: hipBone, radius: 0.16 },
    ...arms.map(arm => ({ bone: arm.upper, radius: 0.12 })),
  ];
  const nearby = [], bounds = new THREE.Box3(), correction = new THREE.Vector3();
  const seat = { dir: new THREE.Vector3(), top: 0, lid: 0, eased: 0, front: 0, back: 0, left: 0, right: 0 };
  function clearFacade(c, dt, S) {
    contact.seat = null;
    if (!c.grid?.queryAABB || c.perch) { correction.set(0, 0, 0); return; }
    bounds.min.copy(rootPos).addScalar(-1.4 * S);
    bounds.max.copy(rootPos).addScalar(1.4 * S);
    bounds.max.y += S;
    c.grid.queryAABB(bounds, nearby);
    correction.multiplyScalar(Math.exp(-dt * 16));
    const pew = c.seated && nearby.find((b) => b.pewSeat && b.distanceToPoint(rootPos) < 1);
    if (pew) {
      const front = Math.max(fwd.x * pew.min.x, fwd.x * pew.max.x) + Math.max(fwd.z * pew.min.z, fwd.z * pew.max.z);
      seat.dir.copy(fwd); seat.top = pew.max.y; seat.front = front; seat.back = front - PEW_DEPTH;
      seat.lid = rootPos.y + (seat.top - rootPos.y) * clamp((c.sit?.w ?? 1) * 1.6, 0, 1);
      seat.eased = smooth(0.8, 1.6, rig._sitT ?? 2);
      const rx = fwd.z, rz = -fwd.x; // to his left
      seat.left = Math.min(rx * pew.min.x, rx * pew.max.x) + Math.min(rz * pew.min.z, rz * pew.max.z) + PEW_END;
      seat.right = Math.max(rx * pew.min.x, rx * pew.max.x) + Math.max(rz * pew.min.z, rz * pew.max.z) - PEW_END;
    }
    contact.seat = pew ? seat : null;
    for (const { min, max, pewSeat } of nearby) {
      // The seated pelvis rests over the slab. Keep the back and ends solid.
      if (pewSeat && c.seated) continue;
      if (max.y <= rootPos.y + 0.05 * S) continue;
      // Pick the face nearest the player, even if a head has passed through it.
      const dx = rootPos.x - clamp(rootPos.x, min.x, max.x);
      const dz = rootPos.z - clamp(rootPos.z, min.z, max.z);
      const distance = Math.hypot(dx, dz);
      if (distance < 1e-5 || distance > 1.4 * S) continue;
      _dir.set(dx / distance, 0, dz / distance);
      for (const { bone, offset, radius } of guards) {
        if (offset) v.copy(offset).applyMatrix4(bone.matrixWorld);
        else pos(bone, v);
        if (v.y > max.y + radius * S || v.y < min.y - radius * S) continue;
        const depth = radius * S - distance - v.add(correction).sub(rootPos).dot(_dir);
        if (depth > 0) correction.addScaledVector(_dir, depth);
      }
    }
    correction.clampLength(0, 0.85 * S);
    if (correction.lengthSq() > 1e-8) hipRoot.shift(correction.x / S, 0, correction.z / S);
  }

  // Share palm rotation with the forearm after the last clearance solve.
  // Work from the painted wrist so rolled bones have the same neutral pose.
  function alignContactArm(arm, weight, pole = null) {
    quat(arm.end, keep);
    alignHinge(arm, -1, weight, pole);
    _wq.copy(quat(arm.lower, lowerQ)).invert().multiply(keep).multiply(arm.endPainted);
    const twist = wrapPi(twistAbout(arm.foreAxis, _wq));
    _dir.subVectors(pos(arm.end, _C), pos(arm.lower, _B)).normalize();
    rotateWorld(arm.lower, _dq.setFromAxisAngle(_dir, clamp(twist * 0.8, -1.35, 1.35) * weight));
    setWorldQuat(arm.end, keep);
  }

  // A relaxed hand on a one-handed wall perch still has to clear the glass.
  function clearHand(arm, limb, S) {
    setLimbWallBasis(limb);
    let depth = pos(arm.end, v).sub(limb.point).dot(limbInto) + 0.035 * S;
    for (const b of arm.probes) depth = Math.max(depth, pos(b, v).sub(limb.point).dot(limbInto) + 0.018 * S);
    depth = Math.max(depth, v.copy(arm.tip).applyMatrix4(arm.tipBone.matrixWorld).sub(limb.point).dot(limbInto) + 0.005 * S);
    // Allow for the glove mesh outside the finger probes after a grip transition.
    depth += 0.010 * S;
    if (depth <= 0) return;
    quat(arm.end, keep);
    const wrist = pos(arm.end, t).addScaledVector(limbInto, -depth);
    hint.copy(limbInto).negate().addScaledVector(limbUpR, -0.5);
    solveLimb(arm, wrist, hint);
    setWorldQuat(arm.end, keep);
  }

  const contact = {
    // The displayed legs can trail the IK solution during a rapid transition.
    // Lift the skeleton only by the remaining sole penetration, without moving
    // the physical player or feeding the correction into the next solve.
    clearFloor() {
      if (rig.contact.mode !== 'ground' || Math.cos(g.rotation.x) * Math.cos(g.rotation.z) <= 0.75) return;
      const depth = -Math.min(soleGap(legs[0]), soleGap(legs[1])) / this.scale;
      if (depth > 1e-4) hipRoot.lower(-Math.min(depth, 0.08));
    },
    /** The shoulder has moved: bring the hand back to where it was. `wrist`, `hand`: world position and rotation. */
    reachAgain(arm, wrist, hand) {
      // a collarbone that came up toward the hand must not fold the elbow shut
      const near = v.subVectors(wrist, pos(arm.upper, _A)).length(), least = arm.shut * this.scale;
      if (near < least && near > 1e-4) wrist.addScaledVector(v, least / near - 1);
      solveLimb(arm, wrist, _still);
      setWorldQuat(arm.end, hand);
    },
    floor: 0, // world height under the feet
    scale: 1, // world scale of the rig
    /** Upside down a web ends in the lower fist: moves `p` there from the wrist, and returns how far (0..1). */
    webEnd(p) {
      const c = rig.contact;
      if (c.mode !== 'hang' || !c.hang || c.hangW <= 0) return 0;
      p.lerp(v.copy(tail).applyMatrix4((g.parent ?? g).matrixWorld), c.hangW);
      return c.hangW;
    },
    seat: null, // the pew being sat in: { dir: the way it faces, top, front and back along dir, left and right across it, lid: what holds the cloth up, rising to the top as he sits, eased: 0..1 settled }, so cloth lies on it
    ledge: null, // the ledge being perched on (ledge.js), so cloth hangs over its edges
    wall: null, // { point, normal } when clinging/running on a wall, so cloth stays outside it
    update(dt) {
      const c = rig.contact;
      legs.forEach((leg, i) => {
        if (!leg.toeBone) return;
        if (airToes) curlToes(leg, (i === 0 ? rig.legL : rig.legR).foot.rotation.x, c.mode === null || (c.mode === 'hang' && !c.hang?.feet[i]), Math.min(dt, 1 / 24));
        else leg.toeBone.quaternion.copy(leg.toeBind);
      });
      g.parent?.updateWorldMatrix(true, false);
      g.updateMatrixWorld(true);
      const root = g.parent ?? g;
      rootPos.setFromMatrixPosition(root.matrixWorld);
      const S = root.matrixWorld.getMaxScaleOnAxis();
      this.floor = rootPos.y; this.scale = S;
      quat(root, yawQ).multiply(q.setFromAxisAngle(up, g.rotation.y));
      fwd.set(0, 0, 1).applyQuaternion(yawQ);
      right.set(1, 0, 0).applyQuaternion(yawQ); // toward box side 1
      back.copy(fwd).negate();

      // True wall basis (from wallYaw, not interpolated facing) + body-rolled axes for sideways crawls
      if (c.wallYaw != null) {
        wallInto.set(Math.sin(c.wallYaw), 0, Math.cos(c.wallYaw));
        wallRight.set(Math.cos(c.wallYaw), 0, -Math.sin(c.wallYaw));
      } else {
        wallInto.copy(fwd);
        wallRight.copy(right);
      }
      const cr = Math.cos(g.rotation.z), sr = Math.sin(g.rotation.z);
      wallCr = cr; wallSr = sr;
      wallRightR.copy(wallRight).multiplyScalar(cr).addScaledVector(up, sr);
      wallUpR.copy(up).multiplyScalar(cr).addScaledVector(wallRight, -sr);

      lip = this.ledge = c.lip;
      if (lip) { lipDir.copy(lip.dir); lipRight.set(lipDir.z, 0, -lipDir.x); }

      clearFacade(c, dt, S);
      const upright = Math.cos(g.rotation.x) * Math.cos(g.rotation.z) > 0.75;
      this.wall = null;
      if (c.mode === 'ground' && upright) feetOnGround(c, dt, S);
      else {
        drop = 0;
        if (c.mode === 'wall') {
          feetOnWall(c, dt, S);
          wallPlane.normal.copy(wallInto).negate();
          wallPlane.point.copy(rootPos).addScaledVector(wallInto, (WALL - 0.03) * S);
          this.wall = wallPlane;
        } else if (c.mode === 'wallrun') {
          feetOnWallRun(c, dt, S);
          if (c.wallRunSide !== 0) {
            wallPlane.normal.copy(right).multiplyScalar(-c.wallRunSide);
            wallPlane.point.copy(rootPos).addScaledVector(right, c.wallRunSide * (WALL - 0.03) * S);
          } else {
            wallPlane.normal.copy(wallInto).negate();
            wallPlane.point.copy(rootPos).addScaledVector(wallInto, (WALL - 0.03) * S);
          }
          this.wall = wallPlane;
        } if (c.mode === 'hang') { findLine(c); feetOnLine(c, S); }
        else legs[0].planted = legs[1].planted = false;
      }
      hangFromBar(c, S);
      refreshVolumes(S);
      for (let i = 0; i < 2; i++) armOnWeb(arms[i], i, c, dt, S);
      for (let i = 0; i < 2; i++) {
        const h = c.hands[i];
        if (h.kind === 'post' || h.kind === 'bar' || h.kind === 'vault') handOnStreet(arms[i], i, h, S);
        else if (h.kind === 'line') handOnLine(arms[i], i, h, S);
        else if (h.kind === 'lip') handOnLip(arms[i], i, h, S);
        else if (h.kind === 'touch') handTrailing(arms[i], i, h, S);
        else if (h.kind === 'knee') handOnKnee(arms[i], i, h, S);
        else if (h.kind === 'sit') handAtRest(arms[i], i, h, S);
        else if (h.kind === 'wall' && h.w > 0.01) handOnWall(arms[i], i, h, S);
        else if (h.kind && h.w > 0.01) handOnSurface(arms[i], i, h, S);
        else {
          arms[i].planted = false;
          if (!h.aim) handOffBody(arms[i], S);
        }
        if (h.kind === 'wall') clearHand(arms[i], rig.gait.limbs[i], S);
        if (h.w > 0.01 && (h.kind === 'wall' || h.kind === 'touch' || h.kind === 'knee' || h.kind === 'sit' || h.kind === 'post' || h.kind === 'vault')) {
          alignContactArm(arms[i], h.w);
        }
      }
      if (c.mode === 'hang') onLine(Math.max(...c.hang.grip) + LINE_END, S, tail).applyMatrix4(_tailM.copy(root.matrixWorld).invert());
    },
  };
  return contact;
}
