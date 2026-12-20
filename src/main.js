import { suitSettings } from './player/suit.js';
import * as THREE from 'three';
import { pickLook } from './player/attention.js';
import { createEnvironment } from './world/environment.js';
import { createCity } from './world/city.js';
import { isInSanctuary, naveDepth } from './world/config.js';
import { createCityAudio } from './world/cityAudio.js';
import { createPlayer } from './player/player.js';
import { createPipeline } from './render/pipeline.js';
import { initTitleScreen } from './ui/titleScreen.js';
import { createMenuScreen } from './ui/menuScreen.js';
import { createPlayerTracker } from './ui/playerTracker.js';
import { createMultiplayer, getSavedCallsign, getSavedCharacter } from './net/multiplayer.js';
import { createCharacterSelect } from './ui/characterSelect.js';
import { preloadCharacter, isCharacterCached } from './player/characterRig.js';
import { CHARACTERS } from './player/characterList.js';
import { createBoss } from './boss/boss.js';
import { createPointMeme } from './ui/pointMeme.js';
import { createCombatHud } from './ui/combatHud.js';
import { createReticle } from './ui/reticle.js';
import { createOnboarding } from './ui/onboarding.js';
import { createComicFx } from './ui/comicFx.js';
import { createPhotoMode } from './ui/photoMode.js';
import { createAuraEvents } from './ui/auraEvents.js';
import { getAttack, getKit } from './player/attackData.js';
import { createHitStop, hitStopFor } from './player/hitStop.js';
import { setMuted as setAudioMuted, setPaused as setAudioPaused, setVolume, previewMix, setDuck } from './audio/bus.js';
import { bindUiSounds, uiSound } from './audio/ui.js';
import { createCloseAudio } from './world/closeAudio.js';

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
let worldReady = false;
let renderLoopActive = false;
let lobbyTimer = 0;
let pendingCharPick = null;
let titleController = null;
let menuScreen = null;
let multiplayer = null;
let cityAudio = null;
let closeAudio = null;
let rendererRef = null;
let sceneRef = null;
let cameraRef = null;
let pipelineRef = null;
let environmentRef = null;
let cityRef = null;
let playerRef = null;
let playerTrackerRef = null;
let bossRef = null;
let pointMemeRef = null;
let onboardingRef = null;
let auraEvents = null;

// Start fetching ONLY the player's selected character immediately so its network download
// overlaps with world construction without competing against the other 40+ MB of GLBs.
preloadCharacter(getSavedCharacter());

const characterSelect = createCharacterSelect({
  container: document.getElementById('char-select'),
  note: document.getElementById('char-note'),
  onPick: (id) => {
    uiSound.character(id);
    if (multiplayer) {
      multiplayer.pickCharacter(id);
      if (!started && worldReady) warmUpActiveCharacter();
    } else {
      pendingCharPick = id;
      preloadCharacter(id);
    }
  },
});
const menuCharacterSelect = createCharacterSelect({
  container: document.getElementById('menu-char-select'),
  note: document.getElementById('menu-char-note'),
  describe: (id) => {
    const kit = getKit(id);
    return [kit.special, kit.pull].map((move) => getAttack(move).label).join(', ');
  },
  onPick: (id) => {
    uiSound.character(id);
    multiplayer?.pickCharacter(id);
  },
});
bindUiSounds(titleScreen, document.getElementById('game-menu'), menuBtn);
const characterLabel = (id) => CHARACTERS.find((c) => c.id === id)?.label ?? 'Incendio';

const combatHud = createCombatHud();
const reticle = createReticle();
const hitStop = createHitStop();
const comicFx = createComicFx();
const photoMode = createPhotoMode();

if (nameInput) {
  nameInput.value = getSavedCallsign();
  nameInput.addEventListener('input', () => {
    multiplayer?.setPlayerName(nameInput.value);
  });
}

function revealHud() {
  if (menuBtn) menuBtn.classList.add('visible');
  if (mpHud) mpHud.classList.add('visible');
  if (minimapWrap) minimapWrap.classList.add('visible');
  if (playerMarkers) playerMarkers.classList.add('visible');
  combatHud.setVisible(true);
}

const timer = new THREE.Timer();
const _audioRight = new THREE.Vector3(1, 0, 0);
const _audioState = { pos: null, right: _audioRight, vel: null, grounded: true, started: false, chopper: null, dive: 0, spireCinema: 0 };
const _headPos = new THREE.Vector3();
const _envState = { spireCinema: 0, clock: null };
const _lookTargets = [];
let _selfTarget = null;

