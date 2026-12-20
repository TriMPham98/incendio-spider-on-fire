import * as THREE from 'three';
import { envRuntime } from '../world/environment.js';

// Fullscreen triangle geometry (3 verts, zero diagonal seam overdraw vs a 2-triangle quad).
function makeFullscreenTriangle() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return geo;
}

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Prefilter + anti-firefly Karis-weighted 5-tap downsample from full-res HDR sceneRT to bloom mip 0.
// Keeps threshold at 1.28 with a tight soft knee (0.12) so spider silk (<= 1.14) never blooms.
const BloomPrefilterMat = () => new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: {
    tDiffuse: { value: null },
    texelSize: { value: new THREE.Vector2() },
    threshold: { value: 1.28 },
    knee: { value: 0.12 },
  },
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 texelSize;
    uniform float threshold;
    uniform float knee;
    varying vec2 vUv;

    vec3 prefilter(vec3 c) {
      c = min(c, vec3(8.0));
      float br = max(c.r, max(c.g, c.b));
      float soft = clamp(br - threshold + knee, 0.0, 2.0 * knee);
      soft = (soft * soft) / (4.0 * knee + 1e-5);
      float contrib = max(soft, br - threshold) / max(br, 1e-5);
      return c * contrib;
    }

    float karisWeight(vec3 c) {
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      return 1.0 / (1.0 + luma);
    }

    void main() {
      vec2 o = texelSize;
      vec3 c0 = prefilter(texture2D(tDiffuse, vUv).rgb);
      vec3 c1 = prefilter(texture2D(tDiffuse, vUv + vec2(-o.x, -o.y)).rgb);
      vec3 c2 = prefilter(texture2D(tDiffuse, vUv + vec2( o.x, -o.y)).rgb);
      vec3 c3 = prefilter(texture2D(tDiffuse, vUv + vec2(-o.x,  o.y)).rgb);
      vec3 c4 = prefilter(texture2D(tDiffuse, vUv + vec2( o.x,  o.y)).rgb);

      float w0 = karisWeight(c0) * 0.5;
      float w1 = karisWeight(c1) * 0.125;
      float w2 = karisWeight(c2) * 0.125;
      float w3 = karisWeight(c3) * 0.125;
      float w4 = karisWeight(c4) * 0.125;
      vec3 sum = c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3 + c4 * w4;
      float wSum = max(w0 + w1 + w2 + w3 + w4, 1e-5);
      gl_FragColor = vec4(sum / wSum, 1.0);
    }
  `,
});

// 4-tap Dual-Kawase bilinear downsample (16-texel footprint in 4 fetches).
const BloomDownsampleMat = () => new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: {
    tDiffuse: { value: null },
    texelSize: { value: new THREE.Vector2() },
  },
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 texelSize;
    varying vec2 vUv;

    void main() {
      vec2 o = texelSize;
      vec3 sum = texture2D(tDiffuse, vUv + vec2(-o.x, -o.y)).rgb;
      sum += texture2D(tDiffuse, vUv + vec2( o.x, -o.y)).rgb;
      sum += texture2D(tDiffuse, vUv + vec2(-o.x,  o.y)).rgb;
      sum += texture2D(tDiffuse, vUv + vec2( o.x,  o.y)).rgb;
      gl_FragColor = vec4(sum * 0.25, 1.0);
    }
  `,
});

