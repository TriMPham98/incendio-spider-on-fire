import * as THREE from 'three';

// Procedural PBR textures for Times Square & Midtown Manhattan.
// Optimized for fast startup and minimal draw calls (shared billboard atlas + ticker).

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

// 4x4 high-contrast Times Square LED Billboard Atlas (16 ads -> 1 single draw call!).
export function createBillboardAtlas() {
  const W = 1024, H = 1024;
  const COLS = 4, ROWS = 4;
  const cw = W / COLS, ch = H / ROWS;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const ads = [
    { bg: ['#d91438', '#420312'], accent: '#ffba26', title: 'INCENDIO', sub: 'BROADWAY LIVE · 8PM', style: 'burst' },
    { bg: ['#0044cc', '#001548'], accent: '#00e5ff', title: 'NASDAQ', sub: 'MARKET SITE · NYC', style: 'chart' },
    { bg: ['#ff5500', '#700c00'], accent: '#fff08a', title: 'IGNITE', sub: 'ZERO SUGAR · PURE FIRE', style: 'diag' },
    { bg: ['#120826', '#3d0b5e'], accent: '#ff2ec4', title: 'MIDNIGHT', sub: 'THE NEW MUSICAL', style: 'circles' },
    { bg: ['#008870', '#032928'], accent: '#80ffdb', title: 'AURA NYC', sub: 'FIFTH AVE FLAGSHIP', style: 'bars' },
    { bg: ['#f5c400', '#c46a00'], accent: '#121216', title: '42ND ST', sub: 'BROADWAY REVUE', style: 'marquee', darkText: true },
    { bg: ['#0b162c', '#1c3b70'], accent: '#52c4ff', title: 'HYPERION', sub: 'NEXT-GEN COMPUTE', style: 'grid' },
    { bg: ['#b80028', '#22000a'], accent: '#ffffff', title: 'TIMES SQ', sub: 'CROSSROADS OF THE WORLD', style: 'burst' },
    { bg: ['#1b1c22', '#090a0e'], accent: '#ff6a1a', title: 'SOLARIS', sub: 'AUTUMN COLLECTION', style: 'diag' },
    { bg: ['#0066ff', '#00b8ff'], accent: '#ffffff', title: 'SKYLINE', sub: 'OBSERVATORY · 102F', style: 'bars' },
    { bg: ['#6a00f4', '#d100d1'], accent: '#ffee32', title: 'PULSE 24/7', sub: 'LIVE FROM MANHATTAN', style: 'circles' },
    { bg: ['#0d2e1a', '#03120a'], accent: '#44ff88', title: 'VERDANT', sub: 'CENTRAL PARK EXHIBITION', style: 'grid' },
    { bg: ['#e63946', '#9b0c23'], accent: '#ffd166', title: 'TKTS LIVE', sub: '50% OFF SHOWS TONIGHT', style: 'marquee' },
    { bg: ['#081c2e', '#004e89'], accent: '#ff9f1c', title: 'METRO', sub: 'EXPRESS TO MIDTOWN', style: 'chart' },
    { bg: ['#ff006e', '#8338ec'], accent: '#ffbe0b', title: 'NEON ACT', sub: 'PALACE THEATRE', style: 'diag' },
    { bg: ['#11151c', '#263859'], accent: '#ff4d6d', title: '2026 NYC', sub: 'ONE TIMES SQUARE', style: 'burst' },
  ];

  ads.forEach((ad, idx) => {
    const col = idx % COLS;
    const row = Math.floor(idx / COLS);
    const x = col * cw;
    const y = row * ch;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cw, ch);
    ctx.clip();

    // Background gradient
    const gr = ctx.createLinearGradient(x, y, x + cw, y + ch);
    gr.addColorStop(0, ad.bg[0]);
    gr.addColorStop(1, ad.bg[1]);
    ctx.fillStyle = gr;
    ctx.fillRect(x, y, cw, ch);

    // Decorative graphic motif per style
    ctx.fillStyle = ad.accent;
    ctx.strokeStyle = ad.accent;
    if (ad.style === 'burst') {
      ctx.globalAlpha = 0.22;
      for (let k = 0; k < 10; k++) {
        ctx.beginPath();
        ctx.moveTo(x + cw * 0.5, y + ch * 0.5);
        const a1 = (k / 10) * Math.PI * 2;
        const a2 = a1 + 0.16;
        ctx.lineTo(x + cw * 0.5 + Math.cos(a1) * cw, y + ch * 0.5 + Math.sin(a1) * ch);
        ctx.lineTo(x + cw * 0.5 + Math.cos(a2) * cw, y + ch * 0.5 + Math.sin(a2) * ch);
        ctx.closePath();
        ctx.fill();
      }
    } else if (ad.style === 'chart') {
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i <= 10; i++) {
        const px = x + 16 + (i / 10) * (cw - 32);
        const py = y + ch * 0.78 - ((i * 37 + idx * 19) % 55) - i * 4;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    } else if (ad.style === 'diag') {
      ctx.globalAlpha = 0.24;
      for (let i = -2; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(x + i * 56, y);
        ctx.lineTo(x + i * 56 + 26, y);
        ctx.lineTo(x + i * 56 - 48, y + ch);
        ctx.lineTo(x + i * 56 - 74, y + ch);
        ctx.closePath();
        ctx.fill();
      }
    } else if (ad.style === 'circles') {
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = 6;
      for (let r0 = 32; r0 <= 128; r0 += 28) {
        ctx.beginPath();
        ctx.arc(x + cw * 0.78, y + ch * 0.35, r0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (ad.style === 'bars') {
      ctx.globalAlpha = 0.25;
      for (let i = 0; i < 8; i++) {
        const bh = 30 + ((i * 29 + idx * 13) % 90);
        ctx.fillRect(x + 18 + i * 28, y + ch - bh - 12, 18, bh);
      }
    } else if (ad.style === 'grid') {
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 2;
      for (let i = 1; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo(x + i * 32, y); ctx.lineTo(x + i * 32, y + ch);
        ctx.moveTo(x, y + i * 32); ctx.lineTo(x + cw, y + i * 32);
        ctx.stroke();
      }
    } else if (ad.style === 'marquee') {
      ctx.globalAlpha = 0.85;
      for (let i = 0; i < 16; i++) {
        const px = x + 12 + (i / 15) * (cw - 24);
        ctx.beginPath(); ctx.arc(px, y + 12, 4, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(px, y + ch - 12, 4, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Crisp typography
    ctx.globalAlpha = 1;
    const fg = ad.darkText ? '#121216' : '#ffffff';
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 38px system-ui, -apple-system, sans-serif';
    ctx.fillText(ad.title, x + cw * 0.5, y + ch * 0.44, cw - 28);

    // Accent pill / divider
    ctx.fillStyle = ad.accent;
    ctx.fillRect(x + cw * 0.2, y + ch * 0.59, cw * 0.6, 4);

    ctx.fillStyle = ad.darkText ? '#1e1e26' : 'rgba(255,255,255,0.92)';
    ctx.font = '700 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(ad.sub, x + cw * 0.5, y + ch * 0.72, cw - 24);

    // Subtle dark bezel border per tile so atlas bleeding never shows
    ctx.strokeStyle = '#090a0e';
    ctx.lineWidth = 6;
    ctx.strokeRect(x + 3, y + 3, cw - 6, ch - 6);

    ctx.restore();
  });

  // Subtle LED screen scanlines across entire atlas
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);

  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return { map: t, cols: COLS, rows: ROWS };
}

// Scrolling Times Square News Zipper / LED ribbon texture.
export function createTickerTexture() {
  const W = 1024, H = 64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b080a';
  ctx.fillRect(0, 0, W, H);
  // Top & bottom neon rails
  ctx.fillStyle = '#ff2d55';
  ctx.fillRect(0, 0, W, 5);
  ctx.fillRect(0, H - 5, W, 5);

  ctx.font = '800 28px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffbf3f';
  const text = 'TIMES SQUARE LIVE  ★  INCENDIO MIDTOWN  ★  BROADWAY SHOWTIME 8PM  ★  7TH AVE & 42ND ST  ★  ';
  ctx.fillText(text, 12, H * 0.52, W - 24);

  // LED dot grid feel
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
  for (let x = 0; x < W; x += 6) ctx.fillRect(x, 0, 1, H);

  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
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