function updateLooks() {
  const player = playerRef;
  const boss = bossRef;
  if (!player || !boss || !multiplayer) return;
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

// Solo pause: with the menu open, the game started and nobody else in the room, the simulation
// freezes. Real time keeps flowing into `timer` every frame, so resuming never sees a large dt.
let paused = false;
let pausedSkin = null;
let snapNoirNext = true;

function shouldPause() {
  return started && (Boolean(menuScreen?.isOpen) || playerRef.inspecting) && !multiplayer.remotes.size;
}

// Photo Mode: I freezes a solo game where it stands. With others in the room it orbits live.
function syncPhotoMode() {
  photoMode.setActive(started && playerRef.inspecting && !menuScreen?.isOpen, {
    heroId: playerRef.character,
    frozen: !multiplayer.remotes.size,
  });
}

let shownSkin = null;
/** A new suit tears in through the glitch. */
function syncSuitSwitch() {
  const skin = playerRef.skinId;
  if (!skin || skin === shownSkin) return;
  const first = shownSkin === null;
  shownSkin = skin;
  if (first || !started) return;
  pipelineRef.triggerGlitch?.();
  uiSound.glitch();
}

function syncPause() {
  const next = shouldPause();
  if (next === paused) return;
  paused = next;
  pausedSkin = playerRef.skinId;
  setAudioPaused(paused);
  multiplayer.setPaused(paused);
  if (!paused) bossRef.resync?.();
  menuScreen?.setLive?.(!paused);
}

// Feet of the other heroes in the room: drivers stop for them, and perches make room for them.
const _others = [];
function otherHeroes() {
  _others.length = 0;
  if (multiplayer?.online) for (const r of multiplayer.remotes.values()) if (r.hasState) _others.push(r.position);
  return _others;
}

function frame() {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  syncPause();
  const tier = pipelineRef.tier ?? 2;
  suitSettings.tier = tier;
  syncPhotoMode();
  photoMode.update(dt);
  if (paused) {
    // dt 0: graphics-tier changes still apply, nothing advances
    environmentRef.update(0, tier, _envState);
    cityRef.update(0, playerRef, tier);
    multiplayer.update(dt);
    // a suit picked in the menu loads while paused; one tiny step poses the new model
    if (playerRef.skinId !== pausedSkin) {
      pausedSkin = playerRef.skinId;
      playerRef.update(0.001);
    }
    syncSuitSwitch();
    if (photoMode.active) playerRef.updateInspectCamera(dt, photoMode);
    reticle.update(0, { visible: false, charId: playerRef.character, lock: false });
    comicFx.update(0, { visible: false });
    pipelineRef.render(dt, { speedBlur: 0, noir: playerRef.character === 'noir', snapNoir: snapNoirNext, photoFilter: photoMode.filter }); // real dt keeps adaptive quality measuring
    snapNoirNext = false;
    return;
  }
  const gameDt = hitStop.step(dt);
  _envState.spireCinema = started ? playerRef.spireCinema : 0;
  _envState.clock = multiplayer.clock;
  environmentRef.update(dt, tier, _envState);
  cityRef.update(dt, playerRef, tier, otherHeroes());
  pointMemeRef.update(dt);
  if (started) {
    updateLooks();
    if (photoMode.active) playerRef.setPhotoLens(photoMode);
    playerRef.update(gameDt);
    syncSuitSwitch();
  }
  _audioRight.set(Math.cos(playerRef.yaw), 0, -Math.sin(playerRef.yaw));
  _audioState.pos = playerRef.object.position;
  _audioState.vel = playerRef.velocity;
  _audioState.grounded = playerRef.grounded;
  _audioState.started = started;
  _audioState.chopper = environmentRef.chopperPos;
  _audioState.dive = started ? playerRef.diveIntensity : 0;
  _audioState.spireCinema = _envState.spireCinema;
  cityAudio.update(dt, _audioState);
  closeAudio.update(_audioState);
  multiplayer.update(dt);
  playerTrackerRef.update(dt);
  bossRef.update(gameDt, started);
  const bossSt = bossRef.state;
  reticle.update(dt, {
    visible: started && !playerRef.inspecting && !menuScreen?.isOpen && bossSt !== 'defeated', // the victory card sits there
    charId: playerRef.character,
    lock: playerRef.combat.hasLock || bossRef.aimLock,
    sweetSpot: playerRef.swing.active && !playerRef.swing.zipping && playerRef.swing.latched ? playerRef.swing.releaseHint : 0,
    pointLaunch: playerRef.swing.pointLaunchWindow,
    webLow: playerRef.resources.webLow,
    webReloading: playerRef.resources.reloading,
    webReloadFrac: playerRef.resources.reloadFrac,
  });
  if (started) {
    // "Click to continue" owns the screen until the pointer is captured; a boss fight is no time for lessons
    onboardingRef.update(dt, Boolean(document.pointerLockElement) && !menuScreen?.isOpen && !playerRef.inspecting && bossSt === 'dormant');
  }
  document.body.classList.toggle('spire-cinema', _envState.spireCinema > 0.5);
  auraEvents.update(dt);
  comicFx.update(dt, {
    visible: started && !menuScreen?.isOpen && !photoMode.active,
    headWorldPos: _headPos.copy(playerRef.object.position).setY(playerRef.object.position.y + 1.65),
    camera: cameraRef,
  });
  setDuck('boss', started && bossSt !== 'dormant' && bossSt !== 'defeated' ? 4.5 : 0);
  pipelineRef.render(dt, { speedBlur: started ? playerRef.speedBlur : 0,
    noir: playerRef.character === 'noir',
    snapNoir: snapNoirNext,
    chroma: started ? playerRef.diveIntensity * 0.8 : 0,
    rainLens: started ? lensRain(dt) : 0,
    photoFilter: photoMode.filter,
  });
  snapNoirNext = false;
}

// Drops gather on the lens when it tips up at the rain or falls through it, never indoors.
let lensWet = 0;
function lensRain(dt) {
  const p = playerRef.object.position;
  const up = THREE.MathUtils.smoothstep(cameraRef.getWorldDirection(_headPos).y, 0.05, 0.6);
  const want = photoMode.active ? 0 : (1 - naveDepth(p)) * Math.max(up, playerRef.diveIntensity);
  lensWet += (want - lensWet) * (1 - Math.exp(-dt * (want > lensWet ? 2.5 : 0.8)));
  return lensWet;
}

function startRenderLoop() {
  if (renderLoopActive || !rendererRef) return;
  renderLoopActive = true;
  if (lobbyTimer) {
    clearInterval(lobbyTimer);
    lobbyTimer = 0;
  }
  timer.update();
  timer.getDelta(); // discard paused time on the title screen
  rendererRef.setAnimationLoop(frame);
}

function enterGame() {
  if (started) return;
  started = true;
  snapNoirNext = true;
  startRenderLoop();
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
      // Start adaptive quality monitoring only once the title curtain is gone.
      pipelineRef?.setMonitoring?.(true);
    };
    titleScreen.addEventListener('transitionend', onTransitionEnd);
    setTimeout(() => {
      titleController?.beginFade();
      titleScreen.classList.add('entering');
    }, 90);
    setTimeout(hide, 650);
  } else {
    pipelineRef?.setMonitoring?.(true);
  }
  try {
    const lock = rendererRef?.domElement?.requestPointerLock?.();
    if (lock && typeof lock.catch === 'function') lock.catch(() => {});
  } catch {}
}

