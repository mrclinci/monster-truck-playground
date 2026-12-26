// Static stunt structures: ramps, loop-the-loop, quarter pipes, bridges, tunnel,
// giant playground pieces, signs, tire stacks and decorations.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GROUP, prismShape, makeConvex, addConvex } from '../physics.js';
import { sampleHeight, riverX, BRIDGES, TRAIL, MOUNTAIN } from './terrain.js';
import { reserve } from './layout.js';
import { mergeChildren } from '../mergeUtil.js';
import { stripesTexture, woodTexture, signTexture, blockTexture, rockTexture, checkerTexture } from '../textures.js';

let scene, world, shadows, root;

const mats = {};
function initMats() {
  const stripe = stripesTexture('#ffd23f', '#ff8c1a', 6);
  mats.rampTop = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.7 });
  mats.rampTopBlue = new THREE.MeshStandardMaterial({ map: stripesTexture('#5ad1ff', '#2f8cff', 6), roughness: 0.7 });
  mats.rampTopPink = new THREE.MeshStandardMaterial({ map: stripesTexture('#ff8fd8', '#c85cff', 6), roughness: 0.7 });
  mats.rampSide = new THREE.MeshStandardMaterial({ color: '#2f6fd6', roughness: 0.8 });
  mats.rampSideRed = new THREE.MeshStandardMaterial({ color: '#e5484d', roughness: 0.8 });
  mats.wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.85 });
  mats.woodDark = new THREE.MeshStandardMaterial({ map: woodTexture('#9a6534', '#5e3816'), roughness: 0.9 });
  mats.loop = new THREE.MeshStandardMaterial({ map: checkerTexture('#ffffff', '#ff4757', 4), roughness: 0.6 });
  mats.rail = new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.5, metalness: 0.2 });
  mats.steel = new THREE.MeshStandardMaterial({ color: '#8fa3b8', roughness: 0.5, metalness: 0.5 });
  mats.rock = new THREE.MeshStandardMaterial({ color: '#a59e92', map: rockTexture(), roughness: 1, flatShading: true });
  mats.grassTop = new THREE.MeshStandardMaterial({ color: '#79c24f', roughness: 1, flatShading: true });
  mats.grassTopFlat = new THREE.MeshStandardMaterial({ color: '#7ccf52', roughness: 0.95 });
  mats.tire = new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.9 });
  mats.lamp = new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffd27a', emissiveIntensity: 1.2 });
  mats.white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
}

function addMesh(geo, mat, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast && shadows;
  m.receiveShadow = receive && shadows;
  root.add(m);
  return m;
}

function staticBody(pos, quat) {
  const b = new CANNON.Body({ mass: 0, material: world.mats.ground });
  b.position.set(pos.x, pos.y, pos.z);
  if (quat) b.quaternion.set(quat.x, quat.y, quat.z, quat.w);
  b.collisionFilterGroup = GROUP.STATIC;
  return b;
}

function finish(b) { world.addBody(b); return b; }

// Box: visual + collider
function box(x, y, z, sx, sy, sz, mat, rotY = 0, rot = null) {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  const m = addMesh(geo, mat);
  m.position.set(x, y, z);
  if (rot) m.rotation.copy(rot); else m.rotation.y = rotY;
  m.updateMatrixWorld();
  const b = staticBody(m.position, m.quaternion);
  b.addShape(new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2)));
  finish(b);
  return m;
}

// Ramp from a (z,y) profile, extruded across x. Built in local space and placed
// with a position + yaw. Profile must start at y≈0 and have increasing z.
function profileRamp(profile, width, x, y, z, yaw, topMat = mats.rampTop, sideMat = mats.rampSide, { back = true } = {}) {
  const shape = new THREE.Shape();
  shape.moveTo(profile[0][0], 0);
  profile.forEach(([pz, py]) => shape.lineTo(pz, py));
  const last = profile[profile.length - 1];
  shape.lineTo(last[0], 0);
  shape.lineTo(profile[0][0], 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  // world-ish uv scale for the stripes
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.12, uv.getY(i) * 0.12);
  const m = addMesh(geo, [sideMat, topMat]);
  m.position.set(x, y, z);
  m.rotation.y = yaw;
  m.updateMatrixWorld();

  const b = staticBody(m.position, m.quaternion);
  const hw = width / 2;
  for (let i = 0; i < profile.length - 1; i++) {
    const [z0, y0] = profile[i];
    const [z1, y1] = profile[i + 1];
    const quad = [[z0, -0.6], [z1, -0.6], [z1, Math.max(y1, 0.01)], [z0, Math.max(y0, 0.01)]];
    if (y0 < 0.02 && y1 < 0.02) continue;
    addConvex(b, prismShape(quad, hw));
  }
  b.userData = { surface: 'ramp' };
  finish(b);
  return m;
}

