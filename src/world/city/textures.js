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

function pane(L, x, y, w, h, r, opts = {}) {
  const frame = opts.frame ?? 5;
  const frameCol = opts.frameCol ?? '#d9d5ce';
  R(L, x - frame, y - frame, w + 2 * frame, h + 2 * frame, { c: frameCol, h: g(215), r: g(125) });
  R(L, x, y, w, h, { h: g(26), r: g(22) });
  const gr = L.c.createLinearGradient(0, y, 0, y + h);
  const room = ROOMS[Math.floor(r() * ROOMS.length)];
  gr.addColorStop(0, room);
  gr.addColorStop(1, '#0a0f16');
  L.c.fillStyle = gr;
  L.c.fillRect(x, y, w, h);
  // Subtle interior ceiling & back wall depth
  L.c.fillStyle = 'rgba(255,255,255,0.08)';
  L.c.fillRect(x, y, w, h * 0.14);
  L.c.fillStyle = 'rgba(0,0,0,0.28)';
  L.c.fillRect(x + w * 0.1, y + h * 0.22, w * 0.8, h * 0.5);
  if (r() < 0.35) {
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

// The masonry repeats every two bays. Give the light behind it a much longer
// repeat so neighboring floors can have different tenants, blinds and furniture.
function roomLights(seed, chance, bays, office) {
  const random = rnd(seed * 913);
  const canvas = document.createElement('canvas');
  const count = 16;
  canvas.width = canvas.height = count * 64;
  const c = canvas.getContext('2d');
  c.fillStyle = '#000';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(.5,.5);
  for (let row = 0; row < count; row++) {
    const occupied = office ? chance * (.28 + random() * 1.55) : chance;
    const floorWarm = random() < .38;
    for (let col = 0; col < count; col++) {
      for (const [x,y,w,h,divisions] of bays) {
        if (random() > occupied) continue;
        c.save();
        c.translate(col * 128 + x, row * 128 + y);
        c.beginPath();
        c.rect(0,0,w,h);
        c.clip();
        const palette = (office ? floorWarm : random() < .81) ? WARM : COOL_OFFICE;
        const tint = palette[Math.floor(random()*palette.length)];
        const wash = c.createLinearGradient(0,0,0,h);
        wash.addColorStop(0,tint);
        wash.addColorStop(.32,tint);
        wash.addColorStop(1, palette === WARM ? '#69391c' : '#384553');
        c.globalAlpha = .47 + .53 * random();
        c.fillStyle = wash;
        c.fillRect(0,0,w,h);
        c.globalAlpha = 1;
        if (office) {
          c.fillStyle = '#fff4db';
          c.fillRect(.1*w,10,.31*w,3);
          c.fillRect(.6*w,10,.31*w,3);
          c.fillStyle = '#100d2090';
          c.fillRect(0,h*.78,w,4);
          for(let j=0;j<3;j++) c.fillRect(random()*w,h*.64,w*.18,h*.14);
        } else {
          c.fillStyle = '#2e192982';
          c.fillRect(random()>.5 ? 0 : w*.77,0,w*.23,h);
          c.fillRect(random()*w,h*.67,w*.45,h*.33);
        }
        if(random()<.55){
          const bottom = random()*h*.85;
          c.fillStyle = '#16162682';
          c.fillRect(0,0,w,bottom);
          for(let k=0;k<bottom;k+=5)c.fillRect(0,k,w,1.6);
        }
        c.fillStyle = '#050610';
        for(let k=1;k<divisions;k++)c.fillRect(w*k/divisions-1.5,0,3,h);
        if(!office)c.fillRect(0,h*.42,w,3);
        c.restore();
      }
    }
  }
  const lights=tex(canvas,true);
  lights.repeat.set(2/count,2/count);
  return lights;
}

function build(seed, { wall = 215, hgt = 150, rough = 225, wallFn, bayFn, nStrength = 2.8, litChance = 0.28, bays, office = false }) {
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
      bayFn(L, r, !bays && r() < litChance, bx, by);
      eachLayer(L, (x) => x.restore());
    }
  }
  return {
    bays,
    map: tex(L.c.canvas, true),
    normalMap: tex(toNormal(L.h, nStrength), false),
    roughnessMap: tex(L.r.canvas, false),
    emissiveMap: bays ? roomLights(seed,litChance,bays,office) : tex(L.e.canvas, true),
  };
}

