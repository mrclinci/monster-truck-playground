import * as CANNON from 'cannon-es';

export const GROUP = { STATIC: 1, DYN: 2, TRUCK: 4 };
export const GRAVITY = 20;

export function createWorld() {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -GRAVITY, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  world.solver.iterations = 8;
  world.defaultContactMaterial.friction = 0.35;
  world.defaultContactMaterial.restitution = 0.15;
  world.defaultContactMaterial.contactEquationStiffness = 1e7;
  world.defaultContactMaterial.contactEquationRelaxation = 4;

  const mats = {
    ground: new CANNON.Material('ground'),
    truck: new CANNON.Material('truck'),
    prop: new CANNON.Material('prop'),
    ball: new CANNON.Material('ball'),
  };
  // the chassis slides easily on scenery so it never snags
  world.addContactMaterial(new CANNON.ContactMaterial(mats.truck, mats.ground, { friction: 0.02, restitution: 0.05 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.truck, mats.prop, { friction: 0.2, restitution: 0.1 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.prop, mats.ground, { friction: 0.5, restitution: 0.1 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.ball, mats.ground, { friction: 0.4, restitution: 0.6 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.ball, mats.truck, { friction: 0.3, restitution: 0.7 }));
  world.mats = mats;
  return world;
}

// Convex polyhedron with automatic outward face winding.
export function makeConvex(verts, faces) {
  const c = [0, 0, 0];
  verts.forEach((v) => { c[0] += v[0]; c[1] += v[1]; c[2] += v[2]; });
  c[0] /= verts.length; c[1] /= verts.length; c[2] /= verts.length;
  const fixed = faces.map((f) => {
    const a = verts[f[0]], b = verts[f[1]], d = verts[f[2]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    let fc = [0, 0, 0];
    f.forEach((i) => { fc[0] += verts[i][0]; fc[1] += verts[i][1]; fc[2] += verts[i][2]; });
    fc = fc.map((x) => x / f.length);
    const dot = n[0] * (fc[0] - c[0]) + n[1] * (fc[1] - c[1]) + n[2] * (fc[2] - c[2]);
    return dot < 0 ? [...f].reverse() : f;
  });
  // centre the hull on its centroid (cannon expects the origin inside the shape)
  const shape = new CANNON.ConvexPolyhedron({
    vertices: verts.map((v) => new CANNON.Vec3(v[0] - c[0], v[1] - c[1], v[2] - c[2])),
    faces: fixed,
  });
  shape.centerOffset = new CANNON.Vec3(c[0], c[1], c[2]);
  return shape;
}

export function addConvex(body, shape) {
  body.addShape(shape, shape.centerOffset || new CANNON.Vec3());
}

// Extrude a convex quad (in the z/y plane) across x (half-width hw).
export function prismShape(quad, hw) {
  const verts = [];
  quad.forEach(([z, y]) => verts.push([-hw, y, z]));
  quad.forEach(([z, y]) => verts.push([hw, y, z]));
  const n = quad.length;
  const faces = [
    [...Array(n).keys()],
    [...Array(n).keys()].map((i) => i + n),
  ];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([i, j, j + n, i + n]);
  }
  return makeConvex(verts, faces);
}

export function setGroup(body, group, mask = -1) {
  body.collisionFilterGroup = group;
  body.collisionFilterMask = mask;
  body.shapes.forEach((s) => { s.collisionFilterGroup = group; s.collisionFilterMask = mask; });
}
