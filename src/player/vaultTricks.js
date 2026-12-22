import { sampleJumpPose } from './jumpData.js';

// The ways over a car, as a gymnast could do them. A flight starts off one pushing leg and ends on the other foot, so:
//   - all the turning comes from that push. It goes one way only, and faster only while the body is tucked;
//   - a turn has to be done in the time of the flight (`from` and `to`, s), or another trick is picked;
//   - he lands on the leg that led, as in running, so every other trick is the mirror image of how it is written;
//   - on the roof the body rolls over the planted foot from behind it to ahead of it, and that is the next push.
// The tumbling is about the hips, along the way he travels. A side flip is the same with the body turned side-on.
export const PLANT = 0.42; // u when the hands are on the car, for a vault from the street
export const LANDED = 0.8; // u when a flight ends on the roof
const PI = Math.PI, TAU = PI * 2;
const AHEAD = 0.2, BEHIND = -0.22; // rad the body leans at the push and at the landing

/** The same pose with left and right swapped. */
function mirror(pose) {
  const out = {};
  for (const key in pose) {
    const side = key[0] === 'l' && key !== 'lean' ? 'r' : key[0] === 'r' ? 'l' : '';
    const flip = /[ZY]$|^(twist|bodyRoll)$/.test(key) ? -1 : 1;
    out[side ? side + key.slice(1) : key] = pose[key] * flip;
  }
  return out;
}

// the push: right leg long behind, left knee and the right arm driving up
const PUSH = { lArm: -0.5, rArm: -1.5, lArmZ: -0.35, rArmZ: 0.25, lFore: -1.0, rFore: -0.9, lLeg: -1.15, rLeg: 0.5, lKnee: 1.35, rKnee: 0.12, lFoot: 0.1, rFoot: 0.65, lean: 0.12, bob: 0 };
// down on the left foot, and the body coming over it with the right leg swinging through
const LAND = { lArm: -0.3, rArm: 0.2, lArmZ: -0.6, rArmZ: 0.6, lFore: -0.6, rFore: -0.7, lLeg: -0.6, rLeg: 0.25, lLegZ: -0.04, rLegZ: 0.06, lKnee: 0.45, rKnee: 0.95, lFoot: -0.2, rFoot: 0.3, lean: 0.2, bob: -0.08, headX: 0.12 };
const OVER = { lArm: -0.55, rArm: -0.1, lArmZ: -0.45, rArmZ: 0.4, lFore: -0.9, rFore: -0.9, lLeg: -0.5, rLeg: -0.4, lKnee: 1.05, rKnee: 1.55, lFoot: -0.42, rFoot: 0.35, lean: 0.32, bob: -0.24 };
// Keys past either end give the limbs their speed through the push: what he comes from, and where he is going.
const BEFORE = { ...mirror(OVER), t: -0.1 }, NEXT = mirror(PUSH);
const AFTER = { ...NEXT, rLeg: NEXT.rLeg - 0.25, lLeg: NEXT.lLeg + 0.12, lArm: NEXT.lArm - 0.5, rArm: NEXT.rArm - 0.5, t: 1.12 };

const TUCK = { lArm: -1.0, rArm: -1.0, lArmZ: -0.12, rArmZ: 0.12, lFore: -1.25, rFore: -1.25, lLeg: -2.0, rLeg: -1.9, lLegZ: -0.12, rLegZ: 0.12, lKnee: 2.2, rKnee: 2.15, lFoot: 0.4, rFoot: 0.4, lean: 0.5, headX: 0.25 };
const LIFT = { lArm: -2.5, rArm: -2.3, lArmZ: -0.25, rArmZ: 0.25, lFore: -0.4, rFore: -0.4, lLeg: -1.2, rLeg: -0.2, lKnee: 1.6, rKnee: 0.8, lFoot: 0.4, rFoot: 0.55, lean: 0.25 };
const OPEN = { lArm: -0.8, rArm: -0.6, lArmZ: -0.9, rArmZ: 0.9, lFore: -0.4, rFore: -0.4, lLeg: -0.9, rLeg: -0.25, lLegZ: -0.08, rLegZ: 0.08, lKnee: 0.6, rKnee: 1.0, lFoot: 0, rFoot: 0.3, lean: 0.25, headX: 0.15 };

/** `mids` are [share of the flight, pose]. `tuck` is how much faster he turns in the middle than at the ends. */
const flight = (label, from, to, mids, { flips = 0, twist = 0, side = 0, tuck = 0 } = {}) => ({
  label, from, to, hands: 0, touch: LANDED, flips, twist, side, tuck,
  keys: [BEFORE, { ...PUSH, t: 0 }, ...mids.map(([t, pose]) => ({ ...pose, t: t * LANDED })), { ...LAND, t: LANDED }, { ...OVER, t: 0.9 }, { ...NEXT, t: 1 }, AFTER],
});

