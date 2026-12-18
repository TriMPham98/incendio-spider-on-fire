import * as THREE from 'three';
import { WORLD } from '../world/config.js';
import { createSwing } from './swing.js';

// ---------------------------------------------------------------------------
// Incendio player: third-person controller, wall climbing, procedural hero model.
// Contract: createPlayer(scene, camera, domElement, { colliders }) -> { object, update(dt) }
// ---------------------------------------------------------------------------

const DEBUG_BOXES = false; // temp test boxes for developing without a city

const RADIUS = 0.4;
const HEIGHT = 1.8;
const WALK = 6;
const SPRINT = 12;
const JUMP_V = 9;
const GRAVITY = 26;
const STEP_UP = 0.55;
const CLIMB_SPEED = 4.5;
const EPS = 0.001;

const CAM_DIST = 7;
const CAM_MIN_DIST = 0.9;
const CAM_PITCH_MIN = -0.35;
const CAM_PITCH_MAX = 1.35;

const HUD_TEXT =
  'Click to capture mouse  |  WASD move  |  Shift sprint  |  Space jump  |  Walk into a wall to climb  |  Hold LMB / E in the air to fire an ember tether: W pump, A/D steer, Space or release to let go';

export function createPlayer(scene, camera, domElement, { colliders = [] } = {}) {
  if (DEBUG_BOXES) {
    colliders.push(
      new THREE.Box3(new THREE.Vector3(-200, 0, 0), new THREE.Vector3(-185, 30, 15)),
      new THREE.Box3(new THREE.Vector3(-180, 0, 40), new THREE.Vector3(-170, 3, 50)),
    );
  }

  const hud = document.getElementById('hud');
  if (hud) hud.textContent = HUD_TEXT;

  // ------------------------------------------------------------------ model
  const rig = buildHero();
  const root = new THREE.Group(); // world position = feet
  root.add(rig.group);
  scene.add(root);
  root.position.set(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z);

  const embers = buildEmbers(scene);

  // ------------------------------------------------------------------ state
  const pos = root.position;
  const vel = new THREE.Vector3(); // horizontal velocity in x/z, vertical in y
  let grounded = false;
  let climbing = false;
  let wallN = new THREE.Vector3();
  let wallBox = null;
  let noClimbTimer = 0;
  let facing = 0;
  let animT = 0;
  let time = 0;

  let yaw = 0.0; // camera yaw; spawn looks toward -Z (north)
  let pitch = 0.35;
  let camDist = CAM_DIST;
  const camTarget = new THREE.Vector3(pos.x, pos.y + 1.6, pos.z);

  const keys = {};
  let jumpQueued = false;

  // ------------------------------------------------------------------ input
  const onKeyDown = (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (!keys.Space) jumpQueued = true;
    }
    keys[e.code] = true;
  };
  const onKeyUp = (e) => { keys[e.code] = false; };
  const onBlur = () => { for (const k in keys) keys[k] = false; };
  const onMouseMove = (e) => {
    if (document.pointerLockElement !== domElement) return;
    yaw -= e.movementX * 0.0025;
    pitch = THREE.MathUtils.clamp(pitch + e.movementY * 0.0025, CAM_PITCH_MIN, CAM_PITCH_MAX);
  };
  domElement.addEventListener('click', () => {
    if (document.pointerLockElement !== domElement) domElement.requestPointerLock?.();
  });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('mousemove', onMouseMove);

  // ------------------------------------------------------------- abilities
  // HOOK for future web-swing / fire-tether. Register an object with
  // update(ctx, dt) -> boolean. Return true to take over movement this frame
  // (the controller then skips its own locomotion and gravity; the ability
  // writes ctx.pos / ctx.vel directly). ctx also exposes colliders & input.
  const abilities = {
    list: [], // e.g. { name: 'fireTether', update(ctx, dt) { ... return active; } }
    register(a) { this.list.push(a); },
    update(ctx, dt) {
      let active = false;
      for (const a of this.list) if (a.update?.(ctx, dt)) active = true;
      return active;
    },
  };
  const ctx = {
    pos, vel, colliders, keys, camera,
    get grounded() { return grounded; },
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    respawn,
    get climbing() { return climbing; },
    stopClimb() { climbing = false; },
    // collide-and-slide move used by abilities; returns true on horizontal wall contact
    moveBody(dx, dy, dz) {
      wallContact = false;
      moveAxis('x', dx);
      moveAxis('z', dz);
      moveY(dy);
      return wallContact;
    },
  };

  const swing = createSwing(scene, domElement, camera, rig.gauntlets[1]);
  abilities.register(swing);
  const baseFov = camera.fov;
  let speedSmooth = 0;

  // --------------------------------------------------------------- helpers
  function respawn() {
    pos.set(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z);
    vel.set(0, 0, 0);
    climbing = false;
    grounded = false;
  }

  function overlaps(b) {
    return (
      pos.x + RADIUS > b.min.x && pos.x - RADIUS < b.max.x &&
      pos.z + RADIUS > b.min.z && pos.z - RADIUS < b.max.z &&
      pos.y + HEIGHT > b.min.y && pos.y < b.max.y - 0.02
    );
  }

  function moveAxis(axis, d) {
    if (d === 0) return;
    pos[axis] += d;
    const min = axis;
    for (const b of colliders) {
      if (!overlaps(b)) continue;
      if (grounded && b.max.y - pos.y <= STEP_UP) { // curb / low ledge: step up
        pos.y = b.max.y;
        continue;
      }
      if (d > 0) {
        pos[axis] = b.min[min] - RADIUS - EPS;
        wallN.set(axis === 'x' ? -1 : 0, 0, axis === 'z' ? -1 : 0);
      } else {
        pos[axis] = b.max[min] + RADIUS + EPS;
        wallN.set(axis === 'x' ? 1 : 0, 0, axis === 'z' ? 1 : 0);
      }
      wallBox = b;
      wallContact = true;
      vel[axis] = 0;
    }
  }
  let wallContact = false;

  function moveY(dy) {
    const prevY = pos.y;
    pos.y += dy;
    grounded = false;
    for (const b of colliders) {
      if (!overlaps(b)) continue;
      if (prevY >= b.max.y - 0.05 || (dy <= 0 && prevY + HEIGHT > b.min.y + 0.05)) {
        pos.y = b.max.y; // land on top
        vel.y = 0;
        grounded = true;
      } else if (prevY + HEIGHT <= b.min.y + 0.05) {
        pos.y = b.min.y - HEIGHT; // bonk head
        if (vel.y > 0) vel.y = 0;
      }
    }
    if (pos.x >= WORLD.waterfrontX && pos.y <= 0) { // ground plane (land only)
      pos.y = 0;
      if (vel.y < 0) vel.y = 0;
      grounded = true;
    }
  }

  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _move = new THREE.Vector3();
  const _dir = new THREE.Vector3();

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
    return tmin;
  }

  // ---------------------------------------------------------------- update
  function update(dt) {
    time += dt;
    noClimbTimer = Math.max(0, noClimbTimer - dt);

    // camera-relative axes
    _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const fz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const rx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    _move.set(0, 0, 0).addScaledVector(_fwd, fz).addScaledVector(_right, rx);
    const hasInput = _move.lengthSq() > 0;
    if (hasInput) _move.normalize();
    const sprint = !!(keys.ShiftLeft || keys.ShiftRight);

    const jump = jumpQueued;
    jumpQueued = false;

    const abilityActive = abilities.update(ctx, dt);

    if (!abilityActive) {
      if (climbing) {
        updateClimb(dt, fz, rx, jump);
      } else {
        // horizontal locomotion
        const speed = sprint ? SPRINT : WALK;
        const tx = _move.x * speed, tz = _move.z * speed;
        if (grounded) {
          const accel = 14 * dt;
          vel.x += THREE.MathUtils.clamp(tx - vel.x, -accel * speed, accel * speed);
          vel.z += THREE.MathUtils.clamp(tz - vel.z, -accel * speed, accel * speed);
        } else {
          // mild air control that preserves momentum (e.g. after a swing release)
          const pre = Math.hypot(vel.x, vel.z);
          if (hasInput) {
            vel.x += _move.x * 14 * dt;
            vel.z += _move.z * 14 * dt;
          } else {
            const dr = Math.exp(-0.25 * dt);
            vel.x *= dr; vel.z *= dr;
          }
          const lim = Math.max(speed, pre);
          const now = Math.hypot(vel.x, vel.z);
          if (now > lim) { vel.x *= lim / now; vel.z *= lim / now; }
        }
        if (jump && grounded) { vel.y = JUMP_V; grounded = false; }
        vel.y -= GRAVITY * dt;
        if (vel.y < -60) vel.y = -60;

        wallContact = false;
        moveAxis('x', vel.x * dt);
        moveAxis('z', vel.z * dt);
        moveY(vel.y * dt);

        // start climbing: pushing into a wall
        if (wallContact && noClimbTimer === 0 && hasInput && wallBox &&
            _move.dot(wallN) < -0.35 && wallBox.max.y - pos.y > STEP_UP) {
          climbing = true;
          vel.set(0, 0, 0);
        }
      }
    }

    // world limits
    pos.x = THREE.MathUtils.clamp(pos.x, WORLD.riverFarX, WORLD.land.maxX);
    pos.z = THREE.MathUtils.clamp(pos.z, WORLD.land.minZ, WORLD.land.maxZ);
    if (pos.y > 600) { pos.y = 600; if (vel.y > 0) vel.y = 0; }
    if (pos.x < WORLD.waterfrontX && pos.y < -3) respawn(); // fell in the river
    if (pos.y < -60) respawn();

    // model facing + animation
    const hSpeed = Math.hypot(vel.x, vel.z);
    if (climbing) {
      facing = lerpAngle(facing, Math.atan2(-wallN.x, -wallN.z), 1 - Math.exp(-dt * 14));
    } else if (hSpeed > 0.5) {
      facing = lerpAngle(facing, Math.atan2(vel.x, vel.z), 1 - Math.exp(-dt * 12));
    }
    rig.group.rotation.y = facing;
    animate(rig, dt, { swinging: swing.active, hSpeed, grounded, climbing, climbVel: climbing ? vel.y : 0, sprint, time });
    root.updateMatrixWorld(true);
    swing.render(dt);
    embers.update(dt, rig.gauntlets, hSpeed, climbing || !grounded || swing.active);

    updateCamera(dt);
  }

  function updateClimb(dt, fz, rx, jump) {
    if (jump) { // leap off the wall
      climbing = false;
      noClimbTimer = 0.35;
      vel.set(wallN.x * 6, JUMP_V * 0.9, wallN.z * 6);
      return;
    }
    const up = fz; // W up, S down
    _dir.copy(_right).multiplyScalar(rx * 3);
    _dir.addScaledVector(wallN, -_dir.dot(wallN)); // slide along wall only
    _dir.addScaledVector(wallN, -0.5); // stay pressed into the wall

    wallContact = false;
    moveAxis('x', _dir.x * dt);
    moveAxis('z', _dir.z * dt);
    vel.set(0, up * CLIMB_SPEED, 0);
    moveY(vel.y * dt);

    if (!wallContact) { // slid off the wall edge
      climbing = false;
      noClimbTimer = 0.2;
      return;
    }
    if (up > 0 && wallBox && pos.y >= wallBox.max.y - 1.0) { // vault onto roof
      pos.y = wallBox.max.y;
      pos.addScaledVector(wallN, -(RADIUS + 0.45));
      vel.set(0, 0, 0);
      climbing = false;
      grounded = true;
      noClimbTimer = 0.3;
      return;
    }
    if (up < 0 && grounded) { climbing = false; noClimbTimer = 0.3; }
  }

  function updateCamera(dt) {
    const k = 1 - Math.exp(-dt * 12);
    camTarget.x += (pos.x - camTarget.x) * k;
    camTarget.y += (pos.y + 1.6 - camTarget.y) * k;
    camTarget.z += (pos.z - camTarget.z) * k;

    const cp = Math.cos(pitch);
    _dir.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp); // target -> camera

    // pull in when a collider blocks the view (ray from head to camera)
    speedSmooth += (vel.length() - speedSmooth) * (1 - Math.exp(-dt * 3));
    const sf = Math.min(speedSmooth / 60, 1);
    const fov = baseFov + sf * 20 + (swing.active ? 3 : 0);
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 6));
      camera.updateProjectionMatrix();
    }
    const camMax = CAM_DIST + sf * 5;
    let want = camMax;
    for (const b of colliders) {
      const t = rayBox(camTarget, _dir, b, camMax + 0.5);
      if (t !== null) want = Math.min(want, t - 0.35);
    }
    want = Math.max(CAM_MIN_DIST, want);
    if (want < camDist) camDist = want;
    else camDist += (want - camDist) * (1 - Math.exp(-dt * 3));

    camera.position.copy(camTarget).addScaledVector(_dir, camDist);
    if (camera.position.x >= WORLD.waterfrontX) camera.position.y = Math.max(camera.position.y, 0.4);
    camera.lookAt(camTarget.x, camTarget.y + 0.2, camTarget.z);
  }

  return { object: root, update, abilities, respawn };
}

