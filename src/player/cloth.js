import * as THREE from 'three';

// ===========================================================================
// Loose cloth: chains of bones that trail the body with inertia, air drag and gravity,
// and are pushed aside by the legs. Runs after the body is posed and planted.
//   createCloth  simulates chains that already exist in a skeleton
//   addCoatBones gives Noir's coat, which ships without any, a skirt of its own
// ===========================================================================

const STEP = 1 / 60;
const LIE = 0.065; // m the middle of cloth lies above what it rests on: its own folds, and flashing on a roof
const FACE = 0.05; // m it hangs off the inner face of a parapet
const CROOK_SAG = 1.2; // m cloth drops per metre it reaches in behind a parapet corner
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const _m1 = new THREE.Vector3(), _m2 = new THREE.Vector3();
const pos = (b, out) => out.setFromMatrixPosition(b.matrixWorld);
const quat = (b, out) => { b.matrixWorld.decompose(_m1, out, _m2); return out; };

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _rq = new THREE.Quaternion(), _axis = new THREE.Vector3();

/** Mean position of the vertices that mostly follow `bone` (world space, bind pose), or null. */
function tipOf(bone, meshes) {
  const sum = new THREE.Vector3(), p = new THREE.Vector3(), all = [];
  for (const m of meshes) {
    const k = m.skeleton.bones.indexOf(bone);
    if (k < 0) continue;
    const J = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight;
    for (let i = 0; i < J.count; i++) {
      for (let j = 0; j < 4; j++) {
        if (J.getComponent(i, j) === k && W.getComponent(i, j) > 0.4) all.push(m.localToWorld(m.getVertexPosition(i, p)).clone());
      }
    }
  }
  if (all.length < 4) return null;
  // the far half of the flap says which way it hangs
  const base = pos(bone, _a);
  all.sort((x, y) => y.distanceToSquared(base) - x.distanceToSquared(base));
  const n = Math.ceil(all.length / 2);
  for (let i = 0; i < n; i++) sum.add(all[i]);
  return sum.divideScalar(n);
}

/**
 * chains: arrays of bones, root first. Call in the bind pose with the rig at the origin.
 * cfg: { stiff: pull back to the tailored shape per joint, gravity, drag, settle: how quickly it
 *        stops swinging relative to the body, max: rad a joint may bend, legs: leg radius in metres or 0,
 *        sheet: neighbouring chains are sewn together }
 */
