// Headless check for z-fighting: builds the real city and looks for drawn faces of different looks
// that lie in the same plane, overlap and can be seen.
// Usage: npm run check:zfight            (GAP=0.01 widens the search, LIST=200 prints more)
import * as THREE from 'three';
import { createCity } from '../src/world/city.js';

const GAP = Number(process.env.GAP ?? 0.004);   // m between planes that still counts as the same plane
const LIST = Number(process.env.LIST ?? 40);
const MIN_AREA = 0.004;                          // m2
const CELL = 3;

globalThis.document = {
  createElement() {
    const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    const ctx = new Proxy({
      getImageData: (x, y, w, h) => pixels(w, h),
      createImageData: pixels,
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      measureText: () => ({ width: 20 }),
    }, { get: (obj, key) => obj[key] ?? (() => {}) });
    return ctx.canvas = { getContext: () => ctx };
  },
};
const scene = new THREE.Scene();
createCity(scene);
scene.updateMatrixWorld(true);

// ---- every opaque static triangle, in world space
const tris = [];
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
const inst = new THREE.Matrix4(), world = new THREE.Matrix4();
scene.traverseVisible((m) => {
  if (!m.isMesh || !m.geometry.attributes.position) return;
  const mats = [m.material].flat();
  if (mats.some((t) => t.depthWrite === false || t.polygonOffset || t.isShaderMaterial)) return;
  const id = mats[0].id;
  const { position, color } = m.geometry.attributes, index = m.geometry.index;
  const count = index ? index.count : position.count;
  const copies = m.isInstancedMesh ? m.count : 1;
  for (let k = 0; k < copies; k++) {
    world.copy(m.matrixWorld);
    if (m.isInstancedMesh) { m.getMatrixAt(k, inst); world.multiply(inst); }
    for (let i = 0; i < count; i += 3) {
      const v = [0, 1, 2].map((j) => (index ? index.getX(i + j) : i + j));
      a.fromBufferAttribute(position, v[0]).applyMatrix4(world);
      b.fromBufferAttribute(position, v[1]).applyMatrix4(world);
      c.fromBufferAttribute(position, v[2]).applyMatrix4(world);
      n.crossVectors(b.clone().sub(a), e.copy(c).sub(a));
      const area = n.length() / 2;
      if (area < 1e-5) continue;
      n.normalize();
      const look = color ? [0, 1, 2].map((j) => (color.getX(v[j]) * 1.1 + color.getY(v[j]) * 2.3 + color.getZ(v[j]) * 3.7).toFixed(2)).sort().pop() : '';
      const tex = Boolean(mats[0].map && mats[0].emissiveMap);
      tris.push({ p: [a.clone(), b.clone(), c.clone()], n: n.clone(), d: n.dot(a), id, look, tex, type: `${mats[0].type}${color ? '' : ' plain'}#${id}`, double: mats[0].side === THREE.DoubleSide, copy: k });
    }
  }
});

// ---- coarse 3D grid, for asking whether a point can be seen
const cells = new Map();
const key = (x, y, z) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
for (const t of tris) {
  const lo = [0, 1, 2].map((i) => Math.floor(Math.min(...t.p.map((p) => p.getComponent(i))) / CELL));
  const hi = [0, 1, 2].map((i) => Math.floor(Math.max(...t.p.map((p) => p.getComponent(i))) / CELL));
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
    const k = key(x, y, z);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(t);
  }
}
const ray = new THREE.Ray(), hit = new THREE.Vector3();
// Inside something solid: going straight out leaves more solids than it enters.
function buried(point, dir) {
  ray.set(point, dir);
  let depth = 0;
  const seen = new Set(), tested = new Set();
  for (let s = 0; s < 200; s += 0.5) {
    const k = key(...[0, 1, 2].map((i) => Math.floor((point.getComponent(i) + dir.getComponent(i) * s) / CELL)));
    if (seen.has(k)) continue;
    seen.add(k);
    for (const t of cells.get(k) ?? []) {
      if (t.double || tested.has(t) || (t.n.y > 0.9 && t.d < 0.2)) continue; // the ground is open underneath
      tested.add(t);
      if (ray.intersectTriangle(t.p[0], t.p[1], t.p[2], false, hit)) depth += Math.sign(t.n.dot(dir));
    }
  }
  return depth > 0;
}

