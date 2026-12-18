import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD } from './config.js';

const { waterfrontX, waterLevel, riverFarX, bridgeZ, bridgeDeckHeight: DECK_Y } = WORLD;

// ---------- tiny seeded RNG ----------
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

// ---------- procedural textures ----------
function makeWaterNormals(N = 256) {
  const waves = [];
  const r = rng(7);
  for (let i = 0; i < 9; i++) {
    waves.push({
      kx: Math.round((r() - 0.5) * 10), ky: Math.round((r() - 0.5) * 10),
      a: 1 / (1 + i * 0.6), p: r() * Math.PI * 2,
    });
  }
  const data = new Uint8Array(N * N * 4);
  const TAU = Math.PI * 2;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let dx = 0, dy = 0;
      for (const w of waves) {
        if (!w.kx && !w.ky) continue;
        const c = Math.cos(TAU * (w.kx * x + w.ky * y) / N + w.p) * w.a;
        dx += c * w.kx; dy += c * w.ky;
      }
      let nx = -dx * 0.25, ny = -dy * 0.25, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * N + x) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255;
      data[i + 1] = (ny * 0.5 + 0.5) * 255;
      data[i + 2] = (nz * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeWindowTextures() {
  const S = 128, C = 8, cell = S / C;
  const r = rng(99);
  const a = document.createElement('canvas'); a.width = a.height = S;
  const b = document.createElement('canvas'); b.width = b.height = S;
  const ca = a.getContext('2d'), cb = b.getContext('2d');
  ca.fillStyle = '#c9c4bd'; ca.fillRect(0, 0, S, S);
  cb.fillStyle = '#000'; cb.fillRect(0, 0, S, S);
  for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
    ca.fillStyle = '#2a3447';
    ca.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 5);
    if (r() < 0.35) {
      cb.fillStyle = r() < 0.5 ? '#ffd9a0' : '#ffb870';
      cb.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 5);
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

// ---------- geometry helpers ----------
function colored(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
// Box from min/max corners; returns geometry + Box3
function boxMM(x0, y0, z0, x1, y1, z1, hex, list, boxes, collide = true) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  list.push(colored(g, hex));
  if (collide) boxes.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
}

// ---------- bridge ----------
const TOWER_X = [-480, -720];
const TOWER_HALF_T = 7;      // half thickness along x
const TOWER_TOP = 112;
const CABLE_TOP = 108;
const CABLE_Z = 26;
const DECK_HALF = 16;
const ANCHOR_E = -300, ANCHOR_W = riverFarX;
const MAIN_SAG_Y = 54;

function cableY(x) {
  const [xe, xw] = TOWER_X;
  if (x <= xe && x >= xw) {
    const xm = (xe + xw) / 2, h = (xe - xw) / 2;
    const t = (x - xm) / h;
    return MAIN_SAG_Y + (CABLE_TOP - MAIN_SAG_Y) * t * t;
  }
  const side = (xt, xa) => {
    const t = (x - xt) / (xa - xt);
    return CABLE_TOP + (46 - CABLE_TOP) * t - 10 * 4 * t * (1 - t);
  };
  return x > xe ? side(xe, ANCHOR_E) : side(xw, ANCHOR_W);
}

function towerGeometry(cx) {
  const sh = new THREE.Shape();
  sh.moveTo(-32, -10); sh.lineTo(32, -10); sh.lineTo(32, TOWER_TOP - 6);
  sh.lineTo(28, TOWER_TOP); sh.lineTo(-28, TOWER_TOP); sh.lineTo(-32, TOWER_TOP - 6); sh.closePath();
  const h1 = new THREE.Path();
  h1.moveTo(-20, -6); h1.lineTo(20, -6); h1.lineTo(20, 50);
  h1.bezierCurveTo(20, 58, 8, 62, 0, 68); h1.bezierCurveTo(-8, 62, -20, 58, -20, 50); h1.closePath();
  const h2 = new THREE.Path();
  h2.moveTo(-10, 76); h2.lineTo(10, 76); h2.lineTo(10, 88);
  h2.bezierCurveTo(10, 95, 4, 99, 0, 104); h2.bezierCurveTo(-4, 99, -10, 95, -10, 88); h2.closePath();
  sh.holes.push(h1, h2);
  const g = new THREE.ExtrudeGeometry(sh, { depth: TOWER_HALF_T * 2, bevelEnabled: false, curveSegments: 10 });
  g.translate(0, 0, -TOWER_HALF_T);
  g.rotateY(-Math.PI / 2);
  g.translate(cx, 0, bridgeZ);
  return g;
}

function buildBridge(scene) {
  const parts = [];
  const colliders = [];
  const STONE = 0x9b8f80, STONE_D = 0x7d7266, ASPHALT = 0x2b2d31, ROAD_LINE = 0xd8c36a;
  const z0 = bridgeZ;

  // towers
  for (const cx of TOWER_X) {
    parts.push(colored(towerGeometry(cx), STONE));
    const x0 = cx - TOWER_HALF_T, x1 = cx + TOWER_HALF_T;
    for (const s of [-1, 1]) {
      const a = s > 0 ? 20 : -32, b = s > 0 ? 32 : -20;
      boxMM(x0, -10, z0 + a, x1, TOWER_TOP, z0 + b, 0, [], colliders); // leg (collider only)
    }
    boxMM(x0, 58, z0 - 20, x1, 76, z0 + 20, 0, [], colliders);          // lower cross
    boxMM(x0, 76, z0 - 32, x1, TOWER_TOP, z0 - 10, 0, [], colliders);   // upper legs
    boxMM(x0, 76, z0 + 10, x1, TOWER_TOP, z0 + 32, 0, [], colliders);
    boxMM(x0, 104, z0 - 10, x1, TOWER_TOP, z0 + 10, 0, [], colliders);  // top beam
    // pier base footing
    boxMM(cx - 12, -10, z0 - 38, cx + 12, waterLevel + 3, z0 + 38, STONE_D, parts, colliders);
  }

  // deck (solid slab) + road marking
  boxMM(ANCHOR_W, DECK_Y - 4, z0 - DECK_HALF, ANCHOR_E, DECK_Y, z0 + DECK_HALF, ASPHALT, parts, colliders);
  boxMM(ANCHOR_W, DECK_Y + 0.02, z0 - 0.4, ANCHOR_E, DECK_Y + 0.1, z0 + 0.4, ROAD_LINE, parts, colliders, false);
  // side curbs
  for (const s of [-1, 1]) {
    const za = s > 0 ? z0 + DECK_HALF - 1 : z0 - DECK_HALF;
    boxMM(ANCHOR_W, DECK_Y, za, ANCHOR_E, DECK_Y + 1.2, za + 1, STONE_D, parts, colliders);
  }
  // cable ledges (outboard strips) avoiding tower legs
  const T = TOWER_HALF_T;
  const ledges = [[ANCHOR_W + 8, TOWER_X[1] - T], [TOWER_X[1] + T, TOWER_X[0] - T], [TOWER_X[0] + T, ANCHOR_E - 8]];
  for (const [xa, xb] of ledges) for (const s of [-1, 1]) {
    const za = s > 0 ? DECK_HALF : -CABLE_Z - 1, zb = s > 0 ? CABLE_Z + 1 : -DECK_HALF;
    boxMM(xa, DECK_Y - 1.2, z0 + za, xb, DECK_Y, z0 + zb, STONE_D, parts, colliders, false);
  }
  // under-deck piers in side spans
  for (const px of [-390, -810]) boxMM(px - 5, -10, z0 - 14, px + 5, DECK_Y - 4, z0 + 14, STONE_D, parts, colliders);
  // west anchorage + far-shore slab
  boxMM(ANCHOR_W - 40, 0, z0 - 40, ANCHOR_W, 46, z0 + 40, STONE, parts, colliders);
  // east cable anchor pylons
  for (const s of [-1, 1]) boxMM(ANCHOR_E - 8, 0, z0 + s * CABLE_Z - 4, ANCHOR_E, 48, z0 + s * CABLE_Z + 4, STONE, parts, colliders);

  // approach ramp: wedge descending east from deck height at ANCHOR_E to ground at +60
  const rampLen = (waterfrontX + 60) - ANCHOR_E;
  const prof = new THREE.Shape();
  prof.moveTo(0, 0); prof.lineTo(rampLen, 0); prof.lineTo(rampLen, 0); prof.lineTo(0, DECK_Y); prof.closePath();
  // wedge: top slopes from (0,DECK_Y) to (rampLen,0)
  const rg = new THREE.ExtrudeGeometry(prof, { depth: DECK_HALF * 2, bevelEnabled: false });
  rg.translate(0, 0, -DECK_HALF);
  rg.translate(ANCHOR_E, 0, z0);
  parts.push(colored(rg, STONE)); // stone abutment reads better than a black asphalt wedge
  const steps = 10;
  for (let i = 0; i < steps; i++) {
    const xa = ANCHOR_E + (rampLen * i) / steps, xb = ANCHOR_E + (rampLen * (i + 1)) / steps;
    const h = DECK_Y * (1 - i / steps);
    boxMM(xa, 0, z0 - DECK_HALF, xb, h, z0 + DECK_HALF, 0, [], colliders);
  }

  const bodyGeo = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }), false);
  // ExtrudeGeometry may carry uv; ensure all stripped
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true; body.receiveShadow = true;
  scene.add(body);

  // main cables (tubes)
  const tubes = [];
  for (const s of [-1, 1]) {
    for (const [xa, xb] of [[TOWER_X[1], TOWER_X[0]], [TOWER_X[0], ANCHOR_E], [ANCHOR_W, TOWER_X[1]]]) {
      const pts = [];
      const n = 40;
      for (let i = 0; i <= n; i++) {
        const x = xa + ((xb - xa) * i) / n;
        pts.push(new THREE.Vector3(x, cableY(x), z0 + s * CABLE_Z));
      }
      tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.7, 6, false));
    }
  }
  const cables = new THREE.Mesh(mergeGeometries(tubes),
    new THREE.MeshStandardMaterial({ color: 0x3a3a3e, roughness: 0.6, metalness: 0.6 }));
  cables.castShadow = true;
  scene.add(cables);

  // suspenders (instanced thin cylinders)
  const mats = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  for (let x = ANCHOR_W + 8; x <= ANCHOR_E - 8; x += 10) {
    if (TOWER_X.some((tx) => Math.abs(x - tx) < T + 3)) continue;
    const top = cableY(x), h = top - DECK_Y;
    if (h < 1) continue;
    for (const s of [-1, 1]) {
      pos.set(x, DECK_Y + h / 2, z0 + s * CABLE_Z);
      sc.set(1, h, 1);
      mats.push(m.compose(pos, q, sc).clone());
    }
  }
  const sg = new THREE.CylinderGeometry(0.14, 0.14, 1, 4);
  const susp = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: 0x2c2c30, roughness: 0.6, metalness: 0.6 }), mats.length);
  mats.forEach((mm, i) => susp.setMatrixAt(i, mm));
  susp.instanceMatrix.needsUpdate = true;
  susp.frustumCulled = false;
  scene.add(susp);

  return colliders;
}