function kickerProfile(length, height, steps = 8, power = 2) {
  const p = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    p.push([t * length, height * Math.pow(t, power)]);
  }
  return p;
}

// launch kicker + flat deck + landing slope as one continuous piece
function jumpPair(x, z, yaw, { len = 16, h = 5, gap = 26, width = 12, landLen = 26, top = mats.rampTop } = {}) {
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const baseY = sampleHeight(x, z);
  // kicker rises toward +local z
  profileRamp(kickerProfile(len, h, 8, 1.6), width, x, baseY, z, yaw, top);
  // landing ramp: starts high at gap and descends
  const land = [];
  const lh = h * 0.85;
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    land.push([t * landLen, lh * (1 - t) * (1 - t * 0.3) / 1]);
  }
  // build landing as profile in reverse (must increase in z & go up): mirror
  const mirrored = land.map(([pz, py]) => [landLen - pz, py]).reverse();
  const lx = x + fwd.x * (len + gap + landLen), lz = z + fwd.z * (len + gap + landLen);
  profileRamp(mirrored, width, lx, sampleHeight(lx, lz), lz, yaw + Math.PI, top);
  // tabletop between kicker and landing: a short jump lands softly, never hits a wall
  const tx = x + fwd.x * (len + gap / 2), tz = z + fwd.z * (len + gap / 2);
  const tb = box(tx, baseY + lh / 2 - 0.3, tz, width, lh + 0.6, gap + 0.2, mats.rampSide, yaw);
  tb.material = [mats.rampSide, mats.rampSide, mats.grassTopFlat, mats.rampSide, mats.rampSide, mats.rampSide];
  reserve(x + fwd.x * (len + gap / 2), z + fwd.z * (len + gap / 2), len + gap);
}

function quarterPipe(x, z, yaw, { r = 9, width = 18, mat = mats.rampTopBlue } = {}) {
  const p = [];
  const steps = 10, maxA = (72 * Math.PI) / 180;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * maxA;
    p.push([r * Math.sin(a), r * (1 - Math.cos(a))]);
  }
  const last = p[p.length - 1];
  p.push([last[0] + 3, last[1]]); // deck
  profileRamp(p, width, x, sampleHeight(x, z), z, yaw, mat, mats.rampSideRed);
}

