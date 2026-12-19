// Hit-stop: the world all but freezes for a few frames when a blow connects, so it reads as
// weight instead of passing through. Only game time slows. Mouse look, the city and the
// network keep running on real time.

const SLOW = 0.05; // how fast game time runs while stopped (never 0: some motion divides by dt)
const MAX = 0.14; // s
const PULSE_MAX = 0.06; // s — gentle cap for traversal micro-time-dilation
const BY_KIND = {
  special: 0.12,
  air: 0.09,
  heavy: 0.095,
  pull_chain: 0.075,
  pull: 0.05,
  dash: 0.055,
};
const BY_COMBO = [0.042, 0.052, 0.062, 0.092]; // 4-hit chain: the fourth hit is the finisher

/** Seconds of stop an attack from attackData.js earns when it lands. */
export const hitStopFor = (attack) =>
  BY_KIND[attack.kind] ?? (attack.isFinisher ? 0.092 : BY_COMBO[attack.comboIndex ?? 0] ?? BY_COMBO[0]);

export function createHitStop() {
  let left = 0;
  let pulseLeft = 0;
  let pulseSlow = 0.45;
  return {
    /** Overlapping hits do not add up, the longest one wins. */
    add(seconds) { left = Math.min(MAX, Math.max(left, seconds)); },
    /** Gentle traversal micro-time-dilation (Point Launch, Perfect Release, heavy dive-catch). */
    pulse(seconds, slowFactor = 0.45) {
      const dur = Math.min(PULSE_MAX, Math.max(0, seconds));
      if (dur <= 0) return;
      const sf = Math.min(1, Math.max(0.1, slowFactor));
      pulseSlow = dur >= pulseLeft ? sf : Math.min(pulseSlow, sf);
      pulseLeft = Math.min(PULSE_MAX, Math.max(pulseLeft, dur));
    },
    /** Real frame time in, game time out. The stop lasts the same at any frame rate. */
    step(dt) {
      if (left > 0) {
        const stopped = Math.min(left, dt);
        left -= stopped;
        pulseLeft = Math.max(0, pulseLeft - dt);
        return dt - stopped * (1 - SLOW);
      }
      if (pulseLeft > 0) {
        const pulsed = Math.min(pulseLeft, dt);
        pulseLeft -= pulsed;
        return dt - pulsed * (1 - pulseSlow);
      }
      return dt;
    },
  };
}
