import * as THREE from 'three';
import { GRAVITY } from './physics.js';
import { isInSanctuary } from '../world/config.js';
import { WEB_SEGMENTS, createWebStrand, createWebSplatPool, createDetachedWebPool } from './webVisuals.js';

// Ground slingshot, registered into player.abilities.
//   Hold G   : a web to a wall on either side of where the camera looks.
//   S / W    : walk back to load them, or forward to ease off.
//   Let go   : fly where the camera looks. Barely loaded, the webs are just dropped.

export const SLING = {
  REACH: 38,            // m, longest web
  NEAR: 5,              // m, shortest web
  TURNS: [0.7, 0.95, 0.5, 1.2, 1.45], // rad to either side of straight ahead tried for a wall, best first
  RISES: [0.42, 0.2],   // rad upward tried for each of them
  HAND_Y: 1.35,         // m above the feet the webs are held at
  PULL: 5,              // m walked back for a full load
  BACK: 5.5, BACK_FULL: 1.6, // m/s walking back, slack and nearly full
  EASE: 4,              // m/s walking forward again
  GRIP: 12,             // 1/s: how quickly the feet get to that pace
  MIN_LOAD: 0.12,       // share of a full load below which letting go only drops the webs
  SPEED_MIN: 15, SPEED_MAX: 36, // m/s off the ground
  LIFT: 0.8,            // rad above the camera's look the shot goes
  ELEV_MIN: 0.6, ELEV_MAX: 1.15, // rad
  AIM: 0.6,             // rad the shot may be turned from where the webs were set
};

const S = WEB_SEGMENTS;

