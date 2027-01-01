import * as THREE from 'three';
import { createWorld, DISTRICTS, CREW, HALF, CELL, heightAt, onRoad, districtAt, waterMats } from './world.js';
import { createHunt, makeChallenges, TYPES, RARITY } from './hunt.js';
import { createStory } from './story.js';
import { blank as blankProg, addXp, checkAchievements, MISSIONS, missionById, xpFor, MAX_LEVEL } from './progression.js';
import { loadCommunity, buildCommunity, OFFICIAL } from './community.js';
import { blip, step, click, engine, action, setSoundEnabled } from '../audio/sfx.js';
import { initRadio } from './radio.js';
import { roundedBox } from './geometry.js';
import { createOutbreak } from './outbreak.js';
import { createCrewDisplay } from './crew-display.js';
import { addStreetDetails } from './street-detail.js';
import { API, WS_URL } from './api.js';
import * as Auth from './auth.js';
import { createNPCs } from './npcs.js';
import { createCasino } from './casino.js';
import { asphalt as texAsphalt, paving as texPaving, terrainGrain } from './textures.js';
const D = (id) => DISTRICTS.find((d) => d.id === id);

/* ============================ SETUP ============================ */
const canvas = document.getElementById('view');
const coarse = matchMedia('(pointer: coarse)').matches || innerWidth < 820;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.setPixelRatio(coarse ? Math.min(devicePixelRatio, 1.25) : Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(320, 24, 16),
  new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
);
{
  const pos = sky.geometry.attributes.position;
  const col = [];
  const top = new THREE.Color('#123a57');
  const mid = new THREE.Color('#4d93ad');
  const low = new THREE.Color('#c8d8c9');
  for (let i = 0; i < pos.count; i++) {
    const t = clamp(pos.getY(i) / 320, -1, 1);
    const c = t > 0.15 ? mid.clone().lerp(top, clamp((t - 0.15) / 0.8, 0, 1))
                       : low.clone().lerp(mid, clamp((t + 0.35) / 0.5, 0, 1));
    col.push(c.r, c.g, c.b);
  }
  sky.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
}
scene.add(sky);
scene.fog = new THREE.Fog('#9fc0c6', coarse ? 95 : 150, coarse ? 215 : 320);

const isPortrait = () => innerHeight > innerWidth;
const camera = new THREE.PerspectiveCamera(isPortrait() || innerWidth < 820 ? 76 : 62, innerWidth / innerHeight, 0.1, 500);

const hemi = new THREE.HemisphereLight('#d6f0ff', '#556b4a', 2.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff0d0', 2.6);
sun.target.position.set(0, 0, 0);
sun.position.set(45, 80, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(coarse ? 512 : 1536, coarse ? 512 : 1536);
sun.shadow.bias = -0.0004;
const SH = coarse ? 46 : 70;
sun.shadow.camera.left = -SH; sun.shadow.camera.right = SH;
sun.shadow.camera.top = SH; sun.shadow.camera.bottom = -SH;
sun.shadow.normalBias = 0.035;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun); scene.add(sun.target);
const fill = new THREE.DirectionalLight('#bcd6ff', 0.55);
fill.position.set(-40, 30, -25);
scene.add(fill);
const neonA = new THREE.PointLight('#39ff9b', 1.5, 40); neonA.position.set(-18, 8, 18); scene.add(neonA);
const neonB = new THREE.PointLight('#a06bff', 1.4, 40); neonB.position.set(22, 8, -20); scene.add(neonB);

addEventListener('resize', () => {
  camera.fov = isPortrait() || innerWidth < 820 ? 76 : 62;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

/* ============================ HELPERS ============================ */
let seed = 1337;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const rrange = (a, b) => a + rnd() * (b - a);


const CELLS = CELL;
const world = createWorld(scene, rnd);
addStreetDetails({ scene, districts: DISTRICTS, heightAt, colliders: world.colliders, sign: world.sign });
const colliders = world.colliders;
world.lots = [];
const blockMat = world.M;
const M = world.M;
const addBox = (mesh, w, d, h) => colliders.push({ mesh, w, d, h });
const HQ = { x: 0, z: -30 };

/* ============================ TERRAIN ============================ */
const terrainGeo = new THREE.PlaneGeometry(HALF * 2, HALF * 2, 256, 256);
terrainGeo.rotateX(-Math.PI / 2);
{
  const pos = terrainGeo.attributes.position;
  const colors = [];
  const cGrass = new THREE.Color('#54764b');
  const cCity = new THREE.Color('#626973');
  const cDirt = new THREE.Color('#78674e');
  const cRock = new THREE.Color('#716c64');
  // Keep the seeded world and collectible placements compatible with existing saves.
  for (let i = 0; i < 129 * 129 * 3; i++) rnd();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    const y = pos.getY(i);
    const d = districtAt(x, z);
    const c = cGrass.clone().lerp(cRock, clamp((y - 2) / 8, 0, 1))
      .lerp(cDirt, clamp((-y - 0.5) / 6, 0, 1));
    if (d) {
      const urban = ['sektion', 'trap', 'creator', 'docks', 'bazaar', 'arena'].includes(d.id);
      const blend = clamp((d.r - Math.hypot(x - d.x, z - d.z)) / 14, 0, 1);
      c.lerp(d.id === 'tunnels' ? cRock : urban ? cCity : cGrass, blend * blend * (3 - 2 * blend));
    }
    c.multiplyScalar(0.98 + 0.035 * Math.sin(x * 0.11) * Math.cos(z * 0.09));
    colors.push(c.r, c.g, c.b);
  }
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
}
const terrainMat = new THREE.MeshStandardMaterial({ map: terrainGrain(), vertexColors: true, roughness: 0.95, metalness: 0.02 });
// Tile the terrain so the renderer can skip ground outside the camera view.
for (let tz = 0; tz < 8; tz++) for (let tx = 0; tx < 8; tx++) {
  const tile = new THREE.PlaneGeometry(1, 1, 32, 32);
  tile.setAttribute('color', new THREE.Float32BufferAttribute(33 * 33 * 3, 3));
  for (const name of ['position', 'normal', 'color', 'uv']) {
    const src = terrainGeo.getAttribute(name), dst = tile.getAttribute(name);
    for (let z = 0; z <= 32; z++) for (let x = 0; x <= 32; x++) {
      const a = (tz * 32 + z) * 257 + tx * 32 + x, b = z * 33 + x;
      for (let k = 0; k < src.itemSize; k++) dst.array[b * dst.itemSize + k] = src.array[a * src.itemSize + k];
    }
  }
  tile.computeBoundingSphere();
  const terrain = new THREE.Mesh(tile, terrainMat);
  terrain.receiveShadow = true; scene.add(terrain);
}
terrainGeo.dispose();

// ground detail
{
  const tuftGeo = new THREE.ConeGeometry(0.22, 0.7, 4);
  const tuftMat = new THREE.MeshStandardMaterial({ color: '#4f9450', roughness: 1, flatShading: true });
  const inst = new THREE.InstancedMesh(tuftGeo, tuftMat, 1400);
  const m = new THREE.Matrix4();
  let n = 0;
  for (let i = 0; i < 6000 && n < 1400; i++) {
    const x = rrange(-HALF + 4, HALF - 4), z = rrange(-HALF + 4, HALF - 4);
    if (onRoad(x, z)) continue;
    m.makeRotationY(rnd() * 3);
    m.setPosition(x, heightAt(x, z) + 0.3, z);
    inst.setMatrixAt(n++, m);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.castShadow = false;
  scene.add(inst);
}

const trees = world.swayers;
const rocks = [];

/* ============================ COLLECTIBLES ============================ */
const hunt = createHunt({
  scene, heightAt, rnd, districts: DISTRICTS,
  onDiscover: (e) => toast(`puzzle solved — the stash opened near the vault (${e?.x?.toFixed(0)}, ${e?.z?.toFixed(0)})`),
});
const items = hunt.entries;
const itemRingGeometry = new THREE.RingGeometry(0.68, 0.74, 24);
itemRingGeometry.rotateX(-Math.PI / 2);
const itemRings = new THREE.InstancedMesh(itemRingGeometry,
  new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }),
  items.length + 256);
itemRings.frustumCulled = false;
itemRings.count = 0;
scene.add(itemRings);
const ringTransform = new THREE.Object3D();
const rarityColors = Object.fromEntries(Object.entries(RARITY).map(([id, r]) => [id, new THREE.Color(r.color)]));

const story = createStory({ scene, heightAt, districts: DISTRICTS });
const PLOT_LINES = [
  ['TRAYSTREES50', 'Half the crew is shorted and the manifest went missing in the docks. Get it back and we can trace who lifted it.'],
  ['DOCK CREW', "Manifest is in the BONDED warehouse. Go on, before the cold store thaws."],
  ['BAZAAR DECODER', "This is cypher-locked. Two hundred buds of work. Pay up and it opens."],
  ['TUNNEL RELAY', 'Decoder is live, the mast is dead. Someone wants these tunnels quiet.'],
  ['ARENA KEEPER', 'Nobody runs the Row without the seal. Take it from the pit like everyone else.'],
  ['MOONBOOTMURPHY', "So it was the Row skimming the runs. Seal's mine now. You want a cut or a hideout?"],
];
document.getElementById('findTotal').textContent = items.length;

/* ---------- street npcs + quests ---------- */
const npcSys = createNPCs({ scene, heightAt });
const npcQuest = { npc: null, typeId: null, need: 3, got: 0, reward: 120 };
const npcBox = document.getElementById('npcBox');
const challenges = makeChallenges(localStorage.getItem('sz-id') || 'anon');
function refreshChallenges() {
  const fresh = makeChallenges(state.id);
  for (const period of ['daily', 'weekly']) {
    if (challenges[period].key !== fresh[period].key) challenges[period] = fresh[period];
  }
}

/* ---------- audio (see /audio/sfx.js) ---------- */

/* ---------- footstep dust ---------- */
const dustGeo = new THREE.PlaneGeometry(0.4, 0.4);
const dustMat = new THREE.MeshBasicMaterial({ color: '#cfd8c8', transparent: true, opacity: 0.4, depthWrite: false });
const dust = [];
for (let i = 0; i < 22; i++) {
  const m = new THREE.Mesh(dustGeo, dustMat.clone());
  m.rotation.x = -Math.PI / 2;
  m.visible = false;
  m.userData.life = 0;
  scene.add(m);
  dust.push(m);
}
let dustIdx = 0;
function puff(pos) {
  const m = dust[dustIdx++ % dust.length];
  m.position.set(pos.x + (rnd() - 0.5) * 0.3, pos.y + 0.06, pos.z + (rnd() - 0.5) * 0.3);
  m.scale.setScalar(0.7 + rnd() * 0.4);
  m.visible = true;
  m.userData.life = 1;
}
function updateDust(dt) {
  for (const m of dust) {
    if (!m.visible) continue;
    m.userData.life -= dt * 1.7;
    if (m.userData.life <= 0) { m.visible = false; continue; }
    m.material.opacity = m.userData.life * 0.35;
    m.scale.multiplyScalar(1 + dt * 1.9);
  }
}

/* ---------- book + map state ---------- */
const huntProgress = { book: {}, found: [], completed: {} };
const prog = blankProg();
prog.progress = {};

function discovered(e) {
  huntProgress.found.push({ id: e.userData.id, typeId: e.userData.typeId, rarity: e.userData.rarity, x: +e.position.x.toFixed(1), z: +e.position.z.toFixed(1), d: e.userData.district, ts: Date.now() });
  huntProgress.book[e.userData.typeId] = (huntProgress.book[e.userData.typeId] || 0) + 1;
  refreshChallenges();
  for (const period of ['daily', 'weekly']) {
    const ch = challenges[period];
    if (ch.typeId !== e.userData.typeId || ch.got >= ch.need) continue;
    ch.got++;
    if (ch.got === ch.need) { state.buds += ch.reward; toast(`${period.toUpperCase()} DONE · +${ch.reward} buds`); }
  }
  const totals = TYPES.map((t) => [t.id, items.filter((i) => i.userData.typeId === t.id).length]);
  for (const [id, total] of totals) {
    if (total && (huntProgress.book[id] || 0) === total) {
      huntProgress.completed = huntProgress.completed || {};
      if (!huntProgress.completed[id]) {
        huntProgress.completed[id] = 1;
        state.buds += 150;
        toast(`COLLECTION COMPLETE · ${id.toUpperCase()} · +150 buds`);
      }
    }
  }
}

/* ============================ BRAND: SIGNAGE, GOAT, SMOKE ============================ */
const goldMat = new THREE.MeshStandardMaterial({ color: '#e8b53c', metalness: 0.85, roughness: 0.28, emissive: '#6d4a06', emissiveIntensity: 0.55 });
const goldDark = new THREE.MeshStandardMaterial({ color: '#8a6413', metalness: 0.8, roughness: 0.5 });
const smokeTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, '#ffffff88');
  grad.addColorStop(0.45, '#cfc6ff33');
  grad.addColorStop(1, '#00000000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

// drifting smoke volumes
{
  const geo = new THREE.BufferGeometry();
  const N = 260;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = rrange(-HALF, HALF);
    pos[i * 3 + 1] = rrange(0.4, 9);
    pos[i * 3 + 2] = rrange(-HALF, HALF);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ map: smokeTex, size: 16, transparent: true, opacity: 0.34, depthWrite: false, color: '#cfc3ff', blending: THREE.AdditiveBlending });
  const smoke = new THREE.Points(geo, mat);
  smoke.frustumCulled = false;
  scene.add(smoke);
  window.__smoke = smoke;
}

// signage board drawn to a texture
function signTexture(lines, accent = '#39ff9b') {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#05070a'; g.fillRect(0, 0, 512, 256);
  g.strokeStyle = accent; g.lineWidth = 6; g.strokeRect(10, 10, 492, 236);
  g.fillStyle = accent; g.textAlign = 'center';
  g.font = '900 62px ui-sans-serif,sans-serif';
  g.fillText(lines[0], 256, 110);
  g.fillStyle = '#e8b53c'; g.font = '800 30px ui-sans-serif,sans-serif';
  g.fillText(lines[1] || '', 256, 165);
  g.fillStyle = '#8f9a93'; g.font = '700 17px ui-sans-serif,sans-serif';
  g.fillText(lines[2] || '', 256, 205);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function billboard(x, z, rotY, lines, accent) {
  const mat = new THREE.MeshBasicMaterial({ map: signTexture(lines, accent), toneMapped: false });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(11, 5.5), mat);
  m.position.set(x, 7.6, z); m.rotation.y = rotY;
  scene.add(m);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(11.6, 6.1, 0.3), goldDark);
  frame.position.copy(m.position); frame.rotation.y = rotY; frame.position.z += Math.cos(rotY) < 0 ? 0.2 : -0.2;
  scene.add(frame);
  const glow = new THREE.PointLight(accent, 1.1, 22);
  glow.position.set(x, 7, z + (Math.cos(rotY) < 0 ? 2 : -2));
  scene.add(glow);
}

billboard(-26, 4, Math.PI * 0.5, ['SMOKERZ', 'SEKTION', 'ENTER THE UNDERGROUND'], '#a06bff');
billboard(26, -10, -Math.PI * 0.5, ['SELFMADE', 'WELCOME CODE', 'THE UNDERGROUND'], '#39ff9b');
billboard(0, 34, 0, ['TRAYS TREES', 'FOUNDER', 'KICK.COM/TRAYSTREES50'], '#e8b53c');

/* ================= SMOKERZ SEKTION ENTRANCE / CITY GATEWAY =================
   Grand spawn gateway across the main road (spawn 0,24 looking north to HQ):
   Matrix-green + gold arch, twin crowned-goat towers, readable signs both
   ways, hanging banners, string lights, braziers and a plaza carpet.
   Performance: shared materials, instanced bulbs/bollards, 2 point lights. */
{
  const GATE_Z = 0;
  const gate = new THREE.Group();
  gate.name = 'smokerz-sektion-entrance-gateway';
  scene.add(gate);

  const stone = new THREE.MeshStandardMaterial({ color: '#10161a', roughness: 0.82, metalness: 0.18 });
  const stoneTrim = new THREE.MeshStandardMaterial({ color: '#1c2a24', roughness: 0.7, metalness: 0.25 });
  const neonGreen = new THREE.MeshStandardMaterial({ color: '#39ff9b', emissive: '#19e67c', emissiveIntensity: 1.9, roughness: 0.35 });
  const flameMat = new THREE.MeshBasicMaterial({ color: '#39ff9b', transparent: true, opacity: 0.82, toneMapped: false });
  const add = (mesh, x, y, z, parent = gate) => { mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
  const boxAt = (w, h, d, mat, x, y, z) => {
    const m = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z);
    m.castShadow = true; m.receiveShadow = true; return m;
  };
  const canvasTex = (w, h, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  const matrixRain = (g, w, h, alpha = 0.16) => {
    g.save(); g.globalAlpha = alpha; g.fillStyle = '#39ff9b';
    g.font = '700 26px ui-monospace,monospace'; g.textAlign = 'left';
    const glyphs = 'アイウエオカキクケコサシスセソ0123456789$GOAT';
    for (let x = 8; x < w; x += 34) {
      const off = (x * 37) % 90;
      for (let y = -off; y < h; y += 34) g.fillText(glyphs[(x + y + 900) % glyphs.length], x, y);
    }
    g.restore();
  };
  const drawGoat = (g, cx, cy, s) => {
    g.save(); g.translate(cx, cy); g.scale(s, s); g.lineCap = 'round'; g.lineJoin = 'round';
    // curled horns
    g.strokeStyle = '#e8b53c'; g.lineWidth = 13;
    for (const sx of [-1, 1]) {
      g.beginPath(); g.arc(sx * 58, -42, 38, sx > 0 ? Math.PI * 0.95 : Math.PI * 1.55, sx > 0 ? Math.PI * 2.25 : Math.PI * 0.75, sx < 0); g.stroke();
      g.beginPath(); g.moveTo(sx * 34, -58); g.quadraticCurveTo(sx * 88, -92, sx * 96, -28); g.stroke();
    }
    // crown
    g.fillStyle = '#e8b53c'; g.strokeStyle = '#8a6413'; g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-42, -72); g.lineTo(-46, -118); g.lineTo(-18, -88); g.lineTo(0, -128);
    g.lineTo(18, -88); g.lineTo(46, -118); g.lineTo(42, -72); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#39ff9b'; g.beginPath(); g.moveTo(0, -104); g.lineTo(11, -86); g.lineTo(0, -68); g.lineTo(-11, -86); g.closePath(); g.fill();
    // face + beard
    const face = g.createLinearGradient(0, -70, 0, 110);
    face.addColorStop(0, '#d7dde2'); face.addColorStop(0.55, '#8d979e'); face.addColorStop(1, '#4c565e');
    g.fillStyle = face; g.strokeStyle = '#11161a'; g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-40, -66); g.lineTo(40, -66); g.lineTo(30, 28); g.lineTo(13, 76); g.lineTo(0, 118);
    g.lineTo(-13, 76); g.lineTo(-30, 28); g.closePath(); g.fill(); g.stroke();
    // ears, shades, muzzle
    g.fillStyle = '#6d777f';
    for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * 52, -38, 24, 10, sx * 0.55, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#05080a';
    g.beginPath(); g.roundRect(-44, -42, 88, 30, 9); g.fill();
    g.strokeStyle = '#39ff9b'; g.lineWidth = 4; g.stroke();
    g.fillStyle = '#39ff9b';
    for (const sx of [-1, 1]) { g.beginPath(); g.arc(sx * 21, -27, 5, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#20262b'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 8); g.lineTo(0, 34); g.moveTo(-14, 46); g.quadraticCurveTo(0, 56, 14, 46); g.stroke();
    g.restore();
  };

  const mainSignTex = canvasTex(2048, 420, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#07130d'); bg.addColorStop(0.55, '#030806'); bg.addColorStop(1, '#0a1f13');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    matrixRain(g, w, h, 0.13);
    g.strokeStyle = '#e8b53c'; g.lineWidth = 10; g.strokeRect(18, 18, w - 36, h - 36);
    g.strokeStyle = '#39ff9b'; g.lineWidth = 3; g.strokeRect(42, 42, w - 84, h - 84);
    drawGoat(g, 190, 218, 1.08);
    drawGoat(g, w - 190, 218, 1.08);
    g.textAlign = 'center';
    g.shadowColor = '#39ff9b'; g.shadowBlur = 26;
    const title = g.createLinearGradient(0, 70, 0, 230);
    title.addColorStop(0, '#ffffff'); title.addColorStop(0.45, '#b9ffd9'); title.addColorStop(1, '#22e884');
    g.fillStyle = title; g.font = '900 138px ui-sans-serif,system-ui,sans-serif';
    g.fillText('SMOKERZ SEKTION', w / 2, 205);
    g.shadowBlur = 14; g.shadowColor = '#e8b53c'; g.fillStyle = '#e8b53c';
    g.font = '900 58px ui-sans-serif,system-ui,sans-serif';
    g.fillText('TRAYSTREES50', w / 2, 292);
    g.shadowBlur = 10; g.shadowColor = '#39ff9b'; g.fillStyle = '#39ff9b';
    g.font = '800 46px ui-sans-serif,system-ui,sans-serif';
    g.fillText('ENTER THE UNDERGROUND', w / 2, 362);
  });
  const bannerTex = (word) => canvasTex(384, 1024, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0a2416'); bg.addColorStop(1, '#030806');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    matrixRain(g, w, h, 0.15);
    g.strokeStyle = '#e8b53c'; g.lineWidth = 8; g.strokeRect(16, 16, w - 32, h - 32);
    drawGoat(g, w / 2, 190, 0.82);
    g.textAlign = 'center'; g.shadowColor = '#39ff9b'; g.shadowBlur = 16;
    g.fillStyle = '#eafff3'; g.font = '900 82px ui-sans-serif,system-ui,sans-serif';
    [...word].forEach((ch, i) => g.fillText(ch, w / 2, 430 + i * 82));
    g.shadowBlur = 0; g.fillStyle = '#e8b53c'; g.font = '900 34px ui-sans-serif,sans-serif';
    g.fillText('★ ★ ★', w / 2, h - 52);
  });
  const matrixTex = canvasTex(256, 1024, (g, w, h) => {
    g.fillStyle = '#020604'; g.fillRect(0, 0, w, h);
    matrixRain(g, w, h, 0.55);
    g.strokeStyle = '#39ff9b'; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16);
  });
  const emblemTex = canvasTex(512, 512, (g, w, h) => {
    g.save(); g.beginPath(); g.arc(256, 256, 248, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#04120a'; g.fillRect(0, 0, w, h);
    matrixRain(g, w, h, 0.12); g.restore();
    g.strokeStyle = '#e8b53c'; g.lineWidth = 14; g.beginPath(); g.arc(256, 256, 232, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#39ff9b'; g.lineWidth = 4; g.beginPath(); g.arc(256, 256, 208, 0, Math.PI * 2); g.stroke();
    drawGoat(g, 256, 268, 1.35);
  });

  /* ---- plaza + entrance carpet (spawn stands on the goat emblem) ---- */
  const plaza = add(new THREE.Mesh(
    new THREE.CircleGeometry(17, 48),
    new THREE.MeshStandardMaterial({ color: '#17211d', roughness: 0.92 })
  ), 0, 0.045, 16);
  plaza.rotation.x = -Math.PI / 2; plaza.scale.set(1, 0.78, 1); plaza.receiveShadow = true;
  for (const [r, mat, y] of [[16.4, goldMat, 0.065], [13.8, neonGreen, 0.07], [10.6, goldDark, 0.065]]) {
    const ring = add(new THREE.Mesh(new THREE.RingGeometry(r - 0.22, r, 56), mat), 0, y, 16);
    ring.rotation.x = -Math.PI / 2; ring.scale.set(1, 0.78, 1);
  }
  const carpet = add(new THREE.Mesh(
    new THREE.PlaneGeometry(7.4, 38),
    new THREE.MeshStandardMaterial({ color: '#07351f', roughness: 0.96 })
  ), 0, 0.075, 12);
  carpet.rotation.x = -Math.PI / 2; carpet.receiveShadow = true;
  for (const sx of [-1, 1]) {
    const edge = add(new THREE.Mesh(new THREE.PlaneGeometry(0.32, 38), goldMat), sx * 3.85, 0.085, 12);
    edge.rotation.x = -Math.PI / 2;
  }
  const emblem = add(new THREE.Mesh(
    new THREE.CircleGeometry(3.1, 40),
    new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true, toneMapped: false })
  ), 0, 0.095, 24);
  emblem.rotation.x = -Math.PI / 2;

  /* ---- twin towers ---- */
  for (const sx of [-1, 1]) {
    const x = sx * 13.6;
    boxAt(3.6, 1, 3.6, stoneTrim, x, 0.5, GATE_Z);
    boxAt(2.5, 11.6, 2.5, stone, x, 6.3, GATE_Z);
    boxAt(3.1, 0.65, 3.1, goldMat, x, 12.25, GATE_Z);
    boxAt(2.8, 0.4, 2.8, neonGreen, x, 1.25, GATE_Z);
    // gold corner trim + Matrix panels facing spawn and city
    for (const cx of [-1.18, 1.18]) boxAt(0.18, 10.6, 0.18, goldMat, x + cx, 6.4, GATE_Z + 1.18);
    for (const fz of [1, -1]) {
      const panel = add(new THREE.Mesh(
        new THREE.PlaneGeometry(1.55, 8.6),
        new THREE.MeshBasicMaterial({ map: matrixTex, toneMapped: false })
      ), x, 6.5, GATE_Z + fz * 1.28);
      if (fz < 0) panel.rotation.y = Math.PI;
      const medallion = add(new THREE.Mesh(
        new THREE.CircleGeometry(1.05, 32),
        new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true, toneMapped: false })
      ), x, 10.9, GATE_Z + fz * 1.34);
      if (fz < 0) medallion.rotation.y = Math.PI;
    }
    // crown spikes on each tower
    for (let i = -1; i <= 1; i++) {
      const spike = add(new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.5 - Math.abs(i) * 0.35, 6), goldMat), x + i * 0.85, 13.25, GATE_Z);
      spike.castShadow = true;
    }
    addBox({ position: new THREE.Vector3(x, 0, GATE_Z) }, 3.4, 3.4, 12);

    // green-flame braziers flanking the carpet
    const bx = sx * 6.4, bz = GATE_Z + 3.4;
    const bowl = add(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.45, 0.65, 10), goldDark), bx, 1.15, bz);
    bowl.castShadow = true;
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 0.95, 8), stone), bx, 0.48, bz);
    const flame = add(new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.7, 8), flameMat), bx, 2.25, bz);
    flame.name = 'gateway-green-flame';
    addBox({ position: new THREE.Vector3(bx, 0, bz) }, 1.7, 1.7, 1.6);
  }

  /* ---- grand arch + main sign (readable from spawn and from the city) ---- */
  const arch = add(new THREE.Mesh(new THREE.TorusGeometry(13.6, 0.42, 10, 48, Math.PI), goldMat), 0, 10.45, GATE_Z);
  arch.scale.set(1, 0.42, 1); arch.castShadow = true;
  const archGlow = add(new THREE.Mesh(new THREE.TorusGeometry(13.6, 0.14, 8, 48, Math.PI), neonGreen), 0, 10.45, GATE_Z + 0.48);
  archGlow.scale.set(1, 0.42, 1);
  boxAt(30.2, 5.1, 1.05, stone, 0, 13.2, GATE_Z);
  boxAt(30.7, 0.38, 1.25, goldMat, 0, 15.9, GATE_Z);
  boxAt(30.7, 0.3, 1.25, neonGreen, 0, 10.53, GATE_Z);
  for (const fz of [1, -1]) {
    const sign = add(new THREE.Mesh(
      new THREE.PlaneGeometry(29.4, 4.65),
      new THREE.MeshBasicMaterial({ map: mainSignTex, toneMapped: false })
    ), 0, 13.2, GATE_Z + fz * 0.56);
    sign.name = fz > 0 ? 'smokerz-sektion-main-sign-spawn' : 'smokerz-sektion-main-sign-city';
    if (fz < 0) sign.rotation.y = Math.PI;
  }
  // crown crest above the sign
  for (let i = -2; i <= 2; i++) {
    const spike = add(new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.1 - Math.abs(i) * 0.32, 6), goldMat), i * 1.55, 16.95, GATE_Z);
    spike.castShadow = true;
  }
  const crest = add(new THREE.Mesh(
    new THREE.CircleGeometry(1.35, 36),
    new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true, toneMapped: false })
  ), 0, 16.6, GATE_Z + 0.72);

  /* ---- hanging banners ---- */
  [['SMOKERZ', -9.6], ['SEKTION', 9.6]].forEach(([word, x]) => {
    const banner = add(new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 6.4),
      new THREE.MeshBasicMaterial({ map: bannerTex(word), side: THREE.DoubleSide, toneMapped: false })
    ), x, 7.35, GATE_Z + 0.72);
    banner.name = `gateway-banner-${word.toLowerCase()}`;
    boxAt(2.7, 0.16, 0.16, goldMat, x, 10.62, GATE_Z + 0.72);
    for (let i = -2; i <= 2; i++) {
      const fringe = add(new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 5), goldMat), x + i * 0.48, 3.92, GATE_Z + 0.72);
      fringe.rotation.x = Math.PI;
    }
  });

  /* ---- string lights + gold bollards (instanced) ---- */
  {
    const bulbGeo = new THREE.SphereGeometry(0.14, 8, 6);
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffe9a8', toneMapped: false });
    const spots = [];
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i <= 28; i++) {
        const t = i / 28, x = -13.2 + t * 26.4;
        const sag = Math.sin(t * Math.PI) * (1.15 + row * 0.55);
        spots.push([x, 10.35 - sag - row * 0.75, GATE_Z + 1.05 + row * 0.35]);
      }
    }
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, spots.length);
    const m = new THREE.Matrix4();
    spots.forEach(([x, y, z], i) => { m.makeTranslation(x, y, z); bulbs.setMatrixAt(i, m); });
    bulbs.instanceMatrix.needsUpdate = true;
    bulbs.name = 'gateway-string-lights';
    gate.add(bulbs);

    const bollardGeo = new THREE.CylinderGeometry(0.17, 0.22, 0.95, 8);
    const bollards = new THREE.InstancedMesh(bollardGeo, goldMat, 16);
    let bi = 0;
    for (let i = 0; i < 8; i++) for (const sx of [-1, 1]) {
      m.makeTranslation(sx * 4.75, 0.48, 28 - i * 4.1);
      bollards.setMatrixAt(bi++, m);
    }
    bollards.instanceMatrix.needsUpdate = true;
    bollards.castShadow = true;
    gate.add(bollards);
  }

  const gateGlow = new THREE.PointLight('#39ff9b', 2.4, 38);
  gateGlow.position.set(0, 9, GATE_Z + 5);
  scene.add(gateGlow);
  const gateGold = new THREE.PointLight('#e8b53c', 1.5, 30);
  gateGold.position.set(0, 14, GATE_Z - 4);
  scene.add(gateGold);
  world.landmarks.push({ x: 0, z: GATE_Z, name: 'Smokerz Sektion Entrance' });
}

