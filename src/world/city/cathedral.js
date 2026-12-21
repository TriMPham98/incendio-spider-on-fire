import { limestone, stainedGlass } from './finishes.js';
import { enableReflection } from './reflections.js';
import * as THREE from 'three';
import { WORLD, NAVE } from '../config.js';

const ORB_SEG = [6, 4]; // the gold balls atop the spikes; perches stand on their faces as built

// Leaded glass. A radial fan of ruby and sapphire panes, surrounded by gold tracery.
function roseWindow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  c.translate(256, 256);
  c.fillStyle = '#221c38';
  c.fillRect(-256, -256, 512, 512);
  for (const [r, count] of [
    [210, 24],
    [133, 12],
    [55, 8],
  ]) {
    for (let i = 0; i < count; i++) {
      c.rotate((Math.PI * 2) / count);
      c.beginPath();
      c.ellipse(r, 0, r === 210 ? 34 : 48, ((r * Math.PI) / count) * 0.83, 0, 0, Math.PI * 2);
      c.fillStyle = ['#e23051', '#2264df', '#ffa329', '#35baff'][i % 4];
      c.fill();
      c.strokeStyle = '#ffcf77';
      c.lineWidth = 4;
      c.stroke();
      c.beginPath();
      c.arc(r, 0, 9, 0, 2 * Math.PI);
      c.fillStyle = '#fff3bc';
      c.fill();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.6, 1.24, 1.15) });
}

