// Procedural canvas textures (no external assets).
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

const cache = new Map();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function toTex(c, repeat = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function memo(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

// Ground detail: soft speckles, multiplied over vertex colours.
export function groundDetail() {
  return memo('ground', () => {
    const [c, g] = canvas(256, 256);
    const r = mulberry32(7);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3500; i++) {
      const v = 200 + Math.floor(r() * 55);
      g.fillStyle = `rgba(${v},${v},${v - 10},${0.35 + r() * 0.4})`;
      const s = 1 + r() * 3;
      g.fillRect(r() * 256, r() * 256, s, s);
    }
    for (let i = 0; i < 300; i++) {
      g.fillStyle = `rgba(150,140,120,${0.15 + r() * 0.2})`;
      g.beginPath(); g.arc(r() * 256, r() * 256, 1 + r() * 5, 0, Math.PI * 2); g.fill();
    }
    return toTex(c, 1);
  });
}

export function woodTexture(base = '#c98a4b', dark = '#8a5527') {
  return memo('wood' + base, () => {
    const [c, g] = canvas(256, 256);
    const r = mulberry32(3);
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    // planks
    for (let y = 0; y < 256; y += 32) {
      g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.1})`;
      g.fillRect(0, y, 256, 32);
      g.fillStyle = dark; g.fillRect(0, y, 256, 2);
      for (let k = 0; k < 6; k++) {
        g.strokeStyle = `rgba(90,50,20,${0.15 + r() * 0.2})`;
        g.lineWidth = 1;
        g.beginPath();
        const yy = y + 4 + r() * 26;
        g.moveTo(0, yy);
        for (let x = 0; x <= 256; x += 32) g.lineTo(x, yy + Math.sin(x * 0.05 + k) * 2);
        g.stroke();
      }
    }
    return toTex(c, 1);
  });
}

export function crateTexture() {
  return memo('crate', () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = '#d99a52'; g.fillRect(0, 0, 256, 256);
    const r = mulberry32(11);
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(120,70,30,${0.15 + r() * 0.2})`;
      g.beginPath(); const y = r() * 256; g.moveTo(0, y); g.lineTo(256, y + r() * 6 - 3); g.stroke();
    }
    g.strokeStyle = '#8a5223'; g.lineWidth = 26;
    g.strokeRect(13, 13, 230, 230);
    g.beginPath(); g.moveTo(20, 20); g.lineTo(236, 236); g.stroke();
    g.fillStyle = '#6e3f17';
    [[24, 24], [232, 24], [24, 232], [232, 232]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); });
    return toTex(c, 1);
  });
}

export function barrelTexture(color) {
  return memo('barrel' + color, () => {
    const [c, g] = canvas(128, 128);
    g.fillStyle = color; g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 18, 128, 8); g.fillRect(0, 102, 128, 8);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(0, 26, 128, 3); g.fillRect(0, 110, 128, 3);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath(); g.arc(64, 64, 18, 0, 7); g.fill();
    g.fillStyle = color; g.beginPath(); g.arc(64, 64, 11, 0, 7); g.fill();
    return toTex(c, 1);
  });
}

export function tireTexture() {
  return memo('tire', () => {
    const [c, g] = canvas(512, 128);
    g.fillStyle = '#262626'; g.fillRect(0, 0, 512, 128);
    // chunky chevron treads
    g.fillStyle = '#121212';
    for (let i = 0; i < 24; i++) {
      const x = i * (512 / 24);
      g.beginPath();
      g.moveTo(x, 0); g.lineTo(x + 10, 0); g.lineTo(x + 20, 64); g.lineTo(x + 10, 128); g.lineTo(x, 128); g.lineTo(x + 10, 64);
      g.closePath(); g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillRect(0, 60, 512, 8);
    return toTex(c, 1);
  });
}

export function stripesTexture(a, b, n = 8) {
  return memo('stripe' + a + b + n, () => {
    const [c, g] = canvas(128, 128);
    const w = 128 / n;
    for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * w, 0, w, 128); }
    return toTex(c, 1);
  });
}

export function checkerTexture(a, b, n = 8) {
  return memo('check' + a + b + n, () => {
    const [c, g] = canvas(128, 128);
    const w = 128 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.fillStyle = (i + j) % 2 ? b : a; g.fillRect(i * w, j * w, w, w);
    }
    return toTex(c, 1);
  });
}

