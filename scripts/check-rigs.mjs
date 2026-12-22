import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { animate, buildHero, MOVE, BAR_RADIUS, BAR_SWEEP } from '../src/player/hero.js';
import { getAttack } from '../src/player/attackData.js';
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

// Usage: npm run check:rigs [-- miles,gwen]
for (const charId of process.argv[2]?.split(',') ?? ['miles', 'gwen', 'peter', 'noir', 'prowler']) {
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
  const compression = meshes.map(m => m.geometry.attributes.linearSkin.array);
  assert(compression.some(a => a.some(w => w > 0.5)), charId + ' missing linear skinning at the folds');
  assert(compression.every(a => a.every(w => w >= 0 && w <= 1)), charId + ' invalid blend');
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
  // hands hang on from the forearm, the same on both sides, and every finger bends in three places
  for (let i = 0; i < 60; i++) {
    animate(rig, 1 / 60, { time: i / 60, charId, grounded: true, hSpeed: 0, tilt: 0 });
    skin.update(1 / 60);
    root.updateMatrixWorld(true);
  }
  for (const { hand, lower, end } of skin.arms) {
    for (const finger of [-1, 0, 1, 2, 3]) assert.equal(hand.joints.filter(j => j.finger === finger).length, 3, `${charId} finger ${finger} joints`);
    const at = b => b.getWorldPosition(new THREE.Vector3()), knuckle = hand.joints.find(j => j.finger === 1 && j.i === 0).bone;
    const bend = THREE.MathUtils.radToDeg(at(end).sub(at(lower)).angleTo(at(knuckle).sub(at(end))));
    assert.ok(bend < 30, `${charId} wrist bent ${bend.toFixed(0)} deg at rest`);
  }
  if (charId === 'gwen') { // a dancer's feet: pointed through to the toes in the air, flat again on the ground
    const at = b => b.getWorldPosition(new THREE.Vector3());
    const toes = feet.map(f => f.children.find(b => /Toe0/.test(b.name))), rest = toes.map(b => b.quaternion.clone());
    const pose = (state, seconds) => {
      for (let i = 0; i < seconds * 60; i++) {
        animate(rig, 1 / 60, { time: i / 60, charId, hSpeed: 0, tilt: 0, ...state });
        skin.update(1 / 60);
        root.updateMatrixWorld(true);
      }
    };
    pose({ grounded: false, vy: -25, hSpeed: 12, vz: 12 }, 2);
    feet.forEach((foot, i) => {
      const bend = at(foot).sub(at(foot.parent)).angleTo(at(toes[i]).sub(at(foot)));
      assert.ok(bend < 0.35, `gwen foot ${i} not pointed in the air: ${bend.toFixed(2)} rad`);
      assert.ok(toes[i].quaternion.angleTo(rest[i]) > 0.2, `gwen toes ${i} stiff in the air`);
    });
    pose({ grounded: true }, 2);
    toes.forEach((toe, i) => assert.ok(toe.quaternion.angleTo(rest[i]) < 0.1, `gwen toes ${i} still curled on the ground`));
  }
  // Actual skinned contact, including the facade clearance pass. The driver
  // root alone can be in the correct place while the model floats in front.
  {
    const seat = new THREE.Box3(new THREE.Vector3(-2.7, 0, -1.335), new THREE.Vector3(2.7, .55, -.585));
    seat.pewSeat = true;
    const back = new THREE.Box3(new THREE.Vector3(-2.7, .52, -1.37), new THREE.Vector3(2.7, 1.18, -1.19));
    const grid = createColliderGrid([seat, back]);
    for (let i = 0; i < 120; i++) {
      animate(rig, 1/60, { time: i/60, charId, grounded: true, hSpeed: 0, tilt: 0, move: MOVE.REFLECT, grid });
      skin.update(1/60);
      root.updateMatrixWorld(true);
    }
    const v = new THREE.Vector3();
    const contact = () => {
    let thigh = Infinity, sole = Infinity;
    for (const mesh of meshes) {
      const { position, skinIndex } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        mesh.localToWorld(mesh.getVertexPosition(i, v));
        const bone = mesh.skeleton.bones[skinIndex.getX(i)].name;
        if (/thigh|upleg/i.test(bone) && v.z < seat.max.z && v.z > seat.min.z && Math.abs(v.x) < .19)
          thigh = Math.min(thigh, v.y);
        if (/foot|toe/i.test(bone)) sole = Math.min(sole, v.y);
      }
    }
      return { thigh, sole };
    };
    const { thigh, sole } = contact();
    assert(Math.abs(thigh - seat.max.y) < .025, charId + ' seat contact ' + thigh);
    assert(Math.abs(sole) < .025, charId + ' seated sole height ' + sole);
    const cloth = () => { // how far any of the coat or cape is inside the bench, or hangs down in front of it
      let deep = 0;
      for (const mesh of meshes) {
        const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
        for (let i = 0; i < position.count; i++) {
          if (!/^coat|cape/i.test(mesh.skeleton.bones[skinIndex.getX(i)].name) || skinWeight.getX(i) < .6) continue;
          mesh.localToWorld(mesh.getVertexPosition(i, v));
          if (v.z > seat.min.z) deep = Math.max(deep, seat.max.y - v.y);
        }
      }
      return deep;
    };
    // A long sit: he stays on the bench through every idle act, and no hand jumps
    const acts = new Set(), hands = skin.arms.map(() => new THREE.Vector3());
    for (let i = 120; i < 60 * 62; i++) {
      animate(rig, 1/60, { time: i/60, charId, grounded: true, hSpeed: 0, tilt: 0, move: MOVE.REFLECT, grid });
      skin.update(1/60);
      root.updateMatrixWorld(true);
      acts.add(rig._sit.act);
      skin.arms.forEach(({ end }, k) => {
        end.getWorldPosition(v);
        if (i > 120) assert(v.distanceTo(hands[k]) < .07, `${charId} hand ${k} jumps ${v.distanceTo(hands[k])} m in ${rig._sit.act}`);
        hands[k].copy(v);
      });
      if (i % 60) continue;
      assert(cloth() < .06, `${charId} coat through the bench in ${rig._sit.act}: ${cloth()}`);
      const now = contact();
      assert(Math.abs(now.thigh - seat.max.y) < .07, `${charId} off the seat in ${rig._sit.act}: ${now.thigh}`);
      assert(Math.abs(now.sole) < .025, `${charId} feet off the floor in ${rig._sit.act}: ${now.sole}`);
    }
    assert(acts.size >= 5, charId + ' sat still: ' + [...acts]);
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
  checkPerchMesh(charId, rig, meshes, feet);
  checkSpirePerch(charId, rig, root, skin, meshes, feet);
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
  if (charId === 'noir') checkCoat(rig, root, skin, meshes);
  for (const rate of [30, 60, 144]) checkTransitions(rig, root, skin, feet, charId, rate);
  checkWallMesh(charId, rig, root, skin, meshes, feet);
  checkCrawlWrists(charId, rig, root, skin);
  skin.dispose();
  console.log('ok  ' + charId + ' stable 30s ledge idle, swing and suit attributes');
}

