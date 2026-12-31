// All Roll the Block audio is synthesised here with Web Audio: an original slow, dark ambient loop and every sound effect.
import { readStore, writeStore } from './store';

let ctx: AudioContext | null = null;
let master: GainNode, musicBus: GainNode, sfxBus: GainNode, verb: ConvolverNode;
let musicOn = readStore('upend.music') !== '0';
let sfxOn = readStore('upend.sfx') !== '0';
let musicTimer = 0;

export function getPrefs() { return { musicOn, sfxOn }; }

function impulse(c: AudioContext, secs: number) {
  const len = c.sampleRate * secs;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  }
  return buf;
}

export function unlock() {
  if (ctx) { // iOS also reports 'interrupted' after a call or a trip to another app
    if (ctx.state !== 'running' && !document.hidden) void ctx.resume(); return; }
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
  verb = ctx.createConvolver(); verb.buffer = impulse(ctx, 3.2);
  const vg = ctx.createGain(); vg.gain.value = 0.35; verb.connect(vg); vg.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = musicOn ? 0.5 : 0; musicBus.connect(master); musicBus.connect(verb);
  sfxBus = ctx.createGain(); sfxBus.gain.value = sfxOn ? 0.9 : 0; sfxBus.connect(master);
  const sv = ctx.createGain(); sv.gain.value = 0.25; sfxBus.connect(sv); sv.connect(verb);
  startMusic();
}

/** Silence everything while the tab or app is in the background. */
export function pauseAudio(hidden: boolean) { if (ctx) void (hidden ? ctx.suspend() : ctx.resume()); }

export function setMusic(on: boolean) {
  musicOn = on; writeStore('upend.music', on ? '1' : '0');
  if (ctx) musicBus.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.2);
}
export function setSfx(on: boolean) {
  sfxOn = on; writeStore('upend.sfx', on ? '1' : '0');
  if (ctx) sfxBus.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.05);
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function tone(bus: AudioNode, f: number, t: number, dur: number, vol: number, type: OscillatorType = 'sine', attack = 0.01, cutoff = 6000) {
  const c = ctx!;
  const o = c.createOscillator(); o.type = type; o.frequency.value = f;
  const g = c.createGain();
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(lp); lp.connect(g); g.connect(bus);
  o.start(t); o.stop(t + dur + 0.05);
  return o;
}

