import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { isInNave } from '../config.js';

export const REFLECTION_LAYER = 1;
export function enableReflection(obj) {
  if (obj) obj.layers.enable(REFLECTION_LAYER);
  return obj;
}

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
      uniform float rainTime;
      varying vec4 projected;
      varying vec2 road;
      void main() {
        float rough = texture2D(wetness,road).g;
        vec2 uv = projected.xy/projected.w;
        // Animated capillary ripples across the puddles, broken up by asphalt grain.
        vec2 tile=road*33.;
        vec2 cell=floor(tile);
        vec2 seed=fract(sin(vec2(dot(cell,vec2(17.,51.)),dot(cell,vec2(41.,7.))))*4283.);
        float age=fract(rainTime*1.4+seed.x*6.);
        vec2 offset=fract(tile)-(.32+seed*.36);
        float radius=length(offset);
        float wave=sin((radius-age*.31)*62.)*(1.-smoothstep(.01,.14,abs(radius-age*.31)))*(1.-age);
        uv+=offset*wave*.058;
        float grain=texture2D(wetness,road*vec2(4.,17.)).g;
        uv.y += .036*(grain-.69);
        vec2 blur=vec2(.001,.012)*rough;
        vec3 reflected=.5*texture2D(tDiffuse,uv).rgb
          +.25*(texture2D(tDiffuse,uv-blur).rgb+texture2D(tDiffuse,uv+blur).rgb);
        gl_FragColor = vec4(min(reflected,vec3(2.)),.46-.39*rough);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
  const mirror = new Reflector(new THREE.PlaneGeometry(width, depth), {
    textureWidth: 512,
    textureHeight: 288,
    multisample: 0,
    clipBias: 0.001,
    shader,
  });
  // Render only major silhouettes, glowing signs, facades, sky & car lights into puddles
  // instead of re-rendering 500k+ tris of micro-trim, walkers, leaves, rain and wheel hubs.
  const baseBeforeRender = mirror.onBeforeRender;
  const _camDir = new THREE.Vector3();
  let hasRendered = false;
  mirror.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (hasRendered && camera.position.y > 78) return;
    if (hasRendered && isInNave(camera.position)) {
      camera.getWorldDirection(_camDir);
      if (camera.position.z < 10 ? _camDir.z < 0.25 : _camDir.z < 0) return;
    }
    if (hasRendered && camera.position.y > 12) {
      camera.getWorldDirection(_camDir);
      if (_camDir.y > 0.42) return;
    }
    const reflCam = this.getReflectionCamera(camera);
    reflCam.layers.set(REFLECTION_LAYER);
    hasRendered = true;
    baseBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
  };
  mirror.material.uniforms.wetness = { value: wetness };
  mirror.material.uniforms.rainTime = { value: 0 };
  mirror.material.transparent = true;
  mirror.material.depthWrite = false;
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = 0.005;
  mirror.updateMatrix();
  mirror.updateMatrixWorld(true);
  mirror.matrixAutoUpdate = false;
  return mirror;
}

// Shared wet-road light footprints. One transparent draw for the whole fleet,
// including contact shadows. The parked cars only contribute the shadow.
export function vehicleSpill(cars, matrices, brakeColors, headColors) {
  const geometry = new THREE.PlaneGeometry(5, 15).rotateX(-Math.PI / 2).translate(0, 0.024, 2.5);
  geometry.setAttribute('tailIntensity', brakeColors);
  geometry.setAttribute('beamIntensity', headColors);
  geometry.setAttribute(
    'driving',
    new THREE.InstancedBufferAttribute(
      Float32Array.from(cars, (c) => Number(c.moving)),
      1,
    ),
  );
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float driving;
      attribute vec3 tailIntensity;
      attribute vec3 beamIntensity;
      varying vec2 pavement;
      varying float onRoad;
      varying float brake;
      varying float highBeam;
      void main(){
        pavement=position.xz;
        onRoad=driving;
        highBeam=beamIntensity.r;
        brake=step(2.,tailIntensity.r);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 pavement;
      varying float onRoad;
      varying float brake;
      varying float highBeam;
      void main(){
        float z=pavement.y;
        float x=abs(pavement.x);
        float shadow=1.-smoothstep(.72,1.24,max(x/1.2,abs(z)/2.4));
        float distanceAhead=max(0.,z-2.);
        float beam=1.-smoothstep(.0,.38+.19*distanceAhead,abs(x-.68));
        float head=beam*smoothstep(1.98,2.66,z)*(1.-smoothstep(2.5,9.8,z));
        float tail=(1.-smoothstep(0.,.66,abs(x-.68)))*smoothstep(-5.,-2.2,z)*(1.-smoothstep(-2.3,-2.,z));
        float light=(head*.34*highBeam+tail*(.27+.52*brake))*onRoad;
        vec3 tint=z>0.?vec3(.92,.75,.48):vec3(.92,.016,.006);
        float alpha=max(.7*shadow,light);
        gl_FragColor=vec4(mix(vec3(.002),tint,light/max(.001,alpha)),alpha);
      }`,
  });
  const spill = new THREE.InstancedMesh(geometry, material, cars.length);
  spill.instanceMatrix = matrices;
  spill.frustumCulled = false;
  spill.renderOrder = 1;
  return spill;
}
