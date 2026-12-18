import * as THREE from 'three';

export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
}

// ===========================================================================
// Hero model: soot-black suit, ember-orange emissive seams, amber visor strip.
// ===========================================================================
export function buildHero(palette = null) {
  const suit = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.65, metalness: 0.2 });
  const armor = new THREE.MeshStandardMaterial({ color: 0x24262d, roughness: 0.5, metalness: 0.4 });
  const ember = new THREE.MeshStandardMaterial({
    color: palette?.seam ?? 0xff5a00,
    emissive: palette?.seamEmissive ?? 0xff4a00,
    emissiveIntensity: 2.0,
    roughness: 0.4,
  });
  const amber = new THREE.MeshStandardMaterial({
    color: palette?.visor ?? 0xffb020,
    emissive: palette?.visorEmissive ?? 0xffa010,
    emissiveIntensity: 2.6,
    roughness: 0.3,
  });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.18, metalness: 0.6 });

  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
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
    _flipPrev: 0,
    _phase: 0,
    group, hips, torso, head, armL, armR, legL, legR,
    gauntlets: [armL.gauntlet, armR.gauntlet],
    glowMats: [ember, amber],
  };
}

export function applyHeroPalette(rig, palette) {
  if (!rig || !palette) return;
  rig.glowMats[0].color.setHex(palette.seam);
  rig.glowMats[0].emissive.setHex(palette.seamEmissive);
  rig.glowMats[1].color.setHex(palette.visor);
  rig.glowMats[1].emissive.setHex(palette.visorEmissive);
}

const damp = (cur, target, dt, rate = 14) => cur + (target - cur) * (1 - Math.exp(-dt * rate));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const TAU = Math.PI * 2;

// Second-order spring per joint (state lives on the rig). Low stiffness + under-damping
// gives follow-through and overshoot (limbs trail, then settle); high stiffness tracks
// cycle-driven poses tightly. `wrap` keeps angle springs on the short way round.
function spring(rig, key, target, dt, w, z, wrap = false) {
  let st = rig._sp[key];
  if (!st) st = rig._sp[key] = [target, 0];
  if (wrap) {
    while (st[0] - target > Math.PI) st[0] -= TAU;
    while (st[0] - target < -Math.PI) st[0] += TAU;
  }
  const n = dt > 1 / 60 ? Math.min(4, Math.ceil(dt * 60)) : 1;
  const h = dt / n;
  let x = st[0], v = st[1];
  for (let i = 0; i < n; i++) {
    v += (w * w * (target - x) - 2 * z * w * v) * h;
    x += v * h;
  }
  st[0] = x; st[1] = v;
  return x;
}

// swing poses, blended by where the hero is in the arc
// [lLeg, rLeg, lKnee, rKnee, freeArm, freeArmZ, freeFore, lean]
const POSE_DANGLE = [0.1, -0.15, 0.25, 0.45, 0.1, -0.15, -0.3, 0.05];
const POSE_DOWN = [0.35, 0.55, 0.35, 0.9, 0.55, -0.35, -0.2, 0.2];      // legs trail, chest leads
const POSE_BOTTOM = [-0.55, -0.15, 0.35, 0.75, -0.2, -0.25, -0.4, -0.05]; // legs whip through
const POSE_UP = [-1.35, -0.85, 1.9, 1.5, -1.7, -0.3, -0.5, 0.3];          // tuck, reach for the next line
const _pose = [0, 0, 0, 0, 0, 0, 0, 0];

const _v = new THREE.Vector3();
/**
 * Procedural pose for the box rig (and, through characterRig.js, the skinned heroes).
 * s: { swinging, zipping, flip, tilt, hSpeed, vy, grounded, climbing, climbVel, sprint,
 *      time, tension, anchor (world Vector3 of the rope pivot while swinging) }
 */
