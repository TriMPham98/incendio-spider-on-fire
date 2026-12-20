import { Vector3, MathUtils } from 'three';
import { BAR_RADIUS } from './hero.js';

const SETTLE = 0.28; // s for the body to come to rest under the bar
const LEAP = 20, LEAP_UP = 4.5; // m/s on top of the helicopter's own: out past the nose, not up through the cabin
const BODY = 1.8; // m, feet to head
const ROTOR_DIP = 1.1; // m the tilted disc reaches below its hub, and a little to spare
export const HANG_DROP = 1 + BAR_RADIUS; // m from the bar down to the feet's origin

/** Hanging by both hands from the bar between the helicopter's skids. The helicopter owns the position. */
export function createHeliRide({ pos, vel, heli, jumpCtrl }) {
  const offset = new Vector3();
  const state = { grip: heli?.grip, weight: 0 };
  let active = false, time = 0, rides = 0;

  function start() {
    offset.copy(pos).sub(heli.grip);
    offset.y += HANG_DROP;
    active = true;
    time = 0;
    rides++;
    jumpCtrl.startContact('Sky ride');
    return true;
  }

  function stop() {
    active = false;
    state.weight = 0;
  }

  /** `dir`: level heading to leap along. Returns true on the frame `jump` lets go. */
  function step(dt, dir, jump) {
    if (jump) {
      stop();
      vel.copy(heli.vel).addScaledVector(dir, LEAP).setY(heli.vel.y + LEAP_UP);
      jumpCtrl.launchContact();
      return true;
    }
    time += dt;
    state.weight = MathUtils.smoothstep(time, 0, SETTLE);
    pos.copy(heli.grip).addScaledVector(offset, 1 - state.weight);
    pos.y -= HANG_DROP;
    vel.copy(heli.vel);
    return false;
  }

  /** Nobody goes up through the blades or comes down on them: everything from just under the disc upward is shut. */
  function keepBelow() {
    const { rotor, rotorRadius } = heli;
    const ceiling = rotor.y - ROTOR_DIP - BODY;
    if (active || pos.y <= ceiling) return;
    const dx = pos.x - rotor.x, dz = pos.z - rotor.z, out = Math.hypot(dx, dz), room = rotorRadius + 0.8;
    if (out >= room) return;
    if (pos.y - ceiling < 1.2) { // only the head is in it
      pos.y = ceiling;
      vel.y = Math.min(vel.y, heli.vel.y);
      return;
    }
    const nx = out > 0.01 ? dx / out : 1, nz = out > 0.01 ? dz / out : 0;
    pos.x = rotor.x + nx * room;
    pos.z = rotor.z + nz * room;
    const inward = (vel.x - heli.vel.x) * nx + (vel.z - heli.vel.z) * nz;
    if (inward < 0) { vel.x -= inward * nx; vel.z -= inward * nz; }
  }

  return { start, stop, step, keepBelow, state, get active() { return active; }, get rides() { return rides; }, get time() { return active ? time : 0; } };
}
