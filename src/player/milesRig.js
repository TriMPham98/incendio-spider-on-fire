import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// ===========================================================================
// Skinned character driven by the procedural box rig in hero.js.
//
// The box rig keeps running (hidden) as the pose source. Each frame every
// mapped bone takes its driver's model-space rotation (relative to rest) on
// top of a calibrated rest pose: the GLB is bound in an A-pose, so the arm and
// leg bones are first swung to match the box rig's rest directions (limbs
// straight down). Unmapped bones (clavicles, hands, fingers, feet) keep their
// bind-local rotation and follow their parents.
// ===========================================================================

const URL = `${import.meta.env?.BASE_URL ?? "/"}models/miles.glb`;
const HEIGHT = 1.9; // metres, head top to soles
const ARM_SPLAY = 0.22; // outward lean of the rest-pose upper arms (tan of the angle)

// Bone name prefix (Rigify metarig, Sketchfab adds a numeric suffix).
// side: the box rig's arm/leg at +x (armR/legR) or -x (armL/legL); the GLB's .L
// bones sit at +x once the model faces +z, so they take the +x driver.
const LIMBS = [
  ['upper_arm.L', (r) => r.armR.pivot],
  ['forearm.L', (r) => r.armR.fore],
  ['upper_arm.R', (r) => r.armL.pivot],
  ['forearm.R', (r) => r.armL.fore],
  ['thigh.L', (r) => r.legR.pivot],
  ['shin.L', (r) => r.legR.shin],
  ['thigh.R', (r) => r.legL.pivot],
  ['shin.R', (r) => r.legL.shin],
];
// spine chain: [bone, driver, fraction of the driver's rotation relative to its parent's]
const SPINE = [
  ['spine', 'hips', 1],
  ['spine.001', 'torso', 0.35],
  ['spine.002', 'torso', 0.7],
  ['spine.003', 'torso', 1],
  ['spine.004', 'head', 0.3],
  ['spine.005', 'head', 0.6],
  ['head', 'head', 1],
];

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

// GLTFLoader sanitizes node names (drops '.'), so compare in that form.
const findBone = (bones, name) => {
  const want = name.replace(/\./g, '');
  return bones.find((b) => b.name.replace(/_\d+$/, '') === want);
};

// Rotation of `node` relative to `top`, from local quaternions (no matrixWorld needed).
function relQuat(node, top, out) {
  out.identity();
  for (let n = node; n && n !== top; n = n.parent) out.premultiply(n.quaternion);
  return out;
}

export function loadMilesRig(rig, onReady, onError) {
  new GLTFLoader().load(URL, (gltf) => onReady(attachMiles(rig, gltf.scene)), undefined, (err) => {
    console.warn('[miles] model failed to load, falling back to the box hero', err);
    onError?.(err);
  });
}

