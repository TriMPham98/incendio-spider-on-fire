// ===========================================================================
// How a hero sits in a pew, and what he does with a long sit:
//   lookUp   sits back and lets the eyes climb to the vault and across the windows
//   bow      elbows on the knees, hands together, head down for a while
//   glance   turns to look over a shoulder at the nave behind, then the other way
//   neck     a hand to the back of the neck, the head rolled round under it
//   bounce   one heel drumming on the floor
//   web      turns a wrist over and picks at the web-shooter
//   recline  an arm slung along the back of the pew, one foot turned out
//   brim     a finger and thumb to the hat
// Between them he sits, breathes and lets the eyes wander. It depends on nothing but the time in the seat,
// so every machine shows the same. Sides are box sides like the rig: 0 = the model's right, 1 = its left.
// ===========================================================================

const FIRST = 5, REST = 4.5; // s before the first, and between them

// Where a palm rests. `on`: what it moves with ('thigh' own leg, `f` of the way to the knee; 'knees' the point
// between them; 'head'; 'seat' the floor under the hero; 'hand' the other palm). `p`: metres [outward, up, forward]
// from there. `into`: the way the palm faces, `along`: the way the fingers point, `elbow`: where the elbow goes.
const at = (on, p, into, along, elbow, shape = 'relax', f = 0) => ({ on, p, into, along, elbow, shape, f });
const THIGH = at('thigh', [0, 0, 0], [0, -1, -0.1], [-0.3, -0.12, 1], [0.8, -0.2, -0.8], 'relax', 0.74);
const THIGH_IN = at('thigh', [-0.02, 0, 0], [0.1, -1, -0.05], [-0.8, -0.1, 0.75], [1, 0, -0.4], 'relax', 0.6);
const DANGLE = at('thigh', [-0.07, -0.06, 0.12], [-0.2, -0.6, -0.75], [-0.35, -0.75, 0.55], [0.9, -0.1, -0.6], 'limp', 1);
const FOLD_OVER = at('knees', [-0.01, 0.1, 0.0], [-0.35, -0.75, -0.45], [-0.8, -0.2, 0.5], [0.9, -0.1, -0.5], 'limp');
const FOLD_UNDER = at('knees', [0.02, 0.055, 0.02], [-0.55, 0.45, -0.5], [-0.75, -0.2, 0.6], [0.9, -0.1, -0.5], 'limp');
const LAP_OVER = at('knees', [-0.02, 0.1, -0.13], [0, -1, -0.1], [-0.9, -0.05, 0.45], [1, 0, -0.4]);
const LAP_UNDER = at('knees', [0.0, 0.065, -0.12], [0, -1, -0.1], [-0.9, -0.05, 0.45], [1, 0, -0.4]);
const NAPE = at('head', [0.11, -0.04, -0.08], [-0.5, 0, 0.85], [-0.85, 0.2, -0.45], [1, 0.1, 0.5]);
const BRIM = at('head', [0.09, 0.09, 0.15], [-0.7, -0.2, -0.6], [-0.35, 0.85, 0.2], [0.8, -0.5, 0.2], 'loose');
const PEW_BACK = at('seat', [0.62, 1.28, -1.2], [0, -1, 0], [0.95, -0.1, 0.1], [0.1, -0.8, 0.6], 'limp');
const WRIST_UP = at('knees', [0.0, 0.2, -0.12], [-0.2, 1, -0.3], [-0.6, 0.1, 0.8], [0.9, -0.5, -0.4]);
const PICK = at('hand', [0.02, 0.075, -0.09], [-0.2, -1, 0], [-0.8, -0.3, 0.5], [1, 0, -0.3], 'loose');

