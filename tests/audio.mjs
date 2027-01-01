import assert from 'node:assert/strict';
import { blip, step, click, engine, setSoundEnabled } from '../audio/sfx.js';

let contexts = 0, oscillators = 0, loops = 0, stopped = 0;
const param = () => ({
  value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {},
  setTargetAtTime() {}
});
const node = () => ({
  gain: param(), frequency: param(), Q: param(),
  connect(next) { return next; }, disconnect() {},
  start() { if (this.loop) loops++; },
  stop() { stopped++; }
});
class TestAudioContext {
  constructor() { contexts++; this.currentTime = 0; this.sampleRate = 100; this.state = 'running'; this.destination = node(); }
  createGain() { return node(); }
  createDynamicsCompressor() { return node(); }
  createBuffer() { return { getChannelData: () => new Float32Array(200) }; }
  createOscillator() { oscillators++; return node(); }
  createBufferSource() { return node(); }
  createBiquadFilter() { return node(); }
}
globalThis.window = { AudioContext: TestAudioContext };
setSoundEnabled(false);
blip('rare'); step(); click(); engine(true, 12);
assert.equal(contexts, 0, 'muted effects must not start audio');
setSoundEnabled(true);
engine(true, 0);
assert.equal(contexts, 0, 'idle vehicles must stay silent');
click();
assert.equal(oscillators, 1, 'UI sound is a short tone');
engine(true, 12);
assert.equal(loops, 1, 'moving vehicles use one engine loop');
engine(true, 0);
assert.ok(stopped >= 2, 'engine stops when the vehicle stops');
setSoundEnabled(false);
blip('epic');
assert.equal(oscillators, 1, 'muting suppresses later effects');
console.log('audio checks passed');
