import { createRain } from './city/rain.js';
import { createSkyTraffic } from './city/skyTraffic.js';
import { enableReflection } from './city/reflections.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD } from './config.js';
import { createColliderGrid } from './colliderGrid.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Shared runtime hook for pipeline.js (kept minimal for zero per-frame overhead).
export const envRuntime = {
  camera: null,
  preRender() {},
  onResize() {},
};

function makeMidtownWindowTextures() {
  const S = 512, C = 32, cell = S / C;
  const r = rng(4242);
  const a = document.createElement('canvas'); a.width = a.height = S;
  const b = document.createElement('canvas'); b.width = b.height = S;
  const ca = a.getContext('2d'), cb = b.getContext('2d');
  ca.fillStyle = '#3b4252'; ca.fillRect(0, 0, S, S);
  cb.fillStyle = '#000'; cb.fillRect(0, 0, S, S);
  for (let y = 0; y < C; y++) {
    const office = r() < .64;
    const busy = office ? r() * .72 : .26;
    for (let x = 0; x < C; x++) {
      const px=x*cell, py=y*cell;
      ca.fillStyle = '#141c29';
      ca.fillRect(px+1, py+1, 14, 12);
      if(r() > busy)continue;
      cb.globalAlpha=.34+r()*.65;
      cb.fillStyle = r() < (office?.19:.83) ? '#ffcd8b' : '#a3caff';
      cb.fillRect(px+1,py+2,14,office?7:10);
      cb.fillStyle = '#101827';
      cb.fillRect(px+7,py+1,2,11);
      if(r()>.5)cb.fillRect(px+1,py+7,5+r()*8,5);
      cb.fillStyle='#fff4da';
      cb.fillRect(px+2,py+2,10,1);
    }
  }
  const mk = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: mk(a, true), emissiveMap: mk(b, true) };
}

function colored(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// Single-draw-call Midtown Manhattan backdrop skyline framing our compact Midtown block.
// Returns the towers' boxes.
export function buildMidtownBackdrop(scene) {
  const r = rng(1904);
  const geos = [], boxes = [];
  const { land } = WORLD;
  const palette = [0x4c566a, 0x5c6475, 0x6b6763, 0x3e4756, 0x555d6e];

  const addTower = (cx, cz, w, d, h) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(cx, h / 2 - 0.5, cz);
    g.computeBoundingBox();
    boxes.push(g.boundingBox);
    const uv = g.attributes.uv;
    const nrm = g.attributes.normal;
    const ox = r(), oy = r();
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
      const u = uv.getX(i), v = uv.getY(i);
      if (ny > 0.5) { uv.setXY(i, 0.02, 0.02); continue; }
      const horiz = nx > 0.5 ? d : w;
      uv.setXY(i, (u * horiz) / 70 + ox, (v * h) / 111 + oy);
    }
    geos.push(colored(g, palette[(r() * palette.length) | 0]));
  };

  // Place a realistic 360-degree Manhattan skyline ring immediately outside the playable bounds.
  // Keep avenue sightlines slightly open at the north/south/east/west ends so the city stretches into haze!
  const minPadX = land.maxX + 26;
  const minPadZ = land.maxZ + 26;

  for (let i = 0; i < 150; i++) {
    const angle = (i / 150) * Math.PI * 2 + (r() - 0.5) * 0.05;
    const ring = i % 3; // 3 concentric rings of Midtown depth
    const dist = 152 + ring * 68 + r() * 38;
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist * 1.08;

    // Never intrude into the playable Midtown rectangle
    if (Math.abs(cx) < minPadX && Math.abs(cz) < minPadZ) continue;

    const w = 22 + r() * 28;
    const d = 22 + r() * 28;
    const h = 38 + r() * 103 + ring * 19;
    addTower(cx, cz, w, d, h);

    // Occasional Art Deco crown / spire (Empire State / Chrysler / One Vanderbilt vibe)
    if (h > 130 && r() < 0.45) {
      addTower(cx, cz, w * 0.55, d * 0.55, h + 28 + r() * 35);
      addTower(cx, cz, w * 0.14, d * 0.14, h + 75 + r() * 40);
    }
  }

  // Far outer dark city floor apron so horizon never exposes empty void
  const apron = new THREE.BoxGeometry(1000, 1, 1000);
  apron.translate(0, -0.65, 0);
  const apronUV = apron.attributes.uv;
  for (let i = 0; i < apronUV.count; i++) apronUV.setXY(i, 0.02, 0.02);
  geos.push(colored(apron, 0x161922));

  const tex = makeMidtownWindowTextures();
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    map: tex.map,
    emissiveMap: tex.emissiveMap,
    emissive: 0xffffff,
    emissiveIntensity: 0.49,
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
  geos.forEach((g) => g.dispose());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  enableReflection(mesh);
  scene.add(mesh);
  return boxes;
}

