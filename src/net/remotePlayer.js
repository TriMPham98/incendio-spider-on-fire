import * as THREE from 'three';
import { HANG_DROP } from '../player/heliRide.js';
import { buildHero, animate, lerpAngle, MOVE, ROLL_TIME } from '../player/hero.js';
import { SWING } from '../player/swing.js';
import { createCharacterSkin } from '../player/characterRig.js';
import { createAttackVfx } from '../player/attackVfx.js';
import { getAttack } from '../player/attackData.js';
import { getJumpTrick } from '../player/jumpData.js';
import { pointYaw } from '../player/pointPose.js';
import {
  WEB_SEGMENTS,
  createWebStrand,
  createWebSplatPool,
  createWebMistPool,
  createDetachedWebPool,
  queryPolylineBoxes,
  clampDisplacementAgainstBoxes,
} from '../player/webVisuals.js';
import { WORLD } from '../world/config.js';
import { createPoseClock } from './poseClock.js';
import { createRemoteVoice } from './remoteVoice.js';
import { getPlayerPalette } from './palettes.js';

const S = WEB_SEGMENTS; // rope segments

function createNameTag(initialName, cssColor) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;

  function draw(label) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const text = label || 'Player';
    ctx.font = '600 24px system-ui, -apple-system, sans-serif';
    const textW = Math.min(210, ctx.measureText(text).width);
    const pillW = Math.max(88, textW + 42);
    const pillH = 38;
    const x = (canvas.width - pillW) * 0.5;
    const y = (canvas.height - pillH) * 0.5;

    ctx.fillStyle = 'rgba(10, 10, 14, 0.72)';
    ctx.beginPath();
    ctx.roundRect(x, y, pillW, pillH, 19);
    ctx.fill();

    ctx.strokeStyle = cssColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Status accent dot
    ctx.fillStyle = cssColor;
    ctx.beginPath();
    ctx.arc(x + 17, canvas.height * 0.5, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 29, canvas.height * 0.5 + 1, 195);

    tex.needsUpdate = true;
  }

  draw(initialName);

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(0, 2.38, 0);
  sprite.scale.set(2.2, 0.55, 1);
  sprite.renderOrder = 50;

  return {
    sprite,
    setName: draw,
    dispose() {
      tex.dispose();
      mat.dispose();
    },
  };
}

function createPointBadge(cssColor) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 160, 160);
    // Comic speech bubble circle with accent border
    ctx.fillStyle = 'rgba(12, 8, 12, 0.86)';
    ctx.beginPath();
    ctx.arc(80, 74, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = cssColor;
    ctx.lineWidth = 6;
    ctx.stroke();

    // Small comic tail pointing down toward the hero
    ctx.fillStyle = 'rgba(12, 8, 12, 0.86)';
    ctx.beginPath();
    ctx.moveTo(64, 122);
    ctx.lineTo(80, 148);
    ctx.lineTo(96, 122);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = cssColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(65, 124);
    ctx.lineTo(80, 148);
    ctx.lineTo(95, 124);
    ctx.stroke();

    // Crisp pointing hand icon
    ctx.font = '700 62px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('👉', 82, 77);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(0, 2.55, 0);
  sprite.scale.set(0.9, 0.9, 1);
  sprite.visible = false;
  sprite.renderOrder = 52;
  return {
    sprite,
    dispose() {
      tex.dispose();
      mat.dispose();
    },
  };
}

const _ridePos = new THREE.Vector3();

