// NYPD patrol helicopter: light twin with a lofted hull, painted glass and livery, skids and a four-blade rotor.
// Metres, nose toward +Z, +X is its left side. Six small draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GRIP_RADIUS } from '../config.js';

// nose to tail: [z, half width, top, bottom]
const HULL = [
  [3.55, 0.04, -0.24, -0.34], [3.35, 0.4, 0.0, -0.56], [2.85, 0.72, 0.36, -0.75], [2.1, 0.93, 0.82, -0.85],
  [1.2, 1.02, 1.04, -0.88], [0, 1.02, 1.08, -0.88], [-1.2, 0.94, 1.04, -0.8], [-2.0, 0.68, 0.98, -0.45],
  [-2.8, 0.38, 0.9, 0.05], [-4.5, 0.27, 0.82, 0.24], [-6.6, 0.18, 0.76, 0.4], [-7.1, 0.03, 0.62, 0.52],
];
const COWL = [
  [1.35, 0.06, 1.0, 0.9], [1.0, 0.4, 1.28, 0.8], [0.3, 0.55, 1.52, 0.8], [-0.9, 0.55, 1.54, 0.8],
  [-1.9, 0.42, 1.36, 0.8], [-2.6, 0.1, 1.0, 0.85],
];
const Z0 = -7.2, Z1 = 3.6, Y0 = -0.95, Y1 = 1.15; // the side view the livery is painted on
const TEX_W = 2048, TEX_H = 400; // one flank; the two are stacked so the lettering reads forward on both

// Squarish ovals swept along Z through smoothed sections, with the flank view as UVs.
function loft(sections, rings = 44, around = 28) {
  const curve = (k) => new THREE.SplineCurve(sections.map((s, i) => new THREE.Vector2(i, s[k])));
  const [cz, cw, ct, cb] = [0, 1, 2, 3].map(curve);
  const P = [], UV = [], I = [];
  const round = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.78);
  // each flank has its own vertices: the texture splits along the top and bottom
  for (const side of [1, -1]) {
    const from = P.length / 3, half = around / 2;
    for (let r = 0; r <= rings; r++) {
      const u = r / rings, z = cz.getPoint(u).y, w = Math.max(0.02, cw.getPoint(u).y);
      const top = ct.getPoint(u).y, bottom = cb.getPoint(u).y;
      for (let j = 0; j <= half; j++) {
        const a = (j / half) * Math.PI;
        const y = (top + bottom) / 2 + round(Math.cos(a)) * (top - bottom) / 2;
        P.push(side * round(Math.sin(a)) * w, y, z);
        const along = (z - Z0) / (Z1 - Z0), up = THREE.MathUtils.clamp((y - Y0) / (Y1 - Y0), 0.01, 0.99);
        UV.push(side > 0 ? 1 - along : along, (up + (side > 0 ? 1 : 0)) / 2);
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let j = 0; j < half; j++) {
        const a = from + r * (half + 1) + j, b = a + half + 1;
        if (side > 0) I.push(a, a + 1, b, b, a + 1, b + 1);
        else I.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  // close the lighting seam along the spine and the keel
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) {
    if (Math.abs(g.attributes.position.getX(i)) > 1e-4) continue;
    const l = Math.hypot(n.getY(i), n.getZ(i)) || 1;
    n.setXYZ(i, 0, n.getY(i) / l, n.getZ(i) / l);
  }
  return g;
}

function paintLivery() {
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = TEX_W; c.height = TEX_H * 2;
    return c;
  };
  const color = layer(), finish = layer(), glow = layer();
  const [c, f, e] = [color, finish, glow].map((l) => l.getContext('2d'));
  f.fillStyle = '#005c00'; f.fillRect(0, 0, TEX_W, TEX_H * 2); // green: roughness
  e.fillStyle = '#000'; e.fillRect(0, 0, TEX_W, TEX_H * 2);
  for (const left of [true, false]) {
    const oy = left ? 0 : TEX_H;
    const X = (z) => { const t = (z - Z0) / (Z1 - Z0); return (left ? 1 - t : t) * TEX_W; };
    const Y = (y) => oy + (1 - (y - Y0) / (Y1 - Y0)) * TEX_H;
    const shape = (ctx, pts, fill) => {
      ctx.beginPath();
      pts.forEach(([z, y], i) => (i ? ctx.lineTo(X(z), Y(y)) : ctx.moveTo(X(z), Y(y))));
      ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    };
    c.fillStyle = '#1d3f86'; c.fillRect(0, oy, TEX_W, TEX_H);
    // white flash sweeping up from the chin to the tail
    shape(c, [[3.6, -0.5], [1.6, -0.5], [-1.3, -0.3], [-3.2, 0.36], [-7.2, 0.5], [-7.2, 0.72], [-3.2, 0.66], [-1.5, 0.14], [1.6, -0.06], [3.6, -0.2]], '#e9eef6');
    shape(c, [[3.6, -0.56], [1.6, -0.56], [-1.3, -0.36], [-3.2, 0.3], [-7.2, 0.45], [-7.2, 0.48], [-3.2, 0.34], [-1.3, -0.32], [1.6, -0.52], [3.6, -0.52]], '#f2b632');
    // windscreen, two doors and the cabin window
    const panes = [
      [[3.5, -0.12], [2.35, 0.02], [2.2, 0.98], [2.5, 1.1], [3.6, 0.4]],
      [[2.2, 0.04], [1.2, 0.06], [1.2, 0.8], [2.02, 0.78]],
      [[1.04, 0.07], [-0.1, 0.1], [-0.1, 0.8], [1.04, 0.8]],
      [[-0.28, 0.12], [-1.1, 0.2], [-1.0, 0.72], [-0.28, 0.79]],
    ];
    for (const p of panes) {
      shape(c, p, '#070c16');
      shape(f, p, '#001400');
      shape(e, p, '#0b1a24');
    }
    shape(e, [[2.9, -0.06], [2.4, 0.0], [2.4, 0.16], [2.9, 0.1]], '#2f8f86'); // instrument panel
    // door seams
    c.strokeStyle = 'rgba(5,10,25,0.75)'; c.lineWidth = 4;
    for (const z of [2.28, 1.12, -0.19]) { c.beginPath(); c.moveTo(X(z), Y(0.86)); c.lineTo(X(z), Y(-0.7)); c.stroke(); }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#12285c'; c.font = `800 ${TEX_H * 0.17}px Arial, sans-serif`;
    c.fillText('NYPD', X(0.45), Y(-0.23));
    c.font = `800 ${TEX_H * 0.085}px Arial, sans-serif`;
    c.fillText('POLICE', X(-3.85), Y(0.53));
  }
  return [color, finish, glow].map((canvas, i) => {
    const t = new THREE.CanvasTexture(canvas);
    if (i !== 1) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
}

function part(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

const rod = (points, r, seg = 16) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), seg, r, 6);

// an upright aerofoil plate in the YZ plane
function plate(points, thick, x = 0) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y))), { depth: thick, bevelEnabled: false });
  return g.translate(0, 0, -thick / 2).rotateY(Math.PI / 2).translate(x, 0, 0);
}