// Loop-the-loop: built in local frame (travel +x, lateral shift +z), then yawed.
function loopTheLoop(cx, cz, yaw) {
  const R = 11, segs = 44, width = 9, thick = 0.6, shift = width + 2;
  const baseY = sampleHeight(cx, cz);
  const group = new THREE.Group();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const body = staticBody({ x: cx, y: baseY, z: cz }, q);
  const geos = [], railGeos = [];
  const segLen = ((2 * Math.PI * R) / segs) * 1.08;
  const e = new THREE.Euler(), mq = new THREE.Quaternion(), mm = new THREE.Matrix4();
  for (let i = 0; i < segs; i++) {
    const th = ((i + 0.5) / segs) * Math.PI * 2;
    const lat = (th / (Math.PI * 2)) * shift;
    const rr = R + thick / 2;
    const px = rr * Math.sin(th), py = R - rr * Math.cos(th), pz = lat;
    e.set(0, 0, th); mq.setFromEuler(e);
    const g = new THREE.BoxGeometry(segLen, thick, width);
    mm.compose(new THREE.Vector3(px, py, pz), mq, new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(mm);
    geos.push(g);
    body.addShape(new CANNON.Box(new CANNON.Vec3(segLen / 2, thick / 2, width / 2)), new CANNON.Vec3(px, py, pz), new CANNON.Quaternion(mq.x, mq.y, mq.z, mq.w));
    // side rails (only on the upper part so the lanes stay open at the bottom)
    if (th > 0.5 && th < Math.PI * 2 - 0.5) {
      for (const s of [-1, 1]) {
        const rg = new THREE.BoxGeometry(segLen, 2.6, 0.4);
        const off = new THREE.Vector3(0, 1.3 + thick / 2, s * (width / 2 + 0.2));
        rg.translate(off.x, off.y, off.z);
        rg.applyMatrix4(mm);
        railGeos.push(rg);
        const ro = off.clone().applyQuaternion(mq).add(new THREE.Vector3(px, py, pz));
        body.addShape(new CANNON.Box(new CANNON.Vec3(segLen / 2, 1.3, 0.2)), new CANNON.Vec3(ro.x, ro.y, ro.z), new CANNON.Quaternion(mq.x, mq.y, mq.z, mq.w));
      }
    }
  }
  // entry and exit approach ramps hide the ground seam
  const track = addMesh(mergeGeometries(geos), mats.loop);
  const rails = addMesh(mergeGeometries(railGeos), mats.rail);
  group.add(track, rails);
  // support towers
  const towerGeo = [];
  for (const s of [-1, 1]) {
    const tg = new THREE.CylinderGeometry(0.5, 0.7, R * 2 + 2, 8);
    tg.translate(s * (R + 2.5), R + 1, shift / 2);
    towerGeo.push(tg);
    const cross = new THREE.BoxGeometry(0.5, 0.5, shift + width + 4);
    cross.translate(s * (R + 2.5), R * 2 + 1.5, shift / 2);
    towerGeo.push(cross);
  }
  const top = new THREE.BoxGeometry(2 * R + 5.5, 0.6, 0.6);
  top.translate(0, R * 2 + 1.8, shift / 2);
  towerGeo.push(top);
  group.add(addMesh(mergeGeometries(towerGeo), mats.steel));
  group.position.set(cx, baseY, cz);
  group.quaternion.copy(q);
  scene.add(group);
  body.userData = { surface: 'loop', loop: { R, shift } };
  // collider for the towers
  for (const s of [-1, 1]) {
    body.addShape(new CANNON.Cylinder(0.7, 0.7, R * 2 + 2, 8), new CANNON.Vec3(s * (R + 2.5), R + 1, shift / 2));
  }
  finish(body);
  // approach ramps (low wedges) into and out of the loop
  const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const side = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  reserve(cx, cz, R + 10);
  return { fwd, side };
}

function bridge(z) {
  const rx = riverX(z);
  const len = 46, width = 10;
  const x0 = rx - len / 2, x1 = rx + len / 2;
  const h0 = sampleHeight(x0 - 4, z), h1 = sampleHeight(x1 + 4, z);
  const deckY = Math.max(h0, h1, 0) + 1.6;
  // deck
  const deck = box(rx, deckY - 0.3, z, len, 0.6, width, mats.wood);
  const uv = deck.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i));
  // railings
  for (const s of [-1, 1]) {
    box(rx, deckY + 0.6, z + s * (width / 2 - 0.2), len, 0.3, 0.3, mats.woodDark);
    for (let i = 0; i <= 10; i++) {
      const px = x0 + (i / 10) * len;
      const post = addMesh(new THREE.BoxGeometry(0.35, 1.4, 0.35), mats.woodDark);
      post.position.set(px, deckY + 0.1, z + s * (width / 2 - 0.2));
    }
    for (let i = 0; i <= 4; i++) {
      const px = x0 + 3 + (i / 4) * (len - 6);
      const by = sampleHeight(px, z + s * 3);
      const ph = deckY - by;
      const pillar = addMesh(new THREE.CylinderGeometry(0.45, 0.55, ph + 0.4, 8), mats.woodDark);
      pillar.position.set(px, by + ph / 2 - 0.3, z + s * 3);
    }
  }
  // end ramps
  const rl = 9;
  const mk = (h) => [[0, 0], [rl, h]];
  profileRamp(mk(deckY - h0 + 0.05), width, x0 - rl, h0, z, Math.PI / 2, mats.wood, mats.woodDark);
  profileRamp(mk(deckY - h1 + 0.05), width, x1 + rl, h1, z, -Math.PI / 2, mats.wood, mats.woodDark);
}

