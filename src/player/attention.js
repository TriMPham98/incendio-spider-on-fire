import * as THREE from 'three';

// What a hero finds worth looking at: teammates nearby.
// targets: look targets ({ id, kind, pos, height, defeated }).
const _best = new THREE.Vector3();
const RANGE = 22; // m
const MAX_ANGLE = 1.75; // rad off the facing; further round and they would have to turn their back

/** The point to look at from `from` while facing `facing`, or null. The vector is reused. */
export function pickLook(from, facing, targets, selfId = null) {
  let score = 0;
  for (const t of targets) {
    if (t.defeated || t.id === selfId) continue;
    const dx = t.pos.x - from.x, dz = t.pos.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d > RANGE || d < 0.5) continue;
    let a = Math.atan2(dx, dz) - facing;
    a = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    if (a > MAX_ANGLE) continue;
    const s = (1 - d / RANGE) * (1.2 - a / MAX_ANGLE) + 0.05;
    if (s <= score) continue;
    score = s;
    _best.set(t.pos.x, t.pos.y + t.height * 0.88, t.pos.z);
  }
  return score > 0 ? _best : null;
}
