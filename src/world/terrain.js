// Procedural heightmap terrain: flat central arena, rolling hills, a mountain
// with a spiral trail, a shallow river, a pond, mud pits and a ring of mountains.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { makeNoise2D, smoothstep, lerp, clamp } from '../noise.js';
import { groundDetail } from '../textures.js';
import { GROUP } from '../physics.js';

export const HALF = 320;
export const ES = 3.2; // grid spacing (metres)
export const N = Math.round((HALF * 2) / ES) + 1;
export const WATER_LEVEL = -0.35;
export const ARENA_R = 100;

const noise = makeNoise2D(42);
const noise2 = makeNoise2D(99);

export const riverX = (z) => 168 + 22 * Math.sin(z / 55);
export const POND = { x: -125, z: 135, r: 28 };
export const MUD = [
  { x: 52, z: 38, r: 12 },
  { x: -40, z: -165, r: 17 },
  { x: 40, z: 168, r: 14 },
  { x: -150, z: 20, r: 13 },
];
export const MOUNTAIN = { x: -195, z: -185, h: 46, s: 58 };
export const BRIDGES = [{ z: -40 }, { z: 115 }];
// Flattened footprints for structures: centre, half sizes, height
export const FLATS = [
  { x: 0, z: -142, hx: 15, hz: 40, h: 0 }, // tunnel road
  { x: -165, z: -45, hx: 40, hz: 34, h: 1 }, // giant playground
  { x: 72, z: 72, hx: 36, hz: 20, h: 0 }, // junkyard
];

// Spiral trail around the mountain.
export const TRAIL = [];
{
  const turns = 2.1, steps = 170;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const R = lerp(88, 9, t);
    const a = 0.9 + t * turns * Math.PI * 2;
    TRAIL.push({ x: MOUNTAIN.x + Math.cos(a) * R, z: MOUNTAIN.z + Math.sin(a) * R, y: 0 });
  }
}

function mountainBell(x, z) {
  const d = Math.hypot(x - MOUNTAIN.x, z - MOUNTAIN.z);
  return MOUNTAIN.h * Math.exp(-((d / MOUNTAIN.s) ** 2));
}

function baseHeight(x, z) {
  const r = Math.hypot(x, z);
  let h = 3 + noise(x / 150, z / 150) * 7 + noise(x / 55, z / 55) * 2.6 + noise2(x / 19, z / 19) * 0.5;
  // gentle hill country to the north
  h += 9 * Math.exp(-(((x + 20) / 40) ** 2 + ((z - 245) / 30) ** 2));
  h += 7 * Math.exp(-(((x - 80) / 30) ** 2 + ((z - 230) / 28) ** 2));
  h += 6 * Math.exp(-(((x + 210) / 34) ** 2 + ((z - 30) / 40) ** 2));
  h += 8 * Math.exp(-(((x - 60) / 36) ** 2 + ((z + 245) / 30) ** 2));
  // flatten the arena
  h = lerp(0, h, smoothstep(ARENA_R - 5, ARENA_R + 40, r));
  // roller bumps track (north of arena)
  if (x > -45 && x < 45 && z > 128 && z < 212) {
    const w = smoothstep(45, 35, Math.abs(x)) * smoothstep(128, 136, z) * smoothstep(212, 204, z);
    h = lerp(h, 1.1 * (1 - Math.cos(((z - 128) / 12) * Math.PI * 2)) + 0.6, w);
  }
  // mountain
  const mb = mountainBell(x, z);
  h += mb;
  // edge mountains
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const m = smoothstep(225, 312, edge);
  h += m * m * (60 + noise(x / 70, z / 70) * 26);
  return h;
}

// trail heights follow the smoothed mountain profile
for (const p of TRAIL) p.y = baseHeight(p.x, p.z);
for (let pass = 0; pass < 6; pass++) {
  for (let i = 1; i < TRAIL.length - 1; i++) TRAIL[i].y = (TRAIL[i - 1].y + TRAIL[i].y * 2 + TRAIL[i + 1].y) / 4;
}

