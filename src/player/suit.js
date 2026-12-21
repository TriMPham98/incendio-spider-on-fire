import * as THREE from 'three';

export const suitSettings = { tier: 0, detail: true, onTwos: false };

// Store a metre-scale rest position and proximity to the nearest folding joint.
// Geometry is shared across instances. Material state belongs to each wearer.
function measure(mesh, joints, segments, armBones) {
  const geo = mesh.geometry;
  if (geo.hasAttribute('tailoring')) return;
  const count = geo.attributes.position.count;
  // The first two limbs are the legs. Fade toward linear skinning between
  // the thighs, where rigid blends make the suit balloon as the legs spread.
  const hip = joints[0].clone().lerp(joints[2], 0.5);
  const width = joints[0].distanceTo(joints[2]);
  const compression = new Float32Array(count);
  const data = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
  const shape = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
  const p = new THREE.Vector3(), delta = new THREE.Vector3(), bones = mesh.skeleton.bones;
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
    delta.subVectors(p, hip);
    const { smoothstep } = THREE.MathUtils;
    compression[i] = 0.85 * smoothstep(delta.y, -0.24, -0.11) * (1 - smoothstep(delta.y, -0.035, 0.075))
      * (1 - smoothstep(Math.abs(delta.x), width * 0.22, width * 0.85))
      * (1 - smoothstep(Math.abs(delta.z), 0.13, 0.16));
    // The same under each arm. Raising it swung the armpit and lat out in an arc, like a bag.
    // Not along the arm itself: there the bones differ by a roll, and a linear blend of that wrings it thin.
    let onArm = 0;
    for (let k = 0; k < 4; k++) if (armBones.has(bones[geo.attributes.skinIndex.getComponent(i, k)])) onArm += geo.attributes.skinWeight.getComponent(i, k);
    for (const shoulder of [joints[4], joints[6]]) {
      const under = (1 - smoothstep(p.distanceTo(shoulder), 0.2, 0.38)) * (1 - smoothstep(p.y - shoulder.y, 0.04, 0.13))
        * (1 - smoothstep(onArm, 0.6, 0.95));
      compression[i] = Math.max(compression[i], 0.95 * under);
    }
    let d = 0.16;
    for (const joint of joints) d = Math.min(d, p.distanceTo(joint));
    data.setXYZW(i, p.x, p.y, p.z, d);
    // Project onto the nearest limb segment. Restrict the extra contour to
    // muscle bellies, fading it out at joints, hands and feet.
    let nearest = Infinity, volume = 0, channel = 0;
    for (const segment of segments) {
      delta.subVectors(p, segment.start);
      const u = THREE.MathUtils.clamp(delta.dot(segment.axis) / segment.lengthSq, 0, 1);
      const radial = delta.addScaledVector(segment.axis, -u).length();
      if (radial >= nearest) continue;
      nearest = radial;
      const radius = segment.index < 2 ? 0.15 : 0.105;
      const falloff = 1 - THREE.MathUtils.smoothstep(radial, 0.65 * radius, radius);
      volume = Math.sin(Math.PI * u) ** 2 * falloff;
      channel = segment.index;
    }
    shape.setXY(i, volume, channel);
  }
  geo.setAttribute('linearSkin', new THREE.BufferAttribute(compression, 1));
  geo.setAttribute('tailoring', data);
  geo.setAttribute('muscle', shape);
}