export function createCloth({ chains, meshes, legs, cfg }) {
  const list = [];
  for (const bones of chains) {
    const pts = bones.map((b) => pos(b, new THREE.Vector3()));
    const last = bones[bones.length - 1];
    const end = last.userData.tip ? last.localToWorld(new THREE.Vector3().fromArray(last.userData.tip)) : tipOf(last, meshes);
    if (!end) continue;
    pts.push(end);
    list.push(bones.map((bone, i) => ({
      bone,
      bind: bone.quaternion.clone(),
      len: pts[i].distanceTo(pts[i + 1]),
      axis: pts[i + 1].clone().sub(pts[i]).normalize().applyQuaternion(quat(bone, _q).clone().invert()), // bone space
      stiff: cfg.stiff[Math.min(i, cfg.stiff.length - 1)],
      p: new THREE.Vector3(), prev: new THREE.Vector3(), from: new THREE.Vector3(), base: new THREE.Vector3(),
      out: pts[i + 1].clone().setY(0).normalize().applyQuaternion(quat(bones[0].parent, _q).clone().invert()), // away from the body, in its frame
      rest: pts[i + 1].clone(),
      side: 0,
    })));
  }
  if (cfg.sheet) for (let c = 0; c + 1 < list.length; c++) list[c].forEach((s, i) => { s.side = s.rest.distanceTo(list[c + 1][i].rest); });

  // leg capsules, never fatter than the gap they have in the bind pose
  const caps = cfg.legs ? legs.flatMap((l) => [[l.upper, l.lower], [l.lower, l.end]]) : [];
  const ends = caps.map(() => [new THREE.Vector3(), new THREE.Vector3()]);
  const nearest = (p, e, out) => {
    out.copy(e[1]).sub(e[0]);
    const t = clamp(_d.copy(p).sub(e[0]).dot(out) / out.lengthSq(), 0, 1);
    return out.multiplyScalar(t).add(e[0]);
  };
  const readLegs = () => caps.forEach(([a, b], i) => { pos(a, ends[i][0]); pos(b, ends[i][1]); });
  readLegs();
  for (const ch of list) for (const s of ch) s.gap = ends.map((e) => Math.min(cfg.legs, nearest(s.rest, e, _a).distanceTo(s.rest) * 0.95));

  const anchorPrev = new THREE.Vector3();
  const move = new THREE.Vector3(), bodyQ = new THREE.Quaternion();
  let fresh = true, acc = 0;

  // Walk down a chain: place each joint from its parent, then call fn(segment, base, parentQuat, rest tip)
  function walk(ch, S, fn) {
    const top = ch[0].bone;
    quat(top.parent, _pq);
    pos(top, _a);
    for (const s of ch) {
      _rq.multiplyQuaternions(_pq, s.bind); // unswung orientation
      _axis.copy(s.axis).applyQuaternion(_rq);
      s.base.copy(_a);
      fn(s, _axis, _rq, s.len * S);
      // the next joint hangs from this one's swung frame
      _b.copy(s.p).sub(_a).normalize();
      _pq.setFromUnitVectors(_axis, _b).multiply(_rq);
      _a.copy(s.p);
    }
  }

  const constrain = (s, axis, _rest, len) => {
    _b.copy(s.p).sub(s.base);
    if (_b.lengthSq() < 1e-10) _b.copy(axis);
    _b.normalize();
    const ang = axis.angleTo(_b);
    if (ang > cfg.max) _b.lerpVectors(axis, _b, cfg.max / ang).normalize();
    s.p.copy(s.base).addScaledVector(_b, len);
  };

  // The wind that comes up the face of a building, in gusts
  const wind = new THREE.Vector3();
  let windT = 0;
  function blow(ledge) {
    windT += STEP;
    const gust = 0.55 + 0.3 * Math.sin(windT * 1.1) + 0.25 * Math.sin(windT * 2.7 + 1) + 0.12 * Math.sin(windT * 6.1);
    wind.set(ledge.dir.z, 0, -ledge.dir.x).multiplyScalar(1.1 * gust).addScaledVector(ledge.dir, -2 * gust);
    wind.y = 0.8 * gust;
    wind.multiplyScalar(STEP * STEP);
  }

  // Cloth pools on the stone and falls down behind it. Its front edge stops at the lip: a chain is
  // too coarse to fold round the corner and would cut through it.
  function offLedge({ p, base }, top, ledge) {
    if (ledge.corner && Math.abs(p.x * ledge.dir.z - p.z * ledge.dir.x - ledge.tipSide) > ledge.front - p.dot(ledge.dir) + 0.14) return; // out past a side face
    if (p.y < top + 0.25) p.addScaledVector(ledge.dir, Math.min(0, ledge.front - 0.02 - p.dot(ledge.dir)));
    if (ledge.corner) {
      // Two parapets meet here, and the lower roof only starts in the crook between them. Cloth lies over both
      // and sags into the crook, deeper the further it is from either: hung straight down, the flaps beside it
      // would be cut by the stone.
      const across = Math.abs(p.x * ledge.dir.z - p.z * ledge.dir.x - ledge.tipSide);
      const clear = (ledge.back - p.dot(ledge.dir) - across) * Math.SQRT1_2; // from the nearer inner face
      p.y = Math.max(p.y, top - CROOK_SAG * Math.max(0, clear));
      return;
    }
    const past = ledge.back - p.dot(ledge.dir); // how far behind the inner face
    if (past < FACE) {
      const under = top - p.y;
      if (under <= 0) return;
      if (under <= FACE - past) { p.y = top; return; }
      p.addScaledVector(ledge.dir, past - FACE); // nearer to the face than to the top
    }
    // it bends over the edge, so the stretch from the joint before may not cut the corner off
    const on = base.dot(ledge.dir) - ledge.back;
    if (on > 0) p.y = Math.max(p.y, base.y + ((top - base.y) * (on + Math.max(past, FACE))) / on);
  }

  function step(S, floor, share, wall, ledge) {
    if (ledge) blow(ledge);
    for (const ch of list) {
      walk(ch, S, (s, axis, rq, len) => {
        // velocity: own inertia, eased toward the body's, slowed by the air
        _c.copy(s.p).sub(s.prev);
        s.prev.copy(s.p);
        _c.addScaledVector(_d.copy(share).sub(_c), cfg.settle).multiplyScalar(1 - cfg.drag);
        s.p.add(_c);
        s.p.y -= cfg.gravity * STEP * STEP;
        if (ledge) {
          s.p.add(wind);
          // When the hips drop, sweep the tails behind the boots before they buckle.
          if (cfg.sheet && share.y < 0) s.p.addScaledVector(ledge.dir, Math.max(-0.025 * S, share.y * 0.45));
        }
        s.p.lerp(_c.copy(s.base).addScaledVector(axis, len), s.stiff);
        constrain(s, axis, rq, len);
      });
    }
    if (cfg.sheet) {
      for (let c = 0; c + 1 < list.length; c++) {
        for (let i = 0; i < list[c].length; i++) {
          const s = list[c][i], o = list[c + 1][i];
          _c.copy(o.p).sub(s.p);
          const d = _c.length() || 1e-6, want = clamp(d, s.side * S * 0.6, s.side * S * 1.15);
          if (want === d) continue;
          _c.multiplyScalar((0.5 * (d - want)) / d);
          s.p.add(_c); o.p.sub(_c);
        }
      }
    }
    if (caps.length || floor > -Infinity || wall) {
      for (const ch of list) {
        for (const s of ch) {
          for (let i = 0; i < ends.length; i++) {
            // the cloth stays on the outer side of the leg, however fast the leg swings through it
            const r = s.gap[i] * S;
            nearest(s.p, ends[i], _c);
            _b.copy(s.p).sub(_c);
            if (_c.distanceToSquared(ends[i][1]) < 1e-8) { // past the end of the bone
              const d = _b.length();
              if (d < r && d > 1e-5) s.p.addScaledVector(_b, r / d - 1);
              continue;
            }
            _axis.copy(ends[i][1]).sub(ends[i][0]).normalize();
            _d.copy(s.out).applyQuaternion(bodyQ);
            _d.addScaledVector(_axis, -_d.dot(_axis));
            if (_d.lengthSq() < 0.02) continue;
            _d.normalize();
            const side = _b.dot(_d), lat2 = _b.addScaledVector(_d, -side).lengthSq();
            if (lat2 < r * r) s.p.addScaledVector(_d, Math.max(0, Math.sqrt(r * r - lat2) - side));
          }
          if (ledge) offLedge(s, floor + LIE * S, ledge);
          else if (s.p.y < floor + LIE * S) s.p.y = floor + LIE * S;
          if (wall) {
            const dist = _b.copy(s.p).sub(wall.point).dot(wall.normal);
            if (dist < 0) s.p.addScaledVector(wall.normal, -dist);
          }
        }
      }
    }
  }

  return {
    /** S: world scale of the rig; floor: ground height, or -Infinity off the ground; wall: { point, normal } or null; ledge: see ledge.js. */
    update(dt, S, floor, wall = null, ledge = null) {
      if (!list.length) return;
      const clearance = floor + LIE * S;
      const top = list[0][0].bone.parent;
      top.updateWorldMatrix(true, false);
      for (const ch of list) { ch.forEach((s) => s.bone.quaternion.copy(s.bind)); ch[0].bone.updateMatrixWorld(true); }
      pos(top, _c);
      move.copy(_c).sub(anchorPrev);
      anchorPrev.copy(_c);
      readLegs();
      quat(top, bodyQ);
      if (fresh || move.lengthSq() > 9) { // first frame, respawn or teleport: start at rest
        fresh = false; acc = 0; move.set(0, 0, 0);
        for (const ch of list) walk(ch, S, (s, axis, rq, len) => { s.p.copy(s.base).addScaledVector(axis, len); s.prev.copy(s.p); s.from.copy(s.p); });
      }
      acc = Math.min(acc + dt, STEP * 4);
      const n = Math.floor(acc / STEP + 1e-4);
      if (n > 0) {
        const share = move.multiplyScalar(STEP / Math.max(dt, STEP * 0.25)); // body travel per step
        for (let i = 0; i < n; i++) step(S, floor, share, wall, ledge);
        acc -= n * STEP;
      } else for (const ch of list) for (const s of ch) { s.p.add(move); s.prev.add(move); } // high refresh rates: ride along
      // aim the bones at the particles
      for (const ch of list) {
        walk(ch, S, (s, axis, rq, len) => {
          constrain(s, axis, rq, len);
          // Restoring bone lengths can push the hem back through the stone,
          // particularly as the hips descend. Resolve against the final parent
          // position, including render frames between fixed simulation steps.
          if (cfg.sheet && ledge && s.p.y < clearance) {
            for (let i = 0; i < 4; i++) {
              _c.copy(s.p);
              offLedge(s, clearance, ledge);
              if (_c.distanceToSquared(s.p) < 1e-10) break;
              _b.copy(s.p).sub(s.base).setLength(len);
              s.p.copy(s.base).add(_b);
            }
          }
          _b.copy(s.p).sub(s.base).normalize();
          _q.setFromUnitVectors(axis, _b).multiply(rq);
          quat(s.bone.parent, s.tmp ??= new THREE.Quaternion());
          s.bone.quaternion.copy(s.tmp.invert().multiply(_q));
          s.bone.updateWorldMatrix(false, false);
          for (const k of s.bone.children) k.updateWorldMatrix(false, false);
        });
        ch[0].bone.updateMatrixWorld(true);
      }
    },
    chains: list,
  };
}

