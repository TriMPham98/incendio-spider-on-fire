import * as THREE from 'three';
import { getJumpProfile, getJumpTrick } from './jumpData.js';
import { airKick } from './physics.js';

// ===========================================================================
// Fluid, character-unique jump controller:
//   - Coyote time (0.14 s) + Jump input buffering (0.15 s)
//   - Rhythm / Parkour Flow Chain (0 -> 1 -> 2) escalating speed & 3D tricks
//   - Variable jump arc & character-tuned apex hang while holding Space
//   - Mid-air Wall-Kick (alleyway bouncing between skyscrapers)
//   - Character Signature Double-Jump (Miles Venom Leap, Gwen Swan Pirouette,
//     Noir Shadow Vault, Incendio Solar Boost)
//   - Character-unique boost straight up a held wall (steer away to kick off it instead) & Swing-Release Acrobatic
// Zero per-frame allocations on the hot path.
// ===========================================================================

const COYOTE_TIME = 0.14;
const BUFFER_TIME = 0.15;
const CHAIN_WINDOW = 0.44;
const WALL_KICK_DIST = 1.05; // raycast reach from center (RADIUS 0.4 + 0.65m margin)
const WALL_KICK_CD = 0.22;
const MAX_AIR_REDIRECT_CAP = 52;
const SPRING_OUT = 1.4; // m/s off the wall in a boost, just enough to keep the limbs out of it
const LEAP_OUT = 8.5, LEAP_UP = 7.5; // m/s off a ledge

const _probeOrigin = new THREE.Vector3();
const _probeDir = new THREE.Vector3();
const _wallN = new THREE.Vector3();
const _lastWallN = new THREE.Vector3();
const _burstPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();

// 6 horizontal probe directions (forward, back, left, right, + diagonals)
const PROBE_ANGLES = [0, Math.PI, Math.PI * 0.5, -Math.PI * 0.5, Math.PI * 0.25, -Math.PI * 0.25];

