import * as THREE from 'three';
import { WORLD } from '../world/config.js';
import { createColliderGrid } from '../world/colliderGrid.js';
import { createSwing } from './swing.js';
import { createAudio } from './audio.js';
import { buildHero, buildEmbers, animate, lerpAngle, applyHeroPalette } from './hero.js';
import { createCharacterSkin } from './characterRig.js';
import { createAttackVfx } from './attackVfx.js';
import { createCombat } from './combat.js';
import { createJump } from './jump.js';

// ---------------------------------------------------------------------------
// Incendio player: third-person controller, wall climbing, ember-tether swing.
// Contract: createPlayer(scene, camera, domElement, { colliders }) -> { object, update(dt) }
// All collision / raycasts go through a uniform spatial hash (colliderGrid.js).
// Hot paths allocate nothing.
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
const MAX_SUBSTEP = 0.5; // m per collision substep (no tunnelling)
const MAX_CLEAR = 3.6; // deepest protrusion (sign, ledge, marquee) the climb steps out around
const CLEAR_SPEED = 6; // m/s sideways shimmy while stepping out around a protrusion
const REACH = 1.2; // how far past a protrusion the climb reaches back for the wall behind it

const CAM_DIST = 4.5; // third-person, over the right shoulder
const CAM_MIN_DIST = 0.9;
const CAM_HEIGHT = 1.55; // orbit pivot above the feet
const CAM_SHOULDER = 0.6; // pivot offset to the camera's right
const CAM_PITCH_MIN = -0.35;
const CAM_PITCH_MAX = 1.35;
const FLIP_TIME = 0.7;
const LINES = 36;
const BASE_MOUSE_SENS = 0.0025;

