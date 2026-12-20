import * as THREE from 'three';

// A single batch of drifting steam above slotted utility covers at the curb.
export function streetVents(scene, { box, geo }, random) {
  const centers = [
    [-42, 22],
    [42, -26],
    [-16, -42],
    [28, 42],
    [-58, -93],
    [58, 88],
  ];
  const positions = [],
    phases = [];
  for (const [x, z] of centers) {
    geo(new THREE.CylinderGeometry(0.78, 0.78, 0.04, 32).translate(x, 0.023, z), 0x141925);
    geo(new THREE.TorusGeometry(0.73, 0.04, 5, 32).rotateX(Math.PI / 2).translate(x, 0.052, z), 0x606775);
    for (let i = -5; i <= 5; i++) {
      const offset = 0.115 * i;
      box(x + offset, 0.04, z, 0.06, 0.026, 2 * Math.sqrt(0.43 - offset * offset), 0x444b55);
    }
    for (let i = 0; i < 32; i++) {
      positions.push(x + random() - 0.5, 0.07, z + random() - 0.5);
      phases.push((i + random()) / 32);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { elapsed: { value: 0 } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float elapsed;
      attribute float phase;
      varying float opacity;
      void main() {
        float life=fract(phase+elapsed*.24);
        vec3 p=position;
        p.y+=4.8*life;
        p.x+=life*(1.7+sin(p.z+elapsed*1.6+phase*26.));
        p.z+=life*.82*cos(phase*38.+elapsed*1.4);
        vec4 view=modelViewMatrix*vec4(p,1.);
        float distanceToEye=length(view.xyz);
        opacity=.08*smoothstep(0.,.1,life)*(1.-life)*(1.-smoothstep(44.,110.,distanceToEye));
        gl_PointSize=clamp((470.+life*1800.)/max(1.,-view.z),1.,180.);
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader: `
      varying float opacity;
      void main(){
        float fade=1.-smoothstep(0.,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(.64,.7,.84,fade*opacity);
      }`,
  });
  const steam = new THREE.Points(geometry, material);
  steam.renderOrder = 2;
  scene.add(steam);

  // Interactive wake steam burst when the hero swings/sprints through a vent plume
  const WAKE_N = 48;
  const wp = new Float32Array(WAKE_N * 3);
  const wv = new Float32Array(WAKE_N * 3);
  const wlife = new Float32Array(WAKE_N);
  const wmax = new Float32Array(WAKE_N);
  const walpha = new Float32Array(WAKE_N);
  for (let i = 0; i < WAKE_N; i++) wp[i * 3 + 1] = -500;
  const wakeGeo = new THREE.BufferGeometry();
  wakeGeo.setAttribute('position', new THREE.BufferAttribute(wp, 3).setUsage(THREE.DynamicDrawUsage));
  wakeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(walpha, 1).setUsage(THREE.DynamicDrawUsage));
  const wakeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aAlpha;
      varying float vA;
      void main() {
        vA = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(1200.0 / max(1.0, -mv.z), 2.0, 160.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        if (vA <= 0.002) discard;
        float fade = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(0.72, 0.78, 0.90, fade * vA);
      }`,
  });
  const wakePoints = new THREE.Points(wakeGeo, wakeMat);
  wakePoints.frustumCulled = false;
  wakePoints.renderOrder = 2;
  scene.add(wakePoints);
  let wakeCursor = 0;
  let lastT = 0;
  let emitAcc = 0;

  return (time, tier, player) => {
    const dt = Math.min(0.05, Math.max(0, time - lastT));
    lastT = time;
    material.uniforms.elapsed.value = time;
    const vis = tier < 3;
    steam.visible = vis;
    wakePoints.visible = vis;
    if (!vis) return;

    if (player && dt > 0) {
      const p = player.object.position;
      const v = player.velocity;
      const spd = Math.hypot(v.x, v.y, v.z);
      if (p.y < 7.8 && spd > 7.5) {
        for (let i = 0; i < centers.length; i++) {
          const dx = p.x - centers[i][0];
          const dz = p.z - centers[i][1];
          if (dx * dx + dz * dz < 22) {
            emitAcc += dt * Math.min(48, spd * 1.8);
            while (emitAcc >= 1) {
              emitAcc -= 1;
              const idx = wakeCursor++ % WAKE_N;
              const o = idx * 3;
              wp[o] = p.x + (Math.random() - 0.5) * 1.4;
              wp[o + 1] = Math.max(0.3, p.y + (Math.random() - 0.3) * 1.3);
              wp[o + 2] = p.z + (Math.random() - 0.5) * 1.4;
              wv[o] = v.x * 0.26 + (Math.random() - 0.5) * 2.2;
              wv[o + 1] = 1.6 + Math.random() * 1.8;
              wv[o + 2] = v.z * 0.26 + (Math.random() - 0.5) * 2.2;
              wlife[idx] = 0.001;
              wmax[idx] = 0.85 + Math.random() * 0.55;
            }
            break;
          }
        }
      }
    }

    let anyAlive = false;
    for (let i = 0; i < WAKE_N; i++) {
      if (wlife[i] <= 0) { walpha[i] = 0; continue; }
      anyAlive = true;
      wlife[i] += dt;
      if (wlife[i] >= wmax[i]) {
        wlife[i] = 0;
        walpha[i] = 0;
        wp[i * 3 + 1] = -500;
        continue;
      }
      const o = i * 3;
      const k = wlife[i] / wmax[i];
      const drag = Math.exp(-dt * 2.1);
      wv[o] *= drag;
      wv[o + 2] *= drag;
      wp[o] += wv[o] * dt;
      wp[o + 1] += wv[o + 1] * dt;
      wp[o + 2] += wv[o + 2] * dt;
      walpha[i] = 0.14 * Math.sin(k * Math.PI);
    }
    if (anyAlive) {
      wakeGeo.attributes.position.needsUpdate = true;
      wakeGeo.attributes.aAlpha.needsUpdate = true;
    }
  };
}
