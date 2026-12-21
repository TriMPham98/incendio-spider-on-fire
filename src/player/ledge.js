import * as THREE from 'three';
import { LEDGE_EDGE } from './poses.js';

const _from = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);

/**
 * The ledge under a hero perched at `root` and facing `yaw`: { dir: out over the drop,
 * front, back: where its faces are along dir (world metres), corner }. back is -Infinity where more
 * roof joins on behind. On a corner of the building dir is diagonal, front is the very tip and the
 * two edges run back from it at 45 degrees; tipSide is where the tip is across dir.
 */
export function readLedge(grid, root, yaw, out) {
  const sx = Math.sin(yaw), sz = Math.cos(yaw), { dir } = out;
  out.x = root.x; out.z = root.z; out.yaw = yaw;
  out.back = -Infinity;
  out.corner = false;
  out.spire = false;
  const under = (x, z) => grid?.raycast(_from.set(root.x + x, root.y + 0.3, root.z + z), _down, 0.4)?.box;
  let sp = under(0, 0)?.spire ?? null;
  if (!sp && grid?.spires?.length) {
    let bestD = 0.45;
    for (let i = 0; i < grid.spires.length; i++) {
      const cand = grid.spires[i];
      if (Math.abs(cand.y - root.y) > 0.35) continue;
      const d = Math.hypot(cand.x - root.x, cand.z - root.z);
      if (d < bestD) { bestD = d; sp = cand; }
    }
  }
  if (sp) {
    const len = Math.hypot(sx, sz) || 1;
    dir.set(sx / len, 0, sz / len);
    out.spire = true;
    out.spireX = sp.x;
    out.spireZ = sp.z;
    out.spireR = sp.radius;
    out.orbY = sp.orbY ?? sp.y; // the round finial he stands on, if there is one
    out.orbR = sp.orbR ?? 0;
    out.orbSeg = sp.orbSeg ?? null; // its sphere's segments, when low-poly
    const cAlong = sp.x * dir.x + sp.z * dir.z;
    out.front = cAlong + Math.min(0.14, sp.radius * 0.65);
    out.back = cAlong - sp.radius;
    out.tipSide = sp.x * dir.z - sp.z * dir.x;
    return out;
  }
  // the edge toward +-1 along one axis, as a distance from the root, or null when there is none close by
  const edge = (axis, sign) => {
    const at = (d) => (axis === 'x' ? under(sign * d, 0) : under(0, sign * d));
    let end = null;
    for (const d of [-0.15, 0, 0.15, 0.3]) {
      const b = at(d);
      if (b) end = sign * ((sign > 0 ? b.max[axis] : b.min[axis]) - root[axis]);
    }
    return end !== null && Math.abs(end - LEDGE_EDGE) < 0.4 && !at(end + 0.1) ? end : null;
  };
  if (Math.min(Math.abs(sx), Math.abs(sz)) > 0.5) {
    const x = Math.sign(sx), z = Math.sign(sz), ex = edge('x', x), ez = edge('z', z);
    if (ex !== null && ez !== null) {
      dir.set(x * Math.SQRT1_2, 0, z * Math.SQRT1_2);
      const tx = root.x + x * ex, tz = root.z + z * ez;
      out.corner = true;
      out.front = tx * dir.x + tz * dir.z;
      out.tipSide = tx * dir.z - tz * dir.x;
      // parapets meet here: behind the inner corner the roof is lower
      for (let w = 0.3; w < 1.2; w += 0.1) {
        if (!under(x * (ex - w), z * (ez - w))) { out.back = out.front - w * Math.SQRT2; break; }
      }
      return out;
    }
  }
  if (Math.abs(sx) > Math.abs(sz)) dir.set(Math.sign(sx), 0, 0); else dir.set(0, 0, Math.sign(sz));
  const axis = dir.x ? 'x' : 'z', sign = dir.x + dir.z, at = root[axis] * sign;
  out.front = at + (edge(axis, sign) ?? LEDGE_EDGE);
  const b = under(0, 0) ?? under(dir.x * 0.15, dir.z * 0.15) ?? under(-dir.x * 0.15, -dir.z * 0.15);
  if (!b) return out;
  const back = sign > 0 ? b.min[axis] : -b.max[axis], d = back - at - 0.1;
  if (!under(dir.x * d, dir.z * d)) out.back = back;
  return out;
}
