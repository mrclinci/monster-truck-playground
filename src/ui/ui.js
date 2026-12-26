// Menus + in-game HUD. Big icons, minimal text, no scores, no failure messages.
import { settings, setSetting, resetSettings, effective, device } from '../settings.js';
import { TRUCKS } from '../vehicle/truckModels.js';
import { audio } from '../audio.js';
import { ICON } from './icons.js';

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  children.flat().forEach((c) => { if (c != null) el.append(c.nodeType ? c : document.createTextNode(c)); });
  return el;
}
const icon = (name) => { const s = h('span', { html: ICON[name] || '' }); return s.firstChild; };

export class UI {
  constructor(root, { input, onPlay, onMenu, onTruck, onSetting }) {
    this.root = root; this.input = input;
    this.cb = { onPlay, onMenu, onTruck, onSetting };
    this.screens = {};
    this.playing = false;
    this.buildMain();
    this.buildGarage();
    this.buildSettings();
    this.buildAccess();
    this.buildHUD();
    this.toastEl = h('div', { class: 'toast passthru' });
    this.rotateHint = h('div', { class: 'rotate-hint passthru' }, 'Turn your tablet sideways for the biggest playground!');
    root.append(this.toastEl, this.rotateHint);
    if (device.isTouch) this.rotateHint.classList.add('on');
  }

  click() { audio.init(); audio.click(); }

  show(name) {
    Object.entries(this.screens).forEach(([k, el]) => el.classList.toggle('show', k === name));
    this.current = name;
    this.hud.classList.toggle('show', name === null);
    if (name === 'garage') this.refreshGarage();
    if (name === 'settings' || name === 'access') this.refreshRows();
  }