function tunnel(cx, cz) {
  // runs along z
  const L = 40, base = sampleHeight(cx, cz);
  const shape = new THREE.Shape();
  shape.moveTo(-14, 0); shape.lineTo(14, 0); shape.lineTo(8, 11); shape.lineTo(-8, 11); shape.lineTo(-14, 0);
  const hole = new THREE.Path();
  hole.moveTo(-5.5, 0); hole.lineTo(5.5, 0); hole.lineTo(5.5, 4.5);
  hole.absarc(0, 4.5, 5.5, 0, Math.PI, false);
  hole.lineTo(-5.5, 0);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: true, bevelThickness: 1.2, bevelSize: 1.2, bevelSegments: 2, curveSegments: 14 });
  geo.translate(0, 0, -L / 2);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.15, uv.getY(i) * 0.15);
  const m = addMesh(geo, mats.rock);
  m.position.set(cx, base - 0.2, cz);
  // grassy cap
  const cap = addMesh(new THREE.BoxGeometry(17, 1.2, L + 1), mats.grassTop);
  cap.position.set(cx, base + 11.6, cz);
  // little bushes on top
  const bushGeo = new THREE.IcosahedronGeometry(1.6, 0);
  const bushMat = new THREE.MeshStandardMaterial({ color: '#4fae45', flatShading: true });
  for (let i = 0; i < 8; i++) {
    const b = addMesh(bushGeo, bushMat);
    b.position.set(cx + (i % 2 ? 4 : -4) + Math.sin(i) * 1.5, base + 12.8, cz - L / 2 + 3 + i * 4.8);
    b.scale.setScalar(0.8 + (i % 3) * 0.3);
  }
  // lamps inside
  for (let i = 0; i < 5; i++) {
    const lamp = addMesh(new THREE.SphereGeometry(0.45, 10, 8), mats.lamp, { cast: false });
    lamp.position.set(cx, base + 9.2, cz - L / 2 + 4 + i * ((L - 8) / 4));
  }
  // colliders: two side walls + roof
  const b = staticBody({ x: cx, y: base, z: cz });
  const hw = L / 2 + 1.2;
  const convex = (pts) => {
    const verts = [];
    pts.forEach(([x, y]) => verts.push([x, y, -hw]));
    pts.forEach(([x, y]) => verts.push([x, y, hw]));
    const n = pts.length;
    const faces = [[...Array(n).keys()], [...Array(n).keys()].map((i) => i + n)];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([i, j, j + n, i + n]); }
    return makeConvex(verts, faces);
  };
  addConvex(b, convex([[-15.2, -1], [-5.5, -1], [-5.5, 12], [-9, 12.4]]));
  addConvex(b, convex([[5.5, -1], [15.2, -1], [9, 12.4], [5.5, 12]]));
  b.addShape(new CANNON.Box(new CANNON.Vec3(5.6, 2, hw)), new CANNON.Vec3(0, 10.2, 0));
  finish(b);
  // sign above the entrance
  const signMat = new THREE.MeshStandardMaterial({ map: signTexture('TUNNEL', '#ffd23f', '#3a2a10'), roughness: 0.7 });
  for (const s of [-1, 1]) {
    const sg = addMesh(new THREE.PlaneGeometry(8, 2), signMat, { cast: false });
    sg.position.set(cx, base + 10.6, cz + s * (L / 2 + 1.35));
    sg.rotation.y = s > 0 ? 0 : Math.PI;
  }
}


function welcomeArch(x, z) {
  const y = sampleHeight(x, z);
  const colors = ['#ff4757', '#ffa502', '#2ed573', '#1e90ff', '#a55eea'];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const m = new THREE.MeshStandardMaterial({ color: colors[i], roughness: 0.6 });
      const seg = addMesh(new THREE.CylinderGeometry(1.4, 1.4, 2.4, 14), m);
      seg.position.set(x + s * 15, y + 1.2 + i * 2.4, z);
    }
    const b = staticBody({ x: x + s * 15, y: y + 6, z });
    b.addShape(new CANNON.Cylinder(1.4, 1.4, 12, 10));
    finish(b);
  }
  const banner = addMesh(new THREE.BoxGeometry(34, 4, 0.6), [mats.white, mats.white, mats.white, mats.white,
    new THREE.MeshStandardMaterial({ map: signTexture('MONSTER TRUCK PLAYGROUND', '#ff4757', '#ffffff'), roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ map: signTexture('HAVE FUN!', '#1e90ff', '#ffffff'), roughness: 0.6 })]);
  banner.position.set(x, y + 13.5, z);
}

