// Metres, +X east and -Z north. The server uses the same roof plan as the renderer.
export const blocks = [
  // east, south, roof elevation, facade, inward-facing sign. From the south spawn roof the signs
  // read left to right: I AM, I BELONG, I SERVE.
  [0, 1, 41, 'glassDark'],
  [-1, -1, 38, 'theaterBrick'],
  [1, 0, 52, 'glassModern', 'I SERVE'],
  [-1, 0, 34, 'artDeco', 'I AM'],
  [1, 1, 37, 'theaterBrick'],
  [0, -1, 48, 'artDeco', 'I BELONG'],
  [-1, 1, 32, 'theaterBrick'],
  [1, -1, 56, 'glassDark'],
].map(([east, south, height, facade, sign]) => ({
  east,
  south,
  height,
  facade,
  sign,
  x: east * 81,
  z: south * 81,
  spawn: { x: east * 63.8, y: height, z: south * 63.8 },
}));

export const WORLD = {
  land: { minX: -150, maxX: 150, minZ: -150, maxZ: 150 },
  streets: [-50, 50],
  // From the road centre, 65 cm inside the kerb. Shop canopies start at 11.22 m.
  streetFurnitureOffset: 10.65,
  spawn: blocks[0].spawn,
  mapFootprints: [],
  sanctuary: null, // populated by buildCathedral() when the cathedral is present in the scene
};

// Cathedral nave interior volume (see world/city/cathedral.js).
// Inner walls sit at |x| = 14, north wall at z = -28, south portal at z = 14, ceiling at y = 23.
export const NAVE = { halfW: 14, north: -28, south: 14.2, top: 23, audioSouth: 15, blend: 7 };

export function isInNave(p) {
  if (!p) return false;
  return Math.abs(p.x) < NAVE.halfW && p.z > NAVE.north && p.z < NAVE.south && p.y < NAVE.top;
}

/** True when the cathedral is built in this world and `p` lies inside its nave sanctuary. */
export function isInSanctuary(p) {
  return Boolean(WORLD.sanctuary) && isInNave(p);
}

export function naveDepth(p) {
  if (!p || p.y > NAVE.top || Math.abs(p.x) > NAVE.halfW || p.z < NAVE.north) return 0;
  const inset = Math.min(
    NAVE.halfW - Math.abs(p.x) + NAVE.blend,
    NAVE.audioSouth - p.z,
    p.z - NAVE.north + NAVE.blend,
  );
  return inset <= 0 ? 0 : inset >= NAVE.blend ? 1 : inset / NAVE.blend;
}

// Metres: the bars heroes hang from, the helicopter's thin enough for a hand to close round.
export const GRIP_RADIUS = 0.03, MAST_ARM_RADIUS = 0.085;

// Where heroes can hang from the helicopter, one each, so this is also how many it carries. `at`: the middle of
// the bar, metres from the hull's origin (nose +Z, left +X). `yaw`: the way he faces, from the nose toward the left.
// `style`: how he hangs there (barHang.js).
export const HELI_SPOTS = [
  { name: 'nose bar', at: [0, -1.53, 1.0], yaw: 0, style: 'hang' },
  { name: 'left rail', at: [1.42, -1.5, -0.2], yaw: Math.PI / 2, style: 'lean' },
  { name: 'right rail', at: [-1.42, -1.5, -0.2], yaw: -Math.PI / 2, style: 'lean' },
  { name: 'rear bar', at: [0, -1.53, -1.45], yaw: Math.PI, style: 'tuck' },
  { name: 'tail bar', at: [0, -0.55, -4.75], yaw: 0, style: 'stream' },
];

// The player stands in the footwell. The seated pose moves the hips back
// onto the bench while the collision body stays clear of the carved ends.
export const PEW_ROWS = Array.from({ length: 10 }, (_, i) => 9 - i * 2.9);
export function nearbyPew(p) {
  if (!isInSanctuary(p) || Math.abs(p.y - 1.38) > .06) return null;
  const x = Math.abs(p.x);
  if (x > 8.65) return null;
  for (const z of PEW_ROWS) {
    const front = z - p.z;
    // From the aisle, keep the hint steady between successive rows.
    if (x < 2 || x > 8) {
      if (front >= -1.05 && front <= 1.85) return z;
    } else if (front >= .75 && front <= 1.85) return z;
  }
  return null;
}