function trailInfo(x, z) {
  let best = 1e9, by = 0;
  for (let i = 0; i < TRAIL.length - 1; i++) {
    const a = TRAIL[i], b = TRAIL[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const L2 = dx * dx + dz * dz;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / L2;
    t = clamp(t, 0, 1);
    const px = a.x + dx * t, pz = a.z + dz * t;
    const d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; by = a.y + (b.y - a.y) * t; }
  }
  return { d: Math.sqrt(best), y: by };
}

export function rawHeight(x, z) {
  let h = baseHeight(x, z);
  // trail shelf
  const dm = Math.hypot(x - MOUNTAIN.x, z - MOUNTAIN.z);
  if (dm < 110) {
    const t = trailInfo(x, z);
    if (t.d < 13) h = lerp(h, t.y, smoothstep(13, 6, t.d));
  }
  // river channel
  const rd = Math.abs(x - riverX(z));
  if (rd < 26) h = lerp(h, -1.4, smoothstep(26, 9, rd));
  // pond
  const pd = Math.hypot(x - POND.x, z - POND.z);
  if (pd < POND.r + 14) h = lerp(h, -1.3, smoothstep(POND.r + 14, POND.r - 6, pd));
  // structure footprints
  for (const f of FLATS) {
    const dx = Math.abs(x - f.x) - f.hx, dz = Math.abs(z - f.z) - f.hz;
    const d = Math.max(dx, dz);
    if (d < 14) h = lerp(h, f.h, smoothstep(14, 0, d));
  }
  // mud pits (shallow dips)
  for (const m of MUD) {
    const d = Math.hypot(x - m.x, z - m.z);
    if (d < m.r + 6) h = lerp(h, Math.min(h, -0.7), smoothstep(m.r + 6, m.r - 3, d));
  }
  return h;
}

export const H = new Float32Array(N * N); // H[i + k*N], x = -HALF + i*ES, z = -HALF + k*ES

export function sampleHeight(x, z) {
  const fx = clamp((x + HALF) / ES, 0, N - 1.001);
  const fz = clamp((z + HALF) / ES, 0, N - 1.001);
  const i = Math.floor(fx), k = Math.floor(fz);
  const tx = fx - i, tz = fz - k;
  const a = H[i + k * N], b = H[i + 1 + k * N], c = H[i + (k + 1) * N], d = H[i + 1 + (k + 1) * N];
  return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
}

export function inMud(x, z) {
  for (const m of MUD) if (Math.hypot(x - m.x, z - m.z) < m.r) return true;
  return false;
}

export function inWater(x, z) {
  return sampleHeight(x, z) < WATER_LEVEL - 0.05;
}

