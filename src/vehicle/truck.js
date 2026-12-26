// Arcade monster truck: custom raycast suspension on a cannon-es rigid body,
// direct yaw control, air stabilisation, assists and automatic recovery.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GROUP, GRAVITY } from '../physics.js';
import { buildTruckModel, WHEEL_POS, WHEEL_RADIUS, TRUCKS } from './truckModels.js';
import { sampleHeight, WATER_LEVEL, inMud, HALF } from '../world/terrain.js';
import { clamp, lerp } from '../noise.js';
import { settings, effective } from '../settings.js';
import { audio } from '../audio.js';

const MASS = 900;
const REST = 1.15; // suspension travel
const K = 15500; // spring rate (per wheel)
const C = 1900; // damper
const tmpV = new CANNON.Vec3(), tmpV2 = new CANNON.Vec3(), tmpV3 = new CANNON.Vec3();
const rayFrom = new CANNON.Vec3(), rayTo = new CANNON.Vec3();
const rayRes = new CANNON.RaycastResult();
const tv = new THREE.Vector3(), tq = new THREE.Quaternion(), tv2 = new THREE.Vector3();
const UPY = new THREE.Vector3(0, 1, 0);

function v3(c) { return new THREE.Vector3(c.x, c.y, c.z); }

export class Truck {
  constructor({ scene, world, particles }) {
    this.scene = scene; this.world = world; this.particles = particles;
    const body = new CANNON.Body({ mass: MASS, material: world.mats.truck, linearDamping: 0.02, angularDamping: 0.25, allowSleep: false });
    const lower = new CANNON.Box(new CANNON.Vec3(1.45, 0.5, 2.55));
    const cab = new CANNON.Box(new CANNON.Vec3(1.1, 0.5, 1.0));
    body.addShape(lower, new CANNON.Vec3(0, 0.55, 0));
    body.addShape(cab, new CANNON.Vec3(0, 1.55, -0.3));
    // wheel spheres only touch dynamic props (crates, cars, balls...) so they get pushed and squashed
    this.wheelSpheres = WHEEL_POS.map(([x, y, z]) => {
      const s = new CANNON.Sphere(WHEEL_RADIUS * 0.95);
      body.addShape(s, new CANNON.Vec3(x, y - 0.75, z));
      return s;
    });
    body.collisionFilterGroup = GROUP.TRUCK;
    body.collisionFilterMask = GROUP.STATIC | GROUP.DYN;
    body.shapes.forEach((s) => { s.collisionFilterGroup = GROUP.TRUCK; s.collisionFilterMask = GROUP.STATIC | GROUP.DYN; });
    this.wheelSpheres.forEach((s) => { s.collisionFilterMask = GROUP.DYN; });
    body.updateMassProperties();
    // extra rotational inertia = calmer, harder to roll
    body.inertia.set(body.inertia.x * 1.8, body.inertia.y * 1.3, body.inertia.z * 1.6);
    body.invInertia.set(1 / body.inertia.x, 1 / body.inertia.y, 1 / body.inertia.z);
    body.updateInertiaWorld(true);
    body.userData = { isTruck: true };
    world.addBody(body);
    this.body = body;

    this.wheels = WHEEL_POS.map(([x, y, z], i) => ({
      mount: new CANNON.Vec3(x, y, z), front: z > 0, comp: 0, prevComp: 0, len: REST, contact: false,
      spin: 0, hitPoint: new CANNON.Vec3(), hitNormal: new CANNON.Vec3(0, 1, 0), hitBody: null, surface: 'ground', inWater: false, inMud: false, idx: i,
    }));
    this.steer = 0; this.steerVis = 0; this.throttle = 0;
    this.grounded = 0; this.airTime = 0; this.sinceGround = 0; this.peakFall = 0;
    this.turbo = false; this.braking = false;
    this.flipTimer = 0; this.stuckTimer = 0; this.recovering = null;
    this.safe = { pos: new CANNON.Vec3(0, 3, 40), yaw: Math.PI };
    this.safeTimer = 0;
    this.prevPos = new CANNON.Vec3(); this.prevQuat = new CANNON.Quaternion();
    this.speed = 0; this.forwardSpeed = 0; this.rpm = 0;
    this.inWater = 0; this.inMud = 0;
    this.events = { onLand: null, onRecover: null };
    this.modelIndex = -1;
  }

