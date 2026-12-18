// Procedural WebAudio for the hero (no asset files). The AudioContext is created
// on the first user gesture (browser autoplay policy).
export function createAudio() {
  let ctx = null;
  let windGain, windFilter, creakGain, creakOsc, creakFilter, master, noiseBuf;
  let pendingFire = null;
  let muted = false;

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
    master.gain.value = muted ? 0 : 0.7;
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

    if (pendingFire) { fire(pendingFire.profile, pendingFire.heavyCatch); pendingFire = null; }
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

  function fire(profile = 'incendio', heavyCatch = 0) {
    if (!ctx) { pendingFire = { profile, heavyCatch }; return; }
    const pitch = profile === 'gwen' ? 1.25 : profile === 'noir' ? 0.78 : profile === 'miles' ? 1.08 : profile === 'peter' ? 1.14 : 1.0;
    noiseShot(0.28, 500 * pitch, 3200 * pitch, 0.55, 1.6); // whoosh
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = 'triangle';
    o.frequency.setValueAtTime(420 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(1500 * pitch, t + 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.16);

    if (heavyCatch > 0.25) {
      const thumpGain = Math.min(1, heavyCatch) * 0.35;
      const th = ctx.createOscillator(), tg = ctx.createGain();
      th.type = 'sine';
      th.frequency.setValueAtTime(115, t);
      th.frequency.exponentialRampToValueAtTime(48, t + 0.14);
      tg.gain.setValueAtTime(0.0001, t);
      tg.gain.exponentialRampToValueAtTime(thumpGain, t + 0.012);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      th.connect(tg).connect(master);
      th.start(t); th.stop(t + 0.2);
    }
  }

  function release(profile = 'incendio', quality = 0, speed = 0) {
    if (!ctx) return;
    const t = ctx.currentTime;
    // Crisp web-detach snap
    noiseShot(0.09, 1800, 600, 0.22, 1.4);
    const pl = ctx.createOscillator(), pg = ctx.createGain();
    pl.type = 'triangle';
    pl.frequency.setValueAtTime(620, t);
    pl.frequency.exponentialRampToValueAtTime(260, t + 0.06);
    pg.gain.setValueAtTime(0.0001, t);
    pg.gain.exponentialRampToValueAtTime(0.14, t + 0.008);
    pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
    pl.connect(pg).connect(master);
    pl.start(t); pl.stop(t + 0.09);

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
    o.start(t); o.stop(t + 0.32);
    noiseShot(0.14, 700, 120, 0.4 * s, 0.8);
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
    sub.start(t); sub.stop(t + 0.5);

    if (profile === 'miles') {
      noiseShot(0.38, 2800, 420, 0.55, 1.5);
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
      noiseShot(0.42, 900, 4200, 0.48, 2.2);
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
      noiseShot(0.32, 950, 140, 0.62, 0.85);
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
      noiseShot(0.38, 900, 3400, 0.5, 1.8);
    } else {
      noiseShot(0.4, 1600, 260, 0.58, 1.0);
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

  function setMuted(next) {
    muted = Boolean(next);
    if (master && ctx) {
      master.gain.setTargetAtTime(muted ? 0 : 0.7, ctx.currentTime, 0.02);
    }
  }

  return {
    fire,
    release,
    thump,
    attackWhoosh,
    attackHit,
    webPull,
    attackSpecial,
    jump,
    update,
    setMuted,
    isMuted: () => muted,
  };
}