function tireStacks(list) {
  const geo = new THREE.TorusGeometry(1.3, 0.6, 10, 18);
  geo.rotateX(Math.PI / 2);
  const total = list.reduce((a, t) => a + t.n, 0);
  const inst = new THREE.InstancedMesh(geo, mats.tire, total);
  inst.castShadow = shadows; inst.receiveShadow = shadows;
  const m = new THREE.Matrix4();
  let k = 0;
  const colors = ['#ff4757', '#ffd23f', '#2ed573', '#1e90ff', '#ffffff'];
  const rimGeo = new THREE.TorusGeometry(1.3, 0.2, 6, 18); rimGeo.rotateX(Math.PI / 2);
  const rims = new THREE.InstancedMesh(rimGeo, new THREE.MeshStandardMaterial({ roughness: 0.5 }), total);
  list.forEach(({ x, z, n }, j) => {
    const y = sampleHeight(x, z);
    for (let i = 0; i < n; i++) {
      m.makeRotationY(i * 0.7);
      m.setPosition(x, y + 0.6 + i * 1.15, z);
      inst.setMatrixAt(k, m);
      m.setPosition(x, y + 0.6 + i * 1.15 + 0.45, z);
      rims.setMatrixAt(k, m);
      rims.setColorAt(k, new THREE.Color(colors[(j + i) % colors.length]));
      k++;
    }
    const b = staticBody({ x, y: y + (n * 1.15) / 2, z });
    b.addShape(new CANNON.Cylinder(1.9, 1.9, n * 1.15 + 0.2, 10));
    finish(b);
    reserve(x, z, 3);
  });
  scene.add(inst, rims);
}

function bunting(points) {
  // poles with colourful flag strings between them
  const poleGeo = new THREE.CylinderGeometry(0.15, 0.2, 8, 6);
  const poles = new THREE.InstancedMesh(poleGeo, mats.white, points.length);
  const m = new THREE.Matrix4();
  const flagGeos = [];
  const cols = [new THREE.Color('#ff4757'), new THREE.Color('#ffd23f'), new THREE.Color('#2ed573'), new THREE.Color('#1e90ff'), new THREE.Color('#a55eea')];
  points.forEach((p, i) => {
    p.y = sampleHeight(p.x, p.z);
    m.makeTranslation(p.x, p.y + 4, p.z);
    poles.setMatrixAt(i, m);
  });
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d > 40) continue;
    const n = Math.floor(d / 1.6);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const y = a.y + (b.y - a.y) * t + 7.6 - Math.sin(t * Math.PI) * 1.6;
      const g = new THREE.BufferGeometry();
      const ang = Math.atan2(b.z - a.z, b.x - a.x);
      const c = Math.cos(ang) * 0.5, s = Math.sin(ang) * 0.5;
      g.setAttribute('position', new THREE.Float32BufferAttribute([x - c, y, z - s, x + c, y, z + s, x, y - 1.1, z], 3));
      const col = cols[k % cols.length];
      g.setAttribute('color', new THREE.Float32BufferAttribute([col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      flagGeos.push(g);
    }
  }
  scene.add(poles);
  if (flagGeos.length) {
    const fm = new THREE.Mesh(mergeGeometries(flagGeos), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    scene.add(fm);
  }
}

function giantBlocks(cx, cz) {
  const letters = 'ABCDEFGH';
  const colors = ['#ff4757', '#ffa502', '#2ed573', '#1e90ff', '#a55eea', '#ff6b81', '#eccc68', '#70a1ff'];
  const s = 6;
  const placements = [
    [0, 0, 0], [s, 0, 0], [2 * s, 0, 0], [s * 0.5, 1, 0], [s * 1.5, 1, 0], [s, 2, 0],
    [-14, 0, 18], [-14, 1, 18], [20, 0, -16],
  ];
  placements.forEach(([px, py, pz], i) => {
    const base = sampleHeight(cx + px, cz + pz);
    const mat = new THREE.MeshStandardMaterial({ map: blockTexture(letters[i % 8], colors[i % 8]), roughness: 0.6 });
    box(cx + px, 1 + base + py * s + s / 2 - 1, cz + pz, s, s, s, mat, (i % 3) * 0.12);
  });
  reserve(cx + 6, cz, 14);
}

function rainbowArch(x, z, yaw) {
  const cols = ['#ff4757', '#ffa502', '#ffd23f', '#2ed573', '#1e90ff', '#a55eea'];
  const y = sampleHeight(x, z);
  const g = new THREE.Group();
  cols.forEach((c, i) => {
    const r = 11 - i * 0.9;
    const t = addMesh(new THREE.TorusGeometry(r, 0.45, 8, 40, Math.PI), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }));
    scene.remove(t);
    g.add(t);
  });
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  scene.add(g);
  for (const s of [-1, 1]) {
    const b = staticBody({ x: x + Math.cos(yaw) * s * 8.7, y: y + 2, z: z - Math.sin(yaw) * s * 8.7 });
    b.addShape(new CANNON.Box(new CANNON.Vec3(2.6, 2.5, 0.6)));
    b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    finish(b);
  }
}

