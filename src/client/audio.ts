// All sound is synthesized with the Web Audio API (jsfxr-style blips, thuds
// and jingles), so there are no audio files to download or license.

type Wave = OscillatorType;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

const prefs = {
  sfx: readPref('qp.sfx', true),
  music: readPref('qp.music', true),
};

function readPref(key: string, def: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? def : v === '1';
  } catch { return def; }
}
function writePref(key: string, v: boolean) {
  try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* private mode */ }
}

/** Call from a user gesture to unlock audio on mobile browsers. */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = prefs.sfx ? 0.9 : 0;
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0;
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

/**
 * Pause all sound while the app is in the background, and wake it up again.
 * Phones otherwise keep the music playing after you switch apps, and iOS can leave
 * the context "interrupted" after a call until something resumes it.
 */
export function setAudioPaused(paused: boolean) {
  if (!ctx) return;
  if (paused) { if (ctx.state === 'running') void ctx.suspend(); }
  else if (ctx.state !== 'running') void ctx.resume();
}

export function sfxEnabled() { return prefs.sfx; }
export function musicEnabled() { return prefs.music; }

export function setSfx(on: boolean) {
  prefs.sfx = on;
  writePref('qp.sfx', on);
  if (sfxBus && ctx) sfxBus.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.02);
}

export function setMusic(on: boolean) {
  prefs.music = on;
  writePref('qp.music', on);
  if (on) startMusic(currentMood); else stopMusic();
}

interface ToneOpts {
  wave?: Wave;
  freq: number;
  to?: number;
  dur: number;
  vol?: number;
  delay?: number;
  attack?: number;
  curve?: 'exp' | 'lin';
  bus?: 'sfx' | 'music';
}

function tone(o: ToneOpts) {
  if (!ctx || !sfxBus || !musicBus) return;
  const t0 = ctx.currentTime + (o.delay ?? 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.wave ?? 'square';
  osc.frequency.setValueAtTime(o.freq, t0);
  if (o.to) {
    if (o.curve === 'lin') osc.frequency.linearRampToValueAtTime(o.to, t0 + o.dur);
    else osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t0 + o.dur);
  }
  const vol = o.vol ?? 0.2;
  const atk = o.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + atk);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  osc.connect(g).connect(o.bus === 'music' ? musicBus : sfxBus);
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.02);
}