export function buildCathedral(scene, { box, inlay, solid, geo, beam, collider, pool }, random) {
  const stonework = limestone(scene, random);
  const glasswork = stainedGlass(scene);
  function masonry(...args) {
    stonework.stone(...args);
    collider(...args.slice(0, 6));
  }
  const ivory = 0xfff0d9,
    pearl = 0xe0d6c9,
    trim = 0xafaaa7,
    slate = 0x354560;
  const gold = 0xffbc50,
    wood = 0x562b22;
  const sides = [-1, 1];
  WORLD.mapFootprints.push({ x0: -15, x1: 15, z0: -29, z1: 16, h: 64, kind: 'landmark' });
  WORLD.sanctuary = NAVE;

  // Stack boxes inside a cone so a body meets the stone, not the air around it.
  function pinnacle(x, y, z, radius, h, perchable = false) {
    const orbR = Math.min(0.19, radius * 0.4);
    const perchY = y + h + orbR * 0.87; // the soles stand astride the crown of the orb
    const spireInfo = perchable ? { x, y: perchY, z, radius: orbR, tipBox: null, orbY: y + h, orbR, orbSeg: ORB_SEG } : null;
    for (let i = 0; i < 3; i++) {
      const w = 1.4 * radius * (1 - (i + 0.5) / 3);
      const sy = y + (i * h) / 3;
      const sh = perchable && i === 2 ? perchY - sy : h / 3;
      const b = collider(x, sy, z, w, sh, w);
      if (spireInfo && b && typeof b === 'object') {
        b.spire = spireInfo;
        if (i === 2) {
          b.spireTip = true;
          spireInfo.tipBox = b;
        }
      }
    }
    spike(x, y, z, radius, h);
  }
  function spike(x, y, z, radius, h) {
    geo(new THREE.ConeGeometry(radius, h, 8).translate(x, y + h / 2, z), ivory);
    geo(new THREE.SphereGeometry(Math.min(0.19, radius * 0.4), ...ORB_SEG).translate(x, y + h, z), gold, true);
  }

  // A round beam leaning in x, with a staircase of colliders along it.
  function raker(a, b, r, color, steps) {
    beam(a, b, r, color);
    const dx = (b[0] - a[0]) / steps,
      dy = (b[1] - a[1]) / steps;
    const w = 2 * r * Math.hypot(1, dx / dy);
    for (let i = 0; i < steps; i++)
      collider(a[0] + dx * (i + 0.5), a[1] + dy * i, a[2], Math.max(w, Math.abs(dx)), dy, 2 * r);
  }

  // Orient a lancet along the facade tangent. Layering narrow panes leaves stone mullions.
  function lancet(x, y, z, w, h, angle, color) {
    const a = w / 2,
      t = h - w * 0.8;
    const s = new THREE.Shape();
    s.moveTo(-a, 0);
    s.lineTo(a, 0);
    s.lineTo(a, t);
    s.quadraticCurveTo(a, t + w * 0.4, 0, h);
    s.quadraticCurveTo(-a, t + w * 0.4, -a, t);
    s.closePath();
    glasswork.pane(new THREE.ShapeGeometry(s, 5), w, color).rotateY(angle).translate(x, y, z);
    const point = (u, v) => [x + Math.cos(angle) * u, y + v, z - Math.sin(angle) * u];
    const outline = s.getPoints(5);
    for (let i = 1; i < outline.length; i++) {
      const p = outline[i - 1],
        q = outline[i];
      beam(point(p.x, p.y), point(q.x, q.y), 0.1, ivory);
    }
    for (let i = 1; i < 4; i++) beam(point(-a, (t * i) / 4), point(a, (t * i) / 4), 0.046, slate);
    for (let i = 0; i < 4; i++) {
      const mid = (t * (i + 0.5)) / 4;
      for (const side of sides) {
        beam(point(0, (t * i) / 4), point(side * a, mid), 0.036, slate);
        beam(point(0, (t * (i + 1)) / 4), point(side * a, mid), 0.036, slate);
      }
    }
    beam(point(0, 0), point(0, h), 0.055, slate);
  }

  // Raised marble floor and open south portal. No enclosing collider across the nave.
  solid(0, 0.18, -7, 30, 1.2, 44, pearl);
  for (let i = 0; i < 8; i++) masonry(0, 0.18, 15.4 + 0.8 * i, 17 + i, (8 - i) * 0.15, 0.8, ivory);
  masonry(0, 1.38, -28.5, 30, 22, 1, pearl);
  masonry(0, 10, 14, 16, 13.4, 1, pearl);
  for (const s of sides) {
    masonry(s * 5.8, 1.38, 14, 4.4, 8.62, 1, ivory);
    masonry(s * 14.5, 1.38, -7, 1, 22, 42, pearl);
    // Twin bell towers, openwork crowns and crocketed corner pinnacles.
    const x = s * 11.6;
    masonry(x, 1.38, 12, 7.6, 36.62, 8, pearl);
    // Bands and courses stand proud of the wall, so they are solid: a climber steps out over them.
    for (const y of [2, 10.03, 21, 23.03, 36, 37.6]) solid(x, y, 12, 8.2, 0.45, 8.6, ivory);
    for (const dx of [-3.5, 3.5])
      for (const z of [8, 16]) {
        solid(x + dx, 1.36, z, 1, 38.02, 1, ivory);
        pinnacle(x + dx, 39, z, 0.84, 5, true);
      }
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      // The tower is narrower in x than in z. Sills on the nave side start above the roof.
      const sill = i === 2 ? 27.4 : i === (s > 0 ? 3 : 1) ? 29 : 24;
      for (const offset of [-1.25, 1.25]) {
        // Nearly flush with the stone, so hands and feet on the wall stay in front of the glass.
        const px = x + Math.sin(a) * 3.83 + Math.cos(a) * offset;
        const pz = 12 + Math.cos(a) * 4.03 - Math.sin(a) * offset;
        lancet(px, sill, pz, 1.8, 35 - sill, a, gold);
        lancet(px, 11, pz, 1.8, 9, a, 0x498aed);
        // The tracery stands 0.13 m proud: a climber's hands and feet rest on it, not behind the glass.
        const nx = Math.round(Math.sin(a)), nz = Math.round(Math.cos(a));
        for (const [y, h] of [[sill, 35 - sill], [11, 9]])
          collider(px - nx * 0.015, y, pz - nz * 0.015, Math.abs(nz) * 2 + Math.abs(nx) * 0.23, h, Math.abs(nx) * 2 + Math.abs(nz) * 0.23);
      }
    }
    lancet(x, 3, 16.08, 3.8, 6, 0, gold);
    spike(x, 38, 12, 4.25, 25);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      beam([x + 4.25 * Math.cos(a), 38, 12 + 4.25 * Math.sin(a)], [x, 63, 12], 0.13, trim);
    }
    // Follow the spire in short steps, no wider than the tower so a climber can pass the eaves.
    const towerSpire = { x, y: 63.165, z: 12, radius: 0.19, tipBox: null, orbY: 63, orbR: 0.19, orbSeg: ORB_SEG };
    for (let i = 0; i < 20; i++) {
      const w = 2 * Math.min(3.8, (25 - i * 1.25) * 0.17);
      const sy = 38 + i * 1.25;
      const sh = i === 19 ? towerSpire.y - sy : 1.25;
      const b = collider(x, sy, 12, w, sh, w);
      if (b && typeof b === 'object') {
        b.spire = towerSpire;
        if (i === 19) {
          b.spireTip = true;
          towerSpire.tipBox = b;
        }
      }
    }
    for (const y of [39, 48]) {
      const r = (63 - y) * 0.17;
      geo(new THREE.CylinderGeometry(r, r + 0.2, 0.32, 8).translate(x, y, 12), ivory);
    }
    // Side galleries, flying buttresses and stained glass on both sides of the masonry.
    for (let i = 0; i < 6; i++) {
      const z = -25 + 6 * i;
      for (const face of sides)
        for (const dz of [-1.32, 0, 1.32]) {
          lancet(
            s * (14.5 + face * 0.54),
            5,
            z + dz,
            1.16,
            13,
            (s * face * Math.PI) / 2,
            [0xffb94a, 0x317edf, 0xef425a][(i + Math.sign(dz) + 3) % 3],
          );
        }
      const bz = z - 3;
      masonry(18 * s, 0.18, bz, 1.3, 10, 1.4, pearl);
      pinnacle(18 * s, 10, bz, 0.96, 4, true);
      raker([18 * s, 9, bz], [14.5 * s, 18, bz], 0.54, ivory, 8);
      solid(15 * s, 1.38, bz, 1.1, 23, 1.1, ivory);
      pinnacle(15 * s, 24, bz, 0.8, 4, true);
      masonry(9 * s, 1.38, bz, 1, 14, 1, ivory);
      for (const y of [1.4, 14.5]) box(9 * s, y, bz, 1.5, 0.65, 1.5, trim);
      const rib = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(9 * s, 15, bz),
        new THREE.Vector3(9 * s, 21, bz),
        new THREE.Vector3(0, 22.8, bz),
      );
      geo(new THREE.TubeGeometry(rib, 12, 0.29, 6), ivory);
    }
    // Pitched copper roof. Its collider steps track the top face and are low enough to walk up.
    beam([0, 32, -7.05], [15 * s, 23, -7.05], 0.55, slate, 43.7); // ends inside both gables
    // Standing seams follow the copper pitch. Keep the metal below the
    // traversal tolerance so the existing stairs remain the walkable surface.
    for (let i = 0; i < 35; i++) {
      const z = -28.7 + i * 1.27;
      beam([0, 32.65, z], [15.26 * s, 23.49, z], 0.045, 0x58767e);
    }
    beam([15.26 * s, 23.48, -29], [15.26 * s, 23.48, 15], 0.122, 0x48606a);
    const ROOF_STEPS = 26,
      tread = 15.28 / ROOF_STEPS;
    for (let i = 0; i < ROOF_STEPS; i++)
      collider(s * tread * (i + 0.5), 23, -7, tread, 9.64 - 0.6 * tread * (i + 1), 44);
    for (const z of [-29.1, 15]) beam([0, 32, z], [15 * s, 23, z], 0.42, ivory);
    for (let i = 0; i < 7; i++) {
      const x = (i + 1) * 0.89;
      box(s * x, 24, 15.02, 0.17, 7.5 - x * 0.6, 0.29, ivory);
    }
    for (const dx of [5.6, 7.2]) {
      solid(s * dx, 1.38, 14.93, 0.55, 21.6, 0.92, ivory);
      pinnacle(s * dx, 23, 14.93, 0.55, 4);
    }
    for (let i = 0; i < 4; i++) {
      solid(s * (3.68 + i * 0.34), 1.38, 14.64 + i * 0.1, 0.3, 8.6, 0.38, trim);
      raker([s * (3.68 + i * 0.34), 10, 14.64 + i * 0.1], [0, 13 + i * 0.28, 14.64 + i * 0.1], 0.17, ivory, 6);
    }
    // Pew banks keep a wide central aisle clear.
    for (let i = 0; i < 10; i++) {
      const z = 9 - i * 2.9;
      solid(s * 5, 1.38, z, 5.4, 0.55, 0.75, wood);
      solid(s * 5, 1.9, z + 0.32, 5.4, 0.66, 0.18, wood);
    }
  }
  // Drawn just inside the walls, gables and roof, which would otherwise share its faces
  stonework.stone(0, 23, -7.02, 29.9, 0.42, 43.86, trim);
  collider(0, 23, -7, 30, 0.4, 44);
  // The back gable stands proud of the wall below it and the roof slab that ends at the same place
  for (const z of [-29.06, 14.5]) {
    const gable = new THREE.Shape();
    gable.moveTo(-15, 22.98);
    gable.lineTo(15, 22.98);
    gable.lineTo(0, 32);
    gable.closePath();
    geo(new THREE.ExtrudeGeometry(gable, { depth: 0.45, bevelEnabled: false }).translate(0, 0, z), ivory);
  }
  const glass = roseWindow();
  const roseGeo = new THREE.CircleGeometry(4.5, 48);
  for (const [z, angle] of [
    [14.65, 0],
    [13.4, Math.PI],
    [-29.15, Math.PI],
    [-27.9, 0],
  ]) {
    const mesh = enableReflection(new THREE.Mesh(roseGeo, glass));
    mesh.rotation.y = angle;
    mesh.position.set(0, 18.6, z);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    for (const r of [4.54, 4.97]) geo(new THREE.TorusGeometry(r, 0.2, 6, 36).translate(0, 18.6, z), trim);
  }
  box(0, 29, 15.1, 0.36, 5, 0.36, ivory);
  box(0, 32.4, 15.1, 2.5, 0.36, 0.36, ivory);
  // Feet stand on the marble at 1.38, so the runner lies within a few millimetres of it or they sink in.
  inlay(0, 1.366, -4, 3.8, 0.02, 36, 0x85102b);
  masonry(0, 1.38, -23, 6, 1.3, 2, ivory);
  box(0, 3, -27, 0.42, 9, 0.38, gold, true);
  collider(0, 3, -27, 0.42, 9, 0.38);
  box(0, 9, -27, 4, 0.48, 0.38, gold, true);
  collider(0, 9, -27, 4, 0.48, 0.38);
  for (const x of [-2.6, -2, 2, 2.6]) {
    box(x, 2.68, -23, 0.14, 0.8, 0.14, ivory);
    geo(new THREE.SphereGeometry(0.13, 8, 5).scale(1, 2, 1).translate(x, 3.58, -23), gold, true);
  }
  // Inlaid runner, carved pew ends and paired banks of pendant lanterns.
  for (const s of sides) {
    for (const edge of [1.62, 1.82]) inlay(s * edge, 1.383, -4, 0.05, 0.008, 36, 0xe5aa45, 1);
    for (let i = 0; i < 10; i++) {
      const z = 9 - i * 2.9;
      box(s * 5, 2.54, z + 0.32, 5.52, 0.09, 0.23, 0xb67936);
      for (const x of [2.36, 7.64]) {
        solid(s * x, 1.38, z, 0.19, 1.31, 1, 0x4a241c);
        geo(new THREE.SphereGeometry(0.15, 8, 6).translate(s * x, 2.74, z + 0.32), 0xb67936);
      }
    }
    for (let i = 0; i < 6; i++) {
      const z = 6 - i * 6,
        x = s * 6;
      box(x, 10, z, 0.065, 13, 0.065, 0x282339);
      geo(new THREE.CylinderGeometry(0.48, 0.34, 1.4, 8).translate(x, 9.4, z), 0xffce8a, true);
      for (const y of [8.7, 10.1]) geo(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 8).translate(x, y, z), 0x865428);
      for (const dx of [-0.32, 0.32]) box(x + dx, 8.7, z + 0.24, 0.045, 1.4, 0.05, 0x412d25);
      pool(s * 10, 1.394, z, 7, 8, [0xff6425, 0x367bff, 0xd32b42][i % 3], 0.27);
    }
    // Deep reveals around the main door and fluted shafts on each tower.
    for (const dx of [-2.78, 0, 2.78]) {
      const x = s * 11.6 + dx;
      solid(x, 2, 16.2, 0.28, 35, 0.38, ivory);
      for (const y of [1.97, 9.8, 20.97, 22.97, 35.7, 37.4]) solid(x, y, 16.36, 0.61, 0.36, 0.56, trim);
    }
    for (const y of [2.6, 10.5, 22.5, 36.5]) {
      box(s * 11.6, y, 12, 8.5, 0.14, 8.9, trim);
      box(s * 11.6, y + 0.14, 12, 8.4, 0.13, 8.8, ivory);
      collider(s * 11.6, y, 12, 8.5, 0.27, 8.9);
    }
    for (let i = 0; i < 6; i++) {
      const y = 40 + i * 3.5;
      const r = (63 - y) * 0.17;
      geo(new THREE.CylinderGeometry(r + 0.12, r + 0.2, 0.23, 8).translate(s * 11.6, y, 12), trim);
    }
    for (const y of [3.2, 8.6]) {
      box(s * 5.6, y, 15.5, 0.53, 0.93, 0.42, 0xffcc83, true);
      for (const dy of [-0.05, 0.93]) box(s * 5.6, y + dy, 15.5, 0.73, 0.12, 0.65, 0x714319);
      pool(s * 5.6, y + 0.45, 15.78, 4, 5, 0xff8d24, 0.65, true);
    }
    for (const z of [14.2, 15.3]) {
      box(s * 3.62, 1.39, z, 0.18, 8.58, 0.2, 0x724624);
      for (const y of [1.39, 9.55]) box(s * 3.8, y, z, 0.65, 0.4, 0.48, ivory);
    }
    for (let i = 0; i < 5; i++) {
      const x = s * (5 + i * 1.28);
      const h = 11 - Math.abs(i - 1) * 1.6;
      solid(x, 1.4, -27.32, 0.95, h, 0.5, 0x50352c);
      box(x, 1.4, -27, 0.11, h, 0.1, 0xd9a25e);
      pinnacle(x, 1.4 + h, -27.32, 0.65, 2);
    }
    box(s * 2.75, 1.4, -21.96, 0.23, 1.26, 0.13, 0xbd8b43);
  }
  for (const y of [1.45, 2.51]) box(0, y, -21.94, 5.6, 0.11, 0.12, 0xbd8b43);
  // Recessed fanlight above the open portal.
  geo(new THREE.CircleGeometry(2.38, 32, 0, Math.PI).translate(0, 10.04, 14.54), 0x432920);
  for (let i = 0; i < 13; i++) {
    const a = (i * Math.PI) / 12;
    beam([0, 10.07, 14.59], [2.32 * Math.cos(a), 10.07 + 2.32 * Math.sin(a), 14.59], 0.045, 0xffc36b);
  }
  for (const r of [0.81, 1.57, 2.34]) {
    geo(new THREE.TorusGeometry(r, 0.067, 6, 40, Math.PI).translate(0, 10.07, 14.61), 0xf9c780);
  }
  // Radiating spokes around the sanctuary cross.
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24,
      r = i % 2 ? 4.3 : 5.1;
    beam(
      [Math.cos(a) * 0.8, 9 + Math.sin(a) * 0.8, -27.6],
      [Math.cos(a) * r, 9 + Math.sin(a) * r, -27.6],
      0.034,
      0xd29539,
    );
  }
  pool(0, 9, -27.24, 11, 12, 0xff991d, 0.46, true);
  pool(0, 18.6, 15.22, 14, 14, 0xffb75d, 0.18, true);
  pool(0, 0.2, 21.6, 19, 9, 0xff982a, 0.29);
  for (const x of [-11.6, 11.6]) {
    pool(x, 5, 16.58, 8, 15, 0xff9734, 0.23, true);
    pool(x, 28, 16.58, 8, 17, 0xffbc4b, 0.19, true);
  }
  stonework.finish();
  glasswork.finish();
  for (const [y, z, power] of [
    [6, -21, 200],
    [7, 5, 145],
    [8, 21, 360],
  ]) {
    const light = enableReflection(new THREE.PointLight(0xffb765, power, 36));
    light.position.set(0, y, z);
    scene.add(light);
  }
}
