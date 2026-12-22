// Sweep every hero through the poses that load the arms and hold each joint to what an arm can do.
// Usage: node scripts/check-limits.mjs [--table] [hero]
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { animate, BAR_RADIUS, BAR_SWEEP, buildHero, MOVE } from '../src/player/hero.js';
import { createCharacterSkin } from '../src/player/characterRig.js';
import { HANG_DROP } from '../src/player/heliRide.js';
import { createColliderGrid } from '../src/world/colliderGrid.js';
import { GRIP_RADIUS, HELI_SPOTS } from '../src/world/config.js';
import { LIMITS, measureArm } from '../src/player/armJoints.js';
import { VAULTS, VAULT_IDS, vaultCode } from '../src/player/vaultTricks.js';

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
globalThis.ProgressEvent ??= class extends Event {};
globalThis.Request = class extends Request {
  constructor(url, init) { super(new URL(url, 'https://local.invalid'), init); }
};
const originalFetch = fetch;
globalThis.fetch = async (request) => {
  const url = new URL(request.url ?? request);
  if (url.protocol === 'blob:') return originalFetch(request);
  return new Response(await readFile(new URL('../public' + url.pathname, import.meta.url)));
};

const table = process.argv.includes('--table');
const only = process.argv.slice(2).find((a) => !a.startsWith('--'));
const deg = (r) => r * 180 / Math.PI;
const wall = createColliderGrid([new THREE.Box3(new THREE.Vector3(-90, -90, 0.4), new THREE.Vector3(90, 190, 10))]);
const spire = { raycast: () => null, spires: [{ x: 0, y: 0, z: 0, radius: 0.19, orbY: -0.165, orbR: 0.19 }] };
const DT = 1 / 60;

