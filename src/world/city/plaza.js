import { signals } from './traffic.js';
import { walkers } from './walkers.js';
import * as THREE from 'three';
import { WORLD } from '../config.js';

// A lit cabinet bolted to a facade. (x, y, z) is the middle of the sign on the wall plane and
// (nx, nz) the wall's outward normal. The cabinet is solid, so heroes land on it and climb it.
const SIGN = { w: 31, h: 14, depth: 0.6, rim: 0.4, lip: 0.06 };
export function makeSign(scene, { box, collider }, text, x, y, z, nx, nz) {
  const { w, h, depth, rim, lip } = SIGN;
  const screenW = w - 2 * rim,
    screenH = h - 2 * rim;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = Math.round((2048 * screenH) / screenW);
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  const H = canvas.height / 2;
  c.fillStyle = '#081a3a';
  c.fillRect(0, 0, 1024, H);
  c.fillStyle = '#e61937';
  for (let i = -2; i < 13; i++) {
    c.beginPath();
    c.moveTo(i * 100, 0);
    c.lineTo(i * 100 + 80, 0);
    c.lineTo(i * 100 - 120, H);
    c.lineTo(i * 100 - 200, H);
    c.fill();
  }
  c.fillStyle = '#081a3a';
  c.fillRect(0, 40, 1024, H - 80);
  c.textAlign = 'center';
  c.fillStyle = '#ff3940';
  c.font = 'bold 44px sans-serif';
  c.fillText('I N C E N D I O', 512, 127);
  c.fillStyle = '#fff6e2';
  c.font = '900 196px sans-serif';
  c.fillText(text, 512, 330, 920);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  // u runs along the wall, v out of it; bottom is measured from the middle of the sign.
  const panel = (u, bottom, v, pw, ph, pd, color, lit) =>
    box(x + nz * u + nx * v, y + bottom, z - nx * u + nz * v, nx ? pd : pw, ph, nx ? pw : pd, color, lit);
  panel(0, -h / 2 + 0.02, (depth - 0.02) / 2, w - 0.04, h - 0.04, depth - 0.02, 0x161b26);
  // The glowing rim stands just proud of the screen and wraps the cabinet's front edge.
  const rimD = 0.24,
    rimV = depth + lip - rimD / 2;
  for (const s of [-1, 1]) {
    panel(0, s < 0 ? -h / 2 : h / 2 - rim, rimV, w, rim, rimD, 0xff1733, true);
    panel((s * (w - rim)) / 2, -h / 2 + rim, rimV, rim, screenH, rimD, 0xff1733, true);
  }
  const d = depth + lip;
  collider(x + (nx * d) / 2, y - h / 2, z + (nz * d) / 2, nx ? d : w, h, nx ? w : d);

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(screenW, screenH), new THREE.MeshBasicMaterial({ map }));
  mesh.position.set(x + nx * depth, y, z + nz * depth);
  mesh.rotation.y = Math.atan2(nx, nz);
  // Keep the source in front of the cabinet so the surrounding masonry,
  // roof lip and passing characters pick up the same pulsing red wash.
  const spill = new THREE.PointLight(0xff4859, 30, 23, 1.5);
  spill.position.set(x + nx * 5, y, z + nz * 5);
  scene.add(mesh, spill);
  return {
    update(t) {
      const pulse = 1.16 + 0.16 * Math.sin(t * 2 + x + z);
      mesh.material.color.setScalar(pulse);
      spill.intensity = 30 * pulse;
    },
  };
}

