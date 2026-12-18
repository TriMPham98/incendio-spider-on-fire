// Spatialized procedural + voice-sampled New York City / Times Square soundscape.
// Layers:
//  - Continuous bustling city bed (traffic hum, Times Square crowd wallah, steam vents, passing cabs)
//  - Procedural NYC street SFX (dual-tone taxi horns, brake screeches, two-finger taxi whistles,
//    distant NYPD/FDNY sirens, subway rumbles, delivery bike bells, truck air-brakes, crosswalk chirps)
//  - Iconic NYC street voice callouts ("Hey! I'm walkin' here!", "TAXI!", street vendors & drivers)
//  - Altitude-reactive canyon acoustics (crisp & bustling at street level, atmospheric wash high up)
//  - Interactive near-miss yellow cab honks & street reactions when landing or swinging low

const BASE = import.meta.env?.BASE_URL ?? '/';

const VOICE_CLIPS = {
  walking: [
    `${BASE}audio/nyc/walking1.mp3`,
    `${BASE}audio/nyc/walking2.mp3`,
    `${BASE}audio/nyc/walking3.mp3`,
  ],
  taxi: [
    `${BASE}audio/nyc/taxi1.mp3`,
    `${BASE}audio/nyc/taxi2.mp3`,
    `${BASE}audio/nyc/taxi3.mp3`,
  ],
  traffic: [
    `${BASE}audio/nyc/moveit.mp3`,
    `${BASE}audio/nyc/cab_hurry.mp3`,
    `${BASE}audio/nyc/watchit.mp3`,
  ],
  street: [
    `${BASE}audio/nyc/hotdogs.mp3`,
    `${BASE}audio/nyc/fuhgedda.mp3`,
  ],
  aerial: [
    `${BASE}audio/nyc/lookup.mp3`,
  ],
};