const common = /* glsl */`
  varying vec4 vTailor;
  varying vec4 vGlove; // place on the back of a leather glove (noirGloves.js), and 2 on the leather
  uniform vec4 fabricState; // detail, bend, wetness, wear
  uniform vec4 eyeState;    // head origin and squint
`;
const surface = /* glsl */`
  vec3 clothP = vTailor.xyz;
  float panel = dot(diffuseColor.rgb, vec3(.3,.59,.11));
  vec2 weaveUV = vec2(clothP.x + .47 * clothP.z, clothP.y + .23 * clothP.z);
  float detail = fabricState.x * (1. - smoothstep(5., 16., length(vViewPosition)));
  float leather = step(1.5, vGlove.w); // 1 where a mesh has no gloves marked
  float fine = (1. - leather) * detail * (1. - smoothstep(.001, .005, length(fwidth(weaveUV))));
  float thread = sin(weaveUV.x * 1150.) * sin(weaveUV.y * 1140.) * fine;
  float fold = sin(vTailor.w * 182.) * (1. - smoothstep(.02, .15, vTailor.w)) * fabricState.y * detail;
  vec3 maskP = clothP - eyeState.xyz;
  float white = smoothstep(.18, .62, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
  float lens = white * smoothstep(.065, .09, maskP.z) * (1. - smoothstep(.065, .082, abs(maskP.x)))
    * (1. - smoothstep(.046, .062, abs(maskP.y - .065))) * detail;
  // Keep the resting mask and white hood untouched outside the two lenses.
  vec2 eyeUV = vec2(abs(maskP.x) - .041, maskP.y - .055 - .23 * abs(maskP.x));
  lens *= 1. - smoothstep(.78, 1., length(eyeUV / vec2(.035, .041)));
  float lid = eyeState.w * smoothstep(.009, .028, abs(eyeUV.y));
  float edgeInk = min(1., length(fwidth(diffuseColor.rgb)) * 2.5) * detail;
  vec2 cell = weaveUV * vec2(92.,69.);
  float seed = fract(sin(dot(floor(cell), vec2(41.3, 72.1))) * 2341.);
  float bead = (1. - smoothstep(.04, .22, length(fract(cell) - .5))) * step(.77,seed)
    * fabricState.z * fine;
  float stitch = edgeInk * smoothstep(.35, .8, sin((weaveUV.x + weaveUV.y) * 520.)) * fine;
  float scuff = smoothstep(.86, .99, seed) * fabricState.w * detail * (1. - smoothstep(.06,.16,vTailor.w));
  diffuseColor.rgb *= 1. + .2 * stitch + .08 * thread + .09 * fold - .09 * fabricState.z * detail - .84 * lid * lens;
  diffuseColor.rgb += vec3(.18,.14,.11) * scuff + vec3(.08,.12,.16) * bead;
  roughnessFactor = mix(roughnessFactor, clamp(.73 - .22 * fabricState.z - .15 * edgeInk
    - .42 * lens - .36 * bead + .09 * thread, .12, .9), detail);
  // Derive relief from unfiltered inputs to avoid nested screen derivatives.
  float relief = .08 * sin(weaveUV.x * 1150.) * sin(weaveUV.y * 1140.) + .28 * step(.77,seed)
    * fabricState.z * (1. - smoothstep(.04,.22,length(fract(cell) - .5)));
  vec2 slope = vec2(dFdx(relief), dFdy(relief));
  slope = slope * fine + vec2(dFdx(fold), dFdy(fold)) * .12
    + vec2(dFdx(panel), dFdy(panel)) * detail * .25;
  // Leather: darker and glossier than the coat, with three stitched ribs fanning out to the knuckles.
  float alongHand = smoothstep(.028, .045, vGlove.y) * (1. - smoothstep(.104, .122, vGlove.y)) * step(0., vGlove.z);
  float ribs = abs(vGlove.x + .003) / (.6 + 4.2 * vGlove.y);
  ribs = min(ribs, abs(ribs - .021));
  float rib = (1. - smoothstep(.0008, .0030, ribs)) * alongHand * leather * detail;
  float groove = smoothstep(.0018, .0034, ribs) * (1. - smoothstep(.0034, .0058, ribs)) * alongHand * leather * detail;
  diffuseColor.rgb *= 1. - leather * detail * .35 - .45 * groove + .5 * rib;
  roughnessFactor = mix(roughnessFactor, .62 - .06 * fabricState.z, leather * detail);
  slope += vec2(dFdx(rib), dFdy(rib)) * .35;
  normal = normalize(normal + vec3(-slope.x, -slope.y, 0.));
`;

