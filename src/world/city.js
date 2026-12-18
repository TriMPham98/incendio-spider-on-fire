import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD } from './config.js';
import { createFacadeTextures, createAsphaltTexture } from './city/textures.js';

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const range = (r, a, b) => a + r() * (b - a);

// Keep-out zone for the bridge approach ramp (environment team): x -300..-235, z bridgeZ +-22.
const KEEP = { minX: -300, maxX: -235, minZ: WORLD.bridgeZ - 22, maxZ: WORLD.bridgeZ + 22 };
const inKeep = (x, z, pad = 0) =>
  x > KEEP.minX - pad && x < KEEP.maxX + pad && z > KEEP.minZ - pad && z < KEEP.maxZ + pad;

const BROWNSTONE = [0x8a5a44, 0x7b4b3a, 0x93604a, 0x6e4636, 0xa56b4f, 0x9a5546, 0xb08968];
const BRICK = [0xa0503c, 0x8e4333, 0x7a3e30, 0x9c6a50, 0x8f3f32, 0x6f4a3a];
const LIMESTONE = [0xd8cdb4, 0xcfc4aa, 0xe0d6c0];
const GLASS = [0x7f9bb5, 0x6e8aa3, 0x8ea3b0, 0x9aa8b3, 0x5d7790, 0x7b92a6];

