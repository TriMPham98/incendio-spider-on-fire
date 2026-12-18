// Shared world layout for the compact Times Square arena.
// Units are meters. +X is east, -Z is north (default camera forward). Y is up.
export const WORLD = {
  // Compact, manageable Midtown Times Square block (~232m x 256m playable arena).
  land: { minX: -116, maxX: 116, minZ: -128, maxZ: 128 },
  // Central Times Square Bowtie pedestrian & avenue canyon bounds.
  bowtie: { minX: -26, maxX: 26, minZ: -112, maxZ: 112 },
  // Cross streets (E-W corridors).
  crossStreets: [
    { z0: -44, z1: -30, name: 'W 43rd St' },
    { z0: 30, z1: 44, name: 'W 46th St' },
  ],
  // Outer perimeter avenues (N-S corridors).
  sideAvenues: [
    { x0: -112, x1: -92 },
    { x0: 92, x1: 112 },
  ],
  // Player spawn: center of Times Square pedestrian plaza facing One Times Square (-Z).
  spawn: { x: 0, y: 0.25, z: 14 },
  // Populated by city.js for the tactical mini-map radar: { x0, z0, x1, z1, h, kind }
  mapFootprints: [],
};
