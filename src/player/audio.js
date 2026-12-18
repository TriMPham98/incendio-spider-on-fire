// Procedural WebAudio for the hero (no asset files). The AudioContext is created
// on the first user gesture (browser autoplay policy).
export function createAudio() {
  let ctx = null;
  let windGain, windFilter, creakGain, creakOsc, creakFilter, master, noiseBuf;
  let pendingFire = 0, pendingThump = 0;

  function makeNoise() {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { // pink-ish noise
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25;
    }
    return buf;
  }

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
    noiseBuf = makeNoise();

    // wind loop
    const wind = ctx.createBufferSource();
    wind.buffer = noiseBuf; wind.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 300; windFilter.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    wind.connect(windFilter).connect(windGain).connect(master);
    wind.start();

    // rope creak (detuned saws through a lowpass, gain follows tension)
    creakOsc = ctx.createOscillator();
    creakOsc.type = 'sawtooth'; creakOsc.frequency.value = 90;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 18;
    lfo.connect(lfoGain).connect(creakOsc.frequency);
    creakFilter = ctx.createBiquadFilter();
    creakFilter.type = 'lowpass'; creakFilter.frequency.value = 400; creakFilter.Q.value = 4;
    creakGain = ctx.createGain(); creakGain.gain.value = 0;
    creakOsc.connect(creakFilter).connect(creakGain).connect(master);
    creakOsc.start(); lfo.start();

    if (pendingFire) { fire(); pendingFire = 0; }
  }

  const gesture = () => init();
  window.addEventListener('pointerdown', gesture);
  window.addEventListener('keydown', gesture);

  function noiseShot(dur, f0, f1, vol, q = 1.2) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = q;
    const t = ctx.currentTime;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random(), dur + 0.05);
  }

  function fire() {
    if (!ctx) { pendingFire = 1; return; }
    noiseShot(0.28, 500, 3200, 0.55, 1.6); // whoosh
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = 'triangle';
    o.frequency.setValueAtTime(420, t);
    o.frequency.exponentialRampToValueAtTime(1500, t + 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.16);
  }

  function thump(strength) {
    if (!ctx) return;
    const s = Math.min(1, Math.max(0.15, strength));
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.22);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * s, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.32);
    noiseShot(0.14, 700, 120, 0.4 * s, 0.8);
  }

  // speed in m/s, tension 0..1
  function update(speed, tension) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = Math.min(speed / 50, 1);
    windGain.gain.setTargetAtTime(Math.pow(s, 1.5) * 0.7, t, 0.12);
    windFilter.frequency.setTargetAtTime(250 + s * 2600, t, 0.12);
    creakGain.gain.setTargetAtTime(tension * tension * 0.05, t, 0.08);
    creakOsc.frequency.setTargetAtTime(70 + tension * 90, t, 0.1);
    creakFilter.frequency.setTargetAtTime(300 + tension * 700, t, 0.1);
  }

  return { fire, thump, update };
}
