// Web Audio で合成するオルゴール BGM と効果音（音声ファイル不要）

let ctx = null;
let master = null;
let musicBus = null;
let sfxBus = null;
let reverb = null;
let muted = localStorage.getItem("yumehitsuji_mute") === "1";
let current = null; // 再生中の曲
let timer = null;

export function isMuted() {
  return muted;
}

export function ensureAudio() {
  if (ctx) {
    if (ctx.state === "suspended") ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 3;
  master.connect(comp).connect(ctx.destination);
  reverb = ctx.createConvolver();
  reverb.buffer = impulse(2.8, 2.6);
  const wet = ctx.createGain();
  wet.gain.value = 0.42;
  reverb.connect(wet).connect(master);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0.5;
  musicBus.connect(master);
  musicBus.connect(reverb);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = 0.75;
  sfxBus.connect(master);
  const sfxSend = ctx.createGain();
  sfxSend.gain.value = 0.25;
  sfxBus.connect(sfxSend).connect(reverb);
}

export function toggleMute() {
  muted = !muted;
  localStorage.setItem("yumehitsuji_mute", muted ? "1" : "0");
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.05);
  return muted;
}

function impulse(sec, decay) {
  const len = Math.floor(ctx.sampleRate * sec);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

/** オルゴールの一音 */
function boxNote(midi, t, vel = 0.3, bus = musicBus, detune = 0) {
  const f = mtof(midi);
  const parts = [
    [1, 1, 1.8],
    [2, 0.28, 0.7],
    [3.0, 0.12, 0.35],
    [5.4, 0.06, 0.18],
  ];
  for (const [mul, amp, dec] of parts) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = f * mul;
    o.detune.value = detune;
    const g = ctx.createGain();
    env(g, t, 0.004, vel * amp, dec);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dec + 0.1);
  }
}

function softBass(midi, t, dur, vel = 0.18) {
  const o = ctx.createOscillator();
  o.type = "triangle";
  o.frequency.value = mtof(midi);
  const g = ctx.createGain();
  env(g, t, 0.03, vel, dur);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 600;
  o.connect(lp).connect(g).connect(musicBus);
  o.start(t);
  o.stop(t + dur + 0.1);
}

function pad(midis, t, dur, vel = 0.05, dark = false) {
  for (const m of midis) {
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = dark ? "sawtooth" : "triangle";
      o.frequency.value = mtof(m);
      o.detune.value = det;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = dark ? 500 : 1400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vel, t + dur * 0.4);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      o.connect(lp).connect(g).connect(musicBus);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }
}

// ---------------------------------------------------------------- 作曲

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
const SONGS = {
  title: { root: 65, scale: "major", meter: 3, bpm: 78, prog: [0, 5, 3, 4, 0, 3, 4, 0], seed: 11, pad: true },
  bedroom: { root: 68, scale: "major", meter: 4, bpm: 66, prog: [0, 3, 5, 4, 0, 3, 1, 4], seed: 5, sparse: true, pad: true },
  floor0: { root: 65, scale: "major", meter: 3, bpm: 96, prog: [0, 5, 3, 4, 0, 3, 4, 0], seed: 21 },
  floor1: { root: 63, scale: "major", meter: 3, bpm: 116, prog: [0, 4, 5, 2, 3, 0, 3, 4], seed: 34 },
  floor2: { root: 67, scale: "major", meter: 4, bpm: 104, prog: [0, 3, 0, 4, 5, 3, 4, 0], seed: 48 },
  floor3: { root: 69, scale: "minor", meter: 3, bpm: 98, prog: [0, 5, 2, 6, 0, 3, 4, 0], seed: 57, pad: true },
  floor4: { root: 60, scale: "minor", meter: 4, bpm: 86, prog: [0, 5, 3, 6, 0, 5, 6, 4], seed: 63, pad: true },
  floor5: { root: 72, scale: "major", meter: 4, bpm: 124, prog: [0, 4, 5, 3, 0, 4, 3, 4], seed: 77 },
  good: { root: 65, scale: "major", meter: 3, bpm: 72, prog: [0, 3, 5, 4, 0, 3, 4, 0], seed: 91, pad: true },
  bad: { root: 62, scale: "minor", meter: 3, bpm: 60, prog: [0, 5, 3, 4, 0, 3, 4, 0], seed: 93, pad: true, sparse: true },
};

function lcg(seed) {
  let x = seed * 9301 + 49297;
  return () => ((x = (x * 9301 + 49297) % 233280) / 233280);
}

