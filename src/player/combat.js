import * as THREE from 'three';
import { getAttack, getCharacterStyle, getKit } from './attackData.js';
import { GRAVITY, DRAG, applyDrag } from './physics.js';

// ===========================================================================
// Spider-Verse 3D Combat Controller:
//   F : 3-hit character melee combo (ground) / aerial dive strike (air/swing)
//   R : Web Sling & Pull (locks onto Kingpin, remote players, or city surfaces)
//   C : Character signature special (Venom Blast / Web-Cyclone / Shadow Lariat / Solar Nova)
//
// Integrates cleanly with player.js (movement & rig), attackVfx.js (3D visuals),
// audio.js (procedural SFX), boss.js (Kingpin fight), and multiplayer.js (LAN sync).
// ===========================================================================

const COMBO_RESET_TIME = 0.85;
const BUFFER_TIME = 0.24;
const PULL_COOLDOWN = 0.65;
const BOSS_RANGE_FALLBACK = 92; // long-range energy flick when pressing F aimed at Kingpin from afar

export function createCombat({
  scene,
  camera,
  grid,
  audio,
  vfx,
  getCharacter,
  cancelSwing,
  isSwinging,
  onShake,
  onFovKick,
  onCombatHud,
}) {
  // External world target providers (wired by main.js so player.js stays decoupled)
  let getTargets = () => [];       // returns [{ id, kind: 'boss'|'player', pos, radius, height, active, shielded, defeated }]
  let onAttackHit = null;          // ({ target, attack, charId, impulse, isPull, isRanged }) => void

  // Active attack state
  let activeId = null;
  let activeSpec = null;
  let elapsed = 0;
  let seq = 0;
  let hitFired = false;
  let airSlammed = false;
  let attackFacing = 0;

  // Combo & cooldowns
  let comboStep = 0;
  let comboResetTimer = 0;
  let bufferedKind = null; // 'melee' | 'pull' | 'special'
  let bufferTimer = 0;
  let pullCd = 0;
  let specialCd = 0;
  let specialMaxCd = 2.4;

  // Edge detection for attack keys
  let prevF = false, prevR = false, prevC = false;

  // Web Sling & Pull target tracking
  const pullTarget = new THREE.Vector3();
  let pullTargetRef = null; // { id, kind, pos, ... } if locked onto entity
  let pullHasTarget = false;
  let pullHitSurface = false;

  // Subtle world-space web-pull lock diamond (only shown when aiming at a pullable target)
  const lockRingGeo = new THREE.RingGeometry(0.45, 0.62, 4);
  const lockRingMat = new THREE.MeshBasicMaterial({
    color: 0xffd83b, transparent: true, opacity: 0.85,
    depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    toneMapped: false, side: THREE.DoubleSide,
  });
  const lockReticle = new THREE.Mesh(lockRingGeo, lockRingMat);
  lockReticle.renderOrder = 997;
  lockReticle.visible = false;
  lockReticle.frustumCulled = false;
  scene.add(lockReticle);

  // Reusable scratch vectors (zero per-frame GC)
  const _camDir = new THREE.Vector3();
  const _to = new THREE.Vector3();
  const _aimFwd = new THREE.Vector3();
  const _origin = new THREE.Vector3();
  const _imp = new THREE.Vector3();
  const _hitPos = new THREE.Vector3();
  const _attackState = { id: null, u: 0, seq: 0, target: null };

  let hudTimer = 0;
  let calloutText = '';
  let calloutTimer = 0;
  let hoverLockTarget = null;
  let hoverCheckTimer = 0;

  const currentCharId = () => getCharacter?.() || 'incendio';

  // Find best target in camera aim cone
  function findAimTarget(maxDist, maxAngleRad, preferBoss = true) {
    const targets = getTargets();
    if (!targets || targets.length === 0) return null;
    camera.getWorldDirection(_camDir);
    const minDot = Math.cos(maxAngleRad);
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t || t.defeated) continue;
      _to.set(t.pos.x, t.pos.y + (t.height ?? 1.3) * 0.6, t.pos.z).sub(camera.position);
      const dist = _to.length();
      if (dist > maxDist || dist < 0.8) continue;
      const dot = _to.dot(_camDir) / dist;
      if (dot < minDot) continue;
      const score = dot * 30 - dist * 0.15 + (preferBoss && t.kind === 'boss' ? 4 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  // Find closest target within melee homing radius
  function findMeleeTarget(pos, fwdX, fwdZ, range) {
    const targets = getTargets();
    if (!targets || targets.length === 0) return null;
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t || t.defeated) continue;
      const dx = t.pos.x - pos.x;
      const dz = t.pos.z - pos.z;
      const dy = Math.abs((t.pos.y + (t.height ?? 1.4) * 0.5) - (pos.y + 1.1));
      const horiz = Math.hypot(dx, dz) - (t.radius ?? 0.6);
      if (horiz > range || dy > Math.max(3.5, (t.height ?? 1.8) * 0.85)) continue;
      // Check rough forward cone (generous 110 deg for close melee)
      const len = Math.hypot(dx, dz) || 1;
      const dot = (dx * fwdX + dz * fwdZ) / len;
      if (horiz > 1.5 && dot < -0.15) continue;
      if (horiz < bestDist) {
        bestDist = horiz;
        best = t;
      }
    }
    return best;
  }

  function startAttack(ctx, kind) {
    const charId = currentCharId();
    const kit = getKit(charId);
    const style = getCharacterStyle(charId);

    // If boss is defeated, let R be reserved for boss restart!
    if (kind === 'pull') {
      const targets = getTargets();
      if (targets.some((t) => t.kind === 'boss' && t.defeated)) return false;
      if (pullCd > 0) return false;
    }
    if (kind === 'special' && specialCd > 0) return false;

    // Cancel swing smoothly so attacks feel instant even mid-swing
    if (isSwinging?.()) cancelSwing?.();
    if (ctx.climbing) ctx.stopClimb?.();

    let nextId;
    if (kind === 'melee') {
      if (!ctx.grounded) {
        nextId = kit.air;
        comboStep = 0;
      } else {
        nextId = kit.melee[comboStep % kit.melee.length];
        comboStep = (comboStep + 1) % kit.melee.length;
        comboResetTimer = COMBO_RESET_TIME;
      }
    } else if (kind === 'pull') {
      nextId = kit.pull;
      pullCd = PULL_COOLDOWN;
    } else if (kind === 'special') {
      nextId = kit.special;
    }

    const spec = getAttack(nextId);
    if (!spec) return false;

    activeId = nextId;
    activeSpec = spec;
    elapsed = 0;
    seq++;
    hitFired = false;
    airSlammed = false;
    bufferedKind = null;
    bufferTimer = 0;

    if (kind === 'special') {
      specialMaxCd = spec.cooldown ?? 2.4;
      specialCd = specialMaxCd;
    }

    // Orient character along camera aim (or gently snap toward a close target)
    camera.getWorldDirection(_camDir);
    _aimFwd.set(_camDir.x, 0, _camDir.z);
    if (_aimFwd.lengthSq() < 1e-4) _aimFwd.set(-Math.sin(ctx.yaw), 0, -Math.cos(ctx.yaw));
    else _aimFwd.normalize();

    pullTargetRef = null;
    pullHasTarget = false;
    pullHitSurface = false;

    if (kind === 'pull') {
      // Lock onto boss or remote player in aim cone, else raycast city surface, else free aim point
      const locked = findAimTarget(spec.range + 8, 0.44, true);
      if (locked) {
        pullTargetRef = locked;
        pullTarget.set(locked.pos.x, locked.pos.y + (locked.height ?? 1.5) * 0.58, locked.pos.z);
        pullHasTarget = true;
        _aimFwd.set(pullTarget.x - ctx.pos.x, 0, pullTarget.z - ctx.pos.z);
        if (_aimFwd.lengthSq() > 1e-4) _aimFwd.normalize();
      } else {
        const hit = grid.raycast(camera.position, _camDir, spec.range + 8);
        if (hit) {
          pullTarget.copy(hit.point);
          pullHasTarget = true;
          pullHitSurface = true;
        } else {
          pullTarget.copy(ctx.pos).addScaledVector(_camDir, 22);
          pullTarget.y = Math.max(1.2, pullTarget.y + 1.4);
          pullHasTarget = true;
        }
      }
      audio?.webPull?.(style.audioProfile, 'cast');
    } else {
      // Soft-homing toward close target for crisp 3D melee feel
      const home = findMeleeTarget(ctx.pos, _aimFwd.x, _aimFwd.z, spec.range + 3.2);
      if (home) {
        _aimFwd.set(home.pos.x - ctx.pos.x, 0, home.pos.z - ctx.pos.z);
        if (_aimFwd.lengthSq() > 1e-4) _aimFwd.normalize();
      }
      if (kind === 'special') audio?.attackSpecial?.(style.audioProfile);
      else audio?.attackWhoosh?.(style.audioProfile, spec.comboIndex ?? 0, kind);
    }

    attackFacing = Math.atan2(_aimFwd.x, _aimFwd.z);

    // Apply initial attack kinematics (lunge / lift / dive)
    if (kind === 'air') {
      ctx.vel.x = _aimFwd.x * spec.lunge;
      ctx.vel.z = _aimFwd.z * spec.lunge;
      ctx.vel.y = Math.min(ctx.vel.y, 2.5); // brief apex hang before diving
    } else if (kind === 'pull') {
      // Slight athletic recoil step on cast
      ctx.vel.x *= 0.45;
      ctx.vel.z *= 0.45;
    } else {
      ctx.vel.x = _aimFwd.x * spec.lunge;
      ctx.vel.z = _aimFwd.z * spec.lunge;
      if (spec.lift > 0) ctx.vel.y = Math.max(ctx.vel.y, spec.lift);
    }

    calloutText = spec.label;
    calloutTimer = 0.85;
    return true;
  }

  function resolveHit(ctx) {
    const spec = activeSpec;
    const charId = currentCharId();
    const style = getCharacterStyle(charId);

    onShake?.(spec.shake ?? 0.08);
    onFovKick?.(spec.fovKick ?? 4);

    const fwdX = Math.sin(attackFacing);
    const fwdZ = Math.cos(attackFacing);

    if (spec.kind === 'pull') {
      audio?.webPull?.(style.audioProfile, 'pull');
      if (pullTargetRef) {
        // Refresh pullTarget to current entity position
        pullTarget.set(
          pullTargetRef.pos.x,
          pullTargetRef.pos.y + (pullTargetRef.height ?? 1.5) * 0.58,
          pullTargetRef.pos.z,
        );
        vfx.burst(pullTarget, charId, 26, 9, 3);
        const dx = ctx.pos.x - pullTargetRef.pos.x;
        const dz = ctx.pos.z - pullTargetRef.pos.z;
        const dist = Math.hypot(dx, dz) || 1;
        // Pull impulse towards attacker
        _imp.set((dx / dist) * Math.abs(spec.knockback), spec.knockUp ?? 6, (dz / dist) * Math.abs(spec.knockback));
        onAttackHit?.({
          target: pullTargetRef,
          attack: spec,
          charId,
          impulse: _imp,
          isPull: true,
          isRanged: true,
          hitPos: pullTarget,
        });

        // Against huge boss Kingpin: web-sling zips the spiderperson IN closer for a seamless melee follow-up!
        if (pullTargetRef.kind === 'boss' && dist > 8.5) {
          const pullSpeed = Math.min(26, 13 + dist * 0.4);
          ctx.vel.set((-dx / dist) * pullSpeed, Math.max(5.5, (pullTarget.y - ctx.pos.y) * 0.35 + 4), (-dz / dist) * pullSpeed);
          vfx.burst(ctx.pos, charId, 16, 6, 2);
        } else {
          // Against normal players: recoil brace back as you yank them in!
          ctx.vel.x = -fwdX * 3.5;
          ctx.vel.z = -fwdZ * 3.5;
        }
      } else if (pullHasTarget) {
        // City surface / free web-whip snap!
        vfx.triggerShockwave(pullTarget, charId, 2.8, 0.32);
        if (pullHitSurface && !ctx.grounded) {
          // Mid-air web-sling snap gives an agile tug toward the wall point
          _to.subVectors(pullTarget, ctx.pos);
          const d = _to.length() || 1;
          ctx.vel.x = (_to.x / d) * 16;
          ctx.vel.y = Math.max(ctx.vel.y, 7.5);
          ctx.vel.z = (_to.z / d) * 16;
        } else {
          ctx.vel.x = -fwdX * 3;
          ctx.vel.z = -fwdZ * 3;
        }
      }
      return;
    }

    // Melee / Air / Special hit detection
    const targets = getTargets();
    let landedAny = false;
    const isAoE = spec.kind === 'special' || spec.kind === 'air';

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t || t.defeated) continue;
      const dx = t.pos.x - ctx.pos.x;
      const dz = t.pos.z - ctx.pos.z;
      const horizDist = Math.hypot(dx, dz) - (t.radius ?? 0.5);
      const dy = Math.abs((t.pos.y + (t.height ?? 1.4) * 0.5) - (ctx.pos.y + 1.1));
      const maxDy = Math.max(3.4, (t.height ?? 1.8) * 0.85);
      if (horizDist > spec.range || dy > maxDy) continue;

      const len = Math.hypot(dx, dz) || 1;
      const dot = (dx * fwdX + dz * fwdZ) / len;
      if (!isAoE && horizDist > 1.3 && dot < 0.15) continue;

      landedAny = true;
      _imp.set((dx / len) * spec.knockback, spec.knockUp ?? 4, (dz / len) * spec.knockback);
      _hitPos.set(
        t.pos.x - (dx / len) * Math.min(t.radius ?? 0.5, len * 0.4),
        Math.min(t.pos.y + (t.height ?? 1.5) * 0.7, ctx.pos.y + 1.35),
        t.pos.z - (dz / len) * Math.min(t.radius ?? 0.5, len * 0.4),
      );
      vfx.burst(_hitPos, charId, spec.kind === 'special' ? 36 : 22, 10, 3.5);
      onAttackHit?.({
        target: t,
        attack: spec,
        charId,
        impulse: _imp,
        isPull: false,
        isRanged: false,
        hitPos: _hitPos,
      });
    }

    // Ranged Spider-Strike fallback against Kingpin when pressing F/C while swinging or at mid-range!
    // Keeps Kingpin super fun to fight whether up close with 3D melee or swinging overhead.
    if (!landedAny && (spec.kind === 'melee' || spec.kind === 'air')) {
      const bossLock = findAimTarget(BOSS_RANGE_FALLBACK, 0.36, true);
      if (bossLock && bossLock.kind === 'boss') {
        _hitPos.set(bossLock.pos.x, bossLock.pos.y + (bossLock.height ?? 4.6) * 0.65, bossLock.pos.z);
        _imp.set(fwdX * 6, 2, fwdZ * 6);
        onAttackHit?.({
          target: bossLock,
          attack: spec,
          charId,
          impulse: _imp,
          isPull: false,
          isRanged: true,
          hitPos: _hitPos,
        });
        landedAny = true;
      }
    }

    if (landedAny) {
      audio?.attackHit?.(spec.kind === 'special' ? 1.15 : 0.75 + (spec.comboIndex ?? 0) * 0.15, style.audioProfile);
    } else if (spec.kind === 'special') {
      // Special always shakes & bursts dramatically even in open plaza
      _origin.set(ctx.pos.x, ctx.pos.y + 0.12, ctx.pos.z);
      vfx.triggerShockwave(_origin, charId, spec.slash?.radius ?? 4.8, 0.42);
    } else {
      // Check if melee struck a nearby wall for tactile sparks
      _origin.set(ctx.pos.x, ctx.pos.y + 1.25, ctx.pos.z);
      _to.set(fwdX, 0, fwdZ);
      const wallHit = grid.raycast(_origin, _to, spec.range * 0.85);
      if (wallHit) {
        vfx.burst(wallHit.point, charId, 16, 7, 2.5);
        audio?.attackHit?.(0.55, style.audioProfile, { surface: 'wall' });
      }
    }
  }

  // Called inside player.js ability loop. Returns true while combat drives body movement.
  function update(ctx, dt) {
    const keys = ctx.keys;
    const fNow = !!keys.KeyF;
    const rNow = !!keys.KeyR;
    const cNow = !!keys.KeyC;
    const fPressed = fNow && !prevF;
    const rPressed = rNow && !prevR;
    const cPressed = cNow && !prevC;
    prevF = fNow; prevR = rNow; prevC = cNow;

    pullCd = Math.max(0, pullCd - dt);
    specialCd = Math.max(0, specialCd - dt);
    calloutTimer = Math.max(0, calloutTimer - dt);

    if (comboResetTimer > 0 && !activeSpec) {
      comboResetTimer -= dt;
      if (comboResetTimer <= 0) comboStep = 0;
    }

    if (bufferTimer > 0) {
      bufferTimer -= dt;
      if (bufferTimer <= 0) bufferedKind = null;
    }

    // Queue or trigger attacks
    const reqKind = cPressed ? 'special' : rPressed ? 'pull' : fPressed ? 'melee' : null;
    if (reqKind) {
      if (!activeSpec) {
        startAttack(ctx, reqKind);
      } else {
        const u = elapsed / activeSpec.duration;
        const cancelAt = activeSpec.kind === 'pull' && reqKind === 'melee'
          ? 0.56
          : (activeSpec.cancelAt ?? 0.65);
        if (u >= cancelAt) {
          startAttack(ctx, reqKind);
        } else {
          bufferedKind = reqKind;
          bufferTimer = BUFFER_TIME;
        }
      }
    }

    // Update target lock indicator for Web Sling & Pull
    hoverCheckTimer -= dt;
    if (hoverCheckTimer <= 0) {
      hoverCheckTimer = 0.08;
      hoverLockTarget = findAimTarget(46, 0.42, true);
    }
    if (hoverLockTarget && !activeSpec && !isSwinging?.()) {
      const style = getCharacterStyle(currentCharId());
      lockReticle.visible = true;
      lockReticle.position.set(
        hoverLockTarget.pos.x,
        hoverLockTarget.pos.y + (hoverLockTarget.height ?? 1.5) * 0.6,
        hoverLockTarget.pos.z,
      );
      const dist = camera.position.distanceTo(lockReticle.position);
      const scale = Math.max(0.55, dist * 0.032) * (1 + Math.sin(performance.now() * 0.01) * 0.08);
      lockReticle.scale.setScalar(scale);
      lockReticle.lookAt(camera.position);
      lockRingMat.color.setHex(style.primaryHex);
    } else {
      lockReticle.visible = false;
    }

    // Push lightweight HUD state at ~20 Hz (or immediately on changes)
    hudTimer -= dt;
    if (hudTimer <= 0) {
      hudTimer = 0.05;
      emitHud(ctx.grounded);
    }

    if (!activeSpec) return false;

    // If the player started swinging/zipping, let swinging smoothly take over
    if (isSwinging?.()) {
      activeId = null;
      activeSpec = null;
      return false;
    }

    elapsed += dt;
    const u = Math.min(1, elapsed / activeSpec.duration);

    // Keep pull target attached to moving entity while active
    if (activeSpec.kind === 'pull' && pullTargetRef) {
      pullTarget.set(
        pullTargetRef.pos.x,
        pullTargetRef.pos.y + (pullTargetRef.height ?? 1.5) * 0.58,
        pullTargetRef.pos.z,
      );
    }

    // Aerial plunge kicks in once windup passes
    if (activeSpec.kind === 'air' && u >= 0.25 && !ctx.grounded) {
      ctx.vel.y = Math.min(ctx.vel.y, activeSpec.lift ?? -16);
    }

    // Fire hit frame once
    if (!hitFired && u >= (activeSpec.hitTime ?? 0.4)) {
      hitFired = true;
      resolveHit(ctx);
    }

    // Combat body physics: smooth momentum damping + gravity + collide-and-slide
    if (ctx.grounded) {
      const grip = Math.exp(-dt * 8.5);
      ctx.vel.x *= grip;
      ctx.vel.z *= grip;
    } else applyDrag(ctx.vel, DRAG.SPREAD, dt);
    ctx.vel.y -= GRAVITY * dt;
    ctx.moveBody(ctx.vel.x * dt, ctx.vel.y * dt, ctx.vel.z * dt);

    // Aerial strike landing shockwave!
    if (activeSpec.kind === 'air' && ctx.grounded && !airSlammed && u > 0.2) {
      airSlammed = true;
      const charId = currentCharId();
      const style = getCharacterStyle(charId);
      _origin.set(ctx.pos.x, ctx.pos.y + 0.08, ctx.pos.z);
      vfx.triggerShockwave(_origin, charId, activeSpec.slash?.radius ?? 3.6, 0.38);
      audio?.attackHit?.(1.05, style.audioProfile);
      onShake?.(0.18);
      if (!hitFired) {
        hitFired = true;
        resolveHit(ctx);
      }
    }

    // Consume buffered follow-up right at cancel window
    if (bufferedKind && u >= (activeSpec.cancelAt ?? 0.65)) {
      const next = bufferedKind;
      bufferedKind = null;
      bufferTimer = 0;
      startAttack(ctx, next);
      return true;
    }

    if (elapsed >= activeSpec.duration) {
      activeId = null;
      activeSpec = null;
      return false;
    }

    return true;
  }

  function emitHud(grounded) {
    if (!onCombatHud) return;
    const charId = currentCharId();
    const kit = getKit(charId);
    const style = getCharacterStyle(charId);
    const meleeId = grounded ? kit.melee[comboStep % kit.melee.length] : kit.air;
    onCombatHud({
      charId,
      charName: style.name,
      accent: style.accentCss,
      secondary: style.secondaryCss,
      meleeLabel: getAttack(meleeId)?.label ?? 'Melee',
      pullLabel: getAttack(kit.pull)?.label ?? 'Web Pull',
      specialLabel: getAttack(kit.special)?.label ?? 'Special',
      comboStep: grounded ? comboStep : 0,
      isAir: !grounded,
      activeKind: activeSpec?.kind ?? null,
      pullCdFrac: pullCd > 0 ? Math.min(1, pullCd / PULL_COOLDOWN) : 0,
      specialCdFrac: specialCd > 0 ? Math.min(1, specialCd / specialMaxCd) : 0,
      hasLock: Boolean(hoverLockTarget),
      callout: calloutTimer > 0 ? calloutText : '',
    });
  }

  function getAttackState() {
    if (!activeSpec) return null;
    _attackState.id = activeId;
    _attackState.u = Math.min(1, elapsed / activeSpec.duration);
    _attackState.seq = seq;
    _attackState.target = activeSpec.kind === 'pull' && pullHasTarget ? pullTarget : null;
    return _attackState;
  }

  function cancel() {
    activeId = null;
    activeSpec = null;
    bufferedKind = null;
    bufferTimer = 0;
  }

  return {
    name: 'spiderCombat',
    update,
    cancel,
    getAttackState,
    setTargetProvider(fn) { getTargets = fn || (() => []); },
    setHitHandler(fn) { onAttackHit = fn || null; },
    get active() { return Boolean(activeSpec); },
    /** True while a pullable target is near the aim (same check as the lock diamond). */
    get hasLock() { return Boolean(hoverLockTarget); },
    get facing() { return attackFacing; },
    get activeId() { return activeId; },
    get seq() { return seq; },
    get progress() { return activeSpec ? Math.min(1, elapsed / activeSpec.duration) : 0; },
    get pullTarget() { return activeSpec?.kind === 'pull' && pullHasTarget ? pullTarget : null; },
  };
}
