// Радио «Ала-Тоо FM»: фоновая музыка с помехами. Весь звук синтезируется кодом (Web Audio API),
// внешних файлов нет.
//
// Граф (моно):
//   щипки комуза (Karplus-Strong в AudioBuffer) ┐
//   доол (бубен), чоор (флейта)                  ├─ musicBus → «корпус» ┐
//   диктор (формантное бормотание), позывной ────────── voiceBus ──────┴─ полоса 300–3500 Гц → перегруз → signal(провалы) → wobble ┐
//   шипение → hissLevel(интенсивность) → hissBoost(провалы) ┐                                                                        ├─ radioMix → «динамик» → master(-18 dB) → mute → выход
//   треск, свист настройки ─────────────────────────────────┴─ noiseBand 300–4000 Гц ───────────────────────────────────────────────┘
//
// Планировщик: таймер раз в 100 мс ставит события на 0.3 с вперёд по ctx.currentTime (в фоновой вкладке на 1.5 с).
// Все эффекты (провалы волны, перестройка, треск) задаются автоматизацией параметров на шкале AudioContext,
// поэтому тот же движок рендерится офлайн (renderRadioOffline) для проверки без колонок.

const MUTE_KEY = 'neon-steppe-radio-muted';
const STATION = 'Ала-Тоо FM 102.7';
const DEFAULT_DB = -18;
const TICK_MS = 100;
const LOOKAHEAD = 0.3;
const LOOKAHEAD_HIDDEN = 1.5;

const dbToGain = (db) => Math.pow(10, db / 20);
const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Музыкальный материал ----------
// Такт 6/8 разбит на 12 шагов (шестнадцатые). Символы: цифра = щипок струнного аккорда с нотой лада
// (индекс ступени пентатоники от тоники), 'x' = глухой удар по струнам, '.' = струны звенят дальше.
const PHRASES = {
  // «скачущий» кюу: восьмая + две шестнадцатые
  A: ['5.453.4.342.', '2.320.2.234.', '5.457.6.564.', '5.432.0.x0x.'],
  B: ['7.787.6.765.', '5.654.3.432.', '4.454.3.342.', '2.210.0.x0x.'],
  // перебой: акцент смещён на вторую половину
  C: ['0.2.343.4.32', '5.4.545.6.54', '3.4.323.2.10', '0.x.x00.x.x0'],
  // быстрые пассажи-тремоло
  D: ['56765.45654.', '34543.23432.', '12321.01210.', '0.x0x.0.x0x.'],
  // протяжный зачин
  E: ['5...7.6...5.', '4...5.3...2.', '3...4.2...1.', '0...x.0.x0x.'],
};
const INTRO = ['x.xxx.x.xxx.', 'x.xxx.0.x0x.'];
const ENDING = '0.....x.....';

const MODES = {
  major: [0, 2, 4, 7, 9],     // мажорная пентатоника
  minor: [0, 3, 5, 7, 10],    // минорная
  sus: [0, 2, 5, 7, 9],       // «подвешенная», частая в кюу
};

const SONGS = [
  { root: 62, mode: 'major', bpm: 112, phrases: ['A', 'B', 'C'], dool: true, choor: false },
  { root: 64, mode: 'minor', bpm: 100, phrases: ['E', 'C', 'A'], dool: false, choor: true },
  { root: 60, mode: 'sus', bpm: 126, phrases: ['D', 'A', 'B'], dool: true, choor: false },
  { root: 62, mode: 'sus', bpm: 116, phrases: ['C', 'D', 'E'], dool: true, choor: true },
];

// Порядок фраз в песне (индексы в song.phrases); повтор фразы иногда звучит октавой выше.
const FORMS = [
  [0, 0, 1, 0, 2, 2, 1, 0],
  [0, 1, 0, 2, 1, 0],
  [1, 1, 0, 2, 0, 0],
  [0, 2, 0, 1, 1, 0, 0],
];

// Микротайминг внутри половины такта (доля шага): «скачущая» оттяжка.
const MICRO = [0, 0, 0.09, 0.04, 0.02, 0];