  setModel(index) {
    if (this.model) {
      this.scene.remove(this.model.root);
      this.model.root.traverse((o) => { if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose?.(); });
    }
    this.model = buildTruckModel(index);
    this.model.root.traverse((o) => { if (o.isMesh) o.castShadow = this.shadows !== false; });
    this.scene.add(this.model.root);
    this.modelIndex = index;
    audio.setTruckVoice(index);
  }

  get def() { return TRUCKS[this.modelIndex]; }

  place(x, z, yaw) {
    const b = this.body;
    const y = sampleHeight(x, z) + 2.4;
    b.position.set(x, y, z);
    b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    b.velocity.setZero(); b.angularVelocity.setZero();
    this.prevPos.copy(b.position); this.prevQuat.copy(b.quaternion);
    this.safe.pos.set(x, y, z); this.safe.yaw = yaw;
  }

  yaw() {
    const f = this.body.quaternion.vmult(new CANNON.Vec3(0, 0, 1));
    return Math.atan2(f.x, f.z);
  }

  recover(toSafe = false) {
    if (this.recovering) return;
    const b = this.body;
    let target;
    let yaw = this.yaw();
    const outOfBounds = Math.abs(b.position.x) > HALF - 22 || Math.abs(b.position.z) > HALF - 22 || b.position.y < sampleHeight(b.position.x, b.position.z) - 4;
    if (toSafe || outOfBounds) {
      target = this.safe.pos.clone(); yaw = this.safe.yaw;
    } else {
      // find the surface just under the truck (cast from a little above it)
      const p = b.position;
      rayFrom.set(p.x, p.y + 3, p.z); rayTo.set(p.x, p.y - 30, p.z);
      rayRes.reset();
      this.world.raycastClosest(rayFrom, rayTo, { collisionFilterMask: GROUP.STATIC, skipBackfaces: true }, rayRes);
      const gy = rayRes.hasHit ? rayRes.hitPointWorld.y : sampleHeight(p.x, p.z);
      target = new CANNON.Vec3(p.x, Math.max(gy, sampleHeight(p.x, p.z)) + 2.6, p.z);
    }
    if (!isFinite(yaw)) yaw = 0;
    // if something blocks the way ahead, turn toward the most open direction
    const clearance = (a) => {
      rayFrom.set(target.x, target.y, target.z);
      rayTo.set(target.x + Math.sin(a) * 14, target.y, target.z + Math.cos(a) * 14);
      rayRes.reset();
      this.world.raycastClosest(rayFrom, rayTo, { collisionFilterMask: GROUP.STATIC, skipBackfaces: true }, rayRes);
      return rayRes.hasHit ? rayRes.distance : 14;
    };
    if (clearance(yaw) < 12) {
      let best = yaw, bestD = -1;
      for (const off of [Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4, -Math.PI / 4]) {
        const d = clearance(yaw + off);
        if (d > bestD + 0.5) { bestD = d; best = yaw + off; }
      }
      yaw = best;
    }
    const tquat = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    this.recovering = {
      t: 0, dur: 0.9,
      fromPos: b.position.clone(), fromQuat: b.quaternion.clone(),
      toPos: target, toQuat: tquat,
      lift: toSafe || outOfBounds ? 0 : 2.5,
    };
    b.collisionResponse = false;
    audio.chime();
    this.events.onRecover?.(this);
  }

