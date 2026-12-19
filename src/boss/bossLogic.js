// Kingpin boss fight: the authoritative state machine, free of three.js and the DOM so
// the LAN server runs it for everyone and the client runs the same code when solo.
//
// Sequence:   dormant -> intro -> shielded <-> stunned -> ... -> defeated
//   shielded: Kingpin is behind a shield fed by power cells hovering around the plaza.
//             Solo: the cells light one at a time; touch each in turn.
//             Co-op (N players): N cells light at once; a touched cell stays charged for a
//             few seconds and every cell must be charged at the same time.
//   stunned:  the shield is down and he kneels; ember blasts and dive slams hurt him.
//             Each third of his health is one phase: crossing it, or the stun running out,
//             sends him back behind a fresh shield, angrier (faster attacks, more cells).
//
// All times are seconds; positions are world metres (feet for players).

// Off for now: Kingpin stays dormant however close players get. Set true to bring the fight back.
export const AGGRO_ENABLED = false;

export const ARENA = { x: 0, y: 0.16, z: -47, aggro: 42, leash: 150 };
export const BOSS_SCALE = 3.3; // the skinned model is fitted to 2.15 m, so he stands ~7 m tall
export const BOSS_HIT = { radius: 3.4, height: 7.2, chest: 4.6 }; // cylinder bolts can strike

export const PYLON_RADIUS = 4.5; // touch distance from the hero's chest
export const PYLON_SPOTS = [
  [-22, 12, -56], [22, 12, -56], [0, 26, -44], [-24, 8, -20], [24, 8, -20],
  [-46, 10, -37], [46, 10, -37], [0, 9, -14], [-14, 18, -64], [14, 18, -64],
];

export const ATTACKS = {
  // expanding shockwave along the ground: jump or be in the air to dodge
  slam: { wind: 1.1, speed: 26, maxR: 46, band: 1.7, dmg: 25, maxY: 2.4 },
  // a car hurled at a player, landing where they were headed
  throw: { wind: 0.9, flight: 1.5, radius: 6, dmg: 30 },
  // point-blank cane sweep
  sweep: { wind: 0.85, dur: 0.45, radius: 12.5, dmg: 30, maxY: 6.5 },
};
export const attackEnd = (a) =>
  a.wind + (a.k === 'slam' ? ATTACKS.slam.maxR / ATTACKS.slam.speed : a.k === 'throw' ? ATTACKS.throw.flight : ATTACKS.sweep.dur);

export const BOLT_DMG = 2;
export const DIVE_DMG = 8;
const MAX_HIT = 10;
const BASE_HP = 90;
const COOP_HP = 0.75; // extra health per additional player

const INTRO_TIME = 3.6;
const STUN_TIME = 11;
const RECOVER_TIME = 2.4;
const ABANDON_TIME = 25; // nobody near: he resets and heals
const SOLO_CELLS = [3, 3, 4];
const SYNC_TIME = [8, 7, 6];
const ATTACK_GAP = [3.6, 2.9, 2.3];
const PHASES = 3;