function giantCone(x, z, h = 7) {
  const y = sampleHeight(x, z);
  const cone = addMesh(new THREE.ConeGeometry(h * 0.32, h, 20), new THREE.MeshStandardMaterial({ color: '#ff7f2a', roughness: 0.6 }));
  cone.position.set(x, y + h / 2, z);
  const band = addMesh(new THREE.CylinderGeometry(h * 0.15, h * 0.2, h * 0.14, 20, 1, true), mats.white);
  band.position.set(x, y + h * 0.55, z);
  const base = addMesh(new THREE.BoxGeometry(h * 0.75, 0.4, h * 0.75), new THREE.MeshStandardMaterial({ color: '#ff7f2a' }));
  base.position.set(x, y + 0.2, z);
  const b = staticBody({ x, y: y + h / 2, z });
  b.addShape(new CANNON.Cylinder(h * 0.05, h * 0.32, h, 10));
  finish(b);
  reserve(x, z, 4);
}

function trailMarkers() {
  const geo = new THREE.CylinderGeometry(0.18, 0.18, 1.6, 6);
  const tops = new THREE.CylinderGeometry(0.22, 0.22, 0.5, 6);
  const n = Math.floor(TRAIL.length / 3);
  const posts = new THREE.InstancedMesh(geo, mats.white, n * 2);
  const caps = new THREE.InstancedMesh(tops, new THREE.MeshStandardMaterial({ color: '#ff4757' }), n * 2);
  const m = new THREE.Matrix4();
  let k = 0;
  for (let i = 0; i < TRAIL.length - 1 && k < n * 2; i += 3) {
    const a = TRAIL[i], b = TRAIL[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
    const nx = -dz / L, nz = dx / L;
    for (const s of [-1, 1]) {
      const x = a.x + nx * s * 7.5, z = a.z + nz * s * 7.5;
      const y = sampleHeight(x, z);
      m.makeTranslation(x, y + 0.8, z); posts.setMatrixAt(k, m);
      m.makeTranslation(x, y + 1.6, z); caps.setMatrixAt(k, m);
      k++;
    }
  }
  posts.count = caps.count = k;
  scene.add(posts, caps);
  // summit flag
  const top = TRAIL[TRAIL.length - 1];
  const y = sampleHeight(top.x, top.z);
  const pole = addMesh(new THREE.CylinderGeometry(0.2, 0.25, 12, 8), mats.white);
  pole.position.set(top.x, y + 6, top.z);
  const flag = addMesh(new THREE.PlaneGeometry(5, 3), new THREE.MeshStandardMaterial({ map: checkerTexture('#ffffff', '#ff4757', 4), side: THREE.DoubleSide }));
  flag.position.set(top.x + 2.5, y + 10.5, top.z);
  const b = staticBody({ x: top.x, y: y + 6, z: top.z });
  b.addShape(new CANNON.Cylinder(0.3, 0.3, 12, 6));
  finish(b);
}

function slideHill(x, z, yaw) {
  // long gentle climb then a fun steep slide down
  const up = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; up.push([t * 30, 9 * (t * t * (3 - 2 * t))]); }
  profileRamp(up, 12, x, sampleHeight(x, z), z, yaw, mats.rampTopPink, mats.rampSide);
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const dx = x + fwd.x * 30, dz = z + fwd.z * 30;
  const deckY = sampleHeight(x, z) + 9;
  box(dx + fwd.x * 3, deckY - 4.7, dz + fwd.z * 3, 12, 9.4, 6, mats.rampSide, yaw);
  const down = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; down.push([t * 18, 9 * (1 - t) * (1 - t)]); }
  const mirrored = down.map(([pz, py]) => [18 - pz, py]).reverse();
  const ex = dx + fwd.x * (6 + 18), ez = dz + fwd.z * (6 + 18);
  profileRamp(mirrored, 12, ex, sampleHeight(ex, ez), ez, yaw + Math.PI, mats.rampTopPink, mats.rampSide);
  reserve(x + fwd.x * 27, z + fwd.z * 27, 26);
}

