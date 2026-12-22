import { aimCar, pinCar } from './vehicleWeb.js';
import * as THREE from 'three';
import { GRAVITY, DRAG, applyDrag, airSteer } from './physics.js';
import { WORLD, isInSanctuary } from '../world/config.js';
import { HANG_LINE } from './poses.js';
import { LINE_OUT } from './lineHold.js';
import {
  WEB_SEGMENTS,
  createWebStrand,
  createWebSplatPool,
  createWebMistPool,
  createDetachedWebPool,
  queryPolylineBoxes,
  pushPointOutOfBoxes,
  clampDisplacementAgainstBoxes,
} from './webVisuals.js';

// ---------------------------------------------------------------------------
// Ember tether: pull-in swing + zip. Registered into player.abilities.
//   LMB / E  : fire tether. Hold to swing. One press is one swing: a line
//             that snags or tops out is over, and holding on never fires the next one.
//             A line too long for the street does not end there: the hero runs it out, hurdles what is in
//             the way and kicks off into the next arc. Holding S lands instead.
//             On the ground a quick tap is a melee hit (see takeTap); holding past TAP_TIME hops, then fires.
//             With A / D held near a street corner, the line goes to that corner and whips the hero round it.
//   W        : reel in harder + pump.   A/D : steer.   Mouse: the arc bends toward where you look.
//   RMB / Q  : zip - hold to be yanked straight to the anchor (vaults roof edges).
//             Look down and it goes to the exact point under the crosshair: roof, street or wall.
//   S        : brake the swing. Once still, the hero flips into an upside-down hang.
//   Space / release : let go. The boost scales with timing: let go on the upswing.
// The rope is a spring-damper with slack: zero force while slack, firm when taut.
// Gravity drives the pendulum; W reels + pulls in on demand. The rope auto-reels only
// when the bottom of the arc would scrape the street.
// ---------------------------------------------------------------------------

export const SWING = {
  // aiming / anchors
  MAX_RAY: 95,            // camera-center raycast range (m)
  AUTO_RANGE: 75,         // auto-anchor search radius (m)
  AUTO_MIN_RISE: 9,       // auto anchor must be this far above the player (m)
  RAY_MIN_RISE: 4,        // camera-ray anchors must be this far above the player (m)
  PREVIEW_INTERVAL: 0.09, // reticle refresh period (s)
  // rope
  ROPE_SHORTEN: 0.99,     // rest length = distance * this at attach (near 1: no yank)
  MIN_ROPE: 8,
  TENSION_TIME: 0.16,     // s for tension to build after attach
  K: 75,                  // spring stiffness (1/s^2) when taut
  C: 14,                  // damping on stretch velocity (1/s) when taut: near critical, so no bungee
  CATCH_KEEP: 0.85,       // share of the energy the damper removes that is turned into speed along the arc
  TENSION_FULL: 75,       // m/s^2 of rope pull that reads as full tension (pose, camera, audio)
  TAUT: 0.8,              // how tight a caught line looks at the least, 0..1 (drawing only, no pull)
  MAX_STRETCH: 5,         // m, beyond this the rope is clamped
  REEL: 0,                // m/s passive rest-length shortening
  REEL_W: 6,              // extra m/s while holding W
  PULL: 0,                // m/s^2 passive pull along the rope
  PULL_W: 8,              // extra m/s^2 while holding W
  PULL_FADE_D: 16,        // pull fades out inside this distance to the anchor (m)
  PUMP: 8,                // m/s^2 nadir/tension-gated forward tangent pump (W)
  STEER: 12,              // m/s^2 sideways (A/D), scaled by rope load
  LOOK_STEER: 0.75,       // rad/s the horizontal heading turns toward the camera's look direction
  LOOK_STEER_MAX: 1.9,    // rad: looking further back than this does not steer (no U-turns)
  SPEED_CAP: 33,          // m/s; a faster dive eases down to this instead of being cut
  DIVE_CAP: 7,            // m/s more than that for a moment after catching a steep dive
  CAP_EASE: 2.5,          // 1/s
  // momentum: good moves in a row raise SPEED_CAP for a while
  FLOW_MAX: 9,            // m/s on top of SPEED_CAP at most
  FLOW_PERFECT: 2,        // m/s for a perfect release of a real swing
  FLOW_SKIM: 1.5,         // m/s for skimming the street, once a swing
  FLOW_SKIM_TIME: 0.35,   // s of skimming that takes
  FLOW_HOLD: 4,           // s it stays after the last gain
  FLOW_FADE: 1.5,         // m/s lost per second after that
  FLOW_STOP: 5,           // m/s below which the hero has stopped, and it drains at FLOW_DRAIN
  FLOW_DRAIN: 12,         // m/s per second
  EARNED_TIME: 0.6,       // s on the line that makes it a real swing: tapping webs while rising earns nothing
  // corner whip
  WHIP_SPEED: 12,         // m/s along the street it takes
  WHIP_AHEAD: 18,         // m, furthest corner ahead
  WHIP_NEAR: 7,           // m beside the hero, closest and furthest corner
  WHIP_FAR: 22,
  WHIP_RISE: 3,           // m of building needed above the hand
  WHIP_EXIT: 25,          // m of open street needed round the corner
  WHIP_HEADING: 0.55,     // rad off the street's own direction at most
  WHIP_DIP: -3,           // m/s down on the way in
  WHIP_LIFT: 0.42,        // rise on the way out, as a share of the speed along the street
  WHIP_LIFT_MAX: 13,      // m/s
  ZIP_CAP: 44,            // m/s, a zip has to reach its anchor and keeps its own limit
  ZIP_CAP_EASE: 6,        // 1/s
  GROUND_ASSIST: 4,       // m/s^2 subtle cushion right above asphalt (SMART_REEL does the real work)
  GROUND_ASSIST_H: 3.5,
  ARC_CLEAR: 4.5,         // m the bottom of the arc should keep above the street
  SMART_REEL: 10,         // m/s auto-reel when the arc would bottom out below ARC_CLEAR
  // running out a line that is too long to clear the street (or a roof)
  RUN_SPEED: 15,          // m/s a slow touchdown is brought up to
  RUN_ACCEL: 34,          // m/s^2 toward it
  RUN_TOP: 27,            // m/s a hard touchdown can be turned into; more is kept if carried in
  RUN_KEEP: 0.4,          // share of the fall's energy the stride turns into forward speed
  RUN_MIN_TIME: 0.32,     // s on the feet before kicking off, about two strides
  RUN_MAX_TIME: 0.95,     // s after which he kicks off even with the anchor still far ahead
  RUN_KICK: 9.5,          // m/s up off the street
  RUN_JUMP: 12,           // m/s up when Space lets go of the line during the run
  RUN_GIVE_UP: 5,         // s on the ground in one swing after which the line is dropped
  RUN_TAKE_UP: 8,         // m above the floor below which a line that has touched down keeps its slack in
  FACADE_RISE: 1.2,       // aimed facade hits are lifted to this * horizontal distance above the hand
  WALL_STICK_TIME: 0.12,  // s of wall contact mid-swing before the hero lets go to run along it or cling
  WALL_GLANCE_TIME: 0.045, // s of glancing facade contact mid-swing before curving straight into a wall-run
  ZIP_POINT_LAUNCH_DIST: 7.2, // m from a roof edge within which Space during zip triggers a Point Launch
  SUBSTEP: 1 / 120,
  // brake + hang (S)
  BRAKE: 1.8,             // share of the pendulum's own rate (rad/s) shed per second: settles without swinging back
  HANG_SPEED: 1.5,        // m/s below which a braked swing becomes a hang
  HANG_ROPE: 0.985,       // how vertical the rope must be (cosine)
  HANG_WALL: 1.3,         // m kept between a braking hero and a facade, so the hang is not a cling
  HANG_PUSH: 14,          // 1/s^2
  HANG_WALL_SPEED: 12,    // m/s above which a braking hero still meets the wall normally
  // let down on a line from a ledge, a fire escape or the helicopter (X)
  LINE_START: 3.2,        // m of line he drops to
  LINE_MIN: 2.2,          // m, reeled in further he climbs back up
  LINE_MAX: 25,
  LINE_FLOOR: 0.6,        // m kept under the head
  LINE_DROP_TIME: 0.95,   // s for the dive over the edge
  LINE_SPEED: 4,          // m/s down (S) or up (W)
  LINE_REEL: 14,          // m/s climbing all the way back (X)
  // zip
  ZIP_ACCEL: 44,          // m/s^2 base pull along the line (elastic yank, not rocket thrust)
  ZIP_BURST: 1.70,        // peak heave surge multiplier synchronized with the lat-row whip
  ZIP_BURST_TIME: 0.40,   // s window for the heave surge after latch
  ZIP_PULL_TIME: 0.46,    // s after latch for the full-body lat row heave before releasing the webs to propel forward
  ZIP_MAX_SPEED: 30,      // m/s nominal launch speed for level/short zips
  ZIP_LAUNCH_CAP: 46,     // m/s max slingshot launch speed on tall upward ballistic arcs (slows immediately under gravity)
  ZIP_DOWN_MAX_SPEED: 34, // m/s horizontal speed cap for downward zips (gravity-assisted)
  ZIP_GRAVITY: 0.55,      // share of GRAVITY while webs are still taut (full GRAVITY = 24 takes over on release)
  ZIP_BRAKE_DIST: 8,      // m from upward roof edge where an attached close-range zip eases down
  ZIP_STEER: 4.5,
  ZIP_ARRIVE: 3.5,
  ZIP_DOWN_DROP: 4,       // m below the feet a downward zip target must be
  ZIP_DOWN_SLOPE: 0.36,   // drop / distance it needs (about 21 deg): the resting camera looks
                          // slightly down, and a zip from there should still go to a roof edge
  ZIP_DOWN_MIN: 6,        // m, closest downward target
  // launch / release
  HOP_V: 7.5,
  TAP_TIME: 0.14,         // s: a ground press let go sooner is a melee tap, held longer it hops into a swing
  MIN_PULL: 0.15,         // s a caught swing line pulls for, however early the button is let go
  RELEASE_UP: 1.7,
  RELEASE_FWD: 1.7,
  SLING: 0.06,            // extra speed multiplier at full tension, 40 m/s and perfect timing
  PERFECT: 0.75,          // release timing quality counted as a perfect release
  FLIP_SPEED: 24,         // release speed above which a perfect release flips
  BODY_HEIGHT: 1.3,       // rope pulls at this height above the feet
  FIRE_TIME: 0.08,            // fallback visual travel time (s)
  WEB_SPEED: 180,             // m/s RMB zip web projectile flight speed before anchor latch
  MIN_FIRE_TIME: 0.065,       // s minimum flight time for close zip shots
  MAX_FIRE_TIME: 0.22,        // s maximum flight time for long cross-avenue zip shots
  SWING_WEB_SPEED: 260,       // m/s LMB swing web projectile flight speed (snappy travel before catch)
  SWING_MIN_FIRE_TIME: 0.055, // s minimum LMB swing flight time for close anchors
  SWING_MAX_FIRE_TIME: 0.14,  // s maximum LMB swing flight time for long cross-avenue anchors
};

const S = WEB_SEGMENTS; // rope segments
const MAX_WRAPS = 3;

