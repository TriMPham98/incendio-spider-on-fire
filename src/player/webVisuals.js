import * as THREE from 'three';
import { getSplatTextures, getWrapTexture } from './webSplatTexture.js';
import { spireWrapGeometry } from './spireWrap.js';

// ===========================================================================
// Realistic Spider-Silk Web Rendering System
// ---------------------------------------------------------------------------
// Replaces flat additive neon-glowing ropes with physically grounded spider silk:
//   - Multi-filament braided tensile silk cord (smooth rotation-minimizing tube)
//   - Twisted companion gossamer wisp filament spiraling loosely around the cord
//   - Splayed 3-strand anchor root fanning into the attachment surface
//   - Leading pressurized liquid-silk bolus/tip during the high-speed shoot phase
//   - Surface-oriented radial spider-web splat patches that linger & dry out
//   - Pressurized wrist muzzle spray + surface impact silk mist (NormalBlending)
//   - Pooled detached whipping silk trails on release
//
// Zero DOM dependencies (safe in headless Node checks) and zero hot-path allocs.
// Output stays below the UnrealBloomPass threshold (1.28) so webs read as real
// lit silk catching moonlight and Times Square bounce, never glowing neon lasers.
// ===========================================================================

export const WEB_SEGMENTS = 28;
const MAIN_SIDES = 6;
const WISP_SIDES = 4;
const ROOT_STRANDS = 3;
const ROOT_SEGS = 4;
const ROOT_SIDES = 4;

// Subtle per-character physical silk differences (all realistic spider silk)
export const WEB_SILK_STYLES = {
  peter: {
    baseColor: [0.92, 0.94, 0.97],
    sheenColor: [0.99, 1.0, 1.0],
    radius: 0.0175,
    wispRadius: 0.0062,
    twist: 3.6,
    roughness: 0.34,
    wispAmp: 0.032,
    wispTurns: 2.8,
  },
  miles: {
    baseColor: [0.90, 0.93, 0.96],
    sheenColor: [0.96, 0.98, 1.0],
    radius: 0.0165,
    wispRadius: 0.0058,
    twist: 4.0,
    roughness: 0.30,
    wispAmp: 0.030,
    wispTurns: 3.1,
  },
  gwen: {
    baseColor: [0.95, 0.94, 0.98],
    sheenColor: [1.0, 0.98, 1.0],
    radius: 0.015,
    wispRadius: 0.0064,
    twist: 4.5,
    roughness: 0.25,
    wispAmp: 0.044,
    wispTurns: 3.8,
  },
  noir: {
    baseColor: [0.81, 0.79, 0.75],
    sheenColor: [0.90, 0.89, 0.86],
    radius: 0.022,
    wispRadius: 0.0075,
    twist: 2.5,
    roughness: 0.56,
    wispAmp: 0.024,
    wispTurns: 2.1,
  },
  // Not silk: a braided steel line fired from the gauntlet on a clawed grapple.
  prowler: {
    cable: true,
    baseColor: [0.2, 0.19, 0.24],
    sheenColor: [0.7, 0.52, 0.95],
    radius: 0.011,
    wispRadius: 0.004,
    twist: 9.0,
    roughness: 0.2,
    wispAmp: 0,
    wispTurns: 0,
  },
  incendio: {
    baseColor: [0.91, 0.92, 0.95],
    sheenColor: [0.98, 0.97, 0.96],
    radius: 0.0175,
    wispRadius: 0.0062,
    twist: 3.5,
    roughness: 0.35,
    wispAmp: 0.032,
    wispTurns: 2.8,
  },
};

export function getWebSilkStyle(charId) {
  return WEB_SILK_STYLES[charId] ?? WEB_SILK_STYLES.incendio;
}

const HELD_THIN = 0.6; // of its thickness left to silk held upside down, seen from close by
/** How thick the web is that a hero hangs from upside down. The silk draws out thin under weight, a cable does not. */
export const webRadius = (charId) => { const st = getWebSilkStyle(charId); return st.cable ? st.radius : st.radius * 0.82 * HELD_THIN; };

/** Whether `charId` swings on a grapple cable instead of web silk: no splat, no silk mist. */
export const isGrapple = (charId) => !!getWebSilkStyle(charId).cable;

// ---------------------------------------------------------------------------
// Grapple head: a steel spike with three hooked talons that fold back along it in
// flight and spring open as it bites. Local +z points along the line, away from the hand.
// ---------------------------------------------------------------------------
const HOOK_SCALE = 1.5; // the head is about 0.3 m long, so it still reads at swinging range
const HOOK_SEGS = 6;
let hookParts = null;
function getHookParts() {
  if (hookParts) return hookParts;
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2633, metalness: 0.7, roughness: 0.3, side: THREE.DoubleSide });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 0.25, 1.6) });
  const shaft = new THREE.CylinderGeometry(0.016, 0.02, 0.15, 8).rotateX(Math.PI / 2).translate(0, 0, -0.085);
  const nose = new THREE.ConeGeometry(0.02, 0.05, 8).rotateX(Math.PI / 2).translate(0, 0, 0.015);
  const ring = new THREE.TorusGeometry(0.021, 0.0055, 6, 16).translate(0, 0, -0.13);
  // One talon: out from the collar, then hooked back toward the line, tapering to a point.
  const talon = createSilkTubeGeometry(HOOK_SEGS, 5);
  const pts = [];
  for (let i = 0; i <= HOOK_SEGS; i++) {
    const t = i / HOOK_SEGS;
    pts.push(new THREE.Vector3(0, 0.012 + 0.07 * Math.sin(t * 1.9), -0.1 * t * t + 0.02 * t));
  }
  writeSilkTube(talon, pts, HOOK_SEGS, 5, 0.009, (t) => 1.0 - 0.9 * t);
  talon.computeBoundingSphere();
  hookParts = { steel, glow, shaft, nose, ring, talon };
  return hookParts;
}

function createGrappleHook(scene) {
  const P = getHookParts();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(P.shaft, P.steel), new THREE.Mesh(P.nose, P.steel), new THREE.Mesh(P.ring, P.glow));
  const talons = [];
  for (let k = 0; k < 3; k++) {
    const spoke = new THREE.Group();
    spoke.rotation.z = (k / 3) * Math.PI * 2;
    const hinge = new THREE.Group();
    hinge.position.z = -0.03;
    hinge.add(new THREE.Mesh(P.talon, P.steel));
    spoke.add(hinge);
    group.add(spoke);
    talons.push(hinge);
  }
  group.scale.setScalar(HOOK_SCALE);
  group.visible = false;
  scene.add(group);
  const _q = new THREE.Quaternion();
  const _z = new THREE.Vector3(0, 0, 1);
  const _dir = new THREE.Vector3();
  return {
    group,
    /** Tip at `tip`, pointing from `from` to `tip`; `open` 0 folded, 1 biting. */
    place(tip, from, open) {
      _dir.subVectors(tip, from);
      if (_dir.lengthSq() < 1e-8) return;
      _dir.normalize();
      group.quaternion.copy(_q.setFromUnitVectors(_z, _dir));
      group.position.copy(tip);
      for (const h of talons) h.rotation.x = -(1 - open) * 0.7;
      group.visible = true;
    },
    hide() { group.visible = false; },
    dispose() { scene.remove(group); },
  };
}

