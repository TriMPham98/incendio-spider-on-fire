// Headless check that the cathedral's stone is solid: drives the real player.js over it and
// measures how far the body's centre line sinks behind anything drawn.
// Usage: npm run check:cathedral
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dom = { addEventListener };
const context = new Proxy({}, {
  get: (_, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}),
  set: () => true,
});
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: dom, createElement: () => ({ getContext: () => context }) };
const THREE = await import('three');
const { buildCathedral } = await import(process.env.CATHEDRAL ?? '../src/world/city/cathedral.js');
const { createPlayer } = await import('../src/player/player.js');
const { MOVE } = await import('../src/player/hero.js');

const colliders = [new THREE.Box3(new THREE.Vector3(-99, -1, -99), new THREE.Vector3(99, 0.18, 99))];
const scene = new THREE.Scene(), solids = new THREE.Group();
const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const geo = (g) => { const m = new THREE.Mesh(g, material); m.updateMatrixWorld(); solids.add(m); };
const box = (x, y, z, w, h, d) => geo(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z));
const collider = (x, y, z, w, h, d) => {
  const b = new THREE.Box3(new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2));
  colliders.push(b);
  return b;
};
const solid = (...a) => { box(...a); collider(...a); };
function beam(a, b, r, _color, depth) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), d = end.clone().sub(start), l = d.length();
  const g = depth ? new THREE.BoxGeometry(r * 2, l, depth) : new THREE.CylinderGeometry(r, r, l, 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  const mid = start.lerp(end, 0.5);
  geo(g.translate(mid.x, mid.y, mid.z));
}
buildCathedral(scene, { box, inlay: box, solid, geo, beam, collider, pool() {} }, () => 0.5);

const ray = new THREE.Raycaster(), from = new THREE.Vector3(), dir = new THREE.Vector3();
// Distance the chest is behind the first drawn surface met on the way in along `into`.
function buried(pos, into, dy = 0, ahead = 0) {
  dir.set(...into);
  from.copy(pos).addScaledVector(dir, ahead - 3);
  from.y += 1.1 + dy;
  ray.set(from, dir);
  const hit = ray.intersectObject(solids)[0];
  return hit ? Math.max(0, 3 - hit.distance) : 0;
}
const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
function spawn(at, vel) {
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(scene, new THREE.PerspectiveCamera(), dom, { colliders });
  player.object.position.set(...at);
  player.velocity.set(...vel);
  return player;
}