export function createSwing(scene, domElement, camera, gauntlets, grid, audio, getCharacter, resources = null, heli = null, webEnd = null) {
  const P = SWING;
  const handObjs = Array.isArray(gauntlets) ? gauntlets : [gauntlets, gauntlets];
  const getCharId = () => getCharacter?.() || 'incendio';
  let mouseL = false, mouseR = false;
  let mouseEnabled = true; // off while the mouse belongs to Photo Mode
  let clickL = false; // a click shorter than a frame still counts as one frame of holding
  let prevFire = false, prevZip = false, prevSpace = false;
  let attached = false, zipping = false, wrapped = false, leftGround = false;
  let latched = false, fireTime = P.FIRE_TIME, latchAge = 0;
  let zipWebReleased = false, zipDetachPending = false, zipFlightTime = 0;
  const detachVel = new THREE.Vector3();
  const _launchVel = new THREE.Vector3();
  let groundPress = -1;   // s the current ground press has been held, -1 when there is none to resolve
  let tapped = false;     // a ground tap combat has not picked up yet
  let hopCommit = false;  // hopped: the web follows even if the button is let go first
  let hopWait = 0, attemptCd = 0, previewTimer = 0;
  let L = 0, age = 0, extend = 0, time = 0, tension = 0;
  let attachCount = 0, latchCount = 0, flipCount = 0, releaseCount = 0, lastReleaseSpeed = 0;
  let attachDist = 0, launchCount = 0, heavyCatchCount = 0;
  let lastReleaseStyle = 'none';
  let pointLaunchWindow = false;
  let previewOK = false;
  let flow = 0, flowT = 0, skimT0 = 0; // flow: m/s that good moves have added to the speed cap
  let corner = null;    // corner the last pickSwing chose, null for an ordinary anchor
  let whip = null;      // { x, z, fx, fz, sx, sz, lat, speed, turned, done } while whipping round one
  let whipCount = 0, whipYaw = 0; // whipYaw: rad turned that the camera has not taken over yet
  let needRepress = false, fireSpent = false, wallT = 0, stuckT = 0;
  let lastReleaseQuality = 0, perfectCount = 0, releaseHint = 0;
  let swingHand = 1;
  let missArmed = false; // a fresh press that hasn't found an anchor yet: one miss sound, not one per retry
  let hanging = false;
  let line = null; // let down from a ledge: no button to hold (hangFrom)
  let runT = 0, runTotal = 0, touched = false, floorY = 0, kickCount = 0; // running out a long line
  let planted = 0; // s left in which a stride that briefly leaves the ground still counts as running
  let pumping = false, steerInput = 0, skimIntensity = 0, catchImpact = 0, skimSparkAcc = 0;
  let impactSpawned = false, muzzlePending = false, activeSplatId = -1, shotSeed = 0;
  let lastPathLen = 10, lastPath2Len = 10;
  const shotVel = new THREE.Vector3();

  const anchor = new THREE.Vector3();        // active pivot (latest wrap corner when wrapped)
  const finalAnchor = new THREE.Vector3();   // where the tether is actually stuck (physics point)
  const anchorSurface = new THREE.Vector3(); // flush wall/roof contact point for radial web splat
  const anchorNormal = new THREE.Vector3(0, 1, 0);
  const wraps = Array.from({ length: MAX_WRAPS }, () => new THREE.Vector3());
  const wrapSegLen = new Float32Array(MAX_WRAPS);
  let wrapCount = 0;
  let lastBlockY = 0;
  const lastBlockPt = new THREE.Vector3();
  const lastBlockN = new THREE.Vector3();
  const _poly = Array.from({ length: MAX_WRAPS + 3 }, () => new THREE.Vector3());
  const _segLens = new Float32Array(MAX_WRAPS + 2);
  const _cornerSample = new Int32Array(MAX_WRAPS + 1);
  const preview = new THREE.Vector3();
  const previewSurface = new THREE.Vector3();
  const previewNormal = new THREE.Vector3(0, 1, 0);
  let anchorBox = null, previewBox = null;
  const downTarget = new THREE.Vector3();    // what a downward zip would hit now
  const downSurface = new THREE.Vector3();
  const downNormal = new THREE.Vector3(0, 1, 0);
  let pinHeld = false, carFlight = 0;
  const carStart = new THREE.Vector3();
  let downOK = false, downBox = null, downFloor = false;
  const _lead = new THREE.Vector3();
  let heliAim = null; // the free bar on the helicopter that is being aimed at
  let heliPull = GRAVITY; // m/s^2 downward on the way to the helicopter
  const SPIRE_OVER = 2.5; // m a zip rises above the higher of takeoff and spire tip
  let spirePull = GRAVITY; // gravity left on that flight
  let takeoffY = 0; // shoulder height where the line was fired
  const HELI_REACH = 0.9; // m below the bar that the shoulders come to rest
  const spireTarget = new THREE.Vector3();   // spire crown targeted by RMB/Q zip
  const spireSurface = new THREE.Vector3();
  const spireNormal = new THREE.Vector3(0, 1, 0);
  let spireOK = false, spireBox = null, spireDown = false, spireZipCommitted = false;
  let zipDown = false, zipFloor = false;     // the current zip goes down / lands feet first on a floor
  const ropeDir = new THREE.Vector3(0, 1, 0); // anchor -> hand, unit

  // scratch
  const hand = new THREE.Vector3(), rr = new THREE.Vector3(), nn = new THREE.Vector3();
  const _d = new THREE.Vector3(), _f = new THREE.Vector3(), _p = new THREE.Vector3();
  const _s = new THREE.Vector3(), _s2 = new THREE.Vector3(), _e = new THREE.Vector3(), _c = new THREE.Vector3(), _bc = new THREE.Vector3();
  const _nTmp = new THREE.Vector3(), _surf = new THREE.Vector3(), _baseP = new THREE.Vector3(), _vc = new THREE.Vector3();
  const _probeBox = new THREE.Box3();
  const near = [];
  const _probeHits = [];
  const _renderHits = [];
  const candX = [0, 0, 0, 0], candY = [0, 0, 0, 0], candZ = [0, 0, 0, 0], candS = [0, 0, 0, 0], candB = [null, null, null, null];

  // ---------------------------------------------------------------- input
  window.addEventListener('mousedown', (e) => {
    if (!mouseEnabled || document.pointerLockElement !== domElement) return;
    if (e.button === 0) mouseL = clickL = true;
    if (e.button === 2) mouseR = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouseL = false;
    if (e.button === 2) mouseR = false;
  });
  domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== domElement) { mouseL = clickL = false; mouseR = false; }
  });
  window.addEventListener('blur', () => { mouseL = clickL = false; mouseR = false; });

  // ---------------------------------------------------------------- visuals
  const strand1 = createWebStrand(scene, { segs: S, withRoots: true });
  const strand2 = createWebStrand(scene, { segs: S, withRoots: true });
  const webSplats = createWebSplatPool(scene, 7, grid);
  const webMist = createWebMistPool(scene, 84);
  const detachedWebs = createDetachedWebPool(scene, 3, S, grid);

  // reticle on the anchor that would be picked (subtle crisp white-silver ring)
  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.56, 0.68, 28),
    new THREE.MeshBasicMaterial({
      color: 0xeaf2ff, transparent: true, opacity: 0.52, depthTest: false, depthWrite: false,
      blending: THREE.NormalBlending, toneMapped: false, side: THREE.DoubleSide,
    }),
  );
  reticle.renderOrder = 998;
  reticle.visible = false;
  reticle.frustumCulled = false;
  scene.add(reticle);

  // diamond on the spot a downward zip would hit (the ring above stays the swing anchor)
  const downMark = new THREE.Mesh(new THREE.RingGeometry(0.70, 0.88, 4), reticle.material);
  downMark.renderOrder = 998;
  downMark.visible = false;
  downMark.frustumCulled = false;
  scene.add(downMark);

  const sprayMist = createWebMistPool(scene, 72, 'streetSpray'); // street water while skimming low; its own pool, so it never eats the web's

  // ---------------------------------------------------------------- queries
  function pointInsideAnyBox(p, margin = 0.005) {
    _probeBox.min.set(p.x - 0.01, p.y - 0.01, p.z - 0.01);
    _probeBox.max.set(p.x + 0.01, p.y + 0.01, p.z + 0.01);
    grid.queryAABB(_probeBox, _probeHits);
    for (let i = 0; i < _probeHits.length; i++) {
      const b = _probeHits[i];
      if (p.x > b.min.x + margin && p.x < b.max.x - margin &&
          p.y > b.min.y + margin && p.y < b.max.y - margin &&
          p.z > b.min.z + margin && p.z < b.max.z - margin) return b;
    }
    return null;
  }

  // Returns the blocking box between two points, or null.
  // Only ignores tiny endpoint grazes (< 0.04 m from `to`, or < 0.16 m on `ignoreBox`)
  // so webs never slice through walls, corners, or thin parapets.
  function blocked(from, to, ignoreBox = null, ignoreSameSpire = false) {
    _d.subVectors(to, from);
    const d = _d.length();
    if (d < 0.12) return null;
    _d.divideScalar(d);
    const h = grid.raycast(from, _d, d - 0.04);
    if (!h) return null;
    if (h.box === ignoreBox && h.distance > d - 0.16) return null;
    if (ignoreBox?.spire && h.box.spire === ignoreBox.spire && (ignoreSameSpire || h.distance > d - 0.85)) return null;
    lastBlockY = h.point.y;
    lastBlockPt.copy(h.point);
    lastBlockN.copy(h.normal);
    return h.box;
  }

  // Snap (cx, cz) onto the front-facing top perimeter edge of box `b` visible from `from`.
  function snapToFrontEdge(from, b, cx, cz, out) {
    let bestD2 = Infinity;
    let bx = cx, bz = cz;
    const clampedZ = Math.max(b.min.z, Math.min(b.max.z, cz));
    const clampedX = Math.max(b.min.x, Math.min(b.max.x, cx));
    if (from.x < b.min.x) {
      const d2 = (b.min.x - cx) ** 2 + (clampedZ - cz) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bx = b.min.x; bz = clampedZ; }
    } else if (from.x > b.max.x) {
      const d2 = (b.max.x - cx) ** 2 + (clampedZ - cz) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bx = b.max.x; bz = clampedZ; }
    }
    if (from.z < b.min.z) {
      const d2 = (clampedX - cx) ** 2 + (b.min.z - cz) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bx = clampedX; bz = b.min.z; }
    } else if (from.z > b.max.z) {
      const d2 = (clampedX - cx) ** 2 + (b.max.z - cz) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bx = clampedX; bz = b.max.z; }
    }
    out.set(bx, b.max.y, bz);
  }

  function pickAnchor(ctx, out) {
    const pos = ctx.pos, vel = ctx.vel;
    hand.set(pos.x, pos.y + P.BODY_HEIGHT, pos.z);
    camera.getWorldDirection(_f);
    // 1) camera-center ray
    const hit = grid.raycast(camera.position, _f, P.MAX_RAY + 14);
    if (hit) {
      let hb = hit.box;
      if (hb?.spire?.tipBox) {
        const sp = hb.spire;
        _p.set(sp.x, sp.y + 0.16, sp.z);
        previewSurface.set(sp.x, sp.y + 0.02, sp.z);
        const dist = _p.distanceTo(hand);
        if (dist <= P.MAX_RAY && dist >= P.MIN_ROPE + 1 && _p.y > pos.y + P.RAY_MIN_RISE &&
            !blocked(hand, _p, sp.tipBox, true) && !blocked(hand, previewSurface, sp.tipBox, true)) {
          out.copy(_p);
          previewBox = sp.tipBox;
          previewNormal.set(0, 1, 0);
          return true;
        }
      }
      _nTmp.copy(hit.normal);
      _surf.copy(hit.point);
      _p.copy(hit.point).addScaledVector(_nTmp, 0.16);
      // a facade hit near eye level makes a flat rope that drags you into the wall:
      // lift it up the face (toward the roof edge) so the rope hangs at a swingable angle
      if (Math.abs(_nTmp.y) < 0.5) {
        const hd = Math.hypot(_p.x - hand.x, _p.z - hand.z);
        const reach = Math.sqrt(Math.max(0, P.MAX_RAY * P.MAX_RAY - hd * hd));
        const ty = Math.min(hb.max.y + 0.16, hand.y + Math.min(reach - 1, hd * P.FACADE_RISE));
        if (ty > _p.y) {
          _p.y = ty;
          _surf.y = Math.min(hb.max.y, ty);
        }
      }
      // Verify hand -> _surf so lifting into a roof overhang/parapet or peeking around a corner
      // snaps to the actual outer visible surface instead of clipping through it.
      _d.subVectors(_surf, hand);
      const sd = _d.length();
      if (sd > 0.5) {
        _d.divideScalar(sd);
        const sh = grid.raycast(hand, _d, sd - 0.04);
        if (sh) {
          if (sd - sh.distance < 3.0) {
            hb = sh.box;
            _surf.copy(sh.point);
            _nTmp.copy(sh.normal);
            _p.copy(sh.point).addScaledVector(_nTmp, 0.16);
          } else {
            hb = null;
          }
        }
      }
      if (hb) {
        previewSurface.copy(_surf).addScaledVector(_nTmp, 0.025);
        if (pointInsideAnyBox(previewSurface, 0.005)) {
          queryPolylineBoxes([previewSurface], 1, 0.25, grid, _probeHits);
          pushPointOutOfBoxes(previewSurface, _probeHits, 0.025);
          _p.copy(previewSurface).addScaledVector(_nTmp, 0.13);
        }
        const dist = _p.distanceTo(hand);
        if (dist <= P.MAX_RAY && dist >= P.MIN_ROPE + 1 && _p.y > pos.y + P.RAY_MIN_RISE &&
            !isInSanctuary(_p) && !isInSanctuary(previewSurface) &&
            !blocked(hand, _p, hb) && !blocked(hand, previewSurface, hb)) {
          out.copy(_p);
          previewBox = hb;
          previewNormal.copy(_nTmp);
          return true;
        }
      }
    }
    // 2) auto: top edge / corner of a building above and ahead
    let ax = _f.x, az = _f.z;
    let al = Math.hypot(ax, az);
    if (al < 1e-4) { ax = 0; az = -1; al = 1; }
    ax /= al; az /= al;
    const vh = Math.hypot(vel.x, vel.z);
    if (vh > 3) {
      ax = ax * 0.4 + (vel.x / vh) * 0.6; az = az * 0.4 + (vel.z / vh) * 0.6;
      const l2 = Math.hypot(ax, az) || 1; ax /= l2; az /= l2;
    }
    const px = pos.x + ax * 35, pz = pos.z + az * 35;
    let nc = 0;
    grid.nearby(pos.x, pos.z, P.AUTO_RANGE, near);
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      const y = b.max.y;
      const dy = y - pos.y;
      if (dy < P.AUTO_MIN_RISE) continue;
      const cx = px < b.min.x ? b.min.x : px > b.max.x ? b.max.x : px;
      const cz = pz < b.min.z ? b.min.z : pz > b.max.z ? b.max.z : pz;
      const dx = cx - pos.x, dz = cz - pos.z;
      const hd = Math.hypot(dx, dz);
      if (hd < 6 || Math.hypot(hd, dy) > P.AUTO_RANGE) continue;
      const dot = (dx * ax + dz * az) / hd;
      if (dot < 0.3) continue;
      // swinging past a building beats swinging into it: favour anchors off to the side of
      // the travel line, and penalise ones whose building sits right in the path
      const lat = Math.abs(dx * az - dz * ax);
      const fx = pos.x + ax * (hd + 3), fz = pos.z + az * (hd + 3);
      const inPath = fx > b.min.x && fx < b.max.x && fz > b.min.z && fz < b.max.z && y > pos.y + 4;
      const score = dot * 40 - Math.abs(hd - 35) * 0.5 - Math.max(0, dy - 45) * 0.3 +
        Math.min(lat, 12) * 0.6 - (inPath ? 18 : 0);
      // insert into top-4 list
      let j = nc < 4 ? nc : 3;
      if (nc >= 4 && score <= candS[3]) continue;
      if (nc < 4) nc++;
      while (j > 0 && candS[j - 1] < score) {
        candS[j] = candS[j - 1]; candX[j] = candX[j - 1]; candY[j] = candY[j - 1]; candZ[j] = candZ[j - 1]; candB[j] = candB[j - 1];
        j--;
      }
      candS[j] = score; candX[j] = cx; candY[j] = y + 0.3; candZ[j] = cz; candB[j] = b;
    }
    for (let j = 0; j < nc; j++) {
      let b = candB[j];
      if (b.spire?.tipBox) {
        const sp = b.spire;
        _p.set(sp.x, sp.y + 0.16, sp.z);
        previewSurface.set(sp.x, sp.y + 0.02, sp.z);
        const dist = _p.distanceTo(hand);
        if (dist <= P.AUTO_RANGE + 4 && dist >= P.MIN_ROPE &&
            !blocked(hand, _p, sp.tipBox, true) && !blocked(hand, previewSurface, sp.tipBox, true)) {
          out.copy(_p);
          previewBox = sp.tipBox;
          previewNormal.set(0, 1, 0);
          return true;
        }
        continue;
      }
      let cx = candX[j], cz = candZ[j];
      // Resolve interior roof picks or overhanging parapets onto the actual front-facing outer lip
      for (let snap = 0; snap < 2; snap++) {
        _p.set(cx, b.max.y + 0.16, cz);
        const hb = blocked(hand, _p, null);
        if (!hb) break;
        const nearTop = hb === b || (hb.max.y >= b.max.y - 1.5 && hb.min.y <= b.max.y + 2.0 &&
          lastBlockPt.distanceTo(_p) < 4.5);
        if (!nearTop) break;
        snapToFrontEdge(hand, hb, cx, cz, _surf);
        b = hb;
        cx = _surf.x;
        cz = _surf.z;
      }
      // Compute outward normal pointing toward the hero on the visible edge
      let nx = 0, ny = 0, nz = 0;
      if (Math.abs(cx - b.min.x) < 0.08 && hand.x <= b.min.x + 0.05) nx = -1;
      else if (Math.abs(cx - b.max.x) < 0.08 && hand.x >= b.max.x - 0.05) nx = 1;
      if (Math.abs(cz - b.min.z) < 0.08 && hand.z <= b.min.z + 0.05) nz = -1;
      else if (Math.abs(cz - b.max.z) < 0.08 && hand.z >= b.max.z - 0.05) nz = 1;
      if (nx === 0 && nz === 0) ny = 1;
      else ny = 0.35;
      _nTmp.set(nx, ny, nz).normalize();

      // Seat both surface contact and physics anchor cleanly outside the edge (never buried in a parapet)
      previewSurface.set(cx + nx * 0.025, b.max.y + (ny > 0.8 ? 0.025 : 0.015), cz + nz * 0.025);
      _p.set(cx + nx * 0.14, b.max.y + (nx === 0 && nz === 0 ? 0.3 : 0.2), cz + nz * 0.14);

      if (isInSanctuary(_p) || isInSanctuary(previewSurface)) continue;
      if (pointInsideAnyBox(previewSurface, 0.005)) continue;
      if (blocked(hand, _p, b) || blocked(hand, previewSurface, b)) continue;
      const dist = _p.distanceTo(hand);
      if (dist > P.AUTO_RANGE + 4 || dist < P.MIN_ROPE) continue;
      out.copy(_p);
      previewBox = b;
      previewNormal.copy(_nTmp);
      return true;
    }
    return false;
  }

  const speedCap = () => P.SPEED_CAP + flow;

  function addFlow(amount) {
    flow = Math.min(P.FLOW_MAX, flow + amount);
    flowT = P.FLOW_HOLD;
  }

  function fadeFlow(ctx, dt) {
    flowT = Math.max(0, flowT - dt);
    if (ctx.vel.length() < P.FLOW_STOP && !attached) flow = Math.max(0, flow - P.FLOW_DRAIN * dt);
    else if (flowT === 0) flow = Math.max(0, flow - P.FLOW_FADE * dt);
  }

  // The near corner of the street that opens on the side held with A / D. Same outputs as pickAnchor, plus `corner`.
  function pickCorner(ctx, out) {
    const lat = (ctx.keys.KeyD ? 1 : 0) - (ctx.keys.KeyA ? 1 : 0);
    const { pos, vel } = ctx, speed = Math.hypot(vel.x, vel.z);
    if (lat === 0 || ctx.keys.KeyS || ctx.grounded || ctx.climbing || speed < P.WHIP_SPEED) return false;
    // the street runs along one axis: F is that direction, T the way he wants to turn
    const alongX = Math.abs(vel.x) > Math.abs(vel.z);
    const fx = alongX ? Math.sign(vel.x) : 0, fz = alongX ? 0 : Math.sign(vel.z);
    if ((vel.x * fx + vel.z * fz) / speed < Math.cos(P.WHIP_HEADING)) return false;
    camera.getWorldDirection(_f);
    const side = Math.sign((-_f.z * -fz + _f.x * fx) * lat); // camera right against the street's right
    const sx = -fz * side, sz = fx * side;
    if ((-_f.z * sx + _f.x * sz) * lat < 0.5 * Math.hypot(_f.x, _f.z)) return false; // the camera looks across the street
    hand.set(pos.x, pos.y + P.BODY_HEIGHT, pos.z);
    let best = Infinity;
    grid.nearby(pos.x, pos.z, P.WHIP_AHEAD + P.WHIP_FAR, near);
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      if (b.max.y < hand.y + P.WHIP_RISE || b.min.y > pos.y || b.vehicle || b.spire) continue;
      if (b.max.x - b.min.x < 5 || b.max.z - b.min.z < 5) continue; // a building, not its trim
      const cx = fx - sx > 0 ? b.max.x : b.min.x, cz = fz - sz > 0 ? b.max.z : b.min.z; // far along F, near along T
      const ahead = (cx - pos.x) * fx + (cz - pos.z) * fz, r = (cx - pos.x) * sx + (cz - pos.z) * sz;
      if (ahead < 0 || ahead > P.WHIP_AHEAD || r < P.WHIP_NEAR || r > P.WHIP_FAR || ahead >= best) continue;
      const { minX, maxX, minZ, maxZ } = WORLD.land;
      const ex = cx + fx * r, ez = cz + fz * r;
      if (ex < minX + 3 || ex > maxX - 3 || ez < minZ + 3 || ez > maxZ - 3) continue;
      // open street on the way there, through the bend and out the other side
      _s2.set(fx, 0, fz);
      if (grid.raycast(hand, _s2, ahead + r + 2)) continue;
      _vc.set(ex, hand.y, ez);
      _s2.set(sx, 0, sz);
      if (grid.raycast(_vc, _s2, P.WHIP_EXIT)) continue;
      const nx = (fx - sx) * Math.SQRT1_2, nz = (fz - sz) * Math.SQRT1_2;
      for (let k = 1.2; k > 0.5; k -= 0.3) {
        const y = Math.min(b.max.y - 1.6, hand.y + Math.max(9, r * k)); // under the cornice
        _p.set(cx + nx * 0.2, y, cz + nz * 0.2);
        if (isInSanctuary(_p) || pointInsideAnyBox(_p) || blocked(hand, _p, b)) continue;
        out.copy(_p);
        previewSurface.set(cx + nx * 0.035, y, cz + nz * 0.035);
        previewNormal.set(nx, 0, nz);
        previewBox = b;
        corner = { x: cx, z: cz, fx, fz, sx, sz, lat, speed, turned: 0, done: false };
        best = ahead;
        break;
      }
    }
    return best < Infinity;
  }

  /** What a swing web grabs: the corner to turn round when there is one, else the usual anchor. */
  function pickSwing(ctx, out) {
    corner = null;
    return pickCorner(ctx, out) || pickAnchor(ctx, out);
  }

  // Round the corner at arm's length. The web steers, carries the weight and lifts him into the new street.
  function whipStep(ctx, h, lat) {
    const { pos, vel } = ctx, w = whip;
    const rx = pos.x - w.x, rz = pos.z - w.z, r = Math.hypot(rx, rz) || 1;
    const passed = rx * w.fx + rz * w.fz; // m beyond the corner
    const speed = Math.max(Math.hypot(vel.x, vel.z), Math.min(w.speed, speedCap()));
    let tx = w.fx, tz = w.fz;
    if (passed > 0) { // along the circle, from F to T
      const out = Math.max(0, -(rx * w.sx + rz * w.sz));
      const l = Math.hypot(out, passed) || 1;
      tx = (w.fx * out + w.sx * passed) / l; tz = (w.fz * out + w.sz * passed) / l;
      w.turned = Math.atan2(passed, out);
      if (w.turned > 1.5) w.done = true;
    }
    const was = Math.atan2(vel.x, vel.z);
    let turn = Math.atan2(tx, tz) - was;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const lim = Math.max(1.5, (1.6 * speed) / r) * h; // enough to hold the circle and to ease onto it
    turn = THREE.MathUtils.clamp(turn, -lim, lim);
    vel.x = Math.sin(was + turn) * speed; vel.z = Math.cos(was + turn) * speed;
    if (passed > 0) whipYaw += turn;
    const u = THREE.MathUtils.smoothstep(w.turned, 0.1, 1.2);
    const vy = P.WHIP_DIP + (Math.min(P.WHIP_LIFT_MAX, speed * P.WHIP_LIFT) - P.WHIP_DIP) * u;
    vel.y += (vy - vel.y) * (1 - Math.exp(-7 * h));
    tension += ((passed > 0 ? 1 : 0.45) - tension) * Math.min(1, h * 20);
    const contact = ctx.moveBody(vel.x * h, vel.y * h, vel.z * h);
    if (contact || ctx.grounded || lat !== w.lat) endWhip(ctx); // let go of the key: an ordinary swing from here
    return contact;
  }

  function endWhip(ctx) {
    whip = null;
    hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
    L = Math.max(P.MIN_ROPE, hand.distanceTo(anchor));
  }

  // Downward zip: the exact point under the crosshair, when it is clearly below the hero.
  // Fills downTarget / downBox / downFloor.
  function pickDown(ctx) {
    const pos = ctx.pos;
    camera.getWorldDirection(_f);
    if (_f.y >= 0) return false;
    const range = P.MAX_RAY + 14;
    const hit = grid.raycast(camera.position, _f, range);
    const street = -camera.position.y / _f.y; // the street plane (y = 0) has no collider
    if (hit && hit.distance <= street) {
      if (hit.normal.y < -0.5) return false;
      downFloor = hit.normal.y > 0.5;
      downBox = hit.box;
      downTarget.copy(hit.point).addScaledVector(hit.normal, downFloor ? 0.05 : 0.18);
      downNormal.copy(hit.normal);
      downSurface.copy(hit.point).addScaledVector(hit.normal, 0.025);
    } else if (street > 0 && street <= range) {
      downFloor = true;
      downBox = null;
      downTarget.copy(camera.position).addScaledVector(_f, street);
      downTarget.y = 0.05;
      downNormal.set(0, 1, 0);
      downSurface.set(downTarget.x, 0.02, downTarget.z);
      const { minX, maxX, minZ, maxZ } = WORLD.land; // the asphalt runs on past the arena
      if (downTarget.x < minX || downTarget.x > maxX || downTarget.z < minZ || downTarget.z > maxZ) return false;
    } else return false;
    if (isInSanctuary(downTarget) || isInSanctuary(downSurface)) return false;
    hand.set(pos.x, pos.y + P.BODY_HEIGHT, pos.z);
    const dist = hand.distanceTo(downTarget), drop = pos.y - downTarget.y;
    return dist >= P.ZIP_DOWN_MIN && dist <= P.MAX_RAY && drop >= P.ZIP_DOWN_DROP
      && drop >= dist * P.ZIP_DOWN_SLOPE && !blocked(hand, downTarget, downBox)
      && !blocked(hand, downSurface, downBox);
  }

  // Spire zip: aiming at or near any spire/pinnacle crown lets RMB/Q zip straight to a perch on it
  // from above, level (spire-to-spire), or below.
  function pickSpireZip(ctx) {
    const spires = grid.spires ?? [];
    if (!spires.length && !heli) return false;
    const pos = ctx.pos;
    hand.set(pos.x, pos.y + P.BODY_HEIGHT, pos.z);
    camera.getWorldDirection(_f);
    const directHit = grid.raycast(camera.position, _f, P.MAX_RAY + 14);
    const directSpire = directHit?.box?.spire ?? null;
    const wallDist = directHit && !directSpire ? directHit.distance : Infinity;
    let best = null, bestAngle = 0.075; // ~4.3 deg intentional aim cone around crosshair
    for (let i = 0; i < spires.length; i++) {
      const sp = spires[i];
      if (!sp.tipBox) continue;
      _p.set(sp.x, sp.y + 0.16, sp.z);
      const hd = hand.distanceTo(_p);
      if (hd < 3.0 || hd > P.MAX_RAY) continue;
      const dy = _p.y - hand.y;
      if (dy > 0 && Math.sqrt(GRAVITY * (dy + hd)) > 62) continue; // ensure reachable in one zip arc
      _s.subVectors(_p, camera.position);
      const t = _s.dot(_f);
      if (t <= 2.0) continue;
      const isDirect = sp === directSpire;
      if (!isDirect && wallDist + 1.5 < t) continue;
      const perpSq = Math.max(0, _s.lengthSq() - t * t);
      const perp = Math.sqrt(perpSq);
      const ang = isDirect ? 0 : perp / t;
      if (!isDirect && ang >= bestAngle) continue;
      _surf.set(sp.x, sp.y + 0.02, sp.z);
      if (blocked(camera.position, _p, sp.tipBox, true) || blocked(hand, _p, sp.tipBox, true) || blocked(hand, _surf, sp.tipBox, true)) continue;
      best = sp;
      bestAngle = ang;
      if (isDirect) break;
    }
    heliAim = heli && !heli.ridden && aimsAtHeli(wallDist, bestAngle) ? pickHeliSpot() : null;
    if (heliAim) {
      spireTarget.copy(heliAim.grip).y -= HELI_REACH;
      spireSurface.copy(heliAim.grip);
      spireNormal.set(0, -1, 0);
      spireBox = heliAim.box;
      spireDown = false;
      return true;
    }
    if (!best) return false;
    spireTarget.set(best.x, best.y + 0.16, best.z);
    spireSurface.set(best.x, best.y + 0.02, best.z);
    spireNormal.set(0, 1, 0);
    spireBox = best.tipBox;
    spireDown = pos.y - best.y >= P.ZIP_DOWN_DROP;
    return true;
  }

  // Of the bars nobody has: the nearest, or the one the crosshair is on. Null when they are all taken.
  function pickHeliSpot() {
    let best = null, bestCost = Infinity;
    for (const s of heli.spots) {
      const d = hand.distanceTo(s.grip);
      if (d < 4 || d > P.MAX_RAY || hand.y > s.grip.y - 2 || !heli.isFree(s)) continue;
      _s.subVectors(s.grip, camera.position);
      const t = _s.dot(_f), off = Math.sqrt(Math.max(0, _s.lengthSq() - t * t));
      const cost = off + 0.35 * d - (s === heliAim ? 0.4 : 0); // the mark does not flit between two
      if (cost >= bestCost || blocked(camera.position, s.grip) || blocked(hand, s.grip)) continue;
      best = s;
      bestCost = cost;
    }
    return best;
  }

  // The whole helicopter counts as the target, not just the bars under it.
  function aimsAtHeli(wallDist, bestAngle) {
    _p.copy(heli.grip).y += 1.2;
    _s.subVectors(_p, camera.position);
    const t = _s.dot(_f);
    if (t <= 2 || wallDist < t) return false;
    const off = Math.sqrt(Math.max(0, _s.lengthSq() - t * t));
    return off / t < Math.min(bestAngle, 0.075) || (off < 3.5 && bestAngle >= 0.075);
  }

  // The web and the zip stay with the helicopter as it flies on.
  // False when the bar went to someone else on the way and no other is free.
  function followHeli() {
    const spot = heli.keep(anchorBox.spot);
    if (!spot) return false;
    anchorBox = spot.box;
    anchorSurface.copy(spot.grip);
    finalAnchor.copy(spot.grip).y -= HELI_REACH;
    anchor.copy(finalAnchor);
    return true;
  }

  // Velocity that brings `from` to `_lead` in `T` seconds, still rising as it gets there: the way in is from
  // below, never over the top through the blades. The web hauls where gravity alone would bend the path too soon.
  function riseTo(from, T, out) {
    out.subVectors(_lead, from).divideScalar(T);
    const arrive = Math.min(3, Math.max(0, out.y)); // m/s upward on arrival
    heliPull = Math.min(GRAVITY, (2 * (out.y - arrive)) / T);
    out.y += 0.5 * heliPull * T;
    return out;
  }

  // Highest the shoulders should rise above `from` on the way to a spire: just over its tip, and not over the
  // helicopter unless the tip itself is up there.
  function spireRise(from) {
    const dy = _lead.y - from.y;
    let rise = Math.max(dy, takeoffY - from.y) + SPIRE_OVER;
    if (heli) rise = Math.min(rise, heli.grip.y - HELI_REACH - 1 - from.y);
    return Math.max(rise, dy + 0.5, 0.3);
  }

  // Launch velocity for this zip into `_launchVel`; returns its flight time. Aims where the helicopter will be.
  function solveZip(from) {
    let T = solveZipLaunch(from, finalAnchor, zipDown, _launchVel);
    if (anchorBox?.spire && !anchorBox.heli) {
      // Same flight time, flatter path: the web carries part of the weight, so the arc tops out where it should.
      _lead.copy(finalAnchor).y += 0.55;
      const rise = spireRise(from), dy = _lead.y - from.y;
      spirePull = Math.min(GRAVITY, 2 * ((Math.sqrt(rise) + Math.sqrt(rise - dy)) / T) ** 2);
      _launchVel.subVectors(_lead, from).divideScalar(T);
      _launchVel.y += 0.5 * spirePull * T;
      return T;
    }
    if (!anchorBox?.heli) return T;
    for (let i = 0; i < 3; i++) {
      anchorBox.spot.gripIn(T + Math.max(0, P.ZIP_PULL_TIME - latchAge), _lead).y -= HELI_REACH;
      T = solveZipLaunch(from, _lead, false, _launchVel);
    }
    riseTo(from, T, _launchVel);
    return T;
  }

  function steerToSpire(vel, h) {
    const left = zipFlightTime - (latchAge - P.ZIP_PULL_TIME);
    if (left >= 0.12) {
      _lead.copy(finalAnchor).y += 0.55;
      _lead.sub(hand).divideScalar(left);
      _lead.y += 0.5 * spirePull * left;
      vel.lerp(_lead, 1 - Math.exp(-4 * h));
    }
    vel.y -= spirePull * h;
  }

  // In flight: a light hand on the course, for whatever drag and the pull left over.
  function steerToHeli(vel, h) {
    const left = zipFlightTime - (latchAge - P.ZIP_PULL_TIME);
    if (left >= 0.12) {
      anchorBox.spot.gripIn(left, _lead).y -= HELI_REACH;
      vel.lerp(riseTo(hand, left, _lead), 1 - Math.exp(-4 * h));
    }
    vel.y -= heliPull * h;
  }

  function attach(ctx, p, box, zip, down = false, surface = null, normal = null) {
    let f;
    if (typeof ctx.facing === 'number') {
      f = ctx.facing;
    } else {
      camera.getWorldDirection(_f);
      f = Math.atan2(_f.x, _f.z);
    }
    const dx = p.x - ctx.pos.x, dz = p.z - ctx.pos.z, hd = Math.hypot(dx, dz) || 1;
    const sideFrac = (dx * Math.cos(f) - dz * Math.sin(f)) / hd;
    if (sideFrac > 0.18) swingHand = 1;
    else if (sideFrac < -0.18) swingHand = 0;
    else swingHand = 1 - swingHand;
    catchImpact = Math.min(1, Math.max(0, (-ctx.vel.y - 8) / 24));
    whip = !zip && corner ? corner : null;
    if (whip) whipCount++;
    corner = null;
    skimT0 = 0;
    hanging = false;
    pumping = false;
    steerInput = 0;
    skimIntensity = 0;
    skimSparkAcc = 0;

    anchor.copy(p); finalAnchor.copy(p);
    anchorBox = box;
    anchorSurface.copy(surface ?? (down ? downSurface : previewSurface));
    anchorNormal.copy(normal ?? (down ? downNormal : previewNormal));
    if (anchorSurface.distanceToSquared(finalAnchor) > 4.0) anchorSurface.copy(finalAnchor);
    shotVel.copy(ctx.vel);
    hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
    takeoffY = hand.y;
    const initDist = hand.distanceTo(anchor);
    attachDist = initDist;
    L = Math.max(P.MIN_ROPE, initDist * P.ROPE_SHORTEN);
    const webSpd = zip ? P.WEB_SPEED : P.SWING_WEB_SPEED;
    const minFire = zip ? P.MIN_FIRE_TIME : P.SWING_MIN_FIRE_TIME;
    const maxFire = zip ? P.MAX_FIRE_TIME : P.SWING_MAX_FIRE_TIME;
    fireTime = THREE.MathUtils.clamp(initDist / webSpd, minFire, maxFire);
    attached = true; zipping = zip; wrapped = false; wrapCount = 0; leftGround = !ctx.grounded;
    spireZipCommitted = Boolean(zip && box?.spire);
    latched = false; latchAge = 0;
    zipWebReleased = false; zipDetachPending = false; zipFlightTime = 0;
    zipDown = down; zipFloor = down && (box?.spire ? true : downFloor);
    age = 0; extend = 0; tension = 0; wallT = 0; stuckT = 0;
    runT = runTotal = planted = floorY = 0; touched = false;
    attachCount++;
    shotSeed = attachCount * 1.73 + 0.31;
    impactSpawned = false;
    muzzlePending = true;
    if (activeSplatId >= 0) { webSplats.unpin(activeSplatId); activeSplatId = -1; }
    missArmed = false;
    const cam = camera.matrixWorld.elements; // first column = camera right
    const anchorPan = (dx * cam[0] + dz * cam[2]) / hd;
    audio?.fire?.(getCharId(), catchImpact, { zip, dist: initDist, side: handSide(), anchorPan, latchTime: fireTime, anchor: finalAnchor });
    if (ctx.climbing) ctx.stopClimb();
    if (ctx.grounded) ctx.vel.y = Math.max(ctx.vel.y, down ? P.HOP_V : 3); // clear the parapet first
  }

  // release timing: rising through the upswing is good, letting go while falling is not
  function releaseQuality(vel) {
    const speed = vel.length();
    let q = speed > 6 ? Math.min(1, Math.max(0, (vel.y / speed + 0.1) / 0.6)) : 0;
    return q * q * (3 - 2 * q);
  }

  // which ear the firing hand is on, seen from behind (swingHand 1 is the hero's left)
  const handSide = () => (swingHand === 1 ? -1 : 1);

  function release(ctx, boost, isLaunch = false, silent = false) {
    const wasZip = zipping;
    const wasLatched = latched;
    const wasZipReleased = zipWebReleased;
    const swingLaunch = Boolean(isLaunch && boost && wasLatched && !wasZip);
    const realSwing = wasLatched && !wasZip && (latchAge >= P.EARNED_TIME || Boolean(whip?.done));
    whip = null;
    if (attached && extend > 0.18 && !wasZipReleased) {
      const charId = getCharId();
      detachedWebs.spawn(path, ctx.vel, { charId, length: lastPathLen, dur: 0.54 });
      if (zipping) detachedWebs.spawn(path2, ctx.vel, { charId, length: lastPath2Len, dur: 0.48 });
    }
    if (activeSplatId >= 0) {
      webSplats.unpin(activeSplatId);
      activeSplatId = -1;
    }
    attached = false; zipping = false; wrapped = false; wrapCount = 0; leftGround = false;
    spireZipCommitted = false;
    latched = false; latchAge = 0;
    zipWebReleased = false; zipDetachPending = false; zipFlightTime = 0;
    hanging = false; line = null; pointLaunchWindow = false;
    tension = 0; releaseHint = 0;
    pumping = false; steerInput = 0; skimIntensity = 0; catchImpact = 0; skimSparkAcc = 0;
    strand1.setVisible(false);
    strand2.setVisible(false);
    releaseCount++;
    const vel = ctx.vel;
    lastReleaseQuality = 0;
    lastReleaseStyle = boost && wasLatched && !(wasZip && wasZipReleased)
      ? (swingLaunch ? 'launch' : 'carry')
      : 'none';
    if (swingLaunch) launchCount++;
    let wasPerfect = false;
    if (boost && wasLatched && !(wasZip && wasZipReleased)) {
      const speed = vel.length();
      const sf = Math.min(1, speed / 40);
      const q = releaseQuality(vel);
      lastReleaseQuality = q;
      if (q >= P.PERFECT && speed > 15) {
        perfectCount++;
        wasPerfect = true;
        if (realSwing) addFlow(P.FLOW_PERFECT);
      }
      const qb = 0.2 + q;
      const h = Math.hypot(vel.x, vel.z);
      if (h > 0.5) {
        const f = P.RELEASE_FWD * (swingLaunch ? 1.25 : 1) * (0.4 + sf) * qb;
        vel.x += (vel.x / h) * f; vel.z += (vel.z / h) * f;
      }
      if (vel.y > -6) vel.y += P.RELEASE_UP * (swingLaunch ? 2.15 : 0.85) * (0.5 + 0.5 * sf) * qb;
      vel.multiplyScalar(1 + P.SLING * sf * lastTension * q);
      const s = vel.length();
      const cap = Math.max(wasZip ? P.ZIP_CAP : speedCap(), speed); // the boost stops at the cap, carried speed is kept
      if (s > cap) vel.multiplyScalar(cap / s);
      lastReleaseSpeed = vel.length();
      if (swingLaunch) {
        if (lastReleaseSpeed > 16 && (q >= 0.45 || vel.y > 4)) flipCount++;
      } else if (q >= P.PERFECT && lastReleaseSpeed > P.FLIP_SPEED) {
        flipCount++;
      }
    }
    if (!silent && !(wasZip && wasZipReleased)) {
      audio?.release?.(getCharId(), boost ? lastReleaseQuality : 0, boost ? lastReleaseSpeed : 0, wasZip ? 0 : handSide(), swingLaunch);
    }
    resources?.onSwingRelease?.({ wasZip, wasLatched, isPerfect: wasPerfect, earned: wasPerfect && realSwing });
  }
  let lastTension = 0;

  // vault over a roof edge (or settle onto a spire crown) at zip arrival
  function vault(ctx) {
    const box = anchorBox;
    const isSpire = Boolean(box?.spire);
    release(ctx, false, false, isSpire);
    needRepress = true; // land first: a zip button still held must not yank straight off again
    if (!ctx.vaultOnto(box, finalAnchor)) return;
    if (isSpire) audio?.land?.(getCharId(), 5, 'soft');
    else audio?.vault?.(getCharId());
  }

  // Find the shortest unobstructed corner/edge bend around `hb` between `from` and `to`.
  function findWrapCorner(from, to, hb, ignoreToBox, out, checkSurface = false, minSeg = 0.25) {
    const sideY = THREE.MathUtils.clamp(lastBlockY, hb.min.y + 0.6, hb.max.y + 0.18);
    const roofY = hb.max.y + 0.18;
    const tryBoth = Math.abs(roofY - sideY) > 1.2;
    let bestCost = Infinity, bx = 0, by = 0, bz = 0;

    const tryCand = (cx, cy, cz) => {
      _c.set(cx, cy, cz);
      const seg = _c.distanceTo(to);
      if (seg < minSeg) return;
      const cost = from.distanceTo(_c) + seg;
      if (cost >= bestCost) return;
      if (pointInsideAnyBox(_c, 0.005)) return;
      if (blocked(from, _c, null) || blocked(_c, to, ignoreToBox)) return;
      if (checkSurface && blocked(_c, anchorSurface, anchorBox)) return;
      bestCost = cost; bx = cx; by = cy; bz = cz;
    };

    const count = tryBoth ? 8 : 4;
    for (let k = 0; k < count; k++) {
      const cy = k < 4 ? sideY : roofY;
      tryCand(
        (k & 1) ? hb.max.x + 0.14 : hb.min.x - 0.14,
        cy,
        (k & 2) ? hb.max.z + 0.14 : hb.min.z - 0.14,
      );
    }
    // Roof edges: bend where a taut line would cross them. Tried on every side, not just the face that
    // was hit, because a line rising past an overhanging cornice hits its underside.
    for (let k = 0; k < 4; k++) {
      const alongZ = (k & 2) === 0;
      const ex = (k & 1) ? hb.max.x + 0.14 : hb.min.x - 0.14;
      const ez = (k & 1) ? hb.max.z + 0.14 : hb.min.z - 0.14;
      const a = alongZ ? Math.hypot(from.x - ex, from.y - roofY) : Math.hypot(from.z - ez, from.y - roofY);
      const b = alongZ ? Math.hypot(to.x - ex, to.y - roofY) : Math.hypot(to.z - ez, to.y - roofY);
      const f = a / (a + b || 1);
      if (alongZ) tryCand(ex, roofY, THREE.MathUtils.clamp(from.z + (to.z - from.z) * f, hb.min.z - 0.14, hb.max.z + 0.14));
      else tryCand(THREE.MathUtils.clamp(from.x + (to.x - from.x) * f, hb.min.x - 0.14, hb.max.x + 0.14), roofY, ez);
    }
    if (bestCost === Infinity) return false;
    out.set(bx, by, bz);
    return true;
  }

  // rope line-of-sight; wrap around vertical building edges or roof edges/corners (up to MAX_WRAPS), or release.
  // Runs both while the web is in flight (!latched) and while latched so fast swings never clip through walls.
  function checkRope() {
    if (zipWebReleased) return true;
    if (anchorBox?.heli) return !blocked(hand, anchorSurface); // a moving line does not bend round corners
    const sameSpire = Boolean(zipping && anchorBox?.spire);
    for (let iter = 0; iter <= MAX_WRAPS; iter++) {
      const toBox = wrapCount === 0 ? anchorBox : null;
      let hb = blocked(hand, anchor, toBox, sameSpire);
      if (!hb && wrapCount === 0) hb = blocked(hand, anchorSurface, anchorBox, sameSpire);
      if (!hb) break;
      if (wrapCount >= MAX_WRAPS || zipDown) return false;
      if (!findWrapCorner(hand, anchor, hb, toBox, _vc, wrapCount === 0, 0.25)) return false;
      const seg = _vc.distanceTo(anchor);
      // Checked every frame, so a real bend barely lengthens the rope. A long way round would make it jump
      // sideways to a far corner and hang there in the air: let go instead.
      if (hand.distanceTo(_vc) + seg > hand.distanceTo(anchor) * 1.1 + 1) return false;
      wraps[wrapCount].copy(_vc);
      wrapSegLen[wrapCount] = seg;
      wrapCount++;
      if (latched) L = Math.max(P.MIN_ROPE * 0.6, L - seg);
      anchor.copy(_vc);
      wrapped = true;
    }
    // Unwrap cleanly once line-of-sight to the previous pivot (and surface) is completely clear again
    while (wrapCount > 0) {
      const prevPivot = wrapCount > 1 ? wraps[wrapCount - 2] : finalAnchor;
      const prevBox = wrapCount === 1 ? anchorBox : null;
      if (blocked(hand, prevPivot, prevBox, sameSpire)) break;
      if (wrapCount === 1 && blocked(hand, anchorSurface, anchorBox, sameSpire)) break;
      wrapCount--;
      if (latched) L += wrapSegLen[wrapCount];
      anchor.copy(prevPivot);
      wrapped = wrapCount > 0;
    }
    return true;
  }

  // ---------------------------------------------------------------- physics
  // ease a braking hero off any facade close by
  function pushOffWalls(pos, vel, h) {
    _s.set(pos.x, pos.y + 1, pos.z);
    for (let k = 0; k < 4; k++) {
      _d.set(k === 0 ? 1 : k === 1 ? -1 : 0, 0, k === 2 ? 1 : k === 3 ? -1 : 0);
      const hit = grid.raycast(_s, _d, P.HANG_WALL);
      if (hit) vel.addScaledVector(_d, -(P.HANG_WALL - hit.distance) * P.HANG_PUSH * h);
    }
  }

  // Solve the ballistic velocity needed at web release so pure GRAVITY (+ DRAG.SWING) arcs to `target`.
  // Writes launch velocity into `out` (zero allocs) and returns predicted ballistic flight time (s).
  function solveZipLaunch(from, target, isDown, out) {
    const dx = target.x - from.x;
    const dy = target.y - from.y;
    const dz = target.z - from.z;
    const dh = Math.hypot(dx, dz);
    const dist = Math.hypot(dh, dy);
    if (dist < 0.2) { out.set(0, 0, 0); return 0.1; }

    if (isDown) {
      // Punchy downward ballistic dive: decisive downward yank out of the heave, arched clearly by full GRAVITY.
      let T = Math.max(0.24, Math.min(1.40, dist / 36));
      let vx = dx / T, vz = dz / T, vy = (dy + 0.5 * GRAVITY * T * T) / T;
      const spd0 = Math.hypot(vx, vy, vz);
      const dragComp = 1 + 0.50 * DRAG.SWING * spd0 * T;
      vx *= dragComp; vz *= dragComp;
      // Keep horizontal speed under ZIP_DOWN_MAX_SPEED while preserving accurate landing on target
      const vh = Math.hypot(vx, vz);
      const maxH = P.ZIP_DOWN_MAX_SPEED - 1.5;
      if (vh > maxH) {
        T *= vh / maxH;
        vx = (dx / T) * dragComp;
        vz = (dz / T) * dragComp;
        vy = (dy + 0.5 * GRAVITY * T * T) / T;
      }
      vy += 0.22 * DRAG.SWING * spd0 * vy * T;
      out.set(vx, vy, vz);
      return T;
    }

    // Upward / forward slingshot: aim slightly above roof parapets so the true parabola crests cleanly to vault.
    const isSpire = Boolean(anchorBox?.spire);
    const liftY = isSpire ? 0.55 : (anchorBox && finalAnchor.y > anchorBox.max.y - 3.5 ? 1.1 : 0);
    const effDy = dy + liftY;
    const effDist = Math.hypot(dh, effDy);
    const tOpt = Math.sqrt((2 * effDist) / GRAVITY);
    const tBrisk = effDist / P.ZIP_MAX_SPEED;
    const climbFrac = Math.max(0, Math.min(1, effDy / Math.max(1, effDist)));
    const T = Math.max(0.24, Math.min(isSpire ? 3.0 : 2.15, tBrisk + (tOpt - tBrisk) * (0.45 + 0.55 * climbFrac)));
    let vx = dx / T, vz = dz / T, vy = (effDy + 0.5 * GRAVITY * T * T) / T;
    const spd0 = Math.hypot(vx, vy, vz);
    const dragComp = 1 + 0.48 * DRAG.SWING * spd0 * T;
    vx *= dragComp; vy *= dragComp; vz *= dragComp;
    const spd = Math.hypot(vx, vy, vz);
    const cap = isSpire ? 66 : P.ZIP_LAUNCH_CAP;
    if (spd > cap) {
      const sc = cap / spd;
      vx *= sc; vy *= sc; vz *= sc;
    }
    out.set(vx, vy, vz);
    return T;
  }

  // Feet down with the line still held: the fall goes into the stride instead of the pavement.
  function touchdown(vel, fall) {
    const v = Math.hypot(vel.x, vel.z);
    if (v < 1) return;
    const want = Math.max(v, Math.min(P.RUN_TOP, Math.sqrt(v * v + P.RUN_KEEP * fall * fall)));
    vel.x *= want / v; vel.z *= want / v;
  }

  // One step of running out the line, `d` from the anchor. Slack is gathered in on the way, so once he is
  // past the anchor the line lifts him by itself; the kick only gets him off the ground sooner.
  function runOut(ctx, h, d) {
    const vel = ctx.vel;
    touched = true;
    floorY = ctx.pos.y;
    runT += h; runTotal += h;
    planted = 0.1;
    L = Math.min(L, Math.max(P.MIN_ROPE, d));
    const v = Math.hypot(vel.x, vel.z), out = Math.hypot(rr.x, rr.z);
    if (v < P.RUN_SPEED) { // keep going the way he was; from a standstill, toward the anchor
      const add = Math.min(P.RUN_SPEED - v, P.RUN_ACCEL * h);
      if (v > 2) { vel.x += (vel.x / v) * add; vel.z += (vel.z / v) * add; }
      else if (out > 1) { vel.x -= (rr.x / out) * add; vel.z -= (rr.z / out) * add; }
    }
    if ((runT > P.RUN_MIN_TIME && -rr.y > out) || runT > P.RUN_MAX_TIME) {
      vel.y = P.RUN_KICK;
      runT = planted = 0;
      kickCount++;
    }
  }

  function step(ctx, h, wDown, lat, brake) {
    const pos = ctx.pos, vel = ctx.vel;
    // zipping down onto a floor steers the feet to the target, so they clear the near edge of a roof
    hand.set(pos.x, pos.y + (zipping && zipFloor ? 0 : P.BODY_HEIGHT), pos.z);
    rr.subVectors(hand, anchor);
    const d = rr.length();
    if (d < 1e-3) return false;
    nn.copy(rr).divideScalar(d); // anchor -> hand
    ropeDir.copy(nn);
    age += h;

    // Web projectile is still flying toward the anchor: hero stays in ballistic free-fall until latch.
    if (!latched) {
      extend = Math.min(1, age / fireTime);
      if (age >= fireTime) {
        latched = true;
        latchAge = 0;
        latchCount++;
        extend = 1;
        const latchDist = (!zipping && pos.y < 14 && vel.y < -6) ? Math.min(d, attachDist) : d;
        L = Math.max(P.MIN_ROPE, latchDist * P.ROPE_SHORTEN);
        catchImpact = Math.min(1, Math.max(0, (-vel.y - 8) / 24));
        if (!zipping && catchImpact >= 0.45) heavyCatchCount++;
      } else {
        // Still in ballistic free-fall while the web flies: preserve mid-air A/D steering so there is no input dead-zone
        if (lat !== 0) {
          camera.getWorldDirection(_f);
          const fl = Math.hypot(_f.x, _f.z) || 1;
          _p.set((-_f.z / fl) * lat, 0, (_f.x / fl) * lat);
          airSteer(vel, _p, 16, 12, h);
        }
        vel.y -= GRAVITY * h;
        applyDrag(vel, DRAG.SWING, h);
        tension += (0 - tension) * Math.min(1, h * 20);
        return ctx.moveBody(vel.x * h, vel.y * h, vel.z * h);
      }
    }

    latchAge += h;
    if (whip) return whipStep(ctx, h, lat);
    let ramp = Math.min(1, latchAge / P.TENSION_TIME);
    ramp = ramp * ramp * (3 - 2 * ramp);
    let tv = 0;

    if (zipping && anchorBox?.vehicle) {
      // Keep the line attached during the arc so braking and turns change the landing point.
      if (latchAge <= h) {
        carStart.copy(pos);
        carFlight = Math.max(.42, d / 32);
      }
      const u = Math.min(1, latchAge / carFlight);
      _p.lerpVectors(carStart, anchor, u);
      _p.y += 4 * u * (1 - u) * Math.min(6, 2.1 + carFlight * 2);
      vel.subVectors(_p, pos).divideScalar(h).clampLength(0, 55);
      tension = 1 - u * .5;
      return ctx.moveBody(vel.x * h, vel.y * h, vel.z * h);
    }
    if (zipping) {
      if (zipWebReleased) {
        // Webs are detached: pure ballistic free-flight under full GRAVITY (zero invisible pull or homing).
        if (anchorBox?.heli) steerToHeli(vel, h);
        else if (anchorBox?.spire) steerToSpire(vel, h);
        else vel.y -= GRAVITY * h;
        tv = 0;
      } else {
        // Webs are taut during the lat-row heave: pull cleanly into the ballistic launch vector so release is seamless.
        solveZip(hand);
        let heaveGain = 5.5;
        if (latchAge < 0.055) {
          heaveGain = 4.0 + 2.5 * (latchAge / 0.055);
        } else {
          const bu = Math.min(1, (latchAge - 0.055) / Math.max(0.05, P.ZIP_PULL_TIME - 0.055));
          heaveGain = 6.5 + 8.5 * Math.sin(bu * Math.PI * 0.85);
        }
        if (spireZipCommitted) heaveGain *= 1.28;
        const k = 1 - Math.exp(-heaveGain * ramp * h);
        vel.x += (_launchVel.x - vel.x) * k;
        vel.y += (_launchVel.y - vel.y) * k;
        vel.z += (_launchVel.z - vel.z) * k;
        const bu = Math.min(1, Math.max(0, (latchAge - 0.055) / Math.max(0.05, P.ZIP_BURST_TIME - 0.055)));
        const heaveLoad = 0.65 + 0.35 * Math.sin(bu * Math.PI);
        tv = ramp * Math.min(1, heaveLoad);
      }
    } else {
      vel.y -= GRAVITY * h;
      planted = Math.max(0, planted - h);
      if (ctx.grounded && !brake && vel.y < 4) runOut(ctx, h, d); // faster up than that: already springing off
      else if (planted === 0) runT = 0;
      if (touched && pos.y < floorY + P.RUN_TAKE_UP) L = Math.min(L, Math.max(P.MIN_ROPE, d));
      if (pos.y < floorY - 1) floorY = 0; // ran off the edge of a roof
      const activeW = wDown && (!resources || resources.consumeReel(h));
      // reel: rest length shortens (phase-smart: full when falling/low, tapers on climb)
      let reel = P.REEL;
      if (activeW) {
        const rt = Math.min(1, Math.max(0, (vel.y - 2) / 4));
        const reelFade = 1 - 0.8 * (rt * rt * (3 - 2 * rt));
        reel += P.REEL_W * reelFade;
      }
      // keep the bottom of the arc off the street
      const lowest = anchor.y - L - P.BODY_HEIGHT - floorY;
      if (lowest < P.ARC_CLEAR) reel = Math.max(reel, P.SMART_REEL * Math.min(1, (P.ARC_CLEAR - lowest) / P.ARC_CLEAR));
      L = Math.max(P.MIN_ROPE, L - reel * h);
      // spring-damper with slack
      if (d > L) {
        const stretch = Math.min(d - L, P.MAX_STRETCH);
        const vr = vel.dot(nn);
        const spring = P.K * stretch;
        // damp relative to the reel, so reeling in is not resisted; a rope can never push
        const damper = Math.max(-spring, P.C * (vr + reel));
        vel.addScaledVector(nn, -(spring + damper) * ramp * h);
        // Elastic limit: stop extreme dives from over-stretching past MAX_STRETCH, redirecting radial KE into the arc
        let vRad = vr;
        let clampLost = 0;
        if (d > L + P.MAX_STRETCH && vr > 0) {
          const clampDv = vr * 0.5 * ramp;
          vel.addScaledVector(nn, -clampDv);
          const vNext = vRad - clampDv;
          clampLost = Math.max(0, vRad * vRad - vNext * vNext);
          vRad = vNext;
        }
        // the catch redirects momentum along the arc instead of deleting it
        const vrd = vRad - damper * ramp * h;
        const damperLost = Math.max(0, vRad * vRad - vrd * vrd);
        const lost = clampLost + damperLost;
        if (lost > 0) {
          const vn = vel.dot(nn);
          _p.copy(vel).addScaledVector(nn, -vn); // tangent to the arc
          const vt = _p.length();
          if (vt > 1) vel.addScaledVector(_p, Math.sqrt(1 + (P.CATCH_KEEP * lost) / (vt * vt)) - 1);
        }
        tv = Math.min(1, spring / P.TENSION_FULL) * ramp;
      }
      // active pull along the rope, only when close to taut, fading near the anchor
      if (d > L - 2) {
        const f = Math.min(1, Math.max(0, (d - 3) / P.PULL_FADE_D));
        const pull = (P.PULL + (activeW ? P.PULL_W : 0)) * ramp * f * (f * (3 - 2 * f));
        vel.addScaledVector(nn, -pull * h);
        tv = Math.max(tv, 0.3 * ramp * f);
      }
      const lineLoad = Math.min(1, Math.max(tv, tension) * 1.5);
      if (brake) {
        const vr = vel.dot(nn), keep = Math.exp(-P.BRAKE * Math.sqrt(GRAVITY / d) * h);
        vel.multiplyScalar(keep).addScaledVector(nn, vr * (1 - keep)); // only along the arc, the rope is untouched
        pushOffWalls(pos, vel, h);
      }
      if (activeW) { // pump along the tangent, strongest near the bottom of the arc under load
        const vr = vel.dot(nn);
        _p.set(vel.x - nn.x * vr, vel.y - nn.y * vr, vel.z - nn.z * vr);
        const l = _p.length();
        const nadir = Math.max(0, 1 - Math.abs(vel.y) / 22);
        const pumpEff = (0.2 + 0.8 * nadir) * (0.25 + 0.75 * lineLoad);
        if (l > 1) vel.addScaledVector(_p, (P.PUMP * pumpEff * (0.94 + 0.22 * (ctx.tuck ?? 0)) * h * Math.max(0, 1 - vel.length() / speedCap())) / l);
      }
      const steerLoad = 0.4 + 0.6 * lineLoad;
      if (lat !== 0) { // steer along camera right (horizontal), scaled by rope load
        camera.getWorldDirection(_f);
        const fl = Math.hypot(_f.x, _f.z) || 1;
        vel.x += (-_f.z / fl) * lat * P.STEER * steerLoad * h;
        vel.z += (_f.x / fl) * lat * P.STEER * steerLoad * h;
      }
      // look-to-steer: bend the horizontal heading toward where the camera points when the line is loaded.
      const hv = Math.hypot(vel.x, vel.z);
      if (hv > 4) {
        camera.getWorldDirection(_f);
        if (_f.x * _f.x + _f.z * _f.z > 0.04) {
          let dA = Math.atan2(_f.x, _f.z) - Math.atan2(vel.x, vel.z);
          dA = Math.atan2(Math.sin(dA), Math.cos(dA));
          if (Math.abs(dA) < P.LOOK_STEER_MAX) {
            const lim = P.LOOK_STEER * ramp * steerLoad * h;
            let r = dA > lim ? lim : dA < -lim ? -lim : dA;
            // A/D wins over the camera: never turn back against the held direction (right is -angle)
            if (r * lat > 0) r = 0;
            const c = Math.cos(r), sn = Math.sin(r);
            const vx = vel.x;
            vel.x = vx * c + vel.z * sn;
            vel.z = vel.z * c - vx * sn;
          }
        }
      }
      // subtle safety cushion right above asphalt (SMART_REEL handles real arc clearance)
      if (pos.y < P.GROUND_ASSIST_H && vel.y < 0) vel.y += P.GROUND_ASSIST * (1 - pos.y / P.GROUND_ASSIST_H) * h;
    }
    // drag + cap (temporary dive slingshot cap bonus when catching a steep dive)
    applyDrag(vel, DRAG.SWING, h);
    let effCap = speedCap();
    if (!zipping && catchImpact > 0.3) {
      const bonusFade = vel.y > 0 ? Math.exp(-Math.max(0, latchAge - 0.5) * 0.9) * Math.max(0, 1 - vel.y / 38) : 1;
      effCap = speedCap() + P.DIVE_CAP * catchImpact * bonusFade;
    }
    const sp = vel.length();
    const effZipCap = spireZipCommitted ? 66 : zipping ? P.ZIP_CAP : effCap;
    const capEase = zipping || spireZipCommitted ? P.ZIP_CAP_EASE : P.CAP_EASE;
    if (sp > effZipCap) vel.multiplyScalar((effZipCap + (sp - effZipCap) * Math.exp(-capEase * h)) / sp);
    tension += (tv - tension) * Math.min(1, h * 20);

    // the line may not pluck him off his feet mid-stride: he leans on it until he kicks off
    if (!zipping && ctx.grounded && runT > 0 && runT < P.RUN_MIN_TIME) vel.y = Math.min(vel.y, 0);
    const wasDown = ctx.grounded, fall = vel.y;
    const contact = ctx.moveBody(vel.x * h, vel.y * h, vel.z * h); // collides in 0.5 m substeps, kills inward velocity
    if (!zipping && !brake && !wasDown && ctx.grounded) touchdown(vel, fall);
    return contact;
  }

  // End of a downward zip. Momentum is kept: the landing (roll, skid or hard stop) and the wall
  // cling are the same ones a fall at this speed gets. Returns true once the tether let go.
  function arriveDown(ctx, contact, dt) {
    const pos = ctx.pos, vel = ctx.vel;
    _d.copy(finalAnchor).sub(pos);
    if (!zipFloor) _d.y -= P.BODY_HEIGHT;
    const d = _d.length(), close = d < P.ZIP_ARRIVE;
    const landed = ctx.grounded && pos.y < finalAnchor.y + 1.5;
    stuckT = (latched && latchAge > 0.35 && vel.lengthSq() < 4) ? stuckT + dt : 0;
    const stuck = stuckT > 0.35; // genuinely snagged on a ledge, not momentarily zero at a jump reversal apex
    const onWall = contact && close && !zipFloor;
    if (anchorBox?.spire && (landed || (latched && (d < 2.4 || (d < 3.0 && vel.dot(_d) <= 0))) || (contact && d < 3.6))) {
      vault(ctx);
      return true;
    }
    if (!landed && !stuck && !onWall && !(latched && close && (d < 0.6 || vel.dot(_d) < 0))) return false;
    needRepress = true; // a zip button still held must not yank straight off again
    if (onWall) ctx.meetWall(true);
    release(ctx, false);
    return true;
  }

  /**
   * Dive over the edge and hang upside down on a short line. `hold` is a lineHold.js spot, or null for the
   * bar `spot` on the helicopter. `startYaw` is the way he faces at first, `yaw` once he has turned on the line.
   */
  function hangFrom(ctx, hold, startYaw, yaw, spot = null) {
    const top = hold ? _e.set(hold.x + hold.nx * 0.03, hold.y - 0.07, hold.z + hold.nz * 0.03) : _e.copy(spot.grip);
    _nTmp.set(hold ? hold.nx : 0, hold ? 0 : -1, hold ? hold.nz : 0);
    corner = null; // a line to hang on, not one to turn a corner with
    attach(ctx, top, hold ? hold.box : { heli: true, spot }, false, false, top, _nTmp);
    const deepest = hold ? Math.min(P.LINE_MAX, hold.clear - P.BODY_HEIGHT - P.LINE_FLOOR) : 12;
    line = { hold, spot, startYaw, yaw, deepest, t: 0, climb: false, latch: true, from: ctx.pos.clone().sub(top) };
    L = Math.min(P.LINE_START, deepest);
    ctx.vel.set(0, 0, 0);
    hanging = true;
  }

  // Nothing here is a pendulum: the line is short and he only lets it out, takes it in, or turns on it.
  function updateLine(ctx, dt, spacePressed, wantsWeb) {
    const keys = ctx.keys, { hold, spot } = line, pos = ctx.pos;
    if (!hold) {
      if (heli.keep(spot) !== spot) { release(ctx, false); return false; } // someone else had it first
      anchorSurface.copy(spot.grip);
      finalAnchor.copy(spot.grip);
      anchor.copy(spot.grip);
    }
    line.t += dt;
    age += dt;
    const settled = line.t >= P.LINE_DROP_TIME;
    if (!latched && age >= fireTime) { latched = true; latchAge = 0; latchCount++; }
    else if (latched) latchAge += dt;
    if (!keys.KeyW) line.latch = false; // held since before the dive
    if (settled) {
      if (spacePressed) {
        const { nx, nz } = hold ?? { nx: Math.sin(ctx.facing), nz: Math.cos(ctx.facing) };
        needRepress = true;
        release(ctx, false);
        ctx.leapOffLine(nx, nz, hold ? null : spot.vel);
        return false;
      }
      if (wantsWeb) { release(ctx, false); return false; }
      const up = line.climb || (keys.KeyW && !line.latch);
      if (up) L -= (line.climb ? P.LINE_REEL : P.LINE_SPEED) * dt;
      else if (keys.KeyS) L = Math.min(line.deepest, L + P.LINE_SPEED * dt);
      if (L <= P.LINE_MIN) {
        L = P.LINE_MIN;
        if (up && ctx.climbOffLine(hold)) return false;
        line.climb = false;
      }
    }
    // He turns about the line, which runs down in front of the chest; upside down that is behind the heading.
    const u = Math.min(1, line.t / P.LINE_DROP_TIME), yaw = ctx.facing;
    const out = THREE.MathUtils.smoothstep(u, 0, 0.45), down = THREE.MathUtils.smoothstep(u, 0.1, 1);
    const sway = 0.05 * Math.sin(line.t * 1.1) * down;
    const lx = hold ? hold.nx * (LINE_OUT + sway) - hold.nz * sway : sway;
    const lz = hold ? hold.nz * (LINE_OUT + sway) + hold.nx * sway : sway;
    _p.set(
      THREE.MathUtils.lerp(line.from.x, lx + Math.sin(yaw) * HANG_LINE, out),
      THREE.MathUtils.lerp(line.from.y, -L - P.BODY_HEIGHT, down),
      THREE.MathUtils.lerp(line.from.z, lz + Math.cos(yaw) * HANG_LINE, out),
    ).add(finalAnchor);
    if (hold) { if (dt > 0) ctx.vel.subVectors(_p, pos).divideScalar(dt); } else ctx.vel.copy(spot.vel);
    pos.copy(_p);
    hand.set(pos.x, pos.y + P.BODY_HEIGHT, pos.z);
    ropeDir.set(0, -1, 0);
    tension = P.TAUT * down;
    pumping = false;
    return true;
  }

  // Returns true while the tether drives movement.
  function update(ctx, dt) {
    const keys = ctx.keys;
    const fireHeld = !!(keys.KeyE || mouseL || clickL);
    clickL = false;
    tapped = false;
    const zip = !!(keys.KeyQ || mouseR);
    const pin = keys.KeyT && !pinHeld;
    pinHeld = !!keys.KeyT;
    const firePressed = fireHeld && !prevFire;
    if (!fireHeld) fireSpent = false;
    if (zip || (ctx.grounded && hopWait <= 0)) hopCommit = false;
    const fire = (fireHeld && !fireSpent) || hopCommit; // a press whose swing already ended counts as let go
    const zipPressed = zip && !prevZip;
    prevFire = fireHeld; prevZip = zip;
    const spacePressed = !!keys.Space && !prevSpace;
    prevSpace = !!keys.Space;
    time += dt;
    fadeFlow(ctx, dt);

    if (isInSanctuary(ctx.pos)) {
      if (attached) {
        release(ctx, false);
        needRepress = true;
        fireSpent = true;
      }
      pointLaunchWindow = false;
      hopWait = 0;
      hopCommit = false;
      groundPress = -1;
      tapped = false;
      missArmed = false;
      previewOK = downOK = spireOK = false;
      previewTimer = 0;
      if (!fireHeld) fireSpent = false;
      if (!fireHeld && !zip) needRepress = false;
      return false;
    }

    if (!attached) {
      pointLaunchWindow = false;
      hopWait = Math.max(0, hopWait - dt);
      attemptCd -= dt;
      previewTimer -= dt;
      const car = aimCar(ctx, camera, grid);
      if (pin && pinCar(car, grid, resources)) {
        audio?.fire?.(getCharId(), .5, { side: handSide(), anchor: car.webAnchor });
      }
      spireOK = !car && pickSpireZip(ctx);
      if (car) {
        downOK = downFloor = true;
        downBox = car.roof;
        downTarget.set(car.x, car.roof.max.y, car.z);
        downSurface.copy(downTarget);
        downNormal.set(0,1,0);
      } else downOK = !spireOK && pickDown(ctx); // every frame: the mark sits under the crosshair, so lag would show
      if (previewTimer <= 0) { previewTimer = P.PREVIEW_INTERVAL; previewOK = pickSwing(ctx, preview); }
      if (!fire && !zip) { needRepress = false; missArmed = false; }
      if (firePressed || zipPressed) missArmed = true;
      if (zip || !ctx.grounded || ctx.climbing) groundPress = -1;
      else if (firePressed) groundPress = 0;
      else if (groundPress >= 0) {
        if (fireHeld) groundPress += dt;
        else { tapped = groundPress < P.TAP_TIME; groundPress = -1; }
      }
      if ((fire || zip) && !needRepress) {
        if (fire && !zip && ctx.grounded && !ctx.climbing) {
          if (groundPress >= P.TAP_TIME) {
            if (resources?.reloading) {
              groundPress = -1;
              resources.trySpendSwing(handSide());
              missArmed = false;
            } else if (!pickAnchor(ctx, _e)) { // nothing to swing from: stay on the ground
              groundPress = -1;
              missArmed = false;
              audio?.miss?.(getCharId(), { side: handSide() });
            } else if (!resources || resources.canSwing()) {
              groundPress = -1;
              ctx.vel.y = P.HOP_V;
              hopWait = 0.12;
              hopCommit = true;
            } // else still in the re-fire beat: hop as soon as it ends
          }
        } else if (hopWait <= 0 && attemptCd <= 0) {
          if (zip && spireOK) {
            if (!resources || resources.trySpendZip(handSide())) {
              attach(ctx, spireTarget, spireBox, true, spireDown, spireSurface, spireNormal);
            } else {
              attemptCd = 0.18;
              missArmed = false;
            }
          } else if (zip && downOK) {
            if (!resources || resources.trySpendZip(handSide())) {
              attach(ctx, downTarget, downBox, true, true);
            } else {
              attemptCd = 0.18;
              missArmed = false;
            }
          } else if (zip ? pickAnchor(ctx, _e) : pickSwing(ctx, _e)) {
            const allowed = !resources
              ? true
              : (zip ? resources.trySpendZip(handSide()) : resources.trySpendSwing(handSide()));
            if (allowed) {
              attach(ctx, _e, previewBox, zip);
            } else {
              if (resources?.reloading || zip) attemptCd = 0.18;
              hopCommit = false;
              missArmed = false;
            }
          } else {
            attemptCd = 0.15;
            hopCommit = false;
            if (missArmed) { missArmed = false; audio?.miss?.(getCharId(), { side: handSide() }); }
          }
        }
      }
      if (!attached) return false;
    }

    hopCommit = false;
    if (line) {
      const wantsWeb = (firePressed && pickAnchor(ctx, _e)) || (zipPressed && (pickSpireZip(ctx) || pickDown(ctx) || pickAnchor(ctx, _e)));
      return updateLine(ctx, dt, spacePressed || ctx.jumpPressed, wantsWeb);
    }
    // a web already paid for always catches and tugs, so a quick click is never wasted
    const pulling = !zipping && (!latched || latchAge < P.MIN_PULL);
    if (spacePressed || (spireZipCommitted ? firePressed : (!fire && !zip && !pulling))) {
      let isLaunch = false;
      if (spacePressed) {
        needRepress = true; // no re-grab until fire is pressed again
        // Pressing Space right as an upward roof-edge or spire zip arrives triggers a timed Point Launch!
        if (zipping && latched && anchorBox && (anchorBox.spire || (!zipDown && finalAnchor.y > anchorBox.max.y - 3.5))) {
          hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
          if (hand.distanceTo(finalAnchor) < P.ZIP_POINT_LAUNCH_DIST && ctx.tryPointLaunch?.(finalAnchor, ctx.vel.length())) {
            release(ctx, false);
            return false;
          }
        }
        isLaunch = !zipping;
      }
      const running = !zipping && planted > 0;
      if (running && spacePressed) ctx.vel.y = Math.max(ctx.vel.y, P.RUN_JUMP); // jump out of the run
      release(ctx, !running || spacePressed, isLaunch); // let go on foot: just run on
      return false;
    }
    if (zip && !zipping) {
      if (!resources || resources.trySpendZip(handSide())) {
        zipping = true;
        if (anchorBox?.spire) spireZipCommitted = true;
      }
    } else if (!zip && !spireZipCommitted) {
      zipping = false;
    }
    lastTension = tension;
    if (anchorBox?.heli && !followHeli()) {
      needRepress = true;
      release(ctx, false);
      return false;
    }
    if (anchorBox?.vehicle) {
      const car = anchorBox.vehicle;
      if (!zip || car.hidden || Math.hypot(car.dx, car.dz) > 3) {
        needRepress = true;
        release(ctx, false);
        return false;
      }
      anchor.set(car.x, anchorBox.max.y, car.z);
      finalAnchor.copy(anchor);
      anchorSurface.copy(anchor);
    }

    // rope integrity
    hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
    if (!checkRope()) { if (zipping) needRepress = true; else fireSpent = true; release(ctx, true); return false; }

    const wDown = !!keys.KeyW;
    const lat = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    const n = Math.min(6, Math.max(1, Math.ceil(dt / P.SUBSTEP)));
    const h = dt / n;
    let contact = false;
    if (hanging && (wDown || lat !== 0 || zipping)) hanging = false; // moving off again
    const brake = !zipping && !wDown && (hanging || !!keys.KeyS);
    const easy = brake && ctx.vel.length() < P.HANG_WALL_SPEED;
    if (!zipping && latched && !brake && dt > 0) { // spring over whatever is in the way
      const up = ctx.hurdle?.() ?? 0;
      if (up > 0 && up > ctx.vel.y) { ctx.vel.y = up; planted = runT = 0; }
    }
    if (dt > 0) for (let i = 0; i < n; i++) if (step(ctx, h, wDown, lat, brake)) contact = true;
    if (whip?.done) { fireSpent = true; release(ctx, true); return false; } // round it: the web lets go into the new street
    if (!ctx.grounded) leftGround = true;
    if (brake && !hanging && age > 0.5 && lat === 0 && ctx.vel.length() < P.HANG_SPEED && ropeDir.y < -P.HANG_ROPE) hanging = true;

    if (anchorBox?.vehicle && latched) {
      const landed = ctx.grounded && ctx.pos.distanceTo(anchor) < 1;
      if (landed || latchAge > carFlight + .25) {
        needRepress = true;
        release(ctx, false);
        if (landed) ctx.vel.set(0,0,0);
        return false;
      }
      return true;
    }

    // Release the twin webs once the intentional lat-row heave finishes so the hero flies purely ballistically
    if (zipping && latched && !zipWebReleased && latchAge >= P.ZIP_PULL_TIME) {
      hand.set(ctx.pos.x, ctx.pos.y + (zipFloor ? 0 : P.BODY_HEIGHT), ctx.pos.z);
      zipFlightTime = solveZip(hand);
      // Final crisp wrist-snap completion into the exact ballistic launch vector, then zero rope forces afterward
      ctx.vel.lerp(_launchVel, spireZipCommitted ? 0.65 : 0.45);
      zipWebReleased = true;
      zipDetachPending = true;
      detachVel.copy(ctx.vel);
      if (!spireZipCommitted) audio?.release?.(getCharId(), 0.5, ctx.vel.length(), 0);
    }

    if (zipping && zipDown && arriveDown(ctx, contact, dt)) return false;

    // Check roof-edge / spire arrival & vault BEFORE generic wall contact so ballistic arcs land cleanly
    hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
    const dFinal = Math.min(hand.distanceTo(finalAnchor), ctx.pos.distanceTo(finalAnchor));
    const arriveDist = spireZipCommitted ? 2.4 : (zipWebReleased ? P.ZIP_ARRIVE + 0.9 : P.ZIP_ARRIVE);
    const spireClosest = spireZipCommitted && latched && dFinal < 3.0 && _d.subVectors(finalAnchor, hand).dot(ctx.vel) <= 0;
    const spireBrush = spireZipCommitted && contact && dFinal < 3.6;
    if (zipping && !zipDown && latched && (dFinal < arriveDist || spireClosest || spireBrush)) {
      if (anchorBox && (anchorBox.spire || finalAnchor.y > anchorBox.max.y - 3.5)) vault(ctx); else release(ctx, false);
      return false;
    }

    // After web release on an upward/forward zip, hand back to normal free-flight once the ballistic arc finishes or lands
    if (zipping && !zipDown && zipWebReleased) {
      const relAge = latchAge - P.ZIP_PULL_TIME;
      if (ctx.grounded || relAge > zipFlightTime + 0.30 || (relAge > 0.35 && ctx.vel.y < -12 && hand.y < finalAnchor.y - 3)) {
        needRepress = true;
        release(ctx, false);
        return false;
      }
    }

    // Re-verify rope line-of-sight AFTER movement so the rendered web on this frame never clips through walls
    hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
    if (!checkRope()) { if (zipping) needRepress = true; else fireSpent = true; release(ctx, true); return false; }

    // brushing a facade slides along it; staying on it turns into a wall-run or a cling
    const onWall = contact && (!zipping || zipWebReleased) && !easy;
    wallT = onWall ? wallT + dt : 0;
    if (onWall && ctx.meetWall(wallT > P.WALL_STICK_TIME, wallT)) {
      needRepress = true;
      release(ctx, false);
      return false;
    }

    // kinetic swing state + street-skim spray
    pumping = !zipping && wDown && (!resources || (!resources.reloading && resources.web > 0.01));
    steerInput += (lat - steerInput) * Math.min(1, dt * 10);
    const hSpd = Math.hypot(ctx.vel.x, ctx.vel.z);
    const skimT = (!zipping && ctx.pos.y < 5.2 && hSpd > 11)
      ? Math.min(1, (5.2 - ctx.pos.y) / 3.2) * Math.min(1, (hSpd - 11) / 14)
      : 0;
    skimIntensity += (skimT - skimIntensity) * Math.min(1, dt * 10);

    if (skimIntensity > 0.5 && skimT0 < P.FLOW_SKIM_TIME) {
      skimT0 += dt;
      if (skimT0 >= P.FLOW_SKIM_TIME) addFlow(P.FLOW_SKIM);
    }
    if (skimIntensity > 0.25) {
      skimSparkAcc += dt * (14 + skimIntensity * 26);
      while (skimSparkAcc >= 1) {
        skimSparkAcc -= 1;
        sprayMist.emitSpray(ctx.pos, ctx.vel);
      }
    } else {
      skimSparkAcc = 0;
    }

    // release cue: the rope brightens while letting go now would be a good release
    const qNow = zipping || ctx.vel.length() < 15 ? 0 : releaseQuality(ctx.vel);
    releaseHint += (qNow - releaseHint) * Math.min(1, dt * 14);
    pointLaunchWindow = zipping && !zipDown && latched && Boolean(anchorBox) && !anchorBox.spire
      && finalAnchor.y > anchorBox.max.y - 3.5
      && hand.distanceTo(finalAnchor) < P.ZIP_POINT_LAUNCH_DIST;

    // end conditions
    const landing = brake || (latched && runTotal > P.RUN_GIVE_UP);
    if (!zipping && landing && (leftGround || age > Math.max(0.25, fireTime + 0.12)) && ctx.grounded && ctx.vel.y <= 0.5) { fireSpent = true; release(ctx, false); return false; }
    if (!zipping && !whip && latched && (dFinal < 3 || (!wrapped && hand.y > anchor.y + 1.5))) { fireSpent = true; release(ctx, true); return false; }
    return true;
  }

  // ---------------------------------------------------------------- render
  const path = [], path2 = [];
  for (let i = 0; i <= S; i++) {
    path.push(new THREE.Vector3());
    path2.push(new THREE.Vector3());
  }

  function render(dt) {
    // Realistic web splats, pressurized mist/droplets, and detached whipping silk trails
    webSplats.update(dt);
    webMist.update(dt);
    detachedWebs.update(dt);

    sprayMist.update(dt);

    // reticle (also highlights Point Launch window with a fast gold-white pulse at the roof edge)
    if (attached && pointLaunchWindow) {
      reticle.visible = true;
      reticle.position.copy(finalAnchor);
      const dist = camera.position.distanceTo(finalAnchor);
      const pulse = 1 + Math.sin(time * 24) * 0.14;
      reticle.scale.setScalar(Math.max(0.55, dist * 0.038) * pulse);
      reticle.material.color.setHex(0xffe885);
      reticle.lookAt(camera.position);
    } else if (!attached && previewOK && !(spireOK && preview.distanceToSquared(spireTarget) < 1.5)) {
      reticle.visible = true;
      reticle.position.copy(preview);
      const dist = camera.position.distanceTo(preview);
      const pulse = 1 + Math.sin(time * 7) * 0.06;
      reticle.scale.setScalar(Math.max(0.45, dist * 0.032) * pulse);
      const dry = Boolean(resources?.reloading);
      reticle.material.color.setHex(dry ? 0xff7c66 : 0xeaf2ff);
      reticle.material.opacity = dry ? 0.28 : resources?.swingRefireCd > 0 ? 0.2 : 0.52; // dim until the next web is ready
      reticle.lookAt(camera.position);
    } else {
      reticle.visible = false;
      reticle.material.color.setHex(0xeaf2ff);
      reticle.material.opacity = 0.52;
    }
    downMark.visible = !attached && (spireOK || downOK);
    if (downMark.visible) {
      const markPos = spireOK ? spireTarget : downTarget;
      downMark.position.copy(markPos);
      downMark.scale.setScalar(Math.max(0.45, camera.position.distanceTo(markPos) * 0.032));
      downMark.lookAt(camera.position);
    }

    if (!attached) return;
    if (zipWebReleased && !anchorBox?.heli) { // the line to the helicopter hauls all the way in
      if (zipDetachPending) {
        zipDetachPending = false;
        if (extend > 0.18) {
          const charId = getCharId();
          detachedWebs.spawn(path, detachVel, { charId, length: lastPathLen, dur: 0.54 });
          detachedWebs.spawn(path2, detachVel, { charId, length: lastPath2Len, dur: 0.48 });
        }
        if (activeSplatId >= 0) { webSplats.unpin(activeSplatId); activeSplatId = -1; }
      }
      strand1.setVisible(false);
      strand2.setVisible(false);
      return;
    }
    extend = latched ? 1 : Math.min(1, age / fireTime);
    const charId = getCharId();
    const handObj = handObjs[swingHand] || handObjs[0];
    handObj.getWorldPosition(_s);
    const held = webEnd?.(_s) ?? 0;

    // Emit pressurized wrist nozzle mist on the first rendered frame after firing
    if (muzzlePending) {
      muzzlePending = false;
      _d.subVectors(anchorSurface, _s);
      webMist.emitMuzzle(_s, _d, shotVel, 12, charId);
      if (zipping) {
        const otherHand = handObjs[1 - swingHand] || handObjs[0];
        otherHand.getWorldPosition(_s2);
        _d.subVectors(anchorSurface, _s2);
        webMist.emitMuzzle(_s2, _d, shotVel, 10, charId);
      }
    }

    // Trigger flush surface web splat + silk splash at the exact latch moment
    if (!impactSpawned && latched) {
      impactSpawned = true;
      if (anchorBox?.heli || anchorBox?.vehicle) webMist.emitImpact(anchorSurface, anchorNormal, 14, charId); // no splat: it would be left hanging in the air
      else if (!isInSanctuary(anchorSurface)) {
        activeSplatId = webSplats.spawn(anchorSurface, anchorNormal, {
          charId,
          scale: zipping ? 1.15 : 0.95,
          life: 4.6,
          pinned: true,
        });
        webMist.emitImpact(anchorSurface, anchorNormal, 14, charId);
      }
    }

    const hint = releaseHint * releaseHint; // subtle silk specular catch in the optimal release window

    const endPt = anchorSurface;
    const slack = Math.max(0, L - hand.distanceTo(anchor));
    // A caught line is drawn tight even before it carries weight; real slack only eases it a little.
    const taut = latched ? Math.max(tension, P.TAUT) : tension;
    const sag = latched
      ? Math.min(0.3, 0.05 + slack * 0.03) * (1 - taut * 0.92)
      : 0.12 * extend;
    let perpX = -(endPt.z - _s.z), perpZ = endPt.x - _s.x;
    const perpL = Math.hypot(perpX, perpZ) || 1;
    perpX /= perpL; perpZ /= perpL;

    // Brief elastic plucked-cable micro-vibration right as the web catches load after latch
    const catchVib = latched && latchAge < 0.35
      ? Math.exp(-latchAge * 13) * Math.sin(latchAge * 68) * (0.045 + catchImpact * 0.05)
      : 0;
    // Keep pressurized whip alive throughout projectile flight, then settle cleanly after latch
    const shootEnv = !latched
      ? (1 - 0.35 * extend)
      : (latchAge < 0.16 ? Math.exp(-latchAge * 18) * 0.65 : 0);

    // Clamp a wrist point so it never starts inside a wall, then build a wall-safe sampled silk path.
    const buildStrandPath = (wristPt, targetPt, outPath, waveAmp, wavePhase, flutterBase, fFreqA, fFreqB, seedOff, perpSign, withPluck) => {
      // 1) Ensure wrist start is on the clear side of any wall relative to body center `hand`
      _d.subVectors(wristPt, hand);
      const wd = _d.length();
      if (wd > 0.04) {
        _d.divideScalar(wd);
        const wh = grid.raycast(hand, _d, wd);
        if (wh) wristPt.copy(wh.point).addScaledVector(wh.normal, 0.04);
      }
      if (pointInsideAnyBox(wristPt, 0.005)) {
        queryPolylineBoxes([wristPt], 1, 0.25, grid, _probeHits);
        pushPointOutOfBoxes(wristPt, _probeHits, 0.035);
      }

      // 2) Assemble straight polyline: wrist -> wraps[wrapCount-1..0] -> targetPt
      let polyN = wrapCount + 2;
      _poly[0].copy(wristPt);
      for (let w = 0; w < wrapCount; w++) _poly[w + 1].copy(wraps[wrapCount - 1 - w]);
      _poly[polyN - 1].copy(targetPt);

      // If wrist offset relative to body center caused the first span to clip a corner, bend cleanly around it
      const firstToBox = wrapCount === 0 ? anchorBox : null;
      const whb = blocked(_poly[0], _poly[1], firstToBox);
      if (whb) {
        if (findWrapCorner(_poly[0], _poly[1], whb, firstToBox, _vc, false, 0.08)) {
          for (let w = polyN; w > 1; w--) _poly[w].copy(_poly[w - 1]);
          _poly[1].copy(_vc);
          polyN++;
        } else {
          for (let k = 1; k <= 4; k++) {
            _poly[0].lerpVectors(wristPt, hand, k * 0.25);
            if (!blocked(_poly[0], _poly[1], firstToBox)) break;
          }
        }
      }

      let fullLen = 0;
      for (let w = 0; w < polyN - 1; w++) {
        const sl = _poly[w].distanceTo(_poly[w + 1]);
        _segLens[w] = sl;
        fullLen += sl;
      }
      const total = fullLen * extend;
      if (fullLen < 1e-4 || total < 1e-4) {
        for (let i = 0; i <= S; i++) outPath[i].copy(_poly[0]);
        return 0.5;
      }

      // 3) Find active segments covered by `total` (handling partial flight `extend < 1`)
      let rem = total;
      let activeSegs = 0;
      let lastSegFrac = 1;
      for (let w = 0; w < polyN - 1; w++) {
        const sl = _segLens[w];
        activeSegs = w + 1;
        if (rem <= sl || w === polyN - 2) {
          lastSegFrac = sl > 1e-4 ? Math.min(1, rem / sl) : 1;
          break;
        }
        rem -= sl;
      }

      // Query colliders ONCE for the entire polyline + max displacement envelope
      queryPolylineBoxes(_poly, activeSegs + 1, sag + 0.45, grid, _renderHits);

      // 4) Assign integer sample ranges per active segment so every wrap corner lands on an exact vertex
      let iCursor = 0;
      let lenCursor = 0;
      for (let w = 0; w < activeSegs; w++) {
        const segLen = w === activeSegs - 1 ? _segLens[w] * lastSegFrac : _segLens[w];
        lenCursor += segLen;
        const remainingSegs = activeSegs - 1 - w;
        const iEnd = w === activeSegs - 1
          ? S
          : THREE.MathUtils.clamp(Math.round((lenCursor / total) * S), iCursor + 1, S - remainingSegs);
        const span = Math.max(1, iEnd - iCursor);
        const pA = _poly[w];
        if (w === activeSegs - 1 && lastSegFrac < 0.9999) {
          _vc.lerpVectors(_poly[w], _poly[w + 1], lastSegFrac);
        } else {
          _vc.copy(_poly[w + 1]);
        }
        const segSag = sag * (segLen / fullLen);

        for (let i = iCursor; i <= iEnd; i++) {
          const lt = (i - iCursor) / span;
          const t = i / S;
          _baseP.lerpVectors(pA, _vc, lt);
          _p.copy(_baseP);
          // Per-segment envelope vanishes at 0 and 1 so wrap corners stay locked outside building edges
          const segEnv = Math.sin(Math.PI * lt);
          if (segEnv > 1e-4) {
            _p.y -= segSag * 4 * lt * (1 - lt);
            const shootWave = shootEnv > 0.005 ? Math.sin(t * 15 - age * 52 + wavePhase) * segEnv * waveAmp * shootEnv : 0;
            const pluck = withPluck ? Math.sin(Math.PI * 2 * lt) * catchVib : 0;
            const windFlutter = segEnv * (flutterBase * (1 - taut * 0.90) + 0.002);
            _p.x += Math.sin(time * fFreqA + t * 8.5 + shotSeed + seedOff) * windFlutter + perpX * perpSign * (shootWave * 0.75 + pluck);
            _p.y += shootWave * 0.32 + pluck * 0.35;
            _p.z += Math.cos(time * fFreqB + t * 7.2 + shotSeed + seedOff) * windFlutter + perpZ * perpSign * (shootWave * 0.75 + pluck);
            if (_renderHits.length > 0) clampDisplacementAgainstBoxes(_baseP, _p, _renderHits, 0.035);
          }
          if (_p.y < 0.03) _p.y = 0.03;
          outPath[i].copy(_p);
        }
        iCursor = iEnd;
      }

      return Math.max(0.5, total);
    };

    lastPathLen = buildStrandPath(_s, endPt, path, 0.21, 0, 0.032, 16, 14, 0, 1, true);

    strand1.update({
      pts: path,
      length: lastPathLen,
      extend,
      tension: taut,
      sheenBoost: releaseHint > 0.5 ? hint * 1.15 : hint * 0.65,
      opacity: 0.96,
      time,
      charId,
      anchorNormal,
      seed: shotSeed,
      held,
    });

    if (zipping) {
      const otherHand = handObjs[1 - swingHand] || handObjs[0];
      otherHand.getWorldPosition(_s2);
      // Offset twin zip grip along the surface tangent (never pushing into the wall!)
      _nTmp.set(perpX, 0, perpZ);
      _nTmp.addScaledVector(anchorNormal, -_nTmp.dot(anchorNormal));
      if (_nTmp.lengthSq() > 1e-4) _nTmp.normalize();
      else _nTmp.set(0, 0, 0);
      _bc.copy(endPt).addScaledVector(_nTmp, 0.16);
      const lastPrev = wrapCount > 0 ? wraps[0] : hand;
      if (pointInsideAnyBox(_bc, 0.005) || blocked(lastPrev, _bc, anchorBox)) {
        _bc.copy(endPt).addScaledVector(_nTmp, -0.16);
        if (pointInsideAnyBox(_bc, 0.005) || blocked(lastPrev, _bc, anchorBox)) {
          _bc.copy(endPt);
        }
      }
      lastPath2Len = buildStrandPath(_s2, _bc, path2, 0.18, 1.2, 0.028, 17, 15, 2.0, -1, false);
      strand2.update({
        pts: path2,
        length: lastPath2Len,
        extend,
        tension: taut,
        sheenBoost: 0,
        opacity: 0.94,
        time,
        charId,
        anchorNormal,
        seed: shotSeed + 3.1,
      });
    } else {
      strand2.setVisible(false);
    }
  }

  function setPalette(palette) {
    // Web silk stays realistic spider silk across all player slots; keep hook for compatibility.
    void palette;
  }

  return {
    name: 'emberTether',
    update,
    render,
    /** Track the buttons while another move owns the body (mantling), without firing. */
    idle(ctx) {
      const keys = ctx.keys;
      clickL = tapped = hopCommit = false;
      groundPress = -1;
      prevFire = !!(keys.KeyE || mouseL);
      prevZip = !!(keys.KeyQ || mouseR);
      prevSpace = !!keys.Space;
      if (!prevFire) fireSpent = false;
      if (!prevFire && !prevZip) needRepress = false;
      previewOK = downOK = spireOK = false;
      previewTimer = 0;
    },
    setPalette,
    /** Drop the tether without a release boost (knockouts, respawns). */
    cancel(ctx) {
      if (!attached) return;
      release(ctx, false);
      needRepress = true;
    },
    /** True once for a quick LMB / E tap on the ground: combat turns it into a melee hit. */
    takeTap() { const t = tapped; tapped = false; return t; },
    setMouseEnabled(value) { mouseEnabled = Boolean(value); },
    get active() { return attached; },
    get zipping() { return attached && zipping; },
    get tension() { return tension; },
    /** m/s the current run of good moves has added to the speed cap. */
    get flow() { return flow; },
    addFlow,
    get whipping() { return attached && Boolean(whip); },
    get whipCount() { return whipCount; },
    /** rad the hero has been whipped round since the last call, for the camera to follow. */
    takeWhipTurn() { const t = whipYaw; whipYaw = 0; return t; },
    get ropeDir() { return ropeDir; },
    get wrapped() { return wrapped; },
    get wrapCount() { return wrapCount; },
    get latched() { return attached && latched; },
    get latchAge() { return attached && latched ? latchAge : 0; },
    get zipReleased() { return attached && zipping && zipWebReleased; },
    get zipReleaseAge() { return attached && zipping && zipWebReleased ? Math.max(0, latchAge - P.ZIP_PULL_TIME) : 0; },
    get fireTime() { return fireTime; },
    get anchor() { return anchor; },
    get nextAnchor() { return !attached && previewOK ? preview : null; }, // what a web would grab now
    get finalAnchor() { return finalAnchor; },
    get extend() { return extend; },
    get attachCount() { return attachCount; },
    get latchCount() { return latchCount; },
    get flipCount() { return flipCount; },
    get releaseCount() { return releaseCount; },
    get perfectCount() { return perfectCount; },
    get lastReleaseQuality() { return lastReleaseQuality; },
    get lastReleaseStyle() { return lastReleaseStyle; },
    get launchCount() { return launchCount; },
    get heavyCatchCount() { return heavyCatchCount; },
    get hopPending() { return !attached && hopWait > 0 ? THREE.MathUtils.clamp(1 - hopWait / 0.12, 0, 1) : 0; },
    get pointLaunchWindow() { return attached && pointLaunchWindow; },
    get releaseHint() { return releaseHint; },
    get hand() { return swingHand; },
    get hanging() { return attached && hanging; }, // still on the line, upside down
    hangFrom,
    /** Reel all the way in and climb back up. */
    climbLine() { if (line) line.climb = true; },
    /** Let down from a ledge or the helicopter: { hold, yaw } with the heading he wants now, or null. */
    get line() { return attached ? line : null; },
    /** The bar on the helicopter this web goes to, or null. */
    get heliSpot() { return (attached && anchorBox?.spot) || null; },
    get lineYaw() { return line.t < SWING.LINE_DROP_TIME * 0.8 ? line.startYaw : line.yaw; },
    get running() { return attached && latched && !zipping && planted > 0; }, // on foot, line in hand
    get kickCount() { return kickCount; },
    get pumping() { return attached && pumping; },
    get steerInput() { return attached ? steerInput : 0; },
    get skimIntensity() { return attached ? skimIntensity : 0; },
    get catchImpact() { return attached ? catchImpact : 0; },
    get age() { return attached ? age : 0; },
    get variant() { return attachCount % 3; },
  };
}
