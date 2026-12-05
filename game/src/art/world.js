// Небо, параллакс-слои и земля. Слои режутся на куски по 512 px и кэшируются в offscreen-холстах;
// каждый кадр поверх кэша рисуются только мерцающие вывески, огоньки и дымка.
import { PAL, hash, hash2, fbm, noise1, mix, rgba, ctxScale, makeCanvas, CanvasCache, flicker, FONT, drawGlow } from './core.js';
import {
  makeTone, yurtDims, drawYurt, drawHitch, drawCamel, drawBalbal, drawKurgan, drawGate, drawRugLine, drawMazar,
  drawPoplar, drawBoat, drawHulk, drawPole, drawFirePit, drawSmoke, drawFire, drawFlag,
} from './yurt.js';

const cache = new CanvasCache(96);
const CHUNK = 512;

// ---------------------------------------------------------------- небо
function buildSky(vw, vh, dpr) {
  const c = makeCanvas(Math.ceil(vw * dpr), Math.ceil(vh * dpr));
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const hz = vh * 0.64; // линия горизонта
  const grad = g.createLinearGradient(0, 0, 0, hz);
  grad.addColorStop(0, PAL.skyTop);
  grad.addColorStop(0.38, PAL.skyHigh);
  grad.addColorStop(0.62, PAL.skyMid);
  grad.addColorStop(0.76, PAL.skyDusk);
  grad.addColorStop(0.9, PAL.skyCrimson);
  grad.addColorStop(1, PAL.skyEmber);
  g.fillStyle = grad;
  g.fillRect(0, 0, vw, vh);
  const low = g.createLinearGradient(0, hz, 0, vh);
  low.addColorStop(0, PAL.skyEmber);
  low.addColorStop(1, '#6a2a3c');
  g.fillStyle = low;
  g.fillRect(0, hz, vw, vh - hz);

  // звёзды: гуще вверху, гаснут к горизонту
  for (let i = 0; i < 170; i++) {
    const x = hash2(i, 1) * vw;
    const yk = Math.pow(hash2(i, 2), 1.6);
    const y = yk * hz * 0.7;
    const a = (1 - yk) * (0.25 + 0.6 * hash2(i, 3));
    const r = hash2(i, 4) < 0.08 ? 1.4 : 0.7;
    g.fillStyle = `rgba(230,225,255,${a.toFixed(3)})`;
    g.fillRect(x, y, r, r);
  }

  // огромное тусклое солнце в дымке
  const R = Math.min(vw * 0.2, vh * 0.3);
  const sx = vw * 0.68, sy = hz - R * 0.18;
  const halo = g.createRadialGradient(sx, sy, R * 0.6, sx, sy, R * 3.2);
  halo.addColorStop(0, 'rgba(255,140,90,0.35)');
  halo.addColorStop(0.4, 'rgba(200,60,80,0.14)');
  halo.addColorStop(1, 'rgba(120,30,70,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, vw, vh);

  const sun = makeCanvas(Math.ceil(R * 2 * dpr), Math.ceil(R * 2 * dpr));
  const s = sun.getContext('2d');
  s.scale(dpr, dpr);
  const sg = s.createLinearGradient(0, 0, 0, R * 2);
  sg.addColorStop(0, '#ffd59a');
  sg.addColorStop(0.45, '#ff9a5c');
  sg.addColorStop(1, '#e2455a');
  s.fillStyle = sg;
  s.beginPath(); s.arc(R, R, R, 0, Math.PI * 2); s.fill();
  // полосы сквозь дымку: вырезаем горизонтальные щели, толще к низу
  s.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 11; i++) {
    const k = i / 10;
    const y = R * (0.5 + k * 1.45);
    s.fillRect(0, y, R * 2, 1.5 + k * R * 0.07);
  }
  s.globalCompositeOperation = 'source-over';
  g.globalAlpha = 0.82;
  g.drawImage(sun, sx - R, sy - R, R * 2, R * 2);
  g.globalAlpha = 1;

  // пылевые облака: длинные тонкие слои, снизу подсвечены солнцем, сверху тёмные
  for (let i = 0; i < 9; i++) {
    const y = hz * (0.3 + hash2(i, 9) * 0.62);
    const h = 4 + hash2(i, 10) * 8;
    const x0 = hash2(i, 11) * vw * 0.7 - vw * 0.15;
    const w = vw * (0.3 + hash2(i, 12) * 0.55);
    const near = Math.abs(x0 + w / 2 - sx) < vw * 0.35 && y > hz * 0.55;
    const lit = near ? '255,150,110' : '120,50,90';
    // мягкая вытянутая полоса: радиальный градиент, сжатый по вертикали
    g.save();
    g.translate(x0 + w / 2, y);
    g.scale(w / 2 / (h * 2), 1);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, h * 2);
    rg.addColorStop(0, `rgba(${lit},${near ? 0.42 : 0.3})`);
    rg.addColorStop(0.5, `rgba(${lit},${near ? 0.18 : 0.12})`);
    rg.addColorStop(1, `rgba(${lit},0)`);
    g.fillStyle = rg;
    g.fillRect(-h * 2, -h * 2, h * 4, h * 4);
    g.restore();
  }
  // горячая полоса у самого горизонта под солнцем
  const hot = g.createRadialGradient(sx, hz * 4, 0, sx, hz * 4, vw * 0.55);
  hot.addColorStop(0, 'rgba(255,190,120,0.42)');
  hot.addColorStop(0.35, 'rgba(255,110,90,0.16)');
  hot.addColorStop(1, 'rgba(255,90,90,0)');
  g.save();
  g.scale(1, 0.25);
  g.fillStyle = hot;
  g.fillRect(0, hz * 4 - vw * 0.55, vw, vw * 1.1);
  g.restore();
  return c;
}

export function drawSky(ctx, vw, vh, t = 0) {
  const dpr = ctxScale(ctx);
  const img = cache.get(`sky:${vw}x${vh}@${dpr}`, () => buildSky(vw, vh, dpr));
  ctx.drawImage(img, 0, 0, vw, vh);
  // редкие мерцающие яркие звёзды поверх кэша
  for (let i = 0; i < 6; i++) {
    const a = 0.4 + 0.6 * Math.max(0, Math.sin(t * (0.7 + i * 0.13) + i * 2.1));
    const x = hash2(i, 41) * vw, y = hash2(i, 42) * vh * 0.32;
    ctx.fillStyle = `rgba(200,250,255,${(a * 0.8).toFixed(3)})`;
    ctx.fillRect(x - 0.5, y - 2, 1, 4);
    ctx.fillRect(x - 2, y - 0.5, 4, 1);
  }
}

