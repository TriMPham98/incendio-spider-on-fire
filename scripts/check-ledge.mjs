// Headless regression check for ledge perches, the dive off them and the upside-down hang:
// drives the real player.js through its keyboard input.
// Usage: npm run check:ledge
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: null };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { MOVE } = await import('../src/player/hero.js');
const { readLedge } = await import('../src/player/ledge.js');
const { createColliderGrid } = await import('../src/world/colliderGrid.js');

const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));

// A roof whose edge is the plane z = 0; forward (W) is -Z, out over the drop.
function roof(top, { parapet = 0 } = {}) {
  const list = [box(-20, 0, 0, 20, top, 40)];
  if (parapet) list.push(box(-20, top, 0, 20, top + parapet, 0.4));
  return list;
}

function start(colliders, p) {
  for (const t in listeners) listeners[t].length = 0;
  const dom = { addEventListener };
  globalThis.document.pointerLockElement = dom;
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders });
  player.object.position.set(...p);
  const run = (time, each) => { for (let i = 0; i < time * 60; i++) { player.update(1 / 60); each?.(player); } };
  return { player, pos: player.object.position, vel: player.velocity, run, state: () => player.getNetworkState() };
}

let failed = 0;
function check(name, value, want) {
  const ok = Array.isArray(want) ? value >= want[0] && value <= want[1] : value === want;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${typeof value === 'number' ? +value.toFixed(3) : value} (want ${Array.isArray(want) ? want.join(' to ') : want})`);
}
const perched = (g) => g.state().mv === MOVE.PERCH;

{
  const g = start(roof(60), [0, 60, 10]);
  g.run(0.5);
  key('keydown', 'KeyI'); key('keyup', 'KeyI');
  g.run(0.3);
  check('inspection on', g.player.inspecting, true);
  key('keydown', 'KeyI'); key('keyup', 'KeyI');
  check('inspection off', g.player.inspecting, false);
  key('keydown', 'KeyV'); key('keyup', 'KeyV');
  g.run(0.5);
  key('keydown', 'KeyF'); g.run(0.05); key('keyup', 'KeyF');
  check('dodge to heavy counter', g.state().at, 'incendio_heavy');
}
{ // standing still by an edge
  const g = start(roof(60), [0, 60, 0.8]);
  key('keydown', 'KeyW'); g.run(0.03); key('keyup', 'KeyW'); // face the edge
  g.run(3.5);
  check('idle near an edge: perched', perched(g), true);
  check('idle near an edge: distance to it (m)', g.pos.z, [0.15, 0.25]);
  const z = g.pos.z;
  g.run(5);
  check('perch stays in its resting pose', g.state().mu, 0);
  check('perch holds still (m)', Math.abs(g.pos.z - z), [0, 0.001]);
  key('keydown', 'KeyS'); g.run(0.5); key('keyup', 'KeyS');
  check('walking back leaves the perch: on the roof', perched(g) || !g.player.grounded || g.pos.z < 1, false);
}
{ // where the rig puts toes, fingers and cloth: the faces of the ledge, along the way out (-Z)
  const at = (colliders, y, z, yaw = Math.PI) => readLedge(createColliderGrid(colliders), new THREE.Vector3(0, y, z), yaw, { dir: new THREE.Vector3() });
  const thin = at(roof(60, { parapet: 1.25 }), 61.25, 0.2);
  check('parapet: front face (m ahead)', thin.front + 0.2, [0.199, 0.201]);
  check('parapet: back face (m behind)', -0.2 - thin.back, [0.199, 0.201]);
  const flat = at(roof(60), 60, 0.2);
  check('plain roof: front face (m ahead)', flat.front + 0.2, [0.199, 0.201]);
  check('plain roof: back face is the far side of the roof (m)', flat.back, [-40.1, -39.9]);
  check('not quite square to the edge: still found', at(roof(60), 60, 0.3, Math.PI + 0.4).front + 0.3, [0.299, 0.301]);
}
{ // a corner of the building: take it, and look out diagonally
  const tower = [box(-20, 0, 0, 20, 60, 40)];
  const g = start(tower, [19.2, 60, 0.6]);
  key('keydown', 'KeyW'); g.run(0.03); key('keyup', 'KeyW');
  g.run(4);
  check('near a corner: perched', perched(g), true);
  check('near a corner: on it, x (m)', g.pos.x, [19.77, 19.83]);
  check('near a corner: on it, z (m)', g.pos.z, [0.17, 0.23]);
  check('near a corner: looking out diagonally', Math.sin(g.player.facing) * Math.SQRT1_2 - Math.cos(g.player.facing) * Math.SQRT1_2, [0.99, 1.001]);
  const l = readLedge(createColliderGrid(tower), g.pos, g.player.facing, { dir: new THREE.Vector3() });
  check('near a corner: the rig finds its tip (m ahead)', l.corner && l.front - g.pos.dot(l.dir), [0.26, 0.31]);
  key('keydown', 'Space'); g.run(0.1); key('keyup', 'Space'); g.run(0.5);
  check('near a corner: dives out past both walls', g.pos.x > 21 && g.pos.z < -1, true);
  const p = start([...tower, box(-20, 60, 0, 20, 61.25, 0.4), box(19.6, 60, 0, 20, 61.25, 40)], [19, 60, 3]);
  key('keydown', 'KeyW'); p.run(2); key('keyup', 'KeyW'); p.run(0.5);
  check('running into a parapet by a corner: perched', perched(p), true);
  check('running into a parapet by a corner: on it (m)', Math.hypot(p.pos.x - 19.8, p.pos.z - 0.2), [0, 0.03]);
}
{ // not a drop, or a wall in the way
  const low = start(roof(3), [0, 3, 0.5]); low.run(4);
  check('no perch on a 3 m ledge', perched(low), false);
  const alley = start([...roof(60), box(-20, 0, -2.5, 20, 90, -1)], [0, 60, 0.5]); alley.run(4);
  check('no perch facing a wall', perched(alley), false);
  const mid = start(roof(60), [0, 60, 15]); mid.run(4);
  check('no perch in the middle of a roof', perched(mid), false);
}
{ // run into a parapet with W held throughout, then dive
  const g = start(roof(80, { parapet: 1.25 }), [0, 80, 4]);
  key('keydown', 'KeyW'); g.run(2);
  check('running into a parapet: perched on it', perched(g), true);
  check('running into a parapet: height (m)', g.pos.y, [81.24, 81.26]);
  key('keydown', 'Space'); g.run(0.1); key('keyup', 'Space');
  check('Space dives', g.state().jp, 'incendio_leap');
  g.run(0.9);
  check('dive: out from the building after 1 s (m)', -g.pos.z, [6, 14]);
  g.run(0.8);
  check('dive: done before the street', g.pos.y > 20 && !g.state().jp, true);
  key('keyup', 'KeyW');
}
{ // a web fired head down, mid-dive: the body unwinds instead of snapping upright
  const g = start([...roof(80, { parapet: 1.25 }), box(-20, 0, -80, 20, 120, -50)], [0, 80, 4]);
  const rig = g.player.object.children[0];
  key('keydown', 'KeyW'); g.run(2); key('keyup', 'KeyW');
  key('keydown', 'Space'); g.run(0.1); key('keyup', 'Space'); g.run(0.9);
  check('mid-dive: head down', Math.cos(rig.rotation.x), [-1, 0.2]);
  let was = rig.rotation.x, turn = 0;
  key('keydown', 'KeyE');
  g.run(1, () => { const d = rig.rotation.x - was; was = rig.rotation.x; turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(d), Math.cos(d)))); });
  check('web mid-dive: swinging', g.state().sw, true);
  check('web mid-dive: hardest turn in a frame (rad)', turn, [0, 0.6]);
  key('keyup', 'KeyE');
}
{ // too low to dive: an ordinary jump
  const g = start(roof(15), [0, 15, 0.4]); g.run(4);
  check('low perch', perched(g), true);
  key('keydown', 'Space'); g.run(0.1); key('keyup', 'Space');
  check('Space on a low perch is a normal jump', g.state().jp, 'incendio_spring');
}
{ // swing, brake with S, hang beside the building the web is stuck to
  const tower = box(-12, 0, -60, 12, 80, -30);
  for (const [name, p, v] of [['from a standstill', [0, 45, 5], [0, 0, 0]], ['from 25 m/s past the tower', [14, 45, 5], [0, 0, -25]]]) {
    const g = start([tower], p);
    g.player.update(0); g.vel.set(...v);
    key('keydown', 'KeyE'); g.run(0.2); key('keydown', 'KeyS');
    let t = 0, at = null;
    g.run(9, () => { t += 1 / 60; if (at === null && g.state().mv === MOVE.HANG) at = t; });
    check(`hang ${name}: upside down after (s)`, at ?? -1, [1, 8]);
    key('keyup', 'KeyS');
    const a = g.pos.clone(); g.run(3);
    check(`hang ${name}: stays with S let go`, g.state().mv === MOVE.HANG && !g.state().cl, true);
    check(`hang ${name}: drift over 3 s (m)`, g.pos.distanceTo(a), [0, 1.5]);
    const rig = g.player.object.children[0];
    check(`hang ${name}: head below the feet`, Math.cos(rig.rotation.x), [-1, -0.95]);
    key('keydown', 'KeyW'); g.run(1);
    check(`hang ${name}: W swings on, upright again`, g.state().mv !== MOVE.HANG && Math.cos(g.player.object.children[0].rotation.x) > 0.5, true);
    key('keyup', 'KeyW'); key('keyup', 'KeyE');
  }
}
{ // skyscraper rooftop spire: solid shaft, climb to tip, perch, readLedge, dive off, step off, zip up & down
  function roofWithSpire(roofY, spireH = 12) {
    const list = [box(-15, 0, -15, 15, roofY, 15)];
    const steps = Math.max(4, Math.round(spireH / 2));
    const stepH = spireH / steps;
    const perchY = roofY + spireH + 0.46;
    const spireInfo = { x: 0, y: perchY, z: 0, radius: 0.30, tipBox: null };
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sw = Math.max(0.40, 2 * (0.45 + (0.16 - 0.45) * t));
      const sy = roofY + i * stepH;
      const sh = i === steps - 1 ? perchY - sy : stepH;
      const b = box(-sw / 2, sy, -sw / 2, sw / 2, sy + sh, sw / 2);
      b.spire = spireInfo;
      if (i === steps - 1) { b.spireTip = true; spireInfo.tipBox = b; }
      list.push(b);
    }
    return { list, perchY };
  }
  const { list, perchY } = roofWithSpire(60, 12);

  // 1) Walking into the spire shaft stops outside it (no clipping), then climbs straight up to a perch
  const g = start(list, [0.22, 60, 3]);
  key('keydown', 'KeyW');
  g.run(0.5);
  check('spire shaft blocks clipping (m from axis)', Math.hypot(g.pos.x, g.pos.z), [0.55, 2.5]);
  g.run(5.5);
  check('climb skyscraper spire to perch', perched(g), true);
  check('skyscraper spire perch centered (m)', Math.hypot(g.pos.x, g.pos.z), [0, 0.05]);
  check('skyscraper spire perch height (m)', g.pos.y, [perchY - 0.05, perchY + 0.05]);
  key('keyup', 'KeyW');

  // 2) readLedge recognizes the spire tip
  const sl = readLedge(createColliderGrid(list), g.pos, g.player.facing, { dir: new THREE.Vector3() });
  check('readLedge flags spire', sl.spire, true);
  check('readLedge spire radius', sl.spireR, [0.29, 0.31]);

  // 3) Space on a skyscraper spire over a wide roof springs cleanly; over a tall narrow pinnacle it swan-dives
  key('keydown', 'Space'); g.run(0.1); key('keyup', 'Space');
  check('Space on spire above wide roof springs', g.state().jp, 'incendio_spring');
  const tallNeedle = roofWithSpire(60, 12);
  tallNeedle.list[0] = box(-4, 0, -4, 4, 60, 4); // narrow tower: 72m drop all around
  const gDive = start(tallNeedle.list, [0, tallNeedle.perchY, 0]);
  gDive.run(0.5);
  key('keydown', 'KeyS'); key('keydown', 'Space'); gDive.run(0.1); key('keyup', 'Space'); key('keyup', 'KeyS');
  check('Space on spire over drop dives off', gDive.state().jp, 'incendio_leap');

  // 4) Stepping off a spire perch with W leaves cleanly without re-snapping
  const s2 = start(list, [0, perchY, 0]);
  s2.run(0.5);
  check('standing on spire tip auto-perches', perched(s2), true);
  key('keydown', 'KeyW'); s2.run(0.6); key('keyup', 'KeyW');
  check('WASD leaves spire perch cleanly', !perched(s2) && !s2.player.grounded, true);

  // Falling onto the tip off-centre: the body gets ready and the feet arrive over the crown, not beside it
  const drop = start(list, [0.3, perchY + 6, -0.35]);
  let ready = false, touch = null;
  drop.run(2, () => {
    ready ||= drop.state().mv === MOVE.ALIGHT;
    if (touch === null && drop.player.grounded) touch = Math.hypot(drop.pos.x, drop.pos.z);
  });
  check('fall onto spire: prepares to land', ready, true);
  check('fall onto spire: off-centre at touchdown (m)', touch ?? 9, [0, 0.08]);
  check('fall onto spire: perched', perched(drop), true);

  // 5) Zip UP to spire from roof edge below
  const zUp = start(list, [0, 60, 14]);
  zUp.run(0.2);
  // Look up toward spire tip (0, 72.46, 0) from (0, 61.55, 14): negative pitch looks up
  for (const fn of listeners.mousemove ?? []) fn({ movementX: 0, movementY: (-0.65 - 0.32) / 0.0025 });
  zUp.run(0.2);
  key('keydown', 'KeyQ'); zUp.run(2.5); key('keyup', 'KeyQ'); zUp.run(0.5);
  check('zip up to skyscraper spire perches', perched(zUp), true);
  check('zip up to skyscraper spire centered (m)', Math.hypot(zUp.pos.x, zUp.pos.z), [0, 0.08]);

  // 6) Zip DOWN to spire from taller tower edge (tap Q briefly, auto-perches!)
  const tall = [...list, box(-15, 0, 22, 15, 95, 40)];
  const zDn = start(tall, [0, 95, 22.3]);
  zDn.run(0.2);
  // Look down toward spire tip (0, 72.46, 0) from (0, 96.55, 22.3): positive pitch looks down
  for (const fn of listeners.mousemove ?? []) fn({ movementX: 0, movementY: (0.82 - 0.32) / 0.0025 });
  zDn.run(0.2);
  key('keydown', 'KeyQ'); zDn.run(0.08); key('keyup', 'KeyQ'); zDn.run(2.5);
  check('tap-zip down to skyscraper spire auto-perches', perched(zDn), true);
  check('tap-zip down to skyscraper spire centered (m)', Math.hypot(zDn.pos.x, zDn.pos.z), [0, 0.08]);

  // 7) Tap-zip UP to spire while swinging sideways at 28 m/s from 45 m away: auto-perches!
  const zFast = start(list, [-6, 65, 45]);
  for (let i = 0; i < 60; i++) { zFast.pos.set(-6, 65, 45); zFast.vel.set(0, 0, 0); zFast.player.update(1 / 60); }
  zFast.vel.set(28, 2, -6);
  const dxF = 0 - zFast.pos.x, dzF = 0 - zFast.pos.z, dyF = perchY - (zFast.pos.y + 1.55);
  const wantYaw = Math.atan2(-dxF, -dzF), wantPitch = -Math.atan2(dyF, Math.hypot(dxF, dzF));
  for (const fn of listeners.mousemove ?? []) fn({ movementX: -wantYaw / 0.0025, movementY: (wantPitch - 0.32) / 0.0025 });
  zFast.player.update(1 / 60);
  key('keydown', 'KeyQ'); zFast.run(0.08); key('keyup', 'KeyQ'); zFast.run(3.0);
  check('tap-zip mid-swing to spire auto-perches', perched(zFast), true);
  check('tap-zip mid-swing to spire centered (m)', Math.hypot(zFast.pos.x, zFast.pos.z), [0, 0.08]);

  // 8) Tap-zip UP from right beside the spire base (Screenshot 1 distance!)
  const zClose = start(list, [0, 60, 2.0]);
  zClose.run(0.1);
  for (const fn of listeners.mousemove ?? []) fn({ movementX: 0, movementY: (-1.1 - 0.32) / 0.0025 });
  zClose.run(0.1);
  key('keydown', 'KeyQ'); zClose.run(0.08); key('keyup', 'KeyQ'); zClose.run(2.0);
  check('tap-zip from spire base auto-perches', perched(zClose), true);
  check('tap-zip from spire base centered (m)', Math.hypot(zClose.pos.x, zClose.pos.z), [0, 0.08]);
}
{ // X: over the edge and upside down on a web
  const tap = (code) => { key('keydown', code); key('keyup', code); };
  const hold = (g, code, time) => { key('keydown', code); g.run(time); key('keyup', code); };
  const hung = (g) => g.state().mv === MOVE.HANG && Boolean(g.player.swing.line);
  const reach = (colliders, x = 0, y = 60) => {
    const g = start(colliders, [x, y, 0.8]);
    key('keydown', 'KeyW'); g.run(0.03); key('keyup', 'KeyW');
    g.run(3.5);
    return g;
  };
  const balcony = box(-2.5, 20, 0, 2.5, 20.14, 1.5);
  for (const [name, colliders, y] of [
    ['roof', roof(60), 60], ['parapet', [box(-20, 0, 0, 20, 60, 0.4)], 60],
    ['fire escape', [balcony, box(-20, 0, 1.5, 20, 60, 40)], 20.14], ['lowest fire escape', [box(-2.5, 6, 0, 2.5, 6.14, 1.5)], 6.14],
  ]) {
    const g = reach(colliders, 0, y);
    check(`${name}: on the edge first`, perched(g), true);
    let fastest = 0;
    const last = g.pos.clone();
    tap('KeyX');
    g.run(3, () => { fastest = Math.max(fastest, g.pos.distanceTo(last) * 60); last.copy(g.pos); });
    check(`${name}: X hangs upside down on a web`, hung(g), true);
    check(`${name}: dives without a snap (m/s)`, fastest, [2, 14]);
    check(`${name}: clear of the wall (m)`, g.pos.z, [-1.1, -0.4]);
    check(`${name}: below the edge, above the street (m)`, y - g.pos.y, [3.4, Math.min(4.6, y - 0.5)]);
    check(`${name}: chest to the city`, Math.abs(Math.sin(g.player.facing)) + Math.abs(Math.cos(g.player.facing) - 1), [0, 0.02]);
    const at = g.pos.y;
    hold(g, 'KeyS', 1);
    check(`${name}: S lets out line (m)`, at - g.pos.y, y > 10 ? [3.5, 4.5] : [0, 1]);
    hold(g, 'KeyS', 12);
    check(`${name}: never into the street (m)`, g.pos.y, [0.5, 60]);
    tap('KeyX'); g.run(4);
    check(`${name}: X climbs all the way back`, perched(g) && Math.abs(g.pos.y - y) < 0.01, true);
    tap('KeyX'); g.run(1.5); hold(g, 'KeyW', 1); g.run(1.5);
    check(`${name}: W climbs back`, perched(g), true);
    if (y > 10) {
      tap('KeyX'); g.run(1.5); tap('Space'); g.run(0.5);
      check(`${name}: Space leaps out over the city`, !g.player.swing.active && g.pos.z < -4, true);
    }
  }
  const sign = reach([...roof(60), box(-3, 57, -1, 3, 59, 0)]);
  tap('KeyX'); sign.run(1);
  check('a sign just below: stays on the roof', !sign.player.swing.active && sign.pos.y === 60, true);
  const under = reach([...roof(60), box(-3, 40, -1, 3, 42, 0)]);
  tap('KeyX'); under.run(1.5); hold(under, 'KeyS', 8);
  check('stops above a sign further down (m)', under.pos.y, [42.4, 44]);
  const hit = reach(roof(60));
  tap('KeyX'); hit.run(1.5); hit.player.onCombatHitReceived({ x: 0, y: 2, z: 6 }, 'miles'); hit.run(0.1);
  check('a hit knocks him off the line', hit.player.swing.active, false);
  const web = reach([...roof(60), box(-20, 0, -60, 20, 110, -40)]);
  tap('KeyX'); web.run(1.5);
  for (const fn of listeners.mousemove ?? []) fn({ movementX: web.player.yaw / 0.0025, movementY: 0 }); // look back out
  web.run(0.2);
  key('keydown', 'KeyE'); web.run(1);
  check('a new web swings straight off', web.player.swing.active && !web.player.swing.line, true);
  check('and away from the wall (m)', web.pos.z, [-40, -0.6]);
  key('keyup', 'KeyE');
}
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
