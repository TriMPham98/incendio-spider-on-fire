import * as THREE from 'three';
import { getCharacterStyle } from './attackData.js';

// ===========================================================================
// Animated per-hero energy: Miles venom lightning, Gwen silk ribbons, Noir ink,
// Peter web strands, Incendio flame. One shader body, four shapes:
//   RIBBON  melee slash trails and spin bands (uv.x along the strike)
//   DISC    ground shockwaves, and camera-facing impact flashes (BILLBOARD)
//   PLUME   strands thrown from the feet on a jump (billboarded in the vertex shader)
//   DOME    area-special shell
// Output is premultiplied: rgb alone adds light, alpha darkens. That lets ink and
// dark tails show up without switching blend modes.
// ===========================================================================

const STYLE_INDEX = { miles: 0, gwen: 1, noir: 2, peter: 3, incendio: 4 };
const PLUME_STRANDS = 9;
const PLUME_SEGS = 18;

const VERT = /* glsl */ `
  uniform int uStyle;
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vN;
  varying vec3 vView;
  varying float vStrand;

  #ifdef PLUME
  attribute vec4 aStrand; // angle, spread, length, id
  attribute vec2 aAlong;  // t, side
  vec3 strandAt(float t) {
    float ang = aStrand.x + uSeed;
    float spread = aStrand.y;
    float len = aStrand.z;
    if (uStyle == 1) { ang += t * 4.2; spread *= 0.8; }             // silk winds round the launch line
    if (uStyle == 2) { ang += sin(t * 3.0 + aStrand.w) * 0.5; spread *= 1.35; len *= 0.8; }
    if (uStyle == 4) { ang += sin(t * 7.0 - uTime * 9.0 + aStrand.w * 2.0) * 0.22; }
    float out_ = 0.1 + spread * pow(t, 0.75);
    return vec3(cos(ang) * out_, -len * t, sin(ang) * out_);
  }
  #endif

  void main() {
    vUv = uv;
    vPos = position;
    vN = normalize(normalMatrix * normal);
    vStrand = 0.0;
    vec4 mv;
    #if defined(PLUME)
      float t = aAlong.x;
      vec4 a = modelViewMatrix * vec4(strandAt(t), 1.0);
      vec4 b = modelViewMatrix * vec4(strandAt(t + 0.03), 1.0);
      vec3 side = normalize(cross(b.xyz - a.xyz, a.xyz) + vec3(1e-5, 0.0, 0.0));
      float scale = length(modelMatrix[0].xyz);
      float width = uStyle == 2 ? 0.2 : uStyle == 4 ? 0.17 : 0.13;
      a.xyz += side * aAlong.y * width * scale * (0.55 + 0.45 * sin(3.14159 * min(1.0, t + 0.2)));
      mv = a;
      vUv = vec2(t, aAlong.y * 0.5 + 0.5);
      vStrand = aStrand.w;
    #elif defined(BILLBOARD)
      mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float s = length(modelMatrix[0].xyz);
      mv.xy += position.xz * s;
      mv.z += 0.35; // sit just in front of the body that was hit
    #else
      mv = modelViewMatrix * vec4(position, 1.0);
    #endif
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform int uStyle;
  uniform float uTime;
  uniform float uSeed;
  uniform float uProgress;
  uniform float uOpacity;
  uniform float uDir;    // +1 / -1: which way a slash travels
  uniform float uWrap;   // 1 = closed spin band
  uniform float uTile;   // pattern repeats along a ribbon
  uniform float uDark;   // how much of the tail goes dark
  uniform vec3 uHot;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform vec3 uInk;
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vN;
  varying vec3 vView;
  varying float vStrand;

  const float TAU = 6.2831853;

  float hash1(float n) { return fract(sin(n * 127.1 + uSeed * 3.7) * 43758.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x),
               mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.3 + noise(p * 4.3 + 1.9) * 0.15;
  }
  // Straight segments between random heights, -1..1: the corners are what read as lightning.
  // wrap keeps it seamless round a circle.
  float jag(float x, float wrap, float seed) {
    float i = floor(x);
    return mix(hash1(mod(i, wrap) + seed), hash1(mod(i + 1.0, wrap) + seed), fract(x)) * 2.0 - 1.0;
  }
  float line(float d, float w) { return 1.0 - smoothstep(w * 0.35, w, abs(d)); }
  float halo(float d, float w) { return w / (abs(d) + w); }

  // core = white-hot, glow = hero color, ink = darkening. x along, y across (-1..1).
  vec3 strip(float x, float y, float id) {
    float core = 0.0, glow = 0.0, ink = 0.0;
    float edge = 1.0 - smoothstep(0.7, 1.0, abs(y));
    if (uStyle == 0) {
      float beat = floor(uTime * 22.0) * 13.0 + id * 31.0;
      float d = y - jag(x * 9.0, 997.0, beat) * 0.5;
      float e = y - jag(x * 14.0, 997.0, beat + 57.0) * 0.8;
      core = line(d, 0.15) + line(e, 0.07) * 0.6;
      glow = halo(d, 0.13) * 0.9 + halo(e, 0.06) * 0.5;
    } else if (uStyle == 1) {
      for (int i = 0; i < 4; i++) {
        float k = float(i);
        float c = sin(x * (7.0 + k) - uTime * 7.0 + k * 1.7 + id) * (0.28 + 0.14 * k);
        core += line(y - c, 0.055) * 0.75;
        glow += halo(y - c, 0.05) * 0.3;
      }
      glow += (0.5 + 0.5 * sin(x * 9.0 - uTime * 7.0 + y * 3.0)) * 0.28;
    } else if (uStyle == 2) {
      float n = fbm(vec2(x * 5.0 - uTime * 2.2 + id * 5.0, y * 1.6 + id)) + (1.0 - abs(y)) * 0.45;
      ink = smoothstep(0.6, 0.78, n);
      core = smoothstep(0.54, 0.6, n) * (1.0 - smoothstep(0.62, 0.72, n)) * 0.6;
      glow = core * 0.5;
    } else if (uStyle == 3) {
      float sway = sin(x * 8.0 - uTime * 10.0 + id) * 0.08;
      float cell = fract(x * 11.0 + y * y * 0.35) - 0.5; // cross threads sag between the long ones
      core = line(y - sway, 0.07) + line(abs(y) - 0.68 - sway, 0.07) + line(cell, 0.1) * step(abs(y), 0.7) * 0.7;
      glow = halo(abs(y) - 0.68, 0.1) * 0.55 + halo(y, 0.1) * 0.35;
    } else {
      float n = fbm(vec2(x * 6.0 - uTime * 5.0 + id * 3.0, y * 2.2 - uTime * 1.5));
      float heat = (1.0 - abs(y)) * 0.75 + n * 0.85 - 0.35;
      core = smoothstep(0.55, 0.8, heat);
      glow = smoothstep(0.16, 0.5, heat) * 1.1;
      ink = smoothstep(0.05, 0.2, heat) * (1.0 - smoothstep(0.2, 0.4, heat)) * 0.4;
    }
    return vec3(core, glow, ink) * edge;
  }

  // front = how far the wave has travelled (0..1), dir = unit direction, r = distance.
  vec3 wave(vec2 dir, float r, float front, float rim) {
    float a = atan(dir.y, dir.x) / TAU + 0.5;
    float core = 0.0, glow = 0.0, ink = 0.0;
    float n = fbm(dir * 2.6 + uSeed * 5.0);
    if (uStyle == 0) {
      float beat = floor(uTime * 18.0) * 7.0;
      float lead = front * 0.94 + jag(a * 44.0, 44.0, beat) * 0.045 - r;
      float q = a * 11.0 + jag(r * 13.0, 997.0, floor(a * 11.0) * 17.0 + beat) * 0.3;
      float d = (fract(q) - 0.5) * r * 0.57;
      float reach = smoothstep(front * 0.1, front * 0.45, r) * step(r, front * (0.7 + 0.3 * hash1(floor(a * 11.0))));
      core = line(lead, 0.022) * rim + line(d, 0.014) * reach;
      glow = halo(lead, 0.022) * rim * step(r, front + 0.05) + halo(d, 0.016) * reach * 0.8;
    } else if (uStyle == 1) {
      float swirl = a * 5.0 - r * 1.7 + uTime * 0.7;
      float behind = smoothstep(front - 0.6, front, r) * step(r, front);
      for (int i = 0; i < 3; i++) {
        float d = (fract(swirl + float(i) * 0.07) - 0.5) * r;
        core += line(d, 0.02) * behind * 0.8;
        glow += halo(d, 0.025) * behind * 0.4;
      }
      float petal = front * (0.9 + 0.07 * sin(a * TAU * 5.0 + uTime * 5.0)) - r;
      core += line(petal, 0.016) * rim;
      glow += halo(petal, 0.03) * rim * 0.8;
    } else if (uStyle == 2) {
      float d = front * (0.62 + 0.55 * n) - r + (fbm(dir * r * 9.0 + uSeed) - 0.5) * 0.14;
      float hole = smoothstep(uProgress * 0.6 - 0.15, uProgress * 0.6 + 0.2, r + n * 0.15);
      ink = smoothstep(0.0, 0.035, d) * hole;
      core = line(d, 0.022) * (0.35 + 0.65 * rim);
      glow = halo(d, 0.02) * 0.45;
    } else if (uStyle == 3) {
      float spokes = 13.0;
      float q = fract(a * spokes) - 0.5;
      float shown = step(r, front) * smoothstep(front - 0.75, front - 0.1, r);
      float spoke = (0.5 - abs(q)) * r * TAU / spokes;
      float thread = fract(r * (1.0 + 0.55 * (0.25 - q * q)) * 8.0) - 0.5;
      core = (line(spoke, 0.013) + line(thread, 0.1) * 0.75) * shown;
      glow = (halo(spoke, 0.014) * 0.5 + halo(thread, 0.08) * 0.3) * shown;
      float lead = front * (1.0 - 0.3 * (0.25 - q * q)) - r;
      core += line(lead, 0.018) * rim;
      glow += halo(lead, 0.025) * rim * step(r, front + 0.02);
    } else {
      float lick = fbm(vec2(r * 6.0 - uTime * 4.0, uSeed) + dir * 3.2);
      float d = front * (0.78 + 0.34 * lick) - r;
      float flame = smoothstep(0.0, 0.05, d) * (1.0 - smoothstep(0.05, 0.3, d));
      float crack = 1.0 - smoothstep(0.0, 0.05, abs(fbm(dir * r * 5.0 + uSeed) - 0.5));
      float behind = smoothstep(0.1, 0.25, d) * smoothstep(0.05, 0.3, r);
      core = flame * lick * 0.9;
      glow = flame * 1.1 + crack * behind * 0.8;
      ink = behind * 0.35;
    }
    glow *= 1.0 - smoothstep(front, front + 0.1, r); // nothing glows ahead of the wave
    return vec3(core, glow, ink);
  }

  void main() {
    vec3 e = vec3(0.0);
    float shift = 0.0; // 0 at the leading edge, 1 in the tail
    float fade = 1.0;

    #if defined(RIBBON) || defined(PLUME)
      float y = vUv.y * 2.0 - 1.0;
      float x = uDir > 0.0 ? vUv.x : 1.0 - vUv.x;
      #ifdef PLUME
        float head = (1.0 - pow(1.0 - uProgress, 2.2)) * 1.5;
        float lag = head - x;
        float tail = 0.95;
        fade = smoothstep(0.0, 0.1, x) * (1.0 - smoothstep(0.5, 1.0, uProgress));
      #else
        float head = uWrap > 0.5 ? uProgress * 1.6 : (1.0 - pow(1.0 - uProgress, 1.7)) * 1.55;
        float lag = uWrap > 0.5 ? fract(head - x) : head - x;
        float tail = uWrap > 0.5 ? 0.95 : 0.7;
      #endif
      float k = clamp(lag / tail, 0.0, 1.0);
      shift = k;
      float env = smoothstep(0.0, 0.035, lag) * (1.0 - k);
      // Pointed at the leading tip, narrowing again behind it
      y /= mix(1.0, 0.45, k) * sqrt(smoothstep(0.0, 0.16, lag) + 0.002);
      #ifdef PLUME
        y /= sqrt(smoothstep(0.0, 0.25, 1.0 - x) + 0.002);
      #endif
      if (env <= 0.003 || abs(y) > 1.0) discard;
      e = strip(x * uTile, y, vStrand);
      float lead = exp(-lag * 16.0) * (1.0 - y * y);
      e.x += lead * (uStyle == 2 ? 0.25 : 0.7);
      e.z += k * (1.0 - abs(y)) * uDark;
      fade *= pow(env, 0.7);
    #elif defined(DISC)
      vec2 p = vPos.xz;
      float r = length(p);
      if (r > 1.0) discard;
      float front = 1.0 - pow(1.0 - uProgress, 2.6);
      #ifdef BILLBOARD
        // Uneven spikes, so a hit reads as a burst and never as a ring
        float spin = atan(p.y, p.x) / TAU + 0.5;
        float spike = 0.5 + 0.5 * jag(spin * 18.0, 18.0, 3.0);
        float reach = 0.35 + 0.65 * spike * spike;
        vec2 dir = p / max(r, 1e-4);
        e = wave(dir, r, front * 0.95, 0.0);
        e *= 1.0 - smoothstep(reach * front * 0.45, reach * front, r);
        float pop = exp(-r * 9.0) * (1.0 - uProgress);
        e.x += pop * (uStyle == 2 ? 0.5 : 1.6);
        e.y += exp(-r * 4.0) * (1.0 - r) * (1.0 - r) * (1.0 - uProgress) * 0.6;
      #else
        e = wave(p / max(r, 1e-4), r, front * 0.95, 1.0);
        e.z += smoothstep(0.0, 0.5, front - r) * smoothstep(0.0, 0.2, r) * uDark * 0.6;
      #endif
      shift = clamp((front - r) * 1.8, 0.0, 1.0);
      fade = (1.0 - smoothstep(0.45, 1.0, uProgress)) * (1.0 - smoothstep(0.9, 1.0, r));
    #else
      vec3 nrm = normalize(vPos);
      float rimV = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 2.5);
      vec2 q = vec2(atan(nrm.z, nrm.x) / TAU + 0.5, nrm.y);
      float vein;
      if (uStyle == 3) {
        float lat = fract(asin(clamp(nrm.y, -1.0, 1.0)) * 4.0 + 0.35 * abs(fract(q.x * 14.0) - 0.5)) - 0.5;
        vein = line((fract(q.x * 14.0) - 0.5) * max(0.15, sqrt(1.0 - nrm.y * nrm.y)), 0.05) + line(lat, 0.06);
      } else {
        // Crawl over the surface from two projections so there is no seam
        float beat = uStyle == 0 ? floor(uTime * 16.0) * 0.7 : uTime * 1.6;
        float n1 = fbm(nrm.xy * 3.6 + beat) * 0.5 + fbm(nrm.zy * 3.6 - beat) * 0.5;
        vein = 1.0 - smoothstep(0.0, uStyle == 0 ? 0.022 : 0.07, abs(n1 - 0.5));
      }
      e = vec3(vein * 0.6, rimV * 0.55 + vein * 0.45, 0.0);
      shift = clamp(0.5 - nrm.y * 0.6 + uProgress * 0.4, 0.0, 1.0);
      fade = (1.0 - smoothstep(0.35, 1.0, uProgress)) * smoothstep(0.0, 0.1, uProgress);
    #endif

    #if defined(DOME) || (defined(DISC) && !defined(BILLBOARD))
      fade *= smoothstep(1.5, 5.5, length(vView)); // big shapes reach the camera; never white out the view
    #endif

    vec3 tint = mix(uA, uB, smoothstep(0.1, 0.85, shift));
    float inkA = clamp(e.z, 0.0, 0.9);
    vec3 col = uInk * inkA + tint * e.y * 1.25 + mix(uHot, tint, shift * 0.6) * min(e.x, 1.6) * 1.7;
    float alpha = clamp(inkA + min(e.x, 1.0) * 0.4, 0.0, 1.0);
    float o = fade * uOpacity;
    gl_FragColor = vec4(col * o, alpha * o);
  }
`;

