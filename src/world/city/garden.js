import * as THREE from 'three';

// A spray of leaves and twigs, shared by all eight trees. Cutout leaves
// write depth, so the canopy can overlap itself without transparency sorting.
function branchMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  // Independent local sequence so generating foliage can't change the city layout.
  let seed = 583;
  function sample() {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  }
  function spray(x, y, angle, length, depth) {
    const endX = x + Math.sin(angle) * length;
    const endY = y - Math.cos(angle) * length;
    ctx.strokeStyle = '#705b46';
    ctx.lineWidth = depth + 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    if (depth) {
      for (const side of [-1, 0, 1]) {
        spray(endX, endY, angle + side * (0.58 + sample() * 0.42), length * 0.75, depth - 1);
      }
    } else {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = ['#698049', '#a9ba6c', '#648e64', '#b8c87a'][i % 4];
        ctx.beginPath();
        ctx.ellipse(
          endX + sample() * 31 - 15,
          endY + sample() * 31 - 15,
          4 + sample() * 3,
          8 + sample() * 5,
          angle + sample() * 3,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
  }
  spray(128, 256, 0, 69, 3);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function garden(scene, { geo, collider }) {
  const sprays = [];
  const lawns = [];
  const lawn = document.createElement('canvas');
  lawn.width = lawn.height = 512;
  const c = lawn.getContext('2d');
  c.fillStyle = '#496539';
  c.fillRect(0, 0, 512, 512);
  let seed = 217;
  for (let i = 0; i < 38000; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    c.fillStyle = ['#273a28', '#608344', '#34492c', '#76954d'][seed >>> 30];
    c.fillRect((seed >>> 6) % 512, (seed >>> 16) % 512, 1.5, 2 + (seed % 5));
  }
  const shade = c.createRadialGradient(256, 256, 8, 256, 256, 205);
  shade.addColorStop(0, '#0a100bdf');
  shade.addColorStop(1, '#121b0d00');
  c.fillStyle = shade;
  c.fillRect(0, 0, 512, 512);
  const up = new THREE.Vector3(0, 1, 0);
  function limb(start, end, base, tip) {
    const direction = end.clone().sub(start);
    const g = new THREE.CylinderGeometry(tip, base, direction.length(), 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction.normalize()));
    geo(g.translate(...start.clone().lerp(end, 0.5).toArray()), 0x604636);
  }

  function tree(x, y, z, rng) {
    lawns.push([x, y, z]);
    const root = new THREE.Vector3(x, y, z);
    const fork = root.clone().add(new THREE.Vector3(0, 3.05, 0));
    collider(x, y, z, 0.48, 4, 0.48);
    limb(root, fork, 0.32, 0.19);
    // Three ranks of limbs. Each rank has an independent angle and reach.
    for (let level = 0; level < 3; level++) {
      const rotation = rng() * Math.PI * 2;
      const reach = 1.75 + 0.46 * rng() - 0.44 * level;
      const height = 1.15 + level * 1.02;
      for (let i = 0; i < 6; i++) {
        const angle = rotation + (i * Math.PI) / 3;
        const end = fork
          .clone()
          .add(
            new THREE.Vector3(reach * Math.sin(angle), height + 0.29 * Math.sin(4 * angle), reach * Math.cos(angle)),
          );
        limb(fork, end, 0.126, 0.042);
        for (let j = 0; j < 10; j++) {
          const azimuth = angle + j * 2.4;
          const tilt = 0.33 + (j % 5) * 0.37;
          const part = new THREE.Object3D();
          part.position.copy(end);
          part.rotation.set(tilt, azimuth, Math.sin(j) * 0.4, 'YXZ');
          part.rotateY(j * 1.53);
          part.scale.setScalar(1.28 + 0.27 * Math.sin(azimuth * 7));
          part.updateMatrix();
          sprays.push({
            matrix: part.matrix,
            color: new THREE.Color().setHSL(
              0.29 + 0.045 * Math.cos(angle + j),
              0.41,
              0.34 + 0.085 * level + 0.13 * Math.cos(azimuth),
            ),
          });
        }
      }
    }
    for (let i = 0; i < 24; i++) {
      const a = i * 0.96,
        radius = 0.34 - i * 0.0048;
      geo(
        new THREE.SphereGeometry(0.05, 5, 4).translate(
          x + radius * Math.sin(a),
          y + 0.25 + i * 0.115,
          z + radius * Math.cos(a),
        ),
        0xffc96c,
        true,
      );
    }
  }

  function shrub(x, z) {
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + z;
      const part = new THREE.Object3D();
      part.position.set(x + 0.21 * Math.cos(a), 0.65, z + 0.22 * Math.sin(a));
      part.rotation.set(0.26 + (i % 3) * 0.32, a, i * 0.12, 'YXZ');
      part.scale.setScalar(0.5 + 0.11 * Math.cos(a * 4));
      part.updateMatrix();
      sprays.push({ matrix: part.matrix, color: new THREE.Color(i % 2 ? 0x83a573 : 0x5e864e) });
    }
    for (let i = 0; i < 5; i++) {
      const a = x + z + 2.4 * i;
      const bloom = new THREE.Vector3(
        x + 0.33 * Math.cos(a),
        1.25 + 0.17 * Math.sin(i * 7 + z),
        z + 0.38 * Math.sin(a),
      );
      // A low-poly cupped flower with five petals sharing a golden center.
      const flower = new THREE.CircleGeometry(0.088, 10);
      const points = flower.attributes.position;
      for (let j = 1; j < points.count; j++) {
        const inset = j % 2 === 0 ? 0.52 : 1;
        points.setXYZ(j, points.getX(j) * inset, points.getY(j) * inset, 0.04 * inset);
      }
      flower.computeVertexNormals();
      flower
        .rotateX(-0.96)
        .rotateY(a)
        .translate(...bloom.toArray());
      geo(flower, i % 2 ? 0xfd946b : 0xffe0b4);
      geo(new THREE.OctahedronGeometry(0.029, 0).translate(...bloom.toArray()), 0xe6b751);
    }
  }
  function finish() {
    const map = new THREE.CanvasTexture(lawn);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const grass = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(7.5, 10.5).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map }),
      lawns.length,
    );
    lawns.forEach(([x, y, z], i) => grass.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y + 0.008, z)));
    grass.receiveShadow = true;
    grass.matrixAutoUpdate = false;
    grass.updateMatrix();
    scene.add(grass);
    const geometry = new THREE.PlaneGeometry(1.65, 1.65).translate(0, 0.825, 0);
    const material = new THREE.MeshLambertMaterial({ map: branchMap(), side: THREE.DoubleSide, alphaTest: 0.34 });
    const leaves = new THREE.InstancedMesh(geometry, material, sprays.length);
    // Interleave trees and branches so the low tier can trim the same fraction of each tree.
    let index = 0;
    for (let j = 0; j < 10; j++) {
      for (let k = j; k < sprays.length; k += 10) {
        leaves.setMatrixAt(index, sprays[k].matrix);
        leaves.setColorAt(index++, sprays[k].color);
      }
    }
    leaves.castShadow = leaves.receiveShadow = true;
    leaves.computeBoundingSphere();
    leaves.matrixAutoUpdate = false;
    leaves.updateMatrix();
    scene.add(leaves);
    return (tier) => {
      leaves.count = sprays.length * (tier === 3 ? 0.6 : 1);
      leaves.castShadow = tier < 2;
    };
  }
  return { tree, shrub, finish };
}
