import { poseSegment } from './motionCurve.js';

// ===========================================================================
// Character-specific jump physics, 3D acrobatic trick keyframes, airborne
// stances, and landing styles.
// Shared by local player (jump.js, player.js), procedural rig (hero.js),
// VFX (attackVfx.js), and remote players (remotePlayer.js) so every hero
// leaps and flips identically in solo and multiplayer.
//
// Design rule: Every hero jumps like an athletic Spider-person first — their
// discipline (Gwen's dancer line, Miles's loose parkour, Noir's compact grit,
// Peter's economical classic form) comes through in posture, silhouette, and
// rhythm: subtle, grounded, and unmistakably noticeable.
//
// Rig axis reminders (hero.js, character faces +Z, +Y up, +X is character's LEFT):
//   armL (-X, right arm) / armR (+X, left arm):
//     rotation.x: -1.57 forward (+Z), -PI straight up (+Y), +1.0 pulled back (-Z)
//     rotation.z: armL negative=outward, positive=across; armR positive=outward, negative=across
//     fore.rotation.x: negative bends elbow forward/up (0 = straight)
//   legL (-X, right leg) / legR (+X, left leg):
//     rotation.x: negative thigh forward (+Z), positive thigh back (-Z)
//     rotation.z: legL negative=outward, legR positive=outward
//     shin.rotation.x: >=0 bends knee backward
//     foot.rotation.x: positive = toe point (ballet/athletic), negative = flexed heel
//   torso:
//     lean (+x forward, -x back), twist (+y brings right armL forward, -y brings left armR forward)
//     torsoZ (+z leans toward -X / right, -z leans toward +X / left)
//   hips:
//     bob (y offset from 0.95), hipsY (full-body 3D yaw spin in radians)
//   whole-body (group):
//     flipPitch (full-body front/back somersault angle in radians, continuous mod 2*PI)
//     bodyRoll (full-body side roll / barrel / cartwheel angle in radians)
// ===========================================================================

const TAU = Math.PI * 2;

// Per-character movement & jump physics profiles.
// Tuned so every character feels genuinely distinct while staying grounded and snappy.
export const JUMP_PROFILES = {
  miles: {
    id: 'miles',
    groundVy: 10.2,         // snappy street-parkour spring
    sprintFwdBoost: 2.8,    // forward burst when jumping out of a sprint
    chainVyStep: 0.88,      // extra lift per rhythm-chained jump
    chainFwdStep: 1.35,     // extra forward pop per chain step
    airVy: 11.8,            // Venom Leap upward launch
    airFwd: 10.2,           // explosive forward Venom surge
    airLabel: 'Venom Leap',
    wallKickVy: 11.2,
    wallKickPush: 10.5,
    holdGravity: 0.72,      // crisp variable-arc lift while holding Space
    holdDuration: 0.24,
    airFloatGravity: 0.78,  // brief hang after Venom Leap
    airFloatDuration: 0.26,
    airControl: 18,         // agile parkour mid-air redirection
    fovKickGround: 2.2,
    fovKickAir: 6.5,
    shakeAir: 0.08,
    groundHops: ['miles_pop', 'miles_skip_hop'],
    chainTricks: ['miles_vault_twist', 'miles_side_flip', 'miles_cork'],
    airTricks: ['miles_venom_leap', 'miles_venom_flip'],
    wallTricks: ['miles_wall_rebound', 'miles_wall_pop'],
    swingTricks: ['miles_cork', 'miles_side_flip'],
    leapTrick: 'miles_leap',
    springTrick: 'miles_wall_boost',
    wallSpringVy: 17.5,     // boost straight up the wall
  },
  gwen: {
    id: 'gwen',
    groundVy: 10.6,         // light, clean dancer elevation
    sprintFwdBoost: 2.2,
    chainVyStep: 0.95,
    chainFwdStep: 1.2,
    airVy: 12.4,            // poised aerial turn lift
    airFwd: 7.8,            // silky horizontal glide
    airLabel: 'Silk Turn',
    wallKickVy: 11.7,
    wallKickPush: 9.8,
    holdGravity: 0.62,      // subtly lighter hang-time while holding Space
    holdDuration: 0.34,
    airFloatGravity: 0.60,  // clean apex suspension without moon-gravity float
    airFloatDuration: 0.36,
    airControl: 20,         // effortless aerial redirection
    fovKickGround: 2.3,
    fovKickAir: 5.5,
    shakeAir: 0.05,
    groundHops: ['gwen_stride_hop', 'gwen_switch_hop'],
    chainTricks: ['gwen_half_turn', 'gwen_ribbon_tuck', 'gwen_aerial_turn'],
    airTricks: ['gwen_silk_vault', 'gwen_silk_layout'],
    wallTricks: ['gwen_wall_turn', 'gwen_wall_vault'],
    swingTricks: ['gwen_silk_layout', 'gwen_aerial_turn'],
    leapTrick: 'gwen_leap',
    springTrick: 'gwen_wall_boost',
    wallSpringVy: 18.2,     // boost straight up the wall
  },
  noir: {
    id: 'noir',
    groundVy: 10.5,         // powerful rooftop stalker leap
    sprintFwdBoost: 2.0,
    chainVyStep: 0.80,
    chainFwdStep: 1.0,
    airVy: 13.0,            // highest vertical vault (fire-escape & gargoyle perch)
    airFwd: 6.5,
    airLabel: 'Shadow Vault',
    wallKickVy: 12.0,
    wallKickPush: 11.2,     // heavy alleyway ricochet
    holdGravity: 0.76,
    holdDuration: 0.22,
    airFloatGravity: 0.70,  // controlled brooding apex hang
    airFloatDuration: 0.28,
    airControl: 15,
    fovKickGround: 2.4,
    fovKickAir: 6.8,
    shakeAir: 0.10,
    groundHops: ['noir_prowl', 'noir_stalk_step'],
    chainTricks: ['noir_hurdle', 'noir_shoulder_tuck', 'noir_gargoyle_flip'],
    airTricks: ['noir_shadow_vault', 'noir_grapple_rise'],
    wallTricks: ['noir_alley_ricochet', 'noir_wall_drop'],
    swingTricks: ['noir_gargoyle_flip', 'noir_shoulder_tuck'],
    leapTrick: 'noir_leap',
    springTrick: 'noir_wall_boost',
    wallSpringVy: 19.0,     // boost straight up the wall
  },
  peter: {
    id: 'peter',
    groundVy: 10.5,         // crisp veteran Spider-Man spring
    sprintFwdBoost: 2.6,    // strong forward acrobatic vault
    chainVyStep: 0.90,      // smooth escalating combo bounce
    chainFwdStep: 1.32,
    airVy: 12.3,            // iconic Web-Zip Flip lift
    airFwd: 9.0,            // nimble classic forward burst
    airLabel: 'Web-Zip Flip',
    wallKickVy: 11.8,
    wallKickPush: 10.8,     // springy Queens rooftop wall rebound
    holdGravity: 0.66,      // effortless veteran aerial hang
    holdDuration: 0.29,
    airFloatGravity: 0.68,  // clean comic-book pose apex
    airFloatDuration: 0.32,
    airControl: 21,         // razor-sharp classic mid-air control
    fovKickGround: 2.3,
    fovKickAir: 6.4,
    shakeAir: 0.07,
    groundHops: ['peter_spider_hop', 'peter_rooftop_bound'],
    chainTricks: ['peter_backflip', 'peter_front_tuck', 'peter_twist_flip'],
    airTricks: ['peter_web_zip', 'peter_web_gainer'],
    wallTricks: ['peter_wall_spring', 'peter_wall_backflip'],
    swingTricks: ['peter_twist_flip', 'peter_backflip'],
    leapTrick: 'peter_leap',
    springTrick: 'peter_wall_boost',
    wallSpringVy: 18.0,     // boost straight up the wall
  },
  incendio: {
    id: 'incendio',
    groundVy: 10.2,
    sprintFwdBoost: 2.4,
    chainVyStep: 0.85,
    chainFwdStep: 1.2,
    airVy: 12.3,
    airFwd: 8.6,
    airLabel: 'Solar Boost',
    wallKickVy: 11.4,
    wallKickPush: 10.0,
    holdGravity: 0.68,
    holdDuration: 0.28,
    airFloatGravity: 0.70,
    airFloatDuration: 0.32,
    airControl: 17,
    fovKickGround: 2.2,
    fovKickAir: 6.2,
    shakeAir: 0.08,
    groundHops: ['incendio_spring', 'incendio_stride'],
    chainTricks: ['incendio_barrel', 'incendio_tuck_spin', 'incendio_flare_flip'],
    airTricks: ['incendio_solar_boost', 'incendio_ember_backflip'],
    wallTricks: ['incendio_wall_kick', 'incendio_wall_twist'],
    swingTricks: ['incendio_flare_flip', 'incendio_barrel'],
    leapTrick: 'incendio_leap',
    springTrick: 'incendio_wall_boost',
    wallSpringVy: 17.8,     // boost straight up the wall
  },
};

export function getJumpProfile(charId) {
  return JUMP_PROFILES[charId] ?? JUMP_PROFILES.incendio;
}

const ZERO_JUMP_POSE = {
  lArm: 0, rArm: 0, lArmZ: 0.08, rArmZ: -0.08, lArmY: 0, rArmY: 0,
  lFore: -0.2, rFore: -0.2,
  lLeg: 0, rLeg: 0, lLegZ: 0, rLegZ: 0, lLegY: 0, rLegY: 0,
  lKnee: 0.1, rKnee: 0.1,
  lFoot: 0.2, rFoot: 0.2,
  lHand: 0, rHand: 0,
  lean: 0, twist: 0, torsoZ: 0, bob: 0,
  headX: 0, headY: 0,
  hipsY: 0, flipPitch: 0, bodyRoll: 0,
};

