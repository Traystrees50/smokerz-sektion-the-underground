// SMOKERZ SEKTION: THE UNDERGROUND — Casino Floor
// Drop into frontend/js/casino.js, then in game.js:
//   import { createCasino } from './casino.js';
//   const casino = createCasino({
//     getBuds: () => state.buds,
//     addBuds: (n) => { state.buds += n; syncHud(); save(); },
//     toast,
//   });
//   // open with key G or a HUD button: casino.open()
// Virtual buds only. No real money, no cashout. 18+.

const CHARACTERS = [
  { name: 'Traystrees50', role: 'FOUNDER · Money Tree HQ', color: '#39ff9b',
    line: 'Welcome to my casino. Code SELFMADE everywhere.',
    links: [['Kick', 'https://www.kick.com/traystrees50'], ['Discord', 'https://discord.gg/UQNa3x7ZUM']] },
  { name: 'MoonbootMurphy', role: 'Trap House boss · airdrops nightly', color: '#a06bff',
    line: 'Trap House drops every night, 9 PM CST. Do not sleep on it.',
    links: [['Kick', 'https://www.kick.com/moonbootmurphy']] },
  { name: 'Eddie', role: 'Stake + Kick co-founder · Saturday host', color: '#ffd23c',
    line: 'Stake Weekly, Saturdays. Whole heap of giveaways.',
    links: [['Kick', 'https://kick.com/Eddie'], ['X', 'https://x.com/StakeEddie']] },
  { name: 'Mikey', role: 'The wizard · max-win hunter', color: '#7fd7ff',
    line: 'Hi guys, it is Mikey. Soon soon, the max win comes.',
    links: [['Kick', 'https://kick.com/mikey'], ['X', 'https://x.com/StakeMikey']] },
  { name: 'Stake Steve', role: 'Co-host · tutorial teacher', color: '#ffb46b',
    line: 'New here? I will walk you through your first spin.',
    links: [['Kick', 'https://kick.com/steve'], ['X', 'https://x.com/SteveOnStake']] },
  { name: 'Wino87', role: 'Wine-o · LuckyTip host', color: '#e8b53c',
    line: 'LuckyTip rounds in the cellar. Wine first, luck second.',
    links: [['Kick', 'https://www.kick.com/wino87'], ['X', 'https://x.com/stakewino87']] },
  { name: 'Perpertium', role: 'Purple Planet · code dealer', color: '#c77dff',
    line: 'Fresh codes, no stale ones. That is the rule.',
    links: [] },
  { name: 'LadyLotus', role: 'Lotus Garden · tip drops', color: '#ff9ecb',
    line: 'Tip drops in the garden. Thank-you energy only.',
    links: [] },
  { name: 'sumit96andro', role: 'Rumble Royale announcer', color: '#7dff8f',
    line: 'Rumble Royale starting soon. Get your entries in.',
    links: [] },
  { name: 'Mistaker', role: 'Mystery guest', color: '#cfc3ff',
    line: 'You found me. Most people do not.',
    links: [] },
  { name: 'Brappo', role: 'dwallet drop host', color: '#ff7a59',
    line: 'Airdrop incoming. Sixty seconds, move fast.',
    links: [] },
];

const SPONSORS = [
  ['Stake.com', 'https://stake.com/?c=SELFMADE', 'code SELFMADE'],
  ['Shuffle.com', 'https://www.shuffle.com/?r=selfmade', 'code selfmade'],
  ['Rainbet.com', 'https://rainbet.com/?r=smkr', 'code smkr'],
  ['Rainbet.us', 'https://rainbet.us/?r=selfmade', 'code selfmade'],
  ['Shuffle.us', 'https://shuffle.us/?r=selfmade', 'code selfmade'],
  ['MyPrize', 'https://myprize.us/invite/Traystrees50', 'invite Traystrees50'],
  ['Thrill', 'https://thrill.com/?r=selfmade', 'code selfmade'],
  ['BetBolt', 'https://betbolt.com/?r=selfmade', 'code selfmade'],
];

// symbol, weight, 3-of-a-kind payout multiplier (x bet)
const MACHINES = [
  { id: 'moneytree', name: 'MONEY TREE', host: 'Traystrees50', color: '#39ff9b',
    symbols: [['🌿', 30, 4], ['🍃', 26, 6], ['💨', 20, 10], ['🌳', 14, 20], ['🐐', 7, 60], ['💰', 3, 250]] },
  { id: 'traphouse', name: 'TRAP HOUSE AIRDROP', host: 'MoonbootMurphy', color: '#a06bff',
    symbols: [['🥾', 30, 4], ['🌙', 26, 6], ['📦', 20, 10], ['🪂', 14, 20], ['🏠', 7, 60], ['🚀', 3, 250]] },
  { id: 'wineo', name: 'WINE-O CELLAR', host: 'Wino87', color: '#e8b53c',
    symbols: [['🍇', 30, 4], ['🍷', 26, 6], ['🧀', 20, 10], ['🍾', 14, 20], ['🏆', 7, 60], ['💎', 3, 250]] },
  { id: 'wizard', name: 'WIZARD MAX WIN', host: 'Mikey', color: '#7fd7ff',
    symbols: [['🧙', 30, 4], ['✨', 26, 6], ['🔮', 20, 10], ['📜', 14, 20], ['🐉', 7, 60], ['👑', 3, 250]] },
  { id: 'purple', name: 'PURPLE PLANET CODES', host: 'Perpertium', color: '#c77dff',
    symbols: [['🟣', 30, 4], ['🎟️', 26, 6], ['🔑', 20, 10], ['🪐', 14, 20], ['👽', 7, 60], ['🌌', 3, 250]] },
];
const BETS = [1, 5, 10, 25, 50, 100];
const FREE_SPINS_PER_DAY = 10;

