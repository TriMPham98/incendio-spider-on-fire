import * as THREE from 'three';

// Procedural PBR textures for Times Square & Midtown Manhattan.
// Optimized for fast startup and minimal draw calls (billboard atlas lives in billboards.js).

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
const g = (v) => {
  const n = v < 0 ? 0 : v > 255 ? 255 : v | 0;
  return `rgb(${n},${n},${n})`;
};
const SZ = 512;

function newLayers(wall, hgt, rough) {
  const mk = (fill) => {
    const c = document.createElement('canvas');
    c.width = c.height = SZ;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = fill;
    x.fillRect(0, 0, SZ, SZ);
    return x;
  };
  return { c: mk(g(wall)), h: mk(g(hgt)), r: mk(g(rough)), e: mk('#000') };
}

function R(L, x, y, w, h, s) {
  for (const k in s) {
    L[k].fillStyle = s[k];
    L[k].fillRect(x, y, w, h);
  }
}

function eachLayer(L, fn) {
  for (const k in L) fn(L[k]);
}

// Fast Sobel-free finite-difference normal map directly over Uint8ClampedArray.
function toNormal(hctx, strength) {
  const src = hctx.getImageData(0, 0, SZ, SZ).data;
  const out = hctx.createImageData(SZ, SZ);
  const dst = out.data;
  const mask = SZ - 1;
  const k = strength / 255;
  for (let y = 0; y < SZ; y++) {
    const yRow = y * SZ;
    const yUp = ((y - 1) & mask) * SZ;
    const yDn = ((y + 1) & mask) * SZ;
    for (let x = 0; x < SZ; x++) {
      const xL = (x - 1) & mask;
      const xR = (x + 1) & mask;
      const hL = src[(yRow + xL) << 2];
      const hR = src[(yRow + xR) << 2];
      const hU = src[(yUp + x) << 2];
      const hD = src[(yDn + x) << 2];
      let nx = (hL - hR) * k;
      let ny = (hD - hU) * k;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      nx *= inv;
      ny *= inv;
      const o = (yRow + x) << 2;
      dst[o] = (nx * 0.5 + 0.5) * 255;
      dst[o + 1] = (ny * 0.5 + 0.5) * 255;
      dst[o + 2] = inv * 255;
      dst[o + 3] = 255;
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = SZ;
  c.getContext('2d').putImageData(out, 0, 0);
  return c;
}

function tex(canvas, srgb, aniso = 4) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  return t;
}

const ROOMS = ['#16212e', '#1e2b38', '#24313f', '#121922', '#2b2520', '#1c2432'];
const WARM = ['#ffbe6b', '#ffd599', '#ffab52', '#ffe3b3'];
const COOL_OFFICE = ['#dbeeff', '#c8e4ff', '#eef6ff', '#ffe2b8'];

function pane(L, x, y, w, h, r, lit, opts = {}) {
  const frame = opts.frame ?? 5;
  const frameCol = opts.frameCol ?? '#d9d5ce';
  R(L, x - frame, y - frame, w + 2 * frame, h + 2 * frame, { c: frameCol, h: g(215), r: g(125) });
  R(L, x, y, w, h, { h: g(26), r: g(22) });
  const gr = L.c.createLinearGradient(0, y, 0, y + h);
  const room = ROOMS[Math.floor(r() * ROOMS.length)];
  gr.addColorStop(0, room);
  gr.addColorStop(1, lit ? '#9c6e38' : '#0a0f16');
  L.c.fillStyle = gr;
  L.c.fillRect(x, y, w, h);
  // Subtle interior ceiling & back wall depth
  L.c.fillStyle = 'rgba(255,255,255,0.08)';
  L.c.fillRect(x, y, w, h * 0.14);
  L.c.fillStyle = 'rgba(0,0,0,0.28)';
  L.c.fillRect(x + w * 0.1, y + h * 0.22, w * 0.8, h * 0.5);
  if (lit) {
    const pal = opts.office ? COOL_OFFICE : WARM;
    const glow = pal[Math.floor(r() * pal.length)];
    const eg = L.e.createLinearGradient(0, y, 0, y + h);
    eg.addColorStop(0, glow);
    eg.addColorStop(1, opts.office ? '#546b82' : '#6c3e16');
    L.e.fillStyle = eg;
    L.e.fillRect(x + 2, y + 2, w - 4, h - 4);
    // Blinds across top of some lit windows
    if (r() < 0.45) {
      const bh = h * (0.15 + r() * 0.35);
      L.e.fillStyle = 'rgba(0,0,0,0.45)';
      L.e.fillRect(x + 2, y + 2, w - 4, bh);
    }
    L.c.fillStyle = opts.office ? 'rgba(215,235,255,0.35)' : 'rgba(255,205,130,0.38)';
    L.c.fillRect(x, y, w, h);
  } else if (r() < 0.35) {
    const cur = h * (0.2 + r() * 0.45);
    R(L, x, y, w, cur, { c: 'rgba(185,192,200,0.52)', r: g(195) });
  }
  if (opts.cross) {
    R(L, x + w / 2 - 1.5, y, 3, h, { c: frameCol, h: g(200), r: g(120) });
    R(L, x, y + h * 0.42, w, 3, { c: frameCol, h: g(200), r: g(120) });
  }
  if (opts.vm) {
    for (const f of opts.vm) R(L, x + w * f - 1.5, y, 3, h, { c: frameCol, h: g(200), r: g(120) });
  }
  if (opts.lintel) R(L, x - frame - 6, y - frame - 9, w + 2 * frame + 12, 9, { c: '#e8e3da', h: g(238), r: g(185) });
  if (opts.sill) R(L, x - frame - 4, y + h + frame, w + 2 * frame + 8, 6, { c: '#ded9cf', h: g(228), r: g(185) });
}

function bricks(L, r) {
  const ch = 6, bw = 16;
  for (let row = 0, y = 0; y < SZ; row++, y += ch) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -off; x < SZ; x += bw) {
      const v = 192 + r() * 44;
      R(L, x + 1, y + 1, bw - 1, ch - 1, { c: g(v), h: g(150 + r() * 28), r: g(210 + r() * 35) });
    }
  }
  for (let y = 0; y < SZ; y += ch) R(L, 0, y, SZ, 1, { c: '#dcd8d0', h: g(92), r: g(250) });
}

