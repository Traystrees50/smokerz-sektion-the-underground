// Street NPCs: wander a small route, talk when you get close, hand out fetch quests.
import * as THREE from 'three';

const DIALOGUE = [
  ['Wino87', 'the sektion runs on buds, not luck', 'bring me 3 bongs and I will pay for the round'],
  ['Murphy', 'goat statue north of the avenue glows at night', 'touch it and the vault levers wake up'],
  ['LadyLotus', 'seeds in the greenlands, gold in the tunnels', '3 seed packets gets you my spare coil'],
  ['Perpertium', 'hop the tunnel mouth past the estates', 'bring me 3 goat statues and I will show you the vault'],
  ['Eddie', 'Stake Weekly, Saturdays. Whole heap of giveaways.', 'press G, the casino floor is open. virtual buds only'],
  ['Mikey', 'Hi guys, it is Mikey. Soon soon, the max win comes.', 'wizard machine is on the casino floor, press G'],
  ['Stake Steve', 'New here? I will walk you through your first spin.', '10 free spins a day, then buds. no cashout'],
  ['sumit96andro', 'Rumble Royale starting soon. Get your entries in.', 'arena first, casino after. press G'],
  ['Brappo', 'Airdrop incoming. Sixty seconds, move fast.', 'trap house machine pays in buds, press G'],
  ['Mistaker', 'You found me. Most people do not.', 'the tunnels keep secrets. so does the casino'],
  ['Kiwi', 'races run the ring road at night', 'find me 3 golden bongs and the sport car is yours'],
  ['Harbor Ellis', 'The docks have been quiet since the last shipment.', 'The bonded warehouse is east of the cranes.'],
  ['Mika Vale', 'The Bazaar opens every day at the lantern gate.', 'I keep the good supplies at the south stalls.'],
  ['Rook', 'The tunnels are giving off a strange signal.', 'Field teams are scanning the wandering infected.'],
  ['Nova Reed', 'Creator Row has the best view at sunset.', 'The ring road will take you all the way around.'],
  ['Ivy Moss', 'Watch the slopes around the Greenlands lake.', 'There are good finds just beyond the trees.'],
  ['Coach Vex', 'The Arena is open for challengers.', 'Take the road east and look for the red gate.'],
];

  const GREETINGS = ['yo', 'sup', 'watch the lamps', 'stash got raided', 'need something?', 'keep it moving',
    'Roads are clear here', 'Check the mission journal', 'See you at the gate'];

