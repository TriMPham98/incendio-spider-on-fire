import { walkers } from './walkers.js';
import * as THREE from 'three';
import { WORLD } from '../config.js';

export function makeSign(scene, { box }, text, x, y, z, angle) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 448;
  const c = canvas.getContext('2d');
  c.fillStyle = '#081a3a';
  c.fillRect(0, 0, 1024, 448);
  c.fillStyle = '#e61937';
  for (let i = -2; i < 13; i++) {
    c.beginPath();
    c.moveTo(i * 100, 0);
    c.lineTo(i * 100 + 80, 0);
    c.lineTo(i * 100 - 120, 448);
    c.lineTo(i * 100 - 200, 448);
    c.fill();
  }
  c.fillStyle = '#081a3a';
  c.fillRect(0, 40, 1024, 368);
  c.textAlign = 'center';
  c.fillStyle = '#ff3940';
  c.font = 'bold 44px sans-serif';
  c.fillText('I N C E N D I O', 512, 127);
  c.fillStyle = '#fff6e2';
  c.font = '900 196px sans-serif';
  c.fillText(text, 512, 330, 920);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(30, 13), new THREE.MeshBasicMaterial({ map }));
  mesh.position.set(x, y, z);
  mesh.rotation.y = angle;
  scene.add(mesh);
  const side = Math.abs(Math.sin(angle)) > 0.5;
  for (const dy of [-7, 7]) box(x, y + dy, z, side ? 0.4 : 31, 0.24, side ? 31 : 0.4, 0xff1733, true);
  return {
    update(t) {
      mesh.material.color.setScalar(1.16 + 0.16 * Math.sin(t * 2 + x + z));
    },
  };
}