export function animate(rig, dt, s) {
  const { armL, armR, legL, legR, torso, hips, head } = rig;
  const g = rig.group;
  rig._sp ??= {};
  const vy = s.vy ?? 0;
  const moving = s.hSpeed > 0.5;
  const amp = Math.min(s.hSpeed / 12, 1);
  rig._phase = (rig._phase ?? 0) + dt * (s.climbing ? 5 + Math.abs(s.climbVel) * 1.5 : 6 + s.hSpeed * 0.9);
  const sw = Math.sin(rig._phase);

  // landing absorb: knees and hips soak up a hard touchdown
  const airborneBefore = rig._wasGrounded === false;
  if (s.grounded && airborneBefore && !s.climbing && !s.swinging) {
    const hit = clamp((-(rig._prevVy ?? 0) - 6) / 22, 0, 1);
    if (hit > (rig._land ?? 0)) rig._land = hit;
  }
  rig._wasGrounded = s.grounded;
  rig._prevVy = vy;
  rig._land = (rig._land ?? 0) * Math.exp(-dt * 5);
  const land = rig._land;

  let lLeg = 0, rLeg = 0, lKnee = 0, rKnee = 0, lArm = 0, rArm = 0, lFore = 0, rFore = 0;
  let lArmZ = 0, rArmZ = 0;
  let lean = 0, bob = 0, twist = 0;
  let w = 16, z = 0.85; // limb spring for this mode
  let aim = false;

  if (s.flip > 0) { // tucked release flip
    lArm = -0.9; rArm = -0.9; lArmZ = 0.1; rArmZ = -0.1; lFore = -1.6; rFore = -1.6;
    lLeg = -1.5; rLeg = -1.5; lKnee = 2.1; rKnee = 2.1;
    lean = 0.5;
    w = 22; z = 0.9;
  } else if (s.swinging) {
    aim = !!s.anchor;
    const tension = s.tension ?? 1;
    rFore = -0.05 - 0.4 * (1 - tension); // the rope arm locks out as the line goes taut
    if (s.zipping) { // streamlined: both hands toward the anchor, legs trailing
      lArm = -2.7; lArmZ = 0.15; lFore = -0.15;
      lLeg = 0.25; rLeg = 0.45; lKnee = 0.25; rKnee = 0.65;
      lean = 0.1;
      w = 12; z = 0.7;
    } else {
      const speed = Math.hypot(s.hSpeed, vy);
      const sp = clamp((speed - 3) / 22, 0, 1);
      rig._arc = damp(rig._arc ?? 0, speed > 1 ? clamp(vy / speed, -1, 1) : 0, dt, 6);
      const a = rig._arc;
      const wd = Math.max(0, -a), wu = Math.max(0, a), wb = 1 - wd - wu;
      for (let i = 0; i < 8; i++) {
        const arcPose = POSE_DOWN[i] * wd + POSE_BOTTOM[i] * wb + POSE_UP[i] * wu;
        _pose[i] = POSE_DANGLE[i] + (arcPose - POSE_DANGLE[i]) * sp;
      }
      // a little life when hanging slowly
      const idle = (1 - sp) * Math.sin(s.time * 1.7);
      lLeg = _pose[0] + idle * 0.12; rLeg = _pose[1] - idle * 0.12;
      lKnee = _pose[2]; rKnee = _pose[3];
      lArm = _pose[4]; lArmZ = _pose[5]; lFore = _pose[6];
      lean = _pose[7];
      twist = 0.15 * sp; // chest opens toward the rope arm
      w = 8.5; z = 0.5; // loose: legs lag and swing through the arc
    }
  } else if (s.climbing) {
    const c = s.climbVel === 0 ? 0 : sw;
    lArm = -2.6 + c * 0.35; rArm = -2.6 - c * 0.35;
    lLeg = -0.5 - c * 0.5; rLeg = -0.5 + c * 0.5;
    lKnee = 0.9 + c * 0.4; rKnee = 0.9 - c * 0.4;
    lFore = 0.2; rFore = 0.2;
    lArmZ = 0.2; rArmZ = -0.2;
    lean = -0.12;
    w = 20; z = 0.85;
  } else if (!s.grounded) {
    // rising: gathered; falling: limbs open for balance, legs reach for the ground
    const fall = clamp(-vy / 22, 0, 1);
    const fl = Math.sin(s.time * 9) * 0.12 * fall;
    lArm = -1.9 + (-0.4) * fall + fl; rArm = -1.3 + (-0.8) * fall - fl;
    lArmZ = 0.4 - 0.95 * fall; rArmZ = -0.4 + 0.95 * fall;
    lFore = -0.4 * fall; rFore = -0.4 * fall;
    lLeg = -0.7 + 0.35 * fall - fl; rLeg = 0.35 - 0.2 * fall + fl;
    lKnee = 1.0 - 0.3 * fall; rKnee = 0.2 + 0.4 * fall;
    lean = 0.1 - 0.05 * fall;
    w = 10; z = 0.6;
  } else if (moving) {
    const a = 0.6 + amp * 0.7;
    lLeg = sw * a; rLeg = -sw * a;
    lKnee = Math.max(0, -sw) * (0.8 + amp * 0.6); rKnee = Math.max(0, sw) * (0.8 + amp * 0.6);
    lArm = -sw * a * 0.9; rArm = sw * a * 0.9;
    lFore = -0.5 - amp * 0.7; rFore = -0.5 - amp * 0.7;
    lean = 0.08 + amp * 0.3;
    bob = Math.abs(Math.cos(rig._phase)) * 0.06 * (1 + amp);
    w = 30; z = 1; // track the gait cycle closely
  } else {
    const br = Math.sin(s.time * 2.2);
    lArm = 0.04 * br; rArm = 0.04 * br; lArmZ = 0.08 + 0.02 * br; rArmZ = -lArmZ;
    lFore = -0.15; rFore = -0.15;
    bob = br * 0.008;
    w = 14; z = 0.9;
  }

  if (land > 0.01 && s.grounded) {
    lLeg -= land * 0.55; rLeg -= land * 0.55;
    lKnee += land * 1.1; rKnee += land * 1.1;
    lArm += land * 0.35; rArm += land * 0.35;
    lean += land * 0.4;
    bob -= land * 0.12;
  }

  // ---- whole-body orientation: pitch (tilt + flip) and roll about the body centre
  let rollT = 0;
  const yaw = g.rotation.y;
  if (dt > 0) {
    let dYaw = yaw - (rig._prevYaw ?? yaw);
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    const yawRate = dYaw / dt;
    if (s.swinging && s.anchor && g.parent) {
      // hang from the hands: tip sideways so the body lines up with the rope
      const p = g.parent.position;
      _v.set(p.x - s.anchor.x, p.y + 1.3 - s.anchor.y, p.z - s.anchor.z).normalize(); // anchor -> hand
      rollT = clamp(Math.asin(clamp(_v.x * Math.cos(yaw) - _v.z * Math.sin(yaw), -1, 1)) * 0.85, -0.9, 0.9);
    } else if (s.grounded && moving && !s.climbing) {
      rollT = clamp(-Math.atan(s.hSpeed * yawRate / 26) * 0.7, -0.35, 0.35); // lean into turns
    } else if (!s.grounded && !s.climbing) {
      rollT = clamp(-Math.atan(s.hSpeed * yawRate / 26) * 0.5, -0.5, 0.5); // bank through air turns
    }
  }
  rig._prevYaw = yaw;
  g.rotation.x = damp(g.rotation.x - rig._flipPrev, s.tilt, dt, 10) + s.flip;
  rig._flipPrev = s.flip;
  g.rotation.z = spring(rig, 'roll', rollT, dt, 9, 0.8);
  _v.set(0, 1, 0).applyEuler(g.rotation);
  g.position.set(-_v.x, 1 - _v.y, -_v.z);

  // ---- trunk
  hips.position.y = 0.95 + bob;
  torso.rotation.x = spring(rig, 'lean', lean, dt, Math.min(w, 14), Math.max(z, 0.7));
  torso.rotation.y = spring(rig, 'twist', twist, dt, 8, 0.8);
  torso.scale.y = 1 + Math.sin(s.time * 2.2) * 0.01;
  // keep the gaze steadier than the body: counter part of the pitch and roll
  head.rotation.x = -torso.rotation.x * 0.5 - (s.swinging ? s.tilt * 0.35 : 0);
  head.rotation.z = -g.rotation.z * 0.4;

  // ---- rope arm: point the shoulder straight at the anchor
  let rArmW = w, rArmZt = z;
  if (aim) {
    torso.updateWorldMatrix(true, false);
    _v.copy(s.anchor);
    torso.worldToLocal(_v).sub(armR.pivot.position).normalize();
    // arm hangs along -y; Euler XYZ applies z first, then x:
    // dir = (sin z, -cos z cos x, -cos z sin x)
    rArmZ = Math.asin(clamp(_v.x, -1, 1));
    rArm = Math.atan2(-_v.z, -_v.y);
    rArmW = 26; rArmZt = 0.9;
  }

  armL.pivot.rotation.x = spring(rig, 'lArm', lArm, dt, w, z, true);
  armR.pivot.rotation.x = spring(rig, 'rArm', rArm, dt, rArmW, rArmZt, true);
  armL.pivot.rotation.z = spring(rig, 'lArmZ', lArmZ, dt, w, z);
  armR.pivot.rotation.z = spring(rig, 'rArmZ', rArmZ, dt, rArmW, rArmZt);
  armL.fore.rotation.x = spring(rig, 'lFore', lFore, dt, w, z);
  armR.fore.rotation.x = spring(rig, 'rFore', rFore, dt, aim ? 20 : w, aim ? 0.9 : z);
  legL.pivot.rotation.x = spring(rig, 'lLeg', lLeg, dt, w, z);
  legR.pivot.rotation.x = spring(rig, 'rLeg', rLeg, dt, w, z);
  legL.shin.rotation.x = Math.max(0, spring(rig, 'lKnee', lKnee, dt, w, z)); // knees never hyperextend
  legR.shin.rotation.x = Math.max(0, spring(rig, 'rKnee', rKnee, dt, w, z));

  const flick = 1.8 + Math.sin(s.time * 17) * 0.25 + Math.sin(s.time * 41) * 0.2;
  rig.glowMats[0].emissiveIntensity = flick;
  rig.glowMats[1].emissiveIntensity = 2.4 + Math.sin(s.time * 3) * 0.2;
}

// ===========================================================================
// Ember particles trailing from the gauntlets (world-space Points).
// ===========================================================================
export function buildEmbers(scene, palette = null) {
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
  let rgb = palette?.emberRgb ?? [1.0, 0.5, 0.0];
  const wp = new THREE.Vector3();
  const MAXLIFE = 0.9;

  return {
    setPalette(nextPalette) {
      if (nextPalette?.emberRgb) rgb = nextPalette.emberRgb;
    },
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
        colors[i * 3] = f * rgb[0];
        colors[i * 3 + 1] = f * f * rgb[1];
        colors[i * 3 + 2] = f * rgb[2];
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
    dispose() {
      scene.remove(pts);
      geo.dispose();
      mat.dispose();
    },
  };
}