export function buildStructures(ctx) {
  scene = ctx.scene; world = ctx.world; shadows = ctx.quality !== 'low';
  root = new THREE.Group();
  scene.add(root);
  initMats();

  // --- central arena
  jumpPair(0, 22, Math.PI, { len: 16, h: 5, gap: 24, width: 14, landLen: 24 });
  jumpPair(-30, 55, Math.PI * 1.25, { len: 12, h: 3.2, gap: 14, width: 10, landLen: 16, top: mats.rampTopBlue });
  jumpPair(45, -5, Math.PI * 0.5, { len: 12, h: 4, gap: 18, width: 10, landLen: 18, top: mats.rampTopPink });
  loopTheLoop(-62, 12, -Math.PI / 2);
  quarterPipe(55, -60, Math.PI * 0.75);
  quarterPipe(70, -38, Math.PI * 0.62, { mat: mats.rampTopPink });
  quarterPipe(-30, -82, 0, { width: 22 });
  // small kicker bumps scattered
  [[20, 60, Math.PI * 0.9], [-88, -58, Math.PI * 0.3], [70, 30, Math.PI * 1.6], [-10, -55, Math.PI * 1.1]].forEach(([x, z, yaw]) => {
    profileRamp(kickerProfile(7, 1.6, 5, 1.5), 7, x, sampleHeight(x, z), z, yaw, mats.rampTopBlue);
    reserve(x, z, 6);
  });
  // junkyard ramps leading into the row of cars
  profileRamp(kickerProfile(9, 2.4, 6, 1.4), 9, 40, 0, 72, Math.PI / 2, mats.rampTop);
  profileRamp(kickerProfile(9, 2.4, 6, 1.4), 9, 112, sampleHeight(112, 72), 72, -Math.PI / 2, mats.rampTop);

  welcomeArch(0, 80);
  tireStacks([
    { x: 28, z: 88, n: 3 }, { x: -28, z: 88, n: 3 }, { x: 88, z: -20, n: 4 }, { x: -88, z: -25, n: 2 },
    { x: 72, z: 22, n: 2 }, { x: -50, z: 75, n: 3 }, { x: 15, z: -92, n: 3 }, { x: -60, z: -70, n: 2 },
    { x: 85, z: 20, n: 2 }, { x: -92, z: 40, n: 3 },
  ]);
  giantCone(-12, 40); giantCone(12, 40, 6); giantCone(78, -78, 9); giantCone(-80, 70, 8);

  // bunting ring around the arena
  const ring = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const x = Math.cos(a) * 104, z = Math.sin(a) * 104;
    if (Math.abs(z - 80) < 30 && Math.abs(x) < 25) continue;
    if (Math.abs(x) < 20 && z < 0) continue; // tunnel road
    if (x > 0 && (Math.abs(z + 40) < 14 || Math.abs(z - 72) < 18 || Math.abs(z + 5) < 10)) continue; // bridge lane, junkyard, jump
    if (x < 0 && Math.abs(z - 12) < 16) continue; // loop
    ring.push({ x, z });
  }
  bunting(ring);

  // --- tunnel through the southern hill
  tunnel(0, -142);
  // --- river bridges
  BRIDGES.forEach((b) => bridge(b.z));
  // --- giant playground
  giantBlocks(-175, -30);
  slideHill(-190, -75, Math.PI / 2);
  rainbowArch(-140, -45, 0.3);
  rainbowArch(-150, -15, -0.5);
  giantCone(-130, -70, 8); giantCone(-200, -10, 10);
  tireStacks([{ x: -135, z: -25, n: 5 }, { x: -195, z: -55, n: 4 }, { x: -160, z: -78, n: 3 }]);
  // --- mountain trail markers
  trailMarkers();
  reserve(MOUNTAIN.x, MOUNTAIN.z, 10);

  mergeChildren(root);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = shadows; o.receiveShadow = shadows; } });
  return { mats };
}