export function createFacadeTextures() {
  // 1. Modern blue-steel Midtown curtain wall (high gloss, illuminated office ceiling bands)
  const glassModern = build(101, {
    bays: [[5, 6, 119, 87, 2]], office: true,
    wall: 220, hgt: 165, rough: 105, nStrength: 2.2, litChance: 0.36,
    bayFn: (L, r) => {
      const gr = L.c.createLinearGradient(0, 0, 128, 98);
      const d = r() * 0.22;
      gr.addColorStop(0, `rgb(${155 - d * 65},${184 - d * 55},${212 - d * 50})`);
      gr.addColorStop(1, `rgb(${78 - d * 35},${112 - d * 40},${148 - d * 35})`);
      R(L, 0, 0, 128, 98, { h: g(55), r: g(14) });
      L.c.fillStyle = gr;
      L.c.fillRect(0, 0, 128, 98);
      L.c.fillStyle = 'rgba(10,18,28,0.32)';
      L.c.fillRect(4, 56, 120, 38);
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
    bays: [[5, 6, 119, 91, 3]], office: true,
    wall: 180, hgt: 165, rough: 95, nStrength: 2.3, litChance: 0.42,
    bayFn: (L, r) => {
      const gr = L.c.createLinearGradient(0, 0, 128, 104);
      gr.addColorStop(0, '#5a6a7b');
      gr.addColorStop(1, '#26303d');
      R(L, 0, 0, 128, 104, { h: g(50), r: g(12) });
      L.c.fillStyle = gr;
      L.c.fillRect(0, 0, 128, 104);
      R(L, 0, 104, 128, 24, { c: '#363c44', h: g(195), r: g(110) });
      R(L, 0, 0, 4, 128, { c: '#6e7680', h: g(225), r: g(95) });
      R(L, 42, 0, 2, 104, { c: '#5c646e', h: g(205), r: g(95) });
      R(L, 84, 0, 2, 104, { c: '#5c646e', h: g(205), r: g(95) });
      R(L, 0, 102, 128, 3, { c: '#7a828c', h: g(220), r: g(95) });
    },
  });

  // 3. Classic Midtown Art Deco limestone/granite (vertical fluted piers, deep windows)
  const artDeco = build(103, {
    bays: [[25, 17, 78, 72, 3]], office: true,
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
    bayFn: (L, r) => {
      // Carved stone spandrel below window
      R(L, 20, 96, 88, 26, { c: '#9e978b', h: g(125), r: g(215) });
      R(L, 28, 102, 72, 14, { c: '#b8b0a3', h: g(158), r: g(205) });
      // Stepped relief, fluted piers and rain streaks below the projecting sill.
      for (let i = -5; i <= 5; i++) {
        const rise = 12 - 2 * Math.abs(i);
        R(L, 62 + i * 6, 115 - rise, 4, rise, { c: '#d3cabb', h: g(182), r: g(186) });
      }
      for (const x of [3, 7, 120, 124])
        R(L, x, 0, 1.5, 128, { c: '#c6bfb3', h: g(195), r: g(207) });
      R(L, 17, 93, 94, 3, { c: '#e3ddce', h: g(232), r: g(185) });
      const runoff = L.c.createLinearGradient(0, 96, 0, 127);
      runoff.addColorStop(0, 'rgba(44,35,26,0.32)');
      runoff.addColorStop(1, 'rgba(44,35,26,0)');
      L.c.fillStyle = runoff;
      for (const x of [18, 22, 103, 109]) L.c.fillRect(x, 96, 2, 31);
      pane(L, 24, 16, 80, 74, r, { vm: [0.33, 0.67], frame: 4, frameCol: '#4a433b' });
    },
  });

  // 4. Historic Broadway brick & terracotta loft/theater building
  const theaterBrick = build(104, {
    bays: [[21, 25, 36, 68, 2], [71, 25, 36, 68, 2]],
    wall: 208, hgt: 155, rough: 225, nStrength: 3.1, litChance: 0.3,
    wallFn: bricks,
    bayFn: (L, r) => {
      pane(L, 20, 24, 38, 70, r, { cross: true, lintel: true, sill: true, frameCol: '#383430' });
      pane(L, 70, 24, 38, 70, r, { cross: true, lintel: true, sill: true, frameCol: '#383430' });
    },
  });

  // 5. Ground-floor Times Square retail & theater lobby storefronts
  const storefront = build(105, {
    wall: 85, hgt: 165, rough: 140, nStrength: 2.5, litChance: 0.88,
    bayFn: (L, r, lit, bay) => {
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
      gr.addColorStop(0, lit ? '#907865' : '#263240');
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
        // Recessed back wall, hanging lights, stocked shelves and glass door hardware.
        const metal = {c:'#242931',e:'#07070b'};
        R(L,18,40,92,3,metal);
        for(const x of [31,83]){
          R(L,x,43,1,12,metal);
          R(L,x-5,55,11,3,{c:'#634122',e:'#452b1b'});
          R(L,x-4,58,9,2,{e:'#fff6d7'});
        }
        const colors=['#88432e','#a08349','#535561','#34566b','#704c38'];
        if (bay === 0) {
          // Dark tables, chair backs and illuminated countertop in the next bay.
          R(L,18,78,92,4,metal);
          R(L,18,82,92,3,{c:'#d8ae76',e:'#ffc265'});
          for(const x of [27,46,73,92]){
            R(L,x,86,14,4,metal);
            R(L,x+6,90,2,16,metal);
            R(L,x+1,75,2,12,metal);
          }
        } else for(const y of [75,88,101]){
          for(const x of [21,72]){
            for(let k=0;k<7;k++){
              const h=4+r()*7;
              const tone=colors[Math.floor(r()*colors.length)];
              R(L,x+k*5,y-h,4,h,{c:tone,e:tone});
            }
            R(L,x-1,y,36,2,metal);
          }
        }
        R(L,18,103,92,11,{c:'#2d2830',e:'#100f16'});
        for(const x of [58,68]) R(L,x,82,1.5,15,{c:'#babcc0',e:'#65574b'});
      }
      // Door mullions + kickplate
      R(L, 62, 30, 3, 86, { c: '#23262b', e:'#000', h: g(200), r: g(80) });
      R(L, 14, 116, 100, 12, { c: '#3b3e44', h: g(210), r: g(165) });
    },
  });

  return {
    glassModern: { ...glassModern, bayW: 3.0, floorH: 3.8, glass: true, emissiveBoost: 0.85 },
    glassDark: { ...glassDark, bayW: 3.2, floorH: 3.9, glass: true, emissiveBoost: 0.92 },
    artDeco: { ...artDeco, bayW: 3.4, floorH: 3.7, glass: false, emissiveBoost: 0.8 },
    theaterBrick: { ...theaterBrick, bayW: 3.6, floorH: 3.5, glass: false, emissiveBoost: 0.72 },
    storefront: { ...storefront, bayW: 4.2, floorH: 5.2, glass: true, emissiveBoost: 0.95 },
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

// Sixteen distinct concrete flags per repeat. Bake aggregate, bevels and
// hairline cracks into the colour map so the pavement needs one texture sample.
export function createSidewalkTexture() {
  const r = rnd(21);
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      x.save();
      x.translate(col * 128, row * 128);
      const tone = Math.floor(124 + r() * 26);
      x.fillStyle = `rgb(${tone},${tone - 1},${tone - 4})`;
      x.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 640; i++) {
        x.fillStyle = r() < 0.5 ? '#403c3526' : '#fff5da24';
        x.fillRect(r() * 126, r() * 126, 1 + r(), 1 + r());
      }
      if (r() < 0.35) {
        x.strokeStyle = '#39363588';
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(0, 44);
        for (let i = 1; i < 11; i++) x.lineTo(i * 6, (11 - i) * 4 + r() * 9);
        x.lineTo(65, 0);
        x.stroke();
      }
      x.fillStyle = '#575654';
      x.fillRect(0, 0, 128, 2);
      x.fillRect(0, 0, 2, 128);
      x.fillStyle = '#fff3df55';
      x.fillRect(2, 2, 126, 1);
      x.fillRect(2, 2, 1, 126);
      x.restore();
    }
  }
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
