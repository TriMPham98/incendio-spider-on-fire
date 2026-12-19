import * as THREE from 'three';
import { WORLD } from '../config.js';

export function makeSign(scene, { box }, text, x, y, z, angle) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 448;
  const c = canvas.getContext('2d');
  c.fillStyle = '#081a3a';
  c.fillRect(0, 0, 1024, 448);
  c.fillStyle = '#e61937';
  for (let i = -2; i < 13; i++) {
    c.beginPath();
    c.moveTo(i * 100, 0);
    c.lineTo(i * 100 + 80, 0);
    c.lineTo(i * 100 - 120, 448);
    c.lineTo(i * 100 - 200, 448);
    c.fill();
  }
  c.fillStyle = '#081a3a';
  c.fillRect(0, 40, 1024, 368);
  c.textAlign = 'center';
  c.fillStyle = '#ff3940';
  c.font = 'bold 44px sans-serif';
  c.fillText('I N C E N D I O', 512, 127);
  c.fillStyle = '#fff6e2';
  c.font = '900 196px sans-serif';
  c.fillText(text, 512, 330, 920);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(30, 13), new THREE.MeshBasicMaterial({ map }));
  mesh.position.set(x, y, z);
  mesh.rotation.y = angle;
  scene.add(mesh);
  const side = Math.abs(Math.sin(angle)) > 0.5;
  for (const dy of [-7, 7]) box(x, y + dy, z, side ? 0.4 : 31, 0.24, side ? 31 : 0.4, 0xff1733, true);
  return {
    update(t) {
      mesh.material.color.setScalar(1.55 + 0.32 * Math.sin(t * 2 + x + z));
    },
  };
}