// Check the skinned coat against rooftop edges and moving legs.
function checkCoat(rig, root, skin, meshes) {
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
  // his boots, and the coat's triangles, to see whether a heel stands out through it
  const { mesh: body, at: cloth } = coat[0], { skinIndex, skinWeight, position } = body.geometry.attributes;
  const index = body.geometry.index, isCloth = new Set(cloth), tris = [], boots = [];
  for (let t = 0; t < index.count; t += 3) {
    const tri = [0, 1, 2].map(k => index.getX(t + k));
    if (tri.every(v => isCloth.has(v))) tris.push(tri);
  }
  const ankles = ['L', 'R'].map(s => ['shin', 'foot'].map(n => body.skeleton.bones.find(b => b.name === n + s)));
  for (let i = 0; i < position.count; i += 4) {
    ankles.forEach((leg, side) => {
      let w = 0;
      for (let k = 0; k < 4; k++) if (leg.includes(body.skeleton.bones[skinIndex.getComponent(i, k)])) w += skinWeight.getComponent(i, k);
      if (w > 0.9) boots.push([i, side]);
    });
  }
  assert.ok(tris.length && boots.length, 'noir has boots under his coat');
  const place = v => body.localToWorld(body.getVertexPosition(v, new THREE.Vector3()));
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
    assert.ok(worst < 0.03, `noir's coat is ${(worst * 100).toFixed(1)} cm into the parapet toward ${x},${z}`);
    const at = new Map(cloth.map(v => [v, place(v)])), ray = new THREE.Ray(), hit = new THREE.Vector3();
    const from = ankles.map(([shin, foot]) => shin.getWorldPosition(new THREE.Vector3()).lerp(foot.getWorldPosition(p), 0.85));
    let out = 0;
    for (const [v, side] of boots) {
      const to = place(v), reach = to.distanceTo(from[side]);
      ray.set(from[side], to.sub(from[side]).normalize());
      for (const [a, b, c] of tris) if (ray.intersectTriangle(at.get(a), at.get(b), at.get(c), false, hit)) out = Math.max(out, reach - hit.distanceTo(from[side]));
    }
    console.log(`    boots through the coat toward ${x},${z}: ${(out * 100).toFixed(1)} cm`);
    assert.ok(out < 0.02, `noir's boots are ${(out * 100).toFixed(1)} cm through his coat toward ${x},${z}`);
  }

  // Move the actual root. Posing in place misses the extra frame of travel
  // that used to fold the coat through the legs at low refresh rates.
  const vertices = new Map(cloth.map(v => [v, new THREE.Vector3()]));
  const panels = tris.map(([a, b, c]) => new THREE.Triangle(vertices.get(a), vertices.get(b), vertices.get(c)));
  const closest = new THREE.Vector3(), point = new THREE.Vector3();
  const origin = root.position.clone();
  rig.group.rotation.y = 0;
  for (const fps of [30, 60, 120]) {
    const dt = 1 / fps;
    root.position.copy(origin);
    let time = 0, clearance = Infinity, tilt = 0.72, vy = -42, hSpeed = 18;
    for (const [pitch, vertical, speed, diving, spread] of [[0.72, -42, 18, false, 0], [2.35, -55, 20, true, 0], [1.1, -29, 12, false, 1]]) {
      for (let i = 0; i < fps; i++) {
        tilt = THREE.MathUtils.damp(tilt, pitch, 10, dt);
        vy = THREE.MathUtils.damp(vy, vertical, 6, dt);
        hSpeed = THREE.MathUtils.damp(hSpeed, speed, 6, dt);
        root.position.y += vy * dt;
        root.position.z += hSpeed * dt;
        time += dt;
        animate(rig, dt, { charId: 'noir', time, grounded: false, tilt, vy, hSpeed, vz: hSpeed, diving, spread, yaw: 0 });
        skin.update(dt);
        root.updateMatrixWorld(true);
        if (time < 0.4 || i % (fps / 30)) continue;
        for (const [v, at] of vertices) body.localToWorld(body.getVertexPosition(v, at));
        for (const [shin, foot] of ankles) {
          const knee = shin.getWorldPosition(p), ankle = foot.getWorldPosition(new THREE.Vector3());
          for (const t of [0, 0.25, 0.5, 0.75, 1]) {
            point.lerpVectors(knee, ankle, t);
            for (const panel of panels) clearance = Math.min(clearance, panel.closestPointToPoint(point, closest).distanceTo(point));
          }
        }
      }
    }
    console.log(`    coat clearance from shin axis at ${fps} fps: ${(clearance * 100).toFixed(1)} cm`);
    assert.ok(clearance > 0.08, `coat crosses a lower leg at ${fps} fps`);
  }
  // Near the belt the coat blends into the spine, and a thigh can
  // poke through the opening without ever approaching a shin.
  const trouser = new Set(), skirt = new Set(), points = new Map();
  for (let v = 0; v < position.count; v++) {
    const name = body.skeleton.bones[skinIndex.getX(v)].name;
    if (name.startsWith('coat') && position.getY(v) > 2) skirt.add(v);
    else if (/^thigh[LR]$/.test(name) && position.getY(v) > 2.4) trouser.add(v);
    else continue;
    points.set(v, new THREE.Vector3());
  }
  const edges = [], folds = [];
  for (let t = 0; t < index.count; t += 3) {
    const tri = [0, 1, 2].map(k => index.getX(t + k));
    if (tri.every(v => skirt.has(v))) folds.push(new THREE.Triangle(...tri.map(v => points.get(v))));
    tri.forEach((a, k) => {
      const b = tri[(k + 1) % 3];
      if (trouser.has(a) && trouser.has(b)) edges.push([points.get(a), points.get(b)]);
    });
  }
  assert.ok(edges.length && folds.length);
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  for (const swingHand of [0, 1]) {
    const anchor = new THREE.Vector3(swingHand ? 3 : -3, 33, 0);
    for (let i = 0; i < 120; i++) {
      const time = i / 60, angle = time - 1, hSpeed = 32 * Math.cos(angle);
      root.position.set(0, 32 - hSpeed, 32 * Math.sin(angle));
      animate(rig, 1 / 60, {
        charId: 'noir', time, grounded: false, yaw: 0, tilt: -0.85 * angle, hSpeed, vz: hSpeed, vy: 32 * Math.sin(angle),
        swinging: true, swingHand, anchor, swingAge: time, swingLatchAge: time, swingLatched: true, tension: 1,
      });
      skin.update(1 / 60);
      root.updateMatrixWorld(true);
      if (i % 10 !== 9) continue;
      for (const [v, at] of points) body.localToWorld(body.getVertexPosition(v, at));
      for (const [a, b] of edges) {
        const length = a.distanceToSquared(b);
        ray.set(a, point.subVectors(b, a).normalize());
        for (const fold of folds) if (ray.intersectTriangle(fold.a, fold.b, fold.c, false, hit) && a.distanceToSquared(hit) < length) {
          assert.fail(`thigh through coat on swing hand ${swingHand}, frame ${i}`);
        }
      }
    }
  }
  console.log('    upper thighs clear the coat on both swing hands');
  root.position.copy(origin);

  // Swing after swing, kicking each leg up behind him: the coat lies over a raised leg, never in front of it.
  // Counted on the skin itself, knee to toe, because a boot can go through where the bone does not.
  const lower = [];
  for (let t = 0; t < index.count; t += 6) {
    const pair = [index.getX(t), index.getX(t + 1)];
    if (pair.every(v => ankles.flat().includes(body.skeleton.bones[skinIndex.getX(v)]) && skinWeight.getX(v) > 0.9)) lower.push(pair.map(() => new THREE.Vector3()).concat(pair));
  }
  const bounds = new THREE.Box3();
  for (const fps of [30, 60, 120]) {
    let worst = 0, time = 0;
    for (let turn = 0; turn < 8; turn++) {
      const swingHand = turn % 2, anchor = new THREE.Vector3();
      for (let i = 0; i < 1.4 * fps; i++) {
        const age = i / fps, on = age < 0.75, u = on ? age / 0.75 : (age - 0.75) / 0.65, vy = on ? -20 + 36 * u : 16 - 30 * u;
        time += 1 / fps;
        root.position.y += vy / fps;
        root.position.z += 24 / fps;
        if (i === 0) anchor.set(swingHand ? 4 : -4, root.position.y + 12, root.position.z + 12);
        animate(rig, 1 / fps, {
          charId: 'noir', time, grounded: false, yaw: 0, tilt: on ? 0.8 - 1.2 * u : -0.3, hSpeed: 24, vz: 24, vy, swinging: on, swingHand, anchor: on ? anchor : null,
          swingAge: age, swingLatchAge: age, swingLatched: true, swingVariant: turn % 3, tension: on ? 0.8 : 0,
        });
        skin.update(1 / fps);
        root.updateMatrixWorld(true);
        if (i % (fps / 15)) continue;
        for (const [v, at] of vertices) body.localToWorld(body.getVertexPosition(v, at));
        bounds.setFromPoints([...vertices.values()]);
        let through = 0;
        for (const [a, b, v, w] of lower) {
          body.localToWorld(body.getVertexPosition(v, a));
          body.localToWorld(body.getVertexPosition(w, b));
          if (!bounds.containsPoint(a)) continue;
          const length = a.distanceTo(b);
          ray.set(a, point.subVectors(b, a).normalize());
          if (panels.some((f) => ray.intersectTriangle(f.a, f.b, f.c, false, hit) && hit.distanceTo(a) < length)) through++;
        }
        worst = Math.max(worst, through);
      }
    }
    console.log(`    leg edges through the coat over eight swings at ${fps} fps: ${worst} of ${lower.length}`);
    assert.ok(worst <= 6, `a leg goes through the coat at ${fps} fps`);
  }
  root.position.copy(origin);
}