  stepRecover(dt) {
    const r = this.recovering;
    const b = this.body;
    r.t += dt;
    const k = clamp(r.t / r.dur, 0, 1);
    const e = k * k * (3 - 2 * k);
    b.position.set(
      lerp(r.fromPos.x, r.toPos.x, e),
      lerp(r.fromPos.y, r.toPos.y, e) + Math.sin(e * Math.PI) * r.lift,
      lerp(r.fromPos.z, r.toPos.z, e),
    );
    r.fromQuat.slerp(r.toQuat, e, b.quaternion);
    b.velocity.setZero(); b.angularVelocity.setZero();
    if (k >= 1) {
      this.recovering = null;
      b.collisionResponse = true;
      this.flipTimer = 0; this.stuckTimer = 0;
      this.particles.burst(b.position.x, b.position.y - 1, b.position.z, 24, { color: [1, 0.95, 0.6], size: 0.9, life: 0.9, gravity: -1, drag: 2, alpha: 0.7 }, 5, 2);
    }
  }

  jump() {
    if (this.recovering) return;
    // allowed whenever the truck is on or near the ground (no cooldown)
    const b = this.body;
    let near = this.grounded > 0 || this.sinceGround < 0.35;
    if (!near) {
      rayFrom.copy(b.position); rayTo.set(b.position.x, b.position.y - 5.5, b.position.z);
      rayRes.reset();
      this.world.raycastClosest(rayFrom, rayTo, { collisionFilterMask: GROUP.STATIC | GROUP.DYN, skipBackfaces: true }, rayRes);
      near = rayRes.hasHit;
    }
    if (!near) return;
    b.velocity.y = Math.max(b.velocity.y, 0) + 15;
    b.angularVelocity.scale(0.4, b.angularVelocity);
    this.sinceGround = 1; this.grounded = 0;
    audio.jump();
    const p = b.position;
    this.particles.burst(p.x, p.y - 1.8, p.z, 30, { color: [0.85, 0.75, 0.55], size: 1.8, life: 1.1, grow: 2, drag: 2.5, alpha: 0.5 }, 7, 1.5);
  }

