import * as THREE from 'three';
import { createEnvironment } from './world/environment.js';
import { createCity } from './world/city.js';
import { createPlayer } from './player/player.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  environment.update(dt);
  city.update(dt);
  player.update(dt);
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
