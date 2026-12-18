import * as THREE from 'three';
import { createEnvironment } from './world/environment.js';
import { createCity } from './world/city.js';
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

function revealHud() {
  if (menuBtn) menuBtn.classList.add('visible');
  if (mpHud) mpHud.classList.add('visible');
  if (minimapWrap) minimapWrap.classList.add('visible');
  if (playerMarkers) playerMarkers.classList.add('visible');
}

function enterGame() {
  if (started) return;
  started = true;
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
const colliders = [...city.colliders, ...(environment.colliders ?? [])];
const player = createPlayer(scene, camera, renderer.domElement, { colliders });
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
  onMuteChange: (muted) => player.setMuted(muted),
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
const boss = createBoss({ scene, camera, player, multiplayer });

if (nameInput) {
  nameInput.value = getSavedCallsign();
  nameInput.addEventListener('input', () => {
    multiplayer.setPlayerName(nameInput.value);
  });
}

// Debug handle for profiling/headless checks (read-only use).
window.__game = { renderer, scene, camera, player, colliders, multiplayer, playerTracker, menuScreen, boss };
player.update(0); // position camera behind hero at spawn before entering

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  environment.update(dt);
  city.update(dt);
  if (started) player.update(dt);
  multiplayer.update(dt);
  playerTracker.update(dt);
  boss.update(dt, started);
  pipeline.render(dt);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  pipeline.setSize(window.innerWidth, window.innerHeight);
});
