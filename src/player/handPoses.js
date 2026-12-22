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
  crawl: [[0.02, 0.3, 0.3], [0.0, 0.3, 0.3], [0.03, 0.32, 0.3], [0.08, 0.34, 0.3], -0.12, 0.13], // on the wall mid-climb: pressed on the fingertips, not fanned out
  peel: [[0.4, 0.62, 0.36], [0.46, 0.68, 0.4], [0.52, 0.72, 0.42], [0.56, 0.74, 0.42], 0.16, 0], // loose and trailing on the way to the next hold
  lip: [[1.3, 0.22, 0.12], [1.36, 0.2, 0.12], [1.34, 0.24, 0.14], [1.26, 0.28, 0.16], -0.1, 0.14], // hooked over a ledge
  blade: [[0.03, 0.06, 0.04], [0.02, 0.06, 0.04], [0.04, 0.08, 0.05], [0.06, 0.1, 0.06], 0.18, -0.02], // flat knife-hand slicing the air
};
const SPREAD = [1.0, 0.25, -0.45, -1.15]; // index toward the thumb ... pinky away from it

const BAR_SLANT = 0.4; // of the slant of the knuckles that a bar in the fingers takes up
const GAP = 0.0008; // m between the skin and a bar it lies on
const SKIN_POINTS = 260; // of a finger looked at while bending it
const CREASE = 0.012; // m past the knuckles, where a bar hangs in the fingers

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/**
 * Hand axes plus finger joints for one hand. Call while the model is in its bind pose.
 * `meshes`: what the hand's skin is in, so that it can be laid against things.
 * `outward` is +1 for the model's left hand (at +x when facing +z), -1 for its right.
 */
