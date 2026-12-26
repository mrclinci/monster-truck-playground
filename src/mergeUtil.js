// Merge the direct mesh children of a group into one mesh per material (fewer draw calls).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function mergeChildren(group, filter = () => true) {
  const byMat = new Map();
  const remove = [];
  group.updateMatrix();
  for (const child of group.children) {
    if (!child.isMesh || child.children.length || Array.isArray(child.material) || !filter(child)) continue;
    child.updateMatrix();
    let g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
    // keep only common attributes so everything can merge
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(child.matrix);
    if (!byMat.has(child.material)) byMat.set(child.material, []);
    byMat.get(child.material).push(g);
    remove.push(child);
  }
  remove.forEach((c) => group.remove(c));
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }
}