function noise(dur: number, vol: number, freq: number, q = 1, delay = 0, sweepTo?: number) {
  if (!ctx || !sfxBus || !noiseBuf) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, t0);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(sfxBus);
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + dur + 0.02);
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export const sfx = {
  click() { tone({ wave: 'square', freq: 660, to: 880, dur: 0.05, vol: 0.08 }); },
  hover() { tone({ wave: 'sine', freq: 900, dur: 0.03, vol: 0.03 }); },
  hop() {
    const f = rnd(280, 340);
    tone({ wave: 'sine', freq: f, to: f * 2.6, dur: 0.14, vol: 0.22 });
    tone({ wave: 'triangle', freq: f * 2, to: f * 3.2, dur: 0.1, vol: 0.06, delay: 0.02 });
  },
  land() {
    tone({ wave: 'sine', freq: 180, to: 70, dur: 0.12, vol: 0.25 });
    noise(0.06, 0.08, 1200, 0.8);
  },
  jump() {
    tone({ wave: 'square', freq: 300, to: 1200, dur: 0.22, vol: 0.12 });
    tone({ wave: 'sine', freq: 600, to: 1500, dur: 0.18, vol: 0.1, delay: 0.05 });
  },
  wallWhoosh() { noise(0.25, 0.12, 400, 1.2, 0, 3000); },
  wallThud() {
    tone({ wave: 'sine', freq: 120, to: 40, dur: 0.35, vol: 0.5 });
    tone({ wave: 'square', freq: 90, to: 50, dur: 0.12, vol: 0.12 });
    noise(0.18, 0.3, 300, 0.7);
    noise(0.08, 0.15, 2500, 2, 0.01);
  },
  invalid() {
    tone({ wave: 'square', freq: 220, to: 160, dur: 0.12, vol: 0.12 });
    tone({ wave: 'square', freq: 160, to: 110, dur: 0.16, vol: 0.12, delay: 0.12 });
  },
  select() { tone({ wave: 'triangle', freq: 520, to: 780, dur: 0.08, vol: 0.12 }); },
  rotate() { tone({ wave: 'triangle', freq: 400, to: 600, dur: 0.06, vol: 0.1 }); },
  yourTurn() {
    tone({ wave: 'triangle', freq: 880, dur: 0.18, vol: 0.18 });
    tone({ wave: 'triangle', freq: 1320, dur: 0.3, vol: 0.14, delay: 0.09 });
  },
  tick() { tone({ wave: 'square', freq: 1800, dur: 0.03, vol: 0.06 }); },
  tickUrgent() { tone({ wave: 'square', freq: 2200, to: 1600, dur: 0.06, vol: 0.12 }); },
  heartbeat() {
    tone({ wave: 'sine', freq: 70, to: 45, dur: 0.14, vol: 0.5 });
    tone({ wave: 'sine', freq: 65, to: 40, dur: 0.16, vol: 0.4, delay: 0.2 });
  },
  danger() {
    for (let i = 0; i < 3; i++) {
      tone({ wave: 'sawtooth', freq: 500, to: 900, dur: 0.14, vol: 0.07, delay: i * 0.16, curve: 'lin' });
    }
  },
  emote() {
    tone({ wave: 'sine', freq: 500, to: 1400, dur: 0.1, vol: 0.18 });
    tone({ wave: 'sine', freq: 1400, to: 1800, dur: 0.06, vol: 0.08, delay: 0.08 });
  },
  win() {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => {
      tone({ wave: 'square', freq: f, dur: i === notes.length - 1 ? 0.7 : 0.14, vol: 0.12, delay: i * 0.11 });
      tone({ wave: 'triangle', freq: f / 2, dur: 0.14, vol: 0.12, delay: i * 0.11 });
    });
    noise(0.6, 0.1, 6000, 0.5, 0.77);
  },
  lose() {
    [392, 370, 349, 262].forEach((f, i) => {
      tone({ wave: 'triangle', freq: f, to: i === 3 ? f * 0.8 : undefined, dur: i === 3 ? 0.6 : 0.22, vol: 0.16, delay: i * 0.24 });
    });
  },
  timeout() {
    tone({ wave: 'sawtooth', freq: 600, to: 200, dur: 0.4, vol: 0.1 });
  },
  start() {
    [392, 523, 659, 784].forEach((f, i) => tone({ wave: 'square', freq: f, dur: 0.1, vol: 0.1, delay: i * 0.08 }));
  },
  /** Tape-rewind warble for an undo. */
  rewind() {
    for (let i = 0; i < 6; i++) {
      tone({ wave: 'sawtooth', freq: 1400 - i * 150, to: 500 - i * 50, dur: 0.07, vol: 0.06, delay: i * 0.06 });
    }
    noise(0.45, 0.12, 5000, 1.5, 0, 600);
    tone({ wave: 'triangle', freq: 300, to: 900, dur: 0.18, vol: 0.14, delay: 0.42 });
  },
  /** Someone asks to undo. */
  undoAsk() {
    tone({ wave: 'triangle', freq: 660, to: 990, dur: 0.12, vol: 0.14 });
    tone({ wave: 'triangle', freq: 990, to: 1320, dur: 0.16, vol: 0.12, delay: 0.14 });
  },
  /** An undo request was turned down. */
  nope() {
    tone({ wave: 'square', freq: 330, to: 240, dur: 0.14, vol: 0.1 });
    tone({ wave: 'square', freq: 240, to: 150, dur: 0.24, vol: 0.1, delay: 0.15 });
  },
  /** XP bar filling, one blip per step. */
  xpTick(step: number) { tone({ wave: 'sine', freq: 600 + step * 40, dur: 0.04, vol: 0.06 }); },
  levelUp() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => {
      tone({ wave: 'square', freq: f, dur: i === 4 ? 0.45 : 0.1, vol: 0.1, delay: i * 0.08 });
      tone({ wave: 'triangle', freq: f * 2, dur: 0.08, vol: 0.05, delay: i * 0.08 + 0.02 });
    });
  },
  /** A cosmetic pops out of its gift box. */
  unlock() {
    noise(0.18, 0.2, 2500, 0.8);
    [1047, 1319, 1568, 2093].forEach((f, i) => tone({ wave: 'sine', freq: f, dur: 0.18, vol: 0.09, delay: 0.12 + i * 0.07 }));
  },
  /** A pawn grumbles after a wall cuts its path. */
  grumble() {
    tone({ wave: 'sawtooth', freq: 160, to: 110, dur: 0.18, vol: 0.08 });
    tone({ wave: 'sawtooth', freq: 140, to: 90, dur: 0.22, vol: 0.08, delay: 0.16 });
  },
  /** Sly slide-whistle for a taunt. */
  taunt() {
    tone({ wave: 'sine', freq: 500, to: 1100, dur: 0.18, vol: 0.14, curve: 'lin' });
    tone({ wave: 'sine', freq: 1100, to: 700, dur: 0.14, vol: 0.12, delay: 0.18, curve: 'lin' });
  },
  /** The same emote three or more times in a row. */
  combo(n: number) {
    const base = 660 * Math.pow(1.06, Math.min(6, n - 3));
    [1, 1.25, 1.5, 2].forEach((m, i) => tone({ wave: 'square', freq: base * m, dur: 0.09, vol: 0.09, delay: i * 0.06 }));
    noise(0.25, 0.12, 4000, 0.6, 0.2);
  },
  /** A sticker leaves the thrower's hand. */
  toss() {
    noise(0.3, 0.1, 600, 1.5, 0, 2400);
    tone({ wave: 'sine', freq: 300, to: 700, dur: 0.25, vol: 0.06 });
  },
  /** ...and lands on someone's card. */
  splat(kind: 'tomato' | 'poop') {
    noise(0.22, 0.45, 700, 0.6, 0, 180);
    noise(0.12, 0.2, 2400, 1.2, 0.02);
    tone({ wave: 'sine', freq: 220, to: 60, dur: 0.2, vol: 0.3 });
    if (kind === 'poop') {
      for (let i = 0; i < 4; i++) tone({ wave: 'sawtooth', freq: 95 - i * 6, to: 70, dur: 0.07, vol: 0.07, delay: 0.18 + i * 0.07 });
    } else {
      tone({ wave: 'triangle', freq: 900, to: 300, dur: 0.12, vol: 0.06, delay: 0.12 });
    }
  },
  confettiPop() { noise(0.12, 0.25, 3000, 0.6); tone({ wave: 'sine', freq: 200, to: 900, dur: 0.1, vol: 0.15 }); },
};

