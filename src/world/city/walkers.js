import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Each shared mesh represents one moving part across the whole crowd.
export function walkers(scene) {
  const limit = 48;
  function batch(geometry, color, count = limit) {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.72 }), count);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  }
  const coats = batch(new THREE.CylinderGeometry(0.18, 0.235, 0.76, 7), 0xffffff);
  const heads = batch(new THREE.SphereGeometry(0.155, 8, 6).scale(0.91, 1.2, 0.96), 0xffffff);
  const legs = batch(new THREE.CapsuleGeometry(0.082, 0.6, 2, 5).translate(0, -0.31, 0), 0x222539, limit * 2);
  const arms = batch(new THREE.CapsuleGeometry(0.074, 0.48, 2, 5).translate(0, -0.24, 0), 0xffffff, limit * 2);
  const umbrellas = batch(
    mergeGeometries([
      new THREE.SphereGeometry(0.68, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.48, 1),
      new THREE.CylinderGeometry(0.019, 0.019, 0.86, 5).translate(0, -0.42, 0),
    ]),
    0xffffff,
  );
  const coatColors = [0x334760, 0x995531, 0x952946, 0x364942, 0xcc912f, 0x29314e];
  const canopyColors = [0xef2948, 0x2e598e, 0xe5a037, 0x182038, 0x27686c, 0x7e2444, 0x272d44];
  for (let i = 0; i < limit; i++) {
    const c = new THREE.Color(coatColors[i % coatColors.length]);
    coats.setColorAt(i, c);
    arms.setColorAt(2 * i, c);
    arms.setColorAt(2 * i + 1, c);
    heads.setColorAt(i, new THREE.Color([0xb87652, 0x96532e, 0xe6ac82, 0x79412b, 0xd39360][i % 5]));
    umbrellas.setColorAt(i, new THREE.Color(canopyColors[i % canopyColors.length]));
  }
  // Keep contact shadows on the paving even as the walkers bob mid-stride.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(0,0,0,.68)');
  gradient.addColorStop(.48, 'rgba(0,0,0,.32)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const shadows = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1.45).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
    limit,
  );
  shadows.frustumCulled = false;
  scene.add(shadows);
  const part = new THREE.Object3D();
  return function update(t, tier) {
    const count = [48, 36, 24, 12][tier];
    shadows.count = coats.count = heads.count = umbrellas.count = count;
    arms.count = legs.count = 2 * count;
    for (let i = 0; i < count; i++) {
      // Opposing walking lanes on each side of the plaza. Ease into each turn.
      const phase = t * 0.044 + i * 7.31;
      const travel = 34 * Math.sin(phase);
      const lane = (i % 2 ? 1 : -1) * (36.5 + (Math.floor(i / 4) % 2) * 1.1);
      const alongZ = i % 4 < 2;
      const x = alongZ ? lane : travel,
        z = alongZ ? travel : lane;
      const yaw =
        (alongZ ? 0 : Math.PI / 2) + Math.PI * (1 - THREE.MathUtils.smoothstep(Math.cos(phase), -0.08, 0.08));
      const stride = Math.sin(travel * 5 + i) * Math.min(1, Math.abs(Math.cos(phase)) * 2);
      const y = 0.18 + 0.025 * stride * stride;
      const sin = Math.sin(yaw),
        cos = Math.cos(yaw);
      function place(mesh, index, u, h, v, tilt = 0) {
        part.position.set(x + cos * u + sin * v, y + h, z - sin * u + cos * v);
        part.rotation.set(tilt, yaw, 0, 'YXZ');
        part.updateMatrix();
        mesh.setMatrixAt(index, part.matrix);
      }
      place(shadows, i, 0, .19 - y, 0);
      place(coats, i, 0, 1.04, 0);
      place(heads, i, 0, 1.57, 0.025);
      place(umbrellas, i, 0.15, 1.84, 0.1);
      for (const s of [-1, 1]) {
        const j = 2 * i + (s + 1) / 2;
        place(legs, j, s * 0.104, 0.7, 0, s * stride * 0.55);
        place(arms, j, s * 0.195, 1.31, 0, s === 1 ? -1.03 : stride * 0.37);
      }
    }
    for (const mesh of [coats, heads, legs, arms, umbrellas, shadows]) mesh.instanceMatrix.needsUpdate = true;
  };
}
