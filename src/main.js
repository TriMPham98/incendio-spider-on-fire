import * as THREE from 'three';
import { createEnvironment } from './world/environment.js';
import { createCity } from './world/city.js';
import { createPlayer } from './player/player.js';
import { createPipeline } from './render/pipeline.js';
import { initTitleScreen } from './ui/titleScreen.js';
import { createMultiplayer, getSavedCallsign } from './net/multiplayer.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 4000);

// Contracts (see README "Team split"):
//   createEnvironment(scene, renderer) -> { update(dt) }
//   createCity(scene) -> { colliders: THREE.Box3[], update(dt) }
//   createPlayer(scene, camera, domElement, { colliders }) -> { object: THREE.Object3D, update(dt) }
const environment = createEnvironment(scene, renderer);
const city = createCity(scene);
const colliders = [...city.colliders, ...(environment.colliders ?? [])];
const player = createPlayer(scene, camera, renderer.domElement, { colliders });
environment.setFocus?.(player.object); // lets the sun's shadow camera follow the player
const pipeline = createPipeline(renderer, scene, camera);

const titleScreen = document.getElementById('title-screen');
const hud = document.getElementById('hud');
const mpHud = document.getElementById('mp-hud');
const mpHudDot = document.getElementById('mp-hud-dot');
const mpHudCount = document.getElementById('mp-hud-count');
const mpHudPing = document.getElementById('mp-hud-ping');
const mpRoster = document.getElementById('mp-roster');
const mpHudNote = document.getElementById('mp-hud-note');
const titleMpDot = document.getElementById('title-mp-dot');
const titleMpText = document.getElementById('title-mp-text');
const nameInput = document.getElementById('mp-name-input');

function renderMultiplayerStatus(info) {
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
      tag.textContent = p.isSelf ? `P${p.slot + 1} · You` : `P${p.slot + 1}`;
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

const multiplayer = createMultiplayer({
  scene,
  camera,
  player,
  onStatusChange: renderMultiplayerStatus,
});

if (nameInput) {
  nameInput.value = getSavedCallsign();
  nameInput.addEventListener('input', () => {
    multiplayer.setPlayerName(nameInput.value);
  });
}

// Debug handle for profiling/headless checks (read-only use).
window.__game = { renderer, scene, camera, player, colliders, multiplayer };
player.update(0); // position camera behind hero at spawn before entering

let started = !titleScreen;
if (started) {
  if (hud) hud.classList.add('visible');
  if (mpHud) mpHud.classList.add('visible');
}

let titleController = null;

function enterGame() {
  if (started) return;
  started = true;
  if (nameInput) multiplayer.setPlayerName(nameInput.value);
  if (hud) hud.classList.add('visible');
  if (mpHud) mpHud.classList.add('visible');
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
    const lock = renderer.domElement.requestPointerLock?.();
    if (lock && typeof lock.catch === 'function') lock.catch(() => {});
  } catch {}
}

if (titleScreen) {
  titleController = initTitleScreen({ titleScreen, onEnter: enterGame });
}

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  environment.update(dt);
  city.update(dt);
  if (started) player.update(dt);
  multiplayer.update(dt);
  pipeline.render(dt);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  pipeline.setSize(window.innerWidth, window.innerHeight);
});
