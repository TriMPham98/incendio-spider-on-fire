# Web shots vs wind: SFX and mix spec

Status: draft for implementation. Author: sound-designer. Scope: src/player/audio.js (WIND, noiseShot, tone, fire, release, update) plus swing.js triggers. No assets; all procedural.
Problem: at 35 m/s and above the thwip changes the level during the shot by ~0 dB (thwip 1-2k -41.3 vs wind -21.9). Fix = lower wind mids/highs, duck wind briefly on a shot, and make the whip land its energy in 1-4k inside the first 80 ms.
All numbers are starting values; the acceptance section (offline render, same harness) is the arbiter.

## 1. Wind level targets (full-range RMS dBFS through the mixer, wind alone)
| Speed | Today | Target | 1-2k target | 2-4k target | 4-8k target |
|---|---|---|---|---|---|
| 20 m/s | -19.2 | -22 (+/-1) | -31 | -36 | -43 |
| 35 m/s | -13.9 | -18 (+/-1) | -26 | -30 | -37 |
| 50 m/s | -12.9 | -15.5 (+/-1) | -25 | -27.5 | -34 |
Peaks at 50 m/s <= 0.55 (today 0.84), so wind alone no longer pins the compressor (-12 dB threshold).
Implementation: BODY stays 1.1 (low-end power, dives stay powerful); RUSH 1.5 -> 0.95; SKIM 1.4 -> 1.0; REEL 0.9 -> 0.7. Rush centre `500+1000*s` -> `450+800*s` (less 2-4k at speed). Keep the `pow(s,1.4)` curve so speed stays readable; the 20->50 m/s span stays ~6.5 dB full-range and ~6 dB in 1-2k. Add a 4 kHz lowpass (Q 0.7) on the rush sum. If 50 m/s full-range reads weak, raise BODY to 1.25, not RUSH.

## 2. Wind duck (new `windBus` gain node)
Route rush, skim, reel and line through a new `windBus` gain; body goes through its own `bodyDuck` gain. Do not touch the existing city `setDuck('swing')` bed duck.
- Trigger: `fire()` on a real shot (not a miss) at t0 = ctx.currentTime. Whip and latch start 5 ms after t0 so the duck is already moving (click stays at t0).
- Depth: rush/skim/reel bus -8 dB; body -2.5 dB (low end keeps its weight). Depth scales by `clamp01(speed/25)` so a standing shot at a quiet wind is not ducked pointlessly.
- Attack 8 ms (linear ramp on gain); hold 170 ms from t0 (covers whip + latch tail, ends ~175 ms); release `setTargetAtTime` tau 0.11 s (about 90% recovered by 250 ms after hold; fully by ~500 ms).
- Chained swings, no pumping: keep `lastDuckT`. If a new shot lands < 0.8 s after the previous duck began, depth = -4.5 dB (rush) / -1.5 dB (body), hold 100 ms, release tau 0.18 s. If < 0.35 s, depth -3 dB and no new hold. Each retrigger does `cancelAndHoldAtTime(t0)` then ramps from the CURRENT value, never from unity, so the floor never drops below -8 dB and the gain never snaps back up between shots. Hard rule: total duck never exceeds -8 dB (rush) regardless of stacking.
- Release snap duck: -3 dB, attack 5 ms, hold 40 ms, tau 0.10 s; skipped if a shot duck began < 0.3 s ago.
- Misses do not duck (retry loop every 0.15 s would pump).

