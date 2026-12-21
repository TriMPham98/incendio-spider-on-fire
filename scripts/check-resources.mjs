// Headless regression check for Web Fluid + Combat Focus tactical-flow economy.
// Usage: node scripts/check-resources.mjs
globalThis.window = { addEventListener() {} };
globalThis.document = { addEventListener() {}, pointerLockElement: null };
const THREE = await import('three');
const { createResources, SWING_REFIRE_CD, SWING_COMMIT, FOCUS_START, FOCUS_HEAVY_COST, FOCUS_SPECIAL_COST } = await import('../src/player/resources.js');
const { createSwing } = await import('../src/player/swing.js');
const { createCombat } = await import('../src/player/combat.js');
const { createColliderGrid } = await import('../src/world/colliderGrid.js');

let failed = 0;
function check(name, value, min, max) {
  const ok = value >= min && value <= max;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${Number(value).toFixed(3)} (want ${min} to ${max})`);
}
const bool = (b) => (b ? 1 : 0);

// 1. Per-character tuning + suit-swap proportion preservation (no free refill exploit)
{
  let charId = 'peter';
  const res = createResources({ getCharacter: () => charId });
  check('peter starts with bigger 120 web tank', res.webMax, 120, 120);
  res.trySpendZip(); // 120 -> 88
  const fracBefore = res.webFrac;
  charId = 'noir';
  check('switching suit preserves web fraction (no free refill)', res.webFrac, fracBefore - 0.001, fracBefore + 0.001);
  check('noir has tighter 92 web tank', res.webMax, 92, 92);
}

// 2. LMB swing cost, anti-spam re-fire beat, rapid re-latch escalating surcharge, and reload lockout
{
  let dryHits = 0, reloadStarts = 0, reloadDones = 0;
  const audio = {
    webDry() { dryHits++; },
    webReloadStart() { reloadStarts++; },
    webReloadDone() { reloadDones++; },
  };
  const res = createResources({ getCharacter: () => 'miles', audio });
  const grid = createColliderGrid([new THREE.Box3(new THREE.Vector3(-1, 69, -31), new THREE.Vector3(1, 70, -29))]);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, -500, 0);
  const pos = new THREE.Vector3(0, 40, 0), vel = new THREE.Vector3(0, 0, -20);
  const swing = createSwing(new THREE.Scene(), { addEventListener() {} }, camera, new THREE.Object3D(), grid, audio, () => 'miles', res);
  const ctx = {
    pos, vel, grid, camera, keys: { KeyE: true }, grounded: false, climbing: false, facing: Math.PI,
    moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
    meetWall: () => false,
  };

  // First LMB attach
  swing.update(ctx, 0);
  check('first LMB swing attaches', bool(swing.active), 1, 1);
  check('first LMB swing costs 14 web fluid', res.web, 85.9, 86.1);

  // Let it latch, then release
  for (let i = 0; i < 12; i++) {
    swing.update(ctx, 1 / 60);
    res.update(1 / 60, { swinging: swing.active, zipping: swing.zipping });
  }
  ctx.keys.KeyE = false;
  swing.update(ctx, 1 / 60);
  check('letting go early still waits out the commit time (s)', res.swingRefireCd, SWING_COMMIT - 0.21, SWING_COMMIT - 0.19);

  // The line tugs briefly before it lets go
  for (let i = 0; i < 20 && swing.active; i++) swing.update(ctx, 1 / 60);
  check('early release ends the swing after its tug', bool(swing.active), 0, 0);

  // Immediately try to re-fire LMB -> must be blocked during re-fire beat!
  ctx.keys.KeyE = true;
  swing.update(ctx, 1 / 60);
  check('immediate LMB spam is blocked during re-fire beat', bool(swing.active), 0, 0);

  // Wait past the commit time but within 1.2s rapid window -> attaches with surcharge!
  ctx.keys.KeyE = false;
  for (let i = 0; i < 50; i++) {
    swing.update(ctx, 1 / 60);
    res.update(1 / 60, { grounded: false, swinging: false });
  }
  const webBeforeRapid = res.web;
  pos.set(0, 40, 0); vel.set(0, 0, -20);
  ctx.keys.KeyE = true;
  swing.update(ctx, 1 / 60);
  const rapidCost = webBeforeRapid - res.web;
  check('rapid re-latch attaches after the commit time', bool(swing.active), 1, 1);
  check('rapid re-latch incurs escalating fluid surcharge (>14)', rapidCost, 19, 25);
  check('spamStack incremented', res.spamStack, 1, 1);

  // A swing held past the commit time still leaves a beat before the next shot
  {
    const late = createResources({ getCharacter: () => 'miles' });
    late.trySpendSwing();
    for (let i = 0; i < 120; i++) late.update(1 / 60, { swinging: true });
    late.onSwingRelease({ wasLatched: true });
    check('full swing leaves the re-fire beat (s)', late.swingRefireCd, SWING_REFIRE_CD - 0.01, SWING_REFIRE_CD + 0.01);
    late.update(1 / 60, { grounded: true });
    check('landing clears the beat', late.swingRefireCd, 0, 0);
  }

  // Mid-swing LMB -> RMB zip conversion costs Zip fluid instead of being free
  const webBeforeMidZip = res.web;
  ctx.keys.KeyQ = true;
  swing.update(ctx, 1 / 60);
  check('mid-swing LMB->RMB zip conversion pays zip cost', webBeforeMidZip - res.web, 31.5, 32.5);

  // Drain to 0 -> enters reload lockout, then refills after reloadTime
  ctx.keys.KeyE = false; ctx.keys.KeyQ = false;
  swing.update(ctx, 1 / 60);
  res.trySpendZip(); // spend remaining or fail
  while (!res.reloading) { res.update(1, { swinging: true }); res.trySpendSwing(); } // a shot per commit time
  check('depleting web triggers reload lockout', bool(res.reloading && reloadStarts >= 1), 1, 1);
  check('cannot zip while reloading', bool(res.trySpendZip()), 0, 0);
  check('dry audio cue fired when blocked', dryHits, 1, 10);

  // Parkour (wallRun) reloads faster than 1.1s
  for (let i = 0; i < 60; i++) res.update(1 / 60, { wallRun: true });
  check('parkour completes cartridge reload within ~1s and refills tank', bool(!res.reloading && reloadDones === 1 && res.web === 100), 1, 1);
}

// 3. W-reel drain stops boosting when empty without dropping active swing
{
  const res = createResources({ getCharacter: () => 'miles' });
  res.trySpendZip(); res.trySpendZip(); res.trySpendZip(); // 100 -> 4
  check('4 fluid left before reel drain test', res.web, 3.9, 4.1);
  const ok1 = res.consumeReel(0.2); // drains 1.2 -> 2.8
  const ok2 = res.consumeReel(1.0); // drains 6 -> hits 0, triggers reload
  check('reel fueled while fluid > 0', bool(ok1), 1, 1);
  check('reel cuts out and starts reload on hitting 0', bool(!ok2 && res.reloading), 1, 1);
}

// 4. Combat Focus: C Special gated by 100 Focus, R Pull spends Web Fluid, Heavy empowered vs unempowered, combo-end recovery
{
  let focusReadyChimes = 0, focusDeniedClicks = 0;
  const audio = {
    focusReady() { focusReadyChimes++; },
    focusDenied() { focusDeniedClicks++; },
  };
  const res = createResources({ getCharacter: () => 'noir', audio });
  const grid = createColliderGrid([]);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 4);
  const vfx = { burst() {}, impact() {}, triggerShockwave() {} };
  const hits = [];
  const target = { id: 'rival', kind: 'player', pos: new THREE.Vector3(0, 0, -2), radius: 1.5, height: 3, defeated: false };
  const combat = createCombat({
    scene: new THREE.Scene(),
    camera,
    grid,
    audio,
    vfx,
    getCharacter: () => 'noir',
    resources: res,
    cancelSwing() {},
    isSwinging: () => false,
  });
  combat.setTargetProvider(() => [target]);
  combat.setHitHandler((h) => hits.push({ damage: h.attack.damage, empowered: h.attack.empowered, kind: h.attack.kind }));

  const pos = new THREE.Vector3(0, 0, 0), vel = new THREE.Vector3();
  const ctx = {
    pos, vel, keys: {}, grounded: true, yaw: 0, climbing: false, counterReady: false, jumpPressed: false,
    consumeCounter() {}, stopClimb() {},
    moveBody(x, dy, z) { pos.x += x; pos.y += dy; pos.z += z; return false; },
  };

  check('starts with 35 Focus (below Special 100, above Heavy 30)', res.focus, FOCUS_START, FOCUS_START);

  // Trying C Special at 35 Focus must be denied!
  ctx.keys.KeyC = true;
  combat.update(ctx, 1 / 60);
  check('C Special denied below 100 Focus', bool(!combat.active && focusDeniedClicks === 1), 1, 1);
  ctx.keys.KeyC = false;
  combat.update(ctx, 1 / 60);

  // R Web-Pull spends Web Fluid
  const webBeforePull = res.web;
  ctx.keys.KeyR = true;
  combat.update(ctx, 1 / 60);
  check('R Web-Pull fires and spends 28 Web Fluid', webBeforePull - res.web, 27.9, 28.1);
  ctx.keys.KeyR = false;
  for (let i = 0; i < 80; i++) combat.update(ctx, 1 / 60); // wait past pull hit + pullChainTimer (1.1s+)

  // Normal Hit 1 builds Focus on contact; then Shift+F branches into Empowered Heavy (spends 30 Focus)
  const focusBeforeChain = res.focus; // 35
  pos.set(0, 0, 0);
  ctx.keys.KeyF = true;
  combat.update(ctx, 1 / 60);
  ctx.keys.KeyF = false;
  for (let i = 0; i < 20; i++) combat.update(ctx, 1 / 60); // land Hit 1 (+Focus)
  check('melee Hit 1 built Focus on contact', res.focus, focusBeforeChain + 10, 100);

  // Branch into Heavy with Shift+F (has >= 30 Focus -> empowered!)
  const focusBeforeHeavy = res.focus;
  pos.set(0, 0, 0);
  ctx.keys.ShiftLeft = true; ctx.keys.KeyF = true;
  combat.update(ctx, 1 / 60);
  ctx.keys.KeyF = false; ctx.keys.ShiftLeft = false;
  for (let i = 0; i < 50; i++) combat.update(ctx, 1 / 60);
  const empHit = hits.find((h) => h.kind === 'heavy');
  check('empowered heavy spent 30 Focus', focusBeforeHeavy - res.focus, FOCUS_HEAVY_COST - 0.1, FOCUS_HEAVY_COST + 0.1);
  check('empowered heavy hit landed with empowered=true', bool(empHit && empHit.empowered), 1, 1);

  // Right after heavy finishes, combo-end recovery beat blocks instant ground F mash!
  ctx.keys.KeyF = true;
  combat.update(ctx, 1 / 60);
  check('combo-end recovery blocks instant F mash after finisher', bool(combat.active), 0, 0);
  ctx.keys.KeyF = false;

  // Wait past recovery (0.4s) and drain Focus below 30 to compare unempowered heavy damage
  for (let i = 0; i < 28; i++) combat.update(ctx, 1 / 60);
  while (res.focus >= FOCUS_HEAVY_COST) res.trySpendHeavyEmpower();
  pos.set(0, 0, 0);
  ctx.keys.KeyF = true; combat.update(ctx, 1 / 60); ctx.keys.KeyF = false;
  for (let i = 0; i < 20; i++) combat.update(ctx, 1 / 60);
  // Drain again if Hit 1 pushed over 30
  while (res.focus >= FOCUS_HEAVY_COST) res.trySpendHeavyEmpower();
  pos.set(0, 0, 0);
  ctx.keys.ShiftLeft = true; ctx.keys.KeyF = true; combat.update(ctx, 1 / 60);
  ctx.keys.KeyF = false; ctx.keys.ShiftLeft = false;
  for (let i = 0; i < 50; i++) combat.update(ctx, 1 / 60);
  const unempHit = hits.filter((h) => h.kind === 'heavy')[1];
  check('unempowered heavy still executes but hits significantly softer', bool(unempHit && !unempHit.empowered && unempHit.damage < empHit.damage), 1, 1);

  // Build Focus to 100 via stylish moves -> focusReady chime fires -> C Special succeeds and spends 100 Focus!
  for (let i = 0; i < 10; i++) res.onPointLaunch();
  check('Focus caps at 100 and fires ready chime', bool(res.focus === FOCUS_SPECIAL_COST && focusReadyChimes >= 1), 1, 1);
  ctx.keys.KeyC = true;
  combat.update(ctx, 1 / 60);
  check('C Special activates at 100 Focus and spends full bar', bool(combat.active && res.focus === 0), 1, 1);
}

console.log(failed ? `\nFAILED: ${failed} check(s)` : '\nALL RESOURCE CHECKS PASSED');
process.exit(failed ? 1 : 0);
