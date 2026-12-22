import * as THREE from 'three';

// Baked web-fluid splats. Strands are stamped as distance fields and merged with a smooth
// minimum, so crossings fuse with small fillets the way sticky silk does. DataTextures need no
// DOM, and mipmaps keep the thin strands stable at range.
//   R = opacity   GB = surface slope   A = contact shadow around the strands
const SIZE = 512;
const HALF = SIZE / 2;
const WRAP_WIDTH = 768; // px around a spire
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

/** Strands on a `width` x SIZE sheet with its origin at (ox, oy). With `loop` the left and right edges join. */
function createSheet(width, ox, oy, loop = false) {
  const field = new Float32Array(width * SIZE).fill(FAR);
  const layer = new Float32Array(width * SIZE).fill(FAR);
  const column = (x) => (loop ? ((x % width) + width) % width : x);

  // pts: flat [x, y, radius, ...] in px from the origin (ox, oy)
  function stroke(pts, fuse = FUSE) {
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    const n = pts.length / 3;
    for (let s = 0; s < Math.max(1, n - 1); s++) {
      const a = s * 3, b = Math.min(s + 1, n - 1) * 3;
      const ax = pts[a] + ox, ay = pts[a + 1] + oy, ar = pts[a + 2];
      const dx = pts[b] + ox - ax, dy = pts[b + 1] + oy - ay, dr = pts[b + 2] - ar;
      const inv = 1 / Math.max(1e-6, dx * dx + dy * dy);
      const m = Math.max(ar, ar + dr) + PAD;
      const x0 = Math.max(loop ? -Infinity : 0, Math.floor(Math.min(ax, ax + dx) - m));
      const x1 = Math.min(loop ? Infinity : width - 1, Math.ceil(Math.max(ax, ax + dx) + m));
      const y0 = Math.max(0, Math.floor(Math.min(ay, ay + dy) - m));
      const y1 = Math.min(SIZE - 1, Math.ceil(Math.max(ay, ay + dy) + m));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x - ax, py = y - ay;
          const t = Math.min(1, Math.max(0, (px * dx + py * dy) * inv));
          const d = Math.hypot(px - dx * t, py - dy * t) - ar - dr * t;
          const i = y * width + column(x);
          if (d < layer[i]) layer[i] = d;
        }
      }
      bx0 = Math.min(bx0, x0); bx1 = Math.max(bx1, x1);
      by0 = Math.min(by0, y0); by1 = Math.max(by1, y1);
    }
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        const i = y * width + column(x);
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

  function bake() {
    const height = new Float32Array(width * SIZE);
    for (let i = 0; i < height.length; i++) {
      // Rounded shoulders that flatten on the thick mat
      const k = Math.min(1, Math.max(0, -field[i] / 5));
      height[i] = Math.sqrt(k * (2 - k)) * 5;
    }
    const data = new Uint8Array(width * SIZE * 4);
    const byte = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const gx = height[y * width + (loop ? column(x + 1) : Math.min(width - 1, x + 1))] - height[y * width + (loop ? column(x - 1) : Math.max(0, x - 1))];
        const gy = height[Math.min(SIZE - 1, y + 1) * width + x] - height[Math.max(0, y - 1) * width + x];
        const d = field[i];
        data[i * 4] = byte((0.5 - d) * (0.8 + 0.04 * height[i]));
        data[i * 4 + 1] = byte(0.5 - gx * 0.125);
        data[i * 4 + 2] = byte(0.5 - gy * 0.125);
        data[i * 4 + 3] = byte(Math.exp(-Math.max(0, d) / 4) - 0.03);
      }
    }
    const tex = new THREE.DataTexture(data, width, SIZE, THREE.RGBAFormat);
    if (loop) tex.wrapS = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  return { stroke, thread, bake };
}

function bakeSplat(seed) {
  const rnd = seededRandom(seed);
  const range = (a, b) => a + (b - a) * rnd();
  const { stroke, thread, bake } = createSheet(SIZE, HALF, HALF);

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

  return bake();
}

