import * as THREE from 'three';

// Repeated avenue fixtures use instancing to keep draw calls low.
export function addStreetDetails({ scene, districts, heightAt, colliders, sign }) {
  const poles = [], arms = [], shades = [], lenses = [];
  const clear = (x, z) => !colliders.some(c =>
    Math.abs(c.mesh.position.x - x) < c.w / 2 + 0.7 &&
    Math.abs(c.mesh.position.z - z) < c.d / 2 + 0.7);
  for (const district of districts) {
    const length = Math.hypot(district.x, district.z);
    if (length < 20) continue;
    const dx = district.x / length, dz = district.z / length;
    for (let s = 22; s < length - 12; s += 22) for (const side of [-1, 1]) {
      const x = dx * s + dz * side * 7.7, z = dz * s - dx * side * 7.7;
      if (!clear(x, z)) continue;
      const y = heightAt(x, z), ix = -dz * side, iz = dx * side;
      const yaw = Math.atan2(ix, iz);
      poles.push([x, y + 2.7, z, 1, 1, 1, yaw]);
      arms.push([x + ix * 0.65, y + 5.35, z + iz * 0.65, 1, 1, 1, yaw]);
      shades.push([x + ix * 1.25, y + 5.3, z + iz * 1.25, 1, 1, 1, yaw]);
      lenses.push([x + ix * 1.25, y + 5.2, z + iz * 1.25, 1, 1, 1, yaw]);
    }
    const sx = district.x - dx * 24 + dz * 11, sz = district.z - dz * 24 - dx * 11;
    if (clear(sx, sz)) {
      const yaw = Math.atan2(-dx, -dz);
      sign(sx, sz, district.name.toUpperCase(), district.accent, yaw, 0.85);
      for (const side of [-1, 1]) {
        const x = sx + Math.cos(yaw) * side * 2.5, z = sz - Math.sin(yaw) * side * 2.5;
        poles.push([x, heightAt(x, z) + 1.75, z, 1, 0.65, 1, yaw]);
      }
    }
  }
  const metal = new THREE.MeshStandardMaterial({ color: '#39444c', roughness: 0.55, metalness: 0.65 });
  const glow = new THREE.MeshStandardMaterial({ color: '#ffe3ab', emissive: '#ffcf81', emissiveIntensity: 0.7 });
  const dummy = new THREE.Object3D();
  function batch(geometry, material, transforms, shadow) {
    const m = new THREE.InstancedMesh(geometry, material, transforms.length);
    transforms.forEach(([x, y, z, sx, sy, sz, yaw], i) => {
      dummy.position.set(x, y, z); dummy.scale.set(sx, sy, sz);
      dummy.rotation.set(0, yaw, 0); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
    });
    m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m);
  }
  batch(new THREE.CylinderGeometry(0.075, 0.13, 5.4, 8), metal, poles, true);
  batch(new THREE.BoxGeometry(0.1, 0.1, 1.4), metal, arms, true);
  batch(new THREE.BoxGeometry(0.42, 0.18, 0.68), metal, shades, true);
  batch(new THREE.BoxGeometry(0.33, 0.04, 0.55), glow, lenses, false);
}
