// The picture and sound share these cuts, including when a story cue stretches time.
export const GLITCH_SECONDS = 0.72;
export const GLITCH_HITS = [
  // onset, strength, decay (fractions of the cue)
  [0, 0.52, 0.19],
  [0.19, 0.42, 0.075],
  [0.34, 1, 0.38],
  [0.66, 0.96, 0.34],
];

export function glitchEnvelope(t) {
  let value = 0;
  for (const [start, peak, length] of GLITCH_HITS) {
    if (t >= start) value = Math.max(value, peak * (1 - (t - start) / length));
  }
  // Hold the overlapping copies between the two strongest sound transients.
  if (t >= 0.34 && t < 0.84) value = Math.max(value, 0.79);
  if (t >= 0.84) value = Math.max(value, 0.79 * (1 - t) / 0.16);
  return value;
}