  toast(text, iconName, ms = 1600) {
    this.toastEl.innerHTML = '';
    if (iconName) this.toastEl.append(icon(iconName));
    this.toastEl.append(text);
    this.toastEl.classList.add('show');
    clearTimeout(this._tt);
    this._tt = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  // ---------------- main menu
  buildMain() {
    this.playBtn = h('button', { class: 'btn big', onclick: () => { this.click(); this.cb.onPlay(); } }, icon('play'), h('span', {}, 'PLAY'));
    const el = h('div', { class: 'screen' },
      h('div', { class: 'menu-col' },
        h('div', { class: 'title' }, 'MONSTER TRUCK', h('small', {}, 'PLAYGROUND')),
        this.playBtn,
        h('div', { class: 'menu-row' },
          h('button', { class: 'btn orange', onclick: () => { this.click(); this.show('garage'); } }, icon('truck'), 'CHOOSE TRUCK'),
          h('button', { class: 'btn purple', onclick: () => { this.click(); this.show('settings'); } }, icon('gear'), 'SETTINGS'),
          h('button', { class: 'btn', onclick: () => { this.click(); this.show('access'); } }, icon('access'), 'ACCESSIBILITY'),
        ),
      ));
    this.root.append(el);
    this.screens.main = el;
  }

  setPlayLabel(resume) { this.playBtn.querySelector('span').textContent = resume ? 'KEEP PLAYING' : 'PLAY'; }

  // ---------------- garage
  buildGarage() {
    this.gName = h('div', { class: 'name' });
    this.gDots = h('div', { class: 'dots' });
    TRUCKS.forEach((t, i) => {
      const d = h('div', { class: 'dot', style: `background:${t.base}`, title: t.name, onclick: () => { this.click(); this.pickTruck(i); } }, t.icon);
      this.gDots.append(d);
    });
    const prev = h('button', { class: 'btn', 'aria-label': 'Previous truck', onclick: () => { this.click(); this.pickTruck((settings.truck + TRUCKS.length - 1) % TRUCKS.length); } }, icon('left'));
    const next = h('button', { class: 'btn', 'aria-label': 'Next truck', onclick: () => { this.click(); this.pickTruck((settings.truck + 1) % TRUCKS.length); } }, icon('right'));
    prev.style.pointerEvents = next.style.pointerEvents = 'auto';
    const el = h('div', { class: 'screen', style: 'background:none' },
      h('div', { class: 'garage' },
        this.gName,
        h('div', { class: 'arrows' }, prev, next),
        h('div', { class: 'menu-col' },
          this.gDots,
          h('div', { class: 'menu-row' },
            h('button', { class: 'btn white small', onclick: () => { this.click(); this.show(this.playing ? 'main' : 'main'); } }, icon('back'), 'BACK'),
            h('button', { class: 'btn big', onclick: () => { this.click(); this.cb.onPlay(); } }, icon('play'), "LET'S GO!"),
          ),
        ),
      ));
    this.root.append(el);
    this.screens.garage = el;
  }

  pickTruck(i) {
    setSetting('truck', i);
    this.cb.onTruck(i);
    this.refreshGarage();
  }

  refreshGarage() {
    const t = TRUCKS[settings.truck];
    this.gName.textContent = `${t.icon} ${t.name}`;
    [...this.gDots.children].forEach((d, i) => d.classList.toggle('on', i === settings.truck));
  }

  // ---------------- rows
  toggleRow(key, label, sub, iconName, { feature = false, onchange } = {}) {
    const sw = h('button', { class: 'switch', 'aria-label': label, role: 'switch' });
    sw.addEventListener('click', async () => {
      this.click();
      const v = !settings[key];
      if (onchange) { const ok = await onchange(v); if (ok === false) return; }
      setSetting(key, v);
      this.cb.onSetting(key, v);
      this.refreshRows();
    });
    const viaEasy = ['autoAccelerate', 'assistSteering', 'brakeAssist', 'simplifiedControls'].includes(key);
    this.rows.push(() => {
      const forced = viaEasy && settings.easyMode;
      const on = !!settings[key] || forced;
      sw.classList.toggle('on', on);
      sw.style.opacity = forced ? 0.55 : 1;
      sw.disabled = forced;
      sw.setAttribute('aria-checked', on);
    });
    return h('div', { class: 'row' + (feature ? ' feature' : '') }, h('div', { class: 'lbl' }, icon(iconName), h('div', {}, label, sub ? h('span', { class: 'sub' }, sub) : null)), sw);
  }

  sliderRow(key, label, iconName, min, max, step) {
    const r = h('input', { type: 'range', min, max, step });
    r.addEventListener('input', () => { setSetting(key, parseFloat(r.value)); this.cb.onSetting(key, parseFloat(r.value)); });
    r.addEventListener('change', () => this.click());
    this.rows.push(() => { r.value = settings[key]; });
    return h('div', { class: 'row' }, h('div', { class: 'lbl' }, icon(iconName), label), r);
  }

  segRow(key, label, iconName, options) {
    const seg = h('div', { class: 'seg' });
    options.forEach(([v, text]) => {
      const b = h('button', { onclick: () => { this.click(); setSetting(key, v); this.cb.onSetting(key, v); this.refreshRows(); } }, text);
      b.dataset.v = v;
      seg.append(b);
    });
    this.rows.push(() => [...seg.children].forEach((b) => b.classList.toggle('on', b.dataset.v === String(settings[key]))));
    return h('div', { class: 'row' }, h('div', { class: 'lbl' }, icon(iconName), label), seg);
  }

  refreshRows() { this.rows.forEach((f) => f()); }

  panel(title, iconName, rows, extraFooter = []) {
    return h('div', { class: 'screen' },
      h('div', { class: 'panel' },
        h('h2', {}, icon(iconName), title),
        h('div', { class: 'scroll' }, ...rows),
        h('div', { class: 'footer' },
          h('button', { class: 'btn white small', onclick: () => { this.click(); this.show('main'); } }, icon('back'), 'BACK'),
          ...extraFooter,
          h('button', { class: 'btn small', onclick: () => { this.click(); this.cb.onPlay(); } }, icon('play'), 'PLAY'),
        )));
  }

  buildSettings() {
    this.rows = this.rows || [];
    const fsBtn = h('button', { class: 'btn small orange', onclick: () => { this.click(); toggleFullscreen(); } }, icon('fullscreen'), 'FULL SCREEN');
    const el = this.panel('Settings', 'gear', [
      this.segRow('graphics', 'Graphics', 'sparkle', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]),
      this.segRow('cameraMode', 'Camera', 'camera', [['chase', 'Chase'], ['wide', 'Wide'], ['driver', 'Driver']]),
      this.sliderRow('cameraDistance', 'Camera distance', 'zoom', 0, 1, 0.01),
      this.sliderRow('volume', 'Volume', 'sound', 0, 1, 0.01),
      this.segRow('touchControls', 'Driving buttons', 'hand', [['auto', 'Auto'], ['always', 'Show'], ['hidden', 'Hide']]),
      this.toggleRow('tiltSteering', 'Tilt to steer', 'Tip the tablet left and right', 'tilt', {
        onchange: async (v) => { const ok = await this.input.enableTilt(v); if (!ok) this.toast('Tilt is not available here', 'tilt'); return ok; },
      }),
    ], [fsBtn, h('button', { class: 'btn small red', onclick: () => { this.click(); resetSettings(); this.cb.onSetting('*'); this.refreshRows(); this.toast('Settings reset', 'gear'); } }, icon('reset'), 'RESET')]);
    this.root.append(el);
    this.screens.settings = el;
  }

