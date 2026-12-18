import * as THREE from 'three';
import { palmToSurface } from './handPoses.js';

// ===========================================================================
// Contact pass for the skinned characters. characterRig.js copies joint rotations from
// the box rig, whose limbs are a different length, so soles and palms miss the surfaces
// they should touch. After that copy this pass:
//   - plants the stance feet (locked in the world), keeps every sole above the ground and
//     lowers the hips when a planted foot would be out of reach
//   - puts palms and toes on the wall or ground the pose asks for
//   - keeps free hands out of the character's own hips, thighs and coat
// hero.js says what should touch what through rig.contact.
// Arrays are indexed like the box rig: 0 = armL/legL (model right), 1 = armR/legR (model left).
// ===========================================================================

const WALL = 0.4; // player.js RADIUS: body centre to the wall while climbing
const HAND_PAD = 0.03; // half-thickness of a hand
const BINS = 7;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const pos = (b, out) => out.setFromMatrixPosition(b.matrixWorld);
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

/** Two-bone IK in world space. Keeps the current bend plane; `hint` settles it for a straight limb. */
function solveLimb(limb, target, hint) {
  const A = pos(limb.upper, _A), B = pos(limb.lower, _B), C = pos(limb.end, _C);
  const la = A.distanceTo(B), lb = B.distanceTo(C);
  _dir.copy(target).sub(A);
  const d = clamp(_dir.length(), Math.abs(la - lb) + 1e-3, (la + lb) * 0.998);
  _dir.normalize();
  _old.copy(C).sub(A).normalize();
  _pole.copy(B).sub(A);
  _pole.addScaledVector(_old, -_pole.dot(_old)).addScaledVector(hint, la * 0.12);
  _pole.applyQuaternion(_dq.setFromUnitVectors(_old, _dir));
  _pole.addScaledVector(_dir, -_pole.dot(_dir)).normalize();
  const x = (la * la - lb * lb + d * d) / (2 * d);
  const y = Math.sqrt(Math.max(0, la * la - x * x));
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
export function createBodyContacts({ rig, meshes, legs, arms, hands, volumes, hipRoot }) {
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
      samples.push({ bone: m.skeleton.bones[J.getComponent(i, best)], p: m.localToWorld(m.getVertexPosition(i, new THREE.Vector3())) });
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
    if (leg.toeBone) {
      // the ball of the foot carries the push-off; the toes fold back from it
      leg.toeBind = leg.toeBone.quaternion.clone();
      leg.tip = leg.toeBone.worldToLocal(leg.end.localToWorld(leg.toe.clone()));
      const joint = leg.toeBone.getWorldPosition(new THREE.Vector3());
      const tip = leg.end.localToWorld(leg.toe.clone());
      leg.droop = (tip.y - joint.y) / tip.distanceTo(joint); // slope from the joint to the tip at rest
      const ball = joint.setY(floor + 0.005);
      leg.roll = [leg.sole[0], leg.end.worldToLocal(ball)];
    }
    leg.flat = leg.end.getWorldQuaternion(new THREE.Quaternion()); // bind pose stands flat
    leg.len = leg.upper.getWorldPosition(new THREE.Vector3()).distanceTo(leg.lower.getWorldPosition(v))
      + leg.lower.getWorldPosition(v).distanceTo(leg.end.getWorldPosition(t));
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
    arm.palmLen = reach * 0.32; // wrist to the middle of the palm
    arm.tipLen = reach * 0.62;
    arm.probes = hand.joints.map((j) => j.bone);
    arm.lock = new THREE.Vector3();
    arm.planted = false;
    arm.push = new THREE.Vector3();
  });

  let drop = 0; // metres the hips are lowered
  const rootPos = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), back = new THREE.Vector3();
  const yawQ = new THREE.Quaternion(), q = new THREE.Quaternion(), keep = new THREE.Quaternion();
  const footBasis = new THREE.Matrix4();
  const hint = new THREE.Vector3(), into = new THREE.Vector3(), push = new THREE.Vector3();

  const soleLow = (leg) => {
    let y = Infinity;
    for (const p of leg.roll ?? leg.sole) y = Math.min(y, v.copy(p).applyMatrix4(leg.end.matrixWorld).y);
    return y;
  };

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

  // Standing: each foot stays exactly where it is planted. One that ended up out of place
  // (a stop mid-stride, a turn on the spot) is picked up and stepped home, one at a time.
  function standFoot(i, c, dt, S, low) {
    const leg = legs[i], other = legs[1 - i];
    const side = i === 0 ? -1 : 1;
    const [width, stagger, toeR, toeL] = c.stance;
    const homeYaw = Math.atan2(fwd.x, fwd.z) + side * (i === 0 ? toeR : toeL);
    leg.home.copy(rootPos).addScaledVector(right, side * (width + 0.12 * c.crouch) * S).addScaledVector(fwd, (-side * (stagger + 0.12 * c.crouch) - 0.03) * S);
    if (!leg.standing) {
      leg.standing = true;
      leg.step = -1;
      // a foot still in the air comes straight down in place
      if (leg.planted && low < 0.05 * S) { leg.yaw = Math.atan2(fwd.x, fwd.z); } else { leg.lock.copy(leg.home); leg.yaw = homeYaw; }
      leg.planted = true;
    }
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

  // Fold the toes up where the pitched foot would push them through the ground.
  // They uncurl over a few frames once the foot leaves.
  function bendToes(leg, floor, toeOff, dt, S) {
    if (!leg.toeBone) return;
    const ball = pos(leg.toeBone, _A);
    const tip = v.copy(leg.tip).applyMatrix4(leg.toeBone.matrixWorld);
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
    const floor = rootPos.y;
    let need = 0;
    for (let i = 0; i < 2; i++) {
      const leg = legs[i];
      let w = c.feet[i];
      // flatten the sole toward the ground, then find where the ankle has to be
      quat(leg.end, q);
      let lift = 0;
      const standing = c.stance && c.stand > 0.05;
      if (standing) lift = standFoot(i, c, dt, S, soleLow(leg) - floor);
      else { leg.standing = false; leg.step = -1; }
      if (w > 0) {
        _wq.multiplyQuaternions(yawQ, leg.flat);
        if (standing) _wq.slerp(_dq.setFromAxisAngle(up, leg.yaw).multiply(leg.flat), c.stand);
        q.slerp(_wq, w * (c.flat[i] ?? 1));
        setWorldQuat(leg.end, q);
      }
      const low = soleLow(leg) - floor;
      const target = leg.target ??= new THREE.Vector3();
      pos(leg.end, target);
      const hip = pos(leg.upper, _A);
      const L = leg.len * S * 0.995;
      // a planted foot that would need a very long leg is not on the ground yet
      t.copy(target); t.y -= low;
      w *= 1 - smooth(0.05 * S, 0.14 * S, t.distanceTo(hip) - L);
      if (w > 0) target.y -= low > 0 ? low * w : 0;
      const clear = c.clear[i] * S * (1 - w);
      if (low < clear) target.y += clear - low;
      if (standing) {
        target.x += (leg.lock.x - target.x) * c.stand;
        target.z += (leg.lock.z - target.z) * c.stand;
        target.y += lift;
      } else hold(leg, target, w > 0.05, w, 0.3 * S, up);
      leg.w = w;
      if (w > 0.3) {
        const flat = Math.hypot(target.x - hip.x, target.z - hip.z);
        const top = Math.sqrt(Math.max(0, L * L - flat * flat));
        need = Math.max(need, (hip.y - target.y - top) * w);
      }
      leg.q = (leg.q ??= new THREE.Quaternion()).copy(q);
    }
    need = Math.min(need, 0.14 * S);
    drop += (need - drop) * (1 - Math.exp(-dt * 25));
    if (drop > 1e-4) hipRoot.lower(drop / S);
    for (const leg of legs) {
      // knees over the toes, opening wide in a deep crouch
      hint.copy(fwd).addScaledVector(right, (leg === legs[0] ? -1 : 1) * (0.25 + 6 * c.crouch));
      solveLimb(leg, leg.target, hint);
      setWorldQuat(leg.end, leg.q);
      bendToes(leg, floor, c.toeOff[legs.indexOf(leg)], dt, S);
    }
  }

  // t = what moves a palm or toe at `from` onto its hold, or `off` metres in front of it
  function onWall(from, limb, off) {
    t.copy(limb.point).addScaledVector(into, -off).sub(from);
  }

  function feetOnWall(c, S) {
    for (let i = 0; i < 2; i++) {
      const leg = legs[i];
      pos(leg.end, _C); quat(leg.end, keep);
      // edge of the foot on the wall: toes outward and in, square to the shin
      const out = i === 0 ? -1 : 1, limb = rig.gait.limbs[2 + i], w = c.w * limb.grip;
      _B.copy(right).multiplyScalar(0.7 * out).addScaledVector(into, 0.65).addScaledVector(up, 0.1 - 0.5 * c.footLift[i]).normalize();
      _A.copy(into).multiplyScalar(-0.75).addScaledVector(up, 0.65);
      _A.addScaledVector(_B, -_A.dot(_B)).normalize();
      q.setFromRotationMatrix(footBasis.makeBasis(v.crossVectors(_A, _B), _A, _B)).multiply(leg.flat);
      setWorldQuat(leg.end, keep.slerp(q, w));
      const target = leg.target ??= new THREE.Vector3();
      v.copy(leg.toe).applyMatrix4(leg.end.matrixWorld);
      onWall(v, limb, (0.02 + 0.12 * c.footLift[i]) * S);
      target.copy(_C).addScaledVector(t, w);
      // knees stay out to the sides, frog style
      hint.copy(right).multiplyScalar(out * 4).addScaledVector(up, 1.5).addScaledVector(into, -1);
      solveLimb(leg, target, hint);
      setWorldQuat(leg.end, keep);
    }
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

  function handOnSurface(arm, i, h, S) {
    const hand = arm.hand;
    pos(arm.end, _C); quat(arm.end, keep);
    const wrist = arm.target ??= new THREE.Vector3();
    if (h.kind === 'ground') into.copy(up).negate();
    else if (h.kind === 'side') into.copy(right).multiplyScalar(i === 0 ? -1 : 1);
    else into.copy(fwd);
    // fingers: up the wall and a little outward, or forward along the ground
    // (the ground hand plants outside the leading knee)
    v.copy(h.kind === 'wall' ? up : fwd).addScaledVector(right, (i === 0 ? -1 : 1) * 0.35);
    palmToSurface(hand, into, v, q);
    keep.slerp(q, h.w);
    // palm point of the final orientation
    const palm = t.copy(hand.along).applyQuaternion(keep).multiplyScalar(arm.palmLen * S)
      .addScaledVector(into, HAND_PAD * S).clone();
    wrist.copy(_C);
    if (h.kind === 'ground') {
      v.copy(rootPos).addScaledVector(fwd, 0.36 * S).addScaledVector(right, (i === 0 ? -1 : 1) * 0.42 * S).sub(palm);
      hold(arm, v, h.w > 0.2, 1, 0.3 * S, up);
      wrist.lerp(v, h.w);
    } else if (h.kind === 'wall') {
      onWall(v.copy(wrist).add(palm), rig.gait.limbs[i], 0.12 * h.lift * S);
      wrist.addScaledVector(t, h.w);
    } else {
      hold(arm, wrist, h.lift < 0.35, h.w * (1 - h.lift), 0.3 * S, into);
      const gap = WALL * S - v.copy(wrist).add(palm).sub(rootPos).dot(into) - 0.12 * S * h.lift;
      wrist.addScaledVector(into, gap * h.w);
    }
    hint.copy(back).addScaledVector(right, (i === 0 ? -1 : 1) * 1.2);
    solveLimb(arm, wrist, hint);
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

  return {
    floor: 0, // world height under the feet
    scale: 1, // world scale of the rig
    update(dt) {
      const c = rig.contact;
      for (const leg of legs) if (leg.toeBone) leg.toeBone.quaternion.copy(leg.toeBind);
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

      const upright = Math.cos(g.rotation.x) * Math.cos(g.rotation.z) > 0.75;
      if (c.mode === 'ground' && upright) feetOnGround(c, dt, S);
      else {
        drop = 0;
        if (c.mode === 'wall') { into.copy(fwd); feetOnWall(c, S); } else legs[0].planted = legs[1].planted = false;
      }
      refreshVolumes(S);
      for (let i = 0; i < 2; i++) {
        const h = c.hands[i];
        if (h.kind && h.w > 0.01) handOnSurface(arms[i], i, h, S);
        else {
          arms[i].planted = false;
          if (!h.aim) handOffBody(arms[i], S);
        }
      }
    },
  };
}