export function createPlayer(scene, camera, domElement, { colliders = [] } = {}) {
  if (DEBUG_BOXES) {
    colliders.push(
      new THREE.Box3(new THREE.Vector3(-200, 0, 0), new THREE.Vector3(-185, 30, 15)),
      new THREE.Box3(new THREE.Vector3(-180, 0, 40), new THREE.Vector3(-170, 3, 50)),
    );
  }
  const grid = createColliderGrid(colliders, 32);
  const near = []; // reused query buffer
  const qBox = new THREE.Box3();

  if (!camera.parent) scene.add(camera); // so camera-attached effects render

  // ------------------------------------------------------------------ model
  const rig = buildHero();
  const root = new THREE.Group(); // world position = feet
  root.add(rig.group);
  scene.add(root);
  root.position.set(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z);
  const embers = buildEmbers(scene);
  // the box rig is the pose source for the skinned character; it is only drawn
  // when no character is worn (or the model fails to load)
  const skin = createCharacterSkin(rig);

  const audio = createAudio();

  // ------------------------------------------------------------------ state
  const pos = root.position;
  const vel = new THREE.Vector3();
  let grounded = false;
  let climbing = false;
  const wallN = new THREE.Vector3();
  let wallBox = null;
  let wallContact = false;
  let ceilBox = null; // box the head bumped during the last moveBody
  let sideBox = null; // box hit sideways while climbing during the last moveBody
  const climbN = new THREE.Vector3(); // wall normal at the start of this climb step
  let clearLeft = 0; // metres still to shimmy outward along wallN around a protrusion
  let noClimbTimer = 0;
  let facing = 0;
  let time = 0;
  let impact = 0;
  let tilt = 0;
  let flipT = -1;
  let lastFlipAngle = 0;
  let lastSprint = false;
  const spawnOffset = { x: 0, y: 0, z: 0 };

  let yaw = 0.0;
  let pitch = 0.22;
  let camDist = CAM_DIST;
  const camTarget = new THREE.Vector3(pos.x, pos.y + CAM_HEIGHT, pos.z);
  const camPivot = new THREE.Vector3();
  const _camRight = new THREE.Vector3();
  let shoulder = CAM_SHOULDER;
  const lead = new THREE.Vector3();
  let speedSmooth = 0;
  let fovKick = 0, shake = 0, roll = 0, prevHeading = 0;
  let swingCamPull = 0, swingCamDrop = 0, swingCamSide = 0;
  let seenAttach = 0, seenFlip = 0, seenPerfect = 0;
  const baseFov = camera.fov;

  const keys = {};
  // easter-egg point pose: a world-space target to aim the arm at, or null
  const pointTarget = new THREE.Vector3();
  let pointTargetId = null;
  let pointWanted = false;
  let pointing = false;
  let jumpQueued = false;
  let inputEnabled = true;
  let mouseSensitivity = 1.0;

  function clearInputs() {
    for (const k in keys) keys[k] = false;
    jumpQueued = false;
  }

  function setInputEnabled(enabled) {
    inputEnabled = Boolean(enabled);
    if (!inputEnabled) clearInputs();
  }

  function setSensitivity(mult) {
    const val = Number(mult);
    if (Number.isFinite(val)) {
      mouseSensitivity = THREE.MathUtils.clamp(val, 0.25, 3.0);
    }
  }

  // ------------------------------------------------------------------ input
  const onKeyDown = (e) => {
    if (!inputEnabled) return;
    if (e.target?.matches?.('input, textarea')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!keys.Space) jumpQueued = true;
    }
    keys[e.code] = true;
  };
  const onKeyUp = (e) => { keys[e.code] = false; };
  const onBlur = () => { clearInputs(); };
  const onMouseMove = (e) => {
    if (!inputEnabled || document.pointerLockElement !== domElement) return;
    const step = BASE_MOUSE_SENS * mouseSensitivity;
    yaw -= e.movementX * step;
    pitch = THREE.MathUtils.clamp(pitch + e.movementY * step, CAM_PITCH_MIN, CAM_PITCH_MAX);
  };
  domElement.addEventListener('click', () => {
    if (!inputEnabled) return;
    if (document.pointerLockElement !== domElement) {
      try {
        const lock = domElement.requestPointerLock?.();
        if (lock && typeof lock.catch === 'function') lock.catch(() => {});
      } catch {}
    }
  });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('mousemove', onMouseMove);

  // ------------------------------------------------------------- abilities
  // Registered abilities: update(ctx, dt) -> true to take over movement this frame.
  const abilities = {
    list: [],
    register(a) { this.list.push(a); },
    update(ctx, dt) {
      let active = false;
      for (let i = 0; i < this.list.length; i++) if (this.list[i].update?.(ctx, dt)) active = true;
      return active;
    },
  };
  const ctx = {
    pos, vel, colliders, grid, keys, camera,
    get grounded() { return grounded; },
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    get facing() { return facing; },
    respawn,
    get climbing() { return climbing; },
    stopClimb() { climbing = false; },
    // cling to the wall just touched (used when a swing slams into a facade)
    startClimb() {
      if (!wallBox || wallBox.max.y - pos.y <= STEP_UP + 1) return false;
      climbing = true;
      clearLeft = 0;
      vel.set(0, 0, 0);
      return true;
    },
    moveBody,
  };

  const swing = createSwing(scene, domElement, camera, rig.gauntlets, grid, audio, () => skin.wanted);
  abilities.register(swing);

  let combatHudCb = null;
  const attackVfx = createAttackVfx(scene);
  const jumpCtrl = createJump({
    grid,
    audio,
    vfx: attackVfx,
    getCharacter: () => skin.wanted,
    onShake: (amt) => { shake = Math.max(shake, amt); },
    onFovKick: (amt) => { fovKick = Math.max(fovKick, amt); },
  });
  const combat = createCombat({
    scene,
    camera,
    grid,
    audio,
    vfx: attackVfx,
    getCharacter: () => skin.wanted,
    cancelSwing: () => swing.cancel(ctx),
    isSwinging: () => swing.active,
    onShake: (amt) => { shake = Math.max(shake, amt); },
    onFovKick: (amt) => { fovKick = Math.max(fovKick, amt); },
    onCombatHud: (state) => {
      if (!combatHudCb) return;
      const ji = jumpCtrl.getHudInfo();
      state.jumpLabel = ji.airLabel;
      state.jumpAirReady = ji.airReady;
      state.jumpChain = ji.chain;
      state.jumpActive = jumpCtrl.active;
      if (!state.callout && ji.callout) state.callout = ji.callout;
      combatHudCb(state);
    },
  });
  abilities.register(combat);

  // --------------------------------------------------------------- helpers
  function respawn() {
    swing.cancel(ctx);
    combat.cancel();
    jumpCtrl.reset();
    pos.set(WORLD.spawn.x + spawnOffset.x, WORLD.spawn.y + spawnOffset.y, WORLD.spawn.z + spawnOffset.z);
    vel.set(0, 0, 0);
    climbing = false;
    grounded = false;
  }

  function setSlotAppearance(palette, offset, relocateIfNearSpawn = false) {
    if (palette) {
      applyHeroPalette(rig, palette);
      embers.setPalette(palette);
      swing.setPalette(palette);
    }
    if (offset) {
      spawnOffset.x = offset.x || 0;
      spawnOffset.y = offset.y || 0;
      spawnOffset.z = offset.z || 0;
      if (relocateIfNearSpawn) {
        const distFromDefaultSpawn = Math.hypot(pos.x - WORLD.spawn.x, pos.z - WORLD.spawn.z);
        if (distFromDefaultSpawn < 4) {
          pos.set(
            WORLD.spawn.x + spawnOffset.x,
            WORLD.spawn.y + spawnOffset.y,
            WORLD.spawn.z + spawnOffset.z,
          );
          camTarget.set(pos.x, pos.y + CAM_HEIGHT, pos.z);
        }
      }
    }
  }

  const r2 = (n) => Math.round(n * 100) / 100;
  const r3 = (n) => Math.round(n * 1000) / 1000;

  function getNetworkState() {
    const swinging = swing.active;
    const s = {
      x: r2(pos.x),
      y: r2(pos.y),
      z: r2(pos.z),
      vx: r2(vel.x),
      vy: r2(vel.y),
      vz: r2(vel.z),
      f: r3(facing),
      ti: r3(tilt),
      fl: r3(lastFlipAngle),
      g: grounded,
      cl: climbing,
      cv: climbing ? r2(vel.y) : 0,
      sp: lastSprint,
      sw: swinging,
      zp: swing.zipping,
      tn: r2(swing.tension),
      wr: swing.wrapped,
      ac: swing.attachCount,
    };
    if (pointing) {
      s.pt = true;
      s.px = r2(pointTarget.x);
      s.py = r2(pointTarget.y);
      s.pz = r2(pointTarget.z);
      if (pointTargetId) s.pi = pointTargetId;
    }
    if (swinging) {
      s.ax = r2(swing.anchor.x);
      s.ay = r2(swing.anchor.y);
      s.az = r2(swing.anchor.z);
      s.fx = r2(swing.finalAnchor.x);
      s.fy = r2(swing.finalAnchor.y);
      s.fz = r2(swing.finalAnchor.z);
      s.sh = swing.hand;
      s.th = swing.twoHanded ? 1 : 0;
      s.pm = swing.pumping ? 1 : 0;
      s.sk = r2(swing.skimIntensity);
      s.sv = swing.variant;
    }
    if (combat.active) {
      s.at = combat.activeId;
      s.au = r3(combat.progress);
      s.aq = combat.seq;
      const pt = combat.pullTarget;
      if (pt) {
        s.tx = r2(pt.x);
        s.ty = r2(pt.y);
        s.tz = r2(pt.z);
      }
    }
    if (jumpCtrl.active) {
      s.jp = jumpCtrl.activeId;
      s.ju = r3(jumpCtrl.progress);
      s.jq = jumpCtrl.seq;
    }
    return s;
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
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      if (!overlaps(b)) continue;
      if (grounded && b.max.y - pos.y <= STEP_UP) { // curb / low ledge: step up
        pos.y = b.max.y;
        continue;
      }
      if (d > 0) {
        pos[axis] = b.min[axis] - RADIUS - EPS;
        wallN.set(axis === 'x' ? -1 : 0, 0, axis === 'z' ? -1 : 0);
      } else {
        pos[axis] = b.max[axis] + RADIUS + EPS;
        wallN.set(axis === 'x' ? 1 : 0, 0, axis === 'z' ? 1 : 0);
      }
      // climbing, but blocked along the wall rather than into it: the side of a sign
      if (climbing && Math.abs(axis === 'x' ? climbN.x : climbN.z) < 0.5) sideBox = b;
      wallBox = b;
      wallContact = true;
      vel[axis] = 0;
    }
  }

  function footOver(b) {
    return pos.x + RADIUS > b.min.x && pos.x - RADIUS < b.max.x &&
      pos.z + RADIUS > b.min.z && pos.z - RADIUS < b.max.z;
  }

  function plantOn(b) {
    pos.y = b.max.y;
    if (vel.y < 0) { if (-vel.y > impact) impact = -vel.y; vel.y = 0; }
    grounded = true;
  }

  function moveY(dy) {
    const prevY = pos.y;
    pos.y += dy;
    grounded = false;
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      if (!footOver(b)) continue;
      // overlaps() ignores the top 2cm, so feet resting exactly on a roof are not
      // "inside" it. One gravity step sinks only ~7mm, which never re-enters that
      // band; the next step does, then snaps back. grounded flipped every frame and
      // the idle pose strobed into the falling pose. Catch the surface on the way down.
      if (dy <= 0 && prevY >= b.max.y - 0.05 && pos.y <= b.max.y + 0.02) {
        plantOn(b);
        continue;
      }
      if (!overlaps(b)) continue;
      if (prevY >= b.max.y - 0.05 || (dy <= 0 && prevY + HEIGHT > b.min.y + 0.05)) {
        plantOn(b);
      } else if (prevY + HEIGHT <= b.min.y + 0.05) {
        pos.y = b.min.y - HEIGHT; // bonk head
        if (vel.y > 0) vel.y = 0;
        ceilBox = b;
      }
    }
    if (pos.y <= 0) { // ground plane across Times Square
      pos.y = 0;
      if (vel.y < 0) { if (-vel.y > impact) impact = -vel.y; vel.y = 0; }
      grounded = true;
    }
  }

  // Collide-and-slide in <= 0.5 m substeps. Returns true on horizontal wall contact.
  function moveBody(dx, dy, dz) {
    wallContact = false;
    ceilBox = null;
    sideBox = null;
    const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
    const n = Math.min(16, Math.max(1, Math.ceil(Math.max(ax, ay, az) / MAX_SUBSTEP)));
    qBox.min.set(pos.x - RADIUS - ax - 0.5, pos.y - ay - 0.5, pos.z - RADIUS - az - 0.5);
    qBox.max.set(pos.x + RADIUS + ax + 0.5, pos.y + HEIGHT + ay + 0.5, pos.z + RADIUS + az + 0.5);
    grid.queryAABB(qBox, near);
    const sx = dx / n, sy = dy / n, sz = dz / n;
    for (let i = 0; i < n; i++) {
      if (climbing) {
        // Move along the wall (vertical + horizontal tangent) before pressing into the
        // wall normal, so stepping out around a lip/billboard climbs past it instead of
        // getting pulled back underneath it first.
        moveY(sy);
        if (Math.abs(climbN.x) > 0.5) {
          moveAxis('z', sz);
          moveAxis('x', sx);
        } else {
          moveAxis('x', sx);
          moveAxis('z', sz);
        }
      } else {
        moveAxis('x', sx);
        moveAxis('z', sz);
        moveY(sy);
      }
    }
    return wallContact;
  }

  // true when the body at pos overlaps any collider
  function blockedHere() {
    qBox.min.set(pos.x - RADIUS, pos.y, pos.z - RADIUS);
    qBox.max.set(pos.x + RADIUS, pos.y + HEIGHT, pos.z + RADIUS);
    grid.queryAABB(qBox, near);
    for (let i = 0; i < near.length; i++) if (overlaps(near[i])) return true;
    return false;
  }

  // how far to move out along n so the body clears box b's outer face
  function clearance(b, n) {
    if (n.x > 0.5) return b.max.x + RADIUS + EPS - pos.x;
    if (n.x < -0.5) return pos.x - (b.min.x - RADIUS - EPS);
    if (n.z > 0.5) return b.max.z + RADIUS + EPS - pos.z;
    if (n.z < -0.5) return pos.z - (b.min.z - RADIUS - EPS);
    return 0;
  }

  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _move = new THREE.Vector3();
  const _dir = new THREE.Vector3();

  // ---------------------------------------------------------------- speed lines
  const lineGeo = new THREE.BufferGeometry();
  const lp = new Float32Array(LINES * 4 * 3);
  const lc = new Float32Array(LINES * 4 * 3);
  const lIdx = [];
  for (let i = 0; i < LINES; i++) { const o = i * 4; lIdx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
  lineGeo.setAttribute('position', new THREE.BufferAttribute(lp, 3).setUsage(THREE.DynamicDrawUsage));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(lc, 3).setUsage(THREE.DynamicDrawUsage));
  lineGeo.setIndex(lIdx);
  lineGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const lineMesh = new THREE.Mesh(lineGeo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthTest: false,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
  }));
  lineMesh.position.z = -1;
  lineMesh.renderOrder = 999;
  lineMesh.frustumCulled = false;
  lineMesh.visible = false;
  camera.add(lineMesh);
  const lAng = new Float32Array(LINES), lPh = new Float32Array(LINES), lSp = new Float32Array(LINES);
  for (let i = 0; i < LINES; i++) { lAng[i] = Math.random() * Math.PI * 2; lPh[i] = Math.random(); lSp[i] = 0.7 + Math.random() * 0.6; }

  function updateSpeedLines(dt, sf) {
    if (sf < 0.02) { lineMesh.visible = false; return; }
    lineMesh.visible = true;
    const hh = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
    const hw = hh * camera.aspect;
    const len = 0.1 + 0.3 * sf;
    for (let i = 0; i < LINES; i++) {
      lPh[i] += dt * lSp[i] * (1.2 + 2.5 * sf);
      if (lPh[i] > 1) { lPh[i] -= 1; lAng[i] = Math.random() * Math.PI * 2; }
      const p = lPh[i];
      const r = 0.6 + p * 0.7;
      const ca = Math.cos(lAng[i]), sa = Math.sin(lAng[i]);
      const w = 0.003 + 0.003 * sf;
      const x0 = ca * r * hw, y0 = sa * r * hh;
      const x1 = ca * (r + len) * hw, y1 = sa * (r + len) * hh;
      const px = -sa * w * hw, py = ca * w * hh;
      const o = i * 12;
      lp[o] = x0 - px; lp[o + 1] = y0 - py; lp[o + 2] = 0;
      lp[o + 3] = x0 + px; lp[o + 4] = y0 + py; lp[o + 5] = 0;
      lp[o + 6] = x1 - px; lp[o + 7] = y1 - py; lp[o + 8] = 0;
      lp[o + 9] = x1 + px; lp[o + 10] = y1 + py; lp[o + 11] = 0;
      const b = sf * Math.sin(Math.PI * p) * 0.55;
      lc[o] = 0; lc[o + 1] = 0; lc[o + 2] = 0;
      lc[o + 3] = 0; lc[o + 4] = 0; lc[o + 5] = 0;
      lc[o + 6] = b; lc[o + 7] = b * 0.8; lc[o + 8] = b * 0.55;
      lc[o + 9] = b; lc[o + 10] = b * 0.8; lc[o + 11] = b * 0.55;
    }
    lineGeo.attributes.position.needsUpdate = true;
    lineGeo.attributes.color.needsUpdate = true;
  }

  // ---------------------------------------------------------------- update
  function update(dt) {
    time += dt;
    noClimbTimer = Math.max(0, noClimbTimer - dt);
    impact = 0;

    _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const fz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const rx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    _move.set(0, 0, 0).addScaledVector(_fwd, fz).addScaledVector(_right, rx);
    const hasInput = _move.lengthSq() > 0;
    if (hasInput) _move.normalize();
    const sprint = !!(keys.ShiftLeft || keys.ShiftRight);

    let jump = jumpQueued;
    jumpQueued = false;

    const wasSwinging = swing.active;
    const abilityActive = abilities.update(ctx, dt);
    // Do not fire an air-jump on the exact same Space press that just detached a swing
    if (wasSwinging && !swing.active && jump) jump = false;

    if (!abilityActive) {
      if (climbing) {
        jumpCtrl.tickPassive(dt, { grounded: false, swinging: false, climbing: true, combatActive: false });
        updateClimb(dt, fz, rx, jump, hasInput);
      } else {
        const jr = jumpCtrl.updateFree(dt, {
          pos, vel, grounded,
          jumpPressed: jump,
          spaceHeld: !!keys.Space,
          moveDir: _move,
          hasInput,
          sprint,
          yaw,
        });
        if (jr.jumped) grounded = false;
        if (jr.wallKicked) noClimbTimer = Math.max(noClimbTimer, 0.3);

        const speed = sprint ? SPRINT : WALK;
        const tx = _move.x * speed, tz = _move.z * speed;
        if (grounded) {
          const accel = 14 * dt;
          vel.x += THREE.MathUtils.clamp(tx - vel.x, -accel * speed, accel * speed);
          vel.z += THREE.MathUtils.clamp(tz - vel.z, -accel * speed, accel * speed);
        } else {
          // fluid air control tuned per character while preserving momentum (e.g. after a swing)
          const pre = Math.hypot(vel.x, vel.z);
          if (hasInput) {
            vel.x += _move.x * jr.airControl * dt;
            vel.z += _move.z * jr.airControl * dt;
          } else {
            const dr = Math.exp(-0.25 * dt);
            vel.x *= dr; vel.z *= dr;
          }
          const lim = Math.max(speed, pre);
          const now = Math.hypot(vel.x, vel.z);
          if (now > lim) { vel.x *= lim / now; vel.z *= lim / now; }
        }
        vel.y -= GRAVITY * jr.gravityScale * dt;
        if (vel.y < -70) vel.y = -70;

        moveBody(vel.x * dt, vel.y * dt, vel.z * dt);

        if (wallContact && noClimbTimer === 0 && hasInput && wallBox &&
            _move.dot(wallN) < -0.35 && wallBox.max.y - pos.y > STEP_UP) {
          climbing = true;
          clearLeft = 0;
          vel.set(0, 0, 0);
        }
      }
    } else {
      jumpCtrl.tickPassive(dt, { grounded, swinging: swing.active, climbing, combatActive: combat.active });
    }

    // world limits (soft clamp to the Times Square arena bounds)
    const pad = 2.0;
    if (pos.x < WORLD.land.minX + pad) { pos.x = WORLD.land.minX + pad; if (vel.x < 0) vel.x = 0; }
    if (pos.x > WORLD.land.maxX - pad) { pos.x = WORLD.land.maxX - pad; if (vel.x > 0) vel.x = 0; }
    if (pos.z < WORLD.land.minZ + pad) { pos.z = WORLD.land.minZ + pad; if (vel.z < 0) vel.z = 0; }
    if (pos.z > WORLD.land.maxZ - pad) { pos.z = WORLD.land.maxZ - pad; if (vel.z > 0) vel.z = 0; }
    if (pos.y > 260) { pos.y = 260; if (vel.y > 0) vel.y = 0; }
    if (pos.y < -30) respawn();

    if (impact > 7) { audio.thump(impact / 35); shake = Math.max(shake, Math.min(0.12, impact * 0.004)); }

    // events from the tether ability
    if (swing.attachCount !== seenAttach) {
      seenAttach = swing.attachCount;
      shake = Math.max(shake, 0.10 + (swing.catchImpact || 0) * 0.10);
      fovKick = Math.max(fovKick, 6 + (swing.catchImpact || 0) * 3.5);
    }
    if (swing.flipCount !== seenFlip) { seenFlip = swing.flipCount; jumpCtrl.triggerSwingFlip(); }
    if (swing.perfectCount !== seenPerfect) {
      seenPerfect = swing.perfectCount;
      fovKick = Math.max(fovKick, 9);
      shake = Math.max(shake, 0.08);
      attackVfx.jumpBurst?.(pos, skin.wanted, 'chain');
    }

    // model facing, pose
    const hSpeed = Math.hypot(vel.x, vel.z);
    const swinging = swing.active;
    if (combat.active) {
      facing = lerpAngle(facing, combat.facing, 1 - Math.exp(-dt * 22));
    } else if (climbing) {
      facing = lerpAngle(facing, Math.atan2(-wallN.x, -wallN.z), 1 - Math.exp(-dt * 14));
    } else if (hSpeed > 0.5) {
      // in the air the heading turns slower when nearly still (top of an arc), so the
      // body does not snap round when horizontal velocity briefly reverses
      const rate = grounded ? 12 : 12 * Math.min(1, hSpeed / 8);
      facing = lerpAngle(facing, Math.atan2(vel.x, vel.z), 1 - Math.exp(-dt * rate));
    }
    pointing = pointWanted && !swinging && !climbing && !combat.active;
    if (pointing && hSpeed < 3) {
      // square up to whoever we are pointing at
      facing = lerpAngle(facing, Math.atan2(pointTarget.x - pos.x, pointTarget.z - pos.z), 1 - Math.exp(-dt * 10));
    }
    rig.group.rotation.y = facing;

    // body hangs from the hands: lean into the arc (head toward the anchor)
    let tiltTarget = 0;
    if (swinging) {
      const u = swing.ropeDir; // anchor -> hand
      const fwdC = -(u.x * Math.sin(facing) + u.z * Math.cos(facing));
      tiltTarget = THREE.MathUtils.clamp(Math.atan2(fwdC, -u.y), -1.2, 1.2) * 0.85;
    } else if (!grounded && !climbing && !combat.active) {
      // free flight: dive into a fall, lean back on the rise, more so the faster we travel
      tiltTarget = THREE.MathUtils.clamp(-vel.y * 0.018, -0.2, 0.55) * Math.min(1, hSpeed / 10);
    }
    tilt += (tiltTarget - tilt) * (1 - Math.exp(-dt * 10));

    let flipAngle = 0;
    if (flipT >= 0) {
      if (grounded || swinging || combat.active) flipT = -1;
      else {
        flipT += dt;
        const p = flipT / FLIP_TIME;
        if (p >= 1) flipT = -1;
        else flipAngle = (p * p * (3 - 2 * p)) * Math.PI * 2 + 0.001;
      }
    }

    lastFlipAngle = flipAngle;
    lastSprint = sprint;

    const atkState = combat.getAttackState();
    const jumpState = jumpCtrl.getJumpState();
    animate(rig, dt, {
      swinging, zipping: swing.zipping, flip: flipAngle, tilt, hSpeed, vy: vel.y, grounded, climbing,
      climbVel: climbing ? vel.y : 0, sprint, time,
      tension: swing.tension, anchor: swinging ? swing.anchor : null,
      swingHand: swing.hand,
      twoHanded: swing.twoHanded,
      swingAge: swing.age,
      catchImpact: swing.catchImpact,
      pumping: swing.pumping,
      steer: swing.steerInput,
      skim: swing.skimIntensity,
      swingVariant: swing.variant,
      point: pointing ? pointTarget : null,
      attack: atkState,
      jump: jumpState,
      charId: skin.wanted,
    });
    skin.update();
    root.updateMatrixWorld(true);
    swing.render(dt);
    attackVfx.update(dt, {
      rootPos: pos,
      facing,
      gauntlets: rig.gauntlets,
      attack: atkState,
      jump: jumpState,
      charId: skin.wanted,
    });
    embers.update(dt, rig.gauntlets, hSpeed, climbing || !grounded || swinging || combat.active);

    const speed3 = vel.length();
    audio.update(speed3, swing.tension);
    updateCamera(dt, speed3);
  }

  function updateClimb(dt, fz, rx, jump, hasInput) {
    if (jump) { // character-styled leap off the wall
      climbing = false;
      noClimbTimer = 0.35;
      jumpCtrl.doWallKick(pos, vel, wallN, _move, hasInput, null, true);
      return;
    }
    const up = fz;
    climbN.copy(wallN);

    if (clearLeft > 0) { // shimmy out around a sign / ledge lip before climbing on
      const step = Math.min(clearLeft, CLEAR_SPEED * dt);
      clearLeft -= step;
      vel.set(0, 0, 0);
      if (moveBody(climbN.x * step, 0, climbN.z * step)) clearLeft = 0;
      wallN.copy(climbN);
      return;
    }

    _dir.copy(_right).multiplyScalar(rx * 3);
    _dir.addScaledVector(wallN, -_dir.dot(wallN));
    _dir.addScaledVector(wallN, -0.5);

    vel.set(0, up * CLIMB_SPEED, 0);
    const contact = moveBody(_dir.x * dt, vel.y * dt, _dir.z * dt);

    // a sign, marquee or roof lip juts out overhead or beside us: step out around it
    const blocker = (up > 0 && ceilBox) || sideBox;
    if (blocker) {
      const need = clearance(blocker, climbN);
      if (need > 0 && need <= MAX_CLEAR) {
        wallN.copy(climbN);
        clearLeft = need;
        return;
      }
    }

    if (!contact) {
      // just passed the edge of a protrusion: reach back in for the wall behind it
      // (probe at the feet and just above the head, so hanging under a sign we
      // stepped around keeps hold of its face)
      _move.copy(climbN).negate();
      let gap = Infinity;
      for (let k = 0; k < 2; k++) {
        _dir.set(pos.x, pos.y + (k === 0 ? 0.3 : HEIGHT + 0.05), pos.z);
        const hit = grid.raycast(_dir, _move, RADIUS + REACH);
        if (hit && hit.normal.dot(climbN) > 0.9 && hit.distance < gap) gap = hit.distance;
      }
      if (gap < Infinity) {
        const step = THREE.MathUtils.clamp(gap - RADIUS - EPS, -CLEAR_SPEED * dt, CLEAR_SPEED * dt);
        if (Math.abs(step) > 1e-6) moveBody(_move.x * step, 0, _move.z * step);
        wallN.copy(climbN);
        return;
      }
      climbing = false;
      noClimbTimer = 0.2;
      return;
    }
    if (up > 0 && wallBox && pos.y >= wallBox.max.y - 1.0) { // vault onto roof
      const sx = pos.x, sy = pos.y, sz = pos.z;
      pos.y = wallBox.max.y;
      pos.addScaledVector(wallN, -(RADIUS + 0.45));
      if (blockedHere()) { pos.set(sx, sy, sz); return; } // narrow ledge (sign top): keep climbing
      vel.set(0, 0, 0);
      climbing = false;
      grounded = true;
      noClimbTimer = 0.3;
      return;
    }
    if (up < 0 && grounded) { climbing = false; noClimbTimer = 0.3; }
  }

  function updateCamera(dt, speed3) {
    // speed-driven effects
    speedSmooth += (speed3 - speedSmooth) * (1 - Math.exp(-dt * 3));
    const sf = Math.min(speedSmooth / 55, 1);
    fovKick *= Math.exp(-dt * 5);
    shake *= Math.exp(-dt * 6);
    const tens = swing.tension;
    const fov = baseFov + sf * 18 + fovKick + tens * 3;
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov += (fov - camera.fov) * (dt > 0 ? 1 - Math.exp(-dt * 7) : 0);
      camera.updateProjectionMatrix();
    }

    // camera lags the hero and looks ahead along velocity
    const k = 1 - Math.exp(-dt * (12 - 5 * sf));
    camTarget.x += (pos.x - camTarget.x) * k;
    camTarget.y += (pos.y + CAM_HEIGHT - camTarget.y) * k;
    camTarget.z += (pos.z - camTarget.z) * k;
    const kl = 1 - Math.exp(-dt * 4);
    const la = 0.14; // seconds of look-ahead
    const lx = THREE.MathUtils.clamp(vel.x * la, -5, 5);
    const ly = THREE.MathUtils.clamp(vel.y * la * 0.5, -3, 3);
    const lz = THREE.MathUtils.clamp(vel.z * la, -5, 5);
    lead.x += (lx - lead.x) * kl; lead.y += (ly - lead.y) * kl; lead.z += (lz - lead.z) * kl;

    const isArcSwing = swing.active && !swing.zipping;
    let wantSwingPull = 0;
    let wantSwingDrop = 0;
    let wantSwingSide = 0;
    if (isArcSwing) {
      const nadir = Math.max(0, 1 - Math.abs(vel.y) / 18);
      wantSwingPull = 1.35 * tens * sf * (0.4 + 0.6 * nadir);
      wantSwingDrop = -0.38 * tens * sf * nadir;
      wantSwingSide = swing.hand === 1 ? 0.22 : -0.22;
    }
    const kSwingCam = 1 - Math.exp(-dt * 6);
    swingCamPull += (wantSwingPull - swingCamPull) * kSwingCam;
    swingCamDrop += (wantSwingDrop - swingCamDrop) * kSwingCam;
    swingCamSide += (wantSwingSide - swingCamSide) * kSwingCam;

    const cp = Math.cos(pitch);
    _dir.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp); // target -> camera

    // shoulder offset, pulled in when a wall is beside the hero
    _camRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
    let wantShoulder = CAM_SHOULDER + swingCamSide;
    const sideHit = grid.raycast(camTarget, _camRight, Math.max(CAM_SHOULDER, wantShoulder) + 0.4);
    if (sideHit) wantShoulder = Math.max(0, Math.min(wantShoulder, sideHit.distance - 0.3));
    shoulder = wantShoulder < shoulder ? wantShoulder : shoulder + (wantShoulder - shoulder) * (1 - Math.exp(-dt * 4));
    camPivot.copy(camTarget).addScaledVector(_camRight, shoulder);
    camPivot.y += swingCamDrop;

    const camMax = CAM_DIST + sf * 4 + swingCamPull;
    let want = camMax;
    const hit = grid.raycast(camPivot, _dir, camMax + 0.5);
    if (hit) want = Math.min(want, hit.distance - 0.35);
    want = Math.max(CAM_MIN_DIST, want);
    if (want < camDist) camDist = want;
    else camDist += (want - camDist) * (1 - Math.exp(-dt * 3));

    camera.position.copy(camPivot).addScaledVector(_dir, camDist);
    // camera swings out slightly with the lead so the hero stays framed
    camera.position.x += lead.x * 0.6; camera.position.y += lead.y * 0.6; camera.position.z += lead.z * 0.6;
    const sh = shake + tens * 0.02 * sf;
    if (sh > 0.0005) {
      camera.position.x += Math.sin(time * 61) * sh;
      camera.position.y += Math.sin(time * 77 + 1.3) * sh;
      camera.position.z += Math.sin(time * 53 + 2.1) * sh;
    }
    camera.position.y = Math.max(camera.position.y, 0.4);
    camera.lookAt(camPivot.x + lead.x * 0.5, camPivot.y + 0.1 + lead.y * 0.5, camPivot.z + lead.z * 0.5);

    // roll into turns
    const heading = Math.atan2(vel.x, vel.z);
    let dh = heading - prevHeading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    prevHeading = heading;
    const turnRate = dt > 0 && Math.hypot(vel.x, vel.z) > 4 ? dh / dt : 0;
    const carveRoll = isArcSwing ? -(swing.steerInput || 0) * 0.045 * Math.min(1, sf * 1.4) : 0;
    const rollT = THREE.MathUtils.clamp(-turnRate * 0.05, -0.1, 0.1) * Math.min(1, sf * 1.5) + carveRoll;
    roll += (rollT - roll) * (1 - Math.exp(-dt * 5));
    camera.rotateZ(roll);

    updateSpeedLines(dt, Math.max(0, (speedSmooth - 18) / 38));
  }

  return {
    object: root,
    update,
    abilities,
    respawn,
    swing,
    combat,
    attackVfx,
    grid,
    getNetworkState,
    setSlotAppearance,
    setCombatHudHandler: (fn) => { combatHudCb = fn; },
    onCombatHitReceived(impulse, charId, isPull = false) {
      if (swing.active) swing.cancel(ctx);
      vel.x = (isPull ? 0 : vel.x * 0.35) + (impulse.x || 0);
      vel.y = Math.max(vel.y * 0.25, impulse.y || 0);
      vel.z = (isPull ? 0 : vel.z * 0.35) + (impulse.z || 0);
      if ((impulse.y || 0) > 0) grounded = false;
      climbing = false;
      noClimbTimer = 0.4;
      shake = Math.max(shake, isPull ? 0.16 : 0.22);
      fovKick = Math.max(fovKick, 6);
      attackVfx.burst(new THREE.Vector3(pos.x, pos.y + 1.2, pos.z), charId, 24, 9, 3);
      audio.attackHit?.(0.95, charId || 'incendio');
    },
    setInputEnabled,
    setSensitivity,
    getSensitivity: () => mouseSensitivity,
    setMuted: (m) => audio.setMuted(m),
    isMuted: () => audio.isMuted(),
    setCharacter: (id) => skin.set(id),
    /** Point at a world position (easter egg), or stop with null. */
    setPoint(target, targetId = null) {
      pointWanted = Boolean(target);
      pointTargetId = target && targetId ? String(targetId) : null;
      if (target) pointTarget.copy(target);
    },
    get pointing() { return pointing; },
    get pointTargetId() { return pointing ? pointTargetId : null; },
    /** Shove the hero (boss hits): knocks them off walls and into the air. */
    knock(vx, vy, vz) {
      vel.x += vx; vel.y += vy; vel.z += vz;
      if (vy > 0) grounded = false;
      climbing = false;
      noClimbTimer = 0.4;
    },
    get velocity() { return vel; },
    get grounded() { return grounded; },
    get yaw() { return yaw; },
    get character() { return skin.wanted; },
  };
}
