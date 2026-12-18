// Headless regression check for wall-run cornering, wall-aware camera, web-zip point-launch,
// and active dodge / landing-save / combat dodge-cancel.
// Usage: npm run check:wallrun
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { MOVE } = await import('../src/player/hero.js');

const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const mouseMove = (movementX, movementY) => {
  for (const fn of listeners.mousemove ?? []) fn({ movementX, movementY });
};
const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));

let failed = 0;
function check(name, value, min, max) {
  const ok = typeof min === 'boolean' ? value === min : (value >= min && value <= max);
  if (!ok) failed++;
  const want = typeof min === 'boolean' ? String(min) : `${min} to ${max}`;
  const fmt = typeof value === 'number' ? value.toFixed(3) : String(value);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${fmt} (want ${want})`);
}

function makePlayer(colliders) {
  for (const t in listeners) listeners[t].length = 0;
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.2, 1200);
  const player = createPlayer(new THREE.Scene(), camera, dom, { colliders });
  return { player, camera, pos: player.object.position, vel: player.velocity };
}

const isHorizWallRun = (mv) => mv === MOVE.RUN_LEFT || mv === MOVE.RUN_RIGHT;

// 1. Outer convex 90° corner wall-run: banks smoothly around all 4 sides of a skyscraper
{
  const tower = box(-6, 0, -12, 6, 80, 0);
  const { player, pos, vel } = makePlayer([tower]);
  // Aim camera right (+X, yaw = -PI/2) and launch into +Z face at a glancing angle
  mouseMove(Math.round((Math.PI / 2) / 0.0025), 0);
  pos.set(-1, 20, 0.55);
  vel.set(13, 1.5, -4);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let sawPlusX = false, sawMinusZ = false, sawMinusX = false, returnedPlusZ = false;
  let alwaysRunning = false, dropped = false, startedRun = false;
  for (let i = 0; i < 6 * 60; i++) {
    player.update(1 / 60);
    const mv = player.getNetworkState().mv;
    if (isHorizWallRun(mv)) { startedRun = true; alwaysRunning = true; }
    else if (startedRun) { dropped = true; break; }
    if (pos.x > 6.2 && pos.z < -2 && pos.z > -10) sawPlusX = true;
    if (sawPlusX && pos.z < -12.2 && pos.x < 4 && pos.x > -4) sawMinusZ = true;
    if (sawMinusZ && pos.x < -6.2 && pos.z > -10 && pos.z < -2) sawMinusX = true;
    if (sawMinusX && pos.z > 0.2 && pos.x > -4) returnedPlusZ = true;
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('outer corner wall-run: stays running around all 4 faces', alwaysRunning && !dropped, true);
  check('outer corner wall-run: reached +X face', sawPlusX, true);
  check('outer corner wall-run: reached -Z face', sawMinusZ, true);
  check('outer corner wall-run: reached -X face', sawMinusX, true);
  check('outer corner wall-run: looped back onto +Z face', returnedPlusZ, true);
}

// 2. Inner concave 90° corner wall-run: banks onto perpendicular wing instead of dead-stopping into cling
{
  const mainWall = box(-20, 0, -10, 20, 70, 0);
  const rightWing = box(8, 0, 0, 18, 70, 20);
  const { player, pos, vel } = makePlayer([mainWall, rightWing]);
  mouseMove(Math.round((Math.PI / 2) / 0.0025), 0); // look +X
  pos.set(0, 22, 0.55);
  vel.set(13, 1.5, -4);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let clung = false, maxZ = 0, speedOnWing = 0;
  for (let i = 0; i < 150; i++) {
    player.update(1 / 60);
    const ns = player.getNetworkState();
    if (ns.cl) clung = true;
    if (pos.z > 4 && isHorizWallRun(ns.mv)) {
      maxZ = Math.max(maxZ, pos.z);
      speedOnWing = Math.max(speedOnWing, Math.hypot(vel.x, vel.z));
    }
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('inner corner wall-run: does not dead-stop into cling', clung, false);
  check('inner corner wall-run: continues running along wing (z > 8 m)', maxZ, 8, 22);
  check('inner corner wall-run: keeps high speed on perpendicular wing (m/s)', speedOnWing, 10, 18);
}

// 3. Ground sprint at a glancing angle into a tall building curves straight into a horizontal wall-run
{
  const wall = box(-60, 0, -20, 60, 70, 0);
  const { player, pos, vel } = makePlayer([wall]);
  // Look ~65° right of -Z (glancing into +Z wall toward +X)
  mouseMove(Math.round(1.15 / 0.0025), 0);
  pos.set(-10, 0, 3.0);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let sawWallRun = false, peakY = 0;
  for (let i = 0; i < 120; i++) {
    player.update(1 / 60);
    const mv = player.getNetworkState().mv;
    if (isHorizWallRun(mv)) {
      sawWallRun = true;
      peakY = Math.max(peakY, pos.y);
    }
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('ground sprint glancing into wall enters horizontal wall-run', sawWallRun, true);
  check('ground-to-wall-run bounds cleanly off street (y m)', peakY, 0.3, 6);
}

// 4. Diagonal wall-run continuity: no rapid vertical/horizontal state chatter
{
  const wall = box(-60, 0, -20, 60, 90, 0);
  const { player, pos, vel } = makePlayer([wall]);
  mouseMove(Math.round(1.1 / 0.0025), 0);
  pos.set(-15, 25, 0.55);
  vel.set(11, 12.2, -4); // right near the old 1.15 * hSpeed snap boundary
  key('keydown', 'KeyW');
  let switches = 0, prevVert = null;
  for (let i = 0; i < 120; i++) {
    player.update(1 / 60);
    const mv = player.getNetworkState().mv;
    if (mv === MOVE.RUN_UP || isHorizWallRun(mv)) {
      const isV = mv === MOVE.RUN_UP;
      if (prevVert !== null && isV !== prevVert) switches++;
      prevVert = isV;
    }
  }
  key('keyup', 'KeyW');
  check('diagonal wall-run avoids vertical/horizontal snap chatter (switches)', switches, 0, 1);
}

// 5. Wall-aware camera: stays strictly outside the facade and offsets outward during wall-run
{
  const wall = box(-60, 0, -20, 60, 90, 0);
  const { player, camera, pos, vel } = makePlayer([wall]);
  pos.set(0, 0, 8);
  key('keydown', 'KeyW');
  key('keydown', 'ShiftLeft');
  let minCamZ = Infinity, maxCamYLead = -Infinity;
  for (let i = 0; i < 160; i++) {
    player.update(1 / 60);
    if (player.getNetworkState().mv === MOVE.RUN_UP) {
      minCamZ = Math.min(minCamZ, camera.position.z);
      maxCamYLead = Math.max(maxCamYLead, camera.position.y - pos.y);
    }
  }
  key('keyup', 'KeyW');
  key('keyup', 'ShiftLeft');
  check('wall-run camera stays clear of building facade (z > 0.4 m)', minCamZ, 0.4, 20);
  check('vertical wall-sprint camera frames roofline above feet (dy m)', maxCamYLead, 2.0, 10);
}

// 6. Timed Web-Zip Point-Launch: pressing Space on zip roof arrival slingshots high & fast
{
  const roof = box(-12, 0, -60, 12, 36, -38);
  const { player, pos, vel } = makePlayer([roof]);
  pos.set(0, 5, 0);
  key('keydown', 'KeyQ');
  let launched = false, peakSpd = 0, peakVy = 0, sawCallout = false;
  for (let i = 0; i < 200; i++) {
    player.update(1 / 60);
    const ns = player.getNetworkState();
    // Press Space as soon as zip vault starts or within 6 m of roof edge
    const distToEdge = Math.hypot(pos.x, pos.y + 1.3 - 36, pos.z - (-38));
    if (!launched && (ns.mv === MOVE.MANTLE || (ns.zp && distToEdge < 6.0))) {
      key('keydown', 'Space');
      player.update(1 / 60);
      key('keyup', 'Space');
      launched = true;
      peakSpd = vel.length();
      peakVy = vel.y;
      sawCallout = player.jump.getHudInfo().callout === 'Point Launch!';
      break;
    }
  }
  key('keyup', 'KeyQ');
  check('zip point-launch triggered on Space at roof edge', launched, true);
  check('zip point-launch callout shown', sawCallout, true);
  check('zip point-launch speed (m/s)', peakSpd, 26, 48);
  check('zip point-launch upward lift (m/s)', peakVy, 14, 22);
}

// 7. Active Dodge / Parkour Roll: ground evade, hard-landing save, and combat dodge-cancel
{
  // 7a. Ground dodge burst + i-frames
  const { player, pos, vel } = makePlayer([]);
  pos.set(0, 0, 0);
  player.update(1 / 60);
  key('keydown', 'KeyW');
  key('keydown', 'KeyV');
  player.update(1 / 60);
  key('keyup', 'KeyV');
  const dodgeSpeed = Math.hypot(vel.x, vel.z);
  const dodgeState = player.getNetworkState().mv === MOVE.ROLL;
  const hasIframes = player.dodging;
  for (let i = 0; i < 30; i++) player.update(1 / 60);
  key('keyup', 'KeyW');
  check('ground dodge enters MOVE.ROLL', dodgeState, true);
  check('ground dodge bursts speed (m/s)', dodgeSpeed, 16.5, 20);
  check('ground dodge grants evade i-frames', hasIframes, true);
  check('ground dodge ends cleanly after duration', player.dodging, false);

  // 7b. Hard-landing save: straight-down drop with buffered KeyV cancels recover stun into momentum roll
  const drop = makePlayer([]);
  drop.pos.set(0, 42, 0);
  drop.player.update(0);
  let sawRecover = false, sawRoll = false, postLandSpeed = 0;
  for (let i = 0; i < 180; i++) {
    if (drop.pos.y < 3.0 && drop.pos.y > 0.2) key('keydown', 'KeyV');
    drop.player.update(1 / 60);
    const mv = drop.player.getNetworkState().mv;
    if (mv === MOVE.RECOVER) sawRecover = true;
    if (drop.player.grounded && mv === MOVE.ROLL && !sawRoll) {
      sawRoll = true;
      postLandSpeed = Math.hypot(drop.vel.x, drop.vel.z);
    }
  }
  key('keyup', 'KeyV');
  check('buffered dodge saves hard drop from MOVE.RECOVER stun', sawRecover, false);
  check('buffered dodge turns hard drop into MOVE.ROLL', sawRoll, true);
  check('landing-save roll launches forward momentum (m/s)', postLandSpeed, 16.5, 22);

  // 7c. Mid-combat dodge-cancel
  const cbt = makePlayer([]);
  cbt.pos.set(0, 0, 0);
  cbt.player.update(1 / 60);
  key('keydown', 'KeyF');
  cbt.player.update(1 / 60);
  key('keyup', 'KeyF');
  const startedCombat = cbt.player.combat.active;
  for (let i = 0; i < 10; i++) cbt.player.update(1 / 60); // > 0.12 s startup
  key('keydown', 'KeyV');
  cbt.player.update(1 / 60);
  key('keyup', 'KeyV');
  check('combat attack started before dodge-cancel', startedCombat, true);
  check('dodge cancels active combat attack', cbt.player.combat.active, false);
  check('combat dodge-cancel transitions straight into MOVE.ROLL', cbt.player.getNetworkState().mv === MOVE.ROLL, true);
}

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