// 9-tap tent upsample blended additively into the next finer mip level.
const BloomUpsampleMat = () => new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  transparent: true,
  blending: THREE.AdditiveBlending,
  uniforms: {
    tDiffuse: { value: null },
    texelSize: { value: new THREE.Vector2() },
    weight: { value: 0.72 },
  },
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 texelSize;
    uniform float weight;
    varying vec2 vUv;

    void main() {
      vec2 o = texelSize;
      vec3 sum = texture2D(tDiffuse, vUv + vec2(-o.x, -o.y)).rgb;
      sum += texture2D(tDiffuse, vUv + vec2( 0.0, -o.y)).rgb * 2.0;
      sum += texture2D(tDiffuse, vUv + vec2( o.x, -o.y)).rgb;
      sum += texture2D(tDiffuse, vUv + vec2(-o.x,  0.0)).rgb * 2.0;
      sum += texture2D(tDiffuse, vUv).rgb * 4.0;
      sum += texture2D(tDiffuse, vUv + vec2( o.x,  0.0)).rgb * 2.0;
      sum += texture2D(tDiffuse, vUv + vec2(-o.x,  o.y)).rgb;
      sum += texture2D(tDiffuse, vUv + vec2( 0.0,  o.y)).rgb * 2.0;
      sum += texture2D(tDiffuse, vUv + vec2( o.x,  o.y)).rgb;
      gl_FragColor = vec4(sum * (weight / 16.0), 1.0);
    }
  `,
});

// Single-pass final composite: HDR scene + progressive bloom + radial speed blur +
// Times Square midnight color grade + vignette + ACES Filmic + sRGB output.
// Eliminates EffectComposer's second full-res MSAA RT and full-res MSAA bloom blend pass!
const FinalGradeMat = () => new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: {
    tDiffuse: { value: null },
    tBloom: { value: null },
    bloomStrength: { value: 0.24 },
    exposure: { value: 1.0 },
    vignette: { value: 0.32 },
    saturation: { value: 1.12 },
    speedBlur: { value: 0 }, // 0..1, streaks the edges away from the center
    aspect: { value: 1 },
    noir: { value: 0 }, // 0..1, pure black-and-white grade for Spider-Man Noir
  },
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tBloom;
    uniform float bloomStrength;
    uniform float exposure;
    uniform float vignette;
    uniform float saturation;
    uniform float speedBlur;
    uniform float aspect;
    uniform float noir;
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
      vec3 col = texel.rgb;

      // Speed blur: the middle, where the hero and the next anchor are, stays sharp
      float streak = speedBlur * smoothstep(0.3, 0.95, length(d * vec2(aspect, 1.0)));
      if (streak > 0.01) {
        col = min(col, vec3(4.5));
        float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (int i = 0; i < 7; i++) {
          float k = (float(i) + n) / 7.0;
          col += min(texture2D(tDiffuse, vUv - d * k * streak * 0.07).rgb, vec3(4.5));
        }
        col *= 0.125;
      } else {
        col = min(col, vec3(4.5));
      }

      if (bloomStrength > 0.001) {
        col += texture2D(tBloom, vUv).rgb * bloomStrength;
      }
      col = min(col, vec3(4.5)) * exposure;

      // Midnight grade: cool blue-black shadows, warm neon highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 graded = mix(vec3(luma), col, saturation);
      vec3 shadowTint = vec3(0.88, 0.94, 1.12);
      vec3 highTint = vec3(1.06, 1.01, 0.95);
      graded *= mix(shadowTint, highTint, smoothstep(0.04, 1.1, luma));
      col = mix(graded, vec3(luma), noir);

      // Gentle vignette
      col *= 1.0 - vignette * smoothstep(0.28, 0.9, dot(d, d) * 2.0);

      col = acesFilmic(col);
      col = linearToSrgb(col);
      gl_FragColor = vec4(col, texel.a);
    }
  `,
});

// Performance tiers (auto-steps down only if frame rate drops below 54 FPS).
const TIERS = [
  { name: 'high', pr: 1.5, bloom: true, bloomScale: 0.5, speedBlur: true, bloomStrength: 0.24 },
  { name: 'med-high', pr: 1.25, bloom: true, bloomScale: 0.4, speedBlur: true, bloomStrength: 0.24 },
  { name: 'med', pr: 1.0, bloom: true, bloomScale: 0.35, speedBlur: true, bloomStrength: 0.24 },
  { name: 'low', pr: 0.85, bloom: false, bloomScale: 0.25, speedBlur: false, bloomStrength: 0 },
];

