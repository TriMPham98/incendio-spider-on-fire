import { fountain } from './fountain.js';
import { garden } from './garden.js';
import { signals } from './traffic.js';
import { walkers } from './walkers.js';
import { enableReflection } from './reflections.js';
import * as THREE from 'three';
import { MAST_ARM_RADIUS, WORLD } from '../config.js';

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
  // The cabinet stops well behind the screen so the two stay apart from across the city
  panel(0, -h / 2 + 0.02, (depth - 0.1) / 2, w - 0.04, h - 0.04, depth - 0.1, 0x161b26);
  // The glowing rim stands just proud of the screen and wraps the cabinet's front edge.
  const rimD = 0.24,
    rimV = depth + lip - rimD / 2;
  for (const s of [-1, 1]) {
    panel(0, s < 0 ? -h / 2 : h / 2 - rim, rimV, w, rim, rimD, 0xff1733, true);
    panel((s * (w - rim)) / 2, -h / 2 + rim, rimV, rim, screenH, rimD, 0xff1733, true);
  }
  const d = depth + lip;
  collider(x + (nx * d) / 2, y - h / 2, z + (nz * d) / 2, nx ? d : w, h, nx ? w : d);

  const mesh = enableReflection(new THREE.Mesh(new THREE.PlaneGeometry(screenW, screenH), new THREE.MeshBasicMaterial({ map })));
  mesh.position.set(x + nx * depth, y, z + nz * depth);
  mesh.rotation.y = Math.atan2(nx, nz);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  // Keep the source in front of the cabinet so the surrounding masonry,
  // roof lip and passing characters pick up the same pulsing red wash.
  const spill = enableReflection(new THREE.PointLight(0xff4859, 30, 23, 1.5));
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

export function* streetLampPositions() {
  for (const street of WORLD.streets) {
    for (const side of [-1, 1]) {
      const curb = street + side * WORLD.streetFurnitureOffset;
      for (let n = -135; n <= 135; n += 15) {
        if (WORLD.streets.some(cross => Math.abs(n - cross) < 14)) continue;
        yield [curb, n];
        yield [n, curb];
      }
    }
  }
}

