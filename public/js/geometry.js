import * as THREE from 'three';

// A bevelled box with smooth edge normals, shared by characters and vehicles.
export function roundedBox(w, h, d, radius = Math.min(w, h, d) * 0.22) {
  const r = Math.min(radius, w / 2, h / 2, d / 2);
  const geometry = new THREE.BoxGeometry(w, h, d, 4, 4, 4);
  const pos = geometry.attributes.position, normal = geometry.attributes.normal;
  const p = new THREE.Vector3(), inner = new THREE.Vector3(), n = new THREE.Vector3();
  const limit = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
  const min = limit.clone().negate();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    inner.copy(p).clamp(min, limit);
    n.copy(p).sub(inner).normalize();
    p.copy(inner).addScaledVector(n, r);
    pos.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}
