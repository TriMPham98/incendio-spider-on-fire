import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { animate, buildHero, MOVE } from '../src/player/hero.js';
import { HANGS } from '../src/player/poses.js';
import { createCharacterSkin } from '../src/player/characterRig.js';
import { LIMITS, measureArm } from '../src/player/armJoints.js';

// Every hero upside down on a web: the skin of each fist and foot that holds the line has to lie on it,
// neither beside it nor through it. Measured on the skinned models themselves.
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
  assert.match(url.pathname, /^\/models\/\w+\.glb$/);
  return new Response(await readFile(new URL('../public' + url.pathname, import.meta.url)));
};

const NEAR = 0.006, DEEP = 0.008; // m
let failed = 0;
const check = (what, value, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${value}`); if (!ok) failed++; };
const mm = (x) => `${(x * 1000).toFixed(1)} mm`;
const only = process.argv[2]?.split(',');

for (const charId of only ?? ['miles', 'gwen', 'peter', 'noir', 'prowler']) {
  const rig = buildHero(), root = new THREE.Group();
  root.add(rig.group);
  let skin;
  await new Promise((resolve) => { skin = createCharacterSkin(rig, { onChange: resolve }); skin.set(charId); });
  const meshes = [];
  root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  // the skin that goes with each hand and foot
  const footBones = [];
  root.traverse((o) => { if (o.isBone && /^(foot[LR]|LeftFoot|RightFoot|Bip001_?[LR]_?Foot)/i.test(o.name)) footBones.push(o); });
  const inside = (b, top) => { for (; b; b = b.parent) if (b === top) return true; return false; };
  root.updateMatrixWorld(true);
  footBones.sort((a, b) => a.getWorldPosition(new THREE.Vector3()).x - b.getWorldPosition(new THREE.Vector3()).x);
  const part = (test) => meshes.flatMap((m) => {
    const J = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight, out = [];
    for (let i = 0; i < J.count; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (W.getComponent(i, k) > W.getComponent(i, best)) best = k;
      if (test(m.skeleton.bones[J.getComponent(i, best)])) out.push([m, i]);
    }
    return out;
  });
  const tops = footBones.map((f) => new THREE.Vector3(0, 1, 0).applyQuaternion(f.getWorldQuaternion(new THREE.Quaternion()).invert())); // standing flat
  const { arms } = skin;
  const fingers = arms.map((a) => [-1, 0, 1, 2, 3].map((f) => {
    const bones = a.hand.joints.filter((j) => j.finger === f).map((j) => j.bone);
    return part((b) => bones.some((x) => inside(b, x)));
  }));
  const palms = arms.map((a) => part((b) => inside(b, a.end)));
  const feet = footBones.map((f) => part((b) => inside(b, f) || b === f.parent)); // the ankle belongs to the shin

  for (const swingHand of [0, 1]) for (const [side, reach] of [[0.1, 4], [-0.6, 9]]) {
    const anchor = new THREE.Vector3(side, 1 + reach, 0.2 + side * 0.3), hang = HANGS[charId];
    let last = null, jump = 0, slowest = 0;
    const p = new THREE.Vector3();
    for (let i = 0; i < 240; i++) {
      const t0 = performance.now();
      animate(rig, 1 / 60, { charId, time: i / 60, grounded: false, swinging: true, swingHand, swingAge: 1 + i / 60, swingLatchAge: 1 + i / 60,
        swingLatched: true, anchor, tension: 1, tilt: 0, hSpeed: 0, vy: 0, vz: 0, move: i < 30 ? MOVE.NONE : MOVE.HANG, moveU: 0 });
      skin.update(1 / 60);
      slowest = Math.max(slowest, performance.now() - t0);
      root.updateMatrixWorld(true);
      if (i > 100) { // settled: nothing may twitch
        const now = [...arms.map((a) => a.end), ...footBones].map((b) => b.getWorldPosition(new THREE.Vector3()));
        if (last) now.forEach((q, k) => { jump = Math.max(jump, q.distanceTo(last[k])); });
        last = now;
      }
    }
    const end = arms[swingHand].end.getWorldPosition(new THREE.Vector3());
    skin.webEnd(end);
    const dir = anchor.clone().sub(end).normalize(), r = rig.contact.lineRadius;
    const gap = (points) => {
      let least = Infinity;
      for (const [m, i] of points) {
        m.localToWorld(m.getVertexPosition(i, p)).sub(end);
        least = Math.min(least, p.addScaledVector(dir, -p.dot(dir)).length() - r);
      }
      return least;
    };
    const name = `${charId}, web in hand ${swingHand}, ${reach} m up:`;
    for (const i of [0, 1]) {
      if (hang.arm && i !== swingHand) continue;
      const gaps = fingers[i].map(gap);
      const deep = gap(palms[i]);
      check(`${name} hand ${i} fingers on the web`, gaps.map(mm).join(', '), gaps.every((g) => g < NEAR));
      check(`${name} hand ${i} not through it`, mm(deep), deep > -DEEP);
      const m = measureArm(arms[i], {});
      check(`${name} wrist ${i} bent back/sideways`, [m.extension, m.deviation].map((a) => `${THREE.MathUtils.radToDeg(a).toFixed(0)} deg`).join(', '),
        Math.abs(m.extension) < LIMITS.flexion && Math.abs(m.deviation) < LIMITS.deviation + 0.01);
    }
    hang.feet.forEach((f, i) => {
      if (!f) return;
      const d = gap(feet[i]);
      // 90 standing, 0 with the sole in line with the shin, less than that and the ankle is broken
      const foot = footBones[i], at = (b) => b.getWorldPosition(new THREE.Vector3());
      const top = tops[i].clone().applyQuaternion(foot.getWorldQuaternion(new THREE.Quaternion()));
      const left = -THREE.MathUtils.radToDeg(Math.asin(at(foot).sub(at(foot.parent)).normalize().dot(top)));
      check(`${name} foot ${i} short of pointing dead straight`, `${left.toFixed(0)} deg`, left > 15);
      check(`${name} foot ${i} on the web`, mm(d), Math.abs(d) < NEAR);
    });
    check(`${name} hands and feet hold still (per frame)`, mm(jump), jump < 0.006);
    if (process.env.TIMES) console.log('slowest frame', slowest.toFixed(1), 'ms');
  }
}
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
