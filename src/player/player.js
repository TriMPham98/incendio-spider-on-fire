import * as THREE from 'three';
import { WORLD, isInSanctuary, nearbyPew } from '../world/config.js';
import { createColliderGrid } from '../world/colliderGrid.js';
import { createSwing } from './swing.js';
import { createAudio } from './audio.js';
import { createSurfaceProbe } from '../audio/surfaces.js';
import { buildHero, animate, lerpAngle, climbTurn, applyHeroPalette, MOVE, ROLL_TIME } from './hero.js';
import { LEDGE_EDGE } from './poses.js';
import { pointYaw } from './pointPose.js';
import { joltCar } from '../world/city/fleet.js';
import { createSlingshot } from './slingshot.js';
import { createCharacterSkin } from './characterRig.js';
import { createAttackVfx } from './attackVfx.js';
import { createCombat } from './combat.js';
import { createRimRun } from './rimRun.js';
import { createNearMiss } from './nearMiss.js';
import { createHeliRide } from './heliRide.js';
import { findLineHold, LINE_OUT } from './lineHold.js';
import { createStreetTraversal } from './streetTraversal.js';
import { createJump } from './jump.js';
import { createResources } from './resources.js';
import { createFootfalls } from './footfalls.js';
import { AIR, GRAVITY, airSteer, applyDrag, postureDrag, spreadAmount } from './physics.js';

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
const STEP_UP = 0.55;
const CLIMB_SPEED = 3, CLIMB_FAST = 4.5; // m/s on a wall, and with Shift held
const HEAD_REACH = 0.7; // m the head and hands lead the body box by when crawling sideways
const FEET_FIRST = 1.5; // m above a floor at which a head-down climber turns upright to step off
const CLIMB_GRIP = 11; // 1/s: how quickly the hands get the body moving or stop it
const EPS = 0.001;
const MAX_SUBSTEP = 0.5; // m per collision substep (no tunnelling)
const MAX_CLEAR = 3.6; // deepest protrusion (sign, ledge, marquee) the climb steps out around
const SIDE_CLEAR_MAX = 1.4; // deepest sideways protrusion (billboard/trim) to shimmy out around; deeper walls wrap an inner corner
const CLEAR_SPEED = 6; // m/s sideways shimmy while stepping out around a protrusion
const LEAN_AHEAD = 0.9, LEAN_MAX = 0.7, LEAN_MIN = 0.75; // m, m, m/s: easing out ahead of a shallow lip while climbing, and its slowest pace
const STROKE = 0.25; // how much of a climber's pace comes and goes with each pull of the arms
const STROKE_PEAK = 0.43; // gait phase at which a pull has them moving fastest: just after the new hold takes the weight
const SWING_AHEAD = 0.55; // m below a deep overhang at which the climber throws themselves out around it
const SWING_RISES = [0.45, 0.15]; // m above its top where they land back on the wall, best first
const SWING_PACE = 6.2; // m/s along that throw
const REACH = 1.2; // how far past a protrusion the climb reaches back for the wall behind it
const WRAP_MIN_DEPTH = 0.80; // min depth of an adjacent wall face to wrap around an outer building corner
const WRAP_EXIT = 0.22; // m onto the new face past an outer corner edge
const INNER_GLIDE = 0.36; // m along the new face out of an inner corner

// contact response: momentum is redirected or scrubbed off, never deleted
const HARD_HIT = 14; // m/s into a wall that forces a braced cling
const SPRING_TIME = 0.6; // s into a wall boost before the hero can grab on again
const SPRING_RETURN = 0.18; // s before the end of that from which steering back in works
const SPRING_HEADROOM = 2.5; // m of open air above the head it needs
const LIP = 1; // m below a roof edge from which the hero mantles instead of climbing
const HURDLE = 2.4; // m, tallest thing the hero springs over or onto while running out a web line
const LOW_LINE = 8; // m above the street below which a held line carries a head-on hit up the wall
const RUN_MIN = 8.5; // m/s along/into the wall needed to start a wall-run
const RUN_END = 4.5; // m/s below which it ends
const RUN_TIME = 3.2; // s before gravity overcomes vertical/wall grip
const RUN_FRICTION = 0.22; // 1/s
const WALL_RUN_SPEED = 11.5, WALL_RUN_SPRINT = 14.5, WALL_RUN_DRIVE = 18; // active wall-run speed & drive
const RUN_STEP = 1; // deepest protrusion (billboard, pilaster) a wall-run steps over without letting go
const SIDE_STEP = 0.7; // m a fast-moving body is deflected around an edge it clips
const RUN_HOP = 2; // deepest protrusion a wall-run kicks out around
const ACCEL_WALK = 22, ACCEL_SPRINT = 26, BRAKE = 38; // m/s^2 on foot (athletic weight, not instant snap)
const OVERSPEED = 12.6; // m/s above which traction blends smoothly into a high-speed carve/skid
const ROLL_IMPACT = 14.5, ROLL_SPEED = 9; // m/s down / forward that turn a landing into a roll
const HARD_LAND = 24.5; // m/s down that costs a recovery when there is no forward speed (above max super-jump landing)
const DODGE_SPEED = 18.0; // m/s active evade / parkour roll burst
const DODGE_TIME = 0.36; // s active evade roll duration (snappier than heavy landing ROLL_TIME)
const DODGE_CD = 0.55; // s cooldown between active dodges
const DODGE_BUFFER = 0.18; // s input buffer (press just before touchdown to save any hard landing)

// perching on a ledge
const PERCH_DROP = 5; // m of clear air below the edge that makes a ledge worth perching on
const PERCH_REACH = 0.9; // m from the edge at which an idle hero steps up to it
const PERCH_INSET = LEDGE_EDGE; // m the body centre stays inside the edge (the middle of a parapet)
const PERCH_CORNER = 1.3; // m along the edge within which a corner of the building is taken instead
const PERCH_LIP = 1.7; // tallest parapet the hero springs onto from the roof behind it
const ALIGHT_TIME = 0.24; // s before touching a spire tip at which the body gets ready for it
const HOP_MIN = 3, HOP_MAX = 31; // m to a spire that a double jump can be carried onto
const HOP_CONE = Math.cos(0.45), HOP_DROP = 22; // how far off the heading, and m below, that spire may be
const HOP_UP = 16.5, HOP_SPEED = 20; // m/s, the strongest such jump
const HOP_FALL = GRAVITY * 0.85; // m/s^2 on average over it, with the float at the top
const PERCH_SPACING = 0.85; // m between heroes sharing one perch (multiplayer)
const PERCH_SHARE = 3; // heroes on one perch at most: the spot and two alternates beside it
const SPIRE_CLING_DROP = 2.8; // m below a taken spire crown that the next hero hangs off the shaft: the hand a little under the crown
const POST_GRIP = [0.21, 0.16]; // m right and forward of the hanging body's centre to its raised wrist (measured on the suits)
const POST_TURN = 0.3; // rad the hanging hero turns out from side-on, to see over the city
const PERCH_WAIT = 0.5, PERCH_WAIT_BEHIND = 2.5; // s standing still first, facing the edge or away from it
const LEAP_DROP = 26; // m of clear air the ledge dive needs to play out

const CAM_DIST = 4.5; // third-person, over the right shoulder
const CAM_MIN_DIST = 0.9;
const CAM_HEIGHT = 1.55; // orbit pivot above the feet
const CAM_SHOULDER = 0.6; // pivot offset to the camera's right
const CAM_PITCH_MIN = -1.12;
const CAM_PITCH_MAX = 1.35;
const FLIP_TIME = 0.7;
const LINES = 36;
const BASE_MOUSE_SENS = 0.0025;

