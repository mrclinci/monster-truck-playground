// Smooth chase / wide / driver cameras with a reduced-motion option. No shake, no blur.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { sampleHeight } from './world/terrain.js';
import { GROUP } from './physics.js';
import { damp, lerp, clamp } from './noise.js';

const fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), desired = new THREE.Vector3();
const from = new CANNON.Vec3(), to = new CANNON.Vec3(), res = new CANNON.RaycastResult();

function dampAngle(a, b, lambda, dt) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-lambda * dt));
}

export class CameraRig {
  constructor(camera, world) {
    this.camera = camera; this.world = world;
    this.yaw = 0; this.pos = new THREE.Vector3(0, 10, 60); this.look = new THREE.Vector3();
    this.orbit = 0; this.dip = 0; this.dipV = 0; this.fov = 62;
    this.quat = new THREE.Quaternion();
    this.snapNext = true;
  }

  snap() { this.snapNext = true; }

  landed(strength) { this.dipV -= strength * 3; }

  update(dt, truck, opts) {
    const cam = this.camera;
    const root = truck.model.root;
    const P = root.position;
    fwd.set(0, 0, 1).applyQuaternion(root.quaternion);
    const reduced = opts.reduced;
    const snap = this.snapNext; this.snapNext = false;

    if (opts.mode === 'menu' || opts.mode === 'garage') {
      this.orbit += dt * (opts.mode === 'garage' ? 0.25 : 0.12);
      const fit = 1 / Math.min(1, Math.pow(this.camera.aspect, 0.8));
      const r = (opts.mode === 'garage' ? 10.5 : 14) * fit;
      const h = (opts.mode === 'garage' ? 3.2 : 4.5) * fit;
      desired.set(P.x + Math.sin(this.orbit) * r, P.y + h, P.z + Math.cos(this.orbit) * r);
      desired.y = Math.max(desired.y, sampleHeight(desired.x, desired.z) + 1.5);
      if (snap) this.pos.copy(desired); else this.pos.lerp(desired, 1 - Math.exp(-3 * dt));
      tmp.set(P.x, P.y + (opts.mode === 'garage' ? 0.8 : 1.2), P.z);
      if (snap) this.look.copy(tmp); else this.look.lerp(tmp, 1 - Math.exp(-4 * dt));
      cam.position.copy(this.pos);
      cam.lookAt(this.look);
      this.setFov(dt, opts.mode === 'garage' ? 45 : 55, snap);
      this.yaw = Math.atan2(fwd.x, fwd.z);
      return;
    }

    if (opts.mode === 'driver') {
      tmp.set(0, 2.35, 0.55).applyQuaternion(root.quaternion).add(P);
      cam.position.copy(tmp);
      // target orientation: truck orientation, optionally with level horizon
      const target = new THREE.Quaternion();
      if (reduced) {
        const yaw = Math.atan2(fwd.x, fwd.z);
        target.setFromEuler(new THREE.Euler(0, yaw + Math.PI, 0, 'YXZ'));
      } else {
        const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), fwd.clone(), new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion));
        target.setFromRotationMatrix(m);
      }
      if (snap) this.quat.copy(target); else this.quat.slerp(target, 1 - Math.exp(-(reduced ? 5 : 10) * dt));
      cam.quaternion.copy(this.quat);
      this.setFov(dt, 75 + (opts.turbo && !opts.reducedFx && !reduced ? 5 : 0), snap);
      this.yaw = Math.atan2(fwd.x, fwd.z);
      this.pos.copy(cam.position);
      return;
    }

    // chase & wide
    const wide = opts.mode === 'wide';
    const speed = truck.speed;
    const horiz = Math.hypot(fwd.x, fwd.z);
    if (horiz > 0.3 && !(truck.forwardSpeed < -3)) {
      const targetYaw = Math.atan2(fwd.x, fwd.z);
      const rate = reduced ? 1.8 : wide ? 2.4 : 3.6;
      this.yaw = snap ? targetYaw : dampAngle(this.yaw, targetYaw, rate, dt);
    }
    let dist = lerp(8.5, 17, opts.distance);
    if (!reduced) dist += clamp(speed, 0, 40) * 0.06;
    let height = dist * 0.36 + 2.2;
    if (wide) { dist *= 1.65; height *= 1.25; }
    desired.set(P.x - Math.sin(this.yaw) * dist, P.y + height, P.z - Math.cos(this.yaw) * dist);

    // look target slightly ahead
    tmp.set(P.x + Math.sin(this.yaw) * 3, P.y + 1.8, P.z + Math.cos(this.yaw) * 3);
    // keep the camera out of walls / tunnel roofs
    from.set(tmp.x, tmp.y, tmp.z); to.set(desired.x, desired.y, desired.z);
    res.reset();
    this.world.raycastClosest(from, to, { collisionFilterMask: GROUP.STATIC, skipBackfaces: false }, res);
    if (res.hasHit && res.body?.shapes?.[0]?.type !== CANNON.Shape.types.HEIGHTFIELD) {
      const d = Math.max(2.5, res.distance - 0.8);
      const dir = desired.clone().sub(tmp).normalize();
      desired.copy(tmp).addScaledVector(dir, d);
    }
    const gy = sampleHeight(desired.x, desired.z) + 1.6;
    if (desired.y < gy) desired.y = gy;

    if (snap) this.pos.copy(desired);
    else {
      const lh = reduced ? 2.5 : wide ? 3.5 : 6;
      const lv = reduced ? 1.6 : wide ? 3 : 5;
      this.pos.x = damp(this.pos.x, desired.x, lh, dt);
      this.pos.z = damp(this.pos.z, desired.z, lh, dt);
      this.pos.y = damp(this.pos.y, desired.y, lv, dt);
    }
    const gy2 = sampleHeight(this.pos.x, this.pos.z) + 1.2;
    if (this.pos.y < gy2) this.pos.y = gy2;
    if (snap) this.look.copy(tmp); else this.look.lerp(tmp, 1 - Math.exp(-(reduced ? 4 : 9) * dt));

    // soft landing dip (spring), no shake
    if (!reduced) {
      this.dipV += (-this.dip * 60 - this.dipV * 10) * dt;
      this.dip += this.dipV * dt;
    } else { this.dip = 0; this.dipV = 0; }
    cam.position.set(this.pos.x, this.pos.y + this.dip * 0.4, this.pos.z);
    cam.lookAt(this.look.x, this.look.y + this.dip * 0.2, this.look.z);
    let fov = wide ? 68 : 62;
    if (opts.turbo && !reduced && !opts.reducedFx) fov += 6;
    this.setFov(dt, fov, snap);
  }

  setFov(dt, target, snap) {
    this.fov = snap ? target : damp(this.fov, target, 3, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
