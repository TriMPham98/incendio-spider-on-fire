import * as THREE from 'three';
import { enableReflection } from './reflections.js';

const surface = 0.9, bed = 0.47, rim = 0.96;

// Horizontal strips follow the round curb without filling the pool with a solid lid.
function basinColliders(collider) {
  const halfWidth = (r, dz) => Math.sqrt(Math.max(0, r * r - dz * dz));
  for (let i = -11; i < 11; i++) {
    const dz = (i + 0.5) * 0.4;
    const outside = halfWidth(4, dz), inside = halfWidth(3.78, dz);
    const step = halfWidth(4.4, dz);
    if (inside) collider(0, 0.18, 31 + dz, 2 * inside, bed - 0.18, 0.4).shallowWater = true;
    for (const sign of [-1, 1]) {
      collider(sign * (step + outside) / 2, 0.18, 31 + dz, step - outside, bed - 0.18, 0.4);
      if (outside) collider(sign * (outside + inside) / 2, 0.18, 31 + dz, outside - inside, rim - 0.18, 0.4);
    }
  }
  collider(0, bed, 31, 1.4, 2.31, 1.4);
  for (let i = -4; i < 4; i++) {
    const dz = (i + 0.5) * 0.4;
    collider(0, 2.78, 31 + dz, 2 * halfWidth(1.63, dz), 0.47, 0.4);
  }
}

// Keep the last few impacts on the GPU. The same event drives the spreading
// wave in the pool and a short ballistic burst above the player's feet.
function wakes(scene, time, impacts) {
  const tracks = new WeakMap();
  let cursor = 0;
  const seeds = [];
  for (let i = 0; i < impacts.length; i++)
    for (let j = 0; j < 48; j++) seeds.push(i, j * 2.4, (j * 37 % 47) / 47);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(seeds, 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5);
  const spray = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { time, impacts: { value: impacts } },
    transparent: true, depthWrite: false,
    vertexShader: `
      uniform vec4 impacts[8];
      uniform float time;
      varying float opacity;
      void main() {
        vec4 hit = impacts[int(position.x)];
        float age = time - hit.z;
        float speed = (1.6 + position.z * 2.7) * hit.w;
        float height = age * (speed - 4.905 * age);
        vec2 d = vec2(cos(position.y), sin(position.y));
        vec2 p = hit.xy + d * (.24 + age * (1.9 - position.z));
        opacity = smoothstep(0., .08, height) * .88;
        vec4 view = modelViewMatrix * vec4(p.x, max(0.,height), p.y, 1.);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(42. / max(.1, -view.z), 1., 12.);
      }`,
    fragmentShader: `
      varying float opacity;
      void main() {
        gl_FragColor = vec4(.65,.9,1.,opacity*(1.-smoothstep(.2,.5,length(gl_PointCoord-.5))));
      }`,
  }));
  spray.position.set(0, surface, 31);
  spray.renderOrder = 3;
  scene.add(spray);
  return (t, heroes) => {
    for (const feet of heroes) {
      let last = tracks.get(feet);
      const x = feet.x, z = feet.z - 31;
      const wet = feet.y < surface && feet.y > 0.3 && x * x + z * z < 3.78 ** 2;
      if (!last) {
        last = { wet: false, y: feet.y, t, x, z, emitted: -1 };
        tracks.set(feet, last);
      }
      const moved = (x - last.x) ** 2 + (z - last.z) ** 2;
      const entry = wet && !last.wet;
      const exit = !wet && last.wet && feet.y >= surface && moved < 4;
      if (entry || exit || (wet && moved > 0.24 && t - last.emitted > 0.09)) {
        const speed = Math.abs(feet.y - last.y) / Math.max(0.001, t - last.t);
        const power = entry ? Math.min(1.35, 0.7 + speed * 0.03) : exit ? 0.85 : 0.53;
        impacts[cursor].set(exit ? last.x : x, exit ? last.z : z, t, power);
        cursor = (cursor + 1) % impacts.length;
        last.x = x;
        last.z = z;
        last.emitted = t;
      }
      last.y = feet.y;
      last.t = t;
      last.wet = wet;
    }
    spray.visible = impacts.some(hit => t - hit.z < 1.2);
  };
}

