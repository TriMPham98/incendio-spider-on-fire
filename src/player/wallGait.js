import * as THREE from 'three';

// ===========================================================================
// Wall-crawl gait: decides where each palm and toe is on the wall. A planted limb stays
// at a fixed point in the world while the body climbs past it, then swings ahead to a new
// hold in the direction of travel. Diagonal pairs (hand + opposite foot) move together
// with >= 2 limbs always planted so the climber never floats.
// hero.js shapes the trunk around the result, bodyContacts.js puts the skinned limbs on it.
// Holds are only placed where there is wall: near a ledge or vertical corner the limbs
// snap inside the edge, and a foot with nothing behind it hangs free (`grip` fades to 0).
// ===========================================================================

const STANCE = 0.88; // m the body travels past a planted limb vertically (long, unhurried strides)
const SIDE_STANCE = 0.74; // same, sideways
const MAX_LAG = 0.58; // m from its home at which a limb lets go whatever the rhythm says
const PIVOT_LAG = 0.16; // m from where the turn will carry its home at which a limb steps ahead into it
const PIVOT_RATE = 7; // 1/s: pace of those steps, quick enough that no limb is left out to the side
const TURN_EASE = 4.5; // 1/s: how fast the rest of a turn runs out (the roll spring in hero.js)
const HAND_X = 0.44, HAND_Y = 0.55; // m a hand keeps outside the middle line and above the body centre in a turn
const FOOT_X = 0.12, FOOT_Y = 0.88; // same for a foot, below the centre
const HAND_OUT = 0.46, FOOT_OUT = 0.26; // m at most out from the middle line in a turn: arms and legs flung wider read as a frog
const GATHER = 14; // 1/s: how quickly a hold beyond that is drawn in
const CARRY = 25; // 1/s: how quickly a hold gives way at that edge
const PIVOT_REACH = 0.2; // m farther ahead a limb sets down while the body crawls on through a turn
const TURN_LEAD = 1; // rad: most of a turn the limbs reach ahead into
const WALL = 0.4; // body centre to the wall it clings to
const DEEP = 0.88; // farthest wall a limb can still touch (ledges & 90° corner faces)
const NEAR = 0.05;
const SEARCH = 0.1, SEARCH_STEPS = 12; // m per step, steps back toward the body to look for wall
const EDGE = 0.05; // m a palm or toe keeps inside the edge it found
const SIDE_HAND = 0.35; // m from the middle line to each hand in a sideways crawl (prevents arm crossover)
const SIDE_FOOT = 0.32; // m from the middle line to each foot in a sideways crawl (prevents leg crossover)
const HAND_LEAD = 0.07; // m farther ahead the hands work on the move, so they let go beside the shoulder and never trail at the waist; the feet work higher too, so each stride passes through the resting pose: one leg long, the other knee drawn up beside the hip
const CENTRE = 1; // height of the body centre the figure rolls about

// [across, up] from the feet, rhythm offset, diagonal pair. Order: armL, armR, legL, legR (box sides).
// Sleek Spider-Man crawl proportions: chest close to the wall, hands reaching mid-high,
// elongated legs taking long, unhurried strides.
const LIMBS = [
  [-0.27, 1.54, 0.00, 0],
  [0.27, 1.48, 0.50, 1],
  [-0.19, 0.12, 0.47, 1],
  [0.19, 0.20, 0.97, 0],
];

const UP = new THREE.Vector3(0, 1, 0);
// Where the limbs settle once the hero has stopped, [across, up] from the body centre: one hand high and
// the leg under it long, the other hand at the shoulder over a bent knee. Order: high side, low side.
const REST_AFTER = 0.25, REST_RATE = 3.4, REST_NEAR = 0.1; // s, 1/s, m
const REST_HAND = [[0.27, 1.07], [0.38, 0.5]], REST_FOOT = [[0.15, -0.92], [0.25, -0.58]];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ease = (t) => t * t * (3 - 2 * t);
const glide = (t) => t * t * t * (t * (6 * t - 15) + 10); // leaves and lands without a jolt

