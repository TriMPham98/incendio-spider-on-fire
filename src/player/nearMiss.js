// Watches traffic for close calls: a moving car about to pass, then one that just has.
// Works in the car's own frame, so standing still while a cab brushes by counts as well.

const REACH = 1.5; // m of daylight between hero and bodywork that still counts as close
const WARN = 0.5; // s ahead of the pass at which the spider-sense fires
const MIN_SPEED = 8; // m/s relative speed, below which nobody's hair stands on end
const TOUCH = 0.45; // m, just over the hero's own radius: any closer was a bump
const COOLDOWN = 6; // s before the same car counts again

const gapTo = (box, x, z) =>
  Math.hypot(Math.max(box.min.x - x, 0, x - box.max.x), Math.max(box.min.z - z, 0, z - box.max.z));

export function createNearMiss({ pos, vel, cars, onWarn, onPass }) {
  const recent = new Map(); // car -> time it last counted
  let time = 0;
  let tracked = null;
  let closest = Infinity;

  return {
    /** `enabled` is false while riding or vaulting a car, when touching one is the point. */
    update(dt, enabled = true) {
      time += dt;
      if (!enabled) { tracked = null; return; }
      if (tracked) {
        const gap = gapTo(tracked.roof, pos.x, pos.z);
        const above = pos.y > tracked.roof.max.y + REACH;
        if (gap < TOUCH && pos.y < tracked.roof.max.y) { tracked = null; return; } // hit, not missed
        if (gap < closest) closest = gap;
        else if (gap > closest + 0.4) {
          const passed = tracked;
          tracked = null;
          if (closest < REACH && !above) onPass?.(passed, closest);
        }
        return;
      }
      for (const car of cars) {
        if (!car.moving || car.hidden || !car.roof) continue;
        const box = car.roof;
        if (pos.y > box.max.y + REACH) continue;
        const dx = car.x - pos.x, dz = car.z - pos.z;
        if (dx * dx + dz * dz > 900 || time - (recent.get(car) ?? -COOLDOWN) < COOLDOWN) continue;
        const along = car.speed * car.dir;
        const vx = vel.x - (car.vx ?? (car.axis === 'x' ? along : 0));
        const vz = vel.z - (car.vz ?? (car.axis === 'z' ? along : 0));
        const v2 = vx * vx + vz * vz;
        if (v2 < MIN_SPEED * MIN_SPEED) continue;
        const t = (dx * vx + dz * vz) / v2; // closest approach to the car's centre
        if (t <= 0 || t > WARN || gapTo(box, pos.x + vx * t, pos.z + vz * t) > REACH) continue;
        recent.set(car, time);
        tracked = car;
        closest = Infinity;
        onWarn?.(car);
        return;
      }
    },
  };
}