// slide: m from the hero's spot back to the hips. feet: [outward, forward, turned out] of each ankle.
const HEROES = {
  peter: { lean: 0.5, headX: 0.04, twist: 0.05, roll: 0.03, slide: 0.8, knee: 0.3,
    feet: [[0.2, -0.36, 0.25], [0.24, -0.27, 0.32]], hands: [DANGLE, THIGH], acts: ['web', 'lookUp', 'neck', 'bow', 'glance'] },
  miles: { lean: 0.12, headX: 0.06, twist: -0.06, roll: -0.03, slide: 0.86, knee: 0.35,
    feet: [[0.24, -0.43, 0.35], [0.22, -0.51, 0.25]], hands: [THIGH, THIGH_IN], acts: ['bounce', 'glance', 'lookUp', 'recline', 'bow'] },
  gwen: { lean: 0.05, headX: 0.04, twist: 0.08, roll: 0.02, slide: 0.84, knee: 0,
    feet: [[0.09, -0.42, 0.05], [0.07, -0.32, 0.1]], hands: [LAP_OVER, LAP_UNDER], acts: ['lookUp', 'bounce', 'glance', 'bow'] },
  noir: { lean: 0.3, headX: 0.2, twist: 0.04, roll: -0.03, slide: 0.78, knee: 0.25,
    feet: [[0.2, -0.32, 0.22], [0.2, -0.4, 0.3]], hands: [THIGH_IN, THIGH], acts: ['brim', 'bow', 'lookUp', 'glance'] },
  prowler: { lean: 0.55, headX: 0.02, twist: -0.04, roll: 0.02, slide: 0.76, knee: 0.35,
    feet: [[0.25, -0.3, 0.32], [0.23, -0.38, 0.25]], hands: [FOLD_OVER, FOLD_UNDER], acts: ['glance', 'bow', 'recline', 'lookUp'] },
};

const LENGTH = { lookUp: 8.5, bow: 9, glance: 6.4, neck: 7, bounce: 5, web: 6.5, recline: 9.5, brim: 4.2 };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hump = (a, b, c, d, x) => smooth(a, b, x) * (1 - smooth(c, d, x));
const mix = (a, b, k) => a + (b - a) * k;

export function sitRest() {
  const hand = () => ({ from: THIGH, to: THIGH, k: 0, w: 0 });
  return { act: null, w: 0, lean: 0, twist: 0, roll: 0, slide: 0, rise: 0, shift: 0, knee: 0, look: [0, 0, 0],
    feet: [[0, 0, 0], [0, 0, 0]], lift: [0, 0], heel: [0, 0], hands: [hand(), hand()] };
}

/** Which of them is on at `t` seconds in the seat, and how far in. */
function actAt(t, order) {
  let u = t - FIRST;
  if (u < 0) return null;
  for (u %= order.reduce((sum, a) => sum + LENGTH[a] + REST, 0); ;) for (const act of order) {
    if (u < LENGTH[act]) return { act, u };
    u -= LENGTH[act] + REST;
    if (u < 0) return null;
  }
}

function reach(out, side, to, k) {
  out.hands[side].to = to;
  out.hands[side].k = k;
}
// Slides a foot by [outward, forward, turned out], lifted clear of the floor on the way.
function step(out, side, by, k) {
  for (let j = 0; j < 3; j++) out.feet[side][j] += by[j] * k;
  out.lift[side] = 0.16 * k * (1 - k);
}