// ---------------------------------------------------------------------------
// Custom GLSL Spider-Silk Tube Shader
// ---------------------------------------------------------------------------
const SILK_VERT = /* glsl */ `
  uniform float uMinAngularRadius;
  uniform float uNominalRadius;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying float vFogDepth;
  varying float vCoverage;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec3 wn = normalize(mat3(modelMatrix) * normal);

    // Distance-aware minimum screen thickness so slender ~1.7 cm silk never
    // aliases into broken sub-pixel speckles at 40-90 m across Times Square.
    float camDist = length(cameraPosition - wp.xyz);
    float targetR = camDist * uMinAngularRadius;
    float edgeTaper = smoothstep(0.0, 0.035, uv.y) * smoothstep(1.0, 0.965, uv.y);
    float extraR = max(0.0, targetR - uNominalRadius) * (0.35 + 0.65 * edgeTaper);
    wp.xyz += wn * extraR;

    // Gentle coverage fade if distance expansion is large so far strands stay delicate
    vCoverage = clamp(uNominalRadius / max(uNominalRadius, targetR * 0.72), 0.55, 1.0);

    vec4 mvPos = viewMatrix * wp;
    vWorldPos = wp.xyz;
    vWorldNormal = wn;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SILK_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uSheenColor;
  uniform float uLength;
  uniform float uTwist;
  uniform float uRoughness;
  uniform float uTension;
  uniform float uOpacity;
  uniform float uSheenBoost;
  uniform float uIsWisp;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying float vFogDepth;
  varying float vCoverage;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    if (!gl_FrontFacing) N = -N;

    // Real-world distance along the cord so braided silk fibers stay world-locked
    float meters = vUv.y * max(uLength, 0.25);
    float ang = vUv.x * 6.2831853;

    // 3-ply twisted braided silk cord + fine longitudinal polymer fibrils
    float phaseA = ang * 3.0 + meters * uTwist * 6.2831853;
    // Fade the plies out before they get finer than a pixel and shimmer
    float plyDetail = 1.0 - smoothstep(0.8, 2.4, fwidth(phaseA));
    float braid = 0.5 + 0.5 * sin(phaseA) * plyDetail;
    float subFiber = 0.5 + 0.5 * sin(ang * 9.0 - meters * uTwist * 11.5);
    float organic = 0.88 + 0.12 * sin(meters * 4.7 + 1.3) * cos(meters * 1.9);

    // Subtle micro-occlusion in the grooves between twisted strands
    float grooveAO = mix(0.48, 1.0, pow(braid, 0.65) * 0.78 + subFiber * 0.22);

    // Perturb lighting response slightly along braid slope
    float braidSlope = cos(phaseA) * 0.55 * plyDetail;
    vec3 upHint = abs(N.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(upHint, N));
    vec3 B = cross(N, T);
    vec3 shadedN = normalize(N + T * braidSlope + B * (subFiber - 0.5) * 0.12);

    // Midnight Times Square lighting (matched to src/world/environment.js)
    vec3 moonDir = normalize(vec3(-0.2106, 0.7880, 0.5786));
    vec3 washDir = normalize(vec3(0.0604, 0.2415, -0.9685));

    // Wrapped diffuse simulates translucent subsurface scatter through polymer silk
    float ndMoon = clamp((dot(shadedN, moonDir) + 0.45) / 1.45, 0.0, 1.0);
    float ndWash = clamp((dot(shadedN, washDir) + 0.45) / 1.45, 0.0, 1.0);

    // Urban hemisphere: cool navy night zenith, warm Times Square street bounce below
    float hemi = shadedN.y * 0.5 + 0.5;
    vec3 amb = mix(vec3(0.32, 0.27, 0.25), vec3(0.24, 0.30, 0.42), hemi);

    // Directional key lights
    vec3 diff = amb
      + vec3(0.34, 0.40, 0.52) * ndMoon
      + vec3(0.38, 0.31, 0.27) * ndWash;

    // Anisotropic-like silk sheen & specular glint (stronger as fibers pull taut)
    vec3 Hmoon = normalize(moonDir + V);
    vec3 Hwash = normalize(washDir + V);
    float specExp = mix(44.0, 12.0, clamp(uRoughness, 0.0, 1.0));
    float specM = pow(max(dot(shadedN, Hmoon), 0.0), specExp);
    float specW = pow(max(dot(shadedN, Hwash), 0.0), specExp * 0.8);

    // Translucent silk Fresnel rim scatter (classic spider-web backlit edge catch)
    float ndv = abs(dot(shadedN, V));
    float fresnel = pow(1.0 - ndv, 2.25);
    float sheenStrength = (0.34 + 0.22 * uTension + 0.20 * uSheenBoost) * (0.75 + 0.25 * braid);

    vec3 col = uBaseColor * diff * grooveAO * organic;
    col += uSheenColor * (specM * 0.32 + specW * 0.24) * (0.65 + 0.35 * uTension + 0.25 * uSheenBoost);
    col += uSheenColor * fresnel * sheenStrength;

    // Subtle matte softening for gossamer companion wisps
    if (uIsWisp > 0.5) {
      col *= 0.94;
    }

    // Clamp safely below UnrealBloomPass threshold (1.28) so silk never glows neon
    col = min(col, vec3(1.14));

    // Midnight exponential fog (matches environment.js FogExp2(0x0b0e18, 0.0021))
    float fogD = 0.0021 * vFogDepth;
    float fogFactor = clamp(1.0 - exp(-fogD * fogD), 0.0, 0.92);
    col = mix(col, vec3(0.055, 0.068, 0.115), fogFactor);

    // Smooth micro-feathering right at the wrist nozzle & soft translucent edges on wisps
    float endSoft = smoothstep(0.0, 0.015, vUv.y);
    float wispEdge = uIsWisp > 0.5 ? (0.45 + 0.55 * pow(ndv, 0.55)) : (0.84 + 0.16 * ndv);
    float alpha = uOpacity * vCoverage * endSoft * wispEdge * (1.0 - fogFactor * 0.35);
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

export function createSilkMaterial({ isWisp = false, depthWrite = !isWisp } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: SILK_VERT,
    fragmentShader: SILK_FRAG,
    transparent: true,
    depthWrite,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uBaseColor: { value: new THREE.Vector3(0.92, 0.94, 0.97) },
      uSheenColor: { value: new THREE.Vector3(0.99, 1.0, 1.0) },
      uLength: { value: 10.0 },
      uTwist: { value: 3.5 },
      uRoughness: { value: 0.34 },
      uTension: { value: 0.5 },
      uOpacity: { value: isWisp ? 0.58 : 0.95 },
      uSheenBoost: { value: 0.0 },
      uIsWisp: { value: isWisp ? 1.0 : 0.0 },
      uMinAngularRadius: { value: isWisp ? 0.00055 : 0.00115 },
      uNominalRadius: { value: isWisp ? 0.006 : 0.0175 },
    },
  });
}

// ---------------------------------------------------------------------------
// Dynamic Tube Geometry with Smooth Normals & Parallel-Transport Framing
// ---------------------------------------------------------------------------
export function createSilkTubeGeometry(segs = WEB_SEGMENTS, sides = MAIN_SIDES) {
  const g = new THREE.BufferGeometry();
  const ringVerts = sides + 1; // duplicate seam vertex so UV.x wraps 0..1 cleanly
  const count = (segs + 1) * ringVerts;
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);

  for (let i = 0; i <= segs; i++) {
    const v = i / segs;
    for (let k = 0; k <= sides; k++) {
      const idx = (i * ringVerts + k) * 2;
      uv[idx] = k / sides;
      uv[idx + 1] = v;
    }
  }

  const indices = [];
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < sides; k++) {
      const a = i * ringVerts + k;
      const b = a + 1;
      const c = (i + 1) * ringVerts + k;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}

// Scratch for parallel-transport tube writing (zero alloc)
const _uVec = [1, 0, 0];
const _vVec = [0, 0, 1];

/**
 * Populate a silk tube geometry along `pts[0..segs]` using rotation-minimizing
 * parallel transport frames so braided UVs & cylindrical normals never flip.
 *
 * `profileFn(t)` returns the radius multiplier at normalized arc parameter t (0..1).
 */
export function writeSilkTube(geo, pts, segs, sides, baseRadius, profileFn = null) {
  const pos = geo.attributes.position.array;
  const nrm = geo.attributes.normal.array;
  const ringVerts = sides + 1;

  // Initial tangent at i = 0
  let tx = pts[1].x - pts[0].x;
  let ty = pts[1].y - pts[0].y;
  let tz = pts[1].z - pts[0].z;
  let tl = Math.hypot(tx, ty, tz);
  if (tl < 1e-6) { tx = 0; ty = 1; tz = 0; tl = 1; }
  tx /= tl; ty /= tl; tz /= tl;

  // Initial orthogonal frame (u, v)
  let ux, uy, uz;
  if (Math.abs(ty) < 0.92) {
    ux = -tz; uy = 0; uz = tx;
  } else {
    ux = 0; uy = tz; uz = -ty;
  }
  let ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  let vx = ty * uz - tz * uy;
  let vy = tz * ux - tx * uz;
  let vz = tx * uy - ty * ux;

  _uVec[0] = ux; _uVec[1] = uy; _uVec[2] = uz;
  _vVec[0] = vx; _vVec[1] = vy; _vVec[2] = vz;

  for (let i = 0; i <= segs; i++) {
    const p = pts[i];
    const a = pts[i > 0 ? i - 1 : 0];
    const b = pts[i < segs ? i + 1 : segs];
    tx = b.x - a.x; ty = b.y - a.y; tz = b.z - a.z;
    tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-6) { tx = 0; ty = 1; tz = 0; tl = 1; }
    tx /= tl; ty /= tl; tz /= tl;

    if (i > 0) {
      // Parallel-transport _uVec onto the plane orthogonal to new tangent
      const dot = _uVec[0] * tx + _uVec[1] * ty + _uVec[2] * tz;
      ux = _uVec[0] - tx * dot;
      uy = _uVec[1] - ty * dot;
      uz = _uVec[2] - tz * dot;
      ul = Math.hypot(ux, uy, uz);
      if (ul > 1e-5) {
        ux /= ul; uy /= ul; uz /= ul;
      } else {
        if (Math.abs(ty) < 0.92) { ux = -tz; uy = 0; uz = tx; }
        else { ux = 0; uy = tz; uz = -ty; }
        ul = Math.hypot(ux, uy, uz) || 1;
        ux /= ul; uy /= ul; uz /= ul;
      }
      vx = ty * uz - tz * uy;
      vy = tz * ux - tx * uz;
      vz = tx * uy - ty * ux;
      _uVec[0] = ux; _uVec[1] = uy; _uVec[2] = uz;
      _vVec[0] = vx; _vVec[1] = vy; _vVec[2] = vz;
    }

    const t = i / segs;
    const rad = baseRadius * (profileFn ? profileFn(t) : 1.0);
    const baseIdx = i * ringVerts;
    for (let k = 0; k <= sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const nx = ux * ca + vx * sa;
      const ny = uy * ca + vy * sa;
      const nz = uz * ca + vz * sa;
      const o = (baseIdx + k) * 3;
      nrm[o] = nx;
      nrm[o + 1] = ny;
      nrm[o + 2] = nz;
      pos[o] = p.x + nx * rad;
      pos[o + 1] = p.y + ny * rad;
      pos[o + 2] = p.z + nz * rad;
    }
  }

  geo.attributes.position.needsUpdate = true;
  geo.attributes.normal.needsUpdate = true;
}

// Default radius profile along an active spider web strand:
//   - While shooting (`extend < 1`): pressurized leading silk bolus/spearhead near t=1
//   - Once anchored (`extend >= 1`): slender nozzle exit, natural organic cord, subtle anchor root flare
function makeMainProfile(extend, tension, held = 0) {
  return (t) => {
    // Nozzle exit taper (wrist web-shooter aperture)
    const wristTaper = t < 0.05 ? 1 - (1 - held) * 0.45 * (1 - t / 0.05) : 1.0; // none where fists hold it
    // Slight organic fiber undulation along the cord
    const organic = 0.93 + 0.07 * Math.sin(t * 27.0);
    // Slightly thinner as silk stretches taut under heavy load
    const stretchThin = 1.0 - tension * 0.14;

    if (extend < 0.995) {
      // Aerodynamic pressurized web-fluid tip / bolus shooting through the air
      if (t > 0.84) {
        const u = (t - 0.84) / 0.16; // 0..1 to leading tip
        // Teardrop globule bulge around u=0.55 then crisp tapered nose
        const bulge = 1.0 + 2.15 * Math.sin(u * Math.PI) * (1.0 - u * 0.30);
        const nose = u > 0.82 ? Math.max(0.18, 1.0 - (u - 0.82) / 0.18) : 1.0;
        return wristTaper * bulge * nose;
      }
      return wristTaper * organic * 0.95;
    }

    // Anchored: slight sticky root flare right where it meets the web splat
    const rootFlare = t > 0.94 ? 1.0 + Math.pow((t - 0.94) / 0.06, 1.6) * 0.75 : 1.0;
    return wristTaper * organic * stretchThin * rootFlare;
  };
}

// Even steel line with a short taper where it leaves the launcher.
const cableProfile = (t) => (t < 0.04 ? 0.6 + 10 * t : 1.0);

function wispProfile(t) {
  return Math.sin(Math.PI * t) * 0.85 + 0.15;
}

// ---------------------------------------------------------------------------
// Complete Multi-Filament Web Strand (Main Braided Cord + Companion Wisp + Splayed Anchor Roots)
// ---------------------------------------------------------------------------
export function createWebStrand(scene, { segs = WEB_SEGMENTS, withRoots = true } = {}) {
  const mainGeo = createSilkTubeGeometry(segs, MAIN_SIDES);
  const wispGeo = createSilkTubeGeometry(segs, WISP_SIDES);
  const mainMat = createSilkMaterial({ isWisp: false, depthWrite: true });
  const wispMat = createSilkMaterial({ isWisp: true, depthWrite: false });

  const mainMesh = new THREE.Mesh(mainGeo, mainMat);
  const wispMesh = new THREE.Mesh(wispGeo, wispMat);
  mainMesh.frustumCulled = wispMesh.frustumCulled = false;
  mainMesh.visible = wispMesh.visible = false;
  scene.add(mainMesh, wispMesh);

  // Splayed 3-strand anchor root (tiny sticky guy-threads fanning into the wall)
  let rootMeshes = null;
  let rootGeos = null;
  let rootMat = null;
  const rootPts = [];
  if (withRoots) {
    rootMat = createSilkMaterial({ isWisp: true, depthWrite: false });
    rootMat.uniforms.uOpacity.value = 0.82;
    rootMat.uniforms.uMinAngularRadius.value = 0.00045;
    rootGeos = [];
    rootMeshes = [];
    for (let r = 0; r < ROOT_STRANDS; r++) {
      const g = createSilkTubeGeometry(ROOT_SEGS, ROOT_SIDES);
      const m = new THREE.Mesh(g, rootMat);
      m.frustumCulled = false;
      m.visible = false;
      scene.add(m);
      rootGeos.push(g);
      rootMeshes.push(m);
    }
    for (let i = 0; i <= ROOT_SEGS; i++) rootPts.push(new THREE.Vector3());
  }

  const wispPath = [];
  for (let i = 0; i <= segs; i++) wispPath.push(new THREE.Vector3());
  const hook = createGrappleHook(scene);

  const _dir = new THREE.Vector3();
  const _u = new THREE.Vector3();
  const _v = new THREE.Vector3();
  const _rootStart = new THREE.Vector3();
  const _rootEnd = new THREE.Vector3();
  const _t1 = new THREE.Vector3();
  const _t2 = new THREE.Vector3();

  function setVisible(vis) {
    mainMesh.visible = vis;
    wispMesh.visible = vis;
    if (!vis) hook.hide();
    if (rootMeshes) {
      for (let r = 0; r < ROOT_STRANDS; r++) rootMeshes[r].visible = vis;
    }
  }

  /**
   * Update the multi-filament web strand geometry & shading from `pts[0..segs]`.
   */
  function update({
    pts,
    length,
    extend = 1,
    tension = 0.5,
    sheenBoost = 0,
    opacity = 0.96,
    time = 0,
    charId = 'peter',
    anchorNormal = null,
    seed = 0,
    wispScale = 1,
    held = 0, // 0..1 how far a hero hanging upside down has it in the fists
  }) {
    const st = getWebSilkStyle(charId);
    const radius = st.radius * (st.cable ? 1 : 1 - (1 - HELD_THIN) * held);
    const wispR = st.wispRadius;

    // 1. Main braided tensile cord (a plain steel line behind a grapple)
    writeSilkTube(mainGeo, pts, segs, MAIN_SIDES, radius, st.cable ? cableProfile : makeMainProfile(extend, tension, held));
    const mu = mainMat.uniforms;
    mu.uBaseColor.value.set(st.baseColor[0], st.baseColor[1], st.baseColor[2]);
    mu.uSheenColor.value.set(st.sheenColor[0], st.sheenColor[1], st.sheenColor[2]);
    mu.uLength.value = Math.max(0.25, length);
    mu.uTwist.value = st.twist * (1.0 + tension * 0.25);
    mu.uRoughness.value = st.roughness;
    mu.uTension.value = tension;
    mu.uSheenBoost.value = sheenBoost;
    mu.uOpacity.value = opacity;
    mu.uNominalRadius.value = radius;
    mainMesh.visible = opacity > 0.01;

    if (st.cable) {
      // The head rides the end of the line and bites a few centimetres in once it lands.
      wispMesh.visible = false;
      if (rootMeshes) for (let r = 0; r < ROOT_STRANDS; r++) rootMeshes[r].visible = false;
      if (opacity < 0.3) { hook.hide(); return; }
      const open = THREE.MathUtils.smoothstep(extend, 0.9, 1.0);
      _dir.subVectors(pts[segs], pts[Math.max(0, segs - 3)]).normalize();
      _rootEnd.copy(pts[segs]).addScaledVector(_dir, 0.04 * open);
      hook.place(_rootEnd, pts[Math.max(0, segs - 3)], open);
      return;
    }
    hook.hide();

    // 2. Companion gossamer wisp spiraling organically around the primary cord
    _dir.subVectors(pts[segs], pts[0]);
    const chordLen = _dir.length() || 1;
    _dir.divideScalar(chordLen);
    if (Math.abs(_dir.y) < 0.92) _u.set(-_dir.z, 0, _dir.x).normalize();
    else _u.set(0, _dir.z, -_dir.y).normalize();
    _v.crossVectors(_dir, _u).normalize();

    const looseness = (1.0 - tension * 0.62) * (extend < 1 ? 1.35 : 1.0);
    const ampBase = st.wispAmp * looseness * wispScale;
    const turns = st.wispTurns * Math.max(1.0, Math.min(4.5, chordLen * 0.09));

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const env = Math.sin(Math.PI * t);
      const flutter = 1.0 + 0.22 * Math.sin(time * 9.0 + t * 11.0 + seed * 3.1);
      const a = t * turns * Math.PI * 2 + seed * 4.7;
      const r = (radius * 0.95 + ampBase * env * flutter);
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r;
      const p = pts[i];
      wispPath[i].set(
        p.x + _u.x * ca + _v.x * sa,
        p.y + _u.y * ca + _v.y * sa,
        p.z + _u.z * ca + _v.z * sa,
      );
    }
    writeSilkTube(wispGeo, wispPath, segs, WISP_SIDES, wispR, wispProfile);
    const wu = wispMat.uniforms;
    wu.uBaseColor.value.set(st.baseColor[0], st.baseColor[1], st.baseColor[2]);
    wu.uSheenColor.value.set(st.sheenColor[0], st.sheenColor[1], st.sheenColor[2]);
    wu.uLength.value = Math.max(0.25, length);
    wu.uTwist.value = st.twist * 1.4;
    wu.uRoughness.value = st.roughness;
    wu.uTension.value = tension;
    wu.uSheenBoost.value = sheenBoost * 0.7;
    wu.uOpacity.value = opacity * 0.58;
    wu.uNominalRadius.value = wispR;
    wispMesh.visible = opacity > 0.01 && extend > 0.15;

    // 3. Splayed sticky anchor guy-threads fanning out onto the wall/roof surface
    if (rootMeshes) {
      const showRoots = extend >= 0.99 && opacity > 0.05 && chordLen > 1.2;
      if (showRoots) {
        const endPt = pts[segs];
        const prevPt = pts[segs - 1];
        _dir.subVectors(prevPt, endPt);
        const segD = _dir.length() || 1;
        _dir.divideScalar(segD);
        // Back off ~0.55 m along the strand toward the hero
        const backDist = Math.min(0.3, chordLen * 0.12);
        _rootStart.copy(endPt).addScaledVector(_dir, backDist);

        // Tangent basis on the anchor surface
        if (anchorNormal && anchorNormal.lengthSq() > 0.5) {
          _t1.copy(anchorNormal).normalize();
        } else {
          _t1.copy(_dir);
        }
        if (Math.abs(_t1.y) < 0.92) _t2.set(-_t1.z, 0, _t1.x).normalize();
        else _t2.set(1, 0, 0);
        _u.crossVectors(_t1, _t2).normalize();
        _v.crossVectors(_t1, _u).normalize();

        const ru = rootMat.uniforms;
        ru.uBaseColor.value.set(st.baseColor[0], st.baseColor[1], st.baseColor[2]);
        ru.uSheenColor.value.set(st.sheenColor[0], st.sheenColor[1], st.sheenColor[2]);
        ru.uLength.value = 0.7;
        ru.uTension.value = tension;
        ru.uOpacity.value = opacity * 0.78;
        ru.uNominalRadius.value = wispR * 1.15;

        for (let r = 0; r < ROOT_STRANDS; r++) {
          const ang = (r / ROOT_STRANDS) * Math.PI * 2 + seed * 2.3 + 0.4;
          const spread = 0.11 + 0.03 * Math.sin(seed * 7.1 + r * 2.7);
          const ca = Math.cos(ang) * spread;
          const sa = Math.sin(ang) * spread;
          _rootEnd.set(
            endPt.x + _u.x * ca + _v.x * sa,
            endPt.y + _u.y * ca + _v.y * sa,
            endPt.z + _u.z * ca + _v.z * sa,
          );
          for (let j = 0; j <= ROOT_SEGS; j++) {
            const f = j / ROOT_SEGS;
            // Concave curve hugging tightly into the wall splat
            const ease = f * f;
            rootPts[j].lerpVectors(_rootStart, _rootEnd, f);
            rootPts[j].addScaledVector(_t1, (1 - ease) * f * 0.08);
          }
          writeSilkTube(rootGeos[r], rootPts, ROOT_SEGS, ROOT_SIDES, wispR * 1.15, (f) => 1.0 - f * 0.45);
          rootMeshes[r].visible = true;
        }
      } else {
        for (let r = 0; r < ROOT_STRANDS; r++) rootMeshes[r].visible = false;
      }
    }
  }

  function dispose() {
    scene.remove(mainMesh, wispMesh);
    hook.dispose();
    mainGeo.dispose();
    wispGeo.dispose();
    mainMat.dispose();
    wispMat.dispose();
    if (rootMeshes) {
      for (let r = 0; r < ROOT_STRANDS; r++) {
        scene.remove(rootMeshes[r]);
        rootGeos[r].dispose();
      }
      rootMat.dispose();
    }
  }

  return { update, setVisible, dispose, mainMesh, wispMesh };
}

// ---------------------------------------------------------------------------
// Surface-Oriented Radial Spider-Web Splat Pool (Replaces Glowing Anchor Orb)
// ---------------------------------------------------------------------------
const SPLAT_SIZE = 1.25; // m across at scale 1
const SPLAT_LIFT = 0.025; // m off the surface

const SPLAT_VERT = /* glsl */ `
  uniform vec4 uBounds; // surface extent in the splat's own plane: min x, max x, min y, max y
  uniform float uSpin;
  uniform float uMirror;
  uniform float uWrap; // 1 on a spire, where the mesh already has the shape and uv runs around and down

  varying vec2 vPlane;
  varying vec3 vWorldPos;
  varying float vFogDepth;

  void main() {
    float c = cos(uSpin), s = sin(uSpin);
    vPlane = mat2(c, s, -s, c) * position.xy * vec2(uMirror, 1.0) / ${(SPLAT_SIZE / 2).toFixed(4)};
    if (uWrap > 0.5) vPlane = vec2(uv.x * uMirror + uSpin / 6.2831853, uv.y);

    // Past the edge of the wall or roof the silk folds over it instead of hanging in the air
    vec3 p = position;
    vec2 flatPos = clamp(p.xy, uBounds.xz, uBounds.yw);
    vec2 over = abs(p.xy - flatPos);
    p.xy = flatPos + sign(p.xy - flatPos) * ${SPLAT_LIFT.toFixed(4)};
    p.z -= over.x + over.y;

    vec4 wp = modelMatrix * vec4(p, 1.0);
    vec4 mv = viewMatrix * wp;
    vWorldPos = wp.xyz;
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const SPLAT_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uBaseColor;
  uniform float uGrow;
  uniform float uOpacity;
  uniform float uWrap;

  varying vec2 vPlane;
  varying vec3 vWorldPos;
  varying float vFogDepth;

  void main() {
    vec2 uv = uWrap > 0.5 ? vPlane : vPlane * 0.5 + 0.5;
    vec4 web = texture2D(uMap, uv);

    // Tangent frame from derivatives, so it stays right on the folded part
    vec3 dpx = dFdx(vWorldPos), dpy = dFdy(vWorldPos);
    vec2 dux = dFdx(uv), duy = dFdy(uv);
    vec3 N = normalize(cross(dpx, dpy));
    vec3 V = normalize(cameraPosition - vWorldPos);
    if (dot(N, V) < 0.0) N = -N;
    float det = dux.x * duy.y - dux.y * duy.x;
    float flip = det < 0.0 ? -1.0 : 1.0;
    vec3 T = normalize((dpx * duy.y - dpy * dux.y) * flip + vec3(1e-9));
    vec3 B = normalize((dpy * dux.x - dpx * duy.x) * flip + vec3(1e-9));

    // Fluid runs outward from the impact
    float r = uWrap > 0.5 ? vPlane.y : length(vPlane);
    float reveal = 1.0 - smoothstep(uGrow - 0.12, uGrow + 0.02, r);
    float silk = clamp(web.r * 1.15, 0.0, 1.0) * reveal;
    float shadow = web.a * 0.5 * reveal;
    float alpha = silk + shadow * (1.0 - silk);
    if (alpha < 0.01) discard;

    vec2 slope = (web.gb - 0.50196) * 2.6;
    vec3 n = normalize(N + T * slope.x + B * slope.y);

    // Midnight Times Square lighting (matched to src/world/environment.js)
    vec3 moonDir = normalize(vec3(-0.2106, 0.7880, 0.5786));
    vec3 washDir = normalize(vec3(0.0604, 0.2415, -0.9685));
    float ndM = clamp((dot(n, moonDir) + 0.25) / 1.25, 0.0, 1.0);
    float ndW = clamp((dot(n, washDir) + 0.25) / 1.25, 0.0, 1.0);
    vec3 amb = mix(vec3(0.17, 0.14, 0.13), vec3(0.15, 0.19, 0.27), n.y * 0.5 + 0.5);
    vec3 diff = amb + vec3(0.34, 0.40, 0.52) * ndM + vec3(0.36, 0.30, 0.26) * ndW;
    float spec = pow(max(dot(n, normalize(moonDir + V)), 0.0), 36.0) * 0.45
      + pow(max(dot(n, normalize(washDir + V)), 0.0), 28.0) * 0.3;
    float rim = pow(1.0 - abs(dot(n, V)), 3.0) * 0.16;
    vec3 col = min(uBaseColor * (diff + rim) + vec3(spec), vec3(1.12));

    float fogD = 0.0021 * vFogDepth;
    float fogFactor = clamp(1.0 - exp(-fogD * fogD), 0.0, 0.9);
    col = mix(col, vec3(0.055, 0.068, 0.115), fogFactor);

    gl_FragColor = vec4(col * silk / alpha, alpha * uOpacity * (1.0 - fogFactor * 0.4));
  }
`;

/**
 * `grid` (colliderGrid) lets splats sit square on the surface they hit and fold over its edges.
 * On the crown of a spire they wrap the ball and run down the shaft.
 * Without it they stay flat and face the given normal.
 */
export function createWebSplatPool(scene, poolSize = 6, grid = null) {
  const quadGeo = new THREE.PlaneGeometry(SPLAT_SIZE, SPLAT_SIZE, 32, 32);
  const textures = getSplatTextures();
  const wrapTexture = getWrapTexture();

  const slots = [];
  const _n = new THREE.Vector3();
  const _t = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _at = new THREE.Vector3();
  const _m = new THREE.Matrix4();
  const _probe = new THREE.Box3();
  const _hits = [];

  for (let i = 0; i < poolSize; i++) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: SPLAT_VERT,
      fragmentShader: SPLAT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: {
        uMap: { value: textures[i % textures.length] },
        uBaseColor: { value: new THREE.Vector3(0.92, 0.94, 0.97) },
        uBounds: { value: new THREE.Vector4(-1e3, 1e3, -1e3, 1e3) },
        uSpin: { value: 0.0 },
        uMirror: { value: 1.0 },
        uWrap: { value: 0.0 },
        uGrow: { value: 1.0 },
        uOpacity: { value: 0.0 },
      },
    });
    const mesh = new THREE.Mesh(quadGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    slots.push({ mesh, mat, age: 99, life: 4.5, pinned: false, active: false });
  }

  function solidAt(p, tolerance) {
    _probe.min.copy(p).addScalar(-tolerance);
    _probe.max.copy(p).addScalar(tolerance);
    return grid.queryAABB(_probe, _hits)[0] ?? null;
  }

  const faceOf = (box, axis, sign) => (sign > 0 ? box.max : box.min).getComponent(axis);

  // Distance from `pos` to where the surface ends along one world axis, walking across abutting boxes
  function reach(pos, box, axis, sign, limit) {
    const start = pos.getComponent(axis);
    _at.copy(pos).addScaledVector(_n, -0.03);
    let d = 0;
    for (let i = 0; i < 6 && box; i++) {
      d = Math.max(d, (faceOf(box, axis, sign) - start) * sign);
      if (d >= limit) return 1e3;
      _at.setComponent(axis, start + sign * (d + 0.02));
      box = solidAt(_at, 0.005);
    }
    return d;
  }

  // Square `_n` and the mesh position to the collider face that was hit. False if there is none.
  // `loose` is for anchors known only as a point floating up to 0.3 m off the surface.
  function seat(s, scale, loose) {
    const pos = s.mesh.position;
    const box = solidAt(pos, loose ? 0.32 : 0.12);
    if (!box) return false;
    if (loose) {
      let most = 0.02;
      for (let i = 0; i < 3; i++) {
        const p = pos.getComponent(i);
        const above = p - box.max.getComponent(i), below = box.min.getComponent(i) - p;
        if (Math.max(above, below) <= most) continue;
        most = Math.max(above, below);
        _n.set(0, 0, 0).setComponent(i, above > below ? 1 : -1);
      }
    }
    const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
    const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    const sign = Math.sign(_n.getComponent(axis));
    if (Math.abs(faceOf(box, axis, sign) - pos.getComponent(axis)) > 0.4) return false;
    _n.set(0, 0, 0).setComponent(axis, sign);
    for (let i = 0; i < 3; i++) {
      pos.setComponent(i, i === axis
        ? faceOf(box, axis, sign)
        : THREE.MathUtils.clamp(pos.getComponent(i), box.min.getComponent(i), box.max.getComponent(i)));
    }
    const tAxis = axis === 0 ? 2 : 0;
    _t.set(0, 0, 0).setComponent(tAxis, 1);
    _b.crossVectors(_n, _t);
    const bAxis = 3 - axis - tAxis;
    const bSign = Math.sign(_b.getComponent(bAxis));
    const limit = SPLAT_SIZE * 0.71 * scale;
    s.mat.uniforms.uBounds.value.set(
      -reach(pos, box, tAxis, -1, limit),
      reach(pos, box, tAxis, 1, limit),
      -reach(pos, box, bAxis, -bSign, limit),
      reach(pos, box, bAxis, bSign, limit),
    ).divideScalar(scale);
    return true;
  }

  // The spire whose crown is at `pos`, if any
  function crownAt(pos) {
    const sp = solidAt(pos, 0.12)?.spire;
    return sp?.shaft && pos.y > sp.orbY && Math.hypot(pos.x - sp.x, pos.z - sp.z) < sp.orbR ? sp : null;
  }

  let cursor = 0;

  /**
   * Spawn a radial web splat flush against a surface at `pos` with outward `normal`.
   * Returns a handle index so the caller can unpin it when the web releases.
   */
  function spawn(pos, normal, { charId = 'peter', scale = 1.0, life = 4.5, pinned = true, loose = false } = {}) {
    const st = getWebSilkStyle(charId);
    if (st.cable) return -1; // the grapple head marks the anchor itself
    const idx = cursor++ % poolSize;
    const s = slots[idx];

    if (normal && normal.lengthSq() > 0.25) _n.copy(normal).normalize();
    else _n.set(0, 1, 0);

    s.mesh.position.copy(pos);
    const spire = grid && crownAt(pos);
    s.mesh.geometry = spire ? spireWrapGeometry(spire) : quadGeo;
    s.mat.uniforms.uWrap.value = spire ? 1 : 0;
    if (spire) {
      s.mesh.position.set(spire.x, spire.orbY, spire.z);
      _t.set(1, 0, 0);
      _b.set(0, 1, 0);
      _n.set(0, 0, 1);
      s.mat.uniforms.uBounds.value.set(-1e3, 1e3, -1e3, 1e3);
    } else if (!grid || !seat(s, scale, loose)) {
      _t.set(0, 1, 0);
      if (Math.abs(_n.y) > 0.92) _t.set(1, 0, 0);
      _t.addScaledVector(_n, -_t.dot(_n)).normalize();
      _b.crossVectors(_n, _t);
      s.mat.uniforms.uBounds.value.set(-1e3, 1e3, -1e3, 1e3);
    }
    if (!spire) s.mesh.position.addScaledVector(_n, SPLAT_LIFT);
    s.mesh.quaternion.setFromRotationMatrix(_m.makeBasis(_t, _b, _n));
    s.mesh.scale.setScalar(spire ? 1 : scale);

    const u = s.mat.uniforms;
    u.uMap.value = spire ? wrapTexture : textures[Math.floor(Math.random() * textures.length)];
    u.uSpin.value = Math.random() * Math.PI * 2;
    u.uMirror.value = Math.random() < 0.5 ? -1 : 1;
    u.uBaseColor.value.set(st.baseColor[0], st.baseColor[1], st.baseColor[2]);
    u.uGrow.value = 0.18;
    u.uOpacity.value = 0.96;

    s.age = 0;
    s.life = life;
    s.pinned = pinned;
    s.active = true;
    s.mesh.visible = true;
    return idx;
  }

  function unpin(idx) {
    if (idx == null || idx < 0 || idx >= poolSize) return;
    slots[idx].pinned = false;
  }

  function update(dt) {
    for (let i = 0; i < poolSize; i++) {
      const s = slots[i];
      if (!s.active) continue;
      s.age += dt;

      // Fluid shoots out along the strands over the first 90 ms
      const g = Math.min(1.0, s.age / 0.09);
      s.mat.uniforms.uGrow.value = 0.18 + 0.94 * (1.0 - Math.pow(1.0 - g, 3.0));

      if (!s.pinned) {
        if (s.age >= s.life) {
          s.active = false;
          s.mesh.visible = false;
          continue;
        }
        // Hold crisp for most of its lifetime, then dry & dissolve in the final 1.2s
        const remain = s.life - s.age;
        const fade = remain < 1.2 ? Math.max(0, remain / 1.2) : 1.0;
        s.mat.uniforms.uOpacity.value = fade * fade * 0.96;
      }
    }
  }

  function dispose() {
    for (const s of slots) {
      scene.remove(s.mesh);
      s.mat.dispose();
    }
    quadGeo.dispose();
  }

  return { spawn, unpin, update, dispose };
}

// ---------------------------------------------------------------------------
// Realistic Silk Mist & Pressurized Web-Fluid Droplet Particles (NormalBlending)
// ---------------------------------------------------------------------------
const MIST_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;
  varying float vFogDepth;

  void main() {
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((aSize * 290.0) / max(0.8, -mvPos.z), 1.5, 34.0);
  }
`;

const MIST_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vFogDepth;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    // Soft translucent mist puff / tiny liquid-silk bead
    float soft = pow(1.0 - d, 1.85);
    vec3 col = vec3(0.76, 0.79, 0.84);
    float fogD = 0.0021 * vFogDepth;
    float fogFactor = clamp(1.0 - exp(-fogD * fogD), 0.0, 0.9);
    col = mix(col, vec3(0.055, 0.068, 0.115), fogFactor);
    gl_FragColor = vec4(col, soft * vAlpha * (1.0 - fogFactor * 0.5));
  }
