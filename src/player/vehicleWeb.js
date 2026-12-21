import { Ray, Vector3 } from 'three';
import { isInSanctuary } from '../world/config.js';

const ray = new Ray(), point = new Vector3(), origin = new Vector3(), dir = new Vector3();

export function aimCar(ctx, camera, grid) {
  if (!ctx.trafficCars?.length) return null;
  ray.origin.copy(camera.position);
  camera.getWorldDirection(ray.direction);
  let best = grid.raycast(ray.origin, ray.direction, 70)?.distance ?? 70;
  let car = null;
  for (const c of ctx.trafficCars) {
    if (!c.roof || c.hidden || !ray.intersectBox(c.roof, point)) continue;
    const d = point.distanceTo(ray.origin);
    if (d >= best || point.distanceTo(ctx.pos) < 2.4) continue;
    car = c;
    best = d;
  }
  if (!car) return null;
  origin.copy(ctx.pos).y += 1.2;
  dir.set(car.x, car.roof.max.y, car.z).sub(origin);
  const range = dir.length();
  if (range > 60 || range < 3 || grid.raycast(origin, dir.normalize(), range - .1)) return null;
  return car;
}

// Find the nearest visible facade above street furniture. Spend fluid only after a valid hit.
export function pinCar(car, grid, resources) {
  if (!car || car.tied > 0) return false;
  origin.set(car.x, car.roof.max.y, car.z);
  let best = 42, anchor = null;
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    dir.set(Math.cos(a), .39, Math.sin(a)).normalize();
    const hit = grid.raycast(origin, dir, best);
    if (!hit || hit.box.max.y < 9 || hit.normal.y || isInSanctuary(hit.point)) continue;
    best = hit.distance;
    anchor = hit.point.clone();
  }
  if (!anchor || (resources && !resources.trySpendPull())) return false;
  car.webAnchor = anchor;
  car.tied = 6;
  car.flash = .72;
  return true;
}
