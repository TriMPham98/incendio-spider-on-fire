import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD } from './config.js';
import {
  createFacadeTextures,
  createTickerTexture,
  createAsphaltTexture,
  createSidewalkTexture,
  createPlazaTexture,
} from './city/textures.js';
import { createBillboardAtlas, createBillboardMaterial } from './city/billboards.js';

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
  const envMats = [];
  const mats = {};
  for (const k of Object.keys(V)) {
    const t = V[k];
    mats[k] = new THREE.MeshStandardMaterial({
      map: t.map,
      normalMap: t.normalMap,
      roughnessMap: t.roughnessMap,
      emissiveMap: t.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: t.emissiveBoost ?? 1.0,
      vertexColors: true,
      roughness: 1,
      metalness: t.glass ? 0.16 : 0.04,
      envMapIntensity: t.glass ? 1.55 : 0.4,
    });
    envMats.push(mats[k]);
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
  const tktsRedMat = new THREE.MeshStandardMaterial({
    color: 0xe61c34,
    emissive: 0xff1936,
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0.08,
    envMapIntensity: 1.2,
  });
  envMats.push(trimMat, metalMat, tktsRedMat);

  // Shared Times Square LED billboard atlas (1 draw call for all billboards; ads rotate in-shader)
  const atlas = createBillboardAtlas();
  const billboards = createBillboardMaterial(atlas);
  const billboardMat = billboards.material;

  // Animated scrolling LED news zipper / ticker (1 draw call!)
  const tickerTex = createTickerTexture();
  const tickerMat = new THREE.MeshBasicMaterial({
    map: tickerTex,
    toneMapped: false,
  });
  tickerMat.color.setScalar(1.5); // HDR-bright LEDs so the zipper blooms at night

  // ---------- global merged geometry buckets (ultra-low draw calls!) ----------
  const wallBuckets = {};
  for (const k of Object.keys(V)) wallBuckets[k] = [];
  const trimGeos = [];
  const metalGeos = [];
  const glowGeos = [];
  const tktsGeos = [];
  const billboardGeos = [];
  const tickerGeos = [];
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

  function toNonIndexedClean(g) {
    const out = g.index ? g.toNonIndexed() : g;
    if (!out.attributes.uv) {
      out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    }
    return out;
  }

  function addBox(bucket, x0, y0, z0, w, h, d, color, groundAO = false) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    paint(g, color, 1, groundAO, 0);
    bucket.push(toNonIndexedClean(g));
  }

  function addGeo(bucket, g, color) {
    paint(g, color, 1, false, 0);
    bucket.push(toNonIndexedClean(g));
  }

  function collide(x0, z0, w, d, h, y0 = 0) {
    colliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x0 + w, h, z0 + d)));
  }

  // collider from a box given like addBox (x0, y0, z0, w, h, d)
  function collideBox(x0, y0, z0, w, h, d) {
    colliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x0 + w, y0 + h, z0 + d)));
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
        uv.setXY(idx, uv.getX(idx) * (f < 2 ? txD : txW), uv.getY(idx) * vRep);
      }
    }
    g.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    paint(g, color, jitter, groundAO, 0);
    return toNonIndexedClean(g);
  }

  function addWall(variant, x0, y0, z0, w, floors, d, color, groundAO = false) {
    const { bayW, floorH } = V[variant];
    const h = floors * floorH;
    const jit = 0.94 + rng() * 0.12;
    wallBuckets[variant].push(wallGeo(bayW, floors / 2, x0, y0, z0, w, h, d, color, jit, groundAO));
    return h;
  }

  // Add a glowing LED billboard panel on an outward wall face (+Z, -Z, +X, -X)
  let nextAd = 0;
  function addBillboard(cx, cy, cz, w, h, face, adIdx = -1) {
    const idx = adIdx >= 0 ? adIdx % atlas.pageTiles : (nextAd++ % atlas.pageTiles);
    const col = idx % atlas.cols;
    const row = Math.floor(idx / atlas.cols);
    const u0 = (col + 0.015) / atlas.cols;
    const u1 = (col + 0.985) / atlas.cols;
    // Canvas row 0 is top -> flip V for Three.js PlaneGeometry
    const v1 = 1 - (row + 0.015) / atlas.rows;
    const v0 = 1 - (row + 0.985) / atlas.rows;

    const plane = new THREE.PlaneGeometry(w, h);
    const uv = plane.attributes.uv;
    uv.setXY(0, u0, v1);
    uv.setXY(1, u1, v1);
    uv.setXY(2, u0, v0);
    uv.setXY(3, u1, v0);

    // Backing bezel frame
    const bezelT = 0.45;
    let bx = cx, bz = cz, bw = w + 0.7, bd = bezelT;
    if (face === '+Z') {
      plane.translate(cx, cy, cz + bezelT + 0.06);
      bz = cz + bezelT * 0.5;
    } else if (face === '-Z') {
      plane.rotateY(Math.PI);
      plane.translate(cx, cy, cz - bezelT - 0.06);
      bz = cz - bezelT * 0.5;
    } else if (face === '+X') {
      plane.rotateY(Math.PI / 2);
      plane.translate(cx + bezelT + 0.06, cy, cz);
      bx = cx + bezelT * 0.5;
      bw = bezelT;
      bd = w + 0.7;
    } else if (face === '-X') {
      plane.rotateY(-Math.PI / 2);
      plane.translate(cx - bezelT - 0.06, cy, cz);
      bx = cx - bezelT * 0.5;
      bw = bezelT;
      bd = w + 0.7;
    }
    billboardGeos.push(toNonIndexedClean(plane));
    addBox(metalGeos, bx - bw / 2, cy - (h + 0.7) / 2, bz - bd / 2, bw, h + 0.7, bd, 0x16191f);
    // solid from the wall out past the glowing screen, so the hero climbs over it, not through it
    const reach = bezelT + 0.1;
    let cx0 = bx - bw / 2, cz0 = bz - bd / 2, cw = bw, cd = bd;
    if (face === '+Z') { cz0 = cz; cd = reach; }
    else if (face === '-Z') { cz0 = cz - reach; cd = reach; }
    else if (face === '+X') { cx0 = cx; cw = reach; }
    else if (face === '-X') { cx0 = cx - reach; cw = reach; }
    collideBox(cx0, cy - (h + 0.7) / 2, cz0, cw, h + 0.7, cd);
  }

  // Add a curved cylindrical Nasdaq-style LED screen!
  function addCurvedBillboard(cx, cy, cz, radius, h, thetaStart, thetaLength, adIdx) {
    const col = adIdx % atlas.cols;
    const row = Math.floor(adIdx / atlas.cols);
    const u0 = (col + 0.02) / atlas.cols;
    const u1 = (col + 0.98) / atlas.cols;
    const v1 = 1 - (row + 0.02) / atlas.rows;
    const v0 = 1 - (row + 0.98) / atlas.rows;

    const cyl = new THREE.CylinderGeometry(radius, radius, h, 20, 1, true, thetaStart, thetaLength);
    const uv = cyl.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    }
    cyl.translate(cx, cy, cz);
    billboardGeos.push(toNonIndexedClean(cyl));
  }

  // Add a horizontal scrolling news ticker band wrapping a box perimeter
  function addTickerBand(x0, y0, z0, w, h, d, faces = ['+Z', '-Z', '+X', '-X']) {
    const off = 0.25;
    const mk = (len, ry, tx, tz) => {
      const p = new THREE.PlaneGeometry(len, h);
      const uv = p.attributes.uv;
      const rep = len / tickerTex.userData.repeatMeters;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep);
      if (ry) p.rotateY(ry);
      p.translate(tx, y0 + h / 2, tz);
      tickerGeos.push(toNonIndexedClean(p));
    };
    if (faces.includes('+Z')) mk(w + off * 2, 0, x0 + w / 2, z0 + d + off);
    if (faces.includes('-Z')) mk(w + off * 2, Math.PI, x0 + w / 2, z0 - off);
    if (faces.includes('+X')) mk(d + off * 2, Math.PI / 2, x0 + w + off, z0 + d / 2);
    if (faces.includes('-X')) mk(d + off * 2, -Math.PI / 2, x0 - off, z0 + d / 2);
  }

  // Broadway theater illuminated marquee canopy projecting over the sidewalk
  function addMarquee(cx, zEdge, w, face, accentHex) {
    const depth = 3.2;
    const y = 4.6;
    const h = 1.65;
    if (face === '+X' || face === '-X') {
      const dir = face === '+X' ? 1 : -1;
      const x0 = dir > 0 ? cx : cx - depth;
      addBox(metalGeos, x0, y, zEdge - w / 2, depth, h, w, 0x1a1c22);
      collideBox(x0 - (dir < 0 ? 0.1 : 0), y - 0.06, zEdge - w / 2, depth + 0.1, h, w);
      // Glowing underside ceiling + front illuminated sign strip
      addBox(glowGeos, x0 + 0.15, y - 0.06, zEdge - w / 2 + 0.2, depth - 0.3, 0.08, w - 0.4, 0xfff0cc);
      const fx = dir > 0 ? cx + depth + 0.02 : cx - depth - 0.08;
      addBox(glowGeos, fx, y + 0.2, zEdge - w / 2 + 0.3, 0.06, h - 0.4, w - 0.6, accentHex);
    } else {
      const dir = face === '+Z' ? 1 : -1;
      const z0 = dir > 0 ? zEdge : zEdge - depth;
      addBox(metalGeos, cx - w / 2, y, z0, w, h, depth, 0x1a1c22);
      collideBox(cx - w / 2, y - 0.06, z0 - (dir < 0 ? 0.1 : 0), w, h, depth + 0.1);
      addBox(glowGeos, cx - w / 2 + 0.2, y - 0.06, z0 + 0.15, w - 0.4, 0.08, depth - 0.3, 0xfff0cc);
      const fz = dir > 0 ? zEdge + depth + 0.02 : zEdge - depth - 0.08;
      addBox(glowGeos, cx - w / 2 + 0.3, y + 0.2, fz, w - 0.6, h - 0.4, 0.06, accentHex);
    }
  }

  // Rooftop architectural realism details
  function addRoof(x0, z0, w, d, y, color = 0x34363a, opts = {}) {
    const capT = 0.35;
    const over = 0.2;
    addBox(trimGeos, x0 - over, y, z0 - over, w + 2 * over, capT, d + 2 * over, color);
    // Solid rim: the cap's overhanging lip, plus the parapet wall when there is one.
    // The building collider already covers the roof slab inside the walls.
    {
      const rt = 0.4, rh = capT + (opts.parapet ? 0.9 : 0);
      const ox = x0 - over, oz = z0 - over, ow = w + 2 * over, od = d + 2 * over;
      collideBox(ox, y, oz, ow, rh, rt);
      collideBox(ox, y, oz + od - rt, ow, rh, rt);
      collideBox(ox, y, oz + rt, rt, rh, od - 2 * rt);
      collideBox(ox + ow - rt, y, oz + rt, rt, rh, od - 2 * rt);
    }
    if (opts.parapet) {
      const t = 0.4, ph = 0.9, pc = opts.parapetCol ?? 0x8e8b84, yy = y + capT;
      addBox(trimGeos, x0 - over, yy, z0 - over, w + 2 * over, ph, t, pc);
      addBox(trimGeos, x0 - over, yy, z0 + d + over - t, w + 2 * over, ph, t, pc);
      addBox(trimGeos, x0 - over, yy, z0 - over + t, t, ph, d + 2 * over - 2 * t, pc);
      addBox(trimGeos, x0 + w + over - t, yy, z0 - over + t, t, ph, d + 2 * over - 2 * t, pc);
    }
    if (opts.bulkhead) {
      const bw = Math.min(7, w * 0.36), bd = Math.min(7, d * 0.36);
      const bx = x0 + (w - bw) * 0.5, bz = z0 + (d - bd) * 0.5;
      addBox(trimGeos, bx, y + capT, bz, bw, 3.6, bd, 0x6c6e72);
      addBox(metalGeos, bx - 0.15, y + capT + 3.6, bz - 0.15, bw + 0.3, 0.25, bd + 0.3, 0x383b40);
      collideBox(bx - 0.15, y + capT, bz - 0.15, bw + 0.3, 3.85, bd + 0.3);
    }
    if (opts.waterTower) {
      const cx = x0 + w * 0.28, cz = z0 + d * 0.28, yy = y + capT;
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        addBox(metalGeos, cx + dx * 0.95 - 0.1, yy, cz + dz * 0.95 - 0.1, 0.2, 2.6, 0.2, 0x35312d);
      }
      addGeo(trimGeos, new THREE.CylinderGeometry(1.45, 1.45, 2.9, 10).translate(cx, yy + 4.05, cz), 0x6f5136);
      addGeo(trimGeos, new THREE.ConeGeometry(1.65, 1.15, 10).translate(cx, yy + 6.05, cz), 0x3b3835);
      collideBox(cx - 1.1, yy, cz - 1.1, 2.2, 2.6, 2.2); // stilts
      collideBox(cx - 1.45, yy + 2.6, cz - 1.45, 2.9, 4.0, 2.9); // tank + cone
    }
    if (opts.ac) {
      for (let i = 0; i < opts.ac; i++) {
        const ux = x0 + 2.2 + rng() * Math.max(0.5, w - 5.5);
        const uz = z0 + 2.2 + rng() * Math.max(0.5, d - 5.5);
        addBox(metalGeos, ux, y + capT, uz, 2.0, 1.2, 1.8, 0x82878e);
        addBox(metalGeos, ux + 0.2, y + capT + 1.2, uz + 0.2, 1.6, 0.12, 1.4, 0x454950);
        collideBox(ux, y + capT, uz, 2.0, 1.32, 1.8);
      }
    }
    if (opts.spire) {
      const cx = x0 + w * 0.5, cz = z0 + d * 0.5, yy = y + capT + (opts.bulkhead ? 3.85 : 0);
      addGeo(metalGeos, new THREE.CylinderGeometry(0.16, 0.45, opts.spire, 8).translate(cx, yy + opts.spire / 2, cz), 0xb8c0c8);
      // Red FAA aviation obstruction light at spire tip
      addGeo(glowGeos, new THREE.SphereGeometry(0.32, 8, 6).translate(cx, yy + opts.spire + 0.2, cz), 0xff2233);
    }
  }

  // Helper to construct a Midtown skyscraper with retail base, main shaft, optional setback, and collider
  function buildSkyscraper({
    x0, z0, w, d, floors, variant, color,
    setbackFloors = 0, setbackInset = 4.2,
    parapet = true, waterTower = false, spire = 0,
    kind = 'building',
  }) {
    // Ground-floor illuminated retail storefront podium (1 floor = 5.2m)
    const pH = addWall('storefront', x0, 0, z0, w, 1, d, 0xffffff, true);
    addBox(metalGeos, x0 - 0.15, pH, z0 - 0.15, w + 0.3, 0.45, d + 0.3, 0x262930);
    const y1 = pH + 0.45;
    const h1 = addWall(variant, x0, y1, z0, w, floors, d, color, false);
    const top1 = y1 + h1;
    collide(x0, z0, w, d, top1 + 0.35);
    addRoof(x0, z0, w, d, top1, 0x2f3136, {
      parapet,
      bulkhead: setbackFloors === 0,
      waterTower: setbackFloors === 0 && waterTower,
      ac: setbackFloors === 0 ? 3 : 1,
      spire: setbackFloors === 0 ? spire : 0,
    });

    let totalTop = top1 + 0.35;
    if (setbackFloors > 0 && w - setbackInset * 2 > 10 && d - setbackInset * 2 > 10) {
      const sx = x0 + setbackInset, sz = z0 + setbackInset;
      const sw = w - setbackInset * 2, sd = d - setbackInset * 2;
      const h2 = addWall(variant, sx, top1 + 0.35, sz, sw, setbackFloors, sd, color, false);
      const top2 = top1 + 0.35 + h2;
      collide(sx, sz, sw, sd, top2 + 0.35);
      addRoof(sx, sz, sw, sd, top2, 0x2f3136, {
        parapet: true,
        bulkhead: true,
        waterTower,
        ac: 2,
        spire,
      });
      totalTop = top2 + 0.35;
    }

    WORLD.mapFootprints.push({ x0, z0, x1: x0 + w, z1: z0 + d, h: totalTop, kind });
    return totalTop;
  }

  // =========================================================================
  // 1. ICONIC LANDMARK #1: ONE TIMES SQUARE (North center, straight ahead at spawn!)
  // =========================================================================
  let nyeBall = null;
  {
    const ox = -11, oz = -80, ow = 22, od = 30;
    // Retail base + news ticker zipper
    const baseH = addWall('storefront', ox, 0, oz, ow, 1, od, 0xffffff, true);
    addBox(metalGeos, ox - 0.3, baseH, oz - 0.3, ow + 0.6, 0.5, od + 0.6, 0x1b1e24);
    addTickerBand(ox, baseH + 0.7, oz, ow, 1.85, od);
    // Main slender shaft (tapered look via 3 tiers)
    const y1 = baseH + 0.5;
    const h1 = addWall('glassDark', ox, y1, oz, ow, 13, od, 0x5c6675);
    const t1 = y1 + h1;
    collide(ox, oz, ow, od, t1 + 0.35);
    addRoof(ox, oz, ow, od, t1, 0x282b32, { parapet: true });

    const h2 = addWall('glassDark', ox + 2.2, t1 + 0.35, oz + 3, ow - 4.4, 5, od - 6, 0x6b7788);
    const t2 = t1 + 0.35 + h2;
    collide(ox + 2.2, oz + 3, ow - 4.4, od - 6, t2 + 0.35);
    addRoof(ox + 2.2, oz + 3, ow - 4.4, od - 6, t2, 0x282b32, { parapet: true });

    // Crown structure + glowing "2026" beacon box + Ball Drop mast
    addBox(metalGeos, ox + 4.5, t2 + 0.35, oz + 7, ow - 9, 5.5, od - 14, 0x262a33);
    collideBox(ox + 4.5, t2 + 0.35, oz + 7, ow - 9, 5.5, od - 14);
    addBox(glowGeos, ox + 5.2, t2 + 1.5, oz + od - 6.9, ow - 10.4, 3.2, 0.25, 0xffe49c);
    const mastBase = t2 + 5.85;
    addGeo(metalGeos, new THREE.CylinderGeometry(0.28, 0.55, 16, 10).translate(0, mastBase + 8, oz + od * 0.5), 0xd2dae2);
    // Glowing NYE Crystal Ball (animated pulse in update)
    nyeBall = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.15, 2),
      new THREE.MeshBasicMaterial({ color: 0xfff4d6, wireframe: false, toneMapped: false }),
    );
    nyeBall.position.set(0, mastBase + 13.5, oz + od * 0.5);
    scene.add(nyeBall);

    // Iconic stacked vertical Times Square mega-billboards facing +Z (straight toward spawn!)
    const fz = oz + od;
    addBillboard(0, 14.5, fz, 20.6, 10.5, '+Z', 7);   // Times Square clock/weather <-> breaking news
    addBillboard(0, 26.8, fz, 20.6, 11.2, '+Z', 0);   // INCENDIO musical <-> streaming premiere
    addBillboard(0, 39.8, fz, 20.6, 11.5, '+Z', 2);   // Cresta cola <-> IGNITE energy
    addBillboard(0, 52.8, fz, 20.0, 11.0, '+Z', 15);  // NYE 2027 countdown <-> weather
    addBillboard(0, 66.5, fz - 3, 16.2, 12.0, '+Z', 10); // PULSE world tour <-> IRONCLAD movie
    // Side wrap billboards on One Times Square
    addBillboard(ox, 28, oz + od * 0.5, 22, 16, '-X', 1);
    addBillboard(ox + ow, 28, oz + od * 0.5, 22, 16, '+X', 6);
    addBillboard(ox, 47, oz + od * 0.5, 20, 15, '-X', 14);
    addBillboard(ox + ow, 47, oz + od * 0.5, 20, 15, '+X', 9);

    WORLD.mapFootprints.push({ x0: ox, z0: oz, x1: ox + ow, z1: oz + od, h: t2, kind: 'landmark' });
  }

  // =========================================================================
  // 2. ICONIC LANDMARK #2: DUFFY SQUARE & TKTS RED GLASS STEPS (South center)
  // =========================================================================
  {
    const tx = -11, tz = 48, tw = 22, steps = 16;
    const stepD = 1.25, stepH = 0.42;
    const totalD = steps * stepD;
    const topH = steps * stepH;

    // Stepped walkable glowing ruby-red staircase rising from z = 48 toward z = 68
    for (let i = 0; i < steps; i++) {
      const sy = SLAB_H + (i + 1) * stepH;
      const sz = tz + i * stepD;
      addBox(tktsGeos, tx + 0.6, SLAB_H + i * stepH, sz, tw - 1.2, stepH, totalD - i * stepD, 0xff2238);
      collide(tx, sz, tw, stepD, sy, 0);
    }
    // Top viewing platform behind the red steps (z = 68..75)
    addBox(tktsGeos, tx + 0.6, topH - 0.35 + SLAB_H, tz + totalD, tw - 1.2, 0.5, 6.5, 0xff2238);
    collide(tx, tz + totalD, tw, 6.5, topH + SLAB_H + 0.15, 0);
    // Glass ticketing booth underneath rear of stairs
    addBox(metalGeos, tx + 1.4, SLAB_H, tz + totalD - 2, tw - 2.8, topH - 0.35, 7.6, 0x1a1d24);
    addBox(glowGeos, tx + 2.4, SLAB_H + 0.8, tz + totalD + 5.6, tw - 4.8, 2.8, 0.2, 0xfff0d4);
    // Side dark steel handrails framing the red steps
    addBox(metalGeos, tx, SLAB_H, tz, 0.6, topH + 1.0, totalD + 6.5, 0x1d2026);
    addBox(metalGeos, tx + tw - 0.6, SLAB_H, tz, 0.6, topH + 1.0, totalD + 6.5, 0x1d2026);
    // Iconic glowing TKTS billboard sign behind the booth
    addBillboard(0, topH + 5.0, tz + totalD + 6.5, 16, 6.8, '-Z', 12);

    WORLD.mapFootprints.push({ x0: tx, z0: tz, x1: tx + tw, z1: tz + totalD + 6.5, h: topH, kind: 'tkts' });
  }

  // Father Duffy bronze monument pedestal in the central pedestrian plaza
  {
    addBox(trimGeos, -2.2, SLAB_H, -16.2, 4.4, 0.6, 4.4, 0x6f6c68);
    addBox(trimGeos, -1.4, SLAB_H + 0.6, -15.4, 2.8, 2.6, 2.8, 0x5c5a57);
    addGeo(metalGeos, new THREE.CylinderGeometry(0.45, 0.55, 2.4, 8).translate(0, SLAB_H + 4.4, -14), 0x3b4a42);
    addBox(metalGeos, -0.18, SLAB_H + 3.2, -14.8, 0.36, 4.2, 0.25, 0x3b4a42);
    addBox(metalGeos, -1.1, SLAB_H + 6.0, -14.8, 2.2, 0.32, 0.25, 0x3b4a42);
    collide(-2.2, -16.2, 4.4, 4.4, SLAB_H + 3.2);
  }

  // =========================================================================
  // 3. SIX SURROUNDING MIDTOWN SKYSCRAPER BLOCKS (Framing the Times Square Canyon)
  // =========================================================================
  const GLASS_COL = [0x8ea9c4, 0x7693b0, 0x99aec2, 0x6a8299];
  const DARK_COL = [0x6e7c8c, 0x5d6a78, 0x808b96];
  const DECO_COL = [0xd6cbb8, 0xc9beaa, 0xe0d6c4];
  const BRICK_COL = [0xa85b46, 0x944d3b, 0x8c5642];

  const blocks = [
    // --- WEST SIDE OF TIMES SQUARE (faces +X onto the Bowtie!) ---
    // West-North Block (x: -90..-28, z: -110..-46)
    { x0: -90, z0: -110, x1: -28, z1: -46, side: 'W', row: 0 },
    // West-Mid Block (x: -90..-28, z: -28..28) -> Features Iconic Curved Nasdaq LED Tower!
    { x0: -90, z0: -28, x1: -28, z1: 28, side: 'W', row: 1 },
    // West-South Block (x: -90..-28, z: 46..110) -> Broadway Theaters overlooking TKTS
    { x0: -90, z0: 46, x1: -28, z1: 110, side: 'W', row: 2 },
    // --- EAST SIDE OF TIMES SQUARE (faces -X onto the Bowtie!) ---
    // East-North Block (x: 28..90, z: -110..-46)
    { x0: 28, z0: -110, x1: 90, z1: -46, side: 'E', row: 0 },
    // East-Mid Block (x: 28..90, z: -28..28) -> Flagship Media Tower + Stacked Jumbotrons
    { x0: 28, z0: -28, x1: 90, z1: 28, side: 'E', row: 1 },
    // East-South Block (x: 28..90, z: 46..110)
    { x0: 28, z0: 46, x1: 90, z1: 110, side: 'E', row: 2 },
  ];

  // Sidewalk slab specs for each perimeter block + plaza islands
  const sidewalkSlabs = [];
  const plazaSlabs = [
    // Center pedestrian bowtie island (spawn sits here!)
    { x: 0, z: 0, w: 22, d: 52 },
    // North landmark island under One Times Square
    { x: 0, z: -65, w: 26, d: 38 },
    // South Duffy Square / TKTS island
    { x: 0, z: 62, w: 26, d: 34 },
  ];
  for (const ps of plazaSlabs) {
    collide(ps.x - ps.w / 2, ps.z - ps.d / 2, ps.w, ps.d, SLAB_H);
  }

  for (const blk of blocks) {
    const bw = blk.x1 - blk.x0;
    const bd = blk.z1 - blk.z0;
    sidewalkSlabs.push({ x: (blk.x0 + blk.x1) / 2, z: (blk.z0 + blk.z1) / 2, w: bw, d: bd });
    collide(blk.x0, blk.z0, bw, bd, SLAB_H);

    // Inset 3m for generous Times Square sidewalks on all 4 sides
    const ix = blk.x0 + 3, iz = blk.z0 + 3, iw = bw - 6, id = bd - 6;
    const faceBowtie = blk.side === 'W' ? '+X' : '-X';
    const frontX = blk.side === 'W' ? ix + iw : ix;

    if (blk.side === 'W' && blk.row === 1) {
      // WEST-MID: Curved Nasdaq-style cylindrical LED tower on the NE corner + Broadway theater + tall glass skyscraper!
      const frontW = 28;
      // North half (z: iz .. iz + 24): Cylindrical corner flagship tower
      const hNasdaq = buildSkyscraper({
        x0: ix + iw - frontW, z0: iz, w: frontW, d: 24,
        floors: 18, setbackFloors: 6, variant: 'glassModern', color: pick(rng, GLASS_COL), spire: 16,
      });
      // Iconic curved Nasdaq cylindrical LED facade projecting from the NE corner!
      const cylX = ix + iw - 7.5, cylZ = iz + 7.5, cylR = 8.4;
      addGeo(metalGeos, new THREE.CylinderGeometry(cylR - 0.15, cylR - 0.15, 36, 20).translate(cylX, 24.5, cylZ), 0x151820);
      // drum collider: x-slices whose z-extent follows the circle (screens sit on r = cylR)
      {
        const n = 10, r = cylR + 0.05;
        for (let i = 0; i < n; i++) {
          const xa = -r + (2 * r * i) / n, xb = xa + (2 * r) / n;
          const xm = (xa + xb) / 2;
          const half = Math.sqrt(Math.max(0, r * r - xm * xm));
          collideBox(cylX + xa, 6.5, cylZ - half, xb - xa, 36, half * 2);
        }
      }
      addCurvedBillboard(cylX, 15.5, cylZ, cylR, 14, 0.05, Math.PI * 0.92, 1); // Nasdaq market wall <-> IPO congrats
      addCurvedBillboard(cylX, 31.0, cylZ, cylR, 14, 0.05, Math.PI * 0.92, 6); // NOVA phone <-> HYPERION laptop
      addTickerBand(ix + iw - frontW, 6.2, iz, frontW, 1.6, 24, ['+X', '-Z']);
      void hNasdaq;

      // South half (z: iz + 26 .. iz + id): Historic Broadway Palace Theater + marquee + stacked billboards
      buildSkyscraper({
        x0: ix + iw - frontW, z0: iz + 26, w: frontW, d: id - 26,
        floors: 11, variant: 'artDeco', color: pick(rng, DECO_COL), waterTower: true,
      });
      addMarquee(frontX, iz + 38, 16, '+X', 0xffc83d);
      addBillboard(frontX, 16.5, iz + 38, 20, 12, '+X', 3); // LANTERNS musical <-> THE HARBOR
      addBillboard(frontX, 31.0, iz + 38, 18, 12, '+X', 14); // VELVET magic show <-> art exhibit

      // Rear half (west side of block): Tall Midtown dark-glass office tower
      buildSkyscraper({
        x0: ix, z0: iz, w: iw - frontW - 2, d: id,
        floors: 22, setbackFloors: 7, variant: 'glassDark', color: pick(rng, DARK_COL), spire: 20,
      });
    } else if (blk.side === 'E' && blk.row === 1) {
      // EAST-MID: Iconic Times Square Flagship Media Tower + massive billboard wall facing -X!
      const frontW = 27;
      buildSkyscraper({
        x0: ix, z0: iz, w: frontW, d: id,
        floors: 17, setbackFloors: 6, variant: 'glassDark', color: pick(rng, DARK_COL), spire: 14,
      });
      addTickerBand(ix, 6.0, iz, frontW, 1.7, id, ['-X', '-Z', '+Z']);
      addMarquee(frontX, iz + id * 0.5, 22, '-X', 0xff3b5c);
      // Giant multi-screen Times Square LED wall facing straight across the spawn plaza!
      addBillboard(frontX, 16.5, iz + 13, 21, 12.5, '-X', 4);   // MAISON VERRE <-> STRIDE sneakers
      addBillboard(frontX, 16.5, iz + 37, 21, 12.5, '-X', 5);   // BIG CITY BLUES <-> late-night burgers
      addBillboard(frontX, 31.5, iz + 25, 38, 13.5, '-X', 0);   // Giant horizontal mega-screen (INCENDIO <-> NIGHTFALL)
      addBillboard(frontX, 47.0, iz + 14, 19, 12.0, '-X', 11);  // HARBOR TRUST bank <-> insurance
      addBillboard(frontX, 47.0, iz + 36, 19, 12.0, '-X', 8);   // XVIII watches <-> NOIR fragrance

      // Rear half (east side of block): Limestone Art Deco + Glass tower
      buildSkyscraper({
        x0: ix + frontW + 2, z0: iz, w: iw - frontW - 2, d: 24,
        floors: 15, variant: 'artDeco', color: pick(rng, DECO_COL), waterTower: true,
      });
      buildSkyscraper({
        x0: ix + frontW + 2, z0: iz + 26, w: iw - frontW - 2, d: id - 26,
        floors: 21, setbackFloors: 5, variant: 'glassModern', color: pick(rng, GLASS_COL),
      });
    } else {
      // CORNER BLOCKS (NW, SW, NE, SE): 2x2 realistic Midtown skyscrapers with corner billboards & marquees!
      const splitX = Math.round(iw * 0.48);
      const splitZ = Math.round(id * 0.48);
      const lots = [
        { x: ix, z: iz, w: splitX - 1.5, d: splitZ - 1.5 },
        { x: ix + splitX + 1.5, z: iz, w: iw - splitX - 1.5, d: splitZ - 1.5 },
        { x: ix, z: iz + splitZ + 1.5, w: splitX - 1.5, d: id - splitZ - 1.5 },
        { x: ix + splitX + 1.5, z: iz + splitZ + 1.5, w: iw - splitX - 1.5, d: id - splitZ - 1.5 },
      ];
      lots.forEach((lot, li) => {
        const facesBowtie = (blk.side === 'W' && (li === 1 || li === 3)) || (blk.side === 'E' && (li === 0 || li === 2));
        const variants = facesBowtie
          ? ['glassModern', 'glassDark', 'artDeco']
          : ['artDeco', 'theaterBrick', 'glassModern', 'glassDark'];
        const variant = variants[(blk.row * 3 + li + (blk.side === 'E' ? 1 : 0)) % variants.length];
        const col = variant === 'glassModern'
          ? pick(rng, GLASS_COL)
          : variant === 'glassDark'
            ? pick(rng, DARK_COL)
            : variant === 'artDeco'
              ? pick(rng, DECO_COL)
              : pick(rng, BRICK_COL);

        const baseFloors = facesBowtie ? 12 + ((li * 5 + blk.row * 3) % 9) : 9 + ((li * 4 + blk.row * 5) % 10);
        const hasSetback = baseFloors >= 16;
        buildSkyscraper({
          x0: lot.x, z0: lot.z, w: lot.w, d: lot.d,
          floors: baseFloors,
          setbackFloors: hasSetback ? 5 : 0,
          variant,
          color: col,
          waterTower: !hasSetback && (variant === 'theaterBrick' || variant === 'artDeco'),
          spire: hasSetback && facesBowtie ? 14 : 0,
        });

        // Add iconic Times Square billboards & Broadway marquees on Bowtie-facing facades!
        if (facesBowtie) {
          const wallX = blk.side === 'W' ? lot.x + lot.w : lot.x;
          const cz = lot.z + lot.d * 0.5;
          addBillboard(wallX, 15.5, cz, Math.min(20, lot.d - 4), 11.5, faceBowtie);
          addBillboard(wallX, 29.5, cz, Math.min(18, lot.d - 5), 11.5, faceBowtie);
          if (baseFloors >= 14) {
            addBillboard(wallX, 43.0, cz, Math.min(16, lot.d - 6), 10.5, faceBowtie);
          }
          if ((blk.row === 2 && li >= 2) || (blk.row === 0 && li < 2)) {
            addMarquee(wallX, cz, Math.min(15, lot.d - 6), faceBowtie, blk.side === 'W' ? 0x00d9ff : 0xffaa22);
          }
          // Cross-street corner billboard facing 43rd or 46th St
          if (blk.row === 0 && li >= 2) {
            addBillboard(lot.x + lot.w * 0.5, 19, lot.z + lot.d, Math.min(18, lot.w - 4), 12, '+Z');
          } else if (blk.row === 2 && li < 2) {
            addBillboard(lot.x + lot.w * 0.5, 19, lot.z, Math.min(18, lot.w - 4), 12, '-Z');
          }
        }
      });
    }
  }

  // =========================================================================
  // 4. ASPHALT ROADWAY, GRANITE PLAZA SLABS, SIDEWALKS, CROSSWALKS & MARKINGS
  // =========================================================================
  const asph = createAsphaltTexture();
  const lw = land.maxX - land.minX + 160;
  const ld = land.maxZ - land.minZ + 160;
  asph.map.repeat.set(lw / 20, ld / 20);
  asph.roughnessMap.repeat.set(lw / 20, ld / 20);
  const groundMat = new THREE.MeshStandardMaterial({
    map: asph.map,
    roughnessMap: asph.roughnessMap,
    roughness: 0.92,
    metalness: 0.08,
    envMapIntensity: 1.05,
  });
  envMats.push(groundMat);
  const ground = freezeStatic(new THREE.Mesh(new THREE.PlaneGeometry(lw, ld).rotateX(-Math.PI / 2), groundMat));
  ground.receiveShadow = true;
  scene.add(ground);

  // Sidewalk slabs (merged into 1 draw call!)
  const swTex = createSidewalkTexture();
  const swMat = new THREE.MeshStandardMaterial({ map: swTex, roughness: 0.92, envMapIntensity: 0.35 });
  envMats.push(swMat);
  const swGeos = sidewalkSlabs.map(({ x, z, w, d }) => {
    const g = new THREE.BoxGeometry(w, SLAB_H, d);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 2.2), uv.getY(i) * (d / 2.2));
    g.translate(x, SLAB_H / 2, z);
    return toNonIndexedClean(g);
  });
  const swMesh = freezeStatic(new THREE.Mesh(mergeGeometries(swGeos, false), swMat));
  swMesh.receiveShadow = true;
  scene.add(swMesh);
  swGeos.forEach((g) => g.dispose());

  // Times Square Snøhetta Granite Pedestrian Plaza islands (1 draw call!)
  const plazaTex = createPlazaTexture();
  const plazaMat = new THREE.MeshStandardMaterial({
    map: plazaTex,
    roughness: 0.62,
    metalness: 0.08,
    envMapIntensity: 0.85,
  });
  envMats.push(plazaMat);
  const plGeos = plazaSlabs.map(({ x, z, w, d }) => {
    const g = new THREE.BoxGeometry(w, SLAB_H + 0.02, d);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 4), uv.getY(i) * (d / 4));
    g.translate(x, (SLAB_H + 0.02) / 2, z);
    return toNonIndexedClean(g);
  });
  const plazaMesh = freezeStatic(new THREE.Mesh(mergeGeometries(plGeos, false), plazaMat));
  plazaMesh.receiveShadow = true;
  scene.add(plazaMesh);
  plGeos.forEach((g) => g.dispose());

  // Crosswalks, stop bars, and double-yellow NYC avenue lines (merged into 1 draw call!)
  function addMarking(cx, cz, w, d, color) {
    const g = new THREE.BoxGeometry(w, 0.025, d);
    g.translate(cx, 0.02, cz);
    paint(g, color);
    markingsGeos.push(toNonIndexedClean(g));
  }
  // Crosswalks across 7th Ave/Broadway lanes at 43rd St (-44..-30) and 46th St (30..44)
  for (const cz of [-44.5, -29.5, 29.5, 44.5]) {
    for (const laneX of [-19.5, 19.5]) {
      for (let k = -3; k <= 3; k++) addMarking(laneX + k * 1.45, cz, 0.65, 3.2, 0xeaeae2);
    }
  }
  // Crosswalks across 43rd & 46th St at west/east bowtie curbs
  for (const cx of [-27.5, 27.5, -91.5, 91.5]) {
    for (const cz of [-37, 37]) {
      for (let k = -3; k <= 3; k++) addMarking(cx, cz + k * 1.5, 3.2, 0.65, 0xeaeae2);
    }
  }
  // Double yellow lines along cross streets and outer avenues
  for (const cz of [-37, 37]) {
    for (const [xa, xb] of [[-90, -30], [30, 90]]) {
      addMarking((xa + xb) / 2, cz - 0.18, xb - xa, 0.16, 0xe8b923);
      addMarking((xa + xb) / 2, cz + 0.18, xb - xa, 0.16, 0xe8b923);
    }
  }
  for (const cx of [-102, 102]) {
    addMarking(cx - 0.18, 0, 0.16, 224, 0xe8b923);
    addMarking(cx + 0.18, 0, 0.16, 224, 0xe8b923);
  }
  // White dashed lane dividers along Bowtie traffic corridors
  for (const cx of [-19.5, 19.5]) {
    for (let z = -104; z <= 104; z += 7.5) {
      if ((z > -46 && z < -28) || (z > 28 && z < 46)) continue;
      addMarking(cx, z, 0.2, 3.4, 0xdadbd4);
    }
  }

  // =========================================================================
  // 5. SUBWAY ENTRANCES (2 iconic green NYC subway staircases at 43rd & 7th!)
  // =========================================================================
  function addSubwayEntrance(x, z, rotY) {
    const grp = [];
    const subBox = (bx, by, bz, w, h, d, col) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(bx, by, bz);
      if (rotY) g.rotateY(rotY);
      g.translate(x, SLAB_H, z);
      paint(g, col);
      grp.push(toNonIndexedClean(g));
    };
    // Green iron railings + dark stairwell cutout + overhead canopy sign
    subBox(0, 0.04, 0, 2.2, 0.08, 4.4, 0x101216);
    subBox(-1.1, 0.65, 0, 0.1, 1.3, 4.4, 0x1e5c3a);
    subBox(1.1, 0.65, 0, 0.1, 1.3, 4.4, 0x1e5c3a);
    subBox(0, 0.65, -2.2, 2.3, 1.3, 0.1, 0x1e5c3a);
    // Overhead green subway lintel posts + sign bar
    subBox(-1.1, 1.6, 2.1, 0.12, 3.2, 0.12, 0x1e5c3a);
    subBox(1.1, 1.6, 2.1, 0.12, 3.2, 0.12, 0x1e5c3a);
    subBox(0, 3.05, 2.1, 2.4, 0.45, 0.22, 0x123824);
    for (const g of grp) metalGeos.push(g);
    // Glowing iconic green NYC subway globe lamps on top of entrance posts!
    for (const sx of [-1.1, 1.1]) {
      const gx = x + Math.cos(rotY) * sx + Math.sin(rotY) * 2.1;
      const gz = z - Math.sin(rotY) * sx + Math.cos(rotY) * 2.1;
      addGeo(glowGeos, new THREE.SphereGeometry(0.24, 8, 6).translate(gx, SLAB_H + 3.45, gz), 0x38ff7a);
    }
  }
  const SUBWAY_ENTRANCES = [
    [-30.5, -49.5],
    [30.5, -49.5],
  ];
  addSubwayEntrance(-30.5, -49.5, Math.PI / 2);
  addSubwayEntrance(30.5, -49.5, -Math.PI / 2);

  // =========================================================================
  // 6. INSTANCED STREET FURNITURE: LAMPS, TRAFFIC SIGNALS, BOLLARDS, CAFÉ, HYDRANTS
  // =========================================================================
  const boxAt = (w, h, d, x, y, z, col) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    paint(g, col);
    return toNonIndexedClean(g);
  };

  function makeInstanced(geo, mat, items, shadow = false) {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      _p.set(it[0], it[1], it[2]);
      _q.setFromAxisAngle(_up, it[3] || 0);
      const sc = it[4] ?? 1;
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(i, _m);
      if (it[5] !== undefined) mesh.setColorAt(i, _col.set(it[5]));
    }
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return freezeStatic(mesh);
  }

  // NYC Street Lamps (curved cobra arm + glowing warm LED head)
  const lampGeo = mergeGeometries([
    paint(toNonIndexedClean(new THREE.CylinderGeometry(0.08, 0.13, 6.8, 7).translate(0, 3.4, 0)), 0x22262b),
    boxAt(1.3, 0.1, 0.1, 0.6, 6.8, 0, 0x22262b),
    boxAt(0.45, 0.12, 0.24, 1.25, 6.72, 0, 0xffe8b0),
  ], false);
  const lampItems = [];
  const lampGlowPositions = [];
  for (const x of [-29.2, 29.2]) {
    const ry = x < 0 ? 0 : Math.PI;
    for (let z = -102; z <= 102; z += 18) {
      if ((z > -46 && z < -28) || (z > 28 && z < 46)) continue;
      lampItems.push([x, SLAB_H, z, ry]);
      lampGlowPositions.push([x + (x < 0 ? 1.25 : -1.25), SLAB_H + 6.66, z]);
    }
  }
  for (const z of [-45.2, -28.8, 28.8, 45.2]) {
    const ry = z === -45.2 || z === 28.8 ? -Math.PI / 2 : Math.PI / 2;
    for (const x of [-76, -52, 52, 76]) {
      lampItems.push([x, SLAB_H, z, ry]);
      lampGlowPositions.push([x, SLAB_H + 6.66, z + (ry < 0 ? 1.25 : -1.25)]);
    }
  }
  const lampMesh = makeInstanced(lampGeo, metalMat, lampItems, false);
  if (lampMesh) scene.add(lampMesh);
  for (const [gx, gy, gz] of lampGlowPositions) {
    addBox(glowGeos, gx - 0.2, gy - 0.06, gz - 0.12, 0.4, 0.12, 0.24, 0xffe6a8);
  }

  // NYC Traffic Signal Poles at the Bowtie intersections (with glowing red/green lights!)
  const trafficGeo = mergeGeometries([
    paint(toNonIndexedClean(new THREE.CylinderGeometry(0.11, 0.15, 5.4, 7).translate(0, 2.7, 0)), 0x1d2024),
    boxAt(3.4, 0.12, 0.12, 1.6, 5.2, 0, 0x1d2024),
    boxAt(0.32, 0.95, 0.34, 2.6, 4.7, 0, 0xe0a818), // iconic yellow NYC signal housing
    boxAt(0.32, 0.95, 0.34, 1.1, 4.7, 0, 0xe0a818),
  ], false);
  const trafficItems = [
    [-29.2, SLAB_H, -45.2, 0], [29.2, SLAB_H, -45.2, Math.PI],
    [-29.2, SLAB_H, -28.8, 0], [29.2, SLAB_H, -28.8, Math.PI],
    [-29.2, SLAB_H, 28.8, 0], [29.2, SLAB_H, 28.8, Math.PI],
    [-29.2, SLAB_H, 45.2, 0], [29.2, SLAB_H, 45.2, Math.PI],
  ];
  const trafficMesh = makeInstanced(trafficGeo, metalMat, trafficItems, false);
  if (trafficMesh) scene.add(trafficMesh);
  trafficItems.forEach(([x, y, z, ry], idx) => {
    const dir = ry === 0 ? 1 : -1;
    const isGreen = idx % 2 === 0;
    const col = isGreen ? 0x26ff6a : 0xff2b38;
    const ly = isGreen ? y + 4.42 : y + 4.96;
    addBox(glowGeos, x + dir * 2.6 - 0.12, ly, z - 0.19, 0.24, 0.2, 0.38, col);
    addBox(glowGeos, x + dir * 1.1 - 0.12, ly, z - 0.19, 0.24, 0.2, 0.38, col);
  });

  // Protective stainless-steel Times Square Pedestrian Plaza Bollards
  const bollardGeo = paint(toNonIndexedClean(new THREE.CylinderGeometry(0.11, 0.12, 0.95, 8).translate(0, 0.475, 0)), 0x8f969e);
  const bollardItems = [];
  for (const x of [-10.4, 10.4]) {
    for (let z = -25; z <= 25; z += 3.2) bollardItems.push([x, SLAB_H, z, 0]);
  }
  for (let x = -9; x <= 9; x += 3.0) {
    bollardItems.push([x, SLAB_H, -25.4, 0]);
    bollardItems.push([x, SLAB_H, 25.4, 0]);
  }
  const bollardMesh = makeInstanced(bollardGeo, metalMat, bollardItems, false);
  if (bollardMesh) scene.add(bollardMesh);

  // Iconic Times Square Plaza Red Café Tables & Chairs (keeping spawn clear!)
  const tableGeo = mergeGeometries([
    paint(toNonIndexedClean(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 10).translate(0, 0.74, 0)), 0xc92632),
    paint(toNonIndexedClean(new THREE.CylinderGeometry(0.04, 0.04, 0.74, 6).translate(0, 0.37, 0)), 0x26292e),
    paint(toNonIndexedClean(new THREE.CylinderGeometry(0.28, 0.3, 0.04, 8).translate(0, 0.02, 0)), 0x26292e),
    boxAt(0.38, 0.04, 0.38, -0.72, 0.44, 0, 0xb8222e),
    boxAt(0.38, 0.04, 0.38, 0.72, 0.44, 0, 0xb8222e),
  ], false);
  const tableItems = [];
  for (const [x, z] of [
    [-6.5, -20], [6.5, -20], [-6.5, -6], [6.5, -6],
    [-6.8, 3], [6.8, 3], [-6.8, 20], [6.8, 20],
    [-7.5, -52], [7.5, -52],
  ]) {
    tableItems.push([x, SLAB_H, z, rng() * Math.PI]);
  }
  const tableMesh = makeInstanced(tableGeo, trimMat, tableItems, false);
  if (tableMesh) scene.add(tableMesh);

  // =========================================================================
  // 7. NYC YELLOW CABS & LIVE MOVING MIDTOWN TRAFFIC (1 single InstancedMesh!)
  // =========================================================================
  const carGeo = mergeGeometries([
    boxAt(1.85, 0.52, 4.4, 0, 0.52, 0, 0xffffff),          // lower body (tinted per instance!)
    boxAt(1.62, 0.48, 2.25, 0, 1.0, -0.15, 0x161c24),      // cabin & tinted glass
    boxAt(0.22, 0.48, 0.64, -0.9, 0.26, 1.35, 0x101215),   // wheels
    boxAt(0.22, 0.48, 0.64, 0.9, 0.26, 1.35, 0x101215),
    boxAt(0.22, 0.48, 0.64, -0.9, 0.26, -1.35, 0x101215),
    boxAt(0.22, 0.48, 0.64, 0.9, 0.26, -1.35, 0x101215),
    boxAt(0.58, 0.16, 0.26, 0, 1.32, 0.1, 0xffea99),       // taxi roof medallion sign
    boxAt(1.5, 0.14, 0.08, 0, 0.56, 2.22, 0xfff5d6),       // front headlights bar
    boxAt(1.5, 0.14, 0.08, 0, 0.56, -2.22, 0xff1e2d),      // rear taillights bar
  ], false);
  const carMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.25,
    metalness: 0.35,
    envMapIntensity: 1.35,
  });
  envMats.push(carMat);

  // High ratio of iconic NYC Yellow Cabs mixed with Manhattan black cars & white delivery SUVs
  const CAB_PALETTE = [0xf7b801, 0xf7b801, 0xf7b801, 0xf2ad00, 0xf7b801, 0x181b20, 0x20252d, 0xdedfe3, 0x26384d];
  const trafficCars = [];
  // Moving lanes: southbound West Bowtie (x=-17.2, -21.8), northbound East Bowtie (x=17.2, 21.8), E-W 43rd & 46th St
  const addLaneCars = (axis, fixed, minC, maxC, dir, count, speedBase) => {
    const span = maxC - minC;
    for (let i = 0; i < count; i++) {
      const color = pick(rng, CAB_PALETTE);
      trafficCars.push({
        axis,
        fixed,
        coord: minC + (i / count) * span + rng() * 6,
        minC,
        maxC,
        dir,
        speed: speedBase * (0.85 + rng() * 0.3),
        color,
        isTaxi: color === 0xf7b801 || color === 0xf2ad00,
        moving: true,
      });
    }
  };
  addLaneCars('z', -17.2, -112, 112, 1, 5, 7.5);    // Southbound 7th Ave inner lane
  addLaneCars('z', -21.8, -112, 112, 1, 4, 5.8);    // Southbound 7th Ave outer lane
  addLaneCars('z', 17.2, -112, 112, -1, 5, 7.8);    // Northbound Broadway inner lane
  addLaneCars('z', 21.8, -112, 112, -1, 4, 6.0);    // Northbound Broadway outer lane
  addLaneCars('x', -34.2, -108, 108, 1, 4, 6.2);    // Eastbound 43rd St
  addLaneCars('x', 39.8, -108, 108, -1, 4, 6.4);    // Westbound 46th St
  addLaneCars('z', -99.5, -116, 116, 1, 3, 8.2);    // West outer avenue
  addLaneCars('z', 99.5, -116, 116, -1, 3, 8.2);    // East outer avenue

  // Parked NYC cabs/cars along cross-street curbs
  for (const z of [-42.2, -31.8, 31.8, 42.2]) {
    for (const x of [-76, -62, -46, 46, 62, 76]) {
      if (rng() < 0.45) continue;
      trafficCars.push({
        axis: 'x',
        fixed: z,
        coord: x,
        dir: z < 0 ? 1 : -1,
        speed: 0,
        color: pick(rng, CAB_PALETTE),
        moving: false,
      });
    }
  }

  const carMesh = new THREE.InstancedMesh(carGeo, carMat, trafficCars.length);
  carMesh.castShadow = false;
  carMesh.receiveShadow = true;
  carMesh.frustumCulled = false;
  trafficCars.forEach((car, i) => {
    carMesh.setColorAt(i, _col.set(car.color));
  });
  scene.add(carMesh);

  function updateTraffic(dt) {
    let dirty = false;
    for (let i = 0; i < trafficCars.length; i++) {
      const c = trafficCars[i];
      if (c.moving) {
        c.coord += c.dir * c.speed * dt;
        if (c.dir > 0 && c.coord > c.maxC) c.coord = c.minC;
        else if (c.dir < 0 && c.coord < c.minC) c.coord = c.maxC;
        dirty = true;
      } else if (dt > 0) {
        continue;
      }
      if (c.axis === 'z') {
        _p.set(c.fixed, 0.02, c.coord);
        _q.setFromAxisAngle(_up, c.dir > 0 ? 0 : Math.PI);
      } else {
        _p.set(c.coord, 0.02, c.fixed);
        _q.setFromAxisAngle(_up, c.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      }
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);
      carMesh.setMatrixAt(i, _m);
    }
    if (dirty || dt === 0) carMesh.instanceMatrix.needsUpdate = true;
  }
  updateTraffic(0);

  // =========================================================================
  // 8. ICONIC RISING NYC STREET STEAM VENTS (1 lightweight Points draw call!)
  // =========================================================================
  const STEAM_VENTS = [
    [-14.5, -24], [14.5, -36], [-24.5, 22], [15.0, 34], [-34, -39], [35, 34],
  ];
  const STEAM_N = 96;
  const sp = new Float32Array(STEAM_N * 3);
  const sc = new Float32Array(STEAM_N * 3);
  const sl = new Float32Array(STEAM_N);
  const sv = new Float32Array(STEAM_N * 3);
  const steamGeo = new THREE.BufferGeometry();
  steamGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
  steamGeo.setAttribute('color', new THREE.BufferAttribute(sc, 3).setUsage(THREE.DynamicDrawUsage));

  // Soft circular puff texture for realistic steam
  const puffCanvas = document.createElement('canvas');
  puffCanvas.width = puffCanvas.height = 64;
  const pctx = puffCanvas.getContext('2d');
  const pgr = pctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  pgr.addColorStop(0, 'rgba(220,232,248,0.42)');
  pgr.addColorStop(0.55, 'rgba(185,205,230,0.16)');
  pgr.addColorStop(1, 'rgba(180,200,225,0)');
  pctx.fillStyle = pgr;
  pctx.fillRect(0, 0, 64, 64);
  const puffTex = new THREE.CanvasTexture(puffCanvas);
  const steamMat = new THREE.PointsMaterial({
    size: 3.6,
    map: puffTex,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.45,
  });
  const steamPts = new THREE.Points(steamGeo, steamMat);
  steamPts.frustumCulled = false;
  scene.add(steamPts);

  function resetSteam(i, stagger = false) {
    const v = STEAM_VENTS[i % STEAM_VENTS.length];
    const age = stagger ? rng() * 3.4 : 0;
    sl[i] = 3.4 - age;
    sv[i * 3] = (rng() - 0.5) * 0.45 + 0.18;
    sv[i * 3 + 1] = 1.45 + rng() * 0.8;
    sv[i * 3 + 2] = (rng() - 0.5) * 0.45;
    sp[i * 3] = v[0] + sv[i * 3] * age;
    sp[i * 3 + 1] = 0.2 + sv[i * 3 + 1] * age;
    sp[i * 3 + 2] = v[1] + sv[i * 3 + 2] * age;
  }
  for (let i = 0; i < STEAM_N; i++) resetSteam(i, true);

  function updateSteam(dt) {
    for (let i = 0; i < STEAM_N; i++) {
      sl[i] -= dt;
      if (sl[i] <= 0) {
        resetSteam(i, false);
        continue;
      }
      sp[i * 3] += sv[i * 3] * dt;
      sp[i * 3 + 1] += sv[i * 3 + 1] * dt;
      sp[i * 3 + 2] += sv[i * 3 + 2] * dt;
      const frac = sl[i] / 3.4;
      const fade = Math.sin(frac * Math.PI);
      // Warm-tinted neon steam reflection
      sc[i * 3] = fade * 0.85;
      sc[i * 3 + 1] = fade * 0.82;
      sc[i * 3 + 2] = fade * 0.95;
    }
    steamGeo.attributes.position.needsUpdate = true;
    steamGeo.attributes.color.needsUpdate = true;
  }

  // =========================================================================
  // 9. MERGE ALL STATIC ARCHITECTURAL BUCKETS (Ultra-low Draw Calls!)
  // =========================================================================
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
    commitBucket(wallBuckets[k], mats[k], true, true);
  }
  commitBucket(trimGeos, trimMat, true, true);
  commitBucket(metalGeos, metalMat, false, true);
  commitBucket(tktsGeos, tktsRedMat, true, true);
  commitBucket(glowGeos, glowMat, false, false);
  commitBucket(billboardGeos, billboardMat, false, false);
  commitBucket(tickerGeos, tickerMat, false, false);

  const markingsMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  commitBucket(markingsGeos, markingsMat, false, true);

  // =========================================================================
  // 10. FOUR NON-SHADOW NEON BOUNCE POINT LIGHTS IN THE BOWTIE CANYON
  // =========================================================================
  const neonLights = [
    // At midnight the screens ARE the light source: colored spill washes the plaza from every side.
    { col: 0xff3b5c, int: 60, dist: 65, pos: [0, 15, 52] },    // TKTS ruby red glow
    { col: 0x38b6ff, int: 58, dist: 70, pos: [-16, 18, -14] }, // Nasdaq electric blue glow
    { col: 0xffa64d, int: 70, dist: 76, pos: [2, 22, -46] },   // One Times Square warm billboard glow
    { col: 0xd04dff, int: 50, dist: 62, pos: [14, 20, 8] },    // East mega-screen magenta spill
  ];
  for (const nl of neonLights) {
    const l = new THREE.PointLight(nl.col, nl.int, nl.dist, 1.45);
    l.position.set(nl.pos[0], nl.pos[1], nl.pos[2]);
    l.castShadow = false;
    scene.add(l);
  }

  // ---------- runtime update ----------
  let lastEnv = null;
  let elapsed = 0;

  function update(dt) {
    elapsed += dt;
    // Scroll Times Square LED news ticker smoothly
    tickerTex.offset.x = (tickerTex.offset.x + (dt * 4.5) / tickerTex.userData.repeatMeters) % 1;
    billboards.update(dt);

    // Gentle pulse on the New Year's Eve Crystal Ball atop One Times Square
    if (nyeBall) {
      const s = 1.0 + Math.sin(elapsed * 3.2) * 0.06;
      nyeBall.scale.setScalar(s);
      nyeBall.rotation.y = elapsed * 0.45;
    }

    updateTraffic(dt);
    updateSteam(dt);

    if (scene.environment !== lastEnv) {
      lastEnv = scene.environment;
      for (const m of envMats) {
        m.envMap = lastEnv;
        m.needsUpdate = true;
      }
    }
  }
  update(0);

  return {
    colliders,
    update,
    trafficCars,
    steamVents: STEAM_VENTS,
    subwayEntrances: SUBWAY_ENTRANCES,
  };
}