// GOAT mascot statue at the HQ
{
  const g = new THREE.Group();
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.9, 1.1, 6), new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.9 }));
  plinth.position.y = 0.55; plinth.castShadow = true; g.add(plinth);
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2, 4.2), goldMat); base.position.y = 2.1; base.castShadow = true; g.add(base);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.9, 1.5), goldMat); neck.position.set(0, 3.5, 1.7); g.add(neck);
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.3, 1.9), goldMat); head.position.set(0, 4.5, 2.3); head.castShadow = true; g.add(head);
  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.9), goldMat); muzzle.position.set(0, 4.25, 3.2); g.add(muzzle);
  for (const sx of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.14, 8, 16, Math.PI * 1.1), goldMat);
    horn.position.set(sx * 0.62, 5.15, 2.0); horn.rotation.set(Math.PI * 0.5, 0, sx * 0.5); g.add(horn);
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, 0.16), goldDark);
    ear.position.set(sx * 0.85, 4.85, 1.9); g.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), new THREE.MeshBasicMaterial({ color: '#39ff9b' }));
    eye.position.set(sx * 0.42, 4.62, 3.02); g.add(eye);
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.5, 0.42), goldDark);
      leg.position.set(sx * 0.85, 1.25, sz * 1.2); g.add(leg);
    }
  }
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 6), goldDark);
  beard.position.set(0, 3.7, 3.3); beard.rotation.x = Math.PI; g.add(beard);
  g.position.set(HQ.x, 0, HQ.z + 12);
  g.rotation.y = Math.PI;
  scene.add(g);
  addBox(g, 6, 6, 5);
  const spot = new THREE.SpotLight('#ffe9a8', 22, 26, 0.6, 0.5);
  spot.position.set(HQ.x, 12, HQ.z + 14); spot.target.position.set(HQ.x, 3, HQ.z + 12);
  scene.add(spot); scene.add(spot.target);
}


/* ============================ STREET DRESSING ============================ */
const contact = [];
{
  const lampPost = new THREE.MeshStandardMaterial({ color: '#20262b', roughness: 0.7, metalness: 0.4 });
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffe9a8' });
  const poolMat = new THREE.MeshBasicMaterial({ color: '#ffdf94', transparent: true, opacity: 0.075, depthWrite: false });
  const poolGeo = new THREE.CircleGeometry(2.6, 16);

  for (let z = -66; z <= 62; z += 13) {
    for (const sx of [-8.4, 8.4]) {
      const dir = -Math.sign(sx);
      const y0 = heightAt(sx, z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.22, 8), lampPost);
      base.position.set(sx, y0 + 0.11, z); scene.add(base);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 4.4, 8), lampPost);
      post.position.set(sx, y0 + 2.3, z);
      scene.add(post);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.09, 0.09), lampPost);
      arm.position.set(sx + dir * 0.42, y0 + 4.46, z);
      scene.add(arm);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.3, 8, 1, true), lampPost);
      shade.position.set(sx + dir * 0.82, y0 + 4.3, z);
      scene.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), bulbMat);
      bulb.position.set(sx + dir * 0.82, y0 + 4.16, z);
      scene.add(bulb);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.2, 4.1, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: '#ffe1a0', transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false })
      );
      cone.position.set(sx + dir * 0.88, y0 + 2.1, z);
      scene.add(cone);
      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(sx + dir * 0.9, y0 + 0.05, z);
      scene.add(pool);
      addBox(post, 0.4, 0.4, 4.4);
      contact.push([sx, y0, z, 0.6]);
    }
  }

  // benches, bins, planters along the sidewalks
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6a4a2c', roughness: 0.9 });
  const metalMat = new THREE.MeshStandardMaterial({ color: '#2b3238', roughness: 0.6, metalness: 0.5 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#3f8a45', roughness: 0.9 });
  for (let z = -52; z <= 52; z += 17) {
    for (const sx of [-11, 11]) {
      const bz = z + 5.5;
      const by = heightAt(sx, bz);
      for (let s = 0; s < 3; s++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.16), woodMat);
        slat.position.set(sx, by + 0.6, bz - 0.2 + s * 0.2);
        scene.add(slat);
      }
      for (let s = 0; s < 2; s++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.13, 0.07), woodMat);
        slat.position.set(sx, by + 0.86 + s * 0.18, bz - Math.sign(sx) * 0.28);
        scene.add(slat);
      }
      for (const lx of [-0.9, 0.9]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.6, 0.5), metalMat);
        leg.position.set(sx + lx, by + 0.3, bz);
        scene.add(leg);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.46), metalMat);
        arm.position.set(sx + lx, by + 0.72, bz);
        scene.add(arm);
      }
      addBox({ position: new THREE.Vector3(sx, by, bz) }, 2.1, 0.6, 0.75);
      contact.push([sx, by, bz, 1.5]);
    }
  }
  for (let z = -47; z <= 47; z += 23) {
    for (const sx of [-10.6, 10.6]) {
      const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.3, 0.9, 8), metalMat);
      bin.position.set(sx, heightAt(sx, z) + 0.45, z);
      scene.add(bin);
      const tx = sx + Math.sign(sx) * 1.7, tz = z + 3, ty = heightAt(tx, tz);
      const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 0.6, 10), woodMat);
      tub.position.set(tx, ty + 0.3, tz);
      scene.add(tub);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 6, 12), woodMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(tx, ty + 0.6, tz);
      scene.add(rim);
      const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.08, 10), new THREE.MeshStandardMaterial({ color: '#3b2b1e', roughness: 1 }));
      soil.position.set(tx, ty + 0.6, tz);
      scene.add(soil);
      for (let b = 0; b < 3; b++) {
        const bush = new THREE.Mesh(new THREE.ConeGeometry(0.26 - b * 0.05, 0.7 + b * 0.25, 6), leafMat);
        bush.position.set(tx + (rnd() - 0.5) * 0.3, ty + 0.9 + b * 0.25, tz + (rnd() - 0.5) * 0.3);
        scene.add(bush);
      }
      addBox(tub, 1.1, 1.1, 1.4);
      contact.push([tx, ty, tz, 0.9]);
    }
  }

  // overhead cables between the lamp posts
  const cableMat = new THREE.MeshBasicMaterial({ color: '#14181c' });
  for (let z = -60; z <= 60; z += 26) {
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 17, 4), cableMat);
    cable.rotation.z = Math.PI / 2;
    cable.position.set(0, 6.2, z);
    scene.add(cable);
  }

  // Advance the legacy seeded sequence to preserve later world placements.
  for (const c of colliders) {
    const p = c.mesh.position;
    if (!p || Math.abs(p.x) > 26 || Math.abs(p.z) > 74 || c.h < 6 || c.w < 4) continue;
    const rows = Math.min(6, Math.floor(c.h / 3));
    for (let r = 0; r < rows; r++) for (let k = 0; k < 3; k++) {
      if (rnd() > 0.62) continue;
      for (let j = 0; j < 4; j++) rnd();
      if (c.h > 5 && rnd() > 0.35) rnd();
      rnd();
      if (c.h > 9) rnd();
    }
  }

  // Ground-floor entrances and canopies, instanced across the avenue.
  const detailMats = {
    door: new THREE.MeshStandardMaterial({ color: '#25313a', roughness: 0.35, metalness: 0.3 }),
    red: new THREE.MeshStandardMaterial({ color: '#8c3e49', roughness: 0.9 }),
    green: new THREE.MeshStandardMaterial({ color: '#326650', roughness: 0.9 }),
    trim: new THREE.MeshStandardMaterial({ color: '#78838a', roughness: 0.8 })
  };
  const parts = new Map(Object.keys(detailMats).map(k => [k, []]));
  function detail(kind, x, y, z, w, h, d) { parts.get(kind).push([x, y, z, w, h, d]); }
  for (const c of colliders) {
    const p = c.mesh.position;
    if (!p || c.h < 6 || c.w < 4 || c.d < 4 || Math.abs(p.x) > 26 || Math.abs(p.z) > 74) continue;
    const side = Math.sign(p.x) || 1, x = p.x - side * (c.w / 2 + 0.08);
    const base = p.y - c.h / 2;
    detail('door', x, base + 1.15, p.z, 0.12, 2.3, 1.4);
    detail('trim', x, base + 2.37, p.z, 0.2, 0.15, 1.7);
    detail((Math.round(p.z) & 1) ? 'red' : 'green', x - side * 0.65, base + 2.65, p.z, 1.5, 0.16, 3.4);
  }
  const cube = new THREE.BoxGeometry(1, 1, 1), dummy = new THREE.Object3D();
  for (const [kind, list] of parts) {
    const mesh = new THREE.InstancedMesh(cube, detailMats[kind], list.length);
    list.forEach(([x, y, z, w, h, d], i) => {
      dummy.position.set(x, y, z); dummy.scale.set(w, h, d); dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  }
}


/* ============================ PAVEMENT, CURBS, TREES ============================ */
{
  const curbMat = new THREE.MeshStandardMaterial({ color: '#9aa2a8', roughness: 0.85 });
  const walkMat = new THREE.MeshStandardMaterial({ map: texPaving(), color: '#b9c0c6', roughness: 0.95 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3524', roughness: 1 });
  const leafA = new THREE.MeshStandardMaterial({ color: '#2f6b35', roughness: 1, flatShading: true });
  const leafB = new THREE.MeshStandardMaterial({ color: '#3f8a45', roughness: 1, flatShading: true });

  // Short sidewalk sections follow the ground instead of floating over it.
  for (const sx of [-9.6, 9.6]) {
    const walk = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 0.16, 5), walkMat, 30);
    const curb = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.34, 5), curbMat, 30);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 30; i++) {
      const z = -75.5 + i * 5;
      dummy.position.set(sx, heightAt(sx, z) + 0.3, z);
      dummy.updateMatrix(); walk.setMatrixAt(i, dummy.matrix);
      const x = sx - Math.sign(sx) * 1.66;
      dummy.position.set(x, heightAt(x, z) + 0.33, z);
      dummy.updateMatrix(); curb.setMatrixAt(i, dummy.matrix);
    }
    walk.receiveShadow = true;
    scene.add(walk, curb);
  }

  // zebra crossing + stop line at the plaza mouth
  const roadGeo = new THREE.PlaneGeometry(15, 150, 6, 50);
  roadGeo.rotateX(-Math.PI / 2);
  roadGeo.translate(0, 0, -3);
  const roadPos = roadGeo.attributes.position;
  for (let i = 0; i < roadPos.count; i++) roadPos.setY(i, heightAt(roadPos.getX(i), roadPos.getZ(i)) + 0.32);
  roadGeo.computeVertexNormals();
  const asphalt = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({ map: texAsphalt(), color: '#b9c0c6', roughness: 0.95 }));
  asphalt.receiveShadow = true;
  scene.add(asphalt);
  const paint = new THREE.MeshBasicMaterial({ color: '#f4f7ee' });
  for (let i = 0; i < 6; i++) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.04, 0.5), paint);
    const z = 8 + i * 1.45;
    stripe.position.set(0, heightAt(0, z) + 0.4, z);
    scene.add(stripe);
  }

  // street trees: instanced so 40+ trees cost four draw calls
  const spots = [];
  for (let z = -60; z <= 58; z += 19) for (const sx of [-12.6, 12.6]) spots.push([sx, z]);
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 2.4, 6);
  const leafGeo = new THREE.IcosahedronGeometry(1.05, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const crowns = new THREE.InstancedMesh(leafGeo, leafA, spots.length * 2);
  trunks.castShadow = true;
  crowns.castShadow = true;
  const mtx = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  spots.forEach(([sx, z], i) => {
    const y = heightAt(sx, z);
    mtx.compose(new THREE.Vector3(sx, y + 1.2, z), quat, new THREE.Vector3(1, 1, 1));
    trunks.setMatrixAt(i, mtx);
    for (let c = 0; c < 2; c++) {
      mtx.compose(
        new THREE.Vector3(sx + (rnd() - 0.5) * 0.6, y + 3 + c * 0.8, z + (rnd() - 0.5) * 0.6),
        quat,
        new THREE.Vector3(1 - c * 0.25, 1 - c * 0.15, 1 - c * 0.25)
      );
      crowns.setMatrixAt(i * 2 + c, mtx);
    }
    addBox({ position: new THREE.Vector3(sx, y, z) }, 0.5, 0.5, 3);
    contact.push([sx, y, z, 1.3]);
  });
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  scene.add(trunks, crowns);

  // contact shadows: one instanced disc per prop
  const blobGeo = new THREE.CircleGeometry(0.5, 12);
  const blobMat = new THREE.MeshBasicMaterial({ color: '#050708', transparent: true, opacity: 0.28, depthWrite: false });
  const blobs = new THREE.InstancedMesh(blobGeo, blobMat, contact.length);
  const bq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  contact.forEach(([x, y, z, s], i) => {
    mtx.compose(new THREE.Vector3(x, y + 0.03, z), bq, new THREE.Vector3(s, s, s));
    blobs.setMatrixAt(i, mtx);
  });
  blobs.instanceMatrix.needsUpdate = true;
  scene.add(blobs);
}

/* ============================ TIME OF DAY + WEATHER ============================ */
const skyState = { t: 0.32, rain: 0, wind: 1 };
let skyTick = 0;
const SKY_KEYS = [
  { t: 0.0, top: '#0a1626', mid: '#183049', low: '#25404f', sun: '#8fb8ff', sunI: 0.25, hemi: 0.7 },
  { t: 0.25, top: '#123a57', mid: '#5f9ec0', low: '#c8d8c9', sun: '#fff0d0', sunI: 2.4, hemi: 2.1 },
  { t: 0.5, top: '#1b6ea0', mid: '#7cc0dd', low: '#d9e6d4', sun: '#fff6e0', sunI: 3.0, hemi: 2.4 },
  { t: 0.75, top: '#12203a', mid: '#4a6f96', low: '#b3877a', sun: '#ffcf9a', sunI: 1.5, hemi: 1.4 },
  { t: 1.0, top: '#0a1626', mid: '#183049', low: '#25404f', sun: '#8fb8ff', sunI: 0.25, hemi: 0.7 },
];
function skyLerp(t) {
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    const a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
    if (t >= a.t && t <= b.t) {
      const k = (t - a.t) / (b.t - a.t);
      return {
        top: new THREE.Color(a.top).lerp(new THREE.Color(b.top), k),
        mid: new THREE.Color(a.mid).lerp(new THREE.Color(b.mid), k),
        low: new THREE.Color(a.low).lerp(new THREE.Color(b.low), k),
        sun: new THREE.Color(a.sun).lerp(new THREE.Color(b.sun), k),
        sunI: lerp(a.sunI, b.sunI, k), hemi: lerp(a.hemi, b.hemi, k),
      };
    }
  }
  return null;
}
function paintSky() {
  const s = skyLerp(skyState.t);
  if (!s) return;
  const pos = sky.geometry.attributes.position;
  const col = sky.geometry.attributes.color;
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = clamp(pos.getY(i) / 320, -1, 1);
    c.copy(h > 0.15 ? s.mid.clone().lerp(s.top, clamp((h - 0.15) / 0.8, 0, 1)) : s.low.clone().lerp(s.mid, clamp((h + 0.35) / 0.5, 0, 1)));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
  sun.color.copy(s.sun);
  sun.intensity = s.sunI;
  hemi.intensity = s.hemi;
  scene.fog.color.copy(s.low).lerp(new THREE.Color('#0a0f14'), 0.35);
  renderer.toneMappingExposure = 0.9 + skyState.t * 0.25;
}

// rain
const rainGeo = new THREE.BufferGeometry();
{
  const N = 1600;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = rrange(-40, 40); pos[i * 3 + 1] = rrange(0, 40); pos[i * 3 + 2] = rrange(-40, 40);
  }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
}
const rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({ color: '#cfe6ff', size: 0.18, transparent: true, opacity: 0.55 }));
rain.visible = false;
scene.add(rain);

/* ============================ INTERIORS + SHOPS ============================ */
const INTERIOR_Y = -320;
const interiors = [];
const SHOP_STOCK = [
  { id: 'seeds', label: 'SEED PACK', price: 40 },
  { id: 'wood', label: 'WOOD x5', price: 25 },
  { id: 'glass', label: 'GLASS x3', price: 45 },
  { id: 'neon', label: 'NEON x2', price: 70 },
  { id: 'seeds_gold', label: 'GOLD SEED', price: 130 },
  { id: 'glass', label: 'GLASS x5', price: 70 },
  { id: 'neon', label: 'NEON x4', price: 120 },
  { id: 'wood', label: 'WOOD x10', price: 45 },
];
function buildInterior(i, kind, name) {
  const g = new THREE.Group();
  const x = i * 60;
  g.position.set(x, INTERIOR_Y, 0);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(26, 0.4, 26), new THREE.MeshStandardMaterial({ color: '#39424c', roughness: 0.95 }));
  floor.receiveShadow = true; g.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ color: kind === 'arcade' || kind === 'lounge' ? '#2c2140' : '#333a41', roughness: 0.95 });
  for (const [wx, wz, ww, wd] of [[0, -13, 26, 1], [-13, 0, 1, 26], [13, 0, 1, 26]]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(ww, 7, wd), wallMat);
    w.position.set(wx, 3.5, wz); w.castShadow = true; g.add(w);
  }
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(26, 0.4, 26), new THREE.MeshStandardMaterial({ color: '#171c21', roughness: 1 }));
  ceil.position.y = 7; g.add(ceil);
  const lamp = new THREE.PointLight(kind === 'arcade' ? '#c9a0ff' : '#b9ffd8', 6, 30);
  lamp.position.set(0, 5.6, 0); g.add(lamp);

  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 3),
    new THREE.MeshBasicMaterial({ map: (() => {
      const c = document.createElement('canvas'); c.width = 512; c.height = 128;
      const cx = c.getContext('2d');
      cx.fillStyle = '#07090b'; cx.fillRect(0, 0, 512, 128);
      cx.fillStyle = '#39ff9b'; cx.font = '900 52px ui-sans-serif,sans-serif'; cx.textAlign = 'center';
      cx.fillText(name.toUpperCase().slice(0, 18), 256, 82);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })(), toneMapped: false })
  );
  label.position.set(0, 4.6, -12.4); g.add(label);

  // counter / desks
  const counter = new THREE.Mesh(new THREE.BoxGeometry(9, 1.1, 1.6), new THREE.MeshStandardMaterial({ color: '#4a3a2a', roughness: 0.9 }));
  counter.position.set(0, 0.75, -6); counter.castShadow = true; g.add(counter);

  // exit door trigger at the front
  const exit = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), new THREE.MeshBasicMaterial({ color: '#39ff9b', transparent: true, opacity: 0.25, side: THREE.DoubleSide }));
  exit.position.set(0, 1.6, 12.6); g.add(exit);

  const propMat = new THREE.MeshStandardMaterial({ color: '#6b6a5c', roughness: 0.85 });
  const addProp = (px, pz, w, h, d, mat = propMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(px, h / 2 + 0.2, pz); m.castShadow = true; g.add(m);
    return m;
  };
  if (kind === 'arcade' || kind === 'lounge') {
    for (let k = 0; k < 5; k++) addProp(-10 + k * 5, -11, 1.6, 2.4, 1.2, k % 2 ? M.neon : M.violet);
    addProp(8, 4, 3, 1.4, 3);
  } else if (kind === 'house' || kind === 'apartment') {
    addProp(-7, -4, 5, 1.1, 2.4, M.wood);
    addProp(7, -8, 3.4, 2.2, 2.4, M.dark);
    addProp(0, 2, 4, 0.8, 2, M.wood);
  } else if (kind === 'vault') {
    for (let k = 0; k < 6; k++) addProp(-9 + (k % 3) * 8, -8 + Math.floor(k / 3) * 6, 2.2, 1.8, 2.2, M.gold);
  } else if (kind === 'studio') {
    addProp(-8, -9, 6, 2.6, 1), addProp(6, 2, 4, 1.2, 3, M.glass);
    const l = new THREE.PointLight('#a06bff', 3, 18); l.position.set(0, 5.4, -2); g.add(l);
  } else if (kind === 'shop') {
    // shelving along the back with stock, counter, stools, price cards
    for (let k = 0; k < 4; k++) {
      const sx = -10 + k * 6.5;
      addProp(sx, -11, 5, 3.2, 1, M.wood);
      addProp(sx, -10.55, 4.6, 0.3, 2.6, M.dark);
      for (let r = 0; r < 3; r++) {
        addProp(sx, -10.1, 4.4, 0.14, 0.62, M.wood).position.y = 0.9 + r * 0.8;
        for (let it = 0; it < 3; it++) {
          addProp(sx - 1.4 + it * 1.4, -10.05, 0.36, 0.36, 0.36, r % 2 ? M.neon : M.gold).position.y = 1.1 + r * 0.8;
        }
      }
    }
    addProp(0, -4.5, 9, 1.15, 1.6, M.gold);
    for (let k = -2; k <= 2; k++) {
      addProp(k * 2.2, -2.2, 0.5, 0.5, 1.05, M.dark);
      addProp(k * 2.2, -2.2, 0.62, 0.62, 0.1, M.gold).position.y = 1.1;
    }
    const sh = new THREE.PointLight('#ffe9a8', 4, 16); sh.position.set(0, 5, -5); g.add(sh);
    const sh2 = new THREE.PointLight('#39ff9b', 2.2, 12); sh2.position.set(0, 4, 3); g.add(sh2);
  } else if (kind === 'hq') {
    // trophy wall: plinths with gold, plus a founder banner
    addProp(0, -8, 10, 1.2, 3, M.gold);
    addProp(-8, -4, 3, 2, 1.4, M.dark);
    for (let k = 0; k < 4; k++) {
      addProp(-9 + k * 3, -10.6, 1.1, 1.1, 1.2, M.dark);
      addProp(-9 + k * 3, -10.6, 0.5, 0.5, 1.1, M.gold).position.y = 1.5;
    }
    const glow = new THREE.PointLight('#39ff9b', 2.4, 14); glow.position.set(0, 4.4, -6); g.add(glow);
  } else if (kind === 'office') {
    addProp(0, -9, 8, 1.2, 2.4, M.wood);
    addProp(7, -5, 2.4, 2.4, 2.4, M.dark);
  } else if (kind === 'garage') {
    addProp(-8, -8, 5, 1.6, 3, M.dark); addProp(8, -8, 4, 2.2, 3, M.dark);
    const l = new THREE.PointLight('#e8b53c', 2.4, 20); l.position.set(0, 5.4, 0); g.add(l);
  } else if (kind === 'warehouse') {
    for (let i = 0; i < 10; i++) addProp(-9 + (i % 5) * 4.4, -6 + Math.floor(i / 5) * 5, 3, 3, 1.6 + (i % 3), M.wood);
    addProp(0, -9, 9, 1.4, 3, M.dark);
    const l = new THREE.PointLight('#ffb46b', 3, 22); l.position.set(0, 5.6, -2); g.add(l);
  } else if (kind === 'arena') {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      addProp(Math.cos(a) * 9, Math.sin(a) * 9, 1.4, 1.4, 1.1, M.rock);
    }
    addProp(0, -9, 7, 1.2, 2.6, M.gold);
    const l = new THREE.PointLight('#ff6b6b', 3.2, 26); l.position.set(0, 6, 0); g.add(l);
  }
  const room = { group: g, x, kind, name };
  interiors.push(room);
  return room;
}
['apartment', 'shop', 'shop', 'arcade', 'lounge', 'vault', 'house', 'office', 'studio', 'hq', 'garage', 'warehouse', 'arena'].forEach((k, i) => { const r = buildInterior(i, k, k); if (k === 'shop') r.stock = i % SHOP_STOCK.length; });