// Bind title screen immediately so the animated curtain renders and responds on frame 0.
if (titleScreen) {
  titleController = initTitleScreen({
    titleScreen,
    onEnter: enterGame,
    isBlocked: () => Boolean(menuScreen?.isOpen),
    isReady: () => worldReady,
  });
  titleController.setProgress(0.06, 'Building Midtown...');
} else {
  revealHud();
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

function renderMultiplayerStatus(info) {
  characterSelect.render(info);
  menuCharacterSelect.render(info);
  const mine = info.characters?.find((c) => c.mine)?.id;
  document.documentElement.style.setProperty('--accent', CHARACTERS.find((c) => c.id === mine)?.accent ?? '#ff6a1a');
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
    } else if (info.status === 'offline' && import.meta.env.DEV) {
      mpHudNote.hidden = false;
      mpHudNote.textContent = 'Start server with npm run dev or npm run server';
    } else {
      mpHudNote.hidden = true;
      mpHudNote.textContent = '';
    }
  }
}

const yieldFrame = () => (titleScreen ? new Promise((r) => requestAnimationFrame(r)) : Promise.resolve());

async function compileSceneShaders() {
  if (!rendererRef || !sceneRef || !cameraRef) return;
  // Temporarily reveal hidden custom-shader VFX (web silk, dust, boss shield) so WebGL
  // compiles them during warmup instead of hitching on the player's first swing or attack.
  const restored = [];
  sceneRef.traverse((obj) => {
    const mat = obj.material;
    const hasCustomShader = Array.isArray(mat)
      ? mat.some((m) => m?.isShaderMaterial)
      : Boolean(mat?.isShaderMaterial);
    if (!hasCustomShader) return;
    for (let cur = obj; cur && cur !== sceneRef; cur = cur.parent) {
      if (!cur.visible) {
        restored.push(cur);
        cur.visible = true;
      }
    }
  });
  try {
    if (typeof rendererRef.compileAsync === 'function') {
      await rendererRef.compileAsync(sceneRef, cameraRef);
    } else {
      rendererRef.compile(sceneRef, cameraRef);
    }
  } catch {
    try { rendererRef.compile(sceneRef, cameraRef); } catch {}
  } finally {
    for (let i = restored.length - 1; i >= 0; i--) restored[i].visible = false;
  }
}

