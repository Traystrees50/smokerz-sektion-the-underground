// Optional local WebGL check. Set CHROME_PATH to use a different Chromium build.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = await mkdtemp(join(process.cwd(), '.visual-profile-'));
const server = spawn(process.execPath, ['backend/server.js'], {
  env: { ...process.env, PORT: '3567', STATE_DB: '' }, windowsHide: true, stdio: 'ignore'
});
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-first-run',
  '--no-default-browser-check', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let browserLog = '';
browser.stderr.on('data', data => { browserLog = (browserLog + data).slice(-4000); });
browser.on('error', error => { browserLog += String(error); });
let socket;
async function retry(fn) {
  let error;
  for (let i = 0; i < 120; i++) {
    try { return await fn(); } catch (e) { error = e; await wait(250); }
  }
  throw Error(String(error) + '\n' + browserLog);
}
try {
  await retry(async () => { if (!(await fetch('http://127.0.0.1:3567/')).ok) throw Error('server'); });
  const port = await retry(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
  const tabs = await retry(async () => (await fetch('http://127.0.0.1:' + port + '/json/list')).json());
  socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data), request = pending.get(msg.id);
    if (!request) return;
    pending.delete(msg.id);
    if (msg.error) request.reject(Error(msg.error.message));
    else request.resolve(msg.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id;
    pending.set(key, { resolve, reject });
    socket.send(JSON.stringify({ id: key, method, params }));
  });
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:3567/?preview=1' });
  await retry(async () => {
    const state = await evaluate('({ready: Boolean(window.__sz), errors: window.__errs || []})');
    if (!state?.ready) throw Error('game not initialized: ' + JSON.stringify(state?.errors));
  });
  await evaluate("localStorage.setItem('sz-tut','1'); document.getElementById('play').click()");
  await retry(async () => { if (!(await evaluate('Boolean(window.__sz?.playing && document.getElementById("loading").classList.contains("hidden"))'))) throw Error('play not ready'); });
  await wait(1500);
  const result = await evaluate('({errors: window.__errs, playing: window.__sz?.playing, canvas: [document.querySelector("canvas#view").width, document.querySelector("canvas#view").height]})');
  console.log(JSON.stringify(result));
  if (process.argv[2]) {
    await evaluate('window.requestAnimationFrame = () => 0');
    await wait(1500);
    const frame = await evaluate('window.__previewFrame()');
    if (!frame?.startsWith('data:image/png;base64,')) throw Error('No rendered frame');
    await writeFile(process.argv[2], Buffer.from(frame.split(',')[1], 'base64'));
  }
  if (result.errors?.length || !result.playing) process.exitCode = 1;
} finally {
  socket?.close();
  if (process.platform === 'win32' && browser.pid && browser.exitCode === null) {
    spawnSync('taskkill', ['/PID', String(browser.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } else browser.kill();
  browser.stderr?.destroy();
  server.kill();
  await wait(1000);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}
