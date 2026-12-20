import { blocks, WORLD, isInNave } from '../src/world/config.js';
import { createWebSocketServer, READY_STATE } from './ws.js';
import { CHARACTER_IDS, isCharacterId } from '../src/player/characterList.js';
import { createBossAuthority } from '../src/boss/bossLogic.js';

export const DEFAULT_MAX_PLAYERS = blocks.length;
const BOSS_TICK_MS = 50;     // 20 Hz simulation
const BOSS_SEND_EVERY = 2;   // 10 Hz snapshots
const BOSS_HITS_PER_SEC = 8; // per player, generous for the 0.3 s blast cooldown
const POINT_RANGE = 30;      // m: max distance between two heroes for the point meme
const POINT_AT_RADIUS = 4.5; // m: generous chest radius so moving players still match
const POINT_CHEST = 1.35;    // m above the feet
const POINT_GRACE_MS = 450;  // ms: tolerate network transit when one player's pose just ended
const POINT_MEME_LINES = 4;  // matches MEME_LINES.length in src/ui/pointMeme.js

function sanitizeName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t<>]/g, '').trim().slice(0, 16);
  return cleaned || fallback;
}

function finite(n, fallback = 0) {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function sanitizeState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const swinging = Boolean(raw.sw);
  const state = {
    x: finite(raw.x, 0),
    y: finite(raw.y, 0.25),
    z: finite(raw.z, 14),
    vx: finite(raw.vx, 0),
    vy: finite(raw.vy, 0),
    vz: finite(raw.vz, 0),
    f: finite(raw.f, 0),       // facing yaw
    ti: finite(raw.ti, 0),     // body tilt
    fl: finite(raw.fl, 0),     // flip angle
    g: Boolean(raw.g),         // grounded
    cl: Boolean(raw.cl),       // climbing
    cv: finite(raw.cv, 0),
    cr: finite(raw.cr, 0),
    dv: Boolean(raw.dv),
    sr: Math.max(0, Math.min(1, finite(raw.sr, 0))),
    rc: Math.max(0, Math.min(1, finite(raw.rc, 0))),
    rs: Math.max(-1, Math.min(1, finite(raw.rs, 0))),
    sp: Boolean(raw.sp),       // sprint
    sw: swinging,              // swinging
    zp: Boolean(raw.zp),       // zipping
    tn: finite(raw.tn, 0),     // rope tension
    wr: Boolean(raw.wr),       // rope wrapped
    ac: finite(raw.ac, 0),     // attachCount
  };
  if (raw.pt) {                // pointing (easter egg) at px/py/pz (and optional target id pi)
    state.pt = true;
    state.px = finite(raw.px, state.x);
    state.py = finite(raw.py, state.y + 1.3);
    state.pz = finite(raw.pz, state.z);
    if (typeof raw.pi === 'string' && raw.pi.length > 0 && raw.pi.length <= 16) {
      state.pi = raw.pi;
    }
  }
  if (swinging) {
    state.sh = raw.sh === 0 ? 0 : 1;
    state.pm = Boolean(raw.pm);
    state.sk = Math.max(0, Math.min(1, finite(raw.sk, 0)));
    state.st = Math.max(-1, Math.min(1, finite(raw.st, 0)));
    state.sv = Math.max(0, Math.min(2, Math.floor(finite(raw.sv, 0))));
    state.ax = finite(raw.ax, state.x);
    state.ay = finite(raw.ay, state.y + 10);
    state.az = finite(raw.az, state.z);
    state.fx = finite(raw.fx, state.ax);
    state.fy = finite(raw.fy, state.ay);
    state.fz = finite(raw.fz, state.az);
  }
  if (typeof raw.at === 'string' && raw.at.length <= 24) {
    state.at = raw.at;
    state.au = Math.max(0, Math.min(1, finite(raw.au, 0)));
    state.aq = finite(raw.aq, 0);
    if (typeof raw.tx === 'number' && Number.isFinite(raw.tx)) {
      state.tx = finite(raw.tx, state.x);
      state.ty = finite(raw.ty, state.y + 1.3);
      state.tz = finite(raw.tz, state.z);
    }
  }
  if (typeof raw.jp === 'string' && raw.jp.length <= 28) {
    state.jp = raw.jp;
    state.ju = Math.max(0, Math.min(1, finite(raw.ju, 0)));
    state.jq = finite(raw.jq, 0);
  }
  if (Number.isInteger(raw.mv) && raw.mv > 0 && raw.mv <= 17) { // contact move (MOVE in src/player/hero.js)
    state.mv = raw.mv;
    state.mu = Math.max(0, Math.min(1, finite(raw.mu, 0)));
  }
  return state;
}

function getSpawnOffset(slot) {
  const { x, y, z } = blocks[slot % blocks.length].spawn;
  return { x: x - WORLD.spawn.x, y: y - WORLD.spawn.y, z: z - WORLD.spawn.z };
}