// Гласные для диктора (F1, F2, F3), разбиты по сингармонизму: передний и задний ряд.
const VOWELS_FRONT = [[500, 1900, 2600], [300, 2300, 3000], [450, 1500, 2400], [320, 1700, 2300]]; // е и ө ү
const VOWELS_BACK = [[750, 1250, 2600], [380, 1450, 2500], [500, 900, 2500], [350, 800, 2400]];   // а ы о у

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ---------- Движок ----------
function buildEngine(ctx, opts = {}) {
  const rnd = mulberry32(opts.seed ?? ((Date.now() ^ 0x5bd1e995) >>> 0));
  const R = (a, b) => a + (b - a) * rnd();
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const sr = ctx.sampleRate;
  const useMusic = opts.music !== false;
  const useNoise = opts.noise !== false;
  const randomEvents = opts.randomEvents !== false;
  let intensity = clamp01(opts.intensity ?? 0.3);

  const gain = (v, to) => {
    const g = ctx.createGain();
    g.gain.value = v;
    if (to) g.connect(to);
    return g;
  };
  const filter = (type, freq, Q, to, dbGain) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = Q;
    if (dbGain !== undefined) f.gain.value = dbGain;
    if (to) f.connect(to);
    return f;
  };

  // Выходная часть, всё моно.
  const master = gain(dbToGain(opts.db ?? DEFAULT_DB));
  master.channelCount = 1;
  master.channelCountMode = 'explicit';
  master.channelInterpretation = 'speakers';
  // АРУ приёмника: компрессор + подъём уровня + мягкий ограничитель (пик не выше 0.97 даже без -18 dB)
  const limiter = ctx.createWaveShaper();
  {
    const n = 2048, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 4 - 2; // вход -2..2
      const ax = Math.abs(x);
      curve[i] = Math.sign(x) * (ax < 0.7 ? ax : 0.7 + 0.27 * Math.tanh((ax - 0.7) / 0.27));
    }
    limiter.curve = curve;
  }
  limiter.connect(master);
  const limIn = gain(0.5, limiter); // кривая рассчитана на вход -2..2
  const makeup = gain(2.0, limIn);
  const agc = ctx.createDynamicsCompressor();
  agc.threshold.value = -18;
  agc.knee.value = 12;
  agc.ratio.value = 3;
  agc.attack.value = 0.004;
  agc.release.value = 0.25;
  agc.connect(makeup);
  const speaker = filter('peaking', 1500, 0.9, agc, 3);
  const radioMix = gain(1, speaker);

  // Сигнал станции.
  const wobble = gain(0.92, radioMix);               // медленное «дыхание» волны
  const wobbleLfo = ctx.createOscillator();
  wobbleLfo.frequency.value = 0.11;
  const wobbleDepth = gain(0.07, wobble.gain);
  wobbleLfo.connect(wobbleDepth);
  wobbleLfo.start();
  const signal = gain(1, wobble);                     // провалы и перестройка
  const postDrive = gain(0.55, signal);
  const shaper = ctx.createWaveShaper();
  {
    const n = 2048, curve = new Float32Array(n), k = 1.8, norm = Math.tanh(k);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(k * x) / norm;
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
  }
  shaper.connect(postDrive);
  const drive = gain(1.5, shaper);
  const lp2 = filter('lowpass', 3800, 0.5, drive);
  const lp1 = filter('lowpass', 3500, 0.7, lp2);
  const hp2 = filter('highpass', 280, 0.5, lp1);
  const hp1 = filter('highpass', 300, 0.7, hp2);
  const body = filter('peaking', 480, 1.2, hp1, 4);  // резонанс корпуса комуза
  const musicBus = gain(0.75, body);
  const voiceBus = gain(1, hp1);

  // Помехи.
  const noiseLp = filter('lowpass', 4000, 0.6, radioMix);
  const noiseBand = filter('highpass', 300, 0.6, noiseLp);
  const hissBoost = gain(1, noiseBand);
  const hissLevel = gain(0, hissBoost);
  const crackleBus = gain(1, noiseBand);
  const whistleBus = gain(1, noiseBand);

  const noiseBuf = ctx.createBuffer(1, Math.floor(sr * 2), sr);
  {
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
  }
  if (useNoise) {
    const hiss = ctx.createBufferSource();
    hiss.buffer = noiseBuf;
    hiss.loop = true;
    const tint = filter('lowpass', 2600, 0.5, hissLevel); // шум «потеплее», не белый
    hiss.connect(tint);
    hiss.start();
  }
  const hissFor = (x) => 0.025 + 0.18 * x;
  hissLevel.gain.value = useNoise ? hissFor(intensity) : 0;

  // ---------- Комуз: Karplus-Strong ----------
  const ksCache = new Map();
  function ksBuffer(freq, dur, variant) {
    const key = `${Math.round(freq * 10)}:${dur}:${variant}`;
    let buf = ksCache.get(key);
    if (buf) return buf;
    const len = Math.floor(sr * dur);
    buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const N = Math.max(2, Math.round(sr / freq - 0.5));
    const line = new Float32Array(N);
    const r = mulberry32(key.length * 7919 + Math.round(freq * 100) + variant * 104729);
    const bright = variant ? 0.75 : 0.5;
    let lp = 0;
    for (let i = 0; i < N; i++) { lp += ((r() * 2 - 1) - lp) * bright; line[i] = lp; }
    // точка щипка около 1/8 струны: гребенчатый вырез гармоник
    const P = Math.max(1, Math.round(N * 0.12));
    const tmp = line.slice();
    for (let i = 0; i < N; i++) line[i] = tmp[i] - tmp[(i + P) % N];
    const t60 = freq < 200 ? 2.2 : 1.4;
    const g = Math.pow(0.001, 1 / (freq * t60));
    let idx = 0, peak = 0;
    for (let i = 0; i < len; i++) {
      const a = line[idx];
      const nx = idx + 1 === N ? 0 : idx + 1;
      d[i] = a;
      line[idx] = g * 0.5 * (a + line[nx]);
      idx = nx;
      if (Math.abs(a) > peak) peak = Math.abs(a);
    }
    const fade = Math.floor(sr * 0.03);
    const k = peak > 0 ? 0.8 / peak : 1;
    for (let i = 0; i < len; i++) {
      d[i] *= k;
      if (i > len - fade) d[i] *= (len - i) / fade;
    }
    ksCache.set(key, buf);
    return buf;
  }

  const strings = [null, null, null]; // что звенит на каждой из трёх струн
  function pluck(str, freq, t, amp, { muted = false, slideFrom = 0, dur = 1.4 } = {}) {
    const buf = ksBuffer(freq, dur, rnd() < 0.5 ? 0 : 1);
    const s = ctx.createBufferSource();
    s.buffer = buf;
    if (slideFrom) {
      s.playbackRate.setValueAtTime(slideFrom, t);
      s.playbackRate.linearRampToValueAtTime(1, t + 0.06);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, t);
    let end = t + buf.duration;
    if (muted) {
      g.gain.setTargetAtTime(0, t + 0.025, 0.018);
      end = t + 0.2;
    }
    s.connect(g);
    g.connect(musicBus);
    s.start(t);
    s.stop(end);
    const prev = strings[str];
    if (prev && prev.end > t && prev.start < t) prev.g.gain.setTargetAtTime(0, t, 0.012);
    strings[str] = { g, end, start: t, freq };
  }

  function knock(t, amp) { // удар пальцами по деке
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const f = filter('bandpass', 1900, 1.4, musicBus);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    s.connect(g); g.connect(f);
    s.start(t, R(0, 1.9)); s.stop(t + 0.06);
  }

  function dool(t, strong) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(strong ? 200 : 170, t);
    o.frequency.exponentialRampToValueAtTime(85, t + 0.13);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(strong ? 0.55 : 0.3, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g); g.connect(musicBus);
    o.start(t); o.stop(t + 0.3);
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf;
    const f = filter('bandpass', 1400, 0.8, musicBus);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(strong ? 0.22 : 0.12, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    n.connect(ng); ng.connect(f);
    n.start(t, R(0, 1.9)); n.stop(t + 0.09);
  }

  function choor(freq, t, dur) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq * 0.97, t);
    o.frequency.linearRampToValueAtTime(freq, t + 0.18);
    const vib = ctx.createOscillator();
    vib.frequency.value = R(4.6, 5.6);
    const vibDepth = ctx.createGain();
    vibDepth.gain.setValueAtTime(0, t);
    vibDepth.gain.linearRampToValueAtTime(freq * 0.012, t + 0.6);
    vib.connect(vibDepth); vibDepth.connect(o.frequency);
    const g = ctx.createGain();
    const peak = 0.11;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.3);
    g.gain.setValueAtTime(peak, t + dur - 0.45);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); g.connect(musicBus);
    // дыхание
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf; n.loop = true;
    const nf = filter('bandpass', freq * 2, 6, null);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.18, t + 0.12);
    ng.gain.linearRampToValueAtTime(0.06, t + 0.5);
    ng.gain.setValueAtTime(0.06, t + dur - 0.45);
    ng.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(nf); nf.connect(ng); ng.connect(musicBus);
    o.start(t); vib.start(t); n.start(t, R(0, 1.5));
    o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05); n.stop(t + dur + 0.05);
  }

  // ---------- Позывной и диктор ----------
  function jingle(t) {
    const notes = [81, 86, 90, 86]; // A5 D6 F#6 D6
    notes.forEach((m, i) => {
      const at = t + i * 0.17;
      const len = i === notes.length - 1 ? 0.7 : 0.16;
      for (const [type, lvl] of [['sine', 0.2], ['square', 0.03]]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = midiToHz(m);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(lvl, at + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0005, at + len);
        o.connect(g); g.connect(voiceBus);
        o.start(at); o.stop(at + len + 0.02);
      }
    });
    return 0.17 * 3 + 0.75;
  }

  function announcer(t) {
    const src = ctx.createOscillator();
    src.type = 'sawtooth';
    const base = R(115, 150); // мужской голос ведущего
    src.frequency.setValueAtTime(base, t);
    const glottal = filter('lowpass', 2400, 0.5, null);
    const voiced = gain(0);
    src.connect(glottal); glottal.connect(voiced);
    const out = gain(1.1, voiceBus);
    const forms = [[1, 7], [0.55, 12], [0.3, 14]].map(([lvl, Q]) => {
      const f = filter('bandpass', 500, Q, null);
      const g = gain(lvl, out);
      voiced.connect(f); f.connect(g);
      return f;
    });
    const fricSrc = ctx.createBufferSource();
    fricSrc.buffer = noiseBuf; fricSrc.loop = true;
    const fricF = filter('highpass', 3000, 0.7, null);
    const fric = gain(0, out);
    fricSrc.connect(fricF); fricF.connect(fric);

    let c = t + 0.05;
    const phrases = 2 + Math.floor(rnd() * 2);
    for (let p = 0; p < phrases; p++) {
      const words = 2 + Math.floor(rnd() * 3);
      const question = rnd() < 0.25;
      for (let w = 0; w < words; w++) {
        const set = rnd() < 0.5 ? VOWELS_FRONT : VOWELS_BACK; // сингармонизм: один ряд гласных на слово
        const syl = 1 + Math.floor(rnd() * 3);
        for (let s = 0; s < syl; s++) {
          const stressed = s === syl - 1; // ударение в кыргызском на последнем слоге
          const prog = (w + s / syl) / words;
          const cons = rnd();
          if (cons < 0.3) { // с, ш, ч
            fric.gain.setValueAtTime(0, c);
            fric.gain.linearRampToValueAtTime(R(0.05, 0.12), c + 0.02);
            fric.gain.linearRampToValueAtTime(0, c + R(0.05, 0.08));
            fricF.frequency.setValueAtTime(R(2800, 5000), c);
            voiced.gain.setTargetAtTime(0, c, 0.01);
            c += 0.06;
          } else if (cons < 0.6) { // смычный: короткая тишина
            voiced.gain.setTargetAtTime(0, c, 0.008);
            c += R(0.025, 0.045);
          }
          const v = pick(set);
          forms.forEach((f, i) => f.frequency.setTargetAtTime(v[i] * R(0.95, 1.05), c, 0.02));
          let pitch = base * (1.08 - 0.22 * prog) * (stressed ? 1.12 : 1) * R(0.97, 1.03);
          const last = w === words - 1 && stressed;
          if (last) pitch = question ? base * 1.3 : base * 0.82;
          src.frequency.setTargetAtTime(pitch, c, last ? 0.08 : 0.035);
          const dur = R(0.085, 0.15) * (stressed ? 1.35 : 1) * (last ? 1.4 : 1);
          voiced.gain.setTargetAtTime(stressed ? 1 : 0.75, c, 0.015);
          c += dur;
          voiced.gain.setTargetAtTime(0.2, c - 0.02, 0.02);
        }
        voiced.gain.setTargetAtTime(0, c, 0.02);
        c += R(0.05, 0.11);
      }
      c += R(0.22, 0.4);
    }
    const end = c + 0.1;
    src.start(t); fricSrc.start(t, R(0, 1.5));
    src.stop(end); fricSrc.stop(end);
    return end - t;
  }

  // ---------- Помехи ----------
  function crackle(t) {
    const n = rnd() < 0.3 ? 2 + Math.floor(rnd() * 5) : 1;
    let c = t;
    for (let i = 0; i < n; i++) {
      const s = ctx.createBufferSource();
      s.buffer = noiseBuf;
      const g = ctx.createGain();
      const len = R(0.002, 0.012);
      g.gain.setValueAtTime(R(0.15, 0.6) * (0.4 + 0.9 * intensity), c);
      g.gain.exponentialRampToValueAtTime(0.001, c + len);
      s.connect(g); g.connect(crackleBus);
      s.start(c, R(0, 1.9)); s.stop(c + len + 0.01);
      c += R(0.005, 0.04);
    }
  }

  function whistle(t, dur, peak, f0, f1) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.4);
    g.gain.linearRampToValueAtTime(peak * 0.7, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); g.connect(whistleBus);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // Волна «уплывает»: сигнал проседает и тонет в шуме со свистом.
  function fade(t, dur) {
    const depth = R(0.06, 0.3) * (1.2 - 0.6 * intensity);
    const a = t + dur * 0.3, b = t + dur * 0.7;
    signal.gain.setValueAtTime(1, t);
    signal.gain.linearRampToValueAtTime(depth, a);
    signal.gain.setValueAtTime(depth, b);
    signal.gain.linearRampToValueAtTime(1, t + dur);
    hissBoost.gain.setValueAtTime(1, t);
    const boost = R(2.2, 3.2);
    hissBoost.gain.linearRampToValueAtTime(boost, a);
    hissBoost.gain.setValueAtTime(boost, b);
    hissBoost.gain.linearRampToValueAtTime(1, t + dur);
    const f0 = R(1200, 3000);
    whistle(t, dur, R(0.02, 0.045), f0, f0 * R(0.85, 1.15));
    return t + dur;
  }

  // Перестройка: сигнал пропадает, свист развёртки, писк, станция возвращается.
  function retune(t) {
    const d = R(0.7, 1.3);
    signal.gain.setValueAtTime(1, t);
    signal.gain.linearRampToValueAtTime(0, t + 0.06);
    signal.gain.setValueAtTime(0, t + d - 0.25);
    signal.gain.linearRampToValueAtTime(1, t + d);
    hissBoost.gain.setValueAtTime(1, t);
    hissBoost.gain.linearRampToValueAtTime(3.5, t + 0.05);
    hissBoost.gain.setValueAtTime(3.5, t + d - 0.25);
    hissBoost.gain.linearRampToValueAtTime(1, t + d);
    for (const det of [0, R(6, 24)]) {
      const o = ctx.createOscillator();
      const f = o.frequency;
      f.setValueAtTime(R(200, 500) + det, t);
      f.exponentialRampToValueAtTime(R(2500, 3400) + det, t + d * 0.3);
      f.exponentialRampToValueAtTime(R(600, 1100) + det, t + d * 0.6);
      f.exponentialRampToValueAtTime(R(1500, 2400) + det, t + d * 0.85);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.035, t + 0.04);
      g.gain.setValueAtTime(0.035, t + d * 0.8);
      g.gain.linearRampToValueAtTime(0, t + d * 0.88);
      o.connect(g); g.connect(whistleBus);
      o.start(t); o.stop(t + d);
    }
    const pip = ctx.createOscillator(); // писк захвата частоты
    pip.frequency.value = R(2200, 3000);
    const pg = ctx.createGain();
    const pt = t + d * 0.86;
    pg.gain.setValueAtTime(0, pt);
    pg.gain.linearRampToValueAtTime(0.06, pt + 0.01);
    pg.gain.setValueAtTime(0.06, pt + 0.07);
    pg.gain.linearRampToValueAtTime(0, pt + 0.09);
    pip.connect(pg); pg.connect(whistleBus);
    pip.start(pt); pip.stop(pt + 0.1);
    return t + d;
  }

  // ---------- Сетка песен ----------
  let songOrder = [];
  let lastSong = -1;
  function nextSongIndex() {
    if (!songOrder.length) {
      songOrder = SONGS.map((_, i) => i);
      for (let i = songOrder.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [songOrder[i], songOrder[j]] = [songOrder[j], songOrder[i]];
      }
      if (songOrder[0] === lastSong) songOrder.push(songOrder.shift());
    }
    lastSong = songOrder.shift();
    return lastSong;
  }

  function buildSong(idx) {
    const song = SONGS[idx];
    const form = pick(FORMS);
    const bars = INTRO.map((s) => ({ s, oct: 0, phraseStart: false }));
    const seen = {};
    for (const pi of form) {
      const key = song.phrases[pi];
      seen[key] = (seen[key] || 0) + 1;
      const oct = seen[key] % 2 === 0 && rnd() < 0.5 ? 5 : 0;
      PHRASES[key].forEach((s, bi) => {
        // мелкие вариации: соседняя ступень вместо ноты (кроме каденции)
        if (bi < 3) {
          s = s.replace(/\d/g, (ch) => (rnd() < 0.08 ? String(Math.max(0, Math.min(9, +ch + (rnd() < 0.5 ? -1 : 1)))) : ch));
        }
        bars.push({ s, oct: bi === 3 ? 0 : oct, phraseStart: bi === 0 });
      });
    }
    bars.push({ s: ENDING, oct: 0, phraseStart: false });
    return { type: 'song', song, bars, bar: 0, step: 0, prevFreq: 0 };
  }

  const degFreq = (song, deg) => {
    const m = MODES[song.mode];
    return midiToHz(song.root + m[deg % 5] + 12 * Math.floor(deg / 5));
  };

  // Один шаг песни. Возвращает время следующего шага по сетке.
  function songStep(seg, t, live) {
    const { song, bars } = seg;
    const progress = seg.bar / bars.length;
    const stepDur = (60 / song.bpm / 6) * (1 - 0.06 * progress); // лёгкое ускорение к концу, как в кюу
    const bar = bars[seg.bar];
    const ch = bar.s[seg.step];
    const at = t + MICRO[seg.step % 6] * stepDur + R(-0.004, 0.004);
    const accent = seg.step === 0 || seg.step === 6;
    if (live && ch && ch !== '.') {
      const droneLow = midiToHz(song.root - 12);
      const droneFifth = midiToHz(song.root - 5);
      const down = seg.step % 2 === 0;
      const muted = ch === 'x';
      const order = down ? [0, 1, 2] : [2, 1, 0];
      const melFreq = muted ? degFreq(song, 0) : degFreq(song, +ch + bar.oct);
      const amps = accent ? [0.3, 0.22, 0.55] : [0.18, 0.14, 0.42];
      order.forEach((str, i) => {
        const tt = at + i * 0.007;
        const freq = str === 0 ? droneLow : str === 1 ? droneFifth : melFreq;
        const slide = str === 2 && !muted && seg.prevFreq && rnd() < 0.12 ? seg.prevFreq / melFreq : 0;
        pluck(str, freq, tt, amps[str] * (down ? 1 : 0.8), { muted, slideFrom: slide, dur: str === 2 ? 1.4 : 1.8 });
      });
      if (muted) knock(at, 0.25);
      else seg.prevFreq = melFreq;
      if (song.dool) {
        if (accent) dool(at, seg.step === 0);
        else if ((seg.step === 3 || seg.step === 9) && rnd() < 0.35) dool(at, false);
      }
    }
    if (live && seg.step === 0 && bar.phraseStart && song.choor && rnd() < 0.7) {
      const first = bar.s.match(/\d/);
      const deg = first ? +first[0] + bar.oct : 0;
      choor(degFreq(song, deg) * (deg >= 5 ? 0.5 : 1), at, stepDur * 12 * 2 - 0.05);
    }
    seg.step++;
    if (seg.step >= 12) { seg.step = 0; seg.bar++; }
    if (seg.bar >= bars.length) seg.done = true;
    return t + stepDur;
  }

  // Очередь сегментов эфира: песня → пауза → диктор/позывной → песня.
  let queue = [];
  function refill() {
    if (opts.startWith === 'announcer' && !refill.used) {
      refill.used = true;
      queue.push({ type: 'announcer' }, { type: 'gap', dur: 0.3 }, { type: 'jingle' }, { type: 'gap', dur: 0.5 });
    }
    queue.push(buildSong(nextSongIndex()), { type: 'gap', dur: 1.0 });
    if (rnd() < 0.3) queue.push({ type: 'jingle' }, { type: 'gap', dur: 0.3 }, { type: 'announcer' });
    else queue.push({ type: 'announcer' }, { type: 'gap', dur: 0.3 }, { type: 'jingle' });
    queue.push({ type: 'gap', dur: 0.5 });
  }

  function musicStep(t, live) {
    if (!queue.length) refill();
    const seg = queue[0];
    if (seg.type === 'song') {
      const next = songStep(seg, t, live);
      if (seg.done) queue.shift();
      return next;
    }
    queue.shift();
    if (seg.type === 'gap') return t + seg.dur;
    if (seg.type === 'jingle') return t + (live ? jingle(t) : 1.26);
    if (seg.type === 'announcer') return t + (live ? announcer(t) : 5);
    return t + 0.1;
  }

  // ---------- Процессы планировщика ----------
  const procs = { music: Infinity, crackle: Infinity, fade: Infinity, retune: Infinity };
  let busyUntil = 0; // провалы и перестройки не перекрываются
  const expo = (rate) => -Math.log(1 - rnd() * 0.999) / rate;
  const crackleRate = () => 0.4 + 4 * intensity;
  const fadeGap = () => R(25, 50) * (1 - 0.6 * intensity);
  const retuneGap = () => R(60, 120);
  const scripted = (opts.events || []).slice().sort((a, b) => a.at - b.at);
  let t0 = 0;

  function begin(t, { tuneIn = true } = {}) {
    t0 = t;
    let musicAt = t + 0.05;
    if (tuneIn && useNoise && randomEvents) {
      busyUntil = retune(t);
      musicAt = t + 0.2;
    }
    procs.music = useMusic ? musicAt : Infinity;
    procs.crackle = useNoise ? t + expo(crackleRate()) : Infinity;
    procs.fade = useNoise && randomEvents ? t + fadeGap() : Infinity;
    procs.retune = useNoise && randomEvents ? t + retuneGap() : Infinity;
  }

  function scheduleUntil(until, now) {
    // если вкладка спала и мы отстали, догоняем без звука
    for (const k of Object.keys(procs)) if (procs[k] < now - 0.25) procs[k] = now + 0.02;
    while (procs.music < until) procs.music = musicStep(procs.music, procs.music >= now - 0.02);
    while (procs.crackle < until) {
      if (procs.crackle >= now) crackle(procs.crackle);
      procs.crackle += expo(crackleRate());
    }
    while (procs.fade < until) {
      let at = procs.fade;
      if (at < busyUntil + 0.5) at = busyUntil + 0.5;
      if (at >= until) { procs.fade = at; break; }
      busyUntil = fade(at, R(1, 3));
      procs.fade = busyUntil + fadeGap();
    }
    while (procs.retune < until) {
      let at = procs.retune;
      if (at < busyUntil + 0.5) at = busyUntil + 0.5;
      if (at >= until) { procs.retune = at; break; }
      busyUntil = retune(at);
      procs.retune = busyUntil + retuneGap();
    }
    while (scripted.length && t0 + scripted[0].at < until) {
      const ev = scripted.shift();
      const at = t0 + ev.at;
      if (ev.type === 'fade') busyUntil = fade(at, ev.dur ?? 2);
      else if (ev.type === 'retune') busyUntil = retune(at);
    }
  }

  function setIntensity(x) {
    intensity = clamp01(x);
    if (useNoise) hissLevel.gain.setTargetAtTime(hissFor(intensity), ctx.currentTime, 0.3);
  }

  return {
    out: master,
    begin,
    scheduleUntil,
    setIntensity,
    get queueHead() { return queue[0] ? queue[0].type : 'idle'; },
  };
}

