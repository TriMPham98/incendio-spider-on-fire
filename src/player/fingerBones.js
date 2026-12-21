import * as THREE from 'three';
import { cutGlove, cutSleeve, fairFold, refineGloves } from './noirGloves.js';
import { createHand } from './handPoses.js';

// ===========================================================================
// Noir's fingers. His mesh models every finger but ships with nothing below the wrist, so his
// hands stayed half open whatever they did. This gives each hand the same finger bones as
// Miles's skeleton (handPoses.js then poses them like anyone else's) and shares the skin out.
// ===========================================================================

// Joints of the model's left hand, root to tip, in the mesh's own units (1.95 m = 6 units).
// The right hand mirrors them in x.
const CHAINS = {
  f_index: [[2.115, 3.66, 0.385], [2.175, 3.51, 0.43], [2.145, 3.405, 0.432], [2.105, 3.335, 0.422]],
  f_middle: [[2.15, 3.645, 0.3], [2.222, 3.478, 0.342], [2.192, 3.374, 0.345], [2.155, 3.29, 0.344]],
  f_ring: [[2.15, 3.64, 0.22], [2.222, 3.478, 0.237], [2.197, 3.375, 0.254], [2.155, 3.285, 0.262]],
  f_pinky: [[2.13, 3.665, 0.15], [2.215, 3.503, 0.14], [2.19, 3.408, 0.154], [2.15, 3.32, 0.17]],
  thumb: [[1.915, 3.86, 0.18], [1.925, 3.7, 0.355], [1.888, 3.605, 0.385], [1.882, 3.47, 0.403]],
};
const NAMES = Object.keys(CHAINS);
const WEB = 0.07; // how far fingers share the skin between them
// where the skin goes over from one bone to the next, along the finger. The knuckle's share starts
// behind the joint and ends at the web, so the palm does not fold in with the finger.
const BENDS = [[-0.04, 0.09], [-0.035, 0.035], [-0.03, 0.03]];
// The thumb's first bone lies inside the palm, and takes the ball of the thumb along by degrees.
const THUMB_BENDS = [[-0.12, 0.26], ...BENDS.slice(1)];

const _a = new THREE.Vector3(), _b = new THREE.Vector3();

/** Distance along the joints `pts` of the point on them nearest to p; negative behind the first. */
function along(pts, p) {
  let best = Infinity, at = 0, start = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    _a.subVectors(pts[i + 1], pts[i]);
    const len = _a.length();
    _a.divideScalar(len);
    let t = Math.min(_b.subVectors(p, pts[i]).dot(_a), len);
    if (i > 0) t = Math.max(t, 0);
    const d = _b.addScaledVector(_a, -t).lengthSq();
    if (d < best) { best = d; at = start + t; }
    start += len;
  }
  return at;
}

/** The mesh as a graph: vertices split at seams count as one point. */
function weld(geo) {
  const P = geo.attributes.position, index = geo.index;
  const ids = new Map(), pts = [], of = [];
  for (let i = 0; i < P.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(P, i);
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    if (!ids.has(key)) { ids.set(key, pts.length); pts.push(p); }
    of.push(ids.get(key));
  }
  const links = pts.map(() => new Set());
  for (let i = 0; i < index.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = of[index.getX(i + k)], b = of[index.getX(i + (k + 1) % 3)];
      if (a !== b) { links[a].add(b); links[b].add(a); }
    }
  }
  return { pts, of, links };
}

/** Distance over the skin from `seed` to every point it is connected to. */
function overSkin({ pts, links }, seed) {
  const dist = new Map([[seed, 0]]);
  const heap = [[0, seed]];
  while (heap.length) {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = (i << 1) + 1, r = l + 1;
        let s = i;
        if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
        if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
        if (s === i) break;
        const t = heap[i]; heap[i] = heap[s]; heap[s] = t; i = s;
      }
    }
    const dAt = top[0], at = top[1];
    if (dAt > dist.get(at)) continue;
    for (const i of links[at]) {
      const d = dAt + pts[at].distanceTo(pts[i]);
      if (d < (dist.get(i) ?? Infinity)) {
        dist.set(i, d);
        let k = heap.push([d, i]) - 1;
        while (k > 0) {
          const p = (k - 1) >> 1;
          if (heap[p][0] <= heap[k][0]) break;
          const t = heap[p]; heap[p] = heap[k]; heap[k] = t; k = p;
        }
      }
    }
  }
  return dist;
}

/** Vertices of a geometry that lie on either glove. */
function onGloves(geo) {
  const skin = weld(geo), on = new Uint8Array(skin.pts.length);
  for (const sign of [1, -1]) {
    const queue = [nearest(skin, new THREE.Vector3(...CHAINS.f_middle[3]).setX(CHAINS.f_middle[3][0] * sign))];
    on[queue[0]] = 1;
    for (let at; (at = queue.pop()) !== undefined;) for (const i of skin.links[at]) if (!on[i]) { on[i] = 1; queue.push(i); }
  }
  return skin.of.map((i) => on[i] === 1);
}

