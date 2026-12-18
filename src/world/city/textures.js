import * as THREE from 'three';

// Procedural PBR facade textures. Each tile = 2x2 bays on a 512px canvas (bay = 256px).
// Four layers are painted in parallel: color (neutral grey wall, tinted by vertex colors),
// height (-> normal map), roughness and emissive (warm lit interiors).

function rnd(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const g = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;
const SZ = 512;

function newLayers(wall, hgt, rough) {
  const mk = (fill) => {
    const c = document.createElement('canvas');
    c.width = c.height = SZ;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = fill; x.fillRect(0, 0, SZ, SZ);
    return x;
  };
  return { c: mk(g(wall)), h: mk(g(hgt)), r: mk(g(rough)), e: mk('#000') };
}
// paint a rect on selected layers: s = {c,h,r,e}
function R(L, x, y, w, h, s) {
  for (const k in s) { L[k].fillStyle = s[k]; L[k].fillRect(x, y, w, h); }
}
function eachLayer(L, fn) { for (const k in L) fn(L[k]); }

function toNormal(hctx, strength) {
  const src = hctx.getImageData(0, 0, SZ, SZ).data;
  const out = hctx.createImageData(SZ, SZ);
  const H = (x, y) => src[(((y + SZ) % SZ) * SZ + ((x + SZ) % SZ)) * 4];
  for (let y = 0; y < SZ; y++) {
    for (let x = 0; x < SZ; x++) {
      let nx = (H(x - 1, y) - H(x + 1, y)) / 255 * strength;
      let ny = (H(x, y + 1) - H(x, y - 1)) / 255 * strength;
      const inv = 1 / Math.hypot(nx, ny, 1);
      nx *= inv; ny *= inv;
      const i = (y * SZ + x) * 4;
      out.data[i] = (nx * 0.5 + 0.5) * 255;
      out.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      out.data[i + 2] = inv * 255;
      out.data[i + 3] = 255;
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = SZ;
  c.getContext('2d').putImageData(out, 0, 0);
  return c;
}

function tex(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

const ROOMS = ['#1d2a38', '#26323f', '#2c3b4a', '#33424f', '#1a222c', '#3a3328'];
const WARM = ['#ffb35c', '#ffcf86', '#ffa64d', '#ffd9a0'];

// window pane with recess, frame, curtains and an interior-ish gradient.
function pane(L, x, y, w, h, r, lit, opts = {}) {
  const frame = opts.frame ?? 5;
  R(L, x - frame, y - frame, w + 2 * frame, h + 2 * frame, { c: '#fff', h: g(215), r: g(120) }); // frame
  R(L, x, y, w, h, { h: g(30), r: g(28) });                                                       // recessed glass
  const gr = L.c.createLinearGradient(0, y, 0, y + h);
  const room = ROOMS[Math.floor(r() * ROOMS.length)];
  gr.addColorStop(0, room); gr.addColorStop(1, lit ? '#a7773a' : '#0e141b');
  L.c.fillStyle = gr; L.c.fillRect(x, y, w, h);
  // fake room: ceiling strip + back wall block
  L.c.fillStyle = 'rgba(255,255,255,0.10)'; L.c.fillRect(x, y, w, h * 0.12);
  L.c.fillStyle = 'rgba(0,0,0,0.25)'; L.c.fillRect(x + w * 0.12, y + h * 0.2, w * 0.76, h * 0.5);
  if (lit) {
    const warm = WARM[Math.floor(r() * WARM.length)];
    const eg = L.e.createLinearGradient(0, y, 0, y + h);
    eg.addColorStop(0, warm); eg.addColorStop(1, '#6a3d14');
    L.e.fillStyle = eg; L.e.fillRect(x + 2, y + 2, w - 4, h - 4);
    L.c.fillStyle = 'rgba(255,200,120,0.35)'; L.c.fillRect(x, y, w, h);
  } else if (r() < 0.35) {
    const cur = h * (0.2 + r() * 0.45);
    R(L, x, y, w, cur, { c: 'rgba(200,205,210,0.6)', r: g(200) });
  }
  // mullions
  if (opts.cross) {
    R(L, x + w / 2 - 1.5, y, 3, h, { c: '#fff', h: g(200), r: g(120) });
    R(L, x, y + h * 0.4, w, 3, { c: '#fff', h: g(200), r: g(120) });
  }
  if (opts.vm) for (const f of opts.vm) R(L, x + w * f - 1.5, y, 3, h, { c: '#fff', h: g(200), r: g(120) });
  // lintel + sill
  if (opts.lintel) R(L, x - frame - 6, y - frame - 9, w + 2 * frame + 12, 9, { c: '#fff', h: g(235), r: g(190) });
  if (opts.sill) R(L, x - frame - 4, y + h + frame, w + 2 * frame + 8, 6, { c: '#fff', h: g(225), r: g(190) });
}

function bricks(L, r) {
  // staggered brick courses with mortar recess and per-brick variation
  const ch = 6, bw = 16;
  for (let row = 0, y = 0; y < SZ; row++, y += ch) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -off; x < SZ; x += bw) {
      const v = 200 + r() * 40;
      R(L, x + 1, y + 1, bw - 1, ch - 1, { c: g(v), h: g(150 + r() * 25), r: g(215 + r() * 30) });
    }
  }
  for (let y = 0; y < SZ; y += ch) R(L, 0, y, SZ, 1, { c: '#f4f4f4', h: g(95), r: g(255) });
}

function build(seed, { wall = 215, hgt = 150, rough = 230, wallFn, bayFn, nStrength = 3 }) {
  const r = rnd(seed);
  const L = newLayers(wall, hgt, rough);
  for (let i = 0; i < 900; i++) {
    const v = wall + (r() - 0.5) * 24;
    R(L, r() * SZ, r() * SZ, 2 + r() * 8, 2 + r() * 5, { c: `rgba(${v | 0},${v | 0},${v | 0},0.5)` });
  }
  if (wallFn) wallFn(L, r);
  for (let by = 0; by < 2; by++) {
    for (let bx = 0; bx < 2; bx++) {
      eachLayer(L, (x) => { x.save(); x.translate(bx * 256, by * 256); x.scale(2, 2); });
      bayFn(L, r, r() < 0.14, bx, by);
      eachLayer(L, (x) => x.restore());
    }
  }
  return {
    map: tex(L.c.canvas, true),
    normalMap: tex(toNormal(L.h, nStrength), false),
    roughnessMap: tex(L.r.canvas, false),
    emissiveMap: tex(L.e.canvas, true),
  };
}

export function createFacadeTextures() {
  const brownstone = build(1, {
    wall: 218, hgt: 150, rough: 215, nStrength: 2.4,
    wallFn: (L, r) => { for (let y = 0; y < SZ; y += 32) R(L, 0, y, SZ, 2, { c: '#f2f2f2', h: g(110), r: g(235) }); },
    bayFn: (L, r, lit) => pane(L, 36, 24, 56, 76, r, lit, { cross: false, vm: [0.5], lintel: true, sill: true }),
  });
  const brick = build(2, {
    wall: 208, nStrength: 3, wallFn: bricks,
    bayFn: (L, r, lit) => pane(L, 40, 30, 48, 64, r, lit, { cross: true, lintel: true, sill: true }),
  });
  const brickPaired = build(5, {
    wall: 208, nStrength: 3, wallFn: bricks,
    bayFn: (L, r, lit) => {
      pane(L, 22, 30, 34, 66, r, lit, { vm: [0.5], lintel: true, sill: true });
      pane(L, 72, 30, 34, 66, r, r() < 0.14, { vm: [0.5], lintel: true, sill: true });
    },
  });
  const loft = build(3, {
    wall: 205, nStrength: 3, wallFn: bricks,
    bayFn: (L, r, lit) => {
      pane(L, 14, 20, 100, 90, r, lit, { vm: [0.25, 0.5, 0.75], cross: false, lintel: true, sill: true });
      R(L, 14, 50, 100, 3, { c: '#fff', h: g(200), r: g(120) });
    },
  });
  const glass = build(4, {
    wall: 235, hgt: 160, rough: 110, nStrength: 2,
    bayFn: (L, r, lit) => {
      const gr = L.c.createLinearGradient(0, 0, 128, 100);
      const d = r() * 0.25;
      gr.addColorStop(0, `rgb(${185 - d * 80},${208 - d * 70},${228 - d * 60})`);
      gr.addColorStop(1, `rgb(${110 - d * 50},${145 - d * 50},${178 - d * 40})`);
      R(L, 0, 0, 128, 100, { h: g(70), r: g(14) });
      L.c.fillStyle = gr; L.c.fillRect(0, 0, 128, 100);
      if (lit) { R(L, 3, 3, 123, 94, { c: 'rgba(255,220,150,0.5)', e: '#c98a45' }); }
      R(L, 0, 100, 128, 28, { c: '#c8d0d6', h: g(180), r: g(150) });  // spandrel
      R(L, 0, 0, 3, 128, { c: '#f4f8fb', h: g(210), r: g(90) });
      R(L, 63, 0, 2, 100, { c: '#f4f8fb', h: g(205), r: g(90) });
      R(L, 0, 98, 128, 3, { c: '#f4f8fb', h: g(210), r: g(90) });
    },
  });
  const glassStrip = build(6, {
    wall: 225, hgt: 160, rough: 180, nStrength: 2,
    bayFn: (L, r, lit) => {
      R(L, 0, 22, 128, 70, { h: g(60), r: g(16) });
      const gr = L.c.createLinearGradient(0, 22, 128, 92);
      gr.addColorStop(0, '#9fb9cc'); gr.addColorStop(1, '#5d7d98');
      L.c.fillStyle = gr; L.c.fillRect(0, 22, 128, 70);
      if (lit) R(L, 2, 24, 124, 66, { c: 'rgba(255,215,140,0.5)', e: '#b97a3c' });
      R(L, 0, 22, 2, 70, { c: '#fff', h: g(200), r: g(100) });
      R(L, 0, 56, 128, 2, { c: '#fff', h: g(200), r: g(100) });
    },
  });
  return {
    brownstone: { ...brownstone, bayW: 3.0, floorH: 3.6, glass: false },
    brick: { ...brick, bayW: 3.4, floorH: 3.5, glass: false },
    brickPaired: { ...brickPaired, bayW: 3.8, floorH: 3.5, glass: false },
    loft: { ...loft, bayW: 4.6, floorH: 4.4, glass: false },
    glass: { ...glass, bayW: 2.4, floorH: 3.8, glass: true },
    glassStrip: { ...glassStrip, bayW: 3.0, floorH: 3.8, glass: true },
  };
}

// Asphalt: speckle, cracks, darker patches. Returns {map, roughnessMap}; one tile = 24 m.
export function createAsphaltTexture() {
  const r = rnd(9);
  const mk = (fill) => {
    const c = document.createElement('canvas'); c.width = c.height = SZ;
    const x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, SZ, SZ); return x;
  };
  const C = mk('#34363a'), Rg = mk(g(215));
  for (let i = 0; i < 6000; i++) {
    const v = 38 + r() * 40;
    C.fillStyle = `rgba(${v},${v},${v + 3},0.6)`;
    C.fillRect(r() * SZ, r() * SZ, 1 + r() * 2, 1 + r() * 2);
  }
  for (let i = 0; i < 5; i++) { // patches
    const x = r() * SZ, y = r() * SZ, w = 40 + r() * 90, h = 30 + r() * 70;
    C.fillStyle = 'rgba(20,21,23,0.55)'; C.fillRect(x, y, w, h);
    Rg.fillStyle = g(175); Rg.fillRect(x, y, w, h);
  }
  C.strokeStyle = 'rgba(8,8,10,0.8)'; C.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) { // cracks
    let x = r() * SZ, y = r() * SZ;
    C.beginPath(); C.moveTo(x, y);
    for (let k = 0; k < 14; k++) { x += (r() - 0.5) * 36; y += (r() - 0.35) * 30; C.lineTo(x, y); }
    C.stroke();
  }
  return { map: tex(C.canvas, true), roughnessMap: tex(Rg.canvas, false) };
}

// Concrete sidewalk tile (2 m per tile, joint lines).
export function createSidewalkTexture() {
  const r = rnd(21);
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#a6a49e'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 500; i++) { const v = 150 + r() * 30; x.fillStyle = `rgba(${v},${v},${v - 4},0.5)`; x.fillRect(r() * 128, r() * 128, 2, 2); }
  x.fillStyle = '#6f6e6a'; x.fillRect(0, 0, 128, 2); x.fillRect(0, 0, 2, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