export function buildPlaza(scene, { box, solid, geo, beam, collider, pool }, rng) {
  const iron = 0x222b36,
    brass = 0xffbe78;
  const sides = [-1, 1];
  const lenses = [];
  function tree(x, y, z) {
    solid(x, y, z, 0.48, 4, 0.48, 0x574339);
    for (let i = 0; i < 28; i++) {
      const a = i * 1.7,
        r = 1.5 + Math.sin(i * 0.92) * 0.44;
      const leaf = new THREE.IcosahedronGeometry(0.94, 0).scale(1.12, 1.16, 1);
      geo(
        leaf.translate(x + 1.36 * r * Math.sin(a), y + 4.1 + (i % 5) * 0.57, z + r * Math.cos(a)),
        [0x235743, 0x35705c, 0x173d3c][i % 3],
      );
    }
    for (let i = 0; i < 24; i++) {
      const a = i * 0.96;
      geo(
        new THREE.SphereGeometry(0.054, 4, 3).translate(
          x + 0.325 * Math.sin(a),
          y + 0.42 + i * 0.12,
          z + 0.325 * Math.cos(a),
        ),
        0xffcc73,
        true,
      );
    }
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
      for (const sign of [-1, 1])
        for (let k = -4; k <= 4; k++) {
          geo(
            new THREE.IcosahedronGeometry(0.74, 0).scale(0.9, 0.74, 1).translate(x + 3 * sign, 1, z + k),
            k % 2 ? 0x2c5a42 : 0x407557,
          );
          box(x + 3 * sign, 1.47, z + k, 0.12, 0.1, 0.12, k % 2 ? 0xffb074 : 0xfd557b, true);
        }
      solid(x, 0.18, z + 6.5, 4, 0.53, 0.8, 0x925639);
      box(x, 0.7, z + 6.2, 4, 0.59, 0.17, 0x925639);
    }
    // Carved figures flanking the stairs.
    const x = s * 15;
    solid(x, 0.18, 21, 2.2, 2, 2.2, 0xc2b49e);
    geo(new THREE.CylinderGeometry(0.45, 0.84, 2.5, 9).translate(x, 3.43, 21), 0xede2ce);
    geo(new THREE.SphereGeometry(0.43, 10, 7).translate(x, 5, 21), 0xfff4df);
    for (const d of sides) {
      beam([x, 4.25, 21], [x + d * 0.78, 4, 21.42], 0.2, 0xeee1c8);
      beam([x + d * 0.78, 4, 21.42], [x + d * 0.91, 4.26, 21.84], 0.13, 0xeee1c8);
      for (let i = 0; i < 7; i++) {
        const feather = new THREE.SphereGeometry(1, 8, 6).scale(0.24, 1.26 - i * 0.065, 0.16);
        feather.rotateZ(-d * (0.62 - i * 0.055));
        geo(feather.translate(x + d * (1.1 - i * 0.08), 5.04 - i * 0.24, 20.72 - i * 0.035), 0xede0c7);
      }
    }
    for (const y of [0.18, 1.97]) box(x, y, 21, 2.6, 0.22, 2.6, 0xe3d7bf);
    geo(new THREE.TorusGeometry(0.59, 0.046, 6, 32).translate(x, 5.06, 20.74), 0xfec568, true);
    pool(x, 0.2, 22.3, 5, 5, 0xffae54, 0.26);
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
  // Bronze paving inlays and underwater lights surround the basin.
  for (const radius of [4.6, 6.9, 7.24]) {
    geo(new THREE.RingGeometry(radius - 0.085, radius, 80).rotateX(-Math.PI / 2).translate(0, 0.198, 31), 0xc8a161);
  }
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16;
    const x = Math.cos(a),
      z = Math.sin(a);
    geo(
      new THREE.BoxGeometry(0.06, 0.015, 2.26).rotateY(Math.PI / 2 - a).translate(x * 5.75, 0.197, 31 + z * 5.75),
      0x917959,
    );
    if (i % 2 === 0)
      geo(new THREE.SphereGeometry(0.105, 8, 4).translate(x * 3.33, 0.91, 31 + z * 3.33), 0x80dcff, true);
  }
  for (const [r, y] of [
    [3.9, 0.84],
    [1.55, 3.15],
  ]) {
    geo(new THREE.TorusGeometry(r, 0.12, 6, 64).rotateX(Math.PI / 2).translate(0, y, 31), 0xfbdeaf);
  }
  pool(0, 0.915, 31, 7.4, 7.4, 0x31c9ff, 0.67);
  pool(0, 0.195, 31, 14, 14, 0x257fff, 0.18);
  collider(0, 0.18, 31, 7, 0.72, 7);
  collider(0, 0.9, 31, 1.5, 2.25, 1.5);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const jet = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 3.15, 31),
      new THREE.Vector3(2 * Math.cos(a), 5, 31 + 2 * Math.sin(a)),
      new THREE.Vector3(3.25 * Math.cos(a), 0.9, 31 + 3.25 * Math.sin(a)),
    );
    geo(new THREE.TubeGeometry(jet, 12, 0.035, 4), 0x61a7ce, true);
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
          geo(new THREE.CylinderGeometry(0.2, 0.38, 0.76, 8).translate(x, 0.56, z), iron);
          geo(new THREE.CylinderGeometry(0.39, 0.26, 0.88, 6).translate(x, 6.28, z), brass, true);
          geo(new THREE.ConeGeometry(0.58, 0.45, 6).translate(x, 6.93, z), iron);
          for (const y of [1.05, 5.79, 6.7]) box(x, y, z, 0.52, 0.095, 0.52, iron);
          for (const dx of [-0.22, 0.22]) box(x + dx, 5.83, z + 0.22, 0.045, 0.89, 0.045, iron);
          const inPlaza = Math.max(Math.abs(x), Math.abs(z)) < 40;
          pool(x, inPlaza ? 0.194 : 0.174, z, 11, 11, 0xffb057, 0.22);
          pool(x, 6.2, z + 0.38, 3, 3, 0xffc276, 0.32, true);
        }
      }
      for (const cross of WORLD.streets)
        for (const dir of sides) {
          const z = cross + dir * 11.5;
          box(curb, 0.18, z, 0.17, 5, 0.17, iron);
          box(curb, 4, z, 0.62, 1.7, 0.62, 0xeba62c);

          // Hooded lenses face the drivers.
          for (const alongZ of [true, false]) {
            const a = alongZ ? 0 : Math.PI / 2;
            for (const side of [-1, 1]) {
              const dx = alongZ ? 0 : side,
                dz = alongZ ? side : 0;
              box(curb + dx * 0.32, 4.04, z + dz * 0.32, alongZ ? 0.54 : 0.05, 1.61, alongZ ? 0.05 : 0.54, 0x171b25);
              for (let i = 0; i < 3; i++) {
                const y = 4.34 + i * 0.51;
                lenses.push({
                  x: curb + dx * 0.36, y, z: z + dz * 0.36,
                  angle: a, axis: alongZ ? 'z' : 'x', index: i,
                });
                box(
                  curb + dx * 0.44,
                  y + 0.19,
                  z + dz * 0.44,
                  alongZ ? 0.43 : 0.27,
                  0.045,
                  alongZ ? 0.27 : 0.43,
                  iron,
                );
              }
            }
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
  props.forEach(([x, z], i) => {
    dummy.position.set(x, 0.73, z);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    crates.setMatrixAt(i, dummy.matrix);
  });
  crates.instanceMatrix.needsUpdate = true;
  scene.add(crates);
  const updateSignals = signals(scene, lenses);
  const updateWalkers = walkers(scene);
  function update(t, player, tier) {
    updateSignals(t);
    updateWalkers(t, tier);
    const pos = player.object.position;
    let dirty = broken.size > 0;
    if (player.combat.active && pos.y < 3) {
      for (let i = 0; i < props.length; i++) {
        const [x, z] = props[i];
        if (Math.hypot(pos.x - x, pos.z - z) < 3 && !broken.has(i)) {
          broken.set(i, t);
          dirty = true;
        }
      }
    }
    if (!dirty) return;
    for (let i = 0; i < props.length; i++) {
      const [x, z] = props[i];
      const has = broken.has(i);
      const age = has ? t - broken.get(i) : 0;
      if (has && age > 12) broken.delete(i);
      dummy.scale.setScalar(broken.has(i) ? Math.max(0, 1 - age * 4) : 1);
      dummy.position.set(x, 0.73, z);
      dummy.updateMatrix();
      crates.setMatrixAt(i, dummy.matrix);
    }
    dummy.scale.setScalar(1);
    crates.instanceMatrix.needsUpdate = true;
  }
  return { update };
}
