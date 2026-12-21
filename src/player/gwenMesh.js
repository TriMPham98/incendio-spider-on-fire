import * as THREE from 'three';

// ===========================================================================
// Gwen's hands and shoes. Her mesh is coarse and each finger ships with two bones, so a fist folded
// at one hard corner. This rounds the hands off with a finer mesh, then splits the last bone of every
// finger and thumb so they bend in three places like everyone else's (handPoses.js). The shoes get a
// finer mesh too, and bend over the whole ball of the foot instead of along one line.
// Runs once on the loaded model, in the pose its skin was painted in.
// ===========================================================================

const LEVELS = 2; // times every edge of a hand is halved; a shoe's are halved once
const ROUND = 0.75; // how far a new point goes out to the curve its neighbours' normals describe
const SPLIT = 0.54; // where the last joint sits between the middle joint and the fingertip
const FOLD = 0.2; // of that length, how far to either side of the joint the skin is shared

const CREASE = 0.03; // m to either side of the ball of the foot over which a shoe bends

const isFoot = (bone) => /^Bip001_[LR]_(Foot|Toe0)/.test(bone.name);
const isHand = (bone) => /^Bip001_[LR]_(Hand|Finger)/.test(bone.name);
const key = (p) => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;

/** The mesh as plain arrays that can grow. */
export function openMesh(mesh) {
  const geo = mesh.geometry, attrs = {};
  for (const [name, a] of Object.entries(geo.attributes)) {
    attrs[name] = { size: a.itemSize, data: Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize)) };
  }
  return { mesh, attrs, index: Array.from(geo.index.array), count: geo.attributes.position.count };
}

const vec = ({ data }, i) => new THREE.Vector3().fromArray(data, i * 3);

/** Share of a point that hangs on the bones `which` picks. */
function shareOf(which, { mesh, attrs }, i) {
  let sum = 0;
  for (let k = 0; k < 4; k++) if (which(mesh.skeleton.bones[attrs.skinIndex.data[i * 4 + k]])) sum += attrs.skinWeight.data[i * 4 + k];
  return sum;
}

function setSkin({ attrs }, i, mix) {
  const top = [...mix].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const total = top.reduce((sum, [, w]) => sum + w, 0) || 1;
  for (let k = 0; k < 4; k++) {
    attrs.skinIndex.data[i * 4 + k] = top[k]?.[0] ?? 0;
    attrs.skinWeight.data[i * 4 + k] = (top[k]?.[1] ?? 0) / total;
  }
}

function addSkin({ attrs }, i, mix, share = 1) {
  for (let k = 0; k < 4; k++) {
    const w = attrs.skinWeight.data[i * 4 + k] * share, j = attrs.skinIndex.data[i * 4 + k];
    if (w > 0) mix.set(j, (mix.get(j) ?? 0) + w);
  }
  return mix;
}

/** Geometry from the arrays of an opened mesh. */
export function closeMesh({ mesh, attrs, index }) {
  const geo = mesh.geometry.clone();
  for (const [name, { size, data }] of Object.entries(attrs)) {
    geo.setAttribute(name, name === 'skinIndex' ? new THREE.Uint16BufferAttribute(data, size) : new THREE.Float32BufferAttribute(data, size));
  }
  geo.setIndex(index);
  return geo;
}

/** Halve every edge between vertices that `pick(part, i)` accepts. `alone`: they touch no other skin, which saves looking at it. Glove and fingers are separate meshes, so what decides an edge is only its two ends. */
export function refine(parts, pick, alone = false) {
  const picked = parts.map((part) => Array.from({ length: part.count }, (_, i) => pick(part, i)));
  // one normal per place, or the seams would come apart as the skin rounds out
  const normals = new Map();
  for (const [n, part] of parts.entries()) for (let i = 0; i < part.count; i++) {
    if (alone && !picked[n][i]) continue;
    const k = key(vec(part.attrs.position, i));
    normals.set(k, (normals.get(k) ?? new THREE.Vector3()).add(vec(part.attrs.normal, i)));
  }
  for (const n of normals.values()) n.normalize();
  // a hard edge, like the rim of a sole, stays where it is: 1 on smooth skin, 0 where the faces disagree
  const soft = new Map();
  for (const [n, part] of parts.entries()) for (let i = 0; i < part.count; i++) {
    if (alone && !picked[n][i]) continue;
    const k = key(vec(part.attrs.position, i)), agree = THREE.MathUtils.smoothstep(vec(part.attrs.normal, i).dot(normals.get(k)), 0.8, 0.95);
    soft.set(k, Math.min(soft.get(k) ?? 1, agree));
  }
  for (const [n, part] of parts.entries()) {
    const { attrs } = part, inside = picked[n];
    const middles = new Map();
    const middle = (a, b) => {
      if (!inside[a] || !inside[b]) return -1;
      const edge = a < b ? `${a},${b}` : `${b},${a}`;
      if (middles.has(edge)) return middles.get(edge);
      const at = part.count++;
      middles.set(edge, at);
      const pa = vec(attrs.position, a), pb = vec(attrs.position, b), mid = pa.clone().lerp(pb, 0.5), out = new THREE.Vector3();
      for (const p of [pa, pb]) {
        const n = normals.get(key(p));
        out.addScaledVector(n, -0.5 * ROUND * Math.min(soft.get(key(pa)), soft.get(key(pb))) * mid.clone().sub(p).dot(n));
      }
      for (const [name, { size, data }] of Object.entries(attrs)) {
        if (name === 'position') data.push(...mid.add(out));
        else if (name === 'normal') data.push(...vec(attrs.normal, a).add(vec(attrs.normal, b)).normalize());
        else for (let k = 0; k < size; k++) data.push((data[a * size + k] + data[b * size + k]) / 2);
      }
      setSkin(part, at, addSkin(part, b, addSkin(part, a, new Map())));
      return at;
    };
    const index = [];
    for (let t = 0; t < part.index.length; t += 3) {
      const v = part.index.slice(t, t + 3), m = v.map((a, k) => middle(a, v[(k + 1) % 3]));
      const cut = m.filter((x) => x >= 0).length;
      if (cut === 3) index.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], ...m);
      else if (cut === 1) { // the edge of the hand or shoe: a triangle with two corners on it
        const k = m.findIndex((x) => x >= 0);
        index.push(v[k], m[k], v[(k + 2) % 3], m[k], v[(k + 1) % 3], v[(k + 2) % 3]);
      } else index.push(...v);
    }
    part.index = index;
  }
}

