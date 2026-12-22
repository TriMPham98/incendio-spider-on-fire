import { poseSegment } from './motionCurve.js';

// ===========================================================================
// Character-specific jump physics, 3D acrobatic trick keyframes, airborne
// stances, and landing styles.
// Shared by local player (jump.js, player.js), procedural rig (hero.js),
// VFX (attackVfx.js), and remote players (remotePlayer.js) so every hero
// leaps and flips identically in solo and multiplayer.
//
// Design rule: Every hero jumps like an athletic Spider-person first — their
// discipline (Gwen's quick changes of lead, Miles's loose parkour, Noir's compact grit,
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
    groundVy: 12.35,        // snappy superhuman street-parkour spring (~3.1 m)
    chargeVy: 20.2,         // full-charge Venom catapult (~9.0 m)
    sprintFwdBoost: 3.4,    // forward burst when jumping out of a sprint
    chargeFwdBoost: 8.5,    // huge forward street-clearing surge on charged leap
    chainVyStep: 0.95,      // extra lift per rhythm-chained jump
    chainFwdStep: 1.55,     // extra forward pop per chain step
    apexGravity: 0.72,      // crisp hang beat right at the apex
    fallGravity: 1.20,      // snappy pull back down from terrestrial hops
    airVy: 12.2,            // Venom Leap upward launch
    airFwd: 10.6,           // explosive forward Venom surge
    airLabel: 'Venom Leap',
    wallKickVy: 11.6,
    wallKickPush: 10.8,
    holdGravity: 0.72,      // crisp variable-arc lift while holding Space
    holdDuration: 0.24,
    airFloatGravity: 0.78,  // brief hang after Venom Leap
    airFloatDuration: 0.26,
    airControl: 19,         // agile parkour mid-air redirection
    fovKickGround: 2.8,
    fovKickAir: 6.5,
    shakeAir: 0.08,
    groundHops: ['miles_pop', 'miles_skip_hop'],
    chargeTrick: 'miles_venom_vault',
    chainTricks: ['miles_vault_twist', 'miles_side_flip', 'miles_cork'],
    manualTricks: ['miles_side_flip', 'miles_vault_twist', 'miles_cork', 'miles_venom_flip'], // A, D, W, S
    airTricks: ['miles_venom_leap', 'miles_venom_flip'],
    wallTricks: ['miles_wall_rebound', 'miles_wall_pop'],
    swingTricks: ['miles_cork', 'miles_side_flip'],
    leapTrick: 'miles_leap',
    springTrick: 'miles_wall_boost',
    wallSpringVy: 17.5,     // boost straight up the wall
  },
  gwen: {
    id: 'gwen',
    groundVy: 12.85,        // light, soaring athletic takeoff (~3.4 m)
    chargeVy: 21.0,         // full-charge Silk Vault (~9.8 m)
    sprintFwdBoost: 2.8,
    chargeFwdBoost: 7.4,
    chainVyStep: 1.0,
    chainFwdStep: 1.35,
    apexGravity: 0.62,      // lightest, most suspended apex beat
    fallGravity: 1.14,      // silky controlled descent
    airVy: 12.8,            // vault lift
    airFwd: 8.2,            // silky horizontal glide
    airLabel: 'Silk Vault',
    wallKickVy: 12.0,
    wallKickPush: 10.0,
    holdGravity: 0.62,      // subtly lighter hang-time while holding Space
    holdDuration: 0.34,
    airFloatGravity: 0.60,  // clean apex suspension without moon-gravity float
    airFloatDuration: 0.36,
    airControl: 21,         // effortless aerial redirection
    fovKickGround: 2.9,
    fovKickAir: 5.5,
    shakeAir: 0.05,
    groundHops: ['gwen_stride_hop', 'gwen_switch_hop'],
    chargeTrick: 'gwen_silk_soar',
    chainTricks: ['gwen_half_turn', 'gwen_ribbon_tuck', 'gwen_aerial_turn'],
    manualTricks: ['gwen_half_turn', 'gwen_ribbon_tuck', 'gwen_aerial_turn', 'gwen_silk_layout'], // A, D, W, S
    airTricks: ['gwen_silk_vault'],
    reverseTrick: 'gwen_silk_layout',
    wallTricks: ['gwen_wall_turn', 'gwen_wall_vault'],
    swingTricks: ['gwen_ribbon_tuck', 'gwen_aerial_turn'],
    leapTrick: 'gwen_leap',
    springTrick: 'gwen_wall_boost',
    wallSpringVy: 18.2,     // boost straight up the wall
  },
  noir: {
    id: 'noir',
    groundVy: 12.55,        // powerful rooftop stalker leap (~3.2 m)
    chargeVy: 21.6,         // highest vertical gargoyle super-vault (~10.2 m)
    sprintFwdBoost: 2.6,
    chargeFwdBoost: 6.4,
    chainVyStep: 0.88,
    chainFwdStep: 1.15,
    apexGravity: 0.76,      // heavier, weighted apex
    fallGravity: 1.24,      // drops with pulp-hero authority
    airVy: 13.2,            // highest vertical air vault
    airFwd: 6.8,
    airLabel: 'Gargoyle Rise',
    wallKickVy: 12.2,
    wallKickPush: 11.4,     // heavy alleyway ricochet
    holdGravity: 0.76,
    holdDuration: 0.22,
    airFloatGravity: 0.70,  // controlled brooding apex hang
    airFloatDuration: 0.28,
    airControl: 16,
    fovKickGround: 3.0,
    fovKickAir: 6.8,
    shakeAir: 0.10,
    groundHops: ['noir_prowl', 'noir_stalk_step'],
    chargeTrick: 'noir_gargoyle_leap',
    chainTricks: ['noir_hurdle', 'noir_shoulder_tuck', 'noir_gargoyle_flip'],
    manualTricks: ['noir_hurdle', 'noir_shoulder_tuck', 'noir_gargoyle_flip', 'noir_shadow_vault'], // A, D, W, S
    airTricks: ['noir_grapple_rise'],
    reverseTrick: 'noir_shadow_vault',
    wallTricks: ['noir_alley_ricochet', 'noir_wall_drop'],
    swingTricks: ['noir_gargoyle_flip', 'noir_shoulder_tuck'],
    leapTrick: 'noir_leap',
    springTrick: 'noir_wall_boost',
    wallSpringVy: 19.0,     // boost straight up the wall
  },
  peter: {
    id: 'peter',
    groundVy: 12.65,        // crisp veteran Spider-Man spring (~3.3 m)
    chargeVy: 20.8,         // iconic comic-book Super-Leap (~9.5 m)
    sprintFwdBoost: 3.2,    // strong forward acrobatic vault
    chargeFwdBoost: 7.8,
    chainVyStep: 0.96,      // smooth escalating combo bounce
    chainFwdStep: 1.48,
    apexGravity: 0.68,      // signature classic comic-cover hang beat
    fallGravity: 1.18,
    airVy: 12.6,            // iconic Web-Zip Flip lift
    airFwd: 9.4,            // nimble classic forward burst
    airLabel: 'Web-Zip Flip',
    wallKickVy: 12.0,
    wallKickPush: 11.0,     // springy Queens rooftop wall rebound
    holdGravity: 0.66,      // effortless veteran aerial hang
    holdDuration: 0.29,
    airFloatGravity: 0.68,  // clean comic-book pose apex
    airFloatDuration: 0.32,
    airControl: 22,         // razor-sharp classic mid-air control
    fovKickGround: 2.9,
    fovKickAir: 6.4,
    shakeAir: 0.07,
    groundHops: ['peter_spider_hop', 'peter_rooftop_bound'],
    chargeTrick: 'peter_super_leap',
    chainTricks: ['peter_front_tuck', 'peter_twist_flip'],
    manualTricks: ['peter_backflip', 'peter_front_tuck', 'peter_twist_flip', 'peter_web_gainer'], // A, D, W, S
    airTricks: ['peter_web_zip'],
    reverseTrick: 'peter_web_gainer',
    wallTricks: ['peter_wall_spring', 'peter_wall_backflip'],
    swingTricks: ['peter_twist_flip', 'peter_front_tuck'],
    leapTrick: 'peter_leap',
    springTrick: 'peter_wall_boost',
    wallSpringVy: 18.0,     // boost straight up the wall
  },
  incendio: {
    id: 'incendio',
    groundVy: 12.45,
    chargeVy: 20.4,
    sprintFwdBoost: 3.0,
    chargeFwdBoost: 7.6,
    chainVyStep: 0.92,
    chainFwdStep: 1.38,
    apexGravity: 0.70,
    fallGravity: 1.18,
    airVy: 12.5,
    airFwd: 9.0,
    airLabel: 'Solar Boost',
    wallKickVy: 11.8,
    wallKickPush: 10.4,
    holdGravity: 0.68,
    holdDuration: 0.28,
    airFloatGravity: 0.70,
    airFloatDuration: 0.32,
    airControl: 18,
    fovKickGround: 2.8,
    fovKickAir: 6.2,
    shakeAir: 0.08,
    groundHops: ['incendio_spring', 'incendio_stride'],
    chargeTrick: 'incendio_solar_vault',
    chainTricks: ['incendio_barrel', 'incendio_tuck_spin', 'incendio_flare_flip'],
    manualTricks: ['incendio_barrel', 'incendio_tuck_spin', 'incendio_flare_flip', 'incendio_ember_backflip'], // A, D, W, S
    airTricks: ['incendio_solar_boost'],
    reverseTrick: 'incendio_ember_backflip',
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

const POSE_KEYS = Object.keys(ZERO_JUMP_POSE);

// Give the limb springs time to reach the launch pose before the fastest rotation.
const FRONT_DRIVE = { t: 0.16, flipPitch: 0.38, lArm: -0.38, rArm: -0.64, lArmZ: -0.48, rArmZ: 0.54, lFore: -0.52, rFore: -0.58, lLeg: -1.36, rLeg: -0.65, lLegZ: -0.26, rLegZ: 0.18, lKnee: 1.86, rKnee: 1.32, lFoot: 0.44, rFoot: 0.54, lean: 0.34, headX: 0.12, bob: 0.05 };
const BACK_DRIVE = { t: 0.16, flipPitch: -0.38, lArm: -2.42, rArm: -2.28, lArmZ: -0.48, rArmZ: 0.54, lFore: -0.52, rFore: -0.58, lLeg: -1.36, rLeg: 0.36, lLegZ: -0.26, rLegZ: 0.18, lKnee: 1.86, rKnee: 0.38, lFoot: 0.44, rFoot: 0.54, lean: -0.24, headX: -0.28, bob: 0.05 };

// A running takeoff leaves from one leg: straight at the knee, up on the toes, body at full height.
const TOE_OFF = { rLeg: 0.50, rLegZ: 0.10, rKnee: 0.16, rFoot: 0.58, bob: 0.03 };

// Gwen leads with a long push-off toe extension, suspends cleanly at the apex, then reaches for the ground.
// Mirror the whole stride so the takeoff can follow either foot of the run.
const GWEN_READY = {
  lArm: -0.96, rArm: -0.58, lArmZ: -0.74, rArmZ: 0.60, lFore: -0.68, rFore: -0.82,
  lLeg: -0.62, rLeg: -0.14, lLegZ: -0.18, rLegZ: 0.14, lKnee: 1.06, rKnee: 0.84,
  lFoot: -0.06, rFoot: 0.14, lean: 0.18, twist: -0.08, headX: 0.08,
};
const GWEN_STRIDE = [
  // Explosive push-off extension: back leg drives straight off pointed toes, lead knee punches up
  { t: 0, lArm: 0.56, rArm: -1.42, lArmZ: -0.32, rArmZ: 0.26, lFore: -0.78, rFore: -0.68, lLeg: -1.16, rLeg: 0.56, lLegZ: -0.18, rLegZ: 0.08, lKnee: 1.48, rKnee: 0.14, lFoot: 0.22, rFoot: 0.68, lean: 0.18, twist: 0.26, headX: -0.14, bob: 0.04 },
  // Rising stag extension: long balletic split-line, shoulder leading, chin lifted
  { t: 0.28, lArm: 0.64, rArm: -1.68, lArmZ: -0.52, rArmZ: 0.34, lFore: -0.50, rFore: -0.44, lLeg: -1.42, rLeg: 0.44, lLegZ: -0.24, rLegZ: 0.10, lKnee: 1.72, rKnee: 0.32, lFoot: 0.42, rFoot: 0.66, lean: 0.14, twist: 0.30, hipsY: -0.16, torsoZ: -0.10, headX: -0.14, bob: 0.07 },
  // Suspended apex: trailing heel folds gracefully late, arms open wide in clean balance
  { t: 0.56, lArm: -0.12, rArm: -1.48, lArmZ: -0.94, rArmZ: 0.66, lFore: -0.48, rFore: -0.46, lLeg: -1.14, rLeg: -0.06, lLegZ: -0.30, rLegZ: 0.18, lKnee: 1.76, rKnee: 1.32, lFoot: 0.36, rFoot: 0.50, lean: 0.20, twist: 0.04, hipsY: -0.04, torsoZ: -0.12, headX: -0.04, bob: 0.04 },
  // Descent reach: front foot swings underneath to spot the pavement
  { t: 0.82, lArm: -0.72, rArm: -0.94, lArmZ: -0.84, rArmZ: 0.66, lFore: -0.72, rFore: -0.58, lLeg: -0.68, rLeg: -0.34, lLegZ: -0.20, rLegZ: 0.20, lKnee: 1.08, rKnee: 1.24, lFoot: -0.12, rFoot: 0.18, lean: 0.20, twist: -0.12, hipsY: 0.06, headX: 0.10, bob: 0.01 },
  { t: 1, ...GWEN_READY, lLeg: -0.56, rLeg: -0.32, lKnee: 1.04, rKnee: 0.96 },
];
function mirrorStride(pose) {
  const mirrored = {};
  for (const [key, value] of Object.entries(pose)) {
    const side = /^[lr][A-Z]/.test(key);
    const target = side ? (key[0] === 'l' ? 'r' : 'l') + key.slice(1) : key;
    mirrored[target] = /[YZ]$/.test(key) || key === 'twist' ? -value : value;
  }
  return mirrored;
}
const GWEN_SWITCH = GWEN_STRIDE.map(mirrorStride);

// Full-arc character-distinct ground hops (0.0 toe-off -> 0.28 rise -> 0.56 apex -> 0.84 descend -> 1.0 landing-ready)
const MILES_HOP = [
  { t: 0.0, lArm: 0.62, rArm: -1.48, lArmZ: -0.36, rArmZ: 0.34, lFore: -0.88, rFore: -0.62, lLeg: -1.12, rLeg: 0.54, lLegZ: -0.24, rLegZ: 0.10, lKnee: 1.48, rKnee: 0.16, lFoot: 0.12, rFoot: 0.56, lean: 0.22, twist: 0.26, headX: -0.12, bob: 0.04 },
  { t: 0.28, lArm: 0.58, rArm: -1.82, lArmZ: -0.68, rArmZ: 0.40, lFore: -0.76, rFore: -0.52, lLeg: -1.34, rLeg: 0.24, lLegZ: -0.34, rLegZ: 0.16, lKnee: 1.92, rKnee: 0.68, lFoot: 0.24, rFoot: 0.36, lean: 0.18, twist: 0.28, torsoZ: -0.12, hipsY: -0.14, headX: -0.08, lLegY: -0.24, rLegY: 0.08, bob: 0.07 },
  { t: 0.56, lArm: 0.16, rArm: -1.32, lArmZ: -1.14, rArmZ: 0.72, lFore: -0.92, rFore: -0.58, lLeg: -1.04, rLeg: -0.08, lLegZ: -0.44, rLegZ: 0.26, lKnee: 1.66, rKnee: 1.54, lFoot: 0.10, rFoot: 0.34, lean: 0.20, twist: -0.20, torsoZ: -0.18, hipsY: 0.06, headX: -0.04, lLegY: -0.18, rLegY: 0.14, bob: 0.03 },
  { t: 0.84, lArm: -0.76, rArm: -0.82, lArmZ: -0.78, rArmZ: 0.76, lFore: -0.74, rFore: -0.78, lLeg: -0.72, rLeg: -0.22, lLegZ: -0.26, rLegZ: 0.24, lKnee: 1.24, rKnee: 0.96, lFoot: -0.14, rFoot: 0.10, lean: 0.22, twist: -0.08, torsoZ: -0.05, headX: 0.12, bob: 0.0 },
  { t: 1.0, lArm: -0.96, rArm: -0.68, lArmZ: -0.56, rArmZ: 0.62, lFore: -0.72, rFore: -0.76, lLeg: -0.62, rLeg: -0.26, lLegZ: -0.22, rLegZ: 0.22, lKnee: 1.12, rKnee: 0.88, lFoot: -0.18, rFoot: -0.12, lean: 0.22, twist: 0, headX: 0.14, bob: 0 },
];
const MILES_HOP_ALT = MILES_HOP.map(mirrorStride);

const NOIR_HOP = [
  { t: 0.0, lArm: 0.64, rArm: -1.04, lArmZ: -0.26, rArmZ: 0.36, lFore: -1.06, rFore: -0.88, lLeg: -1.08, rLeg: 0.50, lLegZ: -0.20, rLegZ: 0.14, lKnee: 1.48, rKnee: 0.22, lFoot: 0.04, rFoot: 0.36, lean: 0.30, twist: 0.18, headX: 0.04, bob: 0.03 },
  { t: 0.28, lArm: 0.42, rArm: -1.26, lArmZ: -0.46, rArmZ: 0.38, lFore: -0.94, rFore: -1.08, lLeg: -1.26, rLeg: -0.18, lLegZ: -0.32, rLegZ: 0.18, lKnee: 1.84, rKnee: 0.98, lFoot: -0.04, rFoot: 0.18, lean: 0.38, twist: 0.20, headX: 0.12, lLegY: -0.20, rLegY: 0.10, bob: 0.05 },
  { t: 0.56, lArm: -0.52, rArm: -0.86, lArmZ: -0.58, rArmZ: 0.62, lFore: -1.16, rFore: -1.06, lLeg: -1.10, rLeg: -0.62, lLegZ: -0.34, rLegZ: 0.30, lKnee: 1.76, rKnee: 1.62, lFoot: -0.08, rFoot: 0.06, lean: 0.42, twist: -0.06, headX: 0.12, lLegY: -0.18, rLegY: 0.18, bob: 0.02 },
  { t: 0.84, lArm: -0.82, rArm: -0.56, lArmZ: -0.54, rArmZ: 0.60, lFore: -1.06, rFore: -0.96, lLeg: -0.78, rLeg: -0.34, lLegZ: -0.28, rLegZ: 0.26, lKnee: 1.32, rKnee: 1.12, lFoot: -0.14, rFoot: -0.08, lean: 0.34, twist: 0, headX: 0.14, bob: 0.0 },
  { t: 1.0, lArm: -0.94, rArm: -0.54, lArmZ: -0.50, rArmZ: 0.56, lFore: -1.04, rFore: -0.92, lLeg: -0.70, rLeg: -0.28, lLegZ: -0.26, rLegZ: 0.24, lKnee: 1.24, rKnee: 1.02, lFoot: -0.16, rFoot: -0.10, lean: 0.30, twist: 0, headX: 0.14, bob: 0 },
];
const NOIR_HOP_ALT = NOIR_HOP.map(mirrorStride);

const PETER_HOP = [
  { t: 0.0, lArm: 0.58, rArm: -1.52, lArmZ: -0.34, rArmZ: 0.32, lFore: -0.82, rFore: -0.56, lLeg: -1.18, rLeg: 0.56, lLegZ: -0.24, rLegZ: 0.12, lKnee: 1.58, rKnee: 0.14, lFoot: 0.24, rFoot: 0.62, lean: 0.22, twist: 0.22, headX: -0.14, bob: 0.04 },
  // Iconic classic comic Spider-Man vault: lead knee high & turned out, trailing leg long, web wrist ready
  { t: 0.28, lArm: 0.44, rArm: -1.78, lArmZ: -0.62, rArmZ: 0.38, lFore: -0.76, rFore: -0.54, lLeg: -1.48, rLeg: 0.38, lLegZ: -0.40, rLegZ: 0.18, lKnee: 2.04, rKnee: 0.48, lFoot: 0.40, rFoot: 0.54, lean: 0.28, twist: 0.22, headX: -0.10, lLegY: -0.30, rLegY: 0.12, bob: 0.07 },
  { t: 0.56, lArm: -0.42, rArm: -1.24, lArmZ: -0.96, rArmZ: 0.76, lFore: -0.84, rFore: -0.56, lLeg: -1.18, rLeg: -0.20, lLegZ: -0.46, rLegZ: 0.32, lKnee: 1.82, rKnee: 1.48, lFoot: 0.22, rFoot: 0.42, lean: 0.30, twist: -0.10, headX: -0.02, lLegY: -0.28, rLegY: 0.20, bob: 0.03 },
  { t: 0.84, lArm: -0.96, rArm: -0.72, lArmZ: -0.72, rArmZ: 0.72, lFore: -0.72, rFore: -0.76, lLeg: -0.76, rLeg: -0.24, lLegZ: -0.28, rLegZ: 0.24, lKnee: 1.28, rKnee: 0.96, lFoot: -0.14, rFoot: 0.08, lean: 0.24, twist: 0.04, headX: 0.12, lLegY: -0.12, rLegY: 0.10, bob: 0 },
  { t: 1.0, lArm: -1.04, rArm: -0.68, lArmZ: -0.54, rArmZ: 0.58, lFore: -0.68, rFore: -0.74, lLeg: -0.66, rLeg: -0.26, lLegZ: -0.22, rLegZ: 0.22, lKnee: 1.14, rKnee: 0.88, lFoot: -0.18, rFoot: -0.10, lean: 0.22, twist: 0, headX: 0.14, bob: 0 },
];
const PETER_HOP_ALT = PETER_HOP.map(mirrorStride);

const INCENDIO_HOP = [
  { t: 0.0, lArm: 0.56, rArm: -1.46, lArmZ: -0.34, rArmZ: 0.34, lFore: -0.74, rFore: -0.54, lLeg: -1.14, rLeg: 0.54, lLegZ: -0.22, rLegZ: 0.12, lKnee: 1.50, rKnee: 0.16, lFoot: 0.22, rFoot: 0.58, lean: 0.20, twist: 0.22, headX: -0.12, bob: 0.04 },
  { t: 0.28, lArm: 0.48, rArm: -1.78, lArmZ: -0.60, rArmZ: 0.38, lFore: -0.68, rFore: -0.50, lLeg: -1.36, rLeg: 0.30, lLegZ: -0.34, rLegZ: 0.14, lKnee: 1.86, rKnee: 0.52, lFoot: 0.38, rFoot: 0.48, lean: 0.18, twist: 0.22, headX: -0.08, lLegY: -0.22, rLegY: 0.10, bob: 0.07 },
  { t: 0.56, lArm: -0.46, rArm: -1.36, lArmZ: -0.92, rArmZ: 0.72, lFore: -0.76, rFore: -0.52, lLeg: -1.02, rLeg: -0.08, lLegZ: -0.38, rLegZ: 0.26, lKnee: 1.58, rKnee: 1.28, lFoot: 0.20, rFoot: 0.38, lean: 0.20, twist: 0.06, headX: -0.02, lLegY: -0.16, rLegY: 0.14, bob: 0.03 },
  { t: 0.84, lArm: -0.94, rArm: -0.76, lArmZ: -0.68, rArmZ: 0.68, lFore: -0.66, rFore: -0.70, lLeg: -0.68, rLeg: -0.22, lLegZ: -0.24, rLegZ: 0.22, lKnee: 1.16, rKnee: 0.90, lFoot: -0.12, rFoot: 0.06, lean: 0.20, twist: 0, headX: 0.10, bob: 0 },
  { t: 1.0, lArm: -1.04, rArm: -0.72, lArmZ: -0.52, rArmZ: 0.56, lFore: -0.62, rFore: -0.68, lLeg: -0.60, rLeg: -0.24, lLegZ: -0.20, rLegZ: 0.20, lKnee: 1.08, rKnee: 0.86, lFoot: -0.16, rFoot: -0.10, lean: 0.18, twist: 0, headX: 0.12, bob: 0 },
];
const INCENDIO_HOP_ALT = INCENDIO_HOP.map(mirrorStride);

// ===========================================================================
// Keyframed 3D Jump Tricks
// Each trick has:
//   id, char, kind ('ground'|'charge'|'chain'|'air'|'wall'|'leap'|'boost'), label, duration (s),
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
    label: 'Parkour Pop', duration: 0.86, w: 22, z: 0.78,
    vfx: 'pop',
    keys: MILES_HOP,
  },
  miles_skip_hop: {
    id: 'miles_skip_hop', char: 'miles', kind: 'ground',
    label: 'Street Stride', duration: 0.86, w: 22, z: 0.78,
    vfx: 'pop',
    keys: MILES_HOP_ALT,
  },
  miles_venom_vault: {
    id: 'miles_venom_vault', char: 'miles', kind: 'charge',
    label: 'Venom Catapult', duration: 1.40, w: 25, z: 0.74,
    vfx: 'venom',
    keys: [
      // Explosive upward rocket launch off sneakers (zero vertical spin)
      { t: 0.0, flipPitch: 0, lArm: -2.38, rArm: -2.08, lArmZ: -0.34, rArmZ: 0.38, lFore: -0.36, rFore: -0.48, lLeg: -0.92, rLeg: 0.58, lLegZ: -0.24, rLegZ: 0.14, lKnee: 1.24, rKnee: 0.14, lFoot: 0.34, rFoot: 0.66, lean: -0.06, headX: -0.20, bob: 0.08 },
      // Iconic loose Spider-Verse mid-air parkour crouch-vault: chest pitched forward, wide asymmetric knees
      { t: 0.28, flipPitch: 0.36, bodyRoll: -0.16, lArm: -1.68, rArm: 0.58, lArmZ: -0.54, rArmZ: 0.88, lFore: -0.58, rFore: -0.74, lLeg: -1.58, rLeg: -0.46, lLegZ: -0.46, rLegZ: 0.36, lKnee: 2.14, rKnee: 1.48, lFoot: 0.38, rFoot: 0.44, lean: 0.44, twist: 0.24, torsoZ: -0.14, headX: -0.14, lLegY: -0.34, rLegY: 0.22, bob: 0.10 },
      // Suspended Brooklyn swagger at apex
      { t: 0.58, flipPitch: 0.16, bodyRoll: -0.06, lArm: -0.52, rArm: -1.36, lArmZ: -1.04, rArmZ: 0.76, lFore: -0.82, rFore: -0.54, lLeg: -1.32, rLeg: -0.34, lLegZ: -0.44, rLegZ: 0.32, lKnee: 1.88, rKnee: 1.54, lFoot: 0.22, rFoot: 0.36, lean: 0.34, twist: -0.18, torsoZ: -0.12, headX: -0.04, lLegY: -0.26, rLegY: 0.20, bob: 0.05 },
      // Unfold gracefully into a street-ready drop
      { t: 0.84, flipPitch: 0, bodyRoll: 0, lArm: -0.96, rArm: -0.72, lArmZ: -0.76, rArmZ: 0.78, lFore: -0.74, rFore: -0.80, lLeg: -0.84, rLeg: -0.22, lLegZ: -0.28, rLegZ: 0.24, lKnee: 1.34, rKnee: 0.96, lFoot: -0.12, rFoot: 0.12, lean: 0.24, twist: -0.06, headX: 0.14, bob: 0.01 },
      { t: 1.0, flipPitch: 0, bodyRoll: 0, lArm: -1.00, rArm: -0.68, lArmZ: -0.58, rArmZ: 0.64, lFore: -0.76, rFore: -0.82, lLeg: -0.68, rLeg: -0.26, lLegZ: -0.22, rLegZ: 0.22, lKnee: 1.18, rKnee: 0.90, lFoot: -0.18, rFoot: -0.10, lean: 0.22, twist: 0, headX: 0.16, bob: 0 },
    ],
  },
  miles_vault_twist: {
    id: 'miles_vault_twist', char: 'miles', kind: 'chain',
    label: 'Brooklyn Webster', duration: 0.86, w: 28, z: 0.75,
    vfx: 'venom',
    keys: [
      { t: 0.0, flipPitch: 0, bodyRoll: 0, lArm: -1.45, rArm: 0.45, lArmZ: -0.45, rArmZ: 0.52, lFore: -0.78, rFore: -0.85, lLeg: -1.08, rLeg: 0.46, lKnee: 1.55, rKnee: 0.34, lean: 0.28, bob: 0.02, ...TOE_OFF },
      // Compact off-axis parkour Webster front tuck over the shoulder
      { ...FRONT_DRIVE, bodyRoll: 0.22 },
      { t: 0.42, flipPitch: Math.PI * 1.02, bodyRoll: 0.38, lArm: -0.74, rArm: -0.62, lArmZ: -0.24, rArmZ: 0.24, lFore: -1.68, rFore: -1.58, lLeg: -1.78, rLeg: -1.46, lLegZ: -0.26, rLegZ: 0.22, lKnee: 2.26, rKnee: 1.98, lFoot: 0.42, rFoot: 0.40, lean: 0.54, headX: 0.28, bob: 0.08 },
      { t: 0.76, flipPitch: Math.PI * 1.90, bodyRoll: 0.14, lArm: -1.32, rArm: -0.68, lArmZ: -0.76, rArmZ: 0.82, lFore: -0.46, rFore: -0.66, lLeg: -1.04, rLeg: 0.16, lKnee: 1.48, rKnee: 0.56, lFoot: 0.16, rFoot: 0.24, lean: 0.22, headX: -0.06, bob: 0.03 },
      { t: 1.0, flipPitch: TAU, bodyRoll: 0, lArm: -1.04, rArm: -0.74, lArmZ: -0.48, rArmZ: 0.54, lFore: -0.66, rFore: -0.72, lLeg: -0.64, rLeg: -0.18, lKnee: 1.10, rKnee: 0.80, lean: 0.20, headX: 0.10, bob: 0 },
    ],
  },
  miles_side_flip: {
    id: 'miles_side_flip', char: 'miles', kind: 'chain',
    label: 'Brooklyn Sideflip', duration: 0.88, w: 28, z: 0.76,
    vfx: 'venom',
    keys: [
      { t: 0.0, bodyRoll: 0, lArm: -1.55, rArm: -0.85, lArmZ: -0.55, rArmZ: 0.65, lFore: -0.75, rFore: -0.85, lLeg: -0.85, rLeg: 0.35, lKnee: 1.25, rKnee: 0.45, lean: 0.22, bob: -0.12, ...TOE_OFF },
      // A quarter turn off the foot puts his side to the run, so the run itself tips him over
      { ...FRONT_DRIVE, hipsY: -0.80 },
      { t: 0.42, flipPitch: Math.PI, hipsY: -1.45, lArm: -0.72, rArm: -0.68, lArmZ: 0.18, rArmZ: -0.18, lFore: -1.65, rFore: -1.60, lLeg: -1.72, rLeg: -1.42, lKnee: 2.22, rKnee: 1.95, lFoot: 0.45, rFoot: 0.42, lean: 0.42, headX: 0.22 },
      { t: 0.76, flipPitch: Math.PI * 1.88, hipsY: -1.10, lArm: -1.45, rArm: -0.95, lArmZ: -0.82, rArmZ: 0.88, lFore: -0.42, rFore: -0.52, lLeg: -0.95, rLeg: -0.10, lKnee: 1.32, rKnee: 0.60, lean: 0.16, headX: -0.10 },
      { t: 1.0, flipPitch: TAU, hipsY: 0, lArm: -1.15, rArm: -0.85, lArmZ: -0.45, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.62, rLeg: -0.20, lKnee: 1.08, rKnee: 0.82, lean: 0.18, headX: 0 },
    ],
  },
  miles_cork: {
    id: 'miles_cork', char: 'miles', kind: 'chain',
    label: 'Brooklyn Corkscrew', duration: 0.94, w: 28, z: 0.76,
    vfx: 'venom',
    keys: [
      { t: 0.0, flipPitch: 0, hipsY: 0, bodyRoll: 0, lArm: -2.05, rArm: -1.8, lArmZ: -0.42, rArmZ: 0.42, lFore: -0.48, rFore: -0.52, lLeg: -0.6, rLeg: 0.42, lKnee: 1.0, rKnee: 0.35, lean: 0.15, bob: -0.1, ...TOE_OFF },
      // The somersault leaves the ground first. One shoulder drops, the arms wrap, and only then does he twist.
      { ...FRONT_DRIVE, hipsY: 0.18, bodyRoll: 0.16 },
      { t: 0.46, flipPitch: Math.PI, hipsY: Math.PI * 0.90, bodyRoll: 0.36, lArm: -0.75, rArm: -0.58, lArmZ: 0.20, rArmZ: -0.20, lFore: -1.72, rFore: -1.62, lLeg: -1.70, rLeg: -1.35, lKnee: 2.20, rKnee: 1.94, lFoot: 0.50, rFoot: 0.45, lean: 0.52, headX: 0.32 },
      { t: 0.80, flipPitch: Math.PI * 1.88, hipsY: Math.PI * 1.92, bodyRoll: 0.12, lArm: -1.45, rArm: -1.15, lArmZ: -0.92, rArmZ: 0.92, lFore: -0.38, rFore: -0.48, lLeg: -0.95, rLeg: -0.30, lKnee: 1.30, rKnee: 0.72, lFoot: 0.16, rFoot: 0.20, lean: 0.20, headX: -0.10 },
      { t: 1.0, flipPitch: TAU, hipsY: TAU, bodyRoll: 0, lArm: -1.18, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.62, rLeg: -0.22, lKnee: 1.08, rKnee: 0.84, lean: 0.18, headX: 0 },
    ],
  },
  miles_venom_leap: {
    id: 'miles_venom_leap', char: 'miles', kind: 'air',
    label: 'Venom Leap', duration: 0.78, w: 28, z: 0.74,
    vfx: 'venom',
    keys: [
      // Tight bio-electric mid-air gather (explosive coil, zero ballerina spin)
      { t: 0.0, flipPitch: 0, bodyRoll: 0, lArm: -0.86, rArm: -0.86, lArmZ: 0.32, rArmZ: -0.32, lFore: -1.58, rFore: -1.58, lLeg: -1.38, rLeg: -1.14, lLegZ: -0.24, rLegZ: 0.22, lKnee: 1.98, rKnee: 1.78, lean: 0.52, bob: -0.10 },
      // Bio-electric Venom blast surge: chest pitched forward, lead knee punched high, back arm whipped wide
      { t: 0.26, flipPitch: 0.42, bodyRoll: -0.16, lArm: -1.82, rArm: 0.64, lArmZ: -0.46, rArmZ: 0.92, lFore: -0.48, rFore: -0.68, lLeg: -1.58, rLeg: 0.22, lLegZ: -0.42, rLegZ: 0.24, lKnee: 2.12, rKnee: 1.18, lFoot: 0.36, rFoot: 0.48, lean: 0.46, twist: 0.28, torsoZ: -0.14, headX: -0.16, lLegY: -0.32, rLegY: 0.18, bob: 0.12 },
      // Iconic loose Spider-Verse crouch-soar across the apex
      { t: 0.58, flipPitch: 0.18, bodyRoll: -0.06, lArm: -0.58, rArm: -1.34, lArmZ: -0.98, rArmZ: 0.78, lFore: -0.78, rFore: -0.56, lLeg: -1.30, rLeg: -0.36, lLegZ: -0.42, rLegZ: 0.30, lKnee: 1.88, rKnee: 1.56, lFoot: 0.20, rFoot: 0.34, lean: 0.36, twist: -0.18, torsoZ: -0.10, headX: -0.04, lLegY: -0.24, rLegY: 0.18, bob: 0.06 },
      // Clean athletic landing/swing-ready unfold
      { t: 0.84, flipPitch: 0, bodyRoll: 0, lArm: -0.98, rArm: -0.74, lArmZ: -0.72, rArmZ: 0.74, lFore: -0.72, rFore: -0.78, lLeg: -0.84, rLeg: -0.24, lLegZ: -0.26, rLegZ: 0.24, lKnee: 1.34, rKnee: 0.98, lFoot: -0.10, rFoot: 0.10, lean: 0.24, twist: -0.06, headX: 0.12, bob: 0.01 },
      { t: 1.0, flipPitch: 0, bodyRoll: 0, lArm: -1.04, rArm: -0.72, lArmZ: -0.54, rArmZ: 0.60, lFore: -0.74, rFore: -0.78, lLeg: -0.68, rLeg: -0.24, lLegZ: -0.22, rLegZ: 0.22, lKnee: 1.16, rKnee: 0.88, lFoot: -0.14, rFoot: -0.08, lean: 0.20, twist: 0, headX: 0.12, bob: 0 },
    ],
  },
  miles_venom_flip: {
    id: 'miles_venom_flip', char: 'miles', kind: 'air',
    label: 'Venom Snap-Flip', duration: 0.68, w: 30, z: 0.74,
    vfx: 'venom',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.6, rArm: -1.6, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.9, rFore: -0.9, lLeg: -0.95, rLeg: -0.75, lKnee: 1.45, rKnee: 1.25, lean: 0.36, bob: -0.14 },
      // Compact explosive bio-electric front tuck
      FRONT_DRIVE,
      { t: 0.44, flipPitch: Math.PI * 1.02, lArm: -0.72, rArm: -0.72, lArmZ: -0.32, rArmZ: 0.32, lFore: -1.75, rFore: -1.75, lLeg: -1.82, rLeg: -1.55, lKnee: 2.3, rKnee: 2.08, lFoot: 0.46, rFoot: 0.44, lean: 0.56, headX: 0.3, lLegZ: -0.24, rLegZ: 0.2 },
      { t: 0.74, flipPitch: Math.PI * 1.90, lArm: -1.52, rArm: -0.78, lArmZ: -0.72, rArmZ: 0.82, lFore: -0.40, rFore: -0.62, lLeg: -1.18, rLeg: 0.28, lKnee: 1.58, rKnee: 0.48, lean: 0.20, headX: -0.10 },
      { t: 1.0, flipPitch: TAU, lArm: -1.18, rArm: -0.84, lArmZ: -0.46, rArmZ: 0.52, lFore: -0.42, rFore: -0.48, lLeg: -0.54, rLeg: 0.24, lKnee: 0.85, rKnee: 0.38, lean: 0.12, headX: 0 },
    ],
  },
  miles_wall_rebound: {
    id: 'miles_wall_rebound', char: 'miles', kind: 'wall',
    label: 'Wall Rebound', duration: 0.58, w: 28, z: 0.75,
    vfx: 'venom',
    keys: [
      { t: 0.0, bodyRoll: -0.42, hipsY: -0.32, lArm: -1.52, rArm: 0.48, lArmZ: -0.68, rArmZ: 0.72, lFore: -0.45, rFore: -1.04, lLeg: -1.24, rLeg: 0.58, lKnee: 1.72, rKnee: 0.24, lean: 0.16, twist: -0.36 },
      { t: 0.46, bodyRoll: 0.22, hipsY: 0.24, lArm: -0.62, rArm: -1.56, lArmZ: -0.88, rArmZ: 0.74, lFore: -0.78, rFore: -0.46, lLeg: -1.42, rLeg: -0.28, lLegZ: -0.34, rLegZ: 0.22, lKnee: 1.94, rKnee: 1.18, lFoot: 0.34, rFoot: 0.38, lean: 0.32, twist: 0.26 },
      { t: 1.0, bodyRoll: 0, hipsY: 0, lArm: -1.06, rArm: -0.78, lArmZ: -0.52, rArmZ: 0.56, lFore: -0.62, rFore: -0.68, lLeg: -0.64, rLeg: -0.14, lKnee: 1.08, rKnee: 0.76, lean: 0.18, twist: 0 },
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
  // GWEN — quick changes of lead and an off-axis tuck.
  // -------------------------------------------------------------------------
  gwen_stride_hop: {
    id: 'gwen_stride_hop', char: 'gwen', kind: 'ground',
    label: 'Quick Stride', duration: 0.90, w: 24, z: 0.74, vfx: 'silk', keys: GWEN_STRIDE,
  },
  gwen_switch_hop: {
    id: 'gwen_switch_hop', char: 'gwen', kind: 'ground',
    label: 'Light Switch', duration: 0.90, w: 24, z: 0.74, vfx: 'silk', keys: GWEN_SWITCH,
  },
  gwen_silk_soar: {
    id: 'gwen_silk_soar', char: 'gwen', kind: 'charge',
    label: 'Silk Bound', duration: 1.40, w: 24, z: 0.72, vfx: 'silk',
    keys: [
      // Long soaring balletic push-off
      { t: 0.0, lArm: -2.35, rArm: -1.95, lArmZ: -0.42, rArmZ: 0.54, lFore: -0.28, rFore: -0.34, lLeg: -0.96, rLeg: 0.64, lLegZ: -0.16, rLegZ: 0.10, lKnee: 1.18, rKnee: 0.12, lFoot: 0.66, rFoot: 0.78, lean: -0.14, twist: 0.16, headX: -0.20, bob: 0.08 },
      // Extended grand stag leap rising cleanly
      { t: 0.30, lArm: -1.78, rArm: 0.36, lArmZ: -0.82, rArmZ: 0.88, lFore: -0.32, rFore: -0.42, lLeg: -1.46, rLeg: 0.58, lLegZ: -0.24, rLegZ: 0.14, lKnee: 1.88, rKnee: 0.24, lFoot: 0.72, rFoot: 0.82, lean: -0.06, twist: 0.28, torsoZ: -0.12, headX: -0.16, bob: 0.10 },
      // Weightless suspended stag tuck at apex
      { t: 0.58, lArm: -0.74, rArm: -1.42, lArmZ: -1.16, rArmZ: 0.98, lFore: -0.42, rFore: -0.46, lLeg: -1.24, rLeg: -0.14, lLegZ: -0.34, rLegZ: 0.22, lKnee: 1.92, rKnee: 1.56, lFoot: 0.60, rFoot: 0.68, lean: 0.16, twist: -0.14, torsoZ: 0.08, headX: -0.04, bob: 0.05 },
      // Graceful descent preparation
      { t: 0.84, lArm: -0.84, rArm: -0.78, lArmZ: -0.84, rArmZ: 0.72, lFore: -0.68, rFore: -0.62, lLeg: -0.72, rLeg: -0.26, lLegZ: -0.20, rLegZ: 0.20, lKnee: 1.18, rKnee: 1.06, lFoot: -0.08, rFoot: 0.20, lean: 0.20, twist: -0.08, headX: 0.10, bob: 0.01 },
      { t: 1.0, ...GWEN_READY, lLeg: -0.58, rLeg: -0.30, lKnee: 1.06, rKnee: 0.94 },
    ],
  },
  gwen_half_turn: {
    id: 'gwen_half_turn', char: 'gwen', kind: 'chain',
    label: 'Side Vault', duration: 0.62, w: 26, z: 0.74, vfx: 'silk',
    keys: [
      GWEN_STRIDE[0],
      { ...GWEN_STRIDE[1], hipsY: -0.46, bodyRoll: 0.26, lArm: -0.38, rArm: -1.62 },
      { t: 0.48, hipsY: -0.92, bodyRoll: 0.56, lArm: -0.54, rArm: 0.64, lArmZ: -0.38, rArmZ: 0.92, lFore: -0.34, rFore: -0.72, lLeg: -1.56, rLeg: -1.08, lLegZ: -0.36, rLegZ: 0.18, lKnee: 1.54, rKnee: 2.12, lFoot: -0.14, rFoot: 0.32, lean: 0.48, twist: 0.42, headY: 0.32 },
      { ...GWEN_SWITCH[3], hipsY: -0.34, bodyRoll: 0.12, rArm: 0.22, lLeg: -0.96 },
      { t: 1, ...GWEN_READY },
    ],
  },
  gwen_ribbon_tuck: {
    id: 'gwen_ribbon_tuck', char: 'gwen', kind: 'chain',
    label: 'Running Tuck', duration: 0.88, w: 28, z: 0.76, vfx: 'silk',
    keys: [
      GWEN_SWITCH[0],
      { ...FRONT_DRIVE, bodyRoll: 0.12 },
      { t: 0.44, flipPitch: 3.18, bodyRoll: 0.32, lArm: -0.68, rArm: -0.88, lArmZ: -0.26, rArmZ: 0.28, lFore: -1.42, rFore: -1.68, lLeg: -1.56, rLeg: -1.74, lKnee: 2.04, rKnee: 2.22, lFoot: 0.28, rFoot: 0.18, lean: 0.52, headX: 0.22 },
      { ...GWEN_SWITCH[3], flipPitch: 5.96, bodyRoll: 0.1, rArm: 0.26 },
      { t: 1, ...GWEN_READY, flipPitch: TAU },
    ],
  },
  gwen_aerial_turn: {
    id: 'gwen_aerial_turn', char: 'gwen', kind: 'chain',
    label: 'Aerial Tuck', duration: 0.92, w: 27, z: 0.74, vfx: 'silk',
    keys: [
      GWEN_STRIDE[0],
      { ...FRONT_DRIVE, bodyRoll: -0.24 },
      { t: 0.45, flipPitch: Math.PI * 1.04, bodyRoll: -0.56, lArm: -0.64, rArm: -0.96, lArmZ: -0.28, rArmZ: 0.28, lFore: -1.44, rFore: -1.32, lLeg: -1.52, rLeg: -1.68, lLegZ: -0.20, rLegZ: 0.24, lKnee: 2.04, rKnee: 2.18, lFoot: 0.42, rFoot: 0.36, lean: 0.48, twist: 0.22, headX: 0.20 },
      { ...GWEN_SWITCH[3], flipPitch: 5.96, bodyRoll: -0.12, lArm: -1.36, rArm: 0.26 },
      { t: 1, ...GWEN_READY, flipPitch: TAU, bodyRoll: 0 },
    ],
  },
  gwen_silk_vault: {
    id: 'gwen_silk_vault', char: 'gwen', kind: 'air',
    label: 'Silk Vault', duration: 0.72, w: 27, z: 0.72, vfx: 'silk',
    keys: [
      { t: 0, ...GWEN_READY, lean: 0.38, rLeg: -0.68, rKnee: 1.52, bob: -0.08 },
      { ...GWEN_SWITCH[1], t: 0.16, flipPitch: 0.28, bodyRoll: -0.24, lArm: -1.86, rArm: 0.54, twist: -0.36 },
      // Shoulder drops first. The second knee catches up as she rolls over it.
      { t: 0.37, flipPitch: 2.1, bodyRoll: -0.62, lArm: -0.76, rArm: -0.18, lArmZ: -0.32, rArmZ: 0.64, lFore: -1.12, rFore: -0.92, lLeg: -0.82, rLeg: -1.76, lLegZ: -0.16, rLegZ: 0.32, lKnee: 1.58, rKnee: 2.12, lFoot: 0.36, rFoot: 0.12, lean: 0.54, twist: -0.14, headX: 0.2 },
      { t: 0.54, flipPitch: 4.22, bodyRoll: -0.46, lArm: -0.54, rArm: -1.18, lArmZ: -0.46, rArmZ: 0.24, lFore: -1.24, rFore: -0.68, lLeg: -1.54, rLeg: -1.16, lLegZ: -0.28, rLegZ: 0.18, lKnee: 2.08, rKnee: 1.62, lFoot: 0.16, rFoot: 0.28, lean: 0.32, twist: 0.26 },
      { ...GWEN_STRIDE[2], t: 0.77, flipPitch: 5.96, bodyRoll: -0.08, lArm: -0.42, rLeg: 0.24, rKnee: 0.54, lean: 0.06 },
      { t: 1, ...GWEN_READY, flipPitch: TAU },
    ],
  },
  gwen_silk_layout: {
    id: 'gwen_silk_layout', char: 'gwen', kind: 'air',
    label: 'Reverse Tuck', duration: 0.72, w: 27, z: 0.74, vfx: 'silk',
    keys: [
      { t: 0, ...GWEN_READY, bob: -0.06 },
      { ...BACK_DRIVE, rArm: -1.46, rFore: -0.88, bodyRoll: 0.14 },
      { t: 0.46, flipPitch: -3.26, bodyRoll: 0.36, lArm: -1.14, rArm: -0.68, lArmZ: -0.42, rArmZ: 0.28, lFore: -0.92, rFore: -1.16, lLeg: -1.24, rLeg: -1.58, lKnee: 1.72, rKnee: 2.02, lFoot: 0.36, rFoot: 0.18, lean: 0.26, twist: -0.24 },
      { ...GWEN_SWITCH[3], flipPitch: -5.94, bodyRoll: 0.06, lArm: -1.42, rLeg: -0.12 },
      { t: 1, ...GWEN_READY, flipPitch: -TAU },
    ],
  },
  gwen_wall_turn: {
    id: 'gwen_wall_turn', char: 'gwen', kind: 'wall',
    label: 'Silk Rebound', duration: 0.60, w: 28, z: 0.74,
    vfx: 'silk',
    keys: [
      { ...GWEN_STRIDE[0], bodyRoll: 0.38, hipsY: 0.32, rArm: -1.86 },
      { ...GWEN_STRIDE[1], bodyRoll: -0.26, hipsY: -0.28, lArm: -0.88, rArm: -1.42, twist: 0.36 },
      { ...GWEN_SWITCH[2], bodyRoll: -0.12, hipsY: -0.10, lArm: -0.82, rArm: -0.54, rKnee: 1.88, lean: 0.34 },
      { t: 1, ...GWEN_READY, bodyRoll: 0, hipsY: 0 },
    ],
  },
  gwen_wall_vault: {
    id: 'gwen_wall_vault', char: 'gwen', kind: 'wall',
    label: 'Wall Push', duration: 0.56, w: 26, z: 0.76,
    vfx: 'silk',
    keys: [
      { ...GWEN_SWITCH[0], bodyRoll: -0.32, lArm: -1.74 },
      { ...GWEN_SWITCH[1], bodyRoll: -0.16, lArm: -1.88, rArm: 0.54 },
      { ...GWEN_SWITCH[2], bodyRoll: 0.14, twist: 0.32, lArm: -0.68, rArm: -1.22 },
      { t: 1, ...GWEN_READY },
    ],
  },

  // -------------------------------------------------------------------------
  // SPIDER-MAN NOIR — Compact, weighted 1930s rooftop stalker
  // -------------------------------------------------------------------------
  noir_prowl: {
    id: 'noir_prowl', char: 'noir', kind: 'ground',
    label: 'Rooftop Prowl', duration: 0.86, w: 21, z: 0.82,
    vfx: 'shadow',
    keys: NOIR_HOP,
  },
  noir_stalk_step: {
    id: 'noir_stalk_step', char: 'noir', kind: 'ground',
    label: 'Alley Bound', duration: 0.86, w: 21, z: 0.82,
    vfx: 'shadow',
    keys: NOIR_HOP_ALT,
  },
  noir_gargoyle_leap: {
    id: 'noir_gargoyle_leap', char: 'noir', kind: 'charge',
    label: 'Gargoyle Vault', duration: 1.40, w: 22, z: 0.82,
    vfx: 'shadow',
    keys: [
      // Heavy vertical rooftop push-off, trenchcoat flaring back
      { t: 0.0, lArm: -2.18, rArm: -1.86, lArmZ: -0.36, rArmZ: 0.42, lFore: -0.68, rFore: -0.74, lLeg: -1.04, rLeg: 0.48, lLegZ: -0.24, rLegZ: 0.18, lKnee: 1.46, rKnee: 0.22, lFoot: 0.12, rFoot: 0.38, lean: 0.16, headX: -0.10, bob: 0.06 },
      // Brooding gargoyle climb: driving knee high, arms wide like dark wings
      { t: 0.30, lArm: -0.96, rArm: -1.24, lArmZ: -0.96, rArmZ: 1.02, lFore: -0.98, rFore: -0.94, lLeg: -1.46, rLeg: -0.44, lLegZ: -0.36, rLegZ: 0.26, lKnee: 1.98, rKnee: 1.24, lFoot: -0.04, rFoot: 0.14, lean: 0.38, twist: 0.14, headX: 0.12, lLegY: -0.22, rLegY: 0.16, bob: 0.08 },
      // Compact predatory apex crouch poised to drop onto any rooftop
      { t: 0.58, lArm: -0.72, rArm: -0.64, lArmZ: -0.78, rArmZ: 0.82, lFore: -1.24, rFore: -1.16, lLeg: -1.38, rLeg: -1.04, lLegZ: -0.38, rLegZ: 0.36, lKnee: 2.02, rKnee: 1.82, lFoot: -0.10, rFoot: -0.06, lean: 0.52, twist: -0.08, headX: 0.18, lLegY: -0.24, rLegY: 0.24, bob: 0.04 },
      // Unfold slightly into heavy 3-point landing readiness
      { t: 0.84, lArm: -0.92, rArm: -0.48, lArmZ: -0.58, rArmZ: 0.66, lFore: -1.02, rFore: -0.94, lLeg: -0.92, rLeg: -0.44, lLegZ: -0.30, rLegZ: 0.28, lKnee: 1.48, rKnee: 1.22, lFoot: -0.16, rFoot: -0.10, lean: 0.40, headX: 0.16, bob: 0 },
      { t: 1.0, lArm: -0.96, rArm: -0.52, lArmZ: -0.50, rArmZ: 0.58, lFore: -1.02, rFore: -0.90, lLeg: -0.74, rLeg: -0.32, lLegZ: -0.26, rLegZ: 0.24, lKnee: 1.28, rKnee: 1.08, lFoot: -0.18, rFoot: -0.12, lean: 0.32, headX: 0.14, bob: 0 },
    ],
  },
  noir_hurdle: {
    id: 'noir_hurdle', char: 'noir', kind: 'chain',
    label: 'Trenchcoat Vault', duration: 0.62, w: 24, z: 0.80,
    vfx: 'shadow',
    keys: [
      { t: 0.0, bodyRoll: 0, lArm: -1.35, rArm: 0.50, lArmZ: -0.35, rArmZ: 0.52, lFore: -0.70, rFore: -0.98, lLeg: -0.82, rLeg: 0.42, lKnee: 1.28, rKnee: 0.40, lean: 0.30, bob: -0.12, ...TOE_OFF },
      // Rugged side-angled rooftop hurdle
      { t: 0.40, bodyRoll: -0.62, lArm: -1.62, rArm: 0.35, lArmZ: -0.20, rArmZ: 0.92, lFore: -0.32, rFore: -0.95, lLeg: -1.28, rLeg: -0.82, lLegZ: -0.32, rLegZ: 0.32, lKnee: 1.68, rKnee: 1.38, lean: 0.42, twist: 0.38, bob: 0.10 },
      { t: 0.78, bodyRoll: -0.20, lArm: -1.08, rArm: -0.35, lArmZ: -0.55, rArmZ: 0.65, lFore: -0.82, rFore: -0.85, lLeg: -0.88, rLeg: -0.12, lKnee: 1.28, rKnee: 0.64, lean: 0.32, twist: 0.12, bob: 0.04 },
      { t: 1.0, bodyRoll: 0, lArm: -0.92, rArm: -0.45, lArmZ: -0.44, rArmZ: 0.54, lFore: -0.86, rFore: -0.78, lLeg: -0.60, rLeg: 0.18, lKnee: 0.95, rKnee: 0.52, lean: 0.24, twist: 0, bob: 0 },
    ],
  },
  noir_shoulder_tuck: {
    id: 'noir_shoulder_tuck', char: 'noir', kind: 'chain',
    label: 'Shadow Tuck', duration: 0.86, w: 26, z: 0.80,
    vfx: 'shadow',
    keys: [
      { t: 0.0, flipPitch: 0, bodyRoll: 0, lArm: -1.55, rArm: -1.25, lArmZ: -0.30, rArmZ: 0.35, lFore: -1.05, rFore: -1.05, lLeg: -0.72, rLeg: 0.38, lKnee: 1.05, rKnee: 0.48, lean: 0.28, bob: -0.12, ...TOE_OFF },
      // Tight gritty combat-roll tuck in midair
      { t: 0.40, flipPitch: Math.PI * 1.04, bodyRoll: 0.28, lArm: -0.75, rArm: -0.75, lArmZ: 0.26, rArmZ: -0.26, lFore: -1.80, rFore: -1.80, lLeg: -1.78, rLeg: -1.62, lKnee: 2.28, rKnee: 2.15, lean: 0.62, headX: 0.36 },
      { t: 0.76, flipPitch: Math.PI * 1.92, bodyRoll: 0.10, lArm: -1.02, rArm: -0.68, lArmZ: -0.58, rArmZ: 0.62, lFore: -1.08, rFore: -0.96, lLeg: -1.18, rLeg: -0.45, lKnee: 1.72, rKnee: 1.05, lean: 0.38, headX: 0.16 },
      { t: 1.0, flipPitch: TAU, bodyRoll: 0, lArm: -0.92, rArm: -0.50, lArmZ: -0.46, rArmZ: 0.54, lFore: -0.88, rFore: -0.78, lLeg: -0.64, rLeg: 0.14, lKnee: 1.00, rKnee: 0.54, lean: 0.24, headX: 0.08 },
    ],
  },
  noir_gargoyle_flip: {
    id: 'noir_gargoyle_flip', char: 'noir', kind: 'chain',
    label: 'Gargoyle Flip', duration: 0.90, w: 26, z: 0.80,
    vfx: 'shadow',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.95, rArm: -1.95, lArmZ: -0.32, rArmZ: 0.32, lFore: -0.92, rFore: -0.92, lLeg: -0.60, rLeg: 0.40, lKnee: 0.90, rKnee: 0.50, lean: 0.24, bob: -0.14, ...TOE_OFF },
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
      BACK_DRIVE,
      { t: 0.44, flipPitch: -Math.PI * 0.96, hipsY: Math.PI * 0.25, lArm: -0.82, rArm: -0.84, lArmZ: -0.32, rArmZ: 0.32, lFore: -1.24, rFore: -1.24, lLeg: -1.6, rLeg: -1.2, lKnee: 2.1, rKnee: 1.82, lean: 0.2, bob: 0.14, lLegZ: -0.24, rLegZ: 0.2 },
      { t: 0.74, flipPitch: -TAU * 0.94, hipsY: 0, lArm: -1.08, rArm: -0.85, lArmZ: -0.72, rArmZ: 0.72, lFore: -1.12, rFore: -1.02, lLeg: -1.28, rLeg: -0.88, lLegZ: -0.28, rLegZ: 0.28, lKnee: 1.88, rKnee: 1.55, lean: 0.44, headX: 0.20, bob: 0.06 },
      { t: 1.0, flipPitch: -TAU, hipsY: 0, lArm: -0.92, rArm: -0.52, lArmZ: -0.50, rArmZ: 0.58, lFore: -0.88, rFore: -0.78, lLeg: -0.68, rLeg: 0.10, lKnee: 1.02, rKnee: 0.54, lean: 0.26, headX: 0.10, bob: 0 },
    ],
  },
  noir_grapple_rise: {
    id: 'noir_grapple_rise', char: 'noir', kind: 'air',
    label: 'Gargoyle Rise', duration: 0.74, w: 25, z: 0.80,
    vfx: 'shadow',
    keys: [
      // Direct heavy vertical hoist — grappling arm reaches high, zero ballerina spin
      { t: 0.0, flipPitch: 0, lArm: -2.48, rArm: 0.48, lArmZ: -0.18, rArmZ: 0.48, lFore: -0.28, rFore: -1.12, lLeg: -0.96, rLeg: 0.44, lKnee: 1.42, rKnee: 0.38, lean: 0.14, bob: -0.06 },
      // Heavy forward-pitched gargoyle surge: driving knee high, brooding compact silhouette
      { t: 0.28, flipPitch: 0.34, lArm: -1.42, rArm: 0.38, lArmZ: -0.68, rArmZ: 0.82, lFore: -0.96, rFore: -1.08, lLeg: -1.52, rLeg: -0.46, lLegZ: -0.36, rLegZ: 0.28, lKnee: 2.04, rKnee: 1.32, lFoot: -0.04, rFoot: 0.14, lean: 0.44, twist: 0.22, headX: 0.12, bob: 0.10 },
      // Compact predatory apex crouch ready to drop onto a rooftop
      { t: 0.62, flipPitch: 0.16, lArm: -0.78, rArm: -0.62, lArmZ: -0.68, rArmZ: 0.72, lFore: -1.22, rFore: -1.12, lLeg: -1.32, rLeg: -0.82, lLegZ: -0.34, rLegZ: 0.32, lKnee: 1.92, rKnee: 1.62, lFoot: -0.10, rFoot: -0.04, lean: 0.46, twist: -0.10, headX: 0.16, bob: 0.04 },
      { t: 1.0, flipPitch: 0, lArm: -0.94, rArm: -0.52, lArmZ: -0.50, rArmZ: 0.58, lFore: -1.02, rFore: -0.90, lLeg: -0.74, rLeg: -0.28, lLegZ: -0.26, rLegZ: 0.24, lKnee: 1.26, rKnee: 1.04, lFoot: -0.16, rFoot: -0.10, lean: 0.30, headX: 0.14, bob: 0 },
    ],
  },
  noir_alley_ricochet: {
    id: 'noir_alley_ricochet', char: 'noir', kind: 'wall',
    label: 'Alley Ricochet', duration: 0.60, w: 26, z: 0.80,
    vfx: 'shadow',
    keys: [
      { t: 0.0, bodyRoll: 0.42, hipsY: 0.28, lArm: -1.08, rArm: -1.56, lArmZ: -0.58, rArmZ: 0.66, lFore: -1.24, rFore: -0.56, lLeg: -1.28, rLeg: 0.50, lKnee: 1.68, rKnee: 0.26, lean: 0.28 },
      { t: 0.46, bodyRoll: -0.26, hipsY: -0.22, lArm: -1.24, rArm: 0.34, lArmZ: -0.68, rArmZ: 0.74, lFore: -0.96, rFore: -1.08, lLeg: -1.28, rLeg: -0.58, lKnee: 1.88, rKnee: 1.28, lean: 0.38 },
      { t: 1.0, bodyRoll: 0, hipsY: 0, lArm: -0.94, rArm: -0.52, lArmZ: -0.48, rArmZ: 0.56, lFore: -0.96, rFore: -0.86, lLeg: -0.68, rLeg: -0.14, lKnee: 1.12, rKnee: 0.82, lean: 0.26 },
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
    label: 'Spider-Hop', duration: 0.88, w: 24, z: 0.76,
    vfx: 'pop',
    keys: PETER_HOP,
  },
  peter_rooftop_bound: {
    id: 'peter_rooftop_bound', char: 'peter', kind: 'ground',
    label: 'Queens Bound', duration: 0.88, w: 24, z: 0.76,
    vfx: 'pop',
    keys: PETER_HOP_ALT,
  },
  peter_super_leap: {
    id: 'peter_super_leap', char: 'peter', kind: 'charge',
    label: 'Spider-Leap', duration: 1.40, w: 25, z: 0.74,
    vfx: 'ring',
    keys: [
      // Explosive vertical comic launch: arms shooting skyward, push-off legs snapping long
      { t: 0.0, lArm: -2.48, rArm: -2.28, lArmZ: -0.30, rArmZ: 0.34, lFore: -0.28, rFore: -0.36, lLeg: -0.92, rLeg: 0.60, lLegZ: -0.22, rLegZ: 0.14, lKnee: 1.24, rKnee: 0.12, lFoot: 0.44, rFoot: 0.70, lean: -0.12, headX: -0.24, bob: 0.08 },
      // Iconic Todd McFarlane / Insomniac mid-air Spider-Man leap silhouette at rise & apex!
      { t: 0.30, lArm: -1.58, rArm: 0.48, lArmZ: -0.52, rArmZ: 0.96, lFore: -0.44, rFore: -0.68, lLeg: -1.62, rLeg: -0.92, lLegZ: -0.54, rLegZ: 0.56, lKnee: 2.18, rKnee: 1.88, lFoot: 0.52, rFoot: 0.58, lean: 0.44, twist: 0.24, headX: -0.18, lLegY: -0.44, rLegY: 0.36, bob: 0.10 },
      { t: 0.58, lArm: -0.62, rArm: -1.32, lArmZ: -1.08, rArmZ: 0.84, lFore: -0.64, rFore: -0.48, lLeg: -1.46, rLeg: -0.54, lLegZ: -0.52, rLegZ: 0.44, lKnee: 2.02, rKnee: 1.66, lFoot: 0.36, rFoot: 0.48, lean: 0.42, twist: -0.16, headX: -0.06, lLegY: -0.36, rLegY: 0.30, bob: 0.05 },
      // Graceful descent unfold into landing stance
      { t: 0.84, lArm: -1.02, rArm: -0.74, lArmZ: -0.74, rArmZ: 0.74, lFore: -0.72, rFore: -0.76, lLeg: -0.84, rLeg: -0.26, lLegZ: -0.30, rLegZ: 0.26, lKnee: 1.38, rKnee: 1.02, lFoot: -0.14, rFoot: 0.06, lean: 0.28, twist: 0.04, headX: 0.14, lLegY: -0.14, rLegY: 0.12, bob: 0.01 },
      { t: 1.0, lArm: -1.08, rArm: -0.70, lArmZ: -0.56, rArmZ: 0.60, lFore: -0.70, rFore: -0.76, lLeg: -0.70, rLeg: -0.28, lLegZ: -0.24, rLegZ: 0.22, lKnee: 1.20, rKnee: 0.92, lFoot: -0.18, rFoot: -0.10, lean: 0.24, twist: 0, headX: 0.14, bob: 0 },
    ],
  },
  peter_backflip: {
    id: 'peter_backflip', char: 'peter', kind: 'chain',
    label: 'Classic Backflip', duration: 0.86, w: 28, z: 0.74,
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
    label: 'Spider-Tuck', duration: 0.86, w: 28, z: 0.74,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.85, rArm: -1.85, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.55, rFore: -0.55, lLeg: -0.68, rLeg: 0.38, lKnee: 1.05, rKnee: 0.42, lean: 0.20, bob: -0.10, ...TOE_OFF },
      { t: 0.38, flipPitch: Math.PI * 1.02, lArm: -0.76, rArm: -0.76, lArmZ: 0.22, rArmZ: -0.22, lFore: -1.72, rFore: -1.72, lLeg: -1.84, rLeg: -1.62, lKnee: 2.34, rKnee: 2.12, lFoot: 0.50, rFoot: 0.50, lean: 0.58, headX: 0.30 },
      { t: 0.74, flipPitch: Math.PI * 1.90, lArm: -1.65, rArm: -0.60, lArmZ: -0.58, rArmZ: 0.85, lFore: -0.38, rFore: -0.72, lLeg: -1.35, rLeg: 0.35, lKnee: 1.85, rKnee: 0.48, lean: 0.26, headX: -0.12 },
      { t: 1.0, flipPitch: TAU, lArm: -1.28, rArm: -0.78, lArmZ: -0.42, rArmZ: 0.52, lFore: -0.42, rFore: -0.50, lLeg: -0.60, rLeg: 0.22, lKnee: 0.90, rKnee: 0.40, lean: 0.14 },
    ],
  },
  peter_twist_flip: {
    id: 'peter_twist_flip', char: 'peter', kind: 'chain',
    label: 'Queens Twist', duration: 0.94, w: 30, z: 0.74,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, hipsY: 0, lArm: -2.05, rArm: -1.9, lArmZ: -0.38, rArmZ: 0.38, lFore: -0.42, rFore: -0.46, lLeg: -0.60, rLeg: 0.40, lKnee: 0.95, rKnee: 0.38, lean: 0.14, bob: -0.10, ...TOE_OFF },
      { ...FRONT_DRIVE, hipsY: 0.18, bodyRoll: -0.12 },
      { t: 0.46, flipPitch: Math.PI, hipsY: Math.PI * 0.92, bodyRoll: -0.28, lArm: -0.82, rArm: -0.82, lArmZ: 0.20, rArmZ: -0.20, lFore: -1.68, rFore: -1.68, lLeg: -1.70, rLeg: -1.40, lKnee: 2.20, rKnee: 1.94, lFoot: 0.52, rFoot: 0.52, lean: 0.54, headX: 0.28 },
      { t: 0.80, flipPitch: Math.PI * 1.90, hipsY: Math.PI * 1.93, bodyRoll: -0.08, lArm: -1.48, rArm: -1.12, lArmZ: -0.92, rArmZ: 0.92, lFore: -0.32, rFore: -0.45, lLeg: -1.02, rLeg: -0.24, lKnee: 1.36, rKnee: 0.68, lFoot: 0.20, rFoot: 0.26, lean: 0.22, headX: -0.12 },
      { t: 1.0, flipPitch: TAU, hipsY: TAU, bodyRoll: 0, lArm: -1.28, rArm: -0.82, lArmZ: -0.45, rArmZ: 0.52, lFore: -0.40, rFore: -0.48, lLeg: -0.64, rLeg: -0.24, lKnee: 1.10, rKnee: 0.84, lean: 0.18, headX: 0 },
    ],
  },
  peter_web_zip: {
    id: 'peter_web_zip', char: 'peter', kind: 'air',
    label: 'Web-Zip Flip', duration: 0.72, w: 30, z: 0.73,
    vfx: 'ring',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -1.95, rArm: -1.95, lArmZ: -0.24, rArmZ: 0.24, lFore: -0.12, rFore: -0.12, lLeg: 0.32, rLeg: 0.52, lKnee: 0.45, rKnee: 0.62, lFoot: 0.55, rFoot: 0.55, lean: 0.32, bob: -0.08 },
      FRONT_DRIVE,
      { t: 0.44, flipPitch: Math.PI * 0.96, lArm: -0.75, rArm: -0.75, lArmZ: -0.32, rArmZ: 0.32, lFore: -1.72, rFore: -1.72, lLeg: -1.82, rLeg: -1.58, lKnee: 2.32, rKnee: 2.08, lFoot: 0.52, rFoot: 0.52, lean: 0.58, bob: 0.14, lLegZ: -0.24, rLegZ: 0.2 },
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
      BACK_DRIVE,
      { t: 0.44, flipPitch: -Math.PI * 1.02, lArm: -0.82, rArm: -0.84, lArmZ: -0.32, rArmZ: 0.32, lFore: -1.24, rFore: -1.24, lLeg: -1.6, rLeg: -1.2, lKnee: 2.1, rKnee: 1.82, lFoot: 0.52, rFoot: 0.52, lean: 0.2, headX: -0.16, lLegZ: -0.24, rLegZ: 0.2 },
      { t: 0.74, flipPitch: -Math.PI * 1.90, lArm: -1.55, rArm: -0.68, lArmZ: -0.62, rArmZ: 0.82, lFore: -0.38, rFore: -0.68, lLeg: -1.28, rLeg: 0.34, lKnee: 1.72, rKnee: 0.48, lean: 0.24 },
      { t: 1.0, flipPitch: -TAU, lArm: -1.30, rArm: -0.78, lArmZ: -0.44, rArmZ: 0.52, lFore: -0.40, rFore: -0.50, lLeg: -0.62, rLeg: 0.24, lKnee: 0.92, rKnee: 0.40, lean: 0.16 },
    ],
  },
  peter_wall_spring: {
    id: 'peter_wall_spring', char: 'peter', kind: 'wall',
    label: 'Wall-Spring', duration: 0.58, w: 28, z: 0.74,
    vfx: 'ring',
    keys: [
      { t: 0.0, bodyRoll: -0.42, hipsY: -0.30, lArm: -1.64, rArm: 0.44, lArmZ: -0.68, rArmZ: 0.74, lFore: -0.38, rFore: -0.92, lLeg: -1.28, rLeg: 0.56, lKnee: 1.76, rKnee: 0.24, lean: 0.12, twist: -0.36 },
      { t: 0.46, bodyRoll: 0.22, hipsY: 0.22, lArm: -0.72, rArm: -1.52, lArmZ: -0.92, rArmZ: 0.82, lFore: -0.68, rFore: -0.44, lLeg: -1.46, rLeg: -0.34, lLegZ: -0.38, rLegZ: 0.26, lKnee: 1.98, rKnee: 1.24, lFoot: 0.44, rFoot: 0.48, lean: 0.32, twist: 0.24 },
      { t: 1.0, bodyRoll: 0, hipsY: 0, lArm: -1.12, rArm: -0.76, lArmZ: -0.48, rArmZ: 0.54, lFore: -0.60, rFore: -0.68, lLeg: -0.66, rLeg: -0.18, lKnee: 1.10, rKnee: 0.80, lean: 0.20, twist: 0 },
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
    label: 'Ember Spring', duration: 0.88, w: 24, z: 0.78,
    vfx: 'flare',
    keys: INCENDIO_HOP,
  },
  incendio_stride: {
    id: 'incendio_stride', char: 'incendio', kind: 'ground',
    label: 'Ember Stride', duration: 0.88, w: 24, z: 0.78,
    vfx: 'flare',
    keys: INCENDIO_HOP_ALT,
  },
  incendio_solar_vault: {
    id: 'incendio_solar_vault', char: 'incendio', kind: 'charge',
    label: 'Solar Vault', duration: 1.40, w: 24, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, lArm: -2.42, rArm: -2.42, lArmZ: -0.34, rArmZ: 0.34, lFore: -0.28, rFore: -0.28, lLeg: -0.88, rLeg: 0.56, lLegZ: -0.22, rLegZ: 0.14, lKnee: 1.20, rKnee: 0.14, lFoot: 0.42, rFoot: 0.66, lean: -0.14, headX: -0.22, bob: 0.08 },
      { t: 0.30, lArm: -1.42, rArm: 0.38, lArmZ: -0.78, rArmZ: 0.84, lFore: -0.46, rFore: -0.54, lLeg: -1.48, rLeg: -0.62, lLegZ: -0.42, rLegZ: 0.38, lKnee: 2.02, rKnee: 1.54, lFoot: 0.46, rFoot: 0.52, lean: 0.34, twist: 0.20, headX: -0.14, lLegY: -0.32, rLegY: 0.24, bob: 0.09 },
      { t: 0.58, lArm: -0.58, rArm: -1.36, lArmZ: -1.04, rArmZ: 0.88, lFore: -0.62, rFore: -0.50, lLeg: -1.26, rLeg: -0.36, lLegZ: -0.42, rLegZ: 0.34, lKnee: 1.80, rKnee: 1.44, lFoot: 0.30, rFoot: 0.42, lean: 0.32, twist: -0.12, headX: -0.04, bob: 0.04 },
      { t: 0.84, lArm: -1.00, rArm: -0.78, lArmZ: -0.72, rArmZ: 0.72, lFore: -0.68, rFore: -0.72, lLeg: -0.78, rLeg: -0.24, lLegZ: -0.26, rLegZ: 0.24, lKnee: 1.28, rKnee: 0.98, lFoot: -0.14, rFoot: 0.06, lean: 0.24, headX: 0.12, bob: 0.01 },
      { t: 1.0, lArm: -1.06, rArm: -0.72, lArmZ: -0.54, rArmZ: 0.58, lFore: -0.66, rFore: -0.70, lLeg: -0.66, rLeg: -0.26, lLegZ: -0.22, rLegZ: 0.22, lKnee: 1.14, rKnee: 0.90, lFoot: -0.18, rFoot: -0.10, lean: 0.20, headX: 0.14, bob: 0 },
    ],
  },
  incendio_barrel: {
    id: 'incendio_barrel', char: 'incendio', kind: 'chain',
    label: 'Ember Barrel', duration: 0.90, w: 26, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, bodyRoll: 0, lArm: -1.42, rArm: -1.42, lArmZ: -0.72, rArmZ: 0.72, lFore: -0.42, rFore: -0.42, lLeg: -0.60, rLeg: 0.38, lKnee: 0.90, rKnee: 0.40, lean: 0.16, ...TOE_OFF },
      // An open aerial cartwheel: side to the run, legs wide, turning slower than a tuck
      { ...FRONT_DRIVE, hipsY: 0.80, lLeg: -0.90, lKnee: 1.10, rLeg: 0.10, rKnee: 0.50 },
      { t: 0.46, flipPitch: Math.PI, hipsY: 1.45, lArm: -1.15, rArm: -1.15, lArmZ: -1.08, rArmZ: 1.08, lFore: -0.35, rFore: -0.35, lLeg: -0.78, rLeg: -0.48, lLegZ: -0.62, rLegZ: 0.62, lKnee: 0.82, rKnee: 0.62, lFoot: 0.46, rFoot: 0.46, lean: 0.24 },
      { t: 0.78, flipPitch: Math.PI * 1.80, hipsY: 1.05, lArm: -1.25, rArm: -1.05, lArmZ: -0.84, rArmZ: 0.88, lFore: -0.38, rFore: -0.42, lLeg: -0.82, rLeg: -0.26, lLegZ: -0.32, rLegZ: 0.32, lKnee: 1.06, rKnee: 0.70, lFoot: 0.16, rFoot: 0.24, lean: 0.18 },
      { t: 1.0, flipPitch: TAU, hipsY: 0, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.62, rLeg: -0.20, lKnee: 1.06, rKnee: 0.80, lean: 0.18 },
    ],
  },
  incendio_tuck_spin: {
    id: 'incendio_tuck_spin', char: 'incendio', kind: 'chain',
    label: 'Cinder Tuck', duration: 0.86, w: 28, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, flipPitch: 0, bodyRoll: 0, lArm: -1.42, rArm: -1.12, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.75, rFore: -0.75, lLeg: -0.92, rLeg: 0.36, lKnee: 1.38, rKnee: 0.42, lean: 0.22, ...TOE_OFF },
      { ...FRONT_DRIVE, bodyRoll: -0.22 },
      { t: 0.44, flipPitch: Math.PI * 1.02, bodyRoll: -0.36, lArm: -0.74, rArm: -0.74, lArmZ: -0.24, rArmZ: 0.24, lFore: -1.68, rFore: -1.68, lLeg: -1.78, rLeg: -1.54, lKnee: 2.26, rKnee: 2.02, lFoot: 0.44, rFoot: 0.44, lean: 0.54, headX: 0.28 },
      { t: 0.76, flipPitch: Math.PI * 1.90, bodyRoll: -0.12, lArm: -1.36, rArm: -0.92, lArmZ: -0.78, rArmZ: 0.78, lFore: -0.48, rFore: -0.56, lLeg: -0.96, rLeg: 0.12, lKnee: 1.36, rKnee: 0.58, lean: 0.20 },
      { t: 1.0, flipPitch: TAU, bodyRoll: 0, lArm: -1.06, rArm: -0.76, lArmZ: -0.50, rArmZ: 0.54, lFore: -0.60, rFore: -0.66, lLeg: -0.62, rLeg: -0.18, lKnee: 1.06, rKnee: 0.80, lean: 0.18 },
    ],
  },
  incendio_flare_flip: {
    id: 'incendio_flare_flip', char: 'incendio', kind: 'chain',
    label: 'Blaze Flip', duration: 0.90, w: 28, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -2.05, rArm: -2.05, lArmZ: -0.34, rArmZ: 0.34, lFore: -0.42, rFore: -0.42, lLeg: -0.50, rLeg: 0.35, lKnee: 0.80, rKnee: 0.40, lean: 0.10, ...TOE_OFF },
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
      FRONT_DRIVE,
      { t: 0.44, flipPitch: Math.PI * 0.94, lArm: -0.75, rArm: -0.75, lArmZ: -0.32, rArmZ: 0.32, lFore: -1.65, rFore: -1.65, lLeg: -1.72, rLeg: -1.44, lKnee: 2.22, rKnee: 1.94, lFoot: 0.52, rFoot: 0.52, lean: 0.52, lLegZ: -0.24, rLegZ: 0.2 },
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
      BACK_DRIVE,
      { t: 0.44, flipPitch: -Math.PI * 1.02, lArm: -0.82, rArm: -0.84, lArmZ: -0.32, rArmZ: 0.32, lFore: -1.24, rFore: -1.24, lLeg: -1.6, rLeg: -1.2, lKnee: 2.1, rKnee: 1.82, lFoot: 0.5, rFoot: 0.5, lean: 0.2, lLegZ: -0.24, rLegZ: 0.2 },
      { t: 0.79, flipPitch: -5.94, lArm: -1.78, rArm: -0.9, lArmZ: -0.98, rArmZ: 0.98, lFore: -0.32, rFore: -0.32, lLeg: -1.08, rLeg: 0.36, lKnee: 1.42, rKnee: 0.45, lean: 0.12 },
      { t: 1.0, flipPitch: -TAU, lArm: -1.20, rArm: -0.88, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.40, rFore: -0.45, lLeg: -0.50, rLeg: 0.22, lKnee: 0.75, rKnee: 0.36, lean: 0.10 },
    ],
  },
  incendio_wall_kick: {
    id: 'incendio_wall_kick', char: 'incendio', kind: 'wall',
    label: 'Ember Wall-Kick', duration: 0.58, w: 26, z: 0.76,
    vfx: 'flare',
    keys: [
      { t: 0.0, bodyRoll: -0.40, hipsY: -0.28, lArm: -1.52, rArm: 0.45, lArmZ: -0.68, rArmZ: 0.68, lFore: -0.42, rFore: -0.95, lLeg: -1.22, rLeg: 0.52, lKnee: 1.62, rKnee: 0.26, lean: 0.12 },
      { t: 0.48, bodyRoll: 0.22, hipsY: 0.20, lArm: -0.78, rArm: -1.42, lArmZ: -0.86, rArmZ: 0.84, lFore: -0.64, rFore: -0.48, lLeg: -1.32, rLeg: -0.32, lKnee: 1.82, rKnee: 1.14, lean: 0.28 },
      { t: 1.0, bodyRoll: 0, hipsY: 0, lArm: -1.06, rArm: -0.78, lArmZ: -0.50, rArmZ: 0.54, lFore: -0.58, rFore: -0.64, lLeg: -0.62, rLeg: -0.16, lKnee: 1.04, rKnee: 0.78, lean: 0.16 },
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
    label: 'Rooftop Dive', duration: 1.7, w: 14, z: 0.78,
    vfx: 'none',
    keys: [
      GWEN_STRIDE[0],
      { ...GWEN_STRIDE[1], flipPitch: 0.72, bodyRoll: -0.16, rArm: -2.04, lean: 0.08 },
      { t: 0.54, flipPitch: 1.92, lArm: -0.52, rArm: -1.36, lArmZ: -1.16, rArmZ: 0.84, lFore: -0.58, rFore: -0.32, lLeg: 0.12, rLeg: 0.32, lKnee: 0.84, rKnee: 0.26, lFoot: 0.32, rFoot: 0.48, lean: -0.14, twist: 0.26, headX: -0.32 },
      { t: 0.76, flipPitch: 3.08, lArm: -1.34, rArm: -0.46, lArmZ: -0.62, rArmZ: 0.46, lFore: -0.62, rFore: -0.88, lLeg: -0.42, rLeg: 0.12, lKnee: 1.12, rKnee: 0.46, lean: 0.12, twist: -0.08 },
      { ...FRONT_DRIVE, t: 0.87, flipPitch: 4.72 },
      { t: 1, ...GWEN_READY, flipPitch: TAU },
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
      { t: 0.28, lArm: -2.84, rArm: -1.46, lArmZ: -0.24, rArmZ: 0.4, lFore: -0.22, rFore: -0.92, lLeg: 0.12, rLeg: -0.96, lKnee: 0.28, rKnee: 1.38, lFoot: 0.48, rFoot: 0.16, lean: 0.06, twist: 0.22, headX: -0.28 },
      { t: 0.62, lArm: -2.42, rArm: -2.66, lArmZ: -0.34, rArmZ: 0.24, lFore: -0.62, rFore: -0.36, lLeg: -0.58, rLeg: -0.24, lKnee: 1.1, rKnee: 0.72, lFoot: 0.18, rFoot: 0.32, lean: 0.12, twist: -0.12, headX: -0.22 },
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

// ===========================================================================
// Somersaults off the ground
// Nothing in the air can add to a spin: the push-off sets it, and the body only turns faster
// by tucking and slower by opening. So the keys say how the limbs move, and the rate comes from them.
// ===========================================================================
const SPIN_STEPS = 256;

// Moment of inertia side-on about the centre of mass, for a body of mass 1 (m^2).
export function tumbleInertia(p) {
  let m = 0, y = 0, z = 0, sq = 0;
  const add = (mass, py, pz) => { m += mass; y += mass * py; z += mass * pz; sq += mass * (py * py + pz * pz); };
  const up = d => [Math.cos(p.lean) * d, Math.sin(p.lean) * d];
  add(0.48, ...up(0.28));
  add(0.08, ...up(0.72));
  const [sy, sz] = up(0.50);
  for (const side of ['l', 'r']) {
    const thigh = p[side + 'Leg'], shin = thigh + p[side + 'Knee'];
    const ky = -0.42 * Math.cos(thigh), kz = -0.42 * Math.sin(thigh);
    add(0.10, ky / 2, kz / 2);
    add(0.065, ky - 0.24 * Math.cos(shin), kz - 0.24 * Math.sin(shin));
    const arm = p.lean + p[side + 'Arm'], fore = arm + p[side + 'Fore'];
    const ey = sy - 0.28 * Math.cos(arm), ez = sz - 0.28 * Math.sin(arm);
    add(0.03, (sy + ey) / 2, (sz + ez) / 2);
    add(0.025, ey - 0.16 * Math.cos(fore), ez - 0.16 * Math.sin(fore));
  }
  return 0.02 + sq - (y * y + z * z) / m; // 0.02: the trunk's own
}

function conserveSpin(trick) {
  const total = trick.keys.at(-1).flipPitch ?? 0;
  if (Math.abs(total) < TAU - 0.01) return;
  const pose = {}, table = new Float32Array(SPIN_STEPS + 1);
  const ease = x => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
  let turned = 0, last = 0;
  for (let i = 0; i <= SPIN_STEPS; i++) {
    const u = i / SPIN_STEPS;
    // The last of the push winds it up, and the feet reaching for the ground take it out.
    const feet = (0.3 + 0.7 * ease(u / 0.12)) * (1 - 0.85 * ease((u - 0.86) / 0.14));
    const rate = feet / tumbleInertia(sampleJumpPose(trick, u, pose));
    if (i) turned += (rate + last) / 2;
    last = rate;
    table[i] = turned;
  }
  for (let i = 0; i <= SPIN_STEPS; i++) table[i] *= total / turned;
  trick.spin = table;
}
for (const trick of Object.values(JUMP_TRICKS)) if (trick.kind === 'chain') conserveSpin(trick);

// Prowler shares the weighted vault poses, but owns the trick IDs sent to
// the HUD and to other players, including manual directional tricks.
function prowlerTrick(source) {
  const id = source.replace(/^noir_/, 'prowler_');
  JUMP_TRICKS[id] = { ...JUMP_TRICKS[source], id, char: 'prowler' };
  return id;
}
const heavy = JUMP_PROFILES.noir;
JUMP_PROFILES.prowler = {
  ...heavy, id: 'prowler', airLabel: 'Talon Rise',
  groundHops: heavy.groundHops.map(prowlerTrick),
  chargeTrick: prowlerTrick(heavy.chargeTrick),
  chainTricks: heavy.chainTricks.map(prowlerTrick),
  manualTricks: heavy.manualTricks.map(prowlerTrick),
  airTricks: heavy.airTricks.map(prowlerTrick),
  reverseTrick: prowlerTrick(heavy.reverseTrick),
  wallTricks: heavy.wallTricks.map(prowlerTrick),
  swingTricks: heavy.swingTricks.map(prowlerTrick),
  leapTrick: prowlerTrick(heavy.leapTrick),
  springTrick: prowlerTrick(heavy.springTrick),
};

export function getJumpTrick(trickId) {
  return trickId ? JUMP_TRICKS[trickId] ?? null : null;
}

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
  if (trick.spin) {
    const at = clamped * SPIN_STEPS, n = Math.min(SPIN_STEPS - 1, Math.floor(at));
    out.flipPitch = trick.spin[n] + (trick.spin[n + 1] - trick.spin[n]) * (at - n);
  }
  return out;
}
