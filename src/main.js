import { suitSettings } from './player/suit.js';
import * as THREE from 'three';
import { pickLook } from './player/attention.js';
import { createEnvironment } from './world/environment.js';
import { createCity } from './world/city.js';
import { createCityAudio } from './world/cityAudio.js';
import { createPlayer } from './player/player.js';
import { createPipeline } from './render/pipeline.js';
import { initTitleScreen } from './ui/titleScreen.js';
import { createMenuScreen } from './ui/menuScreen.js';
import { createPlayerTracker } from './ui/playerTracker.js';
import { createMultiplayer, getSavedCallsign } from './net/multiplayer.js';
import { createCharacterSelect } from './ui/characterSelect.js';
import { preloadCharacter } from './player/characterRig.js';
import { CHARACTERS } from './player/characterList.js';
import { createBoss } from './boss/boss.js';
import { createPointMeme } from './ui/pointMeme.js';
import { createCombatHud } from './ui/combatHud.js';
import { createReticle } from './ui/reticle.js';
import { createHitStop, hitStopFor } from './player/hitStop.js';
import { setMuted as setAudioMuted, setDuck } from './audio/bus.js';

const titleScreen = document.getElementById('title-screen');
const menuBtn = document.getElementById('menu-btn');
const mpHud = document.getElementById('mp-hud');
const minimapWrap = document.getElementById('minimap-wrap');
const playerMarkers = document.getElementById('player-markers');
const mpHudDot = document.getElementById('mp-hud-dot');
const mpHudCount = document.getElementById('mp-hud-count');
const mpHudPing = document.getElementById('mp-hud-ping');
const mpRoster = document.getElementById('mp-roster');
const mpHudNote = document.getElementById('mp-hud-note');
const titleMpDot = document.getElementById('title-mp-dot');
const titleMpText = document.getElementById('title-mp-text');
const nameInput = document.getElementById('mp-name-input');

let started = !titleScreen;
let titleController = null;
let menuScreen = null;
let multiplayer = null;
let cityAudio = null;
let rendererRef = null;

for (const c of CHARACTERS) preloadCharacter(c.id); // remote players may wear any of them
const characterSelect = createCharacterSelect({
  container: document.getElementById('char-select'),
  note: document.getElementById('char-note'),
  onPick: (id) => multiplayer?.pickCharacter(id),
});
const menuCharacterSelect = createCharacterSelect({
  container: document.getElementById('menu-char-select'),
  note: document.getElementById('menu-char-note'),
  onPick: (id) => multiplayer?.pickCharacter(id),
});
const characterLabel = (id) => CHARACTERS.find((c) => c.id === id)?.label ?? 'Incendio';

const combatHud = createCombatHud();
const reticle = createReticle();
const hitStop = createHitStop();

function revealHud() {
  if (menuBtn) menuBtn.classList.add('visible');
  if (mpHud) mpHud.classList.add('visible');
  if (minimapWrap) minimapWrap.classList.add('visible');
  if (playerMarkers) playerMarkers.classList.add('visible');
  combatHud.setVisible(true);
}

function enterGame() {
  if (started) return;
  started = true;
  cityAudio?.onEnterGame();
  if (menuScreen?.isOpen) menuScreen.close({ lockPointer: false });
  if (nameInput && multiplayer) multiplayer.setPlayerName(nameInput.value);
  revealHud();
  if (titleScreen) {
    let done = false;
    const onTransitionEnd = (e) => {
      if (e.target === titleScreen && e.propertyName === 'opacity') hide();
    };
    const hide = () => {
      if (done) return;
      done = true;
      titleScreen.removeEventListener('transitionend', onTransitionEnd);
      titleController?.destroy();
      titleController = null;
      titleScreen.hidden = true;
    };
    titleScreen.addEventListener('transitionend', onTransitionEnd);
    setTimeout(() => { titleScreen.classList.add('entering'); }, 120);
    setTimeout(hide, 1100);
  }
  try {
    const lock = rendererRef?.domElement?.requestPointerLock?.();
    if (lock && typeof lock.catch === 'function') lock.catch(() => {});
  } catch {}
}

// Bind title screen immediately so clicking/pressing Enter always responds right away.
if (titleScreen) {
  titleController = initTitleScreen({
    titleScreen,
    onEnter: enterGame,
    isBlocked: () => Boolean(menuScreen?.isOpen),
  });
} else {
  revealHud();
}

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
rendererRef = renderer;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.2, 1200);

