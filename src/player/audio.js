import { onAudioReady, setMuted as busSetMuted, isMuted as busIsMuted, setDuck } from '../audio/bus.js';

// Procedural WebAudio for the hero (no asset files). Rides the shared mixer in
// src/audio/bus.js; nothing plays until the first user gesture creates the context.
//
// Continuous layers (driven every frame by update()):
//   body  - low air pressure (70-240 Hz): swells on dives and at the G-loaded bottom of a swing
//   rush  - silky stereo mid rush (500-1500 Hz, L/R decorrelated) that leans with carves
//   skim  - tight close-pass surge when threading low over the street
//   line  - character-tinted rope strain under tension (replaces the old sawtooth creak)
//   reel  - dual-strand zip reel while yanking toward an anchor

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const jitter = (amt = 0.05) => 1 + (Math.random() * 2 - 1) * amt;

const WIND = {
  BODY: 0.7,      // peak gain of the low air-pressure layer
  RUSH: 0.33,     // peak gain of each stereo rush band
  SKIM: 0.6,      // peak gain of the street-skim surge
  REEL: 0.6,      // zip reel level
  DUCK_DB: 5,     // how far the city bed sinks at full swing speed
};

// The wind dips briefly under each web shot so the thwip reads at any speed.
// Shots chained closer than CHAIN_T dip less, so fast swinging doesn't pump.
const SHOT_DUCK = { AIR: 10, BODY: 5, CHAIN: 0.6, CHAIN_T: 0.8, HOLD: 0.17, TAU: 0.11 }; // dB, dB, scale, s, s, s
const dbGain = (db) => Math.pow(10, -db / 20);

// Rope strain character: filtered-noise band (Hz, Q), level, and how it moves.
const LINE = {
  incendio: { f: 720, q: 4, g: 0.32 },
  peter: { f: 1150, q: 6, g: 0.3 },
  noir: { f: 200, q: 5, g: 0.6, groan: true },   // heavy cable groan
  gwen: { f: 2600, q: 14, g: 0.24 },              // silk hum
  miles: { f: 3300, q: 2.5, g: 0.2, crackle: true }, // faint bio-electric crackle
};
const PITCH = { gwen: 1.25, noir: 0.78, miles: 1.08, peter: 1.14 };