`;

export function createWebMistPool(scene, maxParticles = 72, name = 'webMist') {
  const pos = new Float32Array(maxParticles * 3);
  const vel = new Float32Array(maxParticles * 3);
  const size = new Float32Array(maxParticles);
  const alpha = new Float32Array(maxParticles);
  const life = new Float32Array(maxParticles);
  const maxLife = new Float32Array(maxParticles);
  const baseAlpha = new Float32Array(maxParticles);
  const drag = new Float32Array(maxParticles);

  for (let i = 0; i < maxParticles; i++) pos[i * 3 + 1] = -1000;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));

  const mat = new THREE.ShaderMaterial({
    vertexShader: MIST_VERT,
    fragmentShader: MIST_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.name = name;
  points.frustumCulled = false;
  scene.add(points);

  let cursor = 0;
  const _u = new THREE.Vector3();
  const _v = new THREE.Vector3();
  const _d = new THREE.Vector3();

  function buildBasis(dir) {
    _d.copy(dir);
    if (_d.lengthSq() < 1e-5) _d.set(0, 1, 0);
    else _d.normalize();
    if (Math.abs(_d.y) < 0.92) _u.set(-_d.z, 0, _d.x).normalize();
    else _u.set(1, 0, 0);
    _v.crossVectors(_d, _u).normalize();
  }

  /**
   * Emit pressurized web-fluid spray mist from the wrist web-shooter nozzle.
   */
  // A grapple (`charId`) fires dry and bites without a splash.
  function emitMuzzle(origin, dir, baseVel = null, count = 12, charId = null) {
    if (isGrapple(charId)) return;
    buildBasis(dir);
    const bvx = baseVel ? baseVel.x * 0.45 : 0;
    const bvy = baseVel ? baseVel.y * 0.45 : 0;
    const bvz = baseVel ? baseVel.z * 0.45 : 0;

    for (let k = 0; k < count; k++) {
      const i = cursor++ % maxParticles;
      const isMist = k < count * 0.45;
      const ang = Math.random() * Math.PI * 2;
      const cone = (isMist ? 0.22 : 0.14) + Math.random() * (isMist ? 0.28 : 0.2);
      const fwd = isMist ? (2.5 + Math.random() * 5.0) : (6.5 + Math.random() * 9.5);
      const sx = Math.cos(ang) * cone * fwd;
      const sy = Math.sin(ang) * cone * fwd;

      pos[i * 3] = origin.x + _d.x * 0.08 + (_u.x * Math.cos(ang) + _v.x * Math.sin(ang)) * 0.03;
      pos[i * 3 + 1] = origin.y + _d.y * 0.08 + (_u.y * Math.cos(ang) + _v.y * Math.sin(ang)) * 0.03;
      pos[i * 3 + 2] = origin.z + _d.z * 0.08 + (_u.z * Math.cos(ang) + _v.z * Math.sin(ang)) * 0.03;

      vel[i * 3] = bvx + _d.x * fwd + _u.x * sx + _v.x * sy;
      vel[i * 3 + 1] = bvy + _d.y * fwd + _u.y * sx + _v.y * sy;
      vel[i * 3 + 2] = bvz + _d.z * fwd + _u.z * sx + _v.z * sy;

      size[i] = isMist ? (0.14 + Math.random() * 0.14) : (0.045 + Math.random() * 0.045);
      const dur = isMist ? (0.16 + Math.random() * 0.14) : (0.18 + Math.random() * 0.18);
      life[i] = dur;
      maxLife[i] = dur;
      baseAlpha[i] = isMist ? 0.36 : 0.68;
      alpha[i] = baseAlpha[i];
      drag[i] = isMist ? 6.5 : 3.2;
    }
  }

  /**
   * Emit silk fluid splash & surface dust when the web impacts the wall/roof.
   */
  function emitImpact(origin, normal, count = 14, charId = null) {
    if (isGrapple(charId)) return;
    buildBasis(normal || _d.set(0, 1, 0));
    for (let k = 0; k < count; k++) {
      const i = cursor++ % maxParticles;
      const ang = Math.random() * Math.PI * 2;
      const radial = 1.6 + Math.random() * 3.8;
      const bounce = 0.6 + Math.random() * 2.2;
      const isDroplet = k >= count * 0.4;

      pos[i * 3] = origin.x + _d.x * 0.05;
      pos[i * 3 + 1] = origin.y + _d.y * 0.05;
      pos[i * 3 + 2] = origin.z + _d.z * 0.05;

      const ca = Math.cos(ang) * radial;
      const sa = Math.sin(ang) * radial;
      vel[i * 3] = _d.x * bounce + _u.x * ca + _v.x * sa;
      vel[i * 3 + 1] = _d.y * bounce + _u.y * ca + _v.y * sa;
      vel[i * 3 + 2] = _d.z * bounce + _u.z * ca + _v.z * sa;

      size[i] = isDroplet ? (0.05 + Math.random() * 0.055) : (0.20 + Math.random() * 0.18);
      const dur = isDroplet ? (0.24 + Math.random() * 0.22) : (0.22 + Math.random() * 0.18);
      life[i] = dur;
      maxLife[i] = dur;
      baseAlpha[i] = isDroplet ? 0.72 : 0.32;
      alpha[i] = baseAlpha[i];
      drag[i] = isDroplet ? 2.4 : 5.2;
    }
  }

  /**
   * Rain water thrown up off the street by a hero skimming past: two round droplets, and a faint puff
   * of spray with every other call. `origin` is at the feet, `vel` the hero's velocity.
   */
  let puff = false;
  function emitSpray(origin, vel0) {
    puff = !puff;
    for (let k = 0; k < (puff ? 3 : 2); k++) {
      const i = cursor++ % maxParticles;
      const mist = k === 2;
      pos[i * 3] = origin.x + (Math.random() - 0.5) * 0.45;
      pos[i * 3 + 1] = Math.max(0.08, origin.y - 0.1);
      pos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.45;
      const drift = mist ? 0.12 : -0.12 - Math.random() * 0.12, side = mist ? 1.2 : 3.2;
      vel[i * 3] = vel0.x * drift + (Math.random() - 0.5) * side;
      vel[i * 3 + 1] = mist ? 1 + Math.random() : 1.6 + Math.random() * 2.6;
      vel[i * 3 + 2] = vel0.z * drift + (Math.random() - 0.5) * side;
      size[i] = mist ? 0.45 + Math.random() * 0.3 : 0.06 + Math.random() * 0.06;
      life[i] = maxLife[i] = mist ? 0.3 + Math.random() * 0.2 : 0.24 + Math.random() * 0.22;
      alpha[i] = baseAlpha[i] = mist ? 0.22 : 0.85;
      drag[i] = mist ? 4.5 : 1.2;
    }
  }

  function update(dt) {
    let dirty = false;
    for (let i = 0; i < maxParticles; i++) {
      if (life[i] <= 0) {
        if (alpha[i] !== 0) {
          alpha[i] = 0;
          pos[i * 3 + 1] = -1000;
          dirty = true;
        }
        continue;
      }
      dirty = true;
      life[i] -= dt;
      if (life[i] <= 0) {
        alpha[i] = 0;
        pos[i * 3 + 1] = -1000;
        continue;
      }
      const k = Math.exp(-drag[i] * dt);
      vel[i * 3] *= k;
      vel[i * 3 + 1] = vel[i * 3 + 1] * k - 5.5 * dt;
      vel[i * 3 + 2] *= k;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      // Mist puffs expand softly as they dissipate
      if (drag[i] > 4.0) size[i] += dt * 0.45;
      const f = life[i] / (maxLife[i] || 0.2);
      alpha[i] = baseAlpha[i] * f * f;
    }
    if (dirty) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
    }
  }

  function dispose() {
    scene.remove(points);
    geo.dispose();
    mat.dispose();
  }

  return { emitMuzzle, emitImpact, emitSpray, update, dispose };
}

// ---------------------------------------------------------------------------
// Wall-Clearance Helpers (Zero-Alloc) for Active, Detached, Pull & Remote Webs
// ---------------------------------------------------------------------------
const _segBox = new THREE.Box3();

export function queryPolylineBoxes(pts, count, expand, grid, out) {
  out.length = 0;
  if (!grid || count <= 0) return out;
  const p0 = pts[0];
  let minX = p0.x, minY = p0.y, minZ = p0.z;
  let maxX = p0.x, maxY = p0.y, maxZ = p0.z;
  for (let i = 1; i < count; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x; else if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; else if (p.y > maxY) maxY = p.y;
    if (p.z < minZ) minZ = p.z; else if (p.z > maxZ) maxZ = p.z;
  }
  _segBox.min.set(minX - expand, minY - expand, minZ - expand);
  _segBox.max.set(maxX + expand, maxY + expand, maxZ + expand);
  return grid.queryAABB(_segBox, out);
}

export function pushPointOutOfBoxes(p, boxes, pad = 0.03) {
  let moved = false;
  for (let pass = 0; pass < 2; pass++) {
    let any = false;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const minX = b.min.x - pad, maxX = b.max.x + pad;
      const minY = b.min.y - pad, maxY = b.max.y + pad;
      const minZ = b.min.z - pad, maxZ = b.max.z + pad;
      if (p.x <= minX || p.x >= maxX || p.y <= minY || p.y >= maxY || p.z <= minZ || p.z >= maxZ) continue;
      const dx0 = p.x - minX, dx1 = maxX - p.x;
      const dy0 = p.y - minY, dy1 = maxY - p.y;
      const dz0 = p.z - minZ, dz1 = maxZ - p.z;
      let best = dx0, axis = 0, val = minX;
      if (dx1 < best) { best = dx1; axis = 0; val = maxX; }
      if (dy0 < best) { best = dy0; axis = 1; val = minY; }
      if (dy1 < best) { best = dy1; axis = 1; val = maxY; }
      if (dz0 < best) { best = dz0; axis = 2; val = minZ; }
      if (dz1 < best) { best = dz1; axis = 2; val = maxZ; }
      if (axis === 0) p.x = val;
      else if (axis === 1) p.y = val;
      else p.z = val;
      any = true;
      moved = true;
    }
    if (!any) break;
  }
  return moved;
}

/**
 * Clamp `target` along the segment `base -> target` so it never crosses into any box in `boxes`.
 * Keeps visual sag / wave / whip flush against walls and roofs instead of clipping through them.
 */
export function clampDisplacementAgainstBoxes(base, target, boxes, pad = 0.03) {
  if (!boxes || boxes.length === 0) return false;
  const dx = target.x - base.x;
  const dy = target.y - base.y;
  const dz = target.z - base.z;
  let bestT = 1.0;

  if (dx * dx + dy * dy + dz * dz > 1e-10) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const minX = b.min.x - pad, maxX = b.max.x + pad;
      const minY = b.min.y - pad, maxY = b.max.y + pad;
      const minZ = b.min.z - pad, maxZ = b.max.z + pad;
      let tmin = 0.0, tmax = bestT;

      if (Math.abs(dx) < 1e-9) {
        if (base.x < minX || base.x > maxX) continue;
      } else {
        let t1 = (minX - base.x) / dx, t2 = (maxX - base.x) / dx;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) continue;
      }

      if (Math.abs(dy) < 1e-9) {
        if (base.y < minY || base.y > maxY) continue;
      } else {
        let t1 = (minY - base.y) / dy, t2 = (maxY - base.y) / dy;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) continue;
      }

      if (Math.abs(dz) < 1e-9) {
        if (base.z < minZ || base.z > maxZ) continue;
      } else {
        let t1 = (minZ - base.z) / dz, t2 = (maxZ - base.z) / dz;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) continue;
      }

      if (tmin > 0 && tmin < bestT) bestT = tmin;
    }
  }

  let clamped = false;
  if (bestT < 1.0) {
    target.set(base.x + dx * bestT, base.y + dy * bestT, base.z + dz * bestT);
    clamped = true;
  }
  if (pushPointOutOfBoxes(target, boxes, pad)) clamped = true;
  return clamped;
}

// ---------------------------------------------------------------------------
// Detached Whipping Silk Trail Pool (Natural Drift & Curl on Web Release)
// ---------------------------------------------------------------------------
export function createDetachedWebPool(scene, poolSize = 3, segs = WEB_SEGMENTS, grid = null) {
  const _hits = [];
  const _old = new THREE.Vector3();
  const _mid = new THREE.Vector3();
  const trails = [];
  for (let i = 0; i < poolSize; i++) {
    const geo = createSilkTubeGeometry(segs, WISP_SIDES);
    const mat = createSilkMaterial({ isWisp: false, depthWrite: false });
    mat.uniforms.uMinAngularRadius.value = 0.00085;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    const base = [];
    const cur = [];
    for (let j = 0; j <= segs; j++) {
      base.push(new THREE.Vector3());
      cur.push(new THREE.Vector3());
    }
    trails.push({
      geo,
      mat,
      mesh,
      hook: createGrappleHook(scene),
      reel: false,
      carry: new THREE.Vector3(),
      base,
      cur,
      vel: new THREE.Vector3(),
      wx: 1,
      wz: 0,
      age: 99,
      dur: 0.55,
      length: 10,
      radius: 0.016,
      active: false,
      seed: i * 1.9,
    });
  }

  let cursor = 0;

  function spawn(pts, handVel, { charId = 'peter', length = 12, dur = 0.52 } = {}) {
    const tr = trails[cursor++ % poolSize];
    const st = getWebSilkStyle(charId);
    for (let j = 0; j <= segs; j++) {
      tr.base[j].copy(pts[j]);
      tr.cur[j].copy(pts[j]);
    }
    tr.vel.copy(handVel).multiplyScalar(0.32);
    const dx = pts[segs].x - pts[0].x;
    const dz = pts[segs].z - pts[0].z;
    const l = Math.hypot(dx, dz) || 1;
    tr.wx = -dz / l;
    tr.wz = dx / l;
    tr.age = 0;
    tr.dur = dur;
    tr.length = Math.max(0.5, length);
    tr.radius = st.radius * 0.92;
    tr.seed = Math.random() * 20;
    tr.active = true;
    // A grapple lets go and winds back into the gauntlet, travelling on with the hand.
    tr.reel = !!st.cable;
    tr.carry.copy(handVel);
    if (tr.reel) tr.dur = Math.min(dur, 0.3);

    const u = tr.mat.uniforms;
    u.uBaseColor.value.set(st.baseColor[0], st.baseColor[1], st.baseColor[2]);
    u.uSheenColor.value.set(st.sheenColor[0], st.sheenColor[1], st.sheenColor[2]);
    u.uLength.value = tr.length;
    u.uTwist.value = st.twist;
    u.uRoughness.value = st.roughness;
    u.uTension.value = 0.0;
    u.uSheenBoost.value = 0.0;
    u.uNominalRadius.value = tr.radius;
    tr.mesh.visible = true;
  }

  function update(dt) {
    for (let i = 0; i < poolSize; i++) {
      const tr = trails[i];
      if (!tr.active) continue;
      tr.age += dt;
      if (tr.age >= tr.dur) {
        tr.active = false;
        tr.mesh.visible = false;
        tr.hook.hide();
        continue;
      }
      const u = tr.age / tr.dur;
      if (tr.reel) {
        reelIn(tr, u, dt);
        continue;
      }
      // Air drag slows the detached silk whip, gravity pulls it downward
      const dragK = Math.exp(-3.5 * dt);
      tr.vel.x *= dragK;
      tr.vel.z *= dragK;
      tr.vel.y = tr.vel.y * dragK - 11.0 * dt;

      if (grid) {
        const expand = Math.max(1.2, tr.vel.length() * dt + 0.85);
        queryPolylineBoxes(tr.base, segs + 1, expand, grid, _hits);
      } else {
        _hits.length = 0;
      }

      for (let j = 0; j <= segs; j++) {
        const t = j / segs;
        const b = tr.base[j];
        _old.copy(b);
        // Loose hand end (t=0) whips freely; anchor end (t=1) stays pinned to wall
        const free = Math.pow(1 - t, 1.35);
        b.x += tr.vel.x * dt * free;
        b.y += tr.vel.y * dt * free - 2.6 * dt * Math.sin(Math.PI * t);
        b.z += tr.vel.z * dt * free;
        if (b.y < 0.03) b.y = 0.03;
        if (_hits.length > 0 && j < segs) {
          clampDisplacementAgainstBoxes(_old, b, _hits, 0.035);
          if (b.y < 0.03) b.y = 0.03;
        }
        // Traveling whip & organic silk flutter
        const whip = Math.sin(t * 11.0 - u * 16.0 + tr.seed) * free * (0.55 * u);
        const curl = Math.cos(t * 18.0 + u * 9.0) * free * 0.14 * u;
        tr.cur[j].set(
          b.x + tr.wx * whip + curl,
          Math.max(0.03, b.y + whip * 0.3),
          b.z + tr.wz * whip - curl,
        );
        if (_hits.length > 0 && j < segs) {
          clampDisplacementAgainstBoxes(b, tr.cur[j], _hits, 0.035);
          if (tr.cur[j].y < 0.03) tr.cur[j].y = 0.03;
        }
      }

      // Prevent chord-cutting across 90-degree building corners between adjacent detached trail vertices
      if (_hits.length > 0) {
        for (let pass = 0; pass < 2; pass++) {
          let adjusted = false;
          for (let j = 0; j < segs; j++) {
            const a = tr.cur[j], c = tr.cur[j + 1];
            _mid.set((a.x + c.x) * 0.5, (a.y + c.y) * 0.5, (a.z + c.z) * 0.5);
            _old.copy(_mid);
            if (pushPointOutOfBoxes(_mid, _hits, 0.035)) {
              const dx = _mid.x - _old.x, dy = _mid.y - _old.y, dz = _mid.z - _old.z;
              a.x += dx; a.y += dy; a.z += dz;
              if (j + 1 < segs) { c.x += dx; c.y += dy; c.z += dz; }
              adjusted = true;
            }
          }
          if (!adjusted) break;
        }
      }

      const thin = tr.radius * (1.0 - u * 0.45);
      writeSilkTube(tr.geo, tr.cur, segs, WISP_SIDES, thin, (t) => 0.7 + 0.3 * Math.sin(Math.PI * t));
      tr.mat.uniforms.uNominalRadius.value = thin;
      tr.mat.uniforms.uOpacity.value = (1.0 - u) * (1.0 - u) * 0.85;
    }
  }

  // The free end races back toward the hand, the slack line sagging as it goes.
  function reelIn(tr, u, dt) {
    const wound = u * u * (3 - 2 * u);
    for (let j = 0; j <= segs; j++) tr.base[j].addScaledVector(tr.carry, dt);
    const hand = tr.base[0];
    for (let j = 0; j <= segs; j++) {
      const t = j / segs;
      tr.cur[j].lerpVectors(hand, tr.base[j], 1 - wound);
      tr.cur[j].y = Math.max(0.03, tr.cur[j].y - 0.6 * Math.sin(Math.PI * t) * wound * (1 - wound));
    }
    writeSilkTube(tr.geo, tr.cur, segs, WISP_SIDES, tr.radius, cableProfile);
    tr.mat.uniforms.uNominalRadius.value = tr.radius;
    tr.mat.uniforms.uOpacity.value = 0.95;
    if (tr.cur[segs].distanceToSquared(hand) > 0.04) tr.hook.place(tr.cur[segs], tr.cur[Math.max(0, segs - 3)], 0);
    else tr.hook.hide();
  }

  function dispose() {
    for (const tr of trails) {
      scene.remove(tr.mesh);
      tr.hook.dispose();
      tr.geo.dispose();
      tr.mat.dispose();
    }
  }

  return { spawn, update, dispose };
}
