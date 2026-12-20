// Menu sounds: soft, short and low, so they sit under the city instead of beeping over it.
import { getAudioBus } from './bus.js';
import { createAudio } from '../player/audio.js';

const CONTROL = 'button, select, input[type="checkbox"], input[type="range"]';
const HOVER_GAP = 0.05; // s between hover ticks when sweeping across a list

const voice = createAudio({ role: 'ui' });
let lastHover = 0;

function blip(f0, f1, vol, dur, at = 0) {
  const bus = getAudioBus();
  if (!bus || bus.ctx.state !== 'running') return;
  const t = bus.ctx.currentTime + at;
  const osc = bus.ctx.createOscillator();
  const tone = bus.ctx.createBiquadFilter();
  const env = bus.ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
  tone.type = 'lowpass';
  tone.frequency.value = 1800;
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(vol, t + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(tone).connect(env).connect(bus.buses.ui);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export const uiSound = {
  hover() {
    const now = performance.now() / 1000;
    if (now - lastHover < HOVER_GAP) return;
    lastHover = now;
    blip(620, 560, 0.028, 0.045);
  },
  confirm() { blip(330, 350, 0.09, 0.09); blip(495, 520, 0.07, 0.14, 0.055); },
  back() { blip(440, 400, 0.07, 0.08); blip(294, 270, 0.07, 0.13, 0.05); },
  tick() { blip(400, 380, 0.06, 0.05); },
  character: (id) => voice.signature(id),
  // Spider-Verse dimensional suit-switch glitch zip
  glitch() {
    const bus = getAudioBus();
    if (!bus || bus.ctx.state !== 'running') return;
    const { ctx } = bus;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = bus.getWhiteNoise();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.2;
    bp.frequency.setValueAtTime(2400, t);
    bp.frequency.exponentialRampToValueAtTime(520, t + 0.07);
    bp.frequency.exponentialRampToValueAtTime(3400, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    src.connect(bp).connect(g).connect(bus.buses.ui);
    src.start(t);
    src.stop(t + 0.19);
    blip(1180, 320, 0.07, 0.08, 0);
    blip(420, 1480, 0.06, 0.09, 0.06);
  },
  // Crisp Spider-Sense shimmer on near-miss traffic or obstacle warning
  spiderSense() {
    const bus = getAudioBus();
    if (!bus || bus.ctx.state !== 'running') return;
    const { ctx } = bus;
    const t = ctx.currentTime;
    for (const [f0, f1, at] of [[2480, 2940, 0], [3120, 3680, 0.045], [2760, 2240, 0.09]]) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, t + at);
      osc.frequency.exponentialRampToValueAtTime(f1, t + at + 0.09);
      env.gain.setValueAtTime(0.0001, t + at);
      env.gain.linearRampToValueAtTime(0.045, t + at + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.11);
      osc.connect(env).connect(bus.buses.ui);
      osc.start(t + at);
      osc.stop(t + at + 0.12);
    }
  },
  // Photo Mode mechanical DSLR shutter snap
  shutter() {
    const bus = getAudioBus();
    if (!bus || bus.ctx.state !== 'running') return;
    const { ctx } = bus;
    const t = ctx.currentTime;
    for (const [at, f, vol] of [[0, 3200, 0.18], [0.055, 2200, 0.13]]) {
      const src = ctx.createBufferSource();
      src.buffer = bus.getWhiteNoise();
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = f;
      hp.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.linearRampToValueAtTime(vol, t + at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.036);
      src.connect(hp).connect(g).connect(bus.buses.ui);
      src.start(t + at);
      src.stop(t + at + 0.045);
    }
  },
  // Deep sub-bass thump for dive-skim catch & comic impact pop
  impactBass(strength = 0.8) {
    const bus = getAudioBus();
    if (!bus || bus.ctx.state !== 'running') return;
    const { ctx } = bus;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.exponentialRampToValueAtTime(36, t + 0.24);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.24 * Math.min(1, strength), t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    osc.connect(env).connect(bus.buses.hero);
    osc.start(t);
    osc.stop(t + 0.3);
  },
};

/** Sound every control under the given elements. Character cards speak for themselves. */
export function bindUiSounds(...roots) {
  const controlOf = (e) => {
    const el = e.target.closest?.(CONTROL);
    return el && !el.disabled && !el.classList.contains('char-card') ? el : null;
  };
  for (const root of roots) {
    if (!root) continue;
    root.addEventListener('pointerover', (e) => {
      const el = e.target.closest?.('button, select');
      if (el && !el.disabled && !el.contains(e.relatedTarget)) uiSound.hover();
    });
    root.addEventListener('click', (e) => {
      const el = controlOf(e);
      if (!el || el.matches('select, input')) return;
      if (/close|back|-no$/.test(el.id)) uiSound.back();
      else uiSound.confirm();
    });
    root.addEventListener('change', (e) => { if (controlOf(e)) uiSound.tick(); });
  }
}