  buildAccess() {
    this.rows = this.rows || [];
    const el = this.panel('Accessibility', 'access', [
      this.toggleRow('easyMode', 'Easy Mode', 'The truck drives itself — just steer!', 'star', { feature: true }),
      this.toggleRow('autoAccelerate', 'Automatic driving', 'No need to hold the gas', 'gas'),
      this.toggleRow('assistSteering', 'Steering helper', 'Smooth, gentle steering', 'wheel'),
      this.toggleRow('brakeAssist', 'Braking helper', 'Slows down before walls', 'brake'),
      this.sliderRow('maxSpeed', 'Top speed', 'speed', 0.3, 1, 0.01),
      this.sliderRow('steerSensitivity', 'Steering strength', 'wheel', 0, 1, 0.01),
      this.toggleRow('simplifiedControls', 'Simple buttons', 'Show only the main buttons', 'hand'),
      this.toggleRow('reducedEffects', 'Fewer effects', 'Less dust, smoke and sparkles', 'sparkle'),
      this.toggleRow('reducedCamera', 'Calm camera', 'Slower, steadier camera', 'camera'),
      this.toggleRow('engineSound', 'Engine sound', null, 'engine'),
      this.toggleRow('muteAll', 'Mute all sounds', null, 'mute'),
      this.sliderRow('volume', 'Volume', 'sound', 0, 1, 0.01),
    ]);
    this.root.append(el);
    this.screens.access = el;
    this.refreshRows();
  }

  // ---------------- HUD
  buildHUD() {
    const hud = h('div', { id: 'hud' });
    const btn = (id, ic, action, key, extra = {}) => {
      const b = h('div', { class: 'hud-btn', id, role: 'button', 'aria-label': action }, icon(ic));
      if (key && !device.isTouch) b.append(h('span', { class: 'key' }, key));
      this.input.bindButton(b, action, extra);
      return b;
    };
    this.hb = {
      menu: btn('b-menu', 'home', 'menu', 'Esc', { hold: false }),
      left: btn('b-left', 'left', 'left'),
      right: btn('b-right', 'right', 'right'),
      gas: btn('b-gas', 'gas', 'gas'),
      brake: btn('b-brake', 'brake', 'brake'),
      turbo: btn('b-turbo', 'turbo', 'turbo', 'Shift'),
      jump: btn('b-jump', 'jump', 'jump', 'J', { hold: false }),
      horn: btn('b-horn', 'horn', 'horn', 'H'),
      recover: btn('b-recover', 'recover', 'recover', 'R', { hold: false }),
      camera: btn('b-camera', 'camera', 'camera', 'C', { hold: false }),
      truck: btn('b-truck', 'truck', 'truck', 'T', { hold: false }),
    };
    const top = h('div', { class: 'hud-top' }, this.hb.horn, this.hb.recover, this.hb.camera, this.hb.truck);
    this.hb.horn.style.background = 'rgba(255,210,63,0.95)'; this.hb.horn.style.color = '#5a3d00';
    this.hb.recover.style.background = 'rgba(46,204,113,0.92)';
    hud.append(this.hb.menu, this.hb.left, this.hb.right, this.hb.brake, this.hb.gas, this.hb.turbo, this.hb.jump, top);
    this.root.append(hud);
    this.hud = hud;
    this.layoutHUD();
  }

  layoutHUD() {
    const eff = effective();
    const tc = settings.touchControls;
    const showDrive = tc === 'always' || (tc === 'auto' && device.isTouch);
    const simple = eff.simplified;
    const auto = eff.autoAccelerate;
    const set = (k, on) => this.hb[k].classList.toggle('hide', !on);
    set('left', showDrive && !(settings.tiltSteering && device.isTouch && false));
    set('right', showDrive);
    set('gas', showDrive && !auto);
    set('brake', showDrive);
    set('turbo', true);
    set('jump', true);
    set('horn', !simple);
    set('recover', !simple);
    set('camera', !simple);
    set('truck', !simple);
    this.hud.classList.toggle('desktop', !showDrive);
    this.hud.classList.toggle('easy', showDrive && auto);
  }
}

export function toggleFullscreen() {
  const d = document, el = d.documentElement;
  const fs = d.fullscreenElement || d.webkitFullscreenElement;
  try {
    if (!fs) {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) {
        const p = req.call(el, { navigationUI: 'hide' });
        if (p && p.then) p.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
      }
    } else {
      (d.exitFullscreen || d.webkitExitFullscreen)?.call(d);
    }
  } catch (e) { /* not supported */ }
}
