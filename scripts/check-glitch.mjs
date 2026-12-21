import { glitchEnvelope, GLITCH_HITS, GLITCH_SECONDS } from '../src/glitchTiming.js';
import { synthesizeGlitch } from '../src/audio/dimensionalGlitch.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDimensionalGlitch } from '../src/render/dimensionalGlitch.js';

const calm = { matches: false };
globalThis.window = { matchMedia: () => calm };
const root = new THREE.Group();
function suit() {
  const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry());
  const bones = [0, 1, 2, 3, 5].map(part => {
    const bone = new THREE.Bone();
    bone.userData.glitchPart = part;
    mesh.add(bone);
    return bone;
  });
  mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
  return mesh;
}
const player = { object: root, skinId: null };
const pulses = [];
let sounds = 0, stops = 0;
const fx = createDimensionalGlitch(player,
  { triggerGlitch: seconds => pulses.push(seconds) },
  { glitch: (seconds, id) => {
    assert.equal(seconds, GLITCH_SECONDS);
    assert.equal(id, player.skinId);
    sounds++;
    return () => stops++;
  } });
let current;
function switchTo(id) {
  current?.removeFromParent();
  current = suit();
  root.add(current);
  player.skinId = id;
  fx.update(1 / 60);
  return current;
}
fx.update(0);
switchTo('miles');
fx.update(1 / 60);
const old = switchTo('gwen');
const mesh = switchTo('noir');
assert.deepEqual(pulses, [GLITCH_SECONDS, GLITCH_SECONDS]);
assert.equal(sounds, 2);
assert.equal(stops, 1);
assert.equal(root.children.length, 4);
const [, frozen, delayed, live] = root.children;
assert.equal(frozen.geometry, old.geometry);
assert.equal(delayed.geometry, mesh.geometry);
assert.equal(live.skeleton, mesh.skeleton);
assert.notEqual(delayed.skeleton, mesh.skeleton);
assert.equal(new Set(delayed.skeleton.bones.map(b => b.matrixWorld.elements[12])).size, 5);
mesh.skeleton.bones[0].position.y = 2;
root.position.x = 12;
fx.update(0.05);
assert.equal(delayed.skeleton.bones[0].matrixWorld.elements[13], 0);
assert.equal(frozen.skeleton.bones[0].matrixWorld.elements[12], 12);
fx.update(0.05);
assert.equal(delayed.skeleton.bones[0].matrixWorld.elements[13], 0);
mesh.skeleton.bones[0].position.y = 3;
fx.update(0.09);
assert.equal(delayed.skeleton.bones[0].matrixWorld.elements[13], 2);
assert.equal(frozen.skeleton.bones[0].matrixWorld.elements[13], 0);
fx.update(GLITCH_SECONDS);
assert.deepEqual(root.children, [mesh]);
fx.play({ seconds: 1, audio: false });
assert.equal(stops, 2);
fx.update(0.48);
assert.equal(sounds, 2);
assert.equal(root.children[1].material.uniforms.amount.value, glitchEnvelope(0.48));
assert.ok(glitchEnvelope(0.48) > glitchEnvelope(0.30));
calm.matches = true;
fx.update(0.01);
switchTo('peter');
assert.deepEqual(root.children, [current]);
assert.deepEqual(pulses, [GLITCH_SECONDS, GLITCH_SECONDS, 1]);
console.log('ok  old suit, delayed bones, independent body offsets, replay, story cue and reduced motion');

for (const sampleRate of [44100, 48000, 96000]) {
  const length = Math.round(sampleRate * GLITCH_SECONDS);
  const responses = [];
  for (const id of ['miles', 'gwen', 'noir', 'peter', 'prowler']) {
    const channels = [new Float32Array(length), new Float32Array(length)];
    synthesizeGlitch({ sampleRate, length, getChannelData: i => channels[i] }, id);
    assert.notDeepEqual(...channels);
    const response = channels[0].subarray(Math.round(length * GLITCH_HITS[3][0]));
    for (const earlier of responses) assert.notDeepEqual(response, earlier);
    responses.push(response);
    for (const channel of channels) {
      assert.ok(channel.every(x => Math.abs(x) < 0.6));
      for (const [start, strength] of GLITCH_HITS) {
        assert.equal(glitchEnvelope(start), strength);
        const i = Math.round(start * length);
        assert.ok(channel.subarray(i, i + 500).some(x => Math.abs(x) > 0.06));
      }
      assert.ok(channel.subarray(length * 0.27, length * 0.339).every(x => x === 0));
      assert.ok(channel.subarray(length * 0.914, length * 0.93).some(x => Math.abs(x) > 0.18));
      assert.equal(Math.abs(channel.at(-1)), 0);
    }
  }
}
console.log('ok  five stereo signatures, headroom, silence and closing snap at 44.1, 48 and 96 kHz');
