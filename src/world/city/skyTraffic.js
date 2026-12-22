// High-altitude Midtown nightlife:
//   - 3 slow-sweeping volumetric rooftop searchlights
//   - An NYPD helicopter (helicopter.js) patrolling over the rooftops, its searchlight scanning Midtown.
//     Heroes can zip to it and hang on (player/heliRide.js)
// Beams stop at whatever building they hit, and are off on the lowest quality tier. No per-frame allocations.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createHelicopter, ROTOR, ROTOR_RADIUS } from './helicopter.js';
import { HELI_SPOTS } from '../config.js';

const RAYS = 48; // around each beam
const _from = new THREE.Vector3(), _dir = new THREE.Vector3();

function createBeamMaterial(colorHex, baseAlpha, length) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uAlpha: { value: baseAlpha },
      uLength: { value: length },
    },
    vertexShader: /* glsl */ `
      attribute vec2 reach; // how far along the full beam: this vertex, where its ray ends
      varying vec2 vReach;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vReach = reach;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAlpha;
      uniform float uLength;
      varying vec2 vReach;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        // Soft cylindrical core (fade at grazing silhouette edges so no hard cone edge shows)
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.75);
        // Smooth fade from the source into the midnight haze
        float along = smoothstep(0.0, 0.03, vReach.x) * pow(max(1.0 - vReach.x, 0.0), 1.45);
        // and over the last metres before a wall, so it lands without a hard rim
        float landing = smoothstep(0.0, 5.0, (vReach.y - vReach.x) * uLength);
        float a = edge * along * landing * uAlpha;
        if (a < 0.001) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
}

/** An open cone along +Y whose sides are each cut where the world stops them. */
function createBeam({ color, alpha, length, r0, r1 }) {
  const position = new THREE.BufferAttribute(new Float32Array(RAYS * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const reach = new THREE.BufferAttribute(new Float32Array(RAYS * 4), 2).setUsage(THREE.DynamicDrawUsage);
  const normal = new Float32Array(RAYS * 6), index = [];
  const starts = [], ends = [];
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a), j = (i + 1) % RAYS;
    starts.push(new THREE.Vector3(x * r0, 0, z * r0));
    ends.push(new THREE.Vector3(x * r1, length, z * r1));
    normal.set([x, 0, z, x, 0, z], i * 6);
    index.push(i * 2, i * 2 + 1, j * 2, j * 2, i * 2 + 1, j * 2 + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', position);
  geo.setAttribute('reach', reach);
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setIndex(index);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, length / 2, 0), Math.hypot(length / 2, r1)); // the uncut cone
  const mesh = new THREE.Mesh(geo, createBeamMaterial(color, alpha, length));
  mesh.renderOrder = 3;
  const slant = Math.hypot(length, r1 - r0);
  return {
    mesh,
    cut(grid) {
      mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < RAYS; i++) {
        const a = starts[i], b = ends[i];
        _from.copy(a).applyMatrix4(mesh.matrixWorld);
        _dir.copy(b).applyMatrix4(mesh.matrixWorld).sub(_from).normalize();
        const hit = grid?.raycast(_from, _dir, slant);
        const f = hit ? hit.distance / slant : 1;
        position.setXYZ(i * 2, a.x, a.y, a.z);
        position.setXYZ(i * 2 + 1, a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
        reach.setXY(i * 2, 0, f);
        reach.setXY(i * 2 + 1, f, f);
      }
      position.needsUpdate = reach.needsUpdate = true;
    },
  };
}

/** Where the helicopter is at time `t`: above every roof and spire in play, inside the skyline ring around them. */
export function patrol(t, out) {
  const angle = t * 0.11 + 0.8;
  const rx = 100 + Math.sin(t * 0.04) * 12, rz = 106 + Math.cos(t * 0.035) * 12;
  out.set(Math.cos(angle) * rx, 139 + Math.sin(t * 0.27) * 4, Math.sin(angle) * rz);
  return Math.atan2(-Math.sin(angle) * rx, Math.cos(angle) * rz); // heading
}

// On the corners of real roofs: [x, roof height, z]
export const ROOFTOP_LIGHTS = [
  { at: [-113.5, 69, -92.5], color: 0xa8d4ff, speed: 0.24, phase: 0.2, tilt: 0.34, sweep: 0.26 },
  { at: [113.5, 86, -92.5], color: 0xffd2a0, speed: 0.19, phase: 2.1, tilt: 0.30, sweep: 0.28 },
  { at: [92.5, 80, 113.5], color: 0xb6c8ff, speed: 0.22, phase: 4.3, tilt: 0.32, sweep: 0.24 },
];

// nose down a little and banked into the turn
const PITCH = 0.08, BANK = 0.14;
const _turn = new THREE.Euler(0, 0, 0, 'YXZ'), _hold = new THREE.Vector3();

/** Where the point `at` on the helicopter is at time `t`. */
function gripAt(t, at, out) {
  const heading = patrol(t, out);
  out.add(_hold.fromArray(at).applyEuler(_turn.set(PITCH, heading, BANK)));
  return heading;
}

export function createSkyTraffic(scene) {
  const group = new THREE.Group();
  scene.add(group);
  let grid = null;

  // ---- 1. Rooftop searchlights
  const drumGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.62, 0.5, 0.9, 16, 1, true),
    new THREE.CylinderGeometry(0.5, 0.2, 0.3, 16).translate(0, -0.6, 0),
  ]);
  const standGeo = new THREE.CylinderGeometry(0.16, 0.55, 1.2, 10).translate(0, 0.6, 0);
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x2a303c, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide });
  const lensGeo = new THREE.CircleGeometry(0.56, 16).rotateX(-Math.PI / 2).translate(0, 0.3, 0);
  const searchlights = ROOFTOP_LIGHTS.map((cfg) => {
    const stand = new THREE.Mesh(standGeo, drumMat);
    stand.position.fromArray(cfg.at);
    const pivot = new THREE.Group();
    pivot.position.set(cfg.at[0], cfg.at[1] + 1.8, cfg.at[2]);
    const lens = new THREE.Mesh(lensGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.color).multiplyScalar(3), toneMapped: false }));
    const beam = createBeam({ color: cfg.color, alpha: 0.075, length: 165, r0: 0.55, r1: 8.5 });
    pivot.add(new THREE.Mesh(drumGeo, drumMat), lens, beam.mesh);
    group.add(stand, pivot);
    return { ...cfg, pivot, beam };
  });

  // ---- 2. NYPD helicopter
  const heli = createHelicopter();
  const spot = createBeam({ color: 0xd8ecff, alpha: 0.11, length: 190, r0: 0.2, r1: 17 });
  heli.searchlight.add(spot.mesh);
  group.add(heli.group);

  const chopperPos = new THREE.Vector3();
  const aim = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const bodyQ = new THREE.Quaternion();
  let t = 0;

  // What a web can catch. `box` stands in for a collider, so the zip treats a bar like the tip of a spire.
  const ahead = new THREE.Vector3();
  const spots = HELI_SPOTS.map(({ name, at, yaw, style }, index) => {
    const grip = new THREE.Vector3();
    const spot = {
      index, name, at, yaw, style, grip,
      vel: new THREE.Vector3(),
      along: new THREE.Vector3(1, 0, 0), // the bar's own direction, toward the left hand
      heading: 0, // the way a hero there faces
      /** The bar's position `seconds` from now. */
      gripIn(seconds, out) { gripAt(t + seconds, at, out); return out; },
    };
    spot.box = { heli: true, spot, spire: { heli: true }, min: grip, max: grip };
    return spot;
  });
  const helicopter = {
    rotor: new THREE.Vector3(), rotorRadius: ROTOR_RADIUS,
    spots, grip: spots[0].grip, vel: spots[0].vel, heading: 0, ridden: false,
    /** The spots others hang from or are on their way to: [{ spot, slot }], and this player's own `slot`. */
    claims: null, slot: 0,
    /** Nobody else is there or on the way. */
    isFree(spot) { return !helicopter.claims?.().some((c) => c.spot === spot.index); },
    /**
     * `spot` while it is still ours. Two heroes can go for the same one before either hears of the other: every
     * machine gives it to the lower slot, and the other moves to the nearest free one, or gets null.
     */
    keep(spot) {
      if (!helicopter.claims?.().some((c) => c.spot === spot.index && c.slot < helicopter.slot)) return spot;
      let best = null, near = Infinity;
      for (const s of spots) {
        const d = s.grip.distanceTo(spot.grip);
        if (s !== spot && d < near && helicopter.isFree(s)) { best = s; near = d; }
      }
      return best;
    },
  };

  // With others in the room everyone's helicopter runs on the room's clock. Small gaps are flown off, never jumped.
  function advance(dt, clock) {
    if (dt <= 0) return;
    const gap = clock === null ? 0 : clock - t;
    if (Math.abs(gap) > 20 && !helicopter.ridden) t = clock;
    else t += dt * (1 + THREE.MathUtils.clamp(gap * 0.5, -0.8, 1));
  }

  return {
    chopperPos,
    helicopter,
    /** The colliderGrid.js grid of everything big enough to stop a beam. */
    setOccluders(g) { grid = g; },
    /** `clock`: seconds on the clock shared by the room, or null alone. */
    update(dt, tier = 0, clock = null) {
      advance(dt, clock);
      const showBeams = tier < 3;

      for (let i = 0; i < searchlights.length; i++) {
        const s = searchlights[i];
        s.beam.mesh.visible = showBeams;
        if (!showBeams) continue;
        s.pivot.rotation.y = s.phase + Math.sin(t * s.speed + s.phase) * 1.1;
        s.pivot.rotation.z = s.tilt + Math.cos(t * s.speed * 0.75 + s.phase) * s.sweep;
        s.beam.cut(grid);
      }

      const heading = patrol(t, chopperPos);
      heli.group.position.copy(chopperPos);
      heli.group.rotation.set(PITCH, heading, BANK);
      helicopter.heading = heading;
      for (const s of spots) {
        gripAt(t, s.at, s.grip);
        gripAt(t + 0.05, s.at, ahead);
        s.vel.subVectors(ahead, s.grip).divideScalar(0.05);
        s.along.set(Math.cos(s.yaw), 0, -Math.sin(s.yaw)).applyEuler(heli.group.rotation);
        s.heading = heading + s.yaw;
      }
      helicopter.rotor.copy(ROTOR).applyEuler(heli.group.rotation).add(chopperPos);
      heli.mainRotor.rotation.y += dt * 26;
      heli.tailRotor.rotation.y += dt * 34;

      // Realistic aviation double-blink strobes
      heli.redStrobe.visible = (t % 1.15) < 0.14;
      heli.bellyStrobe.visible = ((t + 0.45) % 1.4) < 0.09 || ((t + 0.62) % 1.4) < 0.07;

      // The searchlight wanders over the blocks between the helicopter and the cathedral
      heli.group.updateMatrixWorld(true);
      heli.searchlight.getWorldPosition(_from);
      aim.set(chopperPos.x * 0.55 + Math.sin(t * 0.42) * 24, 0, chopperPos.z * 0.55 + Math.cos(t * 0.31) * 24).sub(_from).normalize();
      heli.searchlight.quaternion.setFromUnitVectors(up, aim.applyQuaternion(heli.group.getWorldQuaternion(bodyQ).invert()));
      spot.mesh.visible = showBeams;
      if (showBeams) spot.cut(grid);
    },
  };
}
