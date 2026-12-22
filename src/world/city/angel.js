import * as THREE from 'three';

const ivory = 0xfff1d7, marble = 0xdacdbb, shadow = 0xaa9e92, brass = 0xc68a40;
const up = new THREE.Vector3(0, 1, 0);

// A section through the drapery. Alternate the radius to carve pleats that
// gather at the waist and fan out over the foot of the pedestal.
function robe() {
  const profile = [
    [0, 0.79, 0.12], [0.17, 0.78, 0.12], [1.4, 0.52, 0.08],
    [2.1, 0.39, 0.04], [2.65, 0.54, 0.035], [2.8, 0.45, 0.02], [2.94, 0.17, 0],
  ];
  const vertices = [], indices = [];
  const n = 32;
  for (const [j, [y, r, fold]] of profile.entries()) {
    for (let i = 0; i < n; i++) {
      const a = i * 2 * Math.PI / n + y * 0.14;
      const radius = r + (i % 2 ? fold : 0);
      vertices.push(radius * Math.sin(a), y, radius * Math.cos(a) * 0.77);
      if (!j) continue;
      const k = j * n + i, next = j * n + (i + 1) % n;
      indices.push(k - n, next - n, k, k, next - n, next);
    }
  }
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  mesh.setIndex(indices);
  mesh.computeVertexNormals();
  return mesh;
}

export function angel({ geo, solid, collider, pool }, x, floor, z, size) {
  const y = floor + 1.53 * size;
  const turn = -Math.sign(x) * 0.25;
  function carve(g, tint = ivory, lit = false) {
    geo(g.rotateY(turn).scale(size, size, size).translate(x, y, z), tint, lit);
  }
  function oval(cx, cy, cz, w, h, d, tint, tilt = 0) {
    carve(new THREE.SphereGeometry(1, 10, 7).scale(w, h, d).rotateZ(tilt).translate(cx, cy, cz), tint);
  }
  function sleeve(a, b, start, end, tint) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const axis = q.clone().sub(p);
    carve(new THREE.CylinderGeometry(end, start, axis.length(), 10)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()))
      .translate(...p.lerp(q, 0.5).toArray()), tint);
  }
  for (const [base, height, width, color] of [
    [0, 0.25, 2.22, marble], [0.25, 0.13, 2.04, brass], [0.38, 0.92, 1.85, shadow],
    [1.3, 0.07, 1.96, brass], [1.37, 0.16, 2.16, ivory],
  ]) solid(x, floor + base * size, z, width * size, height * size, width * size, color);
  collider(x, y, z, 1.36 * size, 2.85 * size, 1.24 * size);
  collider(x, y + 2.85 * size, z, 0.7 * size, 0.79 * size, 0.7 * size);

  carve(robe(), marble);
  for (let i = -3; i <= 3; i++) {
    const a = i * Math.PI / 8;
    sleeve([0.81 * Math.sin(a), 0.04, 0.63 * Math.cos(a)],
      [0.415 * Math.sin(a + 0.2), 2.04, 0.32 * Math.cos(a + 0.2)], 0.088, 0.032, ivory);
  }
  carve(new THREE.CylinderGeometry(0.46, 0.49, 0.11, 16).scale(1, 1, 0.79).translate(0, 2.05, 0), brass);
  // Hood, bowed face and nimbus.
  oval(0, 3.18, -0.08, 0.39, 0.51, 0.36, marble);
  oval(0, 3.17, 0.16, 0.275, 0.345, 0.25, ivory);
  oval(0, 3.13, 0.399, 0.042, 0.083, 0.045, marble);
  for (const r of [0.54, 0.63])
    carve(new THREE.TorusGeometry(r, 0.023, 5, 36).translate(0, 3.32, -0.4), 0xffcc70, true);
  for (const s of [-1, 1]) {
    oval(0.29 * s, 3.03, 0.12, 0.12, 0.49, 0.2, marble, s * 0.24);
    oval(0.114 * s, 3.195, 0.389, 0.063, 0.014, 0.014, shadow, s * 0.14);
    // Long flight feathers sweep upwards behind a shorter overlapping layer.
    for (let i = 0; i < 9; i++) {
      const span = 1.32 - i * 0.076;
      const feather = new THREE.LatheGeometry([
        new THREE.Vector2(0, -1), new THREE.Vector2(0.18, -0.4),
        new THREE.Vector2(0.142, 0.37), new THREE.Vector2(0, 1),
      ], 7);
      carve(feather.scale(1, span, 0.57).rotateZ(-s * (0.49 + i * 0.072))
        .translate(s * (1.23 - i * 0.046), 3.12 - i * 0.191, -0.54 + i * 0.05), i % 2 ? marble : ivory);
      oval(s * (0.65 + i * 0.07), 1.76 + i * 0.175, -0.09 - i * 0.021, 0.13, 0.45, 0.102, ivory, -s * 0.88);
    }
    const elbow = [s * 0.66, 2.07, 0.19];
    sleeve([s * 0.39, 2.64, 0], elbow, 0.245, 0.21, ivory);
    oval(...elbow, 0.22, 0.24, 0.24, ivory);
    sleeve(elbow, [s * 0.31, 2.27, 0.63], 0.22, 0.16, marble);
    oval(s * 0.22, 2.29, 0.67, 0.16, 0.102, 0.125, ivory);
    sleeve([s * 0.44, 2.76, 0.12], [0, 2.44, 0.41], 0.067, 0.04, brass);
  }
  carve(new THREE.CylinderGeometry(0.34, 0.16, 0.18, 12).translate(0, 2.38, 0.72), brass);
  carve(new THREE.SphereGeometry(0.19, 10, 7).scale(1, 1.5, 1).translate(0, 2.65, 0.72), 0xffdc86, true);
  pool(x + Math.sin(turn) * size * 0.72, y + 2.65 * size, z + size, 2.5, 2.5, 0xff982b, 0.52, true);
  pool(x, floor + 0.015, z + size, 5, 5, 0xffae54, 0.26);
}
