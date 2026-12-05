// Багги-арба: ржавый корпус с латками, кабина-каркас с водителем впереди, грузовая площадка сзади,
// бирюзовый неон, фара с конусом, стоп-сигнал, выхлоп, колёса с протектором и орнаментом на дисках.
// Локальные единицы корпуса: ось x вперёд (вправо), y вниз; scale = px на единицу.
// Геометрия повторяет физический корпус из config.js: 1 м = 42 единицы, начало = центр тела planck.
// Значит scale = pxPerMeter / CAR_GEOM.unitsPerMeter, и колёса арта совпадают с физическими.
import { PAL, hash2, rgba, ctxScale, CanvasCache, bakeSprite, drawSprite, drawGlow } from './core.js';
import { drawOrnament } from './ornament.js';

export const CAR_GEOM = {
  unitsPerMeter: 42,
  length: 168,      // от выхлопа до шипов отбойника
  wheelR: 21,       // 0.5 м
  axleRear: -50.4,  // -1.2 м
  axleFront: 52.5,  // 1.25 м
  axleX: 51.5,      // среднее плечо оси (для сцен без физики)
  axleY: 20,        // ось колеса в покое ниже центра корпуса (~0.47 м с просадкой подвески)
  deckY: -17.6,     // площадка груза (0.42 м над центром)
  deckX0: -73.5, deckX1: 18.9,
  roofY: -17.6, roofX0: -73.5, roofX1: 18.9, // старые имена: груз лежит на площадке
};

export function drawWheel(ctx, x, y, a, R) {
  const Rq = Math.max(4, Math.round(R * 2) / 2);
  const d = ctxScale(ctx);
  const sp = wheelCache.get(`w${Rq}@${d}`, () => bakeSprite([-1.12 * Rq, -1.12 * Rq, 1.12 * Rq, 1.12 * Rq], d * 1.25, (g) => paintWheel(g, 0, 0, 0, Rq)));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.scale(R / Rq, R / Rq);
  drawSprite(ctx, sp);
  ctx.restore();
}

