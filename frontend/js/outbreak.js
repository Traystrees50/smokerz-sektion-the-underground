import * as THREE from 'three';
import { roundedBox } from './geometry.js';

// A field survey of wandering infected. Scans require proximity and no combat.
export function createOutbreak({ scene, heightAt, colliders }) {
  const skin = new THREE.MeshStandardMaterial({ color: '#78947a', roughness: 0.95 });
  const cloth = new THREE.MeshStandardMaterial({ color: '#51463e', roughness: 1 });
  const boots = new THREE.MeshStandardMaterial({ color: '#252a2c', roughness: 1 });
  const eyes = new THREE.MeshBasicMaterial({ color: '#e9bd70' });
  function mesh(parent, geo, mat, x, y, z) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  }
  const sites = [[-168, -145], [-214, -196], [-123, -195]];
  function clear(x, z) {
    return !colliders.some(c => c.h > 0.5 &&
      Math.abs(c.mesh.position.x - x) < c.w / 2 + 2 &&
      Math.abs(c.mesh.position.z - z) < c.d / 2 + 2);
  }
  const actors = sites.map(([x, z], id) => {
    for (let r = 0; r < 18 && !clear(x, z); r += 2) {
      for (let a = 0; a < 8; a++) {
        const px = x + Math.cos(a * Math.PI / 4) * r, pz = z + Math.sin(a * Math.PI / 4) * r;
        if (clear(px, pz)) { x = px; z = pz; break; }
      }
    }
    const root = new THREE.Group(), limbs = [];
    mesh(root, roundedBox(0.62, 0.72, 0.37), cloth, 0, 1.1, 0);
    const head = mesh(root, roundedBox(0.43, 0.44, 0.41), skin, 0, 1.7, 0.04);
    head.rotation.z = id % 2 ? -0.18 : 0.16;
    for (const sx of [-0.1, 0.1]) mesh(root, new THREE.SphereGeometry(0.04, 8, 6), eyes, sx, 1.74, 0.25);
    for (const sx of [-0.36, 0.36]) {
      const pivot = new THREE.Group(); pivot.position.set(sx, 1.39, 0); root.add(pivot);
      mesh(pivot, new THREE.CapsuleGeometry(0.09, 0.34, 3, 8), cloth, 0, -0.23, 0);
      mesh(pivot, new THREE.SphereGeometry(0.09, 8, 6), skin, 0, -0.5, 0);
      limbs.push(pivot);
    }
    for (const sx of [-0.15, 0.15]) {
      const pivot = new THREE.Group(); pivot.position.set(sx, 0.76, 0); root.add(pivot);
      mesh(pivot, new THREE.CapsuleGeometry(0.1, 0.43, 3, 8), boots, 0, -0.32, 0);
      mesh(pivot, roundedBox(0.21, 0.13, 0.35), boots, 0, -0.68, 0.06);
      limbs.push(pivot);
    }
    const ring = mesh(root, new THREE.RingGeometry(0.7, 0.76, 24),
      new THREE.MeshBasicMaterial({ color: '#e9bd70', side: THREE.DoubleSide, transparent: true, opacity: 0.65 }), 0, 0.05, 0);
    ring.rotation.x = -Math.PI / 2;
    root.visible = false; scene.add(root);
    return { id, root, limbs, x, z, phase: id * 2.1 };
  });
  function update(dt, progress, player, hidden = false) {
    for (const a of actors) {
      const scanned = progress?.scanned?.includes(a.id);
      a.root.visible = Boolean(progress?.started && !progress.complete && !scanned && !hidden &&
        Math.hypot(player.x - a.x, player.z - a.z) < 110);
      if (!a.root.visible) continue;
      a.phase += dt * 4;
      const x = a.x + Math.sin(a.phase * 0.22) * 1.6;
      const z = a.z + Math.cos(a.phase * 0.22) * 1.6;
      a.root.position.set(x, heightAt(x, z), z);
      a.root.rotation.y = Math.atan2(Math.cos(a.phase * 0.22), -Math.sin(a.phase * 0.22));
      a.root.rotation.z = Math.sin(a.phase) * 0.035;
      a.limbs[0].rotation.x = -0.7 + Math.sin(a.phase) * 0.18;
      a.limbs[1].rotation.x = -0.7 - Math.sin(a.phase) * 0.18;
      a.limbs[2].rotation.x = Math.sin(a.phase) * 0.38;
      a.limbs[3].rotation.x = -Math.sin(a.phase) * 0.38;
    }
  }
  function target(progress) {
    if (!progress?.started || progress.complete) return null;
    const a = actors.find(a => !progress.scanned?.includes(a.id));
    if (!a) return { x: 0, z: -19, label: 'Return to HQ' };
    return { x: a.root.visible ? a.root.position.x : a.x, z: a.root.visible ? a.root.position.z : a.z, label: 'Scan infected ' + (a.id + 1) };
  }
  function nearby(progress, pos) {
    if (!progress?.started || progress.complete) return null;
    return actors.find(a => !progress.scanned?.includes(a.id) && a.root.visible &&
      Math.hypot(a.root.position.x - pos.x, a.root.position.z - pos.z) < 3.2) || null;
  }
  return { update, target, nearby };
}
