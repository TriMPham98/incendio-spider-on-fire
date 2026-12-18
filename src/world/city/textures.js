import * as THREE from 'three';

// Procedural facade textures. Each tile is 2x2 bays (256px). Walls are neutral grey so
// per-building vertex colors tint them; bay edges are always wall pixels.
const DARK = ['#1d2a38', '#26323f', '#2c3b4a', '#33424f', '#1a222c'];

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

function makeTile(seed, wallGrey, wallFn, bayFn) {
  const r = rnd(seed);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = `rgb(${wallGrey},${wallGrey},${wallGrey})`;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 700; i++) {
    const g = wallGrey + (r() - 0.5) * 26;
    ctx.fillStyle = `rgba(${g},${g},${g},0.5)`;
    ctx.fillRect(r() * 256, r() * 256, 2 + r() * 6, 2 + r() * 4);
  }
  if (wallFn) wallFn(ctx);
  for (let by = 0; by < 2; by++) {
    for (let bx = 0; bx < 2; bx++) {
      ctx.save();
      ctx.translate(bx * 128, by * 128);
      const lit = r() < 0.12;
      const col = lit ? '#e8c47c' : DARK[Math.floor(r() * DARK.length)];
      bayFn(ctx, col, r, lit);
      ctx.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function pane(ctx, x, y, w, h, col, r, lit) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, col);
  g.addColorStop(1, lit ? '#b8904a' : '#10171f');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  if (!lit && r() < 0.3) {
    ctx.fillStyle = 'rgba(190,200,210,0.55)';
    ctx.fillRect(x, y, w, h * (0.2 + r() * 0.4));
  }
}

function bricks(ctx) {
  ctx.fillStyle = '#f0f0f0';
  for (let y = 0; y < 256; y += 7) {
    ctx.fillRect(0, y, 256, 1);
    const off = (y / 7) % 2 ? 7 : 0;
    for (let x = off; x < 256; x += 15) ctx.fillRect(x, y, 1, 7);
  }
}

export function createFacadeTextures() {
  const white = '#ffffff';
  const brownstone = makeTile(1, 218, null, (ctx, col, r, lit) => {
    pane(ctx, 36, 24, 56, 76, col, r, lit);
    ctx.fillStyle = white;
    ctx.fillRect(28, 14, 72, 8); ctx.fillRect(28, 100, 72, 6);
    ctx.fillRect(32, 22, 4, 80); ctx.fillRect(92, 22, 4, 80);
    ctx.fillRect(36, 58, 56, 3); ctx.fillRect(62, 24, 3, 76);
  });
  const brick = makeTile(2, 208, bricks, (ctx, col, r, lit) => {
    pane(ctx, 40, 30, 48, 64, col, r, lit);
    ctx.fillStyle = white;
    ctx.fillRect(32, 22, 64, 8); ctx.fillRect(32, 94, 64, 6);
    ctx.fillRect(36, 30, 4, 64); ctx.fillRect(88, 30, 4, 64);
    ctx.fillRect(40, 60, 48, 3);
  });
  const loft = makeTile(3, 205, bricks, (ctx, col, r, lit) => {
    pane(ctx, 14, 20, 100, 90, col, r, lit);
    ctx.fillStyle = white;
    ctx.fillRect(8, 12, 112, 8); ctx.fillRect(8, 110, 112, 6);
    ctx.fillRect(8, 20, 6, 90); ctx.fillRect(114, 20, 6, 90);
    for (let x = 39; x < 110; x += 25) ctx.fillRect(x, 20, 3, 90);
    ctx.fillRect(14, 50, 100, 3);
  });
  const glass = makeTile(4, 235, null, (ctx, col, r, lit) => {
    const g = ctx.createLinearGradient(0, 0, 128, 100);
    const d = r() * 0.25;
    g.addColorStop(0, `rgb(${185 - d * 80},${208 - d * 70},${228 - d * 60})`);
    g.addColorStop(1, `rgb(${110 - d * 50},${145 - d * 50},${178 - d * 40})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 100);
    if (lit) { ctx.fillStyle = 'rgba(255,230,160,0.55)'; ctx.fillRect(0, 0, 128, 100); }
    ctx.fillStyle = '#c8d0d6';
    ctx.fillRect(0, 100, 128, 28);
    ctx.fillStyle = '#f4f8fb';
    ctx.fillRect(0, 0, 3, 128); ctx.fillRect(63, 0, 2, 100);
    ctx.fillRect(0, 98, 128, 3);
  });
  return {
    brownstone: { map: brownstone, bayW: 3.0, floorH: 3.6 },
    brick: { map: brick, bayW: 3.4, floorH: 3.5 },
    loft: { map: loft, bayW: 4.6, floorH: 4.4 },
    glass: { map: glass, bayW: 2.4, floorH: 3.8 },
  };
}

export function createAsphaltTexture() {
  const r = rnd(9);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#34363a';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1400; i++) {
    const g = 40 + r() * 40;
    ctx.fillStyle = `rgba(${g},${g},${g + 3},0.6)`;
    ctx.fillRect(r() * 128, r() * 128, 1 + r() * 2, 1 + r() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
