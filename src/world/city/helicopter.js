// NYPD patrol helicopter: light twin with a lofted hull, painted glass and livery, skids and a four-blade rotor,
// with a bar for every hero who can hang from it (HELI_SPOTS).
// Metres, nose toward +Z, +X is its left side. Everything that does not move is merged into a few draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GRIP_RADIUS, HELI_SPOTS } from '../config.js';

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
    // two up front and an observer behind, dark against the glow of the instruments
    const crew = (z, y, size) => {
      const mx = TEX_W / (Z1 - Z0) * size, my = TEX_H / (Y1 - Y0) * size, ahead = left ? -1 : 1;
      const blob = (ctx, fill, dz, dy, rz, ry, from = 0, to = Math.PI * 2) => {
        ctx.fillStyle = fill; ctx.beginPath();
        ctx.ellipse(X(z) + ahead * dz * mx, Y(y) - dy * my, rz * mx, ry * my, 0, from, to); ctx.fill();
      };
      for (const [ctx, suit, helmet, visor] of [[c, '#1a2436', '#4b5a72', '#0b111c'], [e, '#0d1a26', '#1b2f3a', '#2c6f70']]) {
        blob(ctx, suit, -0.03, -0.42, 0.25, 0.3, Math.PI, 0);
        blob(ctx, suit, 0.02, -0.12, 0.07, 0.1);
        blob(ctx, helmet, 0, 0.02, 0.145, 0.15);
        blob(ctx, visor, 0.075, 0.0, 0.08, 0.07);
      }
    };
    crew(1.62, 0.5, 1); crew(0.42, 0.5, 0.95);
    shape(e, [[2.9, -0.06], [2.4, 0.0], [2.4, 0.16], [2.9, 0.1]], '#2f8f86'); // instrument panel
    for (const [z, hue] of [[2.82, '#e8b04a'], [2.68, '#7fe0d0'], [2.54, '#e05a4a']]) shape(e, [[z, 0.02], [z - 0.07, 0.03], [z - 0.07, 0.09], [z, 0.08]], hue);
    // rubber seals round the glass, and a glint across it
    c.lineJoin = 'round'; c.lineWidth = 7; c.strokeStyle = '#0a0e17';
    for (const p of panes) {
      c.beginPath(); p.forEach(([z, y], i) => (i ? c.lineTo(X(z), Y(y)) : c.moveTo(X(z), Y(y)))); c.closePath(); c.stroke();
    }
    shape(c, [[2.0, 0.78], [1.86, 0.78], [1.5, 0.06], [1.64, 0.06]], 'rgba(150,185,230,0.13)');
    shape(c, [[0.86, 0.8], [0.62, 0.8], [0.28, 0.09], [0.52, 0.08]], 'rgba(150,185,230,0.13)');
    // skin panels with their rows of rivets
    c.lineWidth = 2; c.strokeStyle = 'rgba(6,14,36,0.5)'; c.fillStyle = 'rgba(200,215,240,0.28)';
    const seam = (z0, y0, z1, y1) => {
      c.beginPath(); c.moveTo(X(z0), Y(y0)); c.lineTo(X(z1), Y(y1)); c.stroke();
      const n = Math.max(2, Math.round(Math.hypot(z1 - z0, y1 - y0) / 0.09));
      for (let i = 0; i <= n; i++) c.fillRect(X(z0 + (z1 - z0) * i / n) + 4, Y(y0 + (y1 - y0) * i / n) + 4, 2, 2);
    };
    for (const z of [-1.35, -2.05, -2.75, -3.05, -4.75, -5.75, -6.5]) seam(z, 0.95, z, -0.8);
    seam(2.9, -0.66, -1.9, -0.66); seam(-1.35, 0.84, -6.9, 0.7);
    for (const [z, y, w, h] of [[-1.55, 0.12, 0.38, 0.3], [-2.3, 0.55, 0.3, 0.2], [2.75, -0.42, 0.24, 0.2]]) { // access hatches
      c.strokeRect(X(z) - w * 95, Y(y) - h * 95, w * 190, h * 190);
    }
    // door seams
    c.strokeStyle = 'rgba(5,10,25,0.75)'; c.lineWidth = 4;
    for (const z of [2.28, 1.12, -0.19]) { c.beginPath(); c.moveTo(X(z), Y(0.86)); c.lineTo(X(z), Y(-0.7)); c.stroke(); }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#12285c'; c.font = `800 ${TEX_H * 0.17}px Arial, sans-serif`;
    c.fillText('NYPD', X(0.45), Y(-0.23));
    c.fillStyle = '#e9eef6'; c.font = `700 ${TEX_H * 0.06}px Arial, sans-serif`;
    c.fillText('N23FH', X(-1.7), Y(-0.36));
    c.fillStyle = '#12285c';
    c.font = `800 ${TEX_H * 0.085}px Arial, sans-serif`;
    c.fillText('POLICE', X(-3.85), Y(0.53));
    // shield on the rear door
    const badge = (k, fill) => shape(c, [[0, 1], [0.55, 0.8], [0.8, 0.95], [0.75, 0.1], [0.45, -0.6], [0, -1], [-0.45, -0.6], [-0.75, 0.1], [-0.8, 0.95], [-0.55, 0.8]]
      .map(([z, y]) => [-0.95 + z * 0.17 * k, -0.02 + y * 0.17 * k]), fill);
    badge(1, '#f2b632'); badge(0.8, '#12285c'); badge(0.35, '#f2b632');
    // soot behind the exhausts
    const soot = c.createLinearGradient(X(-2.1), 0, X(-4.2), 0);
    soot.addColorStop(0, 'rgba(8,8,12,0.55)'); soot.addColorStop(1, 'rgba(8,8,12,0)');
    shape(c, [[-2.1, 1.1], [-4.2, 0.95], [-4.2, 0.72], [-2.1, 0.72]], soot);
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

