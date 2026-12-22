// The part of a car that is as high as its collision box. The bonnet and the boot are lower, and whoever goes
// over it has to touch what is really there. Lengths as in fleet.js, before the car's own size: +Z is forward.
const CABINS = { suv: [-1.8, 1.1], sport: [-0.88, 0.6], bus: [-2.1, 2.1], truck: [-2.1, 2.1] };
const SALOON = [-1.03, 0.75];
const DECK = 0.86, HALF_WIDTH = 0.76;

/** Fills `box` with the cabin and returns how far the bonnet lies below the roof (m). */
export function carCabin(car, box) {
  const [back, front] = CABINS[car.kind] ?? SALOON, size = car.size ?? [1, 1, 1];
  const yaw = car.yaw ?? 0, fx = Math.sin(yaw), fz = Math.cos(yaw);
  const mid = (back + front) / 2 * size[2], half = (front - back) / 2 * size[2], wide = HALF_WIDTH * size[0];
  const x = car.x + fx * mid, z = car.z + fz * mid;
  const w = Math.abs(fx) * half + Math.abs(fz) * wide, d = Math.abs(fz) * half + Math.abs(fx) * wide;
  const top = 0.02 + 1.5 * size[1];
  box.min.set(x - w, 0, z - d);
  box.max.set(x + w, top, z + d);
  return front - back > 4 ? 0 : top - DECK * size[1];
}
