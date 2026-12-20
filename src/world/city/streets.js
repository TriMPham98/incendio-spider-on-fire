import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blocks, WORLD } from '../config.js';
import { enableReflection } from './reflections.js';

// One atlas for the entire neighborhood. Each row is a different shop or street blade.
const shops = [
  ['BROADWAY', '#780b2c', '#ffdb82', 0x9b1135],
  ['WEST END BOOKS', '#122c30', '#f8d6aa', 0x146259],
  ['EMPIRE DINER', '#0c2040', '#60eaff', 0x174c76],
  ['PIZZA   ★   NY', '#830c18', '#ffe394', 0xad1d2a],
  ['MIDTOWN HOTEL', '#101625', '#ffcc78', 0x263143],
  ['FIFTH & BEAN', '#3c211a', '#ffd290', 0x77432b],
  ['METRO RECORDS', '#271741', '#ff6592', 0x673362],
  ['PARK FLORIST', '#143a35', '#f9f0d2', 0x207668],
];
// Metres of the lettered face of a shop fascia.
const FASCIA = { w: 11.65, h: 1.13 };
// The cathedral fills the block from 5 Av to Madison Av and 50 St to 51 St.
// Green blades in the city's style: as long as the name needs, with a small raised St or Av.
const BLADE = { h: 0.6, depth: 0.05, corner: 0.06 };
const blades = [
  ['W 51', 'St', 2.05],
  ['E 51', 'St', 1.95],
  ['W 50', 'St', 2.05],
  ['E 50', 'St', 1.95],
  ['5', 'Av', 1.4],
  ['Madison', 'Av', 2.75],
].map(([name, suffix, w]) => ({ name, suffix, w }));
const GREEN = '#00613f';
// Fifth Avenue is where the numbered streets change from West to East.
const streetBlade = (avenue, cross, dx) => cross * 2 + (avenue === 0 && dx < 0 ? 0 : 1);
const avenueBlade = (avenue) => 4 + avenue;

function bladeShape(w) {
  const x = w / 2, y = BLADE.h / 2, r = BLADE.corner;
  return new THREE.Shape()
    .moveTo(r - x, -y)
    .lineTo(x - r, -y).quadraticCurveTo(x, -y, x, r - y)
    .lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y)
    .lineTo(r - x, y).quadraticCurveTo(-x, y, -x, y - r)
    .lineTo(-x, r - y).quadraticCurveTo(-x, -y, r - x, -y);
}

function lettering(scene) {
  const stride = 160;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = stride * (shops.length + blades.length);
  const ctx = canvas.getContext('2d');
  // Draw in the proportions of the finished sign, squeezed into the row, so letters are not stretched.
  function row(i, w, h, back, draw) {
    const W = ((stride - 6) * w) / h;
    ctx.save();
    ctx.translate(0, stride * i);
    ctx.scale(canvas.width / W, 1);
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, W, stride);
    draw(W);
    ctx.restore();
  }
  shops.forEach(([name, back, ink], i) => row(i, FASCIA.w, FASCIA.h, back, (W) => {
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.lineWidth = 3;
    ctx.strokeRect(11, 10, W - 22, 140);
    ctx.font = i % 3 === 1 ? 'bold 98px Georgia' : '900 106px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = ink;
    ctx.shadowBlur = 12;
    ctx.fillText(name, W / 2, 86, W - 70);
  }));
  blades.forEach(({ name, suffix, w }, i) => row(shops.length + i, w, BLADE.h, GREEN, (W) => {
    ctx.strokeStyle = ctx.fillStyle = '#f4faf6';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(10, 11, W - 20, 138, 10);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const big = 'bold 122px Arial, Helvetica, sans-serif', small = 'bold 74px Arial, Helvetica, sans-serif';
    ctx.font = small;
    const suffixW = ctx.measureText(suffix).width;
    ctx.font = big;
    const nameW = ctx.measureText(name).width, gap = 18;
    const x = (W - nameW - gap - suffixW) / 2;
    ctx.fillText(name, x, 124);
    // The small letters hang from the cap line of the large ones.
    ctx.font = small;
    ctx.fillText(suffix, x + nameW + gap, 90);
  }));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  // The lettering lies a centimetre or two off its backing: bias it forward so it never flickers from afar.
  const labelMat = new THREE.MeshBasicMaterial({
    map,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  const pieces = [];
  function add(g, index, x, y, z, angle) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++)
      uv.setY(i, 1 - (index * stride + 3 + (1 - uv.getY(i)) * (stride - 6)) / canvas.height);
    pieces.push(g.rotateY(angle).translate(x, y, z));
  }
  function shop(index, x, y, z, angle) {
    add(new THREE.PlaneGeometry(FASCIA.w, FASCIA.h), index, x, y, z, angle);
  }
  function blade(index, x, y, z, angle) {
    const { w } = blades[index];
    const g = new THREE.ShapeGeometry(bladeShape(w), 4);
    const { position, uv } = g.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / w + 0.5, position.getY(i) / BLADE.h + 0.5);
    add(g, shops.length + index, x, y, z, angle);
  }
  function finish() {
    const mesh = enableReflection(new THREE.Mesh(mergeGeometries(pieces), labelMat));
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return { shop, blade, finish };
}

