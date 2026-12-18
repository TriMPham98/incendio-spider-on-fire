import * as THREE from 'three';
import { createEnvironment } from './world/environment.js';
import { createCity } from './world/city.js';
import { createPlayer } from './player/player.js';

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
player.update(0); // position camera behind hero at spawn before entering

const titleScreen = document.getElementById('title-screen');
const hud = document.getElementById('hud');
let started = !titleScreen;
if (started && hud) hud.classList.add('visible');

function enterGame() {
  if (started) return;
  started = true;
  window.removeEventListener('keydown', onTitleKeyDown, true);
  if (hud) hud.classList.add('visible');
  if (titleScreen) {
    titleScreen.classList.add('entering');
    const hide = () => { titleScreen.hidden = true; };
    titleScreen.addEventListener('transitionend', hide, { once: true });
    setTimeout(hide, 700);
  }
  try {
    const lock = renderer.domElement.requestPointerLock?.();
    if (lock && typeof lock.catch === 'function') lock.catch(() => {});
  } catch {}
}

function onTitleKeyDown(e) {
  if (started) return;
  if (e.code === 'Enter' || e.code === 'Space') {
    e.preventDefault();
    e.stopImmediatePropagation();
    enterGame();
  } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
    e.stopImmediatePropagation();
  }
}

if (titleScreen) {
  titleScreen.addEventListener('click', enterGame);
  window.addEventListener('keydown', onTitleKeyDown, true);
}

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  environment.update(dt);
  city.update(dt);
  if (started) player.update(dt);
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
