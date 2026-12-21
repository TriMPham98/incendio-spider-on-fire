import { GLITCH_SECONDS, glitchEnvelope } from '../glitchTiming.js';
import * as THREE from 'three';

// Each cut keeps the live suit's albedo and skinned normals. Work in camera
// space around the chest so the panels stay attached through flips and dives.
function echoMaterial(layer, base, amount, tick, center) {
  return new THREE.ShaderMaterial({
    transparent: true,
    defines: base.map ? { SUIT_MAP: 1 } : {},
    uniforms: {
      layer: { value: layer }, amount, tick, center,
      suitMap: { value: base.map }, tint: { value: base.color },
    },
    vertexShader: /* glsl */ `
      #include <skinning_pars_vertex>
      uniform float layer, amount, tick;
      uniform vec3 center;
      varying vec2 panel, suitUV;
      varying vec3 normalView;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        normalView = normalMatrix * objectNormal;
        suitUV = uv;
        vec2 pivot = (viewMatrix * vec4(center, 1.0)).xy;
        vec2 pos = mvPosition.xy - pivot;
        float jitter = sin(tick * 4.3 + layer * 2.7);
        float angle = amount * (layer * 0.31 + jitter * 0.16);
        mat2 turn = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
        vec2 shift = layer == 0.0 ? vec2(0.06, -0.55) : vec2(layer * 0.48, layer * 0.29);
        panel = mix(pos, turn * pos, amount) + amount * (shift + vec2(jitter, -jitter) * 0.11);
        mvPosition.xy = pivot + panel;
        gl_Position = projectionMatrix * mvPosition;
        // Bias the panels just forward of the original surface, keeping self-occlusion.
        gl_Position.z += projectionMatrix[3][2] * 0.32 * amount / max(0.6, gl_Position.w);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float layer, amount, tick;
      uniform vec3 tint;
      #ifdef SUIT_MAP
        uniform sampler2D suitMap;
      #endif
      varying vec2 panel, suitUV;
      varying vec3 normalView;
      void main() {
        if (amount < 0.045) discard;
        float slope = layer == 0.0 ? -0.54 : 0.37 * layer;
        float cut = panel.y + slope * panel.x + 0.16 * sin(tick * 2.7 + layer);
        float edge = fract(cut * 1.35 + layer * 0.31);
        float grit = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.7, 31.1))) * 4375.5);
        if (edge + grit * 0.036 > 0.16 + amount * 0.52) discard;

        vec3 albedo = tint;
        #ifdef SUIT_MAP
          albedo *= texture2D(suitMap, suitUV).rgb;
        #endif
        vec3 n = normalize(normalView);
        float light = 0.46 + 0.54 * max(0.0, dot(n, vec3(-0.45, 0.55, 0.7)));
        float value = max(albedo.r, max(albedo.g, albedo.b));
        float white = smoothstep(0.25, 0.72, min(albedo.r, min(albedo.g, albedo.b)));
        vec3 ink = layer < 0.0 ? vec3(0.005, 0.89, 1.15) : vec3(1.6, 0.004, 0.035);
        if (layer == 0.0) ink = edge < 0.24 ? vec3(1.7, 0.64, 0.01) : vec3(1.45, 0.01, 0.62);
        vec3 col = ink * (0.045 + 1.32 * sqrt(value)) * light;
        col = mix(col, albedo * 1.7, layer < 0.0 ? 0.52 : 0.19);
        col = mix(col, vec3(2.2, 2.45, 2.7), white);
        float hatch = smoothstep(0.28, 0.57, fract(dot(gl_FragCoord.xy, vec2(0.27, 0.19))));
        col *= mix(0.38 + 0.62 * hatch, 1.0, max(white, light * 0.65));
        gl_FragColor = vec4(col, smoothstep(0.04, 0.52, amount));
      }
    `,
  });
}