// Check the actual skin after contact solving, including the frames before a
// grip settles. The procedural pose alone cannot detect a flipped IK elbow.
function checkTransitions(rig, root, skin, feet, charId, fps) {
  const joints = [...feet, ...rig.gauntlets.map(g => g.parent)]
    .flatMap(end => [end, end.parent, end.parent.parent]);
  const previous = joints.map(bone => bone.quaternion.clone());
  const dt = 1 / fps;
  let time = 0;
  function play(name, seconds, state) {
    for (let i = 0; i < Math.ceil(seconds * fps); i++) {
      time += dt;
      const frame = state(i * dt);
      if (name === 'run') root.position.z += 12 * dt;
      animate(rig, dt, { charId, time, tilt: 0, hSpeed: 12, vz: 12, vy: 0,
        sprint: true, grounded: false, ...frame });
      skin.update(dt);
      root.updateMatrixWorld(true);
      if (name === 'bar spin') {
        for (const hand of rig.gauntlets) {
          const wrist = hand.parent.getWorldPosition(new THREE.Vector3());
          const gap = Math.hypot(wrist.y - frame.street.grip.y, wrist.z - frame.street.grip.z);
          assert(gap < 0.3, charId + ' bar wrist distance ' + gap);
        }
      }
      joints.forEach((bone, j) => {
        const turn = previous[j].angleTo(bone.quaternion);
        assert.ok(turn <= 25 * dt, `${charId} ${name} at ${fps} fps frame ${i}: ${bone.name} turned ${turn} rad`);
        previous[j].copy(bone.quaternion);
      });
    }
  }
  rig.group.rotation.y = 0; // the parapet check leaves the hero facing a corner, which no bar is caught from
  play('run', 1.3, () => ({ grounded: true }));
  for (const move of [MOVE.VAULT, MOVE.POLE_L, MOVE.POLE_R, MOVE.BAR]) {
    const grip = root.position.clone();
    grip.y = move === MOVE.BAR ? 2.05 : move === MOVE.VAULT ? 0.1 : 1.65;
    grip.x = move === MOVE.POLE_L ? -0.88 : move === MOVE.POLE_R ? 0.88 : 0;
    if (move === MOVE.BAR) {
      play('bar reach', 0.4, () => ({ move, moveU: 0, street: { grip, weight: 1 } }));
      play('bar spin', 1, t => {
        root.position.y = grip.y - 1 - BAR_RADIUS * Math.cos(t * BAR_SWEEP);
        root.position.z = grip.z + BAR_RADIUS * Math.sin(t * BAR_SWEEP);
        return { move, moveU: t, street: { grip, weight: 1 } };
      });
      root.position.set(0, 0, grip.z);
      continue;
    }
    play('street ' + move, 0.5, t => ({
      move, moveU: 2 * t, street: { grip, weight: Math.sin(Math.PI * 2 * t) },
    }));
  }
  play('takeoff', 0.4, () => ({ vy: 8 }));
  for (const swingHand of [0, 1]) {
    const anchor = new THREE.Vector3(swingHand ? 5 : -5, 14, root.position.z + 12);
    play('catch', 1, t => {
      root.position.z += 24 * dt;
      return { swinging: true, swingHand, anchor, swingAge: t, swingLatchAge: t - 0.12,
        swingLatched: t >= 0.12, tension: t >= 0.12 ? 1 : 0, hSpeed: 24, vz: 24 };
    });
  }
  play('release', 0.5, () => ({ vy: -10 }));
  play('wall', 0.75, () => ({ climbing: true, climbVel: 4, wallYaw: 0 }));
  play('land', 0.75, () => ({ grounded: true }));
  const attack = getAttack(charId + '_m1');
  play('strike', attack.duration, t => ({ grounded: true, attack: { id: attack.id, u: t / attack.duration } }));
  play('stop', 0.7, () => ({ grounded: true, hSpeed: 0, vz: 0 }));
  root.position.set(0, 0, 0);
}

