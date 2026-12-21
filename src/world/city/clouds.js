import * as THREE from 'three';

// Bake periodic value noise once. Two drifting samples share this single-channel
// texture, including the fine detail along the moonlit edges of the clouds.
export function cloudMap(random) {
  const size = 256;
  const field = new Float32Array(size * size);
  const smooth = t => t * t * (3 - 2 * t);
  for (let cells = 4, gain = 0.51; cells <= size; cells *= 2, gain *= 0.56) {
    const grid = Float32Array.from({ length: cells * cells }, () => random() - 0.5);
    for (let y = 0; y < size; y++) {
      const v = y * cells / size;
      const row = Math.floor(v) * cells;
      const next = (row + cells) % grid.length;
      const b = smooth(v % 1);
      for (let x = 0; x < size; x++) {
        const u = x * cells / size;
        const i = Math.floor(u), j = (i + 1) % cells;
        const a = smooth(u % 1);
        const top = grid[row + i] * (1 - a) + grid[row + j] * a;
        const bottom = grid[next + i] * (1 - a) + grid[next + j] * a;
        field[y * size + x] += gain * (top * (1 - b) + bottom * b);
      }
    }
  }
  const bytes = Uint8ClampedArray.from(field, n => 128 + n * 255);
  const map = new THREE.DataTexture(new Uint8Array(bytes.buffer), size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
