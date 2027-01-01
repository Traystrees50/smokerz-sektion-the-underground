import * as THREE from 'three';
import { roundedBox } from './geometry.js';

// User-entered display names create decorative crew avatars, never live players.
export function createCrewDisplay({ scene, heightAt }) {
  const group = new THREE.Group();
  scene.add(group);
  const colors = ['#39ff9b', '#a06bff', '#e8b53c', '#7fd7ff', '#ff9ecb', '#ff805f'];
  const dark = new THREE.MeshStandardMaterial({ color: '#273039', roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: '#c99169', roughness: 0.9 });
  const labels = [];
  function part(parent, geo, mat, x, y, z) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  }
  function rebuild(names) {
    for (const { texture, coat } of labels) { texture.dispose(); coat.dispose(); }
    for (const child of [...group.children]) {
      child.traverse(o => {
        if (o.isMesh) o.geometry.dispose();
        if (o.isSprite) o.material.dispose();
      });
      group.remove(child);
    }
    labels.length = 0;
    names.slice(0, 6).forEach((name, i) => {
      const x = 171 + i * 9, z = -124, y = heightAt(x, z);
      const root = new THREE.Group(); root.position.set(x, y, z); group.add(root);
      const coat = new THREE.MeshStandardMaterial({ color: colors[i], roughness: 0.8 });
      const body = new THREE.Group(); body.position.y = 0.2; root.add(body);
      part(root, new THREE.CylinderGeometry(0.9, 1, 0.2, 24), dark, 0, 0.1, 0);
      part(body, roundedBox(0.62, 0.72, 0.36), coat, 0, 1.08, 0);
      part(body, roundedBox(0.43, 0.43, 0.4), skin, 0, 1.72, 0);
      part(body, roundedBox(0.46, 0.13, 0.43), dark, 0, 1.94, 0);
      for (const sx of [-0.17, 0.17]) {
        part(body, roundedBox(0.2, 0.65, 0.22), dark, sx, 0.43, 0);
        part(body, roundedBox(0.22, 0.12, 0.36), dark, sx, 0.07, 0.05);
      }
      for (const sx of [-0.4, 0.4]) part(body, roundedBox(0.17, 0.6, 0.18), coat, sx, 1.08, 0);
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#101820'; ctx.fillRect(0, 0, 256, 64);
      ctx.fillStyle = colors[i]; ctx.font = '700 26px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(name, 128, 39, 240);
      const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture }));
      label.position.y = 2.65; label.scale.set(2.5, 0.62, 1); root.add(label);
      labels.push({ body, texture, coat, phase: i });
    });
  }
  function update(time, player) {
    group.visible = Math.hypot(player.x - 195, player.z + 124) < 120;
    if (!group.visible) return;
    for (const { body, phase } of labels) body.rotation.y = Math.sin(time * 0.7 + phase) * 0.25;
  }
  return { rebuild, update };
}
