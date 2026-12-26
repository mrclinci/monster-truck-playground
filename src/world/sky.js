// Sky dome, sun light with following shadow camera, fog, drifting clouds,
// and distant backdrop mountains.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../noise.js';

export const SUN_DIR = new THREE.Vector3(0.45, 0.8, 0.35).normalize();

export function buildSky(scene, quality) {
  const skyGeo = new THREE.SphereGeometry(1400, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color('#3f9df0') },
      mid: { value: new THREE.Color('#9fd6ff') },
      bottom: { value: new THREE.Color('#e9f6ff') },
      sunDir: { value: SUN_DIR },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunDir; varying vec3 vDir;
      void main(){ float h = vDir.y; vec3 c = mix(bottom, mid, smoothstep(-0.05, 0.25, h)); c = mix(c, top, smoothstep(0.25, 0.9, h));
      float s = max(dot(normalize(vDir), sunDir), 0.0); c += vec3(1.0,0.95,0.8) * (pow(s, 300.0) * 1.2 + pow(s, 12.0) * 0.18);
      gl_FragColor = vec4(c, 1.0); }`,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  scene.fog = new THREE.Fog('#cfe9ff', quality === 'low' ? 140 : 200, quality === 'low' ? 520 : 760);

  const hemi = new THREE.HemisphereLight('#cfe8ff', '#7a9a55', 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3dc', 2.4);
  sun.position.copy(SUN_DIR).multiplyScalar(120);
  const shadowSize = { low: 0, medium: 1024, high: 2048 }[quality];
  if (shadowSize) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    const s = quality === 'high' ? 70 : 55;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 320 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.6;
  }
  scene.add(sun);
  scene.add(sun.target);

  // ---- clouds: instanced puffy clusters
  const r = mulberry32(5);
  const puffs = [];
  for (let i = 0; i < 7; i++) {
    const g = new THREE.IcosahedronGeometry(6 + r() * 6, 1);
    g.translate((i - 3) * 7 + r() * 4, r() * 3, r() * 6 - 3);
    puffs.push(g);
  }
  const cloudGeo = mergeGeometries(puffs);
  cloudGeo.computeVertexNormals();
  const cloudMat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#dfefff', emissiveIntensity: 0.35, flatShading: false });
  const cloudCount = quality === 'low' ? 14 : 26;
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  const cloudData = [];
  const m = new THREE.Matrix4();
  const sv = new THREE.Vector3();
  for (let i = 0; i < cloudCount; i++) {
    const a = r() * Math.PI * 2, d = 120 + r() * 520;
    const c = { x: Math.cos(a) * d, z: Math.sin(a) * d, y: 120 + r() * 70, s: 0.8 + r() * 1.4, rot: r() * 6, speed: 1.5 + r() * 1.5 };
    cloudData.push(c);
  }
  clouds.frustumCulled = false;
  scene.add(clouds);

  // ---- distant backdrop mountains
  const mGeos = [];
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + r() * 0.08;
    const d = 560 + r() * 160;
    const h = 90 + r() * 140;
    const g = new THREE.ConeGeometry(70 + r() * 70, h, 7, 1);
    g.translate(Math.cos(a) * d, h / 2 - 10, Math.sin(a) * d);
    mGeos.push(g);
  }
  const mm = new THREE.Mesh(mergeGeometries(mGeos), new THREE.MeshLambertMaterial({ color: '#8fb4c9', flatShading: true }));
  mm.geometry.computeVertexNormals();
  scene.add(mm);
  const snowGeos = [];
  mGeos.forEach((g) => {
    g.computeBoundingBox();
    const bb = g.boundingBox;
    const h = bb.max.y - bb.min.y;
    if (h < 150) return;
    const rad = (bb.max.x - bb.min.x) / 2 * 0.3;
    const cg = new THREE.ConeGeometry(rad, h * 0.3, 7, 1);
    cg.translate((bb.max.x + bb.min.x) / 2, bb.max.y - h * 0.15 + 0.5, (bb.max.z + bb.min.z) / 2);
    snowGeos.push(cg);
  });
  if (snowGeos.length) scene.add(new THREE.Mesh(mergeGeometries(snowGeos), new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true })));

  return {
    sun,
    update(dt, focus) {
      // keep the shadow camera centred on the truck
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(SUN_DIR, 140);
      sky.position.copy(focus);
      for (let i = 0; i < cloudCount; i++) {
        const c = cloudData[i];
        c.x += c.speed * dt;
        if (c.x > 700) c.x = -700;
        m.makeRotationY(c.rot);
        m.scale(sv.set(c.s, c.s * 0.6, c.s));
        m.setPosition(c.x, c.y, c.z);
        clouds.setMatrixAt(i, m);
      }
      clouds.instanceMatrix.needsUpdate = true;
    },
  };
}