function pickSymbol(machine) {
  const total = machine.symbols.reduce((s, x) => s + x[1], 0);
  let r = Math.random() * total;
  for (const s of machine.symbols) { r -= s[1]; if (r <= 0) return s; }
  return machine.symbols[0];
}

export function createCasino({ getBuds, addBuds, toast = () => {}, canOpen = () => true }) {
  let machine = MACHINES[0];
  let bet = 5;
  let spinning = false;

  const today = () => new Date().toISOString().slice(0, 10);
  const freeLeft = () => {
    try {
      const raw = JSON.parse(localStorage.getItem('sz-casino-free') || '{}');
      return raw.day === today() ? raw.left : FREE_SPINS_PER_DAY;
    } catch { return FREE_SPINS_PER_DAY; }
  };
  const useFree = () => {
    try { localStorage.setItem('sz-casino-free', JSON.stringify({ day: today(), left: Math.max(0, freeLeft() - 1) })); } catch {}
  };

  const root = document.createElement('div');
  root.id = 'casino';
  root.hidden = true;
  root.innerHTML = `
  <style>
    #casino{position:fixed;inset:0;z-index:60;background:rgba(4,8,6,.94);color:#e9f3ec;
      font:600 16px/1.4 ui-sans-serif,system-ui,sans-serif;overflow:auto;padding:18px}
    #casino .wrap{max-width:880px;margin:0 auto}
    #casino h1{font-size:clamp(26px,5vw,44px);margin:0;color:#39ff9b;letter-spacing:.04em}
    #casino .sub{color:#b9cdbd;margin:4px 0 14px}
    #casino .tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
    #casino button{background:#12241a;color:#e9f3ec;border:1px solid #2c5a3c;border-radius:10px;
      padding:10px 14px;font:700 15px ui-sans-serif,sans-serif;cursor:pointer;min-height:44px}
    #casino button.on{background:#39ff9b;color:#04120a;border-color:#39ff9b}
    #casino button:disabled{opacity:.45;cursor:default}
    #casino .floor{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
    #casino .machine{border:2px solid #2c5a3c;border-radius:14px;padding:14px;text-align:center;background:#0a1710}
    #casino .machine.sel{border-color:#39ff9b;box-shadow:0 0 18px #39ff9b55}
    #casino .reels{display:flex;justify-content:center;gap:8px;margin:16px 0}
    #casino .reel{width:92px;height:104px;display:grid;place-items:center;font-size:56px;
      background:#04120a;border:2px solid #d4af37;border-radius:14px}
    #casino .reel.spin{animation:szblur .12s linear infinite}
    @keyframes szblur{50%{transform:translateY(4px);filter:blur(2px)}}
    #casino .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:center;margin:10px 0}
    #casino #spinBtn{background:#d4af37;color:#171104;border-color:#d4af37;font-size:20px;padding:14px 42px}
    #casino .win{min-height:28px;text-align:center;font-size:20px;color:#ffd23c}
    #casino .card{border:1px solid #2c5a3c;border-radius:14px;padding:14px;background:#0a1710}
    #casino .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
    #casino a{color:#7fd7ff}
    #casino .fine{color:#8fa695;font-size:13px;text-align:center;margin-top:16px}
  </style>
  <div class="wrap">
    <div class="row" style="justify-content:space-between">
      <h1>🎰 THE CASINO</h1>
      <button id="casinoClose">✕ Close (Esc)</button>
    </div>
    <p class="sub">Smokerz Sektion casino floor · virtual buds only · no real money, no cashout · 18+</p>
    <div class="tabs">
      <button data-tab="slots" class="on">Slot Machines</button>
      <button data-tab="crew">The Characters</button>
      <button data-tab="sponsors">Sponsors · code SELFMADE</button>
    </div>
    <section data-pane="slots">
      <div class="floor" id="machineFloor"></div>
      <div class="reels"><div class="reel">🌿</div><div class="reel">🐐</div><div class="reel">💰</div></div>
      <div class="win" id="casinoWin"></div>
      <div class="row" id="betRow"></div>
      <div class="row">
        <button id="spinBtn">SPIN</button>
        <span id="casinoBal"></span><span id="casinoFree"></span>
      </div>
      <p class="fine">3 of a kind pays the machine table · any pair pays 1x back · 10 free spins daily, then buds</p>
    </section>
    <section data-pane="crew" hidden><div class="grid" id="crewGrid"></div></section>
    <section data-pane="sponsors" hidden><div class="grid" id="sponsorGrid"></div>
      <p class="fine">Play responsibly. 18+. Offers can change, verify on-platform.</p></section>
  </div>`;
  document.body.appendChild(root);

  const $ = (s) => root.querySelector(s);
  const reels = [...root.querySelectorAll('.reel')];

  function render() {
    $('#machineFloor').innerHTML = MACHINES.map((m) => `
      <button class="machine ${m === machine ? 'sel' : ''}" data-machine="${m.id}" style="border-top:6px solid ${m.color}">
        <b style="color:${m.color}">${m.name}</b><br><small>hosted by ${m.host}</small><br>
        <span style="font-size:24px">${m.symbols.map((s) => s[0]).join(' ')}</span><br>
        <small>top pay ${m.symbols[m.symbols.length - 1][2]}x</small>
      </button>`).join('');
    $('#betRow').innerHTML = '<span>Bet:</span>' + BETS.map((b) =>
      `<button data-bet="${b}" class="${b === bet ? 'on' : ''}">${b} buds</button>`).join('');
    $('#casinoBal').textContent = `Balance: ${getBuds()} buds`;
    $('#casinoFree').textContent = freeLeft() > 0 ? `· ${freeLeft()} free spins today` : '· free spins used today';
    root.querySelectorAll('[data-machine]').forEach((el) => el.onclick = () => {
      machine = MACHINES.find((m) => m.id === el.dataset.machine); render();
    });
    root.querySelectorAll('[data-bet]').forEach((el) => el.onclick = () => { bet = +el.dataset.bet; render(); });
  }

  $('#crewGrid').innerHTML = CHARACTERS.map((c) => `
    <div class="card" style="border-top:5px solid ${c.color}">
      <b style="color:${c.color};font-size:19px">${c.name}</b><br><small>${c.role}</small>
      <p>“${c.line}”</p>
      ${c.links.map(([label, url]) => `<a href="${url}" target="_blank" rel="noopener">${label} ↗</a>`).join(' · ')}
    </div>`).join('');

  $('#sponsorGrid').innerHTML = SPONSORS.map(([name, url, code]) => `
    <div class="card"><b style="font-size:19px">${name}</b><br><small>${code}</small><br>
    <a href="${url}" target="_blank" rel="noopener">Sign up ↗</a></div>`).join('');

  root.querySelectorAll('[data-tab]').forEach((el) => el.onclick = () => {
    root.querySelectorAll('[data-tab]').forEach((t) => t.classList.toggle('on', t === el));
    root.querySelectorAll('[data-pane]').forEach((p) => p.hidden = p.dataset.pane !== el.dataset.tab);
  });

  function spin() {
    if (spinning) return;
    const free = freeLeft() > 0;
    if (!free && getBuds() < bet) { toast(`CASINO · needs ${bet} buds`); $('#casinoWin').textContent = `Not enough buds — go find some collectibles.`; return; }
    spinning = true;
    $('#spinBtn').disabled = true;
    if (free) useFree(); else addBuds(-bet);
    const result = [pickSymbol(machine), pickSymbol(machine), pickSymbol(machine)];
    reels.forEach((r, i) => {
      r.classList.add('spin');
      const iv = setInterval(() => { r.textContent = pickSymbol(machine)[0]; }, 70);
      setTimeout(() => { clearInterval(iv); r.classList.remove('spin'); r.textContent = result[i][0]; }, 550 + i * 350);
    });
    setTimeout(() => {
      const [a, b, c] = result;
      let mult = 0;
      if (a[0] === b[0] && b[0] === c[0]) mult = a[2];
      else if (a[0] === b[0] || b[0] === c[0] || a[0] === c[0]) mult = 1;
      const win = mult * bet;
      if (win > 0) {
        addBuds(win);
        $('#casinoWin').textContent = mult >= 60 ? `💰 MAX WIN ENERGY · +${win} buds` : `WIN · +${win} buds (${mult}x)`;
        toast(`CASINO · +${win} buds on ${machine.name}`);
      } else {
        $('#casinoWin').textContent = free ? 'No win — free spin, no loss.' : `No win. -${bet} buds.`;
      }
      spinning = false;
      $('#spinBtn').disabled = false;
      render();
    }, 550 + 2 * 350 + 120);
  }
  $('#spinBtn').onclick = spin;

  const open = () => { if (!canOpen()) return; root.hidden = false; render(); };
  const close = () => { root.hidden = true; };
  $('#casinoClose').onclick = close;
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyG' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) {
      root.hidden ? open() : close();
    }
    if (e.code === 'Escape' && !root.hidden) close();
    if (e.code === 'Space' && !root.hidden && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); spin(); }
  });

  return { open, close, CHARACTERS, MACHINES };
}
