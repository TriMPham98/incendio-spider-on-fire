import * as THREE from 'three';
import { buildHero, animate, lerpAngle, MOVE, ROLL_TIME } from '../player/hero.js';
import { createCharacterSkin } from '../player/characterRig.js';
import { createAttackVfx } from '../player/attackVfx.js';
import { getAttack, getCharacterStyle } from '../player/attackData.js';
import { getJumpTrick } from '../player/jumpData.js';
import { WORLD } from '../world/config.js';
import { getPlayerPalette } from './palettes.js';

const S = 18; // rope segments
const R = 4;  // rope radial sides

function createRopeGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((S + 1) * R * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const idx = [];
  for (let i = 0; i < S; i++) {
    for (let k = 0; k < R; k++) {
      const a = i * R + k;
      const b = i * R + ((k + 1) % R);
      const c = (i + 1) * R + k;
      const d = (i + 1) * R + ((k + 1) % R);
      idx.push(a, c, b, b, c, d);
    }
  }
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}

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

export function createRemotePlayer(scene, { id, slot = 0, name = 'Player', character = null, initialState = null, grid = null }) {
  const palette = getPlayerPalette(slot);
  const rig = buildHero(palette);
  const root = new THREE.Group();
  root.add(rig.group);
  const skin = createCharacterSkin(rig);
  skin.set(character);

  // Subtle vertical sky-beacon so teammates are immediately visible across Times Square rooftops
  const beaconGeo = new THREE.CylinderGeometry(0.14, 0.42, 46, 8, 1, true);
  beaconGeo.translate(0, 24.5, 0);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: palette.seam,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.renderOrder = 40;
  root.add(beacon);

  // Crisp glowing feet locator ring so players pop cleanly against busy Times Square neon
  const ringGeo = new THREE.RingGeometry(0.55, 0.78, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: palette.seam,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const locatorRing = new THREE.Mesh(ringGeo, ringMat);
  locatorRing.position.y = 0.08;
  root.add(locatorRing);

  const tag = createNameTag(name, palette.css);
  tag.sprite.visible = false; // replaced by crisp always-visible HUD screen-space tracker
  root.add(tag.sprite);
  const pointBadge = createPointBadge(palette.css);
  root.add(pointBadge.sprite);
  scene.add(root);

  const attackVfx = createAttackVfx(scene);

  // Remote tether visuals (core + glow + secondary zip strand + anchor + spark burst)
  const coreGeo = createRopeGeometry();
  const glowGeo = createRopeGeometry();
  const core2Geo = createRopeGeometry();
  const glow2Geo = createRopeGeometry();
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffd080,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: palette.ropeGlow,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  const glow = new THREE.Mesh(glowGeo, glowMat);
  const core2 = new THREE.Mesh(core2Geo, coreMat);
  const glow2 = new THREE.Mesh(glow2Geo, glowMat);
  core.frustumCulled = glow.frustumCulled = core2.frustumCulled = glow2.frustumCulled = false;
  core.visible = glow.visible = core2.visible = glow2.visible = false;
  scene.add(core, glow, core2, glow2);

  const anchorGeo = new THREE.SphereGeometry(0.35, 10, 8);
  const anchorMat = new THREE.MeshBasicMaterial({
    color: palette.anchorGlow,
    transparent: true,
    opacity: 0.9,
    toneMapped: false,
  });
  const anchorGlow = new THREE.Mesh(anchorGeo, anchorMat);
  anchorGlow.visible = false;
  scene.add(anchorGlow);

  // Anchor spark burst
  const N = 32;
  const bp = new Float32Array(N * 3);
  const bc = new Float32Array(N * 3);
  const bv = new Float32Array(N * 3);
  const bl = new Float32Array(N);
  for (let i = 0; i < N; i++) bp[i * 3 + 1] = -1000;
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  burstGeo.setAttribute('color', new THREE.BufferAttribute(bc, 3));
  const burstMat = new THREE.PointsMaterial({
    size: 0.28,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const burstPts = new THREE.Points(burstGeo, burstMat);
  burstPts.frustumCulled = false;
  scene.add(burstPts);
  let burstCursor = 0;

  function emitBurst(p) {
    for (let k = 0; k < 18; k++) {
      const i = burstCursor++ % N;
      bp[i * 3] = p.x; bp[i * 3 + 1] = p.y; bp[i * 3 + 2] = p.z;
      const x = Math.random() - 0.5;
      const y = Math.random() - 0.3;
      const z = Math.random() - 0.5;
      const l = Math.hypot(x, y, z) || 1;
      const sp = (2 + Math.random() * 5.5) / l;
      bv[i * 3] = x * sp; bv[i * 3 + 1] = y * sp; bv[i * 3 + 2] = z * sp;
      bl[i] = 0.45 + Math.random() * 0.35;
    }
  }

  const path = [];
  for (let i = 0; i <= S; i++) path.push(new THREE.Vector3());
  const _s = new THREE.Vector3();
  const _p = new THREE.Vector3();

  function writeTube(geo, radius, flick) {
    const arr = geo.attributes.position.array;
    for (let i = 0; i <= S; i++) {
      const p = path[i];
      const a = path[i > 0 ? i - 1 : 0];
      const b = path[i < S ? i + 1 : S];
      let tx = b.x - a.x;
      let ty = b.y - a.y;
      let tz = b.z - a.z;
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      let ux, uy, uz;
      if (Math.abs(ty) < 0.95) { ux = -tz; uy = 0; uz = tx; }
      else { ux = 0; uy = tz; uz = -ty; }
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;
      const taper = 0.6 + 0.4 * Math.sin(Math.PI * (i / S));
      const rad = radius * flick * taper;
      for (let k = 0; k < R; k++) {
        const ang = (k / R) * Math.PI * 2 + Math.PI / 4;
        const c = Math.cos(ang) * rad;
        const s = Math.sin(ang) * rad;
        const o = (i * R + k) * 3;
        arr[o] = p.x + ux * c + vx * s;
        arr[o + 1] = p.y + uy * c + vy * s;
        arr[o + 2] = p.z + uz * c + vz * s;
      }
    }
    geo.attributes.position.needsUpdate = true;
  }

  function updateStrand(handObj, cGeo, gGeo, thick, flick, phaseOffset) {
    handObj.getWorldPosition(_s);
    const l1 = _s.distanceTo(anchor);
    const l2 = wrapped ? anchor.distanceTo(finalAnchor) : 0;
    const total = (l1 + l2) * extend;
    const sag = 0.25 * (1 - tension * 0.85) * extend;
    const shootFade = swingAge < 0.26 ? 1 - swingAge / 0.26 : 0;
    const tautAmp = 0.045 * (1 - tension * 0.82) + 0.008;
    for (let i = 0; i <= S; i++) {
      const t = i / S;
      const u = t * total;
      if (u <= l1 || !wrapped) {
        _p.lerpVectors(_s, anchor, l1 > 0 ? Math.min(1, u / l1) : 1);
      } else {
        _p.lerpVectors(anchor, finalAnchor, Math.min(1, (u - l1) / (l2 || 1)));
      }
      const env = Math.sin(Math.PI * t);
      _p.y -= sag * 4 * t * (1 - t);
      const w = env * tautAmp;
      const sw = shootFade * shootFade * 0.18 * env;
      _p.x += Math.sin(time * 31 + i * 1.7 + phaseOffset) * w + Math.sin(t * 15 - swingAge * 36 + phaseOffset) * sw;
      _p.y += Math.sin(t * 12 - swingAge * 32 + phaseOffset) * sw * 0.45;
      _p.z += Math.cos(time * 27 + i * 2.1 + phaseOffset) * w + Math.cos(t * 15 - swingAge * 36 + phaseOffset) * sw;
      path[i].copy(_p);
    }
    writeTube(cGeo, (0.035 + tension * 0.015) * thick, 1);
    writeTube(gGeo, 0.1 * thick, flick * (0.8 + tension * 0.6));
  }

  // Interpolation / networked state
  const curPos = new THREE.Vector3(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z);
  const targetPos = new THREE.Vector3(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z);
  const vel = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const finalAnchor = new THREE.Vector3();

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
  let sprint = false;
  let swinging = false;
  let zipping = false;
  let tension = 0;
  let wrapped = false;
  let swingHand = 1;
  let twoHanded = false;
  let pumping = false;
  let skim = 0;
  let swingVariant = 0;
  let swingAge = 0;
  let pointing = false;
  let pointTargetId = null;
  const pointTarget = new THREE.Vector3();
  let atkId = null;
  let atkU = 0;
  let atkSeq = 0;
  let atkHasTarget = false;
  const atkTarget = new THREE.Vector3();
  const _atkState = { id: null, u: 0, seq: 0, target: null };
  let jumpId = null;
  let jumpU = 0;
  let jumpSeq = 0;
  const _jumpState = { id: null, u: 0, seq: 0, remote: true };
  let moveId = MOVE.NONE;
  let moveU = 0;
  let extend = 0;
  let lastAttachCount = -1;
  let time = 0;
  let sincePacket = 0;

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
    sprint = Boolean(s.sp);
    swinging = Boolean(s.sw);
    zipping = Boolean(s.zp);
    tension = s.tn || 0;
    wrapped = Boolean(s.wr);
    pointing = Boolean(s.pt);
    pointTargetId = pointing && typeof s.pi === 'string' && s.pi.length > 0 ? s.pi : null;
    if (pointing) pointTarget.set(s.px ?? s.x, s.py ?? s.y + 1.3, s.pz ?? s.z);
    if (typeof s.at === 'string' && getAttack(s.at)) {
      atkId = s.at;
      atkU = s.au || 0;
      atkSeq = s.aq || 0;
      if (typeof s.tx === 'number') {
        atkTarget.set(s.tx, s.ty ?? s.y + 1.3, s.tz ?? s.z);
        atkHasTarget = true;
      } else {
        atkHasTarget = false;
      }
    } else {
      atkId = null;
      atkU = 0;
      atkHasTarget = false;
    }

    moveId = s.mv || MOVE.NONE;
    moveU = s.mu || 0;

    if (typeof s.jp === 'string' && getJumpTrick(s.jp)) {
      jumpId = s.jp;
      jumpU = s.ju || 0;
      jumpSeq = s.jq || 0;
    } else {
      jumpId = null;
      jumpU = 0;
    }

    if (swinging) {
      anchor.set(s.ax ?? s.x, s.ay ?? (s.y + 10), s.az ?? s.z);
      finalAnchor.set(s.fx ?? anchor.x, s.fy ?? anchor.y, s.fz ?? anchor.z);
      swingHand = s.sh === 0 ? 0 : 1;
      twoHanded = Boolean(s.th);
      pumping = Boolean(s.pm);
      skim = s.sk || 0;
      swingVariant = s.sv || 0;
      if (typeof s.ac === 'number' && s.ac !== lastAttachCount) {
        if (lastAttachCount !== -1) {
          extend = 0;
          swingAge = 0;
          emitBurst(finalAnchor);
        } else {
          extend = 1;
        }
        lastAttachCount = s.ac;
      }
    } else {
      extend = 0;
      twoHanded = false;
      pumping = false;
      skim = 0;
      swingAge = 0;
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
    root.position.copy(curPos);

    // If pointing at a tracked player, follow their live chest position smoothly
    if (pointing && pointTargetId && resolvePointTarget) {
      const livePos = resolvePointTarget(pointTargetId);
      if (livePos) pointTarget.set(livePos.x, livePos.y + 1.35, livePos.z);
    }

    const hSpeed = Math.hypot(vel.x, vel.z);
    let desiredFacing = targetFacing;
    if (pointing && !swinging && !climbing && hSpeed < 3) {
      desiredFacing = Math.atan2(pointTarget.x - curPos.x, pointTarget.z - curPos.z);
    }
    facing = lerpAngle(facing, desiredFacing, 1 - Math.exp(-dt * 16));
    tilt += (targetTilt - tilt) * (1 - Math.exp(-dt * 14));
    rig.group.rotation.y = facing;
    let atkState = null;
    if (atkId) {
      const spec = getAttack(atkId);
      if (spec) {
        // Smoothly extrapolate normalized progress between 30 Hz network packets
        atkU = Math.min(1, atkU + dt / spec.duration);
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

    if (moveId === MOVE.ROLL) moveU = Math.min(1, moveU + dt / ROLL_TIME);
    else if (moveId === MOVE.MANTLE) moveU = Math.min(1, moveU + dt / 0.22); // typical mantle length

    let jumpState = null;
    if (jumpId) {
      const jSpec = getJumpTrick(jumpId);
      if (jSpec) {
        jumpU = Math.min(1, jumpU + dt / jSpec.duration);
        _jumpState.id = jumpId;
        _jumpState.u = jumpU;
        _jumpState.seq = jumpSeq;
        jumpState = _jumpState;
        if (jumpU >= 1 && sincePacket > 0.12) jumpId = null;
      } else {
        jumpId = null;
      }
    }

    const activePoint = pointing && !swinging && !climbing && !atkState ? pointTarget : null;
    animate(rig, dt, {
      swinging,
      zipping,
      swingHand,
      twoHanded,
      swingAge,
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
      hSpeed,
      grounded,
      climbing,
      climbVel,
      wallYaw: Math.round(targetFacing / (Math.PI / 2)) * (Math.PI / 2), // walls are axis-aligned
      grid,
      climbSide: climbing ? vel.x * Math.cos(facing) - vel.z * Math.sin(facing) : 0,
      sprint,
      time,
      point: activePoint,
      attack: atkState,
      jump: jumpState,
      move: moveId,
      moveU,
      charId: skin.wanted,
    });
    skin.update(dt);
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
    });

    // Fade the vertical sky-beacon smoothly: hidden up close (< 12m), bright across rooftops (> 24m)
    if (camera) {
      const dist = camera.position.distanceTo(curPos);
      const beaconVis = THREE.MathUtils.clamp((dist - 12) / 16, 0, 1);
      beacon.visible = beaconVis > 0.02;
      if (beacon.visible) {
        beaconMat.opacity = (0.14 + 0.16 * beaconVis) * (0.88 + Math.sin(time * 4.5) * 0.12);
        const bw = 0.75 + Math.min(2.2, dist * 0.014);
        beacon.scale.set(bw, 1, bw);
      }
      const rp = 1 + Math.sin(time * 5) * 0.08;
      locatorRing.scale.set(rp, rp, 1);
    }

    // Update burst particles (skip GPU upload when idle)
    const brgb = palette.emberRgb;
    let anyBurst = false;
    for (let i = 0; i < N; i++) {
      if (bl[i] <= 0) {
        if (bc[i * 3] !== 0 || bc[i * 3 + 1] !== 0 || bc[i * 3 + 2] !== 0) {
          bc[i * 3] = bc[i * 3 + 1] = bc[i * 3 + 2] = 0;
          anyBurst = true;
        }
        continue;
      }
      anyBurst = true;
      bl[i] -= dt;
      bv[i * 3 + 1] -= 9 * dt;
      bp[i * 3] += bv[i * 3] * dt;
      bp[i * 3 + 1] += bv[i * 3 + 1] * dt;
      bp[i * 3 + 2] += bv[i * 3 + 2] * dt;
      const f = Math.max(0, bl[i] / 0.7);
      bc[i * 3] = f * brgb[0];
      bc[i * 3 + 1] = f * f * brgb[1];
      bc[i * 3 + 2] = f * brgb[2];
    }
    if (anyBurst) {
      burstGeo.attributes.position.needsUpdate = true;
      burstGeo.attributes.color.needsUpdate = true;
    }

    // Update remote ember tether
    if (swinging) {
      extend = Math.min(1, extend + dt / 0.08);
      const flick = 0.85 + Math.sin(time * 40) * 0.15;
      const webThick = getCharacterStyle(skin.wanted).webThick ?? 1.0;
      const thick = 1 + (webThick - 1) * 0.5;
      const primaryHand = rig.gauntlets[swingHand] || rig.gauntlets[1];
      updateStrand(primaryHand, coreGeo, glowGeo, thick, flick, 0);
      coreMat.color.setRGB(
        Math.min(1, palette.ropeCore[0] + tension * 0.15),
        Math.min(1, palette.ropeCore[1] + tension * 0.2),
        Math.min(1, palette.ropeCore[2] + tension * 0.35),
      );
      core.visible = glow.visible = true;
      if (zipping) {
        const offHand = rig.gauntlets[1 - swingHand] || rig.gauntlets[0];
        updateStrand(offHand, core2Geo, glow2Geo, thick * 0.9, flick, 1.8);
        core2.visible = glow2.visible = true;
      } else {
        core2.visible = glow2.visible = false;
      }
      anchorGlow.position.copy(finalAnchor);
      anchorGlow.visible = extend >= 1;
      anchorGlow.scale.setScalar(0.8 + Math.sin(time * 25) * 0.2);
    } else {
      core.visible = glow.visible = core2.visible = glow2.visible = anchorGlow.visible = false;
    }
  }

  function dispose() {
    skin.dispose(); // the skinned model shares geometry/materials with the cached source
    scene.remove(root, core, glow, core2, glow2, anchorGlow, burstPts);
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry?.dispose?.();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose?.());
        else obj.material?.dispose?.();
      }
    });
    coreGeo.dispose();
    glowGeo.dispose();
    core2Geo.dispose();
    glow2Geo.dispose();
    coreMat.dispose();
    glowMat.dispose();
    anchorGeo.dispose();
    anchorMat.dispose();
    burstGeo.dispose();
    burstMat.dispose();
    beaconGeo.dispose();
    beaconMat.dispose();
    ringGeo.dispose();
    ringMat.dispose();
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
    get pointTargetId() { return pointTargetId; },
    pointTarget,
    position: curPos,
    object: root,
    applyState,
    setName,
    setCharacter: (c) => skin.set(c),
    /** World point this hero should glance at, or null. */
    setLook(p) { look = p ? _look.copy(p) : null; },
    get facing() { return facing; },
    get character() { return skin.wanted; },
    update,
    dispose,
  };
}