// ---------------------------------------------------------------- Noir's coat
// The mesh hangs its skirt 60% from the hips and 40% from the thighs, and ties parts of the belt to
// the hands. Give the skirt nine three-joint chains, from one front edge round the back to the other,
// and clean up those stray weights. Heights are in the mesh's own units (1.95 m = 6 units).
const COAT = { top: 3.35, joints: [3.35, 2.5, 1.6], hem: 0.65, centreZ: -0.2, first: 45, count: 9 };

export function addCoatBones(scene) {
  let mesh = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && (!mesh || o.geometry.attributes.position.count > mesh.geometry.attributes.position.count)) mesh = o; });
  const old = mesh.skeleton, names = old.bones.map((b) => b.name);
  const ix = (n) => names.indexOf(n);
  const spine = ix('spine');
  if (spine < 0) return;
  const geo = mesh.geometry.clone();
  const P = geo.attributes.position, J0 = geo.attributes.skinIndex, W0 = geo.attributes.skinWeight;
  const spines = new Set(['spine', 'spine001', 'spine002'].map(ix));
  const arms = new Set(names.flatMap((n, i) => (/^(forearm|hand)/.test(n) ? [i] : [])));
  const sleeves = new Set(['upper_armL', 'upper_armR', 'forearmL', 'forearmR'].map(ix));
  const shins = new Map([['shinL', 'thighL'], ['shinR', 'thighR']].map(([a, b]) => [ix(a), ix(b)]));
  const thighs = new Set(shins.values());

  const step = (360 - 2 * COAT.first) / (COAT.count - 1);
  // chain coordinate 0..count-1 of a point: front left edge, round the back, front right edge
  const around = (x, z) => {
    const a = (THREE.MathUtils.radToDeg(Math.atan2(x, z - COAT.centreZ)) + 360) % 360;
    return clamp((a - COAT.first) / step, 0, COAT.count - 1);
  };
  const weights = [];
  const skirt = [], waist = [];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const w = new Map();
    let stray = 0;
    const add = (k, v) => { if (v > 0) w.set(k, (w.get(k) ?? 0) + v); };
    for (let k = 0; k < 4; k++) {
      let b = J0.getComponent(i, k);
      const v = W0.getComponent(i, k);
      if (arms.has(b) && Math.abs(x) < 1 && y < 4.4) { b = spine; stray += v; } // belt ties weighted to the hands
      if (shins.has(b) && y > 2.6) b = shins.get(b);
      // the sides of the coat hang a fifth from the upper arms, right down to the hips: a raised
      // arm would carry them off like a sack. Only the cloth near the armpit follows the arm.
      if (sleeves.has(b)) {
        const armX = 0.65 + (5.21 - y) * 0.9; // the arm slopes out from the shoulder
        const onBody = 1 - THREE.MathUtils.smoothstep(Math.abs(x), armX - 0.5, armX - 0.3);
        const keep = 1 - onBody * (1 - THREE.MathUtils.smoothstep(y, 4.5, 5.2));
        add(y > 4.67 ? ix('spine003') : y > 4.2 ? ix('spine002') : y > 3.75 ? ix('spine001') : spine, v * (1 - keep));
        add(b, v * keep);
      } else add(b, v);
    }
    const hung = [...spines].reduce((s, b) => s + (w.get(b) ?? 0), 0);
    const outside = Math.hypot(x / 0.72, (z + 0.1) / 0.5) > 0.85;
    const coat = stray > 0.05 || (y < 3 ? hung > 0.5 && hung < 0.7 : outside && hung > 0.05);
    if (coat && y < 3.8) for (const t of thighs) { add(spine, w.get(t) ?? 0); w.delete(t); }
    if (coat && y < COAT.top) skirt.push(i);
    else if (y >= COAT.top && y < 4.4 && Math.hypot(x / 0.72, (z + 0.1) / 0.5) > 0.7 && Math.abs(x) < 0.95) waist.push(i);
    weights.push(w);
  }

  // Cloth and lining lie a finger apart at the waist but were weighted separately, so the lining
  // showed through in patches when he bent. Cloth that lies together moves together.
  const WAIST_R = 0.3, WAIST_R2 = WAIST_R * WAIST_R, INV_R = 1 / WAIST_R;
  const cellKey = (cx, cy, cz) => (cx + 512) * 1048576 + (cy + 512) * 1024 + (cz + 512);
  const grid = new Map();
  const nWaist = waist.length;
  const wx = new Float32Array(nWaist), wy = new Float32Array(nWaist), wz = new Float32Array(nWaist);
  const wStart = new Int32Array(nWaist + 1);
  let totalEntries = 0;
  for (let k = 0; k < nWaist; k++) {
    const idx = waist[k];
    const x = P.getX(idx), y = P.getY(idx), z = P.getZ(idx);
    wx[k] = x; wy[k] = y; wz[k] = z;
    wStart[k] = totalEntries;
    totalEntries += weights[idx].size;
    const key = cellKey(Math.floor(x * INV_R), Math.floor(y * INV_R), Math.floor(z * INV_R));
    let bucket = grid.get(key);
    if (!bucket) { bucket = []; grid.set(key, bucket); }
    bucket.push(k);
  }
  wStart[nWaist] = totalEntries;
  const wBones = new Int16Array(totalEntries), wVals = new Float32Array(totalEntries);
  for (let k = 0, off = 0; k < nWaist; k++) {
    for (const [b, v] of weights[waist[k]]) { wBones[off] = b; wVals[off] = v; off++; }
  }
  const acc = new Float32Array(old.bones.length);
  const touched = [];
  const even = waist.map((_, k) => {
    const xi = wx[k], yi = wy[k], zi = wz[k];
    const cx = Math.floor(xi * INV_R), cy = Math.floor(yi * INV_R), cz = Math.floor(zi * INV_R);
    touched.length = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(cellKey(cx + dx, cy + dy, cz + dz));
          if (!bucket) continue;
          for (let m = 0; m < bucket.length; m++) {
            const kj = bucket[m];
            const ddx = xi - wx[kj], ddy = yi - wy[kj], ddz = zi - wz[kj];
            const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
            if (d2 >= WAIST_R2) continue;
            const near = 1 - Math.sqrt(d2) * INV_R;
            for (let e = wStart[kj], eEnd = wStart[kj + 1]; e < eEnd; e++) {
              const b = wBones[e];
              if (acc[b] === 0) touched.push(b);
              acc[b] += wVals[e] * near;
            }
          }
        }
      }
    }
    const sum = new Map();
    for (let t = 0; t < touched.length; t++) {
      const b = touched[t];
      sum.set(b, acc[b]);
      acc[b] = 0;
    }
    return sum;
  });
  waist.forEach((i, k) => { weights[i] = even[k]; });

  // joints sit in the cloth itself
  const jointAt = (c, y) => {
    let sx = 0, sz = 0, n = 0;
    for (const i of skirt) {
      if (Math.abs(P.getY(i) - y) > 0.35 || Math.abs(around(P.getX(i), P.getZ(i)) - c) > 0.5) continue;
      sx += P.getX(i); sz += P.getZ(i); n++;
    }
    if (n) return new THREE.Vector3(sx / n, y, sz / n);
    const a = THREE.MathUtils.degToRad(COAT.first + c * step), r = 1.1 - y * 0.12;
    return new THREE.Vector3(Math.sin(a) * r, y, COAT.centreZ + Math.cos(a) * r * 0.75);
  };
  const bones = [...old.bones], inverses = old.boneInverses.map((m) => m.clone());
  const first = bones.length;
  for (let c = 0; c < COAT.count; c++) {
    let parent = old.bones[spine], parentInv = old.boneInverses[spine];
    const tip = jointAt(c, COAT.hem);
    COAT.joints.forEach((y, k) => {
      const at = jointAt(c, y);
      const bone = new THREE.Bone();
      bone.name = `coat${c}${'abc'[k]}`;
      const bind = new THREE.Matrix4().makeTranslation(at);
      new THREE.Matrix4().multiplyMatrices(parentInv, bind).decompose(bone.position, bone.quaternion, bone.scale);
      if (k === COAT.joints.length - 1) bone.userData.tip = tip.clone().sub(at).toArray();
      parent.add(bone);
      parent = bone;
      parentInv = bind.clone().invert();
      bones.push(bone);
      inverses.push(parentInv);
    });
  }

  for (const i of skirt) {
    const y = P.getY(i), c = around(P.getX(i), P.getZ(i));
    const c0 = Math.min(COAT.count - 2, Math.floor(c)), fc = c - c0;
    // blend across the joints above and below
    const js = COAT.joints;
    let k = js.length - 1;
    while (k > 0 && y > js[k]) k--;
    let k1 = k, f = 0;
    const soft = 0.3;
    if (k + 1 < js.length && y - js[k + 1] < soft) { k1 = k + 1; f = 0.5 * (1 - (y - js[k + 1]) / soft); }
    else if (k > 0 && js[k] - y < soft) { k1 = k - 1; f = 0.5 * (1 - (js[k] - y) / soft); }
    const w = weights[i];
    w.clear();
    const id = (cc, kk) => first + cc * js.length + kk;
    for (const [cc, a] of [[c0, 1 - fc], [c0 + 1, fc]]) {
      w.set(id(cc, k), a * (1 - f));
      if (k1 !== k) w.set(id(cc, k1), a * f);
    }
  }

  const J = new Uint16Array(P.count * 4), W = new Float32Array(P.count * 4);
  weights.forEach((w, i) => {
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, e) => s + e[1], 0) || 1;
    top.forEach(([b, v], k) => { J[i * 4 + k] = b; W[i * 4 + k] = v / sum; });
  });
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(J, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(W, 4));
  mesh.geometry = geo;
  mesh.bind(new THREE.Skeleton(bones, inverses), mesh.bindMatrix);
}

export const coatChains = Array.from({ length: COAT.count }, (_, c) => COAT.joints.map((_j, k) => `coat${c}${'abc'[k]}`));
