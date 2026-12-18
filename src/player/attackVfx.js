import * as THREE from 'three';
import { getAttack, getCharacterStyle } from './attackData.js';
import { getJumpTrick } from './jumpData.js';

// ===========================================================================
// Per-character 3D combat VFX:
//   - Curved 3D melee slash ribbons (core + bloom glow)
//   - Expanding 3D shockwave rings & energy domes (Venom Blast, Web-Cyclone, etc.)
//   - Animated 3D Web Sling & Pull strands (single/dual, electric/spiral/cable)
//   - Pooled character-themed spark/silk/ink particle bursts
// Zero per-frame allocations on the hot path.
// ===========================================================================

const WEB_SEGS = 20;
const WEB_SIDES = 4;
const ARC_SEGS = 22;
const MAX_PARTICLES = 96;

function createDynamicTubeGeo() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((WEB_SEGS + 1) * WEB_SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const idx = [];
  for (let i = 0; i < WEB_SEGS; i++) {
    for (let k = 0; k < WEB_SIDES; k++) {
      const a = i * WEB_SIDES + k;
      const b = i * WEB_SIDES + ((k + 1) % WEB_SIDES);
      const c = (i + 1) * WEB_SIDES + k;
      const d = (i + 1) * WEB_SIDES + ((k + 1) % WEB_SIDES);
      idx.push(a, c, b, b, c, d);
    }
  }
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}