// Silk wound over the ball of a spire and down its shaft, unrolled: x runs once around,
// y from the crown (0) to the lowest reach (SIZE).
function bakeWrap(seed) {
  const rnd = seededRandom(seed);
  const range = (a, b) => a + (b - a) * rnd();
  const { stroke, thread, bake } = createSheet(WRAP_WIDTH, 0, 0, true);

  // Runs of fluid from the crown down the shaft, each stopping at its own height
  const count = 11 + Math.floor(rnd() * 3);
  const runs = [];
  for (let i = 0; i < count; i++) {
    const x0 = ((i + range(-0.3, 0.3)) / count) * WRAP_WIDTH;
    const reach = SIZE * (i % 2 ? range(0.6, 0.8) : range(0.78, 0.94));
    const drift = range(-85, 85), wave = range(-7, 7), phase = range(0, 6);
    const at = (f) => [x0 + drift * f * f + wave * Math.sin(phase + f * 5), reach * f];
    runs.push({ reach, at });
    const thick = range(3.4, 5.4);
    const pts = [];
    for (let j = 0; j <= 22; j++) {
      const f = j / 22;
      pts.push(...at(f), thick * (1.25 - 0.8 * Math.pow(f, 0.8)) + 0.5);
    }
    stroke(pts);
    const [ex, ey] = at(1);
    stroke([ex, ey - 5, range(2, 3), ex, ey, range(3.4, 5.2)]);
    if (rnd() < 0.75) {
      const [sx, sy] = at(range(0.55, 0.8));
      const tx = sx + range(18, 42) * (rnd() < 0.5 ? -1 : 1), ty = Math.min(SIZE * 0.94, sy + range(40, 90));
      thread(sx, sy, tx, ty, range(-7, 7), 2.6, 1.5);
      stroke([tx, ty, range(2.4, 3.8)]);
    }
  }

  // Cords wound around the shaft at a slant, pulled tight so they bow only a little
  for (let i = 0; i < 9; i++) {
    const x0 = range(0, WRAP_WIDTH), y0 = SIZE * (0.12 + 0.055 * i + range(-0.03, 0.03));
    const turn = WRAP_WIDTH * range(0.75, 1.35) * (i % 2 ? -1 : 1), fall = range(50, 170);
    const w = range(2.4, 5), phase = range(0, 6);
    const pts = [];
    for (let j = 0; j <= 40; j++) {
      const f = j / 40;
      pts.push(x0 + turn * f, y0 + fall * f + 5 * Math.sin(phase + f * 11), w * (0.8 + 0.2 * Math.sin(phase + f * 17)) * Math.min(1, 0.4 + 5 * Math.min(f, 1 - f)));
    }
    stroke(pts);
  }

  // Fine slack threads from run to run, thinning out toward the bottom
  for (let i = 0; i < count; i++) {
    const p = runs[i], q = runs[(i + 1) % count];
    const across = i === count - 1 ? WRAP_WIDTH : 0;
    const limit = Math.min(p.reach, q.reach) * 0.94;
    for (let y = SIZE * range(0.1, 0.16); y < limit; y += SIZE * range(0.06, 0.13)) {
      if (rnd() < 0.3) continue;
      const [x0, y0] = p.at(Math.min(1, (y * range(0.93, 1.07)) / p.reach));
      const [x1, y1] = q.at(Math.min(1, (y * range(0.93, 1.07) + range(-34, 34)) / q.reach));
      const w = range(1.3, 2.3);
      thread(x0, y0, x1 + across, y1, range(6, 20), w * 1.3, w * 1.3, 0.55);
    }
  }

  // Matted crown, where the shot landed
  for (let i = 0; i < 40; i++) {
    const x = range(0, WRAP_WIDTH), y = SIZE * range(0.02, 0.24);
    thread(x, y, x + range(70, 230) * (rnd() < 0.5 ? -1 : 1), SIZE * range(0.02, 0.3), range(-16, 16), range(2, 4), range(2, 4), 0.8, 14, 1);
  }

  return bake();
}

let textures = null;

/** Shared by every splat pool, so callers must not dispose them. */
export function getSplatTextures() {
  textures ??= Array.from({ length: VARIANTS }, (_, i) => bakeSplat(7919 * (i + 1)));
  return textures;
}

let wrap = null;

/** Sheet for a wrapped spire: u once around, v from crown to lowest reach. Shared like the splats. */
export function getWrapTexture() {
  wrap ??= bakeWrap(6101);
  return wrap;
}