export function createMultiplayerRoom({ maxPlayers = DEFAULT_MAX_PLAYERS, quiet = false } = {}) {
  const wss = createWebSocketServer({ heartbeatMs: 15000 });
  const players = new Map(); // id -> { id, slot, name, ws, state, joinedAt }
  const activeMemePairs = new Set(); // sorted "idA|idB" pairs currently mid-meme
  let nextId = 1;

  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  function clearMemePairsFor(playerId) {
    for (const key of activeMemePairs) {
      const [a, b] = key.split('|');
      if (a === playerId || b === playerId) activeMemePairs.delete(key);
    }
  }

  function isPointingPose(s) {
    return Boolean(s && s.pt && !s.sw && !s.cl && !s.at);
  }

  function activePointSnapshot(p, now) {
    if (isPointingPose(p.state)) return p.state;
    if (p.lastPoint && now - p.lastPoint.at <= POINT_GRACE_MS) return p.lastPoint.state;
    return null;
  }

  function aimsAt(pointerState, targetId, targetState) {
    if (pointerState.pi && pointerState.pi === targetId) return true;
    const dx = pointerState.px - targetState.x;
    const dy = pointerState.py - (targetState.y + POINT_CHEST);
    const dz = pointerState.pz - targetState.z;
    return Math.hypot(dx, dy, dz) <= POINT_AT_RADIUS;
  }

  function checkPointMeme(actor) {
    const now = Date.now();
    const s = actor.state;
    if (isPointingPose(s)) {
      actor.lastPoint = { at: now, state: s };
    } else {
      // a pose that drops for a packet or two is the same pose: no second banner for one point
      if (!actor.lastPoint || now - actor.lastPoint.at > POINT_GRACE_MS) clearMemePairsFor(actor.id);
      return;
    }

    for (const other of players.values()) {
      if (other.id === actor.id || !other.state) continue;
      const otherPt = activePointSnapshot(other, now);
      if (!otherPt) {
        activeMemePairs.delete(pairKey(actor.id, other.id));
        continue;
      }
      const dist = Math.hypot(
        other.state.x - s.x,
        other.state.y - s.y,
        other.state.z - s.z,
      );
      if (dist > POINT_RANGE) continue;
      if (!aimsAt(s, other.id, other.state)) continue;
      if (!aimsAt(otherPt, actor.id, s)) continue;

      const key = pairKey(actor.id, other.id);
      if (activeMemePairs.has(key)) continue;
      activeMemePairs.add(key);

      const lineIdx = Math.floor(Math.random() * POINT_MEME_LINES);
      broadcast({
        type: 'point-meme',
        a: actor.id,
        b: other.id,
        aName: actor.name,
        bName: other.name,
        lineIdx,
      });
      log(`Point meme! ${actor.name} <-> ${other.name}`);
    }
  }

  // The Kingpin fight is simulated here so every player sees the same boss.
  const boss = createBossAuthority();
  let bossTicks = 0;
  let bossLastState = boss.state;
  const bossTimer = setInterval(() => {
    if (players.size === 0) return;
    // everyone is frozen in a solo pause menu: the fight waits for them
    if (![...players.values()].some((p) => !p.paused)) return;
    const bodies = [];
    for (const p of players.values()) if (p.state) bodies.push({ id: p.id, ...p.state });
    boss.tick(BOSS_TICK_MS / 1000, bodies);
    if (boss.state !== bossLastState) {
      log(`Kingpin: ${bossLastState} -> ${boss.state}`);
      bossLastState = boss.state;
    }
    if (++bossTicks % BOSS_SEND_EVERY === 0) broadcast({ type: 'boss', b: boss.snapshot() });
  }, BOSS_TICK_MS);
  bossTimer.unref?.();

  const log = (...args) => {
    if (!quiet) console.log('[incendio-mp]', ...args);
  };

  function allocateSlot() {
    const used = new Set();
    for (const p of players.values()) used.add(p.slot);
    for (let s = 0; s < maxPlayers; s++) {
      if (!used.has(s)) return s;
    }
    return -1;
  }

  // characters are first come, first served: one wearer each
  function characterHolder(character) {
    for (const p of players.values()) if (p.character === character) return p;
    return null;
  }

  // the requested character if free, else the first free one, else none (box hero)
  function allocateCharacter(requested) {
    if (isCharacterId(requested) && !characterHolder(requested)) return requested;
    return CHARACTER_IDS.find((c) => !characterHolder(c)) ?? null;
  }

  function broadcast(payload, excludeId = null) {
    const raw = JSON.stringify(payload);
    for (const p of players.values()) {
      if (p.id === excludeId) continue;
      if (p.ws.readyState === READY_STATE.OPEN) {
        p.ws.send(raw);
      }
    }
  }

  function snapshotPlayer(p) {
    return {
      id: p.id,
      slot: p.slot,
      name: p.name,
      character: p.character,
      state: p.state,
    };
  }

  function getStatus() {
    return {
      online: players.size,
      maxPlayers,
      players: [...players.values()]
        .sort((a, b) => a.slot - b.slot)
        .map((p) => ({ id: p.id, slot: p.slot, name: p.name, character: p.character })),
    };
  }

  wss.on('connection', (ws, req) => {
    const slot = allocateSlot();
    if (slot === -1) {
      ws.send(JSON.stringify({
        type: 'full',
        maxPlayers,
        count: players.size,
        message: `Server is full (${players.size}/${maxPlayers} players).`,
      }));
      ws.close(4000, 'Room full');
      log(`Rejected connection: room full (${players.size}/${maxPlayers})`);
      return;
    }

    const id = `p${nextId++}`;
    let requestedName = '';
    let requestedCharacter = '';
    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      requestedName = url.searchParams.get('name') || '';
      requestedCharacter = url.searchParams.get('char') || '';
    } catch {}

    const name = sanitizeName(requestedName, `Player ${slot + 1}`);
    const spawnOffset = getSpawnOffset(slot);
    const player = {
      id,
      slot,
      name,
      character: allocateCharacter(requestedCharacter),
      ws,
      state: null,
      joinedAt: Date.now(),
    };

    const existingPlayers = [...players.values()].map(snapshotPlayer);
    players.set(id, player);

    ws.send(JSON.stringify({
      type: 'welcome',
      id,
      slot,
      name,
      character: player.character,
      maxPlayers,
      spawnOffset,
      serverTime: Date.now(),
      players: existingPlayers,
      boss: boss.snapshot(),
    }));

    broadcast({ type: 'join', player: snapshotPlayer(player) }, id);
    log(`${name} (${id}, slot ${slot + 1}, ${player.character ?? 'incendio'}) joined — ${players.size}/${maxPlayers} online`);

    ws.on('message', (raw, isBinary) => {
      if (isBinary) return;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'state': {
          const clean = sanitizeState(msg.s);
          if (!clean) return;
          player.state = clean;
          broadcast({ type: 'state', id, t: Date.now(), s: clean }, id);
          checkPointMeme(player);
          break;
        }
        case 'name': {
          const nextName = sanitizeName(msg.name, `Player ${player.slot + 1}`);
          if (nextName !== player.name) {
            player.name = nextName;
            broadcast({ type: 'name', id, name: nextName });
            log(`${id} renamed to ${nextName}`);
          }
          break;
        }
        case 'pick': {
          const want = msg.character === null ? null : msg.character;
          if (want !== null && !isCharacterId(want)) return;
          if (want === player.character) return;
          const holder = want && characterHolder(want);
          if (holder) {
            ws.send(JSON.stringify({ type: 'pick-denied', character: want, by: holder.name }));
            return;
          }
          player.character = want;
          broadcast({ type: 'character', id, character: want });
          log(`${player.name} (${id}) is now ${want ?? 'incendio'}`);
          break;
        }
        case 'pause': {
          player.paused = msg.paused === true;
          break;
        }
        case 'boss-hit': {
          const now = Date.now();
          player.hitTimes = (player.hitTimes || []).filter((t) => now - t < 1000);
          if (player.hitTimes.length >= BOSS_HITS_PER_SEC) return;
          player.hitTimes.push(now);
          boss.hit(finite(msg.dmg, 0));
          break;
        }
        case 'boss-restart': {
          boss.restart();
          break;
        }
        case 'combat': {
          const target = typeof msg.targetId === 'string' ? players.get(msg.targetId) : null;
          if (!target || target.id === id || target.ws.readyState !== READY_STATE.OPEN) break;
          if (isInNave(player.state) || isInNave(target.state)) break;
          const clampImp = (v) => Math.max(-35, Math.min(35, finite(v, 0)));
          target.ws.send(JSON.stringify({
            type: 'combat',
            from: id,
            charId: typeof msg.charId === 'string' ? msg.charId.slice(0, 16) : null,
            pull: Boolean(msg.pull),
            ix: clampImp(msg.ix),
            iy: clampImp(msg.iy),
            iz: clampImp(msg.iz),
          }));
          break;
        }
        case 'ping': {
          ws.send(JSON.stringify({ type: 'pong', t: finite(msg.t, Date.now()) }));
          break;
        }
        default:
          break;
      }
    });

    ws.on('close', () => {
      if (!players.has(id)) return;
      players.delete(id);
      clearMemePairsFor(id);
      if (players.size === 0) boss.reset(); // an empty room starts the next fight fresh
      broadcast({ type: 'leave', id });
      log(`${player.name} (${id}) left — ${players.size}/${maxPlayers} online`);
    });
  });

  function attach(httpServer, { path = '/ws' } = {}) {
    const onUpgrade = (req, socket, head) => {
      let pathname = '';
      try {
        pathname = new URL(req.url || '/', 'http://localhost').pathname;
      } catch {
        return;
      }
      if (pathname !== path) return;
      wss.handleUpgrade(req, socket, head);
    };

    httpServer.on('upgrade', onUpgrade);

    return {
      room: { players, getStatus, maxPlayers },
      close() {
        httpServer.off('upgrade', onUpgrade);
        clearInterval(bossTimer);
        wss.closeAll();
      },
    };
  }

  return {
    wss,
    players,
    maxPlayers,
    getStatus,
    attach,
    close: () => { clearInterval(bossTimer); wss.closeAll(); },
  };
}