let inside = null;
const fadeEl = document.createElement('div');
fadeEl.style.cssText = 'position:fixed;inset:0;background:#050607;opacity:0;pointer-events:none;transition:.28s;z-index:5';
document.body.appendChild(fadeEl);

function enterInterior(door) {
  const idx = ['apartment', 'shop', 'shop', 'arcade', 'lounge', 'vault', 'house', 'office', 'studio', 'hq', 'garage', 'warehouse', 'arena'].indexOf(door.kind);
  const room = interiors[Math.max(0, idx)] || interiors[0];
  fadeEl.style.opacity = '1';
  setTimeout(() => {
    inside = room;
    scene.add(room.group);
    if (door.kind === 'shop' && typeof door.stock === 'number') { room.stock = door.stock; room.name = door.name || room.name; }
    player.pos.set(room.x, INTERIOR_Y + 0.4, 6);
    player.vel.set(0, 0, 0);
    rig.position.copy(player.pos);
  footBlob.position.set(player.pos.x, heightAt(player.pos.x, player.pos.z) + 0.03, player.pos.z);
  footBlob.scale.setScalar(player.onGround ? 1 : 0.7);
    camYaw = 0;
    fadeEl.style.opacity = '0';
    toast(room.name.toUpperCase());
  }, 280);
}
function leaveInterior() {
  fadeEl.style.opacity = '1';
  setTimeout(() => {
    const back = 4 + Math.random() * 2;
    if (inside?.kind === 'hq') player.pos.set(0, heightAt(0, -19), -19 + back);
    else player.pos.set(player.pos.x, 0, 0);
    // return to the street nearest the district the room belongs to
    const d = DISTRICTS[['apartment', 'shop', 'arcade', 'lounge', 'vault', 'house', 'office', 'studio', 'hq', 'garage'].indexOf(inside.kind)] ? DISTRICTS[0] : DISTRICTS[0];
    player.pos.set(inside.x * 0.02 + 4, heightAt(4, 20), 20 + back);
    if (inside?.group) scene.remove(inside.group);
    inside = null;
    fadeEl.style.opacity = '0';
  }, 260);
}
function interiorBounds() {
  if (!inside) return;
  const lx = player.pos.x - inside.x;
  player.pos.x = inside.x + clamp(lx, -12, 11);
  player.pos.z = clamp(player.pos.z, -12.2, 12.2);
  player.pos.y = INTERIOR_Y + 0.4;
}

/* ============================ PLAYER ============================ */
const state = { week: { mult: 1, kind: '', label: '' }, ach: {}, visited: {},
  id: localStorage.getItem('sz-id') || 'p' + Math.random().toString(36).slice(2, 9),
  name: '', buds: 0, collected: [], inventory: {}, missions: {}, cosmetics: { hoodie: '#39ff9b', pants: '#2a3138', sneakers: '#f2f4f0', hat: 'cap', chain: false, glasses: false, pack: true, goat: false },
  inCar: null, buildMode: false, playing: false, blocks: [],
};
localStorage.setItem('sz-id', state.id);
Object.defineProperty(state, 'book', { get: () => huntProgress.book });
Object.defineProperty(state, 'found', { get: () => huntProgress.found });
state.completed = {};

const rig = new THREE.Group();
let gaitPhase = 0, gaitStrength = 0;
const skinMat = new THREE.MeshStandardMaterial({ color: '#c98d63', roughness: 0.8 });
const bodyMat = new THREE.MeshStandardMaterial({ color: '#39ff9b', roughness: 0.8 });
const pantsMat = new THREE.MeshStandardMaterial({ color: '#2a3138', roughness: 0.9 });
const shoeMat = new THREE.MeshStandardMaterial({ color: '#f2f4f0', roughness: 0.7 });
const goldMatC = new THREE.MeshStandardMaterial({ color: '#e8b53c', metalness: 0.8, roughness: 0.3 });

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(Math.min(w, h, d) < 0.04 ? new THREE.BoxGeometry(w, h, d) : roundedBox(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
const faceMat = new THREE.MeshStandardMaterial({ color: '#12161a', roughness: 0.55 });
const soleMat = new THREE.MeshStandardMaterial({ color: '#c9cec7', roughness: 0.95 });
const armMat = new THREE.MeshStandardMaterial({ color: '#0f7a4a', roughness: 0.85 });
const metalSmall = new THREE.MeshStandardMaterial({ color: '#cfd6d0', metalness: 0.7, roughness: 0.35 });

// torso: hoodie body, hood roll, chest pocket, drawstrings
const torso = box(0.62, 0.74, 0.36, bodyMat, 0, 1.06, 0);
rig.add(torso);
rig.add(box(0.66, 0.13, 0.4, bodyMat, 0, 1.44, -0.01));      // hood roll
rig.add(box(0.3, 0.16, 0.02, bodyMat, 0, 0.9, 0.185));        // pocket
rig.add(box(0.05, 0.06, 0.34, pantsMat, 0, 0.7, 0));          // hem
for (const sx of [-0.1, 0.1]) {
  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 4), soleMat);
  string.position.set(sx, 1.36, 0.19);
  rig.add(string);
}

// head: cube with jaw, ears, eyes, brows, nose
const head = box(0.46, 0.44, 0.42, skinMat, 0, 1.83, 0);
rig.add(head);
rig.add(box(0.4, 0.1, 0.38, skinMat, 0, 1.63, 0));            // jaw
for (const sx of [-0.25, 0.25]) rig.add(box(0.05, 0.12, 0.1, skinMat, sx, 1.8, 0)); // ears
for (const sx of [-0.1, 0.1]) {
  rig.add(box(0.09, 0.07, 0.03, faceMat, sx, 1.87, 0.215));   // eyes
  rig.add(box(0.11, 0.03, 0.02, pantsMat, sx, 1.94, 0.215));  // brows
}
rig.add(box(0.08, 0.09, 0.06, skinMat, 0, 1.78, 0.23));       // nose
rig.add(box(0.18, 0.03, 0.02, faceMat, 0, 1.68, 0.215));      // mouth
// hair cap under the hats
rig.add(box(0.49, 0.12, 0.45, pantsMat, 0, 2.03, 0));

// arms pivot at the shoulder, legs at the hip
const armGeo = roundedBox(0.16, 0.52, 0.18);
armGeo.translate(0, -0.26, 0);
const armL = new THREE.Mesh(armGeo, armMat);
armL.position.set(-0.38, 1.4, 0); armL.castShadow = true; rig.add(armL);
const armR = armL.clone(); armR.position.x = 0.38; rig.add(armR);
for (const arm of [armL, armR]) {
  arm.add(box(0.13, 0.14, 0.15, skinMat, 0, -0.55, 0.01));
  arm.add(box(0.19, 0.12, 0.2, bodyMat, 0, -0.02, 0));
}

const legGeo = roundedBox(0.21, 0.52, 0.22);
legGeo.translate(0, -0.26, 0);
const legL = new THREE.Mesh(legGeo, pantsMat);
legL.position.set(-0.16, 0.7, 0); legL.castShadow = true; rig.add(legL);
const legR = legL.clone(); legR.position.x = 0.16; rig.add(legR);

const shoeGeo = roundedBox(0.24, 0.13, 0.42);
const shoeL = new THREE.Mesh(shoeGeo, shoeMat);
shoeL.position.set(0, -0.63, 0.06); shoeL.castShadow = true;
shoeL.add(box(0.25, 0.05, 0.44, soleMat, 0, -0.045, 0));
for (let i = 0; i < 3; i++) shoeL.add(box(0.16, 0.02, 0.02, metalSmall, 0, 0.06, 0.06 + i * 0.07));
const shoeR = shoeL.clone();
legL.add(shoeL); legR.add(shoeR);

const hatGroup = new THREE.Group();
hatGroup.position.y = 2.12;
const capMesh = box(0.52, 0.17, 0.5, bodyMat, 0, 0.02, 0);
capMesh.add(box(0.5, 0.06, 0.26, bodyMat, 0, -0.02, 0.32));
const beanieMesh = new THREE.Mesh(new THREE.SphereGeometry(0.31, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), pantsMat);
beanieMesh.position.y = -0.04; beanieMesh.castShadow = true;
const crownMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.16, 6), goldMatC);
const hornL = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 12, Math.PI), goldMatC);
hornL.position.set(-0.2, 0.06, 0); hornL.rotation.set(Math.PI / 2, 0, 0.5);
const hornR = hornL.clone(); hornR.position.x = 0.2; hornR.rotation.z = -0.5;
hatGroup.add(capMesh, beanieMesh, crownMesh, hornL, hornR);
rig.add(hatGroup);

const chain = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 6, 14), goldMatC);
chain.position.set(0, 1.42, 0.06); chain.rotation.x = Math.PI / 2.4; rig.add(chain);
const glasses = box(0.42, 0.12, 0.06, faceMat, 0, 1.87, 0.22);
glasses.add(box(0.02, 0.02, 0.06, metalSmall, -0.21, 0, 0));
glasses.add(box(0.02, 0.02, 0.06, metalSmall, 0.21, 0, 0));
rig.add(glasses);
const packMat = new THREE.MeshStandardMaterial({ color: '#35414a', roughness: 0.95 });
const backpack = box(0.42, 0.46, 0.22, packMat, 0, 1.14, -0.28);
backpack.add(box(0.3, 0.12, 0.04, packMat, 0, 0.1, 0.06));
backpack.add(box(0.44, 0.05, 0.06, goldMatC, 0, -0.1, 0.04));
backpack.add(box(0.33, 0.23, 0.06, packMat, 0, -0.08, -0.11));
backpack.add(box(0.12, 0.07, 0.025, goldMatC, 0, 0.12, -0.12));
rig.add(backpack);
for (const sx of [-0.16, 0.16]) rig.add(box(0.06, 0.4, 0.04, packMat, sx, 1.2, 0.16)); // straps

rig.position.set(0, 0, 18);
scene.add(rig);

const footBlob = new THREE.Mesh(
  new THREE.CircleGeometry(0.52, 16),
  new THREE.MeshBasicMaterial({ color: '#04070a', transparent: true, opacity: 0.32, depthWrite: false })
);
footBlob.rotation.x = -Math.PI / 2;
scene.add(footBlob);

function applyCosmetics() {
  const c = state.cosmetics;
  bodyMat.color.set(c.hoodie || '#39ff9b');
  armMat.color.set(c.hoodie || '#39ff9b').multiplyScalar(0.55);
  pantsMat.color.set(c.pants || '#2a3138');
  shoeMat.color.set(c.sneakers || '#f2f4f0');
  chain.visible = Boolean(c.chain);
  glasses.visible = Boolean(c.glasses);
  backpack.visible = c.pack !== false;
  capMesh.visible = c.hat === 'cap';
  beanieMesh.visible = c.hat === 'beanie';
  crownMesh.visible = c.hat === 'crown' || Boolean(c.goat);
  hornL.visible = hornR.visible = Boolean(c.goat);
  if (c.goat) {
    bodyMat.color.set('#e8b53c');
    pantsMat.color.set('#1a1a20');
    shoeMat.color.set('#e8b53c');
    chain.visible = true;
  }
}

const player = { pos: new THREE.Vector3(0, 0, 24), vel: new THREE.Vector3(), yaw: Math.PI, onGround: true, speed: 7.2, crouch: false, sprint: false, coyote: 0, camMode: 1, squash: 0, stepT: 0, fovKick: 0, camDist: isPortrait() || innerWidth < 820 ? 0.82 : 1 };
const _camBox = new THREE.Box3();
const _camRay = new THREE.Ray();
const _camTarget = new THREE.Vector3();
const _head = new THREE.Vector3();

// shorten the camera arm when a collider sits between the player and the lens
function cameraClearance(origin, dir, want) {
  let best = want;
  _camRay.set(origin, dir);
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const p = c.mesh.position;
    if (!p) continue;
    const dx = Math.abs(p.x - origin.x), dz = Math.abs(p.z - origin.z);
    if (dx > want + c.w && dz > want + c.d) continue;
    _camBox.set(
      new THREE.Vector3(p.x - c.w / 2, p.y, p.z - c.d / 2),
      new THREE.Vector3(p.x + c.w / 2, p.y + (c.h || 4), p.z + c.d / 2)
    );
    const hit = _camRay.intersectBox(_camBox, new THREE.Vector3());
    if (hit) {
      const d = hit.distanceTo(origin);
      if (d < best) best = d;
    }
  }
  return Math.max(1.2, best - 0.45);
}

/* ============================ VEHICLES ============================ */
const VEHICLE_TYPES = {
  sport: { label: 'SPORTS CAR', max: 34, accel: 2.6, steer: 1.45, price: 300, color: '#ff5e5b', w: 2.1, len: 4.3 },
  muscle: { label: 'MUSCLE CAR', max: 29, accel: 3.1, steer: 1.15, price: 240, color: '#e8b53c', w: 2.3, len: 4.7 },
  moto: { label: 'MOTORCYCLE', max: 31, accel: 2.9, steer: 1.95, price: 180, color: '#a06bff', w: 0.7, len: 2.2 },
  dirt: { label: 'DIRT BIKE', max: 25, accel: 3.4, steer: 2.2, price: 140, color: '#7dff8f', w: 0.8, len: 2.3 },
  atv: { label: 'ATV', max: 22, accel: 3.0, steer: 2.4, price: 200, color: '#7fd7ff', w: 2.0, len: 2.6 },
};
const wheelMat = new THREE.MeshStandardMaterial({ color: '#12161a', roughness: 0.9 });
const vehicles = [];

function buildVehicle(type, x, z) {
  const spec = VEHICLE_TYPES[type], g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.3, metalness: 0.48 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#aebbc4', roughness: 0.3, metalness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ color: '#273c49', roughness: 0.18, metalness: 0.55 });
  const lamp = new THREE.MeshStandardMaterial({ color: '#fff0bd', emissive: '#ffe3a0', emissiveIntensity: 0.8 });
  const tail = new THREE.MeshStandardMaterial({ color: '#b32c30', emissive: '#a91920', emissiveIntensity: 0.45 });
  function part(geo, mat, px, py, pz) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz); m.castShadow = true; g.add(m); return m;
  }
  function tube(a, b, radius, mat) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const delta = end.clone().sub(start);
    const m = part(new THREE.CylinderGeometry(radius, radius, delta.length(), 8), mat, 0, 0, 0);
    m.position.copy(start).addScaledVector(delta, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return m;
  }
  function wheel(px, py, pz, radius, width) {
    const tire = part(new THREE.CylinderGeometry(radius, radius, width, 18), wheelMat, px, py, pz);
    tire.rotation.z = Math.PI / 2;
    const hub = part(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.025, 12), chrome, px, py, pz);
    hub.rotation.z = Math.PI / 2;
    const cap = part(new THREE.CylinderGeometry(radius * 0.19, radius * 0.19, width + 0.04, 8), wheelMat, px, py, pz);
    cap.rotation.z = Math.PI / 2;
  }
  if (type === 'moto' || type === 'dirt') {
    const radius = type === 'dirt' ? 0.44 : 0.38, front = spec.len * 0.42, rear = -front;
    wheel(0, radius, front, radius, 0.17);
    wheel(0, radius, rear, radius, 0.21);
    for (const sx of [-0.11, 0.11]) {
      tube([sx, radius, front], [sx, 1.18, front - 0.22], 0.035, chrome);
      tube([sx, radius, rear], [sx, 0.83, -0.12], 0.045, paint);
      tube([sx, 0.55, -0.25], [sx, 1.1, front - 0.22], 0.035, paint);
    }
    const tank = part(new THREE.SphereGeometry(1, 16, 10), paint, 0, 0.99, 0.18);
    tank.scale.set(spec.w * 0.45, 0.25, 0.47);
    part(roundedBox(0.48, 0.14, 0.75), wheelMat, 0, 1.03, -0.43);
    part(roundedBox(0.36, 0.36, 0.39), chrome, 0, 0.66, -0.03);
    tube([-0.45, 1.2, front - 0.23], [0.45, 1.2, front - 0.23], 0.035, chrome);
    part(roundedBox(0.31, 0.23, 0.17), lamp, 0, 1.05, front + 0.02);
    part(roundedBox(0.22, 0.12, 0.12), tail, 0, 0.98, rear - 0.22);
    tube([0.21, 0.55, -0.18], [0.21, 0.67, -0.91], 0.07, chrome);
    for (const wz of [front, rear]) {
      const fender = part(new THREE.TorusGeometry(radius + 0.045, 0.045, 6, 18, Math.PI), paint, 0, radius, wz);
      fender.rotation.y = Math.PI / 2;
    }
  } else {
    part(roundedBox(spec.w, 0.55, spec.len, 0.18), paint, 0, 0.72, 0);
    part(roundedBox(spec.w * 0.88, 0.17, spec.len * 0.27), paint, 0, 0.99, spec.len * 0.33);
    const cabin = part(roundedBox(spec.w * 0.8, 0.65, spec.len * 0.43), glass, 0, 1.25, -0.22);
    cabin.rotation.x = -0.08;
    part(roundedBox(spec.w * 0.75, 0.12, spec.len * 0.33), paint, 0, 1.58, -0.24);
    for (const sx of [-1, 1]) {
      part(roundedBox(0.09, 0.13, spec.len * 0.82), chrome, sx * spec.w / 2, 0.57, 0);
      part(roundedBox(0.22, 0.15, 0.32), paint, sx * spec.w * 0.46, 1.18, 0.5);
      part(roundedBox(spec.w * 0.29, 0.17, 0.08), lamp, sx * spec.w * 0.3, 0.83, spec.len / 2);
      part(roundedBox(spec.w * 0.29, 0.17, 0.08), tail, sx * spec.w * 0.3, 0.83, -spec.len / 2);
      for (const wz of [-spec.len * 0.31, spec.len * 0.31]) wheel(sx * spec.w / 2, 0.44, wz, 0.44, 0.32);
    }
    part(roundedBox(spec.w * 0.85, 0.14, 0.12), chrome, 0, 0.52, spec.len / 2);
  }
  g.position.set(x, heightAt(x, z), z); scene.add(g);
  const v = { mesh: g, speed: 0, yaw: 0, type, spec };
  vehicles.push(v); return v;
}

buildVehicle('sport', 8, 22);
buildVehicle('moto', 2, 26);
buildVehicle('dirt', -6, 30);
// Traffic follows the main avenue. Press F near a vehicle to take control.
const traffic = [
  { vehicle: buildVehicle('muscle', 2.7, -40), phase: 2.23 },
  { vehicle: buildVehicle('sport', -2.7, 42), phase: 5.4 }
];
function updateTraffic(dt) {
  for (const car of traffic) {
    const v = car.vehicle;
    if (car.taken || state.inCar === v) continue;
    car.phase += dt * 0.13;
    const phase = car.phase, x = 2.7 * Math.tanh(4 * Math.sin(phase)), z = 65 * Math.cos(phase);
    const dx = 10.8 * Math.cos(phase) / Math.cosh(4 * Math.sin(phase)) ** 2;
    const dz = -65 * Math.sin(phase);
    v.yaw = Math.atan2(dx, dz);
    v.mesh.position.set(x, heightAt(x, z), z);
    v.mesh.rotation.y = v.yaw;
  }
}
registerLots();
let community = { points: [], creatorPoints: [] };
let creatorsDB = [];
let newsDB = [];
loadCommunity().then(({ creators, news }) => {
  creatorsDB = creators || [];
  newsDB = news || [];
  community = buildCommunity({ scene, heightAt, rnd, creatorRow: D('creator'), addBox, M: world.M });
  creatorsDB.forEach((c, i) => { if (i < 8) { try { community.placeCreator(c, i); } catch {} } });
  community.creatorPoints.forEach((p) => community.points.push({ x: p.x, z: p.z, label: p.label, kind: 'profile', creator: p.creator }));
});
fetch(API('/api/events')).then((r) => r.json()).then((evs) => { newsDB.push(...evs.map((e) => ({ title: `EVENT · ${e.title}`, body: e.body || '' }))); }).catch(() => {});
const localWeek = () => {
  const week = Math.floor(Date.now() / 604800000);
  const events = [
    { kind: 'buds', label: 'DOUBLE BUDS', blurb: 'every pickup pays double', mult: 2 },
    { kind: 'mythic', label: 'RARE BOUNTY', blurb: 'rare and better finds pay double buds', mult: 2 },
    { kind: 'xp', label: 'XP SURGE', blurb: 'double XP on pickups', mult: 2 },
    { kind: 'market', label: 'MARKET WEEK', blurb: 'shops are 25% off', mult: 0.75 },
  ];
  return { week, ...events[week % events.length] };
};
function showWeek(wk) {
  if (!wk?.kind) return;
  state.week = wk;
  const bar = document.getElementById('weekBar');
  if (bar) {
    const label = document.createElement('b'); label.textContent = wk.label;
    bar.replaceChildren(label, ' ' + wk.blurb); bar.classList.remove('hidden');
  }
}
showWeek(localWeek());
setInterval(() => showWeek(localWeek()), 60000);
fetch(API('/api/week')).then((r) => r.json()).then(showWeek).catch(() => {});
fetch(API('/api/hunt/custom')).then((r) => r.json()).then((rows) => { for (const r of rows) { try { hunt.place(r.type, r.x, r.z, {}); } catch {} } }).catch(() => {});
setInterval(() => loadCommunity().then(({ creators, news }) => { creatorsDB = creators || []; newsDB = news || []; renderPeople(); }), 60000);
for (const lot of world.lots) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(9.4, 10, 32), new THREE.MeshBasicMaterial({ color: '#e8b53c', transparent: true, opacity: 0.22, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(lot.x, heightAt(lot.x, lot.z) + 0.12, lot.z);
  scene.add(ring);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.4, 6), blockMat.dark);
  post.position.set(lot.x + 6, heightAt(lot.x + 6, lot.z) + 1.2, lot.z);
  scene.add(post);
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const cx = c.getContext('2d');
  cx.fillStyle = '#07090b'; cx.fillRect(0, 0, 256, 96);
  cx.strokeStyle = '#e8b53c'; cx.lineWidth = 4; cx.strokeRect(6, 6, 244, 84);
  cx.fillStyle = '#e8b53c'; cx.font = '900 40px ui-sans-serif,sans-serif'; cx.textAlign = 'center';
  cx.fillText('LOT ' + lot.id, 128, 46);
  cx.fillStyle = '#8f9a93'; cx.font = '700 20px ui-monospace,monospace';
  cx.fillText(lot.price + ' BUDS', 128, 76);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.2), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  board.position.set(lot.x + 6, heightAt(lot.x + 6, lot.z) + 2.6, lot.z);
  scene.add(board);
}

/* ============================ INPUT ============================ */
const keys = new Set();
const isTextEntry = (target) => target instanceof Element &&
  (target.matches('input, textarea, select') || target.isContentEditable);
addEventListener('keydown', (e) => {
  if (isTextEntry(e.target) || !state.playing) return;
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyE') interact();
  if (e.code === 'KeyF') toggleVehicle();
  if (e.code === 'KeyB') { toggleBuild(); renderHotbar(); }
  if (/^Digit[1-8]$/.test(e.code)) pickStyle(Number(e.code.slice(5)) - 1);
  if (e.code === 'KeyC') openCraft();
  if (e.code === 'Escape') pause();
  if (e.code === 'KeyV') player.camMode = (player.camMode + 1) % 4;
  if (e.code === 'ControlLeft' || e.code === 'KeyX') player.crouch = !player.crouch;
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden) keys.clear(); });

let camYaw = 0, camPitch = 0.10, dragging = false, lastX = 0, lastY = 0;
const settings = { sens: Number(localStorage.getItem('sz-sens') || 5), quality: localStorage.getItem('sz-q') || 'normal', sound: localStorage.getItem('sz-snd') !== '0' };
setSoundEnabled(settings.sound);
initRadio();
document.addEventListener('visibilitychange', () => { if (document.hidden) engine(false); });
const isTouch = matchMedia('(hover: none)').matches;
canvas.addEventListener('mousedown', (e) => {
  if (state.buildMode && e.button === 0) { placeBlock(); return; }
  if (state.buildMode && e.button === 2) { removeBlock(); return; }
  dragging = true; lastX = e.clientX; lastY = e.clientY;
});
addEventListener('mouseup', () => (dragging = false));
addEventListener('mousemove', (e) => {
  if (!dragging || state.inCar) return;
  const k = settings.sens / 5;
  camYaw -= (e.clientX - lastX) * 0.005 * k;
  camPitch = clamp(camPitch + (e.clientY - lastY) * 0.004 * k, -0.15, 0.9);
  lastX = e.clientX; lastY = e.clientY;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (!state.playing) return;
  camPitch = clamp(camPitch + e.deltaY * 0.0012, -0.15, 0.9);
}, { passive: true });

// Unified pointer controls: left stick moves, drag anywhere else looks,
// pinch zooms. Pointer capture keeps multi-touch (stick + look + buttons)
// from stealing each other's touches.
const stick = document.getElementById('stick');
const knob = document.getElementById('knob');
const move = { x: 0, y: 0, sprint: false };
let stickId = null, stickOx = 0, stickOy = 0, stickR = 56, stickSprint = false;
let lookId = null, lookX = 0, lookY = 0;
const pointers = new Map();
const buzz = (ms = 12) => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };

function stickMove(clientX, clientY) {
  let dx = clientX - stickOx, dy = clientY - stickOy;
  const m = Math.hypot(dx, dy);
  const dead = 6;
  if (m < dead) { move.x = 0; move.y = 0; knob.style.transform = ''; stickSprint = false; return; }
  const k = Math.min(1, (m - dead) / Math.max(1, stickR - dead));
  move.x = (dx / m) * k; move.y = (dy / m) * k;
  const px = clamp(dx * 0.82, -stickR * 0.72, stickR * 0.72);
  const py = clamp(dy * 0.82, -stickR * 0.72, stickR * 0.72);
  knob.style.transform = `translate(${px}px,${py}px)`;
  if (!stickSprint && k > 0.88) { stickSprint = true; buzz(8); }
  if (stickSprint && k < 0.7) stickSprint = false;
}
function stickEnd() {
  stickId = null; move.x = 0; move.y = 0; stickSprint = false;
  knob.style.transform = ''; stick.classList.remove('live');
}
stick.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const r = stick.getBoundingClientRect();
  stickR = Math.max(44, r.width / 2);
  stickId = e.pointerId;
  // dynamic origin where the thumb lands, clamped inside the pad
  stickOx = clamp(e.clientX, r.left + 18, r.right - 18);
  stickOy = clamp(e.clientY, r.top + 18, r.bottom - 18);
  stick.setPointerCapture(e.pointerId);
  stick.classList.add('live');
  stickMove(e.clientX, e.clientY);
});
stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) stickMove(e.clientX, e.clientY); });
for (const ev of ['pointerup', 'pointercancel']) stick.addEventListener(ev, (e) => { if (e.pointerId === stickId) stickEnd(); });

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return; // mouse drag handled above
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (lookId === null) { lookId = e.pointerId; lookX = e.clientX; lookY = e.clientY; }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' || !pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (canvas._pinchD) player.camDist = clamp(player.camDist * (canvas._pinchD / Math.max(1, d)), 0.45, 1.8);
    canvas._pinchD = d;
    return;
  }
  if (e.pointerId !== lookId || state.inCar) return;
  const k = settings.sens / 5;
  camYaw -= (e.clientX - lookX) * 0.0052 * k;
  camPitch = clamp(camPitch + (e.clientY - lookY) * 0.0042 * k, -0.12, 0.85);
  lookX = e.clientX; lookY = e.clientY;
});
const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) canvas._pinchD = 0;
  if (e.pointerId === lookId) {
    const next = [...pointers.entries()][0];
    lookId = next ? next[0] : null;
    if (next) { lookX = next[1].x; lookY = next[1].y; }
  }
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

let travelIdx = 0;
function travelNext() {
  const d = DISTRICTS[travelIdx++ % DISTRICTS.length];
  player.pos.set(d.x, heightAt(d.x, d.z + 18), d.z + 18);
  player.vel.set(0, 0, 0);
  camYaw = 0;
  toast('✈ ' + d.name.toUpperCase());
  buzz(16);
}
document.querySelectorAll('#mobile .btns button').forEach((b) => {
  const a = b.dataset.act;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (a === 'jump') { if (player.onGround || player.coyote > 0) { player.vel.y = player.sprint ? 7.8 : 6.6; player.onGround = false; player.coyote = 0; } buzz(10); }
    if (a === 'more') document.getElementById('mobile').classList.toggle('open');
    if (a === 'use') interact();
    if (a === 'casino') casino.open();
    if (a === 'travel') travelNext();
    if (a === 'car') toggleVehicle();
    if (a === 'build') toggleBuild();
    if (a === 'cam') player.camMode = (player.camMode + 1) % 4;
    if (a === 'crouch') player.crouch = !player.crouch;
    if (a === 'sprint') { move.sprint = true; b.classList.add('on'); }
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => {
    if (a === 'sprint') { move.sprint = false; b.classList.remove('on'); }
  });
});

/* ============================ MOVEMENT / COLLISION ============================ */
let colliderGrid = null, colliderCount = -1;
function nearbyColliders(pos) {
  if (!colliderGrid || colliderCount !== colliders.length) {
    colliderGrid = new Map(); colliderCount = colliders.length;
    for (const c of colliders) {
      const p = c.mesh.position, span = Math.max(c.w, c.d) / 2 + 2;
      for (let gx = Math.floor((p.x - span) / 24); gx <= Math.floor((p.x + span) / 24); gx++)
        for (let gz = Math.floor((p.z - span) / 24); gz <= Math.floor((p.z + span) / 24); gz++) {
          const key = gx + ',' + gz;
          if (!colliderGrid.has(key)) colliderGrid.set(key, []);
          colliderGrid.get(key).push(c);
        }
    }
  }
  return colliderGrid.get(Math.floor(pos.x / 24) + ',' + Math.floor(pos.z / 24)) || [];
}
function resolve(pos, radius) {
  for (const c of nearbyColliders(pos)) {
    const p = c.mesh.position;
    const dx = pos.x - p.x, dz = pos.z - p.z;
    const ox = c.w / 2 + radius - Math.abs(dx);
    const oz = c.d / 2 + radius - Math.abs(dz);
    if (ox > 0 && oz > 0 && pos.y < p.y + c.h / 2 + 0.4) {
      if (ox < oz) pos.x += Math.sign(dx) * ox;
      else pos.z += Math.sign(dz) * oz;
    }
  }
  pos.x = clamp(pos.x, -HALF + 2, HALF - 2);
  pos.z = clamp(pos.z, -HALF + 2, HALF - 2);
}

function updatePlayer(dt) {
  const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let ix = side + move.x;
  let iz = -fwd + move.y;
  const len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; }

  if (state.inCar) return driveVehicle(dt, ix, iz);

  player.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || move.sprint || stickSprint;
  const moving = len > 0.05;
  const mag = Math.min(1, len);
  const target = (player.crouch ? 3 : player.sprint && moving ? 13.5 : moving ? (state.inventory.seedpotion ? 10.5 : 8.6) : 0) * (moving ? Math.max(0.35, mag) : 1);
  const dir = new THREE.Vector3(ix, 0, iz).applyAxisAngle(new THREE.Vector3(0, 1, 0), camYaw);
  const damp = 1 - Math.exp(-dt * (player.onGround ? (moving ? 11 : 14) : 3.5));
  player.vel.x = lerp(player.vel.x, dir.x * target, damp);
  player.vel.z = lerp(player.vel.z, dir.z * target, damp);
  player.vel.y -= 19 * dt;

  if (player.onGround) player.coyote = 0.12; else player.coyote -= dt;
  if (keys.has('Space') && player.coyote > 0 && !player.crouch) {
    player.vel.y = player.sprint ? 7.6 : 6.4;
    player.onGround = false; player.coyote = 0;
  }

  player.pos.addScaledVector(player.vel, dt);
  if (inside) interiorBounds(); else resolve(player.pos, player.crouch ? 0.5 : 0.45);

  if (!inside) {
    const g = heightAt(player.pos.x, player.pos.z);
    if (player.pos.y <= g) {
      if (!player.onGround) {
        player.squash = Math.min(1, Math.abs(player.vel.y) / 12);
        if (player.vel.y < -6) step('land');
      }
      player.pos.y = g; player.vel.y = 0; player.onGround = true;
    }
  }

  if (moving) {
    const targetYaw = Math.atan2(dir.x, dir.z);
    const turn = Math.atan2(Math.sin(targetYaw - player.yaw), Math.cos(targetYaw - player.yaw));
    player.yaw += turn * (1 - Math.exp(-dt * 18));
  }
  rig.position.copy(player.pos);
  footBlob.position.set(player.pos.x, heightAt(player.pos.x, player.pos.z) + 0.03, player.pos.z);
  footBlob.scale.setScalar(player.onGround ? 1 : 0.7);
  rig.rotation.y = player.yaw;
  // landing squash
  player.squash = Math.max(0, player.squash - dt * 4.2);
  const squash = 1 - player.squash * 0.22;
  rig.scale.set(1 / Math.max(0.82, squash) ** 0.35, squash * (player.crouch ? 0.74 : 1), 1 / Math.max(0.82, squash) ** 0.35);

  const speed = Math.hypot(player.vel.x, player.vel.z);
  const targetGait = player.onGround ? clamp(speed / 7.2, 0, 1.35) : 0;
  gaitStrength = lerp(gaitStrength, targetGait, 1 - Math.exp(-dt * 12));
  gaitPhase += dt * (5 + speed * 0.65);
  const air = !player.onGround && !state.inCar;
  const swing = Math.sin(gaitPhase) * gaitStrength * 0.72;
  rig.rotation.x = lerp(rig.rotation.x, clamp(speed / 10.4, 0, 1) * 0.09, clamp(dt * 8, 0, 1));
  rig.rotation.z = Math.cos(gaitPhase) * gaitStrength * 0.035;
  if (air) {
    legL.rotation.x = -0.5; legR.rotation.x = 0.28;
    armL.rotation.x = -0.9; armR.rotation.x = -0.9;
  } else {
    legL.rotation.x = swing; legR.rotation.x = -swing;
    armL.rotation.x = -swing * 0.7; armR.rotation.x = swing * 0.7;
  }

  if (player.emoteT > 0) {
    player.emoteT -= dt;
    const et = performance.now() * 0.006;
    if (player.emote === 'wave') { armL.rotation.z = 2.3 + Math.sin(et * 3) * 0.4; }
    else if (player.emote === 'dance') { armL.rotation.z = Math.sin(et) * 1.1; armR.rotation.z = -Math.sin(et) * 1.1; rig.rotation.y += dt * 3; }
    else if (player.emote === 'point') { armR.rotation.x = -1.4; }
    else if (player.emote === 'smoke') { armL.rotation.x = -1.1; }
    if (player.emoteT <= 0) { armL.rotation.set(0, 0, 0); armR.rotation.set(0, 0, 0); }
  }

  // footsteps: dust + click, paced by cadence
  if (moving && player.onGround) {
    player.stepT -= dt * (player.sprint ? 1.5 : 1);
    if (player.stepT <= 0) {
      player.stepT = player.sprint ? 0.26 : 0.38;
      puff(player.pos);
      step(player.sprint ? 'run' : 'walk');
    }
  }

  const far = isPortrait() || innerWidth < 820 ? 1.55 : 1;
  let dist = player.camMode === 0 ? 0.001 : (player.camMode === 2 ? 4.6 : player.camMode === 3 ? 9.4 : 6.4) * far * (player.camDist || 1);
  const lift = (player.crouch ? 1.0 : 1.6) + (player.camMode === 0 ? 0.1 : 0);
  if (player.camMode !== 0 && !inside) {
    _head.set(player.pos.x, player.pos.y + lift, player.pos.z);
    const dir = _camTarget.set(Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch), Math.cos(camYaw) * Math.cos(camPitch)).normalize();
    dist = cameraClearance(_head, dir, dist);
  }
  const cx = player.pos.x + Math.sin(camYaw) * Math.cos(camPitch) * dist;
  const cz = player.pos.z + Math.cos(camYaw) * Math.cos(camPitch) * dist;
  const cy = player.pos.y + lift + Math.sin(camPitch) * dist;
  camera.position.lerp(_camTarget.set(cx, cy, cz), 1 - Math.exp(-dt * (player.camMode === 0 ? 30 : 16)));
  camera.lookAt(player.pos.x, player.pos.y + (player.crouch ? 0.9 : 1.3), player.pos.z);

  // sprint widens the lens a touch; falls away when you stop
  player.fovKick = lerp(player.fovKick, player.sprint && moving && !state.inCar ? 7 : 0, clamp(dt * 4, 0, 1));
  const wantFov = (isPortrait() || innerWidth < 820 ? 76 : 62) + player.fovKick;
  if (Math.abs(camera.fov - wantFov) > 0.02) { camera.fov = wantFov; camera.updateProjectionMatrix(); }
  rig.visible = player.camMode !== 0;
}

/* ============================ VEHICLES ============================ */
function nearestVehicle() {
  let best = null, bd = 4;
  for (const v of vehicles) {
    const d = v.mesh.position.distanceTo(player.pos);
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}
function toggleVehicle() {
  if (state.inCar) {
    const v = state.inCar;
    state.inCar = null;
    v.mesh.visible = true;
    engine(false);
    action('vehicle');
    player.pos.set(v.mesh.position.x + 2.2, heightAt(v.mesh.position.x + 2.2, v.mesh.position.z), v.mesh.position.z);
    rig.visible = true;
    return;
  }
  const v = nearestVehicle();
  if (!v) return toast('no ride nearby');
  const movingCar = traffic.find(c => c.vehicle === v);
  if (movingCar) movingCar.taken = true;
  state.inCar = v;
  action('vehicle');
  player.yaw = v.yaw;
  rig.visible = false;
  toast(v.type === 'moto' || v.type === 'dirt' ? 'bike' : 'car');
}
function driveVehicle(dt, ix, iz) {
  const v = state.inCar;
  const spec = v.spec;
  const brake = iz < 0;
  const accel = brake ? spec.accel * 1.4 : spec.accel;
  v.speed = lerp(v.speed, iz !== 0 ? -iz * spec.max : 0, clamp(dt * accel, 0, 1));
  if (settings.sound) engine(true, v.speed);
  const grip = clamp(Math.abs(v.speed) / 6, 0.15, 1);
  v.yaw += ix * spec.steer * grip * dt * Math.sign(v.speed || 1);
  v.mesh.rotation.y = v.yaw;
  v.mesh.rotation.z = lerp(v.mesh.rotation.z, -ix * 0.12 * grip, clamp(dt * 6, 0, 1));
  v.mesh.position.x += Math.sin(v.yaw) * v.speed * dt;
  v.mesh.position.z += Math.cos(v.yaw) * v.speed * dt;
  resolve(v.mesh.position, v.type === 'moto' || v.type === 'dirt' ? 0.7 : 1.6);
  v.mesh.position.y = heightAt(v.mesh.position.x, v.mesh.position.z);
  player.pos.copy(v.mesh.position);
  v.mesh.visible = player.camMode !== 0;

  if (player.camMode === 0) {
    const dx = Math.sin(v.yaw), dz = Math.cos(v.yaw);
    camera.position.set(v.mesh.position.x + dx * 0.35, v.mesh.position.y + 1.45, v.mesh.position.z + dz * 0.35);
    camera.lookAt(v.mesh.position.x + dx * 10, v.mesh.position.y + 1.4, v.mesh.position.z + dz * 10);
    return;
  }

  const dist = player.camMode === 3 ? 13 : player.camMode === 2 ? 7.5 : 9.5;
  const back = player.camMode === 0 ? 0.6 : dist;
  camera.position.lerp(new THREE.Vector3(
    v.mesh.position.x - Math.sin(v.yaw) * back,
    v.mesh.position.y + (player.camMode === 0 ? 1.1 : 4.2),
    v.mesh.position.z - Math.cos(v.yaw) * back
  ), clamp(dt * 6, 0, 1));
  camera.lookAt(v.mesh.position.x, v.mesh.position.y + 1.2, v.mesh.position.z);
}

/* ============================ INTERACT / COLLECT ============================ */
const promptEl = document.getElementById('prompt');
const hintEl = document.getElementById('hint');
const clockEl = document.getElementById('clock');
function toast(t) {
  promptEl.textContent = t;
  promptEl.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => promptEl.classList.add('hidden'), 1600);
}

const casino = createCasino({
  getBuds: () => state.buds,
  addBuds: (n) => { state.buds += n; syncHud(); save(); },
  toast,
  canOpen: () => state.playing,
});
document.getElementById('btnCasino').onclick = () => casino.open();
const CASINO_DOOR = { x: -12.8, z: 0 };
const casinoChip = document.getElementById('casinoChip');
if (casinoChip) casinoChip.onclick = () => { setWaypoint(CASINO_DOOR.x, CASINO_DOOR.z); toast('🎰 follow the arrow to the CASINO'); };

function plotText() {
  const { title, hint } = plotState;
  document.getElementById('plot').innerHTML = `<b>${title}</b><span>${hint}</span>`;
}

const STORY_REWARDS = [60, 120, 140, 180, 220, 400];
let storySyncing = false;
function updatePlot() {
  const beat = story.beat();
  plotState = beat ? { title: `THE SUPPLY RUN ${story.step + 1}/${story.beats.length}`, hint: beat.text }
    : { title: 'THE SUPPLY RUN · done', hint: 'seal delivered · retainer secured' };
  plotText();
}
async function syncStoryToServer() {
  if (storySyncing) return;
  storySyncing = true;
  try {
    const res = await fetch(API('/api/story/' + encodeURIComponent(state.id)), { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return;
    const remote = await res.json();
    if (!Number.isInteger(remote.step)) return;
    if (remote.step > story.step) {
      story.step = Math.min(remote.step, story.beats.length);
      state.missions.storyStep = story.step;
      if (story.step === story.beats.length) state.missions.story = 'done';
      reconcileFieldMissions();
      updatePlot(); save();
    }
    for (let step = remote.step; step < story.step; step++) {
      const reply = await fetch(API('/api/story'), { method: 'POST', signal: AbortSignal.timeout(4000),
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: state.id, step }) });
      if (!reply.ok || !(await reply.json()).ok) break;
    }
  } catch { /* The local story remains playable while the server is offline. */ }
  finally { storySyncing = false; }
}
function storyBoot() {
  const saved = state.missions.story === 'done' ? story.beats.length : Number(state.missions.storyStep) || 0;
  story.step = clamp(saved, 0, story.beats.length);
  updatePlot();
  reconcileFieldMissions();
  syncStoryToServer();
}

function reconcileFieldMissions() {
  const counts = {
    supplyrun: story.step,
    warehouse3: Object.keys(state.missions).filter((key) => key.startsWith('wh_') && state.missions[key] === 'done').length,
  };
  for (const [id, count] of Object.entries(counts)) {
    const mission = missionById(id);
    if (!mission || prog.done[id]) continue;
    prog.progress[id] = Math.max(prog.progress[id] || 0, count);
    if (prog.progress[id] >= mission.need) completeMission(mission);
  }
}

function advanceStory() {
  const step = story.step;
  const beat = story.beat();
  if (!beat) return;
  const [who, line] = PLOT_LINES[step] || ['', ''];
  toast(`${who} · ${line}`, 5200);
  const reward = STORY_REWARDS[step] || 0;
  state.buds += reward;
  story.step = step + 1;
  state.missions.storyStep = story.step;
  if (story.step >= story.beats.length) {
    state.missions.story = 'done';
    addRes('chain', 1); pushAch('story_done');
    state.cosmetics.chain = true; applyCosmetics();
    toast(`SEAL DELIVERED · +${reward} buds · gold chain unlocked`, 5000);
  } else toast(`+${reward} buds`);
  updatePlot(); syncHud(); save();
  bumpMissions('story', 1);
  syncStoryToServer();
}

let plotState = { title: 'THE SUPPLY RUN', hint: '' };

function interact() {
  if (!inside) {
    if (interactOutbreak()) return;
    const beat = story.nearest(player.pos);
    if (beat) return advanceStory();
    const npc = npcSys.nearest(player.pos);
    if (npc) return talkTo(npc);
  }
  if (inside) {
    if (player.pos.z > 10.6) return leaveInterior();
    if (inside.kind === 'shop' && Math.abs(player.pos.z + 4.5) < 5.2 && Math.abs(player.pos.x - inside.x) < 5.5) {
      const item = SHOP_STOCK[inside.stock];
      const price = Math.round(item.price * priceMult());
      if (state.buds < price) return toast(`${item.label} · needs ${price} buds`);
      state.buds -= price;
      state.buys = (state.buys || 0) + 1;
      if (state.buys >= 5) pushAch('shopaholic');
      addRes(item.id, item.id === 'wood' ? 5 : item.id === 'glass' ? 3 : item.id === 'neon' ? 2 : 1);
      toast(`${item.label} bought · -${item.price} buds`);
      syncHud(); save();
    } else if (inside.kind === 'garage') {
      openWardrobe();
    } else if (inside.kind === 'warehouse') {
      const key = 'wh_' + inside.name;
      if (!state.missions[key]) {
        const loot = 40 + Math.floor(Math.random() * 50);
        state.missions[key] = 'done'; state.buds += loot;
        toast(`${inside.name} cleared · +${loot} buds`); syncHud(); save(); bumpMissions('warehouse', 1);
      } else toast('this warehouse is already stripped');
    } else if (inside.kind === 'arena') {
      if (!state.missions.arena) {
        state.missions.arena = 'done'; state.buds += 100; pushAch('arena_champ');
        toast('PIT CHAMPION · +100 buds'); syncHud(); save();
      } else toast('the pit already knows your name');
    } else if (inside.kind === 'vault') {
      if (state.missions.vault !== 'done') {
        state.missions.vault = 'done'; state.buds += 150; bumpMissions('vault', 'x');
        toast('VAULT OPENED · legendary find +150 buds'); syncHud(); save();
      } else toast('vault already looted');
    } else if (inside.kind === 'hq' && (state.inventory.seeds || 0) >= 3 && state.missions.deliver !== 'done') {
      state.inventory.seeds -= 3; state.missions.deliver = 'done'; state.buds += 60;
      toast('HQ accepted 3 seeds · +60 buds'); syncHud(); save();
    } else toast(inside.name.toUpperCase());
    return;
  }
  const dropTrap = Math.hypot(player.pos.x - (D('trap').x + 18), player.pos.z - (D('trap').z - 12)) < 5;
  const dropCreator = Math.hypot(player.pos.x - D('creator').x, player.pos.z - D('creator').z) < 8;
  if (state.parcel && (dropTrap || dropCreator)) {
    state.parcel = null;
    bumpMissions('delivery', 'x');
    toast('parcel delivered · +progress');
    save();
    return;
  }
  if (!state.parcel && !prog.done.deliver1 && player.pos.distanceTo(new THREE.Vector3(HQ.x, 0, HQ.z + 9)) < 6) {
    state.parcel = 'seed parcel';
    toast('parcel picked up · take it to the Trap lounge');
    return;
  }
  if (state.parcel && !dropTrap && !dropCreator) return toast('parcel in hand · drop at the Trap lounge or Creator Row');
  const cp = community.points.find((p) => Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 3.6);
  if (cp) {
    if (cp.kind === 'kick') return openUrl(OFFICIAL.kick);
    if (cp.kind === 'discord') return openUrl(OFFICIAL.discord);
    if (cp.kind === 'directory') return openCommunity('streamers');
    if (cp.kind === 'trophies') return toast(`${huntProgress.found.length} finds on record · keep filling the shelves`);
    if (cp.kind === 'profile' && cp.creator) return openProfile(cp.creator);
  }
  const door = world.doors.find((d) => Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < (d.kind === 'casino' ? 6 : 3.4));
  if (door?.kind === 'casino') return casino.open();
  if (door) return enterInterior(door);
  const near = items.find((i) => !i.userData.taken && i.position.distanceTo(player.pos) < 2.6);
  if (near) return collect(near);
  if (player.pos.distanceTo(new THREE.Vector3(HQ.x, 0, HQ.z + 9)) < 6) {
    if ((state.inventory.seeds || 0) >= 3 && state.missions.deliver !== 'done') {
      state.inventory.seeds -= 3;
      state.missions.deliver = 'done';
      state.buds += 60;
      toast('HQ accepted 3 seeds · +60 buds');
      syncHud(); save();
      return;
    }
    return toast(state.missions.deliver === 'done' ? 'HQ says: stay safe out there' : 'bring 3 seeds here');
  }
  const t = trees.find((t) => t.position.distanceTo(player.pos) < 3.2);
  if (t) { addRes('wood', 3); toast('+3 wood'); return; }
  const r = rocks.find((r) => r.position.distanceTo(player.pos) < 2.6);
  if (r) { addRes('stone', 2); toast('+2 stone'); return; }
  const lever = hunt.vaultDoors.find((l) => !l.userData.on && l.position.distanceTo(player.pos) < 2.8);
  if (lever) {
    hunt.hitLever(lever, () => {
      hunt.revealStash(DISTRICTS.find((d) => d.id === 'tunnels').x, DISTRICTS.find((d) => d.id === 'tunnels').z - 8);
      toast('all three levers down — stash opened');
    });
    bumpMissions('lever', 'x');
    toast(`lever ${hunt.puzzle.hit}/${hunt.puzzle.total}`);
    blip('rare');
    save();
    return;
  }
  const node = nodes.find((n) => n.userData.cool <= 0 && n.position.distanceTo(player.pos) < 2.6);
  if (node) {
    const kind = NODE_KINDS[node.userData.kind];
    const n = 1 + Math.floor(rnd() * 2);
    addRes(kind.yield, n);
    toast(`+${n} ${kind.yield}`);
    node.userData.cool = 25;
    node.visible = false;
    return;
  }
  const lot = (world.lots || []).find((l) => Math.hypot(l.x - player.pos.x, l.z - player.pos.z) < 8);
  if (lot) {
    if (lot.owner === state.name) return toast(`LOT ${lot.id} · yours — build here`);
    return buyLot(lot);
  }
  toast('nothing here');
}

function talkTo(npc) {
  const { text, done } = npcSys.line(npc);
  npcSys.drawPortrait(document.getElementById('npcPortrait'), npc);
  document.getElementById('npcName').textContent = npc.name;
  document.getElementById('npcText').textContent = text;
  npcBox.classList.remove('hidden');
  state.playing = false;
  const btn = document.getElementById('npcQuest');
  btn.classList.toggle('hidden', !done || !!npc.quest);
  btn.onclick = () => {
    if (npc.quest) return;
    const family = npc.name === 'Wino87' ? ['bong_mini', 'bong_gold', 'bong_legend'] : npc.name === 'Kiwi' ? ['bong_gold'] : ['Murphy', 'Perpertium'].includes(npc.name) ? ['goat'] : ['seeds', 'seeds_gold'];
    const label = npc.name === 'Kiwi' ? 'golden bongs' : npc.name === 'Wino87' ? 'bongs' : ['Murphy', 'Perpertium'].includes(npc.name) ? 'goat statues' : 'seed packets';
    npc.quest = { family, label, need: 3, got: 0 };
    toast(`${npc.name} wants 3 ${npc.quest.label}`);
    npcBox.classList.add('hidden');
    state.playing = true;
    syncQuest();
  };
}

document.getElementById('npcClose').onclick = () => { npcBox.classList.add('hidden'); state.playing = true; };

function syncQuest() {
  const el = document.getElementById('questLine');
  const active = npcSys.npcs.find((n) => n.quest && n.quest.got < n.quest.need);
  if (!active) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.textContent = `${active.name}: ${active.quest.got}/${active.quest.need} ${active.quest.label}`;
}

function stepQuests(typeId) {
  { const x = px(-12.8), z = pz(0);
    if (x > -10 && z > -10 && x < W + 10 && z < H + 10) {
      mctx.fillStyle = '#e8b53c'; mctx.font = 'bold 11px sans-serif'; mctx.textAlign = 'center';
      mctx.fillText('🎰', x, z + 4);
    } }
  for (const n of npcSys.npcs) {
    if (!n.quest || n.quest.got >= n.quest.need || !n.quest.family.includes(typeId)) continue;
    n.quest.got++;
    if (n.quest.got >= n.quest.need) {
      n.quest.done = true;
      state.buds += npcQuest.reward;
      addRes('neon', 2);
      toast(`${n.name} paid out · +${npcQuest.reward} buds +2 neon`);
      syncHud(); save();
    }
    syncQuest();
  }
}

