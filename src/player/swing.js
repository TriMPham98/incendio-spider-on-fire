import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Ember tether swing ability. Registered into player.abilities.
// Hold LMB or E in the air to fire; W pump, A/D steer, Space / release to let go.
// ---------------------------------------------------------------------------

export const SWING = {
  MAX_RAY: 90,          // camera-center raycast range (m)
  AUTO_RANGE: 70,       // auto-anchor search radius (m)
  AUTO_MIN_RISE: 8,     // anchor must be this far above the player (m)
  RAY_MIN_RISE: 4,      // camera-ray hits must be this far above the player (m)
  ROPE_SHORTEN: 0.92,   // rope length = distance * this at attach
  MIN_ROPE: 7,
  REEL_SPEED: 2.5,      // m/s the rope keeps pulling in
  GRAVITY: 24,
  PUMP: 22,             // m/s^2 forward pump while holding W
  STEER: 12,            // m/s^2 sideways with A/D
  SPEED_CAP: 60,        // m/s
  HOP_V: 7.5,           // hop speed when firing from the ground
  RELEASE_UP: 5,        // m/s up boost on release
  RELEASE_FWD: 4,       // m/s forward boost on release
  BODY_HEIGHT: 1.3,     // rope pulls on the body at this height above the feet
  FIRE_TIME: 0.1,       // seconds for the tether to shoot out
};

