import { dress, suitSettings } from './suit.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createHand } from './handPoses.js';
import { addTwistBones, limitArm, limitWrist, spreadRoll } from './armJoints.js';
import { PULL_ACROSS } from './poses.js';
import { webRadius } from './webVisuals.js';
import { createBodyContacts } from './bodyContacts.js';
import { GRIP_RADIUS, MAST_ARM_RADIUS } from '../world/config.js';
import { addCoatBones, coatChains, createCloth } from './cloth.js';
import { addFingerBones } from './fingerBones.js';
import { refineMesh } from './gwenMesh.js';
import '../render/volumeSkinning.js';

// ===========================================================================
// Skinned characters driven by the procedural box rig in hero.js.
//
// The box rig keeps running (hidden) as the pose source. Each frame every
// mapped bone takes its driver's model-space rotation (relative to rest) on
// top of a calibrated rest pose: the GLBs are bound in A/T-poses, so the arm
// and leg bones are first swung to match the box rig's rest directions (limbs
// straight down). Twist / helper bones copy the rotation of the bone they
// shadow, so skin weighted to them does not stay behind. Collarbones lift with the arm,
// fingers take a named shape (handPoses.js), and bodyContacts.js then corrects the limbs
// so feet and hands meet the world. cloth.js swings coats and hoods. Everything else
// keeps its bind-local rotation and follows its parent.
//
// Side convention: once a model faces +z, its own left (.L / "L") sits at +x
// and takes the box rig's +x limbs (armR / legR).
// ===========================================================================

const BASE = import.meta.env?.BASE_URL ?? '/';
const HIPS_REST_Y = 0.95; // hero.js: hips.position.y without bob

// Local transform of `bone` in the pose its skin was painted in, or null. The files are saved in
// other poses, so a bone's own quaternion does not tell.
function paintedPose(bone, meshes) {
  for (const { skeleton: { bones, boneInverses } } of meshes) {
    const i = bones.indexOf(bone), p = bones.indexOf(bone.parent);
    if (i < 0 || p < 0) continue;
    const at = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    boneInverses[p].clone().multiply(boneInverses[i].clone().invert()).decompose(at, q, s);
    return q;
  }
  return null;
}

// Put the bones `which` matches back into the pose the skin was painted in, so that is their rest.
function restAsPainted(scene, which) {
  const meshes = [], bones = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); else if (o.isBone && which.test(o.name)) bones.push(o); });
  for (const bone of bones) bone.quaternion.copy(paintedPose(bone, meshes) ?? bone.quaternion);
  scene.updateMatrixWorld(true);
}

const WEB_SHOULDER = 1.85; // rad of twist the shoulder keeps while that arm hangs from the web

const limbs = (n) => [
  [n.upperArmL, (r) => r.armR.pivot],
  [n.forearmL, (r) => r.armR.fore],
  [n.upperArmR, (r) => r.armL.pivot],
  [n.forearmR, (r) => r.armL.fore],
  [n.thighL, (r) => r.legR.pivot],
  [n.shinL, (r) => r.legR.shin],
  [n.thighR, (r) => r.legL.pivot],
  [n.shinR, (r) => r.legL.shin],
];
// wrists and ankles: [bone, driver, limb bone it hangs from (shares that bone's rest alignment)]
const ends = (n) => [
  [n.handL, (r) => r.armR.hand, n.forearmL],
  [n.handR, (r) => r.armL.hand, n.forearmR],
  [n.footL, (r) => r.legR.foot, n.shinL],
  [n.footR, (r) => r.legL.foot, n.shinR],
];

// { clavicles, fingers, thumbs } by model side; bones a skeleton lacks are skipped
const digits = (clavicle, finger, thumb) => ({
  clavicles: { L: clavicle('L'), R: clavicle('R') },
  fingers: { L: [0, 1, 2, 3].map((f) => finger('L', f)), R: [0, 1, 2, 3].map((f) => finger('R', f)) },
  thumbs: { L: thumb('L'), R: thumb('R') },
});