// ---------------------------------------------------------------- параллакс
// k: коэффициент параллакса; base: доля высоты, где стоит слой; fog: насколько слой утоплен в дымке.
// Трасса у машины проходит около 0.65 высоты экрана, поэтому стойбища стоят чуть выше неё, иначе их прячет земля.
const LAYERS = [
  { id: 'tianshan', k: 0.015, base: 0.645, fog: 0.62, color: '#2e1838' },
  { id: 'mtn', k: 0.04, base: 0.655, fog: 0.72, color: '#3a1e44' },
  { id: 'lake', k: 0.07, base: 0.545, fog: 0.6, color: '#2a1a40' },
  { id: 'lep', k: 0.12, base: 0.618, fog: 0.55, color: '#2c1636' },
  { id: 'ruin', k: 0.26, base: 0.64, fog: 0.36, color: '#211029' },
  { id: 'camp', k: 0.48, base: 0.66, fog: 0.16, color: '#170a1b' },
];
const LAYER = Object.fromEntries(LAYERS.map((L) => [L.id, L]));

function layerColor(L) { return mix(L.color, L.fog > 0.5 ? PAL.hazeCold : PAL.haze, L.fog); }

function buildChunk(L, idx, vh, dpr) {
  const c = makeCanvas(Math.ceil(CHUNK * dpr), Math.ceil(vh * dpr));
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const x0 = idx * CHUNK;
  const base = vh * L.base;
  const col = layerColor(L);
  g.fillStyle = col;
  g.strokeStyle = col;
  if (L.id === 'tianshan') drawTianShan(g, x0, vh, base, col);
  else if (L.id === 'mtn') drawMountains(g, x0, vh, base, col);
  else if (L.id === 'lep') drawSteppe(g, x0, idx, vh, base, col);
  else if (L.id === 'ruin') drawRuins(g, x0, idx, vh, base, col);
  else drawCamp(g, x0, idx, vh, base, col);
  return c;
}

function ridge(g, x0, vh, base, amp, scale, seed, col) {
  g.beginPath();
  g.moveTo(0, vh);
  for (let x = 0; x <= CHUNK; x += 4) {
    const wx = x0 + x;
    const n = fbm(wx / scale, seed, 4);
    const sharp = Math.abs(noise1(wx / (scale * 0.35), seed + 5) - 0.5) * 2;
    g.lineTo(x, base - amp * (n * 0.7 + sharp * 0.4));
  }
  g.lineTo(CHUNK, vh);
  g.closePath();
  g.fillStyle = col;
  g.fill();
}

// Острые гребни: «ridged» шум даёт пики и седловины, как у Тянь-Шаня, а не пологие холмы.
function peakY(wx, base, amp, scale, seed) {
  const r1 = 1 - Math.abs(noise1(wx / scale, seed) * 2 - 1);
  const r2 = 1 - Math.abs(noise1(wx / (scale * 0.42), seed + 7) * 2 - 1);
  const h = Math.pow(r1, 1.6) * 0.62 + Math.pow(r2, 2) * 0.22 + fbm(wx / (scale * 2.2), seed + 3, 3) * 0.3;
  return base - amp * h;
}

// Гряда со снежными шапками: снег выше snow (доля высоты), языки снега стекают по склонам.
function snowRange(g, x0, vh, base, amp, scale, seed, rock, snow, snowFrac) {
  const pts = [];
  for (let x = 0; x <= CHUNK; x += 3) pts.push([x, peakY(x0 + x, base, amp, scale, seed)]);
  g.beginPath();
  g.moveTo(0, vh);
  for (const [x, y] of pts) g.lineTo(x, y);
  g.lineTo(CHUNK, vh);
  g.closePath();
  g.fillStyle = rock;
  g.fill();
  g.save();
  g.clip();
  const line = base - amp * snowFrac;
  g.fillStyle = snow;
  g.beginPath();
  g.moveTo(0, 0);
  for (let x = 0; x <= CHUNK; x += 3) {
    const wx = x0 + x;
    // неровная граница снега: языки по кулуарам
    const tongue = Math.pow(Math.abs(noise1(wx / 23, seed + 11) * 2 - 1), 3) * amp * 0.16;
    g.lineTo(x, line + tongue + (noise1(wx / 9, seed + 13) - 0.5) * amp * 0.03);
  }
  g.lineTo(CHUNK, 0);
  g.closePath();
  g.fill();
  // тень на склонах: справа от каждого пика темнее (закат слева)
  g.strokeStyle = rgba('#120818', 0.16);
  g.lineWidth = 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    if (pts[i - 1][1] > y && pts[i + 1][1] >= y) {
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + amp * 0.18, y + amp * 0.5); g.stroke();
    }
  }
  g.restore();
  // кромка гребня от заката
  g.strokeStyle = 'rgba(255,190,160,0.22)';
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
}

// Дальний хребет: Тянь-Шань, высокий, в дымке, снег розовый от заката.
function drawTianShan(g, x0, vh, base, col) {
  snowRange(g, x0, vh, base, vh * 0.42, 340, 5, col, mix('#e8cad8', col, 0.42), 0.74);
}

// Ближний хребет: Ала-Тоо, ниже и темнее, снег только на вершинах.
function drawMountains(g, x0, vh, base, col) {
  snowRange(g, x0, vh, base, vh * 0.27, 210, 11, col, mix('#dcbfce', col, 0.5), 0.84);
}

function drawSteppe(g, x0, idx, vh, base, col) {
  // пологие холмы
  g.beginPath();
  g.moveTo(0, vh);
  for (let x = 0; x <= CHUNK; x += 8) g.lineTo(x, base - vh * 0.016 * fbm((x0 + x) / 300, 21));
  g.lineTo(CHUNK, vh);
  g.fill();
  // дальние аулы, мазары, курганы
  drawSceneChunk(g, LAYER.lep, idx, vh, base);
  // опоры ЛЭП: одна на кусок, провода к соседней; некоторые повалены, провода оборваны
  const towerH = vh * 0.26;
  const towerAt = (i) => ({ x: i * CHUNK + 120 + hash2(i, 31) * 260, broken: hash2(i, 32) < 0.3, tilt: (hash2(i, 33) - 0.5) * 0.5 });
  for (let i = idx - 1; i <= idx + 1; i++) {
    const T = towerAt(i);
    const N = towerAt(i + 1);
    const lx = T.x - x0;
    // провода к следующей опоре
    if (!T.broken && !N.broken) {
      for (let w = 0; w < 3; w++) {
        const y0 = base - towerH * (0.92 - w * 0.12);
        g.strokeStyle = rgba('#140812', 0.55);
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(lx + (w - 1) * 10, y0);
        g.quadraticCurveTo((lx + N.x - x0) / 2, y0 + vh * 0.05, N.x - x0 + (w - 1) * 10, y0);
        g.stroke();
      }
    } else if (!T.broken) {
      // оборванные висят вниз
      for (let w = 0; w < 2; w++) {
        const y0 = base - towerH * (0.92 - w * 0.12);
        g.strokeStyle = rgba('#140812', 0.5);
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(lx + (w - 1) * 10, y0);
        g.quadraticCurveTo(lx + 40, y0 + 10, lx + 30 + w * 12, y0 + vh * 0.09);
        g.stroke();
      }
    }
    if (lx < -80 || lx > CHUNK + 80) continue;
    g.save();
    g.translate(lx, base);
    if (T.broken) g.rotate(T.tilt > 0 ? 0.55 + T.tilt : -0.55 + T.tilt);
    drawPylon(g, towerH, col);
    g.restore();
  }
}