function rayBox(o, d, b, maxT) {
  let tmin = 0, tmax = maxT;
  for (const a of ['x', 'y', 'z']) {
    if (Math.abs(d[a]) < 1e-8) {
      if (o[a] < b.min[a] || o[a] > b.max[a]) return null;
    } else {
      let t1 = (b.min[a] - o[a]) / d[a];
      let t2 = (b.max[a] - o[a]) / d[a];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin > 0 ? tmin : null; // ignore boxes containing the origin
}

export function createSwing(scene, domElement, camera, gauntlet) {
  let mouseDown = false;
  let prevFire = false;
  let prevSpace = false;
  let attached = false;
  let hopWait = 0;
  let attemptCd = 0;
  let ropeLen = 0;
  let extend = 0;
  let time = 0;
  const anchor = new THREE.Vector3();

  // ---- input
  const onDown = (e) => {
    if (e.button === 0 && document.pointerLockElement === domElement) mouseDown = true;
  };
  const onUp = (e) => { if (e.button === 0) mouseDown = false; };
  window.addEventListener('mousedown', onDown);
  window.addEventListener('mouseup', onUp);
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== domElement) mouseDown = false;
  });
  window.addEventListener('blur', () => { mouseDown = false; });

  // ---- visuals
  const ropeMat = new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0.95, toneMapped: false });
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xff5a00, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false,
  });
  const core = new THREE.Mesh(new THREE.BufferGeometry(), ropeMat);
  const glow = new THREE.Mesh(new THREE.BufferGeometry(), glowMat);
  core.frustumCulled = glow.frustumCulled = false;
  core.visible = glow.visible = false;
  scene.add(core, glow);

  const anchorGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.9, toneMapped: false }),
  );
  anchorGlow.visible = false;
  scene.add(anchorGlow);

  // anchor burst particles
  const N = 48;
  const bp = new Float32Array(N * 3), bc = new Float32Array(N * 3), bv = new Float32Array(N * 3), bl = new Float32Array(N);
  for (let i = 0; i < N; i++) bp[i * 3 + 1] = -1000;
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  bg.setAttribute('color', new THREE.BufferAttribute(bc, 3));
  const burst = new THREE.Points(bg, new THREE.PointsMaterial({
    size: 0.3, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  burst.frustumCulled = false;
  scene.add(burst);
  let burstCursor = 0;
  function emitBurst(p) {
    for (let k = 0; k < 24; k++) {
      const i = burstCursor++ % N;
      bp[i * 3] = p.x; bp[i * 3 + 1] = p.y; bp[i * 3 + 2] = p.z;
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize()
        .multiplyScalar(2 + Math.random() * 6);
      bv[i * 3] = v.x; bv[i * 3 + 1] = v.y; bv[i * 3 + 2] = v.z;
      bl[i] = 0.5 + Math.random() * 0.4;
    }
  }

  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
  const _start = new THREE.Vector3(), _end = new THREE.Vector3();
  const _fwd = new THREE.Vector3(), _rgt = new THREE.Vector3(), _hand = new THREE.Vector3();

  // ---- anchor selection
  function pickAnchor(ctx) {
    const { pos, vel, colliders } = ctx;
    // 1) camera center ray
    camera.getWorldDirection(_fwd);
    let best = null, bestT = SWING.MAX_RAY;
    for (const b of colliders) {
      const t = rayBox(camera.position, _fwd, b, SWING.MAX_RAY + 12);
      if (t !== null && t < bestT + 12) {
        _a.copy(camera.position).addScaledVector(_fwd, t);
        const d = _a.distanceTo(pos);
        if (d <= SWING.MAX_RAY && d >= SWING.MIN_ROPE && _a.y > pos.y + SWING.RAY_MIN_RISE &&
            (best === null || t < bestT)) {
          best = _a.clone();
          bestT = t;
        }
      }
    }
    if (best) return best;

    // 2) auto: top edge/corner of a nearby building, ahead and above
    const ahead = new THREE.Vector3(_fwd.x, 0, _fwd.z);
    if (ahead.lengthSq() < 1e-4) ahead.set(0, 0, -1);
    ahead.normalize();
    if (Math.hypot(vel.x, vel.z) > 3) {
      ahead.multiplyScalar(0.4).add(_a.set(vel.x, 0, vel.z).normalize().multiplyScalar(0.6)).normalize();
    }
    let bestScore = -Infinity;
    const probe = _b.copy(pos).addScaledVector(ahead, 35);
    for (const b of colliders) {
      const y = b.max.y;
      if (y - pos.y < SWING.AUTO_MIN_RISE) continue;
      const cx = THREE.MathUtils.clamp(probe.x, b.min.x, b.max.x);
      const cz = THREE.MathUtils.clamp(probe.z, b.min.z, b.max.z);
      const dx = cx - pos.x, dz = cz - pos.z, dy = y - pos.y;
      const hd = Math.hypot(dx, dz);
      if (hd < 6 || Math.hypot(hd, dy) > SWING.AUTO_RANGE) continue;
      const dot = (dx * ahead.x + dz * ahead.z) / hd;
      if (dot < 0.3) continue;
      const score = dot * 40 - Math.abs(hd - 35) * 0.5 - Math.max(0, dy - 45) * 0.3;
      if (score > bestScore) { bestScore = score; best = _c.set(cx, y + 0.3, cz); }
    }
    return best ? best.clone() : null;
  }

  function attach(ctx, p) {
    anchor.copy(p);
    _hand.copy(ctx.pos); _hand.y += SWING.BODY_HEIGHT;
    ropeLen = Math.max(SWING.MIN_ROPE, _hand.distanceTo(anchor) * SWING.ROPE_SHORTEN);
    attached = true;
    extend = 0;
    anchorGlow.position.copy(anchor);
    emitBurst(anchor);
    if (ctx.climbing) ctx.stopClimb();
  }

  function release(ctx, boost) {
    attached = false;
    core.visible = glow.visible = anchorGlow.visible = false;
    if (boost) {
      const h = Math.hypot(ctx.vel.x, ctx.vel.z);
      if (h > 0.5) {
        ctx.vel.x += (ctx.vel.x / h) * SWING.RELEASE_FWD;
        ctx.vel.z += (ctx.vel.z / h) * SWING.RELEASE_FWD;
      }
      ctx.vel.y += SWING.RELEASE_UP;
      const s = ctx.vel.length();
      if (s > SWING.SPEED_CAP) ctx.vel.multiplyScalar(SWING.SPEED_CAP / s);
    }
  }

  // ---- physics (called by player.abilities.update). Returns true while swinging.
  function update(ctx, dt) {
    const keys = ctx.keys;
    const fire = !!(keys.KeyE || mouseDown);
    const pressed = fire && !prevFire;
    const released = !fire && prevFire;
    prevFire = fire;
    const spacePressed = !!keys.Space && !prevSpace;
    prevSpace = !!keys.Space;

    if (!attached) {
      hopWait = Math.max(0, hopWait - dt);
      attemptCd -= dt;
      if (fire) {
        if (ctx.grounded && !ctx.climbing) {
          if (pressed) { ctx.vel.y = SWING.HOP_V; hopWait = 0.12; }
        } else if (hopWait <= 0 && attemptCd <= 0) {
          const p = pickAnchor(ctx);
          if (p) attach(ctx, p);
          else attemptCd = 0.15;
        }
      }
      if (!attached) return false;
    }

    // --- swinging
    if (released || spacePressed) { release(ctx, true); return false; }

    const { pos, vel } = ctx;
    vel.y -= SWING.GRAVITY * dt;

    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-4) _fwd.set(0, 0, -1);
    _fwd.normalize();
    _rgt.set(-_fwd.z, 0, _fwd.x);

    const speed = vel.length();
    const fz = (keys.KeyW ? 1 : 0);
    const lat = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    if (fz) { // pump along current travel direction (camera forward if nearly still)
      _a.set(vel.x, 0, vel.z);
      if (_a.lengthSq() < 4) _a.copy(_fwd); else _a.normalize();
      const k = SWING.PUMP * Math.max(0, 1 - speed / SWING.SPEED_CAP) * dt;
      vel.addScaledVector(_a, k);
    }
    if (lat) vel.addScaledVector(_rgt, lat * SWING.STEER * dt);

    ropeLen = Math.max(SWING.MIN_ROPE, ropeLen - SWING.REEL_SPEED * dt);

    // integrate with rope constraint
    _hand.copy(pos); _hand.y += SWING.BODY_HEIGHT;
    _a.copy(vel).multiplyScalar(dt); // desired delta
    _b.copy(_hand).add(_a).sub(anchor);
    if (_b.length() > ropeLen) {
      _b.setLength(ropeLen);
      _a.copy(anchor).add(_b).sub(_hand);
    }
    ctx.moveBody(_a.x, _a.y, _a.z); // collides with buildings, kills inward velocity

    // remove outward radial velocity
    _hand.copy(pos); _hand.y += SWING.BODY_HEIGHT;
    _b.copy(_hand).sub(anchor);
    const dist = _b.length();
    if (dist > 1e-3) {
      _b.divideScalar(dist);
      const out = vel.dot(_b);
      if (out > 0 && dist >= ropeLen - 0.1) vel.addScaledVector(_b, -out);
    }
    const s = vel.length();
    if (s > SWING.SPEED_CAP) vel.multiplyScalar(SWING.SPEED_CAP / s);

    // landed, or swung up past the anchor: let go
    if (ctx.grounded && vel.y <= 0.5) { release(ctx, false); return false; }
    if (_hand.y > anchor.y + 1.5 || dist < 2.5) { release(ctx, true); return false; }
    return true;
  }

  // ---- visuals (call after the rig's world matrices are updated)
  const _pts = [];
  for (let i = 0; i <= 14; i++) _pts.push(new THREE.Vector3());
  function render(dt, playerPos) {
    time += dt;
    // burst
    for (let i = 0; i < N; i++) {
      if (bl[i] <= 0) { bc[i * 3] = bc[i * 3 + 1] = bc[i * 3 + 2] = 0; continue; }
      bl[i] -= dt;
      bv[i * 3 + 1] -= 9 * dt;
      bp[i * 3] += bv[i * 3] * dt; bp[i * 3 + 1] += bv[i * 3 + 1] * dt; bp[i * 3 + 2] += bv[i * 3 + 2] * dt;
      const f = Math.max(0, bl[i] / 0.7);
      bc[i * 3] = f; bc[i * 3 + 1] = f * f * 0.6; bc[i * 3 + 2] = 0;
    }
    bg.attributes.position.needsUpdate = true;
    bg.attributes.color.needsUpdate = true;

    if (!attached) return;
    extend = Math.min(1, extend + dt / SWING.FIRE_TIME);
    gauntlet.getWorldPosition(_start);
    _end.copy(_start).lerp(anchor, extend);
    const dist = _start.distanceTo(anchor);
    const slack = Math.max(0, ropeLen - dist) / Math.max(ropeLen, 1);
    const sag = Math.min(2.5, 0.2 + slack * ropeLen * 0.6);
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      _pts[i].lerpVectors(_start, _end, t);
      _pts[i].y -= sag * 4 * t * (1 - t) * extend;
      const w = Math.sin(Math.PI * t) * 0.05;
      _pts[i].x += Math.sin(time * 31 + i * 1.7) * w;
      _pts[i].z += Math.cos(time * 27 + i * 2.1) * w;
    }
    const curve = new THREE.CatmullRomCurve3(_pts.map((p) => p.clone()));
    const flick = 0.85 + Math.sin(time * 40) * 0.15;
    core.geometry.dispose(); glow.geometry.dispose();
    core.geometry = new THREE.TubeGeometry(curve, 14, 0.035, 5, false);
    glow.geometry = new THREE.TubeGeometry(curve, 14, 0.1 * flick, 6, false);
    core.visible = glow.visible = true;
    anchorGlow.visible = extend >= 1;
    anchorGlow.scale.setScalar(0.8 + Math.sin(time * 25) * 0.2);
  }

  return {
    name: 'emberTether',
    update,
    render,
    get active() { return attached; },
    get ropeLen() { return ropeLen; },
  };
}
