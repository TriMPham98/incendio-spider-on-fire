import * as THREE from 'three';
import { buildHero, lerpAngle } from '../player/hero.js';
import { createCharacterSkin } from '../player/characterRig.js';
import {
  createBossAuthority, AGGRO_ENABLED, attackEnd, ARENA, ATTACKS, BOSS_HIT, BOSS_SCALE, BOLT_DMG, DIVE_DMG,
} from './bossLogic.js';
import { createBossHud } from './bossHud.js';
import { getCharacterStyle } from '../player/attackData.js';
import { hitStopFor } from '../player/hitStop.js';
import { onAudioReady } from '../audio/bus.js';
import {
  createSilkTubeGeometry,
  createSilkMaterial,
  writeSilkTube,
  createWebSplatPool,
  createWebMistPool,
  getWebSilkStyle,
} from '../player/webVisuals.js';

// ===========================================================================
// Kingpin boss: the skinned model (driven by a hidden box rig, like the heroes),
// the fight's effects, the local hero's health and strikes, and the HUD.
//
// The fight itself lives in bossLogic.js. Online, the LAN server runs it and sends
// snapshots; offline, this module runs its own copy against the local hero. Each client
// judges the boss's attacks against its own hero only, and reports its strikes.
// ===========================================================================

const BOLT_SPEED = 120;
const BOLT_COOLDOWN = 0.3;
const BOLT_RANGE = 95;
const LOCK_ANGLE = 0.36; // radians off the camera axis that still lock onto him
const HERO_HP = 100;
const HURT_INVULN = 0.7;
const KO_DELAY = 1.3;
const KO_INVULN = 3;
const REGEN_DELAY = 5;
const REGEN_RATE = 6;
const SHIELD_R = new THREE.Vector3(4.8, 5.3, 4.8);
const SHIELD_Y = 3.9;
const CHEST = new THREE.Vector3(ARENA.x, ARENA.y + BOSS_HIT.chest, ARENA.z);

const COL_CELL = new THREE.Color(0xff7a1a);
const COL_CHARGED = new THREE.Color(0x4fe3ff);
const COL_SHIELD = new THREE.Color(0x58c8ff);

const damp = (cur, target, dt, rate) => cur + (target - cur) * (1 - Math.exp(-dt * rate));
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// ---------------------------------------------------------------- materials
function discMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 1 }, uR: { value: 0 }, uBand: { value: 1.5 }, uFill: { value: 0 },
      uAlpha: { value: 1 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(0xff5a1a) },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uScale, uR, uBand, uFill, uAlpha, uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float d = length(vUv * 2.0 - 1.0) * uScale;
        float ring = smoothstep(uBand, 0.0, abs(d - uR));
        float inside = 1.0 - smoothstep(uR - 0.4, uR, d);
        float stripes = 0.5 + 0.5 * sin(d * 2.2 - uTime * 9.0);
        float a = ring + uFill * inside * (0.22 + 0.18 * stripes);
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * (1.0 + ring), a * uAlpha);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2,
  });
}

function shieldMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: COL_SHIELD.clone() }, uHit: { value: 0 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vP = position; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime, uAlpha, uHit; uniform vec3 uColor; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float hex = abs(sin(vP.y * 16.0 - uTime * 2.5) * sin(atan(vP.z, vP.x) * 14.0 + uTime));
        float a = (0.05 + f * 0.85 + step(0.92, hex) * 0.18 * (0.4 + f)) * uAlpha + uHit * 0.35;
        gl_FragColor = vec4(uColor * (0.7 + f * 1.6) + vec3(uHit), a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
  });
}

const glowMat = (color, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
});

