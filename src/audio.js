// Procedural Web Audio: everything is synthesised, softened by filters and a
// compressor so nothing is ever sudden or harsh.
import { settings } from './settings.js';
import { clamp } from './noise.js';

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.lastPlay = {};
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -20; this.comp.knee.value = 20; this.comp.ratio.value = 6;
    this.comp.attack.value = 0.01; this.comp.release.value = 0.25;
    this.master = ctx.createGain();
    this.master.connect(this.comp); this.comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.engineBus = ctx.createGain(); this.engineBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0.5; this.ambBus.connect(this.master);

    // noise buffers
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }

    this.buildEngine();
    this.buildLoops();
    this.buildAmbience();
    this.applyVolume();
    this.ready = true;
    this.resume();
  }

  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }
  suspendIfHidden(hidden) { if (!this.ctx) return; if (hidden) this.ctx.suspend(); else this.ctx.resume(); }

  applyVolume() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = settings.muteAll ? 0 : settings.volume * 0.9;
    this.master.gain.setTargetAtTime(v, t, 0.1);
    this.engineBus.gain.setTargetAtTime(settings.engineSound ? 0.55 : 0, t, 0.1);
  }

  noiseSource(buf = this.noise) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf; s.loop = true;
    s.loopStart = Math.random();
    return s;
  }

  buildEngine() {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0; out.connect(this.engineBus);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 0.7; lp.connect(out);
    const am = ctx.createGain(); am.gain.value = 0.7; am.connect(lp);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.detune.value = 14;
    const o3 = ctx.createOscillator(); o3.type = 'sine';
    const g1 = ctx.createGain(); g1.gain.value = 0.35;
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    const g3 = ctx.createGain(); g3.gain.value = 0.6;
    o1.connect(g1).connect(am); o2.connect(g2).connect(am); o3.connect(g3).connect(am);
    // rumble: amplitude modulation
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 12;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.3;
    lfo.connect(lfoG).connect(am.gain);
    [o1, o2, o3, lfo].forEach((o) => o.start());
    this.eng = { out, lp, o1, o2, o3, lfo, base: 42 };
  }

  buildLoops() {
    const ctx = this.ctx;
    const mk = (type, freq, q, buf) => {
      const src = this.noiseSource(buf);
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.sfx);
      src.start();
      return { f, g };
    };
    this.tires = mk('bandpass', 300, 0.8, this.brown);
    this.turbo = mk('bandpass', 900, 1.2);
    this.water = mk('lowpass', 900, 0.5);
    this.mudLoop = mk('lowpass', 260, 1.5, this.brown);
    this.wind = mk('lowpass', 500, 0.3, this.brown);
  }

  buildAmbience() {
    const ctx = this.ctx;
    const src = this.noiseSource(this.brown);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
    const g = ctx.createGain(); g.gain.value = 0.18;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08;
    const lg = ctx.createGain(); lg.gain.value = 0.08;
    lfo.connect(lg).connect(g.gain);
    src.connect(f).connect(g).connect(this.ambBus);
    src.start(); lfo.start();
    this.nextBird = 3;
  }

  setTruckVoice(i) {
    if (!this.eng) return;
    this.eng.base = [44, 40, 34, 32, 46, 50][i] || 42;
    this.hornNotes = [[349, 440], [294, 370], [196, 247], [220, 262], [392, 494], [523, 659]][i] || [330, 415];
  }

  // called every frame
  update(dt, s) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const e = this.eng;
    const rpm = clamp(s.rpm, 0, 1.4);
    const f = e.base * (1 + rpm * 1.6);
    e.o1.frequency.setTargetAtTime(f, t, 0.06);
    e.o2.frequency.setTargetAtTime(f * 1.005, t, 0.06);
    e.o3.frequency.setTargetAtTime(f * 0.5, t, 0.06);
    e.lfo.frequency.setTargetAtTime(6 + rpm * 16, t, 0.1);
    e.lp.frequency.setTargetAtTime(260 + rpm * 900 + s.throttle * 250, t, 0.08);
    e.out.gain.setTargetAtTime(s.active ? 0.28 + s.throttle * 0.12 + rpm * 0.1 : 0, t, 0.15);

    const spd = clamp(s.speed / 30, 0, 1);
    this.tires.g.gain.setTargetAtTime(s.active ? s.grounded * spd * 0.22 : 0, t, 0.1);
    this.tires.f.frequency.setTargetAtTime(200 + spd * 500, t, 0.1);
    this.turbo.g.gain.setTargetAtTime(s.active && s.turbo ? 0.14 : 0, t, s.turbo ? 0.15 : 0.3);
    this.turbo.f.frequency.setTargetAtTime(700 + spd * 900, t, 0.2);
    this.water.g.gain.setTargetAtTime(s.active ? s.water * clamp(s.speed / 10, 0, 1) * 0.28 : 0, t, 0.15);
    this.mudLoop.g.gain.setTargetAtTime(s.active ? s.mud * clamp(s.speed / 8, 0, 1) * 0.45 : 0, t, 0.15);
    this.wind.g.gain.setTargetAtTime(s.active ? clamp((s.speed - 15) / 30, 0, 1) * 0.12 + (s.airborne ? 0.05 : 0) : 0, t, 0.3);

    this.nextBird -= dt;
    if (this.nextBird <= 0) { this.bird(); this.nextBird = 5 + Math.random() * 9; }
  }

  throttle(name, gap) {
    const now = performance.now();
    if (this.lastPlay[name] && now - this.lastPlay[name] < gap) return false;
    this.lastPlay[name] = now;
    return true;
  }

  env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  noiseBurst(freq, q, peak, decay, type = 'bandpass', delay = 0, bus = this.sfx) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    src.connect(f).connect(g).connect(bus);
    this.env(g, t, peak, 0.008, decay);
    src.start(t); src.stop(t + decay + 0.1);
  }

  tone(type, f0, f1, peak, dur, delay = 0, lpf = 3000) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lpf;
    const g = ctx.createGain();
    o.connect(f).connect(g).connect(this.sfx);
    this.env(g, t, peak, 0.01, dur);
    o.start(t); o.stop(t + dur + 0.1);
  }

  vol(dist) { return clamp(1 - dist / 90, 0.1, 1); }

  // ----- one-shots
  land(strength) {
    if (!this.ready || !this.throttle('land', 180)) return;
    const s = clamp(strength, 0.15, 1);
    this.tone('sine', 110, 38, 0.5 * s, 0.35);
    this.noiseBurst(220, 0.7, 0.35 * s, 0.25, 'lowpass');
    this.tone('triangle', 260, 180, 0.08 * s, 0.18, 0.02); // tiny springy "boing"
  }

  crate(dist = 0) {
    if (!this.ready || !this.throttle('crate', 60)) return;
    const v = this.vol(dist);
    this.noiseBurst(1400, 1.5, 0.35 * v, 0.12);
    this.noiseBurst(800, 2, 0.25 * v, 0.18, 'bandpass', 0.03);
    this.tone('triangle', 240, 140, 0.22 * v, 0.16);
    this.tone('sine', 520, 700, 0.06 * v, 0.2, 0.05); // cheerful little pop
  }

  thump(dist = 0, s = 1) {
    if (!this.ready || !this.throttle('thump', 90)) return;
    const v = this.vol(dist) * clamp(s, 0.2, 1);
    this.tone('sine', 160, 70, 0.3 * v, 0.2);
    this.noiseBurst(500, 1, 0.12 * v, 0.1, 'lowpass');
  }

  crush(dist = 0) {
    if (!this.ready || !this.throttle('crush', 200)) return;
    const v = this.vol(dist);
    this.tone('square', 150, 70, 0.08 * v, 0.4, 0, 700);
    this.tone('square', 190, 90, 0.06 * v, 0.35, 0.02, 700);
    this.noiseBurst(600, 0.8, 0.3 * v, 0.35, 'lowpass');
    this.noiseBurst(2200, 3, 0.07 * v, 0.25, 'bandpass', 0.05);
  }

  boing(dist = 0) {
    if (!this.ready || !this.throttle('boing', 120)) return;
    this.tone('sine', 180, 420, 0.25 * this.vol(dist), 0.3);
  }

  splash(strength = 1) {
    if (!this.ready || !this.throttle('splash', 250)) return;
    const s = clamp(strength, 0.2, 1);
    this.noiseBurst(1200, 0.6, 0.35 * s, 0.6, 'lowpass');
    this.noiseBurst(3000, 1, 0.1 * s, 0.4, 'bandpass', 0.05);
  }

  jump() {
    if (!this.ready || !this.throttle('jump', 150)) return;
    this.tone('sine', 200, 620, 0.28, 0.35);
    this.tone('triangle', 300, 900, 0.08, 0.3, 0.03);
    this.noiseBurst(500, 0.8, 0.15, 0.3, 'lowpass');
  }

  turboStart() {
    if (!this.ready || !this.throttle('turboStart', 300)) return;
    this.noiseBurst(1000, 0.8, 0.18, 0.5, 'bandpass');
  }

  chime() {
    if (!this.ready || !this.throttle('chime', 400)) return;
    [523, 659, 784].forEach((f, i) => this.tone('sine', f, f, 0.15, 0.4, i * 0.09));
  }

  click() {
    if (!this.ready || !this.throttle('click', 50)) return;
    this.tone('sine', 660, 880, 0.08, 0.08);
  }

  hornOn() {
    if (!this.ready || this.horn) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const notes = this.hornNotes || [330, 415];
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16, t + 0.05);
    lp.connect(g).connect(this.sfx);
    const oscs = notes.map((f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(t); return o; });
    this.horn = { g, oscs };
  }

  hornOff() {
    if (!this.horn) return;
    const t = this.ctx.currentTime;
    const { g, oscs } = this.horn;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.15);
    oscs.forEach((o) => o.stop(t + 0.2));
    this.horn = null;
  }

  bird() {
    if (!this.ready) return;
    const base = 2400 + Math.random() * 1400;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const ctx = this.ctx, t = ctx.currentTime + i * 0.13;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.3), t + 0.06);
      o.frequency.exponentialRampToValueAtTime(base * 0.9, t + 0.1);
      const g = ctx.createGain();
      o.connect(g).connect(this.ambBus);
      this.env(g, t, 0.03, 0.01, 0.1);
      o.start(t); o.stop(t + 0.15);
    }
  }
}

export const audio = new AudioEngine();