## 3. Whip and latch redesign
`noiseShot` gets an explicit `attack` (seconds) param, default old behaviour (0.25*dur) so other callers are unchanged. Keep `tone()` as is (attack already explicit). Cap every filter top frequency at 4200 Hz via `min(f, 4200)`.
Click (t0, ~12 ms): bandpass noise 3200->2200 Hz, Q 1.0, vol 0.14, attack 2 ms, dur 0.012 (replaces the 5.2 kHz highpass at 0.22: no hard top). Triangle 2400*pitch -> 1800*pitch, vol 0.05, attack 2 ms, dur 0.012.
Whip, normal (t0+5 ms): noise bandpass 1100*pitch -> 3600*pitch (exp), Q 2.0 (round-robin Q 1.7/2.0/2.4, see section 7), vol 1.15, attack 7 ms, dur 0.12 (was 0.26 with 65 ms swell). Tail layer: same filter 3600*pitch -> 2200, vol 0.18, attack 10 ms, dur 0.09, starting at +0.07 s, fades under the latch. Triangle 520*pitch -> 1800*pitch, vol 0.14, attack 5 ms, dur 0.10 (tonal 1-2k carrier). Body layer: bandpass 380->900 Hz, Q 1.2, vol 0.10, attack 10 ms, dur 0.09 for weight.
Whip, zip (opts.zip): noise 650*pitch -> 3400*pitch, Q 2.2, vol 0.95, attack 10 ms, dur 0.22; second strand +20 ms, 950*pitch -> 4000*pitch, Q 2.6, vol 0.6, attack 10 ms, dur 0.20.
Latch (t0+80 ms, unchanged timing): thud noise 1100*jit(0.10) -> 260 Hz, Q 1.3, vol 0.34*lv, attack 4 ms (was 19 ms smear), dur 0.075, wet 0.16 base. Sine 210*jit(0.10) -> 88, vol 0.24*lv, attack 3 ms, dur 0.10. New tack: bandpass 1900 -> 1000 Hz, Q 2.5, vol 0.20*lvTack, attack 2 ms, dur 0.03, for a defined onset. heavyCatch branch unchanged.
Expected band levels of the shot alone (first 80 ms, dBFS): full -23 (+/-2), 1-2k -28, 2-4k -31, 4-8k <= -42. Latch (80-180 ms) full -26 (+/-1.5), i.e. whip leads, latch no longer louder than whip.

## 4. Hand pan
StereoPanner per shot (`createStereoPanner`), `sign = swingHand ? +1 : -1`; add `opts.hand` to fire() and release() (swing.js passes swingHand; zip fires centred, pan 0).
- Click and whip: pan starts `0.45*sign`, ramps to `0.15*sign` over the whip duration (the line travels away from the hand). Max |pan| 0.5 to stay mono-safe.
- Latch: `pan = clamp(0.6*anchorPan + 0.2*sign, -0.6, 0.6)`; `opts.anchorPan` = camera-relative anchor x/|anchor| in [-1,1] (optional; absent = 0).
- Release snap: 0.3*sign. Miss: 0.45*sign. Wind stays as is (its own L/R carve logic).
- Pan jitter +/-0.06 per shot. Wet sends stay mono into the existing reverb.

## 5. Distance treatment of latch (dist in m)
`far = clamp01((dist-10)/70)`. Far anchors get darker, wetter, slightly softer, but never inaudible.
- Gain `lv = (1 - 0.4*far)` (floor -4.4 dB; was -55% / -7 dB), zip x1.15 unchanged.
- Thud filter start `1100 -> 1100*(1-0.45*far)` (700 at max), tack gain `lvTack = 1 - far/0.7` clamped >= 0 (gone beyond ~59 m), tack top-end therefore disappears first.
- Wet send `0.16 + 0.22*far`; add a low bloom: sine 95 Hz -> 60, vol `0.16*far`, attack 6 ms, dur 0.14. Far latch reads as a distant thump with canyon tail rather than a quieter slap.
- Timing stays at 80 ms (visual match); no travel delay.

## 6. Dry-fire miss and release snap
Miss (new `fireMiss(profile, opts)`): only on the press edge when no anchor is found; the 0.15 s auto-retry never calls it, and a new miss sound is rate-limited to 0.4 s. Layers: click as in section 3 at vol 0.10; air puff noise bandpass 1500*pitch -> 700, Q 1.2, vol 0.22, attack 5 ms, dur 0.09; sine 900*pitch -> 480, vol 0.05, attack 4 ms, dur 0.07. No latch, no duck, no wet. About 6 dB below a hit's whip. Descending contour = "no grip".
Release snap (rework of release()): noise bandpass 2200 -> 700, Q 1.6, vol 0.30, attack 3 ms, dur 0.07 (was 0.09, 25% attack); triangle 700 -> 300, vol 0.14, attack 4 ms, dur 0.08; level x`(0.7+0.3*clamp01(speed/40))`; pan per section 4; duck per section 2. Existing speed/quality branches below the snap unchanged.