export function createBossAuthority({ random = Math.random } = {}) {
  let st, ph, hp, maxHp, tm, fightT, yaw, mode, cells, attacks, nextId, atkTimer, alone, solved;

  function reset() {
    st = 'dormant'; ph = 0; tm = 0; fightT = 0; yaw = 0; mode = 'solo';
    hp = maxHp = BASE_HP;
    cells = []; attacks = []; nextId = 1; atkTimer = 2; alone = 0; solved = 0;
  }
  reset();

  const setState = (s) => { st = s; tm = 0; };
  const pick = (arr) => arr[Math.floor(random() * arr.length)];
  const dist2 = (p, x, z) => (p.x - x) ** 2 + (p.z - z) ** 2;

  function shuffledSpots(count, avoid = []) {
    const pool = PYLON_SPOTS.filter((s) => !avoid.includes(s));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
  }

  function setupCells(nPlayers) {
    mode = nPlayers > 1 ? 'coop' : 'solo';
    const count = mode === 'solo' ? SOLO_CELLS[ph] : nPlayers;
    const prev = cells.map((c) => c.spot);
    cells = shuffledSpots(count, prev.length + count <= PYLON_SPOTS.length ? prev : [])
      .map((spot, i) => ({ spot, lit: mode === 'coop' || i === 0, charge: 0, done: false }));
  }

  function beginShield(nPlayers) {
    setState('shielded');
    setupCells(nPlayers);
    atkTimer = 2.2;
  }

  function startFight(nPlayers) {
    maxHp = hp = Math.round(BASE_HP * (1 + COOP_HP * Math.max(0, nPlayers - 1)));
    ph = 0; fightT = 0; solved = 0;
    setState('intro');
  }

  // ---------------------------------------------------------------- attacks
  function addAttack(k, target, delay = 0) {
    const a = { id: nextId++, k, age: -delay, wind: ATTACKS[k].wind };
    if (k === 'throw') {
      // released from his raised hand, aimed where the target is headed
      const lead = ATTACKS.throw.flight * 0.55;
      const s = Math.sin(yaw), c = Math.cos(yaw);
      a.ox = ARENA.x + c * 1.8 + s * 1.2;
      a.oy = ARENA.y + 7.6;
      a.oz = ARENA.z - s * 1.8 + c * 1.2;
      a.tx = target.x + (target.vx || 0) * lead + (random() - 0.5) * 3;
      a.ty = Math.max(ARENA.y, target.y + 0.9 + Math.min(0, (target.vy || 0) * lead * 0.5));
      a.tz = target.z + (target.vz || 0) * lead + (random() - 0.5) * 3;
    }
    a.target = k === 'throw' ? { x: a.tx, z: a.tz } : { x: target.x, z: target.z }; // he turns to it
    attacks.push(a);
  }

  function chooseAttack(near) {
    const target = pick(near);
    const closest = Math.min(...near.map((p) => Math.sqrt(dist2(p, ARENA.x, ARENA.z))));
    if (closest < ATTACKS.sweep.radius + 1 && random() < 0.6) {
      addAttack('sweep', target);
    } else if (random() < 0.4) {
      addAttack('slam', target);
      if (ph >= 2) addAttack('slam', target, 1.0); // a second ring right behind the first
    } else {
      const volley = 1 + Math.min(ph, 2);
      for (let i = 0; i < volley; i++) addAttack('throw', i === 0 ? target : pick(near), i * 0.55);
    }
    atkTimer = ATTACK_GAP[ph] * (0.8 + random() * 0.4);
  }

  // ---------------------------------------------------------------- tick
  /** players: [{ id, x, y, z, vx, vy, vz }] (feet positions) */
  function tick(dt, players) {
    tm += dt;
    for (const a of attacks) a.age += dt;
    attacks = attacks.filter((a) => a.age < attackEnd(a) + 0.4);

    const near = players.filter((p) => dist2(p, ARENA.x, ARENA.z) < ARENA.leash ** 2);
    const engaged = st !== 'dormant' && st !== 'defeated';
    if (engaged) {
      fightT += dt;
      alone = near.length ? 0 : alone + dt;
      if (alone > ABANDON_TIME) { reset(); return; }
    }

    // face whoever he is about to hit, else the closest player
    const focus = attacks.find((a) => a.age < a.wind);
    const watch = near.length
      ? near.reduce((b, p) => (dist2(p, ARENA.x, ARENA.z) < dist2(b, ARENA.x, ARENA.z) ? p : b))
      : null;
    const look = focus?.target ?? watch;
    if (look && st !== 'stunned' && st !== 'defeated') yaw = Math.atan2(look.x - ARENA.x, look.z - ARENA.z);

    switch (st) {
      case 'dormant':
        if (AGGRO_ENABLED && players.some((p) => dist2(p, ARENA.x, ARENA.z) < ARENA.aggro ** 2)) startFight(players.length);
        break;
      case 'intro':
        if (tm >= INTRO_TIME) beginShield(players.length);
        break;
      case 'recover':
        if (tm >= RECOVER_TIME) beginShield(players.length);
        break;
      case 'shielded': {
        if (mode === 'coop' && players.length < cells.length) setupCells(players.length); // someone left
        if (mode === 'solo' && players.length > 1) setupCells(players.length); // someone joined
        for (const c of cells) {
          if (!c.lit || c.done) continue;
          const [x, y, z] = c.spot;
          const touched = players.some((p) => (p.x - x) ** 2 + (p.y + 0.9 - y) ** 2 + (p.z - z) ** 2 < PYLON_RADIUS ** 2);
          if (mode === 'solo') {
            if (touched) {
              c.done = true; c.lit = false;
              const next = cells.find((n) => !n.done);
              if (next) next.lit = true;
            }
          } else {
            if (touched) c.charge = SYNC_TIME[ph];
            else c.charge = Math.max(0, c.charge - dt);
          }
        }
        const broken = mode === 'solo' ? cells.every((c) => c.done) : cells.every((c) => c.charge > 0);
        if (broken) {
          solved++;
          for (const c of cells) { c.lit = false; c.done = true; }
          attacks = attacks.filter((a) => a.age >= a.wind); // he drops whatever he was winding up
          setState('stunned');
          break;
        }
        atkTimer -= dt;
        if (atkTimer <= 0 && near.length) chooseAttack(near);
        break;
      }
      case 'stunned':
        if (tm >= STUN_TIME) { setState('recover'); cells = []; }
        break;
      default:
        break;
    }
  }

  /** A player's strike. Returns true if it landed (only while stunned). */
  function hit(dmg) {
    if (st !== 'stunned') return false;
    const amount = Math.max(0, Math.min(MAX_HIT, Number(dmg) || 0));
    if (!amount) return false;
    const floor = Math.round(maxHp * (PHASES - 1 - ph) / PHASES);
    hp = Math.max(floor, hp - amount);
    if (hp <= 0) {
      hp = 0;
      attacks = [];
      setState('defeated');
    } else if (hp <= floor) {
      ph = Math.min(PHASES - 1, ph + 1);
      setState('recover');
      cells = [];
    }
    return true;
  }

  function restart() {
    if (st === 'defeated') reset();
  }

  const r1 = (n) => Math.round(n * 10) / 10;
  const r2 = (n) => Math.round(n * 100) / 100;

  function snapshot() {
    return {
      st, ph, hp, mhp: maxHp, tm: r2(tm), ft: r1(fightT), yaw: r2(yaw), mode, solved,
      dur: st === 'intro' ? INTRO_TIME : st === 'stunned' ? STUN_TIME : st === 'recover' ? RECOVER_TIME : 0,
      sync: SYNC_TIME[ph],
      cells: cells.map((c) => [c.spot[0], c.spot[1], c.spot[2], c.done ? 3 : c.charge > 0 ? 2 : c.lit ? 1 : 0, r1(c.charge)]),
      atk: attacks.filter((a) => a.age >= 0).map((a) => {
        const o = { id: a.id, k: a.k, age: r2(a.age), wind: a.wind };
        if (a.k === 'throw') {
          o.ox = r2(a.ox); o.oy = r2(a.oy); o.oz = r2(a.oz);
          o.tx = r2(a.tx); o.ty = r2(a.ty); o.tz = r2(a.tz);
        }
        return o;
      }),
    };
  }

  return { tick, hit, restart, reset, snapshot, get state() { return st; } };
}