const box = (w, h, d, x, y, z, turn = 0) => new THREE.BoxGeometry(w, h, d).rotateX(turn).translate(x, y, z);
const tube = (r0, r1, length, seg = 10) => new THREE.CylinderGeometry(r0, r1, length, seg);

// The bars heroes hang from, each held on by something that belongs on a helicopter. All as thick as a hand closes round.
function hangBars(paint, steel) {
  const [nose, left, right, rear, tail] = HELI_SPOTS.map((s) => s.at);
  const bar = (length, at, alongZ) => {
    const g = tube(GRIP_RADIUS, GRIP_RADIUS, length, 12);
    return part((alongZ ? g.rotateX(Math.PI / 2) : g.rotateZ(Math.PI / 2)).translate(...at), paint);
  };
  const parts = [bar(2.4, nose), bar(2.4, rear), bar(0.9, tail)];
  for (const at of [left, right]) { // grab rails outboard of the skids
    const [x, y, z] = at, skid = Math.sign(x) * 1.2;
    parts.push(bar(1.3, at, true));
    for (const end of [-0.62, 0.62]) parts.push(part(rod([[skid, -1.53, z + end], [(skid + x) / 2, y, z + end], [x, y, z + end]], 0.024, 4), steel));
  }
  // clamps where the cross bars meet the skids
  for (const [, y, z] of [nose, rear]) for (const s of [1, -1]) parts.push(part(box(0.16, 0.15, 0.12, s * 1.2, y, z), steel));
  // the tail bar is a trapeze under the boom, braced fore and aft
  const [, y, z] = tail;
  for (const s of [1, -1]) {
    parts.push(
      part(rod([[s * 0.43, y, z], [s * 0.3, y + 0.42, z], [s * 0.12, 0.32, z]], 0.026, 8), steel),
      part(rod([[s * 0.43, y, z], [s * 0.26, -0.12, z - 0.35], [s * 0.1, 0.36, z - 0.75]], 0.018, 8), steel),
      part(new THREE.SphereGeometry(0.045, 8, 6).translate(s * 0.45, y, z), steel),
    );
  }
  return parts;
}

