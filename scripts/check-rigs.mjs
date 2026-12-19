import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { animate, buildHero, MOVE } from '../src/player/hero.js';
import { createCharacterSkin } from '../src/player/characterRig.js';
import { createColliderGrid } from '../src/world/colliderGrid.js';

// Exercise GLTFLoader, skeleton retargeting and contact IK with the actual assets.
// Only image decoding and browser URL resolution are substituted.
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
globalThis.ProgressEvent ??= class extends Event {};
globalThis.Request = class extends Request {
  constructor(url, init) { super(new URL(url, 'https://local.invalid'), init); }
};
const originalFetch = fetch;
globalThis.fetch = async request => {
  const url = new URL(request.url ?? request);
  if (url.protocol === 'blob:') return originalFetch(request);
  assert.match(url.pathname, /^\/models\/\w+\.glb$/);
  return new Response(await readFile(new URL('../public' + url.pathname, import.meta.url)));
};

for (const charId of ['miles', 'gwen', 'peter', 'noir']) {
  const rig = buildHero(), root = new THREE.Group();
  root.add(rig.group);
  let skin;
  await new Promise(resolve => {
    skin = createCharacterSkin(rig, { onChange: resolve });
    skin.set(charId);
  });
  assert.equal(skin.id, charId);
  const bones = [], meshes = [];
  root.traverse(o => {
    if (o.isBone) bones.push(o);
    if (o.isSkinnedMesh) meshes.push(o);
  });
  const feet = bones.filter(b => /^(foot[LR]|LeftFoot|RightFoot|Bip001_?[LR]_?Foot)/i.test(b.name));
  assert.equal(feet.length, 2);
  for (const mesh of meshes) {
    const { position, tailoring } = mesh.geometry.attributes;
    assert.equal(tailoring.count, position.count);
    assert.ok(mesh.geometry.attributes.muscle.array.every(Number.isFinite));
    assert.ok(tailoring.array.every(Number.isFinite));
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    mesh.material.onBeforeCompile(shader);
    // An offset before skinning is amplified 100x by Peter's armature.
    const skinAt = shader.vertexShader.indexOf('#include <skinning_vertex>');
    const offsetAt = shader.vertexShader.indexOf('transformed += objectNormal');
    assert.ok(skinAt >= 0 && offsetAt > skinAt, 'apply suit relief after bone scale');
    assert.ok(shader.vertexShader.includes('length(mat3(modelMatrix) * objectNormal)'));
    assert.ok(shader.fragmentShader.includes('float relief'));
  }
  const anchors = feet.map(() => new THREE.Vector3());
  const knees = feet.map(() => new THREE.Vector3());
  const hips = new THREE.Vector3();
  const fps = 30;
  for (let i = 0; i <= 30 * fps; i++) {
    const time = i / fps;
    animate(rig, 1 / fps, { time, move: MOVE.PERCH, moveU: 0, charId, grounded: true, hSpeed: 0, tilt: 0 });
    skin.update(1 / fps);
    root.updateMatrixWorld(true);
    for (const b of bones) assert.ok(Number.isFinite(b.matrixWorld.elements[13]), charId + ' ' + b.name);
    if (time < 2) continue;
    if (time === 2) hips.copy(rig.hips.position);
    assert.ok(hips.distanceTo(rig.hips.position) < 0.025, charId + ' shifted out of crouch');
    feet.forEach((foot, j) => {
      const p = foot.getWorldPosition(new THREE.Vector3());
      const knee = foot.parent.getWorldPosition(new THREE.Vector3());
      if (time === 2) { anchors[j].copy(p); knees[j].copy(knee); }
      assert.ok(p.y > 0 && p.distanceTo(anchors[j]) < 0.02, charId + ' foot moved at ' + time);
      assert.ok(knee.distanceTo(knees[j]) < 0.06, charId + ' knee moved at ' + time);
    });
  }
  for (let i = 0; i < 120; i++) {
    const t = i / 60;
    animate(rig, 1 / 60, {
      charId, time: t, grounded: false, swinging: true, swingHand: i < 60 ? 0 : 1,
      swingAge: t, swingLatchAge: t, swingLatched: true, anchor: new THREE.Vector3(4, 14, 10),
      tension: 1, pumping: true, tilt: 0.4, hSpeed: 26, vz: 26, vy: 24 * (t - 1),
    });
    skin.update(1 / 60);
    root.updateMatrixWorld(true);
    for (const bone of bones) assert.ok(bone.matrixWorld.elements.every(Number.isFinite));
  }
  // the swinging arm runs along the web, and the fingers close toward the body, not away from it
  for (const swingHand of [0, 1]) for (const z of [12, 8, -6]) {
    const out = swingHand === 0 ? -1 : 1, anchor = new THREE.Vector3(out * 4, 14, z);
    for (let i = 0; i < 90; i++) {
      animate(rig, 1 / 60, {
        charId, time: i / 60, grounded: false, swinging: true, swingHand, swingAge: i / 60, swingLatchAge: i / 60,
        swingLatched: true, anchor, tension: 1, tilt: 0.2, hSpeed: 20, vz: 20, vy: 0,
      });
      skin.update(1 / 60);
      root.updateMatrixWorld(true);
    }
    const at = b => b.getWorldPosition(new THREE.Vector3());
    const hand = rig.gauntlets[swingHand].parent, wrist = at(hand);
    const forearm = wrist.clone().sub(at(hand.parent)).normalize();
    const off = THREE.MathUtils.radToDeg(forearm.angleTo(anchor.clone().sub(wrist)));
    assert.ok(off < 14, `${charId} hand ${swingHand} forearm ${off.toFixed(0)} deg off the web`);
    const tips = [];
    hand.traverse(b => { if (b.isBone && b !== hand && !b.children.some(c => c.isBone)) tips.push(at(b)); });
    const curl = tips.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(tips.length).sub(wrist);
    curl.addScaledVector(forearm, -curl.dot(forearm));
    assert.ok(curl.x * out < 0, `${charId} hand ${swingHand} palm faces away from the body`);
  }
  // ... and is twisted the same for the same web, whatever the arm was doing before it
  for (const swingHand of [0, 1]) for (const [x, z] of [[0, 0], [5, 8], [-5, 0], [5, -8]]) {
    const hand = rig.gauntlets[swingHand].parent, poses = [];
    for (const before of [
      { swinging: false, vy: -20 }, { swinging: false, vy: 8 },
      { swinging: true, swingHand: 1 - swingHand, anchor: new THREE.Vector3(-x, 20, 12), swingLatched: true, swingAge: 1, swingLatchAge: 1, tension: 1 },
    ]) {
      for (let i = 0; i < 130; i++) {
        const t = (i - 40) / 60;
        animate(rig, 1 / 60, {
          charId, time: i / 60, grounded: false, tilt: 0, hSpeed: 20, vz: 20, vy: 0,
          ...(i < 40 ? before : { swinging: true, swingHand, anchor: new THREE.Vector3(x, 14, z), swingAge: t, swingLatchAge: t, swingLatched: true, tension: 1 }),
        });
        skin.update(1 / 60);
        root.updateMatrixWorld(true);
      }
      poses.push([hand.parent.parent, hand.parent].map(b => b.getWorldQuaternion(new THREE.Quaternion())));
    }
    for (const pose of poses) pose.forEach((q, j) => {
      const off = THREE.MathUtils.radToDeg(q.angleTo(poses[0][j]));
      assert.ok(off < 25, `${charId} hand ${swingHand} ${j ? 'forearm' : 'upper arm'} ${off.toFixed(0)} deg round from the same swing`);
    });
  }
  if (charId === 'noir') coatOnParapets(rig, root, skin, meshes);
  skin.dispose();
  console.log('ok  ' + charId + ' stable 30s ledge idle, swing and suit attributes');
}

