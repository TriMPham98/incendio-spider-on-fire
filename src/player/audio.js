import { onAudioReady, setMuted as busSetMuted, isMuted as busIsMuted, setDuck } from '../audio/bus.js';

// Procedural WebAudio for the hero (no asset files). Rides the shared mixer in
// src/audio/bus.js; nothing plays until the first user gesture creates the context.
//
// Continuous layers (driven every frame by update()):
//   body  - low air pressure (70-240 Hz): swells on dives and at the G-loaded bottom of a swing
//   rush  - silky stereo mid rush (450-1250 Hz, L/R decorrelated) that leans with carves
//   skim  - tight close-pass surge when threading low over the street
//   line  - character-tinted rope strain under tension
//   reel  - dual-strand zip reel while yanking toward an anchor
//   slide - asphalt/facade grit friction during high-speed slides and hard wall-cling skids
// Rope creaks are sparse grains fired by update() while the line is loaded.
//
// createAudio({ role }) also voices everyone else: 'other' is a remote player (one-shots only,
// placed with setSpatial), 'ui' plays character signatures in the menus.

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const jitter = (amt = 0.05) => 1 + (Math.random() * 2 - 1) * amt;

const WIND = {
  // Keep every wind layer steady: fast gain or pitch wobble here reads as buffeting.
  BODY: 0.42,     // peak gain of the low air-pressure layer
  RUSH: 0.3,      // peak gain of each stereo rush band
  SKIM: 0.45,     // peak gain of the street-skim surge
  REEL: 0.6,      // zip reel level
  SLIDE: 0.24,    // ground slide / wall skid friction bed
  DUCK_DB: 5,     // how far the city bed sinks at full swing speed
};

// The wind dips briefly under each web shot (and air jumps) so transients read at any speed.
// Shots chained closer than CHAIN_T dip less, so fast swinging doesn't pump.
const SHOT_DUCK = { AIR: 10, BODY: 5, CHAIN: 0.6, CHAIN_T: 0.8, HOLD: 0.17, TAU: 0.11 }; // dB, dB, scale, s, s, s
const dbGain = (db) => Math.pow(10, -db / 20);

// Rope strain character: filtered-noise band (Hz, Q), level, and how it moves.
const LINE = {
  incendio: { f: 720, q: 4, g: 0.32 },
  prowler: { f: 265, q: 4, g: 0.48, groan: true },
  peter: { f: 1150, q: 6, g: 0.3 },
  noir: { f: 200, q: 5, g: 0.6, groan: true },        // heavy cable groan
  gwen: { f: 2600, q: 14, g: 0.24 },                  // silk hum
  miles: { f: 3300, q: 2.5, g: 0.2, crackle: true },  // faint bio-electric crackle
};

// Soles: thud and tap pitch, level, and how sharp the tap is.
const SOLE = {
  incendio: { thud: 88, tap: 1300, g: 1.0, hard: 0.52 },
  prowler: { thud: 74, tap: 1290, g: 1.05, hard: 0.92 },
  peter: { thud: 98, tap: 1500, g: 0.86, hard: 0.44 },  // thin athletic suit soles
  miles: { thud: 84, tap: 1080, g: 1.0, hard: 0.48 },   // grippy rubber sneakers
  gwen: { thud: 126, tap: 2100, g: 0.68, hard: 0.36 },  // pointe slippers, light on the toes
  noir: { thud: 68, tap: 1780, g: 1.18, hard: 0.95 },   // heavy leather heels
};

// Web-shot shapes. Each changes the gesture itself (direction, length, focus), not just the pitch.
//   f0 > f1 sweeps down; snap = when the consonant lands (s); cord = carrier rise; puff = air weight
const SHOTS = [
  { f0: 880, f1: 2900, q: 2.0, len: 0.085, snap: 0.010, cord: 1.0, puff: 1.0 },  // classic rising thwip
  { f0: 1500, f1: 3200, q: 2.7, len: 0.062, snap: 0.004, cord: 1.25, puff: 0.7 }, // tight flick
  { f0: 2700, f1: 1150, q: 1.9, len: 0.078, snap: 0.000, cord: 0.8, puff: 1.2 },  // spit-out, falling
  { f0: 700, f1: 2300, q: 1.6, len: 0.105, snap: 0.026, cord: 0.9, puff: 1.35 },  // long pull, late snap
  { f0: 1150, f1: 2600, q: 3.3, len: 0.072, snap: 0.018, cord: 1.1, puff: 0.85 }, // nasal, narrow
];

const PITCH = { prowler: 0.84, incendio: 1.0, gwen: 1.22, noir: 0.78, miles: 1.06, peter: 1.12 };

export const HEARING = 110; // m beyond which other players are silent
let shared = null; // noise buffers and curves, built once for every voice