function compose(def, nightmare) {
  const scale = SCALES[nightmare ? "minor" : def.scale];
  const r = lcg(def.seed);
  const notes = []; // {beat, midi, vel, kind}
  const deg = (d, oct = 0) => def.root + scale[((d % 7) + 7) % 7] + 12 * (Math.floor(d / 7) + oct);
  let prev = 7 + 2; // 旋律の現在位置（音階インデックス）
  def.prog.forEach((ch, bar) => {
    const base = bar * def.meter;
    const chordIdx = [ch, ch + 2, ch + 4];
    notes.push({ beat: base, midi: deg(ch, -2), kind: "bass", dur: def.meter });
    if (def.pad || nightmare) notes.push({ beat: base, midi: chordIdx.map((c) => deg(c, -1)), kind: "pad", dur: def.meter });
    // 伴奏アルペジオ
    for (let b = 0; b < def.meter * 2; b++) {
      if (def.sparse && b % 2) continue;
      const c = chordIdx[[0, 1, 2, 1, 0, 2, 1, 2][b % 8]];
      notes.push({ beat: base + b / 2, midi: deg(c, 0), vel: 0.11, kind: "arp" });
    }
    // 旋律
    const last = bar === def.prog.length - 1;
    for (let b = 0; b < def.meter; b++) {
      const strong = b === 0;
      if (!strong && r() < (def.sparse ? 0.45 : 0.18)) continue;
      let target;
      if (last && b === 0) target = 7 + ch;
      else if (strong) {
        const cands = chordIdx.flatMap((c) => [c + 7, c + 14]).filter((x) => x >= 7 && x <= 16);
        target = cands.sort((a, c2) => Math.abs(a - prev) - Math.abs(c2 - prev))[r() < 0.7 ? 0 : 1];
      } else target = prev + (r() < 0.5 ? 1 : -1) * (r() < 0.75 ? 1 : 2);
      target = Math.max(6, Math.min(17, target));
      prev = target;
      notes.push({ beat: base + b, midi: deg(target, 0), vel: strong ? 0.3 : 0.24, kind: "mel" });
      if (!last && !def.sparse && r() < 0.3) {
        const t2 = Math.max(6, Math.min(17, prev + (r() < 0.5 ? 1 : -1)));
        notes.push({ beat: base + b + 0.5, midi: deg(t2, 0), vel: 0.2, kind: "mel" });
        prev = t2;
      }
      if (last) break;
    }
  });
  return { notes, beats: def.prog.length * def.meter };
}

export function playMusic(name, { nightmare = false } = {}) {
  if (!ctx) return;
  const key = `${name}|${nightmare}`;
  if (current && current.key === key) return;
  stopMusic();
  const def = SONGS[name];
  if (!def) return;
  const song = compose(def, nightmare);
  const spb = 60 / (def.bpm * (nightmare ? 0.82 : 1));
  const startAt = ctx.currentTime + 0.15;
  const fade = ctx.createGain();
  fade.gain.setValueAtTime(0.0001, ctx.currentTime);
  fade.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 1.2);
  const bus = ctx.createGain();
  bus.connect(fade).connect(musicBus);
  current = { key, song, spb, startAt, nextIdx: 0, loop: 0, fade, bus, nightmare };
  const schedule = () => {
    const c = current;
    if (!c) return;
    const horizon = ctx.currentTime + 0.35;
    while (true) {
      const n = c.song.notes[c.nextIdx];
      const t = c.startAt + (c.loop * c.song.beats + n.beat) * c.spb;
      if (t > horizon) break;
      if (t >= ctx.currentTime - 0.05) playNote(n, t, c);
      c.nextIdx++;
      if (c.nextIdx >= c.song.notes.length) {
        c.nextIdx = 0;
        c.loop++;
      }
    }
  };
  timer = setInterval(schedule, 60);
  schedule();
}

function playNote(n, t, c) {
  const det = c.nightmare ? (Math.random() - 0.5) * 30 : 0;
  const save = musicBus;
  if (n.kind === "bass") softBass(n.midi, t, n.dur * c.spb * 0.95, c.nightmare ? 0.22 : 0.15);
  else if (n.kind === "pad") pad(n.midi, t, n.dur * c.spb, c.nightmare ? 0.035 : 0.025, c.nightmare);
  else boxNote(n.midi + (c.nightmare && n.kind === "arp" ? -12 : 0), t, n.vel ?? 0.2, save, det);
}

export function stopMusic() {
  if (timer) clearInterval(timer);
  timer = null;
  if (current && ctx) {
    const f = current.fade;
    f.gain.cancelScheduledValues(ctx.currentTime);
    f.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25);
    const b = current.bus;
    setTimeout(() => b.disconnect(), 1500);
  }
  current = null;
}

// ---------------------------------------------------------------- 効果音

function noise(dur) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  return src;
}

function tone(type, f0, f1, t, dur, vel, filt = null) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  env(g, t, 0.01, vel, dur);
  let node = o;
  if (filt) {
    const f = ctx.createBiquadFilter();
    f.type = filt.type;
    f.frequency.value = filt.f;
    f.Q.value = filt.q || 1;
    node = node.connect(f);
  }
  node.connect(g).connect(sfxBus);
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

