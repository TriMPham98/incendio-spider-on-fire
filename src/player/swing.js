import * as THREE from 'three';
import { getCharacterStyle } from './attackData.js';
import { GRAVITY, DRAG, applyDrag } from './physics.js';

// ---------------------------------------------------------------------------
// Ember tether: pull-in swing + zip. Registered into player.abilities.
//   LMB / E  : fire tether (hop first on the ground). Hold to swing.
//   W        : reel in harder + pump.   A/D : steer.   Mouse: the arc bends toward where you look.
//   RMB / Q  : zip - hold to be yanked straight to the anchor (vaults roof edges).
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
  TENSION_TIME: 0.15,     // s for tension to build after attach
  K: 110,                 // spring stiffness (1/s^2) when taut
  C: 16,                  // damping on stretch velocity (1/s) when taut: near critical, so no bungee
  CATCH_KEEP: 0.85,       // share of the energy the damper removes that is turned into speed along the arc
  TENSION_FULL: 105,      // m/s^2 of rope pull that reads as full tension (pose, camera, audio)
  MAX_STRETCH: 5,         // m, beyond this the rope is clamped
  REEL: 0,                // m/s passive rest-length shortening
  REEL_W: 9,              // extra m/s while holding W
  PULL: 0,                // m/s^2 passive pull along the rope
  PULL_W: 16,             // extra m/s^2 while holding W
  PULL_FADE_D: 16,        // pull fades out inside this distance to the anchor (m)
  PUMP: 10,               // m/s^2 forward tangent pump (W)
  STEER: 14,              // m/s^2 sideways (A/D)
  LOOK_STEER: 0.9,        // rad/s the horizontal heading turns toward the camera's look direction
  LOOK_STEER_MAX: 1.9,    // rad: looking further back than this does not steer (no U-turns)
  SPEED_CAP: 60,          // m/s; a faster dive eases down to this instead of being cut
  CAP_EASE: 6,            // 1/s
  GROUND_ASSIST: 18,      // m/s^2 upward nudge when swinging close to the street
  GROUND_ASSIST_H: 6,
  ARC_CLEAR: 5,           // m the bottom of the arc should keep above the street
  SMART_REEL: 12,         // m/s auto-reel when the arc would bottom out below ARC_CLEAR
  FACADE_RISE: 1.2,       // aimed facade hits are lifted to this * horizontal distance above the hand
  WALL_STICK_TIME: 0.12,  // s of wall contact mid-swing before the hero lets go to run along it or cling
  SUBSTEP: 1 / 120,
  // zip
  ZIP_ACCEL: 85,
  ZIP_STEER: 5,
  ZIP_ARRIVE: 3.5,
  // launch / release
  HOP_V: 7.5,
  RELEASE_UP: 1.7,
  RELEASE_FWD: 1.7,
  SLING: 0.06,            // extra speed multiplier at full tension, 40 m/s and perfect timing
  PERFECT: 0.75,          // release timing quality counted as a perfect release
  FLIP_SPEED: 24,         // release speed above which the hero tucks and flips
  BODY_HEIGHT: 1.3,       // rope pulls at this height above the feet
  FIRE_TIME: 0.08,        // s for the tether to shoot out
};

const S = 18; // rope segments
const R = 4;  // rope radial sides