// Stable ankles can still leave the toes through the parapet. Measure the
// posed vertices belonging to each boot and the hand touching the stone.
function checkPerchMesh(id, rig, meshes, feet) {
  const hands = rig.gauntlets.map(g => g.parent);
  const ends = [...feet, ...hands], low = ends.map(() => Infinity);
  const p = new THREE.Vector3();
  const knee = feet.find(b => b.getWorldPosition(p).x > 0).parent.getWorldPosition(p.clone());
  let gloveGap = Infinity;
  for (const mesh of meshes) {
    const { skinIndex } = mesh.geometry.attributes;
    const part = mesh.skeleton.bones.map(b => {
      while (b && !ends.includes(b)) b = b.parent;
      return ends.indexOf(b);
    });
    for (let i = 0; i < skinIndex.count; i++) {
      const j = part[skinIndex.getX(i)];
      if (j < 0) continue;
      mesh.localToWorld(mesh.getVertexPosition(i, p));
      if (p.z <= rig.contact.lip.front) low[j] = Math.min(low[j], p.y);
      if (j === 3) gloveGap = Math.min(gloveGap, knee.distanceTo(p));
    }
  }
  for (const y of low.slice(0, 2)) assert(Math.abs(y) < 0.012, id + ' boot clearance ' + y);
  for (const [i, h] of rig.contact.hands.entries()) {
    if (h.kind === 'touch') assert(Math.abs(low[i + 2]) < 0.018, id + ' fingertip clearance ' + low[i + 2]);
  }
  if (id === 'noir') for (const hand of hands) { // limp: the hand carries on from the forearm and falls inward
    const at = b => b.getWorldPosition(new THREE.Vector3()), wrist = at(hand);
    const knuckle = at(hand.children.find(b => b.name.startsWith('f_middle01')));
    const bend = knuckle.sub(wrist).angleTo(wrist.clone().sub(at(hand.parent)));
    assert(knuckle.x * Math.sign(wrist.x) < -0.03, `${id} hand hangs outward at rest`);
    assert(bend < 0.6, `${id} wrist bent ${bend.toFixed(2)} rad at rest`);
  }
  if (id === 'peter') assert(gloveGap > 0.075, 'glove inside knee');
}

