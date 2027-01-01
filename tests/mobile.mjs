// Mobile/city regression checks (2027-01-01 fix): joystick direction,
// physical casino, infill, touch controls, perf caps.
import { readFileSync } from 'node:fs';
const game = readFileSync(new URL('../frontend/js/game.js', import.meta.url), 'utf8');
const world = readFileSync(new URL('../frontend/js/world.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../frontend/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend/css/style.css', import.meta.url), 'utf8');
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };

// Joystick: push right must move right (was inverted: side - move.x)
check('stick X not inverted', game.includes('let ix = side + move.x;') && !game.includes('side - move.x'));
check('stick Y forward', game.includes('let iz = -fwd + move.y;'));
check('waypoint move signs match stick', game.includes('move.x = wx * c - wz * s;'));
// Pointer controls + hold sprint + immediate buttons
check('pointer stick', game.includes("stick.addEventListener('pointerdown'"));
check('pointer look multi-touch', game.includes('pointers.set(e.pointerId'));
check('hold-to-run sprint', game.includes("if (a === 'sprint') { move.sprint = true;"));
check('casino + travel mobile buttons', html.includes('data-act="casino"') && html.includes('data-act="travel"'));
check('touch-action none', css.includes('touch-action:none'));
// Casino findable: building, door, chip, minimap, hint
check('casino building in world', world.includes('function casino()') && world.includes("kind: 'casino'"));
check('casino sign', world.includes('🎰 CASINO'));
check('casino door opens casino', game.includes("door?.kind === 'casino') return casino.open()"));
check('casino chip', html.includes('id="casinoChip"') && game.includes('CASINO_DOOR'));
check('casino minimap marker', game.includes("fillText('🎰'"));
// City fill
check('infill neighbourhoods', world.includes('function infill()') && world.includes('casino(); infill();'));
check('roadside dressing', world.includes('roadside dressing'));
// Perf
check('mobile pixel cap', game.includes('coarse ? 1.25 : 1.5') || game.includes('Math.min(devicePixelRatio, 1.25)'));
check('collider spatial grid', game.includes('nearbyColliders'));
check('fog/chunk cull tightened', game.includes('dist < scene.fog.far + CELLS;'));
check('exp damping movement', game.includes('1 - Math.exp(-dt * (player.onGround'));
console.log(failed ? `\n${failed} failed` : '\nmobile checks passed');
process.exit(failed ? 1 : 0);