// Perched on a parapet, or where two meet on any corner of a roof, the coat stays out of the stone.
function coatOnParapets(rig, root, skin, meshes) {
  const edge = 0.2, wide = 0.4, high = 0.9, p = new THREE.Vector3();
  const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
  const coat = meshes.flatMap(mesh => {
    const { skinIndex: J, skinWeight: W, position } = mesh.geometry.attributes, at = [];
    for (let i = 0; i < position.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (mesh.skeleton.bones[J.getComponent(i, k)].name.startsWith('coat')) w += W.getComponent(i, k);
      if (w > 0.9) at.push(i);
    }
    return at.length ? [{ mesh, at }] : [];
  });
  assert.ok(coat.length, 'noir has a coat');
  for (const [x, z] of [[0, 1], [1, 1], [1, -1], [-1, -1], [-1, 1]]) {
    // the rims of a roof whose edges are 0.2 m out from the hero toward x and z, butted together like city.js has them
    const span = (s, from, to) => (s < 0 ? [-to, -from] : [from, to]);
    const [x0, x1] = x ? span(x, -8, edge) : [-8, 8], [z0, z1] = span(z, edge - wide, edge);
    const rims = [box(x0, -high, z0, x1, 0, z1)];
    if (x) {
      const [a0, a1] = span(x, edge - wide, edge), [b0, b1] = span(z, -8, edge - wide);
      rims.push(box(a0, -high, b0, a1, 0, b1));
    }
    const grid = createColliderGrid(rims), yaw = Math.atan2(x, z);
    let worst = 0;
    for (let i = 0; i < 420; i++) {
      rig.group.rotation.y = yaw;
      animate(rig, 1 / 60, { charId: 'noir', time: i / 60, yaw, grid, grounded: true, hSpeed: 0, tilt: 0, ...(i < 60 ? {} : { move: MOVE.PERCH, moveU: 0 }) });
      skin.update(1 / 60);
      root.updateMatrixWorld(true);
      if (i < 180 || i % 20) continue;
      for (const { mesh, at } of coat) for (const v of at) {
        mesh.localToWorld(mesh.getVertexPosition(v, p));
        for (const { min, max } of rims) worst = Math.max(worst, Math.min(p.x - min.x, max.x - p.x, p.z - min.z, max.z - p.z, max.y - p.y));
      }
    }
    assert.equal(rig.contact.lip.corner, x !== 0);
    console.log(`    coat in the parapet toward ${x},${z}: ${(worst * 100).toFixed(1)} cm`);
    assert.ok(worst < (x ? 0.03 : 0.08), `noir's coat is ${(worst * 100).toFixed(1)} cm into the parapet toward ${x},${z}`);
  }
}
