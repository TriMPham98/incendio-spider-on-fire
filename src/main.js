import * as THREE from 'three';
import { createEnvironment } from './world/environment.js';
import { createCity } from './world/city.js';
import { createPlayer } from './player/player.js';
import { createPipeline } from './render/pipeline.js';
import { initTitleScreen } from './ui/titleScreen.js';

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

// Debug handle for profiling/headless checks (read-only use).
window.__game = { renderer, scene, camera, player, colliders };
player.update(0); // position camera behind hero at spawn before entering

const titleScreen = document.getElementById('title-screen');
const hud = document.getElementById('hud');
let started = !titleScreen;
if (started && hud) hud.classList.add('visible');

let titleController = null;

function enterGame() {
  if (started) return;
  started = true;
  if (hud) hud.classList.add('visible');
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
  pipeline.render(dt);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  pipeline.setSize(window.innerWidth, window.innerHeight);
});