function drawPylon(g, h, col) {
  g.strokeStyle = col;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(-14, 0); g.lineTo(-3, -h); g.lineTo(3, -h); g.lineTo(14, 0);
  // решётка
  for (let k = 0; k < 6; k++) {
    const y1 = -h * (k / 6), y2 = -h * ((k + 1) / 6);
    const w1 = 14 - 11 * (k / 6), w2 = 14 - 11 * ((k + 1) / 6);
    g.moveTo(-w1, y1); g.lineTo(w2, y2);
    g.moveTo(w1, y1); g.lineTo(-w2, y2);
  }
  // траверсы
  g.moveTo(-22, -h * 0.92); g.lineTo(22, -h * 0.92);
  g.moveTo(-16, -h * 0.8); g.lineTo(16, -h * 0.8);
  g.stroke();
}

function drawRuins(g, x0, idx, vh, base, col) {
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(0, vh);
  for (let x = 0; x <= CHUNK; x += 8) g.lineTo(x, base - vh * 0.008 * fbm((x0 + x) / 160, 57));
  g.lineTo(CHUNK, vh);
  g.fill();
  drawSceneChunk(g, LAYER.ruin, idx, vh, base);
}

// Панелька с обломанным верхом (bx левый край) и остов грузовика: руины между аулами
function drawPanel(g, bx, base, w, floors, seed, vh, col) {
  const r = (k) => hash2(seed, 51 + k);
  const fh = vh * 0.022;
  const h = floors * fh;
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(bx, base);
  g.lineTo(bx, base - h);
  const steps = 6;
  for (let s = 1; s <= steps; s++) {
    const cut = s === steps ? 0 : (hash2(seed * 13 + s, 60) * 0.35 + (s > steps / 2 ? 0.2 : 0)) * h;
    g.lineTo(bx + (w * s) / steps, base - h + cut);
  }
  g.lineTo(bx + w, base);
  g.closePath();
  g.fill();
  // окна: почти все чёрные, редкие тёплые
  const cols = Math.floor(w / 12);
  for (let f = 1; f < floors; f++) {
    for (let cI = 0; cI < cols; cI++) {
      const hv = hash2(seed * 1000 + f * 10 + cI, 70);
      const wx = bx + 5 + cI * 12, wy = base - h + f * fh + fh * 0.25;
      if (hv < 0.06) g.fillStyle = 'rgba(255,170,80,0.75)';
      else if (hv < 0.08) g.fillStyle = 'rgba(45,226,230,0.55)';
      else g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fillRect(wx, wy, 5, fh * 0.45);
    }
  }
  // арматура торчит
  g.strokeStyle = col;
  g.lineWidth = 1;
  g.beginPath();
  for (let s = 0; s < 4; s++) {
    const ax = bx + r(10 + s) * w;
    g.moveTo(ax, base - h + 8); g.lineTo(ax + 3, base - h - 6 - r(20 + s) * 10);
  }
  g.stroke();
}

function drawTruck(g, bx, base, seed, col) {
  g.save();
  g.translate(bx, base);
  g.rotate((hash2(seed, 55) - 0.5) * 0.12);
  g.fillStyle = col;
  g.fillRect(0, -26, 34, 20);           // кабина
  g.fillRect(36, -34, 70, 28);          // кузов
  g.fillStyle = 'rgba(8,3,10,0.55)';    // дыры
  g.fillRect(42, -30, 12, 8);
  g.fillRect(62, -28, 18, 10);
  g.fillStyle = col;
  g.beginPath(); g.arc(14, -5, 7, 0, 7); g.arc(80, -5, 7, 0, 7); g.fill();
  g.restore();
}

// Вывески кочевой трассы на казахском и кыргызском; цвет неона: бирюза, бензин янтарный, той малиновый
const SIGNS = ['ШАЙХАНА', 'ЖӨНДЕУ', 'БЕНЗИН', 'АЗЫҚ', 'ТОЙХАНА', 'КЫМЫЗ', 'ҚОНАҚҮЙ', 'СУ'];
const signColor = (s) => (s === 'БЕНЗИН' ? PAL.amber : s === 'ТОЙХАНА' ? PAL.crimson : PAL.neon);

// масштаб декораций от высоты экрана: на низком ландшафтном телефоне юрты не должны давить машину
const propK = (vh) => Math.max(0.6, Math.min(1, vh / 680));

// ---------------------------------------------------------------- сцены слоёв
// Каждый кусок слоя получает сцену: стойбище, ворота, курган с балбалами, караван, мазар, руины.
// Сцена детерминирована от индекса куска; её читают и кэш (статичное), и живой слой (дым, огонь, флаги).
const TONE = {
  lake: { feltK: 0.1, fade: 0.68, det: 0 },
  lep: { feltK: 0.12, fade: 0.62, det: 0 },
  ruin: { feltK: 0.2, fade: 0.42, det: 1 },
  camp: { feltK: 0.3, fade: 0.26, det: 2 },
};
const tones = new Map();
function toneOf(L) {
  let T = tones.get(L.id);
  if (!T) { const p = TONE[L.id]; T = makeTone(layerColor(L), p.feltK, p.fade, p.det); tones.set(L.id, T); }
  return T;
}

// Раскладка слева направо: что не влезло в кусок, отбрасывается; остаток места делится между промежутками
function place(list, idx, salt) {
  const pad = 6, out = [];
  let used = 0;
  for (const it of list) {
    if (!it) continue;
    const need = it.w + (out.length ? it.gap ?? 10 : 0);
    if (used + need > CHUNK - pad * 2) continue;
    used += need;
    out.push(it);
  }
  const slack = CHUNK - pad * 2 - used;
  const spread = (slack * 0.5) / Math.max(1, out.length - 1);
  let cur = pad + slack * 0.5 * hash2(idx, salt);
  out.forEach((it, i) => {
    if (i) cur += (it.gap ?? 10) + spread;
    it.x = cur + it.w / 2;
    cur += it.w;
  });
  return out;
}

function yurtItem(r, k, unit, seed, big = 1) {
  return {
    t: 'yurt', w: unit * big * (0.8 + r(k) * 0.42), seed, gap: 4 + r(k + 7) * 14,
    orn: r(k + 1) < 0.8, patch: r(k + 2) < 0.3, neon: r(k + 3) < 0.2, dish: r(k + 4) < 0.22,
    smoke: r(k + 5) < 0.6, door: (r(k + 6) - 0.5) * 0.24,
  };
}

