import { createPoseClock } from '../src/net/poseClock.js';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { animate, buildHero } from '../src/player/hero.js';
import { JUMP_PROFILES, JUMP_TRICKS, sampleJumpPose } from '../src/player/jumpData.js';
import { createJump } from '../src/player/jump.js';
import { createFootfalls } from '../src/player/footfalls.js';

const sample = (trick, u) => {
  const pose = {};
  sampleJumpPose(trick, u, pose);
  return pose;
};

// Exercise selection through the controller, including repeated jumps and a camera
// looking across the run. An automatic backflip needs a real change of direction.
for (const profile of Object.values(JUMP_PROFILES)) {
  const jump = createJump({
    grid: { raycast: () => null }, audio: {}, vfx: {}, getCharacter: () => profile.id,
  });
  const vel = new Vector3(), pos = new Vector3(0, 10, 0);
  const frame = (grounded, speed, direction = 1, rightAhead = false, sprint = true) => {
    vel.set(speed, 0, 0);
    jump.updateFree(1 / 60, {
      pos, vel, grounded, rightAhead, moveDir: new Vector3(direction, 0, 0),
      jumpPressed: true, sprint, hasInput: true, facing: Math.PI / 2, yaw: 0,
    });
    return JUMP_TRICKS[jump.activeId];
  };
  const forward = trick => assert(trick.keys.every(k => (k.flipPitch ?? 0) >= 0), trick.id);
  for (const right of [false, true]) {
    jump.reset();
    const stride = frame(true, 6, 1, right, false);
    assert.equal(stride.kind, 'ground');
    const p = sample(stride, 0.3);
    assert.equal(p.rLeg < p.lLeg, right, stride.id);
    assert((p.rLeg - p.lLeg) * (p.rArm - p.lArm) < 0, stride.id);
  }
  jump.reset();
  const leap = frame(true, 12);
  assert.equal(leap.kind, 'chain');
  forward(leap);
  for (let i = 0; i < 4; i++) {
    forward(frame(false, 12));
    const chain = frame(true, 12);
    assert.equal(chain.kind, 'chain');
    forward(chain);
  }
  forward(frame(false, 40, -1));
  if (profile.reverseTrick) {
    jump.reset();
    assert.equal(frame(false, 6, -1).id, profile.reverseTrick);
    assert(jump.reversing);
  }
  for (let i = 0; i < profile.swingTricks.length; i++) {
    jump.triggerSwingFlip();
    forward(JUMP_TRICKS[jump.activeId]);
  }
}

// Interpolation may carry speed through a key, but must never extend a joint
// past both authored endpoints (including channels omitted from a key).
for (const trick of Object.values(JUMP_TRICKS)) {
  for (let i = 1; i < trick.keys.length; i++) {
    const a = trick.keys[i - 1].t, b = trick.keys[i].t;
    const start = sample(trick, a), end = sample(trick, b);
    for (let j = 1; j < 20; j++) {
      const pose = sample(trick, a + (b - a) * j / 20);
      for (const [key, x] of Object.entries(pose)) {
        assert((x - start[key]) * (x - end[key]) <= 1e-8, trick.id + ' ' + key);
      }
    }
  }
}
const backflip = Object.values(JUMP_TRICKS).find(t => t.keys[1].flipPitch < -2);
const mid = backflip.keys[1].t;
const pitch = u => sample(backflip, u).flipPitch;
const incoming = pitch(mid) - pitch(mid - 0.001);
const outgoing = pitch(mid + 0.001) - pitch(mid);
assert(incoming < -0.003 && Math.abs(incoming - outgoing) < 0.0001);

for (const fps of [30, 60, 144]) {
  const rig = buildHero(), dt = 1 / fps;
  new Group().add(rig.group);
  const steps = [];
  const sounds = createFootfalls(rig, { footstep: (_, __, side) => steps.push(side) });
  let time = 0;
  function frame(state) {
    time += dt;
    animate(rig, dt, { time, tilt: 0, hSpeed: 12, vz: 12, sprint: true, ...state });
    sounds.update(state.grounded ? 'run' : null, 12);
  }
  for (let i = 0; i < fps * 2; i++) frame({ grounded: true });
  assert.equal(steps.length, 7);
  assert(steps.every((side, i) => !i || side === -steps[i - 1]));
  const phase = rig._phase;
  for (let i = 0; i <= Math.ceil(fps * backflip.duration); i++) {
    const u = Math.min(1, i / (fps * backflip.duration));
    frame({ grounded: false, jump: { id: backflip.id, u } });
    assert(Math.abs(rig.group.rotation.x - pitch(u)) < 0.01, 'backflip lost rotation at ' + fps);
  }
  const anchor = new Vector3(4, 14, 10);
  for (const zipping of [false, true]) {
    for (let i = 0; i < fps; i++) {
      const age = i * dt, latch = age - 0.12;
      frame({ grounded: false, swinging: true, anchor, zipping, swingAge: age,
        swingLatched: latch >= 0, swingLatchAge: latch, zipLatched: latch >= 0,
        zipLatchAge: latch, zipReleased: latch >= 0.46, zipReleaseAge: latch - 0.46 });
      assert.equal(rig._phase, phase);
      if (i === Math.round(0.1 * fps)) {
        assert(rig.armR.pivot.rotation.x < -1.5, 'late cast at ' + fps);
      }
      if (zipping && age > 0.9) assert(rig.armL.pivot.rotation.x > 0.6);
    }
  }
  frame({ grounded: true });
  assert.equal(steps.length, 7, 'extra footstep on landing');
  console.log('ok  run → backflip → swing → zip → land at', fps, 'fps');
}

for (const fps of [30, 60, 144]) {
  const dt = 1 / fps, rig = buildHero();
  new Group().add(rig.group);
  const pose = { hSpeed: 0, tilt: 0, grounded: false };
  animate(rig, dt, { ...pose, time: 0 });
  for (let i = 0; i <= Math.floor(mid * backflip.duration * fps); i++) {
    animate(rig, dt, { ...pose, time: i * dt, jump: { id: backflip.id, u: i * dt / backflip.duration } });
  }
  const before = rig.group.quaternion.clone();
  for (let i = 0; i < fps; i++) {
    animate(rig, dt, { ...pose, time: mid * backflip.duration + i * dt, grounded: true });
    assert(before.angleTo(rig.group.quaternion) <= 19 * dt, 'interrupted flip snapped on landing');
    before.copy(rig.group.quaternion);
  }
  assert(Math.abs(rig.group.rotation.x) < 0.01);

  const clock = createPoseClock();
  clock.sync(0, true);
  let last = 0;
  for (let i = 0; i < fps; i++) {
    if (i % 3 === 0) clock.sync(Math.max(0, i * dt + (i % 2 ? -0.07 : 0.04)), false);
    const u = clock.advance(dt, 1);
    assert(u >= last && u - last <= 2 * dt + 1e-8, 'remote animation jumped between packets');
    last = u;
  }
  assert(last > 0.9);
  clock.sync(0, true);
  assert.equal(clock.advance(dt, 1), dt);
}
