// ===========================================================================
// Signature holds: how each hero perches on a ledge and hangs upside down from a web.
// hero.js turns these into joint angles, bodyContacts.js puts the hands and feet exactly
// where they say. Sides are box sides like the rig: 0 = the model's right, 1 = its left.
//
// LEDGE_POSES
//          feet: [side, over, toe-out] per foot: metres from the middle, metres the ball of the
//            foot sits past the lip (negative = behind it), rad
//          heel: rad each heel is lifted; solePad: metres of sole below the ball contact proxy
//          open: how far the knees splay (0..1)
//          hips: [sideways, down, forward] (m); pelvis / lean / twist: rad the hips and the trunk pitch and turn;
//          side: rad the trunk tips toward side 0
//          hands: per hand, where it rests: { lip: side } palm on the stone with the fingers hooked
//            over the edge, { touch: [side, over] } arm hanging, fingers toward the stone, { knee: side } forearm over a knee, or null
//          kneeReach: wrist offset in front of the knee (m); elbowDrop: guide the elbow down (0..1)
//          limp: [droop, inward] rad a hand over a knee hangs off the line of its forearm, fingers loosely curled
//          arms: [x, z, elbow] for hands that rest nowhere
//          scan: [widest look to the side (rad), seconds per look, resting head pitch]
// HANGS    feet: per foot, height up the line it grips (m above the soles line, measured on
//            the upright body), or null for a free leg
//          grip: per hand, height at which it holds the line, or null for a free hand
//          legs / arms: angles for free limbs
// ===========================================================================

// Each perch keeps weight over the ledge while the head scans the city.
export const LEDGE_POSES = {
  prowler: {
    feet: [[0.13, 0, 0.46], [0.13, -0.04, 0.46]], heel: [0.3, 0.32], solePad: 0.026, open: 0.95,
    hips: [0, 0.63, -0.1], pelvis: 0.15, lean: 0.93, twist: -0.08, tilt: 0.1,
    hands: [{ knee: 0 }, { knee: 1 }], kneeReach: 0.09,
    scan: [0.64, 2.2, -0.15], sway: 0.8,
  },
  // one hand trailing to the stone by his foot, the other arm across his knee
  peter: {
    feet: [[0.11, 0, 0.46], [0.11, -0.02, 0.46]], heel: [0.3, 0.3], solePad: 0.019, open: 1, kneeReach: 0.086,
    hips: [0, 0.655, -0.1], pelvis: 0.2, lean: 1.1, twist: -0.08, side: 0.08, tilt: 0.14,
    hands: [{ touch: [0.015, -0.045] }, { knee: 1 }],
    scan: [0.85, 2.2, -0.2], sway: 1,
  },
  // looser and more upright, both wrists hanging off his knees over nothing
  miles: {
    feet: [[0.1, 0.01, 0.4], [0.11, -0.05, 0.5]], heel: [0.32, 0.24], solePad: 0.013, open: 0.8,
    hips: [0, 0.61, -0.1], pelvis: 0.15, lean: 0.95, twist: 0.06, tilt: 0.13,
    hands: [{ knee: 0 }, { knee: 1 }],
    scan: [0.7, 1.8, -0.2], sway: 1.5,
  },
  // neat and tall on her toes, the other hand down
  gwen: {
    feet: [[0.07, 0, 0.55], [0.07, 0, 0.55]], heel: [0.55, 0.55], solePad: 0.004, open: 0.76, kneeReach: 0.065, elbowDrop: 0.55,
    hips: [0, 0.712, -0.08], pelvis: 0.16, lean: 1.01, side: -0.09, twist: 0.05, tilt: 0.08,
    hands: [{ knee: 0 }, { touch: [0.035, -0.035] }],
    scan: [0.65, 2.8, -0.34], sway: 0.7,
  },
  // heavier and wider, elbows on his knees, hat low
  noir: {
    feet: [[0.13, 0.01, 0.4], [0.13, -0.03, 0.4]], heel: [0.23, 0.23], solePad: 0.011, open: 0.9,
    hips: [0, 0.68, -0.12], pelvis: 0.18, lean: 1.1, twist: 0.08, tilt: 0,
    hands: [{ knee: 0 }, { knee: 1 }], limp: [0.28, 0.45],
    scan: [0.55, 4.5, -0.1], sway: 0.4,
  },
  incendio: {
    feet: [[0.12, 0, 0.4], [0.12, 0, 0.4]], heel: [0.6, 0.6], open: 0.8,
    hips: [0, 0.6, -0.12], pelvis: 0, lean: 0.75, twist: -0.12, tilt: 0.05,
    hands: [{ knee: 0 }, { knee: 1 }],
    scan: [0.7, 2.6, -0.15], sway: 0.8,
  },
};