function noise(bus: AudioNode, t: number, dur: number, vol: number, type: BiquadFilterType, freq: number, q = 1) {
  const c = ctx!;
  const len = Math.ceil(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(bus);
  src.start(t);
}

// --- music: D minor-ish progression, pads + a sparse glassy arpeggio + low pulse ---
const CHORDS = [
  [50, 57, 62, 65], // Dm
  [46, 53, 58, 62], // Bb
  [48, 55, 60, 64], // C
  [45, 52, 57, 61], // A
];
const BAR = 4.8;
let bar = 0;
function scheduleBar(t: number) {
  const ch = CHORDS[bar % CHORDS.length];
  for (const n of ch) {
    for (const det of [-6, 6]) {
      const o = tone(musicBus, midi(n) * Math.pow(2, det / 1200), t, BAR + 1.2, 0.035, 'sawtooth', 1.4, 900);
      void o;
    }
  }
  tone(musicBus, midi(ch[0] - 12), t, BAR, 0.12, 'sine', 0.4, 400);
  // arpeggio, sparse and slightly random but deterministic per bar
  const arp = [ch[1] + 12, ch[2] + 12, ch[3] + 12, ch[2] + 24, ch[3] + 12, ch[1] + 24];
  for (let i = 0; i < 8; i++) {
    if ((bar * 7 + i * 3) % 5 === 0) continue;
    tone(musicBus, midi(arp[(i + bar) % arp.length]), t + i * (BAR / 8), 1.4, 0.05, 'triangle', 0.005, 3500);
  }
  // heartbeat pulse
  for (let i = 0; i < 4; i++) tone(musicBus, 52, t + i * (BAR / 4), 0.35, 0.16, 'sine', 0.005, 200);
  bar++;
}
function startMusic() {
  if (!ctx) return;
  let next = ctx.currentTime + 0.2;
  const loop = () => {
    if (!ctx) return;
    while (next < ctx.currentTime + 2.5) { scheduleBar(next); next += BAR; }
  };
  loop();
  clearInterval(musicTimer);
  musicTimer = window.setInterval(loop, 500);
}

export const sfx = {
  roll(upright: boolean) {
    if (!ctx) return; const t = ctx.currentTime;
    const v = 1 + (Math.random() - 0.5) * 0.12;
    tone(sfxBus, (upright ? 70 : 95) * v, t, 0.2, 0.35, 'sine', 0.003, 600);
    tone(sfxBus, (upright ? 140 : 190) * v, t, 0.06, 0.08, 'triangle', 0.001, 2400);
    noise(sfxBus, t, 0.08, 0.12, 'lowpass', 900);
  },
  shard() {
    if (!ctx) return; const t = ctx.currentTime;
    tone(sfxBus, 160, t, 0.12, 0.22, 'sine', 0.003, 900);
    noise(sfxBus, t, 0.05, 0.06, 'bandpass', 2000);
  },
  gem() {
    if (!ctx) return; const t = ctx.currentTime;
    [81, 86, 90].forEach((n, i) => tone(sfxBus, midi(n), t + i * 0.055, 0.35, 0.13, 'triangle'));
  },
  click(group: number) {
    if (!ctx) return; const t = ctx.currentTime;
    const base = [76, 79, 83][group % 3];
    tone(sfxBus, midi(base), t, 0.3, 0.18, 'triangle');
    tone(sfxBus, midi(base + 7), t + 0.06, 0.4, 0.14, 'triangle');
    noise(sfxBus, t, 0.03, 0.15, 'highpass', 3000);
  },
  bridge(open: boolean) {
    if (!ctx) return; const t = ctx.currentTime;
    const o = tone(sfxBus, open ? 180 : 420, t, 0.45, 0.12, 'sawtooth', 0.02, 1400);
    o.frequency.exponentialRampToValueAtTime(open ? 420 : 160, t + 0.4);
  },
  crack() {
    if (!ctx) return; const t = ctx.currentTime;
    for (let i = 0; i < 5; i++) noise(sfxBus, t + i * 0.03, 0.12, 0.25, 'highpass', 2500 + i * 900, 3);
    tone(sfxBus, 1800, t, 0.3, 0.06, 'square', 0.001, 5000);
  },
  fall() {
    if (!ctx) return; const t = ctx.currentTime;
    const o = tone(sfxBus, 420, t, 0.9, 0.16, 'sine', 0.01, 2000);
    o.frequency.exponentialRampToValueAtTime(60, t + 0.85);
    noise(sfxBus, t, 0.8, 0.08, 'bandpass', 600, 0.6);
  },
  warp() {
    if (!ctx) return; const t = ctx.currentTime;
    const o = tone(sfxBus, 900, t, 0.35, 0.12, 'sine', 0.005, 6000);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.28);
    const o2 = tone(sfxBus, 160, t + 0.3, 0.4, 0.12, 'sine', 0.005, 6000);
    o2.frequency.exponentialRampToValueAtTime(1100, t + 0.6);
    tone(sfxBus, midi(88), t + 0.55, 0.5, 0.06, 'triangle');
  },
  bump() {
    // soft "uh-uh": two quick falling notes and a felt thud, friendly rather than a buzzer
    if (!ctx) return; const t = ctx.currentTime;
    tone(sfxBus, midi(69), t, 0.12, 0.07, 'triangle', 0.004, 2600);
    tone(sfxBus, midi(64), t + 0.1, 0.16, 0.07, 'triangle', 0.004, 2200);
    tone(sfxBus, 110, t, 0.12, 0.12, 'sine', 0.003, 400);
  },
  /** Glass won't take the block upright: a light glassy tink on top of the soft "uh-uh". */
  tink() {
    if (!ctx) return; const t = ctx.currentTime;
    tone(sfxBus, midi(96), t, 0.25, 0.03, 'sine', 0.001, 9000);
    tone(sfxBus, midi(103), t + 0.04, 0.2, 0.02, 'sine', 0.001, 9000);
  },
  /** Ice: a light, airy glide for each extra roll, rising a little each time. */
  slide(k: number) {
    if (!ctx) return; const t = ctx.currentTime;
    noise(sfxBus, t, 0.16, 0.07, 'bandpass', 2600 + k * 350, 2.5);
    tone(sfxBus, midi(84 + Math.min(k, 6) * 2), t, 0.18, 0.025, 'sine', 0.01, 8000);
  },
  split() {
    if (!ctx) return; const t = ctx.currentTime;
    const o = tone(sfxBus, 300, t, 0.5, 0.15, 'sawtooth', 0.005, 3000);
    o.frequency.exponentialRampToValueAtTime(1200, t + 0.3);
    tone(sfxBus, midi(86), t + 0.1, 0.6, 0.1, 'triangle');
  },
  merge() {
    if (!ctx) return; const t = ctx.currentTime;
    tone(sfxBus, midi(74), t, 0.4, 0.14, 'triangle');
    tone(sfxBus, midi(81), t + 0.08, 0.6, 0.14, 'triangle');
    tone(sfxBus, 90, t, 0.25, 0.3, 'sine', 0.003, 500);
  },
  win() {
    if (!ctx) return; const t = ctx.currentTime;
    // rising D-major arpeggio, then a soft shimmer tail
    [62, 66, 69, 74, 78, 81, 86].forEach((n, i) => {
      tone(sfxBus, midi(n), t + i * 0.075, 0.55, 0.1, 'triangle', 0.006, 4800);
      tone(sfxBus, midi(n + 12), t + i * 0.075 + 0.02, 0.4, 0.025, 'sine', 0.006, 6000);
    });
    const e = t + 7 * 0.075;
    [74, 81, 86, 90].forEach(n => tone(sfxBus, midi(n), e, 0.65, 0.07, 'sine', 0.02, 6000));
    [93, 98, 102].forEach((n, i) => tone(sfxBus, midi(n), e + 0.05 + i * 0.07, 0.4, 0.025, 'sine', 0.01, 8000));
    const o = tone(sfxBus, 90, t, 0.7, 0.2, 'sine', 0.01, 400);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.6);
  },
  ui() {
    if (!ctx) return; const t = ctx.currentTime;
    tone(sfxBus, midi(88), t, 0.07, 0.045, 'sine', 0.002, 5000);
    tone(sfxBus, midi(95), t + 0.012, 0.05, 0.015, 'sine', 0.002, 6000);
  },
};