function fittings() {
  const blue = 0x1d3f86, dark = 0x10141d, steel = 0x6b7588, white = 0xe9eef6, gold = 0xf2b632, red = 0xb3262e;
  const parts = [
    part(plate([[-5.9, 0.7], [-6.7, 1.95], [-7.25, 1.95], [-6.95, 0.6]], 0.1), blue), // fin
    part(plate([[-6.52, 1.62], [-6.7, 1.9], [-7.2, 1.9], [-7.14, 1.62]], 0.112), white), // and its bands
    part(plate([[-6.47, 1.54], [-6.52, 1.62], [-7.14, 1.62], [-7.12, 1.54]], 0.114), gold),
    part(plate([[-6.2, 0.5], [-6.75, -0.25], [-7.1, -0.25], [-6.95, 0.55]], 0.08), blue),
    part(rod([[0, 0.2, -6.35], [0, -0.3, -6.75], [0, -0.42, -7.25]], 0.03, 8), steel), // stinger that keeps the tail off the ground
    part(box(2.7, 0.06, 0.55, 0, 0.62, -5.3), blue), // tailplane
    part(box(2.7, 0.03, 0.12, 0, 0.61, -5.62), white), // its trailing edge
    part(tube(0.15, 0.15, 3.0, 8).rotateX(Math.PI / 2 + 0.012).translate(0, 0.86, -4.3), blue), // tail drive shaft under its cover
    part(tube(0.1, 0.16, 0.55).translate(0, 1.72, -0.1), steel), // mast
    part(tube(0.34, 0.42, 0.14, 16).translate(0, 1.56, -0.1), dark),
    part(tube(0.2, 0.2, 0.3, 12).rotateZ(Math.PI / 2).translate(0.16, 1.55, -6.85), steel),
    part(new THREE.SphereGeometry(0.21, 14, 10).translate(0.42, -1.0, 2.35), dark), // camera ball in its yoke
    part(tube(0.1, 0.13, 0.16).translate(0.42, -0.79, 2.35), steel),
    part(tube(0.08, 0.08, 0.06, 12).rotateX(Math.PI / 2 + 0.35).translate(0.42, -1.07, 2.54), 0x3d6f96),
    part(tube(0.045, 0.045, 0.06, 10).rotateX(Math.PI / 2 + 0.35).translate(0.52, -0.96, 2.52), 0x7a2f3a),
    part(box(0.05, 1.0, 0.04, 0, 0.47, 2.68, -0.95), dark), // windscreen post
    part(plate([[2.36, 0.64], [2.14, 1.12], [2.05, 1.12], [1.96, 0.82]], 0.03), dark), // wire cutters, above and below
    part(plate([[2.95, -0.68], [3.0, -1.02], [2.9, -1.02], [2.65, -0.72]], 0.03), dark),
    part(new THREE.SphereGeometry(0.16, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.0, 1.45), white), // satnav dome
    part(plate([[-2.95, 0.88], [-3.12, 1.2], [-3.24, 1.2], [-3.2, 0.86]], 0.025), white), // blade aerials
    part(plate([[-0.75, -0.82], [-0.95, -1.12], [-1.07, -1.12], [-1.0, -0.8]], 0.025), white),
    part(rod([[0.1, 0.98, -3.0], [0.16, 1.12, -4.4], [0.06, 1.3, -6.3]], 0.008, 8), steel), // long wire aerial
    part(box(0.5, 0.1, 0.7, 0, -0.91, 0.15), dark), // radio pack on the belly
  ];
  for (let i = 0; i < 5; i++) parts.push(part(box(0.62, 0.03, 0.06, 0, 1.535, -0.62 - i * 0.12, 0.5), dark)); // vents in the cowl roof
  for (const s of [1, -1]) {
    parts.push(
      part(plate([[-4.95, 0.35], [-5.2, 1.05], [-5.7, 1.05], [-5.75, 0.35]], 0.05, s * 1.35), white),
      part(plate([[-5.08, 0.7], [-5.11, 0.78], [-5.72, 0.78], [-5.725, 0.7]], 0.056, s * 1.35), gold),
      part(new THREE.CylinderGeometry(0.15, 0.17, 0.6, 14, 1, true).rotateX(Math.PI / 2 + 0.25).rotateY(-s * 0.35).translate(s * 0.4, 1.3, -2.1), dark), // exhaust
      part(new THREE.TorusGeometry(0.15, 0.02, 6, 14).translate(0, 0, -0.3).rotateX(0.25).rotateY(-s * 0.35).translate(s * 0.4, 1.3, -2.1), steel),
      part(box(0.06, 0.3, 0.72, s * 0.545, 1.2, 0.2), steel), // intake, with its slats
      part(box(0.07, 0.24, 0.64, s * 0.545, 1.2, 0.2), dark),
      part(rod([[s * 1.2, -1.28, 2.75], [s * 1.2, -1.5, 2.35], [s * 1.2, -1.53, 1.6], [s * 1.2, -1.53, -1.6]], 0.055, 20), steel), // skid
      part(new THREE.SphereGeometry(0.055, 8, 6).translate(s * 1.2, -1.53, -1.6), steel),
      part(box(0.2, 0.03, 0.42, s * 1.13, -1.12, 0.62), dark), // step up to the door, on two legs
      part(rod([[s * 1.2, -1.5, 0.78], [s * 1.13, -1.12, 0.78]], 0.02, 2), steel),
      part(rod([[s * 1.2, -1.5, 0.46], [s * 1.13, -1.12, 0.46]], 0.02, 2), steel),
      part(rod([[s * 0.17, -0.4, 3.32], [s * 0.2, -0.42, 3.62], [s * 0.2, -0.4, 3.9]], 0.014, 6), steel), // pitot tube
      part(rod([[s * 0.08, 0.11, 3.22], [s * 0.2, 0.26, 2.98], [s * 0.3, 0.42, 2.7]], 0.014, 8), dark), // wiper
      part(rod([[s * 1.0, 0.86, 1.02], [s * 1.03, 0.9, 0.4], [s * 0.99, 0.86, -1.1]], 0.02, 10), steel), // rail the rear door slides on
    );
    for (let i = 0; i < 4; i++) parts.push(part(box(0.09, 0.018, 0.64, s * 0.55, 1.11 + i * 0.06, 0.2), steel));
    for (const z of [1.22, 0.02]) { // door handles
      parts.push(part(box(0.05, 0.035, 0.16, s * 1.02, 0.0, z), steel));
    }
  }
  for (const z of [1.35, -0.95]) {
    parts.push(part(rod([[-1.2, -1.52, z], [-0.95, -1.0, z], [0, -0.8, z], [0.95, -1.0, z], [1.2, -1.52, z]], 0.05), steel));
    for (const s of [1, -1]) parts.push(part(box(0.15, 0.16, 0.2, s * 1.2, -1.52, z), dark)); // saddles
  }
  // rescue hoist over the right rear door, its hook wound in
  parts.push(
    part(rod([[-0.5, 1.3, -0.35], [-1.0, 1.36, -0.35], [-1.42, 1.22, -0.35]], 0.05, 10), steel),
    part(tube(0.13, 0.13, 0.34, 14).rotateX(Math.PI / 2).translate(-1.42, 1.14, -0.35), dark),
    part(tube(0.15, 0.15, 0.03, 14).rotateX(Math.PI / 2).translate(-1.42, 1.14, -0.17), gold),
    part(tube(0.012, 0.012, 0.3, 6).translate(-1.42, 0.88, -0.35), steel),
    part(new THREE.TorusGeometry(0.06, 0.016, 6, 12, Math.PI * 1.6).translate(-1.42, 0.68, -0.35), red),
  );
  // loudhailer on the left of the belly
  parts.push(
    part(tube(0.19, 0.08, 0.3, 14).rotateX(Math.PI / 2 + 0.5).translate(0.62, -0.98, 1.72), white),
    part(tube(0.17, 0.17, 0.02, 14).rotateX(Math.PI / 2 + 0.5).translate(0.62, -1.052, 1.855), dark),
  );
  parts.push(...hangBars(gold, steel));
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

  const bladeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const discMat = new THREE.MeshBasicMaterial({ map: discTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const rotor = (radius, blades, chord) => {
    const grey = 0x39414f, steel = 0x6b7588;
    const parts = [part(tube(chord * 0.75, chord, chord * 0.7, 12), steel), part(tube(chord * 0.3, chord * 0.55, chord * 0.4, 12).translate(0, chord * 0.5, 0), grey)];
    parts.push(part(tube(chord * 0.95, chord * 0.95, chord * 0.16, 16).translate(0, -chord * 0.75, 0), steel)); // swashplate
    for (let i = 0; i < blades; i++) {
      const add = (g, hex) => parts.push(part(g.rotateY((i / blades) * Math.PI * 2), hex));
      const span = (from, to, thick, wide, hex) => add(new THREE.BoxGeometry(radius * (to - from), chord * thick, chord * wide)
        .translate(radius * (from + to) / 2, 0, 0).rotateZ(0.025), hex);
      span(0.03, 0.16, 0.3, 0.42, steel); // grip that holds the blade
      span(0.14, 0.88, 0.14, 1, grey);
      span(0.88, 0.94, 0.13, 0.98, 0xf2b632); // painted tips
      span(0.94, 1, 0.12, 0.8, 0xe9eef6);
      add(tube(chord * 0.06, chord * 0.06, chord * 0.8, 6).translate(chord * 0.85, -chord * 0.36, chord * 0.45), steel); // pitch link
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
  // the lamps that burn all the time: port, starboard, tail, two landing lights and a line of dim ones along the boom
  const bulb = (r, rgb, x, y, z) => {
    const g = part(new THREE.SphereGeometry(r, 8, 6).translate(x, y, z), 0xffffff), c = g.attributes.color;
    for (let i = 0; i < c.count; i++) c.setXYZ(i, ...rgb);
    return g;
  };
  const steady = new THREE.Mesh(mergeGeometries([
    bulb(0.09, [2.6, 0.12, 0.16], 1.4, 0.7, -5.2), bulb(0.09, [0.12, 2.2, 0.6], -1.4, 0.7, -5.2), bulb(0.06, [2.2, 2.3, 2.5], 0, 0.58, -7.12),
    ...[1, -1].map((s) => bulb(0.075, [2.6, 2.5, 2.1], s * 0.3, -0.56, 3.22)),
    ...[1, -1].flatMap((s) => [-3.4, -4.2].map((z) => bulb(0.03, [0.5, 1.1, 0.7], s * (z === -3.4 ? 0.34 : 0.29), 0.36, z))),
  ]), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));

  // searchlight on a gimbal under the chin, its lens toward local +Y
  const searchlight = new THREE.Group();
  searchlight.position.set(-0.3, -1.12, 2.2);
  const can = new THREE.Mesh(part(new THREE.CylinderGeometry(0.24, 0.17, 0.42, 14, 1), 0x10141d), trimMat);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16).rotateX(-Math.PI / 2).translate(0, 0.22, 0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 3.8, 4.4), toneMapped: false }));
  searchlight.add(can, lens);

  group.add(hull, trim, main.tilt, tail.tilt, redStrobe, bellyStrobe, steady, searchlight);
  return { group, searchlight, mainRotor: main.spin, tailRotor: tail.spin, redStrobe, bellyStrobe };
}
