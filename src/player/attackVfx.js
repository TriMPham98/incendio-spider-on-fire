import * as THREE from 'three';
import { getAttack, getCharacterStyle } from './attackData.js';
import { getJumpTrick } from './jumpData.js';
import { createEnergyVfx } from './energyVfx.js';
import {
  WEB_SEGMENTS,
  createWebStrand,
  createWebSplatPool,
  createWebMistPool,
  createDetachedWebPool,
  getWebSilkStyle,
  queryPolylineBoxes,
  clampDisplacementAgainstBoxes,
} from './webVisuals.js';

// ===========================================================================
// Per-character 3D combat VFX & grounded traversal contact VFX:
//   - Animated per-hero slash trails, spin bands, ground waves, jump plumes and
//     impact flashes (energyVfx.js). Only slams, spins and area specials get a ring.
//   - Realistic braided 3D Web Sling & Pull silk strands + silk snare wrap
//   - Pooled character-themed spark/silk/ink/slipstream particle bursts
//   - Pooled matte concrete/asphalt dust & grit particles (NormalBlending)
// Zero per-frame allocations on the hot path.
// ===========================================================================

const WEB_SEGS = WEB_SEGMENTS;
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

export function createAttackVfx(scene, grid = null) {
  const energy = createEnergyVfx(scene);

  // ---- Realistic Web Sling & Pull strands (multi-filament braided spider silk)
  const webStrands = [
    createWebStrand(scene, { segs: WEB_SEGS, withRoots: true }),
    createWebStrand(scene, { segs: WEB_SEGS, withRoots: true }),
  ];
  const pullSplats = createWebSplatPool(scene, 5, grid);
  const pullMist = createWebMistPool(scene, 64);
  const jumpDetached = createDetachedWebPool(scene, 2, WEB_SEGS, grid);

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
  // Round, soft-edged sparks rather than bare square points
  const sparkPx = new Uint8Array(32 * 32 * 4);
  for (let i = 0; i < 32 * 32; i++) {
    const d = Math.hypot((i % 32) - 15.5, Math.floor(i / 32) - 15.5) / 15.5;
    sparkPx.fill(255 * Math.pow(Math.max(0, 1 - d), 1.4), i * 4, i * 4 + 4);
  }
  const sparkTex = new THREE.DataTexture(sparkPx, 32, 32);
  sparkTex.magFilter = sparkTex.minFilter = THREE.LinearFilter;
  sparkTex.needsUpdate = true;
  const pMat = new THREE.PointsMaterial({
    size: 0.34, map: sparkTex, vertexColors: true, transparent: true,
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

  // Scratch vectors & path buffers
  const webPath = [];
  const jumpPath1 = [];
  const jumpPath2 = [];
  for (let i = 0; i <= WEB_SEGS; i++) {
    webPath.push(new THREE.Vector3());
    jumpPath1.push(new THREE.Vector3());
    jumpPath2.push(new THREE.Vector3());
  }
  let jumpLen1 = 0, jumpLen2 = 0;
  const _start = new THREE.Vector3();
  const _end = new THREE.Vector3();
  const _baseP = new THREE.Vector3();
  const _p = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _side = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _wUp = new THREE.Vector3(0, 1, 0);
  const _webHits = [];
  const _segEnds = [_start, _end];

  let elapsed = 0;
  let lastBurstKey = '';
  let lastJumpBurstKey = '';
  let lastJumpWebCastKey = '';
  let lastJumpWebLatchKey = '';
  let lastJumpWebReleaseKey = '';
  let lastPullCastKey = '';
  let lastPullLatchKey = '';
  let lastSlamKey = '';
  const _prevRoot = new THREE.Vector3();
  const _rootVel = new THREE.Vector3();
  const _move = new THREE.Vector3();
  const _lastGround = new THREE.Vector3(0, -1000, 0);
  const _launch = new THREE.Vector3();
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
  }

  /** Ground slam: a wave that spreads along the floor from `origin`. */
  function triggerShockwave(origin, charId, maxRadius = 3.5, duration = 0.5, emitParticles = true) {
    energy.groundWave(origin, charId, maxRadius * 1.1, duration);
    if (emitParticles) burst(origin, charId, 28, 9, 3.5);
  }

  /** A blow landing on a body or a wall. */
  function impact(origin, charId, size = 0.9) {
    energy.flash(origin, charId, size, 0.14 + size * 0.08);
  }

  /** Strands kicked out of the feet, away from where the hero is heading. No sparks on any jump. */
  function jumpBurst(origin, charId, kind = 'ground', vel = null) {
    if (kind === 'ground') return;
    _launch.copy(vel ?? _wUp);
    if (kind === 'chain') {
      // Pushing off a surface: stream back along it instead of down through it
      _launch.y = 0;
      if (_launch.lengthSq() < 1) _launch.set(0, -1, 0); // standing: the floor hides anything thrown down
      else _launch.normalize().setY(-0.22);
    }
    if (_launch.lengthSq() < 1e-4) _launch.copy(_wUp);
    _launch.normalize();
    if (kind === 'air' || kind === 'charge') energy.plume(origin, charId, _launch, 2.3, 0.42);
    else energy.plume(origin, charId, _launch, 1.5, 0.3);
  }

  function renderWebStrand(slot, handObj, target, style, u, pullPeak, sideSign) {
    handObj.getWorldPosition(_start);
    _end.copy(target);
    _dir.subVectors(_end, _start);
    let len = _dir.length();
    if (len < 0.05) {
      webStrands[slot].setVisible(false);
      return;
    }
    _dir.divideScalar(len);
    // Never render a web-pull strand through an intervening wall
    if (grid && len > 0.15) {
      const hit = grid.raycast(_start, _dir, len - 0.05);
      if (hit) {
        _end.copy(hit.point).addScaledVector(hit.normal, 0.03);
        _dir.subVectors(_end, _start);
        len = _dir.length();
        if (len < 0.05) {
          webStrands[slot].setVisible(false);
          return;
        }
        _dir.divideScalar(len);
      }
      queryPolylineBoxes(_segEnds, 2, 0.25, grid, _webHits);
    } else {
      _webHits.length = 0;
    }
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
      _baseP.copy(_start).addScaledVector(_dir, dist);
      _p.copy(_baseP);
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
      if (_webHits.length > 0 && env > 1e-4) clampDisplacementAgainstBoxes(_baseP, _p, _webHits, 0.03);
      if (_p.y < 0.03) _p.y = 0.03;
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

  function renderJumpWebStrand(slot, handObj, target, normal, style, u, sideSign, pathBuf) {
    handObj.getWorldPosition(_start);
    _end.copy(target);
    _dir.subVectors(_end, _start);
    let len = _dir.length();
    if (len < 0.05) {
      webStrands[slot].setVisible(false);
      return 0;
    }
    _dir.divideScalar(len);
    if (grid && len > 0.15) {
      const hit = grid.raycast(_start, _dir, len - 0.05);
      if (hit) {
        _end.copy(hit.point).addScaledVector(hit.normal, 0.03);
        _dir.subVectors(_end, _start);
        len = _dir.length();
        if (len < 0.05) {
          webStrands[slot].setVisible(false);
          return 0;
        }
        _dir.divideScalar(len);
      }
      queryPolylineBoxes(_segEnds, 2, 0.25, grid, _webHits);
    } else {
      _webHits.length = 0;
    }
    _side.crossVectors(_dir, _wUp);
    if (_side.lengthSq() < 1e-4) _side.set(1, 0, 0);
    else _side.normalize();
    _up.crossVectors(_side, _dir).normalize();

    const castFrac = Math.min(1, u / 0.11);
    const tension = u >= 0.11 ? Math.min(1, (u - 0.11) / 0.08) : 0;
    const pullFade = u > 0.28 ? Math.max(0, 1 - (u - 0.28) / 0.09) : 1;

    for (let i = 0; i <= WEB_SEGS; i++) {
      const t = i / WEB_SEGS;
      const dist = t * len * castFrac;
      _baseP.copy(_start).addScaledVector(_dir, dist);
      _p.copy(_baseP);
      const env = Math.sin(Math.PI * t);
      if (env > 1e-4) {
        if (style.webSpiral) {
          const twist = t * 11 - elapsed * 18 + sideSign * Math.PI;
          const amp = (tension > 0.5 ? 0.032 : 0.11) * env;
          _p.addScaledVector(_side, Math.cos(twist) * amp);
          _p.addScaledVector(_up, Math.sin(twist) * amp);
        } else {
          const wave = tension > 0.4
            ? Math.sin(t * 20 + elapsed * 54) * 0.02 * env * (1 - tension * 0.5)
            : Math.sin(t * 12 - u * 42) * 0.13 * env;
          _p.addScaledVector(_side, wave + sideSign * 0.03 * env);
          _p.addScaledVector(_up, -0.07 * env * (1 - tension));
        }
        if (_webHits.length > 0) clampDisplacementAgainstBoxes(_baseP, _p, _webHits, 0.03);
      }
      if (_p.y < 0.03) _p.y = 0.03;
      pathBuf[i].copy(_p);
    }

    if (normal && normal.lengthSq() > 0.1) _nrm.copy(normal);
    else _nrm.copy(_dir).negate();
    webStrands[slot].update({
      pts: pathBuf,
      length: Math.max(0.3, len * castFrac),
      extend: castFrac,
      tension,
      sheenBoost: tension * 0.45,
      opacity: pullFade > 0.02 ? 0.96 * pullFade : 0,
      time: elapsed,
      charId: style.id,
      anchorNormal: _nrm,
      seed: slot * 3.1 + 1.2,
      wispScale: style.webSpiral ? 1.25 : 1.0,
    });
    return len * castFrac;
  }

  function update(dt, { rootPos, facing, gauntlets, attack, jump, charId, grounded = true }) {
    elapsed += dt;
    _move.subVectors(rootPos, _prevRoot);
    if (_move.lengthSq() > 16) _move.set(0, 0, 0); // respawn or teleport
    _prevRoot.copy(rootPos);
    energy.update(dt, _move);
    if (dt > 0) _rootVel.copy(_move).divideScalar(dt);
    if (grounded) _lastGround.copy(rootPos);
    pullSplats.update(dt);
    pullMist.update(dt);
    jumpDetached.update(dt);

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
        const isSpin = atkSpec.kind === 'heavy' && atkSpec.slash?.type === 'ring';
        // Specials hop off the floor before they hit, so use the spot they left
        if (_lastGround.distanceToSquared(rootPos) < 6 && (atkSpec.kind === 'special' || isSpin)) {
          _p.copy(_lastGround).y += 0.08;
          triggerShockwave(_p, style.id, atkSpec.slash?.radius ?? 4.4, isSpin ? 0.45 : 0.7, false);
        }
      }

      // Remote dives: the local player's slam comes from combat.js on touchdown
      if (attack.remote && atkSpec.kind === 'air' && grounded && u > 0.2 && lastSlamKey !== bKey) {
        lastSlamKey = bKey;
        _p.set(rootPos.x, rootPos.y + 0.08, rootPos.z);
        triggerShockwave(_p, style.id, atkSpec.slash?.radius ?? 3.6);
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

      // ---- Slash trails, spin bands and the special's dome, following the hero
      const sl = atkSpec.slash;
      if (sl) {
        const winStart = Math.max(0, hitT - 0.14);
        const winEnd = Math.min(1, hitT + 0.34);
        if (u >= winStart && u <= winEnd) {
          const f = (u - winStart) / Math.max(0.01, winEnd - winStart);
          const radius = sl.radius ?? 1.8;
          const y = rootPos.y + (sl.height ?? 1.25);

          if (sl.type === 'arc' || sl.type === 'cross') {
            const r = radius * (0.9 + 0.2 * f);
            const turn = (f - 0.5) * (sl.sweep ?? 1.8) * 0.4;
            const cross = sl.type === 'cross';
            // Wind-up already shows the trail leaving the hand; it clears after the hit
            const opacity = 1 - THREE.MathUtils.smoothstep(f, 0.6, 1);
            const a = energy.hold('slash', 0, style.id, f, { opacity });
            a.position.set(rootPos.x, y, rootPos.z);
            a.scale.setScalar(r);
            a.rotation.set(sl.tiltX ?? (cross ? 0.35 : 0), facing + turn, sl.tiltZ ?? (cross ? 0.45 : 0), 'YXZ');
            if (cross || sl.dual) {
              const b = energy.hold('slash', 1, style.id, Math.max(0, f - 0.08), { opacity: opacity * 0.8, dir: cross ? -1 : 1 });
              b.position.copy(a.position);
              b.scale.setScalar(r * (cross ? 0.95 : 0.84));
              if (cross) b.rotation.set(0.35, facing - turn, -0.45, 'YXZ');
              else b.rotation.set((sl.tiltX ?? 0) + 0.32, facing + turn - 0.25, (sl.tiltZ ?? 0) - 0.35, 'YXZ');
            }
          } else if (sl.type === 'ring') {
            // Dives turn tight around the body; their ground wave comes on landing
            const dive = atkSpec.kind === 'air';
            const r = (dive ? radius * 0.4 : radius) * (0.45 + 0.55 * Math.pow(f, 0.5));
            const opacity = 1 - THREE.MathUtils.smoothstep(f, 0.55, 1);
            const n = sl.dual ? 2 : 1;
            for (let i = 0; i < n; i++) {
              const m = energy.hold('spin', i, style.id, f, { opacity: opacity * (i ? 0.7 : 1), dir: i ? -1 : 1, tile: 2 });
              m.position.set(rootPos.x, (dive ? rootPos.y + 0.9 : y) + i * 0.15, rootPos.z);
              m.scale.setScalar(r * (i ? 0.8 : 1));
              m.rotation.set(i ? -0.3 : sl.dual ? 0.24 : 0.1, facing, i ? -0.25 : 0.16, 'YXZ');
            }
          } else if (sl.type === 'sphere') {
            const m = energy.hold('dome', 0, style.id, f, { opacity: 0.6 });
            m.position.set(rootPos.x, y, rootPos.z);
            m.scale.setScalar(0.6 + radius * 0.62 * Math.pow(f, 0.55));
            m.rotation.set(0, elapsed * 1.5, 0);
          }
        }
      }
    } else {
      lastBurstKey = '';
    }

    // 2b. Active jump trick VFX (plume on remote air/chain trick start + environmental web-snap / slingshot strands!)
    const jumpSpec = jump ? getJumpTrick(jump.id) : null;
    if (jumpSpec) {
      const jKey = `${jump.id}:${jump.seq ?? 0}`;
      const jStyle = getCharacterStyle(jumpSpec.char ?? charId);
      const env = jump.env;
      if (jKey !== lastJumpBurstKey) {
        lastJumpBurstKey = jKey;
        if (jump.remote) {
          _p.set(rootPos.x, rootPos.y + 0.25, rootPos.z);
          jumpBurst(_p, jStyle.id, jumpSpec.kind, _rootVel);
          if (env?.kind === 'ground') {
            dustBurst(env.a, env.nA, 0.95, 'land');
            triggerShockwave(env.a, jStyle.id, 2.8, 0.42, false);
          }
        }
      }
      if (!atkSpec && env && gauntlets && (env.kind === 'web' || env.kind === 'slingshot')) {
        const ju = Math.min(1, Math.max(0, jump.u ?? 0));
        const dual = env.kind === 'slingshot';
        const h0 = dual ? gauntlets[0] : gauntlets[env.hand === 0 ? 0 : 1];
        const h1 = dual ? gauntlets[1] : null;
        if (jKey !== lastJumpWebCastKey) {
          lastJumpWebCastKey = jKey;
          jumpLen1 = 0; jumpLen2 = 0;
          if (h0) {
            h0.getWorldPosition(_start);
            _dir.subVectors(env.a, _start);
            pullMist.emitMuzzle(_start, _dir, _rootVel, 9);
          }
          if (dual && h1) {
            h1.getWorldPosition(_start);
            _dir.subVectors(env.b, _start);
            pullMist.emitMuzzle(_start, _dir, _rootVel, 9);
          }
        }
        if (ju < 0.36) {
          if (h0) jumpLen1 = renderJumpWebStrand(0, h0, env.a, env.nA, jStyle, ju, dual ? -1 : 0, jumpPath1);
          if (dual && h1) jumpLen2 = renderJumpWebStrand(1, h1, env.b, env.nB, jStyle, ju, 1, jumpPath2);
          if (ju >= 0.10 && jKey !== lastJumpWebLatchKey) {
            lastJumpWebLatchKey = jKey;
            pullSplats.spawn(env.a, env.nA, { charId: jStyle.id, scale: 0.85, life: 2.2, pinned: false });
            pullMist.emitImpact(env.a, env.nA, 10);
            if (dual) {
              pullSplats.spawn(env.b, env.nB, { charId: jStyle.id, scale: 0.85, life: 2.2, pinned: false });
              pullMist.emitImpact(env.b, env.nB, 10);
            }
          }
        } else if (jKey !== lastJumpWebReleaseKey) {
          lastJumpWebReleaseKey = jKey;
          if (jumpLen1 > 0.5) jumpDetached.spawn(jumpPath1, _rootVel, { charId: jStyle.id, length: jumpLen1, dur: 0.45 });
          if (dual && jumpLen2 > 0.5) jumpDetached.spawn(jumpPath2, _rootVel, { charId: jStyle.id, length: jumpLen2, dur: 0.45 });
        }
      }
    } else {
      lastJumpBurstKey = '';
    }
  }

  function dispose() {
    scene.remove(snareGroup, pPts, dustPts);
    energy.dispose();
    webStrands[0].dispose();
    webStrands[1].dispose();
    pullSplats.dispose();
    pullMist.dispose();
    jumpDetached.dispose();
    snareBandGeo.dispose(); snareMat.dispose();
    pGeo.dispose(); pMat.dispose(); sparkTex.dispose();
    dustGeo.dispose(); dustMat.dispose();
  }

  return { update, burst, dustBurst, slipstreamBurst, triggerShockwave, impact, jumpBurst, dispose };
}