export function dress(meshes, rig, head, limbs, eyeY = 0) {
  const joints = limbs.flatMap(l => [l.upper, l.lower]).map(b => b.getWorldPosition(new THREE.Vector3()));
  const segments = limbs.flatMap(({ upper, lower, end }, index) =>
    [[upper, lower], [lower, end]].map(([a, b]) => {
      const start = a.getWorldPosition(new THREE.Vector3());
      const axis = b.getWorldPosition(new THREE.Vector3()).sub(start);
      return { start, axis, lengthSq: Math.max(axis.lengthSq(), 1e-8), index };
    }));
  const armBones = new Set();
  for (const { upper } of limbs.slice(2)) upper.traverse((b) => armBones.add(b));
  const bends = new THREE.Vector4();
  const state = new THREE.Vector4(1, 0, 0, 0);
  const eye = new THREE.Vector4().copy(head.getWorldPosition(new THREE.Vector3()));
  eye.y += eyeY;
  eye.w = 0;
  const materials = [];
  const capacitors = [];
  for (const mesh of meshes) {
    if (!mesh.material.isMeshStandardMaterial) continue;
    measure(mesh, joints, segments, armBones);
    const base = mesh.material;
    const mat = mesh.material = base.clone();
    if (base.name === 'Prowler capacitors') capacitors.push({ mat, idle: base.emissiveIntensity });
    materials.push({ mesh, mat, base });
    mat.onBeforeCompile = shader => {
      shader.uniforms.fabricState = { value: state };
      shader.uniforms.eyeState = { value: eye };
      shader.uniforms.bends = { value: bends };
      shader.vertexShader = common + '#ifdef USE_MAP\nuniform sampler2D map;\n#endif\nattribute vec4 tailoring; attribute vec2 muscle; attribute vec4 glove; uniform vec4 bends;\n' +
        shader.vertexShader.replace('#include <skinning_vertex>', /* glsl */`
          #include <skinning_vertex>
          float contraction = bends[int(muscle.y)];
          vTailor = tailoring;
          vGlove = glove;
          float flex = 1. - smoothstep(.025,.16,tailoring.w);
          float raised = flex * (.002 + .0018 * sin(tailoring.w * 182.) * fabricState.y);
          raised += muscle.x * (.002 + .004 * contraction);
          // Lift contrasting suit panels in the existing texture layout.
          #ifdef USE_MAP
            vec3 ink = texture2D(map, vMapUv).rgb;
            float chroma = max(ink.r, max(ink.g, ink.b)) - min(ink.r, min(ink.g, ink.b));
            raised += .0015 * smoothstep(.08, .48, chroma);
          #endif
          // Apply millimetres after skinning. The skeleton may introduce a
          // centimetres-to-metres conversion absent from the mesh transform.
          float normalLength = max(length(mat3(modelMatrix) * objectNormal), 1e-7);
          transformed += objectNormal * (min(raised, .008) * fabricState.x / normalLength);
        `);
      shader.fragmentShader = common + shader.fragmentShader.replace('#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n' + surface);
    };
    mat.customProgramCacheKey = () => 'suit-weave-2';
  }
  return {
    update(dt, distance) {
      const p = rig.group.parent?.position ?? rig.group.position;
      const sheltered = Math.abs(p.x) < 15 && p.z > -29 && p.z < 15 && p.y < 23.5;
      const effort = Math.max(rig.recoil ?? 0, rig._load && rig._wasSwing ? rig._load : 0, rig._land ?? 0, rig._dive ?? 0);
      eye.w += (effort - eye.w) * (1 - Math.exp(-dt * 12));
      // Animate only this player's close-up material. Distant suits share the idle GLB.
      for (const { mat, idle } of capacitors) {
        mat.emissiveIntensity = idle * (1 + 1.6 * (rig._exert ?? 0) + 3 * Math.min(1, eye.w));
      }
      state.x = suitSettings.detail ? [1, 1, 0.7, 0.35][suitSettings.tier] * (1 - THREE.MathUtils.smoothstep(distance, 12, 35)) : 0;
      // Skip the extra shader work entirely when distant or explicitly disabled.
      for (const { mesh, mat, base } of materials) mesh.material = state.x > 0 ? mat : base;
      bends.set(rig.legL.shin.rotation.x, rig.legR.shin.rotation.x,
        -rig.armL.fore.rotation.x, -rig.armR.fore.rotation.x).multiplyScalar(1 / 2.72);
      state.y = Math.max(bends.x, bends.y, bends.z, bends.w);
      state.z += ((sheltered ? 0 : 1) - state.z) * (1 - Math.exp(-dt * (sheltered ? 0.2 : 0.5)));
      state.w = Math.min(1, state.w * Math.exp(-dt * 0.035) + dt * 3 * (rig.recoil ?? 0));
    },
    dispose() { for (const { mat } of materials) mat.dispose(); },
  };
}