// Contracts (see README "Team split"):
//   createEnvironment(scene, renderer) -> { update(dt) }
//   createCity(scene) -> { colliders: THREE.Box3[], update(dt) }
//   createPlayer(scene, camera, domElement, { colliders }) -> { object: THREE.Object3D, update(dt) }
const environment = createEnvironment(scene, renderer);
const city = createCity(scene);
cityAudio = createCityAudio({ city });
const colliders = [...city.colliders, ...(environment.colliders ?? [])];
const player = createPlayer(scene, camera, renderer.domElement, {
  colliders,
  onTimePulse: (sec, slow) => hitStop.pulse(sec, slow),
});
environment.setFocus?.(player.object);
menuScreen = createMenuScreen({
  menuEl: document.getElementById('game-menu'),
  menuBtn,
  titleControlsBtn: document.getElementById('title-controls-btn'),
  canvas: renderer.domElement,
  isGameStarted: () => started,
  onOpenChange: (open) => player.setInputEnabled(!open),
  onRespawn: () => player.respawn(),
  onSensitivityChange: (val) => player.setSensitivity(val),
  onMuteChange: (muted) => setAudioMuted(muted),
});
let pipeline;
try {
  pipeline = createPipeline(renderer, scene, camera);
} catch (err) {
  console.warn('[pipeline] falling back to direct renderer', err);
  pipeline = {
    render() { renderer.render(scene, camera); },
    setSize(nw, nh) { renderer.setSize(nw, nh); },
  };
}

function bindPreference(id, initial, apply) {
  const element = document.getElementById(id);
  const field = element.type === 'checkbox' ? 'checked' : 'value';
  const key = 'incendio.' + id;
  let value;
  try { value = JSON.parse(localStorage.getItem(key)); } catch {}
  if (id === 'quality' && new URLSearchParams(location.search).has('quality')) value = initial;
  element[field] = value ?? initial;
  apply(element[field]);
  element.addEventListener('input', () => {
    apply(element[field]);
    try { localStorage.setItem(key, JSON.stringify(element[field])); } catch {}
  });
}
bindPreference('quality', pipeline.quality ?? 'auto', v => pipeline.setQuality?.(v));
bindPreference('motion', matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 100, v => player.setCameraMotion(Number(v) / 100));
bindPreference('fabric', true, v => suitSettings.detail = v);

function renderMultiplayerStatus(info) {
  characterSelect.render(info);
  menuCharacterSelect.render(info);
  const dotClass = `mp-status-dot ${info.status}`;
  if (titleMpDot) titleMpDot.className = dotClass;
  if (mpHudDot) mpHudDot.className = dotClass;

  let summary = info.message;
  if (info.status === 'connected') {
    summary = `LAN · ${info.players.length}/${info.maxPlayers} online`;
  } else if (info.status === 'full') {
    summary = `Room full (${info.maxPlayers}/${info.maxPlayers})`;
  } else if (info.status === 'offline') {
    summary = 'Solo mode';
  }
  if (titleMpText) titleMpText.textContent = summary;
  if (mpHudCount) mpHudCount.textContent = summary;

  if (mpHudPing) {
    mpHudPing.textContent = info.status === 'connected' && info.pingMs != null ? `${info.pingMs} ms` : '';
  }

  if (mpRoster) {
    mpRoster.textContent = '';
    for (const p of info.players) {
      const li = document.createElement('li');
      li.className = 'mp-roster-item';
      const swatch = document.createElement('span');
      swatch.className = 'mp-roster-swatch';
      swatch.style.background = p.color;
      swatch.style.boxShadow = `0 0 8px ${p.color}`;
      const label = document.createElement('span');
      label.textContent = p.name;
      const tag = document.createElement('span');
      tag.className = 'mp-roster-tag';
      if (!p.isSelf) tag.dataset.rosterId = p.id;
      const who = characterLabel(p.character);
      tag.textContent = p.isSelf ? `P${p.slot + 1} · ${who} · You` : `P${p.slot + 1} · ${who}`;
      li.append(swatch, label, tag);
      mpRoster.appendChild(li);
    }
  }

  if (mpHudNote) {
    if (info.status === 'full') {
      mpHudNote.hidden = false;
      mpHudNote.textContent = `Max ${info.maxPlayers} players reached. Retrying...`;
    } else if (info.status === 'offline') {
      mpHudNote.hidden = false;
      mpHudNote.textContent = 'Start server with npm run dev or npm run server';
    } else {
      mpHudNote.hidden = true;
      mpHudNote.textContent = '';
    }
  }
}

multiplayer = createMultiplayer({
  scene,
  camera,
  player,
  onStatusChange: renderMultiplayerStatus,
});
const playerTracker = createPlayerTracker({ camera, player, multiplayer });
const boss = createBoss({ scene, camera, player, multiplayer, onHitMarker: () => reticle.hit(), onHitStop: hitStop.add });