export function createSwing(scene, domElement, camera, gauntlets, grid, audio, getCharacter) {
  const P = SWING;
  const handObjs = Array.isArray(gauntlets) ? gauntlets : [gauntlets, gauntlets];
  const getCharId = () => getCharacter?.() || 'incendio';
  let mouseL = false, mouseR = false;
  let prevFire = false, prevZip = false, prevSpace = false;
  let attached = false, zipping = false, wrapped = false;
  let hopWait = 0, attemptCd = 0, previewTimer = 0;
  let L = 0, age = 0, extend = 0, time = 0, tension = 0;
  let attachCount = 0, flipCount = 0, releaseCount = 0, lastReleaseSpeed = 0;
  let previewOK = false;
  let needRepress = false, wallT = 0;
  let lastReleaseQuality = 0, perfectCount = 0, releaseHint = 0;
  let swingHand = 1;
  let missArmed = false; // a fresh press that hasn't found an anchor yet: one miss sound, not one per retry
  let pumping = false, steerInput = 0, skimIntensity = 0, twoHanded = false, catchImpact = 0, skimSparkAcc = 0;
  let fadeActive = false, fadeAge = 0;
  const fadeDur = 0.26;
  const fadeVel = new THREE.Vector3();

  const anchor = new THREE.Vector3();       // active pivot (corner when wrapped)
  const finalAnchor = new THREE.Vector3();  // where the tether is actually stuck
  const preview = new THREE.Vector3();
  let anchorBox = null, previewBox = null;
  const ropeDir = new THREE.Vector3(0, 1, 0); // anchor -> hand, unit

  // scratch
  const hand = new THREE.Vector3(), rr = new THREE.Vector3(), nn = new THREE.Vector3();
  const _d = new THREE.Vector3(), _f = new THREE.Vector3(), _p = new THREE.Vector3();
  const _s = new THREE.Vector3(), _s2 = new THREE.Vector3(), _e = new THREE.Vector3(), _c = new THREE.Vector3(), _bc = new THREE.Vector3();
  const near = [];
  const candX = [0, 0, 0, 0], candY = [0, 0, 0, 0], candZ = [0, 0, 0, 0], candS = [0, 0, 0, 0], candB = [null, null, null, null];

  // ---------------------------------------------------------------- input
  window.addEventListener('mousedown', (e) => {
    if (document.pointerLockElement !== domElement) return;
    if (e.button === 0) mouseL = true;
    if (e.button === 2) mouseR = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouseL = false;
    if (e.button === 2) mouseR = false;
  });
  domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== domElement) { mouseL = false; mouseR = false; }
  });
  window.addEventListener('blur', () => { mouseL = false; mouseR = false; });

  // ---------------------------------------------------------------- visuals
  const mkGeo = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((S + 1) * R * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < S; i++) {
      for (let k = 0; k < R; k++) {
        const a = i * R + k, b = i * R + ((k + 1) % R), c = (i + 1) * R + k, d = (i + 1) * R + ((k + 1) % R);
        idx.push(a, c, b, b, c, d);
      }
    }
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    return g;
  };
  const coreGeo = mkGeo(), glowGeo = mkGeo();
  const core2Geo = mkGeo(), glow2Geo = mkGeo();
  const fadeGeo = mkGeo();
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true, opacity: 0.95, toneMapped: false, side: THREE.DoubleSide });
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xff5a00, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const fadeMat = new THREE.MeshBasicMaterial({
    color: 0xffd080, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  let ropeCoreBase = [1, 0.78, 0.4];
  let burstRgb = [1, 0.6, 0];
  const core = new THREE.Mesh(coreGeo, coreMat);
  const glow = new THREE.Mesh(glowGeo, glowMat);
  const core2 = new THREE.Mesh(core2Geo, coreMat);
  const glow2 = new THREE.Mesh(glow2Geo, glowMat);
  const fadeMesh = new THREE.Mesh(fadeGeo, fadeMat);
  core.frustumCulled = glow.frustumCulled = core2.frustumCulled = glow2.frustumCulled = fadeMesh.frustumCulled = false;
  core.visible = glow.visible = core2.visible = glow2.visible = fadeMesh.visible = false;
  scene.add(core, glow, core2, glow2, fadeMesh);

  const anchorGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.9, toneMapped: false }),
  );
  anchorGlow.visible = false;
  scene.add(anchorGlow);

  // reticle on the anchor that would be picked
  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.7, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffa040, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    }),
  );
  reticle.renderOrder = 998;
  reticle.visible = false;
  reticle.frustumCulled = false;
  scene.add(reticle);

  // anchor burst particles
  const N = 48;
  const bp = new Float32Array(N * 3), bc = new Float32Array(N * 3), bv = new Float32Array(N * 3), bl = new Float32Array(N);
  for (let i = 0; i < N; i++) bp[i * 3 + 1] = -1000;
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  bg.setAttribute('color', new THREE.BufferAttribute(bc, 3));
  const burst = new THREE.Points(bg, new THREE.PointsMaterial({
    size: 0.3, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  burst.frustumCulled = false;
  scene.add(burst);
  let burstCursor = 0;
  function emitBurst(p) {
    for (let k = 0; k < 24; k++) {
      const i = burstCursor++ % N;
      bp[i * 3] = p.x; bp[i * 3 + 1] = p.y; bp[i * 3 + 2] = p.z;
      let x = Math.random() - 0.5, y = Math.random() - 0.3, z = Math.random() - 0.5;
      const l = Math.hypot(x, y, z) || 1;
      const sp = (2 + Math.random() * 6) / l;
      bv[i * 3] = x * sp; bv[i * 3 + 1] = y * sp; bv[i * 3 + 2] = z * sp;
      bl[i] = 0.5 + Math.random() * 0.4;
    }
  }

  // ---------------------------------------------------------------- queries
  // Returns the blocking box between two points, or null. Hits on `ignoreBox` near the end are ignored.
  function blocked(from, to, ignoreBox) {
    _d.subVectors(to, from);
    const d = _d.length();
    if (d < 0.6) return null;
    _d.divideScalar(d);
    const h = grid.raycast(from, _d, d - 0.3);
    if (!h) return null;
    if (h.box === ignoreBox && h.distance > d - 3.5) return null;
    return h.box;
  }

  function pickAnchor(ctx, out) {
    const pos = ctx.pos, vel = ctx.vel;
    hand.set(pos.x, pos.y + P.BODY_HEIGHT, pos.z);
    camera.getWorldDirection(_f);
    // 1) camera-center ray
    const hit = grid.raycast(camera.position, _f, P.MAX_RAY + 14);
    if (hit) {
      _p.copy(hit.point).addScaledVector(hit.normal, 0.2);
      const hb = hit.box;
      // a facade hit near eye level makes a flat rope that drags you into the wall:
      // lift it up the face (toward the roof edge) so the rope hangs at a swingable angle
      if (Math.abs(hit.normal.y) < 0.5) {
        const hd = Math.hypot(_p.x - hand.x, _p.z - hand.z);
        const reach = Math.sqrt(Math.max(0, P.MAX_RAY * P.MAX_RAY - hd * hd));
        const ty = Math.min(hb.max.y + 0.3, hand.y + Math.min(reach - 1, hd * P.FACADE_RISE));
        if (ty > _p.y) _p.y = ty;
      }
      const dist = _p.distanceTo(hand);
      if (dist <= P.MAX_RAY && dist >= P.MIN_ROPE + 1 && _p.y > pos.y + P.RAY_MIN_RISE && !blocked(hand, _p, hb)) {
        out.copy(_p); previewBox = hb; return true;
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
      _p.set(candX[j], candY[j], candZ[j]);
      if (!blocked(hand, _p, candB[j])) { out.copy(_p); previewBox = candB[j]; return true; }
    }
    return false;
  }

  function attach(ctx, p, box, zip) {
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
    pumping = false;
    steerInput = 0;
    skimIntensity = 0;
    twoHanded = zip;
    skimSparkAcc = 0;

    anchor.copy(p); finalAnchor.copy(p);
    anchorBox = box;
    hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
    L = Math.max(P.MIN_ROPE, hand.distanceTo(anchor) * P.ROPE_SHORTEN);
    attached = true; zipping = zip; wrapped = false;
    age = 0; extend = 0; tension = 0; wallT = 0;
    attachCount++;
    anchorGlow.position.copy(anchor);
    emitBurst(anchor);
    missArmed = false;
    const cam = camera.matrixWorld.elements; // first column = camera right
    const anchorPan = (dx * cam[0] + dz * cam[2]) / hd;
    audio?.fire?.(getCharId(), catchImpact, { zip, dist: hand.distanceTo(anchor), side: handSide(), anchorPan });
    if (ctx.climbing) ctx.stopClimb();
    if (ctx.grounded) ctx.vel.y = Math.max(ctx.vel.y, 3);
  }

  // release timing: rising through the upswing is good, letting go while falling is not
  function releaseQuality(vel) {
    const speed = vel.length();
    let q = speed > 6 ? Math.min(1, Math.max(0, (vel.y / speed + 0.1) / 0.6)) : 0;
    return q * q * (3 - 2 * q);
  }

  // which ear the firing hand is on, seen from behind (swingHand 1 is the hero's left)
  const handSide = () => (swingHand === 1 ? -1 : 1);

  function release(ctx, boost) {
    if (attached && extend > 0.2) {
      for (let i = 0; i <= S; i++) fadeBase[i].copy(path[i]);
      fadeVel.copy(ctx.vel).multiplyScalar(0.35);
      fadeAge = 0;
      fadeActive = true;
      fadeMat.color.copy(coreMat.color);
    }
    const wasZip = zipping;
    attached = false; zipping = false; wrapped = false;
    tension = 0; releaseHint = 0;
    pumping = false; steerInput = 0; skimIntensity = 0; twoHanded = false; catchImpact = 0; skimSparkAcc = 0;
    core.visible = glow.visible = core2.visible = glow2.visible = anchorGlow.visible = false;
    releaseCount++;
    const vel = ctx.vel;
    lastReleaseQuality = 0;
    if (boost) {
      const speed = vel.length();
      const sf = Math.min(1, speed / 40);
      const q = releaseQuality(vel);
      lastReleaseQuality = q;
      if (q >= P.PERFECT && speed > 15) perfectCount++;
      const qb = 0.2 + q;
      const h = Math.hypot(vel.x, vel.z);
      if (h > 0.5) {
        const f = P.RELEASE_FWD * (0.4 + sf) * qb;
        vel.x += (vel.x / h) * f; vel.z += (vel.z / h) * f;
      }
      if (vel.y > -6) vel.y += P.RELEASE_UP * (0.5 + 0.5 * sf) * qb;
      vel.multiplyScalar(1 + P.SLING * sf * lastTension * q);
      const s = vel.length();
      const cap = Math.max(P.SPEED_CAP, speed); // the boost stops at the cap, carried speed is kept
      if (s > cap) vel.multiplyScalar(cap / s);
      lastReleaseSpeed = vel.length();
      if (lastReleaseSpeed > P.FLIP_SPEED && vel.y > -3) flipCount++;
    }
    audio?.release?.(getCharId(), boost ? lastReleaseQuality : 0, boost ? lastReleaseSpeed : 0, wasZip ? 0 : handSide());
  }
  let lastTension = 0;

  // vault over a roof edge at zip arrival
  function vault(ctx) {
    const box = anchorBox;
    release(ctx, false);
    needRepress = true; // land first: a zip button still held must not yank straight off again
    if (!ctx.vaultOnto(box, finalAnchor)) return;
    audio?.vault?.();
  }

  // rope line-of-sight; wrap once around a roof corner or release. Returns false to release.
  function checkRope() {
    const hb = blocked(hand, anchor, wrapped ? null : anchorBox);
    if (hb) {
      if (wrapped) return false;
      let bestCost = Infinity, bx = 0, by = 0, bz = 0;
      for (let k = 0; k < 4; k++) {
        _c.set(k & 1 ? hb.max.x + 0.6 : hb.min.x - 0.6, hb.max.y + 0.5, k & 2 ? hb.max.z + 0.6 : hb.min.z - 0.6);
        const cost = hand.distanceTo(_c) + _c.distanceTo(finalAnchor);
        if (cost >= bestCost) continue;
        if (blocked(hand, _c, null) || blocked(_c, finalAnchor, anchorBox)) continue;
        bestCost = cost; bx = _c.x; by = _c.y; bz = _c.z;
      }
      if (bestCost === Infinity) return false;
      _c.set(bx, by, bz);
      L = Math.max(P.MIN_ROPE * 0.6, L - _c.distanceTo(finalAnchor));
      anchor.copy(_c);
      wrapped = true;
    } else if (wrapped && !blocked(hand, finalAnchor, anchorBox)) {
      L += anchor.distanceTo(finalAnchor);
      anchor.copy(finalAnchor);
      wrapped = false;
    }
    return true;
  }

  // ---------------------------------------------------------------- physics
  function step(ctx, h, wDown, lat) {
    const pos = ctx.pos, vel = ctx.vel;
    hand.set(pos.x, pos.y + P.BODY_HEIGHT, pos.z);
    rr.subVectors(hand, anchor);
    const d = rr.length();
    if (d < 1e-3) return false;
    nn.copy(rr).divideScalar(d); // anchor -> hand
    ropeDir.copy(nn);
    age += h;
    let ramp = Math.min(1, age / P.TENSION_TIME);
    ramp = ramp * ramp * (3 - 2 * ramp);
    let tv = 0;

    if (zipping) {
      vel.addScaledVector(nn, -P.ZIP_ACCEL * ramp * h);
      const vr = vel.dot(nn);
      // damp sideways drift so you are yanked straight to the anchor
      const k = Math.min(1, P.ZIP_STEER * h);
      vel.x -= (vel.x - nn.x * vr) * k;
      vel.y -= (vel.y - nn.y * vr) * k;
      vel.z -= (vel.z - nn.z * vr) * k;
      tv = ramp;
    } else {
      vel.y -= GRAVITY * h;
      // reel: rest length shortens
      let reel = P.REEL + (wDown ? P.REEL_W : 0);
      // keep the bottom of the arc off the street
      const lowest = anchor.y - L - P.BODY_HEIGHT;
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
        // the catch redirects momentum along the arc instead of deleting it
        const vrd = vr - damper * ramp * h;
        const lost = vr * vr - vrd * vrd;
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
        const pull = (P.PULL + (wDown ? P.PULL_W : 0)) * ramp * f * (f * (3 - 2 * f));
        vel.addScaledVector(nn, -pull * h);
        tv = Math.max(tv, 0.3 * ramp * f);
      }
      if (wDown) { // pump along the direction of travel (tangent to the arc)
        const vr = vel.dot(nn);
        _p.set(vel.x - nn.x * vr, vel.y - nn.y * vr, vel.z - nn.z * vr);
        const l = _p.length();
        if (l > 1) vel.addScaledVector(_p, (P.PUMP * h * Math.max(0, 1 - vel.length() / P.SPEED_CAP)) / l);
      }
      if (lat !== 0) { // steer along camera right (horizontal)
        camera.getWorldDirection(_f);
        const fl = Math.hypot(_f.x, _f.z) || 1;
        vel.x += (-_f.z / fl) * lat * P.STEER * h;
        vel.z += (_f.x / fl) * lat * P.STEER * h;
      }
      // look-to-steer: bend the horizontal heading toward where the camera points.
      // Rotates velocity (no energy added), rate-limited, and only once the rope bites.
      const hv = Math.hypot(vel.x, vel.z);
      if (hv > 4) {
        camera.getWorldDirection(_f);
        if (_f.x * _f.x + _f.z * _f.z > 0.04) {
          let dA = Math.atan2(_f.x, _f.z) - Math.atan2(vel.x, vel.z);
          dA = Math.atan2(Math.sin(dA), Math.cos(dA));
          if (Math.abs(dA) < P.LOOK_STEER_MAX) {
            const lim = P.LOOK_STEER * ramp * h;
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
      // keep clear of the street
      if (pos.y < P.GROUND_ASSIST_H && vel.y < 0) vel.y += P.GROUND_ASSIST * (1 - pos.y / P.GROUND_ASSIST_H) * h;
    }
    // drag + cap
    applyDrag(vel, DRAG.SLIM, h);
    const sp = vel.length();
    if (sp > P.SPEED_CAP) vel.multiplyScalar((P.SPEED_CAP + (sp - P.SPEED_CAP) * Math.exp(-P.CAP_EASE * h)) / sp);
    tension += (tv - tension) * Math.min(1, h * 20);

    return ctx.moveBody(vel.x * h, vel.y * h, vel.z * h); // collides in 0.5 m substeps, kills inward velocity
  }

  // Returns true while the tether drives movement.
  function update(ctx, dt) {
    const keys = ctx.keys;
    const fire = !!(keys.KeyE || mouseL);
    const zip = !!(keys.KeyQ || mouseR);
    const firePressed = fire && !prevFire;
    const zipPressed = zip && !prevZip;
    prevFire = fire; prevZip = zip;
    const spacePressed = !!keys.Space && !prevSpace;
    prevSpace = !!keys.Space;
    time += dt;

    if (!attached) {
      hopWait = Math.max(0, hopWait - dt);
      attemptCd -= dt;
      previewTimer -= dt;
      if (previewTimer <= 0) { previewTimer = P.PREVIEW_INTERVAL; previewOK = pickAnchor(ctx, preview); }
      if (!fire && !zip) { needRepress = false; missArmed = false; }
      if (firePressed || zipPressed) missArmed = true;
      if ((fire || zip) && !needRepress) {
        if (fire && !zip && ctx.grounded && !ctx.climbing) {
          if (firePressed) { ctx.vel.y = P.HOP_V; hopWait = 0.12; }
        } else if (hopWait <= 0 && attemptCd <= 0) {
          if (pickAnchor(ctx, _e)) attach(ctx, _e, previewBox, zip);
          else {
            attemptCd = 0.15;
            if (missArmed) { missArmed = false; audio?.miss?.(getCharId()); }
          }
        }
      }
      if (!attached) return false;
    }

    if (spacePressed || (!fire && !zip)) {
      if (spacePressed) needRepress = true; // no re-grab until fire is pressed again
      release(ctx, true);
      return false;
    }
    zipping = zip;
    lastTension = tension;

    // rope integrity
    hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
    if (!checkRope()) { release(ctx, true); return false; }

    const wDown = !!keys.KeyW;
    const lat = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    const n = Math.min(6, Math.max(1, Math.ceil(dt / P.SUBSTEP)));
    const h = dt / n;
    let contact = false;
    if (dt > 0) for (let i = 0; i < n; i++) if (step(ctx, h, wDown, lat)) contact = true;

    // brushing a facade slides along it; staying on it turns into a wall-run or a cling
    const onWall = contact && !zipping;
    wallT = onWall ? wallT + dt : 0;
    if (onWall && ctx.meetWall(wallT > P.WALL_STICK_TIME)) {
      needRepress = true;
      release(ctx, false);
      return false;
    }

    // kinetic swing state + street-skim sparks
    pumping = !zipping && wDown;
    steerInput += (lat - steerInput) * Math.min(1, dt * 10);
    const hSpd = Math.hypot(ctx.vel.x, ctx.vel.z);
    const skimT = (!zipping && ctx.pos.y < 5.2 && hSpd > 11)
      ? Math.min(1, (5.2 - ctx.pos.y) / 3.2) * Math.min(1, (hSpd - 11) / 14)
      : 0;
    skimIntensity += (skimT - skimIntensity) * Math.min(1, dt * 10);
    twoHanded = zipping
      || (pumping && tension > 0.5 && ctx.vel.y < 8)
      || (age < 0.24 && catchImpact > 0.45 && tension > 0.35);

    if (skimIntensity > 0.25) {
      skimSparkAcc += dt * (14 + skimIntensity * 26);
      while (skimSparkAcc >= 1) {
        skimSparkAcc -= 1;
        const i = burstCursor++ % N;
        bp[i * 3] = ctx.pos.x + (Math.random() - 0.5) * 0.45;
        bp[i * 3 + 1] = Math.max(0.15, ctx.pos.y - 0.1);
        bp[i * 3 + 2] = ctx.pos.z + (Math.random() - 0.5) * 0.45;
        bv[i * 3] = -ctx.vel.x * 0.25 + (Math.random() - 0.5) * 3.5;
        bv[i * 3 + 1] = 1.8 + Math.random() * 3.2;
        bv[i * 3 + 2] = -ctx.vel.z * 0.25 + (Math.random() - 0.5) * 3.5;
        bl[i] = 0.22 + Math.random() * 0.2;
      }
    } else {
      skimSparkAcc = 0;
    }

    // release cue: the rope brightens while letting go now would be a good release
    const qNow = zipping || ctx.vel.length() < 15 ? 0 : releaseQuality(ctx.vel);
    releaseHint += (qNow - releaseHint) * Math.min(1, dt * 14);

    // end conditions
    hand.set(ctx.pos.x, ctx.pos.y + P.BODY_HEIGHT, ctx.pos.z);
    const dFinal = hand.distanceTo(finalAnchor);
    if (zipping && dFinal < P.ZIP_ARRIVE) {
      if (anchorBox && finalAnchor.y > anchorBox.max.y - 3.5) vault(ctx); else release(ctx, true);
      return false;
    }
    if (!zipping && age > 0.25 && ctx.grounded && ctx.vel.y <= 0.5) { release(ctx, false); return false; }
    if (!zipping && (dFinal < 3 || (!wrapped && hand.y > anchor.y + 1.5))) { release(ctx, true); return false; }
    return true;
  }

  // ---------------------------------------------------------------- render
  const path = [], path2 = [], fadeBase = [], fadePath = [];
  for (let i = 0; i <= S; i++) {
    path.push(new THREE.Vector3());
    path2.push(new THREE.Vector3());
    fadeBase.push(new THREE.Vector3());
    fadePath.push(new THREE.Vector3());
  }

  function writeTube(geo, radius, flick, pts = path) {
    const arr = geo.attributes.position.array;
    for (let i = 0; i <= S; i++) {
      const p = pts[i];
      const a = pts[i > 0 ? i - 1 : 0], b = pts[i < S ? i + 1 : S];
      let tx = b.x - a.x, ty = b.y - a.y, tz = b.z - a.z;
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // u = t x helper (up, or x when nearly vertical)
      let ux, uy, uz;
      if (Math.abs(ty) < 0.95) { ux = -tz; uy = 0; uz = tx; } else { ux = 0; uy = tz; uz = -ty; }
      const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      const taper = 0.6 + 0.4 * Math.sin(Math.PI * (i / S));
      const rad = radius * flick * taper;
      for (let k = 0; k < R; k++) {
        const ang = (k / R) * Math.PI * 2 + Math.PI / 4;
        const c = Math.cos(ang) * rad, s = Math.sin(ang) * rad;
        const o = (i * R + k) * 3;
        arr[o] = p.x + ux * c + vx * s; arr[o + 1] = p.y + uy * c + vy * s; arr[o + 2] = p.z + uz * c + vz * s;
      }
    }
    geo.attributes.position.needsUpdate = true;
  }

  function render(dt) {
    // burst particles (only upload GPU buffers while sparks are alive)
    let anyBurst = false;
    for (let i = 0; i < N; i++) {
      if (bl[i] <= 0) {
        if (bc[i * 3] !== 0 || bc[i * 3 + 1] !== 0 || bc[i * 3 + 2] !== 0) {
          bc[i * 3] = bc[i * 3 + 1] = bc[i * 3 + 2] = 0;
          anyBurst = true;
        }
        continue;
      }
      anyBurst = true;
      bl[i] -= dt;
      bv[i * 3 + 1] -= 9 * dt;
      bp[i * 3] += bv[i * 3] * dt; bp[i * 3 + 1] += bv[i * 3 + 1] * dt; bp[i * 3 + 2] += bv[i * 3 + 2] * dt;
      const f = Math.max(0, bl[i] / 0.7);
      bc[i * 3] = f * burstRgb[0]; bc[i * 3 + 1] = f * f * burstRgb[1]; bc[i * 3 + 2] = f * burstRgb[2];
    }
    if (anyBurst) {
      bg.attributes.position.needsUpdate = true;
      bg.attributes.color.needsUpdate = true;
    }

    // reticle
    if (!attached && previewOK) {
      reticle.visible = true;
      reticle.position.copy(preview);
      const dist = camera.position.distanceTo(preview);
      const pulse = 1 + Math.sin(time * 8) * 0.08;
      reticle.scale.setScalar(Math.max(0.5, dist * 0.035) * pulse);
      reticle.lookAt(camera.position);
    } else reticle.visible = false;

    // detached whip-fade trail
    if (fadeActive) {
      fadeAge += dt;
      if (fadeAge >= fadeDur) {
        fadeActive = false;
        fadeMesh.visible = false;
      } else {
        const u = fadeAge / fadeDur;
        fadeVel.y -= 14 * dt;
        _d.subVectors(fadeBase[S], fadeBase[0]);
        let wx = -_d.z, wz = _d.x;
        const wl = Math.hypot(wx, wz) || 1;
        wx /= wl; wz /= wl;
        for (let i = 0; i <= S; i++) {
          const t = i / S;
          const b = fadeBase[i];
          const w = 1 - t;
          b.x += fadeVel.x * dt * w;
          b.y += fadeVel.y * dt * w - 2.2 * dt * Math.sin(Math.PI * t);
          b.z += fadeVel.z * dt * w;
          const whip = Math.sin(t * 10 - u * 18) * w * 0.45 * u;
          fadePath[i].set(b.x + wx * whip, b.y + whip * 0.35, b.z + wz * whip);
        }
        writeTube(fadeGeo, 0.042 * (1 - u * 0.7), 1, fadePath);
        fadeMat.opacity = (1 - u) * (1 - u) * 0.8;
        fadeMesh.visible = true;
      }
    }

    if (!attached) return;
    extend = Math.min(1, extend + dt / P.FIRE_TIME);
    const handObj = handObjs[swingHand] || handObjs[0];
    handObj.getWorldPosition(_s);
    const st = getCharacterStyle(getCharId());
    const hint = releaseHint * releaseHint; // ramps in late, peaks at the perfect window
    const thickMul = Math.min(1.25, Math.max(0.85, st.webThick ?? 1));

    // polyline: hand -> (wrap) -> final anchor
    const hasWrap = wrapped;
    const l1 = _s.distanceTo(anchor);
    const l2 = hasWrap ? anchor.distanceTo(finalAnchor) : 0;
    const total = (l1 + l2) * extend;
    const slack = Math.max(0, L - hand.distanceTo(anchor));
    const sag = Math.min(2.5, 0.08 + slack * 0.5) * (1 - tension * 0.9) * extend;
    let perpX = -(finalAnchor.z - _s.z), perpZ = finalAnchor.x - _s.x;
    const perpL = Math.hypot(perpX, perpZ) || 1;
    perpX /= perpL; perpZ /= perpL;

    for (let i = 0; i <= S; i++) {
      const t = i / S;
      const u = t * total;
      if (u <= l1 || !hasWrap) _p.lerpVectors(_s, anchor, l1 > 0 ? Math.min(1, u / l1) : 1);
      else _p.lerpVectors(anchor, finalAnchor, Math.min(1, (u - l1) / (l2 || 1)));
      _p.y -= sag * 4 * t * (1 - t);
      const env = Math.sin(Math.PI * t);
      const shootWave = age < 0.26 ? Math.exp(-age * 11) * Math.sin(t * 14 - age * 46) * env * 0.26 : 0;
      const idleW = env * (0.045 * (1 - tension * 0.82) + 0.008);
      const spiralAmt = st.webSpiral ? env * ((1 - tension) * 0.055 + (hint > 0.2 ? hint * 0.04 : 0)) : 0;
      const elecAmt = (st.webElectric && (pumping || hint > 0.35)) ? env * (0.04 + hint * 0.04) : 0;

      _p.x += Math.sin(time * 31 + i * 1.7) * idleW + perpX * shootWave * 0.8
        + (spiralAmt ? Math.cos(t * 18 - time * 14) * spiralAmt : 0)
        + (elecAmt ? ((i & 1 ? 1 : -1) * Math.sin(time * 55 + i * 3.7)) * elecAmt : 0);
      _p.y += shootWave * 0.45;
      _p.z += Math.cos(time * 27 + i * 2.1) * idleW + perpZ * shootWave * 0.8
        + (spiralAmt ? Math.sin(t * 18 - time * 14) * spiralAmt : 0)
        + (elecAmt ? ((i & 1 ? -1 : 1) * Math.cos(time * 49 + i * 4.3)) * elecAmt : 0);
      path[i].copy(_p);
    }
    const flick = 0.85 + Math.sin(time * 40) * 0.15;
    writeTube(coreGeo, (0.035 + tension * 0.015 + hint * 0.02) * thickMul, 1);
    writeTube(glowGeo, (0.1 + hint * 0.08) * thickMul, flick * (0.8 + tension * 0.6));
    glowMat.opacity = 0.4 + hint * 0.35;
    coreMat.color.setRGB(
      Math.min(1, ropeCoreBase[0] + tension * 0.15 + hint * 0.3),
      Math.min(1, ropeCoreBase[1] + tension * 0.2 + hint * 0.4),
      Math.min(1, ropeCoreBase[2] + tension * 0.35 + hint * 0.6),
    );
    core.visible = glow.visible = true;

    if (zipping) {
      const otherHand = handObjs[1 - swingHand] || handObjs[0];
      otherHand.getWorldPosition(_s2);
      const l1b = _s2.distanceTo(anchor);
      const total2 = (l1b + l2) * extend;
      for (let i = 0; i <= S; i++) {
        const t = i / S;
        const u = t * total2;
        if (u <= l1b || !hasWrap) _p.lerpVectors(_s2, anchor, l1b > 0 ? Math.min(1, u / l1b) : 1);
        else _p.lerpVectors(anchor, finalAnchor, Math.min(1, (u - l1b) / (l2 || 1)));
        _p.y -= sag * 4 * t * (1 - t);
        const env = Math.sin(Math.PI * t);
        const shootWave = age < 0.26 ? Math.exp(-age * 11) * Math.sin(t * 14 - age * 46) * env * 0.26 : 0;
        const idleW = env * (0.045 * (1 - tension * 0.82) + 0.008);
        _p.x += Math.sin(time * 33 + i * 1.9) * idleW - perpX * shootWave * 0.8;
        _p.y += shootWave * 0.4;
        _p.z += Math.cos(time * 29 + i * 2.3) * idleW - perpZ * shootWave * 0.8;
        path2[i].copy(_p);
      }
      writeTube(core2Geo, (0.032 + tension * 0.012) * thickMul, 1, path2);
      writeTube(glow2Geo, 0.09 * thickMul, flick * (0.8 + tension * 0.5), path2);
      core2.visible = glow2.visible = true;
    } else {
      core2.visible = glow2.visible = false;
    }

    anchorGlow.position.copy(finalAnchor);
    anchorGlow.visible = extend >= 1;
    anchorGlow.scale.setScalar(0.8 + Math.sin(time * 25) * 0.2);
  }

  function setPalette(palette) {
    if (!palette) return;
    if (palette.ropeCore) {
      ropeCoreBase = palette.ropeCore;
      fadeMat.color.setRGB(ropeCoreBase[0], ropeCoreBase[1], ropeCoreBase[2]);
    }
    if (palette.ropeGlow != null) glowMat.color.setHex(palette.ropeGlow);
    if (palette.anchorGlow != null) {
      anchorGlow.material.color.setHex(palette.anchorGlow);
      reticle.material.color.setHex(palette.anchorGlow);
    }
    if (palette.emberRgb) burstRgb = palette.emberRgb;
  }

  return {
    name: 'emberTether',
    update,
    render,
    /** Track the buttons while another move owns the body (mantling), without firing. */
    idle(ctx) {
      const keys = ctx.keys;
      prevFire = !!(keys.KeyE || mouseL);
      prevZip = !!(keys.KeyQ || mouseR);
      prevSpace = !!keys.Space;
      if (!prevFire && !prevZip) needRepress = false;
      previewOK = false;
      previewTimer = 0;
    },
    setPalette,
    /** Drop the tether without a release boost (knockouts, respawns). */
    cancel(ctx) {
      if (!attached) return;
      release(ctx, false);
      needRepress = true;
    },
    get active() { return attached; },
    get zipping() { return attached && zipping; },
    get tension() { return tension; },
    get ropeDir() { return ropeDir; },
    get wrapped() { return wrapped; },
    get anchor() { return anchor; },
    get nextAnchor() { return !attached && previewOK ? preview : null; }, // what a web would grab now
    get finalAnchor() { return finalAnchor; },
    get extend() { return extend; },
    get attachCount() { return attachCount; },
    get flipCount() { return flipCount; },
    get releaseCount() { return releaseCount; },
    get perfectCount() { return perfectCount; },
    get lastReleaseQuality() { return lastReleaseQuality; },
    get releaseHint() { return releaseHint; },
    get hand() { return swingHand; },
    get twoHanded() { return attached && twoHanded; },
    get pumping() { return attached && pumping; },
    get steerInput() { return attached ? steerInput : 0; },
    get skimIntensity() { return attached ? skimIntensity : 0; },
    get catchImpact() { return attached ? catchImpact : 0; },
    get age() { return attached ? age : 0; },
    get variant() { return attachCount % 3; },
  };
}