export const VAULTS = {
  // from the street, one hand down, both legs swept past it together and onto the far end of the car
  speed: { label: 'Speed vault', hands: 1, touch: PLANT, keys: [
    { ...PUSH, t: 0 },
    { t: 0.22, bodyRoll: 0.2, lArm: -1.0, rArm: -0.7, lArmZ: -0.3, rArmZ: 0.8, lFore: -0.2, rFore: -0.6, lLeg: -1.35, rLeg: -0.25, lLegZ: 0.1, rLegZ: 0.3, lKnee: 1.35, rKnee: 0.95, lFoot: 0.25, rFoot: 0.45, lean: 0.46, twist: -0.12, headX: -0.18, bob: -0.18 },
    { t: PLANT, bodyRoll: 0.5, lArm: -0.42, rArm: -0.85, lArmZ: -0.42, rArmZ: 1.2, lFore: -0.06, rFore: -0.42, lLeg: -1.42, rLeg: -1.28, lLegZ: 0.3, rLegZ: 0.62, lKnee: 1.2, rKnee: 0.72, lFoot: 0.4, rFoot: 0.5, lean: 0.42, twist: -0.24, headX: -0.24, bob: -0.5 },
    { t: 0.68, bodyRoll: 0.16, lArm: 0.4, rArm: -0.9, lArmZ: -0.5, rArmZ: 0.7, lFore: -0.3, rFore: -0.5, lLeg: -0.95, rLeg: -0.8, lLegZ: 0.04, rLegZ: 0.2, lKnee: 0.65, rKnee: 1.2, lFoot: 0, rFoot: 0.2, lean: 0.3, twist: -0.08, headX: -0.1, bob: -0.22 },
    { ...OVER, t: 0.86 },
    { ...NEXT, t: 1 },
    AFTER,
  ] },
  // the same line with long legs, sat back over the boot
  slide: { label: 'Hood slide', hands: 1, touch: PLANT, keys: [
    { ...PUSH, t: 0 },
    { t: 0.22, bodyRoll: 0.24, lArm: -0.7, rArm: -1.1, lArmZ: -0.4, rArmZ: 0.8, lFore: -0.2, rFore: -0.5, lLeg: -1.2, rLeg: -0.7, lLegZ: 0.1, rLegZ: 0.3, lKnee: 0.8, rKnee: 0.8, lFoot: 0.4, rFoot: 0.5, lean: 0.18, twist: -0.3, bob: -0.2 },
    { t: PLANT, bodyRoll: 0.42, lArm: 0, rArm: -1.35, lArmZ: -0.5, rArmZ: 0.95, lFore: -0.06, rFore: -0.35, lLeg: -1.5, rLeg: -1.3, lLegZ: 0.28, rLegZ: 0.5, lKnee: 0.22, rKnee: 0.5, lFoot: 0.6, rFoot: 0.55, lean: 0.02, twist: -0.22, bob: -0.52 },
    { t: 0.68, bodyRoll: 0.18, lArm: 0.5, rArm: -1.0, lArmZ: -0.5, rArmZ: 0.7, lFore: -0.4, rFore: -0.5, lLeg: -0.95, rLeg: -0.85, rLegZ: 0.2, lKnee: 0.6, rKnee: 1.0, lFoot: 0, rFoot: 0.3, lean: 0.14, twist: -0.12, bob: -0.24 },
    { ...OVER, t: 0.86 },
    { ...NEXT, t: 1 },
    AFTER,
  ] },
  // a dive onto both hands. Their push tips him back up while the knees come through between the arms
  kong: { label: 'Kong', from: 0.36, to: 0.68, hands: 2, touch: 0.6, keys: [
    { ...BEFORE, flipPitch: 0 },
    { ...PUSH, flipPitch: AHEAD, t: 0 },
    { t: 0.22, flipPitch: 0.62, lArm: -2.3, rArm: -2.3, lArmZ: -0.2, rArmZ: 0.2, lFore: -0.4, rFore: -0.4, lLeg: 0.1, rLeg: 0.4, lKnee: 0.8, rKnee: 0.3, lFoot: 0.5, rFoot: 0.6, lean: 0.2, headX: -0.4 },
    { t: 0.45, flipPitch: 1.0, lArm: -2.3, rArm: -2.3, lArmZ: -0.14, rArmZ: 0.14, lFore: -0.2, rFore: -0.2, lLeg: -0.1, rLeg: 0.1, lLegZ: -0.12, rLegZ: 0.12, lKnee: 0.6, rKnee: 0.5, lFoot: 0.6, rFoot: 0.6, lean: 0.28, headX: -0.45 },
    { t: 0.6, flipPitch: 0.86, lArm: -1.55, rArm: -1.55, lArmZ: -0.1, rArmZ: 0.1, lFore: -0.12, rFore: -0.12, lLeg: -1.1, rLeg: -1.0, lLegZ: -0.26, rLegZ: 0.26, lKnee: 1.9, rKnee: 1.9, lFoot: 0.4, rFoot: 0.4, lean: 0.4, headX: -0.4, bob: -0.2 },
    { t: 0.76, flipPitch: 0.2, lArm: 0.3, rArm: 0.35, lArmZ: -0.4, rArmZ: 0.4, lFore: -0.3, rFore: -0.3, lLeg: -1.5, rLeg: -1.5, lLegZ: -0.12, rLegZ: 0.12, lKnee: 1.3, rKnee: 1.8, lFoot: 0, rFoot: 0.1, lean: 0.36, headX: -0.15, bob: -0.24 },
    { ...OVER, flipPitch: 0, t: 0.9 },
    { ...NEXT, flipPitch: AHEAD, t: 1 },
    { ...AFTER, flipPitch: AHEAD + 0.15 },
  ] },
  // one long bounding step
  stride: flight('Bound', 0, 0.62, [
    [0.4, { lArm: 0.45, rArm: -1.5, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.7, rFore: -0.7, lLeg: -1.3, rLeg: 0.75, lKnee: 0.45, rKnee: 0.55, lFoot: 0.2, rFoot: 0.6, lean: 0.24 }],
    [0.75, { lArm: 0.2, rArm: -0.6, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.7, rFore: -0.7, lLeg: -0.95, rLeg: 0.6, lKnee: 0.4, rKnee: 0.8, lFoot: 0, rFoot: 0.5, lean: 0.22 }],
  ]),
  // upright, once round with the arms pulled in
  spin: flight('Three-sixty', 0.4, 0.78, [
    [0.3, { lArm: -1.0, rArm: -1.0, lArmZ: 0.15, rArmZ: -0.15, lFore: -1.7, rFore: -1.6, lLeg: -0.85, rLeg: -0.1, lKnee: 1.5, rKnee: 0.6, lFoot: 0.4, rFoot: 0.6, lean: 0.12 }],
    [0.6, { lArm: -1.0, rArm: -1.0, lArmZ: 0.12, rArmZ: -0.12, lFore: -1.7, rFore: -1.6, lLeg: -0.55, rLeg: -0.45, lKnee: 1.2, rKnee: 0.95, lFoot: 0.4, rFoot: 0.45, lean: 0.14 }],
    [0.85, OPEN],
  ], { twist: 1, tuck: 0.8 }),
  front: flight('Front flip', 0.52, 0.98, [[0.2, LIFT], [0.42, TUCK], [0.62, TUCK], [0.84, OPEN]], { flips: 1, tuck: 1.4 }),
  sideflip: flight('Side flip', 0.6, 1.1, [
    [0.2, LIFT],
    [0.42, { ...TUCK, lLeg: -1.75, rLeg: -1.75, lLegZ: -0.35, rLegZ: 0.35, lKnee: 1.7, rKnee: 1.7, lean: 0.4 }],
    [0.62, { ...TUCK, lLeg: -1.75, rLeg: -1.75, lLegZ: -0.35, rLegZ: 0.35, lKnee: 1.7, rKnee: 1.7, lean: 0.4 }],
    [0.84, OPEN],
  ], { flips: 1, side: 1, tuck: 1.1 }),
  // stretched out, so it needs a long flight and turns evenly
  layout: flight('Layout', 0.8, 2, [
    [0.22, { ...LIFT, lLeg: -0.4, rLeg: 0.2, lKnee: 0.5, rKnee: 0.2 }],
    [0.45, { lArm: -0.5, rArm: -0.5, lArmZ: -1.25, rArmZ: 1.25, lFore: -0.15, rFore: -0.15, lLeg: 0.05, rLeg: 0.15, lKnee: 0.12, rKnee: 0.12, lFoot: 0.65, rFoot: 0.65, lean: -0.08, headX: -0.15 }],
    [0.68, { lArm: -0.5, rArm: -0.5, lArmZ: -1.1, rArmZ: 1.1, lFore: -0.2, rFore: -0.2, lLeg: -0.15, rLeg: -0.1, lKnee: 0.2, rKnee: 0.2, lFoot: 0.6, rFoot: 0.6, lean: 0.1 }],
    [0.88, OPEN],
  ], { flips: 1, tuck: 0.25 }),
  // the layout with one twist, arms wrapped in for it. Only at the height of a fast run
  cork: flight('Corkscrew', 0.88, 2, [
    [0.2, { ...LIFT, lLeg: -0.7, rLeg: 0.1, lKnee: 0.9, rKnee: 0.3 }],
    [0.4, { lArm: -0.9, rArm: -0.9, lArmZ: 0.12, rArmZ: -0.12, lFore: -1.7, rFore: -1.6, lLeg: -0.2, rLeg: 0, lKnee: 0.4, rKnee: 0.3, lFoot: 0.6, rFoot: 0.6, lean: 0.05 }],
    [0.62, { lArm: -0.9, rArm: -0.9, lArmZ: 0.12, rArmZ: -0.12, lFore: -1.7, rFore: -1.6, lLeg: -0.3, rLeg: -0.2, lKnee: 0.5, rKnee: 0.45, lFoot: 0.6, rFoot: 0.6, lean: 0.12 }],
    [0.84, OPEN],
  ], { flips: 1, twist: 1, tuck: 0.4 }),
};
for (const trick of Object.values(VAULTS)) trick.mirrored = { ...trick, keys: trick.keys.map((key) => ({ ...mirror(key), t: key.t })) };
export const VAULT_IDS = Object.keys(VAULTS);
/** What goes over the network: the trick, and whether it is off the other leg. */
export const vaultCode = (id, other = false) => VAULT_IDS.indexOf(id) + (other ? 16 : 0);
export const vaultId = (code) => VAULT_IDS[code % 16] ?? 'speed';

