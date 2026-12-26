// Interactive props: crates & fences break apart, barrels/pins/balls get knocked
// around, abandoned cars get squashed. Everything regenerates after a while.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GROUP } from '../physics.js';
import { sampleHeight } from './terrain.js';
import { reserve } from './layout.js';
import { crateTexture, barrelTexture, woodTexture, stripesTexture } from '../textures.js';
import { audio } from '../audio.js';
import { mergeChildren } from '../mergeUtil.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3();

function bodyFor(world, shape, mass, pos, quat, material) {
  const b = new CANNON.Body({ mass, material, linearDamping: 0.1, angularDamping: 0.2, sleepSpeedLimit: 0.3, sleepTimeLimit: 0.6 });
  b.addShape(shape);
  b.position.copy(pos);
  if (quat) b.quaternion.copy(quat);
  b.collisionFilterGroup = GROUP.DYN;
  b.collisionFilterMask = GROUP.STATIC | GROUP.DYN | GROUP.TRUCK;
  b.shapes.forEach((s) => { s.collisionFilterGroup = GROUP.DYN; s.collisionFilterMask = GROUP.STATIC | GROUP.DYN | GROUP.TRUCK; });
  world.addBody(b);
  b.sleep();
  return b;
}

export class Destructibles {
  constructor({ scene, world, particles, debris, truckRef, quality }) {
    this.scene = scene; this.world = world; this.particles = particles; this.debris = debris;
    this.truckRef = truckRef; // () => truck
    this.shadows = quality !== 'low';
    this.items = [];
    this.queue = [];
    this.time = 0;
    this.groups = {};
    this.build();
  }

  // ---------- registration helpers
  makeGroup(name, geo, mat, max) {
    const im = new THREE.InstancedMesh(geo, mat, max);
    im.castShadow = this.shadows; im.receiveShadow = this.shadows;
    im.count = 0;
    im.frustumCulled = false;
    this.scene.add(im);
    this.groups[name] = im;
    return im;
  }

  addInstanced(group, shape, mass, x, y, z, yaw, opts = {}) {
    const im = this.groups[group];
    const idx = im.count++;
    const pos = new CANNON.Vec3(x, y, z);
    const quat = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    const body = bodyFor(this.world, shape, mass, pos, quat, opts.material || this.world.mats.prop);
    const item = {
      kind: opts.kind, group, idx, body, home: { pos: pos.clone(), quat: quat.clone() },
      broken: false, brokenAt: 0, popT: 1, lastTouch: -100, scale: opts.scale || new THREE.Vector3(1, 1, 1),
      breakSpeed: opts.breakSpeed, onBreak: opts.onBreak, color: opts.color,
    };
    if (opts.color && im.instanceColor !== undefined) im.setColorAt(idx, opts.color);
    body.userData = { prop: item };
    this.hook(item);
    this.items.push(item);
    this.writeMatrix(item);
    return item;
  }

  hook(item) {
    const b = item.body;
    b.addEventListener('collide', (e) => {
      const other = e.body;
      const isTruck = other.userData?.isTruck;
      if (isTruck) item.lastTouch = this.time;
      if (item.broken || !item.breakSpeed) return;
      let v = 0;
      try { v = Math.abs(e.contact.getImpactVelocityAlongNormal()); } catch (err) { v = 0; }
      if ((isTruck && v > item.breakSpeed) || (!isTruck && v > item.breakSpeed * 3)) this.queue.push(() => this.breakItem(item));
    });
    b.userData.onWheel = (truck, force) => {
      item.lastTouch = this.time;
      if (item.breakSpeed && !item.broken && force > 4000) this.queue.push(() => this.breakItem(item));
      if (item.kind === 'car' && !item.crushed && force > 3500) this.queue.push(() => this.crushCar(item));
    };
  }

