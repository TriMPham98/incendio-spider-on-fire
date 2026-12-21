// ===========================================================================
// Character-specific combat kits, 3D pose keyframes, VFX themes, and helpers.
// Shared by local player (combat.js), procedural rig (hero.js), VFX (attackVfx.js),
// and remote players (remotePlayer.js) so every spiderperson animates identically
// in solo and multiplayer.
//
// Each hero features:
//   - 4-hit Ground Melee Combo (F -> F -> F -> F)
//   - Sprint / Dash Opener (Shift + F while moving, chains into Hit 2)
//   - Branching Heavy Chain Finisher (Shift + F mid-combo, or brief pause -> F)
//   - 3-hit Mid-Air Combo Chain (F -> F -> Dive Finisher; Shift + F for instant dive)
//   - Web Sling & Pull (R) -> Pull-Chain Follow-Up Strike (R -> F)
//   - Character Signature Special (C)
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
//     foot.rotation.x: positive = toe point, negative = flexed heel
//   torso:
//     lean (+x forward, -x back), twist (+y brings right armL forward, -y brings left armR forward)
//     torsoZ (+z leans toward -X / right, -z leans toward +X / left)
//   hips:
//     bob (y offset from 0.95), hipsY (full-body 3D spin in radians)
// ===========================================================================

const TAU = Math.PI * 2;

export const CHARACTER_STYLES = {
  miles: {
    id: 'miles',
    name: 'Miles',
    accent: '#ffd83b',
    accentCss: '#ff4252',
    secondaryCss: '#ffd83b',
    primaryHex: 0xffd428,    // Venom bio-electric gold
    secondaryHex: 0x3ef0ff,  // Bio-electric cyan core
    accentHex: 0xe8323c,     // Miles crimson suit accent
    webCoreHex: 0xfff4c2,
    webGlowHex: 0xffc81e,
    webDual: true,
    webElectric: true,
    webSpiral: false,
    webThick: 1.0,
    particleRgb: [1.0, 0.84, 0.22],
    particleAltRgb: [0.28, 0.94, 1.0],
    audioProfile: 'miles',
    reticle: { shape: 'volt', color: '#ffd428', lock: '#3ef0ff', glow: true },
  },
  gwen: {
    id: 'gwen',
    name: 'Gwen',
    accent: '#ff5fa2',
    accentCss: '#ff5fa2',
    secondaryCss: '#8df5ff',
    primaryHex: 0xff5fa2,    // Ghost-Spider vibrant pink
    secondaryHex: 0x8ef7ff,  // Crisp cyan-white silk highlight
    accentHex: 0xffffff,
    webCoreHex: 0xffffff,
    webGlowHex: 0xff5fa2,
    webDual: true,
    webElectric: false,
    webSpiral: true,         // Balletic spiraling silk ribbons
    webThick: 0.85,
    particleRgb: [1.0, 0.38, 0.68],
    particleAltRgb: [0.58, 0.96, 1.0],
    audioProfile: 'gwen',
    reticle: { shape: 'silk', color: '#ff5fa2', lock: '#ff8fc0', glow: true },
  },
  noir: {
    id: 'noir',
    name: 'Noir',
    accent: '#dcdcdc',
    accentCss: '#d8d8d8',
    secondaryCss: '#ffe0a0',
    primaryHex: 0xeaeaea,    // Stark silver-white film noir flash
    secondaryHex: 0x262830,  // Deep ink charcoal shadow
    accentHex: 0xffe0a0,     // Subtle streetlamp amber glint
    webCoreHex: 0xe8e8e8,
    webGlowHex: 0x7c808c,
    webDual: false,          // Heavy single dockside grapple cable
    webElectric: false,
    webSpiral: false,
    webThick: 1.45,
    particleRgb: [0.92, 0.92, 0.96],
    particleAltRgb: [0.55, 0.52, 0.48],
    audioProfile: 'noir',
    reticle: { shape: 'brackets', color: '#c8c8cc', lock: '#ffffff', glow: false },
  },
  peter: {
    id: 'peter',
    name: 'Peter',
    accent: '#2e8bff',
    accentCss: '#2e8bff',
    secondaryCss: '#ff3b4e',
    primaryHex: 0xff3044,    // Classic Spider-Man crimson
    secondaryHex: 0x3b9eff,  // Classic Spider-Man cobalt blue
    accentHex: 0xffffff,     // Crisp white web flash
    webCoreHex: 0xffffff,
    webGlowHex: 0x5ab2ff,
    webDual: true,           // Iconic twin classic web-shooters
    webElectric: false,
    webSpiral: false,
    webThick: 1.05,
    particleRgb: [1.0, 0.22, 0.3],
    particleAltRgb: [0.24, 0.62, 1.0],
    audioProfile: 'peter',
    reticle: { shape: 'web', color: '#ff3044', lock: '#ff5060', glow: true },
  },
  prowler: {
    id: 'prowler', name: 'Prowler', accent: '#bb78ff', accentCss: '#bb78ff', secondaryCss: '#edcaff',
    primaryHex: 0xb347ff, secondaryHex: 0x7037bf, accentHex: 0xff9fff,
    // One grapple cable from the right gauntlet, not twin webs.
    webCoreHex: 0x3a3346, webGlowHex: 0xb12aff, webDual: false, webElectric: false,
    webSpiral: false, webThick: 1.0, particleRgb: [0.72, 0.18, 1], particleAltRgb: [1, 0.53, 1],
    audioProfile: 'noir', lineAudio: 'prowler',
    reticle: { shape: 'brackets', color: '#cf86ff', lock: '#ffadff', glow: true },
  },
  incendio: {
    id: 'incendio',
    name: 'Incendio',
    accent: '#ff6a1a',
    accentCss: '#ff6a1a',
    secondaryCss: '#ffb830',
    primaryHex: 0xff6210,
    secondaryHex: 0xffcf40,
    accentHex: 0xff3b00,
    webCoreHex: 0xffe08a,
    webGlowHex: 0xff5500,
    webDual: true,
    webElectric: false,
    webSpiral: false,
    webThick: 1.15,
    particleRgb: [1.0, 0.46, 0.08],
    particleAltRgb: [1.0, 0.82, 0.25],
    audioProfile: 'incendio',
    reticle: { shape: 'ember', color: '#ff6210', lock: '#ffcf40', glow: true },
  },
};

export function getCharacterStyle(charId) {
  return CHARACTER_STYLES[charId] ?? CHARACTER_STYLES.incendio;
}

// Default neutral pose keys used when interpolating keyframes
const ZERO_POSE = {
  lArm: 0, rArm: 0, lArmZ: 0.08, rArmZ: -0.08, lArmY: 0, rArmY: 0,
  lFore: -0.15, rFore: -0.15,
  lLeg: 0, rLeg: 0, lLegZ: 0, rLegZ: 0, lKnee: 0, rKnee: 0,
  lFoot: 0, rFoot: 0,
  lean: 0, twist: 0, torsoZ: 0, bob: 0,
  hipsY: 0, bodyPitch: 0, bodyRoll: 0,
};