// Copy world-space bones relative to the feet. The frozen pose travels with
// the player, even at swing speed. No animation or IK runs on the copies.
function createPoseEcho(source, origin, interval) {
  const bones = source.bones.map(() => new THREE.Bone());
  const skeleton = new THREE.Skeleton(bones, source.boneInverses);
  let saved = bones.map(() => new THREE.Matrix4());
  let pending = Number.isFinite(interval) ? bones.map(() => new THREE.Matrix4()) : null;
  const parts = source.bones.map(bone => {
    for (let b = bone; b; b = b.parent) {
      if (b.userData.glitchPart) return b.userData.glitchPart;
    }
    return 0;
  });
  let next = interval;
  function capture(root, target) {
    source.bones.forEach((bone, i) => {
      const m = target[i].copy(bone.matrixWorld).elements;
      m[12] -= root.x;
      m[13] -= root.y;
      m[14] -= root.z;
    });
  }
  capture(origin, saved);
  if (pending) capture(origin, pending);
  function update(root, elapsed, tick, strength) {
    if (elapsed >= next) {
      // Show the preceding sample, never the pose currently on screen.
      const swap = saved;
      saved = pending;
      pending = swap;
      capture(root, pending);
      next = elapsed + interval;
    }
    for (let i = 0; i < bones.length; i++) {
      const m = bones[i].matrixWorld.copy(saved[i]).elements;
      const part = parts[i];
      const phase = tick * 2.4 + part * 4.1;
      const shift = part ? strength * (part === 2 ? 0.16 : part >= 5 ? 0.12 : 0.065) : 0;
      m[12] += root.x + shift * Math.sin(phase);
      m[13] += root.y + shift * Math.cos(phase * 1.7);
      m[14] += root.z + shift * Math.cos(phase);
    }
  }
  return { skeleton, update };
}

// Story beats can call play() independently of the local suit selection.
export function createDimensionalGlitch(player, pipeline, sound) {
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const amount = { value: 0 }, tick = { value: 0 }, outgoing = { value: 0 };
  const center = { value: new THREE.Vector3() };
  const materials = new Map();
  const echoes = [], poses = [];
  const root = new THREE.Vector3(), lastRoot = new THREE.Vector3();
  let meshes = [], duration = 0, elapsed = 0;
  let shown = null, stopSound;

  function readSuit() {
    const suit = [];
    player.object.traverseVisible(o => { if (o.isSkinnedMesh) suit.push(o); });
    return suit;
  }

  function pose() {
    const t = elapsed / duration;
    (player.torso ?? player.object).getWorldPosition(center.value);
    tick.value = Math.floor(t * 12);
    amount.value = glitchEnvelope(t);
    outgoing.value = amount.value * (1 - THREE.MathUtils.smoothstep(t, 0.52, 0.82));
    for (const p of poses) p.update(root, elapsed, tick.value, amount.value);
  }

  function clear() {
    for (const echo of echoes) echo.removeFromParent();
    for (const p of poses) p.skeleton.dispose();
    echoes.length = poses.length = 0;
    duration = 0;
  }

  function addLayer(suit, layer, interval, origin) {
    const copies = new Map();
    for (const mesh of suit) {
      const base = mesh.material;
      const key = (base.map?.uuid ?? '') + ':' + base.color.getHexString() + ':' + layer;
      if (!materials.has(key)) {
        materials.set(key, echoMaterial(layer, base, layer === -1 ? outgoing : amount, tick, center));
      }
      let skeleton = mesh.skeleton;
      if (interval) {
        if (!copies.has(skeleton)) {
          const copy = createPoseEcho(skeleton, origin, interval);
          copies.set(skeleton, copy);
          poses.push(copy);
        }
        skeleton = copies.get(skeleton).skeleton;
      }
      const echo = new THREE.SkinnedMesh(mesh.geometry, materials.get(key));
      echo.bind(skeleton, mesh.bindMatrix);
      echo.frustumCulled = false;
      echo.raycast = () => {};
      // Attached skinning cancels the parent transform. Frozen bones already
      // contain the suit's scale and orientation, including after detachment.
      player.object.add(echo);
      echoes.push(echo);
    }
  }

  function play({ seconds = GLITCH_SECONDS, audio = true } = {}, previous = null) {
    clear();
    const length = Number.isFinite(seconds) ? Math.max(0.08, seconds) : GLITCH_SECONDS;
    stopSound?.();
    stopSound = audio ? sound.glitch(length, player.skinId) : undefined;
    meshes = readSuit();
    if (calm?.matches) return;
    duration = length;
    elapsed = 0;
    player.object.updateWorldMatrix(true, true);
    root.setFromMatrixPosition(player.object.matrixWorld);
    addLayer(previous ?? meshes, -1, previous ? Infinity : 0.13, previous ? lastRoot : root);
    addLayer(meshes, 0, 0.083, root);
    addLayer(meshes, 1, 0, root);
    pose();
    pipeline.triggerGlitch?.(duration, player.torso);
  }

  function update(dt) {
    const skin = player.skinId;
    root.copy(player.object.position);
    if (skin && skin !== shown) {
      const previous = shown ? meshes : null;
      shown = skin;
      if (previous) play({}, previous);
      else meshes = readSuit();
    } else if (duration) {
      elapsed += dt;
      if (elapsed >= duration || calm?.matches) clear();
      else {
        player.object.updateWorldMatrix(true, true);
        pose();
      }
    }
    lastRoot.copy(root);
  }

  return { play, update };
}
