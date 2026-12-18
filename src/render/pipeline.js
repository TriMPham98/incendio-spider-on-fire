import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { envRuntime } from '../world/environment.js';

// Color grade (linear HDR, before tone mapping): warm highlights, cool teal shadows, vignette.
const GradeShader = {
  name: 'GradeShader',
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.32 }, saturation: { value: 1.12 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float vignette; uniform float saturation; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      vec3 shadowTint = vec3(0.92, 0.98, 1.08);
      vec3 highTint = vec3(1.08, 1.0, 0.9);
      c.rgb *= mix(shadowTint, highTint, smoothstep(0.05, 1.2, l));
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(d, d) * 2.0);
      gl_FragColor = c;
    }`,
};

// Clamp extreme HDR (sun disc) so bloom stays tasteful.
const ClampShader = {
  name: 'ClampShader',
  uniforms: { tDiffuse: { value: null }, maxV: { value: 3.5 } },
  vertexShader: GradeShader.vertexShader,
  fragmentShader: /* glsl */`uniform sampler2D tDiffuse; uniform float maxV; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(min(c.rgb, vec3(maxV)), c.a); }`,
};

// Tiers, best to worst. pr = pixel ratio cap, ao = ambient occlusion, bloomScale = bloom resolution scale.
const TIERS = [
  { name: 'high', pr: 1.5, ao: true, bloomScale: 0.5 },
  { name: 'med-high', pr: 1.0, ao: true, bloomScale: 0.5 },
  { name: 'med', pr: 0.75, ao: true, bloomScale: 0.5 },
  { name: 'med-low', pr: 0.75, ao: false, bloomScale: 0.5 },
  { name: 'low', pr: 0.75, ao: false, bloomScale: 0.25 },
];

export function createPipeline(renderer, scene, camera) {
  envRuntime.camera = camera;
  camera.layers.enable(1); // layer 1 = tiny objects hidden from the water mirror

  const dpr = window.devicePixelRatio || 1;
  const size = new THREE.Vector2();
  renderer.getSize(size);

  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  const gtao = new GTAOPass(scene, camera, size.x, size.y, undefined,
    { radius: 4, distanceExponent: 1.5, thickness: 2, scale: 1.2, samples: 10, distanceFallOff: 1, screenSpaceRadius: false },
    { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 8 });
  gtao.output = GTAOPass.OUTPUT.Default;
  const clamp = new ShaderPass(ClampShader);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x * 0.5, size.y * 0.5), 0.25, 0.6, 1.8);
  const grade = new ShaderPass(GradeShader);
  const output = new OutputPass();
  const smaa = new SMAAPass();
  [renderPass, gtao, clamp, bloom, grade, output, smaa].forEach((p) => composer.addPass(p));

  // Quality selection
  const q = new URLSearchParams(location.search).get('quality');
  const fixed = { low: 4, med: 2, high: 0 }[q];
  let tier = fixed ?? 0;
  const adaptive = fixed === undefined;
  let w = size.x, h = size.y;

  function applyTier(log) {
    const t = TIERS[tier];
    const pr = Math.min(dpr, t.pr);
    renderer.setPixelRatio(pr);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    gtao.enabled = t.ao;
    // bloom runs at a fraction of the buffer resolution
    bloom.setSize(w * pr * t.bloomScale * 2, h * pr * t.bloomScale * 2);
    if (log) console.log(`[quality] tier ${tier} (${t.name}): pixelRatio=${pr}, ao=${t.ao}, bloomScale=${t.bloomScale}${adaptive ? ', adaptive' : ', fixed via ?quality=' + q}`);
  }
  applyTier(true);

  // Frame-time monitor
  let acc = 0, n = 0, cooldown = 90;
  function monitor(dt) {
    if (!adaptive || tier >= TIERS.length - 1) return;
    if (cooldown > 0) { cooldown--; return; }
    acc += dt; n++;
    if (n >= 60) {
      const avg = acc / n;
      acc = 0; n = 0;
      if (avg > 1 / 52) { tier++; cooldown = 120; applyTier(true); }
    }
  }

  // dt passed in is clamped by main; use wall clock for measuring.
  let last = performance.now();
  return {
    render(dt) {
      const now = performance.now();
      const real = (now - last) / 1000; last = now;
      monitor(Math.min(real, 0.25));
      envRuntime.preRender();
      composer.render(dt);
    },
    setSize(nw, nh) {
      w = nw; h = nh;
      envRuntime.onResize();
      applyTier(false);
    },
  };
}