// ---------- skyline ----------
function buildSkyline(scene) {
  const r = rng(1234);
  const geos = [];
  const palette = [0xb8b2aa, 0x9fa6b0, 0xc4b8a8, 0x8e949c, 0xaaa296];
  const x0 = riverFarX - 100;
  const add = (cx, cz, w, d, h) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(cx, h / 2 - 2, cz);
    const uv = g.attributes.uv, nrm = g.attributes.normal;
    const ox = r(), oy = r();
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
      const u = uv.getX(i), v = uv.getY(i);
      if (ny > 0.5) { uv.setXY(i, 0.02, 0.02); continue; } // roof: dark blank cell
      const horiz = nx > 0.5 ? d : w;
      uv.setXY(i, u * horiz / 32 + ox, v * h / 32 + oy);
    }
    geos.push(colored(g, palette[(r() * palette.length) | 0]));
  };
  // clusters: downtown (z<-700-ish) and midtown (z ~ 500)
  const heightAt = (z) => {
    const mid = Math.exp(-Math.pow((z - 450) / 350, 2));
    const down = Math.exp(-Math.pow((z + 900) / 300, 2));
    return 40 + 190 * Math.max(mid, down * 0.85);
  };
  for (let i = 0; i < 420; i++) {
    const z = (r() * 2 - 1) * 1900;
    const x = x0 - 20 - Math.pow(r(), 1.4) * 500;
    const w = 18 + r() * 40, d = 18 + r() * 40;
    const h = 25 + r() * heightAt(z) * (0.4 + r() * 0.8);
    add(x, z, w, d, h);
    if (h > 150 && r() < 0.5) add(x, z, w * 0.4, d * 0.4, h + 30 + r() * 60); // spire
  }
  // far-shore ground slab
  const slab = new THREE.BoxGeometry(700, 4, 4200);
  slab.translate(riverFarX - 350, -2, 0);
  geos.push(colored(slab, 0x6b665e));
  // slab sides use windows uv oddly; set uv to blank wall cell
  const last = geos[geos.length - 1].attributes.uv;
  for (let i = 0; i < last.count; i++) last.setXY(i, 0.02, 0.02);

  const tex = makeWindowTextures();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: tex.map, emissiveMap: tex.emissiveMap,
    emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.9,
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
  mesh.receiveShadow = false;
  scene.add(mesh);
}