export function createWallGait() {
  const limbs = LIMBS.map(([x, y, offset, pair], idx) => ({
    x, y, offset, pair,
    isHand: idx < 2,
    side: idx % 2 === 0 ? -1 : 1,
    point: new THREE.Vector3(), // where the palm / toe is now (world)
    from: new THREE.Vector3(),
    fromX: 0, fromY: 0, // the same hold seen from the body
    hold: new THREE.Vector3(), holdNormal: new THREE.Vector3(0, 0, -1), // picked at lift-off for a step into a turn
    to: new THREE.Vector3(),
    home: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 0, -1), // outward wall normal at this limb's hold
    fromNormal: new THREE.Vector3(0, 0, -1),
    toNormal: new THREE.Vector3(0, 0, -1),
    homeNormal: new THREE.Vector3(0, 0, -1),
    swing: -1, // 0..1 while reaching for the next hold, -1 planted
    fastSwing: false, // half-step take-off from rest finishes quickly so the other pair doesn't over-stretch
    rest: false, // stepping into the resting hold
    pivot: false, // stepping into a turn of the body
    trackHome: false, // true when pivot-stepping in place during camera/body rotation
    armed: true, // may start the swing of this cycle
    lift: 0, // 0..1 peeled off the wall
    grip: 1, // 0..1 how much it has a hold at all
    held: true, // wall found for its home
    reach: 0, // about -1..1: how far above (+) or below (-) its home the limb is
    reachX: 0, // about -1..1: how far along +right (+) or -right (-) from its home the limb is
  }));
  const into = new THREE.Vector3(0, 0, 1), probe = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0), dir = new THREE.Vector3(), target = new THREE.Vector3();
  const rightR = new THREE.Vector3(1, 0, 0), upR = new THREE.Vector3(0, 1, 0), delta = new THREE.Vector3();
  const tmpN = new THREE.Vector3(), carried = new THREE.Vector3(), cornerOut = new THREE.Vector3();
  let active = false, wasMoving = false;
  let restT = 0, restSide = 0; // s stopped, and the side whose hand rests high
  let turnSign = 0; // way round of the turn being made
  let turnW = 0; // 0..1: how much the body is coming round
  let settling = false, lastPair = -1; // still evening out the steps after a change of heading, and the pair that stepped last
  let phase = 0, curRoll = 0, spread = 0, lead = 0;

  // distance from the body plane to the wall straight ahead of (x, y, z), or -1.
  // Accepts any vertical front-hemisphere wall face (dot < -0.42) so limbs straddle 90° corners.
  function wallAt(grid, root, px, py, pz, outNormal = null) {
    const d = (px - root.x) * into.x + (pz - root.z) * into.z;
    probe.set(px - into.x * d, py, pz - into.z * d);
    const hit = grid.raycast(probe, into, DEEP);
    if (hit && hit.distance >= NEAR && Math.abs(hit.normal.y) < 0.25 && hit.normal.dot(into) < -0.42) {
      if (outNormal) outNormal.copy(hit.normal);
      return hit.distance;
    }
    return -1;
  }

  // Put p on the wall. Past a horizontal ledge, slide vertically toward the body's middle;
  // past a vertical building corner, slide laterally back toward the body's centerline.
  // False if there is no wall behind the limb.
  function onWall(grid, root, p, outNormal = null) {
    if (!grid) {
      if (outNormal) outNormal.copy(into).negate();
      return true;
    }
    let depth = wallAt(grid, root, p.x, p.y, p.z, outNormal);
    if (depth < 0) {
      // 1. Vertical edge search (roof ledges, overhangs, window sills);
      // feet searching up stop at waist height (midY) so they hang free under overhangs.
      const midY = root.y + CENTRE;
      const backY = p.y > midY ? -1 : 1;
      let miss = p.y, hit = p.y;
      for (let i = 0; i < SEARCH_STEPS && depth < 0; i++) {
        miss = hit;
        hit += backY * SEARCH;
        if (backY > 0 && hit > midY) break;
        depth = wallAt(grid, root, p.x, hit, p.z, outNormal);
      }
      if (depth >= 0) {
        for (let i = 0; i < 4; i++) { // close in on the edge, so holds do not jump in steps
          const mid = (miss + hit) / 2, d = wallAt(grid, root, p.x, mid, p.z, outNormal);
          if (d < 0) miss = mid; else { hit = mid; depth = d; }
        }
        p.y = hit + backY * EDGE;
      } else {
        // 2. Lateral edge search (vertical building corners & billboard sides)
        const across = (p.x - root.x) * right.x + (p.z - root.z) * right.z;
        const backX = across >= 0 ? -1 : 1;
        const span = Math.abs(across) + 0.16; // allow crossing slightly past centerline mid-corner
        const maxSteps = Math.min(SEARCH_STEPS, Math.ceil(span / SEARCH) + 1);
        let missA = across, hitA = across;
        for (let i = 0; i < maxSteps && depth < 0; i++) {
          missA = hitA;
          hitA = across + backX * Math.min(span, (i + 1) * SEARCH);
          depth = wallAt(grid, root, root.x + right.x * hitA, p.y, root.z + right.z * hitA, outNormal);
        }
        if (depth < 0) return false;
        for (let i = 0; i < 4; i++) {
          const mid = (missA + hitA) / 2;
          const d = wallAt(grid, root, root.x + right.x * mid, p.y, root.z + right.z * mid, outNormal);
          if (d < 0) missA = mid; else { hitA = mid; depth = d; }
        }
        const snapped = hitA + backX * EDGE;
        const dx = snapped - across;
        p.addScaledVector(right, dx);
        const dInset = wallAt(grid, root, p.x, p.y, p.z, outNormal);
        if (dInset >= 0) depth = dInset;
      }
    }
    p.addScaledVector(into, depth - (p.x - root.x) * into.x - (p.z - root.z) * into.z);
    return true;
  }

  return {
    limbs,
    into,
    right,
    get roll() { return curRoll; },
    get phase() { return phase; },
    get active() { return active; },
    stop() { active = false; },
    /**
     * root: feet position, yaw: facing (into the wall), roll: lean within the wall plane,
     * grid: colliders to look for holds in (none = wall everywhere),
     * side / up: speed toward the figure's +x and upward, skid: limbs drag instead of stepping,
     * opts: optional { toGo: how far the body is still to turn } and per-character hold geometry { handX, handY, footX, footY, scale, skidVel }.
     */
    update(dt, root, yaw, roll, side, up, skid = false, grid = null, opts = null) {
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      into.set(Math.sin(yaw), 0, Math.cos(yaw));
      let dRoll = roll - curRoll;
      dRoll = Math.atan2(Math.sin(dRoll), Math.cos(dRoll));
      const rollRate = active && dt > 0 ? Math.abs(dRoll) / dt : 0;
      const turning = rollRate > 0.25;
      curRoll = roll;
      const speed = Math.hypot(side, up);
      const moving = speed > 0.15 && !skid;
      // Coming round to a new heading. The limbs know where the turn ends, so they reach ahead into it.
      const toGo = active && !skid ? opts?.toGo ?? 0 : 0;
      const swerving = Math.abs(toGo) > 0.2;
      turnW += ((swerving ? 1 : 0) - turnW) * (1 - Math.exp(-dt * (swerving ? 18 : 6)));
      const cr = Math.cos(roll), sr = Math.sin(roll);
      rightR.set(right.x * cr, sr, right.z * cr);
      upR.set(-right.x * sr, cr, -right.z * sr);
      const sc = opts?.scale ?? 1;
      // going sideways both hands and feet widen cleanly so the trailing limb closes up without crossing its partner
      // (kept through a stop, so the holds it was resting on do not drift out of reach)
      const across01 = moving ? Math.abs(side * cr + up * sr) / speed : spread;
      spread += (across01 - spread) * (1 - Math.exp(-dt * (across01 > spread ? 14 : 6)));
      lead += ((moving ? HAND_LEAD : 0) - lead) * (1 - Math.exp(-dt * 8));
      for (const l of limbs) {
        const base = l.isHand ? (opts?.handX ?? Math.abs(l.x)) : (opts?.footX ?? Math.abs(l.x));
        const wide = l.isHand ? SIDE_HAND : SIDE_FOOT;
        const bx = (base + (Math.max(base, wide) - base) * spread) * l.side * sc;
        // and the hands reach higher, so the one the body closes on never folds up under its own shoulder
        const by = (l.isHand ? (opts?.handY ?? l.y) + 0.24 * spread * spread + lead : (opts?.footY ?? l.y) + 0.02 * (lead / HAND_LEAD) * (1 - spread));
        const y = (by - CENTRE) * sc;
        l.home.copy(root).addScaledVector(rightR, bx).addScaledVector(upR, y);
        l.home.y += CENTRE;
        l.home.addScaledVector(into, WALL);
        l.homeNormal.copy(into).negate();
        l.held = onWall(grid, root, l.home, l.homeNormal);
        l.grip += ((l.held ? 1 : 0) - l.grip) * (1 - Math.exp(-dt * 14));
      }
      if (!active || skid) {
        active = true;
        wasMoving = false;
        settling = false;
        lastPair = -1;
        const sv = skid ? opts?.skidVel : null;
        for (const l of limbs) {
          l.point.copy(l.home);
          l.to.copy(l.home);
          l.normal.copy(l.homeNormal);
          l.fromNormal.copy(l.homeNormal);
          l.toNormal.copy(l.homeNormal);
          if (sv) {
            // hands claw opposite to skid velocity (dragging behind); feet brace slightly ahead
            const svSide = sv.x * right.x + sv.z * right.z;
            const svUp = sv.y;
            const svMag = Math.hypot(svSide, svUp);
            if (svMag > 0.5) {
              const drag = clamp(svMag / 16, 0, 1) * (l.isHand ? -0.18 : 0.10);
              l.point.addScaledVector(right, (svSide / svMag) * drag);
              l.point.y += (svUp / svMag) * drag;
              if (!onWall(grid, root, l.point, l.normal)) {
                l.point.copy(l.home);
                l.normal.copy(l.homeNormal);
              }
            }
          }
          l.swing = -1;
          l.trackHome = l.pivot = l.rest = false;
          l.lift = 0;
          delta.copy(l.point).sub(l.home);
          l.reach = clamp(delta.dot(upR) / (STANCE / 2), -1.3, 1.3);
          l.reachX = clamp(delta.dot(rightR) / (SIDE_STANCE / 2), -1.3, 1.3);
          l.armed = true;
        }
        return;
      }

      // longer, unhurried strides while keeping reach <= 0.58 m and >= 2 limbs always planted
      let stance = 0, stride = 1, hold = 1, bodySideFrac = 0;
      if (moving) {
        dir.copy(right).multiplyScalar(side / speed);
        dir.y = up / speed;
        const sideDot = dir.dot(rightR);
        bodySideFrac = Math.abs(sideDot);
        if (!wasMoving) {
          // fresh cling starts with a quick half-step; when moving sideways, lead with the pair
          // whose foot is on the leading side so neither foot ever drags across the centerline.
          let maxOff = 0;
          for (const l of limbs) {
            const a = (l.point.x - l.home.x) * right.x + (l.point.z - l.home.z) * right.z;
            maxOff = Math.max(maxOff, Math.hypot(a, l.point.y - l.home.y));
          }
          if (maxOff < 0.15) phase = (bodySideFrac > 0.45 && sideDot < 0) ? 0.6 : 0.1;
        }
        stance = (STANCE + (SIDE_STANCE - STANCE) * bodySideFrac) * sc;
        hold = clamp(0.68 - 0.013 * speed, 0.6, 0.66); // a quick reach, then all four down while the body hauls
        stride = stance / hold;
        phase = (phase + speed * dt / stride) % 1;
      }
      wasMoving = moving;

      // Signed body-local lateral coordinate along rightR (relative to body center)
      const acrossOf = (p) =>
        (p.x - root.x) * rightR.x + (p.y - (root.y + CENTRE)) * rightR.y + (p.z - root.z) * rightR.z;

      // Clamp target p laterally along rightR so a limb never crosses the body centerline onto its partner's side
      const keepSide = (p, l) => {
        const minCenter = (l.isHand ? 0.10 + (HAND_X - 0.10) * turnW : 0.08) * sc; // wider while a turn is on: the head swings that way
        const cur = l.side * acrossOf(p);
        if (cur < minCenter) p.addScaledVector(rightR, l.side * (minCenter - cur));
      };

      // snapshot which pairs were swinging at frame start so the next pair waits a crisp beat after touchdown
      const pair0Busy = limbs[0].swing >= 0 || limbs[3].swing >= 0;
      const pair1Busy = limbs[1].swing >= 0 || limbs[2].swing >= 0;

      const turnIn = (t) => opts?.turnIn?.(t) ?? clamp(toGo, -TURN_LEAD, TURN_LEAD) * (1 - Math.exp(-TURN_EASE * t));
      const upOf = (p) => (p.x - root.x) * upR.x + (p.y - (root.y + CENTRE)) * upR.y + (p.z - root.z) * upR.z;
      // The one hold a limb reaches for in a turn, picked as it lifts off and kept: where it wants to be
      // midway through the time it will then stay down, seen from the body as that will be on touchdown.
      const turnHold = (l, out) => {
        const t = 1 / PIVOT_RATE, land = turnIn(t), rest = turnIn(1.5 * t) - land;
        const x0 = acrossOf(l.home), y0 = upOf(l.home);
        let x = x0 * Math.cos(rest) - y0 * Math.sin(rest), y = y0 * Math.cos(rest) + x0 * Math.sin(rest);
        if (speed > 0.15) y += PIVOT_REACH * sc; // it crawls head first, so ahead is up
        x = l.side * Math.max(l.side * x, (l.isHand ? HAND_X : FOOT_X) * sc);
        y = l.isHand ? Math.max(y, HAND_Y * sc) : Math.min(y, -FOOT_Y * sc);
        const c = Math.cos(land), n = Math.sin(land);
        out.copy(root).addScaledVector(rightR, x * c - y * n).addScaledVector(upR, y * c + x * n);
        out.y += CENTRE;
        out.addScaledVector(into, WALL);
        if (speed > 0.15) out.addScaledVector(right, side * t).addScaledVector(UP, up * t);
        out.y = Math.max(out.y, 0.04);
        return out;
      };

      // While the body turns over its holds, a hand stays beside the head and a foot below the hips on
      // its own side: one that would end up under the body is carried along at that edge instead.
      const keepClear = (l, p, w, wIn = w) => {
        const x = l.side * acrossOf(p);
        const y = (p.x - root.x) * upR.x + (p.y - (root.y + CENTRE)) * upR.y + (p.z - root.z) * upR.z;
        const dx = Math.max(0, (l.isHand ? HAND_X : FOOT_X) * sc - x);
        const dy = l.isHand ? Math.max(0, HAND_Y * sc - y) : -Math.max(0, y + FOOT_Y * sc);
        const wide = Math.max(0, x - (l.isHand ? HAND_OUT : FOOT_OUT) * sc);
        if (!dx && !dy && !wide) return;
        p.addScaledVector(rightR, l.side * (dx * w - wide * wIn)).addScaledVector(upR, dy * w);
        p.y = Math.max(p.y, 0.04);
        if (grid && !onWall(grid, root, p)) p.copy(l.home);
      };

      // In a turn the diagonal pairs step in alternation, both limbs of a pair together.
      // The straight-line rhythm picks up again from the last pair to step.
      let pivotPair = -1;
      if (swerving && turnSign !== Math.sign(toGo)) lastPair = -1; // a fresh turn starts with its own leading hand
      turnSign = swerving ? Math.sign(toGo) : 0;
      if ((swerving || settling) && !pair0Busy && !pair1Busy) {
        const behind = [0, 0];
        for (const l of limbs) if (l.held) behind[l.pair] = Math.max(behind[l.pair], l.point.distanceTo(turnHold(l, target)));
        const p = lastPair === 0 ? 1 : lastPair === 1 ? 0 : toGo > 0 ? 0 : 1; // the hand the body turns toward goes first, or it ends up under the chin
        let due = behind[p] > PIVOT_LAG * sc;
        if (!swerving && moving) {
          // straight again, but the turn left the pairs unevenly spaced: step early if a hold is
          // running out, until a pair comes due on its own beat
          let trail = 0;
          for (const l of limbs) if (l.held && l.pair === p) trail = Math.max(trail, delta.copy(l.home).sub(l.point).dot(dir));
          const onBeat = (phase + (p === 0 ? 0 : 0.5)) % 1 < 0.2;
          due = onBeat || trail > stance * 0.42;
          if (onBeat) settling = false;
        } else if (!swerving) settling = due = false; // at rest the holds stay where they are
        if (due) {
          pivotPair = lastPair = p;
          phase = p === 0 ? 0 : 0.5;
        }
      }
      // Stopped: whatever stride that was in, bring the limbs one at a time into a hold worth resting in.
      restT = moving || swerving || turning ? 0 : restT + dt;
      if (!restT) restSide = 0;
      let restLimb = null;
      if (restT > REST_AFTER && !pair0Busy && !pair1Busy) {
        restSide ||= upOf(limbs[0].point) > upOf(limbs[1].point) ? -1 : 1;
        let most = REST_NEAR * sc;
        for (const l of limbs) {
          if (!l.held) continue;
          const [x, y] = (l.isHand ? REST_HAND : REST_FOOT)[l.side === restSide ? 0 : 1];
          target.copy(root).addScaledVector(rightR, x * l.side * sc).addScaledVector(upR, y * sc).addScaledVector(into, WALL);
          target.y = Math.max(target.y + CENTRE, 0.04);
          tmpN.copy(l.homeNormal);
          if (!onWall(grid, root, target, tmpN)) continue;
          const far = l.point.distanceTo(target);
          if (far > most) { most = far; restLimb = l; l.hold.copy(target); l.holdNormal.copy(tmpN); }
        }
      }
      if (swerving) settling = true;
      if (!settling) lastPair = -1;

      for (let i = 0; i < limbs.length; i++) {
        const l = limbs[i];
        const c = (phase + l.offset) % 1; // swings while below 1 - hold
        if (c >= 1 - hold) l.armed = true;
        if (l.swing < 0) {
          const off = l.point.distanceTo(l.home);
          // moved by something else, or the hold is now out of reach behind or inside the body
          const depth = (l.point.x - root.x) * into.x + (l.point.z - root.z) * into.z;
          if (!l.held) { l.point.copy(l.home); l.normal.copy(l.homeNormal); l.reach = 0; l.reachX = 0; continue; } // hanging free
          if (off > 1.25 || depth > DEEP + 0.15 || depth < NEAR) {
            l.point.copy(l.home); l.normal.copy(l.homeNormal); l.reach = 0; l.reachX = 0; continue;
          }
          const otherBusy = l.pair === 0 ? pair1Busy : pair0Busy;
          const pairClear = !otherBusy && limbs.every((o) => o.swing < 0 || o.pair === l.pair);
          const beat = moving && !swerving && !settling && l.armed && pairClear && c < (1 - hold) * 0.5;
          // A limb left behind on the previous face after rounding a 90° corner steps cleanly onto the new face
          const oldFace = Boolean(grid && l.normal.dot(into) > -0.25 && pairClear);
          // At rest, planted limbs stay in their resting holds
          // unless over-stretched past MAX_LAG (or pivot-stepping when rotating in place / finishing a corner).
          const lagLimit = (swerving ? PIVOT_LAG : turning ? 0.34 : MAX_LAG) * sc;
          const lag = (off > lagLimit && (pairClear || off > 0.88 * sc)) || oldFace;
          if (l === restLimb || (pivotPair >= 0 ? l.pair === pivotPair : beat || (lag && !swerving && !settling && !restSide))) {
            l.rest = l === restLimb;
            l.swing = 0;
            l.fastSwing = (moving && off < stance * 0.25) || oldFace;
            l.trackHome = !moving && !l.rest && (lag || pivotPair >= 0);
            l.pivot = swerving;
            if (l.pivot) {
              turnHold(l, l.hold);
              l.holdNormal.copy(l.homeNormal);
              if (!onWall(grid, root, l.hold, l.holdNormal)) { l.hold.copy(l.home); l.holdNormal.copy(l.homeNormal); }
            }
            l.armed = false;
            l.from.copy(l.point);
            l.fromX = acrossOf(l.point);
            l.fromY = (l.point.x - root.x) * upR.x + (l.point.y - (root.y + CENTRE)) * upR.y + (l.point.z - root.z) * upR.z;
            l.fromNormal.copy(l.normal);
            l.to.copy(l.home);
            l.toNormal.copy(l.homeNormal);
          }
        }
        l.lift = 0;
        if (l.swing >= 0) {
          const baseRate = moving ? clamp(speed / stride / (1 - hold), 2.5, 11.5) : (l.trackHome ? 5.8 : 4.8);
          // coming round to a new heading the limbs patter to keep up with the body
          const rate = l.rest ? REST_RATE : l.pivot ? PIVOT_RATE : l.fastSwing ? baseRate * 1.7 : baseRate;
          l.swing = Math.min(1, l.swing + dt * rate);
          if (l.pivot || (l.rest && !moving)) {
            target.copy(l.hold);
            l.to.copy(l.hold);
            l.toNormal.copy(l.holdNormal);
          } else if (moving) {
            // land half a stance ahead of home, allowing for what the body still travels meanwhile
            const left = (1 - l.swing) / rate;
            target.copy(l.home);
            target.addScaledVector(dir, stance / 2 * (1 - 0.6 * Math.min(1, Math.abs(toGo))) + speed * left);
            keepSide(target, l);
            target.y = Math.max(target.y, 0.04); // not through the street
            tmpN.copy(l.homeNormal);
            if (!onWall(grid, root, target, tmpN)) {
              target.copy(l.home);
              tmpN.copy(l.homeNormal);
            }
            l.to.copy(target);
            l.toNormal.copy(tmpN);
          } else {
            // stopping mid-stride: finish placing onto committed hold;
            // rotating in place / clearing a corner: track the rotated home hold cleanly
            if (l.trackHome) { l.to.copy(l.home); l.toNormal.copy(l.homeNormal); }
            target.copy(l.to);
            keepSide(target, l);
            target.y = Math.max(target.y, 0.04);
            tmpN.copy(l.toNormal);
            if (!onWall(grid, root, target, tmpN)) {
              target.copy(l.home);
              tmpN.copy(l.homeNormal);
            }
            l.toNormal.copy(tmpN);
          }
          const u = l.swing;
          const e = ease(u);
          const cornerCross = l.fromNormal.dot(l.toNormal) < 0.5;
          l.point.lerpVectors(l.from, target, e);
          if (l.pivot) { // picks up the body's own turning as it lifts, and hands it back as it sets down
            carried.copy(root).addScaledVector(rightR, l.fromX).addScaledVector(upR, l.fromY);
            carried.y += CENTRE;
            carried.addScaledVector(into, WALL);
            carried.lerpVectors(l.from, carried, glide(Math.min(1, u * 1.4)));
            l.point.lerpVectors(carried, target, e);
          }
          // subtle outward spider-arc tangent to the wall so limbs clear ribs/hips when swinging
          const arc = Math.sin(Math.PI * u) * (l.isHand ? 0.04 : 0.045) * sc * l.side;
          l.point.addScaledVector(rightR, arc);
          if (cornerCross) {
            // arch slightly outward around the 90° corner vertex so palms/toes never slice through brick
            cornerOut.copy(l.fromNormal).add(l.toNormal);
            if (cornerOut.lengthSq() > 1e-4) {
              cornerOut.normalize();
              l.point.addScaledVector(cornerOut, Math.sin(Math.PI * u) * 0.08 * sc);
            }
          } else if (grid && !onWall(grid, root, l.point)) {
            l.point.lerpVectors(l.from, target, e);
          }
          l.normal.lerpVectors(l.fromNormal, l.toNormal, e);
          if (l.normal.lengthSq() > 1e-4) l.normal.normalize();
          else l.normal.copy(l.toNormal);
          // fast peel-off, controlled deliberate plant
          l.lift = Math.pow(Math.sin(Math.PI * u), 0.72) * (1 - 0.16 * u);
          if (l.swing >= 1) { l.swing = -1; l.trackHome = l.pivot = l.rest = false; l.normal.copy(l.toNormal); }
        }
        // a planted limb is eased along, a reaching one bows out around the body and lands clear of it
        if (l.held && turnW > 0.01) {
          if (l.swing >= 0) keepClear(l, l.point, turnW * ease(Math.min(1, 4 * l.swing)));
          else if (swerving) keepClear(l, l.point, turnW * (1 - Math.exp(-dt * CARRY)), turnW * (1 - Math.exp(-dt * GATHER)));
        }
        delta.copy(l.point).sub(l.home);
        l.reach = clamp(delta.dot(upR) / (STANCE * 0.5 * sc), -1.3, 1.3);
        l.reachX = clamp(delta.dot(rightR) / (SIDE_STANCE * 0.5 * sc), -1.3, 1.3);
      }
    },
  };
}
