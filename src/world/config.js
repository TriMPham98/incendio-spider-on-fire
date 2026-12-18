// Shared world layout. All teams read from here; change only by agreement.
// Units are meters. +X is east, -Z is north. Y is up.
export const WORLD = {
  // Playable land (Brooklyn) spans this rectangle.
  land: { minX: -300, maxX: 600, minZ: -600, maxZ: 600 },
  // East River: everything west of the waterfront is water at y = 0.
  waterfrontX: -300,      // land edge; water for x < this
  waterLevel: -2,         // water surface height
  riverFarX: -900,        // Manhattan shore (skyline silhouette lives past here)
  // Street grid
  blockSize: 60,          // building block footprint (square)
  streetWidth: 16,        // road + sidewalks between blocks
  // Waterfront park strip along the river (no buildings): x in [waterfrontX, waterfrontX + parkWidth]
  parkWidth: 50,
  // Bridge (environment team): lands at the waterfront at z = bridgeZ, runs west over the river.
  bridgeZ: 0,
  bridgeDeckHeight: 40,
  // Player spawn
  spawn: { x: -220, y: 2, z: 30 },
};