function nearest({ pts }, to) {
  let best = 0;
  pts.forEach((p, i) => { if (p.distanceToSquared(to) < pts[best].distanceToSquared(to)) best = i; });
  return best;
}

/** How a point is shared out over the fingers. */
function sharesOf(fingers, point) {
  const near = Math.min(...fingers.map((f) => f.dist.get(point)));
  const shares = fingers.map((f) => Math.exp(-(((f.dist.get(point) - near) / WEB) ** 2)));
  const all = shares.reduce((a, b) => a + b, 0);
  return shares.map((s) => s / all);
}

/** Smooth normals again for the points in `on`, after their skin has moved. */
function smooth(geo, skin, on) {
  const sums = new Map([...on].map((i) => [i, new THREE.Vector3()])), { index } = geo;
  for (let i = 0; i < index.count; i += 3) {
    const v = [0, 1, 2].map((k) => skin.of[index.getX(i + k)]);
    if (!sums.has(v[0])) continue;
    _a.subVectors(skin.pts[v[1]], skin.pts[v[0]]).cross(_b.subVectors(skin.pts[v[2]], skin.pts[v[0]]));
    for (const p of v) sums.get(p).add(_a);
  }
  skin.of.forEach((p, i) => { const n = sums.get(p); if (n) geo.attributes.normal.setXYZ(i, ...n.normalize()); });
}