function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
}

// ===========================================================================
// Hero model: soot-black suit, ember-orange emissive seams, amber visor strip.
// ===========================================================================
function buildHero() {
  const suit = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.65, metalness: 0.2 });
  const armor = new THREE.MeshStandardMaterial({ color: 0x24262d, roughness: 0.5, metalness: 0.4 });
  const ember = new THREE.MeshStandardMaterial({
    color: 0xff5a00, emissive: 0xff4a00, emissiveIntensity: 2.0, roughness: 0.4,
  });
  const amber = new THREE.MeshStandardMaterial({
    color: 0xffb020, emissive: 0xffa010, emissiveIntensity: 2.6, roughness: 0.3,
  });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.18, metalness: 0.6 });

  const group = new THREE.Group();
  const box = (w, h, d, mat, x = 0, y = 0, z = 0, parent) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // body pivot sits at hips so lean/breath is easy
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  group.add(hips);
  box(0.46, 0.22, 0.28, suit, 0, 0, 0, hips);
  box(0.48, 0.05, 0.3, ember, 0, 0.1, 0, hips); // belt seam

  const torso = new THREE.Group();
  torso.position.y = 0.12;
  hips.add(torso);
  box(0.56, 0.6, 0.3, suit, 0, 0.32, 0, torso);
  box(0.7, 0.16, 0.34, armor, 0, 0.58, 0, torso); // shoulders
  box(0.04, 0.5, 0.02, ember, 0, 0.32, 0.16, torso); // chest seam
  box(0.04, 0.5, 0.02, ember, 0, 0.32, -0.16, torso); // back seam
  box(0.2, 0.04, 0.02, ember, 0, 0.5, 0.16, torso);
  box(0.2, 0.04, 0.02, ember, 0, 0.24, 0.16, torso);

  // head (smooth visor helmet)
  const head = new THREE.Group();
  head.position.y = 0.78;
  torso.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), helmetMat);
  helmet.scale.set(1, 1.08, 1.05);
  helmet.position.y = 0.1;
  head.add(helmet);
  box(0.26, 0.05, 0.1, amber, 0, 0.12, 0.17, head); // horizontal visor strip
  box(0.12, 0.1, 0.12, suit, 0, -0.06, 0, head); // neck

  // arms: pivot at shoulder
  const makeArm = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(0.42 * side, 0.56, 0);
    torso.add(pivot);
    box(0.15, 0.34, 0.15, suit, 0, -0.17, 0, pivot);
    const fore = new THREE.Group();
    fore.position.y = -0.34;
    pivot.add(fore);
    box(0.13, 0.3, 0.13, suit, 0, -0.14, 0, fore);
    const gauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.2, 10), ember);
    gauntlet.position.y = -0.24;
    fore.add(gauntlet);
    box(0.12, 0.12, 0.12, armor, 0, -0.38, 0, fore); // fist
    box(0.03, 0.34, 0.03, ember, 0.06 * side, -0.17, 0, pivot); // arm seam
    return { pivot, fore, gauntlet };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // legs: pivot at hip
  const makeLeg = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(0.14 * side, -0.08, 0);
    hips.add(pivot);
    box(0.19, 0.42, 0.2, suit, 0, -0.21, 0, pivot);
    const shin = new THREE.Group();
    shin.position.y = -0.42;
    pivot.add(shin);
    box(0.16, 0.4, 0.17, suit, 0, -0.2, 0, shin);
    box(0.03, 0.8, 0.03, ember, 0.09 * side, -0.4, 0, pivot); // leg seam
    box(0.18, 0.1, 0.3, armor, 0, -0.43, 0.04, shin); // boot
    return { pivot, shin };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });

  return {
    group, hips, torso, head, armL, armR, legL, legR,
    gauntlets: [armL.gauntlet, armR.gauntlet],
    glowMats: [ember, amber],
  };
}

