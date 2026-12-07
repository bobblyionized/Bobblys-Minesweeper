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

// ---------------------------------------------------------------------------
// Music: generated loops. A calm one in the lobby, a tenser one during rounds.

type Track = { bpm: number; chords: number[][]; bass: boolean };
const TRACKS: Record<'lobby' | 'round', Track> = {
  lobby: { bpm: 70, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]], bass: false },
  round: { bpm: 112, chords: [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]], bass: true },
};
let musicGain: GainNode | null = null;
let musicVolume = 0.35;
let track: 'lobby' | 'round' | null = null;
let wanted: 'lobby' | 'round' | null = null;
let musicStep = 0;
let musicNext = 0;
let musicTimer: ReturnType<typeof setInterval> | null = null;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function note(a: AudioContext, freq: number, at: number, dur: number, type: OscillatorType, gain: number, attack = 0.02) {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(musicGain!);
  o.start(at);
  o.stop(at + dur + 0.05);
}

function scheduleMusic() {
  const a = ac;
  if (!a || !musicGain || !track || a.state !== 'running') return;
  const t = TRACKS[track];
  const eighth = 60 / t.bpm / 2;
  if (musicNext < a.currentTime) musicNext = a.currentTime + 0.05;
  while (musicNext < a.currentTime + 0.35) {
    const chord = t.chords[Math.floor(musicStep / 8) % t.chords.length];
    if (musicStep % 8 === 0) for (const n of chord) note(a, midi(n - 12), musicNext, eighth * 8, 'sine', 0.05, 0.4);
    note(a, midi(chord[musicStep % chord.length] + 12), musicNext, eighth * 1.6, 'triangle', track === 'round' ? 0.035 : 0.03);
    if (t.bass) note(a, midi(chord[0] - 24), musicNext, eighth * 0.8, 'square', 0.025, 0.005);
    musicNext += eighth;
    musicStep++;
  }
}

export function setMusicVolume(v: number) {
  musicVolume = v;
  if (musicGain && ac) musicGain.gain.setTargetAtTime(track ? v * 0.8 : 0, ac.currentTime, 0.3);
}

/** Switches the music loop, fading between them. Starts after the first click (browsers need one). */
export function setMusic(next: 'lobby' | 'round') {
  if (next === wanted || !ac || !master) return;
  wanted = next;
  if (!musicGain) {
    musicGain = ac.createGain();
    musicGain.gain.value = 0;
    musicGain.connect(master);
    musicTimer ??= setInterval(scheduleMusic, 100);
  }
  const g = musicGain.gain, now = ac.currentTime;
  g.cancelScheduledValues(now);
  g.setTargetAtTime(0, now, 0.15);
  setTimeout(() => {
    if (wanted !== next) return;
    track = next;
    musicStep = 0;
    musicNext = 0;
    if (ac && musicGain) musicGain.gain.setTargetAtTime(musicVolume * 0.8, ac.currentTime, 0.6);
  }, 450);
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
