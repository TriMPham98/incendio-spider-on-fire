// The two-handed point: which way to stand between two targets, and which hand takes which.
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const OPPOSITE = 2.6;    // rad between the targets: past this either side will do, so keep the one we face
const SWAP_MARGIN = 0.2; // rad the targets must have crossed before the hands trade them

const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

/** The yaw that puts `a` and `b` evenly to either side. `facing` settles targets that are nearly opposite. */
export function pointYaw(from, a, b, facing) {
  const ya = yawTo(from, a);
  if (!b) return ya;
  const apart = wrap(yawTo(from, b) - ya);
  const mid = ya + apart / 2;
  return Math.abs(apart) > OPPOSITE && Math.cos(mid - facing) < 0 ? mid + Math.PI : mid;
}

/** True when the right hand's target has moved clearly to the left of the left hand's. */
export function handsCrossed(from, right, left, facing) {
  const yaw = pointYaw(from, right, left, facing);
  return wrap(yawTo(from, right) - yaw) - wrap(yawTo(from, left) - yaw) > SWAP_MARGIN; // + yaw is the hero's left
}