// How each hero catches the landing on a perch before settling into LEDGE_POSES.
//          arms: [x, out, elbow] per side at the moment of the catch, thrown wide for balance.
//            A hand that rests on the stone goes straight down to it instead (null)
//          chest: rad the trunk stays up while the legs give; dip: m the hips sink below the hold
//          time: s until the arms have come to rest
export const CATCHES = {
  prowler: { arms: [[-0.35, 0.85, -0.8], [0.15, 0.9, -0.7]], chest: 0.19, dip: 0.055, time: 0.56 },
  peter: { arms: [null, [0.35, 1.25, -0.45]], chest: 0.22, dip: 0.035, time: 0.5 },
  miles: { arms: [[-0.55, 1.2, -0.5], [0.3, 1.05, -0.7]], chest: 0.34, dip: 0.045, time: 0.52 },
  gwen: { arms: [[-0.35, 1.4, -0.2], null], chest: 0.38, dip: 0.025, time: 0.6 },
  noir: { arms: [[-0.35, 0.85, -0.8], [0.15, 0.9, -0.7]], chest: 0.18, dip: 0.05, time: 0.58 },
  incendio: { arms: [[-0.3, 1.15, -0.45], [-0.3, 1.15, -0.45]], chest: 0.28, dip: 0.04, time: 0.52 },
};

/** Metres from the body centre to the lip on a perch. */
export const LEDGE_EDGE = 0.2;

// How a hero holds the web line upside down. grip: how far up the upright body each fist is, in metres.
// A foot on the line: `at`, how far up the body; `from`, the side of the line it lies on; `ankle`, metres from there to
// the ankle (how far off the line is measured from the skin); the ways its `top`, `toes` and `knee` point.
// Directions are [away from the body's middle, up the line, away from the body].
// SOLE: the arch pressed on the line from the side, the toes `rise` rad up from straight ahead.
const SOLE = (at, rise) => ({
  at, from: [1, 0, 0], ankle: [0, -0.06 * Math.sin(rise), -0.06 * Math.cos(rise)],
  top: [1, 0, 0], toes: [0, Math.sin(rise), Math.cos(rise)], knee: [1, -0.1, 0.25],
});
export const HANGS = {
  prowler: { feet: [SOLE(0.42, 0.75), SOLE(0.42, 0.75)], grip: [1.12, 1.28], lean: 0.11, head: -0.08 },
  // soles together on the line, toes up it, knees wide, fists apart so the web shows between them
  peter: { feet: [SOLE(0.5, 1.25), SOLE(0.5, 1.25)], grip: [1.1, 1.3], lean: 0.12, head: -0.15 },
  // one hand, one foot, everything else loose
  miles: {
    feet: [null, SOLE(0.36, 0.5)], grip: [1.14, 1.14], lean: -0.05, head: -0.2,
    legs: [[-0.75, -0.35, 1.5], null], arm: [-2.7, 0.4, -0.35],
  },
  // aerial silks: one leg straight up the line, the other in passe, free arm open
  gwen: {
    feet: [{ at: 0.14, from: [0, 0, -1], ankle: [0.01, 0, 0], top: [0.25, 0, 1], toes: [-0.45, 1, 0.75], knee: [0.4, 0, 1] }, null],
    grip: [1.1, 1.1], lean: -0.22, head: -0.3,
    legs: [null, [-1.0, 0.75, 1.9]], arm: [-2.2, 1.15, -0.2],
  },
  // ankles crossed tight over the line, two fingers on the brim
  noir: {
    feet: [
      { at: 0.24, from: [0, 0, 1], ankle: [-0.02, 0, 0], top: [0.3, 0, 1], toes: [-0.5, 1, 0.95], knee: [0.7, 0, 1.6] },
      { at: 0.24, from: [0, 0, -1], ankle: [-0.035, 0, 0], top: [0.3, 0, 1], toes: [-0.5, 1, 0.95], knee: [1, 0, 0.8] },
    ],
    grip: [1.18, 1.18], lean: 0.1, head: 0.1, arm: [-2.2, 0.35, -1.95],
  },
  incendio: { feet: [SOLE(0.42, 0.2), SOLE(0.42, 0.2)], grip: [1.0, 1.14], lean: 0.1, head: -0.15 },
};

/** Metres in front of the body centre at which the line runs while hanging. */
export const HANG_LINE = 0.28;

/** Rad the web runs slantwise over a palm that pulls on it, so that the arm can reach along the web. */
export const PULL_ACROSS = -0.6;