export function dressStreets(scene, { box, geo, pool, collider }) {
  const labels = lettering(scene);
  const iron = 0x212637;
  // A thin double-sided plate; at angle 0 it runs along x and faces +z and -z.
  function blade(index, x, y, z, angle) {
    const plate = new THREE.ExtrudeGeometry(bladeShape(blades[index].w), {
      depth: BLADE.depth, bevelEnabled: false, curveSegments: 4,
    });
    geo(plate.translate(0, 0, -BLADE.depth / 2).rotateY(angle).translate(x, y, z), GREEN);
    const out = BLADE.depth / 2 + 0.012;
    for (const a of [angle, angle + Math.PI])
      labels.blade(index, x + Math.sin(a) * out, y, z + Math.cos(a) * out, a);
  }
  for (const [i, street] of WORLD.streets.entries())
    for (const [j, cross] of WORLD.streets.entries()) {
      for (const dx of [-1, 1])
        for (const dz of [-1, 1]) {
          const x = street + dx * WORLD.streetFurnitureOffset,
            z = cross + dz * WORLD.streetFurnitureOffset;
          // Each blade runs along the street it names. The post stops below the lower one and
          // brackets grip the plates by their edges, so nothing crosses the lettering.
          box(x, 5.6, z, 0.13, 0.22, 0.13, iron);
          box(x, 5.8, z, 0.34, 0.09, 0.12, iron);
          blade(streetBlade(i, j, dx), x, 6.15, z, 0);
          box(x, 6.42, z, 0.12, 0.13, 0.12, iron);
          blade(avenueBlade(i), x, 6.82, z, Math.PI / 2);
        }
    }

  // Normal points into the street, tangent runs left to right as seen from the plaza.
  function storefront(x, z, nx, nz, index) {
    const [, , ink, awning] = shops[index];
    const angle = Math.atan2(nx, nz);
    function panel(u, y, v, w, h, d, col, lit = false) {
      box(x + nz * u + nx * v, y, z - nx * u + nz * v, nx ? d : w, h, nx ? w : d, col, lit);
    }
    panel(0, 3.96, 0.18, 12, 1.24, 0.36, iron);
    labels.shop(index, x + nx * 0.38, 4.57, z + nz * 0.38, angle);
    panel(0, 3.64, 0.84, 12, 0.23, 1.7, awning);
    panel(0, 3.37, 1.64, 12, 0.45, 0.13, awning);
    for (let k = -5.75; k < 6; k += 1) {
      if (index % 2 === 1) {
        panel(k, 3.87, 0.84, 0.39, 0.025, 1.7, 0xf5dbb6);
        panel(k, 3.36, 1.72, 0.39, 0.47, 0.04, 0xf5dbb6);
      } else {
        panel(k, 3.53, 1.74, 0.12, 0.12, 0.08, 0xffbf76, true);
      }
    }
    for (const u of [-5.9, -2, 2, 5.9]) panel(u, 0.16, 0.1, 0.22, 3.5, 0.23, iron);
    panel(0, 3.58, 0.82, 11.5, 0.06, 0.1, 0xffd599, true);
    pool(x + nx * 1.5, 0.176, z + nz * 1.5, nx ? 3 : 13, nx ? 13 : 3, ink, 0.22);
  }
  blocks.forEach(({ x, z, east, south, height }, i) => {
    for (const [nx, nz] of [
      [-east, 0],
      [0, -south],
    ]) {
      if (!nx && !nz) continue;
      for (const k of [-1, 0, 1]) {
        const index = (i * 3 + k + 1 + (nx ? 3 : 0)) % shops.length;
        storefront(x + 18 * nx + 12 * k * nz, z + 18 * nz - 12 * k * nx, nx, nz, index);
      }
      // The run of awnings and the fascia above it are solid, so nobody climbs through the lettering.
      for (const [y, h, d] of [
        [3.6, 0.295, 1.71],
        [3.895, 1.305, 0.38],
      ])
        collider(x + nx * (18 + d / 2), y, z + nz * (18 + d / 2), nx ? d : 36, h, nx ? 36 : d);
    }
    // Flashing and drainage seams on the launch decks leave the takeoff edge clear.
    for (const s of [-1, 1]) {
      box(x + 17.8 * s, height, z, 0.43, 0.02, 36, 0x84909e);
      box(x, height, z + 17.8 * s, 35, 0.02, 0.43, 0x84909e);
      for (let k = -15; k <= 15; k += 5) {
        box(x + 17.8 * s, height + 0.021, z + k, 0.12, 0.008, 1.3, 0xff3649, true);
        box(x + k, height + 0.021, z + 17.8 * s, 1.3, 0.008, 0.12, 0xff3649, true);
      }
    }
    for (let k = -16; k <= 16; k += 4) {
      box(x + k, height, z, 0.046, 0.012, 35.5, 0x222736);
      box(x, height, z + k, 35.5, 0.009, 0.046, 0x222736);
    }
    // Cast-iron roof drains.
    for (const dir of [-1, 1]) {
      const px = x + dir * 13,
        pz = z + south * 12;
      geo(new THREE.CylinderGeometry(0.45, 0.45, 0.03, 12).translate(px, height + 0.015, pz), iron);
      for (let k = -2; k <= 2; k++) box(px + 0.13 * k, height + 0.03, pz, 0.055, 0.01, 0.63, 0x525d6d);
    }
  });
  labels.finish();
}