let combo = { n: 0, at: 0 };
function burst(pos, color) {
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.07),
      new THREE.MeshBasicMaterial({ color, transparent: true }));
    m.position.copy(pos);
    m.userData.v = new THREE.Vector3((Math.random() - 0.5) * 4, 2.4 + Math.random() * 2.6, (Math.random() - 0.5) * 4);
    m.userData.life = 1;
    scene.add(m);
    bursts.push(m);
  }
}
const bursts = [];
function collect(mesh) {
  mesh.userData.taken = true;
  mesh.userData.pop = 0;
  state.collected.push(mesh.userData.id);
  const now = performance.now();
  combo.n = now - combo.at < 20000 ? combo.n + 1 : 1;
  combo.at = now;
  const comboBonus = combo.n >= 3 ? Math.min(50, (combo.n - 2) * 5) : 0;
  const bud = Math.round((RARITY[mesh.userData.rarity] || RARITY.common).buds * budMult(mesh.userData.rarity)) + comboBonus;
  state.buds += bud;
  burst(mesh.position, (RARITY[mesh.userData.rarity] || RARITY.common).color);
  if (comboBonus) toast(`COMBO x${combo.n} · +${comboBonus} bonus buds`);
  addRes(mesh.userData.typeId, 1);
  discovered(mesh);
  prog.stats.finds++;
  prog.stats.byRarity[mesh.userData.rarity] = (prog.stats.byRarity[mesh.userData.rarity] || 0) + 1;
  addXp(prog, Math.round(({ common: 6, uncommon: 10, rare: 18, epic: 40, legendary: 80, mythic: 160 }[mesh.userData.rarity] || 6) * xpMult()), levelUp);
  bumpMissions('type', mesh.userData.typeId);
  stepQuests(mesh.userData.typeId);
  checkAch();
  if (prog.stats.finds >= 1) pushAch('first_find');
  if (prog.stats.finds >= 10) pushAch('ten_finds');
  if (state.buds >= 500) pushAch('rich_500');
  if (prog.level >= 5) pushAch('level_5');
  if (prog.level >= 10) pushAch('level_10');
  blip(mesh.userData.rarity);
  showFind(mesh);
  fetch(API('/api/find'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ player: state.name, item: mesh.userData.typeId }) });
  if (state.collected.length >= items.length) toast('EVERYTHING FOUND — you are the GOAT');
  if (mesh.userData.district) {
    state.visited[mesh.userData.district] = 1;
    if (Object.keys(state.visited).length >= DISTRICTS.length) pushAch('cartographer');
  }
  syncHud(); save();
}

async function openPlayerCard(id) {
  const panel = document.getElementById('cardPanel');
  const body = document.getElementById('cardBody');
  document.getElementById('cardName').textContent = id === state.id ? 'YOUR CARD' : 'PLAYER';
  body.innerHTML = '<p style="font-size:11px;color:var(--dim)">loading…</p>';
  panel.classList.remove('hidden');
  try {
    const p = await fetch(API('/api/profile/' + encodeURIComponent(id))).then((r) => r.json());
    if (!p.found) { body.innerHTML = '<p style="font-size:11px">no card yet — go find something</p>'; return; }
    document.getElementById('cardName').textContent = (p.name || 'anon').toUpperCase();
    const next = 100 + p.level * 60;
    body.innerHTML = `
      <div class="profrow"><span>level</span><b>${p.level}</b></div>
      <div class="barwrap"><i style="width:${Math.min(100, (p.xp % next) / next * 100)}%"></i></div>
      <div class="profrow"><span>found</span><b>${p.finds}</b></div>
      <div class="profrow"><span>buds</span><b>${p.buds}</b></div>
      <div class="profrow"><span>hunt rank</span><b>#${p.rank}</b></div>
      <div class="profrow"><span>badges</span><b>${p.achievements.length}</b></div>
      <div class="badges">${p.achievements.length ? p.achievements.map((k) => `<span>${k.replace(/_/g, ' ')}</span>`).join('') : '<span style="opacity:.5">none yet</span>'}</div>`;
  } catch { body.innerHTML = '<p style="font-size:11px">could not load card</p>'; }
}
document.getElementById('closeCard').onclick = () => document.getElementById('cardPanel').classList.add('hidden');

function showFind(mesh) {
  const spec = RARITY[mesh.userData.rarity] || RARITY.common;
  const el = document.createElement('div');
  el.className = 'find';
  el.innerHTML = `<b>${spec.label}</b><span>${mesh.userData.name}</span>`;
  el.style.setProperty('--c', spec.color);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function levelUp(lvl) {
  toast(`LEVEL ${lvl} · ${unlockText(lvl)}`);
  blip('legendary');
  for (const u of LEVEL_UNLOCKS[lvl] || []) grant(u);
  syncHud(); save();
}
const LEVEL_UNLOCKS = {
  2: ['style:planter'], 3: ['hat:beanie'], 4: ['deco:lamp'], 5: ['vehicle:dirt'],
  8: ['style:gold'], 10: ['hat:crown'], 12: ['vehicle:atv'], 15: ['outfit:goat'], 20: ['deco:pylon'],
};
const unlockText = (l) => (LEVEL_UNLOCKS[l] || ['keep going'])[0].replace(':', ' ');
function grant(u) {
  prog.unlock[u] = 1;
  const [kind, id] = u.split(':');
  if (kind === 'vehicle') { state.garage = [...new Set([...(state.garage || []), id])]; }
  if (kind === 'style') { const s = STYLES.find((x) => x.id === id); if (s) s.unlocked = true; }
  if (kind === 'outfit' && id === 'goat') { state.cosmetics.goat = true; applyCosmetics(); }
  if (kind === 'hat') { state.cosmetics.hat = id; applyCosmetics(); }
}
function pushAch(key) {
  if (!key || state.ach[key]) return;
  state.ach[key] = 1;
  fetch(API('/api/achievements'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: state.id, key }) }).catch(() => {});
}
const budMult = (rarity) => state.week?.kind === 'buds' ||
  (state.week?.kind === 'mythic' && ['rare', 'epic', 'legendary', 'mythic'].includes(rarity)) ? 2 : 1;
const xpMult = () => state.week?.kind === 'xp' ? 2 : 1;
const priceMult = () => (state.week?.kind === 'market' ? 0.75 : 1);

function checkAch() {
  for (const a of checkAchievements(prog)) {
    toast(`ACHIEVEMENT · ${a.title}`);
    pushAch(a.id);
    if (a.xp) addXp(prog, a.xp, levelUp);
    save();
  }
}
function bumpMissions(kind, value) {
  for (const m of MISSIONS) {
    if (m.done) continue;
    if (prog.done[m.id]) continue;
    let hit = false;
    if (kind === 'type' && m.type === 'type' && m.types.includes(value)) hit = true;
    else if (kind === m.type) hit = true;
    if (!hit) continue;
    prog.progress[m.id] = (prog.progress[m.id] || 0) + (kind === 'dist' ? value : 1);
    if (prog.progress[m.id] >= m.need) completeMission(m);
    syncJournal();
  }
}
function completeMission(m) {
  prog.done[m.id] = 1;
  if (prog.active === m.id) prog.active = null;
  state.buds += m.buds;
  addXp(prog, m.xp, levelUp);
  if (m.unlock) grant(m.unlock);
  toast(`MISSION DONE · ${m.title} · +${m.buds} buds +${m.xp} xp`);
  action('mission');
  checkAch(); syncHud(); save();
}

function addRes(k, n) {
  state.inventory[k] = (state.inventory[k] || 0) + n;
  renderInv();
}

/* ============================ BUILD ============================ */
const buildMat = {
  wood: new THREE.MeshStandardMaterial({ color: '#8a5a32', roughness: 0.9 }),
  stone: new THREE.MeshStandardMaterial({ color: '#7d8489', roughness: 0.95 }),
  brick: new THREE.MeshStandardMaterial({ color: '#b5623f', roughness: 0.9 }),
  glass: new THREE.MeshStandardMaterial({ color: '#8fe6ff', transparent: true, opacity: 0.55, metalness: 0.3 }),
  neon: new THREE.MeshStandardMaterial({ color: '#39ff9b', emissive: '#39ff9b', emissiveIntensity: 1.2 }),
  gold: new THREE.MeshStandardMaterial({ color: '#e8b53c', metalness: 0.8, roughness: 0.3, emissive: '#4a3204', emissiveIntensity: 0.4 }),
  lamp: new THREE.MeshStandardMaterial({ color: '#ffe9a8', emissive: '#ffe9a8', emissiveIntensity: 1.6 }),
  planter: new THREE.MeshStandardMaterial({ color: '#3f8a45', roughness: 0.9 }),
};
const STYLES = [
  { id: 'wood', label: 'WOOD', cost: { wood: 1 }, solid: true },
  { id: 'stone', label: 'STONE', cost: { stone: 1 }, solid: true },
  { id: 'brick', label: 'BRICK', cost: { stone: 2, wood: 1 }, solid: true },
  { id: 'glass', label: 'GLASS', cost: { glass: 1 }, solid: true },
  { id: 'neon', label: 'NEON', cost: { neon: 1 }, solid: true },
  { id: 'gold', label: 'GOLD', cost: { gold: 1 }, solid: true },
  { id: 'lamp', label: 'LAMP', cost: { wood: 1, lamp: 1 }, solid: false, h: 1.4, w: 0.5 },
  { id: 'planter', label: 'PLANTER', cost: { wood: 1, fiber: 2 }, solid: false, h: 0.9, w: 1.2 },
];
let selectedStyle = 0;
const ghost = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: '#39ff9b', transparent: true, opacity: 0.35 }));
ghost.visible = false;
scene.add(ghost);
const ghostBad = new THREE.MeshStandardMaterial({ color: '#ff6b6b', transparent: true, opacity: 0.35 });

function toggleBuild() {
  state.buildMode = !state.buildMode;
  ghost.visible = state.buildMode;
  document.getElementById('hotbar').classList.toggle('hidden', !state.buildMode);
  document.getElementById('btnBuild').style.background = state.buildMode ? '#39ff9b' : '';
  document.getElementById('btnBuild').style.color = state.buildMode ? '#05130b' : '';
  if (state.buildMode) toast('1-8 pick · click place · right-click remove');
}

function style() { return STYLES[selectedStyle]; }

function propertyAt(x, z) {
  const lots = world.lots || [];
  return lots.find((l) => Math.hypot(l.x - x, l.z - z) < 10) || null;
}

function ghostCell() {
  const p = player.pos.clone();
  const reach = state.inCar ? 8 : 3.6;
  p.add(new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw)).multiplyScalar(reach));
  p.x = Math.round(p.x / 2) * 2;
  p.z = Math.round(p.z / 2) * 2;
  let y = Math.round(heightAt(p.x, p.z) / 2) * 2 + 1;
  // stack on top of whatever is already there
  for (const c of colliders) {
    if (Math.abs(c.mesh.position.x - p.x) < 1.05 && Math.abs(c.mesh.position.z - p.z) < 1.05 && c.h >= 1.9) {
      y = Math.max(y, c.mesh.position.y + c.h / 2 + 1);
    }
  }
  for (const b of state.blocks) {
    if (Math.abs(b.x - p.x) < 1.05 && Math.abs(b.z - p.z) < 1.05) y = Math.max(y, b.y + (b.solid ? 2 : 1));
  }
  p.y = y;
  return p;
}

function canBuildAt(cell) {
  const lot = propertyAt(cell.x, cell.z);
  const inSektion = Math.hypot(cell.x, cell.z) < 58;
  if (!inSektion && !(lot && lot.owner === state.name)) return 'only in the Sektion or a lot you own';
  const clash = colliders.some((c) =>
    Math.abs(c.mesh.position.x - cell.x) < 1.05 && Math.abs(c.mesh.position.z - cell.z) < 1.05 &&
    Math.abs(c.mesh.position.y - cell.y) < 1.05) ||
    state.blocks.some((b) => Math.abs(b.x - cell.x) < 1.05 && Math.abs(b.z - cell.z) < 1.05 && Math.abs(b.y - cell.y) < 1.05);
  if (clash) return 'cell occupied';
  if (Math.hypot(cell.x - player.pos.x, cell.z - player.pos.z) < 1.2) return 'you are standing there';
  return null;
}

function refreshGhost() {
  if (!state.buildMode) return;
  const s = style();
  ghost.scale.set((s.w || 2) / 2, (s.h || 2) / 2, (s.w || 2) / 2);
  ghost.position.copy(ghostCell());
  const msg = canBuildAt(ghost.position);
  ghost.material = msg ? ghostBad : new THREE.MeshStandardMaterial({ color: '#39ff9b', transparent: true, opacity: 0.35 });
  ghost.visible = true;
}


function makeBlockMesh(id) {
  const s = STYLES.find((x) => x.id === (id || 'wood')) || STYLES[0];
  let m;
  if (s.id === 'lamp') {
    m = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.3, 6), buildMat.wood);
    post.position.y = 0.65; m.add(post);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), buildMat.lamp);
    bulb.position.y = 1.35; m.add(bulb);
    const lt = new THREE.PointLight('#ffe9a8', 2.4, 11); lt.position.y = 1.4; m.add(lt);
  } else if (s.id === 'planter') {
    m = new THREE.Group();
    const tub = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, 1.2), buildMat.wood);
    tub.position.y = 0.25; m.add(tub);
    for (let k = 0; k < 3; k++) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.7, 5), buildMat.planter);
      leaf.position.set(-0.3 + k * 0.3, 0.8, (k % 2) * 0.2 - 0.1); m.add(leaf);
    }
  } else {
    m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), buildMat[s.id]);
  }
  m.castShadow = true; m.receiveShadow = true;
  m.userData.blockId = s.id;
  return m;
}

const remoteBlocks = new Map();
const blockKey = (x, y, z) => `${x}|${y}|${z}`;

function postBlocks(puts, dels) {
  fetch(API('/api/blocks'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: state.id, puts, dels }),
  }).catch(() => {});
}

function addRemoteBlock(b, mine) {
  const k = blockKey(b.x, b.y, b.z);
  if (remoteBlocks.has(k)) return;
  if (mine && state.blocks.some((s2) => s2.x === b.x && s2.y === b.y && s2.z === b.z)) return;
  const m = makeBlockMesh(b.m);
  m.position.set(b.x, b.y, b.z);
  scene.add(m);
  const s = STYLES.find((x) => x.id === b.m);
  if (s && s.solid) addBox(m, 2, 2, 2);
  remoteBlocks.set(k, { mesh: m, x: b.x, y: b.y, z: b.z });
}

function dropRemoteBlock(x, y, z) {
  const rec = remoteBlocks.get(blockKey(x, y, z));
  if (!rec) return;
  scene.remove(rec.mesh);
  const col = colliders.find((c) => c.mesh === rec.mesh);
  if (col) colliders.splice(colliders.indexOf(col), 1);
  remoteBlocks.delete(blockKey(x, y, z));
}

let lastChunk = '';
setInterval(() => {
  if (!state.playing) return;
  const cx = Math.round(player.pos.x / 32), cz = Math.round(player.pos.z / 32);
  const key = cx + ':' + cz;
  if (key === lastChunk) return;
  lastChunk = key;
  fetch(API(`/api/blocks?x=${Math.round(player.pos.x)}&z=${Math.round(player.pos.z)}&r=52`))
    .then((r) => r.json())
    .then((rows) => {
      for (const b of rows) addRemoteBlock(b, b.player === state.id);
      for (const [k, rec] of remoteBlocks) {
        if (Math.abs(rec.x - player.pos.x) > 88 || Math.abs(rec.z - player.pos.z) > 88) dropRemoteBlock(rec.x, rec.y, rec.z);
      }
    })
    .catch(() => {});
}, 2200);

function placeBlock() {
  const s = style();
  const cell = ghostCell();
  const msg = canBuildAt(cell);
  if (msg) return toast(msg);
  for (const [k, v] of Object.entries(s.cost)) {
    if ((state.inventory[k] || 0) < v) return toast(`need ${v} ${k}`);
  }
  for (const [k, v] of Object.entries(s.cost)) state.inventory[k] -= v;

  const m = makeBlockMesh(s.id);
  m.position.copy(cell);
  scene.add(m);
  if (s.solid) addBox(m, 2, 2, 2);
  state.blocks.push({ x: cell.x, y: cell.y, z: cell.z, m: s.id, solid: s.solid ? 1 : 0 });
  postBlocks([{ x: cell.x, y: cell.y, z: cell.z, m: s.id }], []);
  prog.stats.blocks++;
  if (propertyAt(cell.x, cell.z)?.owner === state.name) {
    bumpMissions('build', 'x');
    const styles = new Set(state.blocks.filter((b) => propertyAt(b.x, b.z)?.owner === state.name).map((b) => b.m));
    prog.progress.buildmix = styles.size;
    if (styles.size >= 4) completeMission(missionById('buildmix'));
  }
  checkAch();
  renderInv(); save(); refreshGhost();
}

function removeBlock() {
  const cell = ghostCell();
  const hit = colliders
    .filter((c) => Math.abs(c.mesh.position.x - cell.x) < 1.15 && Math.abs(c.mesh.position.z - cell.z) < 1.15 &&
      Math.abs(c.mesh.position.y - cell.y) < 3.4 && c.mesh.userData.blockId)
    .sort((a, b) => Math.abs(a.mesh.position.y - cell.y) - Math.abs(b.mesh.position.y - cell.y))[0];
  const decor = state.blocks.find((b) => !b.solid && Math.abs(b.x - cell.x) < 1.15 && Math.abs(b.z - cell.z) < 1.15 && Math.abs(b.y - cell.y) < 3.4);
  if (!hit && !decor) return toast('nothing to remove');
  if (hit) {
    const rec = state.blocks.find((b) => b.solid && Math.abs(b.x - hit.mesh.position.x) < 0.6 && Math.abs(b.z - hit.mesh.position.z) < 0.6);
    scene.remove(hit.mesh);
    colliders.splice(colliders.indexOf(hit), 1);
    if (rec) {
      const s = STYLES.find((x) => x.id === rec.m);
      if (s) for (const [k, v] of Object.entries(s.cost)) addRes(k, Math.ceil(v / 2));
      state.blocks.splice(state.blocks.indexOf(rec), 1);
      postBlocks([], [{ x: rec.x, y: rec.y, z: rec.z }]);
    }
  } else {
    scene.remove(decor.mesh);
    const s = STYLES.find((x) => x.id === decor.m);
    if (s) for (const [k, v] of Object.entries(s.cost)) addRes(k, Math.ceil(v / 2));
    state.blocks.splice(state.blocks.indexOf(decor), 1);
    postBlocks([], [{ x: decor.x, y: decor.y, z: decor.z }]);
  }
  renderInv(); save(); refreshGhost();
}

function pickStyle(i) {
  selectedStyle = clamp(i, 0, STYLES.length - 1);
  document.querySelectorAll('#hotbar .slot').forEach((el, k) => el.classList.toggle('on', k === selectedStyle));
  refreshGhost();
}
function renderHotbar() {
  const bar = document.getElementById('hotbar');
  bar.innerHTML = '';
  STYLES.forEach((s, i) => {
    const el = document.createElement('button');
    el.className = 'slot' + (i === selectedStyle ? ' on' : '');
    const have = Object.entries(s.cost).every(([k, v]) => (state.inventory[k] || 0) >= v);
    el.style.borderColor = have ? '' : '#ff6b6b55';
    el.innerHTML = `<b>${i + 1}</b><span>${s.label}</span>`;
    el.onclick = () => pickStyle(i);
    bar.appendChild(el);
  });
}

/* ============================ RESOURCE NODES ============================ */
const NODE_KINDS = {
  fiber: { color: '#7dff8f', geo: () => new THREE.ConeGeometry(0.5, 1.2, 5), yield: 'fiber' },
  scrap: { color: '#c8b18b', geo: () => new THREE.BoxGeometry(1, 0.7, 1), yield: 'scrap' },
  crystal: { color: '#b9a8ff', geo: () => new THREE.OctahedronGeometry(0.6), yield: 'crystal' },
};
const nodes = [];
function spawnNodes(kindId, count, cx, cz, r) {
  const kind = NODE_KINDS[kindId];
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2, rr = 6 + rnd() * r;
    const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
    const m = new THREE.Mesh(kind.geo(), new THREE.MeshStandardMaterial({ color: kind.color, emissive: kind.color, emissiveIntensity: 0.5, roughness: 0.6 }));
    m.position.set(x, heightAt(x, z) + 0.6, z);
    m.castShadow = true;
    m.userData = { kind: kindId, cool: 0 };
    scene.add(m);
    nodes.push(m);
  }
}
spawnNodes('fiber', 14, D('green').x, D('green').z, D('green').r - 12);
spawnNodes('scrap', 12, D('trap').x, D('trap').z, D('trap').r - 14);
spawnNodes('crystal', 10, D('tunnels').x, D('tunnels').z, D('tunnels').r - 14);

/* ============================ PROPERTY ============================ */
function registerLots() {
  const e = D('estates');
  for (let i = 0; i < 6; i++) {
    const x = e.x - 45 + i * 18, z = e.z - 12;
    world.lots.push({ id: i + 1, x, z, owner: state.lots?.[i] ? state.name : null, price: 250 + i * 50 });
  }
}
function buyLot(lot) {
  if (lot.owner === state.name) return toast('already yours');
  if (state.buds < lot.price) return toast(`lot ${lot.id} costs ${lot.price} buds`);
  state.buds -= lot.price;
  state.lots = state.lots || {};
  state.lots[lot.id - 1] = 1;
  lot.owner = state.name;
  prog.stats.lots = Object.keys(state.lots || {}).length;
  bumpMissions('lots', 'x'); checkAch();
  state.buds += 0;
  toast(`LOT ${lot.id} is yours · build inside the marked area`);
  syncHud(); save();
}

/* ============================ CRAFT ============================ */
const RECIPES = [
  { id: 'wood', name: 'wood block', cost: { wood: 2 } },
  { id: 'stone', name: 'stone block', cost: { stone: 2 } },
  { id: 'brick', name: 'brick block', cost: { stone: 3, wood: 1 } },
  { id: 'glass', name: 'glass block', cost: { stone: 1, seeds: 1 } },
  { id: 'neon', name: 'neon block', cost: { seeds: 2, stone: 2 } },
  { id: 'gold', name: 'gold block', cost: { crystal: 1, stone: 2 } },
  { id: 'lamp', name: 'lamp post', cost: { wood: 2, scrap: 2 } },
  { id: 'planter', name: 'planter', cost: { wood: 1, fiber: 3 } },
];
function openCraft() {
  document.getElementById('craftPanel').classList.remove('hidden');
  const r = document.getElementById('recipes');
  r.innerHTML = '';
  for (const rec of RECIPES) {
    const can = Object.entries(rec.cost).every(([k, v]) => (state.inventory[k] || 0) >= v);
    const el = document.createElement('div');
    el.className = 'recipe' + (can ? '' : ' short');
    el.innerHTML = `<span>${rec.name} <em>${Object.entries(rec.cost).map(([k, v]) => `${Math.min(state.inventory[k] || 0, v)}/${v} ${k}`).join(' + ')}</em></span>`;
    const b = document.createElement('button');
    b.textContent = 'craft';
    b.className = can ? 'primary' : '';
    b.onclick = () => {
      if (!can) return toast('missing materials');
      for (const [k, v] of Object.entries(rec.cost)) state.inventory[k] -= v;
      addRes(rec.id, 1);
      selectedMat = rec.id;
      openCraft();
      save();
    };
    el.appendChild(b);
    r.appendChild(el);
  }
  renderInv();
}
function renderInv() {
  const el = document.getElementById('inv');
  if (!el) return;
  el.innerHTML = Object.entries(state.inventory).filter(([, v]) => v > 0)
    .map(([k, v]) => `<div class="invrow"><span>${k}</span><b>${v}</b></div>`).join('') || '<div class="invrow">empty</div>';
}