export function createAudio({ role = 'hero', surfaces = null } = {}) {
  const isHero = role === 'hero';
  let ctx = null;
  let master, wetIn, noiseBuf, whiteBuf, airBuf, satCurve;
  let airBus, bodyBus; // wind layers, dipped under web shots & air jumps
  let windSpeed = 0, lastDuck = -10, shotBag = [], lastShot = -1;
  let body, rush, skim, line, reel, slide;
  let farFilter = null, farPan = null;
  let slowSpeed = 0, creakT = 0, wasSwinging = false, awaitingLoad = false;
  let pendingFire = null;
  let lineProfile = null;
  let zipT = 0, nadirCd = 0, lastNadir = 0, crackleT = 0, crackleMul = 1;

  const ready = () => Boolean(ctx && ctx.state === 'running');

  function pinkInto(d, len) {
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25;
    }
  }

  function makeNoise() {
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    pinkInto(buf.getChannelData(0), len);
    return buf;
  }

  function makeWhite() {
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.45;
    return buf;
  }

  function makeSatCurve() {
    const n = 512;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = Math.tanh(x * 1.85);
    }
    return curve;
  }

  // Long stereo pink noise with independent L/R channels and a crossfaded loop point (no seam).
  function makeAir(seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const fade = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    const tmp = new Float32Array(len + fade);
    for (let c = 0; c < 2; c++) {
      pinkInto(tmp, len + fade);
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = tmp[i];
      for (let i = 0; i < fade; i++) { // blend the overrun tail into the head
        const k = i / fade;
        d[i] = tmp[i] * Math.sin(k * Math.PI * 0.5) + tmp[len + i] * Math.cos(k * Math.PI * 0.5);
      }
    }
    return buf;
  }

  function loop(buf, rate = 1) {
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true; src.playbackRate.value = rate;
    src.start(0, Math.random() * buf.duration);
    return src;
  }

  function filter(type, f, q) {
    const n = ctx.createBiquadFilter();
    n.type = type; n.frequency.value = f; n.Q.value = q;
    return n;
  }

  function gain(v = 0) {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  }

  // slow random-ish wobble on an AudioParam (sum of two incommensurate sines)
  function wobble(param, depth, r1, r2) {
    for (const r of [r1, r2]) {
      const o = ctx.createOscillator();
      o.frequency.value = r;
      const d = gain(depth * 0.5);
      o.connect(d).connect(param);
      o.start();
    }
  }

  function init(bus) {
    ctx = bus.ctx;
    master = gain(0.7);
    wetIn = gain(1);
    wetIn.connect(bus.canyonSend);
    shared ??= { noise: makeNoise(), white: makeWhite(), curve: makeSatCurve() };
    noiseBuf = shared.noise;
    whiteBuf = shared.white;
    satCurve = shared.curve;
    if (role === 'ui') {
      master.connect(bus.buses.ui);
      return;
    }
    if (role === 'other') {
      farFilter = filter('lowpass', 14000, 0.5);
      farPan = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
      master.gain.value = wetIn.gain.value = 0; // silent until setSpatial places it
      master.connect(farFilter).connect(farPan).connect(bus.buses.others);
      return;
    }
    master.connect(bus.buses.hero);
    airBus = gain(1);
    airBus.connect(master);
    bodyBus = gain(1);
    bodyBus.connect(master);
    airBuf = makeAir(4.2);

    // body: low air pressure
    {
      const f = filter('lowpass', 90, 0.7);
      const g = gain();
      loop(airBuf, 0.87).connect(f).connect(g).connect(bodyBus);
      body = { f, g };
    }
    // rush: L and R bands from independent noise channels, each with its own turbulence
    {
      const src = loop(airBuf);
      const split = ctx.createChannelSplitter(2);
      const merge = ctx.createChannelMerger(2);
      src.connect(split);
      const fL = filter('bandpass', 600, 0.8), fR = filter('bandpass', 680, 0.8);
      const gL = gain(1), gR = gain(1);
      split.connect(fL, 0); split.connect(fR, 1);
      fL.connect(gL).connect(merge, 0, 0);
      fR.connect(gR).connect(merge, 0, 1);
      wobble(fL.detune, 120, 0.11, 0.23);
      wobble(fR.detune, 120, 0.13, 0.19);
      const turb = gain(1);
      wobble(turb.gain, 0.08, 0.13, 0.29);
      const g = gain();
      merge.connect(turb).connect(filter('lowpass', 2800, 0.7)).connect(g).connect(airBus);
      rush = { fL, fR, gL, gR, g };
    }
    // skim: close-pass street surge
    {
      const f = filter('bandpass', 1100, 1.4);
      wobble(f.detune, 70, 0.6, 1.1);
      const g = gain();
      loop(airBuf, 1.07).connect(f).connect(g).connect(airBus);
      skim = { f, g };
    }
    // line: rope strain (band + level set per character)
    {
      const f = filter('bandpass', 720, 4);
      const g = gain();
      loop(airBuf, 0.94).connect(f).connect(g).connect(airBus);
      wobble(f.detune, 60, 0.7, 1.9);
      line = { f, g };
    }
    // reel: two strands an interval apart for the zip
    {
      const src = loop(airBuf, 1.13);
      const f1 = filter('bandpass', 700, 3), f2 = filter('bandpass', 1050, 3.5);
      const g = gain();
      src.connect(f1).connect(g);
      src.connect(f2).connect(g);
      g.connect(airBus);
      reel = { f1, f2, g };
    }
    // slide: concrete / facade friction scrape on high-speed slides and hard wall skids
    {
      const src = loop(noiseBuf, 1.03);
      const f = filter('bandpass', 950, 1.4);
      const grit = filter('highpass', 1900, 0.7);
      const gritG = gain(0.28);
      wobble(f.detune, 140, 2.3, 5.1);
      const g = gain();
      src.connect(f).connect(g);
      src.connect(grit).connect(gritG).connect(g);
      g.connect(master);
      slide = { f, g };
    }

    if (pendingFire) { fire(...pendingFire); pendingFire = null; }
  }

  onAudioReady(init);

  function sendWet(node, amount) {
    if (amount <= 0) return;
    const s = gain(amount);
    node.connect(s).connect(wetIn);
  }

  // output for a one-shot placed left/right, optionally gliding to a second position
  function panned(from, to = from, dur = 0, at = 0) {
    if (!ctx.createStereoPanner) return master;
    const p = ctx.createStereoPanner();
    const t = ctx.currentTime + at;
    p.pan.setValueAtTime(clamp(from, -0.85, 0.85), t);
    if (dur > 0) p.pan.linearRampToValueAtTime(clamp(to, -0.85, 0.85), t + dur);
    p.connect(master);
    return p;
  }

  // Dip the wind for `hold` seconds. Each dip starts from wherever the gain currently is
  // (setTargetAtTime), so overlapping shots never stack deeper or snap back up.
  function duckWind(scale, hold, tau) {
    if (!isHero) return;
    const t = ctx.currentTime;
    const k = scale * clamp01(windSpeed / 25);
    if (k <= 0.01) return;
    for (const [node, db] of [[airBus, SHOT_DUCK.AIR], [bodyBus, SHOT_DUCK.BODY]]) {
      node.gain.cancelScheduledValues(t);
      node.gain.setTargetAtTime(dbGain(db * k), t, 0.004);
      node.gain.setTargetAtTime(1, t + hold, tau);
    }
  }

  // attack (s) overrides the default soft swell (a quarter of dur) for sounds that need a hard edge
  function noiseShot(dur, f0, f1, vol, q = 1.2, at = 0, wet = 0, type = 'bandpass', attack = 0, out = master, useWhite = false) {
    const buf = useWhite ? whiteBuf : noiseBuf;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    const t = ctx.currentTime + at;
    const sf0 = Math.max(25, f0);
    const sf1 = Math.max(25, f1);
    f.frequency.setValueAtTime(sf0, t);
    f.frequency.exponentialRampToValueAtTime(sf1, t + dur);
    const g = ctx.createGain();
    const peak = Math.max(0.0002, vol);
    g.gain.setValueAtTime(0.0001, t);
    if (attack > 0) {
      const a = Math.min(attack, dur * 0.45);
      g.gain.linearRampToValueAtTime(peak, t + a);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.015), t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 0.008);
    } else {
      g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 0.008);
    }
    src.connect(f).connect(g).connect(out);
    sendWet(g, wet);
    const maxOff = Math.max(0, buf.duration - dur - 0.08);
    src.start(t, Math.random() * maxOff, dur + 0.04);
  }

  function tone(type, f0, f1, vol, attack, dur, at = 0, wet = 0, out = master, filterCfg = null) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + Math.max(0.005, dur * 0.82));
    const peak = Math.max(0.0002, vol);
    const a = Math.max(0.002, Math.min(attack, dur * 0.45));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.006);
    let head = o;
    if (filterCfg) {
      const flt = ctx.createBiquadFilter();
      flt.type = filterCfg.type || 'lowpass';
      flt.frequency.setValueAtTime(Math.max(40, filterCfg.f0 ?? filterCfg.f ?? 1200), t);
      if (filterCfg.f1) flt.frequency.exponentialRampToValueAtTime(Math.max(40, filterCfg.f1), t + dur);
      flt.Q.value = filterCfg.q ?? 1.0;
      head.connect(flt);
      head = flt;
    }
    head.connect(g).connect(out);
    sendWet(g, wet);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // Warm punchy body thump with gentle harmonic saturation (no brittle click or flat sine)
  function bodyThud(f0, f1, vol, dur, at = 0, wet = 0, out = master) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(Math.max(30, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(24, f1), t + dur * 0.78);
    const shaper = ctx.createWaveShaper();
    shaper.curve = satCurve;
    const g = ctx.createGain();
    const peak = Math.max(0.0002, vol);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.006);
    o.connect(shaper).connect(g).connect(out);
    sendWet(g, wet);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // --------------------------------------------------- Character Texture Primitives

  // Miles: organic bio-electric Venom crackle (short high-Q white-noise sparks + filtered micro-arc)
  function crackleBurst(count, span, vol, at = 0, out = master, wet = 0) {
    for (let i = 0; i < count; i++) {
      const dt = at + (i / Math.max(1, count)) * span + Math.random() * 0.018;
      const fStart = (2200 + Math.random() * 2000);
      const fEnd = fStart * (0.45 + Math.random() * 0.25);
      const d = 0.014 + Math.random() * 0.02;
      noiseShot(d, fStart, fEnd, vol * jitter(0.22), 3.6 + Math.random() * 2.5, dt, wet * 0.4, 'bandpass', 0.0015, out, true);
    }
    // Tight resonant arc snap (bandpassed sawtooth — sounds electric, never like an 8-bit laser)
    tone('sawtooth', 880 * jitter(0.12), 210 * jitter(0.1), vol * 0.34, 0.004, Math.min(0.13, span + 0.04), at, wet * 0.5, out, {
      type: 'bandpass', f0: 2100, f1: 720, q: 2.2,
    });
  }

  // Incendio: pressurized flame whoosh + tiny crackling ember pops
  function emberBurst(count, span, vol, at = 0, out = master, wet = 0) {
    noiseShot(span + 0.08, 320 * jitter(0.08), 1650 * jitter(0.1), vol * 0.75, 1.3, at, wet, 'bandpass', 0.012, out, false);
    for (let i = 0; i < count; i++) {
      const dt = at + 0.01 + Math.random() * span;
      const f = 2400 + Math.random() * 2000;
      noiseShot(0.012 + Math.random() * 0.014, f, f * 0.65, vol * 0.36 * jitter(0.25), 5.0, dt, 0, 'bandpass', 0.0012, out, true);
    }
  }

  // Gwen: airy satin/silk ribbon flutter + delicate breathy overtone (never coin-pickup chimes)
  function silkFlutter(dur, f0, f1, vol, at = 0, out = master, wet = 0) {
    noiseShot(dur, f0, f1, vol, 2.8, at, wet, 'bandpass', Math.min(0.018, dur * 0.14), out, true);
    noiseShot(dur * 0.85, f0 * 1.45, Math.min(4400, f1 * 1.2), vol * 0.42, 4.2, at + 0.014, wet * 0.7, 'bandpass', 0.015, out, true);
    // Soft breathy resonant whisper — lowpassed triangle tucked well underneath the silk air
    tone('triangle', 640 * jitter(0.06), 880 * jitter(0.06), vol * 0.12, 0.025, dur * 0.75, at + 0.01, wet * 0.5, out, {
      type: 'lowpass', f0: 1500, f1: 2200, q: 0.7,
    });
  }

  // Noir: heavy leather trenchcoat snap + damped low-mid weight
  function leatherSnap(vol, at = 0, out = master, wet = 0) {
    noiseShot(0.09, 980 * jitter(0.08), 260, vol * 0.85, 1.1, at, wet, 'bandpass', 0.004, out, false);
    noiseShot(0.042, 2200 * jitter(0.08), 750, vol * 0.48, 1.6, at, wet * 0.5, 'bandpass', 0.002, out, true);
    bodyThud(118 * jitter(0.06), 46, vol * 0.36, 0.14, at, wet * 0.4, out);
  }

  // Athletic suit/air displacement for leaps, rolls, mantles, swings
  function clothWhoosh(dur, f0, f1, vol, at = 0, out = master, wet = 0) {
    noiseShot(dur, f0, f1, vol, 1.15, at, wet, 'bandpass', Math.min(0.018, dur * 0.15), out, false);
  }

  // What the contact was made on, layered over the character's own sole or palm.
  function contact(surface, level, out = master, at = 0) {
    const v = level * jitter(0.15);
    const p = jitter(0.1);
    const grains = (count, span, f0, f1, vol, q) => {
      for (let i = 0; i < count; i++) {
        const f = f0 + Math.random() * (f1 - f0);
        noiseShot(0.012 + Math.random() * 0.01, f, f * 0.7, vol * jitter(0.4), q, at + 0.004 + Math.random() * span, 0, 'bandpass', 0.0015, out, true);
      }
    };
    if (surface === 'asphalt' || surface === 'concrete') { // rain-wet: a flat slap, then droplets
      const wet = surface === 'asphalt' ? 1 : 0.6;
      noiseShot(0.07, 2700 * p, 1100, 0.2 * v * wet, 0.9, at + 0.003, 0.03, 'bandpass', 0.005, out, true);
      grains(wet === 1 ? 3 : 1, 0.12, 2600, 4200, 0.09 * v, 6);
    } else if (surface === 'roof') { // gravel
      grains(5, 0.065, 1200, 2900, 0.17 * v, 2.6);
    } else if (surface === 'metal') { // sheet metal: a dull rattle, the ring only a trace
      noiseShot(0.06, 1250 * p, 620, 0.2 * v, 2.4, at, 0.06, 'bandpass', 0.0015, out, true);
      grains(3, 0.07, 1700, 3100, 0.1 * v, 5);
      tone('sine', 587 * p, 575, 0.025 * v, 0.003, 0.14, at, 0.04, out);
    } else if (surface === 'glass') { // pane: flat slap and a faint squeak of grip, no pitch
      noiseShot(0.04, 820 * p, 380, 0.22 * v, 0.9, at, 0.04, 'bandpass', 0.0015, out, true);
      noiseShot(0.05, 2300 * p, 2900 * p, 0.05 * v, 5, at + 0.015, 0, 'bandpass', 0.012, out, true);
    } else if (surface === 'stone') { // hard and dry, the room does the rest
      noiseShot(0.03, 1700 * p, 700, 0.22 * v, 1, at, 0.2, 'bandpass', 0.0015, out, true);
    } else { // brick
      noiseShot(0.05, 1050 * p, 480, 0.17 * v, 1.1, at, 0.05, 'bandpass', 0.002, out, true);
      grains(2, 0.05, 1500, 2600, 0.1 * v, 3);
    }
  }

  // Web gripping a wall. Deliberately unpitched: any short tone here reads as a struck pipe.
  // A wet slap, the silk spreading and sticking, then fibres tightening as the line goes taut.
  function webGrip(level, weight, at, wet, out) {
    const p = jitter(0.12);
    noiseShot(0.038, 1250 * p, 420, 0.8 * level, 0.8, at, wet, 'bandpass', 0.0015, out, false);
    noiseShot(0.085, 2100 * p, 850, 0.26 * level, 0.8, at + 0.008, wet * 0.4, 'bandpass', 0.008, out, true);
    noiseShot(0.11 + 0.05 * weight, 170, 60, (0.8 + 0.5 * weight) * level, 0.6, at, 0, 'lowpass', 0.003, out, false);
    const fibres = 5 + Math.round(4 * weight);
    let when = at + 0.03;
    for (let i = 0; i < fibres; i++) { // quickening ticks: tension building, not a note
      const f = (1000 + 900 * (i / fibres)) * jitter(0.25);
      noiseShot(0.012, f, f * 0.75, (0.1 + 0.16 * (i / fibres)) * level, 2.2, when, 0, 'bandpass', 0.0015, out, true);
      when += (0.026 - 0.015 * (i / fibres)) * jitter(0.3);
    }
  }

  // short elastic stretch/friction burst in the character's rope band
  function strain(profile, amount, at = 0) {
    const L = LINE[profile] || LINE.incendio;
    const a = clamp01(amount);
    if (a < 0.05) return;
    noiseShot(0.2 + a * 0.12, L.f * 0.8, L.f * 1.35, L.g * Math.sqrt(L.q) * 0.35 * a, L.q * 0.6, at);
    if (L.groan) tone('triangle', 92, 64, 0.12 * a, 0.03, 0.32, at, 0, master, { type: 'lowpass', f: 340 });
    if (L.crackle) crackleBurst(3, 0.12, 0.12 * a, at + 0.015, master, 0);
  }

  // Mechanical wrist-shooter trigger: a dry little click, different hardware per character
  function wristClick(profile, pitch, vol, out, at = 0) {
    const isNoir = profile === 'noir' || profile === 'prowler'; // heavy hardware
    noiseShot(0.011, (isNoir ? 1900 : 2700) * jitter(0.12), isNoir ? 1000 : 1600, vol * 1.1, 1.9, at, 0, 'bandpass', 0.0012, out, true);
    tone('triangle', (isNoir ? 1150 : 1950) * pitch * jitter(0.08), (isNoir ? 620 : 1150) * pitch, vol * 0.7, 0.0015, 0.016, at, 0, out, {
      type: 'lowpass', f: 3200,
    });
    if (profile === 'peter') {
      noiseShot(0.009, 3000 * jitter(0.08), 2000, vol * 0.65, 2.4, at + 0.007, 0, 'bandpass', 0.001, out, true);
    } else if (isNoir) {
      tone('triangle', 520 * jitter(0.06), 240, vol * 0.7, 0.002, 0.022, at, 0, out, { type: 'lowpass', f: 1100 });
    }
  }

  // Every shape once in random order, never the same one across a reshuffle.
  function nextShot() {
    if (!shotBag.length) {
      shotBag = SHOTS.map((_, i) => i).sort(() => Math.random() - 0.5);
      if (shotBag[shotBag.length - 1] === lastShot) shotBag.reverse();
    }
    lastShot = shotBag.pop();
    return SHOTS[lastShot];
  }

  // The web-shot itself (reused by fire(), webPull cast, Peter's air jump & Web Blossom). Short and
  // dry: a little air weight, one focused sweep, one consonant, and the cord singing under it.
  function thwipWhip(profile, pitch, lvl, out, at = 0, opts = {}) {
    const { scale = 1.0, short = false, wet = 0.08 } = opts;
    if (profile === 'prowler') { grappleShot(pitch, lvl * scale, out, at, wet); return; }
    const S = nextShot();
    const cap = (f) => Math.min(f, 3500);
    const dur = S.len * (short ? 0.75 : 1) * jitter(0.1);
    const v = lvl * scale;

    noiseShot(0.05, 420 * pitch, 160, 0.4 * S.puff * v, 0.7, at, 0, 'lowpass', 0.003, out, false);
    noiseShot(dur, cap(S.f0 * pitch), cap(S.f1 * pitch * jitter(0.08)), 1.15 * v, S.q, at, wet, 'bandpass', 0.003, out, false);
    noiseShot(0.026, cap(2700 * pitch * jitter(0.1)), 1500, 0.42 * v, 2.2, at + S.snap, wet * 0.5, 'bandpass', 0.0015, out, true);
    const cord = 430 * pitch * S.cord * jitter(0.06);
    tone('triangle', cord, cord * (S.f1 > S.f0 ? 3.3 : 1.7), 0.12 * v, 0.004, dur * 1.1, at, wet * 0.4, out, { type: 'lowpass', f: 2600 });

    // character signature riding the shot
    if (profile === 'miles') {
      crackleBurst(2, 0.06, 0.15 * v, at + 0.012, out, wet * 0.4);
    } else if (profile === 'gwen') {
      noiseShot(dur * 0.9, 1800, 3300, 0.2 * v, 4.5, at + 0.008, wet * 0.6, 'bandpass', 0.006, out, true);
    } else if (profile === 'noir') {
      noiseShot(dur * 1.05, 420, 1150, 0.36 * v, 1.5, at + 0.004, wet * 0.5, 'bandpass', 0.005, out, false);
      bodyThud(145 * jitter(0.06), 66, 0.16 * v, 0.09, at + 0.006, 0, out);
    } else if (profile === 'incendio') {
      emberBurst(1, 0.04, 0.16 * v, at + 0.01, out, 0);
    }
  }

  // Prowler's gauntlet launcher: a pneumatic punch, then steel cable paying out off the spool.
  function grappleShot(pitch, v, out, at, wet) {
    bodyThud(118 * pitch * jitter(0.05), 44, 0.34 * v, 0.09, at, 0, out);
    noiseShot(0.04, 900 * pitch, 260, 0.62 * v, 0.9, at, wet * 0.5, 'lowpass', 0.001, out, false);
    noiseShot(0.17 * jitter(0.1), 1400 * pitch, 3100 * pitch, 0.5 * v, 6, at + 0.012, wet, 'bandpass', 0.006, out, true);
    tone('sawtooth', 330 * pitch * jitter(0.05), 520 * pitch, 0.045 * v, 0.008, 0.16, at + 0.01, wet * 0.4, out, { type: 'lowpass', f: 1600 });
  }

  // The grapple's talons biting into stone or steel: a hard bright clank with a short ring.
  function talonBite(level, weight, at, wet, out) {
    const p = jitter(0.08);
    noiseShot(0.022, 3300 * p, 2100, 0.75 * level, 2.6, at, wet, 'bandpass', 0.0008, out, true);
    tone('triangle', 1760 * p, 1520 * p, 0.09 * level, 0.001, 0.12, at, wet, out, { type: 'bandpass', f: 1800, q: 3 });
    tone('triangle', 2630 * p, 2380 * p, 0.05 * level, 0.001, 0.08, at + 0.002, wet, out, { type: 'bandpass', f: 2600, q: 3 });
    noiseShot(0.1 + 0.05 * weight, 170, 60, (0.7 + 0.5 * weight) * level, 0.6, at, 0, 'lowpass', 0.003, out, false);
  }

  // ----------------------------------------------------------------- Web Shots

  // Three-part THWIP: wrist valve click -> pressurized line whip -> anchor latch (SWING.FIRE_TIME).
  // opts.zip swaps the whip for a staggered twin-wrist zip launch; opts.dist (m) pushes far latches
  // into the stereo canyon; opts.side (-1 left, 1 right) is the firing hand; opts.anchorPan (-1..1).
  function fire(profile = 'incendio', heavyCatch = 0, opts = {}) {
    if (!ctx) { if (isHero) pendingFire = [profile, heavyCatch, opts]; return; }
    if (!ready()) return;
    const { zip = false, dist = 25, side = 0, anchorPan = 0, latchTime = 0.08, anchor = null } = opts;
    const t = ctx.currentTime;
    const chained = t - lastDuck < SHOT_DUCK.CHAIN_T;
    const basePitch = PITCH[profile] || 1;
    const pitch = clamp(basePitch * jitter(0.065) * (chained ? 1.03 : 1), basePitch * 0.9, basePitch * 1.1);
    const LATCH = clamp(latchTime, 0.04, 0.42);
    const LEAD = 0.005; // let the wind start dipping before the whip lands

    duckWind(chained ? SHOT_DUCK.CHAIN : 1, Math.max(SHOT_DUCK.HOLD, LATCH + 0.09), SHOT_DUCK.TAU);
    lastDuck = t;

    const hand = zip ? 0 : side;
    const lvl = jitter(0.09) * (chained ? 0.9 : 1);

    // 1 + 2. Wrist click & line whip
    if (zip) {
      // Staggered dual-wrist zip thwip (L & R subtly separated in stereo, pulling to center)
      const outL = panned(-0.32, -0.06, 0.18);
      const outR = panned(0.32, 0.06, 0.18, 0.022);
      wristClick(profile, pitch, 0.22, outL, 0);
      wristClick(profile, pitch * 1.04, 0.19, outR, 0.022);
      thwipWhip(profile, pitch * 0.94, lvl, outL, LEAD, { scale: 0.95, wet: 0.06 });
      thwipWhip(profile, pitch * 1.05, lvl, outR, LEAD + 0.024, { scale: 0.75, wet: 0.06 });
    } else {
      const out = panned(hand * 0.48 + (Math.random() - 0.5) * 0.1, hand * 0.16, 0.12);
      wristClick(profile, pitch, 0.24, out, 0);
      thwipWhip(profile, pitch, lvl, out, LEAD, { scale: 1.0, wet: 0.09 });
    }

    // 3. The catch. Far webs land softer and duller, with a little more street around them.
    const far = clamp01((dist - 10) / 70);
    const weight = clamp01(heavyCatch);
    const lv = (zip ? 1.15 : 1) * (1 - 0.35 * far);
    const wet = 0.04 + 0.1 * far;
    const spot = panned(clamp(anchorPan * 0.6 + hand * 0.12, -0.65, 0.65), undefined, 0, LATCH);
    (profile === 'prowler' ? talonBite : webGrip)(lv, weight, LATCH, wet, spot);
    if (surfaces && anchor) contact(surfaces.wall(anchor), 0.6 * lv, spot, LATCH);
    if (weight > 0.25) strain(profile, weight, LATCH + 0.02);
  }

  // The moment the rope takes the hero's weight: a deep tug through the body and a creak.
  function takeWeight(profile, tension, speed) {
    const k = clamp01(0.35 + 0.4 * tension + speed / 90);
    bodyThud(92 * jitter(0.06), 36, 0.42 * k, 0.28, 0, 0.06, master);
    clothWhoosh(0.16, 300, 900, 0.24 * k, 0.01, master, 0.04);
    strain(profile, 0.55 * k, 0.015);
    creakT = 0;
  }

  // Fire pressed with nothing in reach: mechanical click + downward puff of air, no latch.
  function miss(profile = 'incendio', opts = {}) {
    if (!ready()) return;
    const pitch = (PITCH[profile] || 1) * jitter(0.07);
    const out = opts.side ? panned(opts.side * 0.4) : master;
    wristClick(profile, pitch, 0.19, out, 0);
    noiseShot(0.095, 1550 * pitch, 560, 0.56, 1.25, 0.006, 0, 'bandpass', 0.004, out, false);
    tone('triangle', 820 * pitch, 410, 0.08, 0.004, 0.07, 0.006, 0, out, { type: 'lowpass', f: 1800 });
  }

  // Zip arrival vault over a roof edge: boot scuff + athletic push-off + cloth flick.
  function vault(profile = 'incendio') {
    if (!ready()) return;
    const S = SOLE[profile] || SOLE.incendio;
    const p = jitter(0.07);
    noiseShot(0.065, S.tap * 1.15 * p, 460, 0.28 * S.g, 1.1, 0, 0.08, 'bandpass', 0.003, master, false);
    bodyThud(S.thud * 1.55 * p, S.thud * 0.72 * p, 0.3 * S.g, 0.12, 0.01, 0.09, master);
    clothWhoosh(0.15, 780, 2400, 0.22, 0.032, master, 0.05);
  }

  // Crisp, quiet mechanical wrist-lock / silk-chime double-tick when entering Point Launch window
  function pointLaunchReady(profile = 'incendio') {
    if (!ready()) return;
    const pitch = (PITCH[profile] || 1) * jitter(0.04);
    wristClick(profile, pitch * 1.12, 0.14, master, 0);
    wristClick(profile, pitch * 1.24, 0.11, master, 0.042);
    noiseShot(0.075, 3200 * pitch, 4200, 0.16, 2.2, 0.036, 0.08, 'highpass', 0.008, master, true);
    tone('triangle', 1480 * pitch, 1760 * pitch, 0.045, 0.008, 0.085, 0.04, 0.08, master, {
      type: 'highpass', f: 1100, q: 0.9,
    });
  }

  // Dry web-shooter click + weak air sputter when trying to fire with empty/reloading cartridges
  function webDry(profile = 'incendio', { side = 0 } = {}) {
    if (!ready()) return;
    const pitch = (PITCH[profile] || 1) * jitter(0.05);
    const out = panned(side * 0.28);
    wristClick(profile, pitch * 0.84, 0.22, out, 0);
    noiseShot(0.045, 1900 * pitch, 650, 0.14, 2.4, 0.008, 0.02, 'bandpass', 0.002, out, true);
    tone('triangle', 320 * pitch, 175 * pitch, 0.06, 0.002, 0.048, 0, 0, out, { type: 'lowpass', f: 900 });
  }

  // Cartridge eject latch + brief decompression hiss when Web Fluid hits 0
  function webReloadStart(profile = 'incendio') {
    if (!ready()) return;
    const pitch = (PITCH[profile] || 1) * jitter(0.04);
    wristClick(profile, pitch * 0.9, 0.18, panned(-0.22), 0);
    wristClick(profile, pitch * 0.78, 0.14, panned(0.22), 0.038);
    noiseShot(0.11, 2800 * pitch, 1200, 0.14, 1.8, 0.02, 0.03, 'bandpass', 0.006, master, true);
  }

  // Crisp mechanical snap-lock + pressurized prime when fresh web cartridge seats
  function webReloadDone(profile = 'incendio') {
    if (!ready()) return;
    const pitch = (PITCH[profile] || 1) * jitter(0.03);
    wristClick(profile, pitch * 1.15, 0.2, panned(-0.18), 0);
    wristClick(profile, pitch * 1.32, 0.22, panned(0.18), 0.045);
    noiseShot(0.075, 1400 * pitch, 3400 * pitch, 0.18, 2.0, 0.042, 0.05, 'bandpass', 0.004, master, true);
    tone('triangle', 680 * pitch, 1020 * pitch, 0.05, 0.004, 0.08, 0.048, 0.06, master, { type: 'bandpass', f: 1400, q: 1.2 });
  }

  // Subtle character-textured lift when Combat Focus reaches 100% (Special Ready)
  function focusReady(profile = 'incendio') {
    if (!ready()) return;
    const pitch = PITCH[profile] || 1;
    if (profile === 'miles') {
      crackleBurst(4, 0.14, 0.22, 0, master, 0.08);
      tone('triangle', 523.25, 783.99, 0.065, 0.01, 0.22, 0.02, 0.1, master, { type: 'lowpass', f: 2200 });
    } else if (profile === 'gwen') {
      silkFlutter(0.22, 1100, 3600, 0.22, 0, master, 0.1);
      tone('sine', 659.25, 987.77, 0.06, 0.012, 0.24, 0.02, 0.12, master);
    } else if (profile === 'noir') {
      leatherSnap(0.28, 0, master, 0.08);
      tone('sawtooth', 196, 293.66, 0.06, 0.015, 0.24, 0.02, 0.1, master, { type: 'lowpass', f0: 540, f1: 880, q: 1.2 });
    } else if (profile === 'peter') {
      tone('triangle', 440, 659.25, 0.06, 0.01, 0.22, 0, 0.1, panned(-0.2), { type: 'lowpass', f: 1800 });
      tone('triangle', 659.25, 880, 0.055, 0.01, 0.24, 0.055, 0.1, panned(0.2), { type: 'lowpass', f: 2000 });
    } else {
      emberBurst(3, 0.14, 0.22, 0, master, 0.08);
      tone('triangle', 440 * pitch, 660 * pitch, 0.06, 0.01, 0.22, 0.02, 0.1, master, { type: 'lowpass', f: 1800 });
    }
  }

  // Soft muted tick when trying to cast Special without full Focus
  function focusDenied(profile = 'incendio') {
    if (!ready()) return;
    const pitch = (PITCH[profile] || 1) * jitter(0.04);
    tone('triangle', 220 * pitch, 145 * pitch, 0.075, 0.003, 0.07, 0, 0.02, master, { type: 'lowpass', f: 650 });
  }

  // Swing detach snap + upward launch pop (when Space-launching) + kinetic flourish on Perfect Release
  function release(profile = 'incendio', quality = 0, speed = 0, side = 0, isLaunch = false) {
    if (!ready()) return;
    const t = ctx.currentTime;
    if (t - lastDuck > 0.3) duckWind(0.4, 0.05, 0.1);
    const out = panned(side * 0.32);
    const k = 0.72 + 0.28 * clamp01(speed / 40);
    // Crisp taut-line detach snip
    noiseShot(0.055, 2550 * jitter(0.08), 780, 0.52 * k, 1.7, 0, 0.04, 'bandpass', 0.002, out, true);
    noiseShot(0.075, 1650 * jitter(0.08), 520, 0.5 * k, 1.4, 0.004, 0.05, 'bandpass', 0.003, out, false);
    tone('triangle', 740 * jitter(0.06), 270, 0.16 * k, 0.003, 0.075, 0, 0, out, { type: 'lowpass', f: 2200 });

    // Punchy upward athletic cloth/air pop when pressing Space to launch off a swing
    if (isLaunch) {
      const lk = 0.78 + 0.22 * clamp01(speed / 35);
      clothWhoosh(0.22, 480, 2600, 0.36 * lk, 0.006, master, 0.1);
      bodyThud(152 * jitter(0.06), 58, 0.28 * lk, 0.15, 0.004, 0.08, master);
    }

    // Perfect Release kinetic boost flourish (organic air surge + character texture, no raw chimes)
    if (quality >= 0.72 && speed > 15) {
      const wideL = panned(-0.35, -0.55, 0.24);
      const wideR = panned(0.35, 0.55, 0.24);
      // Shared aerodynamic boost whoosh
      clothWhoosh(0.24, 520, 2400, 0.34, 0.01, wideL, 0.12);
      clothWhoosh(0.24, 620, 2700, 0.32, 0.016, wideR, 0.12);

      if (profile === 'miles') {
        bodyThud(145, 58, 0.26, 0.14, 0.008, 0.1, master);
        crackleBurst(4, 0.15, 0.26, 0.012, wideR, 0.1);
      } else if (profile === 'gwen') {
        silkFlutter(0.26, 950, 3900, 0.32, 0.008, wideL, 0.14);
        silkFlutter(0.24, 1250, 4200, 0.28, 0.025, wideR, 0.14);
      } else if (profile === 'noir') {
        leatherSnap(0.42, 0.006, master, 0.14);
        tone('sawtooth', 132, 92, 0.16, 0.018, 0.24, 0.01, 0.12, master, { type: 'lowpass', f0: 420, f1: 260, q: 1.2 });
      } else if (profile === 'peter') {
        // Clean slipstream burst + warm subtle heroic fifth tucked behind the wind
        for (const [f, pan] of [[440, -0.25], [659.25, 0.25]]) {
          tone('triangle', f * 0.96, f * 1.06, 0.055, 0.02, 0.2, 0.012, 0.1, panned(pan), { type: 'lowpass', f: 1400 });
        }
      } else {
        emberBurst(4, 0.18, 0.34, 0.01, master, 0.14);
        bodyThud(140, 62, 0.22, 0.15, 0.008, 0.1, master);
      }
    }
  }

  // ------------------------------------------------------- Landings & Parkour

  // Character-grounded landings: style = 'soft' | 'normal' | 'roll' | 'hard'
  function land(profile = 'incendio', impact = 10, style = 'normal') {
    if (!ready()) return;
    const S = SOLE[profile] || SOLE.incendio;
    const p = jitter(0.08);
    const v = S.g * jitter(0.1);
    if (surfaces) contact(surfaces.floor(), { soft: 0.55, normal: 1.1, roll: 1, hard: 1.6 }[style] ?? 1);

    if (style === 'soft') {
      const k = clamp01((impact - 1.5) / 6);
      const lv = (0.35 + 0.55 * k) * v;
      // Staggered two-foot settle (L then R, 22 ms apart)
      for (let i = 0; i < 2; i++) {
        const at = i * 0.022;
        const out = panned(i === 0 ? -0.14 : 0.14, undefined, 0, at);
        const m = i === 0 ? 1 : 0.72;
        tone('sine', S.thud * 1.45 * p, S.thud * 0.58 * p, 0.19 * lv * m, 0.003, 0.075, at, 0.04, out);
        noiseShot(0.036, S.tap * 1.35 * p, S.tap * 0.55 * p, 0.15 * S.hard * lv * m, 1.0, at, 0.05, 'bandpass', 0.002, out, true);
      }
      return;
    }

    if (style === 'roll') {
      // Initial foot plant -> dynamic shoulder tuck cloth roll -> asphalt hand/boot scuff exit
      const k = clamp01(impact / 28);
      const lv = (0.65 + 0.35 * k) * v;
      bodyThud(S.thud * 1.4 * p, S.thud * 0.48 * p, 0.44 * lv, 0.16, 0, 0.1, master);
      noiseShot(0.05, S.tap * 1.4 * p, 420, 0.28 * S.hard * lv, 1.0, 0, 0.08, 'bandpass', 0.002, master, true);
      // Shoulder/back rolling sweep across stereo
      const rollOut = panned(-0.28, 0.28, 0.24, 0.035);
      clothWhoosh(0.24, 520, 1450, 0.44 * lv, 0.035, rollOut, 0.08);
      noiseShot(0.14, 1300 * p, 480, 0.22 * lv, 1.1, 0.075, 0.06, 'bandpass', 0.012, rollOut, false);
      // Push-off palm & sneaker exit out of the roll
      noiseShot(0.045, 1650 * p, 620, 0.2 * lv, 1.2, 0.185, 0.05, 'bandpass', 0.003, panned(0.2, 0.2, 0, 0.185), true);
      tone('sine', S.thud * 1.6 * p, S.thud * 0.7 * p, 0.16 * lv, 0.004, 0.07, 0.19, 0.04, master);
      return;
    }

    if (style === 'hard') {
      // Heavy 3-point superhero landing: ground shock + concrete grit spray + palm slap
      const k = clamp01(impact / 36);
      const lv = (0.72 + 0.35 * k) * Math.min(1.2, S.g);
      bodyThud(104 * p, 33, 0.76 * lv, 0.32, 0, 0.22, master);
      // Staggered dual-sole crunch + palm slap onto concrete
      noiseShot(0.06, S.tap * 1.6 * p, 360, 0.38 * lv, 0.9, 0, 0.16, 'bandpass', 0.002, panned(-0.18), true);
      noiseShot(0.075, 1800 * p, 420, 0.34 * lv, 1.1, 0.022, 0.14, 'bandpass', 0.0025, panned(0.22, 0.22, 0, 0.022), true);
      // Debris / asphalt grit scatter
      noiseShot(0.2, 920 * p, 160, 0.48 * lv, 0.85, 0.005, 0.2, 'bandpass', 0.005, master, false);
      for (let i = 0; i < 3; i++) {
        noiseShot(0.018, 2600 + Math.random() * 1400, 1200, 0.12 * lv, 3.5, 0.03 + i * 0.028, 0.06, 'bandpass', 0.0015, panned((Math.random() - 0.5) * 0.6), true);
      }
      return;
    }

    // 'normal': crisp two-foot athletic landing
    const k = clamp01(impact / 22);
    const lv = (0.5 + 0.5 * k) * v;
    bodyThud(S.thud * 1.42 * p, S.thud * 0.52 * p, 0.42 * lv, 0.17, 0, 0.1, master);
    noiseShot(0.045, S.tap * 1.45 * p, 440, 0.26 * S.hard * lv, 0.95, 0, 0.08, 'bandpass', 0.002, panned(-0.14), true);
    noiseShot(0.055, S.tap * 1.2 * p, 380, 0.2 * S.hard * lv, 0.95, 0.016, 0.06, 'bandpass', 0.0025, panned(0.14, 0.14, 0, 0.016), true);
    clothWhoosh(0.11, 750, 320, 0.16 * lv, 0.008, master, 0.04);
  }

  // Wall contact: type = 'cling' (sticky grab/brace) | 'wallrun' (glancing stride onto facade)
  function wallImpact(profile = 'incendio', strength = 0.4, type = 'cling') {
    if (!ready()) return;
    const S = SOLE[profile] || SOLE.incendio;
    const s = clamp(strength, 0.12, 1.0);
    const p = jitter(0.09);
    if (surfaces) contact(surfaces.wall(), 0.45 + 0.9 * s);

    if (type === 'wallrun') {
      // Glancing sole plant onto vertical facade + forward suit whoosh
      noiseShot(0.045, S.tap * 1.65 * p, 560, 0.28 * S.hard * (0.5 + 0.5 * s), 1.1, 0, 0.09, 'bandpass', 0.002, master, true);
      noiseShot(0.09, 190 * p, 70, 0.6 * (0.45 + 0.55 * s), 0.6, 0, 0.03, 'lowpass', 0.003, master, false);
      clothWhoosh(0.14, 650, 1850, 0.2 * (0.4 + 0.6 * s), 0.008, master, 0.06);
      return;
    }

    // 'cling': subtle sticky palm/foot grip even at low speed; heavy brace slam at high speed
    const palmL = panned(-0.22);
    const palmR = panned(0.22, 0.22, 0, 0.018);
    noiseShot(0.045, 1650 * p, 520, (0.14 + 0.24 * s), 1.0, 0, 0.08, 'bandpass', 0.002, palmL, true);
    noiseShot(0.05, 1450 * p, 440, (0.12 + 0.22 * s), 1.0, 0.018, 0.08, 'bandpass', 0.0025, palmR, true);
    if (s > 0.25) {
      bodyThud(112 * p, 42, 0.62 * s, 0.24, 0, 0.16, master);
      noiseShot(0.14, 820 * p, 170, 0.36 * s, 0.9, 0.004, 0.14, 'bandpass', 0.004, master, false);
    } else {
      noiseShot(0.07, 190 * p, 70, 0.36, 0.6, 0, 0.02, 'lowpass', 0.003, master, false);
    }
  }

  // Ledge mantle / roof pull-up: hand plant + upward cloth pull + boot hop
  function mantle(profile = 'incendio') {
    if (!ready()) return;
    if (surfaces) contact(surfaces.floor(), 0.5);
    const S = SOLE[profile] || SOLE.incendio;
    const p = jitter(0.08);
    noiseShot(0.04, 1550 * p, 480, 0.2 * S.g, 1.0, 0, 0.05, 'bandpass', 0.002, panned(-0.18), true);
    noiseShot(0.04, 1380 * p, 420, 0.18 * S.g, 1.0, 0.025, 0.05, 'bandpass', 0.002, panned(0.18, 0.18, 0, 0.025), true);
    clothWhoosh(0.18, 480, 1550, 0.26, 0.03, master, 0.05);
    tone('sine', S.thud * 1.6 * p, S.thud * 0.72 * p, 0.16 * S.g, 0.004, 0.08, 0.11, 0.04, master);
  }

  // Backwards-compatible generic thump (now routes cleanly with guard & saturation)
  function thump(strength, profile = 'incendio') {
    if (!ready()) return;
    const s = clamp(strength, 0.15, 1.0);
    const S = SOLE[profile] || SOLE.incendio;
    bodyThud(110 * jitter(0.07), 38, 0.72 * s, 0.26, 0, 0.14, master);
    noiseShot(0.13, 720 * jitter(0.08), 140, 0.36 * s * S.g, 0.85, 0, 0.14, 'bandpass', 0.004, master, false);
  }

  // One foot coming down. effort 0..1 (walk to sprint), side -1 left / 1 right.
  function footstep(profile = 'incendio', effort = 0.5, side = 0, onWall = false) {
    if (!ready()) return;
    const S = SOLE[profile] || SOLE.incendio;
    const v = S.g * (0.45 + 0.55 * effort) * jitter(0.18);
    const p = jitter(0.08) * (onWall ? 1.25 : 1);
    const out = panned(side * 0.12);
    if (surfaces) contact(onWall ? surfaces.wall() : surfaces.floor(), 0.45 + 0.4 * effort, out);
    tone('sine', S.thud * 1.5 * p, S.thud * 0.6 * p, 0.2 * v, 0.004, 0.085, 0, 0.05, out);
    noiseShot(0.045, S.tap * 1.5 * p, S.tap * 0.6 * p, 0.2 * S.hard * v, 0.9, 0, 0.08, 'bandpass', 0.002, out, true);
    noiseShot(0.09, 900 * p, 420 * p, 0.09 * v, 0.7, 0.012, 0, 'bandpass', 0, out, false); // sole rolling through
  }

  // A palm (or a lighter toe) taking hold of a facade.
  function wallPat(profile = 'incendio', hand = true, side = 0) {
    if (!ready()) return;
    const S = SOLE[profile] || SOLE.incendio;
    const v = (hand ? 1 : 0.6) * jitter(0.2), p = jitter(0.1);
    const out = panned(side * 0.15);
    if (surfaces) contact(surfaces.wall(), hand ? 0.42 : 0.28, out);
    noiseShot(0.048, (hand ? 1550 : 980) * p, 420 * p, 0.12 * v, 0.85, 0, 0.06, 'bandpass', 0.0025, out, true);
    noiseShot(0.06, 200 * p, 80, 0.18 * v, 0.6, 0, 0, 'lowpass', 0.004, out, false);
  }

  // ------------------------------------------------------------------ Combat

  // Fast-attack aerodynamic strike whoosh with combo escalation, stereo sweep & character motion
  function attackWhoosh(profile = 'incendio', combo = 0, kind = 'melee') {
    if (!ready()) return;
    const baseP = PITCH[profile] || 1;
    const p = baseP * jitter(0.06);
    const step = 1 + combo * 0.13;
    const isAir = kind === 'air';
    const isHeavy = combo >= 2 || isAir;
    const dir = combo % 2 === 0 ? 1 : -1;
    const out = panned(-0.32 * dir, 0.36 * dir, isHeavy ? 0.19 : 0.14);

    if (isAir) {
      // Descending aerial dive-cut whoosh
      noiseShot(0.24, 1850 * p, 420 * p, 0.56, 1.5, 0, 0.1, 'bandpass', 0.012, out, false);
      noiseShot(0.18, 2900 * p, 950 * p, 0.24, 2.2, 0.015, 0.06, 'bandpass', 0.01, out, true);
    } else {
      const dur = 0.13 + combo * 0.032;
      noiseShot(dur, 440 * p * step, Math.min(3600, 1950 * p * step), 0.48 + combo * 0.09, 1.7, 0, 0.07, 'bandpass', 0.011, out, false);
      noiseShot(dur * 0.65, 1200 * p * step, Math.min(4100, 2900 * p * step), 0.22 + combo * 0.05, 2.4, 0.012, 0.05, 'bandpass', 0.006, out, true);
    }

    // Character kinetic signature on the swing
    if (profile === 'miles') {
      crackleBurst(isHeavy ? 4 : 2, isHeavy ? 0.11 : 0.07, isHeavy ? 0.24 : 0.16, 0.01, out, 0.06);
    } else if (profile === 'gwen') {
      silkFlutter(0.16 + combo * 0.03, 1200 * step, Math.min(4300, 3400 * step), 0.26, 0.008, out, 0.08);
    } else if (profile === 'noir') {
      noiseShot(0.16 + combo * 0.03, 280 * step, 960 * step, 0.44, 1.15, 0.006, 0.08, 'bandpass', 0.012, out, false);
      if (isHeavy) bodyThud(125, 55, 0.22, 0.14, 0.01, 0.06, out);
    } else if (profile === 'peter') {
      noiseShot(0.08, 1700 * step, 3200, 0.18, 2.2, 0.012, 0.04, 'bandpass', 0.004, out, true);
    } else {
      emberBurst(isHeavy ? 3 : 2, 0.1, 0.26, 0.01, out, 0.06);
    }
  }

  // Layered martial-arts hit impact: transient crack + meaty slap + saturated sub punch + character flair
  function attackHit(strength = 0.8, profile = 'incendio', opts = {}) {
    if (!ready()) return;
    const s = clamp(strength, 0.25, 1.25);
    const p = jitter(0.08);
    const isWall = opts.surface === 'wall';
    const wet = isWall ? 0.12 : 0.14 + 0.08 * clamp01(s - 0.5);
    const out = panned((Math.random() - 0.5) * 0.18);

    // 1. Instant impact crack (white noise, 1.5 ms attack)
    noiseShot(0.034, (isWall ? 2900 : 2300) * p, 680, 0.48 * s, 1.5, 0, wet * 0.6, 'bandpass', 0.0015, out, true);
    // 2. Meaty mid-body crunch / concrete slap
    noiseShot(0.095, (profile === 'gwen' ? 1650 : 1050) * p, 220, 0.56 * s, 1.05, 0.002, wet, 'bandpass', 0.003, out, false);
    // 3. Chest-thumping saturated sub punch
    const baseF = profile === 'noir' ? 118 : profile === 'gwen' ? 185 : 150;
    bodyThud(baseF * p, isWall ? 54 : 38, (isWall ? 0.42 : 0.68) * s, isWall ? 0.12 : 0.19, 0, wet, out);

    // 4. Character signature impact accent (all cleanly filtered — no harsh Atari waves)
    if (profile === 'miles') {
      crackleBurst(4, 0.1, 0.34 * s, 0.004, out, wet);
    } else if (profile === 'gwen') {
      // Crisp whip-crack silk snap + high airy kinetic ring
      noiseShot(0.04, 3400 * p, 1400, 0.34 * s, 2.8, 0.002, wet, 'bandpass', 0.0015, out, true);
      tone('triangle', 1120 * p, 1580 * p, 0.075 * s, 0.005, 0.11, 0.004, wet * 0.7, out, { type: 'lowpass', f: 2400 });
    } else if (profile === 'noir') {
      // Heavy 1930s leather-knuckle haymaker weight
      leatherSnap(0.55 * s, 0.002, out, wet);
    } else if (profile === 'peter') {
      // Snappy comic-book punch crack overtone
      tone('triangle', 540 * p, 155, 0.18 * s, 0.003, 0.09, 0.002, wet * 0.5, out, { type: 'lowpass', f: 1600 });
    } else {
      emberBurst(3, 0.1, 0.38 * s, 0.004, out, wet);
    }
  }

  // Combat Web Pull: 'cast' uses real twin-strand THWIP; 'pull' uses taut elastic cord yank (no raw buzz!)
  function webPull(profile = 'incendio', phase = 'cast') {
    if (!ready()) return;
    const baseP = PITCH[profile] || 1;
    const pitch = baseP * jitter(0.06);

    if (phase === 'cast') {
      const outL = panned(-0.28, -0.04, 0.12);
      const outR = panned(0.28, 0.04, 0.12, 0.018);
      wristClick(profile, pitch, 0.22, outL, 0);
      wristClick(profile, pitch * 1.03, 0.18, outR, 0.018);
      thwipWhip(profile, pitch, 0.9, outL, 0.005, { scale: 0.92, wet: 0.1 });
      // Latch snap at the end of the cast
      (profile === 'prowler' ? talonBite : webGrip)(0.75, 0.2, 0.075, 0.08, master);
    } else {
      // Taut cord yank: rising rope-strain tension -> sharp whip-back snap + deep kinetic tug
      strain(profile, 0.9, 0);
      noiseShot(0.16, 480 * pitch, 1950 * pitch, 0.56, 1.8, 0, 0.12, 'bandpass', 0.008, master, false);
      noiseShot(0.065, 2400 * pitch, 820, 0.44, 2.2, 0.025, 0.1, 'bandpass', 0.002, master, true);
      bodyThud(profile === 'noir' ? 128 : 165, 52, 0.44, 0.18, 0.012, 0.14, master);
      if (profile === 'miles') crackleBurst(3, 0.11, 0.24, 0.015, master, 0.08);
      else if (profile === 'gwen') silkFlutter(0.18, 1300, 3600, 0.3, 0.01, master, 0.1);
      else if (profile === 'noir') leatherSnap(0.45, 0.01, master, 0.12);
    }
  }

  // Signature Special Attacks: wide stereo cinematic payoffs with canyon slapback
  function attackSpecial(profile = 'incendio') {
    if (!ready()) return;
    duckWind(0.75, 0.26, 0.15);
    const p = jitter(0.05);
    const left = panned(-0.48, -0.65, 0.38);
    const right = panned(0.48, 0.65, 0.38);

    // Universal sub-bass shockwave foundation
    bodyThud(145 * p, 32, 0.78, 0.46, 0, 0.24, master);

    if (profile === 'miles') {
      // Venom Blast: sharp charge snap -> wide stereo bio-electric detonation
      noiseShot(0.36, 2600, 360, 0.64, 1.3, 0.01, 0.22, 'bandpass', 0.006, master, false);
      crackleBurst(7, 0.28, 0.42, 0.005, left, 0.18);
      crackleBurst(7, 0.28, 0.42, 0.018, right, 0.18);
      tone('sawtooth', 620, 110, 0.2, 0.01, 0.34, 0.01, 0.18, master, {
        type: 'bandpass', f0: 1800, f1: 360, q: 1.8,
      });
    } else if (profile === 'gwen') {
      // Web-Cyclone: swirling stereo silk vortex crossing L <-> R + airy harmonic bloom
      const swirlA = panned(-0.7, 0.7, 0.38);
      const swirlB = panned(0.7, -0.7, 0.38, 0.04);
      silkFlutter(0.42, 750, 4100, 0.48, 0, swirlA, 0.22);
      silkFlutter(0.38, 1100, 4300, 0.44, 0.04, swirlB, 0.22);
      noiseShot(0.32, 600, 2600, 0.36, 1.4, 0.02, 0.18, 'bandpass', 0.02, master, false);
      for (const [f, pan] of [[523.25, -0.4], [783.99, 0.4]]) {
        tone('triangle', f, f * 1.22, 0.075, 0.03, 0.34, 0.02, 0.18, panned(pan), { type: 'lowpass', f: 1800 });
      }
    } else if (profile === 'noir') {
      // Shadow Lariat: heavy leather lariat whip + dark 1930s film-noir low brass swell
      leatherSnap(0.72, 0, left, 0.2);
      leatherSnap(0.65, 0.055, right, 0.2);
      noiseShot(0.36, 980, 140, 0.64, 0.9, 0.01, 0.24, 'bandpass', 0.01, master, false);
      // Warm detuned lowpass brass pair (cinematic noir sting, not harsh buzz)
      for (const [f0, f1, pan] of [[110, 82, -0.3], [110.8, 82.6, 0.3]]) {
        tone('sawtooth', f0, f1, 0.16, 0.028, 0.44, 0.015, 0.2, panned(pan), {
          type: 'lowpass', f0: 560, f1: 240, q: 1.4,
        });
      }
    } else if (profile === 'peter') {
      // Web Blossom: rapid-fire 5-shot 360-degree stereo THWIP barrage!
      const pans = [-0.55, 0.55, -0.38, 0.38, 0];
      const baseP = PITCH.peter;
      for (let i = 0; i < pans.length; i++) {
        const dt = i * 0.058;
        const out = panned(pans[i], pans[i] * 0.35, 0.09, dt);
        const pp = baseP * (0.96 + i * 0.035) * jitter(0.04);
        wristClick('peter', pp, 0.19, out, dt);
        thwipWhip('peter', pp, 0.78, out, dt + 0.004, { scale: 0.85, short: true, wet: 0.14 });
      }
      clothWhoosh(0.36, 520, 2600, 0.38, 0.01, master, 0.18);
    } else {
      // Incendio Solar Nova: blazing thermal roar + wide stereo ember explosion
      noiseShot(0.42, 1650, 220, 0.68, 0.95, 0.006, 0.24, 'bandpass', 0.008, master, false);
      emberBurst(7, 0.3, 0.48, 0.008, left, 0.18);
      emberBurst(7, 0.3, 0.48, 0.02, right, 0.18);
    }
  }

  // ------------------------------------------------------------------- Jumps

  // Grounded super-jump charge crouch feedback: 'start' (coil down) | 'full' (max leap ready)
  function jumpCharge(profile = 'incendio', stage = 'start') {
    if (!ready()) return;
    const S = SOLE[profile] || SOLE.incendio;
    const baseP = PITCH[profile] || 1;
    const p = jitter(0.05);
    if (stage === 'start') {
      clothWhoosh(0.11, 520 * baseP, 240 * baseP, 0.16, 0, master, 0.03);
      noiseShot(0.035, S.tap * 0.95 * p, 420, 0.11 * S.hard * S.g, 1.2, 0.01, 0.03, 'bandpass', 0.004, master, true);
      return;
    }
    // 'full': subtle, crisp tactile confirmation when full super-leap charge locks in
    bodyThud(S.thud * 1.15 * p, S.thud * 0.65 * p, 0.22 * S.g, 0.09, 0, 0.06, master);
    if (profile === 'miles') {
      crackleBurst(2, 0.06, 0.18, 0, master, 0.06);
    } else if (profile === 'gwen') {
      silkFlutter(0.14, 1450, 3400, 0.2, 0, master, 0.08);
    } else if (profile === 'noir') {
      leatherSnap(0.26, 0, master, 0.06);
    } else if (profile === 'peter') {
      wristClick('peter', baseP * 1.15 * p, 0.16, master, 0);
      clothWhoosh(0.1, 680, 1550, 0.16, 0.006, master, 0.05);
    } else {
      emberBurst(2, 0.08, 0.2, 0, master, 0.06);
    }
  }

  // Tactile, character-distinct jump SFX:
  // kind = 'ground' | 'charge' | 'chain' | 'wall' | 'air'
  // opts = { chainLevel = 1, fromClimb = false, charge = 0, envKind = 'none', envAnchor = null }
  function jump(profile = 'incendio', kind = 'ground', opts = {}) {
    if (!ready()) return;
    const { chainLevel = 1, fromClimb = false, charge = 0, envKind = 'none', envAnchor = null } = opts;
    const isAir = kind === 'air';
    const isWall = kind === 'wall';
    const isChain = kind === 'chain';
    const isCharge = kind === 'charge';
    const chg = isCharge ? clamp01(charge || 0.75) : 0;
    const S = SOLE[profile] || SOLE.incendio;
    const baseP = PITCH[profile] || 1;
    const p = jitter(0.065);
    const chainBoost = isChain ? (chainLevel >= 2 ? 1.14 : 1.06) : isCharge ? 1.0 + 0.16 * chg : 1.0;

    // 1. Physical surface push-off for ground, charged, chain, and wall kicks
    if (!isAir) {
      const pushWet = isCharge ? 0.12 + 0.08 * chg : isWall ? 0.13 : isChain ? 0.09 : 0.06;
      const surfacePitch = p * (isWall ? 1.24 : chainBoost);
      if (surfaces) contact(isWall ? surfaces.wall() : surfaces.floor(), isCharge ? 0.85 + 0.65 * chg : isWall ? 0.85 : 0.55);
      // Crisp sole push-off transient (2-3 ms attack, grounded in character's footwear!)
      const pushScale = isCharge ? (1.18 + 0.42 * chg) : isWall ? 1.2 : 1.0;
      noiseShot(0.045, S.tap * 1.45 * surfacePitch, S.tap * 0.52 * surfacePitch, 0.28 * S.hard * S.g * pushScale, 1.0, 0, pushWet, 'bandpass', 0.002, master, true);
      bodyThud(
        S.thud * (isCharge ? 1.38 : 1.55) * surfacePitch,
        S.thud * (isCharge ? 0.46 : 0.68) * surfacePitch,
        0.30 * S.g * (isCharge ? 1.35 + 0.65 * chg : isWall ? 1.15 : 1),
        isCharge ? 0.16 + 0.08 * chg : 0.10,
        0,
        pushWet,
        master,
      );
      // Upward athletic cloth/air displacement
      if (isCharge) {
        const wL = panned(-0.34, -0.1, 0.24);
        const wR = panned(0.34, 0.1, 0.24);
        clothWhoosh(0.24 + 0.06 * chg, 360 * baseP, Math.min(3600, 2400 * baseP * chainBoost), 0.36 + 0.14 * chg, 0.006, wL, pushWet);
        clothWhoosh(0.22 + 0.06 * chg, 480 * baseP, Math.min(3800, 2700 * baseP * chainBoost), 0.30 + 0.12 * chg, 0.014, wR, pushWet);
      } else {
        clothWhoosh(isChain ? 0.18 : 0.15, 420 * baseP, Math.min(3400, 2050 * baseP * chainBoost), isChain ? 0.34 : 0.26, 0.008, master, pushWet * 0.8);
      }

      // Extra lateral rebound snap when kicking off a high-speed wall-run
      if (isWall && !fromClimb) {
        noiseShot(0.08, 1200 * p, 2900 * p, 0.24, 1.6, 0.006, 0.12, 'bandpass', 0.004, master, true);
      }

      // Character flavor on ground / charge / chain / wall leaps
      const flair = isCharge ? (0.78 + 0.42 * chg) : isChain ? (chainLevel >= 2 ? 1.0 : 0.72) : isWall ? 0.8 : 0.46;
      if (profile === 'miles') {
        // Grippy sneaker squeak-pop on push-off + subtle Venom spark on charge/chain/wall
        noiseShot(0.032, 2300 * p, 3100 * p, 0.14 * flair, 4.5, 0.003, 0.04, 'bandpass', 0.002, master, true);
        if (isCharge || isChain || isWall) crackleBurst(isCharge ? 5 : chainLevel >= 2 ? 4 : 2, isCharge ? 0.14 : 0.09, 0.25 * flair, 0.008, master, 0.1);
      } else if (profile === 'gwen') {
        silkFlutter(isCharge ? 0.28 : isChain ? 0.22 : 0.15, 1100 * chainBoost, Math.min(4200, 3200 * chainBoost), 0.28 * flair, 0.008, master, 0.12);
      } else if (profile === 'noir') {
        // Coat-billow upward whip + heavy leather heel push
        noiseShot(isCharge ? 0.22 : 0.15, 340 * p, 1350 * p * chainBoost, 0.34 * flair, 1.1, 0.008, 0.12, 'bandpass', 0.008, master, false);
        if (isCharge || isWall || isChain) leatherSnap(0.36 * flair, 0.004, master, 0.12);
      } else if (profile === 'peter') {
        // Crisp acrobatic tuck snap; slight mechanical wrist flick on charge/wall/chain
        if (isCharge || isWall || isChain) {
          wristClick('peter', baseP * p * chainBoost, 0.16 * flair, master, 0.004);
          noiseShot(isCharge ? 0.12 : 0.08, 1200 * p, 3200 * p, 0.24 * flair, 2.0, 0.01, 0.1, 'bandpass', 0.004, master, true);
        }
      } else {
        // Incendio: warm ember pop on charge/chain/wall
        if (isCharge || isChain || isWall) emberBurst(isCharge ? 5 : chainLevel >= 2 ? 4 : 2, isCharge ? 0.15 : 0.11, 0.30 * flair, 0.008, master, 0.1);
      }
      return;
    }

    // 2. Signature Air Jumps (with environmental web-snap / canyon slingshot / ground shockwave)
    // Lightly duck high-speed wind so mid-swing air jumps punch through cleanly
    duckWind(0.45, 0.13, 0.1);

    const outL = panned(-0.34, -0.1, 0.22);
    const outR = panned(0.34, 0.1, 0.22);

    // Environmental contact layer: real building web-snap / twin-web slingshot / ground push-off
    if (envKind === 'slingshot' || envKind === 'web') {
      const pp = baseP * p;
      const dual = envKind === 'slingshot';
      wristClick(profile, pp, 0.20, outL, 0);
      thwipWhip(profile, pp, dual ? 0.78 : 0.72, outL, 0.004, { scale: 0.85, short: true, wet: 0.11 });
      if (dual) {
        wristClick(profile, pp * 1.05, 0.18, outR, 0.018);
        thwipWhip(profile, pp * 1.05, 0.72, outR, 0.022, { scale: 0.8, short: true, wet: 0.11 });
      }
      webGrip(dual ? 0.85 : 0.68, dual ? 0.35 : 0.18, 0.075, 0.08, master);
      if (surfaces && envAnchor) contact(surfaces.wall(envAnchor), dual ? 0.7 : 0.5, master, 0.075);
      strain(profile, dual ? 0.65 : 0.45, 0.085);
    } else if (envKind === 'ground') {
      if (surfaces) contact(surfaces.floor(), 0.9, master, 0.015);
      bodyThud(112 * p, 42, 0.38, 0.2, 0.01, 0.14, master);
    }

    if (profile === 'miles') {
      // Venom Leap: punchy bio-electric coil pop + upward burst + snappy Venom crackle
      bodyThud(162 * p, 56, 0.42, 0.16, 0, 0.14, master);
      clothWhoosh(0.22, 520, 2900, 0.44, 0.006, master, 0.12);
      crackleBurst(5, 0.14, 0.34, 0.006, outL, 0.12);
      crackleBurst(4, 0.13, 0.3, 0.02, outR, 0.12);
    } else if (profile === 'gwen') {
      // Swan Pirouette: sweeping stereo silk ribbon pirouette + delicate airy shimmer
      const spinA = panned(-0.55, 0.55, 0.28);
      const spinB = panned(0.55, -0.55, 0.26, 0.03);
      silkFlutter(0.28, 920 * p, 4100, 0.38, 0, spinA, 0.16);
      silkFlutter(0.24, 1350 * p, 4300, 0.3, 0.03, spinB, 0.16);
      bodyThud(175 * p, 88, 0.18, 0.11, 0, 0.08, master);
    } else if (profile === 'noir') {
      // Shadow Vault: grapple-ratchet yank + dramatic upward trenchcoat whip + dark pulp thrum
      wristClick('noir', PITCH.noir * p, 0.24, outL, 0);
      bodyThud(138 * p, 46, 0.48, 0.22, 0.006, 0.16, master);
      noiseShot(0.24, 340 * p, 1650 * p, 0.48, 1.15, 0.008, 0.14, 'bandpass', 0.008, master, false);
      leatherSnap(0.46, 0.012, outR, 0.14);
      tone('sawtooth', 142 * p, 84 * p, 0.11, 0.018, 0.22, 0.01, 0.12, master, {
        type: 'lowpass', f0: 440, f1: 220, q: 1.1,
      });
    } else if (profile === 'peter') {
      // Web-Zip Flip: authentic twin-wrist mini-THWIP boost + agile tuck whoosh!
      const pp = PITCH.peter * p;
      wristClick('peter', pp, 0.22, outL, 0);
      wristClick('peter', pp * 1.04, 0.18, outR, 0.016);
      thwipWhip('peter', pp, 0.82, outL, 0.005, { scale: 0.85, short: true, wet: 0.12 });
      thwipWhip('peter', pp * 1.05, 0.68, outR, 0.02, { scale: 0.72, short: true, wet: 0.1 });
      bodyThud(155 * p, 68, 0.26, 0.12, 0.008, 0.1, master);
      clothWhoosh(0.2, 620, 2600, 0.34, 0.015, master, 0.1);
    } else {
      // Incendio Solar Boost: gauntlet thruster ignition whoomph + crackling embers
      bodyThud(172 * p, 54, 0.44, 0.18, 0, 0.14, master);
      emberBurst(5, 0.16, 0.44, 0.005, outL, 0.14);
      emberBurst(4, 0.15, 0.38, 0.018, outR, 0.12);
    }
  }

  // ------------------------------------------------------- Per-Frame Continuous Mix

  // Per-frame wind / line / slide mix.
  // st: { speed, vel, grounded, swinging, zipping, tension, skim, steer, yawRate, profile, sliding, wallSkid, releaseHint }
  function update(dt, st) {
    if (!ctx || !body) return;
    const t = ctx.currentTime;
    const {
      speed = 0, vel, grounded = true, swinging = false, zipping = false, tension = 0, skim: skimI = 0,
      steer = 0, yawRate = 0, profile = 'incendio', sliding: slideI = 0, wallSkid = 0, releaseHint = 0,
    } = st;
    const vy = vel ? vel.y : 0;
    const s = clamp01(speed / 50);
    windSpeed = speed;
    const airborne = !grounded;

    // on foot the wind stays out of the way: sprinting on the street must not hiss
    const gate = airborne ? 1 : clamp01((speed - 14) / 10) * 0.6;
    const dive = airborne ? clamp01((-vy - 6) / 30) : 0;
    const nadir = swinging && !zipping ? clamp01(tension * (speed - 10) / 30) : 0;
    // weightless apex of a release arc: hush to an airy whisper
    const apex = airborne && !swinging ? clamp01(1 - Math.abs(vy) / 5) : 0;
    // gaining speed swells the air, losing it lets go: compare with where speed was a moment ago
    slowSpeed += (speed - slowSpeed) * (1 - Math.exp(-dt / 0.55));
    const surge = clamp((speed - slowSpeed) / 9, -0.6, 1);

    // body
    const press = Math.max(dive, nadir);
    body.g.gain.setTargetAtTime(gate * clamp01(0.2 * s * s + 0.9 * dive + 0.85 * nadir + 0.2 * Math.max(0, surge)) * WIND.BODY, t, 0.15);
    body.f.frequency.setTargetAtTime(70 + 170 * Math.max(press, s * 0.5), t, 0.2);

    // rush, leaning into the outside ear on carves (turning right puts the wind on the left)
    const rushLv = gate * (Math.pow(s, 1.9) * (1 - 0.6 * apex) * (1 + 0.5 * surge) + (airborne ? 0.02 : 0));
    const center = (320 + 1050 * s + 260 * surge * s) * (1 - 0.3 * apex);
    const carve = clamp(steer * 0.6 - yawRate * 0.15, -1, 1);
    rush.g.gain.setTargetAtTime(rushLv * WIND.RUSH, t, 0.12);
    rush.fL.frequency.setTargetAtTime(center, t, 0.15);
    rush.fR.frequency.setTargetAtTime(center * 1.13, t, 0.15);
    rush.gL.gain.setTargetAtTime(1 + 0.45 * carve, t, 0.15);
    rush.gR.gain.setTargetAtTime(1 - 0.45 * carve, t, 0.15);


    // skim
    skim.g.gain.setTargetAtTime(Math.pow(skimI, 1.2) * WIND.SKIM, t, 0.06);
    skim.f.frequency.setTargetAtTime(900 + skimI * 1300 + speed * 12, t, 0.08);

    // line strain, tinted per character
    const L = LINE[profile] || LINE.incendio;
    if (lineProfile !== profile) {
      lineProfile = profile;
      line.f.Q.setTargetAtTime(L.q, t, 0.05);
    }
    let lineLv = swinging && !zipping ? tension * tension * clamp01(0.3 + speed / 40) : 0;
    const sweet = swinging && !zipping && releaseHint > 0.55 && speed > 16
      ? clamp01((releaseHint - 0.55) / 0.45)
      : 0;
    if (sweet > 0) lineLv *= 1 + 0.25 * sweet;
    if (L.crackle) { // sparse random gating reads as electric crackle
      crackleT -= dt;
      if (crackleT <= 0) { crackleT = 0.02 + Math.random() * 0.06; crackleMul = Math.random() < 0.45 ? 1.6 : 0.25; }
      lineLv *= crackleMul;
    }
    line.g.gain.setTargetAtTime(lineLv * L.g * Math.sqrt(L.q) * 0.36, t, L.crackle ? 0.01 : 0.08);
    line.f.frequency.setTargetAtTime(L.f * (1 + 0.3 * tension) * (1 + 0.28 * sweet), t, 0.1);

    // nadir peak: a stretch burst as the rope loads up at the bottom of the arc
    nadirCd -= dt;
    if (nadir > 0.7 && lastNadir <= 0.7 && nadirCd <= 0) { strain(profile, nadir); nadirCd = 0.8; }
    lastNadir = nadir;

    // the rope takes the weight once per swing, then creaks while it stays loaded
    if (swinging && !wasSwinging) awaitingLoad = true;
    wasSwinging = swinging;
    if (awaitingLoad && swinging && !zipping && tension > 0.3) {
      awaitingLoad = false;
      takeWeight(profile, tension, speed);
    }
    if (swinging && !zipping && tension > 0.25 && ready()) {
      creakT -= dt;
      if (creakT <= 0) {
        creakT = (0.05 + Math.random() * 0.16) / (0.4 + tension);
        const f = clamp(L.f, 260, 1500) * (0.85 + 0.5 * tension) * jitter(0.14);
        noiseShot(0.02 + Math.random() * 0.016, f, f * 0.82, 0.2 * tension * jitter(0.5), 7, 0, 0.02, 'bandpass', 0.002, master, false);
      }
    }

    // zip reel: two strands climbing in pitch as the yank builds
    zipT = zipping ? zipT + dt : 0;
    const zk = clamp01(zipT / 0.9);
    reel.g.gain.setTargetAtTime(zipping ? (0.35 + 0.65 * zk) * WIND.REEL : 0, t, zipping ? 0.05 : 0.08);
    reel.f1.frequency.setTargetAtTime(520 + 1500 * zk + speed * 10, t, 0.06);
    reel.f2.frequency.setTargetAtTime((520 + 1500 * zk + speed * 10) * 1.5, t, 0.06);

    // concrete/facade slide friction
    const skid = clamp01(Math.max(slideI, wallSkid));
    slide.g.gain.setTargetAtTime(skid * WIND.SLIDE, t, skid > 0.05 ? 0.04 : 0.09);
    slide.f.frequency.setTargetAtTime(700 + skid * 1100, t, 0.07);

    // fast swinging pushes the city bed down so the air reads clearly
    setDuck('swing', airborne ? clamp01((speed - 28) / 14) * WIND.DUCK_DB : 0);
  }

  // --------------------------------------------------------- Other roles

  /** role 'other': place this voice `dist` metres away, panned -1..1 from the listener. */
  function setSpatial(dist, pan) {
    if (!farFilter) return;
    const t = ctx.currentTime;
    const level = (0.75 / (1 + Math.pow(dist / 16, 1.7))) * clamp01((HEARING - dist) / 25);
    master.gain.setTargetAtTime(0.7 * level, t, 0.05);
    wetIn.gain.setTargetAtTime(Math.sqrt(level) * 0.6, t, 0.05); // echoes carry further than the source
    farFilter.frequency.setTargetAtTime(Math.max(700, 14000 * Math.exp(-dist / 32)), t, 0.05);
    farPan.pan?.setTargetAtTime(clamp(pan, -0.9, 0.9), t, 0.05);
  }

  /** Disconnect a voice that will not be used again. */
  function dispose() {
    farPan?.disconnect();
    wetIn?.disconnect();
  }

  /** A one-second calling card for the character picker. */
  function signature(profile = 'incendio') {
    if (!ready()) return;
    const pitch = PITCH[profile] || 1;
    wristClick(profile, pitch, 0.16, master, 0);
    thwipWhip(profile, pitch, 0.55, master, 0.005, { wet: 0.12 });
    const at = 0.1;
    if (profile === 'prowler') {
      tone('sawtooth', 185, 59, 0.09, 0.015, 0.45, at, 0.18, master, { type: 'lowpass', f0: 720, f1: 165, q: 1 });
      crackleBurst(4, 0.16, 0.24, at, master, 0.08);
    } else if (profile === 'miles') {
      bodyThud(140, 52, 0.3, 0.2, at, 0.1);
      crackleBurst(6, 0.26, 0.3, at, master, 0.15);
    } else if (profile === 'gwen') {
      silkFlutter(0.4, 900, 3300, 0.34, at, master, 0.2);
    } else if (profile === 'noir') {
      leatherSnap(0.5, at, master, 0.15);
      tone('sawtooth', 110, 98, 0.12, 0.05, 0.6, at, 0.2, master, { type: 'lowpass', f0: 520, f1: 200, q: 1.2 });
    } else if (profile === 'peter') {
      wristClick(profile, pitch * 1.05, 0.14, master, at + 0.04);
      thwipWhip(profile, pitch * 1.08, 0.5, master, at + 0.045, { wet: 0.12 });
    } else {
      bodyThud(130, 50, 0.3, 0.22, at, 0.1);
      emberBurst(6, 0.3, 0.34, at, master, 0.15);
    }
  }

  return {
    setSpatial,
    dispose,
    signature,
    fire,
    miss,
    vault,
    pointLaunchReady,
    webDry,
    webReloadStart,
    webReloadDone,
    focusReady,
    focusDenied,
    release,
    land,
    wallImpact,
    mantle,
    thump,
    footstep,
    wallPat,
    attackWhoosh,
    attackHit,
    webPull,
    attackSpecial,
    jumpCharge,
    jump,
    update,
    setMuted: busSetMuted,
    isMuted: busIsMuted,
  };
}
