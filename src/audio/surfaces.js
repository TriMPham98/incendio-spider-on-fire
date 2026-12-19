// What the hero is touching, for contact sounds. city.js tags its colliders with `surface`:
// 'glass' | 'brick' | 'stone' | 'metal' | 'concrete'. The street itself has no collider.
import * as THREE from 'three';

const STOREFRONT_TOP = 5.2; // m; every ground floor is shop glass, whatever the facade above

/**
 * Surface lookup around a live position. Uses its own query buffer: the grid's shared
 * raycast result may still be in use by whoever is making the sound.
 */
export function createSurfaceProbe(grid, pos) {
  const near = [];
  const area = new THREE.Box3();

  function floor() {
    if (!grid) return 'asphalt';
    area.min.set(pos.x - 0.3, pos.y - 0.4, pos.z - 0.3);
    area.max.set(pos.x + 0.3, pos.y + 0.3, pos.z + 0.3);
    let best = null;
    for (const b of grid.queryAABB(area, near)) {
      if (b.max.y <= pos.y + 0.3 && (!best || b.max.y > best.max.y)) best = b;
    }
    if (!best) return 'asphalt';
    if (best.facade) return 'roof';
    return best.surface ?? 'concrete';
  }

  /** The wall at `point` (default: beside the hero). */
  function wall(point = pos) {
    if (!grid) return 'brick';
    area.min.set(point.x - 0.8, point.y + 0.1, point.z - 0.8);
    area.max.set(point.x + 0.8, point.y + 1.3, point.z + 0.8);
    let best = null;
    for (const b of grid.queryAABB(area, near)) {
      if (!best || b.max.y - b.min.y > best.max.y - best.min.y) best = b;
    }
    if (best?.facade && point.y < STOREFRONT_TOP) return 'glass';
    return best?.facade ?? best?.surface ?? 'concrete';
  }

  return { floor, wall };
}