// ===========================================================================
// Keyframed 3D Jump Tricks
// Each trick has:
//   id, char, kind ('ground'|'chain'|'air'|'wall'|'leap'|'boost'), label, duration (s),
//   w (spring stiffness), z (damping),
//   vfx ('pop'|'ring'|'burst'|'silk'|'venom'|'shadow'|'flare'),
//   keys: [ { t: 0..1, ...poseOverrides } ]
// ===========================================================================
export const JUMP_TRICKS = {
  // -------------------------------------------------------------------------
  // MILES MORALES — Loose Brooklyn street parkour + snappy Venom energy
  // -------------------------------------------------------------------------
  miles_pop: {
    id: 'miles_pop', char: 'miles', kind: 'ground',
    label: 'Parkour Pop', duration: 0.52, w: 22, z: 0.78,
    vfx: 'pop',
    keys: [
      // Coiled sneaker push-off
      { t: 0.0, lArm: 0.42, rArm: -1.25, lArmZ: -0.28, rArmZ: 0.30, lFore: -0.95, rFore: -0.75, lLeg: -0.85, rLeg: 0.42, lKnee: 1.42, rKnee: 0.28, lFoot: -0.1, rFoot: 0.45, lean: 0.22, twist: 0.24, bob: -0.12 },
      // Loose asymmetric knee tuck, relaxed trailing arm, casual street poise
      { t: 0.42, lArm: -1.55, rArm: 0.18, lArmZ: -0.52, rArmZ: 0.65, lFore: -0.52, rFore: -1.02, lLeg: -1.28, rLeg: 0.22, lLegZ: -0.18, rLegZ: 0.14, lKnee: 1.85, rKnee: 0.62, lFoot: 0.28, rFoot: 0.32, lean: 0.18, twist: -0.26, torsoZ: -0.10, bob: 0.05, headX: -0.08 },
      { t: 1.0, lArm: -1.18, rArm: -0.72, lArmZ: -0.40, rArmZ: 0.50, lFore: -0.45, rFore: -0.58, lLeg: -0.55, rLeg: 0.25, lKnee: 0.85, rKnee: 0.40, lFoot: 0.12, rFoot: 0.16, lean: 0.12, twist: 0, bob: 0 },
    ],
  },
  miles_skip_hop: {
    id: 'miles_skip_hop', char: 'miles', kind: 'ground',
    label: 'Street Stride', duration: 0.52, w: 22, z: 0.78,
    vfx: 'pop',
    keys: [
      // Opposite-lead springy hop so consecutive jumps feel natural & loose
      { t: 0.0, lArm: -1.18, rArm: 0.40, lArmZ: -0.26, rArmZ: 0.30, lFore: -0.75, rFore: -0.95, lLeg: 0.40, rLeg: -0.82, lKnee: 0.30, rKnee: 1.38, lFoot: 0.42, rFoot: -0.08, lean: 0.20, twist: -0.22, bob: -0.11 },
      { t: 0.44, lArm: 0.12, rArm: -1.48, lArmZ: -0.62, rArmZ: 0.48, lFore: -0.95, rFore: -0.55, lLeg: 0.26, rLeg: -1.22, lLegZ: -0.12, rLegZ: 0.18, lKnee: 0.58, rKnee: 1.78, lFoot: 0.30, rFoot: 0.28, lean: 0.16, twist: 0.24, torsoZ: 0.10, bob: 0.05, headX: -0.06 },
      { t: 1.0, lArm: -1.15, rArm: -0.75, lArmZ: -0.40, rArmZ: 0.50, lFore: -0.45, rFore: -0.58, lLeg: -0.50, rLeg: 0.24, lKnee: 0.80, rKnee: 0.42, lFoot: 0.12, rFoot: 0.16, lean: 0.12, twist: 0, bob: 0 },
    ],
  },
  miles_vault_twist: {
    id: 'miles_vault_twist', char: 'miles', kind: 'chain',
    label: 'Parkour 360', duration: 0.62, w: 26, z: 0.75,
    vfx: 'venom',
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.05, rArm: 0.48, lArmZ: -0.45, rArmZ: 0.52, lFore: -0.95, rFore: -0.95, lLeg: -1.02, rLeg: 0.32, lKnee: 1.55, rKnee: 0.42, lean: 0.24, bodyRoll: 0.10, bob: -0.10 },
      { t: 0.38, hipsY: Math.PI * 0.96, lArm: -0.68, rArm: -1.68, lArmZ: -0.92, rArmZ: 0.58, lFore: -0.92, rFore: -0.48, lLeg: -1.42, rLeg: -0.42, lLegZ: -0.22, rLegZ: 0.20, lKnee: 2.02, rKnee: 1.18, lFoot: 0.40, rFoot: 0.36, lean: 0.22, bodyRoll: 0.32, bob: 0.10 },
      { t: 0.74, hipsY: TAU * 0.93, lArm: -1.35, rArm: -0.88, lArmZ: -0.72, rArmZ: 0.80, lFore: -0.38, rFore: -0.55, lLeg: -0.85, rLeg: 0.24, lKnee: 1.28, rKnee: 0.45, lFoot: 0.20, rFoot: 0.24, lean: 0.14, bodyRoll: 0.12, bob: 0.04 },
      { t: 1.0, hipsY: TAU, lArm: -1.12, rArm: -0.82, lArmZ: -0.44, rArmZ: 0.50, lFore: -0.42, rFore: -0.48, lLeg: -0.48, rLeg: 0.22, lKnee: 0.78, rKnee: 0.38, lean: 0.10, bodyRoll: 0, bob: 0 },
    ],
  },
  miles_side_flip: {
    id: 'miles_side_flip', char: 'miles', kind: 'chain',
    label: 'Brooklyn Sideflip', duration: 0.66, w: 28, z: 0.76,
    vfx: 'venom',
    keys: [
      { t: 0.0, bodyRoll: 0, lArm: -1.55, rArm: -0.85, lArmZ: -0.55, rArmZ: 0.65, lFore: -0.75, rFore: -0.85, lLeg: -0.85, rLeg: 0.35, lKnee: 1.25, rKnee: 0.45, lean: 0.22, bob: -0.12 },
      // Tight parkour side-tuck roll
      { t: 0.40, bodyRoll: Math.PI * 1.02, lArm: -0.72, rArm: -0.68, lArmZ: 0.18, rArmZ: -0.18, lFore: -1.65, rFore: -1.60, lLeg: -1.72, rLeg: -1.42, lKnee: 2.22, rKnee: 1.95, lFoot: 0.45, rFoot: 0.42, lean: 0.42, headX: 0.22 },
      { t: 0.76, bodyRoll: Math.PI * 1.88, lArm: -1.45, rArm: -0.95, lArmZ: -0.82, rArmZ: 0.88, lFore: -0.42, rFore: -0.52, lLeg: -0.95, rLeg: 0.18, lKnee: 1.32, rKnee: 0.52, lean: 0.16, headX: -0.10 },
      { t: 1.0, bodyRoll: TAU, lArm: -1.15, rArm: -0.85, lArmZ: -0.45, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.52, rLeg: 0.22, lKnee: 0.80, rKnee: 0.38, lean: 0.10, headX: 0 },
    ],
  },
  miles_cork: {
    id: 'miles_cork', char: 'miles', kind: 'chain',
    label: 'Brooklyn Corkscrew', duration: 0.72, w: 28, z: 0.76,
    vfx: 'venom',
    keys: [
      { t: 0.0, flipPitch: 0, hipsY: 0, bodyRoll: 0, lArm: -2.05, rArm: -1.8, lArmZ: -0.42, rArmZ: 0.42, lFore: -0.48, rFore: -0.52, lLeg: -0.6, rLeg: 0.42, lKnee: 1.0, rKnee: 0.35, lean: 0.15, bob: -0.1 },
      { t: 0.36, flipPitch: Math.PI * 0.96, hipsY: Math.PI * 0.92, bodyRoll: 0.45, lArm: -0.75, rArm: -0.58, lArmZ: 0.20, rArmZ: -0.20, lFore: -1.72, rFore: -1.62, lLeg: -1.80, rLeg: -1.35, lKnee: 2.30, rKnee: 1.98, lFoot: 0.50, rFoot: 0.45, lean: 0.52, headX: 0.32 },
      { t: 0.72, flipPitch: Math.PI * 1.84, hipsY: Math.PI * 1.86, bodyRoll: 0.20, lArm: -1.55, rArm: -1.15, lArmZ: -0.92, rArmZ: 0.92, lFore: -0.38, rFore: -0.48, lLeg: -1.00, rLeg: -0.22, lKnee: 1.25, rKnee: 0.62, lFoot: 0.20, rFoot: 0.25, lean: 0.18, headX: -0.12 },
      { t: 1.0, flipPitch: TAU, hipsY: TAU, bodyRoll: 0, lArm: -1.18, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.38, lean: 0.10, headX: -0.06 },
    ],
  },
  miles_venom_leap: {
    id: 'miles_venom_leap', char: 'miles', kind: 'air',
    label: 'Venom Leap', duration: 0.68, w: 30, z: 0.74,
    vfx: 'venom',
    keys: [
      // Tight bio-electric gather
      { t: 0.0, flipPitch: 0, hipsY: 0, lArm: -0.82, rArm: -0.82, lArmZ: 0.38, rArmZ: -0.38, lFore: -1.55, rFore: -1.55, lLeg: -1.32, rLeg: -1.12, lKnee: 1.92, rKnee: 1.75, lean: 0.44, bob: -0.18 },
      // Punchy parkour upward surge: lead knee driving high, natural athletic arm reach
      { t: 0.30, flipPitch: Math.PI * 0.10, hipsY: Math.PI * 0.48, lArm: -2.25, rArm: 0.48, lArmZ: -0.28, rArmZ: 0.78, lFore: -0.32, rFore: -0.82, lLeg: -1.42, rLeg: 0.52, lLegZ: -0.16, rLegZ: 0.18, lKnee: 1.92, rKnee: 0.40, lFoot: 0.42, rFoot: 0.48, lean: -0.12, twist: 0.34, bob: 0.14 },
      { t: 0.64, flipPitch: 0, hipsY: Math.PI * 1.68, lArm: -1.55, rArm: -0.88, lArmZ: -0.88, rArmZ: 0.90, lFore: -0.40, rFore: -0.56, lLeg: -1.12, rLeg: 0.30, lLegZ: -0.20, rLegZ: 0.20, lKnee: 1.52, rKnee: 0.52, lFoot: 0.24, rFoot: 0.30, lean: 0.16, twist: -0.18, bob: 0.06 },
      { t: 1.0, flipPitch: 0, hipsY: TAU, lArm: -1.18, rArm: -0.84, lArmZ: -0.46, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.54, rLeg: 0.24, lKnee: 0.85, rKnee: 0.38, lean: 0.12, twist: 0, bob: 0 },
    ],
  },
  miles_venom_flip: {
    id: 'miles_venom_flip', char: 'miles', kind: 'air',
    label: 'Venom Snap-Flip', duration: 0.68, w: 30, z: 0.74,
    vfx: 'venom',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.6, rArm: -1.6, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.9, rFore: -0.9, lLeg: -0.95, rLeg: -0.75, lKnee: 1.45, rKnee: 1.25, lean: 0.36, bob: -0.14 },
      // Compact explosive bio-electric front tuck
      { t: 0.36, flipPitch: Math.PI * 1.02, lArm: -0.72, rArm: -0.72, lArmZ: 0.22, rArmZ: -0.22, lFore: -1.75, rFore: -1.75, lLeg: -1.82, rLeg: -1.55, lKnee: 2.30, rKnee: 2.08, lFoot: 0.46, rFoot: 0.44, lean: 0.56, headX: 0.30 },
      { t: 0.74, flipPitch: Math.PI * 1.90, lArm: -1.52, rArm: -0.78, lArmZ: -0.72, rArmZ: 0.82, lFore: -0.40, rFore: -0.62, lLeg: -1.18, rLeg: 0.28, lKnee: 1.58, rKnee: 0.48, lean: 0.20, headX: -0.10 },
      { t: 1.0, flipPitch: TAU, lArm: -1.18, rArm: -0.84, lArmZ: -0.46, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.54, rLeg: 0.24, lKnee: 0.85, rKnee: 0.38, lean: 0.12, headX: 0 },
    ],
  },
  miles_wall_rebound: {
    id: 'miles_wall_rebound', char: 'miles', kind: 'wall',
    label: 'Wall Rebound', duration: 0.58, w: 28, z: 0.75,
    vfx: 'venom',
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: -0.36, lArm: -1.48, rArm: 0.35, lArmZ: -0.72, rArmZ: 0.68, lFore: -0.45, rFore: -1.1, lLeg: -1.15, rLeg: 0.58, lKnee: 1.65, rKnee: 0.28, lean: -0.12, twist: -0.42 },
      { t: 0.46, hipsY: Math.PI, bodyRoll: 0.28, lArm: -0.68, rArm: -1.62, lArmZ: -0.92, rArmZ: 0.82, lFore: -0.72, rFore: -0.38, lLeg: -1.35, rLeg: -0.30, lKnee: 1.85, rKnee: 0.95, lFoot: 0.40, rFoot: 0.40, lean: 0.18, twist: 0.26 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -1.15, rArm: -0.85, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.50, rLeg: 0.22, lKnee: 0.78, rKnee: 0.38, lean: 0.10, twist: 0 },
    ],
  },
  miles_wall_pop: {
    id: 'miles_wall_pop', char: 'miles', kind: 'wall',
    label: 'Alley Kick', duration: 0.54, w: 26, z: 0.76,
    vfx: 'venom',
    keys: [
      { t: 0.0, bodyRoll: 0.34, lArm: 0.35, rArm: -1.45, lArmZ: -0.62, rArmZ: 0.65, lFore: -1.05, rFore: -0.48, lLeg: 0.52, rLeg: -1.18, lKnee: 0.30, rKnee: 1.68, lean: -0.10, twist: 0.35 },
      { t: 0.45, bodyRoll: -0.18, lArm: -1.55, rArm: 0.15, lArmZ: -0.68, rArmZ: 0.78, lFore: -0.48, rFore: -0.95, lLeg: -1.32, rLeg: 0.32, lKnee: 1.88, rKnee: 0.48, lFoot: 0.35, rFoot: 0.38, lean: 0.16, twist: -0.25 },
      { t: 1.0, bodyRoll: 0, lArm: -1.15, rArm: -0.85, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.50, rLeg: 0.22, lKnee: 0.78, rKnee: 0.38, lean: 0.10, twist: 0 },
    ],
  },

  // -------------------------------------------------------------------------
  // SPIDER-GWEN — Subtle, poised dancer's line & athletic aerial grace
  // (No overt stage-ballet splits or 720° overhead tutu crowns — her training
  //  shows in tall spine carriage, clean leg extension, soft wrists & ankles.)
  // -------------------------------------------------------------------------
  gwen_stride_hop: {
    id: 'gwen_stride_hop', char: 'gwen', kind: 'ground',
    label: 'Poised Stride', duration: 0.56, w: 24, z: 0.78,
    vfx: 'silk',
    keys: [
      // Light, springy push-off with tall carriage
      { t: 0.0, lArm: -0.78, rArm: -0.48, lArmZ: -0.32, rArmZ: 0.34, lFore: -0.55, rFore: -0.65, lLeg: -0.68, rLeg: 0.34, lKnee: 1.05, rKnee: 0.36, lFoot: 0.45, rFoot: 0.56, lean: 0.08, bob: -0.10 },
      // Subtle dancer's silhouette: upright spine, clean tucked lead knee, neatly extended back leg, pointed ankles, relaxed curved arms
      { t: 0.42, lArm: -1.52, rArm: -0.72, lArmZ: -0.42, rArmZ: 0.68, lFore: -0.36, rFore: -0.42, lHand: 0.16, rHand: 0.16, lLeg: -0.96, rLeg: 0.58, lLegZ: -0.06, rLegZ: 0.08, lKnee: 1.12, rKnee: 0.26, lFoot: 0.56, rFoot: 0.60, lean: -0.03, twist: 0.14, bob: 0.08, headX: -0.04 },
      { t: 1.0, lArm: -1.25, rArm: -0.98, lArmZ: -0.46, rArmZ: 0.52, lFore: -0.34, rFore: -0.36, lLeg: -0.46, rLeg: 0.36, lKnee: 0.56, rKnee: 0.30, lFoot: 0.50, rFoot: 0.52, lean: 0.02, twist: 0, bob: 0 },
    ],
  },
  gwen_switch_hop: {
    id: 'gwen_switch_hop', char: 'gwen', kind: 'ground',
    label: 'Light Switch', duration: 0.56, w: 24, z: 0.78,
    vfx: 'silk',
    keys: [
      // Mirrored athletic dancer hop with a subtle mid-air leg switch
      { t: 0.0, lArm: -0.48, rArm: -0.82, lArmZ: -0.34, rArmZ: 0.32, lFore: -0.65, rFore: -0.55, lLeg: 0.34, rLeg: -0.70, lKnee: 0.38, rKnee: 1.05, lFoot: 0.54, rFoot: 0.46, lean: 0.06, bob: -0.10 },
      { t: 0.44, lArm: -0.78, rArm: -1.48, lArmZ: -0.64, rArmZ: 0.42, lFore: -0.42, rFore: -0.36, lHand: 0.16, rHand: 0.16, lLeg: 0.54, rLeg: -0.92, lLegZ: -0.08, rLegZ: 0.08, lKnee: 0.28, rKnee: 1.08, lFoot: 0.58, rFoot: 0.56, lean: -0.02, twist: -0.16, torsoZ: 0.06, bob: 0.08, headX: -0.04 },
      { t: 1.0, lArm: -1.25, rArm: -0.98, lArmZ: -0.46, rArmZ: 0.52, lFore: -0.34, rFore: -0.36, lLeg: -0.46, rLeg: 0.36, lKnee: 0.56, rKnee: 0.30, lFoot: 0.50, rFoot: 0.52, lean: 0.02, twist: 0, bob: 0 },
    ],
  },
  gwen_half_turn: {
    id: 'gwen_half_turn', char: 'gwen', kind: 'chain',
    label: 'Silk Twist', duration: 0.64, w: 28, z: 0.76,
    vfx: 'silk',
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.05, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.48, lFore: -0.45, rFore: -0.45, lLeg: -0.82, rLeg: 0.42, lKnee: 0.92, rKnee: 0.32, lFoot: 0.55, rFoot: 0.58, lean: 0.02, bob: -0.08 },
      // Smooth athletic 360° turn with clean mid-level arms and neat scissor extension
      { t: 0.38, hipsY: Math.PI, lArm: -1.42, rArm: -1.58, lArmZ: -0.58, rArmZ: 0.58, lFore: -0.55, rFore: -0.52, lHand: 0.16, rHand: 0.16, lLeg: 0.42, rLeg: -0.98, lKnee: 0.26, rKnee: 1.15, lFoot: 0.62, rFoot: 0.62, lean: -0.06, torsoZ: 0.08, bob: 0.12 },
      { t: 0.74, hipsY: TAU * 0.94, lArm: -1.35, rArm: -1.22, lArmZ: -0.82, rArmZ: 0.82, lFore: -0.28, rFore: -0.28, lLeg: -0.78, rLeg: 0.62, lKnee: 0.58, rKnee: 0.24, lFoot: 0.58, rFoot: 0.60, lean: -0.05, torsoZ: 0, bob: 0.08 },
      { t: 1.0, hipsY: TAU, lArm: -1.25, rArm: -0.98, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.34, rFore: -0.36, lLeg: -0.46, rLeg: 0.36, lKnee: 0.54, rKnee: 0.30, lFoot: 0.50, rFoot: 0.52, lean: 0.02, bob: 0 },
    ],
  },
  gwen_ribbon_tuck: {
    id: 'gwen_ribbon_tuck', char: 'gwen', kind: 'chain',
    label: 'Ribbon Tuck', duration: 0.68, w: 28, z: 0.76,
    vfx: 'silk',
    keys: [
      { t: 0.0, flipPitch: 0, bodyRoll: 0, lArm: -1.65, rArm: -1.45, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.38, rFore: -0.42, lLeg: -0.62, rLeg: 0.38, lKnee: 0.85, rKnee: 0.34, lFoot: 0.56, rFoot: 0.58, lean: 0.06, bob: -0.08 },
      // Sleek, angled front tuck with pointed toes — agile gymnast/dancer feel
      { t: 0.38, flipPitch: Math.PI * 0.98, bodyRoll: 0.34, lArm: -0.82, rArm: -0.82, lArmZ: 0.14, rArmZ: -0.14, lFore: -1.52, rFore: -1.52, lLeg: -1.62, rLeg: -1.32, lKnee: 2.05, rKnee: 1.78, lFoot: 0.64, rFoot: 0.64, lean: 0.44, headX: 0.22 },
      { t: 0.76, flipPitch: Math.PI * 1.88, bodyRoll: 0.12, lArm: -1.45, rArm: -1.25, lArmZ: -0.78, rArmZ: 0.78, lFore: -0.28, rFore: -0.30, lLeg: -0.82, rLeg: 0.52, lKnee: 0.68, rKnee: 0.24, lFoot: 0.58, rFoot: 0.60, lean: -0.04, headX: -0.08 },
      { t: 1.0, flipPitch: TAU, bodyRoll: 0, lArm: -1.25, rArm: -0.98, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.34, rFore: -0.36, lLeg: -0.46, rLeg: 0.36, lKnee: 0.54, rKnee: 0.30, lFoot: 0.50, rFoot: 0.52, lean: 0.02, headX: 0 },
    ],
  },
  gwen_aerial_turn: {
    id: 'gwen_aerial_turn', char: 'gwen', kind: 'chain',
    label: 'Aerial Turn', duration: 0.70, w: 30, z: 0.75,
    vfx: 'silk',
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.18, rArm: -1.18, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.72, rFore: -0.72, lLeg: -0.58, rLeg: 0.28, lKnee: 0.78, rKnee: 0.34, lFoot: 0.55, rFoot: 0.55, lean: 0.04, bob: -0.10 },
      // Clean single aerial spin with subtle turned-out tucked knee & soft curved arms (not rigid overhead crown)
      { t: 0.36, hipsY: Math.PI * 1.15, lArm: -1.92, rArm: -1.85, lArmZ: -0.36, rArmZ: 0.36, lFore: -0.68, rFore: -0.68, lHand: 0.16, rHand: 0.16, lLeg: 0.16, rLeg: -1.06, lLegZ: 0, rLegZ: 0.32, rLegY: 0.24, lKnee: 0.22, rKnee: 1.38, lFoot: 0.64, rFoot: 0.66, lean: -0.05, bob: 0.14 },
      { t: 0.74, hipsY: TAU * 0.94, lArm: -1.42, rArm: -1.32, lArmZ: -0.82, rArmZ: 0.82, lFore: -0.26, rFore: -0.26, lLeg: -0.56, rLeg: 0.54, rLegZ: 0.14, lKnee: 0.48, rKnee: 0.24, lFoot: 0.58, rFoot: 0.60, lean: -0.06, bob: 0.10 },
      { t: 1.0, hipsY: TAU, lArm: -1.25, rArm: -0.98, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.34, rFore: -0.36, lLeg: -0.46, rLeg: 0.36, lKnee: 0.54, rKnee: 0.30, lFoot: 0.50, rFoot: 0.52, lean: 0.02, bob: 0 },
    ],
  },
  gwen_silk_vault: {
    id: 'gwen_silk_vault', char: 'gwen', kind: 'air',
    label: 'Silk Turn', duration: 0.74, w: 29, z: 0.74,
    vfx: 'silk',
    keys: [
      // Compact gather
      { t: 0.0, hipsY: 0, lArm: -1.12, rArm: -1.12, lArmZ: 0.22, rArmZ: -0.22, lFore: -0.98, rFore: -0.98, lLeg: -0.78, rLeg: -0.42, lKnee: 1.15, rKnee: 0.88, lFoot: 0.58, rFoot: 0.58, lean: 0.10, bob: -0.10 },
      // Fluid 360° turn with clean tucked line
      { t: 0.36, hipsY: Math.PI * 1.18, lArm: -1.98, rArm: -1.88, lArmZ: -0.38, rArmZ: 0.38, lFore: -0.62, rFore: -0.62, lHand: 0.18, rHand: 0.18, lLeg: 0.18, rLeg: -1.08, rLegZ: 0.30, rLegY: 0.22, lKnee: 0.20, rKnee: 1.35, lFoot: 0.66, rFoot: 0.66, lean: -0.06, bob: 0.16 },
      // Opens cleanly into a poised aerial glide (trailing leg extended, arms balanced — understated, not theatrical)
      { t: 0.70, hipsY: TAU, lArm: -1.48, rArm: -1.28, lArmZ: -0.82, rArmZ: 0.82, lFore: -0.26, rFore: -0.26, lHand: 0.18, rHand: 0.18, lLeg: -0.48, rLeg: 0.72, lLegZ: -0.06, rLegZ: 0.10, lKnee: 0.46, rKnee: 0.20, lFoot: 0.60, rFoot: 0.64, lean: -0.10, bob: 0.10, headX: -0.06 },
      { t: 1.0, hipsY: TAU, lArm: -1.28, rArm: -1.04, lArmZ: -0.52, rArmZ: 0.56, lFore: -0.32, rFore: -0.34, lLeg: -0.46, rLeg: 0.42, lKnee: 0.52, rKnee: 0.28, lFoot: 0.52, rFoot: 0.54, lean: -0.02, bob: 0 },
    ],
  },
  gwen_silk_layout: {
    id: 'gwen_silk_layout', char: 'gwen', kind: 'air',
    label: 'Silk Layout', duration: 0.72, w: 28, z: 0.74,
    vfx: 'silk',
    keys: [
      { t: 0.0, flipPitch: 0, bodyRoll: 0, lArm: -1.85, rArm: -1.85, lArmZ: -0.38, rArmZ: 0.38, lFore: -0.38, rFore: -0.38, lLeg: -0.52, rLeg: 0.32, lKnee: 0.72, rKnee: 0.36, lFoot: 0.58, rFoot: 0.58, lean: -0.08, bob: -0.08 },
      // Sleek semi-laid-out backward aerial with clean leg separation & pointed toes
      { t: 0.38, flipPitch: -Math.PI * 1.02, bodyRoll: 0.22, lArm: -1.52, rArm: -1.52, lArmZ: -0.86, rArmZ: 0.86, lFore: -0.32, rFore: -0.32, lHand: 0.18, rHand: 0.18, lLeg: -0.92, rLeg: 0.42, lKnee: 0.78, rKnee: 0.34, lFoot: 0.64, rFoot: 0.66, lean: -0.14, headX: -0.12 },
      { t: 0.76, flipPitch: -Math.PI * 1.90, bodyRoll: 0.08, lArm: -1.42, rArm: -1.18, lArmZ: -0.72, rArmZ: 0.76, lFore: -0.28, rFore: -0.32, lLeg: -0.74, rLeg: 0.52, lKnee: 0.62, rKnee: 0.24, lFoot: 0.58, rFoot: 0.60, lean: -0.04 },
      { t: 1.0, flipPitch: -TAU, bodyRoll: 0, lArm: -1.28, rArm: -1.04, lArmZ: -0.52, rArmZ: 0.56, lFore: -0.32, rFore: -0.34, lLeg: -0.46, rLeg: 0.40, lKnee: 0.52, rKnee: 0.28, lFoot: 0.52, rFoot: 0.54, lean: -0.02 },
    ],
  },
  gwen_wall_turn: {
    id: 'gwen_wall_turn', char: 'gwen', kind: 'wall',
    label: 'Silk Rebound', duration: 0.60, w: 28, z: 0.74,
    vfx: 'silk',
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: 0.28, lArm: -1.68, rArm: -0.92, lArmZ: -0.56, rArmZ: 0.68, lFore: -0.34, rFore: -0.42, lLeg: -0.92, rLeg: 0.58, lKnee: 0.72, rKnee: 0.28, lFoot: 0.58, rFoot: 0.60, lean: -0.08 },
      { t: 0.48, hipsY: Math.PI, bodyRoll: -0.14, lArm: -1.45, rArm: -1.45, lArmZ: -0.84, rArmZ: 0.84, lFore: -0.28, rFore: -0.28, lLeg: 0.58, rLeg: -0.88, lKnee: 0.24, rKnee: 0.78, lFoot: 0.62, rFoot: 0.62, lean: -0.08 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -1.25, rArm: -1.02, lArmZ: -0.50, rArmZ: 0.54, lFore: -0.32, rFore: -0.34, lLeg: -0.46, rLeg: 0.38, lKnee: 0.52, rKnee: 0.30, lFoot: 0.50, rFoot: 0.52, lean: 0 },
    ],
  },
  gwen_wall_vault: {
    id: 'gwen_wall_vault', char: 'gwen', kind: 'wall',
    label: 'Ribbon Push', duration: 0.56, w: 26, z: 0.76,
    vfx: 'silk',
    keys: [
      { t: 0.0, bodyRoll: -0.32, lArm: -0.95, rArm: -1.62, lArmZ: -0.62, rArmZ: 0.58, lFore: -0.45, rFore: -0.34, lLeg: 0.54, rLeg: -0.95, lKnee: 0.28, rKnee: 0.92, lFoot: 0.58, rFoot: 0.56, lean: -0.06, twist: -0.28 },
      { t: 0.48, bodyRoll: 0.14, lArm: -1.52, rArm: -1.05, lArmZ: -0.68, rArmZ: 0.72, lFore: -0.30, rFore: -0.36, lLeg: -0.96, rLeg: 0.60, lKnee: 0.85, rKnee: 0.22, lFoot: 0.58, rFoot: 0.62, lean: -0.06, twist: 0.20 },
      { t: 1.0, bodyRoll: 0, lArm: -1.25, rArm: -1.02, lArmZ: -0.50, rArmZ: 0.54, lFore: -0.32, rFore: -0.34, lLeg: -0.46, rLeg: 0.38, lKnee: 0.52, rKnee: 0.30, lFoot: 0.50, rFoot: 0.52, lean: 0, twist: 0 },
    ],
  },

  // -------------------------------------------------------------------------
  // SPIDER-MAN NOIR — Compact, weighted 1930s rooftop stalker
  // -------------------------------------------------------------------------
  noir_prowl: {
    id: 'noir_prowl', char: 'noir', kind: 'ground',
    label: 'Rooftop Prowl', duration: 0.54, w: 22, z: 0.82,
    vfx: 'shadow',
    keys: [
      // Heavy coiled launch, elbows tight, chin low (no theatrical hat-touch every hop)
      { t: 0.0, lArm: -0.82, rArm: 0.42, lArmZ: -0.24, rArmZ: 0.38, lFore: -1.18, rFore: -0.95, lLeg: -0.88, rLeg: 0.48, lKnee: 1.38, rKnee: 0.38, lFoot: -0.08, rFoot: 0.28, lean: 0.30, bob: -0.15, headX: 0.10 },
      // Compact brooding airborne crouch
      { t: 0.46, lArm: -1.08, rArm: 0.18, lArmZ: -0.46, rArmZ: 0.64, lFore: -1.18, rFore: -0.82, lLeg: -1.16, rLeg: -0.42, lLegZ: -0.18, rLegZ: 0.18, lKnee: 1.70, rKnee: 1.02, lFoot: -0.06, rFoot: 0.14, lean: 0.34, twist: -0.18, bob: 0.04, headX: 0.14 },
      { t: 1.0, lArm: -0.92, rArm: -0.45, lArmZ: -0.42, rArmZ: 0.52, lFore: -0.88, rFore: -0.78, lLeg: -0.62, rLeg: 0.16, lKnee: 0.98, rKnee: 0.54, lean: 0.24, twist: 0, bob: 0, headX: 0.08 },
    ],
  },
  noir_stalk_step: {
    id: 'noir_stalk_step', char: 'noir', kind: 'ground',
    label: 'Alley Bound', duration: 0.54, w: 22, z: 0.82,
    vfx: 'shadow',
    keys: [
      // Long low-profile gap-clearing bound
      { t: 0.0, lArm: 0.38, rArm: -0.92, lArmZ: -0.32, rArmZ: 0.28, lFore: -0.92, rFore: -1.15, lLeg: 0.46, rLeg: -0.86, lKnee: 0.40, rKnee: 1.34, lFoot: 0.26, rFoot: -0.08, lean: 0.32, bob: -0.14, headX: 0.10 },
      { t: 0.45, lArm: 0.14, rArm: -1.12, lArmZ: -0.58, rArmZ: 0.44, lFore: -0.88, rFore: -1.12, lLeg: -0.22, rLeg: -1.12, lLegZ: -0.16, rLegZ: 0.20, lKnee: 0.88, rKnee: 1.64, lFoot: 0.12, rFoot: -0.06, lean: 0.36, twist: 0.18, bob: 0.03, headX: 0.14 },
      { t: 1.0, lArm: -0.92, rArm: -0.45, lArmZ: -0.42, rArmZ: 0.52, lFore: -0.88, rFore: -0.78, lLeg: -0.62, rLeg: 0.16, lKnee: 0.98, rKnee: 0.54, lean: 0.24, twist: 0, bob: 0, headX: 0.08 },
    ],
  },
  noir_hurdle: {
    id: 'noir_hurdle', char: 'noir', kind: 'chain',
    label: 'Trenchcoat Vault', duration: 0.62, w: 24, z: 0.80,
    vfx: 'shadow',
    keys: [
      { t: 0.0, bodyRoll: 0, lArm: -1.35, rArm: 0.50, lArmZ: -0.35, rArmZ: 0.52, lFore: -0.70, rFore: -0.98, lLeg: -0.82, rLeg: 0.42, lKnee: 1.28, rKnee: 0.40, lean: 0.30, bob: -0.12 },
      // Rugged side-angled rooftop hurdle
      { t: 0.40, bodyRoll: -0.62, lArm: -1.62, rArm: 0.35, lArmZ: -0.20, rArmZ: 0.92, lFore: -0.32, rFore: -0.95, lLeg: -1.28, rLeg: -0.82, lLegZ: -0.32, rLegZ: 0.32, lKnee: 1.68, rKnee: 1.38, lean: 0.42, twist: 0.38, bob: 0.10 },
      { t: 0.78, bodyRoll: -0.20, lArm: -1.08, rArm: -0.35, lArmZ: -0.55, rArmZ: 0.65, lFore: -0.82, rFore: -0.85, lLeg: -0.88, rLeg: -0.12, lKnee: 1.28, rKnee: 0.64, lean: 0.32, twist: 0.12, bob: 0.04 },
      { t: 1.0, bodyRoll: 0, lArm: -0.92, rArm: -0.45, lArmZ: -0.44, rArmZ: 0.54, lFore: -0.86, rFore: -0.78, lLeg: -0.60, rLeg: 0.18, lKnee: 0.95, rKnee: 0.52, lean: 0.24, twist: 0, bob: 0 },
    ],
  },
  noir_shoulder_tuck: {
    id: 'noir_shoulder_tuck', char: 'noir', kind: 'chain',
    label: 'Shadow Tuck', duration: 0.68, w: 26, z: 0.80,
    vfx: 'shadow',
    keys: [
      { t: 0.0, flipPitch: 0, bodyRoll: 0, lArm: -1.55, rArm: -1.25, lArmZ: -0.30, rArmZ: 0.35, lFore: -1.05, rFore: -1.05, lLeg: -0.72, rLeg: 0.38, lKnee: 1.05, rKnee: 0.48, lean: 0.28, bob: -0.12 },
      // Tight gritty combat-roll tuck in midair
      { t: 0.40, flipPitch: Math.PI * 1.04, bodyRoll: 0.28, lArm: -0.75, rArm: -0.75, lArmZ: 0.26, rArmZ: -0.26, lFore: -1.80, rFore: -1.80, lLeg: -1.78, rLeg: -1.62, lKnee: 2.28, rKnee: 2.15, lean: 0.62, headX: 0.36 },
      { t: 0.76, flipPitch: Math.PI * 1.92, bodyRoll: 0.10, lArm: -1.02, rArm: -0.68, lArmZ: -0.58, rArmZ: 0.62, lFore: -1.08, rFore: -0.96, lLeg: -1.18, rLeg: -0.45, lKnee: 1.72, rKnee: 1.05, lean: 0.38, headX: 0.16 },
      { t: 1.0, flipPitch: TAU, bodyRoll: 0, lArm: -0.92, rArm: -0.50, lArmZ: -0.46, rArmZ: 0.54, lFore: -0.88, rFore: -0.78, lLeg: -0.64, rLeg: 0.14, lKnee: 1.00, rKnee: 0.54, lean: 0.24, headX: 0.08 },
    ],
  },
  noir_gargoyle_flip: {
    id: 'noir_gargoyle_flip', char: 'noir', kind: 'chain',
    label: 'Gargoyle Flip', duration: 0.72, w: 26, z: 0.80,
    vfx: 'shadow',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.95, rArm: -1.95, lArmZ: -0.32, rArmZ: 0.32, lFore: -0.92, rFore: -0.92, lLeg: -0.60, rLeg: 0.40, lKnee: 0.90, rKnee: 0.50, lean: 0.24, bob: -0.14 },
      { t: 0.38, flipPitch: Math.PI * 1.04, lArm: -0.72, rArm: -0.72, lArmZ: 0.26, rArmZ: -0.26, lFore: -1.82, rFore: -1.82, lLeg: -1.82, rLeg: -1.72, lKnee: 2.32, rKnee: 2.20, lean: 0.64, headX: 0.38 },
      { t: 0.74, flipPitch: Math.PI * 1.94, lArm: -1.02, rArm: -0.92, lArmZ: -0.64, rArmZ: 0.66, lFore: -1.15, rFore: -1.10, lLeg: -1.32, rLeg: -0.98, lLegZ: -0.30, rLegZ: 0.30, lKnee: 1.92, rKnee: 1.65, lean: 0.46, headX: 0.20 },
      { t: 1.0, flipPitch: TAU, lArm: -0.95, rArm: -0.55, lArmZ: -0.48, rArmZ: 0.56, lFore: -0.90, rFore: -0.82, lLeg: -0.70, rLeg: 0.08, lKnee: 1.08, rKnee: 0.58, lean: 0.26, headX: 0.08 },
    ],
  },
  noir_shadow_vault: {
    id: 'noir_shadow_vault', char: 'noir', kind: 'air',
    label: 'Shadow Vault', duration: 0.74, w: 26, z: 0.79,
    vfx: 'shadow',
    keys: [
      { t: 0.0, flipPitch: 0, hipsY: 0, lArm: -2.45, rArm: 0.38, lArmZ: -0.18, rArmZ: 0.55, lFore: -0.28, rFore: -1.10, lLeg: -0.92, rLeg: 0.35, lKnee: 1.32, rKnee: 0.54, lean: -0.10, bob: -0.10 },
      { t: 0.38, flipPitch: -Math.PI * 0.96, hipsY: Math.PI * 0.25, lArm: -1.38, rArm: -1.38, lArmZ: -0.88, rArmZ: 0.88, lFore: -0.85, rFore: -0.85, lLeg: -1.32, rLeg: -0.95, lKnee: 1.85, rKnee: 1.60, lean: -0.24, bob: 0.14 },
      { t: 0.74, flipPitch: -TAU * 0.94, hipsY: 0, lArm: -1.08, rArm: -0.85, lArmZ: -0.72, rArmZ: 0.72, lFore: -1.12, rFore: -1.02, lLeg: -1.28, rLeg: -0.88, lLegZ: -0.28, rLegZ: 0.28, lKnee: 1.88, rKnee: 1.55, lean: 0.44, headX: 0.20, bob: 0.06 },
      { t: 1.0, flipPitch: -TAU, hipsY: 0, lArm: -0.92, rArm: -0.52, lArmZ: -0.50, rArmZ: 0.58, lFore: -0.88, rFore: -0.78, lLeg: -0.68, rLeg: 0.10, lKnee: 1.02, rKnee: 0.54, lean: 0.26, headX: 0.10, bob: 0 },
    ],
  },
  noir_grapple_rise: {
    id: 'noir_grapple_rise', char: 'noir', kind: 'air',
    label: 'Gargoyle Rise', duration: 0.66, w: 26, z: 0.80,
    vfx: 'shadow',
    keys: [
      // Direct heavy vertical hoist & tight pivot — zero flash, pure force
      { t: 0.0, hipsY: 0, lArm: -2.55, rArm: 0.45, lArmZ: -0.14, rArmZ: 0.45, lFore: -0.25, rFore: -1.15, lLeg: -0.85, rLeg: 0.42, lKnee: 1.25, rKnee: 0.45, lean: 0.08, bob: -0.12 },
      { t: 0.36, hipsY: Math.PI * 0.95, lArm: -0.95, rArm: -0.85, lArmZ: -0.45, rArmZ: 0.52, lFore: -1.35, rFore: -1.25, lLeg: -1.35, rLeg: -0.78, lKnee: 1.92, rKnee: 1.42, lean: 0.34, bob: 0.12 },
      { t: 0.74, hipsY: TAU * 0.94, lArm: -1.05, rArm: -0.65, lArmZ: -0.60, rArmZ: 0.65, lFore: -1.05, rFore: -0.95, lLeg: -1.12, rLeg: -0.35, lKnee: 1.62, rKnee: 0.95, lean: 0.36, headX: 0.16, bob: 0.06 },
      { t: 1.0, hipsY: TAU, lArm: -0.92, rArm: -0.52, lArmZ: -0.50, rArmZ: 0.58, lFore: -0.88, rFore: -0.78, lLeg: -0.68, rLeg: 0.10, lKnee: 1.02, rKnee: 0.54, lean: 0.26, headX: 0.10, bob: 0 },
    ],
  },
  noir_alley_ricochet: {
    id: 'noir_alley_ricochet', char: 'noir', kind: 'wall',
    label: 'Alley Ricochet', duration: 0.60, w: 26, z: 0.80,
    vfx: 'shadow',
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: 0.38, lArm: -1.05, rArm: -1.55, lArmZ: -0.58, rArmZ: 0.65, lFore: -1.25, rFore: -0.55, lLeg: -1.25, rLeg: 0.50, lKnee: 1.60, rKnee: 0.28, lean: 0.28 },
      { t: 0.46, hipsY: Math.PI, bodyRoll: -0.24, lArm: -1.28, rArm: 0.28, lArmZ: -0.72, rArmZ: 0.78, lFore: -0.92, rFore: -1.08, lLeg: -1.18, rLeg: -0.55, lKnee: 1.78, rKnee: 1.18, lean: 0.34 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -0.92, rArm: -0.50, lArmZ: -0.46, rArmZ: 0.56, lFore: -0.86, rFore: -0.78, lLeg: -0.64, rLeg: 0.15, lKnee: 1.00, rKnee: 0.54, lean: 0.24 },
    ],
  },
  noir_wall_drop: {
    id: 'noir_wall_drop', char: 'noir', kind: 'wall',
    label: 'Brick Push', duration: 0.54, w: 24, z: 0.82,
    vfx: 'shadow',
    keys: [
      { t: 0.0, bodyRoll: -0.30, lArm: -1.42, rArm: 0.35, lArmZ: -0.48, rArmZ: 0.58, lFore: -0.72, rFore: -1.12, lLeg: -1.20, rLeg: 0.52, lKnee: 1.55, rKnee: 0.28, lean: 0.26, twist: -0.30 },
      { t: 0.48, bodyRoll: 0.12, lArm: -1.05, rArm: -0.25, lArmZ: -0.56, rArmZ: 0.66, lFore: -1.12, rFore: -0.95, lLeg: -1.22, rLeg: -0.45, lKnee: 1.75, rKnee: 1.08, lean: 0.36, twist: 0.18 },
      { t: 1.0, bodyRoll: 0, lArm: -0.92, rArm: -0.50, lArmZ: -0.46, rArmZ: 0.56, lFore: -0.86, rFore: -0.78, lLeg: -0.64, rLeg: 0.15, lKnee: 1.00, rKnee: 0.54, lean: 0.24, twist: 0 },
    ],
  },

  // -------------------------------------------------------------------------
  // PETER B. PARKER — Classic Veteran Spider-Man Acrobatics
  // -------------------------------------------------------------------------
  peter_spider_hop: {
    id: 'peter_spider_hop', char: 'peter', kind: 'ground',
    label: 'Spider-Hop', duration: 0.54, w: 24, z: 0.76,
    vfx: 'pop',
    keys: [
      { t: 0.0, lArm: 0.42, rArm: -1.35, lArmZ: -0.28, rArmZ: 0.28, lFore: -0.92, rFore: -0.72, lLeg: -0.90, rLeg: 0.42, lKnee: 1.44, rKnee: 0.28, lFoot: 0.24, rFoot: 0.50, lean: 0.22, bob: -0.12 },
      // Classic understated Spider-Man mid-air knee tuck & ready wrist
      { t: 0.42, lArm: -1.58, rArm: 0.32, lArmZ: -0.40, rArmZ: 0.76, lFore: -0.38, rFore: -0.82, lLeg: -1.42, rLeg: 0.42, lLegZ: -0.22, rLegZ: 0.16, lKnee: 1.98, rKnee: 0.45, lFoot: 0.38, rFoot: 0.48, lean: 0.28, twist: 0.22, bob: 0.06, headX: -0.10 },
      { t: 1.0, lArm: -1.28, rArm: -0.72, lArmZ: -0.40, rArmZ: 0.52, lFore: -0.42, rFore: -0.55, lLeg: -0.62, rLeg: 0.24, lKnee: 0.92, rKnee: 0.42, lFoot: 0.20, rFoot: 0.25, lean: 0.16, twist: 0, bob: 0 },
    ],
  },
  peter_rooftop_bound: {
    id: 'peter_rooftop_bound', char: 'peter', kind: 'ground',
    label: 'Queens Bound', duration: 0.54, w: 24, z: 0.76,
    vfx: 'pop',
    keys: [
      { t: 0.0, lArm: -1.32, rArm: 0.40, lArmZ: -0.28, rArmZ: 0.30, lFore: -0.72, rFore: -0.92, lLeg: 0.40, rLeg: -0.88, lKnee: 0.30, rKnee: 1.42, lFoot: 0.48, rFoot: 0.22, lean: 0.22, bob: -0.12 },
      { t: 0.44, lArm: 0.28, rArm: -1.54, lArmZ: -0.72, rArmZ: 0.42, lFore: -0.78, rFore: -0.40, lLeg: 0.38, rLeg: -1.38, lLegZ: -0.14, rLegZ: 0.22, lKnee: 0.46, rKnee: 1.92, lFoot: 0.46, rFoot: 0.38, lean: 0.26, twist: -0.22, bob: 0.06, headX: -0.10 },
      { t: 1.0, lArm: -1.28, rArm: -0.72, lArmZ: -0.40, rArmZ: 0.52, lFore: -0.42, rFore: -0.55, lLeg: -0.62, rLeg: 0.24, lKnee: 0.92, rKnee: 0.42, lFoot: 0.20, rFoot: 0.25, lean: 0.16, twist: 0, bob: 0 },
    ],
  },
  peter_backflip: {
    id: 'peter_backflip', char: 'peter', kind: 'chain',
    label: 'Classic Backflip', duration: 0.66, w: 28, z: 0.74,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -2.2, rArm: -2.2, lArmZ: -0.32, rArmZ: 0.32, lFore: -0.38, rFore: -0.38, lLeg: -0.55, rLeg: 0.35, lKnee: 0.85, rKnee: 0.40, lean: -0.16, bob: -0.10 },
      { t: 0.36, flipPitch: -Math.PI * 1.02, lArm: -1.45, rArm: -1.45, lArmZ: -0.98, rArmZ: 0.98, lFore: -0.45, rFore: -0.45, lLeg: -1.32, rLeg: -0.92, lKnee: 1.72, rKnee: 1.42, lFoot: 0.55, rFoot: 0.55, lean: -0.22, headX: -0.18 },
      { t: 0.74, flipPitch: -Math.PI * 1.90, lArm: -1.58, rArm: -1.10, lArmZ: -0.78, rArmZ: 0.88, lFore: -0.36, rFore: -0.50, lLeg: -1.12, rLeg: 0.24, lKnee: 1.42, rKnee: 0.54, lFoot: 0.30, rFoot: 0.35, lean: 0.22 },
      { t: 1.0, flipPitch: -TAU, lArm: -1.28, rArm: -0.78, lArmZ: -0.42, rArmZ: 0.52, lFore: -0.42, rFore: -0.50, lLeg: -0.60, rLeg: 0.22, lKnee: 0.90, rKnee: 0.40, lean: 0.14 },
    ],
  },
  peter_front_tuck: {
    id: 'peter_front_tuck', char: 'peter', kind: 'chain',
    label: 'Spider-Tuck', duration: 0.64, w: 28, z: 0.74,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.85, rArm: -1.85, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.55, rFore: -0.55, lLeg: -0.68, rLeg: 0.38, lKnee: 1.05, rKnee: 0.42, lean: 0.20, bob: -0.10 },
      { t: 0.38, flipPitch: Math.PI * 1.02, lArm: -0.76, rArm: -0.76, lArmZ: 0.22, rArmZ: -0.22, lFore: -1.72, rFore: -1.72, lLeg: -1.84, rLeg: -1.62, lKnee: 2.34, rKnee: 2.12, lFoot: 0.50, rFoot: 0.50, lean: 0.58, headX: 0.30 },
      { t: 0.74, flipPitch: Math.PI * 1.90, lArm: -1.65, rArm: -0.60, lArmZ: -0.58, rArmZ: 0.85, lFore: -0.38, rFore: -0.72, lLeg: -1.35, rLeg: 0.35, lKnee: 1.85, rKnee: 0.48, lean: 0.26, headX: -0.12 },
      { t: 1.0, flipPitch: TAU, lArm: -1.28, rArm: -0.78, lArmZ: -0.42, rArmZ: 0.52, lFore: -0.42, rFore: -0.50, lLeg: -0.60, rLeg: 0.22, lKnee: 0.90, rKnee: 0.40, lean: 0.14 },
    ],
  },
  peter_twist_flip: {
    id: 'peter_twist_flip', char: 'peter', kind: 'chain',
    label: 'Queens Twist', duration: 0.72, w: 30, z: 0.74,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, hipsY: 0, lArm: -2.05, rArm: -1.9, lArmZ: -0.38, rArmZ: 0.38, lFore: -0.42, rFore: -0.46, lLeg: -0.60, rLeg: 0.40, lKnee: 0.95, rKnee: 0.38, lean: 0.14, bob: -0.10 },
      { t: 0.36, flipPitch: Math.PI * 0.98, hipsY: Math.PI, lArm: -0.82, rArm: -0.82, lArmZ: 0.20, rArmZ: -0.20, lFore: -1.68, rFore: -1.68, lLeg: -1.78, rLeg: -1.40, lKnee: 2.28, rKnee: 1.94, lFoot: 0.52, rFoot: 0.52, lean: 0.54, headX: 0.28 },
      { t: 0.74, flipPitch: Math.PI * 1.88, hipsY: Math.PI * 1.90, lArm: -1.58, rArm: -1.18, lArmZ: -0.92, rArmZ: 0.92, lFore: -0.32, rFore: -0.45, lLeg: -1.12, rLeg: 0.18, lKnee: 1.42, rKnee: 0.50, lFoot: 0.28, rFoot: 0.34, lean: 0.20, headX: -0.14 },
      { t: 1.0, flipPitch: TAU, hipsY: TAU, lArm: -1.28, rArm: -0.82, lArmZ: -0.45, rArmZ: 0.52, lFore: -0.40, rFore: -0.48, lLeg: -0.60, rLeg: 0.22, lKnee: 0.90, rKnee: 0.40, lean: 0.14 },
    ],
  },
  peter_web_zip: {
    id: 'peter_web_zip', char: 'peter', kind: 'air',
    label: 'Web-Zip Flip', duration: 0.72, w: 30, z: 0.73,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.95, rArm: -1.95, lArmZ: -0.24, rArmZ: 0.24, lFore: -0.12, rFore: -0.12, lLeg: 0.32, rLeg: 0.52, lKnee: 0.45, rKnee: 0.62, lFoot: 0.55, rFoot: 0.55, lean: 0.32, bob: -0.08 },
      { t: 0.36, flipPitch: Math.PI * 0.96, lArm: -0.75, rArm: -0.75, lArmZ: 0.22, rArmZ: -0.22, lFore: -1.72, rFore: -1.72, lLeg: -1.82, rLeg: -1.58, lKnee: 2.32, rKnee: 2.08, lFoot: 0.52, rFoot: 0.52, lean: 0.58, bob: 0.14 },
      { t: 0.72, flipPitch: Math.PI * 1.90, lArm: -1.68, rArm: -0.52, lArmZ: -0.58, rArmZ: 0.86, lFore: -0.36, rFore: -0.72, lLeg: -1.40, rLeg: 0.38, lLegZ: -0.20, rLegZ: 0.16, lKnee: 1.90, rKnee: 0.45, lFoot: 0.38, rFoot: 0.44, lean: 0.26, bob: 0.06 },
      { t: 1.0, flipPitch: TAU, lArm: -1.30, rArm: -0.78, lArmZ: -0.44, rArmZ: 0.52, lFore: -0.40, rFore: -0.50, lLeg: -0.62, rLeg: 0.24, lKnee: 0.92, rKnee: 0.40, lean: 0.16, bob: 0 },
    ],
  },
  peter_web_gainer: {
    id: 'peter_web_gainer', char: 'peter', kind: 'air',
    label: 'Web Gainer', duration: 0.72, w: 29, z: 0.73,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.95, rArm: -1.95, lArmZ: -0.26, rArmZ: 0.26, lFore: -0.20, rFore: -0.20, lLeg: -0.82, rLeg: 0.45, lKnee: 1.12, rKnee: 0.38, lean: -0.12, bob: -0.08 },
      // Classic spider gainer (forward-moving backflip)
      { t: 0.38, flipPitch: -Math.PI * 1.02, lArm: -1.42, rArm: -1.42, lArmZ: -0.96, rArmZ: 0.96, lFore: -0.42, rFore: -0.42, lLeg: -1.38, rLeg: -0.78, lKnee: 1.65, rKnee: 1.15, lFoot: 0.52, rFoot: 0.52, lean: -0.24, headX: -0.16 },
      { t: 0.74, flipPitch: -Math.PI * 1.90, lArm: -1.55, rArm: -0.68, lArmZ: -0.62, rArmZ: 0.82, lFore: -0.38, rFore: -0.68, lLeg: -1.28, rLeg: 0.34, lKnee: 1.72, rKnee: 0.48, lean: 0.24 },
      { t: 1.0, flipPitch: -TAU, lArm: -1.30, rArm: -0.78, lArmZ: -0.44, rArmZ: 0.52, lFore: -0.40, rFore: -0.50, lLeg: -0.62, rLeg: 0.24, lKnee: 0.92, rKnee: 0.40, lean: 0.16 },
    ],
  },
  peter_wall_spring: {
    id: 'peter_wall_spring', char: 'peter', kind: 'wall',
    label: 'Wall-Spring', duration: 0.58, w: 28, z: 0.74,
    vfx: 'ring',
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: -0.36, lArm: -1.62, rArm: 0.40, lArmZ: -0.68, rArmZ: 0.72, lFore: -0.38, rFore: -0.95, lLeg: -1.25, rLeg: 0.56, lKnee: 1.72, rKnee: 0.26, lean: -0.14, twist: -0.40 },
      { t: 0.46, hipsY: Math.PI, bodyRoll: 0.24, lArm: -1.38, rArm: -1.55, lArmZ: -0.95, rArmZ: 0.92, lFore: -0.45, rFore: -0.40, lLeg: -1.38, rLeg: -0.32, lKnee: 1.82, rKnee: 0.90, lFoot: 0.48, rFoot: 0.48, lean: 0.20, twist: 0.24 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -1.28, rArm: -0.78, lArmZ: -0.44, rArmZ: 0.52, lFore: -0.40, rFore: -0.50, lLeg: -0.60, rLeg: 0.22, lKnee: 0.90, rKnee: 0.40, lean: 0.14, twist: 0 },
    ],
  },
  peter_wall_backflip: {
    id: 'peter_wall_backflip', char: 'peter', kind: 'wall',
    label: 'Wall Back-Tuck', duration: 0.62, w: 28, z: 0.74,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.85, rArm: -1.85, lArmZ: -0.40, rArmZ: 0.40, lFore: -0.52, rFore: -0.52, lLeg: -1.10, rLeg: 0.48, lKnee: 1.48, rKnee: 0.30, lean: -0.18 },
      { t: 0.40, flipPitch: -Math.PI * 1.04, lArm: -1.28, rArm: -1.28, lArmZ: -0.82, rArmZ: 0.82, lFore: -0.62, rFore: -0.62, lLeg: -1.52, rLeg: -1.20, lKnee: 1.98, rKnee: 1.72, lFoot: 0.50, rFoot: 0.50, lean: -0.22 },
      { t: 1.0, flipPitch: -TAU, lArm: -1.28, rArm: -0.78, lArmZ: -0.44, rArmZ: 0.52, lFore: -0.40, rFore: -0.50, lLeg: -0.60, rLeg: 0.22, lKnee: 0.90, rKnee: 0.40, lean: 0.14 },
    ],
  },

  // -------------------------------------------------------------------------
  // INCENDIO (Fallback procedural hero) — Blazing Ember Acrobatics
  // -------------------------------------------------------------------------
  incendio_spring: {
    id: 'incendio_spring', char: 'incendio', kind: 'ground',
    label: 'Ember Spring', duration: 0.54, w: 24, z: 0.78,
    vfx: 'flare',
    keys: [
      { t: 0.0, lArm: 0.52, rArm: -1.35, lArmZ: -0.32, rArmZ: 0.32, lFore: -0.78, rFore: -0.62, lLeg: -0.88, rLeg: 0.46, lKnee: 1.38, rKnee: 0.26, lean: 0.20, bob: -0.12 },
      { t: 0.42, lArm: -1.78, rArm: -0.38, lArmZ: -0.52, rArmZ: 0.68, lFore: -0.42, rFore: -0.85, lLeg: -1.28, rLeg: 0.28, lKnee: 1.78, rKnee: 0.52, lFoot: 0.38, rFoot: 0.42, lean: 0.14, twist: 0.22, bob: 0.06 },
      { t: 1.0, lArm: -1.26, rArm: -0.86, lArmZ: -0.44, rArmZ: 0.48, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.24, lKnee: 0.76, rKnee: 0.36, lean: 0.10, twist: 0, bob: 0 },
    ],
  },
  incendio_stride: {
    id: 'incendio_stride', char: 'incendio', kind: 'ground',
    label: 'Ember Stride', duration: 0.54, w: 24, z: 0.78,
    vfx: 'flare',
    keys: [
      { t: 0.0, lArm: -1.32, rArm: 0.48, lArmZ: -0.32, rArmZ: 0.32, lFore: -0.62, rFore: -0.78, lLeg: 0.44, rLeg: -0.86, lKnee: 0.28, rKnee: 1.36, lean: 0.20, bob: -0.12 },
      { t: 0.44, lArm: -0.36, rArm: -1.74, lArmZ: -0.66, rArmZ: 0.52, lFore: -0.82, rFore: -0.42, lLeg: 0.26, rLeg: -1.24, lKnee: 0.52, rKnee: 1.74, lFoot: 0.40, rFoot: 0.38, lean: 0.14, twist: -0.22, bob: 0.06 },
      { t: 1.0, lArm: -1.26, rArm: -0.86, lArmZ: -0.44, rArmZ: 0.48, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.24, lKnee: 0.76, rKnee: 0.36, lean: 0.10, twist: 0, bob: 0 },
    ],
  },
  incendio_barrel: {
    id: 'incendio_barrel', char: 'incendio', kind: 'chain',
    label: 'Ember Barrel', duration: 0.64, w: 26, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, bodyRoll: 0, lArm: -1.42, rArm: -1.42, lArmZ: -0.72, rArmZ: 0.72, lFore: -0.42, rFore: -0.42, lLeg: -0.60, rLeg: 0.38, lKnee: 0.90, rKnee: 0.40, lean: 0.16 },
      { t: 0.48, bodyRoll: Math.PI, lArm: -1.15, rArm: -1.15, lArmZ: -1.08, rArmZ: 1.08, lFore: -0.35, rFore: -0.35, lLeg: -1.08, rLeg: -0.58, lKnee: 1.48, rKnee: 0.98, lFoot: 0.46, rFoot: 0.46, lean: 0.14 },
      { t: 1.0, bodyRoll: TAU, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.36, lean: 0.10 },
    ],
  },
  incendio_tuck_spin: {
    id: 'incendio_tuck_spin', char: 'incendio', kind: 'chain',
    label: 'Cinder 360', duration: 0.64, w: 27, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.18, rArm: -0.92, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.75, rFore: -0.75, lLeg: -0.85, rLeg: 0.32, lKnee: 1.32, rKnee: 0.45, lean: 0.18 },
      { t: 0.42, hipsY: Math.PI, lArm: -1.35, rArm: -1.35, lArmZ: -0.82, rArmZ: 0.82, lFore: -0.55, rFore: -0.55, lLeg: -1.25, rLeg: -0.42, lKnee: 1.75, rKnee: 1.02, lean: 0.18 },
      { t: 1.0, hipsY: TAU, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.36, lean: 0.10 },
    ],
  },
  incendio_flare_flip: {
    id: 'incendio_flare_flip', char: 'incendio', kind: 'chain',
    label: 'Blaze Flip', duration: 0.68, w: 28, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -2.05, rArm: -2.05, lArmZ: -0.34, rArmZ: 0.34, lFore: -0.42, rFore: -0.42, lLeg: -0.50, rLeg: 0.35, lKnee: 0.80, rKnee: 0.40, lean: 0.10 },
      { t: 0.38, flipPitch: Math.PI, lArm: -0.80, rArm: -0.80, lArmZ: 0.20, rArmZ: -0.20, lFore: -1.72, rFore: -1.72, lLeg: -1.82, rLeg: -1.68, lKnee: 2.32, rKnee: 2.18, lean: 0.58, headX: 0.32 },
      { t: 0.75, flipPitch: Math.PI * 1.88, lArm: -1.45, rArm: -1.45, lArmZ: -0.92, rArmZ: 0.92, lFore: -0.36, rFore: -0.36, lLeg: -0.80, rLeg: -0.18, lKnee: 1.02, rKnee: 0.50, lean: 0.16 },
      { t: 1.0, flipPitch: TAU, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.36, lean: 0.10 },
    ],
  },
  incendio_solar_boost: {
    id: 'incendio_solar_boost', char: 'incendio', kind: 'air',
    label: 'Solar Boost', duration: 0.72, w: 28, z: 0.74,
    vfx: 'flare',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: 0.75, rArm: 0.75, lArmZ: -0.48, rArmZ: 0.48, lFore: -0.18, rFore: -0.18, lLeg: -0.45, rLeg: 0.25, lKnee: 0.75, rKnee: 0.30, lean: -0.18, bob: -0.10 },
      { t: 0.36, flipPitch: Math.PI * 0.94, lArm: -0.75, rArm: -0.75, lArmZ: 0.18, rArmZ: -0.18, lFore: -1.65, rFore: -1.65, lLeg: -1.72, rLeg: -1.44, lKnee: 2.22, rKnee: 1.94, lFoot: 0.52, rFoot: 0.52, lean: 0.52 },
      { t: 0.72, flipPitch: Math.PI * 1.88, lArm: -1.55, rArm: -1.55, lArmZ: -0.98, rArmZ: 0.98, lFore: -0.32, rFore: -0.32, lLeg: -0.85, rLeg: 0.20, lKnee: 1.05, rKnee: 0.45, lean: 0.12 },
      { t: 1.0, flipPitch: TAU, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.36, lean: 0.10 },
    ],
  },
  incendio_ember_backflip: {
    id: 'incendio_ember_backflip', char: 'incendio', kind: 'air',
    label: 'Ember Backflip', duration: 0.70, w: 28, z: 0.74,
    vfx: 'flare',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: 0.70, rArm: 0.70, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.22, rFore: -0.22, lLeg: -0.60, rLeg: 0.30, lKnee: 0.95, rKnee: 0.40, lean: -0.16, bob: -0.08 },
      { t: 0.38, flipPitch: -Math.PI * 1.02, lArm: -1.35, rArm: -1.35, lArmZ: -0.92, rArmZ: 0.92, lFore: -0.45, rFore: -0.45, lLeg: -1.32, rLeg: -0.90, lKnee: 1.72, rKnee: 1.38, lFoot: 0.50, rFoot: 0.50, lean: -0.20 },
      { t: 1.0, flipPitch: -TAU, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.36, lean: 0.10 },
    ],
  },
  incendio_wall_kick: {
    id: 'incendio_wall_kick', char: 'incendio', kind: 'wall',
    label: 'Ember Wall-Kick', duration: 0.58, w: 26, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: -0.34, lArm: -1.52, rArm: 0.45, lArmZ: -0.68, rArmZ: 0.68, lFore: -0.42, rFore: -0.95, lLeg: -1.18, rLeg: 0.52, lKnee: 1.56, rKnee: 0.26, lean: -0.14 },
      { t: 0.48, hipsY: Math.PI, bodyRoll: 0.22, lArm: -1.18, rArm: -1.35, lArmZ: -0.92, rArmZ: 0.92, lFore: -0.50, rFore: -0.45, lLeg: -1.08, rLeg: -0.32, lKnee: 1.48, rKnee: 0.84, lean: 0.16 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.36, lean: 0.10 },
    ],
  },
  incendio_wall_twist: {
    id: 'incendio_wall_twist', char: 'incendio', kind: 'wall',
    label: 'Flare Rebound', duration: 0.56, w: 26, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, bodyRoll: 0.32, lArm: 0.42, rArm: -1.48, lArmZ: -0.64, rArmZ: 0.66, lFore: -0.92, rFore: -0.44, lLeg: 0.50, rLeg: -1.15, lKnee: 0.28, rKnee: 1.55, lean: -0.12 },
      { t: 0.48, bodyRoll: -0.16, lArm: -1.42, rArm: -0.85, lArmZ: -0.78, rArmZ: 0.78, lFore: -0.42, rFore: -0.58, lLeg: -1.18, rLeg: 0.28, lKnee: 1.58, rKnee: 0.48, lean: 0.14 },
      { t: 1.0, bodyRoll: 0, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.36, lean: 0.10 },
    ],
  },

  // -------------------------------------------------------------------------
  // LEDGE LEAPS: off a perch, over the top, head first down the building, then a
  // half somersault to open out. jump.js only plays these over a long drop.
  // -------------------------------------------------------------------------
  miles_leap: {
    id: 'miles_leap', char: 'miles', kind: 'leap',
    label: 'Leap of Faith', duration: 1.7, w: 13, z: 0.7,
    vfx: 'none',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: 0.9, rArm: 0.7, lArmZ: -0.4, rArmZ: 0.4, lFore: -0.3, rFore: -0.3, lLeg: -0.9, rLeg: 0.3, lKnee: 1.3, rKnee: 0.3, lean: 0.3, bob: -0.12 },
      // arms thrown open, then simply letting go: loose limbs, upside down
      { t: 0.3, flipPitch: 1.1, lArm: -1.3, rArm: -1.1, lArmZ: -1.35, rArmZ: 1.3, lFore: -0.35, rFore: -0.25, lLeg: 0.3, rLeg: 0.5, lLegZ: -0.12, rLegZ: 0.14, lKnee: 0.35, rKnee: 0.6, lFoot: 0.5, rFoot: 0.5, lean: -0.2, headX: -0.3 },
      { t: 0.72, flipPitch: 2.75, lArm: -1.9, rArm: -1.5, lArmZ: -1.15, rArmZ: 1.45, lFore: -0.5, rFore: -0.35, lLeg: -0.35, rLeg: 0.25, lLegZ: -0.16, rLegZ: 0.2, lKnee: 0.95, rKnee: 0.45, lFoot: 0.45, rFoot: 0.5, lean: -0.15, twist: 0.2, headX: -0.25 },
      { t: 1.0, flipPitch: TAU, lArm: -1.75, rArm: -0.85, lArmZ: -0.6, rArmZ: 0.75, lFore: -0.45, rFore: -0.65, lLeg: -0.95, rLeg: 0.38, lKnee: 1.35, rKnee: 0.35, lFoot: 0.35, rFoot: 0.3, lean: 0.15 },
    ],
  },
  gwen_leap: {
    id: 'gwen_leap', char: 'gwen', kind: 'leap',
    label: 'Swan Dive', duration: 1.7, w: 14, z: 0.78,
    vfx: 'none',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: 0.5, rArm: 0.5, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.2, rFore: -0.2, lLeg: -0.5, rLeg: 0.4, lKnee: 0.9, rKnee: 0.1, lFoot: 0.8, rFoot: 0.8, bob: -0.1 },
      // a true swan: arched back, arms as wings, one long line to the toes
      { t: 0.32, flipPitch: 1.35, lArm: -1.2, rArm: -1.2, lArmZ: -1.55, rArmZ: 1.55, lFore: -0.12, rFore: -0.12, lLeg: 0.32, rLeg: 0.36, lKnee: 0.05, rKnee: 0.05, lFoot: 0.95, rFoot: 0.95, lHand: -0.2, rHand: -0.2, lean: -0.38, headX: -0.35 },
      { t: 0.74, flipPitch: 2.6, lArm: -2.95, rArm: -2.95, lArmZ: -0.25, rArmZ: 0.25, lFore: -0.1, rFore: -0.1, lLeg: 0.12, rLeg: 0.12, lKnee: 0.03, rKnee: 0.03, lFoot: 0.98, rFoot: 0.98, lean: -0.12 },
      { t: 1.0, flipPitch: TAU, lArm: -1.65, rArm: -1.45, lArmZ: -0.95, rArmZ: 0.95, lFore: -0.25, rFore: -0.25, lLeg: -0.5, rLeg: 0.6, lKnee: 0.5, rKnee: 0.2, lFoot: 0.75, rFoot: 0.8, lean: -0.05 },
    ],
  },
  noir_leap: {
    id: 'noir_leap', char: 'noir', kind: 'leap',
    label: 'Into The Dark', duration: 1.7, w: 11, z: 0.85,
    vfx: 'none',
    keys: [
      // barely a jump: he tips forward off the edge, arms out, and lets the coat open
      { t: 0.0, flipPitch: 0, lArm: -0.2, rArm: -0.2, lArmZ: -0.3, rArmZ: 0.3, lFore: -0.5, rFore: -0.5, lLeg: -0.4, rLeg: -0.2, lKnee: 0.8, rKnee: 0.6, lean: 0.3, bob: -0.1, headX: 0.2 },
      { t: 0.36, flipPitch: 1.4, lArm: -0.5, rArm: -0.5, lArmZ: -1.5, rArmZ: 1.5, lFore: -0.15, rFore: -0.15, lLeg: 0.1, rLeg: 0.12, lLegZ: -0.06, rLegZ: 0.06, lKnee: 0.15, rKnee: 0.2, lFoot: 0.4, rFoot: 0.4, lean: 0, headX: -0.15 },
      { t: 0.76, flipPitch: 2.5, lArm: 0.35, rArm: 0.35, lArmZ: -0.75, rArmZ: 0.75, lFore: -0.2, rFore: -0.2, lLeg: 0.05, rLeg: -0.35, lKnee: 0.25, rKnee: 0.95, lFoot: 0.4, rFoot: 0.3, lean: 0.1 },
      { t: 1.0, flipPitch: TAU, lArm: -1.05, rArm: -0.55, lArmZ: -0.5, rArmZ: 0.6, lFore: -0.95, rFore: -0.85, lLeg: -0.95, rLeg: -0.15, lKnee: 1.35, rKnee: 0.65, lFoot: 0.1, rFoot: 0.15, lean: 0.28 },
    ],
  },
  peter_leap: {
    id: 'peter_leap', char: 'peter', kind: 'leap',
    label: 'Off The Deep End', duration: 1.7, w: 15, z: 0.72,
    vfx: 'none',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: 0.9, rArm: 0.9, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.4, rFore: -0.4, lLeg: -1.1, rLeg: -0.8, lKnee: 1.7, rKnee: 1.4, lLegZ: -0.3, rLegZ: 0.3, lean: 0.4, bob: -0.2 },
      // frog-legged comic-cover spring, arms wide
      { t: 0.28, flipPitch: 1.0, lArm: -1.9, rArm: -1.4, lArmZ: -1.1, rArmZ: 1.35, lFore: -0.3, rFore: -0.4, lLeg: -0.9, rLeg: -0.5, lLegZ: -0.65, rLegZ: 0.65, lKnee: 1.6, rKnee: 1.3, lFoot: 0.4, rFoot: 0.4, lean: -0.1, headX: -0.3 },
      // arms pinned back, straight down
      { t: 0.7, flipPitch: 2.55, lArm: 0.55, rArm: 0.55, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.1, rFore: -0.1, lLeg: 0.15, rLeg: -0.55, lKnee: 0.15, rKnee: 1.25, lFoot: 0.7, rFoot: 0.6, lean: -0.1, headX: -0.35 },
      { t: 1.0, flipPitch: TAU, lArm: -1.6, rArm: -0.55, lArmZ: -0.5, rArmZ: 0.75, lFore: -0.35, rFore: -0.85, lLeg: -1.25, rLeg: 0.42, lKnee: 1.75, rKnee: 0.42, lFoot: 0.45, rFoot: 0.45, lean: 0.24 },
    ],
  },
  incendio_leap: {
    id: 'incendio_leap', char: 'incendio', kind: 'leap',
    label: 'Meteor Dive', duration: 1.7, w: 14, z: 0.76,
    vfx: 'none',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: 0.8, rArm: 0.8, lArmZ: -0.4, rArmZ: 0.4, lFore: -0.3, rFore: -0.3, lLeg: -0.8, rLeg: 0.3, lKnee: 1.3, rKnee: 0.3, lean: 0.3, bob: -0.12 },
      { t: 0.32, flipPitch: 1.3, lArm: -1.2, rArm: -1.2, lArmZ: -1.4, rArmZ: 1.4, lFore: -0.2, rFore: -0.2, lLeg: 0.25, rLeg: 0.3, lKnee: 0.15, rKnee: 0.15, lFoot: 0.7, rFoot: 0.7, lean: -0.25, headX: -0.3 },
      { t: 0.74, flipPitch: 2.55, lArm: 0.6, rArm: 0.6, lArmZ: -0.4, rArmZ: 0.4, lFore: -0.1, rFore: -0.1, lLeg: 0.1, rLeg: 0.15, lKnee: 0.1, rKnee: 0.2, lFoot: 0.8, rFoot: 0.8, lean: -0.1, headX: -0.3 },
      { t: 1.0, flipPitch: TAU, lArm: -1.9, rArm: -1.3, lArmZ: -0.4, rArmZ: 0.5, lFore: -0.3, rFore: -0.4, lLeg: -0.7, rLeg: 0.35, lKnee: 1.0, rKnee: 0.2, lFoot: 0.45, rFoot: 0.35, lean: 0.1 },
    ],
  },

  // -------------------------------------------------------------------------
  // WALL BOOSTS: Space while holding a wall. Push off, stretch up it, hands ready to grab again.
  // No spins: each hero differs only in the line they hold on the way up.
  // -------------------------------------------------------------------------
  miles_wall_boost: {
    id: 'miles_wall_boost', char: 'miles', kind: 'boost',
    label: 'Wall Pop', duration: 0.7, w: 24, z: 0.76,
    vfx: 'venom',
    keys: [
      { t: 0.0, lArm: -2.2, rArm: -1.9, lArmZ: -0.3, rArmZ: 0.35, lFore: -0.9, rFore: -1.0, lLeg: -1.3, rLeg: -0.9, lLegZ: -0.2, rLegZ: 0.2, lKnee: 1.9, rKnee: 1.6, lean: 0.18, bob: -0.18 },
      { t: 0.3, lArm: -2.95, rArm: -0.3, lArmZ: -0.15, rArmZ: 0.45, lFore: -0.15, rFore: -0.8, lLeg: 0.15, rLeg: -0.9, lKnee: 0.2, rKnee: 1.5, lFoot: 0.6, rFoot: 0.3, lean: -0.05, twist: 0.15, headX: -0.3 },
      { t: 0.65, lArm: -2.95, rArm: -0.3, lArmZ: -0.15, rArmZ: 0.45, lFore: -0.15, rFore: -0.8, lLeg: 0.15, rLeg: -0.9, lKnee: 0.2, rKnee: 1.5, lFoot: 0.6, rFoot: 0.3, lean: -0.05, twist: 0.15, headX: -0.3 },
      { t: 1.0, lArm: -1.9, rArm: -1.6, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.5, rFore: -0.6, lLeg: -0.75, rLeg: -0.2, lKnee: 1.2, rKnee: 0.6, lFoot: 0.2, rFoot: 0.25, lean: 0.12 },
    ],
  },
  gwen_wall_boost: {
    id: 'gwen_wall_boost', char: 'gwen', kind: 'boost',
    label: 'Light Rise', duration: 0.7, w: 25, z: 0.8,
    vfx: 'silk',
    keys: [
      { t: 0.0, lArm: -1.6, rArm: -1.6, lArmZ: -0.4, rArmZ: 0.4, lFore: -0.8, rFore: -0.8, lLeg: -1.1, rLeg: -1.0, lLegZ: -0.3, rLegZ: 0.3, lKnee: 1.7, rKnee: 1.6, lFoot: 0.2, rFoot: 0.2, lean: 0.05, bob: -0.16 },
      { t: 0.3, lArm: -2.8, rArm: -2.6, lArmZ: -0.25, rArmZ: 0.3, lFore: -0.25, rFore: -0.3, lLeg: 0.15, rLeg: -0.35, lKnee: 0.05, rKnee: 0.6, lFoot: 0.95, rFoot: 0.9, lean: -0.08, headX: -0.2 },
      { t: 0.65, lArm: -2.8, rArm: -2.6, lArmZ: -0.25, rArmZ: 0.3, lFore: -0.25, rFore: -0.3, lLeg: 0.15, rLeg: -0.35, lKnee: 0.05, rKnee: 0.6, lFoot: 0.95, rFoot: 0.9, lean: -0.08, headX: -0.2 },
      { t: 1.0, lArm: -1.9, rArm: -1.6, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.5, rFore: -0.6, lLeg: -0.75, rLeg: -0.2, lKnee: 1.2, rKnee: 0.6, lFoot: 0.2, rFoot: 0.25, lean: 0.12 },
    ],
  },
  noir_wall_boost: {
    id: 'noir_wall_boost', char: 'noir', kind: 'boost',
    label: 'Heavy Vault', duration: 0.7, w: 19, z: 0.86,
    vfx: 'shadow',
    keys: [
      { t: 0.0, lArm: -1.9, rArm: -1.9, lArmZ: -0.4, rArmZ: 0.4, lFore: -1.1, rFore: -1.1, lLeg: -1.35, rLeg: -1.2, lLegZ: -0.3, rLegZ: 0.3, lKnee: 2.0, rKnee: 1.9, lean: 0.3, bob: -0.22, headX: 0.1 },
      { t: 0.3, lArm: -2.5, rArm: -0.5, lArmZ: -0.25, rArmZ: 0.35, lFore: -0.5, rFore: -1.1, lLeg: -0.1, rLeg: -0.7, lKnee: 0.5, rKnee: 1.25, lFoot: 0.4, rFoot: 0.3, lean: 0.12, headX: -0.1 },
      { t: 0.65, lArm: -2.5, rArm: -0.5, lArmZ: -0.25, rArmZ: 0.35, lFore: -0.5, rFore: -1.1, lLeg: -0.1, rLeg: -0.7, lKnee: 0.5, rKnee: 1.25, lFoot: 0.4, rFoot: 0.3, lean: 0.12, headX: -0.1 },
      { t: 1.0, lArm: -1.9, rArm: -1.6, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.5, rFore: -0.6, lLeg: -0.75, rLeg: -0.2, lKnee: 1.2, rKnee: 0.6, lFoot: 0.2, rFoot: 0.25, lean: 0.12 },
    ],
  },
  peter_wall_boost: {
    id: 'peter_wall_boost', char: 'peter', kind: 'boost',
    label: 'Wall Boost', duration: 0.7, w: 25, z: 0.76,
    vfx: 'ring',
    keys: [
      { t: 0.0, lArm: -2.3, rArm: -2.3, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.8, rFore: -0.8, lLeg: -1.4, rLeg: -1.4, lLegZ: -0.5, rLegZ: 0.5, lKnee: 2.0, rKnee: 2.0, lean: 0.2, bob: -0.2 },
      { t: 0.3, lArm: -2.9, rArm: -2.7, lArmZ: -0.2, rArmZ: 0.25, lFore: -0.2, rFore: -0.35, lLeg: 0.1, rLeg: -0.8, lLegZ: -0.1, rLegZ: 0.2, lKnee: 0.2, rKnee: 1.35, lFoot: 0.6, rFoot: 0.4, lean: -0.08, headX: -0.3 },
      { t: 0.65, lArm: -2.9, rArm: -2.7, lArmZ: -0.2, rArmZ: 0.25, lFore: -0.2, rFore: -0.35, lLeg: 0.1, rLeg: -0.8, lLegZ: -0.1, rLegZ: 0.2, lKnee: 0.2, rKnee: 1.35, lFoot: 0.6, rFoot: 0.4, lean: -0.08, headX: -0.3 },
      { t: 1.0, lArm: -1.9, rArm: -1.6, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.5, rFore: -0.6, lLeg: -0.75, rLeg: -0.2, lKnee: 1.2, rKnee: 0.6, lFoot: 0.2, rFoot: 0.25, lean: 0.12 },
    ],
  },
  incendio_wall_boost: {
    id: 'incendio_wall_boost', char: 'incendio', kind: 'boost',
    label: 'Ember Rise', duration: 0.7, w: 24, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, lArm: -1.8, rArm: -1.8, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.8, rFore: -0.8, lLeg: -1.25, rLeg: -1.1, lLegZ: -0.25, rLegZ: 0.25, lKnee: 1.85, rKnee: 1.7, lean: 0.2, bob: -0.18 },
      { t: 0.3, lArm: 0.45, rArm: 0.45, lArmZ: -0.4, rArmZ: 0.4, lFore: -0.2, rFore: -0.2, lLeg: 0.15, rLeg: -0.15, lKnee: 0.15, rKnee: 0.4, lFoot: 0.7, rFoot: 0.65, lean: -0.08, headX: -0.3 },
      { t: 0.65, lArm: 0.45, rArm: 0.45, lArmZ: -0.4, rArmZ: 0.4, lFore: -0.2, rFore: -0.2, lLeg: 0.15, rLeg: -0.15, lKnee: 0.15, rKnee: 0.4, lFoot: 0.7, rFoot: 0.65, lean: -0.08, headX: -0.3 },
      { t: 1.0, lArm: -1.9, rArm: -1.6, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.5, rFore: -0.6, lLeg: -0.75, rLeg: -0.2, lKnee: 1.2, rKnee: 0.6, lFoot: 0.2, rFoot: 0.25, lean: 0.12 },
    ],
  },
};