// Perched on the low-poly ball topping a spire (city.js beacon, cathedral.js finial), the boots and a
// hand put down rest on its faces as built: not over the level of the perch, not through the ball.
function checkSpirePerch(id, rig, root, skin, meshes, feet) {
  const hands = rig.gauntlets.map(g => g.parent), ends = [...feet, ...hands];
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), p = new THREE.Vector3(), from = new THREE.Vector3();
  for (const [orbR, seg, perch, radius] of [[0.32, [8, 6], 0.29, 0.3], [0.19, [6, 4], 0.165, 0.19]]) {
    const info = { x: 0, y: perch, z: 0, radius, tipBox: null, orbY: 0, orbR, orbSeg: seg };
    const tip = new THREE.Box3(new THREE.Vector3(-0.2, -3, -0.2), new THREE.Vector3(0.2, perch, 0.2));
    tip.spire = info; tip.spireTip = true; info.tipBox = tip;
    const grid = createColliderGrid([tip]), orb = new THREE.Mesh(new THREE.SphereGeometry(orbR, ...seg));
    orb.updateMatrixWorld(true);
    for (const yaw of [0, 1.1]) {
      root.position.set(0, perch, 0);
      for (let i = 0; i < 210; i++) {
        rig.group.rotation.y = yaw;
        animate(rig, 1 / 60, { charId: id, time: i / 60, yaw, grid, grounded: true, hSpeed: 0, tilt: 0, ...(i < 30 ? {} : { move: MOVE.PERCH, moveU: 0 }) });
        skin.update(1 / 60);
        root.updateMatrixWorld(true);
      }
      const gap = ends.map(() => Infinity);
      for (const mesh of meshes) {
        const { skinIndex } = mesh.geometry.attributes;
        const part = mesh.skeleton.bones.map(b => { while (b && !ends.includes(b)) b = b.parent; return ends.indexOf(b); });
        for (let i = 0; i < skinIndex.count; i++) {
          const j = part[skinIndex.getX(i)];
          if (j < 0) continue;
          mesh.localToWorld(mesh.getVertexPosition(i, p));
          ray.set(from.set(p.x, 5, p.z), down);
          const hit = ray.intersectObject(orb)[0];
          if (hit) gap[j] = Math.min(gap[j], p.y - hit.point.y);
        }
      }
      const where = `${id} on a ${orbR} m ball, facing ${yaw}`;
      for (const g of gap.slice(0, 2)) assert(Math.abs(g) < 0.012, `${where}: boot ${(g * 100).toFixed(1)} cm off the ball`);
      rig.contact.hands.forEach((h, i) => {
        if (h.kind === 'touch') assert(Math.abs(gap[i + 2]) < 0.012, `${where}: fingertips ${(gap[i + 2] * 100).toFixed(1)} cm off the ball`);
      });
    }
  }
  root.position.set(0, 0, 0);
  rig.group.rotation.y = 0;
  root.updateMatrixWorld(true);
}

