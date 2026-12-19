// Shared WebAudio mixer: one AudioContext for the whole game.
//
//   hero ─┐
//   boss ─┤
//   ui   ─┼─> sum ─> compressor ─> soft clip ─> mute ─> destination
//   city ─> duck ─┘          ▲
//   canyon send ─> slapback ─┘   (Times Square glass/concrete echo, shared by every bus)
//
// The context is created on the first user gesture (browser autoplay policy).
// Modules register with onAudioReady(cb); cb receives the bus once the context exists.

const DUCK_TAU = 0.25;

let bus = null;
let muted = false;
const readyCallbacks = [];
const duckRequests = new Map(); // key -> dB of attenuation wanted on the city bed

function makeClipCurve() {
  // Linear up to 0.75, then eases into a hard ceiling at 1.0 (last-resort safety after the compressor).
  const n = 2048;
  const curve = new Float32Array(n);
  const knee = 0.75;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

function build() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC();

  const out = ctx.createGain();
  out.gain.value = muted ? 0 : 1;
  out.connect(ctx.destination);

  const clip = ctx.createWaveShaper();
  clip.curve = makeClipCurve();
  clip.oversample = '2x';
  clip.connect(out);

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 8;
  comp.ratio.value = 10;
  comp.attack.value = 0.003;
  comp.release.value = 0.22;
  comp.connect(clip);

  const sum = ctx.createGain();
  sum.gain.value = 0.9;
  sum.connect(comp);

  const mk = (gain, dest = sum) => {
    const g = ctx.createGain();
    g.gain.value = gain;
    g.connect(dest);
    return g;
  };

  const cityDuck = mk(1);
  const buses = {
    hero: mk(1),
    boss: mk(1),
    ui: mk(1),
    city: mk(1, cityDuck),
  };

  // Shared Times Square canyon slapback: true stereo early reflections off opposite
  // avenues/facades plus a subtle crossed feedback tail.
  const canyonSend = ctx.createGain();
  canyonSend.gain.value = 1;
  const slapFilter = ctx.createBiquadFilter();
  slapFilter.type = 'bandpass';
  slapFilter.frequency.value = 950;
  slapFilter.Q.value = 0.65;
  const d1L = ctx.createDelay(0.5); d1L.delayTime.value = 0.076;
  const d1R = ctx.createDelay(0.5); d1R.delayTime.value = 0.094;
  const d2L = ctx.createDelay(0.5); d2L.delayTime.value = 0.168;
  const d2R = ctx.createDelay(0.5); d2R.delayTime.value = 0.193;
  const fbL = ctx.createGain(); fbL.gain.value = 0.12;
  const fbR = ctx.createGain(); fbR.gain.value = 0.12;
  const slapMerge = ctx.createChannelMerger(2);
  const slapOut = ctx.createGain(); slapOut.gain.value = 0.52;
  // Altitude tone: cityAudio darkens this as the hero climbs above the street canyon.
  const canyonTone = ctx.createBiquadFilter();
  canyonTone.type = 'lowpass';
  canyonTone.frequency.value = 14000;
  canyonTone.Q.value = 0.5;
  canyonSend.connect(slapFilter);
  slapFilter.connect(d1L);
  slapFilter.connect(d1R);
  slapFilter.connect(d2L);
  slapFilter.connect(d2R);
  d1L.connect(slapMerge, 0, 0);
  d2L.connect(slapMerge, 0, 0);
  d1R.connect(slapMerge, 0, 1);
  d2R.connect(slapMerge, 0, 1);
  d2L.connect(fbL);
  d2R.connect(fbR);
  fbL.connect(slapFilter);
  fbR.connect(slapFilter);
  slapMerge.connect(slapOut).connect(canyonTone).connect(sum);

  // Shared white-noise buffer ([-1, 1], 2s) built lazily on first use.
  let whiteNoise = null;
  function getWhiteNoise() {
    if (!whiteNoise) {
      const len = ctx.sampleRate * 2;
      whiteNoise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = whiteNoise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return whiteNoise;
  }

  // Background tabs: stop the clock so nothing queues up, pick it back up on return.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) ctx.suspend?.().catch?.(() => {});
    else ctx.resume?.().catch?.(() => {});
  });

  return { ctx, buses, canyonSend, canyonTone, cityDuck, out, compressor: comp, getWhiteNoise };
}

let draining = false;
function drainReady() {
  if (draining || !bus) return;
  draining = true;
  const step = () => {
    const cb = readyCallbacks.shift();
    if (!cb) { draining = false; return; }
    try { cb(bus); } catch (err) { console.warn('[audio] init failed', err); }
    if (readyCallbacks.length) setTimeout(step, 16);
    else draining = false;
  };
  setTimeout(step, 0);
}

function init() {
  if (bus) {
    if (bus.ctx.state === 'suspended' && !document.hidden) bus.ctx.resume().catch(() => {});
    return;
  }
  bus = build();
  if (!bus) return;
  drainReady();
}

window.addEventListener('pointerdown', init, true);
window.addEventListener('keydown', init, true);

/** Run cb(bus) once the shared context exists (immediately if it already does). */
export function onAudioReady(cb) {
  if (bus) cb(bus);
  else readyCallbacks.push(cb);
}

/** The shared bus, or null before the first user gesture. */
export function getAudioBus() {
  return bus;
}

export function setMuted(next) {
  muted = Boolean(next);
  if (bus) bus.out.gain.setTargetAtTime(muted ? 0 : 1, bus.ctx.currentTime, 0.02);
}

export function isMuted() {
  return muted;
}

/**
 * Ask for the city bed to sit lower (dB of attenuation, 0 clears). Requests from
 * different systems (fast swinging, the boss fight) don't stack: the deepest wins.
 */
export function setDuck(key, db) {
  const v = Math.round(Math.max(0, db || 0) * 4) / 4; // quarter-dB steps: per-frame callers rarely reschedule
  if ((duckRequests.get(key) ?? 0) === v) return;
  duckRequests.set(key, v);
  if (!bus) return;
  let deepest = 0;
  for (const d of duckRequests.values()) deepest = Math.max(deepest, d);
  bus.cityDuck.gain.setTargetAtTime(Math.pow(10, -deepest / 20), bus.ctx.currentTime, DUCK_TAU);
}