export function getJumpTrick(trickId) {
  return trickId ? JUMP_TRICKS[trickId] ?? null : null;
}

const POSE_KEYS = Object.keys(ZERO_JUMP_POSE);

// Evaluate keyframed 3D jump trick pose into `out` (zero allocation).
// `u` is normalized trick progress in [0, 1].
export function sampleJumpPose(trick, u, out) {
  const keys = trick.keys;
  const clamped = u <= 0 ? 0 : u >= 1 ? 1 : u;
  let i = 0;
  while (i < keys.length - 2 && clamped > keys[i + 1].t) i++;
  const k0 = keys[i];
  const k1 = keys[Math.min(i + 1, keys.length - 1)];
  const span = Math.max(1e-5, k1.t - k0.t);
  const f = (clamped - k0.t) / span;
  const prev = keys[i - 1], next = keys[i + 2];
  for (let p = 0; p < POSE_KEYS.length; p++) {
    const key = POSE_KEYS[p];
    const v0 = k0[key] !== undefined ? k0[key] : ZERO_JUMP_POSE[key];
    const v1 = k1[key] !== undefined ? k1[key] : ZERO_JUMP_POSE[key];
    out[key] = poseSegment(f, span, prev?.[key] ?? ZERO_JUMP_POSE[key], v0, v1,
      next?.[key] ?? ZERO_JUMP_POSE[key], prev && k0.t - prev.t, next && next.t - k1.t);
  }
  return out;
}