  physicsStep(dt, input) {
    const b = this.body;
    this.prevPos.copy(b.position); this.prevQuat.copy(b.quaternion);
    if (this.recovering) { this.stepRecover(dt); return; }
    const eff = effective();
    const q = b.quaternion;
    const up = q.vmult(new CANNON.Vec3(0, 1, 0));
    const fwd = q.vmult(new CANNON.Vec3(0, 0, 1));
    const vel = b.velocity;
    const speed = vel.length();
    const vF = vel.dot(fwd);
    this.speed = speed; this.forwardSpeed = vF;

    // ---------- input shaping
    let throttle = input.throttle;
    let brakeIn = input.brake;
    if (eff.autoAccelerate && throttle >= 0 && !brakeIn) throttle = 1;
    let steerTarget = input.steer * (0.6 + settings.steerSensitivity * 0.6);
    if (eff.assistSteering) steerTarget *= 1 - 0.35 * clamp(Math.abs(vF) / 30, 0, 1);
    const steerRate = eff.assistSteering ? 3.2 : 5.5;
    this.steer += clamp(steerTarget - this.steer, -steerRate * dt, steerRate * dt);

    const maxSpeedBase = lerp(13, 34, eff.maxSpeed);
    const turbo = input.turbo;
    this.turbo = turbo;
    let maxSpeed = maxSpeedBase * (turbo ? 1.4 : 1);

    // ---------- assists: obstacle probing
    if ((eff.brakeAssist || eff.assistSteering) && this.grounded > 1 && Math.abs(vF) > 6) {
      const dir = vF > 0 ? 1 : -1;
      const look = 5 + Math.abs(vF) * 1.0;
      const probe = (angle) => {
        const c = Math.cos(angle), s = Math.sin(angle);
        const right = q.vmult(new CANNON.Vec3(1, 0, 0));
        const d = new CANNON.Vec3(fwd.x * c + right.x * s, 0, fwd.z * c + right.z * s);
        d.normalize();
        rayFrom.set(b.position.x, b.position.y + 0.3, b.position.z);
        rayTo.set(rayFrom.x + d.x * look * dir, rayFrom.y, rayFrom.z + d.z * look * dir);
        rayRes.reset();
        this.world.raycastClosest(rayFrom, rayTo, { collisionFilterMask: GROUP.STATIC, skipBackfaces: true }, rayRes);
        if (rayRes.hasHit && Math.abs(rayRes.hitNormalWorld.y) < 0.45) return 1 - rayRes.distance / look;
        return 0;
      };
      const center = probe(0);
      if (eff.brakeAssist && center > 0) {
        throttle = Math.min(throttle, Math.max(Math.abs(vF) < 4 ? 0.3 : 0, 1 - center * 1.4));
        if (center > 0.45 && Math.abs(vF) > 4) brakeIn = true;
      }
      if (eff.assistSteering && Math.abs(input.steer) < 0.2) {
        const l = probe(-0.45), r = probe(0.45);
        if (l > 0 || r > 0) this.steer += clamp((l - r) * 0.9 - this.steer * 0.1, -0.08, 0.08);
      }
    }
    if (eff.brakeAssist && this.grounded > 2 && vel.y < -6 && vF > maxSpeedBase * 0.7) brakeIn = true; // steep downhill calm-down
    this.throttle = throttle;

    // ---------- suspension & tyre forces
    let grounded = 0;
    const nAvg = new CANNON.Vec3();
    let waterCount = 0, mudCount = 0;
    let onLoop = false, loopBody = null;
    for (const w of this.wheels) {
      b.pointToWorldFrame(w.mount, rayFrom);
      rayTo.set(rayFrom.x - up.x * (REST + WHEEL_RADIUS), rayFrom.y - up.y * (REST + WHEEL_RADIUS), rayFrom.z - up.z * (REST + WHEEL_RADIUS));
      rayRes.reset();
      this.world.raycastClosest(rayFrom, rayTo, { collisionFilterMask: GROUP.STATIC | GROUP.DYN, skipBackfaces: true }, rayRes);
      w.prevComp = w.comp;
      if (rayRes.hasHit) {
        grounded++;
        w.contact = true;
        const dist = rayRes.distance;
        w.len = clamp(dist - WHEEL_RADIUS, 0, REST);
        w.comp = REST - w.len;
        w.hitPoint.copy(rayRes.hitPointWorld);
        w.hitNormal.copy(rayRes.hitNormalWorld);
        w.hitBody = rayRes.body;
        const surf = rayRes.body?.userData?.surface || (rayRes.body?.type === CANNON.Body.DYNAMIC ? 'prop' : 'ground');
        w.surface = surf;
        if (surf === 'loop') { onLoop = true; loopBody = rayRes.body; }
        w.inWater = surf === 'ground' && w.hitPoint.y < WATER_LEVEL - 0.1;
        w.inMud = surf === 'ground' && inMud(w.hitPoint.x, w.hitPoint.z);
        if (w.inWater) waterCount++;
        if (w.inMud) mudCount++;
        nAvg.vadd(w.hitNormal, nAvg);

        const compVel = (w.comp - w.prevComp) / dt;
        let Fs = K * w.comp + C * compVel;
        if (w.comp > REST * 0.85) Fs += (w.comp - REST * 0.85) * K * 3 + Math.max(0, compVel) * C * 1.5; // soft, well-damped bump stop
        Fs = clamp(Fs, 0, MASS * GRAVITY * 3.5);
        const rel = tmpV; w.hitPoint.vsub(b.position, rel);
        const F = tmpV2.set(up.x * Fs, up.y * Fs, up.z * Fs);
        b.applyForce(F, rel);
        // push down on dynamic props (squash cars, rock barrels)
        if (rayRes.body && rayRes.body.type === CANNON.Body.DYNAMIC) {
          const ob = rayRes.body;
          ob.wakeUp();
          const rel2 = tmpV3; w.hitPoint.vsub(ob.position, rel2);
          ob.applyForce(new CANNON.Vec3(-F.x * 0.5, -F.y * 0.5, -F.z * 0.5), rel2);
          ob.userData?.onWheel?.(this, Fs);
        }

        // tyre friction: kill lateral slip (chassis-aligned), longitudinal handled at COM
        const n = w.hitNormal;
        const fx = fwd.x - n.x * fwd.dot(n), fy = fwd.y - n.y * fwd.dot(n), fz = fwd.z - n.z * fwd.dot(n);
        const fl = Math.hypot(fx, fy, fz) || 1;
        const wf = new CANNON.Vec3(fx / fl, fy / fl, fz / fl);
        const side = n.cross(wf);
        // velocity at contact
        const vc = b.angularVelocity.cross(rel).vadd(vel);
        const latV = vc.dot(side);
        let grip = w.inMud ? 0.75 : w.inWater ? 0.85 : 1.15;
        const maxF = grip * Math.max(Fs, MASS * GRAVITY * 0.12);
        const Flat = clamp((-latV * MASS * 0.25) / dt * 0.25, -maxF, maxF);
        b.applyForce(new CANNON.Vec3(side.x * Flat, side.y * Flat, side.z * Flat), rel);

        w.spin += (vc.dot(wf) / WHEEL_RADIUS) * dt;
      } else {
        w.contact = false;
        w.comp = 0; w.len = REST; w.hitBody = null;
        w.spin += (this.throttle * 18 + this.forwardSpeed / WHEEL_RADIUS) * dt * 0.5;
      }
    }
    this.grounded = grounded;
    this.inWater = waterCount / 4; this.inMud = mudCount / 4;

    const gFrac = grounded / 4;
    if (grounded > 0) {
      nAvg.normalize();
      // ground-projected forward
      const d = fwd.dot(nAvg);
      const gf = new CANNON.Vec3(fwd.x - nAvg.x * d, fwd.y - nAvg.y * d, fwd.z - nAvg.z * d);
      gf.normalize();

      // engine / brakes
      let Fd = 0;
      const engine = MASS * (turbo ? 21 : 13);
      this.braking = false;
      if (input.handbrake) {
        Fd = -Math.sign(vF) * Math.min(MASS * 22, (Math.abs(vF) * MASS) / dt * 0.3);
        this.braking = true;
      } else if (brakeIn && vF > 1.0) {
        Fd = -Math.min(MASS * 24, (vF * MASS) / dt * 0.3);
        this.braking = true;
      } else if (brakeIn || throttle < 0) {
        // reverse
        const rMax = 11;
        const t = brakeIn ? 1 : -throttle;
        if (vF < -rMax) Fd = 0; else Fd = -engine * 0.7 * t * (1 - clamp(-vF / rMax, 0, 1) ** 2);
        this.braking = vF > 0.5;
      } else if (throttle > 0) {
        if (vF < -1) { Fd = Math.min(MASS * 24, (-vF * MASS) / dt * 0.3); this.braking = true; } else {
          const r = clamp(vF / maxSpeed, 0, 1.2);
          Fd = engine * throttle * Math.max(0, 1 - r * r);
          if (r > 1) Fd = -MASS * 4 * (r - 1) * 10;
        }
      } else {
        Fd = -vF * MASS * 0.6; // gentle coast-down
      }
      let mult = gFrac;
      if (this.inMud > 0) mult *= 0.8;
      Fd *= mult;
      b.applyForce(new CANNON.Vec3(gf.x * Fd, gf.y * Fd, gf.z * Fd), new CANNON.Vec3(0, 0, 0));
      // terrain drag in water / mud
      const drag = this.inWater * 0.45 + this.inMud * 0.35;
      if (drag > 0) b.applyForce(new CANNON.Vec3(-vel.x * MASS * drag, 0, -vel.z * MASS * drag), new CANNON.Vec3());

      // arcade yaw control around chassis up
      const sf = clamp(Math.abs(vF) / 5, 0, 1) * (1 - 0.4 * clamp(Math.abs(vF) / 40, 0, 1));
      const desired = -this.steer * 2.2 * sf * Math.sign(vF || 1);
      const cur = b.angularVelocity.dot(up);
      const Iy = b.inertia.y;
      const tq = (desired - cur) * Iy * 9 * Math.min(1, gFrac * 1.5);
      b.torque.vadd(new CANNON.Vec3(up.x * tq, up.y * tq, up.z * tq), b.torque);

      // keep it upright relative to the ground (anti-roll), stronger with assists
      const roll = up.cross(nAvg);
      const kr = MASS * (eff.assistSteering ? 26 : 16);
      b.torque.vadd(new CANNON.Vec3(roll.x * kr, roll.y * kr, roll.z * kr), b.torque);

      // downforce keeps tyres planted (and makes the loop work)
      const dfm = onLoop ? 2.2 : 0.25 + clamp(speed / 30, 0, 1) * 0.35;
      const df = MASS * GRAVITY * dfm * gFrac;
      b.applyForce(new CANNON.Vec3(-up.x * df, -up.y * df, -up.z * df), new CANNON.Vec3());
      if (onLoop) this.loopGuide(loopBody, dt);
      if (onLoop && vF > 0 && vF < 30) {
        const boost = MASS * 14;
        b.applyForce(new CANNON.Vec3(gf.x * boost, gf.y * boost, gf.z * boost), new CANNON.Vec3());
      }
      this.sinceGround = 0;
    } else {
      this.braking = false;
      // airborne: gently level the truck and allow a little air steering
      const target = new CANNON.Vec3(0, 1, 0);
      const axis = up.cross(target);
      const ka = MASS * (eff.assistSteering ? 22 : 14);
      const w = b.angularVelocity;
      const wy = w.dot(target);
      b.torque.vadd(new CANNON.Vec3(
        axis.x * ka - (w.x - target.x * wy) * MASS * 5,
        axis.y * ka - (w.y - target.y * wy) * MASS * 5,
        axis.z * ka - (w.z - target.z * wy) * MASS * 5,
      ), b.torque);
      const airYaw = (-this.steer * 1.4 - wy) * b.inertia.y * 2.5;
      b.torque.y += airYaw;
      if (turbo) b.applyForce(new CANNON.Vec3(fwd.x * MASS * 4, 0, fwd.z * MASS * 4), new CANNON.Vec3());
      this.sinceGround += dt;
    }

    // never spin wildly
    const av = b.angularVelocity.length();
    if (av > 5) b.angularVelocity.scale(5 / av, b.angularVelocity);
    // hard speed cap
    const capped = maxSpeed * 1.5 + 6;
    if (speed > capped) vel.scale(capped / speed, vel);

    if (!onLoop) { this.loopOff = (this.loopOff || 0) + dt; if (this.loopOff > 0.8) this.loopTrack = null; } else this.loopOff = 0;
    this.stepTimers(dt, up, input);
  }