async function warmUpScene() {
  const tier = pipelineRef.tier ?? 2;
  suitSettings.tier = tier;
  playerRef.update(0); // position camera behind hero at spawn before entering
  environmentRef.update(0, tier);
  cityRef.update(0, playerRef, tier);
  bossRef.update(0, false);

  await compileSceneShaders();

  // Render 2 silent frames while the title screen is opaque so the shadow map, wet-street
  // reflector, HalfFloat MSAA target, Bloom mip chain, and GPU textures are resident in VRAM.
  const noir = playerRef.character === 'noir';
  pipelineRef.render(0, { speedBlur: 0, noir, snapNoir: true });
  await yieldFrame();
  pipelineRef.render(0, { speedBlur: 0, noir, snapNoir: true });
}

async function warmUpActiveCharacter() {
  if (!playerRef || !rendererRef || !pipelineRef || started) return;
  await playerRef.whenCharacterReady();
  if (started) return;
  playerRef.update(0);
  await compileSceneShaders();
  if (!started) pipelineRef.render(0, { speedBlur: 0, noir: playerRef.character === 'noir', snapNoir: true });
}

// While idle on the title screen after initial warmup, gently cache the remaining suits one
// by one so quick-switching (1-4) or remote players feel instant. Stops immediately on Enter.
function tricklePreloadRemainingCharacters() {
  const remaining = CHARACTERS.map((c) => c.id).filter((id) => !isCharacterCached(id));
  if (!remaining.length) return;
  let i = 0;
  const next = () => {
    if (started || i >= remaining.length) return;
    const id = remaining[i++];
    if (isCharacterCached(id)) { next(); return; }
    preloadCharacter(id).finally(() => {
      if (!started && i < remaining.length) setTimeout(next, 600);
    });
  };
  setTimeout(next, 800);
}

// Quick suit switching with 1 / 2 / 3 / 4 (Miles / Gwen / Noir / Peter) when playing
window.addEventListener('keydown', (e) => {
  if (!started || menuScreen?.isOpen) return;
  if (e.target?.matches?.('input, textarea')) return;
  if (e.code === 'Digit1') multiplayer?.pickCharacter('miles');
  else if (e.code === 'Digit2') multiplayer?.pickCharacter('gwen');
  else if (e.code === 'Digit3') multiplayer?.pickCharacter('noir');
  else if (e.code === 'Digit4') multiplayer?.pickCharacter('peter');
});

