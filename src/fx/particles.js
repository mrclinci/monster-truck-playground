// One pooled soft-sprite particle system (single draw call) + instanced debris chunks.
import * as THREE from 'three';
import { sampleHeight } from '../world/terrain.js';

export class Particles {
  constructor(scene, max = 2000) {
    this.max = max;
    this.scale = 1; // reduced effects multiplier
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying float vA; varying vec3 vC; uniform float uScale;
        void main(){ vA = alpha; vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * uScale / max(-mv.z, 0.1); gl_Position = projectionMatrix * mv; if (alpha <= 0.0) gl_PointSize = 0.0; }`,
      fragmentShader: `varying float vA; varying vec3 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d); if (r > 0.25) discard; float a = smoothstep(0.25, 0.05, r) * vA; gl_FragColor = vec4(vC * (0.9 + 0.2 * (0.25 - r) * 4.0), a); }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
  }

  setViewport(h) { this.mat.uniforms.uScale.value = h * 0.9; }

  emit(x, y, z, vx, vy, vz, { color = [1, 1, 1], size = 1, life = 1, grow = 1, gravity = 0, drag = 1, alpha = 0.8 } = {}) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = color[0]; this.col[i3 + 1] = color[1]; this.col[i3 + 2] = color[2];
    this.size[i] = size; this.life[i] = life; this.maxLife[i] = life;
    this.grow[i] = grow; this.grav[i] = gravity; this.drag[i] = drag; this.a0[i] = alpha;
    this.alpha[i] = alpha;
  }

  // probabilistic emission respecting the reduced-effects scale
  chance(rate, dt) { return Math.random() < rate * dt * this.scale; }

  burst(x, y, z, n, opts, spread = 4, up = 4) {
    const count = Math.max(1, Math.round(n * this.scale));
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = spread * (0.3 + Math.random() * 0.7);
      this.emit(x, y, z, Math.cos(a) * s, up * (0.5 + Math.random()), Math.sin(a) * s, {
        ...opts,
        size: (opts.size || 1) * (0.7 + Math.random() * 0.6),
        life: (opts.life || 1) * (0.7 + Math.random() * 0.6),
      });
    }
  }

  update(dt) {
    const { pos, vel, life, maxLife, size, alpha, grow, grav, drag, a0 } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { if (alpha[i] !== 0) alpha[i] = 0; continue; }
      life[i] -= dt;
      const i3 = i * 3;
      const d = Math.exp(-drag[i] * dt);
      vel[i3] *= d; vel[i3 + 2] *= d;
      vel[i3 + 1] = vel[i3 + 1] * d - grav[i] * dt;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      if (grav[i] > 0) {
        const gy = sampleHeight(pos[i3], pos[i3 + 2]) + 0.1;
        if (pos[i3 + 1] < gy) { pos[i3 + 1] = gy; vel[i3 + 1] *= -0.2; vel[i3] *= 0.6; vel[i3 + 2] *= 0.6; }
      }
      size[i] += grow[i] * dt;
      const t = life[i] / maxLife[i];
      alpha[i] = life[i] <= 0 ? 0 : a0[i] * Math.min(1, t * 2.5) * Math.min(1, (1 - t) * 12 + 0.2);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

// Instanced wooden/metal chunks that fly, bounce and fade (no physics engine cost).
export class Debris {
  constructor(scene, max = 260, shadows = true) {
    this.max = max;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }), max);
    this.mesh.castShadow = shadows;
    this.mesh.frustumCulled = false;
    this.items = [];
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) {
      this.items.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: new THREE.Vector3() });
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, new THREE.Color('#ffffff'));
    }
    this.cursor = 0;
    this.scale = 1;
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.tmpS = new THREE.Vector3();
    scene.add(this.mesh);
  }

  spawn(pos, vel, size, color, life = 4) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const it = this.items[i];
    it.life = life; it.maxLife = life;
    it.p.copy(pos); it.v.copy(vel);
    it.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    it.w.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    it.s.copy(size);
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor.needsUpdate = true;
  }

  explode(center, n, sizeFn, color, power = 7, life = 4) {
    const count = Math.max(2, Math.round(n * (0.5 + 0.5 * this.scale)));
    const v = new THREE.Vector3(), p = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      p.set(center.x + (Math.random() - 0.5) * 1.2, center.y + Math.random() * 0.8, center.z + (Math.random() - 0.5) * 1.2);
      v.set((Math.random() - 0.5) * power, power * (0.4 + Math.random() * 0.7), (Math.random() - 0.5) * power);
      this.spawn(p, v, sizeFn(), color, life * (0.7 + Math.random() * 0.6));
    }
  }

  update(dt) {
    const { m, q, tmpS } = this;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const it = this.items[i];
      if (it.life <= 0) continue;
      any = true;
      it.life -= dt;
      it.v.y -= 20 * dt;
      it.p.addScaledVector(it.v, dt);
      const gy = sampleHeight(it.p.x, it.p.z) + it.s.y * 0.5;
      if (it.p.y < gy) {
        it.p.y = gy;
        it.v.y *= -0.3; it.v.x *= 0.7; it.v.z *= 0.7; it.w.multiplyScalar(0.6);
      }
      it.r.x += it.w.x * dt; it.r.y += it.w.y * dt; it.r.z += it.w.z * dt;
      q.setFromEuler(it.r);
      const fade = Math.min(1, it.life / 0.6);
      tmpS.copy(it.s).multiplyScalar(it.life <= 0 ? 0 : fade);
      m.compose(it.p, q, tmpS);
      this.mesh.setMatrixAt(i, m);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