function campScene(idx, vh) {
  const K = propK(vh), U = 84 * K;
  const r = (k) => hash2(idx * 37 + k, 400);
  const Y = (k, big) => yurtItem(r, k, U, idx * 53 + k, big);
  const flag = (k) => ({ t: 'flag', w: 12 * K, h: 70 * K * (0.8 + r(k) * 0.4), gap: 6 + r(k + 1) * 10, tug: r(k + 2) < 0.4, seed: idx * 7 + k });
  const th = r(0);
  let list;
  if (th < 0.46) {
    list = [r(1) < 0.5 && { t: 'hitch', w: 96 * K, seed: idx * 5 + 1 }, Y(10), { t: 'fire', w: 24 * K, gap: 4, seed: idx }, Y(20, 1.15),
      r(2) < 0.6 ? { t: 'rugs', w: 84 * K, seed: idx * 3 + 2 } : flag(60), Y(30, 0.85), Y(40, 0.72), flag(70)];
  } else if (th < 0.62) {
    list = [flag(60), { t: 'gate', w: 96 * K, gap: 6, neon: r(3) < 0.5 }, flag(70), Y(10), { t: 'balbal', w: 46 * K, n: 3, gap: 14, seed: idx }, Y(20, 0.9)];
  } else if (th < 0.76) {
    list = [{ t: 'kurgan', w: 130 * K, seed: idx }, { t: 'balbal', w: 64 * K, n: 4, gap: 4, seed: idx + 9 }, flag(60), flag(70), Y(10, 0.9), { t: 'camel', w: 64 * K, seed: idx * 3 }];
  } else {
    list = [Y(10, 1.1), { t: 'camel', w: 64 * K, gap: 8, pack: true, seed: idx * 3 }, { t: 'rugs', w: 80 * K, seed: idx * 3 + 1 }, Y(20), { t: 'hitch', w: 90 * K, seed: idx * 5 + 2 }];
  }
  const items = place(list, idx, 401);
  const yurts = items.filter((it) => it.t === 'yurt');
  if (yurts.length && (th >= 0.76 || r(5) < 0.6)) {
    const it = yurts[Math.floor(r(6) * yurts.length)];
    if (th >= 0.76) { it.sign = r(7) < 0.5 ? 'БЕНЗИН' : 'ЖӨНДЕУ'; it.patch = true; it.dish = true; }
    else it.sign = SIGNS[Math.floor(r(8) * SIGNS.length)];
  }
  return items;
}

function ruinScene(idx, vh) {
  const K = propK(vh) * 0.58, U = 84 * K;
  const r = (k) => hash2(idx * 41 + k, 500);
  const Y = (k, big) => yurtItem(r, k, U, idx * 59 + k, big);
  const flag = (k) => ({ t: 'flag', w: 10 * K, h: 70 * K * (0.8 + r(k) * 0.4), gap: 6, tug: r(k + 2) < 0.4, seed: idx * 11 + k });
  const th = r(0);
  let list;
  if (th < 0.36) {
    const y2 = Y(20, 0.8); y2.patch = true;
    list = [{ t: 'panel', w: 60 + r(1) * 55, floors: 4 + Math.floor(r(2) * 5), seed: idx * 7 + 1, gap: 14 }, Y(10), y2, { t: 'rugs', w: 74 * K, seed: idx }, flag(60)];
  } else if (th < 0.68) {
    list = [Y(10), Y(20, 1.2), { t: 'hitch', w: 92 * K, seed: idx * 3 }, Y(30, 0.8), { t: 'balbal', w: 40 * K, n: 3, seed: idx }, Y(40, 0.9), flag(60)];
  } else if (th < 0.84) {
    list = [{ t: 'kurgan', w: 120 * K, seed: idx }, { t: 'mazar', w: 130 * K, seed: idx }, { t: 'balbal', w: 34 * K, n: 2, seed: idx + 3 }, flag(60), Y(10)];
  } else {
    const camel = (k) => ({ t: 'camel', w: 64 * K, gap: 2, pack: true, seed: idx * 13 + k });
    list = [camel(1), camel(2), camel(3), { t: 'fire', w: 20 * K, seed: idx }, Y(10), { t: 'truck', w: 106, gap: 20, seed: idx }];
  }
  const items = place(list, idx, 501);
  const yurts = items.filter((it) => it.t === 'yurt');
  if (yurts.length && r(5) < 0.4) yurts[Math.floor(r(6) * yurts.length)].sign = SIGNS[Math.floor(r(8) * SIGNS.length)];
  return items;
}

function lepScene(idx, vh) {
  const K = propK(vh) * 0.32, U = 84 * K;
  const r = (k) => hash2(idx * 43 + k, 600);
  const Y = (k, big) => ({ ...yurtItem(r, k, U, idx * 61 + k, big), gap: 2 + r(k + 7) * 4, smoke: false });
  const th = r(0);
  let list;
  if (th < 0.5) list = [Y(10), Y(20, 1.2), Y(30), r(1) < 0.7 && Y(40, 0.8), r(2) < 0.5 && Y(50), { t: 'kurgan', w: 90 * K, gap: 40, seed: idx }];
  else if (th < 0.8) list = [{ t: 'kurgan', w: 80 * K, seed: idx }, { t: 'mazar', w: 150 * K, gap: 30, seed: idx }, Y(10), Y(20, 0.8)];
  else list = [{ t: 'kurgan', w: 110 * K, seed: idx }, { t: 'kurgan', w: 70 * K, seed: idx + 1 }, Y(10), Y(20), { t: 'kurgan', w: 90 * K, gap: 30, seed: idx + 2 }];
  return place(list, idx, 601);
}

const scenes = new Map();
function sceneOf(id, idx, vh) {
  const key = `${id}:${idx}:${vh}`;
  let s = scenes.get(key);
  if (s) return s;
  s = id === 'camp' ? campScene(idx, vh) : id === 'ruin' ? ruinScene(idx, vh) : lepScene(idx, vh);
  if (scenes.size > 600) scenes.clear();
  scenes.set(key, s);
  return s;
}

function drawItem(g, it, x, base, T, vh) {
  switch (it.t) {
    case 'yurt':
      if (it.sign) { g.fillStyle = T.col; g.fillRect(x - it.w * 0.42 - 1, base - it.w * 0.98, 2.5, it.w * 0.98); }
      drawYurt(g, x, base, it.w, T, it);
      break;
    case 'hitch': drawHitch(g, x, base, it.w, T, it.seed); break;
    case 'camel': drawCamel(g, x, base, it.w * 0.62, T.col, hash2(it.seed, 1) < 0.5 ? 1 : -1, it.pack && T.det >= 1 ? T.acc(PAL.feltRed) : null); break;
    case 'balbal': {
      const step = it.w / it.n;
      for (let k = 0; k < it.n; k++) drawBalbal(g, x - it.w / 2 + step * (k + 0.5), base + 1, Math.min(step * 2.4, it.w * 0.6) * (0.8 + hash2(it.seed, k) * 0.3), T, it.seed * 5 + k);
      break;
    }
    case 'kurgan': drawKurgan(g, x, base, it.w, T, it.seed); break;
    case 'gate': drawGate(g, x, base, it.w, T, it); break;
    case 'rugs': drawRugLine(g, x, base, it.w, T, it.seed); break;
    case 'mazar': drawMazar(g, x, base, it.w, T, it.seed); break;
    case 'flag': drawPole(g, x, base, it.h, T, it.tug); break;
    case 'fire': drawFirePit(g, x, base, it.w / 24, T); break;
    case 'panel': drawPanel(g, x - it.w / 2, base, it.w, it.floors, it.seed, vh, T.col); break;
    case 'truck': drawTruck(g, x - it.w / 2, base, it.seed, T.col); break;
  }
}

