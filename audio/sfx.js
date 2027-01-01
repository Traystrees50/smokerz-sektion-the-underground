// Short, synthesized game effects. No continuous music or ambient oscillator.
let ctx, master, compressor, noiseBuffer, engineVoice;
let enabled = true;
const BASE = { common: 520, uncommon: 620, rare: 720, epic: 840, legendary: 980, mythic: 1180 };

function audio() {
  if (!enabled) return null;
  try {
    if (!ctx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.42;
      compressor = ctx.createDynamicsCompressor();
      master.connect(compressor).connect(ctx.destination);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch { return null; }
}

export function setSoundEnabled(on) {
  enabled = Boolean(on);
  if (!ctx) return;
  master.gain.setTargetAtTime(enabled ? 0.42 : 0, ctx.currentTime, 0.025);
  if (!enabled) engine(false);
}

function tone(c, from, to, duration, volume, type = 'sine', delay = 0) {
  const t = c.currentTime + delay;
  const osc = c.createOscillator(), gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + duration);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + Math.min(0.015, duration / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(master);
  osc.onended = () => { osc.disconnect(); gain.disconnect(); };
  osc.start(t);
  osc.stop(t + duration + 0.01);
}

function rustle(c, frequency, duration, volume) {
  const t = c.currentTime;
  const src = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
  src.buffer = noiseBuffer;
  filter.type = 'lowpass';
  filter.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  src.connect(filter).connect(gain).connect(master);
  src.onended = () => { src.disconnect(); filter.disconnect(); gain.disconnect(); };
  src.start(t, Math.random()); src.stop(t + duration + 0.01);
}

export function blip(rarity) {
  const c = audio();
  if (!c) return;
  const base = BASE[rarity] || BASE.common;
  tone(c, base, base * 1.55, 0.22, 0.13);
  if (rarity === 'legendary' || rarity === 'mythic') tone(c, base * 1.35, base * 1.35, 0.25, 0.08, 'sine', 0.09);
}

export function step(kind = 'walk') {
  const c = audio();
  if (!c) return;
  const land = kind === 'land';
  rustle(c, land ? 460 : kind === 'run' ? 850 : 650, land ? 0.2 : 0.11, land ? 0.2 : 0.095);
}

export function click() {
  const c = audio();
  if (c) tone(c, 480, 340, 0.055, 0.055);
}

export function action(kind) {
  const c = audio();
  if (!c) return;
  if (kind === 'vehicle') {
    rustle(c, 1200, 0.16, 0.12);
    tone(c, 180, 110, 0.12, 0.055, 'triangle');
  } else if (kind === 'mission') {
    tone(c, 620, 720, 0.14, 0.1);
    tone(c, 820, 960, 0.2, 0.09, 'sine', 0.12);
  }
}

// Filtered engine noise only while moving. It fades out at a standstill.
export function engine(on, speed = 0) {
  if (on && enabled && Math.abs(speed) >= 1) audio();
  if (!ctx) return;
  const t = ctx.currentTime;
  if (!on || !enabled || Math.abs(speed) < 1) {
    if (engineVoice) {
      const v = engineVoice;
      engineVoice = null;
      v.gain.gain.setTargetAtTime(0, t, 0.055);
      v.src.onended = () => { v.src.disconnect(); v.filter.disconnect(); v.gain.disconnect(); };
      v.src.stop(t + 0.3);
    }
    return;
  }
  if (!engineVoice) {
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = noiseBuffer; src.loop = true;
    filter.type = 'bandpass'; filter.Q.value = 0.8;
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(master);
    src.start();
    engineVoice = { src, filter, gain };
  }
  const v = engineVoice;
  v.filter.frequency.setTargetAtTime(110 + Math.min(300, Math.abs(speed) * 12), t, 0.12);
  v.gain.gain.setTargetAtTime(0.045 + Math.min(0.055, Math.abs(speed) * 0.002), t, 0.12);
}