  writeMatrix(item) {
    const im = this.groups[item.group];
    if (!im) return;
    if (item.broken) { im.setMatrixAt(item.idx, ZERO); return; }
    const b = item.body;
    const pop = item.popT < 1 ? 1 - Math.pow(1 - item.popT, 3) * (1 - item.popT * 0.4) : 1;
    s4.copy(item.scale).multiplyScalar(pop);
    m4.compose(p4.set(b.position.x, b.position.y, b.position.z), q4.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w), s4);
    im.setMatrixAt(item.idx, m4);
  }

  breakItem(item) {
    if (item.broken) return;
    item.broken = true;
    item.brokenAt = this.time;
    const b = item.body;
    const c = new THREE.Vector3(b.position.x, b.position.y, b.position.z);
    this.world.removeBody(b);
    this.writeMatrix(item);
    this.groups[item.group].instanceMatrix.needsUpdate = true;
    item.onBreak?.(c, item);
    const t = this.truckRef();
    const dist = t ? c.distanceTo(t.model.root.position) : 0;
    audio.crate(dist);
    this.particles.burst(c.x, c.y, c.z, 14, { color: [0.85, 0.72, 0.5], size: 1.4, life: 1.1, grow: 2, drag: 2.5, alpha: 0.45 }, 4, 2);
    this.particles.burst(c.x, c.y + 0.5, c.z, 8, { color: [1, 0.95, 0.7], size: 0.35, life: 0.8, gravity: 6, drag: 1, alpha: 0.9 }, 5, 6);
  }

  respawn(item) {
    const b = item.body;
    b.position.copy(item.home.pos);
    b.quaternion.copy(item.home.quat);
    b.velocity.setZero(); b.angularVelocity.setZero();
    if (item.broken) this.world.addBody(b);
    item.broken = false;
    item.popT = 0;
    b.sleep();
    if (item.kind === 'car') this.restoreCar(item);
  }

  // ---------- build all props
  build() {
    const world = this.world;
    // crates
    const crateGeo = new RoundedBoxGeometry(1.6, 1.6, 1.6, 2, 0.08);
    const crateMat = new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.85 });
    this.makeGroup('crate', crateGeo, crateMat, 160);
    const crateShape = new CANNON.Box(new CANNON.Vec3(0.8, 0.8, 0.8));
    const plank = () => new THREE.Vector3(0.2 + Math.random() * 0.5, 0.12, 0.9 + Math.random() * 0.6);
    const woodCol = new THREE.Color('#c98a4b');
    const crateBreak = (c) => this.debris.explode(c, 9, plank, woodCol, 8, 3.5);
    const crate = (x, y, z, yaw = 0) => this.addInstanced('crate', crateShape, 30, x, y, z, yaw, { kind: 'crate', breakSpeed: 2.5, onBreak: crateBreak });
    const pyramid = (x, z, rows = 4, yaw = 0) => {
      const base = sampleHeight(x, z);
      const cx = Math.cos(yaw), sz = -Math.sin(yaw);
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < rows - r; i++) {
          const off = (i - (rows - r - 1) / 2) * 1.65;
          crate(x + cx * off, base + 0.8 + r * 1.6, z + sz * off, yaw);
        }
      }
      reserve(x, z, rows * 1.2);
    };
    const stack = (x, z, n = 3) => {
      const base = sampleHeight(x, z);
      for (let i = 0; i < n; i++) crate(x, base + 0.8 + i * 1.6, z, i * 0.3);
      reserve(x, z, 2);
    };
    pyramid(25, 28, 4, 0.3); pyramid(-28, 22, 4, -0.4); pyramid(10, -78, 3, 0);
    pyramid(-45, -12, 3, 1.2); pyramid(0, -176, 4, 0); pyramid(-150, -62, 4, 0.5);
    stack(35, -20); stack(-15, 62, 2); stack(62, 10, 3); stack(-88, 55, 3); stack(-170, -10, 3);
    BRIDGE_CRATES.forEach(([x, z]) => stack(x, z, 2));
    // crate wall near the mud
    for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) crate(30 + i * 1.65, 0.8 + j * 1.6, 48, 0);

    // fences (break into planks)
    const fenceParts = [];
    for (const x of [-1.8, 1.8]) fenceParts.push(new THREE.BoxGeometry(0.25, 1.5, 0.25).translate(x, 0, 0));
    for (const y of [-0.35, 0.35]) fenceParts.push(new THREE.BoxGeometry(3.9, 0.3, 0.12).translate(0, y, 0));
    const fenceGeo = mergeGeometries(fenceParts);
    const fenceMat = new THREE.MeshStandardMaterial({ map: woodTexture('#e0b070', '#a06a35'), roughness: 0.9 });
    this.makeGroup('fence', fenceGeo, fenceMat, 60);
    const fenceShape = new CANNON.Box(new CANNON.Vec3(1.95, 0.75, 0.15));
    const fence = (x, z, yaw) => this.addInstanced('fence', fenceShape, 18, x, sampleHeight(x, z) + 0.78, z, yaw, { kind: 'fence', breakSpeed: 2, onBreak: (c) => this.debris.explode(c, 6, () => new THREE.Vector3(0.15, 0.15, 1.2 + Math.random()), new THREE.Color('#e0b070'), 7, 3.5) });
    const fenceLine = (x0, z0, x1, z1) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 4);
      const yaw = Math.atan2(-(z1 - z0), x1 - x0);
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; fence(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, yaw); }
    };
    fenceLine(-14, -60, 14, -60);
    fenceLine(-130, 40, -110, 60);
    fenceLine(110, -60, 130, -30);
    fenceLine(-20, 112, 20, 112);

    // barrels
    const barrelGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.5, 16);
    const barrelMat = new THREE.MeshStandardMaterial({ map: barrelTexture('#ffffff'), roughness: 0.5, metalness: 0.2 });
    const bg = this.makeGroup('barrel', barrelGeo, barrelMat, 80);
    bg.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(80 * 3), 3);
    const barrelShape = new CANNON.Cylinder(0.62, 0.62, 1.5, 10);
    const bcols = ['#ff4757', '#1e90ff', '#ffd23f', '#2ed573'].map((c) => new THREE.Color(c));
    const barrelCluster = (x, z, n = 7) => {
      for (let i = 0; i < n; i++) {
        const a = i * 2.4, d = i === 0 ? 0 : 1.4 + (i % 3) * 0.6;
        const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
        const it = this.addInstanced('barrel', barrelShape, 20, bx, sampleHeight(bx, bz) + 0.76, bz, a, { kind: 'barrel', color: bcols[i % 4] });
        bg.setColorAt(it.idx, bcols[i % 4]);
      }
      reserve(x, z, 4);
    };
    barrelCluster(20, -40); barrelCluster(-85, -8, 8); barrelCluster(30, 5, 6); barrelCluster(-140, 60, 6); barrelCluster(-160, -30, 6); barrelCluster(12, -160, 6);
    // barrel pyramid
    for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) {
      const x = -5 + (i - (2 - r) / 2) * 1.3, z = 95;
      const it = this.addInstanced('barrel', barrelShape, 20, x, 0.76 + r * 1.52, z, 0, { kind: 'barrel' });
      bg.setColorAt(it.idx, bcols[(r + i) % 4]);
    }

    // giant bowling pins
    const pinPts = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const r = 0.35 + Math.sin(t * Math.PI * 0.9 + 0.2) * 0.55 - (t > 0.6 ? Math.sin((t - 0.6) * 7.8) * 0.3 : 0);
      pinPts.push(new THREE.Vector2(Math.max(0.05, t > 0.97 ? 0.1 : r), -1.8 + t * 3.6));
    }
    const pinGeo = new THREE.LatheGeometry(pinPts, 18);
    const pinMat = new THREE.MeshStandardMaterial({ map: stripesTexture('#ffffff', '#ffffff', 2), roughness: 0.35 });
    pinMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n float band = step(0.66, vMapUv.y) * step(vMapUv.y, 0.72) + step(0.75, vMapUv.y) * step(vMapUv.y, 0.79); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95,0.2,0.25), band);');
    };
    this.makeGroup('pin', pinGeo, pinMat, 10);
    const pinShape = new CANNON.Cylinder(0.65, 0.75, 3.6, 10);
    const px = -35, pz = -50;
    let k = 0;
    for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) {
      const x = px + (i - row / 2) * 2.6, z = pz - row * 2.3;
      this.addInstanced('pin', pinShape, 14, x, sampleHeight(x, z) + 1.82, z, 0, { kind: 'pin' });
      k++;
    }
    reserve(px, pz - 4, 8);

    // giant beach balls
    const ballGeo = new THREE.SphereGeometry(2.2, 24, 16);
    const ballMat = new THREE.MeshStandardMaterial({ map: stripesTexture('#ff4757', '#ffffff', 6), roughness: 0.35 });
    this.makeGroup('ball', ballGeo, ballMat, 8);
    const ballShape = new CANNON.Sphere(2.2);
    [[20, 8], [-40, -28], [62, 26], [-160, -45], [-185, -62], [-5, -110]].forEach(([x, z]) => {
      const it = this.addInstanced('ball', ballShape, 12, x, sampleHeight(x, z) + 2.3, z, 0, { kind: 'ball', material: world.mats.ball });
      it.body.linearDamping = 0.15; it.body.angularDamping = 0.3;
    });

    // abandoned cars (individual groups so they can be squashed)
    this.cars = [];
    const carCols = ['#4f8fd6', '#e0604f', '#6fb84a', '#e8b83a', '#9370d8', '#3fb8a8', '#e07aae', '#9aa3ad'];
    const carSpots = [];
    for (let i = 0; i < 9; i++) carSpots.push([53 + i * 2.5, 72, (i % 2 ? 0.04 : -0.04)]);
    carSpots.push([-75, -78, 0.4], [-120, 25, 1.2], [92, -45, 2.3], [-170, -70, 0.2], [130, 80, 1], [-60, 95, 2.6], [45, 120, 0.8], [5, -200, 1.4]);
    carSpots.forEach(([x, z, yaw], i) => this.addCar(x, z, yaw, carCols[i % carCols.length]));
    reserve(64, 72, 14);
  }

  addCar(x, z, yaw, color) {
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.2 });
    const rust = new THREE.MeshStandardMaterial({ color: '#9a6a48', roughness: 0.9 });
    const glass = new THREE.MeshStandardMaterial({ color: '#2b4058', roughness: 0.15, metalness: 0.4 });
    const trim = new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.4, metalness: 0.6 });
    const lamp = new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#7a6a3a', emissiveIntensity: 0.4 });
    const tyre = new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.9 });
    const lower = new THREE.Mesh(new RoundedBoxGeometry(1.9, 0.75, 4.2, 2, 0.2), paint);
    lower.position.y = -0.15;
    const cabin = new THREE.Mesh(new RoundedBoxGeometry(1.7, 0.7, 2.1, 2, 0.25), paint);
    cabin.position.set(0, 0.55, -0.2);
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.45, 1.9), glass);
    win.position.set(0, 0.6, -0.2);
    const patch = new THREE.Mesh(new THREE.CircleGeometry(0.35, 8), rust);
    patch.position.set(0.96, -0.1, 1.0); patch.rotation.y = Math.PI / 2;
    g.add(lower, cabin, win, patch);
    for (const sz of [-1, 1]) {
      const bump = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.22, 0.25), trim);
      bump.position.set(0, -0.35, sz * 2.12);
      lower.add(bump);
      for (const sx of [-0.65, 0.65]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, 0.06), sz > 0 ? lamp : new THREE.MeshStandardMaterial({ color: '#d9443c' }));
        l.position.set(sx, 0.05, sz * 2.1);
        lower.add(l);
      }
    }
    const wheels = [];
    for (const sx of [-0.85, 0.85]) for (const sz of [-1.35, 1.35]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.3, 12), tyre);
      w.rotation.z = Math.PI / 2;
      w.position.set(sx, -0.5, sz);
      g.add(w); wheels.push(w);
    }
    mergeChildren(lower);
    mergeChildren(g, (c) => wheels.includes(c));
    g.traverse((o) => { if (o.isMesh) { o.castShadow = this.shadows; o.receiveShadow = this.shadows; } });
    this.scene.add(g);
    const y = sampleHeight(x, z) + 0.95;
    const pos = new CANNON.Vec3(x, y, z);
    const quat = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    const shapeFull = new CANNON.Box(new CANNON.Vec3(0.95, 0.75, 2.1));
    const body = bodyFor(this.world, shapeFull, 180, pos, quat, this.world.mats.prop);
    const item = { kind: 'car', mesh: g, parts: { lower, cabin, win }, body, home: { pos: pos.clone(), quat: quat.clone() }, crushed: false, lastTouch: -100, popT: 1, broken: false, scale: new THREE.Vector3(1, 1, 1), shapeFull };
    body.userData = { prop: item };
    this.hook(item);
    body.addEventListener('collide', (e) => {
      if (!e.body.userData?.isTruck || item.crushed) return;
      let v = 0;
      try { v = Math.abs(e.contact.getImpactVelocityAlongNormal()); } catch (err) { v = 0; }
      const truck = e.body;
      if (v > 9 || truck.position.y > body.position.y + 1.2) this.queue.push(() => this.crushCar(item));
    });
    this.items.push(item);
  }

  crushCar(item) {
    if (item.crushed) return;
    item.crushed = true;
    item.crushedAt = this.time;
    const { lower, cabin, win } = item.parts;
    item.crushAnim = 0;
    item.crushTarget = { cabin: 0.25 + Math.random() * 0.1, lower: 0.7, tilt: (Math.random() - 0.5) * 0.25 };
    win.visible = false;
    const b = item.body;
    // swap to a flatter collider
    b.removeShape(b.shapes[0]);
    const flat = new CANNON.Box(new CANNON.Vec3(1.0, 0.45, 2.15));
    flat.collisionFilterGroup = GROUP.DYN; flat.collisionFilterMask = GROUP.STATIC | GROUP.DYN | GROUP.TRUCK;
    b.addShape(flat, new CANNON.Vec3(0, -0.3, 0));
    b.wakeUp();
    const c = new THREE.Vector3(b.position.x, b.position.y + 0.6, b.position.z);
    const t = this.truckRef();
    audio.crush(t ? c.distanceTo(t.model.root.position) : 0);
    // sparkly glass bits (soft, not flashing) + dust
    this.particles.burst(c.x, c.y, c.z, 16, { color: [0.85, 0.95, 1], size: 0.3, life: 1.0, gravity: 10, drag: 0.8, alpha: 0.9 }, 4, 5);
    this.particles.burst(c.x, c.y - 0.5, c.z, 10, { color: [0.8, 0.72, 0.6], size: 1.6, life: 1.2, grow: 2, drag: 2, alpha: 0.4 }, 4, 1.5);
    this.debris.explode(c, 4, () => new THREE.Vector3(0.3, 0.05, 0.4), lower.material.color, 5, 3);
  }

  restoreCar(item) {
    const { lower, cabin, win } = item.parts;
    item.crushed = false; item.crushAnim = null;
    cabin.scale.set(1, 1, 1); cabin.position.y = 0.55; lower.scale.set(1, 1, 1); lower.rotation.set(0, 0, 0);
    win.visible = true; win.scale.set(1, 1, 1);
    const b = item.body;
    while (b.shapes.length) b.removeShape(b.shapes[0]);
    b.addShape(item.shapeFull);
  }

  update(dt) {
    this.time += dt;
    while (this.queue.length) this.queue.shift()();
    const truck = this.truckRef();
    const tp = truck ? truck.body.position : new CANNON.Vec3();
    const dirty = new Set();
    for (const it of this.items) {
      const b = it.body;
      // pop-in animation after respawn
      if (it.popT < 1) { it.popT = Math.min(1, it.popT + dt * 2.2); if (it.group) dirty.add(it.group); }
      const far = Math.hypot(tp.x - it.home.pos.x, tp.z - it.home.pos.z) > 22;
      if (it.broken) {
        if (this.time - it.brokenAt > 14 && far) { this.respawn(it); if (it.group) dirty.add(it.group); }
        continue;
      }
      const moved = b.position.distanceTo(it.home.pos) > 2.5 || it.crushed;
      if (moved && far && this.time - it.lastTouch > 18 && (b.sleepState === CANNON.Body.SLEEPING || this.time - it.lastTouch > 30)) {
        this.respawn(it);
        if (it.group) dirty.add(it.group);
        continue;
      }
      if (b.position.y < -20) { this.respawn(it); continue; }
      if (it.kind === 'car') {
        it.mesh.position.set(b.position.x, b.position.y, b.position.z);
        it.mesh.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
        if (it.crushAnim !== null && it.crushAnim !== undefined && it.crushAnim < 1) {
          it.crushAnim = Math.min(1, it.crushAnim + dt * 6);
          const e = it.crushAnim;
          const { lower, cabin } = it.parts;
          cabin.scale.y = 1 + (it.crushTarget.cabin - 1) * e;
          cabin.scale.x = 1 + 0.12 * e;
          cabin.position.y = 0.55 - 0.45 * e;
          lower.scale.y = 1 + (it.crushTarget.lower - 1) * e;
          lower.rotation.z = it.crushTarget.tilt * e;
        }
        if (it.popT < 1) { const s = 1 - Math.pow(1 - it.popT, 3); it.mesh.scale.setScalar(s); } else it.mesh.scale.setScalar(1);
        continue;
      }
      if (b.sleepState !== CANNON.Body.SLEEPING || it.popT < 1) { this.writeMatrix(it); dirty.add(it.group); }
    }
    // write matrices for respawned/broken items
    for (const it of this.items) if (it.group && dirty.has(it.group) && (it.broken || it.popT < 1)) this.writeMatrix(it);
    dirty.forEach((g) => { const im = this.groups[g]; if (im) im.instanceMatrix.needsUpdate = true; });
    // also refresh groups after a break
    if (this._needsFull) { this.items.forEach((it) => it.group && this.writeMatrix(it)); Object.values(this.groups).forEach((im) => { im.instanceMatrix.needsUpdate = true; }); this._needsFull = false; }
  }

  markDirtyAll() { this._needsFull = true; }
}

// crates near the bridge ends
const BRIDGE_CRATES = [[120, -48], [120, -32], [215, 120]];