export function buildPlaza(scene, { box, solid, geo, beam, collider, pool, poles = [] }, rng) {
  const iron = 0x222b36,
    brass = 0xffbe78;
  const sides = [-1, 1];
  const lenses = [];
  const plantings = garden(scene, { geo, collider });
  for (const s of sides) {
    for (const z of [-27, -9, 9, 28]) {
      const x = s * 32;
      solid(x, 0.18, z, 8, 0.36, 11, 0xb5ad96);
      box(x, 0.54, z, 7.5, 0.1, 10.5, 0x326044); // soil, a little below the lawn
      plantings.tree(x, 0.67, z, rng);
      for (const sign of sides) {
        box(x + sign * 3.85, 0.54, z, 0.28, 0.27, 11, 0xb2a998);
        box(x, 0.54, z + sign * 5.36, 7.5, 0.27, 0.28, 0xb2a998);
        box(x + sign * 0.85, 0.68, z, 0.22, 0.17, 0.22, iron);
        box(x + sign * 0.85, 0.85, z, 0.18, 0.02, 0.18, brass, true);
        pool(x + sign * 0.85, 0.698, z, 3.5, 4, 0xffbd61, 0.18);
      }
      for (const sign of [-1, 1])
        for (let k = -4; k <= 4; k++) {
          plantings.shrub(x + 3 * sign, z + k);
        }
      collider(x, 0.18, z + 6.5, 4, 0.53, 0.8);
      for (const dx of [-1.65, 0, 1.65]) {
        box(x + dx, 0.18, z + 6.5, 0.12, 0.48, 0.62, iron);
        box(x + dx, 0.59, z + 6.15, 0.12, 0.72, 0.1, iron);
      }
      for (let i = 0; i < 5; i++) box(x, 0.62, z + 6.18 + i * 0.16, 4, 0.09, 0.14, 0xa56239);
      for (let i = 0; i < 3; i++) box(x, 0.78 + i * 0.18, z + 6.23, 4, 0.145, 0.08, 0x965234);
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
    for (const [y, h] of [[0.18, 0.22], [1.97, 0.25]]) box(x, y, 21, 2.6, h, 2.6, 0xe3d7bf);
    geo(new THREE.TorusGeometry(0.59, 0.046, 6, 32).translate(x, 5.06, 20.74), 0xfec568, true);
    pool(x, 0.2, 22.3, 5, 5, 0xffae54, 0.26);
  }
  // Two-tier fountain with arcing jets.
  for (const [r, y, h, col] of [
    [4, 0.18, 0.65, 0xd3c6b4],

    [1.6, 2.9, 0.25, 0xfbf3d8],
  ]) {
    geo(new THREE.CylinderGeometry(r, r, h, 36).translate(0, y + h / 2, 31), col);
  }
  // Bronze paving inlays and underwater lights surround the basin.
  for (const radius of [4.6, 6.9, 7.24]) {
    geo(new THREE.RingGeometry(radius - 0.085, radius, 48).rotateX(-Math.PI / 2).translate(0, 0.198, 31), 0xc8a161);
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
    geo(new THREE.TorusGeometry(r, 0.12, 6, 40).rotateX(Math.PI / 2).translate(0, y, 31), 0xfbdeaf);
  }

  pool(0, 0.195, 31, 14, 14, 0x257fff, 0.18);
  collider(0, 0.18, 31, 7, 0.72, 7);
  collider(0, 0.9, 31, 1.5, 2.25, 1.5);
  const updateWater = fountain(scene, geo);

  const props = [];
  const pavementY = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < 40 ? 0.18 : 0.16;
  for (const [x, z] of streetLampPositions()) {
    poles.push({ x, z, top: 5.55 });
    const ground = pavementY(x, z);
    // Flared cast-iron foot, stepped collars and a tapered shaft.
    const post = new THREE.LatheGeometry([
      new THREE.Vector2(0.34, ground),
      new THREE.Vector2(0.34, 0.3),
      new THREE.Vector2(0.25, 0.35),
      new THREE.Vector2(0.18, 0.96),
      new THREE.Vector2(0.1, 1.08),
      new THREE.Vector2(0.068, 5.62),
      new THREE.Vector2(0.24, 5.81),
    ], 6);
    geo(post.translate(x, 0, z), iron);
    for (const [y, radius] of [[0.94, 0.205], [5.8, 0.32], [6.72, 0.435]])
      geo(new THREE.CylinderGeometry(radius, radius, 0.09, 6).translate(x, y, z), 0x856443);
    geo(new THREE.CylinderGeometry(0.39, 0.26, 0.88, 6, 1, true).translate(x, 6.28, z), brass, true);
    // Follow the glass corners so the cage reads from either side of the street.
    for (let i = 0; i < 6; i++) {
      const dx = Math.sin(i * Math.PI / 3), dz = Math.cos(i * Math.PI / 3);
      beam(
        [x + dx * 0.26, 5.84, z + dz * 0.26],
        [x + dx * 0.39, 6.72, z + dz * 0.39],
        0.028, iron, undefined, 3,
      );
    }
    geo(new THREE.ConeGeometry(0.51, 0.37, 6).translate(x, 6.94, z), iron);
    pool(x, ground + 0.014, z, 11, 11, 0xffb057, 0.22);
    pool(x, 6.2, z + 0.38, 3, 3, 0xffc276, 0.32, true);
  }
  for (const street of WORLD.streets)
    for (const s of sides) {
      const curb = street + s * WORLD.streetFurnitureOffset;
      for (const cross of WORLD.streets)
        for (const dir of sides) {
          const z = cross + dir * WORLD.streetFurnitureOffset;
          // The mast arm projects over the crossing, and heroes swing from it. The signal
          // housing hangs entirely below the arm, so the arm never cuts through a lens.
          const end = curb - s * 5;
          poles.push({ x: curb, z, top: 3.4, end, bar: 5.25 });
          beam([curb, 5.25, z], [end, 5.25, z], MAST_ARM_RADIUS, iron);
          geo(new THREE.CylinderGeometry(0.115, 0.115, 0.1, 10).rotateZ(Math.PI / 2).translate(end, 5.25, z), iron);
          box(curb, 5.12, z, 0.27, 0.26, 0.27, iron); // clamp joining the arm to the post
          box(curb, pavementY(curb, z), z, 0.17, 5.45, 0.17, iron);
          box(curb, 3.4, z, 0.62, 1.7, 0.62, 0xeba62c);

          // Hooded lenses face the drivers.
          for (const alongZ of [true, false]) {
            const a = alongZ ? 0 : Math.PI / 2;
            for (const side of [-1, 1]) {
              const dx = alongZ ? 0 : side,
                dz = alongZ ? side : 0;
              box(curb + dx * 0.32, 3.44, z + dz * 0.32, alongZ ? 0.54 : 0.05, 1.61, alongZ ? 0.05 : 0.54, 0x171b25);
              for (let i = 0; i < 3; i++) {
                const y = 3.74 + i * 0.51;
                lenses.push({
                  x: curb + dx * 0.36,
                  y,
                  z: z + dz * 0.36,
                  angle: a,
                  axis: alongZ ? 'z' : 'x',
                  index: i,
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
          const hz = z + dir * 4;
          const base = pavementY(curb, hz);
          geo(new THREE.CylinderGeometry(0.17, 0.21, 0.86, 10).translate(curb, base + 0.43, hz), 0xc31924);
          geo(new THREE.CylinderGeometry(0.09, 0.23, 0.16, 10).translate(curb, base + 0.94, hz), 0xef3430);
          geo(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 10).translate(curb, base + 0.83, hz), iron);
          geo(new THREE.CylinderGeometry(0.1, 0.1, 0.65, 8).rotateZ(Math.PI / 2).translate(curb, base + 0.56, hz), 0xdb2528);
          for (const side of sides)
            geo(new THREE.CylinderGeometry(0.125, 0.125, 0.08, 6).rotateZ(Math.PI / 2)
              .translate(curb + side * 0.33, base + 0.56, hz), 0x464953);
        }
      for (const x of [-111, -27, 27, 111]) props.push([x, curb]);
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
  crates.name = 'Sidewalk crates';
  const dummy = new THREE.Object3D();
  const broken = new Map();
  props.forEach(([x, z], i) => {
    dummy.position.set(x, pavementY(x, z) + 0.55, z);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    crates.setMatrixAt(i, dummy.matrix);
  });
  crates.instanceMatrix.needsUpdate = true;
  scene.add(crates);
  const updateSignals = signals(scene, lenses);
  const updateGarden = plantings.finish();
  const updateWalkers = walkers(scene);
  function update(t, player, tier) {
    updateSignals(t);
    updateWalkers(t, tier, player.object.position);
    updateGarden(tier);
    updateWater(t, tier);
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
      dummy.position.set(x, pavementY(x, z) + 0.55, z);
      dummy.updateMatrix();
      crates.setMatrixAt(i, dummy.matrix);
    }
    dummy.scale.setScalar(1);
    crates.instanceMatrix.needsUpdate = true;
  }
  return { update, startle: updateWalkers.startle };
}