/** Short vibration on phones, for extra punch. */
export function buzz(pattern: number | number[]) {
  try { if (prefs.sfx) navigator.vibrate?.(pattern); } catch { /* unsupported */ }
}

// ------------------------------------------------------------------ music

type Mood = 'menu' | 'game' | 'tense';
let currentMood: Mood = 'menu';
let musicTimer: number | null = null;
let nextNoteTime = 0;
let step = 0;

const SCALE = [0, 2, 4, 7, 9]; // major pentatonic
const PROGS: Record<Mood, number[]> = {
  menu: [0, 5, 3, 4],
  game: [0, 3, 5, 4],
  tense: [0, 1, 0, 1],
};
const BPM: Record<Mood, number> = { menu: 112, game: 120, tense: 144 };

function midi(n: number) { return 440 * 2 ** ((n - 69) / 12); }

function scheduleMusic() {
  if (!ctx) return;
  const spb = 60 / BPM[currentMood] / 2; // eighth notes
  while (nextNoteTime < ctx.currentTime + 0.2) {
    const bar = Math.floor(step / 8) % 4;
    const root = 48 + PROGS[currentMood][bar] * (currentMood === 'tense' ? 1 : 1);
    const delay = nextNoteTime - ctx.currentTime;
    const s = step % 8;
    if (s === 0 || s === 4) {
      tone({ wave: 'triangle', freq: midi(root - 12), dur: spb * 1.6, vol: 0.12, delay, bus: 'music' });
    }
    if (s % 2 === 1 || currentMood === 'tense') {
      const deg = SCALE[(step * 3 + bar) % SCALE.length];
      tone({ wave: 'square', freq: midi(root + 12 + deg), dur: spb * 0.6, vol: 0.025, delay, bus: 'music' });
    }
    if (s === 2 || s === 6) noiseTick(delay);
    nextNoteTime += spb;
    step++;
  }
}

function noiseTick(delay: number) {
  if (!ctx || !musicBus || !noiseBuf) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 7000;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.05, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
  src.connect(f).connect(g).connect(musicBus);
  src.start(t0);
  src.stop(t0 + 0.06);
}

export function startMusic(mood: Mood) {
  currentMood = mood;
  if (!prefs.music || !ctx || !musicBus) return;
  musicBus.gain.setTargetAtTime(mood === 'menu' ? 0.5 : 0.4, ctx.currentTime, 0.3);
  if (musicTimer !== null) return;
  nextNoteTime = ctx.currentTime + 0.05;
  musicTimer = window.setInterval(scheduleMusic, 50);
}

export function setMood(mood: Mood) {
  if (mood === currentMood) return;
  currentMood = mood;
  step = Math.floor(step / 8) * 8;
}

export function stopMusic() {
  if (musicTimer !== null) { clearInterval(musicTimer); musicTimer = null; }
  if (ctx && musicBus) musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
}
