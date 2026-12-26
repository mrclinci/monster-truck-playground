// Shared layout bookkeeping: areas where scenery (trees/rocks) must not be placed.
import { ARENA_R, riverX, POND, MUD, TRAIL, MOUNTAIN, FLATS } from './terrain.js';

export const ZONES = []; // {x, z, r}

export function reserve(x, z, r) { ZONES.push({ x, z, r }); }

export function isClear(x, z, margin = 0) {
  if (Math.hypot(x, z) < ARENA_R + 14 + margin) return false;
  if (Math.abs(x - riverX(z)) < 22 + margin) return false;
  if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 10 + margin) return false;
  for (const m of MUD) if (Math.hypot(x - m.x, z - m.z) < m.r + 6 + margin) return false;
  for (const f of FLATS) if (Math.abs(x - f.x) < f.hx + 6 + margin && Math.abs(z - f.z) < f.hz + 6 + margin) return false;
  if (x > -50 && x < 50 && z > 120 && z < 220) return false; // roller track
  if (Math.abs(z + 40) < 10 && x > 90 && x < 210) return false; // bridge lanes
  if (Math.abs(z - 115) < 10 && x > 40 && x < 210) return false;
  if (Math.hypot(x - MOUNTAIN.x, z - MOUNTAIN.z) < 105) {
    for (let i = 0; i < TRAIL.length; i += 2) {
      if (Math.hypot(x - TRAIL[i].x, z - TRAIL[i].z) < 12 + margin) return false;
    }
  }
  for (const zn of ZONES) if (Math.hypot(x - zn.x, z - zn.z) < zn.r + margin) return false;
  return true;
}