// Authentic American dual-tone car/taxi horn interval pairs (Hz)
const HORN_PAIRS = [
  [392, 494], // G4 + B4 (classic NYC Crown Vic / yellow cab)
  [415, 523], // Ab4 + C5
  [370, 466], // F#4 + Bb4
  [440, 554], // A4 + C#5
  [349, 440], // F4 + A4 (deeper SUV / town car)
];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function createCityAudio({ city } = {}) {
  let ctx = null;
  let master = null;
  let canyonFilter = null;
  let slapInput = null;
  let pinkBuf = null;
  let whiteBuf = null;
  let hornCurve = null;

  // Continuous bed gain/filter handles
  let trafficGain = null;
  let trafficFilter = null;
  let crowdGainL = null;
  let crowdGainR = null;
  let steamGain = null;
  let steamPan = null;
  let passbyGain = null;
  let passbyFilter = null;
  let passbyPan = null;

  let muted = false;
  let startedGame = false;
  let startedOnce = false;
  let elapsed = 0;

  // Decoded voice AudioBuffers keyed by URL
  const voiceBuffers = new Map();
  let voicesLoading = false;
  const lastPickedIndex = new Map();

  // Timers & cooldowns (seconds)
  let hornTimer = 1.4;
  let voiceTimer = 3.2;
  let sirenTimer = 11.0;
  let subwayTimer = 9.0;
  let textureTimer = 4.5;
  let lastVoiceAt = -10;
  let lastReactiveHonkAt = -10;
  let lastLandingReactAt = -10;
  let lastAerialReactAt = -20;

  // Per-car cooldown map so the same cab doesn't spam horns every frame
  const carHonkCooldown = new WeakMap();

  // Track previous airborne state for street landing reactions
  let wasAirborne = false;
  let peakFallSpeed = 0;

  function makePinkNoise(audioCtx) {
    const len = audioCtx.sampleRate * 4;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.085;
      b6 = w * 0.115926;
    }
    return buf;
  }

  function makeWhiteNoise(audioCtx) {
    const len = audioCtx.sampleRate * 3;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function makeSoftClipCurve() {
    const n = 512;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    return curve;
  }

  function createPanner(pan) {
    const clamped = clamp(pan, -0.95, 0.95);
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = clamped;
      return p;
    }
    // Fallback gain node if StereoPanner is unavailable
    return ctx.createGain();
  }

  function loadVoices() {
    if (voicesLoading || !ctx) return;
    voicesLoading = true;
    const urls = Object.values(VOICE_CLIPS).flat();
    for (const url of urls) {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((ab) => (ab && ctx ? ctx.decodeAudioData(ab) : null))
        .then((decoded) => {
          if (decoded) voiceBuffers.set(url, decoded);
        })
        .catch(() => {});
    }
  }

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = muted ? 0 : (startedGame ? 0.65 : 0.24);
    master.connect(ctx.destination);

    // Urban canyon lowpass (opens fully at street level, softens high up between towers)
    canyonFilter = ctx.createBiquadFilter();
    canyonFilter.type = 'lowpass';
    canyonFilter.frequency.value = 14000;
    canyonFilter.Q.value = 0.5;
    canyonFilter.connect(master);

    // Subtle glass-and-concrete Times Square canyon slapback echo bus
    slapInput = ctx.createGain();
    slapInput.gain.value = 0.24;
    const slapDelay1 = ctx.createDelay(0.5);
    slapDelay1.delayTime.value = 0.082;
    const slapDelay2 = ctx.createDelay(0.5);
    slapDelay2.delayTime.value = 0.175;
    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = 'bandpass';
    slapFilter.frequency.value = 950;
    slapFilter.Q.value = 0.65;
    const slapFb = ctx.createGain();
    slapFb.gain.value = 0.22;
    const slapOut = ctx.createGain();
    slapOut.gain.value = 0.7;

    slapInput.connect(slapFilter);
    slapFilter.connect(slapDelay1);
    slapFilter.connect(slapDelay2);
    slapDelay1.connect(slapOut);
    slapDelay2.connect(slapOut);
    slapDelay2.connect(slapFb);
    slapFb.connect(slapFilter);
    slapOut.connect(canyonFilter);

    pinkBuf = makePinkNoise(ctx);
    whiteBuf = makeWhiteNoise(ctx);
    hornCurve = makeSoftClipCurve();

    // ---- Bed 1: Manhattan traffic rumble & city hum ----
    const trafficSrc = ctx.createBufferSource();
    trafficSrc.buffer = pinkBuf;
    trafficSrc.loop = true;
    trafficFilter = ctx.createBiquadFilter();
    trafficFilter.type = 'lowpass';
    trafficFilter.frequency.value = 260;
    trafficFilter.Q.value = 0.7;
    trafficGain = ctx.createGain();
    trafficGain.gain.value = 0.22;
    trafficSrc.connect(trafficFilter).connect(trafficGain).connect(canyonFilter);
    trafficSrc.start(0, Math.random() * 2);

    // Slow organic surge on traffic filter
    const trafficLfo = ctx.createOscillator();
    trafficLfo.frequency.value = 0.11;
    const trafficLfoG = ctx.createGain();
    trafficLfoG.gain.value = 75;
    trafficLfo.connect(trafficLfoG).connect(trafficFilter.frequency);
    trafficLfo.start();

    // ---- Bed 2: Bustling Times Square crowd chatter (stereo wallah) ----
    const buildCrowdChannel = (panVal, f1, f2, lfoRate, offsetSec) => {
      const src = ctx.createBufferSource();
      src.buffer = pinkBuf;
      src.loop = true;

      const bp1 = ctx.createBiquadFilter();
      bp1.type = 'bandpass';
      bp1.frequency.value = f1;
      bp1.Q.value = 1.6;

      const bp2 = ctx.createBiquadFilter();
      bp2.type = 'bandpass';
      bp2.frequency.value = f2;
      bp2.Q.value = 2.1;

      const chatterMod = ctx.createGain();
      chatterMod.gain.value = 0.75;
      const sylLfo = ctx.createOscillator();
      sylLfo.frequency.value = lfoRate;
      const sylDepth = ctx.createGain();
      sylDepth.gain.value = 0.25;
      sylLfo.connect(sylDepth).connect(chatterMod.gain);
      sylLfo.start();

      // Slow formant wander so crowd murmur feels alive
      const formLfo = ctx.createOscillator();
      formLfo.frequency.value = lfoRate * 0.13;
      const formDepth = ctx.createGain();
      formDepth.gain.value = 110;
      formLfo.connect(formDepth).connect(bp1.frequency);
      formLfo.start();

      const chGain = ctx.createGain();
      chGain.gain.value = 0.09;
      const panner = createPanner(panVal);

      src.connect(bp1);
      src.connect(bp2);
      bp1.connect(chatterMod);
      bp2.connect(chatterMod);
      chatterMod.connect(chGain).connect(panner).connect(canyonFilter);
      src.start(0, offsetSec);
      return chGain;
    };
    crowdGainL = buildCrowdChannel(-0.58, 540, 1320, 4.1, 0.3);
    crowdGainR = buildCrowdChannel(0.58, 660, 1580, 5.4, 1.9);

    // ---- Bed 3: ConEd street steam vent hiss (spatialized to closest vent) ----
    const steamSrc = ctx.createBufferSource();
    steamSrc.buffer = whiteBuf;
    steamSrc.loop = true;
    const steamFilter = ctx.createBiquadFilter();
    steamFilter.type = 'bandpass';
    steamFilter.frequency.value = 2500;
    steamFilter.Q.value = 0.85;
    steamGain = ctx.createGain();
    steamGain.gain.value = 0;
    steamPan = createPanner(0);
    steamSrc.connect(steamFilter).connect(steamGain).connect(steamPan).connect(canyonFilter);
    steamSrc.start(0, 0.7);

    // ---- Bed 4: Passing yellow cab tire/engine whoosh ----
    const passSrc = ctx.createBufferSource();
    passSrc.buffer = pinkBuf;
    passSrc.loop = true;
    passbyFilter = ctx.createBiquadFilter();
    passbyFilter.type = 'bandpass';
    passbyFilter.frequency.value = 440;
    passbyFilter.Q.value = 0.9;
    passbyGain = ctx.createGain();
    passbyGain.gain.value = 0;
    passbyPan = createPanner(0);
    passSrc.connect(passbyFilter).connect(passbyGain).connect(passbyPan).connect(canyonFilter);
    passSrc.start(0, 1.1);

    loadVoices();
  }

  const gesture = () => init();
  window.addEventListener('pointerdown', gesture);
  window.addEventListener('keydown', gesture);

  // ------------------------------------------------------------------ SFX
  function playHornBlast(startTime, dur, fA, fB, vol, pan, doppler = false) {
    if (!ctx || ctx.state !== 'running') return;
    const t = startTime;
    const detune = 1 + (Math.random() - 0.5) * 0.025;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'sawtooth';
    o1.frequency.setValueAtTime(fA * detune, t);
    o2.frequency.setValueAtTime(fB * detune, t);
    if (doppler) {
      o1.frequency.exponentialRampToValueAtTime(fA * detune * 0.91, t + dur);
      o2.frequency.exponentialRampToValueAtTime(fB * detune * 0.91, t + dur);
    }

    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    const shaper = ctx.createWaveShaper();
    shaper.curve = hornCurve;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100 + Math.random() * 250;
    bp.Q.value = 0.95;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vol, t + 0.012);
    env.gain.setValueAtTime(vol * 0.92, t + Math.max(0.02, dur - 0.03));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.025);

    const panner = createPanner(pan);
    o1.connect(mix);
    o2.connect(mix);
    mix.connect(shaper).connect(bp).connect(env).connect(panner);
    panner.connect(canyonFilter);
    panner.connect(slapInput);

    o1.start(t);
    o2.start(t);
    o1.stop(t + dur + 0.04);
    o2.stop(t + dur + 0.04);
  }

  function playTaxiHorn(pan = 0, atten = 0.7, style = null) {
    if (!ctx || ctx.state !== 'running') return;
    const [fA, fB] = pick(HORN_PAIRS);
    const kind = style || pick(['tap', 'double', 'double', 'long', 'triple', 'doppler']);
    const t = ctx.currentTime + 0.01;
    const v = 0.14 * clamp(atten, 0.12, 1.0);

    if (kind === 'tap') {
      playHornBlast(t, rand(0.12, 0.18), fA, fB, v, pan);
    } else if (kind === 'double') {
      const d1 = rand(0.12, 0.16);
      const gap = rand(0.08, 0.13);
      playHornBlast(t, d1, fA, fB, v, pan);
      playHornBlast(t + d1 + gap, rand(0.18, 0.30), fA, fB, v * 1.05, pan);
    } else if (kind === 'triple') {
      playHornBlast(t, 0.11, fA, fB, v * 0.95, pan);
      playHornBlast(t + 0.18, 0.11, fA, fB, v, pan);
      playHornBlast(t + 0.36, rand(0.32, 0.48), fA, fB, v * 1.08, pan);
    } else if (kind === 'doppler') {
      playHornBlast(t, rand(0.36, 0.55), fA, fB, v * 1.05, pan, true);
    } else {
      playHornBlast(t, rand(0.55, 0.95), fA, fB, v * 1.05, pan);
    }
  }

  function playBrakeScreech(pan = 0, atten = 0.6) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    const dur = rand(0.22, 0.38);
    const v = 0.095 * clamp(atten, 0.15, 1.0);

    // Tire rubber squeal oscillator + tight bandpass noise
    const o = ctx.createOscillator();
    o.type = 'triangle';
    const baseF = rand(1850, 2450);
    o.frequency.setValueAtTime(baseF, t);
    o.frequency.exponentialRampToValueAtTime(baseF * 0.78, t + dur);

    const n = ctx.createBufferSource();
    n.buffer = whiteBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(baseF * 1.05, t);
    bp.Q.value = 6.5;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.035);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const panner = createPanner(pan);
    o.connect(g);
    n.connect(bp).connect(g);
    g.connect(panner);
    panner.connect(canyonFilter);
    panner.connect(slapInput);

    o.start(t);
    o.stop(t + dur + 0.02);
    n.start(t, Math.random(), dur + 0.02);
  }

  function playTaxiWhistle(pan = 0, atten = 0.75) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    const dur = rand(0.36, 0.48);
    const v = 0.11 * clamp(atten, 0.2, 1.0);

    // Classic two-finger NYC cab whistle: rising swoop + airy breath hiss
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = rand(1950, 2250);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.38, t + dur * 0.32);
    o.frequency.setValueAtTime(f0 * 1.35, t + dur * 0.65);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.08, t + dur);

    // Breath air layer
    const breath = ctx.createBufferSource();
    breath.buffer = whiteBuf;
    const bBp = ctx.createBiquadFilter();
    bBp.type = 'bandpass';
    bBp.frequency.value = f0 * 1.3;
    bBp.Q.value = 4.5;
    const bGain = ctx.createGain();
    bGain.gain.value = 0.22;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(v, t + 0.045);
    env.gain.setValueAtTime(v * 0.9, t + dur * 0.75);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const panner = createPanner(pan);
    o.connect(env);
    breath.connect(bBp).connect(bGain).connect(env);
    env.connect(panner);
    panner.connect(canyonFilter);
    panner.connect(slapInput);

    o.start(t);
    o.stop(t + dur + 0.03);
    breath.start(t, Math.random(), dur + 0.03);
  }

  function playSiren(pan = 0, atten = 0.45) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.02;
    const isYelp = Math.random() < 0.42;
    const dur = isYelp ? rand(2.5, 3.6) : rand(4.0, 5.4);
    const v = 0.055 * clamp(atten, 0.15, 0.85);

    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(isYelp ? 980 : 620, t);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1550; // distant Midtown attenuation
    lp.Q.value = 1.2;

    if (isYelp) {
      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = rand(2.6, 3.4);
      const depth = ctx.createGain();
      depth.gain.value = 340;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
    } else {
      // Classic NYC wail sweep
      o.frequency.linearRampToValueAtTime(1320, t + dur * 0.42);
      o.frequency.linearRampToValueAtTime(600, t + dur);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(v, t + 0.55);
    env.gain.setValueAtTime(v * 0.85, t + dur - 0.8);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const panner = createPanner(pan);
    o.connect(lp).connect(env).connect(panner);
    panner.connect(canyonFilter);
    panner.connect(slapInput);

    o.start(t);
    o.stop(t + dur + 0.06);
  }

  function playSubwayRumble(pan = 0, atten = 0.7) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.02;
    const dur = rand(4.8, 6.8);
    const v = 0.24 * clamp(atten, 0.15, 1.0);

    const src = ctx.createBufferSource();
    src.buffer = pinkBuf;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(75, t);
    lp.frequency.linearRampToValueAtTime(135, t + dur * 0.45);
    lp.frequency.linearRampToValueAtTime(65, t + dur);
    lp.Q.value = 1.4;

    // Subtle metallic underground rail rattle
    const clatter = ctx.createBiquadFilter();
    clatter.type = 'bandpass';
    clatter.frequency.value = 540;
    clatter.Q.value = 3.0;
    const clatterGain = ctx.createGain();
    clatterGain.gain.value = 0.08;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(v, t + dur * 0.35);
    env.gain.setValueAtTime(v * 0.9, t + dur * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const panner = createPanner(pan);
    src.connect(lp).connect(env);
    src.connect(clatter).connect(clatterGain).connect(env);
    env.connect(panner).connect(canyonFilter);

    src.start(t, Math.random() * 2);
    src.stop(t + dur + 0.05);
  }

  function playBikeBell(pan = 0, atten = 0.7) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    const v = 0.08 * clamp(atten, 0.15, 1.0);
    const strike = (offset) => {
      for (const [freq, mult] of [[2420, 1.0], [4860, 0.42]]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t + offset);
        g.gain.linearRampToValueAtTime(v * mult, t + offset + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.24);
        const p = createPanner(pan);
        o.connect(g).connect(p).connect(canyonFilter);
        o.start(t + offset);
        o.stop(t + offset + 0.26);
      }
    };
    strike(0);
    strike(0.13);
  }

  function playAirBrake(pan = 0, atten = 0.6) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    const dur = rand(0.32, 0.52);
    const v = 0.095 * clamp(atten, 0.15, 1.0);

    const src = ctx.createBufferSource();
    src.buffer = whiteBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, t);
    bp.frequency.exponentialRampToValueAtTime(750, t + dur);
    bp.Q.value = 1.1;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const p = createPanner(pan);
    src.connect(bp).connect(g).connect(p);
    p.connect(canyonFilter);
    p.connect(slapInput);
    src.start(t, Math.random(), dur + 0.04);
  }

  function playCrosswalkChirp(pan = 0, atten = 0.5) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    const v = 0.045 * clamp(atten, 0.15, 0.9);
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      const st = t + i * 0.18;
      o.frequency.setValueAtTime(2800, st);
      o.frequency.exponentialRampToValueAtTime(1900, st + 0.065);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(v, st + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.075);
      const p = createPanner(pan);
      o.connect(g).connect(p).connect(canyonFilter);
      o.start(st);
      o.stop(st + 0.09);
    }
  }

  // --------------------------------------------------------------- Voices
  function pickVoiceUrl(category) {
    const list = VOICE_CLIPS[category];
    if (!list || !list.length) return null;
    if (list.length === 1) return list[0];
    const prev = lastPickedIndex.get(category) ?? -1;
    let idx = Math.floor(Math.random() * list.length);
    if (idx === prev) idx = (idx + 1) % list.length;
    lastPickedIndex.set(category, idx);
    return list[idx];
  }

  function playVoice(category, pan = 0, atten = 0.8, delaySec = 0) {
    if (!ctx || ctx.state !== 'running') return false;
    const url = pickVoiceUrl(category);
    const buf = url ? voiceBuffers.get(url) : null;
    if (!buf) return false;

    const t = ctx.currentTime + Math.max(0.01, delaySec);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Slight natural pitch/rate variation so repeat encounters feel organic
    src.playbackRate.value = rand(0.96, 1.05);

    const g = ctx.createGain();
    g.gain.value = 0.34 * clamp(atten, 0.18, 1.05);

    const p = createPanner(pan);
    src.connect(g).connect(p);
    p.connect(canyonFilter);
    p.connect(slapInput);
    src.start(t);
    lastVoiceAt = elapsed;
    return true;
  }

  // Signature NYC mini-scenes combining SFX + voice shoutouts!
  function playWalkingHereCombo(pan = rand(-0.8, 0.8), atten = 0.85) {
    if (!ctx || ctx.state !== 'running') return;
    if (Math.random() < 0.55) {
      playBrakeScreech(pan, atten * 0.85);
    } else {
      playTaxiHorn(pan, atten * 0.8, 'tap');
    }
    playVoice('walking', pan, atten, 0.24);
    // Occasional grumpy cabbie beep right back
    if (Math.random() < 0.45) {
      setTimeout(() => {
        if (!muted && ctx && ctx.state === 'running') {
          playTaxiHorn(clamp(pan * 0.85, -0.9, 0.9), atten * 0.65, 'double');
        }
      }, 1350);
    }
  }

  function playTaxiHailCombo(pan = rand(-0.85, 0.85), atten = 0.8) {
    if (!ctx || ctx.state !== 'running') return;
    playTaxiWhistle(pan, atten * 0.85);
    playVoice('taxi', pan, atten, 0.38);
    if (Math.random() < 0.55) {
      setTimeout(() => {
        if (!muted && ctx && ctx.state === 'running') {
          playTaxiHorn(clamp(-pan * 0.35, -0.85, 0.85), atten * 0.6, 'tap');
        }
      }, 1150);
    }
  }

  function playGridlockCombo(pan = rand(-0.8, 0.8), atten = 0.75) {
    if (!ctx || ctx.state !== 'running') return;
    playTaxiHorn(pan, atten * 0.85, 'double');
    const otherPan = clamp(-pan * 0.7, -0.85, 0.85);
    setTimeout(() => {
      if (!muted && ctx && ctx.state === 'running') {
        playTaxiHorn(otherPan, atten * 0.7, 'long');
      }
    }, 340);
    playVoice('traffic', pan, atten * 0.9, 0.65);
  }

  // --------------------------------------------------------- Spatial Update
  function computePan(dx, dz, rightX, rightZ) {
    const dist = Math.hypot(dx, dz);
    if (dist < 0.001) return 0;
    return clamp((dx * rightX + dz * rightZ) / dist, -0.95, 0.95);
  }

  function update(dt, { pos, right, vel, grounded = true, started = false } = {}) {
    if (dt <= 0) return;
    elapsed += dt;
    startedGame = Boolean(started);
    if (!ctx || !pos) return;
    if (ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const alt = Math.max(0, pos.y);
    const rx = right ? right.x : 1;
    const rz = right ? right.z : 0;

    // 1. Master level (gentle atmospheric preview on title screen, full bustling NYC in-game)
    const targetMaster = muted ? 0 : (startedGame ? 0.68 : 0.25);
    master.gain.setTargetAtTime(targetMaster, t, 0.25);

    // 2. Altitude-reactive urban canyon acoustics
    // Street level (y=0..12m): full crisp presence; high up (y=60m+): warm distant Manhattan wash
    const streetFactor = clamp(1 - (alt - 6) / 68, 0.22, 1.0);
    const canyonCutoff = 1400 + Math.pow(streetFactor, 1.6) * 14600;
    canyonFilter.frequency.setTargetAtTime(canyonCutoff, t, 0.14);

    // Plaza proximity boosts bustling crowd chatter
    const plazaDist = Math.hypot(pos.x, pos.z);
    const plazaPresence = clamp(1 - plazaDist / 135, 0.32, 1.0);
    const crowdPresence = clamp(1 - (alt - 3) / 36, 0.08, 1.0) * plazaPresence;

    // Continuous beds
    trafficGain.gain.setTargetAtTime(0.19 * (0.45 + 0.55 * streetFactor), t, 0.18);
    crowdGainL.gain.setTargetAtTime(0.115 * crowdPresence, t, 0.18);
    crowdGainR.gain.setTargetAtTime(0.115 * crowdPresence, t, 0.18);

    // 3. Nearest steam vent hiss
    const vents = city?.steamVents;
    if (vents && vents.length) {
      let bestD2 = Infinity;
      let bestDx = 0;
      let bestDz = 0;
      for (let i = 0; i < vents.length; i++) {
        const dx = vents[i][0] - pos.x;
        const dz = vents[i][1] - pos.z;
        const d2 = dx * dx + dz * dz + alt * alt * 0.7;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestDx = dx;
          bestDz = dz;
        }
      }
      const bestD = Math.sqrt(bestD2);
      const steamVol = clamp(1 - bestD / 22, 0, 1);
      steamGain.gain.setTargetAtTime(steamVol * steamVol * 0.16, t, 0.12);
      if (steamPan.pan) steamPan.pan.setTargetAtTime(computePan(bestDx, bestDz, rx, rz), t, 0.1);
    }

    // 4. Nearest moving yellow cab / traffic pass-by & interactive near-miss honk!
    const cars = city?.trafficCars;
    let closestMovingDist = Infinity;
    let closestDx = 0;
    let closestDz = 0;
    let closestSpeed = 0;

    if (cars && cars.length) {
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        if (!c.moving) continue;
        const cx = c.axis === 'z' ? c.fixed : c.coord;
        const cz = c.axis === 'z' ? c.coord : c.fixed;
        const dx = cx - pos.x;
        const dz = cz - pos.z;
        const hDist = Math.hypot(dx, dz);
        const dist3 = Math.hypot(hDist, alt);

        if (dist3 < closestMovingDist) {
          closestMovingDist = dist3;
          closestDx = dx;
          closestDz = dz;
          closestSpeed = c.speed;
        }

        // Interactive near-miss: if player is down in traffic right next to a moving yellow cab!
        if (startedGame && alt < 6.5 && hDist < 7.2) {
          const nextAllowed = carHonkCooldown.get(c) ?? 0;
          if (elapsed > nextAllowed && elapsed - lastReactiveHonkAt > 2.2) {
            carHonkCooldown.set(c, elapsed + rand(7, 13));
            lastReactiveHonkAt = elapsed;
            const pan = computePan(dx, dz, rx, rz);
            playTaxiHorn(pan, 0.95, Math.random() < 0.55 ? 'double' : 'doppler');
            if (elapsed - lastVoiceAt > 4.5 && Math.random() < 0.65) {
              playVoice(Math.random() < 0.72 ? 'walking' : 'traffic', pan, 0.95, 0.25);
            }
          }
        }
      }

      const passProx = clamp(1 - closestMovingDist / 26, 0, 1);
      passbyGain.gain.setTargetAtTime(passProx * passProx * 0.14 * clamp(closestSpeed / 7, 0.5, 1.3), t, 0.08);
      passbyFilter.frequency.setTargetAtTime(280 + passProx * 560, t, 0.08);
      if (passbyPan.pan) passbyPan.pan.setTargetAtTime(computePan(closestDx, closestDz, rx, rz), t, 0.08);
    }

    // 5. Hard landing & low-altitude flyby street reactions
    if (startedGame && vel) {
      if (!grounded) {
        wasAirborne = true;
        if (-vel.y > peakFallSpeed) peakFallSpeed = -vel.y;
      } else if (wasAirborne) {
        if (alt < 4.5 && peakFallSpeed > 11 && elapsed - lastLandingReactAt > 7.5 && elapsed - lastVoiceAt > 4.2) {
          lastLandingReactAt = elapsed;
          const pan = rand(-0.65, 0.65);
          if (Math.random() < 0.6) {
            playWalkingHereCombo(pan, 0.9);
          } else {
            playTaxiHorn(pan, 0.8, 'tap');
            playVoice('aerial', -pan * 0.5, 0.85, 0.22);
          }
        }
        wasAirborne = false;
        peakFallSpeed = 0;
      }

      const speed = Math.hypot(vel.x, vel.y, vel.z);
      if (!grounded && alt > 6 && alt < 24 && speed > 22 && plazaDist < 65) {
        if (elapsed - lastAerialReactAt > 18 && elapsed - lastVoiceAt > 6.5 && Math.random() < dt * 0.35) {
          lastAerialReactAt = elapsed;
          playVoice('aerial', rand(-0.7, 0.7), 0.78 * streetFactor, 0.05);
        }
      }
    }

    if (muted) return;

    // 6. Bustling Times Square ambient event director
    hornTimer -= dt;
    if (hornTimer <= 0) {
      hornTimer = startedGame ? rand(2.4, 5.6) : rand(4.0, 7.5);
      // Tie ambient horn to an actual moving car when possible for true spatial realism
      let pan = rand(-0.9, 0.9);
      let atten = rand(0.35, 0.82) * streetFactor;
      if (cars && cars.length) {
        const c = pick(cars);
        const cx = c.axis === 'z' ? c.fixed : c.coord;
        const cz = c.axis === 'z' ? c.coord : c.fixed;
        const dx = cx - pos.x;
        const dz = cz - pos.z;
        const d = Math.hypot(dx, dz, alt);
        pan = computePan(dx, dz, rx, rz);
        atten = clamp(1 - d / 120, 0.2, 0.9) * streetFactor;
      }
      playTaxiHorn(pan, atten);
    }

    voiceTimer -= dt;
    if (voiceTimer <= 0) {
      voiceTimer = startedGame ? rand(6.2, 11.5) : rand(8.5, 14.0);
      if (elapsed - lastVoiceAt > 4.2 && alt < 52) {
        const pan = rand(-0.85, 0.85);
        const atten = rand(0.62, 0.95) * clamp(1 - alt / 58, 0.25, 1.0);
        const r = Math.random();
        if (r < 0.36) {
          playWalkingHereCombo(pan, atten);
        } else if (r < 0.66) {
          playTaxiHailCombo(pan, atten);
        } else if (r < 0.84) {
          playGridlockCombo(pan, atten);
        } else {
          playVoice('street', pan, atten * 0.9, 0.05);
        }
      }
    }

    sirenTimer -= dt;
    if (sirenTimer <= 0) {
      sirenTimer = rand(18.0, 34.0);
      playSiren(rand(-0.9, 0.9), rand(0.32, 0.62) * (0.55 + 0.45 * streetFactor));
    }

    subwayTimer -= dt;
    if (subwayTimer <= 0) {
      subwayTimer = rand(16.0, 28.0);
      let subAtten = 0.5 * streetFactor;
      let subPan = rand(-0.6, 0.6);
      const entrances = city?.subwayEntrances;
      if (entrances && entrances.length) {
        let bestD = Infinity;
        for (const [sx, sz] of entrances) {
          const dx = sx - pos.x;
          const dz = sz - pos.z;
          const d = Math.hypot(dx, dz, alt);
          if (d < bestD) {
            bestD = d;
            subPan = computePan(dx, dz, rx, rz);
          }
        }
        subAtten = clamp(1 - bestD / 95, 0.28, 1.0) * streetFactor;
      }
      playSubwayRumble(subPan, subAtten);
    }

    textureTimer -= dt;
    if (textureTimer <= 0) {
      textureTimer = rand(3.5, 7.5);
      if (alt < 42) {
        const pan = rand(-0.85, 0.85);
        const atten = rand(0.45, 0.85) * streetFactor;
        const r = Math.random();
        if (r < 0.34) playBikeBell(pan, atten);
        else if (r < 0.66) playAirBrake(pan, atten);
        else if (r < 0.84) playCrosswalkChirp(pan, atten);
        else playTaxiWhistle(pan, atten * 0.8);
      }
    }
  }

  function onEnterGame() {
    init();
    startedGame = true;
    if (!startedOnce) {
      startedOnce = true;
      // Welcome the player to Times Square with an immediate bustling NYC vibe!
      hornTimer = 0.9;
      voiceTimer = 2.4;
    }
  }

  function setMuted(next) {
    muted = Boolean(next);
    if (master && ctx) {
      master.gain.setTargetAtTime(muted ? 0 : (startedGame ? 0.68 : 0.25), ctx.currentTime, 0.03);
    }
  }

  return {
    update,
    onEnterGame,
    setMuted,
    isMuted: () => muted,
    // Expose triggers for debug/testing
    playTaxiHorn,
    playWalkingHereCombo,
    playTaxiHailCombo,
    playSiren,
    playSubwayRumble,
  };
}
