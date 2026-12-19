import * as THREE from 'three';
import { getAttack, getCharacterStyle } from './attackData.js';
import { getJumpTrick } from './jumpData.js';
import {
  WEB_SEGMENTS,
  createWebStrand,
  createWebSplatPool,
  createWebMistPool,
  getWebSilkStyle,
} from './webVisuals.js';

// ===========================================================================
// Per-character 3D combat VFX & grounded traversal contact VFX:
//   - Curved 3D melee slash ribbons (core + bloom glow)
//   - Expanding 3D shockwave rings & energy domes (Venom Blast, Web-Cyclone, etc.)
//   - Realistic braided 3D Web Sling & Pull silk strands + silk snare wrap
//   - Pooled character-themed spark/silk/ink/slipstream particle bursts
//   - Pooled matte concrete/asphalt dust & grit particles (NormalBlending)
// Zero per-frame allocations on the hot path.
// ===========================================================================

const WEB_SEGS = WEB_SEGMENTS;
const ARC_SEGS = 22;
const MAX_PARTICLES = 96;
const MAX_DUST = 56;

// Matte urban dust/grit vertex shader (NormalBlending, soft radial puffs + fog)
const DUST_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFogDepth;

  void main() {
    vColor = color;
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((aSize * 300.0) / max(0.8, -mvPos.z), 1.5, 48.0);
  }
`;

const DUST_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFogDepth;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float soft = pow(1.0 - d, 1.65);
    float fogD = 0.0021 * vFogDepth;
    float fogFactor = clamp(1.0 - exp(-fogD * fogD), 0.0, 0.9);
    vec3 col = mix(vColor, vec3(0.055, 0.068, 0.115), fogFactor);
    gl_FragColor = vec4(col, soft * vAlpha * (1.0 - fogFactor * 0.45));
  }
`;