export function buildTerrain(scene, world, quality) {
  for (let k = 0; k < N; k++) {
    for (let i = 0; i < N; i++) H[i + k * N] = rawHeight(-HALF + i * ES, -HALF + k * ES);
  }

  // ---- visual mesh
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * N * 3);
  const uv = new Float32Array(N * N * 2);
  for (let k = 0; k < N; k++) {
    for (let i = 0; i < N; i++) {
      const idx = i + k * N;
      const x = -HALF + i * ES, z = -HALF + k * ES;
      pos[idx * 3] = x; pos[idx * 3 + 1] = H[idx]; pos[idx * 3 + 2] = z;
      uv[idx * 2] = x / 9; uv[idx * 2 + 1] = z / 9;
    }
  }
  const index = new Uint32Array((N - 1) * (N - 1) * 6);
  let p = 0;
  for (let k = 0; k < N - 1; k++) {
    for (let i = 0; i < N - 1; i++) {
      const a = i + k * N, b = a + 1, c = a + N, d = c + 1;
      index[p++] = a; index[p++] = c; index[p++] = b;
      index[p++] = b; index[p++] = c; index[p++] = d;
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();

  // colours by zone/slope/height
  const nrm = geo.attributes.normal.array;
  const col = new Float32Array(N * N * 3);
  const C = (hex) => new THREE.Color(hex);
  const grassA = C('#6fbf4a'), grassB = C('#9bd35a'), grassC = C('#4fa548');
  const dirt = C('#d9a866'), dirtDark = C('#b9834b'), mud = C('#6b4a2e');
  const sand = C('#ecd9a0'), rock = C('#9a9489'), rockDark = C('#7c776f'), snow = C('#f6f8ff');
  const bed = C('#9c8f6a');
  const tmp = new THREE.Color();
  for (let k = 0; k < N; k++) {
    for (let i = 0; i < N; i++) {
      const idx = i + k * N;
      const x = -HALF + i * ES, z = -HALF + k * ES;
      const h = H[idx];
      const ny = nrm[idx * 3 + 1];
      const n1 = noise(x / 23, z / 23) * 0.5 + 0.5;
      const n2 = noise2(x / 7, z / 7) * 0.5 + 0.5;
      tmp.copy(grassA).lerp(grassB, n1).lerp(grassC, n2 * 0.4);
      const r = Math.hypot(x, z);
      // arena dirt with soft rings
      const ar = smoothstep(ARENA_R + 12, ARENA_R - 2, r);
      if (ar > 0) {
        const ring = 0.5 + 0.5 * Math.sin(r * 0.35);
        const d = dirt.clone().lerp(dirtDark, ring * 0.25 + n2 * 0.25);
        tmp.lerp(d, ar);
      }
      // roller track dirt
      if (x > -45 && x < 45 && z > 124 && z < 216) tmp.lerp(dirtDark, smoothstep(45, 32, Math.abs(x)) * 0.85);
      // trail
      const dm = Math.hypot(x - MOUNTAIN.x, z - MOUNTAIN.z);
      if (dm < 110) {
        const t = trailInfo(x, z);
        if (t.d < 9) tmp.lerp(dirt, smoothstep(9, 4, t.d));
      }
      // path from arena to the river bridges and mountain (decorative dirt lanes)
      const lane1 = Math.abs(z + 40) < 6 && x > ARENA_R - 10 && x < 200;
      const lane2 = Math.abs(z - 115) < 6 && x > 40 && x < 200;
      if (lane1 || lane2) tmp.lerp(dirt, 0.75);
      // rock on steep slopes and high up
      const steep = smoothstep(0.86, 0.68, ny);
      if (steep > 0) tmp.lerp(n2 > 0.5 ? rock : rockDark, steep);
      if (h > 52) tmp.lerp(snow, smoothstep(52, 64, h) * smoothstep(0.6, 0.8, ny));
      // sandy banks and beds
      if (h < 0.4) tmp.lerp(sand, smoothstep(0.4, -0.2, h));
      if (h < -0.9) tmp.lerp(bed, smoothstep(-0.9, -1.3, h));
      if (inMud(x, z) || MUD.some((m) => Math.hypot(x - m.x, z - m.z) < m.r + 4)) tmp.lerp(mud, 0.85);
      col[idx * 3] = tmp.r; col[idx * 3 + 1] = tmp.g; col[idx * 3 + 2] = tmp.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: groundDetail(),
    roughness: 0.95,
    metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = quality !== 'low';
  mesh.name = 'terrain';
  scene.add(mesh);

  // ---- physics heightfield (local y -> world -z after rotation)
  const data = [];
  for (let i = 0; i < N; i++) {
    const row = new Array(N);
    for (let j = 0; j < N; j++) row[j] = H[i + (N - 1 - j) * N];
    data.push(row);
  }
  const shape = new CANNON.Heightfield(data, { elementSize: ES });
  const body = new CANNON.Body({ mass: 0, material: world.mats.ground });
  body.addShape(shape);
  body.position.set(-HALF, 0, HALF);
  body.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  body.collisionFilterGroup = GROUP.STATIC;
  body.userData = { surface: 'ground' };
  world.addBody(body);

  // invisible boundary walls
  const wallH = 60;
  const lim = HALF - 18;
  [[lim, 0, 0, 1, wallH, lim], [-lim, 0, 0, 1, wallH, lim], [0, 0, lim, lim, wallH, 1], [0, 0, -lim, lim, wallH, 1]].forEach(
    ([x, y, z, hx, hy, hz]) => {
      const b = new CANNON.Body({ mass: 0, material: world.mats.ground });
      b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      b.position.set(x, y + 40, z);
      b.collisionFilterGroup = GROUP.STATIC;
      world.addBody(b);
    },
  );
  return mesh;
}