const SFX = {
  hop(t) { tone("sine", 520, 780, t, 0.12, 0.18); },
  dice(t) {
    for (let i = 0; i < 6; i++) {
      const n = noise(0.04);
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 2000 + Math.random() * 2500;
      const g = ctx.createGain();
      env(g, t + i * 0.07, 0.002, 0.25, 0.05);
      n.connect(f).connect(g).connect(sfxBus);
      n.start(t + i * 0.07);
    }
  },
  land(t) { boxNote(84, t, 0.3, sfxBus); boxNote(91, t + 0.06, 0.22, sfxBus); },
  candy(t) { boxNote(88, t, 0.22, sfxBus); boxNote(93, t + 0.07, 0.2, sfxBus); },
  pickup(t) { [79, 83, 86, 91].forEach((m, i) => boxNote(m, t + i * 0.05, 0.18, sfxBus)); },
  star(t) { [84, 88, 91, 96, 100].forEach((m, i) => boxNote(m, t + i * 0.06, 0.22, sfxBus)); },
  buy(t) { boxNote(86, t, 0.25, sfxBus); boxNote(98, t + 0.08, 0.2, sfxBus); },
  use(t) { [76, 81, 88].forEach((m, i) => boxNote(m, t + i * 0.05, 0.2, sfxBus)); },
  chime(t) { [72, 76, 79, 84].forEach((m, i) => boxNote(m, t + i * 0.12, 0.2, sfxBus)); },
  friend(t) { [79, 83, 86, 91, 95].forEach((m, i) => boxNote(m, t + i * 0.09, 0.22, sfxBus)); },
  fanfare(t) { [72, 76, 79, 84, 79, 84, 88].forEach((m, i) => boxNote(m, t + i * 0.11, 0.25, sfxBus)); },
  door(t) { [67, 71, 74, 79, 83].forEach((m, i) => boxNote(m, t + i * 0.08, 0.2, sfxBus)); pad([55, 62, 67], t, 2.2, 0.04); },
  clock(t) { for (let i = 0; i < 4; i++) tone("square", 2400, null, t + i * 0.12, 0.02, 0.06, { type: "highpass", f: 1500 }); },
  baa(t) {
    const o = tone("sawtooth", 330, 290, t, 0.55, 0.12, { type: "bandpass", f: 1100, q: 3 });
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 16;
    const lg = ctx.createGain();
    lg.gain.value = 22;
    lfo.connect(lg).connect(o.frequency);
    lfo.start(t);
    lfo.stop(t + 0.6);
  },
  bark(t) {
    for (const d of [0, 0.16]) {
      tone("square", 520, 300, t + d, 0.09, 0.1, { type: "lowpass", f: 1500 });
      const n = noise(0.08);
      const g = ctx.createGain();
      env(g, t + d, 0.003, 0.12, 0.07);
      n.connect(g).connect(sfxBus);
      n.start(t + d);
    }
  },
  howl(t) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(620, t + 0.5);
    o.frequency.exponentialRampToValueAtTime(420, t + 1.6);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 6;
    const lg = ctx.createGain();
    lg.gain.value = 10;
    lfo.connect(lg).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.7);
    o.connect(g).connect(sfxBus);
    o.start(t); lfo.start(t);
    o.stop(t + 1.8); lfo.stop(t + 1.8);
  },
  bell(t) { [48, 60, 67, 72].forEach((m) => boxNote(m, t, 0.18, sfxBus)); boxNote(48, t + 1.2, 0.12, sfxBus); },
  nightmare(t) { pad([38, 39, 45], t, 1.6, 0.06, true); tone("sine", 90, 50, t, 1.2, 0.2); },
  wind(t) {
    const n = noise(1.4);
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 2;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(1800, t + 0.6);
    f.frequency.exponentialRampToValueAtTime(400, t + 1.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.35, t + 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.4);
    n.connect(f).connect(g).connect(sfxBus);
    n.start(t);
  },
  build(t) { for (let i = 0; i < 3; i++) tone("triangle", 180, 120, t + i * 0.16, 0.08, 0.25, { type: "lowpass", f: 900 }); SFX.chime(t + 0.5); },
  glass(t) { [96, 100, 103, 98].forEach((m, i) => boxNote(m, t + i * 0.04, 0.16, sfxBus, (Math.random() - 0.5) * 60)); },
  encounter(t) { tone("sawtooth", 110, 104, t, 0.8, 0.08, { type: "lowpass", f: 700 }); tone("sawtooth", 117, 110, t, 0.8, 0.06, { type: "lowpass", f: 700 }); },
  select(t) { boxNote(91, t, 0.14, sfxBus); },
  page(t) { const n = noise(0.18); const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 3000; const g = ctx.createGain(); env(g, t, 0.02, 0.08, 0.15); n.connect(f).connect(g).connect(sfxBus); n.start(t); },
};

export function sfx(name) {
  if (!ctx || !SFX[name]) return;
  SFX[name](ctx.currentTime + 0.01);
}