const BLOOM_MIPS = 5;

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

  // Single full-res HDR MSAA render target (no ping-pong clone -> half the main RT VRAM!)
  const sceneRT = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: THREE.HalfFloatType,
    samples: msaaSamples,
    depthBuffer: true,
    stencilBuffer: false,
  });
  sceneRT.texture.generateMipmaps = false;

  // Compact progressive mip chain for Dual-Kawase / Tent bloom (5 tiny targets, no depth/stencil)
  const bloomRTs = [];
  for (let i = 0; i < BLOOM_MIPS; i++) {
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.generateMipmaps = false;
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.wrapS = THREE.ClampToEdgeWrapping;
    rt.texture.wrapT = THREE.ClampToEdgeWrapping;
    bloomRTs.push(rt);
  }

  // Dedicated fullscreen pass scene + orthographic camera (zero per-frame allocations)
  const fsGeo = makeFullscreenTriangle();
  const fsMesh = new THREE.Mesh(fsGeo, null);
  fsMesh.frustumCulled = false;
  const fsScene = new THREE.Scene();
  fsScene.add(fsMesh);
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const prefilterMat = BloomPrefilterMat();
  const downsampleMat = BloomDownsampleMat();
  const upsampleMat = BloomUpsampleMat();
  const finalGradeMat = FinalGradeMat();
  finalGradeMat.uniforms.tDiffuse.value = sceneRT.texture;
  finalGradeMat.uniforms.tBloom.value = bloomRTs[0].texture;

  const q = new URLSearchParams(location.search).get('quality');
  const levels = { low: 3, med: 2, medium: 2, high: 1, ultra: 0 };
  const fixed = Object.hasOwn(levels, q) ? levels[q] : undefined;
  let tier = fixed ?? 0;
  let adaptive = fixed === undefined;
  let w = size.x, h = size.y;
  let rtW = 1, rtH = 1;

  function applyTier(log) {
    const t = TIERS[tier];
    const pr = Math.min(window.devicePixelRatio || 1, t.pr);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    rtW = Math.max(1, Math.round(w * pr));
    rtH = Math.max(1, Math.round(h * pr));
    sceneRT.setSize(rtW, rtH);
    renderer.shadowMap.enabled = tier < 3;
    if (t.bloom) {
      let bw = Math.max(1, Math.round(rtW * t.bloomScale));
      let bh = Math.max(1, Math.round(rtH * t.bloomScale));
      for (let i = 0; i < BLOOM_MIPS; i++) {
        bloomRTs[i].setSize(bw, bh);
        bw = Math.max(1, Math.round(bw * 0.5));
        bh = Math.max(1, Math.round(bh * 0.5));
      }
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

  function renderBloom() {
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    // 1. Threshold + Karis-average 5-tap downsample from sceneRT -> bloomRTs[0]
    prefilterMat.uniforms.tDiffuse.value = sceneRT.texture;
    prefilterMat.uniforms.texelSize.value.set(1 / rtW, 1 / rtH);
    fsMesh.material = prefilterMat;
    renderer.setRenderTarget(bloomRTs[0]);
    renderer.render(fsScene, fsCam);

    // 2. Progressive 4-tap Kawase downsample down the mip chain
    fsMesh.material = downsampleMat;
    for (let i = 1; i < BLOOM_MIPS; i++) {
      const src = bloomRTs[i - 1];
      downsampleMat.uniforms.tDiffuse.value = src.texture;
      downsampleMat.uniforms.texelSize.value.set(1 / src.width, 1 / src.height);
      renderer.setRenderTarget(bloomRTs[i]);
      renderer.render(fsScene, fsCam);
    }

    // 3. Progressive 9-tap tent upsample (additive blend back up to bloomRTs[0])
    fsMesh.material = upsampleMat;
    for (let i = BLOOM_MIPS - 1; i >= 1; i--) {
      const src = bloomRTs[i];
      upsampleMat.uniforms.tDiffuse.value = src.texture;
      upsampleMat.uniforms.texelSize.value.set(1 / src.width, 1 / src.height);
      renderer.setRenderTarget(bloomRTs[i - 1]);
      renderer.render(fsScene, fsCam);
    }

    renderer.autoClear = prevAutoClear;
  }

  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let last = performance.now();
  let noirBlend = 0;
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
    get noir() { return noirBlend; },
    render(dt, { speedBlur = 0, noir = false, snapNoir = false } = {}) {
      const now = performance.now();
      const real = (now - last) / 1000;
      last = now;
      if (monitoring) monitor(Math.min(real, 0.25));
      envRuntime.preRender();

      const targetNoir = typeof noir === 'number' ? Math.min(1, Math.max(0, noir)) : (noir ? 1 : 0);
      if (snapNoir || dt <= 0 || calm?.matches) {
        noirBlend = targetNoir;
      } else {
        const k = 1 - Math.exp(-dt * 12);
        noirBlend += (targetNoir - noirBlend) * k;
        if (Math.abs(targetNoir - noirBlend) < 0.002) noirBlend = targetNoir;
      }

      // 1. Render 3D scene into single MSAA HDR target
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);

      // 2. Dual-filter progressive bloom (when enabled)
      const t = TIERS[tier];
      if (t.bloom) renderBloom();

      // 3. Single-pass final composite directly to screen (no extra MSAA blend/resolve!)
      finalGradeMat.uniforms.bloomStrength.value = t.bloom ? t.bloomStrength : 0;
      finalGradeMat.uniforms.speedBlur.value = calm?.matches || !t.speedBlur ? 0 : speedBlur;
      finalGradeMat.uniforms.aspect.value = w / Math.max(1, h);
      finalGradeMat.uniforms.noir.value = noirBlend;
      fsMesh.material = finalGradeMat;
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(null);
      renderer.render(fsScene, fsCam);
      renderer.autoClear = prevAutoClear;
    },
    setSize(nw, nh) {
      w = nw; h = nh;
      envRuntime.onResize();
      applyTier(false);
    },
  };
}