/* ============================ WARDROBE + GARAGE ============================ */
const SLOTS = [
  { key: 'hoodie', label: 'hoodie', opts: [['#39ff9b', 0], ['#a06bff', 0], ['#e8b53c', 0], ['#f2f4f0', 0], ['#ff5e5b', 60], ['#7fd7ff', 60]] },
  { key: 'pants', label: 'pants', opts: [['#2a3138', 0], ['#1a1a20', 0], ['#4a5560', 40], ['#5a3f2c', 40]] },
  { key: 'sneakers', label: 'sneakers', opts: [['#f2f4f0', 0], ['#39ff9b', 40], ['#e8b53c', 40], ['#ff5e5b', 40]] },
  { key: 'hat', label: 'hat', opts: [['cap', 0], ['beanie', 30], ['crown', 90], ['none', 0]] },
  { key: 'chain', label: 'chain', opts: [['off', 0], ['gold', 80]] },
  { key: 'glasses', label: 'shades', opts: [['off', 0], ['on', 55]] },
  { key: 'goat', label: 'GOAT outfit', opts: [['off', 0], ['on', 250]] },
];
let wardrobeDraft = null, wardrobeOwned = null, wardrobePreview = null;
const colorKeys = new Set(['hoodie', 'pants', 'sneakers']);
function slotValue(c, key) {
  if (key === 'chain') return c.chain ? 'gold' : 'off';
  if (key === 'glasses' || key === 'goat') return c[key] ? 'on' : 'off';
  if (key === 'hat') return c.hat || 'none';
  return c[key];
}
function setDraftSlot(key, val) {
  if (key === 'chain') wardrobeDraft.chain = val === 'gold';
  else if (key === 'glasses' || key === 'goat') wardrobeDraft[key] = val === 'on';
  else if (key === 'hat') wardrobeDraft.hat = val === 'none' ? '' : val;
  else wardrobeDraft[key] = val;
}
function createWardrobePreview() {
  const canvas = document.getElementById('wardrobePreview');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); }
  catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(300, 340, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const previewScene = new THREE.Scene();
  previewScene.background = new THREE.Color('#14212a');
  const previewCamera = new THREE.PerspectiveCamera(36, 300 / 340, 0.1, 20);
  previewCamera.position.set(0, 1.25, 4.5); previewCamera.lookAt(0, 1.08, 0);
  previewScene.add(new THREE.HemisphereLight('#e2f4ff', '#47535b', 2.2));
  const key = new THREE.DirectionalLight('#fff1d7', 2.6);
  key.position.set(3, 5, 4); previewScene.add(key);
  const rim = new THREE.DirectionalLight('#6fcfff', 1.7);
  rim.position.set(-3, 2, -3); previewScene.add(rim);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.9, 0.12, 32),
    new THREE.MeshStandardMaterial({ color: '#34434c', metalness: 0.25, roughness: 0.6 }));
  floor.position.y = -0.06; previewScene.add(floor);
  const model = rig.clone(true), originals = [], copies = [], materials = new Map();
  rig.traverse(o => originals.push(o)); model.traverse(o => copies.push(o));
  const objects = new Map(originals.map((o, i) => [o, copies[i]]));
  for (const o of copies) if (o.material) {
    const copy = m => { if (!materials.has(m)) materials.set(m, m.clone()); return materials.get(m); };
    o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material);
  }
  model.position.set(0, 0, 0); model.rotation.set(0, 0, 0); model.scale.setScalar(1); model.visible = true;
  previewScene.add(model);
  return { renderer, scene: previewScene, camera: previewCamera, model, objects, materials, floor };
}
function refreshWardrobePreview() {
  const p = wardrobePreview;
  if (!p || !wardrobeDraft) return;
  const c = wardrobeDraft, m = p.materials, o = p.objects;
  m.get(bodyMat)?.color.set(c.hoodie || '#39ff9b');
  m.get(armMat)?.color.set(c.hoodie || '#39ff9b').multiplyScalar(0.55);
  m.get(pantsMat)?.color.set(c.pants || '#2a3138');
  m.get(shoeMat)?.color.set(c.sneakers || '#f2f4f0');
  o.get(chain).visible = Boolean(c.chain || c.goat);
  o.get(glasses).visible = Boolean(c.glasses);
  o.get(backpack).visible = c.pack !== false;
  o.get(capMesh).visible = c.hat === 'cap';
  o.get(beanieMesh).visible = c.hat === 'beanie';
  o.get(crownMesh).visible = c.hat === 'crown' || Boolean(c.goat);
  o.get(hornL).visible = o.get(hornR).visible = Boolean(c.goat);
  if (c.goat) {
    m.get(bodyMat)?.color.set('#e8b53c'); m.get(pantsMat)?.color.set('#1a1a20'); m.get(shoeMat)?.color.set('#e8b53c');
  }
  p.model.rotation.y = Number(document.getElementById('wardrobeTurn').value) * Math.PI / 180;
  p.renderer.render(p.scene, p.camera);
}
function wardrobeCost() {
  let total = 0;
  for (const s of SLOTS) {
    const value = slotValue(wardrobeDraft, s.key);
    const price = s.opts.find(([v]) => v === value)?.[1] || 0;
    if (price && !wardrobeOwned.has(s.key + ':' + value)) total += price;
  }
  return total;
}
function renderWardrobe() {
  const slots = document.getElementById('wSlots');
  slots.replaceChildren();
  for (const s of SLOTS) {
    const row = document.createElement('div'), label = document.createElement('b'), options = document.createElement('div');
    row.className = 'recipe'; label.textContent = s.label; options.className = 'slotOptions';
    for (const [val, price] of s.opts) {
      const b = document.createElement('button'), color = colorKeys.has(s.key);
      const selected = slotValue(wardrobeDraft, s.key) === val;
      b.className = (color ? 'colorOption ' : '') + (selected ? 'on' : '');
      b.textContent = color ? '' : val;
      if (color) b.style.backgroundColor = val;
      const cost = wardrobeOwned.has(s.key + ':' + val) ? 0 : price;
      b.title = val + (cost ? ' · ' + cost + ' buds' : '');
      b.setAttribute('aria-label', s.label + ' ' + b.title);
      b.setAttribute('aria-pressed', String(selected));
      b.onclick = () => {
        setDraftSlot(s.key, val); renderWardrobe(); refreshWardrobePreview();
      };
      options.appendChild(b);
    }
    row.append(label, options); slots.appendChild(row);
  }
  const cost = wardrobeCost();
  note(cost ? 'Outfit purchase on save · ' + cost + ' buds' : 'Outfit preview · no purchase needed');
}
function renderGarage() {
  const gb = document.getElementById('wGarage'); gb.replaceChildren();
  for (const [type, spec] of Object.entries(VEHICLE_TYPES)) {
    const owned = (state.garage || []).includes(type);
    const row = document.createElement('div'), label = document.createElement('span'), b = document.createElement('button');
    row.className = 'recipe'; label.textContent = spec.label;
    b.textContent = owned ? 'spawn' : spec.price + ' buds';
    b.onclick = () => {
      if (!owned) {
        if (state.buds < spec.price) return note('need ' + spec.price + ' buds');
        state.buds -= spec.price; state.garage = [...(state.garage || []), type];
        note(spec.label + ' unlocked');
      } else {
        const p = player.pos;
        buildVehicle(type, p.x + Math.sin(player.yaw) * 3, p.z + Math.cos(player.yaw) * 3);
        note(spec.label + ' delivered');
      }
      syncHud(); save(); renderGarage();
    };
    row.append(label, b); gb.appendChild(row);
  }
}
function openWardrobe() {
  state.playing = false; keys.clear();
  document.getElementById('pause').classList.add('hidden');
  document.getElementById('wardrobe').classList.remove('hidden');
  wardrobeDraft = { ...state.cosmetics };
  wardrobeOwned = new Set(state.cosmeticOwned || []);
  // Existing equipped items were already acquired in older saves.
  for (const s of SLOTS) wardrobeOwned.add(s.key + ':' + slotValue(state.cosmetics, s.key));
  document.getElementById('wardrobeTurn').value = '0';
  wardrobePreview = createWardrobePreview();
  renderWardrobe(); renderGarage(); refreshWardrobePreview();
  if (!wardrobePreview) note('3D preview unavailable on this device');
}
function closeWardrobe() {
  if (wardrobePreview) {
    for (const m of wardrobePreview.materials.values()) m.dispose();
    wardrobePreview.floor.geometry.dispose(); wardrobePreview.floor.material.dispose();
    wardrobePreview.renderer.dispose(); wardrobePreview.renderer.forceContextLoss();
    const canvas = document.getElementById('wardrobePreview');
    canvas.replaceWith(canvas.cloneNode(false));
    wardrobePreview = null;
  }
  wardrobeDraft = wardrobeOwned = null;
  document.getElementById('wardrobe').classList.add('hidden');
  state.playing = true;
}
const note = t => { document.getElementById('wNote').textContent = t; };
document.getElementById('openWardrobe').onclick = openWardrobe;
document.getElementById('closeWardrobe').onclick = closeWardrobe;
document.getElementById('wardrobeTurn').oninput = refreshWardrobePreview;
document.getElementById('saveWardrobe').onclick = () => {
  if (!wardrobeDraft) return;
  const cost = wardrobeCost();
  if (state.buds < cost) return note('need ' + cost + ' buds to save this outfit');
  state.buds -= cost;
  for (const s of SLOTS) wardrobeOwned.add(s.key + ':' + slotValue(wardrobeDraft, s.key));
  state.cosmeticOwned = [...wardrobeOwned];
  state.cosmetics = { ...wardrobeDraft };
  applyCosmetics(); syncHud(); save(); closeWardrobe();
};

/* ============================ REALTIME MULTIPLAYER ============================ */
const peers = new Map();
window.__peers = peers;
window.__scene = scene;
window.__rig = rig;
window.__myEmote = (k) => myEmote(k);
window.__place = () => placeBlock();
window.__inside = () => inside && inside.kind;
window.__enter = (i) => enterInterior({ x: interiors[i].x, kind: interiors[i].kind, name: interiors[i].kind });
window.__ghost = () => ghostCell();
window.__remove = () => removeBlock();
window.__remote = remoteBlocks;
window.__say = (t) => { if (socket && socket.readyState === 1) socket.send(JSON.stringify({ t: 'chat', text: t })); };
let socket = null;
const chatLog = document.getElementById('chatLog');
const chatInput = document.getElementById('chatInput');
state.friends = state.friends || [];

function nameSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g2 = c.getContext('2d');
  g2.fillStyle = '#05070acc'; g2.fillRect(0, 0, 256, 64);
  g2.fillStyle = color; g2.font = '700 28px ui-sans-serif,sans-serif'; g2.textAlign = 'center';
  g2.fillText(String(text).slice(0, 16), 128, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
}

const PEER_EMOTE = { wave: 0, dance: 0, point: 0, smoke: 0 };

function makeAvatar(color) {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: '#c98d63', roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: '#20262b', roughness: 0.95 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.7, 0.34), cloth);
  torso.position.y = 1.02; torso.castShadow = true; g.add(torso);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.4), skin);
  head.position.y = 1.62; head.castShadow = true; g.add(head);
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.43), dark)).position.y = 1.85;
  for (const sx of [-0.16, 0.16]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.5, 0.2), dark);
    leg.position.set(sx, 0.42, 0); g.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.38), new THREE.MeshStandardMaterial({ color: '#eef2ee', roughness: 0.8 }));
    shoe.position.set(sx, 0.06, 0.05); g.add(shoe);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.5, 0.17), cloth);
    arm.position.set(sx * 2.6, 0.98, 0);
    arm.userData.arm = true;
    g.add(arm);
  }
  g.userData.arms = g.children.filter((c) => c.userData.arm);
  return g;
}

function bubble(text) {
  const c = document.createElement('canvas');
  c.width = 384; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(6,10,12,.92)';
  x.beginPath();
  x.roundRect(4, 4, 376, 62, 18);
  x.fill();
  x.fillStyle = '#e9f3ec';
  x.font = '600 26px ui-sans-serif,sans-serif';
  x.textAlign = 'center';
  const clipped = text.length > 40 ? text.slice(0, 38) + '…' : text;
  x.fillText(clipped, 192, 44);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function addPeer(p) {
  if (!p.id || p.id === state.id) return;
  let e = peers.get(p.id);
  if (!e) {
    const g = makeAvatar(p.color || '#7fd7ff');
    const label = nameSprite(p.name, p.color || '#7fd7ff');
    label.position.y = 2.12; label.scale.set(1.6, 0.4, 1); g.add(label);
    g.userData = { ...g.userData, target: new THREE.Vector3(p.x, p.y, p.z), name: p.name, label, emote: '', emoteT: 0, bubble: null };
    scene.add(g);
    e = g;
    peers.set(p.id, g);
  }
  e.userData.target.set(p.x, p.y, p.z);
  e.userData.name = p.name;
  e.userData.yaw = p.yaw || 0;
  if (p.emote && e.userData.emote !== p.emote) { e.userData.emote = p.emote; e.userData.emoteT = 1.6; }
  e.visible = true;
}

function removePeer(id) {
  const g = peers.get(id);
  if (!g) return;
  scene.remove(g);
  peers.delete(id);
}

function peerSay(name, text) {
  for (const [, g] of peers) {
    if (g.userData.name !== name) continue;
    g.userData.label.material.map = bubble(text);
    g.userData.label.scale.set(2.4, 0.6, 1);
    clearTimeout(g.userData.bubble);
    g.userData.bubble = setTimeout(() => {
      g.userData.label.material.map = nameSprite(name, '#7fd7ff');
      g.userData.label.scale.set(1.6, 0.4, 1);
    }, 5000);
  }
}

function myEmote(kind) {
  if (socket?.readyState === 1) socket.send(JSON.stringify({ t: 'emote', kind }));
  player.emote = kind; player.emoteT = 1.6;
  toast(kind);
}
document.querySelectorAll('[data-emote]').forEach((b) => { b.onclick = () => myEmote(b.dataset.emote); });
document.addEventListener('click', (e) => {
  if (settings.sound && e.target.closest('button')) click();
}, { passive: true });
addEventListener('keydown', (e) => {
  if (!state.playing || e.repeat || isTextEntry(e.target)) return;
  const map = { Digit1: 'wave', Digit2: 'dance', Digit3: 'point', Digit4: 'smoke' };
  if (map[e.code]) myEmote(map[e.code]);
});

function connectWS() {
  try {
    socket = new WebSocket(WS_URL());
    socket.onopen = () => socket.send(JSON.stringify({ t: 'hi', id: state.id, name: state.name, color: state.cosmetics.hoodie, x: player.pos.x, z: player.pos.z }));
    socket.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'welcome' && m.history) {
        for (const line of m.history) {
          const l = document.createElement('div');
          const name = document.createElement('b');
          name.textContent = line.name;
          l.append(name, ' ' + line.text);
          chatLog.appendChild(l);
        }
        while (chatLog.children.length > 7) chatLog.firstChild.remove();
      } else if (m.t === 'leave') {
        removePeer(m.id);
      } else if (m.t === 'blocks') {
        for (const b of m.puts || []) addRemoteBlock(b, m.id === state.id);
        for (const d of m.dels || []) dropRemoteBlock(d.x, d.y, d.z);
      } else if (m.t === 'emote') {
        const g2 = peers.get(m.id);
        if (g2) { g2.userData.emote = m.kind; g2.userData.emoteT = 1.6; }
      } else if (m.t === 'peers') {
        document.getElementById('online').textContent = m.n;
        const ids = new Set();
        for (const p of m.people) { if (p.id === state.id) continue; ids.add(p.id); addPeer(p); }
        for (const id of [...peers.keys()]) if (!ids.has(id)) removePeer(id);
      } else if (m.t === 'chat') {
        const line = document.createElement('div');
        const name = document.createElement('b');
        name.textContent = m.name;
        line.append(name, ' ' + m.text);
        chatLog.appendChild(line);
        while (chatLog.children.length > 7) chatLog.firstChild.remove();
        peerSay(m.name, m.text);
      }
    };
    socket.onclose = () => setTimeout(connectWS, 4000);
  } catch {}
}
setInterval(() => {
  if (socket?.readyState === 1) socket.send(JSON.stringify({ t: 'pos', x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw }));
}, 90);

addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && state.playing && !e.repeat && !isTextEntry(e.target) &&
      !(e.target instanceof Element && e.target.closest('button, a'))) {
    e.preventDefault();
    keys.clear();
    chatInput.classList.remove('hidden');
    chatInput.focus();
  }
});
function closeChat(send) {
  const text = chatInput.value.trim();
  if (send && text && socket?.readyState === 1) socket.send(JSON.stringify({ t: 'chat', text }));
  chatInput.value = '';
  chatInput.classList.add('hidden');
  chatInput.blur();
}
chatInput.addEventListener('keydown', (e) => {
  if (e.code !== 'Enter' && e.code !== 'Escape') return;
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat) closeChat(e.code === 'Enter');
});

async function toggleFriend(slug) {
  const on = !state.friends.includes(slug);
  state.friends = on ? [...state.friends, slug] : state.friends.filter((f) => f !== slug);
  fetch(API('/api/friends'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ player: state.id, friend: slug, on }) }).catch(() => {});
  save();
  if (on) pushAch('crew_up');
  toast(on ? 'friend added' : 'friend removed');
}


/* ============================ SHARE ============================ */
const GAME_URL = () => location.href.split('#')[0];
const SHARE_TEXT = 'SMOKERZ SEKTION: THE UNDERGROUND — enter the sektion, build your world, find your legacy.';

async function copyLink() {
  try { await navigator.clipboard.writeText(GAME_URL()); toast('link copied'); } catch { toast(GAME_URL()); }
}
document.querySelectorAll('[data-share]').forEach((b) => {
  b.onclick = async () => {
    const kind = b.dataset.share;
    const url = encodeURIComponent(GAME_URL());
    const text = encodeURIComponent(SHARE_TEXT);
    if (kind === 'discord') { await copyLink(); window.open('https://discord.com/app', '_blank', 'noopener'); }
    else if (kind === 'facebook') window.open(`https://www.facebook.com/sharer/sharer.php?u=${url}`, '_blank', 'noopener');
    else if (kind === 'instagram') { await copyLink(); window.open('https://www.instagram.com/', '_blank', 'noopener'); }
    else if (kind === 'sms') location.href = `sms:?&body=${text}%20${url}`;
    else if (kind === 'native' && navigator.share) navigator.share({ title: 'Smokerz Sektion', text: SHARE_TEXT, url: GAME_URL() }).catch(() => {});
  };
});
if (navigator.share) document.getElementById('shareNative')?.classList.remove('hidden');
document.getElementById('closeBoard').onclick = () => document.getElementById('boardPanel').classList.add('hidden');
document.getElementById('btnCard').onclick = () => { document.getElementById('pause').classList.add('hidden'); openPlayerCard(state.id); };
async function openBoard() {
  document.getElementById('pause').classList.add('hidden');
  const panel = document.getElementById('boardPanel');
  const body = document.getElementById('boardBody');
  panel.classList.remove('hidden');
  body.innerHTML = '<p style="font-size:11px;color:var(--dim)">loading…</p>';
  try {
    const rows = await fetch(API('/api/players')).then((r) => r.json());
    const board = await fetch(API('/api/leaderboard')).then((r) => r.json());
    body.innerHTML = board.map((r, i) => `<button class="profrow boardrow" data-name="${r.name}"><span>#${i + 1} ${r.name || 'anon'}</span><b>${r.finds}</b></button>`).join('') || '<p style="font-size:11px">no hunters yet</p>';
    body.querySelectorAll('.boardrow').forEach((btn) => {
      const hit = rows.find((p) => p.name === btn.dataset.name);
      btn.onclick = () => { panel.classList.add('hidden'); if (hit) openPlayerCard(hit.id || hit.name); };
    });
  } catch { body.innerHTML = '<p style="font-size:11px">could not load</p>'; }
}
document.getElementById('lbLink').onclick = openBoard;

/* ============================ COMMUNITY ============================ */
const openUrl = (u) => { if (u) window.open(u, '_blank', 'noopener'); else toast('no link set'); };

function renderPeople() {
  const list = document.getElementById('peopleList');
  if (!list) return;
  list.innerHTML = creatorsDB.map((c) => `<div class="person">
    <div class="av" style="background:${c.color || '#39ff9b'}">${(c.name || '?').slice(0, 1).toUpperCase()}</div>
    <div><b>${c.name}</b><span>${c.role}</span></div>
    ${c.live ? '<span class="live">LIVE</span>' : ''}
    <button data-prof="${c.slug}">open</button></div>`).join('') || '<p class="save">no creators yet</p>';
  const news = document.getElementById('newsList');
  news.innerHTML = (newsDB || []).map((a) => `<div class="news"><b>${a.title}</b>${a.body || ''}</div>`).join('');
}
function openCommunity(mode) {
  document.getElementById('pause').classList.add('hidden');
  document.getElementById('community').classList.remove('hidden');
  document.getElementById('comTitle').textContent = mode === 'streamers' ? 'MEET THE STREAMERS' : 'COMMUNITY BOARD';
  renderPeople();
}
function openProfile(c) {
  document.getElementById('community').classList.add('hidden');
  document.getElementById('profile').classList.remove('hidden');
  document.getElementById('pName').textContent = c.name;
  document.getElementById('pRole').textContent = c.role || 'CREATOR';
  document.getElementById('pBio').textContent = c.bio || '';
  const box = document.getElementById('pLinks');
  box.innerHTML = '';
  if (c.kick) {
    const w = document.createElement('button');
    w.className = 'primary';
    w.textContent = 'WATCH IN GAME';
    w.onclick = () => openStreams(String(c.kick).split('/').pop());
    box.appendChild(w);
  }
  for (const [label, url] of [['KICK PAGE', c.kick], ['DISCORD', c.discord], ['SOCIAL', c.social]]) {
    if (!url) continue;
    const b = document.createElement('button');
    b.className = 'primary';
    b.textContent = label;
    b.onclick = () => openUrl(url);
    box.appendChild(b);
  }
  const fb = document.createElement('button');
  fb.className = 'ghost';
  fb.textContent = state.friends.includes(c.name) ? 'UNFRIEND' : 'ADD FRIEND';
  fb.onclick = () => { toggleFriend(c.name); fb.textContent = state.friends.includes(c.name) ? 'UNFRIEND' : 'ADD FRIEND'; };
  box.appendChild(fb);
  if (!box.children.length) box.innerHTML = '<p class="save">no links set</p>';
}
document.getElementById('ctaDiscord').onclick = () => openUrl(OFFICIAL.discord);
document.getElementById('ctaWatch').onclick = () => openUrl(OFFICIAL.kick);
document.getElementById('ctaPeople').onclick = () => openCommunity('board');
document.getElementById('ctaStreamers').onclick = () => openCommunity('streamers');
document.getElementById('closeCommunity').onclick = () => {
  document.getElementById('community').classList.add('hidden');
  state.playing = true;
};
document.getElementById('closeProfile').onclick = () => {
  document.getElementById('profile').classList.add('hidden');
  state.playing = true;
};
document.addEventListener('click', (e) => {
  const slug = e.target.dataset?.prof;
  if (!slug) return;
  const c = creatorsDB.find((x) => x.slug === slug);
  if (c) openProfile(c);
});

/* ============================ JOURNAL / TRIALS ============================ */
const beacons = document.createElement('div');
beacons.innerHTML = '<div id="beacon" class="hidden"></div><div id="beaconLbl" class="hidden"></div>';
document.body.appendChild(beacons);