// Truck body livery textures.
export function liveryTexture(kind, base, accent, accent2) {
  return memo('livery' + kind + base, () => {
    const [c, g] = canvas(512, 256);
    g.fillStyle = base; g.fillRect(0, 0, 512, 256);
    const r = mulberry32(kind.length * 13 + 5);
    if (kind === 'flame') {
      // flames licking back from the front (left of texture = front)
      const grad = g.createLinearGradient(0, 0, 360, 0);
      grad.addColorStop(0, '#fff176'); grad.addColorStop(0.4, '#ffb300'); grad.addColorStop(1, '#ff5722');
      g.fillStyle = grad;
      g.beginPath(); g.moveTo(0, 256);
      for (let i = 0; i <= 7; i++) {
        const y = 256 - i * 36;
        g.quadraticCurveTo(140 + r() * 80, y + 10, 250 + r() * 150, y - 14);
        g.quadraticCurveTo(120 + r() * 50, y - 20, 0, y - 36);
      }
      g.lineTo(0, 0); g.closePath(); g.fill();
    } else if (kind === 'shark') {
      g.fillStyle = '#eaf6ff';
      g.beginPath(); g.moveTo(0, 150); g.bezierCurveTo(200, 120, 360, 170, 512, 200); g.lineTo(512, 256); g.lineTo(0, 256); g.fill();
      g.fillStyle = 'rgba(0,30,80,0.35)';
      for (let i = 0; i < 3; i++) { g.fillRect(150 + i * 26, 70, 8, 60); }
    } else if (kind === 'dino') {
      g.fillStyle = accent;
      for (let i = 0; i < 70; i++) {
        g.beginPath(); g.ellipse(r() * 512, r() * 256, 10 + r() * 20, 7 + r() * 14, r() * 3, 0, 7); g.fill();
      }
      g.fillStyle = 'rgba(255,255,200,0.35)';
      g.fillRect(0, 200, 512, 56);
    } else if (kind === 'thunder') {
      g.fillStyle = accent;
      const bolt = (x, y, s) => {
        g.beginPath();
        g.moveTo(x, y); g.lineTo(x + 40 * s, y); g.lineTo(x + 20 * s, y + 60 * s); g.lineTo(x + 50 * s, y + 60 * s);
        g.lineTo(x - 5 * s, y + 150 * s); g.lineTo(x + 10 * s, y + 85 * s); g.lineTo(x - 20 * s, y + 85 * s); g.closePath(); g.fill();
      };
      bolt(80, 30, 1.2); bolt(300, 40, 1.1); bolt(440, 60, 0.8);
      g.fillStyle = accent2; g.fillRect(0, 236, 512, 20);
    } else if (kind === 'tiger') {
      g.fillStyle = '#1b1b1b';
      for (let i = 0; i < 14; i++) {
        const x = i * 38 + r() * 10;
        g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + 30, 60, x + 4, 120); g.quadraticCurveTo(x + 22, 60, x + 14, 0); g.fill();
        g.beginPath(); g.moveTo(x + 10, 256); g.quadraticCurveTo(x + 36, 200, x + 8, 150); g.quadraticCurveTo(x + 26, 200, x + 22, 256); g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(0, 226, 512, 30);
    } else if (kind === 'galaxy') {
      const grad = g.createLinearGradient(0, 0, 512, 256);
      grad.addColorStop(0, '#2a0b5c'); grad.addColorStop(0.5, base); grad.addColorStop(1, '#0b1d5c');
      g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
      for (let i = 0; i < 6; i++) {
        const rg = g.createRadialGradient(r() * 512, r() * 256, 0, r() * 512, r() * 256, 90);
        rg.addColorStop(0, 'rgba(255,120,230,0.35)'); rg.addColorStop(1, 'rgba(255,120,230,0)');
        g.fillStyle = rg; g.fillRect(0, 0, 512, 256);
      }
      for (let i = 0; i < 260; i++) {
        g.fillStyle = `rgba(255,255,255,${0.4 + r() * 0.6})`;
        const s = r() < 0.9 ? 1.5 : 3; g.fillRect(r() * 512, r() * 256, s, s);
      }
      g.fillStyle = '#ffe8a3';
      const star = (x, y, R) => {
        g.beginPath();
        for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2; const rr = k % 2 ? R * 0.45 : R; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
        g.fill();
      };
      star(120, 90, 22); star(380, 150, 16); star(260, 60, 10);
    }
    // subtle top highlight
    const hl = g.createLinearGradient(0, 0, 0, 256);
    hl.addColorStop(0, 'rgba(255,255,255,0.18)'); hl.addColorStop(0.5, 'rgba(255,255,255,0)'); hl.addColorStop(1, 'rgba(0,0,0,0.12)');
    g.fillStyle = hl; g.fillRect(0, 0, 512, 256);
    const t = toTex(c, 1);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function rockTexture() {
  return memo('rock', () => {
    const [c, g] = canvas(128, 128);
    const r = mulberry32(21);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 400; i++) {
      const v = 170 + Math.floor(r() * 80);
      g.fillStyle = `rgba(${v},${v},${v},0.6)`;
      g.fillRect(r() * 128, r() * 128, 2 + r() * 6, 2 + r() * 6);
    }
    return toTex(c, 1);
  });
}

export function signTexture(text, bg, fg) {
  return memo('sign' + text, () => {
    const [c, g] = canvas(512, 128);
    g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
    g.strokeStyle = fg; g.lineWidth = 10; g.strokeRect(8, 8, 496, 112);
    g.fillStyle = fg;
    g.font = 'bold 64px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 68);
    const t = toTex(c, 1);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function blockTexture(letter, color) {
  return memo('block' + letter + color, () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = color; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 16; g.strokeRect(14, 14, 228, 228);
    g.fillStyle = '#ffffff';
    g.font = 'bold 170px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(letter, 128, 140);
    return toTex(c, 1);
  });
}
