import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { enableReflection } from './reflections.js';

function surface(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

// Project in metres so the courses line up across adjoining walls and towers.
export function limestone(scene, random) {
  const map = surface(512, (c) => {
    c.fillStyle = '#887e78';
    c.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 12; row++)
      for (let i = -1; i < 6; i++) {
        const x = ((i + (row % 2) * 0.5) * 512) / 6,
          y = (row * 512) / 12;
        const tone = 208 + random() * 32;
        const ramp = c.createLinearGradient(x, y, x, y + 43);
        ramp.addColorStop(0, '#fff');
        ramp.addColorStop(0.06, `rgb(${tone},${tone},${tone})`);
        ramp.addColorStop(1, `rgb(${tone - 12},${tone - 12},${tone - 12})`);
        c.fillStyle = ramp;
        c.fillRect(x, y, 84.3, 41.5);
      }
    const img = typeof c.getImageData === 'function' ? c.getImageData(0, 0, 512, 512) : null;
    if (img && img.data) {
      const data = img.data;
      const aDark = 0x15 / 255, invDark = 1 - aDark;
      const aLight = 0x28 / 255, invLight = 1 - aLight;
      for (let i = 0; i < 35000; i++) {
        const px = (random() * 512) | 0;
        const py = (random() * 512) | 0;
        const w = 1 + ((random() * 2) | 0);
        const dark = (i & 1) === 1;
        for (let dy = 0; dy < 2; dy++) {
          const y = py + dy;
          if (y >= 512) break;
          for (let dx = 0; dx < w; dx++) {
            const x = px + dx;
            if (x >= 512) break;
            const o = (y * 512 + x) << 2;
            if (dark) {
              data[o] = (data[o] * invDark + 0x58 * aDark) | 0;
              data[o + 1] = (data[o + 1] * invDark + 0x47 * aDark) | 0;
              data[o + 2] = (data[o + 2] * invDark + 0x35 * aDark) | 0;
            } else {
              data[o] = (data[o] * invLight + 255 * aLight) | 0;
              data[o + 1] = (data[o + 1] * invLight + 255 * aLight) | 0;
              data[o + 2] = (data[o + 2] * invLight + 255 * aLight) | 0;
            }
          }
        }
      }
      c.putImageData(img, 0, 0);
    } else {
      for (let i = 0; i < 35000; i++) {
        c.fillStyle = i % 2 ? '#58473515' : '#ffffff28';
        c.fillRect(random() * 512, random() * 512, 1 + random() * 2, 1.5);
      }
    }
  });
  const pieces = [];
  function stone(x, y, z, w, h, d, color) {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
    const { position: p, normal: n, uv } = g.attributes;
    const tint = new THREE.Color(color);
    const colors = [];
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, (n.getX(i) ? p.getZ(i) : p.getX(i)) / 6, (n.getY(i) ? p.getZ(i) : p.getY(i)) / 6);
      const shade = p.getY(i) < 2 ? 0.62 : 1;
      colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    pieces.push(g);
  }
  function finish() {
    const mesh = enableReflection(new THREE.Mesh(
      mergeGeometries(pieces),
      new THREE.MeshStandardMaterial({
        map,
        vertexColors: true,
        roughness: 0.85,
        envMapIntensity: 0.35,
      }),
    ));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return { stone, finish };
}

// A repeating quatrefoil panel. Tint each window individually within a single batch.
export function stainedGlass(scene) {
  const map = surface(256, (c) => {
    c.fillStyle = '#101631';
    c.fillRect(0, 0, 256, 256);
    c.translate(128, 128);
    c.strokeStyle = '#201326';
    c.lineWidth = 5;
    for (let i = 0; i < 8; i++) {
      c.rotate(Math.PI / 4);
      c.beginPath();
      c.moveTo(0, -24);
      c.bezierCurveTo(-55, -69, -19, -93, 0, -114);
      c.bezierCurveTo(19, -93, 55, -69, 0, -24);
      c.fillStyle = i % 2 ? '#ffaf42' : '#fff7cd';
      c.fill();
      c.stroke();
      c.beginPath();
      c.arc(0, -73, 9, 0, Math.PI * 2);
      c.fillStyle = '#b82139';
      c.fill();
    }
    for (const r of [26, 114, 121]) {
      c.beginPath();
      c.arc(0, 0, r, 0, 2 * Math.PI);
      c.strokeStyle = '#ffc764';
      c.lineWidth = 4;
      c.stroke();
    }
    for (const x of [-106, 106])
      for (const y of [-106, 106]) {
        c.beginPath();
        c.arc(x, y, 18, 0, 2 * Math.PI);
        c.fillStyle = '#599aff';
        c.fill();
      }
  });
  const panes = [];
  function pane(g, w, tint) {
    const { position, uv } = g.attributes;
    const colors = [];
    const tone = new THREE.Color(tint).lerp(new THREE.Color(0xffffff), 0.28);
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, position.getX(i) / w + 0.5, position.getY(i) / w);
      colors.push(tone.r, tone.g, tone.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    panes.push(g);
    return g;
  }
  function finish() {
    const mesh = enableReflection(new THREE.Mesh(
      mergeGeometries(panes),
      new THREE.MeshBasicMaterial({
        map,
        vertexColors: true,
        color: new THREE.Color(2.2, 1.95, 1.8),
      }),
    ));
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return { pane, finish };
}

// Soft light spill for the lamps, portal and windows without adding per-pixel lights.
export function lightPools(scene) {
  const map = surface(128, (c) => {
    const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, '#fff');
    gradient.addColorStop(0.4, '#ffffff55');
    gradient.addColorStop(1, '#ffffff00');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 128, 128);
  });
  const pieces = [];
  function pool(x, y, z, w, d, color, power, vertical = false) {
    const g = new THREE.PlaneGeometry(w, d);
    if (!vertical) g.rotateX(-Math.PI / 2);
    g.translate(x, y, z);
    const tint = new THREE.Color(color).multiplyScalar(power);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array(4).fill(tint.toArray()).flat(), 3));
    pieces.push(g);
  }
  function finish() {
    const mat = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      depthWrite: false,
      fog: false,
    });
    const mesh = enableReflection(new THREE.Mesh(mergeGeometries(pieces), mat));
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return { pool, finish };
}
