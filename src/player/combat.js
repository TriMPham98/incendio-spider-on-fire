import * as THREE from 'three';
import { getAttack, getCharacterStyle, getKit } from './attackData.js';
import { GRAVITY, DRAG, applyDrag } from './physics.js';
import { isInSanctuary } from '../world/config.js';

// ===========================================================================
// Spider-Verse 3D Combat Controller:
//   F              : 4-hit character melee combo (ground) / 3-hit air combo -> dive (air)
//   Shift + F      : Sprint Dash Opener (moving) / Branch Heavy Finisher (mid-combo) / Instant Air Dive (air)
//   F -> pause -> F: Delay Combo Branch into character Heavy Finisher
//   R              : Web Sling & Pull (locks onto Kingpin, remote players, or city surfaces)
//   R -> F         : Character Pull-Chain Follow-Up Strike (chains into melee or air!)
//   C              : Character signature special (Venom Blast / Web-Cyclone / Shadow Lariat / Web Blossom / Solar Nova)
//   Space (cancel) : Jump-Cancel out of launchers & finishers into a seamless Air Combo!
//
// Integrates cleanly with player.js (movement & rig), attackVfx.js (3D visuals),
// audio.js (procedural SFX), boss.js (Kingpin fight), and multiplayer.js (LAN sync).
// ===========================================================================

const COMBO_RESET_TIME = 0.95;
const DELAY_BRANCH_MIN = 0.24; // pause after a ground hit to branch into Heavy Finisher
const DELAY_BRANCH_MAX = 0.85;
const PULL_CHAIN_WINDOW = 0.85;
const CHAIN_DECAY_TIME = 1.75;
const BUFFER_TIME = 0.24;
const PULL_COOLDOWN = 0.62;
const SPECIAL_FLOOR_CD = 1.2;
const COMBO_END_RECOVER = 0.36; // brief beat after finishers unless bridged by movement/dodge/pull
const WHIFF_CANCEL_PENALTY = 0.10;
const BOSS_RANGE_FALLBACK = 92; // long-range energy flick when pressing F aimed at Kingpin from afar

