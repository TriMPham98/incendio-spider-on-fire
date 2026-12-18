import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD } from './config.js';
import { createFacadeTextures, createAsphaltTexture, createSidewalkTexture } from './city/textures.js';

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

// Keep-out zone for the bridge approach ramp: x -300..-235, z bridgeZ +-22.
const KEEP = { minX: -300, maxX: -235, minZ: WORLD.bridgeZ - 22, maxZ: WORLD.bridgeZ + 22 };
const inKeep = (x, z, pad = 0) =>
  x > KEEP.minX - pad && x < KEEP.maxX + pad && z > KEEP.minZ - pad && z < KEEP.maxZ + pad;
const nearSpawn = (x, z, r = 12) => Math.hypot(x - WORLD.spawn.x, z - WORLD.spawn.z) < r;

const BROWNSTONE = [0x8a5a44, 0x7b4b3a, 0x93604a, 0x6e4636, 0xa56b4f, 0x9a5546, 0xb08968];
const BRICK = [0xa0503c, 0x8e4333, 0x7a3e30, 0x9c6a50, 0x8f3f32, 0x6f4a3a];
const LIMESTONE = [0xd8cdb4, 0xcfc4aa, 0xe0d6c0];
const GLASS = [0x7f9bb5, 0x6e8aa3, 0x8ea3b0, 0x9aa8b3, 0x5d7790, 0x7b92a6];
const CARS = [0xb52a2a, 0x1f3a5f, 0xdcdcdc, 0x222426, 0xc9a227, 0x3e5c3b, 0x7a7d80, 0x8a1c3a, 0xeeeeee];
const ROWV = ['brownstone', 'brownstone', 'brownstone', 'brick', 'brickPaired'];
const SLAB_H = 0.15;

// shared scratch (no per-frame allocation; these are build-time only)
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0), _col = new THREE.Color();