/* Daily field survey */
const OUTBREAK_TRACK = 'outbreak-field';
const outbreak = createOutbreak({ scene, heightAt, colliders });
const crewDisplay = createCrewDisplay({ scene, heightAt });
function renderCrewDisplayList() {
  const list = document.getElementById('crewDisplayList');
  list.replaceChildren();
  for (const name of state.crewNames || []) {
    const row = document.createElement('div'), label = document.createElement('span'), remove = document.createElement('button');
    row.className = 'recipe'; label.textContent = name; remove.textContent = 'remove';
    remove.onclick = () => {
      state.crewNames = state.crewNames.filter(n => n !== name);
      crewDisplay.rebuild(state.crewNames); renderCrewDisplayList(); save();
    };
    row.append(label, remove); list.appendChild(row);
  }
}
document.getElementById('pauseCrewDisplay').onclick = () => {
  document.getElementById('pause').classList.add('hidden');
  document.getElementById('crewDisplayPanel').classList.remove('hidden');
  renderCrewDisplayList();
};
document.getElementById('closeCrewDisplay').onclick = () => {
  document.getElementById('crewDisplayPanel').classList.add('hidden');
  document.getElementById('pause').classList.remove('hidden');
};
document.getElementById('addCrewDisplay').onclick = () => {
  const input = document.getElementById('crewDisplayName'), note = document.getElementById('crewDisplayNote');
  const name = input.value.trim(), names = state.crewNames || [];
  if (name.length < 2 || names.length >= 6 || names.some(n => n.toLowerCase() === name.toLowerCase())) {
    note.textContent = 'Enter a unique name, with up to six displays.'; return;
  }
  state.crewNames = [...names, name]; input.value = ''; note.textContent = 'Display added.';
  crewDisplay.rebuild(state.crewNames); renderCrewDisplayList(); save();
};
let sceneIntro = null;
function startFieldIntro() {
  sceneIntro = { start: performance.now(), origin: player.pos.clone() };
  rig.visible = true;
  state.playing = false; keys.clear();
  document.getElementById('fieldIntro').classList.remove('hidden');
}
function endFieldIntro() {
  sceneIntro = null;
  document.getElementById('fieldIntro').classList.add('hidden');
  state.playing = true;
}
document.getElementById('skipFieldIntro').onclick = endFieldIntro;
function updateFieldIntro() {
  if (!sceneIntro) return;
  const elapsed = (performance.now() - sceneIntro.start) / 1000;
  if (elapsed > 3.5) { endFieldIntro(); return; }
  const a = -0.9 + elapsed * 0.48, p = sceneIntro.origin;
  camera.position.set(p.x + Math.sin(a) * 4.2, p.y + 1.9 + elapsed * 0.12, p.z + Math.cos(a) * 4.2);
  camera.lookAt(p.x, p.y + 1.1, p.z);
}
function syncOutbreak() {
  const p = state.missions.outbreak;
  const count = p?.scanned?.length || 0;
  document.getElementById('outbreakProgress').textContent = p?.complete ? 'complete' :
    p?.started ? count + '/3 scanned' : 'field assignment';
  const b = document.getElementById('outbreakStart');
  b.disabled = Boolean(p?.complete);
  b.textContent = p?.complete ? 'complete' : p?.started ? 'track' : 'start mission';
}
document.getElementById('outbreakStart').onclick = () => {
  const first = !state.missions.outbreak?.started;
  if (first) state.missions.outbreak = { started: true, scanned: [], complete: false };
  if (state.missions.outbreak.complete) return;
  prog.active = OUTBREAK_TRACK;
  const t = outbreak.target(state.missions.outbreak);
  if (t) setWaypoint(t.x, t.z);
  document.getElementById('journal').classList.add('hidden'); state.playing = true;
  if (first && !matchMedia('(prefers-reduced-motion: reduce)').matches) startFieldIntro();
  save();
};
function interactOutbreak() {
  const p = state.missions.outbreak;
  if (!p?.started || p.complete || state.inCar) return false;
  const actor = outbreak.nearby(p, player.pos);
  if (actor) {
    p.scanned.push(actor.id); blip('rare');
    toast('Infected scanned · ' + p.scanned.length + '/3');
    const t = outbreak.target(p);
    if (t && prog.active === OUTBREAK_TRACK) setWaypoint(t.x, t.z);
    save(); return true;
  }
  if (p.scanned.length >= 3 && Math.hypot(player.pos.x, player.pos.z + 19) < 4) {
    p.complete = true; state.buds += 180; addXp(prog, 200, levelUp);
    if (prog.active === OUTBREAK_TRACK) prog.active = null;
    clearWaypoint(); action('mission'); toast('Field report delivered · +180 buds +200 XP');
    syncHud(); save(); return true;
  }
  return false;
}
const SURVEY_TRACK = 'district-survey';
const SURVEY_DISTRICTS = ['docks', 'bazaar', 'green', 'arena'];
const surveyMarker = new THREE.Group();
const surveyRing = new THREE.Mesh(new THREE.RingGeometry(1.6, 1.85, 36),
  new THREE.MeshBasicMaterial({ color: '#7fd7ff', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
surveyRing.rotation.x = -Math.PI / 2;
surveyMarker.add(surveyRing);
const surveyBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.5, 6, 12, 1, true),
  new THREE.MeshBasicMaterial({ color: '#7fd7ff', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
surveyBeam.position.y = 3;
surveyMarker.add(surveyBeam);
const surveyGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.3),
  new THREE.MeshStandardMaterial({ color: '#7fd7ff', emissive: '#408bb3', emissiveIntensity: 1.2 }));
surveyMarker.add(surveyGem);
surveyMarker.visible = false;
scene.add(surveyMarker);
let surveyRouteDay = -1, surveyRoute = [];

function currentSurvey() {
  const day = Math.floor(Date.now() / 86400000);
  const district = D(SURVEY_DISTRICTS[day % SURVEY_DISTRICTS.length]);
  if (!state.missions.survey || state.missions.survey.day !== day) {
    state.missions.survey = { day, step: 0 };
  }
  if (surveyRouteDay !== day) {
    const candidates = items.filter((item) => item.userData.district === district.id);
    surveyRoute = [];
    if (candidates.length) surveyRoute.push(candidates[day % candidates.length]);
    while (surveyRoute.length < 3 && surveyRoute.length < candidates.length) {
      let best = null, distance = -1;
      for (const item of candidates) {
        if (surveyRoute.includes(item)) continue;
        const d = Math.min(...surveyRoute.map((p) => (p.position.x - item.position.x) ** 2 + (p.position.z - item.position.z) ** 2));
        if (d > distance) { best = item; distance = d; }
      }
      if (!best) break;
      surveyRoute.push(best);
    }
    surveyRouteDay = day;
  }
  return { district, progress: state.missions.survey, route: surveyRoute };
}

function syncSurvey() {
  const { district, progress, route } = currentSurvey();
  const done = progress.step >= route.length;
  document.getElementById('surveyTitle').textContent = district.name + ' field survey';
  document.getElementById('surveyDesc').textContent = 'Visit the three survey beacons in order. Reward · 75 buds + 80 XP.';
  document.getElementById('surveyProgress').textContent = done ? 'complete today' : `${progress.step}/${route.length} checkpoints`;
  const button = document.getElementById('surveyTrack');
  button.textContent = done ? 'complete' : prog.active === SURVEY_TRACK ? 'stop' : 'track';
  button.disabled = done || !route.length;
}
document.getElementById('surveyTrack').onclick = () => {
  const { progress, route } = currentSurvey();
  if (progress.step >= route.length) return;
  cancelTrial();
  prog.active = prog.active === SURVEY_TRACK ? null : SURVEY_TRACK;
  syncJournal(); save();
  if (prog.active === SURVEY_TRACK) {
    document.getElementById('journal').classList.add('hidden'); state.playing = true;
  }
};

function updateSurvey() {
  if (prog.active !== SURVEY_TRACK || inside) return;
  const { district, progress, route } = currentSurvey();
  const target = route[progress.step];
  if (!target) { prog.active = null; return; }
  const x = target.position.x, z = target.position.z, y = target.userData.ground;
  surveyMarker.visible = true;
  surveyMarker.position.set(x, y + 0.12, z);
  surveyGem.position.y = 3.6 + Math.sin(performance.now() * 0.003) * 0.25;
  surveyGem.rotation.y = performance.now() * 0.0015;
  surveyRing.scale.setScalar(1 + Math.sin(performance.now() * 0.003) * 0.08);
  pointBeacon(new THREE.Vector3(x, y + 2, z), `SURVEY ${progress.step + 1}/${route.length}`);
  if (Math.hypot(player.pos.x - x, player.pos.z - z) > 3) return;
  progress.step++;
  if (progress.step >= route.length) {
    state.buds += 75;
    addXp(prog, 80, levelUp);
    bumpMissions('survey', 1);
    prog.active = null;
    surveyMarker.visible = false;
    toast(`${district.name} survey complete · +75 buds +80 XP`, 4500);
    blip('epic'); syncHud();
  } else {
    surveyMarker.visible = false;
    toast(`Survey checkpoint ${progress.step}/${route.length} · next beacon marked`);
    blip('rare');
  }
  syncJournal(); save();
}

function syncJournal() {
  const lvlEl = document.getElementById('lvl');
  if (lvlEl) {
    lvlEl.textContent = prog.level;
    const need = xpFor(prog.level);
    document.getElementById('xpTxt').textContent = `${prog.xp}/${need}`;
    document.querySelector('#xpBar i').style.width = `${clamp((prog.xp / need) * 100, 0, 100)}%`;
  }
  const list = document.getElementById('jList');
  if (!list || document.getElementById('journal').classList.contains('hidden')) return;
  syncSurvey();
  syncOutbreak();
  list.innerHTML = '';
  for (const m of MISSIONS) {
    const done = prog.done[m.id];
    const got = Math.min(prog.progress[m.id] || 0, m.need);
    const row = document.createElement('div');
    row.className = 'mis' + (done ? ' done' : '');
    row.innerHTML = `<div><b>${m.cat}</b>${m.title}<span style="color:var(--dim);font-size:10px;display:block">${m.desc} · +${m.buds} buds +${m.xp} xp</span></div>
      <div style="display:flex;gap:8px;align-items:center"><div class="bar"><i style="width:${(got / m.need) * 100}%"></i></div><span style="font-size:10px;color:var(--dim)">${got}/${m.need}</span></div>`;
    const b = document.createElement('button');
    b.textContent = done ? 'done' : prog.active === m.id ? 'tracking' : 'track';
    if (!done) b.onclick = () => {
      cancelTrial();
      prog.active = m.id;
      if (m.type === 'trial') {
        startTrial(m.id);
        document.getElementById('journal').classList.add('hidden'); state.playing = true;
      }
      syncJournal(); save();
    };
    row.appendChild(b);
    list.appendChild(row);
  }
  const s = prog.stats;
  document.getElementById('jStats').innerHTML = `
    <div class="invrow"><span>level</span><b>${prog.level}</b></div>
    <div class="invrow"><span>finds</span><b>${s.finds}</b></div>
    <div class="invrow"><span>rare+ found</span><b>${s.byRarity.rare + s.byRarity.epic + s.byRarity.legendary + s.byRarity.mythic}</b></div>
    <div class="invrow"><span>walked m</span><b>${Math.round(s.dist)}</b></div>
    <div class="invrow"><span>driven m</span><b>${Math.round(s.driven)}</b></div>
    <div class="invrow"><span>blocks placed</span><b>${s.blocks}</b></div>
    <div class="invrow"><span>achievements</span><b>${Object.keys(prog.ach).length}/${ACHIEVEMENT_COUNT}</b></div>`;
  document.getElementById('jTrack').textContent = prog.active === SURVEY_TRACK ? 'tracking: daily field survey'
    : prog.active ? `tracking: ${missionById(prog.active)?.title || 'mission'}` : 'no mission tracked';
}

const TRIALS = {
  race1: { name: 'Sektion circuit', limit: 95, cps: [[120, 0], [147, 147], [0, 208], [-147, 147], [-208, 0], [-147, -147], [0, -208], [147, -147]] },
  race2: { name: 'Greenlands trail', limit: 70, cps: [[178, 60], [210, 100], [178, 116], [146, 140], [178, 172]] },
};
let trial = null;

function cancelTrial() {
  if (!trial) return;
  for (const mesh of trial.meshes) {
    scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose();
  }
  document.getElementById('trial')?.remove();
  trial = null;
}
function startTrial(id) {
  const t = TRIALS[id];
  if (!t) return;
  cancelTrial();
  trial = { id, i: 0, elapsed: 0, t, meshes: [] };
  for (const [x, z] of t.cps) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.16, 8, 20), new THREE.MeshStandardMaterial({ color: '#e8b53c', emissive: '#e8b53c', emissiveIntensity: 1.2 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, heightAt(x, z) + 2, z);
    scene.add(ring);
    trial.meshes.push(ring);
  }
  trial.meshes[0].material.color.set('#39ff9b');
  trial.meshes[0].material.emissive.set('#39ff9b');
  toast(`${t.name} · reach the rings · limit ${t.limit}s`);
  const el = document.createElement('div');
  el.id = 'trial';
  document.body.appendChild(el);
}
function updateTrial(dt) {
  if (!trial) {
    document.getElementById('beacon').classList.add('hidden');
    document.getElementById('beaconLbl').classList.add('hidden');
    return;
  }
  const el = document.getElementById('trial');
  trial.elapsed += dt;
  const secs = trial.elapsed;
  if (secs > trial.t.limit) {
    el.textContent = `FAILED · ${secs.toFixed(1)}s over ${trial.t.limit}s · press track to retry`;
    prog.active = null;
    for (const m of trial.meshes) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    trial = null;
    setTimeout(() => el.remove(), 4000);
    return;
  }
  el.textContent = `${trial.t.name} · ${trial.i}/${trial.t.cps.length} · ${(trial.t.limit - secs).toFixed(1)}s left`;
  const cp = trial.t.cps[trial.i];
  const r = trial.meshes[trial.i];
  pointBeacon(r.position, `CHECKPOINT ${trial.i + 1}`);
  if (player.pos.distanceTo(r.position) < 4) {
    scene.remove(r);
    trial.i++;
    blip('rare');
    if (trial.i >= trial.t.cps.length) {
      el.textContent = `FINISHED · ${secs.toFixed(1)}s`;
      if (secs <= trial.t.limit) completeMission(missionById(trial.id));
      setTimeout(() => el.remove(), 3500);
      prog.active = null;
      for (const m of trial.meshes) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
      trial = null;
    } else {
      trial.meshes[trial.i].material.color.set('#39ff9b');
      trial.meshes[trial.i].material.emissive.set('#39ff9b');
    }
  }
}

function pointBeacon(pos, label) {
  const v = pos.clone().project(camera);
  const on = v.z < 1 && Math.abs(v.x) < 1.4 && Math.abs(v.y) < 1.4;
  const b = document.getElementById('beacon');
  const l = document.getElementById('beaconLbl');
  b.classList.toggle('hidden', !on);
  l.classList.toggle('hidden', !on);
  if (!on) return;
  b.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
  b.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
  l.style.left = b.style.left;
  l.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight + 22}px`;
  l.textContent = label;
}

function objectiveFor(mission) {
  if (!mission) return null;
  if (mission.type === 'story') {
    const beat = story.beat();
    return beat ? { pos: new THREE.Vector3(beat.x, heightAt(beat.x, beat.z) + 2, beat.z), label: 'SUPPLY RUN' } : null;
  }
  if (mission.type === 'warehouse') {
    const door = world.doors.filter((d) => d.kind === 'warehouse' && !state.missions['wh_' + d.name])
      .sort((a, b) => Math.hypot(a.x - player.pos.x, a.z - player.pos.z) - Math.hypot(b.x - player.pos.x, b.z - player.pos.z))[0];
    return door ? { pos: new THREE.Vector3(door.x, heightAt(door.x, door.z) + 2, door.z), label: door.name } : null;
  }
  if (mission.type === 'type') {
    const target = items.filter((i) => !i.userData.taken && mission.types.includes(i.userData.typeId))
      .sort((a, b) => a.position.distanceTo(player.pos) - b.position.distanceTo(player.pos))[0];
    return target ? { pos: target.position, label: target.userData.name } : null;
  }
  if (mission.type === 'vault') return { pos: new THREE.Vector3(D('tunnels').x + 6, 0, D('tunnels').z - 8), label: 'THE VAULT' };
  if (mission.type === 'lever') return { pos: new THREE.Vector3(D('tunnels').x - 34, 0, D('tunnels').z - 20), label: 'LEVERS' };
  if (mission.type === 'districts') return { pos: new THREE.Vector3(D('creator').x, 0, D('creator').z), label: 'CREATOR ROW' };
  if (mission.type === 'build' || mission.type === 'variety') return { pos: new THREE.Vector3(D('estates').x, 0, D('estates').z), label: 'YOUR LOT' };
  return null;
}

document.getElementById('btnJournal').onclick = () => {
  document.getElementById('pause').classList.add('hidden');
  document.getElementById('journal').classList.remove('hidden');
  state.playing = false; keys.clear();
  syncJournal();
};
document.getElementById('closeJournal').onclick = () => {
  document.getElementById('journal').classList.add('hidden');
  state.playing = true;
};
const ACHIEVEMENT_COUNT = 10;


/* ============================ STREAMS ============================ */
const streamPanel = document.getElementById('streamPanel');
const streamFrame = document.getElementById('streamFrame');
const streamList = document.getElementById('streamList');
const streamTitle = document.getElementById('streamTitle');

async function openStreams(slug) {
  streamPanel.classList.remove('hidden');
  state.playing = false;
  streamList.innerHTML = '';
  const roster = creatorsDB.length ? creatorsDB : [{ slug: 'traystrees50', name: 'Traystrees50', kick: 'traystrees50' }];
  for (const c of roster) {
    const handle = (c.kick || c.slug || '').split('/').pop();
    if (!handle) continue;
    const row = document.createElement('button');
    row.className = 'streamRow';
    row.innerHTML = `<b>${c.name || handle}</b><span class="dot"></span>`;
    row.onclick = () => loadStream(handle, c.name);
    streamList.appendChild(row);
    fetch(API(`/api/kick/${handle}`)).then((r) => r.json()).then((d) => {
      if (d.live) row.classList.add('live');
      else row.classList.add('off');
      row.querySelector('.dot').textContent = d.live ? `LIVE · ${d.viewers}` : 'offline';
    }).catch(() => {});
  }
  const first = slug || (roster[0] && (roster[0].kick || roster[0].slug)) || 'traystrees50';
  loadStream(String(first).split('/').pop(), roster[0]?.name);
}

function loadStream(handle, name) {
  streamTitle.textContent = `${name || handle} · kick.com/${handle}`;
  streamFrame.src = `https://player.kick.com/${handle}?autoplay=true&muted=false`;
  [...streamList.children].forEach((b) => b.classList.toggle('active', b.textContent.startsWith(name || handle)));
}

document.getElementById('closeStream').onclick = () => {
  streamPanel.classList.add('hidden');
  streamFrame.src = 'about:blank';
  state.playing = true;
};
document.getElementById('openStreams').onclick = () => openStreams();
document.getElementById('pauseStreams').onclick = () => { document.getElementById('pause').classList.add('hidden'); openStreams(); };
window.__openStreams = openStreams;
document.getElementById('pauseRadio').onclick = () => {
  document.getElementById('pause').classList.add('hidden');
  document.getElementById('radioPanel').classList.remove('hidden');
};
document.getElementById('closeRadio').onclick = () => {
  document.getElementById('radioPanel').classList.add('hidden');
  document.getElementById('pause').classList.remove('hidden');
};


/* ============================ MINIMAP ============================ */
const mini = document.getElementById('mini');
const mctx = mini.getContext('2d');
let miniOn = localStorage.getItem('sz-mini') !== '0';
const miniBlocks = [];
let miniatureTick = 0;
for (const c of colliders) {
  const p = c.mesh && c.mesh.position;
  if (!p || (c.h || 0) < 4) continue;
  miniBlocks.push({ x: p.x, z: p.z, w: c.w, d: c.d });
}

let waypoint = null;
const want2 = (p) => Math.atan2(waypoint.x - p.x, waypoint.z - p.z) - camYaw;
const wpBar = document.getElementById('wpBar');
const wpDist = document.getElementById('wpDist');
const wpArrow = document.getElementById('wpArrow');
function setWaypoint(x, z) { waypoint = { x, z }; wpBar.classList.remove('hidden'); }
function clearWaypoint() { waypoint = null; wpBar.classList.add('hidden'); }
document.getElementById('wpClear').onclick = (e) => { e.stopPropagation(); clearWaypoint(); };
document.getElementById('mini').addEventListener('click', (e) => {
  if (!state.playing || inside) return;
  const r = e.currentTarget.getBoundingClientRect();
  const span = 130;
  const cx = player.pos.x + ((e.clientX - r.left) / r.width - 0.5) * span;
  const cz = player.pos.z + ((e.clientY - r.top) / r.height - 0.5) * span;
  setWaypoint(cx, cz);
  buzz(14);
});

function drawMini() {
  if (!miniOn) return;
  const W = mini.width, H = mini.height;
  const span = 130;
  const ox = player.pos.x, oz = player.pos.z;
  const px = (x) => ((x - ox) / span + 0.5) * W;
  const pz = (z) => ((z - oz) / span + 0.5) * H;
  mctx.fillStyle = 'rgba(8,11,13,.9)';
  mctx.fillRect(0, 0, W, H);
  // roads: the avenue grid the world is built on
  mctx.strokeStyle = '#2b3238';
  mctx.lineWidth = Math.max(4, (7 / span) * W);
  mctx.beginPath();
  mctx.moveTo(px(0), 0); mctx.lineTo(px(0), H);
  mctx.moveTo(0, pz(0)); mctx.lineTo(W, pz(0));
  mctx.stroke();
  // buildings as blocks (pre-filtered once)
  mctx.fillStyle = '#1c2328';
  for (const c of miniBlocks) {
    const x = px(c.x), z = pz(c.z);
    if (x < -20 || z < -20 || x > W + 20 || z > H + 20) continue;
    mctx.fillRect(x - (c.w / span) * W / 2, z - (c.d / span) * H / 2, Math.max(2, (c.w / span) * W), Math.max(2, (c.d / span) * H));
  }
  for (const d of DISTRICTS) {
    const x = px(d.x), z = pz(d.z);
    if (x < -40 || z < -40 || x > W + 40 || z > H + 40) continue;
    mctx.strokeStyle = d.accent + '66';
    mctx.beginPath(); mctx.arc(x, z, (d.r / span) * W, 0, Math.PI * 2); mctx.stroke();
  }
  if (waypoint) {
    const wx = px(waypoint.x), wz = pz(waypoint.z);
    mctx.fillStyle = '#ffd54a';
    mctx.beginPath(); mctx.arc(wx, wz, 4, 0, Math.PI * 2); mctx.fill();
    mctx.strokeStyle = '#ffd54a'; mctx.lineWidth = 1.5;
    mctx.beginPath(); mctx.arc(wx, wz, 8, 0, Math.PI * 2); mctx.stroke();
  }
  for (const it of items) {
    if (it.userData.taken) continue;
    const x = px(it.position.x), z = pz(it.position.z);
    if (x < 0 || z < 0 || x > W || z > H) continue;
    mctx.fillStyle = RARITY[it.userData.rarity].color;
    mctx.globalAlpha = 0.85; mctx.fillRect(x - 1.5, z - 1.5, 3, 3); mctx.globalAlpha = 1;
  }
  for (const n of npcSys.npcs) {
    const x = px(n.mesh.position.x), z = pz(n.mesh.position.z);
    mctx.fillStyle = '#e8b53c'; mctx.beginPath(); mctx.arc(x, z, 2.6, 0, Math.PI * 2); mctx.fill();
  }
  mctx.strokeStyle = '#fff'; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.moveTo(W / 2, H / 2 - 5); mctx.lineTo(W / 2 + 4, H / 2 + 4); mctx.lineTo(W / 2 - 4, H / 2 + 4); mctx.closePath(); mctx.stroke();
  mctx.fillStyle = '#8f9a93'; mctx.font = '9px ui-monospace,monospace'; mctx.textAlign = 'left';
  mctx.fillText('N', 4, 11);
}

document.getElementById('btnMini').onclick = () => {
  miniOn = !miniOn;
  localStorage.setItem('sz-mini', miniOn ? '1' : '0');
  mini.classList.toggle('hidden', !miniOn);
};

/* ============================ TUTORIAL ============================ */
const TUT = [
  'Left stick / WASD move · push stick fully or hold RUN to sprint · drag right side to look.',
  '🎰 CASINO is west of spawn — gold chip up top points the way. Tap it, follow the arrow, press USE at the door.',
  'Drag the mouse (or right side of the screen) to swing the camera. V cycles camera modes.',
  'Walk up to a glowing collectible and press E (or the E button) to take it.',
  'B opens build mode, C opens crafting. Everything you place, find or buy saves automatically.'
];
let tutStep = 0;
function showTut() {
  const progress = document.querySelector('#tut [role="progressbar"]');
  const next = document.getElementById('tutNext');
  document.getElementById('tutStep').textContent = `FIELD GUIDE · ${tutStep + 1} / ${TUT.length}`;
  document.getElementById('tutText').textContent = TUT[tutStep];
  document.getElementById('tutBack').disabled = tutStep === 0;
  next.textContent = tutStep === TUT.length - 1 ? 'ENTER THE SEKTION' : 'NEXT';
  progress.setAttribute('aria-valuemax', String(TUT.length));
  progress.setAttribute('aria-valuenow', String(tutStep + 1));
  document.getElementById('tutProgressFill').style.width = `${((tutStep + 1) / TUT.length) * 100}%`;
  document.getElementById('tut').classList.remove('hidden');
  state.playing = false;
}
function endTut() {
  localStorage.setItem('sz-tut', '1');
  document.getElementById('tut').classList.add('hidden');
  state.playing = true;
}
document.getElementById('tutNext').onclick = () => {
  tutStep++;
  if (tutStep >= TUT.length) endTut(); else showTut();
};
document.getElementById('tutBack').onclick = () => {
  if (tutStep > 0) { tutStep--; showTut(); }
};
document.getElementById('tutSkip').onclick = () => { tutStep = 0; endTut(); };

/* ============================ BOOK + MAP ============================ */
function openBook() {
  refreshChallenges();
  document.getElementById('pause').classList.add('hidden');
  document.getElementById('bookPanel').classList.remove('hidden');
  const grid = document.getElementById('bookGrid');
  grid.innerHTML = '';
  for (const t of TYPES) {
    const total = items.filter((i) => i.userData.typeId === t.id).length;
    const got = huntProgress.book[t.id] || 0;
    const el = document.createElement('div');
    el.className = 'bk';
    el.style.borderColor = got >= total && total ? RARITY[t.rarity].color : '';
    el.innerHTML = `<b style="color:${RARITY[t.rarity].color}">${RARITY[t.rarity].label}</b>${t.name}<span>${got} / ${total}${got >= total && total ? ' · COMPLETE' : ''}</span><span style="display:block;opacity:.6">${got ? t.hint : '???'}</span>`;
    grid.appendChild(el);
  }
  const c = document.getElementById('chalLine');
  c.textContent = `daily · ${challenges.daily.text} (${challenges.daily.got}/${challenges.daily.need}) +${challenges.daily.reward} · weekly · ${challenges.weekly.text} (${challenges.weekly.got}/${challenges.weekly.need}) +${challenges.weekly.reward}`;
  drawMap();
}
function drawMap() {
  const cv = document.getElementById('huntMap');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  ctx.fillStyle = '#07090b'; ctx.fillRect(0, 0, W, H);
  const toPx = (x, z) => [(x / (HALF * 2) + 0.5) * W, (z / (HALF * 2) + 0.5) * H];
  for (const d of DISTRICTS) {
    const [px, py] = toPx(d.x, d.z);
    ctx.strokeStyle = d.accent + '55';
    ctx.beginPath(); ctx.arc(px, py, (d.r / (HALF * 2)) * W, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = d.accent; ctx.font = '8px ui-monospace,monospace'; ctx.textAlign = 'center';
    ctx.fillText(d.name.toUpperCase(), px, py + 3);
  }
  for (const it of items) {
    const [px, py] = toPx(it.position.x, it.position.z);
    if (it.userData.taken) {
      ctx.fillStyle = '#2a3530'; ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
    } else {
      ctx.fillStyle = RARITY[it.userData.rarity].color;
      ctx.globalAlpha = 0.9; ctx.fillRect(px - 2, py - 2, 4, 4); ctx.globalAlpha = 1;
    }
  }
  const [px, py] = toPx(player.pos.x, player.pos.z);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(px, py - 4); ctx.lineTo(px + 3, py + 3); ctx.lineTo(px - 3, py + 3); ctx.closePath(); ctx.stroke();
  document.getElementById('bookNote').textContent = `${huntProgress.found.length} found · dim squares are taken, lit squares are still out there`;
}
document.getElementById('btnBook').onclick = openBook;
document.getElementById('closeBook').onclick = () => {
  document.getElementById('bookPanel').classList.add('hidden');
  state.playing = true;
};

/* ============================ MISSIONS ============================ */
const STEPS = [
  { key: 'hq', text: 'find the HQ (north)', done: () => player.pos.distanceTo(new THREE.Vector3(HQ.x, 0, HQ.z)) < 14 },
  { key: 'find', text: 'collect 5 eggs', done: () => huntProgress.book.egg >= 5 },
  { key: 'deliver', text: 'bring 3 seeds to the HQ', done: () => state.missions.deliver === 'done' },
  { key: 'drive', text: 'drive a ride 200m', done: () => (state.missions.driven || 0) > 200 },
  { key: 'build', text: 'place 6 blocks', done: () => state.blocks.length >= 6 },
  { key: 'tour', text: 'visit all nine districts', done: () => Object.keys(state.missions.visited || {}).length >= DISTRICTS.length },
];
function checkMissions() {
  const step = STEPS.find((s) => !state.missions[s.key]);
  if (!step) return;
  if (step.done()) {
    state.missions[step.key] = true;
    state.buds += 40;
    toast(`mission done: ${step.text} · +40 buds`);
    syncHud(); save();
  }
}
function syncHud() {
  const budsEl = document.getElementById('buds');
  if (budsEl.textContent !== String(state.buds)) {
    budsEl.textContent = state.buds;
    budsEl.classList.remove('pop'); void budsEl.offsetWidth; budsEl.classList.add('pop');
  }
  document.getElementById('finds').textContent = huntProgress.found.length;
  document.getElementById('findTotal').textContent = items.length;
  const cw = document.getElementById('comboWrap');
  if (cw) {
    cw.classList.toggle('hidden', combo.n < 2);
    document.getElementById('combo').textContent = 'x' + combo.n;
  }
  const step = STEPS.find((s) => !state.missions[s.key]);
  const idx = step ? STEPS.indexOf(step) + 1 : STEPS.length;
  document.getElementById('missionStep').textContent = `${idx}/${STEPS.length}`;
  document.getElementById('missionText').textContent = step ? step.text : 'all missions cleared';
}

/* ============================ SAVE ============================ */
let saveTimer = null;
function payload() {
  return {
    id: state.id, name: state.name, x: player.pos.x, y: player.pos.y, z: player.pos.z,
    buds: state.buds, prog, cosmetics: state.cosmetics, cosmeticOwned: state.cosmeticOwned || [], crewNames: state.crewNames || [], friends: state.friends || [], garage: state.garage || [], book: huntProgress.book, challenges, lots: state.lots, collected: state.collected,
    inventory: state.inventory, missions: state.missions, blocks: state.blocks,
  };
}
function save() {
  const data = payload();
  try { localStorage.setItem('sz-save', JSON.stringify(data)); } catch {}
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (Auth.auth.mode === 'cloud' || Auth.auth.mode === 'device') {
      Auth.storeAccountSave(data).catch(() => {});
    }
    if (Auth.auth.mode !== 'device') {
      fetch(API('/api/save'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(Auth.auth.token ? { authorization: `Bearer ${Auth.auth.token}` } : {}) },
        body: JSON.stringify(data),
      }).catch(() => {});
    }
  }, 900);
}

/* ============================ GHOSTS ============================ */
const ghosts = new Map();
async function pollPlayers() {
  try {
    const rows = await fetch(API('/api/players')).then((r) => r.json());
    for (const r of rows) {
      if (r.name === state.name) continue;
      let g = ghosts.get(r.name);
      if (!g) {
        g = new THREE.Group();
        const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.6, 3, 8), new THREE.MeshStandardMaterial({ color: r.cosmetics?.color || '#7fd7ff', transparent: true, opacity: 0.55 }));
        b.position.y = 1; g.add(b);
        const tag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.34), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35 }));
        tag.position.y = 2.1; g.add(tag);
        g.userData.tag = r.name;
        scene.add(g);
        ghosts.set(r.name, g);
      }
      g.position.set(r.x, r.y, r.z);
    }
  } catch {}
}

