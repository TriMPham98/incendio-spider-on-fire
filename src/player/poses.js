// ===========================================================================
// Signature holds: how each hero perches on a ledge and hangs upside down from a web.
// hero.js turns these into joint angles, bodyContacts.js puts the hands and feet exactly
// where they say. Sides are box sides like the rig: 0 = the model's right, 1 = its left.
//
// LEDGE_POSES
//          feet: [side, over, toe-out] per foot: metres from the middle, metres the ball of the
//            foot sits past the lip (negative = behind it), rad
//          heel: rad each heel is lifted; toes: rad below level at which they hook over the lip
//          open: how far the knees splay (0..1)
//          hips: [sideways, down, forward] (m); pelvis / lean / twist: rad the hips and the trunk pitch and turn;
//          side: rad the trunk tips toward side 0
//          hands: per hand, where it rests: { lip: side } palm on the stone with the fingers hooked
//            over the edge, { touch: [side, over] } arm hanging, fingers toward the stone, { knee: side } forearm over a knee, or null
//          arms: [x, z, elbow] for hands that rest nowhere
//          scan: [widest look to the side (rad), seconds per look, resting head pitch]
//          over: [hips forward (m), extra lean, extra heel lift] when leaning out to look straight down
// HANGS    feet: per foot, height up the line it grips (m above the soles line, measured on
//            the upright body), or null for a free leg
//          grip: per hand, height at which it holds the line, or null for a free hand
//          legs / arms: angles for free limbs
// ===========================================================================

// One squat for everybody: feet together on the lip, sitting on the heels, knees thrown wide, the back
// rounded but up, the head high over the city. What differs is the hands, the weight and the gaze.
export const LEDGE_POSES = {
  // one hand trailing to the stone by his foot, the other arm across his knee
  peter: {
    feet: [[0.09, 0, 0.5], [0.09, -0.02, 0.5]], heel: [0.7, 0.7], toes: 0.8, open: 1,
    hips: [0, 0.7, -0.1], pelvis: 0.2, lean: 1.1, twist: -0.08, side: 0.08, tilt: 0.14,
    hands: [{ touch: [0.0, -0.02] }, { knee: 1 }],
    scan: [0.85, 2.2, -0.2], over: [0.05, 0.12, 0.1], sway: 1,
  },
  // looser and more upright, both wrists hanging off his knees over nothing
  miles: {
    feet: [[0.1, 0.01, 0.4], [0.11, -0.05, 0.5]], heel: [0.7, 0.6], toes: 0.8, open: 0.8,
    hips: [0, 0.69, -0.1], pelvis: 0.15, lean: 0.95, twist: 0.06, tilt: 0.13,
    hands: [{ knee: 0 }, { knee: 1 }],
    scan: [0.7, 1.8, -0.2], over: [0.05, 0.14, 0.12], sway: 1.5,
  },
  // neat and tall on her toes, the other hand down
  gwen: {
    feet: [[0.07, 0, 0.55], [0.07, 0, 0.55]], heel: [0.85, 0.85], toes: 0.7, open: 0.9,
    hips: [0, 0.69, -0.08], pelvis: 0.2, lean: 1.0, side: -0.08, twist: 0.1, tilt: 0.08,
    hands: [{ knee: 0 }, { touch: [0.0, -0.02] }],
    scan: [0.75, 2.8, -0.2], over: [0.05, 0.12, 0.05], sway: 0.7,
  },
  // heavier and wider, elbows on his knees, hat low
  noir: {
    feet: [[0.13, 0.01, 0.4], [0.13, -0.03, 0.4]], heel: [0.45, 0.45], toes: 0.75, open: 0.9,
    hips: [0, 0.68, -0.12], pelvis: 0.18, lean: 1.1, twist: 0.08, tilt: 0,
    hands: [{ knee: 0 }, { knee: 1 }],
    scan: [0.55, 4.5, -0.1], over: [0.04, 0.1, 0.08], sway: 0.4,
  },
  incendio: {
    feet: [[0.12, 0, 0.4], [0.12, 0, 0.4]], heel: [0.6, 0.6], toes: 0.8, open: 0.8,
    hips: [0, 0.6, -0.12], pelvis: 0, lean: 0.75, twist: -0.12, tilt: 0.05,
    hands: [{ knee: 0 }, { knee: 1 }],
    scan: [0.7, 2.6, -0.15], over: [0.05, 0.14, 0.1], sway: 0.8,
  },
};

/** Metres from the body centre to the lip on a perch. */
export const LEDGE_EDGE = 0.2;

export const HANGS = {
  // soles together on the line, knees wide, both hands at the belt
  peter: { feet: [0.42, 0.46], grip: [1.0, 1.14], lean: 0.12, head: -0.15 },
  // one hand, one foot, everything else loose
  miles: {
    feet: [null, 0.36], grip: [1.02, 1.02], lean: -0.05, head: -0.2,
    legs: [[-0.75, -0.35, 1.5], null], arm: [-2.7, 0.4, -0.35],
  },
  // aerial silks: one leg straight up the line, the other in passe, free arm open
  gwen: {
    feet: [0.12, null], grip: [0.98, 0.98], lean: -0.22, head: -0.3,
    legs: [null, [-1.0, 0.75, 1.9]], arm: [-2.2, 1.15, -0.2],
  },
  // ankles crossed tight, two fingers on the brim
  noir: { feet: [0.3, 0.22], grip: [1.04, 1.04], lean: 0.1, head: 0.1, arm: [-2.2, 0.35, -1.95] },
  incendio: { feet: [0.4, 0.44], grip: [1.0, 1.14], lean: 0.1, head: -0.15 },
};

/** Metres in front of the body centre at which the line runs while hanging. */
export const HANG_LINE = 0.2;