const damp = (cur, target, dt, rate = 14) => cur + (target - cur) * (1 - Math.exp(-dt * rate));

let phase = 0;
function animate(rig, dt, s) {
  const { armL, armR, legL, legR, torso, hips, head } = rig;
  const moving = s.hSpeed > 0.5;
  const amp = Math.min(s.hSpeed / 12, 1);
  phase += dt * (s.climbing ? 5 + Math.abs(s.climbVel) * 1.5 : 6 + s.hSpeed * 0.9);
  const sw = Math.sin(phase);

  let lLeg = 0, rLeg = 0, lKnee = 0, rKnee = 0, lArm = 0, rArm = 0, lFore = 0, rFore = 0;
  let lean = 0, bob = 0, armSplay = 0;

  if (s.swinging) {
    lArm = 0.7; rArm = -2.9; armSplay = 0.15;
    lFore = -0.3; rFore = -0.1;
    lLeg = -0.9; rLeg = 0.4; lKnee = 1.5; rKnee = 0.9;
    lean = 0.35;
  } else if (s.climbing) {
    const c = s.climbVel === 0 ? 0 : sw;
    lArm = -2.6 + c * 0.35; rArm = -2.6 - c * 0.35;
    lLeg = -0.5 - c * 0.5; rLeg = -0.5 + c * 0.5;
    lKnee = 0.9 + c * 0.4; rKnee = 0.9 - c * 0.4;
    lFore = 0.2; rFore = 0.2;
    armSplay = 0.2;
    lean = -0.12;
  } else if (!s.grounded) {
    lArm = -1.9; rArm = -1.3; armSplay = 0.4;
    lLeg = -0.7; rLeg = 0.35; lKnee = 1.0; rKnee = 0.2;
    lean = 0.1;
  } else if (moving) {
    const a = 0.6 + amp * 0.7;
    lLeg = sw * a; rLeg = -sw * a;
    lKnee = Math.max(0, -sw) * (0.8 + amp * 0.6); rKnee = Math.max(0, sw) * (0.8 + amp * 0.6);
    lArm = -sw * a * 0.9; rArm = sw * a * 0.9;
    lFore = -0.5 - amp * 0.7; rFore = -0.5 - amp * 0.7;
    lean = 0.08 + amp * 0.3;
    bob = Math.abs(Math.cos(phase)) * 0.06 * (1 + amp);
  } else {
    const br = Math.sin(s.time * 2.2);
    lArm = 0.04 * br; rArm = 0.04 * br; armSplay = 0.08 + 0.02 * br;
    lFore = -0.15; rFore = -0.15;
    bob = br * 0.008;
  }

  armL.pivot.rotation.x = damp(armL.pivot.rotation.x, lArm, dt);
  armR.pivot.rotation.x = damp(armR.pivot.rotation.x, rArm, dt);
  armL.pivot.rotation.z = damp(armL.pivot.rotation.z, armSplay, dt);
  armR.pivot.rotation.z = damp(armR.pivot.rotation.z, -armSplay, dt);
  armL.fore.rotation.x = damp(armL.fore.rotation.x, lFore, dt);
  armR.fore.rotation.x = damp(armR.fore.rotation.x, rFore, dt);
  legL.pivot.rotation.x = damp(legL.pivot.rotation.x, lLeg, dt);
  legR.pivot.rotation.x = damp(legR.pivot.rotation.x, rLeg, dt);
  legL.shin.rotation.x = damp(legL.shin.rotation.x, lKnee, dt);
  legR.shin.rotation.x = damp(legR.shin.rotation.x, rKnee, dt);
  torso.rotation.x = damp(torso.rotation.x, lean, dt, 10);
  torso.scale.y = 1 + Math.sin(s.time * 2.2) * 0.01;
  hips.position.y = 0.95 + bob;
  head.rotation.x = -lean * 0.5;

  const flick = 1.8 + Math.sin(s.time * 17) * 0.25 + Math.sin(s.time * 41) * 0.2;
  rig.glowMats[0].emissiveIntensity = flick;
  rig.glowMats[1].emissiveIntensity = 2.4 + Math.sin(s.time * 3) * 0.2;
}

