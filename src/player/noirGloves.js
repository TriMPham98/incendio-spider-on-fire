import * as THREE from 'three';
import { openMesh, refine, closeMesh } from './gwenMesh.js';

// ===========================================================================
// Noir's gloves. The model's are blown up: a palm as round as a ball, fat at the wrist, with thick
// fingers. This cuts them to the hand inside: a finer mesh, a narrower and flatter palm, a close
// wrist and slim fingers. It also marks the leather, so that suit.js can give it a sheen and the three
// stitched ribs on the back. Lengths in the mesh's own units (0.325 m each) unless marked otherwise.
// ===========================================================================

const METRE = 0.325;
const LEVELS = 2; // times every edge is halved
// the middle of the left glove: inside the sleeve, at the wrist, and at the knuckle of the middle finger
const CORE = [[1.68, 4.25, -0.05], [1.93, 3.95, 0.125], [2.15, 3.645, 0.3]];
const WRIST = [0.76, 0.84], PALM = [0.78, 1.2]; // share of its width and thickness that is kept
const THUMB_SIDE = 0.66; // and of the palm's width toward the thumb, where it bulged most
const FINGER = [1.08, 0.92], THUMB = [1.25, 0.85]; // share of their thickness at the root and at the tip
const LONGER = 1.12; // fingers, from the knuckle
// The back of a hand is a flat plate, not a dome, with the knuckles standing out of it. In metres.
const PLATE = 0.022, PLATE_IN = 0.050; // half-thickness it flattens off at, on the back and in the palm
const KNUCKLE = 0.0028, TENDON = 0.0006, GAP = 0.0018, JOINT = 0.0004;

const { smoothstep, lerp } = THREE.MathUtils;

const CUFF = 0.78; // share of its width a coat sleeve keeps at the cuff, which was cut for the fat gloves
/** Take in the sleeve at `p`: `line` is the unit direction from the wrist up the forearm, `middle` a point on its axis. */
export function cutSleeve(p, wrist, line, middle) {
  const up = _p.subVectors(p, wrist).dot(line), size = lerp(CUFF, 1, smoothstep(up, 0.1, 0.8));
  _p.subVectors(p, middle);
  _p.addScaledVector(line, -_p.dot(line));
  p.addScaledVector(_p, size - 1);
}
const _p = new THREE.Vector3();

/** Halve the edges of the gloves; `isGlove(mesh)` gives the vertices on them. */
export function refineGloves(mesh, isGlove) {
  for (let i = 0; i < LEVELS; i++) {
    const on = isGlove(mesh.geometry), part = openMesh(mesh);
    refine([part], (_, v) => on[v], true);
    mesh.geometry = closeMesh(part);
  }
}

/**
 * How one hand's skin moves. `sign` is 1 for the left. `fingers` have the joints `pts` (thumb last),
 * which are moved along. Returns fit(p, shares, at): p is moved in place, `shares` says how much of it
 * is on each finger and `at` how far along each; the result is where p sits on the glove, in metres:
 * across toward the index finger, along from the wrist, and out of the back of the hand.
 */
