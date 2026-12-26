// Shallow river, pond and mud puddles (visual surfaces; the terrain under them is the physics).
import * as THREE from 'three';
import { riverX, POND, MUD, WATER_LEVEL, HALF } from './terrain.js';

const timeU = { value: 0 };

function waterMaterial() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(200,235,255,0.55)'; g.lineWidth = 1.5;
  for (let i = 0; i < 24; i++) {
    g.beginPath();
    const y = Math.random() * 128, x = Math.random() * 128;
    g.ellipse(x, y, 10 + Math.random() * 18, 2 + Math.random() * 3, 0, 0, Math.PI * 2); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    color: '#38b6ea', map: tex, transparent: true, opacity: 0.8, roughness: 0.12, metalness: 0.15, depthWrite: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv += vec2(uTime * 0.02, uTime * 0.013);\n#endif')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += sin(position.x * 0.3 + uTime * 1.2) * 0.04 + cos(position.z * 0.25 + uTime) * 0.04;');
  };
  return mat;
}

export function buildWater(scene) {
  const mat = waterMaterial();
  // river ribbon
  const segs = 120, half = 24;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const z = -HALF + (i / segs) * HALF * 2;
    const x = riverX(z);
    pos.push(x - half, WATER_LEVEL, z, x + half, WATER_LEVEL, z);
    uv.push(0, z / 20, 2.5, z / 20);
    if (i < segs) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  rg.setIndex(idx);
  rg.computeVertexNormals();
  const river = new THREE.Mesh(rg, mat);
  river.renderOrder = 2;
  scene.add(river);

  const pg = new THREE.CircleGeometry(POND.r + 10, 40);
  pg.rotateX(-Math.PI / 2);
  const pond = new THREE.Mesh(pg, mat);
  pond.position.set(POND.x, WATER_LEVEL, POND.z);
  pond.renderOrder = 2;
  scene.add(pond);

  // lily pads in the pond
  const padGeo = new THREE.CircleGeometry(1.1, 10, 0.3, Math.PI * 1.8);
  padGeo.rotateX(-Math.PI / 2);
  const padMat = new THREE.MeshLambertMaterial({ color: '#5fbf4a' });
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4, d = 6 + (i * 7) % (POND.r - 6);
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(POND.x + Math.cos(a) * d, WATER_LEVEL + 0.05, POND.z + Math.sin(a) * d);
    pad.rotation.y = a;
    scene.add(pad);
  }

  // mud: glossy brown surface just above the dip so wheels "sink in"
  const mudMat = new THREE.MeshStandardMaterial({ color: '#5a3b22', roughness: 0.35, metalness: 0.05 });
  mudMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += sin(position.x * 1.3 + uTime * 0.6) * 0.03;');
  };
  MUD.forEach((m) => {
    const g = new THREE.CircleGeometry(m.r + 1.5, 32, 0, Math.PI * 2);
    const p = g.attributes.position;
    for (let i = 1; i < p.count; i++) {
      const a = Math.atan2(p.getY(i), p.getX(i));
      const k = 1 + Math.sin(a * 5 + m.x) * 0.07 + Math.sin(a * 3 + m.z) * 0.05;
      p.setXY(i, p.getX(i) * k, p.getY(i) * k);
    }
    const mud = new THREE.Mesh(g, mudMat);
    mud.rotation.x = -Math.PI / 2;
    mud.position.set(m.x, -0.32, m.z);
    mud.receiveShadow = true;
    scene.add(mud);
  });

  return { update(t) { timeU.value = t; } };
}