export function createCombat({
  scene,
  camera,
  grid,
  audio,
  vfx,
  getCharacter,
  resources = null,
  cancelSwing,
  isSwinging,
  takeMeleeTap,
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
  let activeEmpowered = false;
  let activeWhiffed = false;
  let elapsed = 0;
  let seq = 0;
  let hitFired = false;
  let airSlammed = false;
  let attackFacing = 0;

  // Combo, branch & chain state
  let comboStep = 0;
  let comboResetTimer = 0;
  let sinceMeleeEnd = 0;
  let meleeRecoverTimer = 0;
  let airComboStep = 0;
  let pullChainTimer = 0;
  let chainCount = 0;
  let chainTimer = 0;

  let bufferedKind = null; // 'melee' | 'pull' | 'special'
  let bufferedHeavy = false;
  let bufferTimer = 0;
  let pullCd = 0;
  let specialCd = 0;
  let specialMaxCd = SPECIAL_FLOOR_CD;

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
  const _hitAttack = {};

  let hudTimer = 0;
  let calloutText = '';
  let calloutTimer = 0;
  let hoverLockTarget = null;
  let hoverCheckTimer = 0;

  const currentCharId = () => getCharacter?.() || 'incendio';

  // Check whether the straight line from `from` to `to` is obstructed by a collider wall.
  const _losDir = new THREE.Vector3();
  function hasLineOfSight(from, to, margin = 0.45) {
    if (!grid) return true;
    _losDir.subVectors(to, from);
    const d = _losDir.length();
    if (d <= margin + 0.05) return true;
    _losDir.divideScalar(d);
    return !grid.raycast(from, _losDir, d - margin);
  }

  // Find best target in camera aim cone (optionally requiring line-of-sight from `losOrigin`)
  function findAimTarget(maxDist, maxAngleRad, preferBoss = true, losOrigin = null) {
    const targets = getTargets();
    if (!targets || targets.length === 0) return null;
    camera.getWorldDirection(_camDir);
    const minDot = Math.cos(maxAngleRad);
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t || t.defeated) continue;
      _hitPos.set(t.pos.x, t.pos.y + (t.height ?? 1.3) * 0.6, t.pos.z);
      _to.subVectors(_hitPos, camera.position);
      const dist = _to.length();
      if (dist > maxDist || dist < 0.8) continue;
      const dot = _to.dot(_camDir) / dist;
      if (dot < minDot) continue;
      if (losOrigin && !hasLineOfSight(losOrigin, _hitPos, (t.radius ?? 0.6) + 0.25)) continue;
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

  function isDelayBranchReady() {
    return !activeSpec && comboStep >= 1 && sinceMeleeEnd >= DELAY_BRANCH_MIN && sinceMeleeEnd <= DELAY_BRANCH_MAX;
  }

  function resolveNextMeleeId(ctx, kit, wantHeavy = false) {
    const shiftHeld = wantHeavy || !!(ctx.keys.ShiftLeft || ctx.keys.ShiftRight);
    const hSpeed = Math.hypot(ctx.vel.x, ctx.vel.z);

    // 1. Pull-Chain follow-up right after a Web-Pull (R -> F)!
    if ((activeSpec?.kind === 'pull' || pullChainTimer > 0) && kit.pullChain) {
      return { id: kit.pullChain, mode: 'pull_chain' };
    }

    // 2. Airborne: 3-hit air combo chain, or Shift+F / S+F for instant Dive Finisher
    if (!ctx.grounded) {
      const airPool = kit.airCombo || [kit.air];
      if (shiftHeld || ctx.keys.KeyS) {
        return { id: kit.air, mode: 'air_dive' };
      }
      const idx = airComboStep % airPool.length;
      return { id: airPool[idx], mode: idx === airPool.length - 1 ? 'air_dive' : 'air_combo' };
    }

    if (!activeSpec && ctx.counterReady && kit.heavy) {
      return { id: kit.heavy, mode: 'heavy' };
    }

    // 3. Ground Sprint / Dash Opener (Shift + F while moving fast at combo start)
    if (comboStep === 0 && !activeSpec && shiftHeld && hSpeed >= 7.5 && kit.dash) {
      return { id: kit.dash, mode: 'dash' };
    }

    // 4. Branching Heavy Finisher (Shift + F mid-combo, OR pause/delay combo after Hit 1..3)
    if (comboStep >= 1 && kit.heavy && (shiftHeld || isDelayBranchReady())) {
      return { id: kit.heavy, mode: 'heavy' };
    }

    // 5. Standard 4-hit Ground Melee Chain
    const idx = comboStep % kit.melee.length;
    return { id: kit.melee[idx], mode: 'melee' };
  }

  function startAttack(ctx, kind, wantHeavy = false) {
    const charId = currentCharId();
    const kit = getKit(charId);
    const style = getCharacterStyle(charId);

    // If boss is defeated, let R be reserved for boss restart!
    if (kind === 'pull') {
      const targets = getTargets();
      if (targets.some((t) => t.kind === 'boss' && t.defeated)) return false;
      if (pullCd > 0) return false;
      if (resources && !resources.trySpendPull(0)) {
        calloutText = resources.reloading ? 'Reloading Webs' : 'Low Web Fluid';
        calloutTimer = 0.72;
        return false;
      }
      meleeRecoverTimer = 0;
    }
    if (kind === 'special') {
      if (specialCd > 0) return false;
      if (resources && !resources.trySpendSpecial()) {
        calloutText = 'Need Full Focus';
        calloutTimer = 0.75;
        return false;
      }
      meleeRecoverTimer = 0;
    }
    if (kind === 'melee' && !activeSpec && meleeRecoverTimer > 0 && ctx.grounded && pullChainTimer <= 0) {
      return false;
    }

    // Cancel swing smoothly so attacks feel instant even mid-swing
    if (isSwinging?.()) cancelSwing?.();
    if (ctx.climbing) ctx.stopClimb?.();

    const prevSpec = activeSpec;
    let nextId;
    let empowered = false;
    if (kind === 'melee') {
      const pick = resolveNextMeleeId(ctx, kit, wantHeavy);
      nextId = pick.id;
      const isFocusSpender = pick.mode === 'heavy' || pick.mode === 'pull_chain' || pick.mode === 'air_dive';
      if (isFocusSpender) {
        empowered = resources ? resources.trySpendHeavyEmpower() : true;
      }
      if (pick.mode === 'heavy' && ctx.counterReady) ctx.consumeCounter();
      if (pick.mode === 'pull_chain') {
        pullChainTimer = 0;
        if (ctx.grounded) {
          comboStep = Math.min(kit.melee.length - 1, 2);
          comboResetTimer = COMBO_RESET_TIME;
        } else {
          airComboStep = Math.min((kit.airCombo?.length ?? 1) - 1, 1);
        }
      } else if (pick.mode === 'air_dive') {
        airComboStep = 0;
        comboStep = 0;
      } else if (pick.mode === 'air_combo') {
        airComboStep = (airComboStep + 1) % (kit.airCombo?.length ?? 1);
        comboStep = 0;
      } else if (pick.mode === 'dash') {
        comboStep = 1; // dash opener chains straight into Hit 2!
        comboResetTimer = COMBO_RESET_TIME;
      } else if (pick.mode === 'heavy') {
        comboStep = 0; // branching heavy finisher completes the string
        comboResetTimer = 0;
      } else {
        comboStep = (comboStep + 1) % kit.melee.length;
        comboResetTimer = COMBO_RESET_TIME;
      }
      sinceMeleeEnd = 0;
    } else if (kind === 'pull') {
      nextId = kit.pull;
      pullCd = PULL_COOLDOWN;
      pullChainTimer = PULL_CHAIN_WINDOW;
      sinceMeleeEnd = 0;
    } else if (kind === 'special') {
      nextId = kit.special;
      empowered = true;
      comboStep = 0;
      airComboStep = 0;
      pullChainTimer = 0;
      sinceMeleeEnd = 0;
    }

    const spec = getAttack(nextId);
    if (!spec) return false;

    // Track continuous cross-move chain flow
    if (prevSpec || chainTimer > 0) chainCount++;
    else chainCount = 1;
    chainTimer = CHAIN_DECAY_TIME;

    activeId = nextId;
    activeSpec = spec;
    activeEmpowered = empowered;
    activeWhiffed = false;
    elapsed = 0;
    seq++;
    hitFired = false;
    airSlammed = false;
    bufferedKind = null;
    bufferedHeavy = false;
    bufferTimer = 0;

    if (kind === 'special') {
      specialMaxCd = resources ? SPECIAL_FLOOR_CD : (spec.cooldown ?? 2.4);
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

    if (spec.kind === 'pull') {
      _origin.set(ctx.pos.x, ctx.pos.y + 1.3, ctx.pos.z);
      // Lock onto boss or remote player in aim cone with clear line-of-sight, else raycast city surface, else free aim point
      const locked = findAimTarget(spec.range + 8, 0.44, true, _origin);
      if (locked) {
        pullTargetRef = locked;
        pullTarget.set(locked.pos.x, locked.pos.y + (locked.height ?? 1.5) * 0.58, locked.pos.z);
        pullHasTarget = true;
        _aimFwd.set(pullTarget.x - ctx.pos.x, 0, pullTarget.z - ctx.pos.z);
        if (_aimFwd.lengthSq() > 1e-4) _aimFwd.normalize();
      } else {
        const hit = grid.raycast(camera.position, _camDir, spec.range + 8);
        if (hit) {
          pullTarget.copy(hit.point).addScaledVector(hit.normal, 0.03);
          pullHasTarget = true;
          pullHitSurface = true;
        } else {
          pullTarget.copy(ctx.pos).addScaledVector(_camDir, 22);
          pullTarget.y = Math.max(1.2, pullTarget.y + 1.4);
          pullHasTarget = true;
        }
        // Verify line-of-sight from the hero's hand (not just the over-the-shoulder camera!)
        _losDir.subVectors(pullTarget, _origin);
        const pd = _losDir.length();
        if (pd > 0.25) {
          _losDir.divideScalar(pd);
          const block = grid.raycast(_origin, _losDir, pd - 0.05);
          if (block) {
            pullTarget.copy(block.point).addScaledVector(block.normal, 0.03);
            pullHitSurface = true;
          }
        }
      }
      audio?.webPull?.(style.audioProfile, 'cast');
    } else {
      // Soft-homing toward close target for crisp 3D melee feel
      const home = findMeleeTarget(ctx.pos, _aimFwd.x, _aimFwd.z, spec.range + 3.4);
      if (home) {
        _aimFwd.set(home.pos.x - ctx.pos.x, 0, home.pos.z - ctx.pos.z);
        if (_aimFwd.lengthSq() > 1e-4) _aimFwd.normalize();
      }
      if (spec.kind === 'special') audio?.attackSpecial?.(style.audioProfile);
      else audio?.attackWhoosh?.(style.audioProfile, spec.comboIndex ?? 0, spec.kind === 'air' ? 'air' : 'melee');
    }

    attackFacing = Math.atan2(_aimFwd.x, _aimFwd.z);

    // Apply initial attack kinematics (lunge / lift / hover / dive)
    if (spec.kind === 'air') {
      ctx.vel.x = _aimFwd.x * spec.lunge;
      ctx.vel.z = _aimFwd.z * spec.lunge;
      ctx.vel.y = Math.min(ctx.vel.y, 2.5); // brief apex hang before diving
    } else if (spec.kind === 'air_combo') {
      ctx.vel.x = _aimFwd.x * spec.lunge;
      ctx.vel.z = _aimFwd.z * spec.lunge;
      ctx.vel.y = Math.max(ctx.vel.y * 0.25, spec.lift ?? 3.4); // buoyant air-combo stall
    } else if (spec.kind === 'pull') {
      // Slight athletic recoil step on cast
      ctx.vel.x *= 0.45;
      ctx.vel.z *= 0.45;
    } else {
      ctx.vel.x = _aimFwd.x * spec.lunge;
      ctx.vel.z = _aimFwd.z * spec.lunge;
      if (spec.lift > 0) ctx.vel.y = Math.max(ctx.vel.y, spec.lift);
    }

    const isHeavyKind = spec.kind === 'heavy' || spec.kind === 'pull_chain' || spec.kind === 'air';
    const tag = isHeavyKind && activeEmpowered ? ' · Focused' : '';
    calloutText = chainCount >= 3 ? `${spec.label}${tag} · ${chainCount}x` : `${spec.label}${tag}`;
    calloutTimer = 0.90;
    return true;
  }

  function resolveHit(ctx) {
    const spec = activeSpec;
    const charId = currentCharId();
    const style = getCharacterStyle(charId);

    const isHeavyKind = spec.kind === 'heavy' || spec.kind === 'pull_chain' || spec.kind === 'air';
    const dmgMul = spec.kind === 'special'
      ? (resources?.specialDmgMul ?? 1.0)
      : isHeavyKind
        ? (activeEmpowered ? (resources?.heavyDmgMul ?? 1.25) : 0.65)
        : 1.0;
    const kbMul = isHeavyKind ? (activeEmpowered ? 1.12 : 0.72) : 1.0;
    const fxScale = isHeavyKind ? (activeEmpowered ? 1.18 : 0.74) : 1.0;

    Object.assign(_hitAttack, spec);
    _hitAttack.damage = Math.max(1, Math.round((spec.damage ?? 3) * dmgMul));
    _hitAttack.empowered = activeEmpowered;

    onShake?.((spec.shake ?? 0.08) * fxScale);
    onFovKick?.((spec.fovKick ?? 4) * fxScale);

    const fwdX = Math.sin(attackFacing);
    const fwdZ = Math.cos(attackFacing);

    if (spec.kind === 'pull') {
      audio?.webPull?.(style.audioProfile, 'pull');
      pullChainTimer = PULL_CHAIN_WINDOW;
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

        // Against huge boss Kingpin: web-sling zips the spiderperson IN closer for a seamless pull-chain follow-up!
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
        vfx.impact(pullTarget, charId, 1.2);
        vfx.burst(pullTarget, charId, 28, 9, 3.5);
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

    // Melee / Dash / Heavy / Air Combo / Air Dive / Pull-Chain / Special hit detection
    const targets = getTargets();
    let landedAny = false;
    const isAoE = spec.kind === 'special' || spec.kind === 'air' || spec.kind === 'heavy';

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
      _imp.set((dx / len) * spec.knockback * kbMul, (spec.knockUp ?? 4) * kbMul, (dz / len) * spec.knockback * kbMul);
      _hitPos.set(
        t.pos.x - (dx / len) * Math.min(t.radius ?? 0.5, len * 0.4),
        Math.min(t.pos.y + (t.height ?? 1.5) * 0.7, ctx.pos.y + 1.35),
        t.pos.z - (dz / len) * Math.min(t.radius ?? 0.5, len * 0.4),
      );
      const pCount = Math.round((spec.kind === 'special' ? 36 : spec.isFinisher ? 28 : 22) * fxScale);
      vfx.burst(_hitPos, charId, pCount, 10 * fxScale, 3.5);
      vfx.impact(_hitPos, charId, (spec.kind === 'special' ? 1.7 : spec.isFinisher ? 1.35 : 0.85) * fxScale);
      onAttackHit?.({
        target: t,
        attack: _hitAttack,
        charId,
        impulse: _imp,
        isPull: false,
        isRanged: false,
        hitPos: _hitPos,
      });
    }

    // Ranged Spider-Strike fallback against Kingpin when pressing F while swinging or at mid-range!
    if (!landedAny && (spec.kind === 'melee' || spec.kind === 'air' || spec.kind === 'air_combo' || spec.kind === 'dash')) {
      const bossLock = findAimTarget(BOSS_RANGE_FALLBACK, 0.36, true);
      if (bossLock && bossLock.kind === 'boss') {
        _hitPos.set(bossLock.pos.x, bossLock.pos.y + (bossLock.height ?? 4.6) * 0.65, bossLock.pos.z);
        _imp.set(fwdX * 6, 2, fwdZ * 6);
        onAttackHit?.({
          target: bossLock,
          attack: _hitAttack,
          charId,
          impulse: _imp,
          isPull: false,
          isRanged: true,
          hitPos: _hitPos,
        });
        landedAny = true;
      }
    }

    let hitWall = false;
    if (landedAny) {
      const strength = (spec.kind === 'special' ? 1.15
        : spec.isFinisher ? 1.05
        : 0.72 + (spec.comboIndex ?? 0) * 0.10) * fxScale;
      audio?.attackHit?.(strength, style.audioProfile);
    } else if (spec.kind !== 'special' && spec.kind !== 'heavy') {
      // Check if melee struck a nearby wall for tactile sparks
      _origin.set(ctx.pos.x, ctx.pos.y + 1.25, ctx.pos.z);
      _to.set(fwdX, 0, fwdZ);
      const wallHit = grid.raycast(_origin, _to, spec.range * 0.85);
      if (wallHit) {
        hitWall = true;
        vfx.burst(wallHit.point, charId, 16, 7, 2.5);
        vfx.impact(wallHit.point, charId, 0.8);
        audio?.attackHit?.(0.55, style.audioProfile, { surface: 'wall' });
      }
    }

    activeWhiffed = !landedAny && !hitWall && spec.kind !== 'special';
    resources?.onCombatHit?.({
      kind: spec.kind,
      comboIndex: spec.comboIndex ?? 0,
      isFinisher: Boolean(spec.isFinisher),
      hitEntity: landedAny,
      hitWall,
    });
  }

  // Called inside player.js ability loop. Returns true while combat drives body movement.
  function update(ctx, dt) {
    const keys = ctx.keys;
    const fNow = !!keys.KeyF;
    const rNow = !!keys.KeyR;
    const cNow = !!keys.KeyC;
    const tapped = Boolean(takeMeleeTap?.());
    const fPressed = (fNow && !prevF) || tapped;
    const rPressed = rNow && !prevR;
    const cPressed = cNow && !prevC;
    prevF = fNow; prevR = rNow; prevC = cNow;

    pullCd = Math.max(0, pullCd - dt);
    specialCd = Math.max(0, specialCd - dt);
    meleeRecoverTimer = Math.max(0, meleeRecoverTimer - dt);
    calloutTimer = Math.max(0, calloutTimer - dt);
    pullChainTimer = Math.max(0, pullChainTimer - dt);

    if (ctx.grounded && !activeSpec) {
      airComboStep = 0;
    }

    if (!activeSpec) {
      if (comboResetTimer > 0) {
        comboResetTimer -= dt;
        sinceMeleeEnd += dt;
        if (comboResetTimer <= 0) {
          comboStep = 0;
          sinceMeleeEnd = 0;
        }
      }
      if (chainTimer > 0) {
        chainTimer -= dt;
        if (chainTimer <= 0) chainCount = 0;
      }
    }

    if (bufferTimer > 0) {
      bufferTimer -= dt;
      if (bufferTimer <= 0) {
        bufferedKind = null;
        bufferedHeavy = false;
      }
    }

    // Queue or trigger attacks (disabled inside the cathedral sanctuary)
    const inSanctuary = isInSanctuary(ctx.pos);
    if (inSanctuary) {
      if (activeSpec) cancel();
      hoverLockTarget = null;
      lockReticle.visible = false;
    } else {
      const reqKind = cPressed ? 'special' : rPressed ? 'pull' : fPressed ? 'melee' : null;
      const shiftHeld = !!(keys.ShiftLeft || keys.ShiftRight);
      if (reqKind) {
        if (!activeSpec) {
          startAttack(ctx, reqKind, shiftHeld);
        } else {
          const u = elapsed / activeSpec.duration;
          const whiffAdd = activeWhiffed && reqKind === 'melee' ? WHIFF_CANCEL_PENALTY : 0;
          const cancelAt = (activeSpec.kind === 'pull' && reqKind === 'melee'
            ? 0.54
            : (activeSpec.cancelAt ?? 0.65)) + whiffAdd;
          if (u >= cancelAt) {
            startAttack(ctx, reqKind, shiftHeld);
          } else {
            bufferedKind = reqKind;
            bufferedHeavy = shiftHeld;
            bufferTimer = BUFFER_TIME;
          }
        }
      }

      // Update target lock indicator for Web Sling & Pull
      hoverCheckTimer -= dt;
      if (hoverCheckTimer <= 0) {
        hoverCheckTimer = 0.08;
        _origin.set(ctx.pos.x, ctx.pos.y + 1.3, ctx.pos.z);
        hoverLockTarget = findAimTarget(46, 0.42, true, _origin);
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
    }

    // Push lightweight HUD state at ~20 Hz (or immediately on changes)
    hudTimer -= dt;
    if (hudTimer <= 0) {
      hudTimer = 0.05;
      emitHud(ctx);
    }

    if (!activeSpec) return false;

    // If the player started swinging/zipping, let swinging smoothly take over
    if (isSwinging?.()) {
      activeId = null;
      activeSpec = null;
      meleeRecoverTimer = 0;
      return false;
    }

    elapsed += dt;
    const u = Math.min(1, elapsed / activeSpec.duration);

    // Seamless Jump-Cancel out of launchers & finishers after cancel window so Ground -> Air chains feel buttery!
    if (ctx.jumpPressed && activeSpec.canJumpCancel && u >= (activeSpec.cancelAt ?? 0.68)) {
      activeId = null;
      activeSpec = null;
      bufferedKind = null;
      bufferedHeavy = false;
      bufferTimer = 0;
      meleeRecoverTimer = 0;
      return false;
    }

    // Keep pull target attached to moving entity while active, clamping to any intervening wall
    if (activeSpec.kind === 'pull' && pullHasTarget) {
      _origin.set(ctx.pos.x, ctx.pos.y + 1.3, ctx.pos.z);
      if (pullTargetRef) {
        pullTarget.set(
          pullTargetRef.pos.x,
          pullTargetRef.pos.y + (pullTargetRef.height ?? 1.5) * 0.58,
          pullTargetRef.pos.z,
        );
      }
      _losDir.subVectors(pullTarget, _origin);
      const pd = _losDir.length();
      const margin = pullTargetRef ? (pullTargetRef.radius ?? 0.6) + 0.2 : 0.06;
      if (pd > margin + 0.1) {
        _losDir.divideScalar(pd);
        const block = grid.raycast(_origin, _losDir, pd - margin);
        if (block) {
          pullTarget.copy(block.point).addScaledVector(block.normal, 0.03);
          pullTargetRef = null;
          pullHitSurface = true;
        }
      }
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
      const grip = Math.exp(-dt * (activeSpec.kind === 'dash' ? 5.5 : 8.5));
      ctx.vel.x *= grip;
      ctx.vel.z *= grip;
    } else applyDrag(ctx.vel, DRAG.SPREAD, dt);
    const gScale = activeSpec.kind === 'air_combo' ? 0.45 : 1.0;
    ctx.vel.y -= GRAVITY * gScale * dt;
    ctx.moveBody(ctx.vel.x * dt, ctx.vel.y * dt, ctx.vel.z * dt);

    // Aerial strike landing shockwave!
    if (activeSpec.kind === 'air' && ctx.grounded && !airSlammed && u > 0.2) {
      airSlammed = true;
      const charId = currentCharId();
      const style = getCharacterStyle(charId);
      _origin.set(ctx.pos.x, ctx.pos.y + 0.08, ctx.pos.z);
      vfx.triggerShockwave(_origin, charId, activeSpec.slash?.radius ?? 3.6, 0.55);
      audio?.attackHit?.(1.05, style.audioProfile);
      onShake?.(0.18);
      if (!hitFired) {
        hitFired = true;
        resolveHit(ctx);
      }
    }

    // Consume buffered follow-up right at cancel window
    const whiffAdd = activeWhiffed && bufferedKind === 'melee' ? WHIFF_CANCEL_PENALTY : 0;
    const cancelWindow = (activeSpec.kind === 'pull' && bufferedKind === 'melee'
      ? 0.54
      : (activeSpec.cancelAt ?? 0.65)) + whiffAdd;
    if (bufferedKind && u >= cancelWindow) {
      const next = bufferedKind;
      const nextHeavy = bufferedHeavy;
      bufferedKind = null;
      bufferedHeavy = false;
      bufferTimer = 0;
      startAttack(ctx, next, nextHeavy);
      return true;
    }

    if (elapsed >= activeSpec.duration) {
      if (activeSpec.isFinisher || activeSpec.kind === 'heavy' || activeSpec.kind === 'air' || activeSpec.kind === 'special') {
        meleeRecoverTimer = COMBO_END_RECOVER;
      }
      activeId = null;
      activeSpec = null;
      activeEmpowered = false;
      activeWhiffed = false;
      sinceMeleeEnd = 0;
      return false;
    }

    return true;
  }

  function emitHud(ctx) {
    if (!onCombatHud) return;
    const grounded = ctx.grounded;
    const charId = currentCharId();
    const kit = getKit(charId);
    const style = getCharacterStyle(charId);
    const pick = resolveNextMeleeId(ctx, kit, false);
    const meleeId = pick.id;
    const airMax = kit.airCombo?.length ?? 1;
    const groundMax = kit.melee.length;

    let meleeTag;
    if (pick.mode === 'pull_chain') meleeTag = 'Reel Chain';
    else if (pick.mode === 'dash') meleeTag = 'Dash Strike';
    else if (pick.mode === 'heavy') meleeTag = 'Heavy Branch';
    else if (!grounded) meleeTag = pick.mode === 'air_dive' ? 'Air Dive' : `Air ${airComboStep + 1}/${airMax}`;
    else meleeTag = `Hit ${comboStep + 1}/${groundMax}`;

    onCombatHud({
      charId,
      charName: style.name,
      accent: style.accentCss,
      secondary: style.secondaryCss,
      meleeLabel: getAttack(meleeId)?.label ?? 'Melee',
      meleeTag,
      pullLabel: getAttack(kit.pull)?.label ?? 'Web Pull',
      specialLabel: getAttack(kit.special)?.label ?? 'Special',
      comboStep: grounded ? comboStep : airComboStep,
      comboMax: grounded ? groundMax : airMax,
      chainCount: chainTimer > 0 ? chainCount : 0,
      isAir: !grounded,
      activeKind: activeSpec?.kind ?? null,
      pullCdFrac: pullCd > 0 ? Math.min(1, pullCd / PULL_COOLDOWN) : 0,
      specialCdFrac: specialCd > 0 ? Math.min(1, specialCd / specialMaxCd) : 0,
      meleeRecovering: meleeRecoverTimer > 0.02,
      pullNeedsWeb: Boolean(resources && !resources.canPull()),
      specialNeedsFocus: Boolean(resources && !resources.canSpecial()),
      heavyReady: Boolean(!resources || resources.heavyReady),
      hasLock: Boolean(hoverLockTarget),
      sanctuary: isInSanctuary(ctx.pos),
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
    activeEmpowered = false;
    activeWhiffed = false;
    meleeRecoverTimer = 0;
    bufferedKind = null;
    bufferedHeavy = false;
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
    get canDodgeCancel() { return Boolean(activeSpec) && elapsed >= 0.12; },
    /** True while a pullable target is near the aim (same check as the lock diamond). */
    get hasLock() { return Boolean(hoverLockTarget); },
    get facing() { return attackFacing; },
    get activeId() { return activeId; },
    get seq() { return seq; },
    get progress() { return activeSpec ? Math.min(1, elapsed / activeSpec.duration) : 0; },
    get pullTarget() { return activeSpec?.kind === 'pull' && pullHasTarget ? pullTarget : null; },
    get comboStep() { return comboStep; },
    get airComboStep() { return airComboStep; },
    get chainCount() { return chainCount; },
  };
}
