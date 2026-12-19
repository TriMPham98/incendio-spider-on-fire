// What the city sounds like within arm's reach: air slamming off facades as the hero shoots past,
// rain ticking on metal and shopfront awnings, and the electric buzz of the big signs.
import * as THREE from 'three';
import { onAudioReady } from '../audio/bus.js';

const PASS_RANGE = 7;    // m to a facade at which the rush starts
const TOUCHING = 0.75;   // m: clinging to or running along the wall, so nothing is passing
const PATTER_RANGE = 5;  // m to metal or an awning
const AWNING_TOP = 6;    // m
const SIGN_RADIUS = 14;  // m from a sign's centre to its edge, roughly
const SIGN_RANGE = 26;   // m beyond the edge

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Rain on a hollow surface: random dull drops, dense enough to loop unnoticed.
function makePatter(ctx, seconds = 5) {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let n = 0; n < seconds * 34; n++) {
      const at = Math.floor(Math.random() * len);
      const f = 500 + 1900 * Math.random() ** 2;
      const decay = 0.004 + Math.random() * 0.011;
      const level = 0.12 + 0.5 * Math.random() ** 3;
      const span = Math.floor(decay * 6 * rate);
      for (let i = 0; i < span; i++) {
        const t = i / rate;
        // mostly noise: pure decaying sines would turn every drop into a tiny bell
        const body = 0.35 * Math.sin(2 * Math.PI * f * t) + 0.65 * (Math.random() * 2 - 1);
        d[(at + i) % len] += level * body * Math.exp(-t / decay) * Math.min(1, i / 12);
      }
    }
  }
  return buf;
}

export function createCloseAudio({ grid, signs = [] }) {
  let ctx = null;
  let passL, passR, passTone, patter, sign, signPan;
  const near = [];
  const area = new THREE.Box3();

  onAudioReady((bus) => {
    ctx = bus.ctx;
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const filter = (type, f, q) => {
      const n = ctx.createBiquadFilter();
      n.type = type; n.frequency.value = f; n.Q.value = q;
      return n;
    };
    const loop = (buffer, rate = 1) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer; src.loop = true; src.playbackRate.value = rate;
      src.start(0, Math.random() * buffer.duration);
      return src;
    };
    const panned = (v) => {
      if (!ctx.createStereoPanner) return gain(1);
      const p = ctx.createStereoPanner(); p.pan.value = v; return p;
    };

    passL = gain(0); passR = gain(0);
    passTone = [filter('bandpass', 500, 0.8), filter('bandpass', 540, 0.8)];
    loop(bus.getWhiteNoise(), 0.5).connect(passTone[0]).connect(passL).connect(panned(-0.75)).connect(bus.buses.hero);
    loop(bus.getWhiteNoise(), 0.55).connect(passTone[1]).connect(passR).connect(panned(0.75)).connect(bus.buses.hero);

    patter = gain(0);
    loop(makePatter(ctx)).connect(filter('lowpass', 3200, 0.5)).connect(patter).connect(bus.buses.city);

    sign = gain(0);
    signPan = panned(0);
    const buzz = filter('bandpass', 480, 0.7);
    for (const [f, v] of [[120, 0.5], [240.6, 0.3], [361, 0.12]]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f;
      o.connect(gain(v)).connect(buzz);
      o.start();
    }
    buzz.connect(sign).connect(signPan).connect(bus.buses.city);
  });

  return {
    update({ pos, right, vel, grounded, started }) {
      if (!ctx || ctx.state !== 'running' || !pos) return;
      const t = ctx.currentTime;
      const speed = vel ? vel.length() : 0;
      let left = 0, rightSide = 0, drops = 0;

      if (started) {
        area.min.set(pos.x - PASS_RANGE, pos.y + 0.4, pos.z - PASS_RANGE);
        area.max.set(pos.x + PASS_RANGE, pos.y + 1.6, pos.z + PASS_RANGE);
        for (const b of grid.queryAABB(area, near)) {
          const dx = Math.min(b.max.x, Math.max(b.min.x, pos.x)) - pos.x;
          const dz = Math.min(b.max.z, Math.max(b.min.z, pos.z)) - pos.z;
          const d = Math.hypot(dx, dz);
          if (b.surface === 'metal' || (b.facade && pos.y < AWNING_TOP)) drops = Math.max(drops, clamp01(1 - d / PATTER_RANGE));
          if (grounded || d < TOUCHING || b.max.y - b.min.y < 4) continue;
          const close = clamp01(1 - d / PASS_RANGE) ** 2;
          const side = (dx * right.x + dz * right.z) / d; // -1 left, 1 right
          left = Math.max(left, close * (0.5 - 0.5 * side));
          rightSide = Math.max(rightSide, close * (0.5 + 0.5 * side));
        }
      }
      const rush = 0.55 * clamp01((speed - 12) / 30);
      passL.gain.setTargetAtTime(left * rush, t, 0.05);
      passR.gain.setTargetAtTime(rightSide * rush, t, 0.05);
      for (const f of passTone) f.frequency.setTargetAtTime(380 + speed * 17, t, 0.08);
      patter.gain.setTargetAtTime(0.05 * drops, t, 0.25);

      let best = null, bestD = Infinity;
      for (const s of signs) {
        const d = s.distanceTo(pos);
        if (d < bestD) { best = s; bestD = d; }
      }
      const hum = started ? clamp01(1 - (bestD - SIGN_RADIUS) / SIGN_RANGE) ** 2 : 0;
      sign.gain.setTargetAtTime(0.045 * hum, t, 0.2);
      if (best && signPan.pan) {
        const pan = ((best.x - pos.x) * right.x + (best.z - pos.z) * right.z) / Math.max(1, bestD);
        signPan.pan.setTargetAtTime(pan * 0.8, t, 0.15);
      }
    },
  };
}
