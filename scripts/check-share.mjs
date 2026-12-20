// Headless check for shared perches in multiplayer: a perch another hero holds offers the next hero
// an alternate beside it, up to a cap. Usage: npm run check:share
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: null };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');
const { MOVE } = await import('../src/player/hero.js');

const key = (type, code) => { for (const fn of listeners[type] ?? []) fn({ code, preventDefault() {} }); };
const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function start(colliders, p, others) {
  for (const t in listeners) listeners[t].length = 0;
  const dom = { addEventListener };
  globalThis.document.pointerLockElement = dom;
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders, crowd: () => others });
  player.object.position.set(...p);
  const run = (time) => { for (let i = 0; i < time * 60; i++) player.update(1 / 60); };
  return { player, pos: player.object.position, run, state: () => player.getNetworkState() };
}

let failed = 0;
function check(name, value, want) {
  const ok = Array.isArray(want) ? value >= want[0] && value <= want[1] : value === want;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${typeof value === 'number' ? +value.toFixed(3) : value} (want ${Array.isArray(want) ? want.join(' to ') : want})`);
}
const perched = (g) => g.state().mv === MOVE.PERCH;
const idleBy = (colliders, p, others) => {
  const g = start(colliders, p, others);
  key('keydown', 'KeyW'); g.run(0.03); key('keyup', 'KeyW');
  g.run(4);
  return g;
};

const roof = [box(-20, 0, 0, 20, 60, 40)];
{
  const g = idleBy(roof, [0, 60, 0.8], [V(0, 60, 0.2)]);
  check('edge spot taken: perched beside it', perched(g), true);
  check('edge spot taken: one spacing along the edge (m)', Math.abs(g.pos.x), [0.8, 0.9]);
  check('edge spot taken: on the edge (m)', g.pos.z, [0.15, 0.25]);
}
{
  const g = idleBy(roof, [0, 60, 0.8], [V(0, 60, 0.2), V(0.85, 60, 0.2), V(-0.85, 60, 0.2)]);
  check('edge spot and both alternates taken: no perch', perched(g), false);
}
{
  const g = idleBy(roof, [19.2, 60, 0.6], [V(19.8, 60, 0.2)]);
  check('corner taken: perched on the edge instead', perched(g), true);
  check('corner taken: clear of the hero on it (m)', Math.hypot(g.pos.x - 19.8, g.pos.z - 0.2), [0.8, 3]);
}

// a spire on a roof: two-metre steps tapering to a crown at perchY
const roofY = 60, spireH = 12, steps = 6, stepH = spireH / steps;
const perchY = roofY + spireH + 0.46;
const spire = { x: 0, y: perchY, z: 0, radius: 0.30, tipBox: null };
const spireBoxes = [box(-20, 0, -20, 20, roofY, 20)];
for (let i = 0; i < steps; i++) {
  const t = (i + 0.5) / steps, sw = Math.max(0.4, 2 * (0.45 + (0.16 - 0.45) * t));
  const sy = roofY + i * stepH, sh = i === steps - 1 ? perchY - sy : stepH;
  const b = box(-sw / 2, sy, -sw / 2, sw / 2, sy + sh, sw / 2);
  b.spire = spire;
  if (i === steps - 1) { b.spireTip = true; spire.tipBox = b; }
  spireBoxes.push(b);
}
const hanging = (g) => g.state().mv === MOVE.POST;
{
  const g = start(spireBoxes, [0.05, perchY + 2.5, 0.1], []);
  g.run(2);
  check('free crown: perched on it', perched(g) && Math.hypot(g.pos.x, g.pos.z) < 0.05, true);
}
{
  const others = [V(0, perchY, 0)];
  const g = start(spireBoxes, [0.05, perchY + 2.5, 0.1], others);
  g.run(2);
  check('crown taken: hanging off the shaft', hanging(g), true);
  check("crown taken: under the crown (m)", perchY - g.pos.y, [2.7, 2.9]);
  check('crown taken: beside the shaft (m)', Math.hypot(g.pos.x, g.pos.z), [0.4, 0.55]);
  const x = g.pos.x, z = g.pos.z;
  g.run(3);
  check('crown taken: holds still (m)', Math.hypot(g.pos.x - x, g.pos.z - z), [0, 0.001]);
  key('keydown', 'KeyW'); g.run(1); key('keyup', 'KeyW'); g.run(0.5);
  check('forward under the hero on the crown: still hanging', hanging(g), true);
  others.length = 0; // they leave
  key('keydown', 'KeyW'); g.run(0.1); key('keyup', 'KeyW'); g.run(1.5);
  check('forward once the crown is free: perched on it', perched(g) && Math.hypot(g.pos.x, g.pos.z) < 0.05, true);
}
{
  const g = start(spireBoxes, [0.05, perchY + 2.5, 0.1], [V(0, perchY, 0)]);
  g.run(2);
  key('keydown', 'Space'); g.run(0.1); key('keyup', 'Space'); g.run(0.4);
  check('Space while hanging: kicks off the spire', !hanging(g) && Math.hypot(g.pos.x, g.pos.z) > 2, true);
}
{
  const g = start(spireBoxes, [0.05, perchY + 2.5, 0.1], [V(0, perchY, 0), V(0.5, perchY - 2.8, 0), V(-0.5, perchY - 2.8, 0)]);
  g.run(2);
  check('crown and both alternates taken: off the spire', g.pos.y < perchY - 3, true);
}
// zipping to a crown someone holds ends hanging off the shaft below them, whichever way the zip comes in
{
  const crown = [V(0, perchY, 0)];
  const look = (pitch) => { for (const fn of listeners.mousemove ?? []) fn({ movementX: 0, movementY: (pitch - 0.32) / 0.0025 }); };
  const up = start(spireBoxes, [0, 60, 14], crown);
  up.run(0.2); look(-0.65); up.run(0.2);
  key('keydown', 'KeyQ'); up.run(2.5); key('keyup', 'KeyQ'); up.run(0.5);
  check('zip up to a taken crown: hanging off the shaft', hanging(up), true);

  const tall = [...spireBoxes, box(-20, 0, 22, 20, 95, 40)];
  const down = start(tall, [0, 95, 22.3], crown);
  down.run(0.2); look(0.82); down.run(0.2);
  key('keydown', 'KeyQ'); down.run(0.08); key('keyup', 'KeyQ'); down.run(2.5);
  check('tap-zip down to a taken crown: hanging off the shaft', hanging(down), true);

  const fast = start(spireBoxes, [-6, 65, 45], crown);
  for (let i = 0; i < 60; i++) { fast.pos.set(-6, 65, 45); fast.player.velocity.set(0, 0, 0); fast.player.update(1 / 60); }
  fast.player.velocity.set(28, 2, -6);
  const dx = -fast.pos.x, dz = -fast.pos.z, dy = perchY - (fast.pos.y + 1.55);
  for (const fn of listeners.mousemove ?? []) fn({ movementX: -Math.atan2(-dx, -dz) / 0.0025, movementY: (-Math.atan2(dy, Math.hypot(dx, dz)) - 0.32) / 0.0025 });
  fast.player.update(1 / 60);
  key('keydown', 'KeyQ'); fast.run(0.08); key('keyup', 'KeyQ'); fast.run(3);
  check('tap-zip mid-swing to a taken crown: hanging off the shaft', hanging(fast), true);
}
if (failed) {
  console.log(`${failed} check(s) failed`);
  process.exit(1);
}