// name -> { frames, from: first frame held to the limits, step(i): animate state, and root velocity }
const crawl = (side, up, roll = 0) => ({
  frames: 360, from: 60, vel: [side, up],
  at: () => ({ grid: wall, grounded: false, climbing: true, wallYaw: 0, climbSide: side, climbVel: up, climbRoll: roll }),
});
const swing = (hand, x, z, extra = {}) => ({
  frames: 150, from: 40,
  at: (i) => ({
    grounded: false, swinging: true, swingHand: hand, swingAge: i * DT, swingLatchAge: i * DT, swingLatched: true,
    anchor: new THREE.Vector3(x, 14, z), tension: 1, pumping: true, tilt: 0.2, hSpeed: 22, vz: 22, vy: 0, ...extra,
  }),
});
const still = (state, from = 90) => ({ frames: 240, from, at: () => state });
// Street holds: the body travels round the grip exactly as streetTraversal.js moves it.
const street = (move, grip, frames, place = null) => ({
  frames: 30 + frames, from: 30, ground: true, place: place && ((i, root) => place(Math.max(0, i - 30) / frames, root, grip)),
  at: (i) => ({ grounded: false, move, moveU: Math.max(0, i - 30) / frames, street: { grip, weight: Math.min(1, i / 8) } }),
});
const spin = (way) => ({
  ...street(MOVE.BAR, new THREE.Vector3(0, 5.5, 0), 55, (u, root, grip) => {
    const a = u * BAR_SWEEP;
    root.position.set(0, grip.y - 1 - BAR_RADIUS * Math.cos(a), way * BAR_RADIUS * Math.sin(a));
    root.rotation.y = way > 0 ? 0 : Math.PI;
  }),
});
// the vertices that follow a hand or its fingers most
const skinAt = new THREE.Vector3(), handSkins = new Map();
function handSkin(root, arm) {
  if (handSkins.has(arm)) return handSkins.get(arm);
  const found = [];
  root.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    for (let o = mesh; o; o = o.parent) if (!o.visible) return;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    for (let v = 0; v < skinIndex.count; v++) {
      let bone = 0, most = -1;
      for (let k = 0; k < 4; k++) if (skinWeight.getComponent(v, k) > most) { most = skinWeight.getComponent(v, k); bone = skinIndex.getComponent(v, k); }
      for (let b = mesh.skeleton.bones[bone]; b; b = b.parent) if (b === arm.end) { found.push([mesh, v]); break; }
    }
  });
  handSkins.set(arm, found);
  return found;
}
const POSES = {
  'bar spin': spin(1), 'bar spin back': spin(-1),
  'pole left': street(MOVE.POLE_L, new THREE.Vector3(-0.88, 1.73, 0), 30), 'pole right': street(MOVE.POLE_R, new THREE.Vector3(0.88, 1.73, 0), 30),
  // long enough for everything a hero does with a long hang (barHang.js)
  'helicopter hang': {
    frames: 60 * 45, from: 60,
    at: (i) => ({ grounded: false, hSpeed: 12, vz: 12, move: MOVE.SKID, street: { grip: new THREE.Vector3(0, 50 + HANG_DROP, 0), weight: Math.min(1, i / 17) } }),
  },
  // the bars with a style of their own; the sides are mirror images
  ...Object.fromEntries([1, 2, 3, 4].map((k) => [`helicopter ${HELI_SPOTS[k].name}`, {
    frames: 60 * 40, from: 60,
    at: (i) => ({ grounded: false, hSpeed: 12, vz: 12, move: MOVE.SKID, street: { spot: HELI_SPOTS[k], grip: new THREE.Vector3(0, 50 + HANG_DROP, 0), weight: Math.min(1, i / 17) } }),
  }])),
  vault: {
    frames: 60, from: 30, ground: true,
    place(i, root) {
      const t = Math.max(0, i - 30) * DT;
      root.position.set(0, 0.95 * Math.sin(Math.min(1, t / 0.18) * Math.PI / 2) + 0.16 * Math.sin(Math.PI * t * 2), 9 * t - 2.65);
    },
    at(i) {
      const t = Math.max(0, i - 30) * DT, near = Math.abs(9 * t - 2.65);
      return { grounded: i < 30, hSpeed: 9, move: i < 30 ? 0 : MOVE.VAULT, moveU: t * 2, street: { grip: new THREE.Vector3(0, 0.95, 0), weight: i < 30 ? 0 : 1 - THREE.MathUtils.smoothstep(near, 0.18, 0.85) } };
    },
  },
  // every trick from car to car, from one push to the next
  ...Object.fromEntries(VAULT_IDS.filter((id) => id !== 'speed').map((id) => [`car ${id}`, {
    frames: 80, from: 30, ground: true,
    at(i) {
      const u = Math.max(0, i - 30) / 50, v = VAULTS[id];
      const near = Math.abs(u - v.touch) * 8;
      const grips = [-0.2, 0.2].map((x) => new THREE.Vector3(x, 0, (v.touch - u) * 8));
      return { grounded: i < 30, hSpeed: 13, vz: 13, move: i < 30 ? 0 : MOVE.VAULT, moveU: u, vault: vaultCode(id),
        street: { grip: grips[0], grips, hands: v.hands, weight: i < 30 || !v.hands ? 0 : 1 - THREE.MathUtils.smoothstep(near, 0.4, 0.9) } };
    },
  }])),
  'crawl up': crawl(0, 3), 'crawl sprint': crawl(0, 4.8), 'crawl down': crawl(0, -3),
  // the head faces the way it crawls, so every direction is a forward crawl
  'crawl right': crawl(3, 0, -Math.PI / 2), 'crawl left': crawl(-3, 0, Math.PI / 2), 'crawl head down': crawl(0, -3, Math.PI),
  'crawl up-right': crawl(2.1, 2.1, -Math.PI / 4), 'crawl up-left': crawl(-2.1, 2.1, Math.PI / 4),
  'crawl down-right': crawl(2.1, -2.1, -Math.PI * 0.75), 'crawl down-left': crawl(-2.1, -2.1, Math.PI * 0.75),
  // stopping part-way through a stride keeps whatever holds the hands had
  ...Object.fromEntries([0, 5, 10, 15, 20, 25, 30, 35].map((k) => [`crawl stop ${k}`, {
    frames: 420, from: 60, vel: [0, 3], until: 100 + k,
    at: (i) => ({ grid: wall, grounded: false, climbing: true, wallYaw: 0, climbSide: 0, climbVel: i < 100 + k ? 3 : 0 }),
  }])),
  'swing left ahead': swing(1, 0, 8), 'swing left above': swing(1, 2, 2), 'swing left behind': swing(1, 4, -8),
  'swing right ahead': swing(0, 0, 8), 'swing right above': swing(0, -2, 2), 'swing right behind': swing(0, -4, -8),
  zip: { frames: 120, from: 30, at: (i) => ({ grounded: false, swinging: true, zipping: true, zipLatched: true, zipLatchAge: i * DT, swingLatched: true, swingHand: 1, swingAge: i * DT, swingLatchAge: i * DT, anchor: new THREE.Vector3(0, 8, 14), tension: 1, hSpeed: 30, vz: 30, vy: 6 }) },
  'spire perch': still({ grid: spire, grounded: true, move: MOVE.PERCH, moveU: 0 }),
  stand: still({ grounded: true }), run: still({ grounded: true, hSpeed: 9 }), sprint: still({ grounded: true, hSpeed: 14, sprint: true }),
  fall: still({ grounded: false, vy: -12 }), dive: still({ grounded: false, diving: true, tilt: 1.9, vy: -24 }),
};