export function createCity(scene) {
  const colliders = [];
  const rng = mulberry32(1861);
  const { land, blockSize: B, streetWidth: SW } = WORLD;
  const P = B + SW, S = SW / 2;
  const X0 = WORLD.waterfrontX + WORLD.parkWidth + S; // first N-S street centre
  const Z0 = land.minZ + S;                           // first E-W street centre
  const COLS = Math.floor((land.maxX - (X0 + S) - B) / P) + 1;
  const ROWS = Math.floor((land.maxZ - (Z0 + S) - B) / P) + 1;

  const V = createFacadeTextures();
  const mats = {};
  for (const k of Object.keys(V)) {
    mats[k] = new THREE.MeshStandardMaterial({
      map: V[k].map, vertexColors: true, roughness: k === 'glass' ? 0.3 : 0.88, metalness: 0,
    });
  }
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });

  // ---------- chunked merge buckets ----------
  const chunks = new Map();
  const getChunk = (i, j) => {
    const key = `${Math.floor(i / 4)},${Math.floor(j / 5)}`;
    let c = chunks.get(key);
    if (!c) { c = { walls: { brownstone: [], brick: [], loft: [], glass: [] }, trim: [] }; chunks.set(key, c); }
    return c;
  };
  const tmpC = new THREE.Color();
  const paint = (g, color) => {
    tmpC.set(color);
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = tmpC.r; a[i * 3 + 1] = tmpC.g; a[i * 3 + 2] = tmpC.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  };

  // Wall block with facade UVs. Returns height.
  function addWall(c, v, x0, y0, z0, w, floors, d, color) {
    const { bayW, floorH } = V[v];
    const h = floors * floorH;
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const txW = Math.max(1, Math.round(w / (2 * bayW)));
    const txD = Math.max(1, Math.round(d / (2 * bayW)));
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 4; k++) {
        const idx = f * 4 + k;
        if (f === 2 || f === 3) { uv.setXY(idx, 0.02, 0.02); continue; }
        const tx = f < 2 ? txD : txW;
        uv.setXY(idx, uv.getX(idx) * tx, uv.getY(idx) * floors / 2);
      }
    }
    paint(g, color);
    g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    c.walls[v].push(g);
    return h;
  }
  function addTrim(c, x0, y0, z0, w, h, d, color) {
    const g = new THREE.BoxGeometry(w, h, d);
    paint(g, color);
    g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    c.trim.push(g);
  }
  function addTrimGeo(c, g, color) { paint(g, color); c.trim.push(g); }
  function collide(x0, z0, w, d, h) {
    colliders.push(new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x0 + w, h, z0 + d)));
  }

  function waterTower(c, cx, y, cz) {
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      addTrim(c, cx + dx * 1.0 - 0.1, y, cz + dz * 1.0 - 0.1, 0.2, 2.6, 0.2, 0x4b3a2a);
    }
    addTrim(c, cx - 1.4, y + 2.5, cz - 1.4, 2.8, 0.15, 2.8, 0x3b2d20);
    addTrimGeo(c, new THREE.CylinderGeometry(1.4, 1.4, 2.8, 10).translate(cx, y + 2.65 + 1.4, cz), 0x7a5a3a);
    addTrimGeo(c, new THREE.ConeGeometry(1.6, 1.1, 10).translate(cx, y + 2.65 + 2.8 + 0.55, cz), 0x3f3a36);
  }
  function acUnits(c, x0, z0, w, d, y, n) {
    for (let i = 0; i < n; i++) {
      const ux = x0 + 2 + rng() * Math.max(0.1, w - 5), uz = z0 + 2 + rng() * Math.max(0.1, d - 5);
      addTrim(c, ux, y, uz, 1.8, 1.1, 1.6, 0x9a9ea3);
      addTrim(c, ux + 0.2, y + 1.1, uz + 0.2, 1.4, 0.1, 1.2, 0x6c7075);
    }
  }
  // Flat roof cap (collider top is y + capT) with optional parapet.
  function roof(c, x0, z0, w, d, y, color, parapet, capT = 0.3, over = 0.2) {
    addTrim(c, x0 - over, y, z0 - over, w + 2 * over, capT, d + 2 * over, color);
    if (parapet) {
      const t = 0.35, ph = 0.8, pc = 0xb9ad98, yy = y + capT;
      addTrim(c, x0 - over, yy, z0 - over, w + 2 * over, ph, t, pc);
      addTrim(c, x0 - over, yy, z0 + d + over - t, w + 2 * over, ph, t, pc);
      addTrim(c, x0 - over, yy, z0 - over + t, t, ph, d + 2 * over - 2 * t, pc);
      addTrim(c, x0 + w + over - t, yy, z0 - over + t, t, ph, d + 2 * over - 2 * t, pc);
    }
  }

  // ---------- props lists ----------
  const slabs = [], lamps = [], trees = [], benches = [];
  const addTree = (x, z) => { if (!inKeep(x, z, 3)) trees.push([x, z, range(rng, 0.8, 1.3)]); };
  const addBench = (x, z, ry) => { if (!inKeep(x, z, 3)) benches.push([x, z, ry]); };

  // ---------- blocks ----------
  const T = { x: 300, z: -200 };
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const bx = X0 + S + i * P, bz = Z0 + S + j * P;
      const cx = bx + B / 2, cz = bz + B / 2;
      const c = getChunk(i, j);
      slabs.push([cx, cz]);
      for (const [lx, lz] of [[1, 1], [B - 1, 1], [1, B - 1], [B - 1, B - 1]]) {
        const px = bx + lx, pz = bz + lz;
        if (!inKeep(px, pz, 2)) lamps.push([px, pz]);
      }
      const ix = bx + 3, iz = bz + 3, IN = B - 6;
      const spawnHere = WORLD.spawn.x >= bx && WORLD.spawn.x < bx + B && WORLD.spawn.z >= bz && WORLD.spawn.z < bz + B;
      const bridgeHere = i === 0 && bz < WORLD.bridgeZ + 22 && bz + B > WORLD.bridgeZ - 22;
      const dT = Math.hypot(cx - T.x, cz - T.z);

      if (spawnHere || bridgeHere) {
        addTrim(c, ix, 0.1, iz, IN, 0.06, IN, 0xb5b0a4); // open paved plaza
        for (const [tx, tz] of [[ix + 4, iz + 4], [ix + IN - 4, iz + 4], [ix + 4, iz + IN - 4], [ix + IN - 4, iz + IN - 4]]) addTree(tx, tz);
        addBench(ix + IN - 6, iz + IN / 2, -Math.PI / 2);
        addBench(ix + IN / 2, iz + IN - 6, Math.PI);
      } else if (dT < 135) {
        towerBlock(c, ix, iz, IN, dT);
      } else if (cx < 80 && Math.abs(cz) < 220) {
        loftBlock(c, ix, iz, IN);
      } else if (cx < 120 || cz > 220) {
        rowBlock(c, ix, iz, IN);
      } else {
        midBlock(c, ix, iz, IN, dT < 215);
      }
    }
  }

  function rowBlock(c, ix, iz, IN) {
    const alongX = rng() < 0.5;
    const depth = 22, hw = 6;
    const rect = (u, v, du, dv) => alongX ? { x: ix + u, z: iz + v, w: du, d: dv } : { x: ix + v, z: iz + u, w: dv, d: du };
    const n = Math.floor(IN / hw);
    for (let side = 0; side < 2; side++) {
      const v0 = side === 0 ? 0 : IN - depth;
      for (let g = 0; g < n; g += 3) {
        const cnt = Math.min(3, n - g);
        const floors = 3 + Math.floor(rng() * 3);
        const fancy = rng() < 0.3;
        let h = 0;
        for (let k = 0; k < cnt; k++) {
          const u = (g + k) * hw;
          const brick = rng() < 0.3;
          const r = rect(u, v0, hw, depth);
          h = addWall(c, brick ? 'brick' : 'brownstone', r.x, 0, r.z, r.w, floors, r.d, pick(rng, brick ? BRICK : BROWNSTONE));
          // stoop on street-facing side
          const stoopV = side === 0 ? -1.6 : IN;
          const s = rect(u + 0.6, stoopV, 1.8, 1.6);
          addTrim(c, s.x, 0, s.z, s.w, 1.5, s.d, 0xb9ab95);
        }
        const r = rect(g * hw, v0, cnt * hw, depth);
        roof(c, r.x, r.z, r.w, r.d, h, 0x8a7b68, false, 0.4, 0.25);
        collide(r.x, r.z, r.w, r.d, h + 0.4);
        if (rng() < 0.5) acUnits(c, r.x, r.z, r.w, r.d, h + 0.4, 1);
        if (rng() < 0.12) waterTower(c, r.x + r.w / 2, h + 0.4, r.z + r.d / 2);
      }
    }
  }

  function loftBlock(c, ix, iz, IN) {
    const twoLots = rng() < 0.55;
    const swap = rng() < 0.5;
    const lots = twoLots ? [[0, 0, IN, 25], [0, IN - 25, IN, 25]] : [[0, 0, IN, IN]];
    for (const [u, v, du, dv] of lots) {
      const sh = rng() * 2.5;
      const w = (swap ? dv : du) - sh, d = (swap ? du : dv) - sh;
      const x0 = ix + (swap ? v : u) + sh / 2, z0 = iz + (swap ? u : v) + sh / 2;
      const variant = rng() < 0.5 ? 'loft' : 'brick';
      const floors = variant === 'loft' ? 4 + Math.floor(rng() * 4) : 5 + Math.floor(rng() * 4);
      const h = addWall(c, variant, x0, 0, z0, w, floors, d, pick(rng, BRICK));
      roof(c, x0, z0, w, d, h, 0x3a3a3c, true);
      collide(x0, z0, w, d, h + 0.3);
      acUnits(c, x0, z0, w, d, h + 0.3, 2 + Math.floor(rng() * 3));
      if (rng() < 0.6) waterTower(c, x0 + range(rng, 4, w - 4), h + 0.3, z0 + range(rng, 4, d - 4));
    }
  }

  function midBlock(c, ix, iz, IN, modern) {
    const q = 25, gap = IN - 2 * q;
    for (const [u, v] of [[0, 0], [q + gap, 0], [0, q + gap], [q + gap, q + gap]]) {
      if (rng() < 0.12) continue;
      const sh = rng() * 2;
      const w = q - sh, d = q - sh, x0 = ix + u + sh / 2, z0 = iz + v + sh / 2;
      const roll = rng();
      const variant = modern && roll < 0.6 ? 'glass' : roll < 0.8 ? 'brick' : roll < 0.9 ? 'loft' : 'brownstone';
      const floors = 3 + Math.floor(rng() * (modern ? 12 : 8));
      const color = variant === 'glass' ? pick(rng, GLASS) : rng() < 0.25 ? pick(rng, LIMESTONE) : pick(rng, BRICK);
      const h = addWall(c, variant, x0, 0, z0, w, floors, d, color);
      roof(c, x0, z0, w, d, h, 0x3a3a3c, true);
      collide(x0, z0, w, d, h + 0.3);
      acUnits(c, x0, z0, w, d, h + 0.3, 1 + Math.floor(rng() * 3));
      if (variant !== 'glass' && rng() < 0.3) waterTower(c, x0 + w / 2, h + 0.3, z0 + d / 2);
    }
  }

  function towerBlock(c, ix, iz, IN, dT) {
    const podium = rng() < 0.4;
    let baseY = 0;
    if (podium) {
      const pf = 3;
      const ph = addWall(c, 'loft', ix + 1, 0, iz + 1, IN - 2, pf, IN - 2, pick(rng, BRICK));
      roof(c, ix + 1, iz + 1, IN - 2, IN - 2, ph, 0x3a3a3c, true);
      collide(ix + 1, iz + 1, IN - 2, IN - 2, ph + 0.3);
      baseY = ph + 0.3;
    }
    const fw = range(rng, 26, 36), fd = range(rng, 26, 36);
    const x0 = ix + (IN - fw) / 2 + range(rng, -4, 4), z0 = iz + (IN - fd) / 2 + range(rng, -4, 4);
    const Htarget = Math.max(45, 150 * (1 - dT / 190)) * range(rng, 0.75, 1.0) - baseY;
    const floors = Math.max(10, Math.round(Htarget / V.glass.floorH));
    const f1 = Math.round(floors * 0.7), f2 = floors - f1;
    const color = pick(rng, GLASS);
    const h1 = addWall(c, 'glass', x0, baseY, z0, fw, f1, fd, color);
    collide(x0, z0, fw, fd, baseY + h1);
    roof(c, x0, z0, fw, fd, baseY + h1, 0x55595e, false, 0.3, 0.1);
    let top = baseY + h1;
    const ins = 4;
    const ux = x0 + ins, uz = z0 + ins, uw = fw - 2 * ins, ud = fd - 2 * ins;
    if (f2 > 0) {
      const h2 = addWall(c, 'glass', ux, top + 0.3, uz, uw, f2, ud, color);
      top += 0.3 + h2;
      collide(ux, uz, uw, ud, top);
      roof(c, ux, uz, uw, ud, top, 0x55595e, false, 0.3, 0.1);
      collide(x0, z0, fw, fd, baseY + h1 + 0.3);
    }
    addTrim(c, ux + uw / 2 - 4, top + 0.3, uz + ud / 2 - 4, 8, 4, 8, 0x8d9399);
    if (top > 100) addTrim(c, ux + uw / 2 - 0.3, top + 4.3, uz + ud / 2 - 0.3, 0.6, 14, 0.6, 0xb0b5ba);
  }

  // ---------- build merged chunk meshes ----------
  const buildingGroup = new THREE.Group();
  for (const c of chunks.values()) {
    for (const k of Object.keys(c.walls)) {
      if (!c.walls[k].length) continue;
      const m = new THREE.Mesh(mergeGeometries(c.walls[k], false), mats[k]);
      m.castShadow = m.receiveShadow = true;
      buildingGroup.add(m);
      c.walls[k].forEach((g) => g.dispose());
    }
    if (c.trim.length) {
      const m = new THREE.Mesh(mergeGeometries(c.trim, false), trimMat);
      m.castShadow = m.receiveShadow = true;
      buildingGroup.add(m);
      c.trim.forEach((g) => g.dispose());
    }
  }
  scene.add(buildingGroup);

  // ---------- ground ----------
  const asphalt = createAsphaltTexture();
  const lw = land.maxX - land.minX, ld = land.maxZ - land.minZ;
  asphalt.repeat.set(lw / 8, ld / 8);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(lw, ld).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.95 })
  );
  ground.position.set((land.minX + land.maxX) / 2, 0, (land.minZ + land.maxZ) / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  // sidewalk slabs (raised 0.12 m)
  const slabMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(B, 0.12, B),
    new THREE.MeshStandardMaterial({ color: 0x9c9a94, roughness: 0.95 }), slabs.length);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  slabs.forEach(([x, z], n) => {
    m4.makeTranslation(x, 0.06, z);
    slabMesh.setMatrixAt(n, m4);
    slabMesh.setColorAt(n, col.setScalar(0.85 + rng() * 0.15));
  });
  slabMesh.receiveShadow = true;
  scene.add(slabMesh);

  // lane markings (dashed centre lines, skipping intersections)
  const dashes = [];
  const inInter = (t) => { const o = ((t % P) + P) % P; return o < S + 2 || o > P - S - 2; };
  for (let i = 0; i < COLS; i++) {
    const sx = X0 + i * P;
    for (let z = land.minZ + 4; z < land.maxZ - 4; z += 8) if (!inInter(z - Z0)) dashes.push([sx, z, 0.25, 3.5]);
  }
  for (let j = 0; j < ROWS; j++) {
    const sz = Z0 + j * P;
    for (let x = X0 + 4; x < land.maxX - 4; x += 8) if (!inInter(x - X0)) dashes.push([x, sz, 3.5, 0.25]);
  }
  const dashMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.02, 1),
    new THREE.MeshStandardMaterial({ color: 0xe8c547, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    dashes.length);
  dashes.forEach(([x, z, sx, sz], n) => {
    m4.compose(new THREE.Vector3(x, 0.03, z), new THREE.Quaternion(), new THREE.Vector3(sx, 1, sz));
    dashMesh.setMatrixAt(n, m4);
  });
  dashMesh.receiveShadow = true;
  scene.add(dashMesh);

  // ---------- waterfront park ----------
  const park = [];
  const pbox = (x0, y0, z0, w, h, d, color) => {
    const g = new THREE.BoxGeometry(w, h, d);
    paint(g, color);
    g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    park.push(g);
  };
  const px0 = WORLD.waterfrontX, pw = WORLD.parkWidth;
  pbox(px0, 0, land.minZ, pw, 0.06, ld, 0x5f8f48);              // grass
  pbox(px0 + 7, 0, land.minZ, 8, 0.1, ld, 0xc9c3b4);            // promenade
  pbox(px0 - 1, -4, land.minZ, 1, 4, ld, 0x6b6a66);             // quay wall
  const bz = WORLD.bridgeZ;
  for (const [a, b] of [[land.minZ, bz - 22], [bz + 22, land.maxZ]]) {
    pbox(px0 + 0.6, 1.0, a, 0.08, 0.08, b - a, 0x2f3b45);
    pbox(px0 + 0.6, 0.5, a, 0.06, 0.06, b - a, 0x2f3b45);
    for (let z = a; z <= b; z += 3) pbox(px0 + 0.57, 0, z, 0.12, 1.1, 0.12, 0x2f3b45);
  }
  const parkMesh = new THREE.Mesh(mergeGeometries(park, false), trimMat);
  parkMesh.receiveShadow = true;
  scene.add(parkMesh);
  park.forEach((g) => g.dispose());

  for (let z = land.minZ + 10; z < land.maxZ - 10; z += range(rng, 14, 26)) {
    addTree(px0 + range(rng, 22, 46), z);
  }
  for (let z = land.minZ + 20; z < land.maxZ - 20; z += 36) {
    addBench(px0 + 17.5, z + range(rng, -4, 4), Math.PI / 2);
  }

  // trees (instanced trunk + canopy)
  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.3, 2.6, 6).translate(0, 1.3, 0),
    new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 1 }), trees.length);
  const canopy = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(2.5, 1).scale(1, 0.9, 1).translate(0, 4.6, 0),
    new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), trees.length);
  const GREENS = [0x3f7a3a, 0x4e8a3f, 0x5a9444, 0x35692f];
  const q = new THREE.Quaternion(), vs = new THREE.Vector3(), vp = new THREE.Vector3();
  trees.forEach(([x, z, s], n) => {
    m4.compose(vp.set(x, 0.06, z), q, vs.set(s, s, s));
    trunk.setMatrixAt(n, m4);
    canopy.setMatrixAt(n, m4);
    canopy.setColorAt(n, col.set(pick(rng, GREENS)));
  });
  trunk.castShadow = canopy.castShadow = true;
  trunk.receiveShadow = canopy.receiveShadow = true;
  scene.add(trunk, canopy);

  // benches
  const bg = [];
  const bpart = (x, y, z, w, h, d, color) => {
    const g = new THREE.BoxGeometry(w, h, d); paint(g, color); g.translate(x, y, z); bg.push(g);
  };
  bpart(0, 0.45, 0, 1.8, 0.08, 0.5, 0x8a6a4a);
  bpart(0, 0.75, 0.22, 1.8, 0.45, 0.06, 0x8a6a4a);
  bpart(-0.8, 0.22, 0, 0.08, 0.44, 0.45, 0x2b2f33);
  bpart(0.8, 0.22, 0, 0.08, 0.44, 0.45, 0x2b2f33);
  const benchMesh = new THREE.InstancedMesh(mergeGeometries(bg, false), trimMat, benches.length);
  const qy = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  benches.forEach(([x, z, ry], n) => {
    m4.compose(vp.set(x, 0.06, z), qy.setFromAxisAngle(up, ry), one);
    benchMesh.setMatrixAt(n, m4);
  });
  benchMesh.castShadow = benchMesh.receiveShadow = true;
  scene.add(benchMesh);

  // street lamps
  const poleMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.07, 0.1, 6, 6).translate(0, 3, 0),
    new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.7 }), lamps.length);
  const headMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.3, 8, 6).translate(0, 6.2, 0),
    new THREE.MeshBasicMaterial({ color: 0xfff1c0 }), lamps.length);
  lamps.forEach(([x, z], n) => {
    m4.makeTranslation(x, 0.12, z);
    poleMesh.setMatrixAt(n, m4);
    headMesh.setMatrixAt(n, m4);
  });
  scene.add(poleMesh, headMesh);

  return { colliders, update() {} };
}