const RIGS = {
  // Miles Morales (Across the Spider-Verse): Auto-Rig Pro cm-scale skeleton (bones run along +y;
  // Sketchfab adds a numeric suffix). Twist bones ride as direct children of their limb bones.
  miles: (() => {
    const n = {
      upperArmL: 'arm_stretch.l', forearmL: 'forearm_stretch.l',
      upperArmR: 'arm_stretch.r', forearmR: 'forearm_stretch.r',
      thighL: 'thigh_stretch.l', shinL: 'leg_stretch.l',
      thighR: 'thigh_stretch.r', shinR: 'leg_stretch.r',
      handL: 'hand.l', handR: 'hand.r', footL: 'foot.l', footR: 'foot.r',
    };
    return {
      url: `${BASE}models/miles.glb`,
      height: 1.9, // metres, head top to soles
      armSplay: 0.22, // outward lean of the rest-pose upper arms (tan of the angle)
      eyeY: 0.025, // lenses sit slightly higher above head.x than on the other rigs
      hips: 'root.x', head: 'head.x', armL: n.upperArmL, armR: n.upperArmR,
      limbs: limbs(n), ends: ends(n),
      // [bone, driver, fraction of the driver's rotation relative to its parent's]
      spine: [
        ['root.x', 'hips', 1],
        ['spine_01.x', 'torso', 0.35],
        ['spine_02.x', 'torso', 0.7],
        ['spine_03.x', 'torso', 1],
        ['c_subneck_1.x', 'head', 0.35],
        ['neck.x', 'head', 0.7],
        ['head.x', 'head', 1],
      ],
      follow: [],
      toes: { L: 'toes_01.l', R: 'toes_01.r' },
      hands: ['hand.r', 'hand.l'], // gauntlets[0] (box armL, -x), gauntlets[1] (box armR, +x)
      ...digits(
        (s) => `shoulder.${s.toLowerCase()}`,
        (s, f) => [1, 2, 3].map((j) => `${['index', 'middle', 'ring', 'pinky'][f]}${j}.${s.toLowerCase()}`),
        (s) => [1, 2, 3].map((j) => `thumb${j}.${s.toLowerCase()}`),
      ),
      palm: [0, 6.2, 0], // cm-scale hand bone (+y runs into the palm/fingers)
      hide: null,
    };
  })(),

  // 3ds Max Biped skeleton (Bip001 ...), bones run along +x
  gwen: (() => {
    const n = {
      upperArmL: 'Bip001 L UpperArm', forearmL: 'Bip001 L Forearm',
      upperArmR: 'Bip001 R UpperArm', forearmR: 'Bip001 R Forearm',
      thighL: 'Bip001 L Thigh', shinL: 'Bip001 L Calf',
      thighR: 'Bip001 R Thigh', shinR: 'Bip001 R Calf',
      handL: 'Bip001 L Hand', handR: 'Bip001 R Hand', footL: 'Bip001 L Foot', footR: 'Bip001 R Foot',
    };
    return {
      url: `${BASE}models/gwen.glb`,
      height: 1.78,
      armSplay: 0.2,
      paintedTurn: [0, 0.73], // rad, model right and left: her left arm was painted already rolled
      hips: 'Bip001 Pelvis', head: 'Bip001 Head', armL: n.upperArmL, armR: n.upperArmR,
      limbs: limbs(n), ends: ends(n),
      spine: [
        ['Bip001 Pelvis', 'hips', 1],
        ['Bip001 Spine', 'torso', 0.35],
        ['Bip001 Spine1', 'torso', 0.7],
        ['Bip001 Spine2', 'torso', 1],
        ['Bip001 Neck', 'head', 0.5],
        ['Bip001 Head', 'head', 1],
      ],
      // [helper bone, bone it shadows]: twist bones and the hip helpers carry skin weights
      follow: [
        ['Bip001 LUpArmTwist', n.upperArmL],
        ['Bip001 RUpArmTwist', n.upperArmR],
        ['Bip001 L ForeTwist', n.forearmL],
        ['Bip001 R ForeTwist', n.forearmR],
        ['Bip001 LThighTwist', n.thighL],
        ['Bip001 RThighTwist', n.thighR],
        ['Bonehip_R', n.thighL], // the helper names are swapped: Bonehip_R sits on the left thigh
        ['Bonehip_L', n.thighR],
      ],
      toes: { L: 'Bip001 L Toe0', R: 'Bip001 R Toe0' },
      // the two sides of the hood
      cloth: {
        chains: [['Bonehood_L'], ['Bonehood_R']],
        stiff: [0.16], gravity: 1.5, drag: 0.012, settle: 0.05, max: 0.22, legs: 0, sheet: false,
      },
      hands: ['Bip001 R Hand', 'Bip001 L Hand'],
      ...digits(
        (s) => `Bip001 ${s} Clavicle`,
        (s, f) => ['', 1, 2].map((j) => `Bip001 ${s} Finger${f + 1}${j}`),
        (s) => ['', 1, 2].map((j) => `Bip001 ${s} Finger0${j}`),
      ),
      palm: [0.065, 0, 0],
      // drop the props baked into the file (Kingpin, web strands) and the unmasked
      // head variant: the masked "wait head" stays
      hide: /kingpin|SpiderMan_web|head02_/i,
      airToes: 0.55, // rad her toes curl on from a pointed foot in the air
      // the file was saved mid-stride: one wrist bent 51 degrees and the other 14, the right shoe tipped 30 off the ground
      prepare(scene) { restAsPainted(scene, /^Bip001_[LR]_?(Hand|Finger|Thigh|Calf|Foot|Toe)|^Bonehip/); refineMesh(scene); },
    };
  })(),
};

// Spider-Man Noir: a static Fortnite mesh rigged in Blender with a Rigify metarig
// (bones run along +y). The trench coat skirt (cloth.js) and the fingers (fingerBones.js)
// get their own bones on load.
RIGS.noir = (() => {
  const n = {
    upperArmL: 'upper_arm.L', forearmL: 'forearm.L', upperArmR: 'upper_arm.R', forearmR: 'forearm.R',
    thighL: 'thigh.L', shinL: 'shin.L', thighR: 'thigh.R', shinR: 'shin.R',
    handL: 'hand.L', handR: 'hand.R', footL: 'foot.L', footR: 'foot.R',
  };
  return {
    url: `${BASE}models/noir.glb`,
    height: 1.95, // includes the fedora
    armSplay: 0.3, // the coat is wider at the hips than a bare suit
    hips: 'spine', head: 'head', armL: n.upperArmL, armR: n.upperArmR,
    limbs: limbs(n), ends: ends(n),
    spine: [
      ['spine', 'hips', 1],
      ['spine.001', 'torso', 0.35],
      ['spine.002', 'torso', 0.7],
      ['spine.003', 'torso', 1],
      ['spine.004', 'head', 0.3],
      ['spine.005', 'head', 0.6],
      ['head', 'head', 1],
    ],
    follow: [],
    toes: { L: 'toe.L', R: 'toe.R' },
    hands: ['hand.R', 'hand.L'],
    ...digits(
      (s) => `shoulder.${s}`,
      (s, f) => [1, 2, 3].map((j) => `f_${['index', 'middle', 'ring', 'pinky'][f]}.0${j}.${s}`),
      (s) => [1, 2, 3].map((j) => `thumb.0${j}.${s}`),
    ),
    palm: [0, 0.35, 0], // in hand-bone units (Rigify bones run along +y)
    hide: null,
    prepare(scene) { addCoatBones(scene); addFingerBones(scene); },
    skirt: 0.34, // metres below the hips the hands must also clear
    cloth: {
      chains: coatChains,
      stiff: [0.05, 0.02, 0.01], gravity: 9, drag: 0.018, settle: 0.05, max: 1.25, legs: 0.13, sheet: true,
    },
  };
})();

