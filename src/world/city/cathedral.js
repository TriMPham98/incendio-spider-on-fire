import { limestone, stainedGlass } from './finishes.js';
import { enableReflection } from './reflections.js';
import * as THREE from 'three';
import { WORLD, NAVE, PEW_ROWS } from '../config.js';

const ORB_SEG = [6, 4]; // the gold balls atop the spikes; perches stand on their faces as built

// Twelve radial bays with leaded petals and a double border of coloured glass.
function roseWindow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d');
  c.translate(512, 512);
  const turn = Math.PI * 2;
  const lead = '#100e25', brass = '#ffc675', cream = '#fff1b2';
  function disc(x, r, color, edge = lead, width = 5) {
    c.beginPath();
    c.arc(x, 0, r, 0, turn);
    c.fillStyle = color;
    c.fill();
    c.strokeStyle = edge;
    c.lineWidth = width;
    c.stroke();
  }
  function petal(start, end, width, color) {
    c.beginPath();
    c.moveTo(start, 0);
    const shoulder = start + (end - start) * 0.7;
    for (const side of [-1, 1]) {
      c.quadraticCurveTo(shoulder, side * width, side < 0 ? end : start, 0);
    }
    c.fillStyle = color;
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = lead;
    c.stroke();
  }
  disc(0, 512, lead);
  disc(0, 496, '#13369d', brass, 9);
  disc(0, 430, '#941639', brass);
  disc(0, 395, '#141731', brass, 10);
  for (let i = 0; i < 48; i++) {
    c.rotate(turn / 48);
    disc(463, 25, i % 2 ? '#dc2241' : '#35a1ec');
    disc(463, 10, cream);
    disc(412, 8, brass, lead, 2);
  }
  for (let i = 0; i < 12; i++) {
    c.rotate(turn / 12);
    petal(76, 394, 220, brass);
    petal(94, 379, 193, i % 2 ? '#2346d7' : '#b80f3c');
    petal(109, 355, 145, i % 2 ? '#34c8fa' : '#ff532f');
    petal(120, 324, 85, i % 2 ? '#18228c' : '#970732');
    disc(243, 31, brass);
    disc(243, 17, cream);
    c.rotate(turn / 24);
    disc(337, 43, '#1637a2', brass);
    for (let j = 0; j < 4; j++) {
      c.save();
      c.translate(337, 0);
      c.rotate(j * turn / 4);
      disc(19, 13, '#79ddff', lead, 3);
      c.restore();
    }
    c.rotate(-turn / 24);
  }
  disc(0, 96, '#851038', brass, 9);
  for (let i = 0; i < 8; i++) {
    c.rotate(turn / 8);
    petal(0, 89, 66, '#ffb02a');
  }
  disc(0, 32, cream);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false });
}