// ---- coplanar pairs
const u = new THREE.Vector3(), w = new THREE.Vector3();
function clip(poly, q) { // both counter-clockwise in 2D
  for (let i = 0; i < 3 && poly.length; i++) {
    const [x0, y0] = q[i], [x1, y1] = q[(i + 1) % 3];
    const side = (p) => (x1 - x0) * (p[1] - y0) - (y1 - y0) * (p[0] - x0);
    const out = [];
    for (let j = 0; j < poly.length; j++) {
      const p = poly[j], r = poly[(j + 1) % poly.length], sp = side(p), sr = side(r);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sr >= 0)) { const t = sp / (sp - sr); out.push([p[0] + (r[0] - p[0]) * t, p[1] + (r[1] - p[1]) * t]); }
    }
    poly = out;
  }
  return poly;
}
const areaOf = (p) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;

const planes = new Map();
for (const t of tris) {
  if (t.n.y < -0.9 && t.d > -0.5) continue; // undersides resting on the ground
  const q = `${Math.round(t.n.x * 200)},${Math.round(t.n.y * 200)},${Math.round(t.n.z * 200)}`;
  if (!planes.has(q)) planes.set(q, []);
  planes.get(q).push(t);
}
const found = new Map();
for (const group of planes.values()) {
  group.sort((s, t) => s.d - t.d);
  n.copy(group[0].n);
  u.set(1, 0, 0); if (Math.abs(n.x) > 0.8) u.set(0, 0, 1);
  u.addScaledVector(n, -u.dot(n)).normalize(); w.crossVectors(n, u);
  for (const t of group) {
    t.q = t.p.map((p) => [p.dot(u), p.dot(w)]);
    t.box = [Math.min(...t.q.map((p) => p[0])), Math.max(...t.q.map((p) => p[0])), Math.min(...t.q.map((p) => p[1])), Math.max(...t.q.map((p) => p[1]))];
  }
  for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length && group[j].d - group[i].d <= GAP; j++) {
    const s = group[i], t = group[j];
    if (s.box[0] >= t.box[1] || t.box[0] >= s.box[1] || s.box[2] >= t.box[3] || t.box[2] >= s.box[3]) continue;
    if (s.id === t.id && s.look === t.look && !s.tex) continue;
    const poly = clip(s.q, t.q);
    const area = poly.length > 2 ? areaOf(poly) : 0;
    if (area < MIN_AREA) continue;
    const mid = poly.reduce((m, p) => [m[0] + p[0] / poly.length, m[1] + p[1] / poly.length], [0, 0]);
    const at = (p) => new THREE.Vector3().addScaledVector(u, p[0]).addScaledVector(w, p[1]).addScaledVector(n, t.d + 0.012);
    if ([mid, ...poly.map((p) => [mid[0] * 0.2 + p[0] * 0.8, mid[1] * 0.2 + p[1] * 0.8])].every((p) => buried(at(p), n))) continue;
    const spot = at(mid);
    const k = `${s.type}|${t.type}|${n.toArray().map((x) => x.toFixed(1))}|${Math.round(spot.x / 6)},${Math.round(spot.y / 6)},${Math.round(spot.z / 6)}`;
    const f = found.get(k) ?? { area: 0, spot, normal: n.toArray().map((x) => +x.toFixed(2)), pair: `${s.type}:${s.look} / ${t.type}:${t.look}`, gap: 0 };
    f.area += area; f.gap = Math.max(f.gap, t.d - s.d);
    found.set(k, f);
  }
}
const list = [...found.values()].sort((p, q) => q.area - p.area);
for (const f of list.slice(0, LIST)) console.log(`${f.area.toFixed(2)} m2 at ${f.spot.toArray().map((x) => x.toFixed(2))} facing ${f.normal} gap ${(f.gap * 1000).toFixed(1)} mm  ${f.pair}`);
if (list.length) { console.error(`${list.length} overlapping spots`); process.exit(1); }
console.log(`ok   no coplanar faces among ${tris.length} triangles`);
