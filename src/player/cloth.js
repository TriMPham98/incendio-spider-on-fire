import * as THREE from 'three';
import { isInSanctuary } from '../world/config.js';

// ===========================================================================
// Loose cloth: chains of bones that trail the body with inertia, air drag and gravity,
// and are pushed aside by the legs. Runs after the body is posed and planted.
//   createCloth  simulates chains that already exist in a skeleton
//   addCoatBones gives Noir's coat, which ships without any, a skirt of its own
// ===========================================================================

const STEP = 1 / 60;
const LIE = 0.065; // m the middle of cloth lies above what it rests on: its own folds, and flashing on a roof
const FACE = 0.05; // m it hangs off the inner face of a parapet
const SETTLE = [0.8, 2.6]; // s on a ledge over which a heavy coat comes to rest
const HEEL = 0.07, BOOT_R = 0.1; // m a heel stands out behind the ankle, and the room a boot needs in the coat
const PASSES = 3; // of laying the coat over the legs
const SPREAD = 0.5; // of its width a skirt keeps when it trails behind a crouch
const WRING = 0.6; // rad it may twist from one joint to the next
const CROOK_SAG = 1.2; // m cloth drops per metre it reaches in behind a parapet corner
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const _m1 = new THREE.Vector3(), _m2 = new THREE.Vector3();
const pos = (b, out) => out.setFromMatrixPosition(b.matrixWorld);
const quat = (b, out) => { b.matrixWorld.decompose(_m1, out, _m2); return out; };

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _rq = new THREE.Quaternion(), _axis = new THREE.Vector3();
const _axis2 = new THREE.Vector3(), _tq = new THREE.Quaternion();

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
      side: 0, across: null,
    })));
  }
  if (cfg.sheet) for (let c = 0; c + 1 < list.length; c++) list[c].forEach((s, i) => { s.side = s.rest.distanceTo(list[c + 1][i].rest); });

  // which way the cloth runs from chain to chain, in each bone's space
  if (cfg.sheet) list.forEach((ch, c) => ch.forEach((s, i) => {
    const l = list[Math.max(0, c - 1)][i], r = list[Math.min(list.length - 1, c + 1)][i];
    s.across = r.rest.clone().sub(l.rest).applyQuaternion(quat(s.bone, _q).clone().invert());
  }));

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

  // Which side of each leg bone the cloth belongs on, kept in that bone's own frame. Seen from the body, a shin
  // folded up behind him has no outer side, and the back of the coat would settle in front of the leg.
  const under = cfg.sheet ? [
    ...caps.map(([a, b]) => ({ a, b, r: cfg.legs })),
    ...legs.filter((l) => l.toeBone).map((l) => ({ a: l.end, b: l.toeBone, r: BOOT_R })),
  ].map((u) => ({ ...u, from: new THREE.Vector3(), along: new THREE.Vector3(), q: new THREE.Quaternion() })) : [];
  if (cfg.sheet) for (const ch of list) {
    const outward = _a.copy(ch[0].out).applyQuaternion(quat(ch[0].bone.parent, _q));
    for (const s of ch) s.over = under.map(({ a }) => outward.clone().applyQuaternion(quat(a, _q).invert()));
  }

  // the boots, which a crouch raises onto the toes: a heel stands out behind the ankle, where only cloth is
  const heels = cfg.sheet ? legs.map((l) => {
    const at = pos(l.end, new THREE.Vector3());
    return { bone: l.end, local: l.end.worldToLocal(new THREE.Vector3(at.x, at.y - 0.04, at.z - HEEL)), a: at, b: new THREE.Vector3(), shin: l.lower, c: new THREE.Vector3() };
  }) : [];

  // Let the coat open at the hips when a knee rises. The first free
  // joint sits below the thigh, so rotating that joint alone cannot
  // move the edge beside the belt. Translate the chain roots in the
  // pelvis frame, fading into the belt via the existing skin weights.
  const openings = cfg.sheet && list.length ? legs.map((_, i) => {
    const pelvis = list[0][0].bone.parent;
    const side = Math.sign(ends[2 * i][0].x - pos(pelvis, _a).x);
    const local = quat(pelvis, _q).invert();
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(local);
    const offset = new THREE.Vector3(side * 0.115, 0, -0.105).applyQuaternion(local)
      .divideScalar(pelvis.matrixWorld.getMaxScaleOnAxis());
    const panels = [0, 1].map(j => {
      const bone = list[side > 0 ? j : list.length - 1 - j][0].bone;
      return { bone, rest: bone.position.clone(), weight: j ? 0.5 : 1 };
    });
    return { thigh: ends[2 * i], forward, offset, panels, lift: 0 };
  }) : [];

  function openCoat(dt, airborne, reset) {
    for (const edge of openings) {
      const [hip, knee] = edge.thigh;
      const reach = _b.subVectors(knee, hip).normalize().dot(_c.copy(edge.forward).applyQuaternion(bodyQ));
      const lift = airborne ? THREE.MathUtils.smoothstep(reach, 0.08, 0.64) : 0;
      // Follow the knee immediately, then let the heavy fabric fall closed.
      edge.lift = reset || lift > edge.lift ? lift : THREE.MathUtils.damp(edge.lift, lift, 16, dt);
      for (const { bone, rest, weight } of edge.panels) bone.position.copy(rest).addScaledVector(edge.offset, weight * edge.lift);
    }
  }

  const anchorPrev = new THREE.Vector3();
  const travel = new THREE.Vector3();
  const move = new THREE.Vector3(), bodyQ = new THREE.Quaternion();
  let fresh = true, acc = 0;
  let turn = 0; // 0..1 how far the bones turn to face the way the cloth lies
  let still = 0; // s the hero has sat still on a ledge

  // Walk down a chain: place each joint from its parent, then call fn(segment, base, parentQuat, rest tip)
  function walk(ch, S, fn) {
    const top = ch[0].bone;
    quat(top.parent, _pq);
    pos(top, _a);
    for (let i = 0; i < ch.length; i++) {
      const s = ch[i];
      _rq.multiplyQuaternions(_pq, s.bind); // unswung orientation
      _axis.copy(s.axis).applyQuaternion(_rq);
      s.base.copy(_a);
      fn(s, _axis, _rq, s.len * S, i);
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
    if (ledge.spire && Math.hypot(p.x - ledge.spireX, p.z - ledge.spireZ) > ledge.spireR + 0.08) return;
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

  // In a pew the cloth lies on the bench, behind the hips, between the back rest and the carved ends. As he sits
  // down the hem is still in front of the bench: it is gathered up and swept back with him, not left to hang there.
  // Once he has settled, what has no room behind him may lie beside the thighs, up to the front edge.
  function onSeat({ p, base }, hips, S, seat) {
    const y = seat.lid + LIE * 0.5 * S;
    if (p.y < y + 0.1) p.addScaledVector(seat.dir, Math.min(0, hips + Math.max(0, seat.front - 0.04 - hips) * seat.eased - p.dot(seat.dir)));
    if (p.y < seat.top + 0.7) p.addScaledVector(seat.dir, Math.max(0, seat.back + 0.03 - p.dot(seat.dir)));
    _axis2.set(seat.dir.z, 0, -seat.dir.x);
    const across = p.dot(_axis2);
    p.addScaledVector(_axis2, clamp(across, seat.left, seat.right) - across);
    // a heavy hem that meets the carved end folds down on the bench, it does not stand up against it
    if (cfg.sheet && base.y < y + 0.2 * S) p.y += (Math.min(p.y, y + 0.03 * S) - p.y) * seat.eased;
    p.y = Math.max(p.y, y);
  }

  // Cloth hangs around the finial of a spire, not through it.
  function offOrb(p, { spireX, spireZ, orbY, orbR }) {
    const dx = p.x - spireX, dy = p.y - orbY, dz = p.z - spireZ, d = Math.hypot(dx, dy, dz), r = orbR + 0.04;
    if (!orbR || d >= r || d < 1e-5) return;
    p.set(spireX + (dx * r) / d, orbY + (dy * r) / d, spireZ + (dz * r) / d);
  }

  // On a ledge the open front of a long coat falls behind the boots. A stretch of cloth spans a whole
  // boot, so it is tested along its length and not only at its joints.
  function behindBoots({ p, base }, S, dir) {
    for (const h of heels) {
      for (const [from, to] of [[h.a, h.b], [h.c, h.a]]) {
        for (const t of [0.35, 0.6, 0.85, 1]) {
          _b.lerpVectors(base, p, t);
          _axis.subVectors(to, from);
          const u = clamp(_d.subVectors(_b, from).dot(_axis) / _axis.lengthSq(), 0, 1);
          _b.sub(from).addScaledVector(_axis, -u);
          const back = -_b.dot(dir), r = BOOT_R * S, lat2 = _b.addScaledVector(dir, back).lengthSq();
          if (lat2 < r * r) p.addScaledVector(dir, -Math.max(0, Math.sqrt(r * r - lat2) - back) / t);
        }
      }
    }
  }

  // Pushed back, the front edges may not pass through the cloth that hangs behind them: from either edge
  // round to the middle, each chain stays a little further back than the one before.
  function keepOrder(S, dir) {
    const mid = (list.length - 1) / 2;
    for (const [from, by] of [[0, 1], [list.length - 1, -1]]) {
      for (let c = from; Math.abs(c + by - from) <= mid; c += by) {
        list[c].forEach((s, i) => {
          const n = list[c + by][i], gap = (c === from ? 0.35 : 0.18) * s.len * S - _b.subVectors(s.p, n.p).dot(dir);
          if (gap > 0) n.p.addScaledVector(dir, -gap);
        });
      }
    }
    // and below the hips they lie side by side, not bunched on top of each other
    _d.set(dir.z, 0, -dir.x);
    for (let c = 0; c + 1 < list.length; c++) {
      for (let i = 1; i < list[c].length; i++) {
        const s = list[c][i], n = list[c + 1][i], gap = SPREAD * s.side * S - _b.subVectors(s.p, n.p).dot(_d);
        if (gap > 0) { s.p.addScaledVector(_d, gap / 2); n.p.addScaledVector(_d, -gap / 2); }
      }
    }
  }

  const sample = new THREE.Vector3(), push = new THREE.Vector3();
  // How far `p` has to move to lie over leg bone `i`, on the side that `s` belongs on. False if it is clear.
  function overLeg(p, s, i, S) {
    const { from, along, q, r: thick } = under[i], r = thick * S;
    const len2 = along.lengthSq(), t = _d.subVectors(p, from).dot(along) / len2;
    if (t < 0 || t > 1.15) return false;
    _d.addScaledVector(along, -t);
    push.copy(s.over[i]).applyQuaternion(q);
    push.addScaledVector(along, -push.dot(along) / len2);
    if (push.lengthSq() < 0.02) return false;
    push.normalize();
    const side = _d.dot(push), lat2 = _d.addScaledVector(push, -side).lengthSq();
    if (lat2 >= r * r) return false;
    const gap = Math.sqrt(r * r - lat2) - side;
    if (gap <= 0) return false;
    push.multiplyScalar(gap);
    return true;
  }

  // Lay the coat over the legs. The spans are longer than a shin is wide, so a joint can clear a leg while the
  // fabric between it and the next one passes straight through: the cloth is tested along and across as well.
  function drape(S) {
    for (const u of under) { pos(u.a, u.from); pos(u.b, u.along).sub(u.from); quat(u.a, u.q); }
    for (let pass = 0; pass < PASSES; pass++) {
      for (let c = 0; c < list.length; c++) {
        const ch = list[c];
        for (let k = 0; k < ch.length; k++) {
          const s = ch[k], above = k ? ch[k - 1].p : s.base, beside = list[c + 1]?.[k];
          for (let i = 0; i < under.length; i++) {
            if (overLeg(s.p, s, i, S)) s.p.add(push);
            for (const t of [0.35, 0.7]) if (overLeg(sample.lerpVectors(above, s.p, t), s, i, S)) {
              s.p.addScaledVector(push, k ? 1 : 1 / t);
              if (k) above.addScaledVector(push, 1 - t); // the first joint hangs from the belt
            }
            if (beside && overLeg(sample.lerpVectors(s.p, beside.p, 0.5), s, i, S)) { s.p.add(push); beside.p.add(push); }
          }
        }
        walk(ch, S, constrain);
      }
    }
  }

  function step(S, floor, share, wall, ledge, sheltered, airborneCoat, seat) {
    if (ledge && !sheltered) blow(ledge);
    for (const ch of list) {
      walk(ch, S, (s, axis, rq, len) => {
        // velocity: own inertia, eased toward the body's, slowed by the air
        _c.copy(s.p).sub(s.prev);
        s.prev.copy(s.p);
        _c.addScaledVector(_d.copy(share).sub(_c), cfg.settle).multiplyScalar(1 - cfg.drag);
        // A sudden catch can otherwise carry a whole panel across a leg in a single step.
        if (airborneCoat) _c.sub(share).clampLength(0, 0.1 * S).add(share);
        s.p.add(_c);
        s.p.y -= cfg.gravity * STEP * STEP;
        if (ledge) {
          if (!cfg.sheet && !sheltered) s.p.add(wind); // a heavy coat hangs still where a hood flutters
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
    if (cfg.sheet && !ledge) drape(S);
    if (heels.length && ledge) {
      for (const ch of list) for (const s of ch) behindBoots(s, S, ledge.dir);
      keepOrder(S, ledge.dir);
    }
    if (caps.length || floor > -Infinity || wall) {
      for (const ch of list) {
        for (const s of ch) {
          for (let i = 0; i < ends.length && !(cfg.sheet && !ledge); i++) { // else drape() did it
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
          if (ledge) {
            offLedge(s, floor + LIE * S, ledge);
            if (ledge.spire) offOrb(s.p, ledge);
          }
          else if (s.p.y < floor + LIE * S) s.p.y = floor + LIE * S;
          if (seat) onSeat(s, ch[0].base.dot(seat.dir), S, seat);
          if (wall) {
            const dist = _b.copy(s.p).sub(wall.point).dot(wall.normal);
            if (dist < 0) s.p.addScaledVector(wall.normal, -dist);
          }
        }
      }
    }
  }

  return {
    /** S: world scale of the rig; floor: ground height, or -Infinity off the ground; wall: { point, normal } or null; ledge: see ledge.js; seat: see bodyContacts.js. */
    update(dt, S, floor, wall = null, ledge = null, seat = null) {
      if (!list.length) return;
      const clearance = floor + LIE * S;
      const top = list[0][0].bone.parent;
      top.updateWorldMatrix(true, false);
      pos(top, _c);
      const sheltered = isInSanctuary(_c);
      move.copy(_c).sub(anchorPrev);
      anchorPrev.copy(_c);
      readLegs();
      for (const h of heels) { pos(h.bone, h.a); h.bone.localToWorld(h.b.copy(h.local)); pos(h.shin, h.c).lerp(h.a, 0.6); }
      quat(top, bodyQ);
      const airborneCoat = cfg.sheet && !ledge && !wall && floor === -Infinity;
      const reset = fresh || move.lengthSq() > 9;
      openCoat(dt, airborneCoat, reset);
      for (const ch of list) { ch.forEach((s) => s.bone.quaternion.copy(s.bind)); ch[0].bone.updateMatrixWorld(true); }
      if (reset) { // first frame, respawn or teleport: start at rest
        fresh = false; acc = 0; move.set(0, 0, 0);
        // When spawning in flight the legs may already be folded. Start
        // the tails behind them instead of dropping through the boots.
        if (airborneCoat) _axis2.copy(openings[0].forward).applyQuaternion(bodyQ);
        for (const ch of list) walk(ch, S, (s, axis, rq, len, i) => {
          _c.copy(axis);
          if (airborneCoat && i === 0) _c.addScaledVector(_axis2, -0.85).normalize();
          s.p.copy(s.base).addScaledVector(_c, len);
          s.prev.copy(s.p);
          s.from.copy(s.p);
        });
      }
      // A heavy coat settles on the stone and stays where it lies: the hem keeps its place while the hips
      // breathe above it. Simulated on, its folds crept and trembled for as long as he sat there.
      still = cfg.sheet && ledge && move.length() < 0.25 * S * Math.max(dt, STEP) ? still + dt : 0;
      const rest = THREE.MathUtils.smoothstep(still, SETTLE[0], SETTLE[1]);
      if (rest > 0) for (const ch of list) for (const s of ch) s.p.copy(s.from);
      acc = rest < 1 ? Math.min(acc + dt, STEP * 4) : 0;
      const n = Math.floor(acc / STEP + 1e-4);
      if (n > 0) {
        const share = travel.copy(move).multiplyScalar(STEP / Math.max(dt, STEP * 0.25)); // body travel per step
        for (let i = 0; i < n; i++) {
          // Every substep sees the final animated hips. Express the coat in that
          // moving frame, leaving exactly one step of travel for its inertia.
          // Shift both Verlet samples so the change of frame adds no velocity.
          if (airborneCoat) {
            _c.copy(share).negate();
            if (i === 0) _c.add(move);
            for (const ch of list) for (const s of ch) { s.p.add(_c); s.prev.add(_c); }
          }
          step(S, floor, share, wall, ledge, sheltered, airborneCoat, seat);
          if (rest > 0) for (const ch of list) for (const s of ch) s.p.lerp(s.prev, rest);
        }
        acc -= n * STEP;
      } else if (rest === 0) for (const ch of list) for (const s of ch) { s.p.add(move); s.prev.add(move); } // high refresh rates: ride along
      for (const ch of list) for (const s of ch) s.from.copy(s.p); // where it lies, before it is fitted to the hips
      turn = clamp(turn + (ledge ? dt : -dt) / 0.4, 0, 1);
      // aim the bones at the particles
      for (let c = 0; c < list.length; c++) {
        const ch = list[c], left = list[Math.max(0, c - 1)], right = list[Math.min(list.length - 1, c + 1)];
        let twist = 0;
        walk(ch, S, (s, axis, rq, len, i) => {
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
          if (seat) for (let k = 0; k < 3; k++) { // as above, for the bench
            onSeat(s, ch[0].base.dot(seat.dir), S, seat);
            s.p.sub(s.base).setLength(len).add(s.base);
          }
          _b.copy(s.p).sub(s.base).normalize();
          _q.setFromUnitVectors(axis, _b).multiply(rq);
          if (cfg.sheet && turn > 0) {
            // Swung back flat behind the legs the front edges still faced forward, and the lining came through.
            _c.copy(s.across).applyQuaternion(_q);
            _c.addScaledVector(_b, -_c.dot(_b));
            _d.subVectors(right[i].from, left[i].from);
            _d.addScaledVector(_b, -_d.dot(_b));
            if (_c.lengthSq() > 1e-8 && _d.lengthSq() > 1e-6) {
              // a little more at each joint: all in one it would wring the cloth
              const ang = Math.atan2(_axis2.crossVectors(_c, _d).dot(_b), _c.dot(_d));
              twist = clamp(ang, twist - WRING, twist + WRING);
              _q.premultiply(_tq.setFromAxisAngle(_b, twist * turn));
            }
          }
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

/** Vertices of the small separate pieces at the waist: the holster under the coat, buckles and pouches. */
function beltGear(geo) {
  const P = geo.attributes.position, I = geo.index, root = new Int32Array(P.count).map((_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  const at = new Map();
  for (let i = 0; i < P.count; i++) { // seams split vertices that lie in one place
    const key = `${P.getX(i).toFixed(4)},${P.getY(i).toFixed(4)},${P.getZ(i).toFixed(4)}`;
    if (at.has(key)) root[find(i)] = find(at.get(key)); else at.set(key, i);
  }
  for (let t = 0; t < I.count; t += 3) {
    const a = find(I.getX(t));
    root[find(I.getX(t + 1))] = a;
    root[find(I.getX(t + 2))] = a;
  }
  const boxes = new Map(), p = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    const r = find(i);
    if (!boxes.has(r)) boxes.set(r, new THREE.Box3());
    boxes.get(r).expandByPoint(p.fromBufferAttribute(P, i));
  }
  const gear = new Set();
  for (let i = 0; i < P.count; i++) {
    const { min, max } = boxes.get(find(i));
    if (max.y - min.y < 1 && min.y > 2.9 && max.y < 4.4 && min.x > -1 && max.x < 1) gear.add(i);
  }
  return gear;
}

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

  const gear = beltGear(geo);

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
    if (gear.has(i)) {
      // Hung from the belt. It followed the thigh, which pushed the holster out through the coat in a crouch.
      for (const t of thighs) { add(spine, w.get(t) ?? 0); w.delete(t); }
      weights.push(w);
      continue;
    }
    const hung = [...spines].reduce((s, b) => s + (w.get(b) ?? 0), 0);
    const outside = Math.hypot(x / 0.72, (z + 0.1) / 0.5) > 0.85;
    const coat = stray > 0.05 || (y < 3 ? hung > 0.5 && hung < 0.7 : outside && hung > 0.05);
    if (coat && y < 3.8) for (const t of thighs) { add(spine, w.get(t) ?? 0); w.delete(t); }
    // Ease the back of the trousers into the pelvis. The original rigid
    // thigh weights drove the seat through the coat on the downswing.
    if (!coat && y > 2.6 && y < COAT.top) {
      const hold = THREE.MathUtils.smoothstep(y, 2.6, COAT.top) * (1 - THREE.MathUtils.smoothstep(z, -0.3, 0.15));
      for (const t of thighs) if (w.has(t)) {
        const v = w.get(t);
        add(spine, v * hold);
        w.set(t, v * (1 - hold));
      }
    }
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

  // how far the cloth at a height has gone over from the hips to the skirt, all of it below the belt.
  // Gone over all at once, a crouch folded the coat into a ledge across the seat.
  const hangs = (y, c) => {
    // The front edges need to move freely higher up than the seat.
    const mid = (COAT.count - 1) / 2;
    const edge = THREE.MathUtils.smoothstep(Math.abs(c - mid), mid - 2, mid);
    return 1 - THREE.MathUtils.smoothstep(y, COAT.top - 0.6 + 0.34 * edge, COAT.top + 0.4);
  };
  const id = (c, k) => first + c * COAT.joints.length + k;
  for (const i of skirt) {
    const y = P.getY(i), c = around(P.getX(i), P.getZ(i));
    const c0 = Math.min(COAT.count - 2, Math.floor(c)), fc = c - c0;
    // blend across the joints above and below
    const js = COAT.joints;
    let k = js.length - 1;
    while (k > 0 && y > js[k]) k--;
    let k1 = k, f = 0;
    const soft = 0.42;
    if (k + 1 < js.length && y - js[k + 1] < soft) { k1 = k + 1; f = 0.5 * (1 - (y - js[k + 1]) / soft); }
    else if (k > 0 && js[k] - y < soft) { k1 = k - 1; f = 0.5 * (1 - (js[k] - y) / soft); }
    const w = weights[i], h = hangs(y, c);
    w.clear();
    for (const [cc, a] of [[c0, 1 - fc], [c0 + 1, fc]]) {
      w.set(id(cc, k), a * (1 - f) * h);
      if (k1 !== k) w.set(id(cc, k1), a * f * h);
    }
    if (h < 1) w.set(spine, 1 - h);
  }
  for (const i of waist) {
    const x = P.getX(i), z = P.getZ(i), c = around(x, z), c0 = Math.min(COAT.count - 2, Math.floor(c));
    const front = Math.abs(THREE.MathUtils.radToDeg(Math.atan2(x, z - COAT.centreZ))); // the coat is open there
    const cloth = THREE.MathUtils.smoothstep(front, COAT.first - 15, COAT.first), h = hangs(P.getY(i), c) * cloth;
    const w = weights[i];
    // down to where the skirt begins the hips alone take over from the back; the seat never follows a thigh
    const lower = cloth * (1 - THREE.MathUtils.smoothstep(P.getY(i), COAT.top, COAT.top + 0.6));
    for (const [b, v] of [...w]) {
      const part = thighs.has(b) ? cloth : b === spine ? 0 : lower;
      if (part > 0) { w.set(b, v * (1 - part)); w.set(spine, (w.get(spine) ?? 0) + v * part); }
    }
    if (h <= 0) continue;
    const body = [...w].sort((a, b) => b[1] - a[1]).slice(0, 2), kept = body.reduce((a, e) => a + e[1], 0);
    w.clear();
    for (const [b, v] of body) w.set(b, (v / kept) * (1 - h));
    w.set(id(c0, 0), (1 - c + c0) * h);
    w.set(id(c0 + 1, 0), (c - c0) * h);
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