// Гирлянда тёплых лампочек между соседними юртами
function drawGarland(g, a, b, dx, base) {
  const ax = dx + a.x + a.w * 0.32, ay = base - a.w * 0.36, bx = dx + b.x - b.w * 0.32, by = base - b.w * 0.36;
  if (bx - ax < 24 || bx - ax > 160) return;
  const cy = Math.max(ay, by) + 14;
  g.strokeStyle = 'rgba(20,8,16,0.7)'; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo((ax + bx) / 2, cy, bx, by); g.stroke();
  for (let k = 1; k < 9; k++) {
    const u = k / 9;
    const px = (1 - u) * (1 - u) * ax + 2 * u * (1 - u) * (ax + bx) / 2 + u * u * bx;
    const py = (1 - u) * (1 - u) * ay + 2 * u * (1 - u) * cy + u * u * by;
    const bg = g.createRadialGradient(px, py + 1.5, 0, px, py + 1.5, 5);
    bg.addColorStop(0, 'rgba(255,190,100,0.9)'); bg.addColorStop(0.3, 'rgba(255,170,80,0.35)'); bg.addColorStop(1, 'rgba(255,170,80,0)');
    g.fillStyle = bg; g.fillRect(px - 5, py - 3.5, 10, 10);
  }
}

// Статичная часть сцены в кэш куска; предметы соседних кусков, залезающие через край, дорисовываются
function drawSceneChunk(g, L, idx, vh, base) {
  const T = toneOf(L);
  for (let j = idx - 1; j <= idx + 1; j++) {
    const items = sceneOf(L.id, j, vh);
    const dx = (j - idx) * CHUNK;
    if (L.id === 'camp') {
      for (let k = 0; k + 1 < items.length; k++) if (items[k].t === 'yurt' && items[k + 1].t === 'yurt') drawGarland(g, items[k], items[k + 1], dx, base);
    }
    for (const it of items) {
      const x = dx + it.x;
      if (x + it.w / 2 + 70 < 0 || x - it.w / 2 - 70 > CHUNK) continue;
      drawItem(g, it, x, base, T, vh);
    }
  }
}

function drawCamp(g, x0, idx, vh, base, col) {
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(0, vh);
  for (let x = 0; x <= CHUNK; x += 8) g.lineTo(x, base - vh * 0.012 * fbm((x0 + x) / 200, 91));
  g.lineTo(CHUNK, vh);
  g.fill();
  drawSceneChunk(g, LAYER.camp, idx, vh, base);
}

// ---------------------------------------------------------------- Иссык-Куль
// Озеро у подножия хребтов: большие участки воды в координатах слоя 'lake'. Слой медленный (k = 0.07),
// поэтому один участок держится на экране сотни метров трассы, между ними степь без воды.
const LAKE_P = 3400;
const LAKE_BOTTOM = 0.635; // ниже воду закрывает степь слоя 'lep'
function lakeSpan(j) {
  const a = j * LAKE_P + 160 + hash2(j, 700) * 240;
  return [a, a + 980 + hash2(j, 701) * 380];
}
function lakeSpans(a, b) {
  const out = [];
  for (let j = Math.floor((a - 1400) / LAKE_P); j <= Math.floor(b / LAKE_P); j++) {
    const s = lakeSpan(j);
    if (s[1] > a && s[0] < b) out.push(s);
  }
  return out;
}

// Кусок озера: kind 'w' гладь (под отражениями), 's' дальний берег, мысы, тополя, юрты, лодки (поверх отражений)
function buildLakeChunk(kind, L, idx, vh, dpr) {
  const yT = vh * L.base, yB = vh * LAKE_BOTTOM, top = yT - 44;
  const H = yB - top;
  const c = makeCanvas(Math.ceil(CHUNK * dpr), Math.ceil(H * dpr));
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  g.translate(0, -top);
  const x0 = idx * CHUNK;
  const T = toneOf(L);
  for (const [a, b] of lakeSpans(x0 - 260, x0 + CHUNK + 260)) {
    const la = a - x0, lb = b - x0;
    if (kind === 'w') {
      const wg = g.createLinearGradient(0, yT, 0, yB);
      wg.addColorStop(0, '#c97a78');
      wg.addColorStop(0.12, '#7d6f95');
      wg.addColorStop(0.4, '#2c8590');
      wg.addColorStop(1, '#173a52');
      g.fillStyle = wg;
      g.fillRect(la, yT, lb - la, yB - yT);
      continue;
    }
    const shore = mix('#2a1838', PAL.hazeCold, 0.42);
    const cape = mix('#24132f', PAL.hazeCold, 0.3);
    // дальний берег: узкая полоса с неровной кромкой и светлой линией прибоя
    g.fillStyle = shore;
    g.beginPath();
    g.moveTo(la - 40, yT + 2);
    for (let x = la - 40; x <= lb + 40; x += 6) g.lineTo(x, yT - 1 - noise1((a + x - la) / 40, 703) * 4);
    g.lineTo(lb + 40, yT + 2);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,200,170,0.35)';
    g.fillRect(la, yT + 1, lb - la, 1);
    // тополя рощами
    for (let x = la + 20; x < lb - 20; x += 7) {
      const wx = a + x - la;
      if (noise1(wx / 70, 704) < 0.55) continue;
      drawPoplar(g, x, yT, 9 + hash2(wx | 0, 705) * 9, mix(shore, '#120818', 0.35));
    }
    // аулы на дальнем берегу
    for (let k = 0; k < 3; k++) {
      const cx = la + (lb - la) * (0.18 + k * 0.3 + hash2(Math.floor(a), 710 + k) * 0.1);
      const n = 2 + Math.floor(hash2(Math.floor(a), 720 + k) * 3);
      for (let m = 0; m < n; m++) {
        const ww = 11 + hash2(Math.floor(a) + m, 730 + k) * 6;
        drawYurt(g, cx + m * 15, yT + 1, ww, T, { seed: k * 10 + m });
      }
    }
    // лодки: ближние ниже и крупнее; на части участков ржавый корабль на мели
    for (let k = 0; k < 3; k++) {
      const u = hash2(Math.floor(a), 740 + k);
      const by = yT + 6 + hash2(Math.floor(a), 750 + k) * (yB - yT - 22);
      const bw = 12 + (by - yT) * 0.45;
      drawBoat(g, la + (lb - la) * (0.15 + u * 0.7), by, bw, T, k + Math.floor(a));
    }
    if (hash2(Math.floor(a), 760) < 0.7) drawHulk(g, la + (lb - la) * (0.55 + hash2(Math.floor(a), 761) * 0.3), yT + (yB - yT) * 0.55, 58, T, Math.floor(a));
    // мысы по краям прячут обрез воды
    g.fillStyle = cape;
    g.beginPath();
    g.moveTo(la - 200, yT - 4);
    g.quadraticCurveTo(la - 20, yT - 10, la + 30, yT + 2);
    g.quadraticCurveTo(la + 70, yT + (yB - yT) * 0.5, la + 140, yB + 2);
    g.lineTo(la - 200, yB + 2);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(lb + 200, yT - 4);
    g.quadraticCurveTo(lb + 20, yT - 10, lb - 30, yT + 2);
    g.quadraticCurveTo(lb - 70, yT + (yB - yT) * 0.5, lb - 140, yB + 2);
    g.lineTo(lb + 200, yB + 2);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,200,170,0.3)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(la + 30, yT + 2); g.quadraticCurveTo(la + 70, yT + (yB - yT) * 0.5, la + 140, yB + 2);
    g.moveTo(lb - 30, yT + 2); g.quadraticCurveTo(lb - 70, yT + (yB - yT) * 0.5, lb - 140, yB + 2);
    g.stroke();
  }
  return { c, top, H };
}

