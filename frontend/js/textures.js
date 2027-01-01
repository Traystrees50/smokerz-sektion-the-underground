// Procedural canvas textures — no image files, no network, deterministic enough.
import * as THREE from 'three';

const S = 256;

function canvas() {
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  return c;
}

function finish(c, repeatX, repeatY) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function speckle(g, count, colors, alpha) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    g.globalAlpha = alpha * (0.4 + Math.random() * 0.6);
    const r = 0.5 + Math.random() * 2.4;
    g.beginPath();
    g.arc(Math.random() * S, Math.random() * S, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

export function asphalt() {
  const c = canvas(), g = c.getContext('2d');
  g.fillStyle = '#30363b'; g.fillRect(0, 0, S, S);
  // Fine aggregate and restrained straight repair seams.
  speckle(g, 9500, ['#22282d', '#42494e', '#555b60'], 0.32);
  g.strokeStyle = 'rgba(17,22,26,.25)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, 78); g.lineTo(86, 80); g.lineTo(174, 77); g.lineTo(S, 79); g.stroke();
  g.fillStyle = 'rgba(25,30,34,.1)'; g.fillRect(135, 155, 42, 27);
  return finish(c, 6, 50);
}

export function paving() {
  const c = canvas();
  const g = c.getContext('2d');
  g.fillStyle = '#565e64';
  g.fillRect(0, 0, S, S);
  speckle(g, 500, ['#616a70', '#4b5257'], 0.5);
  g.strokeStyle = '#3f464b';
  g.lineWidth = 2;
  const cell = S / 4;
  for (let i = 0; i <= 4; i++) {
    g.beginPath(); g.moveTo(i * cell, 0); g.lineTo(i * cell, S); g.stroke();
    g.beginPath(); g.moveTo(0, i * cell); g.lineTo(S, i * cell); g.stroke();
  }
  g.fillStyle = '#4a5157';
  for (let i = 0; i < 26; i++) g.fillRect(Math.random() * S, Math.random() * S, 3, 2);
  return finish(c, 3, 40);
}

function facade(base, mortar, brick) {
  const c = canvas();
  const g = c.getContext('2d');
  g.fillStyle = mortar;
  g.fillRect(0, 0, S, S);
  // deep joint shadow so bricks read at distance
  g.globalAlpha = 0.35;
  const rows = 10;
  const bw = S / 6;
  const bh = S / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? bw / 2 : 0;
    for (let b = -1; b < 7; b++) {
      g.fillStyle = base;
      g.globalAlpha = 0.75 + Math.random() * 0.25;
      g.fillRect(b * bw + offset + 2.5, r * bh + 2.5, bw - 5, bh - 5);
    }
  }
  g.globalAlpha = 1;
  speckle(g, 300, [brick, mortar], 0.25);
  // grime running down from the parapet
  for (let i = 0; i < 10; i++) {
    g.fillStyle = 'rgba(0,0,0,.16)';
    g.fillRect(Math.random() * S, 0, 2 + Math.random() * 6, 20 + Math.random() * 70);
  }
  return finish(c, 6, 6);
}

export function facadeConcrete() { return facade('#6a747d', '#525b63', '#7b858d'); }
export function facadeDark() { return facade('#3a434b', '#2a3138', '#454f58'); }
export function facadeBrick() { return facade('#5b3a48', '#3d2733', '#6b4756'); }

// Neutral, seamless microtexture keeps the terrain's district colors visible.
export function terrainGrain() {
  const c = canvas(), g = c.getContext('2d');
  const pixels = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const hash = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    const grain = hash - Math.floor(hash);
    const wave = Math.sin(x / S * Math.PI * 8) * Math.cos(y / S * Math.PI * 6);
    const v = Math.round(235 + grain * 17 + wave * 3);
    const i = (y * S + x) * 4;
    pixels.data.set([v, v, v, 255], i);
  }
  g.putImageData(pixels, 0, 0);
  return finish(c, 100, 100);
}

export function windowGrid() {
  const c = canvas(), g = c.getContext('2d');
  for (let row = 0; row < 6; row++) for (let col = 0; col < 4; col++) {
    const x = col * 64 + 8, y = row * (S / 6) + 5;
    g.fillStyle = '#202a32'; g.fillRect(x, y, 48, 32);
    g.fillStyle = (row * 7 + col * 3) % 5 === 0 ? '#a69b77' : '#577586';
    g.fillRect(x + 3, y + 3, 42, 24);
    g.fillStyle = '#8298a0'; g.fillRect(x + 3, y + 3, 42, 2);
    g.fillStyle = '#283741'; g.fillRect(x + 23, y + 3, 2, 24);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
