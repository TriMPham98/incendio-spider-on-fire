import { addInteriors } from './city/interiors.js';
import { drive, laneCars, laneDrift, settle } from './city/traffic.js';
import { streetVents } from './city/vents.js';
import { dressStreets } from './city/streets.js';
import { lightPools } from './city/finishes.js';
import { wetStreet, vehicleSpill, enableReflection } from './city/reflections.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blocks, WORLD } from './config.js';
import {
  createFacadeTextures,
  createAsphaltTexture,
  createSidewalkTexture,
  createPlazaTexture,
} from './city/textures.js';
import { buildCathedral } from './city/cathedral.js';
import { buildPlaza, makeSign } from './city/plaza.js';
import { fireEscape } from './city/fireEscape.js';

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

const SLAB_H = 0.16;
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _col = new THREE.Color();

function freezeStatic(obj) {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
  return obj;
}

export function createCity(scene) {
  const colliders = [];
  WORLD.mapFootprints.length = 0;
  const rng = mulberry32(2026);
  const { land } = WORLD;

  // ---------- PBR materials ----------
  const V = createFacadeTextures();

  const roomTime = { value: 0 };
  const roomMotion = { value: 1 };
  const mats = {};
  for (const k of Object.keys(V)) {
    const t = V[k];
    mats[k] = new THREE.MeshStandardMaterial({
      map: t.map,
      normalMap: t.normalMap,
      roughnessMap: t.roughnessMap,
      emissiveMap: t.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: (t.emissiveBoost ?? 1.0) * (k === 'storefront' ? 0.64 : 0.58),
      vertexColors: true,
      roughness: 1,
      metalness: t.glass ? 0.16 : 0.04,
      envMapIntensity: t.glass ? 1.55 : 0.4,
    });
    if (t.bays) addInteriors(mats[k], t.bays, roomTime, roomMotion);
  }

  const trimMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.15,
    envMapIntensity: 0.45,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.35,
    metalness: 0.72,
    envMapIntensity: 1.1,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
  });
  glowMat.color.setScalar(1.6); // HDR lamps, marquees & subway globes bloom against the midnight sky
  // ---------- global merged geometry buckets (ultra-low draw calls!) ----------
  const wallBuckets = {};
  for (const k of Object.keys(V)) wallBuckets[k] = [];
  const trimShadowGeos = [];
  const trimDetailGeos = [];
  const inlayGeos = [[], []]; // thin finishes laid on a floor: a runner, and the trim laid on that
  const roofs = [];
  const metalGeos = [];
  const glowGeos = [];
  const markingsGeos = [];

  const paint = (g, color, jitter = 1, groundAO = false, baseY = 0) => {
    _col.set(color).multiplyScalar(jitter);
    const pos = g.attributes.position;
    const n = pos.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      let ao = 1;
      if (groundAO) {
        const y = pos.getY(i) + baseY;
        // Baked ground-contact ambient occlusion (replaces heavy runtime SSAO)
        ao = y < 6.0 ? 0.62 + 0.38 * Math.max(0, y / 6.0) : 1.0;
      }
      a[i * 3] = _col.r * ao;
      a[i * 3 + 1] = _col.g * ao;
      a[i * 3 + 2] = _col.b * ao;
    }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };

  function ensureIndexedClean(g) {
    const count = g.attributes.position.count;
    if (!g.index) {
      const idx = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
      for (let i = 0; i < count; i++) idx[i] = i;
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return g;
  }

  function addBox(bucket, x0, y0, z0, w, h, d, color, groundAO = false) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    paint(g, color, 1, groundAO, 0);
    bucket.push(ensureIndexedClean(g));
  }

  function addGeo(bucket, g, color) {
    paint(g, color, 1, false, 0);
    bucket.push(ensureIndexedClean(g));
  }

  function collide(x0, z0, w, d, h, y0 = 0) {
    colliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x0 + w, h, z0 + d)));
  }

  // What colliders sound like underfoot (see audio/surfaces.js): tags everything added since `from`.
  const FACADE_SOUND = { theaterBrick: 'brick', artDeco: 'stone', glassModern: 'glass', glassDark: 'glass' };
  function tagSurface(from, tags) {
    for (let i = from; i < colliders.length; i++) Object.assign(colliders[i], tags);
  }

  // collider from a box given like addBox (x0, y0, z0, w, h, d)
  function collideBox(x0, y0, z0, w, h, d) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x0 + w, y0 + h, z0 + d));
    colliders.push(b);
    return b;
  }

  function wallGeo(bayW, vRep, x0, y0, z0, w, h, d, color, jitter, groundAO) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const txW = Math.max(1, Math.round(w / (2 * bayW)));
    const txD = Math.max(1, Math.round(d / (2 * bayW)));
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 4; k++) {
        const idx = f * 4 + k;
        if (f === 2 || f === 3) {
          uv.setXY(idx, 0.02, 0.02);
          continue;
        }
        // Offset each elevation by whole tiles to preserve the masonry alignment.
        const u = Math.floor(x0 * 0.29 + z0 * 0.13 + f * 5) % 8;
        const v = Math.floor(z0 * 0.41 - x0 * 0.31 + f * 3) % 8;
        uv.setXY(idx, u + uv.getX(idx) * (f < 2 ? txD : txW), v + uv.getY(idx) * vRep);
      }
    }
    g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    paint(g, color, jitter, groundAO, 0);
    return ensureIndexedClean(g);
  }

  function addWall(variant, x0, y0, z0, w, floors, d, color, groundAO = false) {
    const { bayW, floorH } = V[variant];
    const h = floors * floorH;
    const jit = 0.94 + rng() * 0.12;
    if (variant === 'theaterBrick') color = new THREE.Color(color).multiply(new THREE.Color(0xc38a76));
    wallBuckets[variant].push(wallGeo(bayW, Math.round(floors) / 2, x0, y0, z0, w, h, d, color, jit, groundAO));
    return h;
  }

  const fans = [];
  function addRoof(x0, z0, w, d, y, color = 0x34363a, opts = {}) {
    const capT = 0.35;
    const over = 0.2;
    const roof = new THREE.BoxGeometry(w + 2 * over, capT, d + 2 * over);
    roof.translate(x0 + w / 2, y + capT / 2, z0 + d / 2);
    const { position, uv } = roof.attributes;
    for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / 9, position.getZ(i) / 9);
    roofs.push(ensureIndexedClean(paint(roof, color)));
    // Solid rim: the cap's overhanging lip, plus the parapet wall when there is one.
    // The building collider already covers the roof slab inside the walls.
    {
      const rt = 0.4,
        rh = capT + (opts.parapet ? 0.9 : 0);
      const ox = x0 - over,
        oz = z0 - over,
        ow = w + 2 * over,
        od = d + 2 * over;
      const first = colliders.length;
      collideBox(ox, y, oz, ow, rh, rt);
      collideBox(ox, y, oz + od - rt, ow, rh, rt);
      collideBox(ox, y, oz + rt, rt, rh, od - 2 * rt);
      collideBox(ox + ow - rt, y, oz + rt, rt, rh, od - 2 * rt);
      // The four raised strips share a continuous centre line. Flush roof caps
      // stay ordinary ground so they never steer a runner away from a jump.
      if (opts.parapet) tagSurface(first, { rim: { x0, z0, x1: x0 + w, z1: z0 + d } });
    }
    if (opts.parapet) {
      const t = 0.4,
        ph = 0.9,
        pc = opts.parapetCol ?? 0x8e8b84,
        yy = y + capT;
      addBox(trimShadowGeos, x0 - over, yy, z0 - over, w + 2 * over, ph, t, pc);
      addBox(trimShadowGeos, x0 - over, yy, z0 + d + over - t, w + 2 * over, ph, t, pc);
      addBox(trimShadowGeos, x0 - over, yy, z0 - over + t, t, ph, d + 2 * over - 2 * t, pc);
      addBox(trimShadowGeos, x0 + w + over - t, yy, z0 - over + t, t, ph, d + 2 * over - 2 * t, pc);
    }
    if (opts.bulkhead) {
      const bw = Math.min(7, w * 0.36),
        bd = Math.min(7, d * 0.36);
      const bx = x0 + (w - bw) * 0.5,
        bz = z0 + (d - bd) * 0.5;
      addBox(trimShadowGeos, bx, y + capT, bz, bw, 3.6, bd, 0x6c6e72);
      addBox(metalGeos, bx - 0.15, y + capT + 3.6, bz - 0.15, bw + 0.3, 0.25, bd + 0.3, 0x383b40);
      collideBox(bx - 0.15, y + capT, bz - 0.15, bw + 0.3, 3.85, bd + 0.3);
    }
    if (opts.waterTower) {
      const cx = x0 + w * 0.28,
        cz = z0 + d * 0.28,
        yy = y + capT;
      for (const [dx, dz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        addBox(metalGeos, cx + dx * 0.95 - 0.1, yy, cz + dz * 0.95 - 0.1, 0.2, 2.6, 0.2, 0x35312d);
      }
      addGeo(trimShadowGeos, new THREE.CylinderGeometry(1.45, 1.45, 2.9, 10).translate(cx, yy + 4.05, cz), 0x6f5136);
      addGeo(trimShadowGeos, new THREE.ConeGeometry(1.65, 1.15, 10).translate(cx, yy + 6.05, cz), 0x3b3835);
      for (const dy of [2.78, 3.65, 4.55, 5.32]) {
        addGeo(metalGeos, new THREE.CylinderGeometry(1.48, 1.48, .08, 10, 1, true).translate(cx, yy + dy, cz), 0x333641);
      }
      for (const side of [-1, 1])
        beam([cx - .95, yy, cz + side * .95], [cx + .95, yy + 2.6, cz + side * .95], .065, 0x403932);
      collideBox(cx - 1.1, yy, cz - 1.1, 2.2, 2.6, 2.2); // stilts
      collideBox(cx - 1.45, yy + 2.6, cz - 1.45, 2.9, 4.0, 2.9); // tank + cone
      tagSurface(colliders.length - 2, { surface: 'metal' });
    }
    if (opts.ac) {
      for (let i = 0; i < opts.ac; i++) {
        const ux = x0 + 2.2 + rng() * Math.max(0.5, w - 5.5);
        const uz = z0 + 2.2 + rng() * Math.max(0.5, d - 5.5);
        const base = y + capT;
        const fx = ux + 1, fz = uz + .9;
        addBox(trimShadowGeos, ux, base, uz, 2, 1.15, 1.8, 0x82878e);
        for (const side of [-1, 1]) {
          for (let j = 0; j < 6; j++)
            box(fx, base + .25 + j * .12, fz + side * .9, 1.72, .065, .05, 0x27313f);
        }
        geo(new THREE.CylinderGeometry(.73, .73, .06, 14).translate(fx, base + 1.18, fz), 0x131c28);
        geo(new THREE.TorusGeometry(.7, .035, 5, 16).rotateX(Math.PI / 2).translate(fx, base + 1.27, fz), 0x9ba5af);
        geo(new THREE.CylinderGeometry(.14, .14, .1, 8).translate(fx, base + 1.26, fz), 0x68737d);
        for (const angle of [0, Math.PI / 2])
          geo(new THREE.BoxGeometry(1.4, .025, .035).rotateY(angle).translate(fx, base + 1.30, fz), 0x58616c);
        fans.push(new THREE.Vector3(fx, base + 1.24, fz));

        collideBox(ux, y + capT, uz, 2.0, 1.32, 1.8);
        tagSurface(colliders.length - 1, { surface: 'metal' });
      }
    }
    if (opts.spire) {
      const cx = x0 + w * 0.5,
        cz = z0 + d * 0.5,
        yy = y + capT + (opts.bulkhead ? 3.85 : 0);
      addGeo(
        metalGeos,
        new THREE.CylinderGeometry(0.16, 0.45, opts.spire, 8).translate(cx, yy + opts.spire / 2, cz),
        0xb8c0c8,
      );
      // Red FAA aviation obstruction light at spire tip
      const beaconSeg = [8, 6]; // perches stand on its faces as built
      addGeo(glowGeos, new THREE.SphereGeometry(0.32, ...beaconSeg).translate(cx, yy + opts.spire + 0.2, cz), 0xff2233);
      // Tapered shaft colliders up to the beacon crown so heroes can climb, zip, and perch on the spire
      const steps = Math.max(4, Math.round(opts.spire / 2));
      const stepH = opts.spire / steps;
      const perchY = yy + opts.spire + 0.49; // the soles stand astride the crown of the beacon
      const spireInfo = { x: cx, y: perchY, z: cz, radius: 0.30, tipBox: null, orbY: yy + opts.spire + 0.2, orbR: 0.32, orbSeg: beaconSeg };
      const spireFrom = colliders.length;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const sw = Math.max(0.40, 2 * (0.45 + (0.16 - 0.45) * t));
        const sy = yy + i * stepH;
        const sh = i === steps - 1 ? perchY - sy : stepH;
        const b = collideBox(cx - sw / 2, sy, cz - sw / 2, sw, sh, sw);
        b.spire = spireInfo;
        if (i === steps - 1) {
          b.spireTip = true;
          spireInfo.tipBox = b;
        }
      }
      tagSurface(spireFrom, { surface: 'metal' });
    }
  }

  // Helper to construct a Midtown skyscraper with retail base, main shaft, optional setback, and collider
  function buildSkyscraper({
    x0,
    z0,
    w,
    d,
    floors,
    variant,
    color,
    setbackFloors = 0,
    setbackInset = 4.2,
    parapet = true,
    waterTower = false,
    spire = 0,
    kind = 'building',
  }) {
    // Ground-floor illuminated retail storefront podium (1 floor = 5.2m)
    const pH = addWall('storefront', x0, 0, z0, w, 1, d, 0xffffff, true);
    addBox(metalGeos, x0 - 0.15, pH, z0 - 0.15, w + 0.3, 0.45, d + 0.3, 0x262930);
    const y1 = pH + 0.45;
    const h1 = addWall(variant, x0, y1, z0, w, floors, d, color, false);
    const top1 = y1 + h1;
    collide(x0, z0, w, d, top1 + 0.35);
    tagSurface(colliders.length - 1, { facade: FACADE_SOUND[variant] });
    addRoof(x0, z0, w, d, top1, 0x2f3136, {
      parapet,
      bulkhead: setbackFloors === 0,
      waterTower: setbackFloors === 0 && waterTower,
      ac: setbackFloors === 0 ? 3 : 1,
      spire: setbackFloors === 0 ? spire : 0,
    });

    // Each shaft has its own, against its own wall: the setback stands well back from the front below.
    const escape = (wall, base, count, top, fromRoof) => {
      const first = colliders.length;
      const { floorH } = V[variant];
      fireEscape(kit, { x: x0 + w / 2, wall, base, floors: count, floorH, top: top + 0.35 + 0.9, roof: top + 0.35, fromRoof });
      tagSurface(first, { surface: 'metal' });
    };
    if (variant === 'theaterBrick') escape(z0 + d, y1, floors, top1, false);

    let totalTop = top1 + 0.35;
    if (setbackFloors > 0 && w - setbackInset * 2 > 10 && d - setbackInset * 2 > 10) {
      const sx = x0 + setbackInset,
        sz = z0 + setbackInset;
      const sw = w - setbackInset * 2,
        sd = d - setbackInset * 2;
      const h2 = addWall(variant, sx, top1 + 0.35, sz, sw, setbackFloors, sd, color, false);
      const top2 = top1 + 0.35 + h2;
      collide(sx, sz, sw, sd, top2 + 0.35);
      tagSurface(colliders.length - 1, { facade: FACADE_SOUND[variant] });
      addRoof(sx, sz, sw, sd, top2, 0x2f3136, {
        parapet: true,
        bulkhead: true,
        waterTower,
        ac: 2,
        spire,
      });
      if (variant === 'theaterBrick') escape(sz + sd, top1 + 0.35, setbackFloors, top2, true);
      totalTop = top2 + 0.35;
    }

    WORLD.mapFootprints.push({ x0, z0, x1: x0 + w, z1: z0 + d, h: totalTop, kind });
    return totalTop;
  }

  // Centered X/Z, bottom Y. Only structural surfaces enter the traversal grid.
  // Sub-texel fine details (< 14cm or flat trim) skip shadow casting (shadow map texel is ~19cm)
  // for a huge shadow-pass speedup with zero visible loss.
  const _gSize = new THREE.Vector3();
  const box = (x, y, z, w, h, d, color, lit = false) => {
    const bucket = lit
      ? glowGeos
      : (Math.min(w, h, d) < 0.14 || Math.max(w, h, d) < 0.7 || (h < 0.08 && y < 0.3))
        ? trimDetailGeos
        : trimShadowGeos;
    addBox(bucket, x - w / 2, y, z - d / 2, w, h, d, color);
  };
  // Millimetres above the floor, a few hundred metres off they lose to it in the depth buffer: these are drawn
  // a little nearer than they are, one layer over another.
  const inlay = (x, y, z, w, h, d, color, layer = 0) => addBox(inlayGeos[layer], x - w / 2, y, z - d / 2, w, h, d, color);
  const collider = (x, y, z, w, h, d) => collideBox(x - w / 2, y, z - d / 2, w, h, d);
  function solid(x, y, z, w, h, d, color) {
    box(x, y, z, w, h, d, color);
    collider(x, y, z, w, h, d);
  }
  const geo = (g, color, lit = false) => {
    if (lit) { addGeo(glowGeos, g, color); return; }
    g.computeBoundingBox();
    g.boundingBox.getSize(_gSize);
    const isDetail = _gSize.y < 0.12 || Math.max(_gSize.x, _gSize.y, _gSize.z) < 0.45;
    addGeo(isDetail ? trimDetailGeos : trimShadowGeos, g, color);
  };
  function beam(a, b, r, color, depth, segments = 6) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const delta = end.clone().sub(start);
    const g = depth
      ? new THREE.BoxGeometry(r * 2, delta.length(), depth)
      : new THREE.CylinderGeometry(r, r, delta.length(), segments, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, delta.normalize()));
    g.translate(...start.lerp(end, 0.5).toArray());
    const bucket = !depth && r < 0.14 ? trimDetailGeos : trimShadowGeos;
    addGeo(bucket, g, color);
  }
  const lights = lightPools(scene);
  const poles = [];
  const kit = { poles, box, inlay, collider, solid, beam, geo, pool: lights.pool };
  const signs = [];
  const signPositions = [];
  const sidewalkSlabs = [];
  const plazaSlabs = [{ x: 0, z: 0, w: 80, d: 80 }];
  collider(0, 0, 0, 80, 0.18, 80);
  const stoneFrom = colliders.length - 1;
  buildCathedral(scene, kit, mulberry32(101));
  const plaza = buildPlaza(scene, kit, rng);
  tagSurface(stoneFrom, { surface: 'stone' });

  for (const { east, south, x, z, height, facade, sign } of blocks) {
    const w = east ? 90 : 80,
      d = south ? 90 : 80;
    sidewalkSlabs.push({ x: east * 105, z: south * 105, w, d });
    collider(east * 105, 0, south * 105, w, 0.16, d);
    // Clear launch roofs. Heights come from the same plan as the LAN spawn points.
    const retail = addWall('storefront', x - 18, 0, z - 18, 36, 1, 36, 0xffffff);
    const floors = (height - retail - 0.35) / V[facade].floorH;
    addWall(facade, x - 18, retail, z - 18, 36, floors, 36, 0xffffff);
    addRoof(x - 18, z - 18, 36, 36, height - 0.35, 0x373f50);
    collider(x, 0, z, 36, height, 36);
    tagSurface(colliders.length - 1, { facade: FACADE_SOUND[facade] });
    WORLD.mapFootprints.push({ x0: x - 18, z0: z - 18, x1: x + 18, z1: z + 18, h: height, kind: 'building' });
    for (const y of [retail, height - 1]) box(x, y, z, 36.15, 0.23, 36.15, 0xff193c, true);
    if (sign) {
      const y = height * (south < 0 ? 0.8 : 0.58);
      const wallX = x - east * 18,
        wallZ = z - south * 18;
      signPositions.push(new THREE.Vector3(wallX, y, wallZ));
      signs.push(makeSign(scene, kit, sign, wallX, y, wallZ, -east, -south));
      tagSurface(colliders.length - 1, { surface: 'metal' });
    }
    if (east < 0 && south > 0) {
      for (const dz of [-10, 0, 10]) {
        solid(x - 11, height, z + dz, 5, 0.6, 7, 0xa19280);
        box(x - 11, height + 0.6, z + dz, 4.7, 0.85, 6.7, 0x2c6047);
      }
    }
    // Taller outer silhouettes and low shops frame the approaches to the square.
    const lots = (n) =>
      n
        ? [
            [81 * n, 36],
            [125 * n, 36],
          ]
        : [
            [-29, 15],
            [0, 36],
            [29, 15],
          ];
    for (const [cx, bw] of lots(east))
      for (const [cz, bd] of lots(south)) {
        if (cx === x && cz === z) continue;
        const outside = Math.max(Math.abs(cx), Math.abs(cz)) > 110;
        const brick = facade === 'theaterBrick' || (!outside && east < 0);
        const variant = brick ? 'theaterBrick' : pick(rng, ['glassModern', 'glassDark', 'artDeco']);
        const top = buildSkyscraper({
          x0: cx - bw / 2,
          z0: cz - bd / 2,
          w: bw,
          d: bd,
          floors: Math.floor(outside ? 12 + rng() * 15 : 5 + rng() * 6),
          variant,
          color: pick(rng, [0xe0d6cc, 0xcbdafa, 0xffffff]),
          setbackFloors: outside && bw > 20 && bd > 20 ? 4 : 0,
          waterTower: brick,
          spire: !brick && outside ? 12 : 0,
        });
        if (!brick) {
          for (const sx of [-1, 1])
            for (const sz of [-1, 1]) {
              box(cx + sx * bw * 0.5, 6, cz + sz * bd * 0.5, 0.16, Math.min(top - 6, 45), 0.16, 0x36618d, true);
            }
        }
      }
  }

  // One draw for all rotors. The casing and grille stay in the static batches.
  const blades = Array.from({ length: 5 }, (_, i) =>
    new THREE.BoxGeometry(.49, .025, .15).rotateX(.21).translate(.37, 0, 0).rotateY(i * Math.PI * .4));
  const rotors = new THREE.InstancedMesh(mergeGeometries(blades), new THREE.MeshLambertMaterial({ color: 0x929da8 }), fans.length);
  rotors.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 45, 0), 220);
  scene.add(rotors);
  function spinFans(t) {
    for (let i = 0; i < fans.length; i++) {
      rotors.setMatrixAt(i, _m.makeRotationY(i + t * (3 + i % 5)).setPosition(fans[i]));
    }
    rotors.instanceMatrix.needsUpdate = true;
  }
  spinFans(0);

  const shopsFrom = colliders.length;
  dressStreets(scene, kit);
  tagSurface(shopsFrom, { surface: 'metal' });
  lights.finish();
  const steam = streetVents(scene, kit, mulberry32(676));
  const asph = createAsphaltTexture();
  // Rooftop membrane and painted lane lines reuse the asphalt grain and puddles.
  const roofGrain = asph.map.clone();
  const roofWetness = asph.roughnessMap.clone();
  const roofMesh = commitBucket(
    roofs,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: roofGrain,
      color: new THREE.Color(36, 36, 36),
      bumpMap: roofGrain,
      bumpScale: 0.21,
      roughnessMap: roofWetness,
      roughness: 0.88,
      metalness: 0.08,
      envMapIntensity: 0.56,
    }),
    true,
    true,
  );
  enableReflection(roofMesh);
  const lw = land.maxX - land.minX + 160;
  const ld = land.maxZ - land.minZ + 160;
  asph.map.repeat.set(lw / 20, ld / 20);
  asph.roughnessMap.repeat.set(lw / 20, ld / 20);
  const groundMat = new THREE.MeshStandardMaterial({
    map: asph.map,
    roughnessMap: asph.roughnessMap,
    bumpMap: asph.map,
    bumpScale: 0.048,
    roughness: 0.77,
    metalness: 0.22,
    envMapIntensity: 1.05,
  });
  const ground = freezeStatic(new THREE.Mesh(new THREE.PlaneGeometry(lw, ld).rotateX(-Math.PI / 2), groundMat));
  ground.receiveShadow = true;
  const reflection = wetStreet(lw, ld, asph.roughnessMap);
  scene.add(ground, reflection);

  // Sidewalk slabs (merged into 1 draw call!)
  const swTex = createSidewalkTexture();
  const swMat = new THREE.MeshStandardMaterial({ map: swTex, roughness: 0.92, envMapIntensity: 0.35 });
  const sidewalkRepeat = 4 * 2.2; // four flags per texture axis
  const swGeos = sidewalkSlabs.map(({ x, z, w, d }) => {
    const g = new THREE.BoxGeometry(w, SLAB_H, d);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / sidewalkRepeat), uv.getY(i) * (d / sidewalkRepeat));
    g.translate(x, SLAB_H / 2, z);
    return ensureIndexedClean(g);
  });
  const swMesh = freezeStatic(new THREE.Mesh(mergeGeometries(swGeos, false), swMat));
  swMesh.receiveShadow = true;
  scene.add(swMesh);
  swGeos.forEach((g) => g.dispose());

  // Cathedral plaza (1 draw call!)
  const plazaTex = createPlazaTexture();
  const plazaMat = new THREE.MeshStandardMaterial({
    map: plazaTex,
    bumpMap: plazaTex,
    bumpScale: 0.027,
    roughness: 0.62,
    metalness: 0.08,
    envMapIntensity: 0.85,
  });
  const plGeos = plazaSlabs.map(({ x, z, w, d }) => {
    const g = new THREE.BoxGeometry(w, SLAB_H + 0.02, d);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 4), uv.getY(i) * (d / 4));
    g.translate(x, (SLAB_H + 0.02) / 2, z);
    return ensureIndexedClean(g);
  });
  const plazaMesh = freezeStatic(new THREE.Mesh(mergeGeometries(plGeos, false), plazaMat));
  plazaMesh.receiveShadow = true;
  scene.add(plazaMesh);
  plGeos.forEach((g) => g.dispose());

  // Crosswalks, stop bars, and double-yellow NYC avenue lines (merged into 1 draw call!)
  function addMarking(cx, cz, w, d, color) {
    const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    g.translate(cx, 0.022, cz);
    const { position, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / 5, position.getZ(i) / 5);
    paint(g, color);
    markingsGeos.push(ensureIndexedClean(g));
  }
  for (const c of WORLD.streets) {
    for (let i = -148; i < 150; i += 6) {
      if (Math.abs(Math.abs(i) - 50) < 15) continue;
      for (const s of [-1, 1]) {
        addMarking(c + s * 0.18, i, 0.12, 5.99, 0xffbd31);
        addMarking(i, c + s * 0.18, 5.99, 0.12, 0xffbd31);
        addMarking(c + s * 6, i, 0.13, 2, 0xeeeeee);
        addMarking(i, c + s * 6, 2, 0.13, 0xeeeeee);
      }
    }
    for (const cross of WORLD.streets)
      for (const s of [-1, 1]) {
        addMarking(c + s * 3, cross + s * 14.45, 5.8, 0.38, 0xf0f0ef);
        addMarking(cross + s * 14.45, c - s * 3, 0.38, 5.8, 0xf0f0ef);
        for (let k = -9; k <= 9; k += 1.5) {
          addMarking(c + k, cross + s * 12, 0.75, 3, 0xf0f0ef);
          addMarking(cross + s * 12, c + k, 3, 0.75, 0xf0f0ef);
        }
      }
  }

  const boxAt = (w, h, d, x, y, z, col) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    paint(g, col);
    return ensureIndexedClean(g);
  };

  // Sloped windshield and rear glass, with the cab silhouette shared across all lanes.
  const cabin = new THREE.BoxGeometry(1.71, 0.62, 2.98);
  const vertices = cabin.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    if (vertices.getY(i) > 0) {
      vertices.setX(i, vertices.getX(i) * 0.84);
      vertices.setZ(i, vertices.getZ(i) * 0.61 - 0.11);
    }
  }
  cabin.computeVertexNormals();
  const body = [
    boxAt(1.85, 0.52, 4.4, 0, 0.57, 0, 0xffffff),

    boxAt(1.5, 0.085, 1.93, 0, 1.46, -0.25, 0xffffff),
    boxAt(1.86, 0.14, 4.44, 0, 0.34, 0, 0x242b35),
    boxAt(1, 0.24, 0.05, 0, 0.58, 2.21, 0x0f141a),
  ];
  const trim = [ensureIndexedClean(paint(cabin.translate(0, 1.14, -0.14), 0x243143))];
  const lamps = [], brakes = [];
  for (const s of [-1, 1]) {
    trim.push(boxAt(0.115, 0.58, 0.13, s * 0.785, 1.11, -0.26, 0x171e28));
    body.push(boxAt(0.22, 0.12, 0.27, s * 0.93, 1, 0.87, 0xffffff));
    for (const z of [-1.36, 1.36]) {
      for (const [r, d, segs, col] of [
        [0.345, 0.24, 10, 0x141519],
        [0.176, 0.26, 8, 0xafbbc3],
      ]) {
        const wheel = new THREE.CylinderGeometry(r, r, d, segs).rotateZ(Math.PI / 2).translate(s * 0.865, 0.345, z);
        trim.push(ensureIndexedClean(paint(wheel, col)));
      }
    }
    trim.push(boxAt(0.04, 0.39, 0.025, s * 0.93, 0.56, -0.25, 0x1a1c20));
    for (const z of [-0.92, 0.03]) trim.push(boxAt(0.04, 0.05, 0.21, s * 0.94, 0.72, z, 0x989ba0));
    lamps.push(boxAt(0.36, 0.15, 0.06, s * 0.69, 0.67, 2.22, 0xffefc8));
    brakes.push(boxAt(0.43, 0.18, 0.06, s * 0.65, 0.67, -2.22, 0xff1024));
  }
  const carGeo = mergeGeometries(body);
  const carMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.25,
    metalness: 0.35,
    envMapIntensity: 1.35,
  });

  // High ratio of iconic NYC Yellow Cabs mixed with Manhattan black cars & white delivery SUVs
  const CAB_PALETTE = [0xf7b801, 0xf7b801, 0xf7b801, 0xf2ad00, 0xf7b801, 0x181b20, 0x20252d, 0xdedfe3, 0x26384d];
  const trafficCars = [];
  const lane = (options) => laneCars(trafficCars, rng, { ...options, count: 14 + Math.floor(rng() * 8) });
  for (const street of WORLD.streets)
    for (const dir of [-1, 1]) {
      lane({ axis: 'z', street, side: -dir * 3, minC: -200, maxC: 200, dir });
      lane({ axis: 'x', street, side: dir * 3, minC: -175, maxC: 225, dir });
      // Nudge the parked cars apart, away from the steam vents at x -16 and 28.
      for (const spot of [-121, -86, -20.5, 19.5, 80, 111]) {
        const x = spot + (rng() - 0.5) * 3;
        const z = street + dir * (8 + rng() * 0.2);
        trafficCars.push({ axis: 'x', fixed: z, coord: x, dir, moving: false });
        collider(x, 0, z, 4.4, 1.52, 1.85).parked = true;
        tagSurface(colliders.length - 1, { surface: 'metal' });
      }
    }
  settle(trafficCars);
  for (const car of trafficCars) {
    car.color = pick(rng, CAB_PALETTE);
    car.isTaxi = car.moving && (car.color === 0xf7b801 || car.color === 0xf2ad00);
    // About a third of the private cars are taller SUVs on the same body. Parked cars match their colliders.
    const suv = car.moving && !car.isTaxi && rng() < 0.35;
    const size = car.moving ? 0.97 + rng() * 0.05 : 1;
    car.size = suv ? [1.04, 1.18, 1.06] : [size, size, size];
  }
  const carMesh = new THREE.InstancedMesh(carGeo, carMat, trafficCars.length);
  carMesh.castShadow = false;
  carMesh.receiveShadow = true;
  carMesh.frustumCulled = false;
  trafficCars.forEach((car, i) => {
    carMesh.setColorAt(i, _col.set(car.color));
  });
  const carTrim = new THREE.InstancedMesh(mergeGeometries(trim), carMat, trafficCars.length);
  carTrim.frustumCulled = false;
  carTrim.instanceMatrix = carMesh.instanceMatrix;
  const carLights = new THREE.InstancedMesh(
    mergeGeometries(lamps),
    new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.7, 2.5, 2.4) }),
    trafficCars.length,
  );
  trafficCars.forEach((c, i) => carLights.setColorAt(i, _col.setScalar(c.moving ? 1 : 0.055)));
  const brakeLights = new THREE.InstancedMesh(
    mergeGeometries(brakes), new THREE.MeshBasicMaterial({ vertexColors: true }), trafficCars.length,
  );
  brakeLights.setColorAt(0, _col.setScalar(1));
  brakeLights.instanceColor.setUsage(THREE.DynamicDrawUsage);
  brakeLights.instanceMatrix = carMesh.instanceMatrix;
  brakeLights.frustumCulled = false;
  scene.add(brakeLights);
  const taxiSigns = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.66, 0.25, 0.28).translate(0, 1.62, -0.18),
    new THREE.MeshBasicMaterial({ color: 0xffc15f }),
    trafficCars.length,
  );
  carLights.frustumCulled = taxiSigns.frustumCulled = false;
  carLights.instanceMatrix = carMesh.instanceMatrix;
  enableReflection(carMesh);
  enableReflection(carLights);
  enableReflection(brakeLights);
  enableReflection(taxiSigns);
  scene.add(carMesh, carTrim, carLights, taxiSigns, vehicleSpill(trafficCars, carMesh.instanceMatrix, brakeLights.instanceColor));

  const _qPosZ = new THREE.Quaternion().setFromAxisAngle(_up, 0);
  const _qNegZ = new THREE.Quaternion().setFromAxisAngle(_up, Math.PI);
  const _qPosX = new THREE.Quaternion().setFromAxisAngle(_up, Math.PI / 2);
  const _qNegX = new THREE.Quaternion().setFromAxisAngle(_up, -Math.PI / 2);
  let trafficInited = false;
  const _heroes = [];
  let time = 0;
  function updateTraffic(dt, tier = 0, heroes = null) {
    if (dt > 0) drive(trafficCars, dt, time, heroes);
    let taxiCount = 0;
    for (let i = 0; i < trafficCars.length; i++) {
      const c = trafficCars[i];
      if (!c.moving && trafficInited) continue;
      if (c.moving) {
        c.hidden = tier >= 2 && i % (tier === 3 ? 4 : 2) !== 0;
      }
      if (c.axis === 'z') {
        _p.set(c.fixed + laneDrift(c), 0.02, c.coord);
        _q.copy(c.dir > 0 ? _qPosZ : _qNegZ);
      } else {
        _p.set(c.coord, 0.02, c.moving ? c.fixed + laneDrift(c) : c.fixed);
        _q.copy(c.dir > 0 ? _qPosX : _qNegX);
      }
      if (c.moving) {
        // Keep moving vehicle bounds out of the static web / wall grid.
        const roof = c.roof ??= Object.assign(new THREE.Box3(), { vehicle: c, surface: 'metal' });
        const alongX = c.axis === 'x';
        const w = alongX ? 2.22 * c.size[2] : 0.94 * c.size[0];
        const d = alongX ? 0.94 * c.size[0] : 2.22 * c.size[2];
        const y = _p.y + 1.50 * c.size[1];
        c.dx = _p.x - (c.x ?? _p.x);
        c.dz = _p.z - (c.z ?? _p.z);
        c.x = _p.x;
        c.z = _p.z;
        roof.min.set(c.x - w, 0, c.z - d);
        roof.max.set(c.x + w, y, c.z + d);
      }
      if (c.hidden) _s.setScalar(0);
      else _s.fromArray(c.size);
      _m.compose(_p, _q, _s);
      carMesh.setMatrixAt(i, _m);
      if (c.flash > 0) { // two quick flicks of the high beams
        c.flash = Math.max(0, c.flash - dt);
        carLights.setColorAt(i, _col.setScalar(c.flash > 0 && c.flash % 0.24 > 0.1 ? 3.2 : 1));
        carLights.instanceColor.needsUpdate = true;
      }
      brakeLights.setColorAt(i, _col.setScalar(c.braking ? 5 : c.moving ? 0.95 : 0.08));
      if (c.isTaxi && !c.hidden) taxiSigns.setMatrixAt(taxiCount++, _m);
    }
    trafficInited = true;
    brakeLights.instanceColor.needsUpdate = true;
    taxiSigns.count = taxiCount;
    taxiSigns.instanceMatrix.needsUpdate = carMesh.instanceMatrix.needsUpdate = true;
  }
  updateTraffic(0);

  function commitBucket(geos, mat, castShadow, receiveShadow) {
    if (!geos.length) return null;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    const mesh = freezeStatic(new THREE.Mesh(merged, mat));
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    scene.add(mesh);
    return mesh;
  }

  for (const k of Object.keys(wallBuckets)) {
    enableReflection(commitBucket(wallBuckets[k], mats[k], true, true));
  }
  commitBucket(trimShadowGeos, trimMat, true, true);
  commitBucket(trimDetailGeos, trimMat, false, true);
  inlayGeos.forEach((geos, layer) => {
    const mat = trimMat.clone();
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = mat.polygonOffsetUnits = -2 * (layer + 1);
    commitBucket(geos, mat, false, true);
  });
  commitBucket(metalGeos, metalMat, false, true);
  enableReflection(commitBucket(glowGeos, glowMat, false, false));

  const markingsMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    bumpMap: roofGrain,
    bumpScale: 0.025,
    roughnessMap: roofWetness,
    roughness: 0.83,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  commitBucket(markingsGeos, markingsMat, false, true);

  return {
    colliders,
    trafficCars,
    poles,
    signPositions,
    /** Something worth stopping for: pedestrians within `radius` metres look up at the hero. */
    startle: (pos, radius) => plaza.startle(pos, radius),
    /** `others`: feet positions of the other heroes in the room, so drivers stop for them too. */
    update(dt, player, tier = 0, others = []) {
      time += dt;
      roomTime.value = time;
      roomMotion.value = tier < 2 ? 1 : 0;
      steam(time, tier, player);
      if (tier < 2 && player.object.position.y > 10) spinFans(time);
      reflection.visible = tier === 0;
      reflection.material.uniforms.rainTime.value = time;
      _heroes.length = 0;
      _heroes.push(player.object.position, ...others);
      updateTraffic(dt, tier, _heroes);
      for (const sign of signs) sign.update(time);
      plaza.update(time, player, tier);
    },
  };
}