export function createPlayer(scene, camera, domElement, { colliders = [], poles = [], trafficCars = [], helicopter = null, crowd = null, onTimePulse = null, onAuraEvent = null } = {}) {
  if (DEBUG_BOXES) {
    colliders.push(
      new THREE.Box3(new THREE.Vector3(-200, 0, 0), new THREE.Vector3(-185, 30, 15)),
      new THREE.Box3(new THREE.Vector3(-180, 0, 40), new THREE.Vector3(-170, 3, 50)),
    );
  }
  const grid = createColliderGrid(colliders, 32);
  const near = []; // reused query buffer
  const ahead = []; // the same, for hurdle()
  const qBox = new THREE.Box3();

  if (!camera.parent) scene.add(camera); // so camera-attached effects render

  // ------------------------------------------------------------------ model
  const rig = buildHero();
  const root = new THREE.Group(); // world position = feet
  root.add(rig.group);
  scene.add(root);
  root.position.set(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z);
  // the box rig is the pose source for the skinned character; it is only drawn
  // when no character is worn (or the model fails to load)
  const skin = createCharacterSkin(rig);

  const audio = createAudio({ surfaces: createSurfaceProbe(grid, root.position) });
  const footfalls = createFootfalls(rig, audio);
  const audioState = { speed: 0, vel: null, grounded: true, swinging: false, zipping: false, tension: 0, skim: 0, steer: 0, yawRate: 0, profile: 'incendio', sliding: 0, wallSkid: 0, releaseHint: 0 };
  let audioYaw = 0;

  // ------------------------------------------------------------------ state
  const pos = root.position;
  const vel = new THREE.Vector3();
  let grounded = false;
  let groundBox = null;
  let climbing = false;
  let climbRoll = 0; // wall-plane heading of the head: climbView + climbHead (0 = upright, +-PI/2 = sideways, +-PI = head-down)
  let climbView = 0; // which way is "forward" (W) on the wall, driven by camera orbit
  let climbHead = 0; // where the head is turning to, relative to climbView: set by the keys held, kept at rest
  const climbFace = { a: 0, v: 0, pull: 0, dir: 0 }; // where it points by now, turning after climbHead as hero.js turns the body
  const wallN = new THREE.Vector3();
  let wallBox = null;
  let wallContact = false;
  let ceilBox = null; // box the head bumped during the last moveBody
  let sideBox = null; // box hit sideways while climbing during the last moveBody
  const sideN = new THREE.Vector3(); // normal of sideBox hit during the last moveBody
  const climbN = new THREE.Vector3(); // wall normal at the start of this climb step
  let clearLeft = 0; // metres still to shimmy outward along wallN around a protrusion
  let wrapT = -1, wrapDur = 0.25, wrapKind = 0; // active 90° corner wrap: 1 = outer convex, -1 = inner concave
  let wrapU = 0, wrapUArc = 0.72, wrapTheta0 = 0, wrapR0 = RADIUS + EPS;
  let wrapBulge = 0; // m farther out than a plain corner
  let wrapSpeed = CLIMB_SPEED, wrapVy = 0, wrapTurn = 0, wrapAngleDone = 0;
  let wrapApproach = 0; // m still to close on the new face of an inner corner entered head first
  let wrapGlide = INNER_GLIDE, wrapCam = false, wrapCooldown = 0;
  let wrapBox = null;
  const wrapOldN = new THREE.Vector3(), wrapNewN = new THREE.Vector3();
  const wrapPivot = new THREE.Vector3();
  const _wrapFace = new THREE.Vector3(), _wrapT = new THREE.Vector3();
  let noClimbTimer = 0;
  let springT = 0; // s left of a wall boost, held clear of the wall it left (springN)
  const springN = new THREE.Vector3();
  let noWallRunTimer = 0; // anti-bounce cooldown after a wall-run hits an un-clearable blocker
  let wallRunClear = 0; // metres to step outward around an overhead lip/cornice while sprinting up
  let contactSpeed = 0; // hardest horizontal hit this frame, along the wall normal
  let wallRun = false, wallRunT = 0, wallRunSprinted = false, wallRunVert = false;
  let absorbT = 0; // s left bracing against a wall after a hard hit
  let absorbDur = 1;
  const absorbVel = new THREE.Vector3();
  let mantleT = -1, mantleDur = 1, mantleEase = 0;
  let mantlePerch = null; // 'swing': out around an overhang and back onto the wall; 'over': up past the edge first, then across and down onto it; 'glide': a zip's straight arrival
  let alightIn = Infinity; // falling onto a spire tip: s left until the feet touch
  // a swing around an overhang: how far out it goes, its heights and the wall it returns to
  const overhang = { out: 0, back: 0, mid: 0, v0: 0, sideX: 0, sideZ: 0, n: new THREE.Vector3(), box: null, wall: null, grip: new THREE.Vector3(), weight: 0 };
  let stroke = 1; // the part of the climbing speed that is the current pull of the arms
  let mantleFromZip = false, mantleZipSpeed = 0, pointLaunchGrace = 0;
  const mantleA = new THREE.Vector3(), mantleB = new THREE.Vector3(), mantleC = new THREE.Vector3();
  const mantleExit = new THREE.Vector3();
  let tumbleT = -1, dodgeDur = ROLL_TIME, dodgeActive = false;
  let dodgeBuffer = 0, dodgeCd = 0;
  let recoverT = 0, recoverDur = 1;
  let sliding = false;
  let perching = false, perchGap = 0, perchCam = 0; // perchGap: m left to the spot on the edge
  let perchLatch = false; // movement keys still held from running onto the ledge do not step off it
  let stillT = 0, ledgeT = 0;
  let perchCorner = null; // { x, z } to stand on when the perch is a corner; perchDir is then diagonal
  let perchSlot = null; // { x, z } along a straight edge when another hero has the spot in front of us
  let mantleCling = null; // { sp, nx, nz }: the mantle ends hanging off the side of a spire, not on top of it
  let spireHang = null; // { sp, x, y, z, nx, nz, facing }: one hand on a spire shaft below whoever holds the crown
  let perchSpire = null; // spire tip descriptor when perched on a spire/pinnacle
  let hopSpire = null; // the spire a double jump is on its way to
  const hopVel = new THREE.Vector3();
  let noSpirePerchT = 0; // brief cooldown after stepping/leaping off a spire tip
  const perchDir = new THREE.Vector3(); // out over the drop
  let moveId = MOVE.NONE, moveU = 0; // contact pose, shared with remote players
  let facing = Math.PI;
  let time = 0;
  let impact = 0;
  let tilt = 0;
  let diving = false, spread = 0; // free-fall posture: Shift dives, holding Space opens up
  let diveCam = 0, spreadCam = 0, chargeCam = 0;
  let diveHoldT = 0, diveRoll = 0, diveRollSign = 1;
  let spireHoldT = 0, spireCinema = 0;
  let trickBoostTimer = 0, skimSprayAcc = 0, skimAuraCd = 0;
  let photoRoll = 0, photoFov = 48;
  let seenCombatSeq = 0;
  let chargeDustAcc = 0;
  let flipT = -1;
  let lastFlipAngle = 0;
  let lastSprint = false;
  const spawnOffset = { x: 0, y: 0, z: 0 };

  let yaw = 0.0;
  let pitch = 0.32;
  let camDist = CAM_DIST;
  let pewCam = 0;
  const camTarget = new THREE.Vector3(pos.x, pos.y + CAM_HEIGHT, pos.z);
  const camPivot = new THREE.Vector3();
  const _camRight = new THREE.Vector3();
  let shoulder = CAM_SHOULDER;
  const lead = new THREE.Vector3();
  let speedSmooth = 0, speedBlur = 0;
  let fovKick = 0, shake = 0, roll = 0, prevHeading = 0;
  let swingCamPull = 0, swingCamDrop = 0, swingCamSide = 0;
  let releaseLag = 0;
  const rimRun = createRimRun();
  let mouseIdleT = 0;
  let skidDustAcc = 0;
  let rideCam = 0;
  const wallCamOff = new THREE.Vector3();
  const _wallCamTarget = new THREE.Vector3();
  let wallCamDist = 0, wallCamLeadY = 0, wallRunCamRem = 0;
  let seenAttach = 0, seenLatch = 0, seenFlip = 0, seenPerfect = 0, seenZipRelease = false;
  let seenLaunch = 0, seenKick = 0, seenHeavyCatch = 0, wasPointLaunchWindow = false;
  const baseFov = camera.fov;
  let inspecting = false, inspectionDistance = 2.25, cameraMotion = 1, idleFrame = 0;
  // Orbit a cling independently of the yaw and pitch driving its wall gait.
  let inspectYaw = 0, inspectPitch = 0;
  function setInspecting(value) {
    swing.setMouseEnabled(!value);
    inspecting = Boolean(value);
    inspectYaw = inspectPitch = 0;
  }
  const cameraRay = new THREE.Vector3(), cameraOrigin = new THREE.Vector3();
  domElement.addEventListener('wheel', e => {
    if (!inputEnabled || !inspecting) return;
    e.preventDefault();
    inspectionDistance = THREE.MathUtils.clamp(inspectionDistance * Math.exp(e.deltaY * 0.0015), 0.65, 5);
  }, { passive: false });

  const keys = {};
  // easter-egg point pose: a world-space target to aim the arm at, or null
  const pointTarget = new THREE.Vector3();
  let pointTargetId = null;
  const pointTarget2 = new THREE.Vector3(); // the left hand's, when there are two heroes to point at
  let pointTargetId2 = null;
  let pointTwo = false;
  let pointWanted = false;
  let pointing = false;
  let reflection = null;
  function availablePew() {
    return grounded && moveId === MOVE.NONE && !combat.active && !swing.active && !climbing &&
      !jumpCtrl.charging && !perching && !street.active ? nearbyPew(pos) : null;
  }

  let jumpQueued = false;
  let dodgeQueued = false;
  let inputEnabled = true;
  let mouseSensitivity = 1.0;

  let manualTrick = false, counterTime = 0, recoil = 0, recoilSide = 0;
  function clearInputs() {
    sling.cancel(vel); // losing the keys must not fire it
    manualTrick = false;
    for (const k in keys) keys[k] = false;
    jumpQueued = false;
    dodgeQueued = false;
    dodgeBuffer = 0;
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
  // While inspecting, Photo Mode owns every key but the ones that walk the hero about.
  const PHOTO_PASS = new Set(['KeyI', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);
  const onKeyDown = (e) => {
    if (!inputEnabled) return;
    if (e.target?.matches?.('input, textarea')) return;
    if (e.code === 'KeyI' && !e.repeat) setInspecting(!inspecting);
    if (inspecting && !PHOTO_PASS.has(e.code)) {
      if (e.code === 'Space') e.preventDefault();
      return;
    }
    if (e.code === 'KeyB' && !e.repeat && document.pointerLockElement === domElement) {
      if (reflection) reflection = null;
      else {
        const row = availablePew();
        if (row !== null) {
          clearInputs();
          vel.set(0, 0, 0);
          reflection = {
            x: (pos.x < 0 ? -1 : 1) * THREE.MathUtils.clamp(Math.abs(pos.x), 3.1, 6.9),
            z: row - .96, seated: false, frame: true,
          };
        }
      }
      return;
    }
    if (reflection && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyV', 'ControlLeft'].includes(e.code)) {
      if (e.repeat) return;
      reflection = null;
    }
    if (e.code === 'KeyX' && !e.repeat) manualTrick = true;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!keys.Space) jumpQueued = true;
    }
    if (e.code === 'KeyV' || e.code === 'ControlLeft') {
      if (!keys[e.code]) dodgeQueued = true;
    }
    keys[e.code] = true;
  };
  const onKeyUp = (e) => { keys[e.code] = false; };
  const onBlur = () => { clearInputs(); };
  const onMouseMove = (e) => {
    if (!inputEnabled || document.pointerLockElement !== domElement) return;
    wrapCam = false;
    wallRunCamRem = lineCamRem = 0;
    mouseIdleT = 0;
    const step = BASE_MOUSE_SENS * mouseSensitivity;
    if (inspecting && climbing) {
      inspectYaw -= e.movementX * step;
      inspectPitch = THREE.MathUtils.clamp(pitch + inspectPitch + e.movementY * step, CAM_PITCH_MIN, CAM_PITCH_MAX) - pitch;
      return;
    }
    rimRun.steer(-e.movementX * step);
    yaw -= e.movementX * step;
    if (reflection) reflection.frame = false;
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
    pos, vel, colliders, grid, keys, camera, trafficCars,
    get tuck() { return rig.tuck ?? 0; },
    get counterReady() { return counterTime > 0; },
    consumeCounter() { counterTime = 0; },
    jumpPressed: false,
    get grounded() { return grounded; },
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    get facing() { return facing; },
    respawn,
    get climbing() { return climbing; },
    stopClimb() { exitCornerWrap(); climbing = false; absorbT = 0; },
    meetWall,
    vaultOnto,
    tryPointLaunch,
    moveBody,
    hurdle,
    climbOffLine,
    leapOffLine,
  };

  const resources = createResources({
    getCharacter: () => skin.wanted,
    audio,
  });
  const _resState = {
    grounded: false,
    wallRun: false,
    climbing: false,
    perching: false,
    swinging: false,
    zipping: false,
    skimIntensity: 0,
  };

  const swing = createSwing(scene, domElement, camera, rig.gauntlets, grid, audio, () => skin.wanted, resources, helicopter, p => skin.webEnd(p));
  abilities.register(swing);

  let combatHudCb = null;
  const attackVfx = createAttackVfx(scene, grid);
  const jumpCtrl = createJump({
    grid,
    audio,
    vfx: attackVfx,
    getCharacter: () => skin.wanted,
    onShake: (amt) => { shake = Math.max(shake, amt); },
    onFovKick: (amt) => { fovKick = Math.max(fovKick, amt); },
    aimAirJump: hopToSpire,
  });
  const nearMiss = createNearMiss({
    pos, vel, cars: trafficCars,
    onWarn: () => onAuraEvent?.('spider_sense', { pos, charId: skin.wanted || 'incendio' }),
    onPass: (car) => {
      resources.onNearMiss();
      onAuraEvent?.('near_miss', { pos, charId: skin.wanted || 'incendio', car });
    },
  });
  const street = createStreetTraversal({ pos, vel, grid, poles, trafficCars, moveBody, jumpCtrl,
    getCharId: () => skin.wanted || 'incendio',
    // a hand or a foot comes down on a car
    onTouch: (car, at, push) => {
      if (car?.size) joltCar(car, at.x, at.z, push);
      if (car?.moving) car.flash = Math.max(car.flash || 0, 0.48);
      attackVfx.dustBurst(at, _upVec, 0.35 * push, 'land');
      audio.land(skin.wanted || 'incendio', 3 + 3 * push, 'soft');
      shake = Math.max(shake, 0.022 * push);
    },
    // `count` cars into a run over them; the trick is 'finish' when Space launches out of it
    onVault: (count, trick) => {
      const charId = skin.wanted || 'incendio';
      if (count < 2) return;
      resources.onCarCombo(count);
      if (trick === 'finish') {
        swing.addFlow(Math.min(6, count));
        shake = Math.max(shake, 0.07);
        fovKick = Math.max(fovKick, 8);
        onAuraEvent?.('car_finish', { pos, charId });
      } else {
        swing.addFlow(1);
        if (count % 4 === 0) onAuraEvent?.('car_combo', { pos, charId });
      }
    },
  });
  const heliRide = createHeliRide({ pos, vel, heli: helicopter, jumpCtrl });
  let lineCam = 0, lineCamRem = 0; // lineCamRem: rad the camera has yet to swing round the hero
  const combat = createCombat({
    scene,
    camera,
    grid,
    audio,
    vfx: attackVfx,
    getCharacter: () => skin.wanted,
    resources,
    cancelSwing: () => swing.cancel(ctx),
    isSwinging: () => swing.active,
    takeMeleeTap: () => swing.takeTap(),
    onShake: (amt) => { shake = Math.max(shake, amt); },
    onFovKick: (amt) => { fovKick = Math.max(fovKick, amt); },
    onCombatHud: (state) => {
      if (!combatHudCb) return;
      const ji = jumpCtrl.getHudInfo();
      state.jumpLabel = ji.airLabel;
      state.jumpAirReady = ji.airReady;
      state.jumpChain = ji.chain;
      state.jumpActive = jumpCtrl.active;
      state.jumpCharging = ji.charging;
      state.jumpCharge = ji.charge;
      state.resources = resources.getHudState();
      if (!state.callout && ji.callout) state.callout = ji.callout;
      combatHudCb(state);
    },
  });
  abilities.register(combat);

  const sling = createSlingshot({
    scene, grid, audio, resources,
    hands: rig.gauntlets,
    getCharId: () => skin.wanted || 'incendio',
    canStart: () => grounded && !groundBox?.vehicle && !perching && !climbing && !wallRun && mantleT < 0 && recoverT <= 0
      && tumbleT < 0 && !reflection && !inspecting && !swing.active && !combat.active && !heliRide.active
      && !street.busy && !jumpCtrl.charging && !isInSanctuary(pos),
    onLaunch: (load) => {
      swing.addFlow(3 * load);
      grounded = false;
      groundBox = null;
      jumpCtrl.triggerSwingFlip();
      fovKick = Math.max(fovKick, 5 + 6 * load);
      shake = Math.max(shake, 0.05 + 0.1 * load);
      releaseLag = Math.max(releaseLag, load);
      attackVfx.dustBurst(pos, _upVec, 0.6 + 0.6 * load, 'land');
      if (load > 0.5) onAuraEvent?.('sling_launch', { pos, charId: skin.wanted || 'incendio' });
    },
  });
  abilities.register(sling);

  // --------------------------------------------------------------- helpers
  function exitCornerWrap() {
    if (wrapT < 0) return;
    if (wrapKind > 0) {
      // Push pos strictly outside the corner AABB along whichever face is closer (<= 0.12 m)
      const R = RADIUS + EPS;
      const u = wrapDur > 0 ? Math.min(1, wrapT / wrapDur) : 1;
      const a = wrapUArc > 1e-4 ? Math.min(1, u / wrapUArc) : 1;
      const theta = wrapTheta0 + (Math.PI * 0.5 - wrapTheta0) * a;
      if (theta < Math.PI * 0.25) {
        if (Math.abs(wrapOldN.z) > 0.5) pos.z = wrapPivot.z + wrapOldN.z * R;
        else pos.x = wrapPivot.x + wrapOldN.x * R;
      } else {
        if (Math.abs(wrapNewN.z) > 0.5) pos.z = wrapPivot.z + wrapNewN.z * R;
        else pos.x = wrapPivot.x + wrapNewN.x * R;
      }
      if (blockedHere()) {
        const cx = wrapPivot.x + (wrapOldN.x + wrapNewN.x) * R;
        const cz = wrapPivot.z + (wrapOldN.z + wrapNewN.z) * R;
        if (!blockedAt(cx, pos.y, cz)) { pos.x = cx; pos.z = cz; }
      }
    }
    wrapT = -1;
    wrapKind = 0;
    wrapCam = false;
    wrapBox = null;
  }

  function cancelMoves() {
    rimRun.stop();
    if (street.busy) street.cancel();
    heliRide.stop();
    exitCornerWrap();
    wallRun = false;
    wallRunSprinted = false;
    wallRunVert = false;
    wallRunClear = 0;
    wallRunCamRem = 0;
    absorbT = 0;
    overhang.weight = 0;
    mantleT = -1;
    mantleFromZip = false;
    mantleCling = null;
    spireHang = null;
    hopSpire = null;
    tumbleT = -1;
    dodgeActive = false;
    recoverT = 0;
    sliding = false;
    if (perchSpire) noSpirePerchT = Math.max(noSpirePerchT, 0.35);
    perching = false;
    perchSpire = null;
    stillT = 0;
  }

  function placeOnRoof() {
    pos.set(WORLD.spawn.x + spawnOffset.x, WORLD.spawn.y + spawnOffset.y, WORLD.spawn.z + spawnOffset.z);
    yaw = Math.atan2(pos.x, pos.z);
    facing = yaw + Math.PI;
    pitch = Math.atan2(pos.y - 20, Math.hypot(pos.x, pos.z));
    camTarget.set(pos.x, pos.y + CAM_HEIGHT, pos.z);
  }

  function respawn() {
    reflection = null;
    inspecting = false;
    counterTime = recoil = 0;
    cancelMoves();
    swing.cancel(ctx);
    combat.cancel();
    jumpCtrl.reset();
    resources.reset();
    placeOnRoof();
    vel.set(0, 0, 0);
    climbing = false;
    climbRoll = 0;
    grounded = false;
    releaseLag = 0;
    skidDustAcc = 0;
  }

  function setSlotAppearance(palette, offset, relocateIfNearSpawn = false) {
    if (palette) {
      applyHeroPalette(rig, palette);
      swing.setPalette(palette);
    }
    if (offset) {
      spawnOffset.x = offset.x || 0;
      spawnOffset.y = offset.y || 0;
      spawnOffset.z = offset.z || 0;
      if (relocateIfNearSpawn) {
        const distFromDefaultSpawn = Math.hypot(pos.x - WORLD.spawn.x, pos.z - WORLD.spawn.z);
        if (distFromDefaultSpawn < 4) {
          placeOnRoof();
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
      y: r2(pos.y - street.state.sink),
      z: r2(pos.z),
      vx: r2(vel.x),
      vy: r2(vel.y),
      vz: r2(vel.z),
      f: r3(facing),
      ti: r3(tilt),
      fl: r3(lastFlipAngle),
      g: grounded || swing.running,
      cl: climbing,
      cv: climbing ? r2(vel.y) : 0,
      cr: climbing ? r3(climbRoll) : 0,
      sp: lastSprint,
      sw: swinging,
      zp: swing.zipping,
      tn: r2(swing.tension),
      wr: swing.wrapped,
      ac: swing.attachCount,
      rc: r2(recoil), rs: r2(recoilSide),
    };
    if (pointing) {
      s.pt = true;
      s.px = r2(pointTarget.x);
      s.py = r2(pointTarget.y);
      s.pz = r2(pointTarget.z);
      if (pointTargetId) s.pi = pointTargetId;
      if (pointTwo) {
        s.p2x = r2(pointTarget2.x);
        s.p2y = r2(pointTarget2.y);
        s.p2z = r2(pointTarget2.z);
        if (pointTargetId2) s.p2i = pointTargetId2;
      }
    }
    if (sling.active) {
      const [a, b] = sling.anchors;
      s.sl = r2(sling.load);
      s.lax = r2(a.x); s.lay = r2(a.y); s.laz = r2(a.z);
      s.lbx = r2(b.x); s.lby = r2(b.y); s.lbz = r2(b.z);
    }
    if (swinging) {
      s.ax = r2(swing.anchor.x);
      s.ay = r2(swing.anchor.y);
      s.az = r2(swing.anchor.z);
      s.fx = r2(swing.finalAnchor.x);
      s.fy = r2(swing.finalAnchor.y);
      s.fz = r2(swing.finalAnchor.z);
      s.st = r2(swing.steerInput);
      s.sh = swing.hand;
      s.pm = swing.pumping ? 1 : 0;
      s.sk = r2(swing.skimIntensity);
      s.sv = swing.variant;
    }
    const heliSpot = heliRide.spot ?? swing.heliSpot; // hanging there, or on the way
    if (heliSpot) s.hs = heliSpot.index;
    if (moveId) {
      s.mv = moveId;
      if (moveId === MOVE.VAULT) s.vk = street.state.vault;
      s.mu = r3(moveU);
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
    if (jumpCtrl.getJumpState()) {
      s.jp = jumpCtrl.activeId;
      s.ju = r3(jumpCtrl.progress);
      s.jq = jumpCtrl.seq;
      const je = jumpCtrl.getJumpState()?.env;
      if (je?.kind) {
        s.je = je.kind === 'slingshot' ? 's' : je.kind === 'web' ? 'w' : 'g';
        s.jh = je.hand;
        s.jax = r2(je.a.x); s.jay = r2(je.a.y); s.jaz = r2(je.a.z);
        if (je.kind === 'slingshot') {
          s.jbx = r2(je.b.x); s.jby = r2(je.b.y); s.jbz = r2(je.b.z);
        }
      }
    }
    if (!grounded && !climbing && !swinging) {
      if (diving) s.dv = 1;
      if (spread > 0.02) s.sr = r2(spread);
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

  // Facades are covered in shallow billboards. Clipping the edge of one at speed should
  // deflect the body around it, not stop it dead (the sideways version of STEP_UP).
  function sideStep(axis, b) {
    if ((grounded && !swing.running) || climbing || Math.abs(vel[axis]) < RUN_MIN) return false;
    const o = axis === 'x' ? 'z' : 'x';
    const plus = b.max[o] + RADIUS + EPS - pos[o], minus = pos[o] - (b.min[o] - RADIUS - EPS);
    const shift = plus < minus ? plus : -minus;
    if (Math.abs(shift) > SIDE_STEP) return false;
    const was = pos[o];
    pos[o] += shift;
    for (let i = 0; i < near.length; i++) {
      if (overlaps(near[i])) { pos[o] = was; return false; }
    }
    if (vel[o] * shift < 0) vel[o] = 0;
    return true;
  }

  // skimming over the street on a held line, with no wish to stop
  const lowOnLine = () => swing.active && swing.latched && !swing.zipping && !keys.KeyS && pos.y < LOW_LINE;

  function moveAxis(axis, d) {
    if (d === 0) return;
    pos[axis] += d;
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      if (!overlaps(b)) continue;
      if ((grounded || lowOnLine()) && b.max.y - pos.y <= STEP_UP) { // curb / low ledge: step up
        pos.y = b.max.y;
        continue;
      }
      if (b.vehicle || b.post || b.parked || b.rail) {
        if (swing.active && !swing.zipping && sideStep(axis, b)) continue; // glance off with the line in hand
        // Street objects and railings block movement without starting a facade climb.
        pos[axis] = d > 0 ? b.min[axis] - RADIUS - EPS : b.max[axis] + RADIUS + EPS;
        vel[axis] = 0;
        continue;
      }
      if (sideStep(axis, b)) continue;
      if (d > 0) {
        pos[axis] = b.min[axis] - RADIUS - EPS;
        wallN.set(axis === 'x' ? -1 : 0, 0, axis === 'z' ? -1 : 0);
      } else {
        pos[axis] = b.max[axis] + RADIUS + EPS;
        wallN.set(axis === 'x' ? 1 : 0, 0, axis === 'z' ? 1 : 0);
      }
      // climbing, but blocked along the wall rather than into it: the side of a sign or inner corner
      if ((climbing || wallRun) && Math.abs(axis === 'x' ? climbN.x : climbN.z) < 0.5) {
        sideBox = b;
        sideN.copy(wallN);
      }
      wallBox = b;
      wallContact = true;
      contactSpeed = Math.max(contactSpeed, Math.abs(vel[axis]));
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
    groundBox = b;
  }

  function moveY(dy) {
    const prevY = pos.y;
    pos.y += dy;
    grounded = false;
    groundBox = null;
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
    if (pos.y <= 0) { // ground plane across Midtown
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
    if (qBox.min.y <= 7.2) street.addSolids(qBox, near);
    // A driver can enter the player's space even when the player is standing
    // still. Separate along the shallowest face before resolving player motion.
    for (const b of near) {
      if (!b.vehicle || !overlaps(b)) continue;
      const x = pos.x < b.vehicle.x ? b.min.x - RADIUS - EPS : b.max.x + RADIUS + EPS;
      const z = pos.z < b.vehicle.z ? b.min.z - RADIUS - EPS : b.max.z + RADIUS + EPS;
      if (Math.abs(x - pos.x) < Math.abs(z - pos.z)) pos.x = x;
      else pos.z = z;
    }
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

  // On a held line, low over the ground: upward speed that carries the feet over (or onto) the nearest
  // car, planter or ledge in the way, once it is time to spring. 0 when the way is clear.
  function hurdle() {
    const v = Math.hypot(vel.x, vel.z);
    if (v < 5 || (!grounded && pos.y > 4)) return 0;
    const reach = v * 0.4 + 3;
    const dx = (vel.x / v) * reach, dz = (vel.z / v) * reach;
    qBox.min.set(pos.x + Math.min(0, dx) - RADIUS, pos.y, pos.z + Math.min(0, dz) - RADIUS);
    qBox.max.set(pos.x + Math.max(0, dx) + RADIUS, pos.y + HURDLE, pos.z + Math.max(0, dz) + RADIUS);
    grid.queryAABB(qBox, ahead);
    street.addSolids(qBox, ahead);
    let up = 0;
    for (const b of ahead) {
      const rise = b.max.y - pos.y;
      if (b.post || rise > HURDLE || rise < (grounded ? STEP_UP : 0.03) || b.min.y > pos.y + HEIGHT) continue;
      const car = b.vehicle;
      let enter = 0, exit = Infinity;
      for (const axis of ['x', 'z']) {
        const rel = vel[axis] - (car?.[axis === 'x' ? 'vx' : 'vz'] ?? 0);
        const lo = b.min[axis] - RADIUS - pos[axis], hi = b.max[axis] + RADIUS - pos[axis];
        if (Math.abs(rel) < 0.001) { if (lo > 0 || hi < 0) exit = -1; continue; }
        enter = Math.max(enter, (rel > 0 ? lo : hi) / rel);
        exit = Math.min(exit, (rel > 0 ? hi : lo) / rel);
      }
      if (exit < enter) continue;
      const need = Math.sqrt(2 * GRAVITY * (rise + 0.5));
      const climb = (need - Math.sqrt(2 * GRAVITY * 0.5)) / GRAVITY; // s until the feet reach its top
      if (enter > climb + 0.08) continue; // not yet
      if (!grounded && vel.y * enter - 0.5 * GRAVITY * enter * enter > rise) continue; // clears it anyway
      up = Math.max(up, need);
    }
    return up;
  }

  // true when the body at pos overlaps any collider
  function blockedHere() {
    qBox.min.set(pos.x - RADIUS, pos.y, pos.z - RADIUS);
    qBox.max.set(pos.x + RADIUS, pos.y + HEIGHT, pos.z + RADIUS);
    grid.queryAABB(qBox, near);
    for (let i = 0; i < near.length; i++) if (overlaps(near[i])) return true;
    return false;
  }

  function blockedAt(x, y, z) {
    const sx = pos.x, sy = pos.y, sz = pos.z;
    pos.set(x, y, z);
    const hit = blockedHere();
    pos.set(sx, sy, sz);
    return hit;
  }

  // ---- shared perches. `crowd` lists the other heroes' feet; a perch someone holds offers the next
  // hero an alternate beside it, up to PERCH_SHARE on one spot.
  function heroesNear(x, y, z, r, dy = 1.2) {
    let n = 0;
    if (crowd) for (const p of crowd()) if (Math.hypot(p.x - x, p.z - z) < r && Math.abs(p.y - y) < dy) n++;
    return n;
  }

  // A free spot on the edge facing (dx, dz) at (x, y, z), or beside it along the same edge; null when full.
  function ledgeSlot(x, y, z, dx, dz) {
    if (!heroesNear(x, y, z, PERCH_SPACING)) return { x, z };
    const tx = -dz, tz = dx;
    for (const s of [1, -1]) {
      const ax = x + tx * s * PERCH_SPACING, az = z + tz * s * PERCH_SPACING;
      if (heroesNear(ax, y, az, PERCH_SPACING * 0.9)) continue;
      const hit = grid.raycast(_ledge.set(ax, y + 0.3, az), _down, 0.45);
      if (!hit || Math.abs(hit.point.y - y) > 0.12 || blockedAt(ax, y, az)) continue;
      if (!openBelow(ax + dx * (PERCH_INSET + 0.4), az + dz * (PERCH_INSET + 0.4), PERCH_DROP)) continue;
      return { x: ax, z: az };
    }
    return null;
  }

  // The crown of spire sp is taken: hold its shaft just below the hero on top instead.
  const _hangBox = new THREE.Box3(), _hangNear = [];
  // Half the width of the spire's own stone between heights y0 and y1, at the widest; null with none there.
  function shaftHalf(sp, y0, y1) {
    _hangBox.min.set(sp.x - 0.05, y0, sp.z - 0.05);
    _hangBox.max.set(sp.x + 0.05, y1, sp.z + 0.05);
    let hx = 0, hz = 0;
    for (const b of grid.queryAABB(_hangBox, _hangNear)) {
      if (b.spire !== sp) continue;
      hx = Math.max(hx, (b.max.x - b.min.x) / 2);
      hz = Math.max(hz, (b.max.z - b.min.z) / 2);
    }
    return hx > 0 ? Math.max(hx, hz) : null;
  }

  // Nothing but this spire where a body would hang, and air under its feet.
  function hangClear(sp, x, y, z) {
    _hangBox.min.set(x - 0.25, y + 0.05, z - 0.25);
    _hangBox.max.set(x + 0.25, y + HEIGHT - 0.1, z + 0.25);
    for (const b of grid.queryAABB(_hangBox, _hangNear)) if (b.spire !== sp) return false;
    return !grid.raycast(_probe.set(x, y + 0.1, z), _down, 0.6) && !isInSanctuary(_probe.set(x, y, z));
  }

  function clingToSpire(sp) {
    if (1 + heroesNear(sp.x, sp.y - SPIRE_CLING_DROP, sp.z, 1.4, 1.2) >= PERCH_SHARE) return false;
    const approach = Math.atan2(pos.x - sp.x, pos.z - sp.z);
    // a short pinnacle over a roof: hang higher, as long as the head stays below the hero on the crown
    for (const drop of [SPIRE_CLING_DROP, 2.3, 1.8]) {
      const y = sp.y - drop;
      const grip = shaftHalf(sp, y + 1.8, y + 2.2); // the stone where the raised hand closes on it
      const wide = shaftHalf(sp, y, y + HEIGHT);
      if (!grip) continue;
      for (const k of [0, 1, -1, 2]) {
        // Side-on to the shaft with it on the right hand, which is raised and closed on the stone; the
        // body hangs a hand's reach out, turned a little away to look over the city.
        const a = approach + k * Math.PI / 2;
        const ux = Math.sin(a), uz = Math.cos(a); // out from the axis
        const ex = -ux * Math.cos(POST_TURN) + uz * Math.sin(POST_TURN), ez = -uz * Math.cos(POST_TURN) - ux * Math.sin(POST_TURN);
        const px = sp.x + ux * (grip + 0.06), pz = sp.z + uz * (grip + 0.06); // the wrist, fingers on the surface
        const hx = px - ex * POST_GRIP[0] + ez * POST_GRIP[1], hz = pz - ez * POST_GRIP[0] - ex * POST_GRIP[1];
        if (heroesNear(hx, y, hz, 0.7, 1.2) || !hangClear(sp, hx, y, hz)) continue;
        const cx = sp.x + ux * (wide + RADIUS + EPS), cz = sp.z + uz * (wide + RADIUS + EPS); // clear of it, to let go from
        const dur = THREE.MathUtils.clamp(Math.hypot(hx - pos.x, y - pos.y, hz - pos.z) / 6, 0.25, 0.45);
        startMantle((pos.x + hx) / 2 + ux * 0.4, Math.max(pos.y, y) + 0.2, (pos.z + hz) / 2 + uz * 0.4, hx, y, hz, 0, 0, dur, 0);
        mantleCling = { sp, nx: ux, nz: uz, cx, cz, facing: Math.atan2(-ez, ex) };
        return true;
      }
    }
    return false;
  }

  // Hanging off a spire shaft: hold still. Forward climbs to the crown once it is free, back or
  // sideways lets go, Space kicks off out over the city.
  function updateSpireHang(dt, fz, rx, jump) {
    const h = spireHang;
    // the hanging body leans round the corner into the stone's square: leave from clear of it
    const leave = () => { spireHang = null; noSpirePerchT = 0.6; pos.x = h.cx; pos.z = h.cz; };
    if (jump) {
      leave();
      vel.set(h.nx * 6, 7.5, h.nz * 6);
      return;
    }
    if (fz > 0.5 && !heroesNear(h.sp.x, h.sp.y, h.sp.z, 0.6)) {
      spireHang = null;
      perchOnSpire(h.sp, { dirX: -h.nx, dirZ: -h.nz });
      return;
    }
    if (fz < -0.5 || Math.abs(rx) > 0.5) {
      leave();
      vel.set(h.nx * 1.5, 0, h.nz * 1.5);
      return;
    }
    pos.set(h.x, h.y, h.z);
    vel.set(0, 0, 0);
    grounded = false;
    groundBox = null;
    stillT = 0;
  }

  // Standing on a crown someone already holds: cling below them, or with no room left hop off it.
  function crowdedSpire(sp) {
    if (!heroesNear(sp.x, sp.y, sp.z, 0.6)) return false;
    if (clingToSpire(sp)) return true;
    let dx = pos.x - sp.x, dz = pos.z - sp.z, l = Math.hypot(dx, dz);
    if (l < 0.05) { dx = -Math.sin(facing); dz = -Math.cos(facing); l = 1; }
    vel.set((dx / l) * 3.5, 4, (dz / l) * 3.5);
    grounded = false;
    groundBox = null;
    noSpirePerchT = 0.6;
    return true;
  }

  // how far to move out along n so the body clears box b's outer face
  function clearance(b, n) {
    if (n.x > 0.5) return b.max.x + RADIUS + EPS - pos.x;
    if (n.x < -0.5) return pos.x - (b.min.x - RADIUS - EPS);
    if (n.z > 0.5) return b.max.z + RADIUS + EPS - pos.z;
    if (n.z < -0.5) return pos.z - (b.min.z - RADIUS - EPS);
    return 0;
  }

  // Compute the wall-plane heading of the controls from camera orbit so W crawls where the camera looks
  // instead of staying locked upright: looking left/right rotates sideways, looking steeply down
  // turns head-down, while default over-shoulder pitch (+0.22) facing the wall stays upright.
  function updateClimbRoll(steering = true) {
    const was = climbView;
    const p = THREE.MathUtils.clamp(pitch - 0.22, -1.35, 1.35);
    const cp = Math.cos(p), sp = Math.sin(p);
    const fx = -Math.sin(yaw) * cp;
    const fy = -sp;
    const fzCam = -Math.cos(yaw) * cp;
    const lookInto = -fx * wallN.x - fzCam * wallN.z;
    const lookRight = fx * wallN.z - fzCam * wallN.x; // screen-right along wall (-wallRight)
    const hx = lookRight;
    const hy = lookInto * 0.72 + fy;
    if (hx * hx + hy * hy > 0.0064) {
      climbView = Math.atan2(hx, hy);
    }
    // Orbiting never turns the body by itself: only the keys do. At rest the hero stays as they are and looks round.
    const orbit = wrapPi(climbView - was);
    climbFace.a = wrapPi(climbFace.a - orbit);
    if (!steering) climbHead = wrapPi(climbHead - orbit);
    climbRoll = wrapPi(climbView + climbHead);
  }

  const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  // Turn the head toward the direction held, so every crawl is a forward crawl.
  // Returns how far the body still has to come round (rad).
  function steerClimb(dt, fz, rx) {
    if (fz || rx) {
      climbHead = Math.atan2(rx, fz);
      // Close above a floor, back down the last stretch to land on the feet.
      if (Math.cos(climbView + climbHead) < -0.5 && groundClearance(FEET_FIRST) < FEET_FIRST) climbHead = wrapPi(-climbView);
      climbRoll = wrapPi(climbView + climbHead);
    }
    return climbTurn(climbFace, climbHead, dt);
  }

  // ------------------------------------------------------------- wall contact
  // Grab the wall just touched. A hard hit is braced: leftover speed along the wall
  // bleeds off over a few tenths of a second instead of vanishing.
  function startCling(inward) {
    if (!wallBox || wallBox.max.y - pos.y <= STEP_UP || isInSanctuary(pos)) return false;
    const hit = Math.hypot(inward, vel.y);
    cancelMoves();
    climbing = true;
    clearLeft = 0;
    climbHead = climbFace.a = climbFace.v = climbFace.pull = climbFace.dir = 0;
    updateClimbRoll();
    if (hit > 8) {
      absorbDur = absorbT = 0.12 + Math.min(0.25, hit / 160);
      absorbVel.copy(vel);
    }
    const prof = skin.wanted || 'incendio';
    audio.wallImpact(prof, inward / 35, 'cling');
    if (inward > 8) {
      _dustPos.set(pos.x, pos.y + 1.0, pos.z);
      attackVfx.dustBurst(_dustPos, wallN, Math.min(1, inward / 24), 'wall');
    }
    if (inward > 7) {
      shake = Math.max(shake, Math.min(0.2, inward * 0.005));
    }
    vel.set(0, 0, 0);
    stroke = 1;
    return true;
  }

  // Follow a curve from the current position over an edge (apex) to the standing spot.
  function startMantle(apexX, apexY, apexZ, endX, endY, endZ, exitX, exitZ, dur, ease) {
    cancelMoves();
    climbing = false;
    grounded = false;
    mantleT = 0;
    mantlePerch = null;
    mantleDur = dur;
    mantleEase = ease; // 0 = carry the entry speed through, 1 = start from a hang
    mantleA.copy(pos);
    mantleB.set(apexX, apexY, apexZ);
    mantleC.set(endX, endY, endZ);
    mantleExit.set(exitX, 0, exitZ);
  }

  // Find a solid floor surface at (x, z) at or just below `topY` (handles thin roof parapets).
  // Returns floor Y, or -Infinity if no valid surface exists within `maxDrop`.
  function findLandingFloor(x, topY, z, maxDrop = 2.0) {
    _probe.set(x, topY + 0.25, z);
    _dir.set(0, -1, 0);
    const hit = grid.raycast(_probe, _dir, maxDrop + 0.25);
    if (!hit || hit.normal.y < 0.5) return -Infinity;
    const fy = hit.point.y;
    if (fy > topY + 0.05) return -Infinity;
    if (topY > 3 && fy <= 0.25) return -Infinity;
    return fy;
  }

  // Distance to the nearest walkable roof or street directly below the hero (within `maxDist`).
  function groundClearance(maxDist) {
    let best = pos.y < maxDist ? pos.y : Infinity;
    _probe.set(pos.x, pos.y + 0.15, pos.z);
    _dir.set(0, -1, 0);
    const limit = Math.min(maxDist, best);
    if (limit <= 0) return 0;
    const hit = grid.raycast(_probe, _dir, limit + 0.15);
    if (hit && hit.normal.y > 0.5) best = Math.min(best, Math.max(0, hit.distance - 0.15));
    return best;
  }

  // Mantle the lip of the wall just touched, carrying speed over it. False if there is no room.
  function mantleLip(inward, dur) {
    if (!wallBox) return false;
    if (wallBox.spire) {
      const sp = wallBox.spire; // climbing up under someone on the crown: stay on the shaft
      return pos.y >= sp.y - LIP - 0.5 && !heroesNear(sp.x, sp.y, sp.z, 0.6) && perchOnSpire(sp, { dirX: -wallN.x, dirZ: -wallN.z });
    }
    const top = wallBox.max.y;
    const keepX = vel.x - wallN.x * (vel.x * wallN.x + vel.z * wallN.z);
    const keepZ = vel.z - wallN.z * (vel.x * wallN.x + vel.z * wallN.z);
    const carry = THREE.MathUtils.clamp(inward * 0.6, 3, 14);
    for (let k = 0; k < 2; k++) {
      // k = 0 lands just inside flat roofs; k = 1 steps clear of thin 0.4 m parapet walls onto the deck
      const stepIn = RADIUS + (k === 0 ? 0.45 : 0.95);
      const ex = pos.x - wallN.x * stepIn + keepX * dur;
      const ez = pos.z - wallN.z * stepIn + keepZ * dur;
      const fy = findLandingFloor(ex, top, ez, 2.0);
      if (fy === -Infinity || blockedAt(ex, fy, ez)) continue;
      const apexIn = k === 0 ? 0 : 0.55;
      const apexY = Math.min(top + 2.5, Math.max(top + 0.5, 2 * (top + 0.18) - 0.5 * (pos.y + fy)));
      startMantle(
        pos.x - wallN.x * apexIn + keepX * dur * 0.5,
        apexY,
        pos.z - wallN.z * apexIn + keepZ * dur * 0.5,
        ex, fy, ez,
        keepX - wallN.x * carry, keepZ - wallN.z * carry,
        dur, inward > 6 ? 0 : 1,
      );
      audio.mantle(skin.wanted || 'incendio');
      return true;
    }
    return false;
  }

  // Zip arrival: sling over the edge of box b at `edge`, keeping part of the zip speed.
  function vaultOnto(b, edge) {
    const speed = vel.length();
    if (b?.heli) {
      shake = Math.max(shake, 0.1);
      onAuraEvent?.('heli_grab', { pos, charId: skin.wanted || 'incendio' });
      return heliRide.start(b.spot);
    }
    if (b?.spire) {
      let dx = vel.x, dz = vel.z;
      if (Math.hypot(dx, dz) < 1.5) { dx = b.spire.x - pos.x; dz = b.spire.z - pos.z; }
      return perchOnSpire(b.spire, { fromZip: true, speed, dirX: dx, dirZ: dz });
    }
    const cx = (b.min.x + b.max.x) * 0.5 - edge.x, cz = (b.min.z + b.max.z) * 0.5 - edge.z;
    let dx = vel.x, dz = vel.z;
    let l = Math.hypot(dx, dz);
    if (l < 2) {
      dx = edge.x - pos.x; dz = edge.z - pos.z;
      l = Math.hypot(dx, dz);
    }
    const r = RADIUS + 0.05;
    const wideX = b.max.x - b.min.x >= r * 2;
    const wideZ = b.max.z - b.min.z >= r * 2;
    if (l < 0.2 || (wideX && wideZ && dx * cx + dz * cz <= 0)) {
      dx = cx; dz = cz; l = Math.hypot(dx, dz) || 1;
    }
    dx /= l; dz /= l;

    const tryDir = (dirX, dirZ) => {
      for (let reach = 1.65; reach >= 0.7; reach -= 0.45) {
        let ex = edge.x + dirX * reach;
        let ez = edge.z + dirZ * reach;
        if (wideX && wideZ) {
          ex = Math.min(b.max.x - r, Math.max(b.min.x + r, ex));
          ez = Math.min(b.max.z - r, Math.max(b.min.z + r, ez));
        }
        const fy = findLandingFloor(ex, b.max.y, ez, 2.0);
        if (fy === -Infinity || blockedAt(ex, fy, ez)) continue;
        const carry = THREE.MathUtils.clamp(speed * 0.4, 7, 20);
        const apexY = Math.min(b.max.y + 2.5, Math.max(b.max.y + 0.6, 2 * (b.max.y + 0.18) - 0.5 * (pos.y + fy)));
        // the curve leaves at 2 * |apex - start| / dur: match that to the zip speed
        const lift = Math.hypot(edge.x - pos.x, apexY - pos.y, edge.z - pos.z);
        const dur = THREE.MathUtils.clamp(2 * lift / Math.max(speed, 1), 0.15, 0.32);
        startMantle(edge.x, apexY, edge.z, ex, fy, ez, dirX * carry, dirZ * carry, dur, 0);
        mantleFromZip = true;
        mantleZipSpeed = Math.max(speed, 26);
        return true;
      }
      return false;
    };

    if (tryDir(dx, dz)) return true;
    // Thin parapet rim approached steeply or at a glancing angle: probe perpendicular into the roof deck
    if (!wideX) {
      const s = edge.x >= pos.x ? 1 : -1;
      if (tryDir(s, 0) || tryDir(-s, 0)) return true;
    }
    if (!wideZ) {
      const s = edge.z >= pos.z ? 1 : -1;
      if (tryDir(0, s) || tryDir(0, -s)) return true;
    }
    return false;
  }

  // ------------------------------------------------------------- ledges
  const _ledge = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);

  // Open air from `depth` below (x, z) up to the hero's feet?
  function openBelow(x, z, depth) {
    if (pos.y < depth) return false;
    _ledge.set(x, pos.y + 0.1, z);
    return !grid.raycast(_ledge, _down, depth + 0.1);
  }

  // Metres from the body centre to a roof edge along the axis (dx, dz) with the city below
  // it, or null. Negative when the centre already hangs over.
  function ledgeAhead(dx, dz) {
    let edge = null;
    for (let d = -0.35; d <= PERCH_REACH; d += 0.15) {
      _ledge.set(pos.x + dx * d, pos.y + STEP_UP, pos.z + dz * d);
      const hit = grid.raycast(_ledge, _down, STEP_UP + 0.1);
      if (!hit) { if (edge === null) continue; break; } // a thin parapet starts part-way
      const b = hit.box;
      edge = dx > 0 ? b.max.x - pos.x : dx < 0 ? pos.x - b.min.x : dz > 0 ? b.max.z - pos.z : pos.z - b.min.z;
    }
    if (edge === null || edge > PERCH_REACH) return null;
    for (const out of [0.4, 1.4]) if (!openBelow(pos.x + dx * (edge + out), pos.z + dz * (edge + out), PERCH_DROP)) return null;
    _ledge.set(pos.x, pos.y + 0.9, pos.z);
    _dir.set(dx, 0, dz);
    return grid.raycast(_ledge, _dir, 4) ? null : edge; // nothing to see with a wall in the way
  }

  // A corner of the building near the spot (x, z) on the edge facing (dx, dz), its top at height y:
  // { x, z, dx, dz } of the best seat in the city, looking out diagonally, or null.
  function cornerNear(x, y, z, dx, dz) {
    const lx = Math.abs(dz), lz = Math.abs(dx); // along the edge
    let best = null, bestD = Infinity;
    for (const s of [1, -1]) {
      let end = null;
      for (let d = 0; d <= PERCH_CORNER + 0.2; d += 0.1) {
        const hit = grid.raycast(_ledge.set(x + lx * s * d, y + 0.2, z + lz * s * d), _down, 0.3);
        if (!hit) break;
        const b = hit.box;
        end = s * (lx ? (s > 0 ? b.max.x : b.min.x) - x : (s > 0 ? b.max.z : b.min.z) - z);
      }
      if (end === null || end > PERCH_CORNER || end >= bestD) continue;
      const at = end - PERCH_INSET, cx = x + lx * s * at, cz = z + lz * s * at;
      const ox = (dx + lx * s) * Math.SQRT1_2, oz = (dz + lz * s) * Math.SQRT1_2;
      const open = [0.4, 1.4].every((o) => openBelow(x + lx * s * (end + o), z + lz * s * (end + o), PERCH_DROP)
        && openBelow(cx + ox * (o + 0.3), cz + oz * (o + 0.3), PERCH_DROP));
      if (!open || grid.raycast(_ledge.set(cx, y + 0.9, cz), _dir.set(ox, 0, oz), 4)) continue;
      best = { x: cx, z: cz, dx: ox, dz: oz };
      bestD = end;
    }
    return best;
  }

  // Standing still near a drop: pick the edge the hero faces, or after a while any edge.
  function findPerch(dt) {
    stillT += dt;
    if (stillT < PERCH_WAIT || (ledgeT -= dt) > 0) return;
    ledgeT = 0.2;
    let best = -Infinity;
    for (let k = 0; k < 4; k++) {
      const dx = k === 0 ? 1 : k === 1 ? -1 : 0, dz = k === 2 ? 1 : k === 3 ? -1 : 0;
      const facingIt = Math.sin(facing) * dx + Math.cos(facing) * dz;
      if (facingIt < 0.3 && stillT < PERCH_WAIT_BEHIND) continue;
      const edge = ledgeAhead(dx, dz);
      if (edge === null || facingIt - edge <= best) continue;
      best = facingIt - edge;
      perchGap = edge - PERCH_INSET;
      perchDir.set(dx, 0, dz);
    }
    if (best === -Infinity) return;
    const sx = pos.x + perchDir.x * perchGap, sz = pos.z + perchDir.z * perchGap;
    perchCorner = cornerNear(sx, pos.y, sz, perchDir.x, perchDir.z);
    if (perchCorner && heroesNear(perchCorner.x, pos.y, perchCorner.z, PERCH_SPACING)) perchCorner = null;
    perchSlot = null;
    if (perchCorner) {
      perchDir.set(perchCorner.dx, 0, perchCorner.dz);
      perchGap = Math.hypot(perchCorner.x - pos.x, perchCorner.z - pos.z);
    } else {
      const slot = ledgeSlot(sx, pos.y, sz, perchDir.x, perchDir.z);
      if (!slot) { ledgeT = 1; return; } // full: look again in a moment
      if (slot.x !== sx || slot.z !== sz) perchSlot = slot;
    }
    perching = true;
    perchLatch = false;
  }

  // Arc cleanly onto the crown of a spire or pinnacle and perch there.
  function perchOnSpire(sp, { fromZip = false, speed = 0, dirX = 0, dirZ = 0 } = {}) {
    if (!sp || blockedAt(sp.x, sp.y, sp.z)) return false;
    if (heroesNear(sp.x, sp.y, sp.z, 0.6)) return clingToSpire(sp);
    let dx = dirX, dz = dirZ;
    let dl = Math.hypot(dx, dz);
    if (dl < 0.1) { dx = sp.x - pos.x; dz = sp.z - pos.z; dl = Math.hypot(dx, dz); }
    if (dl < 0.1) { dx = Math.sin(facing); dz = Math.cos(facing); dl = Math.hypot(dx, dz) || 1; }
    dx /= dl; dz /= dl;
    const dist = Math.hypot(sp.x - pos.x, sp.y - pos.y, sp.z - pos.z);
    const apexY = pos.y > sp.y + 0.5
      ? Math.max(pos.y, sp.y) + 0.2
      : sp.y + Math.min(1.4, Math.max(0.42, (sp.y - pos.y) * 0.35 + 0.45));
    const over = pos.y < sp.y + 0.1 && Math.hypot(sp.x - pos.x, sp.z - pos.z) < 1.3;
    const dur = over
      ? THREE.MathUtils.clamp(0.3 + 0.1 * (sp.y - pos.y), 0.32, 0.46)
      : fromZip
        ? THREE.MathUtils.clamp(dist / Math.max(speed, 12), 0.18, 0.3)
        : THREE.MathUtils.clamp(dist / 6.5, 0.2, 0.32);
    startMantle((pos.x + sp.x) * 0.5, over ? sp.y + 0.24 : apexY, (pos.z + sp.z) * 0.5, sp.x, sp.y, sp.z, 0, 0, dur, fromZip ? 0 : 1);
    mantlePerch = over ? 'over' : 'glide';
    if (fromZip) {
      mantleFromZip = true;
      mantleZipSpeed = Math.max(speed, 26);
    }
    noSpirePerchT = 0;
    perching = true;
    perchSpire = sp;
    perchCorner = null;
    perchLatch = true;
    perchGap = 0;
    perchDir.set(dx, 0, dz);
    if (!fromZip) audio.land(skin.wanted || 'incendio', 4, 'soft');
    return true;
  }

  // s until a jump rising at `up` comes back down to height y, or 0 when it never gets there
  function hopTime(up, y) {
    const d = up * up - 2 * HOP_FALL * (y - pos.y);
    return d < 0 ? 0 : (up + Math.sqrt(d)) / HOP_FALL;
  }

  // A double jump heading (dir) roughly at a free spire within reach is thrown just hard enough to come
  // down on its crown. Returns the launch velocity, or null to leave the jump alone. `up`: its usual lift.
  function hopToSpire(dir, up) {
    hopSpire = null;
    if (!grid.spires) return null;
    let best = Infinity;
    for (const sp of grid.spires) {
      const dx = sp.x - pos.x, dz = sp.z - pos.z, d = Math.hypot(dx, dz), rise = sp.y - pos.y;
      if (d < HOP_MIN || d > HOP_MAX || rise < -HOP_DROP) continue;
      const cos = (dx * dir.x + dz * dir.z) / d;
      const score = (1 - cos) * 100 + d * 0.25 + Math.max(0, -rise) * 0.5; // straight ahead first, then near, then not far below
      if (cos < HOP_CONE || score >= best) continue;
      // no more lift than it takes to clear the crown and get across in time
      let vy = Math.max(up, Math.sqrt(2 * GRAVITY * Math.max(0, rise + 0.6)));
      while (vy < HOP_UP && d / (hopTime(vy, sp.y) || 1e-3) > HOP_SPEED * 0.75) vy = Math.min(HOP_UP, vy + 0.5);
      const t = hopTime(vy, sp.y);
      if (!t || vy > Math.max(up, HOP_UP) || d / t > HOP_SPEED) continue;
      const vx = dx / t, vz = dz / t;
      if (Math.hypot(vx - vel.x, vz - vel.z) > AIR.JUMP_PUSH) continue; // too fast to be turned onto it
      if (heroesNear(sp.x, sp.y, sp.z, 0.6) || blockedAt(sp.x, sp.y, sp.z)) continue;
      let clear = true;
      for (let s = 0.05; clear && s < t - 0.06; s += 0.04) {
        clear = !blockedAt(pos.x + vx * s, pos.y + vy * s - HOP_FALL * s * s / 2, pos.z + vz * s);
      }
      if (!clear) continue;
      best = score;
      hopSpire = sp;
      hopVel.set(vx, vy, vz);
    }
    return hopSpire && hopVel;
  }

  // On the way there, keep the body on course until aimForSpire takes the last steps. Steering away calls it off.
  function steerHop(hasInput) {
    if (!hopSpire) return;
    const dx = hopSpire.x - pos.x, dz = hopSpire.z - pos.z, d = Math.hypot(dx, dz);
    const t = hopTime(vel.y, hopSpire.y);
    if (t <= 0 || (hasInput && d > 1 && _move.x * dx + _move.z * dz < 0.3 * d) || heroesNear(hopSpire.x, hopSpire.y, hopSpire.z, 0.6)) {
      hopSpire = null;
      return;
    }
    const v = Math.min(d / Math.max(t, 1 / 60), HOP_SPEED + 4);
    if (d > 1e-3) { vel.x = dx / d * v; vel.z = dz / d * v; }
  }

  // About to come down on a spire tip: draw the feet in over it, so they meet the crown and not its side.
  function aimForSpire(dt) {
    alightIn = Infinity;
    if (vel.y > -2 || noSpirePerchT > 0 || !grid.spires) return;
    for (const sp of grid.spires) {
      const t = (pos.y - sp.y) / -vel.y; // close enough over the last fraction of a second
      if (t < 0 || t > ALIGHT_TIME) continue;
      const dx = sp.x - pos.x, dz = sp.z - pos.z;
      if (Math.hypot(dx - vel.x * t, dz - vel.z * t) > 0.55 || blockedAt(sp.x, sp.y, sp.z) || heroesNear(sp.x, sp.y, sp.z, 0.6)) continue;
      const k = 1 - Math.exp(-dt * 30), left = Math.max(t, dt);
      vel.x += (dx / left - vel.x) * k;
      vel.z += (dz / left - vel.z) * k;
      alightIn = t;
      return;
    }
  }

  // A glancing sprint from the deck steps up in stride. A square approach
  // still goes to the normal perch, ready to dive off.
  function runOntoRim() {
    const b = wallBox;
    if (!b.rim || !grounded || b.max.y - pos.y > PERCH_LIP) return false;
    const alongX = Math.abs(wallN.z) > 0.5;
    const along = alongX ? _move.x : _move.z;
    if (Math.abs(along) < 0.68 || _move.dot(wallN) >= 0) return false;
    const speed = Math.hypot(vel.x, vel.z, contactSpeed);
    if (speed < 4) return false;
    const vx = alongX ? Math.sign(along) * speed : 0;
    const vz = alongX ? 0 : Math.sign(along) * speed;
    const dur = 0.2;
    const x = alongX ? pos.x + vx * dur : (b.min.x + b.max.x) / 2;
    const z = alongX ? (b.min.z + b.max.z) / 2 : pos.z + vz * dur;
    if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z || blockedAt(x, b.max.y, z)) return false;
    startMantle((pos.x + x) / 2, b.max.y + 0.35, (pos.z + z) / 2, x, b.max.y, z, vx, vz, dur, 0);
    audio.vault?.();
    return true;
  }

  // Pushing into a parapet from the roof side: spring onto it instead of climbing over and off.
  function perchOnLip() {
    const b = wallBox, height = b.max.y - pos.y;
    if (b.spire) {
      if (!b.spireTip || height > PERCH_LIP) return false;
      return perchOnSpire(b.spire, { dirX: -wallN.x, dirZ: -wallN.z });
    }
    if (height > PERCH_LIP) return false;
    const dx = -wallN.x, dz = -wallN.z;
    const edge = dx > 0.5 ? b.max.x - pos.x : dx < -0.5 ? pos.x - b.min.x : dz > 0.5 ? b.max.z - pos.z : pos.z - b.min.z;
    if (edge > RADIUS + 1) return false; // a step up, not a parapet
    for (const out of [0.4, 1.4]) if (!openBelow(pos.x + dx * (edge + out), pos.z + dz * (edge + out), PERCH_DROP)) return false;
    let ex = pos.x + dx * (edge - PERCH_INSET), ez = pos.z + dz * (edge - PERCH_INSET);
    const top = b.max.y;
    perchCorner = cornerNear(ex, top, ez, dx, dz);
    if (perchCorner && !blockedAt(perchCorner.x, top, perchCorner.z) && !heroesNear(perchCorner.x, top, perchCorner.z, PERCH_SPACING)) {
      ex = perchCorner.x; ez = perchCorner.z;
    } else perchCorner = null;
    perchSlot = null;
    if (!perchCorner) {
      const slot = ledgeSlot(ex, top, ez, dx, dz);
      if (!slot) return false;
      if (slot.x !== ex || slot.z !== ez) perchSlot = slot;
      ex = slot.x; ez = slot.z;
    }
    if (blockedAt(ex, top, ez)) return false;
    startMantle(pos.x + dx * 0.15, top + 0.45, pos.z + dz * 0.15, ex, top, ez, 0, 0, 0.3 + 0.08 * height, 1);
    mantleB.y = top + 0.24;
    mantlePerch = 'over';
    perching = true;
    perchLatch = true;
    perchGap = 0;
    perchDir.set(perchCorner?.dx ?? dx, 0, perchCorner?.dz ?? dz);
    audio.vault?.();
    return true;
  }

  // Ease onto the edge and stay there. False once the hero should move off.
  function updatePerch(dt, hasInput) {
    if (!hasInput || (!perchSpire && Math.abs(_move.dot(perchDir)) < 0.55)) perchLatch = false;
    if ((hasInput && !perchLatch) || pointWanted) {
      if (perchSpire) noSpirePerchT = 0.45;
      perching = false;
      perchSpire = null;
      stillT = 0;
      return false;
    }
    if (perchSpire) {
      const tx = perchSpire.x - pos.x, tz = perchSpire.z - pos.z;
      perchGap = Math.hypot(tx, tz);
      if (perchGap > 1.2) { perching = false; perchSpire = null; stillT = 0; return false; }
      const k = perchGap < 0.015 ? 0 : Math.min(perchGap * 16, 6) / perchGap;
      vel.x = tx * k;
      vel.z = tz * k;
      sliding = false;
      return true;
    }
    if (perchCorner) {
      const tx = perchCorner.x - pos.x, tz = perchCorner.z - pos.z;
      perchGap = Math.hypot(tx, tz);
      if (perchGap > PERCH_CORNER + PERCH_REACH + 0.5) { perching = false; stillT = 0; return false; } // knocked away
      const k = perchGap < 0.02 ? 0 : Math.min(perchGap * 5, 1.8) / perchGap;
      vel.x = tx * k;
      vel.z = tz * k;
      sliding = false;
      return true;
    }
    const edge = ledgeAhead(perchDir.x, perchDir.z);
    if (edge === null) { perching = false; stillT = 0; return false; }
    perchGap = edge - PERCH_INSET;
    const v = Math.abs(perchGap) < 0.02 ? 0 : THREE.MathUtils.clamp(perchGap * 5, -0.45, 1.8);
    vel.x = perchDir.x * v;
    vel.z = perchDir.z * v;
    if (perchSlot) { // slide along the edge to the alternate beside the hero who has the spot
      const tx = -perchDir.z, tz = perchDir.x;
      const along = (perchSlot.x - pos.x) * tx + (perchSlot.z - pos.z) * tz;
      const w = Math.abs(along) < 0.02 ? 0 : THREE.MathUtils.clamp(along * 5, -1.8, 1.8);
      vel.x += tx * w;
      vel.z += tz * w;
    }
    sliding = false;
    return true;
  }

  // Space on a perch: dive off it. False when the drop is too short or the hero wants to go back.
  function leapOffLedge(hasInput) {
    _ledge.copy(hasInput ? _move : perchDir);
    if (!perchSpire) {
      const out = _ledge.dot(perchDir);
      if (out < 0.3) return false;
    }
    const dx = _ledge.x, dz = _ledge.z;
    const checks = perchSpire ? [6, 11, 16] : [2, 6, 11, 16];
    for (const d of checks) if (!openBelow(pos.x + dx * d, pos.z + dz * d, LEAP_DROP)) return false;
    jumpCtrl.doLedgeLeap(vel, dx, dz);
    if (perchSpire) noSpirePerchT = 0.45;
    perching = false;
    perchSpire = null;
    grounded = false;
    return true;
  }

  // X on a roof edge or a fire escape: dive over it and hang upside down on a web stuck to the edge.
  function hangOnLine() {
    if (heliRide.active) {
      const { spot } = heliRide;
      heliRide.stop();
      swing.hangFrom(ctx, null, spot.heading, spot.heading, spot);
      return;
    }
    if (!grounded || perchSpire || combat.active || swing.active || mantleT >= 0 || recoverT > 0 || tumbleT >= 0 || pointWanted) return;
    // on a corner two edges will do: take the one being looked at
    const lx = perching ? perchDir.x : Math.sin(facing), lz = perching ? perchDir.z : Math.cos(facing);
    let best = null, bestDot = 0.3;
    for (let k = 0; k < 4; k++) {
      const dx = k === 0 ? 1 : k === 1 ? -1 : 0, dz = k === 2 ? 1 : k === 3 ? -1 : 0;
      const dot = dx * lx + dz * lz + 0.1 * (dx * _fwd.x + dz * _fwd.z);
      if (dot <= bestDot) continue;
      const edge = ledgeAhead(dx, dz);
      const hold = edge === null ? null : findLineHold(grid, pos, dx, dz, edge, 4.5);
      if (!hold || heroesNear(hold.x + dx * LINE_OUT, hold.y - 4.5, hold.z + dz * LINE_OUT, PERCH_SPACING, 3)) continue;
      best = hold;
      bestDot = dot;
    }
    if (!best) return;
    jumpCtrl.cancelCharge();
    cancelMoves();
    grounded = false;
    groundBox = null;
    const out = Math.atan2(best.nx, best.nz);
    swing.hangFrom(ctx, best, out, out + Math.PI);
    turnCamera(out + 0.5); // round to where the hero's face will be
  }

  function turnCamera(to) { lineCamRem = cameraMotion ? wrapPi(to - yaw) : 0; }

  // Reeled right in: back onto the edge, or the bar. False while someone else is standing there.
  function climbOffLine(hold) {
    if (!hold) {
      const spot = swing.heliSpot;
      swing.cancel(ctx);
      heliRide.start(spot);
      return true;
    }
    const { x, y, z, nx, nz } = hold, ex = x - nx * PERCH_INSET, ez = z - nz * PERCH_INSET;
    if (blockedAt(ex, y, ez) || heroesNear(ex, y, ez, PERCH_SPACING * 0.9)) return false;
    swing.cancel(ctx);
    startMantle(pos.x, y + 0.4, pos.z, ex, y, ez, 0, 0, 0.65, 1);
    mantlePerch = 'over';
    perching = true;
    perchLatch = true;
    perchCorner = perchSlot = null;
    perchGap = 0;
    perchDir.set(nx, 0, nz);
    turnCamera(Math.atan2(-nx, -nz));
    return true;
  }

  function leapOffLine(nx, nz, carry) {
    vel.set(nx * 11, 7, nz * 11);
    if (carry) vel.add(carry);
    turnCamera(Math.atan2(-nx, -nz));
    jumpCtrl.launchContact();
  }

  let look = null;
  const _look = new THREE.Vector3(), _survey = new THREE.Vector3();

  // Timed Point-Launch: Space on zip roof arrival, mid-zip-vault, or just after landing off a zip
  // cancels the speed-cut and slingshots the hero straight back into the skyline.
  function tryPointLaunch(anchorPos = null, zipSpeed = 0) {
    const launchSpd = Math.max(zipSpeed, mantleZipSpeed, vel.length(), 26);
    let dx = 0, dz = 0;
    if (_move.lengthSq() > 0.01) {
      dx = _move.x; dz = _move.z;
    } else if (Math.hypot(mantleExit.x, mantleExit.z) > 1 && mantleT >= 0) {
      const ml = Math.hypot(mantleExit.x, mantleExit.z);
      dx = mantleExit.x / ml; dz = mantleExit.z / ml;
    } else if (Math.hypot(vel.x, vel.z) > 2) {
      const vl = Math.hypot(vel.x, vel.z);
      dx = vel.x / vl; dz = vel.z / vl;
    } else {
      dx = _fwd.x; dz = _fwd.z;
    }
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl; dz /= dl;
    if (anchorPos && pos.y < anchorPos.y - 0.1) {
      // Lift cleanly over the parapet lip when launching just before cresting
      pos.y = Math.max(pos.y, Math.min(anchorPos.y + 0.15, pos.y + 1.4));
    }
    cancelMoves();
    climbing = false;
    grounded = false;
    pointLaunchGrace = 0;
    mantleFromZip = false;
    mantleZipSpeed = 0;
    noClimbTimer = 0.34;
    facing = Math.atan2(dx, dz);
    const ok = jumpCtrl.doPointLaunch(pos, vel, dx, dz, launchSpd);
    if (ok) {
      resources.onPointLaunch();
      releaseLag = 1.0;
      onTimePulse?.(0.042, 0.38);
      onAuraEvent?.('point_launch', { pos, charId: skin.wanted || 'incendio' });
    }
    return ok;
  }

  // A deep overhang (a landing, a marquee) would stop a crawl dead. Throw the body out around it instead:
  // off the wall, a hand over its edge, and back onto the wall above, in one arc.
  function swingAround(box, sideX, sideZ) {
    const n = climbN, out = clearance(box, n);
    if (out <= LEAN_MAX || out > MAX_CLEAR || box.spire) return false;
    const top = box.max.y, inX = -n.x, inZ = -n.z;
    if (box.min.y - HEIGHT < pos.y - 0.1) return false;
    _dir.set(0, 1, 0);
    // room to come up past the edge
    const edgeX = pos.x + n.x * (out + 0.1), edgeZ = pos.z + n.z * (out + 0.1);
    for (const rise of SWING_RISES) {
      const y = top + rise, high = y + HEIGHT - pos.y;
      let clear = true;
      for (const k of [-1, 0, 1]) {
        _probe.set(edgeX + n.z * k * (RADIUS - 0.05), pos.y, edgeZ - n.x * k * (RADIUS - 0.05));
        if (grid.raycast(_probe, _dir, high)) clear = false;
      }
      if (!clear) continue;
      for (const s of sideX || sideZ ? [1, 0] : [0]) {
        const x = pos.x + sideX * s, z = pos.z + sideZ * s;
        // the wall behind it has to go on, high enough to hold and not just the rim of a roof
        _probe.set(x + n.x * out, y + 1, z + n.z * out);
        _move.set(inX, 0, inZ);
        const hit = grid.raycast(_probe, _move, out + RADIUS + REACH);
        if (!hit || hit.normal.dot(n) < 0.9 || hit.box.spire || hit.box.max.y - y <= LIP) continue;
        const back = out - (hit.distance - RADIUS - EPS); // from where the climb is now
        if (blockedAt(x + n.x * back, y, z + n.z * back)) continue;
        const far = Math.hypot(y - pos.y, 0.6 * (2 * out - back));
        const v0 = Math.max(0, vel.y);
        startMantle(pos.x, y, pos.z, x + n.x * back, y, z + n.z * back, 0, 0, THREE.MathUtils.clamp(far / SWING_PACE, 0.5, 0.9), 0);
        mantlePerch = 'swing';
        Object.assign(overhang, { out: out + 0.1, back, mid: box.min.y - HEIGHT + 0.12, v0, sideX: sideX * s, sideZ: sideZ * s, box, wall: hit.box });
        overhang.n.copy(n);
        wallN.copy(n);
        audio.mantle(skin.wanted || 'incendio');
        return true;
      }
    }
    return false;
  }

  const hermite = (a, b, va, vb, t) => {
    const u = 1 - t;
    return a * u * u * (1 + 2 * t) + va * t * u * u + b * t * t * (3 - 2 * t) - vb * t * t * u;
  };
  function followOverhang(p) {
    const o = overhang, turn = 0.4, y1 = mantleC.y; // turn: the part spent getting out from under it
    const vMid = (y1 - o.mid) / (1 - turn) * 1.15; // through the pull, per unit of p
    pos.y = p < turn ? hermite(mantleA.y, o.mid, o.v0 * mantleDur * turn, vMid * turn, p / turn)
      : hermite(o.mid, y1, vMid * (1 - turn), CLIMB_SPEED * mantleDur * (1 - turn), (p - turn) / (1 - turn));
    const leave = THREE.MathUtils.smoothstep(p, 0, turn), come = THREE.MathUtils.smoothstep(p, 0.6, 1);
    const off = o.out * leave + (o.back - o.out) * come;
    pos.x = mantleA.x + o.n.x * off + o.sideX * p;
    pos.z = mantleA.z + o.n.z * off + o.sideZ * p;
    // the hands take the edge as it comes in reach and let go once they have pushed down past the hips
    const above = o.box.max.y - pos.y, edge = o.out - 0.1 - RADIUS - EPS - 0.05;
    o.weight = THREE.MathUtils.smoothstep(-above, -2.35, -1.95) * (1 - THREE.MathUtils.smoothstep(-above, -0.85, -0.45));
    o.grip.set(mantleA.x + o.n.x * edge + o.sideX * p, o.box.max.y, mantleA.z + o.n.z * edge + o.sideZ * p);
  }

  function updateMantle(dt) {
    const sx = pos.x, sy = pos.y, sz = pos.z;
    mantleT += dt;
    const p = Math.min(1, mantleT / mantleDur);
    const t = p + (p * p * (3 - 2 * p) - p) * mantleEase;
    const a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
    if (mantlePerch === 'swing') followOverhang(p);
    else if (mantlePerch === 'over') {
      // clear the stone before crossing it, so neither the trunk nor the shins pass through
      const up = Math.min(1, p / 0.55), down = Math.max(0, (p - 0.55) / 0.45);
      // a finial is wider than the shaft below it: swing out around it on the way up
      const around = perchSpire ? 0.35 * Math.sin(Math.PI * Math.min(1, p / 0.5)) : 0;
      const across = THREE.MathUtils.smoothstep(p, 0.34, 0.94) - around;
      pos.x = mantleA.x + (mantleC.x - mantleA.x) * across;
      pos.z = mantleA.z + (mantleC.z - mantleA.z) * across;
      pos.y = mantleA.y + (mantleB.y - mantleA.y) * (1 - (1 - up) ** 2) - (mantleB.y - mantleC.y) * down * down;
    } else {
      pos.x = mantleA.x * a + mantleB.x * b + mantleC.x * c;
      pos.y = mantleA.y * a + mantleB.y * b + mantleC.y * c;
      pos.z = mantleA.z * a + mantleB.z * b + mantleC.z * c;
    }
    if (p >= 1 && mantlePerch === 'swing') {
      mantleT = -1;
      mantlePerch = null;
      wallBox = overhang.wall;
      wallN.copy(overhang.n);
      grounded = false;
      if (startCling(0)) vel.y = CLIMB_SPEED; // hands on and straight into the next pull
    } else if (p >= 1 && mantleCling) {
      const { sp, nx, nz, cx, cz, facing: hangFacing } = mantleCling;
      mantleT = -1;
      mantleFromZip = false;
      mantleCling = null;
      grounded = false;
      groundBox = null;
      vel.set(0, 0, 0);
      spireHang = { sp, x: pos.x, y: pos.y, z: pos.z, nx, nz, cx, cz, facing: hangFacing };
      audio.land(skin.wanted || 'incendio', 3, 'soft');
    } else if (p >= 1) {
      const wasZip = mantleFromZip;
      mantleT = -1;
      mantleFromZip = false;
      if (wasZip) pointLaunchGrace = 0.18;
      vel.copy(mantleExit);
      grounded = true;
      if (perchSpire?.tipBox) groundBox = perchSpire.tipBox;
      else groundBox = grid.raycast(_probe.copy(pos).addScaledVector(_upVec, 0.1), _down, 0.2)?.box ?? null;
      noClimbTimer = 0.3;
    } else if (dt > 0) {
      vel.set((pos.x - sx) / dt, (pos.y - sy) / dt, (pos.z - sz) / dt);
    }
  }

  // Mostly sideways along the wall just touched, rather than into it or straight down it.
  function isGlancing(inward) {
    const tang = Math.hypot(vel.x, vel.z);
    return tang >= RUN_MIN && inward <= tang * 1.2 && Math.abs(vel.y) < tang * 1.6 + 6;
  }

  function startWallRun(inward, vertical = false, fromClimb = false) {
    if (!wallBox || wallBox.max.y - pos.y <= LIP || isInSanctuary(pos)) return false;
    const wasGround = grounded;
    const tang = Math.hypot(vel.x, vel.z);
    cancelMoves();
    climbing = false;
    grounded = false;
    wallRun = true;
    wallRunT = 0;
    wallRunVert = vertical;
    wallRunSprinted = vertical && (fromClimb || Boolean((keys.ShiftLeft || keys.ShiftRight) && keys.KeyW));
    if (vertical) {
      // Redirect forward sprint/swing momentum upward along the facade (or launch smoothly from a climb)
      const launch = fromClimb ? 7.5 : THREE.MathUtils.clamp(inward * 0.9, 9.5, 19);
      vel.y = Math.max(vel.y, launch);
      vel.x *= 0.85; vel.z *= 0.85;
    } else {
      const keep = 1 - 0.16 * Math.min(1, inward / Math.max(tang, 1));
      vel.x *= keep; vel.z *= keep;
      if (wasGround) vel.y = Math.max(vel.y, 3.4); // bound cleanly onto the facade from a ground sprint
      else if (vel.y > -4 && vel.y < 1.5) vel.y = Math.max(vel.y, 1.5);
    }
    audio.wallImpact(skin.wanted || 'incendio', 0.12 + Math.min(0.45, inward / 35), 'wallrun');
    shake = Math.max(shake, fromClimb ? 0.025 : 0.04);
    return true;
  }

  // A swing touched a wall. `sustained`: still pressed against it after a moment.
  // Returns true when the hero let go of the rope to deal with the wall.
  function meetWall(sustained, wallTime = 0) {
    if (!wallBox) return false;
    const onFoot = grounded && swing.running;
    // running out a long line, or skimming just over the street on one: the wall is simply more ground
    const carryOn = onFoot || lowOnLine();
    if (isGlancing(contactSpeed)) return (sustained || wallTime > 0.045) && (!grounded || onFoot) && startWallRun(contactSpeed, false);
    if (carryOn && contactSpeed >= RUN_MIN && startWallRun(contactSpeed, true)) return true;
    if (!sustained && contactSpeed <= HARD_HIT) return false;
    if (wallBox.max.y - pos.y <= LIP && mantleLip(contactSpeed, 0.2)) return true;
    if (sustained && !grounded && keys.KeyW && contactSpeed >= RUN_MIN && contactSpeed <= HARD_HIT * 1.45 && startWallRun(contactSpeed, true)) {
      return true;
    }
    return wallBox.max.y - pos.y > STEP_UP + 1 && startCling(contactSpeed);
  }

  function endWallRun() {
    wallRun = false;
    wallRunSprinted = false;
    wallRunVert = false;
    wallRunCamRem = 0;
    noClimbTimer = 0.25;
  }

  function queueWallRunCamTurn(oldN, newN) {
    const oldCamYaw = Math.atan2(oldN.x, oldN.z);
    const newCamYaw = Math.atan2(newN.x, newN.z);
    const turn = Math.atan2(Math.sin(newCamYaw - oldCamYaw), Math.cos(newCamYaw - oldCamYaw));
    wallRunCamRem += turn;
  }

  // Outer convex 90° corner-running: when running horizontally past the edge of a facade,
  // bank seamlessly onto the perpendicular building face instead of dropping off into empty air.
  function tryWallRunOuterCorner(tx, tz, hSpeed, sprint) {
    if (wrapCooldown > 0 || (tx === 0 && tz === 0)) return false;
    const R = RADIUS + EPS;
    // 1. Locate exact old wall face plane just behind us along -T
    _dir.copy(climbN).negate();
    let oldHit = null;
    for (const backOff of [RADIUS + 0.25, RADIUS + 0.72]) {
      for (let k = 0; k < 2 && !oldHit; k++) {
        _probe.set(pos.x - tx * backOff, pos.y + (k === 0 ? 0.35 : 1.1), pos.z - tz * backOff);
        const h = grid.raycast(_probe, _dir, RADIUS + 0.65);
        if (h && h.normal.dot(climbN) > 0.9) oldHit = h;
      }
      if (oldHit) break;
    }
    if (!oldHit) return false;
    _wrapFace.copy(oldHit.point);

    // 2. Confirm a real perpendicular adjacent building face (normal = +T) around the corner
    _wrapT.set(tx, 0, tz);
    _dir.set(-tx, 0, -tz);
    const y0 = pos.y + 0.35;
    const y1 = pos.y + 1.15;
    const axisIsX = Math.abs(tx) > 0.5;
    let sideHit = null;
    let sidePlane = 0;
    for (let dIdx = 0; dIdx < 2; dIdx++) {
      const depthBack = dIdx === 0 ? 0.20 : WRAP_MIN_DEPTH;
      const bx = axisIsX ? pos.x + tx * (RADIUS + 0.45) : _wrapFace.x - climbN.x * depthBack;
      const bz = axisIsX ? _wrapFace.z - climbN.z * depthBack : pos.z + tz * (RADIUS + 0.45);
      for (let hIdx = 0; hIdx < 2; hIdx++) {
        _probe.set(bx, hIdx === 0 ? y0 : y1, bz);
        const h = grid.raycast(_probe, _dir, RADIUS + 1.45);
        if (!h || h.normal.dot(_wrapT) < 0.9) return false;
        const plane = axisIsX ? h.point.x : h.point.z;
        if (!sideHit) {
          sideHit = h;
          sidePlane = plane;
        } else if (Math.abs(plane - sidePlane) > 0.08) {
          return false;
        }
      }
    }
    if (!sideHit || sideHit.box.max.y - pos.y <= LIP) return false;

    // 3. Exact 3D corner edge & verified clear landing spot on the perpendicular face
    const pivotX = axisIsX ? sidePlane : _wrapFace.x;
    const pivotZ = axisIsX ? _wrapFace.z : sidePlane;
    const alongT = (pos.x - pivotX) * tx + (pos.z - pivotZ) * tz;
    if (alongT < -0.15 || alongT > RADIUS + 0.95) return false;

    const endX = pivotX + tx * R - climbN.x * 0.24;
    const endZ = pivotZ + tz * R - climbN.z * 0.24;
    if (blockedAt(endX, pos.y, endZ)) return false;

    _probe.set(endX, y0, endZ);
    _dir.set(-tx, 0, -tz);
    const endCheck = grid.raycast(_probe, _dir, RADIUS + 0.2);
    if (!endCheck || endCheck.normal.dot(_wrapT) < 0.9) return false;

    // 4. Bank onto the new facade, preserving and refreshing momentum
    pos.x = endX;
    pos.z = endZ;
    const nextSpd = Math.min(WALL_RUN_SPRINT + 1.5, Math.max(hSpeed * 1.03, sprint ? WALL_RUN_SPRINT : WALL_RUN_SPEED));
    vel.x = -climbN.x * nextSpd;
    vel.z = -climbN.z * nextSpd;
    vel.y = Math.max(vel.y, 1.0);
    wallRunT = Math.min(wallRunT, RUN_TIME * 0.35);
    queueWallRunCamTurn(climbN, _wrapT);
    wallN.set(tx, 0, tz);
    wallBox = endCheck.box;
    wrapCooldown = 0.12;
    audio.wallImpact(skin.wanted || 'incendio', 0.24, 'wallrun');
    fovKick = Math.max(fovKick, 2.6);
    shake = Math.max(shake, 0.03);
    return true;
  }

  // Smoothly catch the wall out of a vertical wall-sprint/run into wall-walk without dropping off
  // or stopping dead: re-acquires the facade behind us if needed and carries damped upward speed.
  function catchWallFromRun(carryUp = 5.5) {
    let box = wallBox;
    if (!box || box.max.y - pos.y <= STEP_UP) {
      _dir.copy(climbN).negate();
      for (let k = 0; k < 2 && !box; k++) {
        _probe.set(pos.x, pos.y + (k === 0 ? 0.9 : 0.35), pos.z);
        const hit = grid.raycast(_probe, _dir, RADIUS + REACH);
        if (hit && hit.normal.dot(climbN) > 0.85 && hit.box.max.y - pos.y > STEP_UP) {
          box = hit.box;
          const pull = Math.max(0, hit.distance - RADIUS - EPS);
          if (pull > 1e-4) moveBody(_dir.x * pull, 0, _dir.z * pull);
        }
      }
    }
    if (!box || box.max.y - pos.y <= STEP_UP) return false;
    const keepVx = vel.x * 0.35, keepVz = vel.z * 0.35;
    const keepVy = THREE.MathUtils.clamp(vel.y * 0.45, 0, carryUp);
    cancelMoves();
    wallBox = box;
    wallN.copy(climbN);
    climbing = true;
    clearLeft = 0;
    noWallRunTimer = 0.28;
    climbHead = climbFace.a = climbFace.v = climbFace.pull = climbFace.dir = 0;
    updateClimbRoll();
    stroke = 1;
    vel.set(keepVx, keepVy, keepVz);
    vel.addScaledVector(wallN, -vel.dot(wallN));
    return true;
  }

  // Probe straight up across the body's wall-facing span to catch even thin architectural lips/cornices.
  function probeOverhead(dist, normal, front = RADIUS - 0.03) {
    let best = null;
    _dir.set(0, 1, 0);
    for (let k = 0; k < 3; k++) {
      const off = k === 0 ? front : k === 1 ? RADIUS * 0.5 : 0;
      _probe.set(pos.x - normal.x * off, pos.y + HEIGHT - 0.04, pos.z - normal.z * off);
      const hit = grid.raycast(_probe, _dir, dist + 0.04);
      if (hit && hit.normal.y < -0.5 && (!best || hit.distance < best.distance)) best = hit;
    }
    return best;
  }

  // How far the body can move in toward the wall without its head going under a lip just above.
  function overheadSlack(dist, normal) {
    let slack = Infinity;
    _dir.set(0, 1, 0);
    for (const off of [RADIUS - 0.03, RADIUS + 0.2, RADIUS + 0.45, RADIUS + LEAN_MAX]) {
      _probe.set(pos.x - normal.x * off, pos.y + HEIGHT - 0.04, pos.z - normal.z * off);
      const hit = grid.raycast(_probe, _dir, dist + 0.04);
      if (hit && hit.normal.y < -0.5) slack = Math.min(slack, Math.max(0, -clearance(hit.box, normal)));
    }
    return slack;
  }

  // Space on a wall: boost straight up it, or kick off it when steering away or short of headroom.
  function leapOffWall(hasInput, keep) {
    _dustPos.set(pos.x, pos.y + 1.0, pos.z);
    attackVfx.dustBurst(_dustPos, wallN, 0.75, 'wall');
    const away = hasInput && _move.dot(wallN) > 0.35;
    if (away || probeOverhead(SPRING_HEADROOM, wallN)) {
      noClimbTimer = 0.35;
      jumpCtrl.doWallKick(vel, wallN, _move, hasInput, true, keep);
      resources.onWallKick();
      return;
    }
    noClimbTimer = springT = SPRING_TIME;
    springN.copy(wallN);
    jumpCtrl.doWallSpring(pos, vel, wallN, _move, hasInput, keep);
  }

  function updateWallRun(dt, jump, hasInput, sprint) {
    if (jump) {
      endWallRun();
      leapOffWall(hasInput, 0.95);
      return;
    }
    climbN.copy(wallN);
    wallRunT += dt;
    const hSpeed = Math.hypot(vel.x, vel.z);
    if (sliding && grounded && hSpeed > 15) {
      skidDustAcc += dt * 14;
      if (skidDustAcc >= 1.0) {
        skidDustAcc -= Math.floor(skidDustAcc);
        _dustDir.set(-vel.x, 0, -vel.z);
        attackVfx.dustBurst(pos, _dustDir, Math.min(1, hSpeed / 25), 'skid');
      }
    } else {
      skidDustAcc = 0;
    }
    const wallSpeed = Math.hypot(hSpeed, vel.y);
    const mDotN = hasInput ? _move.dot(climbN) : 0;
    const intoWall = -mDotN;
    const mTx = hasInput ? _move.x - climbN.x * mDotN : 0;
    const mTz = hasInput ? _move.z - climbN.z * mDotN : 0;

    // Hysteresis between vertical and horizontal wall-running so diagonal arcs never snap-flip
    if (wallRunVert) {
      const keepSprint = sprint && Boolean(keys.KeyW);
      if (!keepSprint && vel.y < Math.max(1.5, hSpeed * 0.82) && hSpeed >= RUN_END) {
        wallRunVert = false;
        wallRunSprinted = false;
      }
    } else if ((sprint && keys.KeyW && intoWall > 0.72 && vel.y > 3.0) || vel.y > Math.max(5.5, hSpeed * 1.38)) {
      wallRunVert = true;
    }

    const vertRun = wallRunVert;
    const sprintUp = vertRun && sprint && Boolean(keys.KeyW);
    if (sprintUp) {
      wallRunSprinted = true;
      wallRunT = Math.min(wallRunT, RUN_TIME * 0.5); // holding Shift+W sustains the vertical wall-sprint
    }
    // Releasing Shift or W during a vertical wall-sprint catches straight into wall-walk (never drops off!)
    if (wallRunSprinted && !sprintUp) {
      if (catchWallFromRun(keys.KeyW ? 6.5 : 4.5)) return;
    }
    if (vertRun && !sprintUp && (keys.KeyS || (keys.KeyW && vel.y <= 7.2))) {
      if (catchWallFromRun(5.5)) return;
    }
    if (wallSpeed < RUN_END || (!sprintUp && wallRunT > RUN_TIME && vel.y >= -1)) {
      noWallRunTimer = 0.45;
      if ((vertRun || wallRunSprinted || keys.KeyW || (hasInput && _move.dot(climbN) < -0.35)) && catchWallFromRun(4.0)) return;
      endWallRun();
      return;
    }
    if (!vertRun && !wallRunSprinted && !sprintUp && wrapCooldown <= 0 && Math.abs(wallRunCamRem) < 0.2 && hasInput && _move.dot(climbN) > 0.6) { // steer off a horizontal wall-run
      vel.addScaledVector(climbN, 3);
      endWallRun();
      return;
    }

    let stepOut = 0;
    if (wallRunClear > 0) {
      stepOut = Math.min(wallRunClear, CLEAR_SPEED * 2.2 * dt);
      wallRunClear -= stepOut;
    }
    // step out over a shallow sign/cornice, kick off around a deeper one or pilaster coming up
    if (vertRun && vel.y > 2) {
      // probe across the full wall-facing edge so even thin cornices/lips are spotted early
      const hit = probeOverhead(Math.min(2.4, Math.max(0.6, vel.y * 0.18)), climbN);
      if (hit) {
        const need = clearance(hit.box, climbN);
        if (need > 0 && need <= MAX_CLEAR) {
          const eta = Math.max(0.04, Math.max(0, hit.distance - 0.04) / vel.y);
          stepOut = Math.max(stepOut, Math.min(need, Math.max(CLEAR_SPEED * 1.8, need / eta) * dt));
        } else if (need > MAX_CLEAR && hit.distance < 0.25) {
          // massive un-clearable ceiling overhead: stop sprinting cleanly without bouncing
          noWallRunTimer = 0.5;
          if (!startCling(0)) endWallRun();
          return;
        }
      }
    } else if (hSpeed > 2) {
      const tx = vel.x / hSpeed, tz = vel.z / hSpeed;
      for (let k = 0; k < 2; k++) {
        _probe.set(pos.x, pos.y + (k ? 1.5 : 0.3), pos.z);
        _dir.set(tx, 0, tz);
        const hit = grid.raycast(_probe, _dir, RADIUS + hSpeed * 0.22);
        if (!hit || hit.normal.dot(_dir) > -0.5) continue;
        const need = clearance(hit.box, climbN);
        if (need > RUN_HOP) continue;
        const eta = Math.max(0.05, (hit.distance - RADIUS) / hSpeed);
        if (need <= RUN_STEP) {
          stepOut = Math.max(stepOut, Math.min(need, (need / eta) * dt));
          continue;
        }
        vel.addScaledVector(climbN, Math.min(12, (need + 0.15) / eta));
        endWallRun();
        return;
      }
    }

    // Active wall propulsion: hold W+Shift to sprint straight up any building facade
    const wantSpd = sprint ? WALL_RUN_SPRINT : WALL_RUN_SPEED;
    if (vertRun) {
      if (sprintUp) {
        if (vel.y < wantSpd) vel.y = Math.min(wantSpd, vel.y + 26 * dt);
        else vel.y = Math.max(wantSpd, vel.y - 10 * dt);
        // weave left/right along the facade with A/D regardless of camera angle
        const rx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
        _dir.copy(_right).multiplyScalar(rx);
        _dir.addScaledVector(climbN, -_dir.dot(climbN));
        const tl = Math.hypot(_dir.x, _dir.z);
        const targetSideX = tl > 0.01 ? (_dir.x / tl) * 5.5 : 0;
        const targetSideZ = tl > 0.01 ? (_dir.z / tl) * 5.5 : 0;
        const kSide = 1 - Math.exp(-8 * dt);
        vel.x += (targetSideX - vel.x) * kSide;
        vel.z += (targetSideZ - vel.z) * kSide;
      } else {
        const fatigue = Math.max(0.2, 1 - wallRunT / RUN_TIME);
        if (intoWall > 0.25) {
          const upDrive = 14 * fatigue;
          if (vel.y < wantSpd) vel.y = Math.min(wantSpd, vel.y + upDrive * dt);
        }
        if (mTx * mTx + mTz * mTz > 0.04) {
          vel.x += mTx * 12 * dt;
          vel.z += mTz * 12 * dt;
        }
        const keep = Math.exp(-RUN_FRICTION * dt);
        vel.x *= keep; vel.z *= keep;
        vel.y -= GRAVITY * Math.min(0.95, 0.45 + 0.25 * wallRunT) * dt;
      }
    } else {
      const tx = hSpeed > 1e-3 ? vel.x / hSpeed : 0;
      const tz = hSpeed > 1e-3 ? vel.z / hSpeed : 0;
      const cornerTurning = Math.abs(wallRunCamRem) > 0.08;
      const fwdInput = cornerTurning && keys.KeyW ? 1 : (hasInput ? mTx * tx + mTz * tz : 0);
      const braking = !cornerTurning && fwdInput < -0.3;
      if (fwdInput > 0.2 && hSpeed < wantSpd) {
        const add = Math.min(wantSpd - hSpeed, WALL_RUN_DRIVE * fwdInput * dt);
        vel.x += tx * add; vel.z += tz * add;
      } else {
        const keep = Math.exp(-(braking ? 2.5 : RUN_FRICTION) * dt);
        vel.x *= keep; vel.z *= keep;
      }
      // Steering steeply into the wall while sprinting gives organic upward diagonal lift
      if (sprint && intoWall > 0.62 && vel.y < 6.5) {
        vel.y += 11 * intoWall * dt;
      }
      vel.y -= GRAVITY * Math.min(0.9, 0.15 + 0.35 * wallRunT) * dt;
      if (vel.y < 0) vel.y *= Math.exp(-3 * dt);
    }

    const prevVy = vel.y;
    const preRunSpd = Math.hypot(vel.x, vel.z);
    const press = stepOut > 0 ? stepOut : -2 * dt;
    const contact = moveBody(vel.x * dt + climbN.x * press, vel.y * dt, vel.z * dt + climbN.z * press);
    // Head hit an overhead lip/cornice despite early probe: smoothly step out around it instead of bonk-looping
    if (vertRun && ceilBox) {
      const need = clearance(ceilBox, climbN);
      if (need > 0 && need <= MAX_CLEAR) {
        wallRunClear = Math.max(wallRunClear, need);
        vel.y = Math.max(prevVy * 0.75, 6.5);
        wallN.copy(climbN);
        return;
      }
      noWallRunTimer = 0.5;
      if (!startCling(0)) endWallRun();
      return;
    }
    if (sideBox) {
      // Inner concave 90° corner-run: bank smoothly onto a deep perpendicular wing instead of dead-stopping
      if (!vertRun && wrapCooldown <= 0 && sideBox.max.y - pos.y > LIP && Math.abs(sideN.dot(climbN)) < 0.1 && preRunSpd >= RUN_END) {
        const clearX = pos.x + climbN.x * 0.22, clearZ = pos.z + climbN.z * 0.22;
        if (!blockedAt(clearX, pos.y, clearZ)) {
          const keepSpd = Math.max(RUN_MIN, Math.min(WALL_RUN_SPRINT, preRunSpd * 0.94));
          pos.x = clearX; pos.z = clearZ;
          vel.x = climbN.x * keepSpd;
          vel.z = climbN.z * keepSpd;
          vel.y = Math.max(vel.y, 1.2);
          wallRunT = Math.min(wallRunT, RUN_TIME * 0.4);
          queueWallRunCamTurn(climbN, sideN);
          wallN.copy(sideN);
          wallBox = sideBox;
          wrapCooldown = 0.12;
          audio.wallImpact(skin.wanted || 'incendio', 0.24, 'wallrun');
          fovKick = Math.max(fovKick, 2.2);
          return;
        }
      }
      noWallRunTimer = 0.45;
      if (!startCling(wallSpeed)) endWallRun();
      return;
    }
    if (grounded) { wallRun = false; wallRunVert = false; return; } // ran down onto the street
    if (contact) {
      if (vel.y > 0 && (wallBox.max.y - pos.y <= LIP || (wallBox.spire && pos.y >= wallBox.spire.y - LIP - 0.5))
          && mantleLip(Math.max(4, vel.y * 0.6), 0.2)) return;
      wallN.copy(climbN);
      return;
    }
    if (stepOut > 0 || wallRunClear > 0) { wallN.copy(climbN); return; }
    if (vertRun && wallBox?.spire && vel.y > 0 && pos.y >= wallBox.spire.y - LIP - 0.5) {
      if (perchOnSpire(wallBox.spire, { dirX: -climbN.x, dirZ: -climbN.z })) return;
    }
    // past a shallow recess, cornice, or top edge: reach back in for the facade behind it before letting go
    const reachDist = vertRun ? RADIUS + Math.max(RUN_STEP, REACH) : RADIUS + RUN_STEP;
    let gap = Infinity;
    for (let k = 0; k < (vertRun ? 2 : 1); k++) {
      _probe.set(pos.x, pos.y + (k === 0 ? 0.3 : HEIGHT + 0.05), pos.z);
      _dir.copy(climbN).negate();
      const back = grid.raycast(_probe, _dir, reachDist);
      if (back && back.normal.dot(climbN) > 0.9 && back.distance < gap) gap = back.distance;
    }
    if (gap < Infinity) {
      const step = Math.min(CLEAR_SPEED * (vertRun ? 1.8 : 1) * dt, Math.max(0, gap - RADIUS - EPS));
      moveBody(_dir.x * step, 0, _dir.z * step);
      wallN.copy(climbN);
      return;
    }
    // Outer convex 90° corner-run: bank around skyscraper edges instead of dropping off
    if (!vertRun && preRunSpd >= RUN_END) {
      const tx = Math.abs(climbN.z) > 0.5 ? Math.sign(vel.x) : 0;
      const tz = Math.abs(climbN.x) > 0.5 ? Math.sign(vel.z) : 0;
      if (tryWallRunOuterCorner(tx, tz, preRunSpd, sprint)) return;
    }
    if ((vertRun || wallRunSprinted) && wallBox && pos.y >= wallBox.max.y - LIP - 0.5) {
      if (mantleLip(Math.max(4, vel.y * 0.55), 0.22)) return;
    }
    endWallRun();
  }

  // ------------------------------------------------------------- ground
  function startDodgeRoll(hasInput, isLandingSave = false) {
    const prof = skin.wanted || 'incendio';
    let dx = hasInput ? _move.x : _fwd.x;
    let dz = hasInput ? _move.z : _fwd.z;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl; dz /= dl;
    const curH = Math.hypot(vel.x, vel.z);
    const burst = Math.max(curH * (isLandingSave ? 0.95 : 0.98), isLandingSave ? DODGE_SPEED + 1.5 : DODGE_SPEED);
    vel.x = dx * burst;
    vel.z = dz * burst;
    recoverT = 0;
    if (perchSpire) noSpirePerchT = 0.45;
    perching = false;
    perchSpire = null;
    sliding = false;
    stillT = 0;
    tumbleT = 0;
    dodgeDur = DODGE_TIME;
    dodgeActive = true;
    counterTime = DODGE_TIME + 0.32;
    dodgeCd = DODGE_CD;
    dodgeBuffer = 0;
    facing = Math.atan2(dx, dz);
    audio.land(prof, isLandingSave ? Math.max(16, impact) : 15, 'roll');
    _dustDir.set(-dx, 0, -dz);
    attackVfx.dustBurst(pos, _dustDir, isLandingSave ? 1.05 : 0.7, 'roll');
    fovKick = Math.max(fovKick, isLandingSave ? 5.8 : 4.2);
    shake = Math.max(shake, isLandingSave ? 0.06 : 0.035);
    resources.onDodge(isLandingSave);
  }

  function onLanding(hasInput = false) {
    const h = Math.hypot(vel.x, vel.z);
    const prof = skin.wanted || 'incendio';
    if (groundBox?.vehicle) {
      const car = groundBox.vehicle;
      car.panic = .68;
      car.flash = .72;
      car.honk = true;
      if (hasInput) return;
      vel.x = vel.z = 0;
      audio.land(prof, impact, 'normal');
      return;
    }
    // A crown someone already stands on: take the shaft below them instead of their head.
    if (groundBox?.spireTip && crowdedSpire(groundBox.spire)) {
      audio.land(prof, Math.min(impact, 12), 'soft');
      return;
    }
    // Landing directly on a spire tip sticks the perch cleanly instead of rolling or hovering off-center.
    if (groundBox?.spireTip && noSpirePerchT <= 0 && !blockedAt(groundBox.spire.x, groundBox.spire.y, groundBox.spire.z)) {
      const sp = groundBox.spire;
      perching = true;
      perchSpire = sp;
      perchCorner = null;
      perchLatch = hasInput;
      perchGap = Math.hypot(sp.x - pos.x, sp.z - pos.z);
      perchDir.set(Math.sin(facing), 0, Math.cos(facing));
      vel.x *= 0.25; vel.z *= 0.25;
      audio.land(prof, Math.min(impact, 12), impact > 7 ? 'normal' : 'soft');
      return;
    }
    // Timed Dodge press right before touchdown saves even a steep vertical drop into a momentum roll!
    if (dodgeBuffer > 0 && dodgeCd <= 0 && impact > 4) {
      startDodgeRoll(hasInput, true);
      return;
    }
    if (impact > ROLL_IMPACT && h > ROLL_SPEED) {
      tumbleT = 0;
      dodgeDur = ROLL_TIME;
      dodgeActive = false;
      const keep = 1 - 0.25 * Math.min(1, (impact - ROLL_IMPACT) / 40);
      vel.x *= keep; vel.z *= keep;
      audio.land(prof, impact, 'roll');
      _dustDir.set(-vel.x, 0, -vel.z);
      attackVfx.dustBurst(pos, _dustDir, 0.9, 'roll');
    } else if (impact > HARD_LAND) {
      recoverDur = recoverT = (0.15 + 0.3 * Math.min(1, (impact - HARD_LAND) / 38)) * (1 - 0.22 * ctx.tuck);
      vel.x *= 0.4; vel.z *= 0.4;
      shake = Math.max(shake, Math.min(0.25, impact * 0.005));
      audio.land(prof, impact, 'hard');
      attackVfx.dustBurst(pos, _upVec, Math.min(1.2, impact / 26), 'land');
    } else if (impact > 7) {
      if (impact > 15.5 && h > 1 && !hasInput) {
        // Un-steered heavy hops absorb a small share of horizontal speed; moving hops preserve flow
        const bleed = 0.05 + 0.08 * Math.min(1, (impact - 15.5) / (HARD_LAND - 15.5));
        vel.x *= 1 - bleed; vel.z *= 1 - bleed;
      }
      audio.land(prof, impact, 'normal');
      if (impact > 8.5) {
        attackVfx.dustBurst(pos, _upVec, Math.min(0.85, (impact - 6) / 16), 'land');
      }
    } else if (impact > 2.2) {
      audio.land(prof, impact, 'soft');
    }
  }

  function updateGroundVelocity(dt, hasInput, sprint) {
    const v = Math.hypot(vel.x, vel.z);
    if (v < 1) { tumbleT = -1; dodgeActive = false; } // rolled into something
    const rolling = tumbleT >= 0;
    const alongIn = hasInput && v > 0.5 ? (vel.x * _move.x + vel.z * _move.z) / v : 0;
    sliding = !rolling && v > 15 && (!hasInput || alongIn < -0.35);
    if (rolling || v > OVERSPEED) {
      // smoothly blend turn authority & traction from sprint speed up to high-speed landing skids
      let dx = vel.x / v, dz = vel.z / v;
      const along = hasInput ? dx * _move.x + dz * _move.z : 0;
      const over = THREE.MathUtils.clamp((v - OVERSPEED) / 14, 0, 1);
      let decel = hasInput ? 9 + 0.35 * v : 16 + 0.5 * v;
      if (hasInput && along < -0.3) decel += 14;
      if (rolling) decel = dodgeActive ? 4.5 : 6;
      if (hasInput && along > -0.9) {
        const cross = Math.atan2(_move.x * dz - _move.z * dx, along); // +: turn toward +yaw
        const lim = (rolling ? (dodgeActive ? 2.5 : 1) : 6.5 - 4.3 * over) * dt;
        const r = THREE.MathUtils.clamp(cross, -lim, lim);
        const c = Math.cos(r), s = Math.sin(r);
        const nx = dx * c + dz * s;
        dz = dz * c - dx * s;
        dx = nx;
      }
      const nv = Math.max(0, v - decel * dt);
      vel.x = dx * nv; vel.z = dz * nv;
      return;
    }
    const chg = jumpCtrl.charge;
    const chargeScale = chg > 0 ? 1 - chg * (sprint ? 0.28 : 0.42) : 1;
    const wading = groundBox?.shallowWater ? 0.58 : 1;
    const speed = (sprint ? SPRINT : WALK) * (recoverT > 0 ? 0.25 : 1) * chargeScale * wading;
    const ex = _move.x * speed - vel.x, ez = _move.z * speed - vel.z;
    const e = Math.hypot(ex, ez);
    if (e < 1e-6) return;
    const along = hasInput && v > 0.5 ? (vel.x * _move.x + vel.z * _move.z) / v : 1;
    let rate;
    if (!hasInput || along < -0.35) rate = BRAKE;
    else if (along >= 0.7 && v < speed) rate = sprint ? ACCEL_SPRINT : ACCEL_WALK;
    else rate = ((sprint ? ACCEL_SPRINT : ACCEL_WALK) + BRAKE) * 0.5;
    const step = Math.min(e, rate * dt);
    vel.x += (ex / e) * step; vel.z += (ez / e) * step;
  }

  const _probe = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _move = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _upVec = new THREE.Vector3(0, 1, 0);
  const _dustDir = new THREE.Vector3();
  const _dustPos = new THREE.Vector3();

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
    counterTime = Math.max(0, counterTime - dt);
    recoil *= Math.exp(-dt * 6);
    if (manualTrick && !heliRide.active && !grounded && !climbing && !wallRun && !swing.active && !combat.active && mantleT < 0) {
      const dirIdx = keys.KeyA ? 0 : keys.KeyD ? 1 : keys.KeyW ? 2 : keys.KeyS ? 3 : -1;
      if (jumpCtrl.manualTrick(dirIdx)) {
        resources.onAirTrick();
        trickBoostTimer = 3.2;
        fovKick = Math.max(fovKick, 3.6);
        _dustPos.set(pos.x, pos.y + 1.1, pos.z);
        attackVfx.burst(_dustPos, skin.wanted || 'incendio', 10, 5.2, 1.5);
        onAuraEvent?.('air_trick', { pos, charId: skin.wanted || 'incendio' });
      }
    }
    const flipOver = manualTrick;
    manualTrick = false;
    trickBoostTimer = Math.max(0, trickBoostTimer - dt);
    skimAuraCd = Math.max(0, skimAuraCd - dt);
    noClimbTimer = Math.max(0, noClimbTimer - dt);
    springT = Math.max(0, springT - dt);
    noWallRunTimer = Math.max(0, noWallRunTimer - dt);
    noSpirePerchT = Math.max(0, noSpirePerchT - dt);
    wrapCooldown = Math.max(0, wrapCooldown - dt);
    pointLaunchGrace = Math.max(0, pointLaunchGrace - dt);
    dodgeCd = Math.max(0, dodgeCd - dt);
    if (dodgeQueued) { dodgeBuffer = DODGE_BUFFER; dodgeQueued = false; }
    else dodgeBuffer = Math.max(0, dodgeBuffer - dt);
    impact = 0;
    alightIn = Infinity;
    contactSpeed = 0;
    const ride = grounded && groundBox?.vehicle;
    if (ride && !ride.hidden && Math.hypot(ride.dx, ride.dz) < 3) {
      moveBody(ride.dx, 0, ride.dz);
    }
    const wasGrounded = grounded;
    diving = false;
    spread = 0;
    recoverT = Math.max(0, recoverT - dt);

    _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const fz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const rx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    _move.set(0, 0, 0).addScaledVector(_fwd, fz).addScaledVector(_right, rx);
    const hasInput = _move.lengthSq() > 0;
    if (hasInput) _move.normalize();
    const sprint = !!(keys.ShiftLeft || keys.ShiftRight);

    if (flipOver) {
      if (swing.line) swing.climbLine();
      else hangOnLine();
    }

    // Timed Point-Launch: Space during a zip roof-vault (or brief landing grace) launches straight back into the sky!
    let pointLaunched = false;
    if (jumpQueued && !swing.active && ((mantleT >= 0 && mantleFromZip) || pointLaunchGrace > 0)) {
      jumpQueued = false;
      pointLaunched = tryPointLaunch();
    }

    // Combat Dodge-Cancel: evade right out of melee/special attacks past brief startup
    if (dodgeBuffer > 0 && dodgeCd <= 0 && combat.active && combat.canDodgeCancel) {
      combat.cancel();
      if (grounded) startDodgeRoll(hasInput, false);
      else {
        const dx = hasInput ? _move.x : _fwd.x, dz = hasInput ? _move.z : _fwd.z;
        const dl = Math.hypot(dx, dz) || 1;
        vel.x = (dx / dl) * 14; vel.z = (dz / dl) * 14;
        vel.y = Math.max(vel.y, 4.5);
        dodgeCd = DODGE_CD; dodgeBuffer = 0;
        fovKick = Math.max(fovKick, 3.8);
        audio.land(skin.wanted || 'incendio', 14, 'roll');
      }
    }

    if (dodgeBuffer > 0 && dodgeCd <= 0 && sling.active) sling.cancel(vel);
    // Active Dodge / Parkour Roll on ground (also cancels hard-land recovery & jump charge) or quick-detach off walls
    if (dodgeBuffer > 0 && dodgeCd <= 0 && !swing.active && !combat.active && mantleT < 0) {
      if (grounded && !dodgeActive) {
        jumpCtrl.cancelCharge();
        startDodgeRoll(hasInput, recoverT > 0);
      } else if (climbing || wallRun) {
        const nx = wallN.x, nz = wallN.z;
        cancelMoves();
        climbing = false;
        climbRoll = 0;
        noClimbTimer = 0.35;
        vel.x = nx * 11 + (hasInput ? _move.x * 4 : 0);
        vel.z = nz * 11 + (hasInput ? _move.z * 4 : 0);
        vel.y = Math.max(vel.y * 0.25, 6.2);
        dodgeCd = DODGE_CD;
        dodgeBuffer = 0;
        fovKick = Math.max(fovKick, 3.5);
        audio.jump(skin.wanted || 'incendio', 'wall', { fromClimb: true });
      }
    }

    // a jump pressed while recovering or mantling fires as soon as the hero is ready
    const dodgeLock = dodgeActive && tumbleT >= 0 && tumbleT < dodgeDur * 0.62;
    let jump = !pointLaunched && jumpQueued && recoverT <= 0 && mantleT < 0 && !dodgeLock;
    let fromRoll = false;
    if (jump) {
      jumpQueued = false;
      if (tumbleT >= 0) { tumbleT = -1; dodgeActive = false; fromRoll = true; } // crisp roll-jump chain
    }
    ctx.jumpPressed = jump;

    const wasSwinging = swing.active;
    const mantling = mantleT >= 0;
    if (mantling) swing.idle(ctx);
    const abilityActive = !mantling && !pointLaunched && abilities.update(ctx, dt);
    ctx.jumpPressed = false;
    if (abilityActive) { cancelMoves(); stillT = 0; }
    // Do not fire an air-jump on the exact same Space press that just detached a swing
    if (wasSwinging && !swing.active && jump) jump = false;

    // the swing already moved the body this frame before handing over to the wall or ground
    const handedOver = wasSwinging && (mantleT >= 0 || wallRun || climbing || (grounded && !wasGrounded));
    const canTraverse = !abilityActive && !handedOver && !combat.active && !pointLaunched
      && mantleT < 0 && !wallRun && !climbing && !perching && recoverT <= 0 && tumbleT < 0;
    if (spireHang && (swing.active || combat.active || abilityActive)) spireHang = null;
    if (grounded || swing.active || combat.active || abilityActive || climbing || wallRun || mantleT >= 0 || heliRide.active) hopSpire = null;
    if (heliRide.active && combat.active) heliRide.stop();
    const riding = heliRide.active;
    if (reflection && (!grounded || !isInSanctuary(pos) || abilityActive)) reflection = null;
    if (riding) {
      const leapt = heliRide.step(dt, hasInput ? _move : _fwd, jump);
      grounded = false;
      groundBox = null;
      stillT = 0;
      if (leapt) {
        releaseLag = Math.max(releaseLag, 0.9);
        onAuraEvent?.('heli_leap', { pos, charId: skin.wanted || 'incendio' });
      }
    }
    if (helicopter) helicopter.ridden = heliRide.active;
    if (!canTraverse && street.busy) street.cancel();
    const traversing = !riding && canTraverse && dt > 0 && street.step(dt, _move, sprint, !!keys.Space, jump, grounded, !jumpCtrl.charging && !isInSanctuary(pos), _fwd);
    if (traversing) {
      grounded = false;
      groundBox = null;
      sliding = false;
      stillT = 0;
    } else if (!riding && !abilityActive && !handedOver) {
      if ((climbing || wallRun) && isInSanctuary(pos)) { // came in off the outside wall
        cancelMoves();
        climbing = false;
      }
      if (reflection) {
        // Pass the pew end before stepping sideways into the row.
        const dz = reflection.z - pos.z, dx = reflection.x - pos.x;
        const step = dt * 4.2;
        const advance = Math.abs(dz) > .01;
        vel.set(0, 0, 0);
        if (!reflection.seated && dt > 0) {
          const sx = advance ? 0 : THREE.MathUtils.clamp(dx, -step, step);
          const sz = THREE.MathUtils.clamp(dz, -step, step);
          if (moveBody(sx, 0, sz)) reflection = null;
          else {
            vel.set(sx / dt, 0, sz / dt);
            reflection.seated = Math.abs(dx) + Math.abs(dz) < .01;
          }
        }
        stillT = 0;
      } else if (mantleT >= 0) {
        jumpCtrl.tickPassive(dt, { grounded: false, swinging: false, climbing: false, mantling: true, combatActive: false });
        updateMantle(dt);
      } else if (wallRun) {
        jumpCtrl.tickPassive(dt, { grounded: false, swinging: false, climbing: false, wallRunning: true, combatActive: false });
        updateWallRun(dt, jump, hasInput, sprint);
      } else if (spireHang) {
        jumpCtrl.tickPassive(dt, { grounded: false, swinging: false, climbing: true, combatActive: false });
        updateSpireHang(dt, fz, rx, jump);
      } else if (climbing) {
        jumpCtrl.tickPassive(dt, { grounded: false, swinging: false, climbing: true, combatActive: false });
        updateClimb(dt, fz, rx, jump, hasInput, sprint);
      } else {
        const wasPerching = perching;
        const leapt = jump && grounded && perching && leapOffLedge(hasInput);
        if (jump) {
          if (perchSpire) noSpirePerchT = 0.45;
          perching = false;
          perchSpire = null;
          stillT = 0;
        }
        const jr = jumpCtrl.updateFree(dt, {
          pos, vel, grounded, tuck: ctx.tuck, facing,
          rightAhead: rig.legR.pivot.rotation.x < rig.legL.pivot.rotation.x,
          jumpPressed: jump && !leapt,
          spaceHeld: !!keys.Space,
          moveDir: _move,
          hasInput,
          sprint,
          yaw,
          fromPerch: wasPerching,
          fromRoll,
        });
        if (jr.jumped && grounded && groundBox?.vehicle) {
          const car = groundBox.vehicle;
          vel.x += car.vx ?? (car.axis === 'x' ? car.speed * car.dir : 0);
          vel.z += car.vz ?? (car.axis === 'z' ? car.speed * car.dir : 0);
          vel.y += 2.2;
          fovKick = Math.max(fovKick, 4.5);
          attackVfx.dustBurst(pos, _upVec, 0.85, 'land');
          onAuraEvent?.('car_vault', { pos, charId: skin.wanted || 'incendio' });
        }
        if (jr.jumped) grounded = false;
        if (jr.jumped) springT = 0;
        if (jr.wallKicked) {
          noClimbTimer = Math.max(noClimbTimer, 0.3);
          _dustPos.set(pos.x, pos.y + 1.0, pos.z);
          attackVfx.dustBurst(_dustPos, wallN, 0.75, 'wall');
          resources.onWallKick();
          onAuraEvent?.('wall_kick', { pos, charId: skin.wanted || 'incendio' });
        }
        if (jr.charging && jr.charge > 0.42 && grounded) {
          chargeDustAcc += dt * (4.5 + 5.5 * jr.charge);
          if (chargeDustAcc >= 1) {
            chargeDustAcc -= Math.floor(chargeDustAcc);
            attackVfx.dustBurst(pos, null, 0.25 + 0.25 * jr.charge, 'skid');
          }
        } else {
          chargeDustAcc = 0;
        }

        const speed = sprint ? SPRINT : WALK;
        if (grounded) {
          if (!perching && groundBox?.spireTip && noSpirePerchT <= 0 && !jr.charging && !pointWanted && recoverT <= 0 && tumbleT < 0) {
            const sp = groundBox.spire;
            if (crowdedSpire(sp)) { /* moved off the crown */ }
            else if (!blockedAt(sp.x, sp.y, sp.z)) {
              perching = true;
              perchSpire = sp;
              perchCorner = null;
              perchLatch = false;
              perchGap = Math.hypot(sp.x - pos.x, sp.z - pos.z);
              perchDir.set(Math.sin(facing), 0, Math.cos(facing));
            }
          }
          if (!perching || !updatePerch(dt, hasInput)) {
            const rim = !jr.charging && recoverT <= 0 && tumbleT < 0 && !pointWanted && groundBox?.rim;
            rimRun.align(rim, pos, vel, _move);
            updateGroundVelocity(dt, hasInput, sprint);
            if (groundBox?.vehicle && sprint && hasInput && !jr.charging && !sliding && tumbleT < 0) {
              street.stride(groundBox.vehicle, dt);
            }
            rimRun.guide(pos, vel, dt);
            if (hasInput || jr.charging || pointWanted || recoverT > 0 || tumbleT >= 0 || Math.hypot(vel.x, vel.z) > 0.3) stillT = 0;
            else findPerch(dt);
          }
        } else {
          sliding = false;
          perching = false;
          perchSpire = null;
          stillT = 0;
          _dir.copy(_move);
          if (springT > SPRING_RETURN) _dir.addScaledVector(springN, -Math.min(0, _dir.dot(springN))); // no steering back yet
          if (hasInput && _dir.lengthSq() > 0.01) airSteer(vel, _dir, jr.airControl, speed, dt);
          spread = spreadAmount(vel.y, !!keys.Space);
          diving = sprint && spread === 0 && !jumpCtrl.hopping(pos.y); // no head-first dive at the street he just left
          applyDrag(vel, postureDrag(sprint, spread), dt);
          steerHop(hasInput);
          aimForSpire(dt);
        }
        vel.y -= GRAVITY * jr.gravityScale * dt;

        moveBody(vel.x * dt, vel.y * dt, vel.z * dt);

        // Stepped off a roof edge while charging: auto-launch immediately on this frame (zero dip!)
        if (jr.charging && !grounded) {
          if (jumpCtrl.releaseCharge(pos, vel, _move, hasInput, sprint, rig.legR.pivot.rotation.x < rig.legL.pivot.rotation.x)) {
            springT = 0;
          }
        }

        if (wallContact && noClimbTimer === 0 && !isInSanctuary(pos) && wallBox && wallBox.max.y - pos.y > STEP_UP) {
          const into = hasInput ? -_move.dot(wallN) : 0; // 1 = steering straight at the wall
          const height = wallBox.max.y - pos.y;
          const hard = !grounded && contactSpeed > HARD_HIT;
          if ((sprint && runOntoRim()) || (into > 0.35 && perchOnLip())) {
            // up on the parapet
          } else if (isGlancing(contactSpeed) && height > LIP) {
            if ((!grounded || (sprint && Math.hypot(vel.x, vel.z) >= RUN_MIN)) && into > -0.35) {
              startWallRun(contactSpeed, false);
            }
          } else if (into > 0.35 && height > LIP && (contactSpeed >= RUN_MIN || (sprint && keys.KeyW)) && contactSpeed <= HARD_HIT * 1.45) {
            if (!startWallRun(Math.max(contactSpeed, 10), true)) startCling(contactSpeed);
          } else if (into > 0.35 || (hard && into > -0.35)) {
            if (!(height <= LIP && mantleLip(contactSpeed, 0.2))) startCling(contactSpeed);
          }
        }
      }
    } else {
      jumpCtrl.tickPassive(dt, {
        grounded,
        swinging: swing.active,
        climbing,
        wallRunning: wallRun,
        mantling: mantleT >= 0,
        combatActive: combat.active,
      });
    }

    if (!grounded || perching || !groundBox?.rim || abilityActive) rimRun.stop();
    let landedNormal = false;
    if (grounded && !wasGrounded && impact > 0 && !abilityActive) {
      onLanding(hasInput);
      landedNormal = true;
      if (impact > 16) onAuraEvent?.('hard_land', { pos, charId: skin.wanted || 'incendio' });
    }
    if (!grounded) { tumbleT = -1; dodgeActive = false; recoverT = 0; sliding = false; }
    if (tumbleT >= 0) {
      tumbleT += dt;
      if (tumbleT >= dodgeDur) { tumbleT = -1; dodgeActive = false; }
    }

    if (helicopter) heliRide.keepBelow();

    // world limits (soft clamp to the Midtown arena bounds)
    const pad = 2.0;
    if (pos.x < WORLD.land.minX + pad) { pos.x = WORLD.land.minX + pad; if (vel.x < 0) vel.x = 0; }
    if (pos.x > WORLD.land.maxX - pad) { pos.x = WORLD.land.maxX - pad; if (vel.x > 0) vel.x = 0; }
    if (pos.z < WORLD.land.minZ + pad) { pos.z = WORLD.land.minZ + pad; if (vel.z < 0) vel.z = 0; }
    if (pos.z > WORLD.land.maxZ - pad) { pos.z = WORLD.land.maxZ - pad; if (vel.z > 0) vel.z = 0; }
    if (pos.y > 260) { pos.y = 260; if (vel.y > 0) vel.y = 0; }
    if (pos.y < -30) respawn();

    if (impact > 7) {
      if (!landedNormal && !combat.active) audio.land(skin.wanted || 'incendio', impact, 'normal');
      shake = Math.max(shake, Math.min(0.12, impact * 0.004));
    }

    // events from the tether ability
    if (swing.attachCount !== seenAttach) {
      seenAttach = swing.attachCount;
      // Crisp wrist-shot kick on click; the heavy catch jolt lands when the web latches
      shake = Math.max(shake, 0.022);
      fovKick = Math.max(fovKick, 1.8);
    }
    if (swing.latchCount !== seenLatch) {
      seenLatch = swing.latchCount;
      shake = Math.max(shake, 0.05 + (swing.catchImpact || 0) * 0.1);
      fovKick = Math.max(fovKick, 3 + (swing.catchImpact || 0) * 3.5);
      // Consume armed Air Trick Boost for a crisp momentum surge on swing catch!
      if (trickBoostTimer > 0) {
        trickBoostTimer = 0;
        const spd = vel.length();
        swing.addFlow(2);
        if (spd > 4) vel.multiplyScalar((spd + 4.2) / spd);
        fovKick = Math.max(fovKick, 8.5);
        onAuraEvent?.('trick_catch', { pos, charId: skin.wanted || 'incendio' });
      }
    }
    if (swing.zipping && swing.zipReleased) {
      if (!seenZipRelease) {
        seenZipRelease = true;
        fovKick = Math.max(fovKick, 8.5);
        shake = Math.max(shake, 0.11);
      }
    } else {
      seenZipRelease = false;
      if (swing.zipping && swing.latched && swing.latchAge >= 0.06 && swing.latchAge <= 0.30) {
        shake = Math.max(shake, 0.032);
      }
    }
    if (swing.flipCount !== seenFlip) { seenFlip = swing.flipCount; jumpCtrl.triggerSwingFlip(); }
    if (swing.kickCount !== seenKick) { // kicked off the street into the next arc
      seenKick = swing.kickCount;
      fovKick = Math.max(fovKick, 4);
      audio.jump(skin.wanted || 'incendio', 'ground');
      attackVfx.dustBurst(pos, _upVec, 0.7, 'land');
    }
    if (swing.launchCount !== seenLaunch) {
      seenLaunch = swing.launchCount;
      fovKick = Math.max(fovKick, 7.5);
      shake = Math.max(shake, 0.075);
      releaseLag = Math.max(releaseLag, 0.9);
      onTimePulse?.(0.032, 0.50);
    }
    if (swing.heavyCatchCount !== seenHeavyCatch) {
      seenHeavyCatch = swing.heavyCatchCount;
      onTimePulse?.(0.036, 0.45);
      fovKick = Math.max(fovKick, 7.2);
      shake = Math.max(shake, 0.16);
      const lowCatch = pos.y < 14;
      if (lowCatch) {
        _dustPos.set(pos.x, Math.max(0.15, pos.y - 0.1), pos.z);
        attackVfx.dustBurst(_dustPos, _upVec, 1.15, 'land');
      }
      onAuraEvent?.(lowCatch ? 'dive_skim_catch' : 'heavy_catch', { pos, charId: skin.wanted || 'incendio' });
    }
    if (swing.perfectCount !== seenPerfect) {
      seenPerfect = swing.perfectCount;
      fovKick = Math.max(fovKick, 9);
      shake = Math.max(shake, 0.08);
      releaseLag = Math.max(releaseLag, 1.0);
      onTimePulse?.(0.038, 0.42);
      onAuraEvent?.('perfect_release', { pos, charId: skin.wanted || 'incendio' });
    }
    // Street-skim wet-asphalt rooster-tail mist spray + Aura reward
    if (swing.active && swing.skimIntensity > 0.38 && pos.y < 7.5) {
      skimSprayAcc += dt * (10 + swing.skimIntensity * 14);
      if (skimSprayAcc >= 1) {
        skimSprayAcc -= Math.floor(skimSprayAcc);
        _dustPos.set(pos.x, Math.max(0.12, pos.y - 0.15), pos.z);
        _dustDir.set(-vel.x * 0.35, 3.2, -vel.z * 0.35);
        attackVfx.dustBurst(_dustPos, _dustDir, 0.45 + 0.5 * swing.skimIntensity, 'skid');
      }
      if (skimAuraCd <= 0 && swing.skimIntensity > 0.58) {
        skimAuraCd = 1.6;
        onAuraEvent?.('street_skim', { pos, charId: skin.wanted || 'incendio' });
      }
    } else {
      skimSprayAcc = 0;
    }
    nearMiss.update(dt, !(grounded && groundBox?.vehicle) && !street.active);
    // Combat comic popups & impact frames (heavy finisher / air dive / signature special)
    const curAtk = combat.getAttackState();
    if (curAtk && curAtk.seq !== seenCombatSeq) {
      seenCombatSeq = curAtk.seq;
      if (curAtk.id) {
        onAuraEvent?.('combat_attack', { pos, charId: skin.wanted || 'incendio', attackId: curAtk.id });
      }
    }
    const plWin = Boolean(swing.pointLaunchWindow);
    if (plWin && !wasPointLaunchWindow) {
      audio.pointLaunchReady?.(skin.wanted || 'incendio');
    }
    wasPointLaunchWindow = plWin;

    _resState.grounded = grounded;
    _resState.wallRun = wallRun;
    _resState.climbing = climbing;
    _resState.perching = perching;
    _resState.swinging = swing.active;
    _resState.zipping = swing.zipping;
    _resState.skimIntensity = swing.skimIntensity;
    resources.update(dt, _resState);

    // model facing, pose
    const hSpeed = Math.hypot(vel.x, vel.z);
    if (sliding && grounded && hSpeed > 15) {
      skidDustAcc += dt * 14;
      if (skidDustAcc >= 1.0) {
        skidDustAcc -= Math.floor(skidDustAcc);
        _dustDir.set(-vel.x, 0, -vel.z);
        attackVfx.dustBurst(pos, _dustDir, Math.min(1, hSpeed / 25), 'skid');
      }
    } else {
      skidDustAcc = 0;
    }
    const runSpeed = wallRun ? Math.hypot(hSpeed, vel.y) : hSpeed;
    const vertWallRun = wallRun && wallRunVert;
    const swinging = swing.active;
    const alighting = !grounded && !climbing && !wallRun && alightIn < Infinity;
    moveId = MOVE.NONE;
    moveU = 0;
    if (!swinging && !combat.active) {
      if (heliRide.active) moveId = MOVE.SKID;
      else if (street.active) { moveId = street.state.move; moveU = street.state.u; }
      else if (mantleT >= 0) {
        moveId = mantlePerch === 'swing' ? MOVE.OVERHANG : mantlePerch ? MOVE.ALIGHT : MOVE.MANTLE;
        moveU = mantleT / mantleDur;
        if (mantlePerch === 'glide') moveU = 0.5 + 0.5 * moveU;
      } else if (alighting) { moveId = MOVE.ALIGHT; moveU = 1 - 0.5 * alightIn / ALIGHT_TIME; }
      else if (wallRun) {
        if (vertWallRun) moveId = MOVE.RUN_UP;
        else moveId = wallN.x * vel.z - wallN.z * vel.x < 0 ? MOVE.RUN_LEFT : MOVE.RUN_RIGHT;
      } else if (climbing && absorbT > 0) { moveId = MOVE.ABSORB; moveU = 1 - absorbT / absorbDur; }
      else if (tumbleT >= 0) { moveId = MOVE.ROLL; moveU = Math.min(1, tumbleT / dodgeDur); }
      else if (recoverT > 0) { moveId = MOVE.RECOVER; moveU = 1 - recoverT / recoverDur; }
      else if (sliding) moveId = MOVE.SLIDE;
      else if (grounded && jumpCtrl.charging) { moveId = MOVE.CHARGE; moveU = jumpCtrl.chargeVisual; }
      else if (grounded && groundBox?.vehicle && !hasInput) moveId = MOVE.PERCH;
      else if (perching && grounded && Math.abs(perchGap) < (perchSpire ? 0.7 : 0.25)) moveId = MOVE.PERCH;
      else if (spireHang) moveId = MOVE.POST;
    } else if (swing.hanging && !combat.active) moveId = MOVE.HANG;
    if (combat.active) {
      facing = lerpAngle(facing, combat.facing, 1 - Math.exp(-dt * 22));
    } else if (sling.active) {
      facing = lerpAngle(facing, sling.facing, 1 - Math.exp(-dt * 14));
    } else if (swing.line) {
      facing = lerpAngle(facing, swing.lineYaw, 1 - Math.exp(-dt * 5)); // a lazy turn on the line
    } else if (moveId === MOVE.PERCH && groundBox?.vehicle) {
      facing = lerpAngle(facing, groundBox.vehicle.yaw ?? facing, 1 - Math.exp(-dt * 10));
    } else if (moveId === MOVE.SKID) {
      facing = lerpAngle(facing, heliRide.spot.heading, 1 - Math.exp(-dt * 14));
    } else if (moveId === MOVE.BAR) {
      // Keep facing perpendicular to the bar as orbital velocity reverses.
      facing = lerpAngle(facing, street.state.barDir > 0 ? 0 : Math.PI, 1 - Math.exp(-dt * 24));
    } else if (climbing || vertWallRun || moveId === MOVE.OVERHANG) {
      facing = lerpAngle(facing, Math.atan2(-wallN.x, -wallN.z), 1 - Math.exp(-dt * (wrapT >= 0 ? 22 : 14)));
    } else if (perching) {
      facing = lerpAngle(facing, Math.atan2(perchDir.x, perchDir.z), 1 - Math.exp(-dt * 9));
    } else if (spireHang) {
      facing = lerpAngle(facing, spireHang.facing, 1 - Math.exp(-dt * 12));
    } else if (springT > 0 && !swinging && !grounded) {
      facing = lerpAngle(facing, Math.atan2(-springN.x, -springN.z), 1 - Math.exp(-dt * 14));
    } else if (hSpeed > 0.5) {
      // in the air the heading turns slower when nearly still (top of an arc), so the
      // body does not snap round when horizontal velocity briefly reverses
      // Keep the takeoff heading through a reverse tuck. Turn to meet travel on opening.
      const turn = jumpCtrl.reversing ? THREE.MathUtils.smoothstep(jumpCtrl.progress, 0.66, 0.94) : 1;
      const rate = grounded ? 12 : 12 * Math.min(1, hSpeed / 8) * turn;
      facing = lerpAngle(facing, Math.atan2(vel.x, vel.z), 1 - Math.exp(-dt * rate));
    }
    if (reflection?.seated) {
      moveId = MOVE.REFLECT;
      facing = lerpAngle(facing, Math.PI, 1 - Math.exp(-dt * 12));
    }
    pointing = !reflection && !sling.active && pointWanted && !swinging && !climbing && !combat.active && moveId === MOVE.NONE;
    if (pointing && hSpeed < 3) {
      // square up to whoever we are pointing at
      facing = lerpAngle(facing, pointYaw(pos, pointTarget, pointTwo ? pointTarget2 : null, facing), 1 - Math.exp(-dt * 10));
    }
    rig.group.rotation.y = facing;

    // body hangs from the hands: lean into the arc (head toward the anchor) once latched
    const swingLatched = swinging && swing.latched;
    let airSteerX = 0, airSteerZ = 0;
    if (!grounded && !climbing && !swingLatched && !wallRun && !combat.active && mantleT < 0 && hasInput) {
      airSteerX = _move.x * Math.cos(facing) - _move.z * Math.sin(facing);
      airSteerZ = _move.x * Math.sin(facing) + _move.z * Math.cos(facing);
    }
    let groundDist = Infinity;
    if (!grounded && !climbing && !swingLatched && !wallRun && !combat.active && mantleT < 0 && vel.y < -3) {
      groundDist = groundClearance(Math.min(26, Math.max(8, -vel.y * 0.42)));
    }
    let tiltTarget = 0;
    if (swingLatched) {
      if (swing.running) {
        tiltTarget = 0.1; // on his feet, not hanging from the line
      } else if (swing.zipReleased) {
        // Free ballistic arc after web release: orient pitch to flight velocity instead of the detached anchor
        tiltTarget = THREE.MathUtils.clamp(Math.atan2(hSpeed, vel.y) * 0.72, 0.18, 1.25);
      } else {
        const u = swing.ropeDir; // anchor -> hand
        let fwdC = -(u.x * Math.sin(facing) + u.z * Math.cos(facing));
        if (swing.zipping && u.y > 0) fwdC = Math.abs(fwdC); // zipping down: always head first, never on the back
        tiltTarget = THREE.MathUtils.clamp(Math.atan2(fwdC, -u.y), -1.2, 1.2) * 0.85;
      }
    } else if (wallRun) {
      tiltTarget = vertWallRun
        ? -1.16 // body perpendicular to facade, feet running right on the glass
        : THREE.MathUtils.clamp(-Math.atan2(vel.y, hSpeed) * 0.6, -0.5, 0.5); // run up or down the face
    } else if (moveId === MOVE.SLIDE) {
      tiltTarget = -0.35;
    } else if (moveId === MOVE.ALIGHT) {
      tiltTarget = 0.06; // feet under the body
    } else if (!grounded && !climbing && !combat.active && mantleT < 0) {
      // free flight: rise leans chest up, neutral fall tips gently forward, Shift commits to
      // a velocity-aligned head-first nosedive, and Space opens into a belly-down skydiver arch
      const fallSpeed = Math.max(0, -vel.y);
      let neutralPitch;
      if (vel.y > 0) {
        neutralPitch = THREE.MathUtils.clamp(-vel.y * 0.016, -0.22, 0) * (0.35 + 0.65 * Math.min(1, hSpeed / 10));
      } else {
        const spdPitch = THREE.MathUtils.clamp(fallSpeed * 0.018, 0, 0.46) * Math.min(1, hSpeed / 10);
        const dropPitch = THREE.MathUtils.smoothstep(fallSpeed, 14, 48) * 0.32;
        neutralPitch = spdPitch + dropPitch;
        if (groundDist < Infinity) {
          const tti = groundDist / Math.max(fallSpeed, 1);
          const prep = 1 - THREE.MathUtils.smoothstep(tti, 0.10, 0.40);
          neutralPitch += (0.14 - neutralPitch) * prep * 0.78;
        }
      }
      if (spread > 0.001) {
        const fallAngle = Math.atan2(fallSpeed, Math.max(hSpeed, 2));
        const spreadPitch = 0.54 + 0.62 * THREE.MathUtils.smoothstep(fallAngle, 0.25, 1.35) - airSteerZ * 0.14;
        tiltTarget = neutralPitch + (spreadPitch - neutralPitch) * spread;
      } else if (diving && fallSpeed > 1.5) {
        const diveAmt = THREE.MathUtils.smoothstep(fallSpeed, 1.5, 16);
        const fallAngle = Math.atan2(fallSpeed, Math.max(hSpeed, 5));
        let divePitch = THREE.MathUtils.clamp(1.38 + fallAngle * 0.84 + airSteerZ * 0.16, 1.45, 2.58);
        // straight-down plunge without roll speed: begin swinging feet beneath just before touchdown
        if (hSpeed < ROLL_SPEED && groundDist < Math.max(4, fallSpeed * 0.15)) {
          const pull = 1 - THREE.MathUtils.smoothstep(groundDist / Math.max(fallSpeed, 1), 0.03, 0.15);
          divePitch += (0.55 - divePitch) * pull * 0.7;
        }
        tiltTarget = neutralPitch + (divePitch - neutralPitch) * diveAmt;
      } else {
        tiltTarget = neutralPitch;
      }
    }
    tilt += (tiltTarget - tilt) * (1 - Math.exp(-dt * (moveId === MOVE.ALIGHT ? 20 : grounded ? 16 : 10)));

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
    const wallYawNow = Math.atan2(-wallN.x, -wallN.z);
    const wallWrapVal = climbing && wrapT >= 0 ? Math.sin(Math.PI * wrapU) * Math.sign(wrapTurn) : 0;
    const groundBraking = grounded && !swinging && !climbing && !wallRun
      && (!hasInput || (hSpeed > 0.5 && (vel.x * _move.x + vel.z * _move.z) / hSpeed < -0.35));
    animate(rig, dt, { recoil, recoilSide,
      street: heliRide.active ? heliRide.state : street.active ? street.state : null,
      rimRun: rimRun.active,
      platform: ride && groundBox?.vehicle === ride ? ride : null,
      swinging: swinging && !swing.running, tetherRun: swing.running, zipping: swing.zipping, flip: flipAngle, tilt, hSpeed: runSpeed, vx: vel.x, vy: vel.y, vz: vel.z, grounded: grounded || swing.running, climbing,
      braking: groundBraking,
      // falling, the eyes go to the next web point; otherwise to whoever main.js picked
      // over a car he watches the way ahead (the poses in vaultTricks.js), not the next web
      look: moveId === MOVE.VAULT ? null : (!grounded && swing.nextAnchor) || look, lookHard: moveId !== MOVE.VAULT && !grounded && Boolean(swing.nextAnchor),
      climbVel: climbing ? vel.y : 0,
      climbRoll: climbing ? climbRoll : 0,
      survey: climbing && !inspecting ? _survey.set(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)) : null,
      wallYaw: wallYawNow, grid, overhang: moveId === MOVE.OVERHANG ? overhang : null,
      wallClear: climbing && clearLeft > 0,
      wallWrap: wallWrapVal,
      wallWrapKind: climbing && wrapT >= 0 ? wrapKind : 0,
      wallSkidVel: climbing && absorbT > 0 ? absorbVel : null,
      climbSide: climbing ? vel.x * Math.cos(wallYawNow) - vel.z * Math.sin(wallYawNow) : 0, sprint, time,
      tension: swing.tension, anchor: swinging ? swing.anchor : null,
      swingHand: swing.hand,
      swingAge: swing.age,
      swingLatched: swing.latched,
      swingLatchAge: swing.latchAge,
      zipLatched: swing.latched,
      zipLatchAge: swing.latchAge,
      zipReleased: swing.zipReleased,
      zipReleaseAge: swing.zipReleaseAge,
      catchImpact: swing.catchImpact,
      pumping: swing.pumping,
      steer: swing.steerInput,
      skim: swing.skimIntensity,
      swingVariant: swing.variant,
      swingHop: swing.hopPending,
      nextAnchor: swing.nextAnchor,
      releaseStyle: swing.lastReleaseStyle,
      diving,
      spread,
      airSteerX,
      airSteerZ,
      groundDist,
      point: pointing ? pointTarget : null,
      point2: pointing && pointTwo ? pointTarget2 : null,
      vault: street.state.vault,
      sling: sling.active ? { a: sling.anchors[0], b: sling.anchors[1], load: sling.load } : null,
      attack: atkState,
      jump: jumpState,
      move: moveId,
      moveU,
      charId: skin.wanted,
    });
    let gaitMode = null;
    if (swing.running && !combat.active) gaitMode = 'run';
    else if (!swinging && !combat.active) {
      if (climbing) gaitMode = 'climb';
      else if (wallRun) gaitMode = 'wallrun';
      else if (grounded && (moveId === MOVE.NONE || moveId === MOVE.CHARGE) && hSpeed > 0.5 && (rig._mo?.brake ?? 0) < 0.5) gaitMode = 'run';
    }
    footfalls.update(gaitMode, runSpeed, skin.wanted || 'incendio');
    skin.update(dt);
    root.updateMatrixWorld(true);
    swing.render(dt);
    sling.render(dt);
    attackVfx.update(dt, {
      rootPos: pos,
      facing,
      gauntlets: rig.gauntlets,
      attack: atkState,
      jump: jumpState,
      charId: skin.wanted,
      grounded,
    });

    const speed3 = vel.length();
    let dYaw = yaw - audioYaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    audioYaw = yaw;
    audioState.speed = speed3;
    audioState.vel = vel;
    audioState.grounded = grounded;
    audioState.swinging = swingLatched;
    audioState.zipping = swing.zipping && swing.latched && !swing.zipReleased;
    audioState.tension = swing.tension;
    audioState.skim = swing.skimIntensity;
    audioState.steer = swing.steerInput;
    audioState.yawRate = dt > 0 ? dYaw / dt : 0;
    audioState.profile = skin.wanted || 'incendio';
    audioState.sliding = sliding ? Math.min(1, hSpeed / 22) : 0;
    audioState.wallSkid = climbing && absorbT > 0 ? Math.min(1, absorbVel.length() / 24) : 0;
    audioState.releaseHint = swingLatched && !swing.zipping ? swing.releaseHint : 0;
    audio.update(dt, audioState);
    updateCamera(dt, speed3);
  }

  function tryOuterCornerWrap(tx, tz, horizSpd, sprint) {
    if (wrapCooldown > 0) return false;
    const R = RADIUS + EPS;
    // 1. Find exact old wall face plane just behind us along -T
    _dir.copy(climbN).negate();
    let oldHit = null;
    for (let k = 0; k < 2 && !oldHit; k++) {
      _probe.set(pos.x - tx * (RADIUS + 0.18), pos.y + (k === 0 ? 0.35 : 1.05), pos.z - tz * (RADIUS + 0.18));
      const h = grid.raycast(_probe, _dir, RADIUS + 0.45);
      if (h && h.normal.dot(climbN) > 0.9) oldHit = h;
    }
    if (!oldHit) return false;
    _wrapFace.copy(oldHit.point);
    const faceDist = (pos.x - _wrapFace.x) * climbN.x + (pos.z - _wrapFace.z) * climbN.z;
    if (faceDist < 0.15 || faceDist > RADIUS + 0.45) return false;

    // 2. Probe for perpendicular adjacent wall face around the corner (normal = +T) at near & far
    //    depths and two body heights so we only wrap onto real climbable building walls.
    _wrapT.set(tx, 0, tz);
    _dir.set(-tx, 0, -tz);
    const y0 = pos.y + 0.35;
    const y1 = pos.y + 0.95;
    const startAlongT = RADIUS + 0.30;
    const maxRay = RADIUS + 0.95;
    let sideHit = null;
    let sidePlane = 0;
    const axisIsX = Math.abs(tx) > 0.5;
    for (let dIdx = 0; dIdx < 2; dIdx++) {
      const depthBack = dIdx === 0 ? 0.20 : WRAP_MIN_DEPTH;
      const bx = axisIsX ? pos.x + tx * startAlongT : _wrapFace.x - climbN.x * depthBack;
      const bz = axisIsX ? _wrapFace.z - climbN.z * depthBack : pos.z + tz * startAlongT;
      for (let hIdx = 0; hIdx < 2; hIdx++) {
        _probe.set(bx, hIdx === 0 ? y0 : y1, bz);
        const h = grid.raycast(_probe, _dir, maxRay);
        if (!h || h.normal.dot(_wrapT) < 0.9) return false;
        const plane = axisIsX ? h.point.x : h.point.z;
        if (!sideHit) {
          sideHit = h;
          sidePlane = plane;
        } else if (Math.abs(plane - sidePlane) > 0.08) {
          return false;
        }
      }
    }
    if (!sideHit || sideHit.box.max.y - pos.y <= STEP_UP) return false;

    // 3. Exact 3D corner edge pivot
    const pivotX = axisIsX ? sidePlane : _wrapFace.x;
    const pivotZ = axisIsX ? _wrapFace.z : sidePlane;
    const alongT = (pos.x - pivotX) * tx + (pos.z - pivotZ) * tz;
    if (alongT < -0.15 || alongT > RADIUS + 0.45) return false;

    // 4. Verify destination on new face + outer corner airspace are clear and backed by real wall
    const endX = pivotX + tx * R - climbN.x * WRAP_EXIT;
    const endZ = pivotZ + tz * R - climbN.z * WRAP_EXIT;
    const midX = pivotX + (tx + climbN.x) * R;
    const midZ = pivotZ + (tz + climbN.z) * R;
    if (blockedAt(endX, pos.y, endZ) || blockedAt(midX, pos.y, midZ)) return false;

    _probe.set(endX, y0, endZ);
    _dir.set(-tx, 0, -tz);
    const endCheck = grid.raycast(_probe, _dir, RADIUS + 0.15);
    if (!endCheck || endCheck.normal.dot(_wrapT) < 0.9) return false;

    commitOuterWrap(pivotX, pivotZ, tx, tz, endCheck.box, Math.max(0, alongT), horizSpd, sprint);
    return true;
  }

  // Swing round to the face with outward normal (tx, tz), along an arc about the corner at the pivot.
  function commitOuterWrap(pivotX, pivotZ, tx, tz, box, dt0, horizSpd, sprint) {
    const R = RADIUS + EPS;
    wrapBulge = 0;
    wrapOldN.copy(climbN);
    wrapNewN.set(tx, 0, tz);
    wrapPivot.set(pivotX, pos.y, pivotZ);
    wrapBox = box;
    const dn = Math.max(0.05, (pos.x - pivotX) * wrapOldN.x + (pos.z - pivotZ) * wrapOldN.z);
    wrapTheta0 = Math.min(Math.PI * 0.42, Math.atan2(dt0, dn));
    wrapR0 = Math.hypot(dt0, dn);
    const arcLen = (Math.PI * 0.5 - wrapTheta0) * R;
    const totalLen = arcLen + WRAP_EXIT;
    wrapUArc = arcLen / totalLen;
    const baseSpd = sprint ? CLIMB_FAST : CLIMB_SPEED;
    wrapSpeed = THREE.MathUtils.clamp(Math.max(horizSpd, baseSpd * 0.78), 2.5, CLIMB_FAST);
    wrapDur = THREE.MathUtils.clamp(totalLen / wrapSpeed, 0.15, 0.36);
    wrapVy = vel.y;
    const oldCamYaw = Math.atan2(wrapOldN.x, wrapOldN.z);
    const newCamYaw = Math.atan2(wrapNewN.x, wrapNewN.z);
    wrapTurn = Math.atan2(Math.sin(newCamYaw - oldCamYaw), Math.cos(newCamYaw - oldCamYaw));
    wrapAngleDone = 0;
    wrapCam = true;
    wrapKind = 1;
    wrapT = 0;
    wrapU = 0;
  }

  // Carved stone has corners tryOuterCornerWrap() will not take: stepped, banded, or too slim. Before letting go,
  // feel round the side for any upright face an arm could reach, and take the nearest that has room for the body.
  function feelRoundCorner(tx, tz, horizSpd, sprint) {
    const R = RADIUS + EPS;
    for (const back of [0.2, 0.45, 0.75, 1.1]) {
      for (const h of [1.05, 0.35, 1.6]) {
        // where the body would be, `back` metres behind the face it is leaving
        const bx = pos.x - climbN.x * (R + back), bz = pos.z - climbN.z * (R + back);
        _probe.set(bx + tx * 1.1, pos.y + h, bz + tz * 1.1);
        _dir.set(-tx, 0, -tz);
        const hit = grid.raycast(_probe, _dir, 2.4);
        if (!hit || hit.normal.x * tx + hit.normal.z * tz < 0.9 || hit.box.spireTip || hit.box.max.y - pos.y <= STEP_UP) continue;
        // that face, as far along from here; a moulding beside the body holds it a little farther off
        const face = 1.1 - hit.distance;
        let along = null;
        for (let off = 0; off < 0.45 && along === null; off += 0.08) {
          if (!blockedAt(bx + tx * (face + off + R), pos.y, bz + tz * (face + off + R))) along = face + off;
        }
        if (along === null) continue;
        const px = bx + tx * along + climbN.x * WRAP_EXIT, pz = bz + tz * along + climbN.z * WRAP_EXIT;
        const dn = R + back - WRAP_EXIT, side = Math.max(0, -along), th0 = Math.min(Math.PI * 0.42, Math.atan2(side, dn)), r0 = Math.hypot(side, dn);
        let clear = false, bulge = 0;
        for (; bulge < 0.5 && !clear; bulge += 0.15) { // wider round the mouldings of the corner itself
          clear = true;
          for (const k of [0.25, 0.5, 0.75, 1]) {
            const th = th0 + (Math.PI / 2 - th0) * k, rr = r0 + (R - r0) * k + bulge * Math.sin(Math.PI * k);
            if (blockedAt(px + (climbN.x * Math.cos(th) + tx * Math.sin(th)) * rr, pos.y, pz + (climbN.z * Math.cos(th) + tz * Math.sin(th)) * rr)) clear = false;
          }
        }
        if (!clear) continue;
        commitOuterWrap(px, pz, tx, tz, hit.box, side, horizSpd, sprint);
        wrapBulge = bulge - 0.15;
        return true;
      }
    }
    return false;
  }

  // Up over an edge too shallow to pull up onto (a course of roof tiles, a sill): just step onto it.
  function stepOntoEdge() {
    for (const inward of [0.45, 0.25, 0.1]) {
      const ex = pos.x - climbN.x * inward, ez = pos.z - climbN.z * inward;
      let fy = -Infinity; // the highest of what the feet cover: on a stepped roof half of them is a course further up
      for (const [ox, oz] of [[0, 0], [0.38, 0], [-0.38, 0], [0, 0.38], [0, -0.38]]) fy = Math.max(fy, findLandingFloor(ex + ox, pos.y + 0.1, ez + oz, 0.7));
      if (fy === -Infinity || blockedAt(ex, fy, ez)) continue;
      startMantle((pos.x + ex) / 2, Math.max(pos.y, fy) + 0.08, (pos.z + ez) / 2, ex, fy, ez, -climbN.x * 2.5, -climbN.z * 2.5, 0.14, 0);
      return true;
    }
    return false;
  }

  function tryInnerCornerWrap(box, normal, horizSpd, sprint, approach = 0) {
    if (wrapCooldown > 0 || !box || box.max.y - pos.y <= STEP_UP) return false;
    if (Math.abs(normal.dot(climbN)) > 0.1) return false;
    let glide = approach > 0 ? -1 : 0;
    // head first, the feet need the same room behind them on the way out
    for (const d of [approach > 0 ? HEAD_REACH : INNER_GLIDE, 0.18, 0]) {
      const ex = pos.x + climbN.x * d - normal.x * approach, ez = pos.z + climbN.z * d - normal.z * approach;
      if (!blockedAt(ex, pos.y, ez)) {
        _probe.set(ex, pos.y + 0.35, ez);
        _dir.copy(normal).negate();
        const h = grid.raycast(_probe, _dir, RADIUS + 0.15);
        if (h && h.normal.dot(normal) > 0.9) { glide = d; break; }
      }
    }
    if (glide < 0) return false;
    wrapApproach = approach;
    wrapOldN.copy(climbN);
    wrapNewN.copy(normal);
    wrapPivot.copy(pos);
    wrapBox = box;
    wrapGlide = glide;
    const baseSpd = sprint ? CLIMB_FAST : CLIMB_SPEED;
    wrapSpeed = THREE.MathUtils.clamp(Math.max(horizSpd, baseSpd * 0.78), 2.5, CLIMB_FAST);
    wrapDur = THREE.MathUtils.clamp(glide > 0 ? (2 * Math.max(glide, approach)) / wrapSpeed : 0.20, 0.17, approach > 0 ? 0.40 : 0.28);
    wrapVy = vel.y;
    const oldCamYaw = Math.atan2(wrapOldN.x, wrapOldN.z);
    const newCamYaw = Math.atan2(wrapNewN.x, wrapNewN.z);
    wrapTurn = Math.atan2(Math.sin(newCamYaw - oldCamYaw), Math.cos(newCamYaw - oldCamYaw));
    wrapAngleDone = 0;
    wrapCam = true;
    wrapKind = -1;
    wrapT = 0;
    wrapU = 0;
    return true;
  }

  function updateCornerWrap(dt, fz, rx, jump, hasInput, sprint) {
    if (jump) {
      exitCornerWrap();
      climbing = false;
      climbRoll = 0;
      leapOffWall(hasInput);
      return;
    }

    const R = RADIUS + EPS;
    wrapT += dt;
    const u = Math.min(1, wrapT / wrapDur);
    wrapU = u;

    let thetaFrac = 1;
    if (wrapKind > 0) {
      if (u <= wrapUArc) {
        const a = wrapUArc > 1e-4 ? u / wrapUArc : 1;
        const theta = wrapTheta0 + (Math.PI * 0.5 - wrapTheta0) * a;
        thetaFrac = a;
        const r = wrapR0 + (R - wrapR0) * a + wrapBulge * Math.sin(Math.PI * a);
        const c = Math.cos(theta), s = Math.sin(theta);
        pos.x = wrapPivot.x + (wrapOldN.x * c + wrapNewN.x * s) * r;
        pos.z = wrapPivot.z + (wrapOldN.z * c + wrapNewN.z * s) * r;
        wallN.set(wrapOldN.x * c + wrapNewN.x * s, 0, wrapOldN.z * c + wrapNewN.z * s).normalize();
        vel.x = (wrapNewN.x * c - wrapOldN.x * s) * wrapSpeed;
        vel.z = (wrapNewN.z * c - wrapOldN.z * s) * wrapSpeed;
      } else {
        const b = wrapUArc < 1 - 1e-4 ? (u - wrapUArc) / (1 - wrapUArc) : 1;
        pos.x = wrapPivot.x + wrapNewN.x * R - wrapOldN.x * (WRAP_EXIT * b);
        pos.z = wrapPivot.z + wrapNewN.z * R - wrapOldN.z * (WRAP_EXIT * b);
        wallN.copy(wrapNewN);
        vel.x = -wrapOldN.x * wrapSpeed;
        vel.z = -wrapOldN.z * wrapSpeed;
      }
    } else {
      const easeU = u * u * (3 - 2 * u);
      thetaFrac = easeU;
      const theta = Math.PI * 0.5 * easeU;
      const c = Math.cos(theta), s = Math.sin(theta);
      wallN.set(wrapOldN.x * c + wrapNewN.x * s, 0, wrapOldN.z * c + wrapNewN.z * s).normalize();
      const gFrac = u * u;
      const aFrac = u * (2 - u); // keeps its pace into the corner and hands it over to the glide out
      pos.x = wrapPivot.x + wrapOldN.x * (wrapGlide * gFrac) - wrapNewN.x * (wrapApproach * aFrac);
      pos.z = wrapPivot.z + wrapOldN.z * (wrapGlide * gFrac) - wrapNewN.z * (wrapApproach * aFrac);
      const gVel = wrapDur > 1e-4 ? (2 * wrapGlide * u) / wrapDur : 0;
      const aVel = wrapDur > 1e-4 ? (2 * wrapApproach * (1 - u)) / wrapDur : 0;
      vel.x = wrapOldN.x * gVel - wrapNewN.x * aVel;
      vel.z = wrapOldN.z * gVel - wrapNewN.z * aVel;
    }

    if (wrapCam) {
      const wantAngle = wrapTurn * thetaFrac;
      const dAng = wantAngle - wrapAngleDone;
      yaw += dAng;
      wrapAngleDone = wantAngle;
    }
    updateClimbRoll(Boolean(fz || rx));
    steerClimb(dt, fz, rx);

    // Preserve vertical climb motion (diagonal W+D / S+D spirals smoothly around corners)
    const cr = Math.cos(climbView), sr = Math.sin(climbView);
    const wantY = cr * fz - sr * rx;
    const wantVy = THREE.MathUtils.clamp(wantY, -1, 1) * (sprint ? CLIMB_FAST : CLIMB_SPEED)
      * (Math.abs(rx) + Math.abs(fz) > 1 ? 0.7071 : 1);
    wrapVy += (wantVy - wrapVy) * (1 - Math.exp(-CLIMB_GRIP * dt));
    let dy = wrapVy * dt;
    if (Math.abs(dy) > 1e-5) {
      const testX = wrapKind > 0 ? wrapPivot.x + (wrapOldN.x + wrapNewN.x) * R : pos.x;
      const testZ = wrapKind > 0 ? wrapPivot.z + (wrapOldN.z + wrapNewN.z) * R : pos.z;
      if (dy > 0) {
        _probe.set(testX, pos.y + HEIGHT - 0.02, testZ);
        _dir.set(0, 1, 0);
        const h = grid.raycast(_probe, _dir, dy + 0.04);
        if (h && h.normal.y < -0.5) { dy = Math.max(0, h.distance - 0.04); wrapVy = 0; }
        if (wrapBox && pos.y + dy > wrapBox.max.y - LIP + 0.05) {
          dy = Math.max(0, (wrapBox.max.y - LIP + 0.05) - pos.y);
          wrapVy = 0;
        }
      } else {
        _probe.set(testX, pos.y + 0.04, testZ);
        _dir.set(0, -1, 0);
        const h = grid.raycast(_probe, _dir, -dy + 0.04);
        if (h && h.normal.y > 0.5) { dy = -Math.max(0, h.distance - 0.04); wrapVy = 0; }
      }
      pos.y += dy;
      if (pos.y < 0) { pos.y = 0; wrapVy = 0; }
    }
    vel.y = wrapVy;

    if (u >= 1) {
      if (wrapCam) {
        yaw += wrapTurn - wrapAngleDone;
        wrapAngleDone = wrapTurn;
      }
      wallN.copy(wrapNewN);
      wallBox = wrapBox;
      wrapT = -1;
      wrapKind = 0;
      wrapCam = false;
      wrapBox = null;
      wrapCooldown = 0.08;
      updateClimbRoll();
    }
  }

  function updateClimb(dt, fz, rx, jump, hasInput, sprint) {
    if (wrapT >= 0) {
      updateCornerWrap(dt, fz, rx, jump, hasInput, sprint);
      return;
    }
    if (jump) { // character-styled leap off the wall
      climbing = false;
      climbRoll = 0;
      leapOffWall(hasInput);
      return;
    }
    climbN.copy(wallN);
    updateClimbRoll(Boolean(fz || rx));

    if (absorbT > 0) { // braced against a hard hit: skid along the wall until the speed is gone
      absorbT -= dt;
      absorbVel.multiplyScalar(Math.exp(-8 * dt));
      vel.copy(absorbVel);
      const held = moveBody(vel.x * dt - climbN.x * dt, vel.y * dt, vel.z * dt - climbN.z * dt);
      if (grounded) { climbing = false; absorbT = 0; noClimbTimer = 0.3; return; }
      if (held && !sideBox && vel.y > 0 && wallBox.max.y - pos.y <= LIP && mantleLip(0, 0.25)) return;
      if (!held || ceilBox || sideBox) absorbT = 0;
      wallN.copy(climbN);
      if (absorbT <= 0) { absorbT = 0; vel.set(0, 0, 0); }
      return;
    }
    const toTurn = steerClimb(dt, fz, rx);

    if (clearLeft > 0) { // shimmy out around a sign / ledge lip before climbing on
      const step = Math.min(clearLeft, CLEAR_SPEED * dt);
      clearLeft -= step;
      // Hold the climbing pace for afterwards, so a run of shallow bands is not a stop at each one.
      if (clearLeft > 0.6) vel.set(0, 0, 0);
      if (moveBody(climbN.x * step, 0, climbN.z * step)) clearLeft = 0;
      wallN.copy(climbN);
      return;
    }

    // Orthonormal basis on the wall aligned with the camera: W/S along up, A/D along rt.
    // The body turns to face whichever way that sends it (steerClimb).
    const cr = Math.cos(climbView), sr = Math.sin(climbView);
    const upX = sr * wallN.z, upY = cr, upZ = -sr * wallN.x;
    const rtX = cr * wallN.z, rtY = -sr, rtZ = -cr * wallN.x;

    // Holding Shift + W while oriented mostly upward launches straight into an upright vertical wall-sprint
    // (only when headroom isn't blocked by an un-clearable ceiling and cooldown has elapsed)
    if (fz > 0 && upY > 0.5 && sprint && noWallRunTimer === 0 && wallBox && wallBox.max.y - pos.y > LIP) {
      const overhead = probeOverhead(0.55, climbN);
      const blocked = overhead && clearance(overhead.box, climbN) > MAX_CLEAR;
      if (!blocked && startWallRun(Math.max(vel.y, 10), true, true)) return;
    }

    // ease toward the wanted speed along the wall, the same in every direction once facing it
    _dir.set(upX * fz + rtX * rx, upY * fz + rtY * rx, upZ * fz + rtZ * rx);
    if (_dir.lengthSq() > 1) _dir.normalize();
    _dir.multiplyScalar(sprint ? CLIMB_FAST : CLIMB_SPEED);
    const wantX = _dir.x, wantY = _dir.y, wantZ = _dir.z;
    // While the body comes round it crawls where it is facing, so it takes the turn as a curve
    // instead of spinning on the spot or sliding off sideways
    const pace = 0.55 + 0.45 * Math.max(0, Math.cos(toTurn)), bend = -0.8 * toTurn;
    const cb = Math.cos(bend) * pace, sb = Math.sin(bend) * pace;
    _dir.set(wantX * cb + wantY * wallN.z * sb, wantY * cb - (wantX * wallN.z - wantZ * wallN.x) * sb, wantZ * cb - wantY * wallN.x * sb);
    vel.addScaledVector(wallN, -vel.dot(wallN));
    // The limbs carry the body: each pull surges, and it slows as the next hand reaches. The mean pace stays the same.
    vel.divideScalar(stroke);
    vel.lerp(_dir, 1 - Math.exp(-CLIMB_GRIP * dt));
    const pull = rig.gait.active ? STROKE * Math.max(0, Math.cos(toTurn)) ** 4 : 0;
    const beat = (1 + pull * Math.cos(4 * Math.PI * (rig.gait.phase - STROKE_PEAK))) / Math.sqrt(1 - pull * pull);
    stroke += (beat - stroke) * (1 - Math.exp(-dt * 30));
    vel.multiplyScalar(stroke);
    if (_dir.lengthSq() === 0 && vel.lengthSq() < 0.01) vel.set(0, 0, 0);
    // a curve must not carry the hero up past the edge when the keys only ask to go along it
    if (wantY <= 0.1 && wallBox && wallBox.max.y - pos.y <= LIP + 0.1) vel.y = Math.min(vel.y, 0);
    if (wallBox?.spire && Math.abs(rx) < 0.1 && fz > 0.1) {
      const sp = wallBox.spire;
      const boxW = Math.abs(climbN.z) > 0.5 ? wallBox.max.x - wallBox.min.x : wallBox.max.z - wallBox.min.z;
      if (boxW < 1.6) {
        if (Math.abs(climbN.z) > 0.5) vel.x += THREE.MathUtils.clamp((sp.x - pos.x) * 4, -2.5, 2.5) * Math.min(1, dt * 8);
        else vel.z += THREE.MathUtils.clamp((sp.z - pos.z) * 4, -2.5, 2.5) * Math.min(1, dt * 8);
      }
    }
    const preHoriz = Math.hypot(vel.x, vel.z);
    const preX = vel.x, preY = vel.y, preZ = vel.z;
    // Lean out ahead of a shallow lip coming up (a band, a sill, a window frame), timed to clear it
    // as the head arrives, so a run of them reads as one deliberate line instead of a pop at each.
    let lean = 0, hold = false;
    if (wantY > 0.6 * Math.hypot(wantX, wantY, wantZ)) {
      const deep = probeOverhead(SWING_AHEAD, climbN);
      if (deep && swingAround(deep.box, preX * 0.4, preZ * 0.4)) return;
    }
    if (wantY > 0.1 && vel.y > 0.3) {
      const hit = probeOverhead(LEAN_AHEAD, climbN, RADIUS + EPS * 2);
      const need = hit ? clearance(hit.box, climbN) + 0.01 : 0; // a hair over, so the head never brushes it
      if (need > 0.01 && need <= LEAN_MAX) {
        const eta = Math.max(dt, (hit.distance - 0.04) / (vel.y * 1.2) - dt); // clear it a frame before the head arrives, even on a surge
        lean = Math.min(need, Math.max(need / eta, LEAN_MIN) * dt);
      }
      hold = !!hit && need > -0.05 && need <= 0.01; // already just clear: don't press back under it
    }
    const push = lean > 0 || hold ? 0 : 0.5;
    let contact = moveBody((vel.x - wallN.x * push) * dt + climbN.x * lean, vel.y * dt, (vel.z - wallN.z * push) * dt + climbN.z * lean);

    // Sideways blocker: shimmy out around shallow billboards/trim, or smoothly turn onto deep inside-corner walls
    if (sideBox) {
      const need = clearance(sideBox, climbN);
      if (need > 0 && need <= SIDE_CLEAR_MAX) {
        wallN.copy(climbN);
        clearLeft = need;
        return;
      }
      if (need > SIDE_CLEAR_MAX && tryInnerCornerWrap(sideBox, sideN, Math.max(preHoriz, Math.hypot(wantX, wantZ)), sprint)) {
        return;
      }
    }
    // Brushing something beside the climber must not turn them to face it: they are still on the wall they were on
    if (contact && wallN.dot(climbN) < 0.9) { contact = false; wallN.copy(climbN); }
    // Crawling sideways the head arrives first: start turning onto a deep inside-corner wall before it gets there
    const facing = Math.sin(climbView + climbFace.a), headX = facing * wallN.z, headZ = -facing * wallN.x;
    const headLat = Math.abs(headX + headZ);
    if (headLat > 0.3 && vel.x * headX + vel.z * headZ > 0.5) {
      _move.set(headX, 0, headZ).normalize();
      _probe.set(pos.x, pos.y + 1, pos.z);
      const ahead = grid.raycast(_probe, _move, RADIUS + HEAD_REACH * headLat);
      if (ahead && ahead.normal.dot(_move) < -0.9 && clearance(ahead.box, climbN) > SIDE_CLEAR_MAX) {
        _wrapT.copy(ahead.normal);
        const gap = Math.max(0, ahead.distance - RADIUS - EPS);
        if (tryInnerCornerWrap(ahead.box, _wrapT, preHoriz, sprint, gap)) return;
      }
    }
    // Overhead sign, marquee or roof lip: step out around it
    if (wantY > 0.1 && ceilBox) {
      const need = clearance(ceilBox, climbN);
      if (need > 0 && need <= MAX_CLEAR) {
        wallN.copy(climbN);
        clearLeft = need;
        vel.set(preX, preY, preZ); // the lip stopped the body, not the climb
        return;
      }
    }

    // Outer (convex) building corner wrap: when moving laterally past the wall edge with open air behind,
    // wrap smoothly 90° onto the perpendicular building face instead of dropping off.
    const latInX = wantX - climbN.x * (wantX * climbN.x + wantZ * climbN.z);
    const latInZ = wantZ - climbN.z * (wantX * climbN.x + wantZ * climbN.z);
    const latVelX = vel.x - climbN.x * (vel.x * climbN.x + vel.z * climbN.z);
    const latVelZ = vel.z - climbN.z * (vel.x * climbN.x + vel.z * climbN.z);
    const latInMag = Math.hypot(latInX, latInZ);
    const latVelMag = Math.hypot(latVelX, latVelZ);
    if (latInMag > 0.25 || latVelMag > 0.6) {
      const useX = latInMag > 0.25 ? latInX : latVelX;
      const useZ = latInMag > 0.25 ? latInZ : latVelZ;
      const tx = Math.abs(climbN.z) > 0.5 ? Math.sign(useX) : 0;
      const tz = Math.abs(climbN.x) > 0.5 ? Math.sign(useZ) : 0;
      if ((tx !== 0 || tz !== 0) && (latInX * tx + latInZ * tz >= -0.05)) {
        let centerHit = false;
        _move.copy(climbN).negate();
        for (let k = 0; k < 2; k++) {
          _probe.set(pos.x, pos.y + (k === 0 ? 0.35 : 1.05), pos.z);
          const h = grid.raycast(_probe, _move, RADIUS + REACH);
          if (h && h.normal.dot(climbN) > 0.9) { centerHit = true; break; }
        }
        if (!centerHit && tryOuterCornerWrap(tx, tz, Math.max(latVelMag, latInMag), sprint)) {
          return;
        }
      }
    }

    if (!contact && (lean > 0 || hold)) { wallN.copy(climbN); return; } // out for a lip just above, still in reach of the wall
    if (!contact) {
      if (wantY > 0.1 && wallBox?.spire && pos.y >= wallBox.spire.y - LIP - 0.35) {
        if (perchOnSpire(wallBox.spire, { dirX: -climbN.x, dirZ: -climbN.z })) return;
      }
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
      if (gap === Infinity && wallBox?.spire && pos.y < wallBox.spire.y) {
        const sp = wallBox.spire;
        const px = Math.abs(climbN.z) > 0.5 ? sp.x : pos.x;
        const pz = Math.abs(climbN.x) > 0.5 ? sp.z : pos.z;
        const latOff = Math.hypot(px - pos.x, pz - pos.z);
        if (latOff < RADIUS + 0.45) {
          for (let k = 0; k < 2; k++) {
            _dir.set(px, pos.y + (k === 0 ? 0.3 : HEIGHT * 0.65), pz);
            const hit = grid.raycast(_dir, _move, RADIUS + REACH);
            if (hit && hit.normal.dot(climbN) > 0.9 && hit.distance < gap) gap = hit.distance;
          }
          if (gap < Infinity) {
            const latStep = Math.min(latOff, CLEAR_SPEED * dt);
            const dxLat = latOff > 1e-4 ? ((px - pos.x) / latOff) * latStep : 0;
            const dzLat = latOff > 1e-4 ? ((pz - pos.z) / latOff) * latStep : 0;
            const step = THREE.MathUtils.clamp(gap - RADIUS - EPS, -CLEAR_SPEED * dt, CLEAR_SPEED * dt);
            moveBody(_move.x * step + dxLat, 0, _move.z * step + dzLat);
            wallN.copy(climbN);
            return;
          }
        }
      }
      if (gap < Infinity) {
        // Settle back onto the face behind a lip, quick over a deep step, gentle over the last few centimetres.
        let want = gap - RADIUS - EPS;
        if (want > 0 && wantY > 0.1) want = Math.min(want, overheadSlack(LEAN_AHEAD, climbN)); // a lip just above: stay out for it
        const speed = Math.min(CLEAR_SPEED, Math.abs(want) * 5 + 0.35);
        const step = THREE.MathUtils.clamp(want, -speed * dt, speed * dt);
        if (Math.abs(want) > 0.02) moveBody(_move.x * step, 0, _move.z * step); // the climb's own push closes a hair
        wallN.copy(climbN);
        return;
      }
      if (wantY > 0.1 && stepOntoEdge()) return;
      if (latVelMag > 0.3 || latInMag > 0.25) {
        const useX = latInMag > 0.25 ? latInX : latVelX, useZ = latInMag > 0.25 ? latInZ : latVelZ;
        if (feelRoundCorner(Math.abs(climbN.z) > 0.5 ? Math.sign(useX) : 0, Math.abs(climbN.x) > 0.5 ? Math.sign(useZ) : 0, latVelMag, sprint)) return;
      }
      climbing = false;
      climbRoll = 0;
      noClimbTimer = 0.2;
      return;
    }
    if (wantY > 0.1 && wallBox && pos.y >= wallBox.max.y - LIP) { // pull up onto the roof
      if (wallBox.spire) {
        if (pos.y >= wallBox.spire.y - LIP - 0.35) perchOnSpire(wallBox.spire, { dirX: -climbN.x, dirZ: -climbN.z });
        return;
      }
      let over = mantleLip(0, 0.28);
      if (!over) { vel.x = vel.z = 0; over = mantleLip(0, 0.28); } // sideways drift would miss the roof
      return;
    }
    if (wantY < -0.1 && grounded) { climbing = false; climbRoll = 0; noClimbTimer = 0.3; }
  }

  function updateCamera(dt, speed3) {
    mouseIdleT += dt;
    yaw += rimRun.follow(dt);
    // speed-driven effects
    speedSmooth += (speed3 - speedSmooth) * (1 - Math.exp(-dt * 3));
    const sf = Math.min(speedSmooth / 55, 1);
    const wantDiveCam = !grounded && !swing.latched && diving && vel.y < -8
      ? THREE.MathUtils.smoothstep(-vel.y, 8, 42)
      : 0;
    if (wantDiveCam > 0.15) {
      if (diveHoldT <= 0.01) diveRollSign = vel.x * Math.cos(yaw) - vel.z * Math.sin(yaw) >= 0 ? 1 : -1;
      diveHoldT = Math.min(3.5, diveHoldT + dt);
    } else {
      diveHoldT = Math.max(0, diveHoldT - dt * 3.5);
    }
    const wantDiveRoll = wantDiveCam * THREE.MathUtils.smoothstep(diveHoldT, 0.15, 1.35) * 0.135 * diveRollSign;
    diveRoll += (wantDiveRoll - diveRoll) * (1 - Math.exp(-dt * 4.5));

    // Spire Perch "Hero Moment" panoramic camera framing after holding a spire perch > 1.2s
    const onSpirePerch = Boolean(perchSpire && perching && grounded && moveId === MOVE.PERCH && !inspecting);
    if (onSpirePerch) spireHoldT = Math.min(4.0, spireHoldT + dt);
    else spireHoldT = Math.max(0, spireHoldT - dt * 4.0);
    const wantSpireCinema = THREE.MathUtils.smoothstep(spireHoldT, 1.15, 2.5);
    spireCinema += (wantSpireCinema - spireCinema) * (1 - Math.exp(-dt * 2.2));

    const wantSpreadCam = !grounded && !swing.latched && spread > 0.02
      ? spread * THREE.MathUtils.smoothstep(-vel.y, 8, 32)
      : 0;
    diveCam += (wantDiveCam - diveCam) * (1 - Math.exp(-dt * 6));
    spreadCam += (wantSpreadCam - spreadCam) * (1 - Math.exp(-dt * 6));
    fovKick *= Math.exp(-dt * 5);
    shake *= Math.exp(-dt * 6);
    releaseLag *= Math.exp(-dt * 5.5);
    const tens = swing.tension;
    const motion = inspecting ? 0 : cameraMotion;
    const trick = jumpCtrl.active ? Math.sin(Math.PI * jumpCtrl.progress) : 0;
    const fov = inspecting ? photoFov : baseFov + motion * (sf * 15 + fovKick + tens * 2 + diveCam * 5.5 - spreadCam * 2.5 + spireCinema * 6.5);
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov += (fov - camera.fov) * (dt > 0 ? 1 - Math.exp(-dt * 7) : 1);
      camera.updateProjectionMatrix();
    }

    const isArcSwing = swing.active && swing.latched && !swing.zipping;
    // camera lags the hero and looks ahead along velocity (looser vertical damping in arc swings)
    const k = 1 - motion * Math.exp(-dt * (12 - 5 * sf));
    const kY = 1 - motion * Math.exp(-dt * (isArcSwing ? (6.5 - 2.5 * sf) : (12 - 5 * sf)));
    camTarget.x += (pos.x - camTarget.x) * k;
    camTarget.y += (pos.y + CAM_HEIGHT - camTarget.y) * kY;
    camTarget.z += (pos.z - camTarget.z) * k;
    const kl = 1 - Math.exp(-dt * 4);
    const la = 0.14 * motion; // seconds of look-ahead
    const lx = THREE.MathUtils.clamp(vel.x * la, -5, 5);
    const ly = THREE.MathUtils.clamp(vel.y * la * 0.5, -3, 3);
    const lz = THREE.MathUtils.clamp(vel.z * la, -5, 5);
    lead.x += (lx - lead.x) * kl; lead.y += (ly - lead.y) * kl; lead.z += (lz - lead.z) * kl;

    const whipTurn = swing.takeWhipTurn();
    if (mouseIdleT > 0.12 && cameraMotion) lineCamRem += whipTurn; // look into the new street
    let wantSwingPull = 0;
    let wantSwingDrop = 0;
    let wantSwingSide = 0;
    if (isArcSwing) {
      const nadir = Math.max(0, 1 - Math.abs(vel.y) / 18);
      wantSwingPull = 1.95 * tens * sf * (0.45 + 0.55 * nadir);
      wantSwingDrop = -0.58 * tens * sf * nadir;
      wantSwingSide = swing.hand === 1 ? 0.22 : -0.22;
    }
    const kSwingCam = 1 - Math.exp(-dt * 6);
    swingCamPull += (wantSwingPull - swingCamPull) * kSwingCam;
    swingCamDrop += (wantSwingDrop - swingCamDrop) * kSwingCam;
    swingCamSide += (wantSwingSide - swingCamSide) * kSwingCam;

    if (Math.abs(wallRunCamRem) > 1e-4) {
      const stepYaw = wallRunCamRem * (1 - Math.exp(-dt * 10));
      yaw += stepYaw;
      wallRunCamRem -= stepYaw;
    } else {
      wallRunCamRem = 0;
      if (motion && isArcSwing && mouseIdleT > 0.75 && Math.hypot(vel.x, vel.z) > 8) {
        const wantYaw = Math.atan2(-vel.x, -vel.z);
        const deltaYaw = Math.atan2(Math.sin(wantYaw - yaw), Math.cos(wantYaw - yaw));
        if (Math.abs(deltaYaw) < 1.35) {
          const idleRamp = THREE.MathUtils.smoothstep(mouseIdleT, 0.75, 1.4);
          const rate = motion * 1.3 * idleRamp * Math.min(1, sf * 1.4);
          yaw += deltaYaw * (1 - Math.exp(-dt * rate));
        }
      }
    }

    if (Math.abs(lineCamRem) > 1e-3) {
      const stepYaw = lineCamRem * (1 - Math.exp(-dt * 4.5));
      yaw += stepYaw;
      lineCamRem -= stepYaw;
    }

    if (reflection?.frame && !inspecting) {
      const ease = 1 - Math.exp(-dt * 4);
      yaw = lerpAngle(yaw, Math.atan2(reflection.x, reflection.z + 27), ease);
      // In the front rows look higher to keep the cross in frame.
      const elevation = Math.atan2(6, Math.hypot(reflection.x, reflection.z + 27));
      pitch += (Math.min(.065, .32 - elevation) - pitch) * ease;
    }
    let viewYaw = yaw, viewPitch = pitch;
    if (inspecting && climbing) {
      // Keep the orbit outside the facade so its collision ray can't
      // collapse the zoom distance into the character at grazing angles.
      const normalYaw = Math.atan2(wallN.x, wallN.z);
      const delta = THREE.MathUtils.euclideanModulo(yaw - normalYaw + Math.PI, 2 * Math.PI) - Math.PI;
      const angle = THREE.MathUtils.clamp(delta + inspectYaw, -1.48, 1.48);
      inspectYaw = angle - delta;
      viewYaw = normalYaw + angle;
      viewPitch += inspectPitch;
    } else {
      inspectYaw = inspectPitch = 0;
    }
    const cp = Math.cos(viewPitch);
    _dir.set(Math.sin(viewYaw) * cp, Math.sin(viewPitch), Math.cos(viewYaw) * cp);

    // Wall-aware camera framing: ease pivot outward along wallN during wall-runs & climbs
    // (clamped in tight alleys) and lift look-ahead on vertical sprints to frame rooflines ahead.
    if (wallRun || climbing) {
      const wantPush = wallRun ? 0.78 : 0.42;
      const wallClearHit = grid.raycast(camTarget, wallN, wantPush + 0.45);
      const safePush = wallClearHit ? Math.max(0, Math.min(wantPush, wallClearHit.distance - 0.35)) : wantPush;
      _wallCamTarget.copy(wallN).multiplyScalar(safePush);
    } else {
      _wallCamTarget.set(0, 0, 0);
    }
    const kWallCam = 1 - Math.exp(-dt * 6);
    wallCamOff.lerp(_wallCamTarget, kWallCam);
    wallCamDist += ((wallRun ? 0.9 : climbing ? 0.35 : 0) - wallCamDist) * (1 - Math.exp(-dt * 5));
    wallCamLeadY += ((wallRun && wallRunVert ? 1.15 : 0) - wallCamLeadY) * (1 - Math.exp(-dt * 5));

    // shoulder offset, pulled in when a wall is beside the hero
    _camRight.set(Math.cos(viewYaw), 0, -Math.sin(viewYaw));
    let wantShoulder = CAM_SHOULDER + motion * swingCamSide;
    const sideHit = grid.raycast(camTarget, _camRight, Math.max(CAM_SHOULDER, wantShoulder) + 0.4);
    if (sideHit) wantShoulder = Math.max(0, Math.min(wantShoulder, sideHit.distance - 0.3));
    shoulder = wantShoulder < shoulder ? wantShoulder : shoulder + (wantShoulder - shoulder) * (1 - Math.exp(-dt * 4));
    camPivot.copy(camTarget).add(wallCamOff).addScaledVector(_camRight, shoulder);
    // Ease in when stationary. Inspection uses the same orbit and collision tests.
    perchCam += ((moveId === MOVE.PERCH ? 1 : 0) - perchCam) * (1 - Math.exp(-dt * 1.8));
    camPivot.y += motion * swingCamDrop - 0.5 * perchCam + wallCamLeadY * 0.45;

    lineCam += ((swing.line ? 1 : 0) - lineCam) * (1 - Math.exp(-dt * 4));
    camPivot.y -= 0.45 * lineCam; // the middle of the hanging body

    const wantChargeCam = grounded && jumpCtrl.charging ? jumpCtrl.chargeVisual : 0;
    chargeCam += (wantChargeCam - chargeCam) * (1 - Math.exp(-dt * (wantChargeCam > chargeCam ? 10 : 14)));
    idleFrame += ((grounded && speed3 < 0.4 && !combat.active ? 1 : 0) - idleFrame) * (1 - Math.exp(-dt * 2));
    camPivot.y -= 0.28 * idleFrame + 0.19 * perchCam + 0.36 * chargeCam;
    camPivot.y += motion * (0.18 * trick - 0.16 * diveCam);
    if (inspecting) {
      camPivot.copy(pos);
      const zoomLift = Math.max(0, 1.8 - inspectionDistance) * 0.35;
      if (climbing) {
        // Follow the torso toward the head even on a sideways or inverted hold.
        camPivot.y += 0.9 + zoomLift * Math.cos(climbRoll);
        camPivot.x += wallN.z * zoomLift * Math.sin(climbRoll);
        camPivot.z -= wallN.x * zoomLift * Math.sin(climbRoll);
      } else camPivot.y += (moveId === MOVE.PERCH ? 0.44 : 1.05) + zoomLift;
      lead.set(0, 0, 0);
    }
    pewCam += ((reflection && !inspecting ? 1 : 0) - pewCam) * (1 - Math.exp(-dt * 4));
    if (!inspecting) camPivot.y += .38 * pewCam;
    const camMax = inspecting ? inspectionDistance : CAM_DIST + wallCamDist
      + motion * (spireCinema * 2.35 + sf * 4 + swingCamPull + diveCam * 0.65 - 0.9 * idleFrame - 0.55 * perchCam - 0.55 * chargeCam + releaseLag * 1.35 + 0.65 * trick);
    // Keep the lens in this row so the pew behind never fills the foreground.
    let want = camMax + (2.48 - camMax) * (inspecting ? 0 : pewCam);
    // Under the helicopter: look from below its belly, closing in on the hero instead of rising into the cabin
    rideCam += ((heliRide.active ? 1 : 0) - rideCam) * (1 - Math.exp(-dt * 5));
    if (rideCam > 0.01 && !inspecting) {
      camPivot.y -= 0.9 * rideCam;
      const room = (heliRide.spot ?? helicopter).grip.y + 0.35 - camPivot.y;
      if (heliRide.active && _dir.y > 0.05) want = Math.min(want, Math.max(CAM_MIN_DIST, room / _dir.y));
    }
    const hit = grid.raycast(camPivot, _dir, camMax + 0.5);
    if (hit) want = Math.min(want, hit.distance - 0.35);
    // The street plane (y = 0) has no collider box, so shorten camDist along _dir when
    // pitching up near ground level instead of flattening the upward look angle.
    if (_dir.y < -1e-4) want = Math.min(want, (camPivot.y - 0.4) / -_dir.y);
    // Probe both edges of the near plane when orbiting past building corners.
    for (const sign of [-1, 1]) {
      cameraOrigin.copy(camPivot).addScaledVector(_camRight, sign * 0.19);
      const edge = grid.raycast(cameraOrigin, _dir, want + 0.3);
      if (edge) want = Math.min(want, edge.distance - 0.23);
    }
    want = Math.max(inspecting || hit ? 0.32 : CAM_MIN_DIST, want);
    if (want < camDist) camDist = want;
    else camDist += (want - camDist) * (1 - Math.exp(-dt * 3));

    camera.position.copy(camPivot).addScaledVector(_dir, camDist);
    // camera swings out slightly with the lead so the hero stays framed
    camera.position.x += lead.x * 0.6; camera.position.y += lead.y * 0.6; camera.position.z += lead.z * 0.6;
    const sh = motion * (shake + tens * 0.01 * sf + diveCam * 0.011);
    if (sh > 0.0005) {
      camera.position.x += Math.sin(time * 61) * sh;
      camera.position.y += Math.sin(time * 77 + 1.3) * sh;
      camera.position.z += Math.sin(time * 53 + 2.1) * sh;
    }
    camera.position.y = Math.max(camera.position.y, 0.4);
    camera.lookAt(camPivot.x + lead.x * 0.5, camPivot.y + 0.1 + lead.y * 0.5 + wallCamLeadY * 0.55, camPivot.z + lead.z * 0.5);

    // roll into turns
    const heading = Math.atan2(vel.x, vel.z);
    let dh = heading - prevHeading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    prevHeading = heading;
    const turnRate = dt > 0 && Math.hypot(vel.x, vel.z) > 4 ? dh / dt : 0;
    const carveRoll = isArcSwing ? -(swing.steerInput || 0) * 0.045 * Math.min(1, sf * 1.4) : 0;
    const rollT = THREE.MathUtils.clamp(-turnRate * 0.05, -0.1, 0.1) * Math.min(1, sf * 1.5) + carveRoll;
    roll += (rollT - roll) * (1 - Math.exp(-dt * 5));
    camera.rotateZ(inspecting ? photoRoll : motion * (roll + diveRoll + 0.032 * trick));
    // Verify the final offset camera, including the look-ahead displacement.
    cameraRay.subVectors(camera.position, camPivot);
    const len = cameraRay.length();
    const block = grid.raycast(camPivot, cameraRay.normalize(), len);
    if (block) camera.position.copy(camPivot).addScaledVector(cameraRay, Math.max(0.1, block.distance - 0.22));

    // radial blur only fits motion along the view, not a swing seen from the side
    const along = speed3 > 1 ? Math.abs(vel.dot(camera.getWorldDirection(_dir))) / speed3 : 0;
    const blurT = motion * THREE.MathUtils.smoothstep(speedSmooth, 20, 50) * along * along;
    speedBlur += (blurT - speedBlur) * (1 - Math.exp(-dt * 6));

    updateSpeedLines(dt, Math.min(1, Math.max(0, (speedSmooth - 16) / 32) + diveCam * 0.22));
  }

  return {
    object: root,
    torso: rig.torso,
    update,
    abilities,
    respawn,
    swing,
    sling,
    combat,
    jump: jumpCtrl,
    resources,
    attackVfx,
    grid,
    helicopter,
    heliRide,
    getNetworkState,
    setSlotAppearance,
    setCombatHudHandler: (fn) => { combatHudCb = fn; },
    onCombatHitReceived(impulse, charId, isPull = false) {
      if (isInSanctuary(pos)) return;
      recoil = isPull ? 0.4 : 1;
      recoilSide = Math.tanh((impulse.x * Math.cos(facing) - impulse.z * Math.sin(facing)) / 9);
      if (swing.active) swing.cancel(ctx);
      sling.cancel(vel);
      cancelMoves();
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
    setCameraMotion(value) { cameraMotion = THREE.MathUtils.clamp(value, 0, 1); },
    get inspecting() { return inspecting; },
    setInspecting,
    setPhotoLens({ roll, fov }) {
      photoRoll = roll;
      photoFov = fov;
    },
    /** A new hero in a frozen game: one tiny step, straight into their own version of the pose. */
    repose() {
      rig.snap = true;
      this.update(0.001);
      rig.snap = false;
    },
    /** Orbit the frozen hero: only the camera moves. */
    updateInspectCamera(dt, lens) {
      this.setPhotoLens(lens);
      if (inspecting) updateCamera(dt, 0);
    },
    get spireCinema() { return spireCinema; },
    get diveIntensity() { return diveCam; },
    setSensitivity,
    getSensitivity: () => mouseSensitivity,
    setMuted: (m) => audio.setMuted(m),
    isMuted: () => audio.isMuted(),
    setCharacter: (id) => skin.set(id),
    whenCharacterReady: () => skin.whenReady(),
    /** World point the hero should glance at, or null. */
    setLook(p) { look = p ? _look.copy(p) : null; },
    get facing() { return facing; },
    /** Point at a world position (easter egg), or stop with null. A second target takes the left hand. */
    setPoint(target, targetId = null, target2 = null, targetId2 = null) {
      pointWanted = Boolean(target);
      pointTargetId = target && targetId ? String(targetId) : null;
      if (target) pointTarget.copy(target);
      pointTwo = Boolean(target && target2);
      pointTargetId2 = pointTwo && targetId2 ? String(targetId2) : null;
      if (pointTwo) pointTarget2.copy(target2);
    },
    get reflecting() { return Boolean(reflection); },
    get canReflect() { return availablePew() !== null; },
    get pointing() { return pointing; },
    get pointTargetId() { return pointing ? pointTargetId : null; },
    get pointTargetId2() { return pointing ? pointTargetId2 : null; },
    get velocity() { return vel; },
    get grounded() { return grounded; },
    get dodging() { return dodgeActive && tumbleT >= 0 && tumbleT < dodgeDur * 0.85; },
    get yaw() { return yaw; },
    /** 0..1 how strongly the screen edges should streak with speed. */
    get speedBlur() { return speedBlur; },
    get character() { return skin.wanted; },
    /** Id of the suit actually attached right now (null while the box hero shows or a load is pending). */
    get skinId() { return skin.id; },
  };
}