let failed = false;
function report(name, ok, text) { failed ||= !ok; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${text}`); }

// Hold W (north, -z) or S (south) into the stone; W also climbs.
for (const [name, x, y, z, rise, into = -1, limbs = false] of [
  ['tower corner buttress', 15.1, 26, 17.6, 4],
  ['tower front shaft', 11.6, 26, 17.6, 4],
  ['facade pier', 5.6, 13, 16.6, 4],
  ['door jamb', 4.4, 3, 16.2, 0],
  ['side buttress', 15.45, 12, -2.6, 4],
  ['spire', 11.6, 42, 17, 5],
  ['tower corner, nave side', 15.1, 28, 6.2, 0, 1],
  // Up the face between the shafts, over the string courses and bands.
  ['tower face over the low bands', 10.2, 8, 17.6, 4, -1, true],
  ['tower face over the mid bands', 13, 19, 17.6, 4, -1, true],
  ['tower face over the crown bands', 10.2, 33, 17.6, 4, -1, true],
]) {
  const player = spawn([x, y, z], [0, 0, 4 * into]);
  const pos = player.object.position;
  let deepest = 0, limbsDeep = 0, clung = false, top = y;
  key('keydown', into < 0 ? 'KeyW' : 'KeyS');
  for (let i = 0; i < (limbs ? 300 : 150); i++) {
    player.update(1 / 60);
    clung ||= player.getNetworkState().cl;
    top = Math.max(top, pos.y);
    deepest = Math.max(deepest, buried(pos, [0, 0, into]));
    // Hands and feet on the wall, from the knees to the head: a band or window in front of them shows as clipping.
    if (limbs) for (const dy of [-0.6, -0.2, 0.2, 0.5]) limbsDeep = Math.max(limbsDeep, buried(pos, [0, 0, into], dy, 0.38));
  }
  report(name, deepest < 0.05 && top - y >= rise && (!limbs || limbsDeep < 0.06), `sinks ${deepest.toFixed(2)} m${limbs ? `, limbs ${limbsDeep.toFixed(2)} m` : ''}, clung ${clung}, climbed ${(top - y).toFixed(1)} m, ends ${pos.toArray().map((n) => n.toFixed(1))}`);
}

// Up the bell-tower front over its bands, sills and window frames: the body eases out and back in
// without popping, and never stops dead under a lip.
{
  const player = spawn([10.2, 8, 17.4], [0, 0, 0]);
  const pos = player.object.position;
  key('keydown', 'KeyW');
  let prevZ = null, prevY = null, pop = 0, stalls = 0, moving = false;
  for (let i = 0; i < 480; i++) {
    player.update(1 / 60);
    if (!player.getNetworkState().cl) continue;
    if (prevZ !== null) {
      pop = Math.max(pop, Math.abs(pos.z - prevZ) * 60);
      if (moving && pos.y - prevY < 0.01) stalls++;
      moving ||= pos.y - prevY > 0.045; // up to climbing pace after the grab
    }
    prevZ = pos.z;
    prevY = pos.y;
  }
  report('smooth climb up the tower front', pop < 3.5 && stalls === 0, `fastest in or out ${pop.toFixed(2)} m/s, ${stalls} stalled frames, reached y ${pos.y.toFixed(1)}`);
}
// Climbing the flanks, and crawling round the banded, stepped corners of the towers: the hero never loses the stone.
for (const [name, x, y, z, dx, dz, k] of [
  ['up the flank between buttresses', 22, 3, -7, -1, 0, 'KeyW'],
  ['up the other flank', -22, 3, -19, 1, 0, 'KeyW'],
  ['up the stepped gable', 5, 12, -33, 0, 1, 'KeyW'],
  ['right round a tower corner', 11.5, 12, 20, 0, -1, 'KeyD'],
  ['left round a tower corner', -11.5, 12, 20, 0, -1, 'KeyA'],
  ['round a tower corner under the crown', 10, 22, 20, 0, -1, 'KeyD'],
  ['round the corner of the apse', -13, 12, -33, 0, 1, 'KeyA'],
]) {
  const player = spawn([x, y, z], [dx * 6, 3, dz * 6]);
  const look = (movementX) => { for (const fn of listeners.mousemove) fn({ movementX, movementY: 0 }); };
  look(100);
  look((Math.atan2(-dx, -dz) - player.yaw) / (player.yaw / 100));
  key('keydown', 'KeyW');
  let clung = false, air = 0, far = 0;
  const last = player.object.position.clone();
  for (let i = 0; i < 720; i++) {
    player.update(1 / 60);
    const n = player.getNetworkState();
    if (n.cl && !clung) { clung = true; key('keyup', 'KeyW'); key('keydown', k); last.copy(player.object.position); }
    if (!clung) continue;
    if (!n.cl && !n.g && !n.mv && !n.wr) air++;
    far += last.distanceTo(player.object.position);
    last.copy(player.object.position);
  }
  key('keyup', k);
  report(name, clung && air === 0 && far > 12, `${air} frames in the air, went ${far.toFixed(1)} m`);
}
// Drop on the roof pitch: feet should rest on the copper.
for (const x of [1, 4, 7, 10, 13, -5.5]) {
  const player = spawn([x, 36, -10], [0, 0, 0]);
  for (let i = 0; i < 150; i++) player.update(1 / 60);
  const pos = player.object.position;
  const gap = pos.y - (32.64 - 0.6 * Math.abs(pos.x));
  report(`roof at x ${x}`, Math.abs(gap) < 0.35, `feet ${gap.toFixed(2)} m above the copper`);
}
// Walk up the pitch from the west side (D = +x with the default camera).
{
  const player = spawn([-12, 27, -10], [0, 0, 0]);
  for (let i = 0; i < 60; i++) player.update(1 / 60);
  key('keydown', 'KeyD');
  let peak = 0;
  for (let i = 0; i < 180; i++) { player.update(1 / 60); peak = Math.max(peak, player.object.position.y); }
  report('walk up roof', peak > 31.5, `reached y ${peak.toFixed(1)}`);
}
// Climb to the very top of the cathedral bell-tower spire and perch on its finial.
{
  const player = spawn([11.6, 56, 15.0], [0, 0, -4]);
  const pos = player.object.position;
  key('keydown', 'KeyW');
  for (let i = 0; i < 360; i++) player.update(1 / 60);
  const perched = player.getNetworkState().mv === MOVE.PERCH;
  const dist = Math.hypot(pos.x - 11.6, pos.z - 12);
  report('climb cathedral spire to perch', perched && dist < 0.08 && Math.abs(pos.y - 63.14) < 0.05,
    `perched ${perched}, pos ${pos.toArray().map((n) => n.toFixed(2))}`);
  key('keyup', 'KeyW');
}
// Drop slightly off-center onto the cathedral spire tip: must center and perch, never hover beside it.
{
  const player = spawn([11.15, 65, 12.1], [0, 0, 0]);
  const pos = player.object.position;
  for (let i = 0; i < 180; i++) player.update(1 / 60);
  const perched = player.getNetworkState().mv === MOVE.PERCH;
  const dist = Math.hypot(pos.x - 11.6, pos.z - 12);
  report('land off-center on cathedral spire', perched && dist < 0.05 && Math.abs(pos.y - 63.14) < 0.05,
    `perched ${perched}, offset ${dist.toFixed(3)} m, y ${pos.y.toFixed(2)}`);
}
// Zip straight across from the east cathedral spire to the twin west cathedral spire (level height).
{
  const cam = new THREE.PerspectiveCamera();
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(scene, cam, dom, { colliders });
  player.object.position.set(11.6, 63.14, 12);
  // Look west (-X) toward the twin spire at (-11.6, 63.14, 12): mousemove changes yaw (+X moves yaw negative)
  for (const fn of listeners.mousemove ?? []) fn({ movementX: 0, movementY: 0 });
  // Turn camera yaw to +PI/2 so forward (-sin(yaw), 0, -cos(yaw)) = (-1, 0, 0)
  for (const fn of listeners.mousemove ?? []) fn({ movementX: -(Math.PI / 2) / 0.0025, movementY: -0.32 / 0.0025 });
  for (let i = 0; i < 20; i++) player.update(1 / 60);
  key('keydown', 'KeyQ');
  for (let i = 0; i < 5; i++) player.update(1 / 60);
  key('keyup', 'KeyQ');
  for (let i = 0; i < 180; i++) player.update(1 / 60);
  const pos = player.object.position;
  const perched = player.getNetworkState().mv === MOVE.PERCH;
  const dist = Math.hypot(pos.x + 11.6, pos.z - 12);
  report('zip spire-to-spire across cathedral', perched && dist < 0.1 && Math.abs(pos.y - 63.14) < 0.05,
    `perched ${perched}, pos ${pos.toArray().map((n) => n.toFixed(2))}`);
  // Dive off the 63 m cathedral spire in any direction (even south/backwards)
  key('keydown', 'KeyS'); key('keydown', 'Space');
  for (let i = 0; i < 6; i++) player.update(1 / 60);
  key('keyup', 'Space'); key('keyup', 'KeyS');
  report('dive off cathedral spire', player.getNetworkState().jp === 'incendio_leap',
    `jp ${player.getNetworkState().jp}`);
}
// Leap off one spire toward the next and double jump: every hero comes down on its crown, also when the
// aim or the timing is off. Steering back calls it off, and a jump with no spire ahead stays as it was.
const TOWER = [11.6, 63.165, 12], TWIN = [-11.6, 63.165, 12], PIN = [18, 14.17, -10], NEXT = [18, 14.17, -16];
for (const [label, a, b, off, wait, turnBack = false, chars = ['incendio']] of [
  ['tower to twin tower', TOWER, TWIN, 0, 15, false, ['incendio', 'miles', 'gwen', 'noir', 'peter', 'prowler']],
  ['tower to twin tower, 15 deg off', TOWER, TWIN, 0.26, 15],
  ['tower to twin tower, early', TOWER, TWIN, -0.15, 8],
  ['tower to twin tower, late', TOWER, TWIN, 0.1, 32],
  ['buttress to the next', PIN, NEXT, 0, 12, false, ['incendio', 'miles', 'gwen', 'noir', 'peter', 'prowler']],
  ['buttress to the next, 15 deg off', PIN, NEXT, 0.26, 12],
  ['turning back', TOWER, TWIN, 0, 15, true],
]) for (const char of chars) {
  for (const t in listeners) listeners[t].length = 0;
  const player = createPlayer(scene, new THREE.PerspectiveCamera(), dom, { colliders });
  player.setCharacter(char);
  const pos = player.object.position;
  pos.set(...a);
  player.velocity.set(0, 0, 0);
  const yaw = Math.atan2(a[0] - b[0], a[2] - b[2]) + off;
  for (const fn of listeners.mousemove ?? []) fn({ movementX: -yaw / 0.0025, movementY: 0 });
  const run = (n) => { for (let i = 0; i < n; i++) player.update(1 / 60); };
  const tap = () => { key('keydown', 'Space'); run(4); key('keyup', 'Space'); };
  run(40);
  key('keydown', 'KeyW');
  tap(); run(wait - 4); tap();
  if (turnBack) { run(10); key('keyup', 'KeyW'); key('keydown', 'KeyS'); }
  let landed = false;
  for (let i = 0; i < 150 && !landed; i++) { run(1); landed = player.grounded; }
  const miss = Math.hypot(pos.x - b[0], pos.y - b[1], pos.z - b[2]);
  const on = landed && miss < 0.3;
  report(`double jump ${label} (${char})`, on !== turnBack, `landed ${landed}, ${miss.toFixed(2)} m from the crown, pos ${pos.toArray().map((n) => n.toFixed(1))}`);
  key('keyup', 'KeyW'); key('keyup', 'KeyS');
}
// Tap-zip from the cathedral plaza ground straight up to the 63 m church spire and auto-perch.
for (const [label, from, aim] of [
  ['tap-zip from plaza to church spire', [11.6, 0.2, 42], new THREE.Vector3(11.6, 63.14, 12)],
  ['tap-zip from low mid-air to church spire', [11.6, 18, 55], new THREE.Vector3(11.6, 63.14, 12)],
]) {
  for (const t in listeners) listeners[t].length = 0;
  const cam = new THREE.PerspectiveCamera();
  const player = createPlayer(scene, cam, dom, { colliders });
  for (let i = 0; i < 60; i++) { player.object.position.set(...from); player.velocity.set(0, 0, 0); player.update(1 / 60); }
  const dx = aim.x - from[0], dz = aim.z - from[2], dy = aim.y - (from[1] + 1.55);
  const wantYaw = Math.atan2(-dx, -dz), wantPitch = -Math.atan2(dy, Math.hypot(dx, dz));
  for (const fn of listeners.mousemove ?? []) fn({ movementX: -wantYaw / 0.0025, movementY: (wantPitch - 0.32) / 0.0025 });
  player.update(1 / 60);
  key('keydown', 'KeyQ');
  for (let i = 0; i < 5; i++) player.update(1 / 60);
  key('keyup', 'KeyQ');
  for (let i = 0; i < 280; i++) player.update(1 / 60);
  const pos = player.object.position;
  const perched = player.getNetworkState().mv === MOVE.PERCH;
  const dist = pos.distanceTo(aim);
  report(label, perched && dist < 0.12, `perched ${perched}, dist ${dist.toFixed(2)} m, pos ${pos.toArray().map((n) => n.toFixed(1))}`);
}
// Sanctuary rules inside the nave: combat, PvP knockback, and webs are disabled; outside still works.
{
  const player = spawn([0, 1.4, -4], [0, 0, 0]);
  for (let i = 0; i < 10; i++) player.update(1 / 60);
  let sawAttack = false;
  for (const code of ['KeyF', 'KeyR', 'KeyC']) {
    key('keydown', code);
    for (let i = 0; i < 6; i++) { player.update(1 / 60); sawAttack ||= player.combat.active; }
    key('keyup', code);
  }
  report('combat disabled inside nave', !sawAttack, `active ${sawAttack}`);

  // Incoming PvP hit is ignored inside the nave.
  player.velocity.set(0, 0, 0);
  player.onCombatHitReceived({ x: 14, y: 8, z: -12 }, 'miles', false);
  report('pvp hit ignored inside nave', player.velocity.length() < 0.01, `vel ${player.velocity.length().toFixed(2)}`);

  // Web swing and zip are disabled inside the nave (both grounded and airborne).
  player.object.position.set(0, 8, -4);
  player.velocity.set(0, 0, -10);
  let attached = false;
  for (const code of ['KeyE', 'KeyQ']) {
    key('keydown', code);
    for (let i = 0; i < 15; i++) { player.update(1 / 60); attached ||= player.swing.active; }
    key('keyup', code);
  }
  report('webs disabled inside nave', !attached && player.swing.attachCount === 0,
    `active ${attached}, attaches ${player.swing.attachCount}`);

  // Stepping outside onto the plaza restores combat.
  player.object.position.set(0, 0.2, 26);
  player.velocity.set(0, 0, 0);
  for (let i = 0; i < 10; i++) player.update(1 / 60);
  key('keydown', 'KeyF');
  let outsideAttack = false;
  for (let i = 0; i < 6; i++) { player.update(1 / 60); outsideAttack ||= player.combat.active; }
  key('keyup', 'KeyF');
  report('combat restored outside nave', outsideAttack, `active ${outsideAttack}`);
}
{
  let caught = 0;
  // No climbing, wall-running or vaulting on anything inside (pews too), walking, sprinting or jumping at it.
  for (const [dirKey, name] of [['KeyA', 'west'], ['KeyD', 'east'], ['KeyW', 'north'], ['KeyS', 'south']]) {
    for (const extra of [[], ['ShiftLeft'], ['ShiftLeft', 'Space']]) for (const x of [0, 5, 9]) for (const z of [-20, -12, -4, 4]) {
      const p = spawn([x, 1.4, z], [0, 0, 0]);
      let on = null;
      for (const k of [dirKey, ...extra]) key('keydown', k);
      for (let i = 0; i < 240; i++) {
        if (extra.includes('Space') && i % 40 === 0) { key('keyup', 'Space'); key('keydown', 'Space'); }
        p.update(1 / 60);
        const s = p.getNetworkState(), at = p.object.position;
        if ((s.cl || [MOVE.RUN_LEFT, MOVE.RUN_RIGHT, MOVE.RUN_UP, MOVE.VAULT, MOVE.MANTLE].includes(s.mv)) && at.z < 15) on ??= at.toArray().map((n) => n.toFixed(1));
      }
      for (const k of [dirKey, ...extra]) key('keyup', k);
      if (on) caught++, report(`no climbing inside, heading ${name} ${extra} from ${x}, ${z}`, false, `on the wall at ${on}`);
    }
  }
  // The double jump still works inside, but throws no webs at the walls.
  for (const [where, x, y, z, webs] of [['inside nave', 0, 1.4, -4, false], ['by the aisle', 8, 1.4, -14, false], ['between the towers outside', 0, 24, 20, true]]) {
    const p = spawn([x, y, z], [0, 0, 0]);
    let jumps = 0, env = [];
    for (let i = 0; i < 90; i++) {
      if (i === 20 || i === 45) key('keydown', 'Space');
      if (i === 24 || i === 49) key('keyup', 'Space');
      p.update(1 / 60);
      const s = p.getNetworkState();
      if (s.jq) jumps = Math.max(jumps, s.jq);
      if (s.je) env.push(s.je);
    }
    const web = env.some((k) => k !== 'g');
    report(`double jump ${where}`, jumps >= (webs ? 1 : 2) && web === webs, `${jumps} jumps, webs ${web}`);
  }

  // Crawling in round the door from outside lets go at the threshold.
  const p = spawn([4.4, 5, 16.2], [0, 0, -4]);
  key('keydown', 'KeyW');
  for (let i = 0; i < 60; i++) p.update(1 / 60);
  const before = p.getNetworkState().cl;
  p.object.position.set(0, 6, 13);
  p.update(1 / 60);
  report('climb lets go on the way in', before && !p.getNetworkState().cl, `clung outside ${before}, inside ${p.getNetworkState().cl}`);
  key('keyup', 'KeyW');
  report('climbing and vaulting disabled inside nave', caught === 0, `${caught} runs climbed or vaulted`);
}
const { PEW_ROWS } = await import('../src/world/config.js');
for (const side of [-1, 1]) {
  let seated = 0, stood = 0;
  for (const z of PEW_ROWS) {
    const p = spawn([side * 1.7, 1.38, z], [0, 0, 0]);
    p.update(1 / 60);
    if (!p.canReflect) continue;
    key('keydown', 'KeyB');
    key('keyup', 'KeyB');
    for (let i = 0; i < 90; i++) p.update(1 / 60);
    const state = p.getNetworkState();
    if (state.mv === MOVE.REFLECT && state.g && Math.cos(state.f) < -.99 &&
        Math.abs(state.z - z + .96) < .01 && Math.abs(state.x - side * 3.1) < .01) seated++;
    key('keydown', side < 0 ? 'KeyB' : 'KeyW');
    p.update(1 / 60);
    if (!p.reflecting && p.getNetworkState().mv !== MOVE.REFLECT) stood++;
  }
  report('pew bank ' + side, seated === PEW_ROWS.length && stood === seated, seated + ' sat, ' + stood + ' stood');
}
{
  const p = spawn([0, 1.38, 0], [0, 0, 0]);
  p.update(1 / 60);
  key('keydown', 'KeyB');
  for (let i = 0; i < 50; i++) p.update(1 / 30);
  report('centre aisle', p.getNetworkState().mv === MOVE.REFLECT, 'seated from the runner');
  p.respawn();
  report('respawn', !p.reflecting && !p.canReflect, 'left pew');
}
for (const at of [[0, 1.38, -21], [5, 4, 8], [5, 1.38, 12]]) {
  const p = spawn(at, [0, 0, 0]);
  p.update(1 / 60);
  key('keydown', 'KeyB');
  report('no seat at ' + at, !p.canReflect && !p.reflecting, 'prompt hidden');
}
process.exit(failed ? 1 : 0);
