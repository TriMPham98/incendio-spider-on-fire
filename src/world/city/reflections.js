import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

// Only the highest tier draws a second view. Lower tiers retain the sky probe
// and the asphalt's wetness map. Break up the mirror image with that same map.
export function wetStreet(width, depth, wetness) {
  const shader = {
    ...Reflector.ReflectorShader,
    vertexShader: `
      uniform mat4 textureMatrix;
      varying vec4 projected;
      varying vec2 road;
      void main() {
        projected = textureMatrix * vec4(position,1.);
        road = position.xy / 20.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform sampler2D wetness;
      varying vec4 projected;
      varying vec2 road;
      void main() {
        float rough = texture2D(wetness,road).g;
        vec2 uv = projected.xy/projected.w;
        uv.y += .018*(texture2D(wetness,road*vec2(2.,8.)).g-.55);
        vec3 reflected = texture2D(tDiffuse,uv).rgb;
        gl_FragColor = vec4(min(reflected,vec3(2.)),.32-.26*rough);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
  const mirror = new Reflector(new THREE.PlaneGeometry(width, depth), {
    textureWidth: 640,
    textureHeight: 360,
    multisample: 0,
    clipBias: 0.001,
    shader,
  });
  mirror.material.uniforms.wetness = { value: wetness };
  mirror.material.transparent = true;
  mirror.material.depthWrite = false;
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = 0.005;
  return mirror;
}