function fittings() {
  const blue = 0x1d3f86, dark = 0x10141d, steel = 0x6b7588, white = 0xe9eef6;
  const parts = [
    part(plate([[-5.9, 0.7], [-6.7, 1.95], [-7.25, 1.95], [-6.95, 0.6]], 0.1), blue), // fin
    part(plate([[-6.2, 0.5], [-6.75, -0.25], [-7.1, -0.25], [-6.95, 0.55]], 0.08), blue),
    part(new THREE.BoxGeometry(2.7, 0.06, 0.55).translate(0, 0.62, -5.3), blue), // tailplane
    part(new THREE.CylinderGeometry(0.1, 0.16, 0.55, 10).translate(0, 1.72, -0.1), steel), // mast
    part(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 12).rotateZ(Math.PI / 2).translate(0.16, 1.55, -6.85), steel),
    part(new THREE.SphereGeometry(0.2, 12, 8).translate(0.42, -0.95, 2.35), dark), // camera ball
  ];
  for (const s of [1, -1]) {
    parts.push(
      part(plate([[-4.95, 0.35], [-5.2, 1.05], [-5.7, 1.05], [-5.75, 0.35]], 0.05, s * 1.35), white),
      part(new THREE.CylinderGeometry(0.15, 0.17, 0.6, 10, 1, true).rotateX(Math.PI / 2 - 0.25).rotateY(-s * 0.35).translate(s * 0.4, 1.3, -2.1), dark), // exhaust
      part(new THREE.BoxGeometry(0.06, 0.24, 0.6).translate(s * 0.54, 1.2, 0.2), dark), // intake
      part(rod([[s * 1.2, -1.28, 2.75], [s * 1.2, -1.5, 2.35], [s * 1.2, -1.53, 1.6], [s * 1.2, -1.53, -1.6]], 0.055, 20), steel), // skid
    );
  }
  for (const z of [1.35, -0.95]) {
    parts.push(part(rod([[-1.2, -1.52, z], [-0.95, -1.0, z], [0, -0.8, z], [0.95, -1.0, z], [1.2, -1.52, z]], 0.05), steel));
  }
  parts.push(part(new THREE.CylinderGeometry(GRIP_RADIUS, GRIP_RADIUS, 2.4, 12).rotateZ(Math.PI / 2).translate(...GRIP), steel));
  return mergeGeometries(parts);
}

function discTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(160,185,225,0.1)');
  g.addColorStop(0.8, 'rgba(160,185,225,0.14)');
  g.addColorStop(0.95, 'rgba(190,210,240,0.3)'); // the tips catch the city light
  g.addColorStop(1, 'rgba(190,210,240,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Middle of the bar between the skids that a hero can hang from. */
export const GRIP = new THREE.Vector3(0, -1.53, 1.0);

/** Hub of the main rotor, and the length of its blades. */
export const ROTOR = new THREE.Vector3(0, 2.02, -0.1), ROTOR_RADIUS = 5.4;

export function createHelicopter() {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';

  const [map, roughnessMap, emissiveMap] = paintLivery();
  const hull = new THREE.Mesh(loft(HULL), new THREE.MeshStandardMaterial({
    map, roughnessMap, roughness: 1, metalness: 0.15, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.9,
  }));
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide });
  const trim = new THREE.Mesh(mergeGeometries([part(loft(COWL, 20, 20), 0x1d3f86), fittings()]), trimMat);

  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x39414f, roughness: 0.6 });
  const discMat = new THREE.MeshBasicMaterial({ map: discTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const rotor = (radius, blades, chord) => {
    const parts = [new THREE.CylinderGeometry(chord * 0.75, chord, chord * 0.7, 10)];
    for (let i = 0; i < blades; i++) {
      parts.push(new THREE.BoxGeometry(radius * 0.94, chord * 0.14, chord).translate(radius * 0.53, 0, 0)
        .rotateZ(0.025).rotateY((i / blades) * Math.PI * 2));
    }
    const spin = new THREE.Group(), tilt = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 40).rotateX(-Math.PI / 2), discMat);
    disc.renderOrder = 2;
    spin.add(new THREE.Mesh(mergeGeometries(parts), bladeMat));
    tilt.add(spin, disc);
    return { spin, tilt };
  };
  const main = rotor(ROTOR_RADIUS, 4, 0.32);
  main.tilt.position.copy(ROTOR);
  const tail = rotor(0.95, 4, 0.14);
  tail.tilt.position.set(0.36, 1.55, -6.85);
  tail.tilt.rotation.z = Math.PI / 2;

  const lamp = (r, color, x, y, z) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(...color), toneMapped: false }));
    m.position.set(x, y, z);
    return m;
  };
  const redStrobe = lamp(0.18, [3.5, 0.22, 0.3], 0, 2.05, -7.0);
  const bellyStrobe = lamp(0.18, [3.2, 3.4, 3.8], 0, -0.95, -0.4);
  const port = lamp(0.09, [2.6, 0.12, 0.16], 1.4, 0.7, -5.2);
  const starboard = lamp(0.09, [0.12, 2.2, 0.6], -1.4, 0.7, -5.2);

  // searchlight on a gimbal under the chin, its lens toward local +Y
  const searchlight = new THREE.Group();
  searchlight.position.set(-0.3, -1.12, 2.2);
  const can = new THREE.Mesh(part(new THREE.CylinderGeometry(0.24, 0.17, 0.42, 14, 1), 0x10141d), trimMat);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16).rotateX(-Math.PI / 2).translate(0, 0.22, 0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 3.8, 4.4), toneMapped: false }));
  searchlight.add(can, lens);

  group.add(hull, trim, main.tilt, tail.tilt, redStrobe, bellyStrobe, port, starboard, searchlight);
  return { group, searchlight, mainRotor: main.spin, tailRotor: tail.spin, redStrobe, bellyStrobe };
}
