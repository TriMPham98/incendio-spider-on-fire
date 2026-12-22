import * as THREE from 'three';

// A skin of silk over the crown of a spire: it follows the ball as built, facets and all, then the
// shaft below it. Origin at the centre of the ball. u runs once around, v from the crown to the hem.
const AROUND = 48;
const DOWN = 36;
const LIFT = 0.012; // m off the surface
const STEP = 0.004; // m between samples of the profile

const cache = new Map();

/** How far a regular polygon's edge comes in from its corners, in direction `a`; one corner lies at 0. */
function facet(a, sides) {
  const wedge = (Math.PI * 2) / sides;
  const off = ((a % wedge) + wedge) % wedge;
  return Math.cos(wedge / 2) / Math.cos(off - wedge / 2);
}

function orbRadius(y, R, rings) {
  if (Math.abs(y) >= R) return 0;
  const j = Math.min(rings - 1, Math.floor((Math.acos(y / R) / Math.PI) * rings));
  const a = (j * Math.PI) / rings, b = ((j + 1) * Math.PI) / rings;
  const t = (Math.cos(a) - y / R) / (Math.cos(a) - Math.cos(b));
  return R * (Math.sin(a) + (Math.sin(b) - Math.sin(a)) * t);
}

/** Distance from the axis to the drawn surface, `y` above the centre of the ball, in direction `a`. */
export function spireRadius({ orbR, orbSeg, shaft }, y, a) {
  const ball = orbRadius(y, orbR, orbSeg[1]) * facet(a, orbSeg[0]);
  return y > 0 ? ball : Math.max(ball, (shaft.r - y * shaft.slope) * facet(a, 8) + shaft.rib);
}

/** Shared by every spire of the same shape, so callers must not dispose it. */
export function spireWrapGeometry(spire) {
  const { orbR, orbSeg, shaft } = spire;
  const key = [orbR, ...orbSeg, shaft.r, shaft.slope, shaft.rib].map((v) => v.toFixed(4)).join();
  let geo = cache.get(key);
  if (geo) return geo;

  const length = 0.6 + 2 * orbR; // m of silk from crown to hem
  geo = new THREE.PlaneGeometry(1, 1, AROUND, DOWN);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i <= AROUND; i++) {
    const a = (i / AROUND) * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
    let y = orbR, r = 0, run = 0;
    for (let j = 0; j <= DOWN; j++) {
      const want = (j / DOWN) * length;
      let dr = 1, dy = 0; // the crown is level
      while (run < want) {
        const ny = y - STEP, nr = spireRadius(spire, ny, a);
        const seg = Math.hypot(nr - r, STEP), t = Math.min(1, (want - run) / seg);
        dr = (nr - r) / seg;
        dy = -STEP / seg;
        r += (nr - r) * t;
        y -= STEP * t;
        run += seg * t;
      }
      const out = j ? r - dy * LIFT : 0;
      const k = j * (AROUND + 1) + i;
      pos.setXYZ(k, out * cos, y + dr * LIFT, out * sin);
      uv.setXY(k, i / AROUND, j / DOWN);
    }
  }
  geo.computeBoundingSphere();
  cache.set(key, geo);
  return geo;
}