// Peter B. Parker (Into the Spider-Verse): Mixamo-style humanoid skeleton on a
// cm-scale armature (bones run along +y; Sketchfab adds a numeric suffix).
RIGS.peter = (() => {
  const n = {
    upperArmL: 'LeftArm', forearmL: 'LeftForeArm',
    upperArmR: 'RightArm', forearmR: 'RightForeArm',
    thighL: 'LeftUpLeg', shinL: 'LeftLeg',
    thighR: 'RightUpLeg', shinR: 'RightLeg',
    handL: 'LeftHand', handR: 'RightHand',
    footL: 'LeftFoot', footR: 'RightFoot',
  };
  return {
    url: `${BASE}models/peter.glb`,
    height: 1.92,
    armSplay: 0.22,
    hips: 'RIG', head: 'Head', armL: n.upperArmL, armR: n.upperArmR,
    limbs: limbs(n), ends: ends(n),
    spine: [
      ['RIG', 'hips', 1],
      ['Spine', 'torso', 0.35],
      ['Spine1', 'torso', 0.7],
      ['Spine2', 'torso', 1],
      ['Neck', 'head', 0.5],
      ['Head', 'head', 1],
    ],
    follow: [],
    toes: { L: 'LeftToeBase', R: 'RightToeBase' },
    hands: ['RightHand', 'LeftHand'],
    ...digits(
      (s) => `${s === 'L' ? 'Left' : 'Right'}Shoulder`,
      (s, f) => [1, 2, 3].map((j) => `${s === 'L' ? 'Left' : 'Right'}Hand${['Index', 'Middle', 'Ring', 'Pinky'][f]}${j}`),
      (s) => [1, 2, 3].map((j) => `${s === 'L' ? 'Left' : 'Right'}HandThumb${j}`),
    ),
    palm: [0, 9.0, 0], // cm-scale hand bone (+y runs into the palm/fingers)
    hide: null,
  };
})();

// Same joint names as the veteran rig, re-bound in metres. The mantle has
// seven vertical chains across the back, with five articulated sections each.
RIGS.prowler = {
  ...RIGS.peter,
  url: `${BASE}models/prowler.glb`,
  height: 2.145, // includes the crown
  palm: [0, 0.09, 0],
  armSplay: 0.27,
  // The points of the rigid collar follow the chest even when the head turns.
  collarTips: [[0, 2.035, -0.238], [-0.198, 1.922, -0.128], [0.198, 1.922, -0.128]],
  cloth: {
    chains: Array.from({ length: 7 }, (_, c) => Array.from({ length: 5 }, (_, j) => `Mantle${c}Seg${j}`)),
    stiff: [0.28, 0.14, 0.085, 0.06, 0.04], gravity: 8, drag: 0.04,
    settle: 0.11, max: 0.85, legs: 0.11, sheet: false,
  },
};

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qf = new THREE.Quaternion();
const _e = new THREE.Euler();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

// GLTFLoader sanitizes node names (whitespace -> '_', drops '.:/[]'); Sketchfab adds a numeric suffix.
const clean = (name) => name.replace(/\s/g, '_').replace(/[[\].:/]/g, '');
const findBone = (bones, name) => {
  const want = clean(name);
  return bones.find((b) => b.name.replace(/_\d+$/, '') === want);
};

// Rotation of `node` relative to `top`, from local quaternions (no matrixWorld needed).
function relQuat(node, top, out) {
  out.identity();
  for (let n = node; n && n !== top; n = n.parent) out.premultiply(n.quaternion);
  return out;
}

// Twist helpers already in a model only ride along rigidly, so their skin goes to the shared twist bones.
function prepareArms(scene, cfg) {
  const bones = [];
  scene.traverse((o) => { if (o.isBone) bones.push(o); });
  addTwistBones(scene, [[2, 3, 1], [0, 1, 0]].map(([upper, lower, end]) => {
    const arm = {
      upper: findBone(bones, cfg.limbs[upper][0]), lower: findBone(bones, cfg.limbs[lower][0]), end: findBone(bones, cfg.ends[end][0]),
      helpers: { upper: [], lower: [] },
    };
    arm.upper.parent.traverse((b) => { if (/twist/i.test(b.name)) arm.helpers[/fore/i.test(b.name) ? 'lower' : 'upper'].push(b); });
    return arm;
  }));
}