/** What stops a searchlight: buildings and the ground, not poles, spires or parked cars. */
export function beamOccluders(cityBoxes, towers) {
  const solid = cityBoxes.filter(({ min, max }) => Math.min(max.x - min.x, max.z - min.z) > 3);
  return createColliderGrid([...solid, ...towers, new THREE.Box3(new THREE.Vector3(-500, -2, -500), new THREE.Vector3(500, 0, 500))]);
}

// Midnight fog: dark blue-black haze that picks up the warm sodium/LED light-pollution glow
// near the horizon and a faint halo around the moon.
function patchFogChunks(moonDir) {
  const md = `vec3(${moonDir.x.toFixed(4)}, ${moonDir.y.toFixed(4)}, ${moonDir.z.toFixed(4)})`;
  THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogDir;
#endif`;
  THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogDir = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif`;
  THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogDir;
	uniform float fogDensity;
#endif`;
  THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
	float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	vec3 fogDirN = vFogDir / max( length( vFogDir ), 0.001 );
	float cityGlow = pow( 1.0 - abs( fogDirN.y ), 6.0 );
	float moonGlow = pow( max( dot( fogDirN, ${md} ), 0.0 ), 24.0 );
	vec3 fogCol = fogColor + vec3( 0.023, 0.038, 0.09 ) * cityGlow + vec3( 0.03, 0.035, 0.05 ) * moonGlow;
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
#endif`;
}

// Midnight sky dome: near-black zenith, orange-magenta light-pollution dome over Manhattan,
// a bright moon with halo, and only the handful of stars that survive Midtown's glare.
function createNightSky(moonDir) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { moonDir: { value: moonDir }, uLightning: { value: 0 }, uLightningDir: { value: new THREE.Vector3(0.6, 0.35, -0.7).normalize() } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 moonDir;
      uniform float uLightning;
      uniform vec3 uLightningDir;
      varying vec3 vDir;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 zenith = vec3(0.003, 0.005, 0.014);
        vec3 mid = vec3(0.014, 0.018, 0.04);
        vec3 horizon = vec3(0.06, 0.085, 0.16);
        float t = max(h, 0.0);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.25, t));
        col = mix(col, zenith, smoothstep(0.2, 0.9, t));
        col += vec3(0.05, 0.015, 0.07) * exp(-t * 16.0);
        col = mix(col, horizon * 0.5, smoothstep(0.0, -0.12, h));
        float m = dot(d, moonDir);
        col += vec3(0.95, 0.97, 1.0) * smoothstep(0.99972, 0.9998, m) * 5.0;
        col += vec3(0.06, 0.07, 0.1) * pow(max(m, 0.0), 400.0);
        col += vec3(0.015, 0.02, 0.035) * pow(max(m, 0.0), 10.0);
        if (uLightning > 0.002) {
          float boltFocus = pow(max(dot(d, uLightningDir), 0.0), 4.0);
          float cloudBand = smoothstep(0.0, 0.35, h) * (1.0 - smoothstep(0.55, 0.95, h));
          col += vec3(0.38, 0.52, 0.88) * uLightning * (0.28 + 0.95 * boltFocus) * (0.35 + 0.65 * cloudBand);
        }
        vec3 sp = d * 300.0;
        float star = step(0.9984, hash(floor(sp))) * smoothstep(0.45, 0.0, length(fract(sp) - 0.5));
        col += vec3(0.8, 0.85, 1.0) * star * smoothstep(0.12, 0.45, h) * 0.8;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  sky.scale.setScalar(1100);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