export function createRemotePlayer(scene, { id, slot = 0, name = 'Player', character = null, initialState = null, grid = null, helicopter = null }) {
  const palette = getPlayerPalette(slot);
  const rig = buildHero(palette);
  const root = new THREE.Group();
  root.add(rig.group);
  const skin = createCharacterSkin(rig);
  skin.set(character);

  const tag = createNameTag(name, palette.css);
  tag.sprite.visible = false; // replaced by crisp always-visible HUD screen-space tracker
  root.add(tag.sprite);
  const pointBadge = createPointBadge(palette.css);
  root.add(pointBadge.sprite);
  scene.add(root);

  const voice = createRemoteVoice({ rig, grid, position: root.position });
  const attackVfx = createAttackVfx(scene, grid);

  // Remote realistic spider-silk web visuals
  const strand1 = createWebStrand(scene, { segs: S, withRoots: true });
  const strand2 = createWebStrand(scene, { segs: S, withRoots: true });
  const webSplats = createWebSplatPool(scene, 4, grid);
  const webMist = createWebMistPool(scene, 48);
  const detachedWebs = createDetachedWebPool(scene, 2, S, grid);

  const path = [];
  const path2 = [];
  for (let i = 0; i <= S; i++) {
    path.push(new THREE.Vector3());
    path2.push(new THREE.Vector3());
  }
  const _s = new THREE.Vector3();
  const _p = new THREE.Vector3();
  const _baseP = new THREE.Vector3();
  const _d = new THREE.Vector3();
  const _an = new THREE.Vector3(0, 1, 0);
  const _webHits = [];
  const _polyPts = [_s, _p, _d];
  let activeSplatId = -1;
  let impactSpawned = false;
  let muzzlePending = false;
  let remoteFireTime = 0.08;
  let lastPathLen = 10;
  let lastPath2Len = 10;
  let shotSeed = 0;
  let zipDetached = false;

  function updateStrand(handObj, strand, pts, phaseOffset, seedOffset) {
    handObj.getWorldPosition(_s);
    const held = zipping ? 0 : skin.webEnd(_s);
    const l1 = _s.distanceTo(anchor);
    const l2 = wrapped ? anchor.distanceTo(finalAnchor) : 0;
    const total = (l1 + l2) * extend;
    const taut = extend >= 1 ? Math.max(tension, SWING.TAUT) : tension;
    const sag = 0.22 * (1 - taut * 0.88) * extend;
    const shootFade = swingAge < 0.24 ? 1 - swingAge / 0.24 : 0;
    const tautAmp = 0.032 * (1 - taut * 0.90) + 0.002;
    if (grid) {
      _polyPts[0].copy(_s);
      _polyPts[1].copy(anchor);
      if (wrapped) _polyPts[2].copy(finalAnchor);
      queryPolylineBoxes(_polyPts, wrapped ? 3 : 2, sag + 0.35, grid, _webHits);
    } else {
      _webHits.length = 0;
    }
    const cornerIdx = wrapped && total > l1 && l1 > 0.05
      ? THREE.MathUtils.clamp(Math.round((l1 / total) * S), 1, S - 1)
      : -1;
    for (let i = 0; i <= S; i++) {
      const t = i / S;
      let lt = t;
      if (cornerIdx > 0) {
        if (i <= cornerIdx) {
          lt = i / cornerIdx;
          _baseP.lerpVectors(_s, anchor, lt);
        } else {
          lt = (i - cornerIdx) / (S - cornerIdx);
          const remFrac = l2 > 1e-4 ? Math.min(1, ((total - l1) * lt) / l2) : 1;
          _baseP.lerpVectors(anchor, finalAnchor, remFrac);
        }
      } else {
        const u = t * total;
        if (u <= l1 || !wrapped) _baseP.lerpVectors(_s, anchor, l1 > 0 ? Math.min(1, u / l1) : 1);
        else _baseP.lerpVectors(anchor, finalAnchor, Math.min(1, (u - l1) / (l2 || 1)));
      }
      _p.copy(_baseP);
      const env = Math.sin(Math.PI * lt);
      if (env > 1e-4) {
        _p.y -= sag * 4 * lt * (1 - lt);
        const w = env * tautAmp;
        const sw = shootFade * shootFade * 0.16 * env;
        _p.x += Math.sin(time * 16 + t * 8.5 + phaseOffset) * w + Math.sin(t * 15 - swingAge * 44 + phaseOffset) * sw;
        _p.y += Math.sin(t * 12 - swingAge * 38 + phaseOffset) * sw * 0.35;
        _p.z += Math.cos(time * 14 + t * 7.2 + phaseOffset) * w + Math.cos(t * 15 - swingAge * 44 + phaseOffset) * sw;
        if (_webHits.length > 0) clampDisplacementAgainstBoxes(_baseP, _p, _webHits, 0.03);
      }
      if (_p.y < 0.03) _p.y = 0.03;
      pts[i].copy(_p);
    }
    _an.subVectors(_s, finalAnchor);
    if (_an.lengthSq() > 1e-4) _an.normalize();
    else _an.set(0, 1, 0);
    strand.update({
      pts,
      length: Math.max(0.5, total),
      extend,
      tension: taut,
      sheenBoost: 0,
      opacity: 0.95,
      time,
      charId: skin.wanted,
      anchorNormal: _an,
      seed: shotSeed + seedOffset,
      held,
    });
    return total;
  }

  // Interpolation / networked state
  const curPos = new THREE.Vector3(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z);
  const targetPos = new THREE.Vector3(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z);
  const vel = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const finalAnchor = new THREE.Vector3();

  const sling = { a: new THREE.Vector3(), b: new THREE.Vector3(), load: 0 };
  let slinging = false;
  let vault = 0; // which way over a car (vaultTricks.js)
  let hasState = false;
  let look = null;
  const _look = new THREE.Vector3();
  let facing = 0;
  let targetFacing = 0;
  let tilt = 0;
  let targetTilt = 0;
  let flip = 0;
  let grounded = true;
  let climbing = false;
  let climbVel = 0;
  let climbRoll = 0;
  let sprint = false;
  let diving = false;
  let spread = 0;
  let swinging = false;
  let zipping = false;
  let tension = 0;
  let wrapped = false;
  let swingHand = 1;
  let pumping = false;
  let skim = 0, steer = 0, recoil = 0, recoilSide = 0, poseTime = 0;
  let swingVariant = 0;
  let swingAge = 0;
  let pointing = false;
  let pointTargetId = null;
  const pointTarget = new THREE.Vector3(); // eased toward pointGoal so 30 Hz packets do not step the arm
  const pointGoal = new THREE.Vector3();
  let pointEased = false;
  let pointTwo = false; // the left hand has a target of its own
  let pointTargetId2 = null;
  const pointTarget2 = new THREE.Vector3();
  const pointGoal2 = new THREE.Vector3();
  let pointEased2 = false;
  let atkId = null;
  const atkClock = createPoseClock();
  let atkSeq = 0;
  let atkHasTarget = false;
  const atkTarget = new THREE.Vector3();
  const _atkState = { id: null, u: 0, seq: 0, target: null, remote: true };
  let jumpId = null;
  const jumpClock = createPoseClock();
  let jumpSeq = 0;
  const jumpEnv = {
    kind: null,
    hand: 0,
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    nA: new THREE.Vector3(0, 1, 0),
    nB: new THREE.Vector3(0, 1, 0),
  };
  const _jumpState = { id: null, u: 0, seq: 0, env: null, remote: true };
  let moveId = MOVE.NONE;
  let moveU = 0;
  const moveClock = createPoseClock();
  let extend = 0;
  let lastAttachCount = -1;
  let time = 0;
  let sincePacket = 0;
  const ride = { grip: null, along: null, spot: null, weight: 0 }; // hanging from the helicopter
  let heliSpot = null; // the bar on it this hero has, or is on the way to

  function applyState(s) {
    if (!s) return;
    sincePacket = 0;
    const dist = Math.hypot(s.x - curPos.x, s.y - curPos.y, s.z - curPos.z);
    targetPos.set(s.x, s.y, s.z);
    vel.set(s.vx || 0, s.vy || 0, s.vz || 0);
    if (!hasState || dist > 20) {
      curPos.copy(targetPos);
      facing = s.f || 0;
      tilt = s.ti || 0;
      hasState = true;
    }
    targetFacing = s.f || 0;
    targetTilt = s.ti || 0;
    flip = s.fl || 0;
    grounded = Boolean(s.g);
    climbing = Boolean(s.cl);
    climbVel = s.cv || 0;
    climbRoll = s.cr || 0;
    sprint = Boolean(s.sp);
    diving = Boolean(s.dv);
    spread = s.sr || 0;
    swinging = Boolean(s.sw);
    zipping = Boolean(s.zp);
    tension = s.tn || 0;
    wrapped = Boolean(s.wr);
    pointing = Boolean(s.pt);
    slinging = typeof s.sl === 'number' && !swinging;
    if (slinging) {
      sling.load = s.sl;
      sling.a.set(s.lax, s.lay, s.laz);
      sling.b.set(s.lbx, s.lby, s.lbz);
    }
    pointTargetId = pointing && typeof s.pi === 'string' && s.pi.length > 0 ? s.pi : null;
    if (pointing) pointGoal.set(s.px ?? s.x, s.py ?? s.y + 1.3, s.pz ?? s.z);
    pointTwo = pointing && typeof s.p2x === 'number';
    pointTargetId2 = pointTwo && typeof s.p2i === 'string' && s.p2i.length > 0 ? s.p2i : null;
    if (pointTwo) pointGoal2.set(s.p2x, s.p2y ?? s.y + 1.3, s.p2z ?? s.z);
    if (typeof s.at === 'string' && getAttack(s.at)) {
      const seq = s.aq || 0;
      atkClock.sync(s.au || 0, atkId !== s.at || atkSeq !== seq || dist > 20);
      atkId = s.at;
      atkSeq = seq;
      if (typeof s.tx === 'number') {
        atkTarget.set(s.tx, s.ty ?? s.y + 1.3, s.tz ?? s.z);
        atkHasTarget = true;
      } else {
        atkHasTarget = false;
      }
    } else {
      atkId = null;
      atkHasTarget = false;
    }

    const move = s.mv || MOVE.NONE;
    if (move === MOVE.ROLL || move === MOVE.MANTLE || move === MOVE.OVERHANG || move === MOVE.ALIGHT) {
      moveClock.sync(s.mu || 0, move !== moveId || dist > 20);
    } else if (move === MOVE.VAULT) { // flips, so smooth between packets as well
      const id = s.vk || 0;
      moveClock.sync(s.mu || 0, move !== moveId || id !== vault || (s.mu || 0) < moveU - 0.4 || dist > 20);
      vault = id;
    } else moveU = s.mu || 0;
    moveId = move;
    heliSpot = helicopter?.spots[s.hs] ?? null;
    steer = s.st || 0;
    recoil = s.rc || 0;
    recoilSide = s.rs || 0;

    if (typeof s.jp === 'string' && getJumpTrick(s.jp)) {
      const seq = s.jq || 0;
      jumpClock.sync(s.ju || 0, jumpId !== s.jp || jumpSeq !== seq || dist > 20);
      jumpId = s.jp;
      jumpSeq = seq;
      if (s.je === 's' || s.je === 'w' || s.je === 'g') {
        jumpEnv.kind = s.je === 's' ? 'slingshot' : s.je === 'w' ? 'web' : 'ground';
        jumpEnv.hand = s.jh ?? 0;
        jumpEnv.a.set(s.jax ?? s.x, s.jay ?? s.y, s.jaz ?? s.z);
        if (s.je === 's') jumpEnv.b.set(s.jbx ?? s.x, s.jby ?? s.y, s.jbz ?? s.z);
        jumpEnv.nA.set(0, 1, 0);
        jumpEnv.nB.set(0, 1, 0);
      } else {
        jumpEnv.kind = null;
      }
    } else {
      jumpId = null;
      jumpEnv.kind = null;
    }

    if (swinging) {
      anchor.set(s.ax ?? s.x, s.ay ?? (s.y + 10), s.az ?? s.z);
      finalAnchor.set(s.fx ?? anchor.x, s.fy ?? anchor.y, s.fz ?? anchor.z);
      swingHand = s.sh === 0 ? 0 : 1;
      pumping = Boolean(s.pm);
      skim = s.sk || 0;
      swingVariant = s.sv || 0;
      if (typeof s.ac === 'number' && s.ac !== lastAttachCount) {
        if (activeSplatId >= 0) { webSplats.unpin(activeSplatId); activeSplatId = -1; }
        shotSeed = s.ac * 1.73 + 0.31;
        const dEst = curPos.distanceTo(finalAnchor);
        const webSpd = zipping ? SWING.WEB_SPEED : SWING.SWING_WEB_SPEED;
        const minFire = zipping ? SWING.MIN_FIRE_TIME : SWING.SWING_MIN_FIRE_TIME;
        const maxFire = zipping ? SWING.MAX_FIRE_TIME : SWING.SWING_MAX_FIRE_TIME;
        remoteFireTime = THREE.MathUtils.clamp(dEst / webSpd, minFire, maxFire);
        if (lastAttachCount !== -1) {
          extend = 0;
          swingAge = 0;
          impactSpawned = false;
          muzzlePending = true;
          zipDetached = false;
        } else {
          extend = 1;
          impactSpawned = true;
          muzzlePending = false;
          zipDetached = false;
        }
        lastAttachCount = s.ac;
      }
    } else {
      if (!zipDetached && extend > 0.2 && lastPathLen > 0.5) {
        detachedWebs.spawn(path, vel, { charId: skin.wanted, length: lastPathLen, dur: 0.48 });
      }
      if (activeSplatId >= 0) { webSplats.unpin(activeSplatId); activeSplatId = -1; }
      extend = 0;
      pumping = false;
      skim = 0;
      swingAge = 0;
      impactSpawned = false;
      muzzlePending = false;
      zipDetached = false;
      if (typeof s.ac === 'number') lastAttachCount = s.ac;
    }
  }

  if (initialState) applyState(initialState);
  root.position.copy(curPos);
  root.visible = hasState;

  function setName(nextName) {
    name = nextName;
    tag.setName(nextName);
  }

  function update(dt, camera, resolvePointTarget = null) {
    time += dt;
    if (!hasState) return;
    root.visible = true;
    if (swinging) swingAge += dt;

    sincePacket += dt;
    // Mild velocity extrapolation up to 120 ms between 30 Hz packets
    const extrap = Math.min(sincePacket, 0.12);
    const predX = targetPos.x + vel.x * extrap;
    const predY = targetPos.y + vel.y * extrap;
    const predZ = targetPos.z + vel.z * extrap;

    const kPos = 1 - Math.exp(-dt * 18);
    curPos.x += (predX - curPos.x) * kPos;
    curPos.y += (predY - curPos.y) * kPos;
    curPos.z += (predZ - curPos.z) * kPos;
    // Both machines fly the helicopter on one clock, so hang from the one on this screen, not from a late packet
    const riding = heliSpot && moveId === MOVE.SKID;
    ride.weight = riding ? Math.min(1, ride.weight + dt * 4) : 0;
    if (riding) {
      ride.spot = heliSpot;
      ride.grip = heliSpot.grip;
      ride.along = heliSpot.along;
      _ridePos.copy(heliSpot.grip).y -= HANG_DROP;
      curPos.lerp(_ridePos, ride.weight);
    } else if (heliSpot && swinging && moveId === MOVE.HANG) {
      // the same for one let down from it on a web
      curPos.copy(targetPos).sub(finalAnchor).add(heliSpot.grip);
      targetPos.copy(curPos);
      anchor.copy(heliSpot.grip);
      finalAnchor.copy(heliSpot.grip);
    }
    root.position.copy(curPos);

    // If pointing at a tracked player, follow their live chest position smoothly
    if (pointing && pointTargetId && resolvePointTarget) {
      const livePos = resolvePointTarget(pointTargetId);
      if (livePos) pointGoal.set(livePos.x, livePos.y + 1.35, livePos.z);
    }
    if (!pointing) pointEased = false;
    else if (pointEased) pointTarget.lerp(pointGoal, 1 - Math.exp(-dt * 10));
    else { pointTarget.copy(pointGoal); pointEased = true; }
    if (pointTargetId2 && resolvePointTarget) {
      const livePos = resolvePointTarget(pointTargetId2);
      if (livePos) pointGoal2.set(livePos.x, livePos.y + 1.35, livePos.z);
    }
    if (!pointTwo) pointEased2 = false;
    else if (pointEased2) pointTarget2.lerp(pointGoal2, 1 - Math.exp(-dt * 10));
    else { pointTarget2.copy(pointGoal2); pointEased2 = true; }

    const hSpeed = Math.hypot(vel.x, vel.z);
    const isWallRun = moveId === MOVE.RUN_UP || moveId === MOVE.RUN_LEFT || moveId === MOVE.RUN_RIGHT;
    const runSpeed = isWallRun ? Math.hypot(hSpeed, vel.y) : hSpeed;
    let desiredFacing = riding ? heliSpot.heading : targetFacing;
    if (pointing && !swinging && !climbing && hSpeed < 3) {
      desiredFacing = pointYaw(curPos, pointTarget, pointTwo ? pointTarget2 : null, targetFacing);
    }
    facing = lerpAngle(facing, desiredFacing, 1 - Math.exp(-dt * 16));
    tilt += (targetTilt - tilt) * (1 - Math.exp(-dt * 14));
    rig.group.rotation.y = facing;
    let atkState = null;
    if (atkId) {
      const spec = getAttack(atkId);
      if (spec) {
        // Smoothly extrapolate normalized progress between 30 Hz network packets
        const atkU = atkClock.advance(dt, spec.duration);
        _atkState.id = atkId;
        _atkState.u = atkU;
        _atkState.seq = atkSeq;
        _atkState.target = atkHasTarget ? atkTarget : null;
        atkState = _atkState;
        if (atkU >= 1 && sincePacket > 0.12) atkId = null;
      } else {
        atkId = null;
      }
    }

    if (moveId === MOVE.ROLL) moveU = moveClock.advance(dt, ROLL_TIME);
    else if (moveId === MOVE.VAULT) moveU = moveClock.advance(dt, 0.7);
    else if (moveId === MOVE.MANTLE) moveU = moveClock.advance(dt, 0.22); // typical mantle length
    else if (moveId === MOVE.OVERHANG) moveU = moveClock.advance(dt, 0.75);
    else if (moveId === MOVE.ALIGHT) moveU = moveClock.advance(dt, 0.4);

    let jumpState = null;
    if (jumpId) {
      const jSpec = getJumpTrick(jumpId);
      if (jSpec) {
        const spinBoost = jSpec.kind === 'ground' || jSpec.kind === 'charge' ? 0 : 0.24 * (rig.tuck ?? 0);
        const jumpU = jumpClock.advance(dt, jSpec.duration / (1 + spinBoost));
        _jumpState.id = jumpId;
        _jumpState.u = jumpU;
        _jumpState.seq = jumpSeq;
        _jumpState.env = jumpEnv.kind ? jumpEnv : null;
        jumpState = _jumpState;
        if (jumpU >= 1 && sincePacket > 0.12) jumpId = null;
      } else {
        jumpId = null;
      }
    }

    const activePoint = pointing && !swinging && !climbing && !atkState ? pointTarget : null;
    const remoteLatchAge = Math.max(0, swingAge - remoteFireTime);
    const remoteZipReleased = zipping && extend >= 0.99 && remoteLatchAge >= SWING.ZIP_PULL_TIME;
    const cardinalYaw = Math.round(targetFacing / (Math.PI / 2)) * (Math.PI / 2);
    const wallYawRemote = Math.abs(Math.atan2(Math.sin(facing - cardinalYaw), Math.cos(facing - cardinalYaw))) < 0.14
      ? cardinalYaw
      : facing;
    const tetherRun = swinging && grounded && !zipping && extend >= 0.99;
    const distance = camera ? camera.position.distanceTo(curPos) : 0;
    poseTime += dt;
    if (distance < 35 || poseTime >= (distance < 85 ? 1 / 30 : 1 / 15)) {
      animate(rig, poseTime, {
        steer, recoil, recoilSide,
        street: riding ? ride : null,
        swinging: swinging && !tetherRun,
        tetherRun,
        zipping,
        swingHand,
        swingAge,
        swingLatched: extend >= 0.99,
        swingLatchAge: remoteLatchAge,
        zipLatched: extend >= 0.99,
        zipLatchAge: remoteLatchAge,
        zipReleased: remoteZipReleased,
        zipReleaseAge: remoteZipReleased ? remoteLatchAge - SWING.ZIP_PULL_TIME : 0,
        pumping,
        skim,
        swingVariant,
        anchor: swinging ? anchor : null,
        tension,
        vx: vel.x,
        vy: vel.y,
        vz: vel.z,
        look,
        flip,
        tilt,
        hSpeed: runSpeed,
        grounded,
        climbing,
        climbVel,
        climbRoll: climbing ? climbRoll : 0,
        wallYaw: wallYawRemote,
        grid,
        climbSide: climbing ? vel.x * Math.cos(wallYawRemote) - vel.z * Math.sin(wallYawRemote) : 0,
        sprint,
        diving,
        spread,
        time,
        point: activePoint,
        point2: activePoint && pointTwo ? pointTarget2 : null,
        sling: slinging ? sling : null,
        attack: atkState,
        jump: jumpState,
        move: moveId,
        moveU,
        vault,
        charId: skin.wanted,
      });
      skin.update(poseTime, distance);
      poseTime = 0;
    }
    root.updateMatrixWorld(true);

    // Show a floating comic 👉 callout above pointing remote heroes so it reads at any angle/distance
    pointBadge.sprite.visible = Boolean(activePoint);
    if (activePoint) {
      const bob = Math.sin(time * 9) * 0.08;
      const dist = camera ? camera.position.distanceTo(curPos) : 8;
      const sc = THREE.MathUtils.clamp(0.75 + dist * 0.032, 0.78, 1.85);
      pointBadge.sprite.position.set(0, 2.52 + bob, 0);
      pointBadge.sprite.scale.set(sc, sc, 1);
    }
    attackVfx.update(dt, {
      rootPos: curPos,
      facing,
      gauntlets: rig.gauntlets,
      attack: atkState,
      jump: jumpState,
      charId: skin.wanted,
      grounded,
    });


    // Update realistic remote spider-silk web effects
    webSplats.update(dt);
    webMist.update(dt);
    detachedWebs.update(dt);
    voice.update(camera, {
      profile: skin.wanted || 'incendio',
      vel, grounded, climbing, isWallRun, runSpeed, swinging, zipping, tension,
      attachCount: lastAttachCount, anchor: finalAnchor, fireTime: remoteFireTime,
      rolling: moveId === MOVE.ROLL, attack: atkState, jump: jumpState,
    });

    if (swinging) {
      if (remoteZipReleased) {
        if (!zipDetached) {
          zipDetached = true;
          if (extend > 0.2 && lastPathLen > 0.5) {
            detachedWebs.spawn(path, vel, { charId: skin.wanted, length: lastPathLen, dur: 0.52 });
            detachedWebs.spawn(path2, vel, { charId: skin.wanted, length: lastPath2Len, dur: 0.46 });
          }
          if (activeSplatId >= 0) { webSplats.unpin(activeSplatId); activeSplatId = -1; }
        }
        strand1.setVisible(false);
        strand2.setVisible(false);
      } else {
        extend = Math.min(1, extend + dt / remoteFireTime);
        const primaryHand = rig.gauntlets[swingHand] || rig.gauntlets[1];
        if (muzzlePending) {
          muzzlePending = false;
          primaryHand.getWorldPosition(_s);
          _d.subVectors(finalAnchor, _s);
          webMist.emitMuzzle(_s, _d, vel, 10, skin.wanted);
        }
        if (!impactSpawned && extend >= 1) {
          impactSpawned = true;
          _an.subVectors(curPos, finalAnchor);
          if (_an.lengthSq() > 1e-4) _an.normalize();
          else _an.set(0, 1, 0);
          activeSplatId = webSplats.spawn(finalAnchor, _an, {
            charId: skin.wanted,
            scale: zipping ? 1.1 : 0.9,
            life: 4.0,
            pinned: true,
            loose: true,
          });
          webMist.emitImpact(finalAnchor, _an, 12, skin.wanted);
        }
        lastPathLen = updateStrand(primaryHand, strand1, path, 0, 0);
        if (zipping) {
          const offHand = rig.gauntlets[1 - swingHand] || rig.gauntlets[0];
          lastPath2Len = updateStrand(offHand, strand2, path2, 1.8, 3.1);
        } else {
          strand2.setVisible(false);
        }
      }
    } else if (slinging) {
      extend = 1;
      wrapped = false;
      tension = sling.load;
      anchor.copy(finalAnchor.copy(sling.a));
      updateStrand(rig.gauntlets[0], strand1, path, 0, 0);
      anchor.copy(finalAnchor.copy(sling.b));
      updateStrand(rig.gauntlets[1], strand2, path2, 1.8, 3.1);
      extend = 0;
    } else {
      strand1.setVisible(false);
      strand2.setVisible(false);
    }
  }

  function dispose() {
    voice.dispose();
    skin.dispose(); // the skinned model shares geometry/materials with the cached source
    scene.remove(root);
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry?.dispose?.();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose?.());
        else obj.material?.dispose?.();
      }
    });
    strand1.dispose();
    strand2.dispose();
    webSplats.dispose();
    webMist.dispose();
    detachedWebs.dispose();
    attackVfx.dispose();
    tag.dispose();
    pointBadge.dispose();
  }

  return {
    id,
    slot,
    palette,
    get name() { return name; },
    get hasState() { return hasState; },
    get pointing() { return pointing; },
    /** Is either hand pointing at player `id`, or within `radius` of `chest`? */
    pointsAt(id, chest, radius) {
      if (!pointing) return false;
      if (id && (pointTargetId === id || pointTargetId2 === id)) return true;
      return pointTarget.distanceTo(chest) < radius || (pointTwo && pointTarget2.distanceTo(chest) < radius);
    },
    position: curPos,
    object: root,
    applyState,
    setName,
    setCharacter: (c) => skin.set(c),
    /** World point this hero should glance at, or null. */
    setLook(p) { look = p ? _look.copy(p) : null; },
    get facing() { return facing; },
    /** Index in HELI_SPOTS of the bar this hero has or is zipping to, or null. */
    get heliSpot() { return heliSpot?.index ?? null; },
    get character() { return skin.wanted; },
    update,
    dispose,
  };
}