function build(seed, { wall = 215, hgt = 150, rough = 225, wallFn, bayFn, nStrength = 2.8, litChance = 0.28 }) {
  const r = rnd(seed);
  const L = newLayers(wall, hgt, rough);
  for (let i = 0; i < 800; i++) {
    const v = wall + (r() - 0.5) * 26;
    R(L, r() * SZ, r() * SZ, 2 + r() * 9, 2 + r() * 5, { c: `rgba(${v | 0},${v | 0},${v | 0},0.45)` });
  }
  if (wallFn) wallFn(L, r);
  for (let by = 0; by < 2; by++) {
    for (let bx = 0; bx < 2; bx++) {
      eachLayer(L, (x) => { x.save(); x.translate(bx * 256, by * 256); x.scale(2, 2); });
      bayFn(L, r, r() < litChance, bx, by);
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
  // 1. Modern blue-steel Midtown curtain wall (high gloss, illuminated office ceiling bands)
  const glassModern = build(101, {
    wall: 220, hgt: 165, rough: 105, nStrength: 2.2, litChance: 0.36,
    bayFn: (L, r, lit) => {
      const gr = L.c.createLinearGradient(0, 0, 128, 98);
      const d = r() * 0.22;
      gr.addColorStop(0, `rgb(${155 - d * 65},${184 - d * 55},${212 - d * 50})`);
      gr.addColorStop(1, `rgb(${78 - d * 35},${112 - d * 40},${148 - d * 35})`);
      R(L, 0, 0, 128, 98, { h: g(55), r: g(14) });
      L.c.fillStyle = gr;
      L.c.fillRect(0, 0, 128, 98);
      // Horizontal floor slab reflection + interior office ceiling strips
      if (lit) {
        const col = COOL_OFFICE[Math.floor(r() * COOL_OFFICE.length)];
        R(L, 4, 5, 120, 88, { c: 'rgba(230,242,255,0.42)', e: col });
        // Recessed ceiling light bars
        L.e.fillStyle = '#ffffff';
        L.e.fillRect(10, 10, 44, 6);
        L.e.fillRect(72, 10, 44, 6);
        // Subtle lower silhouette of desks/chairs
        L.e.fillStyle = 'rgba(0,0,0,0.48)';
        L.e.fillRect(4, 64, 120, 29);
      } else {
        L.c.fillStyle = 'rgba(10,18,28,0.32)';
        L.c.fillRect(4, 56, 120, 38);
      }
      // Dark architectural spandrel + brushed aluminum mullions
      R(L, 0, 98, 128, 30, { c: '#7c8b99', h: g(190), r: g(130) });
      R(L, 0, 103, 128, 18, { c: '#4c5966', h: g(145), r: g(75) });
      R(L, 0, 0, 4, 128, { c: '#d8e0e8', h: g(220), r: g(85) });
      R(L, 62, 0, 3, 98, { c: '#cbd4dc', h: g(212), r: g(85) });
      R(L, 0, 96, 128, 4, { c: '#d8e0e8', h: g(220), r: g(85) });
    },
  });

  // 2. Dark bronze/charcoal contemporary Times Square tower glass
  const glassDark = build(102, {
    wall: 180, hgt: 165, rough: 95, nStrength: 2.3, litChance: 0.42,
    bayFn: (L, r, lit) => {
      const gr = L.c.createLinearGradient(0, 0, 128, 104);
      gr.addColorStop(0, '#5a6a7b');
      gr.addColorStop(1, '#26303d');
      R(L, 0, 0, 128, 104, { h: g(50), r: g(12) });
      L.c.fillStyle = gr;
      L.c.fillRect(0, 0, 128, 104);
      if (lit) {
        const col = r() < 0.55 ? WARM[Math.floor(r() * WARM.length)] : COOL_OFFICE[Math.floor(r() * COOL_OFFICE.length)];
        R(L, 4, 6, 120, 90, { c: 'rgba(255,228,185,0.38)', e: col });
        L.e.fillStyle = 'rgba(0,0,0,0.45)';
        L.e.fillRect(4, 66, 120, 30);
      }
      R(L, 0, 104, 128, 24, { c: '#363c44', h: g(195), r: g(110) });
      R(L, 0, 0, 4, 128, { c: '#6e7680', h: g(225), r: g(95) });
      R(L, 42, 0, 2, 104, { c: '#5c646e', h: g(205), r: g(95) });
      R(L, 84, 0, 2, 104, { c: '#5c646e', h: g(205), r: g(95) });
      R(L, 0, 102, 128, 3, { c: '#7a828c', h: g(220), r: g(95) });
    },
  });

  // 3. Classic Midtown Art Deco limestone/granite (vertical fluted piers, deep windows)
  const artDeco = build(103, {
    wall: 224, hgt: 185, rough: 200, nStrength: 3.2, litChance: 0.34,
    wallFn: (L) => {
      for (let y = 0; y < SZ; y += 32) {
        R(L, 0, y, SZ, 2, { c: '#c8c3b8', h: g(120), r: g(230) });
      }
      // Subtle vertical stone fluting along pier edges
      for (let x = 0; x < SZ; x += 256) {
        R(L, x, 0, 22, SZ, { c: '#e8e3d8', h: g(220), r: g(190) });
        R(L, x + 234, 0, 22, SZ, { c: '#e8e3d8', h: g(220), r: g(190) });
      }
    },
    bayFn: (L, r, lit) => {
      // Carved stone spandrel below window
      R(L, 20, 96, 88, 26, { c: '#9e978b', h: g(125), r: g(215) });
      R(L, 28, 102, 72, 14, { c: '#b8b0a3', h: g(158), r: g(205) });
      pane(L, 24, 16, 80, 74, r, lit, { vm: [0.33, 0.67], frame: 4, frameCol: '#4a433b', office: r() < 0.5 });
    },
  });

  // 4. Historic Broadway brick & terracotta loft/theater building
  const theaterBrick = build(104, {
    wall: 208, hgt: 155, rough: 225, nStrength: 3.1, litChance: 0.3,
    wallFn: bricks,
    bayFn: (L, r, lit) => {
      pane(L, 20, 24, 38, 70, r, lit, { cross: true, lintel: true, sill: true, frameCol: '#383430' });
      pane(L, 70, 24, 38, 70, r, r() < 0.3, { cross: true, lintel: true, sill: true, frameCol: '#383430' });
    },
  });

  // 5. Ground-floor Times Square retail & theater lobby storefronts
  const storefront = build(105, {
    wall: 85, hgt: 165, rough: 140, nStrength: 2.5, litChance: 0.88,
    bayFn: (L, r, lit) => {
      // Dark granite/steel street piers
      R(L, 0, 0, 14, 128, { c: '#2e3136', h: g(225), r: g(120) });
      R(L, 114, 0, 14, 128, { c: '#2e3136', h: g(225), r: g(120) });
      // Upper illuminated signage frieze
      const signColors = ['#ff3b30', '#00c7ff', '#ffcc00', '#ff2d87', '#30d158', '#ff8c00'];
      const sc = signColors[Math.floor(r() * signColors.length)];
      R(L, 14, 4, 100, 22, { c: '#16181d', h: g(195), r: g(90) });
      R(L, 20, 9, 88, 12, { c: sc, e: sc, h: g(210), r: g(60) });
      // Tall illuminated flagship retail glass display
      R(L, 16, 30, 96, 86, { h: g(40), r: g(16) });
      const gr = L.c.createLinearGradient(0, 30, 0, 116);
      gr.addColorStop(0, lit ? '#ffecd0' : '#263240');
      gr.addColorStop(1, lit ? '#8c694a' : '#10141a');
      L.c.fillStyle = gr;
      L.c.fillRect(16, 30, 96, 86);
      if (lit) {
        const eg = L.e.createLinearGradient(0, 30, 0, 116);
        eg.addColorStop(0, '#ffe8c2');
        eg.addColorStop(0.65, '#c98f52');
        eg.addColorStop(1, '#4a3220');
        L.e.fillStyle = eg;
        L.e.fillRect(18, 32, 92, 82);
        // Display shelf/mannequin silhouettes inside shop window
        L.e.fillStyle = 'rgba(20,16,18,0.42)';
        L.e.fillRect(28, 76, 16, 36);
        L.e.fillRect(60, 72, 22, 40);
        L.e.fillRect(90, 80, 12, 32);
      }
      // Door mullions + kickplate
      R(L, 62, 30, 3, 86, { c: '#23262b', h: g(200), r: g(80) });
      R(L, 14, 116, 100, 12, { c: '#3b3e44', h: g(210), r: g(165) });
    },
  });

  return {
    glassModern: { ...glassModern, bayW: 3.0, floorH: 3.8, glass: true, emissiveBoost: 0.85 },
    glassDark: { ...glassDark, bayW: 3.2, floorH: 3.9, glass: true, emissiveBoost: 0.92 },
    artDeco: { ...artDeco, bayW: 3.4, floorH: 3.7, glass: false, emissiveBoost: 0.8 },
    theaterBrick: { ...theaterBrick, bayW: 3.6, floorH: 3.5, glass: false, emissiveBoost: 0.72 },
    storefront: { ...storefront, bayW: 4.2, floorH: 5.2, glass: true, emissiveBoost: 0.65 },
  };
}

// Scrolling Times Square news zipper: amber LED headlines, the way the real zipper reads at night.
// One Incendio easter-egg headline is mixed in with the ordinary late-night news.
export function createTickerTexture() {
  const H = 64;
  const items = [
    'NYC FORECAST: CLEAR AND COLD, LOW 29° • WARMER FRIDAY, HIGH 44°',
    'STOCKS CLOSE HIGHER AS TECH RALLIES; NASDAQ UP 1.2%',
    "NEW YEAR'S EVE: TIMES SQUARE VIEWING AREAS OPEN 3 PM DEC 31",
    'MTA: OVERNIGHT 7 TRAIN SERVICE CHANGES THIS WEEKEND',
    'WITNESSES REPORT FIERY FIGURE SWINGING BETWEEN MIDTOWN TOWERS — NYPD INVESTIGATING',
    'BROADWAY GROSSES TOP $40 MILLION FOR HOLIDAY WEEK',
  ];
  const font = '800 30px ui-monospace, SFMono-Regular, Menlo, monospace';
  const gap = 28, sep = 58;
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = font;
  const loopW = items.reduce((w, it) => w + measure.measureText(it).width + gap + sep, 16);
  const W = Math.min(8192, Math.ceil(loopW));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#070606';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.scale(W / loopW, 1); // only shrinks if the loop exceeds the 8192px cap
  ctx.font = font;
  ctx.textBaseline = 'middle';
  let x = 16;
  for (const it of items) {
    ctx.fillStyle = '#ffb21e';
    ctx.fillText(it, x, H * 0.53);
    x += measure.measureText(it).width + gap;
    ctx.fillStyle = '#ff3b30';
    ctx.fillText('◆', x, H * 0.53);
    x += sep;
  }
  ctx.restore();

  // LED dot matrix
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
  for (let i = 0; i < W; i += 4) ctx.fillRect(i, 0, 1, H);

  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  // World length of one full headline loop, keeping LED characters ~0.7m tall on a 1.85m band.
  t.userData.repeatMeters = W / 44;
  return t;
}

// Wet-sheen Midtown NYC asphalt: dark aggregate, tar cracks, glossy damp patches for neon reflections.
export function createAsphaltTexture() {
  const r = rnd(91);
  const mk = (fill) => {
    const c = document.createElement('canvas');
    c.width = c.height = SZ;
    const x = c.getContext('2d');
    x.fillStyle = fill;
    x.fillRect(0, 0, SZ, SZ);
    return x;
  };
  const C = mk('#25272c');
  const Rg = mk(g(195));
  for (let i = 0; i < 6500; i++) {
    const v = 26 + r() * 34;
    C.fillStyle = `rgba(${v | 0},${v | 0},${(v + 4) | 0},0.55)`;
    C.fillRect(r() * SZ, r() * SZ, 1 + r() * 2, 1 + r() * 2);
  }
  // Subtle damp/glossy sheen patches so twilight sky & billboards shimmer on the road
  for (let i = 0; i < 14; i++) {
    const px = r() * SZ, py = r() * SZ, rad = 28 + r() * 68;
    const grC = C.createRadialGradient(px, py, 4, px, py, rad);
    grC.addColorStop(0, 'rgba(12,14,18,0.48)');
    grC.addColorStop(1, 'rgba(12,14,18,0)');
    C.fillStyle = grC;
    C.beginPath(); C.arc(px, py, rad, 0, Math.PI * 2); C.fill();

    const grR = Rg.createRadialGradient(px, py, 4, px, py, rad);
    grR.addColorStop(0, 'rgba(42,42,42,0.92)');
    grR.addColorStop(1, 'rgba(195,195,195,0)');
    Rg.fillStyle = grR;
    Rg.beginPath(); Rg.arc(px, py, rad, 0, Math.PI * 2); Rg.fill();
  }
  // Tar-sealed NYC asphalt cracks
  C.strokeStyle = 'rgba(7,8,10,0.85)';
  C.lineWidth = 1.4;
  for (let i = 0; i < 10; i++) {
    let x = r() * SZ, y = r() * SZ;
    C.beginPath();
    C.moveTo(x, y);
    for (let k = 0; k < 12; k++) {
      x += (r() - 0.5) * 34;
      y += (r() - 0.35) * 30;
      C.lineTo(x, y);
    }
    C.stroke();
  }
  return { map: tex(C.canvas, true, 8), roughnessMap: tex(Rg.canvas, false, 8) };
}

// Concrete NYC sidewalk flags (2m per tile).
export function createSidewalkTexture() {
  const r = rnd(21);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#8b8a87';
  x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 550; i++) {
    const v = 122 + r() * 34;
    x.fillStyle = `rgba(${v | 0},${v | 0},${(v - 3) | 0},0.48)`;
    x.fillRect(r() * 128, r() * 128, 2, 2);
  }
  x.fillStyle = '#575654';
  x.fillRect(0, 0, 128, 2);
  x.fillRect(0, 0, 2, 128);
  return tex(c, true, 8);
}

// Times Square Snøhetta pedestrian plaza dark charcoal & warm granite pavers.
export function createPlazaTexture() {
  const r = rnd(33);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#4e4b49';
  x.fillRect(0, 0, 256, 256);
  // Two-tone elongated granite bands
  for (let row = 0; row < 8; row++) {
    const tone = row % 2 === 0 ? '#5c5652' : '#464446';
    x.fillStyle = tone;
    x.fillRect(0, row * 32, 256, 30);
    for (let col = 0; col < 4; col++) {
      const off = (row % 2) * 32;
      const sx = (col * 64 + off) % 256;
      const shade = 72 + Math.floor(r() * 24);
      x.fillStyle = `rgba(${shade},${shade - 3},${shade - 5},0.35)`;
      x.fillRect(sx + 1, row * 32 + 1, 62, 28);
      // Iconic tiny steel reflector discs embedded in Times Square plaza pavers
      if (r() < 0.35) {
        x.fillStyle = 'rgba(205,212,220,0.45)';
        x.beginPath();
        x.arc(sx + 32, row * 32 + 15, 2.2, 0, Math.PI * 2);
        x.fill();
      }
    }
    x.fillStyle = '#333132';
    x.fillRect(0, row * 32 + 30, 256, 2);
  }
  return tex(c, true, 8);
}