export function pewSit(t, charId, breath, out) {
  const hero = HEROES[charId] ?? HEROES.miles;
  out.w = smooth(0.15, 0.85, t);
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 3; j++) out.feet[i][j] = hero.feet[i][j];
    out.lift[i] = out.heel[i] = 0;
    const h = out.hands[i];
    h.from = h.to = hero.hands[i]; h.k = 0;
  }
  // Sitting still: the weight drifts from one side to the other, the eyes never quite rest
  const drift = Math.sin(t * 0.31) + 0.5 * Math.sin(t * 0.53 + 1);
  const eyes = Math.sin(t * 0.43 + 0.6) ** 3, nod = Math.sin(t * 0.37);
  out.shift = 0.008 * drift;
  out.roll = hero.roll + 0.018 * drift;
  out.twist = hero.twist + 0.03 * eyes;
  out.lean = hero.lean - 0.018 * breath + 0.015 * nod;
  out.slide = hero.slide;
  out.rise = 0;
  out.knee = hero.knee;
  out.look[0] = hero.headX + 0.02 * breath + 0.05 * nod;
  out.look[1] = 0.24 * eyes;
  out.look[2] = -0.03 * drift;

  const now = actAt(t, hero.acts);
  out.act = now?.act ?? null;
  if (!now) return out;
  const { act, u } = now, end = LENGTH[act];
  const on = hump(0, 1.3, end - 1.4, end, u);
  const [headX, headY, headZ] = out.look;
  if (act === 'lookUp') {
    const pan = Math.sin(smooth(1.6, end - 1.4, u) * Math.PI * 2);
    out.lean = mix(out.lean, -0.04, on);
    out.slide = mix(out.slide, charId === 'noir' ? 0.8 : 0.87, on); // the tails of his coat need the room behind him
    out.look[0] = mix(headX, -0.42 + 0.08 * Math.abs(pan), on);
    out.look[1] = mix(headY, 0.5 * pan, on);
    out.look[2] = mix(headZ, -0.08 * pan, on);
    out.twist += 0.1 * pan * on;
    if (charId !== 'gwen') for (const i of [0, 1]) reach(out, i, THIGH, on);
  } else if (act === 'bow') {
    out.lean = mix(out.lean, charId === 'gwen' ? 0.42 : 0.62, on);
    out.twist = mix(out.twist, 0, on);
    out.look[0] = mix(headX, 0.42 + 0.02 * breath, on);
    out.look[1] *= 1 - on; out.look[2] *= 1 - on;
    reach(out, 0, FOLD_OVER, on); reach(out, 1, FOLD_UNDER, hump(0.15, 1.4, end - 1.4, end, u));
  } else if (act === 'glance') {
    const turn = hump(0.1, 1.1, 2.4, 3.6, u) - 0.75 * hump(2.7, 3.9, 4.8, end, u);
    const side = charId === 'gwen' || charId === 'prowler' ? -1 : 1;
    out.look[1] = mix(headY, 0, on) + side * 0.95 * turn;
    out.look[0] -= 0.06 * Math.abs(turn);
    out.twist += side * 0.3 * turn;
    out.lean -= 0.08 * Math.abs(turn);
    out.shift += side * 0.015 * turn;
  } else if (act === 'neck') {
    const rub = hump(1.9, 2.4, end - 2.4, end - 1.9, u), round = Math.sin((u - 1.9) * 2.6);
    reach(out, 0, NAPE, hump(0, 2.1, end - 2.1, end, u));
    out.lean = mix(out.lean, 0.16, on);
    out.look[0] = mix(headX, 0.26 + 0.1 * rub * Math.cos((u - 1.9) * 2.6), on);
    out.look[1] = mix(headY, 0.12, on);
    out.look[2] = mix(headZ, 0.2 * round, rub);
    out.roll += 0.04 * on;
  } else if (act === 'bounce') {
    const drum = hump(0.2, 0.7, end - 0.8, end - 0.2, u);
    out.heel[0] = drum * (0.17 + 0.13 * Math.sin(u * 27));
    out.look[0] = mix(headX, 0.16, on);
    out.look[1] = mix(headY, -0.3, on);
  } else if (act === 'web') {
    const pick = hump(1.4, 1.8, end - 1.8, end - 1.4, u);
    reach(out, 1, WRIST_UP, on);
    reach(out, 0, PICK, hump(0.25, 1.5, end - 1.6, end - 0.1, u));
    out.lean = mix(out.lean, 0.34 + 0.01 * pick * Math.sin(u * 9), on);
    out.look[0] = mix(headX, 0.36, on);
    out.look[1] = mix(headY, 0.12 + 0.05 * pick * Math.sin(u * 2.3), on);
    out.look[2] = mix(headZ, 0.1, on);
  } else if (act === 'recline') {
    reach(out, 1, PEW_BACK, hump(0, 2.4, end - 2.6, end, u));
    reach(out, 0, THIGH, on);
    step(out, 0, [0.03, 0, 0.15], hump(0.5, 1.4, end - 1.6, end - 0.6, u));
    out.lean = mix(out.lean, -0.08, on);
    out.slide = mix(out.slide, 0.88, on);
    out.twist = mix(out.twist, 0.16, on);
    out.roll += 0.05 * on;
    out.look[0] = mix(headX, -0.1, on);
    out.look[1] = mix(headY, 0.35 * Math.sin(u * 0.8), on);
  } else if (act === 'brim') {
    const tip = hump(1.2, 1.7, 2.3, 2.9, u);
    reach(out, 0, BRIM, on);
    out.look[0] = mix(headX, 0.08 + 0.2 * tip, on);
    out.look[1] = mix(headY, -0.12, on);
  }
  out.rise = 0.22 * (out.slide - hero.slide); // further back the knees open, and the thighs would sink into the seat
  return out;
}