/** Give the last bone of every finger a child, and hand it the skin beyond. */
function addTips(parts) {
  const bones = new Set(parts.flatMap((p) => p.mesh.skeleton.bones).filter((b) => /^Bip001_[LR]_Finger\d1(_\d+)?$/.test(b.name)));
  const added = new Map(parts.map((p) => [p, { bones: [], inverses: [] }]));
  const p = new THREE.Vector3();
  for (const bone of bones) {
    // the skin along the bone (+x), as far as the fingertip
    const held = [];
    let tip = 0;
    for (const part of parts) {
      const j = part.mesh.skeleton.bones.indexOf(bone);
      if (j < 0) continue;
      const toBone = part.mesh.skeleton.boneInverses[j].clone().multiply(part.mesh.bindMatrix);
      for (let i = 0; i < part.count; i++) {
        const mix = addSkin(part, i, new Map());
        if (!mix.get(j)) continue;
        const x = p.copy(vec(part.attrs.position, i)).applyMatrix4(toBone).x;
        if (mix.get(j) > 0.5) tip = Math.max(tip, x);
        held.push({ part, i, j, mix, x });
      }
    }
    const end = new THREE.Bone();
    end.name = bone.name.replace(/1(_\d+)?$/, '2');
    end.position.x = SPLIT * tip;
    bone.add(end);
    const move = new THREE.Matrix4().makeTranslation(-end.position.x, 0, 0);
    for (const [part, more] of added) {
      const { skeleton } = part.mesh, j = skeleton.bones.indexOf(bone);
      if (j < 0) continue;
      more.bones.push(end);
      more.inverses.push(move.clone().multiply(skeleton.boneInverses[j]));
    }
    for (const { part, i, j, mix, x } of held) {
      const past = THREE.MathUtils.smoothstep(x / tip, SPLIT - FOLD, SPLIT + FOLD), w = mix.get(j);
      if (!past) continue;
      mix.set(j, w * (1 - past));
      mix.set(part.mesh.skeleton.bones.length + added.get(part).bones.indexOf(end), w * past);
      setSkin(part, i, mix);
    }
  }
  return added;
}

/** Share the skin round the ball of each foot between foot and toes by how far along the shoe it is. */
function softenShoes(parts) {
  const p = new THREE.Vector3();
  for (const part of parts) {
    const { bones, boneInverses } = part.mesh.skeleton;
    for (const toe of bones.filter((b) => /^Bip001_[LR]_Toe0/.test(b.name))) {
      const t = bones.indexOf(toe), f = bones.indexOf(toe.parent);
      const toBone = boneInverses[t].clone().multiply(part.mesh.bindMatrix), metre = p.setFromMatrixScale(toBone).x; // the toe bone runs along +x
      for (let i = 0; i < part.count; i++) {
        const mix = addSkin(part, i, new Map()), held = (mix.get(t) ?? 0) + (mix.get(f) ?? 0);
        if (!held) continue;
        const past = THREE.MathUtils.smoothstep(p.copy(vec(part.attrs.position, i)).applyMatrix4(toBone).x / metre, -CREASE, CREASE);
        mix.set(t, held * past);
        mix.set(f, held * (1 - past));
        setSkin(part, i, mix);
      }
    }
  }
}

export function refineMesh(scene) {
  const parts = [], onHand = (part, i) => shareOf(isHand, part, i) > 0.5;
  scene.traverse((o) => { if (o.isSkinnedMesh && o.skeleton.bones.some((b) => isHand(b) || isFoot(b))) parts.push(openMesh(o)); });
  for (let i = 0; i < LEVELS; i++) refine(parts, onHand);
  refine(parts, (part, i) => shareOf(isFoot, part, i) > 0.5);
  softenShoes(parts);
  const added = addTips(parts);
  for (const part of parts) {
    const { mesh } = part;
    mesh.geometry = closeMesh(part);
    const { bones, boneInverses } = mesh.skeleton, more = added.get(part);
    mesh.bind(new THREE.Skeleton([...bones, ...more.bones], [...boneInverses, ...more.inverses]), mesh.bindMatrix);
  }
}
