// Instanced trees, rocks, bushes, grass and flowers.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sampleHeight, HALF, MOUNTAIN } from './terrain.js';
import { isClear } from './layout.js';
import { mulberry32 } from '../noise.js';
import { GROUP } from '../physics.js';
import { rockTexture } from '../textures.js';

const windUniform = { value: 0 };

function addWind(material, strength = 0.12) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 ip = instanceMatrix[3].xz;
        #else
          vec2 ip = vec2(0.0);
        #endif
        float sway = sin(uTime * 1.6 + ip.x * 0.15 + ip.y * 0.11) * ${strength.toFixed(3)} * max(position.y, 0.0);
        transformed.x += sway; transformed.z += sway * 0.6;`);
  };
}

function jitterGeometry(geo, amount, rnd) {
  const p = geo.attributes.position;
  const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!map.has(key)) map.set(key, [(rnd() - 0.5) * amount, (rnd() - 0.5) * amount, (rnd() - 0.5) * amount]);
    const j = map.get(key);
    p.setXYZ(i, p.getX(i) + j[0], p.getY(i) + j[1], p.getZ(i) + j[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

function scatter(count, rnd, test, maxTries = 30) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    for (let t = 0; t < maxTries; t++) {
      const x = (rnd() * 2 - 1) * (HALF - 30), z = (rnd() * 2 - 1) * (HALF - 30);
      if (test(x, z)) { pts.push({ x, z }); break; }
    }
  }
  return pts;
}

export function buildNature(scene, world, quality) {
  const rnd = mulberry32(1234);
  const shadows = quality !== 'low';
  const counts = {
    low: { trees: 170, rocks: 90, grass: 1800, flowers: 500, bushes: 120 },
    medium: { trees: 280, rocks: 140, grass: 6000, flowers: 1200, bushes: 220 },
    high: { trees: 420, rocks: 200, grass: 14000, flowers: 2400, bushes: 340 },
  }[quality];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();

  // ---------- trees
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.2, 7);
  trunkGeo.translate(0, 1.6, 0);
  const roundParts = [];
  [[0, 4.6, 0, 2.2], [1.1, 4.0, 0.4, 1.6], [-1.0, 4.2, -0.5, 1.7], [0.2, 5.7, -0.2, 1.5]].forEach(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.translate(x, y, z);
    roundParts.push(g);
  });
  const roundGeo = jitterGeometry(mergeGeometries(roundParts), 0.35, rnd);
  const pineParts = [];
  [[3.2, 2.6, 3.0], [2.5, 2.4, 4.6], [1.7, 2.2, 6.0], [0.9, 1.8, 7.2]].forEach(([r, h, y]) => {
    const g = new THREE.ConeGeometry(r, h, 8);
    g.translate(0, y, 0);
    pineParts.push(g);
  });
  const pineGeo = mergeGeometries(pineParts);
  pineGeo.computeVertexNormals();

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#8a5a32', roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true });
  const pineMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true });
  addWind(leafMat, 0.025);
  addWind(pineMat, 0.02);

  const treePts = scatter(counts.trees, rnd, (x, z) => {
    if (!isClear(x, z, 2)) return false;
    const h = sampleHeight(x, z);
    if (h > 48 || h < 0.2) return false;
    // a little clustering using a cheap pattern
    return Math.sin(x * 0.03) * Math.cos(z * 0.027) > -0.35 || rnd() < 0.3;
  });
  const n = treePts.length;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, n);
  const rounds = new THREE.InstancedMesh(roundGeo, leafMat, n);
  const pines = new THREE.InstancedMesh(pineGeo, pineMat, n);
  let nr = 0, np = 0;
  const leafCols = ['#4caf50', '#66bb6a', '#7cc94f', '#3f9e4d', '#9ccc65', '#8bc34a'];
  const pineCols = ['#2e7d4f', '#327f3e', '#3b8f55', '#2f6e45'];
  treePts.forEach((t, i) => {
    const sc = 0.8 + rnd() * 0.9;
    const y = sampleHeight(t.x, t.z) - 0.2;
    q.setFromAxisAngle(up, rnd() * Math.PI * 2);
    s.set(sc, sc * (0.9 + rnd() * 0.25), sc);
    m4.compose(p.set(t.x, y, t.z), q, s);
    trunks.setMatrixAt(i, m4);
    const isPine = sampleHeight(t.x, t.z) > 14 || rnd() < 0.35;
    if (isPine) {
      pines.setMatrixAt(np, m4); pines.setColorAt(np, col.set(pineCols[np % pineCols.length])); np++;
    } else {
      rounds.setMatrixAt(nr, m4); rounds.setColorAt(nr, col.set(leafCols[nr % leafCols.length]).offsetHSL(0, 0, (rnd() - 0.5) * 0.06)); nr++;
    }
    const b = new CANNON.Body({ mass: 0, material: world.mats.ground });
    b.addShape(new CANNON.Cylinder(0.45 * sc, 0.55 * sc, 6 * sc, 6));
    b.position.set(t.x, y + 3 * sc, t.z);
    b.collisionFilterGroup = GROUP.STATIC;
    world.addBody(b);
  });
  rounds.count = nr; pines.count = np;
  [trunks, rounds, pines].forEach((im) => { im.castShadow = shadows; im.receiveShadow = shadows; scene.add(im); });

  // ---------- rocks
  const rockMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: rockTexture(), roughness: 1, flatShading: true });
  const rockGeos = [0, 1, 2].map(() => jitterGeometry(new THREE.IcosahedronGeometry(1, 0), 0.5, rnd));
  const rockPts = scatter(counts.rocks, rnd, (x, z) => isClear(x, z, 1));
  // add rocks around the mountain as well
  for (let i = 0; i < 30; i++) {
    const a = rnd() * Math.PI * 2, d = 20 + rnd() * 80;
    const x = MOUNTAIN.x + Math.cos(a) * d, z = MOUNTAIN.z + Math.sin(a) * d;
    if (isClear(x, z, 0)) rockPts.push({ x, z });
  }
  const rockInst = rockGeos.map((g) => new THREE.InstancedMesh(g, rockMat, rockPts.length));
  const rc = [0, 0, 0];
  const rockCols = ['#a8a39a', '#b8b2a6', '#958f86', '#c2b9a8'];
  rockPts.forEach((r0, i) => {
    const big = rnd() < 0.3;
    const sc = big ? 2.2 + rnd() * 2.6 : 0.5 + rnd() * 1.1;
    const y = sampleHeight(r0.x, r0.z);
    q.setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd()));
    s.set(sc * (1 + rnd() * 0.4), sc * (0.6 + rnd() * 0.4), sc * (1 + rnd() * 0.3));
    m4.compose(p.set(r0.x, y + sc * 0.2, r0.z), q, s);
    const k = i % 3;
    rockInst[k].setMatrixAt(rc[k], m4);
    rockInst[k].setColorAt(rc[k], col.set(rockCols[i % 4]));
    rc[k]++;
    if (big) {
      const b = new CANNON.Body({ mass: 0, material: world.mats.ground });
      b.addShape(new CANNON.Sphere(sc * 0.85));
      b.position.set(r0.x, y, r0.z);
      b.collisionFilterGroup = GROUP.STATIC;
      world.addBody(b);
    }
  });
  rockInst.forEach((im, k) => { im.count = rc[k]; im.castShadow = shadows; im.receiveShadow = shadows; scene.add(im); });

  // ---------- bushes (no collision, soft scenery)
  const bushGeo = jitterGeometry(mergeGeometries([
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.IcosahedronGeometry(0.75, 1).translate(0.8, -0.1, 0.2),
    new THREE.IcosahedronGeometry(0.7, 1).translate(-0.7, -0.15, -0.3),
  ]), 0.2, rnd);
  const bushMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true });
  const bushPts = scatter(counts.bushes, rnd, (x, z) => isClear(x, z, -4) && sampleHeight(x, z) < 40 && sampleHeight(x, z) > 0);
  const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushPts.length);
  bushPts.forEach((b0, i) => {
    const sc = 0.8 + rnd() * 1.2;
    m4.compose(p.set(b0.x, sampleHeight(b0.x, b0.z) + 0.4 * sc, b0.z), q.setFromAxisAngle(up, rnd() * 6), s.set(sc, sc * 0.8, sc));
    bushes.setMatrixAt(i, m4);
    bushes.setColorAt(i, col.set(['#5cb85c', '#6fcf4f', '#4a9e48', '#8fd16a'][i % 4]));
  });
  bushes.castShadow = shadows; bushes.receiveShadow = shadows;
  scene.add(bushes);

  // ---------- grass tufts (wind sway)
  const blade = [];
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + rnd();
    const lean = 0.25 + rnd() * 0.2;
    const w = 0.09, h = 0.7 + rnd() * 0.5;
    const cx = Math.cos(a), cz = Math.sin(a);
    blade.push(
      -w * cz, 0, w * cx,
      w * cz, 0, -w * cx,
      cx * lean, h, cz * lean,
    );
  }
  const grassGeo = new THREE.BufferGeometry();
  grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(blade, 3));
  const gcol = [];
  for (let i = 0; i < blade.length / 3; i++) {
    const top = i % 3 === 2;
    gcol.push(...(top ? [0.75, 0.95, 0.45] : [0.25, 0.55, 0.2]));
  }
  grassGeo.setAttribute('color', new THREE.Float32BufferAttribute(gcol, 3));
  grassGeo.computeVertexNormals();
  const nrm = grassGeo.attributes.normal;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  const grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addWind(grassMat, 0.18);
  const grassPts = [];
  for (let i = 0; i < counts.grass * 3 && grassPts.length < counts.grass; i++) {
    // denser near the playable middle
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 250;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (!isClear(x, z, -6)) continue;
    const h = sampleHeight(x, z);
    if (h < 0.1 || h > 30) continue;
    grassPts.push({ x, z, h });
  }
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, grassPts.length);
  grassPts.forEach((g, i) => {
    const sc = 0.7 + rnd() * 0.9;
    m4.compose(p.set(g.x, g.h - 0.05, g.z), q.setFromAxisAngle(up, rnd() * 6), s.set(sc, sc, sc));
    grass.setMatrixAt(i, m4);
  });
  grass.receiveShadow = shadows;
  scene.add(grass);

  // ---------- flowers
  const flowerGeo = new THREE.IcosahedronGeometry(0.22, 0);
  flowerGeo.translate(0, 0.55, 0);
  const flowerMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  addWind(flowerMat, 0.12);
  const flowerPts = [];
  for (let i = 0; i < counts.flowers * 3 && flowerPts.length < counts.flowers; i++) {
    const a = rnd() * Math.PI * 2, d = 110 + rnd() * 160;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (!isClear(x, z, -6)) continue;
    const h = sampleHeight(x, z);
    if (h < 0.2 || h > 25) continue;
    flowerPts.push({ x, z, h });
  }
  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerPts.length);
  const fcols = ['#ffffff', '#ffd23f', '#ff6b81', '#c56cf0', '#70a1ff', '#ff9f43'];
  flowerPts.forEach((f, i) => {
    m4.compose(p.set(f.x, f.h, f.z), q.identity(), s.set(1, 1, 1));
    flowers.setMatrixAt(i, m4);
    flowers.setColorAt(i, col.set(fcols[Math.floor(rnd() * fcols.length)]));
  });
  scene.add(flowers);

  return {
    update(t) { windUniform.value = t; },
  };
}
