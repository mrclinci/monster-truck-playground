// Unified input: keyboard, multi-touch on-screen buttons, tilt steering, gamepad.
import { settings } from './settings.js';
import { clamp } from './noise.js';

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = {}; // action -> Set(pointerId)
    this.edges = new Set();
    this.tilt = 0;
    this.tiltActive = false;
    this.enabled = true;
    this.listeners = {};
    window.addEventListener('keydown', (e) => {
      if (e.repeat) { if (this.isGameKey(e.code)) e.preventDefault(); return; }
      if (!this.enabled) return;
      this.keys.add(e.code);
      const map = { KeyJ: 'jump', KeyH: 'horn', KeyR: 'recover', KeyC: 'camera', KeyT: 'truck', Escape: 'menu', KeyP: 'menu' };
      if (map[e.code]) this.press(map[e.code]);
      if (this.isGameKey(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyH') this.emit('hornUp');
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.touch = {}; this.emit('hornUp'); });
    this.onMotion = this.onMotion.bind(this);
  }

  isGameKey(c) {
    return ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(c);
  }

  on(name, fn) { (this.listeners[name] ||= []).push(fn); }
  emit(name, ...a) { (this.listeners[name] || []).forEach((f) => f(...a)); }

  press(action) {
    this.edges.add(action);
    this.emit(action);
    if (action === 'horn') this.emit('hornDown');
  }

  // bind an on-screen button: supports holding and simultaneous touches
  bindButton(el, action, { hold = true } = {}) {
    const set = (this.touch[action] ||= new Set());
    const down = (e) => {
      e.preventDefault();
      if (!this.enabled) return;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (!hold || set.size === 0) this.press(action);
      if (hold) set.add(e.pointerId);
      el.classList.add('down');
    };
    const up = (e) => {
      set.delete(e.pointerId);
      if (set.size === 0) {
        el.classList.remove('down');
        if (action === 'horn') this.emit('hornUp');
      }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  held(action) { return (this.touch[action]?.size || 0) > 0; }

  async enableTilt(on) {
    if (!on) { window.removeEventListener('devicemotion', this.onMotion); this.tiltActive = false; this.tilt = 0; return true; }
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        if (r !== 'granted') return false;
      }
      window.addEventListener('devicemotion', this.onMotion);
      this.tiltActive = true;
      return true;
    } catch (e) { return false; }
  }

  onMotion(e) {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x === null) return;
    const angle = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0;
    let x;
    if (angle === 90) x = g.y; else if (angle === -90 || angle === 270) x = -g.y; else if (angle === 180) x = -g.x; else x = g.x;
    if (!isIOS) x = -x;
    const raw = clamp(x / 4.5, -1, 1);
    const dead = Math.abs(raw) < 0.08 ? 0 : raw;
    this.tilt += (dead - this.tilt) * 0.3;
  }

  // sample per frame
  read() {
    const k = this.keys;
    let steer = 0, throttle = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) steer -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) steer += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) throttle += 1;
    let brake = k.has('KeyS') || k.has('ArrowDown');
    let handbrake = k.has('Space');
    let turbo = k.has('ShiftLeft') || k.has('ShiftRight');
    if (this.held('left')) steer -= 1;
    if (this.held('right')) steer += 1;
    if (this.held('gas')) throttle = 1;
    if (this.held('brake')) brake = true;
    if (this.held('turbo')) turbo = true;
    if (settings.tiltSteering && this.tiltActive && steer === 0) steer = this.tilt;

    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] || 0;
      if (Math.abs(ax) > 0.15) steer = ax;
      const rt = p.buttons[7]?.value || 0, lt = p.buttons[6]?.value || 0;
      if (rt > 0.1) throttle = Math.max(throttle, rt);
      if (lt > 0.3) brake = true;
      if (p.buttons[2]?.pressed || p.buttons[5]?.pressed) turbo = true;
      const edge = (i, a) => {
        const was = this['_gp' + i];
        const now = p.buttons[i]?.pressed;
        if (now && !was) this.press(a);
        if (!now && was && a === 'horn') this.emit('hornUp');
        this['_gp' + i] = now;
      };
      edge(0, 'jump'); edge(1, 'horn'); edge(3, 'recover'); edge(8, 'camera'); edge(9, 'menu');
      break;
    }
    return { steer: clamp(steer, -1, 1), throttle, brake, handbrake, turbo };
  }
}