export function createJump({
  grid,
  audio,
  vfx,
  getCharacter,
  onShake,
  onFovKick,
}) {
  let coyoteTimer = 0;
  let bufferTimer = 0;
  let airJumpsLeft = 1;
  let holdTimer = 0;
  let floatTimer = 0;
  let wallKickCd = 0;
  let hasLastWall = false;
  let sameWallUsed = false;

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
  let sprintTrickAlt = 0;

  // Active 3D trick state (synced locally and over LAN)
  let trickId = null;
  let trickSpec = null;
  let trickElapsed = 0;
  let seq = 0;
  let calloutText = '';
  let calloutTimer = 0;

  const _jumpState = { id: null, u: 0, seq: 0 };

  const currentCharId = () => getCharacter?.() || 'incendio';

  function startTrick(id, showCallout = false) {
    const spec = getJumpTrick(id);
    if (!spec) return;
    trickId = id;
    trickSpec = spec;
    trickElapsed = 0;
    seq++;
    if (showCallout && spec.label) {
      calloutText = spec.label;
      calloutTimer = 0.8;
    }
  }

  function clearTrick() {
    trickId = null;
    trickSpec = null;
    trickElapsed = 0;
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
    chain = 0;
    chainTimer = 0;
    wasGrounded = false;
    jumpedThisAir = false;
    hopIdx = 0;
    chainTrickStep = 0;
    airTrickIdx = 0;
    wallTrickIdx = 0;
    swingTrickIdx = 0;
    sprintTrickAlt = 0;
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

  function doGroundJump(pos, vel, moveDir, hasInput, sprint) {
    const charId = currentCharId();
    const profile = getJumpProfile(charId);

    // Build flow chain if jumping right after landing from a previous jump
    if (chainTimer > 0) {
      chain = Math.min(3, chain + 1);
      chainTrickStep++;
    } else {
      chain = 0;
      chainTrickStep = 0;
    }
    chainTimer = 0;
    coyoteTimer = 0;
    bufferTimer = 0;
    jumpedThisAir = true;

    const hSpeed = Math.hypot(vel.x, vel.z);
    // Cap physical velocity boost at 2.2 steps so chain 3+ stays crisp & controllable while rotating fresh tricks
    const physChain = Math.min(2.2, chain);
    const vy = profile.groundVy + physChain * profile.chainVyStep + (sprint && hSpeed > 7 ? 0.55 : 0);
    vel.y = vy;

    // Snappy forward parkour / dancer boost when moving
    if (hasInput) {
      const boost = (sprint ? profile.sprintFwdBoost : 0.9) + physChain * profile.chainFwdStep;
      const targetH = Math.max(hSpeed, (sprint ? 12 : 6) + boost);
      const curDot = vel.x * moveDir.x + vel.z * moveDir.z;
      if (curDot < targetH) {
        const add = Math.min(boost + 2.4, targetH - curDot);
        vel.x += moveDir.x * add;
        vel.z += moveDir.z * add;
      }
    }

    holdTimer = profile.holdDuration;
    floatTimer = 0;

    // Choose trick:
    //  - Normal ground hops alternate subtly between left/right lead hops
    //  - Sprint ground jumps alternate between a clean hop and chain-1 acrobatics
    //  - Rhythm chains (1..3+) step through the character's chain trick library and cycle cleanly
    let chosenId;
    if (chain >= 1) {
      const cPool = profile.chainTricks;
      chosenId = cPool[(chainTrickStep - 1) % cPool.length];
    } else if (sprint && hSpeed > 8.5) {
      sprintTrickAlt = (sprintTrickAlt + 1) & 1;
      if (sprintTrickAlt === 1) {
        chosenId = profile.chainTricks[0];
      } else {
        chosenId = profile.groundHops[hopIdx % profile.groundHops.length];
        hopIdx++;
      }
    } else {
      chosenId = profile.groundHops[hopIdx % profile.groundHops.length];
      hopIdx++;
    }
    startTrick(chosenId, chain >= 2);

    if (chain >= 1) {
      _burstPos.set(pos.x, pos.y + 0.12, pos.z);
      vfx.jumpBurst?.(_burstPos, charId, 'chain', vel);
      audio.jump?.(charId, 'chain', { chainLevel: chain });
      onFovKick?.(profile.fovKickGround + chain * 1.1);
    } else {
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

    _burstPos.set(pos.x, pos.y + 0.25, pos.z);
    vfx.jumpBurst?.(_burstPos, charId, 'air', vel);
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
    _burstPos.set(pos.x, pos.y + 0.25, pos.z);
    vfx.jumpBurst?.(_burstPos, charId, 'boost', vel);
    audio.jump?.(charId, 'wall');
    onFovKick?.(profile.fovKickAir);
    onShake?.(profile.shakeAir);
  }

  function doAirJump(pos, vel, moveDir, hasInput, yaw) {
    const charId = currentCharId();
    const profile = getJumpProfile(charId);

    airJumpsLeft = Math.max(0, airJumpsLeft - 1);
    bufferTimer = 0;
    coyoteTimer = 0;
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

    // Preserve fast swing momentum while granting a punchy character directional surge!
    const targetH = Math.min(MAX_AIR_REDIRECT_CAP, Math.max(curH * 0.96 + 2.4, profile.airFwd));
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

    vel.y = Math.max(vel.y * 0.3 + profile.airVy * 0.85, profile.airVy);

    holdTimer = profile.holdDuration;
    floatTimer = profile.airFloatDuration;

    const aPool = profile.airTricks;
    // Directional flair: back-input or alternating cycles between the character's air-jump variations
    const camFwdX = -Math.sin(yaw);
    const camFwdZ = -Math.cos(yaw);
    const backDot = hasInput ? (moveDir.x * camFwdX + moveDir.z * camFwdZ) : 1;
    const airTrickId = (backDot < -0.45 && aPool.length > 1)
      ? aPool[1]
      : aPool[airTrickIdx++ % aPool.length];
    startTrick(airTrickId, true);
    _burstPos.set(pos.x, pos.y + 0.3, pos.z);
    vfx.jumpBurst?.(_burstPos, charId, 'air', vel);
    audio.jump?.(charId, 'air');
    onFovKick?.(profile.fovKickAir);
    onShake?.(profile.shakeAir);
    return true;
  }

  /**
   * Per-frame jump logic called from player.js when not swinging/climbing/attacking.
   * Returns { jumped: boolean, gravityScale: number, airControl: number }.
   */
  function updateFree(dt, { tuck = 0, pos, vel, grounded, jumpPressed, spaceHeld, moveDir, hasInput, sprint, yaw }) {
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

    if (bufferTimer > 0) {
      if (grounded || coyoteTimer > 0) {
        jumped = doGroundJump(pos, vel, moveDir, hasInput, sprint);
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
                wallKicked = doWallKick(vel, _wallN, moveDir, hasInput, false);
                jumped = wallKicked;
              }
            }
          }
          // Otherwise fire the character's signature double-jump!
          if (!wallKicked && airJumpsLeft > 0) {
            jumped = doAirJump(pos, vel, moveDir, hasInput, yaw);
          }
        }
      }
    }

    // Advance active trick clock
    if (trickSpec) {
      trickElapsed += dt * (1 + 0.24 * tuck);
      if (trickElapsed >= trickSpec.duration) clearTrick();
    }

    // Compute dynamic gravity scale for variable arc & character apex float
    const profile = getJumpProfile(currentCharId());
    let gravityScale = 1.0;
    if (!grounded) {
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
    }

    return { jumped, wallKicked, gravityScale, airControl: profile.airControl };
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
    return _jumpState;
  }

  function getHudInfo() {
    const profile = getJumpProfile(currentCharId());
    return {
      airLabel: profile.airLabel,
      airReady: airJumpsLeft > 0,
      chain,
      activeTrick: trickSpec?.label ?? null,
      callout: calloutTimer > 0 ? calloutText : '',
    };
  }

  return {
    manualTrick(index) {
      if (trickSpec) return;
      const pool = getJumpProfile(currentCharId()).chainTricks;
      startTrick(pool[index % pool.length], true);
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
    get active() { return Boolean(trickSpec); },
    get activeId() { return trickId; },
    get progress() { return trickSpec ? Math.min(1, trickElapsed / trickSpec.duration) : 0; },
    get seq() { return seq; },
    get airJumpsLeft() { return airJumpsLeft; },
    get chain() { return chain; },
  };
}