// Crescent slash ribbon geometry in XZ plane centered around +Z forward
function createSlashRibbonGeo(innerR, outerR, sweepRad) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array((ARC_SEGS + 1) * 2 * 3);
  const idx = [];
  for (let i = 0; i <= ARC_SEGS; i++) {
    const f = i / ARC_SEGS;
    const ang = (f - 0.5) * sweepRad;
    // Taper ribbon width at both ends into razor tips
    const taper = Math.sin(Math.PI * f);
    const r0 = outerR - (outerR - innerR) * taper;
    const r1 = outerR;
    const sx = Math.sin(ang), cz = Math.cos(ang);
    const o = i * 6;
    pos[o] = sx * r0; pos[o + 1] = 0; pos[o + 2] = cz * r0;
    pos[o + 3] = sx * r1; pos[o + 4] = 0; pos[o + 5] = cz * r1;
    if (i < ARC_SEGS) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createAttackVfx(scene) {
  // ---- Slash ribbon pivot (follows character root during attack)
  const slashRoot = new THREE.Group();
  slashRoot.visible = false;
  scene.add(slashRoot);

  const arcGeo = createSlashRibbonGeo(0.55, 1.0, Math.PI * 0.92);
  const slashMatA = new THREE.MeshBasicMaterial({
    color: 0xffd428, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const slashMatB = new THREE.MeshBasicMaterial({
    color: 0x3ef0ff, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const slashA = new THREE.Mesh(arcGeo, slashMatA);
  const slashB = new THREE.Mesh(arcGeo, slashMatB);
  slashB.scale.set(0.86, 1, 0.86);
  slashRoot.add(slashA, slashB);

  // ---- Expanding shockwave rings & energy dome (specials + ground slams)
  const ringGeo = new THREE.RingGeometry(0.68, 1.0, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMatA = new THREE.MeshBasicMaterial({
    color: 0xffd428, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const ringMatB = new THREE.MeshBasicMaterial({
    color: 0x3ef0ff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const shockRingA = new THREE.Mesh(ringGeo, ringMatA);
  const shockRingB = new THREE.Mesh(ringGeo, ringMatB);
  shockRingA.visible = shockRingB.visible = false;
  scene.add(shockRingA, shockRingB);

  const domeGeo = new THREE.SphereGeometry(1, 20, 14);
  const domeMat = new THREE.MeshBasicMaterial({
    color: 0xffd428, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.visible = false;
  scene.add(domeMesh);

  // ---- Web Sling & Pull strands (2 strands for dual-hand / spiral styles, 1 thick for Noir)
  const webGeos = [createDynamicTubeGeo(), createDynamicTubeGeo()];
  const webGlowGeos = [createDynamicTubeGeo(), createDynamicTubeGeo()];
  const webCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.95, toneMapped: false, side: THREE.DoubleSide,
  });
  const webGlowMat = new THREE.MeshBasicMaterial({
    color: 0xff5fa2, transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const webMeshes = [
    new THREE.Mesh(webGeos[0], webCoreMat),
    new THREE.Mesh(webGeos[1], webCoreMat),
  ];
  const webGlowMeshes = [
    new THREE.Mesh(webGlowGeos[0], webGlowMat),
    new THREE.Mesh(webGlowGeos[1], webGlowMat),
  ];
  for (let i = 0; i < 2; i++) {
    webMeshes[i].frustumCulled = webGlowMeshes[i].frustumCulled = false;
    webMeshes[i].visible = webGlowMeshes[i].visible = false;
    scene.add(webMeshes[i], webGlowMeshes[i]);
  }

  // Web snare knot at pull target
  const snareGeo = new THREE.IcosahedronGeometry(0.32, 1);
  const snareMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, wireframe: true, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const snareMesh = new THREE.Mesh(snareGeo, snareMat);
  snareMesh.visible = false;
  scene.add(snareMesh);

  // ---- Pooled impact / combat particles
  const pPos = new Float32Array(MAX_PARTICLES * 3);
  const pCol = new Float32Array(MAX_PARTICLES * 3);
  const pVel = new Float32Array(MAX_PARTICLES * 3);
  const pLife = new Float32Array(MAX_PARTICLES);
  const pMax = new Float32Array(MAX_PARTICLES);
  const pRgb = new Float32Array(MAX_PARTICLES * 3);
  for (let i = 0; i < MAX_PARTICLES; i++) pPos[i * 3 + 1] = -1000;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  const pMat = new THREE.PointsMaterial({
    size: 0.28, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  });
  const pPts = new THREE.Points(pGeo, pMat);
  pPts.frustumCulled = false;
  scene.add(pPts);
  let pCursor = 0;

  // Standalone timed impact burst shockwave (for ground slams / hit confirms)
  let pulseAge = 99, pulseDur = 0.35, pulseMaxR = 3.2;
  const pulseOrigin = new THREE.Vector3();
  let pulseDual = false;
  let pulseHexA = 0xffd428;
  let pulseHexB = 0x3ef0ff;
  let pulseBlendA = THREE.AdditiveBlending;
  let pulseBlendB = THREE.AdditiveBlending;

  // Scratch vectors & path buffer
  const webPath = [];
  for (let i = 0; i <= WEB_SEGS; i++) webPath.push(new THREE.Vector3());
  const _start = new THREE.Vector3();
  const _end = new THREE.Vector3();
  const _p = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _side = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _wUp = new THREE.Vector3(0, 1, 0);

  let elapsed = 0;
  let lastBurstKey = '';
  let lastJumpBurstKey = '';

  function writeTube(geo, radius) {
    const arr = geo.attributes.position.array;
    for (let i = 0; i <= WEB_SEGS; i++) {
      const p = webPath[i];
      const a = webPath[i > 0 ? i - 1 : 0];
      const b = webPath[i < WEB_SEGS ? i + 1 : WEB_SEGS];
      let tx = b.x - a.x, ty = b.y - a.y, tz = b.z - a.z;
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      let ux, uy, uz;
      if (Math.abs(ty) < 0.95) { ux = -tz; uy = 0; uz = tx; } else { ux = 0; uy = tz; uz = -ty; }
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      const taper = 0.55 + 0.45 * Math.sin(Math.PI * (i / WEB_SEGS));
      const rad = radius * taper;
      for (let k = 0; k < WEB_SIDES; k++) {
        const ang = (k / WEB_SIDES) * Math.PI * 2 + Math.PI / 4;
        const c = Math.cos(ang) * rad, s = Math.sin(ang) * rad;
        const o = (i * WEB_SIDES + k) * 3;
        arr[o] = p.x + ux * c + vx * s;
        arr[o + 1] = p.y + uy * c + vy * s;
        arr[o + 2] = p.z + uz * c + vz * s;
      }
    }
    geo.attributes.position.needsUpdate = true;
  }

  function burst(origin, charId, count = 20, speed = 7, upward = 2.5) {
    const st = getCharacterStyle(charId);
    for (let k = 0; k < count; k++) {
      const i = pCursor++ % MAX_PARTICLES;
      pPos[i * 3] = origin.x + (Math.random() - 0.5) * 0.25;
      pPos[i * 3 + 1] = origin.y + (Math.random() - 0.5) * 0.25;
      pPos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.25;
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.65;
      const sp = speed * (0.45 + Math.random() * 0.75);
      pVel[i * 3] = Math.cos(theta) * Math.cos(phi) * sp;
      pVel[i * 3 + 1] = Math.sin(phi) * sp + upward;
      pVel[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * sp;
      const life = 0.28 + Math.random() * 0.32;
      pLife[i] = life;
      pMax[i] = life;
      const col = (k & 1) ? st.particleAltRgb : st.particleRgb;
      pRgb[i * 3] = col[0];
      pRgb[i * 3 + 1] = col[1];
      pRgb[i * 3 + 2] = col[2];
    }
  }

  function applyRingColors(hexA, hexB, blendA = THREE.AdditiveBlending, blendB = blendA) {
    ringMatA.color.setHex(hexA);
    ringMatB.color.setHex(hexB);
    if (ringMatA.blending !== blendA) {
      ringMatA.blending = blendA;
      ringMatA.needsUpdate = true;
    }
    if (ringMatB.blending !== blendB) {
      ringMatB.blending = blendB;
      ringMatB.needsUpdate = true;
    }
  }

  function triggerShockwave(origin, charId, maxRadius = 3.5, duration = 0.36, emitParticles = true) {
    const st = getCharacterStyle(charId);
    pulseOrigin.copy(origin);
    pulseAge = 0;
    pulseDur = duration;
    pulseMaxR = maxRadius;
    pulseDual = st.id === 'gwen' || st.id === 'miles' || st.id === 'peter';
    pulseHexA = st.primaryHex;
    pulseHexB = st.secondaryHex;
    pulseBlendA = THREE.AdditiveBlending;
    pulseBlendB = THREE.AdditiveBlending;
    applyRingColors(pulseHexA, pulseHexB, pulseBlendA, pulseBlendB);
    if (emitParticles) burst(origin, charId, 28, 9, 3.5);
  }

  function jumpBurst(origin, charId, kind = 'ground') {
    // Air and chain jumps keep the shockwave ring. No sparks on any jump.
    if (kind === 'air') {
      triggerShockwave(origin, charId, charId === 'gwen' ? 2.6 : 2.9, 0.34, false);
    } else if (kind === 'chain') {
      triggerShockwave(origin, charId, 1.9, 0.24, false);
    } else {
      return;
    }
    if (charId === 'miles') {
      // Suit crimson plus black. Black is not additive or the inner ring vanishes.
      const st = getCharacterStyle('miles');
      pulseHexA = st.accentHex;
      pulseHexB = 0x111114;
      pulseBlendA = THREE.AdditiveBlending;
      pulseBlendB = THREE.NormalBlending;
      applyRingColors(pulseHexA, pulseHexB, pulseBlendA, pulseBlendB);
    }
  }

  function renderWebStrand(slot, handObj, target, style, u, pullPeak, sideSign) {
    handObj.getWorldPosition(_start);
    _end.copy(target);
    _dir.subVectors(_end, _start);
    const len = _dir.length();
    if (len < 0.05) {
      webMeshes[slot].visible = webGlowMeshes[slot].visible = false;
      return;
    }
    _dir.divideScalar(len);
    _side.crossVectors(_dir, _wUp);
    if (_side.lengthSq() < 1e-4) _side.set(1, 0, 0);
    else _side.normalize();
    _up.crossVectors(_side, _dir).normalize();

    const castFrac = Math.min(1, u / Math.max(0.08, pullPeak * 0.65));
    const pulling = u >= pullPeak;
    const pullFade = u > 0.8 ? Math.max(0, 1 - (u - 0.8) / 0.2) : 1;
    const tension = pulling ? Math.min(1, (u - pullPeak) / 0.14) : 0;

    for (let i = 0; i <= WEB_SEGS; i++) {
      const t = i / WEB_SEGS;
      const dist = t * len * castFrac;
      _p.copy(_start).addScaledVector(_dir, dist);
      const env = Math.sin(Math.PI * t);

      if (style.webSpiral) {
        // Gwen: twin helical balletic silk ribbons twisting smoothly
        const twist = t * 14 - elapsed * 24 + sideSign * Math.PI;
        const amp = (pulling ? 0.06 : 0.18) * env;
        _p.addScaledVector(_side, Math.cos(twist) * amp);
        _p.addScaledVector(_up, Math.sin(twist) * amp);
      } else if (style.webElectric) {
        // Miles: sharp bio-electric jagged Venom crackle along the web
        const jag = Math.sin(t * 29 + elapsed * 58 + sideSign * 2.1) * Math.cos(t * 17 - elapsed * 42);
        const amp = (pulling ? 0.14 : 0.22) * env;
        _p.addScaledVector(_side, jag * amp + sideSign * 0.05 * env);
        _p.addScaledVector(_up, Math.cos(t * 23 + elapsed * 47) * amp * 0.7);
      } else {
        // Noir / Incendio: crisp whip wave on cast, taut vibration on yank
        const wave = pulling
          ? Math.sin(t * 22 + elapsed * 55) * 0.035 * env
          : Math.sin(t * 9 - u * 26) * 0.18 * env;
        _p.addScaledVector(_side, wave + sideSign * 0.04 * env);
        _p.addScaledVector(_up, -0.12 * env * (1 - tension));
      }
      webPath[i].copy(_p);
    }

    const thick = style.webThick * (0.65 + 0.35 * pullFade);
    writeTube(webGeos[slot], 0.028 * thick);
    writeTube(webGlowGeos[slot], (0.08 + tension * 0.045) * thick);
    webCoreMat.color.setHex(style.webCoreHex);
    webCoreMat.opacity = 0.92 * pullFade;
    webGlowMat.color.setHex(style.webGlowHex);
    webGlowMat.opacity = (0.42 + tension * 0.35) * pullFade;
    webMeshes[slot].visible = webGlowMeshes[slot].visible = pullFade > 0.02;
  }

  function update(dt, { rootPos, facing, gauntlets, attack, jump, charId }) {
    elapsed += dt;

    // 1. Particle pool simulation (skip GPU upload when empty)
    let anyParticles = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (pLife[i] <= 0) {
        if (pCol[i * 3] !== 0 || pCol[i * 3 + 1] !== 0 || pCol[i * 3 + 2] !== 0) {
          pCol[i * 3] = pCol[i * 3 + 1] = pCol[i * 3 + 2] = 0;
          pPos[i * 3 + 1] = -1000;
          anyParticles = true;
        }
        continue;
      }
      anyParticles = true;
      pLife[i] -= dt;
      pVel[i * 3 + 1] -= 11 * dt;
      pPos[i * 3] += pVel[i * 3] * dt;
      pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
      pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      const f = Math.max(0, pLife[i] / (pMax[i] || 0.3));
      const fade = f * f;
      pCol[i * 3] = pRgb[i * 3] * fade;
      pCol[i * 3 + 1] = pRgb[i * 3 + 1] * fade;
      pCol[i * 3 + 2] = pRgb[i * 3 + 2] * fade;
    }
    if (anyParticles) {
      pGeo.attributes.position.needsUpdate = true;
      pGeo.attributes.color.needsUpdate = true;
    }

    // 2. Active attack VFX
    const atkSpec = attack ? getAttack(attack.id) : null;
    const style = getCharacterStyle(atkSpec?.char ?? charId);

    // Hide strands/snare by default
    webMeshes[0].visible = webMeshes[1].visible = false;
    webGlowMeshes[0].visible = webGlowMeshes[1].visible = false;
    snareMesh.visible = false;
    slashRoot.visible = false;
    domeMesh.visible = false;

    let ringHandledByAttack = false;

    if (atkSpec) {
      const u = Math.min(1, Math.max(0, attack.u ?? 0));
      const hitT = atkSpec.hitTime ?? 0.4;

      // Auto-emit strike burst once when crossing hitTime (works for both local & remote!)
      const bKey = `${attack.id}:${attack.seq ?? 0}`;
      if (u >= hitT && lastBurstKey !== bKey) {
        lastBurstKey = bKey;
        const burstPos = _p.set(
          rootPos.x + Math.sin(facing) * 1.15,
          rootPos.y + (atkSpec.slash?.height ?? 1.2),
          rootPos.z + Math.cos(facing) * 1.15,
        );
        if (atkSpec.kind === 'pull' && attack.target) {
          burst(attack.target, style.id, 24, 8, 3);
        } else {
          burst(burstPos, style.id, atkSpec.kind === 'special' ? 42 : 18, atkSpec.kind === 'special' ? 12 : 7, 3);
        }
      }

      // ---- Web Sling & Pull strands
      if (atkSpec.kind === 'pull' && attack.target && gauntlets) {
        const pullPeak = atkSpec.pullPeak ?? 0.42;
        if (style.webDual) {
          renderWebStrand(0, gauntlets[0], attack.target, style, u, pullPeak, -1);
          renderWebStrand(1, gauntlets[1], attack.target, style, u, pullPeak, 1);
        } else {
          renderWebStrand(0, gauntlets[1], attack.target, style, u, pullPeak, 0);
        }
        const castFrac = Math.min(1, u / Math.max(0.08, pullPeak * 0.65));
        if (castFrac >= 0.9 && u < 0.88) {
          snareMesh.visible = true;
          snareMesh.position.copy(attack.target);
          snareMesh.rotation.y = elapsed * 8;
          snareMesh.rotation.x = elapsed * 5;
          const s = 0.8 + Math.sin(elapsed * 32) * 0.18;
          snareMesh.scale.setScalar(s);
          snareMat.color.setHex(style.primaryHex);
          snareMat.opacity = Math.min(0.9, (0.88 - u) * 3.5);
        }
      }

      // ---- 3D Melee slash ribbons, rings, domes
      const sl = atkSpec.slash;
      if (sl) {
        const winStart = Math.max(0, hitT - 0.14);
        const winEnd = Math.min(1, hitT + 0.34);
        if (u >= winStart && u <= winEnd) {
          const f = (u - winStart) / Math.max(0.01, winEnd - winStart);
          const alpha = Math.sin(Math.PI * f);

          if (sl.type === 'arc' || sl.type === 'cross') {
            slashRoot.visible = true;
            slashRoot.position.set(rootPos.x, rootPos.y + (sl.height ?? 1.25), rootPos.z);
            slashRoot.rotation.set(0, facing, 0);
            const r = (sl.radius ?? 1.6) * (0.78 + 0.32 * f);
            slashA.scale.setScalar(r);
            slashA.rotation.set(sl.tiltX ?? 0, (f - 0.5) * (sl.sweep ?? 1.8), sl.tiltZ ?? 0);
            slashMatA.color.setHex(style.primaryHex);
            slashMatA.opacity = alpha * 0.92;

            slashB.visible = true;
            if (sl.type === 'cross') {
              slashB.scale.setScalar(r * 0.95);
              slashB.rotation.set(-(sl.tiltX ?? 0.35), -(f - 0.5) * 2.2, -(sl.tiltZ ?? 0.45));
            } else {
              slashB.scale.setScalar(r * 0.84);
              slashB.rotation.set((sl.tiltX ?? 0) + (sl.dual ? 0.32 : 0.06), (f - 0.5) * (sl.sweep ?? 1.8) - 0.25, (sl.tiltZ ?? 0) - (sl.dual ? 0.35 : 0.05));
            }
            slashMatB.color.setHex(style.secondaryHex === 0x262830 ? style.accentHex : style.secondaryHex);
            slashMatB.opacity = alpha * 0.72;
          }

          if (sl.type === 'ring' || sl.type === 'sphere' || sl.type === 'cross') {
            ringHandledByAttack = true;
            const r = 0.5 + (sl.radius ?? 4.0) * Math.pow(f, 0.65);
            shockRingA.visible = true;
            shockRingA.position.set(rootPos.x, rootPos.y + (sl.height ?? 1.0), rootPos.z);
            shockRingA.scale.setScalar(r);
            shockRingA.rotation.set(sl.dual ? 0.28 * Math.sin(f * Math.PI) : 0, elapsed * 5, sl.dual ? 0.22 : 0);
            applyRingColors(
              style.primaryHex,
              style.secondaryHex === 0x262830 ? style.accentHex : style.secondaryHex,
            );
            ringMatA.opacity = alpha * 0.85;

            shockRingB.visible = true;
            shockRingB.position.set(rootPos.x, rootPos.y + (sl.height ?? 1.0) + 0.12, rootPos.z);
            shockRingB.scale.setScalar(r * 0.78);
            shockRingB.rotation.set(sl.dual ? -0.35 : 0, -elapsed * 7, sl.dual ? -0.28 : 0);
            ringMatB.opacity = alpha * 0.68;

            if (sl.type === 'sphere') {
              domeMesh.visible = true;
              domeMesh.position.set(rootPos.x, rootPos.y + (sl.height ?? 1.15), rootPos.z);
              const dr = 0.6 + (sl.radius ?? 4.6) * 0.62 * Math.pow(f, 0.55);
              domeMesh.scale.setScalar(dr);
              domeMat.color.setHex(style.primaryHex);
              domeMat.opacity = alpha * 0.34;
            }
          }
        }
      }
    } else {
      lastBurstKey = '';
    }

    // 2b. Active jump trick VFX (shockwave ring on remote air/chain trick start; no particles)
    const jumpSpec = jump ? getJumpTrick(jump.id) : null;
    if (jumpSpec) {
      const jKey = `${jump.id}:${jump.seq ?? 0}`;
      if (jKey !== lastJumpBurstKey) {
        lastJumpBurstKey = jKey;
        if (jump.remote) {
          _p.set(rootPos.x, rootPos.y + 0.25, rootPos.z);
          jumpBurst(_p, jumpSpec.char ?? charId, jumpSpec.kind);
        }
      }
    } else {
      lastJumpBurstKey = '';
    }

    // 3. Standalone ground-slam / hit shockwave pulse
    if (!ringHandledByAttack) {
      if (pulseAge < pulseDur) {
        pulseAge += dt;
        const f = Math.min(1, pulseAge / pulseDur);
        const alpha = (1 - f) * (1 - f);
        applyRingColors(pulseHexA, pulseHexB, pulseBlendA, pulseBlendB);
        const r = 0.4 + pulseMaxR * Math.pow(f, 0.55);
        shockRingA.visible = true;
        shockRingA.position.copy(pulseOrigin);
        shockRingA.rotation.set(0, 0, 0);
        shockRingA.scale.setScalar(r);
        ringMatA.opacity = alpha * 0.85;

        shockRingB.visible = pulseDual;
        if (pulseDual) {
          shockRingB.position.set(pulseOrigin.x, pulseOrigin.y + 0.14, pulseOrigin.z);
          shockRingB.rotation.set(0, elapsed * 4, 0);
          shockRingB.scale.setScalar(r * 0.75);
          ringMatB.opacity = alpha * 0.65;
        }
      } else {
        shockRingA.visible = shockRingB.visible = false;
      }
    }
  }

  function dispose() {
    scene.remove(slashRoot, shockRingA, shockRingB, domeMesh, snareMesh, pPts);
    for (let i = 0; i < 2; i++) {
      scene.remove(webMeshes[i], webGlowMeshes[i]);
      webGeos[i].dispose();
      webGlowGeos[i].dispose();
    }
    arcGeo.dispose(); slashMatA.dispose(); slashMatB.dispose();
    ringGeo.dispose(); ringMatA.dispose(); ringMatB.dispose();
    domeGeo.dispose(); domeMat.dispose();
    snareGeo.dispose(); snareMat.dispose();
    webCoreMat.dispose(); webGlowMat.dispose();
    pGeo.dispose(); pMat.dispose();
  }

  return { update, burst, triggerShockwave, jumpBurst, dispose };
}