// A repeating painted vault, aligned to the six-metre bays between the ribs.
function vaultCeiling(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  c.fillStyle = '#354777';
  c.fillRect(0, 0, 512, 512);
  c.translate(256, 256);
  for (const width of [484, 464]) {
    c.strokeStyle = '#c6985c';
    c.lineWidth = 4;
    c.strokeRect(-width / 2, -width / 2, width, width);
  }
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      c.save();
      c.translate(i * 87, j * 87);
      const size = i || j ? ((i + j) % 2 ? 10 : 22) : 56;
      c.fillStyle = '#ffe499';
      c.beginPath();
      for (let k = 0; k < 16; k++) {
        const a = k * Math.PI / 8;
        const r = size * (k % 2 ? 0.24 : k % 4 ? 0.57 : 1);
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.fill();
      c.restore();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 7);
  map.anisotropy = 4;
  const panel = enableReflection(new THREE.Mesh(
    new THREE.PlaneGeometry(18, 42).rotateX(Math.PI / 2).translate(0, 22.975, -7),
    new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.28 }),
  ));
  panel.receiveShadow = true;
  scene.add(panel);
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
    const spireInfo = perchable ? { x, y: perchY, z, radius: orbR, tipBox: null, orbY: y + h, orbR, orbSeg: ORB_SEG, shaft: { r: 0, slope: radius / h, rib: 0 } } : null;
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
  function spike(x, y, z, radius, h, color = ivory) {
    geo(new THREE.ConeGeometry(radius, h, 8).translate(x, y + h / 2, z), color);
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
    spike(x, 38, 12, 4.25, 25, 0x386476);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      beam([x + 4.25 * Math.cos(a), 38, 12 + 4.25 * Math.sin(a)], [x, 63, 12], 0.13, 0xe4b676);
      // Fit the pointed lights to the sloping plane of each octagonal facet.
      const mid = a + Math.PI / 8;
      const slope = 0.17 * Math.cos(Math.PI / 8);
      function inset(y, width, height, offset, color, lit) {
        const shape = new THREE.Shape();
        shape.moveTo(-width, 0);
        shape.lineTo(width, 0);
        shape.lineTo(width * 0.64, height * 0.72);
        shape.lineTo(0, height);
        shape.lineTo(-width * 0.64, height * 0.72);
        shape.closePath();
        const r = (63 - y) * slope + offset;
        geo(new THREE.ShapeGeometry(shape).rotateX(-Math.atan(slope)).rotateY(Math.PI / 2 - mid)
          .translate(x + r * Math.cos(mid), y, 12 + r * Math.sin(mid)), color, lit);
      }
      inset(40.25, 0.93, 6.9, 0.025, ivory, false);
      inset(40.43, 0.77, 6.39, 0.047, 0x101525, false);
      inset(40.74, 0.32, 5.23, 0.069, 0xffba55, true);
      inset(48.45, 0.48, 5.13, 0.025, 0x12182c, false);
      inset(48.69, 0.18, 4.36, 0.045, 0xffcf7a, true);
    }
    // Follow the spire in short steps, no wider than the tower so a climber can pass the eaves.
    const towerSpire = { x, y: 63.165, z: 12, radius: 0.19, tipBox: null, orbY: 63, orbR: 0.19, orbSeg: ORB_SEG, shaft: { r: 0, slope: 0.17, rib: 0.115 } };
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
      for (const dx of sides) {
        for (const dz of sides)
          beam([9 * s + dx * 0.46, 2, bz + dz * 0.46], [9 * s + dx * 0.46, 14.55, bz + dz * 0.46], 0.16, ivory);
      }
      for (const y of [2.06, 14.32, 14.98]) box(9 * s, y, bz, 1.55, 0.12, 1.55, 0xbd8b43);
      // Leave the sanctuary end wall clear for the rose and its surround.
      if (i === 0) continue;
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
    // Diamond bands set into the copper between the standing seams.
    for (let i = 0; i < 8; i++) {
      const z = -26.16 + i * 5.08;
      const roof = (x, dz) => [s * x, 32.65 - x * 0.6, z + dz];
      for (const direction of sides) {
        for (const x of [2, 8]) beam(roof(x, 0), roof(5, direction * 2.54), 0.065, 0xba965f);
        for (const x of [3.45, 6.55]) beam(roof(x, 0), roof(5, direction * 1.27), 0.06, 0x96bdb9);
      }
    }
    // Tall sanctuary windows flank the rose on the previously blind north wall.
    for (const x of [7.3, 10.1, 12.9]) {
      for (const [z, angle] of [[-29.05, Math.PI], [-27.95, 0]])
        lancet(s * x, 4, z, 2.13, 17.8, angle, x === 10.1 ? 0xffbd60 : 0x487bff);
      box(s * x, 3.68, -29.08, 2.52, 0.32, 0.25, ivory);
    }
    for (const x of [5.88, 8.7, 11.5, 14.3]) {
      box(s * x, 1.38, -29.07, 0.35, 21.48, 0.22, ivory);
      for (const y of [2, 3.58, 20.1, 22.3])
        box(s * x, y, -29.11, 0.74, 0.35, 0.28, trim);
    }
    for (const x of [1.4, 4.1]) lancet(s * x, 3, -29.05, 2.1, 9.6, Math.PI, 0xdc3059);
    for (const dx of [5.6, 7.2]) {
      solid(s * dx, 1.38, 14.93, 0.55, 21.6, 0.92, ivory);
      pinnacle(s * dx, 23, 14.93, 0.55, 4);
    }
    for (let i = 0; i < 4; i++) {
      solid(s * (3.68 + i * 0.34), 1.38, 14.64 + i * 0.1, 0.3, 8.6, 0.38, trim);
      raker([s * (3.68 + i * 0.34), 10, 14.64 + i * 0.1], [0, 13 + i * 0.28, 14.64 + i * 0.1], 0.17, ivory, 6);
    }
    // Pew banks keep a wide central aisle clear.
    for (const z of PEW_ROWS) {
      box(s * 5, 1.38, z, 5.4, 0.55, 0.75, wood);
      collider(s * 5, 1.38, z, 5.4, 0.55, 0.75).pewSeat = true;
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
  // Graduated arcade under both gable peaks.
  for (const [z, angle] of [[15.01, 0], [-29.13, Math.PI]]) {
    box(0, 23.55, z, 15, 0.32, 0.32, trim);
    for (let i = -4; i <= 4; i++) {
      const x = i * 1.52;
      lancet(x, 24.1, z, 1.19, 6.55 - Math.abs(x) * 0.65, angle, i % 2 ? 0x538dff : 0xffba5e);
    }
  }
  vaultCeiling(scene);
  // Diagonal ribs spring from each capital to a gilded boss at the bay centre.
  for (let i = 0; i < 6; i++) {
    const z = -25 + i * 6;
    for (const s of sides) {
      for (const dz of sides) {
        const rib = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(s * 9, 15, z + dz * 3),
          new THREE.Vector3(s * 9, 21, z + dz * 3),
          new THREE.Vector3(0, 22.65, z),
        );
        geo(new THREE.TubeGeometry(rib, 12, 0.17, 6), pearl);
      }
      // Continue the arcade along the nave.
      const arch = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(s * 9, 15, z - 3),
        new THREE.Vector3(s * 9, 24, z),
        new THREE.Vector3(s * 9, 15, z + 3),
      );
      geo(new THREE.TubeGeometry(arch, 14, 0.23, 6), ivory);
    }
    geo(new THREE.SphereGeometry(0.51, 10, 6).translate(0, 22.62, z), gold);
  }
  beam([0, 22.9, -28], [0, 22.9, 13.5], 0.14, ivory);
  const glass = roseWindow();
  // Fit the whole moulding between the portal peak (14.01) and vault (23).
  const roseY = 18.5, scale = 0.81;
  const roseGeo = new THREE.CircleGeometry(4.5 * scale, 96);
  for (const [z, angle] of [
    [14.65, 0],
    [13.4, Math.PI],
    [-29.15, Math.PI],
    [-27.9, 0],
  ]) {
    const mesh = enableReflection(new THREE.Mesh(roseGeo, glass));
    mesh.rotation.y = angle;
    mesh.position.set(0, roseY, z);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    const front = z + Math.cos(angle) * 0.065;
    for (const r of [0.87, 3.5, 4.13])
      geo(new THREE.TorusGeometry(r * scale, 0.058, 5, 60).translate(0, roseY, front), gold);
    for (let i = 0; i < 12; i++) {
      const a = (i + 0.5) * Math.PI / 6;
      const point = r => [r * scale * Math.cos(a), roseY + r * scale * Math.sin(a), front];
      beam(point(0.87), point(2.63), 0.078, trim);
      geo(new THREE.TorusGeometry(0.37 * scale, 0.067, 5, 16).translate(...point(2.96)), ivory);
    }
    for (const r of [4.54, 4.97]) geo(new THREE.TorusGeometry(r * scale, 0.18, 8, 72).translate(0, roseY, z), trim);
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
    for (const z of PEW_ROWS) {
      box(s * 5, 2.54, z + 0.32, 5.52, 0.09, 0.23, 0xb67936);
      // Raised walnut panels with brass shoulders on the back of each pew.
      for (const x of [3.34, 5, 6.66]) {
        box(s * x, 2.01, z + .423, 1.49, .44, .032, 0x623322);
        box(s * x, 2.39, z + .444, 1.38, .022, .016, 0xc79448);
      }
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
      // Tapered bronze cage follows the glass on all eight faces.
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 4;
        const edge = (r, y) => [x + r * Math.cos(a), y, z + r * Math.sin(a)];
        beam(edge(0.35, 8.77), edge(0.49, 10.16), 0.026, 0x412d25);
        beam(edge(0.5, 10.17), [x, 10.66, z], 0.035, 0xb17d3e);
      }
      geo(new THREE.CylinderGeometry(0.39, 0.08, 0.36, 8).translate(x, 8.55, z), 0x865428);
      geo(new THREE.OctahedronGeometry(0.145).translate(x, 8.32, z), gold);
      pool(s * 10, 1.394, z, 7, 8, [0xff6425, 0x367bff, 0xd32b42][i % 3], 0.27);
    }
    // The final bay meets the back of the bell tower.
    box(9 * s, 14.5, 8, 1.5, 0.65, 1.5, trim);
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
      geo(new THREE.CylinderGeometry(r + 0.12, r + 0.2, 0.23, 8).translate(s * 11.6, y, 12), i % 2 ? 0xc29357 : ivory);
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
      // Three flue pipes per wooden bay with dark mouths and brass collars.
      for (const dx of [-0.3, 0, 0.3]) {
        const px = x + dx, length = h - (dx ? 1.85 : 1.3);
        geo(new THREE.CylinderGeometry(0.138, 0.138, length, 10).translate(px, 2.48 + length / 2, -26.98), 0xd5c7b0);
        for (const y of [2.61, 3.42, 2.4 + length])
          geo(new THREE.CylinderGeometry(0.149, 0.149, 0.085, 10).translate(px, y, -26.98), 0xcd8a37);
        box(px, 3.5, -26.845, 0.18, 0.21, 0.036, 0x36232a);
      }
      box(x, 2.32, -26.97, 1.05, 0.18, 0.4, 0xa56e35);
      pinnacle(x, 1.4 + h, -27.32, 0.65, 2);
    }
    box(s * 2.75, 1.4, -21.96, 0.23, 1.26, 0.13, 0xbd8b43);
  }
  for (const y of [1.45, 2.51]) box(0, y, -21.94, 5.6, 0.11, 0.12, 0xbd8b43);
  // Burgundy frontal with a gilded cross and paired votive lights.
  box(0, 1.59, -21.966, 1.68, 1.076, .08, 0x771934);
  for (const x of [-.76, .76]) box(x, 1.59, -21.918, .035, 1.076, .022, gold);
  box(0, 1.73, -21.91, .09, .78, .045, gold);
  box(0, 2.21, -21.896, .48, .09, .044, gold);
  for (const side of sides) {
    for (let j = 0; j < 5; j++) {
      const x = side * (1.18 + .32 * j), height = .16 + .04 * (j % 3);
      box(x, 2.68, -22.31, .19, height, .19, 0x972437);
      geo(new THREE.SphereGeometry(.055, 6, 4).scale(1, 1.8, 1).translate(x, 2.75 + height, -22.31), 0xffde88, true);
    }
    pool(side * 1.85, 2.99, -22.16, 2.6, 1.2, 0xff8b29, .35, true);
  }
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
  pool(0, roseY, 15.22, 14, 14, 0xffb75d, 0.18, true);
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