const sources = new Map(); // id -> Promise<THREE.Object3D> (pruned scene, never added to a scene)

function loadSource(id) {
  const cfg = RIGS[id];
  if (!cfg) return Promise.reject(new Error(`unknown character ${id}`));
  if (!sources.has(id)) {
    const p = new GLTFLoader().loadAsync(cfg.url).then((gltf) => {
      const scene = gltf.scene;
      const drop = [];
      scene.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        if (cfg.hide && mats.some((m) => cfg.hide.test(m.name))) drop.push(o);
      });
      for (const o of drop) o.removeFromParent();
      scene.updateMatrixWorld(true);
      cfg.prepare?.(scene);
      prepareArms(scene, cfg);
      return scene;
    });
    p.catch(() => sources.delete(id)); // allow a retry
    sources.set(id, p);
  }
  return sources.get(id);
}

/** Warm the cache so picking a character in the title screen swaps instantly. */
export function preloadCharacter(id) {
  return loadSource(id).catch(() => null);
}

/** True once the character GLB source is already parsed and cached. */
export function isCharacterCached(id) {
  return sources.has(id);
}

const setBoxVisible = (rig, visible) => {
  rig.hips.traverse((o) => { if (o.isMesh) o.visible = visible; });
  for (const gl of rig.gauntlets) gl.visible = visible;
};

/**
 * Per-rig skin controller: swaps the skinned character driven by `rig`.
 * set(null) shows the procedural box hero; set('gwen') loads (cached) and attaches.
 */
export function createCharacterSkin(rig, { onChange } = {}) {
  // where the gauntlet anchors live on the box rig, restored on detach
  const home = rig.gauntlets.map((g) => ({
    parent: g.parent, position: g.position.clone(), quaternion: g.quaternion.clone(), scale: g.scale.clone(),
  }));
  let current = null; // attached skin
  let currentId = null;
  let wanted = null;
  let token = 0;
  let pending = Promise.resolve(null);

  function detach() {
    if (!current) return;
    current.dispose();
    current.holder.removeFromParent();
    rig.gauntlets.forEach((g, i) => {
      const h = home[i];
      h.parent.add(g);
      g.position.copy(h.position); g.quaternion.copy(h.quaternion); g.scale.copy(h.scale);
    });
    current = null;
    currentId = null;
  }

  function set(id) {
    id = RIGS[id] ? id : null;
    wanted = id;
    const my = ++token;
    if (!id) {
      const changed = currentId !== null;
      detach();
      setBoxVisible(rig, true);
      pending = Promise.resolve(null);
      if (changed) onChange?.(null);
      return pending;
    }
    if (id === currentId) {
      pending = Promise.resolve(currentId);
      return pending;
    }
    pending = loadSource(id).then((src) => {
      if (my !== token) return currentId;
      detach();
      current = attach(rig, cloneSkinned(src), RIGS[id]);
      currentId = id;
      for (const { hand } of current.arms) hand.onBar(webRadius(id), PULL_ACROSS); // worked out now, not in the first frame of a hang
      setBoxVisible(rig, false);
      onChange?.(id);
      return id;
    }).catch((err) => {
      if (my !== token) return currentId;
      console.warn(`[character] ${id} failed to load, falling back to the box hero`, err);
      detach();
      setBoxVisible(rig, true);
      onChange?.(null);
      return null;
    });
    return pending;
  }

  return {
    set,
    whenReady: () => pending,
    get id() { return currentId; },
    get arms() { return current?.arms ?? []; }, // [model right, model left] for armJoints.js
    get wanted() { return wanted; },
    update(dt = 1 / 60, distance = 0) { current?.update(dt, distance); },
    /** Upside down a web ends in the lower fist: moves `p` there from the wrist, and returns how far (0..1). */
    webEnd(p) { return current?.webEnd(p) ?? 0; },
    dispose() { token++; detach(); },
  };
}