// ===========================================================================
// Ember particles trailing from the gauntlets (world-space Points).
// ===========================================================================
function buildEmbers(scene) {
  const N = 80;
  const positions = new Float32Array(N * 3);
  const colors = new Float32Array(N * 3);
  const vels = new Float32Array(N * 3);
  const life = new Float32Array(N); // seconds remaining
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.14, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  for (let i = 0; i < N; i++) positions[i * 3 + 1] = -1000;

  let cursor = 0;
  let acc = 0;
  const wp = new THREE.Vector3();
  const MAXLIFE = 0.9;

  return {
    update(dt, gauntlets, hSpeed, active) {
      acc += dt * (14 + hSpeed * 2.5 + (active ? 10 : 0));
      while (acc >= 1) {
        acc -= 1;
        const g = gauntlets[cursor & 1];
        g.getWorldPosition(wp);
        const i = cursor % N;
        cursor++;
        positions[i * 3] = wp.x + (Math.random() - 0.5) * 0.1;
        positions[i * 3 + 1] = wp.y + (Math.random() - 0.5) * 0.1;
        positions[i * 3 + 2] = wp.z + (Math.random() - 0.5) * 0.1;
        vels[i * 3] = (Math.random() - 0.5) * 0.8;
        vels[i * 3 + 1] = 0.6 + Math.random() * 1.2;
        vels[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
        life[i] = MAXLIFE * (0.5 + Math.random() * 0.5);
      }
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) { colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = 0; continue; }
        life[i] -= dt;
        positions[i * 3] += vels[i * 3] * dt;
        positions[i * 3 + 1] += vels[i * 3 + 1] * dt;
        positions[i * 3 + 2] += vels[i * 3 + 2] * dt;
        vels[i * 3] += (Math.random() - 0.5) * 2 * dt;
        vels[i * 3 + 2] += (Math.random() - 0.5) * 2 * dt;
        const f = Math.max(0, life[i] / MAXLIFE);
        colors[i * 3] = f;
        colors[i * 3 + 1] = f * f * 0.5;
        colors[i * 3 + 2] = 0;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
  };
}
