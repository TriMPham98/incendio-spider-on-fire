import * as THREE from 'three';
import { getJumpProfile, getJumpTrick } from './jumpData.js';
import { airKick, GRAVITY } from './physics.js';
import { isInSanctuary } from '../world/config.js';

// ===========================================================================
// Fluid, character-unique jump controller:
//   - Coyote time (0.14 s) + Jump input buffering (0.15 s)
//   - Rhythm / Parkour Flow Chain (0 -> 1 -> 2) escalating speed & 3D tricks
//   - Variable jump arc & character-tuned apex hang while holding Space
//   - Mid-air Wall-Kick (alleyway bouncing between skyscrapers)
//   - Character Signature Double-Jump (Miles Venom Leap, Gwen Silk Vault,
//     Noir Gargoyle Rise, Incendio Solar Boost)
//   - Character-unique boost straight up a held wall (steer away to kick off it instead) & Swing-Release Acrobatic
// Zero per-frame allocations on the hot path.
// ===========================================================================

const COYOTE_TIME = 0.14;
const BUFFER_TIME = 0.15;
const CHAIN_WINDOW = 0.48;
const CHARGE_GRACE = 0.12;   // s quick tap coil before visible charge begins (no speed penalty)
const MIN_COIL = 0.11;       // s a standing hero bends the knees before any jump; a run-up needs none
const STANDING = 2;          // m/s
const TAP_COIL = 0.6;        // how deep that bend goes, against a full charge of 1
const CHARGE_TIME = 0.58;    // s after grace to reach full super-jump charge (total ~0.70 s)
const CHARGE_TRICK_MIN = 0.28; // charge level at which the hero fires their signature super-leap
const WALL_KICK_DIST = 1.05; // raycast reach from center (RADIUS 0.4 + 0.65m margin)
const WALL_KICK_CD = 0.22;
const MAX_AIR_REDIRECT_CAP = 52;
const SPRING_OUT = 1.4; // m/s off the wall in a boost, just enough to keep the limbs out of it
const HOP_DROP = 1.5; // m below the takeoff at which a jump off the ground has become a fall
const LEAP_OUT = 8.5, LEAP_UP = 7.5; // m/s off a ledge

const _probeOrigin = new THREE.Vector3();
const _probeDir = new THREE.Vector3();
const _wallN = new THREE.Vector3();
const _lastWallN = new THREE.Vector3();
const _burstPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();

// 6 horizontal probe directions (forward, back, left, right, + diagonals)
const PROBE_ANGLES = [0, Math.PI, Math.PI * 0.5, -Math.PI * 0.5, Math.PI * 0.25, -Math.PI * 0.25];

// Forward-elevated ray fan [azimuth rad (+right), elevation rad (+up)] for mid-air environmental web-snaps
const AIR_ENV_RAYS = [
  [-1.25, 0.36], [1.25, 0.36],
  [-0.85, 0.42], [0.85, 0.42],
  [-0.50, 0.48], [0.50, 0.48],
  [0.0, 0.38], [0.0, 0.62],
  [-1.05, 0.68], [1.05, 0.68],
  [-0.45, 0.20], [0.45, 0.20], [0.0, 0.16],
];
const AIR_WEB_MIN = 2.2;
const AIR_WEB_MAX = 36;
const AIR_SLING_MAX = 28;
const AIR_GROUND_MAX = 8.5;