// Climbing past a planted hand must not fold the wrist back on itself.
function checkCrawlWrists(id, rig, root, skin) {
  const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-90, -10, 0.4), new THREE.Vector3(90, 90, 10))]);
  const at = b => b.getWorldPosition(new THREE.Vector3());
  const home = root.position.clone();
  for (const [side, up] of [[0, 3], [0, 4.8], [2.1, 2.1], [3, 0], [0, -3]]) {
    root.position.set(0, 40, 0);
    for (let i = 0; i < 300; i++) {
      root.position.x += side / 60;
      root.position.y += up / 60;
      animate(rig, 1 / 60, {
        charId: id, grid, time: i / 60, grounded: false, hSpeed: 0, tilt: 0,
        climbing: true, wallYaw: 0, climbSide: side, climbVel: up,
      });
      skin.update(1 / 60);
      root.updateMatrixWorld(true);
      if (i < 60) continue;
      rig.gauntlets.forEach((gauntlet, j) => {
        if (rig.gait.limbs[j].lift > 0.02) return;
        const hand = gauntlet.parent, wrist = at(hand);
        const knuckle = at(hand.children.find(b => /middle|Finger2/i.test(b.name)) ?? hand.children[0]);
        const bend = THREE.MathUtils.radToDeg(knuckle.sub(wrist).angleTo(wrist.clone().sub(at(hand.parent))));
        assert(bend < 115, `${id} wrist folded ${bend.toFixed(0)} deg crawling ${side},${up}`);
      });
    }
  }
  root.position.copy(home);
  root.updateMatrixWorld(true);
}