async function bootWorld() {
  // Let the browser paint the title screen immediately before starting WebGL / city build.
  await yieldFrame();

  const renderer = new THREE.WebGLRenderer({ antialias: false, stencil: false, powerPreference: 'high-performance' });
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
  sceneRef = scene;
  cameraRef = camera;

  // Contracts (see README "Team split"):
  //   createEnvironment(scene, renderer) -> { update(dt) }
  //   createCity(scene) -> { colliders: THREE.Box3[], update(dt) }
  //   createPlayer(scene, camera, domElement, { colliders }) -> { object: THREE.Object3D, update(dt) }
  const environment = createEnvironment(scene, renderer);
  environmentRef = environment;
  titleController?.setProgress(0.28, 'Building Midtown...');
  await yieldFrame();

  const city = createCity(scene);
  cityRef = city;
  environment.setOccluders(city.colliders);
  cityAudio = createCityAudio({ city });
  const colliders = [...city.colliders, ...(environment.colliders ?? [])];
  titleController?.setProgress(0.55, 'Preparing hero...');
  await yieldFrame();

  const player = createPlayer(scene, camera, renderer.domElement, {
    colliders,
    poles: city.poles, trafficCars: city.trafficCars, helicopter: environment.helicopter,
    crowd: otherHeroes,
    onTimePulse: (sec, slow) => hitStop.pulse(sec, slow),
    onAuraEvent: (name, info) => auraEvents?.onMoment(name, info),
  });
  playerRef = player;
  closeAudio = createCloseAudio({ grid: player.grid, signs: city.signPositions });
  _selfTarget = { id: 'self', kind: 'player', pos: player.object.position, height: 1.85, defeated: false };
  environment.setFocus?.(player.object);

  menuScreen = createMenuScreen({
    menuEl: document.getElementById('game-menu'),
    menuBtn,
    titleControlsBtn: document.getElementById('title-controls-btn'),
    canvas: renderer.domElement,
    isGameStarted: () => started,
    onOpenChange: (open) => {
      player.setInputEnabled(!open);
      if (open) menuScreen?.setLive?.(!(started && !multiplayer?.remotes.size));
    },
    onRespawn: () => player.respawn(),
    onSensitivityChange: (val) => player.setSensitivity(val),
    onMuteChange: (muted) => setAudioMuted(muted),
    onVolumeChange: (group, value) => {
      setVolume(group, value);
      if (menuScreen) previewMix();
    },
  });

  let pipeline;
  try {
    pipeline = createPipeline(renderer, scene, camera);
  } catch (err) {
    console.warn('[pipeline] falling back to direct renderer', err);
    pipeline = {
      render(dt, { noir = false } = {}) {
        renderer.domElement.style.filter = noir ? 'grayscale(1)' : '';
        renderer.render(scene, camera);
      },
      setSize(nw, nh) { renderer.setSize(nw, nh); },
    };
  }
  pipelineRef = pipeline;
  if (titleScreen) pipeline.setMonitoring?.(false);

  bindPreference('quality', pipeline.quality ?? 'auto', (v) => pipeline.setQuality?.(v));
  bindPreference('motion', matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 100, (v) => player.setCameraMotion(Number(v) / 100));
  bindPreference('fabric', true, (v) => suitSettings.detail = v);
  bindPreference('on-twos', false, (v) => suitSettings.onTwos = v);

  environment.setOnThunder((bolt) => cityAudio.playThunder(bolt));
  auraEvents = createAuraEvents({ comicFx, pipeline, city, cityAudio, camera, right: _audioRight });

  multiplayer = createMultiplayer({
    scene,
    camera,
    player,
    onStatusChange: renderMultiplayerStatus,
  });
  if (pendingCharPick) {
    multiplayer.pickCharacter(pendingCharPick);
    pendingCharPick = null;
  }

  const playerTracker = createPlayerTracker({ camera, player, multiplayer });
  playerTrackerRef = playerTracker;
  const boss = createBoss({ scene, camera, player, multiplayer, onHitMarker: () => reticle.hit(), onHitStop: hitStop.add });
  bossRef = boss;

  // Wire spiderperson combat targets (Kingpin + remote players), hit resolution, and HUD
  const _combatTargets = [];
  player.combat.setTargetProvider(() => {
    _combatTargets.length = 0;
    const bt = boss.getCombatTarget?.();
    if (bt) _combatTargets.push(bt);
    for (const r of multiplayer.remotes.values()) {
      if (!r.hasState || isInSanctuary(r.position)) continue;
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

  player.combat.setHitHandler(({ target, attack, charId, impulse, isPull, isRanged, hitPos }) => {
    if (!target) return;
    auraEvents.onHit(attack, charId, hitPos);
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

  const pointMeme = createPointMeme({
    player,
    multiplayer,
    camera,
    isActive: () => started && !menuScreen?.isOpen,
  });
  pointMemeRef = pointMeme;
  onboardingRef = createOnboarding({ player, toggle: document.getElementById('tutorial-toggle') });

  // Debug handle for profiling/headless checks (read-only use).
  window.__game = { renderer, scene, camera, player, colliders, multiplayer, playerTracker, menuScreen, boss, cityAudio, pipeline, city, environment, photoMode, comicFx, auraEvents };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    pipeline.setSize(window.innerWidth, window.innerHeight);
  });

  titleController?.setProgress(0.74, 'Suiting up...');
  const waitHero = () => Promise.race([
    player.whenCharacterReady(),
    new Promise((r) => setTimeout(r, 6000)),
  ]);
  const initialChar = player.character;
  await waitHero();
  if (player.character !== initialChar) await waitHero();

  titleController?.setProgress(0.88, 'Warming up graphics...');
  await yieldFrame();
  await warmUpScene();

  worldReady = true;
  titleController?.notifyReady();

  if (!titleScreen) {
    startRenderLoop();
    pipeline.setMonitoring?.(true);
  } else if (!started) {
    // Keep LAN lobby heartbeats alive without rendering the hidden 3D scene at 60 FPS.
    lobbyTimer = setInterval(() => {
      if (!started) multiplayer.update(0.25);
    }, 250);
    tricklePreloadRemainingCharacters();
  }
}

bootWorld();