/* ============================ LOOP ============================ */
const clock = new THREE.Clock();
let lightCheck = 0;
const lightPosition = new THREE.Vector3();
function updateLocalLights() {
  const lights = [];
  scene.traverse(object => {
    if (!object.isPointLight && !object.isSpotLight) return;
    for (let p = object.parent; p; p = p.parent) if (!p.visible) { object.visible = false; return; }
    object.getWorldPosition(lightPosition);
    lights.push({ object, distance: lightPosition.distanceToSquared(camera.position) });
  });
  lights.sort((a, b) => a.distance - b.distance);
  let points = 0, spots = 0;
  for (const { object } of lights) {
    object.visible = object.isPointLight ? points++ < 4 : spots++ < 2;
  }
}
function animate() {
  requestAnimationFrame(animate);
  if (!state.playing || document.hidden) engine(false);
  const frameDt = clock.getDelta();
  const dt = Math.min(frameDt, 0.05);
  lightCheck -= dt;
  if (lightCheck <= 0) { updateLocalLights(); lightCheck = 1; }
  surveyMarker.visible = false;
  outbreak.update(state.playing ? dt : 0, state.missions.outbreak, player.pos, Boolean(inside));
  crewDisplay.update(performance.now() / 1000, player.pos);

  if (state.playing) {
    updateTraffic(dt);
    updatePlayer(dt);
    if (state.buildMode) refreshGhost();
    const dd = districtAt(player.pos.x, player.pos.z);
    if (dd && !inside) {
      state.missions.visited = state.missions.visited || {};
      if (!state.missions.visited[dd.id]) { state.missions.visited[dd.id] = 1; bumpMissions('districts', dd.id); checkAch(); }
    }
    if (state.inCar) {
      const add = Math.abs(state.inCar.speed) * dt * 3.6;
      state.missions.driven = (state.missions.driven || 0) + add;
      prog.stats.driven += add;
      bumpMissions('dist', add);
    } else prog.stats.dist += Math.hypot(player.vel.x, player.vel.z) * dt;
    checkMissions();
    updateTrial(dt);
    if (!trial && prog.active && prog.active !== SURVEY_TRACK && prog.active !== OUTBREAK_TRACK) {
      const obj = objectiveFor(missionById(prog.active));
      if (obj) pointBeacon(obj.pos, obj.label);
    }
    if (!trial && prog.active === SURVEY_TRACK) updateSurvey();
    if (!trial && prog.active === OUTBREAK_TRACK) {
      const t = outbreak.target(state.missions.outbreak);
      if (t) pointBeacon(new THREE.Vector3(t.x, heightAt(t.x, t.z) + 2, t.z), t.label);
    }
  }

  let ringCount = 0;
  for (const it of items) {
    if (it.userData.taken) {
      if (it.userData.pop !== undefined && it.userData.pop < 1) {
        it.userData.pop += dt * 3;
        it.scale.copy(it.userData.baseScale).multiplyScalar(1 + it.userData.pop * 1.4);
        it.rotation.y += dt * 9;
        if (it.userData.pop >= 1) scene.remove(it);
      }
      continue;
    }
    if (it.position.distanceToSquared(player.pos) > 3600) continue;
    it.rotation.y += dt * 1.6;
    const pulse = 1 + Math.sin(performance.now() * 0.004 + it.position.x * 2) * 0.07;
    it.scale.copy(it.userData.baseScale).multiplyScalar(pulse);
    it.position.y = it.userData.base + Math.sin(performance.now() * 0.0022 + it.position.x) * 0.16;
    if (ringCount >= itemRings.instanceMatrix.count) continue;
    ringTransform.position.set(it.position.x, it.userData.ground + 0.08, it.position.z);
    ringTransform.scale.setScalar(1 + Math.sin(performance.now() * 0.003 + it.position.x) * 0.1);
    ringTransform.updateMatrix();
    itemRings.setMatrixAt(ringCount, ringTransform.matrix);
    itemRings.setColorAt(ringCount, rarityColors[it.userData.rarity]);
    ringCount++;
  }
  itemRings.count = ringCount;
  itemRings.instanceMatrix.needsUpdate = true;
  if (itemRings.instanceColor) itemRings.instanceColor.needsUpdate = true;
  for (const [id, g] of peers) {
    const d = g.position.distanceTo(player.pos);
    if (d > 140) { g.visible = false; continue; }
    g.visible = true;
    g.position.lerp(g.userData.target, clamp(dt * (d > 40 ? 3 : 8), 0, 1));
    if (g.userData.yaw !== undefined) g.rotation.y = g.userData.yaw;
    const em = g.userData.emote;
    if (g.userData.emoteT > 0) {
      g.userData.emoteT -= dt;
      const t = performance.now() * 0.006;
      if (em === 'wave') { g.userData.arms[0].rotation.z = 2.3 + Math.sin(t * 3) * 0.4; g.userData.arms[1].rotation.z = -0.1; }
      else if (em === 'dance') { g.rotation.y += dt * 5; g.userData.arms.forEach((a, i) => { a.rotation.z = Math.sin(t + i) * 1.2; }); }
      else if (em === 'point') { g.userData.arms[1].rotation.x = -1.4; }
      else if (em === 'smoke') { g.userData.arms[0].rotation.x = -1.1; }
      if (g.userData.emoteT <= 0) g.userData.arms.forEach((a) => { a.rotation.set(0, 0, 0); });
    }
    g.position.y = heightAt(g.position.x, g.position.z);
  }

  story.tick(performance.now());
  watchFps(frameDt);
  updateDust(dt);
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    b.userData.life -= dt * 1.4;
    b.userData.v.y -= dt * 7;
    b.position.addScaledVector(b.userData.v, dt);
    b.rotation.x += dt * 7; b.rotation.y += dt * 9;
    b.material.opacity = Math.max(0, b.userData.life);
    if (b.userData.life <= 0) { scene.remove(b); b.geometry.dispose(); b.material.dispose(); bursts.splice(i, 1); }
  }
  if (combo.n >= 2 && performance.now() - combo.at > 20000) combo.n = 0;
  if (state.playing && miniatureTick++ % 3 === 0) drawMini();
  if (state.playing && casinoChip && miniatureTick % 12 === 0) {
    const cd = Math.round(Math.hypot(player.pos.x - CASINO_DOOR.x, player.pos.z - CASINO_DOOR.z));
    casinoChip.textContent = cd < 7 ? '🎰 CASINO · tap USE' : `🎰 CASINO ${cd}m`;
  }
  if (state.playing && waypoint && !stickId && !inside) {
    const dx = waypoint.x - player.pos.x, dz = waypoint.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.6) { clearWaypoint(); buzz(20); }
    else {
      // swing the camera onto the bearing, then feed the stick camera-relative
      const want = Math.atan2(dx, dz);
      const turn = Math.atan2(Math.sin(want - camYaw), Math.cos(want - camYaw));
      camYaw += clamp(turn, -2.4 * dt, 2.4 * dt);
      const wx = dx / d, wz = dz / d;
      const c = Math.cos(camYaw), s = Math.sin(camYaw);
      move.x = wx * c - wz * s;
      move.y = wx * s + wz * c;
      stickSprint = false;
    }
    wpDist.textContent = Math.round(d) + 'm';
    wpArrow.style.transform = `rotate(${((want2(player.pos) * 180) / Math.PI).toFixed(0)}deg)`;
  }
  else if (state.playing && !waypoint && !stickId && !inside) { move.x = 0; move.y = 0; }
  if (state.playing && !inside) {
    const infected = outbreak.nearby(state.missions.outbreak, player.pos);
    const beat = story.nearest(player.pos);
    const talk = beat ? null : npcSys.nearest(player.pos);
    const pick = talk || beat ? null : items.find((i) => !i.userData.taken && i.position.distanceTo(player.pos) < 2.6);
    if (pick && !talk && pick.position.distanceTo(player.pos) < 1.7) { collect(pick); buzz(16); }
    const useKey = coarse ? 'USE' : 'E';
    const nearCasino = Math.hypot(player.pos.x - CASINO_DOOR.x, player.pos.z - CASINO_DOOR.z) < 7;
    let hintHtml = '';
    if (nearCasino) hintHtml = `<b>${useKey}</b> 🎰 enter CASINO`;
    else if (infected) hintHtml = `<b>${useKey}</b> scan infected`;
    else if (state.missions.outbreak?.started && !state.missions.outbreak.complete &&
      state.missions.outbreak.scanned.length >= 3 && Math.hypot(player.pos.x, player.pos.z + 19) < 4)
      hintHtml = `<b>${useKey}</b> deliver field report`;
    else if (beat) hintHtml = `<b>${useKey}</b> ` + beat.text;
    else if (talk) hintHtml = `<b>${useKey}</b> talk to ` + talk.name;
    else if (pick) hintHtml = `<b>${useKey}</b> take ` + pick.userData.name;
    const report = state.missions.outbreak?.started && !state.missions.outbreak.complete &&
      state.missions.outbreak.scanned.length >= 3 && Math.hypot(player.pos.x, player.pos.z + 19) < 4;
    if (hintEl._h !== hintHtml) { hintEl._h = hintHtml; hintEl.innerHTML = hintHtml; }
    hintEl.classList.toggle('hidden', !hintHtml);
  } else hintEl.classList.add('hidden');
  if (state.playing) npcSys.update(dt, player.pos);

  // time of day (sky repainted ~10x/s, not per frame)
  skyState.t = (skyState.t + dt / 480) % 1;
  skyTick += dt;
  if (skyTick > 0.1) { skyTick = 0; paintSky(); }
  if ((miniatureTick & 15) === 0) clockEl.textContent = (() => {
    const mins = Math.floor(skyState.t * 1440);
    const h = String(Math.floor(mins / 60)).padStart(2, '0');
    const m = String(mins % 60).padStart(2, '0');
    return `${h}:${m}`;
  })();

  // weather
  if (skyState.rain > 0.01) {
    const rp = rain.geometry.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      let y = rp.getY(i) - dt * 55;
      if (y < 0) y = 40;
      rp.setY(i, y);
      rp.setX(i, rp.getX(i) + dt * 6);
    }
    rp.needsUpdate = true;
    rain.position.set(camera.position.x, camera.position.y - 8, camera.position.z);
  }
  rain.visible = skyState.rain > 0.01;
  rain.material.opacity = 0.2 + skyState.rain * 0.55;

  // sway vegetation
  const t = performance.now() * 0.0009;
  for (let i = 0; i < trees.length; i++) {
    const tr = trees[i];
    if (Math.abs(tr.position.x - player.pos.x) > 90 || Math.abs(tr.position.z - player.pos.z) > 90) continue;
    tr.rotation.z = Math.sin(t + i) * 0.03 * skyState.wind;
  }

  // resource nodes respawn
  for (const n of nodes) {
    if (n.userData.cool > 0) {
      n.userData.cool -= dt;
      if (n.userData.cool <= 0) n.visible = true;
    }
  }

  // chunk culling
  for (const [key, grp] of world.chunks) {
    const [cx, cz] = key.split(',').map(Number);
    const dist = Math.hypot(cx * CELLS + CELLS / 2 - camera.position.x, cz * CELLS + CELLS / 2 - camera.position.z);
    // Keep cells visible until their far edges disappear into the fog.
    grp.visible = dist < scene.fog.far + CELLS;
  }

  for (const it of items) {
    if (it.userData.taken) { it.visible = false; continue; }
    it.visible = it.position.distanceToSquared(camera.position) < 12100;
  }

  if (window.__smoke) {
    const arr = window.__smoke.geometry.attributes.position;
    for (let i = 0; i < arr.count; i++) {
      let y = arr.getY(i) + dt * 0.45;
      if (y > 11) y = 0.4;
      arr.setY(i, y);
      arr.setX(i, arr.getX(i) + Math.sin(performance.now() * 0.0003 + i) * dt * 0.22);
    }
    arr.needsUpdate = true;
  }
  updateFieldIntro();
  sky.position.set(camera.position.x, 0, camera.position.z);
  const shadowX = Math.round(camera.position.x / 2) * 2;
  const shadowZ = Math.round(camera.position.z / 2) * 2;
  sun.target.position.set(shadowX, 0, shadowZ);
  sun.position.set(shadowX + 45, 80, shadowZ + 30);
  renderer.render(scene, camera);
}
animate();

/* ============================ MENU ============================ */
const COLORS = ['#39ff9b', '#a06bff', '#e8b53c', '#f4f7f2'];
const HATS = [['cap', 'C', 'cap'], ['beanie', 'B', 'beanie'], ['crown', 'K', 'crown'], ['none', 'N', 'no hat']];
const colorBox = document.getElementById('colors');
for (const c of COLORS) {
  const b = document.createElement('div');
  b.className = 'swatch'; b.style.background = c;
  b.onclick = () => { state.cosmetics.hoodie = c; applyCosmetics(); [...colorBox.children].forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
  colorBox.appendChild(b);
}
colorBox.firstChild.classList.add('on');
const hatBox = document.getElementById('hats');
for (const [h, glyph, label] of HATS) {
  const b = document.createElement('div');
  b.className = 'hat'; b.textContent = glyph;
  b.title = label; b.setAttribute('aria-label', label);
  b.onclick = () => {
    state.cosmetics.hat = h === 'none' ? '' : h;
    applyCosmetics();
    [...hatBox.children].forEach((x) => x.classList.remove('on')); b.classList.add('on');
  };
  hatBox.appendChild(b);
}
hatBox.firstChild.classList.add('on');

for (const el of document.querySelectorAll('[data-crew]')) {
  const handle = el.dataset.crew;
  el.style.cursor = 'pointer';
  el.onclick = () => openStreams(handle);
  fetch(API(`/api/kick/${handle}`)).then((r) => r.json()).then((d) => {
    el.classList.add(d.live ? 'live' : 'off');
    el.title = d.live ? 'live now' : 'offline';
  }).catch(() => {});
}


/* ============================ ACCOUNTS UI ============================ */
let authTab = 'signin'; // signin | create | guest | recover
function authSignedIn(session) {
  document.getElementById('authFields').classList.add('hidden');
  document.getElementById('authNote').classList.add('hidden');
  const who = document.getElementById('authWho');
  who.classList.remove('hidden');
  who.textContent = `signed in as ${session.username || Auth.auth.username} · ${session.mode === 'cloud' ? 'cloud save on' : 'save kept on this device'}`;
  document.getElementById('signOut').classList.remove('hidden');
}
function setAuthTab(tab) {
  authTab = tab;
  for (const [id, t] of [['tabSignin', 'signin'], ['tabCreate', 'create'], ['tabGuest', 'guest']]) {
    document.getElementById(id).classList.toggle('on', t === tab);
  }
  document.getElementById('authFields').classList.toggle('hidden', tab === 'guest');
  document.getElementById('recoverField').classList.toggle('hidden', tab !== 'recover');
  document.getElementById('authGo').textContent =
    tab === 'create' ? 'CREATE ACCOUNT' : tab === 'recover' ? 'RESET PASSWORD' : 'SIGN IN';
  document.getElementById('authPass').autocomplete = tab === 'signin' ? 'current-password' : 'new-password';
  document.getElementById('authNote').textContent =
    tab === 'guest' ? 'guest progress saves on this device only — sign in to keep it everywhere'
    : tab === 'create' ? 'pick a username + password — your current progress becomes your account save'
    : tab === 'recover' ? 'enter your recovery code and a new password'
    : 'sign in to load your saved session';
}
document.getElementById('tabSignin').onclick = () => setAuthTab('signin');
document.getElementById('tabCreate').onclick = () => setAuthTab('create');
document.getElementById('tabGuest').onclick = () => setAuthTab('guest');
document.getElementById('authForgot').onclick = () => setAuthTab('recover');
document.getElementById('authGo').onclick = async () => {
  const note = document.getElementById('authNote');
  const username = document.getElementById('authUser').value.trim();
  const password = document.getElementById('authPass').value;
  const display = document.getElementById('name').value.trim() || username;
  if (!/^[a-z0-9_]{3,20}$/i.test(username)) { note.textContent = 'username: 3-20 letters, numbers or _'; return; }
  if (password.length < 8) { note.textContent = 'password needs 8+ characters'; return; }
  note.textContent = 'working…';
  const res = authTab === 'create'
    ? await Auth.register(username, password, display, state.id)
    : authTab === 'recover'
      ? await Auth.recover(username, document.getElementById('authRecover').value, password)
      : await Auth.login(username, password);
  if (res.error) { note.textContent = res.error; return; }
  if (res.playerId) { state.id = res.playerId; localStorage.setItem('sz-id', state.id); }
  if (res.display) document.getElementById('name').value = res.display;
  authSignedIn({ username, mode: res.mode });
  if (res.recoveryCode) {
    const who = document.getElementById('authWho');
    who.textContent = `signed in as ${username} · RECOVERY CODE ${res.recoveryCode} — screenshot it, it is shown once`;
  }
  toast(`welcome, ${username}`);
};
document.getElementById('signOut').onclick = async () => {
  save();
  await Auth.signOut();
  location.reload();
};

async function boot() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const ticket = fragment.get('discord_ticket');
  const discordError = fragment.has('discord_error');
  if (ticket || discordError) history.replaceState(null, '', location.pathname + location.search);
  let session = null;
  if (ticket) session = await Auth.acceptDiscordTicket(ticket).catch(() => ({ ok: false }));
  if (!session?.ok) session = await Auth.restoreSession().catch(() => ({ ok: false }));
  fetch(API('/api/auth/discord/status')).then(r => r.json()).then(data => {
    if (data.enabled) document.getElementById('discordSignIn').classList.remove('hidden');
  }).catch(() => {});
  if (session.ok) {
    if (session.playerId) { state.id = session.playerId; localStorage.setItem('sz-id', state.id); }
    if (session.display) document.getElementById('name').value = session.display;
    authSignedIn(session);
  } else {
    const reachable = await Auth.apiReachable().catch(() => false);
    document.getElementById('authNote').textContent = reachable
      ? 'sign in to keep your save on every device'
      : 'accounts on this device for now — cloud sign-in turns on with the game server';
    if (discordError || ticket) document.getElementById('authNote').textContent = 'Discord sign-in failed. Please try again.';
  }
  const local = localStorage.getItem('sz-save');
  if (local) {
    try { if (JSON.parse(local).id === state.id) document.getElementById('saveNote').textContent = 'local progress found'; } catch {}
  }
  const remote = await fetch(API(`/api/load/${state.id}`), { headers: Auth.auth.token ? { authorization: `Bearer ${Auth.auth.token}` } : {} }).then((r) => r.json()).catch(() => ({}));
  if (remote?.found) document.getElementById('saveNote').textContent = `welcome back ${remote.name || ''} · ${remote.collected?.length || 0} found`;
}
document.getElementById('discordSignIn').onclick = () => { location.href = API('/api/auth/discord/start'); };
boot();

function applySave(data) {
  if (!data) return;
  player.pos.set(data.x ?? 0, data.y ?? 0, data.z ?? 24);
  rig.position.copy(player.pos);
  footBlob.position.set(player.pos.x, heightAt(player.pos.x, player.pos.z) + 0.03, player.pos.z);
  footBlob.scale.setScalar(player.onGround ? 1 : 0.7);
  state.buds = data.buds || 0;
  state.collected = data.collected || [];
  state.inventory = data.inventory || {};
  state.missions = data.missions || {};
  state.cosmetics = { ...state.cosmetics, ...(data.cosmetics || {}) };
  state.cosmeticOwned = data.cosmeticOwned || [];
  state.crewNames = Array.isArray(data.crewNames) ? data.crewNames.filter(n => typeof n === 'string').slice(0, 6).map(n => n.slice(0, 24)) : [];
  state.friends = Array.isArray(data.friends) ? data.friends : [];
  crewDisplay.rebuild(state.crewNames);
  state.garage = data.garage || [];
  Object.assign(huntProgress.book, data.book || {});
  if (data.prog) Object.assign(prog, data.prog), prog.stats = { byRarity: {}, ...(data.prog.stats || {}) };
  huntProgress.found = (data.collected || []).map((id) => {
    const e = items.find((i) => i.userData.id === id);
    return e ? { id, typeId: e.userData.typeId, rarity: e.userData.rarity, x: +e.position.x.toFixed(1), z: +e.position.z.toFixed(1), d: e.userData.district, ts: Date.now() } : { id };
  });
  refreshChallenges();
  for (const period of ['daily', 'weekly']) {
    const saved = data.challenges?.[period];
    if (saved?.key === challenges[period].key) challenges[period].got = Math.min(saved.got || 0, challenges[period].need);
  }
  applyCosmetics();
  for (const it of items) if (state.collected.includes(it.userData.id)) { it.userData.taken = true; scene.remove(it); }
  for (const b of data.blocks || []) {
    const m = makeBlockMesh(b.m);
    m.position.set(b.x, b.y, b.z);
    scene.add(m);
    if (b.solid !== 0) addBox(m, 2, 2, 2);
    state.blocks.push(b);
  }
  syncHud(); renderInv();
}

const LOAD_TIPS = ['waking the underground…', 'warming the neon…', 'counting every hidden find…', 'the goat is watching…'];
document.getElementById('play').onclick = async () => {
  const load = document.getElementById('loading');
  load.classList.remove('hidden');
  document.getElementById('loadTip').textContent = LOAD_TIPS[Math.floor(Math.random() * LOAD_TIPS.length)];
  const name = document.getElementById('name').value.trim();
  state.name = name || 'anon' + Math.floor(Math.random() * 900 + 100);
  const accountSave = await Auth.loadAccountSave().catch(() => null);
  if (accountSave) applySave(accountSave);
  const remote = accountSave ? {} : await fetch(API(`/api/load/${state.id}`), { headers: Auth.auth.token ? { authorization: `Bearer ${Auth.auth.token}` } : {} }).then((r) => r.json()).catch(() => ({}));
  if (remote?.found) applySave(remote);
  const local = localStorage.getItem('sz-save');
  if (local) {
    try {
      const p = JSON.parse(local);
      const base = accountSave || (remote?.found ? remote : null);
      if (p.id === state.id && (!base || (p.collected?.length || 0) > (base.collected?.length || 0))) applySave(p);
      else if (base && p.id === state.id) {
        // merge: never lose finds or buds from either copy
        const merged = [...new Set([...(base.collected || []), ...(p.collected || [])])];
        if (merged.length > (base.collected?.length || 0) || (p.buds || 0) > state.buds) {
          applySave({ ...base, collected: merged, buds: Math.max(base.buds || 0, p.buds || 0) });
        }
      }
    } catch {}
  }
  if (Auth.auth.username) state.name = document.getElementById('name').value.trim() || Auth.auth.username;
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  if (isTouch || matchMedia('(pointer: coarse)').matches || innerWidth < 820) document.getElementById('mobile').classList.remove('hidden');
  state.playing = true;
  applyCosmetics();
  // Every PLAY start opens at the SMOKERZ SEKTION entrance plaza, no matter
  // where a returning save left the player. Only position/facing/camera are
  // reset here: buds, finds, inventory, missions, cosmetics, blocks and all
  // other progress loaded above are preserved untouched. The next autosave
  // simply records the entrance as the player's current position.
  inside = null;
  player.pos.set(0, heightAt(0, 24), 24);
  player.vel.set(0, 0, 0);
  player.yaw = Math.PI; // facing north, straight at the gateway sign (z=0)
  player.onGround = true;
  player.camMode = 1;
  player.camDist = isPortrait() || innerWidth < 820 ? 0.82 : 1;
  rig.position.copy(player.pos);
  rig.rotation.y = player.yaw;
  footBlob.position.set(player.pos.x, heightAt(player.pos.x, player.pos.z) + 0.03, player.pos.z);
  camYaw = 0; camPitch = 0.10;
  {
    const dist = 6.4 * (isPortrait() || innerWidth < 820 ? 1.55 * 0.82 : 1);
    camera.position.set(player.pos.x, player.pos.y + 1.6 + Math.sin(camPitch) * dist, player.pos.z + Math.cos(camPitch) * dist);
    camera.lookAt(player.pos.x, player.pos.y + 1.3, player.pos.z);
  }
  syncHud(); syncJournal(); connectWS(); storyBoot();
  pollPlayers();
  setInterval(pollPlayers, 8000);
  setTimeout(() => load.classList.add('hidden'), 1100);
  setInterval(save, 20000);
  mini.classList.toggle('hidden', !miniOn);
  if (!localStorage.getItem('sz-tut')) setTimeout(showTut, 500);
};

document.getElementById('btnWeather').onclick = () => {
  skyState.rain = skyState.rain > 0.01 ? 0 : 0.8;
  toast(skyState.rain ? 'rain rolling in' : 'clearing up');
  scene.fog.far = skyState.rain ? 190 : 340;
  scene.fog.near = skyState.rain ? 55 : 165;
};
document.getElementById('btnBuild').onclick = toggleBuild;
document.getElementById('btnCraft').onclick = openCraft;
document.getElementById('closeCraft').onclick = () => document.getElementById('craftPanel').classList.add('hidden');
document.getElementById('btnMenu').onclick = pause;
document.getElementById('resume').onclick = () => { document.getElementById('pause').classList.add('hidden'); state.playing = true; };
document.getElementById('saveNow').onclick = () => { save(); document.getElementById('pauseNote').textContent = 'saved'; };
document.getElementById('toMenu').onclick = () => location.reload();
function pause() {
  state.playing = false;
  document.getElementById('pause').classList.remove('hidden');
}

/* ============================ SETTINGS ============================ */
var renderScale = 1, fpsSamples = 0, fpsTime = 0;
function applyQuality() {
  const cap = coarse ? 1.25 : 1.5;
  const ratio = settings.quality === 'high' ? Math.min(devicePixelRatio, coarse ? 1.5 : 2) :
    settings.quality === 'low' ? 0.85 : Math.min(Math.max(devicePixelRatio, 1), cap);
  renderer.setPixelRatio(ratio * (settings.quality === 'normal' ? renderScale : 1));
  renderer.shadowMap.enabled = settings.quality !== 'low';
  // The renderer controls shadows globally. Keep each object's shadow settings
  // so switching back from low quality restores its original appearance.
  renderer.shadowMap.needsUpdate = true;
}
{
  const sens = document.getElementById('setSens');
  const q = document.getElementById('setQuality');
  const snd = document.getElementById('setSound');
  sens.value = settings.sens;
  q.value = settings.quality;
  snd.checked = settings.sound;
  sens.oninput = () => { settings.sens = Number(sens.value); localStorage.setItem('sz-sens', settings.sens); };
  q.onchange = () => {
    settings.quality = q.value;
    localStorage.setItem('sz-q', settings.quality);
    fpsSamples = 0; fpsTime = 0; renderScale = 1;
    applyQuality();
  };
  snd.onchange = () => { settings.sound = snd.checked; localStorage.setItem('sz-snd', settings.sound ? '1' : '0'); setSoundEnabled(settings.sound); };
}
applyQuality();

// Adjust render resolution gradually while preserving the selected quality.
function watchFps(dt) {
  if (document.hidden || !state.playing || dt > 2) { fpsSamples = 0; fpsTime = 0; return; }
  if (settings.quality !== 'normal') return;
  fpsSamples++;
  fpsTime += dt;
  if (fpsTime < 2.5) return;
  const fps = fpsSamples / fpsTime;
  fpsSamples = 0; fpsTime = 0;
  const next = fps < 38 ? Math.max(0.62, renderScale - 0.12) :
    fps > 55 ? Math.min(1, renderScale + 0.05) : renderScale;
  if (Math.abs(next - renderScale) > 0.001) { renderScale = next; applyQuality(); }
}

addEventListener('beforeunload', save);

// debug handles for QA
window.__sz = state;
window.__szp = player;
window.__items = items;
window.__vehicles = vehicles;
window.__getInside = () => inside;
window.__hunt = hunt;
window.__hp = huntProgress;
// phones: keep the tab row short — map and streams join the action cluster
if (innerWidth < 700) {
  const btns = document.querySelector('#mobile .btns');
  for (const id of ['btnMini', 'openStreams']) {
    const b = document.getElementById(id);
    if (b && btns) { b.classList.add('sec'); b.removeAttribute('class'); b.classList.add('sec'); btns.appendChild(b); }
  }
}
window.__move = move;
window.__story = story;
if (new URLSearchParams(location.search).has('preview')) {
  window.__previewFrame = () => {
    renderer.render(scene, camera);
    return canvas.toDataURL('image/png');
  };
}
if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).catch(() => {});
}
window.__look = (yaw, dist) => { camYaw = yaw; if (dist) player.camDist = dist; };
window.__collect = (m) => collect(m);
window.__prog = prog;
window.__community = () => community;
window.__startTrial = (id) => startTrial(id);
window.__trial = () => trial;
window.__updTrial = () => { try { updateTrial(); return document.getElementById('trial').textContent; } catch (e) { return 'ERR ' + e.message; } };
window.__bump = (k, v) => bumpMissions(k, v);
window.__ch = challenges;
