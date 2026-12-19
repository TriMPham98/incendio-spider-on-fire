// Field recordings (all CC0, see public/audio/CREDITS.md). They load in the background once the
// context exists; until one arrives, getSample returns null and callers stay silent or synthesize.
import { onAudioReady } from './bus.js';

const LOOPS = ['rain', 'crowd', 'wind'];
const ONE_SHOTS = ['wet-pass-1', 'wet-pass-2', 'wet-pass-3', 'siren-wail', 'siren-yelp', 'horn-tap', 'horn-long'];
const CROSSFADE = 1.5; // s of tail blended into the head of a loop
const TRIM = 0.08; // s dropped at each end: mp3 encoders pad the file with silence

const buffers = new Map();
const waiting = new Map(); // name -> callbacks

function seamless(ctx, src) {
  const rate = src.sampleRate;
  const trim = Math.floor(TRIM * rate);
  const fade = Math.floor(CROSSFADE * rate);
  const len = src.length - 2 * trim - fade;
  const out = ctx.createBuffer(src.numberOfChannels, len, rate);
  for (let c = 0; c < src.numberOfChannels; c++) {
    const from = src.getChannelData(c).subarray(trim, trim + len + fade);
    const to = out.getChannelData(c);
    to.set(from.subarray(0, len));
    for (let i = 0; i < fade; i++) {
      const k = (i / fade) * Math.PI * 0.5;
      to[i] = from[i] * Math.sin(k) + from[len + i] * Math.cos(k);
    }
  }
  return out;
}

async function load(ctx, name, loop) {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}audio/${name}.mp3`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const decoded = await ctx.decodeAudioData(await res.arrayBuffer());
    const buffer = loop ? seamless(ctx, decoded) : decoded;
    buffers.set(name, buffer);
    for (const cb of waiting.get(name) ?? []) cb(buffer);
  } catch (err) {
    console.warn(`[audio] could not load ${name}`, err);
  }
  waiting.delete(name);
}

onAudioReady(async ({ ctx }) => {
  // One at a time, so decoding never competes with the first seconds of play.
  for (const name of LOOPS) await load(ctx, name, true);
  for (const name of ONE_SHOTS) await load(ctx, name, false);
});

export const getSample = (name) => buffers.get(name) ?? null;

/** Run cb(buffer) when the recording is decoded (immediately if it already is). */
export function onSample(name, cb) {
  if (buffers.has(name)) cb(buffers.get(name));
  else waiting.set(name, [...(waiting.get(name) ?? []), cb]);
}