// All attack definitions indexed by unique attack id.
// Each attack specifies:
//   id, char, kind ('melee'|'dash'|'heavy'|'air_combo'|'air'|'pull'|'pull_chain'|'special'),
//   comboIndex (0..3), isFinisher (bool), canJumpCancel (bool), damage (number), label,
//   duration, hitTime (0..1), cancelAt (0..1), lunge (m/s), lift (m/s),
//   range (m), knockback (m/s), knockUp (m/s), shake, fovKick,
//   slash: { type: 'arc'|'ring'|'sphere'|'cross', radius, tiltX, tiltZ, height, sweep, dual },
//   aimHands: null | 'right' | 'left' | 'both', pullPeak: 0..1 (for pull moves),
//   w (spring stiffness), z (damping),
//   keys: [ { t, ...poseOverrides } ]
export const ATTACKS = {
  // =========================================================================
  // MILES MORALES — Street-smart, explosive, bio-electric Venom combat
  // =========================================================================
  miles_m1: {
    id: 'miles_m1', char: 'miles', kind: 'melee', comboIndex: 0, damage: 3,
    label: 'Venom Jab',
    duration: 0.34, hitTime: 0.32, cancelAt: 0.54,
    lunge: 9.5, lift: 0, range: 3.4, knockback: 8.5, knockUp: 2.2,
    shake: 0.06, fovKick: 3.5, w: 34, z: 0.78,
    slash: { type: 'arc', radius: 1.35, height: 1.25, tiltX: 0.15, tiltZ: -0.22, sweep: 1.5 },
    keys: [
      { t: 0.0, lArm: 0.55, lArmZ: -0.25, lFore: -1.4, rArm: -1.1, rArmZ: -0.35, rFore: -1.65, lLeg: 0.45, rLeg: -0.55, lKnee: 0.45, rKnee: 0.55, lean: 0.18, twist: -0.55, bob: -0.1 },
      { t: 0.30, lArm: -1.62, lArmZ: 0.12, lFore: -0.05, rArm: 0.45, rArmZ: 0.35, rFore: -1.45, lLeg: -0.65, rLeg: 0.55, lKnee: 0.45, rKnee: 0.35, lean: 0.32, twist: 0.82, bob: -0.12 },
      { t: 0.58, lArm: -1.48, lArmZ: 0.18, lFore: -0.18, rArm: 0.35, rArmZ: 0.25, rFore: -1.3, lLeg: -0.5, rLeg: 0.45, lKnee: 0.35, rKnee: 0.25, lean: 0.24, twist: 0.65, bob: -0.08 },
      { t: 1.0, lArm: -0.2, rArm: -0.2, lFore: -0.4, rFore: -0.4, lean: 0.05, twist: 0, bob: 0 },
    ],
  },
  miles_m2: {
    id: 'miles_m2', char: 'miles', kind: 'melee', comboIndex: 1, damage: 4,
    label: 'Venom Cross-Hook',
    duration: 0.38, hitTime: 0.34, cancelAt: 0.56,
    lunge: 10.5, lift: 0, range: 3.6, knockback: 10.5, knockUp: 3.0,
    shake: 0.08, fovKick: 4.2, w: 34, z: 0.76,
    slash: { type: 'arc', radius: 1.65, height: 1.32, tiltX: -0.08, tiltZ: 0.28, sweep: 2.0 },
    keys: [
      { t: 0.0, lArm: -1.0, lArmZ: 0.22, lFore: -1.55, rArm: -0.4, rArmZ: 1.05, rFore: -1.15, lLeg: -0.5, rLeg: 0.48, lKnee: 0.52, rKnee: 0.45, lean: 0.24, twist: 0.68, bob: -0.14 },
      { t: 0.34, lArm: 0.42, lArmZ: -0.48, lFore: -1.35, rArm: -1.58, rArmZ: -0.55, rFore: -0.85, lLeg: 0.48, rLeg: -0.68, lKnee: 0.35, rKnee: 0.58, lean: 0.28, twist: -0.92, torsoZ: 0.18, bob: -0.10 },
      { t: 0.66, lArm: 0.28, lArmZ: -0.35, lFore: -1.05, rArm: -1.35, rArmZ: -0.35, rFore: -0.95, lLeg: 0.32, rLeg: -0.45, lKnee: 0.3, rKnee: 0.4, lean: 0.15, twist: -0.55, torsoZ: 0.08, bob: -0.06 },
      { t: 1.0, lean: 0, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  miles_m3: {
    id: 'miles_m3', char: 'miles', kind: 'melee', comboIndex: 2, damage: 5,
    label: 'Venom Spin Kick',
    duration: 0.46, hitTime: 0.45, cancelAt: 0.66,
    lunge: 11.2, lift: 2.8, range: 4.0, knockback: 13, knockUp: 4.8,
    shake: 0.10, fovKick: 5.2, w: 30, z: 0.72,
    slash: { type: 'arc', radius: 1.88, height: 1.15, tiltX: 0.08, tiltZ: 0.24, sweep: 2.5 },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -0.9, lArmZ: -0.4, lFore: -1.2, rArm: -0.9, rArmZ: 0.4, rFore: -1.2, lLeg: -0.35, rLeg: 0.35, lKnee: 0.5, rKnee: 0.5, lean: 0.2, twist: -0.5, bob: -0.16 },
      { t: 0.28, hipsY: Math.PI * 0.85, lArm: -0.5, lArmZ: -1.1, lFore: -0.5, rArm: -1.1, rArmZ: 0.9, rFore: -0.8, lLeg: -0.2, rLeg: -1.35, rLegZ: 0.95, lKnee: 0.25, rKnee: 0.6, lean: -0.15, torsoZ: 0.45, bob: 0.08 },
      { t: 0.48, hipsY: Math.PI * 1.45, lArm: 0.2, lArmZ: -1.3, lFore: -0.35, rArm: -0.4, rArmZ: 1.15, rFore: -0.5, lLeg: 0.15, rLeg: -1.78, rLegZ: 1.15, lKnee: 0.12, rKnee: 0.06, lean: -0.25, torsoZ: 0.55, bob: 0.14 },
      { t: 0.78, hipsY: TAU, lArm: -0.5, lArmZ: -0.5, lFore: -0.9, rArm: -0.5, rArmZ: 0.5, rFore: -0.9, lLeg: -0.35, rLeg: 0.25, lKnee: 0.45, rKnee: 0.35, lean: 0.18, torsoZ: 0.1, bob: -0.1 },
      { t: 1.0, hipsY: TAU, lean: 0.04, torsoZ: 0, bob: 0 },
    ],
  },
  miles_m4: {
    id: 'miles_m4', char: 'miles', kind: 'melee', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7,
    label: 'Venom Surge Uppercut',
    duration: 0.56, hitTime: 0.38, cancelAt: 0.72,
    lunge: 12.8, lift: 6.4, range: 4.3, knockback: 15.5, knockUp: 12.5,
    shake: 0.15, fovKick: 7.8, w: 32, z: 0.72,
    slash: { type: 'arc', radius: 1.95, height: 1.4, tiltX: Math.PI * 0.45, tiltZ: 0.18, sweep: 2.3, dual: true },
    keys: [
      { t: 0.0, lArm: -0.7, lArmZ: -0.3, lFore: -1.3, rArm: 0.95, rArmZ: 0.25, rFore: -1.2, lLeg: -0.85, rLeg: -0.5, lKnee: 1.35, rKnee: 1.15, lean: 0.52, twist: 0.65, bob: -0.32 },
      { t: 0.36, lArm: 0.65, lArmZ: -0.55, lFore: -0.9, rArm: -2.92, rArmZ: 0.18, rFore: -0.18, lLeg: 0.42, rLeg: -1.05, lKnee: 0.25, rKnee: 1.3, lean: -0.26, twist: -0.78, bob: 0.22 },
      { t: 0.66, lArm: 0.4, lArmZ: -0.45, lFore: -0.6, rArm: -2.75, rArmZ: 0.28, rFore: -0.35, lLeg: 0.2, rLeg: -0.55, lKnee: 0.35, rKnee: 0.75, lean: -0.1, twist: -0.45, bob: 0.1 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  miles_dash: {
    id: 'miles_dash', char: 'miles', kind: 'dash', comboIndex: 0, damage: 4,
    label: 'Venom Slide-Kick',
    duration: 0.44, hitTime: 0.34, cancelAt: 0.56,
    lunge: 15.5, lift: 0, range: 4.1, knockback: 12, knockUp: 5.5,
    shake: 0.09, fovKick: 5.5, w: 30, z: 0.76,
    slash: { type: 'arc', radius: 1.8, height: 0.48, tiltX: -0.15, tiltZ: 0.12, sweep: 2.0 },
    keys: [
      { t: 0.0, lArm: -0.8, rArm: 0.6, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.8, rFore: -0.8, lLeg: -0.75, rLeg: 0.35, lKnee: 1.1, rKnee: 0.7, lean: 0.22, bob: -0.28 },
      // Low street baseball-slide kick
      { t: 0.34, lArm: -0.65, rArm: 0.85, lArmZ: -0.75, rArmZ: 0.55, lFore: -0.4, rFore: -0.25, lLeg: -1.48, rLeg: -1.05, lKnee: 0.08, rKnee: 2.15, lFoot: -0.25, lean: -0.35, twist: -0.32, bob: -0.56, bodyPitch: -0.28 },
      { t: 0.70, lArm: -1.1, rArm: -0.5, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.7, rFore: -0.9, lLeg: -0.75, rLeg: 0.35, lKnee: 1.15, rKnee: 0.55, lean: 0.25, twist: 0, bob: -0.22, bodyPitch: 0 },
      { t: 1.0, lean: 0.05, bob: 0, bodyPitch: 0 },
    ],
  },
  miles_heavy: {
    id: 'miles_heavy', char: 'miles', kind: 'heavy', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7,
    label: 'Bio-Shock Double Palm',
    duration: 0.56, hitTime: 0.40, cancelAt: 0.72,
    lunge: 13.5, lift: 1.8, range: 4.8, knockback: 19, knockUp: 7.5,
    shake: 0.17, fovKick: 8.5, w: 32, z: 0.72,
    slash: { type: 'cross', radius: 2.6, height: 1.25 },
    keys: [
      { t: 0.0, lArm: 0.72, rArm: 0.72, lArmZ: -0.52, rArmZ: 0.52, lFore: -1.45, rFore: -1.45, lLeg: -0.78, rLeg: 0.55, lKnee: 1.15, rKnee: 0.62, lean: 0.32, bob: -0.24 },
      { t: 0.22, lArm: 0.88, rArm: 0.88, lArmZ: -0.48, rArmZ: 0.48, lFore: -1.65, rFore: -1.65, lLeg: -0.88, rLeg: 0.62, lKnee: 1.30, rKnee: 0.68, lean: 0.38, bob: -0.28 },
      // Explosive twin bio-electric palm blast forward
      { t: 0.42, lArm: -1.68, rArm: -1.68, lArmZ: -0.18, rArmZ: 0.18, lFore: -0.05, rFore: -0.05, lLeg: -0.82, rLeg: 0.78, lKnee: 0.62, rKnee: 0.22, lean: 0.42, bob: -0.14 },
      { t: 0.76, lArm: -1.42, rArm: -1.42, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.35, rFore: -0.35, lLeg: -0.52, rLeg: 0.45, lKnee: 0.45, rKnee: 0.32, lean: 0.22, bob: -0.08 },
      { t: 1.0, lean: 0, bob: 0 },
    ],
  },
  miles_air1: {
    id: 'miles_air1', char: 'miles', kind: 'air_combo', comboIndex: 0, damage: 4,
    label: 'Volt Air-Knee',
    duration: 0.36, hitTime: 0.34, cancelAt: 0.56,
    lunge: 9.5, lift: 3.8, range: 3.8, knockback: 8.5, knockUp: 6.5,
    shake: 0.08, fovKick: 4.5, w: 34, z: 0.74,
    slash: { type: 'arc', radius: 1.65, height: 1.15, tiltX: 0.45, tiltZ: -0.18, sweep: 1.8 },
    keys: [
      { t: 0.0, lArm: -1.2, rArm: -0.8, lArmZ: -0.4, rArmZ: 0.5, lFore: -0.9, rFore: -0.9, lLeg: 0.45, rLeg: -0.35, lKnee: 0.6, rKnee: 0.7, lean: -0.1, bob: 0 },
      { t: 0.34, lArm: 0.55, rArm: -1.45, lArmZ: -0.65, rArmZ: 0.45, lFore: -0.95, rFore: -0.75, lLeg: -1.78, rLeg: 0.62, lKnee: 2.18, rKnee: 0.45, lFoot: 0.55, lean: 0.24, twist: 0.35, bob: 0.14 },
      { t: 0.72, lArm: -0.9, rArm: -0.9, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.6, rFore: -0.6, lLeg: -0.95, rLeg: 0.35, lKnee: 1.25, rKnee: 0.55, lean: 0.12, twist: 0.1, bob: 0.06 },
      { t: 1.0, lean: 0.08, bob: 0 },
    ],
  },
  miles_air2: {
    id: 'miles_air2', char: 'miles', kind: 'air_combo', comboIndex: 1, damage: 5,
    label: 'Venom Air-Whip',
    duration: 0.42, hitTime: 0.40, cancelAt: 0.62,
    lunge: 10.5, lift: 3.2, range: 4.1, knockback: 11, knockUp: 6.0,
    shake: 0.10, fovKick: 5.5, w: 32, z: 0.72,
    slash: { type: 'arc', radius: 1.95, height: 1.2, tiltX: -0.12, tiltZ: 0.38, sweep: 2.5, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.0, rArm: -1.0, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.9, rFore: -0.9, lLeg: -0.8, rLeg: 0.3, lKnee: 1.2, rKnee: 0.5, lean: 0.15 },
      { t: 0.40, hipsY: Math.PI * 1.15, lArm: -0.35, rArm: -1.55, lArmZ: -1.15, rArmZ: 0.85, lFore: -0.45, rFore: -0.35, lLeg: 0.25, rLeg: -1.85, rLegZ: 0.85, lKnee: 0.35, rKnee: 0.08, lFoot: 0.4, rFoot: 0.55, lean: -0.22, torsoZ: 0.42, bob: 0.16 },
      { t: 0.78, hipsY: TAU, lArm: -1.1, rArm: -0.8, lArmZ: -0.5, rArmZ: 0.55, lFore: -0.5, rFore: -0.55, lLeg: -0.6, rLeg: 0.25, lKnee: 0.9, rKnee: 0.45, lean: 0.12, torsoZ: 0 },
      { t: 1.0, hipsY: TAU, lean: 0.08, torsoZ: 0 },
    ],
  },
  miles_air: {
    id: 'miles_air', char: 'miles', kind: 'air', comboIndex: 2, isFinisher: true, damage: 7,
    label: 'Venom Dive Smash',
    duration: 0.58, hitTime: 0.42, cancelAt: 0.8,
    lunge: 14, lift: -16, range: 4.8, knockback: 15, knockUp: 7,
    shake: 0.16, fovKick: 8, w: 28, z: 0.72,
    slash: { type: 'ring', radius: 3.4, height: 0.35 },
    keys: [
      { t: 0.0, lArm: -2.4, rArm: -2.4, lArmZ: -0.35, rArmZ: 0.35, lFore: -1.2, rFore: -1.2, lLeg: -1.2, rLeg: -1.0, lKnee: 1.7, rKnee: 1.5, lean: 0.45, bodyPitch: -0.35 },
      { t: 0.38, lArm: -1.95, rArm: 0.65, lArmZ: 0.08, rArmZ: 0.6, lFore: -0.1, rFore: -1.2, lLeg: 0.45, rLeg: -0.85, lKnee: 0.35, rKnee: 1.25, lean: 0.6, twist: 0.5, bodyPitch: 0.75 },
      { t: 0.72, lArm: -1.3, rArm: 0.55, lArmZ: -0.2, rArmZ: 0.75, lFore: -0.25, rFore: -0.8, lLeg: -0.95, rLeg: 0.55, lKnee: 1.45, rKnee: 0.85, lean: 0.72, twist: 0.35, bob: -0.36, bodyPitch: 0.1 },
      { t: 1.0, lean: 0.08, bob: 0, bodyPitch: 0 },
    ],
  },
  miles_pull: {
    id: 'miles_pull', char: 'miles', kind: 'pull', comboIndex: 0, damage: 5,
    label: 'Bio-Web Yank',
    duration: 0.64, hitTime: 0.40, pullPeak: 0.40, cancelAt: 0.72,
    lunge: -3.5, lift: 0, range: 38, knockback: -22, knockUp: 6.5,
    shake: 0.11, fovKick: 6, w: 30, z: 0.78,
    aimHands: 'both',
    slash: { type: 'arc', radius: 1.7, height: 1.2, tiltX: 0.1, tiltZ: 0.0, sweep: 2.0 },
    keys: [
      { t: 0.0, lArm: -1.55, rArm: -1.55, lArmZ: -0.2, rArmZ: 0.2, lFore: -0.12, rFore: -0.12, lLeg: -0.5, rLeg: 0.45, lKnee: 0.55, rKnee: 0.4, lean: 0.25, twist: 0.15, bob: -0.12 },
      { t: 0.32, lArm: -1.62, rArm: -1.62, lArmZ: -0.15, rArmZ: 0.15, lFore: -0.05, rFore: -0.05, lLeg: -0.65, rLeg: 0.55, lKnee: 0.65, rKnee: 0.45, lean: 0.3, twist: 0, bob: -0.16 },
      { t: 0.52, lArm: 0.65, rArm: 0.55, lArmZ: -0.78, rArmZ: 0.78, lFore: -1.45, rFore: -1.45, lLeg: -0.78, rLeg: 0.65, lKnee: 0.9, rKnee: 0.55, lean: -0.35, twist: 0.35, bob: -0.24 },
      { t: 0.80, lArm: 0.35, rArm: 0.25, lArmZ: -0.5, rArmZ: 0.5, lFore: -1.1, rFore: -1.1, lLeg: -0.4, rLeg: 0.3, lKnee: 0.5, rKnee: 0.35, lean: -0.1, twist: 0.15, bob: -0.1 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  miles_pull_chain: {
    id: 'miles_pull_chain', char: 'miles', kind: 'pull_chain', comboIndex: 2, canJumpCancel: true, damage: 6,
    label: 'Venom Reel-Knee',
    duration: 0.48, hitTime: 0.36, cancelAt: 0.64,
    lunge: 15.5, lift: 4.5, range: 4.4, knockback: 16, knockUp: 9.5,
    shake: 0.14, fovKick: 7.5, w: 34, z: 0.72,
    slash: { type: 'cross', radius: 2.2, height: 1.35 },
    keys: [
      { t: 0.0, lArm: 0.65, rArm: 0.55, lArmZ: -0.45, rArmZ: 0.45, lFore: -1.35, rFore: -1.35, lLeg: 0.55, rLeg: -0.65, lKnee: 0.55, rKnee: 0.85, lean: 0.35, bob: -0.20 },
      // Explosive lunging bio-electric flying knee + trailing fist
      { t: 0.36, lArm: -2.25, rArm: 0.72, lArmZ: -0.28, rArmZ: 0.75, lFore: -0.22, rFore: -1.15, lLeg: -1.88, rLeg: 0.72, lKnee: 2.15, rKnee: 0.35, lFoot: 0.55, rFoot: 0.55, lean: -0.16, twist: 0.52, bob: 0.22 },
      { t: 0.72, lArm: -1.45, rArm: 0.25, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.55, rFore: -0.85, lLeg: -0.92, rLeg: 0.35, lKnee: 1.15, rKnee: 0.45, lean: 0.10, twist: 0.15, bob: 0.06 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  miles_special: {
    id: 'miles_special', char: 'miles', kind: 'special', comboIndex: 0, isFinisher: true, damage: 9,
    label: 'Venom Blast',
    duration: 0.82, hitTime: 0.40, cancelAt: 0.82, cooldown: 2.4,
    lunge: 5, lift: 3.5, range: 7.5, knockback: 22, knockUp: 10,
    shake: 0.22, fovKick: 12, w: 30, z: 0.7,
    slash: { type: 'sphere', radius: 4.8, height: 1.15 },
    keys: [
      { t: 0.0, lArm: -0.95, rArm: -0.95, lArmZ: 0.55, rArmZ: -0.55, lFore: -1.75, rFore: -1.75, lLeg: -0.95, rLeg: -0.85, lKnee: 1.45, rKnee: 1.4, lean: 0.58, bob: -0.36 },
      { t: 0.28, lArm: -1.05, rArm: -1.05, lArmZ: 0.62, rArmZ: -0.62, lFore: -1.85, rFore: -1.85, lLeg: -1.05, rLeg: -0.95, lKnee: 1.6, rKnee: 1.55, lean: 0.64, bob: -0.40 },
      { t: 0.44, lArm: -1.25, rArm: -1.25, lArmZ: -1.42, rArmZ: 1.42, lFore: -0.05, rFore: -0.05, lLeg: 0.35, rLeg: 0.35, lLegZ: -0.42, rLegZ: 0.42, lKnee: 0.25, rKnee: 0.25, lean: -0.32, bob: 0.25 },
      { t: 0.74, lArm: -1.05, rArm: -1.05, lArmZ: -1.15, rArmZ: 1.15, lFore: -0.25, rFore: -0.25, lLeg: -0.25, rLeg: 0.25, lLegZ: -0.2, rLegZ: 0.2, lKnee: 0.35, rKnee: 0.35, lean: -0.1, bob: 0.05 },
      { t: 1.0, lean: 0, bob: 0 },
    ],
  },

  // =========================================================================
  // SPIDER-GWEN / GHOST-SPIDER — Fluid, razor-fast acrobatic silk martial arts
  // =========================================================================
  gwen_m1: {
    id: 'gwen_m1', char: 'gwen', kind: 'melee', comboIndex: 0, damage: 3,
    label: 'Crescent Kick',
    duration: 0.34, hitTime: 0.36, cancelAt: 0.52,
    lunge: 10.5, lift: 1.4, range: 3.6, knockback: 9.0, knockUp: 3.2,
    shake: 0.05, fovKick: 3.5, w: 36, z: 0.76,
    slash: { type: 'arc', radius: 1.75, height: 1.3, tiltX: 0.38, tiltZ: -0.55, sweep: 2.1 },
    keys: [
      { t: 0.0, lArm: -0.7, rArm: -1.2, lArmZ: -0.65, rArmZ: 0.65, lFore: -0.7, rFore: -0.7, lLeg: 0.2, rLeg: 0.45, lKnee: 0.35, rKnee: 0.75, lean: 0.12, twist: -0.55, bob: -0.1 },
      { t: 0.35, lArm: -0.4, rArm: -1.6, lArmZ: -1.05, rArmZ: 0.78, lFore: -0.35, rFore: -0.45, lLeg: 0.1, rLeg: -2.02, rLegZ: 0.68, lKnee: 0.08, rKnee: 0.06, lFoot: 0.48, rFoot: 0.65, lean: -0.20, twist: 0.62, torsoZ: 0.34, bob: 0.1 },
      { t: 0.66, lArm: -0.5, rArm: -1.0, lArmZ: -0.75, rArmZ: 0.58, lFore: -0.4, rFore: -0.5, lLeg: 0.1, rLeg: -1.15, rLegZ: 0.42, lKnee: 0.2, rKnee: 0.45, lean: -0.04, twist: 0.28, torsoZ: 0.14, bob: 0 },
      { t: 1.0, lean: 0, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  gwen_m2: {
    id: 'gwen_m2', char: 'gwen', kind: 'melee', comboIndex: 1, damage: 4,
    label: 'Silk Palm Snap',
    duration: 0.36, hitTime: 0.36, cancelAt: 0.56,
    lunge: 11.2, lift: 0.8, range: 3.7, knockback: 10.5, knockUp: 3.6,
    shake: 0.06, fovKick: 4.2, w: 36, z: 0.75,
    slash: { type: 'arc', radius: 1.75, height: 1.28, tiltX: -0.16, tiltZ: 0.42, sweep: 2.3, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.15, rArm: -0.55, lArmZ: -0.55, rArmZ: 0.75, lFore: -0.95, rFore: -1.25, lLeg: -0.45, rLeg: 0.42, lKnee: 0.48, rKnee: 0.42, lean: 0.12, twist: -0.55, bob: -0.10 },
      // Sleek spinning open-palm & back-elbow whip
      { t: 0.36, hipsY: Math.PI * 0.95, lArm: -1.58, rArm: 0.35, lArmZ: -0.22, rArmZ: 0.95, lFore: -0.12, rFore: -1.25, lLeg: 0.38, rLeg: -0.72, lKnee: 0.25, rKnee: 0.65, lFoot: 0.55, rFoot: 0.55, lean: 0.18, twist: 0.85, torsoZ: -0.18, bob: -0.04 },
      { t: 0.74, hipsY: TAU, lArm: -1.12, rArm: -0.65, lArmZ: -0.58, rArmZ: 0.62, lFore: -0.45, rFore: -0.65, lLeg: -0.35, rLeg: 0.28, lKnee: 0.42, rKnee: 0.38, lean: 0.06, twist: 0.2, torsoZ: 0, bob: -0.04 },
      { t: 1.0, hipsY: TAU, lean: 0, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  gwen_m3: {
    id: 'gwen_m3', char: 'gwen', kind: 'melee', comboIndex: 2, damage: 5,
    label: 'Cartwheel Snap-Kick',
    duration: 0.46, hitTime: 0.45, cancelAt: 0.66,
    lunge: 12.2, lift: 3.2, range: 4.1, knockback: 12.5, knockUp: 5.5,
    shake: 0.09, fovKick: 5.2, w: 32, z: 0.72,
    slash: { type: 'arc', radius: 2.0, height: 1.35, tiltX: -0.25, tiltZ: 0.95, sweep: 2.6, dual: true },
    keys: [
      { t: 0.0, lArm: -1.3, rArm: -1.3, lArmZ: -0.7, rArmZ: 0.7, lFore: -0.4, rFore: -0.4, lLeg: -0.4, rLeg: 0.4, lKnee: 0.6, rKnee: 0.5, lean: 0.2, bodyRoll: 0.2, bob: -0.15 },
      { t: 0.32, lArm: -2.4, rArm: -1.85, lArmZ: -0.85, rArmZ: 1.0, lFore: -0.12, rFore: -0.22, lLeg: -1.85, rLeg: 0.72, lLegZ: -0.90, rLegZ: 0.55, lKnee: 0.06, rKnee: 0.2, lFoot: 0.62, rFoot: 0.62, lean: -0.14, bodyRoll: 1.30, hipsY: 1.1, bob: 0.18 },
      { t: 0.55, lArm: -2.0, rArm: -1.35, lArmZ: -1.1, rArmZ: 1.1, lFore: -0.16, rFore: -0.3, lLeg: -2.02, rLeg: 0.48, lLegZ: -1.05, rLegZ: 0.42, lKnee: 0.06, rKnee: 0.3, lFoot: 0.62, rFoot: 0.58, lean: -0.18, bodyRoll: 1.05, hipsY: 2.1, bob: 0.12 },
      { t: 0.82, lArm: -0.6, rArm: -0.6, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.5, rFore: -0.5, lLeg: -0.45, rLeg: 0.35, lKnee: 0.6, rKnee: 0.45, lean: 0.14, bodyRoll: 0.15, hipsY: Math.PI, bob: -0.1 },
      { t: 1.0, hipsY: 0, bodyRoll: 0, lean: 0, bob: 0 },
    ],
  },
  gwen_m4: {
    id: 'gwen_m4', char: 'gwen', kind: 'melee', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7,
    label: 'En Pointe Tornado',
    duration: 0.56, hitTime: 0.46, cancelAt: 0.72,
    lunge: 13.2, lift: 5.8, range: 4.6, knockback: 15, knockUp: 11,
    shake: 0.12, fovKick: 7.4, w: 34, z: 0.7,
    slash: { type: 'ring', radius: 2.6, height: 1.25, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.2, rArm: -1.2, lArmZ: 0.35, rArmZ: -0.35, lFore: -1.35, rFore: -1.35, lLeg: -0.7, rLeg: -0.5, lKnee: 1.1, rKnee: 0.9, lean: 0.24, bob: -0.20 },
      { t: 0.32, hipsY: Math.PI * 1.25, lArm: -2.15, rArm: -2.15, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.45, rFore: -0.45, lLeg: -0.25, rLeg: -1.2, rLegZ: 0.62, lKnee: 0.16, rKnee: 1.08, lFoot: 0.60, rFoot: 0.65, lean: -0.08, bob: 0.24 },
      { t: 0.52, hipsY: Math.PI * 2.25, lArm: -1.48, rArm: -1.48, lArmZ: -1.18, rArmZ: 1.18, lFore: -0.15, rFore: -0.15, lLeg: 0.15, rLeg: -1.92, rLegZ: 1.12, lKnee: 0.08, rKnee: 0.05, lFoot: 0.58, rFoot: 0.68, lean: -0.24, torsoZ: 0.38, bob: 0.26 },
      { t: 0.82, hipsY: TAU * 1.5, lArm: -0.7, rArm: -0.7, lArmZ: -0.65, rArmZ: 0.65, lFore: -0.48, rFore: -0.48, lLeg: -0.4, rLeg: 0.25, lKnee: 0.58, rKnee: 0.4, lean: 0.10, torsoZ: 0.08, bob: -0.10 },
      { t: 1.0, hipsY: TAU * 1.5, lean: 0, torsoZ: 0, bob: 0 },
    ],
  },
  gwen_dash: {
    id: 'gwen_dash', char: 'gwen', kind: 'dash', comboIndex: 0, damage: 4,
    label: 'Silk Dash-Kick',
    duration: 0.42, hitTime: 0.34, cancelAt: 0.54,
    lunge: 16, lift: 2.2, range: 4.2, knockback: 12.5, knockUp: 5.0,
    shake: 0.08, fovKick: 5.5, w: 34, z: 0.74,
    slash: { type: 'arc', radius: 1.9, height: 1.25, tiltX: 0.22, tiltZ: -0.35, sweep: 2.2, dual: true },
    keys: [
      { t: 0.0, lArm: -1.1, rArm: 0.35, lArmZ: -0.5, rArmZ: 0.6, lFore: -0.65, rFore: -0.85, lLeg: -0.85, rLeg: 0.45, lKnee: 1.25, rKnee: 0.45, lean: 0.18, bob: -0.14 },
      // Sleek lunging front snap-kick with clean dancer line
      { t: 0.34, lArm: -0.45, rArm: -1.55, lArmZ: -0.92, rArmZ: 0.72, lFore: -0.32, rFore: -0.35, lLeg: -1.92, rLeg: 0.62, lKnee: 0.06, rKnee: 0.28, lFoot: 0.65, rFoot: 0.60, lean: -0.22, twist: -0.25, bob: 0.18 },
      { t: 0.72, lArm: -1.0, rArm: -0.85, lArmZ: -0.55, rArmZ: 0.55, lFore: -0.4, rFore: -0.45, lLeg: -0.65, rLeg: 0.35, lKnee: 0.75, rKnee: 0.4, lean: 0.06, twist: 0, bob: 0.02 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  gwen_heavy: {
    id: 'gwen_heavy', char: 'gwen', kind: 'heavy', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7,
    label: 'Ribbon Sweep',
    duration: 0.54, hitTime: 0.42, cancelAt: 0.70,
    lunge: 12.8, lift: 2.8, range: 4.7, knockback: 16.5, knockUp: 10.5,
    shake: 0.13, fovKick: 7.5, w: 34, z: 0.72,
    slash: { type: 'ring', radius: 2.8, height: 0.72, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.1, rArm: -0.8, lArmZ: -0.55, rArmZ: 0.55, lFore: -0.6, rFore: -0.8, lLeg: -0.85, rLeg: -0.55, lKnee: 1.45, rKnee: 1.15, lean: 0.35, bob: -0.38 },
      // Low spinning leg sweep -> crisp rising heel whip
      { t: 0.32, hipsY: Math.PI * 1.15, lArm: -1.35, rArm: 0.55, lArmZ: -0.45, rArmZ: 0.95, lFore: -0.25, rFore: -0.55, lLeg: -1.45, rLeg: -1.15, rLegZ: 1.12, lKnee: 1.75, rKnee: 0.06, lFoot: 0.45, rFoot: 0.65, lean: 0.48, bob: -0.48 },
      { t: 0.58, hipsY: TAU * 0.95, lArm: -1.75, rArm: -1.35, lArmZ: -0.95, rArmZ: 0.95, lFore: -0.25, rFore: -0.25, lLeg: 0.15, rLeg: -1.95, rLegZ: 0.45, lKnee: 0.20, rKnee: 0.08, rFoot: 0.66, lean: -0.22, bob: 0.16 },
      { t: 1.0, hipsY: TAU, lean: 0, bob: 0 },
    ],
  },
  gwen_air1: {
    id: 'gwen_air1', char: 'gwen', kind: 'air_combo', comboIndex: 0, damage: 4,
    label: 'Aerial Heel-Snap',
    duration: 0.34, hitTime: 0.34, cancelAt: 0.54,
    lunge: 10.2, lift: 4.0, range: 3.9, knockback: 9, knockUp: 6.5,
    shake: 0.06, fovKick: 4.5, w: 36, z: 0.74,
    slash: { type: 'arc', radius: 1.8, height: 1.25, tiltX: 0.35, tiltZ: -0.48, sweep: 2.2, dual: true },
    keys: [
      { t: 0.0, lArm: -1.2, rArm: -1.1, lArmZ: -0.55, rArmZ: 0.55, lFore: -0.45, rFore: -0.45, lLeg: -0.6, rLeg: 0.4, lKnee: 0.85, rKnee: 0.45, lean: -0.05 },
      { t: 0.35, lArm: -1.55, rArm: -0.65, lArmZ: -0.88, rArmZ: 0.82, lFore: -0.28, rFore: -0.38, lLeg: -1.98, rLeg: 0.58, lLegZ: -0.45, lKnee: 0.06, rKnee: 0.28, lFoot: 0.68, rFoot: 0.60, lean: -0.22, twist: -0.35, bob: 0.14 },
      { t: 0.72, lArm: -1.25, rArm: -1.0, lArmZ: -0.6, rArmZ: 0.6, lFore: -0.35, rFore: -0.4, lLeg: -0.75, rLeg: 0.4, lKnee: 0.75, rKnee: 0.35, lean: -0.04, twist: 0, bob: 0.05 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  gwen_air2: {
    id: 'gwen_air2', char: 'gwen', kind: 'air_combo', comboIndex: 1, damage: 5,
    label: 'Silk Scissor-Kick',
    duration: 0.42, hitTime: 0.42, cancelAt: 0.62,
    lunge: 11.2, lift: 3.4, range: 4.2, knockback: 11.5, knockUp: 6.8,
    shake: 0.09, fovKick: 5.5, w: 34, z: 0.72,
    slash: { type: 'cross', radius: 2.1, height: 1.25, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, bodyRoll: 0.15, lArm: -1.4, rArm: -1.2, lArmZ: -0.65, rArmZ: 0.65, lFore: -0.35, rFore: -0.35, lLeg: -1.1, rLeg: 0.55, lKnee: 0.45, rKnee: 0.35, lean: -0.10 },
      { t: 0.40, hipsY: Math.PI, bodyRoll: -0.52, lArm: -1.55, rArm: -1.55, lArmZ: -1.05, rArmZ: 1.05, lFore: -0.22, rFore: -0.22, lLeg: 0.65, rLeg: -1.96, rLegZ: 0.55, lKnee: 0.22, rKnee: 0.06, lFoot: 0.62, rFoot: 0.68, lean: -0.24, bob: 0.18 },
      { t: 0.78, hipsY: TAU, bodyRoll: 0, lArm: -1.25, rArm: -1.05, lArmZ: -0.6, rArmZ: 0.6, lFore: -0.35, rFore: -0.35, lLeg: -0.55, rLeg: 0.4, lKnee: 0.62, rKnee: 0.32, lean: -0.02 },
      { t: 1.0, hipsY: TAU, bodyRoll: 0, lean: 0 },
    ],
  },
  gwen_air: {
    id: 'gwen_air', char: 'gwen', kind: 'air', comboIndex: 2, isFinisher: true, damage: 7,
    label: 'Swan Axe-Kick',
    duration: 0.54, hitTime: 0.44, cancelAt: 0.78,
    lunge: 15, lift: -15, range: 4.5, knockback: 14, knockUp: 6,
    shake: 0.13, fovKick: 7.5, w: 32, z: 0.72,
    slash: { type: 'arc', radius: 2.2, height: 1.1, tiltX: Math.PI * 0.48, tiltZ: 0.0, sweep: 2.6, dual: true },
    keys: [
      { t: 0.0, lArm: -2.2, rArm: -2.2, lArmZ: -0.8, rArmZ: 0.8, lFore: -0.25, rFore: -0.25, lLeg: 0.45, rLeg: -2.25, lKnee: 0.48, rKnee: 0.1, lFoot: 0.58, rFoot: 0.65, lean: -0.32, bodyPitch: -0.42 },
      { t: 0.40, lArm: 0.4, rArm: 0.4, lArmZ: -0.95, rArmZ: 0.95, lFore: -0.3, rFore: -0.3, lLeg: 0.3, rLeg: -1.35, lKnee: 0.4, rKnee: 0.06, rFoot: 0.62, lean: 0.55, bodyPitch: 0.55 },
      { t: 0.72, lArm: -0.3, rArm: -0.3, lArmZ: -0.7, rArmZ: 0.7, lFore: -0.48, rFore: -0.48, lLeg: -0.8, rLeg: -0.4, lKnee: 1.22, rKnee: 0.88, lean: 0.42, bob: -0.28, bodyPitch: 0.1 },
      { t: 1.0, lean: 0, bob: 0, bodyPitch: 0 },
    ],
  },
  gwen_pull: {
    id: 'gwen_pull', char: 'gwen', kind: 'pull', comboIndex: 0, damage: 5,
    label: 'Silk Ribbon Pull',
    duration: 0.60, hitTime: 0.39, pullPeak: 0.39, cancelAt: 0.70,
    lunge: -2.5, lift: 1.5, range: 40, knockback: -23, knockUp: 7.5,
    shake: 0.09, fovKick: 6, w: 34, z: 0.74,
    aimHands: 'both',
    slash: { type: 'arc', radius: 1.9, height: 1.25, tiltX: 0.15, tiltZ: -0.35, sweep: 2.5, dual: true },
    keys: [
      { t: 0.0, lArm: -1.55, rArm: -1.7, lArmZ: -0.3, rArmZ: 0.35, lFore: -0.1, rFore: -0.1, lLeg: -0.45, rLeg: 0.6, lKnee: 0.4, rKnee: 0.35, lean: 0.15, twist: -0.25, bob: -0.06 },
      { t: 0.30, lArm: -1.62, rArm: -1.62, lArmZ: -0.2, rArmZ: 0.2, lFore: -0.05, rFore: -0.05, lLeg: -0.55, rLeg: 0.75, lKnee: 0.45, rKnee: 0.3, lean: 0.22, twist: 0.15, bob: -0.08 },
      { t: 0.54, hipsY: Math.PI, lArm: -0.4, rArm: -1.75, lArmZ: -1.05, rArmZ: 1.05, lFore: -0.35, rFore: -0.25, lLeg: -0.2, rLeg: 0.78, rLegZ: 0.28, lKnee: 0.25, rKnee: 0.18, lean: -0.22, twist: 0.50, bob: 0.10 },
      { t: 0.82, hipsY: TAU, lArm: -0.4, rArm: -0.6, lArmZ: -0.65, rArmZ: 0.65, lFore: -0.4, rFore: -0.4, lLeg: -0.3, rLeg: 0.35, lKnee: 0.4, rKnee: 0.3, lean: -0.05, twist: 0.1, bob: 0 },
      { t: 1.0, hipsY: TAU, lean: 0, twist: 0, bob: 0 },
    ],
  },
  gwen_pull_chain: {
    id: 'gwen_pull_chain', char: 'gwen', kind: 'pull_chain', comboIndex: 2, canJumpCancel: true, damage: 6,
    label: 'Silk Whip-Kick',
    duration: 0.46, hitTime: 0.38, cancelAt: 0.62,
    lunge: 15.5, lift: 4.2, range: 4.5, knockback: 16, knockUp: 9.8,
    shake: 0.12, fovKick: 7.2, w: 36, z: 0.72,
    slash: { type: 'arc', radius: 2.35, height: 1.32, tiltX: -0.18, tiltZ: 0.42, sweep: 2.7, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -0.95, rArm: -1.25, lArmZ: -0.55, rArmZ: 0.55, lFore: -0.65, rFore: -0.65, lLeg: -0.55, rLeg: 0.48, lKnee: 0.85, rKnee: 0.45, lean: 0.15, bob: -0.12 },
      // Snappy leaping roundhouse whip off the reel-in
      { t: 0.38, hipsY: Math.PI * 1.15, lArm: -0.35, rArm: -1.65, lArmZ: -1.10, rArmZ: 0.85, lFore: -0.32, rFore: -0.28, lLeg: 0.35, rLeg: -2.02, rLegZ: 0.92, lKnee: 0.22, rKnee: 0.05, lFoot: 0.58, rFoot: 0.70, lean: -0.26, torsoZ: 0.46, bob: 0.24 },
      { t: 0.76, hipsY: TAU, lArm: -1.1, rArm: -0.9, lArmZ: -0.6, rArmZ: 0.6, lFore: -0.4, rFore: -0.4, lLeg: -0.45, rLeg: 0.35, lKnee: 0.55, rKnee: 0.35, lean: 0.04, torsoZ: 0.08, bob: 0.04 },
      { t: 1.0, hipsY: TAU, lean: 0, torsoZ: 0, bob: 0 },
    ],
  },
  gwen_special: {
    id: 'gwen_special', char: 'gwen', kind: 'special', comboIndex: 0, isFinisher: true, damage: 9,
    label: 'Web-Cyclone',
    duration: 0.84, hitTime: 0.42, cancelAt: 0.82, cooldown: 2.2,
    lunge: 7, lift: 6.5, range: 7.2, knockback: 19, knockUp: 11,
    shake: 0.16, fovKick: 10.5, w: 34, z: 0.7,
    slash: { type: 'ring', radius: 5.2, height: 1.2, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.0, rArm: -1.0, lArmZ: 0.45, rArmZ: -0.45, lFore: -1.5, rFore: -1.5, lLeg: -0.8, rLeg: -0.7, lKnee: 1.35, rKnee: 1.3, lean: 0.3, bob: -0.28 },
      { t: 0.28, hipsY: Math.PI * 1.6, lArm: -1.55, rArm: -1.55, lArmZ: -1.42, rArmZ: 1.42, lFore: -0.05, rFore: -0.05, lLeg: -0.5, rLeg: -1.35, rLegZ: 0.95, lKnee: 0.7, rKnee: 0.15, lean: -0.1, bob: 0.32 },
      { t: 0.56, hipsY: TAU * 1.65, lArm: -1.55, rArm: -1.55, lArmZ: -1.46, rArmZ: 1.46, lFore: -0.05, rFore: -0.05, lLeg: -1.35, rLeg: -0.5, lLegZ: -0.95, lKnee: 0.15, rKnee: 0.7, lean: -0.15, bob: 0.35 },
      { t: 0.84, hipsY: TAU * 2.0, lArm: -0.8, rArm: -0.8, lArmZ: -0.8, rArmZ: 0.8, lFore: -0.4, rFore: -0.4, lLeg: -0.4, rLeg: 0.3, lKnee: 0.5, rKnee: 0.4, lean: 0.1, bob: -0.08 },
      { t: 1.0, hipsY: TAU * 2.0, lean: 0, bob: 0 },
    ],
  },

  // =========================================================================
  // SPIDER-MAN NOIR — Hard-boiled 1930s brawler, heavy boxing & brutal grapples
  // =========================================================================
  noir_m1: {
    id: 'noir_m1', char: 'noir', kind: 'melee', comboIndex: 0, damage: 3.5,
    label: 'Hard-Boiled Cross',
    duration: 0.38, hitTime: 0.34, cancelAt: 0.56,
    lunge: 8.5, lift: 0, range: 3.3, knockback: 11.5, knockUp: 2.0,
    shake: 0.09, fovKick: 4, w: 30, z: 0.82,
    slash: { type: 'arc', radius: 1.35, height: 1.35, tiltX: 0.05, tiltZ: 0.12, sweep: 1.3 },
    keys: [
      { t: 0.0, lArm: -0.95, lArmZ: 0.25, lFore: -1.75, rArm: 0.4, rArmZ: 0.35, rFore: -1.6, lLeg: -0.45, rLeg: 0.45, lKnee: 0.4, rKnee: 0.45, lean: 0.2, twist: 0.55, bob: -0.12 },
      { t: 0.33, lArm: -0.95, lArmZ: 0.35, lFore: -1.8, rArm: -1.62, rArmZ: -0.15, rFore: -0.05, lLeg: -0.62, rLeg: 0.62, lKnee: 0.52, rKnee: 0.32, lean: 0.32, twist: -0.85, bob: -0.14 },
      { t: 0.64, lArm: -0.95, lArmZ: 0.3, lFore: -1.7, rArm: -1.45, rArmZ: -0.12, rFore: -0.25, lLeg: -0.45, rLeg: 0.45, lKnee: 0.4, rKnee: 0.28, lean: 0.22, twist: -0.6, bob: -0.08 },
      { t: 1.0, lean: 0.05, twist: 0, bob: 0 },
    ],
  },
  noir_m2: {
    id: 'noir_m2', char: 'noir', kind: 'melee', comboIndex: 1, damage: 4.5,
    label: 'Trenchcoat Hook',
    duration: 0.44, hitTime: 0.38, cancelAt: 0.62,
    lunge: 10.5, lift: 0, range: 3.7, knockback: 14.5, knockUp: 3.5,
    shake: 0.12, fovKick: 5.5, w: 30, z: 0.8,
    slash: { type: 'arc', radius: 1.75, height: 1.3, tiltX: -0.1, tiltZ: -0.2, sweep: 2.2 },
    keys: [
      { t: 0.0, lArm: -0.45, lArmZ: -1.25, lFore: -1.25, rArm: -1.05, rArmZ: -0.28, rFore: -1.75, lLeg: 0.45, rLeg: -0.5, lKnee: 0.55, rKnee: 0.6, lean: 0.3, twist: -0.75, torsoZ: 0.22, bob: -0.22 },
      { t: 0.36, lArm: -1.48, lArmZ: 0.68, lFore: -1.25, rArm: 0.25, rArmZ: 0.42, rFore: -1.5, lLeg: -0.58, rLeg: 0.5, lKnee: 0.48, rKnee: 0.35, lean: 0.22, twist: 0.98, torsoZ: -0.22, bob: -0.14 },
      { t: 0.68, lArm: -1.35, lArmZ: 0.55, lFore: -1.15, rArm: 0.15, rArmZ: 0.35, rFore: -1.3, lLeg: -0.42, rLeg: 0.35, lKnee: 0.35, rKnee: 0.28, lean: 0.15, twist: 0.7, torsoZ: -0.1, bob: -0.08 },
      { t: 1.0, lean: 0, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  noir_m3: {
    id: 'noir_m3', char: 'noir', kind: 'melee', comboIndex: 2, damage: 5.5,
    label: 'Alley Body-Blow',
    duration: 0.46, hitTime: 0.38, cancelAt: 0.64,
    lunge: 11.5, lift: 0, range: 3.8, knockback: 15.5, knockUp: 4.5,
    shake: 0.14, fovKick: 6.2, w: 30, z: 0.80,
    slash: { type: 'arc', radius: 1.75, height: 1.05, tiltX: 0.24, tiltZ: 0.35, sweep: 2.0 },
    keys: [
      { t: 0.0, lArm: -1.1, lArmZ: 0.32, lFore: -1.65, rArm: 0.72, rArmZ: 0.55, rFore: -1.45, lLeg: -0.58, rLeg: 0.55, lKnee: 0.75, rKnee: 0.65, lean: 0.42, twist: 0.72, torsoZ: -0.18, bob: -0.26 },
      // Crushing stepping liver-shot driving upward into the ribs
      { t: 0.38, lArm: 0.48, lArmZ: -0.52, lFore: -1.45, rArm: -1.78, rArmZ: -0.35, rFore: -0.95, lLeg: 0.48, rLeg: -0.78, lKnee: 0.42, rKnee: 0.72, lean: 0.46, twist: -0.96, torsoZ: 0.24, bob: -0.20 },
      { t: 0.72, lArm: 0.25, lArmZ: -0.35, lFore: -1.2, rArm: -1.45, rArmZ: -0.22, rFore: -1.05, lLeg: 0.32, rLeg: -0.52, lKnee: 0.35, rKnee: 0.48, lean: 0.26, twist: -0.55, torsoZ: 0.10, bob: -0.12 },
      { t: 1.0, lean: 0, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  noir_m4: {
    id: 'noir_m4', char: 'noir', kind: 'melee', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7.5,
    label: 'Shadow Haymaker',
    duration: 0.60, hitTime: 0.42, cancelAt: 0.76,
    lunge: 13.8, lift: 3.0, range: 4.3, knockback: 21, knockUp: 9.8,
    shake: 0.19, fovKick: 8.8, w: 28, z: 0.78,
    slash: { type: 'arc', radius: 2.1, height: 1.35, tiltX: 0.42, tiltZ: -0.42, sweep: 2.5 },
    keys: [
      { t: 0.0, lArm: 0.95, lArmZ: -0.95, lFore: -0.85, rArm: -1.35, rArmZ: -0.15, rFore: -1.2, lLeg: 0.65, rLeg: -0.75, lKnee: 0.85, rKnee: 0.9, lean: 0.42, twist: -0.98, torsoZ: 0.32, bob: -0.28 },
      { t: 0.22, lArm: 1.15, lArmZ: -1.05, lFore: -0.75, rArm: -1.4, rArmZ: -0.2, rFore: -1.1, lLeg: 0.7, rLeg: -0.85, lKnee: 0.95, rKnee: 1.0, lean: 0.46, twist: -1.05, torsoZ: 0.35, bob: -0.32 },
      { t: 0.44, lArm: -2.35, lArmZ: 0.55, lFore: -0.35, rArm: 0.75, rArmZ: 0.55, rFore: -1.1, lLeg: -0.8, rLeg: 0.7, lKnee: 0.42, rKnee: 0.28, lean: -0.2, twist: 1.05, torsoZ: -0.28, bob: 0.1 },
      { t: 0.76, lArm: -2.0, lArmZ: 0.38, lFore: -0.5, rArm: 0.5, rArmZ: 0.4, rFore: -0.9, lLeg: -0.55, rLeg: 0.5, lKnee: 0.35, rKnee: 0.25, lean: -0.05, twist: 0.7, torsoZ: -0.12, bob: 0.02 },
      { t: 1.0, lean: 0, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  noir_dash: {
    id: 'noir_dash', char: 'noir', kind: 'dash', comboIndex: 0, damage: 4.5,
    label: 'Shoulder Check',
    duration: 0.46, hitTime: 0.34, cancelAt: 0.58,
    lunge: 15, lift: 0, range: 4.0, knockback: 16, knockUp: 4.2,
    shake: 0.14, fovKick: 6.0, w: 28, z: 0.82,
    slash: { type: 'arc', radius: 1.7, height: 1.25, tiltX: 0.12, tiltZ: -0.15, sweep: 1.8 },
    keys: [
      { t: 0.0, lArm: -0.75, rArm: 0.45, lArmZ: 0.45, rArmZ: 0.52, lFore: -1.65, rFore: -1.45, lLeg: -0.68, rLeg: 0.62, lKnee: 0.92, rKnee: 0.58, lean: 0.48, twist: 0.72, torsoZ: -0.22, bob: -0.26 },
      // Heavy braced brawler shoulder ram
      { t: 0.34, lArm: -0.92, rArm: 0.68, lArmZ: 0.58, rArmZ: 0.65, lFore: -1.78, rFore: -1.35, lLeg: -0.85, rLeg: 0.82, lKnee: 0.82, rKnee: 0.28, lean: 0.56, twist: 0.95, torsoZ: -0.32, bob: -0.24 },
      { t: 0.72, lArm: -0.85, rArm: -0.4, lArmZ: 0.25, rArmZ: 0.35, lFore: -1.45, rFore: -1.25, lLeg: -0.45, rLeg: 0.42, lKnee: 0.52, rKnee: 0.38, lean: 0.26, twist: 0.35, torsoZ: -0.10, bob: -0.10 },
      { t: 1.0, lean: 0.05, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  noir_heavy: {
    id: 'noir_heavy', char: 'noir', kind: 'heavy', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 8,
    label: 'Knuckle Uppercut',
    duration: 0.58, hitTime: 0.42, cancelAt: 0.74,
    lunge: 12.2, lift: 5.2, range: 4.3, knockback: 18, knockUp: 13,
    shake: 0.20, fovKick: 9.0, w: 28, z: 0.78,
    slash: { type: 'cross', radius: 2.35, height: 1.4 },
    keys: [
      { t: 0.0, lArm: -0.95, rArm: 0.95, lArmZ: 0.25, rArmZ: 0.42, lFore: -1.6, rFore: -1.35, lLeg: -0.92, rLeg: -0.58, lKnee: 1.48, rKnee: 1.25, lean: 0.56, twist: 0.75, bob: -0.36 },
      { t: 0.22, lArm: -1.05, rArm: 1.12, lArmZ: 0.32, rArmZ: 0.48, lFore: -1.7, rFore: -1.45, lLeg: -1.0, rLeg: -0.68, lKnee: 1.62, rKnee: 1.38, lean: 0.62, twist: 0.85, bob: -0.42 },
      // Sky-rocketing heavy jaw uppercut
      { t: 0.44, lArm: 0.72, rArm: -2.95, lArmZ: -0.55, rArmZ: 0.14, lFore: -1.05, rFore: -0.22, lLeg: 0.45, rLeg: -0.95, lKnee: 0.25, rKnee: 1.12, lean: -0.28, twist: -0.92, bob: 0.20 },
      { t: 0.78, lArm: 0.42, rArm: -2.55, lArmZ: -0.4, rArmZ: 0.24, lFore: -0.8, rFore: -0.45, lLeg: 0.25, rLeg: -0.48, lKnee: 0.32, rKnee: 0.65, lean: -0.08, twist: -0.48, bob: 0.06 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  noir_air1: {
    id: 'noir_air1', char: 'noir', kind: 'air_combo', comboIndex: 0, damage: 4.5,
    label: 'Pulp Air-Hook',
    duration: 0.38, hitTime: 0.36, cancelAt: 0.58,
    lunge: 9.0, lift: 3.4, range: 3.7, knockback: 10.5, knockUp: 5.5,
    shake: 0.10, fovKick: 4.8, w: 30, z: 0.80,
    slash: { type: 'arc', radius: 1.65, height: 1.25, tiltX: -0.08, tiltZ: -0.24, sweep: 2.0 },
    keys: [
      { t: 0.0, lArm: -0.5, rArm: -1.0, lArmZ: -1.05, rArmZ: -0.2, lFore: -1.35, rFore: -1.65, lLeg: -0.85, rLeg: -0.35, lKnee: 1.35, rKnee: 0.85, lean: 0.28, twist: -0.68 },
      { t: 0.36, lArm: -1.52, rArm: 0.35, lArmZ: 0.65, rArmZ: 0.48, lFore: -1.15, rFore: -1.45, lLeg: -0.95, rLeg: 0.28, lKnee: 1.45, rKnee: 0.52, lean: 0.32, twist: 0.92, bob: 0.10 },
      { t: 0.74, lArm: -1.1, rArm: -0.6, lArmZ: -0.3, rArmZ: 0.4, lFore: -1.0, rFore: -1.1, lLeg: -0.75, rLeg: 0.12, lKnee: 1.12, rKnee: 0.65, lean: 0.24, twist: 0.25 },
      { t: 1.0, lean: 0.2, twist: 0 },
    ],
  },
  noir_air2: {
    id: 'noir_air2', char: 'noir', kind: 'air_combo', comboIndex: 1, damage: 5.5,
    label: 'Brawler Knee-Drive',
    duration: 0.42, hitTime: 0.40, cancelAt: 0.62,
    lunge: 10.5, lift: 3.0, range: 4.0, knockback: 13.5, knockUp: 6.2,
    shake: 0.13, fovKick: 5.8, w: 28, z: 0.78,
    slash: { type: 'arc', radius: 1.85, height: 1.15, tiltX: 0.42, tiltZ: 0.18, sweep: 2.1 },
    keys: [
      { t: 0.0, lArm: -1.2, rArm: -1.2, lArmZ: -0.35, rArmZ: 0.35, lFore: -1.15, rFore: -1.15, lLeg: 0.48, rLeg: -0.45, lKnee: 0.65, rKnee: 0.95, lean: 0.12 },
      { t: 0.40, lArm: 0.55, rArm: 0.45, lArmZ: -0.58, rArmZ: 0.58, lFore: -1.35, rFore: -1.35, lLeg: -1.82, rLeg: 0.55, lKnee: 2.22, rKnee: 0.48, lean: 0.38, twist: 0.32, bob: 0.16 },
      { t: 0.78, lArm: -0.95, rArm: -0.55, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.95, rFore: -0.95, lLeg: -0.85, rLeg: 0.12, lKnee: 1.25, rKnee: 0.62, lean: 0.26, twist: 0 },
      { t: 1.0, lean: 0.22, twist: 0 },
    ],
  },
  noir_air: {
    id: 'noir_air', char: 'noir', kind: 'air', comboIndex: 2, isFinisher: true, damage: 7.5,
    label: 'Rooftop Elbow Drop',
    duration: 0.60, hitTime: 0.44, cancelAt: 0.82,
    lunge: 13, lift: -18, range: 4.8, knockback: 17, knockUp: 6.5,
    shake: 0.2, fovKick: 8.5, w: 26, z: 0.8,
    slash: { type: 'ring', radius: 3.6, height: 0.35 },
    keys: [
      { t: 0.0, lArm: -1.9, lArmZ: -0.6, lFore: -1.85, rArm: -1.2, rArmZ: 0.7, rFore: -1.3, lLeg: -0.8, rLeg: -0.6, lKnee: 1.4, rKnee: 1.2, lean: 0.35, bodyPitch: 0.25, bodyRoll: 0.25 },
      { t: 0.42, lArm: -1.45, lArmZ: 0.35, lFore: -1.95, rArm: 0.5, rArmZ: 0.85, rFore: -1.1, lLeg: 0.45, rLeg: -0.55, lKnee: 0.75, rKnee: 1.15, lean: 0.65, twist: 0.65, bodyPitch: 0.85, bodyRoll: 0.45 },
      { t: 0.74, lArm: -1.15, lArmZ: 0.25, lFore: -1.7, rArm: 0.4, rArmZ: 0.65, rFore: -0.8, lLeg: -1.0, rLeg: 0.55, lKnee: 1.5, rKnee: 0.85, lean: 0.68, twist: 0.4, bob: -0.38, bodyPitch: 0.12, bodyRoll: 0.1 },
      { t: 1.0, lean: 0, twist: 0, bob: 0, bodyPitch: 0, bodyRoll: 0 },
    ],
  },
  noir_pull: {
    id: 'noir_pull', char: 'noir', kind: 'pull', comboIndex: 0, damage: 5,
    label: 'Noir Grapple Yank',
    duration: 0.66, hitTime: 0.42, pullPeak: 0.42, cancelAt: 0.74,
    lunge: -4.2, lift: 0, range: 36, knockback: -25, knockUp: 5.5,
    shake: 0.14, fovKick: 6.5, w: 26, z: 0.84,
    aimHands: 'left',
    slash: { type: 'arc', radius: 1.65, height: 1.25, tiltX: -0.05, tiltZ: 0.25, sweep: 1.8 },
    keys: [
      { t: 0.0, lArm: -0.85, lArmZ: 0.15, lFore: -1.5, rArm: -1.58, rArmZ: 0.05, rFore: -0.08, lLeg: 0.4, rLeg: -0.55, lKnee: 0.45, rKnee: 0.5, lean: 0.2, twist: -0.45, bob: -0.14 },
      { t: 0.34, lArm: -1.48, lArmZ: 0.42, lFore: -0.45, rArm: -1.62, rArmZ: -0.15, rFore: -0.08, lLeg: -0.65, rLeg: 0.6, lLegZ: -0.25, rLegZ: 0.25, lKnee: 0.75, rKnee: 0.55, lean: 0.32, twist: -0.35, bob: -0.22 },
      { t: 0.56, lArm: 0.82, lArmZ: -0.65, lFore: -1.55, rArm: 0.75, rArmZ: 0.45, rFore: -1.45, lLeg: -0.82, rLeg: 0.72, lLegZ: -0.32, rLegZ: 0.32, lKnee: 0.95, rKnee: 0.5, lean: -0.42, twist: 0.88, bob: -0.28 },
      { t: 0.84, lArm: 0.4, lArmZ: -0.4, lFore: -1.1, rArm: 0.35, rArmZ: 0.3, rFore: -1.1, lLeg: -0.4, rLeg: 0.35, lKnee: 0.45, rKnee: 0.3, lean: -0.12, twist: 0.4, bob: -0.12 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  noir_pull_chain: {
    id: 'noir_pull_chain', char: 'noir', kind: 'pull_chain', comboIndex: 2, canJumpCancel: true, damage: 7,
    label: 'Dockside Clothesline',
    duration: 0.52, hitTime: 0.38, cancelAt: 0.68,
    lunge: 15.2, lift: 1.8, range: 4.5, knockback: 21, knockUp: 8.5,
    shake: 0.18, fovKick: 8.2, w: 30, z: 0.78,
    slash: { type: 'cross', radius: 2.4, height: 1.32 },
    keys: [
      { t: 0.0, lArm: -0.85, rArm: 0.85, lArmZ: -1.25, rArmZ: 0.55, lFore: -0.35, rFore: -1.25, lLeg: 0.58, rLeg: -0.65, lKnee: 0.65, rKnee: 0.72, lean: 0.35, twist: -0.92, bob: -0.22 },
      // Heavy full-arm dockside clothesline stepping straight through
      { t: 0.38, lArm: -1.55, rArm: 0.62, lArmZ: 0.85, rArmZ: 0.75, lFore: -0.18, rFore: -1.15, lLeg: -0.82, rLeg: 0.75, lKnee: 0.62, rKnee: 0.30, lean: 0.32, twist: 1.05, torsoZ: -0.24, bob: -0.12 },
      { t: 0.74, lArm: -1.28, rArm: 0.35, lArmZ: 0.55, rArmZ: 0.45, lFore: -0.45, rFore: -0.95, lLeg: -0.48, rLeg: 0.42, lKnee: 0.45, rKnee: 0.32, lean: 0.18, twist: 0.58, torsoZ: -0.08, bob: -0.08 },
      { t: 1.0, lean: 0, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  noir_special: {
    id: 'noir_special', char: 'noir', kind: 'special', comboIndex: 0, isFinisher: true, damage: 9,
    label: 'Shadow Lariat',
    duration: 0.86, hitTime: 0.44, cancelAt: 0.84, cooldown: 2.5,
    lunge: 17, lift: 1.5, range: 6.5, knockback: 24, knockUp: 8.5,
    shake: 0.22, fovKick: 11, w: 30, z: 0.78,
    slash: { type: 'cross', radius: 4.4, height: 1.3 },
    keys: [
      { t: 0.0, lArm: -2.15, lArmZ: 0.38, lFore: -1.75, rArm: 0.65, rArmZ: 0.35, rFore: -1.1, lLeg: -0.65, rLeg: 0.55, lKnee: 0.95, rKnee: 0.8, lean: 0.35, twist: -0.45, bob: -0.25 },
      { t: 0.26, lArm: -1.95, lArmZ: -1.1, lFore: -0.5, rArm: 0.95, rArmZ: 0.85, rFore: -0.8, lLeg: -0.85, rLeg: 0.75, lKnee: 1.15, rKnee: 0.85, lean: 0.48, twist: -0.95, bob: -0.32 },
      { t: 0.48, hipsY: Math.PI * 0.9, lArm: -1.55, rArm: -1.55, lArmZ: -1.35, rArmZ: 1.35, lFore: -0.1, rFore: -0.1, lLeg: -0.6, rLeg: 0.6, lLegZ: -0.35, rLegZ: 0.35, lKnee: 0.45, rKnee: 0.35, lean: 0.25, twist: 0.95, bob: -0.1 },
      { t: 0.78, hipsY: TAU, lArm: -1.2, rArm: -0.8, lArmZ: -0.7, rArmZ: 0.7, lFore: -0.7, rFore: -0.9, lLeg: -0.45, rLeg: 0.4, lKnee: 0.55, rKnee: 0.4, lean: 0.18, twist: 0.3, bob: -0.14 },
      { t: 1.0, hipsY: TAU, lean: 0, twist: 0, bob: 0 },
    ],
  },

  // =========================================================================
  // PETER B. PARKER — Classic veteran Spider-Man: agile web-fu & dropkicks
  // =========================================================================
  peter_m1: {
    id: 'peter_m1', char: 'peter', kind: 'melee', comboIndex: 0, damage: 3,
    label: 'Spider-Snap Jab',
    duration: 0.34, hitTime: 0.31, cancelAt: 0.54,
    lunge: 9.8, lift: 0, range: 3.5, knockback: 9.2, knockUp: 2.6,
    shake: 0.06, fovKick: 3.5, w: 35, z: 0.76,
    slash: { type: 'arc', radius: 1.45, height: 1.28, tiltX: 0.12, tiltZ: -0.26, sweep: 1.65 },
    keys: [
      { t: 0.0, lArm: 0.5, lArmZ: -0.25, lFore: -1.45, rArm: -1.05, rArmZ: -0.25, rFore: -1.6, lLeg: 0.4, rLeg: -0.55, lKnee: 0.45, rKnee: 0.55, lean: 0.18, twist: -0.58, bob: -0.1 },
      { t: 0.30, lArm: -1.65, lArmZ: 0.14, lFore: -0.06, rArm: 0.5, rArmZ: 0.38, rFore: -1.4, lLeg: -0.68, rLeg: 0.55, lKnee: 0.48, rKnee: 0.32, lean: 0.34, twist: 0.85, bob: -0.13 },
      { t: 0.60, lArm: -1.45, lArmZ: 0.16, lFore: -0.22, rArm: 0.35, rArmZ: 0.25, rFore: -1.25, lLeg: -0.48, rLeg: 0.42, lKnee: 0.36, rKnee: 0.26, lean: 0.22, twist: 0.58, bob: -0.07 },
      { t: 1.0, lean: 0.04, twist: 0, bob: 0 },
    ],
  },
  peter_m2: {
    id: 'peter_m2', char: 'peter', kind: 'melee', comboIndex: 1, damage: 4,
    label: 'Queens Backfist',
    duration: 0.38, hitTime: 0.36, cancelAt: 0.56,
    lunge: 10.6, lift: 0.6, range: 3.7, knockback: 11, knockUp: 3.4,
    shake: 0.07, fovKick: 4.4, w: 35, z: 0.74,
    slash: { type: 'arc', radius: 1.72, height: 1.32, tiltX: -0.10, tiltZ: 0.26, sweep: 2.2 },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -0.85, rArm: -1.15, lArmZ: 0.25, rArmZ: -0.45, lFore: -1.45, rFore: -1.35, lLeg: -0.48, rLeg: 0.42, lKnee: 0.52, rKnee: 0.44, lean: 0.20, twist: 0.55, bob: -0.12 },
      // Nimble spinning backfist whip
      { t: 0.36, hipsY: Math.PI * 0.96, lArm: 0.42, rArm: -1.62, lArmZ: -0.58, rArmZ: 0.85, lFore: -1.15, rFore: -0.12, lLeg: 0.42, rLeg: -0.68, lKnee: 0.35, rKnee: 0.62, lean: 0.22, twist: -0.88, torsoZ: 0.16, bob: -0.06 },
      { t: 0.72, hipsY: TAU, lArm: -0.65, rArm: -1.05, lArmZ: -0.42, rArmZ: 0.52, lFore: -0.75, rFore: -0.65, lLeg: -0.35, rLeg: 0.28, lKnee: 0.42, rKnee: 0.38, lean: 0.12, twist: -0.25, torsoZ: 0, bob: -0.06 },
      { t: 1.0, hipsY: TAU, lean: 0, twist: 0, torsoZ: 0, bob: 0 },
    ],
  },
  peter_m3: {
    id: 'peter_m3', char: 'peter', kind: 'melee', comboIndex: 2, damage: 5,
    label: 'Acrobatic Mule Kick',
    duration: 0.46, hitTime: 0.44, cancelAt: 0.66,
    lunge: 11.6, lift: 2.8, range: 4.0, knockback: 13.5, knockUp: 5.2,
    shake: 0.10, fovKick: 5.4, w: 32, z: 0.72,
    slash: { type: 'arc', radius: 1.9, height: 1.25, tiltX: -0.14, tiltZ: 0.32, sweep: 2.4 },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.0, rArm: -1.0, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.9, rFore: -0.9, lLeg: -0.45, rLeg: 0.45, lKnee: 0.65, rKnee: 0.55, lean: 0.25, bob: -0.18 },
      { t: 0.30, hipsY: Math.PI * 0.9, lArm: -2.1, rArm: -0.5, lArmZ: -0.95, rArmZ: 0.95, lFore: -0.35, rFore: -0.9, lLeg: -1.65, rLeg: 0.2, lLegZ: -0.85, lKnee: 0.15, rKnee: 0.35, lean: -0.22, torsoZ: -0.42, bob: 0.14 },
      { t: 0.48, hipsY: Math.PI * 1.48, lArm: -1.6, rArm: 0.3, lArmZ: -1.15, rArmZ: 1.15, lFore: -0.25, rFore: -0.6, lLeg: -1.9, rLeg: 0.35, lLegZ: -1.05, lKnee: 0.05, rKnee: 0.2, lean: -0.28, torsoZ: -0.48, bob: 0.18 },
      { t: 0.78, hipsY: TAU, lArm: -0.6, rArm: -0.6, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.7, rFore: -0.7, lLeg: -0.4, rLeg: 0.3, lKnee: 0.5, rKnee: 0.4, lean: 0.15, torsoZ: -0.08, bob: -0.1 },
      { t: 1.0, hipsY: TAU, lean: 0, torsoZ: 0, bob: 0 },
    ],
  },
  peter_m4: {
    id: 'peter_m4', char: 'peter', kind: 'melee', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7,
    label: 'Web-Sling Uppercut',
    duration: 0.56, hitTime: 0.38, cancelAt: 0.72,
    lunge: 13.0, lift: 6.4, range: 4.3, knockback: 16, knockUp: 12.5,
    shake: 0.15, fovKick: 7.8, w: 33, z: 0.72,
    slash: { type: 'arc', radius: 1.98, height: 1.42, tiltX: Math.PI * 0.44, tiltZ: -0.2, sweep: 2.3, dual: true },
    keys: [
      { t: 0.0, lArm: 0.92, lArmZ: -0.28, lFore: -1.25, rArm: -0.85, rArmZ: 0.35, rFore: -1.35, lLeg: -0.88, rLeg: -0.55, lKnee: 1.4, rKnee: 1.2, lean: 0.55, twist: -0.7, bob: -0.34 },
      { t: 0.36, lArm: -2.95, lArmZ: -0.16, lFore: -0.14, rArm: 0.65, rArmZ: 0.6, rFore: -0.95, lLeg: -1.1, rLeg: 0.42, lKnee: 1.32, rKnee: 0.22, lean: -0.28, twist: 0.82, bob: 0.24 },
      { t: 0.68, lArm: -2.7, lArmZ: -0.26, lFore: -0.35, rArm: 0.42, rArmZ: 0.42, rFore: -0.65, lLeg: -0.52, rLeg: 0.22, lKnee: 0.72, rKnee: 0.32, lean: -0.1, twist: 0.45, bob: 0.1 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  peter_dash: {
    id: 'peter_dash', char: 'peter', kind: 'dash', comboIndex: 0, damage: 4,
    label: 'Web-Slide Tackle',
    duration: 0.44, hitTime: 0.34, cancelAt: 0.56,
    lunge: 15.8, lift: 0.8, range: 4.2, knockback: 12.5, knockUp: 5.5,
    shake: 0.09, fovKick: 5.6, w: 32, z: 0.74,
    slash: { type: 'arc', radius: 1.85, height: 0.58, tiltX: -0.12, tiltZ: -0.15, sweep: 2.1, dual: true },
    keys: [
      { t: 0.0, lArm: -0.95, rArm: 0.45, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.75, rFore: -0.75, lLeg: -0.82, rLeg: 0.4, lKnee: 1.2, rKnee: 0.65, lean: 0.24, bob: -0.24 },
      { t: 0.34, lArm: 0.72, rArm: -0.85, lArmZ: -0.58, rArmZ: 0.68, lFore: -0.25, rFore: -0.45, lLeg: -1.1, rLeg: -1.52, lKnee: 2.15, rKnee: 0.08, rFoot: -0.2, lean: -0.32, twist: 0.30, bob: -0.52, bodyPitch: -0.26 },
      { t: 0.70, lArm: -1.1, rArm: -0.7, lArmZ: -0.42, rArmZ: 0.48, lFore: -0.65, rFore: -0.75, lLeg: -0.72, rLeg: 0.32, lKnee: 1.05, rKnee: 0.48, lean: 0.22, twist: 0, bob: -0.18, bodyPitch: 0 },
      { t: 1.0, lean: 0.04, bob: 0, bodyPitch: 0 },
    ],
  },
  peter_heavy: {
    id: 'peter_heavy', char: 'peter', kind: 'heavy', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7,
    label: 'Twin-Boot Dropkick',
    duration: 0.56, hitTime: 0.38, cancelAt: 0.70,
    lunge: 14.5, lift: 4.5, range: 4.7, knockback: 20, knockUp: 8.5,
    shake: 0.16, fovKick: 8.5, w: 32, z: 0.72,
    slash: { type: 'cross', radius: 2.5, height: 1.15, dual: true },
    keys: [
      { t: 0.0, lArm: -1.2, rArm: -1.2, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.95, rFore: -0.95, lLeg: -0.95, rLeg: -0.85, lKnee: 1.52, rKnee: 1.45, lean: 0.32, bob: -0.22 },
      // Iconic horizontal two-foot Spider-Man flying dropkick!
      { t: 0.38, lArm: 0.55, rArm: 0.55, lArmZ: -1.15, rArmZ: 1.15, lFore: -0.32, rFore: -0.32, lLeg: -1.78, rLeg: -1.72, lLegZ: -0.12, rLegZ: 0.12, lKnee: 0.06, rKnee: 0.06, lFoot: -0.22, rFoot: -0.22, lean: -0.48, bodyPitch: -0.62, bob: 0.24 },
      { t: 0.76, lArm: -1.2, rArm: -0.8, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.55, rFore: -0.65, lLeg: -0.85, rLeg: 0.35, lKnee: 1.28, rKnee: 0.62, lean: 0.38, bodyPitch: 0.05, bob: -0.16 },
      { t: 1.0, lean: 0.05, bodyPitch: 0, bob: 0 },
    ],
  },
  peter_air1: {
    id: 'peter_air1', char: 'peter', kind: 'air_combo', comboIndex: 0, damage: 4,
    label: 'Spider Air-Snap',
    duration: 0.35, hitTime: 0.34, cancelAt: 0.54,
    lunge: 10.0, lift: 3.8, range: 3.9, knockback: 9, knockUp: 6.2,
    shake: 0.07, fovKick: 4.5, w: 35, z: 0.74,
    slash: { type: 'arc', radius: 1.75, height: 1.25, tiltX: 0.25, tiltZ: -0.35, sweep: 2.0 },
    keys: [
      { t: 0.0, lArm: -1.25, rArm: -0.75, lArmZ: -0.4, rArmZ: 0.55, lFore: -0.85, rFore: -0.95, lLeg: -1.1, rLeg: 0.4, lKnee: 1.55, rKnee: 0.45, lean: 0.15 },
      { t: 0.34, lArm: -1.65, rArm: 0.45, lArmZ: 0.15, rArmZ: 0.85, lFore: -0.08, rFore: -1.15, lLeg: -1.55, rLeg: 0.52, lKnee: 0.15, rKnee: 0.48, lFoot: 0.42, lean: -0.12, twist: 0.72, bob: 0.12 },
      { t: 0.72, lArm: -1.25, rArm: -0.75, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.45, rFore: -0.6, lLeg: -0.92, rLeg: 0.32, lKnee: 1.22, rKnee: 0.48, lean: 0.16, twist: 0.15, bob: 0.04 },
      { t: 1.0, lean: 0.12, twist: 0, bob: 0 },
    ],
  },
  peter_air2: {
    id: 'peter_air2', char: 'peter', kind: 'air_combo', comboIndex: 1, damage: 5,
    label: 'Web-Whip Kick',
    duration: 0.42, hitTime: 0.40, cancelAt: 0.62,
    lunge: 11.0, lift: 3.2, range: 4.2, knockback: 12, knockUp: 6.5,
    shake: 0.10, fovKick: 5.5, w: 33, z: 0.72,
    slash: { type: 'arc', radius: 2.0, height: 1.28, tiltX: -0.18, tiltZ: 0.42, sweep: 2.5, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.1, rArm: -1.0, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.8, rFore: -0.8, lLeg: -0.85, rLeg: 0.35, lKnee: 1.25, rKnee: 0.45, lean: 0.18 },
      { t: 0.40, hipsY: Math.PI * 1.15, lArm: -1.55, rArm: 0.25, lArmZ: -1.05, rArmZ: 0.95, lFore: -0.3, rFore: -0.65, lLeg: -1.92, rLeg: 0.42, lLegZ: -0.95, lKnee: 0.06, rKnee: 0.32, lFoot: 0.50, lean: -0.26, torsoZ: -0.44, bob: 0.18 },
      { t: 0.78, hipsY: TAU, lArm: -1.25, rArm: -0.78, lArmZ: -0.45, rArmZ: 0.55, lFore: -0.45, rFore: -0.55, lLeg: -0.75, rLeg: 0.25, lKnee: 1.05, rKnee: 0.42, lean: 0.16, torsoZ: 0 },
      { t: 1.0, hipsY: TAU, lean: 0.14, torsoZ: 0 },
    ],
  },
  peter_air: {
    id: 'peter_air', char: 'peter', kind: 'air', comboIndex: 2, isFinisher: true, damage: 7,
    label: 'Spider-Drop Kick',
    duration: 0.56, hitTime: 0.42, cancelAt: 0.78,
    lunge: 15.5, lift: -15.5, range: 4.8, knockback: 16.5, knockUp: 7.5,
    shake: 0.16, fovKick: 8, w: 30, z: 0.72,
    slash: { type: 'ring', radius: 3.5, height: 0.45, dual: true },
    keys: [
      { t: 0.0, lArm: -2.1, rArm: -2.1, lArmZ: -0.55, rArmZ: 0.55, lFore: -1.2, rFore: -1.2, lLeg: -1.35, rLeg: -1.25, lKnee: 1.9, rKnee: 1.8, lean: 0.35, bodyPitch: -0.25 },
      { t: 0.38, lArm: 0.45, rArm: 0.45, lArmZ: -1.15, rArmZ: 1.15, lFore: -0.35, rFore: -0.35, lLeg: -1.72, rLeg: -1.65, lLegZ: -0.12, rLegZ: 0.12, lKnee: 0.08, rKnee: 0.08, lean: -0.45, bodyPitch: -0.55 },
      { t: 0.74, lArm: -1.2, rArm: -0.6, lArmZ: -0.45, rArmZ: 0.75, lFore: -0.3, rFore: -0.7, lLeg: -0.95, rLeg: 0.5, lKnee: 1.45, rKnee: 0.85, lean: 0.65, bob: -0.34, bodyPitch: 0.08 },
      { t: 1.0, lean: 0.05, bob: 0, bodyPitch: 0 },
    ],
  },
  peter_pull: {
    id: 'peter_pull', char: 'peter', kind: 'pull', comboIndex: 0, damage: 5,
    label: 'Classic Web-Yank',
    duration: 0.62, hitTime: 0.40, pullPeak: 0.40, cancelAt: 0.70,
    lunge: -3.4, lift: 0.8, range: 40, knockback: -23.5, knockUp: 7.0,
    shake: 0.11, fovKick: 6.2, w: 32, z: 0.76,
    aimHands: 'both',
    slash: { type: 'arc', radius: 1.8, height: 1.25, tiltX: 0.12, tiltZ: 0.0, sweep: 2.1, dual: true },
    keys: [
      { t: 0.0, lArm: -1.58, rArm: -1.58, lArmZ: -0.22, rArmZ: 0.22, lFore: -0.08, rFore: -0.08, lLeg: -0.55, rLeg: 0.48, lKnee: 0.58, rKnee: 0.42, lean: 0.24, bob: -0.12 },
      { t: 0.30, lArm: -1.62, rArm: -1.62, lArmZ: -0.16, rArmZ: 0.16, lFore: -0.04, rFore: -0.04, lLeg: -0.68, rLeg: 0.58, lKnee: 0.68, rKnee: 0.45, lean: 0.3, bob: -0.16 },
      { t: 0.52, lArm: 0.72, rArm: 0.72, lArmZ: -0.85, rArmZ: 0.85, lFore: -1.5, rFore: -1.5, lLeg: -0.82, rLeg: 0.68, lKnee: 0.92, rKnee: 0.55, lean: -0.38, bob: -0.22 },
      { t: 0.80, lArm: 0.35, rArm: 0.35, lArmZ: -0.5, rArmZ: 0.5, lFore: -1.05, rFore: -1.05, lLeg: -0.38, rLeg: 0.32, lKnee: 0.48, rKnee: 0.32, lean: -0.1, bob: -0.1 },
      { t: 1.0, lean: 0, bob: 0 },
    ],
  },
  peter_pull_chain: {
    id: 'peter_pull_chain', char: 'peter', kind: 'pull_chain', comboIndex: 2, canJumpCancel: true, damage: 6.5,
    label: 'Thwip-Zip Kick',
    duration: 0.48, hitTime: 0.36, cancelAt: 0.64,
    lunge: 16.0, lift: 4.4, range: 4.5, knockback: 17.5, knockUp: 9.2,
    shake: 0.14, fovKick: 7.5, w: 34, z: 0.72,
    slash: { type: 'cross', radius: 2.3, height: 1.25, dual: true },
    keys: [
      { t: 0.0, lArm: -1.75, rArm: -1.75, lArmZ: -0.25, rArmZ: 0.25, lFore: -0.18, rFore: -0.18, lLeg: -0.95, rLeg: -0.75, lKnee: 1.48, rKnee: 1.25, lean: 0.32, bob: -0.12 },
      // Classic zip-in double-boot vault kick!
      { t: 0.36, lArm: 0.62, rArm: 0.62, lArmZ: -0.95, rArmZ: 0.95, lFore: -0.45, rFore: -0.45, lLeg: -1.75, rLeg: -1.55, lLegZ: -0.16, rLegZ: 0.16, lKnee: 0.08, rKnee: 0.25, lFoot: -0.18, rFoot: -0.18, lean: -0.38, bodyPitch: -0.42, bob: 0.24 },
      { t: 0.74, lArm: -1.15, rArm: -0.75, lArmZ: -0.48, rArmZ: 0.58, lFore: -0.5, rFore: -0.6, lLeg: -0.82, rLeg: 0.32, lKnee: 1.15, rKnee: 0.52, lean: 0.22, bodyPitch: 0, bob: 0.04 },
      { t: 1.0, lean: 0, bodyPitch: 0, bob: 0 },
    ],
  },
  peter_special: {
    id: 'peter_special', char: 'peter', kind: 'special', comboIndex: 0, isFinisher: true, damage: 9,
    label: 'Web Blossom',
    duration: 0.84, hitTime: 0.42, cancelAt: 0.82, cooldown: 2.3,
    lunge: 6, lift: 5.5, range: 7.6, knockback: 21, knockUp: 10.5,
    shake: 0.2, fovKick: 11.5, w: 32, z: 0.7,
    slash: { type: 'sphere', radius: 5.0, height: 1.25, dual: true },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.1, rArm: -1.1, lArmZ: 0.5, rArmZ: -0.5, lFore: -1.65, rFore: -1.65, lLeg: -0.95, rLeg: -0.85, lKnee: 1.48, rKnee: 1.4, lean: 0.52, bob: -0.32 },
      { t: 0.28, hipsY: Math.PI * 1.4, lArm: -1.55, rArm: -1.55, lArmZ: -1.42, rArmZ: 1.42, lFore: -0.06, rFore: -0.06, lLeg: -1.05, rLeg: -0.65, lLegZ: -0.35, rLegZ: 0.35, lKnee: 1.55, rKnee: 1.25, lean: 0.12, bob: 0.3 },
      { t: 0.56, hipsY: TAU * 1.5, lArm: -1.58, rArm: -1.58, lArmZ: -1.48, rArmZ: 1.48, lFore: -0.05, rFore: -0.05, lLeg: -0.75, rLeg: -1.1, lLegZ: -0.4, rLegZ: 0.4, lKnee: 1.35, rKnee: 1.6, lean: -0.1, bob: 0.34 },
      { t: 0.84, hipsY: TAU * 2.0, lArm: -1.05, rArm: -1.05, lArmZ: -0.95, rArmZ: 0.95, lFore: -0.35, rFore: -0.35, lLeg: -0.45, rLeg: 0.3, lKnee: 0.6, rKnee: 0.4, lean: 0.12, bob: -0.08 },
      { t: 1.0, hipsY: TAU * 2.0, lean: 0, bob: 0 },
    ],
  },

  // =========================================================================
  // INCENDIO (Fallback procedural hero) — Blazing ember gauntlet strikes
  // =========================================================================
  incendio_m1: {
    id: 'incendio_m1', char: 'incendio', kind: 'melee', comboIndex: 0, damage: 3,
    label: 'Ember Palm',
    duration: 0.35, hitTime: 0.32, cancelAt: 0.54,
    lunge: 9.5, lift: 0, range: 3.5, knockback: 10, knockUp: 2.5,
    shake: 0.07, fovKick: 4, w: 34, z: 0.78,
    slash: { type: 'arc', radius: 1.45, height: 1.25, tiltX: 0.1, tiltZ: -0.18, sweep: 1.6 },
    keys: [
      { t: 0.0, lArm: 0.6, lArmZ: -0.3, lFore: -1.35, rArm: -1.0, rArmZ: -0.3, rFore: -1.5, lLeg: 0.4, rLeg: -0.5, lKnee: 0.45, rKnee: 0.55, lean: 0.2, twist: -0.6, bob: -0.1 },
      { t: 0.32, lArm: -1.6, lArmZ: 0.1, lFore: -0.05, rArm: 0.45, rArmZ: 0.4, rFore: -1.3, lLeg: -0.65, rLeg: 0.55, lKnee: 0.45, rKnee: 0.3, lean: 0.34, twist: 0.85, bob: -0.14 },
      { t: 0.62, lArm: -1.4, lArmZ: 0.12, lFore: -0.2, rArm: 0.3, rArmZ: 0.25, rFore: -1.1, lLeg: -0.45, rLeg: 0.4, lKnee: 0.35, rKnee: 0.25, lean: 0.2, twist: 0.55, bob: -0.08 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  incendio_m2: {
    id: 'incendio_m2', char: 'incendio', kind: 'melee', comboIndex: 1, damage: 4,
    label: 'Flame Sweep',
    duration: 0.42, hitTime: 0.38, cancelAt: 0.60,
    lunge: 11, lift: 1.2, range: 3.9, knockback: 13, knockUp: 4,
    shake: 0.1, fovKick: 5.5, w: 32, z: 0.76,
    slash: { type: 'arc', radius: 1.85, height: 1.28, tiltX: -0.05, tiltZ: 0.2, sweep: 2.3 },
    keys: [
      { t: 0.0, rArm: 0.65, rArmZ: 1.1, rFore: -0.9, lArm: -1.1, lArmZ: 0.3, lFore: -1.5, lLeg: -0.45, rLeg: 0.45, lKnee: 0.5, rKnee: 0.5, lean: 0.2, twist: 0.75, bob: -0.14 },
      { t: 0.38, rArm: -1.55, rArmZ: -0.65, rFore: -0.25, lArm: 0.55, lArmZ: -0.75, lFore: -1.2, lLeg: 0.45, rLeg: -0.65, lKnee: 0.35, rKnee: 0.55, lean: 0.25, twist: -0.92, bob: -0.12 },
      { t: 0.70, rArm: -1.35, rArmZ: -0.45, rFore: -0.45, lArm: 0.3, lArmZ: -0.45, lFore: -0.9, lLeg: 0.3, rLeg: -0.45, lKnee: 0.25, rKnee: 0.4, lean: 0.12, twist: -0.55, bob: -0.06 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  incendio_m3: {
    id: 'incendio_m3', char: 'incendio', kind: 'melee', comboIndex: 2, damage: 5,
    label: 'Cinder Spin-Kick',
    duration: 0.46, hitTime: 0.44, cancelAt: 0.66,
    lunge: 11.5, lift: 2.5, range: 4.0, knockback: 14, knockUp: 5,
    shake: 0.11, fovKick: 5.8, w: 32, z: 0.74,
    slash: { type: 'arc', radius: 1.9, height: 1.2, tiltX: 0.1, tiltZ: -0.22, sweep: 2.4 },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -0.95, rArm: -0.95, lArmZ: -0.45, rArmZ: 0.45, lFore: -1.0, rFore: -1.0, lLeg: -0.4, rLeg: 0.4, lKnee: 0.55, rKnee: 0.5, lean: 0.2, bob: -0.15 },
      { t: 0.44, hipsY: Math.PI * 1.35, lArm: 0.25, rArm: -0.85, lArmZ: -1.15, rArmZ: 1.05, lFore: -0.4, rFore: -0.55, lLeg: 0.2, rLeg: -1.82, rLegZ: 1.05, lKnee: 0.18, rKnee: 0.06, lean: -0.22, torsoZ: 0.45, bob: 0.14 },
      { t: 0.80, hipsY: TAU, lArm: -0.6, rArm: -0.6, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.7, rFore: -0.7, lLeg: -0.35, rLeg: 0.25, lKnee: 0.45, rKnee: 0.35, lean: 0.12, torsoZ: 0, bob: -0.08 },
      { t: 1.0, hipsY: TAU, lean: 0, torsoZ: 0, bob: 0 },
    ],
  },
  incendio_m4: {
    id: 'incendio_m4', char: 'incendio', kind: 'melee', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7,
    label: 'Inferno Uppercut',
    duration: 0.56, hitTime: 0.38, cancelAt: 0.72,
    lunge: 12.8, lift: 5.8, range: 4.3, knockback: 16.5, knockUp: 12,
    shake: 0.15, fovKick: 7.8, w: 32, z: 0.72,
    slash: { type: 'arc', radius: 1.98, height: 1.4, tiltX: Math.PI * 0.45, tiltZ: -0.15, sweep: 2.3 },
    keys: [
      { t: 0.0, lArm: 0.9, lArmZ: -0.25, lFore: -1.25, rArm: -0.8, rArmZ: 0.35, rFore: -1.3, lLeg: -0.85, rLeg: -0.55, lKnee: 1.35, rKnee: 1.15, lean: 0.52, twist: -0.65, bob: -0.32 },
      { t: 0.36, lArm: -2.9, lArmZ: -0.18, lFore: -0.15, rArm: 0.65, rArmZ: 0.55, rFore: -0.9, lLeg: -1.05, rLeg: 0.4, lKnee: 1.25, rKnee: 0.25, lean: -0.26, twist: 0.8, bob: 0.22 },
      { t: 0.68, lArm: -2.65, lArmZ: -0.25, lFore: -0.35, rArm: 0.4, rArmZ: 0.4, rFore: -0.6, lLeg: -0.5, rLeg: 0.2, lKnee: 0.7, rKnee: 0.3, lean: -0.08, twist: 0.45, bob: 0.08 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  incendio_dash: {
    id: 'incendio_dash', char: 'incendio', kind: 'dash', comboIndex: 0, damage: 4,
    label: 'Blaze Lunge',
    duration: 0.42, hitTime: 0.34, cancelAt: 0.56,
    lunge: 15.5, lift: 0.5, range: 4.1, knockback: 13.5, knockUp: 4.5,
    shake: 0.10, fovKick: 5.6, w: 32, z: 0.76,
    slash: { type: 'arc', radius: 1.75, height: 1.22, tiltX: 0.08, tiltZ: -0.18, sweep: 1.9 },
    keys: [
      { t: 0.0, lArm: 0.75, rArm: -0.95, lArmZ: -0.35, rArmZ: 0.35, lFore: -1.35, rFore: -1.25, lLeg: -0.65, rLeg: 0.55, lKnee: 0.85, rKnee: 0.55, lean: 0.35, twist: -0.62, bob: -0.18 },
      { t: 0.34, lArm: -1.72, rArm: 0.62, lArmZ: 0.12, rArmZ: 0.55, lFore: -0.05, rFore: -1.15, lLeg: -0.82, rLeg: 0.75, lKnee: 0.65, rKnee: 0.25, lean: 0.46, twist: 0.92, bob: -0.16 },
      { t: 0.72, lArm: -1.35, rArm: 0.25, lArmZ: 0.1, rArmZ: 0.35, lFore: -0.35, rFore: -0.9, lLeg: -0.45, rLeg: 0.4, lKnee: 0.42, rKnee: 0.3, lean: 0.2, twist: 0.4, bob: -0.08 },
      { t: 1.0, lean: 0, twist: 0, bob: 0 },
    ],
  },
  incendio_heavy: {
    id: 'incendio_heavy', char: 'incendio', kind: 'heavy', comboIndex: 3, isFinisher: true, canJumpCancel: true, damage: 7,
    label: 'Scorch Wheel-Kick',
    duration: 0.56, hitTime: 0.42, cancelAt: 0.72,
    lunge: 13.5, lift: 3.5, range: 4.6, knockback: 18.5, knockUp: 9.5,
    shake: 0.16, fovKick: 8.2, w: 30, z: 0.72,
    slash: { type: 'cross', radius: 2.5, height: 1.25 },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.1, rArm: -1.1, lArmZ: -0.5, rArmZ: 0.5, lFore: -0.8, rFore: -0.8, lLeg: -0.65, rLeg: 0.45, lKnee: 0.95, rKnee: 0.55, lean: 0.28, bob: -0.22 },
      { t: 0.42, hipsY: Math.PI * 1.35, lArm: -0.55, rArm: -1.45, lArmZ: -1.15, rArmZ: 1.15, lFore: -0.35, rFore: -0.35, lLeg: 0.25, rLeg: -1.95, rLegZ: 1.05, lKnee: 0.18, rKnee: 0.06, lean: -0.28, torsoZ: 0.52, bob: 0.20 },
      { t: 0.78, hipsY: TAU, lArm: -0.9, rArm: -0.7, lArmZ: -0.55, rArmZ: 0.55, lFore: -0.6, rFore: -0.6, lLeg: -0.45, rLeg: 0.3, lKnee: 0.6, rKnee: 0.4, lean: 0.12, torsoZ: 0, bob: -0.08 },
      { t: 1.0, hipsY: TAU, lean: 0, torsoZ: 0, bob: 0 },
    ],
  },
  incendio_air1: {
    id: 'incendio_air1', char: 'incendio', kind: 'air_combo', comboIndex: 0, damage: 4,
    label: 'Ember Air-Strike',
    duration: 0.36, hitTime: 0.34, cancelAt: 0.56,
    lunge: 9.8, lift: 3.6, range: 3.8, knockback: 9.5, knockUp: 6.0,
    shake: 0.08, fovKick: 4.5, w: 34, z: 0.74,
    slash: { type: 'arc', radius: 1.7, height: 1.25, tiltX: 0.2, tiltZ: -0.22, sweep: 1.9 },
    keys: [
      { t: 0.0, lArm: 0.45, rArm: -1.1, lArmZ: -0.35, rArmZ: 0.45, lFore: -1.2, rFore: -1.1, lLeg: -0.8, rLeg: 0.35, lKnee: 1.2, rKnee: 0.45, lean: 0.16, twist: -0.55 },
      { t: 0.34, lArm: -1.65, rArm: 0.45, lArmZ: 0.15, rArmZ: 0.65, lFore: -0.06, rFore: -1.1, lLeg: -1.35, rLeg: 0.45, lKnee: 1.55, rKnee: 0.4, lean: 0.25, twist: 0.82, bob: 0.12 },
      { t: 0.74, lArm: -1.2, rArm: -0.8, lArmZ: -0.45, rArmZ: 0.5, lFore: -0.45, rFore: -0.55, lLeg: -0.75, rLeg: 0.28, lKnee: 1.05, rKnee: 0.42, lean: 0.12, twist: 0.15 },
      { t: 1.0, lean: 0.1, twist: 0 },
    ],
  },
  incendio_air2: {
    id: 'incendio_air2', char: 'incendio', kind: 'air_combo', comboIndex: 1, damage: 5,
    label: 'Flare Spin-Kick',
    duration: 0.42, hitTime: 0.40, cancelAt: 0.62,
    lunge: 10.8, lift: 3.0, range: 4.1, knockback: 12, knockUp: 6.2,
    shake: 0.10, fovKick: 5.5, w: 32, z: 0.72,
    slash: { type: 'arc', radius: 1.95, height: 1.22, tiltX: -0.1, tiltZ: 0.32, sweep: 2.4 },
    keys: [
      { t: 0.0, hipsY: 0, lArm: -1.0, rArm: -1.0, lArmZ: -0.45, rArmZ: 0.45, lFore: -0.8, rFore: -0.8, lLeg: -0.75, rLeg: 0.3, lKnee: 1.1, rKnee: 0.45, lean: 0.16 },
      { t: 0.40, hipsY: Math.PI * 1.15, lArm: -0.4, rArm: -1.45, lArmZ: -1.1, rArmZ: 0.95, lFore: -0.4, rFore: -0.4, lLeg: 0.22, rLeg: -1.85, rLegZ: 0.9, lKnee: 0.28, rKnee: 0.06, lean: -0.22, torsoZ: 0.42, bob: 0.16 },
      { t: 0.78, hipsY: TAU, lArm: -1.15, rArm: -0.85, lArmZ: -0.48, rArmZ: 0.52, lFore: -0.45, rFore: -0.5, lLeg: -0.65, rLeg: 0.22, lKnee: 0.92, rKnee: 0.4, lean: 0.12, torsoZ: 0 },
      { t: 1.0, hipsY: TAU, lean: 0.1, torsoZ: 0 },
    ],
  },
  incendio_air: {
    id: 'incendio_air', char: 'incendio', kind: 'air', comboIndex: 2, isFinisher: true, damage: 7,
    label: 'Meteor Slam',
    duration: 0.58, hitTime: 0.42, cancelAt: 0.8,
    lunge: 14, lift: -17, range: 4.8, knockback: 16, knockUp: 7.5,
    shake: 0.17, fovKick: 8, w: 28, z: 0.72,
    slash: { type: 'ring', radius: 3.6, height: 0.35 },
    keys: [
      { t: 0.0, lArm: -2.6, rArm: -2.6, lArmZ: -0.3, rArmZ: 0.3, lFore: -0.9, rFore: -0.9, lLeg: -1.1, rLeg: -0.9, lKnee: 1.6, rKnee: 1.4, lean: 0.4, bodyPitch: -0.3 },
      { t: 0.40, lArm: -1.75, rArm: -1.75, lArmZ: 0.15, rArmZ: -0.15, lFore: -0.2, rFore: -0.2, lLeg: 0.4, rLeg: -0.7, lKnee: 0.4, rKnee: 1.2, lean: 0.65, bodyPitch: 0.75 },
      { t: 0.72, lArm: -1.25, rArm: -1.25, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.4, rFore: -0.4, lLeg: -0.95, rLeg: 0.5, lKnee: 1.45, rKnee: 0.85, lean: 0.72, bob: -0.36, bodyPitch: 0.1 },
      { t: 1.0, lean: 0.08, bob: 0, bodyPitch: 0 },
    ],
  },
  incendio_pull: {
    id: 'incendio_pull', char: 'incendio', kind: 'pull', comboIndex: 0, damage: 5,
    label: 'Ember Tether Yank',
    duration: 0.64, hitTime: 0.40, pullPeak: 0.40, cancelAt: 0.72,
    lunge: -3.5, lift: 0, range: 38, knockback: -22, knockUp: 6.5,
    shake: 0.11, fovKick: 6, w: 30, z: 0.78,
    aimHands: 'both',
    slash: { type: 'arc', radius: 1.75, height: 1.2, tiltX: 0.1, tiltZ: 0, sweep: 2.0 },
    keys: [
      { t: 0.0, lArm: -1.55, rArm: -1.55, lArmZ: -0.2, rArmZ: 0.2, lFore: -0.12, rFore: -0.12, lLeg: -0.5, rLeg: 0.45, lKnee: 0.55, rKnee: 0.4, lean: 0.25, bob: -0.12 },
      { t: 0.32, lArm: -1.62, rArm: -1.62, lArmZ: -0.15, rArmZ: 0.15, lFore: -0.05, rFore: -0.05, lLeg: -0.65, rLeg: 0.55, lKnee: 0.65, rKnee: 0.45, lean: 0.3, bob: -0.16 },
      { t: 0.54, lArm: 0.65, rArm: 0.65, lArmZ: -0.82, rArmZ: 0.82, lFore: -1.45, rFore: -1.45, lLeg: -0.78, rLeg: 0.65, lKnee: 0.9, rKnee: 0.55, lean: -0.35, bob: -0.24 },
      { t: 0.82, lArm: 0.3, rArm: 0.3, lArmZ: -0.45, rArmZ: 0.45, lFore: -1.0, rFore: -1.0, lLeg: -0.35, rLeg: 0.3, lKnee: 0.45, rKnee: 0.3, lean: -0.1, bob: -0.1 },
      { t: 1.0, lean: 0, bob: 0 },
    ],
  },
  incendio_pull_chain: {
    id: 'incendio_pull_chain', char: 'incendio', kind: 'pull_chain', comboIndex: 2, canJumpCancel: true, damage: 6.5,
    label: 'Tether Flare-Burst',
    duration: 0.50, hitTime: 0.36, cancelAt: 0.66,
    lunge: 15.5, lift: 3.2, range: 4.5, knockback: 18, knockUp: 8.5,
    shake: 0.15, fovKick: 7.5, w: 32, z: 0.74,
    slash: { type: 'cross', radius: 2.4, height: 1.28 },
    keys: [
      { t: 0.0, lArm: 0.75, rArm: 0.75, lArmZ: -0.5, rArmZ: 0.5, lFore: -1.5, rFore: -1.5, lLeg: -0.75, rLeg: 0.52, lKnee: 1.15, rKnee: 0.55, lean: 0.35, bob: -0.22 },
      { t: 0.36, lArm: -1.72, rArm: -1.72, lArmZ: -0.25, rArmZ: 0.25, lFore: -0.05, rFore: -0.05, lLeg: -0.82, rLeg: 0.72, lKnee: 0.55, rKnee: 0.22, lean: 0.42, bob: 0.10 },
      { t: 0.74, lArm: -1.35, rArm: -1.35, lArmZ: -0.42, rArmZ: 0.42, lFore: -0.4, rFore: -0.4, lLeg: -0.48, rLeg: 0.38, lKnee: 0.45, rKnee: 0.32, lean: 0.16, bob: -0.06 },
      { t: 1.0, lean: 0, bob: 0 },
    ],
  },
  incendio_special: {
    id: 'incendio_special', char: 'incendio', kind: 'special', comboIndex: 0, isFinisher: true, damage: 9,
    label: 'Solar Nova',
    duration: 0.82, hitTime: 0.42, cancelAt: 0.82, cooldown: 2.4,
    lunge: 6, lift: 4, range: 7.5, knockback: 22, knockUp: 10,
    shake: 0.2, fovKick: 11.5, w: 30, z: 0.72,
    slash: { type: 'sphere', radius: 4.8, height: 1.1 },
    keys: [
      { t: 0.0, lArm: -2.7, rArm: -2.7, lArmZ: -0.35, rArmZ: 0.35, lFore: -0.6, rFore: -0.6, lLeg: -0.6, rLeg: -0.5, lKnee: 1.0, rKnee: 0.9, lean: -0.15, bob: -0.2 },
      { t: 0.26, lArm: -2.9, rArm: -2.9, lArmZ: -0.25, rArmZ: 0.25, lFore: -0.3, rFore: -0.3, lLeg: -0.8, rLeg: -0.7, lKnee: 1.25, rKnee: 1.2, lean: -0.25, bob: 0.18 },
      { t: 0.45, lArm: -1.2, rArm: -1.2, lArmZ: -1.4, rArmZ: 1.4, lFore: -0.1, rFore: -0.1, lLeg: -0.95, rLeg: 0.45, lLegZ: -0.35, rLegZ: 0.35, lKnee: 1.35, rKnee: 0.75, lean: 0.62, bob: -0.36 },
      { t: 0.76, lArm: -1.0, rArm: -1.0, lArmZ: -1.0, rArmZ: 1.0, lFore: -0.3, rFore: -0.3, lLeg: -0.5, rLeg: 0.3, lKnee: 0.7, rKnee: 0.45, lean: 0.3, bob: -0.16 },
      { t: 1.0, lean: 0, bob: 0 },
    ],
  },
};

export const CHARACTER_KITS = {
  miles: {
    melee: ['miles_m1', 'miles_m2', 'miles_m3', 'miles_m4'],
    dash: 'miles_dash',
    heavy: 'miles_heavy',
    airCombo: ['miles_air1', 'miles_air2', 'miles_air'],
    air: 'miles_air',
    pull: 'miles_pull',
    pullChain: 'miles_pull_chain',
    special: 'miles_special',
  },
  gwen: {
    melee: ['gwen_m1', 'gwen_m2', 'gwen_m3', 'gwen_m4'],
    dash: 'gwen_dash',
    heavy: 'gwen_heavy',
    airCombo: ['gwen_air1', 'gwen_air2', 'gwen_air'],
    air: 'gwen_air',
    pull: 'gwen_pull',
    pullChain: 'gwen_pull_chain',
    special: 'gwen_special',
  },
  noir: {
    melee: ['noir_m1', 'noir_m2', 'noir_m3', 'noir_m4'],
    dash: 'noir_dash',
    heavy: 'noir_heavy',
    airCombo: ['noir_air1', 'noir_air2', 'noir_air'],
    air: 'noir_air',
    pull: 'noir_pull',
    pullChain: 'noir_pull_chain',
    special: 'noir_special',
  },
  peter: {
    melee: ['peter_m1', 'peter_m2', 'peter_m3', 'peter_m4'],
    dash: 'peter_dash',
    heavy: 'peter_heavy',
    airCombo: ['peter_air1', 'peter_air2', 'peter_air'],
    air: 'peter_air',
    pull: 'peter_pull',
    pullChain: 'peter_pull_chain',
    special: 'peter_special',
  },
  incendio: {
    melee: ['incendio_m1', 'incendio_m2', 'incendio_m3', 'incendio_m4'],
    dash: 'incendio_dash',
    heavy: 'incendio_heavy',
    airCombo: ['incendio_air1', 'incendio_air2', 'incendio_air'],
    air: 'incendio_air',
    pull: 'incendio_pull',
    pullChain: 'incendio_pull_chain',
    special: 'incendio_special',
  },
};

// Reuse the heavy brawler poses and timings with Prowler's own attack IDs.
const prowlerMoves = {
  m1: 'Claw Jab', m2: 'Backhand', m3: 'Raking Hook', m4: 'Gauntlet Smash',
  dash: 'Pounce', heavy: 'Charged Claw', air1: 'Rising Claw', air2: 'Midair Hook',
  air: 'Diving Strike', pull: 'Talon Grapple', pull_chain: 'Talon Rush', special: 'Plasma Cross',
};
for (const [move, label] of Object.entries(prowlerMoves)) {
  const id = 'prowler_' + move;
  ATTACKS[id] = { ...ATTACKS['noir_' + move], id, label, char: 'prowler' };
}
CHARACTER_KITS.prowler = {
  melee: ['prowler_m1', 'prowler_m2', 'prowler_m3', 'prowler_m4'],
  dash: 'prowler_dash', heavy: 'prowler_heavy',
  airCombo: ['prowler_air1', 'prowler_air2', 'prowler_air'], air: 'prowler_air',
  pull: 'prowler_pull', pullChain: 'prowler_pull_chain', special: 'prowler_special',
};

export function getKit(charId) {
  return CHARACTER_KITS[charId] ?? CHARACTER_KITS.incendio;
}

export function getAttack(attackId) {
  return attackId ? ATTACKS[attackId] ?? null : null;
}

const POSE_KEYS = Object.keys(ZERO_POSE);

// Evaluate keyframed 3D attack pose into `out` (zero allocation).
// `u` is normalized attack progress in [0, 1].
export function sampleAttackPose(attack, u, out) {
  const keys = attack.keys;
  const clamped = u <= 0 ? 0 : u >= 1 ? 1 : u;
  let i = 0;
  while (i < keys.length - 2 && clamped > keys[i + 1].t) i++;
  const k0 = keys[i];
  const k1 = keys[Math.min(i + 1, keys.length - 1)];
  const span = Math.max(1e-5, k1.t - k0.t);
  let f = Math.min(1, Math.max(0, (clamped - k0.t) / span));
  // Smooth cubic ease for martial arts snap & follow-through
  f = f * f * (3 - 2 * f);
  for (let p = 0; p < POSE_KEYS.length; p++) {
    const key = POSE_KEYS[p];
    const v0 = k0[key] !== undefined ? k0[key] : ZERO_POSE[key];
    const v1 = k1[key] !== undefined ? k1[key] : ZERO_POSE[key];
    out[key] = v0 + (v1 - v0) * f;
  }
  return out;
}