export function buildPlaza(scene, { box, solid, geo, beam, collider, pool }, rng) {
  const iron = 0x222b36,
    brass = 0xffbe78;
  const sides = [-1, 1];
  function tree(x, y, z) {
    solid(x, y, z, 0.48, 4, 0.48, 0x574339);
    for(let i=0;i<28;i++){
      const a=i*1.7,r=1.5+Math.sin(i*.92)*.44;
      const leaf=new THREE.IcosahedronGeometry(.94,0).scale(1.12,1.16,1);
      geo(leaf.translate(x+1.36*r*Math.sin(a),y+4.1+(i%5)*.57,z+r*Math.cos(a)), [0x235743,0x35705c,0x173d3c][i%3]);
    }
    for(let i=0;i<24;i++){
      const a=i*.96;
      geo(new THREE.SphereGeometry(.054,4,3).translate(x+.325*Math.sin(a),y+.42+i*.12,z+.325*Math.cos(a)),0xffcc73,true);
    }
    for (const dx of [-1.1, 0, 1.1]) {
      const leaves = new THREE.IcosahedronGeometry(1.9 + rng() * 0.6, 1);
      geo(leaves.translate(x + dx, y + 5.8 - Math.abs(dx), z + rng() - 0.5), dx ? 0x255742 : 0x427960);
    }
  }
  for (const s of sides) {
    for (const z of [-27, -9, 9, 28]) {
      const x = s * 32;
      solid(x, 0.18, z, 8, 0.36, 11, 0xb5ad96);
      box(x, 0.54, z, 7.5, 0.13, 10.5, 0x326044);
      tree(x, 0.67, z);
      for(const sign of [-1,1])for(let k=-4;k<=4;k++){
        geo(new THREE.IcosahedronGeometry(.74,0).scale(.9,.74,1).translate(x+3*sign,1,z+k),k%2?0x2c5a42:0x407557);
        box(x+3*sign,1.47,z+k,.12,.1,.12,k%2?0xffb074:0xfd557b,true);
      }
      solid(x, 0.18, z + 6.5, 4, 0.53, 0.8, 0x925639);
      box(x, 0.7, z + 6.2, 4, 0.59, 0.17, 0x925639);
    }
    // Stone figures on plinths flanking the stairs.
    const x = s * 15;
    solid(x, 0.18, 21, 2.2, 2, 2.2, 0xc2b49e);
    geo(new THREE.CylinderGeometry(0.45, 0.84, 2.5, 9).translate(x, 3.43, 21), 0xede2ce);
    geo(new THREE.SphereGeometry(0.43, 10, 7).translate(x, 5, 21), 0xfff4df);
    for (const d of sides) beam([x, 4.25, 21], [x + d * 0.9, 3.88, 21.6], 0.16, 0xeee1c8);
  }
  // Two-tier fountain with arcing jets.
  for (const [r, y, h, col] of [
    [4, 0.18, 0.65, 0xd3c6b4],
    [3.7, 0.83, 0.07, 0x369abe],
    [0.45, 0.9, 2, 0xcfc6ba],
    [1.6, 2.9, 0.25, 0xfbf3d8],
  ]) {
    geo(new THREE.CylinderGeometry(r, r, h, 36).translate(0, y + h / 2, 31), col);
  }
  collider(0, 0.18, 31, 7, 0.72, 7);
  collider(0, 0.9, 31, 1.5, 2.25, 1.5);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const jet = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 3.15, 31),
      new THREE.Vector3(2 * Math.cos(a), 5, 31 + 2 * Math.sin(a)),
      new THREE.Vector3(3.25 * Math.cos(a), 0.9, 31 + 3.25 * Math.sin(a)),
    );
    geo(new THREE.TubeGeometry(jet, 12, 0.035, 4), 0x74c4ff, true);
  }

  const props = [];
  for (const street of WORLD.streets)
    for (const s of sides) {
      const curb = street + s * 11.5;
      for (let n = -135; n <= 135; n += 15) {
        if (Math.abs(Math.abs(n) - 50) < 14) continue;
        for (const [x, z] of [
          [curb, n],
          [n, curb],
        ]) {
          box(x, 0.16, z, 0.15, 5.8, 0.15, iron);
          geo(new THREE.CylinderGeometry(.2,.38,.76,8).translate(x,.56,z),iron);
          geo(new THREE.CylinderGeometry(.39,.26,.88,6).translate(x,6.28,z),brass,true);
          geo(new THREE.ConeGeometry(.58,.45,6).translate(x,6.93,z),iron);
          for(const y of [1.05,5.79,6.7])box(x,y,z,.52,.095,.52,iron);
          for(const dx of [-.22,.22])box(x+dx,5.83,z+.22,.045,.89,.045,iron);
          const inPlaza=Math.max(Math.abs(x),Math.abs(z))<40;
          pool(x,inPlaza?.194:.174,z,11,11,0xffb057,.22);
          pool(x,6.2,z+.38,3,3,0xffc276,.32,true);
        }
      }
      for (const cross of WORLD.streets)
        for (const dir of sides) {
          const z = cross + dir * 11.5;
          box(curb, 0.18, z, 0.17, 5, 0.17, iron);
          box(curb, 4, z, 0.62, 1.7, 0.62, 0xeba62c);

          for (const [dy, color] of [
            [4.3, 0x39ff92],
            [5.35, 0xff1532],
          ]) {
            box(curb, dy, z, 0.43, 0.27, 0.68, color, true);
          }
          box(curb, 0.18, z + dir * 4, 0.4, 0.94, 0.4, 0xe3162a);
          box(curb, 0.69, z + dir * 4, 0.8, 0.24, 0.24, 0xc31924);
        }
      for (const x of [-105, -27, 27, 105]) props.push([x, curb]);
      // Parked city bus, tinted panoramic windows, blue belt and marker lights.
      const x = street + s * 8,
        z = s * 105;
      solid(x, 0.34, z, 2.5, 2.9, 11, 0xdbe5f6);
      box(x, 1.6, z, 2.54, 1.32, 11.05, 0x172b42);
      box(x, 1.19, z, 2.55, 0.3, 11.06, 0x1851e4);
      for (const d of sides) {
        box(x, 0.04, z + d * 3.6, 2.56, 0.84, 0.9, iron);
        box(x, 2.61, z + d * 5.55, 1.8, 0.18, 0.08, brass, true);
      }
    }

  // Breakable sidewalk crates are cosmetic. They never become stale web anchors.
  const crates = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.1, 1.1, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xab6a38 }),
    props.length,
  );
  const dummy = new THREE.Object3D();
  const broken = new Map();
  scene.add(crates);
  const updateWalkers=walkers(scene);
  function update(t,player,tier){
    updateWalkers(t,tier);
    const pos = player.object.position;
    props.forEach(([x, z], i) => {
      if (player.combat.active && pos.y < 3 && Math.hypot(pos.x - x, pos.z - z) < 3 && !broken.has(i))
        broken.set(i, t);
      const age = t - broken.get(i);
      if (age > 12) broken.delete(i);
      dummy.scale.setScalar(broken.has(i) ? Math.max(0, 1 - age * 4) : 1);
      dummy.position.set(x, 0.73, z);
      dummy.updateMatrix();
      crates.setMatrixAt(i, dummy.matrix);
    });
    dummy.scale.setScalar(1);
    crates.instanceMatrix.needsUpdate = true;
  }
  return { update };
}
