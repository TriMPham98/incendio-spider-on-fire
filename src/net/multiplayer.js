import { blocks } from '../world/config.js';
import { createRemotePlayer } from './remotePlayer.js';
import { getPlayerPalette } from './palettes.js';
import { CHARACTERS, isCharacterId } from '../player/characterList.js';

const SEND_INTERVAL = 1 / 30; // 30 Hz state updates
const PING_INTERVAL = 3.0;    // seconds
const STORAGE_KEY = 'incendio.callsign';
const CHARACTER_KEY = 'incendio.character';

function resolveServerUrl(name, character) {
  const params = new URLSearchParams(window.location.search);
  const override = params.get('server');
  let base;
  if (override) {
    base = override.startsWith('ws://') || override.startsWith('wss://')
      ? override
      : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${override}`;
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${window.location.host}/ws`;
  }
  const url = new URL(base);
  if (name) url.searchParams.set('name', name);
  if (character) url.searchParams.set('char', character);
  return url.toString();
}

export function getSavedCallsign() {
  try {
    return (localStorage.getItem(STORAGE_KEY) || '').trim().slice(0, 16);
  } catch {
    return '';
  }
}

export function saveCallsign(name) {
  try {
    const clean = String(name || '').trim().slice(0, 16);
    if (clean) localStorage.setItem(STORAGE_KEY, clean);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export function getSavedCharacter() {
  try {
    const id = localStorage.getItem(CHARACTER_KEY);
    return isCharacterId(id) ? id : CHARACTERS[0].id;
  } catch {
    return CHARACTERS[0].id;
  }
}

function saveCharacter(id) {
  try { localStorage.setItem(CHARACTER_KEY, id); } catch {}
}

export function createMultiplayer({ scene, camera, player, onStatusChange, onBoss, onPointMeme } = {}) {
  const remotes = new Map(); // id -> RemotePlayer
  let ws = null;
  let status = 'connecting'; // connecting | connected | full | offline
  let statusMessage = 'Connecting to local server...';
  let maxPlayers = blocks.length;
  let self = null; // { id, slot, name, palette, character }
  let desiredName = getSavedCallsign();
  // the character this player wants; the server may hand out another (first come, first served)
  let desiredCharacter = getSavedCharacter();
  let pickNote = '';
  player.setCharacter?.(desiredCharacter); // solo until the server answers
  let pingMs = null;
  let clockOffset = 0; // ms from this machine's clock to the server's
  let sendAcc = 0;
  let pingAcc = 0;
  let lastSentPointing = false;
  let lastSentPointId = null;
  let reconnectDelay = 1500;
  let reconnectTimer = 0;
  let destroyed = false;

  function emitStatus() {
    if (!onStatusChange) return;
    const roster = [];
    if (self) {
      roster.push({
        id: self.id,
        slot: self.slot,
        name: self.name,
        color: self.palette.css,
        character: self.character,
        isSelf: true,
      });
    }
    for (const r of remotes.values()) {
      roster.push({
        id: r.id,
        slot: r.slot,
        name: r.name,
        color: r.palette.css,
        character: r.character,
        isSelf: false,
      });
    }
    roster.sort((a, b) => a.slot - b.slot);
    const online = status === 'connected' && self;
    const characters = CHARACTERS.map((c) => {
      const holder = online ? roster.find((p) => p.character === c.id) : null;
      const mine = online ? holder?.isSelf : c.id === desiredCharacter;
      return { ...c, mine: Boolean(mine), takenBy: holder && !holder.isSelf ? holder.name : null };
    });
    onStatusChange({
      characters,
      character: online ? self.character : desiredCharacter,
      pickNote,
      status,
      message: statusMessage,
      maxPlayers,
      self,
      players: roster,
      pingMs,
    });
  }

  function clearRemotes() {
    for (const r of remotes.values()) r.dispose();
    remotes.clear();
  }

  function addRemote(info) {
    if (!info || !info.id || info.id === self?.id) return;
    if (remotes.has(info.id)) {
      const existing = remotes.get(info.id);
      if (info.name) existing.setName(info.name);
      if (info.state) existing.applyState(info.state);
      return;
    }
    const remote = createRemotePlayer(scene, {
      id: info.id,
      slot: info.slot ?? 0,
      name: info.name || `Player ${(info.slot ?? 0) + 1}`,
      character: info.character ?? null,
      initialState: info.state || null,
      grid: player?.grid ?? null,
      helicopter: player?.helicopter ?? null,
    });
    remotes.set(info.id, remote);
  }

  function removeRemote(id) {
    const r = remotes.get(id);
    if (!r) return;
    r.dispose();
    remotes.delete(id);
  }

  function scheduleReconnect(ms) {
    if (destroyed) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (!destroyed) connect();
    }, ms);
  }

  let paused = false;

  function sendJson(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  function connect() {
    if (destroyed) return;
    clearTimeout(reconnectTimer);
    if (ws) {
      try { ws.close(); } catch {}
      ws = null;
    }

    status = 'connecting';
    statusMessage = 'Connecting...';
    emitStatus();

    let socket;
    try {
      socket = new WebSocket(resolveServerUrl(desiredName, desiredCharacter));
    } catch {
      status = 'offline';
      statusMessage = 'Solo mode (server offline)';
      emitStatus();
      scheduleReconnect(5000);
      return;
    }
    ws = socket;

    socket.addEventListener('open', () => {
      if (ws !== socket) return;
      reconnectDelay = 1500;
      sendAcc = SEND_INTERVAL; // send initial state immediately after welcome
      pingAcc = 0;
    });

    socket.addEventListener('message', (event) => {
      if (ws !== socket) return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'welcome': {
          clearRemotes();
          maxPlayers = msg.maxPlayers || blocks.length;
          const palette = getPlayerPalette(msg.slot ?? 0);
          self = {
            id: msg.id,
            slot: msg.slot ?? 0,
            name: msg.name || `Player ${(msg.slot ?? 0) + 1}`,
            palette,
            character: msg.character ?? null,
          };
          player.setSlotAppearance?.(palette, msg.spawnOffset, true);
          player.setCharacter?.(self.character);
          pickNote = self.character === desiredCharacter ? '' : takenNote(desiredCharacter);
          if (Array.isArray(msg.players)) {
            for (const p of msg.players) addRemote(p);
          }
          if (Number.isFinite(msg.serverTime)) clockOffset = msg.serverTime - Date.now();
          status = 'connected';
          statusMessage = 'Connected';
          if (msg.boss) onBoss?.(msg.boss);
          emitStatus();
          // Immediately share initial spawn position and measure ping
          sendJson({ type: 'state', s: player.getNetworkState() });
          sendJson({ type: 'ping', t: performance.now() });
          if (paused) sendJson({ type: 'pause', paused });
          break;
        }
        case 'join': {
          addRemote(msg.player);
          emitStatus();
          break;
        }
        case 'leave': {
          removeRemote(msg.id);
          emitStatus();
          break;
        }
        case 'state': {
          const r = remotes.get(msg.id);
          if (r) r.applyState(msg.s);
          break;
        }
        case 'name': {
          if (self && msg.id === self.id) {
            self.name = msg.name;
          } else {
            const r = remotes.get(msg.id);
            if (r) r.setName(msg.name);
          }
          emitStatus();
          break;
        }
        case 'character': {
          if (self && msg.id === self.id) {
            self.character = msg.character ?? null;
            player.setCharacter?.(self.character);
          } else {
            remotes.get(msg.id)?.setCharacter(msg.character ?? null);
          }
          emitStatus();
          break;
        }
        case 'pick-denied': {
          pickNote = `${labelOf(msg.character)} was taken by ${msg.by || 'another player'}`;
          emitStatus();
          break;
        }
        case 'boss': {
          if (msg.b) onBoss?.(msg.b);
          break;
        }
        case 'combat': {
          player.onCombatHitReceived?.(
            { x: msg.ix || 0, y: msg.iy || 0, z: msg.iz || 0 },
            msg.charId ?? null,
            Boolean(msg.pull),
          );
          break;
        }
        case 'point-meme': {
          onPointMeme?.(msg);
          break;
        }
        case 'pong': {
          if (typeof msg.t === 'number') {
            pingMs = Math.max(0, Math.round(performance.now() - msg.t));
            emitStatus();
          }
          break;
        }
        case 'full': {
          maxPlayers = msg.maxPlayers || blocks.length;
          status = 'full';
          statusMessage = msg.message || `Room full (${maxPlayers}/${maxPlayers})`;
          self = null;
          clearRemotes();
          emitStatus();
          break;
        }
        default:
          break;
      }
    });

    socket.addEventListener('close', (ev) => {
      if (ws !== socket) return;
      ws = null;
      pingMs = null;
      const wasFull = status === 'full' || ev.code === 4000;
      clearRemotes();
      self = null;
      pickNote = '';
      player.setCharacter?.(desiredCharacter);
      if (wasFull) {
        status = 'full';
        statusMessage = `Room full (${maxPlayers}/${maxPlayers})`;
        emitStatus();
        scheduleReconnect(6000);
      } else {
        status = 'offline';
        statusMessage = 'Solo mode (reconnecting...)';
        emitStatus();
        scheduleReconnect(reconnectDelay);
        reconnectDelay = Math.min(10000, Math.round(reconnectDelay * 1.6));
      }
    });

    socket.addEventListener('error', () => {
      // Close event handles state transition and reconnect scheduling
    });
  }

  function setPlayerName(rawName) {
    const clean = String(rawName || '').trim().slice(0, 16);
    desiredName = clean;
    saveCallsign(clean);
    if (status === 'connected' && self) {
      const nextName = clean || `Player ${self.slot + 1}`;
      self.name = nextName;
      sendJson({ type: 'name', name: nextName });
      emitStatus();
    }
  }

  const labelOf = (id) => CHARACTERS.find((c) => c.id === id)?.label ?? 'Incendio';
  const takenNote = (id) => `${labelOf(id)} is taken`;

  // claim a character; online the server arbitrates (first come, first served)
  function pickCharacter(id) {
    if (!isCharacterId(id)) return;
    desiredCharacter = id;
    saveCharacter(id);
    pickNote = '';
    if (status === 'connected' && self) {
      sendJson({ type: 'pick', character: id });
    } else {
      player.setCharacter?.(id);
    }
    emitStatus();
  }

  function resolvePointTarget(targetId) {
    if (!targetId) return null;
    if (self && targetId === self.id) return player.object.position;
    const r = remotes.get(targetId);
    return r && r.hasState ? r.position : null;
  }

  function sendStateNow() {
    if (status !== 'connected' || !ws || ws.readyState !== WebSocket.OPEN) return;
    sendAcc = 0;
    sendJson({ type: 'state', s: player.getNetworkState() });
  }

  function update(dt) {
    for (const r of remotes.values()) {
      r.update(dt, camera, resolvePointTarget);
    }
    if (status !== 'connected' || !ws || ws.readyState !== WebSocket.OPEN) return;

    const curPointing = Boolean(player.pointing);
    const curPointId = player.pointTargetId ?? null;
    const pointChanged = curPointing !== lastSentPointing || curPointId !== lastSentPointId;
    sendAcc += dt;
    if (pointChanged || sendAcc >= SEND_INTERVAL) {
      sendAcc = pointChanged ? 0 : sendAcc % SEND_INTERVAL;
      lastSentPointing = curPointing;
      lastSentPointId = curPointId;
      sendJson({ type: 'state', s: player.getNetworkState() });
    }

    pingAcc += dt;
    if (pingAcc >= PING_INTERVAL) {
      pingAcc = 0;
      sendJson({ type: 'ping', t: performance.now() });
    }
  }

  /** Tell the server this player is frozen in a solo pause, so the shared boss stops hunting them. */
  function setPaused(next) {
    next = Boolean(next);
    if (next === paused) return;
    paused = next;
    sendJson({ type: 'pause', paused });
  }

  function destroy() {
    destroyed = true;
    clearTimeout(reconnectTimer);
    clearRemotes();
    if (ws) {
      try { ws.close(1000, 'Client closed'); } catch {}
      ws = null;
    }
  }

  connect();

  return {
    update,
    setPaused,
    setPlayerName,
    pickCharacter,
    reconnect: connect,
    destroy,
    send: sendJson,
    sendStateNow,
    setOnBoss(fn) { onBoss = fn; },
    setOnPointMeme(fn) { onPointMeme = fn; },
    get online() { return status === 'connected' && !!self; },
    remotes,
    /** Seconds on a clock everyone in the room shares, or null with nobody else here. */
    get clock() { return status === 'connected' && remotes.size ? ((Date.now() + clockOffset) / 1000) % 1e6 : null; },
    get status() { return status; },
    get self() { return self; },
  };
}
