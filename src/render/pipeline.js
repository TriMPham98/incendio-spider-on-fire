import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { envRuntime } from '../world/environment.js';

// Combined single-pass HDR highlight clamp + Times Square color grade + vignette + ACES Filmic + sRGB output.
// Replaces 4 separate full-screen passes (Clamp + Grade + Output + SMAA) and GTAO for massive FPS gains!
const FinalGradeShader = {
  name: 'FinalGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    exposure: { value: 1.0 },
    vignette: { value: 0.32 },
    saturation: { value: 1.12 },
    speedBlur: { value: 0 }, // 0..1, streaks the edges away from the center
    aspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float exposure;
    uniform float vignette;
    uniform float saturation;
    uniform float speedBlur;
    uniform float aspect;
    varying vec2 vUv;

    // Fitted ACES Filmic tone mapping (matches Three.js ACESFilmicToneMapping)
    vec3 acesFilmic(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 linearToSrgb(vec3 c) {
      vec3 low = c * 12.92;
      vec3 high = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(low, high, step(vec3(0.0031308), c));
    }

    void main() {
      vec2 d = vUv - 0.5;
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = min(texel.rgb, vec3(4.5));

      // Speed blur: the middle, where the hero and the next anchor are, stays sharp
      float streak = speedBlur * smoothstep(0.3, 0.95, length(d * vec2(aspect, 1.0)));
      if (streak > 0.01) {
        // per-pixel offset turns the sample steps into fine grain instead of ghost copies
        float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (int i = 0; i < 7; i++) {
          float k = (float(i) + n) / 7.0;
          col += min(texture2D(tDiffuse, vUv - d * k * streak * 0.07).rgb, vec3(4.5));
        }
        col /= 8.0;
      }
      col *= exposure;

      // Midnight grade: cool blue-black shadows, warm neon highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, saturation);
      vec3 shadowTint = vec3(0.88, 0.94, 1.12);
      vec3 highTint = vec3(1.06, 1.01, 0.95);
      col *= mix(shadowTint, highTint, smoothstep(0.04, 1.1, luma));

      // Gentle vignette
      col *= 1.0 - vignette * smoothstep(0.28, 0.9, dot(d, d) * 2.0);

      col = acesFilmic(col);
      col = linearToSrgb(col);
      gl_FragColor = vec4(col, texel.a);
    }
  `,
};

// Performance tiers (auto-steps down only if frame rate drops below 52 FPS).
const TIERS = [
  { name: 'high', pr: 1.5, bloom: true, bloomScale: 0.5, speedBlur: true },
  { name: 'med-high', pr: 1.2, bloom: true, bloomScale: 0.4, speedBlur: true },
  { name: 'med', pr: 1.0, bloom: true, bloomScale: 0.3, speedBlur: true },
  { name: 'low', pr: 0.85, bloom: false, bloomScale: 0.25, speedBlur: false },
];

export function createPipeline(renderer, scene, camera) {
  envRuntime.camera = camera;

  const size = new THREE.Vector2();
  renderer.getSize(size);

  // Probe real WebGL2 RGBA16F multisample support (Safari/WebKit & some GPUs only support MSAA on RGBA8!)
  let msaaSamples = 0;
  try {
    if (renderer.capabilities.isWebGL2) {
      const gl = renderer.getContext?.();
      if (gl && typeof gl.getInternalformatParameter === 'function' && gl.RGBA16F) {
        const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
        if (supported && supported.length > 0) {
          const maxFloatSamples = Math.max(...supported);
          msaaSamples = Math.min(4, maxFloatSamples);
        }
      }
    }
  } catch {
    msaaSamples = 0;
  }

  const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: THREE.HalfFloatType,
    samples: msaaSamples,
  });

  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, size.x * 0.5), Math.max(1, size.y * 0.5)),
    0.34, // strength: neon halos around screens, lamps and the moon at midnight
    0.48, // radius
    1.28, // threshold: emissive billboards, TKTS steps, embers, NYE ball
  );
  const finalGrade = new ShaderPass(FinalGradeShader);

  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(finalGrade);

  const q = new URLSearchParams(location.search).get('quality');
  const levels = { low: 3, med: 2, medium: 2, high: 1, ultra: 0 };
  const fixed = Object.hasOwn(levels, q) ? levels[q] : undefined;
  let tier = fixed ?? 0;
  let adaptive = fixed === undefined;
  let w = size.x, h = size.y;

  function applyTier(log) {
    const t = TIERS[tier];
    const pr = Math.min(window.devicePixelRatio || 1, t.pr);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    renderer.shadowMap.enabled = tier < 3;
    bloom.enabled = t.bloom;
    if (t.bloom) {
      bloom.setSize(Math.max(1, Math.round(w * pr * t.bloomScale * 2)), Math.max(1, Math.round(h * pr * t.bloomScale * 2)));
    }
    if (log) {
      console.log(
        `[quality] tier ${tier} (${t.name}): pr=${pr.toFixed(2)}, msaa=${msaaSamples}x, bloom=${t.bloom}${adaptive ? ', adaptive' : ', fixed=' + q}`,
      );
    }
  }
  applyTier(true);

  let acc = 0, n = 0, cooldown = 90, stable = 0, monitoring = true;
  function monitor(dt) {
    if (!adaptive || !monitoring) return;
    if (cooldown > 0) { cooldown--; return; }
    acc += dt; n++;
    if (n >= 60) {
      const avg = acc / n;
      acc = 0; n = 0;
      stable = avg < 1 / 58 ? stable + 1 : 0;
      if (tier > 0 && stable >= 10) {
        stable = 0;
        tier--;
        cooldown = 180;
        applyTier(true);
      } else if (tier < TIERS.length - 1 && avg > 1 / 54) {
        tier++;
        cooldown = 120;
        applyTier(true);
      }
    }
  }

  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let last = performance.now();
  return {
    get quality() { return adaptive ? 'auto' : ['ultra', 'high', 'medium', 'low'][tier]; },
    setQuality(value) {
      if (value !== 'auto' && !Object.hasOwn(levels, value)) return;
      adaptive = value === 'auto';
      tier = levels[value] ?? tier;
      acc = n = stable = 0;
      cooldown = 90;
      applyTier(false);
    },
    setMonitoring(enabled) {
      monitoring = Boolean(enabled);
      acc = n = stable = 0;
      cooldown = 90;
      last = performance.now();
    },
    get tier() { return tier; },
    render(dt, { speedBlur = 0 } = {}) {
      const now = performance.now();
      const real = (now - last) / 1000;
      last = now;
      if (monitoring) monitor(Math.min(real, 0.25));
      finalGrade.uniforms.speedBlur.value = calm?.matches || !TIERS[tier].speedBlur ? 0 : speedBlur;
      finalGrade.uniforms.aspect.value = w / h;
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