// ---------- main ----------
export function createEnvironment(scene, renderer) {
  renderer.toneMappingExposure = 0.55;

  // Fog
  const fogColor = new THREE.Color(0xd8b99a);
  scene.fog = new THREE.FogExp2(fogColor, 0.0006);

  // Sun direction: low, over Manhattan (west, -x)
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 13), THREE.MathUtils.degToRad(-80));

  // Sky
  const sky = new Sky();
  sky.scale.setScalar(2500);
  const su = sky.material.uniforms;
  su.turbidity.value = 7;
  su.rayleigh.value = 1.6;
  su.mieCoefficient.value = 0.006;
  su.mieDirectionalG.value = 0.85;
  su.sunPosition.value.copy(sunDir);

  // PMREM environment from sky (reflections / ambient)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(sky);
  const envRT = pmrem.fromScene(envScene, 0, 1, 3000);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();
  envScene.remove(sky);
  scene.add(sky);

  // Lights
  const sun = new THREE.DirectionalLight(0xffd0a0, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -120; sc.right = 120; sc.top = 120; sc.bottom = -120; sc.near = 10; sc.far = 700;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.4;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xaec6ee, 0x8a6a50, 0.9);
  scene.add(hemi);

  // Water
  const waterW = 2600;
  const water = new Water(new THREE.PlaneGeometry(waterW, 4000), {
    textureWidth: 512, textureHeight: 512,
    waterNormals: makeWaterNormals(),
    sunDirection: sunDir.clone(),
    sunColor: 0xffd9a8,
    waterColor: 0x16384a,
    distortionScale: 3.0,
    fog: true,
    alpha: 1.0,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(waterfrontX - waterW / 2, waterLevel, 0);
  scene.add(water);

  // Seawall
  const wallH = -waterLevel + 1.5;
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, wallH + 1, WORLD.land.maxZ - WORLD.land.minZ),
    new THREE.MeshStandardMaterial({ color: 0x6f6a62, roughness: 0.95 }));
  wall.position.set(waterfrontX - 0.75, waterLevel - 1 + (wallH + 1) / 2 - 0.0, (WORLD.land.maxZ + WORLD.land.minZ) / 2);
  // top at y = waterLevel - 1 + wallH + 1 = 0.5 - ... keep top at 0
  wall.scale.y = (-(waterLevel - 1)) / (wallH + 1);
  wall.position.y = (waterLevel - 1) / 2;
  wall.receiveShadow = true;
  scene.add(wall);

  const colliders = buildBridge(scene);
  buildSkyline(scene);

  let focus = null;
  const tgt = new THREE.Vector3();
  const snap = 240 / 2048;
  return {
    colliders,
    update(dt) {
      water.material.uniforms.time.value += dt * 0.6;
      if (focus) {
        focus.getWorldPosition(tgt);
        tgt.x = Math.round(tgt.x / snap) * snap;
        tgt.z = Math.round(tgt.z / snap) * snap;
        sun.target.position.copy(tgt);
        sun.position.copy(tgt).addScaledVector(sunDir, 300);
        sun.target.updateMatrixWorld();
        sky.position.set(tgt.x, 0, tgt.z);
      }
    },
    setFocus(obj) { focus = obj; },
  };
}
