// High-altitude Midtown nightlife:
//   - 3 slow-sweeping volumetric rooftop searchlights (Fresnel-faded additive cones)
//   - A distant circling NYPD helicopter with spinning rotors, blinking red/white
//     FAA strobes, and a sweeping downward spotlight cone.
// Ultra-lightweight, zero per-frame allocations, automatically scales by quality tier.

import * as THREE from 'three';

function createBeamMaterial(colorHex, baseAlpha = 0.085) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uAlpha: { value: baseAlpha },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAlpha;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        // Soft cylindrical core (fade at grazing silhouette edges so no hard cone edge shows)
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.75);
        // Smooth fade from source (vUv.y = 0) up into the midnight haze (vUv.y = 1)
        float along = smoothstep(0.0, 0.08, vUv.y) * pow(max(1.0 - vUv.y, 0.0), 1.45);
        float a = edge * along * uAlpha;
        if (a < 0.001) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
}

export function createSkyTraffic(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // ---- 1. Rooftop volumetric searchlights (Midtown premiere / skyline beacons)
  const beamGeo = new THREE.CylinderGeometry(8.5, 0.55, 165, 16, 1, true);
  beamGeo.translate(0, 82.5, 0);

  const searchlights = [
    { x: -115, y: 58, z: -98, color: 0xa8d4ff, speed: 0.24, phase: 0.2, tilt: 0.34, sweep: 0.26 },
    { x: 108, y: 66, z: -86, color: 0xffd2a0, speed: 0.19, phase: 2.1, tilt: 0.30, sweep: 0.28 },
    { x: 96, y: 54, z: 112, color: 0xb6c8ff, speed: 0.22, phase: 4.3, tilt: 0.32, sweep: 0.24 },
  ].map((cfg) => {
    const pivot = new THREE.Group();
    pivot.position.set(cfg.x, cfg.y, cfg.z);
    const mat = createBeamMaterial(cfg.color, 0.075);
    const mesh = new THREE.Mesh(beamGeo, mat);
    mesh.renderOrder = 3;
    pivot.add(mesh);
    group.add(pivot);
    return { ...cfg, pivot, mat };
  });

  // ---- 2. Distant circling NYPD helicopter with spinning rotors, strobes & searchlight
  const chopper = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x161b26, roughness: 0.45, metalness: 0.55 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 4.2), hullMat);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.9, 1.4), hullMat);
  nose.position.set(0, -0.1, 2.5);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.4, 4.6), hullMat);
  tail.position.set(0, 0.25, -4.1);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.35, 0.8), hullMat);
  fin.position.set(0, 0.72, -6.1);

  const rotorMat = new THREE.MeshBasicMaterial({ color: 0x2a3142, transparent: true, opacity: 0.72 });
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.05, 0.2);
  const blade1 = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.06, 0.28), rotorMat);
  const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 8.8), rotorMat);
  mainRotor.add(blade1, blade2);

  const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.4, 0.16), rotorMat);
  tailRotor.position.set(0.25, 0.72, -6.1);

  const redStrobeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 0.22, 0.3), toneMapped: false });
  const whiteStrobeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.4, 3.8), toneMapped: false });
  const strobeGeo = new THREE.SphereGeometry(0.26, 8, 6);
  const redStrobe = new THREE.Mesh(strobeGeo, redStrobeMat);
  redStrobe.position.set(0, 1.45, -6.1);
  const bellyStrobe = new THREE.Mesh(strobeGeo, whiteStrobeMat);
  bellyStrobe.position.set(0, -0.82, 0.6);

  // Downward spotlight cone from chopper nose
  const spotGeo = new THREE.CylinderGeometry(0.45, 11.5, 118, 16, 1, true);
  spotGeo.translate(0, -59, 0);
  const spotMat = createBeamMaterial(0xd8ecff, 0.095);
  const spotPivot = new THREE.Group();
  spotPivot.position.set(0, -0.65, 2.2);
  const spotMesh = new THREE.Mesh(spotGeo, spotMat);
  spotMesh.renderOrder = 3;
  spotPivot.add(spotMesh);

  chopper.add(body, nose, tail, fin, mainRotor, tailRotor, redStrobe, bellyStrobe, spotPivot);
  group.add(chopper);

  const chopperPos = new THREE.Vector3();
  let t = 0;

  return {
    chopperPos,
    update(dt, tier = 0) {
      t += dt;
      const showBeams = tier < 3;
      group.visible = showBeams;
      if (!showBeams) return;

      for (let i = 0; i < searchlights.length; i++) {
        const s = searchlights[i];
        s.pivot.rotation.y = s.phase + Math.sin(t * s.speed + s.phase) * 1.1;
        s.pivot.rotation.z = s.tilt + Math.cos(t * s.speed * 0.75 + s.phase) * s.sweep;
      }

      // Smooth wide Midtown patrol orbit
      const ang = t * 0.085 + 0.8;
      const rx = 148 + Math.sin(t * 0.04) * 18;
      const rz = 162 + Math.cos(t * 0.035) * 18;
      const cx = Math.cos(ang) * rx;
      const cz = Math.sin(ang) * rz;
      const cy = 112 + Math.sin(t * 0.27) * 5.5;
      chopper.position.set(cx, cy, cz);
      chopperPos.set(cx, cy, cz);

      // Face tangent of flight path + gentle inward bank
      const dx = -Math.sin(ang) * rx;
      const dz = Math.cos(ang) * rz;
      chopper.rotation.set(0.08, Math.atan2(dx, dz), -0.14);

      mainRotor.rotation.y += dt * 26;
      tailRotor.rotation.x += dt * 34;

      // Realistic aviation double-blink strobes
      const redBlink = (t % 1.15) < 0.14;
      const whiteBlink = ((t + 0.45) % 1.4) < 0.09 || ((t + 0.62) % 1.4) < 0.07;
      redStrobe.visible = redBlink;
      bellyStrobe.visible = whiteBlink;

      // Searchlight slowly scans Midtown below
      spotPivot.rotation.x = 0.28 + Math.sin(t * 0.42) * 0.16;
      spotPivot.rotation.z = -0.22 + Math.cos(t * 0.31) * 0.18;
    },
  };
}
