import { GLITCH_HITS, GLITCH_SECONDS } from '../glitchTiming.js';

// Print the cue once. A buckling bass note under short, repeated fragments of
// metallic FM and crushed noise gives the cuts a common pitch and texture.
export function synthesizeGlitch(buffer, character) {
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const rate = buffer.sampleRate, tau = 2 * Math.PI;
  let seed = 1729;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  // One continuous bend, then a low, fluttering rupture. The grain clock
  // is independent of the four visual cuts so the buzz carries across them.
  const cut = Math.round(buffer.length * (GLITCH_HITS[1][0] + GLITCH_HITS[1][2]));
  const hit = Math.round(GLITCH_HITS[2][0] * buffer.length);
  let subPhase = 0, tonePhase = 0, flutter = 0, filtered = 0, crushed = 0, grit = 0;
  for (let i = 0; i < buffer.length; i++) {
    if (i >= cut && i < hit) continue;
    const lead = i < cut;
    const age = lead ? i : i - hit;
    const span = lead ? cut : buffer.length - hit;
    const u = age / span;
    const t = age / rate;
    const attack = Math.min(1, t * 500);
    const release = lead ? Math.min(1, (cut - i) / (rate * 0.005)) : Math.min(1, (1 - u) * 3);
    const env = attack * release;

    // A centered sub with a second harmonic for smaller speakers.
    const hz = lead ? 40 + 5 * u : 51 - 18 * u + 82 * Math.exp(-95 * t);
    subPhase += tau * hz / rate;
    flutter += tau * (12 + 0.9 * Math.sin(tau * 3.2 * t)) / rate;
    const pulse = 0.5 + 0.5 * Math.cos(flutter);
    const chop = 0.16 + 0.84 * pulse * pulse;
    const drive = Math.sin(subPhase) + 0.22 * Math.sin(2 * subPhase);
    const body = (lead ? 0.19 : 0.255) * (0.76 + 0.24 * pulse) * Math.tanh(1.55 * drive);

    // Rising motor whine breaks into short pitch jumps and vowel-like squeals.
    const pitch = lead ? 255 + 128 * Math.min(1, u * 1.8) : 184 + 28 * Math.floor(3 * pulse) + 43 * u;
    tonePhase += tau * pitch / rate;
    if (i % Math.round(rate / 5200) === 0) crushed = random();
    grit += 0.32 * (crushed - grit);
    const bend = tonePhase + 0.87 * Math.sin(2.01 * tonePhase + flutter) + 0.48 * grit;
    const whine = 0.078 * Math.sin(bend) + 0.034 * Math.sin(3 * bend + Math.sin(flutter));
    const chatter = 0.06 * Math.sin(4 * tonePhase + 2.1 * Math.sin(2 * flutter) + 1.25 * grit);
    const voice = lead ? whine * (0.52 + 0.48 * chop) : (0.5 * whine + chatter) * chop;

    // Reverse swell into the gap, with a bright, uneven spray on the way out.
    const hiss = random();
    filtered += (1 - Math.exp(-tau * (lead ? 900 + 5100 * u * u : 3400) / rate)) * (hiss - filtered);
    const grind = 0.054 * grit * (0.64 + 0.36 * Math.cos(2 * flutter));
    const spray = grind + (lead ? (0.032 + 0.084 * u * u) * filtered
      : 0.078 * (hiss - filtered) * (0.23 + chop) * (0.55 + u));
    const pan = 0.46 * Math.sin(flutter * 0.5);
    left[i] = env * (body + voice * (1 - pan) + spray * (1 + pan));
    right[i] = env * (body + voice * (1 + pan) + spray * (1 - pan));
  }

  // The incoming suit answers the second rupture, then a short two-part
  // electrical snap closes the last displaced frame.
  const response = Math.round(GLITCH_HITS[3][0] * buffer.length);
  const lock = Math.round(0.914 * buffer.length);
  for (let i = response; i < buffer.length; i++) {
    const t = (i - response) / rate;
    const hiss = random();
    const env = Math.min(1, t * 500) * Math.exp(-12 * t);
    let voice = 0;
    if (character === 'prowler') {
      const growl = tau * (76 * t + 1.5 * (1 - Math.exp(-40 * t)));
      voice = 0.13 * Math.tanh(2 * Math.sin(growl) + Math.sin(2.04 * growl));
    } else if (character === 'miles') {
      const arc = t % 0.031;
      voice = 0.165 * (hiss + 0.6 * Math.sin(tau * 3120 * arc)) * Math.exp(-180 * arc);
    } else if (character === 'gwen') {
      const silk = tau * (1120 * t + 4 * (1 - Math.exp(-65 * t)));
      voice = 0.062 * (Math.sin(silk) + 0.58 * Math.sin(silk * 1.503));
    } else if (character === 'noir') {
      const cable = tau * (88 * t + 0.84 * (1 - Math.exp(-54 * t)));
      voice = 0.13 * Math.tanh(2 * Math.sin(cable) + 0.4 * Math.sin(3.03 * cable) + 0.18 * hiss);
    } else if (character === 'peter') {
      const web = t < 0.052 ? t : t - 0.052;
      voice = 0.15 * Math.sin(tau * (510 * web + 9 * (1 - Math.exp(-160 * web)))) * Math.exp(-63 * web);
    }
    left[i] += voice * env;
    right[i] += voice * env * 0.88;
    if (i >= lock) {
      const age = (i - lock) / rate;
      const s = age < 0.009 ? age : age - 0.009;
      const snap = (0.195 * hiss + 0.12 * Math.sin(tau * 2150 * s)) * Math.exp(-175 * s)
        + 0.032 * Math.sin(tau * 3470 * age) * Math.exp(-49 * age);
      left[i] += snap * (age < 0.009 ? 1 : 0.4);
      right[i] += snap * (age < 0.009 ? 0.55 : 0.83);
    }
    const fade = Math.min(1, (buffer.length - i - 1) / (rate * 0.009));
    left[i] *= fade;
    right[i] *= fade;
  }
}

const samples = new Map();
export function prepareGlitch(ctx, character) {
  let sample = samples.get(character);
  if (!sample || sample.sampleRate !== ctx.sampleRate) {
    sample = ctx.createBuffer(2, Math.round(ctx.sampleRate * GLITCH_SECONDS), ctx.sampleRate);
    synthesizeGlitch(sample, character);
    samples.set(character, sample);
  }
  return sample;
}

export function playGlitch(bus, seconds = GLITCH_SECONDS, character) {
  if (!bus || bus.ctx.state !== 'running') return;
  const { ctx } = bus;
  const sample = prepareGlitch(ctx, character);
  const source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = sample;
  source.playbackRate.value = GLITCH_SECONDS / seconds;
  source.connect(gain).connect(bus.buses.ui);
  const start = ctx.currentTime;
  const impact = start + seconds * GLITCH_HITS[2][0];
  const fade = Math.min(0.006, seconds * 0.02);
  const gate = bus.glitchGate.gain;
  const gap = Math.min(0.052, seconds * 0.075);
  gate.setValueAtTime(1, impact - gap - fade);
  gate.linearRampToValueAtTime(0, impact - gap);
  gate.setValueAtTime(0, impact - fade);
  gate.linearRampToValueAtTime(1, impact);
  source.start(start);
  return () => {
    const now = ctx.currentTime;
    if (now < impact) {
      gate.cancelScheduledValues(now);
      gate.setTargetAtTime(1, now, 0.002);
    }
    gain.gain.setTargetAtTime(0, now, 0.003);
    source.stop(now + 0.015);
  };
}
