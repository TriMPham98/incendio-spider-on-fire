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
  spawn: blocks[0].spawn,
  mapFootprints: [],
};