let lakeTint = null, lakeTintKey = '';
function drawLake(ctx, camX, off, vw, vh, t, L, dpr) {
  const spans = lakeSpans(off - 260, off + vw + 260);
  if (!spans.length) return;
  const yT = vh * L.base, yB = vh * LAKE_BOTTOM;
  const i0 = Math.floor((off - 260) / CHUNK), i1 = Math.floor((off + vw + 260) / CHUNK);
  const chunks = (kind) => {
    for (let i = i0; i <= i1; i++) {
      const x0 = i * CHUNK;
      if (!lakeSpans(x0 - 260, x0 + CHUNK + 260).length) continue;
      const ch = cache.get(`lake${kind}:${i}:${vh}@${dpr}`, () => buildLakeChunk(kind, L, i, vh, dpr));
      ctx.drawImage(ch.c, Math.round(x0 - off), ch.top, CHUNK, ch.H);
    }
  };
  chunks('w');
  // видимые участки воды на экране
  const rects = [];
  for (const [a, b] of spans) {
    const x0 = Math.max(0, a - off), x1 = Math.min(vw, b - off);
    if (x1 > x0) rects.push([x0, x1]);
  }
  if (rects.length) {
    ctx.save();
    ctx.beginPath();
    for (const [x0, x1] of rects) ctx.rect(x0, yT, x1 - x0, yB - yT);
    ctx.clip();
    // отражения хребтов: те же кэшированные куски гор, зеркально и сжато по высоте
    ctx.globalAlpha = 0.5;
    for (const M of [LAYER.tianshan, LAYER.mtn]) {
      const moff = camX * M.k;
      const lo = Math.floor((rects[0][0] + moff) / CHUNK), hi = Math.floor((rects[rects.length - 1][1] + moff) / CHUNK);
      for (let i = lo; i <= hi; i++) {
        const img = cache.get(`${M.id}:${i}:${vh}@${dpr}`, () => buildChunk(M, i, vh, dpr));
        ctx.save();
        ctx.translate(0, yT);
        ctx.scale(1, -0.26);
        ctx.translate(0, -yT);
        ctx.drawImage(img, Math.round(i * CHUNK - moff), 0, CHUNK, vh);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    // бирюзовая толща поверх отражений
    const key = `${vh}`;
    if (lakeTintKey !== key) {
      lakeTint = ctx.createLinearGradient(0, yT, 0, yB);
      lakeTint.addColorStop(0, 'rgba(255,160,130,0.16)');
      lakeTint.addColorStop(0.3, 'rgba(45,190,200,0.2)');
      lakeTint.addColorStop(1, 'rgba(14,40,66,0.42)');
      lakeTintKey = key;
    }
    ctx.fillStyle = lakeTint;
    for (const [x0, x1] of rects) ctx.fillRect(x0, yT, x1 - x0, yB - yT);
    // рябь: короткие блики, привязанные к слою, мерцают и плывут
    const cell = 30;
    for (const [x0, x1] of rects) {
      const c0 = Math.floor((x0 + off) / cell), c1 = Math.floor((x1 + off) / cell);
      for (let c = c0; c <= c1; c++) {
        for (let row = 0; row < 2; row++) {
          const h = hash2(c, 770 + row);
          const v = hash2(c, 780 + row);
          const y = yT + 3 + v * (yB - yT - 6);
          const a = 0.5 + 0.5 * Math.sin(t * (1 + h) + h * 30);
          const len = (4 + h * 10) * (0.6 + (y - yT) / (yB - yT));
          const x = c * cell - off + h * cell + Math.sin(t * 0.6 + c) * 2;
          ctx.fillStyle = y < yT + (yB - yT) * 0.35 ? `rgba(255,200,180,${(a * 0.35).toFixed(3)})` : `rgba(140,240,240,${(a * 0.28).toFixed(3)})`;
          ctx.fillRect(x, y, len, 1);
        }
      }
    }
    // солнечная дорожка под солнцем неба
    const sx = vw * 0.68;
    if (rects.some(([x0, x1]) => sx > x0 - 30 && sx < x1 + 30)) {
      for (let y = yT + 2, k = 0; y < yB; y += 3, k++) {
        const u = (y - yT) / (yB - yT);
        const w = (8 + u * 30) * (0.55 + 0.45 * Math.sin(t * 2.2 + k * 1.7));
        ctx.fillStyle = `rgba(255,200,130,${(0.5 * (1 - u)).toFixed(3)})`;
        ctx.fillRect(sx - w / 2 + Math.sin(t * 1.3 + k) * 3, y, w, 1.2);
      }
    }
    ctx.restore();
  }
  chunks('s');
}

function drawFogBand(ctx, vw, y, h, alpha, color) {
  const g = ctx.createLinearGradient(0, y - h, 0, y + h * 0.6);
  g.addColorStop(0, rgba(color, 0));
  g.addColorStop(0.6, rgba(color, alpha));
  g.addColorStop(1, rgba(color, alpha * 0.6));
  ctx.fillStyle = g;
  ctx.fillRect(0, y - h, vw, h * 1.6);
}

export function drawParallax(ctx, camX, vw, vh, t = 0) {
  const dpr = ctxScale(ctx);
  for (const L of LAYERS) {
    const off = camX * L.k;
    if (L.id === 'lake') { drawLake(ctx, camX, off, vw, vh, t, L, dpr); continue; }
    const i0 = Math.floor(off / CHUNK);
    const i1 = Math.floor((off + vw) / CHUNK);
    for (let i = i0; i <= i1; i++) {
      const img = cache.get(`${L.id}:${i}:${vh}@${dpr}`, () => buildChunk(L, i, vh, dpr));
      ctx.drawImage(img, Math.round(i * CHUNK - off), 0, CHUNK, vh);
    }
    if (L.id === 'camp') drawCampLive(ctx, off, i0, i1, vh, L, t);
    // дымка у подножия слоя: чем дальше слой, тем гуще
    drawFogBand(ctx, vw, vh * L.base, vh * 0.07, 0.18 + L.fog * 0.3, L.fog > 0.5 ? PAL.hazeCold : PAL.haze);
  }
}

const signCache = new CanvasCache(24);
function signSprite(text, fs, col, d) {
  return signCache.get(`${text}:${fs}:${col}@${d}`, () => {
    const m = makeCanvas(4, 4).getContext('2d');
    m.font = `700 ${fs}px ${FONT}`;
    const tw = m.measureText(text).width + 14;
    const th = fs * 1.4, pad = 14;
    const w = tw + pad * 2, h = th + pad * 2;
    const mk = (paint) => { const c = makeCanvas(Math.ceil(w * d), Math.ceil(h * d)); const g = c.getContext('2d'); g.scale(d, d); g.translate(w / 2, h / 2); g.font = `700 ${fs}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; paint(g); return c; };
    const plate = mk((g) => { g.fillStyle = 'rgba(10,4,14,0.85)'; g.fillRect(-tw / 2, -th / 2, tw, th); });
    const neon = mk((g) => {
      g.strokeStyle = col; g.lineWidth = 1; g.strokeRect(-tw / 2 + 0.5, -th / 2 + 0.5, tw - 1, th - 1);
      g.shadowColor = col; g.shadowBlur = 10; g.fillStyle = col; g.fillText(text, 0, 1);
      g.shadowBlur = 0; g.fillStyle = mix(col, '#ffffff', 0.45); g.fillText(text, 0, 1);
    });
    return { plate, neon, w, h };
  });
}

function drawCampLive(ctx, off, i0, i1, vh, L, t) {
  const base = vh * L.base;
  const T = toneOf(L);
  const near = L.id === 'camp';
  const fade = 1 - T.fade * 0.7;
  const flagCols = [PAL.crimson, PAL.neon, PAL.amber];
  ctx.save();
  for (let i = i0 - 1; i <= i1 + 1; i++) {
    for (const it of sceneOf(L.id, i, vh)) {
      const sx = i * CHUNK - off + it.x;
      if (it.t === 'fire') { drawFire(ctx, sx, base, it.w / 24, t, it.seed, fade); continue; }
      if (it.t === 'flag') {
        const fh = it.h * 0.2;
        if (!it.tug) drawFlag(ctx, sx + 1, base - it.h + 2, fh * 1.6, fh, mix(flagCols[it.seed % 3], T.col, T.fade * 0.8), t, it.seed, 0.95);
        continue;
      }
      if (it.t !== 'yurt') continue;
      const d = yurtDims(it.w, sx, base);
      if (it.smoke) drawSmoke(ctx, d.smokeX, d.smokeY, it.w / 84, t, it.seed, fade);
      // огонёк антенны
      if (it.dish && Math.sin(t * 3 + it.seed) > 0.2) {
        ctx.fillStyle = PAL.crimson;
        ctx.fillRect(d.dishX - 1, d.dishY - it.w * 0.11, 2, 2);
      }
      if (!it.sign) continue;
      const f = flicker(t, it.seed);
      const px = sx - it.w * 0.42, py = base - it.w * 0.98 - (near ? 6 : 3);
      const fs = near ? Math.round(10 + it.w * 0.06) : Math.round(8 + it.w * 0.05);
      const col = signColor(it.sign);
      const sp = signSprite(it.sign, fs, col, ctxScale(ctx));
      // тёмная подложка горит всегда, неон мерцает
      ctx.globalAlpha = 1;
      ctx.drawImage(sp.plate, px - sp.w / 2, py - sp.h / 2, sp.w, sp.h);
      ctx.globalAlpha = f * (near ? 1 : 0.8);
      ctx.drawImage(sp.neon, px - sp.w / 2, py - sp.h / 2, sp.w, sp.h);
      drawGlow(ctx, px, base, near ? 36 : 22, col, f * 0.2);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- земля
// heightAtPx(xScreen) -> yScreen поверхности; camX: мировой x (px) левого края экрана
export function drawGround(ctx, heightAtPx, camX, vw, vh, t = 0) {
  const STEP = 6;
  const n = Math.ceil(vw / STEP) + 2;
  const ys = new Float32Array(n);
  let minY = vh;
  for (let i = 0; i < n; i++) {
    let y = heightAtPx(i * STEP - STEP);
    if (!Number.isFinite(y)) y = vh + 40; // провал/обрыв: земли нет
    ys[i] = y;
    if (y < minY) minY = y;
  }
  const X = (i) => i * STEP - STEP;

  ctx.save();
  // тело земли
  ctx.beginPath();
  ctx.moveTo(X(0), vh + 10);
  for (let i = 0; i < n; i++) ctx.lineTo(X(i), ys[i]);
  ctx.lineTo(X(n - 1), vh + 10);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, minY, 0, vh);
  g.addColorStop(0, PAL.soilTop);
  g.addColorStop(0.25, PAL.soilMid);
  g.addColorStop(1, PAL.soilDeep);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  // верхний слой почвы, подсвеченный закатом: тёплая полоса, ниже пласты осадков
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(150,72,78,0.5)';
  ctx.lineWidth = 12;
  strokeOffset(ctx, ys, n, X, 5);
  ctx.strokeStyle = 'rgba(110,50,64,0.35)';
  ctx.lineWidth = 6;
  strokeOffset(ctx, ys, n, X, 16, 3, camX);
  // пласты: светлая тонкая линия + тёмная под ней, с волной от шума
  for (const [d, a] of [[34, 0.16], [62, 0.12], [104, 0.09], [160, 0.06]]) {
    ctx.strokeStyle = `rgba(150,80,90,${a})`;
    ctx.lineWidth = 1.2;
    strokeOffset(ctx, ys, n, X, d, d * 0.12, camX);
    ctx.strokeStyle = `rgba(8,3,8,${a * 2.2})`;
    ctx.lineWidth = 3;
    strokeOffset(ctx, ys, n, X, d + 3, d * 0.12, camX);
  }

  // камни, штрихи и мусор в толще, привязанные к миру
  const cell = 18;
  const c0 = Math.floor(camX / cell) - 1;
  const c1 = Math.floor((camX + vw) / cell) + 1;
  for (let c = c0; c <= c1; c++) {
    const h1 = hash2(c, 201);
    const sx = c * cell - camX + hash2(c, 202) * cell;
    const sy = sampleY(ys, sx, STEP);
    if (sy > vh) continue;
    if (h1 < 0.4) {
      const depth = 12 + Math.pow(hash2(c, 203), 1.5) * 120;
      const r = 1.2 + hash2(c, 204) * 3.2;
      const rot = hash2(c, 205) * 3;
      ctx.fillStyle = 'rgba(6,2,6,0.5)';
      ctx.beginPath(); ctx.ellipse(sx, sy + depth, r * 1.5, r, rot, 0, Math.PI * 2); ctx.fill();
      if (h1 < 0.22) { // блик заката сверху камня
        ctx.fillStyle = `rgba(190,100,100,${(0.28 - depth / 600).toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(sx - r * 0.2, sy + depth - r * 0.4, r * 0.9, r * 0.4, rot, 0, Math.PI * 2); ctx.fill();
      }
    } else if (h1 < 0.7) {
      const depth = 4 + hash2(c, 206) * 26;
      ctx.strokeStyle = 'rgba(170,90,95,0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, sy + depth);
      ctx.lineTo(sx + 5 + hash2(c, 207) * 9, sy + depth + 0.5);
      ctx.stroke();
    } else if (h1 < 0.74) {
      drawBuried(ctx, sx, sy + 26 + hash2(c, 208) * 60, c);
    }
  }
  // глубина уходит в темноту
  const deep = ctx.createLinearGradient(0, minY + 60, 0, vh);
  deep.addColorStop(0, 'rgba(8,3,8,0)');
  deep.addColorStop(1, 'rgba(8,3,8,0.55)');
  ctx.fillStyle = deep;
  ctx.fillRect(0, minY, vw, vh - minY);
  ctx.restore();

  // неоновая кромка: широкое мягкое свечение + тонкая яркая линия
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < n; i++) i ? ctx.lineTo(X(i), ys[i]) : ctx.moveTo(X(i), ys[i]);
  ctx.strokeStyle = 'rgba(45,226,230,0.16)';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(160,250,250,0.9)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  // растительность по кромке: сухая трава и саксаул
  const pc = 34;
  const p0 = Math.floor(camX / pc) - 2;
  const p1 = Math.floor((camX + vw) / pc) + 2;
  for (let c = p0; c <= p1; c++) {
    const h = hash2(c, 301);
    const sx = c * pc - camX + hash2(c, 302) * pc;
    const sy = sampleY(ys, sx, STEP) + 1;
    if (h < 0.09) drawSaxaul(ctx, sx, sy, 0.7 + hash2(c, 303) * 0.6, c, t);
    else if (h < 0.55) drawGrass(ctx, sx, sy, 0.6 + hash2(c, 304) * 0.7, c, t);
    else if (h < 0.62) drawRock(ctx, sx, sy, 0.6 + hash2(c, 305), c);
  }
}

// Мусор в толще земли: шина, труба, кость, обломок плиты
function drawBuried(ctx, x, y, seed) {
  const k = hash2(seed, 210);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((hash2(seed, 211) - 0.5) * 1.2);
  ctx.strokeStyle = 'rgba(70,40,50,0.55)';
  ctx.fillStyle = 'rgba(40,20,30,0.6)';
  ctx.lineWidth = 2;
  if (k < 0.3) { ctx.beginPath(); ctx.ellipse(0, 0, 9, 4, 0, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.ellipse(0, 0, 4.5, 2, 0, 0, Math.PI * 2); ctx.stroke(); }
  else if (k < 0.55) { ctx.fillRect(-14, -2.5, 28, 5); ctx.strokeRect(-14, -2.5, 28, 5); }
  else if (k < 0.8) { ctx.strokeStyle = 'rgba(150,120,110,0.25)'; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.stroke(); for (const e of [-8, 8]) { ctx.beginPath(); ctx.arc(e, -1.5, 1.6, 0, 7); ctx.arc(e, 1.5, 1.6, 0, 7); ctx.stroke(); } }
  else { ctx.beginPath(); ctx.moveTo(-12, 4); ctx.lineTo(-10, -5); ctx.lineTo(8, -6); ctx.lineTo(12, 3); ctx.closePath(); ctx.fill(); ctx.strokeStyle = 'rgba(120,70,70,0.3)'; ctx.beginPath(); ctx.moveTo(-6, -5); ctx.lineTo(-7, -12); ctx.moveTo(2, -6); ctx.lineTo(4, -13); ctx.stroke(); }
  ctx.restore();
}

function sampleY(ys, sx, STEP) {
  const f = (sx + STEP) / STEP;
  const i = Math.max(0, Math.min(ys.length - 2, Math.floor(f)));
  const k = Math.max(0, Math.min(1, f - i));
  return ys[i] * (1 - k) + ys[i + 1] * k;
}

function strokeOffset(ctx, ys, n, X, d, wobble = 0, camX = 0) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const y = ys[i] + d + (wobble ? (noise1((X(i) + camX) / 90, d) - 0.5) * wobble * 2 : 0);
    i ? ctx.lineTo(X(i), y) : ctx.moveTo(X(i), y);
  }
  ctx.stroke();
}

function drawGrass(ctx, x, y, s, seed, t) {
  const sway = Math.sin(t * 1.6 + seed) * 2 * s;
  ctx.strokeStyle = hash2(seed, 9) < 0.5 ? '#6b4a3a' : '#7a5a3c';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const blades = 4 + Math.floor(hash2(seed, 8) * 4);
  for (let b = 0; b < blades; b++) {
    const a = (b / (blades - 1) - 0.5) * 1.2;
    const h = (6 + hash2(seed * 7 + b, 7) * 10) * s;
    ctx.moveTo(x + b - blades / 2, y);
    ctx.quadraticCurveTo(x + Math.sin(a) * h * 0.5, y - h * 0.6, x + Math.sin(a) * h + sway, y - h);
  }
  ctx.stroke();
}

function drawSaxaul(ctx, x, y, s, seed, t) {
  // корявый куст: ветвление на 3 уровня
  ctx.strokeStyle = '#2a1820';
  ctx.lineCap = 'round';
  const branch = (bx, by, ang, len, w, depth, k) => {
    const ex = bx + Math.cos(ang) * len, ey = by + Math.sin(ang) * len;
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
    if (depth === 0) {
      ctx.fillStyle = 'rgba(110,120,90,0.55)';
      ctx.beginPath(); ctx.arc(ex, ey, 2.2 * s, 0, 6.3); ctx.fill();
      return;
    }
    const sp = 0.5 + hash2(seed * 31 + k, 11) * 0.4;
    branch(ex, ey, ang - sp, len * 0.7, w * 0.65, depth - 1, k * 2 + 1);
    branch(ex, ey, ang + sp * 0.8, len * 0.66, w * 0.65, depth - 1, k * 2 + 2);
  };
  const sway = Math.sin(t * 1.1 + seed) * 0.03;
  branch(x, y, -Math.PI / 2 + sway + (hash2(seed, 12) - 0.5) * 0.4, 14 * s, 3 * s, 3, 1);
}

function drawRock(ctx, x, y, s, seed) {
  ctx.fillStyle = '#1e1119';
  ctx.beginPath();
  ctx.moveTo(x - 9 * s, y + 2);
  ctx.lineTo(x - 6 * s, y - 6 * s);
  ctx.lineTo(x + 2 * s, y - 8 * s * (0.6 + hash2(seed, 13) * 0.6));
  ctx.lineTo(x + 9 * s, y - 2 * s);
  ctx.lineTo(x + 10 * s, y + 2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,140,110,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x - 6 * s, y - 6 * s); ctx.lineTo(x + 2 * s, y - 8 * s * (0.6 + hash2(seed, 13) * 0.6)); ctx.stroke();
}

export function clearArtCache() { cache.clear(); }