export function createSlingshot({ scene, grid, audio, resources, hands, getCharId, canStart, onLaunch }) {
  const P = SLING;
  const strands = [createWebStrand(scene, { segs: S }), createWebStrand(scene, { segs: S })];
  const splats = createWebSplatPool(scene, 2, grid);
  const loose = createDetachedWebPool(scene, 2, S, grid);
  const paths = strands.map(() => Array.from({ length: S + 1 }, () => new THREE.Vector3()));
  // 0 is the model's right hand and the wall on the right, as with the air slingshot
  const anchors = [new THREE.Vector3(), new THREE.Vector3()];
  const normals = [new THREE.Vector3(), new THREE.Vector3()];
  const splatIds = [-1, -1], lengths = [0, 0];
  const from = new THREE.Vector3(), dir = new THREE.Vector3(), start = new THREE.Vector3();
  let active = false, held = false, load = 0, time = 0, yaw = 0, launchVel = null;

  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  function findWall(pos, heading, side, i) {
    from.set(pos.x, pos.y + P.HAND_Y, pos.z);
    for (const rise of P.RISES) for (const turn of P.TURNS) {
      const a = heading - side * turn; // a larger heading is further left
      dir.set(Math.sin(a) * Math.cos(rise), Math.sin(rise), Math.cos(a) * Math.cos(rise));
      const hit = grid.raycast(from, dir, P.REACH);
      if (!hit || hit.distance < P.NEAR || Math.abs(hit.normal.y) > 0.5 || hit.box?.vehicle || isInSanctuary(hit.point)) continue;
      normals[i].copy(hit.normal);
      anchors[i].copy(hit.point).addScaledVector(hit.normal, 0.025);
      return true;
    }
    return false;
  }

  /** True while neither web runs through a wall with the body at x, z. */
  function clear(x, y, z) {
    from.set(x, y + P.HAND_Y, z);
    for (const a of anchors) {
      dir.subVectors(a, from);
      const d = dir.length();
      if (grid.raycast(from, dir.divideScalar(d), d - 0.1)) return false;
    }
    return true;
  }

  function begin(ctx) {
    const heading = ctx.yaw + Math.PI;
    if (!findWall(ctx.pos, heading, 1, 0) || !findWall(ctx.pos, heading, -1, 1)) {
      audio?.miss?.(getCharId(), {});
      return;
    }
    if (resources && !resources.trySpendZip(0)) return;
    active = true;
    load = time = 0;
    yaw = heading;
    start.copy(ctx.pos);
    ctx.vel.x = ctx.vel.z = 0;
    for (let i = 0; i < 2; i++) {
      splatIds[i] = splats.spawn(anchors[i], normals[i], { charId: getCharId(), scale: 0.95, life: 3, pinned: true });
    }
    audio?.fire?.(getCharId(), 0, { zip: true, dist: start.distanceTo(anchors[0]), side: 0, latchTime: 0.1, anchor: anchors[0] });
  }

  function end(vel) {
    if (!active) return;
    active = false;
    for (let i = 0; i < 2; i++) {
      if (splatIds[i] >= 0) splats.unpin(splatIds[i]);
      splatIds[i] = -1;
      if (lengths[i] > 0.5) loose.spawn(paths[i], vel, { charId: getCharId(), length: lengths[i], dur: 0.5 });
      lengths[i] = 0;
      strands[i].setVisible(false);
    }
  }

  function launch(ctx) {
    const turn = THREE.MathUtils.clamp(wrap(ctx.yaw + Math.PI - yaw), -P.AIM, P.AIM);
    const a = yaw + turn, elev = THREE.MathUtils.clamp(P.LIFT - ctx.pitch, P.ELEV_MIN, P.ELEV_MAX);
    const speed = P.SPEED_MIN + (P.SPEED_MAX - P.SPEED_MIN) * load;
    ctx.vel.set(Math.sin(a) * Math.cos(elev), Math.sin(elev), Math.cos(a) * Math.cos(elev)).multiplyScalar(speed);
    end(ctx.vel);
    audio?.release?.(getCharId(), load, speed, 0, true);
    onLaunch?.(load);
  }

  return {
    name: 'slingshot',
    // Returns true while it drives movement.
    update(ctx, dt) {
      const down = !!ctx.keys.KeyG, pressed = down && !held;
      held = down;
      if (!active) {
        if (pressed && canStart()) begin(ctx);
        if (!active) return false;
      }
      if (dt <= 0) return true;
      time += dt;
      const { pos, vel } = ctx;
      if (!canStart()) { end(vel); return false; } // hit, thrown off the edge, or another move took over
      if (!down) {
        if (load < P.MIN_LOAD) { end(vel); return false; }
        launch(ctx);
        ctx.moveBody(vel.x * dt, vel.y * dt, vel.z * dt);
        return true;
      }
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const back = (ctx.keys.KeyS ? 1 : 0) - (ctx.keys.KeyW ? 1 : 0);
      const want = back > 0 ? (load < 1 ? P.BACK + (P.BACK_FULL - P.BACK) * load : 0) : back < 0 && load > 0 ? -P.EASE : 0;
      const pace = -(vel.x * fx + vel.z * fz);
      let next = pace + (want - pace) * (1 - Math.exp(-P.GRIP * dt));
      const pulled = -((pos.x - start.x) * fx + (pos.z - start.z) * fz);
      next = Math.min(next, (P.PULL - pulled) / dt); // no further than a full load
      if (next < 0) next = Math.max(next, -Math.max(0, pulled) / dt);
      if (!clear(pos.x - fx * next * dt, pos.y, pos.z - fz * next * dt)) next = 0;
      vel.x = -fx * next; vel.z = -fz * next;
      vel.y -= GRAVITY * dt;
      ctx.moveBody(vel.x * dt, vel.y * dt, vel.z * dt);
      load = THREE.MathUtils.clamp(-((pos.x - start.x) * fx + (pos.z - start.z) * fz) / P.PULL, 0, 1);
      return true;
    },
    render(dt) {
      splats.update(dt);
      loose.update(dt);
      if (!active) return;
      const extend = Math.min(1, time / 0.1), taut = 0.6 + 0.4 * load;
      for (let i = 0; i < 2; i++) {
        const path = paths[i];
        hands[i].getWorldPosition(from);
        const span = from.distanceTo(anchors[i]) * extend;
        for (let k = 0; k <= S; k++) {
          const t = k / S;
          path[k].lerpVectors(from, anchors[i], t * extend);
          path[k].y -= 0.5 * (1 - taut) * 4 * t * (1 - t);
          // loaded webs hum
          path[k].y += Math.sin(Math.PI * t) * Math.sin(time * 70 + i) * 0.012 * load;
        }
        lengths[i] = Math.max(0.5, span);
        strands[i].update({
          pts: path, length: lengths[i], extend, tension: taut, sheenBoost: load * load,
          time, charId: getCharId(), anchorNormal: normals[i], seed: 2.3 + i * 3.1,
        });
      }
    },
    /** Drop the webs without a shot. */
    cancel(vel) { end(vel); },
    get active() { return active; },
    get load() { return load; },
    get facing() { return yaw; },
    get anchors() { return anchors; },
  };
}
