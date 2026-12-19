import * as THREE from 'three';

// Wrap a small volume around the camera on the GPU. Keep the nave dry.
export function createRain(scene) {
  const positions = new Float32Array(4200 * 6);
  for (let i = 0; i < positions.length; i += 6) {
    const x = Math.random() * 60,
      y = Math.random() * 40,
      z = Math.random() * 60;
    positions.set([x, y, z, x, y, z], i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `
      uniform float time;
      varying float fade;
      void main() {
        vec3 span = vec3(60.,40.,60.);
        vec3 p = position + time*vec3(1.8,-22.,.5);
        p = mod(p-cameraPosition+span*.5,span)-span*.5+cameraPosition;
        fade = .21*(1.-smoothstep(14.,29.,distance(p,cameraPosition)));
        if(abs(p.x)<15. && p.z>-29. && p.z<15. && p.y<23.5) fade=0.;
        p += float(gl_VertexID%2)*vec3(.035,-.42,.01);
        gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
      }`,
    fragmentShader: `
      varying float fade;
      void main() { gl_FragColor=vec4(.45,.64,.9,fade); }`,
  });
  const rain = new THREE.LineSegments(geometry, material);
  rain.frustumCulled = false;
  scene.add(rain);
  return (dt, tier) => {
    material.uniforms.time.value += dt;
    geometry.setDrawRange(0, [8400, 6000, 4200, 2000][tier]);
  };
}
