// An iron fire escape on the +Z face of a brick building: a landing under every row of windows, a stair
// through a hatch to the next, a raised drop ladder over the street and a ladder over the parapet.

const IRON = 0x2b2f38; // one colour throughout: its parts overlap
const HALF = 3.3, DEPTH = 1.5, DECK = 0.14; // m; two window bays wide, its brackets on the piers between them
const ABOVE_FLOOR = 0.3; // m from the floor line up to the deck, between one row's lintels and the next one's sills
const RAIL = 1; // m
const FOOT = 0.1, HEAD = 2.7, HATCH = 1.2; // x where a stair starts and ends, and where the hatch over it begins
const LANE = [0.72, 1.32]; // the stair's sides, m out from the wall

/**
 * x: the middle, between two bays. wall: z of the face. base: y of the lowest floor line, floorH apart.
 * top: y of the parapet, roof: y inside it. fromRoof: `base` is a roof to walk out on, not a shopfront's top.
 */
export function fireEscape({ box, beam, collider }, { x, wall, base, floors, floorH, top, roof, fromRoof = false }) {
  const bar = (x0, x1, y, z0, z1, h) => box(x + (x0 + x1) / 2, y, wall + (z0 + z1) / 2, x1 - x0, h, z1 - z0, IRON);
  const rod = (a, b, r = 0.025) => beam([x + a[0], a[1], wall + a[2]], [x + b[0], b[1], wall + b[2]], r, IRON);

  function landing(y, hatch) {
    collider(x, y, wall + DEPTH / 2, HALF * 2, DECK, DEPTH);
    // frame, then slats with daylight between them, cut short at the hatch
    for (const z of [0, DEPTH - 0.06]) bar(-HALF, HALF, y, z, z + 0.06, DECK);
    for (const s of [-1, 1]) bar(s * HALF - (s > 0 ? 0.06 : 0), s * HALF + (s > 0 ? 0 : 0.06), y, 0.06, DEPTH - 0.06, DECK);
    for (let z = 0.1; z < DEPTH - 0.12; z += 0.12) {
      const cut = hatch && z + 0.075 > LANE[0] && z < LANE[1];
      bar(-HALF + 0.06, cut ? HATCH : HALF - 0.06, y + DECK - 0.04, z, z + 0.075, 0.04);
      if (cut) bar(HEAD, HALF - 0.06, y + DECK - 0.04, z, z + 0.075, 0.04);
    }
    if (hatch) for (const u of [HATCH, HEAD]) bar(u - 0.02, u + 0.02, y + 0.04, 0.06, DEPTH - 0.06, DECK - 0.04);
    // railing on the three open sides
    const deck = y + DECK, out = DEPTH - 0.05, end = HALF - 0.03;
    for (const h of [0.12, RAIL]) {
      bar(-HALF, HALF, deck + h - 0.05, out - 0.025, out + 0.025, 0.05);
      for (const s of [-1, 1]) bar(s * end - 0.025, s * end + 0.025, deck + h - 0.05, 0, out, 0.05);
    }
    for (let i = 0; i <= 16; i++) {
      const u = -end + (i / 16) * end * 2, w = i % 8 ? 0.015 : 0.03;
      bar(u - w, u + w, deck, out - w, out + w, RAIL);
    }
    for (const s of [-1, 1]) for (const z of [0.3, 0.6, 0.9, 1.2]) bar(s * end - 0.015, s * end + 0.015, deck, z - 0.015, z + 0.015, RAIL);
    // brackets back to the wall
    for (const u of [-HALF + 0.1, 0, HALF - 0.1]) {
      rod([u, y - 0.95, 0], [u, y + 0.03, DEPTH - 0.15], 0.035);
      bar(u - 0.06, u + 0.06, y - 1.1, 0, 0.04, 1.1);
    }
  }

  function stair(from, to) {
    const steps = Math.round((to - from) / 0.29), run = HEAD - FOOT;
    for (const z of LANE) {
      beam([x + FOOT, from, wall + z], [x + HEAD, to - 0.02, wall + z], 0.07, IRON, 0.035);
      rod([FOOT, from + 0.85, z], [HEAD, to + 0.85, z]);
      for (const t of [0, 0.5, 1]) rod([FOOT + run * t, from + (to - from) * t, z], [FOOT + run * t, from + (to - from) * t + 0.85, z], 0.02);
    }
    for (let i = 1; i < steps; i++) {
      const u = FOOT + (run * i) / steps;
      bar(u - 0.11, u + 0.11, from + ((to - from) * i) / steps - 0.015, ...LANE, 0.03);
    }
  }

  function ladder(u, z, from, to) {
    for (const s of [-1, 1]) rod([u + s * 0.23, from, z], [u + s * 0.23, to, z]);
    for (let y = from + 0.15; y < to - 0.05; y += 0.3) bar(u - 0.23, u + 0.23, y - 0.0125, z - 0.0125, z + 0.0125, 0.025);
  }

  let below = fromRoof ? base : null, y;
  for (let k = fromRoof ? 1 : 0; k < floors; k++) {
    y = base + k * floorH + ABOVE_FLOOR;
    landing(y, below !== null);
    if (below !== null) stair(below, y + DECK);
    else ladder(-2.6, DEPTH + 0.06, y - 2.3, y + DECK + RAIL + 0.15);
    below = y + DECK;
  }
  // up the pier, over the parapet and down to the roof
  const over = top + 0.8;
  ladder(0, 0.36, below, over);
  for (const s of [-0.23, 0.23]) {
    rod([s, over, 0.36], [s, over, -0.36]);
    rod([s, over, -0.36], [s, roof, -0.36]);
  }
}