const failures = [];
for (const id of ['miles', 'gwen', 'peter', 'noir']) {
  if (only && id !== only) continue;
  for (const [name, pose] of Object.entries(POSES)) {
    const rig = buildHero(), root = new THREE.Group();
    root.add(rig.group);
    const skin = createCharacterSkin(rig);
    await skin.set(id);
    assert.equal(skin.arms.length, 2, id + ' has no twist bones');
    const worst = { extension: 0, flexion: 0, deviation: 0, elbow: 0, forearm: 0, shoulder: 0 }, when = {};
    const m = {};
    const acts = new Set();
    let loose = 0, sunk = 0;
    let pop = 0, last = [null, null], skate = 0, planted = 0, held = [null, null];
    root.position.y = 50;
    if (pose.ground || pose.at(0).move === MOVE.PERCH || pose.at(0).grounded) root.position.y = 0;
    for (let i = 0; i < pose.frames; i++) {
      if (pose.vel && i < (pose.until ?? Infinity)) { root.position.x += pose.vel[0] * DT; root.position.y += pose.vel[1] * DT; }
      pose.place?.(i, root);
      const state = pose.at(i);
      if (state.anchor) state.anchor.add(root.position);
      animate(rig, DT, { charId: id, time: i * DT, tilt: 0, hSpeed: 0, ...state });
      skin.update(DT);
      root.updateMatrixWorld(true);
      if (i < pose.from) continue;
      skin.arms.forEach((arm, j) => {
        measureArm(arm, m);
        const now = { extension: m.extension, flexion: -m.extension, deviation: Math.abs(m.deviation), elbow: m.elbow, forearm: Math.abs(m.forearm), shoulder: Math.abs(m.shoulder) };
        for (const k in now) if (now[k] > worst[k]) { worst[k] = now[k]; when[k] = `${j ? 'left' : 'right'}@${i}`; }
        const elbow = arm.lower.getWorldPosition(new THREE.Vector3()).sub(root.position);
        if (last[j]) pop = Math.max(pop, elbow.distanceTo(last[j]));
        last[j] = elbow;
        if (state.move === MOVE.SKID) { // every finger round the bar unless that hand has let go
          acts.add(rig._bar.act);
          const { grip } = state.street;
          const bones = arm.hand.joints.filter((b) => b.finger >= 0 && b.i === 1).map((b) => b.bone.getWorldPosition(new THREE.Vector3()).sub(grip));
          if (rig._bar.arms[j].hold === 1 && i % 20 === 0) {
            for (const [mesh, v] of handSkin(root, arm)) {
              mesh.localToWorld(mesh.getVertexPosition(v, skinAt)).sub(grip);
              sunk = Math.max(sunk, GRIP_RADIUS - Math.hypot(skinAt.y, skinAt.z));
            }
          }
          if (rig._bar.arms[j].hold === 1) for (const b of bones) loose = Math.max(loose, Math.hypot(b.y, b.z) - GRIP_RADIUS, b.z * 0.5 - b.y);
        }
        if (state.move === MOVE.BAR && i >= 40) { // hanging with the palms forward: elbows out to the sides, in the skin as well as the bone
          const turn = rig.group.getWorldQuaternion(new THREE.Quaternion()).invert();
          const along = arm.lower.getWorldPosition(new THREE.Vector3()).sub(arm.upper.getWorldPosition(new THREE.Vector3())).normalize();
          const tip = arm.upperAxis.clone().applyQuaternion(arm.upper.getWorldQuaternion(new THREE.Quaternion())).cross(along).normalize().applyQuaternion(turn);
          assert(tip.x * (j ? 1 : -1) > 0.9, `${id} ${name}: ${j ? 'left' : 'right'} elbow points ${tip.toArray().map((v) => v.toFixed(2))} at frame ${i}`);
        }
        // a planted palm stays where it took hold
        const limb = state.climbing && rig.gait.limbs[j];
        if (limb && limb.lift === 0) {
          const palm = arm.end.getWorldPosition(new THREE.Vector3())
            .addScaledVector(arm.hand.along.clone().applyQuaternion(arm.end.getWorldQuaternion(new THREE.Quaternion())), arm.palmLen);
          if (held[j]) { skate += palm.distanceTo(held[j]); planted += DT; }
          held[j] = palm;
        } else held[j] = null;
      });
    }
    skin.dispose();
    if (name === 'helicopter hang') {
      assert(acts.size >= 5, `${id} only does ${[...acts]} on the helicopter`);
      if (table) console.log(`${id} fingers at most ${(loose * 100).toFixed(1)} cm off the bar`);
      if (table) console.log(`${id} skin at most ${(sunk * 1000).toFixed(1)} mm inside the bar`);
      assert(sunk < 0.008, `${id}: a hand sinks ${(sunk * 1000).toFixed(1)} mm into the helicopter's bar`);
      assert(loose < 0.035, `${id}: a finger is ${(loose * 100).toFixed(1)} cm off the helicopter's bar`);
    }
    const over = Object.keys(worst).filter((k) => worst[k] > LIMITS[k] + 0.02);
    if (table) console.log(`${id.padEnd(6)}${name.padEnd(20)}${Object.entries(worst).map(([k, v]) => `${k.slice(0, 4)} ${deg(v).toFixed(0).padStart(4)}${over.includes(k) ? '*' : ' '}`).join('  ')}  elbow step ${(pop * 100).toFixed(0)} cm  palm slide ${(skate / (planted || 1)).toFixed(2)} m/s`);
    for (const k of over) failures.push(`${id} ${name}: ${k} ${deg(worst[k]).toFixed(0)} of ${deg(LIMITS[k]).toFixed(0)} deg (${when[k]})`);
  }
}
if (failures.length && !table) for (const f of failures) console.log('FAIL', f);
console.log(failures.length ? `${failures.length} joint(s) past their limit` : 'ok  every arm stays within its joints');
process.exitCode = failures.length ? 1 : 0;