## 7. Variation (per shot, all uniform random)
- Pitch (whip start/end, tone): `PITCH[profile]*jit(0.07)`, clamped to PITCH +/-10% so the five tints hold (incendio base 1.0).
- Whip duration x(0.92..1.08); sweep end x(0.9..1.1); gain +/-1 dB (x0.89..1.12); noise start offset random (already).
- Whip Q round-robin among 1.7/2.0/2.4, never the same twice in a row; click pitch +/-6%; tack freq +/-5%; latch 1100/210 Hz +/-10%; pan +/-0.06; latch delay stays exactly 80 ms.
- Chain rule: if a shot fires < 0.8 s after another, drop whip gain 1 dB and shift pitch up 3% (reads as a quick follow-up, not a duplicate).
- LINE tints (rope strain) untouched.

## 8. Event list
| Event | Trigger | Sound | Duck |
|---|---|---|---|
| shot hit | swing.js attach() -> fire(profile, heavy, {zip, dist, hand, anchorPan}) | click, whip, latch (80 ms), heavy thud | -8 dB / hold 170 ms |
| shot chained | attach() < 0.8 s after previous | same, reduced depth | -4.5 / -3 dB |
| zip shot | attach() with zip | dual-strand whip, centred | -8 dB |
| miss | fire press edge, no anchor, not retry | fireMiss | none |
| release | swing.js release() -> release(profile, q, speed, {hand}) | snap + existing branches | -3 dB / 40 ms |
| nadir strain, vault, reel | unchanged | unchanged | none |

## 9. Acceptance targets (offline render through the real mixer, same method as the baseline)
1. Wind alone at 20/35/50 m/s meets the section 1 table +/-1.5 dB per band; 50 m/s peak <= 0.55.
2. Thwip alone, first 80 ms: full -23 +/-2, 1-2k -28 +/-2, 2-4k -31 +/-2, 4-8k <= -42; latch (80-180 ms) full -26 +/-1.5 and at least 2 dB below the whip peak.
3. Thwip over wind with duck applied: level during the shot rises vs wind alone by >= +6 dB in 1-2k and >= +6 dB in 2-4k at 35 and 50 m/s; >= +9 dB at 20 m/s; full-range delta >= +3 dB at 35/50 m/s.
4. Wind with duck is back within 1.5 dB of its undisturbed level by 600 ms after t0, and during a 4-shot chain at 0.5 s spacing the wind never dips more than 8 dB below undisturbed and the wind-bus minimum is the same (+/-1 dB) on shots 2-4 (no pumping).
5. Latch at dist 80 m is at most 4.5 dB below dist 10 m, and still >= +3 dB over ducked wind in the 500-1500 Hz band at 35 m/s.
6. Pan: right-hand shot has L/R RMS difference 3-6 dB in the first 80 ms, mirrored for left; mono sum within 1 dB of the stereo power sum.
7. No sample jumps > 0.05 between adjacent samples at any event start (no clicks); 4-8k of any single event <= -40 dBFS; compressor gain reduction on a lone shot at 35 m/s <= 6 dB.
8. Over 100 renders, whip peak level std-dev 0.8-1.4 dB and whip spectral centroid std-dev >= 6%; same character stays within PITCH +/-10%.
9. Miss: full-range <= whip level -5 dB; fires once per press (hold 1 s = 1 miss event).

## 10. Accessibility
Check visual coverage in-game before ship: shot hit has the web line and anchor impact (this matches the 80 ms latch); release has the line detaching; zip has the pull. A dry-fire miss has no known visual, so add a brief reticle flicker or hand-flick animation so the cue is not audio-only. The reduced wind and ducking lower the loudness the player must parse, and no event adds highs above 4.2 kHz or above -40 dBFS in 4-8k; the loudest transient is the latch low thud, softened by a 4 ms attack that is still slower than a click. If an audio-accessibility toggle exists, expose the duck depth and wind trim as settings, and mono-sum the hand pan when the mono option is on.

## 11. As built
Tuned against offline renders, so some numbers differ from the draft above; `src/player/audio.js` is the source of truth.
- Wind gains: BODY 0.7, RUSH 0.33, SKIM 0.6, REEL 0.6. Shot duck -10 dB (body -5), 60% of that when chained < 0.8 s.
- Hand: `swingHand === 1` is the hero's LEFT hand, so it pans left (section 4 has the sign reversed).
- Not built: miss visual, duck/wind/mono settings. Not measured: section 9 items 4 (chain floor), 8 (variation statistics).
