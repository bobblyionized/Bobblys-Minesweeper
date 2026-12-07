/** Tiny WebAudio synth: every sound is generated, no audio files. */
let ac: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.6;

function ctx(): AudioContext | null {
  if (!ac) {
    try {
      ac = new AudioContext();
      master = ac.createGain();
      master.gain.value = volume;
      master.connect(ac.destination);
    } catch { return null; }
  }
  if (ac.state === 'suspended') void ac.resume();
  return ac;
}

export function setVolume(v: number) {
  volume = v;
  if (master) master.gain.value = v;
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, slide = 0, delay = 0) {
  const a = ctx();
  if (!a || !master || volume <= 0) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, gain: number, cutoff: number) {
  const a = ctx();
  if (!a || !master || volume <= 0) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = cutoff;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master);
  src.start();
}

export const sfx = {
  unlock() { ctx(); },
  reveal(n: number) { tone(420 + Math.min(n, 30) * 18, 0.08, 'triangle', 0.18, 160); },
  bigReveal() { tone(520, 0.12, 'triangle', 0.16, 300); tone(780, 0.14, 'triangle', 0.12, 200, 0.05); },
  flag() { tone(660, 0.07, 'square', 0.07, -120); },
  unflag() { tone(440, 0.07, 'square', 0.06, -160); },
  jump() { tone(300, 0.12, 'sine', 0.12, 260); },
  hurt() { tone(220, 0.15, 'sawtooth', 0.1, -120); },
  fall() { tone(500, 0.6, 'sine', 0.12, -420); },
  explode() { noise(0.7, 0.9, 900); tone(90, 0.5, 'sine', 0.4, -50); },
  tick() { tone(880, 0.05, 'sine', 0.08); },
  go() { tone(660, 0.1, 'triangle', 0.15); tone(990, 0.16, 'triangle', 0.15, 0, 0.1); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.16, 0, i * 0.11)); },
  lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.3, 'triangle', 0.14, 0, i * 0.16)); },
  click() { tone(600, 0.04, 'triangle', 0.08); },
  watcher() { tone(180, 0.25, 'square', 0.06, 40); },
};