export function createCity(scene) {
  const colliders = [];
  const rng = mulberry32(1861);
  const { land, blockSize: B, streetWidth: SW } = WORLD;
  const P = B + SW, S = SW / 2;
  const X0 = WORLD.waterfrontX + WORLD.parkWidth + S;
  const Z0 = land.minZ + S;
  const COLS = Math.floor((land.maxX - (X0 + S) - B) / P) + 1;
  const ROWS = Math.floor((land.maxZ - (Z0 + S) - B) / P) + 1;

  // ---------- materials ----------
  const V = createFacadeTextures();
  const envMats = [];
  const mats = {};
  for (const k of Object.keys(V)) {
    const t = V[k];
    mats[k] = new THREE.MeshStandardMaterial({
      map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap,
      emissiveMap: t.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.4,
      vertexColors: true, roughness: 1, metalness: t.glass ? 0.1 : 0,
      envMapIntensity: t.glass ? 1.6 : 0.3,
    });
    envMats.push(mats[k]);
  }
  const FARTEX = { brick: V.brick, glass: V.glass };
  const farMats = {
    brick: new THREE.MeshLambertMaterial({ map: V.brick.map, vertexColors: true }),
    glass: new THREE.MeshLambertMaterial({ map: V.glass.map, vertexColors: true }),
  };
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.3 });
  const carMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.2, envMapIntensity: 1.0 });
  envMats.push(trimMat, carMat);

  // ---------- chunk buckets (2x2 blocks) ----------
  const chunks = new Map();
  const getChunk = (i, j, bx, bz) => {
    const key = `${i >> 1},${j >> 1}`;
    let c = chunks.get(key);
    if (!c) {
      c = {
        walls: {}, far: { brick: [], glass: [] }, trim: [],
        fire: [], hydrants: [], cars: [], strees: [], pits: [], cross: [], manholes: [], lamps: [],
        minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity,
      };
      chunks.set(key, c);
    }
    c.minX = Math.min(c.minX, bx); c.maxX = Math.max(c.maxX, bx + B);
    c.minZ = Math.min(c.minZ, bz); c.maxZ = Math.max(c.maxZ, bz + B);
    return c;
  };
  const paint = (g, color, jitter = 1) => {
    _col.set(color).multiplyScalar(jitter);
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = _col.r; a[i * 3 + 1] = _col.g; a[i * 3 + 2] = _col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  };
  function wallGeo(bayW, vRep, x0, y0, z0, w, h, d, color, jitter) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const txW = Math.max(1, Math.round(w / (2 * bayW)));
    const txD = Math.max(1, Math.round(d / (2 * bayW)));
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 4; k++) {
        const idx = f * 4 + k;
        if (f === 2 || f === 3) { uv.setXY(idx, 0.02, 0.02); continue; }
        uv.setXY(idx, uv.getX(idx) * (f < 2 ? txD : txW), uv.getY(idx) * vRep);
      }
    }
    paint(g, color, jitter);
    g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    return g;
  }
  // Facade wall block (near + far LOD geometry). Returns height.
  function addWall(c, v, x0, y0, z0, w, floors, d, color) {
    const { bayW, floorH, glass } = V[v];
    const h = floors * floorH;
    const jit = 0.92 + rng() * 0.16;
    (c.walls[v] ??= []).push(wallGeo(bayW, floors / 2, x0, y0, z0, w, h, d, color, jit));
    const fk = glass ? 'glass' : 'brick';
    const ft = FARTEX[fk];
    c.far[fk].push(wallGeo(ft.bayW, h / (2 * ft.floorH), x0, y0, z0, w, h, d, color, jit));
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
    for (const hy of [0.7, 2.1]) addTrimGeo(c, new THREE.CylinderGeometry(1.45, 1.45, 0.08, 10).translate(cx, y + 2.65 + hy, cz), 0x2b2b2b);
    addTrimGeo(c, new THREE.ConeGeometry(1.6, 1.1, 10).translate(cx, y + 2.65 + 2.8 + 0.55, cz), 0x3f3a36);
  }
  function acUnits(c, x0, z0, w, d, y, n) {
    for (let i = 0; i < n; i++) {
      const ux = x0 + 2 + rng() * Math.max(0.1, w - 5), uz = z0 + 2 + rng() * Math.max(0.1, d - 5);
      addTrim(c, ux, y, uz, 1.8, 1.1, 1.6, 0x9a9ea3);
      addTrim(c, ux + 0.2, y + 1.1, uz + 0.2, 1.4, 0.1, 1.2, 0x6c7075);
    }
  }
  function bulkhead(c, x0, z0, w, d, y) {
    const bw = Math.min(5, w * 0.3), bd = Math.min(5, d * 0.3);
    const bx = x0 + range(rng, 2, Math.max(2.1, w - bw - 2)), bz = z0 + range(rng, 2, Math.max(2.1, d - bd - 2));
    addTrim(c, bx, y, bz, bw, 2.8, bd, 0xa7a196);
    addTrim(c, bx - 0.15, y + 2.8, bz - 0.15, bw + 0.3, 0.2, bd + 0.3, 0x5a5650);
  }
  // Roof: cap slab (collider top = y + capT), optional parapet/cornice/bulkhead.
  function roof(c, x0, z0, w, d, y, color, o = {}) {
    const capT = o.capT ?? 0.3, over = o.over ?? 0.2;
    addTrim(c, x0 - over, y, z0 - over, w + 2 * over, capT, d + 2 * over, color);
    if (o.cornice) {
      addTrim(c, x0 - over + 0.1, y - 0.5, z0 - over + 0.1, w + 2 * over - 0.2, 0.5, d + 2 * over - 0.2, 0xb9ac95);
    }
    if (o.parapet) {
      const t = 0.35, ph = 0.8, pc = 0xb9ad98, yy = y + capT;
      addTrim(c, x0 - over, yy, z0 - over, w + 2 * over, ph, t, pc);
      addTrim(c, x0 - over, yy, z0 + d + over - t, w + 2 * over, ph, t, pc);
      addTrim(c, x0 - over, yy, z0 - over + t, t, ph, d + 2 * over - 2 * t, pc);
      addTrim(c, x0 + w + over - t, yy, z0 - over + t, t, ph, d + 2 * over - 2 * t, pc);
    }
    if (o.bulk) bulkhead(c, x0, z0, w, d, y + capT);
  }
  // fire escape modules on one facade; (fx,fz)=wall face point, ry = outward facing
  function fireEscape(c, fx, fz, ry, floors, floorH) {
    for (let f = 1; f < floors; f++) c.fire.push([fx, f * floorH + 0.2, fz, ry]);
  }

  // ---------- shared small geometries ----------
  const boxAt = (w, h, d, x, y, z, col, rx = 0, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z); paint(g, col); return g;
  };
  const fireGeo = mergeGeometries([
    boxAt(2.4, 0.08, 1.1, 0, 0, 0.55, 0x23282c),
    boxAt(2.4, 0.05, 0.05, 0, 1.0, 1.1, 0x23282c), boxAt(2.4, 0.05, 0.05, 0, 0.5, 1.1, 0x23282c),
    boxAt(0.05, 0.05, 1.1, -1.2, 1.0, 0.55, 0x23282c), boxAt(0.05, 0.05, 1.1, 1.2, 1.0, 0.55, 0x23282c),
    boxAt(0.05, 1.0, 0.05, -1.2, 0.5, 1.1, 0x23282c), boxAt(0.05, 1.0, 0.05, 1.2, 0.5, 1.1, 0x23282c),
    boxAt(0.05, 1.0, 0.05, 0, 0.5, 1.1, 0x23282c),
    boxAt(0.6, 4.0, 0.06, 0.6, -1.5, 0.9, 0x23282c, 0, -0.5), // stair run
  ]);
  const hydrantGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.14, 0.17, 0.55, 8).translate(0, 0.28, 0),
    new THREE.SphereGeometry(0.15, 8, 5).translate(0, 0.58, 0),
    new THREE.CylinderGeometry(0.06, 0.06, 0.4, 6).rotateZ(Math.PI / 2).translate(0, 0.38, 0),
  ].map((g, i) => { paint(g, 0xb3261e); return g; }));
  const carGeo = mergeGeometries([
    boxAt(1.8, 0.5, 4.3, 0, 0.5, 0, 0xffffff),
    boxAt(1.6, 0.45, 2.3, 0, 0.97, -0.2, 0x1c222a),
    boxAt(0.2, 0.5, 0.65, -0.88, 0.27, 1.3, 0x111111), boxAt(0.2, 0.5, 0.65, 0.88, 0.27, 1.3, 0x111111),
    boxAt(0.2, 0.5, 0.65, -0.88, 0.27, -1.3, 0x111111), boxAt(0.2, 0.5, 0.65, 0.88, 0.27, -1.3, 0x111111),
  ]);
  const crossGeo = new THREE.BoxGeometry(1, 0.02, 1);
  const manholeGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.03, 12);
  const pitGeo = new THREE.CylinderGeometry(0.7, 0.7, 0.03, 10);
  const strunkGeo = new THREE.CylinderGeometry(0.12, 0.18, 3.2, 6).translate(0, 1.6, 0);
  const scanopyGeo = new THREE.IcosahedronGeometry(1.7, 1).scale(1, 0.9, 1).translate(0, 4.4, 0);
  const lampGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.1, 6, 6).translate(0, 3, 0),
    new THREE.BoxGeometry(1.0, 0.08, 0.08).translate(0.45, 6.0, 0),
    new THREE.SphereGeometry(0.28, 8, 6).translate(0.95, 5.95, 0),
  ].map((g, i) => { paint(g, i === 2 ? 0xfff1c0 : 0x2b2f33); return g; }));
  const crossMat = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const manMat = new THREE.MeshStandardMaterial({ color: 0x2c2d2f, roughness: 0.5, metalness: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const pitMat = new THREE.MeshStandardMaterial({ color: 0x2b2118, roughness: 1 });
  const strunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 1 });
  const scanopyMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true, envMapIntensity: 0.3 });
  const fireMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4, envMapIntensity: 0.5 });
  const hydMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  envMats.push(scanopyMat, fireMat, hydMat);

  // ---------- global (non-chunked) prop lists ----------
  const slabs = [], trees = [], benches = [];
  const addTree = (x, z) => { if (!inKeep(x, z, 3) && !nearSpawn(x, z)) trees.push([x, z, range(rng, 0.8, 1.3)]); };
  const addBench = (x, z, ry) => { if (!inKeep(x, z, 3)) benches.push([x, z, ry]); };
  const GREENS = [0x3f7a3a, 0x4e8a3f, 0x5a9444, 0x35692f];

  // ---------- districts ----------
  const T = { x: 300, z: -200 };
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const bx = X0 + S + i * P, bz = Z0 + S + j * P;
      const cx = bx + B / 2, cz = bz + B / 2;
      const c = getChunk(i, j, bx, bz);
      const ix = bx + 3, iz = bz + 3, IN = B - 6;
      const spawnHere = WORLD.spawn.x >= bx && WORLD.spawn.x < bx + B && WORLD.spawn.z >= bz && WORLD.spawn.z < bz + B;
      const bridgeHere = i === 0 && bz < WORLD.bridgeZ + 22 && bz + B > WORLD.bridgeZ - 22;
      const plaza = spawnHere || bridgeHere;
      slabs.push([cx, cz]);
      collide(bx, bz, B, B, plaza ? SLAB_H + 0.04 : SLAB_H); // low walkable slab collider
      streetDetail(c, i, j, bx, bz, plaza);

      const dT = Math.hypot(cx - T.x, cz - T.z);
      if (plaza) {
        addTrim(c, ix, SLAB_H, iz, IN, 0.04, IN, 0xb5b0a4);
        for (const [tx, tz] of [[ix + 4, iz + 4], [ix + IN - 4, iz + 4], [ix + 4, iz + IN - 4], [ix + IN - 4, iz + IN - 4]]) addTree(tx, tz);
        addBench(ix + IN - 6, iz + IN / 2, -Math.PI / 2);
        addBench(ix + IN / 2, iz + IN - 6, Math.PI);
      } else if (dT < 135) towerBlock(c, ix, iz, IN, dT);
      else if (cx < 80 && Math.abs(cz) < 220) loftBlock(c, ix, iz, IN);
      else if (cx < 120 || cz > 220) rowBlock(c, ix, iz, IN);
      else midBlock(c, ix, iz, IN, dT < 215);
    }
  }

  // street-level dressing for one block (lamps, hydrants, parked cars, street trees, crosswalks, manholes)
  function streetDetail(c, i, j, bx, bz, plaza) {
    for (const [lx, lz] of [[1, 1], [B - 1, 1], [1, B - 1], [B - 1, B - 1]]) {
      const px = bx + lx, pz = bz + lz;
      if (!inKeep(px, pz, 2) && !nearSpawn(px, pz)) c.lamps.push([px, SLAB_H, pz, 0]);
    }
    // hydrants
    for (let k = 0; k < 2; k++) {
      const onX = rng() < 0.5, u = range(rng, 8, B - 8), edge = rng() < 0.5 ? 1.2 : B - 1.2;
      const x = onX ? bx + u : bx + edge, z = onX ? bz + edge : bz + u;
      if (!inKeep(x, z, 2)) c.hydrants.push([x, SLAB_H, z, 0]);
    }
    // parked cars (both curbs, 4 sides)
    for (let side = 0; side < 4; side++) {
      for (let u = 9; u < B - 7; u += 6.5) {
        if (rng() > 0.32) continue;
        const along = u + range(rng, -0.6, 0.6);
        let x, z, ry;
        if (side === 0) { x = bx - 2.4; z = bz + along; ry = 0; }
        else if (side === 1) { x = bx + B + 2.4; z = bz + along; ry = Math.PI; }
        else if (side === 2) { x = bx + along; z = bz - 2.4; ry = Math.PI / 2; }
        else { x = bx + along; z = bz + B + 2.4; ry = -Math.PI / 2; }
        if (inKeep(x, z, 4)) continue;
        c.cars.push([x, 0, z, ry, 1, pick(rng, CARS)]);
      }
    }
    // street trees in pits (trunk positions avoid stoops: u mod 6 = 0.9)
    if (!plaza) {
      for (let side = 0; side < 4; side++) {
        for (let k = 2; k < 9; k += 2) {
          if (rng() > 0.45) continue;
          const u = 6 * k + 0.9, e = 1.6;
          const x = side === 0 ? bx + e : side === 1 ? bx + B - e : bx + u;
          const z = side === 2 ? bz + e : side === 3 ? bz + B - e : bz + u;
          if (inKeep(x, z, 5) || nearSpawn(x, z)) continue;
          c.strees.push([x, SLAB_H, z, 0, range(rng, 0.8, 1.2), pick(rng, GREENS)]);
          c.pits.push([x, SLAB_H, z, 0]);
        }
      }
    }
    // intersection at the block's NW corner: crosswalks + manhole; plus a mid-block manhole
    const sx = bx - S, sz = bz - S;
    for (const dir of [-1, 1]) {
      for (let k = -4; k <= 4; k++) {
        const o = k * 1.5;
        // across the E-W street (stripes along x), on west/east arms
        const x1 = sx + dir * (S + 2.5), z1 = sz + o;
        if (!inKeep(x1, z1)) c.cross.push([x1, 0.03, z1, 0, 0, 3, 0.55]);
        // across the N-S street (stripes along z), on north/south arms
        const x2 = sx + o, z2 = sz + dir * (S + 2.5);
        if (!inKeep(x2, z2)) c.cross.push([x2, 0.03, z2, 0, 0, 0.55, 3]);
      }
    }
    if (!inKeep(sx + 3, sz + 3, 2)) c.manholes.push([sx + 3, 0.015, sz + 3, 0]);
    if (!inKeep(sx + 3, bz + 30, 2)) c.manholes.push([sx + 3, 0.015, bz + 30, 0]);
  }

  // ---------- building blocks ----------
  function rowBlock(c, ix, iz, IN) {
    const alongX = rng() < 0.5;
    const depth = 22, hw = 6;
    const rect = (u, v, du, dv) => alongX ? { x: ix + u, z: iz + v, w: du, d: dv } : { x: ix + v, z: iz + u, w: dv, d: du };
    const n = Math.floor(IN / hw);
    for (let side = 0; side < 2; side++) {
      const v0 = side === 0 ? 0 : IN - depth;
      let prevFloors = 0, prevKey = '';
      for (let g = 0; g < n; g += 3) {
        const cnt = Math.min(3, n - g);
        let floors;
        do { floors = 3 + Math.floor(rng() * 3); } while (floors === prevFloors);
        prevFloors = floors;
        let h = 0, vMid = 'brownstone';
        for (let k = 0; k < cnt; k++) {
          let v, color, key;
          do { v = pick(rng, ROWV); color = pick(rng, v === 'brownstone' ? BROWNSTONE : BRICK); key = v + color; } while (key === prevKey);
          prevKey = key;
          if (k === 1 || cnt < 3) vMid = v;
          const r = rect((g + k) * hw, v0, hw, depth);
          h = addWall(c, v, r.x, 0, r.z, r.w, floors, r.d, color);
          const s = rect((g + k) * hw + 0.6, side === 0 ? -1.6 : IN, 1.8, 1.6); // stoop
          addTrim(c, s.x, 0, s.z, s.w, 1.5, s.d, 0xb9ab95);
          addTrim(c, s.x - 0.1, 1.5, s.z - 0.1, s.w + 0.2, 0.1, s.d + 0.2, 0x9d907c);
        }
        const r = rect(g * hw, v0, cnt * hw, depth);
        roof(c, r.x, r.z, r.w, r.d, h, pick(rng, [0x3a3a3c, 0x4a4540, 0x555555]), { capT: 0.4, over: 0.3, cornice: true });
        collide(r.x, r.z, r.w, r.d, h + 0.4);
        if (rng() < 0.5) acUnits(c, r.x, r.z, r.w, r.d, h + 0.4, 1 + Math.floor(rng() * 2));
        if (rng() < 0.12) waterTower(c, r.x + r.w / 2, h + 0.4, r.z + r.d / 2);
        if (rng() < 0.15) bulkhead(c, r.x, r.z, r.w, r.d, h + 0.4);
        if (rng() < 0.5) { // fire escape on a middle house of the group
          const uc = (g + cnt / 2) * hw;
          if (alongX) fireEscape(c, ix + uc, iz + (side === 0 ? 0 : IN), side === 0 ? Math.PI : 0, floors, V[vMid].floorH);
          else fireEscape(c, ix + (side === 0 ? 0 : IN), iz + uc, side === 0 ? -Math.PI / 2 : Math.PI / 2, floors, V[vMid].floorH);
        }
      }
    }
  }

  function facadeFace(x0, z0, w, d) { // pick an outward facing wall midpoint
    const f = Math.floor(rng() * 4);
    if (f === 0) return [x0 + w / 2, z0, Math.PI];
    if (f === 1) return [x0 + w / 2, z0 + d, 0];
    if (f === 2) return [x0, z0 + d / 2, -Math.PI / 2];
    return [x0 + w, z0 + d / 2, Math.PI / 2];
  }

  function loftBlock(c, ix, iz, IN) {
    const twoLots = rng() < 0.55, swap = rng() < 0.5;
    const lots = twoLots ? [[0, 0, IN, 25], [0, IN - 25, IN, 25]] : [[0, 0, IN, IN]];
    let prev = '';
    for (const [u, v, du, dv] of lots) {
      const sh = rng() * 2.5;
      const w = (swap ? dv : du) - sh, d = (swap ? du : dv) - sh;
      const x0 = ix + (swap ? v : u) + sh / 2, z0 = iz + (swap ? u : v) + sh / 2;
      let variant;
      do { variant = pick(rng, ['loft', 'brick', 'brickPaired']); } while (variant === prev);
      prev = variant;
      const floors = variant === 'loft' ? 4 + Math.floor(rng() * 4) : 5 + Math.floor(rng() * 4);
      const h = addWall(c, variant, x0, 0, z0, w, floors, d, pick(rng, BRICK));
      roof(c, x0, z0, w, d, h, 0x3a3a3c, { parapet: true, cornice: true, bulk: rng() < 0.7 });
      collide(x0, z0, w, d, h + 0.3);
      acUnits(c, x0, z0, w, d, h + 0.3, 2 + Math.floor(rng() * 3));
      if (rng() < 0.6) waterTower(c, x0 + range(rng, 4, w - 4), h + 0.3, z0 + range(rng, 4, d - 4));
      if (rng() < 0.7) { const [fx, fz, ry] = facadeFace(x0, z0, w, d); fireEscape(c, fx, fz, ry, floors, V[variant].floorH); }
    }
  }

  function midBlock(c, ix, iz, IN, modern) {
    const q = 25, gap = IN - 2 * q;
    let prev = '';
    for (const [u, v] of [[0, 0], [q + gap, 0], [0, q + gap], [q + gap, q + gap]]) {
      if (rng() < 0.12) continue;
      const sh = rng() * 2;
      const w = q - sh, d = q - sh, x0 = ix + u + sh / 2, z0 = iz + v + sh / 2;
      let variant;
      do {
        const roll = rng();
        variant = modern && roll < 0.55 ? (rng() < 0.5 ? 'glass' : 'glassStrip')
          : roll < 0.7 ? 'brick' : roll < 0.8 ? 'brickPaired' : roll < 0.9 ? 'loft' : 'brownstone';
      } while (variant === prev);
      prev = variant;
      const glass = V[variant].glass;
      const floors = 3 + Math.floor(rng() * (modern ? 12 : 8));
      const color = glass ? pick(rng, GLASS) : rng() < 0.25 ? pick(rng, LIMESTONE) : pick(rng, BRICK);
      const h = addWall(c, variant, x0, 0, z0, w, floors, d, color);
      roof(c, x0, z0, w, d, h, 0x3a3a3c, { parapet: true, cornice: !glass, bulk: rng() < 0.6 });
      collide(x0, z0, w, d, h + 0.3);
      acUnits(c, x0, z0, w, d, h + 0.3, 1 + Math.floor(rng() * 3));
      if (!glass && rng() < 0.3) waterTower(c, x0 + w / 2, h + 0.3, z0 + d / 2);
      if (!glass && rng() < 0.45) { const [fx, fz, ry] = facadeFace(x0, z0, w, d); fireEscape(c, fx, fz, ry, floors, V[variant].floorH); }
    }
  }

  function towerBlock(c, ix, iz, IN, dT) {
    const podium = rng() < 0.4;
    let baseY = 0;
    if (podium) {
      const ph = addWall(c, 'loft', ix + 1, 0, iz + 1, IN - 2, 3, IN - 2, pick(rng, BRICK));
      roof(c, ix + 1, iz + 1, IN - 2, IN - 2, ph, 0x3a3a3c, { parapet: true, bulk: true });
      collide(ix + 1, iz + 1, IN - 2, IN - 2, ph + 0.3);
      baseY = ph + 0.3;
    }
    const fw = range(rng, 26, 36), fd = range(rng, 26, 36);
    const x0 = ix + (IN - fw) / 2 + range(rng, -4, 4), z0 = iz + (IN - fd) / 2 + range(rng, -4, 4);
    const tv = rng() < 0.6 ? 'glass' : 'glassStrip';
    const Htarget = Math.max(45, 150 * (1 - dT / 190)) * range(rng, 0.75, 1.0) - baseY;
    const floors = Math.max(10, Math.round(Htarget / V[tv].floorH));
    const f1 = Math.round(floors * 0.7), f2 = floors - f1;
    const color = pick(rng, GLASS);
    const h1 = addWall(c, tv, x0, baseY, z0, fw, f1, fd, color);
    roof(c, x0, z0, fw, fd, baseY + h1, 0x55595e, { capT: 0.3, over: 0.1 });
    let top = baseY + h1;
    const ins = 4, ux = x0 + ins, uz = z0 + ins, uw = fw - 2 * ins, ud = fd - 2 * ins;
    collide(x0, z0, fw, fd, top + 0.3);
    if (f2 > 0) {
      const h2 = addWall(c, tv, ux, top + 0.3, uz, uw, f2, ud, color);
      top += 0.3 + h2;
      collide(ux, uz, uw, ud, top + 0.3);
      roof(c, ux, uz, uw, ud, top, 0x55595e, { capT: 0.3, over: 0.1 });
    }
    addTrim(c, ux + uw / 2 - 4, top + 0.3, uz + ud / 2 - 4, 8, 4, 8, 0x8d9399);
    addTrim(c, ux + uw / 2 - 4.2, top + 4.3, uz + ud / 2 - 4.2, 8.4, 0.3, 8.4, 0x5a5e63);
    if (top > 100) addTrim(c, ux + uw / 2 - 0.3, top + 4.6, uz + ud / 2 - 0.3, 0.6, 14, 0.6, 0xb0b5ba);
  }

  // ---------- build chunk LODs ----------
  const merge = (arr, center) => {
    if (!arr || !arr.length) return null;
    const g = mergeGeometries(arr, false);
    g.translate(-center.x, 0, -center.z);
    g.computeBoundingSphere();
    arr.forEach((a) => a.dispose());
    return g;
  };
  function inst(geo, mat, items, center, shadow) {
    if (!items.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, items.length);
    for (let n = 0; n < items.length; n++) {
      const it = items[n];
      _p.set(it[0] - center.x, it[1], it[2] - center.z);
      _q.setFromAxisAngle(_up, it[3] || 0);
      if (it.length === 7) _s.set(it[5], 1, it[6]); // crosswalk stripe (sx, sz)
      else { const s = it[4] ?? 1; _s.set(s, s, s); }
      _m.compose(_p, _q, _s);
      m.setMatrixAt(n, _m);
      if (it.length === 6) m.setColorAt(n, _col.set(it[5]));
    }
    m.castShadow = shadow; m.receiveShadow = true;
    m.computeBoundingSphere();
    return m;
  }
  const NEAR_DETAIL = 170, FAR_DIST = 330;
  const lods = [];
  for (const c of chunks.values()) {
    const center = new THREE.Vector3((c.minX + c.maxX) / 2, 0, (c.minZ + c.maxZ) / 2);
    const L0 = new THREE.Group(), L1 = new THREE.Group(), LF = new THREE.Group();
    const addBoth = (geo, mat) => {
      if (!geo) return;
      for (const grp of [L0, L1]) {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = m.receiveShadow = true;
        grp.add(m);
      }
    };
    for (const v of Object.keys(c.walls)) addBoth(merge(c.walls[v], center), mats[v]);
    addBoth(merge(c.trim, center), trimMat);
    for (const grp of [L0, L1]) { const l = inst(lampGeo, trimMat, c.lamps, center, false); if (l) grp.add(l); }
    const det = (geo, mat, items, shadow = false) => { const m = inst(geo, mat, items, center, shadow); if (m) L0.add(m); };
    det(fireGeo, fireMat, c.fire);
    det(hydrantGeo, hydMat, c.hydrants);
    det(carGeo, carMat, c.cars);
    det(strunkGeo, strunkMat, c.strees);
    det(scanopyGeo, scanopyMat, c.strees);
    det(pitGeo, pitMat, c.pits);
    det(crossGeo, crossMat, c.cross);
    det(manholeGeo, manMat, c.manholes);
    for (const k of ['brick', 'glass']) {
      const fg = merge(c.far[k], center);
      if (fg) { const m = new THREE.Mesh(fg, farMats[k]); m.castShadow = m.receiveShadow = true; LF.add(m); }
    }
    const lod = new THREE.LOD();
    lod.position.copy(center);
    lod.addLevel(L0, 0);
    lod.addLevel(L1, NEAR_DETAIL, 0.05);
    lod.addLevel(LF, FAR_DIST, 0.05);
    scene.add(lod);
    lods.push(lod);
  }

  // ---------- ground ----------
  const asph = createAsphaltTexture();
  const lw = land.maxX - land.minX, ld = land.maxZ - land.minZ;
  for (const t of [asph.map, asph.roughnessMap]) t.repeat.set(lw / 24, ld / 24);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(lw, ld).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: asph.map, roughnessMap: asph.roughnessMap, roughness: 1, envMapIntensity: 0.4 })
  );
  envMats.push(ground.material);
  ground.position.set((land.minX + land.maxX) / 2, 0, (land.minZ + land.maxZ) / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  // sidewalk slabs (tiled concrete, 0.15 m curb)
  const slabGeo = new THREE.BoxGeometry(B, SLAB_H, B);
  const suv = slabGeo.attributes.uv;
  for (let k = 0; k < suv.count; k++) suv.setXY(k, suv.getX(k) * B / 2, suv.getY(k) * B / 2);
  const slabMesh = new THREE.InstancedMesh(slabGeo, new THREE.MeshStandardMaterial({ map: createSidewalkTexture(), roughness: 0.95, envMapIntensity: 0.3 }), slabs.length);
  envMats.push(slabMesh.material);
  slabs.forEach(([x, z], n) => {
    _m.makeTranslation(x, SLAB_H / 2, z);
    slabMesh.setMatrixAt(n, _m);
  });
  slabMesh.receiveShadow = true;
  scene.add(slabMesh);

  // lane markings (dashed centre lines, clear of intersections/crosswalks)
  const dashes = [];
  const inInter = (t) => { const o = ((t % P) + P) % P; return o < S + 5 || o > P - S - 5; };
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
    _m.compose(_p.set(x, 0.03, z), _q.identity(), _s.set(sx, 1, sz));
    dashMesh.setMatrixAt(n, _m);
  });
  dashMesh.receiveShadow = true;
  dashMesh.computeBoundingSphere();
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
  pbox(px0, 0, land.minZ, pw, 0.06, ld, 0x5f8f48);
  pbox(px0 + 7, 0, land.minZ, 8, 0.1, ld, 0xc9c3b4);
  pbox(px0 - 1, -4, land.minZ, 1, 4, ld, 0x6b6a66);
  const bzr = WORLD.bridgeZ;
  for (const [a, b] of [[land.minZ, bzr - 22], [bzr + 22, land.maxZ]]) {
    pbox(px0 + 0.6, 1.0, a, 0.08, 0.08, b - a, 0x2f3b45);
    pbox(px0 + 0.6, 0.5, a, 0.06, 0.06, b - a, 0x2f3b45);
    for (let z = a; z <= b; z += 3) pbox(px0 + 0.57, 0, z, 0.12, 1.1, 0.12, 0x2f3b45);
  }
  const parkMesh = new THREE.Mesh(mergeGeometries(park, false), trimMat);
  parkMesh.receiveShadow = true;
  scene.add(parkMesh);
  park.forEach((g) => g.dispose());
  colliders.push(new THREE.Box3(new THREE.Vector3(px0, 0, land.minZ), new THREE.Vector3(px0 + pw, 0.1, land.maxZ)));

  for (let z = land.minZ + 10; z < land.maxZ - 10; z += range(rng, 14, 26)) addTree(px0 + range(rng, 22, 46), z);
  for (let z = land.minZ + 20; z < land.maxZ - 20; z += 36) addBench(px0 + 17.5, z + range(rng, -4, 4), Math.PI / 2);

  const zero = new THREE.Vector3();
  const treeItems = trees.map(([x, z, s]) => [x, 0.06, z, 0, s, pick(rng, GREENS)]);
  const trunk = inst(new THREE.CylinderGeometry(0.22, 0.3, 2.6, 6).translate(0, 1.3, 0), strunkMat, treeItems.map((t) => t.slice(0, 5)), zero, true);
  const canopy = inst(new THREE.IcosahedronGeometry(2.5, 1).scale(1, 0.9, 1).translate(0, 4.6, 0), scanopyMat, treeItems, zero, true);
  if (trunk) scene.add(trunk, canopy);

  const bg = [
    boxAt(1.8, 0.08, 0.5, 0, 0.45, 0, 0x8a6a4a), boxAt(1.8, 0.45, 0.06, 0, 0.75, 0.22, 0x8a6a4a),
    boxAt(0.08, 0.44, 0.45, -0.8, 0.22, 0, 0x2b2f33), boxAt(0.08, 0.44, 0.45, 0.8, 0.22, 0, 0x2b2f33),
  ];
  const benchMesh = inst(mergeGeometries(bg, false), trimMat, benches.map(([x, z, ry]) => [x, 0.06, z, ry]), zero, false);
  if (benchMesh) scene.add(benchMesh);

  // ---------- runtime ----------
  let lastEnv = null;
  function update() {
    // let facades/props sample the sky PMREM with their own envMapIntensity
    if (scene.environment !== lastEnv) {
      lastEnv = scene.environment;
      for (const m of envMats) { m.envMap = lastEnv; m.needsUpdate = true; }
    }
  }
  update();

  return { colliders, update };
}
