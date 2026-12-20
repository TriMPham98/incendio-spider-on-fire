import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const limit = 48;
const coats = [0x374f67, 0xaf6430, 0x95324d, 0x315950, 0xdca137, 0x343c55, 0x6d485f, 0x936142, 0x406685];
const fabric = [0xb3273e, 0x345984, 0xd69a29, 0x293046, 0x27706d, 0x863554, 0x363a4e];
const complexions = [0xb87652, 0x96532e, 0xe6ac82, 0x79412b, 0xd39360];

function colored(g, hex) {
  const c = new THREE.Color(hex);
  const values = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < values.length; i += 3) c.toArray(values, i);
  g.setAttribute('color', new THREE.BufferAttribute(values, 3));
  return g;
}
function oval(x, y, z, rx, ry, rz, color, wSeg = 7, hSeg = 5) {
  return colored(new THREE.SphereGeometry(1, wSeg, hSeg).scale(rx, ry, rz).translate(x, y, z), color);
}
function strip(x, y, z, w, h, d, color) {
  return colored(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

function raincoat() {
  const profile = [
    [0.235, -0.18],
    [0.2, 0.06],
    [0.17, 0.22],
    [0.22, 0.44],
    [0.175, 0.51],
    [0.098, 0.535],
  ];
  const parts = [
    colored(
      new THREE.LatheGeometry(
        profile.map(([r, y]) => new THREE.Vector2(r, y)),
        10,
      ).scale(1, 1, 0.73),
      0xffffff,
    ),
    oval(0, 0.51, -0.075, 0.21, 0.108, 0.17, 0xbcc5d4, 6, 4),
    colored(new THREE.CylinderGeometry(0.124, 0.139, 0.108, 8).translate(0, 0.547, 0.02), 0xc0b9b3),
    strip(0, 0.12, 0.151, 0.015, 0.59, 0.012, 0x524b45),
    strip(0, 0.397, 0.16, 0.015, 0.15, 0.012, 0x524b45),
  ];
  for (const s of [-1, 1]) {
    parts.push(strip(s * 0.13, 0.01, 0.12, 0.095, 0.028, 0.025, 0x888890).rotateZ(s * 0.19));
  }
  return mergeGeometries(parts);
}

function head() {
  const parts = [
    oval(0, 0.015, 0, 0.107, 0.143, 0.117, 0xffffff, 7, 5),
    oval(0, 0.003, 0.11, 0.019, 0.026, 0.024, 0xf3cfb9, 5, 3),
    oval(0, 0.054, -0.038, 0.117, 0.125, 0.115, 0x3a3033, 6, 4),
    oval(0, 0.105, 0.005, 0.119, 0.077, 0.124, 0x45383a, 6, 4),
    strip(0, -0.05, 0.108, 0.039, 0.007, 0.006, 0x703e43),
  ];
  for (const s of [-1, 1]) {
    parts.push(oval(s * 0.044, 0.032, 0.106, 0.009, 0.008, 0.008, 0x252235, 4, 3));
    parts.push(oval(s * 0.106, 0.009, 0, 0.017, 0.036, 0.023, 0xe8bcad, 4, 3));
  }
  return mergeGeometries(parts);
}

// The handle is the local origin. Shape each cloth panel between two ribs
// and gather the fabric slightly at the tips.
function umbrella() {
  const canopy = new THREE.SphereGeometry(0.68, 24, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = canopy.attributes.position;
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    const panel = (i % 25) % 3;
    const hem = 1 - p.getY(i) / 0.68;
    const dip = Math.sin((panel * Math.PI) / 3) * hem;
    const shade = panel === 0 ? 0.56 : 1;
    colors.push(shade, shade, shade);
    p.setXYZ(i, p.getX(i) * (1 - 0.06 * dip), 0.81 + 0.51 * p.getY(i) + 0.065 * dip, p.getZ(i) * (1 - 0.06 * dip));
  }
  canopy.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  canopy.computeVertexNormals();
  return mergeGeometries([
    canopy,
    colored(new THREE.CylinderGeometry(0.012, 0.012, 1.29, 6).translate(0, 0.54, 0), 0x707787),
    colored(new THREE.CylinderGeometry(0.025, 0.025, 0.23, 6).translate(0, -0.03, 0), 0x3b3940),
    oval(0, 1.177, 0, 0.03, 0.046, 0.03, 0x313038, 5, 3),
  ]);
}

function shadowMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(0,0,0,.68)');
  gradient.addColorStop(0.48, 'rgba(0,0,0,.32)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

// Two rounded loops around the gardens. Distance along the curve controls
// both the root position and the stride so the feet stay planted during turns.
function route(root, index, t, scale) {
  const dir = index % 2 ? 1 : -1;
  const radius = dir > 0 ? 4.28 : 5.65;
  const straight = 64;
  const quarter = straight + (radius * Math.PI) / 2;
  const meters = t * (dir > 0 ? 1.37 : 1.17);
  const start = ((Math.floor(index / 2) * 17) % 24) / 6;
  const distance = THREE.MathUtils.euclideanModulo(
    quarter * start + dir * meters + 2.8 * Math.sin(index * 9.3),
    quarter * 4,
  );
  const side = Math.floor(distance / quarter);
  const along = distance - side * quarter;
  const turn = Math.max(0, along - straight) / radius;
  const x = Math.min(along, straight) - 32 + radius * Math.sin(turn);
  const z = 32 + radius * Math.cos(turn);
  const a = (side * Math.PI) / 2;
  root.position.set(x * Math.cos(a) + z * Math.sin(a), 0.18, z * Math.cos(a) - x * Math.sin(a));
  root.rotation.y = a + turn + (dir * Math.PI) / 2;
  root.scale.setScalar(scale);
  root.updateMatrix();
  return meters / scale;
}

export function walkers(scene) {
  const batches = [];
  const matteMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const plazaBounds = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 56);
  function batch(geometry, perPerson = 1, material) {
    const mesh = new THREE.InstancedMesh(
      geometry,
      material ?? matteMat,
      limit * perPerson,
    );
    mesh.boundingSphere = plazaBounds;
    mesh.frustumCulled = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    batches.push({ mesh, perPerson });
    return mesh;
  }
  const bodies = batch(raincoat());
  const heads = batch(head());
  const hands = batch(oval(0, 0, 0, 0.046, 0.059, 0.048, 0xffffff, 5, 4), 2);
  const sleeves = batch(
    mergeGeometries([
      colored(new THREE.CylinderGeometry(0.084, 0.065, 1, 7).translate(0, -0.5, 0), 0xffffff),
      oval(0, 0, 0, 0.084, 0.23, 0.084, 0xffffff, 6, 4),
    ]),
    4,
  );
  const pants = batch(colored(new THREE.CylinderGeometry(0.089, 0.069, 1, 7).translate(0, -0.5, 0), 0x282c39), 4);
  const shoes = batch(
    mergeGeometries([
      oval(0, -0.027, 0.046, 0.079, 0.072, 0.146, 0x302a2c, 6, 4),
      strip(0, -0.088, 0.046, 0.15, 0.028, 0.267, 0x524b48),
    ]),
    2,
  );
  const umbrellas = batch(
    umbrella(),
    1,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.37,
      envMapIntensity: 0.42,
    }),
  );
  // These three accessories each appear on a third of the crowd.
  const caps = batch(
    mergeGeometries([
      oval(0, 0.121, -0.014, 0.13, 0.115, 0.147, 0xffffff),
      colored(
        new THREE.CylinderGeometry(0.136, 0.137, 0.051, 12).scale(1, 1, 1.09).translate(0, 0.079, -0.011),
        0xd1cbd0,
      ),
    ]),
    1 / 3,
  );
  const packs = batch(
    mergeGeometries([
      strip(0, 0.25, -0.197, 0.315, 0.37, 0.15, 0x4d5867),
      oval(0, 0.42, -0.202, 0.158, 0.073, 0.074, 0x4d5867),
      strip(0, 0.19, -0.28, 0.244, 0.158, 0.066, 0x333945),
      strip(0, 0.267, -0.314, 0.24, 0.014, 0.02, 0xcca265),
      strip(-0.123, 0.37, 0.124, 0.04, 0.241, 0.036, 0x323c48),
      strip(0.123, 0.37, 0.124, 0.04, 0.241, 0.036, 0x323c48),
    ]),
    1 / 3,
  );
  const scarves = batch(
    mergeGeometries([
      oval(0, 0.548, 0.01, 0.174, 0.079, 0.155, 0xffffff),
      strip(0.055, 0.405, 0.15, 0.102, 0.29, 0.032, 0xffffff),
      strip(0.055, 0.298, 0.17, 0.104, 0.023, 0.01, 0xc3ced1),
    ]),
    1 / 3,
  );
  const shadows = batch(
    new THREE.PlaneGeometry(1, 1.45).rotateX(-Math.PI / 2),
    1,
    new THREE.MeshBasicMaterial({ map: shadowMap(), transparent: true, depthWrite: false }),
  );
  for (let i = 0; i < limit; i++) {
    const jacket = new THREE.Color(coats[i % coats.length]);
    const skin = new THREE.Color(complexions[i % complexions.length]);
    if (i % 3 === 0) {
      caps.setColorAt(i / 3, new THREE.Color(fabric[(i + 2) % fabric.length]));
      scarves.setColorAt(i / 3, new THREE.Color([0xfbc043, 0x4dbbb1, 0xc33836, 0xcdb196][i % 4]));
    }
    bodies.setColorAt(i, jacket);
    heads.setColorAt(i, skin);
    for (let j = 0; j < 4; j++) sleeves.setColorAt(i * 4 + j, jacket);
    for (let j = 0; j < 2; j++) hands.setColorAt(i * 2 + j, skin);
    umbrellas.setColorAt(i, new THREE.Color(fabric[i % fabric.length]));
  }

  const root = new THREE.Object3D(),
    part = new THREE.Object3D(),
    world = new THREE.Matrix4();
  const pe = part.matrix.elements;
  function place(mesh, i, x, y, z, rx = 0, ry = 0, rz = 0, length = 1) {
    if (ry === 0 && rz === 0) {
      const c = rx === 0 ? 1 : Math.cos(rx);
      const s = rx === 0 ? 0 : Math.sin(rx);
      pe[0] = 1; pe[1] = 0; pe[2] = 0; pe[3] = 0;
      pe[4] = 0; pe[5] = c * length; pe[6] = s * length; pe[7] = 0;
      pe[8] = 0; pe[9] = -s; pe[10] = c; pe[11] = 0;
      pe[12] = x; pe[13] = y; pe[14] = z; pe[15] = 1;
      mesh.setMatrixAt(i, world.multiplyMatrices(root.matrix, part.matrix));
      return;
    }
    part.position.set(x, y, z);
    part.rotation.set(rx, ry, rz, 'YXZ');
    part.scale.set(1, length, 1);
    part.updateMatrix();
    mesh.setMatrixAt(i, world.multiplyMatrices(root.matrix, part.matrix));
  }
  // Two equal links in the sagittal plane. Knees bend forward, elbows back.
  function limb(mesh, id, x, y, z, endY, endZ, length, bend) {
    const dy = endY - y,
      dz = endZ - z;
    const span = Math.hypot(dy, dz);
    const offset = (bend * Math.sqrt(Math.max(0, length * length - (span * span) / 4))) / span;
    const midY = y + dy * 0.5 + dz * offset,
      midZ = z + dz * 0.5 - dy * offset;
    const link = Math.max(length, span / 2);
    place(mesh, id * 2, x, y, z, Math.atan2(z - midZ, y - midY), 0, 0, link + 0.022);
    place(mesh, id * 2 + 1, x, midY, midZ, Math.atan2(midZ - endZ, midY - endY), 0, 0, link);
  }
  let lastT = -1;
  let lastTier = -1;
  // Startled walkers stop and look up at the hero, then step out a little faster to make up the time.
  const gaze = new Float32Array(limit); // s of staring left
  const stopped = new Float32Array(limit); // 0 walking .. 1 standing
  const behind = new Float32Array(limit); // s behind schedule
  const spots = new Float32Array(limit * 2);
  function startle(pos, radius = 12) {
    for (let i = 0; i < limit; i++) {
      const d = Math.hypot(spots[i * 2] - pos.x, spots[i * 2 + 1] - pos.z);
      if (d < radius) gaze[i] = Math.max(gaze[i], 1.7 + 0.8 * Math.abs(Math.sin(i * 5.1)));
    }
  }
  function update(t, tier, playerPos) {
    if (lastT >= 0 && tier === lastTier && playerPos) {
      const far = playerPos.x * playerPos.x + playerPos.z * playerPos.z > 10000;
      if (far && t - lastT < 0.05) return;
    }
    const dt = lastT >= 0 ? Math.min(0.1, Math.max(0, t - lastT)) : 0;
    lastT = t;
    lastTier = tier;
    const count = [48, 36, 24, 12][tier];
    for (const { mesh, perPerson } of batches) mesh.count = count * perPerson;
    for (let i = 0; i < count; i++) {
      gaze[i] = Math.max(0, gaze[i] - dt);
      stopped[i] += ((gaze[i] > 0 ? 1 : 0) - stopped[i]) * (1 - Math.exp(-dt * 7));
      if (stopped[i] < 0.002) stopped[i] = 0;
      const still = stopped[i];
      behind[i] = Math.max(0, behind[i] + dt * (still - 0.16 * (1 - still)));
      const travel = route(root, i, t - behind[i], 0.91 + (0.15 * ((i * 7) % 13)) / 12);
      spots[i * 2] = root.position.x;
      spots[i * 2 + 1] = root.position.z;
      const phase = (travel / 1.32 + i * 0.137) % 1;
      const step01 = 1 - 0.85 * still; // feet draw together as they stop
      const stride = Math.cos(phase * 2 * Math.PI) * step01;
      const hip = 0.915 - 0.052 * stride * stride;
      const sway = 0.028 * Math.sin(phase * Math.PI * 2);
      place(shadows, i, 0, 0.012, 0);
      place(bodies, i, sway, hip, 0, 0.055, 0.085 * stride);
      let look = 0.26 * Math.sin(t * 0.76 + i), nod = 0.09;
      if (still > 0 && playerPos) {
        const dx = playerPos.x - root.position.x, dz = playerPos.z - root.position.z;
        const turn = Math.atan2(dx, dz) - root.rotation.y;
        const toHero = THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -1.25, 1.25);
        const rise = Math.atan2(playerPos.y + 1.2 - 1.7, Math.hypot(dx, dz));
        look += (toHero - look) * still;
        nod += (THREE.MathUtils.clamp(-rise, -0.75, 0.3) - nod) * still;
      }
      place(heads, i, sway, hip + 0.714, 0.048, nod, look);
      const accessory = Math.floor(i / 3);
      if (i % 3 === 0) place(caps, accessory, sway, hip + 0.714, 0.048, nod, look);
      if (i % 3 === 1) place(packs, accessory, sway, hip, 0, 0.055, 0.085 * stride);
      if (i % 3 === 2) place(scarves, accessory, sway, hip, 0, 0.055, 0.085 * stride);
      for (let k = 0; k < 2; k++) {
        const side = k * 2 - 1,
          id = 2 * i + k;
        const step = (phase + 0.5 * k) % 1;
        // Foot moves backwards at ground speed for half the cycle, then lifts.
        const swing = step < 0.5 ? 0 : Math.sin((step - 0.5) * Math.PI * 2) * (1 - still);
        const foot = (step < 0.5 ? 0.33 - 1.32 * step : -0.33 + 0.66 * THREE.MathUtils.smoothstep(step, 0.5, 1)) * step01;
        const ankle = 0.102 + 0.135 * swing;
        limb(pants, id, side * 0.098, hip, 0, ankle, foot, 0.419, 1);
        place(shoes, id, side * 0.098, ankle, foot, swing * 0.24);
        const holding = k === 1;
        const x = side * 0.223 + sway;
        const handY = hip + (holding ? 0.235 : -0.068 + 0.045 * stride * stride);
        const handZ = holding ? 0.272 : 0.08 - 0.23 * stride;
        limb(sleeves, id, x, hip + 0.458, 0.018, handY, handZ, 0.284, -1);
        place(hands, id, x, handY, handZ);
        if (holding) place(umbrellas, i, x, handY, handZ, -0.163 + 0.024 * stride - 0.3 * still, 0, 0.157);
      }
    }
    for (const { mesh } of batches) mesh.instanceMatrix.needsUpdate = true;
  }
  return Object.assign(update, { startle });
}