export function attachMiles(rig, model) {
  const g = rig.group;
  // holder: the model's orientation + scale fix, under rig.group so facing/tilt/flip apply
  const holder = new THREE.Group();
  holder.add(model);
  g.add(holder);

  const skinnedMeshes = [];
  model.traverse((o) => {
    if (o.isSkinnedMesh) {
      skinnedMeshes.push(o);
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // bounds are bind-pose only
      if (o.material.map) o.material.map.anisotropy = 4;
    }
  });
  const bones = skinnedMeshes[0].skeleton.bones; // body and eyes share one skeleton
  const B = (n) => findBone(bones, n);

  // ---- orient: up = hips->head, left = R arm -> L arm; want up=+Y, left=+X, fwd=+Z
  const savedQ = g.quaternion.clone(), savedP = g.position.clone();
  g.quaternion.identity(); g.position.set(0, 0, 0);
  g.updateMatrixWorld(true);
  const wp = (b, v) => b.getWorldPosition(v);
  const up = wp(B('head'), _a).sub(wp(B('spine'), new THREE.Vector3())).normalize();
  const left = wp(B('upper_arm.L'), _b).sub(wp(B('upper_arm.R'), new THREE.Vector3()));
  left.addScaledVector(up, -left.dot(up)).normalize();
  const fwd = new THREE.Vector3().crossVectors(left, up);
  const basis = new THREE.Matrix4().makeBasis(left, up, fwd); // model axes -> world
  holder.quaternion.setFromRotationMatrix(basis).invert();
  g.updateMatrixWorld(true);

  // ---- scale + ground: soles at y=0 (rig.group's origin is the feet), height = HEIGHT
  // skinned vertices in world space (computeBoundingBox ignores the armature's own scale)
  const box = new THREE.Box3();
  const vtx = new THREE.Vector3();
  for (const m of skinnedMeshes) {
    const n = m.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 5) box.expandByPoint(m.localToWorld(m.getVertexPosition(i, vtx)));
  }
  const s = HEIGHT / (box.max.y - box.min.y);
  holder.scale.setScalar(s);
  holder.position.set(-(box.min.x + box.max.x) / 2 * s, -box.min.y * s, -(box.min.z + box.max.z) / 2 * s);
  g.updateMatrixWorld(true);

  // ---- calibrate rest pose in rig.group space
  const gInv = new THREE.Quaternion();
  const modelQ = (o, out) => o.getWorldQuaternion(out).premultiply(gInv);
  gInv.copy(g.quaternion).invert(); // identity here, kept for clarity

  const drive = new Map(); // bone -> { rest: Quaternion (model space), get(q) }
  const dirTo = (bone, child, out) => wp(child, out).sub(wp(bone, new THREE.Vector3())).normalize();

  for (const [name, getDriver] of LIMBS) {
    const bone = B(name);
    const child = bone.children.find((c) => c.isBone);
    const rest = modelQ(bone, new THREE.Quaternion());
    // rest direction: straight down like the box rig; upper arms splay out a little so
    // the hands clear the hips (the skinned body is narrower than the box hero)
    const side = Math.sign(wp(bone, _b).x);
    _b.set(name.startsWith('upper_arm') ? side * ARM_SPLAY : 0, -1, 0).normalize();
    const align = new THREE.Quaternion().setFromUnitVectors(dirTo(bone, child, _a), _b);
    rest.premultiply(align);
    const driver = getDriver(rig);
    drive.set(bone, { rest, get: (out) => relQuat(driver, g, out) });
  }
  const spineDrivers = { hips: rig.hips, torso: rig.torso, head: rig.head };
  const spineParent = { hips: null, torso: rig.hips, head: rig.torso };
  for (const [name, key, frac] of SPINE) {
    const bone = B(name);
    if (!bone) continue;
    const rest = modelQ(bone, new THREE.Quaternion());
    const driver = spineDrivers[key], parent = spineParent[key];
    drive.set(bone, {
      rest,
      get: (out) => {
        relQuat(driver, g, out);
        if (frac < 1 && parent) out.slerp(relQuat(parent, g, _q2), 1 - frac);
        return out;
      },
    });
  }

  // root of the bone tree and the constant rotation above it (model-space)
  const rootBone = bones.find((b) => !b.parent?.isBone);
  const baseQ = modelQ(rootBone.parent, new THREE.Quaternion());
  const hipRest = rootBone.position.clone();
  const hipsDriverRestY = rig.hips.position.y;
  const parentWorldScale = new THREE.Vector3();
  rootBone.parent.getWorldScale(parentWorldScale);
  const hipUpLocal = new THREE.Vector3(0, 1, 0)
    .applyQuaternion(_q.copy(baseQ).invert()); // model +Y in root-parent space

  g.quaternion.copy(savedQ); g.position.copy(savedP);

  // ---- hand anchors (embers / web origin) move to the skinned hands
  const anchorHand = (obj, boneName) => {
    const hand = B(boneName);
    obj.parent?.remove(obj);
    hand.add(obj);
    obj.position.set(0, 0.35, 0); // palm, in hand-bone units
    obj.rotation.set(0, 0, 0);
    obj.scale.setScalar(1);
    obj.visible = false;
  };
  anchorHand(rig.gauntlets[0], 'hand.R'); // armL (-x) -> .R
  anchorHand(rig.gauntlets[1], 'hand.L'); // armR (+x) -> .L

  // hide the box meshes; their groups keep animating as the pose source
  rig.hips.traverse((o) => { if (o.isMesh) o.visible = false; });

  // reused per-frame quaternions to avoid allocs in the recursion
  const pool = [];
  let poolI = 0;
  function applyFast(bone, parentQ) {
    const d = drive.get(bone);
    if (d) {
      d.get(_q).multiply(d.rest);
      bone.quaternion.copy(parentQ).invert().multiply(_q);
    }
    const mine = pool[poolI] ??= new THREE.Quaternion();
    poolI++;
    mine.multiplyQuaternions(parentQ, bone.quaternion);
    for (const c of bone.children) if (c.isBone) applyFast(c, mine);
  }
  return {
    holder,
    update() {
      poolI = 0;
      applyFast(rootBone, baseQ);
      // hip bob (driver metres -> root-parent units)
      const bob = (rig.hips.position.y - hipsDriverRestY) / parentWorldScale.y;
      rootBone.position.copy(hipRest).addScaledVector(hipUpLocal, bob);
    },
  };
}