export function buildPlaza(scene, { box, solid, geo, beam, collider }, rng) {
  const iron = 0x222b36,
    brass = 0xffd189;
  const sides = [-1, 1];
  function tree(x, y, z) {
    solid(x, y, z, 0.48, 4, 0.48, 0x574339);
    for (const dx of [-1.1, 0, 1.1]) {
      const leaves = new THREE.IcosahedronGeometry(1.9 + rng() * 0.6, 1);
      geo(leaves.translate(x + dx, y + 5.8 - Math.abs(dx), z + rng() - 0.5), dx ? 0x255742 : 0x427960);
    }
  }
  for (const s of sides) {
    for (const z of [-27, -9, 9, 28]) {
      const x = s * 32;
      solid(x, 0.18, z, 8, 0.36, 11, 0xb5ad96);
      box(x, 0.54, z, 7.5, 0.13, 10.5, 0x326044);
      tree(x, 0.67, z);
      solid(x, 0.18, z + 6.5, 4, 0.53, 0.8, 0x925639);
      box(x, 0.7, z + 6.2, 4, 0.59, 0.17, 0x925639);
    }
    // Stone figures on plinths flanking the stairs.
    const x = s * 15;
    solid(x, 0.18, 21, 2.2, 2, 2.2, 0xc2b49e);
    geo(new THREE.CylinderGeometry(0.45, 0.84, 2.5, 9).translate(x, 3.43, 21), 0xede2ce);
    geo(new THREE.SphereGeometry(0.43, 10, 7).translate(x, 5, 21), 0xfff4df);
    for (const d of sides) beam([x, 4.25, 21], [x + d * 0.9, 3.88, 21.6], 0.16, 0xeee1c8);
  }
  // Two-tier fountain with arcing jets.
  for (const [r, y, h, col] of [
    [4, 0.18, 0.65, 0xd3c6b4],
    [3.7, 0.83, 0.07, 0x369abe],
    [0.45, 0.9, 2, 0xcfc6ba],
    [1.6, 2.9, 0.25, 0xfbf3d8],
  ]) {
    geo(new THREE.CylinderGeometry(r, r, h, 36).translate(0, y + h / 2, 31), col);
  }
  collider(0, 0.18, 31, 7, 0.72, 7);
  collider(0, 0.9, 31, 1.5, 2.25, 1.5);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const jet = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 3.15, 31),
      new THREE.Vector3(2 * Math.cos(a), 5, 31 + 2 * Math.sin(a)),
      new THREE.Vector3(3.25 * Math.cos(a), 0.9, 31 + 3.25 * Math.sin(a)),
    );
    geo(new THREE.TubeGeometry(jet, 12, 0.035, 4), 0x74c4ff, true);
  }

  const props = [];
  for (const street of WORLD.streets)
    for (const s of sides) {
      const curb = street + s * 11.5;
      for (let n = -135; n <= 135; n += 15) {
        if (Math.abs(Math.abs(n) - 50) < 14) continue;
        for (const [x, z] of [
          [curb, n],
          [n, curb],
        ]) {
          box(x, 0.16, z, 0.15, 5.8, 0.15, iron);
          box(x, 5.9, z, 0.55, 0.85, 0.55, brass, true);
          box(x, 6.75, z, 0.78, 0.12, 0.78, iron);
        }
      }
      for (const cross of WORLD.streets)
        for (const dir of sides) {
          const z = cross + dir * 11.5;
          box(curb, 0.18, z, 0.17, 5, 0.17, iron);
          box(curb, 4, z, 0.62, 1.7, 0.62, 0xeba62c);
          box(curb, 5.85, z, 2.7, 0.6, 0.14, 0x097046);
          for (const [dy, color] of [
            [4.3, 0x39ff92],
            [5.35, 0xff1532],
          ]) {
            box(curb, dy, z, 0.43, 0.27, 0.68, color, true);
          }
          box(curb, 0.18, z + dir * 4, 0.4, 0.94, 0.4, 0xe3162a);
          box(curb, 0.69, z + dir * 4, 0.8, 0.24, 0.24, 0xc31924);
        }
      for (const x of [-105, -27, 27, 105]) props.push([x, curb]);
      // Parked city bus, tinted panoramic windows, blue belt and marker lights.
      const x = street + s * 8,
        z = s * 105;
      solid(x, 0.34, z, 2.5, 2.9, 11, 0xdbe5f6);
      box(x, 1.6, z, 2.54, 1.32, 11.05, 0x172b42);
      box(x, 1.19, z, 2.55, 0.3, 11.06, 0x1851e4);
      for (const d of sides) {
        box(x, 0.04, z + d * 3.6, 2.56, 0.84, 0.9, iron);
        box(x, 2.61, z + d * 5.55, 1.8, 0.18, 0.08, brass, true);
      }
    }

  // Breakable sidewalk crates are cosmetic. They never become stale web anchors.
  const crates = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.1, 1.1, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xab6a38 }),
    props.length,
  );
  const dummy = new THREE.Object3D();
  const broken = new Map();
  scene.add(crates);
  const people = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.26, 0.91, 3, 6),
    new THREE.MeshStandardMaterial(),
    48,
  );
  const heads = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.21, 7, 5),
    new THREE.MeshStandardMaterial({ color: 0xd99b79 }),
    48,
  );
  for (let i = 0; i < 48; i++) people.setColorAt(i, new THREE.Color([0xcb3449, 0x4d6693, 0x29283e, 0xdda559][i % 4]));
  people.frustumCulled = heads.frustumCulled = false;
  scene.add(people, heads);
  function update(t, player, tier) {
    people.count = heads.count = [48, 36, 24, 12][tier];
    for (let i = 0; i < people.count; i++) {
      const c = (i % 2 ? 1 : -1) * 38;
      const n = 34 * Math.sin(t * 0.043 + i * 7.31);
      dummy.position.set(i % 4 < 2 ? c : n, 0.9 + 0.04 * Math.sin(t * 8 + i), i % 4 < 2 ? n : c);
      dummy.updateMatrix();
      people.setMatrixAt(i, dummy.matrix);
      dummy.position.y += 0.84;
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    }
    people.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
    const pos = player.object.position;
    props.forEach(([x, z], i) => {
      if (player.combat.active && pos.y < 3 && Math.hypot(pos.x - x, pos.z - z) < 3 && !broken.has(i))
        broken.set(i, t);
      const age = t - broken.get(i);
      if (age > 12) broken.delete(i);
      dummy.scale.setScalar(broken.has(i) ? Math.max(0, 1 - age * 4) : 1);
      dummy.position.set(x, 0.73, z);
      dummy.updateMatrix();
      crates.setMatrixAt(i, dummy.matrix);
    });
    dummy.scale.setScalar(1);
    crates.instanceMatrix.needsUpdate = true;
  }
  return { update };
}
