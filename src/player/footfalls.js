// Turns the gait hero.js is already drawing into contact sounds: a step as each foot comes
// down on the street or along a wall-run, a pat as each palm and toe takes a new hold.

export const STRIKE = 0.9; // rad before mid-stance (phase 0 and PI) at which the sole meets the ground

export function createFootfalls(rig, audio) {
  let lastStep = null;
  const swung = rig.gait.limbs.map(() => false);

  return {
    /** Call after animate(). mode: 'run' | 'wallrun' | 'climb' | null (no gait this frame). */
    update(mode, speed, profile) {
      const step = Math.floor((rig._phase + STRIKE) / Math.PI);
      const running = mode === 'run' || mode === 'wallrun';
      if (running && lastStep !== null && step !== lastStep) {
        // even steps are box legL, the model's right foot
        audio.footstep(profile, Math.min(1, speed / 12), step % 2 === 0 ? 1 : -1, mode === 'wallrun');
      }
      lastStep = running ? step : null; // landing has its own sound

      rig.gait.limbs.forEach((l, i) => {
        const swinging = mode === 'climb' && l.swing >= 0;
        if (mode === 'climb' && swung[i] && !swinging && l.held) audio.wallPat(profile, i < 2, i % 2 === 0 ? 1 : -1);
        swung[i] = swinging;
      });
    },
  };
}
