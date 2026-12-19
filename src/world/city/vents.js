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
  return (time, tier) => {
    material.uniforms.elapsed.value = time;
    steam.visible = tier < 3;
  };
}
