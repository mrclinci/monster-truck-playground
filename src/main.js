import './style.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { settings, setSetting, effective, resolvedGraphics, device, onSettingChange } from './settings.js';
import { createWorld } from './physics.js';
import { buildTerrain } from './world/terrain.js';
import { buildSky } from './world/sky.js';
import { buildStructures } from './world/structures.js';
import { buildNature } from './world/nature.js';
import { buildWater } from './world/water.js';
import { Destructibles } from './world/destructibles.js';
import { Particles, Debris } from './fx/particles.js';
import { Truck } from './vehicle/truck.js';
import { TRUCKS } from './vehicle/truckModels.js';
import { CameraRig } from './camera.js';
import { Input } from './input.js';
import { UI } from './ui/ui.js';
import { audio } from './audio.js';

const loadFill = document.getElementById('load-fill');
let tMark = performance.now();
const timings = [];
const progress = (p) => {
  const now = performance.now();
  timings.push(`${Math.round(p * 100)}%:${Math.round(now - tMark)}ms`);
  tMark = now;
  loadFill.style.width = `${Math.round(p * 100)}%`;
  if (p >= 1) console.debug('[load]', timings.join(' '));
};
const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

async function start() {
  const quality = resolvedGraphics();
  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const maxPR = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1);
  const minPR = 0.55;
  let pixelRatio = device.isMobile ? Math.min(maxPR, 1.25) : maxPR;
  renderer.setPixelRatio(pixelRatio);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 1600);

  // soft image-based lighting so paint and chrome have nice reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3;
  pmrem.dispose();

  const world = createWorld();
  progress(0.1); await frame();
  buildTerrain(scene, world, quality);
  progress(0.3); await frame();
  const sky = buildSky(scene, quality);
  const water = buildWater(scene);
  progress(0.4); await frame();
  buildStructures({ scene, world, quality });
  progress(0.55); await frame();
  const nature = buildNature(scene, world, quality);
  progress(0.75); await frame();

  const particles = new Particles(scene, quality === 'low' ? 900 : quality === 'medium' ? 1600 : 2600);
  const debris = new Debris(scene, quality === 'low' ? 120 : 240, quality !== 'low');
  const truck = new Truck({ scene, world, particles });
  truck.shadows = quality !== 'low';
  truck.setModel(settings.truck % TRUCKS.length);
  truck.place(0, 46, Math.PI);
  const props = new Destructibles({ scene, world, particles, debris, truckRef: () => truck, quality });
  progress(0.9); await frame();

  const rig = new CameraRig(camera, world);
  const input = new Input();

  // ---------- game state
  let mode = 'menu'; // menu | play
  let started = false;
  const applyFx = () => {
    const s = settings.reducedEffects ? 0.35 : 1;
    particles.scale = s; debris.scale = s;
  };
  applyFx();

  const ui = new UI(document.getElementById('ui'), {
    input,
    onPlay: () => {
      audio.init();
      if (!started) { started = true; }
      mode = 'play';
      ui.show(null);
      ui.layoutHUD();
      rig.snap();
    },
    onTruck: (i) => { swapTruck(i, false); },
    onSetting: (key) => {
      if (key === 'volume' || key === 'muteAll' || key === 'engineSound' || key === '*') audio.applyVolume();
      if (key === 'reducedEffects' || key === '*') applyFx();
      if (key === 'graphics') ui.toast('New graphics apply after reload', 'sparkle', 2200);
      ui.layoutHUD();
    },
  });
  ui.show('main');

  function swapTruck(i, toastIt = true) {
    const t = TRUCKS[i];
    truck.setModel(i);
    setSetting('truck', i);
    const p = truck.body.position;
    particles.burst(p.x, p.y, p.z, 30, { color: [1, 0.95, 0.7], size: 1, life: 1, gravity: -1, drag: 2, alpha: 0.7 }, 5, 3);
    audio.chime();
    if (toastIt) ui.toast(t.name, null, 1400);
  }

  const openMenu = () => {
    if (mode !== 'play') { if (ui.current && ui.current !== 'main') ui.show('main'); return; }
    mode = 'menu';
    audio.hornOff();
    ui.setPlayLabel(true);
    ui.show('main');
  };
  input.on('menu', openMenu);
  input.on('jump', () => { if (mode === 'play') truck.jump(); });
  input.on('recover', () => { if (mode === 'play') truck.recover(); });
  input.on('camera', () => {
    if (mode !== 'play') return;
    const order = ['chase', 'wide', 'driver'];
    const next = order[(order.indexOf(settings.cameraMode) + 1) % order.length];
    setSetting('cameraMode', next);
    rig.snap();
    ui.toast({ chase: 'Chase camera', wide: 'Wide camera', driver: 'Driver camera' }[next], 'camera', 1200);
  });
  input.on('truck', () => { if (mode === 'play') swapTruck((settings.truck + 1) % TRUCKS.length); });
  input.on('hornDown', () => { if (mode === 'play') { audio.init(); audio.hornOn(); } });
  input.on('hornUp', () => audio.hornOff());
  // first interaction unlocks audio (iOS)
  const unlock = () => { audio.init(); };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
  document.addEventListener('visibilitychange', () => audio.suspendIfHidden(document.hidden));
  // prevent iOS pinch zoom / double tap
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());
  if (settings.tiltSteering) input.enableTilt(true);

  truck.events.onLand = (t, strength, air) => {
    audio.land(strength);
    rig.landed(strength);
    const p = t.body.position;
    const n = Math.round(10 + strength * 26);
    particles.burst(p.x, p.y - 1.9, p.z, n, { color: [0.86, 0.77, 0.6], size: 1.6, life: 1.3, grow: 2.4, drag: 2.2, alpha: 0.45 }, 6 + strength * 6, 1.2);
    if (t.inWater > 0) { audio.splash(strength + 0.3); particles.burst(p.x, p.y - 1.5, p.z, 40, { color: [0.85, 0.95, 1], size: 0.9, life: 1, gravity: 14, drag: 0.6, alpha: 0.8 }, 5, 9); }
    if (t.inMud > 0) particles.burst(p.x, p.y - 1.6, p.z, 30, { color: [0.36, 0.24, 0.13], size: 0.6, life: 1.1, gravity: 16, drag: 0.4, alpha: 0.95 }, 6, 7);
  };
  let wasInWater = false;

  // ---------- resize / quality
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    particles.setViewport(h * pixelRatio);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  resize();

  // adaptive resolution
  let fpsAcc = 0, fpsFrames = 0, goodTime = 0;
  function adaptResolution(dt) {
    fpsAcc += dt; fpsFrames++;
    if (fpsAcc < 1) return;
    const avg = fpsAcc / fpsFrames;
    fpsAcc = 0; fpsFrames = 0;
    if (avg > 1 / 48 && pixelRatio > minPR) {
      pixelRatio = Math.max(minPR, pixelRatio - 0.1); renderer.setPixelRatio(pixelRatio); resize(); goodTime = 0;
    } else if (avg < 1 / 58) {
      goodTime += 1;
      if (goodTime > 4 && pixelRatio < maxPR) { pixelRatio = Math.min(maxPR, pixelRatio + 0.1); renderer.setPixelRatio(pixelRatio); resize(); goodTime = 0; }
    } else goodTime = 0;
  }

  // ---------- main loop
  const STEP = 1 / 60;
  let acc = 0, last = performance.now(), time = 0;
  const idleInput = { steer: 0, throttle: 0, brake: false, handbrake: false, turbo: false };
  let prevTurbo = false;
  // debug handle for testing in the console
  window.__mtp = {
    truck, world, props, rig, settings, camera, scene, renderer, input,
    // deterministic stepping helpers for automated testing
    sim(sec, inp = {}) {
      for (let i = 0; i < sec * 60; i++) {
        truck.physicsStep(STEP, { ...idleInput, ...inp }); world.step(STEP); props.update(STEP);
      }
    },
    state(label = '') {
      const p = truck.body.position, q = truck.body.quaternion;
      const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
      return `${label} (${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}) vF=${truck.forwardSpeed.toFixed(1)} g=${truck.grounded} upY=${upY.toFixed(2)} yaw=${truck.yaw().toFixed(2)} rec=${!!truck.recovering}`;
    },
  };

  function loop(now) {
    requestAnimationFrame(loop);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    time += dt;

    const playing = mode === 'play';
    const inp = playing ? input.read() : idleInput;
    if (playing && inp.turbo && !prevTurbo) audio.turboStart();
    prevTurbo = inp.turbo;
    if (window.__mtpForce) Object.assign(inp, window.__mtpForce);

    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 4) {
      truck.physicsStep(STEP, inp);
      world.step(STEP);
      acc -= STEP; steps++;
    }
    if (steps === 4) acc = 0;
    const alpha = acc / STEP;

    truck.updateVisual(alpha, dt);
    truck.updateEffects(dt);
    props.update(dt);
    particles.update(dt);
    debris.update(dt);
    nature.update(time);
    water.update(time);

    const inWater = truck.inWater > 0;
    if (inWater && !wasInWater && truck.speed > 4) {
      audio.splash(truck.speed / 20);
      const p = truck.body.position;
      particles.burst(p.x, p.y - 1.4, p.z, 34, { color: [0.85, 0.95, 1], size: 0.9, life: 1, gravity: 14, drag: 0.6, alpha: 0.8 }, 5, 8);
    }
    wasInWater = inWater;

    const camMode = mode === 'play' ? settings.cameraMode : ui.current === 'garage' ? 'garage' : 'menu';
    rig.update(dt, truck, {
      mode: camMode,
      distance: settings.cameraDistance,
      reduced: settings.reducedCamera,
      reducedFx: settings.reducedEffects,
      turbo: inp.turbo && truck.speed > 5,
    });
    // hide own truck in driver view? keep visible (hood is nice), but hide cab interior clutter
    sky.update(dt, truck.model.root.position);

    audio.update(dt, {
      active: true,
      rpm: Math.abs(truck.forwardSpeed) / 30 + (truck.grounded === 0 ? Math.abs(truck.throttle) * 0.3 : 0),
      throttle: Math.abs(truck.throttle),
      speed: truck.speed,
      grounded: truck.grounded / 4,
      turbo: inp.turbo,
      water: truck.inWater,
      mud: truck.inMud,
      airborne: truck.grounded === 0,
    });

    renderer.render(scene, camera);
    adaptResolution(dt);
  }

  progress(1);
  await frame();
  document.getElementById('loading').classList.add('hide');
  requestAnimationFrame(loop);
}

start().catch((e) => {
  console.error(e);
  const t = document.querySelector('.load-text');
  if (t) t.textContent = 'Oops — please reload the page.';
});
