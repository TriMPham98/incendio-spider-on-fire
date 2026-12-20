import * as THREE from 'three';

// Uniform 2D (x/z) spatial hash over static Box3 colliders.
// Query functions reuse caller-provided arrays / a shared result object: zero allocation per call.
//   queryAABB(box, out)           -> out (boxes intersecting `box`)
//   nearby(x, z, radius, out)     -> out (boxes whose footprint is within `radius` of x,z)
//   raycast(origin, dir, maxDist) -> shared {point, normal, box, distance} or null.
//       `dir` must be normalized. The returned object is REUSED between calls: copy what you need.
//       Boxes that contain the ray origin are ignored.
export function createColliderGrid(boxes, cellSize = 32) {
  const inv = 1 / cellSize;
  const cells = new Map();
  const globals = []; // absurdly large boxes: always tested
  const spires = [];
  const seenSpires = new Set();
  const stamp = new Uint32Array(boxes.length);
  let stampId = 0;
  const key = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.spire && !seenSpires.has(b.spire)) {
      seenSpires.add(b.spire);
      spires.push(b.spire);
    }
    const x0 = Math.floor(b.min.x * inv), x1 = Math.floor(b.max.x * inv);
    const z0 = Math.floor(b.min.z * inv), z1 = Math.floor(b.max.z * inv);
    if (!isFinite(x0 + x1 + z0 + z1) || (x1 - x0 + 1) * (z1 - z0 + 1) > 4096) { globals.push(i); continue; }
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = key(ix, iz);
        let c = cells.get(k);
        if (!c) { c = []; cells.set(k, c); }
        c.push(i);
      }
    }
  }

  function queryAABB(box, out) {
    out.length = 0;
    stampId++;
    for (let g = 0; g < globals.length; g++) {
      const i = globals[g];
      stamp[i] = stampId;
      if (boxes[i].intersectsBox(box)) out.push(boxes[i]);
    }
    const x0 = Math.floor(box.min.x * inv), x1 = Math.floor(box.max.x * inv);
    const z0 = Math.floor(box.min.z * inv), z1 = Math.floor(box.max.z * inv);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const c = cells.get(key(ix, iz));
        if (!c) continue;
        for (let j = 0; j < c.length; j++) {
          const i = c[j];
          if (stamp[i] === stampId) continue;
          stamp[i] = stampId;
          if (boxes[i].intersectsBox(box)) out.push(boxes[i]);
        }
      }
    }
    return out;
  }

  function nearby(x, z, radius, out) {
    out.length = 0;
    stampId++;
    for (let g = 0; g < globals.length; g++) { stamp[globals[g]] = stampId; out.push(boxes[globals[g]]); }
    const x0 = Math.floor((x - radius) * inv), x1 = Math.floor((x + radius) * inv);
    const z0 = Math.floor((z - radius) * inv), z1 = Math.floor((z + radius) * inv);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const c = cells.get(key(ix, iz));
        if (!c) continue;
        for (let j = 0; j < c.length; j++) {
          const i = c[j];
          if (stamp[i] === stampId) continue;
          stamp[i] = stampId;
          const b = boxes[i];
          if (b.max.x < x - radius || b.min.x > x + radius || b.max.z < z - radius || b.min.z > z + radius) continue;
          out.push(b);
        }
      }
    }
    return out;
  }

  const result = { point: new THREE.Vector3(), normal: new THREE.Vector3(), box: null, distance: 0 };
  let sAxis = 0, sSign = 0;

  // slab test; returns entry distance or -1. Sets sAxis / sSign for the entry face.
  function slab(b, o, d, maxT) {
    let tmin = -Infinity, tmax = maxT;
    // x
    if (Math.abs(d.x) < 1e-9) { if (o.x < b.min.x || o.x > b.max.x) return -1; }
    else {
      let t1 = (b.min.x - o.x) / d.x, t2 = (b.max.x - o.x) / d.x;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) { tmin = t1; sAxis = 0; sSign = d.x > 0 ? -1 : 1; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
    // y
    if (Math.abs(d.y) < 1e-9) { if (o.y < b.min.y || o.y > b.max.y) return -1; }
    else {
      let t1 = (b.min.y - o.y) / d.y, t2 = (b.max.y - o.y) / d.y;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) { tmin = t1; sAxis = 1; sSign = d.y > 0 ? -1 : 1; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
    // z
    if (Math.abs(d.z) < 1e-9) { if (o.z < b.min.z || o.z > b.max.z) return -1; }
    else {
      let t1 = (b.min.z - o.z) / d.z, t2 = (b.max.z - o.z) / d.z;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) { tmin = t1; sAxis = 2; sSign = d.z > 0 ? -1 : 1; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
    if (tmin < 0 || tmin > maxT) return -1;
    return tmin;
  }

  function raycast(o, d, maxDist) {
    let bestT = maxDist, bestBox = null, bestAxis = 0, bestSign = 0;
    stampId++;
    for (let g = 0; g < globals.length; g++) {
      const i = globals[g];
      stamp[i] = stampId;
      const t = slab(boxes[i], o, d, bestT);
      if (t >= 0 && t < bestT) { bestT = t; bestBox = boxes[i]; bestAxis = sAxis; bestSign = sSign; }
    }
    let ix = Math.floor(o.x * inv), iz = Math.floor(o.z * inv);
    const stepX = d.x > 0 ? 1 : -1, stepZ = d.z > 0 ? 1 : -1;
    const adx = Math.abs(d.x), adz = Math.abs(d.z);
    const tDX = adx > 1e-9 ? cellSize / adx : Infinity;
    const tDZ = adz > 1e-9 ? cellSize / adz : Infinity;
    let tMX = adx > 1e-9 ? ((d.x > 0 ? (ix + 1) * cellSize - o.x : o.x - ix * cellSize) / adx) : Infinity;
    let tMZ = adz > 1e-9 ? ((d.z > 0 ? (iz + 1) * cellSize - o.z : o.z - iz * cellSize) / adz) : Infinity;
    for (let iter = 0; iter < 512; iter++) {
      const c = cells.get(key(ix, iz));
      if (c) {
        for (let j = 0; j < c.length; j++) {
          const i = c[j];
          if (stamp[i] === stampId) continue;
          stamp[i] = stampId;
          const t = slab(boxes[i], o, d, bestT);
          if (t >= 0 && t < bestT) { bestT = t; bestBox = boxes[i]; bestAxis = sAxis; bestSign = sSign; }
        }
      }
      const tExit = tMX < tMZ ? tMX : tMZ;
      if (bestBox !== null && bestT <= tExit) break;
      if (tExit > maxDist) break;
      if (tMX < tMZ) { ix += stepX; tMX += tDX; } else { iz += stepZ; tMZ += tDZ; }
    }
    if (!bestBox) return null;
    result.box = bestBox;
    result.distance = bestT;
    result.point.set(o.x + d.x * bestT, o.y + d.y * bestT, o.z + d.z * bestT);
    result.normal.set(bestAxis === 0 ? bestSign : 0, bestAxis === 1 ? bestSign : 0, bestAxis === 2 ? bestSign : 0);
    return result;
  }

  return { queryAABB, nearby, raycast, boxes, spires };
}