export function createNPCs({ scene, heightAt, addFollower }) {
  const npcs = [];
  const bubbleCache = new Map();

  const nameSprite = (name, color) => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(5,8,10,.72)';
    g.fillRect(0, 0, 256, 64);
    g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(1, 1, 254, 62);
    g.fillStyle = color; g.font = '700 28px ui-sans-serif,sans-serif'; g.textAlign = 'center';
    g.fillText(name, 128, 43);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  const bubbleSprite = (text) => {
    if (bubbleCache.has(text)) return bubbleCache.get(text);
    const c = document.createElement('canvas');
    c.width = 320; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(6,10,12,.9)';
    g.beginPath();
    g.roundRect(4, 4, 312, 66, 16);
    g.fill();
    g.fillStyle = '#e9f3ec';
    g.font = '600 30px ui-sans-serif,sans-serif';
    g.textAlign = 'center';
    g.fillText(text, 160, 47);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    bubbleCache.set(text, t);
    return t;
  };

  const spawn = (x, z, name, color, route) => {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.66, 4, 10), body);
    torso.position.y = 1.02; torso.castShadow = true; g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), new THREE.MeshStandardMaterial({ color: '#c98f63', roughness: 0.9 }));
    head.position.y = 1.66; head.castShadow = true; g.add(head);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.255, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#252b32', roughness: 0.85 }));
    cap.position.y = 1.77; cap.castShadow = true; g.add(cap);
    const limbs = { arms: [], legs: [] };
    const dark = new THREE.MeshStandardMaterial({ color: '#22282d', roughness: 0.9 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#d4d8d2', roughness: 0.8 });
    for (const sx of [-0.16, 0.16]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.72, 0);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.42, 3, 8), dark);
      leg.position.y = -0.32; pivot.add(leg);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.34), shoeMat);
      shoe.position.set(0, -0.65, 0.05); pivot.add(shoe);
      g.add(pivot); limbs.legs.push(pivot);
    }
    for (const sx of [-0.34, 0.34]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 1.34, 0);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.36, 3, 8), body);
      sleeve.position.y = -0.23; pivot.add(sleeve);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), head.material);
      hand.position.y = -0.5; pivot.add(hand);
      g.add(pivot); limbs.arms.push(pivot);
    }
    const pc = document.createElement('canvas');
    pc.width = pc.height = 64;
    const pg = pc.getContext('2d');
    pg.fillStyle = '#f7f1e4'; pg.fillRect(0, 0, 64, 64);
    pg.fillStyle = '#12161a';
    const v = Math.floor(Math.random() * 3);
    if (v === 0) { pg.fillRect(28, 8, 8, 48); pg.fillRect(8, 22, 48, 7); }
    else if (v === 1) { pg.beginPath(); pg.moveTo(16, 18); pg.lineTo(30, 26); pg.lineTo(16, 34); pg.fill(); pg.beginPath(); pg.moveTo(48, 18); pg.lineTo(34, 26); pg.lineTo(48, 34); pg.fill(); pg.fillRect(14, 36, 36, 3); }
    else { pg.fillRect(12, 38, 40, 14); pg.fillStyle = '#f7f1e4'; for (let i = 0; i < 4; i++) pg.fillRect(16 + i * 10, 38, 3, 14); }
    pg.fillStyle = '#c42a2c'; pg.beginPath(); pg.ellipse(32, 52, 11, 4, 0, 0, Math.PI * 2); pg.fill();
    const ptex = new THREE.CanvasTexture(pc); ptex.colorSpace = THREE.SRGBColorSpace;
    const paint = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.32), new THREE.MeshBasicMaterial({ map: ptex, transparent: true, toneMapped: false }));
    paint.position.set(0, 1.66, 0.247); g.add(paint);

    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 0.52),
      new THREE.MeshBasicMaterial({ map: nameSprite(name, color), transparent: true, depthWrite: false })
    );
    label.position.y = 2.18; g.add(label);
    const nameMap = label.material.map;

    g.position.set(x, heightAt(x, z), z);
    scene.add(g);
    const npc = { name, color, mesh: g, label, nameMap, limbs, route, i: 0,
      wait: 1 + Math.random() * 2, yaw: 0, phase: Math.random() * Math.PI * 2,
      gait: 0, greetingUntil: 0, nextGreeting: 0, quest: null, talkStep: 0 };
    npcs.push(npc);
    return npc;
  };

  spawn(0, -18, 'TRAYSTREES50', '#39ff9b', [[0, -18], [0, -24]]);
  spawn(-13, 12, 'Wino87', '#e8b53c', [[-13, 12], [-13, -14]]);
  spawn(14, -6, 'Murphy', '#a06bff', [[14, -6], [15, 22]]);
  spawn(6, 34, 'LadyLotus', '#39ff9b', [[6, 34], [6, 12]]);
  spawn(-16, -22, 'Perpertium', '#ff7a59', [[-16, -22], [-11, -30]]);
  spawn(188, -158, 'Eddie', '#ffd23c', [[188, -158], [192, -150]]);          // Creator Row
  spawn(204, -158, 'Mikey', '#7fd7ff', [[204, -158], [208, -166]]);        // Creator Row
  spawn(196, -174, 'Stake Steve', '#ffb46b', [[196, -174], [190, -170]]);  // Creator Row
  spawn(324, -36, 'sumit96andro', '#7dff8f', [[324, -36], [330, -30]]);    // Arena
  spawn(-188, 62, 'Brappo', '#ff7a59', [[-188, 62], [-182, 70]]);          // Trap District
  spawn(-160, -188, 'Mistaker', '#cfc3ff', [[-160, -188], [-166, -182]]);  // Tunnels
  spawn(17, 40, 'Kiwi', '#7fd7ff', [[17, 40], [11, 30]]);
  spawn(-310, 57, 'Harbor Ellis', '#ffb46b', [[-310, 57], [-307, 40]]);
  spawn(39, 365, 'Mika Vale', '#ff9ecb', [[39, 365], [44, 353]]);
  spawn(-168, -147, 'Rook', '#cfc3ff', [[-168, -147], [-159, -150]]);
  spawn(196, -133, 'Nova Reed', '#7fd7ff', [[196, -133], [207, -137]]);
  spawn(202, 148, 'Ivy Moss', '#7dff8f', [[202, 148], [212, 143]]);
  spawn(309, -22, 'Coach Vex', '#ff6b6b', [[309, -22], [300, -27]]);

  addFollower?.(npcs);

  function update(dt, playerPos) {
    const now = performance.now();
    for (const n of npcs) {
      const [tx, tz] = n.route[n.i];
      const dx = tx - n.mesh.position.x, dz = tz - n.mesh.position.z;
      const d = Math.hypot(dx, dz);
      const near = n.mesh.position.distanceTo(playerPos) < 6;
      let walking = false;
      if (d < 0.7) {
        n.wait -= dt;
        if (n.wait <= 0) { n.i = (n.i + 1) % n.route.length; n.wait = 2 + Math.random() * 3; }
      } else if (!near) {
        const step = Math.min(d, 1.8 * dt);
        n.mesh.position.x += dx / d * step;
        n.mesh.position.z += dz / d * step;
        n.yaw = Math.atan2(dx, dz);
        walking = true;
      }
      if (near) {
        n.yaw = Math.atan2(playerPos.x - n.mesh.position.x, playerPos.z - n.mesh.position.z);
      }
      const turn = Math.atan2(Math.sin(n.yaw - n.mesh.rotation.y), Math.cos(n.yaw - n.mesh.rotation.y));
      n.mesh.rotation.y += turn * (1 - Math.exp(-dt * 7));
      n.gait += ((walking ? 1 : 0) - n.gait) * (1 - Math.exp(-dt * 9));
      n.phase += dt * 8;
      const stride = Math.sin(n.phase) * n.gait * 0.55;
      n.limbs.legs[0].rotation.x = stride;
      n.limbs.legs[1].rotation.x = -stride;
      n.limbs.arms[0].rotation.x = -stride * 0.8;
      n.limbs.arms[1].rotation.x = stride * 0.8;
      n.mesh.position.y = heightAt(n.mesh.position.x, n.mesh.position.z) +
        Math.abs(Math.sin(n.phase)) * n.gait * 0.025;
      if (near && now >= n.nextGreeting) {
        n.label.material.map = bubbleSprite(GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);
        n.greetingUntil = now + 2400;
        n.nextGreeting = now + 9000;
      }
      if (!near || now >= n.greetingUntil) n.label.material.map = n.nameMap;
      n.label.rotation.y = Math.atan2(playerPos.x - n.mesh.position.x, playerPos.z - n.mesh.position.z) - n.mesh.rotation.y;
      const face = n.mesh.position.distanceTo(playerPos);
      n.label.material.opacity = face < 12 ? 1 : 0;
      n.label.visible = face < 22;
    }
  }

  function nearest(pos) {
    let best = null, bd = 3.4;
    for (const n of npcs) {
      const d = n.mesh.position.distanceTo(pos);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  function line(npc) {
    const lines = (DIALOGUE.find((d) => d[0] === npc.name) || ['', '...']).slice(1);
    const text = lines[Math.min(npc.talkStep, lines.length - 1)];
    npc.talkStep = Math.min(npc.talkStep + 1, lines.length);
    return { text, done: npc.talkStep >= lines.length };
  }

  function drawPortrait(canvas, npc) {
    const ctx = canvas.getContext('2d');
    const polygon = (points, color) => {
      ctx.fillStyle = color; ctx.beginPath();
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath(); ctx.fill();
    };
    const bg = ctx.createLinearGradient(0, 0, 112, 112);
    bg.addColorStop(0, '#20303a'); bg.addColorStop(1, '#080c10');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 112, 112);
    ctx.strokeStyle = npc.color; ctx.globalAlpha = 0.3; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.arc(56, 48, 28 + i * 10, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    polygon([[8,112],[17,88],[40,76],[72,76],[96,88],[104,112]], npc.color);
    polygon([[30,88],[42,77],[56,90],[70,77],[82,88],[69,99],[43,99]], '#243139');
    polygon([[37,34],[75,34],[77,58],[68,76],[56,82],[43,75],[35,57]], '#c98f63');
    polygon([[34,38],[38,24],[53,18],[72,24],[78,39],[65,33],[52,38]], '#252b32');
    polygon([[39,46],[49,43],[53,47],[41,49]], '#30241f');
    polygon([[59,47],[64,43],[74,46],[72,49]], '#30241f');
    ctx.fillStyle = '#14191d';
    ctx.fillRect(43,50,7,4); ctx.fillRect(63,50,7,4);
    polygon([[56,51],[52,61],[59,61]], '#a96f4c');
    ctx.fillRect(49,68,15,2);
    ctx.strokeStyle = '#ffffff44'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, 110, 110);
  }

  return { npcs, update, nearest, line, drawPortrait };
}
