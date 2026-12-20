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
// Metres of the lettered face of a shop fascia and of a street blade.
const FASCIA = { w: 11.65, h: 1.13 };
const BLADE = { w: 2.7, h: 0.59 };
const names = ['E 51 St', 'E 49 St', '5 Av', 'Madison Av'];

function lettering(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d');
  const rows = [...shops, ...names.map((name) => [name, '#075539', '#effff6'])];
  const stride = 160;
  rows.forEach(([name, back, ink], i) => {
    const street = i >= shops.length;
    const face = street ? BLADE : FASCIA;
    // Draw in the proportions of the finished sign, squeezed into the row, so letters are not stretched.
    const W = ((stride - 6) * face.w) / face.h;
    ctx.save();
    ctx.translate(0, stride * i);
    ctx.scale(canvas.width / W, 1);
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, W, stride);
    ctx.strokeStyle = ink;
    ctx.lineWidth = street ? 6 : 3;
    ctx.strokeRect(11, 10, W - 22, 140);
    ctx.fillStyle = ink;
    ctx.font = street ? 'bold 116px sans-serif' : i % 3 === 1 ? 'bold 98px Georgia' : '900 106px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = ink;
    ctx.shadowBlur = street ? 0 : 12;
    ctx.fillText(name, W / 2, 86, W - 70);
    ctx.restore();
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  // The lettering lies a centimetre or two off its backing: bias it forward so it never flickers from afar.
  const labelMat = new THREE.MeshBasicMaterial({
    map,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  const pieces = [];
  function place(index, x, y, z, w, h, angle) {
    const g = new THREE.PlaneGeometry(w, h).rotateY(angle).translate(x, y, z);
    const uv = g.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setY(i, 1 - (index * stride + 3 + (1 - uv.getY(i)) * (stride - 6)) / canvas.height);
    pieces.push(g);
  }
  function finish() {
    const mesh = enableReflection(new THREE.Mesh(mergeGeometries(pieces), labelMat));
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return { place, finish };
}

export function dressStreets(scene, { box, geo, pool, collider }) {
  const labels = lettering(scene);
  const iron = 0x212637;
  for (const [i, street] of WORLD.streets.entries())
    for (const [j, cross] of WORLD.streets.entries()) {
      for (const dx of [-1, 1])
        for (const dz of [-1, 1]) {
          const x = street + dx * 11.5,
            z = cross + dz * 11.5;
          box(x, 5.6, z, 0.13, 1.27, 0.13, iron);
          box(x, 5.85, z, 2.7, 0.6, 0.14, 0x075539);
          box(x, 6.49, z, 0.14, 0.6, 2.7, 0x075539);
          for (const s of [-1, 1]) {
            labels.place(shops.length + j, x, 6.15, z + s * 0.08, BLADE.w, BLADE.h, s === 1 ? 0 : Math.PI);
            labels.place(shops.length + 2 + i, x + s * 0.08, 6.79, z, BLADE.w, BLADE.h, (s * Math.PI) / 2);
          }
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
    labels.place(index, x + nx * 0.38, 4.57, z + nz * 0.38, FASCIA.w, FASCIA.h, angle);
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
