// Generates AuxDuel's built-in fallback tracks: original, procedurally synthesised loops.
// No samples, no copyrighted audio. Run: npm run audio
import fs from "node:fs";
import path from "node:path";

const SR = 22050;

type Voice = (t: number) => number;

function render(seconds: number, write: (buf: Float32Array) => void): Float32Array {
  const buf = new Float32Array(Math.round(seconds * SR));
  write(buf);
  return buf;
}

function add(buf: Float32Array, start: number, dur: number, gain: number, voice: Voice) {
  const s0 = Math.round(start * SR);
  const n = Math.round(dur * SR);
  for (let i = 0; i < n && s0 + i < buf.length; i++) buf[s0 + i] += gain * voice(i / SR);
}

let seed = 1234567;
function noise() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return (seed / 0x7fffffff) * 2 - 1;
}

const kick: Voice = (t) => {
  const f = 45 + 80 * Math.exp(-t * 30);
  return Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 9);
};
const clap: Voice = (t) => noise() * Math.exp(-t * 28) * (t < 0.01 || (t > 0.012 && t < 0.02) || t > 0.022 ? 1 : 0.3);
let last = 0;
const hat: Voice = (t) => {
  const n = noise();
  const hp = n - last;
  last = n;
  return hp * 0.5 * Math.exp(-t * 60);
};
const rim: Voice = (t) => (Math.sin(2 * Math.PI * 820 * t) * 0.6 + noise() * 0.4) * Math.exp(-t * 45);
const bass = (f: number): Voice => (t) => Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 3.5) * Math.min(1, t * 200);
const logDrum =
  (f: number): Voice =>
  (t) => {
    const glide = f * (1 + 0.6 * Math.exp(-t * 60));
    const x = Math.sin(2 * Math.PI * glide * t) * Math.exp(-t * 4.2);
    return Math.tanh(2.2 * x);
  };
const keys =
  (freqs: number[], decay: number): Voice =>
  (t) =>
    freqs.reduce(
      (s, f) => s + Math.sin(2 * Math.PI * f * t) * 0.6 + Math.sin(4 * Math.PI * f * t) * 0.18,
      0,
    ) *
    Math.exp(-t * decay) *
    Math.min(1, t * 60);

const N = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const chord = (...m: number[]) => m.map(N);

function normalize(buf: Float32Array, peak = 0.85) {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  const g = max > 0 ? peak / max : 1;
  for (let i = 0; i < buf.length; i++) buf[i] *= g;
  // short fades so the loop point never clicks
  const fade = Math.round(0.01 * SR);
  for (let i = 0; i < fade; i++) {
    buf[i] *= i / fade;
    buf[buf.length - 1 - i] *= i / fade;
  }
}

function wav(buf: Float32Array): Buffer {
  const data = Buffer.alloc(buf.length * 2);
  buf.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36); // chunk id: without it browsers can't find the samples (NotSupportedError)
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

// "Lagos Night" — afrobeats-flavoured groove, 104 BPM, 4 bars, 3+3+2 percussion.
function lagosNight(): Float32Array {
  const bpm = 104;
  const step = 60 / bpm / 4;
  const bars = 4;
  const prog = [chord(57, 60, 64), chord(53, 57, 60), chord(48, 52, 55), chord(55, 59, 62)]; // Am F C G
  const roots = [N(45), N(41), N(48), N(43)];
  return render(bars * 16 * step, (b) => {
    for (let bar = 0; bar < bars; bar++) {
      const o = bar * 16 * step;
      for (const s of [0, 7, 8, 11]) add(b, o + s * step, 0.45, 0.9, kick);
      for (const s of [4, 12]) add(b, o + s * step, 0.25, 0.45, clap);
      for (const s of [0, 3, 6, 10, 12]) add(b, o + s * step, 0.08, 0.35, rim);
      for (let s = 0; s < 16; s++) add(b, o + s * step, 0.06, s % 2 ? 0.25 : 0.4, hat);
      for (const s of [0, 3, 6, 10]) add(b, o + s * step, step * 2.5, 0.55, bass(roots[bar]));
      for (const s of [2, 6, 10, 14]) add(b, o + s * step, step * 1.6, 0.12, keys(prog[bar], 7));
    }
  });
}

// "Log Drum" — amapiano-flavoured groove, 112 BPM, 4 bars, log-drum bass + long piano chords.
function logDrumLoop(): Float32Array {
  const bpm = 112;
  const step = 60 / bpm / 4;
  const bars = 4;
  const prog = [chord(62, 65, 69, 72), chord(55, 59, 62, 65), chord(60, 64, 67, 71), chord(57, 60, 64, 67)]; // Dm7 G7 Cmaj7 Am7
  const logNotes = [
    [N(38), N(38), N(45), N(41), N(38), N(43)],
    [N(43), N(43), N(50), N(47), N(43), N(45)],
    [N(36), N(36), N(43), N(40), N(36), N(38)],
    [N(45), N(45), N(40), N(43), N(45), N(47)],
  ];
  return render(bars * 16 * step, (b) => {
    for (let bar = 0; bar < bars; bar++) {
      const o = bar * 16 * step;
      for (const s of [0, 4, 8, 12]) add(b, o + s * step, 0.35, 0.55, kick);
      for (const s of [4, 12]) add(b, o + s * step, 0.25, 0.4, clap);
      for (let s = 0; s < 16; s++) add(b, o + s * step, 0.05, s % 4 === 2 ? 0.45 : 0.22, hat);
      [0, 3, 6, 10, 11, 14].forEach((s, i) => add(b, o + s * step, 0.42, 0.7, logDrum(logNotes[bar][i])));
      add(b, o, 16 * step, 0.1, keys(prog[bar], 0.9));
      add(b, o + 8 * step, 8 * step, 0.06, keys(prog[bar].map((f) => f * 2), 2));
    }
  });
}

const outDir = path.resolve(process.cwd(), "public/audio");
fs.mkdirSync(outDir, { recursive: true });
for (const [name, gen] of [
  ["lagos-night-loop.wav", lagosNight],
  ["log-drum-loop.wav", logDrumLoop],
] as const) {
  const buf = gen();
  normalize(buf);
  fs.writeFileSync(path.join(outDir, name), wav(buf));
  console.log(`wrote public/audio/${name} (${(buf.length / SR).toFixed(1)} s)`);
}