function attach(rig, model, cfg) {
  const g = rig.group;
  // holder: the model's orientation + scale fix, under rig.group so facing/tilt/flip apply
  const holder = new THREE.Group();
  holder.add(model);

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
  const bones = [...new Set(skinnedMeshes.flatMap((m) => m.skeleton.bones))];
  const B = (n) => {
    const b = findBone(bones, n);
    if (!b) throw new Error(`bone "${n}" not found`);
    return b;
  };

  // calibrate with rig.group detached and at the origin, so world space == rig.group space
  // (the player root sits wherever the player is when the model finishes loading)
  const gParent = g.parent;
  gParent?.remove(g);
  const savedR = g.rotation.clone(), savedP = g.position.clone();
  g.quaternion.identity(); g.position.set(0, 0, 0);
  g.add(holder);
  g.updateMatrixWorld(true);

  // ---- orient: up = hips->head, left = R arm -> L arm; want up=+Y, left=+X, fwd=+Z
  const wp = (b, v) => b.getWorldPosition(v);
  const up = wp(B(cfg.head), _a).sub(wp(B(cfg.hips), new THREE.Vector3())).normalize();
  const left = wp(B(cfg.armL), _b).sub(wp(B(cfg.armR), new THREE.Vector3()));
  left.addScaledVector(up, -left.dot(up)).normalize();
  const fwd = new THREE.Vector3().crossVectors(left, up);
  const basis = new THREE.Matrix4().makeBasis(left, up, fwd); // model axes -> world
  holder.quaternion.setFromRotationMatrix(basis).invert();
  g.updateMatrixWorld(true);

  // ---- scale + ground: soles at y=0 (rig.group's origin is the feet), height = cfg.height
  // skinned vertices in world space (computeBoundingBox ignores the armature's own scale)
  const box = new THREE.Box3();
  const vtx = new THREE.Vector3();
  for (const m of skinnedMeshes) {
    const n = m.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 5) box.expandByPoint(m.localToWorld(m.getVertexPosition(i, vtx)));
  }
  const s = cfg.height / (box.max.y - box.min.y);
  holder.scale.setScalar(s);
  holder.position.set(-(box.min.x + box.max.x) / 2 * s, -box.min.y * s, -(box.min.z + box.max.z) / 2 * s);
  g.updateMatrixWorld(true);

  // ---- calibrate rest pose in rig.group space (rig.group is at identity here)
  const modelQ = (o, out) => o.getWorldQuaternion(out);
  const drive = new Map(); // bone -> { rest: Quaternion (model space), get(q) }
  const dirTo = (bone, child, out) => wp(child, out).sub(wp(bone, new THREE.Vector3())).normalize();
  const upperArms = new Set([B(cfg.armL), B(cfg.armR)]);
  const aligns = new Map(); // limb bone -> its rest alignment

  for (const [name, getDriver] of cfg.limbs) {
    const bone = B(name);
    const child = bone.children.find((c) => c.isBone && c.position.lengthSq() > 1e-4);
    const rest = modelQ(bone, new THREE.Quaternion());
    // rest direction: straight down like the box rig; upper arms splay out a little so
    // the hands clear the hips (the skinned bodies are narrower than the box hero)
    const side = Math.sign(wp(bone, _b).x);
    _b.set(upperArms.has(bone) ? side * cfg.armSplay : 0, -1, 0).normalize();
    const align = new THREE.Quaternion().setFromUnitVectors(dirTo(bone, child, _a), _b);
    rest.premultiply(align);
    aligns.set(bone, align);
    const driver = getDriver(rig);
    drive.set(bone, { rest, get: (out) => relQuat(driver, g, out) });
  }
  // wrists / ankles keep their bind angle to the limb they hang from, then add the driver's bend
  for (const [name, getDriver, parentName] of cfg.ends ?? []) {
    const bone = findBone(bones, name);
    const align = aligns.get(findBone(bones, parentName));
    if (!bone || !align) continue;
    const rest = modelQ(bone, new THREE.Quaternion()).premultiply(align);
    const driver = getDriver(rig);
    drive.set(bone, { rest, get: (out) => relQuat(driver, g, out) });
  }
  const spineDrivers = { hips: rig.hips, torso: rig.torso, head: rig.head };
  const spineParent = { hips: null, torso: rig.hips, head: rig.torso };
  for (const [name, key, frac] of cfg.spine) {
    const bone = findBone(bones, name);
    if (!bone) continue;
    const rest = modelQ(bone, new THREE.Quaternion());
    const driver = spineDrivers[key], parent = spineParent[key];
    drive.set(bone, {
      rest,
      get: (out) => {
        relQuat(driver, g, out);
        if (frac < 1 && parent) {
          out.slerp(relQuat(parent, g, _q2), 1 - frac);
          // Round the lumbar region without changing the chest or head endpoint.
          if (key === 'torso') {
            const curve = Math.sin(Math.PI * frac);
            out.multiply(_q2.setFromEuler(_e.set(
              curve * (0.14 * driver.rotation.x + 0.018 * rig.breath),
              -curve * driver.rotation.y * 0.13, curve * driver.rotation.z * 0.12)));
          }
        }
        return out;
      },
    });
  }

  // ---- collarbones: lift past shoulder height and roll forward with the reach, so raised
  // arms do not hinge on a frozen shoulder. The arm bones keep their own model-space rotation.
  const collarLift = (armUp) => Math.max(0, armUp + 0.45) * 0.39;
  for (const [side, arm, out] of [['L', rig.armR, 1], ['R', rig.armL, -1]]) {
    const bone = findBone(bones, cfg.clavicles[side]);
    if (!bone) continue;
    const rest = modelQ(bone, new THREE.Quaternion());
    drive.set(bone, {
      rest,
      get: (q) => {
        _a.set(0, -1, 0).applyQuaternion(arm.pivot.quaternion); // where the upper arm points
        const lift = collarLift(_a.y) + rig.breath * 0.022;
        relQuat(rig.torso, g, q);
        return q.multiply(_q2.setFromEuler(_e.set(0, -out * _a.z * 0.3, out * lift)));
      },
    });
  }

  // ---- hands and contacts, measured in the bind pose
  const box2side = ['R', 'L']; // box side 0 is the model's right
  const limbOf = (j) => B(cfg.limbs[j][0]);
  const arms = [{ upper: limbOf(2), lower: limbOf(3) }, { upper: limbOf(0), lower: limbOf(1) }];
  const legs = [{ upper: limbOf(6), lower: limbOf(7) }, { upper: limbOf(4), lower: limbOf(5) }];
  arms[0].end = B(cfg.ends[1][0]); arms[1].end = B(cfg.ends[0][0]);
  legs[0].end = B(cfg.ends[3][0]); legs[1].end = B(cfg.ends[2][0]);
  legs[0].toeBone = findBone(bones, cfg.toes.R); legs[1].toeBone = findBone(bones, cfg.toes.L);
  const chain = (names) => names.map((n) => findBone(bones, n)).filter(Boolean);
  const hands = box2side.map((s, i) => createHand(
    arms[i].end, arms[i].lower,
    cfg.fingers[s].map(chain).filter((c) => c.length), chain(cfg.thumbs[s]), i === 0 ? -1 : 1, skinnedMeshes,
  ));

  // worked out now, so that nobody's first catch of a bar waits for it
  for (const h of hands) for (const radius of [GRIP_RADIUS, MAST_ARM_RADIUS]) h.onBar(radius);

  // helpers keep their bind offset from the bone they shadow:
  // helper = leaderNow * leaderBind^-1 * helperBind
  const follow = new Map(); // bone -> { lead: drive entry, offset }
  for (const [name, leaderName] of cfg.follow) {
    const bone = findBone(bones, name);
    const leader = B(leaderName);
    if (!bone) continue;
    const offset = modelQ(leader, new THREE.Quaternion()).invert().multiply(modelQ(bone, new THREE.Quaternion()));
    follow.set(bone, { lead: drive.get(leader), leader, offset });
  }

  // roots of the bone forest that hold driven bones, with the constant rotation above each
  const rootOf = (b) => { while (b.parent?.isBone) b = b.parent; return b; };
  const roots = [...new Set([...drive.keys(), ...follow.keys()].map(rootOf))]
    .map((bone) => ({ bone, baseQ: modelQ(bone.parent, new THREE.Quaternion()) }));
  // hip bob moves the root above the hips (driver metres -> root-parent units)
  const bobRoot = roots.find((r) => r.bone === rootOf(B(cfg.hips)));
  const hipRest = bobRoot.bone.position.clone();
  const parentWorldScale = new THREE.Vector3();
  bobRoot.bone.parent.getWorldScale(parentWorldScale);
  const toRootParent = bobRoot.baseQ.clone().invert(); // rig.group axes -> root-parent space
  const hipOffset = new THREE.Vector3();

  // trunk parts the hands must not sink into: each thigh, the hips and the rib cage
  const armBones = new Set();
  for (const a of arms) a.upper.parent.traverse((b) => armBones.add(b));
  const hipBone = B(cfg.hips), headBone = B(cfg.head);
  const chest = B(cfg.spine.filter(([, key]) => key === 'torso').pop()[0]);
  // Mark the anatomical groups once on the cloned rig for displaced pose echoes.
  chest.userData.glitchPart = 1;
  headBone.userData.glitchPart = 2;
  arms.forEach(({ upper }, i) => {
    const collar = findBone(bones, cfg.clavicles[box2side[i]]);
    if (collar) collar.userData.glitchPart = 3 + i;
    upper.userData.glitchPart = 5 + i;
  });
  const legBones = new Set();
  for (const l of legs) l.upper.traverse((b) => legBones.add(b));
  const trunk = (b) => !armBones.has(b) && !legBones.has(b);
  const lead = new Map(cfg.follow.map(([name, leader]) => [findBone(bones, name), B(leader)]));
  const thighOf = (leg) => (b) => {
    for (b = lead.get(b) ?? b; b; b = b.parent) { if (b === leg.lower) return false; if (b === leg.upper) return true; }
    return false;
  };
  const lowered = new THREE.Vector3();
  for (const arm of arms) {
    arm.lowerPainted = (paintedPose(arm.lower, skinnedMeshes) ?? arm.lower.quaternion.clone()).invert();
    arm.endPainted = (paintedPose(arm.end, skinnedMeshes) ?? arm.end.quaternion.clone()).invert();
    arm.upperPainted = (paintedPose(arm.upper, skinnedMeshes) ?? arm.upper.quaternion.clone()).invert();
    arm.upperAlong = arm.lower.position.clone().normalize();
    arm.paintedTurn = cfg.paintedTurn?.[arms.indexOf(arm)] ?? 0;
    arm.upperTwist = arm.upper.children.find((b) => b.name === `${arm.upper.name}Roll`);
    arm.lowerTwist = arm.lower.children.find((b) => b.name === `${arm.lower.name}Roll`);
  }
  // Calibrate each hinge in its own Blender bone frame. The retargeted
  // neutral pose bends around model X, including rigs with rolled bones.
  for (const limb of [...legs, ...arms]) {
    const axis = bone => new THREE.Vector3(1, 0, 0).applyQuaternion(drive.get(bone).rest.clone().invert());
    limb.upperAxis = axis(limb.upper);
    limb.lowerAxis = axis(limb.lower);
  }
  const contacts = createBodyContacts({
    rig, meshes: skinnedMeshes, legs, arms, hands, headBone, chest, hipBone, airToes: cfg.airToes,
    extraGuards: cfg.collarTips?.map(point => ({
      bone: chest, offset: chest.worldToLocal(model.localToWorld(new THREE.Vector3(...point))), radius: 0.014,
    })),
    volumes: [
      ...legs.map((l) => ({ bone: l.upper, to: l.lower, match: thighOf(l) })),
      { bone: hipBone, to: chest, below: cfg.skirt ?? 0.16, match: (b) => trunk(b) && !lead.has(b) },
      { bone: chest, to: headBone, match: trunk },
    ],
    hipRoot: {
      // Offsets in player metres, independent of the current flip and bank.
      lower(d) { this.shift(0, -d, 0); },
      shift(x, y, z) {
        lowered.set(x, y, z).applyQuaternion(_q.copy(g.quaternion).invert())
          .applyQuaternion(toRootParent).divideScalar(parentWorldScale.y);
        bobRoot.bone.position.add(lowered);
        bobRoot.bone.updateMatrixWorld(true);
      },
    },
  });
  const suit = dress(skinnedMeshes, rig, headBone, [...legs, ...arms], cfg.eyeY);
  const cloth = cfg.cloth && createCloth({
    chains: cfg.cloth.chains.map(chain).filter((c) => c.length), meshes: skinnedMeshes, legs, cfg: cfg.cloth,
  });
  // helpers that are not children of the bone they shadow must be re-aimed once IK moves it
  const loose = [...follow].map(([bone, f]) => ({ bone, leader: f.leader, offset: f.offset }))
    .filter(({ bone, leader }) => { for (let b = bone; b; b = b.parent) if (b === leader) return false; return true; });

  g.rotation.copy(savedR); // the angles themselves: hero.js carries on from them, and a head-down turn has two sets
  g.position.copy(savedP);
  gParent?.add(g);

  // ---- hand anchors (embers / web origin) move to the skinned hands
  rig.gauntlets.forEach((obj, i) => {
    B(cfg.hands[i]).add(obj);
    obj.position.fromArray(cfg.palm);
    obj.rotation.set(0, 0, 0);
    obj.scale.setScalar(1);
  });

  // ---- raised arms: the box rig lifts an arm by swinging it forward and up, which leaves the
  // upper arm half a turn round from the pose its skin was painted in, and the shoulder wrings.
  // Turn the whole arm back about its own length, as a real shoulder does on the way up.
  const raised = arms.map(({ upper, lower }, i) => ({
    upper, arm: i === 0 ? rig.armL : rig.armR, side: i === 0 ? 1 : -1,
    painted: paintedPose(upper, skinnedMeshes)?.invert(),
    axis: lower.position.clone().normalize(),
    twist: Math.PI / 2, // how far round it reads now
    turn: 0, // how much of that is taken back
  })).filter((r) => r.painted && r.upper === arms[r.side > 0 ? 0 : 1].lower.parent);
  function unwringShoulders(dt) {
    const most = 14 * dt; // rad: an arm thrown up in a few frames still turns over smoothly
    for (const r of raised) {
      const { upper, arm, side, painted, axis } = r;
      const up = _a.set(0, -1, 0).applyQuaternion(arm.pivot.quaternion).y;
      const w = THREE.MathUtils.smoothstep(up, 0.25, 0.85);
      if (w <= 0 && Math.abs(r.turn) < 1e-3) { // arms going up start near a quarter turn
        r.twist = Math.PI / 2;
        r.turn = 0;
        continue;
      }
      _q.multiplyQuaternions(painted, upper.quaternion);
      const twist = 2 * Math.atan2(_b.set(_q.x, _q.y, _q.z).dot(axis), _q.w) * side;
      // the same turn can be read either way round: stay with the last reading, so the arm never snaps
      r.twist += Math.atan2(Math.sin(twist - r.twist), Math.cos(twist - r.twist));
      const onWeb = rig.contact.webHand === (side > 0 ? 0 : 1);
      // the last reading can be whole turns out after a soar or a flip. On the web it is always near
      // a half turn, so read it there and the shoulder ends up the same whatever came before.
      if (onWeb) r.twist = THREE.MathUtils.euclideanModulo(r.twist, Math.PI * 2);
      // turning a bent arm carries the hand sideways, so do less of it
      const straight = 1 - THREE.MathUtils.smoothstep(Math.abs(arm.fore.rotation.x), 0.5, 1.4);
      let turn = -r.twist * w * (0.5 + 0.35 * straight);
      // The arm on the web keeps its outer side out: taken all the way back, the suit's outer
      // panels end up against the head and stop lining up with the forearm and the palm. So it
      // only loses what the shoulder cannot carry, which is more as the arm trails behind.
      if (onWeb) turn = Math.max(turn, -Math.max(0, r.twist - WEB_SHOULDER) * w);
      r.turn -= Math.round((r.turn - turn) / (Math.PI * 2)) * Math.PI * 2; // the short way there
      r.turn += THREE.MathUtils.clamp(turn - r.turn, -most, most);
      upper.quaternion.multiply(_q.setFromAxisAngle(axis, r.turn * side));
    }
  }

  // reused per-frame quaternions to avoid allocs in the recursion
  const pool = [];
  let poolI = 0;
  // IK owns the final perch angles. Carry them through the first frames of
  // standing or launching so releasing the contacts cannot pop the limbs.
  const joints = [...arms, ...legs].flatMap(({ upper, lower, end }) =>
    [upper, lower, end].map(bone => ({ bone, from: new THREE.Quaternion(), previous: new THREE.Quaternion() })));
  let releaseTime = 0, havePose = false;
  // A contact can change the IK bend plane in one frame. Bound only the
  // excess local rotation, leaving ordinary motion and settled holds exact.
  // Track the displayed pose, including any perch release, before cloth and
  // twist helpers read the skeleton.
  function blendContacts(dt) {
    const perched = rig.contact.perch;
    releaseTime = perched ? 0.18 : Math.max(0, releaseTime - dt);
    const weight = perched ? 0 : THREE.MathUtils.smoothstep(releaseTime, 0, 0.18);
    const step = 24 * dt; // radians, a half turn in ~130 ms
    let changed = weight > 0;
    for (const { bone, previous, from } of joints) {
      const q = bone.quaternion;
      if (weight > 0) q.slerp(from, weight);
      if (havePose && previous.angleTo(q) > step) {
        q.copy(previous.rotateTowards(q, step));
        changed = true;
      } else previous.copy(q);
      if (perched) from.copy(q);
    }
    havePose = true;
    if (changed) g.updateMatrixWorld(true);
  }

  function apply(bone, parentQ) {
    const d = drive.get(bone);
    if (d) {
      d.get(_q).multiply(d.rest);
      bone.quaternion.copy(parentQ).invert().multiply(_q);
    } else {
      const f = follow.get(bone);
      if (f) {
        f.lead.get(_qf).multiply(f.lead.rest).multiply(f.offset);
        bone.quaternion.copy(parentQ).invert().multiply(_qf);
      }
    }
    const mine = pool[poolI] ??= new THREE.Quaternion();
    poolI++;
    mine.multiplyQuaternions(parentQ, bone.quaternion);
    for (const c of bone.children) if (c.isBone) apply(c, mine);
  }
  // The collarbones above follow the box rig's arms. Once a hand has been put on a wall, a web or a bar, they follow
  // the arm that is really there: a raised arm on a low collarbone pinches the skin over the shoulder to a neck.
  const collars = box2side.map((s, i) => ({ bone: findBone(bones, cfg.clavicles[s]), arm: arms[i], box: i === 0 ? rig.armL : rig.armR, out: i === 0 ? -1 : 1, extra: 0 }))
    .filter(({ bone, arm }) => bone && bone === arm.upper.parent);
  const chestQ = new THREE.Quaternion(), wristP = new THREE.Vector3(), wristQ = new THREE.Quaternion();
  function liftCollars(dt) {
    relQuat(rig.torso, g, chestQ).premultiply(g.getWorldQuaternion(_q));
    for (const c of collars) {
      const { bone, arm, box, out } = c;
      arm.lower.getWorldPosition(_a).sub(arm.upper.getWorldPosition(_b)).normalize().applyQuaternion(_q.copy(chestQ).invert());
      const extra = collarLift(_a.y) - collarLift(_b.set(0, -1, 0).applyQuaternion(box.pivot.quaternion).y);
      c.extra += THREE.MathUtils.clamp(extra - c.extra, -8 * dt, 8 * dt);
      if (Math.abs(c.extra) < 1e-3) continue;
      arm.end.getWorldPosition(wristP); arm.end.getWorldQuaternion(wristQ);
      _q.setFromAxisAngle(_a.set(0, 0, 1).applyQuaternion(chestQ), out * c.extra).multiply(bone.getWorldQuaternion(_qf));
      bone.quaternion.copy(bone.parent.getWorldQuaternion(_qf)).invert().multiply(_q);
      bone.updateMatrixWorld(true);
      contacts.reachAgain(arm, wristP, wristQ);
    }
  }
  const twisted = arms.filter((arm) => arm.upperTwist && arm.lowerTwist);
  // The blend passes through bends no wrist has; take those out without turning the hand faster than the blend may.
  function settleWrist(arm, dt) {
    limitWrist(arm);
    const q = arm.end.quaternion, most = 24.5 * dt;
    if (arm.shown && arm.shown.angleTo(q) > most) q.copy(arm.shown.rotateTowards(q, most));
    (arm.shown ??= new THREE.Quaternion()).copy(q);
    arm.end.updateMatrixWorld(true);
  }
  let twosAcc = 0;
  let twosInitialized = false;
  return {
    holder,
    arms: twisted,
    webEnd: (p) => contacts.webEnd(p),
    dispose() { suit?.dispose(); },
    update(dt, distance) {
      // Optional Spider-Verse "Animated on Twos" (12fps character pose stepping while camera/city stay 60fps)
      if (suitSettings.onTwos && dt > 0 && twosInitialized) {
        twosAcc += dt;
        const step = 1 / 12;
        if (twosAcc < step) return;
        const stepped = twosAcc;
        twosAcc %= step;
        dt = stepped;
      } else {
        twosAcc = 0;
        twosInitialized = true;
      }
      suit?.update(dt, distance);
      hands.forEach((h, i) => h.pose(rig.contact.hands[i].shape, dt, rig.contact.hands[i].radius, rig.contact.hands[i].across));
      poolI = 0;
      for (const r of roots) apply(r.bone, r.baseQ);
      unwringShoulders(dt);
      // hip bob, sway and wall hug: driver metres -> root-parent units
      hipOffset.copy(rig.hips.position).setY(rig.hips.position.y - HIPS_REST_Y)
        .applyQuaternion(toRootParent).divideScalar(parentWorldScale.y);
      bobRoot.bone.position.copy(hipRest).add(hipOffset);
      contacts.update(dt);
      liftCollars(dt);
      for (const arm of twisted) limitArm(arm);
      blendContacts(dt);
      for (const arm of twisted) { settleWrist(arm, dt); spreadRoll(arm); }
      contacts.clearFloor();
      for (const { bone, leader, offset } of loose) {
        leader.getWorldQuaternion(_q).multiply(offset);
        bone.quaternion.copy(bone.parent.getWorldQuaternion(_qf)).invert().multiply(_q);
      }
      cloth?.update(dt, contacts.scale, rig.contact.mode === 'ground' ? contacts.floor : -Infinity, contacts.wall, contacts.ledge, contacts.seat);
    },
  };
}