function makeMaterial(defines) {
  return new THREE.ShaderMaterial({
    defines,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uStyle: { value: 4 },
      uTime: { value: 0 },
      uSeed: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 1 },
      uDir: { value: 1 },
      uWrap: { value: 0 },
      uTile: { value: 1 },
      uDark: { value: 0.3 },
      uHot: { value: new THREE.Color() },
      uA: { value: new THREE.Color() },
      uB: { value: new THREE.Color() },
      uInk: { value: new THREE.Color() },
    },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

// Grid strip helper: rows of (inner, outer) vertices with uv.x along and uv.y across
function stripGeometry(segs, place) {
  const pos = new Float32Array((segs + 1) * 6);
  const uv = new Float32Array((segs + 1) * 4);
  const idx = [];
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    place(f, 0, pos, i * 6);
    place(f, 1, pos, i * 6 + 3);
    uv.set([f, 0, f, 1], i * 4);
    if (i < segs) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Crescent centred on +Z. The inner edge lifts so it never vanishes edge-on.
function slashGeometry() {
  const sweep = Math.PI * 1.25;
  return stripGeometry(40, (f, outer, p, o) => {
    const ang = (f - 0.5) * sweep;
    const r = outer ? 1 : 1 - 0.42 * Math.sin(Math.PI * f);
    p[o] = Math.sin(ang) * r;
    p[o + 1] = outer ? 0 : 0.26 * Math.sin(Math.PI * f);
    p[o + 2] = Math.cos(ang) * r;
  });
}

function spinGeometry() {
  return stripGeometry(72, (f, outer, p, o) => {
    const ang = f * Math.PI * 2;
    const r = outer ? 1 : 0.84;
    p[o] = Math.sin(ang) * r;
    p[o + 1] = outer ? 0.1 : -0.1;
    p[o + 2] = Math.cos(ang) * r;
  });
}

function plumeGeometry() {
  const n = PLUME_STRANDS * (PLUME_SEGS + 1) * 2;
  const strand = new Float32Array(n * 4);
  const along = new Float32Array(n * 2);
  const idx = [];
  let v = 0;
  for (let s = 0; s < PLUME_STRANDS; s++) {
    // Uneven lengths and spreads, fixed here; uSeed turns the whole set per burst
    const ang = (s / PLUME_STRANDS) * Math.PI * 2 + Math.sin(s * 5.1) * 0.3;
    const spread = 0.28 + 0.3 * Math.abs(Math.sin(s * 2.3 + 0.4));
    const len = 0.62 + 0.38 * Math.abs(Math.cos(s * 1.9));
    for (let i = 0; i <= PLUME_SEGS; i++) {
      for (const side of [-1, 1]) {
        strand.set([ang, spread, len, s], v * 4);
        along.set([i / PLUME_SEGS, side], v * 2);
        v++;
      }
      if (i < PLUME_SEGS) {
        const a = v - 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aStrand', new THREE.BufferAttribute(strand, 4));
  g.setAttribute('aAlong', new THREE.BufferAttribute(along, 2));
  g.setIndex(idx);
  return g;
}

const _up = new THREE.Vector3(0, 1, 0);
const _white = new THREE.Color(0xffffff);
const _tmp = new THREE.Color();

export function createEnergyVfx(scene) {
  const discGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const geos = {
    slash: slashGeometry(),
    spin: spinGeometry(),
    plume: plumeGeometry(),
    dome: new THREE.SphereGeometry(1, 32, 20),
    disc: discGeo,
    flash: discGeo,
  };
  const defines = {
    slash: { RIBBON: 1 }, spin: { RIBBON: 1 }, plume: { PLUME: 1 },
    dome: { DOME: 1 }, disc: { DISC: 1 }, flash: { DISC: 1, BILLBOARD: 1 },
  };
  const all = [];
  let time = 0;

  function make(shape) {
    const mesh = new THREE.Mesh(geos[shape], makeMaterial(defines[shape]));
    mesh.visible = false;
    mesh.renderOrder = 3;
    // The vertex shader moves these away from their stored bounds
    if (shape === 'plume' || shape === 'flash') mesh.frustumCulled = false;
    scene.add(mesh);
    all.push(mesh);
    return { mesh, u: mesh.material.uniforms, age: 1, dur: 0 };
  }

  // Held shapes follow the hero and are driven by attack progress every frame
  const held = { slash: [make('slash'), make('slash')], spin: [make('spin'), make('spin')], dome: [make('dome')] };
  // Timed shapes stay where they were spawned
  const pools = {
    disc: [make('disc'), make('disc')],
    plume: [make('plume'), make('plume'), make('plume')],
    flash: [make('flash'), make('flash'), make('flash'), make('flash')],
  };
  const cursor = { disc: 0, plume: 0, flash: 0 };

  function paint(u, charId, jump = false) {
    const st = getCharacterStyle(charId);
    u.uStyle.value = STYLE_INDEX[st.id];
    u.uA.value.setHex(st.primaryHex);
    u.uB.value.setHex(st.id === 'noir' ? st.accentHex : st.secondaryHex);
    u.uInk.value.setHex(0x08080c);
    u.uDark.value = st.id === 'noir' ? 0.5 : 0.28;
    if (jump && st.id === 'miles') {
      // Miles jumps in suit crimson and black; gold and cyan stay with his attacks
      u.uA.value.setHex(st.accentHex);
      u.uB.value.setHex(0x5a0810);
      u.uDark.value = 0.75;
    }
    u.uHot.value.copy(u.uA.value).lerp(_white, 0.6);
    if (st.id === 'incendio') {
      // Fire leads yellow and cools through orange to red
      u.uHot.value.setHex(st.secondaryHex).lerp(_white, 0.3);
      u.uA.value.setHex(st.secondaryHex).lerp(_tmp.setHex(st.primaryHex), 0.5);
      u.uB.value.setHex(st.accentHex);
    }
  }

  function spawn(kind, origin, charId, size, dur, jump) {
    const e = pools[kind][cursor[kind]++ % pools[kind].length];
    paint(e.u, charId, jump);
    e.u.uSeed.value = Math.random() * 10;
    e.u.uProgress.value = 0;
    e.age = 0;
    e.dur = dur;
    e.mesh.position.copy(origin);
    e.mesh.scale.setScalar(size);
    e.mesh.visible = true;
    return e;
  }

  return {
    /** Wave spreading along the ground. */
    groundWave(origin, charId, radius, dur) {
      spawn('disc', origin, charId, radius, dur, false);
    },
    /** Strands thrown out opposite to `launch` (unit vector). */
    plume(origin, charId, launch, size, dur) {
      const e = spawn('plume', origin, charId, size, dur, true);
      e.mesh.quaternion.setFromUnitVectors(_up, launch);
    },
    /** Short camera-facing flash where a blow lands. */
    flash(origin, charId, size, dur) {
      spawn('flash', origin, charId, size, dur, false);
    },
    /** Show a held shape this frame; returns its mesh to be placed. */
    hold(kind, slot, charId, progress, { opacity = 1, dir = 1, tile = 1 } = {}) {
      const { mesh, u } = held[kind][slot];
      paint(u, charId);
      u.uProgress.value = progress;
      u.uOpacity.value = opacity;
      u.uDir.value = dir;
      u.uTile.value = tile;
      u.uWrap.value = kind === 'spin' ? 1 : 0;
      u.uSeed.value = slot * 3.1;
      u.uTime.value = time;
      mesh.visible = true;
      return mesh;
    },
    /** `move` is how far the hero travelled this frame. */
    update(dt, move) {
      time += dt;
      for (const kind in held) for (const e of held[kind]) e.mesh.visible = false;
      for (const kind in pools) {
        for (const e of pools[kind]) {
          if (!e.mesh.visible) continue;
          e.age += dt;
          if (e.age >= e.dur) { e.mesh.visible = false; continue; }
          e.u.uProgress.value = e.age / e.dur;
          e.u.uTime.value = time;
          // Jump strands are dragged along at first, then left behind; otherwise a fast
          // leap leaves them below the screen before they can be seen
          if (kind === 'plume') e.mesh.position.addScaledVector(move, 1 - 0.4 * (e.age / e.dur));
        }
      }
    },
    dispose() {
      for (const mesh of all) { scene.remove(mesh); mesh.material.dispose(); }
      for (const k in geos) geos[k].dispose();
    },
  };
}
