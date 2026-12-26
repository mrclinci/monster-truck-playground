// Procedural monster truck models. Local frame: +z forward, +y up, +x left/right.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { liveryTexture, tireTexture } from '../textures.js';
import { mergeChildren } from '../mergeUtil.js';

export const TRUCKS = [
  { id: 'flame', name: 'Red Flame', base: '#e52d27', accent: '#ffb300', accent2: '#ffffff', rim: '#ffd23f', icon: '🔥' },
  { id: 'shark', name: 'Blue Shark', base: '#1f7ae0', accent: '#eaf6ff', accent2: '#0b3b7a', rim: '#d9e9ff', icon: '🦈' },
  { id: 'dino', name: 'Green Dino', base: '#3fae3a', accent: '#2a7d2a', accent2: '#f5d76e', rim: '#f5d76e', icon: '🦖' },
  { id: 'thunder', name: 'Black Thunder', base: '#22252b', accent: '#ffd400', accent2: '#ffd400', rim: '#ffd400', icon: '⚡' },
  { id: 'tiger', name: 'Orange Tiger', base: '#ff8a1c', accent: '#1b1b1b', accent2: '#ffffff', rim: '#ffffff', icon: '🐯' },
  { id: 'galaxy', name: 'Purple Galaxy', base: '#7a3cff', accent: '#ffe8a3', accent2: '#5ef2ff', rim: '#5ef2ff', icon: '🌌' },
];

export const WHEEL_RADIUS = 1.08;
export const WHEEL_WIDTH = 0.95;
export const WHEEL_POS = [ // mount points (x, y, z) local to chassis body
  [1.72, -0.3, 1.9], [-1.72, -0.3, 1.9], [1.72, -0.3, -1.85], [-1.72, -0.3, -1.85],
];

let tireGeoCache = null;
function tireGeometry() {
  if (tireGeoCache) return tireGeoCache;
  const R = WHEEL_RADIUS, W = WHEEL_WIDTH;
  const pts = [];
  const inner = R * 0.56;
  pts.push(new THREE.Vector2(inner, -W / 2));
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * Math.PI;
    const bulge = R - 0.22 + Math.cos(a) * 0.22;
    pts.push(new THREE.Vector2(bulge, Math.sin(a) * (W / 2)));
  }
  pts.push(new THREE.Vector2(inner, W / 2));
  const lathe = new THREE.LatheGeometry(pts, 28);
  lathe.rotateZ(Math.PI / 2); // axis along x
  // chunky lugs
  const lugs = [];
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(W * 0.42, 0.16, 0.32);
      g.rotateY(side * 0.45);
      g.translate(side * W * 0.22, R - 0.02, 0);
      g.rotateX(a + (side > 0 ? 0.17 : 0));
      lugs.push(g);
    }
  }
  const lugGeo = mergeGeometries(lugs);
  // drop uv mismatch by converting lathe to non-indexed with same attributes
  const l2 = lathe.toNonIndexed();
  const lg2 = lugGeo.toNonIndexed();
  tireGeoCache = { tire: l2, lugs: lg2 };
  return tireGeoCache;
}

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1, ...opts });
}

function makeWheel(def, mats) {
  const { tire, lugs } = tireGeometry();
  const spin = new THREE.Group();
  const t = new THREE.Mesh(tire, mats.tire);
  const l = new THREE.Mesh(lugs, mats.lug);
  t.castShadow = l.castShadow = true;
  spin.add(t, l);
  // rim: dish + spokes + hub
  const rimGeo = new THREE.CylinderGeometry(WHEEL_RADIUS * 0.56, WHEEL_RADIUS * 0.56, WHEEL_WIDTH * 0.7, 20, 1, true);
  rimGeo.rotateZ(Math.PI / 2);
  spin.add(new THREE.Mesh(rimGeo, mats.rimDark));
  for (const side of [-1, 1]) {
    const face = new THREE.CircleGeometry(WHEEL_RADIUS * 0.56, 20);
    face.rotateY(side * Math.PI / 2);
    face.translate(side * WHEEL_WIDTH * 0.33, 0, 0);
    spin.add(new THREE.Mesh(face, mats.rimDark));
    for (let k = 0; k < 6; k++) {
      const sp = new THREE.BoxGeometry(0.1, WHEEL_RADIUS * 0.95, 0.16);
      sp.rotateX((k / 6) * Math.PI);
      sp.translate(side * WHEEL_WIDTH * 0.36, 0, 0);
      const m = new THREE.Mesh(sp, mats.rim);
      spin.add(m);
    }
    const hub = new THREE.CylinderGeometry(0.2, 0.26, 0.2, 12);
    hub.rotateZ(Math.PI / 2);
    hub.translate(side * WHEEL_WIDTH * 0.42, 0, 0);
    spin.add(new THREE.Mesh(hub, mats.chrome));
    const ring = new THREE.TorusGeometry(WHEEL_RADIUS * 0.5, 0.05, 6, 24);
    ring.rotateY(Math.PI / 2);
    ring.translate(side * WHEEL_WIDTH * 0.36, 0, 0);
    spin.add(new THREE.Mesh(ring, mats.rim));
  }
  mergeChildren(spin);
  const pivot = new THREE.Group();
  pivot.add(spin);
  return { pivot, spin };
}

