// Headless check for LMB on the ground (tap = melee, hold = hop into a swing) and quick clicks in
// the air: drives the real player.js through mouse events.
// Usage: npm run check:click
const listeners = {};
const addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
globalThis.window = { addEventListener };
globalThis.document = { addEventListener, pointerLockElement: null };
const THREE = await import('three');
const { createPlayer } = await import('../src/player/player.js');

const mouse = (type) => { for (const fn of listeners[type] ?? []) fn({ button: 0, preventDefault() {} }); };
const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
const roof = box(-20, 0, -10, 20, 30, 20);
const tower = box(-12, 0, -60, 12, 90, -40);

function start(colliders, y) {
  for (const t in listeners) listeners[t].length = 0;
  const dom = { addEventListener };
  globalThis.document.pointerLockElement = dom;
  const player = createPlayer(new THREE.Scene(), new THREE.PerspectiveCamera(), dom, { colliders });
  player.object.position.set(0, y, 5);
  const g = { player, swing: player.swing, top: -Infinity, attack: null, latches: 0 };
  g.run = (frames, fps = 60) => {
    for (let i = 0; i < frames; i++) {
      player.update(1 / fps);
      g.top = Math.max(g.top, player.object.position.y);
      g.attack ??= player.getNetworkState().at ?? null;
    }
  };
  return g;
}

let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
}
const info = (g) => `attack ${g.attack}, rose ${(g.top - 30).toFixed(2)} m, webs ${g.swing.attachCount}, caught ${g.swing.latchCount}`;

for (const fps of [30, 60, 144]) {
  for (const ms of [0, 70, 110]) {
    const g = start([roof, tower], 30);
    g.run(fps, fps); g.top = -Infinity;
    mouse('mousedown'); g.run(Math.floor(ms / 1000 * fps), fps); mouse('mouseup'); g.run(fps, fps);
    check(`${ms} ms tap at ${fps} fps: one punch, no hop, no web`, g.attack && g.top < 30.05 && g.swing.attachCount === 0, info(g));
  }
  for (const ms of [200, 260, 400]) {
    const g = start([roof, tower], 30);
    g.run(fps, fps);
    mouse('mousedown'); g.run(Math.ceil(ms / 1000 * fps), fps); mouse('mouseup'); g.run(fps, fps);
    check(`${ms} ms press at ${fps} fps: hops and the web catches, no punch`, !g.attack && g.swing.attachCount === 1 && g.swing.latchCount === 1 && !g.swing.active, info(g));
  }
  for (let n = 1; n <= fps * 0.3; n++) { // whatever the length, a click is either a punch or a web
    const g = start([roof, tower], 30);
    g.run(fps, fps);
    mouse('mousedown'); g.run(n, fps); mouse('mouseup'); g.run(fps, fps);
    if (Boolean(g.attack) === (g.swing.latchCount === 1)) check(`${n} frame press at ${fps} fps does exactly one thing`, false, info(g));
  }
}
{
  const g = start([roof, tower], 30);
  g.run(60);
  mouse('mousedown'); g.run(45); // a standing start pendulums back onto the roof soon after
  check('hold: swinging', g.swing.active && g.swing.latched, info(g));
  mouse('mouseup'); g.run(2);
  check('hold: letting go lets go', !g.swing.active, info(g));
}
{
  const g = start([roof], 30);
  g.run(60); g.top = -Infinity;
  mouse('mousedown'); g.run(60); mouse('mouseup'); g.run(30);
  check('hold with nothing to grab: stays put', !g.attack && g.top < 30.05 && g.swing.attachCount === 0, info(g));
}
{
  const g = start([tower], 50);
  g.run(3);
  mouse('mousedown'); mouse('mouseup'); g.run(40);
  check('quick click in the air: the web catches, then lets go', g.swing.attachCount === 1 && g.swing.latchCount === 1 && !g.swing.active, info(g));
}
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