// ---------- Публичный API ----------
function readMuted() {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}
function writeMuted(v) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(MUTE_KEY, v ? '1' : '0'); } catch { /* приватный режим */ }
}

function audioContextClass() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

export function createRadio() {
  let muted = readMuted();
  let intensity = 0.3;
  const AC = audioContextClass();

  if (!AC) {
    return {
      start() {}, stop() {},
      setMuted(v) { muted = !!v; },
      toggleMuted() { muted = !muted; return muted; },
      get muted() { return muted; },
      setIntensity() {},
      get station() { return STATION; },
    };
  }

  let ctx = null;
  let engine = null;
  let muteNode = null;
  let timer = null;
  let playing = false;
  let suspendTimer = null;

  const hidden = () => typeof document !== 'undefined' && document.hidden;

  function tick() {
    if (!ctx || !engine) return;
    const now = ctx.currentTime;
    engine.scheduleUntil(now + (hidden() ? LOOKAHEAD_HIDDEN : LOOKAHEAD), now);
  }

  function ensureGraph() {
    if (ctx) return true;
    try {
      ctx = new AC({ latencyHint: 'playback' });
      engine = buildEngine(ctx, { intensity });
      muteNode = ctx.createGain();
      muteNode.gain.value = muted ? 0 : 1;
      engine.out.connect(muteNode);
      muteNode.connect(ctx.destination);
      engine.begin(ctx.currentTime + 0.05);
      return true;
    } catch {
      ctx = null; engine = null;
      return false;
    }
  }

  // Когда звука не слышно (выкл/стоп), контекст усыпляем: время в нём замирает, эфир продолжится с того же места.
  function applyRunState() {
    if (!ctx) return;
    clearTimeout(suspendTimer);
    const audible = playing && !muted;
    const g = muteNode.gain;
    const now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    if (audible) {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      g.linearRampToValueAtTime(1, now + 0.15);
      if (!timer) { tick(); timer = setInterval(tick, TICK_MS); }
    } else {
      g.linearRampToValueAtTime(0, now + 0.08);
      suspendTimer = setTimeout(() => {
        if (!(playing && !muted) && ctx.state === 'running') ctx.suspend().catch(() => {});
        if (timer) { clearInterval(timer); timer = null; }
      }, 150);
    }
  }

  return {
    start() {
      if (playing && ctx && ctx.state === 'running') return;
      if (!ensureGraph()) return;
      playing = true;
      try { applyRunState(); } catch { /* молча */ }
    },
    stop() {
      if (!ctx) { playing = false; return; }
      playing = false;
      try { applyRunState(); } catch { /* молча */ }
    },
    setMuted(v) {
      muted = !!v;
      writeMuted(muted);
      try { applyRunState(); } catch { /* молча */ }
    },
    toggleMuted() {
      this.setMuted(!muted);
      return muted;
    },
    get muted() { return muted; },
    setIntensity(x) {
      intensity = clamp01(x);
      if (engine) try { engine.setIntensity(intensity); } catch { /* молча */ }
    },
    get station() { return STATION; },
    // для отладки и проверки: не часть контракта
    get _ctx() { return ctx; },
    get _segment() { return engine ? engine.queueHead : 'idle'; },
  };
}

// Офлайн-рендер того же эфира (для проверки без колонок). Возвращает AudioBuffer (моно).
// opts: { seconds=10, sampleRate=44100, intensity=0.3, music, noise, seed=1, db, events:[{type:'fade'|'retune', at, dur}],
//         randomEvents=false, startWith:'song'|'announcer' }
export async function renderRadioOffline(opts = {}) {
  const OAC = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
  if (!OAC) return null;
  const seconds = opts.seconds ?? 10;
  const sampleRate = opts.sampleRate ?? 44100;
  const ctx = new OAC(1, Math.ceil(seconds * sampleRate), sampleRate);
  const engine = buildEngine(ctx, { seed: 1, randomEvents: false, ...opts });
  engine.out.connect(ctx.destination);
  engine.begin(0, { tuneIn: false });
  engine.scheduleUntil(seconds, 0);
  return ctx.startRendering();
}
