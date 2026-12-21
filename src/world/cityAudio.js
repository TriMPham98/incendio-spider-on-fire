// Midtown on a rainy night. Recordings (audio/samples.js) carry the rain, crowd, wet tires, horns,
// sirens and rooftop wind; traffic hum, subway and truck brakes are synthesized.
//   street    - rain up close, tires hissing past, a low crowd, now and then a horn
//   rooftops  - the street sinks into a dull wash and the wind takes over
//   cathedral - the city shut outside: muffled, with rain drumming far up on the roof
// One-off events are rare and distant on purpose; only a near miss with a cab answers the player.

// Authentic American dual-tone car/taxi horn interval pairs (Hz)
const HORN_PAIRS = [
  [392, 494], // G4 + B4 (classic NYC Crown Vic / yellow cab)
  [415, 523], // Ab4 + C5
  [370, 466], // F#4 + Bb4
  [440, 554], // A4 + C#5
  [349, 440], // F4 + A4 (deeper SUV / town car)
];

import { onAudioReady, isMuted, setInterior } from '../audio/bus.js';
import { getSample, onSample } from '../audio/samples.js';
import { naveDepth } from './config.js';

const ROTOR_HZ = 13; // blade passes per second

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rand = (lo, hi) => lo + Math.random() * (hi - lo);

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function createCityAudio({ city } = {}) {
  let ctx = null;
  let master = null;
  let canyonFilter = null;
  let canyonTone = null;
  let slapInput = null;
  let pinkBuf = null;
  let whiteBuf = null;
  let hornCurve = null;

  // Continuous bed gain/filter handles
  let trafficGain = null;
  let trafficFilter = null;
  let rainGain = null;
  let roofRainGain = null;
  let crowdGain = null;
  let windGain = null;
  let rotorGain = null, rotorPan = null, rotorPitch = null, rotorDist = -1;
  let diveGain = null;
  let interior = 0;
  let passbyGain = null;
  let passbyFilter = null;
  let passbyPan = null;

  let startedGame = false;
  let elapsed = 0;

  // Timers & cooldowns (seconds)
  let hornTimer = 8;
  let sirenTimer = 22;
  let subwayTimer = 30;
  let textureTimer = 14;
  let passTimer = 3;
  let lastReactiveHonkAt = -10;
  let lastLandingReactAt = -10;

  // Per-car cooldown map so the same cab doesn't spam horns every frame
  const carHonkCooldown = new WeakMap();

  // Track previous airborne state for street landing reactions
  let wasAirborne = false;
  let peakFallSpeed = 0;

  function makePinkNoise(audioCtx) {
    const len = audioCtx.sampleRate * 3;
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

  function init(bus) {
    ctx = bus.ctx;

    master = ctx.createGain();
    master.gain.value = startedGame ? 0.65 : 0.24;
    master.connect(bus.buses.city);
    canyonTone = bus.canyonTone;

    // Urban canyon lowpass (opens fully at street level, softens high up between towers)
    canyonFilter = ctx.createBiquadFilter();
    canyonFilter.type = 'lowpass';
    canyonFilter.frequency.value = 14000;
    canyonFilter.Q.value = 0.5;
    canyonFilter.connect(master);

    // Echo off the facades. Tracks the city level like the dry bed.
    slapInput = ctx.createGain();
    slapInput.gain.value = 0.35 * master.gain.value;
    slapInput.connect(bus.citySend);

    pinkBuf = makePinkNoise(ctx);
    whiteBuf = bus.getWhiteNoise();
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

    // ---- Recorded beds: each starts silent and fades in from update() once its file has loaded ----
    const bed = (name, ...chain) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      onSample(name, (buffer) => {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        chain.reduce((a, b) => a.connect(b), src);
        src.start(0, Math.random() * buffer.duration);
      });
      chain[chain.length - 1].connect(g);
      return g;
    };
    const lowpass = (f) => {
      const n = ctx.createBiquadFilter();
      n.type = 'lowpass';
      n.frequency.value = f;
      return n;
    };
    rainGain = bed('rain', lowpass(7500));
    rainGain.connect(canyonFilter);
    crowdGain = bed('crowd', lowpass(2600));
    crowdGain.connect(canyonFilter);
    // These two belong to the place the hero is in, not the street, so they skip the street filter.
    windGain = bed('wind', lowpass(450));
    windGain.connect(bus.buses.city);
    roofRainGain = bed('rain', lowpass(650));
    roofRainGain.connect(bus.buses.city);
    roofRainGain.connect(bus.citySend);

    // ---- Police helicopter: blades chopping low noise, heard from its place on the patrol circle ----
    const rotorSrc = ctx.createBufferSource();
    rotorSrc.buffer = pinkBuf;
    rotorSrc.loop = true;
    const chop = ctx.createGain();
    chop.gain.value = 0.5;
    rotorPitch = ctx.createOscillator();
    rotorPitch.type = 'sawtooth';
    rotorPitch.frequency.value = ROTOR_HZ;
    const chopDepth = ctx.createGain();
    chopDepth.gain.value = 0.5;
    rotorPitch.connect(chopDepth).connect(chop.gain);
    rotorPitch.start();
    rotorGain = ctx.createGain();
    rotorGain.gain.value = 0;
    rotorPan = createPanner(0);
    rotorSrc.connect(lowpass(340)).connect(chop).connect(rotorGain).connect(rotorPan).connect(bus.buses.city);
    rotorSrc.start(0, 0.6);

    // ---- A long dive: a sub-bass swell with a heartbeat in it ----
    const diveOsc = ctx.createOscillator();
    diveOsc.frequency.value = 46;
    const beat = ctx.createGain();
    beat.gain.value = 0.55;
    const heart = ctx.createOscillator();
    heart.frequency.value = 1.9;
    const heartDepth = ctx.createGain();
    heartDepth.gain.value = 0.45;
    heart.connect(heartDepth).connect(beat.gain);
    diveGain = ctx.createGain();
    diveGain.gain.value = 0;
    diveOsc.connect(beat).connect(diveGain).connect(bus.buses.hero);
    diveOsc.start();
    heart.start();

    // ---- Bed 4: Nearest car: wet tire hiss ----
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
  }

  onAudioReady(init);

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

  // A recording placed in the street. `shape` sets fades (s) and a pan sweep for things driving by.
  function playSample(name, { pan = 0, panTo = pan, vol = 1, rate = 1, tone = 5000, echo = 1, loop = false, dur = 0, fade = 0.03, delay = 0 } = {}) {
    const buffer = getSample(name);
    if (!buffer || !ctx || ctx.state !== 'running') return false;
    const t = ctx.currentTime + 0.01 + delay;
    const length = dur || buffer.duration / rate;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    src.playbackRate.value = rate;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = tone;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vol, t + fade);
    env.gain.setValueAtTime(vol, t + Math.max(fade, length - fade));
    env.gain.linearRampToValueAtTime(0, t + length);
    const panner = createPanner(pan);
    if (panTo !== pan && panner.pan) {
      panner.pan.setValueAtTime(pan, t);
      panner.pan.linearRampToValueAtTime(panTo, t + length);
    }
    src.connect(lp).connect(env).connect(panner);
    panner.connect(canyonFilter);
    if (echo > 0) {
      const send = ctx.createGain();
      send.gain.value = echo;
      panner.connect(send).connect(slapInput);
    }
    src.start(t);
    src.stop(t + length + 0.05);
    return true;
  }

  // delay (s) schedules on the audio clock, so follow-up honks never pile up in a background tab.
  function playTaxiHorn(pan = 0, atten = 0.7, style = null, delay = 0) {
    if (!ctx || ctx.state !== 'running') return;
    const [fA, fB] = pick(HORN_PAIRS);
    const kind = style || pick(['tap', 'double', 'double', 'long', 'triple', 'doppler']);
    const t = ctx.currentTime + 0.01 + delay;
    const v = 0.14 * clamp(atten, 0.12, 1.0);

    if (getSample('horn-tap') && getSample('horn-long')) {
      const near = clamp(atten, 0.12, 1);
      const shot = { pan, vol: 0.3 * near, rate: rand(0.8, 1.08), tone: 900 + 4200 * near * near, echo: 1.6 - near };
      if (kind === 'double' || kind === 'triple') {
        playSample('horn-tap', { ...shot, fade: 0.004, delay });
        playSample('horn-long', { ...shot, fade: 0.004, delay: delay + rand(0.24, 0.34) });
      } else {
        playSample(kind === 'tap' ? 'horn-tap' : 'horn-long', { ...shot, fade: 0.004, delay });
      }
      return;
    }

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

  function playSiren(pan = 0, atten = 0.45) {
    if (!ctx || ctx.state !== 'running') return;
    // Far off and crossing town: slowed a little, dulled, mostly echo.
    const name = Math.random() < 0.25 ? 'siren-yelp' : 'siren-wail';
    const vol = 0.16 * clamp(atten, 0.15, 0.85);
    if (playSample(name, { pan, panTo: -pan * 0.6, vol, rate: rand(0.78, 0.9), tone: 1100, echo: 2, loop: true, dur: rand(9, 14), fade: 3.5 })) return;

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

  // --------------------------------------------------------- Street Scenes
  function playNearMissScene(pan = rand(-0.8, 0.8), atten = 0.85) {
    if (!ctx || ctx.state !== 'running') return;
    if (Math.random() < 0.55) {
      playBrakeScreech(pan, atten * 0.85);
    } else {
      playTaxiHorn(pan, atten * 0.8, 'tap');
    }
    // Occasional cabbie beep right back
    if (Math.random() < 0.45) playTaxiHorn(clamp(pan * 0.85, -0.9, 0.9), atten * 0.65, 'double', 0.95);
  }

  // A car going by on wet asphalt, somewhere on the avenue.
  function playWetPass(atten = 0.6) {
    const from = Math.random() < 0.5 ? -0.8 : 0.8;
    playSample(pick(['wet-pass-1', 'wet-pass-2', 'wet-pass-3']), {
      pan: from, panTo: -from, vol: 0.24 * atten, rate: rand(0.9, 1.2), tone: 1200 + 5200 * atten, echo: 0.3,
    });
  }

  // Sheet lightning over the river: a soft crack, then a long roll down the avenues.
  function playThunder({ pan = 0, delay = 1.8, strength = 0.8 } = {}) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const dur = rand(4.5, 6.5);
    const src = ctx.createBufferSource();
    src.buffer = pinkBuf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(70, t + dur);
    const env = ctx.createGain();
    const v = 0.62 * clamp(strength, 0.2, 1);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(v, t + 0.12);
    // A few swells, each lower than the last, as the echoes come back
    for (let at = 0.5, k = 0.8; at < dur - 1; at += rand(0.5, 0.9), k *= 0.74) {
      env.gain.exponentialRampToValueAtTime(v * k * 0.35, t + at);
      env.gain.exponentialRampToValueAtTime(v * k, t + at + 0.3);
    }
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const panner = createPanner(pan);
    src.connect(lp).connect(env).connect(panner);
    panner.connect(canyonFilter);
    panner.connect(slapInput);
    src.start(t, Math.random() * 2);
    src.stop(t + dur + 0.05);
  }

  // --------------------------------------------------------- Spatial Update
  function computePan(dx, dz, rightX, rightZ) {
    const dist = Math.hypot(dx, dz);
    if (dist < 0.001) return 0;
    return clamp((dx * rightX + dz * rightZ) / dist, -0.95, 0.95);
  }

  function update(dt, { pos, right, vel, grounded = true, started = false, chopper = null, dive = 0, spireCinema = 0 } = {}) {
    if (dt <= 0) return;
    elapsed += dt;
    startedGame = Boolean(started);
    if (!ctx || !pos) return;
    if (ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const alt = Math.max(0, pos.y);
    const rx = right ? right.x : 1;
    const rz = right ? right.z : 0;

    interior += (naveDepth(pos) - interior) * Math.min(1, dt * 4);
    setInterior(interior);

    // 1. Master level: a preview behind the title screen, the full city in play, shut out by the nave
    const targetMaster = (startedGame ? 0.68 : 0.3) * (1 - 0.6 * interior);
    master.gain.setTargetAtTime(targetMaster, t, 0.25);
    // Keep outdoor street one-shots out of the cathedral's stone-hall reverb.
    slapInput.gain.setTargetAtTime(0.35 * targetMaster * (1 - interior), t, 0.25);

    // 2. Height: crisp at street level, a dull wash from the rooftops
    const streetFactor = clamp(1 - (alt - 6) / 68, 0.22, 1.0);
    const openCutoff = 1400 + Math.pow(streetFactor, 1.6) * 14600;
    const cutoff = openCutoff * Math.pow(420 / openCutoff, interior);
    canyonFilter.frequency.setTargetAtTime(cutoff, t, 0.14);
    canyonTone.frequency.setTargetAtTime(openCutoff, t, 0.14);

    const crowdPresence = clamp(1 - (alt - 3) / 36, 0.04, 1.0) * clamp(1 - Math.hypot(pos.x, pos.z) / 135, 0.32, 1.0);
    const roofWind = clamp((alt - 20) / 45, 0, 1) * (1 - interior);
    const level = startedGame ? 1 : 0.45;
    trafficGain.gain.setTargetAtTime(0.19 * (0.45 + 0.55 * streetFactor), t, 0.18);
    rainGain.gain.setTargetAtTime(0.15 - 0.06 * roofWind, t, 0.3);
    crowdGain.gain.setTargetAtTime(0.11 * crowdPresence, t, 0.3);
    windGain.gain.setTargetAtTime(0.03 * (1 + 0.8 * spireCinema) * roofWind * level * (0.75 + 0.25 * Math.sin(elapsed * 0.37)), t, 0.5);
    roofRainGain.gain.setTargetAtTime(0.08 * interior * level, t, 0.4);

    diveGain.gain.setTargetAtTime(startedGame ? 0.2 * dive * dive : 0, t, 0.25);
    if (chopper) {
      const dx = chopper.x - pos.x, dz = chopper.z - pos.z;
      const dist = Math.hypot(dx, chopper.y - pos.y, dz);
      const near = clamp(1 - (dist - 30) / 190, 0, 1);
      rotorGain.gain.setTargetAtTime(0.3 * near * near * level * (0.35 + 0.65 * clamp(alt / 45, 0, 1)) * (1 - interior), t, 0.3);
      if (rotorPan.pan) rotorPan.pan.setTargetAtTime(computePan(dx, dz, rx, rz), t, 0.15);
      if (rotorDist >= 0) {
        const away = clamp((dist - rotorDist) / dt, -60, 60);
        rotorPitch.frequency.setTargetAtTime(ROTOR_HZ * 343 / (343 + away), t, 0.3);
      }
      rotorDist = dist;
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
        if (c.honk) {
          c.honk = false;
          if (startedGame && elapsed - lastReactiveHonkAt > 1.2) {
            lastReactiveHonkAt = elapsed;
            playTaxiHorn(computePan(c.x - pos.x, c.z - pos.z, rx, rz), .92, 'double');
          }
        }
        if (!c.moving || c.hidden || c.speed < 0.5) continue;
        const cx = c.x;
        const cz = c.z;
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
          }
        }
      }

      const passProx = clamp(1 - closestMovingDist / 26, 0, 1);
      passbyGain.gain.setTargetAtTime(passProx * passProx * 0.12 * clamp(closestSpeed / 7, 0.5, 1.3), t, 0.08);
      passbyFilter.frequency.setTargetAtTime(420 + passProx * 1100, t, 0.08);
      if (passbyPan.pan) passbyPan.pan.setTargetAtTime(computePan(closestDx, closestDz, rx, rz), t, 0.08);
    }

    // 5. Hard landing street SFX reactions
    if (startedGame && vel) {
      if (!grounded) {
        wasAirborne = true;
        if (-vel.y > peakFallSpeed) peakFallSpeed = -vel.y;
      } else if (wasAirborne) {
        if (alt < 4.5 && peakFallSpeed > 11 && elapsed - lastLandingReactAt > 7.5) {
          lastLandingReactAt = elapsed;
          if (interior < 0.2) playNearMissScene(rand(-0.65, 0.65), 0.8);
        }
        wasAirborne = false;
        peakFallSpeed = 0;
      }
    }

    if (isMuted()) return;

    // 6. Occasional distant events
    passTimer -= dt;
    if (passTimer <= 0) {
      passTimer = rand(5, 11);
      playWetPass(rand(0.45, 0.9) * streetFactor);
    }

    hornTimer -= dt;
    if (hornTimer <= 0) {
      hornTimer = rand(13, 30);
      // Tie the horn to a real car when possible so it comes from the right direction
      let pan = rand(-0.9, 0.9);
      let atten = rand(0.2, 0.5);
      if (cars && cars.length) {
        const c = pick(cars);
        const dx = (c.x ?? c.coord) - pos.x;
        const dz = (c.z ?? c.fixed) - pos.z;
        pan = computePan(dx, dz, rx, rz);
        atten = clamp(1 - Math.hypot(dx, dz, alt) / 130, 0.15, 0.6);
      }
      playTaxiHorn(pan, atten, pick(['tap', 'double', 'long']));
    }

    sirenTimer -= dt;
    if (sirenTimer <= 0) {
      sirenTimer = rand(45, 95);
      playSiren(rand(-0.9, 0.9), rand(0.4, 0.8));
    }

    subwayTimer -= dt;
    if (subwayTimer <= 0) {
      subwayTimer = rand(40, 75);
      if (alt < 25) playSubwayRumble(rand(-0.6, 0.6), 0.5 * streetFactor);
    }

    textureTimer -= dt;
    if (textureTimer <= 0) {
      textureTimer = rand(18, 36);
      if (alt < 42) playAirBrake(rand(-0.85, 0.85), rand(0.3, 0.6) * streetFactor);
    }
  }

  function onEnterGame() {
    startedGame = true;
  }

  return {
    update,
    onEnterGame,
    // Expose triggers for debug/testing
    /** A driver the hero just cut past leans on the horn, unless one has only now done so. */
    honkAt(car, pos, right) {
      if (elapsed - lastReactiveHonkAt < 1.2) return;
      lastReactiveHonkAt = elapsed;
      carHonkCooldown.set(car, elapsed + rand(7, 13));
      playTaxiHorn(computePan(car.x - pos.x, car.z - pos.z, right.x, right.z), 0.95, 'double');
    },
    playThunder,
    playTaxiHorn,
    playNearMissScene,
    playWetPass,
    playSiren,
    playSubwayRumble,
  };
}