const isFlip = (id) => Boolean(VAULTS[id].flips);
// what each hero does with a run of cars: hops low down, then flips
const HOPS = { peter: ['stride', 'kong', 'spin'], miles: ['spin', 'stride', 'kong'], gwen: ['stride', 'spin', 'kong'], noir: ['kong', 'stride', 'spin'], prowler: ['kong', 'spin', 'stride'], incendio: ['stride', 'kong', 'spin'] };
const FLIPS = {
  peter: ['front', 'sideflip', 'layout', 'cork'], miles: ['sideflip', 'front', 'layout', 'cork'],
  gwen: ['layout', 'sideflip', 'front', 'cork'], noir: ['front', 'sideflip', 'layout'],
  prowler: ['front', 'sideflip', 'layout'], incendio: ['layout', 'front', 'sideflip', 'cork'],
};
const FLIP_PACE = 11.5, CORK_PACE = 13; // m/s of run it takes

/** The trick for car number `count` (from 0) of a run, for a flight of `seconds` at `pace`. */
export function pickVault(charId, count, seconds, pace, last = null) {
  if (count === 0) return charId === 'gwen' || charId === 'noir' ? 'slide' : 'speed';
  const fits = (id) => id !== last && seconds >= VAULTS[id].from && seconds <= VAULTS[id].to
    && (id !== 'cork' || (count >= 5 && pace >= CORK_PACE));
  const first = (line) => { // each run through the line starts one further on
    for (let i = 0; i < line.length; i++) if (fits(line[(count + i) % line.length])) return line[(count + i) % line.length];
    return null;
  };
  // Two cars to find the rhythm, then flips between hops, and at full flow one flip out of another.
  const flips = count >= 2 && pace >= FLIP_PACE && !(last && isFlip(last) && seconds < 0.7 && count < 5);
  return (flips && first(FLIPS[charId] ?? FLIPS.peter)) || first(HOPS[charId] ?? HOPS.peter) || 'stride';
}