// Wire spiderperson combat targets (Kingpin + remote players), hit resolution, and HUD
const _combatTargets = [];
player.combat.setTargetProvider(() => {
  _combatTargets.length = 0;
  const bt = boss.getCombatTarget?.();
  if (bt) _combatTargets.push(bt);
  for (const r of multiplayer.remotes.values()) {
    if (!r.hasState) continue;
    _combatTargets.push({
      id: r.id,
      kind: 'player',
      pos: r.position,
      radius: 0.65,
      height: 1.85,
      defeated: false,
    });
  }
  return _combatTargets;
});

// Heads turn toward Kingpin and each other. Worked out on each client, nothing is sent.
const _lookTargets = [];
const _selfTarget = { id: 'self', kind: 'player', pos: player.object.position, height: 1.85, defeated: false };
function updateLooks() {
  _lookTargets.length = 0;
  const bt = boss.getCombatTarget?.();
  if (bt) _lookTargets.push(bt);
  for (const r of multiplayer.remotes.values()) {
    if (r.hasState) _lookTargets.push({ id: r.id, kind: 'player', pos: r.position, height: 1.85, defeated: false });
  }
  player.setLook(pickLook(player.object.position, player.facing, _lookTargets));
  if (!multiplayer.remotes.size) return;
  _lookTargets.push(_selfTarget);
  for (const r of multiplayer.remotes.values()) {
    if (r.hasState) r.setLook(pickLook(r.position, r.facing, _lookTargets, r.id));
  }
}

player.combat.setHitHandler(({ target, attack, charId, impulse, isPull, isRanged, hitPos }) => {
  if (!target) return;
  if (target.kind === 'boss') {
    boss.applyPlayerAttack?.({ attack, charId, isPull, isRanged, hitPos });
  } else if (target.kind === 'player' && multiplayer.online) {
    reticle.hit();
    hitStop.add(hitStopFor(attack));
    multiplayer.send({
      type: 'combat',
      targetId: target.id,
      charId,
      pull: Boolean(isPull),
      ix: Math.round((impulse.x || 0) * 10) / 10,
      iy: Math.round((impulse.y || 0) * 10) / 10,
      iz: Math.round((impulse.z || 0) * 10) / 10,
    });
  }
});

player.setCombatHudHandler((state) => combatHud.render(state));

// Quick suit switching with 1 / 2 / 3 / 4 (Miles / Gwen / Noir / Peter) when playing
window.addEventListener('keydown', (e) => {
  if (!started || menuScreen?.isOpen) return;
  if (e.target?.matches?.('input, textarea')) return;
  if (e.code === 'Digit1') multiplayer?.pickCharacter('miles');
  else if (e.code === 'Digit2') multiplayer?.pickCharacter('gwen');
  else if (e.code === 'Digit3') multiplayer?.pickCharacter('noir');
  else if (e.code === 'Digit4') multiplayer?.pickCharacter('peter');
});

const pointMeme = createPointMeme({
  player,
  multiplayer,
  camera,
  isActive: () => started && !menuScreen?.isOpen,
});

if (nameInput) {
  nameInput.value = getSavedCallsign();
  nameInput.addEventListener('input', () => {
    multiplayer.setPlayerName(nameInput.value);
  });
}

// Debug handle for profiling/headless checks (read-only use).
window.__game = { renderer, scene, camera, player, colliders, multiplayer, playerTracker, menuScreen, boss, cityAudio };
player.update(0); // position camera behind hero at spawn before entering

const _audioRight = new THREE.Vector3(1, 0, 0);
const _audioState = { pos: player.object.position, right: _audioRight, vel: player.velocity, grounded: true, started: false };

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  const gameDt = hitStop.step(dt);
  suitSettings.tier = pipeline.tier ?? 2;
  environment.update(dt, pipeline.tier);
  city.update(dt, player, pipeline.tier);
  pointMeme.update(dt);
  if (started) {
    updateLooks();
    player.update(gameDt);
  }
  _audioRight.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  _audioState.grounded = player.grounded;
  _audioState.started = started;
  cityAudio.update(dt, _audioState);
  multiplayer.update(dt);
  playerTracker.update(dt);
  boss.update(gameDt, started);
  const bossSt = boss.state;
  reticle.update(dt, {
    visible: started && !player.inspecting && !menuScreen?.isOpen && bossSt !== 'defeated', // the victory card sits there
    charId: player.character,
    lock: player.combat.hasLock || boss.aimLock,
    sweetSpot: player.swing.active && !player.swing.zipping && player.swing.latched ? player.swing.releaseHint : 0,
    pointLaunch: player.swing.pointLaunchWindow,
  });
  setDuck('boss', started && bossSt !== 'dormant' && bossSt !== 'defeated' ? 4.5 : 0);
  pipeline.render(dt, { speedBlur: started ? player.speedBlur : 0 });
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  pipeline.setSize(window.innerWidth, window.innerHeight);
});
