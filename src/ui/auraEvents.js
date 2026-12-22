// What each showpiece moment earns: a comic word, an impact frame and the street's reaction.
// The player reports moments by name (onAuraEvent), and hits arrive from the combat hit handler.
import { isInSanctuary } from '../world/config.js';
import { uiSound } from '../audio/ui.js';
import { setDuck } from '../audio/bus.js';

// word (or a word per hero), big word, impact-frame strength, startle radius (m).
// plain: swinging stays free of the hero's own colour, so its words are lettered in white
const MOMENTS = {
  point_launch: { word: 'FWOOSH!', impact: 0.45 },
  sling_launch: { word: 'FWOOSH!', impact: 0.45 },
  trick_catch: { word: 'THWIP!', plain: true },
  heavy_catch: { word: 'THWIP!', plain: true },
  dive_skim_catch: { word: 'WHOOM!', plain: true, big: true, impact: 0.7, bass: 1, startle: 16 },
  street_skim: { startle: 11 },
  car_combo: { word: 'SLICK!' },
  car_finish: { word: 'FWOOSH!', big: true, impact: 0.45, startle: 14 },
  car_vault: { word: 'BOING!', startle: 10 },
  heli_grab: { word: 'GOTCHA!', big: true, impact: 0.45 },
  heli_leap: { word: 'FWOOSH!' },
  near_miss: { word: 'WHOOSH!' },
  hard_land: { startle: 13, bass: 0.6 },
};
const SPECIAL_WORDS = { prowler: 'KRAK!', miles: 'BZZZT!', gwen: 'TWIRL!', noir: 'BLAM!', peter: 'THWIP!', incendio: 'FWOOM!' };
const HIT_WORDS = {
  miles: ['KRACK!', 'BZZT!'],
  gwen: ['WHAP!', 'SNAP!'],
  noir: ['WHAM!', 'CRUNCH!'],
  peter: ['POW!', 'THWACK!'],
  incendio: ['BOOM!', 'SCORCH!'],
};

export function createAuraEvents({ comicFx, pipeline, city, cityAudio, camera, right }) {
  let senseLeft = 0;
  let hits = 0;

  return {
    onMoment(name, { pos, charId, attackId, car }) {
      if (isInSanctuary(pos)) return;
      if (name === 'spider_sense') {
        if (comicFx.triggerSpiderSense(charId)) {
          senseLeft = 0.6;
          setDuck('sense', 9); // the city drops away for a heartbeat
        }
        return;
      }
      if (name === 'combat_attack') {
        if (!attackId.endsWith('_special')) return;
        comicFx.popWord(SPECIAL_WORDS[charId], { charId, worldPos: pos, camera, big: true });
        city.startle(pos, 14);
        return;
      }
      const m = MOMENTS[name];
      if (!m) return;
      if (m.word) comicFx.popWord(m.word, { charId, worldPos: pos, camera, big: m.big, plain: m.plain });
      if (m.impact) pipeline.triggerImpact?.(m.impact);
      if (m.bass) uiSound.impactBass(m.bass);
      if (m.startle && pos.y < 12) city.startle(pos, m.startle);
      if (car) {
        car.flash = 0.48;
        cityAudio.honkAt(car, pos, right);
      }
    },
    /** A blow landed. Only finishers and specials earn a word and an impact frame. */
    onHit(attack, charId, hitPos) {
      const special = attack.kind === 'special';
      const big = special || attack.isFinisher || attack.kind === 'heavy' || attack.kind === 'air';
      if (!big) return;
      const words = HIT_WORDS[charId] ?? HIT_WORDS.incendio;
      comicFx.popWord(words[hits++ % words.length], { charId, worldPos: hitPos, camera, big: special });
      pipeline.triggerImpact?.(special ? 1 : 0.8);
    },
    update(dt) {
      if (senseLeft <= 0) return;
      senseLeft -= dt;
      if (senseLeft <= 0) setDuck('sense', 0);
    },
  };
}