const ease = (x, a, b) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
// Share of the turning done at `f` of the flight, `tuck` times faster in the middle: angular momentum stays the same.
const turned = (f, tuck) => (f + tuck * (f / 2 - Math.sin(TAU * f) / (2 * TAU))) / (1 + tuck / 2);

/** The pose at `u` of the trick `code`. */
export function sampleVault(code, u, out) {
  const written = VAULTS[vaultId(code)], other = code >= 16, trick = other ? written.mirrored : written;
  sampleJumpPose(trick, u, out);
  if (trick.touch !== LANDED) return out;
  const f = Math.min(1, Math.max(0, u / LANDED)), share = turned(f, trick.tuck);
  const over = Math.min(1, Math.max(0, (u - LANDED) / (1 - LANDED))); // on the foot
  out.flipPitch = AHEAD + (trick.flips * TAU + BEHIND - AHEAD) * share + (AHEAD - BEHIND) * over;
  // near upright the neck takes out the lean, so he keeps looking where he is going
  const tip = Math.atan2(Math.sin(out.flipPitch), Math.cos(out.flipPitch));
  out.headX += (0.05 - tip) * (1 - ease(Math.abs(tip), 0.25, 0.8));
  // the last of a twist, or of the turn back out of a side flip, goes on over the foot
  const round = trick.twist * TAU * (0.93 * share + 0.07 * over);
  out.hipsY = (round + trick.side * 1.4 * ease(f, 0, 0.3) * (1 - ease(u, 0.55, 0.96))) * (other ? -1 : 1);
  return out;
}
