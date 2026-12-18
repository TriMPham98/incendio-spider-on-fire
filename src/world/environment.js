import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD } from './config.js';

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
  const S = 128, C = 8, cell = S / C;
  const r = rng(4242);
  const a = document.createElement('canvas'); a.width = a.height = S;
  const b = document.createElement('canvas'); b.width = b.height = S;
  const ca = a.getContext('2d'), cb = b.getContext('2d');
  ca.fillStyle = '#3b4252'; ca.fillRect(0, 0, S, S);
  cb.fillStyle = '#000'; cb.fillRect(0, 0, S, S);
  for (let y = 0; y < C; y++) {
    for (let x = 0; x < C; x++) {
      ca.fillStyle = '#141c29';
      ca.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 5);
      if (r() < 0.42) {
        cb.fillStyle = r() < 0.55 ? '#ffcf88' : '#b8ddff';
        cb.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 5);
      }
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
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// Single-draw-call Midtown Manhattan backdrop skyline framing our compact Times Square block.
function buildMidtownBackdrop(scene) {
  const r = rng(1904);
  const geos = [];
  const { land } = WORLD;
  const palette = [0x4c566a, 0x5c6475, 0x6b6763, 0x3e4756, 0x555d6e];

  const addTower = (cx, cz, w, d, h) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(cx, h / 2 - 0.5, cz);
    const uv = g.attributes.uv;
    const nrm = g.attributes.normal;
    const ox = r(), oy = r();
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
      const u = uv.getX(i), v = uv.getY(i);
      if (ny > 0.5) { uv.setXY(i, 0.02, 0.02); continue; }
      const horiz = nx > 0.5 ? d : w;
      uv.setXY(i, (u * horiz) / 26 + ox, (v * h) / 26 + oy);
    }
    geos.push(colored(g, palette[(r() * palette.length) | 0]));
  };

  // Place a realistic 360-degree Manhattan skyline ring immediately outside the playable bounds.
  // Keep avenue sightlines slightly open at the north/south/east/west ends so the city stretches into haze!
  const minPadX = land.maxX + 18;
  const minPadZ = land.maxZ + 18;

  for (let i = 0; i < 150; i++) {
    const angle = (i / 150) * Math.PI * 2 + (r() - 0.5) * 0.05;
    const ring = i % 3; // 3 concentric rings of Midtown depth
    const dist = 152 + ring * 68 + r() * 38;
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist * 1.08;

    // Never intrude into the playable Times Square rectangle
    if (Math.abs(cx) < minPadX && Math.abs(cz) < minPadZ) continue;

    const w = 22 + r() * 28;
    const d = 22 + r() * 28;
    const h = 48 + r() * 115 + (ring === 1 ? 35 : 0);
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
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: tex.map,
    emissiveMap: tex.emissiveMap,
    emissive: 0xffffff,
    emissiveIntensity: 1.55,
    roughness: 0.85,
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
  geos.forEach((g) => g.dispose());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  scene.add(mesh);
}

function patchFogChunks(sunDir) {
  const sd = `vec3(${sunDir.x.toFixed(4)}, ${sunDir.y.toFixed(4)}, ${sunDir.z.toFixed(4)})`;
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
	float fogDist = length( vFogDir );
	vec3 fogDirN = vFogDir / max( fogDist, 0.001 );
	float fogSun = pow( max( dot( fogDirN, ${sd} ), 0.0 ), 4.0 );
	vec3 fogCol = mix( fogColor, vec3( 0.86, 0.44, 0.28 ), fogSun * 0.65 );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
#endif`;
}

export function createEnvironment(scene, renderer) {
  renderer.toneMappingExposure = 0.88;

  // Late golden-dusk / Manhattanhenge twilight sun low to the WSW (~6.5 deg elevation)
  const sunDir = new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(90 - 6.5),
    THREE.MathUtils.degToRad(-84),
  );
  patchFogChunks(sunDir);
  scene.fog = new THREE.FogExp2(new THREE.Color(0x28324a), 0.0019);

  // Atmospheric twilight Sky dome
  const sky = new Sky();
  sky.scale.setScalar(1100);
  const su = sky.material.uniforms;
  su.turbidity.value = 6.5;
  su.rayleigh.value = 3.1;
  su.mieCoefficient.value = 0.0055;
  su.mieDirectionalG.value = 0.86;
  su.sunPosition.value.copy(sunDir);

  // Bake PMREM environment once from twilight sky for crisp glass & wet-asphalt reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(sky);
  const envRT = pmrem.fromScene(envScene, 0, 1, 1200);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.72;
  pmrem.dispose();
  envScene.remove(sky);
  scene.add(sky);

  // Twilight hemisphere ambient: deep blue-hour sky + warm Midtown neon/street bounce
  const hemi = new THREE.HemisphereLight(0x7c9ad8, 0x6b453c, 0.92);
  scene.add(hemi);

  // Single tightly-fitted directional sun covering the ENTIRE compact Times Square block
  // (1 shadow pass instead of 3 CSM cascades -> 3x faster shadow rendering & zero shimmer!)
  const sun = new THREE.DirectionalLight(0xffa96e, 2.6);
  sun.position.copy(sunDir).multiplyScalar(280);
  sun.target.position.set(0, 15, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -126;
  sc.right = 126;
  sc.top = 136;
  sc.bottom = -136;
  sc.near = 60;
  sc.far = 560;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.28;
  scene.add(sun, sun.target);

  // Subtle cool fill light from the east so shadowed skyscrapers stay crisp and legible
  const fill = new THREE.DirectionalLight(0x6e98e0, 0.55);
  fill.position.set(160, 120, 80);
  fill.castShadow = false;
  scene.add(fill);

  buildMidtownBackdrop(scene);

  let focus = null;
  const tgt = new THREE.Vector3();

  return {
    colliders: [],
    update() {
      if (focus) {
        focus.getWorldPosition(tgt);
        sky.position.set(tgt.x, 0, tgt.z);
      }
    },
    setFocus(obj) {
      focus = obj;
    },
  };
}
