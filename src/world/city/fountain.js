import * as THREE from 'three';
import { enableReflection } from './reflections.js';

// Launch from the upper bowl toward the sixteen underwater lights. Use the
// same time of flight for the droplet path and the point of impact below.
export function fountain(scene, geo) {
  const time = { value: 0 };
  const profile = [
    [0.94, 0.88],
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
  ].map(([r, y]) => new THREE.Vector2(r, y));
  geo(new THREE.LatheGeometry(profile, 32).translate(0, 0, 31), 0xc6b7a2);
  for (const [y, r] of [
    [1.07, 0.94],
    [2.42, 0.54],
    [2.92, 1.55],
    [0.29, 4],
    [0.72, 4],
  ]) {
    geo(new THREE.TorusGeometry(r, 0.042, 6, 40).rotateX(Math.PI / 2).translate(0, y, 31), 0xb59257);
  }
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16;
    geo(
      new THREE.BoxGeometry(0.022, 0.43, 0.026).rotateY(-a).translate(4 * Math.cos(a), 0.51, 31 + 4 * Math.sin(a)),
      0x7e715f,
    );
  }

  const water = enableReflection(new THREE.Mesh(
    new THREE.CircleGeometry(3.79, 48).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { time },
      vertexShader: `
      varying vec3 world;
      void main(){
        world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
      fragmentShader: `
      uniform float time;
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
        gl_FragColor=vec4(color*smoothstep(.83,1.23,r),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  ));
  water.position.set(0, 0.9, 31);
  water.updateMatrix();
  water.matrixAutoUpdate = false;
  scene.add(water);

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
        float phase=fract(position.y+time*.82);
        float t=min(1.,phase/.81);
        float spread=t*t*(seed-.5);
        float radius=mix(.24,3.25,t)+spread*.13;
        float y=mix(3.18,.901,t)+4.68*t*(1.-t);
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
  return (t, tier) => {
    time.value = t;
    drops.setDrawRange(0, tier === 3 ? 1920 : 4480);
  };
}
