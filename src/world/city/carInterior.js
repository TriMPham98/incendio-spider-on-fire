import * as THREE from 'three';

// Cabin coordinates are relative to the front seat. All parts are merged at
// startup. Only the instance lists change when the camera moves.
export function createCarInteriors(cars, batch, paint, box) {
  const charcoal = 0x202631, hide = 0x323947, seam = 0x687583, black = 0x111620;
  const skin = 0xb77b59, hair = 0x211b1c, jacket = 0x374960;
  const cabin = [], driver = [], distant = [];
  const matte = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .84, metalness: 0, envMapIntensity: .38,
  });

  function oval(x,y,z,rx,ry,rz,color,segments=10) {
    const g = new THREE.SphereGeometry(1,segments,Math.max(4,segments/2));
    return paint(g.scale(rx,ry,rz).translate(x,y,z),color);
  }

  // Elliptic sections with independent depth and setback for shoulders, jaw and crown.
  function loft(x, sections, color, sides=12) {
    const positions = [], index = [];
    for (const [y,w,d,z] of sections) {
      const n = positions.length/3;
      for (let i=0; i<sides; i++) {
        const a = i*2*Math.PI/sides;
        positions.push(x+w*Math.sin(a), y, z+d*Math.cos(a));
        if (n) {
          const a = n+i, b = n+(i+1)%sides;
          index.push(a-sides,b-sides,a, b-sides,b,a);
        }
      }
    }
    const end = positions.length/3-sides;
    for (let i=1; i<sides-1; i++) index.push(0,i+1,i, end,end+i,end+i+1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(positions.length/3*2),2));
    g.setIndex(index);
    g.computeVertexNormals();
    return paint(g,color);
  }

  function link(a,b,r1,r2,color,sides=8) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const dir = end.clone().sub(start);
    const g = new THREE.CylinderGeometry(r2,r1,dir.length(),sides,1,true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()));
    const mid = start.lerp(end,.5);
    return paint(g.translate(mid.x,mid.y,mid.z),color);
  }

  // Recessed instrument binnacle, center display, vents and brushed trim.
  cabin.push(box(1.49,.134,.186,0,.911,.418,charcoal),
    box(1.46,.011,.018,0,.946,.318,seam),
    oval(.39,.959,.382,.211,.078,.121,black),
    box(.23,.134,.03,0,.976,.311,black),
    box(.194,.098,.012,0,.976,.294,0x173449),
    box(.154,.008,.006,0,.997,.285,0x76c5da),
    box(.083,.007,.006,-.035,.966,.285,0x4a8bad),
    box(.178,.083,.46,0,.876,.071,charcoal),
    oval(0,.932,.142,.029,.046,.032,black));
  for (const x of [-.613,-.185,.185,.613]) {
    cabin.push(box(.097,.049,.024,x,.922,.316,black));
    for (const y of [.913,.931]) cabin.push(box(.088,.004,.01,x,y,.302,seam));
  }
  const rim = new THREE.TorusGeometry(.146,.014,6,24).rotateX(-.44).translate(.39,1.005,.272);
  cabin.push(paint(rim,black), oval(.39,1.005,.272,.065,.053,.031,charcoal),
    link([.39,.88,.331],[.39,1.005,.272],.013,.022,seam),
    link([.39,1.005,.272],[.39,.945,.416],.034,.046,black));
  for (const side of [-1,1]) {
    const x = side*.39;
    cabin.push(link([.39,1.005,.272],[.39+side*.143,1.016,.268],.023,.013,charcoal));
    // Raked seatbacks and softer bolsters around a recessed fabric insert.
    cabin.push(loft(x,[[.81,.225,.087,-.138],[1.035,.232,.078,-.18],
      [1.125,.206,.069,-.202],[1.166,.155,.051,-.215]],charcoal),
      loft(x,[[.83,.144,.033,-.067],[1.072,.142,.028,-.122],[1.126,.119,.019,-.145]],hide),
      loft(x,[[1.191,.086,.043,-.209],[1.216,.118,.064,-.211],
        [1.304,.115,.063,-.223],[1.335,.087,.045,-.23],[1.34,.057,.037,-.23]],hide));
    for (const sign of [-1,1]) {
      const edge = x + sign*.165;
      cabin.push(link([edge,.823,-.087],[edge,1.119,-.165],.049,.036,hide),
        link([edge,.848,-.035],[edge,1.108,-.126],.003,.003,seam,5),
        link([x+sign*.062,1.14,-.216],[x+sign*.062,1.217,-.216],.007,.007,seam,6));
    }
    distant.push(box(.42,.333,.15,x,.99,-.17,charcoal),
      box(.218,.157,.103,x,1.246,-.219,hide));
  }
  distant.push(box(1.48,.131,.185,0,.907,.414,charcoal));

  // Shoulder line, neck, sculpted face, hair and small profile details.
  const x = .39;
  driver.push(loft(x,[[.81,.164,.107,.01],[.96,.18,.116,-.003],
    [1.04,.206,.104,-.018],[1.091,.16,.086,-.028],[1.124,.068,.066,-.019]],jacket),
    link([x,1.084,-.018],[x,1.193,.008],.056,.049,skin),
    loft(x,[[1.088,.099,.078,-.016],[1.137,.077,.064,-.024]],0x243244),
    loft(x,[[1.135,.032,.047,.049],[1.152,.058,.074,.028],[1.193,.078,.089,.016],
      [1.236,.085,.098,.009],[1.282,.084,.096,.003],[1.326,.065,.077,-.005],
      [1.339,.038,.054,-.009]],skin,16),
    loft(x,[[1.18,.057,.046,-.057],[1.239,.089,.071,-.038],
      [1.283,.093,.104,-.003],[1.317,.084,.101,-.005],[1.349,.059,.076,-.012],
      [1.358,.025,.04,-.017]],hair,16),
    loft(x,[[1.193,.012,.008,.108],[1.201,.016,.017,.112],
      [1.212,.011,.013,.109],[1.238,.008,.008,.103]],skin,8),
    oval(x,1.177,.102,.022,.003,.004,0x683e36,8));

  // A single flat strap conforms to the outboard shoulder and crosses the chest.
  const belt = new THREE.PlaneGeometry(.047,1,1,5);
  const path = [[.564,1.075,-.132],[.527,1.102,-.018],[.482,1.083,.067],
    [.394,1.004,.119],[.309,.917,.121],[.215,.832,.073]];
  path.forEach(([x,y,z],i) => {
    const skew = Math.min(1,i/2);
    const dx = .023-.006*skew, dy = -.017*skew;
    belt.attributes.position.setXYZ(i*2,x-dx,y-dy,z);
    belt.attributes.position.setXYZ(i*2+1,x+dx,y+dy,z);
  });
  belt.computeVertexNormals();
  driver.push(paint(belt,black));
  for (const s of [-1,1]) {
    const shoulder = [x+s*.175,1.035,-.017], elbow = [x+s*.206,.911,.102];
    const grip = [x+s*.135,1.052,.25];
    driver.push(oval(x+s*.081,1.214,.001,.014,.029,.018,skin,8),
      oval(x+s*.034,1.228,.099,.015,.005,.004,0xc6a18b,8),
      oval(x+s*.033,1.228,.103,.005,.005,.003,hair,8),
      link([x+s*.017,1.242,.108],[x+s*.057,1.245,.087],.005,.004,hair,5),
      oval(...shoulder,.062,.064,.072,jacket),
      link(shoulder,elbow,.067,.049,jacket),
      oval(...elbow,.05,.049,.05,jacket,8),
      link(elbow,grip,.048,.029,jacket),
      oval(...grip,.03,.035,.035,skin),
      oval(x+s*.108,1.039,.242,.015,.022,.025,skin,8));
    for (let k=0; k<4; k++) {
      driver.push(oval(x+s*(.137-.004*k),1.027+k*.015,.269-k*.004,.023,.008,.016,skin,8));
    }
  }

  // Bake gentle occlusion into the upholstery. No per-car lights or shadow maps.
  for (const piece of [...cabin,...driver,...distant]) {
    const { position, color, normal } = piece.attributes;
    for (let i=0; i<position.count; i++) {
      const sky = THREE.MathUtils.smoothstep(position.getY(i),.82,1.21);
      const shade = (.57+.43*sky) * (.91+.09*normal.getY(i));
      color.setXYZ(i,color.getX(i)*shade,color.getY(i)*shade,color.getZ(i)*shade);
    }
  }

  const seats = batch('Close cabins', cabin, matte);
  const people = batch('Close drivers', driver, matte);
  const simple = batch('Distant cabins', distant, matte);
  const silhouettes = batch('Distant drivers', [
    box(.346,.26,.2,x,.969,0,jacket), oval(x,1.242,0,.088,.118,.098,0x694938,6),
  ],matte);
  const m = new THREE.Matrix4(), local = new THREE.Matrix4();
  const tint = [0xfff4e8,0xd4c0b0,0xb48978,0xf0d9be].map(c => new THREE.Color(c));
  const clip = new THREE.Matrix4(), frustum = new THREE.Frustum(), bounds = new THREE.Sphere();
  function flush(view, tier, camera) {
    if (camera) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    }
    seats.count = people.count = simple.count = silhouettes.count = 0;
    const radius = [24,19,14,10][tier] ?? 14;
    for (let i=0; i<cars.length; i++) {
      const c = cars[i];
      if (c.hidden) continue;
      c.cabin.shell.getMatrixAt(c.slot,m);
      const e = m.elements;
      if (camera) {
        bounds.center.set(e[12],e[13]+1.15*c.size[1],e[14]);
        bounds.radius = 2.42*c.size[2];
        if (!frustum.intersectsSphere(bounds)) continue;
      }
      const dx = e[12]-view.x, dy = e[13]+1-view.y, dz = e[14]-view.z;
      const range = radius + (c.closeCabin ? 2 : 0);
      c.closeCabin = dx*dx+dy*dy+dz*dz < range*range;
      // Keep people human-sized even inside the taller commercial vehicles.
      const sy = Math.min(1.05,1/c.size[1]);
      local.makeScale(1,sy,1/c.size[2]).setPosition(0,.85*(1-sy),c.cabin.seat);
      m.multiply(local);
      const furniture = c.closeCabin ? seats : simple;
      furniture.setMatrixAt(furniture.count++,m);
      if (!c.moving) continue;
      const occupants = c.closeCabin ? people : silhouettes;
      occupants.setColorAt(occupants.count,tint[i%tint.length]);
      occupants.setMatrixAt(occupants.count++,m);
    }
    if (people.instanceColor) people.instanceColor.needsUpdate = true;
    if (silhouettes.instanceColor) silhouettes.instanceColor.needsUpdate = true;
  }
  return flush;
}