// Launch from the upper bowl toward the sixteen underwater lights. Use the
// same time of flight for the droplet path and the point of impact below.
export function fountain(scene, geo, collider) {
  const time = { value: 0 };
  basinColliders(collider);
  const impacts = Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -10, 0));
  const updateWakes = wakes(scene, time, impacts);
  const stone = 0xddd0b9, bronze = 0xbc8a45;
  function moulding(points, color) {
    geo(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 96).translate(0, 0, 31), color);
  }
  moulding([[4.4, 0.18], [4.4, 0.35], [4.28, bed], [0, bed]], stone);
  moulding([[4, bed], [4, 0.83], [3.78, 0.83], [3.78, bed]], 0x526373);
  moulding([[4.27, bed + 0.006], [4.08, bed + 0.006]], bronze);
  for (const [r, y] of [[3.9, 0.84], [1.55, 3.15]])
    geo(new THREE.TorusGeometry(r, 0.12, 10, 96).rotateX(Math.PI / 2).translate(0, y, 31), 0xfbdeaf);

  // Scalloped corbels, alternating enamel bosses and brass jet mouths.
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    function radial(g, radius, y, tint, lit = false) {
      geo(g.rotateY(Math.PI / 2 - a).translate(radius * Math.cos(a), y, 31 + radius * Math.sin(a)), tint, lit);
    }
    radial(new THREE.SphereGeometry(1, 8, 6).scale(0.14, 0.55, 0.115).rotateX(1.19), 1.03, 2.69, stone);
    radial(new THREE.SphereGeometry(1, 8, 6).scale(0.084, 0.46, 0.09).rotateX(-0.24), 0.47, 1.77, bronze);
    radial(new THREE.CylinderGeometry(0.066, 0.116, 0.15, 8), 1.39, 3.245, bronze);
    radial(new THREE.TorusGeometry(0.118, 0.026, 5, 16), 4.015, 0.604, bronze);
    radial(new THREE.OctahedronGeometry(0.083), 4.024, 0.604, 0x5ccde1, true);
    radial(new THREE.OctahedronGeometry(0.077), 1.61, 3.017, 0x348492);
  }
  const profile = [
    [0.94, bed],
    [0.94, 1.06],
    [0.75, 1.15],
    [0.68, 1.32],
    [0.47, 1.55],
    [0.37, 2.03],
    [0.49, 2.31],
    [0.54, 2.39],
    [0.53, 2.51],
    [0.77, 2.57],
    [1.13, 2.79],
    [1.59, 2.95],
    [1.6, 3.13],
    [1.39, 3.13],
    [0, 3.13],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  geo(new THREE.LatheGeometry(profile, 32).translate(0, 0, 31), 0xc6b7a2);
  for (const [y, r] of [
    [1.07, 0.94],
    [2.42, 0.54],
    [2.92, 1.55],
    [0.49, 4],
    [0.72, 4],
  ]) {
    geo(new THREE.TorusGeometry(r, 0.042, 6, 96).rotateX(Math.PI / 2).translate(0, y, 31), 0xb59257);
  }
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16;
    geo(
      new THREE.BoxGeometry(0.022, 0.24, 0.026).rotateY(-a).translate(4 * Math.cos(a), 0.6, 31 + 4 * Math.sin(a)),
      0x7e715f,
    );
  }

  const water = enableReflection(new THREE.Mesh(
    new THREE.CircleGeometry(3.79, 48).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { time, impacts: { value: impacts } },
      vertexShader: `
      varying vec3 world;
      void main(){
        world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
      fragmentShader: `
      uniform float time;
      uniform vec4 impacts[8];
      varying vec3 world;
      void main(){
        vec2 p=world.xz-vec2(0.,31.);
        float r=length(p);
        float angle=atan(p.y,p.x);
        float a=floor(angle*2.546479+.5)*.392699;
        vec2 delta=p-3.25*vec2(cos(a),sin(a));
        float dist=length(delta);
        float crest=dist*40.-time*15.;
        vec2 slope=.032*sin(p*13.+sin(p.yx*23.+time)+time*2.);
        slope+=delta/max(.001,dist)*cos(crest)*.127*exp(-dist*2.7);
        float foam=0.;
        if(world.y < 1.) {
          for(int i=0;i<8;i++){
            vec4 hit=impacts[i];
            float age=time-hit.z;
            if(age>1.6) continue;
            vec2 offset=p-hit.xy;
            float d=length(offset);
            float wave=d-.22-age*2.15;
            float envelope=hit.w*exp(-abs(wave)*5.-age*1.65);
            slope+=offset/max(.001,d)*cos(wave*24.)*envelope*.56;
            foam+=envelope*(.6+.4*cos(wave*24.));
          }
        }
        vec3 n=normalize(vec3(slope.x,1.,slope.y));
        vec3 eye=normalize(cameraPosition-world);
        vec3 reflected=reflect(-eye,n);
        float edge=pow(1.-max(0.,dot(n,eye)),3.);
        float caustics=sin(r*12.+slope.y*19.+time)*cos(p.x*17.+slope.x*24.-time);
        vec3 color=vec3(.007,.095,.145)*(.83+.28*caustics);
        color+=vec3(.02,.44,.65)*exp(-dist*3.8);
        color+=vec3(.55,.8,.92)*exp(-dist*10.)*(1.+.7*cos(crest));
        color+=vec3(.5,.64,.86)*edge;
        float lamp=pow(max(0.,dot(reflected,normalize(vec3(.25,.38,-1.)))),85.);
        color+=lamp*vec3(1.6,.86,.32);
        if(world.y > 3.) color+=vec3(.01,.21,.32)*(.7+.3*cos(r*25.-time*6.));
        else color*=smoothstep(.83,1.23,r);
        gl_FragColor=vec4(color+vec3(.68,1.4,1.7)*foam,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  ));
  water.position.set(0, surface, 31);
  water.updateMatrix();
  water.matrixAutoUpdate = false;
  scene.add(water);
  const upper = enableReflection(new THREE.Mesh(
    new THREE.CircleGeometry(1.48, 64).rotateX(-Math.PI / 2), water.material,
  ));
  upper.position.set(0, 3.205, 31);
  scene.add(upper);

  const drops = new THREE.BufferGeometry();
  // Interleave the jets so draw-range changes keep the fountain symmetrical.
  const seeds = [];
  for (let j = 0; j < 280; j++)
    for (let i = 0; i < 16; i++) {
      seeds.push((i * Math.PI) / 8, (j * 0.618034 + i * 0.173) % 1, ((j * 73 + i * 31) % 199) / 199);
    }
  drops.setAttribute('position', new THREE.Float32BufferAttribute(seeds, 3));
  drops.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 4.8);
  const spray = new THREE.Points(
    drops,
    new THREE.ShaderMaterial({
      uniforms: { time },
      transparent: true,
      depthWrite: false,
      vertexShader: `
      uniform float time;
      varying float light;
      void main(){
        float a=position.x;
        float seed=position.z;
        float phase=fract(position.y+time*.71);
        float t=min(1.,phase/.81);
        float spread=t*t*(seed-.5);
        float radius=mix(1.39,3.25,t)+spread*.13;
        float y=mix(3.32,.901,t)+6.4*t*(1.-t);
        y+=sin(seed*91.+time*3.)*.09*t*t;
        a+=.035*spread;
        if(phase>.81){
          float splash=(phase-.81)/.19;
          y=.91+splash*(1.-splash)*(.42+seed);
          radius+=sin(seed*98.)*splash*.34;
          a+=cos(seed*98.)*splash*.09;
        }
        vec4 view=modelViewMatrix*vec4(radius*cos(a),y,radius*sin(a),1.);
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp((phase>.81?15.:29.)/max(.1,-view.z),1.2,13.);
        light=.35+.7*seed;
      }`,
      fragmentShader: `
      varying float light;
      void main(){
        float a=1.-smoothstep(.17,.5,distance(gl_PointCoord,vec2(.5)));
        gl_FragColor=vec4(vec3(.42,.83,1.)*light,a*.76);
      }`,
    }),
  );
  spray.position.z = 31;
  spray.renderOrder = 2;
  scene.add(spray);
  return (t, tier, heroes) => {
    updateWakes(t, heroes);
    time.value = t;
    drops.setDrawRange(0, tier === 3 ? 1920 : 4480);
  };
}
