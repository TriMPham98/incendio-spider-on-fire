// ===========================================================================
// Character-specific jump physics, 3D acrobatic trick keyframes, airborne
// stances, and landing styles.
// Shared by local player (jump.js, player.js), procedural rig (hero.js),
// VFX (attackVfx.js), and remote players (remotePlayer.js) so every hero
// leaps and flips identically in solo and multiplayer.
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
// Tuned so every character feels genuinely different while staying snappy and fun.
export const JUMP_PROFILES = {
  miles: {
    id: 'miles',
    groundVy: 10.2,         // snappy street-parkour spring
    sprintFwdBoost: 2.8,    // forward burst when jumping out of a sprint
    chainVyStep: 0.95,      // extra lift per rhythm-chained jump (up to 2 steps)
    chainFwdStep: 1.4,      // extra forward pop per chain step
    airVy: 11.8,            // Venom Leap upward launch
    airFwd: 10.2,           // explosive forward Venom surge
    airLabel: 'Venom Leap',
    wallKickVy: 11.2,
    wallKickPush: 10.5,
    holdGravity: 0.72,      // light variable-arc lift while holding Space
    holdDuration: 0.24,
    airFloatGravity: 0.78,  // brief hang after Venom Leap
    airFloatDuration: 0.26,
    airControl: 18,         // agile parkour mid-air redirection
    fovKickGround: 2.2,
    fovKickAir: 6.5,
    shakeAir: 0.08,
    groundTricks: ['miles_pop', 'miles_vault_twist', 'miles_cork'],
    airTrick: 'miles_venom_leap',
    wallTrick: 'miles_wall_rebound',
    swingTrick: 'miles_cork',
  },
  gwen: {
    id: 'gwen',
    groundVy: 10.8,         // soaring ballerina elevation
    sprintFwdBoost: 2.2,
    chainVyStep: 1.05,
    chainFwdStep: 1.2,
    airVy: 12.6,            // high graceful pirouette lift
    airFwd: 7.4,            // silky horizontal glide
    airLabel: 'Swan Pirouette',
    wallKickVy: 11.8,
    wallKickPush: 9.6,
    holdGravity: 0.56,      // featherlight dancer hang-time while holding Space
    holdDuration: 0.38,
    airFloatGravity: 0.52,  // dreamy apex float during Swan Pirouette / Arabesque
    airFloatDuration: 0.46,
    airControl: 20,         // effortless aerial redirection
    fovKickGround: 2.4,
    fovKickAir: 5.5,
    shakeAir: 0.05,
    groundTricks: ['gwen_grand_jete', 'gwen_tour_jete', 'gwen_pirouette'],
    airTrick: 'gwen_swan_pirouette',
    wallTrick: 'gwen_wall_arabesque',
    swingTrick: 'gwen_swan_pirouette',
  },
  noir: {
    id: 'noir',
    groundVy: 10.6,         // powerful rooftop stalker leap
    sprintFwdBoost: 2.0,
    chainVyStep: 0.85,
    chainFwdStep: 1.0,
    airVy: 13.1,            // highest vertical vault (fire-escape & gargoyle perch)
    airFwd: 6.4,
    airLabel: 'Shadow Vault',
    wallKickVy: 12.0,
    wallKickPush: 11.2,     // brutal heavy alleyway ricochet
    holdGravity: 0.76,
    holdDuration: 0.22,
    airFloatGravity: 0.68,  // dramatic brooding apex pause before dropping
    airFloatDuration: 0.30,
    airControl: 15,
    fovKickGround: 2.5,
    fovKickAir: 7.0,
    shakeAir: 0.11,
    groundTricks: ['noir_prowl', 'noir_hurdle', 'noir_gargoyle_flip'],
    airTrick: 'noir_shadow_vault',
    wallTrick: 'noir_alley_ricochet',
    swingTrick: 'noir_gargoyle_flip',
  },
  peter: {
    id: 'peter',
    groundVy: 10.6,         // crisp veteran Spider-Man spring
    sprintFwdBoost: 2.6,    // strong forward acrobatic vault
    chainVyStep: 0.98,      // smooth escalating combo bounce
    chainFwdStep: 1.35,
    airVy: 12.4,            // iconic Web-Zip Flip lift
    airFwd: 9.0,            // nimble classic forward burst
    airLabel: 'Web-Zip Flip',
    wallKickVy: 11.8,
    wallKickPush: 10.8,     // springy Queens rooftop wall rebound
    holdGravity: 0.65,      // effortless veteran aerial hang
    holdDuration: 0.30,
    airFloatGravity: 0.66,  // clean comic-book pose apex
    airFloatDuration: 0.34,
    airControl: 21,         // razor-sharp classic mid-air control
    fovKickGround: 2.3,
    fovKickAir: 6.4,
    shakeAir: 0.07,
    groundTricks: ['peter_spider_hop', 'peter_backflip', 'peter_twist_flip'],
    airTrick: 'peter_web_zip',
    wallTrick: 'peter_wall_spring',
    swingTrick: 'peter_twist_flip',
  },
  incendio: {
    id: 'incendio',
    groundVy: 10.2,
    sprintFwdBoost: 2.4,
    chainVyStep: 0.9,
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
    groundTricks: ['incendio_spring', 'incendio_barrel', 'incendio_flare_flip'],
    airTrick: 'incendio_solar_boost',
    wallTrick: 'incendio_wall_kick',
    swingTrick: 'incendio_flare_flip',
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
//   id, char, kind ('ground'|'chain'|'air'|'wall'), label, duration (s),
//   w (spring stiffness), z (damping),
//   vfx ('pop'|'ring'|'burst'|'silk'|'venom'|'shadow'|'flare'),
//   trail (boolean: emit character particles along hands/feet while trick plays),
//   keys: [ { t: 0..1, ...poseOverrides } ]
// ===========================================================================
export const JUMP_TRICKS = {
  // -------------------------------------------------------------------------
  // MILES MORALES — Loose Brooklyn street parkour + Venom energy
  // -------------------------------------------------------------------------
  miles_pop: {
    id: 'miles_pop', char: 'miles', kind: 'ground',
    label: 'Parkour Pop', duration: 0.56, w: 22, z: 0.76,
    vfx: 'pop', trail: false,
    keys: [
      // Coiled sneaker launch
      { t: 0.0, lArm: 0.55, rArm: -1.45, lArmZ: -0.35, rArmZ: 0.35, lFore: -1.1, rFore: -0.8, lLeg: -0.95, rLeg: 0.48, lKnee: 1.55, rKnee: 0.25, lFoot: -0.15, rFoot: 0.55, lean: 0.26, twist: 0.35, bob: -0.14 },
      // Loose mid-air street tuck: one knee tucked high, swagger arm sweep, glancing down/forward
      { t: 0.42, lArm: -1.85, rArm: 0.28, lArmZ: -0.65, rArmZ: 0.85, lFore: -0.55, rFore: -1.15, lLeg: -1.45, rLeg: 0.22, lLegZ: -0.22, rLegZ: 0.16, lKnee: 2.05, rKnee: 0.72, lFoot: 0.35, rFoot: 0.4, lean: 0.22, twist: -0.38, torsoZ: -0.16, bob: 0.06, headX: -0.12 },
      // Relaxed open preparation for next move or swing
      { t: 1.0, lArm: -1.25, rArm: -0.75, lArmZ: -0.42, rArmZ: 0.55, lFore: -0.45, rFore: -0.6, lLeg: -0.55, rLeg: 0.28, lKnee: 0.85, rKnee: 0.42, lFoot: 0.1, rFoot: 0.15, lean: 0.12, twist: 0, bob: 0 },
    ],
  },
  miles_vault_twist: {
    id: 'miles_vault_twist', char: 'miles', kind: 'chain',
    label: 'Parkour 360', duration: 0.64, w: 26, z: 0.74,
    vfx: 'venom', trail: true,
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.1, rArm: 0.55, lArmZ: -0.5, rArmZ: 0.6, lFore: -1.0, rFore: -1.0, lLeg: -1.1, rLeg: 0.35, lKnee: 1.65, rKnee: 0.45, lean: 0.28, bodyRoll: 0.12, bob: -0.12 },
      // Whip into stylish angled parkour 360 with knee tucked and arm wide
      { t: 0.36, hipsY: Math.PI * 0.95, lArm: -0.65, rArm: -1.9, lArmZ: -1.15, rArmZ: 0.65, lFore: -0.95, rFore: -0.45, lLeg: -1.55, rLeg: -0.45, lLegZ: -0.28, rLegZ: 0.24, lKnee: 2.15, rKnee: 1.25, lFoot: 0.45, rFoot: 0.4, lean: 0.24, bodyRoll: 0.42, bob: 0.12 },
      { t: 0.72, hipsY: TAU * 0.92, lArm: -1.45, rArm: -0.9, lArmZ: -0.85, rArmZ: 0.95, lFore: -0.35, rFore: -0.55, lLeg: -0.9, rLeg: 0.25, lKnee: 1.35, rKnee: 0.45, lFoot: 0.2, rFoot: 0.25, lean: 0.14, bodyRoll: 0.18, bob: 0.05 },
      { t: 1.0, hipsY: TAU, lArm: -1.1, rArm: -0.85, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.4, rFore: -0.45, lLeg: -0.45, rLeg: 0.2, lKnee: 0.75, rKnee: 0.35, lean: 0.1, bodyRoll: 0, bob: 0 },
    ],
  },
  miles_cork: {
    id: 'miles_cork', char: 'miles', kind: 'chain',
    label: 'Brooklyn Corkscrew', duration: 0.72, w: 28, z: 0.76,
    vfx: 'venom', trail: true,
    keys: [
      { t: 0.0, flipPitch: 0, hipsY: 0, bodyRoll: 0, lArm: -2.2, rArm: -1.9, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.45, rFore: -0.5, lLeg: -0.6, rLeg: 0.45, lKnee: 1.0, rKnee: 0.35, lean: 0.15, bob: -0.1 },
      // Mid-cork: tucked diagonal flip + full twist
      { t: 0.35, flipPitch: Math.PI * 0.95, hipsY: Math.PI * 0.9, bodyRoll: 0.55, lArm: -0.75, rArm: -0.55, lArmZ: 0.22, rArmZ: -0.22, lFore: -1.75, rFore: -1.65, lLeg: -1.85, rLeg: -1.35, lKnee: 2.35, rKnee: 2.0, lFoot: 0.55, rFoot: 0.5, lean: 0.55, headX: 0.35 },
      { t: 0.70, flipPitch: Math.PI * 1.82, hipsY: Math.PI * 1.85, bodyRoll: 0.25, lArm: -1.65, rArm: -1.25, lArmZ: -1.05, rArmZ: 1.05, lFore: -0.35, rFore: -0.45, lLeg: -1.05, rLeg: -0.3, lKnee: 1.25, rKnee: 0.65, lFoot: 0.2, rFoot: 0.25, lean: 0.18, headX: -0.15 },
      { t: 1.0, flipPitch: TAU, hipsY: TAU, bodyRoll: 0, lArm: -1.2, rArm: -0.9, lArmZ: -0.5, rArmZ: 0.55, lFore: -0.4, rFore: -0.45, lLeg: -0.5, rLeg: 0.2, lKnee: 0.7, rKnee: 0.35, lean: 0.1, headX: -0.1 },
    ],
  },
  miles_venom_leap: {
    id: 'miles_venom_leap', char: 'miles', kind: 'air',
    label: 'Venom Leap', duration: 0.72, w: 30, z: 0.72,
    vfx: 'venom', trail: true,
    keys: [
      // Bio-electric coil & blast-off!
      { t: 0.0, flipPitch: 0, hipsY: 0, lArm: -0.85, rArm: -0.85, lArmZ: 0.45, rArmZ: -0.45, lFore: -1.65, rFore: -1.65, lLeg: -1.4, rLeg: -1.2, lKnee: 2.0, rKnee: 1.85, lean: 0.52, bob: -0.22 },
      // Explosive upward Venom launch: one fist punching skyward, knee driving high, back leg whipping out
      { t: 0.28, flipPitch: Math.PI * 0.15, hipsY: Math.PI * 0.45, lArm: -2.85, rArm: 0.65, lArmZ: -0.25, rArmZ: 0.95, lFore: -0.15, rFore: -0.75, lLeg: -1.55, rLeg: 0.65, lLegZ: -0.18, rLegZ: 0.22, lKnee: 2.05, rKnee: 0.35, lFoot: 0.5, rFoot: 0.6, lean: -0.22, twist: 0.45, bob: 0.18 },
      // Stylishly twists through the apex into a loose street-parkour glide
      { t: 0.62, flipPitch: Math.PI * 0.04, hipsY: Math.PI * 1.65, lArm: -1.7, rArm: -0.95, lArmZ: -1.15, rArmZ: 1.15, lFore: -0.35, rFore: -0.55, lLeg: -1.25, rLeg: 0.35, lLegZ: -0.24, rLegZ: 0.24, lKnee: 1.65, rKnee: 0.55, lFoot: 0.25, rFoot: 0.35, lean: 0.18, twist: -0.25, bob: 0.08 },
      { t: 1.0, flipPitch: 0, hipsY: TAU, lArm: -1.2, rArm: -0.85, lArmZ: -0.5, rArmZ: 0.55, lFore: -0.4, rFore: -0.45, lLeg: -0.55, rLeg: 0.22, lKnee: 0.85, rKnee: 0.38, lean: 0.12, twist: 0, bob: 0 },
    ],
  },
  miles_wall_rebound: {
    id: 'miles_wall_rebound', char: 'miles', kind: 'wall',
    label: 'Wall Rebound', duration: 0.58, w: 28, z: 0.74,
    vfx: 'venom', trail: true,
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: -0.45, lArm: -1.6, rArm: 0.4, lArmZ: -0.85, rArmZ: 0.75, lFore: -0.4, rFore: -1.2, lLeg: -1.2, rLeg: 0.65, lKnee: 1.75, rKnee: 0.25, lean: -0.18, twist: -0.5 },
      { t: 0.45, hipsY: Math.PI, bodyRoll: 0.35, lArm: -0.7, rArm: -1.8, lArmZ: -1.15, rArmZ: 0.95, lFore: -0.75, rFore: -0.35, lLeg: -1.45, rLeg: -0.35, lKnee: 1.95, rKnee: 1.05, lFoot: 0.45, rFoot: 0.45, lean: 0.22, twist: 0.3 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -1.15, rArm: -0.85, lArmZ: -0.5, rArmZ: 0.55, lFore: -0.4, rFore: -0.45, lLeg: -0.5, rLeg: 0.2, lKnee: 0.75, rKnee: 0.35, lean: 0.1, twist: 0 },
    ],
  },

  // -------------------------------------------------------------------------
  // SPIDER-GWEN — Ballerina Grand Jeté, Tour Jeté, Pirouettes & Arabesque
  // -------------------------------------------------------------------------
  gwen_grand_jete: {
    id: 'gwen_grand_jete', char: 'gwen', kind: 'ground',
    label: 'Grand Jeté', duration: 0.64, w: 24, z: 0.76,
    vfx: 'silk', trail: false,
    keys: [
      // Plié push-off
      { t: 0.0, lArm: -1.0, rArm: -0.8, lArmZ: -0.55, rArmZ: 0.55, lFore: -0.6, rFore: -0.6, lLeg: -0.75, rLeg: 0.35, lKnee: 1.15, rKnee: 0.45, lFoot: 0.55, rFoot: 0.75, lean: 0.12, bob: -0.14 },
      // Iconic full ballet split leap (Grand Jeté): front leg extended, back leg swept straight behind,
      // one arm curved high in third/fourth arabesque port de bras, pointed toes!
      { t: 0.40, lArm: -2.55, rArm: -1.35, lArmZ: -0.32, rArmZ: 1.32, lFore: -0.28, rFore: -0.18, lHand: 0.25, rHand: 0.25, lLeg: -1.52, rLeg: 1.28, lLegZ: -0.06, rLegZ: 0.1, lKnee: 0.06, rKnee: 0.12, lFoot: 0.85, rFoot: 0.85, lean: -0.18, twist: 0.24, bob: 0.14, headX: -0.08 },
      // Graceful hold transitioning to poised descent
      { t: 0.76, lArm: -2.15, rArm: -1.25, lArmZ: -0.55, rArmZ: 1.15, lFore: -0.3, rFore: -0.22, lLeg: -1.05, rLeg: 0.85, lKnee: 0.28, rKnee: 0.32, lFoot: 0.75, rFoot: 0.75, lean: -0.08, twist: 0.12, bob: 0.06 },
      { t: 1.0, lArm: -1.35, rArm: -1.15, lArmZ: -0.65, rArmZ: 0.75, lFore: -0.32, rFore: -0.32, lLeg: -0.45, rLeg: 0.32, lKnee: 0.55, rKnee: 0.35, lFoot: 0.6, rFoot: 0.6, lean: 0.04, twist: 0, bob: 0 },
    ],
  },
  gwen_tour_jete: {
    id: 'gwen_tour_jete', char: 'gwen', kind: 'chain',
    label: 'Tour Jeté', duration: 0.72, w: 28, z: 0.74,
    vfx: 'silk', trail: true,
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.2, rArm: -1.2, lArmZ: -0.7, rArmZ: 0.7, lFore: -0.4, rFore: -0.4, lLeg: -1.15, rLeg: 0.65, lKnee: 0.2, rKnee: 0.35, lFoot: 0.8, rFoot: 0.8, lean: -0.1, bob: -0.08 },
      // Rising mid-air scissor-switch + 180° turn with arms sweeping en haut (crown overhead)
      { t: 0.36, hipsY: Math.PI, lArm: -2.85, rArm: -2.85, lArmZ: -0.25, rArmZ: 0.25, lFore: -0.42, rFore: -0.42, lLeg: 0.2, rLeg: -1.35, lKnee: 0.12, rKnee: 0.1, lFoot: 0.88, rFoot: 0.88, lean: -0.22, torsoZ: 0.14, bob: 0.18 },
      // Opens arms wide in second position while completing the 360° ballet arc
      { t: 0.72, hipsY: TAU * 0.94, lArm: -1.48, rArm: -1.48, lArmZ: -1.38, rArmZ: 1.38, lFore: -0.15, rFore: -0.15, lLeg: -1.18, rLeg: 1.05, lKnee: 0.1, rKnee: 0.15, lFoot: 0.85, rFoot: 0.85, lean: -0.16, torsoZ: 0, bob: 0.12 },
      { t: 1.0, hipsY: TAU, lArm: -1.35, rArm: -1.2, lArmZ: -0.75, rArmZ: 0.75, lFore: -0.28, rFore: -0.28, lLeg: -0.4, rLeg: 0.35, lKnee: 0.45, rKnee: 0.35, lFoot: 0.65, rFoot: 0.65, lean: 0.02, bob: 0 },
    ],
  },
  gwen_pirouette: {
    id: 'gwen_pirouette', char: 'gwen', kind: 'chain',
    label: 'Double Pirouette', duration: 0.78, w: 32, z: 0.74,
    vfx: 'silk', trail: true,
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.4, rArm: -1.4, lArmZ: -0.65, rArmZ: 0.65, lFore: -0.8, rFore: -0.8, lLeg: -0.5, rLeg: 0.25, lKnee: 0.7, rKnee: 0.35, lFoot: 0.75, rFoot: 0.75, lean: 0.05, bob: -0.12 },
      // High-speed aerial double pirouette: arms rounded en haut, passé knee turned out with pointed toe!
      { t: 0.32, hipsY: Math.PI * 1.9, lArm: -2.85, rArm: -2.85, lArmZ: -0.18, rArmZ: 0.18, lFore: -0.58, rFore: -0.58, lLeg: 0.08, rLeg: -1.22, lLegZ: 0, rLegZ: 0.65, rLegY: 0.55, lKnee: 0.08, rKnee: 1.65, lFoot: 0.9, rFoot: 0.9, lean: -0.1, bob: 0.22 },
      { t: 0.68, hipsY: TAU * 1.85, lArm: -2.75, rArm: -2.75, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.45, rFore: -0.45, lLeg: 0.12, rLeg: -1.15, rLegZ: 0.58, rLegY: 0.45, lKnee: 0.1, rKnee: 1.5, lFoot: 0.88, rFoot: 0.88, lean: -0.14, bob: 0.18 },
      // Graceful flourish open out of the spin
      { t: 1.0, hipsY: TAU * 2, lArm: -1.5, rArm: -1.5, lArmZ: -1.25, rArmZ: 1.25, lFore: -0.18, rFore: -0.18, lLeg: -0.45, rLeg: 0.55, lKnee: 0.35, rKnee: 0.25, lFoot: 0.7, rFoot: 0.7, lean: -0.05, bob: 0 },
    ],
  },
  gwen_swan_pirouette: {
    id: 'gwen_swan_pirouette', char: 'gwen', kind: 'air',
    label: 'Swan Pirouette', duration: 0.84, w: 30, z: 0.72,
    vfx: 'silk', trail: true,
    keys: [
      // Graceful gather
      { t: 0.0, hipsY: 0, lArm: -1.25, rArm: -1.25, lArmZ: 0.35, rArmZ: -0.35, lFore: -1.15, rFore: -1.15, lLeg: -0.75, rLeg: -0.45, lKnee: 1.15, rKnee: 0.95, lFoot: 0.8, rFoot: 0.8, lean: 0.12, bob: -0.12 },
      // Soaring upward pirouette with arms framing overhead like a ballet crown
      { t: 0.34, hipsY: Math.PI * 1.4, lArm: -2.9, rArm: -2.9, lArmZ: -0.22, rArmZ: 0.22, lFore: -0.52, rFore: -0.52, lLeg: 0.1, rLeg: -1.28, rLegZ: 0.62, rLegY: 0.55, lKnee: 0.06, rKnee: 1.58, lFoot: 0.92, rFoot: 0.92, lean: -0.16, bob: 0.24 },
      // Opens smoothly into a floating mid-air Swan Arabesque (arms swept wide like wings, back leg lifted high!)
      { t: 0.66, hipsY: TAU, lArm: -1.65, rArm: -1.45, lArmZ: -1.42, rArmZ: 1.42, lFore: -0.14, rFore: -0.14, lHand: 0.28, rHand: 0.28, lLeg: -0.25, rLeg: 1.38, lLegZ: -0.08, rLegZ: 0.12, lKnee: 0.12, rKnee: 0.06, lFoot: 0.9, rFoot: 0.92, lean: -0.28, bob: 0.2, headX: -0.12 },
      { t: 1.0, hipsY: TAU, lArm: -1.45, rArm: -1.3, lArmZ: -0.95, rArmZ: 0.95, lFore: -0.24, rFore: -0.24, lLeg: -0.4, rLeg: 0.55, lKnee: 0.4, rKnee: 0.22, lFoot: 0.72, rFoot: 0.75, lean: -0.08, bob: 0 },
    ],
  },
  gwen_wall_arabesque: {
    id: 'gwen_wall_arabesque', char: 'gwen', kind: 'wall',
    label: 'Silk Rebound', duration: 0.64, w: 28, z: 0.72,
    vfx: 'silk', trail: true,
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: 0.35, lArm: -2.2, rArm: -1.1, lArmZ: -0.75, rArmZ: 0.95, lFore: -0.25, rFore: -0.35, lLeg: -1.25, rLeg: 0.9, lKnee: 0.12, rKnee: 0.25, lFoot: 0.85, rFoot: 0.85, lean: -0.2 },
      { t: 0.48, hipsY: Math.PI, bodyRoll: -0.18, lArm: -1.65, rArm: -1.65, lArmZ: -1.35, rArmZ: 1.35, lFore: -0.16, rFore: -0.16, lLeg: 1.15, rLeg: -0.95, lKnee: 0.1, rKnee: 0.15, lFoot: 0.88, rFoot: 0.88, lean: -0.22 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -1.35, rArm: -1.2, lArmZ: -0.75, rArmZ: 0.75, lFore: -0.26, rFore: -0.26, lLeg: -0.4, rLeg: 0.35, lKnee: 0.45, rKnee: 0.32, lFoot: 0.65, rFoot: 0.65, lean: 0 },
    ],
  },

  // -------------------------------------------------------------------------
  // SPIDER-MAN NOIR — 1930s Pulp Rooftop Stalker, Hurdle & Gargoyle Flip
  // -------------------------------------------------------------------------
  noir_prowl: {
    id: 'noir_prowl', char: 'noir', kind: 'ground',
    label: 'Rooftop Prowl', duration: 0.56, w: 22, z: 0.82,
    vfx: 'shadow', trail: false,
    keys: [
      // Heavy coiled detective launch, right hand grazing the fedora brim
      { t: 0.0, lArm: -1.85, rArm: 0.55, lArmZ: 0.28, rArmZ: 0.45, lFore: -1.6, rFore: -0.95, lLeg: -0.95, rLeg: 0.55, lKnee: 1.45, rKnee: 0.35, lFoot: -0.1, rFoot: 0.35, lean: 0.36, bob: -0.18, headX: 0.12 },
      // Brooding airborne stalker crouch (trenchcoat silhouette!)
      { t: 0.46, lArm: -1.25, rArm: 0.32, lArmZ: -0.58, rArmZ: 0.82, lFore: -1.35, rFore: -0.75, lLeg: -1.28, rLeg: -0.55, lLegZ: -0.22, rLegZ: 0.22, lKnee: 1.85, rKnee: 1.15, lFoot: -0.1, rFoot: 0.15, lean: 0.42, twist: -0.24, bob: 0.04, headX: 0.18 },
      { t: 1.0, lArm: -0.95, rArm: -0.45, lArmZ: -0.48, rArmZ: 0.58, lFore: -0.85, rFore: -0.75, lLeg: -0.65, rLeg: 0.18, lKnee: 1.0, rKnee: 0.55, lean: 0.24, twist: 0, bob: 0, headX: 0.08 },
    ],
  },
  noir_hurdle: {
    id: 'noir_hurdle', char: 'noir', kind: 'chain',
    label: 'Trenchcoat Vault', duration: 0.64, w: 24, z: 0.80,
    vfx: 'shadow', trail: true,
    keys: [
      { t: 0.0, bodyRoll: 0, lArm: -1.5, rArm: 0.6, lArmZ: -0.4, rArmZ: 0.6, lFore: -0.6, rFore: -1.0, lLeg: -0.85, rLeg: 0.45, lKnee: 1.3, rKnee: 0.4, lean: 0.32, bob: -0.14 },
      // Rugged horizontal side-vault hurdle (one hand planted in air, legs tucked sideways)
      { t: 0.40, bodyRoll: -0.82, lArm: -1.85, rArm: 0.45, lArmZ: -0.15, rArmZ: 1.15, lFore: -0.15, rFore: -0.9, lLeg: -1.38, rLeg: -0.92, lLegZ: -0.45, rLegZ: 0.42, lKnee: 1.75, rKnee: 1.45, lean: 0.46, twist: 0.48, bob: 0.12 },
      { t: 0.78, bodyRoll: -0.25, lArm: -1.15, rArm: -0.35, lArmZ: -0.65, rArmZ: 0.75, lFore: -0.8, rFore: -0.85, lLeg: -0.95, rLeg: -0.15, lKnee: 1.35, rKnee: 0.65, lean: 0.34, twist: 0.15, bob: 0.04 },
      { t: 1.0, bodyRoll: 0, lArm: -0.95, rArm: -0.45, lArmZ: -0.48, rArmZ: 0.58, lFore: -0.85, rFore: -0.75, lLeg: -0.6, rLeg: 0.2, lKnee: 0.95, rKnee: 0.5, lean: 0.22, twist: 0, bob: 0 },
    ],
  },
  noir_gargoyle_flip: {
    id: 'noir_gargoyle_flip', char: 'noir', kind: 'chain',
    label: 'Gargoyle Somersault', duration: 0.74, w: 26, z: 0.80,
    vfx: 'shadow', trail: true,
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -2.1, rArm: -2.1, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.9, rFore: -0.9, lLeg: -0.6, rLeg: 0.4, lKnee: 0.9, rKnee: 0.5, lean: 0.22, bob: -0.14 },
      // Heavy dramatic front somersault
      { t: 0.38, flipPitch: Math.PI * 1.05, lArm: -0.7, rArm: -0.7, lArmZ: 0.28, rArmZ: -0.28, lFore: -1.85, rFore: -1.85, lLeg: -1.85, rLeg: -1.75, lKnee: 2.35, rKnee: 2.25, lean: 0.68, headX: 0.4 },
      // Snaps open into iconic brooding Gargoyle Perch!
      { t: 0.74, flipPitch: Math.PI * 1.94, lArm: -1.05, rArm: -1.05, lArmZ: -0.75, rArmZ: 0.75, lFore: -1.2, rFore: -1.2, lLeg: -1.42, rLeg: -1.22, lLegZ: -0.38, rLegZ: 0.38, lKnee: 2.05, rKnee: 1.9, lean: 0.52, headX: 0.22 },
      { t: 1.0, flipPitch: TAU, lArm: -1.0, rArm: -0.6, lArmZ: -0.52, rArmZ: 0.6, lFore: -0.95, rFore: -0.85, lLeg: -0.75, rLeg: -0.15, lKnee: 1.15, rKnee: 0.65, lean: 0.28, headX: 0.1 },
    ],
  },
  noir_shadow_vault: {
    id: 'noir_shadow_vault', char: 'noir', kind: 'air',
    label: 'Shadow Vault', duration: 0.78, w: 26, z: 0.78,
    vfx: 'shadow', trail: true,
    keys: [
      // One-hand grapple-yank upward + inverted noir tuck
      { t: 0.0, flipPitch: 0, hipsY: 0, lArm: -2.85, rArm: 0.45, lArmZ: -0.15, rArmZ: 0.65, lFore: -0.15, rFore: -1.1, lLeg: -0.95, rLeg: 0.35, lKnee: 1.35, rKnee: 0.55, lean: -0.15, bob: -0.1 },
      // Powerful backward-arching Noir gain / half-twist into shadowy hover
      { t: 0.36, flipPitch: -Math.PI * 0.95, hipsY: Math.PI * 0.45, lArm: -1.55, rArm: -1.55, lArmZ: -1.1, rArmZ: 1.1, lFore: -0.7, rFore: -0.7, lLeg: -1.35, rLeg: -0.95, lKnee: 1.9, rKnee: 1.65, lean: -0.32, bob: 0.16 },
      // Settles into menacing Gargoyle Hover surveying the street below
      { t: 0.74, flipPitch: -TAU * 0.94, hipsY: Math.PI * 0.08, lArm: -1.15, rArm: -0.95, lArmZ: -0.88, rArmZ: 0.88, lFore: -1.15, rFore: -1.05, lLeg: -1.38, rLeg: -1.08, lLegZ: -0.35, rLegZ: 0.35, lKnee: 2.02, rKnee: 1.75, lean: 0.5, headX: 0.24, bob: 0.08 },
      { t: 1.0, flipPitch: -TAU, hipsY: 0, lArm: -0.95, rArm: -0.55, lArmZ: -0.55, rArmZ: 0.62, lFore: -0.9, rFore: -0.8, lLeg: -0.7, rLeg: 0.1, lKnee: 1.05, rKnee: 0.55, lean: 0.26, headX: 0.1, bob: 0 },
    ],
  },
  noir_alley_ricochet: {
    id: 'noir_alley_ricochet', char: 'noir', kind: 'wall',
    label: 'Alley Ricochet', duration: 0.62, w: 26, z: 0.80,
    vfx: 'shadow', trail: true,
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: 0.5, lArm: -1.1, rArm: -1.8, lArmZ: -0.7, rArmZ: 0.8, lFore: -1.3, rFore: -0.4, lLeg: -1.35, rLeg: 0.55, lKnee: 1.65, rKnee: 0.25, lean: 0.3 },
      { t: 0.45, hipsY: Math.PI, bodyRoll: -0.32, lArm: -1.4, rArm: 0.35, lArmZ: -0.85, rArmZ: 0.95, lFore: -0.85, rFore: -1.1, lLeg: -1.25, rLeg: -0.65, lKnee: 1.85, rKnee: 1.25, lean: 0.38 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -0.95, rArm: -0.5, lArmZ: -0.5, rArmZ: 0.6, lFore: -0.85, rFore: -0.75, lLeg: -0.65, rLeg: 0.15, lKnee: 1.0, rKnee: 0.55, lean: 0.24 },
    ],
  },

  // -------------------------------------------------------------------------
  // PETER B. PARKER — Classic Veteran Spider-Man Acrobatics
  // -------------------------------------------------------------------------
  peter_spider_hop: {
    id: 'peter_spider_hop', char: 'peter', kind: 'ground',
    label: 'Spider-Hop', duration: 0.56, w: 24, z: 0.75,
    vfx: 'pop', trail: false,
    keys: [
      { t: 0.0, lArm: 0.5, rArm: -1.5, lArmZ: -0.32, rArmZ: 0.32, lFore: -1.0, rFore: -0.75, lLeg: -0.95, rLeg: 0.45, lKnee: 1.5, rKnee: 0.25, lFoot: 0.25, rFoot: 0.55, lean: 0.25, bob: -0.14 },
      // Iconic comic-cover Spider-Man crouch: one knee high, one leg back, thwipping hand poised
      { t: 0.42, lArm: -1.75, rArm: 0.45, lArmZ: -0.45, rArmZ: 0.92, lFore: -0.35, rFore: -0.85, lLeg: -1.58, rLeg: 0.48, lLegZ: -0.26, rLegZ: 0.18, lKnee: 2.15, rKnee: 0.45, lFoot: 0.45, rFoot: 0.55, lean: 0.32, twist: 0.28, bob: 0.08, headX: -0.14 },
      { t: 1.0, lArm: -1.35, rArm: -0.75, lArmZ: -0.42, rArmZ: 0.55, lFore: -0.45, rFore: -0.55, lLeg: -0.65, rLeg: 0.25, lKnee: 0.95, rKnee: 0.42, lFoot: 0.2, rFoot: 0.25, lean: 0.16, twist: 0, bob: 0 },
    ],
  },
  peter_backflip: {
    id: 'peter_backflip', char: 'peter', kind: 'chain',
    label: 'Classic Backflip', duration: 0.66, w: 28, z: 0.74,
    vfx: 'ring', trail: true,
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -2.4, rArm: -2.4, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.35, rFore: -0.35, lLeg: -0.55, rLeg: 0.35, lKnee: 0.85, rKnee: 0.4, lean: -0.18, bob: -0.12 },
      // Crisp laid-out Spider-Man backflip arch
      { t: 0.36, flipPitch: -Math.PI * 1.02, lArm: -1.5, rArm: -1.5, lArmZ: -1.15, rArmZ: 1.15, lFore: -0.45, rFore: -0.45, lLeg: -1.35, rLeg: -0.95, lKnee: 1.75, rKnee: 1.45, lFoot: 0.6, rFoot: 0.6, lean: -0.25, headX: -0.2 },
      { t: 0.74, flipPitch: -Math.PI * 1.9, lArm: -1.65, rArm: -1.15, lArmZ: -0.85, rArmZ: 0.95, lFore: -0.35, rFore: -0.5, lLeg: -1.15, rLeg: 0.25, lKnee: 1.45, rKnee: 0.55, lFoot: 0.3, rFoot: 0.35, lean: 0.22 },
      { t: 1.0, flipPitch: -TAU, lArm: -1.3, rArm: -0.8, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.42, rFore: -0.5, lLeg: -0.6, rLeg: 0.22, lKnee: 0.9, rKnee: 0.4, lean: 0.14 },
    ],
  },
  peter_twist_flip: {
    id: 'peter_twist_flip', char: 'peter', kind: 'chain',
    label: 'Queens Twist', duration: 0.72, w: 30, z: 0.74,
    vfx: 'ring', trail: true,
    keys: [
      { t: 0.0, flipPitch: 0, hipsY: 0, lArm: -2.2, rArm: -2.0, lArmZ: -0.4, rArmZ: 0.4, lFore: -0.4, rFore: -0.45, lLeg: -0.6, rLeg: 0.4, lKnee: 0.95, rKnee: 0.38, lean: 0.14, bob: -0.1 },
      { t: 0.36, flipPitch: Math.PI * 0.98, hipsY: Math.PI, lArm: -0.85, rArm: -0.85, lArmZ: 0.2, rArmZ: -0.2, lFore: -1.7, rFore: -1.7, lLeg: -1.8, rLeg: -1.4, lKnee: 2.3, rKnee: 1.95, lFoot: 0.55, rFoot: 0.55, lean: 0.55, headX: 0.3 },
      { t: 0.74, flipPitch: Math.PI * 1.88, hipsY: Math.PI * 1.9, lArm: -1.65, rArm: -1.25, lArmZ: -1.05, rArmZ: 1.05, lFore: -0.3, rFore: -0.45, lLeg: -1.15, rLeg: 0.15, lKnee: 1.45, rKnee: 0.5, lFoot: 0.3, rFoot: 0.35, lean: 0.2, headX: -0.15 },
      { t: 1.0, flipPitch: TAU, hipsY: TAU, lArm: -1.3, rArm: -0.85, lArmZ: -0.48, rArmZ: 0.55, lFore: -0.4, rFore: -0.48, lLeg: -0.6, rLeg: 0.22, lKnee: 0.9, rKnee: 0.4, lean: 0.14 },
    ],
  },
  peter_web_zip: {
    id: 'peter_web_zip', char: 'peter', kind: 'air',
    label: 'Web-Zip Flip', duration: 0.74, w: 30, z: 0.72,
    vfx: 'ring', trail: true,
    keys: [
      // Twin-arm web-zip forward reach -> nimble front-tuck vault!
      { t: 0.0, flipPitch: 0, lArm: -2.05, rArm: -2.05, lArmZ: -0.25, rArmZ: 0.25, lFore: -0.08, rFore: -0.08, lLeg: 0.35, rLeg: 0.55, lKnee: 0.45, rKnee: 0.65, lFoot: 0.6, rFoot: 0.6, lean: 0.35, bob: -0.08 },
      { t: 0.36, flipPitch: Math.PI * 0.96, lArm: -0.75, rArm: -0.75, lArmZ: 0.22, rArmZ: -0.22, lFore: -1.75, rFore: -1.75, lLeg: -1.85, rLeg: -1.6, lKnee: 2.35, rKnee: 2.1, lFoot: 0.55, rFoot: 0.55, lean: 0.6, bob: 0.16 },
      { t: 0.72, flipPitch: Math.PI * 1.9, lArm: -1.75, rArm: -0.55, lArmZ: -0.65, rArmZ: 0.95, lFore: -0.35, rFore: -0.75, lLeg: -1.45, rLeg: 0.4, lLegZ: -0.22, rLegZ: 0.18, lKnee: 1.95, rKnee: 0.45, lFoot: 0.4, rFoot: 0.45, lean: 0.28, bob: 0.08 },
      { t: 1.0, flipPitch: TAU, lArm: -1.35, rArm: -0.8, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.4, rFore: -0.5, lLeg: -0.65, rLeg: 0.25, lKnee: 0.95, rKnee: 0.4, lean: 0.16, bob: 0 },
    ],
  },
  peter_wall_spring: {
    id: 'peter_wall_spring', char: 'peter', kind: 'wall',
    label: 'Wall-Spring', duration: 0.60, w: 28, z: 0.74,
    vfx: 'ring', trail: true,
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: -0.42, lArm: -1.75, rArm: 0.45, lArmZ: -0.75, rArmZ: 0.8, lFore: -0.35, rFore: -1.0, lLeg: -1.3, rLeg: 0.6, lKnee: 1.8, rKnee: 0.25, lean: -0.15, twist: -0.45 },
      { t: 0.46, hipsY: Math.PI, bodyRoll: 0.3, lArm: -1.45, rArm: -1.65, lArmZ: -1.1, rArmZ: 1.05, lFore: -0.45, rFore: -0.4, lLeg: -1.45, rLeg: -0.35, lKnee: 1.9, rKnee: 0.95, lFoot: 0.5, rFoot: 0.5, lean: 0.22, twist: 0.28 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -1.3, rArm: -0.8, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.4, rFore: -0.5, lLeg: -0.6, rLeg: 0.22, lKnee: 0.9, rKnee: 0.4, lean: 0.14, twist: 0 },
    ],
  },

  // -------------------------------------------------------------------------
  // INCENDIO (Fallback procedural hero) — Blazing Ember Acrobatics
  // -------------------------------------------------------------------------
  incendio_spring: {
    id: 'incendio_spring', char: 'incendio', kind: 'ground',
    label: 'Ember Spring', duration: 0.56, w: 24, z: 0.78,
    vfx: 'flare', trail: false,
    keys: [
      { t: 0.0, lArm: 0.6, rArm: -1.5, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.8, rFore: -0.6, lLeg: -0.9, rLeg: 0.5, lKnee: 1.4, rKnee: 0.25, lean: 0.22, bob: -0.14 },
      { t: 0.42, lArm: -2.0, rArm: -0.4, lArmZ: -0.6, rArmZ: 0.75, lFore: -0.4, rFore: -0.9, lLeg: -1.35, rLeg: 0.3, lKnee: 1.85, rKnee: 0.55, lFoot: 0.4, rFoot: 0.45, lean: 0.14, twist: 0.25, bob: 0.08 },
      { t: 1.0, lArm: -1.3, rArm: -0.9, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.4, rFore: -0.45, lLeg: -0.5, rLeg: 0.25, lKnee: 0.75, rKnee: 0.35, lean: 0.1, twist: 0, bob: 0 },
    ],
  },
  incendio_barrel: {
    id: 'incendio_barrel', char: 'incendio', kind: 'chain',
    label: 'Ember Barrel', duration: 0.66, w: 26, z: 0.75,
    vfx: 'flare', trail: true,
    keys: [
      { t: 0.0, bodyRoll: 0, lArm: -1.5, rArm: -1.5, lArmZ: -0.8, rArmZ: 0.8, lFore: -0.4, rFore: -0.4, lLeg: -0.6, rLeg: 0.4, lKnee: 0.9, rKnee: 0.4, lean: 0.18 },
      { t: 0.48, bodyRoll: Math.PI, lArm: -1.2, rArm: -1.2, lArmZ: -1.25, rArmZ: 1.25, lFore: -0.3, rFore: -0.3, lLeg: -1.1, rLeg: -0.6, lKnee: 1.5, rKnee: 1.0, lFoot: 0.5, rFoot: 0.5, lean: 0.15 },
      { t: 1.0, bodyRoll: TAU, lArm: -1.2, rArm: -0.9, lArmZ: -0.5, rArmZ: 0.55, lFore: -0.4, rFore: -0.45, lLeg: -0.5, rLeg: 0.2, lKnee: 0.75, rKnee: 0.35, lean: 0.1 },
    ],
  },
  incendio_flare_flip: {
    id: 'incendio_flare_flip', char: 'incendio', kind: 'chain',
    label: 'Blaze Flip', duration: 0.70, w: 28, z: 0.76,
    vfx: 'flare', trail: true,
    keys: [
      { t: 0.0, flipPitch: 0, lArm: -2.2, rArm: -2.2, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.4, rFore: -0.4, lLeg: -0.5, rLeg: 0.35, lKnee: 0.8, rKnee: 0.4, lean: 0.1 },
      { t: 0.38, flipPitch: Math.PI, lArm: -0.8, rArm: -0.8, lArmZ: 0.2, rArmZ: -0.2, lFore: -1.75, rFore: -1.75, lLeg: -1.85, rLeg: -1.7, lKnee: 2.35, rKnee: 2.2, lean: 0.62, headX: 0.35 },
      { t: 0.75, flipPitch: Math.PI * 1.88, lArm: -1.5, rArm: -1.5, lArmZ: -1.0, rArmZ: 1.0, lFore: -0.35, rFore: -0.35, lLeg: -0.8, rLeg: -0.2, lKnee: 1.0, rKnee: 0.5, lean: 0.16 },
      { t: 1.0, flipPitch: TAU, lArm: -1.2, rArm: -0.9, lArmZ: -0.5, rArmZ: 0.55, lFore: -0.4, rFore: -0.45, lLeg: -0.5, rLeg: 0.2, lKnee: 0.75, rKnee: 0.35, lean: 0.1 },
    ],
  },
  incendio_solar_boost: {
    id: 'incendio_solar_boost', char: 'incendio', kind: 'air',
    label: 'Solar Boost', duration: 0.74, w: 28, z: 0.74,
    vfx: 'flare', trail: true,
    keys: [
      // Gauntlet thruster blast downward!
      { t: 0.0, flipPitch: 0, lArm: 0.85, rArm: 0.85, lArmZ: -0.55, rArmZ: 0.55, lFore: -0.15, rFore: -0.15, lLeg: -0.45, rLeg: 0.25, lKnee: 0.75, rKnee: 0.3, lean: -0.22, bob: -0.1 },
      { t: 0.34, flipPitch: Math.PI * 0.92, lArm: -0.75, rArm: -0.75, lArmZ: 0.18, rArmZ: -0.18, lFore: -1.65, rFore: -1.65, lLeg: -1.75, rLeg: -1.45, lKnee: 2.25, rKnee: 1.95, lFoot: 0.55, rFoot: 0.55, lean: 0.55 },
      { t: 0.72, flipPitch: Math.PI * 1.88, lArm: -1.65, rArm: -1.65, lArmZ: -1.15, rArmZ: 1.15, lFore: -0.3, rFore: -0.3, lLeg: -0.85, rLeg: 0.2, lKnee: 1.05, rKnee: 0.45, lean: 0.12 },
      { t: 1.0, flipPitch: TAU, lArm: -1.2, rArm: -0.9, lArmZ: -0.5, rArmZ: 0.55, lFore: -0.4, rFore: -0.45, lLeg: -0.5, rLeg: 0.2, lKnee: 0.75, rKnee: 0.35, lean: 0.1 },
    ],
  },
  incendio_wall_kick: {
    id: 'incendio_wall_kick', char: 'incendio', kind: 'wall',
    label: 'Ember Wall-Kick', duration: 0.60, w: 26, z: 0.76,
    vfx: 'flare', trail: true,
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: -0.4, lArm: -1.6, rArm: 0.5, lArmZ: -0.75, rArmZ: 0.75, lFore: -0.4, rFore: -1.0, lLeg: -1.2, rLeg: 0.55, lKnee: 1.6, rKnee: 0.25, lean: -0.15 },
      { t: 0.48, hipsY: Math.PI, bodyRoll: 0.25, lArm: -1.2, rArm: -1.4, lArmZ: -1.05, rArmZ: 1.05, lFore: -0.5, rFore: -0.45, lLeg: -1.1, rLeg: -0.35, lKnee: 1.5, rKnee: 0.85, lean: 0.18 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lArm: -1.2, rArm: -0.9, lArmZ: -0.5, rArmZ: 0.55, lFore: -0.4, rFore: -0.45, lLeg: -0.5, rLeg: 0.2, lKnee: 0.75, rKnee: 0.35, lean: 0.1 },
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
  let f = Math.min(1, Math.max(0, (clamped - k0.t) / span));
  f = f * f * (3 - 2 * f);
  for (let p = 0; p < POSE_KEYS.length; p++) {
    const key = POSE_KEYS[p];
    const v0 = k0[key] !== undefined ? k0[key] : ZERO_JUMP_POSE[key];
    const v1 = k1[key] !== undefined ? k1[key] : ZERO_JUMP_POSE[key];
    out[key] = v0 + (v1 - v0) * f;
  }
  return out;
}
