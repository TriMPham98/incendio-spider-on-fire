import { Box3, Vector3 } from 'three';

// Where a hero can let himself down on a web, upside down, off a roof edge or a fire escape.

export const LINE_OUT = 0.7; // m from the edge out to the line, once he hangs on it
const HALF = 0.35; // m he needs free either side of the line
const WALL_GAP = 0.05, REACH = 1.3; // m from the wall that must be free, nearest and furthest
const DEEPEST = 32, STEP = 0.5; // m

const _p = new Vector3(), _down = new Vector3(0, -1, 0), _box = new Box3(), _near = [];

/**
 * The spot on the edge `edge` metres from `pos` toward (dx, dz) to stick the web to:
 * { x, y, z, nx, nz (out over the drop), box, clear (m of free air below it) }, or null.
 */
export function findLineHold(grid, pos, dx, dz, edge, least) {
  const tx = -dz, tz = dx; // along the edge
  const ex = pos.x + dx * edge, ez = pos.z + dz * edge;
  for (const along of [0, 0.4, -0.4, 0.8, -0.8]) { // past a sign or a lamp just below
    const x = ex + tx * along, z = ez + tz * along;
    const hit = grid.raycast(_p.set(x - dx * 0.1, pos.y + 0.3, z - dz * 0.1), _down, 0.45);
    if (!hit || Math.abs(hit.point.y - pos.y) > 0.12) continue;
    const y = hit.point.y, box = hit.box; // the hit is reused by the next ray
    let clear = 0;
    while (clear < DEEPEST) {
      _box.makeEmpty();
      for (const out of [WALL_GAP, REACH]) for (const s of [-HALF, HALF]) {
        _box.expandByPoint(_p.set(x + dx * out + tx * s, y - clear - 0.02, z + dz * out + tz * s));
        _box.expandByPoint(_p.setY(y - clear - STEP));
      }
      if (_box.min.y < 0 || grid.queryAABB(_box, _near).length) break;
      clear += STEP;
    }
    if (clear >= least) return { x, y, z, nx: dx, nz: dz, box, clear };
  }
  return null;
}