export function createEnvironment(scene, renderer) {
  renderer.toneMappingExposure = 0.95;

  // Midnight: winter moon high in the south-southwest (~52 deg elevation)
  const moonDir = new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(90 - 52),
    THREE.MathUtils.degToRad(-20),
  );
  patchFogChunks(moonDir);
  scene.fog = new THREE.FogExp2(new THREE.Color(0x081a3a), 0.0045);

  const sky = createNightSky(moonDir);

  // Bake PMREM reflections from the night sky plus a ring of glowing screen-colored panels,
  // so tower glass and wet asphalt mirror Midtown's neon instead of a flat dark sky.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(sky);
  const neon = [0xff2a55, 0x2fa8ff, 0xffb02e, 0xc040ff, 0xffffff, 0x30e080, 0xff6a10];
  const r = rng(777);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + r() * 0.2;
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(60 + r() * 80, 40 + r() * 60),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(neon[i % neon.length]).multiplyScalar(1.2 + r()), side: THREE.DoubleSide }),
    );
    panel.position.set(Math.cos(a) * 420, 20 + r() * 110, Math.sin(a) * 420);
    panel.lookAt(0, panel.position.y, 0);
    envScene.add(panel);
  }
  const envRT = pmrem.fromScene(envScene, 0, 1, 1200);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.6;
  pmrem.dispose();
  envScene.traverse((o) => {
    if (o !== sky && o.isMesh) { o.geometry.dispose(); o.material.dispose(); }
  });
  envScene.remove(sky);
  enableReflection(sky);
  scene.add(sky);

  // Night ambient: deep navy sky above, warm screen/streetlight bounce from the street below
  const hemi = enableReflection(new THREE.HemisphereLight(0x5377b9, 0x745142, 0.89));
  scene.add(hemi);

  // Cool moonlight: the single shadow caster, tightly fitted over the compact Midtown block
  const moon = enableReflection(new THREE.DirectionalLight(0xaccaff, 1.02));
  moon.position.copy(moonDir).multiplyScalar(280);
  moon.target.position.set(0, 15, 0);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = -194;
  sc.right = 194;
  sc.top = 194;
  sc.bottom = -194;
  sc.near = 60;
  sc.far = 560;
  moon.shadow.bias = -0.00045;
  moon.shadow.normalBias = 0.28;
  scene.add(moon, moon.target);

  // Warm spill from the hotel signage across the north side of the plaza.
  const wash = enableReflection(new THREE.DirectionalLight(0xffb48a, 0.26));
  wash.position.set(10, 40, -160);
  wash.castShadow = false;
  scene.add(wash);

  const towers = buildMidtownBackdrop(scene);

  // Soft screen-glow key light that follows the player from the camera side. The suit is
  // near-black, so at midnight it needs its own light to read against the street. Short
  // range keeps it on the player and a little of the ground at their feet.
  const playerKey = enableReflection(new THREE.PointLight(0xffe2cc, 14, 9, 2));
  playerKey.castShadow = false;
  scene.add(playerKey);

  const rain = createRain(scene);
  const skyTraffic = createSkyTraffic(scene);
  let focus = null;
  let shadowRes = 2048;
  let onThunder = null;
  let lightningWait = 18 + Math.random() * 14;
  let lightningAge = -1;
  let lightningStr = 0;
  let lightningFlash = 0;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const tgt = new THREE.Vector3();
  const toCam = new THREE.Vector3();

  return {
    colliders: [],
    get chopperPos() { return skyTraffic.chopperPos; },
    helicopter: skyTraffic.helicopter,
    get lightningFlash() { return lightningFlash; },
    /** Call with the city's colliders once it is built, so beams of light stop at its walls. */
    setOccluders(boxes) { skyTraffic.setOccluders(beamOccluders(boxes, towers)); },
    setOnThunder(cb) { onThunder = cb; },
    update(dt, tier = 0, { spireCinema = 0, clock = null } = {}) {
      rain(dt, tier);
      skyTraffic.update(dt, tier, clock);

      // Occasional distant sheet-lightning flash + delayed canyon thunder
      if (dt > 0 && !calm?.matches) {
        if (lightningAge < 0) {
          lightningWait -= dt;
          if (lightningWait <= 0) {
            lightningAge = 0;
            lightningStr = 0.65 + Math.random() * 0.35;
            const az = Math.random() * Math.PI * 2;
            sky.material.uniforms.uLightningDir.value.set(Math.cos(az), 0.28 + Math.random() * 0.25, Math.sin(az)).normalize();
            const pan = Math.max(-0.85, Math.min(0.85, Math.cos(az)));
            onThunder?.({ pan, delay: 1.3 + Math.random() * 1.5, strength: lightningStr });
          }
        } else {
          lightningAge += dt;
          // Double-flicker realistic sheet-lightning envelope (~0.52s)
          const p1 = Math.exp(-Math.pow((lightningAge - 0.04) / 0.032, 2));
          const p2 = 0.72 * Math.exp(-Math.pow((lightningAge - 0.16) / 0.055, 2));
          const tail = Math.max(0, 1 - lightningAge / 0.52) * 0.14;
          lightningFlash = Math.min(1, (p1 + p2 + tail) * lightningStr);
          if (lightningAge >= 0.52) {
            lightningAge = -1;
            lightningFlash = 0;
            lightningWait = 26 + Math.random() * 20;
          }
        }
      } else if (dt <= 0) {
        // Keep current flash frozen during Photo Mode
      } else {
        lightningFlash = 0;
      }

      sky.material.uniforms.uLightning.value = lightningFlash;
      moon.intensity = 1.02 + lightningFlash * 1.65;
      hemi.intensity = 0.89 + lightningFlash * 0.42;

      const wantShadowRes = tier === 0 ? 2048 : 1024;
      if (tier < 3 && wantShadowRes !== shadowRes) {
        shadowRes = wantShadowRes;
        moon.shadow.mapSize.set(shadowRes, shadowRes);
        if (moon.shadow.map) {
          moon.shadow.map.dispose();
          moon.shadow.map = null;
        }
      }
      if (focus) {
        focus.getWorldPosition(tgt);
        sky.position.set(tgt.x, 0, tgt.z);
        const cam = envRuntime.camera;
        if (cam) toCam.subVectors(cam.position, tgt).setY(0);
        if (toCam.lengthSq() < 1e-4) toCam.set(0, 0, 1);
        toCam.normalize().multiplyScalar(2.6);
        playerKey.position.set(tgt.x + toCam.x, tgt.y + 2.4 + spireCinema * 0.4, tgt.z + toCam.z);
        playerKey.intensity = 14 + spireCinema * 6 + lightningFlash * 5;
      }
    },
    setFocus(obj) {
      focus = obj;
    },
  };
}