// Matte concrete / asphalt palette (strictly below bloom threshold)
const DUST_COLORS = [
  [0.54, 0.52, 0.49], // pale concrete dust
  [0.45, 0.45, 0.46], // mid sidewalk dust
  [0.37, 0.36, 0.35], // weathered stone dust
  [0.27, 0.27, 0.29], // dark asphalt grit
];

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

  // ---- Realistic Web Sling & Pull strands (multi-filament braided spider silk)
  const webStrands = [
    createWebStrand(scene, { segs: WEB_SEGS, withRoots: true }),
    createWebStrand(scene, { segs: WEB_SEGS, withRoots: true }),
  ];
  const pullSplats = createWebSplatPool(scene, 3);
  const pullMist = createWebMistPool(scene, 48);

  // Realistic 3D silk snare wrap around the pulled target (crisscrossed matte-sheen silk bands)
  const snareGroup = new THREE.Group();
  const snareBandGeo = new THREE.TorusGeometry(0.32, 0.022, 6, 22);
  const snareMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f6,
    roughness: 0.42,
    metalness: 0.02,
    transparent: true,
    opacity: 0.9,
  });
  const snareBands = [
    new THREE.Mesh(snareBandGeo, snareMat),
    new THREE.Mesh(snareBandGeo, snareMat),
    new THREE.Mesh(snareBandGeo, snareMat),
  ];
  snareBands[0].rotation.set(0.35, 0.2, 0.1);
  snareBands[1].rotation.set(1.45, -0.5, 0.6);
  snareBands[2].rotation.set(-0.85, 0.9, -0.4);
  snareBands[1].scale.setScalar(0.92);
  snareBands[2].scale.setScalar(1.06);
  snareGroup.add(snareBands[0], snareBands[1], snareBands[2]);
  snareGroup.visible = false;
  scene.add(snareGroup);

  // ---- Pooled impact / combat / slipstream particles
  const pPos = new Float32Array(MAX_PARTICLES * 3);
  const pCol = new Float32Array(MAX_PARTICLES * 3);
  const pVel = new Float32Array(MAX_PARTICLES * 3);
  const pLife = new Float32Array(MAX_PARTICLES);
  const pMax = new Float32Array(MAX_PARTICLES);
  const pRgb = new Float32Array(MAX_PARTICLES * 3);
  const pGrav = new Float32Array(MAX_PARTICLES);
  const pDrag = new Float32Array(MAX_PARTICLES);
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

  // ---- Pooled matte concrete / asphalt dust & grit particles (NormalBlending)
  const dPos = new Float32Array(MAX_DUST * 3);
  const dCol = new Float32Array(MAX_DUST * 3);
  const dVel = new Float32Array(MAX_DUST * 3);
  const dSize = new Float32Array(MAX_DUST);
  const dGrow = new Float32Array(MAX_DUST);
  const dAlpha = new Float32Array(MAX_DUST);
  const dBaseAlpha = new Float32Array(MAX_DUST);
  const dLife = new Float32Array(MAX_DUST);
  const dMax = new Float32Array(MAX_DUST);
  const dDrag = new Float32Array(MAX_DUST);
  const dGrav = new Float32Array(MAX_DUST);
  for (let i = 0; i < MAX_DUST; i++) dPos[i * 3 + 1] = -1000;
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute('color', new THREE.BufferAttribute(dCol, 3).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const dustMat = new THREE.ShaderMaterial({
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const dustPts = new THREE.Points(dustGeo, dustMat);
  dustPts.frustumCulled = false;
  scene.add(dustPts);
  let dCursor = 0;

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
  let lastPullCastKey = '';
  let lastPullLatchKey = '';
  const _nrm = new THREE.Vector3();
  const _tanU = new THREE.Vector3();
  const _tanV = new THREE.Vector3();

  function buildBasis(n) {
    if (Math.abs(n.y) < 0.92) _tanU.set(-n.z, 0, n.x).normalize();
    else _tanU.set(1, 0, 0);
    _tanV.crossVectors(n, _tanU).normalize();
  }

  function spawnDust(ox, oy, oz, vx, vy, vz, size, grow, life, alpha, drag, grav, isGrit) {
    const i = dCursor++ % MAX_DUST;
    dPos[i * 3] = ox;
    dPos[i * 3 + 1] = oy;
    dPos[i * 3 + 2] = oz;
    dVel[i * 3] = vx;
    dVel[i * 3 + 1] = vy;
    dVel[i * 3 + 2] = vz;
    const c = isGrit
      ? DUST_COLORS[3]
      : DUST_COLORS[Math.floor(Math.random() * 3)];
    const tint = 0.88 + Math.random() * 0.2;
    dCol[i * 3] = c[0] * tint;
    dCol[i * 3 + 1] = c[1] * tint;
    dCol[i * 3 + 2] = c[2] * tint;
    dSize[i] = size;
    dGrow[i] = grow;
    dLife[i] = life;
    dMax[i] = life;
    dBaseAlpha[i] = alpha;
    dAlpha[i] = alpha;
    dDrag[i] = drag;
    dGrav[i] = grav;
  }

  function dustBurst(origin, normal = null, strength = 1, kind = 'land') {
    if (!origin) return;
    const s = Math.min(2.0, Math.max(0.2, strength));
    if (kind === 'wall') {
      if (normal) {
        _nrm.copy(normal);
        if (_nrm.lengthSq() < 1e-5) _nrm.set(0, 0, 1);
        else _nrm.normalize();
      } else {
        _nrm.set(0, 0, 1);
      }
      buildBasis(_nrm);
      const count = Math.round(9 + 4 * Math.min(1.4, s));
      for (let k = 0; k < count; k++) {
        const isGrit = k % 3 === 0;
        const ang = Math.random() * Math.PI * 2;
        const spread = (isGrit ? 0.55 : 0.85) + Math.random() * 0.55;
        const sp = (isGrit ? 2.4 + Math.random() * 3.0 : 1.1 + Math.random() * 1.9) * (0.7 + 0.3 * s);
        const cu = Math.cos(ang) * spread;
        const cv = Math.sin(ang) * spread;
        const out = isGrit ? 0.95 + Math.random() * 0.5 : 0.65 + Math.random() * 0.45;
        const vx = (_nrm.x * out + _tanU.x * cu + _tanV.x * cv) * sp;
        const vy = (_nrm.y * out + _tanU.y * cu + _tanV.y * cv) * sp + (isGrit ? 0.25 : 0.45);
        const vz = (_nrm.z * out + _tanU.z * cu + _tanV.z * cv) * sp;
        const jit = (Math.random() - 0.5) * 0.16;
        spawnDust(
          origin.x + _nrm.x * 0.06 + _tanU.x * jit + _tanV.x * jit,
          origin.y + _nrm.y * 0.06 + _tanU.y * jit + _tanV.y * jit,
          origin.z + _nrm.z * 0.06 + _tanU.z * jit + _tanV.z * jit,
          vx, vy, vz,
          isGrit ? (0.045 + Math.random() * 0.045) : (0.18 + Math.random() * 0.18) * (0.8 + 0.25 * s),
          isGrit ? 0.02 : 0.48,
          isGrit ? (0.28 + Math.random() * 0.22) : (0.34 + Math.random() * 0.26),
          isGrit ? 0.62 : 0.32 * Math.min(1.2, 0.7 + 0.3 * s),
          isGrit ? 1.8 : 4.2,
          isGrit ? 9.5 : 0.6,
          isGrit,
        );
      }
      return;
    }

    if (kind === 'roll') {
      const hasDir = normal && (normal.x * normal.x + normal.z * normal.z) > 0.04;
      if (hasDir) {
        _nrm.set(normal.x, 0, normal.z).normalize();
      } else {
        _nrm.set(0, 1, 0);
      }
      buildBasis(_nrm);
      const count = Math.round(7 + 4 * Math.min(1.3, s));
      for (let k = 0; k < count; k++) {
        const isGrit = k % 3 === 0;
        const sp = (isGrit ? 2.1 + Math.random() * 2.4 : 1.1 + Math.random() * 1.5) * (0.7 + 0.3 * s);
        let vx, vy, vz;
        if (hasDir) {
          const lat = (Math.random() - 0.5) * 1.1;
          vx = _nrm.x * sp + _tanU.x * lat * sp * 0.45;
          vz = _nrm.z * sp + _tanU.z * lat * sp * 0.45;
          vy = (isGrit ? 0.9 + Math.random() * 1.1 : 0.4 + Math.random() * 0.65) * (0.75 + 0.25 * s);
        } else {
          const ang = Math.random() * Math.PI * 2;
          vx = Math.cos(ang) * sp;
          vz = Math.sin(ang) * sp;
          vy = isGrit ? 0.8 + Math.random() * 0.9 : 0.35 + Math.random() * 0.5;
        }
        spawnDust(
          origin.x + (Math.random() - 0.5) * 0.36,
          origin.y + 0.06 + Math.random() * 0.08,
          origin.z + (Math.random() - 0.5) * 0.36,
          vx, vy, vz,
          isGrit ? (0.04 + Math.random() * 0.04) : (0.16 + Math.random() * 0.16) * (0.8 + 0.22 * s),
          isGrit ? 0.01 : 0.44,
          isGrit ? (0.24 + Math.random() * 0.18) : (0.30 + Math.random() * 0.22),
          isGrit ? 0.58 : 0.29 * Math.min(1.2, 0.7 + 0.3 * s),
          isGrit ? 2.1 : 3.8,
          isGrit ? 8.5 : 0.45,
          isGrit,
        );
      }
      return;
    }

    if (kind === 'skid') {
      const count = Math.max(2, Math.min(4, Math.round(2 + s)));
      const hasDir = normal && (normal.x * normal.x + normal.z * normal.z) > 0.04;
      if (hasDir) {
        _nrm.set(normal.x, 0, normal.z).normalize();
      }
      for (let k = 0; k < count; k++) {
        const isGrit = k === 0;
        const ang = Math.random() * Math.PI * 2;
        const sp = isGrit ? (1.6 + Math.random() * 1.8) : (0.55 + Math.random() * 0.95);
        const vx = hasDir ? _nrm.x * sp + (Math.random() - 0.5) * 0.9 : Math.cos(ang) * sp;
        const vz = hasDir ? _nrm.z * sp + (Math.random() - 0.5) * 0.9 : Math.sin(ang) * sp;
        const vy = isGrit ? (0.5 + Math.random() * 0.75) : (0.22 + Math.random() * 0.32);
        spawnDust(
          origin.x + (Math.random() - 0.5) * 0.24,
          origin.y + 0.04 + Math.random() * 0.05,
          origin.z + (Math.random() - 0.5) * 0.24,
          vx, vy, vz,
          isGrit ? (0.04 + Math.random() * 0.035) : (0.12 + Math.random() * 0.12),
          isGrit ? 0.0 : 0.32,
          isGrit ? (0.18 + Math.random() * 0.14) : (0.24 + Math.random() * 0.14),
          isGrit ? 0.56 : 0.24 * Math.min(1.25, 0.75 + 0.25 * s),
          isGrit ? 2.4 : 4.6,
          isGrit ? 9.0 : 0.4,
          isGrit,
        );
      }
      return;
    }

    // Default: 'land' radial ground dust/grit ring puff expanding outward along the floor
    if (normal) {
      _nrm.copy(normal);
      if (_nrm.lengthSq() < 1e-5) _nrm.set(0, 1, 0);
      else _nrm.normalize();
    } else {
      _nrm.set(0, 1, 0);
    }
    buildBasis(_nrm);
    const count = Math.round(12 + 6 * Math.min(1.5, s));
    for (let k = 0; k < count; k++) {
      const isGrit = k % 4 === 0;
      const ang = (k / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const sp = (isGrit ? 2.8 + Math.random() * 2.6 : 1.7 + Math.random() * 2.2) * (0.65 + 0.42 * s);
      const cu = Math.cos(ang);
      const cv = Math.sin(ang);
      const lift = isGrit ? (1.1 + Math.random() * 1.4) : (0.35 + Math.random() * 0.55) * (0.7 + 0.3 * s);
      const ox = origin.x + (_tanU.x * cu + _tanV.x * cv) * 0.22 + _nrm.x * 0.05;
      const oy = origin.y + (_tanU.y * cu + _tanV.y * cv) * 0.22 + _nrm.y * 0.05;
      const oz = origin.z + (_tanU.z * cu + _tanV.z * cv) * 0.22 + _nrm.z * 0.05;
      const vx = (_tanU.x * cu + _tanV.x * cv) * sp + _nrm.x * lift;
      const vy = (_tanU.y * cu + _tanV.y * cv) * sp + _nrm.y * lift;
      const vz = (_tanU.z * cu + _tanV.z * cv) * sp + _nrm.z * lift;
      spawnDust(
        ox, oy, oz, vx, vy, vz,
        isGrit ? (0.045 + Math.random() * 0.045) : (0.20 + Math.random() * 0.20) * (0.78 + 0.28 * s),
        isGrit ? 0.01 : 0.52,
        isGrit ? (0.28 + Math.random() * 0.22) : (0.38 + Math.random() * 0.28),
        isGrit ? 0.65 : 0.34 * Math.min(1.25, 0.72 + 0.3 * s),
        isGrit ? 1.7 : 3.9,
        isGrit ? 10.5 : 0.5,
        isGrit,
      );
    }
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
      pGrav[i] = 11;
      pDrag[i] = 0;
      const col = (k & 1) ? st.particleAltRgb : st.particleRgb;
      pRgb[i * 3] = col[0];
      pRgb[i * 3 + 1] = col[1];
      pRgb[i * 3 + 2] = col[2];
    }
  }

  function slipstreamBurst(origin, vel, charId, strength = 1) {
    if (!origin) return;
    const st = getCharacterStyle(charId);
    const s = Math.min(1.8, Math.max(0.3, strength));
    // Trail direction is -vel (or fallback straight down if stationary)
    if (vel) {
      _dir.copy(vel);
      if (_dir.lengthSq() < 1e-4) _dir.set(0, 1, 0);
      else _dir.normalize();
    } else {
      _dir.set(0, 1, 0);
    }
    _dir.negate();
    buildBasis(_dir);

    const count = Math.min(18, Math.max(12, Math.round(11 + 5 * Math.min(1.4, s))));
    const baseSp = 3.2 + 3.0 * Math.min(1.3, s);
    for (let k = 0; k < count; k++) {
      const i = pCursor++ % MAX_PARTICLES;
      const ang = (k / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const rad = 0.16 + Math.random() * 0.42;
      const cu = Math.cos(ang);
      const cv = Math.sin(ang);
      pPos[i * 3] = origin.x + (_tanU.x * cu + _tanV.x * cv) * rad + _dir.x * (Math.random() * 0.25);
      pPos[i * 3 + 1] = origin.y + (_tanU.y * cu + _tanV.y * cv) * rad + _dir.y * (Math.random() * 0.25);
      pPos[i * 3 + 2] = origin.z + (_tanU.z * cu + _tanV.z * cv) * rad + _dir.z * (Math.random() * 0.25);

      const trailSp = baseSp * (0.55 + Math.random() * 0.75);
      const flare = (0.35 + Math.random() * 0.55) * (0.8 + 0.2 * s);
      pVel[i * 3] = _dir.x * trailSp + (_tanU.x * cu + _tanV.x * cv) * flare;
      pVel[i * 3 + 1] = _dir.y * trailSp + (_tanU.y * cu + _tanV.y * cv) * flare;
      pVel[i * 3 + 2] = _dir.z * trailSp + (_tanU.z * cu + _tanV.z * cv) * flare;

      const life = 0.16 + Math.random() * 0.14;
      pLife[i] = life;
      pMax[i] = life;
      pGrav[i] = 1.6;
      pDrag[i] = 4.2;

      // Blend character tint toward crisp silk/air white so it reads as kinetic air, not sparks
      const src = (k & 1) ? st.particleAltRgb : st.particleRgb;
      const mixW = (k % 3 === 0) ? 0.65 : 0.35;
      pRgb[i * 3] = (src[0] * (1 - mixW) + 0.92 * mixW) * 0.85;
      pRgb[i * 3 + 1] = (src[1] * (1 - mixW) + 0.94 * mixW) * 0.85;
      pRgb[i * 3 + 2] = (src[2] * (1 - mixW) + 0.98 * mixW) * 0.85;
    }

    if (strength >= 0.9) {
      triggerShockwave(origin, charId, 2.0 + Math.min(0.8, (strength - 0.9) * 1.1), 0.24, false);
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
    } else if (kind === 'chain' || kind === 'boost') {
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
      webStrands[slot].setVisible(false);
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
        // Gwen: delicate twin helical silk strands tightening cleanly on yank
        const twist = t * 12 - elapsed * 18 + sideSign * Math.PI;
        const amp = (pulling ? 0.035 : 0.13) * env;
        _p.addScaledVector(_side, Math.cos(twist) * amp);
        _p.addScaledVector(_up, Math.sin(twist) * amp);
      } else {
        // Pressurized whip wave on cast, crisp taut elastic cable vibration on yank
        const wave = pulling
          ? Math.sin(t * 22 + elapsed * 58) * 0.022 * env * (1.0 - Math.min(1, (u - pullPeak) * 2.5))
          : Math.sin(t * 11 - u * 30) * 0.14 * env;
        _p.addScaledVector(_side, wave + sideSign * 0.035 * env);
        _p.addScaledVector(_up, -0.09 * env * (1 - tension));
      }
      webPath[i].copy(_p);
    }

    _nrm.copy(_dir).negate();
    webStrands[slot].update({
      pts: webPath,
      length: Math.max(0.3, len * castFrac),
      extend: castFrac,
      tension,
      sheenBoost: tension * 0.4,
      opacity: pullFade > 0.02 ? 0.95 * pullFade : 0,
      time: elapsed,
      charId: style.id,
      anchorNormal: _nrm,
      seed: slot * 2.7 + 0.5,
      wispScale: style.webSpiral ? 1.3 : 1.0,
    });
  }

  function update(dt, { rootPos, facing, gauntlets, attack, jump, charId }) {
    elapsed += dt;
    pullSplats.update(dt);
    pullMist.update(dt);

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
      const drag = pDrag[i];
      if (drag > 0) {
        const damp = Math.exp(-drag * dt);
        pVel[i * 3] *= damp;
        pVel[i * 3 + 1] *= damp;
        pVel[i * 3 + 2] *= damp;
      }
      pVel[i * 3 + 1] -= pGrav[i] * dt;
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

    // 1b. Dust / grit pool simulation (NormalBlending matte urban dust)
    let anyDust = false;
    for (let i = 0; i < MAX_DUST; i++) {
      if (dLife[i] <= 0) {
        if (dAlpha[i] !== 0) {
          dAlpha[i] = 0;
          dPos[i * 3 + 1] = -1000;
          anyDust = true;
        }
        continue;
      }
      anyDust = true;
      dLife[i] -= dt;
      if (dLife[i] <= 0) {
        dAlpha[i] = 0;
        dPos[i * 3 + 1] = -1000;
        continue;
      }
      const damp = Math.exp(-dDrag[i] * dt);
      dVel[i * 3] *= damp;
      dVel[i * 3 + 1] = dVel[i * 3 + 1] * damp - dGrav[i] * dt;
      dVel[i * 3 + 2] *= damp;
      dPos[i * 3] += dVel[i * 3] * dt;
      dPos[i * 3 + 1] += dVel[i * 3 + 1] * dt;
      dPos[i * 3 + 2] += dVel[i * 3 + 2] * dt;
      dSize[i] += dGrow[i] * dt;
      const f = Math.max(0, dLife[i] / (dMax[i] || 0.3));
      dAlpha[i] = dBaseAlpha[i] * f * f;
    }
    if (anyDust) {
      dustGeo.attributes.position.needsUpdate = true;
      dustGeo.attributes.color.needsUpdate = true;
      dustGeo.attributes.aSize.needsUpdate = true;
      dustGeo.attributes.aAlpha.needsUpdate = true;
    }

    // 2. Active attack VFX
    const atkSpec = attack ? getAttack(attack.id) : null;
    const style = getCharacterStyle(atkSpec?.char ?? charId);

    // Hide strands/snare by default
    webStrands[0].setVisible(false);
    webStrands[1].setVisible(false);
    snareGroup.visible = false;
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
          const cnt = atkSpec.kind === 'special' ? 42 : (atkSpec.isFinisher || atkSpec.kind === 'pull_chain') ? 28 : 18;
          const spd = atkSpec.kind === 'special' ? 12 : atkSpec.isFinisher ? 9 : 7;
          burst(burstPos, style.id, cnt, spd, 3);
        }
      }

      // ---- Web Sling & Pull strands (realistic braided spider silk)
      if (atkSpec.kind === 'pull' && attack.target && gauntlets) {
        const pullPeak = atkSpec.pullPeak ?? 0.42;
        const pullKey = `${attack.id}:${attack.seq ?? 0}`;
        if (lastPullCastKey !== pullKey) {
          lastPullCastKey = pullKey;
          const emitFrom = (hObj) => {
            if (!hObj) return;
            hObj.getWorldPosition(_start);
            _dir.subVectors(attack.target, _start);
            pullMist.emitMuzzle(_start, _dir, null, 10);
          };
          if (style.webDual) {
            emitFrom(gauntlets[0]);
            emitFrom(gauntlets[1]);
          } else {
            emitFrom(gauntlets[1]);
          }
        }
        if (style.webDual) {
          renderWebStrand(0, gauntlets[0], attack.target, style, u, pullPeak, -1);
          renderWebStrand(1, gauntlets[1], attack.target, style, u, pullPeak, 1);
        } else {
          renderWebStrand(0, gauntlets[1], attack.target, style, u, pullPeak, 0);
        }
        const castFrac = Math.min(1, u / Math.max(0.08, pullPeak * 0.65));
        if (castFrac >= 0.95 && lastPullLatchKey !== pullKey) {
          lastPullLatchKey = pullKey;
          _nrm.subVectors(rootPos, attack.target).normalize();
          pullSplats.spawn(attack.target, _nrm, { charId: style.id, scale: 0.95, life: 1.6, pinned: false });
          pullMist.emitImpact(attack.target, _nrm, 12);
        }
        if (castFrac >= 0.9 && u < 0.88) {
          const silk = getWebSilkStyle(style.id);
          snareGroup.visible = true;
          snareGroup.position.copy(attack.target);
          const tighten = Math.min(1, (u - pullPeak * 0.6) / 0.2);
          const s = 1.15 - tighten * 0.25;
          snareGroup.scale.setScalar(s);
          snareGroup.rotation.y = facing;
          snareMat.color.setRGB(silk.baseColor[0], silk.baseColor[1], silk.baseColor[2]);
          snareMat.opacity = Math.min(0.92, (0.88 - u) * 3.8);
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
    scene.remove(slashRoot, shockRingA, shockRingB, domeMesh, snareGroup, pPts, dustPts);
    webStrands[0].dispose();
    webStrands[1].dispose();
    pullSplats.dispose();
    pullMist.dispose();
    arcGeo.dispose(); slashMatA.dispose(); slashMatB.dispose();
    ringGeo.dispose(); ringMatA.dispose(); ringMatB.dispose();
    domeGeo.dispose(); domeMat.dispose();
    snareBandGeo.dispose(); snareMat.dispose();
    pGeo.dispose(); pMat.dispose();
    dustGeo.dispose(); dustMat.dispose();
  }

  return { update, burst, dustBurst, slipstreamBurst, triggerShockwave, jumpBurst, dispose };
}
