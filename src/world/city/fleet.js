import { createCarInteriors } from './carInterior.js';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { enableReflection } from './reflections.js';

// Loft the painted shell around the axles. The arch lip folds back into the
// wheel well, while the shoulder narrows into the deck and the sloping hood.
function bodyShell() {
  const cuts = [-2.2, -2.11, -1.95, -.65, .65, 1.95, 2.11, 2.2];
  for (const axle of [-1.36, 1.36]) {
    for (let k = 0; k <= 8; k++) cuts.push(axle + .39 * Math.cos(k * Math.PI / 8));
  }
  cuts.sort((a,b) => a-b);
  const vertices = [], indices = [];
  let stride;
  for (const z of cuts) {
    const end = THREE.MathUtils.smoothstep(Math.abs(z), 1.78, 2.2);
    const dz = Math.abs(z) - 1.36;
    const arch = Math.sqrt(Math.max(0, .39 ** 2 - dz ** 2));
    const flare = arch * .105;
    const w = .929 + flare - end * .09;
    const top = .848 - end * (z > 0 ? .096 : .045);
    const bottom = .325 + arch;
    const section = [
      [.695, bottom + .012], [w - .017, bottom], [w, bottom + .03],
      [w, .711 - .05 * end + flare], [w - .028, top - .047],
      [w - .092, top - .011], [.58, top],
    ];
    const ring = [...section, ...section.slice().reverse().map(([x,y]) => [-x,y])];
    stride = ring.length;
    const offset = vertices.length / 3;
    for (const [x,y] of ring) vertices.push(x,y,z);
    if (!offset) continue;
    // Leave the underside open between the two inner edges of the arches.
    for (let j = 0; j < stride-1; j++) {
      const a = offset + j - stride, b = a+1;
      indices.push(a,b,b+stride, a,b+stride,a+stride);
    }
  }
  const last = vertices.length/3 - stride;
  for (let j = 1; j < stride-1; j++) {
    indices.push(0,j+1,j, last,last+j,last+j+1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(vertices.length/3*2),2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Local +Z is forward. Share the chassis and axle geometry across the entire fleet.
export function createFleet(scene, cars, box, paint) {
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.29, metalness: 0.36 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x7797ad, roughness: 0.09, metalness: 0.45, envMapIntensity: 1.3,
    transparent: true, opacity: 0.32, depthWrite: false,
  });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  const meshes = [];
  function batch(name, pieces, material = metal, count = cars.length) {
    const mesh = new THREE.InstancedMesh(mergeGeometries(pieces), material, count);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    meshes.push(mesh);
    return mesh;
  }
  const dark = 0x161c26, silver = 0xb3bec7;
  // Only the roof needs full rounding. Small trim uses an eight-sided
  // profile with flat caps (28 triangles instead of 108 per piece).
  function panel(w,h,d,r,y,z,color) {
    if (w > 1.5 && d > 1.1 && y > 1) {
      const g = new RoundedBoxGeometry(w,h,d,1,r).translate(0,y,z);
      g.setIndex(Array.from({length:g.attributes.position.count}, (_,i) => i));
      return paint(g,color);
    }
    const x = w/2, t = h/2;
    r = Math.min(r, x*.86, t*.86);
    const outline = [[x-r,t],[-x+r,t],[-x,t-r],[-x,-t+r],[-x+r,-t],[x-r,-t],[x,-t+r],[x,t-r]];
    const positions = [], indices = [];
    // Keep the cap normals separate from the bevel.
    for (const offset of [-d/2,d/2,-d/2,d/2]) {
      for (const [a,b] of outline) positions.push(a,b+y,z+offset);
    }
    for (let i=0; i<8; i++) {
      const j = (i+1)%8;
      indices.push(i,j,j+8, i,j+8,i+8);
      if (i>0 && i<7) indices.push(16,16+j,16+i, 24,24+i,24+j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(64),2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return paint(g,color);
  }
  const body = batch('Vehicle paint', [
    paint(bodyShell(),0xffffff),
  ]);
  const trim = [
    box(1.43,.19,4.29,0,.31,0,dark),
    panel(1.83,.13,1.87,.05,.304,0,0x242c36),
    panel(1.76,.16,.43,.06,.325,2.01,dark),
    panel(1.76,.16,.43,.06,.325,-2.01,dark),
    panel(.88,.235,.07,.032,.565,2.208,0x0a1018),
    box(.89,.021,.032,0,.68,2.241,silver),
    box(.32,.105,.036,0,.422,2.25,0xffce63),
    box(1.54,.024,.04,0,.282,2.215,0x88959f),
    box(.41,.123,.05,0,.55,-2.21,0xffce63),
    box(1.59,.033,.043,0,.714,-2.209,0x4d5862),
  ];
  for (let k=0;k<3;k++) trim.push(box(.81,.012,.022,0,.495+k*.061,2.245,0x556273));
  const wheels = [], indicators = [];
  for (const side of [-1, 1]) {
    trim.push(
      panel(.218,.107,.24,.044,.985,.86,dark).translate(side*.945,0,0),
      box(.146,.069,.012,side*.957,.986,.737,0x9bb8ca),
      panel(.413,.148,.075,.05,.64,2.19,dark).translate(side*.632,0,0),
      box(.252,.079,.032,side*.608,.42,2.205,0x151b26),
      box(.19,.021,.04,side*.608,.42,2.224,silver),
      box(.325,.128,.047,side*.614,.626,-2.197,0x671125),
      box(.116,.054,.06,side*.68,.304,-2.214,silver),
      box(.034,.032,1.78,side*.917,.341,0,0x707b84),
      box(.04,.38,.024,side*.93,.56,-.25,dark),
      box(.045,.037,.173,side*.93,.681,-.53,silver),
      box(.045,.037,.173,side*.93,.681,.47,silver));
    for (const [r, depth, color] of [[.345,.24,0x101216],[.234,.252,0xa9b7c8],[.213,.264,0x222934],[.082,.297,0x71869c]]) {
      const cylinder = new THREE.CylinderGeometry(r,r,depth,r < .1 ? 8 : 16);
      wheels.push(paint(cylinder.rotateZ(Math.PI/2).translate(side*.87,0,0),color));
    }
    for (let i = 0; i < 5; i++) {
      wheels.push(box(.026,.17,.034,side*1.007,.134,0,silver).rotateX(i*2*Math.PI/5));
    }
    indicators.push(box(.06,.091,.047,.818,.642,side*2.225,0xff840c));
  }
  const details = batch('Bumpers and mirrors', trim);
  details.instanceMatrix = body.instanceMatrix;
  const axles = batch('Rolling axles', wheels, metal, cars.length*2);
  const lights = enableReflection(batch('Turn signals', indicators, glow));
  const beacon = enableReflection(batch('Emergency lights', [box(.52,.12,.23,0,1.56,0,0xffffff)], glow, cars.length*2));
  const strands = batch('Vehicle webs', [new THREE.CylinderGeometry(.024,.04,1,6)],
    new THREE.MeshBasicMaterial({color:0xe8f6ff}), cars.length * 3);
  const start = new THREE.Vector3(), delta = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
  const rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
  let webCount = 0;
  const cabins = new Map();
  for (const [i,c] of cars.entries()) {
    body.setColorAt(i, new THREE.Color(c.color));
    const style = c.kind;
    if (!cabins.has(style)) {
      const bus = style === 'bus', truck = style === 'truck', suv = style === 'suv';
      const length = bus ? 4.28 : truck ? 1.26 : suv ? 3.55 : style === 'sport' ? 2.5 : 2.98;
      const z = bus ? 0 : truck ? 1.51 : suv ? -.35 : -.14;
      const taper = bus || truck ? .96 : suv ? .83 : .61;
      const cabin = new THREE.BoxGeometry(1.73,.6,length);
      const v = cabin.attributes.position;
      for (let j=0; j<v.count; j++) if (v.getY(j)>0) {
        v.setX(j,v.getX(j)*(bus || truck ? .98 : .87));
        v.setZ(j,v.getZ(j)*taper);
      }
      cabin.computeVertexNormals();
      const windows = batch(style+' glass', [cabin.translate(0,1.13,z)], glass);
      const roof = [panel(bus || truck ? 1.8 : 1.58,.086,length*taper+.1,.04,1.457,z,
        style === 'taxi' ? 0xffbb16 : bus || truck || style === 'police' ? 0xe0e5e9 : 0x243143)];
      // Raked pillars frame the windshields along the four edges of the glass.
      for (const side of [-1,1]) for (const end of [-1,1]) {
        const bottom = new THREE.Vector3(side*.86,.82,z+end*length*.5);
        const top = new THREE.Vector3(side*(bus || truck ? .85 : .75),1.43,z+end*length*taper*.5);
        const edge = top.clone().sub(bottom);
        const bar = box(.078,edge.length(),.09,0,0,0,dark);
        bar.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,edge.normalize()));
        const mid = top.lerp(bottom,.5);
        roof.push(bar.translate(mid.x,mid.y,mid.z));
      }
      if (bus) {
        roof.push(box(1.58,.14,.1,0,1.355,2.11,dark));
        for (let i=0; i<8; i++) roof.push(box(.094,.066,.03,(i-3.5)*.14,1.36,2.17,0xffad28));
      }
      if (suv) for (const side of [-1,1]) {
        roof.push(box(.061,.045,2.59,side*.629,1.558,z,dark));
        for (const end of [-1,1]) roof.push(box(.079,.067,.2,side*.629,1.517,z+end*1.11,dark));
      }
      if (style === 'sport') for (const side of [-1,1]) {
        for (let k=0;k<3;k++) roof.push(box(.264,.018,.039,side*.4,.869,1.36+k*.103,dark));
        roof.push(box(.044,.075,1.78,side*.941,.296,0,0x101926));
      }
      if (truck) for (const side of [-1,1]) {
        roof.push(box(.022,.538,.04,side*.028,1.14,-2.197,dark),
          box(.035,.508,.036,side*.507,1.14,-2.197,silver));
      }
      // Mount the exterior mirrors to the window bases.
      for (const side of [-1,1]) roof.push(box(.157,.096,.078,side*.873,.925,.86,dark));
      const seat = z + length*(bus ? .34 : .14);
      // Dark sill, ceiling liner and mirror frame the glass from inside.
      const sill = new THREE.PlaneGeometry(1.69,length-.07).rotateX(-Math.PI/2).translate(0,.866,z);
      roof.push(paint(sill,0x1e242d),
        box(1.47,.018,length*taper-.05,0,1.409,z,0x333842),
        box(.032,.074,.032,0,1.377,z+length*taper*.422,dark),
        box(.22,.063,.044,0,1.33,z+length*taper*.422,dark),
        box(.198,.048,.01,0,1.33,z+length*taper*.422-.026,0x8797a7));
      if (!truck && !bus) {
        roof.push(panel(1.43,.287,.24,.06,.963,z-length*.278,0x303848));
        for (const side of [-1,1]) roof.push(
          panel(.235,.14,.125,.05,1.153,z-length*.276,dark).translate(side*.418,0,0));
      }
      for (const side of [-1,1]) {
        if (style === 'taxi') for (let k=0; k<8; k++) {
          roof.push(box(.022,.087,.093,side*.934,.595+(k%2)*.088,(k-3.5)*.097,dark));
        }
        roof.push(box(.047,.049,length-.139,side*.837,.881,z,0x1c2331));
        for (let k=0; k<(bus?5:1); k++) roof.push(box(.12,.6,.09,side*.81,1.12,z+(bus?k*.75-1.5:-.13),dark));
        if (truck) roof.push(box(.04,.09,2.94,side*.921,1.09,-.65,0xe9822b));
        if (bus) roof.push(box(.04,.09,4.24,side*.93,.78,0,0xffbf40));
      }
      if (style === 'police') {
        for (const side of [-1,1]) {
          roof.push(box(.04,.39,1.88,side*.94,.61,-.09,0xeaf1ff),
            box(.045,.095,1.91,side*.96,.55,-.09,0x1354a6));
        }
      }
      if (truck) roof.push(box(1.82,.67,3,0,1.16,-.65,0xdde2e7),box(1.58,.55,.04,0,1.14,-2.16,0x909ca8));
      if (style === 'sport') roof.push(box(1.74,.075,.28,0,.99,-1.93,dark),box(.85,.15,.1,0,.9,-1.93,dark));
      const shell = batch(style+' interior', roof);
      windows.instanceMatrix = shell.instanceMatrix;
      windows.count = shell.count = 0;
      cabins.set(style,{windows,shell,seat});
    }
    c.cabin = cabins.get(style);
    c.slot = c.cabin.shell.count++;
    c.cabin.windows.count++;
  }
  const m = new THREE.Matrix4(), local = new THREE.Matrix4(), color = new THREE.Color();
  const updateInteriors = createCarInteriors(cars, batch, paint, box);
  let blink = 0, flash = 0;
  const sprung = new THREE.Matrix4();
  // Someone came down on it: the body sinks on its springs and rocks back, the wheels stay put.
  function settleSprings(c, dt) {
    for (let t = Math.min(dt, .1); t > 0; t -= .01) {
      const h = Math.min(t, .01);
      c.dipV += (-230*c.dip - 9*c.dipV)*h;
      c.dip += c.dipV*h;
      c.nodV += (-190*c.nod - 8*c.nodV)*h;
      c.nod += c.nodV*h;
    }
    if (Math.abs(c.dip) + Math.abs(c.nod) + .05*(Math.abs(c.dipV) + Math.abs(c.nodV)) < .001) {
      c.jolted = false;
      c.dip = c.nod = 0;
    }
  }
  function update(c,i,ground,dt,time) {
    let base = ground;
    if (c.jolted) {
      settleSprings(c,dt);
      base = sprung.multiplyMatrices(ground,local.makeRotationX(c.nod).setPosition(0,Math.max(-.12,c.dip),0));
    }
    body.setMatrixAt(i,base);
    if (c.tied > 0 && !c.hidden) {
      for (let k = -1; k <= 1; k++) {
        start.set(c.x + .52*k, c.roof.max.y, c.z - .37*k);
        delta.subVectors(c.webAnchor,start);
        scale.set(1,delta.length(),1);
        start.addScaledVector(delta,.5);
        rotation.setFromUnitVectors(up,delta.normalize());
        strands.setMatrixAt(webCount++,m.compose(start,rotation,scale));
      }
    }
    const pitch = c.braking && c.speed > .4 ? .026 : 0;
    c.pitch = THREE.MathUtils.damp(c.pitch || 0,pitch,10,dt);
    const bounce = c.moving ? .012*Math.sin(c.coord*1.4)*Math.min(1,c.speed/6) : 0;
    local.makeRotationX(c.pitch).setPosition(0,bounce,0);
    c.cabin.shell.setMatrixAt(c.slot,m.multiplyMatrices(base,local));
    c.roll = (c.roll || 0) + (c.speed || 0)*dt/(.345*c.size[1]);
    for (let j=0;j<2;j++) {
      local.makeRotationX(c.roll).premultiply(m.makeScale(1,1,c.size[1]/c.size[2]));
      local.setPosition(0,.345,j ? 1.36 : -1.36);
      axles.setMatrixAt(2*i+j,m.multiplyMatrices(ground,local));
    }
    if (c.signal && !c.hidden && time%0.76 < .39) {
      local.makeTranslation(c.signal > 0 ? -1.636 : 0,0,0);
      lights.setMatrixAt(blink++,m.multiplyMatrices(base,local));
    }
    if (c.kind === 'police' && !c.hidden) for (const side of [-1,1]) {
      local.makeTranslation(side*.27,0,0);
      beacon.setMatrixAt(flash,m.multiplyMatrices(base,local));
      beacon.setColorAt(flash++,color.set(side>0 ? 0x207aff : 0xff132a).multiplyScalar((time%.44<.22)===(side>0)?5:.2));
    }
  }
  function flush(view, tier, camera) {
    updateInteriors(view, tier, camera);
    strands.count = webCount;
    webCount = 0;
    lights.count = blink;
    beacon.count = flash;
    blink = flash = 0;
    if (beacon.instanceColor) beacon.instanceColor.needsUpdate = true;
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
  }
  return { body, update, flush };
}

/** A hand or a foot comes down on `car` at (x, z), as hard as `push` (m/s given to the springs). */
export function joltCar(car, x, z, push) {
  const yaw = car.yaw ?? 0, weight = car.kind === 'bus' || car.kind === 'truck' ? .4 : 1;
  const along = (x - car.x)*Math.sin(yaw) + (z - car.z)*Math.cos(yaw);
  if (!car.jolted) car.dip = car.dipV = car.nod = car.nodV = 0;
  car.jolted = true;
  car.dipV -= push*weight;
  car.nodV += THREE.MathUtils.clamp(along,-2,2)*push*.35*weight;
}