export function addFingerBones(scene) {
  let mesh = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && (!mesh || o.geometry.attributes.position.count > mesh.geometry.attributes.position.count)) mesh = o; });
  const bones = [...mesh.skeleton.bones], inverses = mesh.skeleton.boneInverses.map((m) => m.clone());
  refineGloves(mesh, onGloves);
  const geo = mesh.geometry;
  const skin = weld(geo);
  const J0 = geo.attributes.skinIndex, W0 = geo.attributes.skinWeight;
  const J = new Uint16Array(J0.count * 4), W = new Float32Array(J0.count * 4);
  for (let i = 0; i < J.length; i++) {
    J[i] = J0.getComponent(i >> 2, i & 3);
    W[i] = W0.getComponent(i >> 2, i & 3);
  }

  const glove = new THREE.Float32BufferAttribute(new Float32Array(J0.count * 4), 4); // place on the hand, and 2 on leather

  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    const hand = bones.findIndex((b) => b.name === `hand${side}`);
    if (hand < 0) continue;
    const fingers = NAMES.map((name) => {
      const pts = CHAINS[name].map(([x, y, z]) => new THREE.Vector3(x * sign, y, z));
      // fingers lie closer together than they are thick: only the way over the skin tells them apart
      return { name, pts, dist: overSkin(skin, nearest(skin, pts[3])) };
    });

    const before = fingers.map(({ pts }) => pts.map((p) => p.clone())), fit = cutGlove(sign, fingers), place = new Map();
    bones[hand].userData.knuckles = before.slice(0, 4).map(([p]) => p.clone().applyMatrix4(inverses[hand]).toArray());
    for (const point of fingers[0].dist.keys()) {
      const p = skin.pts[point];
      place.set(point, fit(p, sharesOf(fingers, point), before.map((pts) => along(pts, p))));
    }
    skin.of.forEach((point, i) => {
      if (!place.has(point)) return;
      geo.attributes.position.setXYZ(i, ...skin.pts[point]);
      glove.setXYZW(i, ...place.get(point), 2);
    });

    for (const f of fingers) {
      const { name, pts } = f;
      f.first = bones.length;
      let parent = bones[hand], parentInv = inverses[hand];
      pts.forEach((at, k) => {
        const bone = new THREE.Bone();
        const end = k === pts.length - 1; // only marks the fingertip
        bone.name = end ? `${name}03${side}_end` : `${name}0${k + 1}${side}`;
        const bind = new THREE.Matrix4().makeTranslation(at);
        new THREE.Matrix4().multiplyMatrices(parentInv, bind).decompose(bone.position, bone.quaternion, bone.scale);
        parent.add(bone);
        parent = bone;
        parentInv = bind.clone().invert();
        if (!end) { bones.push(bone); inverses.push(parentInv); }
      });
      const knuckle = pts[0].distanceTo(pts[1]);
      f.knuckles = [0, knuckle, knuckle + pts[1].distanceTo(pts[2])];
    }

    // The sleeve, its lining and the end of the glove inside it belong to the forearm. Half of the lining
    // used to turn with the hand, and a bent wrist swung it out through the side of the cuff.
    const forearm = bones.findIndex((b) => b.name === `forearm${side}`);
    const wrist = new THREE.Vector3().setFromMatrixPosition(inverses[hand].clone().invert());
    const up = new THREE.Vector3().setFromMatrixPosition(inverses[forearm].clone().invert()).sub(wrist).normalize();
    const upperArm = bones.findIndex((b) => b.name === `upper_arm${side}`);
    const sleeve = new Set();
    for (let i = 0; i < J0.count; i++) {
      let on = 0;
      for (let k = 0; k < 4; k++) if (J[i * 4 + k] === hand || J[i * 4 + k] === forearm) on += W[i * 4 + k];
      const point = skin.of[i], p = skin.pts[point];
      // the belt's ties hang from the hands as well, but nowhere near the arm
      if (on > 0 && !fingers[0].dist.has(point) && p.distanceTo(wrist) < 1 && Math.abs(p.x) > 1.2) sleeve.add(point);
    }
    const middle = new THREE.Vector3(); // of the sleeve, which the bone is well off
    for (const point of sleeve) middle.addScaledVector(skin.pts[point], 1 / sleeve.size);
    for (const point of sleeve) cutSleeve(skin.pts[point], wrist, up, middle);
    skin.of.forEach((point, i) => { if (sleeve.has(point)) geo.attributes.position.setXYZ(i, ...skin.pts[point]); });
    for (let i = 0; i < J0.count; i++) {
      const on = (bone) => [0, 1, 2, 3].reduce((sum, k) => sum + (J[i * 4 + k] === bone ? W[i * 4 + k] : 0), 0);
      const held = on(hand), point = skin.of[i], at = _a.subVectors(skin.pts[point], wrist);
      if (!held || at.length() > 1) continue; // the belt's ties are weighted to the hands as well
      const sleeved = fingers[0].dist.has(point) ? THREE.MathUtils.smoothstep(at.dot(up), 0, 0.2) : 1;
      if (!sleeved) continue;
      const w = [held * (1 - sleeved), on(upperArm) * (1 - sleeved * Math.min(1, held * 3))];
      [hand, upperArm, forearm, 0].forEach((bone, k) => { J[i * 4 + k] = bone; W[i * 4 + k] = w[k] ?? (k === 2 ? 1 - w[0] - w[1] : 0); });
    }

    for (let i = 0; i < J0.count; i++) {
      const point = skin.of[i];
      if (!fingers[0].dist.has(point)) continue; // the sleeve and everything else
      const w = new Map();
      let held = 0;
      for (let k = 0; k < 4; k++) {
        const v = W[i * 4 + k];
        if (J[i * 4 + k] === hand) held += v;
        else if (v > 0) w.set(J[i * 4 + k], v);
      }
      if (held <= 0) continue;
      const shares = sharesOf(fingers, point);
      let palm = held;
      fingers.forEach((f, n) => {
        const share = held * shares[n];
        const s = along(f.pts, skin.pts[point]);
        // how far the point has gone over to each bone of the finger
        const past = (f.name === 'thumb' ? THUMB_BENDS : BENDS).map(([a, b], k) => THREE.MathUtils.smoothstep(s, f.knuckles[k] + a, f.knuckles[k] + b));
        past.forEach((v, k) => { w.set(f.first + k, share * (v - (past[k + 1] ?? 0))); });
        palm -= share * past[0];
      });
      w.set(hand, palm);
      const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top.reduce((s, e) => s + e[1], 0);
      for (let k = 0; k < 4; k++) {
        J[i * 4 + k] = top[k]?.[0] ?? 0;
        W[i * 4 + k] = Math.max(0, top[k]?.[1] ?? 0) / sum;
      }
    }

    const first = new Map(); // a vertex for every point
    skin.of.forEach((point, i) => { if (!first.has(point)) first.set(point, i); });
    const chain = (f) => [0, 1, 2].map((k) => bones[f.first + k]), moving = fingers.flatMap(chain), ease = moving.map((b) => b.quaternion.clone());
    scene.updateMatrixWorld(true);
    const posed = createHand(bones[hand], bones[forearm], fingers.slice(0, 4).map(chain), chain(fingers[4]), sign);
    const pose = (name) => { posed.pose(name, 1); scene.updateMatrixWorld(true); };
    const turns = (point) => {
      const sum = new THREE.Matrix4(), m = new THREE.Matrix4(), i = first.get(point) * 4;
      sum.elements.fill(0);
      for (let k = 0; k < 4; k++) if (W[i + k]) {
        m.multiplyMatrices(bones[J[i + k]].matrixWorld, inverses[J[i + k]]);
        m.elements.forEach((v, e) => { sum.elements[e] += v * W[i + k]; });
      }
      return sum;
    };
    const faired = fairFold(skin, fingers, pose, turns, (point) => [0, 4].map((n) => along(fingers[n].pts, skin.pts[point])));
    moving.forEach((b, k) => b.quaternion.copy(ease[k]));
    scene.updateMatrixWorld(true);
    skin.of.forEach((point, i) => { if (faired.has(point)) geo.attributes.position.setXYZ(i, ...skin.pts[point]); });
    smooth(geo, skin, place.keys());
  }

  geo.setAttribute('glove', glove);
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(J, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(W, 4));
  mesh.bind(new THREE.Skeleton(bones, inverses), mesh.bindMatrix);
}