export function createAudio() {
  let ctx = null;
  let master, wetIn, noiseBuf, airBuf;
  let airBus, bodyBus; // wind layers, dipped under web shots
  let windSpeed = 0, lastDuck = -10, lastWhip = -1;
  let body, rush, skim, line, reel;
  let pendingFire = null;
  let lineProfile = null;
  let zipT = 0, nadirCd = 0, lastNadir = 0, crackleT = 0, crackleMul = 1;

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
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    pinkInto(buf.getChannelData(0), len);
    return buf;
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
    master.connect(bus.buses.hero);
    airBus = gain(1);
    airBus.connect(master);
    bodyBus = gain(1);
    bodyBus.connect(master);
    wetIn = gain(1);
    wetIn.connect(bus.canyonSend);
    noiseBuf = makeNoise();
    airBuf = makeAir(7.3);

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
      wobble(fL.detune, 220, 0.17, 0.41);
      wobble(fR.detune, 220, 0.23, 0.37);
      const turb = gain(1);
      wobble(turb.gain, 0.22, 0.29, 0.53);
      const g = gain();
      merge.connect(turb).connect(filter('lowpass', 4000, 0.7)).connect(g).connect(airBus);
      rush = { fL, fR, gL, gR, g };
    }
    // skim: close-pass street surge
    {
      const f = filter('bandpass', 1100, 1.4);
      wobble(f.detune, 160, 3.1, 4.7); // quick flutter of air compressing off the asphalt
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

    if (pendingFire) { fire(...pendingFire); pendingFire = null; }
  }

  onAudioReady(init);

  function sendWet(node, amount) {
    if (amount <= 0) return;
    const s = gain(amount);
    node.connect(s).connect(wetIn);
  }

  // output for a one-shot placed left/right, optionally gliding to a second position
  function panned(from, to = from, dur = 0) {
    if (!ctx.createStereoPanner) return master;
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(from, ctx.currentTime);
    if (dur > 0) p.pan.linearRampToValueAtTime(to, ctx.currentTime + dur);
    p.connect(master);
    return p;
  }

  // Dip the wind for `hold` seconds. Each dip starts from wherever the gain currently is
  // (setTargetAtTime), so overlapping shots never stack deeper or snap back up.
  function duckWind(scale, hold, tau) {
    const t = ctx.currentTime;
    const k = scale * clamp01(windSpeed / 25);
    for (const [node, db] of [[airBus, SHOT_DUCK.AIR], [bodyBus, SHOT_DUCK.BODY]]) {
      node.gain.cancelScheduledValues(t);
      node.gain.setTargetAtTime(dbGain(db * k), t, 0.004);
      node.gain.setTargetAtTime(1, t + hold, tau);
    }
  }

  // attack (s) overrides the default soft swell (a quarter of dur) for sounds that need a hard edge
  function noiseShot(dur, f0, f1, vol, q = 1.2, at = 0, wet = 0, type = 'bandpass', attack = 0, out = master) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    const t = ctx.currentTime + at;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    if (attack > 0) {
      g.gain.linearRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(vol * 0.02, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 0.01);
    } else {
      g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }
    src.connect(f).connect(g).connect(out);
    sendWet(g, wet);
    src.start(t, Math.random(), dur + 0.05);
  }

  function tone(type, f0, f1, vol, attack, dur, at = 0, wet = 0, out = master) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.8);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    sendWet(g, wet);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // short elastic stretch/friction burst in the character's rope band
  function strain(profile, amount, at = 0) {
    const L = LINE[profile] || LINE.incendio;
    const a = clamp01(amount);
    if (a < 0.05) return;
    noiseShot(0.2 + a * 0.12, L.f * 0.8, L.f * 1.35, L.g * Math.sqrt(L.q) * 0.35 * a, L.q * 0.6, at);
    if (L.groan) tone('triangle', 92, 64, 0.12 * a, 0.03, 0.32, at);
    if (L.crackle) for (let i = 0; i < 3; i++) noiseShot(0.025, 4200, 2600, 0.08 * a, 3, at + 0.02 + Math.random() * 0.12);
  }

  function wristClick(pitch, vol, out) {
    noiseShot(0.012, 3200, 2200, vol, 1, 0, 0, 'bandpass', 0.002, out);
    tone('triangle', 2400 * pitch, 1800 * pitch, vol * 0.35, 0.002, 0.012, 0, 0, out);
  }

  // Three-part THWIP: wrist click -> line whip -> anchor latch when the tether lands (SWING.FIRE_TIME).
  // opts.zip swaps the whip for a dual-strand reel launch; opts.dist (m) pushes far latches back into
  // the canyon; opts.side (-1 left, 1 right) is the firing hand; opts.anchorPan (-1..1) is where it lands.
  function fire(profile = 'incendio', heavyCatch = 0, opts = {}) {
    if (!ctx) { pendingFire = [profile, heavyCatch, opts]; return; }
    if (ctx.state !== 'running') return;
    const { zip = false, dist = 25, side = 0, anchorPan = 0 } = opts;
    const t = ctx.currentTime;
    const chained = t - lastDuck < SHOT_DUCK.CHAIN_T;
    const pitch = (PITCH[profile] || 1) * jitter(0.07) * (chained ? 1.03 : 1);
    const LATCH = 0.08;
    const LEAD = 0.005; // let the wind start dipping before the whip lands

    duckWind(chained ? SHOT_DUCK.CHAIN : 1, SHOT_DUCK.HOLD, SHOT_DUCK.TAU);
    lastDuck = t;

    // 1 + 2. wrist click and the line leaving the shooter, travelling from the hand toward centre
    const hand = zip ? 0 : side;
    const out = panned(hand * 0.5 + (Math.random() - 0.5) * 0.1, hand * 0.2, 0.12);
    const lvl = jitter(0.1);
    const hi = (f) => Math.min(f, 4200);
    wristClick(pitch, 0.16, out);
    if (zip) {
      noiseShot(0.22, 650 * pitch, hi(3400 * pitch), 1.5 * lvl, 2.2, LEAD, 0, 'bandpass', 0.008, out);
      noiseShot(0.2, 950 * pitch, hi(4000 * pitch), 1.0 * lvl, 2.6, 0.025, 0, 'bandpass', 0.008, out);
    } else {
      lastWhip = (lastWhip + 1 + Math.floor(Math.random() * 2)) % 3; // never the same shape twice running
      const dur = 0.12 * jitter(0.08);
      noiseShot(dur, 1100 * pitch, hi(3600 * pitch * jitter(0.1)), 2.8 * lvl, [1.7, 2, 2.4][lastWhip], LEAD, 0.08, 'bandpass', 0.006, out);
      noiseShot(0.09, 380, 900, 0.2, 1.2, LEAD, 0, 'bandpass', 0.01, out);
      tone('triangle', 520 * pitch, 1800 * pitch, 0.26 * lvl, 0.005, 0.1, LEAD, 0, out);
    }

    // 3. anchor latch: the web slapping onto brick/steel. Far ones lose their edge and ring in the canyon.
    const far = clamp01((dist - 10) / 70);
    const lv = (zip ? 1.15 : 1) * (1 - 0.4 * far);
    const wet = 0.16 + 0.22 * far;
    const spot = panned(Math.max(-0.6, Math.min(0.6, anchorPan * 0.6 + hand * 0.1)));
    noiseShot(0.075, 1100 * (1 - 0.45 * far) * jitter(0.1), 260, 0.8 * lv, 1.3, LATCH, wet, 'bandpass', 0.004, spot);
    tone('sine', 210 * jitter(0.1), 88, 0.28 * lv, 0.004, 0.1, LATCH, wet, spot);
    const tack = 1 - far / 0.7;
    if (tack > 0) noiseShot(0.03, 1900 * jitter(0.05), 1000, 0.6 * tack, 2.5, LATCH, 0, 'bandpass', 0.002, spot);

    if (heavyCatch > 0.25) {
      const k = Math.min(1, heavyCatch);
      tone('sine', 115, 48, k * 0.35, 0.012, 0.18, LATCH);
      strain(profile, k, LATCH);
    }
  }

  // Fire pressed with nothing in reach: click and a falling puff of air, no latch.
  function miss(profile = 'incendio') {
    if (!ctx || ctx.state !== 'running') return;
    const pitch = (PITCH[profile] || 1) * jitter(0.07);
    wristClick(pitch, 0.16, master);
    noiseShot(0.1, 1600 * pitch, 650, 0.7, 1.2, 0.005, 0, 'bandpass', 0.005);
    tone('triangle', 900 * pitch, 460, 0.1, 0.004, 0.08, 0.005);
  }

  // Zip arrival vault over a roof edge: boot scuff + body landing + cloth flick.
  function vault() {
    if (!ctx || ctx.state !== 'running') return;
    noiseShot(0.07, 1500, 480, 0.26, 1.0, 0, 0.08);
    tone('sine', 150, 68, 0.34, 0.006, 0.13, 0.012, 0.1);
    noiseShot(0.12, 2400, 4600, 0.1, 2.0, 0.04);
  }

  function release(profile = 'incendio', quality = 0, speed = 0, side = 0) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    // Crisp web-detach snap, with a small dip in the wind unless a shot just made one
    if (t - lastDuck > 0.3) duckWind(0.4, 0.05, 0.1);
    const out = panned(side * 0.3);
    const k = 0.7 + 0.3 * clamp01(speed / 40);
    noiseShot(0.07, 2200 * jitter(0.08), 700, 0.85 * k, 1.6, 0, 0, 'bandpass', 0.003, out);
    tone('triangle', 700 * jitter(0.06), 300, 0.18 * k, 0.004, 0.08, 0, 0, out);

    // Perfect Release triumph flourish
    if (quality >= 0.72 && speed > 15) {
      if (profile === 'miles') {
        const ch = ctx.createOscillator(), cg = ctx.createGain();
        ch.type = 'triangle';
        ch.frequency.setValueAtTime(540, t);
        ch.frequency.exponentialRampToValueAtTime(1620, t + 0.12);
        cg.gain.setValueAtTime(0.0001, t);
        cg.gain.exponentialRampToValueAtTime(0.13, t + 0.012);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
        ch.connect(cg).connect(master);
        ch.start(t); ch.stop(t + 0.17);

        const z = ctx.createOscillator(), zg = ctx.createGain();
        z.type = 'sawtooth';
        z.frequency.setValueAtTime(1550, t);
        z.frequency.exponentialRampToValueAtTime(340, t + 0.11);
        zg.gain.setValueAtTime(0.0001, t);
        zg.gain.exponentialRampToValueAtTime(0.075, t + 0.01);
        zg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
        z.connect(zg).connect(master);
        z.start(t); z.stop(t + 0.13);
      } else if (profile === 'gwen') {
        noiseShot(0.22, 1100, 3800, 0.24, 2.0);
        for (const f of [880, 1320]) {
          const ch = ctx.createOscillator(), cg = ctx.createGain();
          ch.type = 'sine';
          ch.frequency.setValueAtTime(f, t);
          ch.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.18);
          cg.gain.setValueAtTime(0.0001, t);
          cg.gain.exponentialRampToValueAtTime(0.06, t + 0.015);
          cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
          ch.connect(cg).connect(master);
          ch.start(t); ch.stop(t + 0.22);
        }
      } else if (profile === 'noir') {
        noiseShot(0.18, 900, 220, 0.34, 1.0);
        const br = ctx.createOscillator(), bg = ctx.createGain();
        br.type = 'sawtooth';
        br.frequency.setValueAtTime(145, t);
        br.frequency.exponentialRampToValueAtTime(96, t + 0.18);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 520;
        bg.gain.setValueAtTime(0.0001, t);
        bg.gain.exponentialRampToValueAtTime(0.16, t + 0.014);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        br.connect(lp).connect(bg).connect(master);
        br.start(t); br.stop(t + 0.22);
      } else if (profile === 'peter') {
        noiseShot(0.2, 850, 3400, 0.28, 1.8);
        for (const f of [587.33, 880]) {
          const ch = ctx.createOscillator(), cg = ctx.createGain();
          ch.type = 'triangle';
          ch.frequency.setValueAtTime(f, t);
          ch.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.17);
          cg.gain.setValueAtTime(0.0001, t);
          cg.gain.exponentialRampToValueAtTime(0.08, t + 0.014);
          cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
          ch.connect(cg).connect(master);
          ch.start(t); ch.stop(t + 0.21);
        }
      } else {
        noiseShot(0.22, 650, 2900, 0.28, 1.4);
        for (const f of [523, 784]) {
          const o5 = ctx.createOscillator(), g5 = ctx.createGain();
          o5.type = 'triangle';
          o5.frequency.setValueAtTime(f, t);
          o5.frequency.exponentialRampToValueAtTime(f * 1.08, t + 0.18);
          g5.gain.setValueAtTime(0.0001, t);
          g5.gain.exponentialRampToValueAtTime(0.07, t + 0.016);
          g5.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
          o5.connect(g5).connect(master);
          o5.start(t); o5.stop(t + 0.22);
        }
      }
    }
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
    sendWet(g, 0.14);
    o.start(t); o.stop(t + 0.32);
    noiseShot(0.14, 700, 120, 0.4 * s, 0.8, 0, 0.14);
  }

  function attackWhoosh(profile = 'incendio', combo = 0) {
    if (!ctx) return;
    const pitch = profile === 'gwen' ? 1.38 : profile === 'noir' ? 0.68 : profile === 'miles' ? 1.08 : profile === 'peter' ? 1.18 : 0.95;
    const step = 1 + combo * 0.14;
    noiseShot(0.16, 480 * pitch * step, 1950 * pitch * step, 0.36, 1.8);
    if (profile === 'miles') {
      // Subtle Venom bio-electric crackle on swing
      const t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(1400 * step, t);
      o.frequency.exponentialRampToValueAtTime(320, t + 0.08);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(master);
      o.start(t); o.stop(t + 0.1);
    }
  }

  function attackHit(strength = 0.8, profile = 'incendio') {
    if (!ctx) return;
    const s = Math.min(1.2, Math.max(0.25, strength));
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = profile === 'noir' ? 'triangle' : 'sine';
    const baseF = profile === 'noir' ? 130 : profile === 'gwen' ? 210 : 165;
    o.frequency.setValueAtTime(baseF, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.15);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.68 * s, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.22);

    noiseShot(0.11, profile === 'gwen' ? 2400 : 1200, 220, 0.42 * s, 1.1);

    if (profile === 'miles') {
      const z = ctx.createOscillator(), zg = ctx.createGain();
      z.type = 'square';
      z.frequency.setValueAtTime(2200, t);
      z.frequency.exponentialRampToValueAtTime(260, t + 0.11);
      zg.gain.setValueAtTime(0.0001, t);
      zg.gain.exponentialRampToValueAtTime(0.11 * s, t + 0.01);
      zg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      z.connect(zg).connect(master);
      z.start(t); z.stop(t + 0.13);
    } else if (profile === 'gwen') {
      const c = ctx.createOscillator(), cg = ctx.createGain();
      c.type = 'sine';
      c.frequency.setValueAtTime(1180, t);
      c.frequency.exponentialRampToValueAtTime(1760, t + 0.09);
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.exponentialRampToValueAtTime(0.08 * s, t + 0.01);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      c.connect(cg).connect(master);
      c.start(t); c.stop(t + 0.15);
    } else if (profile === 'peter') {
      // Crisp comic-book snap punch overtone
      const p = ctx.createOscillator(), pg = ctx.createGain();
      p.type = 'triangle';
      p.frequency.setValueAtTime(540, t);
      p.frequency.exponentialRampToValueAtTime(160, t + 0.085);
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.exponentialRampToValueAtTime(0.14 * s, t + 0.008);
      pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      p.connect(pg).connect(master);
      p.start(t); p.stop(t + 0.11);
    }
  }

  function webPull(profile = 'incendio', phase = 'cast') {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (phase === 'cast') {
      const hi = profile === 'gwen' ? 3800 : profile === 'noir' ? 1900 : 2800;
      noiseShot(0.18, 600, hi, 0.45, 2.0);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(520, t);
      o.frequency.exponentialRampToValueAtTime(1750, t + 0.08);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.14, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g).connect(master);
      o.start(t); o.stop(t + 0.13);
    } else {
      noiseShot(0.22, 1800, 340, 0.5, 1.3);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(profile === 'noir' ? 180 : 280, t);
      o.frequency.exponentialRampToValueAtTime(profile === 'noir' ? 70 : 120, t + 0.18);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.22, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g).connect(master);
      o.start(t); o.stop(t + 0.24);
    }
  }

  function attackSpecial(profile = 'incendio') {
    if (!ctx) return;
    const t = ctx.currentTime;
    const sub = ctx.createOscillator(), sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, t);
    sub.frequency.exponentialRampToValueAtTime(34, t + 0.42);
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.exponentialRampToValueAtTime(0.75, t + 0.02);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
    sub.connect(sg).connect(master);
    sendWet(sg, 0.12);
    sub.start(t); sub.stop(t + 0.5);

    if (profile === 'miles') {
      noiseShot(0.38, 2800, 420, 0.55, 1.5, 0, 0.14);
      const z = ctx.createOscillator(), zg = ctx.createGain();
      z.type = 'sawtooth';
      z.frequency.setValueAtTime(980, t);
      z.frequency.exponentialRampToValueAtTime(160, t + 0.35);
      zg.gain.setValueAtTime(0.0001, t);
      zg.gain.exponentialRampToValueAtTime(0.18, t + 0.015);
      zg.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      z.connect(zg).connect(master);
      z.start(t); z.stop(t + 0.38);
    } else if (profile === 'gwen') {
      noiseShot(0.42, 900, 4200, 0.48, 2.2, 0, 0.14);
      for (const f of [660, 990, 1320]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * 1.35, t + 0.3);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.06, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
        o.connect(g).connect(master);
        o.start(t); o.stop(t + 0.38);
      }
    } else if (profile === 'noir') {
      noiseShot(0.32, 950, 140, 0.62, 0.85, 0, 0.14);
      const brass = ctx.createOscillator(), bg = ctx.createGain();
      brass.type = 'sawtooth';
      brass.frequency.setValueAtTime(110, t);
      brass.frequency.exponentialRampToValueAtTime(82, t + 0.35);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 520;
      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.exponentialRampToValueAtTime(0.24, t + 0.025);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      brass.connect(f).connect(bg).connect(master);
      brass.start(t); brass.stop(t + 0.42);
    } else if (profile === 'peter') {
      // Rapid-fire Web Blossom thwip burst
      for (let i = 0; i < 3; i++) {
        const dt = i * 0.065;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(620 + i * 160, t + dt);
        o.frequency.exponentialRampToValueAtTime(1900 + i * 220, t + dt + 0.075);
        g.gain.setValueAtTime(0.0001, t + dt);
        g.gain.exponentialRampToValueAtTime(0.12, t + dt + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.12);
        o.connect(g).connect(master);
        o.start(t + dt); o.stop(t + dt + 0.13);
      }
      noiseShot(0.38, 900, 3400, 0.5, 1.8, 0, 0.14);
    } else {
      noiseShot(0.4, 1600, 260, 0.58, 1.0, 0, 0.14);
    }
  }

  // Character-unique procedural jump SFX: kind = 'ground' | 'chain' | 'air' | 'wall'
  function jump(profile = 'incendio', kind = 'ground') {
    if (!ctx) return;
    const t = ctx.currentTime;
    const isAir = kind === 'air';
    const isWall = kind === 'wall';
    const isChain = kind === 'chain';

    if (profile === 'miles') {
      // Snappy Brooklyn parkour sneaker-pop + bio-electric Venom crackle on air/chain
      noiseShot(isAir ? 0.24 : 0.14, 550, isAir ? 3200 : 1850, isAir ? 0.42 : 0.24, 1.6);
      const pop = ctx.createOscillator(), pg = ctx.createGain();
      pop.type = 'triangle';
      pop.frequency.setValueAtTime(isWall ? 220 : 170, t);
      pop.frequency.exponentialRampToValueAtTime(isAir ? 640 : 380, t + 0.085);
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.exponentialRampToValueAtTime(isAir ? 0.22 : 0.13, t + 0.012);
      pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      pop.connect(pg).connect(master);
      pop.start(t); pop.stop(t + 0.12);

      if (isAir || isChain || isWall) {
        const z = ctx.createOscillator(), zg = ctx.createGain();
        z.type = 'sawtooth';
        z.frequency.setValueAtTime(isAir ? 1680 : 1150, t);
        z.frequency.exponentialRampToValueAtTime(280, t + (isAir ? 0.16 : 0.09));
        zg.gain.setValueAtTime(0.0001, t);
        zg.gain.exponentialRampToValueAtTime(isAir ? 0.11 : 0.055, t + 0.01);
        zg.gain.exponentialRampToValueAtTime(0.0001, t + (isAir ? 0.17 : 0.1));
        z.connect(zg).connect(master);
        z.start(t); z.stop(t + 0.18);
      }
    } else if (profile === 'gwen') {
      // Airy silk ribbon sweep + shimmering ballerina harmonic chimes
      noiseShot(isAir ? 0.3 : 0.16, 950, isAir ? 4200 : 2800, isAir ? 0.34 : 0.2, 2.2);
      const notes = isAir ? [659.25, 987.77, 1318.5] : (isChain || isWall) ? [587.33, 880] : [523.25];
      for (let i = 0; i < notes.length; i++) {
        const f = notes[i];
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine';
        const t0 = t + i * 0.025;
        o.frequency.setValueAtTime(f, t0);
        o.frequency.exponentialRampToValueAtTime(f * (isAir ? 1.26 : 1.12), t0 + (isAir ? 0.22 : 0.12));
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(isAir ? 0.065 : 0.04, t0 + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + (isAir ? 0.26 : 0.14));
        o.connect(g).connect(master);
        o.start(t0); o.stop(t0 + 0.28);
      }
    } else if (profile === 'noir') {
      // Heavy leather coat-snap + gritty pulp bass thrum
      noiseShot(isAir ? 0.26 : 0.15, 780, 180, isAir ? 0.45 : 0.28, 0.9);
      const sub = ctx.createOscillator(), sg = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(isAir ? 145 : 120, t);
      sub.frequency.exponentialRampToValueAtTime(48, t + (isAir ? 0.22 : 0.13));
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.exponentialRampToValueAtTime(isAir ? 0.36 : 0.2, t + 0.012);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + (isAir ? 0.24 : 0.15));
      sub.connect(sg).connect(master);
      sub.start(t); sub.stop(t + 0.26);

      if (isAir || isWall) {
        // Gritty metallic grapple/boot snap
        const br = ctx.createOscillator(), bg = ctx.createGain();
        br.type = 'sawtooth';
        br.frequency.setValueAtTime(160, t);
        br.frequency.exponentialRampToValueAtTime(92, t + 0.18);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 540;
        bg.gain.setValueAtTime(0.0001, t);
        bg.gain.exponentialRampToValueAtTime(0.14, t + 0.015);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        br.connect(lp).connect(bg).connect(master);
        br.start(t); br.stop(t + 0.22);
      }
    } else if (profile === 'peter') {
      // Crisp athletic leap + classic mechanical web-shooter "thwip" on air/wall jumps
      noiseShot(isAir ? 0.24 : 0.14, 720, isAir ? 3600 : 2200, isAir ? 0.4 : 0.22, 1.9);
      const th = ctx.createOscillator(), tg = ctx.createGain();
      th.type = 'triangle';
      th.frequency.setValueAtTime(isAir ? 460 : 210, t);
      th.frequency.exponentialRampToValueAtTime(isAir ? 1680 : 480, t + (isAir ? 0.09 : 0.08));
      tg.gain.setValueAtTime(0.0001, t);
      tg.gain.exponentialRampToValueAtTime(isAir ? 0.18 : 0.12, t + 0.012);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + (isAir ? 0.14 : 0.11));
      th.connect(tg).connect(master);
      th.start(t); th.stop(t + 0.15);
    } else {
      // Incendio: fiery ember ignition whoosh
      noiseShot(isAir ? 0.26 : 0.15, 480, isAir ? 2600 : 1500, isAir ? 0.4 : 0.24, 1.3);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(isAir ? 420 : 280, t + 0.11);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(isAir ? 0.24 : 0.14, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      o.connect(g).connect(master);
      o.start(t); o.stop(t + 0.16);
    }
  }

  // Per-frame wind / line mix. st: { speed, vel, grounded, swinging, zipping, tension,
  // skim, steer, yawRate, profile } (speed m/s, tension/skim 0..1, steer -1..1, yawRate rad/s).
  function update(dt, st) {
    if (!ctx || !body) return;
    const t = ctx.currentTime;
    const { speed = 0, vel, grounded = true, swinging = false, zipping = false, tension = 0, skim: skimI = 0,
      steer = 0, yawRate = 0, profile = 'incendio' } = st;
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

    // body
    const press = Math.max(dive, nadir);
    body.g.gain.setTargetAtTime(gate * clamp01(0.15 * s * s + 0.9 * dive + 0.8 * nadir) * WIND.BODY, t, 0.15);
    body.f.frequency.setTargetAtTime(70 + 170 * Math.max(press, s * 0.5), t, 0.2);

    // rush, leaning into the outside ear on carves (turning right puts the wind on the left)
    const rushLv = gate * (Math.pow(s, 1.4) * (1 - 0.55 * apex) + (airborne ? 0.05 : 0));
    const center = (450 + 800 * s) * (1 - 0.25 * apex);
    const carve = Math.max(-1, Math.min(1, steer * 0.6 - yawRate * 0.15));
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
    if (L.crackle) { // sparse random gating reads as electric crackle
      crackleT -= dt;
      if (crackleT <= 0) { crackleT = 0.02 + Math.random() * 0.06; crackleMul = Math.random() < 0.45 ? 1.6 : 0.25; }
      lineLv *= crackleMul;
    }
    line.g.gain.setTargetAtTime(lineLv * L.g * Math.sqrt(L.q) * 0.5, t, L.crackle ? 0.01 : 0.08);
    line.f.frequency.setTargetAtTime(L.f * (1 + 0.3 * tension), t, 0.1);

    // nadir peak: a stretch burst as the rope loads up at the bottom of the arc
    nadirCd -= dt;
    if (nadir > 0.7 && lastNadir <= 0.7 && nadirCd <= 0) { strain(profile, nadir); nadirCd = 0.8; }
    lastNadir = nadir;

    // zip reel: two strands climbing in pitch as the yank builds
    zipT = zipping ? zipT + dt : 0;
    const zk = clamp01(zipT / 0.9);
    reel.g.gain.setTargetAtTime(zipping ? (0.35 + 0.65 * zk) * WIND.REEL : 0, t, zipping ? 0.05 : 0.08);
    reel.f1.frequency.setTargetAtTime(520 + 1500 * zk + speed * 10, t, 0.06);
    reel.f2.frequency.setTargetAtTime((520 + 1500 * zk + speed * 10) * 1.5, t, 0.06);

    // fast swinging pushes the city bed down so the air reads clearly
    setDuck('swing', airborne ? clamp01((speed - 28) / 14) * WIND.DUCK_DB : 0);
  }

  return {
    fire,
    miss,
    vault,
    release,
    thump,
    attackWhoosh,
    attackHit,
    webPull,
    attackSpecial,
    jump,
    update,
    setMuted: busSetMuted,
    isMuted: busIsMuted,
  };
}