export function createHand(bone, forearm, fingers, thumb, outward, meshes = []) {
  const at = (b) => b.getWorldPosition(new THREE.Vector3());
  const boneQ = bone.getWorldQuaternion(new THREE.Quaternion());
  const origin = at(bone);

  // finger direction, thumb side, palm normal (world, bind pose)
  const knuckle = (k) => { // a hand recut on load is still aimed by the knuckles it was modelled with
    const p = bone.userData.knuckles?.[k];
    return p ? bone.localToWorld(new THREE.Vector3(...p)) : at(fingers[k][0]);
  };
  const along = fingers.length ? knuckle(fingers[1] ? 1 : 0).sub(origin) : origin.clone().sub(at(forearm));
  along.normalize();
  const side = fingers.length > 1
    ? knuckle(0).sub(knuckle(fingers.length - 1))
    : new THREE.Vector3(0, 0, 1); // no fingers: A-pose palms face down, thumbs forward
  side.addScaledVector(along, -side.dot(along)).normalize();
  const palm = new THREE.Vector3().crossVectors(along, side).multiplyScalar(outward);

  const joints = [], chains = [];
  const addChain = (chain, finger) => {
    let prev = along;
    const links = [];
    chains.push({ finger, links });
    const toward = palm.clone();
    if (finger < 0) toward.addScaledVector(side, -0.7).normalize(); // the thumb folds across the palm
    chain.forEach((b, i) => {
      const next = chain[i + 1] ?? b.children.find((c) => c.isBone);
      const dir = next ? at(next).sub(at(b)).normalize() : prev.clone();
      const axis = new THREE.Vector3().crossVectors(dir, toward).normalize();
      // curl already present in the bind pose, about the same axis
      const bindCurl = Math.atan2(_v.crossVectors(prev, dir).dot(axis), prev.dot(dir));
      const inv = b.getWorldQuaternion(new THREE.Quaternion()).invert();
      const from = at(b), length = next ? at(next).distanceTo(from) : links[i - 1].bone.length() * 0.8;
      links.push({ from, bone: dir.clone().multiplyScalar(length), axis: axis.clone() });
      joints.push({
        bone: b, finger, i, last: i === chain.length - 1 && chain.length === 2,
        bind: b.quaternion.clone(),
        axis: axis.applyQuaternion(inv),
        spreadAxis: palm.clone().applyQuaternion(inv),
        bindCurl: finger < 0 ? 0 : bindCurl,
        cur: 0, curSpread: 0, fresh: true,
      });
      links[i].joint = joints[joints.length - 1];
      prev = dir;
    });
  };
  fingers.forEach((c, i) => addChain(c, i));
  if (thumb.length) addChain(thumb, -1);

  const inv = boneQ.clone().invert();

  // A round bar held in the fingers. Every finger is bent joint by joint until it lies on the bar, and the thumb
  // comes round to meet them. The knuckles of a hand run at a slant, so the bar does too.
  const bars = new Map();
  // The hand's skin in the bind pose, seen from the wrist: for every point how much each joint of one finger moves it.
  function readSkin() {
    const palmSkin = [];
    for (const c of chains) c.skin = [];
    for (const m of meshes) {
      const J = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight, { bones } = m.skeleton;
      const role = bones.map((b) => { // a bone between the wrist and a knuckle goes with the palm
        for (; b; b = b.parent) {
          if (b === bone) return palmSkin;
          for (const c of chains) { const k = c.links.findIndex((l) => l.joint.bone === b); if (k >= 0) return { c, k }; }
        }
        return null;
      });
      for (let i = 0; i < J.count; i++) {
        let most = 0, of = null, k = 0;
        const parts = [];
        for (let n = 0; n < 4; n++) {
          const w = W.getComponent(i, n), at = w > 0 ? role[J.getComponent(i, n)] : null;
          if (!at) continue;
          if (at.c) parts.push([at.c, at.k, w]);
          if (w > most) { most = w; of = at.c ?? palmSkin; k = at.k; }
        }
        if (!of) continue;
        const p = m.localToWorld(m.getVertexPosition(i, new THREE.Vector3())).sub(origin);
        (of === palmSkin ? palmSkin : of.skin).push({ p, k, parts });
      }
    }
    for (const c of chains) { const every = Math.ceil(c.skin.length / SKIN_POINTS); c.skin = c.skin.filter((_, i) => i % every === 0); }
    return palmSkin;
  }
  const skinOfPalm = readSkin(); // now, while the hand is still in its bind pose
  function wrap(radius, across) {
    const knuckles = chains.filter((c) => c.finger >= 0).map((c) => c.links[0].from.clone().sub(origin));
    const first = knuckles[0], last = knuckles[knuckles.length - 1];
    const slant = BAR_SLANT * Math.atan2(_v.subVectors(first, last).dot(along), _v.dot(side)) + across;
    const axis = side.clone().multiplyScalar(Math.cos(slant)).addScaledVector(along, Math.sin(slant));
    const reach = along.clone().multiplyScalar(Math.cos(slant)).addScaledVector(side, -Math.sin(slant));
    const R = radius + GAP, centre = new THREE.Vector3();
    for (const k of knuckles) centre.addScaledVector(k, 1 / knuckles.length);
    centre.addScaledVector(reach, CREASE);
    // as close to the palm as its skin lets it
    const level = centre.dot(reach);
    let out = -Infinity;
    for (const { p } of skinOfPalm) {
      const off = p.dot(reach) - level;
      if (Math.abs(off) < R) out = Math.max(out, p.dot(palm) + Math.sqrt(R * R - off * off));
    }
    if (out === -Infinity) out = centre.dot(palm) + R + 0.011;
    centre.addScaledVector(palm, out - centre.dot(palm));
    const turns = new Map();
    const p = new THREE.Vector3(), q = new THREE.Vector3(), turn = new THREE.Quaternion(), one = new THREE.Quaternion();
    // how far a point of the skin is off the bar, as the fingers are bent now
    const clear = ({ p: rest, parts }) => {
      q.copy(rest);
      for (const [{ links, bent }, i, w] of parts) {
        _v.copy(rest).add(origin).sub(links[i].from).applyQuaternion(bent[i].turn).add(bent[i].at).add(centre).sub(rest);
        q.addScaledVector(_v, w);
      }
      q.sub(centre);
      return Math.hypot(q.dot(reach), q.dot(palm)) - R;
    };
    for (const c of chains) c.bent = c.links.map((l) => ({ at: l.from.clone().sub(origin).sub(centre), turn: new THREE.Quaternion(), thick: 0.011 }));
    const bend = ({ finger, links, skin: points, bent: joints }) => {
      const isThumb = finger < 0;
      // [spread, curl, curl, ...] on top of the bind pose
      const low = links.map((l) => (isThumb ? -0.5 : -0.3 - l.joint.bindCurl)), high = links.map((l) => (isThumb ? 1.1 : 1.75 - l.joint.bindCurl));
      low.unshift(isThumb ? -0.7 : -0.5); high.unshift(isThumb ? 0.7 : 0.5);
      const x = low.map(() => 0);
      const cost = () => {
        let sum = 0;
        turn.identity();
        p.copy(links[0].from).sub(origin).sub(centre);
        const start = p.dot(axis);
        links.forEach((l, i) => {
          const j = joints[i], thick = R + j.thick;
          if (i === 0) turn.multiply(one.setFromAxisAngle(palm, x[0]));
          turn.multiply(one.setFromAxisAngle(l.axis, x[i + 1]));
          j.at.copy(p);
          j.turn.copy(turn);
          _w.copy(l.bone).applyQuaternion(turn);
          for (const t of [0.35, 0.7, 1]) {
            q.copy(p).addScaledVector(_w, t);
            const off = Math.hypot(q.dot(reach), q.dot(palm)) - thick;
            // only the thumb's last bone has to touch; none of it may go in
            sum += off * off * (off < 0 ? 10 : isThumb && i < links.length - 1 ? 0.05 : 1);
            sum += (q.dot(axis) - start) ** 2 * (isThumb ? 0.1 : 0.3);
          }
          p.add(_w);
          if (!isThumb && i === 1) sum += Math.min(0, p.dot(reach) - (links.length > 2 ? 0.5 : 0.2) * thick) ** 2 * 20; // over the top, not folded up under it
        });
        sum += x[0] * x[0] * 2e-4;
        for (let i = 1; i < x.length; i++) sum += x[i] * x[i] * (isThumb ? 2e-5 : 2e-6);
        return sum;
      };
      const solve = (first) => {
        let best = cost();
        for (let step = first; step > 0.002; step *= 0.6) {
          for (let again = true, n = 0; again && n < 30; n++) {
            again = false;
            for (let i = 0; i < x.length; i++) for (const d of [step, -step]) {
              const was = x[i];
              x[i] = THREE.MathUtils.clamp(was + d, low[i], high[i]);
              const c = cost();
              if (c < best - 1e-12) { best = c; again = true; } else x[i] = was;
            }
          }
        }
        cost(); // leaves the joints where x puts them
      };
      solve(0.4);
      // Then by the skin itself: where a joint's skin is still in the bar the bone needs more room, where it is off it less.
      for (let round = 0; round < 8; round++) {
        const near = links.map(() => Infinity);
        for (const point of points) near[point.k] = Math.min(near[point.k], clear(point));
        near.forEach((off, i) => { if (off < Infinity) joints[i].thick = THREE.MathUtils.clamp(joints[i].thick - off * (off < 0 ? 1 : 0.4), 0.002, 0.03); });
        solve(0.06);
      }
      links.forEach((l, i) => turns.set(l.joint, { curl: x[i + 1], spread: i ? 0 : x[0] }));
    };
    // bent fingers and thumb bring the skin round their roots with them: back the palm off by whatever is left in the bar
    for (let round = 0; round < 5; round++) {
      for (const c of chains) bend(c);
      let deepest = 0;
      for (const point of skinOfPalm) deepest = Math.min(deepest, clear(point));
      for (const c of chains) for (const point of c.skin) if (point.k === 0) deepest = Math.min(deepest, clear(point));
      if (deepest > -0.0005 || round === 4) break;
      centre.addScaledVector(palm, -deepest);
    }
    return { turns, centre: centre.applyQuaternion(inv), along: reach.applyQuaternion(inv), palm: palm.clone().applyQuaternion(inv) };
  }
  /**
   * How this hand holds a bar of `radius` metres; hand-local, with the bar's middle in metres from the wrist.
   * `across`: rad it runs slantwise over the palm, + out past the index finger, - out past the little finger, as a rope
   * being pulled on does. 0 is square to the fingers.
   */
  function onBar(radius, across = 0) {
    const key = `${radius},${across}`;
    if (!bars.has(key)) bars.set(key, wrap(radius, across));
    return bars.get(key);
  }

  return {
    bone,
    outward,
    onBar,
    along: along.clone().applyQuaternion(inv), // hand-local
    palm: palm.clone().applyQuaternion(inv),
    /** Ease the fingers toward a named shape, or round a bar of `radius` for 'bar'. */
    pose(name, dt, radius, across) {
      const held = name === 'bar' && fingers.length > 1 ? onBar(radius, across).turns : null;
      const s = SHAPES[name] ?? SHAPES.relax;
      const k = 1 - Math.exp(-dt * 22);
      for (const j of joints) {
        let curl, spread = 0;
        if (held) ({ curl, spread } = held.get(j));
        else if (j.finger < 0) {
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
