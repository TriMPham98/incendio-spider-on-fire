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
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), { addEventListener }, { colliders });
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
    check(`hang ${name}: W swings on, upright again`, g.state().mv !== MOVE.HANG && Math.cos(rig.rotation.x) > 0.5, true);
    key('keyup', 'KeyW'); key('keyup', 'KeyE');
  }
}
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
