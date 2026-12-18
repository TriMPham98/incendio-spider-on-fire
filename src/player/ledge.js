import * as THREE from 'three';
import { LEDGE_EDGE } from './poses.js';

const _from = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);

/**
 * The ledge under a hero perched at `root` and facing `yaw`: { dir: out over the drop,
 * front, back: where its faces are along dir (world metres) }. back is -Infinity where more roof joins on behind.
 */
export function readLedge(grid, root, yaw, out) {
  const sx = Math.sin(yaw), sz = Math.cos(yaw);
  if (Math.abs(sx) > Math.abs(sz)) out.dir.set(Math.sign(sx), 0, 0); else out.dir.set(0, 0, Math.sign(sz));
  const { dir } = out, at = root.dot(dir);
  out.front = at + LEDGE_EDGE;
  out.back = -Infinity;
  out.x = root.x; out.z = root.z; out.yaw = yaw;
  const under = (d) => grid?.raycast(_from.copy(root).addScaledVector(dir, d).setY(root.y + 0.3), _down, 0.4)?.box;
  const b = under(0) ?? under(0.15) ?? under(-0.15);
  if (!b) return out;
  const x = dir.x !== 0, plus = dir.x + dir.z > 0;
  const lo = x ? b.min.x : b.min.z, hi = x ? b.max.x : b.max.z;
  const front = plus ? hi : -lo, back = plus ? lo : -hi;
  if (Math.abs(front - at - LEDGE_EDGE) < 0.4) out.front = front;
  if (!under(back - at - 0.1)) out.back = back;
  return out;
}