export function createJump({
  grid,
  audio,
  vfx,
  getCharacter,
  onShake,
  onFovKick,
  aimAirJump = null, // (dir, up) => launch velocity that carries a double jump onto a spire ahead, or null
}) {
  let coyoteTimer = 0;
  let bufferTimer = 0;
  let airJumpsLeft = 1;
  let holdTimer = 0;
  let floatTimer = 0;
  let wallKickCd = 0;
  let hasLastWall = false;
  let sameWallUsed = false;

  // Grounded hold-to-charge super-jump state
  let charging = false;
  let chargeTimer = 0;
  let chargeNotifiedStart = false;
  let chargeNotifiedFull = false;
  let hopY = Infinity; // height a jump off the ground left from, until something else takes over
  let groundJumpAir = false; // true during a terrestrial jump arc for crisp apex hang & descent

  // Rhythm chain state (escalates 0 -> 1 -> 2 -> 3 on chained landings)
  let chain = 0;
  let chainTimer = 0;
  let wasGrounded = false;
  let jumpedThisAir = false;
  let hopIdx = 0;
  let chainTrickStep = 0;
  let airTrickIdx = 0;
  let wallTrickIdx = 0;
  let swingTrickIdx = 0;

  // Active 3D trick state (synced locally and over LAN)
  let trickId = null;
  let trickSpec = null;
  let trickElapsed = 0;
  let seq = 0;
  let calloutText = '';
  let calloutTimer = 0;

  // Environmental anchor attached to the active air jump (reused, zero per-frame allocations)
  const _env = {
    kind: null, // 'slingshot' | 'web' | 'ground' | null
    hand: 0,    // 0 = armL (model right), 1 = armR (model left), 2 = both
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    nA: new THREE.Vector3(0, 1, 0),
    nB: new THREE.Vector3(0, 1, 0),
  };
  const _candL = new THREE.Vector3(), _candLN = new THREE.Vector3();
  const _candR = new THREE.Vector3(), _candRN = new THREE.Vector3();
  const _candAny = new THREE.Vector3(), _candAnyN = new THREE.Vector3();

  const _jumpState = { id: null, u: 0, seq: 0, env: null };

  const currentCharId = () => getCharacter?.() || 'incendio';

  function clearEnv() {
    _env.kind = null;
    _env.hand = 0;
  }

  function startTrick(id, showCallout = false, keepEnv = false) {
    const spec = getJumpTrick(id);
    if (!spec) return;
    if (!keepEnv) clearEnv();
    trickId = id;
    trickSpec = spec;
    trickElapsed = 0;
    seq++;
    if (showCallout && spec.label) {
      calloutText = spec.label;
      calloutTimer = 0.8;
    }
  }

  const hopping = y => y > hopY - HOP_DROP;
  const trickPlaying = () => Boolean(trickSpec) && trickElapsed < trickSpec.duration;

  function clearTrick() {
    trickId = null;
    trickSpec = null;
    trickElapsed = 0;
    clearEnv();
  }

  function clearCharge() {
    charging = false;
    chargeTimer = 0;
    chargeNotifiedStart = false;
    chargeNotifiedFull = false;
  }

  // Raw 0..1 charge past the tap grace window, and eased power curve 0..1.
  function chargeRaw() {
    if (!charging || chargeTimer <= CHARGE_GRACE) return 0;
    return Math.min(1, (chargeTimer - CHARGE_GRACE) / CHARGE_TIME);
  }
  function chargePower() {
    const r = chargeRaw();
    return r <= 0 ? 0 : 1 - Math.pow(1 - r, 1.55);
  }
  // Visual crouch coil 0..1 (begins gently during the 120ms tap grace so even taps show athletic coil).
  function chargeVisual() {
    if (!charging) return 0;
    if (chargeTimer <= CHARGE_GRACE) return Math.min(1, chargeTimer / MIN_COIL) * TAP_COIL;
    const r = Math.min(1, (chargeTimer - CHARGE_GRACE) / CHARGE_TIME);
    return TAP_COIL + (1 - TAP_COIL) * (1 - Math.pow(1 - r, 1.35));
  }

  function reset() {
    coyoteTimer = 0;
    bufferTimer = 0;
    airJumpsLeft = 1;
    holdTimer = 0;
    floatTimer = 0;
    wallKickCd = 0;
    hasLastWall = false;
    sameWallUsed = false;
    groundJumpAir = false;
    hopY = Infinity;
    clearCharge();
    chain = 0;
    chainTimer = 0;
    wasGrounded = false;
    jumpedThisAir = false;
    hopIdx = 0;
    chainTrickStep = 0;
    airTrickIdx = 0;
    wallTrickIdx = 0;
    swingTrickIdx = 0;
    calloutText = '';
    calloutTimer = 0;
    clearTrick();
  }

  function onSwingOrClimbReset(preserveFlow = null) {
    airJumpsLeft = 1;
    hasLastWall = false;
    sameWallUsed = false;
    holdTimer = 0;
    floatTimer = 0;
    coyoteTimer = 0;
    bufferTimer = 0;
    groundJumpAir = false;
    hopY = Infinity;
    clearCharge();
    if (preserveFlow !== null) jumpedThisAir = preserveFlow;
    clearTrick();
  }

  function nearGround(pos, maxDist) {
    if (pos.y <= maxDist) return true;
    _probeOrigin.set(pos.x, pos.y + 0.1, pos.z);
    _probeDir.set(0, -1, 0);
    const hit = grid.raycast(_probeOrigin, _probeDir, maxDist + 0.1);
    return Boolean(hit && hit.normal.y > 0.5);
  }

  function triggerSwingFlip() {
    const profile = getJumpProfile(currentCharId());
    const pool = profile.swingTricks;
    const id = pool[swingTrickIdx % pool.length];
    swingTrickIdx++;
    startTrick(id, false);
  }

  // Probe around player torso for a kickable building face
  function findKickWall(pos, yaw) {
    _probeOrigin.set(pos.x, pos.y + 1.0, pos.z);
    let bestHit = null;
    let bestDist = WALL_KICK_DIST;
    for (let i = 0; i < PROBE_ANGLES.length; i++) {
      const a = yaw + PROBE_ANGLES[i];
      _probeDir.set(-Math.sin(a), 0, -Math.cos(a));
      const hit = grid.raycast(_probeOrigin, _probeDir, bestDist);
      if (hit && Math.abs(hit.normal.y) < 0.35 && hit.distance < bestDist) {
        bestDist = hit.distance;
        bestHit = hit;
      }
    }
    return bestHit;
  }

  // The first jump of a run is a plain stride leap: fit its arc to what lies ahead.
  function fitTakeoff(pos, vel, moveDir) {
    const speed = Math.hypot(vel.x, vel.z);
    _fwd.set(vel.x / speed, 0, vel.z / speed);
    if (_fwd.dot(moveDir) < 0.94) return;

    _probeOrigin.copy(pos).y += 0.56;
    const obstacle = grid.raycast(_probeOrigin, _fwd, 6);
    if (obstacle) {
      const rise = obstacle.box.max.y - pos.y;
      // Keep a lower, quicker arc when there's room to clear the leading edge.
      if (rise <= 1.8 && obstacle.distance > 1.4 + rise * speed / 9 && speed <= 16) vel.y = 10.8;
      return;
    }

    if (pos.y <= 6) return;
    _probeDir.set(0, -1, 0);
    _probeOrigin.copy(pos).addScaledVector(_fwd, 3).y += 0.3;
    if (!grid.raycast(_probeOrigin, _probeDir, 2.5)) assistRoofGap(pos, vel, speed);
  }

  function assistRoofGap(pos, vel, speed) {
    // Look across open space for a roof near the descending part of the arc.
    _probeOrigin.copy(pos).addScaledVector(_fwd, 3).y -= 6;
    const face = grid.raycast(_probeOrigin, _fwd, 30);
    if (!face) return;
    const distance = 3 + face.distance;
    const rise = face.box.max.y - pos.y;
    if (rise > 2 || distance < 5) return;
    const flight = (vel.y + Math.sqrt(vel.y ** 2 - 2 * GRAVITY * rise)) / GRAVITY;
    const shortfall = distance - speed * flight;
    if (shortfall > 0.85) return;

    // Require space underfoot just inside the lip, so glancing corners don't pull us in.
    const roof = face.box;
    _probeOrigin.copy(pos).addScaledVector(_fwd, distance + 0.6).y = roof.max.y + 2;
    if (grid.raycast(_probeOrigin, _probeDir, 2.1)?.box !== roof) return;
    const boost = Math.min(0.8, Math.max(0, shortfall + 0.35) / flight);
    vel.addScaledVector(_fwd, boost);
  }

  function doGroundJump(pos, vel, moveDir, hasInput, sprint, rightAhead, { charge = 0, fromRoll = false } = {}) {
    const charId = currentCharId();
    const profile = getJumpProfile(charId);
    const isCharged = charge >= CHARGE_TRICK_MIN;

    // Build flow chain if jumping right after landing from a previous jump (or springing out of a roll)
    if (isCharged) {
      chain = 0;
      chainTrickStep = 0;
    } else if (chainTimer > 0 || fromRoll) {
      chain = Math.min(3, chain + 1);
      chainTrickStep++;
    } else {
      chain = 0;
      chainTrickStep = 0;
    }
    chainTimer = 0;
    coyoteTimer = 0;
    bufferTimer = 0;
    clearCharge();
    jumpedThisAir = true;
    groundJumpAir = true;
    hopY = pos.y;

    const hSpeed = Math.hypot(vel.x, vel.z);
    // Cap physical velocity boost at 2.2 steps so chain 3+ stays crisp & controllable while rotating fresh tricks
    const physChain = Math.min(2.2, chain);
    const baseVy = profile.groundVy + (profile.chargeVy - profile.groundVy) * charge;
    const vy = baseVy + physChain * profile.chainVyStep
      + (sprint && hSpeed > 7 ? 0.6 : 0)
      + (fromRoll ? 1.1 : 0);
    vel.y = vy;

    // Forward leap surge when moving (standing charge jumps go cleanly vertical!)
    if (hasInput) {
      const baseBoost = (sprint ? profile.sprintFwdBoost : 1.55) + physChain * profile.chainFwdStep;
      const chargeBoost = (profile.chargeFwdBoost ?? 7.5) * charge;
      const boost = baseBoost + chargeBoost;
      const baseSpd = sprint ? 12 : 6.4;
      const targetH = Math.min(21.5, Math.max(hSpeed, baseSpd + boost));
      const curDot = vel.x * moveDir.x + vel.z * moveDir.z;
      if (curDot < targetH) {
        const add = Math.min(boost + 3.2, targetH - curDot);
        vel.x += moveDir.x * add;
        vel.z += moveDir.z * add;
      }
    }

    holdTimer = isCharged ? profile.holdDuration * 0.65 : profile.holdDuration;
    floatTimer = isCharged ? profile.airFloatDuration * 0.55 : 0;

    if (chain === 0 && sprint && hasInput && hSpeed >= 5 && !isCharged) fitTakeoff(pos, vel, moveDir);
    // Nobody somersaults from cold. A landing or a roll feeds the next jump, so the tricks build:
    // stride leap, vault, flip, and the twisting one last.
    // The last takes a run to get round.
    const pool = hSpeed < 6 ? profile.chainTricks.slice(0, -1) : profile.chainTricks;
    let chosenId;
    if (isCharged && profile.chargeTrick) {
      chosenId = profile.chargeTrick;
    } else if (chain >= 1) {
      chosenId = pool[(chainTrickStep - 1) % pool.length];
    } else {
      const lead = hSpeed > 2 && rightAhead != null ? Number(rightAhead) : hopIdx;
      chosenId = profile.groundHops[lead];
      hopIdx = 1 - lead;
    }
    startTrick(chosenId, isCharged ? charge >= 0.72 : chain >= 2);

    _burstPos.set(pos.x, pos.y + 0.08, pos.z);
    if (isCharged) {
      vfx.dustBurst?.(_burstPos, null, 0.75 + 0.75 * charge, 'land');
      audio.jump?.(charId, 'charge', { charge });
      onFovKick?.(profile.fovKickGround + 4.8 * charge);
      onShake?.(0.03 + 0.065 * charge);
    } else if (chain >= 1) {
      vfx.dustBurst?.(_burstPos, null, 0.55 + 0.12 * chain, 'land');
      audio.jump?.(charId, 'chain', { chainLevel: chain });
      onFovKick?.(profile.fovKickGround + chain * 1.15);
      onShake?.(0.025 + 0.01 * chain);
    } else {
      vfx.dustBurst?.(_burstPos, null, 0.42 + (sprint ? 0.16 : 0), 'skid');
      audio.jump?.(charId, 'ground');
      onFovKick?.(profile.fovKickGround);
    }
    return true;
  }

  /** Timed Point-Launch off a web-zip roof arrival / vault: carries zip momentum back into the sky. */
  function doPointLaunch(pos, vel, dirX, dirZ, zipSpeed = 28) {
    const charId = currentCharId();
    const profile = getJumpProfile(charId);
    const fwdSpd = THREE.MathUtils.clamp(Math.max(zipSpeed * 0.92, 26), 24, 42);
    const upSpd = 13.8 + profile.airVy * 0.28;
    vel.set(dirX * fwdSpd, upSpd, dirZ * fwdSpd);

    airJumpsLeft = 1;
    hasLastWall = false;
    sameWallUsed = false;
    coyoteTimer = 0;
    bufferTimer = 0;
    chain = 0;
    chainTimer = 0;
    holdTimer = profile.holdDuration * 0.8;
    floatTimer = profile.airFloatDuration * 0.65;
    jumpedThisAir = true;

    const pool = profile.swingTricks;
    const id = pool[swingTrickIdx++ % pool.length];
    startTrick(id, false);
    calloutText = 'Point Launch!';
    calloutTimer = 0.95;

    audio.vault?.(charId);
    audio.jump?.(charId, 'air');
    onFovKick?.(9.5);
    onShake?.(0.11);
    return true;
  }

  /** Dive off a ledge toward (dx, dz). Only for drops long enough to finish the dive. */
  function doLedgeLeap(vel, dx, dz) {
    const charId = currentCharId();
    const profile = getJumpProfile(charId);
    vel.set(dx * LEAP_OUT, LEAP_UP, dz * LEAP_OUT);
    coyoteTimer = 0;
    bufferTimer = 0;
    chain = 0;
    chainTimer = 0;
    holdTimer = 0;
    floatTimer = 0;
    jumpedThisAir = true;
    startTrick(profile.leapTrick, true);
    audio.jump?.(charId, 'chain');
    onFovKick?.(profile.fovKickAir);
  }

  function doWallKick(vel, wallNormal, moveDir, hasInput, fromClimb = false, keep = 0.35) {
    const charId = currentCharId();
    const profile = getJumpProfile(charId);

    const push = profile.wallKickPush;
    // Combine wall normal kick-off with player steering parallel/away from the wall
    let vx = wallNormal.x * push;
    let vz = wallNormal.z * push;
    const running = keep > 0.5; // off a wall-run: momentum already points along the wall
    if (hasInput && !running) {
      const away = Math.max(0, moveDir.dot(wallNormal));
      const tx = moveDir.x - wallNormal.x * moveDir.dot(wallNormal);
      const tz = moveDir.z - wallNormal.z * moveDir.dot(wallNormal);
      vx += tx * 6.5 + wallNormal.x * away * 2.5;
      vz += tz * 6.5 + wallNormal.z * away * 2.5;
    }
    // Preserve some forward momentum along the wall if already flying fast
    const prevTangX = vel.x - wallNormal.x * (vel.x * wallNormal.x + vel.z * wallNormal.z);
    const prevTangZ = vel.z - wallNormal.z * (vel.x * wallNormal.x + vel.z * wallNormal.z);
    vx += prevTangX * keep;
    vz += prevTangZ * keep;

    vel.x = vx;
    vel.z = vz;
    vel.y = Math.max(vel.y * 0.25, profile.wallKickVy);

    hopY = Infinity;
    wallKickCd = WALL_KICK_CD;
    holdTimer = profile.holdDuration * 0.85;
    floatTimer = 0;
    bufferTimer = 0;
    coyoteTimer = 0;
    jumpedThisAir = true;

    if (!fromClimb) {
      _lastWallN.copy(wallNormal);
      hasLastWall = true;
      sameWallUsed = true;
    } else {
      hasLastWall = false;
      sameWallUsed = false;
    }

    const wPool = profile.wallTricks;
    const wallTrickId = wPool[wallTrickIdx % wPool.length];
    wallTrickIdx++;
    startTrick(wallTrickId, !fromClimb);
    audio.jump?.(charId, 'wall', { fromClimb });
    onFovKick?.(profile.fovKickGround + 2.0);
    onShake?.(0.05);
    return true;
  }

  /** Boost straight up from a held wall. `keep`: share of the speed along the wall carried over. */
  function doWallSpring(pos, vel, wallNormal, moveDir, hasInput, keep = 0.35) {
    const charId = currentCharId();
    const profile = getJumpProfile(charId);
    const vn = vel.x * wallNormal.x + vel.z * wallNormal.z;
    const mn = hasInput ? moveDir.dot(wallNormal) : 0;
    const steer = hasInput && keep <= 0.5 ? 4 : 0;
    vel.x = (vel.x - wallNormal.x * vn) * keep + (moveDir.x - wallNormal.x * mn) * steer + wallNormal.x * SPRING_OUT;
    vel.z = (vel.z - wallNormal.z * vn) * keep + (moveDir.z - wallNormal.z * mn) * steer + wallNormal.z * SPRING_OUT;
    vel.y = Math.max(profile.wallSpringVy, Math.min(22, vel.y + 3));

    wallKickCd = WALL_KICK_CD;
    holdTimer = profile.holdDuration;
    floatTimer = 0;
    bufferTimer = 0;
    coyoteTimer = 0;
    jumpedThisAir = true;
    hasLastWall = false;
    sameWallUsed = false;

    startTrick(profile.springTrick);
    audio.jump?.(charId, 'wall');
    onFovKick?.(profile.fovKickAir);
    onShake?.(profile.shakeAir);
  }

  // Scan the surrounding city geometry for real anchors to incorporate into the second jump:
  //   1. 'slingshot': flanking buildings on both left and right (twin-web canyon slingshot!)
  //   2. 'web':       a single building facade / cornice / parapet ahead-above (single-arm web snap!)
  //   3. 'ground':    a street or rooftop within 8.5 m directly below (surface push-off wave!)
  //   4. null:        high open sky / empty world
  // No webs inside the cathedral, nor onto it from the doorway.
  function findAirEnv(pos, fwdX, fwdZ) {
    clearEnv();
    const rx = -fwdZ, rz = fwdX; // world right of horizontal travel direction
    _probeOrigin.set(pos.x, pos.y + 1.35, pos.z);

    let scoreL = -Infinity, scoreR = -Infinity, scoreAny = -Infinity;
    let sideAny = 0;

    const rays = isInSanctuary(pos) ? 0 : AIR_ENV_RAYS.length;
    for (let i = 0; i < rays; i++) {
      const az = AIR_ENV_RAYS[i][0], el = AIR_ENV_RAYS[i][1];
      const ce = Math.cos(el), se = Math.sin(el);
      const ca = Math.cos(az), sa = Math.sin(az);
      _probeDir.set((fwdX * ca + rx * sa) * ce, se, (fwdZ * ca + rz * sa) * ce);
      const hit = grid.raycast(_probeOrigin, _probeDir, AIR_WEB_MAX);
      if (!hit || hit.distance < AIR_WEB_MIN || isInSanctuary(hit.point)) continue;
      const dy = hit.point.y - _probeOrigin.y;
      if (dy < -0.25) continue;

      const dx = hit.point.x - pos.x, dz = hit.point.z - pos.z;
      const invD = 1 / Math.max(1, hit.distance);
      const fwdDot = (dx * fwdX + dz * fwdZ) * invD;
      const sideDot = (dx * rx + dz * rz) * invD; // + = character right, - = character left
      const score = 2.0 * Math.max(-0.2, fwdDot)
        + 0.22 * Math.min(Math.max(0, dy), 12)
        - 0.14 * Math.abs(hit.distance - 13)
        + (Math.abs(hit.normal.y) < 0.5 ? 0.5 : 0);

      if (score > scoreAny) {
        scoreAny = score;
        sideAny = sideDot;
        _candAny.copy(hit.point);
        _candAnyN.copy(hit.normal);
      }
      if (hit.distance <= AIR_SLING_MAX) {
        if (sideDot > 0.22 && score > scoreR) {
          scoreR = score;
          _candR.copy(hit.point);
          _candRN.copy(hit.normal);
        } else if (sideDot < -0.22 && score > scoreL) {
          scoreL = score;
          _candL.copy(hit.point);
          _candLN.copy(hit.normal);
        }
      }
    }

    if (scoreR > -Infinity && scoreL > -Infinity && _candR.distanceToSquared(_candL) > 16) {
      _env.kind = 'slingshot';
      _env.hand = 2; // armL (model right) -> a (right building), armR (model left) -> b (left building)
      _env.a.copy(_candR);
      _env.nA.copy(_candRN);
      _env.b.copy(_candL);
      _env.nB.copy(_candLN);
      return _env;
    }
    if (scoreAny > -Infinity) {
      _env.kind = 'web';
      _env.hand = sideAny >= 0 ? 0 : 1; // 0 = armL (right hand), 1 = armR (left hand)
      _env.a.copy(_candAny);
      _env.nA.copy(_candAnyN);
      return _env;
    }

    // No building above/around: check for a solid roof or street directly beneath to push off
    let floorY = pos.y <= AIR_GROUND_MAX ? 0 : -Infinity;
    _probeOrigin.set(pos.x, pos.y + 0.15, pos.z);
    _probeDir.set(0, -1, 0);
    const downHit = grid.raycast(_probeOrigin, _probeDir, AIR_GROUND_MAX + 0.15);
    if (downHit && downHit.normal.y > 0.5 && downHit.point.y > floorY) {
      floorY = downHit.point.y;
    }
    if (floorY > -Infinity && pos.y - floorY <= AIR_GROUND_MAX) {
      _env.kind = 'ground';
      _env.hand = -1;
      _env.a.set(pos.x, floorY, pos.z);
      _env.nA.set(0, 1, 0);
      return _env;
    }
    return null;
  }

  function doAirJump(pos, vel, moveDir, hasInput, yaw, facing) {
    const charId = currentCharId();
    const profile = getJumpProfile(charId);

    airJumpsLeft = Math.max(0, airJumpsLeft - 1);
    bufferTimer = 0;
    coyoteTimer = 0;
    groundJumpAir = false;
    clearCharge();
    jumpedThisAir = true;

    // Direction: WASD input > existing horizontal heading > camera forward
    const curH = Math.hypot(vel.x, vel.z);
    if (hasInput) {
      _fwd.copy(moveDir);
    } else if (curH > 1.5) {
      _fwd.set(vel.x / curH, 0, vel.z / curH);
    } else {
      _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    }

    // Incorporate the surrounding city: twin-web canyon slingshot, single-web facade snap, or ground push-off
    const env = findAirEnv(pos, _fwd.x, _fwd.z);
    const envFwdBonus = env?.kind === 'slingshot' ? 2.2 : env?.kind === 'web' ? 1.1 : 0;
    const envUpBonus = env?.kind === 'slingshot' ? 1.0 : env?.kind === 'web' ? 0.85 : 0;

    const aimed = aimAirJump?.(_fwd, Math.max(vel.y * 0.3 + (profile.airVy + envUpBonus) * 0.85, profile.airVy + envUpBonus));

    // Preserve fast swing momentum while granting a punchy character directional surge!
    const targetH = Math.min(MAX_AIR_REDIRECT_CAP, Math.max(curH * 0.96 + 2.4 + envFwdBonus, profile.airFwd + envFwdBonus));
    if (hasInput && curH > 2) {
      // Kick existing momentum toward the input direction, as far as one push can
      const blend = 0.72;
      let nx = (vel.x / curH) * (1 - blend) + _fwd.x * blend;
      let nz = (vel.z / curH) * (1 - blend) + _fwd.z * blend;
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl; nz /= nl;
      airKick(vel, nx * targetH, nz * targetH);
    } else {
      vel.x = _fwd.x * targetH;
      vel.z = _fwd.z * targetH;
    }

    const baseAirVy = profile.airVy + envUpBonus;
    vel.y = Math.max(vel.y * 0.3 + baseAirVy * 0.85, baseAirVy);
    if (aimed) vel.copy(aimed);

    holdTimer = profile.holdDuration;
    floatTimer = profile.airFloatDuration;

    const aPool = profile.airTricks;
    // A reverse input can still leave us travelling forward after a fast swing.
    // Require both the requested direction and the resulting push to go behind the body.
    const fx = Math.sin(facing), fz = Math.cos(facing);
    const reversing = hasInput && moveDir.x * fx + moveDir.z * fz < -0.5
      && vel.x * fx + vel.z * fz < -0.5 * Math.hypot(vel.x, vel.z);
    const airTrickId = reversing && profile.reverseTrick
      ? profile.reverseTrick
      : aPool[airTrickIdx++ % aPool.length];
    startTrick(airTrickId, true, Boolean(env));
    if (env?.kind === 'slingshot') {
      calloutText = `${profile.airLabel} · Slingshot`;
      calloutTimer = 0.85;
    }
    if (env?.kind === 'ground') vfx.dustBurst?.(env.a, env.nA, 0.95, 'land');
    audio.jump?.(charId, 'air', { envKind: env?.kind ?? 'none', envAnchor: env?.a ?? null });
    onFovKick?.(profile.fovKickAir + (env?.kind === 'slingshot' ? 1.8 : env?.kind === 'web' ? 0.9 : 0));
    onShake?.(profile.shakeAir + (env?.kind === 'slingshot' ? 0.025 : 0));
    return true;
  }

  /**
   * Per-frame jump logic called from player.js when not swinging/climbing/attacking.
   * Returns { jumped, wallKicked, charged, charging, charge, chargeVisual, gravityScale, airControl }.
   */
  function updateFree(dt, {
    tuck = 0, pos, vel, grounded, jumpPressed, spaceHeld, moveDir, hasInput, sprint,
    yaw, facing = yaw + Math.PI, rightAhead, fromPerch = false, fromRoll = false,
  }) {
    wallKickCd = Math.max(0, wallKickCd - dt);
    calloutTimer = Math.max(0, calloutTimer - dt);

    if (jumpPressed) bufferTimer = BUFFER_TIME;
    else bufferTimer = Math.max(0, bufferTimer - dt);

    if (grounded) {
      if (!wasGrounded && jumpedThisAir) {
        chainTimer = CHAIN_WINDOW;
        jumpedThisAir = false;
      }
      coyoteTimer = COYOTE_TIME;
      airJumpsLeft = 1;
      holdTimer = 0;
      floatTimer = 0;
      groundJumpAir = false;
      hopY = Infinity;
      hasLastWall = false;
      sameWallUsed = false;
      if (trickSpec) clearTrick();
    } else {
      coyoteTimer = Math.max(0, coyoteTimer - dt);
    }
    wasGrounded = grounded;

    if (chainTimer > 0) {
      chainTimer = Math.max(0, chainTimer - dt);
      if (chainTimer <= 0) chain = 0;
    }

    let jumped = false;
    let wallKicked = false;
    let chargedLaunch = false;

    // Active grounded hold-to-charge state: release Space (or step off a roof lip!) to launch
    if (charging) {
      if (!grounded) {
        // Ran off a ledge while coiled: auto-launch immediately using current charge!
        const pwr = chargePower();
        chargedLaunch = pwr >= CHARGE_TRICK_MIN;
        jumped = doGroundJump(pos, vel, moveDir, hasInput, sprint, rightAhead, { charge: pwr });
      } else if (!spaceHeld && (chargeTimer >= MIN_COIL || Math.hypot(vel.x, vel.z) > STANDING)) {
        const pwr = chargePower();
        chargedLaunch = pwr >= CHARGE_TRICK_MIN;
        jumped = doGroundJump(pos, vel, moveDir, hasInput, sprint, rightAhead, { charge: pwr });
      } else {
        chargeTimer += dt;
        const raw = chargeRaw();
        if (raw > 0.04 && !chargeNotifiedStart) {
          chargeNotifiedStart = true;
          audio.jumpCharge?.(currentCharId(), 'start');
        }
        if (raw >= 0.999 && !chargeNotifiedFull) {
          chargeNotifiedFull = true;
          audio.jumpCharge?.(currentCharId(), 'full');
          _burstPos.set(pos.x, pos.y + 0.1, pos.z);
          vfx.dustBurst?.(_burstPos, null, 0.38, 'skid');
        }
      }
    } else if (bufferTimer > 0) {
      if (grounded || coyoteTimer > 0) {
        // Instant launch on: flow-chain bounce, coyote-time edge save, perch takeoff, roll-jump,
        // pre-landing buffered jump (!jumpPressed while landing), or tap without hold (!spaceHeld).
        // Fresh Space press held on flat ground enters quick takeoff coil -> hold-to-charge super-jump.
        // From a standstill even a tap has to bend the knees first.
        const standing = Math.hypot(vel.x, vel.z) <= STANDING;
        const canCharge = grounded && jumpPressed && (Boolean(spaceHeld) || standing) && chainTimer <= 0 && !fromPerch && !fromRoll;
        if (canCharge) {
          charging = true;
          chargeTimer = 0;
          chargeNotifiedStart = false;
          chargeNotifiedFull = false;
          bufferTimer = 0;
        } else {
          jumped = doGroundJump(pos, vel, moveDir, hasInput, sprint, rightAhead, { fromRoll });
        }
      } else if (jumpPressed) {
        // Falling inches above a floor: keep Space buffered for the landing/chain jump
        // instead of burning the double-jump right before touchdown.
        const deferToLanding = vel.y < -1.5 && nearGround(pos, Math.min(1.6, Math.max(0.75, -vel.y * 0.10)));
        if (!deferToLanding) {
          // Check mid-air wall-kick first when close to a building wall
          if (wallKickCd <= 0) {
            const hit = findKickWall(pos, yaw);
            if (hit) {
              _wallN.copy(hit.normal);
              const sameWall = hasLastWall && sameWallUsed && _wallN.dot(_lastWallN) > 0.82;
              if (!sameWall) {
                groundJumpAir = false;
                wallKicked = doWallKick(vel, _wallN, moveDir, hasInput, false);
                jumped = wallKicked;
              }
            }
          }
          // Otherwise fire the character's signature double-jump!
          if (!wallKicked && airJumpsLeft > 0) {
            jumped = doAirJump(pos, vel, moveDir, hasInput, yaw, facing);
          }
        }
      }
    }

    // Advance active trick clock
    if (trickSpec) {
      // Only tuck-accelerate flips/spins, never ground/charge jump arcs
      const spinBoost = trickSpec.kind === 'ground' || trickSpec.kind === 'charge' ? 0 : 0.24 * tuck;
      trickElapsed += dt * (1 + spinBoost);
      if (trickElapsed >= trickSpec.duration) {
        // Coming back down to the ground he left, he keeps his feet under him until they touch.
        if (hopping(pos.y)) trickElapsed = trickSpec.duration;
        else clearTrick();
      }
    }

    // Compute dynamic gravity scale: crisp apex hang + snappy terrestrial descent,
    // fading back to 1.0 on tall skyscraper falls so high-altitude freefall stays untouched.
    const profile = getJumpProfile(currentCharId());
    let gravityScale = 1.0;
    if (!grounded) {
      if (vel.y < -18) groundJumpAir = false;
      if (floatTimer > 0) {
        floatTimer = Math.max(0, floatTimer - dt);
        // Strongest float near the apex so Gwen feels like she's gliding on air
        if (vel.y > -6) gravityScale = Math.min(gravityScale, profile.airFloatGravity);
      }
      if (holdTimer > 0 && spaceHeld && vel.y > 0) {
        holdTimer = Math.max(0, holdTimer - dt);
        gravityScale = Math.min(gravityScale, profile.holdGravity);
      } else if (!spaceHeld) {
        holdTimer = 0;
      }
      if (groundJumpAir) {
        const absVy = Math.abs(vel.y);
        if (absVy < 3.2) {
          // Iconic brief Spider-Man hang-time right across the apex
          const apexW = 1 - absVy / 3.2;
          const apexG = 1 + ((profile.apexGravity ?? 0.70) - 1) * apexW;
          gravityScale = Math.min(gravityScale, apexG);
        } else if (vel.y < -3.2 && !spaceHeld) {
          // Snappy pull back down from terrestrial hops, fading back to 1.0 before skyscraper terminal speeds
          const fade = Math.max(0, Math.min(1, (18 + vel.y) / 6));
          const ramp = Math.min(1, (-vel.y - 3.2) / 5.0);
          gravityScale = Math.max(gravityScale, 1 + ((profile.fallGravity ?? 1.18) - 1) * ramp * fade);
        }
      }
    }

    const airCtrl = groundJumpAir ? (profile.airControl * 1.3) : profile.airControl;
    return {
      jumped,
      wallKicked,
      charged: chargedLaunch,
      charging,
      charge: chargeRaw(),
      chargeVisual: chargeVisual(),
      gravityScale,
      airControl: airCtrl,
    };
  }

  /**
   * Tick timers cleanly even while swinging/climbing/attacking.
   */
  function tickPassive(dt, { grounded, swinging, climbing, wallRunning = false, mantling = false, combatActive }) {
    calloutTimer = Math.max(0, calloutTimer - dt);
    wallKickCd = Math.max(0, wallKickCd - dt);
    if (swinging || climbing || wallRunning || mantling) {
      const flow = (swinging || wallRunning) ? true : mantling ? null : false;
      onSwingOrClimbReset(flow);
      wasGrounded = false;
      return;
    }
    if (combatActive) {
      clearCharge();
      if (trickSpec) clearTrick();
      if (grounded) {
        airJumpsLeft = 1;
        coyoteTimer = COYOTE_TIME;
      }
      wasGrounded = grounded;
      return;
    }
    if (trickSpec) {
      trickElapsed += dt;
      if (grounded || trickElapsed >= trickSpec.duration) clearTrick();
    }
  }

  function getJumpState() {
    if (!trickSpec) return null;
    _jumpState.id = trickId;
    _jumpState.u = Math.min(1, trickElapsed / trickSpec.duration);
    _jumpState.seq = seq;
    _jumpState.env = _env.kind ? _env : null;
    return _jumpState;
  }

  function getHudInfo() {
    const profile = getJumpProfile(currentCharId());
    return {
      airLabel: profile.airLabel,
      airReady: airJumpsLeft > 0,
      chain,
      charging: charging && chargeTimer > CHARGE_GRACE,
      charge: chargeRaw(),
      activeTrick: trickSpec?.label ?? null,
      callout: calloutTimer > 0 ? calloutText : '',
    };
  }

  return {
    startContact(label, level = 1) {
      onSwingOrClimbReset(true);
      wasGrounded = false;
      calloutText = label;
      calloutTimer = 0.8;
      audio.jump?.(currentCharId(), 'chain', { chainLevel: Math.min(3, level) });
      onFovKick?.(Math.min(6, 2.4 + 0.6 * level));
    },
    launchContact(big = true, y = Infinity) {
      const pool = getJumpProfile(currentCharId()).chainTricks;
      startTrick(big ? pool.at(-1) : pool[0], true);
      groundJumpAir = true;
      hopY = y;
      onFovKick?.(5);
    },
    manualTrick(index) {
      if (trickPlaying()) return false;
      const profile = getJumpProfile(currentCharId());
      const pool = profile.manualTricks ?? profile.chainTricks;
      // No direction held: work through the pool, starting with the forward trick.
      const pick = (index < 0 ? 2 + airTrickIdx++ : index) % pool.length;
      startTrick(pool[pick], true);
      return true;
    },
    cancelCharge: clearCharge,
    releaseCharge(pos, vel, moveDir, hasInput, sprint, rightAhead) {
      if (!charging) return false;
      return doGroundJump(pos, vel, moveDir, hasInput, sprint, rightAhead, { charge: chargePower() });
    },
    updateFree,
    tickPassive,
    doWallKick,
    doWallSpring,
    doLedgeLeap,
    doPointLaunch,
    triggerSwingFlip,
    reset,
    getJumpState,
    getHudInfo,
    hopping,
    get active() { return trickPlaying(); },
    get charging() { return charging; },
    get charge() { return chargeRaw(); },
    get chargeVisual() { return chargeVisual(); },
    get reversing() { return trickSpec?.kind === 'air' && trickId === getJumpProfile(currentCharId()).reverseTrick; },
    get activeId() { return trickId; },
    get progress() { return trickSpec ? Math.min(1, trickElapsed / trickSpec.duration) : 0; },
    get seq() { return seq; },
    get airJumpsLeft() { return airJumpsLeft; },
    get chain() { return chain; },
  };
}
