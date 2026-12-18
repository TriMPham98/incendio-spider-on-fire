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

const _v = new THREE.Vector3();
export function animate(rig, dt, s) {
  const { armL, armR, legL, legR, torso, hips, head } = rig;
  const moving = s.hSpeed > 0.5;
  const amp = Math.min(s.hSpeed / 12, 1);
  rig._phase = (rig._phase ?? 0) + dt * (s.climbing ? 5 + Math.abs(s.climbVel) * 1.5 : 6 + s.hSpeed * 0.9);
  const sw = Math.sin(rig._phase);

  let lLeg = 0, rLeg = 0, lKnee = 0, rKnee = 0, lArm = 0, rArm = 0, lFore = 0, rFore = 0;
  let lean = 0, bob = 0, armSplay = 0;

  if (s.flip > 0) { // tucked release flip
    lArm = -0.9; rArm = -0.9; armSplay = 0.1; lFore = -1.6; rFore = -1.6;
    lLeg = -1.5; rLeg = -1.5; lKnee = 2.1; rKnee = 2.1;
    lean = 0.5;
  } else if (s.swinging) {
    lArm = 0.7; rArm = -2.9; armSplay = 0.15;
    lFore = -0.3; rFore = -0.1;
    lLeg = -0.9; rLeg = 0.4; lKnee = 1.5; rKnee = 0.9;
    lean = 0.1;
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
    bob = Math.abs(Math.cos(rig._phase)) * 0.06 * (1 + amp);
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

  // body pitch about the body centre (swinging: hang from the hands, lean into the arc)
  const g = rig.group;
  g.rotation.x = damp(g.rotation.x - rig._flipPrev, s.tilt, dt, 10) + s.flip;
  rig._flipPrev = s.flip;
  _v.set(0, 1, 0).applyEuler(g.rotation);
  g.position.set(-_v.x, 1 - _v.y, -_v.z);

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