  // keep the truck on the corkscrew line of the loop (it shifts sideways as it goes round)
  loopGuide(lb, dt) {
    const L = lb.userData.loop;
    const b = this.body;
    const inv = lb.quaternion.conjugate();
    const local = inv.vmult(b.position.vsub(lb.position));
    let th = Math.atan2(local.x, L.R - local.y);
    if (!this.loopTrack) this.loopTrack = { prev: th, acc: th };
    let d = th - this.loopTrack.prev;
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    this.loopTrack.acc += d; this.loopTrack.prev = th;
    const expected = clamp(this.loopTrack.acc / (Math.PI * 2), 0, 1) * L.shift;
    const err = expected - local.z;
    const lv = inv.vmult(b.velocity).z;
    const lvTarget = (L.shift / (Math.PI * 2)) * (d / dt);
    const f = clamp(err * 14 + (lvTarget - lv) * 6, -40, 40) * MASS;
    const axis = lb.quaternion.vmult(new CANNON.Vec3(0, 0, 1));
    b.applyForce(new CANNON.Vec3(axis.x * f, axis.y * f, axis.z * f), new CANNON.Vec3());
  }

  stepTimers(dt, up, input) {
    const b = this.body;
    // airtime / landing
    if (this.grounded === 0) {
      this.airTime += dt;
      this.peakFall = Math.min(this.peakFall, b.velocity.y);
    } else {
      if (this.airTime > 0.35) this.events.onLand?.(this, clamp(-this.peakFall / 22, 0.1, 1), this.airTime);
      this.airTime = 0; this.peakFall = 0;
    }
    // flipped?
    if (up.y < 0.3 && this.speed < 5) this.flipTimer += dt; else this.flipTimer = Math.max(0, this.flipTimer - dt);
    if (this.flipTimer > 1.3) this.recover();
    // stuck? (trying to move but not going anywhere)
    const trying = Math.abs(this.throttle) > 0.3 || input.brake || effective().autoAccelerate;
    if (trying && this.speed < 0.9) this.stuckTimer += dt; else this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
    if (this.stuckTimer > (effective().autoAccelerate ? 2.5 : 3.5)) this.recover();
    // out of world
    const p = b.position;
    if (p.y < sampleHeight(p.x, p.z) - 5 || Math.abs(p.x) > HALF - 12 || Math.abs(p.z) > HALF - 12 || p.y < -30) this.recover(true);
    // remember a safe spot
    this.safeTimer += dt;
    if (this.safeTimer > 1 && this.grounded >= 3 && up.y > 0.85 && !this.inWater && this.wheels.every((w) => w.surface === 'ground')) {
      this.safeTimer = 0;
      this.safe.pos.set(p.x, p.y + 0.6, p.z);
      this.safe.yaw = this.yaw();
    }
  }

