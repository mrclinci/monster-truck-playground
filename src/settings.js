// Persistent user settings (localStorage). Everything has a friendly default.
const KEY = 'mtp-settings-v1';

const isTouch = typeof window !== 'undefined' &&
  (('ontouchstart' in window) || navigator.maxTouchPoints > 0);

export const DEFAULTS = {
  truck: 0,
  graphics: 'auto', // auto | low | medium | high
  cameraMode: 'chase', // chase | wide | driver
  cameraDistance: 0.5, // 0..1
  volume: 0.8,
  engineSound: true,
  muteAll: false,
  touchControls: 'auto', // auto | always | hidden
  tiltSteering: false,
  // accessibility
  easyMode: false,
  autoAccelerate: false,
  assistSteering: true,
  brakeAssist: false,
  maxSpeed: 0.85, // 0.3 .. 1
  reducedEffects: false,
  reducedCamera: false,
  simplifiedControls: false,
  steerSensitivity: 0.6,
};

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch (e) { /* storage unavailable: use defaults */ }
  return { ...DEFAULTS };
}

export const settings = load();
const listeners = new Set();

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
}

export function setSetting(key, value) {
  settings[key] = value;
  saveSettings();
  listeners.forEach((fn) => fn(key, value));
}

export function onSettingChange(fn) { listeners.add(fn); }

export function resetSettings() {
  const truck = settings.truck;
  Object.assign(settings, DEFAULTS, { truck });
  saveSettings();
  listeners.forEach((fn) => fn('*'));
}

// Easy Mode: the child only needs to steer.
export function effective() {
  const s = settings;
  return {
    autoAccelerate: s.easyMode || s.autoAccelerate,
    assistSteering: s.easyMode || s.assistSteering,
    brakeAssist: s.easyMode || s.brakeAssist,
    simplified: s.easyMode || s.simplifiedControls,
    maxSpeed: s.easyMode ? Math.min(s.maxSpeed, 0.6) : s.maxSpeed,
  };
}

export const device = {
  isTouch,
  isMobile: /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
};

export function resolvedGraphics() {
  if (settings.graphics !== 'auto') return settings.graphics;
  return device.isMobile ? 'medium' : 'high';
}
