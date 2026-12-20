import * as THREE from 'three';

// ===========================================================================
// Finger poses. Angles are absolute curls (radians toward the palm) measured from a
// flat hand, so the same shapes fit every skeleton whatever its bind pose.
// Per finger: [knuckle, middle joint, tip joint]. Thumb curls are added to the bind pose.
// ===========================================================================
const SHAPES = {
  //        index              middle             ring               pinky              thumb  spread
  relax: [[0.22, 0.35, 0.2], [0.3, 0.42, 0.25], [0.38, 0.48, 0.28], [0.42, 0.5, 0.3], 0.1, 0],
  limp:  [[0.3, 0.5, 0.28], [0.42, 0.6, 0.32], [0.52, 0.68, 0.36], [0.6, 0.72, 0.38], 0.22, -0.08], // hanging off a knee
  loose: [[0.65, 0.9, 0.5], [0.75, 1.0, 0.55], [0.82, 1.05, 0.55], [0.85, 1.0, 0.5], 0.3, 0], // running
  fist:  [[1.35, 1.6, 0.9], [1.4, 1.65, 0.9], [1.42, 1.65, 0.9], [1.42, 1.6, 0.9], 0.55, 0],
  grip:  [[1.0, 1.3, 0.7], [1.05, 1.35, 0.75], [1.1, 1.35, 0.75], [1.1, 1.3, 0.7], 0.45, 0], // on the web line
  thwip: [[0.0, 0.05, 0.0], [1.15, 1.45, 0.7], [1.15, 1.45, 0.7], [0.0, 0.08, 0.0], -0.15, 0.08],
  point: [[0.0, 0.03, 0.0], [1.35, 1.6, 0.9], [1.4, 1.65, 0.9], [1.4, 1.6, 0.9], 0.5, 0],
  reach: [[0.22, 0.34, 0.22], [0.20, 0.32, 0.22], [0.26, 0.38, 0.24], [0.32, 0.42, 0.26], -0.10, 0.22], // fanned spider peel/reach mid-swing
  splay: [[-0.06, 0.16, 0.14], [-0.08, 0.16, 0.14], [-0.06, 0.16, 0.14], [-0.02, 0.18, 0.14], -0.34, 0.36], // wide 5-finger spider spread
  lip: [[1.3, 0.22, 0.12], [1.36, 0.2, 0.12], [1.34, 0.24, 0.14], [1.26, 0.28, 0.16], -0.1, 0.14], // hooked over a ledge
  blade: [[0.03, 0.06, 0.04], [0.02, 0.06, 0.04], [0.04, 0.08, 0.05], [0.06, 0.1, 0.06], 0.18, -0.02], // flat knife-hand slicing the air
};
const SPREAD = [1.0, 0.25, -0.45, -1.15]; // index toward the thumb ... pinky away from it

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/**
 * Hand axes plus finger joints for one hand. Call while the model is in its bind pose.
 * `outward` is +1 for the model's left hand (at +x when facing +z), -1 for its right.
 */
export function createHand(bone, forearm, fingers, thumb, outward) {
  const at = (b) => b.getWorldPosition(new THREE.Vector3());
  const boneQ = bone.getWorldQuaternion(new THREE.Quaternion());
  const origin = at(bone);

  // finger direction, thumb side, palm normal (world, bind pose)
  const along = fingers.length ? at(fingers[1]?.[0] ?? fingers[0][0]).sub(origin) : origin.clone().sub(at(forearm));
  along.normalize();
  const side = fingers.length > 1
    ? at(fingers[0][0]).sub(at(fingers[fingers.length - 1][0]))
    : new THREE.Vector3(0, 0, 1); // no fingers: A-pose palms face down, thumbs forward
  side.addScaledVector(along, -side.dot(along)).normalize();
  const palm = new THREE.Vector3().crossVectors(along, side).multiplyScalar(outward);

  const joints = [];
  const addChain = (chain, finger) => {
    let prev = along;
    const toward = palm.clone();
    if (finger < 0) toward.addScaledVector(side, -0.7).normalize(); // the thumb folds across the palm
    chain.forEach((b, i) => {
      const next = chain[i + 1] ?? b.children.find((c) => c.isBone);
      const dir = next ? at(next).sub(at(b)).normalize() : prev.clone();
      const axis = new THREE.Vector3().crossVectors(dir, toward).normalize();
      // curl already present in the bind pose, about the same axis
      const bindCurl = Math.atan2(_v.crossVectors(prev, dir).dot(axis), prev.dot(dir));
      const inv = b.getWorldQuaternion(new THREE.Quaternion()).invert();
      joints.push({
        bone: b, finger, i, last: i === chain.length - 1 && chain.length === 2,
        bind: b.quaternion.clone(),
        axis: axis.applyQuaternion(inv),
        spreadAxis: palm.clone().applyQuaternion(inv),
        bindCurl: finger < 0 ? 0 : bindCurl,
        cur: 0, curSpread: 0, fresh: true,
      });
      prev = dir;
    });
  };
  fingers.forEach((c, i) => addChain(c, i));
  if (thumb.length) addChain(thumb, -1);

  const inv = boneQ.clone().invert();
  return {
    bone,
    outward,
    along: along.clone().applyQuaternion(inv), // hand-local
    palm: palm.clone().applyQuaternion(inv),
    /** Ease the fingers toward a named shape. */
    pose(name, dt) {
      const s = SHAPES[name] ?? SHAPES.relax;
      const k = 1 - Math.exp(-dt * 22);
      for (const j of joints) {
        let curl, spread = 0;
        if (j.finger < 0) {
          curl = s[4] * (j.i === 0 ? 0.6 : 1);
          // abduct thumb wide away from the index finger when splaying/spreading the hand
          if (j.i === 0 && s[5] > 0) spread = s[5] * 1.35 * outward;
        } else {
          curl = s[j.finger][j.i] ?? 0;
          if (j.last) curl += s[j.finger][2] * 0.5; // two-joint fingers
          curl -= j.bindCurl;
          // palm x along = +side * outward, so +outward spreads index toward thumb and pinky away
          if (j.i === 0) spread = s[5] * SPREAD[j.finger] * outward;
        }
        if (j.fresh) { j.cur = curl; j.curSpread = spread; j.fresh = false; }
        j.cur += (curl - j.cur) * k;
        j.curSpread += (spread - j.curSpread) * k;
        j.bone.quaternion.copy(j.bind);
        if (j.i === 0 && j.curSpread) j.bone.quaternion.multiply(_q.setFromAxisAngle(j.spreadAxis, j.curSpread));
        j.bone.quaternion.multiply(_q.setFromAxisAngle(j.axis, j.cur));
      }
    },
    joints,
  };
}

const _basis = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _qa = new THREE.Quaternion();

/** World rotation that lays the palm against a surface (`into` = direction into it), fingers along `along`. */
export function palmToSurface(hand, into, along, out) {
  _v.copy(along).addScaledVector(into, -along.dot(into)).normalize();
  _x.crossVectors(_v, into);
  _basis.makeBasis(_x, _v, into);
  out.setFromRotationMatrix(_basis);
  _x.crossVectors(hand.along, hand.palm);
  _basis.makeBasis(_x, _w.copy(hand.along), hand.palm);
  return out.multiply(_qa.setFromRotationMatrix(_basis).invert());
}