  // ---------- visuals (once per rendered frame, with interpolation)
  updateVisual(alpha, dt) {
    const m = this.model;
    if (!m) return;
    const b = this.body;
    const p = new CANNON.Vec3();
    this.prevPos.lerp(b.position, alpha, p);
    const qq = new CANNON.Quaternion();
    this.prevQuat.slerp(b.quaternion, alpha, qq);
    m.root.position.set(p.x, p.y, p.z);
    m.root.quaternion.set(qq.x, qq.y, qq.z, qq.w);

    this.steerVis = lerp(this.steerVis, this.steer, 1 - Math.exp(-12 * dt));
    const steerAngle = -this.steerVis * 0.5;
    const centers = [];
    this.wheels.forEach((w, i) => {
      const vw = m.wheels[i];
      // smooth the visual suspension a little
      vw.visLen = vw.visLen === undefined ? w.len : lerp(vw.visLen, w.len, 1 - Math.exp(-30 * dt));
      const c = tv.set(w.mount.x, w.mount.y - vw.visLen, w.mount.z);
      vw.pivot.position.copy(c);
      vw.pivot.rotation.y = w.front ? steerAngle : -steerAngle * 0.45;
      vw.spin.rotation.x = w.spin;
      centers.push(c.clone());
      // shock from frame mount to hub
      const top = vw.mount;
      const dir = tv2.copy(c).sub(top);
      const len = dir.length();
      vw.shock.position.copy(top).addScaledVector(dir, 0.5);
      vw.shock.quaternion.setFromUnitVectors(UPY, dir.normalize());
      vw.rod.scale.set(1, len, 1);
      vw.coil.scale.set(1, len * 0.55, 1);
      vw.coil.position.y = len * 0.18;
      // trailing arm toward the chassis centre line
      const armStart = tv2.set(w.mount.x * 0.3, w.mount.y + 0.05, w.mount.z * 0.55);
      const ad = c.clone().sub(armStart);
      vw.arm.position.copy(armStart).addScaledVector(ad, 0.5);
      vw.arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ad.clone().normalize());
      vw.arm.scale.set(1, 1, ad.length());
    });
    [[0, 1], [2, 3]].forEach(([a, c2], k) => {
      const A = centers[a], B = centers[c2];
      const ax = m.axles[k];
      const d = B.clone().sub(A);
      ax.position.copy(A).addScaledVector(d, 0.5);
      ax.quaternion.setFromUnitVectors(UPY, d.clone().normalize());
      ax.scale.set(1, d.length() * 0.8, 1);
    });
    // brake lights glow (steady, never flashing)
    const target = this.braking || this.forwardSpeed < -0.5 ? 2.2 : 0.25;
    m.mats.brake.emissiveIntensity = lerp(m.mats.brake.emissiveIntensity, target, 1 - Math.exp(-14 * dt));
  }

  // particles: exhaust, dust, mud, water
  updateEffects(dt) {
    const P = this.particles;
    const m = this.model;
    if (!m || this.recovering) return;
    const root = m.root;
    const speed = this.speed;
    // exhaust
    const rate = 4 + Math.abs(this.throttle) * 10 + (this.turbo ? 30 : 0);
    for (const e of m.exhausts) {
      if (P.chance(rate, dt)) {
        tv.copy(e).applyMatrix4(root.matrixWorld);
        const upw = tv2.set(0, 1, 0).applyQuaternion(root.quaternion);
        if (this.turbo) {
          P.emit(tv.x, tv.y, tv.z, upw.x * 4, upw.y * 4, upw.z * 4, { color: [1, 0.62 + Math.random() * 0.25, 0.25], size: 0.6, life: 0.35, grow: 1.5, drag: 3, alpha: 0.85 });
        } else {
          const g = 0.45 + Math.random() * 0.15;
          P.emit(tv.x, tv.y, tv.z, upw.x * 2.5 + (Math.random() - 0.5), upw.y * 2.5, upw.z * 2.5 + (Math.random() - 0.5), { color: [g + 0.15, g + 0.15, g + 0.2], size: 0.3, life: 0.9, grow: 0.9, drag: 1.5, alpha: 0.22 });
        }
      }
    }
    // per-wheel ground particles
    for (const w of this.wheels) {
      if (!w.contact) continue;
      const hp = w.hitPoint;
      if (w.inWater) {
        if (speed > 2 && P.chance(10 + speed * 3, dt)) {
          P.emit(hp.x, WATER_LEVEL + 0.2, hp.z, (Math.random() - 0.5) * 4, 3 + Math.random() * speed * 0.25, (Math.random() - 0.5) * 4, { color: [0.85, 0.95, 1], size: 0.7, life: 0.8, grow: 0.8, gravity: 14, drag: 0.5, alpha: 0.75 });
        }
      } else if (w.inMud) {
        if (speed > 2 && P.chance(8 + speed * 2.5, dt)) {
          const back = tv.set(0, 0, -1).applyQuaternion(root.quaternion);
          P.emit(hp.x, hp.y + 0.4, hp.z, back.x * speed * 0.4 + (Math.random() - 0.5) * 3, 3 + Math.random() * 4, back.z * speed * 0.4 + (Math.random() - 0.5) * 3, { color: [0.36, 0.24, 0.13], size: 0.45, life: 1.0, grow: 0.1, gravity: 18, drag: 0.4, alpha: 0.95 });
        }
      } else if (w.surface === 'ground' && speed > 5) {
        if (P.chance(speed * 0.9, dt)) {
          P.emit(hp.x, hp.y + 0.3, hp.z, (Math.random() - 0.5) * 2, 0.8 + Math.random(), (Math.random() - 0.5) * 2, { color: [0.86, 0.76, 0.58], size: 1.0, life: 1.4, grow: 2.2, drag: 1.8, alpha: 0.32 });
        }
      }
    }
  }
}