function checkWallMesh(id, rig, root, skin, meshes, feet) {
  const wall = new THREE.Box3(new THREE.Vector3(-10, -10, 0.4), new THREE.Vector3(10, 10, 10));
  const grid = createColliderGrid([wall]), p = new THREE.Vector3();
  rig.group.rotation.y = 0;
  // Hold the two extreme glances instead of drawing a random idle on the wall.
  const hinges = new Map();
  const at = b => b.getWorldPosition(new THREE.Vector3());
  for (const pose of [
    ...[-0.75, 0, 0.75].map(glance => ({ climbing: true, wallYaw: 0, glance })),
    ...[-Math.PI / 2, Math.PI / 2, Math.PI].map(climbRoll => ({ climbing: true, wallYaw: 0, glance: 0, climbRoll })),
    { flip: 1.5 }, { diving: true, tilt: 1.9, vy: -20 }]) {
    if (pose.climbing) rig._climbIdle = { side: 1, open: 1, shift: 0, hold: 5, look: 5, yaw: pose.glance, pitch: 0.22 };
    for (let i = 0; i < 160; i++) {
      animate(rig, 1 / 60, { charId: id, grid, time: i / 60, hSpeed: 0, tilt: 0, grounded: false, ...pose });
      skin.update(1 / 60);
      root.updateMatrixWorld(true);
    }
    if (pose.climbing) {
      // Changing the direction of a cling should leave each knee bending
      // about the same axis in thigh space, even with asymmetric holds.
      for (const foot of feet) {
        const knee = foot.parent, thigh = knee.parent;
        const upper = at(knee).sub(at(thigh)), lower = at(foot).sub(at(knee));
        const axis = upper.cross(lower).normalize()
          .applyQuaternion(thigh.getWorldQuaternion(new THREE.Quaternion()).invert());
        if (!hinges.has(foot)) hinges.set(foot, axis);
        assert(axis.dot(hinges.get(foot)) > 0.99, id + ' knee twisted on wall ' + (pose.climbRoll ?? 0));
      }
    }
    if (pose.climbing && !pose.climbRoll) {
      // The planted arm bends out beside the ribs, not folded across the back.
      const hand = rig.gauntlets[rig.contact.hands.findIndex(h => h.kind === 'wall' && h.w > 0.5)].parent;
      const elbow = at(hand.parent), shoulder = at(hand.parent.parent);
      assert(Math.abs(elbow.x) - Math.abs(shoulder.x) > 0.085, id + ' planted elbow tucked into the ribs');
    }
    let deepest = -Infinity, bone;
    for (const m of meshes) for (let i = 0; i < m.geometry.attributes.position.count; i++) {
      m.localToWorld(m.getVertexPosition(i, p));
      assert(Number.isFinite(p.z), id + ' invalid wall vertex');
      if (p.z - wall.min.z > deepest) { deepest = p.z - wall.min.z; bone = m.skeleton.bones[m.geometry.attributes.skinIndex.getX(i)].name; }
    }
    assert(deepest < 0.012, id + " " + bone + " through wall by " + deepest + ' in ' + JSON.stringify(pose));
  }
}