export function buildTruckModel(index) {
  const def = TRUCKS[index];
  const tex = tireTexture();
  const mats = {
    body: std(def.base, { map: liveryTexture(def.id, def.base, def.accent, def.accent2), roughness: 0.35, metalness: 0.25 }),
    plain: std(def.base, { roughness: 0.35, metalness: 0.25 }),
    accent: std(def.accent, { roughness: 0.4 }),
    accent2: std(def.accent2, { roughness: 0.4 }),
    tire: new THREE.MeshStandardMaterial({ color: '#2a2a2a', map: tex, roughness: 0.95 }),
    lug: new THREE.MeshStandardMaterial({ color: '#1e1e1e', roughness: 0.95 }),
    rim: std(def.rim, { metalness: 0.5, roughness: 0.3 }),
    rimDark: std('#3a3d44', { metalness: 0.4, roughness: 0.5 }),
    chrome: std('#dfe6ee', { metalness: 0.9, roughness: 0.2 }),
    frame: std('#3b3f47', { metalness: 0.5, roughness: 0.5 }),
    spring: std(def.accent2 === '#ffffff' ? def.rim : def.accent2, { metalness: 0.4, roughness: 0.4 }),
    glass: std('#1c2b3a', { metalness: 0.6, roughness: 0.1, emissive: '#0c1a26', emissiveIntensity: 0.4 }),
    head: new THREE.MeshStandardMaterial({ color: '#fffbe6', emissive: '#fff1b8', emissiveIntensity: 1.2 }),
    brake: new THREE.MeshStandardMaterial({ color: '#ff3b3b', emissive: '#ff2020', emissiveIntensity: 0.25 }),
    white: std('#ffffff'),
    black: std('#151515'),
  };
  const root = new THREE.Group();
  const body = new THREE.Group(); // lifts with chassis roll
  root.add(body);
  const add = (geo, mat, parent = body) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

  // ---- chassis frame
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.22, 0.3, 4.8), mats.frame).position.set(s * 0.65, -0.25, 0);
  for (const z of [-1.85, 0, 1.9]) add(new THREE.BoxGeometry(1.6, 0.2, 0.22), mats.frame).position.set(0, -0.25, z);
  // driveshaft + engine block
  const ds = add(new THREE.CylinderGeometry(0.1, 0.1, 3.6, 8), mats.chrome); ds.rotation.x = Math.PI / 2; ds.position.set(0, -0.45, 0);
  add(new THREE.BoxGeometry(0.9, 0.5, 0.9), mats.frame).position.set(0, -0.45, 0.6);
  // roll cage under body (visible gaps)
  for (const s of [-1, 1]) for (const z of [-1.2, 1.2]) {
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 6), mats.spring).position.set(s * 0.9, 0.1, z);
  }

  // ---- body by theme
  const lower = add(new RoundedBoxGeometry(2.7, 0.75, 4.9, 3, 0.25), mats.body);
  lower.position.set(0, 0.65, 0);
  // fenders (flared arches over each wheel)
  const fenderGeo = new THREE.CylinderGeometry(1.34, 1.34, 0.9, 20, 1, true, 0.15, Math.PI - 0.3);
  fenderGeo.rotateZ(Math.PI / 2);
  const fenderMat = mats.plain.clone(); fenderMat.side = THREE.DoubleSide;
  for (const sd of [-1, 1]) for (const z of [1.9, -1.85]) {
    const f = add(fenderGeo, fenderMat);
    f.position.set(sd * 1.72, -0.55, z);
  }
  const cab = add(new RoundedBoxGeometry(2.3, 1.05, 2.0, 3, 0.28), mats.body);
  cab.position.set(0, 1.5, -0.3);
  // windows
  const ws = add(new THREE.BoxGeometry(2.0, 0.65, 0.05), mats.glass); ws.position.set(0, 1.62, 0.71); ws.rotation.x = -0.25;
  const rw = add(new THREE.BoxGeometry(1.9, 0.55, 0.05), mats.glass); rw.position.set(0, 1.62, -1.31);
  for (const s of [-1, 1]) {
    const sw = add(new THREE.BoxGeometry(0.05, 0.55, 1.5), mats.glass); sw.position.set(s * 1.16, 1.62, -0.3);
  }
  // hood + grille + headlights + bumpers
  const hood = add(new RoundedBoxGeometry(2.5, 0.35, 1.8, 2, 0.15), mats.plain); hood.position.set(0, 1.12, 1.5);
  add(new THREE.BoxGeometry(1.6, 0.5, 0.1), mats.chrome).position.set(0, 0.8, 2.47);
  for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(1.5, 0.05, 0.12), mats.black).position.set(0, 0.62 + i * 0.12, 2.5);
  for (const s of [-1, 1]) {
    const hl = add(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 14), mats.head); hl.rotation.x = Math.PI / 2; hl.position.set(s * 1.05, 0.85, 2.47);
    const bl = add(new THREE.BoxGeometry(0.4, 0.25, 0.08), mats.brake); bl.position.set(s * 1.05, 0.8, -2.47);
  }
  add(new THREE.BoxGeometry(2.8, 0.25, 0.3), mats.chrome).position.set(0, 0.25, 2.55);
  add(new THREE.BoxGeometry(2.8, 0.25, 0.3), mats.chrome).position.set(0, 0.25, -2.55);
  // exhaust stacks behind cab
  const exhausts = [];
  for (const s of [-1, 1]) {
    const ex = add(new THREE.CylinderGeometry(0.12, 0.14, 1.5, 10), mats.chrome);
    ex.position.set(s * 1.0, 2.0, -1.45);
    exhausts.push(new THREE.Vector3(s * 1.0, 2.8, -1.45));
  }

  // theme decorations
  const id = def.id;
  if (id === 'flame') {
    // bed + roll bar + hood scoop
    add(new THREE.BoxGeometry(2.3, 0.4, 1.4), mats.black).position.set(0, 1.1, -1.75);
    const bar = add(new THREE.TorusGeometry(1.0, 0.09, 6, 16, Math.PI), mats.chrome); bar.position.set(0, 1.2, -1.6);
    add(new RoundedBoxGeometry(0.9, 0.35, 0.9, 2, 0.1), mats.chrome).position.set(0, 1.4, 1.5);
  } else if (id === 'shark') {
    const fin = new THREE.Shape(); fin.moveTo(0, 0); fin.lineTo(-1.2, 0); fin.quadraticCurveTo(-1.1, 0.6, -1.6, 1.4); fin.quadraticCurveTo(-0.4, 0.7, 0, 0);
    const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.16, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 });
    fg.rotateY(-Math.PI / 2); fg.translate(0.08, 0, 0);
    add(fg, mats.plain).position.set(0, 2.0, 0.1);
    const tail = add(fg.clone(), mats.plain); tail.position.set(0, 1.0, -2.0); tail.scale.set(1, 0.8, 0.7);
    // teeth
    for (let i = 0; i < 9; i++) {
      const t = add(new THREE.ConeGeometry(0.09, 0.28, 4), mats.white);
      t.position.set(-1.0 + i * 0.25, 0.48, 2.55); t.rotation.x = Math.PI;
    }
    for (const s of [-1, 1]) {
      add(new THREE.SphereGeometry(0.2, 12, 10), mats.white).position.set(s * 0.8, 1.35, 2.25);
      add(new THREE.SphereGeometry(0.1, 10, 8), mats.black).position.set(s * 0.82, 1.38, 2.42);
      // side fins
      const sf = add(new THREE.ConeGeometry(0.25, 1.0, 4), mats.plain); sf.position.set(s * 1.45, 0.6, 0.5); sf.rotation.set(0.0, 0, s * -1.8);
    }
  } else if (id === 'dino') {
    for (let i = 0; i < 8; i++) {
      const sp = add(new THREE.ConeGeometry(0.22, 0.6 - Math.abs(i - 3) * 0.05, 5), mats.accent2);
      sp.position.set(0, i < 4 ? 2.1 : 1.15, 0.6 - i * 0.45);
    }
    const tail = add(new THREE.ConeGeometry(0.45, 2.2, 8), mats.plain);
    tail.rotation.x = -Math.PI / 2 - 0.35; tail.position.set(0, 1.2, -3.2);
    for (const s of [-1, 1]) {
      add(new THREE.SphereGeometry(0.24, 12, 10), mats.accent2).position.set(s * 0.75, 1.42, 2.2);
      add(new THREE.SphereGeometry(0.12, 10, 8), mats.black).position.set(s * 0.77, 1.45, 2.4);
      add(new THREE.SphereGeometry(0.06, 6, 6), mats.white).position.set(s * 0.73, 1.5, 2.46);
    }
    for (let i = 0; i < 8; i++) {
      const t = add(new THREE.ConeGeometry(0.1, 0.3, 4), mats.white);
      t.position.set(-0.95 + i * 0.27, 0.95, 2.48); t.rotation.x = Math.PI;
    }
  } else if (id === 'thunder') {
    // light bar (steady glow, never flashing) + spoiler
    add(new THREE.BoxGeometry(1.9, 0.18, 0.3), mats.black).position.set(0, 2.1, 0.45);
    for (let i = 0; i < 4; i++) {
      const l = add(new THREE.BoxGeometry(0.32, 0.12, 0.08), mats.head);
      l.position.set(-0.7 + i * 0.47, 2.1, 0.62);
    }
    add(new THREE.BoxGeometry(2.6, 0.08, 0.6), mats.accent).position.set(0, 1.8, -2.25);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.08, 0.6, 0.4), mats.accent).position.set(s * 1.0, 1.5, -2.25);
  } else if (id === 'tiger') {
    for (const s of [-1, 1]) {
      const ear = add(new THREE.ConeGeometry(0.35, 0.55, 4), mats.plain); ear.position.set(s * 0.75, 2.25, -0.1); ear.rotation.y = Math.PI / 4;
      const inner = add(new THREE.ConeGeometry(0.2, 0.35, 4), mats.accent2); inner.position.set(s * 0.75, 2.2, 0.06); inner.rotation.y = Math.PI / 4;
      add(new THREE.SphereGeometry(0.22, 12, 10), mats.accent2).position.set(s * 0.7, 1.34, 2.25);
      add(new THREE.SphereGeometry(0.11, 10, 8), mats.black).position.set(s * 0.72, 1.36, 2.43);
      for (let k = 0; k < 3; k++) {
        const w = add(new THREE.BoxGeometry(0.7, 0.03, 0.03), mats.black);
        w.position.set(s * 0.6, 1.0 + k * 0.08, 2.5); w.rotation.z = s * (k - 1) * 0.2;
      }
    }
    add(new THREE.SphereGeometry(0.18, 10, 8), mats.black).position.set(0, 1.15, 2.45);
    const tail = add(new THREE.TorusGeometry(0.6, 0.12, 6, 14, Math.PI * 1.2), mats.plain);
    tail.position.set(0, 1.6, -2.6); tail.rotation.y = Math.PI / 2;
  } else if (id === 'galaxy') {
    const ring = add(new THREE.TorusGeometry(1.0, 0.07, 6, 30), mats.accent2);
    ring.position.set(0, 2.35, -0.3); ring.rotation.x = Math.PI / 2 - 0.3;
    const orb = add(new THREE.SphereGeometry(0.42, 18, 14), std('#c9a7ff', { emissive: '#7a3cff', emissiveIntensity: 0.5 }));
    orb.position.set(0, 2.35, -0.3);
    for (const s of [-1, 1]) {
      const fin = add(new THREE.BoxGeometry(0.1, 0.9, 1.0), mats.accent2);
      fin.position.set(s * 1.2, 1.4, -2.2); fin.rotation.z = s * 0.4;
    }
    const ant = add(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6), mats.chrome); ant.position.set(0.8, 2.5, -1.0);
    add(new THREE.OctahedronGeometry(0.2), std('#ffe8a3', { emissive: '#ffd24a', emissiveIntensity: 0.8 })).position.set(0.8, 3.05, -1.0);
  }

  mergeChildren(body);

  // ---- wheels, axles and shocks (positioned every frame)
  const wheels = WHEEL_POS.map((wp) => {
    const w = makeWheel(def, mats);
    root.add(w.pivot);
    // shock absorber: spring (stretched), from frame to hub
    const shock = new THREE.Group();
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1, 10), mats.spring);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 6), mats.chrome);
    coil.scale.set(1, 0.6, 1); coil.position.y = 0.2;
    shock.add(coil, rod);
    root.add(shock);
    // trailing arm
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1), mats.frame);
    root.add(arm);
    return { ...w, shock, coil, rod, arm, mount: new THREE.Vector3(wp[0] * 0.55, wp[1] + 0.25, wp[2]) };
  });
  // axles (one per pair)
  const axles = [0, 2].map(() => {
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 10), mats.frame);
    a.castShadow = true;
    root.add(a);
    return a;
  });

  return { root, body, wheels, axles, mats, exhausts, def };
}
