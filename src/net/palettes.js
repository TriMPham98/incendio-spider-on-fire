// Distinct fiery accent palettes for up to 3 players (all keep the soot-black Incendio suit).
export const PLAYER_PALETTES = [
  {
    label: 'Ember',
    css: '#ff6a1a',
    seam: 0xff5a00,
    seamEmissive: 0xff4a00,
    visor: 0xffb020,
    visorEmissive: 0xffa010,
    ropeCore: [1.0, 0.78, 0.4],
    ropeGlow: 0xff5a00,
    anchorGlow: 0xffa030,
    emberRgb: [1.0, 0.5, 0.0],
  },
  {
    label: 'Crimson',
    css: '#ff2e55',
    seam: 0xff2448,
    seamEmissive: 0xe6143a,
    visor: 0xff8098,
    visorEmissive: 0xff4066,
    ropeCore: [1.0, 0.52, 0.62],
    ropeGlow: 0xff1e46,
    anchorGlow: 0xff5070,
    emberRgb: [1.0, 0.18, 0.34],
  },
  {
    label: 'Cobalt',
    css: '#2cc4ff',
    seam: 0x1eb4ff,
    seamEmissive: 0x008cff,
    visor: 0x90ecff,
    visorEmissive: 0x40d0ff,
    ropeCore: [0.65, 0.92, 1.0],
    ropeGlow: 0x1098ff,
    anchorGlow: 0x55d4ff,
    emberRgb: [0.22, 0.72, 1.0],
  },
];

export function getPlayerPalette(slot = 0) {
  const idx = ((Number(slot) || 0) % PLAYER_PALETTES.length + PLAYER_PALETTES.length) % PLAYER_PALETTES.length;
  return PLAYER_PALETTES[idx];
}
