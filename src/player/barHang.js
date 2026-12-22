// ===========================================================================
// What a hero does with a long hang from a bar, the way climbers pass one:
//   shake    one arm let go, dropped and shaken loose, then the other
//   pullUp   two slow pull-ups, the second locked off at the top for a look round
//   chalk    one hand to the small of the back for chalk, blown off, back on the bar
//   lSit     legs raised straight out in front and held, trembling by the end
//   swing    legs swept from side to side
// Between them he just hangs. The helicopter's bars each have a style of their own (HELI_SPOTS in config.js):
//   hang     as above
//   lean     off one hand, the arm on the tail's side out in the wind
//   tuck     knees up, ankles crossed
//   stream   legs blown out behind (hero.js)
// It depends on nothing but the time on the bar, so every machine shows the same.
// Sides are box sides like the rig: 0 = the model's right, 1 = its left.
// ===========================================================================

const FIRST = 4.5, REST = 3.2; // s before the first, and between them
const LET_GO = 0.3, REACH = 0.5; // s to open a hand, and to put it back
const LENGTH = { shake: 7.6, pullUp: 6.4, chalk: 4.6, lSit: 4.8, swing: 4.6 };
const ORDER = {
  prowler: ['pullUp', 'lSit', 'swing', 'shake'],
  miles: ['shake', 'swing', 'pullUp', 'chalk', 'lSit'],
  gwen: ['lSit', 'shake', 'swing', 'chalk', 'pullUp'],
  peter: ['shake', 'chalk', 'lSit', 'pullUp', 'swing'],
  noir: ['shake', 'pullUp', 'chalk', 'lSit'],
};

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hump = (a, b, c, d, x) => smooth(a, b, x) * (1 - smooth(c, d, x));

export function barRest() {
  const arm = () => ({ hold: 1, off: 0, x: 0, z: 0, y: 0, fore: 0, hand: 0 });
  return { act: null, arms: [arm(), arm()], pull: 0, legs: 0, knees: 0, sweep: 0, lean: 0, roll: 0, look: [0, 0] };
}

/** Which of them is on at `t` seconds into the hang, and how far in. */
function actAt(t, order) {
  const round = order.reduce((sum, a) => sum + LENGTH[a] + REST, 0);
  let u = t - FIRST;
  if (u < 0) return null;
  for (u %= round; ;) for (const act of order) {
    if (u < LENGTH[act]) return { act, u };
    u -= LENGTH[act] + REST;
    if (u < 0) return null;
  }
}

// One arm off the bar from `a` to `b`: how much of the free pose it has, and whether the hand still holds on.
function free(out, side, a, b, t) {
  const arm = out.arms[side];
  arm.hold = 1 - hump(a, a + LET_GO, b - REACH * 0.6, b, t);
  const off = hump(a, a + 0.55, b - REACH - 0.25, b - 0.1, t);
  const way = side ? 1 : -1;
  out.roll = way * 0.1 * off; // the weight goes under the hand that is left
  return { arm, off, way };
}

// Holding on with one hand leaves only the legs to play with.
const ONE_HAND = ['swing'];

export function barHang(t, charId, out, spot = null) {
  for (const arm of out.arms) { arm.hold = 1; arm.x = arm.z = arm.y = arm.fore = arm.hand = 0; arm.off = 0; }
  out.pull = out.legs = out.knees = out.sweep = out.lean = out.roll = 0;
  out.look[0] = out.look[1] = 0;
  const style = spot?.style;
  const now = actAt(t, style === 'lean' ? ONE_HAND : ORDER[charId] ?? ORDER.miles);
  out.act = now?.act ?? null;
  if (style === 'tuck') out.knees = 0.75 * smooth(0.4, 1.2, t);
  if (style === 'lean') {
    const side = spot.yaw > 0 ? 1 : 0, way = side ? 1 : -1, arm = out.arms[side];
    arm.hold = 1 - smooth(0.6, 0.6 + LET_GO, t);
    arm.off = smooth(0.65, 1.4, t);
    arm.x = 0.1 + 0.05 * Math.sin(t * 2.3);
    arm.z = way * (0.95 + 0.07 * Math.sin(t * 1.7));
    arm.fore = -0.3 + 0.06 * Math.sin(t * 2.9);
    out.roll = way * 0.14 * arm.off;
    out.look[0] = 0.25 * arm.off; // down at the street
    out.look[1] = 0.45 * arm.off * Math.sin(t * 0.55);
  }
  if (!now) return out;
  const { act, u } = now;
  if (act === 'shake') {
    const half = LENGTH.shake / 2, side = u < half ? 0 : 1, v = u - side * half;
    const { arm, off, way } = free(out, side, 0.1, half - 0.1, v);
    const loose = hump(0.75, 1.05, 2.3, 2.8, v), beat = v * 27;
    arm.off = off;
    arm.x = -0.12 + 0.07 * loose * Math.sin(beat);
    arm.z = way * (0.3 + 0.05 * loose * Math.sin(beat + 1));
    arm.fore = -0.32 + 0.16 * loose * Math.sin(beat - 0.7);
    arm.hand = 0.5 * loose * Math.sin(beat - 1.5);
    out.look[0] = 0.3 * off; out.look[1] = way * 0.5 * off;
  } else if (act === 'chalk') {
    const { arm, off, way } = free(out, 0, 0.1, LENGTH.chalk - 0.1, u);
    const dip = hump(0.5, 1.0, 2.0, 2.5, u), blow = smooth(2.0, 2.6, u);
    arm.off = off;
    arm.x = -0.15 + 0.75 * dip - 0.85 * blow + 0.05 * dip * Math.sin(u * 15); // feeling about in the bag
    arm.z = way * (0.35 - 0.5 * blow);
    arm.y = -way * (0.55 * dip + 0.3 * blow);
    arm.fore = -0.5 - 0.85 * dip - 1.45 * blow;
    out.look[0] = 0.22 * off * blow; out.look[1] = way * (0.55 * dip + 0.25 * blow) * off;
  } else if (act === 'pullUp') {
    out.pull = Math.max(0.85 * hump(0.1, 1.0, 1.2, 2.2, u), hump(2.6, 3.5, 5.1, 6.3, u));
    out.knees = Math.max(out.knees, out.pull);
    const top = hump(3.4, 3.8, 4.9, 5.3, u);
    out.look[0] = -0.12 * out.pull * (1 - top);
    out.look[1] = 0.65 * top * Math.sin((u - 3.5) * 3.6);
  } else if (act === 'lSit') {
    out.legs = hump(0.1, 1.2, 3.6, 4.7, u);
    out.knees *= 1 - out.legs;
    out.legs += 0.018 * smooth(2.0, 3.5, u) * out.legs * Math.sin(u * 41);
    out.lean = out.legs;
    out.look[0] = 0.15 * out.legs;
  } else {
    out.sweep = Math.sin((u / LENGTH.swing) * Math.PI * 5) * hump(0, 1.1, LENGTH.swing - 1.5, LENGTH.swing, u);
  }
  return out;
}
