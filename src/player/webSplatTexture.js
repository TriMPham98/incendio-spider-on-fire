import * as THREE from 'three';

// Baked web-fluid splats. Strands are stamped as distance fields and merged with a smooth
// minimum, so crossings fuse with small fillets the way sticky silk does. DataTextures need no
// DOM, and mipmaps keep the thin strands stable at range.
//   R = opacity   GB = surface slope   A = contact shadow around the strands
const SIZE = 512;
const HALF = SIZE / 2;
const FUSE = 5;        // px of surface-tension fillet where strands meet
const FAR = 64;        // px beyond which a strand has no influence
const PAD = 14;
const VARIANTS = 4;

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bakeSplat(seed) {
  const rnd = seededRandom(seed);
  const range = (a, b) => a + (b - a) * rnd();
  const field = new Float32Array(SIZE * SIZE).fill(FAR);
  const layer = new Float32Array(SIZE * SIZE).fill(FAR);

  // pts: flat [x, y, radius, ...] in px from the centre
  function stroke(pts, fuse = FUSE) {
    let bx0 = SIZE, by0 = SIZE, bx1 = 0, by1 = 0;
    const n = pts.length / 3;
    for (let s = 0; s < Math.max(1, n - 1); s++) {
      const a = s * 3, b = Math.min(s + 1, n - 1) * 3;
      const ax = pts[a] + HALF, ay = pts[a + 1] + HALF, ar = pts[a + 2];
      const dx = pts[b] + HALF - ax, dy = pts[b + 1] + HALF - ay, dr = pts[b + 2] - ar;
      const inv = 1 / Math.max(1e-6, dx * dx + dy * dy);
      const m = Math.max(ar, ar + dr) + PAD;
      const x0 = Math.max(0, Math.floor(Math.min(ax, ax + dx) - m));
      const x1 = Math.min(SIZE - 1, Math.ceil(Math.max(ax, ax + dx) + m));
      const y0 = Math.max(0, Math.floor(Math.min(ay, ay + dy) - m));
      const y1 = Math.min(SIZE - 1, Math.ceil(Math.max(ay, ay + dy) + m));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x - ax, py = y - ay;
          const t = Math.min(1, Math.max(0, (px * dx + py * dy) * inv));
          const d = Math.hypot(px - dx * t, py - dy * t) - ar - dr * t;
          const i = y * SIZE + x;
          if (d < layer[i]) layer[i] = d;
        }
      }
      bx0 = Math.min(bx0, x0); bx1 = Math.max(bx1, x1);
      by0 = Math.min(by0, y0); by1 = Math.max(by1, y1);
    }
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        const i = y * SIZE + x;
        const a = field[i], b = layer[i];
        const h = Math.max(0, fuse - Math.abs(a - b)) / fuse;
        field[i] = Math.min(a, b) - h * h * fuse * 0.25;
        layer[i] = FAR;
      }
    }
  }

  // Quadratic curve whose radius necks down in the middle, like silk stretched between two drops
  function thread(x0, y0, x1, y1, bend, r0, r1, neck = 0.6, steps = 12, fuse = FUSE) {
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const cx = (x0 + x1) / 2 - ((y1 - y0) / len) * bend;
    const cy = (y0 + y1) / 2 + ((x1 - x0) / len) * bend;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, k = 1 - t;
      const thin = 1 - (1 - neck) * Math.sin(Math.PI * t);
      pts.push(
        k * k * x0 + 2 * k * t * cx + t * t * x1,
        k * k * y0 + 2 * k * t * cy + t * t * y1,
        (r0 + (r1 - r0) * t) * thin,
      );
    }
    stroke(pts, fuse);
  }

  // Radials: uneven spacing and reach, biased to one side because a shot never lands square
  const count = 13 + Math.floor(rnd() * 4);
  const lean = range(0, Math.PI * 2);
  const rays = [];
  for (let i = 0; i < count; i++) {
    const a = ((i + range(-0.33, 0.33)) / count) * Math.PI * 2;
    const reach = HALF * Math.min(0.93, range(0.5, 0.82) * (1 + 0.2 * Math.cos(a - lean)));
    const drift = range(-0.09, 0.09);
    const at = (f) => {
      const ang = a + drift * f * f;
      return [Math.cos(ang) * reach * f, Math.sin(ang) * reach * f];
    };
    rays.push({ a, reach, at });
    const thick = range(2.2, 3.7);
    const pts = [];
    for (let j = 0; j <= 18; j++) {
      const f = j / 18;
      const [x, y] = at(f);
      pts.push(x, y, thick * (1.5 - 1.05 * Math.pow(f, 0.6)) + 0.5);
    }
    stroke(pts);

    // Most radials split before they stick, each toe ending in a small flattened pad
    const [ex, ey] = at(1);
    stroke([ex, ey, range(2, 3.6)]);
    const toes = rnd() < 0.7 ? 1 + Math.floor(rnd() * 2) : 0;
    for (let k = 0; k < toes; k++) {
      const f = range(0.6, 0.85);
      const [sx, sy] = at(f);
      const ta = a + range(0.2, 0.6) * (rnd() < 0.5 ? -1 : 1);
      const tl = reach * range(0.12, 0.26);
      const tx = sx + Math.cos(ta) * tl, ty = sy + Math.sin(ta) * tl;
      if (Math.hypot(tx, ty) > HALF * 0.94) continue;
      thread(sx, sy, tx, ty, range(-5, 5), 1.5, 0.9);
      stroke([tx, ty, range(1.5, 2.6)]);
    }
  }

  // Capture threads: slack toward the centre, stuck at uneven heights, with gaps
  for (let i = 0; i < count; i++) {
    const p = rays[i], q = rays[(i + 1) % count];
    let r = HALF * range(0.15, 0.23);
    const limit = Math.min(p.reach, q.reach) * 0.93;
    while (r < limit) {
      if (rnd() > 0.2) {
        const [x0, y0] = p.at(Math.min(1, (r * range(0.9, 1.1)) / p.reach));
        const [x1, y1] = q.at(Math.min(1, (r * range(0.9, 1.1)) / q.reach));
        const gap = Math.hypot(x1 - x0, y1 - y0);
        const w = range(0.85, 1.6);
        thread(x0, y0, x1, y1, gap * range(0.12, 0.34), w * 1.4, w * 1.4, 0.55);
      }
      r += HALF * range(0.07, 0.15);
    }
  }

  // Stray filaments thrown across the pattern
  for (let i = 0; i < 9; i++) {
    const a = range(0, Math.PI * 2), b = a + range(0.7, 2.1);
    const ra = HALF * range(0.2, 0.6), rb = HALF * range(0.2, 0.6);
    thread(Math.cos(a) * ra, Math.sin(a) * ra, Math.cos(b) * rb, Math.sin(b) * rb, range(-26, 26), 0.9, 0.9, 0.8, 16);
  }

  // Matted centre: overlapping cords, not a solid blob
  for (let i = 0; i < 34; i++) {
    const a = range(0, Math.PI * 2), b = a + range(1.7, 4.5);
    const ra = HALF * range(0.05, 0.19), rb = HALF * range(0.05, 0.19);
    thread(Math.cos(a) * ra, Math.sin(a) * ra, Math.cos(b) * rb, Math.sin(b) * rb, range(-16, 16), range(1.8, 3.6), range(1.8, 3.6), 0.85, 12, 1);
  }

  // A few flecks of fluid, unevenly sized and off the grid
  for (let i = 0; i < 12; i++) {
    const a = lean + range(-1.9, 1.9), r = HALF * range(0.35, 0.92);
    const x = Math.cos(a) * r, y = Math.sin(a) * r, l = range(0, 5);
    const s = 0.6 + 1.7 * Math.pow(rnd(), 3);
    stroke([x, y, s, x + Math.cos(a) * l, y + Math.sin(a) * l, s * 0.5]);
  }

  const height = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < height.length; i++) {
    // Rounded shoulders that flatten on the thick mat
    const k = Math.min(1, Math.max(0, -field[i] / 5));
    height[i] = Math.sqrt(k * (2 - k)) * 5;
  }
  const data = new Uint8Array(SIZE * SIZE * 4);
  const byte = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const gx = height[y * SIZE + Math.min(SIZE - 1, x + 1)] - height[y * SIZE + Math.max(0, x - 1)];
      const gy = height[Math.min(SIZE - 1, y + 1) * SIZE + x] - height[Math.max(0, y - 1) * SIZE + x];
      const d = field[i];
      data[i * 4] = byte((0.5 - d) * (0.8 + 0.04 * height[i]));
      data[i * 4 + 1] = byte(0.5 - gx * 0.125);
      data[i * 4 + 2] = byte(0.5 - gy * 0.125);
      data[i * 4 + 3] = byte(Math.exp(-Math.max(0, d) / 4) - 0.03);
    }
  }
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

let textures = null;

/** Shared by every splat pool, so callers must not dispose them. */
export function getSplatTextures() {
  textures ??= Array.from({ length: VARIANTS }, (_, i) => bakeSplat(7919 * (i + 1)));
  return textures;
}