function paintWheel(ctx, x, y, a, R) {
  ctx.save();
  ctx.translate(x, y);
  // шина
  ctx.fillStyle = '#120c11';
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(a);
  // грунтозацепы
  ctx.fillStyle = '#2a2027';
  const lugs = 14;
  for (let i = 0; i < lugs; i++) {
    ctx.save();
    ctx.rotate((i / lugs) * Math.PI * 2);
    ctx.fillRect(-R * 0.1, -R - R * 0.04, R * 0.2, R * 0.2);
    ctx.restore();
  }
  ctx.strokeStyle = '#2e252c';
  ctx.lineWidth = R * 0.08;
  ctx.beginPath(); ctx.arc(0, 0, R * 0.8, 0, Math.PI * 2); ctx.stroke();
  // диск
  const rim = ctx.createRadialGradient(-R * 0.2, -R * 0.2, 0, 0, 0, R * 0.62);
  rim.addColorStop(0, '#7b6c66');
  rim.addColorStop(1, '#3a3036');
  ctx.fillStyle = rim;
  ctx.beginPath(); ctx.arc(0, 0, R * 0.6, 0, Math.PI * 2); ctx.fill();
  // орнамент: четыре рога-завитка по кругу
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    drawOrnament(ctx, 0, -R * 0.3, R * 0.42, PAL.bronze, Math.max(1, R * 0.055));
    ctx.restore();
  }
  ctx.strokeStyle = '#1a1318';
  ctx.lineWidth = Math.max(1, R * 0.05);
  ctx.beginPath(); ctx.arc(0, 0, R * 0.6, 0, Math.PI * 2); ctx.stroke();
  // ступица
  ctx.fillStyle = PAL.neon;
  ctx.beginPath(); ctx.arc(0, 0, R * 0.11, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Перевод экранной точки в локальные координаты корпуса
function toLocal(p, car) {
  const dx = p.x - car.x, dy = p.y - car.y;
  const c = Math.cos(-car.angle), s = Math.sin(-car.angle);
  return { x: (dx * c - dy * s) / car.scale, y: (dx * s + dy * c) / car.scale };
}

// Локальная точка корпуса -> экран (нужно, чтобы класть груз на крышу)
export function carToScreen(car, lx, ly) {
  const s = car.scale ?? 1;
  const c = Math.cos(car.angle), n = Math.sin(car.angle);
  return { x: car.x + (lx * c - ly * n) * s, y: car.y + (lx * n + ly * c) * s, angle: car.angle };
}

function paintBody(g) {
  const G = CAR_GEOM;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  // задняя стенка кабины: в неё упирается груз (физическая кабина 0.45..1.5 м, до 1.25 м)
  g.fillStyle = '#2a2228';
  g.fillRect(18, -52, 6, 35);
  g.strokeStyle = '#4a3f47'; g.lineWidth = 1;
  for (let y = -48; y < -18; y += 6) { g.beginPath(); g.moveTo(18.5, y); g.lineTo(23.5, y + 3); g.stroke(); }
  // стекло
  g.fillStyle = 'rgba(45,226,230,0.16)';
  g.beginPath(); g.moveTo(51, -48); g.lineTo(62, -18); g.lineTo(55, -18); g.lineTo(46, -46); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(180,255,255,0.35)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(52, -44); g.lineTo(58, -27); g.stroke();
  // водитель: чапан с бирюзовой окантовкой, лицо, неоновые очки (калпак рисуется поверх каркаса)
  g.fillStyle = '#2a1c22';
  g.beginPath(); g.moveTo(27, -17); g.lineTo(30, -32); g.lineTo(42, -32); g.lineTo(45, -17); g.fill();
  g.strokeStyle = PAL.neon; g.lineWidth = 1;
  g.beginPath(); g.moveTo(37, -32); g.lineTo(40, -17); g.stroke();
  g.fillStyle = '#b77a52';
  g.beginPath(); g.arc(37, -37.5, 6.2, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#3a2418'; // усы
  g.fillRect(39.5, -34.6, 4.5, 1.3);
  g.fillStyle = '#120d10';
  g.fillRect(36, -40.4, 8, 3);
  g.fillStyle = PAL.neon;
  g.fillRect(38.5, -39.8, 5, 1.8);
  // руль
  g.strokeStyle = '#1a1317'; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(43, -28); g.lineTo(52, -21); g.stroke();
  // каркас кабины
  const cage = (w, col) => {
    g.strokeStyle = col; g.lineWidth = w;
    g.beginPath();
    g.moveTo(20, -17); g.lineTo(21, -52); g.lineTo(52, -50); g.lineTo(63, -17);
    g.moveTo(21, -52); g.lineTo(44, -18);
    g.stroke();
  };
  cage(4.2, '#1a1317');
  cage(1.4, '#6d6068');
  // крыша кабины: лист с заклёпками
  g.fillStyle = PAL.rust;
  g.beginPath(); g.moveTo(17, -50); g.lineTo(21, -56); g.lineTo(53, -54); g.lineTo(56, -49); g.closePath(); g.fill();
  g.strokeStyle = PAL.ink; g.lineWidth = 1; g.stroke();
  g.fillStyle = '#b9a99a';
  for (const x of [24, 36, 48]) g.fillRect(x, -54, 1.5, 1.5);

  // кыргызский калпак: белый войлок, чёрный загнутый поля с разрезом спереди, узор, кисточка
  g.fillStyle = '#efe7d8';
  g.beginPath();
  g.moveTo(29.5, -41.5);
  g.lineTo(32.5, -60);
  g.quadraticCurveTo(36.5, -64.5, 40.5, -60.5);
  g.lineTo(45, -41.5);
  g.closePath();
  g.fill();
  g.strokeStyle = '#1a1317'; g.lineWidth = 1; g.stroke();
  g.strokeStyle = '#2b2326'; g.lineWidth = 0.9; // вышитые линии
  g.beginPath();
  g.moveTo(35, -43); g.lineTo(35.6, -59);
  g.moveTo(39.6, -43); g.lineTo(38.6, -59);
  g.moveTo(35.3, -52); g.lineTo(37.3, -54); g.lineTo(39.1, -52);
  g.stroke();
  g.fillStyle = '#141014'; // поля
  g.beginPath(); g.moveTo(28.5, -40); g.lineTo(29.8, -45.5); g.lineTo(41.5, -45.5); g.lineTo(41.5, -40); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(42.5, -40); g.lineTo(44.2, -47.5); g.lineTo(46.2, -40); g.closePath(); g.fill(); // загнутый край у разреза
  g.fillStyle = PAL.crimson; // кисточка
  g.beginPath(); g.arc(36.6, -63.4, 1.5, 0, Math.PI * 2); g.fill();

  // корпус по физическому силуэту: площадка на 0.42 м, скошенный нос
  g.beginPath();
  g.moveTo(-80, -5);
  g.lineTo(-74, -17.6);
  g.lineTo(65, -17.6);
  g.lineTo(82, -5);
  g.lineTo(80, 8);
  g.lineTo(70, 14);
  g.lineTo(-68, 14);
  g.lineTo(-80, 6);
  g.closePath();
  const body = g.createLinearGradient(0, -18, 0, 15);
  body.addColorStop(0, PAL.rustHi);
  body.addColorStop(0.45, PAL.rust);
  body.addColorStop(1, PAL.rustDark);
  g.fillStyle = body;
  g.fill();
  g.save();
  g.clip();
  for (let i = 0; i < 30; i++) {
    const rx = -80 + hash2(i, 401) * 162, ry = -17 + hash2(i, 402) * 31;
    g.fillStyle = hash2(i, 403) < 0.55 ? 'rgba(40,14,10,0.3)' : 'rgba(210,120,60,0.2)';
    g.beginPath(); g.ellipse(rx, ry, 0.8 + hash2(i, 404) * 2.6, 0.6 + hash2(i, 405) * 1.4, 0, 0, 7); g.fill();
  }
  g.strokeStyle = 'rgba(60,20,12,0.35)'; g.lineWidth = 1.2;
  for (let i = 0; i < 10; i++) {
    const rx = -74 + hash2(i, 406) * 148, ry = -12 + hash2(i, 407) * 6;
    g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx + 0.5, ry + 4 + hash2(i, 408) * 8); g.stroke();
  }
  // швы панелей
  g.strokeStyle = 'rgba(15,5,6,0.55)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(-24, -17); g.lineTo(-25, 14); g.moveTo(19, -17); g.lineTo(20, 14); g.stroke();
  // доски площадки и блик заката по кромке
  g.fillStyle = PAL.woodDark;
  g.fillRect(-74, -17.6, 93, 4);
  g.strokeStyle = 'rgba(255,190,130,0.35)'; g.lineWidth = 1;
  for (let x = -66; x < 18; x += 12) { g.beginPath(); g.moveTo(x, -17.4); g.lineTo(x, -13.8); g.stroke(); }
  g.strokeStyle = 'rgba(255,170,120,0.45)'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(-73, -13); g.lineTo(19, -13); g.moveTo(65, -16.5); g.lineTo(81, -4.5); g.stroke();
  const patch = (x, y, w, h, col) => {
    g.fillStyle = col; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    g.fillStyle = '#b9a99a';
    for (const [px, py] of [[x + 2, y + 2], [x + w - 3, y + 2], [x + 2, y + h - 3], [x + w - 3, y + h - 3]]) g.fillRect(px, py, 1.5, 1.5);
  };
  patch(-74, -10, 14, 12, '#56545a');
  patch(64, -8, 12, 10, '#4b5658');
  patch(-14, 3, 11, 9, '#6a4a3a');
  g.restore();
  g.strokeStyle = PAL.ink;
  g.lineWidth = 1.6;
  g.stroke();

  // задняя стойка площадки (физическая губа: -1.85..-1.72 м, высота 0.5 м)
  g.fillStyle = '#2b2328';
  g.fillRect(-78, -38, 6, 22);
  g.fillStyle = PAL.bronze;
  g.fillRect(-79, -40, 8, 3);
  // низкие крючки для верёвок вдоль площадки
  g.strokeStyle = '#3a2e34'; g.lineWidth = 2;
  for (let x = -56; x <= 4; x += 20) { g.beginPath(); g.moveTo(x, -17); g.lineTo(x, -21); g.lineTo(x + 2, -21); g.stroke(); }

  // крылья-арки над колёсами: тёмная ниша + ржавый край
  for (const ax of [G.axleRear, G.axleFront]) {
    g.fillStyle = '#140b10';
    g.beginPath(); g.arc(ax, G.axleY, G.wheelR + 4, Math.PI, 0); g.closePath(); g.fill();
    g.strokeStyle = PAL.rustHi; g.lineWidth = 3.4;
    g.beginPath(); g.arc(ax, G.axleY, G.wheelR + 5.5, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.strokeStyle = PAL.ink; g.lineWidth = 1;
    g.beginPath(); g.arc(ax, G.axleY, G.wheelR + 7.4, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  }

  // орнамент на борту (гравировка бронзой)
  drawOrnament(g, 4, 2, 15, PAL.bronze, 1.4);
  drawOrnament(g, -16, 2, 11, rgba(PAL.bronze, 0.7), 1.1);

  // бирюзовая неоновая полоса с разрывом
  g.save();
  g.strokeStyle = PAL.neon;
  g.shadowColor = PAL.neon;
  g.shadowBlur = 8;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-22, 10); g.lineTo(-8, 10); g.moveTo(-4, 10); g.lineTo(24, 10);
  g.moveTo(-79, 0); g.lineTo(-83, 0); g.moveTo(81, 1); g.lineTo(78, 8);
  g.moveTo(-56, -9); g.lineTo(-28, -9);
  g.moveTo(24, -9); g.lineTo(62, -9);
  g.stroke();
  g.restore();

  // отбойник спереди с шипами
  g.fillStyle = '#2b2328';
  g.fillRect(78, -2, 8, 12);
  g.fillStyle = '#8c7f78';
  for (let i = 0; i < 3; i++) {
    g.beginPath(); g.moveTo(86, -1 + i * 4); g.lineTo(92, 1 + i * 4); g.lineTo(86, 3 + i * 4); g.fill();
  }

  // фара
  g.save();
  g.fillStyle = PAL.amber;
  g.shadowColor = PAL.amber;
  g.shadowBlur = 14;
  g.beginPath(); g.arc(76, -6, 4, 0, Math.PI * 2); g.fill();
  g.restore();
  g.fillStyle = '#fff3d6';
  g.beginPath(); g.arc(77, -6.5, 1.6, 0, Math.PI * 2); g.fill();

  // стебель антенны на крыше кабины (огонёк мигает отдельно)
  g.strokeStyle = '#2b2328';
  g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(24, -55); g.quadraticCurveTo(22, -74, 12, -88); g.stroke();
}

const bodyCache = new CanvasCache(6);
const wheelCache = new CanvasCache(6);

export function drawCar(ctx, car, t = 0) {
  const scale = car.scale ?? 1;
  const G = CAR_GEOM;
  const R = G.wheelR * scale;
  const cfg = { ...car, scale };
  const w1 = car.w1 ?? { ...carToScreen(cfg, G.axleRear, G.axleY), a: 0 };
  const w2 = car.w2 ?? { ...carToScreen(cfg, G.axleFront, G.axleY), a: 0 };
  const l1 = toLocal(w1, cfg), l2 = toLocal(w2, cfg);

  // мягкая тень под машиной
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse((w1.x + w2.x) / 2, (w1.y + w2.y) / 2 + R * 0.98, G.length * 0.45 * scale, 3.5 * scale, Math.atan2(w2.y - w1.y, w2.x - w1.x), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  ctx.scale(scale, scale);

  // конус фары (за корпусом, аддитивно)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const cone = ctx.createLinearGradient(78, 0, 250, 0);
  const bright = car.gas ? 0.3 : 0.2;
  cone.addColorStop(0, `rgba(255,179,71,${bright})`);
  cone.addColorStop(1, 'rgba(255,179,71,0)');
  ctx.fillStyle = cone;
  ctx.beginPath();
  ctx.moveTo(78, -9); ctx.lineTo(250, -44); ctx.lineTo(250, 24); ctx.lineTo(78, -2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // подвеска: рычаги и пружины к осям
  for (const [ax, w] of [[-34, l1], [36, l2]]) {
    ctx.strokeStyle = '#1b1419';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ax, 10); ctx.lineTo(w.x, w.y); ctx.stroke();
    // пружина
    const sx = w.x + (ax > 0 ? -10 : 10), sy0 = 0, sy1 = w.y - 4;
    ctx.strokeStyle = PAL.bronze;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const coils = 6;
    for (let i = 0; i <= coils * 2; i++) {
      const y = sy0 + ((sy1 - sy0) * i) / (coils * 2);
      ctx.lineTo(sx + (i % 2 ? 4 : -4), y);
    }
    ctx.stroke();
  }

  // выхлопная труба и дым
  ctx.fillStyle = '#2b2328';
  ctx.fillRect(-86, 9, 26, 5);
  ctx.fillStyle = '#4a3a3e';
  ctx.fillRect(-90, 7.5, 6, 8);
  for (let i = 0; i < 5; i++) {
    const ph = (t * (car.gas ? 2.6 : 1.2) + i / 5) % 1;
    const px = -92 - ph * 46, py = 10 - ph * 22;
    const r = 3 + ph * (car.gas ? 12 : 7);
    ctx.fillStyle = `rgba(70,55,70,${((1 - ph) * (car.gas ? 0.45 : 0.25)).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
  }

  // статичный корпус, каркас, водитель: из кэша (перерисовывается только при смене масштаба)
  const k = Math.round(scale * ctxScale(ctx) * 100) / 100 * 1.5;
  const sp = bodyCache.get(`body@${k}`, () => bakeSprite([-96, -92, 96, 24], k, paintBody));
  drawSprite(ctx, sp);
  // шарф по ветру
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PAL.crimson;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(30, -36);
  for (let i = 1; i <= 4; i++) ctx.lineTo(30 - i * 6, -36 + Math.sin(t * 9 + i * 1.3) * 2.5 + i);
  ctx.stroke();

  // стоп-сигнал
  const brake = !!car.brake;
  ctx.fillStyle = brake ? '#ff6a8c' : '#a3203f';
  ctx.fillRect(-82, -12, 4, 9);
  drawGlow(ctx, -81, -7.5, brake ? 22 : 9, PAL.crimson, brake ? 0.9 : 0.5);

  // антенна с мигающим огоньком
  if (Math.sin(t * 5) > 0) {
    ctx.fillStyle = '#c8ffff';
    ctx.beginPath(); ctx.arc(12, -88, 1.6, 0, 7); ctx.fill();
    drawGlow(ctx, 12, -88, 8, PAL.neon, 0.8);
  }
  // ореол фары (сама лампа в кэше)
  drawGlow(ctx, 76, -6, car.gas ? 16 : 12, PAL.amber, 0.7);
  ctx.restore();

  // колёса поверх корпуса
  drawWheel(ctx, w1.x, w1.y, w1.a ?? 0, R);
  drawWheel(ctx, w2.x, w2.y, w2.a ?? 0, R);
}