export function cutGlove(sign, fingers) {
  const core = CORE.map(([x, y, z]) => new THREE.Vector3(x * sign, y, z));
  const runs = [0, 1].map((k) => core[k + 1].clone().sub(core[k]));
  const lengths = runs.map((r) => r.length());
  runs.forEach((r) => r.normalize());
  const across = fingers[0].pts[0].clone().sub(fingers[3].pts[0]);
  const out = new THREE.Vector3().crossVectors(runs[1], across).normalize();
  if (out.x * sign < 0) out.negate();
  across.crossVectors(out, runs[1]).normalize();
  if (across.z < 0) across.negate();

  const d = new THREE.Vector3(), mid = new THREE.Vector3(), moved = new THREE.Vector3(), a = new THREE.Vector3();
  const palm = (p) => {
    const u = d.subVectors(p, core[1]).dot(runs[1]);
    if (u > 0) mid.copy(core[1]).addScaledVector(runs[1], u);
    else mid.copy(core[1]).addScaledVector(runs[0], Math.min(0, d.dot(runs[0])));
    d.subVectors(p, mid);
    const on = smoothstep(u, 0, 0.6 * lengths[1]), v = d.dot(across), h = d.dot(out);
    const most = (h > 0 ? PLATE : PLATE_IN) / METRE, flat = most * Math.tanh(h * PALM[1] / most);
    return { x: v, y: u, z: h, to: d.addScaledVector(across, v * (lerp(WRIST[0], lerp(PALM[0], THUMB_SIDE, smoothstep(v, -0.06, 0.06)), on) - 1)).addScaledVector(out, lerp(h * WRIST[1], flat, on) - h).add(mid) };
  };
  const joints = fingers.map(({ pts }, n) => {
    const from = pts.map((p) => p.clone()), first = palm(from[0]).to.clone(), size = n < 4 ? LONGER : 1;
    pts.forEach((p, k) => p.copy(first).addScaledVector(a.subVectors(from[k], from[0]), size));
    return from;
  });
  const roots = fingers.slice(0, 4).map(({ pts }) => a.subVectors(pts[0], core[1]) && { v: a.dot(across), u: a.dot(runs[1]) });
  /** How far the back of the hand stands out at `p`, already cut, by its knuckles and tendons. */
  const relief = (p) => {
    a.subVectors(p, core[1]);
    const v = a.dot(across) * METRE, u = a.dot(runs[1]) * METRE;
    let lift = 0;
    roots.forEach((r, n) => {
      const dv = v - r.v * METRE * lerp(0.55, 1, smoothstep(u / (r.u * METRE), 0, 1)), du = u - r.u * METRE;
      const ridge = Math.exp(-((dv / 0.0045) ** 2));
      lift += KNUCKLE * Math.exp(-((dv / 0.0085) ** 2) - (du / 0.010) ** 2)
        + TENDON * ridge * smoothstep(u, 0.02, 0.05) * (1 - smoothstep(du, -0.012, 0.004));
      if (n < 3) {
        const next = roots[n + 1], gv = v - (r.v + next.v) / 2 * METRE, gu = u - (r.u + next.u) / 2 * METRE;
        lift -= GAP * Math.exp(-((gv / 0.0045) ** 2) - ((gu - 0.004) / 0.014) ** 2);
      }
    });
    return lift / METRE;
  };
  /** The point `s` along a chain of joints, straight on past either end. */
  const on = (pts, from, s, target) => {
    let k = 0;
    for (; k < 2; k++) { const len = from[k].distanceTo(from[k + 1]); if (s <= len) break; s -= len; }
    return target.lerpVectors(pts[k], pts[k + 1], s / from[k].distanceTo(from[k + 1]));
  };
  /** A finger narrows to its tip and is a little thicker over its two joints. */
  const thickness = (from, s, [root, tip]) => {
    const first = from[0].distanceTo(from[1]), second = first + from[1].distanceTo(from[2]), end = second + from[2].distanceTo(from[3]);
    const bump = [first, second].reduce((sum, j) => sum + Math.exp(-(((s - j) / 0.03) ** 2)), 0);
    return lerp(root, tip, smoothstep(s, 0, end)) + bump * JOINT / 0.0115;
  };
  return (p, shares, at) => {
    const { x, y, z, to } = palm(p);
    if (z > 0) to.addScaledVector(out, relief(to) * smoothstep(z, 0, 0.03));
    moved.copy(to);
    const flat = moved.clone();
    fingers.forEach(({ pts }, n) => {
      const w = shares[n] * (n < 4 ? smoothstep(at[n], -0.05, 0.12) : smoothstep(at[n], 0.16, 0.42));
      if (!w) return;
      on(joints[n], joints[n], at[n], mid);
      a.subVectors(p, mid).multiplyScalar(thickness(joints[n], at[n], n < 4 ? FINGER : THUMB)).add(on(pts, joints[n], at[n], mid));
      moved.addScaledVector(a.sub(flat), w);
    });
    p.copy(moved);
    return [x * METRE, y * METRE, z * METRE];
  };
}

const FOLD = 0.3; // how far to either side of the shortest way from the thumb to the index finger
const FAIR = 20; // rounds of evening out

/**
 * The fold of skin between thumb and index finger was modelled with the thumb across the palm. Spread out on
 * a wall it stood up as a lump beside a thumb that came out of it like a stick. So it is evened out in
 * the poses it is seen in: spread first, then at ease. `matrices(point)` gives the skin's transform in the
 * pose set by `pose(name)`, `reach(point)` how far along the index finger and the thumb the point is.
 */
export function fairFold({ pts, links }, [index, , , , thumb], pose, matrices, reach) {
  let way = Infinity;
  for (const [i, d] of index.dist) way = Math.min(way, d + thumb.dist.get(i));
  const loose = new Map();
  for (const [i, d] of index.dist) {
    const over = d + thumb.dist.get(i) - way, [onIndex, onThumb] = reach(i);
    const w = (1 - smoothstep(over, 0.4 * FOLD, FOLD)) * (1 - smoothstep(onIndex, 0.02, 0.17)) * (1 - smoothstep(onThumb, 0.14, 0.34));
    if (w > 0.001) loose.set(i, w);
  }
  for (const [name, rounds] of [['splay', FAIR], ['relax', FAIR / 3]]) {
    pose(name);
    const at = new Map(), turn = new Map();
    const placed = (i) => {
      if (!at.has(i)) { turn.set(i, matrices(i)); at.set(i, pts[i].clone().applyMatrix4(turn.get(i))); }
      return at.get(i);
    };
    for (let k = 0; k < rounds; k++) {
      const next = [...loose].map(([i, w]) => {
        const mean = new THREE.Vector3();
        for (const j of links[i]) mean.addScaledVector(placed(j), 1 / links[i].size);
        return mean.sub(placed(i)).multiplyScalar(0.6 * w).add(placed(i));
      });
      let n = 0;
      for (const i of loose.keys()) at.get(i).copy(next[n++]);
    }
    for (const i of loose.keys()) pts[i].copy(at.get(i)).applyMatrix4(turn.get(i).invert());
  }
  return loose;
}