// ---------------------------------------------------------------- audio
function createBossAudio() {
  // Rides the shared mixer: honours Mute, goes through the master limiter, and its
  // slams ring off the same Times Square canyon as the city.
  let ctx = null, noise = null, out = null, wet = null;
  onAudioReady((bus) => {
    ctx = bus.ctx;
    noise = bus.getWhiteNoise();
    out = bus.buses.boss;
    wet = ctx.createGain();
    wet.gain.value = 0.16;
    wet.connect(bus.canyonSend);
  });
  const ready = () => ctx && ctx.state === 'running';
  // short linear attack so nothing starts at full gain (no clicks)
  function env(g, t, peak, dur, attack = 0.006) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  }
  function boom(strength = 1, freq = 140) {
    if (!ready()) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(freq * 6, t);
    lp.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 0.9);
    const g = ctx.createGain(); env(g, t, 0.55 * strength, 1.1, 0.008);
    src.connect(lp).connect(g);
    g.connect(out); g.connect(wet);
    src.start(t); src.stop(t + 1.2);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(freq * 0.6, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.6);
    const og = ctx.createGain(); env(og, t, 0.5 * strength, 0.7, 0.008);
    o.connect(og).connect(out); o.start(t); o.stop(t + 0.75);
  }
  function tone(f0, f1, dur, vol = 0.15, type = 'sawtooth') {
    if (!ready()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); env(g, t, vol, dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  return {
    boom,
    zap: () => tone(1400, 260, 0.14, 0.08, 'square'),
    ping: () => tone(500, 1500, 0.25, 0.1, 'triangle'),
    clank: () => tone(320, 180, 0.12, 0.08, 'square'),
    roar: () => { boom(0.7, 60); tone(90, 45, 1.6, 0.18); },
    hurt: () => tone(220, 90, 0.25, 0.14),
  };
}

// ---------------------------------------------------------------- boss pose
const POSE_KEYS = ['lArm', 'rArm', 'lArmZ', 'rArmZ', 'lFore', 'rFore', 'lLeg', 'rLeg', 'lKnee', 'rKnee', 'lean', 'twist', 'bob', 'headX', 'fall'];
const blankPose = () => Object.fromEntries(POSE_KEYS.map((k) => [k, 0]));

/** Target pose for the box rig from the fight state; returns the spring rate. */
function bossPose(T, snap, tm, atk, time) {
  for (const k of POSE_KEYS) T[k] = 0;
  const br = Math.sin(time * 1.6);
  // relaxed stance: arms off the belly, a heavy breath
  T.lArm = -0.12 + br * 0.03; T.rArm = -0.12 + br * 0.03;
  T.lArmZ = -0.18; T.rArmZ = 0.18; T.lFore = -0.55; T.rFore = -0.55;
  T.bob = br * 0.012; T.lean = 0.04;
  let rate = 7;
  const st = snap?.st ?? 'dormant';

  if (st === 'dormant') {
    // arms folded, waiting
    T.lArm = -0.55; T.rArm = -0.55; T.lArmZ = 0.45; T.rArmZ = -0.45; T.lFore = -1.75; T.rFore = -1.75;
    T.headX = 0.08;
  } else if (st === 'intro' || st === 'recover') {
    // a roar: arms thrown wide, chest out, head back
    const k = smooth(tm / 0.8);
    T.lArm = -0.7 * k; T.rArm = -0.7 * k; T.lArmZ = -1.25 * k; T.rArmZ = 1.25 * k;
    T.lFore = -0.35; T.rFore = -0.35; T.lean = -0.22 * k; T.headX = -0.45 * k;
    T.bob = st === 'recover' ? -0.35 * (1 - k) : 0;
    rate = 6;
  } else if (st === 'stunned') {
    // dropped to his knees, head hung
    T.lLeg = -1.35; T.lKnee = 1.75; T.rLeg = 0.35; T.rKnee = 1.9;
    T.bob = -0.42 + br * 0.015; T.lean = 0.55; T.headX = 0.45;
    T.lArm = -0.25; T.rArm = -0.25; T.lArmZ = -0.1; T.rArmZ = 0.1; T.lFore = -0.3; T.rFore = -0.3;
    rate = 5;
  } else if (st === 'defeated') {
    T.lLeg = -1.35; T.lKnee = 1.75; T.rLeg = 0.35; T.rKnee = 1.9;
    T.bob = -0.42; T.lean = 0.7; T.headX = 0.5;
    T.lArmZ = -0.35; T.rArmZ = 0.35;
    T.fall = tm > 1.4 ? 1.42 : 0;
    rate = tm > 1.4 ? 2.4 : 5;
  }

  if (atk && (st === 'shielded' || st === 'stunned' || st === 'recover')) {
    const age = atk.age, w = atk.wind;
    const winding = age < w;
    if (atk.k === 'slam') {
      if (winding) {
        T.lArm = -2.9; T.rArm = -2.9; T.lArmZ = 0.15; T.rArmZ = -0.15; T.lFore = -0.4; T.rFore = -0.4;
        T.lean = -0.25; T.headX = -0.2; T.bob = 0.04;
        rate = 9;
      } else {
        T.lArm = -0.75; T.rArm = -0.75; T.lArmZ = 0.1; T.rArmZ = -0.1; T.lFore = -0.15; T.rFore = -0.15;
        T.lean = 0.7; T.bob = -0.3; T.lLeg = -0.55; T.rLeg = -0.55; T.lKnee = 1.05; T.rKnee = 1.05; T.headX = 0.15;
        rate = 24;
      }
    } else if (atk.k === 'throw') {
      if (winding) {
        T.rArm = 0.9; T.rArmZ = 0.65; T.rFore = -1.5; T.twist = 0.55; T.lean = -0.15; T.lArm = -0.7;
        rate = 10;
      } else {
        T.rArm = -2.2; T.rArmZ = 0.2; T.rFore = -0.1; T.twist = -0.5; T.lean = 0.35; T.lArm = 0.3;
        rate = 26;
      }
    } else if (atk.k === 'sweep') {
      if (winding) {
        T.twist = 1.0; T.rArm = -1.2; T.rArmZ = 1.35; T.rFore = -0.2; T.lean = 0.05; T.lLeg = -0.3; T.lKnee = 0.5;
        rate = 10;
      } else {
        T.twist = -1.3; T.rArm = -1.35; T.rArmZ = 1.5; T.rFore = -0.1; T.lean = 0.2; T.rLeg = -0.3; T.rKnee = 0.5;
        rate = 28;
      }
    }
  }
  return rate;
}

function applyPose(rig, P) {
  rig.armL.pivot.rotation.set(P.lArm, 0, P.lArmZ);
  rig.armR.pivot.rotation.set(P.rArm, 0, P.rArmZ);
  rig.armL.fore.rotation.x = P.lFore;
  rig.armR.fore.rotation.x = P.rFore;
  rig.legL.pivot.rotation.x = P.lLeg;
  rig.legR.pivot.rotation.x = P.rLeg;
  rig.legL.shin.rotation.x = Math.max(0, P.lKnee);
  rig.legR.shin.rotation.x = Math.max(0, P.rKnee);
  rig.torso.rotation.set(P.lean, P.twist, 0);
  rig.head.rotation.x = P.headX;
  rig.hips.position.y = 0.95 + P.bob;
  rig.group.rotation.x = P.fall;
  rig.group.position.set(0, 0, 0);
}

// ===========================================================================
export function createBoss({ scene, camera, player, multiplayer, onHitMarker, onHitStop }) {
  let aimLock = false; // aim is on Kingpin during the fight, drives the reticle
  const hud = createBossHud();
  const sfx = createBossAudio();
  const local = createBossAuthority();

  // ------------------------------------------------------------ the model
  const rig = buildHero({ seam: 0xff2a2a, seamEmissive: 0xff1a1a, visor: 0xffffff, visorEmissive: 0xffffff });
  const root = new THREE.Group();
  root.position.set(ARENA.x, ARENA.y, ARENA.z);
  root.scale.setScalar(BOSS_SCALE);
  root.visible = false; // lazy-loaded when the player nears the arena or the fight starts
  root.add(rig.group);
  scene.add(root);
  let skinMats = [];
  let modelRequested = false;
  const skin = createCharacterSkin(rig, {
    onChange: (id) => {
      skinMats = [];
      root.visible = true;
      if (!id) return;
      rig.group.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m.emissive && !skinMats.includes(m)) { m.userData.baseEmissive = m.emissive.clone(); skinMats.push(m); }
        }
      });
    },
  });
  function ensureModel() {
    if (modelRequested) return;
    modelRequested = true;
    skin.set('kingpin');
  }
  const pose = blankPose();
  const poseT = blankPose();
  const shown = blankPose(); // pose plus flinch
  let hurtGlow = 0;

  // A blow knocks his trunk and head away from it and a spring brings them back, on top of
  // whatever he is doing. Never changes his attacks.
  const flinch = { back: 0, backV: 0, side: 0, sideV: 0 };
  function recoil(power, x, z) {
    const s = Math.sin(root.rotation.y), c = Math.cos(root.rotation.y);
    const dx = x - ARENA.x, dz = z - ARENA.z, d = Math.hypot(dx, dz) || 1;
    flinch.backV += 7 * power * (dx * s + dz * c) / d;
    flinch.sideV += 7 * power * ((dx * c - dz * s) / d + (Math.random() - 0.5) * 0.8);
  }
  function applyFlinch(dt) {
    for (const k of ['back', 'side']) {
      flinch[`${k}V`] -= (170 * flinch[k] + 15 * flinch[`${k}V`]) * dt;
      flinch[k] = THREE.MathUtils.clamp(flinch[k] + flinch[`${k}V`] * dt, -0.6, 0.6);
    }
    Object.assign(shown, pose);
    shown.lean -= flinch.back;
    shown.headX -= flinch.back * 0.9;
    shown.twist += flinch.side;
    shown.lArmZ -= Math.abs(flinch.back) * 0.5;
    shown.rArmZ += Math.abs(flinch.back) * 0.5;
  }

  // ------------------------------------------------------------ shield
  const shield = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), shieldMaterial());
  shield.scale.copy(SHIELD_R);
  shield.position.set(ARENA.x, ARENA.y + SHIELD_Y, ARENA.z);
  shield.renderOrder = 5;
  shield.visible = false;
  scene.add(shield);
  let shieldAmt = 0;

  // ------------------------------------------------------------ power cells
  const UP = new THREE.Vector3(0, 1, 0);
  const cellGeo = new THREE.OctahedronGeometry(0.85, 0);
  const haloGeo = new THREE.TorusGeometry(1.7, 0.07, 8, 48);
  const pillarGeo = new THREE.CylinderGeometry(0.12, 0.12, 1, 8, 1, true).translate(0, -0.5, 0);
  const beamGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 6, 1, true).translate(0, 0.5, 0);
  const cellViews = [];
  function cellView(i) {
    let v = cellViews[i];
    if (v) return v;
    const color = COL_CELL.clone();
    const group = new THREE.Group();
    const core = new THREE.Mesh(cellGeo, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    const halo = new THREE.Mesh(haloGeo, glowMat(color, 0.9));
    const halo2 = new THREE.Mesh(haloGeo, halo.material);
    halo2.rotation.x = Math.PI / 2;
    const pillar = new THREE.Mesh(pillarGeo, glowMat(color, 0.18));
    const beam = new THREE.Mesh(beamGeo, glowMat(color, 0.45));
    beam.frustumCulled = false;
    group.add(core, halo, halo2, pillar);
    scene.add(group, beam);
    v = { group, core, halo, halo2, pillar, beam, color, spin: Math.random() * 6 };
    cellViews[i] = v;
    return v;
  }

  // ------------------------------------------------------------ pooled effects
  const discGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const discs = [];
  function takeDisc() {
    let d = discs.find((x) => !x.visible);
    if (!d) {
      d = new THREE.Mesh(discGeo, discMaterial());
      d.renderOrder = 4;
      d.frustumCulled = false;
      scene.add(d);
      discs.push(d);
    }
    d.visible = true;
    return d;
  }
  function setDisc(d, x, y, z, scale, r, { band = 1.5, fill = 0, alpha = 1, color = 0xff5a1a } = {}) {
    d.position.set(x, y, z);
    d.scale.setScalar(scale);
    const u = d.material.uniforms;
    u.uScale.value = scale; u.uR.value = r; u.uBand.value = band; u.uFill.value = fill; u.uAlpha.value = alpha;
    u.uColor.value.set(color);
    u.uTime.value = time;
  }

  const carBodyGeo = new THREE.BoxGeometry(2.0, 0.85, 4.3);
  const carCabGeo = new THREE.BoxGeometry(1.75, 0.65, 2.1).translate(0, 0.72, -0.2);
  const carMat = new THREE.MeshStandardMaterial({ color: 0xf7b801, roughness: 0.45, metalness: 0.3 });
  const cabMat = new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.2, metalness: 0.6 });
  const cars = [];
  function takeCar() {
    let c = cars.find((x) => !x.visible);
    if (!c) {
      c = new THREE.Group();
      const body = new THREE.Mesh(carBodyGeo, carMat);
      const cab = new THREE.Mesh(carCabGeo, cabMat);
      body.castShadow = cab.castShadow = true;
      c.add(body, cab);
      scene.add(c);
      cars.push(c);
    }
    c.visible = true;
    return c;
  }

  const blastGeo = new THREE.SphereGeometry(1, 20, 14);
  const blasts = []; // { mesh, t, life, size }
  function blast(x, y, z, size, color = 0xff7a2a, life = 0.55) {
    let b = blasts.find((e) => !e.mesh.visible);
    if (!b) {
      b = { mesh: new THREE.Mesh(blastGeo, glowMat(color, 1)) };
      scene.add(b.mesh);
      blasts.push(b);
    }
    b.mesh.material.color.set(color);
    b.mesh.position.set(x, y, z);
    b.mesh.visible = true;
    b.t = 0; b.life = life; b.size = size;
  }

  const BOLT_SEGS = 8;
  const boltGeo = new THREE.IcosahedronGeometry(0.095, 1);
  boltGeo.scale(0.85, 0.85, 1.85); // aerodynamic stretched liquid-silk bolus
  const boltSplats = createWebSplatPool(scene, 4);
  const boltMist = createWebMistPool(scene, 48);
  const boltPts = Array.from({ length: BOLT_SEGS + 1 }, () => new THREE.Vector3());
  const bolts = []; // { mesh, trail, trailMat, from, to, t, dur, charId, onHit }
  function takeBolt() {
    let b = bolts.find((x) => !x.mesh.visible);
    if (!b) {
      const trailGeo = createSilkTubeGeometry(BOLT_SEGS, 5);
      const trailMat = createSilkMaterial({ isWisp: false, depthWrite: false });
      const headMat = new THREE.MeshStandardMaterial({
        color: 0xf0f4f8, roughness: 0.36, metalness: 0.02,
      });
      const trail = new THREE.Mesh(trailGeo, trailMat);
      trail.frustumCulled = false;
      b = {
        mesh: new THREE.Mesh(boltGeo, headMat),
        trail,
        trailMat,
        from: new THREE.Vector3(), to: new THREE.Vector3(),
        charId: 'peter',
      };
      scene.add(b.mesh, b.trail);
      bolts.push(b);
    }
    b.mesh.visible = b.trail.visible = true;
    return b;
  }

  // ------------------------------------------------------------ hero state
  let heroHp = HERO_HP;
  let invuln = 0;
  let sinceHurt = 99;
  let koT = -1;
  let shake = 0;
  let boltCd = 0;
  let airborne = false;
  let peakFall = 0;
  let lastShieldToast = -9;

  // ------------------------------------------------------------ fight state
  let netSnap = null;
  let netAt = 0;
  let wasOnline = false;
  let prevSt = 'dormant';
  let prevPh = 0;
  let prevCellsDone = 0;
  let time = 0;
  const atkViews = new Map(); // id -> { kind, disc, disc2, car, prev, hit, done }
  const fireKey = { down: false };

  multiplayer.setOnBoss((s) => { netSnap = s; netAt = performance.now(); });

  const online = () => multiplayer.online;
  function sendHit(dmg) {
    if (online()) multiplayer.send({ type: 'boss-hit', dmg });
    else local.hit(dmg);
  }
  function restart() {
    if (online()) multiplayer.send({ type: 'boss-restart' });
    else local.restart();
  }

  window.addEventListener('keydown', (e) => {
    if (e.target?.matches?.('input, textarea')) return;
    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && current?.st === 'defeated' && current.tm > 3) restart();
  });

  let current = null; // the snapshot shown this frame
  let since = 0; // seconds since it was taken

  // ------------------------------------------------------------ helpers
  const heroPos = player.object.position;
  const _v = new THREE.Vector3();
  const _w = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _from = new THREE.Vector3();

  function hurt(amount, fromX, fromZ, push, lift) {
    if (invuln > 0 || koT >= 0 || player.dodging) return;
    heroHp -= amount;
    sinceHurt = 0;
    invuln = HURT_INVULN;
    shake = Math.max(shake, 0.35);
    hud.damageFlash(0.55 + amount / 60);
    sfx.hurt();
    onHitStop?.(0.07);
    const dx = heroPos.x - fromX, dz = heroPos.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    player.knock((dx / d) * push, lift, (dz / d) * push);
    if (heroHp <= 0) {
      heroHp = 0;
      koT = 0;
      hud.setKO(true);
      hud.banner('Knocked out', 'Back on your feet in a moment...', KO_DELAY + 0.6);
    }
  }

  function engaged(st) { return st !== 'dormant' && st !== 'defeated'; }

  // ------------------------------------------------------------ strikes
  function fireBolt() {
    boltCd = BOLT_COOLDOWN;
    camera.getWorldDirection(_dir);
    _from.set(heroPos.x, heroPos.y + 1.35, heroPos.z);
    const st = current?.st ?? 'dormant';
    _v.copy(CHEST).sub(camera.position);
    const camDist = _v.length();
    const lock = camDist < BOLT_RANGE && _v.normalize().dot(_dir) > Math.cos(LOCK_ANGLE);
    const charId = player.character;
    const silk = getWebSilkStyle(charId);
    const b = takeBolt();
    b.charId = charId;
    b.mesh.material.color.setRGB(silk.baseColor[0], silk.baseColor[1], silk.baseColor[2]);
    b.trailMat.uniforms.uBaseColor.value.set(silk.baseColor[0], silk.baseColor[1], silk.baseColor[2]);
    b.trailMat.uniforms.uSheenColor.value.set(silk.sheenColor[0], silk.sheenColor[1], silk.sheenColor[2]);
    b.trailMat.uniforms.uRoughness.value = silk.roughness;
    b.trailMat.uniforms.uTwist.value = silk.twist;
    b.from.copy(_from);
    b.onHit = null;
    if (lock) {
      // strike the shield's skin or his body, on the side facing the hero
      _w.set(_from.x - CHEST.x, 0, _from.z - CHEST.z).normalize();
      const shielded = st === 'shielded' || st === 'intro' || st === 'recover';
      const r = shielded ? SHIELD_R.x : BOSS_HIT.radius * 0.7;
      b.to.copy(CHEST).addScaledVector(_w, r);
      b.to.y += (Math.random() - 0.5) * 1.2;
      const hitNormal = _w.clone();
      b.onHit = () => {
        boltSplats.spawn(b.to, hitNormal, { charId, scale: 0.8, life: 2.2, pinned: false });
        boltMist.emitImpact(b.to, hitNormal, 10);
        const s = current?.st;
        if (s === 'stunned') {
          sendHit(BOLT_DMG);
          hurtGlow = 1;
          recoil(0.35, b.to.x, b.to.z);
          onHitMarker?.();
          sfx.clank();
        } else if (s === 'shielded' || s === 'intro' || s === 'recover') {
          shield.material.uniforms.uHit.value = 0.6;
          blast(b.to.x, b.to.y, b.to.z, 0.9, 0x7fe0ff, 0.25);
          if (time - lastShieldToast > 3) {
            lastShieldToast = time;
            hud.toast(current.mode === 'coop' ? 'Shielded: charge the power cells together' : 'Shielded: reach the power cells');
          }
        }
      };
    } else {
      b.to.copy(camera.position).addScaledVector(_dir, 60);
    }
    _v.subVectors(b.to, b.from);
    boltMist.emitMuzzle(b.from, _v, null, 8);
    b.t = 0;
    b.dur = Math.max(0.05, b.from.distanceTo(b.to) / BOLT_SPEED);
    sfx.zap();
  }

  function checkDive(st, dt) {
    const g = player.grounded;
    const vy = player.velocity.y;
    if (!g) {
      airborne = true;
      peakFall = Math.max(peakFall, -vy);
      return;
    }
    if (airborne && peakFall > 16) {
      const d = Math.hypot(heroPos.x - ARENA.x, heroPos.z - ARENA.z);
      if (d < 10) {
        blast(heroPos.x, heroPos.y + 0.5, heroPos.z, 4, 0xff8a3a, 0.5);
        shake = Math.max(shake, 0.4);
        sfx.boom(0.6, 200);
        if (st === 'stunned') {
          sendHit(DIVE_DMG);
          hurtGlow = 1;
          recoil(1, heroPos.x, heroPos.z);
          onHitMarker?.();
          onHitStop?.(0.1);
          hud.toast('DIVE SLAM!', 0.9);
        }
      }
    }
    airborne = false;
    peakFall = 0;
    void dt;
  }

  // ------------------------------------------------------------ attacks
  function updateAttacks(atks) {
    const seen = new Set();
    for (const a of atks) {
      seen.add(a.id);
      const age = a.age + since;
      let v = atkViews.get(a.id);
      if (!v) {
        v = { prev: age, hit: false };
        atkViews.set(a.id, v);
        if (a.k === 'slam') { sfx.roar(); }
      }
      const prev = v.prev;
      v.prev = age;
      const w = a.wind;
      if (a.k === 'slam') {
        const S = ATTACKS.slam;
        v.disc ??= takeDisc();
        const r = Math.max(0, (age - w) * S.speed);
        if (age < w) {
          // telegraph: his feet glow, the ring is about to go
          setDisc(v.disc, ARENA.x, ARENA.y + 0.06, ARENA.z, 8, 6 * smooth(age / w), { band: 0.6, fill: 1, alpha: 0.8 });
        } else {
          if (prev < w) { sfx.boom(1.1, 90); shake = Math.max(shake, 0.25); blast(ARENA.x, ARENA.y + 0.5, ARENA.z, 6, 0xff7a2a, 0.45); }
          const fade = 1 - smooth((r - S.maxR * 0.75) / (S.maxR * 0.25));
          setDisc(v.disc, ARENA.x, ARENA.y + 0.06, ARENA.z, S.maxR + 3, r, { band: S.band, alpha: fade });
          const r0 = Math.max(0, (prev - w) * S.speed);
          const d = Math.hypot(heroPos.x - ARENA.x, heroPos.z - ARENA.z);
          if (!v.hit && d > r0 - S.band && d < r + S.band && heroPos.y - ARENA.y < S.maxY) {
            v.hit = true;
            hurt(S.dmg, ARENA.x, ARENA.z, 9, 10);
          }
        }
      } else if (a.k === 'throw') {
        const T = ATTACKS.throw;
        v.disc ??= takeDisc();
        const u = (age - w) / T.flight;
        // landing zone telegraph from the moment he winds up
        const warn = smooth((age) / (w + T.flight));
        setDisc(v.disc, a.tx, a.ty - 0.85, a.tz, T.radius + 1, T.radius, { band: 0.5, fill: 0.6 + warn, alpha: 0.35 + warn * 0.65, color: 0xff2a2a });
        if (u >= 0 && u < 1) {
          v.car ??= takeCar();
          const H = 5 + Math.hypot(a.tx - a.ox, a.tz - a.oz) * 0.12;
          v.car.position.set(
            a.ox + (a.tx - a.ox) * u,
            a.oy + (a.ty - a.oy) * u + H * 4 * u * (1 - u),
            a.oz + (a.tz - a.oz) * u,
          );
          v.car.rotation.set(u * 7, Math.atan2(a.tx - a.ox, a.tz - a.oz), u * 3);
        } else if (v.car) {
          v.car.visible = false;
          v.car = null;
        }
        if (prev < w + T.flight && age >= w + T.flight) {
          blast(a.tx, a.ty, a.tz, T.radius, 0xff6a1a, 0.6);
          sfx.boom(0.9 / (1 + heroPos.distanceTo(_v.set(a.tx, a.ty, a.tz)) / 40));
          const dd = Math.hypot(heroPos.x - a.tx, heroPos.y + 0.9 - a.ty, heroPos.z - a.tz);
          if (dd < 25) shake = Math.max(shake, 0.3 * (1 - dd / 25));
          if (!v.hit && dd < T.radius) {
            v.hit = true;
            hurt(T.dmg, a.tx, a.tz, 14, 8);
          }
        }
      } else if (a.k === 'sweep') {
        const S = ATTACKS.sweep;
        v.disc ??= takeDisc();
        const strike = w + S.dur * 0.4;
        const k = age < w ? smooth(age / w) : 1 - smooth((age - strike) / 0.4);
        setDisc(v.disc, ARENA.x, ARENA.y + 0.07, ARENA.z, S.radius + 1, S.radius, {
          band: 0.6, fill: age < w ? 0.5 + k : 2, alpha: Math.max(0, k), color: 0xff3a1a,
        });
        if (prev < strike && age >= strike) {
          sfx.boom(0.6, 260);
          const d = Math.hypot(heroPos.x - ARENA.x, heroPos.z - ARENA.z);
          if (!v.hit && d < S.radius && heroPos.y - ARENA.y < S.maxY) {
            v.hit = true;
            hurt(S.dmg, ARENA.x, ARENA.z, 24, 7);
          }
        }
      }
      if (age > attackEnd(a) + 0.3) dropView(v);
    }
    for (const [id, v] of atkViews) {
      if (!seen.has(id)) { dropView(v); atkViews.delete(id); }
    }
  }
  function dropView(v) {
    if (v.disc) { v.disc.visible = false; v.disc = null; }
    if (v.car) { v.car.visible = false; v.car = null; }
  }
  function clearAttacks() {
    for (const v of atkViews.values()) dropView(v);
    atkViews.clear();
  }

  // ------------------------------------------------------------ cells
  function updateCells(cells, st, dt) {
    let done = 0;
    for (let i = 0; i < Math.max(cells.length, cellViews.length); i++) {
      const c = cells[i];
      const v = cellView(i);
      const show = !!c && (c[3] === 1 || c[3] === 2) && st === 'shielded';
      v.group.visible = v.beam.visible = show;
      if (c && c[3] === 3) done++;
      if (!show) continue;
      const [x, y, z, state, charge] = c;
      v.group.position.set(x, y + Math.sin(time * 2 + i) * 0.25, z);
      v.color.copy(state === 2 ? COL_CHARGED : COL_CELL);
      v.core.material.color.copy(v.color);
      v.halo.material.color.copy(v.color);
      v.pillar.material.color.copy(v.color);
      v.beam.material.color.copy(v.color);
      v.spin += dt * (state === 2 ? 5 : 1.6);
      v.core.rotation.set(0, v.spin, 0);
      v.halo.rotation.set(time * 0.7, v.spin * 0.5, 0);
      const pulse = 1 + Math.sin(time * 6) * 0.08;
      v.halo.scale.setScalar(state === 2 ? 0.75 + 0.35 * (charge / (current.sync || 8)) : pulse);
      v.pillar.scale.set(1, Math.max(0.1, y - 0.1), 1);
      // power line from the cell into the shield
      _v.set(ARENA.x, ARENA.y + SHIELD_Y + 2, ARENA.z).sub(v.group.position);
      const len = _v.length();
      v.beam.position.copy(v.group.position);
      v.beam.quaternion.setFromUnitVectors(UP, _v.divideScalar(len));
      v.beam.scale.set(1, len, 1);
      v.beam.material.opacity = 0.3 + 0.2 * Math.sin(time * 9 + i);
    }
    return done;
  }

  // ------------------------------------------------------------ HUD
  const _p = new THREE.Vector3();
  const markers = [];
  function project(x, y, z, text, kind) {
    _p.set(x, y, z);
    const dist = _p.distanceTo(camera.position);
    _p.project(camera);
    const W = window.innerWidth, H = window.innerHeight;
    const behind = _p.z > 1;
    let sx = (_p.x * 0.5 + 0.5) * W, sy = (-_p.y * 0.5 + 0.5) * H;
    if (behind) { sx = W - sx; sy = H - sy; }
    const m = 36;
    let edge = behind || sx < m || sx > W - m || sy < m || sy > H - m;
    if (edge) {
      // pin to the screen border along the direction from the centre
      let dx = sx - W / 2, dy = sy - H / 2;
      if (behind && Math.abs(dx) < 1 && Math.abs(dy) < 1) dy = 1;
      const s = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - m) / Math.abs(dy || 1e-6));
      sx = W / 2 + dx * s; sy = H / 2 + dy * s;
      edge = true;
    }
    markers.push({ x: sx, y: sy, text: text ? `${text} ${Math.round(dist)}m` : `${Math.round(dist)}m`, kind, edge });
  }

  function statusLine(s, st, cellsDone) {
    const cellPips = () => `<span class="bh-cells">${s.cells.map((c) =>
      `<span class="bh-cell ${c[3] === 3 ? 'done' : c[3] === 2 ? 'charged' : c[3] === 1 ? 'lit' : ''}"></span>`).join('')}</span>`;
    if (st === 'dormant') return '';
    if (st === 'intro') return 'The Kingpin of Crime steps out...';
    if (st === 'recover') return 'He is back on his feet, and angrier';
    if (st === 'stunned') {
      const left = Math.max(0, Math.ceil(s.dur - s.tm - since));
      return `Shield down! Attack (F melee · R web pull · C special) or dive-slam: ${left}s`;
    }
    if (st === 'shielded') {
      if (s.mode === 'solo') return `Break his shield: power cell ${Math.min(cellsDone + 1, s.cells.length)} of ${s.cells.length} ${cellPips()}`;
      const charged = s.cells.filter((c) => c[3] === 2).length;
      return `Charge every cell within ${s.sync}s of each other: ${charged} of ${s.cells.length} ${cellPips()}`;
    }
    return '';
  }

  // ------------------------------------------------------------ update
  function update(dt, started) {
    time += dt;
    const isOnline = online();
    if (isOnline !== wasOnline) {
      clearAttacks();
      wasOnline = isOnline;
    }
    if (isOnline) {
      current = netSnap;
      since = netSnap ? Math.min(0.5, (performance.now() - netAt) / 1000) : 0;
    } else {
      if (started) {
        const v = player.velocity;
        local.tick(dt, [{ id: 'local', x: heroPos.x, y: heroPos.y, z: heroPos.z, vx: v.x, vy: v.y, vz: v.z }]);
      }
      current = local.snapshot();
      since = 0;
    }
    const s = current ?? { st: 'dormant', ph: 0, hp: 1, mhp: 1, tm: 0, yaw: 0, cells: [], atk: [], mode: 'solo' };
    const st = s.st;
    const tm = s.tm + since;

    // transitions
    if (st !== prevSt) {
      if (st === 'intro') { hud.banner('Kingpin', 'The Kingpin of Crime wants his city back', 3.4); sfx.roar(); shake = Math.max(shake, 0.3); }
      else if (st === 'shielded') {
        hud.banner(
          s.ph === 0 ? 'Break the shield' : `Phase ${s.ph + 1}`,
          s.mode === 'coop'
            ? `${s.cells.length} power cells feed his shield. Touch them all within ${s.sync}s of each other.`
            : `Power cells feed his shield. Reach each one as it lights up.`,
          4,
        );
      } else if (st === 'stunned') {
        hud.banner('Shield down!', 'Strike with F melee, R web pull, or C special!', 2.6);
        sfx.boom(0.8, 300);
        blast(shield.position.x, shield.position.y, shield.position.z, 6.5, 0x7fe0ff, 0.7);
      } else if (st === 'recover' && s.ph !== prevPh) {
        hud.banner(`Phase ${s.ph + 1} of 3`, s.ph === 2 ? 'Last stand: he throws everything he has' : 'He hits harder now', 2.6);
        sfx.roar();
      } else if (st === 'defeated') {
        hud.banner('Kingpin defeated', '', 2.4);
        sfx.boom(1.2, 50);
        shake = Math.max(shake, 0.5);
      } else if (st === 'dormant' && prevSt !== 'dormant') {
        clearAttacks();
      }
      prevSt = st;
      prevPh = s.ph;
    }

    // Lazy-load the 20 MB Kingpin GLB only once the player enters the game and nears the arena (or the fight starts).
    if (!modelRequested && (st !== 'dormant' || (started && Math.hypot(heroPos.x - ARENA.x, heroPos.z - ARENA.z) < 95))) {
      ensureModel();
    }

    // model
    if (root.visible) {
      root.rotation.y = lerpAngle(root.rotation.y, s.yaw, 1 - Math.exp(-dt * (st === 'shielded' ? 3.5 : 1.5)));
      let act = null;
      let bestAge = Infinity;
      for (let i = 0; i < s.atk.length; i++) {
        const a = s.atk[i];
        const age = a.age + since;
        if (age >= 0 && age < a.wind + 0.75 && age < bestAge) {
          bestAge = age;
          act = { k: a.k, wind: a.wind, age };
        }
      }
      const rate = bossPose(poseT, s, tm, act, time);
      for (const k of POSE_KEYS) pose[k] = damp(pose[k], poseT[k], dt, rate);
      applyFlinch(dt);
      applyPose(rig, shown);
      const down = st === 'stunned' || st === 'defeated'; // on his knees: feet trail free
      rig.contact.feet.fill(down ? 0 : 1);
      for (const h of rig.contact.hands) h.shape = act ? 'fist' : 'relax';
      skin.update(dt);

      hurtGlow = Math.max(0, hurtGlow - dt * 5);
      for (const m of skinMats) {
        m.emissive.copy(m.userData.baseEmissive).lerp(COL_CELL, hurtGlow * 0.8);
      }
    }

    // shield
    const shieldOn = st === 'shielded' || st === 'intro' || (st === 'recover' && tm > 0.8);
    shieldAmt = damp(shieldAmt, shieldOn ? 1 : 0, dt, shieldOn ? 3 : 8);
    shield.visible = shieldAmt > 0.01;
    const su = shield.material.uniforms;
    su.uTime.value = time;
    su.uAlpha.value = shieldAmt * (0.85 + 0.15 * Math.sin(time * 13));
    su.uHit.value = Math.max(0, su.uHit.value - dt * 3);
    shield.scale.copy(SHIELD_R).multiplyScalar(0.6 + 0.4 * shieldAmt);

    const cellsDone = updateCells(s.cells, st, dt);
    if (st === 'shielded' && cellsDone > prevCellsDone) { sfx.ping(); hud.toast('Power cell down', 0.9); }
    prevCellsDone = st === 'shielded' ? cellsDone : 0;
    updateAttacks(engaged(st) ? s.atk : []);

    // the hero
    if (koT >= 0) {
      koT += dt;
      if (koT > KO_DELAY) {
        player.respawn();
        heroHp = HERO_HP;
        invuln = KO_INVULN;
        koT = -1;
        hud.setKO(false);
      }
    } else if (started) {
      invuln = Math.max(0, invuln - dt);
      sinceHurt += dt;
      if (sinceHurt > REGEN_DELAY) heroHp = Math.min(HERO_HP, heroHp + REGEN_RATE * dt);
      boltCd -= dt;
      if (fireKey.down && boltCd <= 0 && document.pointerLockElement) fireBolt();
      checkDive(st, dt);
    }

    // bolts (realistic web-globule shots) and blasts
    boltSplats.update(dt);
    boltMist.update(dt);
    for (const b of bolts) {
      if (!b.mesh.visible) continue;
      b.t += dt;
      const u = Math.min(1, b.t / b.dur);
      b.mesh.position.lerpVectors(b.from, b.to, u);
      b.mesh.lookAt(b.to);
      const tail = Math.max(0, u - 0.28);
      for (let i = 0; i <= BOLT_SEGS; i++) {
        const f = i / BOLT_SEGS;
        boltPts[i].lerpVectors(b.from, b.to, tail + (u - tail) * f);
        // Subtle organic aerodynamic flutter along the trailing silk filament
        const w = Math.sin(f * Math.PI) * 0.04;
        boltPts[i].y += Math.sin(f * 9 - b.t * 45) * w;
      }
      const tailLen = boltPts[0].distanceTo(boltPts[BOLT_SEGS]);
      const silk = getWebSilkStyle(b.charId);
      writeSilkTube(b.trail.geometry, boltPts, BOLT_SEGS, 5, silk.radius * 1.15, (f) => 0.15 + 0.85 * Math.pow(f, 0.65));
      b.trailMat.uniforms.uLength.value = Math.max(0.3, tailLen);
      b.trailMat.uniforms.uTension.value = 0.8;
      b.trailMat.uniforms.uOpacity.value = 0.92;
      if (u >= 1) {
        b.mesh.visible = b.trail.visible = false;
        b.onHit?.();
      }
    }
    for (const e of blasts) {
      if (!e.mesh.visible) continue;
      e.t += dt;
      const k = e.t / e.life;
      if (k >= 1) { e.mesh.visible = false; continue; }
      e.mesh.scale.setScalar(e.size * (0.3 + 0.7 * Math.sqrt(k)));
      e.mesh.material.opacity = (1 - k) * (1 - k);
    }

    // camera shake on top of the player's camera (it is rebuilt every frame)
    shake *= Math.exp(-dt * 5);
    if (shake > 0.002) {
      camera.position.x += Math.sin(time * 67) * shake;
      camera.position.y += Math.sin(time * 81 + 1.7) * shake;
      camera.position.z += Math.sin(time * 59 + 3.1) * shake;
    }

    // HUD
    markers.length = 0;
    const fighting = engaged(st);
    if (started && st !== 'defeated' && (fighting || AGGRO_ENABLED)) {
      if (!fighting || st === 'stunned') project(CHEST.x, CHEST.y + 3, CHEST.z, st === 'dormant' ? 'Kingpin' : '', 'boss');
      if (st === 'shielded') {
        for (const c of s.cells) {
          if (c[3] === 1 || c[3] === 2) project(c[0], c[1] + 1.6, c[2], c[3] === 2 ? `${Math.ceil(c[4])}s` : '', c[3] === 2 ? 'charged' : 'cell');
        }
      }
    }
    camera.getWorldDirection(_dir);
    _v.copy(CHEST).sub(camera.position);
    aimLock = fighting && _v.length() < BOLT_RANGE && _v.normalize().dot(_dir) > Math.cos(LOCK_ANGLE);
    const crew = 1 + (multiplayer.remotes?.size ?? 0);
    hud.setVisible(started);
    hud.update(dt, {
      boss: {
        engaged: fighting || st === 'defeated',
        hp: s.hp, mhp: s.mhp, shielded: shieldOn,
        phaseLabel: st === 'defeated' ? 'Defeated' : `Phase ${s.ph + 1}/3${s.mode === 'coop' ? ` · Co-op ×${crew}` : ''}`,
      },
      status: st === 'dormant' && started && AGGRO_ENABLED
        ? `Kingpin waits north of the cathedral. Get close to challenge him${crew > 1 ? ` (co-op: ${crew} heroes)` : ''}`
        : statusLine(s, st, cellsDone),
      hero: { hp: heroHp, show: fighting },
      markers,
      win: st === 'defeated' && tm > 2.4 ? { time: s.ft, shields: s.solved, crew } : null,
    });
  }

  function applyPlayerAttack({ attack, charId, isPull = false, isRanged = false, hitPos = null }) {
    const st = current?.st ?? 'dormant';
    if (st === 'defeated') return;
    const style = getCharacterStyle(charId);

    // Mid-range / swinging F press launches a character-colored ranged strike bolt
    if (isRanged && !isPull) {
      if (boltCd <= 0) fireBolt();
      return;
    }

    const dmg = attack.kind === 'special' ? 9
      : attack.kind === 'air' ? DIVE_DMG
      : typeof attack.damage === 'number' ? attack.damage
      : attack.kind === 'pull' ? 5
      : attack.isFinisher || attack.comboIndex >= 3 ? 7
      : attack.comboIndex === 2 ? 5
      : attack.comboIndex === 1 ? 4 : 3;

    const px = hitPos ? hitPos.x : CHEST.x;
    const py = hitPos ? hitPos.y : CHEST.y;
    const pz = hitPos ? hitPos.z : CHEST.z;

    if (st === 'stunned') {
      sendHit(dmg);
      hurtGlow = 1;
      const stop = hitStopFor(attack);
      onHitStop?.(stop);
      recoil(isPull ? -0.6 : Math.min(1, stop / 0.1), heroPos.x, heroPos.z); // a web yank drags him forward
      onHitMarker?.();
      const blastR = attack.kind === 'special' ? 4.2 : (attack.kind === 'air' || attack.kind === 'heavy') ? 3.2 : 1.9;
      blast(px, py, pz, blastR, style.primaryHex, attack.kind === 'special' ? 0.52 : 0.32);
      if (attack.kind === 'special' || attack.isFinisher || attack.kind === 'air' || attack.kind === 'pull_chain') {
        shake = Math.max(shake, attack.kind === 'special' ? 0.35 : 0.22);
        sfx.boom(attack.kind === 'special' ? 0.7 : 0.45, 220);
        hud.toast(`${attack.label.toUpperCase()}!`, 0.9);
      } else {
        sfx.clank();
      }
    } else if (st === 'shielded' || st === 'intro' || st === 'recover') {
      shield.material.uniforms.uHit.value = 0.78;
      onHitStop?.(hitStopFor(attack) * 0.5); // it stops the fist, but nothing gives
      blast(px, py, pz, 1.3, 0x7fe0ff, 0.28);
      if (time - lastShieldToast > 3) {
        lastShieldToast = time;
        hud.toast(current.mode === 'coop' ? 'Shielded: charge the power cells together' : 'Shielded: reach the power cells');
      }
    }
  }

  const combatTarget = {
    id: 'kingpin',
    kind: 'boss',
    pos: new THREE.Vector3(ARENA.x, ARENA.y, ARENA.z),
    radius: BOSS_HIT.radius + 0.5,
    height: BOSS_HIT.height,
    get defeated() { return current?.st === 'defeated'; },
    get shielded() { const st = current?.st; return st === 'shielded' || st === 'intro' || st === 'recover'; },
  };

  return {
    update,
    applyPlayerAttack,
    getCombatTarget: () => combatTarget,
    /** Call when the simulation resumes after a pause so the last network snapshot is not extrapolated across it. */
    resync() { netAt = performance.now(); },
    get state() { return current?.st ?? 'dormant'; },
    /** True while a web bolt fired now would lock onto Kingpin. */
    get aimLock() { return aimLock; },
    root,
  };
}
