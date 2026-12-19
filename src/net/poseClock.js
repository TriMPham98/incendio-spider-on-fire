// Packet progress can trail the displayed pose or skip ahead. Pay back the
// error by changing playback speed, never by rewinding a running animation.
export function createPoseClock() {
  let progress = 0, error = 0;
  return {
    sync(sample, restart) {
      if (restart) progress = sample;
      error = sample - progress;
    },
    advance(dt, duration) {
      const step = dt / duration;
      const correction = Math.max(-step * 0.6, Math.min(step, error * (1 - Math.exp(-16 * dt))));
      progress = Math.min(1, progress + step + correction);
      error -= correction;
      return progress;
    },
  };
}
